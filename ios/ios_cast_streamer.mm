// Clean-room Native Wireless TV Cast Engine for KronosiOS v1.1.0 (Step 2: 16:9 Fullscreen + AAC Audio Chromecast Ultra via 0F5096E8)
// ZERO third-party SDKs, ZERO paid Developer ID, ZERO external servers.
// Uses exclusively Apple system frameworks:
//   Network.framework, VideoToolbox, AudioToolbox, CoreVideo, CoreMedia, CommonCrypto, Security, Metal, Foundation.
//
// Architecture:
//   1. Dedicated Documents/MarathonRecomp/Logs/ios_cast.log (2 MiB cap, overwritten on launch)
//   2. On-demand mDNS discovery (_googlecast._tcp) ONLY while picker modal is open
//   3. Self-contained ~80-line Cast v2 Protobuf wire codec + TLS (port 8009) session manager
//   4. Built-in Chrome Mirroring receiver launch (0F5096E8) + urn:x-cast:com.google.cast.webrtc dual-stream OFFER/ANSWER
//   5. Zero-copy Metal -> 3-surface CVPixelBufferPool (1280x720 BGRA) -> hardware VideoToolbox H.264 60fps
//   6. Lock-free SPSC PCM tap -> hardware AudioToolbox AAC-LC (48kHz stereo 128kbps ADTS) + local speaker auto-mute
//   7. Full-frame AES-128-CTR (CommonCrypto CTR_BE, iv[8..11]) + Cast Streaming RTP + mediaSsrc-demuxed RTCP ACK/NACK/PLI/SR

#import <Foundation/Foundation.h>
#import <Network/Network.h>
#import <Metal/Metal.h>
#import <CoreVideo/CoreVideo.h>
#import <CoreMedia/CoreMedia.h>
#import <VideoToolbox/VideoToolbox.h>
#import <AudioToolbox/AudioToolbox.h>
#import <Security/Security.h>
#import <CommonCrypto/CommonCryptor.h>

#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdarg>
#include <cstdio>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

#include <ios_cast_streamer.h>

@class KronosCastBonjourResolver;

namespace {

// ============================================================================
// 1. Dedicated Cast Session Log (Documents/MarathonRecomp/Logs/ios_cast.log)
// ============================================================================
static constexpr size_t kCastLogMaxBytes = 2u * 1024u * 1024u;
static std::mutex g_castLogMutex;
static FILE* g_castLogFp = nullptr;
static size_t g_castLogBytes = 0;
static bool g_castLogCapped = false;
static uint64_t g_castLogBootMs = 0;

static uint64_t CastMonotonicMs() {
    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<uint64_t>(ts.tv_sec) * 1000ULL + static_cast<uint64_t>(ts.tv_nsec) / 1000000ULL;
}

static uint64_t CastMonotonicUs() {
    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<uint64_t>(ts.tv_sec) * 1000000ULL + static_cast<uint64_t>(ts.tv_nsec) / 1000ULL;
}

static void EnsureCastLogOpenedLocked() {
    if (g_castLogFp || g_castLogCapped) return;
    g_castLogBootMs = CastMonotonicMs();
    @autoreleasepool {
        NSArray<NSString *> *docs = NSSearchPathForDirectoriesInDomains(NSDocumentDirectory, NSUserDomainMask, YES);
        NSString *docDir = docs.firstObject;
        if (!docDir) return;
        NSString *logsDir = [[docDir stringByAppendingPathComponent:@"MarathonRecomp"] stringByAppendingPathComponent:@"Logs"];
        [[NSFileManager defaultManager] createDirectoryAtPath:logsDir withIntermediateDirectories:YES attributes:nil error:nil];
        NSString *logPath = [logsDir stringByAppendingPathComponent:@"ios_cast.log"];
        g_castLogFp = std::fopen(logPath.UTF8String, "wb");
        if (g_castLogFp) {
            NSString *ver = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"1.1.0";
            NSString *build = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @"0";
            char hdr[256];
            int n = std::snprintf(hdr, sizeof(hdr),
                                  "=== KronosiOS v%s (Build %s) Wireless TV Cast Log ===\n",
                                  ver.UTF8String, build.UTF8String);
            if (n > 0) {
                std::fwrite(hdr, 1, static_cast<size_t>(n), g_castLogFp);
                std::fflush(g_castLogFp);
                g_castLogBytes += static_cast<size_t>(n);
            }
        }
    }
}

static void CastLog(const char* fmt, ...) {
    if (!fmt) return;
    char body[1024];
    va_list ap;
    va_start(ap, fmt);
    std::vsnprintf(body, sizeof(body), fmt, ap);
    va_end(ap);

    std::lock_guard<std::mutex> lock(g_castLogMutex);
    EnsureCastLogOpenedLocked();
    if (!g_castLogFp || g_castLogCapped) return;

    const double elapsedSec = static_cast<double>(CastMonotonicMs() - g_castLogBootMs) / 1000.0;
    char line[1200];
    int len = std::snprintf(line, sizeof(line), "[+%07.3fs][CAST] %s\n", elapsedSec, body);
    if (len <= 0) return;
    const size_t writeLen = static_cast<size_t>(len);
    if (g_castLogBytes + writeLen > kCastLogMaxBytes) {
        static const char kCapMsg[] = "[CAST] Log reached 2 MiB cap — silencing further entries.\n";
        std::fwrite(kCapMsg, 1, sizeof(kCapMsg) - 1, g_castLogFp);
        std::fflush(g_castLogFp);
        g_castLogCapped = true;
        return;
    }
    std::fwrite(line, 1, writeLen, g_castLogFp);
    std::fflush(g_castLogFp);
    g_castLogBytes += writeLen;
}

// ============================================================================
// 2. Minimal Self-Contained Cast v2 Protobuf Wire Codec (~80 lines C++)
//    extensions.api.cast_channel.CastMessage:
//      1: protocol_version (varint, 0 = CASTV2_1_0)
//      2: source_id (string)
//      3: destination_id (string)
//      4: namespace (string)
//      5: payload_type (varint, 0 = STRING, 1 = BINARY)
//      6: payload_utf8 (string)
//      7: payload_binary (bytes)
// ============================================================================
struct CastV2Message {
    uint32_t protocolVersion = 0;
    std::string sourceId;
    std::string destinationId;
    std::string ns;
    uint32_t payloadType = 0;
    std::string payloadUtf8;
};

static void PbWriteVarint(std::vector<uint8_t>& out, uint64_t v) {
    while (v >= 0x80u) {
        out.push_back(static_cast<uint8_t>((v & 0x7Fu) | 0x80u));
        v >>= 7;
    }
    out.push_back(static_cast<uint8_t>(v));
}

static void PbWriteStringField(std::vector<uint8_t>& out, uint32_t fieldNum, const std::string& s) {
    PbWriteVarint(out, (static_cast<uint64_t>(fieldNum) << 3) | 2u);
    PbWriteVarint(out, s.size());
    out.insert(out.end(), s.begin(), s.end());
}

static void PbWriteVarintField(std::vector<uint8_t>& out, uint32_t fieldNum, uint64_t v) {
    PbWriteVarint(out, (static_cast<uint64_t>(fieldNum) << 3) | 0u);
    PbWriteVarint(out, v);
}

static std::vector<uint8_t> EncodeCastV2Frame(const CastV2Message& msg) {
    std::vector<uint8_t> body;
    body.reserve(msg.sourceId.size() + msg.destinationId.size() + msg.ns.size() + msg.payloadUtf8.size() + 32u);
    PbWriteVarintField(body, 1, msg.protocolVersion);
    PbWriteStringField(body, 2, msg.sourceId);
    PbWriteStringField(body, 3, msg.destinationId);
    PbWriteStringField(body, 4, msg.ns);
    PbWriteVarintField(body, 5, msg.payloadType);
    if (msg.payloadType == 0) {
        PbWriteStringField(body, 6, msg.payloadUtf8);
    }

    const uint32_t len = static_cast<uint32_t>(body.size());
    std::vector<uint8_t> framed;
    framed.reserve(4u + body.size());
    framed.push_back(static_cast<uint8_t>((len >> 24) & 0xFFu));
    framed.push_back(static_cast<uint8_t>((len >> 16) & 0xFFu));
    framed.push_back(static_cast<uint8_t>((len >> 8) & 0xFFu));
    framed.push_back(static_cast<uint8_t>(len & 0xFFu));
    framed.insert(framed.end(), body.begin(), body.end());
    return framed;
}

static bool PbReadVarint(const uint8_t* data, size_t size, size_t& pos, uint64_t& out) {
    out = 0;
    unsigned shift = 0;
    while (pos < size && shift < 64u) {
        const uint8_t b = data[pos++];
        out |= static_cast<uint64_t>(b & 0x7Fu) << shift;
        if ((b & 0x80u) == 0u) return true;
        shift += 7u;
    }
    return false;
}

static bool DecodeCastV2Body(const uint8_t* data, size_t size, CastV2Message& out) {
    out = CastV2Message{};
    size_t pos = 0;
    while (pos < size) {
        uint64_t tag = 0;
        if (!PbReadVarint(data, size, pos, tag)) return false;
        const uint32_t fieldNum = static_cast<uint32_t>(tag >> 3);
        const uint32_t wireType = static_cast<uint32_t>(tag & 0x7u);
        if (wireType == 0u) {
            uint64_t val = 0;
            if (!PbReadVarint(data, size, pos, val)) return false;
            if (fieldNum == 1u) out.protocolVersion = static_cast<uint32_t>(val);
            else if (fieldNum == 5u) out.payloadType = static_cast<uint32_t>(val);
        } else if (wireType == 2u) {
            uint64_t len = 0;
            if (!PbReadVarint(data, size, pos, len)) return false;
            if (pos + len > size) return false;
            const char* ptr = reinterpret_cast<const char*>(data + pos);
            const size_t slen = static_cast<size_t>(len);
            if (fieldNum == 2u) out.sourceId.assign(ptr, slen);
            else if (fieldNum == 3u) out.destinationId.assign(ptr, slen);
            else if (fieldNum == 4u) out.ns.assign(ptr, slen);
            else if (fieldNum == 6u) out.payloadUtf8.assign(ptr, slen);
            pos += slen;
        } else if (wireType == 1u) {
            if (pos + 8u > size) return false;
            pos += 8u;
        } else if (wireType == 5u) {
            if (pos + 4u > size) return false;
            pos += 4u;
        } else {
            return false;
        }
    }
    return true;
}

static std::string BytesToLowerHex(const uint8_t* bytes, size_t len) {
    static const char kHex[] = "0123456789abcdef";
    std::string out;
    out.resize(len * 2u);
    for (size_t i = 0; i < len; ++i) {
        out[i * 2u]     = kHex[(bytes[i] >> 4) & 0xFu];
        out[i * 2u + 1] = kHex[bytes[i] & 0xFu];
    }
    return out;
}

// ============================================================================
// 3. Global Queues, Discovery & Session State
// ============================================================================
static constexpr const char* kCastAppIdMirroring = "0F5096E8";
static constexpr const char* kCastSenderId       = "sender-0";
static constexpr const char* kCastReceiverId     = "receiver-0";
static constexpr const char* kNsConnection       = "urn:x-cast:com.google.cast.tp.connection";
static constexpr const char* kNsHeartbeat        = "urn:x-cast:com.google.cast.tp.heartbeat";
static constexpr const char* kNsReceiver         = "urn:x-cast:com.google.cast.receiver";
static constexpr const char* kNsWebRtc           = "urn:x-cast:com.google.cast.webrtc";

static constexpr uint32_t kCastWidth                = 1280u;
static constexpr uint32_t kCastHeight               = 720u;
static constexpr uint32_t kCastPoolSlots            = 3u;
static constexpr uint32_t kCastRtpPayloadType       = 96u;
static constexpr uint32_t kCastAudioRtpPayloadType  = 127u;
static constexpr uint32_t kCastAudioSampleRate      = 48000u;
static constexpr uint32_t kCastAudioChannels        = 2u;
static constexpr uint32_t kCastAudioFrameSamples    = 1024u;
static constexpr uint32_t kCastAudioBitrateBps      = 128000u;
static constexpr size_t   kCastMaxPayloadBytes      = 1200u;
static constexpr size_t   kCastRingCapacity         = 128u;
static constexpr uint32_t kMaxUnackedFrames         = 24u;
static constexpr uint32_t kMaxUnackedAudioFrames    = 40u;
static constexpr uint32_t kAudioSpscCapacityFrames  = 16384u;
static constexpr uint16_t kCastTargetDelayMs        = 240u;
static constexpr int32_t  kCastInitBitrateBps       = 3500000;
static constexpr int32_t  kCastMinBitrateBps        = 1500000;
static constexpr int32_t  kCastMaxBitrateBps        = 6000000;
static constexpr uint64_t kCastRetxCooldownMs       = 40ULL;

static dispatch_queue_t GetCastSessionQueue() {
    static dispatch_queue_t q = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        dispatch_queue_attr_t attr = dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INITIATED, 0);
        q = dispatch_queue_create("com.kronos.cast.session", attr);
    });
    return q;
}

static dispatch_queue_t GetCastEncodeQueue() {
    static dispatch_queue_t q = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        dispatch_queue_attr_t attr = dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0);
        q = dispatch_queue_create("com.kronos.cast.encode", attr);
    });
    return q;
}

static dispatch_queue_t GetCastAudioQueue() {
    static dispatch_queue_t q = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        dispatch_queue_attr_t attr = dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0);
        q = dispatch_queue_create("com.kronos.cast.audio", attr);
    });
    return q;
}

static dispatch_queue_t GetCastSendQueue() {
    static dispatch_queue_t q = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        dispatch_queue_attr_t attr = dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0);
        q = dispatch_queue_create("com.kronos.cast.send", attr);
    });
    return q;
}

// Discovery state (protected by g_discoveryMutex)
static std::mutex g_discoveryMutex;
static nw_browser_t g_bonjourBrowser = nil;
static std::unordered_map<std::string, KronosCastDeviceInfo> g_discoveredMap;
static NSMutableDictionary<NSString *, KronosCastBonjourResolver *> *g_resolvers = nil;
static std::atomic<bool> g_isScanning{false};

// Session status (protected by g_statusMutex)
static std::mutex g_statusMutex;
static KronosCastState g_state = KRONOS_CAST_STATE_IDLE;
static KronosCastBackend g_activeBackend = KRONOS_CAST_BACKEND_CHROMECAST;
static std::string g_activeDeviceId;
static std::string g_activeDeviceName;
static std::string g_activeDeviceIp;
static uint16_t g_activeDevicePort = 8009u;
static std::string g_lastError;
static std::atomic<bool> g_castStreaming{false};
static std::atomic<bool> g_castAudioStreaming{false};
static std::atomic<KronosCastStateCallback> g_stateCallback{nullptr};
static std::atomic<uint64_t> g_sessionGeneration{0};

// Cast v2 TLS connection state (accessed strictly on GetCastSessionQueue())
static nw_connection_t g_tlsConn = nil;
static dispatch_source_t g_heartbeatTimer = nil;
static dispatch_source_t g_rtcpSrTimer = nil;
static std::vector<uint8_t> g_tlsRxBuf;
static std::string g_castSessionId;
static std::string g_castTransportId;
static uint32_t g_castReqId = 1u;
static uint32_t g_offerSeqNum = 1u;
static bool g_offerSent = false;
static bool g_answerReceived = false;
static uint64_t g_lastPongMs = 0;

// Cast Streaming crypto & RTP/UDP state (independent keys/SSRCs for video & audio)
static uint8_t g_aesKey[16] = {};
static uint8_t g_aesIvMask[16] = {};
static uint32_t g_videoSsrc = 0;
static uint32_t g_receiverFeedbackSsrc = 0;
static uint8_t g_audioAesKey[16] = {};
static uint8_t g_audioAesIvMask[16] = {};
static uint32_t g_audioSsrc = 0;
static uint32_t g_audioReceiverFeedbackSsrc = 0;
static bool g_audioAccepted = false;
static uint16_t g_udpPort = 0;
static int g_udpFd = -1;
static struct sockaddr_in g_udpDestAddr{};
static dispatch_source_t g_udpReadSource = nil;

// Frame ring buffer & RTP/RTCP counters (protected by g_rtpMutex)
struct CastStoredFrame {
    bool valid = false;
    uint32_t frameId = 0;
    uint32_t rtpTimestamp = 0;
    bool isKeyframe = false;
    std::vector<std::vector<uint8_t>> packets;
    std::vector<uint64_t> lastRetxMs;
};

// Lock-free SPSC ring buffer for real-time 48kHz stereo Float32 PCM capture (zero locks on audio thread!)
struct CastAudioSpscRing {
    float samples[kAudioSpscCapacityFrames * kCastAudioChannels] = {};
    std::atomic<uint32_t> writePos{0};
    std::atomic<uint32_t> readPos{0};
};
static CastAudioSpscRing g_audioSpscRing;

static std::mutex g_udpSendMutex;
static std::mutex g_rtpMutex;
static CastStoredFrame g_frameRing[kCastRingCapacity];
static uint32_t g_nextFrameId = 0;
static uint16_t g_nextRtpSeq = 1;
static uint32_t g_lastSentFrameId = 0;
static uint32_t g_lastAckedFrameId = 0;
static bool g_hasReceivedAck = false;
static uint64_t g_lastAckMs = 0;
static uint64_t g_lastAckAdvanceMs = 0;
static uint64_t g_lastProactiveRetxMs = 0;
static uint64_t g_lastSrSentMs = 0;
static uint64_t g_lastAbrTickMs = 0;
static bool g_stallLoggedForAck = false;
static uint32_t g_lastRtpTimestamp = 0;
static uint32_t g_totalPacketsSent = 0;
static uint32_t g_totalOctetsSent = 0;
static uint32_t g_srSentCount = 0;
static bool g_firstIdrLogged = false;
static bool g_cryptoCheckLogged = false;
static std::atomic<bool> g_forceNextKeyframe{true};
static std::atomic<uint32_t> g_sentFrameCountAtomic{0};
static std::atomic<uint32_t> g_nextFrameIdAtomic{0};
static std::atomic<uint32_t> g_lastAckedFrameIdAtomic{0};
static std::atomic<bool> g_hasReceivedAckAtomic{false};
static std::atomic<uint32_t> g_statsDroppedCapAtomic{0};
static std::atomic<int32_t> g_targetBitrateBps{kCastInitBitrateBps};
static std::atomic<bool> g_abrBackpressureInSec{false};
static std::atomic<uint32_t> g_submittedSinceIdr{0};

