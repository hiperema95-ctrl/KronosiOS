// Clean-room iOS OS Platform Implementation for MarathonRecomp v1.0.0
// Replaces os/macos/* calls that rely on macOS-only APIs or non-writable bundle paths.
// Includes:
// - Persistent Documents/MarathonRecomp/ios_debug.log diagnostics & ARM64 Mach freeze watchdog
// - Zero-stall UIKit lifecycle pause/resume (prevents Metal 00000006 background GPU faults on screen lock / app switch)
// - Native ProMotion 120Hz CADisplayLink driver + event-driven Thermal Guardian (prevents thermal cliff & battery drain)
// - First-launch iOS hardware auto-detection (Tier 3 ProMotion 120Hz flagship for iPhone 15 Pro / 16 Pro)
// - Buffered non-blocking logging + low-overhead per-frame heartbeat

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <Metal/Metal.h>
#import <QuartzCore/QuartzCore.h>
#import <AVFoundation/AVFoundation.h>
#import <AudioToolbox/AudioToolbox.h>
#import <CoreFoundation/CoreFoundation.h>
#import <os/log.h>
#include <dlfcn.h>
#include <execinfo.h>
#include <fcntl.h>
#include <mach-o/dyld.h>
#include <mach/mach.h>
#include <pthread.h>
#include <pthread/qos.h>
#include <signal.h>
#include <sys/param.h>
#include <sys/sysctl.h>
#include <time.h>
#include <unistd.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <cstdio>
#include <cstring>
#include <exception>
#include <filesystem>
#include <mutex>
#include <string>
#include <string_view>
#include <thread>

#include <ios_virtual_controller.h>
#include <ios_lossless_scaler.h>
#include <os/locale.h>
#include <os/logger.h>
#include <os/media.h>
#include <os/process.h>
#include <os/user.h>
#include <os/version.h>

// Lightweight CADisplayLink driver that explicitly declares CAFrameRateRange to iOS ProMotion LTPO
// and feeds exact hardware VSync phase timestamps to the dedicated MetalFX frame pacer thread.
// NOTE: Never acquires drawables or submits Metal work on the UIKit main thread!
@interface MarathonProMotionDriver : NSObject
@property (nonatomic, strong) CADisplayLink *displayLink;
- (void)applyTargetFps:(int)fps suspended:(BOOL)suspended;
@end

@implementation MarathonProMotionDriver
- (void)onTick:(CADisplayLink *)link {
    if (link) {
        MarathonIOS_OnProMotionVSync(link.timestamp, link.targetTimestamp);
    }
}

- (void)applyTargetFps:(int)fps suspended:(BOOL)suspended {
    const NSInteger maxHz = [UIScreen mainScreen] ? [UIScreen mainScreen].maximumFramesPerSecond : 60;
    if (maxHz <= 65) {
        // On 60Hz non-ProMotion displays (iPhone 11–16 non-Pro, iPhone 12 Pro, SE), NEVER attach a
        // CADisplayLink to the busy SDL main RunLoop: missing main-thread CADisplayLink commit deadlines
        // interferes with QuartzCore drawable retirement and collapses 60 FPS -> 40 FPS!
        if (self.displayLink) {
            [self.displayLink invalidate];
            self.displayLink = nil;
        }
        return;
    }
    if (!self.displayLink) {
        self.displayLink = [CADisplayLink displayLinkWithTarget:self selector:@selector(onTick:)];
        [self.displayLink addToRunLoop:[NSRunLoop mainRunLoop] forMode:NSRunLoopCommonModes];
    }
    if (suspended) {
        self.displayLink.paused = YES;
        return;
    }
    if (@available(iOS 15.0, *)) {
        // CRITICAL: Always keep ProMotion on the 120Hz VBlank grid (8.33ms) while active in foreground!
        // 120Hz divides evenly into 120 (1x), 60 (2x), 40 (3x), and 30 (4x) FPS.
        // Clamping CADisplayLink to 30-40Hz or 48-60Hz causes any 0.5ms overrun to snap to the next
        // 33ms/16ms VBlank, collapsing 60 FPS -> 33 FPS and 30 FPS -> 22 FPS!
        // 120 FPS modes (Boost / Ultra / Advanced 120): strictly pin 120Hz so iOS notification banners
        // never knock ProMotion down to 80Hz/60Hz mid-gameplay (Low Power Mode still falls back to 60Hz automatically).
        // 60 FPS modes (Normal / Eco): prefer 60Hz LTPO for cooler OLED power while keeping 120Hz max
        // headroom so transient VBlank hiccups never snap down to 30Hz!
        CAFrameRateRange range = (fps >= 100)
            ? CAFrameRateRangeMake(120.0f, 120.0f, 120.0f)
            : CAFrameRateRangeMake(60.0f, 120.0f, 60.0f);
        self.displayLink.preferredFrameRateRange = range;
    }
    self.displayLink.paused = NO;
}
@end

namespace {

static std::mutex g_logFileMutex;
static FILE* g_logFile = nullptr;
static int g_logFd = -1;
static std::atomic<bool> g_logDirty{false};
static std::mutex g_perfLogMutex;
static FILE* g_perfLogFile = nullptr;
static std::atomic<uint64_t> g_bootMonotonicMs{0};
static std::atomic<bool> g_diagInitialized{false};
static std::atomic<bool> g_lowPowerMode{false};

static std::atomic<bool> g_watchdogArmed{false};
static std::atomic<uint64_t> g_lastMainHbMs{0};
static std::atomic<const char*> g_lastMainPhase{"boot"};
static std::atomic<uint64_t> g_lastRenderHbMs{0};
static std::atomic<const char*> g_lastRenderPhase{"idle"};
static std::atomic<uint64_t> g_hbFrameCount{0};
static std::atomic<int> g_stallDumpStage{0};

// App foreground/background & AirPlay TV display-swap lifecycle state (prevents kIOGPUCommandBufferCallbackErrorBackgroundExecutionNotPermitted & orphaned CAMetalLayer crashes)
static std::atomic<bool> g_appSuspended{false};
static std::atomic<bool> g_displaySwapParked{false};
static std::atomic<bool> g_renderThreadInFlight{false};
static std::atomic<bool> g_swapChainForceResync{false};
static std::atomic<bool> g_tvModeActive{false};
static std::atomic<bool> g_lifecycleRegistered{false};
static std::mutex g_suspendMutex;
static std::condition_variable g_suspendCv;
static std::mutex g_renderIdleMutex;
static std::condition_variable g_renderIdleCv;

extern "C" void MarathonIOS_ResetMetalLayerCache(void) __attribute__((weak));

// ProMotion LTPO target FPS & event-driven Thermal Guardian state
// Guest simulation is strictly 60Hz (Sonic '06 speed breaks at != 60Hz); ProMotion pins 120Hz when 2x FrameGen is active!
static std::atomic<int> g_targetFps{60};
static std::atomic<int> g_thermalState{0}; // 0=Nominal, 1=Fair, 2=Serious, 3=Critical
static std::atomic<int> g_effectiveTargetFps{60};
static MarathonProMotionDriver *g_proMotionDriver = nil;

static uint64_t MonotonicNowMs() {
    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<uint64_t>(ts.tv_sec) * 1000ULL + static_cast<uint64_t>(ts.tv_nsec) / 1000000ULL;
}

static uint64_t CurrentTidHash() {
    uint64_t tid = 0;
    pthread_threadid_np(nullptr, &tid);
    return tid;
}

static bool IsUrgentLogTag(const char* tag) {
    if (!tag) return false;
    return std::strcmp(tag, "ERR") == 0 ||
           std::strcmp(tag, "WARN") == 0 ||
           std::strcmp(tag, "BOOT") == 0 ||
           std::strcmp(tag, "LIFECYCLE") == 0 ||
           std::strcmp(tag, "WATCHDOG") == 0 ||
           std::strcmp(tag, "METAL_ERR") == 0 ||
           std::strcmp(tag, "METAL_WARN") == 0 ||
           std::strcmp(tag, "METAL_INFO") == 0 ||
           std::strcmp(tag, "THERMAL") == 0 ||
           std::strcmp(tag, "AUTOCFG") == 0 ||
           std::strcmp(tag, "TERMINATE") == 0 ||
           std::strcmp(tag, "NS_EXC") == 0 ||
           std::strcmp(tag, "TVAUDIO") == 0 ||
           std::strcmp(tag, "TVMODE") == 0;
}

// ============================================================================
// TV Mode Audio Router & 5.1 -> 3D Split DSP Engine
// - Mode 0 (TV): All game audio on TV via AVAudioSessionCategoryPlayback (HDMI / AirPlay)
// - Mode 1 (iPhone): Routes all game audio to iPhone built-in stereo speakers via MultiRoute
//   (on AirPlay drops only AirPlay audio while keeping video alive, zero mic permission;
//    on dual-port HDMI+Speaker mutes HDMI channels and drives built-in stereo speakers)
// - Mode 2 (3D Split): Splits Sonic '06's native 6-channel 5.1 Xbox 360 surround mix in real time:
//   * TV stream = wide stereo BGM music + bass/LFE + subtle rear ambience (vocals ducked)
//   * iPhone stream = crisp Center dialogues/voices + positional 3D rear/transient SFX w/ ITD crossfeed
//   * Drives both HDMI TV + iPhone stereo speakers simultaneously via CoreAudio RemoteIO MultiRoute
//     when iOS exposes dual hardware ports, or applies 3D spatial widening on single-port AirPlay.
// ============================================================================
struct DualAudioQuadFrame {
    float tvL;
    float tvR;
    float phL;
    float phR;
};

static constexpr uint32_t kDualAudioRingCap  = 8192; // ~170ms @ 48kHz (power of 2)
static constexpr uint32_t kDualAudioRingMask = kDualAudioRingCap - 1u;

static DualAudioQuadFrame g_dualAudioRing[kDualAudioRingCap];
static std::atomic<uint32_t> g_dualRingWrite{0};
static std::atomic<uint32_t> g_dualRingRead{0};

static std::mutex g_tvAudioMutex;
static AudioUnit g_dualAudioUnit = nullptr;
static bool g_dualAudioUnitRunning = false;
static std::atomic<bool> g_tvAudioSelfReconfiguring{false};
static std::atomic<int>  g_tvAudioMode{MARATHON_TV_AUDIO_TV};
static std::atomic<bool> g_hasDualAudioPorts{false};
static std::atomic<bool> g_multiRouteOwnsOutput{false};
static std::atomic<bool> g_tvAudioRoutedToPhone{false};

// Real-time channel topology read exclusively by RemoteIO callback via atomics
static std::atomic<int> g_dualTotalCh{0};
static std::atomic<int> g_dualTvChStart{-1};
static std::atomic<int> g_dualTvChCount{0};
static std::atomic<int> g_dualPhChStart{-1};
static std::atomic<int> g_dualPhChCount{0};

// Last-sample exponential decay on underflow so ring underruns never click/pop
static float g_rtLastTvL = 0.0f;
static float g_rtLastTvR = 0.0f;
static float g_rtLastPhL = 0.0f;
static float g_rtLastPhR = 0.0f;

// Single-producer 5.1 -> 3D Split DSP state (accessed exclusively on AudioThread)
struct Marathon3DSplitDSP {
    // 1st-order HPF @ ~280 Hz & LPF @ ~3800 Hz for vocal-band isolation on Center/Mid
    float midLowState = 0.0f;
    float midVocalLpState = 0.0f;
    // High-band (>1.4 kHz) transient detector for sharp SFX (rings, homing, jumps, impacts)
    float hpPrevL = 0.0f, hpOutL = 0.0f;
    float hpPrevR = 0.0f, hpOutR = 0.0f;
    float envFastL = 0.0f, envSlowL = 0.001f;
    float envFastR = 0.0f, envSlowR = 0.001f;
    // 12-sample (~0.25 ms @ 48 kHz) ITD crossfeed micro-delay for Apple stereo near-field 3D depth
    static constexpr uint32_t kDelayLen = 16;
    static constexpr uint32_t kDelayMask = kDelayLen - 1u;
    float delayBL[kDelayLen]{};
    float delayBR[kDelayLen]{};
    uint32_t delayIdx = 0;

