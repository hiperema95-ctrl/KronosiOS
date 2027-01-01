// Clean-room iOS OS Platform Implementation for MarathonRecomp v1.0.0
// Replaces os/macos/* calls that rely on macOS-only APIs or non-writable bundle paths.
// Includes:
// - 5-channel zero-overhead production logging suite in Documents/MarathonRecomp/Logs/ (2 MiB cap/file + ios_debug_last_crash.log)
// - ARM64 Mach freeze watchdog & async-signal-safe fatal crash preservation
// - Zero-stall UIKit lifecycle pause/resume (prevents Metal 00000006 background GPU faults on screen lock / app switch)
// - Native ProMotion 120Hz CADisplayLink driver + event-driven Thermal Guardian (prevents thermal cliff & battery drain)
// - First-launch iOS hardware auto-detection (Tier 3 ProMotion 120Hz flagship for iPhone 15 Pro / 16 Pro)
// - Buffered non-blocking logging + low-overhead per-frame heartbeat

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <Metal/Metal.h>
#import <QuartzCore/QuartzCore.h>
#import <AVFoundation/AVFoundation.h>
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
#include <cstdarg>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <deque>
#include <exception>
#include <filesystem>
#include <mutex>
#include <string>
#include <string_view>
#include <thread>
#include <vector>

#include <ios_virtual_controller.h>
#include <ios_lossless_scaler.h>
#include <ios_cloud_save.h>
#include <ios_mod_manager.h>
#include <os/locale.h>
#include <os/logger.h>
#include <os/media.h>
#include <os/process.h>
#include <os/user.h>
#include <os/version.h>

extern "C" bool KronosCastIsStreaming(void) __attribute__((weak));

// Lightweight CADisplayLink driver that explicitly declares CAFrameRateRange to iOS ProMotion LTPO
// and feeds exact hardware VSync phase timestamps to the dedicated MetalFX frame pacer thread.
// NOTE: Never acquires drawables or submits Metal work on the UIKit main thread!
@interface MarathonProMotionDriver : NSObject
@property (nonatomic, strong) CADisplayLink *displayLink;
@property (nonatomic, assign) BOOL hasAppliedRange;
@property (nonatomic, assign) float lastMinHz;
@property (nonatomic, assign) float lastMaxHz;
@property (nonatomic, assign) float lastPreferredHz;
@property (nonatomic, assign) BOOL lastPaused;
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
        self.hasAppliedRange = NO;
        self.lastPaused = NO;
        return;
    }
    if (!self.displayLink) {
        self.displayLink = [CADisplayLink displayLinkWithTarget:self selector:@selector(onTick:)];
        [self.displayLink addToRunLoop:[NSRunLoop mainRunLoop] forMode:NSRunLoopCommonModes];
        self.hasAppliedRange = NO;
        self.lastPaused = NO;
    }
    const BOOL isExternalTv60Hz = (MarathonIOS_IsTVModeActive() ||
                                   (KronosCastIsStreaming != nullptr && KronosCastIsStreaming())) ? YES : NO;
    const BOOL wantPaused = (suspended || isExternalTv60Hz || (MarathonIOS_IsModRuntimeActive() && fps < 100)) ? YES : NO;
    if (wantPaused) {
        if (!self.lastPaused || !self.displayLink.paused) {
            self.displayLink.paused = YES;
            self.lastPaused = YES;
        }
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
        if (!self.hasAppliedRange ||
            self.lastMinHz != range.minimum ||
            self.lastMaxHz != range.maximum ||
            self.lastPreferredHz != range.preferred) {
            self.displayLink.preferredFrameRateRange = range;
            self.lastMinHz = range.minimum;
            self.lastMaxHz = range.maximum;
            self.lastPreferredHz = range.preferred;
            self.hasAppliedRange = YES;
        }
    }
    if (self.lastPaused || self.displayLink.paused) {
        self.displayLink.paused = NO;
        self.lastPaused = NO;
    }
}
@end

namespace {

// ============================================================================
// 5-Channel Zero-Overhead Production Logging Suite (Documents/MarathonRecomp/Logs/)
//   1. ios_debug.log            - Core boot, lifecycle, Metal/GPU, audio, TV Mode, watchdog, errors
//   2. ios_perf.log             - 1 Hz performance, MetalFX, FrameGen, thermal & GPU/CPU telemetry
//   3. ios_input.log            - Touch/controller, DualSense/haptics, P2 LAN & iPhone Duo events
//   4. ios_cloud_mods.log       - Google Drive Cloud Saves & ChaosLoaderiOS / Mod Loader events
//   5. ios_debug_last_crash.log - Automatic crash preservation (never overwritten by clean sessions)
// Hard 2 MiB cap per file, zero extra threads, zero per-frame disk flushes.
// ============================================================================
static constexpr size_t kMaxSessionLogBytes = 2u * 1024u * 1024u;

struct SessionLogChannel {
    std::mutex mutex;
    FILE* fp = nullptr;
    int fd = -1;
    size_t bytesWritten = 0;
    std::atomic<bool> capped{false};
    std::atomic<bool> dirty{false};
};

static SessionLogChannel g_debugLog;
static SessionLogChannel g_perfLog;
static SessionLogChannel g_inputLog;
static SessionLogChannel g_cloudModsLog;

// Pre-populated fixed C-string paths for 100% async-signal-safe crash preservation
static char g_logDebugPath[1024] = {};
static char g_logLastCrashPath[1024] = {};
static char g_logCrashMarkerPath[1024] = {};

static std::atomic<uint64_t> g_bootMonotonicMs{0};
static std::atomic<bool> g_diagInitialized{false};
static std::atomic<bool> g_lowPowerMode{false};

static std::atomic<bool> g_watchdogArmed{false};
static std::atomic<uint64_t> g_lastMainHbMs{0};
static std::atomic<const char*> g_lastMainPhase{"boot"};
static std::atomic<CFRunLoopRef> g_cachedMainRunLoop{nullptr};
static std::atomic<uint64_t> g_lastRenderHbMs{0};
static std::atomic<const char*> g_lastRenderPhase{"idle"};
static std::atomic<uint64_t> g_hbFrameCount{0};
static std::atomic<int> g_stallDumpStage{0};

// Unified atomic Metal park reason bitmask & foreground/background lifecycle state
// (eliminates split g_appSuspended/g_displaySwapParked orphans across overlays, rapid resign/active bounces, TV handoff & Duo transitions)
static constexpr uint32_t kParkLifecycle     = MARATHON_PARK_LIFECYCLE;
static constexpr uint32_t kParkTVHandoff     = MARATHON_PARK_TV_HANDOFF;
static constexpr uint32_t kParkDuoTransition = MARATHON_PARK_DUO_TRANSITION;
static std::atomic<uint32_t> g_metalParkReasons{0u};
static std::atomic<bool> g_appInBackground{false};
static std::atomic<bool> g_uiAppStateActive{true};
static std::atomic<bool> g_tvHandoffInFlight{false};
static std::atomic<bool> g_renderThreadInFlight{false};
static std::atomic<bool> g_swapChainForceResync{false};
static std::atomic<bool> g_tvModeActive{false};
static std::atomic<bool> g_lifecycleRegistered{false};
static std::mutex g_suspendMutex;
static std::condition_variable g_suspendCv;
static std::mutex g_renderIdleMutex;
static std::condition_variable g_renderIdleCv;

static inline bool IsLifecycleParked() {
    return (g_metalParkReasons.load(std::memory_order_acquire) & kParkLifecycle) != 0u;
}

extern "C" void MarathonIOS_ResetMetalLayerCache(void) __attribute__((weak));
extern "C" void MarathonIOS_DrainPlumeInFlightGPU(void) __attribute__((weak));
extern "C" void MarathonIOS_AudioSuspendOutput(void) __attribute__((weak));
extern "C" bool MarathonIOS_AudioRestartOutput(bool forceReopen) __attribute__((weak));
extern "C" bool MarathonIOS_AudioIsOutputRunning(void) __attribute__((weak));
static void WaitForRenderThreadIdle(int timeoutMs) {
    if (!g_renderThreadInFlight.load(std::memory_order_acquire)) return;
    std::unique_lock<std::mutex> lock(g_renderIdleMutex);
    g_renderIdleCv.wait_for(lock, std::chrono::milliseconds(timeoutMs), []() {
        return !g_renderThreadInFlight.load(std::memory_order_acquire);
    });
}

static std::atomic<bool> g_audioSessionInterrupted{false};
static std::atomic<bool> g_audioPausedByBackground{false};
static std::atomic<uint32_t> g_audioRecoveryGen{0u};
static std::atomic<bool> g_spatial3dDspNeedsReset{false};

// ProMotion LTPO target FPS & event-driven Thermal Guardian state
// Guest simulation is strictly 60Hz (Sonic '06 speed breaks at != 60Hz); ProMotion pins 120Hz when 2x FrameGen is active!
static std::atomic<int> g_targetFps{60};
static std::atomic<int> g_thermalState{0}; // 0=Nominal, 1=Fair, 2=Serious, 3=Critical
static std::atomic<int> g_effectiveTargetFps{60};
static MarathonProMotionDriver *g_proMotionDriver = nil;

static std::atomic<uint64_t> g_diagMainStallMaxUs{0};
static std::atomic<bool> g_diagMainProbeRunning{false};
static std::atomic<bool> g_diagMainProbeInFlight{false};
static std::atomic<uint64_t> g_diagMainProbeStartUs{0};

static uint64_t MonotonicNowMs() {
    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<uint64_t>(ts.tv_sec) * 1000ULL + static_cast<uint64_t>(ts.tv_nsec) / 1000000ULL;
}

static uint64_t MonotonicNowUs() {
    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<uint64_t>(ts.tv_sec) * 1000000ULL + static_cast<uint64_t>(ts.tv_nsec) / 1000ULL;
}

static inline void UpdateAtomicMaxU64(std::atomic<uint64_t>& target, uint64_t val) {
    uint64_t cur = target.load(std::memory_order_relaxed);
    while (val > cur && !target.compare_exchange_weak(cur, val, std::memory_order_acq_rel, std::memory_order_relaxed)) {
    }
}

static dispatch_queue_t GetIOSAudioRecoveryQueue() {
    static dispatch_queue_t s_queue = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        dispatch_queue_attr_t attr = dispatch_queue_attr_make_with_qos_class(
            DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INITIATED, 0);
        s_queue = dispatch_queue_create("com.kronosios.audio.recovery", attr);
    });
    return s_queue;
}

static NSOperationQueue *GetIOSAudioNotificationOpQueue() {
    static NSOperationQueue *s_opQueue = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        s_opQueue = [[NSOperationQueue alloc] init];
        s_opQueue.name = @"com.kronosios.audio.recovery.notifications";
        s_opQueue.maxConcurrentOperationCount = 1;
        s_opQueue.underlyingQueue = GetIOSAudioRecoveryQueue();
    });
    return s_opQueue;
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
           std::strcmp(tag, "CRASH") == 0 ||
           std::strcmp(tag, "METAL_ERR") == 0 ||
           std::strcmp(tag, "METAL_WARN") == 0 ||
           std::strcmp(tag, "METAL_INFO") == 0 ||
           std::strcmp(tag, "THERMAL") == 0 ||
           std::strcmp(tag, "POWER") == 0 ||
           std::strcmp(tag, "AUTOCFG") == 0 ||
           std::strcmp(tag, "TERMINATE") == 0 ||
           std::strcmp(tag, "NS_EXC") == 0 ||
           std::strcmp(tag, "AUDIO3D") == 0 ||
           std::strcmp(tag, "CTRL") == 0 ||
           std::strcmp(tag, "DIAG") == 0 ||
           std::strcmp(tag, "TVMODE") == 0;
}

static bool IsInputLogTag(const char* tag) {
    if (!tag) return false;
    return std::strcmp(tag, "CTRL") == 0 ||
           std::strcmp(tag, "TOUCH") == 0 ||
           std::strcmp(tag, "HAPTICS") == 0 ||
           std::strcmp(tag, "P2") == 0 ||
           std::strcmp(tag, "DUO") == 0;
}

static bool IsCloudModLogTag(const char* tag) {
    if (!tag) return false;
    return std::strcmp(tag, "CloudSave") == 0 ||
           std::strcmp(tag, "MOD") == 0 ||
           std::strcmp(tag, "MODS") == 0 ||
           std::strcmp(tag, "MODCAM") == 0 ||
           std::strcmp(tag, "MODCULL") == 0 ||
           std::strcmp(tag, "U8") == 0;
}

// ============================================================================
// Compact 10-Second Diagnostic Log Recorder (AI-Context-Safe, <= 12 KB cap)
// ============================================================================
struct DiagCollapsedEntry {
    double elapsedSec = 0.0;
    std::string tag;
    std::string text;
    uint32_t count = 1;
};

static constexpr uint64_t kDiagSessionDurationMs  = 10000ULL;
static constexpr size_t   kDiagMaxPreWindowLines  = 20;
static constexpr size_t   kDiagMaxLiveLogEntries  = 56;
static constexpr size_t   kDiagMaxPerfRows        = 24;
static constexpr size_t   kDiagMaxPerfEvents      = 28;
static constexpr size_t   kDiagMaxLineChars       = 190;
static constexpr size_t   kDiagMaxReportBytes     = 12000;

static std::mutex g_diagMutex;
static std::atomic<bool> g_diagSessionActive{false};
static std::atomic<uint64_t> g_diagStartMs{0};
static std::atomic<uint32_t> g_diagWatchdogStalls{0};
static std::atomic<uint32_t> g_diagAudioRouteChanges{0};
static std::atomic<uint32_t> g_diagAudioInterruptions{0};
static std::atomic<uint32_t> g_diagThermalChanges{0};
static std::atomic<uint32_t> g_diagSwapchainResyncs{0};

static std::deque<DiagCollapsedEntry>  g_diagPreWindowRing;
static std::vector<DiagCollapsedEntry> g_diagLiveLogs;
static uint32_t                        g_diagLiveLogsDropped = 0;
static std::vector<std::string>        g_diagPerfRows;
static std::vector<DiagCollapsedEntry> g_diagPerfEvents;
static uint32_t                        g_diagPerfEventsDropped = 0;

static std::string DiagSanitizeLine(const char* src, size_t maxChars) {
    if (!src) return {};
    std::string out;
    out.reserve(std::min<size_t>(maxChars, std::strlen(src)));
    for (size_t i = 0; src[i] != '\0' && out.size() < maxChars; ++i) {
        unsigned char c = static_cast<unsigned char>(src[i]);
        if (c == '\r' || c == '\n' || c == '\t') {
            if (!out.empty() && out.back() != ' ') out.push_back(' ');
        } else if (c >= 0x20 && c < 0x7F) {
            out.push_back(static_cast<char>(c));
        } else if (c >= 0x80) {
            out.push_back(static_cast<char>(c));
        }
    }
    while (!out.empty() && out.back() == ' ') out.pop_back();
    return out;
}

static bool DiagIsAnomalyTag(const char* tag) {
    if (!tag) return false;
    return std::strcmp(tag, "ERR") == 0 ||
           std::strcmp(tag, "WARN") == 0 ||
           std::strcmp(tag, "WATCHDOG") == 0 ||
           std::strcmp(tag, "METAL_ERR") == 0 ||
           std::strcmp(tag, "METAL_WARN") == 0 ||
           std::strcmp(tag, "THERMAL") == 0 ||
           std::strcmp(tag, "POWER") == 0 ||
           std::strcmp(tag, "AUDIO3D") == 0 ||
           std::strcmp(tag, "TVMODE") == 0 ||
           std::strcmp(tag, "CTRL") == 0 ||
           std::strcmp(tag, "TOUCH") == 0 ||
           std::strcmp(tag, "LIFECYCLE") == 0 ||
           std::strcmp(tag, "TERMINATE") == 0 ||
           std::strcmp(tag, "NS_EXC") == 0;
}

