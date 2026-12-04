// Clean-room Local 2P LAN Server (HTTP + WebSocket + Live MJPEG Video Stream) for KronosiOS
#pragma once

#include <cstddef>
#include <cstdint>
#include <ios_virtual_controller.h>

#ifdef __cplusplus
extern "C" {
#endif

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

// Registers UIKit callback (always invoked on main thread) for Pairing <-> Connected <-> Video updates
void MarathonIOS_P2SetStateCallback(MarathonP2StateCallback cb);

// Verifies listener health on foreground resume and restarts seamlessly if suspended by iOS
void MarathonIOS_P2EnsureAlive(void);

// Keeps local server alive briefly (~25s) while user switches to Messages/WhatsApp to paste the link
void MarathonIOS_P2SetAppInBackground(bool inBackground);

// Returns true ONLY when at least one browser client is actively receiving /stream.mjpg (zero overhead when false)
bool MarathonIOS_P2NeedsVideoCapture(void);

// GPU-accelerated asynchronous 640x360 Metal downscale capture (zero GPU wait; JPEG encoded on E-cores)
void MarathonIOS_P2CaptureMetalFrame(void* commandBufferMtl,
                                     void* sceneColorTexMtl,
                                     void* uiOverlayTexMtl,
                                     float gamma);

#ifdef __cplusplus
}
#endif