    static inline float SoftClip(float x) {
        return std::tanh(x);
    }

    void ProcessFrame(const float* in6chPlanar,
                      uint32_t frameCount,
                      int mode,
                      bool dualHardware,
                      float* outStereoInterleaved) {
        static constexpr float kAlphaLow280   = 0.0353f;
        static constexpr float kAlphaVocal3k8 = 0.3320f;
        static constexpr float kHpR1k4        = 0.8450f;
        static constexpr float kEnvFast       = 0.0080f;  // ~2.6 ms
        static constexpr float kEnvSlow       = 0.00045f; // ~46 ms

        uint32_t wIdx = g_dualRingWrite.load(std::memory_order_relaxed);
        const uint32_t rIdx = g_dualRingRead.load(std::memory_order_acquire);
        // Cap ring backlog to ~95 ms (4608 frames) so dual-port lip-sync stays ultra-tight
        if (dualHardware && (wIdx - rIdx) > 4608u) {
            g_dualRingRead.store(wIdx - 1024u, std::memory_order_release);
        }

        for (uint32_t i = 0; i < frameCount; ++i) {
            const float fl  = in6chPlanar[0 * frameCount + i];
            const float fr  = in6chPlanar[1 * frameCount + i];
            const float c   = in6chPlanar[2 * frameCount + i];
            const float lfe = in6chPlanar[3 * frameCount + i];
            const float bl  = in6chPlanar[4 * frameCount + i];
            const float br  = in6chPlanar[5 * frameCount + i];

            const float fullL = fl + c * 0.75f + bl + lfe * 0.25f;
            const float fullR = fr + c * 0.75f + br + lfe * 0.25f;

            if (mode == MARATHON_TV_AUDIO_PHONE) {
                if (dualHardware) {
                    g_dualAudioRing[wIdx & kDualAudioRingMask] = { 0.0f, 0.0f, SoftClip(fullL), SoftClip(fullR) };
                    ++wIdx;
                } else if (outStereoInterleaved) {
                    outStereoInterleaved[i * 2 + 0] = fullL;
                    outStereoInterleaved[i * 2 + 1] = fullR;
                }
                continue;
            }

            // MARATHON_TV_AUDIO_3D_SPLIT:
            // 1. Mid/Side decomposition on Front L/R
            const float mid  = 0.5f * (fl + fr);
            const float side = 0.5f * (fl - fr);

            // Split Mid into bass (<280 Hz), vocal/dialogue band (280..3800 Hz), and air (>3800 Hz)
            midLowState += kAlphaLow280 * (mid - midLowState);
            const float midAbove280 = mid - midLowState;
            midVocalLpState += kAlphaVocal3k8 * (midAbove280 - midVocalLpState);
            const float midVocal = midVocalLpState;
            const float midAir   = midAbove280 - midVocal;

            // 2. High-band (>1.4 kHz) transient SFX extraction on FL/FR
            hpOutL = kHpR1k4 * (hpOutL + fl - hpPrevL);
            hpPrevL = fl;
            hpOutR = kHpR1k4 * (hpOutR + fr - hpPrevR);
            hpPrevR = fr;

            const float absHpL = std::fabs(hpOutL);
            const float absHpR = std::fabs(hpOutR);
            envFastL += kEnvFast * (absHpL - envFastL);
            envSlowL += kEnvSlow * (absHpL - envSlowL);
            envFastR += kEnvFast * (absHpR - envFastR);
            envSlowR += kEnvSlow * (absHpR - envSlowR);

            // Transient factor [0..1] spikes on sharp SFX (rings, jumps, hits) while staying low on steady music
            const float ratioL = envFastL / (envSlowL + 0.004f);
            const float ratioR = envFastR / (envSlowR + 0.004f);
            const float transGainL = std::fmin(1.0f, std::fmax(0.0f, (ratioL - 1.35f) * 0.55f));
            const float transGainR = std::fmin(1.0f, std::fmax(0.0f, (ratioR - 1.35f) * 0.55f));
            const float transL = hpOutL * transGainL;
            const float transR = hpOutR * transGainR;

            // 3. 0.25 ms ITD micro-delay crossfeed on rear surrounds for tactile 3D positioning
            delayBL[delayIdx & kDelayMask] = bl;
            delayBR[delayIdx & kDelayMask] = br;
            const float blDel = delayBL[(delayIdx - 12u) & kDelayMask];
            const float brDel = delayBR[(delayIdx - 12u) & kDelayMask];
            ++delayIdx;

            // 4. TV Stream = Lush Wide Stereo Background Music Bed (voices & sharp foreground SFX ducked)
            const float tvL = SoftClip((side * 1.05f + midLowState + midAir * 0.72f + midVocal * 0.20f + lfe * 0.45f + bl * 0.16f - transL * 0.45f) * 0.94f);
            const float tvR = SoftClip((-side * 1.05f + midLowState + midAir * 0.72f + midVocal * 0.20f + lfe * 0.45f + br * 0.16f - transR * 0.45f) * 0.94f);

            // 5. iPhone Stereo Speakers Stream = Crisp Voices/Dialogues + Positional 3D SFX
            const float voiceCenter = c * 1.15f + midVocal * 0.68f;
            const float sfx3DL = bl * 0.90f - brDel * 0.18f + transL * 0.85f;
            const float sfx3DR = br * 0.90f - blDel * 0.18f + transR * 0.85f;
            const float phL = SoftClip((voiceCenter + sfx3DL) * 0.90f);
            const float phR = SoftClip((voiceCenter + sfx3DR) * 0.90f);

            if (dualHardware) {
                g_dualAudioRing[wIdx & kDualAudioRingMask] = { tvL, tvR, phL, phR };
                ++wIdx;
            } else if (outStereoInterleaved) {
                // Single-port 3D Spatial Fallback (e.g. AirPlay where iOS forbids simultaneous MultiRoute):
                // Wide stereo BGM bed + elevated center dialogue + ITD Haas 3D surround positioning
                const float spL = SoftClip((side * 1.24f + midLowState + midAir * 0.92f + c * 1.08f + midVocal * 0.96f + bl * 0.95f - brDel * 0.22f + lfe * 0.30f) * 0.88f);
                const float spR = SoftClip((-side * 1.24f + midLowState + midAir * 0.92f + c * 1.08f + midVocal * 0.96f + br * 0.95f - blDel * 0.22f + lfe * 0.30f) * 0.88f);
                outStereoInterleaved[i * 2 + 0] = spL;
                outStereoInterleaved[i * 2 + 1] = spR;
            }
        }

        if (dualHardware) {
            g_dualRingWrite.store(wIdx, std::memory_order_release);
        }
    }
};

static Marathon3DSplitDSP g_3dSplitDsp;

static OSStatus DualRouteRenderCallback(void* inRefCon,
                                        AudioUnitRenderActionFlags* ioActionFlags,
                                        const AudioTimeStamp* inTimeStamp,
                                        UInt32 inBusNumber,
                                        UInt32 inNumberFrames,
                                        AudioBufferList* ioData) {
    (void)inRefCon;
    (void)ioActionFlags;
    (void)inTimeStamp;
    (void)inBusNumber;
    if (!ioData || ioData->mNumberBuffers == 0) return noErr;

    const int numBufs  = static_cast<int>(ioData->mNumberBuffers);
    const int tvStart  = g_dualTvChStart.load(std::memory_order_relaxed);
    const int tvCount  = g_dualTvChCount.load(std::memory_order_relaxed);
    const int phStart  = g_dualPhChStart.load(std::memory_order_relaxed);
    const int phCount  = g_dualPhChCount.load(std::memory_order_relaxed);

    // Zero all output buffers first (covers any unused surround/extra channels cleanly)
    for (int b = 0; b < numBufs; ++b) {
        if (ioData->mBuffers[b].mData && ioData->mBuffers[b].mDataByteSize > 0) {
            std::memset(ioData->mBuffers[b].mData, 0, ioData->mBuffers[b].mDataByteSize);
        }
    }

    float* tvBufL = (tvStart >= 0 && tvStart < numBufs) ? static_cast<float*>(ioData->mBuffers[tvStart].mData) : nullptr;
    float* tvBufR = (tvStart >= 0 && tvCount >= 2 && (tvStart + 1) < numBufs) ? static_cast<float*>(ioData->mBuffers[tvStart + 1].mData) : nullptr;
    float* phBufL = (phStart >= 0 && phStart < numBufs) ? static_cast<float*>(ioData->mBuffers[phStart].mData) : nullptr;
    float* phBufR = (phStart >= 0 && phCount >= 2 && (phStart + 1) < numBufs) ? static_cast<float*>(ioData->mBuffers[phStart + 1].mData) : nullptr;

    uint32_t rIdx = g_dualRingRead.load(std::memory_order_relaxed);
    const uint32_t wIdx = g_dualRingWrite.load(std::memory_order_acquire);
    const uint32_t avail = wIdx - rIdx;

    for (UInt32 i = 0; i < inNumberFrames; ++i) {
        float tvL, tvR, phL, phR;
        if (i < avail) {
            const DualAudioQuadFrame& f = g_dualAudioRing[(rIdx + i) & kDualAudioRingMask];
            tvL = f.tvL;
            tvR = f.tvR;
            phL = f.phL;
            phR = f.phR;
            g_rtLastTvL = tvL;
            g_rtLastTvR = tvR;
            g_rtLastPhL = phL;
            g_rtLastPhR = phR;
        } else {
            // Smooth exponential fade-out on underflow (zero digital click)
            g_rtLastTvL *= 0.96f;
            g_rtLastTvR *= 0.96f;
            g_rtLastPhL *= 0.96f;
            g_rtLastPhR *= 0.96f;
            tvL = g_rtLastTvL;
            tvR = g_rtLastTvR;
            phL = g_rtLastPhL;
            phR = g_rtLastPhR;
        }

        if (tvBufL) tvBufL[i] = tvBufR ? tvL : 0.5f * (tvL + tvR);
        if (tvBufR) tvBufR[i] = tvR;
        if (phBufL) phBufL[i] = phBufR ? phL : 0.5f * (phL + phR);
        if (phBufR) phBufR[i] = phR;
    }

    const uint32_t consumed = (avail < inNumberFrames) ? avail : inNumberFrames;
    g_dualRingRead.store(rIdx + consumed, std::memory_order_release);
    return noErr;
}

static void StopDualAudioUnitLocked() {
    g_multiRouteOwnsOutput.store(false, std::memory_order_release);
    if (g_dualAudioUnit) {
        if (g_dualAudioUnitRunning) {
            AudioOutputUnitStop(g_dualAudioUnit);
            g_dualAudioUnitRunning = false;
        }
        AudioUnitUninitialize(g_dualAudioUnit);
        AudioComponentInstanceDispose(g_dualAudioUnit);
        g_dualAudioUnit = nullptr;
    }
    g_dualRingRead.store(0, std::memory_order_relaxed);
    g_dualRingWrite.store(0, std::memory_order_relaxed);
    g_rtLastTvL = g_rtLastTvR = g_rtLastPhL = g_rtLastPhR = 0.0f;
}

static bool StartDualAudioUnitLocked(int totalChannels, int tvStart, int tvCount, int phStart, int phCount) {
    StopDualAudioUnitLocked();
    if (totalChannels < 2 || totalChannels > 16) return false;

    AudioComponentDescription desc{};
    desc.componentType         = kAudioUnitType_Output;
    desc.componentSubType      = kAudioUnitSubType_RemoteIO;
    desc.componentManufacturer = kAudioUnitManufacturer_Apple;
    desc.componentFlags        = 0;
    desc.componentFlagsMask    = 0;

    AudioComponent comp = AudioComponentFindNext(nullptr, &desc);
    if (!comp) return false;

    AudioUnit au = nullptr;
    if (AudioComponentInstanceNew(comp, &au) != noErr || !au) return false;

    UInt32 enableOut = 1;
    UInt32 disableIn = 0;
    AudioUnitSetProperty(au, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Output, 0, &enableOut, sizeof(enableOut));
    AudioUnitSetProperty(au, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Input,  1, &disableIn, sizeof(disableIn));

    AudioStreamBasicDescription asbd{};
    asbd.mSampleRate       = 48000.0;
    asbd.mFormatID         = kAudioFormatLinearPCM;
    asbd.mFormatFlags      = kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked | kAudioFormatFlagIsNonInterleaved;
    asbd.mFramesPerPacket  = 1;
    asbd.mChannelsPerFrame = static_cast<UInt32>(totalChannels);
    asbd.mBitsPerChannel   = 32;
    asbd.mBytesPerPacket   = sizeof(float);
    asbd.mBytesPerFrame    = sizeof(float);

    OSStatus st = AudioUnitSetProperty(au, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &asbd, sizeof(asbd));
    if (st != noErr) {
        AudioComponentInstanceDispose(au);
        return false;
    }

    AURenderCallbackStruct cb{};
    cb.inputProc       = DualRouteRenderCallback;
    cb.inputProcRefCon = nullptr;
    st = AudioUnitSetProperty(au, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, 0, &cb, sizeof(cb));
    if (st != noErr) {
        AudioComponentInstanceDispose(au);
        return false;
    }

    g_dualTotalCh.store(totalChannels, std::memory_order_relaxed);
    g_dualTvChStart.store(tvStart, std::memory_order_relaxed);
    g_dualTvChCount.store(tvCount, std::memory_order_relaxed);
    g_dualPhChStart.store(phStart, std::memory_order_relaxed);
    g_dualPhChCount.store(phCount, std::memory_order_relaxed);

    st = AudioUnitInitialize(au);
    if (st != noErr) {
        AudioComponentInstanceDispose(au);
        return false;
    }

    st = AudioOutputUnitStart(au);
    if (st != noErr) {
        AudioUnitUninitialize(au);
        AudioComponentInstanceDispose(au);
        return false;
    }

    g_dualAudioUnit = au;
    g_dualAudioUnitRunning = true;
    g_multiRouteOwnsOutput.store(true, std::memory_order_release);
    return true;
}

static bool IsExternalTVAudioPort(AVAudioSessionPort portType) {
    if (!portType) return false;
    return [portType isEqualToString:AVAudioSessionPortHDMI] ||
           [portType isEqualToString:@"DisplayPort"] ||
           [portType isEqualToString:AVAudioSessionPortAirPlay] ||
           [portType isEqualToString:AVAudioSessionPortLineOut];
}

static bool IsLocalPhoneAudioPort(AVAudioSessionPort portType) {
    if (!portType) return false;
    return [portType isEqualToString:AVAudioSessionPortBuiltInSpeaker] ||
           [portType isEqualToString:AVAudioSessionPortHeadphones];
}

static void ApplyTVAudioRoutingNow() {
    std::lock_guard<std::mutex> lock(g_tvAudioMutex);
    AVAudioSession *session = [AVAudioSession sharedInstance];
    const bool tvActive  = g_tvModeActive.load(std::memory_order_acquire);
    const bool suspended = g_appSuspended.load(std::memory_order_acquire);
    const int  mode      = g_tvAudioMode.load(std::memory_order_acquire);

    g_tvAudioSelfReconfiguring.store(true, std::memory_order_release);

    if (suspended) {
        StopDualAudioUnitLocked();
        g_tvAudioSelfReconfiguring.store(false, std::memory_order_release);
        return;
    }

    // Handheld mode or TV-Only audio mode: clean native AVAudioSessionCategoryPlayback
    if (!tvActive || mode == MARATHON_TV_AUDIO_TV) {
        StopDualAudioUnitLocked();
        g_hasDualAudioPorts.store(false, std::memory_order_release);
        g_tvAudioRoutedToPhone.store(false, std::memory_order_release);
        NSError *err = nil;
        [session setCategory:AVAudioSessionCategoryPlayback
                        mode:AVAudioSessionModeDefault
                     options:0
                       error:&err];
        [session setActive:YES error:&err];
        if (tvActive) {
            MarathonIOS_LogLine("TVAUDIO", "Mode=TV -> AVAudioSessionCategoryPlayback (full game audio on TV)");
        }
        g_tvAudioSelfReconfiguring.store(false, std::memory_order_release);
        return;
    }

    // TV Mode with iPhone Audio or 3D Split Audio:
    // Switch to AVAudioSessionCategoryMultiRoute (zero mic permission, zero orange dot!)
    // - Over HDMI/wired MultiRoute: exposes both HDMI + Built-in Speaker/Headphones when supported by hardware
    // - Over AirPlay mirroring: detaches AirPlay audio ONLY (keeping video alive) and routes audio to iPhone speakers!
    NSError *err = nil;
    BOOL catOk = [session setCategory:AVAudioSessionCategoryMultiRoute
                                 mode:AVAudioSessionModeDefault
                              options:0
                                error:&err];
    if (catOk) {
        [session setActive:YES error:&err];
    }

    // Inspect flattened global output channel map across all active MultiRoute output ports
    int offset = 0;
    int tvStart = -1, tvCount = 0;
    int phStart = -1, phCount = 0;
    NSMutableString *routeDesc = [NSMutableString string];

    NSArray<AVAudioSessionPortDescription *> *outputs = session.currentRoute.outputs;
    for (AVAudioSessionPortDescription *outPort in outputs) {
        int chCount = static_cast<int>(outPort.channels.count);
        if (chCount <= 0) {
            chCount = (outputs.count == 1) ? static_cast<int>(MAX(2, session.outputNumberOfChannels)) : 2;
        }
        if (routeDesc.length > 0) [routeDesc appendString:@", "];
        [routeDesc appendFormat:@"%@(%d@%d)", outPort.portType ?: @"?", chCount, offset];

        if (IsExternalTVAudioPort(outPort.portType) && tvStart < 0) {
            tvStart = offset;
            tvCount = chCount;
        } else if (IsLocalPhoneAudioPort(outPort.portType) && phStart < 0) {
            phStart = offset;
            phCount = chCount;
        } else if ([outPort.portType isEqualToString:AVAudioSessionPortUSBAudio]) {
            if (tvStart >= 0 && phStart < 0) {
                phStart = offset;
                phCount = chCount;
            } else if (tvStart < 0) {
                tvStart = offset;
                tvCount = chCount;
            }
        }
        offset += chCount;
    }

    const int maxCh = static_cast<int>(MAX(offset, session.maximumOutputNumberOfChannels));
    const bool dualPorts = (tvStart >= 0 && tvCount > 0 && phStart >= 0 && phCount > 0 && maxCh >= 2);
    g_hasDualAudioPorts.store(dualPorts, std::memory_order_release);

    if (dualPorts) {
        [session setPreferredSampleRate:48000.0 error:nil];
        [session setPreferredOutputNumberOfChannels:offset error:nil];
        bool started = StartDualAudioUnitLocked(offset, tvStart, tvCount, phStart, phCount);
        g_tvAudioRoutedToPhone.store(started, std::memory_order_release);
        char buf[320];
        std::snprintf(buf, sizeof(buf),
                      "Mode=%s DualPort=YES started=%d totalCh=%d tv=[%d..%d] phone=[%d..%d] ports=[%s]",
                      mode == MARATHON_TV_AUDIO_3D_SPLIT ? "3D_SPLIT" : "PHONE",
                      started ? 1 : 0, offset,
                      tvStart, tvStart + tvCount - 1,
                      phStart, phStart + phCount - 1,
                      routeDesc.UTF8String);
        MarathonIOS_LogLine("TVAUDIO", buf);
    } else {
        StopDualAudioUnitLocked();
        if (mode == MARATHON_TV_AUDIO_PHONE) {
            const bool onPhone = (phStart >= 0 && phCount > 0);
            g_tvAudioRoutedToPhone.store(onPhone, std::memory_order_release);
            char buf[320];
            std::snprintf(buf, sizeof(buf),
                          "Mode=PHONE DualPort=NO onPhone=%d ports=[%s]",
                          onPhone ? 1 : 0, routeDesc.UTF8String);
            MarathonIOS_LogLine("TVAUDIO", buf);
        } else {
            // 3D Split requested on single-port route (e.g. AirPlay blocks MultiRoute per Apple QA1803):
            // Keep Playback active on TV with real-time 5.1 -> 3D Spatial DSP active!
            g_tvAudioRoutedToPhone.store(false, std::memory_order_release);
            [session setCategory:AVAudioSessionCategoryPlayback
                            mode:AVAudioSessionModeDefault
                         options:0
                           error:&err];
            [session setActive:YES error:&err];
            char buf[320];
            std::snprintf(buf, sizeof(buf),
                          "Mode=3D_SPLIT DualPort=NO -> 3D Spatial DSP on TV (AirPlay/single-port) ports=[%s]",
                          routeDesc.UTF8String);
            MarathonIOS_LogLine("TVAUDIO", buf);
        }
    }

    g_tvAudioSelfReconfiguring.store(false, std::memory_order_release);
}

static void WriteRawLogLocked(const char* tag, const char* msg) {
    if (!g_logFile) return;
    uint64_t now = MonotonicNowMs();
    uint64_t boot = g_bootMonotonicMs.load(std::memory_order_relaxed);
    double elapsedSec = (now >= boot) ? (static_cast<double>(now - boot) / 1000.0) : 0.0;
    std::fprintf(g_logFile, "[+%8.3fs][T:%06llx][%s] %s\n",
                 elapsedSec,
                 static_cast<unsigned long long>(CurrentTidHash() & 0xFFFFFFULL),
                 tag ? tag : "INFO",
                 msg ? msg : "");
    // Avoid synchronous NAND fflush() on gameplay INFO spam at 120 FPS; watchdog flushes every 2s.
    if (IsUrgentLogTag(tag)) {
        std::fflush(g_logFile);
        g_logDirty.store(false, std::memory_order_relaxed);
    } else {
        g_logDirty.store(true, std::memory_order_relaxed);
    }
}

static int ComputeEffectiveTargetFps(int userFps, int thermal) {
    (void)userFps;
    (void)thermal;
    // When 2x Frame Generation is active, ProMotion display cadence pins 120Hz while guest simulation stays at 60Hz (true 1x speed).
    const int fgOut = MarathonIOS_GetFrameGenOutputFPS();
    if (fgOut >= 100) {
        return 120;
    }
    // Without FrameGen, Sonic '06 guest simulation MUST stay locked at 60Hz (30Hz = slow-motion, 120Hz = 2x fast-forward!).
    return 60;
}

static void RefreshThermalAndProMotion(bool logChange) {
    int thermal = 0;
    switch ([NSProcessInfo processInfo].thermalState) {
        case NSProcessInfoThermalStateNominal:  thermal = 0; break;
        case NSProcessInfoThermalStateFair:     thermal = 1; break;
        case NSProcessInfoThermalStateSerious:  thermal = 2; break;
        case NSProcessInfoThermalStateCritical: thermal = 3; break;
        default:                                thermal = 0; break;
    }
    int prevThermal = g_thermalState.exchange(thermal, std::memory_order_acq_rel);
    int userFps = g_targetFps.load(std::memory_order_acquire);
    int eff = ComputeEffectiveTargetFps(userFps, thermal);
    int prevEff = g_effectiveTargetFps.exchange(eff, std::memory_order_acq_rel);

    MarathonIOS_ApplyProMotionRefreshRate(eff);

    if (logChange && (prevThermal != thermal || prevEff != eff)) {
        static const char* kThermalNames[4] = { "Nominal", "Fair", "Serious", "Critical" };
        char buf[160];
        std::snprintf(buf, sizeof(buf),
                      "Thermal=%s -> effectiveFPS=%d (userTarget=%d)",
                      kThermalNames[thermal & 3], eff, userFps);
        MarathonIOS_LogLine("THERMAL", buf);
        MarathonIOS_PerfLogEvent("THERMAL", buf);
    }
}

static void SafeWriteFd(int fd, const char* str) {
    if (fd < 0 || !str) return;
    size_t len = std::strlen(str);
    while (len > 0) {
        ssize_t n = write(fd, str, len);
        if (n <= 0) break;
        str += n;
        len -= static_cast<size_t>(n);
    }
}

static void SignalCrashHandler(int sig) {
    int fd = g_logFd;
    if (fd >= 0) {
        char hdr[160];
        std::snprintf(hdr, sizeof(hdr),
                      "\n================ FATAL SIGNAL %d ================\n"
                      "MainPhase=%s | RenderPhase=%s | Frames=%llu\n",
                      sig,
                      g_lastMainPhase.load(std::memory_order_relaxed),
                      g_lastRenderPhase.load(std::memory_order_relaxed),
                      static_cast<unsigned long long>(g_hbFrameCount.load(std::memory_order_relaxed)));
        SafeWriteFd(fd, hdr);
        void* frames[64];
        int count = backtrace(frames, 64);
        backtrace_symbols_fd(frames, count, fd);
        SafeWriteFd(fd, "================ END SIGNAL ================\n");
        fsync(fd);
    }
    signal(sig, SIG_DFL);
    raise(sig);
}

static void FormatSymbol(uintptr_t addr, char* outBuf, size_t outSize) {
    Dl_info info{};
    if (addr != 0 && dladdr(reinterpret_cast<const void*>(addr), &info) != 0) {
        const char* img = info.dli_fname ? std::strrchr(info.dli_fname, '/') : nullptr;
        const char* imgName = img ? (img + 1) : (info.dli_fname ? info.dli_fname : "?");
        if (info.dli_sname) {
            uintptr_t off = addr - reinterpret_cast<uintptr_t>(info.dli_saddr);
            std::snprintf(outBuf, outSize, "%s!%s+0x%lx", imgName, info.dli_sname, static_cast<unsigned long>(off));
        } else {
            uintptr_t off = addr - reinterpret_cast<uintptr_t>(info.dli_fbase);
            std::snprintf(outBuf, outSize, "%s+0x%lx", imgName, static_cast<unsigned long>(off));
        }
    } else {
        std::snprintf(outBuf, outSize, "0x%lx", static_cast<unsigned long>(addr));
    }
}

static void DumpAllThreadsToLog(uint64_t stallMs) {
    std::lock_guard<std::mutex> lock(g_logFileMutex);
    if (!g_logFile) return;

    uint64_t now = MonotonicNowMs();
    uint64_t renderAge = now - g_lastRenderHbMs.load(std::memory_order_relaxed);
    std::fprintf(g_logFile,
                 "\n================ FREEZE WATCHDOG: STALL %llums (frames=%llu) ================\n"
                 "MainPhase=%s (age=%llums) | RenderPhase=%s (age=%llums)\n",
                 static_cast<unsigned long long>(stallMs),
                 static_cast<unsigned long long>(g_hbFrameCount.load(std::memory_order_relaxed)),
                 g_lastMainPhase.load(std::memory_order_relaxed),
                 static_cast<unsigned long long>(stallMs),
                 g_lastRenderPhase.load(std::memory_order_relaxed),
                 static_cast<unsigned long long>(renderAge));

    thread_act_array_t threads = nullptr;
    mach_msg_type_number_t threadCount = 0;
    mach_port_t selfThread = mach_thread_self();
    kern_return_t kr = task_threads(mach_task_self(), &threads, &threadCount);
    if (kr == KERN_SUCCESS && threads != nullptr) {
        std::fprintf(g_logFile, "Active Mach threads: %u\n", static_cast<unsigned int>(threadCount));
        for (mach_msg_type_number_t i = 0; i < threadCount; ++i) {
            if (threads[i] == selfThread) {
                mach_port_deallocate(mach_task_self(), threads[i]);
                continue;
            }
            thread_basic_info_data_t basicInfo{};
            mach_msg_type_number_t basicCount = THREAD_BASIC_INFO_COUNT;
            int runState = -1;
            int cpuUsage = 0;
            if (thread_info(threads[i], THREAD_BASIC_INFO,
                            reinterpret_cast<thread_info_t>(&basicInfo), &basicCount) == KERN_SUCCESS) {
                runState = basicInfo.run_state;
                cpuUsage = basicInfo.cpu_usage;
            }
#if defined(__aarch64__) || defined(__arm64__)
            arm_thread_state64_t ts{};
            mach_msg_type_number_t stateCount = ARM_THREAD_STATE64_COUNT;
            if (thread_get_state(threads[i], ARM_THREAD_STATE64,
                                 reinterpret_cast<thread_state_t>(&ts), &stateCount) == KERN_SUCCESS) {
                uintptr_t pc = static_cast<uintptr_t>(arm_thread_state64_get_pc(ts));
                uintptr_t lr = static_cast<uintptr_t>(arm_thread_state64_get_lr(ts));
                char pcSym[192]{};
                char lrSym[192]{};
                FormatSymbol(pc, pcSym, sizeof(pcSym));
                FormatSymbol(lr, lrSym, sizeof(lrSym));
                std::fprintf(g_logFile,
                             "  [T#%02u port=0x%x state=%d cpu=%d] PC=%s | LR=%s\n",
                             static_cast<unsigned int>(i),
                             static_cast<unsigned int>(threads[i]),
                             runState, cpuUsage, pcSym, lrSym);
            } else {
                std::fprintf(g_logFile, "  [T#%02u port=0x%x state=%d cpu=%d] (thread_get_state unavailable)\n",
                             static_cast<unsigned int>(i),
                             static_cast<unsigned int>(threads[i]),
                             runState, cpuUsage);
            }
#else
            std::fprintf(g_logFile, "  [T#%02u port=0x%x state=%d cpu=%d]\n",
                         static_cast<unsigned int>(i),
                         static_cast<unsigned int>(threads[i]),
                         runState, cpuUsage);
#endif
            mach_port_deallocate(mach_task_self(), threads[i]);
        }
        vm_deallocate(mach_task_self(),
                      reinterpret_cast<vm_address_t>(threads),
                      static_cast<vm_size_t>(threadCount) * sizeof(thread_act_t));
    } else {
        std::fprintf(g_logFile, "task_threads failed: kr=%d\n", static_cast<int>(kr));
    }
    mach_port_deallocate(mach_task_self(), selfThread);

    std::fprintf(g_logFile, "================ END FREEZE WATCHDOG ================\n");
    std::fflush(g_logFile);
    if (g_logFd >= 0) fsync(g_logFd);
}

static void RegisterIOSLifecycleObservers() {
    bool expected = false;
    if (!g_lifecycleRegistered.compare_exchange_strong(expected, true)) return;

    auto registerBlock = ^{
        NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
        [nc addObserverForName:UIApplicationWillResignActiveNotification
                        object:nil
                         queue:[NSOperationQueue mainQueue]
                    usingBlock:^(__unused NSNotification *note) {
            MarathonIOS_SetAppSuspended(true);
        }];
        [nc addObserverForName:UIApplicationDidEnterBackgroundNotification
                        object:nil
                         queue:[NSOperationQueue mainQueue]
                    usingBlock:^(__unused NSNotification *note) {
            MarathonIOS_SetAppSuspended(true);
        }];
        [nc addObserverForName:UIApplicationDidBecomeActiveNotification
                        object:nil
                         queue:[NSOperationQueue mainQueue]
                    usingBlock:^(__unused NSNotification *note) {
            MarathonIOS_SetAppSuspended(false);
        }];
        [nc addObserverForName:NSProcessInfoThermalStateDidChangeNotification
                        object:nil
                         queue:[NSOperationQueue mainQueue]
                    usingBlock:^(__unused NSNotification *note) {
            RefreshThermalAndProMotion(true);
        }];
        g_lowPowerMode.store([[NSProcessInfo processInfo] isLowPowerModeEnabled] ? true : false, std::memory_order_release);
        [nc addObserverForName:NSProcessInfoPowerStateDidChangeNotification
                        object:nil
                         queue:[NSOperationQueue mainQueue]
                    usingBlock:^(__unused NSNotification *note) {
            const bool lpmNow = [[NSProcessInfo processInfo] isLowPowerModeEnabled] ? true : false;
            const bool prev = g_lowPowerMode.exchange(lpmNow, std::memory_order_acq_rel);
            if (prev != lpmNow) {
                const char* msg = lpmNow
                    ? "Low Power Mode ON — iOS caps CPU/GPU clocks & frame rate (~40 FPS on 60Hz devices)"
                    : "Low Power Mode OFF — full iOS CPU/GPU clocks restored";
                MarathonIOS_LogLine("POWER", msg);
                MarathonIOS_PerfLogEvent("POWER", msg);
            }
        }];
        [nc addObserverForName:AVAudioSessionInterruptionNotification
                        object:[AVAudioSession sharedInstance]
                         queue:[NSOperationQueue mainQueue]
                    usingBlock:^(NSNotification *note) {
            NSNumber *typeNum = note.userInfo[AVAudioSessionInterruptionTypeKey];
            if (!typeNum) return;
            if (typeNum.unsignedIntegerValue == AVAudioSessionInterruptionTypeBegan) {
                std::lock_guard<std::mutex> lock(g_tvAudioMutex);
                StopDualAudioUnitLocked();
            } else if (typeNum.unsignedIntegerValue == AVAudioSessionInterruptionTypeEnded) {
                if (g_tvModeActive.load(std::memory_order_acquire) && !g_appSuspended.load(std::memory_order_acquire)) {
                    ApplyTVAudioRoutingNow();
                }
            }
        }];
        [nc addObserverForName:AVAudioSessionRouteChangeNotification
                        object:[AVAudioSession sharedInstance]
                         queue:[NSOperationQueue mainQueue]
                    usingBlock:^(NSNotification *note) {
            if (g_tvAudioSelfReconfiguring.load(std::memory_order_acquire)) return;
            NSNumber *reasonNum = note.userInfo[AVAudioSessionRouteChangeReasonKey];
            NSUInteger reason = reasonNum ? reasonNum.unsignedIntegerValue : 0;
            if (reason == AVAudioSessionRouteChangeReasonNewDeviceAvailable ||
                reason == AVAudioSessionRouteChangeReasonOldDeviceUnavailable ||
                reason == AVAudioSessionRouteChangeReasonRouteConfigurationChange) {
                if (g_tvModeActive.load(std::memory_order_acquire) && !g_appSuspended.load(std::memory_order_acquire)) {
                    ApplyTVAudioRoutingNow();
                }
            }
        }];
        RefreshThermalAndProMotion(false);
    };

    if ([NSThread isMainThread]) {
        registerBlock();
    } else {
        dispatch_async(dispatch_get_main_queue(), registerBlock);
    }
}

static void StartFreezeWatchdogThread() {
    std::thread([]() {
        pthread_setname_np("MarathonIOSWatchdog");
        // Pin watchdog strictly to Apple Silicon E-cores (zero interference with 120 FPS P-cores)
        pthread_set_qos_class_self_np(QOS_CLASS_BACKGROUND, 0);
        static constexpr uint64_t kThresholdsMs[3] = { 4000, 12000, 30000 };
        uint32_t tick = 0;
        while (true) {
            std::this_thread::sleep_for(std::chrono::seconds(1));
            ++tick;
            if ((tick & 1u) == 0u && g_logDirty.exchange(false, std::memory_order_relaxed)) {
                std::lock_guard<std::mutex> lock(g_logFileMutex);
                if (g_logFile) std::fflush(g_logFile);
            }
            if (!g_appSuspended.load(std::memory_order_acquire) && !g_displaySwapParked.load(std::memory_order_acquire)) {
                MarathonIOS_PerfLogTick1Hz();
            }
            if (!g_watchdogArmed.load(std::memory_order_acquire)) continue;
            if (g_appSuspended.load(std::memory_order_acquire) || g_displaySwapParked.load(std::memory_order_acquire)) {
                uint64_t nowPaused = MonotonicNowMs();
                g_lastMainHbMs.store(nowPaused, std::memory_order_release);
                g_lastRenderHbMs.store(nowPaused, std::memory_order_release);
                g_stallDumpStage.store(0, std::memory_order_relaxed);
                continue;
            }
            uint64_t now = MonotonicNowMs();
            uint64_t last = g_lastMainHbMs.load(std::memory_order_acquire);
            if (now <= last) continue;
            uint64_t stallMs = now - last;
            int stage = g_stallDumpStage.load(std::memory_order_relaxed);
            if (stage < 3 && stallMs >= kThresholdsMs[stage]) {
                g_stallDumpStage.store(stage + 1, std::memory_order_relaxed);
                DumpAllThreadsToLog(stallMs);
            }
        }
    }).detach();
}

static void EnsureDiagnosticsInitialized() {
    if (g_diagInitialized.load(std::memory_order_acquire)) return;
    bool expected = false;
    if (!g_diagInitialized.compare_exchange_strong(expected, true)) return;

    g_bootMonotonicMs.store(MonotonicNowMs(), std::memory_order_relaxed);
    g_lastMainHbMs.store(g_bootMonotonicMs.load(), std::memory_order_relaxed);
    g_lastRenderHbMs.store(g_bootMonotonicMs.load(), std::memory_order_relaxed);

    std::filesystem::path root = os::process::GetExecutableRoot();
    std::filesystem::path logPath = root / "ios_debug.log";
    std::filesystem::path prevPath = root / "ios_debug_prev.log";

    std::error_code ec;
    if (std::filesystem::exists(logPath, ec)) {
        std::filesystem::rename(logPath, prevPath, ec);
    }

    std::filesystem::path perfPath = root / "ios_perf.log";
    std::filesystem::path perfPrevPath = root / "ios_perf_prev.log";
    if (std::filesystem::exists(perfPath, ec)) {
        std::filesystem::rename(perfPath, perfPrevPath, ec);
    }

    char hwModel[64] = "unknown";
    size_t hwLen = sizeof(hwModel) - 1;
    sysctlbyname("hw.machine", hwModel, &hwLen, nullptr, 0);
    NSOperatingSystemVersion osVer = [[NSProcessInfo processInfo] operatingSystemVersion];
    unsigned long long ramMiB = [[NSProcessInfo processInfo] physicalMemory] / (1024ULL * 1024ULL);
    const BOOL lowPower = [[NSProcessInfo processInfo] isLowPowerModeEnabled];
    id cadObj = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CADisableMinimumFrameDurationOnPhone"];
    const BOOL cadPlist = [cadObj respondsToSelector:@selector(boolValue)] ? [cadObj boolValue] : NO;
    NSString *bundleIdStr = [[NSBundle mainBundle] bundleIdentifier] ?: @"unknown";
    NSString *appVerStr = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"0.9.0";
    NSString *buildNumStr = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @"1";

    {
        std::lock_guard<std::mutex> lock(g_logFileMutex);
        g_logFile = std::fopen(logPath.c_str(), "wb");
        if (g_logFile) {
            g_logFd = fileno(g_logFile);
            std::fprintf(g_logFile,
                         "=== MarathonRecomp iOS Debug Log ===\n"
                         "App: v%s (build %s) | BundleID: %s\n"
                         "Device: %s | iOS %ld.%ld.%ld | RAM: %llu MiB\n"
                         "LogPath: %s\n"
                         "====================================\n",
                         appVerStr.UTF8String,
                         buildNumStr.UTF8String,
                         bundleIdStr.UTF8String,
                         hwModel,
                         static_cast<long>(osVer.majorVersion),
                         static_cast<long>(osVer.minorVersion),
                         static_cast<long>(osVer.patchVersion),
                         ramMiB,
                         logPath.c_str());
            std::fflush(g_logFile);
        }
    }

    {
        std::lock_guard<std::mutex> plock(g_perfLogMutex);
        g_perfLogFile = std::fopen(perfPath.c_str(), "wb");
        if (g_perfLogFile) {
            UIScreen *scr = [UIScreen mainScreen];
            const int scrMaxHz = scr ? static_cast<int>([scr maximumFramesPerSecond]) : 60;
            const double scrScale = scr ? static_cast<double>(scr.nativeScale) : 2.0;
            const CGRect scrBounds = scr ? scr.bounds : CGRectZero;
            std::fprintf(g_perfLogFile,
                         "=== MarathonRecomp iOS Performance & FrameGen Telemetry Log ===\n"
                         "App=v%s (build %s) | Device=%s | iOS=%ld.%ld.%ld | RAM=%lluMiB | BundleID=%s\n"
                         "Screen=%.0fx%.0fpt nativeScale=%.2fx (%.0fx%.0fpx) maxFPS=%dHz | Plist120Hz=%d | LowPowerMode=%d\n"
                         "PerfLogPath=%s\n"
                         "Columns: [t] baseFPS outFPS(plume/pacer) | cfgFPS tgtBase mode up fg | vsyncHz thermal lpm | res(swap/vp/int/scene/drw scale outScale resScale) | cpuMs(pace/acq/waitF/enc) gpuMs(plume/pacer) | pacer(sub/ok/ovw/early/nilL/nilD/szM/nilCb/errCb nextDrwMs=avg/max)\n"
                         "===============================================================\n",
                         appVerStr.UTF8String,
                         buildNumStr.UTF8String,
                         hwModel,
                         static_cast<long>(osVer.majorVersion),
                         static_cast<long>(osVer.minorVersion),
                         static_cast<long>(osVer.patchVersion),
                         ramMiB,
                         bundleIdStr.UTF8String,
                         scrBounds.size.width, scrBounds.size.height, scrScale,
                         scrBounds.size.width * scrScale, scrBounds.size.height * scrScale,
                         scrMaxHz, cadPlist ? 1 : 0, lowPower ? 1 : 0,
                         perfPath.c_str());
            std::fflush(g_perfLogFile);
        }
    }

    signal(SIGSEGV, SignalCrashHandler);
    signal(SIGBUS,  SignalCrashHandler);
    signal(SIGABRT, SignalCrashHandler);
    signal(SIGILL,  SignalCrashHandler);
    signal(SIGTRAP, SignalCrashHandler);
    signal(SIGFPE,  SignalCrashHandler);

    std::set_terminate([]() {
        std::lock_guard<std::mutex> lock(g_logFileMutex);
        WriteRawLogLocked("TERMINATE", "std::terminate invoked (unhandled C++ exception)");
        if (g_logFd >= 0) {
            void* frames[48];
            int count = backtrace(frames, 48);
            backtrace_symbols_fd(frames, count, g_logFd);
            fsync(g_logFd);
        }
        std::abort();
    });

    NSSetUncaughtExceptionHandler([](NSException *ex) {
        std::lock_guard<std::mutex> lock(g_logFileMutex);
        std::string info = std::string(ex.name ? ex.name.UTF8String : "NSException") + ": " +
                           (ex.reason ? ex.reason.UTF8String : "(no reason)");
        WriteRawLogLocked("NS_EXC", info.c_str());
        for (NSString *sym in ex.callStackSymbols) {
            WriteRawLogLocked("NS_EXC", sym.UTF8String);
        }
        if (g_logFd >= 0) fsync(g_logFd);
    });

    RegisterIOSLifecycleObservers();
    StartFreezeWatchdogThread();
}

} // anonymous namespace