static void DiagRecordLogLine(double elapsedSec, const char* tag, const char* msg) {
    const char* safeTag = tag ? tag : "INFO";
    const bool anomaly = DiagIsAnomalyTag(safeTag);
    const bool active = g_diagSessionActive.load(std::memory_order_acquire);
    if (!anomaly && !active) return;

    std::string clean = DiagSanitizeLine(msg, kDiagMaxLineChars);
    if (clean.empty()) return;

    std::lock_guard<std::mutex> lock(g_diagMutex);
    if (anomaly) {
        if (!g_diagPreWindowRing.empty() &&
            g_diagPreWindowRing.back().tag == safeTag &&
            g_diagPreWindowRing.back().text == clean) {
            g_diagPreWindowRing.back().count++;
            g_diagPreWindowRing.back().elapsedSec = elapsedSec;
        } else {
            if (g_diagPreWindowRing.size() >= kDiagMaxPreWindowLines) {
                g_diagPreWindowRing.pop_front();
            }
            g_diagPreWindowRing.push_back({ elapsedSec, safeTag, clean, 1 });
        }
    }
    if (g_diagSessionActive.load(std::memory_order_relaxed)) {
        if (!g_diagLiveLogs.empty() &&
            g_diagLiveLogs.back().tag == safeTag &&
            g_diagLiveLogs.back().text == clean) {
            g_diagLiveLogs.back().count++;
            g_diagLiveLogs.back().elapsedSec = elapsedSec;
        } else if (g_diagLiveLogs.size() < kDiagMaxLiveLogEntries) {
            g_diagLiveLogs.push_back({ elapsedSec, safeTag, clean, 1 });
        } else {
            g_diagLiveLogsDropped++;
        }
    }
}

static void DiagRecordPerfLine(double elapsedSec, const char* line) {
    if (!g_diagSessionActive.load(std::memory_order_acquire) || !line) return;
    const bool modActive = MarathonIOS_IsModRuntimeActive();
    const size_t maxLineChars = modActive ? 320 : kDiagMaxLineChars;
    const size_t maxPerfRows = modActive ? 36 : kDiagMaxPerfRows;
    std::string clean = DiagSanitizeLine(line, maxLineChars);
    if (clean.empty()) return;

    const bool isEvent = (std::strncmp(clean.c_str(), "EVENT", 5) == 0 ||
                          clean.find("PACER_DROP") != std::string::npos ||
                          clean.find("PACER_ERR") != std::string::npos ||
                          clean.find("LATE_DRW") != std::string::npos ||
                          clean.find("THERMAL") != std::string::npos ||
                          clean.find("POWER") != std::string::npos ||
                          clean.find("AUTOFG") != std::string::npos ||
                          clean.find("METALFX") != std::string::npos ||
                          clean.find("CONFIG") != std::string::npos);

    std::lock_guard<std::mutex> lock(g_diagMutex);
    if (!g_diagSessionActive.load(std::memory_order_relaxed)) return;

    if (isEvent) {
        if (!g_diagPerfEvents.empty() && g_diagPerfEvents.back().text == clean) {
            g_diagPerfEvents.back().count++;
            g_diagPerfEvents.back().elapsedSec = elapsedSec;
        } else if (g_diagPerfEvents.size() < kDiagMaxPerfEvents) {
            g_diagPerfEvents.push_back({ elapsedSec, "PERF", clean, 1 });
        } else {
            g_diagPerfEventsDropped++;
        }
    } else if (g_diagPerfRows.size() < maxPerfRows) {
        char rowBuf[384];
        std::snprintf(rowBuf, sizeof(rowBuf), "[+%6.1fs] %s", elapsedSec, clean.c_str());
        g_diagPerfRows.emplace_back(rowBuf);
    }
}

static uint64_t QueryProcessFootprintMiB() {
    task_vm_info_data_t vmInfo{};
    mach_msg_type_number_t count = TASK_VM_INFO_COUNT;
    if (task_info(mach_task_self(), TASK_VM_INFO, reinterpret_cast<task_info_t>(&vmInfo), &count) == KERN_SUCCESS) {
        return static_cast<uint64_t>(vmInfo.phys_footprint / (1024ULL * 1024ULL));
    }
    return 0;
}

// ============================================================================
// Open-Source Algorithmic 3D Audio DSP Engine (48 kHz, 5.1 -> Stereo)
// Clean-room implementation using standard psychoacoustic models (Woodworth ITD,
// spherical-head shadowing, pinna notch filtering, recursive transaural XTC).
// Works natively on iPhone stereo speakers, ANY standard 2ch TV (HDMI / AirPlay,
// including TVs without native spatial audio), and Headphones!
//
// Pipeline per 48 kHz sample from Sonic '06's native 6-channel XAudio2 5.1 mix
// (FL -30 deg, FR +30 deg, C 0 deg, LFE, BL -115 deg, BR +115 deg):
// 1. 5.1 Virtual Speaker Binaural HRTF:
//    - Woodworth spherical-head ITD delay lines (±0.25ms front, ±0.54ms rear)
//    - Frequency-dependent contralateral head-shadow low-pass filters
//    - Pinna front/back localization (7.6 kHz biquad notch on rear BL/BR)
//    - Center dialogue presence clarity (+1.8 dB @ 2.6 kHz)
//    - Psychoacoustic LFE bass-harmonic boost tailored for iPhone speakers
// 2. Decorrelated 6-Tap Early Reflection Virtual Room (out-of-head & beyond-bezel depth)
// 3. Band-Limited Recursive Transaural Crosstalk Cancellation (XTC):
//    - Active across 210 Hz .. 6.4 kHz on TV Speakers (~229us delay) & iPhone Speakers (~125us)
//    - Preserves full sub-bass (<210 Hz) and prevents high-freq comb artifacts (>6.4 kHz)
//    - Bypassed cleanly on Headphones so pure binaural HRTF shines untouched
// 4. Smooth parameter ramping (click-free live switching), DC blocker & soft-knee limiter
// ============================================================================
static std::atomic<int> g_spatialAudioMode{MARATHON_AUDIO_3D_AUTO};
static std::atomic<int> g_detectedAudioProfile{MARATHON_AUDIO_3D_PHONE_SPEAKERS};

struct MarathonSpatial3DDSP {
    struct BiquadState {
        float z1 = 0.0f;
        float z2 = 0.0f;
        inline float Process(float x, float b0, float b1, float b2, float a1, float a2) {
            const float y = b0 * x + z1;
            z1 = b1 * x - a1 * y + z2;
            z2 = b2 * x - a2 * y;
            return y;
        }
    };

    // Woodworth ITD delay lines (power-of-2 ring buffers, >= 32 samples)
    static constexpr uint32_t kItdLen  = 64;
    static constexpr uint32_t kItdMask = kItdLen - 1u;
    float itdFL[kItdLen]{};
    float itdFR[kItdLen]{};
    float itdBL[kItdLen]{};
    float itdBR[kItdLen]{};
    uint32_t itdIdx = 0;

    // Contralateral head-shadow 1-pole low-pass states
    float shadowFrontL = 0.0f; // FR shadowed arriving at Left ear
    float shadowFrontR = 0.0f; // FL shadowed arriving at Right ear
    float shadowRearL  = 0.0f; // BR shadowed arriving at Left ear
    float shadowRearR  = 0.0f; // BL shadowed arriving at Right ear

    // Pinna rear localization 7.6 kHz notch (Q=1.85, -6.5 dB) & Center vocal presence (+1.8 dB @ 2.6 kHz)
    BiquadState pinnaRearL{};
    BiquadState pinnaRearR{};
    BiquadState centerPresence{};

    // LFE 120 Hz LPF + iPhone psychoacoustic upper-bass harmonic enhancer
    float lfeLpState = 0.0f;
    float lfeHarmHpState = 0.0f;

    // 6-tap decorrelated Early Reflection virtual room (prime tap delays @ 48 kHz)
    static constexpr uint32_t kErLen  = 2048;
    static constexpr uint32_t kErMask = kErLen - 1u;
    float erRingL[kErLen]{};
    float erRingR[kErLen]{};
    uint32_t erIdx = 0;
    float erDampL = 0.0f;
    float erDampR = 0.0f;

    // Band-limited recursive Transaural Crosstalk Cancellation (XTC) state (210 Hz .. 6.4 kHz)
    static constexpr uint32_t kXtcLen  = 32;
    static constexpr uint32_t kXtcMask = kXtcLen - 1u;
    float xtcLowL = 0.0f, xtcLowR = 0.0f;
    float xtcHiL  = 0.0f, xtcHiR  = 0.0f;
    float xtcRingL[kXtcLen]{};
    float xtcRingR[kXtcLen]{};
    uint32_t xtcIdx = 0;
    float xtcShadowL = 0.0f;
    float xtcShadowR = 0.0f;

    // Smoothed live profile parameters (click-free switching inside Audio Settings)
    float curXtcGain       = 0.34f;
    float curXtcDelay      = 6.0f;
    float curXtcShadowAlp  = 0.44f;
    float curErRearGain    = 0.11f;
    float curErFrontGain   = 0.04f;
    float curLfeHarmGain   = 0.14f;
    float curRearBoost     = 1.06f;

    // DC blocker + soft-knee limiter state
    float dcPrevInL = 0.0f, dcPrevOutL = 0.0f;
    float dcPrevInR = 0.0f, dcPrevOutR = 0.0f;

    static inline float SoftLimit(float x) {
        const float ax = std::fabs(x);
        if (ax <= 0.90f) return x;
        const float excess = (ax - 0.90f) / 0.095f;
        return std::copysign(0.90f + 0.095f * std::tanh(excess), x);
    }

    static inline float ReadFracDelay(const float* ring, uint32_t mask, uint32_t writeIdx, float delaySamples) {
        const uint32_t d0 = static_cast<uint32_t>(delaySamples);
        const float frac = delaySamples - static_cast<float>(d0);
        const float s0 = ring[(writeIdx - d0) & mask];
        const float s1 = ring[(writeIdx - d0 - 1u) & mask];
        return s0 + (s1 - s0) * frac;
    }

