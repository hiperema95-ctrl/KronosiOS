// Clean-room Sonic '06 Action-Gauge Virtual Controller, Lifecycle, Hardware Auto-Config & Diagnostics bridge for iOS
#pragma once

#include <cstddef>
#include <cstdint>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum MarathonIOSCharacterTheme {
    MARATHON_THEME_SONIC  = 0, // Electric Cobalt Blue & Crisp White
    MARATHON_THEME_SHADOW = 1, // Chaos Crimson Red & Obsidian Black
    MARATHON_THEME_SILVER = 2  // Psychokinetic Pure White & Bright Cyan
} MarathonIOSCharacterTheme;

typedef enum MarathonIOSHUDCharacter {
    MARATHON_HUD_CHAR_NONE     = -1,
    MARATHON_HUD_CHAR_SONIC    = 0,
    MARATHON_HUD_CHAR_SHADOW   = 1,
    MARATHON_HUD_CHAR_SILVER   = 2,
    MARATHON_HUD_CHAR_TAILS    = 3,
    MARATHON_HUD_CHAR_AMY      = 4,
    MARATHON_HUD_CHAR_KNUCKLES = 5,
    MARATHON_HUD_CHAR_OMEGA    = 6,
    MARATHON_HUD_CHAR_ROUGE    = 7,
    MARATHON_HUD_CHAR_BLAZE    = 8
} MarathonIOSHUDCharacter;

typedef struct MarathonTouchGamepadState {
    uint32_t buttons;     // XAMINPUT_GAMEPAD_* bitmask
    uint8_t leftTrigger;  // 0..255
    uint8_t rightTrigger; // 0..255
    int16_t thumbLX;      // -32768..32767
    int16_t thumbLY;      // -32768..32767
    int16_t thumbRX;      // -32768..32767
    int16_t thumbRY;      // -32768..32767
} MarathonTouchGamepadState;

typedef struct MarathonIOSHardwareProfile {
    int tier;                  // 0 = Compact (<=4GB), 1 = Mid (6GB), 2 = 60Hz Flagship (>=8GB), 3 = ProMotion 120Hz Flagship (iPhone 15 Pro/16 Pro, M-series iPad Pro)
    int maxRefreshHz;          // 60 or 120 (ProMotion)
    int recommendedFps;        // 60 (base simulation locked 1x speed)
    float screenScale;         // Native Retina scale (e.g. 2.0 or 3.0)
    float recommendedResScale; // Optimal mobile ResolutionScale for crisp visuals + locked 60 FPS
    int recommendedAA;         // 0 = Off, 1 = MSAA2x
    int recommendedShadowRes;  // 0 = x512, 1 = x1024
    int recommendedReflection; // 0 = Eighth, 1 = Quarter
    int recommendedRadialBlur; // 0 = Off, 1 = Original
    int recommendedAF;         // 2 or 4
    uint32_t ramMiB;           // Total physical RAM in MiB
    bool isPad;                // True on iPad
    int gpuFamily;             // Apple GPU family (6=A13, 7=A14/M1, 8=A15/A16/M2, 9=A17/A18/M3/M4)
    bool supports120Hz;        // True only when screen is 120Hz ProMotion AND GPU/RAM can sustain 120 FPS FG
    bool supportsBC;           // True when MTLDevice supports hardware BC1-BC7 texture decompression
} MarathonIOSHardwareProfile;

typedef enum MarathonSpatialAudioMode {
    MARATHON_AUDIO_3D_OFF            = 0, // Standard native Stereo / Surround downmix
    MARATHON_AUDIO_3D_AUTO           = 1, // Auto-detect output route (iPhone Speakers / TV Speakers / Headphones)
    MARATHON_AUDIO_3D_PHONE_SPEAKERS = 2, // Near-field binaural HRTF + Transaural XTC for iPhone stereo speakers
    MARATHON_AUDIO_3D_TV_SPEAKERS    = 3, // Living-room binaural HRTF + Transaural XTC for any 2ch/HDMI/AirPlay TV
    MARATHON_AUDIO_3D_HEADPHONES     = 4  // Pure binaural 5.1 HRTF + studio early reflections for headphones
} MarathonSpatialAudioMode;

typedef enum MarathonIOSInputDevice {
    MARATHON_INPUT_TOUCH          = 0, // Touch is P1 (Xbox icons); any connected physical controller automatically becomes P2
    MARATHON_INPUT_KEYBOARD_MOUSE = 1, // Hardware Keyboard & Mouse is P1 (KB+M icons)
    MARATHON_INPUT_XBOX           = 2, // Xbox Controller is P1 (Xbox icons)
    MARATHON_INPUT_PS             = 3, // PS Controller is P1 (PS icons)
    MARATHON_INPUT_GENERIC        = 4  // Generic Controller is P1 (custom button mapping or Xbox fallback)
} MarathonIOSInputDevice;