// Audio Cast RTP/RTCP ring & counters (protected by g_rtpMutex; independent of video state!)
static CastStoredFrame g_audioFrameRing[kCastRingCapacity];
static uint32_t g_audioNextFrameId = 0;
static uint16_t g_audioNextRtpSeq = 1;
static uint32_t g_audioLastSentFrameId = 0;
static uint32_t g_audioLastAckedFrameId = 0;
static bool g_audioHasReceivedAck = false;
static uint64_t g_audioLastAckMs = 0;
static uint64_t g_audioLastAckAdvanceMs = 0;
static uint64_t g_audioLastProactiveRetxMs = 0;
static uint32_t g_audioLastRtpTimestamp = 0;
static uint32_t g_audioTotalPacketsSent = 0;
static uint32_t g_audioTotalOctetsSent = 0;
static bool g_firstAudioLogged = false;
static uint32_t g_audioStatsFramesEncoded = 0;
static uint64_t g_audioStatsPayloadBytes = 0;
static uint32_t g_audioStatsAckCount = 0;
static uint32_t g_audioStatsNackCount = 0;
static uint32_t g_audioStatsRetxCount = 0;

// AudioToolbox AAC-LC encoder state (accessed on GetCastAudioQueue() / protected by g_audioCodecMutex)
static std::mutex g_audioCodecMutex;
static AudioConverterRef g_audioConverter = nullptr;
static dispatch_source_t g_audioDrainTimer = nil;
static bool g_audioClockInitialized = false;
static uint32_t g_audioClockBaseRtpTs = 0;
static uint64_t g_audioClockChunkSteps = 0;

// 5-second stats telemetry & 1-second ABR state (protected by g_rtpMutex)
static uint64_t g_statsWindowStartMs = 0;
static uint32_t g_statsFramesEncoded = 0;
static double   g_statsEncodeMsSum = 0.0;
static uint64_t g_statsPayloadBytes = 0;
static uint32_t g_statsAckCount = 0;
static uint32_t g_statsNackCount = 0;
static uint32_t g_statsRetxCount = 0;
static uint32_t g_statsIdrCount = 0;
static uint32_t g_statsPliCount = 0;
static uint32_t g_abrNacksInSec = 0;
static uint32_t g_abrCleanStreakSec = 0;

// Metal zero-copy capture + VideoToolbox state
static std::mutex g_captureMutex;
static id<MTLDevice> g_mtlDevice = nil;
static id<MTLRenderPipelineState> g_mtlPSO = nil;
static CVPixelBufferPoolRef g_pixelBufferPool = nullptr;
static CVMetalTextureCacheRef g_metalTexCache = nullptr;
static VTCompressionSessionRef g_vtSession = nullptr;
static std::atomic<int> g_inFlightCaptures{0};
static std::atomic<uint64_t> g_lastCaptureUs{0};
static std::atomic<uint64_t> g_streamStartUs{0};
static std::atomic<uint32_t> g_captureSeq{0};

struct CastCaptureProbeResult {
    bool valid = false;
    int nonZero = 0;
    uint32_t avgLuma = 0;
    int topRowNZ = 0;
    int botRowNZ = 0;
    uint32_t srcW = 0;
    uint32_t srcH = 0;
};

struct CastEncodeFrameMeta {
    uint64_t submitUs = 0;
    CastCaptureProbeResult probe{};
};

static constexpr size_t kCastMetaRingSize = 16u;
static CastEncodeFrameMeta g_encodeMetaRing[kCastMetaRingSize];

static const char* kCastBlitMSL = R"(
#include <metal_stdlib>
using namespace metal;

struct CastVOut {
    float4 position [[position]];
    float2 uv;
};

struct CastUniforms {
    float gamma;
    uint hasUi;
    float scaleX;
    float scaleY;
};

vertex CastVOut cast_blit_vs(uint vid [[vertex_id]]) {
    float2 pos[3] = { float2(-1.0, -1.0), float2(3.0, -1.0), float2(-1.0, 3.0) };
    float2 uv[3]  = { float2(0.0, 1.0),  float2(2.0, 1.0),  float2(0.0, -1.0) };
    CastVOut o;
    o.position = float4(pos[vid], 0.0, 1.0);
    o.uv = uv[vid];
    return o;
}

fragment half4 cast_blit_fs(CastVOut in [[stage_in]],
                            texture2d<half> sceneTex [[texture(0)]],
                            texture2d<half> uiTex [[texture(1)]],
                            constant CastUniforms& u [[buffer(0)]]) {
    constexpr sampler s(address::clamp_to_edge, filter::linear);
    float2 centered = (in.uv - 0.5) / float2(u.scaleX, u.scaleY) + 0.5;
    if (centered.x < 0.0 || centered.x > 1.0 || centered.y < 0.0 || centered.y > 1.0) {
        return half4(0.0h, 0.0h, 0.0h, 1.0h);
    }
    float3 rgb = max(float3(sceneTex.sample(s, centered).rgb), float3(0.0));
    rgb = pow(rgb, float3(u.gamma));
    if (u.hasUi != 0u) {
        float4 ui = float4(uiTex.sample(s, centered));
        rgb = mix(rgb, ui.rgb, clamp(ui.a, 0.0, 1.0));
    }
    return half4(half3(clamp(rgb, 0.0, 1.0)), 1.0h);
}
)";

// Forward declarations
static void TeardownSessionOnQueue(bool sendStop, KronosCastState finalState, const std::string& errorMsg);
static void SendCastJsonOnQueue(const std::string& dstId, const std::string& ns, const std::string& jsonPayload);
static void ResetCastStreamWithFreshOfferOnQueue();
static void ApplyVideoToolboxBitrate(int32_t avgBitrateBps);
static bool InitAudioToolboxAacEncoder();
static void StartAudioDrainTimerOnQueue();
static void ReleaseAudioEncoderResources();

static void NotifyStateCallback(KronosCastState newState, const std::string& deviceName) {
    KronosCastStateCallback cb = g_stateCallback.load(std::memory_order_acquire);
    if (!cb) return;
    std::string nameCopy = deviceName;
    dispatch_async(dispatch_get_main_queue(), ^{
        cb(static_cast<int>(newState), nameCopy.c_str());
    });
}

static void SetCastState(KronosCastState newState, const std::string& errMsg = "") {
    std::string devName;
    {
        std::lock_guard<std::mutex> lock(g_statusMutex);
        g_state = newState;
        g_lastError = errMsg;
        devName = g_activeDeviceName;
        if (newState == KRONOS_CAST_STATE_IDLE) {
            g_activeDeviceId.clear();
            g_activeDeviceName.clear();
            g_activeDeviceIp.clear();
            g_activeDevicePort = 8009u;
        }
    }
    g_castStreaming.store(newState == KRONOS_CAST_STATE_STREAMING, std::memory_order_release);
    NotifyStateCallback(newState, devName);
}

// ============================================================================
// 4. Cast Streaming AES-128-CTR + RTP Packetization + RTCP Feedback
// ============================================================================
static inline void WriteBE16(uint8_t* p, uint16_t v) {
    p[0] = static_cast<uint8_t>((v >> 8) & 0xFFu);
    p[1] = static_cast<uint8_t>(v & 0xFFu);
}

static inline void WriteBE32(uint8_t* p, uint32_t v) {
    p[0] = static_cast<uint8_t>((v >> 24) & 0xFFu);
    p[1] = static_cast<uint8_t>((v >> 16) & 0xFFu);
    p[2] = static_cast<uint8_t>((v >> 8) & 0xFFu);
    p[3] = static_cast<uint8_t>(v & 0xFFu);
}

static inline uint16_t ReadBE16(const uint8_t* p) {
    return static_cast<uint16_t>((static_cast<uint16_t>(p[0]) << 8) | static_cast<uint16_t>(p[1]));
}

static inline uint32_t ReadBE32(const uint8_t* p) {
    return (static_cast<uint32_t>(p[0]) << 24) |
           (static_cast<uint32_t>(p[1]) << 16) |
           (static_cast<uint32_t>(p[2]) << 8)  |
           static_cast<uint32_t>(p[3]);
}

static bool EncryptCastFramePayload(uint32_t frameId,
                                    const uint8_t* plain,
                                    size_t len,
                                    std::vector<uint8_t>& outCipher) {
    if (!plain || len == 0) return false;
    // Google OpenScreen FrameCrypto::GetAesNonce (cast/streaming/impl/frame_crypto.cc):
    // 16-byte nonce = [0x00 * 8, BE32(frameId) at bytes 8..11, 0x00 * 4] XOR aesIvMask.
    uint8_t iv[16] = {};
    WriteBE32(iv + 8, frameId);
    for (size_t i = 0; i < 16u; ++i) {
        iv[i] ^= g_aesIvMask[i];
    }

    CCCryptorRef cryptor = nullptr;
    CCCryptorStatus st = CCCryptorCreateWithMode(
        kCCEncrypt,
        kCCModeCTR,
        kCCAlgorithmAES,
        ccNoPadding,
        iv,
        g_aesKey,
        16,
        nullptr,
        0,
        0,
        kCCModeOptionCTR_BE,
        &cryptor);
    if (st != kCCSuccess || !cryptor) {
        return false;
    }
    outCipher.resize(len);
    size_t moved = 0;
    st = CCCryptorUpdate(cryptor, plain, len, outCipher.data(), outCipher.size(), &moved);
    CCCryptorRelease(cryptor);
    return (st == kCCSuccess && moved == len);
}

static bool EncryptCastAudioPayload(uint32_t audioFrameId,
                                    const uint8_t* plain,
                                    size_t len,
                                    std::vector<uint8_t>& outCipher) {
    if (!plain || len == 0) return false;
    uint8_t iv[16] = {};
    WriteBE32(iv + 8, audioFrameId);
    for (size_t i = 0; i < 16u; ++i) {
        iv[i] ^= g_audioAesIvMask[i];
    }

    CCCryptorRef cryptor = nullptr;
    CCCryptorStatus st = CCCryptorCreateWithMode(
        kCCEncrypt,
        kCCModeCTR,
        kCCAlgorithmAES,
        ccNoPadding,
        iv,
        g_audioAesKey,
        16,
        nullptr,
        0,
        0,
        kCCModeOptionCTR_BE,
        &cryptor);
    if (st != kCCSuccess || !cryptor) {
        return false;
    }
    outCipher.resize(len);
    size_t moved = 0;
    st = CCCryptorUpdate(cryptor, plain, len, outCipher.data(), outCipher.size(), &moved);
    CCCryptorRelease(cryptor);
    return (st == kCCSuccess && moved == len);
}

static inline uint32_t CastCurrentInFlightFrames() {
    const uint32_t nextId = g_nextFrameIdAtomic.load(std::memory_order_acquire);
    if (!g_hasReceivedAckAtomic.load(std::memory_order_acquire)) {
        return nextId;
    }
    const uint32_t lastAck = g_lastAckedFrameIdAtomic.load(std::memory_order_acquire);
    return (nextId > lastAck + 1u) ? (nextId - lastAck - 1u) : 0u;
}

static void SendUdpRawLocked(const uint8_t* data, size_t len) {
    std::lock_guard<std::mutex> sendLock(g_udpSendMutex);
    if (g_udpFd < 0 || !data || len == 0u) return;
    (void)sendto(g_udpFd, data, len, 0,
                 reinterpret_cast<const struct sockaddr*>(&g_udpDestAddr),
                 sizeof(g_udpDestAddr));
}

static void DispatchPacketBatchPaced(std::vector<std::vector<uint8_t>> batch, uint64_t gen) {
    if (batch.empty()) return;
    auto sharedBatch = std::make_shared<std::vector<std::vector<uint8_t>>>(std::move(batch));
    dispatch_async(GetCastSendQueue(), ^{
        if (g_sessionGeneration.load(std::memory_order_acquire) != gen ||
            !g_castStreaming.load(std::memory_order_acquire)) {
            return;
        }
        const size_t count = sharedBatch->size();
        const bool pace = (count > 6u);
        for (size_t i = 0; i < count; ++i) {
            if (g_sessionGeneration.load(std::memory_order_acquire) != gen) return;
            const auto& pkt = (*sharedBatch)[i];
            SendUdpRawLocked(pkt.data(), pkt.size());
            // Gentle 2.4 GHz Wi-Fi burst pacing: 4-packet batches separated by ~350 us
            if (pace && ((i + 1u) % 4u == 0u) && (i + 1u < count)) {
                usleep(350);
            }
        }
    });
}

static void SendRtcpSenderReportWithWallTimeLocked(uint32_t ssrc,
                                                   const struct timeval& tv,
                                                   uint32_t rtpTimestamp,
                                                   uint32_t packetsSent,
                                                   uint32_t octetsSent) {
    if (g_udpFd < 0 || ssrc == 0u) return;
    uint8_t sr[28] = {};
    // NTP epoch starts 1900-01-01 (2208988800 seconds before Unix epoch 1970-01-01)
    const uint32_t ntpSec = static_cast<uint32_t>(tv.tv_sec) + 2208988800u;
    const uint32_t ntpFrac = static_cast<uint32_t>((static_cast<uint64_t>(tv.tv_usec) << 32) / 1000000ULL);

    sr[0] = 0x80u; // V=2, P=0, RC=0
    sr[1] = 200u;  // PT = SR (200)
    WriteBE16(sr + 2, 6u); // length in 32-bit words minus 1 = (28/4) - 1 = 6
    WriteBE32(sr + 4, ssrc);
    WriteBE32(sr + 8, ntpSec);
    WriteBE32(sr + 12, ntpFrac);
    WriteBE32(sr + 16, rtpTimestamp);
    WriteBE32(sr + 20, packetsSent);
    WriteBE32(sr + 24, octetsSent);
    SendUdpRawLocked(sr, sizeof(sr));
}

static void SendRtcpSenderReportLocked(uint32_t rtpTimestamp) {
    if (g_udpFd < 0) return;
    struct timeval tv{};
    gettimeofday(&tv, nullptr);
    SendRtcpSenderReportWithWallTimeLocked(g_videoSsrc, tv, rtpTimestamp, g_totalPacketsSent, g_totalOctetsSent);
    g_srSentCount++;
    g_lastSrSentMs = CastMonotonicMs();
}

static void SendSharedAvRtcpSenderReportsLocked() {
    if (g_udpFd < 0) return;
    struct timeval tv{};
    gettimeofday(&tv, nullptr);
    const uint64_t startUs = g_streamStartUs.load(std::memory_order_acquire);
    const uint64_t nowUs = CastMonotonicUs();
    const uint32_t liveVideoRtpTs = (startUs > 0ULL && nowUs >= startUs)
        ? static_cast<uint32_t>(((nowUs - startUs) * 90ULL) / 1000ULL)
        : g_lastRtpTimestamp;
    SendRtcpSenderReportWithWallTimeLocked(g_videoSsrc, tv, liveVideoRtpTs, g_totalPacketsSent, g_totalOctetsSent);
    g_srSentCount++;
    if (g_castAudioStreaming.load(std::memory_order_acquire) && g_audioSsrc != 0u) {
        const uint32_t liveAudioRtpTs = (startUs > 0ULL && nowUs >= startUs)
            ? static_cast<uint32_t>(((nowUs - startUs) * 48ULL) / 1000ULL)
            : g_audioLastRtpTimestamp;
        SendRtcpSenderReportWithWallTimeLocked(g_audioSsrc, tv, liveAudioRtpTs, g_audioTotalPacketsSent, g_audioTotalOctetsSent);
    }
    g_lastSrSentMs = CastMonotonicMs();
}

static void MaybeLogStatsLocked(uint64_t nowMs) {
    if (g_statsWindowStartMs == 0) {
        g_statsWindowStartMs = nowMs;
        return;
    }
    const uint64_t dtMs = nowMs - g_statsWindowStartMs;
    if (dtMs < 5000ULL) return;

    const double secs = static_cast<double>(dtMs) / 1000.0;
    const double fps = static_cast<double>(g_statsFramesEncoded) / secs;
    const double encMs = (g_statsFramesEncoded > 0) ? (g_statsEncodeMsSum / static_cast<double>(g_statsFramesEncoded)) : 0.0;
    const int kbps = static_cast<int>((static_cast<double>(g_statsPayloadBytes) * 8.0) / (secs * 1000.0));
    const int targetKbps = g_targetBitrateBps.load(std::memory_order_relaxed) / 1000;
    const int inFlight = static_cast<int>(
        g_hasReceivedAck
            ? ((g_nextFrameId > g_lastAckedFrameId + 1u) ? (g_nextFrameId - g_lastAckedFrameId - 1u) : 0u)
            : g_nextFrameId);
    const uint32_t droppedCap = g_statsDroppedCapAtomic.exchange(0u, std::memory_order_acq_rel);

    CastLog("STATS fps=%.1f encMs=%.2f kbps=%d targetKbps=%d inFlight=%d/%d acks=%u nacks=%u retx=%u idr=%u droppedCap=%u lastFrame=%u lastAck=%u",
            fps, encMs, kbps, targetKbps, inFlight, static_cast<int>(kMaxUnackedFrames),
            g_statsAckCount, g_statsNackCount, g_statsRetxCount, g_statsIdrCount, droppedCap,
            g_lastSentFrameId, g_lastAckedFrameId);

    if (g_audioAccepted || g_audioStatsFramesEncoded > 0u) {
        const double audioFps = static_cast<double>(g_audioStatsFramesEncoded) / secs;
        const int audioKbps = static_cast<int>((static_cast<double>(g_audioStatsPayloadBytes) * 8.0) / (secs * 1000.0));
        const int audioInFlight = static_cast<int>(
            g_audioHasReceivedAck
                ? ((g_audioNextFrameId > g_audioLastAckedFrameId + 1u) ? (g_audioNextFrameId - g_audioLastAckedFrameId - 1u) : 0u)
                : g_audioNextFrameId);
        CastLog("ASTATS fps=%.1f kbps=%d inFlight=%d/%d acks=%u nacks=%u retx=%u lastFrame=%u lastAck=%u mutedLocal=%d",
                audioFps, audioKbps, audioInFlight, static_cast<int>(kMaxUnackedAudioFrames),
                g_audioStatsAckCount, g_audioStatsNackCount, g_audioStatsRetxCount,
                g_audioLastSentFrameId, g_audioLastAckedFrameId,
                g_castAudioStreaming.load(std::memory_order_relaxed) ? 1 : 0);
    }

    g_statsWindowStartMs = nowMs;
    g_statsFramesEncoded = 0;
    g_statsEncodeMsSum = 0.0;
    g_statsPayloadBytes = 0;
    g_statsAckCount = 0;
    g_statsNackCount = 0;
    g_statsRetxCount = 0;
    g_statsIdrCount = 0;
    g_statsPliCount = 0;
    g_audioStatsFramesEncoded = 0;
    g_audioStatsPayloadBytes = 0;
    g_audioStatsAckCount = 0;
    g_audioStatsNackCount = 0;
    g_audioStatsRetxCount = 0;
}