extern "C" {

void MarathonIOS_LogLine(const char* tag, const char* msg) {
    EnsureDiagnosticsInitialized();
    std::lock_guard<std::mutex> lock(g_logFileMutex);
    WriteRawLogLocked(tag, msg);
}

void MarathonIOS_PerfLogWriteRaw(const char* line) {
    EnsureDiagnosticsInitialized();
    if (!line) return;
    uint64_t now = MonotonicNowMs();
    uint64_t boot = g_bootMonotonicMs.load(std::memory_order_relaxed);
    double elapsedSec = (now >= boot) ? (static_cast<double>(now - boot) / 1000.0) : 0.0;
    std::lock_guard<std::mutex> plock(g_perfLogMutex);
    if (!g_perfLogFile) return;
    std::fprintf(g_perfLogFile, "[+%7.2fs] %s\n", elapsedSec, line);
    std::fflush(g_perfLogFile);
}

void MarathonIOS_Heartbeat(const char* phase) {
    if (!g_diagInitialized.load(std::memory_order_acquire)) {
        EnsureDiagnosticsInitialized();
    }
    if (phase) {
        g_lastMainPhase.store(phase, std::memory_order_relaxed);
    }
    // Only sample clock_gettime once per completed frame (eliminates 480 syscalls/sec at 120 FPS)
    const bool isFrameEnd = (phase && std::strcmp(phase, "Video::Present:Done") == 0);
    if (isFrameEnd || !g_watchdogArmed.load(std::memory_order_relaxed)) {
        g_lastMainHbMs.store(MonotonicNowMs(), std::memory_order_release);
        if (isFrameEnd) {
            g_hbFrameCount.fetch_add(1, std::memory_order_relaxed);
        }
        if (g_stallDumpStage.load(std::memory_order_relaxed) != 0) {
            g_stallDumpStage.store(0, std::memory_order_relaxed);
            MarathonIOS_LogLine("WATCHDOG", "Heartbeat resumed after stall.");
        }
        g_watchdogArmed.store(true, std::memory_order_release);
    }
}

void MarathonIOS_RenderHeartbeat(const char* phase) {
    if (phase) {
        g_lastRenderPhase.store(phase, std::memory_order_relaxed);
    }
    static std::atomic<uint32_t> s_renderTick{0};
    if ((s_renderTick.fetch_add(1, std::memory_order_relaxed) & 7u) == 0u) {
        g_lastRenderHbMs.store(MonotonicNowMs(), std::memory_order_release);
    }
}

static inline bool IsRenderingPaused() {
    return g_appSuspended.load(std::memory_order_acquire) ||
           g_displaySwapParked.load(std::memory_order_acquire);
}

static void WaitForRenderThreadIdle(int timeoutMs) {
    if (!g_renderThreadInFlight.load(std::memory_order_acquire)) return;
    std::unique_lock<std::mutex> lock(g_renderIdleMutex);
    g_renderIdleCv.wait_for(lock, std::chrono::milliseconds(timeoutMs), []() {
        return !g_renderThreadInFlight.load(std::memory_order_acquire);
    });
}

bool MarathonIOS_IsAppSuspended(void) {
    return IsRenderingPaused();
}

void MarathonIOS_RenderThreadEnter(void) {
    if (IsRenderingPaused()) {
        std::unique_lock<std::mutex> lock(g_suspendMutex);
        g_suspendCv.wait(lock, []() {
            return !IsRenderingPaused();
        });
    }
    g_renderThreadInFlight.store(true, std::memory_order_release);
}

void MarathonIOS_RenderThreadLeave(void) {
    g_renderThreadInFlight.store(false, std::memory_order_release);
    {
        std::lock_guard<std::mutex> lock(g_renderIdleMutex);
    }
    g_renderIdleCv.notify_all();
}

void MarathonIOS_VideoParkForDisplaySwap(bool park) {
    EnsureDiagnosticsInitialized();
    const bool prev = g_displaySwapParked.exchange(park, std::memory_order_acq_rel);
    if (park) {
        if (!prev) {
            MarathonIOS_LosslessOnSuspendChanged(true);
        }
        // Synchronously drain any in-flight Metal command submission on g_renderThread (bounded wait, zero UIKit deadlock)
        WaitForRenderThreadIdle(300);
        if (!prev) {
            MarathonIOS_LogLine("TVMODE", "Metal render pipeline parked safely for external display handoff");
        }
    } else {
        g_swapChainForceResync.store(true, std::memory_order_release);
        if (MarathonIOS_ResetMetalLayerCache != nullptr) {
            MarathonIOS_ResetMetalLayerCache();
        }
        if (!g_appSuspended.load(std::memory_order_acquire)) {
            uint64_t now = MonotonicNowMs();
            g_lastMainHbMs.store(now, std::memory_order_release);
            g_lastRenderHbMs.store(now, std::memory_order_release);
            g_stallDumpStage.store(0, std::memory_order_relaxed);
            MarathonIOS_LosslessOnSuspendChanged(false);
            {
                std::lock_guard<std::mutex> lock(g_suspendMutex);
            }
            g_suspendCv.notify_all();
            RefreshThermalAndProMotion(false);
            if (prev) {
                MarathonIOS_LogLine("TVMODE", "Metal render pipeline resumed with forced swapchain resync");
            }
        }
    }
}

void MarathonIOS_RequestSwapChainResync(void) {
    g_swapChainForceResync.store(true, std::memory_order_release);
    if (MarathonIOS_ResetMetalLayerCache != nullptr) {
        MarathonIOS_ResetMetalLayerCache();
    }
}

bool MarathonIOS_ConsumeSwapChainResync(void) {
    return g_swapChainForceResync.exchange(false, std::memory_order_acq_rel);
}

bool MarathonIOS_IsTVModeActive(void) {
    return g_tvModeActive.load(std::memory_order_acquire);
}

void MarathonIOS_SetTVModeActive(bool active) {
    const bool prev = g_tvModeActive.exchange(active, std::memory_order_acq_rel);
    if (prev != active) {
        ApplyTVAudioRoutingNow();
    }
}

void MarathonIOS_SetTVAudioMode(int mode) {
    if (mode < MARATHON_TV_AUDIO_TV || mode > MARATHON_TV_AUDIO_3D_SPLIT) {
        mode = MARATHON_TV_AUDIO_TV;
    }
    g_tvAudioMode.store(mode, std::memory_order_release);
    if (g_tvModeActive.load(std::memory_order_acquire)) {
        ApplyTVAudioRoutingNow();
    }
}

int MarathonIOS_GetTVAudioMode(void) {
    return g_tvAudioMode.load(std::memory_order_acquire);
}

bool MarathonIOS_HasSimultaneousDualAudioPorts(void) {
    return g_hasDualAudioPorts.load(std::memory_order_acquire);
}

bool MarathonIOS_IsTVAudioRoutedToPhone(void) {
    return g_tvAudioRoutedToPhone.load(std::memory_order_acquire);
}

bool MarathonIOS_ProcessXAudioFrame(const float* in6chPlanar,
                                    uint32_t frameCount,
                                    float* outStereoInterleaved) {
    if (!in6chPlanar || frameCount == 0) return false;
    if (!g_tvModeActive.load(std::memory_order_acquire)) return false;

    const int mode = g_tvAudioMode.load(std::memory_order_acquire);
    if (mode == MARATHON_TV_AUDIO_TV) return false;

    const bool dualHardware = g_multiRouteOwnsOutput.load(std::memory_order_acquire);
    g_3dSplitDsp.ProcessFrame(in6chPlanar, frameCount, mode, dualHardware, outStereoInterleaved);
    return dualHardware;
}

void MarathonIOS_SetAppSuspended(bool suspended) {
    EnsureDiagnosticsInitialized();
    bool prev = g_appSuspended.exchange(suspended, std::memory_order_acq_rel);
    if (prev == suspended) return;

    if (suspended) {
        MarathonIOS_LosslessOnSuspendChanged(true);
        MarathonIOS_ResetVirtualControllerInputs();
        MarathonIOS_ApplyProMotionRefreshRate(g_effectiveTargetFps.load(std::memory_order_acquire));
        {
            std::lock_guard<std::mutex> lock(g_tvAudioMutex);
            StopDualAudioUnitLocked();
        }
        // Drain any in-flight Metal command buffer on g_renderThread before iOS revokes GPU access!
        WaitForRenderThreadIdle(300);
        MarathonIOS_LogLine("LIFECYCLE", "App suspended (lock/background) — pausing Metal submissions & ProMotion cleanly");
    } else {
        g_swapChainForceResync.store(true, std::memory_order_release);
        if (MarathonIOS_ResetMetalLayerCache != nullptr) {
            MarathonIOS_ResetMetalLayerCache();
        }
        // Only unpark GPU when display-swap handoff isn't actively holding the park lock (e.g. AirPlay unlock retry!)
        if (!g_displaySwapParked.load(std::memory_order_acquire)) {
            uint64_t now = MonotonicNowMs();
            g_lastMainHbMs.store(now, std::memory_order_release);
            g_lastRenderHbMs.store(now, std::memory_order_release);
            g_stallDumpStage.store(0, std::memory_order_relaxed);
            MarathonIOS_LosslessOnSuspendChanged(false);
            {
                std::lock_guard<std::mutex> lock(g_suspendMutex);
            }
            g_suspendCv.notify_all();
            RefreshThermalAndProMotion(false);
            if (g_tvModeActive.load(std::memory_order_acquire)) {
                ApplyTVAudioRoutingNow();
            }
        }
        MarathonIOS_LogLine("LIFECYCLE", "App active (foreground/unlocked) — resuming Metal rendering immediately");
    }
}

void MarathonIOS_WaitUntilActive(void) {
    if (!IsRenderingPaused()) return;

    if ([NSThread isMainThread]) {
        // Pump CFRunLoop so UIKit's UIApplicationDidBecomeActiveNotification & AirPlay scene reconnection deliver immediately (zero deadlock!)
        while (IsRenderingPaused()) {
            CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.025, true);
            uint64_t now = MonotonicNowMs();
            g_lastMainHbMs.store(now, std::memory_order_release);
        }
        uint64_t now = MonotonicNowMs();
        g_lastMainHbMs.store(now, std::memory_order_release);
        g_lastRenderHbMs.store(now, std::memory_order_release);
    } else {
        std::unique_lock<std::mutex> lock(g_suspendMutex);
        g_suspendCv.wait(lock, []() {
            return !IsRenderingPaused();
        });
    }
}