typedef enum MarathonIOSControllerStyle {
    MARATHON_CTRL_STYLE_XBOX    = 0,
    MARATHON_CTRL_STYLE_PS      = 1,
    MARATHON_CTRL_STYLE_KBM     = 2,
    MARATHON_CTRL_STYLE_GENERIC = 3
} MarathonIOSControllerStyle;

typedef enum MarathonIOSContextRTMode {
    MARATHON_CTX_RT_NONE          = 0, // Hidden: non-applicable character/form, menus, cutscenes, loading
    MARATHON_CTX_RT_SILVER_PK     = 1, // Normal Silver (Psychokinesis hold)
    MARATHON_CTX_RT_SOLARIS_SUPER = 2, // Solaris final boss (Super Sonic / Super Shadow / Super Silver)
    MARATHON_CTX_RT_ELISE_SHIELD  = 3  // Sonic carrying Elise (princess.lua Flame Shield)
} MarathonIOSContextRTMode;

void MarathonIOS_AttachVirtualController(void* sdlWindowPtr);
void MarathonIOS_SetVirtualControllerVisible(bool visible);
void MarathonIOS_SetCharacterTheme(int theme);
void MarathonIOS_SetHUDCharacter(int hudCharId);
void MarathonIOS_SetPlayerCharacterTheme(uint32_t playerIndex, int theme);
void MarathonIOS_SetPlayerHUDCharacter(uint32_t playerIndex, int hudCharId);
void MarathonIOS_SetContextualRTMode(int mode, uint32_t actorIdentityHash);
void MarathonIOS_UpdateContextGaugeState(bool validGauge, bool isEmpty, bool fellToEmpty);
void MarathonIOS_GetVirtualControllerState(MarathonTouchGamepadState* outState);
void MarathonIOS_TriggerHapticRumble(uint16_t lowFreqMotor, uint16_t highFreqMotor);
void MarathonIOS_ResetVirtualControllerInputs(void);
void MarathonIOS_GetFPSOverlayAnchorPoints(float* outWinX, float* outWinY);
bool MarathonIOS_HasPhysicalController(void);
int MarathonIOS_GetPhysicalControllerCount(void);
bool MarathonIOS_HasKeyboardOrMouse(void);
void MarathonIOS_SetInputDevice(int device);
int MarathonIOS_GetInputDevice(void);
void MarathonIOS_SetMouseSensitivity(float sensitivity);
bool MarathonIOS_HasPhysicalPlayer(uint32_t playerIndex);
bool MarathonIOS_GetPhysicalPlayerState(uint32_t playerIndex, MarathonTouchGamepadState* outState);
int MarathonIOS_GetPlayerControllerStyle(uint32_t playerIndex);
void MarathonIOS_SetPhysicalPlayerRumble(uint32_t playerIndex, uint16_t lowFreqMotor, uint16_t highFreqMotor);
void MarathonIOS_OpenGenericButtonMapper(void);
bool MarathonIOS_IsGenericButtonMapperOpen(void);
bool MarathonIOS_HasCustomGenericButtonMap(void);
void MarathonIOS_ResetGenericButtonMap(void);
void MarathonIOS_OpenWirelessCastModal(void);
bool MarathonIOS_IsWirelessCastModalOpen(void);

// On-device diagnostics, lifecycle pause/resume, ProMotion 120Hz LTPO driver, Thermal Guardian, 3D Audio & hardware auto-config (ios/os/ios_platform.mm)
void MarathonIOS_LogLine(const char* tag, const char* msg);
void MarathonIOS_PerfLogWriteRaw(const char* line);
void MarathonIOS_Heartbeat(const char* phase);
void MarathonIOS_RenderHeartbeat(const char* phase);
typedef enum MarathonIOSMetalParkReason {
    MARATHON_PARK_LIFECYCLE      = (1u << 0),
    MARATHON_PARK_TV_HANDOFF     = (1u << 1),
    MARATHON_PARK_DUO_TRANSITION = (1u << 2)
} MarathonIOSMetalParkReason;

bool MarathonIOS_IsAppSuspended(void);
bool MarathonIOS_IsAppInBackground(void);
void MarathonIOS_SetAppSuspended(bool suspended);
void MarathonIOS_WaitUntilActive(void);
bool MarathonIOS_IsMainThread(void);
void MarathonIOS_PumpMainRunLoopSlice(double maxSeconds);
void MarathonIOS_WakeMainRunLoop(void);
void MarathonIOS_OnViewWillTransitionComplete(float widthPt, float heightPt);
void MarathonIOS_SetMetalParkReason(uint32_t reasonMask, bool parked);
uint32_t MarathonIOS_GetMetalParkMask(void);
bool MarathonIOS_TryRecoverStaleMetalPark(void);
void MarathonIOS_VideoParkForDisplaySwap(bool park);
void MarathonIOS_RenderThreadEnter(void);
void MarathonIOS_RenderThreadLeave(void);
void MarathonIOS_RequestSwapChainResync(void);
bool MarathonIOS_ConsumeSwapChainResync(void);
bool MarathonIOS_IsTVModeActive(void);
void MarathonIOS_SetTVModeActive(bool active);
int MarathonIOS_GetTVControllerOverride(void);
void MarathonIOS_SetSpatialAudioMode(int mode);
int MarathonIOS_GetSpatialAudioMode(void);
int MarathonIOS_GetActiveSpatialAudioProfile(void);
bool MarathonIOS_ProcessXAudioFrame(const float* in6chPlanar,
                                    uint32_t frameCount,
                                    float* outStereoInterleaved);