static void PacketizeAndSendEncodedFrame(const std::vector<uint8_t>& annexB,
                                         bool isKeyframe,
                                         uint32_t rtpTimestamp,
                                         double encodeMs,
                                         const CastCaptureProbeResult& probe) {
    if (annexB.empty() || !g_castStreaming.load(std::memory_order_acquire)) return;

    std::vector<std::vector<uint8_t>> txBatch;
    const uint64_t gen = g_sessionGeneration.load(std::memory_order_acquire);

    {
        std::lock_guard<std::mutex> lock(g_rtpMutex);
        if (g_udpFd < 0) return;

        // Zero sequence gaps: assign frameId ONLY when encoded frame is encrypted & stored in the 128-frame ring.
        const uint32_t frameId = g_nextFrameId;
        const uint32_t refFrameId = isKeyframe ? frameId : (frameId > 0 ? frameId - 1u : 0u);

        std::vector<uint8_t> encrypted;
        if (!EncryptCastFramePayload(frameId, annexB.data(), annexB.size(), encrypted)) {
            return;
        }

        const size_t totalBytes = encrypted.size();
        const size_t numPackets = (totalBytes + kCastMaxPayloadBytes - 1u) / kCastMaxPayloadBytes;
        if (numPackets == 0 || numPackets > 65534u) return;
        const uint16_t maxPacketId = static_cast<uint16_t>(numPackets - 1u);

        const uint32_t prevInFlight = g_hasReceivedAck
            ? ((g_nextFrameId > g_lastAckedFrameId + 1u) ? (g_nextFrameId - g_lastAckedFrameId - 1u) : 0u)
            : g_nextFrameId;
        if (prevInFlight == 0u) {
            g_lastAckAdvanceMs = CastMonotonicMs();
        }
        g_nextFrameId = frameId + 1u;
        g_nextFrameIdAtomic.store(g_nextFrameId, std::memory_order_release);

        CastStoredFrame& slot = g_frameRing[frameId % kCastRingCapacity];
        slot.valid = true;
        slot.frameId = frameId;
        slot.rtpTimestamp = rtpTimestamp;
        slot.isKeyframe = isKeyframe;
        slot.packets.clear();
        slot.packets.reserve(numPackets);
        slot.lastRetxMs.assign(numPackets, 0ULL);

        size_t offset = 0;
        for (uint16_t packetId = 0; packetId <= maxPacketId; ++packetId) {
            const size_t chunkLen = std::min(kCastMaxPayloadBytes, totalBytes - offset);
            const bool isLast = (packetId == maxPacketId);
            // Attach 4-byte OpenScreen kPlayoutDelay extension on packetId == 0 of keyframes
            const bool attachPlayoutExt = (isKeyframe && packetId == 0u);
            const uint8_t extCount = attachPlayoutExt ? 1u : 0u;
            const size_t castHdrLen = 7u + (attachPlayoutExt ? 4u : 0u);

            std::vector<uint8_t> pkt(12u + castHdrLen + chunkLen);
            // 12-byte RTP header
            pkt[0] = 0x80u; // V=2
            pkt[1] = static_cast<uint8_t>((isLast ? 0x80u : 0x00u) | (kCastRtpPayloadType & 0x7Fu));
            WriteBE16(pkt.data() + 2, g_nextRtpSeq++);
            WriteBE32(pkt.data() + 4, rtpTimestamp);
            WriteBE32(pkt.data() + 8, g_videoSsrc);

            // 7-byte Cast header (keyframe bit 0x80 | hasRefFrameId bit 0x40 | extCount)
            pkt[12] = static_cast<uint8_t>((isKeyframe ? 0x80u : 0x00u) | 0x40u | (extCount & 0x3Fu));
            pkt[13] = static_cast<uint8_t>(frameId & 0xFFu);
            WriteBE16(pkt.data() + 14, packetId);
            WriteBE16(pkt.data() + 16, maxPacketId);
            pkt[18] = static_cast<uint8_t>(refFrameId & 0xFFu);

            if (attachPlayoutExt) {
                // kPlayoutDelay extension: type=1 (top 6 bits) | len=2 (low 10 bits) -> 0x04, 0x02, BE16(delayMs)
                pkt[19] = 0x04u;
                pkt[20] = 0x02u;
                pkt[21] = static_cast<uint8_t>((kCastTargetDelayMs >> 8) & 0xFFu);
                pkt[22] = static_cast<uint8_t>(kCastTargetDelayMs & 0xFFu);
            }

            std::memcpy(pkt.data() + 12u + castHdrLen, encrypted.data() + offset, chunkLen);
            slot.packets.push_back(std::move(pkt));
            offset += chunkLen;

            g_totalPacketsSent++;
            g_totalOctetsSent += static_cast<uint32_t>(castHdrLen + chunkLen);
        }

        txBatch = slot.packets;
        g_lastSentFrameId = frameId;
        g_sentFrameCountAtomic.store(frameId + 1u, std::memory_order_relaxed);
        g_lastRtpTimestamp = rtpTimestamp;
        g_statsFramesEncoded++;
        if (isKeyframe) g_statsIdrCount++;
        g_statsEncodeMsSum += encodeMs;
        g_statsPayloadBytes += totalBytes;

        // Emit RTCP Sender Report immediately on frame 0 so Chromecast playout clock synchronizes at once
        if (frameId == 0u) {
            SendRtcpSenderReportLocked(rtpTimestamp);
            if (!g_cryptoCheckLogged) {
                g_cryptoCheckLogged = true;
                CastLog("CryptoCheck mode=CTR_BE nonceFrameOffset=8..11 srSent=%u", g_srSentCount);
            }
        }

        if (frameId == 0u || frameId == 60u) {
            const uint8_t b0 = annexB.size() > 0u ? annexB[0] : 0u;
            const uint8_t b1 = annexB.size() > 1u ? annexB[1] : 0u;
            const uint8_t b2 = annexB.size() > 2u ? annexB[2] : 0u;
            const uint8_t b3 = annexB.size() > 3u ? annexB[3] : 0u;
            const uint8_t b4 = annexB.size() > 4u ? annexB[4] : 0u;
            CastLog("CaptureProbe frame=%u nonZero=%d/16 avgLuma=%u firstBytes=%02X%02X%02X%02X%02X topRowNZ=%d/4 botRowNZ=%d/4 src=%ux%u",
                    frameId,
                    probe.valid ? probe.nonZero : -1,
                    probe.valid ? probe.avgLuma : 0u,
                    b0, b1, b2, b3, b4,
                    probe.valid ? probe.topRowNZ : -1,
                    probe.valid ? probe.botRowNZ : -1,
                    probe.srcW,
                    probe.srcH);
        }

        const uint64_t nowMs = CastMonotonicMs();
        if (isKeyframe && !g_firstIdrLogged) {
            g_firstIdrLogged = true;
            CastLog("First IDR keyframe sent: frameId=%u bytes=%zu packets=%zu ts=%u",
                    frameId, totalBytes, numPackets, rtpTimestamp);
        }

        MaybeLogStatsLocked(nowMs);
    }

    DispatchPacketBatchPaced(std::move(txBatch), gen);
}

static void PacketizeAndSendAudioFrame(const uint8_t* adtsData, size_t adtsLen, uint32_t audioRtpTs) {
    if (!adtsData || adtsLen == 0u || !g_castAudioStreaming.load(std::memory_order_acquire)) return;

    std::vector<uint8_t> pktToSend;
    {
        std::lock_guard<std::mutex> lock(g_rtpMutex);
        if (g_udpFd < 0 || !g_audioAccepted || g_audioSsrc == 0u) return;

        // Hard audio unacked cap (40 << 127): prevents 8-bit frameId wrap & AES desync with ZERO frameId gaps!
        const uint32_t audioInFlight = g_audioHasReceivedAck
            ? ((g_audioNextFrameId > g_audioLastAckedFrameId + 1u) ? (g_audioNextFrameId - g_audioLastAckedFrameId - 1u) : 0u)
            : g_audioNextFrameId;
        if (audioInFlight >= kMaxUnackedAudioFrames) {
            return;
        }

        const uint32_t audioFrameId = g_audioNextFrameId;
        std::vector<uint8_t> encrypted;
        if (!EncryptCastAudioPayload(audioFrameId, adtsData, adtsLen, encrypted)) {
            return;
        }
        if (encrypted.size() > kCastMaxPayloadBytes) {
            return;
        }

        if (audioInFlight == 0u) {
            g_audioLastAckAdvanceMs = CastMonotonicMs();
        }
        g_audioNextFrameId = audioFrameId + 1u;

        // Attach 4-byte OpenScreen kPlayoutDelay extension on frame 0 and every 50th audio frame (~1.07s)
        const bool attachPlayoutExt = (audioFrameId == 0u || (audioFrameId % 50u) == 0u);
        const uint8_t extCount = attachPlayoutExt ? 1u : 0u;
        const size_t castHdrLen = 7u + (attachPlayoutExt ? 4u : 0u);

        pktToSend.resize(12u + castHdrLen + encrypted.size());
        // 12-byte RTP header: V=2, M=1, PT=127
        pktToSend[0] = 0x80u;
        pktToSend[1] = static_cast<uint8_t>(0x80u | (kCastAudioRtpPayloadType & 0x7Fu));
        WriteBE16(pktToSend.data() + 2, g_audioNextRtpSeq++);
        WriteBE32(pktToSend.data() + 4, audioRtpTs);
        WriteBE32(pktToSend.data() + 8, g_audioSsrc);

        // 7-byte Cast audio header: is_key_frame=1 (0x80) | has_ref_frame_id=1 (0x40) | extCount
        pktToSend[12] = static_cast<uint8_t>(0xC0u | (extCount & 0x3Fu));
        pktToSend[13] = static_cast<uint8_t>(audioFrameId & 0xFFu);
        WriteBE16(pktToSend.data() + 14, 0u); // packetId = 0
        WriteBE16(pktToSend.data() + 16, 0u); // maxPacketId = 0
        pktToSend[18] = static_cast<uint8_t>(audioFrameId & 0xFFu); // self-referencing AAC frame

        if (attachPlayoutExt) {
            pktToSend[19] = 0x04u;
            pktToSend[20] = 0x02u;
            pktToSend[21] = static_cast<uint8_t>((kCastTargetDelayMs >> 8) & 0xFFu);
            pktToSend[22] = static_cast<uint8_t>(kCastTargetDelayMs & 0xFFu);
        }

        std::memcpy(pktToSend.data() + 12u + castHdrLen, encrypted.data(), encrypted.size());

        CastStoredFrame& slot = g_audioFrameRing[audioFrameId % kCastRingCapacity];
        slot.valid = true;
        slot.frameId = audioFrameId;
        slot.rtpTimestamp = audioRtpTs;
        slot.isKeyframe = true;
        slot.packets.clear();
        slot.packets.push_back(pktToSend);
        slot.lastRetxMs.assign(1u, 0ULL);

        g_audioLastSentFrameId = audioFrameId;
        g_audioLastRtpTimestamp = audioRtpTs;
        g_audioTotalPacketsSent++;
        g_audioTotalOctetsSent += static_cast<uint32_t>(castHdrLen + encrypted.size());
        g_audioStatsFramesEncoded++;
        g_audioStatsPayloadBytes += encrypted.size();

        if (audioFrameId == 0u) {
            struct timeval tv{};
            gettimeofday(&tv, nullptr);
            SendRtcpSenderReportWithWallTimeLocked(g_audioSsrc, tv, audioRtpTs, g_audioTotalPacketsSent, g_audioTotalOctetsSent);
            if (!g_firstAudioLogged) {
                g_firstAudioLogged = true;
                CastLog("First AAC audio frame sent: frameId=0 bytes=%u adts=%02X%02X%02X",
                        static_cast<unsigned>(adtsLen),
                        adtsLen > 0u ? adtsData[0] : 0u,
                        adtsLen > 1u ? adtsData[1] : 0u,
                        adtsLen > 2u ? adtsData[2] : 0u);
            }
        }
    }

    if (!pktToSend.empty()) {
        SendUdpRawLocked(pktToSend.data(), pktToSend.size());
    }
}

static uint32_t ExpandCastLow8RelativeToAck(uint8_t low8, uint32_t baseAckId) {
    const uint8_t delta = static_cast<uint8_t>(low8 - static_cast<uint8_t>(baseAckId & 0xFFu));
    if (delta <= 127u) {
        return baseAckId + static_cast<uint32_t>(delta);
    }
    const uint32_t back = 256u - static_cast<uint32_t>(delta);
    return (baseAckId >= back) ? (baseAckId - back) : 0u;
}

