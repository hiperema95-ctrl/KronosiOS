// Native Apple MetalFX Upscaling (MTLFXTemporalScaler / MTLFXSpatialScaler)
// + Native MetalFX Frame Interpolation (MTLFXFrameInterpolator, iOS 26+ with safe fallback)
// + Dedicated MTLSharedEvent ProMotion 120Hz Frame Pacer for iPhone 16 Pro (A18 Pro)
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// MetalFX upscaling mode (mirrors Config::MetalFXUpscaling / EMetalFXUpscaling)
enum MarathonIOSMetalFXUpscaleMode {
    MARATHON_IOS_MFX_OFF = 0,       // Native bypass (direct gamma pass)
    MARATHON_IOS_MFX_TEMPORAL = 1,  // Apple MTLFXTemporalScaler (falls back to Spatial if unsupported)
    MARATHON_IOS_MFX_SPATIAL = 2    // Apple MTLFXSpatialScaler
};

// MetalFX Frame Generation toggle (mirrors Config::FrameGeneration / EFrameGeneration)
enum MarathonIOSFrameGenMode {
    MARATHON_IOS_FG_OFF = 0,        // Native base frames only
    MARATHON_IOS_FG_ON_2X = 1       // Native Apple MTLFXFrameInterpolator 2x (baseFpsLimit -> 2x output)
};

// High-level Performance Mode presets (mirrors Config::PerformanceMode / EPerformanceMode)
enum MarathonIOSPerformanceMode {
    MARATHON_IOS_PERF_NORMAL   = 0, // Real 60 FPS (temp can rise freely; dynamic scale protects 60.0 FPS)
    MARATHON_IOS_PERF_ECO      = 1, // Ultra-cool 60 FPS (aggressive scaling, keeps phone cool with zero drops)
    MARATHON_IOS_PERF_BOOST    = 2, // 120 FPS Cool via 60Hz sim + 2x FrameGen (60% scale, locked 120 FPS)
    MARATHON_IOS_PERF_ULTRA    = 3, // 120 FPS HD via 60Hz sim + 2x FrameGen (85% Retina + 100% internal, true 1x speed)
    MARATHON_IOS_PERF_ADVANCED = 4  // Full manual expert configuration
};

// Runtime configuration struct exposed to in-game Video Options & C++ callers
typedef struct MarathonIOSMetalFXConfig {
    bool upscalingEnabled;          // True when MTLFXTemporalScaler or MTLFXSpatialScaler is active
    int upscaleMode;                // MarathonIOSMetalFXUpscaleMode
    float renderScale;              // Internal 3D scene scale: 0.50 .. 1.00 (default 0.75)
    bool frameGenEnabled;           // Native Apple MTLFXFrameInterpolator 2x toggle
    int baseFpsLimit;               // Base engine render cap: 60 FPS (output 120 FPS with 2x FrameGen)
    float outputResolutionScale;    // Output swapchain scale relative to native display: 0.45 .. 1.00
} MarathonIOSMetalFXConfig;