void MarathonIOS_ApplyProMotionRefreshRate(int targetFps) {
    const BOOL suspended = IsRenderingPaused() ? YES : NO;
    static std::atomic<int> s_lastAppliedKey{-1};
    const int key = (targetFps << 1) | (suspended ? 1 : 0);
    if (s_lastAppliedKey.exchange(key, std::memory_order_acq_rel) == key) return;

    auto updateBlock = ^{
        if (!g_proMotionDriver) {
            g_proMotionDriver = [[MarathonProMotionDriver alloc] init];
        }
        [g_proMotionDriver applyTargetFps:targetFps suspended:suspended];
    };
    if ([NSThread isMainThread]) {
        updateBlock();
    } else {
        dispatch_async(dispatch_get_main_queue(), updateBlock);
    }
}

void MarathonIOS_SetTargetFPS(int fps) {
    (void)fps;
    // Strictly lock Sonic '06 guest simulation to 60 FPS (30 FPS = slow-motion, 120 FPS native = 2x fast-forward!).
    // 120 FPS output is always delivered via 60Hz simulation + 2x MetalFX Frame Generation (true 1x game & cutscene speed).
    const int normalized = 60;

    const int prev = g_targetFps.exchange(normalized, std::memory_order_acq_rel);
    const int eff = ComputeEffectiveTargetFps(normalized, g_thermalState.load(std::memory_order_acquire));
    const int prevEff = g_effectiveTargetFps.exchange(eff, std::memory_order_acq_rel);
    if (prev != normalized || prevEff != eff) {
        MarathonIOS_ApplyProMotionRefreshRate(eff);
    }
}