static void HandleIncomingRtcpPacket(const uint8_t* buf, size_t len) {
    const uint64_t nowMs = CastMonotonicMs();
    const uint64_t gen = g_sessionGeneration.load(std::memory_order_acquire);
    std::vector<std::vector<uint8_t>> retxBatch;
    std::vector<std::vector<uint8_t>> audioRetxBatch;

    size_t pos = 0;
    while (pos + 4u <= len) {
        const uint8_t vFlags = buf[pos];
        if ((vFlags >> 6) != 2u) break;
        const uint8_t fmt = vFlags & 0x1Fu;
        const uint8_t pt = buf[pos + 1];
        const size_t pktLen = (static_cast<size_t>(ReadBE16(buf + pos + 2)) + 1u) * 4u;
        if (pktLen < 4u || pos + pktLen > len) break;

        if (pt == 206u && pktLen >= 12u) { // PSFB
            const uint32_t senderSsrc = ReadBE32(buf + pos + 4u);
            const uint32_t mediaSsrc  = ReadBE32(buf + pos + 8u);
            const bool isAudioFeedback =
                (g_audioSsrc != 0u && mediaSsrc == g_audioSsrc) ||
                (mediaSsrc == 0u && g_audioReceiverFeedbackSsrc != 0u && senderSsrc == g_audioReceiverFeedbackSsrc);

            if (fmt == 1u) {
                if (!isAudioFeedback) {
                    // Standard RTCP PLI (Picture Loss Indication) -> immediately force video IDR
                    g_forceNextKeyframe.store(true, std::memory_order_release);
                    std::lock_guard<std::mutex> lock(g_rtpMutex);
                    g_statsPliCount++;
                    CastLog("RTCP PLI received — forcing next IDR keyframe");
                }
            } else if (fmt == 15u && pktLen >= 16u) {
                // Cast Application Feedback (PSFB FMT=15, magic "CAST") strictly demuxed by mediaSsrc
                const uint8_t* fci = buf + pos + 12u;
                const size_t fciLen = pktLen - 12u;
                if (fciLen >= 8u &&
                    fci[0] == 'C' && fci[1] == 'A' && fci[2] == 'S' && fci[3] == 'T') {
                    const uint8_t ackLow = fci[4];
                    const uint8_t lossCount = fci[5];
                    std::lock_guard<std::mutex> lock(g_rtpMutex);

                    if (isAudioFeedback) {
                        // ---- Independent Audio RTCP CAST ACK/NACK path ----
                        g_audioLastAckMs = nowMs;
                        g_audioStatsAckCount++;

                        if (!g_audioHasReceivedAck) {
                            if (g_audioNextFrameId > 0u && ackLow <= 127u && ackLow <= g_audioLastSentFrameId) {
                                g_audioLastAckedFrameId = static_cast<uint32_t>(ackLow);
                                g_audioHasReceivedAck = true;
                                g_audioLastAckAdvanceMs = nowMs;
                            }
                        } else {
                            const uint8_t fwdDelta = static_cast<uint8_t>(ackLow - static_cast<uint8_t>(g_audioLastAckedFrameId & 0xFFu));
                            if (fwdDelta > 0u && fwdDelta <= 127u) {
                                const uint32_t candidate = g_audioLastAckedFrameId + static_cast<uint32_t>(fwdDelta);
                                if (candidate <= g_audioLastSentFrameId) {
                                    g_audioLastAckedFrameId = candidate;
                                    g_audioLastAckAdvanceMs = nowMs;
                                }
                            }
                        }

                        const uint32_t baseAckRef = g_audioHasReceivedAck ? g_audioLastAckedFrameId : 0u;
                        size_t lpos = 8u;
                        for (uint8_t i = 0; i < lossCount && (lpos + 4u) <= fciLen; ++i, lpos += 4u) {
                            const uint8_t missLow = fci[lpos];
                            const uint16_t basePktId = ReadBE16(fci + lpos + 1u);
                            const uint32_t missFrameId = ExpandCastLow8RelativeToAck(missLow, baseAckRef);

                            g_audioStatsNackCount++;
                            CastStoredFrame& slot = g_audioFrameRing[missFrameId % kCastRingCapacity];
                            if (!slot.valid || slot.frameId != missFrameId || slot.packets.empty()) continue;

                            if (basePktId == 0xFFFFu || basePktId == 0u) {
                                if (slot.lastRetxMs.empty() || (nowMs - slot.lastRetxMs[0]) >= kCastRetxCooldownMs) {
                                    if (!slot.lastRetxMs.empty()) slot.lastRetxMs[0] = nowMs;
                                    audioRetxBatch.push_back(slot.packets[0]);
                                    g_audioStatsRetxCount++;
                                }
                            }
                        }
                    } else {
                        // ---- Verified Step 1 Video RTCP CAST ACK/NACK/PLI path ----
                        g_lastAckMs = nowMs;
                        g_statsAckCount++;

                        // Monotonic 8-bit -> 32-bit checkpoint_frame_id expansion (relative to lastAckedFrameId)
                        if (!g_hasReceivedAck) {
                            if (g_nextFrameId > 0u && ackLow <= 127u && ackLow <= g_lastSentFrameId) {
                                g_lastAckedFrameId = static_cast<uint32_t>(ackLow);
                                g_hasReceivedAck = true;
                                g_lastAckedFrameIdAtomic.store(g_lastAckedFrameId, std::memory_order_release);
                                g_hasReceivedAckAtomic.store(true, std::memory_order_release);
                                g_lastAckAdvanceMs = nowMs;
                                g_stallLoggedForAck = false;
                            }
                        } else {
                            const uint8_t fwdDelta = static_cast<uint8_t>(ackLow - static_cast<uint8_t>(g_lastAckedFrameId & 0xFFu));
                            if (fwdDelta > 0u && fwdDelta <= 127u) {
                                const uint32_t candidate = g_lastAckedFrameId + static_cast<uint32_t>(fwdDelta);
                                if (candidate <= g_lastSentFrameId) {
                                    g_lastAckedFrameId = candidate;
                                    g_lastAckedFrameIdAtomic.store(g_lastAckedFrameId, std::memory_order_release);
                                    g_lastAckAdvanceMs = nowMs;
                                    g_stallLoggedForAck = false;
                                }
                            }
                        }

                        // Process 4-byte NACK loss records starting at fci + 8
                        const uint32_t baseAckRef = g_hasReceivedAck ? g_lastAckedFrameId : 0u;
                        size_t lpos = 8u;
                        for (uint8_t i = 0; i < lossCount && (lpos + 4u) <= fciLen; ++i, lpos += 4u) {
                            const uint8_t missLow = fci[lpos];
                            const uint16_t basePktId = ReadBE16(fci + lpos + 1u);
                            const uint8_t mask = fci[lpos + 3u];
                            const uint32_t missFrameId = ExpandCastLow8RelativeToAck(missLow, baseAckRef);

                            g_statsNackCount++;
                            g_abrNacksInSec++;

                            CastStoredFrame& slot = g_frameRing[missFrameId % kCastRingCapacity];
                            if (!slot.valid || slot.frameId != missFrameId) continue;

                            if (basePktId == 0xFFFFu) {
                                // Whole frame lost — retransmit all packets past 40 ms rate-limit
                                for (size_t pid = 0; pid < slot.packets.size(); ++pid) {
                                    if (pid < slot.lastRetxMs.size() &&
                                        (nowMs - slot.lastRetxMs[pid]) < kCastRetxCooldownMs) {
                                        continue;
                                    }
                                    if (pid < slot.lastRetxMs.size()) slot.lastRetxMs[pid] = nowMs;
                                    retxBatch.push_back(slot.packets[pid]);
                                    g_statsRetxCount++;
                                }
                            } else {
                                if (basePktId < slot.packets.size()) {
                                    if (basePktId >= slot.lastRetxMs.size() ||
                                        (nowMs - slot.lastRetxMs[basePktId]) >= kCastRetxCooldownMs) {
                                        if (basePktId < slot.lastRetxMs.size()) slot.lastRetxMs[basePktId] = nowMs;
                                        retxBatch.push_back(slot.packets[basePktId]);
                                        g_statsRetxCount++;
                                    }
                                }
                                for (uint16_t bit = 0; bit < 8u; ++bit) {
                                    if ((mask & (1u << bit)) != 0u) {
                                        const uint16_t pid = static_cast<uint16_t>(basePktId + 1u + bit);
                                        if (pid < slot.packets.size()) {
                                            if (pid >= slot.lastRetxMs.size() ||
                                                (nowMs - slot.lastRetxMs[pid]) >= kCastRetxCooldownMs) {
                                                if (pid < slot.lastRetxMs.size()) slot.lastRetxMs[pid] = nowMs;
                                                retxBatch.push_back(slot.packets[pid]);
                                                g_statsRetxCount++;
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // Scan optional trailing CST2 / Cast receiver PLI extensions (video only)
                        size_t extPos = lpos;
                        while (extPos + 4u <= fciLen) {
                            if (fci[extPos] == 'P' && fci[extPos + 1u] == 'L' && fci[extPos + 2u] == 'I') {
                                g_forceNextKeyframe.store(true, std::memory_order_release);
                                g_statsPliCount++;
                                CastLog("RTCP CAST/CST2 PLI received — forcing next IDR keyframe");
                                break;
                            }
                            if (fci[extPos] == 'C' && fci[extPos + 1u] == 'S' &&
                                fci[extPos + 2u] == 'T' && fci[extPos + 3u] == '2' &&
                                extPos + 6u <= fciLen) {
                                const size_t numAcks = static_cast<size_t>(fci[extPos + 5u]);
                                const size_t rawBlock = 6u + numAcks;
                                const size_t alignedBlock = (rawBlock + 3u) & ~static_cast<size_t>(3u);
                                extPos += alignedBlock;
                                continue;
                            }
                            extPos += 4u;
                        }
                    }
                }
            }
        }
        pos += pktLen;
    }

    for (const auto& apkt : audioRetxBatch) {
        SendUdpRawLocked(apkt.data(), apkt.size());
    }
    if (!retxBatch.empty()) {
        DispatchPacketBatchPaced(std::move(retxBatch), gen);
    }
}

static void DrainUdpSocketOnQueue(int fd) {
    if (fd < 0) return;
    uint8_t rxBuf[2048];
    struct sockaddr_in srcAddr{};
    socklen_t srcLen = sizeof(srcAddr);
    while (true) {
        srcLen = sizeof(srcAddr);
        ssize_t n = recvfrom(fd, rxBuf, sizeof(rxBuf), 0,
                             reinterpret_cast<struct sockaddr*>(&srcAddr), &srcLen);
        if (n <= 0) break;
        HandleIncomingRtcpPacket(rxBuf, static_cast<size_t>(n));
    }
}

static void RunCastTransportMaintenanceOnQueue() {
    if (!g_castStreaming.load(std::memory_order_acquire)) return;

    int fdCopy = -1;
    {
        std::lock_guard<std::mutex> lock(g_rtpMutex);
        fdCopy = g_udpFd;
    }
    if (fdCopy < 0) return;

    // Safety-belt non-blocking drain in addition to event-driven DISPATCH_SOURCE_TYPE_READ
    DrainUdpSocketOnQueue(fdCopy);

    const uint64_t nowMs = CastMonotonicMs();
    const uint64_t gen = g_sessionGeneration.load(std::memory_order_acquire);
    std::vector<std::vector<uint8_t>> proactiveBatch;
    std::vector<uint8_t> proactiveAudioPkt;
    bool triggerOfferReset = false;
    uint32_t resetLastAck = 0;
    uint32_t resetLastSent = 0;
    int32_t newAbrBitrateBps = 0;

    {
        std::lock_guard<std::mutex> lock(g_rtpMutex);
        if (g_udpFd < 0) return;

        // 1. Periodic shared-NTP RTCP Sender Reports every 500 ms for both video (90kHz) & audio (48kHz) lip-sync
        if (g_lastSrSentMs == 0ULL || (nowMs - g_lastSrSentMs) >= 500ULL) {
            SendSharedAvRtcpSenderReportsLocked();
        }

        // 2. Proactive video stall kickstart on 2.4 GHz packet loss + >4.0s recovery
        const uint32_t curInFlight = g_hasReceivedAck
            ? ((g_nextFrameId > g_lastAckedFrameId + 1u) ? (g_nextFrameId - g_lastAckedFrameId - 1u) : 0u)
            : g_nextFrameId;

        if (curInFlight == 0u) {
            g_lastAckAdvanceMs = nowMs;
            g_stallLoggedForAck = false;
        } else if (g_nextFrameId > 0u && g_lastAckAdvanceMs > 0ULL) {
            const uint64_t stallMs = (nowMs >= g_lastAckAdvanceMs) ? (nowMs - g_lastAckAdvanceMs) : 0ULL;
            if (stallMs >= 4000ULL) {
                triggerOfferReset = true;
                resetLastAck = g_lastAckedFrameId;
                resetLastSent = g_lastSentFrameId;
            } else if (stallMs >= 200ULL &&
                       (g_lastProactiveRetxMs == 0ULL || (nowMs - g_lastProactiveRetxMs) >= 250ULL)) {
                const uint32_t nextNeededFrame = g_hasReceivedAck ? (g_lastAckedFrameId + 1u) : 0u;
                CastStoredFrame& slot = g_frameRing[nextNeededFrame % kCastRingCapacity];
                if (slot.valid && slot.frameId == nextNeededFrame && !slot.packets.empty()) {
                    proactiveBatch = slot.packets;
                    for (size_t i = 0; i < slot.lastRetxMs.size(); ++i) {
                        slot.lastRetxMs[i] = nowMs;
                    }
                    g_statsRetxCount += static_cast<uint32_t>(slot.packets.size());
                    g_lastProactiveRetxMs = nowMs;
                    g_abrBackpressureInSec.store(true, std::memory_order_relaxed);
                    SendSharedAvRtcpSenderReportsLocked();
                    if (!g_stallLoggedForAck) {
                        g_stallLoggedForAck = true;
                        CastLog("Proactive kickstart: retransmitting frame=%u (%zu pkts, lastAck=%u sent=%u stallMs=%llu)",
                                nextNeededFrame, slot.packets.size(), g_lastAckedFrameId, g_lastSentFrameId,
                                static_cast<unsigned long long>(stallMs));
                    }
                }
            }
        }

        // 2b. Proactive audio stall kickstart on 200 ms stall (retransmit audioLastAck + 1 from 128-frame audio ring)
        if (g_castAudioStreaming.load(std::memory_order_acquire) && g_audioNextFrameId > 0u) {
            const uint32_t audioInFlight = g_audioHasReceivedAck
                ? ((g_audioNextFrameId > g_audioLastAckedFrameId + 1u) ? (g_audioNextFrameId - g_audioLastAckedFrameId - 1u) : 0u)
                : g_audioNextFrameId;
            if (audioInFlight == 0u) {
                g_audioLastAckAdvanceMs = nowMs;
            } else if (g_audioLastAckAdvanceMs > 0ULL && (nowMs - g_audioLastAckAdvanceMs) >= 200ULL &&
                       (g_audioLastProactiveRetxMs == 0ULL || (nowMs - g_audioLastProactiveRetxMs) >= 250ULL)) {
                const uint32_t nextAudioFrame = g_audioHasReceivedAck ? (g_audioLastAckedFrameId + 1u) : 0u;
                CastStoredFrame& aslot = g_audioFrameRing[nextAudioFrame % kCastRingCapacity];
                if (aslot.valid && aslot.frameId == nextAudioFrame && !aslot.packets.empty()) {
                    proactiveAudioPkt = aslot.packets[0];
                    if (!aslot.lastRetxMs.empty()) aslot.lastRetxMs[0] = nowMs;
                    g_audioStatsRetxCount++;
                    g_audioLastProactiveRetxMs = nowMs;
                }
            }
        }

        // 3. 2.4 GHz Adaptive Bitrate (ABR) loop evaluated every 1.0s
        if (g_lastAbrTickMs == 0ULL) {
            g_lastAbrTickMs = nowMs;
        } else if ((nowMs - g_lastAbrTickMs) >= 1000ULL) {
            g_lastAbrTickMs = nowMs;
            const bool hadBackpressure = g_abrBackpressureInSec.exchange(false, std::memory_order_acq_rel);
            const int32_t curBps = g_targetBitrateBps.load(std::memory_order_relaxed);
            int32_t nextBps = curBps;

            if (g_abrNacksInSec > 0u || hadBackpressure || curInFlight >= 16u) {
                g_abrCleanStreakSec = 0u;
                nextBps = std::max(kCastMinBitrateBps, static_cast<int32_t>((static_cast<int64_t>(curBps) * 3LL) / 4LL));
            } else if (curInFlight <= 6u) {
                g_abrCleanStreakSec++;
                if (g_abrCleanStreakSec >= 3u) {
                    nextBps = std::min(kCastMaxBitrateBps, curBps + 400000);
                    g_abrCleanStreakSec = 0u;
                }
            } else {
                g_abrCleanStreakSec = 0u;
            }
            g_abrNacksInSec = 0u;

            if (nextBps != curBps) {
                g_targetBitrateBps.store(nextBps, std::memory_order_release);
                newAbrBitrateBps = nextBps;
            }
        }

        MaybeLogStatsLocked(nowMs);
    }

    if (newAbrBitrateBps > 0) {
        ApplyVideoToolboxBitrate(newAbrBitrateBps);
    }
    if (!proactiveAudioPkt.empty()) {
        SendUdpRawLocked(proactiveAudioPkt.data(), proactiveAudioPkt.size());
    }
    if (!proactiveBatch.empty()) {
        DispatchPacketBatchPaced(std::move(proactiveBatch), gen);
    }
    if (triggerOfferReset) {
        CastLog("Stall >4.0s (lastAck=%u sent=%u) — resetting Cast mirroring OFFER/transport",
                resetLastAck, resetLastSent);
        ResetCastStreamWithFreshOfferOnQueue();
    }
}

// ============================================================================
// 4b. Hardware AudioToolbox AAC-LC (ADTS) Encoder & SPSC Ring Consumer
// ============================================================================
struct CastAudioConverterInputCtx {
    const float* interleavedStereo;
    uint32_t numFrames;
    bool provided;
};

static OSStatus CastAudioConverterInputProc(AudioConverterRef inAudioConverter,
                                            UInt32* ioNumberDataPackets,
                                            AudioBufferList* ioData,
                                            AudioStreamPacketDescription** outDataPacketDescription,
                                            void* inUserData) {
    (void)inAudioConverter;
    (void)outDataPacketDescription;
    auto* ctx = static_cast<CastAudioConverterInputCtx*>(inUserData);
    if (!ctx || ctx->provided || !ctx->interleavedStereo || ctx->numFrames == 0u) {
        *ioNumberDataPackets = 0u;
        return noErr;
    }
    const UInt32 framesToGive = std::min<UInt32>(*ioNumberDataPackets, ctx->numFrames);
    ioData->mNumberBuffers = 1u;
    ioData->mBuffers[0].mNumberChannels = kCastAudioChannels;
    ioData->mBuffers[0].mData = const_cast<float*>(ctx->interleavedStereo);
    ioData->mBuffers[0].mDataByteSize = framesToGive * kCastAudioChannels * sizeof(float);
    *ioNumberDataPackets = framesToGive;
    ctx->provided = true;
    return noErr;
}

static bool InitAudioToolboxAacEncoder() {
    std::lock_guard<std::mutex> lock(g_audioCodecMutex);
    if (g_audioConverter) {
        AudioConverterDispose(g_audioConverter);
        g_audioConverter = nullptr;
    }

    AudioStreamBasicDescription inDesc{};
    inDesc.mSampleRate       = static_cast<Float64>(kCastAudioSampleRate);
    inDesc.mFormatID         = kAudioFormatLinearPCM;
    inDesc.mFormatFlags      = kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked;
    inDesc.mBytesPerPacket   = kCastAudioChannels * sizeof(float);
    inDesc.mFramesPerPacket  = 1u;
    inDesc.mBytesPerFrame    = kCastAudioChannels * sizeof(float);
    inDesc.mChannelsPerFrame = kCastAudioChannels;
    inDesc.mBitsPerChannel   = 32u;

    AudioStreamBasicDescription outDesc{};
    outDesc.mSampleRate       = static_cast<Float64>(kCastAudioSampleRate);
    outDesc.mFormatID         = kAudioFormatMPEG4AAC;
    outDesc.mFormatFlags      = kMPEG4Object_AAC_LC;
    outDesc.mBytesPerPacket   = 0u;
    outDesc.mFramesPerPacket  = kCastAudioFrameSamples;
    outDesc.mBytesPerFrame    = 0u;
    outDesc.mChannelsPerFrame = kCastAudioChannels;
    outDesc.mBitsPerChannel   = 0u;

    OSStatus st = AudioConverterNew(&inDesc, &outDesc, &g_audioConverter);
    if (st != noErr || !g_audioConverter) {
        CastLog("WARN: AudioConverterNew(AAC-LC) failed (OSStatus=%d) — falling back to video-only Cast", static_cast<int>(st));
        g_audioConverter = nullptr;
        return false;
    }

    UInt32 bitrate = kCastAudioBitrateBps;
    (void)AudioConverterSetProperty(g_audioConverter, kAudioConverterEncodeBitRate, sizeof(bitrate), &bitrate);

    g_audioSpscRing.readPos.store(0u, std::memory_order_release);
    g_audioSpscRing.writePos.store(0u, std::memory_order_release);
    g_audioClockInitialized = false;
    g_audioClockBaseRtpTs = 0u;
    g_audioClockChunkSteps = 0ULL;

    CastLog("AudioToolbox AAC-LC encoder ready (48000Hz, 2ch, 128kbps, ADTS)");
    return true;
}

static void DrainAndEncodeAudioOnAudioQueue() {
    if (!g_castAudioStreaming.load(std::memory_order_acquire)) return;

    float pcmChunk[kCastAudioFrameSamples * kCastAudioChannels];
    uint8_t rawAacBuf[2048];
    uint8_t adtsFrame[7u + 2048u];

    const uint32_t mask = kAudioSpscCapacityFrames - 1u;
    for (int iter = 0; iter < 8; ++iter) {
        const uint32_t w = g_audioSpscRing.writePos.load(std::memory_order_acquire);
        const uint32_t r = g_audioSpscRing.readPos.load(std::memory_order_relaxed);
        const uint32_t avail = w - r;
        if (avail < kCastAudioFrameSamples) {
            break;
        }

        for (uint32_t i = 0u; i < kCastAudioFrameSamples; ++i) {
            const uint32_t srcIdx = ((r + i) & mask) * 2u;
            pcmChunk[i * 2u + 0u] = g_audioSpscRing.samples[srcIdx + 0u];
            pcmChunk[i * 2u + 1u] = g_audioSpscRing.samples[srcIdx + 1u];
        }
        g_audioSpscRing.readPos.store(r + kCastAudioFrameSamples, std::memory_order_release);

        // Anchor audio RTP timeline to the shared session wall clock on the first 1024-sample frame
        if (!g_audioClockInitialized) {
            const uint64_t startUs = g_streamStartUs.load(std::memory_order_acquire);
            const uint64_t nowUs = CastMonotonicUs();
            g_audioClockBaseRtpTs = (startUs > 0ULL && nowUs >= startUs)
                ? static_cast<uint32_t>(((nowUs - startUs) * 48ULL) / 1000ULL)
                : 0u;
            g_audioClockChunkSteps = 0ULL;
            g_audioClockInitialized = true;
        }
        const uint32_t audioRtpTs = g_audioClockBaseRtpTs +
            static_cast<uint32_t>((g_audioClockChunkSteps * static_cast<uint64_t>(kCastAudioFrameSamples)) & 0xFFFFFFFFULL);
        g_audioClockChunkSteps++;

        uint32_t rawAacLen = 0u;
        {
            std::lock_guard<std::mutex> lock(g_audioCodecMutex);
            if (!g_audioConverter) return;

            CastAudioConverterInputCtx inCtx{ pcmChunk, kCastAudioFrameSamples, false };
            AudioBufferList outBufList{};
            outBufList.mNumberBuffers = 1u;
            outBufList.mBuffers[0].mNumberChannels = kCastAudioChannels;
            outBufList.mBuffers[0].mData = rawAacBuf;
            outBufList.mBuffers[0].mDataByteSize = static_cast<UInt32>(sizeof(rawAacBuf));

            UInt32 ioPackets = 1u;
            AudioStreamPacketDescription outPktDesc{};
            OSStatus st = AudioConverterFillComplexBuffer(
                g_audioConverter,
                CastAudioConverterInputProc,
                &inCtx,
                &ioPackets,
                &outBufList,
                &outPktDesc);
            if (st == noErr && ioPackets > 0u && outBufList.mBuffers[0].mDataByteSize > 0u &&
                outBufList.mBuffers[0].mDataByteSize <= sizeof(rawAacBuf)) {
                rawAacLen = outBufList.mBuffers[0].mDataByteSize;
            }
        }

        if (rawAacLen == 0u) continue;

        // Prepend exact 7-byte ISO/IEC 13818-7 ADTS header (MPEG-4 AAC-LC, 48kHz freqIdx=3, stereo chanCfg=2)
        const uint32_t frameLen = rawAacLen + 7u;
        adtsFrame[0] = 0xFFu;
        adtsFrame[1] = 0xF1u;
        adtsFrame[2] = 0x4Cu;
        adtsFrame[3] = static_cast<uint8_t>(((2u & 3u) << 6) | ((frameLen >> 11) & 3u));
        adtsFrame[4] = static_cast<uint8_t>((frameLen >> 3) & 0xFFu);
        adtsFrame[5] = static_cast<uint8_t>(((frameLen & 7u) << 5) | 0x1Fu);
        adtsFrame[6] = 0xFCu;
        std::memcpy(adtsFrame + 7u, rawAacBuf, rawAacLen);

        PacketizeAndSendAudioFrame(adtsFrame, frameLen, audioRtpTs);
    }
}

static void StartAudioDrainTimerOnQueue() {
    if (g_audioDrainTimer) {
        dispatch_source_cancel(g_audioDrainTimer);
        g_audioDrainTimer = nil;
    }
    g_audioDrainTimer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, GetCastAudioQueue());
    dispatch_source_set_timer(g_audioDrainTimer,
                              dispatch_time(DISPATCH_TIME_NOW, static_cast<int64_t>(0.010 * NSEC_PER_SEC)),
                              static_cast<uint64_t>(0.010 * NSEC_PER_SEC),
                              static_cast<uint64_t>(0.002 * NSEC_PER_SEC));
    dispatch_source_set_event_handler(g_audioDrainTimer, ^{
        DrainAndEncodeAudioOnAudioQueue();
    });
    dispatch_resume(g_audioDrainTimer);
}

static void ReleaseAudioEncoderResources() {
    g_castAudioStreaming.store(false, std::memory_order_release);
    if (g_audioDrainTimer) {
        dispatch_source_cancel(g_audioDrainTimer);
        g_audioDrainTimer = nil;
    }
    {
        std::lock_guard<std::mutex> lock(g_audioCodecMutex);
        if (g_audioConverter) {
            AudioConverterDispose(g_audioConverter);
            g_audioConverter = nullptr;
        }
        g_audioClockInitialized = false;
        g_audioClockBaseRtpTs = 0u;
        g_audioClockChunkSteps = 0ULL;
    }
    g_audioSpscRing.readPos.store(0u, std::memory_order_release);
    g_audioSpscRing.writePos.store(0u, std::memory_order_release);
}

// ============================================================================
// 5. VideoToolbox H.264 720p60 Hardware Encoder (AVCC -> Annex-B + SPS/PPS)
// ============================================================================
static void CastVTOutputCallback(void* outputCallbackRefCon,
                                 void* sourceFrameRefCon,
                                 OSStatus status,
                                 VTEncodeInfoFlags infoFlags,
                                 CMSampleBufferRef sampleBuffer) {
    (void)outputCallbackRefCon;
    (void)infoFlags;
    const uintptr_t metaSlot = reinterpret_cast<uintptr_t>(sourceFrameRefCon) % kCastMetaRingSize;
    std::atomic_thread_fence(std::memory_order_acquire);
    const CastEncodeFrameMeta frameMeta = g_encodeMetaRing[metaSlot];
    const uint64_t submitUs = frameMeta.submitUs;
    if (status != noErr || !sampleBuffer || !CMSampleBufferDataIsReady(sampleBuffer)) {
        return;
    }
    if (!g_castStreaming.load(std::memory_order_acquire)) {
        return;
    }

    const double encodeMs = (submitUs > 0)
        ? (static_cast<double>(CastMonotonicUs() - submitUs) / 1000.0)
        : 0.0;

    // CoreMedia contract: absence of kCMSampleAttachmentKey_NotSync indicates a sync (IDR) frame.
    bool isKeyframe = true;
    CFArrayRef attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, false);
    if (attachments && CFArrayGetCount(attachments) > 0) {
        CFDictionaryRef dict = reinterpret_cast<CFDictionaryRef>(CFArrayGetValueAtIndex(attachments, 0));
        if (dict) {
            CFBooleanRef notSync = reinterpret_cast<CFBooleanRef>(CFDictionaryGetValue(dict, kCMSampleAttachmentKey_NotSync));
            isKeyframe = (notSync == nullptr || !CFBooleanGetValue(notSync));
        }
    }

    CMBlockBufferRef dataBuf = CMSampleBufferGetDataBuffer(sampleBuffer);
    if (!dataBuf) return;
    char* dataPtr = nullptr;
    size_t totalLen = 0;
    if (CMBlockBufferGetDataPointer(dataBuf, 0, nullptr, &totalLen, &dataPtr) != kCMBlockBufferNoErr || !dataPtr || totalLen < 4u) {
        return;
    }

    static const uint8_t kStartCode[4] = { 0x00, 0x00, 0x00, 0x01 };
    std::vector<uint8_t> sliceAnnexB;
    sliceAnnexB.reserve(totalLen + 64u);

    // Convert 4-byte big-endian AVCC NALUs to Annex-B (00 00 00 01) and verify real IDR slice (NAL type 5)
    bool hasIdrNalu = false;
    bool sawVideoSlice = false;
    bool hasSpsInStream = false;
    size_t offset = 0;
    const uint8_t* raw = reinterpret_cast<const uint8_t*>(dataPtr);
    while (offset + 4u <= totalLen) {
        const uint32_t naluLen = ReadBE32(raw + offset);
        offset += 4u;
        if (naluLen == 0 || offset + naluLen > totalLen) break;
        const uint8_t nalType = raw[offset] & 0x1Fu;
        if (nalType == 5u) {
            hasIdrNalu = true;
            sawVideoSlice = true;
        } else if (nalType == 1u) {
            sawVideoSlice = true;
        } else if (nalType == 7u) {
            hasSpsInStream = true;
        }
        sliceAnnexB.insert(sliceAnnexB.end(), kStartCode, kStartCode + 4);
        sliceAnnexB.insert(sliceAnnexB.end(), raw + offset, raw + offset + naluLen);
        offset += naluLen;
    }

    if (sliceAnnexB.empty()) return;
    if (sawVideoSlice) {
        isKeyframe = hasIdrNalu;
    }

    std::vector<uint8_t> annexB;
    annexB.reserve(sliceAnnexB.size() + 128u);

    // Prepend SPS + PPS parameter sets before every IDR keyframe (required by Cast Streaming H.264 decoder)
    if (isKeyframe && !hasSpsInStream) {
        CMFormatDescriptionRef fmtDesc = CMSampleBufferGetFormatDescription(sampleBuffer);
        if (fmtDesc) {
            size_t paramSetCount = 0;
            int nalHeaderLen = 4;
            if (CMVideoFormatDescriptionGetH264ParameterSetAtIndex(fmtDesc, 0, nullptr, nullptr, &paramSetCount, &nalHeaderLen) == noErr) {
                for (size_t i = 0; i < paramSetCount; ++i) {
                    const uint8_t* psPtr = nullptr;
                    size_t psLen = 0;
                    if (CMVideoFormatDescriptionGetH264ParameterSetAtIndex(fmtDesc, i, &psPtr, &psLen, nullptr, nullptr) == noErr &&
                        psPtr && psLen > 0) {
                        annexB.insert(annexB.end(), kStartCode, kStartCode + 4);
                        annexB.insert(annexB.end(), psPtr, psPtr + psLen);
                    }
                }
            }
        }
    }
    annexB.insert(annexB.end(), sliceAnnexB.begin(), sliceAnnexB.end());

    const CMTime pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer);
    uint32_t rtpTs = 0;
    if (CMTIME_IS_NUMERIC(pts) && pts.timescale > 0) {
        const int64_t ts90 = (pts.timescale == 90000)
            ? pts.value
            : CMTimeConvertScale(pts, 90000, kCMTimeRoundingMethod_Default).value;
        rtpTs = static_cast<uint32_t>(ts90 & 0xFFFFFFFFLL);
    }

    PacketizeAndSendEncodedFrame(annexB, isKeyframe, rtpTs, encodeMs, frameMeta.probe);
}

static bool InitVideoToolboxLocked() {
    if (g_vtSession) return true;
    OSStatus st = VTCompressionSessionCreate(
        kCFAllocatorDefault,
        static_cast<int32_t>(kCastWidth),
        static_cast<int32_t>(kCastHeight),
        kCMVideoCodecType_H264,
        nullptr,
        nullptr,
        nullptr,
        CastVTOutputCallback,
        nullptr,
        &g_vtSession);
    if (st != noErr || !g_vtSession) {
        CastLog("ERROR: VTCompressionSessionCreate failed (OSStatus=%d)", static_cast<int>(st));
        return false;
    }

    VTSessionSetProperty(g_vtSession, kVTCompressionPropertyKey_RealTime, kCFBooleanTrue);
    VTSessionSetProperty(g_vtSession, kVTCompressionPropertyKey_AllowFrameReordering, kCFBooleanFalse);
    VTSessionSetProperty(g_vtSession, kVTCompressionPropertyKey_ProfileLevel, kVTProfileLevel_H264_Main_AutoLevel);

    int32_t maxKeyInterval = 60;
    CFNumberRef maxKeyNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt32Type, &maxKeyInterval);
    VTSessionSetProperty(g_vtSession, kVTCompressionPropertyKey_MaxKeyFrameInterval, maxKeyNum);
    CFRelease(maxKeyNum);

    double maxKeyDur = 1.0;
    CFNumberRef maxKeyDurNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberFloat64Type, &maxKeyDur);
    VTSessionSetProperty(g_vtSession, kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration, maxKeyDurNum);
    CFRelease(maxKeyDurNum);

    int32_t avgBitrate = kCastInitBitrateBps;
    g_targetBitrateBps.store(avgBitrate, std::memory_order_release);
    CFNumberRef brNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt32Type, &avgBitrate);
    VTSessionSetProperty(g_vtSession, kVTCompressionPropertyKey_AverageBitRate, brNum);
    CFRelease(brNum);

    // 2.4 GHz Wi-Fi friendly peak cap: ~4.4 Mbps (550,000 bytes/sec)
    NSArray *limits = @[ @(550000), @(1.0) ];
    VTSessionSetProperty(g_vtSession, kVTCompressionPropertyKey_DataRateLimits, (__bridge CFArrayRef)limits);

    int32_t fps = 60;
    CFNumberRef fpsNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt32Type, &fps);
    VTSessionSetProperty(g_vtSession, kVTCompressionPropertyKey_ExpectedFrameRate, fpsNum);
    CFRelease(fpsNum);

    int32_t maxDelay = 1;
    CFNumberRef delayNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt32Type, &maxDelay);
    VTSessionSetProperty(g_vtSession, kVTCompressionPropertyKey_MaxFrameDelayCount, delayNum);
    CFRelease(delayNum);

    VTCompressionSessionPrepareToEncodeFrames(g_vtSession);
    CastLog("VideoToolbox H.264 encoder ready (1280x720@60fps, 3.5Mbps init / 4.4Mbps peak, ABR 1.5-6.0Mbps, Main, RealTime)");
    return true;
}