typedef struct MarathonIOSPlayerHapticsSnapshot {
    int32_t stateId;           // Sonicteam::Player::State::State_* (-1 when unavailable)
    uint32_t animId;           // ICommonContext::m_AnimationID
    uint32_t postureFlags;     // Gravity::m_Flags (PostureControlFlags_*)
    float forwardSpeed;        // ICommonContext::m_LastVelocityForward
    float verticalSpeed;       // ICommonContext::m_LastVelocityVertical
    float gaugeFraction;       // 0.0..1.0 remaining Action Gauge (Silver Psychokinesis / Gems / Chaos / Flight)
    float maturityFraction;    // 0.0..1.0 Shadow Chaos Boost maturity gauge
    uint32_t ringCount;        // GameImp::PlayerData::RingCount
    uint8_t isTalkingOrLocked; // 1 during State_CommonTalk, GameState_Message, or OutOfControl
    uint8_t isInGameplay;      // 1 during active unpaused GameState_Stage
    uint8_t isSilverCharacter; // 1 for Silver / Super Silver (safe Player::Object identity)
    uint8_t reservedPad0;
} MarathonIOSPlayerHapticsSnapshot;

void MarathonIOS_SetControllerVibrationEnabled(bool enabled);
bool MarathonIOS_GetControllerVibrationEnabled(void);
void MarathonIOS_SetGameplayHapticsContext(bool inGameplay, bool inCutscene, bool pausedOrMenu);
void MarathonIOS_UpdatePlayerHapticsSnapshot(uint32_t playerIndex,
                                             const MarathonIOSPlayerHapticsSnapshot* snapshot);
void MarathonIOS_SetAudioHapticsMode(bool inGameplay, bool inCutscene);
void MarathonIOS_FeedAudioHaptics(const float* in6chPlanar, uint32_t frameCount);
void MarathonIOS_OnAudioHapticsPulse(float leftLow, float rightLow,
                                     float leftHigh, float rightHigh,
                                     float transientLeft, float transientRight,
                                     float transientSharpness);
void MarathonIOS_SetTargetFPS(int fps);
int MarathonIOS_GetTargetFPS(void);
int MarathonIOS_GetEffectiveTargetFPS(void);
int MarathonIOS_GetThermalState(void);
bool MarathonIOS_IsLowPowerModeEnabled(void);
void MarathonIOS_ApplyProMotionRefreshRate(int targetFps);
void MarathonIOS_GetHardwareProfile(MarathonIOSHardwareProfile* outProfile);

// 10-second compact anomaly diagnostic log recorder & AI-safe snapshot exporter (<= 12 KB)
void MarathonIOS_DiagSessionStart(void);
bool MarathonIOS_DiagSessionIsActive(void);
int MarathonIOS_DiagSessionRemainingSeconds(void);
bool MarathonIOS_DiagSessionStopAndExport(char* outFilePath, size_t outFilePathSize);
void MarathonIOS_AppendControllerDiagSummary(char* outBuf, size_t outBufSize);
void MarathonIOS_ResetTouchDiagCounters(void);
uint32_t MarathonIOS_GetTouchStickStaleResets(void);
double MarathonIOS_GetMainRunloopMaxStallMs(void);

// Runtime-safe iPhone Duo foldable hinge observer & automatic Seated split-deck mode (iOS 27.1+ dynamic ObjC runtime)
bool MarathonIOS_IsFoldableDevice(void);
bool MarathonIOS_IsDuoInnerDisplaySize(float widthPt, float heightPt);
bool MarathonIOS_ShouldAllowDuoPortraitForWindow(void* uiWindowPtr);
unsigned long MarathonIOS_GetAllowedInterfaceOrientationsForWindow(void* uiWindowPtr);
void MarathonIOS_InstallEarlyDuoHingeObserver(void* uiWindowPtr);
bool MarathonIOS_IsDuoSeatedModeActive(void);
bool MarathonIOS_GetDuoSeatedGameViewportRect(float* outX, float* outY, float* outW, float* outH);
void MarathonIOS_GetDuoHingeTelemetry(bool* outFoldable, int* outStatus, float* outAngleDeg, bool* outSeatedActive);

// Register 4GB guest memory arena base pointer for SA_SIGINFO signal crash diagnostics
void MarathonIOS_SetGuestMemoryBase(const void* basePtr);

// Track SDL GameWindow focus across AirPlay/HDMI TV Mode external display transitions
void MarathonIOS_SetSDLWindowFocused(bool focused);
bool MarathonIOS_IsSDLWindowFocused(void);

#ifdef __cplusplus
}
#endif