int MarathonIOS_GetTargetFPS(void) {
    return g_targetFps.load(std::memory_order_acquire);
}

int MarathonIOS_GetEffectiveTargetFPS(void) {
    return g_effectiveTargetFps.load(std::memory_order_acquire);
}

int MarathonIOS_GetThermalState(void) {
    return g_thermalState.load(std::memory_order_acquire);
}

bool MarathonIOS_IsLowPowerModeEnabled(void) {
    return g_lowPowerMode.load(std::memory_order_acquire);
}

void MarathonIOS_NotifyFrameGenChanged(void) {
    RefreshThermalAndProMotion(true);
}

void MarathonIOS_GetHardwareProfile(MarathonIOSHardwareProfile* outProfile) {
    if (!outProfile) return;
    EnsureDiagnosticsInitialized();

    const uint64_t ramBytes = [[NSProcessInfo processInfo] physicalMemory];
    const uint32_t ramMiB = static_cast<uint32_t>(ramBytes / (1024ULL * 1024ULL));

    __block int maxHz = 60;
    __block float scale = 2.0f;
    __block bool isPad = false;
    auto queryUI = ^{
        UIScreen *screen = [UIScreen mainScreen];
        if (screen) {
            maxHz = static_cast<int>([screen maximumFramesPerSecond]);
            if (maxHz < 60) maxHz = 60;
            scale = static_cast<float>(screen.nativeScale);
            if (scale < 1.0f) scale = 2.0f;
        }
        isPad = ([UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPad);
    };
    if ([NSThread isMainThread]) {
        queryUI();
    } else {
        dispatch_sync(dispatch_get_main_queue(), queryUI);
    }

    static int s_cachedGpuFamily = -1;
    static bool s_cachedSupportsBC = false;
    if (s_cachedGpuFamily < 0) {
        id<MTLDevice> mtlDev = MTLCreateSystemDefaultDevice();
        int fam = 6;
        bool bc = false;
        if (mtlDev) {
            if (@available(iOS 17.0, *)) {
                if ([mtlDev supportsFamily:MTLGPUFamilyApple9]) fam = 9;
                else if ([mtlDev supportsFamily:MTLGPUFamilyApple8]) fam = 8;
                else if ([mtlDev supportsFamily:MTLGPUFamilyApple7]) fam = 7;
                else if ([mtlDev supportsFamily:MTLGPUFamilyApple6]) fam = 6;
                else fam = 5;
            } else {
                if ([mtlDev supportsFamily:MTLGPUFamilyApple8]) fam = 8;
                else if ([mtlDev supportsFamily:MTLGPUFamilyApple7]) fam = 7;
                else if ([mtlDev supportsFamily:MTLGPUFamilyApple6]) fam = 6;
                else fam = 5;
            }
            if (@available(iOS 16.4, *)) {
                if ([mtlDev respondsToSelector:@selector(supportsBCTextureCompression)]) {
                    bc = (mtlDev.supportsBCTextureCompression == YES);
                }
            }
        }
        s_cachedGpuFamily = fam;
        s_cachedSupportsBC = bc;
    }

    MarathonIOSHardwareProfile p{};
    p.ramMiB = ramMiB;
    p.maxRefreshHz = maxHz;
    p.screenScale = scale;
    p.isPad = isPad;
    p.gpuFamily = s_cachedGpuFamily;
    p.supportsBC = s_cachedSupportsBC;
    // 120 FPS (Boost / Ultra / FrameGen) is only meaningful on 120Hz ProMotion screens with sufficient GPU/RAM headroom
    // (iPhone 13 Pro / 14 Pro / 15 Pro / 16 Pro, and M1-M4 iPad Pro). Strictly disabled on all 60Hz & <=4GB devices.
    p.supports120Hz = (maxHz >= 120) && (ramMiB >= 5500) && (p.gpuFamily >= 8 || ramMiB >= 7500);

    // Smart mobile thermal tiering paired with native Apple MetalFX (iPhone 16 Pro A18 Pro):
    // - Tier 3 (ProMotion 120Hz): 60 FPS base render cap + 75% Retina output (1967x905 = 345 PPI on 6.3" OLED)
    //   + 0.65x internal 3D (1278x588, Xbox 360 720p-class ultrawide -> ~55% fewer shaded pixels than 1894x871!)
    //   + x512 shadows & Eighth reflections -> cuts base GPU from 13-16ms down to ~6-8ms (50% thermal headroom!)
    //   + Single-Owner Deferred 2x FrameGen -> locked 120 FPS in gameplay while keeping A18 Pro cool!
    if (ramMiB >= 7500 && maxHz >= 120) {
        p.tier = 3;
        p.recommendedFps = 60;
        p.recommendedResScale = 0.65f;
        p.recommendedAA = 0;         // Off (saves tile bandwidth; CAS/MetalFX keeps edges crisp)
        p.recommendedShadowRes = 0;  // x512 (major GPU savings in Sonic '06 cascaded shadow maps)
        p.recommendedReflection = 0; // Eighth (major GPU savings on Soleanna water planes)
        p.recommendedRadialBlur = 0; // Off (saves full-screen post-process passes & heat)
        p.recommendedAF = 4;
    } else if (ramMiB >= 7500) {
        // Tier 2: 60Hz Flagship (iPhone 16 / 16 Plus / 16e / 60Hz 8GB iPad Air M1-M3 / iPad mini A17 Pro)
        p.tier = 2;
        p.recommendedFps = 60;
        p.recommendedResScale = isPad ? 0.70f : 0.75f;
        p.recommendedAA = 0;
        p.recommendedShadowRes = 0;  // x512
        p.recommendedReflection = 1; // Quarter
        p.recommendedRadialBlur = 0; // Off
        p.recommendedAF = 4;
    } else if (ramMiB >= 5500) {
        // Tier 1: Mid-High 6GB (iPhone 12 Pro A14, iPhone 13 Pro / 14 / 15 A15-A16, iPad A16) -> locked 60 FPS
        p.tier = 1;
        p.recommendedFps = 60;
        p.recommendedResScale = (p.gpuFamily <= 7) ? 0.85f : 0.75f;
        p.recommendedAA = 0;
        p.recommendedShadowRes = 0;  // x512 (keeps A14/A15/A16 locked at 60 FPS with thermal headroom)
        p.recommendedReflection = 0; // Eighth
        p.recommendedRadialBlur = 0; // Off
        p.recommendedAF = 4;
    } else {
        // Tier 0: Compact / Older 4GB devices (iPhone 11 A13, iPhone 12/13/SE3, iPad Air 4/mini 6/iPad 10) -> locked 60 FPS
        p.tier = 0;
        p.recommendedFps = 60;
        p.recommendedResScale = (p.gpuFamily <= 6) ? 0.70f : 0.75f;
        p.recommendedAA = 0;
        p.recommendedShadowRes = 0;  // x512
        p.recommendedReflection = 0; // Eighth
        p.recommendedRadialBlur = 0; // Off
        p.recommendedAF = 2;
    }

    *outProfile = p;

    char buf[256];
    std::snprintf(buf, sizeof(buf),
                  "tier=%d ram=%uMiB hz=%d scale=%.1fx pad=%d gpuFam=Apple%d bc=%d hz120=%d -> fps=%d resScale=%.2f AA=%d shadow=%d refl=%d blur=%d AF=%d",
                  p.tier, p.ramMiB, p.maxRefreshHz, p.screenScale, p.isPad ? 1 : 0,
                  p.gpuFamily, p.supportsBC ? 1 : 0, p.supports120Hz ? 1 : 0,
                  p.recommendedFps, p.recommendedResScale, p.recommendedAA,
                  p.recommendedShadowRes, p.recommendedReflection, p.recommendedRadialBlur, p.recommendedAF);
    MarathonIOS_LogLine("AUTOCFG", buf);
}

} // extern "C"