static void ApplyVideoToolboxBitrate(int32_t avgBitrateBps) {
    const int32_t clamped = std::max(kCastMinBitrateBps, std::min(kCastMaxBitrateBps, avgBitrateBps));
    const int32_t peakBytesPerSec = static_cast<int32_t>((static_cast<int64_t>(clamped) * 550000LL) / 3500000LL);
    std::lock_guard<std::mutex> lock(g_captureMutex);
    if (!g_vtSession) return;
    CFNumberRef brNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt32Type, &clamped);
    if (brNum) {
        VTSessionSetProperty(g_vtSession, kVTCompressionPropertyKey_AverageBitRate, brNum);
        CFRelease(brNum);
    }
    NSArray *limits = @[ @(peakBytesPerSec), @(1.0) ];
    VTSessionSetProperty(g_vtSession, kVTCompressionPropertyKey_DataRateLimits, (__bridge CFArrayRef)limits);
    CastLog("ABR bitrate adjusted -> %d kbps (peak %d B/s)", clamped / 1000, peakBytesPerSec);
}

static bool EnsureCaptureResourcesLocked(id<MTLDevice> device) {
    if (!device) return false;
    if (g_mtlDevice == device && g_mtlPSO && g_pixelBufferPool && g_metalTexCache) {
        return true;
    }

    if (g_mtlDevice != device || !g_mtlPSO) {
        NSError *err = nil;
        NSString *src = [NSString stringWithUTF8String:kCastBlitMSL];
        id<MTLLibrary> lib = [device newLibraryWithSource:src options:nil error:&err];
        if (!lib) {
            CastLog("ERROR: Cast Metal library compile failed: %s", err.localizedDescription.UTF8String ?: "unknown");
            return false;
        }
        id<MTLFunction> vs = [lib newFunctionWithName:@"cast_blit_vs"];
        id<MTLFunction> fs = [lib newFunctionWithName:@"cast_blit_fs"];
        if (!vs || !fs) return false;

        MTLRenderPipelineDescriptor *desc = [[MTLRenderPipelineDescriptor alloc] init];
        desc.vertexFunction = vs;
        desc.fragmentFunction = fs;
        desc.colorAttachments[0].pixelFormat = MTLPixelFormatBGRA8Unorm;
        id<MTLRenderPipelineState> pso = [device newRenderPipelineStateWithDescriptor:desc error:&err];
        if (!pso) {
            CastLog("ERROR: Cast Metal PSO failed: %s", err.localizedDescription.UTF8String ?: "unknown");
            return false;
        }
        g_mtlDevice = device;
        g_mtlPSO = pso;
    }

    if (!g_metalTexCache) {
        CVReturn cvr = CVMetalTextureCacheCreate(kCFAllocatorDefault, nullptr, device, nullptr, &g_metalTexCache);
        if (cvr != kCVReturnSuccess || !g_metalTexCache) {
            CastLog("ERROR: CVMetalTextureCacheCreate failed (%d)", static_cast<int>(cvr));
            return false;
        }
    }

    if (!g_pixelBufferPool) {
        NSDictionary *poolAttrs = @{
            (__bridge NSString *)kCVPixelBufferPoolMinimumBufferCountKey: @(kCastPoolSlots)
        };
        NSDictionary *bufAttrs = @{
            (__bridge NSString *)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_32BGRA),
            (__bridge NSString *)kCVPixelBufferWidthKey: @(kCastWidth),
            (__bridge NSString *)kCVPixelBufferHeightKey: @(kCastHeight),
            (__bridge NSString *)kCVPixelBufferMetalCompatibilityKey: @YES,
            (__bridge NSString *)kCVPixelBufferIOSurfacePropertiesKey: @{}
        };
        CVReturn cvr = CVPixelBufferPoolCreate(kCFAllocatorDefault,
                                               (__bridge CFDictionaryRef)poolAttrs,
                                               (__bridge CFDictionaryRef)bufAttrs,
                                               &g_pixelBufferPool);
        if (cvr != kCVReturnSuccess || !g_pixelBufferPool) {
            CastLog("ERROR: CVPixelBufferPoolCreate failed (%d)", static_cast<int>(cvr));
            return false;
        }
    }
    return true;
}

static void ReleaseCaptureAndEncoderResources() {
    VTCompressionSessionRef vtToKill = nullptr;
    {
        std::lock_guard<std::mutex> lock(g_captureMutex);
        vtToKill = g_vtSession;
        g_vtSession = nullptr;
        if (g_metalTexCache) {
            CVMetalTextureCacheFlush(g_metalTexCache, 0);
            CFRelease(g_metalTexCache);
            g_metalTexCache = nullptr;
        }
        if (g_pixelBufferPool) {
            CVPixelBufferPoolFlush(g_pixelBufferPool, kCVPixelBufferPoolFlushExcessBuffers);
            CFRelease(g_pixelBufferPool);
            g_pixelBufferPool = nullptr;
        }
        g_mtlPSO = nil;
        g_mtlDevice = nil;
    }
    if (vtToKill) {
        VTCompressionSessionInvalidate(vtToKill);
        CFRelease(vtToKill);
    }
    g_inFlightCaptures.store(0, std::memory_order_release);
}

// ============================================================================
// 6. Cast v2 TLS Session & 0F5096E8 WebRTC OFFER/ANSWER State Machine
// ============================================================================
static void SendCastJsonOnQueue(const std::string& dstId, const std::string& ns, const std::string& jsonPayload) {
    if (!g_tlsConn) return;
    CastV2Message msg;
    msg.protocolVersion = 0;
    msg.sourceId = kCastSenderId;
    msg.destinationId = dstId;
    msg.ns = ns;
    msg.payloadType = 0;
    msg.payloadUtf8 = jsonPayload;

    std::vector<uint8_t> framed = EncodeCastV2Frame(msg);
    dispatch_data_t data = dispatch_data_create(framed.data(), framed.size(), GetCastSessionQueue(), DISPATCH_DATA_DESTRUCTOR_DEFAULT);
    nw_connection_send(g_tlsConn, data, NW_CONNECTION_DEFAULT_MESSAGE_CONTEXT, true, ^(nw_error_t sendErr) {
        if (sendErr) {
            CastLog("TLS send error on ns=%s: code=%d", ns.c_str(), nw_error_get_error_code(sendErr));
        }
    });
}