    void ProcessFrame(const float* in6chPlanar,
                      uint32_t frameCount,
                      int profile,
                      float* outStereoInterleaved) {
        // Biquad coefficients @ 48 kHz:
        // Rear Pinna Notch: fc=7600 Hz, Q=1.85, gain=-6.5 dB (front/back spatial cue)
        static constexpr float kPinnaB0 =  0.869419f;
        static constexpr float kPinnaB1 = -0.819298f;
        static constexpr float kPinnaB2 =  0.634877f;
        static constexpr float kPinnaA1 = -0.819298f;
        static constexpr float kPinnaA2 =  0.504296f;

        // Center Vocal Presence: fc=2600 Hz, Q=1.10, gain=+1.8 dB
        static constexpr float kCtrB0 =  1.027709f;
        static constexpr float kCtrB1 = -1.658418f;
        static constexpr float kCtrB2 =  0.731622f;
        static constexpr float kCtrA1 = -1.658418f;
        static constexpr float kCtrA2 =  0.759331f;

        // 1-pole filter alphas @ 48 kHz
        static constexpr float kShadowFrontAlpha = 0.270f; // ~2.4 kHz contralateral front head-shadow
        static constexpr float kShadowRearAlpha  = 0.170f; // ~1.45 kHz contralateral rear head-shadow
        static constexpr float kLfeLpAlpha       = 0.0155f; // ~120 Hz LFE low-pass
        static constexpr float kLfeHarmHpAlpha   = 0.0142f; // ~110 Hz high-pass on synthetic harmonics
        static constexpr float kErDampAlpha      = 0.320f; // ~3.6 kHz warm room absorption
        static constexpr float kXtcLowAlpha      = 0.02675f; // ~210 Hz XTC low-band split
        static constexpr float kXtcHiAlpha       = 0.45590f; // ~6.4 kHz XTC high-band split
        static constexpr float kSmoothAlpha      = 0.0025f;  // ~8.3 ms click-free profile transition

        // Target acoustic parameters per output hardware profile
        float tgtXtcGain      = 0.34f;
        float tgtXtcDelay     = 6.0f;
        float tgtXtcShadowAlp = 0.44f;
        float tgtErRearGain   = 0.11f;
        float tgtErFrontGain  = 0.04f;
        float tgtLfeHarmGain  = 0.14f;
        float tgtRearBoost    = 1.06f;

        if (profile == MARATHON_AUDIO_3D_TV_SPEAKERS) {
            // Living-room algorithmic 3D Audio for TV Speakers (2-3m viewing distance, any 2ch TV!)
            tgtXtcGain      = 0.40f;
            tgtXtcDelay     = 11.0f; // ~229 us inter-aural TV crosstalk delay @ 48 kHz
            tgtXtcShadowAlp = 0.38f;
            tgtErRearGain   = 0.15f;
            tgtErFrontGain  = 0.05f;
            tgtLfeHarmGain  = 0.03f;
            tgtRearBoost    = 1.12f;
        } else if (profile == MARATHON_AUDIO_3D_HEADPHONES) {
            // Pure binaural 5.1 HRTF + studio early reflections (no speaker XTC needed)
            tgtXtcGain      = 0.00f;
            tgtXtcDelay     = 6.0f;
            tgtXtcShadowAlp = 0.40f;
            tgtErRearGain   = 0.13f;
            tgtErFrontGain  = 0.04f;
            tgtLfeHarmGain  = 0.00f;
            tgtRearBoost    = 1.08f;
        } else {
            // MARATHON_AUDIO_3D_PHONE_SPEAKERS: near-field iPhone landscape stereo speakers (~35cm)
            tgtXtcGain      = 0.34f;
            tgtXtcDelay     = 6.0f; // ~125 us near-field speaker crosstalk delay @ 48 kHz
            tgtXtcShadowAlp = 0.44f;
            tgtErRearGain   = 0.11f;
            tgtErFrontGain  = 0.04f;
            tgtLfeHarmGain  = 0.14f;
            tgtRearBoost    = 1.06f;
        }

        for (uint32_t i = 0; i < frameCount; ++i) {
            // Smooth parameter transitions (zero clicks on hot-plug or menu change)
            curXtcGain      += kSmoothAlpha * (tgtXtcGain      - curXtcGain);
            curXtcDelay     += kSmoothAlpha * (tgtXtcDelay     - curXtcDelay);
            curXtcShadowAlp += kSmoothAlpha * (tgtXtcShadowAlp - curXtcShadowAlp);
            curErRearGain   += kSmoothAlpha * (tgtErRearGain   - curErRearGain);
            curErFrontGain  += kSmoothAlpha * (tgtErFrontGain  - curErFrontGain);
            curLfeHarmGain  += kSmoothAlpha * (tgtLfeHarmGain  - curLfeHarmGain);
            curRearBoost    += kSmoothAlpha * (tgtRearBoost    - curRearBoost);

            const float fl  = in6chPlanar[0 * frameCount + i];
            const float fr  = in6chPlanar[1 * frameCount + i];
            const float c   = in6chPlanar[2 * frameCount + i];
            const float lfe = in6chPlanar[3 * frameCount + i];
            const float bl  = in6chPlanar[4 * frameCount + i];
            const float br  = in6chPlanar[5 * frameCount + i];

            // 1. Pinna spectral shaping for rear surrounds (-115 deg / +115 deg) + Center vocal clarity
            const float rearLShaped = pinnaRearL.Process(bl, kPinnaB0, kPinnaB1, kPinnaB2, kPinnaA1, kPinnaA2) * curRearBoost;
            const float rearRShaped = pinnaRearR.Process(br, kPinnaB0, kPinnaB1, kPinnaB2, kPinnaA1, kPinnaA2) * curRearBoost;
            const float centerClear = centerPresence.Process(c, kCtrB0, kCtrB1, kCtrB2, kCtrA1, kCtrA2);

            // 2. Write directional channels into ITD delay rings
            itdFL[itdIdx] = fl;
            itdFR[itdIdx] = fr;
            itdBL[itdIdx] = rearLShaped;
            itdBR[itdIdx] = rearRShaped;

            // Contralateral ITD delays: 12 samples (~0.25ms) for ±30° front, 26 samples (~0.54ms) for ±115° rear
            const float frContraRaw = itdFR[(itdIdx - 12u) & kItdMask];
            const float flContraRaw = itdFL[(itdIdx - 12u) & kItdMask];
            const float blIpsi      = itdBL[(itdIdx - 3u)  & kItdMask];
            const float brIpsi      = itdBR[(itdIdx - 3u)  & kItdMask];
            const float brContraRaw = itdBR[(itdIdx - 26u) & kItdMask];
            const float blContraRaw = itdBL[(itdIdx - 26u) & kItdMask];
            itdIdx = (itdIdx + 1u) & kItdMask;

            // Frequency-dependent contralateral Woodworth head-shadow filtering
            shadowFrontL += kShadowFrontAlpha * (frContraRaw - shadowFrontL);
            shadowFrontR += kShadowFrontAlpha * (flContraRaw - shadowFrontR);
            shadowRearL  += kShadowRearAlpha  * (brContraRaw - shadowRearL);
            shadowRearR  += kShadowRearAlpha  * (blContraRaw - shadowRearR);

            // LFE bass management + gentle 2nd-harmonic virtual bass for tiny iPhone speakers
            lfeLpState += kLfeLpAlpha * (lfe - lfeLpState);
            const float lfeHarmRaw = std::tanh(lfeLpState * 2.2f) - lfeLpState;
            lfeHarmHpState += kLfeHarmHpAlpha * (lfeHarmRaw - lfeHarmHpState);
            const float lfeHarm = (lfeHarmRaw - lfeHarmHpState) * curLfeHarmGain;
            const float lfeMix = lfeLpState * 0.34f + lfeHarm;

            // 3. Decorrelated Early Reflection Virtual Room (externalizes surrounds outside TV/head!)
            const float erInL = rearLShaped * curErRearGain + fl * curErFrontGain;
            const float erInR = rearRShaped * curErRearGain + fr * curErFrontGain;
            erRingL[erIdx] = erInL;
            erRingR[erIdx] = erInR;
            // Prime-length cross-coupled room taps (7.4ms, 12.9ms, 19.6ms L; 8.5ms, 14.4ms, 21.5ms R)
            const float erRawL =  0.46f * erRingL[(erIdx - 353u)  & kErMask]
                                - 0.32f * erRingR[(erIdx - 619u)  & kErMask]
                                + 0.22f * erRingL[(erIdx - 941u)  & kErMask];
            const float erRawR =  0.46f * erRingR[(erIdx - 409u)  & kErMask]
                                - 0.32f * erRingL[(erIdx - 691u)  & kErMask]
                                + 0.22f * erRingR[(erIdx - 1033u) & kErMask];
            erIdx = (erIdx + 1u) & kErMask;
            erDampL += kErDampAlpha * (erRawL - erDampL);
            erDampR += kErDampAlpha * (erRawR - erDampR);

            // Combine 5.1 virtual speakers into binaural Left / Right ear signals
            // (Center stays strictly equal L=R for rock-solid dialogue anchoring on screen)
            const float binL = fl * 0.94f + shadowFrontL * 0.18f
                             + centerClear * 0.72f + lfeMix
                             + blIpsi * 0.88f + shadowRearL * 0.28f
                             + erDampL;
            const float binR = fr * 0.94f + shadowFrontR * 0.18f
                             + centerClear * 0.72f + lfeMix
                             + brIpsi * 0.88f + shadowRearR * 0.28f
                             + erDampR;

            // 4. Band-Limited Recursive Transaural Crosstalk Cancellation (XTC)
            // Exact 3-band perfect-reconstruction split: Low (<210 Hz) + Spatial Band (210 Hz..6.4 kHz) + Air (>6.4 kHz)
            xtcLowL += kXtcLowAlpha * (binL - xtcLowL);
            xtcLowR += kXtcLowAlpha * (binR - xtcLowR);
            const float midHiL = binL - xtcLowL;
            const float midHiR = binR - xtcLowR;
            xtcHiL += kXtcHiAlpha * (midHiL - xtcHiL);
            xtcHiR += kXtcHiAlpha * (midHiR - xtcHiR);
            const float bandL = xtcHiL;
            const float bandR = xtcHiR;
            const float airL  = midHiL - bandL;
            const float airR  = midHiR - bandR;

            float xtcOutL = bandL;
            float xtcOutR = bandR;
            if (curXtcGain > 0.001f) {
                const float delL = ReadFracDelay(xtcRingL, kXtcMask, xtcIdx, curXtcDelay);
                const float delR = ReadFracDelay(xtcRingR, kXtcMask, xtcIdx, curXtcDelay);
                xtcShadowL += curXtcShadowAlp * (delL - xtcShadowL);
                xtcShadowR += curXtcShadowAlp * (delR - xtcShadowR);

                xtcOutL = bandL - curXtcGain * xtcShadowR;
                xtcOutR = bandR - curXtcGain * xtcShadowL;

                // BIBO stability clamp on recursive feedback ring
                xtcRingL[xtcIdx] = std::fmax(-2.4f, std::fmin(2.4f, xtcOutL));
                xtcRingR[xtcIdx] = std::fmax(-2.4f, std::fmin(2.4f, xtcOutR));
            } else {
                xtcRingL[xtcIdx] = 0.0f;
                xtcRingR[xtcIdx] = 0.0f;
                xtcShadowL *= 0.95f;
                xtcShadowR *= 0.95f;
            }
            xtcIdx = (xtcIdx + 1u) & kXtcMask;

            const float xtcNorm = 1.0f / (1.0f + curXtcGain * 0.38f);
            const float mixedL = xtcLowL + xtcOutL * xtcNorm + airL;
            const float mixedR = xtcLowR + xtcOutR * xtcNorm + airR;

            // 5. DC Blocker + transparent soft-knee limiter (zero clipping, zero coloration below 0.90)
            const float dcL = mixedL - dcPrevInL + 0.996f * dcPrevOutL;
            dcPrevInL = mixedL;
            dcPrevOutL = dcL;
            const float dcR = mixedR - dcPrevInR + 0.996f * dcPrevOutR;
            dcPrevInR = mixedR;
            dcPrevOutR = dcR;

            outStereoInterleaved[i * 2 + 0] = SoftLimit(dcL);
            outStereoInterleaved[i * 2 + 1] = SoftLimit(dcR);
        }
    }
};

static MarathonSpatial3DDSP g_spatial3dDsp;

static bool IsExternalTVOutputPort(AVAudioSessionPort portType) {
    if (!portType) return false;
    return [portType isEqualToString:AVAudioSessionPortHDMI] ||
           [portType isEqualToString:AVAudioSessionPortAirPlay] ||
           [portType isEqualToString:AVAudioSessionPortLineOut] ||
           [portType isEqualToString:AVAudioSessionPortUSBAudio] ||
           [portType isEqualToString:@"DisplayPort"];
}

static bool IsHeadphonesOutputPort(AVAudioSessionPort portType) {
    if (!portType) return false;
    if ([portType isEqualToString:AVAudioSessionPortHeadphones] ||
        [portType isEqualToString:AVAudioSessionPortBluetoothA2DP] ||
        [portType isEqualToString:AVAudioSessionPortBluetoothHFP]) {
        return true;
    }
    if (@available(iOS 16.0, *)) {
        if ([portType isEqualToString:AVAudioSessionPortBluetoothLE]) {
            return true;
        }
    }
    return false;
}

static void RefreshSpatialAudioRouteProfile(bool logChange) {
    @autoreleasepool {
        AVAudioSession *session = [AVAudioSession sharedInstance];
        AVAudioSessionRouteDescription *route = session.currentRoute;

        bool hasHeadphones = false;
        bool hasExternalTV = false;
        NSMutableString *routeDesc = [NSMutableString string];
        for (AVAudioSessionPortDescription *outPort in route.outputs) {
            if (routeDesc.length > 0) [routeDesc appendString:@", "];
            [routeDesc appendFormat:@"%@(%ldch)", outPort.portType ?: @"?", (long)outPort.channels.count];
            if (IsHeadphonesOutputPort(outPort.portType)) {
                hasHeadphones = true;
            } else if (IsExternalTVOutputPort(outPort.portType)) {
                hasExternalTV = true;
            }
        }

        int detected = MARATHON_AUDIO_3D_PHONE_SPEAKERS;
        if (hasHeadphones) {
            detected = MARATHON_AUDIO_3D_HEADPHONES;
        } else if (hasExternalTV || g_tvModeActive.load(std::memory_order_acquire)) {
            detected = MARATHON_AUDIO_3D_TV_SPEAKERS;
        }

        const int prev = g_detectedAudioProfile.exchange(detected, std::memory_order_acq_rel);
        if (logChange && prev != detected) {
            static const char* kProfNames[5] = { "Off", "Auto", "PhoneSpeakers", "TVSpeakers", "Headphones" };
            char buf[256];
            std::snprintf(buf, sizeof(buf),
                          "Route changed -> Auto 3D profile=%s (userMode=%d, ports=[%s])",
                          kProfNames[detected],
                          g_spatialAudioMode.load(std::memory_order_acquire),
                          routeDesc.UTF8String);
            MarathonIOS_LogLine("AUDIO3D", buf);
        }
    }
}

static void ScheduleIOSAudioRecovery(const char* reason, bool forceReopen, int attempt, uint32_t gen) {
    if (gen != g_audioRecoveryGen.load(std::memory_order_acquire)) {
        return;
    }
    if (IsLifecycleParked()) {
        return;
    }

    bool actOk = false;
    long catErrCode = 0;
    long actErrCode = 0;
    @autoreleasepool {
        AVAudioSession *session = [AVAudioSession sharedInstance];
        NSError *catErr = nil;
        [session setCategory:AVAudioSessionCategoryPlayback
                        mode:AVAudioSessionModeDefault
                     options:0
                       error:&catErr];
        if (catErr) {
            catErrCode = static_cast<long>(catErr.code);
        }
        NSError *actErr = nil;
        actOk = [session setActive:YES error:&actErr] ? true : false;
        if (actErr) {
            actErrCode = static_cast<long>(actErr.code);
            actOk = false;
        }
    }

    const bool outputOk = actOk && ((MarathonIOS_AudioRestartOutput != nullptr)
        ? MarathonIOS_AudioRestartOutput(forceReopen)
        : true);

    if (actOk && outputOk) {
        g_audioSessionInterrupted.store(false, std::memory_order_release);
        g_spatial3dDspNeedsReset.store(true, std::memory_order_release);
        RefreshSpatialAudioRouteProfile(true);
        char msg[192];
        if (attempt > 0) {
            std::snprintf(msg, sizeof(msg), "%s -> recovered (retry #%d)", reason ? reason : "Audio", attempt);
        } else {
            std::snprintf(msg, sizeof(msg), "%s -> recovered", reason ? reason : "Audio");
        }
        MarathonIOS_LogLine("AUDIO", msg);
        MarathonIOS_PerfLogEvent("AUDIO", msg);
        return;
    }

    static constexpr int kMaxRetries = 4;
    static constexpr uint32_t kRetryDelaysMs[kMaxRetries] = { 250u, 750u, 1500u, 2500u };
    if (attempt < kMaxRetries) {
        const uint32_t delayMs = kRetryDelaysMs[attempt];
        const int nextAttempt = attempt + 1;
        char msg[224];
        std::snprintf(msg, sizeof(msg),
                      "%s -> retry #%d in %ums (catErr=%ld actErr=%ld outOk=%d)",
                      reason ? reason : "Audio", nextAttempt, delayMs,
                      catErrCode, actErrCode, outputOk ? 1 : 0);
        MarathonIOS_LogLine("AUDIO", msg);
        MarathonIOS_PerfLogEvent("AUDIO", msg);
        const char* safeReason = reason ? reason : "Audio";
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, static_cast<int64_t>(delayMs) * NSEC_PER_MSEC),
                       GetIOSAudioRecoveryQueue(), ^{
            ScheduleIOSAudioRecovery(safeReason, true, nextAttempt, gen);
        });
    } else {
        char msg[224];
        std::snprintf(msg, sizeof(msg),
                      "%s -> recovery failed after %d retries (catErr=%ld actErr=%ld outOk=%d)",
                      reason ? reason : "Audio", kMaxRetries,
                      catErrCode, actErrCode, outputOk ? 1 : 0);
        MarathonIOS_LogLine("AUDIO", msg);
        MarathonIOS_PerfLogEvent("AUDIO", msg);
    }
}

static void TriggerIOSAudioRecovery(const char* reason, bool forceReopen) {
    const uint32_t gen = g_audioRecoveryGen.fetch_add(1u, std::memory_order_acq_rel) + 1u;
    const char* safeReason = reason ? reason : "Audio";
    // Always run AVAudioSession IPC & SDL3 output reopen on dedicated serial background queue
    // so mediaserverd stalls can NEVER freeze UIKit touch delivery on the Main Thread!
    dispatch_async(GetIOSAudioRecoveryQueue(), ^{
        ScheduleIOSAudioRecovery(safeReason, forceReopen, 0, gen);
    });
}

static void CheckIOSAudioHealthOnForeground(const char* reason) {
    const char* safeReason = reason ? reason : "DidBecomeActive";
    dispatch_async(GetIOSAudioRecoveryQueue(), ^{
        if (IsLifecycleParked()) {
            return;
        }
        const bool interrupted = g_audioSessionInterrupted.load(std::memory_order_acquire);
        const bool outputStopped = (MarathonIOS_AudioIsOutputRunning != nullptr) && !MarathonIOS_AudioIsOutputRunning();
        if (interrupted || outputStopped) {
            TriggerIOSAudioRecovery(safeReason, true);
        }
    });
}

static void WriteBufferToChannelLocked(SessionLogChannel& ch, const char* data, size_t len, bool flushNow) {
    if (!ch.fp || !data || len == 0) return;
    if (ch.capped.load(std::memory_order_relaxed)) return;
    if (ch.bytesWritten + len > kMaxSessionLogBytes) {
        ch.capped.store(true, std::memory_order_release);
        static const char kCapNotice[] = "[LOG] 2 MiB session cap reached — further writes suppressed.\n";
        std::fwrite(kCapNotice, 1, sizeof(kCapNotice) - 1, ch.fp);
        std::fflush(ch.fp);
        ch.dirty.store(false, std::memory_order_relaxed);
        return;
    }
    std::fwrite(data, 1, len, ch.fp);
    ch.bytesWritten += len;
    if (flushNow) {
        std::fflush(ch.fp);
        ch.dirty.store(false, std::memory_order_relaxed);
    } else {
        ch.dirty.store(true, std::memory_order_relaxed);
    }
}

static void WriteLineToChannel(SessionLogChannel& ch, const char* data, size_t len, bool flushNow) {
    if (!data || len == 0 || ch.capped.load(std::memory_order_acquire)) return;
    std::lock_guard<std::mutex> lock(ch.mutex);
    WriteBufferToChannelLocked(ch, data, len, flushNow);
}