namespace os::locale {

std::string ConvertToUTF8(Encoding in_encoding, const std::string& in_rStr) {
    CFStringEncoding cfEncoding = kCFStringEncodingUTF8;
    switch (in_encoding) {
        case Encoding::ShiftJIS:
            cfEncoding = kCFStringEncodingDOSJapanese;
            break;
        default:
            return in_rStr;
    }

    CFDataRef cfData = CFDataCreateWithBytesNoCopy(
        nullptr,
        reinterpret_cast<const UInt8*>(in_rStr.data()),
        static_cast<CFIndex>(in_rStr.size()),
        kCFAllocatorNull
    );
    if (!cfData) return in_rStr;

    CFStringRef cfStr = CFStringCreateFromExternalRepresentation(nullptr, cfData, cfEncoding);
    CFRelease(cfData);
    if (!cfStr) return in_rStr;

    CFDataRef utf8Data = CFStringCreateExternalRepresentation(nullptr, cfStr, kCFStringEncodingUTF8, 0);
    CFRelease(cfStr);
    if (!utf8Data) return in_rStr;

    std::string result(
        reinterpret_cast<const char*>(CFDataGetBytePtr(utf8Data)),
        static_cast<size_t>(CFDataGetLength(utf8Data))
    );
    CFRelease(utf8Data);
    return result;
}

} // namespace os::locale