// Per-frame input packet passed from MarathonRecomp/gpu/video.cpp (ExecuteCommandList)
// BEFORE Plume ends the frame command buffer, keeping CAMetalLayer.framebufferOnly = YES (AFBC enabled!)
typedef struct MarathonIOSMetalFXFrameInput {
    void* commandQueueMtl;          // id<MTLCommandQueue>
    void* metalLayerPtr;            // CAMetalLayer*
    void* commandBufferMtl;         // id<MTLCommandBuffer> (Plume frame command buffer, encoders flushed)
    void* sceneColorTexMtl;         // id<MTLTexture> (g_intermediaryBackBufferTexture, pure 3D scene, NO ImGui)
    void* depthTexMtl;              // id<MTLTexture> (g_depthStencil Depth32Float_Stencil8, optional)
    void* uiOverlayTexMtl;          // id<MTLTexture> (g_iosUiOverlayTexture premultiplied RGBA, optional)
    void* drawableTexMtl;           // id<MTLTexture> (CAMetalDrawable.texture, framebufferOnly = YES)
    uint32_t internalWidth;         // Internal 3D render resolution width (RenderResolution::GetInternalSize())
    uint32_t internalHeight;        // Internal 3D render resolution height
    uint32_t outputWidth;           // Swapchain drawable width
    uint32_t outputHeight;          // Swapchain drawable height
    int32_t viewportOffsetX;        // Letterbox / aspect-ratio viewport X offset on drawable
    int32_t viewportOffsetY;        // Letterbox / aspect-ratio viewport Y offset on drawable
    uint32_t viewportWidth;         // Active viewport width on drawable
    uint32_t viewportHeight;        // Active viewport height on drawable
    float gamma;                    // Config::Brightness inverse gamma value
    float deltaTimeSec;             // Frame delta time in seconds
    bool isLoading;                 // True on loading screens / transitions -> forces MetalFX reset = YES
    bool hasValidCameraMatrices;    // Optional: true if currViewProj & prevViewProj are populated
    bool cameraJitterApplied;       // True only if guest projection matrix was jittered with Halton offset
    float jitterOffsetX;            // Exact sub-pixel Halton X offset applied to projection (0 if unjittered)
    float jitterOffsetY;            // Exact sub-pixel Halton Y offset applied to projection (0 if unjittered)
    float currViewProj[16];         // Optional current frame column-major View-Projection matrix
    float prevViewProj[16];         // Optional previous frame column-major View-Projection matrix
    float sceneCropX;               // Optional normalized scene UV crop origin X (0.0 for full frame)
    float sceneCropY;               // Optional normalized scene UV crop origin Y (0.0 for full frame / P1 top half)
    float sceneCropW;               // Optional normalized scene UV crop width (<=0 or 1.0 for full frame)
    float sceneCropH;               // Optional normalized scene UV crop height (<=0 or 1.0 for full frame; 0.5 for P1 top half)
} MarathonIOSMetalFXFrameInput;

// Runtime configuration setters & getters
void MarathonIOS_MetalFXGetConfig(MarathonIOSMetalFXConfig* outConfig);
void MarathonIOS_MetalFXSetConfig(const MarathonIOSMetalFXConfig* inConfig);

void MarathonIOS_SetUpscaleMode(int mode);
int MarathonIOS_GetUpscaleMode(void);

void MarathonIOS_SetRenderScale(float scale);
float MarathonIOS_GetRenderScale(void);

void MarathonIOS_SetFrameGenMode(int mode);
int MarathonIOS_GetFrameGenMode(void);

void MarathonIOS_SetBaseFpsLimit(int fps);
int MarathonIOS_GetBaseFpsLimit(void);

void MarathonIOS_SetOutputResolutionScale(float scale);
float MarathonIOS_GetOutputResolutionScale(void);
double MarathonIOS_GetEffectiveContentScale(double nativeScale);

void MarathonIOS_SetPerformanceMode(int mode);
int MarathonIOS_GetPerformanceMode(void);
void MarathonIOS_SetThermalScalingEnabled(bool enabled);
bool MarathonIOS_GetThermalScalingEnabled(void);
void MarathonIOS_SetUnrestrictedThermalEnabled(bool enabled);
bool MarathonIOS_GetUnrestrictedThermalEnabled(void);

// Active pipeline state & capability queries
bool MarathonIOS_IsMetalFXActive(void);
bool MarathonIOS_NeedsSeparateUiOverlay(void);
bool MarathonIOS_ShouldUseCpuBasePacer(bool vsyncEnabled);
bool MarathonIOS_MetalFXOwnsPresentation(void);
bool MarathonIOS_IsFrameGenSupported(void);
bool MarathonIOS_IsFrameGenRuntimeActive(void);
const char* MarathonIOS_GetActiveBackendTag(void);
const char* MarathonIOS_GetActivePresentPathName(void);

// Reactive <60 baseFPS Backend=NATIVE fallback (unified for Vanilla & Mods; strictly inactive while holding 60 FPS)
bool MarathonIOS_IsReactiveNativeActive(void);
void MarathonIOS_NotifyReactiveDirectBlit(bool isLoading);