static void FlushChannelIfDirty(SessionLogChannel& ch) {
    if (!ch.dirty.exchange(false, std::memory_order_acq_rel)) return;
    std::lock_guard<std::mutex> lock(ch.mutex);
    if (ch.fp) std::fflush(ch.fp);
}

static void WriteRawDebugLogLocked(const char* tag, const char* msg) {
    uint64_t now = MonotonicNowMs();
    uint64_t boot = g_bootMonotonicMs.load(std::memory_order_relaxed);
    double elapsedSec = (now >= boot) ? (static_cast<double>(now - boot) / 1000.0) : 0.0;
    DiagRecordLogLine(elapsedSec, tag, msg);
    if (!g_debugLog.fp) return;
    char lineBuf[1024];
    int n = std::snprintf(lineBuf, sizeof(lineBuf), "[+%8.3fs][T:%06llx][%s] %s\n",
                          elapsedSec,
                          static_cast<unsigned long long>(CurrentTidHash() & 0xFFFFFFULL),
                          tag ? tag : "INFO",
                          msg ? msg : "");
    if (n <= 0) return;
    size_t len = (static_cast<size_t>(n) < sizeof(lineBuf)) ? static_cast<size_t>(n) : (sizeof(lineBuf) - 1);
    WriteBufferToChannelLocked(g_debugLog, lineBuf, len, IsUrgentLogTag(tag));
}

static int ComputeEffectiveTargetFps(int userFps, int thermal) {
    (void)userFps;
    (void)thermal;
    // 60Hz external TV (AirPlay/HDMI/Chromecast): always stay cleanly aligned to 60Hz!
    if (MarathonIOS_IsTVModeActive() || (KronosCastIsStreaming != nullptr && KronosCastIsStreaming())) {
        return 60;
    }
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
        if (prevThermal != thermal && g_diagSessionActive.load(std::memory_order_relaxed)) {
            g_diagThermalChanges.fetch_add(1, std::memory_order_relaxed);
        }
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

// 100% async-signal-safe crash preservation: marks .crash_pending and copies Logs/ios_debug.log -> Logs/ios_debug_last_crash.log (capped at 2 MiB)
static void PreserveDebugLogAsLastCrashAsyncSafe() {
    if (g_logCrashMarkerPath[0] != '\0') {
        int mfd = open(g_logCrashMarkerPath, O_WRONLY | O_CREAT | O_TRUNC, 0644);
        if (mfd >= 0) {
            const char mark = '1';
            (void)write(mfd, &mark, 1);
            fsync(mfd);
            close(mfd);
        }
    }
    if (g_logDebugPath[0] == '\0' || g_logLastCrashPath[0] == '\0') return;
    int srcFd = open(g_logDebugPath, O_RDONLY);
    if (srcFd < 0) return;
    int dstFd = open(g_logLastCrashPath, O_WRONLY | O_CREAT | O_TRUNC, 0644);
    if (dstFd < 0) {
        close(srcFd);
        return;
    }
    char copyBuf[4096];
    size_t totalCopied = 0;
    while (totalCopied < kMaxSessionLogBytes) {
        size_t chunk = kMaxSessionLogBytes - totalCopied;
        if (chunk > sizeof(copyBuf)) chunk = sizeof(copyBuf);
        ssize_t r = read(srcFd, copyBuf, chunk);
        if (r <= 0) break;
        ssize_t off = 0;
        while (off < r) {
            ssize_t w = write(dstFd, copyBuf + off, static_cast<size_t>(r - off));
            if (w <= 0) break;
            off += w;
        }
        totalCopied += static_cast<size_t>(r);
    }
    fsync(dstFd);
    close(dstFd);
    close(srcFd);
}

static bool FileTailContainsCrashMarker(const std::filesystem::path& p) {
    int fd = open(p.c_str(), O_RDONLY);
    if (fd < 0) return false;
    off_t sz = lseek(fd, 0, SEEK_END);
    if (sz <= 0) {
        close(fd);
        return false;
    }
    const off_t tailSize = (sz > 8192) ? 8192 : sz;
    lseek(fd, sz - tailSize, SEEK_SET);
    char buf[8193];
    ssize_t n = read(fd, buf, static_cast<size_t>(tailSize));
    close(fd);
    if (n <= 0) return false;
    buf[n] = '\0';
    return (std::strstr(buf, "[CRASH]") != nullptr ||
            std::strstr(buf, "[TERMINATE]") != nullptr ||
            std::strstr(buf, "[NS_EXC]") != nullptr);
}

static std::atomic<uintptr_t> g_guestMemBase{0};

extern "C" void MarathonIOS_SetGuestMemoryBase(const void* basePtr) {
    g_guestMemBase.store(reinterpret_cast<uintptr_t>(basePtr), std::memory_order_release);
}

static void SignalCrashHandler(int sig, siginfo_t* info, void* uctx) {
    (void)uctx;
    int fd = g_debugLog.fd;
    if (fd >= 0) {
        const uintptr_t faultAddr = info ? reinterpret_cast<uintptr_t>(info->si_addr) : 0;
        const uintptr_t memBase = g_guestMemBase.load(std::memory_order_relaxed);
        const bool inGuest = (memBase != 0 &&
                              faultAddr >= memBase &&
                              faultAddr < (memBase + 0x100000000ULL));
        const uint64_t guestOffset = inGuest ? static_cast<uint64_t>(faultAddr - memBase) : 0ULL;
        const int siCode = info ? info->si_code : 0;

        char hdr[320];
        std::snprintf(hdr, sizeof(hdr),
                      "\n[CRASH] ================ FATAL SIGNAL %d ================\n"
                      "FaultAddr=0x%llx GuestOffset=0x%llx (inGuest=%d) si_code=%d\n"
                      "MainPhase=%s | RenderPhase=%s | Frames=%llu\n",
                      sig,
                      static_cast<unsigned long long>(faultAddr),
                      static_cast<unsigned long long>(guestOffset),
                      inGuest ? 1 : 0,
                      siCode,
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
    PreserveDebugLogAsLastCrashAsyncSafe();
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
    std::lock_guard<std::mutex> lock(g_debugLog.mutex);
    if (!g_debugLog.fp) return;

    uint64_t now = MonotonicNowMs();
    uint64_t renderAge = now - g_lastRenderHbMs.load(std::memory_order_relaxed);
    std::fprintf(g_debugLog.fp,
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
        std::fprintf(g_debugLog.fp, "Active Mach threads: %u\n", static_cast<unsigned int>(threadCount));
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
                std::fprintf(g_debugLog.fp,
                             "  [T#%02u port=0x%x state=%d cpu=%d] PC=%s | LR=%s\n",
                             static_cast<unsigned int>(i),
                             static_cast<unsigned int>(threads[i]),
                             runState, cpuUsage, pcSym, lrSym);
            } else {
                std::fprintf(g_debugLog.fp, "  [T#%02u port=0x%x state=%d cpu=%d] (thread_get_state unavailable)\n",
                             static_cast<unsigned int>(i),
                             static_cast<unsigned int>(threads[i]),
                             runState, cpuUsage);
            }
#else
            std::fprintf(g_debugLog.fp, "  [T#%02u port=0x%x state=%d cpu=%d]\n",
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
        std::fprintf(g_debugLog.fp, "task_threads failed: kr=%d\n", static_cast<int>(kr));
    }
    mach_port_deallocate(mach_task_self(), selfThread);

    std::fprintf(g_debugLog.fp, "================ END FREEZE WATCHDOG ================\n");
    std::fflush(g_debugLog.fp);
    if (g_debugLog.fd >= 0) fsync(g_debugLog.fd);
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
            // Transient overlays: keep g_appInBackground=false so in-flight CB commits & signals its fence cleanly.
            g_uiAppStateActive.store(false, std::memory_order_release);
            MarathonIOS_SetAppSuspended(true);
        }];
        [nc addObserverForName:UIApplicationDidEnterBackgroundNotification
                        object:nil
                         queue:[NSOperationQueue mainQueue]
                    usingBlock:^(__unused NSNotification *note) {
            // Drain GPU before returning (no background GPU kill).
            g_uiAppStateActive.store(false, std::memory_order_release);
            MarathonIOS_SetAppSuspended(true);
            g_appInBackground.store(true, std::memory_order_release);
            MarathonIOS_LosslessOnSuspendChanged(true);
            WaitForRenderThreadIdle(400);
            if (MarathonIOS_DrainPlumeInFlightGPU != nullptr) {
                MarathonIOS_DrainPlumeInFlightGPU();
            }
        }];
        [nc addObserverForName:UIApplicationWillEnterForegroundNotification
                        object:nil
                         queue:[NSOperationQueue mainQueue]
                    usingBlock:^(__unused NSNotification *note) {
            g_appInBackground.store(false, std::memory_order_release);
        }];
        [nc addObserverForName:UIApplicationDidBecomeActiveNotification
                        object:nil
                         queue:[NSOperationQueue mainQueue]
                    usingBlock:^(__unused NSNotification *note) {
            g_appInBackground.store(false, std::memory_order_release);
            g_uiAppStateActive.store(true, std::memory_order_release);
            MarathonIOS_SetAppSuspended(false);
            CheckIOSAudioHealthOnForeground("DidBecomeActive");
            MarathonIOS_CloudSaveOnAppForeground();
        }];
        MarathonIOS_CloudSaveInit();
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
                MarathonIOS_NotifyFrameGenChanged();
                const char* msg = lpmNow
                    ? "Low Power Mode ON — routing cleanly to Eco 60 FPS profile (MFX-S, config.toml untouched)"
                    : "Low Power Mode OFF — restoring user Performance Mode & clocks";
                MarathonIOS_LogLine("POWER", msg);
                MarathonIOS_PerfLogEvent("POWER", msg);
            }
        }];
        NSOperationQueue *audioOpQueue = GetIOSAudioNotificationOpQueue();
        [nc addObserverForName:AVAudioSessionInterruptionNotification
                        object:[AVAudioSession sharedInstance]
                         queue:audioOpQueue
                    usingBlock:^(NSNotification *note) {
            if (g_diagSessionActive.load(std::memory_order_relaxed)) {
                g_diagAudioInterruptions.fetch_add(1, std::memory_order_relaxed);
            }
            NSNumber *typeNum = note.userInfo[AVAudioSessionInterruptionTypeKey];
            if (!typeNum) return;
            const NSUInteger typeVal = typeNum.unsignedIntegerValue;
            if (typeVal == AVAudioSessionInterruptionTypeBegan) {
                g_audioSessionInterrupted.store(true, std::memory_order_release);
                g_audioRecoveryGen.fetch_add(1u, std::memory_order_acq_rel);
                if (MarathonIOS_AudioSuspendOutput != nullptr) {
                    MarathonIOS_AudioSuspendOutput();
                }
                MarathonIOS_LogLine("AUDIO", "InterruptionBegan -> suspended output cleanly");
                MarathonIOS_PerfLogEvent("AUDIO", "InterruptionBegan -> suspended output cleanly");
            } else if (typeVal == AVAudioSessionInterruptionTypeEnded) {
                // CRITICAL iOS FIX: Recover UNCONDITIONALLY on InterruptionEnded — do NOT gate on
                // AVAudioSessionInterruptionOptionShouldResume (iOS cellular/VoIP calls frequently omit it).
                TriggerIOSAudioRecovery("InterruptionEnded", true);
            }
        }];
        [nc addObserverForName:AVAudioSessionRouteChangeNotification
                        object:[AVAudioSession sharedInstance]
                         queue:audioOpQueue
                    usingBlock:^(NSNotification *note) {
            if (g_diagSessionActive.load(std::memory_order_relaxed)) {
                g_diagAudioRouteChanges.fetch_add(1, std::memory_order_relaxed);
            }
            RefreshSpatialAudioRouteProfile(true);
            NSNumber *reasonNum = note.userInfo[AVAudioSessionRouteChangeReasonKey];
            const NSUInteger reasonVal = reasonNum ? reasonNum.unsignedIntegerValue : AVAudioSessionRouteChangeReasonUnknown;
            const bool relevantRouteShift =
                (reasonVal == AVAudioSessionRouteChangeReasonOldDeviceUnavailable) ||
                (reasonVal == AVAudioSessionRouteChangeReasonCategoryChange) ||
                (reasonVal == AVAudioSessionRouteChangeReasonOverride) ||
                (reasonVal == AVAudioSessionRouteChangeReasonNewDeviceAvailable) ||
                (reasonVal == AVAudioSessionRouteChangeReasonRouteConfigurationChange);
            if (relevantRouteShift && !IsLifecycleParked()) {
                const bool interrupted = g_audioSessionInterrupted.load(std::memory_order_acquire);
                const bool outputStopped = (MarathonIOS_AudioIsOutputRunning != nullptr) && !MarathonIOS_AudioIsOutputRunning();
                if (interrupted || outputStopped) {
                    TriggerIOSAudioRecovery("RouteChange", true);
                }
            }
        }];
        [nc addObserverForName:AVAudioSessionMediaServicesWereResetNotification
                        object:[AVAudioSession sharedInstance]
                         queue:audioOpQueue
                    usingBlock:^(__unused NSNotification *note) {
            if (g_diagSessionActive.load(std::memory_order_relaxed)) {
                g_diagAudioInterruptions.fetch_add(1, std::memory_order_relaxed);
            }
            g_audioSessionInterrupted.store(true, std::memory_order_release);
            MarathonIOS_LogLine("AUDIO", "MediaServicesWereReset -> rebuilding session & output");
            MarathonIOS_PerfLogEvent("AUDIO", "MediaServicesWereReset -> rebuilding session & output");
            TriggerIOSAudioRecovery("MediaServicesWereReset", true);
        }];
        dispatch_async(GetIOSAudioRecoveryQueue(), ^{
            RefreshSpatialAudioRouteProfile(false);
        });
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
            if ((tick & 1u) == 0u) {
                FlushChannelIfDirty(g_debugLog);
                FlushChannelIfDirty(g_perfLog);
                FlushChannelIfDirty(g_inputLog);
                FlushChannelIfDirty(g_cloudModsLog);
            }
            if (g_metalParkReasons.load(std::memory_order_acquire) == 0u) {
                MarathonIOS_PerfLogTick1Hz();
            }
            if (!g_watchdogArmed.load(std::memory_order_acquire)) continue;
            if (g_metalParkReasons.load(std::memory_order_acquire) != 0u) {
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
                if (g_diagSessionActive.load(std::memory_order_relaxed)) {
                    g_diagWatchdogStalls.fetch_add(1, std::memory_order_relaxed);
                }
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
    std::filesystem::path logsDir = root / "Logs";
    std::error_code ec;
    std::filesystem::create_directories(logsDir, ec);

    std::filesystem::path debugLogPath     = logsDir / "ios_debug.log";
    std::filesystem::path perfLogPath      = logsDir / "ios_perf.log";
    std::filesystem::path inputLogPath     = logsDir / "ios_input.log";
    std::filesystem::path cloudModsLogPath = logsDir / "ios_cloud_mods.log";
    std::filesystem::path lastCrashPath    = logsDir / "ios_debug_last_crash.log";
    std::filesystem::path crashMarkerPath  = logsDir / ".crash_pending";

    std::snprintf(g_logDebugPath, sizeof(g_logDebugPath), "%s", debugLogPath.c_str());
    std::snprintf(g_logLastCrashPath, sizeof(g_logLastCrashPath), "%s", lastCrashPath.c_str());
    std::snprintf(g_logCrashMarkerPath, sizeof(g_logCrashMarkerPath), "%s", crashMarkerPath.c_str());

    // Preserve previous crashed session BEFORE truncating Logs/ios_debug.log; never overwrite on clean launches!
    const bool hadMarker = std::filesystem::exists(crashMarkerPath, ec);
    if (std::filesystem::exists(debugLogPath, ec) && (hadMarker || FileTailContainsCrashMarker(debugLogPath))) {
        std::filesystem::copy_file(debugLogPath, lastCrashPath,
                                   std::filesystem::copy_options::overwrite_existing, ec);
    }
    if (hadMarker) {
        ::unlink(crashMarkerPath.c_str());
    }

    // Remove stale legacy root logs & temporary Duo layout logs from earlier test builds
    const std::filesystem::path legacyPaths[] = {
        root / "ios_debug.log",
        root / "ios_debug_prev.log",
        root / "ios_perf.log",
        root / "ios_perf_prev.log",
        root / "kronos_duo_layout.log",
        root / "duo_session_diag.log",
        logsDir / "kronos_duo_layout.log"
    };
    for (const auto& legacyPath : legacyPaths) {
        if (std::filesystem::exists(legacyPath, ec)) {
            ::unlink(legacyPath.c_str());
        }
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
    NSString *appVerStr = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"1.1.0";
    NSString *buildNumStr = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @"1";

    auto openChannelWithHeader = [](SessionLogChannel& ch, const std::filesystem::path& path, const char* headerBuf) {
        std::lock_guard<std::mutex> lock(ch.mutex);
        ch.fp = std::fopen(path.c_str(), "wb");
        ch.fd = ch.fp ? fileno(ch.fp) : -1;
        ch.bytesWritten = 0;
        ch.capped.store(false, std::memory_order_release);
        ch.dirty.store(false, std::memory_order_release);
        if (ch.fp && headerBuf) {
            size_t len = std::strlen(headerBuf);
            std::fwrite(headerBuf, 1, len, ch.fp);
            ch.bytesWritten = len;
            std::fflush(ch.fp);
        }
    };

    {
        char hdr[512];
        std::snprintf(hdr, sizeof(hdr),
                      "=== KronosiOS Debug Log (Cap: 2 MiB) ===\n"
                      "App: v%s (build %s) | BundleID: %s\n"
                      "Device: %s | iOS %ld.%ld.%ld | RAM: %llu MiB\n"
                      "LogPath: %s\n"
                      "========================================\n",
                      appVerStr.UTF8String, buildNumStr.UTF8String, bundleIdStr.UTF8String,
                      hwModel,
                      static_cast<long>(osVer.majorVersion),
                      static_cast<long>(osVer.minorVersion),
                      static_cast<long>(osVer.patchVersion),
                      ramMiB,
                      debugLogPath.c_str());
        openChannelWithHeader(g_debugLog, debugLogPath, hdr);
    }

    {
        UIScreen *scr = [UIScreen mainScreen];
        const int scrMaxHz = scr ? static_cast<int>([scr maximumFramesPerSecond]) : 60;
        const double scrScale = scr ? static_cast<double>(scr.nativeScale) : 2.0;
        const CGRect scrBounds = scr ? scr.bounds : CGRectZero;
        char hdr[768];
        std::snprintf(hdr, sizeof(hdr),
                      "=== KronosiOS Performance & FrameGen Telemetry Log (Cap: 2 MiB) ===\n"
                      "App=v%s (build %s) | Device=%s | iOS=%ld.%ld.%ld | RAM=%lluMiB | BundleID=%s\n"
                      "Screen=%.0fx%.0fpt nativeScale=%.2fx (%.0fx%.0fpx) maxFPS=%dHz | Plist120Hz=%d | LowPowerMode=%d\n"
                      "PerfLogPath=%s\n"
                      "Columns: [t] baseFPS outFPS(plume/pacer) | cfgFPS tgtBase mode up fg | vsyncHz thermal lpm | res(swap/vp/int/scene/drw scale outScale resScale) | cpuMs(pace/acq/waitF/enc) gpuMs(plume/pacer) | pacer(sub/ok/ovw/early/nilL/nilD/szM/nilCb/errCb nextDrwMs=avg/max)\n"
                      "===================================================================\n",
                      appVerStr.UTF8String, buildNumStr.UTF8String, hwModel,
                      static_cast<long>(osVer.majorVersion),
                      static_cast<long>(osVer.minorVersion),
                      static_cast<long>(osVer.patchVersion),
                      ramMiB, bundleIdStr.UTF8String,
                      scrBounds.size.width, scrBounds.size.height, scrScale,
                      scrBounds.size.width * scrScale, scrBounds.size.height * scrScale,
                      scrMaxHz, cadPlist ? 1 : 0, lowPower ? 1 : 0,
                      perfLogPath.c_str());
        openChannelWithHeader(g_perfLog, perfLogPath, hdr);
    }

    {
        char hdr[384];
        std::snprintf(hdr, sizeof(hdr),
                      "=== KronosiOS Input, Haptics, P2 & Duo Log (Cap: 2 MiB) ===\n"
                      "App: v%s (build %s) | Device: %s | iOS %ld.%ld.%ld\n"
                      "===========================================================\n",
                      appVerStr.UTF8String, buildNumStr.UTF8String, hwModel,
                      static_cast<long>(osVer.majorVersion),
                      static_cast<long>(osVer.minorVersion),
                      static_cast<long>(osVer.patchVersion));
        openChannelWithHeader(g_inputLog, inputLogPath, hdr);
    }

    {
        char hdr[384];
        std::snprintf(hdr, sizeof(hdr),
                      "=== KronosiOS Cloud Saves & Mods Log (Cap: 2 MiB) ===\n"
                      "App: v%s (build %s) | Device: %s | iOS %ld.%ld.%ld\n"
                      "=====================================================\n",
                      appVerStr.UTF8String, buildNumStr.UTF8String, hwModel,
                      static_cast<long>(osVer.majorVersion),
                      static_cast<long>(osVer.minorVersion),
                      static_cast<long>(osVer.patchVersion));
        openChannelWithHeader(g_cloudModsLog, cloudModsLogPath, hdr);
    }

    struct sigaction sa{};
    sa.sa_sigaction = SignalCrashHandler;
    sigemptyset(&sa.sa_mask);
    sa.sa_flags = SA_SIGINFO | SA_RESETHAND;
    sigaction(SIGSEGV, &sa, nullptr);
    sigaction(SIGBUS,  &sa, nullptr);
    sigaction(SIGABRT, &sa, nullptr);
    sigaction(SIGILL,  &sa, nullptr);
    sigaction(SIGTRAP, &sa, nullptr);
    sigaction(SIGFPE,  &sa, nullptr);

    std::set_terminate([]() {
        {
            std::lock_guard<std::mutex> lock(g_debugLog.mutex);
            WriteRawDebugLogLocked("TERMINATE", "std::terminate invoked (unhandled C++ exception)");
            if (g_debugLog.fd >= 0) {
                void* frames[48];
                int count = backtrace(frames, 48);
                backtrace_symbols_fd(frames, count, g_debugLog.fd);
                fsync(g_debugLog.fd);
            }
        }
        PreserveDebugLogAsLastCrashAsyncSafe();
        std::abort();
    });

    NSSetUncaughtExceptionHandler([](NSException *ex) {
        {
            std::lock_guard<std::mutex> lock(g_debugLog.mutex);
            std::string info = std::string(ex.name ? ex.name.UTF8String : "NSException") + ": " +
                               (ex.reason ? ex.reason.UTF8String : "(no reason)");
            WriteRawDebugLogLocked("CRASH", info.c_str());
            WriteRawDebugLogLocked("NS_EXC", info.c_str());
            for (NSString *sym in ex.callStackSymbols) {
                WriteRawDebugLogLocked("CRASH", sym.UTF8String);
            }
            if (g_debugLog.fd >= 0) {
                SafeWriteFd(g_debugLog.fd, "[CRASH] Uncaught NSException flushed to ios_debug.log\n");
                fsync(g_debugLog.fd);
            }
        }
        PreserveDebugLogAsLastCrashAsyncSafe();
    });

    RegisterIOSLifecycleObservers();
    StartFreezeWatchdogThread();
}

} // anonymous namespace