namespace os::logger {

static os_log_t g_marathonLog = nullptr;

void Init() {
    if (!g_marathonLog) {
        g_marathonLog = os_log_create("com.marathonrecomp.ios", "engine");
    }
    EnsureDiagnosticsInitialized();
}

void Log(const std::string_view str, ELogType type, const char* func) {
    if (!g_marathonLog) Init();
    std::string msg(str);
    const char* level = (type == ELogType::Error) ? "ERR" :
                        (type == ELogType::Warning) ? "WARN" : "INFO";
    if (func) {
        os_log_with_type(g_marathonLog,
                         type == ELogType::Error ? OS_LOG_TYPE_ERROR : OS_LOG_TYPE_INFO,
                         "[%{public}s] %{public}s", func, msg.c_str());
        std::string full = std::string("[") + func + "] " + msg;
        std::lock_guard<std::mutex> lock(g_logFileMutex);
        WriteRawLogLocked(level, full.c_str());
    } else {
        os_log_with_type(g_marathonLog,
                         type == ELogType::Error ? OS_LOG_TYPE_ERROR : OS_LOG_TYPE_INFO,
                         "%{public}s", msg.c_str());
        std::lock_guard<std::mutex> lock(g_logFileMutex);
        WriteRawLogLocked(level, msg.c_str());
    }
}

} // namespace os::logger