// Isolated Mod Runtime Perf Controller (strictly inactive in vanilla; defaults 0 / 1.00f / 1.00f / 0.50f / 0.0f)
int MarathonIOS_GetModPerfTier(void);
float MarathonIOS_GetModOutScaleCap(void);
float MarathonIOS_GetModRenderScaleCap(void);
float MarathonIOS_GetModRenderScaleFloor(void);
float MarathonIOS_GetModDynamicFarDistanceCap(void);
bool MarathonIOS_SyncModLoadingOutScale(bool isLoading);
void MarathonIOS_ReportModCameraFarState(float appliedFar, float origFar, uint32_t overwriteCount, uint32_t shadowClampedCount);
void MarathonIOS_SetModCameraDiscoverySummary(const char* summary);
void MarathonIOS_GetModCameraDiscoverySummary(char* outBuf, size_t outBufSize);
void MarathonIOS_RecordModRenderWorldFBO(const char* fboName);
void MarathonIOS_RecordModFurtherShadowHook(bool isShadowMap, uint32_t origScope);
void MarathonIOS_GetModFboDiscoverySummary(char* outBuf, size_t outBufSize);
void MarathonIOS_SetModActiveGamePtr(void* pGame);
void* MarathonIOS_GetModActiveGamePtr(void);
void MarathonIOS_NotifyModDirectBlit(bool isLoading);
void MarathonIOS_NotifyModStageTransition(void);
bool MarathonIOS_IsModTV720pActive(void);
bool MarathonIOS_ShouldStripModPostProcess(void);
float MarathonIOS_GetModSamplerLodBias(void);
void MarathonIOS_NotifyModPerfTransitionGrace(const char* reason);

// Build 2: Advanced "Ottimizzazione Mod" overrides (100% ignored when !MarathonIOS_IsModRuntimeActive())
//   controlMode:       0 = Dinamica (Auto), 1 = Personalizzata (Custom)
//   drawDistance:      0 = Auto, 1 = Orig(100%), 2..9 = 45000/30000/22000/16000/12000/9000/7000/5000
//   frustumCull:       0 = Attivo (default), 1 = Disattivato
//   shadowOverride:    0 = Auto, 1 = Tutte(4), 2 = Solo vicina(1), 3 = Spente(0)
//   resOverride:       0 = Auto, 1 = Usa preset utente (Nessun taglio)
//   fgOverride:        0 = Auto, 1 = Forza Attivo, 2 = Disattivato
//   thermalTier:       0 = Auto, 1 = Disattivata
void MarathonIOS_SetModPerfControlMode(int mode);
int MarathonIOS_GetModPerfControlMode(void);
void MarathonIOS_SetModDrawDistanceOverride(int mode);
int MarathonIOS_GetModDrawDistanceOverride(void);
void MarathonIOS_SetModFrustumCullOverride(int mode);
int MarathonIOS_GetModFrustumCullOverride(void);
bool MarathonIOS_IsModFrustumCullEnabled(void);
void MarathonIOS_SetModShadowOverride(int mode);
int MarathonIOS_GetModShadowOverride(void);
int MarathonIOS_GetEffectiveModShadowOverride(void);
void MarathonIOS_SetModResolutionOverride(int mode);
int MarathonIOS_GetModResolutionOverride(void);
int MarathonIOS_GetEffectiveModResolutionOverride(void);
void MarathonIOS_SetModFgOverride(int mode);
int MarathonIOS_GetModFgOverride(void);
int MarathonIOS_GetEffectiveModFgOverride(void);
void MarathonIOS_SetModThermalTierOverride(int mode);
int MarathonIOS_GetModThermalTierOverride(void);
int MarathonIOS_GetEffectiveModThermalTierOverride(void);

// Thermal-aware base engine FPS (60) and output display FPS (120); returns 0 when FrameGen is inactive.
int MarathonIOS_GetFrameGenBaseFPS(void);
int MarathonIOS_GetFrameGenOutputFPS(void);
int MarathonIOS_GetFrameGenMultiplier(void);

// Halton (2, 3) 16-sample sub-pixel jitter sequence in [-0.5, +0.5] pixels
void MarathonIOS_GetHaltonJitter(uint64_t frameIndex, float* outX, float* outY);

// Main MetalFX entry point encoded directly into Plume's frame command buffer (zero per-frame allocations!)
// Returns true if MetalFX encoded the upscale / interpolation / UI composite onto drawableTexMtl.
bool MarathonIOS_MetalFXEncodeFrame(const MarathonIOSMetalFXFrameInput* input);

// Atomically updates CAMetalLayer contentsScale & drawableSize inside CATransaction(disableActions=YES)
// and synchronously presents the last GPU-completed frame with presentsWithTransaction=YES (zero 1ms black flash!)
bool MarathonIOS_MetalFXResizeLayerAtomically(void* metalLayerPtr, double contentScale, uint32_t width, uint32_t height);