static bool StartUdpTransportOnQueue(const std::string& ip, uint16_t port) {
    if (g_udpReadSource) {
        dispatch_source_cancel(g_udpReadSource);
        g_udpReadSource = nil;
    }
    {
        std::lock_guard<std::mutex> sendLock(g_udpSendMutex);
        if (g_udpFd >= 0) {
            close(g_udpFd);
            g_udpFd = -1;
        }
    }

    int fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (fd < 0) {
        CastLog("ERROR: UDP socket() failed (errno=%d)", errno);
        return false;
    }
    int flags = fcntl(fd, F_GETFL, 0);
    if (flags >= 0) fcntl(fd, F_SETFL, flags | O_NONBLOCK);

    // 2.4 GHz Wi-Fi friendly buffer & CS4/Video QoS DSCP (IP_TOS = 0x80)
    int sndBuf = 256 * 1024;
    setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &sndBuf, sizeof(sndBuf));
    int rcvBuf = 256 * 1024;
    setsockopt(fd, SOL_SOCKET, SO_RCVBUF, &rcvBuf, sizeof(rcvBuf));
    int tos = 0x80;
    setsockopt(fd, IPPROTO_IP, IP_TOS, &tos, sizeof(tos));

    struct sockaddr_in localAddr{};
    localAddr.sin_family = AF_INET;
    localAddr.sin_addr.s_addr = htonl(INADDR_ANY);
    localAddr.sin_port = htons(0);
    (void)bind(fd, reinterpret_cast<struct sockaddr*>(&localAddr), sizeof(localAddr));

    std::memset(&g_udpDestAddr, 0, sizeof(g_udpDestAddr));
    g_udpDestAddr.sin_family = AF_INET;
    g_udpDestAddr.sin_port = htons(port);
    if (inet_pton(AF_INET, ip.c_str(), &g_udpDestAddr.sin_addr) != 1) {
        CastLog("ERROR: Invalid IPv4 address for UDP transport: %s", ip.c_str());
        close(fd);
        return false;
    }

    const uint64_t nowMs = CastMonotonicMs();
    {
        std::lock_guard<std::mutex> lock(g_rtpMutex);
        std::lock_guard<std::mutex> sendLock(g_udpSendMutex);
        g_udpFd = fd;
        g_nextFrameId = 0;
        g_nextRtpSeq = 1;
        g_lastSentFrameId = 0;
        g_lastAckedFrameId = 0;
        g_hasReceivedAck = false;
        g_lastAckMs = nowMs;
        g_lastAckAdvanceMs = nowMs;
        g_lastProactiveRetxMs = 0;
        g_lastSrSentMs = 0;
        g_lastAbrTickMs = nowMs;
        g_stallLoggedForAck = false;
        g_lastRtpTimestamp = 0;
        g_totalPacketsSent = 0;
        g_totalOctetsSent = 0;
        g_srSentCount = 0;
        g_firstIdrLogged = false;
        g_cryptoCheckLogged = false;
        g_statsWindowStartMs = nowMs;
        g_statsFramesEncoded = 0;
        g_statsEncodeMsSum = 0.0;
        g_statsPayloadBytes = 0;
        g_statsAckCount = 0;
        g_statsNackCount = 0;
        g_statsRetxCount = 0;
        g_statsIdrCount = 0;
        g_statsPliCount = 0;
        g_abrNacksInSec = 0;
        g_abrCleanStreakSec = 0;
        g_audioNextFrameId = 0;
        g_audioNextRtpSeq = 1;
        g_audioLastSentFrameId = 0;
        g_audioLastAckedFrameId = 0;
        g_audioHasReceivedAck = false;
        g_audioLastAckMs = nowMs;
        g_audioLastAckAdvanceMs = nowMs;
        g_audioLastProactiveRetxMs = 0;
        g_audioLastRtpTimestamp = 0;
        g_audioTotalPacketsSent = 0;
        g_audioTotalOctetsSent = 0;
        g_firstAudioLogged = false;
        g_audioStatsFramesEncoded = 0;
        g_audioStatsPayloadBytes = 0;
        g_audioStatsAckCount = 0;
        g_audioStatsNackCount = 0;
        g_audioStatsRetxCount = 0;
        for (size_t i = 0; i < kCastRingCapacity; ++i) {
            g_frameRing[i].valid = false;
            g_frameRing[i].packets.clear();
            g_frameRing[i].lastRetxMs.clear();
            g_audioFrameRing[i].valid = false;
            g_audioFrameRing[i].packets.clear();
            g_audioFrameRing[i].lastRetxMs.clear();
        }
    }
    g_forceNextKeyframe.store(true, std::memory_order_release);
    g_sentFrameCountAtomic.store(0u, std::memory_order_release);
    g_nextFrameIdAtomic.store(0u, std::memory_order_release);
    g_lastAckedFrameIdAtomic.store(0u, std::memory_order_release);
    g_hasReceivedAckAtomic.store(false, std::memory_order_release);
    g_statsDroppedCapAtomic.store(0u, std::memory_order_release);
    g_abrBackpressureInSec.store(false, std::memory_order_release);
    g_submittedSinceIdr.store(0u, std::memory_order_release);
    g_captureSeq.store(0u, std::memory_order_release);
    g_streamStartUs.store(CastMonotonicUs(), std::memory_order_release);

    // Event-driven non-blocking UDP RTCP feedback listener (< 2 ms drain latency)
    g_udpReadSource = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, static_cast<uintptr_t>(fd), 0, GetCastSessionQueue());
    dispatch_source_set_event_handler(g_udpReadSource, ^{
        DrainUdpSocketOnQueue(fd);
    });
    dispatch_resume(g_udpReadSource);

    // 100 ms transport maintenance timer (500 ms RTCP SR, 200 ms proactive stall kickstart, 1 s ABR, 4 s recovery)
    if (g_rtcpSrTimer) {
        dispatch_source_cancel(g_rtcpSrTimer);
        g_rtcpSrTimer = nil;
    }
    g_rtcpSrTimer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, GetCastSessionQueue());
    dispatch_source_set_timer(g_rtcpSrTimer,
                              dispatch_time(DISPATCH_TIME_NOW, static_cast<int64_t>(0.1 * NSEC_PER_SEC)),
                              static_cast<uint64_t>(0.1 * NSEC_PER_SEC),
                              static_cast<uint64_t>(0.02 * NSEC_PER_SEC));
    dispatch_source_set_event_handler(g_rtcpSrTimer, ^{
        RunCastTransportMaintenanceOnQueue();
    });
    dispatch_resume(g_rtcpSrTimer);

    CastLog("UDP Cast RTP/RTCP transport ready -> %s:%u (window=%u ring=%zu tos=0x80)",
            ip.c_str(), static_cast<unsigned>(port), kMaxUnackedFrames, kCastRingCapacity);
    return true;
}

static void SendWebRtcOfferOnQueue() {
    if (g_offerSent || g_castTransportId.empty()) return;
    g_offerSent = true;

    // Generate cryptographically secure random AES-128 keys, IV masks, and distinct SSRCs for audio & video
    if (SecRandomCopyBytes(kSecRandomDefault, 16, g_aesKey) != errSecSuccess) {
        arc4random_buf(g_aesKey, 16);
    }
    if (SecRandomCopyBytes(kSecRandomDefault, 16, g_aesIvMask) != errSecSuccess) {
        arc4random_buf(g_aesIvMask, 16);
    }
    if (SecRandomCopyBytes(kSecRandomDefault, 16, g_audioAesKey) != errSecSuccess) {
        arc4random_buf(g_audioAesKey, 16);
    }
    if (SecRandomCopyBytes(kSecRandomDefault, 16, g_audioAesIvMask) != errSecSuccess) {
        arc4random_buf(g_audioAesIvMask, 16);
    }
    g_videoSsrc = 0x10000000u | (arc4random() & 0x0FFFFFFFu);
    if (g_videoSsrc == 0u) g_videoSsrc = 0x12345678u;
    g_audioSsrc = 0x20000000u | (arc4random() & 0x0FFFFFFFu);
    if (g_audioSsrc == 0u || g_audioSsrc == g_videoSsrc) g_audioSsrc = 0x23456789u;
    g_audioAccepted = false;
    g_audioReceiverFeedbackSsrc = 0u;
    g_receiverFeedbackSsrc = 0u;

    const std::string videoKeyHex = BytesToLowerHex(g_aesKey, 16);
    const std::string videoIvHex  = BytesToLowerHex(g_aesIvMask, 16);
    const std::string audioKeyHex = BytesToLowerHex(g_audioAesKey, 16);
    const std::string audioIvHex  = BytesToLowerHex(g_audioAesIvMask, 16);

    char offerJson[2560];
    std::snprintf(
        offerJson, sizeof(offerJson),
        "{\"type\":\"OFFER\",\"seqNum\":%u,\"offer\":{"
        "\"castMode\":\"mirroring\","
        "\"receiverGetStatus\":true,"
        "\"supportedStreams\":[{"
        "\"index\":0,"
        "\"type\":\"audio_source\","
        "\"codecName\":\"aac\","
        "\"rtpProfile\":\"cast\","
        "\"rtpPayloadType\":%u,"
        "\"ssrc\":%u,"
        "\"bitRate\":%u,"
        "\"channels\":%u,"
        "\"sampleRate\":%u,"
        "\"timeBase\":\"1/48000\","
        "\"aesKey\":\"%s\","
        "\"aesIvMask\":\"%s\","
        "\"targetDelay\":%u"
        "},{"
        "\"index\":1,"
        "\"type\":\"video_source\","
        "\"codecName\":\"h264\","
        "\"rtpProfile\":\"cast\","
        "\"rtpPayloadType\":%u,"
        "\"ssrc\":%u,"
        "\"maxFrameRate\":\"60000/1000\","
        "\"timeBase\":\"1/90000\","
        "\"maxBitRate\":6000000,"
        "\"resolutions\":[{\"width\":%u,\"height\":%u}],"
        "\"aesKey\":\"%s\","
        "\"aesIvMask\":\"%s\","
        "\"targetDelay\":%u"
        "}]}}",
        g_offerSeqNum++,
        kCastAudioRtpPayloadType,
        g_audioSsrc,
        kCastAudioBitrateBps,
        kCastAudioChannels,
        kCastAudioSampleRate,
        audioKeyHex.c_str(),
        audioIvHex.c_str(),
        static_cast<unsigned>(kCastTargetDelayMs),
        kCastRtpPayloadType,
        g_videoSsrc,
        kCastWidth,
        kCastHeight,
        videoKeyHex.c_str(),
        videoIvHex.c_str(),
        static_cast<unsigned>(kCastTargetDelayMs));

    SetCastState(KRONOS_CAST_STATE_NEGOTIATING);
    CastLog("Sending dual-stream OFFER on %s to transportId=%s (audioSsrc=%u AAC 48kHz 128kbps, videoSsrc=%u 1280x720@60 H.264 targetDelay=%ums)",
            kNsWebRtc, g_castTransportId.c_str(), g_audioSsrc, g_videoSsrc, static_cast<unsigned>(kCastTargetDelayMs));
    SendCastJsonOnQueue(g_castTransportId, kNsWebRtc, offerJson);
}

static void HandleCastV2MessageOnQueue(const CastV2Message& msg) {
    if (msg.ns == kNsHeartbeat) {
        if (msg.payloadUtf8.find("\"PING\"") != std::string::npos) {
            SendCastJsonOnQueue(msg.sourceId.empty() ? kCastReceiverId : msg.sourceId,
                                kNsHeartbeat, "{\"type\":\"PONG\"}");
        } else if (msg.payloadUtf8.find("\"PONG\"") != std::string::npos) {
            g_lastPongMs = CastMonotonicMs();
        }
        return;
    }

    if (msg.ns == kNsConnection) {
        if (msg.payloadUtf8.find("\"CLOSE\"") != std::string::npos) {
            CastLog("Receiver sent CLOSE (src=%s)", msg.sourceId.c_str());
            TeardownSessionOnQueue(false, KRONOS_CAST_STATE_IDLE, "");
        }
        return;
    }

    @autoreleasepool {
        NSData *jsonData = [NSData dataWithBytes:msg.payloadUtf8.data() length:msg.payloadUtf8.size()];
        NSError *jErr = nil;
        id parsed = [NSJSONSerialization JSONObjectWithData:jsonData options:0 error:&jErr];
        if (![parsed isKindOfClass:[NSDictionary class]]) {
            return;
        }
        NSDictionary *dict = (NSDictionary *)parsed;
        NSString *type = [dict[@"type"] isKindOfClass:[NSString class]] ? dict[@"type"] : @"";

        if (msg.ns == kNsReceiver) {
            if ([type isEqualToString:@"RECEIVER_STATUS"]) {
                NSDictionary *status = [dict[@"status"] isKindOfClass:[NSDictionary class]] ? dict[@"status"] : nil;
                NSArray *apps = [status[@"applications"] isKindOfClass:[NSArray class]] ? status[@"applications"] : nil;
                for (id appObj in apps) {
                    if (![appObj isKindOfClass:[NSDictionary class]]) continue;
                    NSDictionary *app = (NSDictionary *)appObj;
                    NSString *appId = [app[@"appId"] isKindOfClass:[NSString class]] ? app[@"appId"] : @"";
                    if ([appId isEqualToString:@(kCastAppIdMirroring)]) {
                        NSString *sid = [app[@"sessionId"] isKindOfClass:[NSString class]] ? app[@"sessionId"] : @"";
                        NSString *tid = [app[@"transportId"] isKindOfClass:[NSString class]] ? app[@"transportId"] : @"";
                        if (sid.length > 0 && tid.length > 0 && !g_offerSent) {
                            g_castSessionId = sid.UTF8String;
                            g_castTransportId = tid.UTF8String;
                            CastLog("RECEIVER_STATUS 0F5096E8 ready: sessionId=%s transportId=%s",
                                    g_castSessionId.c_str(), g_castTransportId.c_str());
                            SendCastJsonOnQueue(g_castTransportId, kNsConnection,
                                                "{\"type\":\"CONNECT\",\"origin\":{}}");
                            SendWebRtcOfferOnQueue();
                        }
                        break;
                    }
                }
            } else if ([type isEqualToString:@"LAUNCH_ERROR"]) {
                NSString *reason = [dict[@"reason"] isKindOfClass:[NSString class]] ? dict[@"reason"] : @"LAUNCH_ERROR";
                CastLog("ERROR: LAUNCH_ERROR reason=%s", reason.UTF8String);
                TeardownSessionOnQueue(false, KRONOS_CAST_STATE_ERROR,
                                       std::string("Receiver launch failed: ") + reason.UTF8String);
            }
            return;
        }

        if (msg.ns == kNsWebRtc && [type isEqualToString:@"ANSWER"] && !g_answerReceived) {
            NSString *result = [dict[@"result"] isKindOfClass:[NSString class]] ? dict[@"result"] : @"";
            if (![result isEqualToString:@"ok"]) {
                NSString *errDesc = [dict[@"error"] description] ?: result;
                CastLog("ERROR: ANSWER rejected (result=%s err=%s)",
                        result.UTF8String, errDesc.UTF8String);
                TeardownSessionOnQueue(true, KRONOS_CAST_STATE_ERROR, "Receiver rejected mirroring stream.");
                return;
            }
            NSDictionary *answer = [dict[@"answer"] isKindOfClass:[NSDictionary class]] ? dict[@"answer"] : nil;
            NSNumber *portNum = [answer[@"udpPort"] isKindOfClass:[NSNumber class]] ? answer[@"udpPort"] : nil;
            NSArray *sendIndexes = [answer[@"sendIndexes"] isKindOfClass:[NSArray class]] ? answer[@"sendIndexes"] : nil;
            NSArray *ssrcs = [answer[@"ssrcs"] isKindOfClass:[NSArray class]] ? answer[@"ssrcs"] : nil;

            const uint16_t udpPort = portNum ? static_cast<uint16_t>(portNum.unsignedIntValue) : 0u;
            bool audioAccepted = false;
            bool videoAccepted = false;
            g_audioReceiverFeedbackSsrc = 0u;
            g_receiverFeedbackSsrc = 0u;
            for (NSUInteger k = 0; k < sendIndexes.count; ++k) {
                id idxObj = sendIndexes[k];
                if (![idxObj isKindOfClass:[NSNumber class]]) continue;
                const int idx = [idxObj intValue];
                const uint32_t rxSsrc = (k < ssrcs.count && [ssrcs[k] isKindOfClass:[NSNumber class]])
                    ? static_cast<uint32_t>([ssrcs[k] unsignedIntValue])
                    : 0u;
                if (idx == 0) {
                    audioAccepted = true;
                    g_audioReceiverFeedbackSsrc = rxSsrc;
                } else if (idx == 1) {
                    videoAccepted = true;
                    g_receiverFeedbackSsrc = rxSsrc;
                }
            }

            CastLog("ANSWER ok: udpPort=%u audioAccepted=%d(rxSsrc=%u) videoAccepted=%d(rxSsrc=%u)",
                    static_cast<unsigned>(udpPort),
                    audioAccepted ? 1 : 0, g_audioReceiverFeedbackSsrc,
                    videoAccepted ? 1 : 0, g_receiverFeedbackSsrc);

            if (udpPort == 0u || !videoAccepted) {
                TeardownSessionOnQueue(true, KRONOS_CAST_STATE_ERROR, "Receiver did not accept H.264 video stream.");
                return;
            }

            g_answerReceived = true;
            g_udpPort = udpPort;
            g_audioAccepted = audioAccepted;

            std::string ipCopy;
            {
                std::lock_guard<std::mutex> lock(g_statusMutex);
                ipCopy = g_activeDeviceIp;
            }

            bool encoderOk = false;
            {
                std::lock_guard<std::mutex> lock(g_captureMutex);
                encoderOk = InitVideoToolboxLocked();
            }
            if (!encoderOk || !StartUdpTransportOnQueue(ipCopy, udpPort)) {
                TeardownSessionOnQueue(true, KRONOS_CAST_STATE_ERROR, "Failed to start H.264/UDP video transport.");
                return;
            }

            if (audioAccepted && InitAudioToolboxAacEncoder()) {
                g_castAudioStreaming.store(true, std::memory_order_release);
                StartAudioDrainTimerOnQueue();
            } else {
                g_audioAccepted = false;
                g_castAudioStreaming.store(false, std::memory_order_release);
            }

            SetCastState(KRONOS_CAST_STATE_STREAMING);
            CastLog("STREAMING ACTIVE to %s:%u (0F5096E8, video=16:9_720p60 audio=%s)",
                    ipCopy.c_str(), static_cast<unsigned>(udpPort),
                    g_castAudioStreaming.load(std::memory_order_relaxed) ? "AAC_48kHz_128kbps" : "video_only");
        }
    }
}

static void ScheduleTlsReceiveOnQueue(nw_connection_t conn, uint64_t gen) {
    if (!conn) return;
    nw_connection_receive(conn, 1, 65536, ^(dispatch_data_t content,
                                            nw_content_context_t context,
                                            bool is_complete,
                                            nw_error_t error) {
        (void)context;
        if (g_sessionGeneration.load(std::memory_order_acquire) != gen || conn != g_tlsConn) {
            return;
        }
        if (content) {
            dispatch_data_apply(content, ^bool(dispatch_data_t region, size_t offset, const void* buffer, size_t size) {
                (void)region; (void)offset;
                if (buffer && size > 0) {
                    const uint8_t* p = static_cast<const uint8_t*>(buffer);
                    g_tlsRxBuf.insert(g_tlsRxBuf.end(), p, p + size);
                }
                return true;
            });

            // Drain all complete 4-byte length-prefixed Cast v2 protobuf frames
            while (g_tlsRxBuf.size() >= 4u) {
                const uint32_t frameLen = ReadBE32(g_tlsRxBuf.data());
                if (frameLen == 0u || frameLen > 512u * 1024u) {
                    CastLog("ERROR: Invalid Cast v2 frame length (%u) — resetting session", frameLen);
                    TeardownSessionOnQueue(false, KRONOS_CAST_STATE_ERROR, "Cast protocol framing error.");
                    return;
                }
                if (g_tlsRxBuf.size() < 4u + frameLen) break;

                CastV2Message msg;
                const bool decoded = DecodeCastV2Body(g_tlsRxBuf.data() + 4u, frameLen, msg);
                g_tlsRxBuf.erase(g_tlsRxBuf.begin(), g_tlsRxBuf.begin() + 4u + frameLen);
                if (decoded) {
                    HandleCastV2MessageOnQueue(msg);
                }
                if (g_sessionGeneration.load(std::memory_order_acquire) != gen) return;
            }
        }

        if (error || is_complete) {
            CastLog("TLS stream closed (complete=%d err=%d)", is_complete ? 1 : 0,
                    error ? nw_error_get_error_code(error) : 0);
            TeardownSessionOnQueue(false, KRONOS_CAST_STATE_IDLE, "");
            return;
        }
        ScheduleTlsReceiveOnQueue(conn, gen);
    });
}

