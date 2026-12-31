// Clean-room Modular Wireless TV Cast Bridge for KronosiOS v1.1.0
// Step 1: 100% Free Native Chromecast Ultra (built-in 0F5096E8 mirroring receiver)
//         with modular backend hooks ready for Fire TV / Web Browser in Step 2.
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum KronosCastBackend {
    KRONOS_CAST_BACKEND_CHROMECAST = 0, // Native mDNS (_googlecast._tcp) + Cast v2 TLS + 0F5096E8 + Cast RTP
    KRONOS_CAST_BACKEND_FIRETV     = 1, // Reserved extension hook (Step 2)
    KRONOS_CAST_BACKEND_WEBBROWSER = 2  // Reserved extension hook (Step 2)
} KronosCastBackend;

typedef enum KronosCastState {
    KRONOS_CAST_STATE_IDLE        = 0,
    KRONOS_CAST_STATE_CONNECTING  = 1,
    KRONOS_CAST_STATE_LAUNCHING   = 2,
    KRONOS_CAST_STATE_NEGOTIATING = 3,
    KRONOS_CAST_STATE_STREAMING   = 4,
    KRONOS_CAST_STATE_ERROR       = 5
} KronosCastState;

typedef struct KronosCastDeviceInfo {
    char id[128];       // Stable unique receiver identifier (Bonjour service name / TXT id)
    char name[128];     // User-facing TV/receiver friendly name (TXT "fn" or service name)
    char ip[64];        // Resolved IPv4 address string
    uint16_t port;      // Control port (8009 for Chromecast)
    int backend;        // KronosCastBackend
    char badge[24];     // Subtle UI badge label (e.g. "Cast")
    bool resolved;      // True once IPv4 + port have been resolved
} KronosCastDeviceInfo;

typedef struct KronosCastStatusSnapshot {
    int state;                  // KronosCastState
    int activeBackend;          // KronosCastBackend
    char activeDeviceId[128];
    char activeDeviceName[128];
    char activeDeviceIp[64];
    char errorMessage[192];
    bool isScanning;
    bool isStreaming;
} KronosCastStatusSnapshot;

typedef void (*KronosCastStateCallback)(int state, const char* deviceName);

// Discovery lifecycle (STRICT: active ONLY while the Wireless TV Cast modal is open)
void KronosCastStartDiscovery(void);
void KronosCastStopDiscovery(void);
int  KronosCastGetDiscoveredDevices(KronosCastDeviceInfo* outDevices, int maxCount);

// Connection & session lifecycle
bool KronosCastConnectToDevice(const char* deviceId);
void KronosCastDisconnect(void);
bool KronosCastIsStreaming(void);
void KronosCastGetStatusSnapshot(KronosCastStatusSnapshot* outSnap);
void KronosCastSetStateCallback(KronosCastStateCallback cb);
void KronosCastLogUI(const char* message);

// Zero-copy Metal present capture hook (100% no-op when !KronosCastIsStreaming())
void KronosCastCaptureMetalFrame(void* commandBufferMtl,
                                 void* sceneColorTexMtl,
                                 void* uiOverlayTexMtl,
                                 float gamma);

// Lock-free real-time PCM audio tap & local speaker mute query (100% no-op when !KronosCastIsAudioStreaming())
bool KronosCastIsAudioStreaming(void);
void KronosCastSubmitAudioPCM(const float* interleavedStereo, size_t numFrames, uint32_t sampleRate);

#ifdef __cplusplus
}
#endif