namespace os::media {

bool IsExternalMediaPlaying() {
    return [[AVAudioSession sharedInstance] isOtherAudioPlaying] ? true : false;
}

} // namespace os::media

namespace os::process {

std::filesystem::path GetExecutablePath() {
    uint32_t size = PATH_MAX;
    char buf[PATH_MAX] = {};
    if (_NSGetExecutablePath(buf, &size) == 0) {
        return std::filesystem::path(buf);
    }
    return {};
}

std::filesystem::path GetExecutableRoot() {
    NSArray<NSURL *> *paths = [[NSFileManager defaultManager]
        URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask];
    if (paths.count > 0) {
        auto docs = std::filesystem::path(paths.firstObject.fileSystemRepresentation) / "MarathonRecomp";
        std::error_code ec;
        std::filesystem::create_directories(docs, ec);
        return docs;
    }
    return GetExecutablePath().parent_path();
}

std::filesystem::path GetWorkingDirectory() {
    return GetExecutableRoot();
}

bool SetWorkingDirectory(const std::filesystem::path& path) {
    return chdir(path.c_str()) == 0;
}

bool StartProcess(const std::filesystem::path&, const std::vector<std::string>&, std::filesystem::path) {
    // iOS apps cannot spawn child processes. Config restarts are saved to disk;
    // the UI prompts the user to relaunch the app cleanly.
    return false;
}

void CheckConsole() {}

void ShowConsole() {}

} // namespace os::process

namespace os::user {

bool IsDarkTheme() {
    __block bool dark = true;
    auto check = ^{
        UITraitCollection *traits = [UIScreen mainScreen].traitCollection;
        dark = (traits.userInterfaceStyle == UIUserInterfaceStyleDark);
    };
    if ([NSThread isMainThread]) check();
    else dispatch_sync(dispatch_get_main_queue(), check);
    return dark;
}

} // namespace os::user

namespace os::version {

OSVersion GetOSVersion() {
    NSOperatingSystemVersion v = [[NSProcessInfo processInfo] operatingSystemVersion];
    OSVersion out{};
    out.Major = static_cast<uint32_t>(v.majorVersion);
    out.Minor = static_cast<uint32_t>(v.minorVersion);
    out.Build = static_cast<uint32_t>(v.patchVersion);
    return out;
}

} // namespace os::version