static void TeardownSessionOnQueue(bool sendStop, KronosCastState finalState, const std::string& errorMsg) {
    g_castStreaming.store(false, std::memory_order_release);
    g_castAudioStreaming.store(false, std::memory_order_release);
    g_sessionGeneration.fetch_add(1, std::memory_order_acq_rel);

    if (g_heartbeatTimer) {
        dispatch_source_cancel(g_heartbeatTimer);
        g_heartbeatTimer = nil;
    }
    if (g_rtcpSrTimer) {
        dispatch_source_cancel(g_rtcpSrTimer);
        g_rtcpSrTimer = nil;
    }
    if (g_udpReadSource) {
        dispatch_source_cancel(g_udpReadSource);
        g_udpReadSource = nil;
    }

    ReleaseAudioEncoderResources();

    {
        std::lock_guard<std::mutex> lock(g_rtpMutex);
        std::lock_guard<std::mutex> sendLock(g_udpSendMutex);
        if (g_udpFd >= 0) {
            close(g_udpFd);
            g_udpFd = -1;
        }
        g_audioAccepted = false;
        for (size_t i = 0; i < kCastRingCapacity; ++i) {
            g_frameRing[i].valid = false;
            g_frameRing[i].packets.clear();
            g_frameRing[i].lastRetxMs.clear();
            g_audioFrameRing[i].valid = false;
            g_audioFrameRing[i].packets.clear();
            g_audioFrameRing[i].lastRetxMs.clear();
        }
    }

    if (g_tlsConn) {
        if (sendStop && !g_castSessionId.empty()) {
            char stopJson[256];
            std::snprintf(stopJson, sizeof(stopJson),
                          "{\"type\":\"STOP\",\"requestId\":%u,\"sessionId\":\"%s\"}",
                          g_castReqId++, g_castSessionId.c_str());
            SendCastJsonOnQueue(kCastReceiverId, kNsReceiver, stopJson);
            CastLog("Sent STOP for sessionId=%s", g_castSessionId.c_str());
        }
        nw_connection_t connToCancel = g_tlsConn;
        g_tlsConn = nil;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, static_cast<int64_t>(0.08 * NSEC_PER_SEC)),
                       GetCastSessionQueue(), ^{
            nw_connection_cancel(connToCancel);
        });
    }

    g_tlsRxBuf.clear();
    g_castSessionId.clear();
    g_castTransportId.clear();
    g_offerSent = false;
    g_answerReceived = false;
    g_udpPort = 0;

    ReleaseCaptureAndEncoderResources();
    SetCastState(finalState, errorMsg);
    CastLog("Session torn down (finalState=%d err='%s')",
            static_cast<int>(finalState), errorMsg.c_str());
}

static void ResetCastStreamWithFreshOfferOnQueue() {
    g_castStreaming.store(false, std::memory_order_release);
    g_castAudioStreaming.store(false, std::memory_order_release);
    if (g_rtcpSrTimer) {
        dispatch_source_cancel(g_rtcpSrTimer);
        g_rtcpSrTimer = nil;
    }
    if (g_udpReadSource) {
        dispatch_source_cancel(g_udpReadSource);
        g_udpReadSource = nil;
    }
    ReleaseAudioEncoderResources();
    {
        std::lock_guard<std::mutex> lock(g_rtpMutex);
        std::lock_guard<std::mutex> sendLock(g_udpSendMutex);
        if (g_udpFd >= 0) {
            close(g_udpFd);
            g_udpFd = -1;
        }
        g_audioAccepted = false;
        for (size_t i = 0; i < kCastRingCapacity; ++i) {
            g_frameRing[i].valid = false;
            g_frameRing[i].packets.clear();
            g_frameRing[i].lastRetxMs.clear();
            g_audioFrameRing[i].valid = false;
            g_audioFrameRing[i].packets.clear();
            g_audioFrameRing[i].lastRetxMs.clear();
        }
    }
    ReleaseCaptureAndEncoderResources();
    g_offerSent = false;
    g_answerReceived = false;
    g_udpPort = 0;

    if (g_tlsConn && !g_castTransportId.empty()) {
        SendWebRtcOfferOnQueue();
    } else {
        TeardownSessionOnQueue(false, KRONOS_CAST_STATE_ERROR, "Wi-Fi cast stalled — please reconnect.");
    }
}

static void StartChromecastSessionOnQueue(const KronosCastDeviceInfo& dev) {
    TeardownSessionOnQueue(false, KRONOS_CAST_STATE_CONNECTING, "");
    const uint64_t gen = g_sessionGeneration.fetch_add(1, std::memory_order_acq_rel) + 1;

    {
        std::lock_guard<std::mutex> lock(g_statusMutex);
        g_activeBackend = static_cast<KronosCastBackend>(dev.backend);
        g_activeDeviceId = dev.id;
        g_activeDeviceName = dev.name;
        g_activeDeviceIp = dev.ip;
        g_activeDevicePort = dev.port ? dev.port : 8009u;
        g_state = KRONOS_CAST_STATE_CONNECTING;
        g_lastError.clear();
    }
    NotifyStateCallback(KRONOS_CAST_STATE_CONNECTING, dev.name);

    const uint16_t port = dev.port ? dev.port : 8009u;
    const std::string devIpStr(dev.ip);
    const std::string devNameStr(dev.name);
    const std::string portCopy = std::to_string(static_cast<unsigned>(port));

    CastLog("Connecting TLS to Chromecast '%s' (%s:%s)", devNameStr.c_str(), devIpStr.c_str(), portCopy.c_str());

    nw_endpoint_t endpoint = nw_endpoint_create_host(devIpStr.c_str(), portCopy.c_str());
    if (!endpoint) {
        TeardownSessionOnQueue(false, KRONOS_CAST_STATE_ERROR, "Invalid receiver address.");
        return;
    }

    // TLS parameters accepting Chromecast's self-signed device certificate
    nw_parameters_configure_protocol_block_t tlsConfig = ^(nw_protocol_options_t tls_options) {
        sec_protocol_options_t secOpts = nw_tls_copy_sec_protocol_options(tls_options);
        sec_protocol_options_set_verify_block(
            secOpts,
            ^(sec_protocol_metadata_t metadata, sec_trust_t trust_ref, sec_protocol_verify_complete_t complete) {
                (void)metadata;
                (void)trust_ref;
                complete(true);
            },
            GetCastSessionQueue());
    };
    nw_parameters_t params = nw_parameters_create_secure_tcp(tlsConfig, NW_PARAMETERS_DEFAULT_CONFIGURATION);
    nw_connection_t conn = nw_connection_create(endpoint, params);
    g_tlsConn = conn;
    g_tlsRxBuf.clear();
    g_castSessionId.clear();
    g_castTransportId.clear();
    g_offerSent = false;
    g_answerReceived = false;
    g_castReqId = 1u;
    g_offerSeqNum = 1u;
    g_lastPongMs = CastMonotonicMs();

    nw_connection_set_queue(conn, GetCastSessionQueue());
    nw_connection_set_state_changed_handler(conn, ^(nw_connection_state_t state, nw_error_t error) {
        if (g_sessionGeneration.load(std::memory_order_acquire) != gen || conn != g_tlsConn) {
            return;
        }
        if (state == nw_connection_state_ready) {
            CastLog("TLS connected to %s:%s — sending CONNECT & LAUNCH 0F5096E8", devIpStr.c_str(), portCopy.c_str());
            g_lastPongMs = CastMonotonicMs();

            SendCastJsonOnQueue(kCastReceiverId, kNsConnection, "{\"type\":\"CONNECT\",\"origin\":{}}");
            SetCastState(KRONOS_CAST_STATE_LAUNCHING);
            char launchJson[192];
            std::snprintf(launchJson, sizeof(launchJson),
                          "{\"type\":\"LAUNCH\",\"requestId\":%u,\"appId\":\"%s\"}",
                          g_castReqId++, kCastAppIdMirroring);
            SendCastJsonOnQueue(kCastReceiverId, kNsReceiver, launchJson);

            // Start 5-second PING/PONG heartbeat timer
            if (g_heartbeatTimer) {
                dispatch_source_cancel(g_heartbeatTimer);
                g_heartbeatTimer = nil;
            }
            g_heartbeatTimer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, GetCastSessionQueue());
            dispatch_source_set_timer(g_heartbeatTimer,
                                      dispatch_time(DISPATCH_TIME_NOW, static_cast<int64_t>(5.0 * NSEC_PER_SEC)),
                                      static_cast<uint64_t>(5.0 * NSEC_PER_SEC),
                                      static_cast<uint64_t>(0.5 * NSEC_PER_SEC));
            dispatch_source_set_event_handler(g_heartbeatTimer, ^{
                if (g_sessionGeneration.load(std::memory_order_acquire) != gen) return;
                const uint64_t nowMs = CastMonotonicMs();
                if (g_lastPongMs > 0 && (nowMs - g_lastPongMs) > 16000ULL) {
                    CastLog("ERROR: Cast heartbeat timeout (>16s without PONG) — disconnecting");
                    TeardownSessionOnQueue(false, KRONOS_CAST_STATE_ERROR, "Connection lost (heartbeat timeout).");
                    return;
                }
                SendCastJsonOnQueue(kCastReceiverId, kNsHeartbeat, "{\"type\":\"PING\"}");
            });
            dispatch_resume(g_heartbeatTimer);

            ScheduleTlsReceiveOnQueue(conn, gen);
        } else if (state == nw_connection_state_failed) {
            const int errCode = error ? nw_error_get_error_code(error) : -1;
            CastLog("ERROR: TLS connection failed (code=%d)", errCode);
            TeardownSessionOnQueue(false, KRONOS_CAST_STATE_ERROR, "Unable to connect to Chromecast.");
        } else if (state == nw_connection_state_waiting) {
            CastLog("TLS connection waiting for local network path...");
        }
    });

    nw_connection_start(conn);
}

static void UpsertDiscoveredDevice(const std::string& key,
                                   const std::string& friendlyName,
                                   const std::string& ip,
                                   uint16_t port,
                                   KronosCastBackend backend,
                                   bool resolved) {
    bool isNewOrUpdated = false;
    {
        std::lock_guard<std::mutex> lock(g_discoveryMutex);
        auto it = g_discoveredMap.find(key);
        if (it == g_discoveredMap.end()) {
            KronosCastDeviceInfo info{};
            std::snprintf(info.id, sizeof(info.id), "%s", key.c_str());
            std::snprintf(info.name, sizeof(info.name), "%s", friendlyName.c_str());
            std::snprintf(info.ip, sizeof(info.ip), "%s", ip.c_str());
            info.port = port ? port : 8009u;
            info.backend = static_cast<int>(backend);
            std::snprintf(info.badge, sizeof(info.badge), "%s",
                          backend == KRONOS_CAST_BACKEND_CHROMECAST ? "Cast" :
                          (backend == KRONOS_CAST_BACKEND_FIRETV ? "Fire TV" : "Web"));
            info.resolved = resolved;
            g_discoveredMap[key] = info;
            isNewOrUpdated = true;
        } else {
            KronosCastDeviceInfo& info = it->second;
            if (!friendlyName.empty() && std::strcmp(info.name, friendlyName.c_str()) != 0) {
                std::snprintf(info.name, sizeof(info.name), "%s", friendlyName.c_str());
                isNewOrUpdated = true;
            }
            if (!ip.empty() && std::strcmp(info.ip, ip.c_str()) != 0) {
                std::snprintf(info.ip, sizeof(info.ip), "%s", ip.c_str());
                isNewOrUpdated = true;
            }
            if (port != 0u && info.port != port) {
                info.port = port;
                isNewOrUpdated = true;
            }
            if (resolved && !info.resolved) {
                info.resolved = true;
                isNewOrUpdated = true;
            }
        }
    }
    if (isNewOrUpdated && resolved) {
        CastLog("mDNS discovered Chromecast: name='%s' ip=%s port=%u id='%s'",
                friendlyName.c_str(), ip.c_str(), static_cast<unsigned>(port), key.c_str());
    }
}

} // namespace

// ============================================================================
// 7. ARC-Safe NSNetService Resolver for mDNS IPv4 + Port + TXT ("fn")
// ============================================================================
@interface KronosCastBonjourResolver : NSObject <NSNetServiceDelegate>
@property (nonatomic, strong) NSNetService *service;
@property (nonatomic, copy) NSString *serviceKey;
@property (nonatomic, copy) NSString *fallbackName;
- (instancetype)initWithServiceName:(NSString *)name domain:(NSString *)domain fallbackFriendly:(NSString *)friendly;
- (void)start;
- (void)stop;
@end

@implementation KronosCastBonjourResolver
- (instancetype)initWithServiceName:(NSString *)name domain:(NSString *)domain fallbackFriendly:(NSString *)friendly {
    self = [super init];
    if (!self) return nil;
    _serviceKey = [name copy];
    _fallbackName = [friendly copy];
    _service = [[NSNetService alloc] initWithDomain:(domain.length > 0 ? domain : @"local.")
                                               type:@"_googlecast._tcp."
                                               name:name];
    _service.delegate = self;
    return self;
}

- (void)start {
    [_service scheduleInRunLoop:[NSRunLoop mainRunLoop] forMode:NSRunLoopCommonModes];
    [_service resolveWithTimeout:6.0];
}

- (void)stop {
    _service.delegate = nil;
    [_service stop];
}

- (void)netServiceDidResolveAddress:(NSNetService *)sender {
    NSString *friendly = self.fallbackName.length > 0 ? self.fallbackName : sender.name;
    NSData *txtData = sender.TXTRecordData;
    if (txtData.length > 0) {
        NSDictionary<NSString *, NSData *> *txt = [NSNetService dictionaryFromTXTRecordData:txtData];
        NSData *fnData = txt[@"fn"];
        if (fnData.length > 0) {
            NSString *fnStr = [[NSString alloc] initWithData:fnData encoding:NSUTF8StringEncoding];
            if (fnStr.length > 0) friendly = fnStr;
        }
    }

    char ipBuf[INET_ADDRSTRLEN] = {};
    uint16_t port = (sender.port > 0) ? static_cast<uint16_t>(sender.port) : 8009u;
    for (NSData *addrData in sender.addresses) {
        if (addrData.length < sizeof(struct sockaddr_in)) continue;
        const struct sockaddr *sa = static_cast<const struct sockaddr *>(addrData.bytes);
        if (sa->sa_family == AF_INET) {
            const struct sockaddr_in *sin = reinterpret_cast<const struct sockaddr_in *>(sa);
            if (inet_ntop(AF_INET, &sin->sin_addr, ipBuf, sizeof(ipBuf))) {
                if (ntohs(sin->sin_port) > 0) port = ntohs(sin->sin_port);
                break;
            }
        }
    }

    if (ipBuf[0] != '\0') {
        UpsertDiscoveredDevice(self.serviceKey.UTF8String ?: "",
                               friendly.UTF8String ?: "",
                               ipBuf,
                               port,
                               KRONOS_CAST_BACKEND_CHROMECAST,
                               true);
    }
}

- (void)netService:(NSNetService *)sender didNotResolve:(NSDictionary<NSString *, NSNumber *> *)errorDict {
    (void)sender;
    CastLog("mDNS resolve skipped/failed for '%s': %s",
            self.serviceKey.UTF8String ?: "",
            errorDict.description.UTF8String ?: "");
}
@end

// ============================================================================
// 8. Public C Bridge API
// ============================================================================
extern "C" {

void KronosCastStartDiscovery(void) {
    if (g_isScanning.exchange(true, std::memory_order_acq_rel)) {
        return;
    }
    CastLog("Starting mDNS discovery for _googlecast._tcp");

    dispatch_async(GetCastSessionQueue(), ^{
        if (!g_isScanning.load(std::memory_order_acquire)) return;

        if (g_bonjourBrowser) {
            nw_browser_cancel(g_bonjourBrowser);
            g_bonjourBrowser = nil;
        }

        nw_browse_descriptor_t desc = nw_browse_descriptor_create_bonjour_service("_googlecast._tcp", "local.");
        nw_browse_descriptor_set_include_txt_record(desc, true);
        nw_parameters_t params = nw_parameters_create();
        nw_parameters_set_include_peer_to_peer(params, false);

        nw_browser_t browser = nw_browser_create(desc, params);
        g_bonjourBrowser = browser;
        nw_browser_set_queue(browser, GetCastSessionQueue());

        nw_browser_set_browse_results_changed_handler(browser, ^(nw_browse_result_t old_result,
                                                                 nw_browse_result_t new_result,
                                                                 bool batch_complete) {
            (void)batch_complete;
            const nw_browse_result_change_t change = nw_browse_result_get_changes(old_result, new_result);
            if ((change & nw_browse_result_change_result_removed) && old_result && !new_result) {
                nw_endpoint_t ep = nw_browse_result_copy_endpoint(old_result);
                if (ep && nw_endpoint_get_type(ep) == nw_endpoint_type_bonjour_service) {
                    const char* sname = nw_endpoint_get_bonjour_service_name(ep);
                    if (sname) {
                        std::string key(sname);
                        {
                            std::lock_guard<std::mutex> lock(g_discoveryMutex);
                            g_discoveredMap.erase(key);
                        }
                        NSString *nsKey = [NSString stringWithUTF8String:sname];
                        dispatch_async(dispatch_get_main_queue(), ^{
                            KronosCastBonjourResolver *r = g_resolvers[nsKey];
                            if (r) {
                                [r stop];
                                [g_resolvers removeObjectForKey:nsKey];
                            }
                        });
                    }
                }
                return;
            }

            if (!new_result) return;
            nw_endpoint_t ep = nw_browse_result_copy_endpoint(new_result);
            if (!ep || nw_endpoint_get_type(ep) != nw_endpoint_type_bonjour_service) return;

            const char* sname = nw_endpoint_get_bonjour_service_name(ep);
            const char* sdom  = nw_endpoint_get_bonjour_service_domain(ep);
            if (!sname || sname[0] == '\0') return;

            std::string key(sname);
            std::string friendly(sname);

            nw_txt_record_t txt = nw_browse_result_copy_txt_record_object(new_result);
            if (txt) {
                std::string *friendlyPtr = &friendly;
                nw_txt_record_access_key(txt, "fn", ^bool(const char* txtKey,
                                                          nw_txt_record_find_key_t found,
                                                          const uint8_t* val,
                                                          size_t valLen) {
                    (void)txtKey;
                    if (found == nw_txt_record_find_key_non_empty_value && val && valLen > 0) {
                        friendlyPtr->assign(reinterpret_cast<const char*>(val), valLen);
                    }
                    return true;
                });
            }

            UpsertDiscoveredDevice(key, friendly, "", 8009u, KRONOS_CAST_BACKEND_CHROMECAST, false);

            NSString *nsName = [NSString stringWithUTF8String:sname];
            NSString *nsDom  = sdom ? [NSString stringWithUTF8String:sdom] : @"local.";
            NSString *nsFriendly = [NSString stringWithUTF8String:friendly.c_str()];
            dispatch_async(dispatch_get_main_queue(), ^{
                if (!g_isScanning.load(std::memory_order_acquire)) return;
                if (!g_resolvers) {
                    g_resolvers = [[NSMutableDictionary alloc] init];
                }
                KronosCastBonjourResolver *existing = g_resolvers[nsName];
                if (existing) {
                    [existing stop];
                }
                KronosCastBonjourResolver *resolver =
                    [[KronosCastBonjourResolver alloc] initWithServiceName:nsName
                                                                    domain:nsDom
                                                          fallbackFriendly:nsFriendly];
                g_resolvers[nsName] = resolver;
                [resolver start];
            });
        });

        nw_browser_start(browser);
    });
}

void KronosCastStopDiscovery(void) {
    if (!g_isScanning.exchange(false, std::memory_order_acq_rel)) {
        return;
    }
    CastLog("Stopping mDNS discovery");

    dispatch_async(GetCastSessionQueue(), ^{
        if (g_bonjourBrowser) {
            nw_browser_cancel(g_bonjourBrowser);
            g_bonjourBrowser = nil;
        }
    });
    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_resolvers) {
            for (KronosCastBonjourResolver *r in g_resolvers.allValues) {
                [r stop];
            }
            [g_resolvers removeAllObjects];
        }
    });
}