extern "C" {

void MarathonIOS_LogLine(const char* tag, const char* msg) {
    EnsureDiagnosticsInitialized();
    const char* safeTag = tag ? tag : "INFO";
    const char* safeMsg = msg ? msg : "";
    const uint64_t now = MonotonicNowMs();
    const uint64_t boot = g_bootMonotonicMs.load(std::memory_order_relaxed);
    const double elapsedSec = (now >= boot) ? (static_cast<double>(now - boot) / 1000.0) : 0.0;
    DiagRecordLogLine(elapsedSec, safeTag, safeMsg);

    char lineBuf[1024];
    int n = std::snprintf(lineBuf, sizeof(lineBuf), "[+%8.3fs][T:%06llx][%s] %s\n",
                          elapsedSec,
                          static_cast<unsigned long long>(CurrentTidHash() & 0xFFFFFFULL),
                          safeTag, safeMsg);
    if (n <= 0) return;
    const size_t len = (static_cast<size_t>(n) < sizeof(lineBuf)) ? static_cast<size_t>(n) : (sizeof(lineBuf) - 1);
    const bool urgent = IsUrgentLogTag(safeTag);

    if (IsInputLogTag(safeTag)) {
        WriteLineToChannel(g_inputLog, lineBuf, len, urgent);
        // Mirror uncaught exceptions/errors into ios_debug.log so crash dumps always stay complete
        if (std::strstr(safeMsg, "NSException") != nullptr || std::strstr(safeMsg, "error:") != nullptr) {
            WriteLineToChannel(g_debugLog, lineBuf, len, true);
        }
    } else if (IsCloudModLogTag(safeTag)) {
        WriteLineToChannel(g_cloudModsLog, lineBuf, len, urgent);
    } else {
        WriteLineToChannel(g_debugLog, lineBuf, len, urgent);
    }
}

void MarathonIOS_PerfLogWriteRaw(const char* line) {
    EnsureDiagnosticsInitialized();
    if (!line) return;
    const uint64_t now = MonotonicNowMs();
    const uint64_t boot = g_bootMonotonicMs.load(std::memory_order_relaxed);
    const double elapsedSec = (now >= boot) ? (static_cast<double>(now - boot) / 1000.0) : 0.0;
    DiagRecordPerfLine(elapsedSec, line);
    if (g_perfLog.capped.load(std::memory_order_acquire)) return;
    char lineBuf[768];
    int n = std::snprintf(lineBuf, sizeof(lineBuf), "[+%7.2fs] %s\n", elapsedSec, line);
    if (n <= 0) return;
    const size_t len = (static_cast<size_t>(n) < sizeof(lineBuf)) ? static_cast<size_t>(n) : (sizeof(lineBuf) - 1);
    const bool isEvent = (std::strncmp(line, "EVENT", 5) == 0);
    WriteLineToChannel(g_perfLog, lineBuf, len, isEvent);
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
    return g_metalParkReasons.load(std::memory_order_acquire) != 0u;
}

static void WakeAllRenderWaitersIfUnparked(bool forceSwapResync, bool resumeAudio) {
    if (forceSwapResync) {
        g_swapChainForceResync.store(true, std::memory_order_release);
        if (MarathonIOS_ResetMetalLayerCache != nullptr) {
            MarathonIOS_ResetMetalLayerCache();
        }
    }
    if (g_metalParkReasons.load(std::memory_order_acquire) != 0u) {
        return;
    }
    const uint64_t now = MonotonicNowMs();
    g_lastMainHbMs.store(now, std::memory_order_release);
    g_lastRenderHbMs.store(now, std::memory_order_release);
    g_stallDumpStage.store(0, std::memory_order_relaxed);
    MarathonIOS_LosslessOnSuspendChanged(false);
    {
        std::lock_guard<std::mutex> lock(g_suspendMutex);
    }
    g_suspendCv.notify_all();
    MarathonIOS_WakeMainRunLoop();
    RefreshThermalAndProMotion(false);
    if (resumeAudio) {
        RefreshSpatialAudioRouteProfile(false);
        const bool wasPausedByBg = g_audioPausedByBackground.exchange(false, std::memory_order_acq_rel);
        CheckIOSAudioHealthOnForeground(wasPausedByBg ? "BackgroundResume" : "AppResume");
    }
}

bool MarathonIOS_IsAppSuspended(void) {
    return IsRenderingPaused();
}

bool MarathonIOS_IsAppInBackground(void) {
    return g_appInBackground.load(std::memory_order_acquire);
}

uint32_t MarathonIOS_GetMetalParkMask(void) {
    return g_metalParkReasons.load(std::memory_order_acquire);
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
    MarathonIOS_WakeMainRunLoop();
}

void MarathonIOS_SetMetalParkReason(uint32_t reasonMask, bool parked) {
    EnsureDiagnosticsInitialized();
    const uint32_t validBits = reasonMask & (kParkLifecycle | kParkTVHandoff | kParkDuoTransition);
    if (validBits == 0u) return;

    if (parked) {
        if ((validBits & kParkTVHandoff) != 0u) {
            g_tvHandoffInFlight.store(true, std::memory_order_release);
        }
        const uint32_t prevMask = g_metalParkReasons.fetch_or(validBits, std::memory_order_acq_rel);
        if (prevMask == 0u) {
            MarathonIOS_LosslessOnSuspendChanged(true);
        }
        // Synchronously drain any in-flight Metal command submission on g_renderThread (bounded wait, zero UIKit deadlock)
        WaitForRenderThreadIdle(300);
        if ((validBits & kParkTVHandoff) != 0u && (prevMask & kParkTVHandoff) == 0u) {
            MarathonIOS_LogLine("TVMODE", "Metal render pipeline parked safely for external display handoff");
        }
    } else {
        if ((validBits & kParkTVHandoff) != 0u) {
            g_tvHandoffInFlight.store(false, std::memory_order_release);
        }
        const uint32_t prevMask = g_metalParkReasons.fetch_and(~validBits, std::memory_order_acq_rel);
        const uint32_t newMask = prevMask & ~validBits;
        g_swapChainForceResync.store(true, std::memory_order_release);
        if (MarathonIOS_ResetMetalLayerCache != nullptr) {
            MarathonIOS_ResetMetalLayerCache();
        }
        if (newMask == 0u) {
            WakeAllRenderWaitersIfUnparked(/*forceSwapResync=*/false, /*resumeAudio=*/false);
            if ((validBits & kParkTVHandoff) != 0u && (prevMask & kParkTVHandoff) != 0u) {
                MarathonIOS_LogLine("TVMODE", "Metal render pipeline resumed with forced swapchain resync");
            }
        }
    }
}

void MarathonIOS_VideoParkForDisplaySwap(bool park) {
    MarathonIOS_SetMetalParkReason(kParkTVHandoff, park);
}

bool MarathonIOS_TryRecoverStaleMetalPark(void) {
    const uint32_t curMask = g_metalParkReasons.load(std::memory_order_acquire);
    if (curMask == 0u) return false;

    const bool appActive = [NSThread isMainThread]
        ? ([UIApplication sharedApplication].applicationState == UIApplicationStateActive)
        : g_uiAppStateActive.load(std::memory_order_acquire);
    if (!appActive) return false;
    if (g_tvHandoffInFlight.load(std::memory_order_acquire)) return false;

    uint32_t staleBits = kParkLifecycle | kParkDuoTransition;
    if (!g_tvModeActive.load(std::memory_order_acquire)) {
        staleBits |= kParkTVHandoff;
    }
    const uint32_t oldMask = g_metalParkReasons.fetch_and(~staleBits, std::memory_order_acq_rel);
    if ((oldMask & staleBits) == 0u) {
        return false;
    }
    g_appInBackground.store(false, std::memory_order_release);
    WakeAllRenderWaitersIfUnparked(/*forceSwapResync=*/true, /*resumeAudio=*/true);
    char recMsg[160];
    std::snprintf(recMsg, sizeof(recMsg),
                  "Cleared stale Metal park mask=0x%x during active fence wait",
                  oldMask);
    MarathonIOS_LogLine("LIFECYCLE_RECOVER", recMsg);
    return true;
}

void MarathonIOS_RequestSwapChainResync(void) {
    if (g_diagSessionActive.load(std::memory_order_relaxed)) {
        g_diagSwapchainResyncs.fetch_add(1, std::memory_order_relaxed);
    }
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
        MarathonIOS_NotifyModPerfTransitionGrace(active ? "tv_enter" : "tv_exit");
        RefreshSpatialAudioRouteProfile(true);
        MarathonIOS_NotifyFrameGenChanged();
    }
}