// ProMotion VSync timestamp phase notification from CADisplayLink (zero Metal calls on main thread!)
void MarathonIOS_OnProMotionVSync(double timestampSec, double targetTimestampSec);

// Display presentation FPS telemetry for top-left ShowFPS overlay
void MarathonIOS_LosslessRecordPresentedFrame(void);
double MarathonIOS_GetMeasuredOutputFPS(void);

// Dedicated ios_perf.log 1Hz performance & FrameGen diagnostic telemetry (zero render-thread file I/O)
void MarathonIOS_PerfLogEvent(const char* tag, const char* msg);
void MarathonIOS_PerfRecordBaseFrame(double frameMs, double paceSleepMs, double acquireMs, double encodeMs,
                                     uint32_t swapW, uint32_t swapH, uint32_t vpW, uint32_t vpH,
                                     uint32_t intW, uint32_t intH, int cfgFps, int targetBaseFps,
                                     float resScale, bool vsync);
void MarathonIOS_PerfRecordPlumePresent(void);
void MarathonIOS_PerfRecordPlumeGpuMs(double gpuMs);
void MarathonIOS_PerfRecordWaitFenceMs(double waitMs);
void MarathonIOS_PerfRecordNextDrawableUs(uint64_t us);
void MarathonIOS_PerfRecordMetalStats(uint32_t draws, uint32_t passes, uint32_t keptBarriers, uint32_t splitBarriers);
void MarathonIOS_PerfRecordModPassStats(uint32_t drwMain, uint32_t drwZPre, uint32_t drwShdw, uint32_t drwRefl, uint32_t drwPost,
                                        uint32_t passMain, uint32_t passZPre, uint32_t passShdw, uint32_t passRefl, uint32_t passPost);
void MarathonIOS_PerfRecordModShadowSkip(uint32_t skippedDraws);
void MarathonIOS_PerfRecordModShadowCull(uint32_t culledDraws);
void MarathonIOS_PerfRecordModPostSkip(uint32_t skippedPasses);
void MarathonIOS_PerfRecordConstCacheStats(uint32_t hits, uint32_t misses, uint32_t uploadKB);
void MarathonIOS_PerfLogTick1Hz(void);

// Step J: Universal Mod-Only Pre-Metal Frustum & Distance Culling bridge (strictly inactive when !MarathonIOS_IsModRuntimeActive())
typedef struct MarathonIOSModMainCameraSnapshot {
    float view[16];     // Host row-major floats from CameraImp::m_ViewMatrix
    float field90[16];  // Host row-major floats from CameraImp::m_Field90
    float fieldD0[16];  // Host row-major floats from CameraImp::m_FieldD0
    float fov;          // CameraImp::m_FOV
    float aspect;       // CameraImp::m_AspectRatio (X / Y)
    float nearPlane;    // CameraImp::m_Near
    float farPlane;     // Active CameraImp::m_Far
    float origFarPlane; // Original un-clamped far plane before dynamic farCap
    uint32_t valid;     // Non-zero when snapshot contains valid finite camera data
} MarathonIOSModMainCameraSnapshot;

void MarathonIOS_PublishModMainCamera(const MarathonIOSModMainCameraSnapshot* snap);
bool MarathonIOS_ReadModMainCamera(MarathonIOSModMainCameraSnapshot* outSnap);
void MarathonIOS_ModCullNotifyBufferUnlock(const void* bufferPtr);
void MarathonIOS_ModCullNotifyBufferDestroy(const void* bufferPtr);
bool MarathonIOS_ModCullIsBufferDynamic(const void* bufferPtr, uint32_t* outGen);
uint32_t MarathonIOS_GetModCullStageEpoch(void);
void MarathonIOS_PerfRecordModMainCull(uint32_t culledDraws, uint32_t culledTris, uint32_t keptTris);
void MarathonIOS_SetModCullStatusSummary(const char* summary);
void MarathonIOS_GetModCullStatusSummary(char* outBuf, size_t outBufSize);

// Lifecycle & config notifications
void MarathonIOS_LosslessOnSuspendChanged(bool suspended);
void MarathonIOS_NotifyFrameGenChanged(void);

#ifdef __cplusplus
}
#endif