int KronosCastGetDiscoveredDevices(KronosCastDeviceInfo* outDevices, int maxCount) {
    if (!outDevices || maxCount <= 0) return 0;
    std::lock_guard<std::mutex> lock(g_discoveryMutex);
    std::vector<KronosCastDeviceInfo> list;
    list.reserve(g_discoveredMap.size());
    for (const auto& kv : g_discoveredMap) {
        list.push_back(kv.second);
    }
    std::sort(list.begin(), list.end(), [](const KronosCastDeviceInfo& a, const KronosCastDeviceInfo& b) {
        if (a.resolved != b.resolved) return a.resolved > b.resolved;
        return std::strcmp(a.name, b.name) < 0;
    });
    const int n = std::min<int>(static_cast<int>(list.size()), maxCount);
    for (int i = 0; i < n; ++i) {
        outDevices[i] = list[static_cast<size_t>(i)];
    }
    return n;
}

bool KronosCastConnectToDevice(const char* deviceId) {
    if (!deviceId || deviceId[0] == '\0') return false;
    KronosCastDeviceInfo target{};
    bool found = false;
    {
        std::lock_guard<std::mutex> lock(g_discoveryMutex);
        auto it = g_discoveredMap.find(deviceId);
        if (it != g_discoveredMap.end()) {
            target = it->second;
            found = true;
        }
    }
    if (!found) {
        CastLog("ERROR: Connect requested for unknown deviceId='%s'", deviceId);
        return false;
    }
    if (!target.resolved || target.ip[0] == '\0') {
        SetCastState(KRONOS_CAST_STATE_ERROR, "Resolving TV address... please tap again.");
        return false;
    }
    if (target.backend != KRONOS_CAST_BACKEND_CHROMECAST) {
        SetCastState(KRONOS_CAST_STATE_ERROR, "Receiver protocol not yet enabled.");
        return false;
    }

    dispatch_async(GetCastSessionQueue(), ^{
        StartChromecastSessionOnQueue(target);
    });
    return true;
}

void KronosCastDisconnect(void) {
    const bool wasActive = g_castStreaming.load(std::memory_order_acquire);
    KronosCastState curState = KRONOS_CAST_STATE_IDLE;
    {
        std::lock_guard<std::mutex> lock(g_statusMutex);
        curState = g_state;
    }
    if (!wasActive && curState == KRONOS_CAST_STATE_IDLE) {
        return;
    }
    CastLog("Disconnect requested by user/lifecycle");
    dispatch_async(GetCastSessionQueue(), ^{
        TeardownSessionOnQueue(true, KRONOS_CAST_STATE_IDLE, "");
    });
}

bool KronosCastIsStreaming(void) {
    return g_castStreaming.load(std::memory_order_acquire);
}

void KronosCastGetStatusSnapshot(KronosCastStatusSnapshot* outSnap) {
    if (!outSnap) return;
    std::memset(outSnap, 0, sizeof(*outSnap));
    std::lock_guard<std::mutex> lock(g_statusMutex);
    outSnap->state = static_cast<int>(g_state);
    outSnap->activeBackend = static_cast<int>(g_activeBackend);
    std::snprintf(outSnap->activeDeviceId, sizeof(outSnap->activeDeviceId), "%s", g_activeDeviceId.c_str());
    std::snprintf(outSnap->activeDeviceName, sizeof(outSnap->activeDeviceName), "%s", g_activeDeviceName.c_str());
    std::snprintf(outSnap->activeDeviceIp, sizeof(outSnap->activeDeviceIp), "%s", g_activeDeviceIp.c_str());
    std::snprintf(outSnap->errorMessage, sizeof(outSnap->errorMessage), "%s", g_lastError.c_str());
    outSnap->isScanning = g_isScanning.load(std::memory_order_acquire);
    outSnap->isStreaming = g_castStreaming.load(std::memory_order_acquire);
}

void KronosCastSetStateCallback(KronosCastStateCallback cb) {
    g_stateCallback.store(cb, std::memory_order_release);
}

void KronosCastLogUI(const char* message) {
    if (!message || message[0] == '\0') return;
    CastLog("[CastUI] %s", message);
}

bool KronosCastIsAudioStreaming(void) {
    return g_castAudioStreaming.load(std::memory_order_acquire);
}

void KronosCastSubmitAudioPCM(const float* interleavedStereo, size_t numFrames, uint32_t sampleRate) {
    // Strictly lock-free, zero heap allocation, zero syscalls — 100% safe on real-time audio thread!
    if (!g_castAudioStreaming.load(std::memory_order_acquire) || !interleavedStereo || numFrames == 0u) {
        return;
    }
    if (sampleRate != 0u && sampleRate != kCastAudioSampleRate) {
        return;
    }
    const uint32_t r = g_audioSpscRing.readPos.load(std::memory_order_acquire);
    const uint32_t w = g_audioSpscRing.writePos.load(std::memory_order_relaxed);
    const uint32_t used = w - r;
    const uint32_t freeFrames = (used < kAudioSpscCapacityFrames) ? (kAudioSpscCapacityFrames - used) : 0u;
    const uint32_t toWrite = static_cast<uint32_t>(std::min<size_t>(numFrames, static_cast<size_t>(freeFrames)));
    if (toWrite == 0u) return;

    const uint32_t mask = kAudioSpscCapacityFrames - 1u;
    for (uint32_t i = 0u; i < toWrite; ++i) {
        const uint32_t dstIdx = ((w + i) & mask) * 2u;
        float l = interleavedStereo[i * 2u + 0u];
        float rv = interleavedStereo[i * 2u + 1u];
        if (!std::isfinite(l)) l = 0.0f;
        if (!std::isfinite(rv)) rv = 0.0f;
        g_audioSpscRing.samples[dstIdx + 0u] = std::max(-1.0f, std::min(1.0f, l));
        g_audioSpscRing.samples[dstIdx + 1u] = std::max(-1.0f, std::min(1.0f, rv));
    }
    g_audioSpscRing.writePos.store(w + toWrite, std::memory_order_release);
}

void KronosCastCaptureMetalFrame(void* commandBufferMtl,
                                 void* sceneColorTexMtl,
                                 void* uiOverlayTexMtl,
                                 float gamma) {
    // ZERO idle overhead: immediate single atomic load when not streaming!
    if (!g_castStreaming.load(std::memory_order_acquire)) return;
    if (!commandBufferMtl || !sceneColorTexMtl) return;

    // Pace capture cleanly to 60 Hz (~15.2ms floor to avoid 120Hz FrameGen doubling)
    const uint64_t nowUs = CastMonotonicUs();
    const uint64_t prevUs = g_lastCaptureUs.load(std::memory_order_relaxed);
    if (prevUs != 0ULL && (nowUs - prevUs) < 15200ULL) return;

    // Non-blocking 3-surface pool guard: NEVER stall Plume render thread!
    if (g_inFlightCaptures.load(std::memory_order_acquire) >= static_cast<int>(kCastPoolSlots)) {
        return;
    }

    // Hard in-flight unacked window cap (kMaxUnackedFrames = 24 << 127):
    // Mathematically prevents 8-bit Cast wire frameId wrap-around / AES-128-CTR desync!
    if (CastCurrentInFlightFrames() >= kMaxUnackedFrames) {
        g_statsDroppedCapAtomic.fetch_add(1u, std::memory_order_relaxed);
        g_abrBackpressureInSec.store(true, std::memory_order_relaxed);
        return;
    }

    @autoreleasepool {
        id<MTLCommandBuffer> cmdBuf = (__bridge id<MTLCommandBuffer>)commandBufferMtl;
        id<MTLTexture> sceneTex = (__bridge id<MTLTexture>)sceneColorTexMtl;
        id<MTLTexture> uiTex = uiOverlayTexMtl ? (__bridge id<MTLTexture>)uiOverlayTexMtl : nil;
        id<MTLDevice> dev = cmdBuf.device;
        if (!dev) return;

        CVPixelBufferRef pixelBuf = nullptr;
        CVMetalTextureRef cvMtlTex = nullptr;
        id<MTLRenderPipelineState> pso = nil;
        {
            std::lock_guard<std::mutex> lock(g_captureMutex);
            if (!EnsureCaptureResourcesLocked(dev)) return;
            if (CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, g_pixelBufferPool, &pixelBuf) != kCVReturnSuccess || !pixelBuf) {
                return;
            }
            CVReturn cvr = CVMetalTextureCacheCreateTextureFromImage(
                kCFAllocatorDefault,
                g_metalTexCache,
                pixelBuf,
                nullptr,
                MTLPixelFormatBGRA8Unorm,
                kCastWidth,
                kCastHeight,
                0,
                &cvMtlTex);
            if (cvr != kCVReturnSuccess || !cvMtlTex) {
                CVPixelBufferRelease(pixelBuf);
                return;
            }
            pso = g_mtlPSO;
        }

        id<MTLTexture> dstTex = CVMetalTextureGetTexture(cvMtlTex);
        if (!dstTex || !pso) {
            CFRelease(cvMtlTex);
            CVPixelBufferRelease(pixelBuf);
            return;
        }

        MTLRenderPassDescriptor *rpd = [MTLRenderPassDescriptor renderPassDescriptor];
        rpd.colorAttachments[0].texture = dstTex;
        rpd.colorAttachments[0].loadAction = MTLLoadActionDontCare;
        rpd.colorAttachments[0].storeAction = MTLStoreActionStore;

        id<MTLRenderCommandEncoder> enc = [cmdBuf renderCommandEncoderWithDescriptor:rpd];
        if (!enc) {
            CFRelease(cvMtlTex);
            CVPixelBufferRelease(pixelBuf);
            return;
        }

        struct CastUniforms {
            float gamma;
            uint32_t hasUi;
            float scaleX;
            float scaleY;
        } u{};
        u.gamma = (gamma > 0.05f && gamma < 6.0f) ? gamma : 1.0f;
        u.hasUi = (uiTex != nil) ? 1u : 0u;
        // Preserve aspect ratio cleanly inside 1280x720 16:9 frame
        const float srcAspect = (sceneTex.height > 0)
            ? (static_cast<float>(sceneTex.width) / static_cast<float>(sceneTex.height))
            : (16.0f / 9.0f);
        const float dstAspect = static_cast<float>(kCastWidth) / static_cast<float>(kCastHeight);
        if (srcAspect > dstAspect * 1.02f) {
            u.scaleX = 1.0f;
            u.scaleY = dstAspect / srcAspect;
        } else if (srcAspect < dstAspect * 0.98f) {
            u.scaleX = srcAspect / dstAspect;
            u.scaleY = 1.0f;
        } else {
            u.scaleX = 1.0f;
            u.scaleY = 1.0f;
        }

        [enc setRenderPipelineState:pso];
        [enc setViewport:(MTLViewport){ 0.0, 0.0, static_cast<double>(kCastWidth), static_cast<double>(kCastHeight), 0.0, 1.0 }];
        [enc setFragmentTexture:sceneTex atIndex:0];
        [enc setFragmentTexture:(uiTex ? uiTex : sceneTex) atIndex:1];
        [enc setFragmentBytes:&u length:sizeof(u) atIndex:0];
        [enc drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
        [enc endEncoding];

        g_lastCaptureUs.store(nowUs, std::memory_order_relaxed);
        g_inFlightCaptures.fetch_add(1, std::memory_order_acq_rel);

        const uint32_t srcTexW = static_cast<uint32_t>(sceneTex.width);
        const uint32_t srcTexH = static_cast<uint32_t>(sceneTex.height);
        const uint64_t ptsUs = nowUs - g_streamStartUs.load(std::memory_order_relaxed);
        [cmdBuf addCompletedHandler:^(id<MTLCommandBuffer> completedBuf) {
            const BOOL gpuCompleted = (completedBuf.status == MTLCommandBufferStatusCompleted);
            dispatch_async(GetCastEncodeQueue(), ^{
                if (gpuCompleted && g_castStreaming.load(std::memory_order_acquire)) {
                    // Re-verify unacked window cap right before VideoToolbox submission (do NOT advance frameId)
                    if (CastCurrentInFlightFrames() >= kMaxUnackedFrames) {
                        g_statsDroppedCapAtomic.fetch_add(1u, std::memory_order_relaxed);
                        g_abrBackpressureInSec.store(true, std::memory_order_relaxed);
                    } else {
                        VTCompressionSessionRef vt = nullptr;
                        {
                            std::lock_guard<std::mutex> lock(g_captureMutex);
                            vt = g_vtSession;
                            if (vt) CFRetain(vt);
                        }
                        if (vt) {
                            const uint32_t capIdx = g_captureSeq.fetch_add(1u, std::memory_order_acq_rel);
                            const uint32_t sentFrames = g_sentFrameCountAtomic.load(std::memory_order_relaxed);
                            CastCaptureProbeResult probe{};
                            probe.srcW = srcTexW;
                            probe.srcH = srcTexH;
                            // Lightweight 16-point luma + top/bottom 4% edge-to-edge 16:9 verification probe on frame 0 & frame 60
                            if (capIdx <= 2u || capIdx == 60u || (sentFrames >= 59u && sentFrames <= 61u)) {
                                if (CVPixelBufferLockBaseAddress(pixelBuf, kCVPixelBufferLock_ReadOnly) == kCVReturnSuccess) {
                                    const uint8_t* base = reinterpret_cast<const uint8_t*>(CVPixelBufferGetBaseAddress(pixelBuf));
                                    const size_t w = CVPixelBufferGetWidth(pixelBuf);
                                    const size_t h = CVPixelBufferGetHeight(pixelBuf);
                                    const size_t bpr = CVPixelBufferGetBytesPerRow(pixelBuf);
                                    if (base && w >= 8u && h >= 8u && bpr >= w * 4u) {
                                        int nonZero = 0;
                                        uint32_t lumaSum = 0;
                                        for (size_t r = 0; r < 4u; ++r) {
                                            const size_t py = (h * (2u * r + 1u)) / 8u;
                                            const uint8_t* row = base + py * bpr;
                                            for (size_t c = 0; c < 4u; ++c) {
                                                const size_t px = (w * (2u * c + 1u)) / 8u;
                                                const uint8_t b = row[px * 4u + 0u];
                                                const uint8_t g = row[px * 4u + 1u];
                                                const uint8_t rv = row[px * 4u + 2u];
                                                if ((rv | g | b) != 0u) nonZero++;
                                                lumaSum += (29u * static_cast<uint32_t>(b) +
                                                            150u * static_cast<uint32_t>(g) +
                                                            77u * static_cast<uint32_t>(rv)) >> 8;
                                            }
                                        }
                                        int topRowNZ = 0;
                                        int botRowNZ = 0;
                                        const size_t pyTop = std::max<size_t>(1u, (h * 2u) / 100u);
                                        const size_t pyBot = std::min<size_t>(h - 1u, (h * 98u) / 100u);
                                        const uint8_t* topRow = base + pyTop * bpr;
                                        const uint8_t* botRow = base + pyBot * bpr;
                                        for (size_t c = 0; c < 4u; ++c) {
                                            const size_t px = (w * (2u * c + 1u)) / 8u;
                                            if ((topRow[px * 4u + 0u] | topRow[px * 4u + 1u] | topRow[px * 4u + 2u]) != 0u) topRowNZ++;
                                            if ((botRow[px * 4u + 0u] | botRow[px * 4u + 1u] | botRow[px * 4u + 2u]) != 0u) botRowNZ++;
                                        }
                                        probe.valid = true;
                                        probe.nonZero = nonZero;
                                        probe.avgLuma = lumaSum / 16u;
                                        probe.topRowNZ = topRowNZ;
                                        probe.botRowNZ = botRowNZ;
                                    }
                                    CVPixelBufferUnlockBaseAddress(pixelBuf, kCVPixelBufferLock_ReadOnly);
                                }
                            }

                            const int64_t pts90k = static_cast<int64_t>((ptsUs * 90ULL) / 1000ULL);
                            const CMTime pts = CMTimeMake(pts90k, 90000);
                            const CMTime dur = CMTimeMake(1500, 90000); // 1/60s

                            // Guarantee true periodic IDR keyframes every 60 frames (in addition to frame 0 & PLI)
                            const uint32_t sinceIdr = g_submittedSinceIdr.load(std::memory_order_relaxed);
                            const bool forceIdr = g_forceNextKeyframe.exchange(false, std::memory_order_acq_rel) ||
                                                  (capIdx == 0u) ||
                                                  (sinceIdr >= 60u);
                            CFDictionaryRef frameProps = nullptr;
                            if (forceIdr) {
                                g_submittedSinceIdr.store(1u, std::memory_order_relaxed);
                                const void* keys[1] = { kVTEncodeFrameOptionKey_ForceKeyFrame };
                                const void* vals[1] = { kCFBooleanTrue };
                                frameProps = CFDictionaryCreate(kCFAllocatorDefault, keys, vals, 1,
                                                                &kCFTypeDictionaryKeyCallBacks,
                                                                &kCFTypeDictionaryValueCallBacks);
                            } else {
                                g_submittedSinceIdr.fetch_add(1u, std::memory_order_relaxed);
                            }
                            const size_t metaSlot = static_cast<size_t>(capIdx) % kCastMetaRingSize;
                            g_encodeMetaRing[metaSlot].submitUs = CastMonotonicUs();
                            g_encodeMetaRing[metaSlot].probe = probe;
                            std::atomic_thread_fence(std::memory_order_release);

                            VTCompressionSessionEncodeFrame(
                                vt,
                                pixelBuf,
                                pts,
                                dur,
                                frameProps,
                                reinterpret_cast<void*>(static_cast<uintptr_t>(metaSlot)),
                                nullptr);
                            if (frameProps) CFRelease(frameProps);
                            CFRelease(vt);
                        }
                    }
                }
                CFRelease(cvMtlTex);
                CVPixelBufferRelease(pixelBuf);
                g_inFlightCaptures.fetch_sub(1, std::memory_order_acq_rel);
            });
        }];
    }
}

} // extern "C"