void MarathonIOS_SetSpatialAudioMode(int mode) {
    if (mode < MARATHON_AUDIO_3D_OFF || mode > MARATHON_AUDIO_3D_HEADPHONES) {
        mode = MARATHON_AUDIO_3D_AUTO;
    }
    const int prev = g_spatialAudioMode.exchange(mode, std::memory_order_acq_rel);
    if (mode == MARATHON_AUDIO_3D_AUTO) {
        RefreshSpatialAudioRouteProfile(false);
    }
    if (prev != mode) {
        static const char* kModeNames[5] = { "Off", "Auto", "PhoneSpeakers", "TVSpeakers", "Headphones" };
        char buf[128];
        const int activeProf = MarathonIOS_GetActiveSpatialAudioProfile();
        std::snprintf(buf, sizeof(buf), "3D Audio mode=%s (activeProfile=%s)",
                      kModeNames[mode], kModeNames[activeProf]);
        MarathonIOS_LogLine("AUDIO3D", buf);
    }
}

int MarathonIOS_GetSpatialAudioMode(void) {
    return g_spatialAudioMode.load(std::memory_order_acquire);
}

int MarathonIOS_GetActiveSpatialAudioProfile(void) {
    const int mode = g_spatialAudioMode.load(std::memory_order_acquire);
    if (mode == MARATHON_AUDIO_3D_OFF) return MARATHON_AUDIO_3D_OFF;
    if (mode == MARATHON_AUDIO_3D_AUTO) {
        return g_detectedAudioProfile.load(std::memory_order_acquire);
    }
    return mode;
}

bool MarathonIOS_ProcessXAudioFrame(const float* in6chPlanar,
                                    uint32_t frameCount,
                                    float* outStereoInterleaved) {
    if (!in6chPlanar || !outStereoInterleaved || frameCount == 0) return false;
    if (g_spatial3dDspNeedsReset.exchange(false, std::memory_order_acq_rel)) {
        g_spatial3dDsp = MarathonSpatial3DDSP{};
    }
    const int profile = MarathonIOS_GetActiveSpatialAudioProfile();
    if (profile == MARATHON_AUDIO_3D_OFF) return false;

    g_spatial3dDsp.ProcessFrame(in6chPlanar, frameCount, profile, outStereoInterleaved);
    return true;
}

// ============================================================================
// Real-Time 5.1 Surround Event-Driven Acoustic-to-Haptics DSP (Lock-Free)
// - ZERO constant BGM buzzing during gameplay (strict LFE earthquake/machinery
//   + high-crest isolated explosion/impact transient gating with cooldown)
// - ZERO dialogue/voice triggers (Center vocal band 280Hz-3.8kHz is isolated
//   and actively gates out speech like Tails talking in cutscenes!)
// - Distance-graduated cutscene physics: footsteps (scaled softly by distance/
//   loudness), character hits/clashes, earthquakes, destruction, loud machinery
// ============================================================================
static std::atomic<bool> g_audioHapticsInGameplay{false};
static std::atomic<bool> g_audioHapticsInCutscene{false};

struct MarathonAudioHapticsAnalyzer {
    // 1-pole filter states (48 kHz) — strictly separated stereo/surround vs Center voice
    float lpSubL = 0.0f, lpSubR = 0.0f;       // ~95 Hz sub-bass
    float lpPunchL = 0.0f, lpPunchR = 0.0f;   // ~235 Hz low kinetic thump (footsteps / punches / slams)
    float lpHiL = 0.0f, lpHiR = 0.0f;         // ~1800 Hz high-band reference (spectral centroid check)
    float lpCtrLo = 0.0f, lpCtrHi = 0.0f;     // Center channel vocal band-pass (280 Hz .. 3800 Hz)

    // Fast envelopes vs slow adaptive ambient/BGM floor baselines
    float fastSubL = 0.0f, fastSubR = 0.0f;
    float slowSubL = 0.025f, slowSubR = 0.025f;
    float fastPunchL = 0.0f, fastPunchR = 0.0f;
    float slowPunchL = 0.025f, slowPunchR = 0.025f;
    float slowLfe = 0.025f;

    // Refractory cooldowns (in 48kHz samples) to prevent chatter on rhythmic drums or rapid speech
    uint32_t transientCooldownSamples = 0;
    uint32_t samplesAccum = 0;

    // Peak accumulator for ~32 Hz emission window
    float peakLeftLow = 0.0f, peakRightLow = 0.0f;
    float peakTransL = 0.0f, peakTransR = 0.0f;
    float peakSharp = 0.30f;
    bool wasActive = false;

    void Reset() {
        lpSubL = lpSubR = lpPunchL = lpPunchR = lpHiL = lpHiR = 0.0f;
        lpCtrLo = lpCtrHi = 0.0f;
        fastSubL = fastSubR = fastPunchL = fastPunchR = 0.0f;
        slowSubL = slowSubR = slowPunchL = slowPunchR = 0.025f;
        slowLfe = 0.025f;
        transientCooldownSamples = 0;
        samplesAccum = 0;
        peakLeftLow = peakRightLow = peakTransL = peakTransR = 0.0f;
        peakSharp = 0.30f;
        wasActive = false;
    }

    void ProcessFrame(const float* in6chPlanar, uint32_t frameCount, bool inGameplay, bool inCutscene) {
        if (!in6chPlanar || frameCount == 0) return;

        // 1-pole coefficients at 48 kHz:
        //   sub   ~95 Hz  -> 0.0124
        //   punch ~235 Hz -> 0.0303
        //   hi    ~1800 Hz -> 0.210
        //   ctrLo ~280 Hz -> 0.0360
        //   ctrHi ~3800 Hz -> 0.395
        constexpr float kSubA   = 0.0124f;
        constexpr float kPunchA = 0.0303f;
        constexpr float kHiA    = 0.2100f;
        constexpr float kCtrLoA = 0.0360f;
        constexpr float kCtrHiA = 0.3950f;

        const float* chFL  = in6chPlanar + 0 * frameCount;
        const float* chFR  = in6chPlanar + 1 * frameCount;
        const float* chC   = in6chPlanar + 2 * frameCount;
        const float* chLFE = in6chPlanar + 3 * frameCount;
        const float* chSL  = in6chPlanar + 4 * frameCount;
        const float* chSR  = in6chPlanar + 5 * frameCount;

        float sumSubL = 0.0f, sumSubR = 0.0f;
        float sumPunchL = 0.0f, sumPunchR = 0.0f;
        float sumHiL = 0.0f, sumHiR = 0.0f;
        float sumLfe = 0.0f;
        float sumCtrVox = 0.0f;

        for (uint32_t i = 0; i < frameCount; ++i) {
            // NEVER mix Center channel (dialogue/voice) into impact detectors!
            const float inL = chFL[i] + chSL[i] * 0.70f;
            const float inR = chFR[i] + chSR[i] * 0.70f;
            const float cRaw = chC[i];
            const float lfe = chLFE[i];

            lpSubL   += kSubA   * (inL - lpSubL);
            lpSubR   += kSubA   * (inR - lpSubR);
            lpPunchL += kPunchA * (inL - lpPunchL);
            lpPunchR += kPunchA * (inR - lpPunchR);
            lpHiL    += kHiA    * (inL - lpHiL);
            lpHiR    += kHiA    * (inR - lpHiR);

            // Isolate Center dialogue band (280 Hz .. 3800 Hz)
            lpCtrLo += kCtrLoA * (cRaw - lpCtrLo);
            lpCtrHi += kCtrHiA * (cRaw - lpCtrHi);
            const float ctrVox = lpCtrHi - lpCtrLo;

            const float subL   = lpSubL;
            const float subR   = lpSubR;
            const float punchL = lpPunchL - lpSubL;
            const float punchR = lpPunchR - lpSubR;
            const float hiL    = inL - lpHiL;
            const float hiR    = inR - lpHiR;

            sumSubL   += subL * subL;
            sumSubR   += subR * subR;
            sumPunchL += punchL * punchL;
            sumPunchR += punchR * punchR;
            sumHiL    += hiL * hiL;
            sumHiR    += hiR * hiR;
            sumLfe    += lfe * lfe;
            sumCtrVox += ctrVox * ctrVox;
        }

        const float invN = 1.0f / static_cast<float>(frameCount);
        const float rmsSubL   = std::sqrt(sumSubL * invN);
        const float rmsSubR   = std::sqrt(sumSubR * invN);
        const float rmsPunchL = std::sqrt(sumPunchL * invN);
        const float rmsPunchR = std::sqrt(sumPunchR * invN);
        const float rmsHiL    = std::sqrt(sumHiL * invN);
        const float rmsHiR    = std::sqrt(sumHiR * invN);
        const float rmsLfe    = std::sqrt(sumLfe * invN);
        const float rmsCtrVox = std::sqrt(sumCtrVox * invN);

        const float prevFastSubL   = fastSubL;
        const float prevFastSubR   = fastSubR;
        const float prevFastPunchL = fastPunchL;
        const float prevFastPunchR = fastPunchR;

        fastSubL   += 0.36f * (rmsSubL - fastSubL);
        fastSubR   += 0.36f * (rmsSubR - fastSubR);
        fastPunchL += 0.42f * (rmsPunchL - fastPunchL);
        fastPunchR += 0.42f * (rmsPunchR - fastPunchR);

        // Adaptive ambient/music floor tracks steady BGM smoothly
        slowSubL   += 0.012f * (rmsSubL - slowSubL);
        slowSubR   += 0.012f * (rmsSubR - slowSubR);
        slowPunchL += 0.014f * (rmsPunchL - slowPunchL);
        slowPunchR += 0.014f * (rmsPunchR - slowPunchR);
        slowLfe    += 0.010f * (rmsLfe - slowLfe);

        if (transientCooldownSamples > frameCount) {
            transientCooldownSamples -= frameCount;
        } else {
            transientCooldownSamples = 0;
        }

        const float rmsSubTotal   = 0.5f * (rmsSubL + rmsSubR) + rmsLfe;
        const float rmsPunchTotal = 0.5f * (rmsPunchL + rmsPunchR);
        const float rmsHiTotal    = 0.5f * (rmsHiL + rmsHiR);

        // Absolute Dialogue / Voice Rejection:
        // Character speech sits prominently in Center (280Hz-3.8kHz) with little true sub-bass.
        const bool voiceActive = (rmsCtrVox > 0.026f) &&
                                 (rmsCtrVox > (rmsSubTotal * 1.15f + rmsPunchTotal * 0.85f));

        // Footsteps, punches, slams, earthquakes & machinery are bottom-heavy (low > bright treble)
        const bool bottomHeavy = (rmsSubTotal + rmsPunchTotal) > (rmsHiTotal * 1.40f + 0.010f);

        float leftLow = 0.0f, rightLow = 0.0f;
        float transL = 0.0f, transR = 0.0f;
        float sharp = 0.28f;

        if (inGameplay) {
            // GAMEPLAY MODE: 100% SILENT during normal running & stage BGM!
            // 1) Sustained heavy rumble ONLY on massive LFE earthquakes / collapses / roaring machinery
            const float lfeGate = std::max(0.22f, slowLfe * 2.25f);
            if (rmsLfe > lfeGate) {
                const float lfeMag = std::min(1.0f, (rmsLfe - lfeGate) * 3.2f);
                const float balL = (rmsSubL + 0.02f) / (rmsSubL + rmsSubR + 0.04f);
                const float balR = 1.0f - balL;
                leftLow  = std::min(1.0f, lfeMag * (0.72f + 0.56f * balL));
                rightLow = std::min(1.0f, lfeMag * (0.72f + 0.56f * balR));
                sharp = 0.22f;
            }

            // 2) Isolated high-energy explosion / smash transient (high crest factor + 150ms cooldown)
            if (transientCooldownSamples == 0 && !voiceActive && bottomHeavy) {
                const float onsetL = std::max(0.0f, fastSubL - prevFastSubL) + std::max(0.0f, fastPunchL - prevFastPunchL) * 0.85f;
                const float onsetR = std::max(0.0f, fastSubR - prevFastSubR) + std::max(0.0f, fastPunchR - prevFastPunchR) * 0.85f;
                const float ratioL = (fastSubL + fastPunchL) / std::max(0.065f, slowSubL + slowPunchL);
                const float ratioR = (fastSubR + fastPunchR) / std::max(0.065f, slowSubR + slowPunchR);
                const float maxOnset = std::max(onsetL, onsetR);
                const float maxRatio = std::max(ratioL, ratioR);

                if (maxOnset > 0.055f && maxRatio > 2.85f && (rmsSubTotal + rmsPunchTotal) > 0.20f) {
                    transL = std::min(1.0f, onsetL * 5.0f);
                    transR = std::min(1.0f, onsetR * 5.0f);
                    leftLow  = std::max(leftLow,  transL * 0.65f);
                    rightLow = std::max(rightLow, transR * 0.65f);
                    sharp = 0.38f;
                    transientCooldownSamples = 7200u; // 150 ms refractory period (never chatters on BGM drums!)
                }
            }
        } else if (inCutscene) {
            // CUTSCENE MODE: Zero voice vibration + distance-graduated footsteps, hits, earthquakes & machinery
            // 1) Earthquakes, collapsing structures, roaring Eggman machinery (pure LFE / <95 Hz sub-bass)
            const float lfeThresh = voiceActive ? 0.17f : 0.11f;
            const float subThreshL = std::max(0.11f, slowSubL * 1.85f);
            const float subThreshR = std::max(0.11f, slowSubR * 1.85f);
            const float subExL = (!voiceActive && fastSubL > subThreshL) ? (fastSubL - subThreshL) * 2.9f : 0.0f;
            const float subExR = (!voiceActive && fastSubR > subThreshR) ? (fastSubR - subThreshR) * 2.9f : 0.0f;
            const float lfeEx  = (rmsLfe > lfeThresh) ? (rmsLfe - lfeThresh) * 3.4f : 0.0f;

            if (subExL > 0.0f || subExR > 0.0f || lfeEx > 0.0f) {
                leftLow  = std::min(1.0f, subExL + lfeEx * 0.92f);
                rightLow = std::min(1.0f, subExR + lfeEx * 0.88f);
                sharp = 0.20f;
            }

            // 2) Distance-graduated footsteps & character strikes/impacts (strictly blocked during speech!)
            if (transientCooldownSamples == 0 && !voiceActive && bottomHeavy) {
                const float onsetL = std::max(0.0f, fastSubL - prevFastSubL) * 1.15f + std::max(0.0f, fastPunchL - prevFastPunchL);
                const float onsetR = std::max(0.0f, fastSubR - prevFastSubR) * 1.15f + std::max(0.0f, fastPunchR - prevFastPunchR);
                const float ratioL = (fastSubL + fastPunchL) / std::max(0.032f, slowSubL + slowPunchL);
                const float ratioR = (fastSubR + fastPunchR) / std::max(0.032f, slowSubR + slowPunchR);
                const float peakEnergy = std::max(fastSubL + fastPunchL, fastSubR + fastPunchR);
                const float maxOnset = std::max(onsetL, onsetR);
                const float maxRatio = std::max(ratioL, ratioR);

                // Acoustic loudness encodes distance naturally:
                //   0.055..0.11 -> distant footstep (gentle low tap 0.12..0.24)
                //   0.11..0.24  -> close footstep / jump landing (grounded thump 0.25..0.48)
                //   > 0.24      -> punch / clash / smash / mech stomp (strong stereo impact 0.52..0.92)
                if (maxOnset > 0.022f && maxRatio > 2.20f && peakEnergy > 0.055f) {
                    const float normMag = std::clamp((peakEnergy - 0.045f) / 0.38f, 0.0f, 1.0f);
                    const float gradMag = 0.12f + 0.80f * std::pow(normMag, 1.30f);
                    const float sumO = onsetL + onsetR + 0.0001f;
                    const float panL = std::clamp(0.45f + 0.70f * (onsetL / sumO), 0.35f, 1.0f);
                    const float panR = std::clamp(0.45f + 0.70f * (onsetR / sumO), 0.35f, 1.0f);

                    transL = std::min(1.0f, gradMag * panL);
                    transR = std::min(1.0f, gradMag * panR);
                    leftLow  = std::max(leftLow,  transL * 0.42f);
                    rightLow = std::max(rightLow, transR * 0.42f);
                    sharp = (peakEnergy > 0.22f) ? 0.44f : 0.26f;
                    transientCooldownSamples = 8160u; // 170 ms natural step/impact separation
                }
            }
        }

        peakLeftLow  = std::max(peakLeftLow,  leftLow);
        peakRightLow = std::max(peakRightLow, rightLow);
        if (transL > peakTransL || transR > peakTransR) {
            peakTransL = std::max(peakTransL, transL);
            peakTransR = std::max(peakTransR, transR);
            peakSharp  = sharp;
        }

        samplesAccum += frameCount;
        // Emit every ~1536 samples (~32ms -> ~31 Hz clean event-driven stream)
        if (samplesAccum >= 1536u) {
            const float maxSig = std::max(
                std::max(peakLeftLow, peakRightLow),
                std::max(peakTransL, peakTransR));
            const bool activeNow = (maxSig >= 0.11f);
            if (activeNow) {
                MarathonIOS_OnAudioHapticsPulse(
                    peakLeftLow,
                    peakRightLow,
                    0.0f,
                    0.0f,
                    peakTransL,
                    peakTransR,
                    peakSharp);
                wasActive = true;
            } else if (wasActive) {
                // Clean zero-stop once rumble finishes
                MarathonIOS_OnAudioHapticsPulse(0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.30f);
                wasActive = false;
            }
            peakLeftLow = peakRightLow = 0.0f;
            peakTransL = peakTransR = 0.0f;
            peakSharp = 0.30f;
            samplesAccum = 0;
        }
    }
};

