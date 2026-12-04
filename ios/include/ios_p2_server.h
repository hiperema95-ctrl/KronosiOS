// Clean-room Local 2P LAN Server (HTTP + WebSocket + Live MJPEG Video Stream) for KronosiOS
#pragma once

#include <cstddef>
#include <cstdint>
#include <ios_virtual_controller.h>

#ifdef __cplusplus
extern "C" {
#endif

// Stream quality presets for Smartphone 2 live video (synced with System Settings & P2 Browser top bar)
enum MarathonIOSP2VideoQuality {
    MARATHON_P2_QUALITY_SMOOTH   = 0, // 480x270, q=0.42, ~40 FPS cap (best for Personal Hotspot)
    MARATHON_P2_QUALITY_BALANCED = 1, // 640x360, q=0.56, ~33 FPS cap (default)
    MARATHON_P2_QUALITY_HIGH     = 2  // 854x480, q=0.72, ~31 FPS cap (sharp HD over Wi-Fi)
};

// Detected Xbox 360 2-player split-screen layout on main render target
enum MarathonIOSP2SplitLayout {
    MARATHON_P2_SPLIT_NONE       = 0, // Single fullscreen / menus / pause / loading
    MARATHON_P2_SPLIT_HORIZONTAL = 1, // Top = P1 (Host), Bottom = P2 (Client)
    MARATHON_P2_SPLIT_VERTICAL   = 2  // Left = P1 (Host), Right = P2 (Client)
};

typedef void (*MarathonP2StateCallback)(bool serverRunning, bool p2Connected, const char* url, bool videoStreaming);

// Starts embedded HTTP + RFC 6455 WebSocket + MJPEG server on local Wi-Fi / Personal Hotspot (default port 8765)
bool MarathonIOS_P2StartServer(uint16_t preferredPort);

// Stops server, disconnects P2 clients, releases video capture textures, and clears P2 gamepad snapshot
void MarathonIOS_P2StopServer(void);

// Current server, WebSocket controller, and live video stream status
bool MarathonIOS_P2IsServerRunning(void);
bool MarathonIOS_P2IsConnected(void);
bool MarathonIOS_P2IsVideoStreaming(void);

// Writes current local URL (e.g. http://172.20.10.1:8765 or http://192.168.1.x:8765)
void MarathonIOS_P2GetURL(char* outBuf, size_t bufLen);

// Reads thread-safe Xbox 360 Player 2 gamepad state (called from HID::GetState for in_userIndex == 1)
bool MarathonIOS_P2GetState(MarathonTouchGamepadState* outState);

// Forwards Xbox 360 Player 2 rumble motors to Smartphone 2 via WebSocket
void MarathonIOS_P2SetRumble(uint16_t lowFreqMotor, uint16_t highFreqMotor);

// Syncs active Sonic / Shadow / Silver character theme to Smartphone 2 browser controller
void MarathonIOS_P2SetCharacterTheme(int theme);

// System setting: Dedicated Fullscreen 2P Screen (Host = P1 fullscreen, Client = P2 fullscreen; Smartphone Mode ONLY!)
void MarathonIOS_P2SetDedicatedScreenEnabled(bool enabled);
bool MarathonIOS_P2GetDedicatedScreenEnabled(void);

// Stream quality preset (0=Smooth/Hotspot, 1=Balanced, 2=High/Wi-Fi); synced bidirectionally with P2 browser
void MarathonIOS_P2SetVideoQuality(int quality);
int MarathonIOS_P2GetVideoQuality(void);

// Host TV Mode notification (when true: strictly disables video stream & Dedicated Split; forces P2 to Large Controller-Only)
void MarathonIOS_P2SetTVModeActive(bool tvMode);
bool MarathonIOS_P2IsTVModeLocked(void);

// Per-frame split-screen layout detected from Xbox 360 SetViewport commands (0=None, 1=Horizontal, 2=Vertical)
void MarathonIOS_P2SetDetectedSplitLayout(int layout);
int MarathonIOS_P2GetDetectedSplitLayout(void);

// Returns active split layout ONLY when Dedicated Screen is ON + Smartphone Mode (!TV) + P2 connected + split-screen active
int MarathonIOS_P2GetActiveSplitLayout(void);
bool MarathonIOS_P2IsDedicatedSplitActive(void);

// Registers UIKit callback (always invoked on main thread) for Pairing <-> Connected <-> Video updates
void MarathonIOS_P2SetStateCallback(MarathonP2StateCallback cb);

// Verifies listener health on foreground resume and restarts seamlessly if suspended by iOS
void MarathonIOS_P2EnsureAlive(void);

// Keeps local server alive briefly (~25s) while user switches to Messages/WhatsApp to paste the link
void MarathonIOS_P2SetAppInBackground(bool inBackground);

// Returns true ONLY when at least one browser client is actively receiving /stream.mjpg AND not in TV Mode
bool MarathonIOS_P2NeedsVideoCapture(void);

// GPU-accelerated asynchronous Metal downscale capture (zero GPU wait; JPEG encoded on E-cores)
void MarathonIOS_P2CaptureMetalFrame(void* commandBufferMtl,
                                     void* sceneColorTexMtl,
                                     void* uiOverlayTexMtl,
                                     float gamma);

#ifdef __cplusplus
}
#endif