static MarathonAudioHapticsAnalyzer g_audioHapticsAnalyzer;

void MarathonIOS_SetAudioHapticsMode(bool inGameplay, bool inCutscene) {
    g_audioHapticsInGameplay.store(inGameplay, std::memory_order_release);
    g_audioHapticsInCutscene.store(inCutscene, std::memory_order_release);
}

void MarathonIOS_FeedAudioHaptics(const float* in6chPlanar, uint32_t frameCount) {
    if (!in6chPlanar || frameCount == 0) return;
    const bool inGameplay = g_audioHapticsInGameplay.load(std::memory_order_acquire);
    const bool inCutscene = g_audioHapticsInCutscene.load(std::memory_order_acquire);
    if (IsLifecycleParked() || (!inGameplay && !inCutscene)) {
        g_audioHapticsAnalyzer.Reset();
        return;
    }
    g_audioHapticsAnalyzer.ProcessFrame(in6chPlanar, frameCount, inGameplay, inCutscene);
}

void MarathonIOS_SetAppSuspended(bool suspended) {
    EnsureDiagnosticsInitialized();
    if (suspended) {
        const uint32_t prevMask = g_metalParkReasons.fetch_or(kParkLifecycle, std::memory_order_acq_rel);
        if ((prevMask & kParkLifecycle) != 0u) {
            // Idempotent safety: ensure any late-arriving render/GPU work is drained before backgrounding
            WaitForRenderThreadIdle(400);
            if (MarathonIOS_DrainPlumeInFlightGPU != nullptr) {
                MarathonIOS_DrainPlumeInFlightGPU();
            }
            return;
        }
        // 1. Immediately pause MetalFX pacer & drain any in-flight pacer MTLCommandBuffer (NEVER per-frame!)
        MarathonIOS_LosslessOnSuspendChanged(true);
        MarathonIOS_ResetVirtualControllerInputs();
        MarathonIOS_ApplyProMotionRefreshRate(g_effectiveTargetFps.load(std::memory_order_acquire));
        // 2. Pause SDLAudio cleanly across background transitions (separate flag preserves Build-142 post-call recovery!)
        if (MarathonIOS_AudioSuspendOutput != nullptr) {
            MarathonIOS_AudioSuspendOutput();
            g_audioPausedByBackground.store(true, std::memory_order_release);
        }
        // 3. Synchronously wait for Render Thread to exit ExecuteCommandList, then drain in-flight Plume GPU CBs
        //    so ZERO GPU commands run after DidEnterBackground (eliminates gpus_ReturnNotPermittedKillClient!)
        WaitForRenderThreadIdle(400);
        if (MarathonIOS_DrainPlumeInFlightGPU != nullptr) {
            MarathonIOS_DrainPlumeInFlightGPU();
        }
        // 4. Freeze watchdog clocks cleanly while backgrounded
        const uint64_t nowBg = MonotonicNowMs();
        g_lastMainHbMs.store(nowBg, std::memory_order_release);
        g_lastRenderHbMs.store(nowBg, std::memory_order_release);
        g_stallDumpStage.store(0, std::memory_order_relaxed);
        const uint32_t curMask = g_metalParkReasons.load(std::memory_order_acquire);
        char suspMsg[160];
        std::snprintf(suspMsg, sizeof(suspMsg),
                      "App suspended (lock/background) — drained GPU, paused audio & watchdog cleanly (parkMask=0x%x)",
                      curMask);
        MarathonIOS_LogLine("LIFECYCLE", suspMsg);
    } else {
        g_appInBackground.store(false, std::memory_order_release);
        uint32_t clearBits = kParkLifecycle;
        // When TVMode == 0 and no active TV display handoff is running, assert/clear any stale kParkTVHandoff bit!
        if (!g_tvModeActive.load(std::memory_order_acquire) && !g_tvHandoffInFlight.load(std::memory_order_acquire)) {
            clearBits |= kParkTVHandoff;
        }
        const uint32_t prevMask = g_metalParkReasons.fetch_and(~clearBits, std::memory_order_acq_rel);
        const uint32_t newMask = prevMask & ~clearBits;
        const bool wasLifecycleParked = (prevMask & kParkLifecycle) != 0u;
        // Always wake all waiters & verify swapchain whenever unparked — immune to rapid <100ms resign/active bounces!
        if (newMask == 0u) {
            WakeAllRenderWaitersIfUnparked(/*forceSwapResync=*/true, /*resumeAudio=*/wasLifecycleParked);
        } else {
            g_swapChainForceResync.store(true, std::memory_order_release);
            if (MarathonIOS_ResetMetalLayerCache != nullptr) {
                MarathonIOS_ResetMetalLayerCache();
            }
            const uint64_t now = MonotonicNowMs();
            g_lastMainHbMs.store(now, std::memory_order_release);
            g_lastRenderHbMs.store(now, std::memory_order_release);
            g_stallDumpStage.store(0, std::memory_order_relaxed);
        }
        if (wasLifecycleParked) {
            MarathonIOS_NotifyModPerfTransitionGrace("app_resume");
            char actMsg[160];
            std::snprintf(actMsg, sizeof(actMsg),
                          "App active (foreground/unlocked) — resuming Metal, audio & watchdog cleanly (parkMask=0x%x)",
                          newMask);
            MarathonIOS_LogLine("LIFECYCLE", actMsg);
        }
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

bool MarathonIOS_IsMainThread(void) {
    return pthread_main_np() != 0;
}

void MarathonIOS_WakeMainRunLoop(void) {
    CFRunLoopRef rl = g_cachedMainRunLoop.load(std::memory_order_acquire);
    if (!rl) {
        rl = CFRunLoopGetMain();
        if (rl) {
            g_cachedMainRunLoop.store(rl, std::memory_order_release);
        }
    }
    if (rl) {
        CFRunLoopWakeUp(rl);
    }
}

void MarathonIOS_PumpMainRunLoopSlice(double maxSeconds) {
    if (pthread_main_np() == 0) return;
    static thread_local bool s_inRunLoopPumpSlice = false;
    if (s_inRunLoopPumpSlice) return;
    s_inRunLoopPumpSlice = true;

    if (maxSeconds < 0.0001) maxSeconds = 0.0001;
    if (maxSeconds > 0.0020) maxSeconds = 0.0020;

    if (!g_cachedMainRunLoop.load(std::memory_order_relaxed)) {
        g_cachedMainRunLoop.store(CFRunLoopGetMain(), std::memory_order_release);
    }

    @autoreleasepool {
        CFRunLoopRunInMode(kCFRunLoopDefaultMode, maxSeconds, true);
    }

    s_inRunLoopPumpSlice = false;
}

void MarathonIOS_ApplyProMotionRefreshRate(int targetFps) {
    const BOOL suspended = IsRenderingPaused() ? YES : NO;
    const BOOL modActive = MarathonIOS_IsModRuntimeActive() ? YES : NO;
    const BOOL tvActive = (MarathonIOS_IsTVModeActive() ||
                           (KronosCastIsStreaming != nullptr && KronosCastIsStreaming())) ? YES : NO;
    static std::atomic<int> s_lastAppliedKey{-1};
    const int key = (targetFps << 3) | (tvActive ? 4 : 0) | (suspended ? 2 : 0) | (modActive ? 1 : 0);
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

static void StartDiagMainThreadStallProbe() {
    bool expected = false;
    if (!g_diagMainProbeRunning.compare_exchange_strong(expected, true, std::memory_order_acq_rel)) {
        return;
    }
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        while (g_diagSessionActive.load(std::memory_order_acquire)) {
            if (!IsLifecycleParked()) {
                bool inFlightExp = false;
                if (g_diagMainProbeInFlight.compare_exchange_strong(inFlightExp, true, std::memory_order_acq_rel)) {
                    const uint64_t t0 = MonotonicNowUs();
                    g_diagMainProbeStartUs.store(t0, std::memory_order_release);
                    dispatch_async(dispatch_get_main_queue(), ^{
                        const uint64_t nowUs = MonotonicNowUs();
                        const uint64_t dtUs = (nowUs >= t0) ? (nowUs - t0) : 0ULL;
                        UpdateAtomicMaxU64(g_diagMainStallMaxUs, dtUs);
                        g_diagMainProbeInFlight.store(false, std::memory_order_release);
                    });
                } else {
                    const uint64_t t0 = g_diagMainProbeStartUs.load(std::memory_order_acquire);
                    const uint64_t nowUs = MonotonicNowUs();
                    if (t0 > 0 && nowUs > t0) {
                        UpdateAtomicMaxU64(g_diagMainStallMaxUs, nowUs - t0);
                    }
                }
            }
            usleep(50000); // 50ms probe cadence, active strictly during 10s diag window
        }
        g_diagMainProbeRunning.store(false, std::memory_order_release);
    });
}

void MarathonIOS_DiagSessionStart(void) {
    EnsureDiagnosticsInitialized();
    {
        std::lock_guard<std::mutex> lock(g_diagMutex);
        g_diagLiveLogs.clear();
        g_diagLiveLogsDropped = 0;
        g_diagPerfRows.clear();
        g_diagPerfEvents.clear();
        g_diagPerfEventsDropped = 0;
        g_diagWatchdogStalls.store(0, std::memory_order_relaxed);
        g_diagAudioRouteChanges.store(0, std::memory_order_relaxed);
        g_diagAudioInterruptions.store(0, std::memory_order_relaxed);
        g_diagThermalChanges.store(0, std::memory_order_relaxed);
        g_diagSwapchainResyncs.store(0, std::memory_order_relaxed);
        g_diagMainStallMaxUs.store(0, std::memory_order_release);
        g_diagMainProbeInFlight.store(false, std::memory_order_release);
        g_diagMainProbeStartUs.store(0, std::memory_order_release);
        MarathonIOS_ResetTouchDiagCounters();
        g_diagStartMs.store(MonotonicNowMs(), std::memory_order_release);
        g_diagSessionActive.store(true, std::memory_order_release);
    }
    StartDiagMainThreadStallProbe();
    MarathonIOS_LogLine("DIAG", "10s diagnostic recording started");
}

double MarathonIOS_GetMainRunloopMaxStallMs(void) {
    uint64_t maxUs = g_diagMainStallMaxUs.load(std::memory_order_acquire);
    if (g_diagMainProbeInFlight.load(std::memory_order_acquire)) {
        const uint64_t t0 = g_diagMainProbeStartUs.load(std::memory_order_acquire);
        const uint64_t nowUs = MonotonicNowUs();
        if (t0 > 0 && nowUs > t0) {
            maxUs = std::max(maxUs, nowUs - t0);
        }
    }
    return static_cast<double>(maxUs) / 1000.0;
}

bool MarathonIOS_DiagSessionIsActive(void) {
    return g_diagSessionActive.load(std::memory_order_acquire);
}

int MarathonIOS_DiagSessionRemainingSeconds(void) {
    if (!g_diagSessionActive.load(std::memory_order_acquire)) return 0;
    const uint64_t now = MonotonicNowMs();
    const uint64_t start = g_diagStartMs.load(std::memory_order_acquire);
    const uint64_t elapsed = (now >= start) ? (now - start) : 0ULL;
    if (elapsed >= kDiagSessionDurationMs) return 0;
    return static_cast<int>((kDiagSessionDurationMs - elapsed + 999ULL) / 1000ULL);
}

static void DiagAppendStr(std::string& report, const std::string& s) {
    if (report.size() >= kDiagMaxReportBytes - 160) return;
    const size_t avail = (kDiagMaxReportBytes - 160) - report.size();
    if (s.size() <= avail) {
        report.append(s);
    } else {
        report.append(s.data(), avail);
    }
}

static void DiagAppendFmt(std::string& report, const char* fmt, ...) {
    char tmp[512];
    va_list ap;
    va_start(ap, fmt);
    std::vsnprintf(tmp, sizeof(tmp), fmt, ap);
    va_end(ap);
    DiagAppendStr(report, tmp);
}

bool MarathonIOS_DiagSessionStopAndExport(char* outFilePath, size_t outFilePathSize) {
    EnsureDiagnosticsInitialized();

    const uint64_t nowMs = MonotonicNowMs();
    const uint64_t bootMs = g_bootMonotonicMs.load(std::memory_order_relaxed);
    const uint64_t startMs = g_diagStartMs.load(std::memory_order_acquire);
    const double uptimeSec = (nowMs >= bootMs) ? (static_cast<double>(nowMs - bootMs) / 1000.0) : 0.0;
    const double windowSec = (startMs > 0 && nowMs >= startMs)
        ? std::min(15.0, static_cast<double>(nowMs - startMs) / 1000.0)
        : 0.0;

    std::vector<DiagCollapsedEntry> preWindowCopy;
    std::vector<DiagCollapsedEntry> liveLogsCopy;
    std::vector<std::string> perfRowsCopy;
    std::vector<DiagCollapsedEntry> perfEventsCopy;
    uint32_t liveDropped = 0;
    uint32_t perfDropped = 0;

    {
        std::lock_guard<std::mutex> lock(g_diagMutex);
        g_diagSessionActive.store(false, std::memory_order_release);
        preWindowCopy.assign(g_diagPreWindowRing.begin(), g_diagPreWindowRing.end());
        liveLogsCopy.swap(g_diagLiveLogs);
        perfRowsCopy.swap(g_diagPerfRows);
        perfEventsCopy.swap(g_diagPerfEvents);
        liveDropped = g_diagLiveLogsDropped;
        perfDropped = g_diagPerfEventsDropped;
        g_diagLiveLogsDropped = 0;
        g_diagPerfEventsDropped = 0;
    }

    const uint32_t stalls = g_diagWatchdogStalls.load(std::memory_order_relaxed);
    const uint32_t routeChanges = g_diagAudioRouteChanges.load(std::memory_order_relaxed);
    const uint32_t audioInts = g_diagAudioInterruptions.load(std::memory_order_relaxed);
    const uint32_t thermalChanges = g_diagThermalChanges.load(std::memory_order_relaxed);
    const uint32_t swapResyncs = g_diagSwapchainResyncs.load(std::memory_order_relaxed);

    // Collect compact hardware, MetalFX, audio, and controller telemetry
    char hwModel[64] = "unknown";
    size_t hwLen = sizeof(hwModel) - 1;
    sysctlbyname("hw.machine", hwModel, &hwLen, nullptr, 0);
    NSOperatingSystemVersion osVer = [[NSProcessInfo processInfo] operatingSystemVersion];
    NSString *appVerStr = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"1.1.0";
    NSString *buildNumStr = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @"1";
    NSString *sysLang = ([NSLocale preferredLanguages].count > 0) ? [NSLocale preferredLanguages].firstObject : @"en";

    MarathonIOSHardwareProfile hp{};
    MarathonIOS_GetHardwareProfile(&hp);

    MarathonIOSMetalFXConfig mfxCfg{};
    MarathonIOS_MetalFXGetConfig(&mfxCfg);
    const int perfMode = MarathonIOS_GetPerformanceMode();
    const double measuredOutFps = MarathonIOS_GetMeasuredOutputFPS();
    const char* backendTag = MarathonIOS_GetActiveBackendTag() ?: "Metal3";
    const uint64_t footprintMiB = QueryProcessFootprintMiB();
    const int thermalState = g_thermalState.load(std::memory_order_acquire);
    const bool lpm = g_lowPowerMode.load(std::memory_order_acquire);
    const bool tvActive = g_tvModeActive.load(std::memory_order_acquire);
    const int tvOverride = MarathonIOS_GetTVControllerOverride();

    static const char* kThermalNames[4] = { "Nominal", "Fair", "Serious", "Critical" };
    static const char* kPerfModeNames[5] = { "Normal", "Eco", "Boost", "Ultra", "Advanced" };
    static const char* kUpNames[3] = { "Off", "Temporal", "Spatial" };
    static const char* kAudioNames[5] = { "Off", "Auto", "PhoneSpeakers", "TVSpeakers", "Headphones" };

    // Live AVAudioSession snapshot
    std::string audioRouteSummary = "unknown";
    double audioSR = 0.0;
    double audioBufMs = 0.0;
    int audioCh = 0;
    @autoreleasepool {
        AVAudioSession *sess = [AVAudioSession sharedInstance];
        audioSR = sess.sampleRate;
        audioBufMs = sess.IOBufferDuration * 1000.0;
        audioCh = static_cast<int>(sess.outputNumberOfChannels);
        NSMutableString *ports = [NSMutableString string];
        for (AVAudioSessionPortDescription *outPort in sess.currentRoute.outputs) {
            if (ports.length > 0) [ports appendString:@","];
            [ports appendFormat:@"%@", outPort.portType ?: @"?"];
        }
        if (ports.length > 0) {
            audioRouteSummary = DiagSanitizeLine(ports.UTF8String, 64);
        }
    }

    char ctrlDiagBuf[2048] = {};
    MarathonIOS_AppendControllerDiagSummary(ctrlDiagBuf, sizeof(ctrlDiagBuf));

    // Build structured, strictly bounded <= 12 KB diagnostic report
    std::string report;
    report.reserve(kDiagMaxReportBytes + 256);

    DiagAppendFmt(report, "=== KRONOSIOS COMPACT DIAGNOSTIC LOG (%.1fs WINDOW) ===\n", windowSec);
    DiagAppendFmt(report, "App=v%s(%s) | Device=%s | iOS=%ld.%ld.%ld | Lang=%s\n",
                  appVerStr.UTF8String, buildNumStr.UTF8String, hwModel,
                  static_cast<long>(osVer.majorVersion),
                  static_cast<long>(osVer.minorVersion),
                  static_cast<long>(osVer.patchVersion),
                  sysLang.UTF8String);
    DiagAppendFmt(report, "HW: Tier=%d GPU=Apple%d RAM=%uMiB MaxHz=%d 120HzOK=%d HW_BC=%d Pad=%d Scale=%.1fx\n",
                  hp.tier, hp.gpuFamily, hp.ramMiB, hp.maxRefreshHz,
                  hp.supports120Hz ? 1 : 0, hp.supportsBC ? 1 : 0,
                  hp.isPad ? 1 : 0, hp.screenScale);
    DiagAppendFmt(report, "Runtime: Uptime=%.1fs Mem=%lluMiB Thermal=%s(%d) LPM=%d TVMode=%d TVOverride=%d\n",
                  uptimeSec, static_cast<unsigned long long>(footprintMiB),
                  kThermalNames[thermalState & 3], thermalState, lpm ? 1 : 0,
                  tvActive ? 1 : 0, tvOverride);
    DiagAppendFmt(report, "Watchdog: MainPhase=%s RenderPhase=%s Frames=%llu Stalls10s=%u SwapResyncs10s=%u ThermalChg10s=%u\n\n",
                  g_lastMainPhase.load(std::memory_order_relaxed),
                  g_lastRenderPhase.load(std::memory_order_relaxed),
                  static_cast<unsigned long long>(g_hbFrameCount.load(std::memory_order_relaxed)),
                  stalls, swapResyncs, thermalChanges);

    DiagAppendStr(report, "[VIDEO & PERFORMANCE]\n");
    DiagAppendFmt(report, "PerfMode=%s Up=%s FG=%d(rt=%d) RenderScale=%.2f OutScale=%.2f BaseCap=%d EffTarget=%d MeasuredOutFPS=%.1f ThermalScale=%d Backend=%s\n",
                  kPerfModeNames[(perfMode >= 0 && perfMode < 5) ? perfMode : 0],
                  kUpNames[(mfxCfg.upscaleMode >= 0 && mfxCfg.upscaleMode < 3) ? mfxCfg.upscaleMode : 0],
                  mfxCfg.frameGenEnabled ? 1 : 0,
                  MarathonIOS_IsFrameGenRuntimeActive() ? 1 : 0,
                  mfxCfg.renderScale, mfxCfg.outputResolutionScale,
                  mfxCfg.baseFpsLimit, g_effectiveTargetFps.load(std::memory_order_acquire),
                  measuredOutFps, MarathonIOS_GetThermalScalingEnabled() ? 1 : 0, backendTag);
    if (MarathonIOS_IsModRuntimeActive()) {
        char modCamSummary[384] = {};
        MarathonIOS_GetModCameraDiscoverySummary(modCamSummary, sizeof(modCamSummary));
        if (modCamSummary[0] != '\0') {
            DiagAppendFmt(report, "ModCameras: %s\n", modCamSummary);
        }
        char modFboSummary[384] = {};
        MarathonIOS_GetModFboDiscoverySummary(modFboSummary, sizeof(modFboSummary));
        if (modFboSummary[0] != '\0') {
            DiagAppendFmt(report, "ModFBOs: %s\n", modFboSummary);
        }
        char modCullSummary[384] = {};
        MarathonIOS_GetModCullStatusSummary(modCullSummary, sizeof(modCullSummary));
        if (modCullSummary[0] != '\0') {
            DiagAppendFmt(report, "ModCull: %s\n", modCullSummary);
        }
    }
    if (!perfRowsCopy.empty()) {
        DiagAppendStr(report, "Perf1Hz:\n");
        for (const auto& row : perfRowsCopy) {
            DiagAppendFmt(report, "  %s\n", row.c_str());
        }
    } else {
        DiagAppendStr(report, "Perf1Hz: (no 1Hz samples during window)\n");
    }
    if (!perfEventsCopy.empty()) {
        DiagAppendStr(report, "PerfAnomalies:\n");
        for (const auto& ev : perfEventsCopy) {
            if (ev.count > 1) {
                DiagAppendFmt(report, "  [+%6.1fs] %s (x%u)\n", ev.elapsedSec, ev.text.c_str(), ev.count);
            } else {
                DiagAppendFmt(report, "  [+%6.1fs] %s\n", ev.elapsedSec, ev.text.c_str());
            }
        }
        if (perfDropped > 0) DiagAppendFmt(report, "  (... %u additional perf events omitted)\n", perfDropped);
    }

    DiagAppendStr(report, "\n[AUDIO & 3D DSP]\n");
    const int audioMode = g_spatialAudioMode.load(std::memory_order_acquire);
    const int audioProf = MarathonIOS_GetActiveSpatialAudioProfile();
    DiagAppendFmt(report, "3DMode=%s(%d) ActiveProfile=%s(%d) Ports=[%s] SR=%.0fHz Ch=%d IOBuf=%.1fms RouteChg10s=%u Int10s=%u\n",
                  kAudioNames[(audioMode >= 0 && audioMode < 5) ? audioMode : 0], audioMode,
                  kAudioNames[(audioProf >= 0 && audioProf < 5) ? audioProf : 0], audioProf,
                  audioRouteSummary.c_str(), audioSR, audioCh, audioBufMs, routeChanges, audioInts);

    DiagAppendStr(report, "\n[CONTROLLERS, INPUT & HAPTICS]\n");
    if (ctrlDiagBuf[0] != '\0') {
        DiagAppendStr(report, ctrlDiagBuf);
    } else {
        DiagAppendStr(report, "(controller summary unavailable)\n");
    }

    DiagAppendStr(report, "\n[ANOMALIES & LIVE EVENTS (DEDUPLICATED)]\n");
    if (!liveLogsCopy.empty()) {
        DiagAppendStr(report, "-- Live Window --\n");
        for (const auto& e : liveLogsCopy) {
            if (e.count > 1) {
                DiagAppendFmt(report, "  [+%6.1fs][%s] %s (x%u)\n", e.elapsedSec, e.tag.c_str(), e.text.c_str(), e.count);
            } else {
                DiagAppendFmt(report, "  [+%6.1fs][%s] %s\n", e.elapsedSec, e.tag.c_str(), e.text.c_str());
            }
        }
        if (liveDropped > 0) DiagAppendFmt(report, "  (... %u additional events collapsed)\n", liveDropped);
    } else {
        DiagAppendStr(report, "-- Live Window: 0 anomalies recorded --\n");
    }
    if (!preWindowCopy.empty()) {
        DiagAppendStr(report, "-- Recent Pre-Window Alerts --\n");
        const size_t startIdx = (preWindowCopy.size() > 14) ? (preWindowCopy.size() - 14) : 0;
        for (size_t i = startIdx; i < preWindowCopy.size(); ++i) {
            const auto& e = preWindowCopy[i];
            if (e.count > 1) {
                DiagAppendFmt(report, "  [+%6.1fs][%s] %s (x%u)\n", e.elapsedSec, e.tag.c_str(), e.text.c_str(), e.count);
            } else {
                DiagAppendFmt(report, "  [+%6.1fs][%s] %s\n", e.elapsedSec, e.tag.c_str(), e.text.c_str());
            }
        }
    }

    char footer[96];
    std::snprintf(footer, sizeof(footer), "=== END KRONOSIOS LOG (%zu bytes) ===\n", report.size());
    report.append(footer);

    // Save compact log into Documents/MarathonRecomp/Logs/kronos_diag_YYYYMMDD_HHMMSS.log (keep latest 5)
    std::filesystem::path logsDir = os::process::GetExecutableRoot() / "Logs";
    std::error_code ec;
    std::filesystem::create_directories(logsDir, ec);

    std::time_t wallNow = std::time(nullptr);
    std::tm tmNow{};
    localtime_r(&wallNow, &tmNow);
    char fname[64];
    std::snprintf(fname, sizeof(fname), "kronos_diag_%04d%02d%02d_%02d%02d%02d.log",
                  tmNow.tm_year + 1900, tmNow.tm_mon + 1, tmNow.tm_mday,
                  tmNow.tm_hour, tmNow.tm_min, tmNow.tm_sec);
    std::filesystem::path outPath = logsDir / fname;

    FILE* fp = std::fopen(outPath.c_str(), "wb");
    if (!fp) {
        if (outFilePath && outFilePathSize > 0) outFilePath[0] = '\0';
        return false;
    }
    std::fwrite(report.data(), 1, report.size(), fp);
    std::fflush(fp);
    std::fclose(fp);

    // Auto-prune old diagnostic logs beyond the 5 most recent
    std::vector<std::filesystem::path> oldLogs;
    for (const auto& entry : std::filesystem::directory_iterator(logsDir, ec)) {
        if (!entry.is_regular_file(ec)) continue;
        std::string n = entry.path().filename().string();
        if (n.rfind("kronos_diag_", 0) == 0 && n.size() > 4 && n.substr(n.size() - 4) == ".log") {
            oldLogs.push_back(entry.path());
        }
    }
    if (oldLogs.size() > 5) {
        std::sort(oldLogs.begin(), oldLogs.end());
        for (size_t i = 0; i + 5 < oldLogs.size(); ++i) {
            std::filesystem::remove(oldLogs[i], ec);
        }
    }

    if (outFilePath && outFilePathSize > 0) {
        std::snprintf(outFilePath, outFilePathSize, "%s", outPath.c_str());
    }
    char doneMsg[160];
    std::snprintf(doneMsg, sizeof(doneMsg), "Exported compact diagnostic snapshot (%zu bytes): %s", report.size(), fname);
    MarathonIOS_LogLine("DIAG", doneMsg);
    return true;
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
    // Phase 2 Mod Hot-Path Log Suppressor: prevent repeated "Loading file:" asset probes from stalling
    // the Guest Thread on os_log_with_type + SessionLogChannel during modded gameplay (vanilla untouched).
    if (MarathonIOS_IsModRuntimeActive() &&
        type != ELogType::Error && type != ELogType::Warning &&
        ((str.size() >= 14 && std::memcmp(str.data(), "Loading file: ", 14) == 0) ||
         (str.size() >= 18 && std::memcmp(str.data(), "[*] Loading file: ", 18) == 0))) {
        return;
    }
    if (!g_marathonLog) Init();
    std::string msg(str);
    const char* level = (type == ELogType::Error) ? "ERR" :
                        (type == ELogType::Warning) ? "WARN" : "INFO";
    if (func) {
        os_log_with_type(g_marathonLog,
                         type == ELogType::Error ? OS_LOG_TYPE_ERROR : OS_LOG_TYPE_INFO,
                         "[%{public}s] %{public}s", func, msg.c_str());
        std::string full = std::string("[") + func + "] " + msg;
        MarathonIOS_LogLine(level, full.c_str());
    } else {
        os_log_with_type(g_marathonLog,
                         type == ELogType::Error ? OS_LOG_TYPE_ERROR : OS_LOG_TYPE_INFO,
                         "%{public}s", msg.c_str());
        MarathonIOS_LogLine(level, msg.c_str());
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
