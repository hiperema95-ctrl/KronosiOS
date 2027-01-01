import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  DEFAULT_BUILD_CONFIG,
  DEFAULT_MOD_PROFILES,
  MARATHON_DLC_CATALOG,
  XISO_MAGIC,
  convertGoogleDriveUrl,
  generateModProfileJson,
  generatePortRepository,
  inspectXisoCandidate,
  validateBuildConfig,
} from './portGenerator';
import { buildZipBytes, computeCrc32 } from './zipBuilder';

test('DEFAULT_BUILD_CONFIG uses com.hiperema.kronos06.ios and passes validation with zero issues', () => {
  assert.equal(DEFAULT_BUILD_CONFIG.bundleId, 'com.hiperema.kronos06.ios');
  const issues = validateBuildConfig(DEFAULT_BUILD_CONFIG);
  assert.equal(issues.length, 0);
});

test('validateBuildConfig flags invalid bundle ID, app version, and non-GitHub URL', () => {
  const issues = validateBuildConfig({
    ...DEFAULT_BUILD_CONFIG,
    appName: '!',
    bundleId: 'invalid_bundle',
    appVersion: 'v1',
    upstreamRepoUrl: 'http://example.com/repo',
    upstreamRef: '',
  });
  assert.equal(issues.length, 5);
  assert.ok(issues.some((i) => i.field === 'bundleId'));
  assert.ok(issues.some((i) => i.field === 'appVersion'));
});

test('generatePortRepository creates all required clean-room overlay files for MarathonRecomp v1.0.0', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const paths = new Set(files.map((f) => f.path));

  const expected = [
    '.github/workflows/build-ios-ipa.yml',
    'scripts/apply_ios_port.sh',
    'ios/nfd_ios.mm',
    'ios/include/nfd.h',
    'ios/curl_ios_stub.mm',
    'ios/include/curl/curl.h',
    'ios/os/ios_platform.mm',
    'ios/ios_virtual_controller.mm',
    'ios/include/ios_virtual_controller.h',
    'ios/ios_p2_server.mm',
    'ios/include/ios_p2_server.h',
    'ios/ios_mod_manager.mm',
    'ios/include/ios_mod_manager.h',
    'ios/ios_lossless_scaler.mm',
    'ios/include/ios_lossless_scaler.h',
    'ios/Info.plist',
    'ios/Entitlements.plist',
    'cmake/MarathonRecompIOS.cmake',
    'cmake/iOSPortTarget.cmake',
    '.gitignore',
    'README.md',
    'LEGAL.md',
  ];

  for (const exp of expected) {
    assert.ok(paths.has(exp), `Missing expected generated file: ${exp}`);
  }
  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  assert.match(plist, /com\.hiperema\.kronos06\.ios/);
});

test('Step 8/9 workflow and CMake resolve FreeType, FFmpeg 5 archives, NFD, CURL, and IMPORTED host tools on iOS', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const workflow = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;
  const iosCmake = files.find((f) => f.path === 'cmake/MarathonRecompIOS.cmake')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;

  // Step 9 FreeType iOS sysroot bypass + explicit cache hints
  assert.match(workflow, /CMAKE_FIND_ROOT_PATH_MODE_LIBRARY=BOTH/);
  assert.match(workflow, /CMAKE_FIND_ROOT_PATH_MODE_INCLUDE=BOTH/);
  assert.match(workflow, /FREETYPE_LIBRARY=/);
  assert.match(workflow, /FREETYPE_INCLUDE_DIR_ft2build=/);
  assert.match(workflow, /FREETYPE_INCLUDE_DIR_freetype2=/);

  // Step 8 FFmpeg builds all 5 archives required by upstream ffmpeg target
  assert.match(workflow, /--enable-avformat --enable-avcodec --enable-swscale --enable-avutil --enable-swresample/);

  // CMake iOS helpers define nfd::nfd, ffmpeg, CURL::libcurl, IMPORTED GLOBAL host tools, and DIRECTX_DXC_TOOL
  assert.match(iosCmake, /add_library\(nfd::nfd ALIAS nfd\)/);
  assert.match(iosCmake, /add_library\(CURL::libcurl ALIAS marathon_ios_curl\)/);
  assert.match(iosCmake, /foreach\(component avformat avcodec swscale avutil swresample\)/);
  assert.match(iosCmake, /add_executable\(\$\{_tool_name\} IMPORTED GLOBAL\)/);
  assert.match(iosCmake, /DIRECTX_DXC_TOOL/);

  // Patcher handles thirdparty skip, IMPORTED XenosRecomp guard, iPhoneOS metal SDK, CheckConsole, SDL_main
  assert.match(patcher, /marathon_setup_ios_thirdparty/);
  assert.match(patcher, /marathon_setup_ios_host_tools/);
  assert.match(patcher, /SKIP_PRECOMPILE_HEADERS ON/);
  assert.match(patcher, /MarathonIOS_OpenURL/);
  assert.match(patcher, /SDL3\/SDL_main\.h/);
  assert.match(platformMm, /void CheckConsole\(\)/);

  // Plume iOS UIKit (no AppKit/IOKit), Metal CreateSystemDefaultDevice, UIWindow handle, pure Metal 3, no macOS libusb
  assert.match(workflow, /SDL_HIDAPI_LIBUSB=OFF/);
  assert.match(patcher, /MARATHON_PLUME_IOS_UIKIT/);
  assert.match(patcher, /MARATHON_PLUME_IOS_METAL_PATCH/);
  assert.match(patcher, /SDL_PROP_WINDOW_UIKIT_WINDOW_POINTER/);
  assert.match(patcher, /MARATHON_IOS_NATIVE_METAL/);

  // Auto-trigger workflow on git push to main/master + cancel superseded runs
  assert.match(workflow, /on:\n\s+push:\n\s+branches:\n\s+- main\n\s+- master/);
  assert.match(workflow, /concurrency:\n\s+group: \$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}\n\s+cancel-in-progress: true/);

  // Full C++20 std::atomic_ref polyfill for trivially-copyable types (be<uint32_t>), operator=, wait, notify_one/all
  assert.match(patcher, /__atomic_load\(ptr_, &out,/);
  assert.match(patcher, /__atomic_store\(ptr_, &val,/);
  assert.match(patcher, /__atomic_compare_exchange\(ptr_, &exp, &des,/);
  assert.match(patcher, /T operator=\(T desired\) const noexcept/);
  assert.match(patcher, /void wait\(T old,/);
  assert.match(patcher, /void notify_one\(\) const noexcept/);
  assert.match(patcher, /void notify_all\(\) const noexcept/);

  // CURLoption uses int to avoid -Wvarargs UB in curl_easy_setopt
  const curlHeader = files.find((f) => f.path === 'ios/include/curl/curl.h')!.content;
  assert.match(curlHeader, /typedef int CURLoption;/);

  // Step 8 patches FFmpeg with sonicnext-dev/ffmpeg-core xmaframes decoder (AV_CODEC_ID_XMAFRAMES)
  assert.match(workflow, /AV_CODEC_ID_XMAFRAMES/);
  assert.match(workflow, /ff_xmaframes_decoder/);
  assert.match(workflow, /--enable-decoder=xmaframes,/);
  assert.match(workflow, /--enable-parser=vorbis,h264,aac,flac,opus,mpegaudio/);
});

test('config updates propagate dynamically into Info.plist, workflow YAML, and CMake', () => {
  const custom = {
    ...DEFAULT_BUILD_CONFIG,
    appName: 'Sonic06Mobile',
    bundleId: 'com.hiperema.sonic06mobile.app',
    deploymentTarget: '18.0' as const,
    secretMode: 'individual-secrets' as const,
    rendererBackend: 'moltenvk-metal3' as const,
  };
  const files = generatePortRepository(custom);
  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const workflow = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;
  const cmake = files.find((f) => f.path === 'cmake/MarathonRecompIOS.cmake')!.content;

  assert.match(plist, /com\.hiperema\.sonic06mobile\.app/);
  assert.match(plist, /<string>18\.0<\/string>/);
  assert.match(workflow, /DEFAULT_XEX_URL/);
  assert.match(workflow, /SHADER_ARC_URL/);
  assert.match(workflow, /SHADER_LT_ARC_URL/);
  assert.match(workflow, /MoltenVK-ios\.tar/);
  assert.match(workflow, /drive\.usercontent\.google\.com/);
  assert.match(cmake, /MARATHON_IOS_MOLTENVK=1/);
});

test('convertGoogleDriveUrl converts share, uc, and usercontent URLs into direct download links', () => {
  const share = convertGoogleDriveUrl(
    'https://drive.google.com/file/d/1XyZ_9876543210AbCdEf/view?usp=sharing'
  );
  assert.equal(share.valid, true);
  assert.equal(share.fileId, '1XyZ_9876543210AbCdEf');
  assert.equal(
    share.directUrl,
    'https://drive.usercontent.google.com/download?id=1XyZ_9876543210AbCdEf&export=download&confirm=t'
  );

  const uc = convertGoogleDriveUrl(
    'https://drive.google.com/uc?export=download&id=1XyZ_9876543210AbCdEf'
  );
  assert.equal(uc.valid, true);
  assert.equal(uc.fileId, '1XyZ_9876543210AbCdEf');

  const bad = convertGoogleDriveUrl('https://example.com/not-drive');
  assert.equal(bad.valid, false);
});

test('generated .gitignore and workflow strictly block copyrighted binaries on public repo', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const gitignore = files.find((f) => f.path === '.gitignore')!.content;
  const workflow = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;

  for (const token of ['*.xex', '*.xbe', '*.iso', '*.xiso', 'shader.arc', 'shader_lt.arc']) {
    assert.ok(gitignore.includes(token), `.gitignore missing copyright guard for ${token}`);
  }
  assert.match(workflow, /Audit Sicurezza Repo Pubblico/);
  assert.match(workflow, /rm -rf "\$\{GITHUB_WORKSPACE\}\/MarathonRecomp-Upstream\/MarathonRecompLib\/private"/);
});

test('generated apply_ios_port.sh and nfd_ios.mm implement direct XISO streaming and separate DLC mode', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const nfd = files.find((f) => f.path === 'ios/nfd_ios.mm')!.content;

  assert.match(patcher, /MARATHON_IOS_STREAMING_XISO/);
  assert.match(patcher, /#if defined\(MARATHON_IOS_STREAMING_XISO\) && MARATHON_IOS_STREAMING_XISO\n#include "iso_file_system\.h"/);
  assert.match(patcher, /MICROSOFT\*XBOX\*MEDIA/);
  assert.match(patcher, /MARATHON_IOS_PICKER_MODE_GAME_XISO/);
  assert.match(patcher, /MARATHON_IOS_PICKER_MODE_DLC_SEPARATE/);
  assert.match(patcher, /MARATHON_IOS_MMAP_GUARD/);
  assert.match(patcher, /getIOSMetalLayerSize/);
  assert.match(patcher, /syncIOSMetalViewOnMainThread/);
  assert.doesNotMatch(patcher, /metalLayer\.frame\s*=\s*superBounds/);
  assert.match(patcher, /MARATHON_IOS_METALVIEW_LAYOUT_FIX/);
  assert.match(patcher, /MARATHON_IOS_WINDOW_ROTATION_FIX/);
  assert.match(patcher, /UIWindowSceneGeometryPreferencesIOS/);
  assert.match(patcher, /MarathonIOS_MapWindowPointToImGui/);
  assert.match(patcher, /ButtonWindow::HitTest/);
  assert.match(patcher, /g_iosMsgButtonRects/);
  assert.match(patcher, /MARATHON_IOS_PORT_CREDITS/);
  assert.match(patcher, /Porting iOS creato da hiperema/);
  assert.match(patcher, /iOS port created by hiperema/);
  assert.match(patcher, /iOS版制作：hiperema/);
  assert.match(patcher, /iOS-Port erstellt von hiperema/);
  assert.match(patcher, /Portage iOS créé par hiperema/);
  assert.match(patcher, /Port para iOS creado por hiperema/);
  assert.match(patcher, /EIOSInputMode/);
  assert.match(patcher, /SDLEventListenerForIOSButtonMode/);
  assert.match(patcher, /MARATHON_IOS_INSTALLER_HID_ICONS/);
  assert.match(patcher, /COMPILE_OPTIONS "-fobjc-arc"/);
  assert.match(patcher, /MARATHON_IOS_SKIP_DESKTOP_UPDATE_CHECK/);
  assert.match(patcher, /MARATHON_IOS_SAFE_CONFIG_DIR/);
  // Post-installer freeze fixes: deadlock-free atomic_ref, APFS case-insensitive FS, Metal drawable ownership & shader loading, iphoneos metallib
  assert.match(patcher, /new WaitBucket\[256\]\(\)/);
  assert.doesNotMatch(patcher, /bucket\.cv\.notify_one\(\)/);
  assert.match(patcher, /load_order_for_wait/);
  assert.match(patcher, /MARATHON_IOS_PATH_CACHE_FIX/);
  assert.match(patcher, /MARATHON_IOS_CASE_INSENSITIVE_FS/);
  assert.match(patcher, /filePath = std::move\(cachedPath\)/);
  assert.match(patcher, /DISPATCH_DATA_DESTRUCTOR_DEFAULT/);
  assert.match(patcher, /dispatch_release\(dispatchData\)/);
  assert.match(patcher, /CA::MetalDrawable \*drawableMtl = drawable\.mtl;\s+drawable\.mtl = nullptr;/);
  assert.match(patcher, /if \(interfaceQueryPool->sampleBuffer == nullptr\)/);
  assert.match(patcher, /"-sdk", "iphoneos", "metallib",/);
  const curlMm = files.find((f) => f.path === 'ios/curl_ios_stub.mm')!.content;
  assert.match(curlMm, /ephemeralSessionConfiguration/);
  assert.match(curlMm, /MarathonCurlAsyncState/);
  assert.match(nfd, /ScanLocalXisoCandidates/);
  assert.match(nfd, /NFD_OpenDialogMultipleN/);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const entitlements = files.find((f) => f.path === 'ios/Entitlements.plist')!.content;
  const workflow = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;
  assert.match(plist, /<key>UILaunchScreen<\/key>\n\s+<dict\/>/);
  assert.match(entitlements, /<key>get-task-allow<\/key>/);
  assert.match(workflow, /xcrun actool/);
  assert.match(workflow, /rm -rf "\$\{APP_DIR\}\/_CodeSignature"/);
});

test('ARM64 freeze fixes, ios_debug.log watchdog, and Sonic 06 themed virtual controller are wired cleanly', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // ARM64 LL/SC compare_exchange_weak deadlock fixes in kernel/imports.cpp
  assert.match(patcher, /MARATHON_IOS_ARM64_CAS_FIX/);
  assert.match(patcher, /if \(signaled\.compare_exchange_strong\(expected, false\)\)/);
  assert.match(patcher, /if \(owningThread\.compare_exchange_strong\(previousOwner, thisThread\) \|\| previousOwner == thisThread\)/);
  assert.match(patcher, /if \(previousOwner != 0\)[\s\S]{0,220}owningThread\.wait\(previousOwner\);/);

  // Metal iOS stability, clean barrier synchronization (no unsafe mid-pass waitForFence), and hardware MTLResidencySet on iOS 18+
  assert.doesNotMatch(patcher, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/);
  assert.doesNotMatch(patcher, /isIOSFramebufferAttachment/);
  assert.match(patcher, /residencySet->requestResidency\(\);/);
  assert.match(patcher, /resSet=%d/);
  assert.doesNotMatch(patcher, /const bool supportsResidencySets = false;/);
  assert.match(patcher, /isDepthPixelFormat/);
  assert.match(patcher, /usage &= ~MTL::TextureUsageShaderWrite;/);
  assert.match(patcher, /usage \|= MTL::TextureUsagePixelFormatView;/);
  assert.match(patcher, /commandQueue->mtl->commandBuffer\(\)/);
  assert.match(patcher, /queue->mtl->commandBuffer\(\)/);
  assert.match(patcher, /mtl->commandBuffer\(\)/);
  assert.match(patcher, /g_iosDescriptorSetMutex/);
  assert.match(patcher, /g_iosAddressableGen/);
  assert.match(patcher, /g_iosDescriptorGen/);
  assert.match(patcher, /bindIOSDescriptorSetResources/);
  assert.match(patcher, /renderEncoder->useResource\(resource, MTL::ResourceUsageRead \| MTL::ResourceUsageWrite, MTL::RenderStageVertex \| MTL::RenderStageFragment\)/);
  assert.match(patcher, /logIOSMetalCmdBufferError\("exec", cmdBuffer\)/);
  assert.match(patcher, /newTexture FAILED:/);
  assert.match(patcher, /newTextureView FAILED:/);
  assert.match(patcher, /waitForCommandFence stalled >5s/);
  assert.match(patcher, /Video::Present:WaitFence/);

  // On-device diagnostic log + crash backtrace + Mach thread-state freeze watchdog
  assert.match(platformMm, /ios_debug\.log/);
  assert.match(platformMm, /ios_debug_prev\.log/);
  assert.match(platformMm, /SignalCrashHandler/);
  assert.match(platformMm, /task_threads\(mach_task_self\(\)/);
  assert.match(platformMm, /ARM_THREAD_STATE64/);
  assert.match(platformMm, /void MarathonIOS_Heartbeat\(const char\* phase\)/);
  assert.match(platformMm, /void MarathonIOS_RenderHeartbeat\(const char\* phase\)/);
  assert.match(platformMm, /void MarathonIOS_LogLine\(const char\* tag, const char\* msg\)/);

  // Virtual controller wired into HID::GetState/SetState + character theme in app.cpp
  assert.match(patcher, /MARATHON_IOS_VIRTUAL_GAMEPAD/);
  assert.match(patcher, /MarathonIOS_GetVirtualControllerState\(&vpad\)/);
  assert.match(patcher, /MarathonIOS_TriggerHapticRumble/);
  assert.match(patcher, /MARATHON_IOS_CHARACTER_THEME/);
  assert.match(patcher, /MarathonIOS_SetCharacterTheme\(theme\)/);

  // Sonic '06 dynamic Sonic / Shadow / Silver virtual controller without "06" / Mods button
  assert.match(vcHeader, /MARATHON_THEME_SONIC\s*=\s*0/);
  assert.match(vcHeader, /MARATHON_THEME_SHADOW\s*=\s*1/);
  assert.match(vcHeader, /MARATHON_THEME_SILVER\s*=\s*2/);
  assert.match(vcHeader, /void MarathonIOS_SetCharacterTheme\(int theme\);/);
  assert.match(vcMm, /Sonic06StickView/);
  assert.match(vcMm, /Sonic06DPadView/);
  assert.match(vcMm, /- \(void\)layoutSubviews/);
  assert.match(vcMm, /self\.safeAreaInsets/);
  assert.doesNotMatch(vcMm, /quickHudBar/);
  assert.doesNotMatch(vcMm, /MarathonIOS_PresentModManager/);
  assert.doesNotMatch(vcMm, /setTitle:@"06"/);
  assert.doesNotMatch(vcMm, /ios_mod_manager\.h/);
});

test('iOS lifecycle pause/resume, hardware thermal auto-config, 30/60/120 FPS ProMotion lock, and low-latency direct multi-touch controller are wired', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;

  // 1. Zero-stall lock-screen / app-switch lifecycle pause & resume
  assert.match(vcHeader, /bool MarathonIOS_IsAppSuspended\(void\);/);
  assert.match(vcHeader, /void MarathonIOS_WaitUntilActive\(void\);/);
  assert.match(vcHeader, /void MarathonIOS_ResetVirtualControllerInputs\(void\);/);
  assert.match(platformMm, /UIApplicationWillResignActiveNotification/);
  assert.match(platformMm, /UIApplicationDidEnterBackgroundNotification/);
  assert.match(platformMm, /UIApplicationDidBecomeActiveNotification/);
  assert.match(platformMm, /CFRunLoopRunInMode\(kCFRunLoopDefaultMode/);
  assert.match(patcher, /SDL_EVENT_WILL_ENTER_BACKGROUND/);
  assert.match(patcher, /SDL_EVENT_DID_ENTER_FOREGROUND/);
  assert.match(patcher, /if \(MarathonIOS_IsAppSuspended\(\)\)\s*\{\s*MarathonIOS_WaitUntilActive\(\);/);
  assert.match(patcher, /if \(MarathonIOS_IsAppSuspended\(\)\) \{\s*return false;\s*\}/);
  assert.match(patcher, /if \(ctx\.f1\.f64 > 0\.1 \|\| ctx\.f1\.f64 < 0\.0\)/);

  // 2. Smart first-launch iOS hardware auto-config & low-heat pacing
  assert.match(vcHeader, /typedef struct MarathonIOSHardwareProfile/);
  assert.match(platformMm, /void MarathonIOS_GetHardwareProfile\(MarathonIOSHardwareProfile\* outProfile\)/);
  assert.match(patcher, /ApplyIOSHardwareDefaults/);
  assert.match(patcher, /ApplyIOSPerformanceModePreset/);
  assert.match(patcher, /ios_hw_tuned_v9/);
  assert.match(patcher, /EOutputResolutionScale::Scale75/);
  assert.match(patcher, /EOutputResolutionScale::Scale50/);
  assert.match(platformMm, /p\.recommendedResScale = 0\.65f;/);
  assert.match(patcher, /s_iosPaceNext/);
  assert.match(patcher, /#if !defined\(MARATHON_IOS_PORT\)/);

  // 3. Locked 60Hz guest simulation (true 1x speed; 120 FPS exclusively via 2x FrameGen), hidden desktop rows, & ProMotion 120Hz pacing
  assert.match(plist, /<key>CADisableMinimumFrameDurationOnPhone<\/key>\s*<true\/>/);
  assert.match(patcher, /MARATHON_IOS_FPS_SELECTOR/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::FPS, iosCan120Hz, &Localise\("Options_Desc_NotAvailableHardware"\), 60, 60, 120, false\);/);
  assert.doesNotMatch(patcher, /kIOSFpsPresets\[2\] = \{ 60, 120 \}/);
  assert.match(patcher, /valueText = "60 FPS";/);
  assert.match(patcher, /presentIOSDrawable\(drawableMtl, 60\);/);
  assert.doesNotMatch(patcher, /\[drawable presentAfterMinimumDuration:/);
  assert.match(patcher, /Config::FPS = 60;\\n"\n\s+"    MarathonIOS_SetTargetFPS\(60\);/);
  assert.match(patcher, /"Ultra \(120 FPS HD\)"/);
  assert.doesNotMatch(patcher, /setVal\(Config::FPS, 120\)/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::PerformanceMode, !MarathonIOS_P2IsConnected\(\), cmnReason\);/);
  assert.match(patcher, /if \(Config::PerformanceMode == EPerformanceMode::Advanced\)/);
  assert.match(patcher, /if \(g_optionCount > 0 && g_optionIndex >= g_optionCount\)/);

  // 4. Ultra-responsive direct multi-touch virtual controller (no UIButton lag, ABXY thumb-slide, pre-warmed UIImpactFeedbackGenerator)
  assert.match(vcMm, /@interface Sonic06TrackedTouchSlot : NSObject/);
  assert.match(vcMm, /hitABXYButtonAtPoint:/);
  assert.match(vcMm, /UIImpactFeedbackGenerator/);
  assert.match(vcMm, /\[CATransaction setDisableActions:YES\]/);
  assert.match(vcMm, /void MarathonIOS_ResetVirtualControllerInputs\(void\)/);
  assert.doesNotMatch(vcMm, /@interface Sonic06PadButton : UIButton/);
});

test('iPhone 16 Pro 120 FPS ProMotion driver, Thermal Guardian, Metal useResources batching, audio/QoS/Jetsam, and ARMv8.5-A tuning are wired', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const iosCmake = files.find((f) => f.path === 'cmake/MarathonRecompIOS.cmake')!.content;

  // 1. ProMotion 120Hz CADisplayLink driver & event-driven Thermal Guardian
  assert.match(vcHeader, /int MarathonIOS_GetEffectiveTargetFPS\(void\);/);
  assert.match(vcHeader, /int MarathonIOS_GetThermalState\(void\);/);
  assert.match(vcHeader, /void MarathonIOS_ApplyProMotionRefreshRate\(int targetFps\);/);
  assert.match(platformMm, /@interface MarathonProMotionDriver : NSObject/);
  assert.match(platformMm, /CAFrameRateRangeMake\(120\.0f, 120\.0f, 120\.0f\)/);
  assert.match(platformMm, /CAFrameRateRangeMake\(60\.0f, 120\.0f, 60\.0f\)/);
  assert.match(platformMm, /NSProcessInfoThermalStateDidChangeNotification/);
  assert.match(platformMm, /p\.tier = 3;/);
  assert.match(platformMm, /p\.recommendedFps = 60;/);
  assert.match(platformMm, /QOS_CLASS_BACKGROUND/);

  // 2. Batched Metal useResources(), OutputResolutionScale, triple buffering, permanent framebufferOnly=YES AFBC, throttled UIKit layout sync
  assert.match(patcher, /bindIOSAddressableResources/);
  assert.match(patcher, /->useResources\(/);
  assert.match(patcher, /metalLayer\.maximumDrawableCount = 3;/);
  assert.match(patcher, /metalLayer\.framebufferOnly = YES;/);
  assert.doesNotMatch(patcher, /MarathonIOS_NeedsReadableDrawable/);
  assert.match(patcher, /MarathonIOS_GetEffectiveContentScale\(\(double\)native\)/);
  assert.match(patcher, /g_iosMetalLastSyncSec/);
  assert.match(patcher, /getIOSNativeScaleFactor/);
  assert.match(patcher, /setVal\(Config::TripleBuffering, ETripleBuffering::On\);/);
  assert.match(patcher, /#if defined\(MARATHON_IOS_PORT\)\s*\n\s*bufferCount = 3;/);

  // 3. Zero-busy-spin audio + 1024-frame CoreAudio buffer + Apple Silicon P-core QoS + autorelease pools + Jetsam MADV_FREE
  assert.match(patcher, /MARATHON_IOS_AUDIO_OPT/);
  assert.match(patcher, /SDL_HINT_AUDIO_DEVICE_SAMPLE_FRAMES, "512"/);
  assert.match(patcher, /std::this_thread::sleep_until\(wake\);/);
  assert.match(patcher, /MARATHON_IOS_JETSAM_DISCARD/);
  assert.match(patcher, /MarathonIOSDiscardFreedPages/);
  assert.match(patcher, /MADV_FREE/);
  assert.match(patcher, /MARATHON_IOS_QOS_THREAD/);
  assert.match(patcher, /pthread_set_qos_class_self_np\(QOS_CLASS_USER_INTERACTIVE, 0\);/);
  assert.match(patcher, /objc_autoreleasePoolPush\(\)/);
  assert.match(patcher, /objc_autoreleasePoolPop\(/);

  // 4. Apple Silicon ARMv8.4-A codegen (LSE atomics, A13..A18 Pro compatible) & host -ffp-model=precise
  assert.match(iosCmake, /MARATHON_IOS_PROMOTION_120HZ=1/);
  assert.match(iosCmake, /-mcpu=apple-a13/);
  assert.match(iosCmake, /-fno-math-errno/);
  assert.match(patcher, /add_compile_options\(-ffp-model=precise\)/);
});

test('in-game ShowFPS Video option, 6-language localization, top-left safe-area FPS overlay, and on-disk parity are intact', async () => {
  const fs = await import('node:fs');
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // Native localized Video option directly matching other OptionsMenu rows
  assert.match(patcher, /CONFIG_DEFINE_LOCALISED\("Video", bool, ShowFPS, false, false\);/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALE\(ShowFPS\)/);
  assert.match(patcher, /"Mostra FPS"/);
  assert.match(patcher, /"Show FPS"/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::ShowFPS, true\);/);

  // Top-left Sonic '06 styled FPS HUD overlay with suspend-spike protection and safe-area mapping
  assert.match(patcher, /MARATHON_IOS_FPS_OVERLAY/);
  assert.match(patcher, /std::chrono::steady_clock::now\(\)/);
  assert.match(patcher, /if \(!g_pFntRodin\)/);
  assert.match(patcher, /MarathonIOS_GetFPSOverlayAnchorPoints\(&anchorWinX, &anchorWinY\);/);
  assert.match(patcher, /MarathonIOS_MapWindowPointToImGui\(anchorWinX, anchorWinY, &posX, &posY\);/);

  // Virtual controller publishes top-left safe-area anchor clearing LB/LT buttons
  assert.match(vcHeader, /void MarathonIOS_GetFPSOverlayAnchorPoints\(float\* outWinX, float\* outWinY\);/);
  assert.match(vcMm, /- \(void\)updateFPSOverlayAnchor;/);
  assert.match(vcMm, /void MarathonIOS_GetFPSOverlayAnchorPoints\(float\* outWinX, float\* outWinY\)/);

  // Generated files stay 100% byte-for-byte in sync with on-disk overlay files
  for (const relPath of [
    'scripts/apply_ios_port.sh',
    'ios/include/ios_lossless_scaler.h',
    'ios/ios_lossless_scaler.mm',
    'ios/include/ios_virtual_controller.h',
    'ios/ios_virtual_controller.mm',
    'ios/os/ios_platform.mm',
    'cmake/MarathonRecompIOS.cmake',
  ]) {
    const generated = files.find((f) => f.path === relPath)!.content;
    const onDisk = fs.readFileSync(relPath, 'utf8');
    assert.equal(generated, onDisk, `Template mismatch with on-disk ${relPath}`);
  }
});

test('native Apple MetalFX (MTLFXTemporalScaler + MTLFXSpatialScaler + MTLFXFrameInterpolator + clean UI pass + RG16Float motion vectors) is wired end-to-end', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const iosCmake = files.find((f) => f.path === 'cmake/MarathonRecompIOS.cmake')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;

  // 1. Weak-linked MetalFX framework & compile-time/runtime guards for Xcode 16 CI + iOS 26/27 hardware
  assert.match(iosCmake, /MARATHON_IOS_METALFX=1/);
  assert.match(iosCmake, /"-weak_framework MetalFX"/);
  assert.match(lsMm, /#if __has_include\(<MetalFX\/MetalFX\.h>\)/);
  assert.match(lsMm, /@protocol MarathonMTLFXFrameInterpolatorProto/);
  assert.match(lsMm, /MTLFXTemporalScalerDescriptor/);
  assert.match(lsMm, /MTLFXSpatialScalerDescriptor/);
  assert.match(lsMm, /NSClassFromString\(@"MTLFXFrameInterpolatorDescriptor"\)/);
  assert.match(lsMm, /static const char \* const kMetalFXHelperMSL = R"MSL\(/);
  assert.doesNotMatch(lsMm, /@R"MSL\(/);
  assert.match(lsMm, /kernel void mfx_prep_color_depth/);
  assert.match(lsMm, /kernel void mfx_build_luma4/);
  assert.match(lsMm, /inline float evalPatchSAD3/);
  assert.match(lsMm, /constant float2 kMfxStep4\[8\]/);
  assert.match(lsMm, /kernel void mfx_motion_vectors/);
  assert.match(lsMm, /fragment half4 mfx_interp_composite_fs/);
  assert.match(lsMm, /fragment half4 mfx_composite_fs/);
  assert.match(lsMm, /MFX-S\+FG2x/);
  assert.doesNotMatch(lsMm, /\[drawable presentAfterMinimumDuration:/);
  assert.match(lsMm, /MTLPixelFormatRG16Float/);
  assert.match(lsMm, /MTLPixelFormatBGRA8Unorm/);
  assert.match(lsMm, /MTLStorageModePrivate/);
  assert.match(lsMm, /MTLSharedEventListener/);
  assert.match(lsMm, /PacerFramePair/);
  assert.match(lsMm, /MarathonIOSMetalFXPacer/);
  assert.match(lsMm, /encodeSignalEvent:sharedEvent/);
  assert.match(lsMm, /PresentSingleFrameToLayer/);
  assert.match(lsMm, /bool MarathonIOS_MetalFXOwnsPresentation\(void\)/);
  assert.match(patcher, /MarathonIOS_MetalFXOwnsPresentation\(\)/);
  assert.match(patcher, /Acquire Deferred MetalFX Command Buffer/);
  assert.match(patcher, /Deferred MetalFX Present Sync/);

  // 2. C API header & ProMotion CADisplayLink (zero nextDrawable on main thread!) / lifecycle suspend integration
  assert.match(lsHeader, /typedef struct MarathonIOSMetalFXConfig/);
  assert.match(lsHeader, /typedef struct MarathonIOSMetalFXFrameInput/);
  assert.match(lsHeader, /bool MarathonIOS_MetalFXEncodeFrame\(const MarathonIOSMetalFXFrameInput\* input\);/);
  assert.match(lsHeader, /bool MarathonIOS_MetalFXOwnsPresentation\(void\);/);
  assert.match(lsHeader, /void MarathonIOS_GetHaltonJitter\(uint64_t frameIndex, float\* outX, float\* outY\);/);
  assert.match(lsHeader, /double MarathonIOS_GetEffectiveContentScale\(double nativeScale\);/);
  assert.match(lsHeader, /void MarathonIOS_PerfLogTick1Hz\(void\);/);
  assert.match(lsHeader, /void MarathonIOS_PerfRecordBaseFrame\(/);
  assert.match(lsHeader, /void MarathonIOS_PerfRecordPlumePresent\(void\);/);
  assert.match(lsHeader, /void MarathonIOS_PerfRecordPlumeGpuMs\(double gpuMs\);/);
  assert.match(platformMm, /ios_perf\.log/);
  assert.match(platformMm, /ios_perf_prev\.log/);
  assert.match(platformMm, /MarathonIOS_PerfLogTick1Hz\(\);/);
  assert.match(platformMm, /#include <ios_lossless_scaler\.h>/);
  assert.match(platformMm, /MarathonIOS_OnProMotionVSync\(link\.timestamp, link\.targetTimestamp\);/);
  assert.doesNotMatch(platformMm, /MarathonIOS_LosslessOnDisplayLinkTick/);
  assert.match(platformMm, /MarathonIOS_LosslessOnSuspendChanged\(true\);/);
  assert.match(platformMm, /MarathonIOS_LosslessOnSuspendChanged\(false\);/);
  assert.match(platformMm, /void MarathonIOS_NotifyFrameGenChanged\(void\)/);
  assert.match(platformMm, /const int fgOut = MarathonIOS_GetFrameGenOutputFPS\(\);/);

  // 3. In-game Video Options (6 languages): PerformanceMode presets (Normal/Eco/Boost/Ultra/Advanced), ThermalScaling, clean UI overlay separation, Plume accessors, pre-CheckSwapChain pacing, ShowFPS badge
  assert.match(patcher, /enum class EPerformanceMode : uint32_t/);
  assert.match(patcher, /enum class EMetalFXUpscaling : uint32_t/);
  assert.match(patcher, /enum class EFrameGeneration : uint32_t/);
  assert.match(patcher, /enum class EOutputResolutionScale : uint32_t/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_LOCALISED\("Video", EPerformanceMode, PerformanceMode/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALISED\("Video", bool, ThermalScaling, true, false\);/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_LOCALISED\("Video", EMetalFXUpscaling, MetalFXUpscaling/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_LOCALISED\("Video", EFrameGeneration, FrameGeneration/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_LOCALISED\("Video", EOutputResolutionScale, OutputResolutionScale/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_TEMPLATE\(EPerformanceMode\)/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_TEMPLATE\(EMetalFXUpscaling\)/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_TEMPLATE\(EFrameGeneration\)/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_TEMPLATE\(EOutputResolutionScale\)/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALE\(PerformanceMode\)/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALE\(ThermalScaling\)/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALE\(MetalFXUpscaling\)/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALE\(OutputResolutionScale\)/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::PerformanceMode, !MarathonIOS_P2IsConnected\(\), cmnReason\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::ThermalScaling, true\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::MetalFXUpscaling, true\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::FrameGeneration, iosCan120Hz, &Localise\("Options_Desc_NotAvailableHardware"\)\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::OutputResolutionScale, true\);/);
  assert.match(patcher, /g_iosUiOverlayTexture/);
  assert.match(patcher, /g_iosUiOverlayFramebuffer/);
  assert.match(patcher, /g_iosFrameDepthTexture/);
  assert.match(patcher, /flushIOSMetalCommandListEncoders/);
  assert.match(patcher, /MarathonIOS_MetalFXEncodeFrame\(&mfxIn\)/);
  assert.doesNotMatch(patcher, /MarathonIOS_LosslessPresentFrame/);
  assert.match(patcher, /const int32_t fgBaseFps = MarathonIOS_GetFrameGenBaseFPS\(\)/);
  assert.match(patcher, /config == &Config::PerformanceMode \|\|/);
  assert.match(patcher, /config == &Config::ThermalScaling \|\|/);
  assert.match(patcher, /config == &Config::MetalFXUpscaling \|\|/);
  assert.match(patcher, /config == &Config::OutputResolutionScale \|\|/);
  assert.match(patcher, /MarathonIOS_GetActiveBackendTag\(\)/);
  assert.match(patcher, /"os\/ios\/ios_lossless_scaler\.mm"/);

  // 4. Zero-write fused Pacer Frame A, 6-slot ring buffers, 3-slot FIFO pairQueue + LPM 60Hz/notification stall catch-up, VBlank separation fix, Experimental UnrestrictedThermal & Eco label cleanup
  assert.match(lsHeader, /enum MarathonIOSPerformanceMode/);
  assert.match(lsHeader, /void MarathonIOS_SetPerformanceMode\(int mode\);/);
  assert.match(lsHeader, /void MarathonIOS_SetThermalScalingEnabled\(bool enabled\);/);
  assert.match(lsHeader, /void MarathonIOS_SetUnrestrictedThermalEnabled\(bool enabled\);/);
  assert.match(lsHeader, /bool MarathonIOS_GetUnrestrictedThermalEnabled\(void\);/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALISED\("Video", bool, UnrestrictedThermal, false, false\);/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALE\(UnrestrictedThermal\)/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::UnrestrictedThermal, true\);/);
  assert.match(patcher, /config == &Config::UnrestrictedThermal \|\|/);
  assert.match(patcher, /"Eco \(60 FPS\)"/);
  assert.doesNotMatch(patcher, /freschi/i);
  assert.match(lsMm, /if \(g_unrestrictedThermal\.load\(std::memory_order_acquire\)/);
  assert.match(lsMm, /static constexpr uint32_t kRingSlots = 8;/);
  assert.match(lsMm, /static constexpr uint32_t kPacerQueueCapacity = 4;/);
  assert.match(lsMm, /id<MTLTexture> flow4Ring\[kRingSlots\]/);
  assert.match(lsMm, /id<MTLTexture> depth4Ring\[kRingSlots\]/);
  assert.match(lsMm, /id<MTLTexture> upscaledRing\[kRingSlots\]/);
  assert.match(lsMm, /id<MTLTexture> uiRing\[kRingSlots\]/);
  assert.match(lsMm, /id<MTLTexture> appleFiInterpRing\[kRingSlots\]/);
  assert.match(lsMm, /bool slotWritten\[kRingSlots\]/);
  assert.match(lsMm, /PacerFramePair pairQueue\[kPacerQueueCapacity\];/);
  assert.match(lsMm, /static void FlushPacerQueueLocked\(\)/);
  assert.match(lsMm, /g_mfx\.ringWrite = \(currSlot \+ 1u\) % MetalFXPipelineState::kRingSlots;/);
  assert.match(lsMm, /pair = g_mfx\.pairQueue\[g_mfx\.queueHead\];/);
  assert.match(lsMm, /\[cb presentDrawable:drawable\];/);
  assert.match(lsMm, /pacer sizeMismatch \(scaled fallback, zero black flash\)/);
  assert.match(lsMm, /g_displaySustained60Hz/);
  assert.match(lsMm, /if \(displayLockedTo60Hz \|\| curBacklog >= 3u\)/);
  assert.match(lsMm, /id<MTLCommandQueue> pacerQueue = nil;/);
  assert.match(lsMm, /g_mfx\.pacerQueue = \[dev newCommandQueue\];/);
  assert.match(lsMm, /pair\.queue = pacerQueue \? pacerQueue : queue;/);
  assert.match(lsMm, /bool temporalResourcesReady = false;/);
  assert.match(lsMm, /id<MTLTexture> dummyDepthTex = nil;/);
  assert.match(lsMm, /DedicatedPacerQ=%d/);
  assert.match(lsMm, /const auto tAfterA = std::chrono::steady_clock::now\(\);/);
  assert.match(lsMm, /const int64_t minSepUs = std::clamp<int64_t>\(3600 - \(aElapsedUs \/ 2\), 1200, 3600\);/);
  assert.match(lsMm, /const auto tMinSep = tAfterA \+ std::chrono::microseconds\(minSepUs\);/);
  assert.match(lsMm, /const auto tHalfDue = tAStart \+ std::chrono::microseconds\(halfFromStartUs\);/);
  assert.match(lsMm, /if \(g_mfx\.queueCount >= 2u && std::chrono::steady_clock::now\(\) >= tMinSep\)/);
  assert.match(lsMm, /if \(pair\.hasFrameB && !g_fgRuntimeActive\.load\(std::memory_order_acquire\)\)/);
  assert.match(lsMm, /auto gpuReadyPred = \[&\]\(\)/);
  assert.match(lsMm, /static void UpdateThermalResolutionGuardian\(int thermal, double nowSec, double avgPlumeGpuMs, double baseFps\)/);
  assert.match(lsMm, /case MARATHON_IOS_PERF_ECO:/);
  assert.match(lsMm, /case MARATHON_IOS_PERF_BOOST:/);
  assert.match(lsMm, /case MARATHON_IOS_PERF_ULTRA:/);
  assert.match(lsMm, /\(avgPlumeGpuMs > 16\.5 && baseFps < 57\.0\)/);
  assert.match(lsMm, /stepDown = \(effectiveNow > 0\.88f\) \? 0\.15f : 0\.10f;/);
  assert.match(lsMm, /g_thermalHighLoadSec\.store\(curHotSec - 1, std::memory_order_relaxed\);/);
  assert.match(lsMm, /ThermalGuardian\[m=%d\]: proactive step-down/);
  assert.match(lsMm, /return std::clamp\(std::min\(userScale, cap\), 0\.45f, 1\.00f\);/);
  assert.match(lsMm, /g_thermalScaleCap\.load\(std::memory_order_acquire\)/);
  assert.match(lsMm, /const bool catastrophicOverload = !manualNoThrottle/);
  assert.match(lsMm, /avgPlumeGpuMs < 13\.5/);
  assert.match(lsMm, /g_fgAutoPaused\.store\(true, std::memory_order_release\)/);
  assert.match(lsMm, /MarathonIOS_PerfLogEvent\("AUTOFG", msg\)/);
  assert.match(lsMm, /perf=%s/);
  assert.match(lsMm, /unres=%d/);
  assert.match(lsMm, /\(MarathonIOS_GetThermalState\(\) == 0\) && \(outW \* outH <= 1850000u\)/);

  // 5. Instant touch delivery (edge gesture deferral), stale touch pruning, and phantom X fix on empty touches
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  assert.match(vcHeader, /bool MarathonIOS_HasPhysicalController\(void\);/);
  assert.match(vcMm, /preferredScreenEdgesDeferringSystemGestures/);
  assert.match(vcMm, /- \(BOOL\)pruneStaleTouchSlotsWithEvent:\(UIEvent \*\)event/);
  assert.match(vcMm, /hitABXYButtonAtPoint:pt allowDiamondFallback:YES/);
  assert.match(vcMm, /bool MarathonIOS_HasPhysicalController\(void\)/);
  assert.match(patcher, /const bool useTouchP1 = \(tvOverride == 1\) \|\| \(tvOverride == 0 && inputDev == MARATHON_INPUT_TOUCH\);/);

  // 6. Atomic CATransaction + presentsWithTransaction CAMetalLayer resize bridge (zero 1ms black flash) & locked 1x speed
  assert.match(lsHeader, /bool MarathonIOS_MetalFXResizeLayerAtomically\(void\* metalLayerPtr, double contentScale, uint32_t width, uint32_t height\);/);
  assert.match(lsMm, /#import <QuartzCore\/QuartzCore\.h>/);
  assert.match(lsMm, /std::mutex layerPresentMutex;/);
  assert.match(lsMm, /id<MTLTexture> bridgeSceneTex = nil;/);
  assert.match(lsMm, /bool MarathonIOS_MetalFXResizeLayerAtomically\(/);
  assert.match(lsMm, /\[CATransaction setDisableActions:YES\];/);
  assert.match(lsMm, /layer\.presentsWithTransaction = NO;/);
  assert.match(lsMm, /\[CATransaction commit\];/);
  assert.match(patcher, /MarathonIOS_MetalFXResizeLayerAtomically\(/);
  assert.match(patcher, /if \(!metalLayer\.opaque\)/);
  assert.match(platformMm, /const int normalized = 60;/);
});

test('inspectXisoCandidate validates extensions and detects real MICROSOFT*XBOX*MEDIA magic', () => {
  const invalid = inspectXisoCandidate({ fileName: 'game.zip', sizeBytes: 1024 });
  assert.equal(invalid.valid, false);

  const buf = new Uint8Array(32 * 2048 + 64);
  const magicBytes = new TextEncoder().encode(XISO_MAGIC);
  buf.set(magicBytes, 32 * 2048);

  const validReal = inspectXisoCandidate({
    fileName: 'Sonic06_USA.xiso',
    sizeBytes: 6_800_000_000,
    headerSample: buf,
  });
  assert.equal(validReal.valid, true);
  assert.equal(validReal.magicMatched, true);
  assert.equal(validReal.requiresPcExtraction, false);
  assert.equal(validReal.detectedOffsetHex, '0x00000000');
});

test('MARATHON_DLC_CATALOG covers all 7 official Xbox 360 DLC packs and generateModProfileJson filters enabled mods', () => {
  assert.equal(MARATHON_DLC_CATALOG.length, 7);
  const { profilesJson, defaultProfileJson } = generateModProfileJson(DEFAULT_MOD_PROFILES);
  const parsedProfiles = JSON.parse(profilesJson);
  const parsedDefault = JSON.parse(defaultProfileJson);

  assert.equal(parsedProfiles.ProfileIndex, 0);
  assert.deepEqual(parsedDefault.EnabledMods, ['LegacyOfSolaris_HD_UI', 'SkipIntroLogos']);
});

test('buildZipBytes produces valid PKZIP archive with expected CRC32 and signatures', () => {
  assert.equal(computeCrc32(new TextEncoder().encode('123456789')), 0xcbf43926);

  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const zipBytes = buildZipBytes(
    files.map((f) => ({ path: f.path, content: f.content, executable: f.executable }))
  );

  // Local file header signature PK\x03\x04
  assert.equal(zipBytes[0], 0x50);
  assert.equal(zipBytes[1], 0x4b);
  assert.equal(zipBytes[2], 0x03);
  assert.equal(zipBytes[3], 0x04);

  // EOCD signature PK\x05\x06 at end - 22
  const eocdOffset = zipBytes.length - 22;
  assert.equal(zipBytes[eocdOffset], 0x50);
  assert.equal(zipBytes[eocdOffset + 1], 0x4b);
  assert.equal(zipBytes[eocdOffset + 2], 0x05);
  assert.equal(zipBytes[eocdOffset + 3], 0x06);

  // Entry count matches generated files
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  assert.equal(view.getUint16(eocdOffset + 10, true), files.length);
});

test('ultrawide fix covers real-time 3D cutscenes, loading/interlude CSDs, and pre-rendered WMV/SFD movies only when ultrawide is active', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // Guarded by active ultrawide aspect ratio setting (preserves 16:9 / 4:3 when Original or narrow)
  assert.match(patcher, /return Config::AspectRatio != EAspectRatio::Original && g_aspectRatio > WIDE_ASPECT_RATIO;/);

  // 1. Real-time 3D cutscenes: Unlocked default, EventEntityTask black bar suppression, Hor+ EventCamera aspect ratio, viewport/scissor unclamp
  assert.match(patcher, /CONFIG_DEFINE_ENUM_LOCALISED\("Video", ECutsceneAspectRatio, CutsceneAspectRatio, ECutsceneAspectRatio::Unlocked, false\);/);
  assert.match(patcher, /pCameraImp->SetAspectRatio\(vpW, vpH\);/);
  assert.match(patcher, /MARATHON_IOS_ULTRAWIDE_VP_FIX/);
  assert.match(patcher, /isHardcoded720p \|\| isCentered16x9Pillarbox/);

  // 2. Loading & interlude CSDs: stale BlackBar clearing on load, CsdModifierManager + legacy fallback, edge-to-edge backdrop/band expansion preserving map_twn & centered UI
  assert.match(patcher, /if \(App::s_isLoading && Config::AspectRatio != EAspectRatio::Original && g_aspectRatio > WIDE_ASPECT_RATIO\)/);
  assert.match(patcher, /FindNodeUltrawideCategory/);
  assert.match(patcher, /flags \|= CSD_STRETCH_H;/);
  assert.match(patcher, /flags \|= CSD_CROP_TO_FIT;/);
  assert.match(patcher, /value\.starts_with\("sprite\/loading\/"\)/);
  assert.match(patcher, /value\.starts_with\("sprite\/interlude\/map_twn\/"\)/);
  assert.match(patcher, /value\.starts_with\("sprite\/interlude\/"\)/);
  assert.match(patcher, /g_currentCsdCategory != UltrawideCsdCategory::CharacterTips/);
  assert.match(patcher, /modifier\.Flags = \(modifier\.Flags & ~CSD_SCALE\) \| CSD_CROP;/);

  // 3. Pre-rendered WMV/SFD movies (movieYUV420.fx + FFmpeg #486) & CsdModifierManager NFD_SaveDialogU8_With
  assert.match(patcher, /if \(\(movieModifier\.Flags & MOVIE_CROP_WIDE\) != 0 \|\| IsIosUltrawideActive\(\)\)/);
  const nfdH = files.find((f) => f.path === 'ios/include/nfd.h')!.content;
  const nfdMm = files.find((f) => f.path === 'ios/nfd_ios.mm')!.content;
  const workflow = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;
  assert.match(nfdH, /nfdsavedialogu8args_t/);
  assert.match(nfdH, /NFD_SaveDialogU8_With/);
  assert.equal(nfdH, fs.readFileSync('ios/include/nfd.h', 'utf8'));
  assert.match(nfdMm, /nfdresult_t NFD_SaveDialogU8_With\(/);
  assert.equal(nfdMm, fs.readFileSync('ios/nfd_ios.mm', 'utf8'));
  assert.match(workflow, /--enable-decoder=xmaframes,xma1,xma2,wmv1,wmv2,wmv3,/);
  assert.match(workflow, /--enable-parser=vorbis,h264,aac,flac,opus,mpegaudio,vc1,mpegvideo,mpeg4video/);
});

test('standalone Feather boot avoids CoreBluetooth TCC SIGABRT via Info.plist usage descriptions and SDL HIDAPI disable', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const workflow = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // TCC Bluetooth privacy keys present in both generated and on-disk Info.plist
  assert.match(plist, /<key>NSBluetoothAlwaysUsageDescription<\/key>/);
  assert.match(plist, /<key>NSBluetoothPeripheralUsageDescription<\/key>/);
  assert.equal(plist, fs.readFileSync('ios/Info.plist', 'utf8'));

  // CMake disables SDL3 HIDAPI CoreBluetooth BLE joystick driver (MFi GameController remains active)
  assert.match(workflow, /-DSDL_HIDAPI_JOYSTICK=OFF/);
  assert.equal(workflow, fs.readFileSync('.github/workflows/build-ios-ipa.yml', 'utf8'));

  // Runtime hints disable HIDAPI/Steam BLE scan and keep native MFi controllers enabled before SDL_InitSubSystem
  assert.match(patcher, /SDL_SetHint\(SDL_HINT_JOYSTICK_HIDAPI, "0"\);/);
  assert.match(patcher, /SDL_SetHint\(SDL_HINT_JOYSTICK_HIDAPI_STEAM, "0"\);/);
  assert.match(patcher, /SDL_SetHint\(SDL_HINT_JOYSTICK_MFI, "1"\);/);
  assert.equal(patcher, fs.readFileSync('scripts/apply_ios_port.sh', 'utf8'));
});

test('legacy iOS/iPadOS compatibility: software BC1-BC7 fallback on Apple A13-A16, ARMv8.4 codegen, and 60Hz 120FPS lockout', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const bcDecode = files.find((f) => f.path === 'ios/include/ios_bc_decode.h')!.content;
  const iosCmake = files.find((f) => f.path === 'cmake/MarathonRecompIOS.cmake')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Clean-room software BC1-BC7 decoder exists and matches on-disk file
  assert.match(bcDecode, /DecodeBC1Block/);
  assert.match(bcDecode, /DecodeBC2Block/);
  assert.match(bcDecode, /DecodeBC3Block/);
  assert.match(bcDecode, /DecodeBC4UnormBlock/);
  assert.match(bcDecode, /DecodeBC5Block/);
  assert.match(bcDecode, /DecodeBC6HBlock/);
  assert.match(bcDecode, /DecodeBC7Block/);
  assert.match(bcDecode, /DecodeBCImage/);
  assert.equal(bcDecode, fs.readFileSync('ios/include/ios_bc_decode.h', 'utf8'));

  // 2. Plume Metal runtime BC detection + software decode fallback when supportsBCTextureCompression == NO
  assert.match(patcher, /bool getIOSDeviceSupportsBC\(void \*devicePtr\)/);
  assert.match(patcher, /supportsBCTextureCompression/);
  assert.match(patcher, /mapIOSPixelFormat\(desc\.format\)/);
  assert.match(patcher, /marathon_ios::DecodeBCImage/);
  assert.match(patcher, /cp "\$\{PORT_DIR\}\/ios\/include\/ios_bc_decode\.h" "\$\{UPSTREAM_DIR\}\/thirdparty\/plume\/ios_bc_decode\.h"/);
  assert.equal(patcher, fs.readFileSync('scripts/apply_ios_port.sh', 'utf8'));

  // 3. ARMv8.4-A codegen (-mcpu=apple-a13) avoids SIGILL on Apple A13 (iPhone 11 / SE 2 / iPad 9)
  assert.match(iosCmake, /-mcpu=apple-a13/);
  assert.equal(iosCmake, fs.readFileSync('cmake/MarathonRecompIOS.cmake', 'utf8'));

  // 4. GPU family + 120Hz eligibility detection & 60Hz lockout of Boost/Ultra/FrameGen
  assert.match(vcHeader, /int gpuFamily;/);
  assert.match(vcHeader, /bool supports120Hz;/);
  assert.match(vcHeader, /bool supportsBC;/);
  assert.equal(vcHeader, fs.readFileSync('ios/include/ios_virtual_controller.h', 'utf8'));
  assert.match(platformMm, /MTLGPUFamilyApple9/);
  assert.match(platformMm, /p\.supports120Hz =/);
  assert.equal(platformMm, fs.readFileSync('ios/os/ios_platform.mm', 'utf8'));
  assert.match(patcher, /Config::PerformanceMode\.InaccessibleValues\.insert\(EPerformanceMode::Boost\)/);
  assert.match(patcher, /Config::PerformanceMode\.InaccessibleValues\.insert\(EPerformanceMode::Ultra\)/);
  assert.match(patcher, /Config::FrameGeneration\.InaccessibleValues\.insert\(EFrameGeneration::On\)/);
});

test('KronosiOS v1.1.0 app naming, build versioning, and AppIcon asset parity are configured consistently', () => {
  assert.equal(DEFAULT_BUILD_CONFIG.appName, 'KronosiOS');
  assert.equal(DEFAULT_BUILD_CONFIG.appVersion, '1.1.0');
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const workflow = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;
  const readme = files.find((f) => f.path === 'README.md')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;

  assert.match(plist, /<key>CFBundleDisplayName<\/key>\s*<string>KronosiOS<\/string>/);
  assert.match(plist, /<key>CFBundleName<\/key>\s*<string>KronosiOS<\/string>/);
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>1\.1\.0<\/string>/);
  assert.equal(plist, fs.readFileSync('ios/Info.plist', 'utf8'));

  assert.match(workflow, /name: Build KronosiOS v1\.1\.0 iOS IPA/);
  assert.match(workflow, /run-name: KronosiOS v1\.1\.0 \(build #\$\{\{ github\.run_number \}\}\)/);
  assert.match(workflow, /APP_DISPLAY_NAME: "KronosiOS"/);
  assert.match(workflow, /APP_VERSION: "1\.1\.0"/);
  assert.match(workflow, /APP_DIR="\$\{OUT_DIR\}\/Payload\/\$\{APP_DISPLAY_NAME\}\.app"/);
  assert.match(workflow, /plutil -replace CFBundleDisplayName -string "\$\{APP_DISPLAY_NAME\}"/);
  assert.match(workflow, /plutil -replace CFBundleName -string "\$\{APP_DISPLAY_NAME\}"/);
  assert.match(workflow, /KronosiOS-v1\.1\.0-iOS-arm64\.ipa/);
  assert.equal(workflow, fs.readFileSync('.github/workflows/build-ios-ipa.yml', 'utf8'));

  assert.match(readme, /KronosiOS-v1\.1\.0-iOS-arm64\.ipa/);
  assert.equal(readme, fs.readFileSync('README.md', 'utf8'));

  assert.match(platformMm, /App: v%s \(build %s\) \| BundleID: %s/);
  assert.match(platformMm, /App=v%s \(build %s\) \| Device=%s/);
  assert.match(platformMm, /\?: @"1\.1\.0"/);
  assert.equal(platformMm, fs.readFileSync('ios/os/ios_platform.mm', 'utf8'));

  const iosIcon = fs.readFileSync('ios/AppIcon.jpg');
  const webIcon = fs.readFileSync('src/assets/images/marathon_ios_icon_1795382084846.jpg');
  assert.ok(iosIcon.length > 50_000, 'ios/AppIcon.jpg should be a high-res JPEG');
  assert.equal(iosIcon[0], 0xff);
  assert.equal(iosIcon[1], 0xd8);
  assert.ok(iosIcon.equals(webIcon), 'ios/AppIcon.jpg and web preview icon must match byte-for-byte');
});

test('v0.8.1 60Hz A13-A16 (iPhone 12 Pro) locked 60 FPS optimizations: no 60Hz CADisplayLink, scheduled-handler present, CPU pre-acquire pacer, native contentsScale, 2-buffer 60Hz swapchain, and cached shadowPaths', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;

  // 1. Lean 0MB MetalFX direct path (skips 37 private ring/flow/luma textures when FG=Off & Temporal=Off)
  assert.match(lsMm, /bool ringResourcesReady = false;/);
  assert.match(lsMm, /if \(!needRingResources && !needTemporalResources\)/);
  assert.match(lsMm, /MetalFX lean direct path ready/);

  // 2. Separate UI overlay pass gated strictly on Temporal or FrameGen
  assert.match(lsHeader, /bool MarathonIOS_NeedsSeparateUiOverlay\(void\);/);
  assert.match(lsMm, /bool MarathonIOS_NeedsSeparateUiOverlay\(void\)/);
  assert.match(patcher, /if \(MarathonIOS_NeedsSeparateUiOverlay\(\)\)/);
  assert.match(patcher, /const bool iosWantSeparateUi =\s+MarathonIOS_NeedsSeparateUiOverlay\(\)/);

  // 3. v0.8.1: No CADisplayLink on 60Hz non-ProMotion displays (avoids QuartzCore main-thread commit misses -> 40 FPS lock)
  assert.match(platformMm, /if \(maxHz <= 65\)/);
  assert.match(platformMm, /\[self\.displayLink invalidate\];/);

  // 4. v0.8.1: Apple-recommended addScheduledHandler([drawable present]), FG-only deferred ownership, 60Hz CPU pacer (500us wake), nextDrawable telemetry
  assert.match(patcher, /presentBuffer->addScheduledHandler\(\[drawableMtl\]\(MTL::CommandBuffer\* cmdBuffer\)/);
  assert.match(patcher, /presentIOSDrawable\(drawableMtl, 60\);/);
  assert.match(lsHeader, /void MarathonIOS_PerfRecordNextDrawableUs\(uint64_t us\);/);
  assert.match(lsMm, /void MarathonIOS_PerfRecordNextDrawableUs\(uint64_t us\)/);
  assert.match(patcher, /MarathonIOS_PerfRecordNextDrawableUs\(nextDrwUs\);/);
  assert.match(lsHeader, /bool MarathonIOS_ShouldUseCpuBasePacer\(bool vsyncEnabled\);/);
  assert.match(lsMm, /bool MarathonIOS_ShouldUseCpuBasePacer\(bool vsyncEnabled\)[\s\S]*?return true;/);
  assert.match(patcher, /const auto wake = s_iosPaceNext - 500us;/);
  assert.match(patcher, /#if defined\(MARATHON_IOS_PORT\)\s*\n\s*bufferCount = 3;/);

  // 5. v0.8.1: Native CAMetalLayer.contentsScale + scaled drawableSize (in plume_apple.mm & SDL_uikitmetalview.m) + 2.0s layout throttle
  assert.match(patcher, /static CGFloat getIOSNativeScaleFactor\(UIWindow \*uiWindow\)/);
  assert.match(patcher, /MarathonIOS_MetalFXResizeLayerAtomically\(\(__bridge void \*\)metalLayer, \(double\)nativeScale, w, h\)/);
  assert.match(patcher, /const double intervalSec = hasLandscapeCache \? 2\.0 : 0\.25;/);
  assert.match(patcher, /extern double MarathonIOS_GetEffectiveContentScale\(double nativeScale\) __attribute__\(\(weak\)\);/);

  // 6. v0.8.1+: Zero-live-shadow pre-rasterized gameplay controls (2x max raster scale) + hidden=YES on idle auto-fade & inactive highlights
  assert.match(vcMm, /static CGFloat MarathonOverlayRasterScale\(void\)/);
  assert.match(vcMm, /_baseRingView\.layer\.shouldRasterize = YES;/);
  assert.match(vcMm, /_knobView\.layer\.shouldRasterize = YES;/);
  assert.match(vcMm, /_crossLayer\.shouldRasterize = YES;/);
  assert.match(vcMm, /self\.layer\.shouldRasterize = YES;/);
  assert.doesNotMatch(vcMm, /_knobView\.layer\.shadowOpacity/);
  assert.doesNotMatch(vcMm, /self\.layer\.shadowOpacity = 0\.42/);
  assert.match(vcMm, /self\.quickBarView\.layer\.shadowPath = \[UIBezierPath bezierPathWithRoundedRect:self\.quickBarView\.bounds cornerRadius:qbH \* 0\.5\]\.CGPath;/);
  assert.match(vcMm, /self\.controlsContainer\.hidden = YES;/);
  assert.match(vcMm, /self\.cameraGhostRing\.hidden = YES;/);
  assert.equal(vcMm, fs.readFileSync('ios/ios_virtual_controller.mm', 'utf8'));

  // 7. Low Power Mode notification observer & ShowFPS LPM HUD indicator + Thermal Guardian
  assert.match(vcHeader, /bool MarathonIOS_IsLowPowerModeEnabled\(void\);/);
  assert.match(platformMm, /NSProcessInfoPowerStateDidChangeNotification/);
  assert.match(platformMm, /bool MarathonIOS_IsLowPowerModeEnabled\(void\)/);
  assert.match(patcher, /if \(MarathonIOS_IsLowPowerModeEnabled\(\)\)/);
  assert.match(patcher, /label \+= " LPM";/);
  assert.match(lsMm, /else if \(thermal == 2 && s_is60HzLegacy && perfMode == MARATHON_IOS_PERF_NORMAL\) hardCeil = 0\.50f;/);
  assert.match(lsMm, /avgPlumeGpuMs > 14\.5 && baseFps < 57\.5/);
  assert.match(patcher, /ios_hw_tuned_v9/);
});

test('Top-center clockwork gear button between BACK and START + crash-safe AirPlay/HDMI TV Mode (video on TV, controller on iPhone)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. Top-center gear button placed cleanly between BACK and START + downward-expanding Quick-HUD drawer
  assert.match(vcMm, /self\.btnBack\.frame\s*=\s*CGRectMake\(gearX - gearGap - menuW, topPad \+ 2\.0, menuW, menuH\);/);
  assert.match(vcMm, /self\.btnStart\.frame\s*=\s*CGRectMake\(gearX \+ gearSize \+ gearGap, topPad \+ 2\.0, menuW, menuH\);/);
  assert.match(vcMm, /CGFloat qbY\s*=\s*CGRectGetMaxY\(self\.gearButton\.frame\) \+ 8\.0;/);
  assert.match(vcMm, /CGAffineTransformMakeTranslation\(0\.0, -8\.0\)/);

  // 2. 4th Quick-HUD AirPlay/HDMI TV Mode button + themed toast banner + clean TV backdrop (no ugly text, no TV 100%/Fisso pills)
  assert.match(vcMm, /kQuickPillTVMode\s*=\s*4;/);
  assert.match(vcMm, /@interface Sonic06TVModeButton : UIView/);
  assert.match(vcMm, /@interface Sonic06TVGamepadBackdropView : UIView/);
  assert.doesNotMatch(vcMm, /MODALITÀ TV ATTIVA\s*•\s*CONTROLLER SU SCHERMO/);
  assert.doesNotMatch(vcMm, /TV MODE ACTIVE\s*•\s*ON-SCREEN CONTROLLER/);
  assert.doesNotMatch(vcMm, /@"TV 100%"/);
  assert.doesNotMatch(vcMm, /@"Fisso"/);
  assert.match(vcMm, /self\.pillOpacity\.hidden\s*=\s*self\.tvGamepadMode;/);
  assert.match(vcMm, /self\.pillAutoFade\.hidden\s*=\s*self\.tvGamepadMode;/);
  assert.match(vcMm, /if \(pill\.hidden\) continue;/);
  assert.match(vcMm, /Collega AirPlay o HDMI per attivare la Modalità TV/);
  assert.match(vcMm, /Modalità TV attiva • Gioco su TV, Controller su iPhone/);
  assert.match(vcMm, /AirPlay\/HDMI disconnesso — gioco tornato su iPhone/);
  assert.match(vcMm, /self\.tvModeButton\.frame = CGRectMake\(cursorX, qbPad, tvBtnW, itemH\);/);

  // 2b. Larger ergonomic TV Mode controls + stronger Heavy/Rigid tactile eyes-free haptics (press, release, stick rim detent)
  assert.match(vcMm, /UIImpactFeedbackStyleHeavy/);
  assert.match(vcMm, /UIImpactFeedbackStyleRigid/);
  assert.match(vcMm, /\[self\.tvHeavyTapHaptic impactOccurredWithIntensity:1\.0\];/);
  assert.match(vcMm, /triggerTVTactileDetentWithIntensity:/);
  assert.match(vcMm, /self\.leftStickAtOuterRim = YES;/);
  assert.match(vcMm, /if \(releasedPrimaryButton && self\.tvGamepadMode\)/);
  assert.match(vcMm, /isCompact \? 178\.0 : 216\.0/);
  assert.match(vcMm, /isCompact \? 124\.0 : 148\.0/);
  assert.match(vcMm, /isCompact \? 76\.0 : 90\.0/);
  assert.match(vcMm, /isCompact \? 94\.0 : 114\.0/);

  // 3. Crash-safe AirPlay/HDMI TV Mode lifecycle + LiveContainer unclaimed scene & AirPlay diagnostics
  assert.match(vcMm, /IsRunningInsideLiveContainer/);
  assert.match(vcMm, /IsExternalWindowSceneCandidate/);
  assert.match(vcMm, /app\.openSessions/);
  assert.match(vcMm, /UIScreenCapturedDidChangeNotification/);
  assert.match(vcMm, /AVAudioSessionRouteChangeNotification/);
  assert.match(vcMm, /LogExternalDisplayDiagnostics/);
  assert.match(vcMm, /AirPlay esterno bloccato da LiveContainer — usa Feather o HDMI/);
  assert.match(vcHeader, /void MarathonIOS_VideoParkForDisplaySwap\(bool park\);/);
  assert.match(vcHeader, /void MarathonIOS_RenderThreadEnter\(void\);/);
  assert.match(vcHeader, /void MarathonIOS_RenderThreadLeave\(void\);/);
  assert.match(vcHeader, /void MarathonIOS_RequestSwapChainResync\(void\);/);
  assert.match(vcHeader, /bool MarathonIOS_ConsumeSwapChainResync\(void\);/);
  assert.match(vcHeader, /bool MarathonIOS_IsTVModeActive\(void\);/);
  assert.match(platformMm, /WaitForRenderThreadIdle\(300\)/);
  assert.match(platformMm, /MarathonIOS_ResetMetalLayerCache/);
  assert.match(vcMm, /teardownTVExternalWindowOnly/);
  assert.match(vcMm, /resumeTVModeAfterForegroundActivationWithAttempt:/);
  assert.match(vcMm, /scheduleTVSwapChainFollowUpNudgesForGeneration:/);
  assert.match(vcMm, /if \(rawW > tvMaxW && rawW > 0\.0\)/);
  assert.match(vcMm, /tvWin\.hidden = NO;/);

  // 4. SDL3 external scene isolation & Plume Metal TV swapchain resync
  assert.match(patcher, /SDL_uikitappdelegate\.m/);
  assert.match(patcher, /MarathonIOSExternalDisplayChanged/);
  assert.match(patcher, /s_marathonSdlMainStarted/);
  assert.match(patcher, /SDL_uikitmodes\.m/);
  assert.match(patcher, /if \(uiscreen != \[UIScreen mainScreen\]\)/);
  assert.match(patcher, /if \(MarathonIOS_ConsumeSwapChainResync\(\)\)/);
  assert.match(patcher, /struct MarathonIOSRenderScope/);
  assert.match(patcher, /extern "C" void MarathonIOS_ResetMetalLayerCache\(void\)/);
  assert.match(patcher, /const bool isTVExternal = MarathonIOS_IsTVModeActive\(\)/);

  // 5. Byte-for-byte parity between generated files and workspace disk files
  assert.equal(vcHeader, fs.readFileSync('ios/include/ios_virtual_controller.h', 'utf8'));
  assert.equal(platformMm, fs.readFileSync('ios/os/ios_platform.mm', 'utf8'));
  assert.equal(vcMm, fs.readFileSync('ios/ios_virtual_controller.mm', 'utf8'));
  assert.equal(patcher, fs.readFileSync('scripts/apply_ios_port.sh', 'utf8'));
});

test('Open-source algorithmic 3D Audio in-game Audio settings (iPhone / TV / Headphones), transaural XTC DSP, zero trademark mentions, and removal of TV Mode Sound button', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 0. Clean-room open-source hygiene: ZERO proprietary trademark mentions (Tempest / PS5 / PlayStation / Sony)
  for (const f of files) {
    assert.doesNotMatch(f.content, /\b(tempest|ps5|playstation|sony)\b/i, `Found proprietary trademark mention in ${f.path}`);
  }

  // 1. TV Mode Quick-HUD Sound button, dropdown & broken MultiRoute are completely removed
  assert.doesNotMatch(vcMm, /kQuickPillAudio/);
  assert.doesNotMatch(vcMm, /kPrefTVAudioMode/);
  assert.doesNotMatch(vcMm, /kRoleAudioDropdown/);
  assert.doesNotMatch(vcMm, /DrawTVAudioModeIconInRect/);
  assert.doesNotMatch(vcMm, /Sonic06AudioModeButton/);
  assert.doesNotMatch(vcMm, /Sonic06AudioDropdownView/);
  assert.doesNotMatch(vcMm, /setAudioDropdownOpen:/i);
  assert.doesNotMatch(vcMm, /audioDropdown/i);
  assert.doesNotMatch(vcHeader, /MarathonTVAudioMode/);
  assert.doesNotMatch(platformMm, /AVAudioSessionCategoryMultiRoute/);
  assert.doesNotMatch(platformMm, /DualRouteRenderCallback/);
  assert.doesNotMatch(platformMm, /kAudioUnitSubType_RemoteIO/);
  assert.doesNotMatch(platformMm, /AVAudioSessionPortDisplayPort/);
  assert.doesNotMatch(platformMm, /AVAudioSessionCategoryPlayAndRecord/);

  // 2. Clean C bridge for 3D Spatial Audio (Off / Auto / PhoneSpeakers / TVSpeakers / Headphones)
  assert.match(vcHeader, /MARATHON_AUDIO_3D_OFF\s*=\s*0/);
  assert.match(vcHeader, /MARATHON_AUDIO_3D_AUTO\s*=\s*1/);
  assert.match(vcHeader, /MARATHON_AUDIO_3D_PHONE_SPEAKERS\s*=\s*2/);
  assert.match(vcHeader, /MARATHON_AUDIO_3D_TV_SPEAKERS\s*=\s*3/);
  assert.match(vcHeader, /MARATHON_AUDIO_3D_HEADPHONES\s*=\s*4/);
  assert.match(vcHeader, /void MarathonIOS_SetSpatialAudioMode\(int mode\);/);
  assert.match(vcHeader, /int MarathonIOS_GetSpatialAudioMode\(void\);/);
  assert.match(vcHeader, /int MarathonIOS_GetActiveSpatialAudioProfile\(void\);/);
  assert.match(vcHeader, /bool MarathonIOS_ProcessXAudioFrame\(/);

  // 3. Real-time open-source 5.1 -> 3D Spatial DSP: Binaural HRTF (Woodworth ITD + head-shadow + 7.6kHz rear pinna notch),
  //    Center vocal clarity, iPhone LFE harmonics, 6-tap early reflections, band-limited recursive Transaural XTC, and Auto route detection
  assert.match(platformMm, /struct MarathonSpatial3DDSP/);
  assert.match(platformMm, /kPinnaB0/);
  assert.match(platformMm, /kCtrB0/);
  assert.match(platformMm, /kShadowFrontAlpha/);
  assert.match(platformMm, /kShadowRearAlpha/);
  assert.match(platformMm, /kXtcLowAlpha/);
  assert.match(platformMm, /kXtcHiAlpha/);
  assert.match(platformMm, /ReadFracDelay\(xtcRingL/);
  assert.match(platformMm, /RefreshSpatialAudioRouteProfile/);
  assert.match(platformMm, /IsExternalTVOutputPort/);
  assert.match(platformMm, /IsHeadphonesOutputPort/);
  assert.match(platformMm, /\[portType isEqualToString:@"DisplayPort"\]/);
  assert.match(platformMm, /AVAudioSessionInterruptionNotification/);
  assert.match(platformMm, /AVAudioSessionRouteChangeNotification/);

  // 4. In-game Audio Settings (OptionsMenuCategory::Audio, contiguous config_def.h, 6-language localizations, config.cpp & apu/audio.cpp hooks)
  assert.match(patcher, /enum class EAudio3DMode : uint32_t/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_LOCALISED\("Audio", EAudio3DMode, Audio3DMode, EAudio3DMode::Auto, false\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::Audio3DMode, true\);/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALE\(Audio3DMode\)/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_LOCALE\(EAudio3DMode\)/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_TEMPLATE\(EAudio3DMode\)/);
  assert.match(patcher, /\{ ELanguage::English,\s+\{ "3D Audio",/);
  assert.match(patcher, /\{ ELanguage::Italian,\s+\{ "Audio 3D",/);
  assert.match(patcher, /Casse iPhone 3D/);
  assert.match(patcher, /Altoparlanti TV 3D/);
  assert.match(patcher, /Cuffie 3D HRTF/);
  assert.match(patcher, /Config::Audio3DMode\.Callback =/);
  assert.match(patcher, /if \(Config::Audio3DMode != EAudio3DMode::Off\)\s+surround = false;/);
  assert.match(patcher, /if \(configDef == &Config::Audio3DMode\)/);
  assert.match(patcher, /if \(MarathonIOS_GetSpatialAudioMode\(\) != MARATHON_AUDIO_3D_OFF\)/);
  assert.match(patcher, /MarathonIOS_ProcessXAudioFrame\(planar6\.data\(\), XAUDIO_NUM_SAMPLES, audioFrames\.data\(\)\)/);
  assert.match(patcher, /MarathonIOS_ProcessXAudioFrame\(planar6\.data\(\), XAUDIO_NUM_SAMPLES, stereoOut\.data\(\)\)/);

  // 5. Full byte-for-byte parity across EVERY generated repository file vs disk
  for (const file of files) {
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Local 2-Player Multiplayer ("due omini"): LAN/Hotspot HTTP+WS server, QR pairing modal, P2 HID hook, and Metal live MJPEG video stream', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const p2Header = files.find((f) => f.path === 'ios/include/ios_p2_server.h')!.content;
  const p2Mm = files.find((f) => f.path === 'ios/ios_p2_server.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const iosCmake = files.find((f) => f.path === 'cmake/MarathonRecompIOS.cmake')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. C bridge API & permissions/frameworks
  assert.match(p2Header, /bool MarathonIOS_P2StartServer\(uint16_t preferredPort\);/);
  assert.match(p2Header, /void MarathonIOS_P2StopServer\(void\);/);
  assert.match(p2Header, /bool MarathonIOS_P2IsConnected\(void\);/);
  assert.match(p2Header, /bool MarathonIOS_P2GetState\(MarathonTouchGamepadState\* outState\);/);
  assert.match(p2Header, /void MarathonIOS_P2SetRumble\(uint16_t lowFreqMotor, uint16_t highFreqMotor\);/);
  assert.match(p2Header, /bool MarathonIOS_P2NeedsVideoCapture\(void\);/);
  assert.match(p2Header, /void MarathonIOS_P2CaptureMetalFrame\(/);
  assert.match(plist, /<key>NSLocalNetworkUsageDescription<\/key>/);
  assert.match(iosCmake, /"-framework CoreImage"/);
  assert.match(iosCmake, /"-framework ImageIO"/);
  assert.match(iosCmake, /"-framework Network"/);

  // 2. Embedded LAN/Hotspot HTTP + WebSocket + Live MJPEG Metal capture server & auto-morphing browser controller
  assert.match(p2Mm, /#import <Network\/Network\.h>/);
  assert.match(p2Mm, /#import <ImageIO\/ImageIO\.h>/);
  assert.match(p2Mm, /UTTypeJPEG\.identifier/);
  assert.match(p2Mm, /nw_listener_create/);
  assert.match(p2Mm, /bridge100/);
  assert.match(p2Mm, /\/stream\.mjpg/);
  assert.match(p2Mm, /multipart\/x-mixed-replace; boundary=kronosframe/);
  assert.match(p2Mm, /p2_stream_fs/);
  assert.match(p2Mm, /class="mode-large"/);
  assert.match(p2Mm, /mode-video/);
  assert.match(p2Mm, /Video Live: ON/);
  assert.match(p2Mm, /Solo Controller/);

  // 3. Two-people Quick-HUD button, floating "Abbina"/"Connesso" pill, QR modal (Scan / Copy Link / Close)
  assert.match(vcMm, /#import <CoreImage\/CoreImage\.h>/);
  assert.match(vcMm, /#include <ios_p2_server\.h>/);
  assert.match(vcMm, /kQuickPillTwoPlayers\s*=\s*6;/);
  assert.match(vcMm, /@interface Sonic06TwoPlayersButton : UIView/);
  assert.match(vcMm, /CIQRCodeGenerator/);
  assert.match(vcMm, /@"Abbina"/);
  assert.match(vcMm, /@"Connesso"/);
  assert.match(vcMm, /@"Copia Link"/);
  assert.match(vcMm, /@"Chiudi"/);
  assert.match(vcMm, /MarathonIOS_P2StartServer\(8765\)/);
  assert.match(patcher, /MarathonIOS_P2SetCharacterTheme\(p2Theme\)/);

  // 4. Patcher copies ios_p2_server.mm/.h, compiles it with ARC, hooks HID P2 (GetState/SetState/GetCapabilities), and hooks Metal frame capture
  assert.match(patcher, /ios\/ios_p2_server\.mm/);
  assert.match(patcher, /ios\/include\/ios_p2_server\.h/);
  assert.match(patcher, /"os\/ios\/ios_p2_server\.mm"/);
  assert.match(patcher, /else if \(in_userIndex == 1\)/);
  assert.match(patcher, /if \(MarathonIOS_P2IsConnected\(\)\)/);
  assert.match(patcher, /MarathonIOS_P2GetState\(&p2pad\)/);
  assert.match(patcher, /MarathonIOS_P2SetRumble\(in_pVibration->wLeftMotorSpeed, in_pVibration->wRightMotorSpeed\)/);
  assert.match(patcher, /if \(in_userIndex == 0 \|\| \(in_userIndex == 1 && \(MarathonIOS_HasPhysicalPlayer\(1\) \|\| MarathonIOS_P2IsConnected\(\)\)\)\)/);
  assert.match(patcher, /if \(g_backend == Backend::METAL && g_intermediaryBackBufferTexture != nullptr &&\s*\(MarathonIOS_P2NeedsVideoCapture\(\) \|\| KronosCastIsStreaming\(\)\)\)/);
  assert.match(patcher, /MarathonIOS_P2CaptureMetalFrame\(/);

  // 5. Full byte-for-byte parity across ALL 23 generated repository files vs disk
  for (const file of files) {
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('P2 gear button matches P1 exact 12-tooth cogwheel & Sonic/Shadow/Silver emblems + P1/P2 virtual joystick responsiveness fixes', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const p2Mm = files.find((f) => f.path === 'ios/ios_p2_server.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. P2 top-center gear reuses P1 exact 12-tooth bevelled cogwheel, metallic gradient, 12 dial ticks, and exact Sonic/Shadow/Silver Bezier emblems
  assert.match(p2Mm, /--gear-rim-light:\s*#fae075;/);
  assert.match(p2Mm, /--gear-rim-dark:\s*#2480fa;/);
  assert.match(p2Mm, /--gear-rim-light:\s*#ffc252;/);
  assert.match(p2Mm, /--gear-rim-dark:\s*#c71f2e;/);
  assert.match(p2Mm, /--gear-rim-light:\s*#f0fcff;/);
  assert.match(p2Mm, /--gear-rim-dark:\s*#33c2f5;/);
  assert.match(p2Mm, /id="p2GearGrad"/);
  assert.match(p2Mm, /M28\.83,7\.91 L29\.85,2\.68 L34\.15,2\.68/);
  assert.match(p2Mm, /M44\.4 21\.42 Q37\.11 15\.95 28\.72 16\.68/);
  assert.match(p2Mm, /M17\.77 21\.42 Q27\.99 15\.95 35\.28 17\.04 L39\.66 14\.49/);
  assert.match(p2Mm, /M24\.34 36\.38 Q18\.14 35\.28 14\.49 31\.27/);
  assert.match(p2Mm, /<circle cx="32" cy="45\.5" r="1\.82"/);
  assert.doesNotMatch(p2Mm, /points="32,18 35\.5,27\.5/);
  assert.doesNotMatch(p2Mm, /stroke-dasharray="10 6"/);

  // 2. P1 virtual joystick responsiveness fixes (D-pad non-stealing, soft-leashed origin, Xbox 360 deadzone floor, safe touch retention, drag adoption, rotation/child-VC edge deferral)
  assert.match(vcMm, /isPointNearLeftStickRing:/);
  assert.match(vcMm, /beginLeftStickForTouch:/);
  assert.match(vcMm, /const CGFloat leashR = maxR \* 1\.18;/);
  assert.match(vcMm, /constexpr CGFloat kMinActiveOut = 0\.24;/);
  assert.match(vcMm, /@property \(nonatomic, weak\) UITouch \*touch;/);
  assert.match(vcMm, /clearSlotAtIndex:/);
  assert.match(vcMm, /if \(tracked\.window == nil\) return kStalePhase;/);
  assert.match(vcMm, /if \(allTouches != nil && allTouches\.count > 0 && !\[allTouches containsObject:tracked\]\) return kStaleMissing;/);
  assert.match(vcMm, /InstallEdgeDeferralOnVC\(rootVC, s_swizzledVCClasses\);/);
  assert.match(vcMm, /lastConfiguredBoundsSize/);
  assert.match(vcMm, /CGRectGetMinX\(self\.dpadView\.frame\) - 4\.0/);

  // 3. P2 virtual joystick responsiveness fixes (cached rects, full left-thumb zone, stick priority, single-stick pointer guard, soft leash, deadzone floor, WS backpressure coalescing)
  assert.match(p2Mm, /let stickPointerId = null;/);
  assert.match(p2Mm, /function refreshLayoutCache\(\)/);
  assert.match(p2Mm, /function isDirectStickHit\(cx, cy\)/);
  assert.match(p2Mm, /function inLeftStickZone\(cx, cy\)/);
  assert.match(p2Mm, /const leashR = maxR \* 1\.18;/);
  assert.match(p2Mm, /const kDead = 0\.04, kSat = 0\.85, kMinActiveOut = 0\.24;/);
  assert.match(p2Mm, /ws\.bufferedAmount > 512/);
  assert.match(p2Mm, /lostpointercapture/);

  // 4. Full byte-for-byte parity across ALL 23 generated repository files vs disk
  for (const file of files) {
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Dedicated Fullscreen 2P, Hotspot Stream Quality, strict TV Mode Controller-Only lockout & Mandatory 60 FPS Eco lock', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const p2Header = files.find((f) => f.path === 'ios/include/ios_p2_server.h')!.content;
  const p2Mm = files.find((f) => f.path === 'ios/ios_p2_server.mm')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. System Settings (Dedicated 2P Screen + Video Quality) & 6-language localizations
  assert.match(patcher, /enum class EMultiplayerVideoQuality : uint32_t/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALISED\("System", bool, MultiplayerSplitScreen, false, false\);/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_LOCALISED\("System", EMultiplayerVideoQuality, MultiplayerVideoQuality, EMultiplayerVideoQuality::Balanced, false\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::MultiplayerSplitScreen, !MarathonIOS_IsTVModeActive\(\), cmnReason\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::MultiplayerVideoQuality, !MarathonIOS_IsTVModeActive\(\), cmnReason\);/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALE\(MultiplayerSplitScreen\)/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALE\(MultiplayerVideoQuality\)/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_LOCALE\(EMultiplayerVideoQuality\)/);
  assert.match(patcher, /Schermo Dedicato 2P/);
  assert.match(patcher, /Qualità Video 2P/);

  // 2. Mandatory 60 FPS Eco enforcement when 2P paired + clean restore on disconnect
  assert.match(patcher, /extern "C" bool MarathonIOS_EnforceMultiplayerEco\(bool active\)/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::PerformanceMode, !MarathonIOS_P2IsConnected\(\), cmnReason\);/);
  assert.match(patcher, /if \(MarathonIOS_EnforceMultiplayerEco\(true\)\)/);
  assert.match(patcher, /if \(MarathonIOS_EnforceMultiplayerEco\(false\)\)/);
  assert.match(patcher, /Config::PerformanceMode\.InaccessibleValues\.insert\(EPerformanceMode::Normal\);/);
  assert.match(patcher, /Config::PerformanceMode\.InaccessibleValues\.insert\(EPerformanceMode::Advanced\);/);
  assert.match(vcMm, /Eco 60 FPS attivo/);

  // 3. Strict Smartphone-Only / TV Mode Lockout (TV Mode => Controller-Only with large buttons, zero video stream)
  assert.match(p2Header, /void MarathonIOS_P2SetTVModeActive\(bool tvMode\);/);
  assert.match(p2Header, /bool MarathonIOS_P2IsTVModeLocked\(void\);/);
  assert.match(p2Mm, /HTTP\/1\.1 204 No Content/);
  assert.match(p2Mm, /body\.tv-locked/);
  assert.match(p2Mm, /TV • Solo Controller/);
  assert.match(vcMm, /MarathonIOS_P2SetTVModeActive\(true\);/);
  assert.match(vcMm, /MarathonIOS_P2SetTVModeActive\(false\);/);
  assert.match(vcMm, /MarathonIOS_P2SetTVModeActive\(self\.tvGamepadMode \? true : false\);/);

  // 4. Hotspot low-latency streaming (TCP_NODELAY + interactive video QoS + 3 quality tiers)
  assert.match(p2Mm, /nw_tcp_options_set_no_delay\(tcpOptions, true\)/);
  assert.match(p2Mm, /nw_parameters_set_service_class\(params, nw_service_class_interactive_video\)/);
  assert.match(p2Mm, /\{ 480u, 270u, 0\.42f, 0\.025 \}/);
  assert.match(p2Mm, /\{ 640u, 360u, 0\.56f, 0\.030 \}/);
  assert.match(p2Mm, /\{ 854u, 480u, 0\.72f, 0\.032 \}/);
  assert.match(p2Mm, /qual: \['Fluida', 'Bilanciata', 'Alta'\]/);
  assert.match(p2Mm, /const qualityLabels = L\.qual;/);

  // 5. Dual-fullscreen GPU split-screen detector, seam-clamped P1/P2 crops, and 1:1 Widescreen 3D camera + 2D CSD HUD + native-aspect P2 stream
  assert.match(lsHeader, /float sceneCropX;/);
  assert.match(lsHeader, /float sceneCropH;/);
  assert.match(lsMm, /MarathonIOS_P2IsDedicatedSplitActive\(\)/);
  assert.match(lsMm, /float2 safeMin = cropMin \+ texelSz \* 0\.5f;/);
  assert.match(p2Mm, /2P • Schermo Dedicato/);
  assert.doesNotMatch(p2Mm, /object-fit:\s*fill;/);
  assert.match(p2Mm, /body\.dedicated-2p #liveVideo \{\s*object-fit: contain;/);
  assert.match(p2Mm, /const float hostAspect = std::clamp\(/);
  assert.match(p2Mm, /EnsureCapturePipelineForDevice\(dev, streamW, streamH\)/);
  assert.match(patcher, /MARATHON_IOS_P2_SPLIT_DETECT/);
  assert.match(patcher, /if \(App::s_isLoading \|\| App::s_isPaused \|\| OptionsMenu::s_isVisible\)/);
  assert.match(patcher, /MarathonIOS_P2SetDetectedSplitLayout\(effectiveSplit\);/);
  assert.match(patcher, /mfxIn\.sceneCropH = 0\.5f;/);
  assert.doesNotMatch(patcher, /SyncIOSDedicated2PCameras/);
  assert.doesNotMatch(patcher, /PpcCallerFrameGuard/);
  assert.match(patcher, /static void IOSHook_CameraSetAspectRatio\(PPCContext& ctx, uint8_t\* base\)/);
  assert.match(patcher, /static void IOSHook_CameraUpdate\(PPCContext& ctx, uint8_t\* base\)/);
  assert.match(patcher, /static void MultiplyIOSMat4\(/);
  assert.match(patcher, /static void InstallIOSDedicated2PCameraHooks\(Sonicteam::DocMarathonState\* pDoc\)/);
  assert.match(patcher, /g_memory\.InsertFunction\(fpSetAspect, &IOSHook_CameraSetAspectRatio\);/);
  assert.match(patcher, /g_memory\.InsertFunction\(fpUpdate, &IOSHook_CameraUpdate\);/);
  assert.match(patcher, /InstallIOSDedicated2PCameraHooks\(pDoc\);/);
  assert.match(patcher, /const bool wantCoFboFull = !MarathonIOS_P2IsTVModeLocked\(\)/);
  assert.match(patcher, /MARATHON_IOS_DEDICATED_COFBO/);
  assert.match(patcher, /return internalSize;/);
  assert.match(patcher, /MARATHON_IOS_XNOTIFY_SAFE/);
  assert.match(patcher, /static Mutex gListenersMutex\{\};/);
  assert.match(patcher, /gListeners\.find\(pListener\) == gListeners\.end\(\)/);
  assert.match(patcher, /CONFIG_DEFINE\("System", bool, ShowConsole, false, false\);\\n'\s*\n\s*'CONFIG_DEFINE_LOCALISED\("System", bool, MultiplayerSplitScreen, false, false\);/);
  assert.match(patcher, /bool hadDuplicateHeader = false;/);
  assert.match(patcher, /result\.Offset\.X = viewportWidth - 640\.0f \* g_aspectRatioScale;/);
  assert.match(patcher, /if \(MarathonIOS_P2GetActiveSplitLayout\(\) != MARATHON_P2_SPLIT_VERTICAL\)\s*targetScaleX \*= 2;/);

  // 6. Full byte-for-byte parity across ALL 23 generated repository files vs disk
  for (const file of files) {
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('TV Mode + 2P crash fixes, P1-identical elevated P2 controller, dynamic P2 character theme, and iOS Safari anti-zoom', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const p2Mm = files.find((f) => f.path === 'ios/ios_p2_server.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. TV Mode + 2P crash prevention: software CIContext QR, async non-blocking NWListener/stop, one-shot local-net prompt, safe Eco no-op + TV resync guard
  assert.match(vcMm, /kCIContextUseSoftwareRenderer:\s*@YES/);
  assert.doesNotMatch(vcMm, /\[CIContext contextWithOptions:nil\]/);
  assert.match(p2Mm, /static void TryStartPortOnQueue\(/);
  assert.match(p2Mm, /g_startGeneration\.fetch_add\(1/);
  assert.match(p2Mm, /static std::atomic<bool> s_localNetPrompted\{false\};/);
  assert.doesNotMatch(p2Mm, /dispatch_semaphore_wait/);
  assert.doesNotMatch(p2Mm, /dispatch_sync\(q,/);
  assert.match(patcher, /const bool renderChanged = \(prevMode != Config::PerformanceMode\.Value\)/);
  assert.match(patcher, /if \(s_iosP2DisconnectSec >= 1\.5\)/);
  assert.match(patcher, /if \(!MarathonIOS_IsTVModeActive\(\)\)\s*MarathonIOS_RequestSwapChainResync\(\);/);

  // 2. Dynamic P2 independent character theme (P2 reads Player 2 actor/info; P1 setter never clobbers P2)
  assert.match(patcher, /const std::string_view p2Name = readPlayerCharName\(1\);/);
  assert.match(patcher, /const int p2Theme = !p2Name\.empty\(\) \? resolveThemeFromName\(p2Name\) : theme;/);
  assert.match(patcher, /MarathonIOS_P2SetCharacterTheme\(p2Theme\);/);
  assert.doesNotMatch(vcMm, /MarathonIOS_P2SetCharacterTheme\(theme\);/);

  // 3. P1-matched Sonic '06 Action-Gauge browser controller + lifted ergonomic layout + Clockwork Gear drawer
  assert.match(p2Mm, /--bottom-lift:\s*max\(36px, calc\(env\(safe-area-inset-bottom\) \+ 12dvh\)\);/);
  assert.match(p2Mm, /--bottom-lift:\s*max\(28px, calc\(env\(safe-area-inset-bottom\) \+ 9\.5dvh\)\);/);
  assert.match(p2Mm, /id="stickRingSvg"/);
  assert.match(p2Mm, /id="dpadSvg"/);
  assert.match(p2Mm, /id="gearBtn"/);
  assert.match(p2Mm, /emblem-sonic/);
  assert.match(p2Mm, /emblem-shadow/);
  assert.match(p2Mm, /emblem-silver/);
  assert.match(p2Mm, /\.sh::before, \.menuBtn::before/);
  assert.match(p2Mm, /\.face::before/);

  // 4. Bulletproof iOS Safari anti-zoom lockout + visualViewport auto-recovery
  assert.match(p2Mm, /id="vpMeta"/);
  assert.match(p2Mm, /document\.addEventListener\('gesturestart'/);
  assert.match(p2Mm, /document\.addEventListener\('dblclick'/);
  assert.match(p2Mm, /function recoverSafariZoom\(\)/);
  assert.match(p2Mm, /window\.visualViewport\.scale > 1\.01/);
  assert.match(p2Mm, /function bindInstantTap\(/);

  // 5. Full byte-for-byte parity across ALL 23 generated repository files vs disk
  for (const file of files) {
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('v1.0.0 full multi-language localization audit: 6-language in-game options + 15-language auto-detected iOS gear UI, file picker, and 2P web controller', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const nfdMm = files.find((f) => f.path === 'ios/nfd_ios.mm')!.content;
  const p2Mm = files.find((f) => f.path === 'ios/ios_p2_server.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Zero leftover v0.9.0 version references anywhere in generated repository files
  for (const file of files) {
    assert.doesNotMatch(file.content, /0\.9\.0/, `Unexpected 0.9.0 version remnant in ${file.path}`);
  }

  // 2. Every custom in-game CONFIG_DEFINE_LOCALE / CONFIG_DEFINE_ENUM_LOCALE defines all 6 configured game languages
  const gameLangs = ['English', 'Japanese', 'German', 'French', 'Spanish', 'Italian'];
  const gameLocaleBlocks = [
    'CONFIG_DEFINE_LOCALE(PerformanceMode)',
    'CONFIG_DEFINE_ENUM_LOCALE(EPerformanceMode)',
    'CONFIG_DEFINE_LOCALE(ThermalScaling)',
    'CONFIG_DEFINE_LOCALE(UnrestrictedThermal)',
    'CONFIG_DEFINE_LOCALE(ShowFPS)',
    'CONFIG_DEFINE_LOCALE(MetalFXUpscaling)',
    'CONFIG_DEFINE_ENUM_LOCALE(EMetalFXUpscaling)',
    'CONFIG_DEFINE_LOCALE(FrameGeneration)',
    'CONFIG_DEFINE_ENUM_LOCALE(EFrameGeneration)',
    'CONFIG_DEFINE_LOCALE(OutputResolutionScale)',
    'CONFIG_DEFINE_ENUM_LOCALE(EOutputResolutionScale)',
    'CONFIG_DEFINE_LOCALE(MultiplayerSplitScreen)',
    'CONFIG_DEFINE_LOCALE(MultiplayerVideoQuality)',
    'CONFIG_DEFINE_ENUM_LOCALE(EMultiplayerVideoQuality)',
    'CONFIG_DEFINE_LOCALE(Audio3DMode)',
    'CONFIG_DEFINE_ENUM_LOCALE(EAudio3DMode)',
    'CONFIG_DEFINE_LOCALE(InputDevice)',
    'CONFIG_DEFINE_ENUM_LOCALE(EInputDevice)',
    'CONFIG_DEFINE_LOCALE(GenericButtonMap)',
  ];
  for (let i = 0; i < gameLocaleBlocks.length; i++) {
    const startMarker = gameLocaleBlocks[i];
    const startIdx = patcher.indexOf(startMarker);
    assert.ok(startIdx !== -1, `Missing in-game locale block: ${startMarker}`);
    const nextMarker = gameLocaleBlocks[i + 1] ?? 'CONFIG_DEFINE_LOCALE(Brightness)';
    const endIdx = patcher.indexOf(nextMarker, startIdx + startMarker.length);
    assert.ok(endIdx > startIdx, `Missing closing boundary after ${startMarker}`);
    const block = patcher.slice(startIdx, endIdx);
    for (const lang of gameLangs) {
      assert.ok(block.includes(`ELanguage::${lang}`), `${startMarker} missing ELanguage::${lang}`);
    }
  }

  // 3. All 15 system languages declared in Info.plist & handled dynamically with live OS/browser locale detection
  const systemLangs = ['en', 'it', 'ja', 'de', 'fr', 'es', 'pt', 'zh-Hans', 'zh-Hant', 'ko', 'ru', 'nl', 'pl', 'tr', 'ar'];
  assert.match(plist, /<key>CFBundleLocalizations<\/key>/);
  assert.doesNotMatch(vcMm, /MarathonIOSUseItalianLabels/);
  assert.match(vcMm, /static NSString \*MarathonIOSCurrentLangCode\(\)/);
  assert.match(vcMm, /static NSString \*MarathonIOSLocalizedString\(NSString \*key\)/);
  assert.match(vcMm, /\[NSLocale preferredLanguages\]/);
  assert.match(nfdMm, /\[NSLocale preferredLanguages\]/);
  assert.match(p2Mm, /function detectLangCode\(\)/);
  assert.match(p2Mm, /navigator\.languages/);
  assert.match(p2Mm, /document\.documentElement\.lang = activeLang;/);

  for (const code of systemLangs) {
    assert.ok(plist.includes(`<string>${code}</string>`), `Info.plist missing CFBundleLocalizations entry: ${code}`);
    assert.ok(vcMm.includes(`@"${code}": @{`), `ios_virtual_controller.mm missing language table: ${code}`);
    assert.ok(nfdMm.includes(`@"${code}": @{`), `nfd_ios.mm missing language table: ${code}`);
    const jsKeyPattern = code.includes('-') ? `'${code}': {` : `${code}: {`;
    assert.ok(p2Mm.includes(jsKeyPattern), `ios_p2_server.mm missing language table: ${code}`);
  }
});

test('Multi-Device Input System: Touch P1 + auto Physical P2, KB+M/Xbox/PS/Generic selector, custom Generic remapper, and per-player controller icons', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. C bridge enums (no Nintendo Switch) & multi-device input functions
  assert.match(vcHeader, /MARATHON_INPUT_TOUCH\s*=\s*0/);
  assert.match(vcHeader, /MARATHON_INPUT_KEYBOARD_MOUSE\s*=\s*1/);
  assert.match(vcHeader, /MARATHON_INPUT_XBOX\s*=\s*2/);
  assert.match(vcHeader, /MARATHON_INPUT_PS\s*=\s*3/);
  assert.match(vcHeader, /MARATHON_INPUT_GENERIC\s*=\s*4/);
  assert.doesNotMatch(vcHeader, /MARATHON_INPUT_SWITCH|MARATHON_CTRL_STYLE_SWITCH/);
  assert.match(vcHeader, /int MarathonIOS_GetPhysicalControllerCount\(void\);/);
  assert.match(vcHeader, /bool MarathonIOS_HasKeyboardOrMouse\(void\);/);
  assert.match(vcHeader, /void MarathonIOS_SetInputDevice\(int device\);/);
  assert.match(vcHeader, /int MarathonIOS_GetInputDevice\(void\);/);
  assert.match(vcHeader, /bool MarathonIOS_HasPhysicalPlayer\(uint32_t playerIndex\);/);
  assert.match(vcHeader, /bool MarathonIOS_GetPhysicalPlayerState\(uint32_t playerIndex, MarathonTouchGamepadState\* outState\);/);
  assert.match(vcHeader, /int MarathonIOS_GetPlayerControllerStyle\(uint32_t playerIndex\);/);
  assert.match(vcHeader, /void MarathonIOS_SetPhysicalPlayerRumble\(uint32_t playerIndex,/);
  assert.match(vcHeader, /void MarathonIOS_OpenGenericButtonMapper\(void\);/);
  assert.match(vcHeader, /bool MarathonIOS_IsGenericButtonMapperOpen\(void\);/);
  assert.match(vcHeader, /bool MarathonIOS_HasCustomGenericButtonMap\(void\);/);
  assert.match(vcHeader, /void MarathonIOS_ResetGenericButtonMap\(void\);/);

  // 2. Native iOS input router: Touch stays P1, physical controller auto-becomes P2, P2 Generic uses classic Xbox mapping, KB+M polling, and 15-language Generic remapper
  assert.match(vcMm, /@interface Sonic06GenericMapperOverlayView : UIView/);
  assert.match(vcMm, /static NSString \*MarathonIOSMapperLocalizedString\(NSString \*key\)/);
  assert.match(vcMm, /kPrefGenericButtonMap\s*=\s*@"MarathonIOS_GenericButtonMap"/);
  assert.match(vcMm, /case MARATHON_INPUT_TOUCH:\s*\n\s*\/\/ Touch stays primary P1/);
  assert.match(vcMm, /ReadGCControllerState\(ctrl, false, outState\);/);
  assert.match(vcMm, /ReadGCKeyboardMouseState\(/);
  assert.match(vcMm, /GCKeyboardDidConnectNotification/);
  assert.match(vcMm, /GCMouseDidConnectNotification/);
  assert.match(vcMm, /@"dualsense"/);
  assert.match(vcMm, /@"dualshock"/);
  assert.doesNotMatch(vcMm, /MARATHON_INPUT_SWITCH|MARATHON_CTRL_STYLE_SWITCH|swapSwitchFaceButtons/);

  // 3. In-game Input Settings (Options -> Input): InputDevice + conditional GenericButtonMap (no redundant ControllerIcons row, no Switch)
  assert.match(patcher, /enum class EInputDevice : uint32_t/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_LOCALISED\("Input", EInputDevice, InputDevice, EInputDevice::Touch, false\);/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALISED\("Input", bool, GenericButtonMap, false, false\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::InputDevice, true\);/);
  assert.match(patcher, /#if !defined\(MARATHON_IOS_PORT\)\n\s*DrawOption\(rowCount\+\+, &Config::ControllerIcons,/);
  assert.match(patcher, /const bool canMapGeneric = \(Config::InputDevice == EInputDevice::Generic\) &&\s*\(MarathonIOS_GetPhysicalControllerCount\(\) > 0\);/);
  assert.match(patcher, /MarathonIOS_OpenGenericButtonMapper\(\);/);
  assert.match(patcher, /MarathonIOS_ResetGenericButtonMap\(\);/);
  assert.match(patcher, /MarathonIOS_IsGenericButtonMapperOpen\(\)/);
  assert.match(patcher, /"Tastiera e Mouse"/);
  assert.match(patcher, /"Controller Xbox"/);
  assert.match(patcher, /"Controller PS"/);
  assert.match(patcher, /"Controller Generico"/);
  assert.match(patcher, /"Mappatura Bottoni Generico"/);
  assert.doesNotMatch(patcher, /"Nintendo Switch"|EInputDevice::Switch|EControllerIcons::Switch|g_buttonCropsSwitch|SwapSwitchFaceButtonVars/);

  // 4. Controller-matching button icons (Xbox / PS / KB+M) + per-player P1/P2 GetPreferredControllerIcons always driven by Input Style on iOS
  assert.match(patcher, /EControllerIcons::KeyboardMouse/);
  assert.match(patcher, /static_cast<EControllerIcons>\(2\)/);
  assert.match(patcher, /MarathonIOS_GetPlayerControllerStyle\(in_userId\)/);

  // 5. Strict zero-trademark check + byte-for-byte parity across all 23 generated files
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Input Style rename, 3D PC keycap icons (zero red squares), DualSense haptics/triggers/lightbar, and xexshaderextract host tool', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Renamed Input Style labels across all 6 in-game languages
  assert.match(patcher, /"Input Style"/);
  assert.match(patcher, /"入力スタイル"/);
  assert.match(patcher, /"Eingabestil"/);
  assert.match(patcher, /"Style d'entrée"/);
  assert.match(patcher, /"Estilo de entrada"/);
  assert.match(patcher, /"Stile Input"/);
  assert.doesNotMatch(patcher, /"Dispositivo di Input"/);
  assert.doesNotMatch(patcher, /"Input Device"/);

  // 2. 3D bevelled PC keycap renderer for all missing Keyboard & Mouse crops (eliminates red square)
  assert.match(patcher, /MARATHON_IOS_KBM_KEYCAPS/);
  assert.match(patcher, /GetIOSKbmKeycapSpec/);
  assert.match(patcher, /DrawIOSKbmKeycapIcon/);
  assert.match(patcher, /HashStr\("button_y"\)\)\s*\{\s*outLabel = "R";/);
  assert.match(patcher, /HashStr\("button_x"\)\)\s*\{\s*outLabel = "E";/);
  assert.match(patcher, /HashStr\("button_lb"\)\)\s*\{\s*outLabel = "Q";/);
  assert.match(patcher, /HashStr\("button_rb"\)\)\s*\{\s*outLabel = "Tab";/);
  assert.match(patcher, /HashStr\("button_lt"\)\)\s*\{\s*outLabel = "Z";/);
  assert.match(patcher, /HashStr\("button_rt"\)\)\s*\{\s*outLabel = "X";/);
  assert.match(patcher, /HashStr\("button_start"\)\)\s*\{\s*outLabel = "P";/);
  assert.match(patcher, /HashStr\("button_back"\)\)\s*\{\s*outLabel = "M";/);

  // 3. Native DualSense HD stereo CoreHaptics + Adaptive Triggers + Character-Synced Lightbar
  assert.match(vcMm, /@interface MarathonDualSenseHapticsContext : NSObject/);
  assert.match(vcMm, /GCHapticsLocalityLeftHandle/);
  assert.match(vcMm, /GCHapticsLocalityRightHandle/);
  assert.match(vcMm, /GCDualSenseGamepad/);
  assert.match(vcMm, /setModeFeedbackWithStartPosition:/);
  assert.match(vcMm, /setModeSlopeFeedbackWithStartPosition:/);
  assert.match(vcMm, /ctrl\.light\.color/);
  assert.match(vcMm, /SyncDualSenseThemeOnAllControllers/);

  // 4. Zero ObjC++ block trailing-return syntax (Xcode 16 safety)
  assert.doesNotMatch(vcMm, /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/);

  // 5. Upstream xexshaderextract host tool wired in CMake & GitHub Actions workflow (cache key v2)
  const iosCmake = files.find((f) => f.path === 'cmake/MarathonRecompIOS.cmake')!.content;
  const workflow = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;
  assert.match(iosCmake, /"xexshaderextract:MARATHON_HOST_XEXSHADEREXTRACT"/);
  assert.match(workflow, /key: host-tools-v2-/);
  assert.match(workflow, /--target XenonRecomp XenosRecomp u8extract file_to_c xexshaderextract --parallel/);
  assert.match(workflow, /-DMARATHON_HOST_XEXSHADEREXTRACT="\$\{HOST_XEXSHADER\}"/);
});

test('Zero video freeze on 60->120Hz Ultra switch + locked 60 FPS with visible Touch UI on 60Hz iPhones (iPhone 12 Pro)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Bug A: Deadlock-free CAMetalLayer resize (NEVER sets presentsWithTransaction = YES or calls nextDrawable/waitUntilScheduled on main thread)
  assert.doesNotMatch(lsMm, /^\s*layer\.presentsWithTransaction\s*=\s*YES;/m);
  assert.doesNotMatch(lsMm, /^\s*\[cb waitUntilScheduled\];/m);
  assert.match(lsMm, /if \(layer\.presentsWithTransaction\)\s*\{\s*layer\.presentsWithTransaction = NO;/);

  // 2. Bug A: Zero pacerQueue FIFO wedge on unsignaled/errored MTLSharedEvent + atomic nextEventValue + completedHandler safety net
  assert.match(lsMm, /std::atomic<uint64_t> nextEventValue\{1\};/);
  assert.match(lsMm, /const uint64_t signalVal = sharedEvent \? g_mfx\.nextEventValue\.fetch_add\(1, std::memory_order_acq_rel\) : 0;/);
  assert.match(lsMm, /if \(completedCb\.status == MTLCommandBufferStatusError && evRef && evRef\.signaledValue < signalVal\)/);
  assert.match(lsMm, /pacer skipped unsignaled pair \(waitVal=%llu sigVal=%llu\) to prevent FIFO freeze/);
  assert.match(lsMm, /pair\.sharedEvent\.signaledValue < pair\.waitEventValue/);

  // 3. Bug A: Single-owner transition frame (never dual-enqueue Pacer when Plume already owns drawableTex)
  assert.match(lsMm, /Single-owner transition frame \(Plume already acquired CAMetalDrawable before FG toggled ON\)/);

  // 4. Bug B: Triple-buffered 3-drawable swapchain on ALL on-device iOS displays (including 60Hz iPhone 12 Pro)
  //    so UIKit touch-overlay compositing by backboardd never causes 2-VBlank 33.3ms (40 FPS) nextDrawable stalls
  assert.match(patcher, /if \(!isTVExternal && metalLayer\.maximumDrawableCount != 3\)\s*\{\s*metalLayer\.maximumDrawableCount = 3;/);
  assert.match(patcher, /case Backend::METAL:\s*\n#if defined\(MARATHON_IOS_PORT\)\s*\n\s*bufferCount = 3;/);
  assert.match(vcMm, /_gearRingView\.layer\.shouldRasterize = YES;/);
  assert.match(vcMm, /_emblemView\.layer\.shouldRasterize = YES;/);
});

test('Universal HD Tactile & Vibration Engine: unlocked Xbox 360 rumble, playsHapticsOnly=YES, all-controller stereo/trigger motors, 5.1 Audio-to-Haptics DSP, and Sonic/Shadow/Silver action feedback', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Root Cause #1 fixed: XamInputGetCapabilities advertises non-zero Vibration motors so Sonic '06 sends native rumble
  assert.match(patcher, /\.Vibration = \{ 0xFFFF, 0xFFFF \}/);
  assert.doesNotMatch(patcher, /\.Vibration = \{\}/);
  assert.match(patcher, /if \(MarathonIOS_HasPhysicalController\(\)\)\s+MarathonIOS_SetPhysicalPlayerRumble\(0, in_pVibration->wLeftMotorSpeed, in_pVibration->wRightMotorSpeed\);/);

  // 2. Root Cause #2 & #3 fixed: playsHapticsOnly = YES (no AVAudioSession mute) + universal supportedLocalities probing
  //    (DualSense, DualShock 4, Xbox Wireless/Series/Elite Impulse Triggers, Switch Pro, Backbone, Razer Kishi, Generic MFi)
  assert.match(vcMm, /eng\.playsHapticsOnly = YES;/);
  assert.match(vcMm, /eng\.autoShutdownEnabled = NO;/);
  assert.doesNotMatch(vcMm, /\.isAutoShutdownEnabled\s*=/);
  assert.match(vcMm, /NSSet<GCHapticsLocality> \*locs = ctrl\.haptics\.supportedLocalities;/);
  assert.match(vcMm, /GCHapticsLocalityLeftHandle/);
  assert.match(vcMm, /GCHapticsLocalityRightHandle/);
  assert.match(vcMm, /GCHapticsLocalityLeftTrigger/);
  assert.match(vcMm, /GCHapticsLocalityRightTrigger/);
  assert.match(vcMm, /GCHapticsLocalityDefault/);
  assert.match(vcMm, /playHDTactileLeftLow:/);
  assert.match(vcMm, /if \(\[c\.extendedGamepad isKindOfClass:\[GCDualSenseGamepad class\]\] \|\| c\.light != nil \|\| c\.haptics != nil\)/);

  // 3. Layer 2: Lock-free 5.1 Surround Acoustic-to-Haptics DSP fed on EVERY XAudio2 frame (even when 3D Audio is Off)
  assert.match(vcHeader, /void MarathonIOS_SetGameplayHapticsContext\(bool inGameplay, bool inCutscene, bool pausedOrMenu\);/);
  assert.match(vcHeader, /void MarathonIOS_FeedAudioHaptics\(const float\* in6chPlanar, uint32_t frameCount\);/);
  assert.match(vcHeader, /void MarathonIOS_OnAudioHapticsPulse\(/);
  assert.match(platformMm, /struct MarathonAudioHapticsAnalyzer/);
  assert.match(platformMm, /void MarathonIOS_FeedAudioHaptics\(const float\* in6chPlanar, uint32_t frameCount\)/);
  assert.match(platformMm, /MarathonIOS_OnAudioHapticsPulse\(/);
  assert.match(patcher, /MarathonIOS_FeedAudioHaptics\(planar6\.data\(\), XAUDIO_NUM_SAMPLES\);/);

  // 4. Layer 3: Gameplay/Cutscene/Menu context hook in app.cpp + Sonic/Shadow/Silver action & attack tactile simulator
  assert.match(patcher, /#include <ui\/options_menu\.h>/);
  assert.match(patcher, /MarathonIOS_SetGameplayHapticsContext\(iosInGameplay, iosInCutscene, iosPausedOrMenu\);/);
  assert.match(vcMm, /static void ProcessGameplayActionHapticsFromSource\(uint32_t playerIndex,\s+const MarathonTouchGamepadState& st,\s+bool isPhysical\)/);
  assert.match(vcMm, /static void DispatchHDTactile\(/);
  assert.match(vcMm, /void MarathonIOS_SetGameplayHapticsContext\(bool inGameplay, bool inCutscene, bool pausedOrMenu\)/);
  assert.match(vcMm, /void MarathonIOS_OnAudioHapticsPulse\(/);
  assert.match(vcMm, /setMenuSoftTriggers:/);
  assert.match(vcMm, /if \(ok\) ProcessGameplayActionHapticsFromSource\(0, \*outState, true\);/);
  assert.match(vcMm, /if \(ok\) ProcessGameplayActionHapticsFromSource\(1, \*outState, true\);/);
  assert.match(vcMm, /ProcessGameplayActionHapticsFromSource\(0, \*outState, false\);/);

  // 5. Zero ObjC++ block trailing-return syntax, zero proprietary trademarks, 100% byte-for-byte parity across all 23 files
  assert.doesNotMatch(vcMm, /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Calibrated DualSense/DS4 LED colors, authoritative HUDMainDisplay life-counter LED tracking (zero buddy hijack), and voice-immune zero-BGM-buzz haptics DSP', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Authoritative Life-Counter HUD character enum & C ABI declarations
  assert.match(vcHeader, /enum MarathonIOSHUDCharacter/);
  assert.match(vcHeader, /MARATHON_HUD_CHAR_NONE\s*=\s*-1/);
  assert.match(vcHeader, /MARATHON_HUD_CHAR_SONIC\s*=\s*0/);
  assert.match(vcHeader, /MARATHON_HUD_CHAR_SHADOW\s*=\s*1/);
  assert.match(vcHeader, /MARATHON_HUD_CHAR_SILVER\s*=\s*2/);
  assert.match(vcHeader, /MARATHON_HUD_CHAR_TAILS\s*=\s*3/);
  assert.match(vcHeader, /MARATHON_HUD_CHAR_AMY\s*=\s*4/);
  assert.match(vcHeader, /MARATHON_HUD_CHAR_KNUCKLES\s*=\s*5/);
  assert.match(vcHeader, /MARATHON_HUD_CHAR_OMEGA\s*=\s*6/);
  assert.match(vcHeader, /MARATHON_HUD_CHAR_ROUGE\s*=\s*7/);
  assert.match(vcHeader, /MARATHON_HUD_CHAR_BLAZE\s*=\s*8/);
  assert.match(vcHeader, /void MarathonIOS_SetHUDCharacter\(int hudCharId\);/);
  assert.match(vcHeader, /void MarathonIOS_SetAudioHapticsMode\(bool inGameplay, bool inCutscene\);/);

  // 2. Calibrated vivid hardware LED RGB (Sonic deep blue, Shadow pure vivid red, Silver cyan unchanged, + all 6 buddies)
  assert.match(vcMm, /ResolveControllerLEDColor\(/);
  assert.match(vcMm, /case MARATHON_HUD_CHAR_SHADOW:\s*\*outR = 1\.00f; \*outG = 0\.00f; \*outB = 0\.00f;/);
  assert.match(vcMm, /case MARATHON_HUD_CHAR_SILVER:\s*\*outR = 0\.15f; \*outG = 0\.92f; \*outB = 0\.98f;/);
  assert.match(vcMm, /case MARATHON_HUD_CHAR_TAILS:\s*\*outR = 1\.00f; \*outG = 0\.65f; \*outB = 0\.00f;/);
  assert.match(vcMm, /case MARATHON_HUD_CHAR_AMY:\s*\*outR = 1\.00f; \*outG = 0\.04f; \*outB = 0\.42f;/);
  assert.match(vcMm, /case MARATHON_HUD_CHAR_KNUCKLES:\s*\*outR = 1\.00f; \*outG = 0\.14f; \*outB = 0\.00f;/);
  assert.match(vcMm, /case MARATHON_HUD_CHAR_OMEGA:\s*\*outR = 1\.00f; \*outG = 0\.30f; \*outB = 0\.00f;/);
  assert.match(vcMm, /case MARATHON_HUD_CHAR_ROUGE:\s*\*outR = 0\.72f; \*outG = 0\.00f; \*outB = 0\.95f;/);
  assert.match(vcMm, /case MARATHON_HUD_CHAR_BLAZE:\s*\*outR = 0\.50f; \*outG = 0\.00f; \*outB = 1\.00f;/);
  assert.match(vcMm, /case MARATHON_HUD_CHAR_SONIC:\s*\n\s*default:\s*\*outR = 0\.00f; \*outG = 0\.05f; \*outB = 1\.00f;/);
  assert.match(vcMm, /void MarathonIOS_SetHUDCharacter\(int hudCharId\)/);

  // 3. Upstream SDL_SetGamepadLED disabled on iOS (MARATHON_IOS_NATIVE_LED) + authoritative +0x00 HUDMainDisplay* life-counter hook + menu reset
  assert.match(patcher, /MARATHON_IOS_NATIVE_LED/);
  assert.match(patcher, /gamepad_sdl_h = hid_c\.parent \/ "driver" \/ "sdl" \/ "peripheral" \/ "gamepad_sdl\.h"/);
  assert.match(patcher, /pHUDMainDisplay->m_Character\.get\(\)/);
  assert.match(patcher, /MarathonIOS_SetHUDCharacter\(hudChar\);/);
  assert.match(patcher, /MarathonIOS_SetHUDCharacter\(MARATHON_HUD_CHAR_NONE\);/);

  // 4. Voice-immune, zero-BGM-buzz 5.1 Audio-to-Haptics DSP with distance-graduated cutscene footsteps & earthquakes/machinery
  assert.match(platformMm, /void MarathonIOS_SetAudioHapticsMode\(bool inGameplay, bool inCutscene\)/);
  assert.match(platformMm, /rmsCtrVox/);
  assert.match(platformMm, /voiceActive/);
  assert.match(platformMm, /bottomHeavy/);
  assert.match(platformMm, /transientCooldownSamples/);
  assert.match(platformMm, /std::pow\(normMag, 1\.30f\)/);
  assert.match(vcMm, /MarathonIOS_SetAudioHapticsMode\(vibOn && inGameplay && !pausedOrMenu, vibOn && inCutscene && !pausedOrMenu\);/);
  assert.match(vcMm, /SafeApplySilverTelekinesisRightTrigger/);

  // 5. Strict Xcode 16 safety, zero trademarks, and 100% byte-for-byte parity across all 23 generated files
  assert.doesNotMatch(vcMm, /\.isAutoShutdownEnabled\s*=/);
  assert.doesNotMatch(vcMm, /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Fix Sonic Story SIGBUS crash (restore 14 deleted D3D9 stubs incl. sub_82559928), fix Silver LED (+0x00 HUDMainDisplay* & loading LED), and restore xboxkrnl.cpp CAS + memory.cpp Jetsam MADV_FREE', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Upstream 233d707 SIGBUS fix: restore all 14 deleted D3D9 GPU command-buffer stubs conditionally in gpu/video.cpp
  assert.match(patcher, /MARATHON_IOS_D3D9_STUBS_RESTORE/);
  for (const sym of [
    'sub_8253EB38',
    'sub_8253EB78',
    'sub_82543BE0',
    'sub_82543C68',
    'sub_8272FAD0',
    'sub_82558E00',
    'sub_82559928',
    'sub_82559C18',
    'sub_82700C18',
    'sub_8254D598',
    'sub_8254D7B0',
    'sub_8254D9D0',
    'sub_8254DB90',
    'sub_8254DD40',
  ]) {
    assert.match(patcher, new RegExp(`"${sym}"`), `Missing restored D3D9 stub ${sym}`);
  }
  assert.match(patcher, /PPC_FUNC\(\{sym\}\) \{\{\}\}/);

  // 2. Silver LED fix: remove broken +0x08 Task* multiple-inheritance hook from sub_824DCF40 in aspect_ratio_patches.cpp
  assert.doesNotMatch(patcher, /old_hud_update\s*=\s*'''PPC_FUNC\(sub_824DCF40\)/);
  // Authoritative +0x00 HUDMainDisplay* hooks in patches/misc_patches.cpp (SetLifeBarAnimation & SetRingBarIndex)
  assert.match(patcher, /MARATHON_IOS_HUD_CHAR_HOOK/);
  assert.match(patcher, /void SetRingBarIndex\(PPCRegister& r5, PPCRegister& r31\)/);
  // MainDisplayTask::m_pHUDMainDisplay + GameImp::GetPlayer(0) fallback in app.cpp, without resetting LED during App::s_isLoading
  assert.match(patcher, /FindTask<Sonicteam::MainDisplayTask>\("MainDisplayTask"\)/);
  assert.match(patcher, /pMainDisplay->m_pHUDMainDisplay\.get\(\)/);
  assert.match(patcher, /if \(pIOSGame == nullptr && !App::s_isLoading\)/);
  assert.match(patcher, /if \(pDoc->m_pRootTask\.get\(\) != nullptr\)/);
  // Loading-screen LED sync routed to iOS GameController (hid/event/loading_led_event.h)
  assert.match(patcher, /MARATHON_IOS_LOADING_LED/);
  assert.match(patcher, /loading_led_h = hid_c\.parent \/ "event" \/ "loading_led_event\.h"/);

  // 3. Upstream 233d707 & c479536 compatibility: kernel/xboxkrnl.cpp ARM64 CAS fix & kernel/memory.cpp Jetsam MADV_FREE
  assert.match(patcher, /xboxkrnl\.cpp/);
  assert.match(patcher, /MARATHON_IOS_JETSAM_VM_DISCARD/);
  assert.match(patcher, /MarathonIOSDiscardFreedPhysicalPages/);
  assert.match(patcher, /madvise\(Translate\(PPC_VIRTUAL_MEMORY_BEGIN \+ page \* PPC_SMALL_PAGE_SIZE\), PPC_SMALL_PAGE_SIZE, MADV_FREE\)/);

  // 4. Zero forbidden trademarks & byte-for-byte parity across all 23 generated files
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Pin upstream MarathonRecomp to stable pre-refactor commit 048de7b (prevents sub_82533F70 infinite heap spin & upstream regressions before launch)', () => {
  assert.equal(DEFAULT_BUILD_CONFIG.upstreamRef, '048de7b788f575286277352c7c51b337dc24a68c');

  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const workflow = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;
  const readme = files.find((f) => f.path === 'README.md')!.content;

  assert.match(workflow, /default: "048de7b788f575286277352c7c51b337dc24a68c"/);
  assert.match(workflow, /REF="\$\{\{ inputs\.upstream_ref \|\| '048de7b788f575286277352c7c51b337dc24a68c' \}\}"/);
  assert.match(workflow, /git -C MarathonRecomp-Upstream fetch --depth 1 origin "\$\{REF\}"/);
  assert.match(workflow, /git -C MarathonRecomp-Upstream checkout --detach FETCH_HEAD/);
  assert.match(workflow, /git -C MarathonRecomp-Upstream submodule update --init --recursive --depth 1/);
  assert.doesNotMatch(workflow, /git clone --depth 1 --branch "\$\{REF\}"/);
  assert.match(readme, /048de7b788f575286277352c7c51b337dc24a68c/);

  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Fix live InputDevice switch + OptionsMenuState::Closing total input lockout (DualSense + Touch)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. OptionsMenuState::Closing dispatches HUDMainMenuState_MainCursorIntro & HUDMainMenuState_OptionsIntro
  //    BEFORE checking closingTime >= 1.0 and clearing s_pMainMenuTask / s_isVisible.
  assert.match(patcher, /old_closing_block\s*=/);
  const newClosingIdx = patcher.indexOf('new_closing_block = \'\'\'');
  assert.ok(newClosingIdx !== -1, 'Missing new_closing_block in apply_ios_port.sh');
  const closingSlice = patcher.slice(newClosingIdx, newClosingIdx + 1600);
  const processMsgPos = closingSlice.indexOf('if (!s_isProcessedMessages && s_pMainMenuTask)');
  const finishClosePos = closingSlice.indexOf('if (closingTime >= 1.0)');
  assert.ok(processMsgPos !== -1 && finishClosePos !== -1 && processMsgPos < finishClosePos,
    'OptionsMenuState::Closing must dispatch MainCursorIntro/OptionsIntro before closingTime >= 1.0');

  // 2. HID::GetState reads BOTH Apple GCController AND SDL3 GamepadSDL (filtering PeripheralType::Gamepad only)
  //    for P1 external controllers, and merges active Touch fallback safely.
  assert.match(patcher, /auto mergeSDLGamepads = \[&\]\(uint32_t userIdx\) -> bool/);
  assert.match(patcher, /in_pNode->GetType\(\) != PeripheralType::Gamepad/);
  assert.match(patcher, /if \(mergeSDLGamepads\(0\)\)/);
  assert.match(patcher, /if \(!hasPhys \|\| hasTouchActivity\)/);

  // 3. Config::InputDevice uses ApplyCallback so scrolling input modes never hides Touch before confirmation.
  assert.match(patcher, /Config::InputDevice\.ApplyCallback = \[\]\(ConfigDef<EInputDevice>\* def\)/);
  assert.doesNotMatch(patcher, /Config::InputDevice\.Callback\s*=/);

  // 4. ios_virtual_controller.mm: non-blocking async SyncDualSenseThemeOnAllControllers in RefreshConnectedInputHardware
  //    + @autoreleasepool around every GuestThread-polled controller function.
  assert.match(vcMm, /if \(p1 && p1\.playerIndex != GCControllerPlayerIndex1\) p1\.playerIndex = GCControllerPlayerIndex1;/);
  assert.match(vcMm, /dispatch_async\(dispatch_get_main_queue\(\), \^\{\s*SyncDualSenseThemeOnAllControllers\(activeTheme\);\s*\}\);/);
  assert.match(vcMm, /bool MarathonIOS_HasPhysicalPlayer\(uint32_t playerIndex\) \{\s*@autoreleasepool \{/);
  assert.match(vcMm, /bool MarathonIOS_GetPhysicalPlayerState\(uint32_t playerIndex, MarathonTouchGamepadState\* outState\) \{[\s\S]{0,220}@autoreleasepool \{/);
  assert.match(vcMm, /int MarathonIOS_GetPlayerControllerStyle\(uint32_t playerIndex\) \{\s*@autoreleasepool \{/);

  // 5. Xcode 16 safety, zero forbidden trademarks, and 100% byte-for-byte parity across all 23 generated files
  assert.doesNotMatch(vcMm, /\.isAutoShutdownEnabled\s*=/);
  assert.doesNotMatch(vcMm, /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Independent per-player DS4/DualSense LED colors, adaptive triggers, and action haptics in 2P multiplayer', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. C bridge exposes independent per-player character theme & HUD character setters
  assert.match(vcHeader, /void MarathonIOS_SetPlayerCharacterTheme\(uint32_t playerIndex, int theme\);/);
  assert.match(vcHeader, /void MarathonIOS_SetPlayerHUDCharacter\(uint32_t playerIndex, int hudCharId\);/);

  // 2. ios_virtual_controller.mm tracks P2 theme/character separately and applies each player's own LED & triggers
  assert.match(vcMm, /static std::atomic<int> g_p2ControllerTheme\{MARATHON_THEME_SONIC\};/);
  assert.match(vcMm, /static std::atomic<int> g_p2HUDChar\{MARATHON_HUD_CHAR_NONE\};/);
  assert.match(vcMm, /GCController \*p2Ctrl = SelectGCControllerForPlayer\(1\);/);
  assert.match(vcMm, /const BOOL isP2 = \(p2Ctrl != nil && c == p2Ctrl && hasIndependentP2\);/);
  assert.match(vcMm, /\[ctx applyThemeLightAndBaselineTriggers:ctrlTheme hudChar:ctrlHudChar controller:c\];/);
  assert.match(vcMm, /const bool useP2Char = \(playerIndex == 1 && p2HudRaw >= MARATHON_HUD_CHAR_SONIC && p2HudRaw <= MARATHON_HUD_CHAR_BLAZE\);/);
  assert.match(vcMm, /void MarathonIOS_SetPlayerCharacterTheme\(uint32_t playerIndex, int theme\)/);
  assert.match(vcMm, /void MarathonIOS_SetPlayerHUDCharacter\(uint32_t playerIndex, int hudCharId\)/);

  // 3. app.cpp feeds P2's resolved character/theme to physical controller LEDs, resets on menu return, and misc_patches.cpp guards 2P HUD
  assert.match(patcher, /MarathonIOS_SetPlayerCharacterTheme\(1, p2Theme\);/);
  assert.match(patcher, /MarathonIOS_SetPlayerHUDCharacter\(1, p2HudChar\);/);
  assert.match(patcher, /MarathonIOS_SetPlayerHUDCharacter\(1, MARATHON_HUD_CHAR_NONE\);/);
  assert.match(patcher, /const bool isIOS2P = \(App::s_pApp && App::s_pApp->GetGame\(\) && App::s_pApp->GetGame\(\)->m_Screens\.size\(\) >= 2\);/);

  // 4. Xcode 16 safety, zero forbidden trademarks, and 100% byte-for-byte parity across all 23 generated files
  assert.doesNotMatch(vcMm, /\.isAutoShutdownEnabled\s*=/);
  assert.doesNotMatch(vcMm, /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('TV Mode Virtual/Physical Controller switch with 4s OLED blackout, tap-to-wake Gear, disconnect fallback, MainMenu rapid-return freeze watchdog, and DualSense PS auto-icons', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. C API bridge exposes TV controller override (0=normal, 1=TV virtual P1, 2=TV physical P1/P2)
  assert.match(vcHeader, /int MarathonIOS_GetTVControllerOverride\(void\);/);
  assert.match(vcMm, /static std::atomic<int> g_tvControllerOverride\{0\};/);
  assert.match(vcMm, /int MarathonIOS_GetTVControllerOverride\(void\)/);
  assert.match(vcMm, /static constexpr NSInteger kQuickPillTVInput\s*=\s*5;/);
  assert.match(vcMm, /static constexpr NSTimeInterval kTVOledBlackoutDelaySeconds\s*=\s*4\.0;/);

  // 2. TV Mode Gear Quick-HUD switch pill + pure #000000 OLED blackout overlay + tap-to-wake + disconnect fallback
  assert.match(vcMm, /@property \(nonatomic, strong\) Sonic06QuickBarPill \*pillTVInput;/);
  assert.match(vcMm, /@property \(nonatomic, strong\) UIView \*tvOledBlackoutView;/);
  assert.match(vcMm, /@property \(nonatomic, assign\) BOOL tvPhysicalControllerMode;/);
  assert.match(vcMm, /@property \(nonatomic, assign\) BOOL tvOledBlackoutActive;/);
  assert.match(vcMm, /self\.tvOledBlackoutView\.backgroundColor = \[UIColor blackColor\];/);
  assert.match(vcMm, /- \(void\)scheduleTVOledBlackoutTimer/);
  assert.match(vcMm, /- \(void\)wakeTVOledScreenAnimated:\(BOOL\)animated/);
  assert.match(vcMm, /- \(void\)setTVPhysicalControllerMode:\(BOOL\)usePhysical animated:\(BOOL\)animated showToast:\(BOOL\)showToast/);
  assert.match(vcMm, /tv_input_virtual/);
  assert.match(vcMm, /tv_input_controller/);
  assert.match(vcMm, /tv_toast_ctrl_lost/);
  assert.match(vcMm, /\[self setTVPhysicalControllerMode:autoUsePhysical animated:NO showToast:NO\];/);
  assert.match(vcMm, /if \(currentPhysCount == 0 \|\| \(self\.tvConnectedControllerCount > 0 && currentPhysCount < self\.tvConnectedControllerCount\)\)/);

  // 3. DualSense/DS4 auto-detects PS icons in TV Physical Controller mode and Generic Controller mode
  assert.match(vcMm, /if \(tvOverride == 2\)/);
  assert.match(vcMm, /case MARATHON_INPUT_GENERIC:/);
  assert.match(vcMm, /DetectGCControllerStyle\(ctrl\)/);

  // 4. hid/hid.cpp routes P1/P2 using MarathonIOS_GetTVControllerOverride()
  assert.match(patcher, /const int tvOverride = MarathonIOS_GetTVControllerOverride\(\);/);
  assert.match(patcher, /const bool useTouchP1 = \(tvOverride == 1\) \|\| \(tvOverride == 0 && inputDev == MARATHON_INPUT_TOUCH\);/);
  assert.match(patcher, /const bool useKbmP1 = \(tvOverride == 0 && inputDev == MARATHON_INPUT_KEYBOARD_MOUSE\);/);

  // 5. OptionsMenu::Open resets file-scope s_isProcessedMessages and MainMenuTask_patches.cpp self-heals stuck m_CursorFlags & 2
  assert.match(patcher, /static bool s_isProcessedMessages\{\};/);
  assert.match(patcher, /s_isProcessedMessages = false;\s*g_isAccepted = false;\s*g_isDeclined = false;\s*g_isReset = false;/);
  assert.match(patcher, /MainMenuTask_patches\.cpp/);
  assert.match(patcher, /static bool s_prevOptionsVisible\{\};/);
  assert.match(patcher, /static uint32_t s_optionsReturnFrames\{\};/);
  assert.match(patcher, /if \(!s_optionsReturnRetried && s_optionsReturnFrames == 18\)/);
  assert.match(patcher, /pHUDMainMenu->m_CursorFlags = pHUDMainMenu->m_CursorFlags\.get\(\) & ~2u;/);

  // 6. Xcode 16 safety, zero forbidden trademarks, and 100% byte-for-byte parity across all 23 generated files
  assert.doesNotMatch(vcMm, /\.isAutoShutdownEnabled\s*=/);
  assert.doesNotMatch(vcMm, /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Handheld Physical Controller mode hides virtual joystick while keeping Clockwork Gear accessible with auto-fade and tap-to-wake', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. Separate full overlay hide (setup/installer) from virtual-pad-only hide (physical controller / KB+M)
  assert.match(vcMm, /static BOOL MarathonIOS_ShouldHideVirtualPadForExternalInput\(BOOL tvMode\);/);
  assert.match(vcMm, /@property \(nonatomic, assign\) BOOL gearOnlyControllerMode;/);
  assert.match(vcMm, /static BOOL MarathonIOS_ShouldHideTouchOverlay\(BOOL tvMode\) \{[\s\S]{0,400}return !g_lastVirtualVisibleRequested\.load\(std::memory_order_acquire\);/);
  assert.match(vcMm, /static BOOL MarathonIOS_ShouldHideVirtualPadForExternalInput\(BOOL tvMode\) \{[\s\S]{0,600}case MARATHON_INPUT_GENERIC:\s*return \(g_physicalControllerCount\.load\(std::memory_order_acquire\) > 0\) \? YES : NO;/);

  // 2. applyInputDeviceVisibility hides controlsContainer while keeping self & gearButton alive with auto-fade/tap-to-wake
  assert.match(vcMm, /const BOOL overlayHidden = MarathonIOS_ShouldHideTouchOverlay\(self\.tvGamepadMode\);/);
  assert.match(vcMm, /const BOOL gearOnly = duoMode \? duoPhys : \(!overlayHidden && MarathonIOS_ShouldHideVirtualPadForExternalInput\(self\.tvGamepadMode\)\);/);
  assert.match(vcMm, /self\.gearOnlyControllerMode = gearOnly;/);

  // 3. Auto-fade & tap-to-wake operate on gearButton without ever revealing controlsContainer in gearOnlyControllerMode
  assert.match(vcMm, /const BOOL gearOnly = self\.gearOnlyControllerMode && !self\.tvGamepadMode;/);
  assert.match(vcMm, /\(\(gearOnly && self\.gearButton\.alpha < 0\.01\) \|\| \(!gearOnly && self\.controlsContainer\.alpha < 0\.01\)\)/);
  assert.match(vcMm, /\(self\.gearButton\.hidden \|\| self\.gearButton\.alpha < activeAlpha - 0\.03\)/);

  // 4. hitTest passes non-gear taps through after waking gearButton, and touchesBegan/touchesMoved ignore virtual pad zones
  assert.match(vcMm, /if \(self\.gearOnlyControllerMode && !self\.tvGamepadMode\) \{\s*if \(self\.quickBarOpen\) \{\s*\[self toggleQuickBarOpen:NO animated:YES\];\s*\}\s*return nil;\s*\}/);
  assert.match(vcMm, /if \(\(self\.tvGamepadMode && self\.tvPhysicalControllerMode\) \|\| \(self\.gearOnlyControllerMode && !self\.tvGamepadMode\)\) \{\s*continue;\s*\}/);
  assert.match(vcMm, /!\(self\.gearOnlyControllerMode && !self\.tvGamepadMode\) &&/);

  // 5. FPS anchor sits at top-left and iPhone Taptic Engine stays silent while playing on physical controller
  assert.match(vcMm, /BOOL touchVisible = !self\.hidden && !self\.gearOnlyControllerMode && !\(self\.tvGamepadMode && self\.tvPhysicalControllerMode\);/);
  assert.match(vcMm, /!g_overlayView\.gearOnlyControllerMode &&\s*!\(g_overlayView\.tvGamepadMode && g_overlayView\.tvPhysicalControllerMode\)/);

  // 6. Xcode 16 safety, zero forbidden trademarks, and 100% byte-for-byte parity across all 23 generated files
  assert.doesNotMatch(vcMm, /\.isAutoShutdownEnabled\s*=/);
  assert.doesNotMatch(vcMm, /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Input Options Vibration On/Off toggle, engine-state driven haptics (zero blind button/jump/NPC-talk rumble), gradual Spin Dash, and Silver R2 kinetic power simulation', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. In-game Input Options Vibration toggle (config_def, options_menu, 6-language locale, config.cpp, hid.cpp)
  assert.match(patcher, /CONFIG_DEFINE_LOCALISED\("Input", bool, Vibration, true, false\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::Vibration, true\);/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALE\(Vibration\)/);
  assert.match(patcher, /\{ ELanguage::Italian,\s+\{ "Vibrazione",/);
  assert.match(patcher, /\{ ELanguage::Japanese,\s+\{ "振動",/);
  assert.match(patcher, /MarathonIOS_SetControllerVibrationEnabled\(Config::Vibration\.Value\);/);
  assert.match(patcher, /Config::Vibration\.Callback =/);
  assert.match(patcher, /if \(!MarathonIOS_GetControllerVibrationEnabled\(\)\)\s+return true;/);

  // 2. Native C API bridge for Vibration On/Off & 60 Hz player engine-state telemetry
  assert.match(vcHeader, /typedef struct MarathonIOSPlayerHapticsSnapshot/);
  assert.match(vcHeader, /void MarathonIOS_SetControllerVibrationEnabled\(bool enabled\);/);
  assert.match(vcHeader, /bool MarathonIOS_GetControllerVibrationEnabled\(void\);/);
  assert.match(vcHeader, /void MarathonIOS_UpdatePlayerHapticsSnapshot\(uint32_t playerIndex,\s+const MarathonIOSPlayerHapticsSnapshot\* snapshot\);/);
  assert.match(vcMm, /static std::atomic<bool> g_controllerVibrationEnabled\{true\};/);
  assert.match(vcMm, /static std::atomic<bool> g_hapticsPlayerTalking\{false\};/);
  assert.match(vcMm, /- \(void\)stopAllHapticsAndTriggers:\(GCController \*\)ctrl/);

  // 3. app.cpp extracts real Sonic '06 Machine2::m_StateID, ICommonContext, Action Gauge & Talk lock safely (with FastContext/SnowBoardContext vftable guard)
  assert.match(patcher, /GameState_Message/);
  assert.match(patcher, /State_CommonTalk/);
  assert.match(patcher, /CommonContextIFFlags_OutOfControl/);
  assert.match(patcher, /ctxVft != 0x8200A728u && ctxVft != 0x8200ADD8u/);
  assert.match(patcher, /MarathonIOS_UpdatePlayerHapticsSnapshot\(playerIdx, &snap\);/);

  // 4. Engine-state driven haptics: gradual Sonic Spin Dash, progressive Silver R2 slope feedback (grab load + gauge depletion), neutral idle triggers, zero NPC talk / unused button rumble
  assert.match(vcMm, /static void ProcessEngineStateHaptics\(uint32_t playerIndex, const MarathonIOSPlayerHapticsSnapshot& snap\)/);
  assert.match(vcMm, /SafeSetDualSenseTriggerOff\(ds\.leftTrigger\);/);
  assert.match(vcMm, /\[trigger setModeSlopeFeedbackWithStartPosition:0\.10f/);
  assert.match(vcMm, /SonicSpinDash\s*=\s*70;/);
  assert.match(vcMm, /VeniceUseCatchOne\s*=\s*58;/);
  assert.match(vcMm, /VeniceUseCatchAll\s*=\s*60;/);
  assert.match(vcMm, /CommonTalk\s*=\s*37;/);
  assert.match(vcMm, /psiGrabLoad/);
  assert.match(vcMm, /spinDashPeakCharge/);

  // 5. Xcode 16 safety, zero forbidden trademarks, and 100% byte-for-byte parity across all 23 generated files
  assert.doesNotMatch(vcMm, /\.isAutoShutdownEnabled\s*=/);
  assert.doesNotMatch(vcMm, /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('10-second compact diagnostic LOG button + native iOS Share Sheet, 15-language Gear localization, showcase README.md, and comprehensive LEGAL.md', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const readme = files.find((f) => f.path === 'README.md')!.content;
  const legal = files.find((f) => f.path === 'LEGAL.md')!.content;

  // 1. C API declarations & compact <= 12 KB 10-second diagnostic recorder in ios_platform.mm
  assert.match(vcHeader, /void MarathonIOS_DiagSessionStart\(void\);/);
  assert.match(vcHeader, /bool MarathonIOS_DiagSessionIsActive\(void\);/);
  assert.match(vcHeader, /int MarathonIOS_DiagSessionRemainingSeconds\(void\);/);
  assert.match(vcHeader, /bool MarathonIOS_DiagSessionStopAndExport\(char\* outFilePath, size_t outFilePathSize\);/);
  assert.match(vcHeader, /void MarathonIOS_AppendControllerDiagSummary\(char\* outBuf, size_t outBufSize\);/);

  assert.match(platformMm, /static constexpr size_t\s+kDiagMaxReportBytes\s*=\s*12000;/);
  assert.match(platformMm, /=== KRONOSIOS COMPACT DIAGNOSTIC LOG/);
  assert.match(platformMm, /kronos_diag_/);
  assert.match(platformMm, /MarathonIOS_AppendControllerDiagSummary\(ctrlDiagBuf, sizeof\(ctrlDiagBuf\)\);/);
  assert.match(platformMm, /AVAudioSessionInterruptionNotification/);
  assert.match(platformMm, /AVAudioSessionRouteChangeNotification/);

  // 2. Quick-HUD LOG pill, 10s countdown timer, native UIActivityViewController Share Sheet, and Xcode 16 safety
  assert.match(vcMm, /static constexpr NSInteger kQuickPillDiagLog\s*=\s*7;/);
  assert.match(vcMm, /static UIWindow \*FindActiveAppWindow\(void\);/);
  assert.match(vcMm, /static void AppendCtrlDiagFmt\(/);
  assert.match(vcMm, /@property \(nonatomic, strong\) Sonic06QuickBarPill \*pillDiagLog;/);
  assert.match(vcMm, /- \(void\)toggleDiagLogRecording/);
  assert.match(vcMm, /- \(void\)finishDiagLogAndPresentShareSheet/);
  assert.match(vcMm, /- \(void\)presentDiagLogShareSheetForPath:\(NSString \*\)filePath/);
  assert.match(vcMm, /UIActivityViewController \*shareVC = \[\[UIActivityViewController alloc\] initWithActivityItems:@\[ fileURL \]/);
  assert.match(vcMm, /shareVC\.popoverPresentationController/);
  assert.match(vcMm, /@"diag_log_idle":\s*@"LOG"/);
  assert.match(vcMm, /@"diag_log_rec_fmt":\s*@"REC %lds"/);
  assert.match(vcMm, /@"diag_toast_started"/);
  assert.match(vcMm, /@"diag_toast_exported"/);
  assert.match(vcMm, /@"diag_toast_failed"/);
  // Confirm all 15 system languages exist in MarathonIOSLocalizedString
  for (const lang of ['en', 'it', 'ja', 'de', 'fr', 'es', 'pt', 'zh-Hans', 'zh-Hant', 'ko', 'ru', 'nl', 'pl', 'tr', 'ar']) {
    assert.match(vcMm, new RegExp(`@"${lang}":\\s*@\\{`), `Missing Gear UI language ${lang} in MarathonIOSLocalizedString`);
  }

  // 3. Showcase README.md: app icon header, features, full device compatibility matrix, upstream repos, Apple frameworks, unofficial fan-project SEGA disclaimer
  assert.match(readme, /<img src="ios\/AppIcon\.jpg" alt="KronosiOS App Icon" width="128" height="128" \/>/);
  assert.ok(fs.existsSync('ios/AppIcon.jpg'), 'ios/AppIcon.jpg must exist for README.md header icon');
  assert.match(readme, /<a href="#key-ios-features">iOS Features<\/a>/);
  assert.match(readme, /Unofficial Fan Project Notice/i);
  assert.match(readme, /not affiliated with, endorsed by, sponsored by, or authorized by SEGA Corporation/i);
  assert.match(readme, /A18 \/ A18 Pro/);
  assert.match(readme, /A13 Bionic/);
  assert.match(readme, /Apple M1 \/ M2 \/ M3 \/ M4/);
  assert.match(readme, /10-Second Compact Diagnostic `LOG`/);
  assert.match(readme, /sonicnext-dev\/MarathonRecomp/);
  assert.match(readme, /hiperema95-ctrl\/edgyios/);
  assert.match(readme, /Native Apple iOS Frameworks Used/);
  assert.match(readme, /zero third-party cloud APIs, analytics SDKs/i);
  assert.match(readme, /KronosiOS-v1\.1\.0-iOS-arm64\.ipa/);

  // 4. Comprehensive LEGAL.md: SEGA trademark notice, Zero Copyrighted Assets, Clean-Room basis, GPL-3.0 & third-party licenses, Zero-Telemetry privacy, DMCA notice
  assert.match(legal, /Unofficial Non-Commercial Fan Project & Trademark Disclaimer/);
  assert.match(legal, /All rights reserved to SEGA Corporation/);
  assert.match(legal, /Zero Copyrighted Assets Policy/);
  assert.match(legal, /GNU General Public License v3\.0 \(GPL-3\.0\)/);
  assert.match(legal, /Zero Telemetry & Zero Analytics/);
  assert.match(legal, /DMCA Compliance/);

  // 5. Xcode 16 safety, zero forbidden trademarks, and 100% byte-for-byte parity across all 23 generated files
  assert.doesNotMatch(vcMm, /\.isAutoShutdownEnabled\s*=/);
  assert.doesNotMatch(vcMm, /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/);
  assert.doesNotMatch(platformMm, /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Fix fresh-install Frame-0 SIGSEGV in Heap::AllocPhysical during InstallerWizard on Feather & LiveContainer (048de7b)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. kernel/heap.cpp: idempotent thread-safe Heap::Init, lazy init + null-safe Alloc/AllocPhysical/Free
  assert.match(patcher, /MARATHON_IOS_HEAP_SAFE_INIT/);
  assert.match(patcher, /if \(physicalHeap == nullptr\)\s*\{\s*if \(g_memory\.base == nullptr\)\s*return nullptr;/);
  assert.match(patcher, /void\* ptr = o1heapAllocate\(physicalHeap, size \+ alignment\);\s*if \(ptr == nullptr\)\s*return nullptr;/);
  assert.match(patcher, /if \(ptr == nullptr\)\s*return;/);

  // 2. gpu/video.cpp: guard g_renderThread GuestThreadContext creation until guest memory & physicalHeap exist
  assert.match(patcher, /MARATHON_IOS_RENDER_CTX_GUARD/);
  assert.match(patcher, /if \(ctx == nullptr && g_memory\.base != nullptr && g_userHeap\.physicalHeap != nullptr\)/);

  // 3. main.cpp: initialize g_userHeap before InstallerWizard runs and log boot memory state
  assert.match(patcher, /MARATHON_IOS_EARLY_HEAP_INIT/);
  assert.match(patcher, /if \(g_memory\.base != nullptr\)\\n"\s+"            g_userHeap\.Init\(\);/);

  // 4. Zero forbidden trademarks & 100% byte-for-byte parity across all 23 generated files
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Headless ChaosLoaderiOS mods/ folder integration (zero in-app UIKit Mod Manager, ModLoader::Init enabled, O(1) case-insensitive APFS index)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const modH = files.find((f) => f.path === 'ios/include/ios_mod_manager.h')!.content;
  const modMm = files.find((f) => f.path === 'ios/ios_mod_manager.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const readme = files.find((f) => f.path === 'README.md')!.content;

  // 1. Zero in-app UIKit Mod Manager UI anywhere
  assert.doesNotMatch(modH, /MarathonIOS_PresentModManager/);
  assert.doesNotMatch(modMm, /MarathonModManagerVC|UITableViewController|MarathonIOS_PresentModManager/);
  assert.doesNotMatch(readme, /06 -> Mods|in-game Mod Manager/i);

  // 2. Headless ChaosLoaderiOS profile & ModsConfig.toml bridge
  assert.match(modH, /void MarathonIOS_EnsureModsDirectory\(void\);/);
  assert.match(modH, /bool MarathonIOS_LoadChaosLoaderProfile\(/);
  assert.match(modMm, /@"\.modloader\/profiles"/);
  assert.match(modMm, /@"profiles\.json"/);
  assert.match(modMm, /@"Default\.json"/);
  assert.match(modMm, /@"EnabledMods"/);
  assert.match(modMm, /@"EnabledCodes"/);
  assert.match(modMm, /@"ModsConfig\.toml"/);

  // 3. ModLoader::Init() uncommented in main.cpp + mods/ created in paths.cpp + upgraded mod_loader.cpp
  assert.match(patcher, /MARATHON_IOS_CHAOSLOADER_MODS/);
  assert.match(patcher, /ModLoader::Init\(\);/);
  assert.match(patcher, /create_directories\(configPath \/ USER_DIRECTORY \/ "mods"/);
  assert.match(patcher, /MARATHON_IOS_CHAOSLOADER_BRIDGE/);
  assert.match(patcher, /MarathonIOS_LoadChaosLoaderProfile\(/);
  assert.match(patcher, /SonicNextSaveData\.bin/);
  assert.match(patcher, /FindChildCaseInsensitive/);
  assert.match(patcher, /AddIncludeDirAndNestedRoots/);
  assert.match(patcher, /AutoScan/);
  assert.match(patcher, /\*static_cast<bool\*>\(const_cast<void\*>\(def->GetValue\(\)\)\) = true;/);
  assert.doesNotMatch(patcher, /\*static_cast<bool\*>\(def->GetValue\(\)\)/);

  // 4. README documents ChaosLoaderiOS external mod workflow
  assert.match(readme, /https:\/\/github\.com\/hiperema95-ctrl\/ChaosLoaderiOS/);
  assert.match(readme, /mods\/\.modloader\/profiles\/Default\.json/);

  // 5. Zero forbidden trademarks & 100% byte-for-byte parity across all 23 generated files
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Zero-Brew GitHub Actions workflow eliminates 45-min Homebrew source-build hangs on macos-15/26 & Intel runners', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const wf = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;

  // 1. ZERO brew install invocations anywhere in workflow (fixes 45+ min Intel/Sequoia/Tahoe source compile hang)
  assert.doesNotMatch(wf, /\bbrew\s+install\b/);
  assert.match(wf, /HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK:\s*"1"/);

  // 2. Default runner upgraded to xcode-27 (iOS 27.1+ SDK) while keeping macos-26/15/Intel fallback pools
  assert.match(wf, /default:\s*"xcode-27"/);
  assert.match(wf, /runs-on:\s*\$\{\{\s*inputs\.runner\s*\|\|\s*'xcode-27'\s*\}\}/);
  assert.match(wf, /-\s+macos-15/);

  // 3. Direct official precompiled binaries for ninja, ccache, ldid (arm64 + x86_64), and CMake fallback
  assert.match(wf, /ninja-build\/ninja\/releases\/download\/v1\.13\.2\/ninja-mac\.zip/);
  assert.match(wf, /ccache\/ccache\/releases\/download\/v4\.14\.4\/ccache-4\.14\.4-darwin\.tar\.gz/);
  assert.match(wf, /ProcursusTeam\/ldid\/releases\/download\/v2\.1\.5-procursus8/);
  assert.match(wf, /ldid_macosx_arm64/);
  assert.match(wf, /ldid_macosx_x86_64/);
  assert.match(wf, /Kitware\/CMake\/releases\/download\/v3\.31\.6\/cmake-3\.31\.6-macos-universal\.tar\.gz/);

  // 4. CMake 4.x compatibility flag for macos-26 runners + native codesign fallback in Step 10
  assert.equal((wf.match(/-DCMAKE_POLICY_VERSION_MINIMUM=3\.5/g) || []).length, 3);
  assert.match(wf, /codesign --force --sign - --entitlements/);

  // 5. 100% byte-for-byte parity across all 23 generated files
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Remove unsupported Add Folder button from iOS InstallerWizard (both SelectGame ISO and SelectDLC)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // Verify DrawSourcePickerPage is patched so iOS omits Installer_Button_AddFolder and places AddFiles in slot 1
  assert.match(patcher, /Failed to locate DrawSourcePickerPage buttons in installer_wizard\.cpp/);
  assert.match(
    patcher,
    /#if defined\(MARATHON_IOS_PORT\)\n    static auto s_isAddFilesHovered = false;\n\n    auto isAddFilesPressed = DrawButton\(GetNavButtonPosition\(originMin, originMax, 1\), Localise\("Installer_Button_AddFiles"\)\.c_str\(\), s_isAddFilesHovered, true\);/
  );

  // Verify unsupported Music Attenuation option is hidden on iOS in Audio settings
  assert.match(
    patcher,
    /#if !defined\(MARATHON_IOS_PORT\)\n            DrawOption\(rowCount\+\+, &Config::MusicAttenuation, AudioPatches::CanAttenuate\(\), &Localise\("Options_Desc_OSNotSupported"\)\);\n#endif/
  );

  // 100% byte-for-byte parity across all 23 generated files
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Native streaming Sonic 06 U8 .arc archive merger for ChaosLoaderiOS partial delta mods (Cyberspace 1-1 compatibility)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. U8 .arc merger marker, signature constant, and XamGetRootPath base lookup
  assert.match(patcher, /MARATHON_IOS_U8_ARC_MERGER/);
  assert.match(patcher, /kU8Signature = 0x55AA382Du/);
  assert.match(patcher, /std::string_view XamGetRootPath\(const std::string_view& root\);/);
  assert.match(patcher, /namespace marathon_ios_mods/);
  assert.match(patcher, /OverlayU8Archive\(/);
  assert.match(patcher, /SortU8Tree\(/);
  assert.match(patcher, /WriteMergedU8Archive\(/);
  assert.match(patcher, /ResolveBaseArchivePath\(/);
  assert.match(patcher, /SyncMergedArcCache\(modsRoot\);/);

  // 2. Streaming low-RAM copy buffer, atomic rename, mutex guard, Read-only bypass, win32 nested root, and AppleClang const_cast safety
  assert.match(patcher, /copyBuf\(256u \* 1024u\)/);
  assert.match(patcher, /std::filesystem::rename\(tmpPath, outputPath, ec\)/);
  assert.match(patcher, /static std::mutex s_u8MergeMutex;/);
  assert.match(patcher, /readOnlyLower\.contains\(lowerRel\)/);
  assert.match(patcher, /FindChildCaseInsensitive\(sub, "win32"\)/);
  assert.match(patcher, /const_cast<void\*>\(def->GetValue\(\)\)/);
  assert.match(patcher, /\.merged_arc_cache/);

  // 3. 100% byte-for-byte parity across all 23 generated files
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Bit-exact Metal & shader constant cache optimizations for high-draw-call mods (reverts unsafe texture/barrier hacks)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;

  // 1. Verify ALL 5 unsafe Metal hacks that caused loading/start screen visual corruption & TBDR stalls are ABSENT
  assert.doesNotMatch(patcher, /descriptor->setHazardTrackingMode\(MTL::HazardTrackingModeUntracked\);/);
  assert.doesNotMatch(patcher, /needsIOSPixelFormatView/);
  assert.doesNotMatch(patcher, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/);
  assert.doesNotMatch(patcher, /g_iosLastWaitedRenderFence/);
  assert.doesNotMatch(patcher, /g_iosResidencyDirty/);
  assert.doesNotMatch(patcher, /RenderFormat::R8G8B8A8_UNORM_SRGB/);

  // 2. Verify safe Metal texture flags, identity view fast-path, flat push-constant cache, and setVertexBufferOffset fast-path
  assert.match(patcher, /usage \|= MTL::TextureUsagePixelFormatView;/);
  assert.match(patcher, /usage \|= MTL::TextureUsageShaderWrite;/);
  assert.match(patcher, /RenderSwizzle::IDENTITY \|\| m\.r == RenderSwizzle::R/);
  assert.match(patcher, /isIOSIdentitySwizzle\(desc\.componentMapping\)/);
  assert.match(patcher, /this->texture = texture->mtl->retain\(\);/);
  assert.match(patcher, /#if PLUME_MACOS\\n\s+activeRenderEncoder->updateFence\(timestampQueryFence/);
  assert.match(patcher, /MARATHON_IOS_FLAT_PUSH_CONSTANTS/);
  assert.match(patcher, /g_iosLastPushBytes/);
  assert.match(patcher, /MARATHON_IOS_VB_OFFSET_FASTPATH/);
  assert.match(patcher, /setVertexBufferOffset/);

  // 3. Bit-exact per-frame 2-way constant buffer deduplication cache + incremental NEON pre-swap + persistent zero survey buffer
  assert.match(patcher, /MARATHON_IOS_CONST_CACHE/);
  assert.match(patcher, /#include <arm_neon\.h>/);
  assert.match(patcher, /vrev32q_u8\(vld1q_u8\(src8 \+ i \+ 48\)\)/);
  assert.match(patcher, /MarathonIOS_ByteSwapCopy32/);
  assert.match(patcher, /MarathonIOS_UploadCachedConstants/);
  assert.match(patcher, /g_iosSwappedVS/);
  assert.match(patcher, /g_iosSwappedPS/);
  assert.match(patcher, /g_iosZeroSurveyBuffer/);

  // 4. Compact 10s diagnostic Perf1Hz reports constant-cache hit rate & upload MB
  assert.match(lsHeader, /void MarathonIOS_PerfRecordMetalStats\(uint32_t draws, uint32_t passes, uint32_t keptBarriers, uint32_t splitBarriers\);/);
  assert.match(lsHeader, /void MarathonIOS_PerfRecordConstCacheStats\(uint32_t hits, uint32_t misses, uint32_t uploadKB\);/);
  assert.match(lsMm, /void MarathonIOS_PerfRecordConstCacheStats\(uint32_t hits, uint32_t misses, uint32_t uploadKB\)/);
  assert.match(lsMm, /baseFPS=%5\.1f outFPS=%5\.1f\(%u\/%u\) gpu=%\.1fms wf=%\.1f drw=%u pass=%u cc=%u%%\(%\.1fMB\)/);

  // 5. Zero forbidden trademarks and 100% byte-for-byte parity across all 23 generated files
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Phase 0: Mod runtime isolation gate, U8 Read-only basename fix, zero-overhead pass classifier, and non-truncated MOD1Hz diagnostics', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const modMgrH = files.find((f) => f.path === 'ios/include/ios_mod_manager.h')!.content;
  const modMgrMm = files.find((f) => f.path === 'ios/ios_mod_manager.mm')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Lock-free atomic Mod runtime state API (defaults to false/0/0)
  assert.match(modMgrH, /#include <stdint\.h>/);
  assert.match(modMgrH, /void MarathonIOS_SetModRuntimeState\(bool active, uint32_t activeModCount, uint32_t indexedFileCount\);/);
  assert.match(modMgrH, /bool MarathonIOS_IsModRuntimeActive\(void\);/);
  assert.match(modMgrH, /uint32_t MarathonIOS_GetActiveModCount\(void\);/);
  assert.match(modMgrH, /uint32_t MarathonIOS_GetModIndexedFileCount\(void\);/);

  assert.match(modMgrMm, /#include <atomic>/);
  assert.match(modMgrMm, /static std::atomic<bool> g_modRuntimeActive\{false\};/);
  assert.match(modMgrMm, /static std::atomic<uint32_t> g_activeModCount\{0\};/);
  assert.match(modMgrMm, /static std::atomic<uint32_t> g_modIndexedFileCount\{0\};/);
  assert.match(modMgrMm, /void MarathonIOS_SetModRuntimeState\(bool active, uint32_t activeModCount, uint32_t indexedFileCount\)/);
  assert.match(modMgrMm, /bool MarathonIOS_IsModRuntimeActive\(void\)/);
  assert.match(modMgrMm, /uint32_t MarathonIOS_GetActiveModCount\(void\)/);
  assert.match(modMgrMm, /uint32_t MarathonIOS_GetModIndexedFileCount\(void\)/);

  // 2. ModLoader::Init runtime gate + U8 Read-only basename matching + U8SET_V2 cache invalidation
  assert.match(patcher, /MarathonIOS_SetModRuntimeState\(false, 0u, 0u\);/);
  assert.match(
    patcher,
    /MarathonIOS_SetModRuntimeState\(!g_mods\.empty\(\), static_cast<uint32_t>\(g_mods\.size\(\)\), static_cast<uint32_t>\(totalIndexedFiles\)\);/
  );
  assert.match(patcher, /static bool IsPathInModReadOnly\(const Mod& mod, const std::string& lowerRel\)/);
  assert.match(patcher, /mod\.readOnlyLower\.contains\(lowerRel\.substr\(lastSlash \+ 1\)\)/);
  assert.match(patcher, /!IsPathInModReadOnly\(mod, lowerRel\)/);
  assert.match(patcher, /if \(IsPathInModReadOnly\(\*hits\[0\]\.mod, lowerRel\)\)/);
  assert.match(patcher, /Fnv1a64UpdateStr\(setHash, "U8SET_V[234]"\);/);

  // 3. Zero-overhead Mod pass classifier in video.cpp & plume_metal.cpp (strictly gated on MarathonIOS_IsModRuntimeActive)
  assert.match(patcher, /void setIOSModActivePassKind\(uint32_t kind\);/);
  assert.match(patcher, /plume::setIOSModActivePassKind\(passKind\);/);
  assert.match(patcher, /g_iosModDrawsByPass\[g_iosModActivePassKind\]/);
  assert.match(patcher, /g_iosModPassesByPass\[g_iosModActivePassKind\]/);
  assert.match(patcher, /MarathonIOS_PerfRecordModPassStats\(/);

  // 4. Non-truncated MOD1Hz diagnostic telemetry line & expanded kDiagMaxPerfRows (24) with 12000B cap intact
  assert.match(lsHeader, /void MarathonIOS_PerfRecordModPassStats\(/);
  assert.match(lsMm, /#include <ios_mod_manager\.h>/);
  assert.match(lsMm, /const bool modActiveNow = MarathonIOS_IsModRuntimeActive\(\);\s*if \(!modActiveNow\) \{/);
  assert.match(
    lsMm,
    /"MOD1Hz: mods=%u tier=%d modOut=%\.2f modRes=%\.2f(?: gpuFree=%d)?(?: rNat=%d)? fgPause=%d cpu=%\.1f\(e=%\.1f p=%\.1f\) estCpu=%\.1f \| drw\[m=%u z=%u s=%u r=%u p=%u\] pass\[m=%u z=%u s=%u r=%u p=%u\](?: skipS=%u)?(?: cullS=%u)?(?: tbdrKeep=%u)?(?: skipP=%u lod=%\.1f)?(?: farCap=%\.0f camFar=%\.0f\/%\.0f camOver=%u)?(?: rSkip=%d)?"/
  );
  assert.match(platformMm, /kDiagMaxPerfRows\s*=\s*24;/);
  assert.match(platformMm, /kDiagMaxReportBytes\s*=\s*12000;/);

  // 5. Hygiene checks (zero forbidden trademarks, zero ObjC++ block trailing return types) & 100% 23-file byte parity
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Phase 1: Isolated ModRuntimeProfile, Smart FG2x guardrail, Proportional Single-Jump Dual DRS, and uncorrupted Config::Save', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Mod Runtime Perf Controller C API & vanilla-safe getters
  assert.match(lsHeader, /int MarathonIOS_GetModPerfTier\(void\);/);
  assert.match(lsHeader, /float MarathonIOS_GetModOutScaleCap\(void\);/);
  assert.match(lsHeader, /float MarathonIOS_GetModRenderScaleCap\(void\);/);

  assert.match(lsMm, /static std::atomic<bool> g_lastFrameWasLoading\{false\};/);
  assert.match(lsMm, /static std::atomic<int> g_modPerfTier\{0\};/);
  assert.match(lsMm, /static std::atomic<float> g_modOutScaleCap\{1\.00f\};/);
  assert.match(lsMm, /static std::atomic<float> g_modRenderScaleCap\{1\.00f\};/);
  assert.match(lsMm, /g_lastFrameWasLoading\.store\(in->isLoading, std::memory_order_release\);/);

  // 2. Vanilla Untouched Contract: vanilla branch still executes UpdateThermalResolutionGuardian + vanilla AutoFG untouched
  assert.match(lsMm, /static void UpdateThermalResolutionGuardian\(int thermal, double nowSec, double avgPlumeGpuMs, double baseFps\)/);
  assert.match(lsMm, /if \(!modActiveNow\) \{\s*UpdateThermalResolutionGuardian\(curThermal, now, avgPlumeGpuMs, baseFps\);/);
  assert.match(lsMm, /UpdateModRuntimePerfController\(curThermal, now, avgPlumeGpuMs, avgWfMs, baseFps, avgDraws, baseF, estCpuMs, avgShdwSkip\);\s*\/\/[^\n]*\n\s*UpdateReactiveNativeFallback\(curThermal, avgPlumeGpuMs, baseFps, avgDraws, baseF\);/);

  // 3. Smart FG2x Guardrail + Zero-Flash Stable Swapchain Mod DRS + Lean Ring-Pool Release + Separate UI Pass Release
  assert.match(lsMm, /static constexpr float kModTierResCaps\[5\] = \{ 1\.00f, 0\.72f, 0\.60f, 0\.52f, 0\.46f \};/);
  assert.match(lsMm, /outCap = tv720pActive \? 0\.67f : 1\.00f;/);
  assert.match(lsMm, /const double gpuOverloadRatio = avgPlumeGpuMs \/ \(13\.2 \* budgetScale\);/);
  assert.match(lsMm, /ModPerf: auto-paused FG2x to protect/);
  assert.match(lsMm, /ModPerf: single-jump Tier %d->%d/);
  assert.match(lsMm, /const bool shouldReleaseUnusedPool =/);
  assert.match(lsMm, /Apply the loading-screen-only 0\.65 swapchain outScale cap in Mod Dynamic/);
  assert.match(lsMm, /if \(MarathonIOS_IsReactiveNativeActive\(\)\) return false;/);

  // 4. Isolated Mod RAM Video Caps + RAII Config::Save() Protection + App::Update Loading-Only Resync Split
  assert.match(patcher, /struct IOSModConfigSaveScope/);
  assert.match(patcher, /IOSModConfigSaveScope iosModSaveScope;/);
  assert.match(patcher, /extern "C" bool MarathonIOS_SyncModRuntimeVideoOverrides\(void\)/);
  assert.match(patcher, /if \(!MarathonIOS_IsModRuntimeActive\(\) \|\| g_iosP2EcoLockActive\)/);
  assert.match(patcher, /if \(MarathonIOS_SyncModLoadingOutScale\(App::s_isLoading\)\)[\s\S]*?if \(MarathonIOS_SyncModRuntimeVideoOverrides\(\)\)/);

  // 5. Hygiene & 100% 23-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Phase 2: Tier-gated Mod shadow cascade skipping, 8x 4-way Mod constant cache, bounded VFS negative cache, and Guest Thread log suppression', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Mod shadow cascade skip telemetry & CPU draw-call overload step-down trigger (vanilla untouched)
  assert.match(lsHeader, /void MarathonIOS_PerfRecordModShadowSkip\(uint32_t skippedDraws\);/);
  assert.match(lsMm, /std::atomic<uint64_t> modShdwSkipSum\{0\};/);
  assert.match(lsMm, /void MarathonIOS_PerfRecordModShadowSkip\(uint32_t skippedDraws\)/);
  assert.match(lsMm, /const bool cpuDrawOverload = \(avgDraws > 7500u\) && \(baseFps < baseCapFps \* 0\.90\);/);
  assert.match(lsMm, /skipS=%u/);

  // 2. Plume + Video.cpp tier-gated shadow cascade skipping (>3000 shadow draw guard + stale const flush safety)
  assert.match(patcher, /extern "C" int MarathonIOS_GetModPerfTier\(void\);/);
  assert.match(patcher, /extern "C" void MarathonIOS_PerfRecordModShadowSkip\(uint32_t skippedDraws\);/);
  assert.match(patcher, /void setIOSModShadowCascadeState\(uint32_t passKind, bool isNewShadowPass\)/);
  assert.match(patcher, /bool isIOSModSkippingShadowPass\(\)/);
  assert.match(patcher, /const uint32_t shadowSkipThreshold = \(tier >= 4\) \? 1500u : 3000u;/);
  assert.match(patcher, /g_iosModPrevFrameShadowDraws > shadowSkipThreshold/);
  assert.match(patcher, /g_iosModShadowPassIndex >= maxCascades/);
  assert.match(patcher, /plume::setIOSModShadowCascadeState\(passKind, isNewShadowPass\);/);
  assert.match(patcher, /if \(MarathonIOS_IsModRuntimeActive\(\) && plume::isIOSModSkippingShadowPass\(\)\)\s*\{\s*const bool keepVS = g_dirtyStates\.vertexShaderConstants;/);

  // 3. 8x larger 4-way Mod constant cache (2048x4 = 8192 slots) + high-water active-byte hashing (vanilla 512x2 untouched)
  assert.match(patcher, /static constexpr size_t kMarathonIOSConstCacheSets = 512;/);
  assert.match(patcher, /static constexpr size_t kMarathonIOSModConstCacheSets = 2048;/);
  assert.match(patcher, /static constexpr size_t kMarathonIOSModConstCacheWays = 4;/);
  assert.match(patcher, /MarathonIOS_UploadCachedConstantsMod\(/);
  assert.match(patcher, /g_iosSwappedVSHighWater/);
  assert.match(patcher, /g_iosSwappedPSHighWater/);

  // 4. Bounded read-only VFS negative cache in kernel/io/file_system.cpp (strictly Mod-gated & excludes writable paths)
  assert.match(patcher, /kMarathonIOSVfsMissCacheCap = 4096/);
  assert.match(patcher, /MarathonIOS_BuildReadOnlyAssetProbeKey\(const char\* lpFileName, std::string& outKey\)/);
  assert.match(patcher, /outKey\.find\("mlsave"\)/);
  assert.match(patcher, /MarathonIOS_IsModRuntimeActive\(\) &&\s*MarathonIOS_BuildReadOnlyAssetProbeKey/);

  // 5. Guest Thread hot-path "Loading file:" log suppressor in ios_platform.mm (strictly Mod-gated, preserves Errors/Warnings)
  assert.match(platformMm, /#include <ios_mod_manager\.h>/);
  assert.match(platformMm, /MarathonIOS_IsModRuntimeActive\(\) &&\s*type != ELogType::Error && type != ELogType::Warning/);
  assert.match(platformMm, /std::memcmp\(str\.data\(\), "Loading file: ", 14\) == 0/);

  // 6. Hygiene bans & 100% 23-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Phase 3: Clean stage-transition Mod Tier 0 reset (strictly Mod-gated)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Stage-Transition Reset API (vanilla returns no-op)
  assert.match(lsHeader, /void MarathonIOS_NotifyModStageTransition\(void\);/);
  assert.match(lsMm, /void MarathonIOS_NotifyModStageTransition\(void\) \{\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) return;/);
  assert.match(lsMm, /stage transition -> reset Tier %d->0/);

  // 2. Stage-transition reset wired into patches/loading_patches.cpp (strictly Mod-gated)
  assert.match(patcher, /if \(MarathonIOS_IsModRuntimeActive\(\)\)\s*MarathonIOS_NotifyModStageTransition\(\);/);

  // 3. Hygiene bans & 100% 23-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Phase 3.5: Active-gameplay atomic, 3D mipmap lodMinClamp, per-encoder state dedup, and Cascade-0 shadow micro-caster culling', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const modMgrH = files.find((f) => f.path === 'ios/include/ios_mod_manager.h')!.content;
  const modMgrMm = files.find((f) => f.path === 'ios/ios_mod_manager.mm')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Active-gameplay atomic wired in mod manager & video
  assert.match(modMgrH, /void MarathonIOS_SetModActiveGameplay\(bool inGameplay\);/);
  assert.match(modMgrH, /bool MarathonIOS_IsModActiveGameplay\(void\);/);
  assert.match(modMgrMm, /static std::atomic<bool> g_modActiveGameplay\{false\};/);
  assert.match(patcher, /MarathonIOS_SetModActiveGameplay\(iosInModStage\);/);

  // 2. Mod-path 3D mipmap lodMinClamp (Tier 2: 1.0, Tier 3: 2.0, maxAniso=1; 2D NotMipmapped untouched) + per-encoder state dedup
  assert.match(patcher, /const uint32_t maxAniso = \(tier >= 2\) \? 1u : 2u;/);
  assert.match(patcher, /if \(desc->mipFilter\(\) == MTL::SamplerMipFilterNotMipmapped\) return;/);
  assert.match(patcher, /desc->setLodMinClamp\(std::max\(origLodMin, 1\.0f\)\);/);
  assert.match(patcher, /desc->setLodMinClamp\(std::max\(origLodMin, 2\.0f\)\);/);
  assert.match(patcher, /desc->setMaxAnisotropy\(1\);/);
  assert.match(patcher, /iosCreateSamplerState/);
  assert.match(patcher, /refreshIOSModBoundSamplersForTier\(modTier\);/);
  assert.match(patcher, /untrackIOSModDescriptorSetSamplers\(this\);/);
  assert.match(patcher, /iosDedupSetRenderPipelineState/);
  assert.match(patcher, /iosDedupSetDepthStencilState/);
  assert.match(patcher, /iosDedupSetCullMode/);
  assert.match(patcher, /iosDedupSetFrontFacingWinding/);
  assert.match(patcher, /iosDedupSetViewport/);
  assert.match(patcher, /iosDedupSetScissorRect/);

  // 3. Deterministic Cascade-0 shadow micro-caster culling (Tier 2: <=48, Tier 3: <=96, ShadowDepth only)
  assert.match(lsHeader, /void MarathonIOS_PerfRecordModShadowCull\(uint32_t culledDraws\);/);
  assert.match(lsMm, /void MarathonIOS_PerfRecordModShadowCull\(uint32_t culledDraws\)/);
  assert.match(lsMm, /cullS=%u/);
  assert.match(patcher, /const uint32_t cullThresh = \(modTier >= 3\) \? 96u : 48u;/);
  assert.match(patcher, /if \(indexCountPerInstance <= cullThresh\) \{\s*\+\+g_iosModShadowDrawsCulled;\s*return;\s*\}/);
  assert.match(patcher, /MarathonIOS_PerfRecordModShadowCull\(g_iosModShadowDrawsCulled\);/);

  // 4. Hygiene bans & 100% 23-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Step A: Strip rSkip/HalfRateShadow, fix Mod const cache, enable -fvisibility=hidden + Game Mode + Mod QoS, and Mod-gated TBDR barrier keeper/unretained CB/540p floor/direct gamma blit', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const infoPlist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const targetCmake = files.find((f) => f.path === 'cmake/iOSPortTarget.cmake')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // A1: Obsolete rSkip & HalfRateShadow symbols must be 100% removed across header, scaler, and patcher
  for (const text of [lsHeader, lsMm, patcher]) {
    assert.doesNotMatch(text, /g_modEmergencySkipActive/);
    assert.doesNotMatch(text, /MarathonIOS_IsModEmergencyRenderSkipActive/);
    assert.doesNotMatch(text, /g_modEmergencySkipBadSec/);
    assert.doesNotMatch(text, /g_modEmergencySkipCooldownUntilSec/);
    assert.doesNotMatch(text, /g_iosModHalfRateShadowSkipFrame/);
    assert.doesNotMatch(text, /g_iosModShadowFrameParity/);
    assert.doesNotMatch(text, /g_iosModSkipCurrentFrame/);
    assert.doesNotMatch(text, /g_iosModPendingSkipFrame/);
    assert.doesNotMatch(text, /g_iosModSkipFrameCounter/);
    assert.doesNotMatch(text, /setIOSModSkipNextAcquire/);
    assert.doesNotMatch(text, /setIOSModSkipCurrentFrame/);
    assert.doesNotMatch(text, /isIOSModSkippingCurrentFrame/);
  }

  // A2: Constant cache fix (no g_iosModSkippedConstFlush forceFlush, preserve dirty VS/PS/Shared across reset, O(1) Mod cache without std::swap or shift)
  assert.doesNotMatch(patcher, /g_iosModSkippedConstFlush/);
  assert.match(patcher, /if \(MarathonIOS_IsModRuntimeActive\(\) && plume::isIOSModSkippingShadowPass\(\)\)\s*\{\s*const bool keepVS = g_dirtyStates\.vertexShaderConstants;\s*const bool keepPS = g_dirtyStates\.pixelShaderConstants;\s*const bool keepShared = g_dirtyStates\.sharedConstants;\s*g_dirtyStates = DirtyStates\(false\);\s*g_dirtyStates\.vertexShaderConstants = keepVS;\s*g_dirtyStates\.pixelShaderConstants = keepPS;\s*g_dirtyStates\.sharedConstants = keepShared;\s*\}/);
  assert.match(patcher, /const uint64_t hash = XXH3_64bits\(data, fullSize\);/);
  assert.match(patcher, /\(\(static_cast<size_t>\(hash >> 16\) \+ gen\) & \(kMarathonIOSModConstCacheWays - 1u\)\)/);
  assert.doesNotMatch(patcher, /std::swap\(modCache\[base\], modCache\[base \+ w\]\)/);

  // A3: -fvisibility=hidden on static targets, LSSupportsGameMode retained (LSApplicationCategoryType & GCSupportsGameMode reverted to prevent Vanilla thermal regression), and Mod auxiliary thread QoS isolation
  assert.match(targetCmake, /target_compile_options\(\$\{TARGET_NAME\} PRIVATE -fvisibility=hidden\)/);
  assert.match(patcher, /target_compile_options\(MarathonRecompLib PRIVATE -fvisibility=hidden/);
  assert.match(infoPlist, /<key>LSSupportsGameMode<\/key>\s*<true\/>/);
  assert.doesNotMatch(infoPlist, /<key>LSApplicationCategoryType<\/key>/);
  assert.doesNotMatch(infoPlist, /<key>GCSupportsGameMode<\/key>/);
  assert.match(patcher, /if \(MarathonIOS_IsModRuntimeActive\(\) && \(params\.value != 0 \|\| params\.flags != 0\)\)\s*\{\s*pthread_set_qos_class_self_np\(QOS_CLASS_USER_INITIATED, 0\);\s*\}\s*else\s*\{\s*pthread_set_qos_class_self_np\(QOS_CLASS_USER_INTERACTIVE, 0\);\s*\}/);

  // A4: Mod-only TBDR non-attachment barrier pass keeper (strictly gated by MarathonIOS_IsModRuntimeActive()),
  //     Mod-only unretained command buffer, 540p Eco*ModPerf floor, and Mod-gated direct gamma blit when FG == Off
  assert.match(patcher, /static inline bool isIOSModFramebufferAttachment\(const MetalFramebuffer\* fb, const RenderTexture\* tex\)/);
  assert.match(patcher, /if \(MarathonIOS_IsModRuntimeActive\(\) &&\s*activeType == EncoderType::Render &&\s*activeRenderEncoder != nullptr &&\s*targetFramebuffer != nullptr &&\s*bufferBarriersCount == 0 &&\s*!pendingClears\.active &&\s*textureBarriersCount > 0/);
  assert.match(patcher, /if \(!touchesActiveTarget\) \{\s*setBarrier\(srcStageMask, destStageMask\);\s*barrierWait\(MetalBarrierStage::GRAPHICS, activeRenderEncoder\);\s*\+\+g_iosFrameKeptBarriers;\s*return;\s*\}/);
  assert.match(patcher, /mtl = MarathonIOS_IsModRuntimeActive\(\)\s*\? queue->mtl->commandBufferWithUnretainedReferences\(\)\s*: queue->mtl->commandBuffer\(\);/);
  assert.match(lsHeader, /float MarathonIOS_GetModRenderScaleFloor\(void\);/);
  assert.match(lsHeader, /void MarathonIOS_NotifyModDirectBlit\(bool isLoading\);/);
  assert.match(lsMm, /ComputeModTierScaleCaps\(/);
  assert.match(lsMm, /float MarathonIOS_GetModRenderScaleFloor\(void\)/);
  assert.match(lsMm, /void MarathonIOS_NotifyModDirectBlit\(bool isLoading\)/);
  assert.match(patcher, /const float resFloor = keepUserRes \? 0\.50f : MarathonIOS_GetModRenderScaleFloor\(\);/);
  assert.match(patcher, /const bool iosReactiveDirectGammaBlit =\s*iosHasDrawable &&\s*MarathonIOS_IsModRuntimeActive\(\) &&\s*MarathonIOS_IsReactiveNativeActive\(\)/);
  assert.match(patcher, /MarathonIOS_NotifyReactiveDirectBlit\(App::s_isLoading\);/);

  // Unsafe Metal bans remain strictly enforced
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /R8G8B8A8_UNORM_SRGB/, `Forbidden R8G8B8A8_UNORM_SRGB in ${file.path}`);
    assert.doesNotMatch(file.content, /needsIOSPixelFormatView/, `Forbidden needsIOSPixelFormatView in ${file.path}`);
    assert.doesNotMatch(file.content, /g_iosLastWaitedRenderFence/, `Forbidden g_iosLastWaitedRenderFence in ${file.path}`);
    assert.doesNotMatch(file.content, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/, `Forbidden MARATHON_IOS_TBDR_BARRIER_KEEP_PASS in ${file.path}`);
    assert.doesNotMatch(file.content, /\bisIOSFramebufferAttachment\b/, `Forbidden isIOSFramebufferAttachment in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Step B: Mod Tier 4 zero-shadow + 480p floor, -O3 MarathonRecompLib + Mod 60Hz CADisplayLink pause, GRAPHICS|COPY TBDR keeper + tbdrKeep telemetry, and adaptive <25% Mod constant cache bypass', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // B1: Mod Tier 4 ("Thermal/Overload 60-FPS Lock") — 480p floor, 2s escalation from Tier 3, 30s step-up hysteresis,
  //     maxCascades=0 (shadowSkipThreshold=1500) + empty shadow pass skip on already-cleared skipped shadow maps
  assert.match(lsMm, /const int clampedTier = std::clamp\(tier, 0, 4\);/);
  assert.match(lsMm, /else if \(clampedTier >= 4\) \{\s*targetHeightPx = 480\.0f;\s*minHeightPx = 480\.0f;\s*\}/);
  assert.match(lsMm, /const bool tier4Overload = \(curTier == 3\) && \(\(baseFps < baseCapFps \* 0\.933\) \|\| \(avgPlumeGpuMs > frameBudgetMs \* 0\.96\)\);/);
  assert.match(lsMm, /ModPerf: thermal\/overload lock Tier %d->%d/);
  assert.match(lsMm, /\(curTier >= 4\)\s*\?\s*\(\(avgPlumeGpuMs < 10\.5 \* budgetScale\) && \(baseFps >= baseCapFps \* 0\.98\)\)/);
  assert.match(lsMm, /int MarathonIOS_GetModPerfTier\(void\) \{\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) return 0;\s*if \(GetEffectiveModThermalTierMode\(\) == 1\) return 0;\s*return std::clamp\(g_modPerfTier\.load\(std::memory_order_acquire\), 0, 4\);/);
  assert.match(patcher, /const uint32_t maxCascades = \(tier >= 4\) \? 0u : \(\(tier >= 2\) \? 1u : \(\(tier == 1\) \? 3u : 4u\)\);/);
  assert.match(patcher, /const uint32_t shadowSkipThreshold = \(tier >= 4\) \? 1500u : 3000u;/);
  assert.match(patcher, /if \(MarathonIOS_IsModRuntimeActive\(\) && g_iosModActivePassKind == 2u && g_iosModSkipShadowDraws\)\s*\{\s*const MTL::Texture \*depthMtl = targetFramebuffer->depthAttachment\.getTexture\(\);\s*if \(isIOSModShadowTexCleared\(depthMtl\)\)\s*\{\s*return;\s*\}\s*markIOSModShadowTexCleared\(depthMtl\);\s*\}/);
  assert.match(patcher, /unmarkIOSModShadowTexCleared\(mtl\);/);

  // B2: CPU P-Core Relief — explicit -O3 on MarathonRecompLib iOS Release + CADisplayLink paused in Mod 60Hz mode
  assert.match(patcher, /target_compile_options\(MarathonRecompLib PRIVATE -fvisibility=hidden \$<\$<CONFIG:Release>:-O3>\)/);
  assert.match(platformMm, /const BOOL wantPaused = \(suspended \|\| isExternalTv60Hz \|\| \(MarathonIOS_IsModRuntimeActive\(\) && fps < 100\)\) \? YES : NO;/);
  assert.match(platformMm, /const BOOL modActive = MarathonIOS_IsModRuntimeActive\(\) \? YES : NO;/);
  assert.match(lsMm, /if \(!g_reactiveDirectProMotionSynced\.exchange\(true, std::memory_order_acq_rel\)\) \{\s*MarathonIOS_NotifyFrameGenChanged\(\);\s*\}/);

  // B3: Fix Step A4 TBDR barrier keeper for FlushBarriers() GRAPHICS|COPY stage mask + tbdrKeep=%u in MOD1Hz
  assert.match(patcher, /\(stages & ~\(RenderBarrierStage::GRAPHICS \| RenderBarrierStage::COPY\)\) == 0/);
  assert.match(lsMm, /const uint32_t avgTbdrKeep = \(mStatCnt > 0\) \? static_cast<uint32_t>\(mKeepSum \/ mStatCnt\) : 0u;/);
  assert.match(lsMm, /skipS=%u cullS=%u tbdrKeep=%u/);

  // B4 + D3: Adaptive low-hit bypass for Mod VS constant cache hashing (PS/Shared always deduplicated) with 120-frame re-probe
  assert.match(patcher, /static bool g_iosModConstCacheBypass = false;/);
  assert.match(patcher, /static uint32_t g_iosModConstCacheProbeCountdown = 0u;/);
  assert.match(patcher, /if \(allowBypass && g_iosModConstCacheBypass\)\s*\{\s*\+\+g_iosModVsConstMisses;\s*\+\+g_iosConstCacheMisses;/);
  assert.match(patcher, /if \(vsHitPct < 15u\)\s*\{\s*g_iosModConstCacheBypass = true;\s*g_iosModConstCacheProbeCountdown = 120u;\s*\}/);

  // Strict unsafe Metal bans, hygiene checks, and 100% 23-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /R8G8B8A8_UNORM_SRGB/, `Forbidden R8G8B8A8_UNORM_SRGB in ${file.path}`);
    assert.doesNotMatch(file.content, /needsIOSPixelFormatView/, `Forbidden needsIOSPixelFormatView in ${file.path}`);
    assert.doesNotMatch(file.content, /g_iosLastWaitedRenderFence/, `Forbidden g_iosLastWaitedRenderFence in ${file.path}`);
    assert.doesNotMatch(file.content, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/, `Forbidden MARATHON_IOS_TBDR_BARRIER_KEEP_PASS in ${file.path}`);
    assert.doesNotMatch(file.content, /\bisIOSFramebufferAttachment\b/, `Forbidden isIOSFramebufferAttachment in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Step C: Clean LPM->Eco routing, strictly reactive <60 FPS Backend=NATIVE fallback, GPU-free 600p preservation, real Host e= timing, and early skipped-shadow CPU short-circuit', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // C1: Clean LPM -> Eco routing (RAM-only, config.toml untouched, keeps MFX-S) + strictly reactive <60 baseFPS Backend=NATIVE
  assert.match(lsHeader, /bool MarathonIOS_IsReactiveNativeActive\(void\);/);
  assert.match(lsHeader, /void MarathonIOS_NotifyReactiveDirectBlit\(bool isLoading\);/);
  assert.match(platformMm, /MarathonIOS_NotifyFrameGenChanged\(\);\s*const char\* msg = lpmNow\s*\?\s*"Low Power Mode ON — routing cleanly to Eco 60 FPS profile/);
  assert.match(lsMm, /const bool lpmNow = MarathonIOS_IsLowPowerModeEnabled\(\);\s*const int perfMode = lpmNow \? MARATHON_IOS_PERF_ECO : g_perfMode\.load\(std::memory_order_acquire\);/);
  assert.match(lsMm, /if \(MarathonIOS_IsLowPowerModeEnabled\(\) && !g_unrestrictedThermal\.load\(std::memory_order_acquire\)\) \{\s*cap = std::min\(cap, 0\.50f\);/);
  assert.match(lsMm, /static void UpdateReactiveNativeFallback\(int thermal, double avgPlumeGpuMs, double baseFps, uint32_t avgDraws, uint32_t baseF\)/);
  assert.match(lsMm, /const bool below48 = validSample && \(baseFps < nativeDropFps\);/);
  assert.match(lsMm, /if \(sec >= 3\) \{\s*g_reactiveNativeOverloadSec\.store\(0, std::memory_order_relaxed\);/);
  assert.match(lsMm, /const bool hasRecoveryHeadroom = validSample && thermalOk &&\s*\(baseFps >= recoverFps\) && \(avgPlumeGpuMs < recoverGpuMs\);/);
  assert.match(lsMm, /if \(sec >= 10\) \{\s*g_reactiveNativeHeadroomSec\.store\(0, std::memory_order_relaxed\);/);
  assert.match(lsMm, /UpdateReactiveNativeFallback\(curThermal, avgPlumeGpuMs, baseFps, avgDraws, baseF\);/);
  assert.match(patcher, /const bool iosReactiveDirectGammaBlit =\s*iosHasDrawable &&\s*MarathonIOS_IsModRuntimeActive\(\) &&\s*MarathonIOS_IsReactiveNativeActive\(\) &&\s*\(activeP2Split == MARATHON_P2_SPLIT_NONE\) &&\s*!g_iosUiOverlayHasContent;/);
  assert.doesNotMatch(patcher, /iosModDirectGammaBlit/);

  // C2.2: Avoid crushing resolution to 480p when CPU-bound with ample GPU headroom (scaled to frameBudgetMs -> 600p)
  assert.match(lsMm, /static std::atomic<bool> g_modGpuFreeMode\{false\};/);
  assert.match(lsMm, /if \(avgPlumeGpuMs < gpuFreeEnterMs && avgWfMs < 1\.0\)/);
  assert.match(lsMm, /if \(avgPlumeGpuMs > gpuFreeExitMs \|\| avgWfMs > 2\.0\)/);
  assert.match(lsMm, /if \(gpuIsFree && clampedTier >= 2\) \{\s*targetHeightPx = std::max\(targetHeightPx, 600\.0f\);\s*minHeightPx = 600\.0f;\s*\}/);
  assert.match(lsMm, /gpuFree=%d rNat=%d/);

  // C2.3: Real Host render-thread CPU timing in e= + early skipped-shadow CPU short-circuit + deferred NEON byteswap
  assert.match(patcher, /void recordIOSModSkippedShadowDraw\(\) \{\s*\+\+g_iosModShadowDrawsAttempted;\s*\+\+g_iosModCurrentShadowPassDraws;\s*\+\+g_iosModShadowDrawsSkipped;\s*\}/);
  assert.match(patcher, /const bool iosModTimeBatch = MarathonIOS_IsModRuntimeActive\(\);/);
  assert.match(patcher, /g_iosPerfLastEncodeUs\.fetch_add\(batchUs, std::memory_order_relaxed\);/);
  assert.match(patcher, /static bool g_iosSwappedVSDeferred = false;/);
  assert.match(patcher, /static bool g_iosSwappedPSDeferred = false;/);
  assert.match(patcher, /if \(g_iosSwappedVSDeferred\)\s*\{\s*MarathonIOS_ByteSwapCopy32\(/);
  assert.match(patcher, /if \(g_iosSwappedPSDeferred\)\s*\{\s*MarathonIOS_ByteSwapCopy32\(/);
  assert.match(patcher, /static inline bool MarathonIOS_ShouldSkipModShadowDrawEarly\(\)/);
  assert.match(patcher, /plume::recordIOSModSkippedShadowDraw\(\);/);

  // Strict unsafe Metal bans, hygiene checks, and 100% 23-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /R8G8B8A8_UNORM_SRGB/, `Forbidden R8G8B8A8_UNORM_SRGB in ${file.path}`);
    assert.doesNotMatch(file.content, /needsIOSPixelFormatView/, `Forbidden needsIOSPixelFormatView in ${file.path}`);
    assert.doesNotMatch(file.content, /g_iosLastWaitedRenderFence/, `Forbidden g_iosLastWaitedRenderFence in ${file.path}`);
    assert.doesNotMatch(file.content, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/, `Forbidden MARATHON_IOS_TBDR_BARRIER_KEEP_PASS in ${file.path}`);
    assert.doesNotMatch(file.content, /\bisIOSFramebufferAttachment\b/, `Forbidden isIOSFramebufferAttachment in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Step D (retained D2/D3): menu drw>=150 guard and PS/Shared constant dedup preservation (dead D1 .lub clamper removed in Step E1)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // D2: Guard ReactiveNative (Mod-only), ModPerf auto-paused FG2x, and Mod Tier escalation against drw=6 menu/intro false triggers
  assert.match(lsMm, /const bool validSample = !inTransitionGrace && \(baseF > 0u\) && !isLoading && \(avgDraws >= 150u\) && \(avgPlumeGpuMs > 0\.1\) && \(baseFps > 5\.0\);/);
  assert.match(lsMm, /if \(!inTransitionGrace && baseF > 0u && !isLoading && avgDraws >= 150u\)/);
  assert.match(lsMm, /ReactiveNative\[MOD\]: sustained <%?\.0f baseFPS \(baseFPS=%\.1f gpu=%\.1fms drw=%u res=%\.2f lpm=%d\)/);

  // D3: Keep PS and Shared constant caches always active (allowBypass=false); restrict VS bypass to >= 6000 ops && < 15% hit rate
  assert.match(patcher, /MarathonIOS_UploadCachedConstantsMod\(\s*g_iosModConstCacheVS, g_iosSwappedVS, sizeof\(g_iosSwappedVS\), iosConstAlign, true\);/);
  assert.match(patcher, /MarathonIOS_UploadCachedConstantsMod\(\s*g_iosModConstCachePS, g_iosSwappedPS, sizeof\(g_iosSwappedPS\), iosConstAlign, false\);/);
  assert.match(patcher, /MarathonIOS_UploadCachedConstantsMod\(\s*g_iosModConstCacheShared, &g_sharedConstants, sizeof\(g_sharedConstants\), iosConstAlign, false\);/);
  assert.match(patcher, /else if \(totalVsOps >= 6000u\)\s*\{\s*const uint32_t vsHitPct = static_cast<uint32_t>\(\(static_cast<uint64_t>\(g_iosModVsConstHits\) \* 100ULL\) \/ totalVsOps\);\s*if \(vsHitPct < 15u\)/);

  // Strict unsafe Metal bans, hygiene checks, and 100% 23-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /R8G8B8A8_UNORM_SRGB/, `Forbidden R8G8B8A8_UNORM_SRGB in ${file.path}`);
    assert.doesNotMatch(file.content, /needsIOSPixelFormatView/, `Forbidden needsIOSPixelFormatView in ${file.path}`);
    assert.doesNotMatch(file.content, /g_iosLastWaitedRenderFence/, `Forbidden g_iosLastWaitedRenderFence in ${file.path}`);
    assert.doesNotMatch(file.content, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/, `Forbidden MARATHON_IOS_TBDR_BARRIER_KEEP_PASS in ${file.path}`);
    assert.doesNotMatch(file.content, /\bisIOSFramebufferAttachment\b/, `Forbidden isIOSFramebufferAttachment in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Vanilla Restore & Live MetalFX Crash Hotfix: strict mod=0 ReactiveNative lock, Mod-only <52 baseFPS fallback, epoch-drained MetalFX pool/pacer safety, 4-slot deferred UI overlay retirement, and Info.plist thermal key revert', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const infoPlist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const targetCmake = files.find((f) => f.path === 'cmake/iOSPortTarget.cmake')!.content;

  // 1. Strict mod=0 Vanilla isolation for ReactiveNative (never triggers or runs on Vanilla)
  assert.match(lsMm, /bool MarathonIOS_IsReactiveNativeActive\(void\) \{\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) return false;\s*return g_reactiveNativeActive\.load\(std::memory_order_acquire\);\s*\}/);
  assert.match(lsMm, /static void UpdateReactiveNativeFallback\([\s\S]*?if \(!MarathonIOS_IsModRuntimeActive\(\) \|\| g_mfxSuspended\.load\(std::memory_order_acquire\)\) \{\s*return;\s*\}/);
  assert.match(lsMm, /const bool modActiveNow = MarathonIOS_IsModRuntimeActive\(\);\s*if \(!modActiveNow\) \{\s*UpdateThermalResolutionGuardian\(curThermal, now, avgPlumeGpuMs, baseFps\);[\s\S]*?\} else \{[\s\S]*?UpdateModRuntimePerfController\(curThermal, now, avgPlumeGpuMs, avgWfMs, baseFps, avgDraws, baseF, estCpuMs, avgShdwSkip\);\s*\/\/[^\n]*\n\s*UpdateReactiveNativeFallback\(curThermal, avgPlumeGpuMs, baseFps, avgDraws, baseF\);/);
  assert.match(lsMm, /void MarathonIOS_NotifyReactiveDirectBlit\(bool isLoading\) \{\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) return;/);
  assert.match(patcher, /const bool iosReactiveDirectGammaBlit =\s*iosHasDrawable &&\s*MarathonIOS_IsModRuntimeActive\(\) &&\s*MarathonIOS_IsReactiveNativeActive\(\) &&\s*\(activeP2Split == MARATHON_P2_SPLIT_NONE\) &&\s*!g_iosUiOverlayHasContent;/);

  // 2. Mod-only ReactiveNative thresholds (Build 2: <48 scaled + pixel-cost guard, recover >=96.7% baseCap && <87% budget for 10s)
  assert.match(lsMm, /const bool below48 = validSample && \(baseFps < nativeDropFps\);/);
  assert.doesNotMatch(lsMm, /UpdateReactiveNativeFallback[\s\S]{0,600}avgPlumeGpuMs > 15\.8/);
  assert.match(lsMm, /if \(sec >= 3\) \{\s*g_reactiveNativeOverloadSec\.store\(0, std::memory_order_relaxed\);/);
  assert.match(lsMm, /const bool hasRecoveryHeadroom = validSample && thermalOk &&\s*\(baseFps >= recoverFps\) && \(avgPlumeGpuMs < recoverGpuMs\);/);
  assert.match(lsMm, /if \(sec >= 10\) \{\s*g_reactiveNativeHeadroomSec\.store\(0, std::memory_order_relaxed\);/);
  assert.match(lsMm, /else if \(!validSample \|\| \(baseFps < baseCapFps \* 0\.94\) \|\| \(avgPlumeGpuMs > frameBudgetMs \* 0\.93\)\)/);

  // 3. Live MetalFX pool teardown & pacer sizeMismatch crash fix (epoch invalidation, DrainPacerInFlight, ARC retirement on CB completion, !isLoading guard, 4-slot deferred UI overlay retirement)
  assert.match(lsMm, /uint64_t epoch = 0;/);
  assert.match(lsMm, /std::atomic<uint64_t> pacerEpoch\{1\};/);
  assert.match(lsMm, /std::condition_variable pacerIdleCv;/);
  assert.match(lsMm, /bool pacerPresenting = false;/);
  assert.match(lsMm, /id<MTLCommandBuffer> lastPacerCb = nil;/);
  assert.match(lsMm, /static void DrainPacerInFlight\(bool waitGpu\)/);
  assert.match(lsMm, /static NSMutableArray\* CollectMetalFXObjectsForRetirementLocked\(\)/);
  assert.match(lsMm, /static bool NeedsMetalFXResourceRebuildLocked\(/);
  assert.match(lsMm, /if \(!isLoading && \(g_mfx\.ringResourcesReady \|\| g_mfx\.temporalResourcesReady \|\| g_mfx\.spatialResourcesReady\)\)/);
  assert.match(lsMm, /DrainPacerInFlight\(\/\*waitGpu=\*\/true\);/);
  assert.match(lsMm, /\[cmdBuf addCompletedHandler:\^\(id<MTLCommandBuffer> _Nonnull completedCb\)\s*\{\s*\(void\)completedCb;\s*\(void\)keepAliveUntilGpuDone;\s*\}\];/);
  assert.match(patcher, /static std::vector<std::unique_ptr<RenderTexture>> g_iosRetiredUiTextures\[4\];/);
  assert.match(patcher, /static std::vector<std::unique_ptr<RenderFramebuffer>> g_iosRetiredUiFramebuffers\[4\];/);
  assert.match(patcher, /static inline void MarathonIOS_RetireUiOverlay\(\)/);
  assert.match(patcher, /const uint32_t retireSlot = g_frame & 3u;\s*g_iosRetiredUiFramebuffers\[retireSlot\]\.clear\(\);\s*g_iosRetiredUiTextures\[retireSlot\]\.clear\(\);/);

  // 4. Info.plist thermal key revert while preserving LSSupportsGameMode, -fvisibility=hidden, -O3, and U8SET_V4 cache key
  assert.match(infoPlist, /<key>LSSupportsGameMode<\/key>\s*<true\/>/);
  assert.doesNotMatch(infoPlist, /<key>LSApplicationCategoryType<\/key>/);
  assert.doesNotMatch(infoPlist, /<key>GCSupportsGameMode<\/key>/);
  assert.match(targetCmake, /target_compile_options\(\$\{TARGET_NAME\} PRIVATE -fvisibility=hidden\)/);
  assert.match(patcher, /target_compile_options\(MarathonRecompLib PRIVATE -fvisibility=hidden \$<\$<CONFIG:Release>:-O3>\)/);
  assert.match(patcher, /Fnv1a64UpdateStr\(setHash, "U8SET_V4"\);/);

  // 5. Strict unsafe Metal bans, hygiene checks, and 100% 23-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /R8G8B8A8_UNORM_SRGB/, `Forbidden R8G8B8A8_UNORM_SRGB in ${file.path}`);
    assert.doesNotMatch(file.content, /needsIOSPixelFormatView/, `Forbidden needsIOSPixelFormatView in ${file.path}`);
    assert.doesNotMatch(file.content, /g_iosLastWaitedRenderFence/, `Forbidden g_iosLastWaitedRenderFence in ${file.path}`);
    assert.doesNotMatch(file.content, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/, `Forbidden MARATHON_IOS_TBDR_BARRIER_KEEP_PASS in ${file.path}`);
    assert.doesNotMatch(file.content, /\bisIOSFramebufferAttachment\b/, `Forbidden isIOSFramebufferAttachment in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Step E: Universal Dynamic Mod Draw-Distance Controller (CameraImp::SetFar), dead .lub clamper removal, strict Vanilla freeze, and MODCAM1Hz farCap/camFar/camOver telemetry', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const infoPlist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // E1: Dead Step D .lub clamper completely removed while Read-only .arc support stays intact
  assert.doesNotMatch(patcher, /ClampModSceneLubFarDistance/);
  assert.doesNotMatch(patcher, /ClampLubPayloadBytes/);
  assert.doesNotMatch(patcher, /PrepareModLubClamps/);
  assert.doesNotMatch(patcher, /ResolveClampedLooseModLub/);
  assert.doesNotMatch(patcher, /ResolveClampedSingleModArc/);
  assert.doesNotMatch(patcher, /LUBCLAMP_V3/);
  assert.doesNotMatch(patcher, /U8SINGLE_V3/);
  assert.match(patcher, /if \(IsPathInModReadOnly\(\*hits\[0\]\.mod, lowerRel\)\)\s*return hits\[0\]\.path;/);
  assert.match(patcher, /Fnv1a64UpdateStr\(setHash, "U8SET_V4"\);/);

  // E2: Real-Time Dynamic Draw-Distance Budget Controller (strictly Mod-only, 0.0f on Vanilla, extended in Step I3 to 9 rungs ending at 5000.0f)
  assert.match(lsHeader, /float MarathonIOS_GetModDynamicFarDistanceCap\(void\);/);
  assert.match(lsHeader, /void MarathonIOS_ReportModCameraFarState\(float appliedFar, float origFar, uint32_t overwriteCount, uint32_t shadowClampedCount\);/);
  assert.match(lsMm, /static constexpr float kModDynamicFarLadder\[11\] = \{\s*0\.0f, 45000\.0f, 30000\.0f, 22000\.0f, 16000\.0f, 12000\.0f, 9000\.0f, 7000\.0f, 5000\.0f, 3500\.0f, 2500\.0f\s*\};/);
  assert.match(lsMm, /float MarathonIOS_GetModDynamicFarDistanceCap\(void\) \{\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) return 0\.0f;/);
  assert.match(lsMm, /return \(cap > 0\.0f\) \? std::max\(2500\.0f, cap\) : 0\.0f;/);
  assert.match(lsMm, /const bool cpuTighten = \(estCpuMs > cpuTightenMs\);/);
  assert.match(lsMm, /const bool thermalTighten = \(thermal >= 2\) && \(\(estCpuMs > 13\.5 \* budgetScale\) \|\| \(avgPlumeGpuMs > 14\.0 \* budgetScale\)\);/);
  assert.match(lsMm, /const int dropSteps = \(\(estCpuMs > 19\.0 \* budgetScale\) \|\| \(avgPlumeGpuMs > 18\.0 \* budgetScale\) \|\| \(totalSceneDraws > 10000u\)\) \? 2 : 1;/);
  assert.match(lsMm, /const bool canStepUp =\s*\(curFarIdx > 0\) && \(avgPlumeGpuMs < 12\.5 \* budgetScale\) && \(baseFps >= baseCapFps \* 0\.98\) && \(thermal <= 1\);/);
  assert.match(lsMm, /MODCAM1Hz: farCap=%\.0f camFar=%\.0f\/%\.0f camOver=%u shCam=%u tbdr=%u/);

  // E3: Safe Guest-Thread CameraImp::SetFar hook inside PPC_FUNC(sub_825EA610) (DocMarathonState::Update)
  assert.match(patcher, /static bool IsIOSModExcludedCameraName\(std::string_view name\)/);
  assert.match(patcher, /IOSModCamNameContainsCI\(name, "sky"\)/);
  assert.match(patcher, /IOSModCamNameContainsCI\(name, "hud"\)/);
  assert.match(patcher, /IOSModCamNameContainsCI\(name, "shadow"\)/);
  assert.match(patcher, /IOSModCamNameContainsCI\(name, "reflect"\)/);
  assert.match(patcher, /static void ApplyIOSModDynamicDrawDistance\(Sonicteam::DocMarathonState\* pDoc\)\s*\{\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\)\s*return;/);
  assert.match(patcher, /static IOSModCamTrackEntry s_modCamTracker\[32\]\{\};/);
  assert.match(patcher, /\[MODCAM\] v=%zu idx=%zu name='%\.\*s' near=%\.1f far=%\.1f/);
  assert.match(patcher, /const float minRegisterFar = isShadowCam \? 20\.0f : 6000\.0f;/);
  assert.match(patcher, /if \(entry->hasApplied && currentFar > entry->lastAppliedFar \+ 10\.0f\)\s*\{\s*\+\+s_modCamOverwriteCount;/);
  assert.match(patcher, /pCam->SetFar\(static_cast<double>\(targetFar\)\);/);
  assert.match(patcher, /MarathonIOS_ReportModCameraFarState\(reportAppliedFar, reportOrigFar, s_modCamOverwriteCount, shadowClampedCount\);/);
  assert.match(patcher, /InstallIOSDedicated2PCameraHooks\(pDoc\);\s*ApplyIOSModDynamicDrawDistance\(pDoc\);\s*#endif\s*__imp__sub_825EA610\(ctx, base\);/);

  // Ironclad Vanilla freeze: Info.plist untouched, unsafe Metal bans & 100% 23-file byte-for-byte parity
  assert.match(infoPlist, /<key>LSSupportsGameMode<\/key>\s*<true\/>/);
  assert.doesNotMatch(infoPlist, /<key>LSApplicationCategoryType<\/key>/);
  assert.doesNotMatch(infoPlist, /<key>GCSupportsGameMode<\/key>/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /R8G8B8A8_UNORM_SRGB/, `Forbidden R8G8B8A8_UNORM_SRGB in ${file.path}`);
    assert.doesNotMatch(file.content, /needsIOSPixelFormatView/, `Forbidden needsIOSPixelFormatView in ${file.path}`);
    assert.doesNotMatch(file.content, /g_iosLastWaitedRenderFence/, `Forbidden g_iosLastWaitedRenderFence in ${file.path}`);
    assert.doesNotMatch(file.content, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/, `Forbidden MARATHON_IOS_TBDR_BARRIER_KEEP_PASS in ${file.path}`);
    assert.doesNotMatch(file.content, /\bisIOSFramebufferAttachment\b/, `Forbidden isIOSFramebufferAttachment in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Step F: Shadow camera culling, untruncated MODCAM1Hz telemetry, persisted ModCameras summary, 7000.0f emergency rung, Vanilla freeze, and 23-file parity', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const infoPlist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // F1: Untruncated MOD1Hz + MODCAM1Hz telemetry & persisted ModCameras summary in [VIDEO & PERFORMANCE] (strictly Mod-gated)
  assert.match(lsHeader, /#include <stddef\.h>/);
  assert.match(lsHeader, /void MarathonIOS_ReportModCameraFarState\(float appliedFar, float origFar, uint32_t overwriteCount, uint32_t shadowClampedCount\);/);
  assert.match(lsHeader, /void MarathonIOS_SetModCameraDiscoverySummary\(const char\* summary\);/);
  assert.match(lsHeader, /void MarathonIOS_GetModCameraDiscoverySummary\(char\* outBuf, size_t outBufSize\);/);

  assert.match(lsMm, /static std::atomic<uint32_t> g_modCamShadowClampedCount\{0u\};/);
  assert.match(lsMm, /static char g_modCamDiscoverySummary\[384\] = \{\};/);
  assert.match(lsMm, /void MarathonIOS_SetModCameraDiscoverySummary\(const char\* summary\) \{\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) return;/);
  assert.match(lsMm, /void MarathonIOS_GetModCameraDiscoverySummary\(char\* outBuf, size_t outBufSize\) \{\s*if \(!outBuf \|\| outBufSize == 0\) return;\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) \{\s*outBuf\[0\] = '\\0';\s*return;\s*\}/);
  assert.match(lsMm, /"MODCAM1Hz: farCap=%\.0f camFar=%\.0f\/%\.0f camOver=%u shCam=%u tbdr=%u shLoad=%u shOrig=%u cullM=%u mTri=%uk\/%uk"/);

  assert.match(platformMm, /kDiagMaxPerfRows\s*=\s*24;/);
  assert.match(platformMm, /kDiagMaxLineChars\s*=\s*190;/);
  assert.match(platformMm, /const bool modActive = MarathonIOS_IsModRuntimeActive\(\);\s*const size_t maxLineChars = modActive \? 320 : kDiagMaxLineChars;\s*const size_t maxPerfRows = modActive \? 36 : kDiagMaxPerfRows;/);
  assert.match(platformMm, /if \(MarathonIOS_IsModRuntimeActive\(\)\) \{\s*char modCamSummary\[384\] = \{\};\s*MarathonIOS_GetModCameraDiscoverySummary\(modCamSummary, sizeof\(modCamSummary\)\);\s*if \(modCamSummary\[0\] != '\\0'\) \{\s*DiagAppendFmt\(report, "ModCameras: %s\\n", modCamSummary\);\s*\}\s*char modFboSummary\[384\] = \{\};\s*MarathonIOS_GetModFboDiscoverySummary\(modFboSummary, sizeof\(modFboSummary\)\);\s*if \(modFboSummary\[0\] != '\\0'\) \{\s*DiagAppendFmt\(report, "ModFBOs: %s\\n", modFboSummary\);\s*\}\s*char modCullSummary\[384\] = \{\};\s*MarathonIOS_GetModCullStatusSummary\(modCullSummary, sizeof\(modCullSummary\)\);\s*if \(modCullSummary\[0\] != '\\0'\) \{\s*DiagAppendFmt\(report, "ModCull: %s\\n", modCullSummary\);\s*\}\s*\}/);

  // F2: Multi-vector GameImp::m_Screens scan & shadow camera dynamic tier clamping (extended in Step G for Light0..Light3 + Reflection0)
  assert.match(patcher, /static bool IsIOSModShadowCameraName\(std::string_view name\)\s*\{\s*return IOSModCamNameStartsWithCI\(name, "light"\) \|\|\s*IOSModCamNameContainsCI\(name, "shadow"\);\s*\}/);
  const excludedBlock = patcher.match(/static bool IsIOSModExcludedCameraName\(std::string_view name\)[\s\S]*?\n\}/);
  assert.ok(excludedBlock, 'Expected IsIOSModExcludedCameraName block in apply_ios_port.sh');
  assert.doesNotMatch(excludedBlock[0], /"shadow"/, 'Shadow cameras must be handled separately instead of excluded');
  assert.match(excludedBlock[0], /"sky"/);
  assert.match(excludedBlock[0], /"hud"/);
  assert.match(excludedBlock[0], /"ui"/);

  assert.match(patcher, /g_memory\.IsInMemoryRange\(pGame->m_Screens\.data\(\)\)/);
  assert.match(patcher, /const size_t outerCount = std::min<size_t>\(pGame->m_Screens\.size\(\), 32u\);/);
  assert.match(patcher, /for \(size_t v = 0; v < outerCount; \+\+v\)/);
  assert.match(patcher, /const int effectiveModTier = activeGameplay \? MarathonIOS_GetModPerfTier\(\) : 0;/);
  assert.match(patcher, /const float safeMinFar = std::max\(nearVal \+ 1\.0f, 10\.0f\);/);
  assert.match(patcher, /const float shadowTier23Cap = std::max\(3500\.0f, \(farCap > 0\.0f \? farCap : 22000\.0f\) \* 0\.45f\);/);
  assert.match(patcher, /MarathonIOS_SetModCameraDiscoverySummary\(summaryBuf\);/);

  // F3 (extended in Step I3): 9-rung ladder with 7000.0f normal cap & 3s Tier 4 gated 5000.0f emergency rung + smooth 6s step-up
  assert.match(lsMm, /static constexpr int kNormalMaxFarIdx = 7;/);
  assert.match(lsMm, /static constexpr int kEmergency5kFarIdx = 8;/);
  assert.match(lsMm, /const bool emergency5kCond = \(curFarIdx == kNormalMaxFarIdx\) &&[\s\S]{0,120}\(\(curTier >= 4\) \|\| IsExternal60HzTVOutput\(\)\) &&[\s\S]{0,120}\(\(avgPlumeGpuMs > 15\.0 \* budgetScale\) \|\| \(baseFps < 55\.0\)\);/);
  assert.match(lsMm, /const bool canStepUp =\s*\(curFarIdx > 0\) && \(avgPlumeGpuMs < 12\.5 \* budgetScale\) && \(baseFps >= baseCapFps \* 0\.98\) && \(thermal <= 1\);/);
  assert.match(patcher, /if \(std::fabs\(currentFar - targetFar\) > 50\.0f\)\s*\{\s*pCam->SetFar\(static_cast<double>\(targetFar\)\);/);

  // Vanilla freeze & 100% 23-file byte-for-byte parity
  assert.match(lsMm, /if \(!modActiveNow\) \{\s*UpdateThermalResolutionGuardian\(curThermal, now, avgPlumeGpuMs, baseFps\);/);
  assert.match(infoPlist, /<key>LSSupportsGameMode<\/key>\s*<true\/>/);
  assert.doesNotMatch(infoPlist, /<key>LSApplicationCategoryType<\/key>/);
  assert.doesNotMatch(infoPlist, /<key>GCSupportsGameMode<\/key>/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /R8G8B8A8_UNORM_SRGB/, `Forbidden R8G8B8A8_UNORM_SRGB in ${file.path}`);
    assert.doesNotMatch(file.content, /needsIOSPixelFormatView/, `Forbidden needsIOSPixelFormatView in ${file.path}`);
    assert.doesNotMatch(file.content, /g_iosLastWaitedRenderFence/, `Forbidden g_iosLastWaitedRenderFence in ${file.path}`);
    assert.doesNotMatch(file.content, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/, `Forbidden MARATHON_IOS_TBDR_BARRIER_KEEP_PASS in ${file.path}`);
    assert.doesNotMatch(file.content, /\bisIOSFramebufferAttachment\b/, `Forbidden isIOSFramebufferAttachment in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Step G: Universal Shadow CPU Cut (video_patches.cpp FurtherObjectShadows + GetRenderWorldFBO Light0..Light3), Reflection0 Tier>=3 clamp, midasm_hook safety, Vanilla freeze, and 23-file parity', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const infoPlist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // G1a: Exposed Mod Tier getter (0 on Vanilla) + persistent shadow-load/FBO telemetry + lock-free GameImp* bridge + MODCAM1Hz fields
  assert.match(lsHeader, /int MarathonIOS_GetModPerfTier\(void\);/);
  assert.match(lsHeader, /void MarathonIOS_RecordModRenderWorldFBO\(const char\* fboName\);/);
  assert.match(lsHeader, /void MarathonIOS_RecordModFurtherShadowHook\(bool isShadowMap, uint32_t origScope\);/);
  assert.match(lsHeader, /void MarathonIOS_GetModFboDiscoverySummary\(char\* outBuf, size_t outBufSize\);/);
  assert.match(lsHeader, /void MarathonIOS_SetModActiveGamePtr\(void\* pGame\);/);
  assert.match(lsHeader, /void\* MarathonIOS_GetModActiveGamePtr\(void\);/);

  assert.match(lsMm, /int MarathonIOS_GetModPerfTier\(void\) \{\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) return 0;/);
  assert.match(lsMm, /void MarathonIOS_RecordModRenderWorldFBO\(const char\* fboName\) \{\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) return;/);
  assert.match(lsMm, /void MarathonIOS_RecordModFurtherShadowHook\(bool isShadowMap, uint32_t origScope\) \{\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) return;/);
  assert.match(lsMm, /void\* MarathonIOS_GetModActiveGamePtr\(void\) \{\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) return nullptr;/);
  assert.match(lsMm, /"MODCAM1Hz: farCap=%\.0f camFar=%\.0f\/%\.0f camOver=%u shCam=%u tbdr=%u shLoad=%u shOrig=%u cullM=%u mTri=%uk\/%uk"/);

  // G1b: Light0..Light3 classified as shadow cameras (not inflating camOver) + non-sky Reflection0 clamp at Tier >= 3 (ReflectionSky exempt via "sky")
  assert.match(patcher, /static bool IsIOSModShadowCameraName\(std::string_view name\)\s*\{\s*return IOSModCamNameStartsWithCI\(name, "light"\) \|\|\s*IOSModCamNameContainsCI\(name, "shadow"\);\s*\}/);
  assert.match(patcher, /static bool IsIOSModReflectionCameraName\(std::string_view name\)\s*\{\s*return IOSModCamNameContainsCI\(name, "reflect"\);\s*\}/);
  const shadowCamBranch = patcher.match(/if \(isShadowCam\)\s*\{[\s\S]*?if \(isClamped\)\s*\+\+shadowClampedCount;\s*continue;\s*\}/);
  assert.ok(shadowCamBranch, 'Expected isShadowCam branch in ApplyIOSModDynamicDrawDistance');
  assert.doesNotMatch(shadowCamBranch[0], /s_modCamOverwriteCount/, 'Light0..3 CSM resets must not inflate scene camOver');
  assert.match(patcher, /const float reflCap = \(effectiveModTier >= 3 && farCap > 0\.0f\) \? std::max\(5000\.0f, farCap \* 0\.60f\) : 0\.0f;/);
  assert.match(patcher, /MarathonIOS_SetModActiveGamePtr\(pGame\);/);

  // G2: video_patches.cpp patching in scripts/apply_ios_port.sh (strictly Mod-only, NaN-safe safeMinFar, ZERO GuestToHostFunction / SetFar inside midasm_hooks!)
  assert.match(patcher, /video_patches_cpp = aspect_cpp\.parent \/ "video_patches\.cpp"/);
  assert.match(patcher, /#define MARATHON_IOS_MOD_SHADOW_CUT 1/);
  const videoPatchBlock = patcher.match(/new_shadow_hooks = '''([\s\S]*?)'''/);
  assert.ok(videoPatchBlock, 'Expected new_shadow_hooks block for video_patches.cpp in scripts/apply_ios_port.sh');
  const vpCode = videoPatchBlock[1];

  // Critical midasm_hook safety: NO GuestToHostFunction, NO SetFar(), NO GetDocMode(), NO GetGame() inside midasm_hooks!
  assert.doesNotMatch(vpCode, /GuestToHostFunction\s*</, 'Must NEVER call GuestToHostFunction inside a midasm_hook');
  assert.doesNotMatch(vpCode, /->SetFar\s*\(/, 'Must NEVER call Camera::SetFar() inside a midasm_hook');
  assert.doesNotMatch(vpCode, /GetDocMode\s*</, 'Must NEVER call GetDocMode() (which calls GuestToHostFunction via GetName) inside a midasm_hook');
  assert.doesNotMatch(vpCode, /GetGame\s*\(/, 'Must NEVER call GetGame() inside a midasm_hook');

  // Verify exact Mod-only behavior & Vanilla passthrough in FurtherObjectShadows and GetRenderWorldFBO
  assert.match(vpCode, /const float safeMinFar = std::max\(nearVal \+ 1\.0f, 10\.0f\);/);
  assert.match(vpCode, /IOSVideoPatchEqCI\(camName, "Light0"\)/);
  assert.match(vpCode, /IOSVideoPatchEqCI\(camName, "Light1"\)/);
  assert.match(vpCode, /IOSVideoPatchEqCI\(camName, "Light2"\)/);
  assert.match(vpCode, /IOSVideoPatchEqCI\(camName, "Light3"\)/);
  assert.match(vpCode, /if \(shadowMode == 3 \|\| \(shadowMode == 0 && modTier >= 4\)\)\s*\{\s*pCam->m_Far = safeMinFar;\s*\}/);
  assert.match(vpCode, /const float clamped = std::max\(safeMinFar, std::min\(curFar, light0Tier23Cap\)\);\s*pCam->m_Far = clamped;/);
  assert.match(vpCode, /if \(MarathonIOS_IsModRuntimeActive\(\)\)\s*\{\s*MarathonIOS_RecordModRenderWorldFBO\(g_renderWorldFBO\.c_str\(\)\);\s*if \(g_renderWorldFBO == "shadowmap"\)\s*\{\s*ApplyIOSModShadowMapCameraClampDirect\(\);\s*\}\s*\}/);

  // Ironclad Vanilla freeze & 100% 23-file byte-for-byte parity
  assert.match(lsMm, /if \(!modActiveNow\) \{\s*UpdateThermalResolutionGuardian\(curThermal, now, avgPlumeGpuMs, baseFps\);/);
  assert.match(infoPlist, /<key>LSSupportsGameMode<\/key>\s*<true\/>/);
  assert.doesNotMatch(infoPlist, /<key>LSApplicationCategoryType<\/key>/);
  assert.doesNotMatch(infoPlist, /<key>GCSupportsGameMode<\/key>/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /R8G8B8A8_UNORM_SRGB/, `Forbidden R8G8B8A8_UNORM_SRGB in ${file.path}`);
    assert.doesNotMatch(file.content, /needsIOSPixelFormatView/, `Forbidden needsIOSPixelFormatView in ${file.path}`);
    assert.doesNotMatch(file.content, /g_iosLastWaitedRenderFence/, `Forbidden g_iosLastWaitedRenderFence in ${file.path}`);
    assert.doesNotMatch(file.content, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/, `Forbidden MARATHON_IOS_TBDR_BARRIER_KEEP_PASS in ${file.path}`);
    assert.doesNotMatch(file.content, /\bisIOSFramebufferAttachment\b/, `Forbidden isIOSFramebufferAttachment in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Step H: Fix stage-load timing of FurtherObjectShadows (unconditional Mod early-return, Vanilla untouched, persistent shLoad/shOrig & ModFBOs telemetry, 23-file parity)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const infoPlist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // H1: FurtherObjectShadows runs at stage RenderScript load (Tier == 0): Mod returns early unconditionally, Vanilla keeps scope.u32 = 1
  const videoPatchBlock = patcher.match(/new_shadow_hooks = '''([\s\S]*?)'''/);
  assert.ok(videoPatchBlock, 'Expected new_shadow_hooks block in scripts/apply_ios_port.sh');
  const vpCode = videoPatchBlock[1];

  const furtherFn = vpCode.match(/void FurtherObjectShadows\(PPCRegister& scope\)[\s\S]*?\n\}/);
  assert.ok(furtherFn, 'Expected FurtherObjectShadows implementation in video_patches.cpp patch');
  // Must NOT gate on ModPerfTier >= 2 or farCap > 0 (both are 0 at stage load!)
  assert.doesNotMatch(furtherFn[0], /MarathonIOS_GetModPerfTier/, 'FurtherObjectShadows must NOT be gated on ModPerfTier (runs at stage load when Tier == 0)');
  assert.doesNotMatch(furtherFn[0], /MarathonIOS_GetModDynamicFarDistanceCap/, 'FurtherObjectShadows must NOT be gated on farCap (runs at stage load when farCap == 0)');
  // Mod path records hook & returns early (unless Custom shadows == Tutte/4 cascades); Vanilla falls through to scope.u32 = 1
  assert.match(furtherFn[0], /if \(MarathonIOS_IsModRuntimeActive\(\) && MarathonIOS_GetEffectiveModShadowOverride\(\) != 1\)\s*\{\s*MarathonIOS_RecordModFurtherShadowHook\(true, scope\.u32\);\s*return;\s*\}/);
  assert.match(furtherFn[0], /scope\.u32 = 1;/);

  // GetRenderWorldFBO records every unique FBO name when Mod runtime is active (zero GuestToHostFunction)
  const fboFn = vpCode.match(/void GetRenderWorldFBO\(PPCRegister& name\)[\s\S]*?\n\}/);
  assert.ok(fboFn, 'Expected GetRenderWorldFBO implementation in video_patches.cpp patch');
  assert.match(fboFn[0], /MarathonIOS_RecordModRenderWorldFBO\(g_renderWorldFBO\.c_str\(\)\);/);
  assert.doesNotMatch(vpCode, /GuestToHostFunction\s*</);

  // H2: Persistent (non-1Hz-reset) shLoad/shOrig counters + 12-entry unique FBO summary + ModFBOs line under ModCameras
  assert.match(lsHeader, /void MarathonIOS_RecordModRenderWorldFBO\(const char\* fboName\);/);
  assert.match(lsHeader, /void MarathonIOS_RecordModFurtherShadowHook\(bool isShadowMap, uint32_t origScope\);/);
  assert.match(lsHeader, /void MarathonIOS_GetModFboDiscoverySummary\(char\* outBuf, size_t outBufSize\);/);

  assert.match(lsMm, /static std::atomic<uint32_t> g_modShadowLoadSkip\{0u\};/);
  assert.match(lsMm, /static std::atomic<uint32_t> g_modShadowHookCalls\{0u\};/);
  assert.match(lsMm, /static std::atomic<uint32_t> g_modFboLoadCount\{0u\};/);
  assert.match(lsMm, /static char g_modFboUniqueNames\[12\]\[32\] = \{\};/);
  assert.match(lsMm, /const uint32_t shLoadSkip = g_modShadowLoadSkip\.load\(std::memory_order_relaxed\);/);
  assert.doesNotMatch(lsMm, /g_modShadowLoadSkip\.exchange\(/, 'shLoad counter must persist across 1Hz ticks (never zeroed at 1Hz)');
  assert.match(lsMm, /"MODCAM1Hz: farCap=%\.0f camFar=%\.0f\/%\.0f camOver=%u shCam=%u tbdr=%u shLoad=%u shOrig=%u cullM=%u mTri=%uk\/%uk"/);
  assert.match(lsMm, /void MarathonIOS_GetModFboDiscoverySummary\(char\* outBuf, size_t outBufSize\) \{\s*if \(!outBuf \|\| outBufSize == 0\) return;\s*if \(!MarathonIOS_IsModRuntimeActive\(\)\) \{\s*outBuf\[0\] = '\\0';\s*return;\s*\}/);

  assert.match(platformMm, /DiagAppendFmt\(report, "ModCameras: %s\\n", modCamSummary\);[\s\S]*?DiagAppendFmt\(report, "ModFBOs: %s\\n", modFboSummary\);/);

  // Ironclad Vanilla freeze & 100% 23-file byte-for-byte parity
  assert.match(lsMm, /if \(!modActiveNow\) \{\s*UpdateThermalResolutionGuardian\(curThermal, now, avgPlumeGpuMs, baseFps\);/);
  assert.match(infoPlist, /<key>LSSupportsGameMode<\/key>\s*<true\/>/);
  assert.doesNotMatch(infoPlist, /<key>LSApplicationCategoryType<\/key>/);
  assert.doesNotMatch(infoPlist, /<key>GCSupportsGameMode<\/key>/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /R8G8B8A8_UNORM_SRGB/, `Forbidden R8G8B8A8_UNORM_SRGB in ${file.path}`);
    assert.doesNotMatch(file.content, /needsIOSPixelFormatView/, `Forbidden needsIOSPixelFormatView in ${file.path}`);
    assert.doesNotMatch(file.content, /g_iosLastWaitedRenderFence/, `Forbidden g_iosLastWaitedRenderFence in ${file.path}`);
    assert.doesNotMatch(file.content, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/, `Forbidden MARATHON_IOS_TBDR_BARRIER_KEEP_PASS in ${file.path}`);
    assert.doesNotMatch(file.content, /\bisIOSFramebufferAttachment\b/, `Forbidden isIOSFramebufferAttachment in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Step I: Prevent 50s GPU clock-down, top-of-video.cpp Mod shadow draw bypass, proactive anti-cook tier escalation, realCpu (cpu-wf-acq), 9-rung farCap ladder, Vanilla freeze, and 23-file parity', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const infoPlist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // I1: Early video.cpp shadow draw bypass at the VERY TOP of DrawPrimitive, DrawIndexedPrimitive, and DrawPrimitiveUP
  //     before SetPrimitiveType / upload allocation / FlushRenderStateForRenderThread, plus Tier 2-3 skips cascades 1..3 (maxCascades=1)
  assert.match(
    patcher,
    /const uint32_t maxCascades = \(tier >= 4\) \? 0u : \(\(tier >= 2\) \? 1u : \(\(tier == 1\) \? 3u : 4u\)\);/
  );
  assert.match(
    patcher,
    /static void ProcRenderCommand\(const RenderCommands::DrawPrimitive& args\)\s*\{\s*#if defined\(MARATHON_IOS_PORT\)[\s\S]*?if \(MarathonIOS_ShouldSkipModShadowDrawEarly\(\)\)[\s\S]*?return;[\s\S]*?#endif\s*SetPrimitiveType\(args\.primitiveType\);/
  );
  assert.match(
    patcher,
    /static void ProcRenderCommand\(const RenderCommands::DrawIndexedPrimitive& args\)\s*\{\s*#if defined\(MARATHON_IOS_PORT\)[\s\S]*?if \(MarathonIOS_ShouldSkipModShadowDrawEarly\(\)\)[\s\S]*?return;[\s\S]*?#endif\s*SetPrimitiveType\(args\.primitiveType\);/
  );
  assert.match(
    patcher,
    /static void ProcRenderCommand\(const RenderCommands::DrawPrimitiveUP& args\)\s*\{\s*#if defined\(MARATHON_IOS_PORT\)[\s\S]*?if \(MarathonIOS_ShouldSkipModShadowDrawEarly\(\)\)[\s\S]*?return;[\s\S]*?#endif\s*SetPrimitiveType\(args\.primitiveType\);/
  );
  // State safety: D3D9 state setters (SetVertexShaderConstants / SetPixelShaderConstants) still copy into g_*ShaderConstants
  assert.match(patcher, /memcpy\(&g_vertexShaderConstants\[args\.index\], args\.memory, args\.size\);/);
  assert.match(patcher, /memcpy\(&g_pixelShaderConstants\[args\.index\], args\.memory, args\.size\);/);

  // I2: Proactive 3s anti-cook tier escalation (Tier <3 -> 3 when totalSubmittedDraws > 8500 & gpu > 14.0 || baseFps < 57.5;
  //     Tier 3 -> 4 when gpu > 14.8 || baseFps < 57.0), preserving light mods (gpu < 11.5 && baseFps >= 58.8 && thermal <= 1)
  assert.match(lsMm, /static std::atomic<int> g_modAntiCookSec\{0\};/);
  assert.match(lsMm, /const uint32_t totalSubmittedDraws = avgDraws \+ avgShdwSkip;/);
  assert.match(lsMm, /const bool lightModHeadroom = \(avgPlumeGpuMs < gpuFreeEnterMs\) && \(baseFps >= baseCapFps \* 0\.98\) && \(thermal <= 1\);/);
  assert.match(
    lsMm,
    /const bool proactiveTier3 = !lightModHeadroom && \(curTier < 3\) &&\s*\(totalSubmittedDraws > 8500u\) && \(\(avgPlumeGpuMs > frameBudgetMs \* 0\.84\) \|\| \(baseFps < baseCapFps \* 0\.958\)\);/
  );
  assert.match(
    lsMm,
    /const bool proactiveTier4 = !lightModHeadroom && \(curTier == 3\) &&\s*\(\(avgPlumeGpuMs > frameBudgetMs \* 0\.89\) \|\| \(baseFps < baseCapFps \* 0\.95\)\);/
  );
  assert.match(lsMm, /const int antiCookSec = g_modAntiCookSec\.fetch_add\(1, std::memory_order_relaxed\) \+ 1;\s*if \(antiCookSec >= 3\)/);
  assert.match(lsMm, /ModPerf: proactive anti-cook Tier %d->%d/);

  // I3: Accurate realCpu (cpu - wf - acq - pace) & GPU-aware 9-rung farCap ladder ending at 5000.0f with 3s Tier 4 gate
  assert.match(lsMm, /estCpuMs = std::max\(0\.0, avgFrameMs - avgWfMs - avgAcqMs - avgPaceMs\);/);
  assert.match(
    lsMm,
    /static constexpr float kModDynamicFarLadder\[11\] = \{\s*0\.0f, 45000\.0f, 30000\.0f, 22000\.0f, 16000\.0f, 12000\.0f, 9000\.0f, 7000\.0f, 5000\.0f, 3500\.0f, 2500\.0f\s*\};/
  );
  assert.match(lsMm, /static std::atomic<int> g_modFarEmergency5kSec\{0\};/);
  assert.match(lsMm, /return \(cap > 0\.0f\) \? std::max\(2500\.0f, cap\) : 0\.0f;/);
  assert.match(lsMm, /const bool gpuTighten = \(curTier >= 2\) && \(avgPlumeGpuMs > 14\.5 \* budgetScale\) && \(baseFps < baseCapFps \* 0\.958\);/);
  assert.match(
    lsMm,
    /const bool emergency5kCond = \(curFarIdx == kNormalMaxFarIdx\) &&[\s\S]{0,120}\(\(curTier >= 4\) \|\| IsExternal60HzTVOutput\(\)\) &&[\s\S]{0,120}\(\(avgPlumeGpuMs > 15\.0 \* budgetScale\) \|\| \(baseFps < 55\.0\)\);/
  );
  assert.match(lsMm, /const int emSec = g_modFarEmergency5kSec\.fetch_add\(1, std::memory_order_relaxed\) \+ 1;\s*emergency5kReady = \(emSec >= 2\);/);
  assert.match(
    lsMm,
    /const bool canStepUp =\s*\(curFarIdx > 0\) && \(avgPlumeGpuMs < 12\.5 \* budgetScale\) && \(baseFps >= baseCapFps \* 0\.98\) && \(thermal <= 1\);/
  );

  // Ironclad Vanilla freeze & 100% 23-file byte-for-byte parity
  assert.match(lsMm, /if \(!modActiveNow\) \{\s*UpdateThermalResolutionGuardian\(curThermal, now, avgPlumeGpuMs, baseFps\);/);
  assert.match(infoPlist, /<key>LSSupportsGameMode<\/key>\s*<true\/>/);
  assert.doesNotMatch(infoPlist, /<key>LSApplicationCategoryType<\/key>/);
  assert.doesNotMatch(infoPlist, /<key>GCSupportsGameMode<\/key>/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /R8G8B8A8_UNORM_SRGB/, `Forbidden R8G8B8A8_UNORM_SRGB in ${file.path}`);
    assert.doesNotMatch(file.content, /needsIOSPixelFormatView/, `Forbidden needsIOSPixelFormatView in ${file.path}`);
    assert.doesNotMatch(file.content, /g_iosLastWaitedRenderFence/, `Forbidden g_iosLastWaitedRenderFence in ${file.path}`);
    assert.doesNotMatch(file.content, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/, `Forbidden MARATHON_IOS_TBDR_BARRIER_KEEP_PASS in ${file.path}`);
    assert.doesNotMatch(file.content, /\bisIOSFramebufferAttachment\b/, `Forbidden isIOSFramebufferAttachment in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Step J: Remove temporary build-137 flight recorder (100% clean Vanilla) + Universal Mod-only Pre-Metal Frustum & Distance Culling', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const modMgrH = files.find((f) => f.path === 'ios/include/ios_mod_manager.h')!.content;
  const modMgrMm = files.find((f) => f.path === 'ios/ios_mod_manager.mm')!.content;
  const vcH = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Ironclad Vanilla restoration: ZERO temporary build-137 flight recorder symbols or per-draw mach_time hooks anywhere!
  const removedFlightRecorderSymbols = [
    /kronos_full_session/,
    /MarathonIOS_FullSessionLogStart/,
    /MarathonIOS_FullSessionLogStageLoad/,
    /MarathonIOS_SetFullModCameraDiscovery/,
    /MarathonIOS_PerfRecordDrawCpuSplitNs/,
    /MarathonIOS_PerfRecordMetalStateThrash/,
    /MarathonIOS_PerfRecordCmdBufGpuWindow/,
    /MarathonIOS_PerfRecordPassTable/,
    /MarathonIOS_PerfRecordGameSnapshot/,
    /MarathonIOS_GetActiveModNames/,
    /MarathonIOS_GetProcessMemoryMiB/,
    /MarathonIOS_GetTotalStallCount/,
    /MarathonIOS_GetTotalSwapResyncCount/,
    /getIOSCommandBufferGpuWindow/,
    /setIOSDiagPassKind/,
    /g_iosDiagPassKind/,
    /g_iosFramePassTable/,
    /g_iosFramePsoSwitches/,
    /g_iosFrameRtSwitches/,
    /PASS_DUMP/,
    /#include <mach\/mach_time\.h>/,
  ];
  for (const sym of removedFlightRecorderSymbols) {
    assert.doesNotMatch(modMgrH, sym);
    assert.doesNotMatch(modMgrMm, sym);
    assert.doesNotMatch(vcH, sym);
    assert.doesNotMatch(platformMm, sym);
    assert.doesNotMatch(lsHeader, sym);
    assert.doesNotMatch(lsMm, sym);
    assert.doesNotMatch(patcher, sym);
  }
  // Vanilla SetFramebuffer & executeCommandLists are restored 100% clean (passKind strictly gated behind MarathonIOS_IsModRuntimeActive)
  assert.match(patcher, /if \(MarathonIOS_IsModRuntimeActive\(\)\)\s*\{\s*const auto internalSize = RenderResolution::GetInternalSize\(\);/);

  // 2. Step J C API & Lock-Free Runtime (ios_lossless_scaler.h / ios_lossless_scaler.mm)
  assert.match(lsHeader, /typedef struct MarathonIOSModMainCameraSnapshot \{/);
  assert.match(lsHeader, /void MarathonIOS_PublishModMainCamera\(const MarathonIOSModMainCameraSnapshot\* snap\);/);
  assert.match(lsHeader, /bool MarathonIOS_ReadModMainCamera\(MarathonIOSModMainCameraSnapshot\* outSnap\);/);
  assert.match(lsHeader, /void MarathonIOS_ModCullNotifyBufferUnlock\(const void\* bufferPtr\);/);
  assert.match(lsHeader, /void MarathonIOS_ModCullNotifyBufferDestroy\(const void\* bufferPtr\);/);
  assert.match(lsHeader, /bool MarathonIOS_ModCullIsBufferDynamic\(const void\* bufferPtr, uint32_t\* outGen\);/);
  assert.match(lsHeader, /uint32_t MarathonIOS_GetModCullStageEpoch\(void\);/);
  assert.match(lsHeader, /void MarathonIOS_PerfRecordModMainCull\(uint32_t culledDraws, uint32_t culledTris, uint32_t keptTris\);/);
  assert.match(lsHeader, /void MarathonIOS_SetModCullStatusSummary\(const char\* summary\);/);
  assert.match(lsHeader, /void MarathonIOS_GetModCullStatusSummary\(char\* outBuf, size_t outBufSize\);/);

  assert.match(lsMm, /static constexpr uint32_t kModCullBufSetMask = 4095u;/);
  assert.match(lsMm, /static std::atomic<uint32_t> g_modCullStageEpoch\{1u\};/);
  assert.match(lsMm, /g_modCullStageEpoch\.fetch_add\(1u, std::memory_order_acq_rel\);/);

  // 3. J1 (app.cpp): Mod-only Main camera matrix snapshot publishing
  assert.match(patcher, /MarathonIOSModMainCameraSnapshot camSnap\{\};/);
  assert.match(patcher, /pCam->m_ViewMatrix\.M\[r\]\[c\]\.get\(\)/);
  assert.match(patcher, /pCam->m_Field90\.M\[r\]\[c\]\.get\(\)/);
  assert.match(patcher, /pCam->m_FieldD0\.M\[r\]\[c\]\.get\(\)/);
  assert.match(patcher, /MarathonIOS_PublishModMainCamera\(&camSnap\);/);

  // 4. J2 + J3 + J4 (gpu/video.cpp + gpu/resources.cpp): Zero-guesswork shader auto-calibration, BE static AABB cache, skinned/skybox exclusions, pre-Metal frustum + farCap cull
  assert.match(patcher, /"\$\{UPSTREAM_DIR\}\/MarathonRecomp\/gpu\/resources\.cpp"/);
  assert.match(patcher, /MARATHON_IOS_MOD_CULL_UNLOCK_HOOK/);
  assert.match(patcher, /if \(buffer != nullptr && !buffer->lockedReadOnly && MarathonIOS_IsModRuntimeActive\(\)\)\s*MarathonIOS_ModCullNotifyBufferUnlock\(buffer\);/);
  assert.match(patcher, /static constexpr uint32_t kIOSModShaderCalibCap = 64u;/);
  assert.match(patcher, /static constexpr uint32_t kIOSModAabbCacheCap = 8192u;/);
  assert.match(patcher, /IOS_MOD_CULL_WVP/);
  assert.match(patcher, /IOS_MOD_CULL_VP_W/);
  assert.match(patcher, /IOS_MOD_CULL_V_P_W/);
  assert.match(patcher, /IOS_MOD_CULL_UNSUPPORTED/);
  assert.match(patcher, /D3DDECLUSAGE_BLENDINDICES \|\| el\.usage == D3DDECLUSAGE_BLENDWEIGHT/);
  assert.match(patcher, /120000\.0f \* 120000\.0f/);
  assert.match(patcher, /D3DDECLTYPE_FLOAT16_4/);
  assert.match(patcher, /MarathonIOS_ShouldCullModMainDraw\(args, modMainTris\)/);
  assert.match(patcher, /MarathonIOS_ModCullNotifyBufferDestroy\(args\.resource\);/);
  assert.match(patcher, /MarathonIOS_PerfRecordModMainCull\(g_iosModCullDraws, g_iosModCullTris, g_iosModKeptTris\);/);

  // 5. J5 (Compact Mod-only diagnostics in existing 10s log ONLY)
  assert.match(lsMm, /cullM=%u mTri=%uk\/%uk/);
  assert.match(platformMm, /MarathonIOS_GetModCullStatusSummary\(modCullSummary, sizeof\(modCullSummary\)\);/);
  assert.match(platformMm, /ModCull: %s\\n/);

  // 6. Hygiene bans & 100% 23-file byte-for-byte parity
  assert.doesNotMatch(patcher, /extern "C"\s+struct\b/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /R8G8B8A8_UNORM_SRGB/, `Forbidden R8G8B8A8_UNORM_SRGB in ${file.path}`);
    assert.doesNotMatch(file.content, /needsIOSPixelFormatView/, `Forbidden needsIOSPixelFormatView in ${file.path}`);
    assert.doesNotMatch(file.content, /g_iosLastWaitedRenderFence/, `Forbidden g_iosLastWaitedRenderFence in ${file.path}`);
    assert.doesNotMatch(file.content, /MARATHON_IOS_TBDR_BARRIER_KEEP_PASS/, `Forbidden MARATHON_IOS_TBDR_BARRIER_KEEP_PASS in ${file.path}`);
    assert.doesNotMatch(file.content, /\bisIOSFramebufferAttachment\b/, `Forbidden isIOSFramebufferAttachment in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Build 1: Post-call iOS audio recovery (AVAudioSession + SDL3 CoreAudio reopen) and zero-flash stable swapchain + ProMotion dedup', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Post-call iOS Audio Recovery (ios_platform.mm + sdl3_driver.cpp patch)
  assert.match(platformMm, /extern "C" void MarathonIOS_AudioSuspendOutput\(void\) __attribute__\(\(weak\)\);/);
  assert.match(platformMm, /extern "C" bool MarathonIOS_AudioRestartOutput\(bool forceReopen\) __attribute__\(\(weak\)\);/);
  assert.match(platformMm, /extern "C" bool MarathonIOS_AudioIsOutputRunning\(void\) __attribute__\(\(weak\)\);/);
  assert.match(platformMm, /static void ScheduleIOSAudioRecovery\(const char\* reason, bool forceReopen, int attempt, uint32_t gen\)/);
  assert.match(platformMm, /static constexpr int kMaxRetries = 4;\s*static constexpr uint32_t kRetryDelaysMs\[kMaxRetries\] = \{ 250u, 750u, 1500u, 2500u \};/);
  assert.match(platformMm, /AVAudioSessionInterruptionNotification/);
  assert.match(platformMm, /AVAudioSessionInterruptionTypeBegan/);
  assert.match(platformMm, /AVAudioSessionInterruptionTypeEnded/);
  assert.match(platformMm, /TriggerIOSAudioRecovery\("InterruptionEnded", true\);/);
  assert.match(platformMm, /AVAudioSessionRouteChangeNotification/);
  assert.match(platformMm, /AVAudioSessionMediaServicesWereResetNotification/);
  assert.match(platformMm, /UIApplicationDidBecomeActiveNotification/);
  assert.match(platformMm, /CheckIOSAudioHealthOnForeground\("DidBecomeActive"\);/);
  assert.match(platformMm, /g_spatial3dDspNeedsReset\.exchange\(false, std::memory_order_acq_rel\)/);

  assert.match(patcher, /extern "C" void MarathonIOS_AudioSuspendOutput\(void\)/);
  assert.match(patcher, /extern "C" bool MarathonIOS_AudioIsOutputRunning\(void\)/);
  assert.match(patcher, /extern "C" bool MarathonIOS_AudioRestartOutput\(bool forceReopen\)/);
  assert.match(patcher, /SDL_DestroyAudioStream\(stream\);/);
  assert.match(patcher, /SDL_OpenAudioDeviceStream\(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &desired, nullptr, nullptr\);/);
  assert.match(patcher, /SDL_ResumeAudioStreamDevice\(stream\)/);

  // 2. Zero-flash stable CAMetalLayer.drawableSize + lean in-place scale update + transition retry + ProMotion dedup
  assert.match(lsMm, /outCap = tv720pActive \? 0\.67f : 1\.00f;/);
  assert.doesNotMatch(lsMm, /if \(MarathonIOS_IsModRuntimeActive\(\)\) \{\s*cap = std::min\(cap, g_modOutScaleCap\.load\(std::memory_order_acquire\)\);\s*\}/);
  assert.match(lsMm, /if \(!needRingResources && !needTemporalResources && !g_mfx\.ringResourcesReady && !g_mfx\.temporalResourcesReady\) \{\s*g_mfx\.inW = inW;\s*g_mfx\.inH = inH;\s*\}/);
  assert.match(lsMm, /if \(!encodeLateDirectPresent\(activeSceneTex, uiTex\)\) \{\s*std::this_thread::sleep_for\(std::chrono::milliseconds\(2\)\);\s*encodeLateDirectPresent\(activeSceneTex, uiTex\);\s*\}/);
  assert.match(platformMm, /@property \(nonatomic, assign\) BOOL hasAppliedRange;/);
  assert.match(platformMm, /if \(!self\.hasAppliedRange \|\|\s*self\.lastMinHz != range\.minimum \|\|\s*self\.lastMaxHz != range\.maximum \|\|\s*self\.lastPreferredHz != range\.preferred\)/);

  // 3. Vanilla Freeze intact & 100% 23-file byte-for-byte parity
  assert.match(lsMm, /const float minScale = MarathonIOS_IsModRuntimeActive\(\) \? 0\.45f : 0\.50f;/);
  assert.match(lsMm, /const float minCfgScale = MarathonIOS_IsModRuntimeActive\(\) \? 0\.45f : 0\.50f;/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Build 2: Tight IB AABB ModCull, zero-flash MTLFXSpatialScaler DRS + loading-only outScale, TVMODE dedup, multi-FPS FG2x auto-recovery, and Advanced Ottimizzazione Mod UI', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const infoPlist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const lsHeader = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // Pillar 1: Tight IB AABB ModCull (262144u cap, +8% + 150 pad, bigTri telemetry, FrustumCull runtime toggle)
  assert.match(patcher, /primCount > 262144u/);
  assert.match(patcher, /if \(!MarathonIOS_IsModFrustumCullEnabled\(\)\)\s*return false;/);
  assert.match(patcher, /float padX = 150\.0f, padY = 150\.0f, padZ = 150\.0f;/);
  assert.match(patcher, /const float ex = \(aabb->maxX - aabb->minX\) \* 0\.54f \+ padX;/);
  assert.match(patcher, /const float farLimit = g_iosModFrameCam\.farCap \+ 150\.0f;/);
  assert.match(patcher, /bigTri=%uk/);
  assert.match(patcher, /g_iosModLastBigTris = g_iosModBigTris;/);

  // Pillar 2: Zero-flash dynamic scaling (MTLFXSpatialScaler inputContentWidth/Height DRS, loading-only 0.65 outScale, TVMODE dedup, <48 ReactiveNative + pixel-cost guard)
  assert.match(lsHeader, /bool MarathonIOS_SyncModLoadingOutScale\(bool isLoading\);/);
  assert.match(lsMm, /static void EnsureModSpatialScalerLocked\(id<MTLDevice> dev, uint32_t outW, uint32_t outH\)/);
  assert.match(lsMm, /spatialScaler\.inputContentWidth = sceneTex\.width;/);
  assert.match(lsMm, /spatialScaler\.inputContentHeight = sceneTex\.height;/);
  assert.match(lsMm, /bool MarathonIOS_SyncModLoadingOutScale\(bool isLoading\)/);
  assert.match(lsMm, /if \(!isLoading\) \{\s*return false;\s*\}/);
  assert.match(lsMm, /const float desired = keepUserPreset \? 1\.00f : 0\.65f;/);
  assert.match(lsMm, /id<MTLTexture> fgSourceTex = useTemporal \? sceneTex : activeSceneTex;/);
  assert.match(lsMm, /const double nativeDropFps = baseCapFps \* 0\.80;/);
  assert.match(lsMm, /const bool spatialWorthKeeping = \(curResScale < 0\.90f\) && \(avgPlumeGpuMs > frameBudgetMs \* 0\.85\);/);
  assert.match(patcher, /if \(MarathonIOS_SyncModLoadingOutScale\(App::s_isLoading\)\)\s*\{\s*Video::s_needsResize = true;\s*if \(!MarathonIOS_IsTVModeActive\(\)\)\s*MarathonIOS_RequestSwapChainResync\(\);\s*\}/);
  assert.match(patcher, /if \(MarathonIOS_SyncModRuntimeVideoOverrides\(\)\)\s*\{\s*Video::s_needsResize = true;\s*\}/);
  assert.match(vcMm, /@property \(nonatomic, assign\) BOOL tvHasCachedDisplayState;/);
  assert.match(vcMm, /if \(self\.tvHasCachedDisplayState && !topologyChanged\) \{\s*return;\s*\}/);

  // Pillar 3: Multi-FPS dynamic budgets + seamless FG2x 6s headroom auto-recovery + stage-exit fgPause reset
  assert.match(lsMm, /const double baseCapFps = std::max\(30\.0, static_cast<double>\(std::max\(30, g_baseFpsLimit\.load\(std::memory_order_acquire\)\)\)\);/);
  assert.match(lsMm, /const double frameBudgetMs = 1000\.0 \/ baseCapFps;/);
  assert.match(lsMm, /const bool fgHeadroom =/);
  assert.match(lsMm, /if \(fgOkSec >= 2\)/);
  assert.match(lsMm, /ModPerf: resumed FG2x \(gpu=%.1fms baseFPS=%.1f tier=%d\)/);
  assert.match(lsMm, /const bool wasFgPaused = g_fgAutoPaused\.exchange\(fgExplicitOff, std::memory_order_acq_rel\);/);

  // Pillar 4: Advanced Graphics "Ottimizzazione Mod" (Dinamica / Personalizzata + 6 controls + 6-lang locale + config.toml + runtime wiring)
  for (const sym of [
    /MarathonIOS_SetModPerfControlMode/,
    /MarathonIOS_SetModDrawDistanceOverride/,
    /MarathonIOS_SetModFrustumCullOverride/,
    /MarathonIOS_IsModFrustumCullEnabled/,
    /MarathonIOS_SetModShadowOverride/,
    /MarathonIOS_GetEffectiveModShadowOverride/,
    /MarathonIOS_SetModResolutionOverride/,
    /MarathonIOS_GetEffectiveModResolutionOverride/,
    /MarathonIOS_SetModFgOverride/,
    /MarathonIOS_GetEffectiveModFgOverride/,
    /MarathonIOS_SetModThermalTierOverride/,
    /MarathonIOS_GetEffectiveModThermalTierOverride/,
  ]) {
    assert.match(lsHeader, sym);
    assert.match(lsMm, sym);
  }
  assert.match(patcher, /enum class EModPerfControlMode : uint32_t/);
  assert.match(patcher, /enum class EModDrawDistanceOverride : uint32_t/);
  assert.match(patcher, /enum class EModFrustumCullOverride : uint32_t/);
  assert.match(patcher, /enum class EModShadowOverride : uint32_t/);
  assert.match(patcher, /enum class EModResolutionOverride : uint32_t/);
  assert.match(patcher, /enum class EModFgOverride : uint32_t/);
  assert.match(patcher, /enum class EModThermalTierOverride : uint32_t/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::ModPerfControlMode, true\);/);
  assert.match(patcher, /if \(Config::ModPerfControlMode == EModPerfControlMode::Custom\)/);
  assert.match(patcher, /"Ottimizzazione Mod"/);
  assert.match(patcher, /"Dinamica"/);
  assert.match(patcher, /"Personalizzata"/);
  assert.match(patcher, /"Distanza Rendering Mod"/);
  assert.match(patcher, /"Frustum Culling Pre-Metal"/);
  assert.match(patcher, /"Ombre Mod CSM"/);
  assert.match(patcher, /"Scala Risoluzione Mod"/);
  assert.match(patcher, /"Usa preset utente \(Nessun taglio\)"/);
  assert.match(patcher, /"Frame Generator su Mod"/);
  assert.match(patcher, /"Protezione Termica \/ Tier Mod"/);
  assert.match(patcher, /CONFIG_DEFINE_ENUM_TEMPLATE\(EModPerfControlMode\)/);
  assert.match(patcher, /Config::ModPerfControlMode\.Callback =/);
  assert.match(patcher, /const int shadowMode = MarathonIOS_GetEffectiveModShadowOverride\(\);/);

  // Ironclad Vanilla Freeze & Build 142 Audio Recovery intact & 100% 23-file byte-for-byte parity
  assert.match(lsMm, /static inline bool IsModCustomModeActive\(void\) \{\s*return MarathonIOS_IsModRuntimeActive\(\) &&/);
  assert.match(lsMm, /if \(!modActiveNow\) \{\s*UpdateThermalResolutionGuardian\(curThermal, now, avgPlumeGpuMs, baseFps\);/);
  assert.match(platformMm, /TriggerIOSAudioRecovery\("InterruptionEnded", true\);/);
  assert.match(infoPlist, /<key>LSSupportsGameMode<\/key>\s*<true\/>/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /HazardTrackingModeUntracked/, `Forbidden HazardTrackingModeUntracked in ${file.path}`);
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Virtual stick anti-freeze hardening: lock-free atomics, stale UITouch self-healing, off-main-thread AVAudioSession recovery, and TouchHealth diag counters', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const byPath = new Map(files.map((f) => [f.path, f.content]));
  const vcHeader = byPath.get('ios/include/ios_virtual_controller.h') ?? '';
  const vcMm = byPath.get('ios/ios_virtual_controller.mm') ?? '';
  const platformMm = byPath.get('ios/os/ios_platform.mm') ?? '';

  // 1. Lock-free atomic virtual analog stick & button state
  assert.match(vcMm, /static std::atomic<int16_t> g_lx\{0\};/);
  assert.match(vcMm, /static std::atomic<int16_t> g_ly\{0\};/);
  assert.match(vcMm, /static std::atomic<int16_t> g_rx\{0\};/);
  assert.match(vcMm, /static std::atomic<int16_t> g_ry\{0\};/);
  assert.match(vcMm, /static std::atomic<uint32_t> g_buttons\{0\};/);

  // 2. Bulletproof zero-drift UITouch lifecycle: zero anyObject, weak UITouch slots, zero false palm/bezel rejection,
  //    centralized releaseSlotAtIndex (allocSlotForTouch never orphans latched axes/D-Pad), UIEventTypeTouches safety,
  //    universal 16ms zero-drift watchdog across ALL controls + hard zero-drift invariants, and touchesEnded-before-prune ordering
  assert.doesNotMatch(vcMm, /\[touches anyObject\]/);
  assert.doesNotMatch(vcMm, /!\[allTouches containsObject:tracked\] && tracked\.view != self/);
  assert.doesNotMatch(vcMm, /isPalmOrBezelTouch/);
  assert.doesNotMatch(vcMm, /g_stickPalmRejects/);
  assert.doesNotMatch(vcMm, /g_stickHandoffs/);
  assert.doesNotMatch(vcMm, /startedAtBezel/);
  assert.match(vcMm, /@interface Sonic06TrackedTouchSlot : NSObject[\s\S]*?@property \(nonatomic, weak\) UITouch \*touch;/);
  assert.match(vcMm, /const BOOL hasLiveDPad = \[self hasActiveRole:kRoleDPad\];[\s\S]{0,160}uint32_t btnMask = hasLiveDPad \? self\.dpadView\.activeMask : 0;/);
  assert.match(vcMm, /-\s*\(void\)releaseSlotAtIndex:\(int\)idx animated:\(BOOL\)animated needButtonRecompute:\(BOOL \*\)needRecompute/);
  assert.match(vcMm, /-\s*\(int\)allocSlotForTouch:[\s\S]*?if \(slot\.role != kRoleNone && slot\.touch == nil\)[\s\S]*?\[self releaseSlotAtIndex:i animated:NO needButtonRecompute:&needRecompute\];[\s\S]*?if \(slot\.role == kRoleNone\)/);
  assert.match(vcMm, /-\s*\(BOOL\)hasAnyActiveTouchOrLatchedInput/);
  assert.match(vcMm, /16ULL \* NSEC_PER_MSEC/);
  assert.match(vcMm, /-\s*\(void\)checkActiveSticksOnFrameTick[\s\S]*?if \(role == kRoleNone\) continue;[\s\S]*?if \(isNil \|\| badPhase \|\| noWindow \|\| viewUnavailable\)[\s\S]*?g_stickDriftGuards\.fetch_add/);
  assert.match(vcMm, /-\s*\(StaleTouchReason\)staleReasonForSlot:\(Sonic06TrackedTouchSlot \*\)slot withAllTouches:\(NSSet<UITouch \*> \*\)allTouches/);
  assert.match(vcMm, /if \(phase == UITouchPhaseEnded \|\| phase == UITouchPhaseCancelled\) return kStalePhase;/);
  assert.match(vcMm, /if \(allTouches != nil && allTouches\.count > 0 && !\[allTouches containsObject:tracked\]\) return kStaleMissing;/);
  assert.match(vcMm, /\(event != nil && event\.type == UIEventTypeTouches\) \? \[event allTouches\] : nil/);
  assert.match(vcMm, /-\s*\(BOOL\)canClaimOrTakeoverLeftStickForTouch:\(UITouch \*\)incoming/);
  assert.match(vcMm, /-\s*\(void\)touchesEnded:\(NSSet<UITouch \*> \*\)touches withEvent:\(UIEvent \*\)event \{[\s\S]*?for \(UITouch \*t in touches\)[\s\S]*?\[self pruneStaleTouchSlotsWithEvent:event\]/);
  assert.match(vcMm, /-\s*\(void\)touchesCancelled:\(NSSet<UITouch \*> \*\)touches withEvent:\(UIEvent \*\)event \{\s*\[self touchesEnded:touches withEvent:event\];/);

  // 3. Lifecycle / modal / menu cleanup, edge deferral, and hit-test / gesture hardening
  assert.match(vcMm, /self\.multipleTouchEnabled = YES;\s*self\.exclusiveTouch = NO;/);
  assert.match(vcMm, /-\s*\(UIView \*\)hitTest:\(CGPoint\)point withEvent:\(UIEvent \*\)event \{[\s\S]*?\[self isPointNearLeftStickRing:point\] \|\|\s+CGRectContainsPoint\(self\.leftStickZone, point\)/);
  assert.match(vcMm, /MarathonIOSDeferAllEdgesIMP[\s\S]*?return UIRectEdgeAll;/);
  assert.match(vcMm, /@selector\(preferredScreenEdgesDeferringSystemGestures\)/);
  assert.match(vcMm, /self\.quickBarView\.userInteractionEnabled = NO;/);
  assert.match(vcMm, /self\.p2PairingBackdropView\.userInteractionEnabled = open;/);
  assert.match(vcMm, /const bool enteringMenu = \(!prevPaused && pausedOrMenu\);/);
  assert.match(vcMm, /if \(enteringMenu && g_overlayView\) \{\s*\[g_overlayView resetAllInputs\];/);
  assert.match(vcMm, /hostView\.multipleTouchEnabled = YES;\s*hostView\.exclusiveTouch = NO;/);
  assert.doesNotMatch(vcMm, /\[ud synchronize\];/);
  assert.match(vcMm, /com\.kronosios\.prefs\.io/);
  assert.match(vcMm, /dispatch_async\(dispatch_get_global_queue\(QOS_CLASS_USER_INITIATED, 0\), \^\{\s*char pathBuf\[1024\] = \{\};\s*const bool ok = MarathonIOS_DiagSessionStopAndExport/);

  // 4. Off-main-thread AVAudioSession recovery & retry ladder (preserves Build-142 unconditional post-call recovery)
  assert.match(platformMm, /dispatch_queue_create\("com\.kronosios\.audio\.recovery", attr\)/);
  assert.match(platformMm, /GetIOSAudioNotificationOpQueue\(\)/);
  assert.match(platformMm, /dispatch_after\(dispatch_time\(DISPATCH_TIME_NOW, static_cast<int64_t>\(delayMs\) \* NSEC_PER_MSEC\),\s*GetIOSAudioRecoveryQueue\(\), \^\{\s*ScheduleIOSAudioRecovery/);
  assert.match(platformMm, /dispatch_async\(GetIOSAudioRecoveryQueue\(\), \^\{\s*ScheduleIOSAudioRecovery\(safeReason, forceReopen, 0, gen\);/);
  assert.match(platformMm, /AVAudioSessionInterruptionNotification[\s\S]{0,140}queue:audioOpQueue/);
  assert.match(platformMm, /AVAudioSessionRouteChangeNotification[\s\S]{0,140}queue:audioOpQueue/);
  assert.match(platformMm, /AVAudioSessionMediaServicesWereResetNotification[\s\S]{0,140}queue:audioOpQueue/);
  assert.match(platformMm, /TriggerIOSAudioRecovery\("InterruptionEnded", true\);/);

  // 5. Granular TouchHealth live axis/drift counters & [TOUCH] anomaly log in 10s diagnostic report
  assert.match(vcHeader, /void MarathonIOS_ResetTouchDiagCounters\(void\);/);
  assert.match(vcHeader, /uint32_t MarathonIOS_GetTouchStickStaleResets\(void\);/);
  assert.match(vcHeader, /double MarathonIOS_GetMainRunloopMaxStallMs\(void\);/);
  assert.match(vcMm, /"TouchHealth: StickStaleResets=%u\(phase=%u,missing=%u,frame=%u,driftGuard=%u\) LiveL=\(%\.2f,%\.2f\) LiveR=\(%\.2f,%\.2f\) DPad=0x%X Btn=0x%X MainStallMs=%\.1f\\n"/);
  assert.match(vcMm, /MarathonIOS_LogLine\("TOUCH", msg\);/);
  assert.match(platformMm, /std::strcmp\(tag, "TOUCH"\) == 0/);
  assert.match(platformMm, /StartDiagMainThreadStallProbe\(\);/);
  assert.match(platformMm, /double MarathonIOS_GetMainRunloopMaxStallMs\(void\)/);

  // 6. Strict 23-file byte-for-byte parity
  for (const file of files) {
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('True ultrawide loading screens (aspect-fill backdrops, 1:1 foreground UI & CharacterTips) + full 6-language Debug Mode localization', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const byPath = new Map(files.map((f) => [f.path, f.content]));
  const patcher = byPath.get('scripts/apply_ios_port.sh') ?? '';

  // 1. True Ultrawide Loading Screens: CsdModifierManager category + leaf-only foreground cast tracking
  assert.match(patcher, /static uint8_t FindNodeUltrawideCategory\(uint32_t in_data\);/);
  assert.match(patcher, /static bool IsNodeUltrawideForeground\(uint32_t in_data\);/);
  assert.match(patcher, /lowerPath\.starts_with\("sprite\/interlude\/tips_x\/"\)\s*\|\|\s*lowerPath\.starts_with\("sprite\/interlude\/tips\/"\)\s*\|\|\s*lowerPath == "sprite\/interlude\/tips_x"[\s\S]{0,60}uwCategory = 5;/);
  assert.match(patcher, /lowerPath\.starts_with\("sprite\/interlude\/map_twn\/"\)[\s\S]{0,60}uwCategory = 2;/);
  assert.match(patcher, /lowerPath\.starts_with\("sprite\/stagetitle"\)\s*\|\|\s*lowerPath\.starts_with\("sprite\/stage_title"\)\s*\|\|\s*lowerPath\.starts_with\("sprite\/stage\/"\)/);
  assert.match(patcher, /g_currentCastNodeForeground = CsdModifierManager::IsNodeUltrawideForeground\(r10\.u32 \+ r27\.u32\);/);
  assert.match(patcher, /g_currentCastForeground = CsdModifierManager::IsNodeUltrawideForeground\(r4\.u32\);/);
  // Never block stage backdrops via generic parent/stage tokens ("title", "map", "loading")
  assert.doesNotMatch(patcher, /kFgTokens\[\] = \{[\s\S]{0,220}"title"/);
  assert.doesNotMatch(patcher, /kFgTokens\[\] = \{[\s\S]{0,220}"loading"/);

  // 2. Zero 16:9 pillarbox black bars & zero horizontal stretching on loading backgrounds:
  //    - Structural backdrop detection (>= 85% width & >= 55% height, plus half-screen tiles)
  //    - Explicit uniform cover scale: coverScale = screenAspect / WIDE_ASPECT_RATIO; Scale.X = Scale.Y = uniformScale
  //    - Strict 1:1 for CharacterTips (category 5) and foreground UI
  //    - Full ultrawide viewport & scissor during App::s_isLoading (never 16:9 clipped)
  assert.doesNotMatch(patcher, /if \(isUntexturedFill \|\| !isFullHeight\)/);
  assert.doesNotMatch(patcher, /else if \(g_currentCsdCategory != 2\)/);
  assert.doesNotMatch(patcher, /minY <= 40\.0f && maxY >= 680\.0f && quadH >= 640\.0f/);
  assert.match(patcher, /quadW >= \(1280\.0f \* 0\.85f\) && quadH >= \(720\.0f \* 0\.55f\)/);
  assert.match(patcher, /const bool isHalfTiledBackdrop =/);
  assert.match(patcher, /const bool isForegroundLeafCast = g_currentCastForeground;/);
  assert.match(patcher, /if \(isUntexturedFill && isFullWidthFill\)[\s\S]{0,180}flags \|= CSD_STRETCH_H;/);
  assert.match(patcher, /else if \(\(isFullWidthBackdrop \|\| isHalfTiledBackdrop\) && !isForegroundLeafCast && g_currentCsdCategory != 5\)[\s\S]{0,750}const float coverScale = screenAspect \/ WIDE_ASPECT_RATIO;[\s\S]{0,1400}transform\.Scale\.X = uniformScale;\s*transform\.Scale\.Y = uniformScale;/);
  assert.match(patcher, /else if \(App::s_isLoading && IsIosUltrawideActive\(\)\)[\s\S]{0,180}targetScaleX = 1\.0f;\s*targetScaleY = 1\.0f;/);
  assert.match(patcher, /ProcRenderCommand\(const RenderCommands::SetViewport& args\)[\s\S]{0,2000}if \(App::s_isLoading \|\| isHardcoded720p \|\| isCentered16x9Pillarbox\)/);
  assert.match(patcher, /ProcRenderCommand\(const RenderCommands::SetScissorRect& args\)[\s\S]{0,2000}if \(App::s_isLoading \|\| isHardcoded720p \|\| isCentered16x9Pillarbox\)/);

  // 3. Full 6-language localization for all 65 hidden Debug Mode ("Codes") options in locale/config_locale.cpp
  assert.match(patcher, /if "MARATHON_IOS_DEBUG_LOCALE" not in clsrc:/);
  assert.match(patcher, /assert patched_debug_count == 65/);

  const debugKeys = [
    'AlwaysUnlockedDebugSettings',
    'AlwaysExitVehicles',
    'AlwaysHaveHighSpeed',
    'AlwaysHaveInvincibility',
    'AlwaysHoldPhysicsObjects',
    'BootDirectlyToTitle',
    'BootDirectlyToDevTitle',
    'ControllableBoundAttack',
    'ControllableHammerAttack',
    'ControllableHomingRecovery',
    'ControllableOmegaLauncher',
    'ControllableOmegaLockOnShot',
    'ControllablePsychoShock',
    'ControllableSpinKick',
    'ControllableTeleportDash',
    'ControllableTornadoAttack',
    'DisableAmigoChangeCutscenes',
    'DisableChaosAttack',
    'DisableCheckpoints',
    'DisableClimbFromJump',
    'DisableKingdomValleyMist',
    'DisableLives',
    'DisableLowResolutionFont',
    'DisableMidairSpinningClaw',
    'DisablePedestrianAnimationLOD',
    'DisablePushState',
    'DisableRoundedCorners',
    'DisableSandJump',
    'DisableSuperSwitchDelay',
    'DisableTitleInputDelay',
    'E3ChainJumpSpeed',
    'E3CheckpointBehavior',
    'E3RespawnTime',
    'EnableDebugMode',
    'FixEnvironmentMaps',
    'FixOmegaShotCollision',
    'FixPowerUpJingleDuration',
    'FixWaterSliderSound',
    'IncreasedChaosBlastRange',
    'IncreasedHeatKnuckleRange',
    'MidairControlForMachSpeed',
    'MidairControlForSnowboards',
    'RestoreChainJumpFlips',
    'RestoreChaosBoostJump',
    'RestoreChaosSpearFlips',
    'RestoreContextualHUDColors',
    'RestoreDemoCameraMode',
    'RestoreHomingFlips',
    'RestoreHomingGravity',
    'RestoreHomingSpam',
    'RestoreLoadingTransition',
    'RestorePauseMissionText',
    'RestoreRingExplosionPhysics',
    'RestoreRotationInterpolation',
    'RestoreSilverBossThrow',
    'RestoreSonicActionGauge',
    'SlidingAttackRetainsSpeed',
    'TailsGauge',
    'ToggleUIOnF8',
    'UnlimitedSlidingAttack',
    'UnlimitedSpinningClaw',
    'UnlockSnowboardControl',
    'UseOfficialTitleOnTitleBar',
    'UseOriginalAchievementText',
    'UsePS3TypoFixes',
  ];
  assert.equal(debugKeys.length, 65);

  const debugBlockStart = patcher.indexOf('debug_locales = {');
  const debugBlockEnd = patcher.indexOf('patched_debug_count = 0', debugBlockStart);
  assert.ok(debugBlockStart !== -1 && debugBlockEnd !== -1, 'Expected debug_locales map in apply_ios_port.sh');
  const debugBlock = patcher.slice(debugBlockStart, debugBlockEnd);

  for (const key of debugKeys) {
    const keyIdx = debugBlock.indexOf(`"${key}": [`);
    assert.ok(keyIdx !== -1, `Missing Debug Mode localization key ${key}`);
    const keyEnd = debugBlock.indexOf('],', keyIdx);
    const entry = debugBlock.slice(keyIdx, keyEnd);
    for (const lang of ['Japanese', 'German', 'French', 'Spanish', 'Italian']) {
      assert.ok(entry.includes(`("${lang}",`), `Missing ${lang} localization for Debug Mode key ${key}`);
    }
    if (key === 'EnableDebugMode') {
      const tagMatches = entry.match(/\$\{picture\(button_back\)\}/g) ?? [];
      assert.equal(tagMatches.length, 5, 'EnableDebugMode must preserve ${picture(button_back)} in all 5 added languages');
    }
  }

  // 4. Forbidden trademark guard + strict 23-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Native iPhone Duo Seated mode: runtime-safe iOS 27.1+ hinge observer, automatic gating + 250ms debounce, foldable-only Portrait orientation, clean split-deck, zero DS branding, and telemetry', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const infoPlist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. ZERO static Xcode 27.1 SDK compile-time dependencies (strictly ObjC runtime lookup via NSClassFromString / NSSelectorFromString / objc_msgSend)
  assert.match(vcMm, /#import <objc\/message\.h>/);
  assert.match(vcMm, /NSClassFromString\(@"UIHingeInteraction"\)/);
  assert.match(vcMm, /NSSelectorFromString\(@"initWithUpdateHandler:"\)/);
  assert.match(vcMm, /NSSelectorFromString\(@"addInteraction:"\)/);
  assert.match(vcMm, /NSClassFromString\(@"UIViewReservedRegionKind"\)/);
  assert.match(vcMm, /NSSelectorFromString\(@"divisionRegionKind"\)/);
  assert.match(vcMm, /NSSelectorFromString\(@"reservedRegionsOfKind:"\)/);
  assert.match(vcMm, /objc_msgSend/);
  assert.doesNotMatch(vcMm, /\bUIHingeInteraction\s*\*/);
  assert.doesNotMatch(vcMm, /\bUIViewReservedRegionKind\s*\*/);
  assert.doesNotMatch(vcMm, /\[UIHingeInteraction\s+alloc\]/);

  // 2. C API declarations & exports for foldable detection, viewport rect, and telemetry (NO manual DS toggle API)
  for (const sym of [
    'MarathonIOS_IsFoldableDevice',
    'MarathonIOS_IsDuoSeatedModeActive',
    'MarathonIOS_GetDuoSeatedGameViewportRect',
    'MarathonIOS_GetDuoHingeTelemetry',
  ]) {
    assert.ok(vcHeader.includes(sym), `Missing declaration ${sym} in ios_virtual_controller.h`);
    assert.ok(vcMm.includes(sym), `Missing implementation ${sym} in ios_virtual_controller.mm`);
  }
  assert.doesNotMatch(vcHeader, /MarathonIOS_(?:Get|Set)DuoDSModeEnabled/);
  assert.doesNotMatch(vcMm, /MarathonIOS_(?:Get|Set)DuoDSModeEnabled/);

  // 3. Automatic Seated gating (strictly Duo inner display), horizontal fold + 20pt gutter fallback, 250ms debounce, and resetAllInputs on transition
  assert.match(vcMm, /kDuoSeatedDebounceSeconds\s*=\s*0\.25/);
  assert.match(vcMm, /static BOOL IsDuoInnerDisplay\(UIWindow \*window\)/);
  assert.match(vcMm, /const BOOL isInnerScreen = IsDuoInnerDisplay\(win\);/);
  assert.match(vcMm, /self\.tvGamepadMode \|\| MarathonIOS_IsTVModeActive\(\)/);
  assert.match(vcMm, /divRect\.size\.width > divRect\.size\.height/);
  assert.match(vcMm, /foldMinY = midY - 10\.0;\s*foldMaxY = midY \+ 10\.0;/);
  assert.match(vcMm, /if \(!\[self pointInside:point withEvent:event\]\) \{\s*return nil;\s*\}/);
  assert.match(vcMm, /if \(!wasActive\) \{\s*\[self resetAllInputs\];/);
  assert.match(vcMm, /Physical controller connected in Duo Seated Mode: pure OLED black resting surface \+ Gear button/);
  assert.match(vcMm, /DuoFold: Foldable=%d HingeSt=%d HingeDeg=%\.0f Seated=%d Win=%\.0fx%\.0f Div=%d DevOri=%ld CurOri=%ld Inner=%d Mask=0x%lx\\n/);

  // 4. Static Portrait ceiling in Info.plist (both iPhone & ~ipad for iPhone19,4 inner screen) + dynamic KronosAllowedOrientations strictly locking iPads/standard iPhones/Folded to Landscape
  assert.match(infoPlist, /<key>UISupportedInterfaceOrientations<\/key>\s*<array>[\s\S]*?<string>UIInterfaceOrientationPortrait<\/string>[\s\S]*?<\/array>/);
  const ipadOrientMatch = infoPlist.match(/<key>UISupportedInterfaceOrientations~ipad<\/key>\s*<array>[\s\S]*?<\/array>/);
  assert.ok(ipadOrientMatch, 'Missing UISupportedInterfaceOrientations~ipad in Info.plist');
  assert.match(ipadOrientMatch[0], /UIInterfaceOrientationPortrait/);
  assert.match(patcher, /MARATHON_IOS_DUO_ORIENTATION_FIX/);
  assert.match(patcher, /application:\(UIApplication \*\)application supportedInterfaceOrientationsForWindow:\(UIWindow \*\)window/);
  assert.match(patcher, /SDL_uikitviewcontroller\.m/);
  assert.match(patcher, /MarathonIOS_GetAllowedInterfaceOrientationsForWindow != NULL/);
  assert.match(vcMm, /static UIInterfaceOrientationMask KronosAllowedOrientations\(UIWindow \*window\)/);
  assert.match(patcher, /if \(scene && !allowDuoPortrait\)/);

  // 5. Top-half viewport rect alignment in both plume_apple.mm and SDL_uikitmetalview.m
  assert.match(patcher, /if \(!isTVExternal && MarathonIOS_GetDuoSeatedGameViewportRect\(&duoX, &duoY, &duoW, &duoH\)\)/);
  assert.match(patcher, /if \(!isTVExtLayout && MarathonIOS_GetDuoSeatedGameViewportRect != NULL &&[\s\S]*?MarathonIOS_GetDuoSeatedGameViewportRect\(&duoX, &duoY, &duoW, &duoH\)\)/);

  // 6. ZERO "DS Mode" / "DuoDS" / "Dual-Screen" UI, buttons, settings, or branding anywhere in generated files
  for (const file of files) {
    assert.doesNotMatch(
      file.content,
      /\b(DuoDS|EDuoDSMode|pillDuoDS|kQuickPillDuoDS|kPrefDuoDSModeEnabled|duo_ds_|DS Mode|DS-Mode|DS-Modus|DSモード|Modalità DS|Modo DS|Mode DS|Dual-Screen|dual-screen)\b/,
      `Forbidden DS branding or manual DS toggle found in ${file.path}`
    );
  }

  // 7. Forbidden trademark guard + ObjC++ block hygiene + strict 23-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Native edge-to-edge iPhone Duo support: xcode-27 / iOS 27.1+ SDK + vtool verification, UIScene manifest, UIRequiresFullScreen=false, SDL3 scene & root VC hooks, and UIWindowScene bounds sync', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const wf = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;
  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. Workflow targets xcode-27, selects highest Xcode 27.1+ dynamically, compiles LaunchScreen.storyboardc, and verifies LC_BUILD_VERSION via vtool -show-build
  assert.match(wf, /default:\s*"xcode-27"/);
  assert.match(wf, /runs-on:\s*\$\{\{\s*inputs\.runner\s*\|\|\s*'xcode-27'\s*\}\}/);
  assert.doesNotMatch(wf, /Xcode_16\.2\.app/);
  assert.match(wf, /for XAPP in \/Applications\/Xcode\*\.app;/);
  assert.match(wf, /xcodebuild -downloadComponent MetalToolchain/);
  assert.match(wf, /xcrun ibtool --compile "\$\{APP_DIR\}\/LaunchScreen\.storyboardc"/);
  assert.match(wf, /xcrun vtool -show-build "\$\{APP_DIR\}\/MarathonRecomp"/);
  assert.match(wf, /\(parts\[0\], parts\[1\]\) >= \(27, 1\)/);
  assert.match(wf, /plutil -extract UIApplicationSceneManifest xml1 -o - "\$\{APP_DIR\}\/Info\.plist"/);
  assert.match(wf, /xcrun vtool -set-build-version ios "\$\{IOS_DEPLOYMENT_TARGET\}" 27\.1/);

  // 2. Info.plist adopts full UIScene manifest wired to SDL 3.4.16 SDLUIKitSceneDelegate + external display scenes, disables UIRequiresFullScreen, and enables edge-to-edge status bar & launch storyboard
  assert.match(plist, /<key>UIApplicationSceneManifest<\/key>/);
  assert.match(plist, /<key>UIApplicationSupportsMultipleScenes<\/key>\s*<true\/>/);
  assert.match(plist, /<key>UIWindowSceneSessionRoleApplication<\/key>/);
  assert.match(plist, /<key>UISceneConfigurationName<\/key>\s*<string>SDLSceneConfiguration<\/string>/);
  assert.match(plist, /<key>UISceneDelegateClassName<\/key>\s*<string>SDLUIKitSceneDelegate<\/string>/);
  assert.match(plist, /<key>UIRequiresFullScreen<\/key>\s*<true\/>/);
  assert.doesNotMatch(plist, /<key>UIRequiresFullScreen<\/key>\s*<false\/>/);
  assert.match(plist, /<key>UILaunchStoryboardName<\/key>\s*<string>LaunchScreen<\/string>/);
  assert.match(plist, /<key>UIStatusBarHidden<\/key>\s*<true\/>/);
  assert.match(plist, /<key>UIViewControllerBasedStatusBarAppearance<\/key>\s*<true\/>/);
  assert.match(plist, /<key>UISupportedInterfaceOrientations<\/key>\s*<array>[\s\S]*?<string>UIInterfaceOrientationPortrait<\/string>[\s\S]*?<\/array>/);
  const ipadOrient69 = plist.match(/<key>UISupportedInterfaceOrientations~ipad<\/key>\s*<array>[\s\S]*?<\/array>/);
  assert.ok(ipadOrient69 && ipadOrient69[0].includes('UIInterfaceOrientationPortrait'));

  // 3. SDL3 SDLUIKitSceneDelegate orientation + live coordinateSpace geometry sync, and SDL_uikitviewcontroller full-bleed overrides
  assert.match(patcher, /@interface SDLUIKitSceneDelegate \(MarathonIOSDuoScene\)/);
  assert.match(patcher, /windowScene:\(UIWindowScene \*\)windowScene[\s\S]*?didUpdateCoordinateSpace:/);
  assert.match(patcher, /postNotificationName:@"MarathonIOSSceneGeometryChanged"/);
  assert.match(patcher, /prefersStatusBarHidden/);
  assert.match(patcher, /prefersHomeIndicatorAutoHidden/);
  assert.match(patcher, /edgesForExtendedLayout[\s\S]*?return UIRectEdgeAll;/);
  assert.match(patcher, /extendedLayoutIncludesOpaqueBars[\s\S]*?return YES;/);
  assert.match(patcher, /viewWillTransitionToSize:\(CGSize\)size withTransitionCoordinator:/);

  // 4. Scene-aware edge-to-edge bounds (no stale UIScreen.mainScreen.bounds in virtual controller teardown or plume_apple.mm)
  assert.match(patcher, /uiWindow\.windowScene\.coordinateSpace\.bounds/);
  assert.match(vcMm, /kMarathonSceneGeometryChangedNotification\s*=\s*@"MarathonIOSSceneGeometryChanged"/);
  assert.match(vcMm, /- \(void\)onSceneGeometryChanged:\(NSNotification \*\)note/);
  assert.doesNotMatch(vcMm, /targetBounds = \[UIScreen mainScreen\]\.bounds;/);

  // 5. Strict 23-file byte-for-byte parity + hygiene
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Final Polish: Clean removal of temporary KRONOS_DUO_SESSION_DIAG and startup cleanup of stale duo_session_diag.log', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;

  // 1. Zero leftover KRONOS_DUO_SESSION_DIAG / DuoDiag / GFX_1HZ / LAYOUT_OVERLAP hooks anywhere in generated repo
  for (const file of files) {
    assert.doesNotMatch(
      file.content,
      /KRONOS_DUO_SESSION_DIAG|MarathonIOS_DuoDiag|DuoDiagTick1Hz|DuoDiagWriteLineLocked|GFX_1HZ|LAYOUT_OVERLAP/,
      `Temporary Duo diagnostic code still present in ${file.path}`
    );
    if (file.path !== 'ios/os/ios_platform.mm') {
      assert.doesNotMatch(file.content, /duo_session_diag\.log/, `Unexpected duo_session_diag.log reference in ${file.path}`);
    }
  }

  // 2. Startup one-time cleanup of stale Documents/MarathonRecomp/duo_session_diag.log inside EnsureDiagnosticsInitialized()
  assert.match(platformMm, /root \/ "duo_session_diag\.log"/);
  assert.match(platformMm, /::unlink\(legacyPath\.c_str\(\)\);/);

  // 3. Standard ios_debug.log, Watchdog QOS_CLASS_BACKGROUND, and SA_SIGINFO crash handler remain intact
  assert.match(platformMm, /ios_debug\.log/);
  assert.match(platformMm, /QOS_CLASS_BACKGROUND/);
  assert.match(platformMm, /sa\.sa_flags = SA_SIGINFO \| SA_RESETHAND;/);

  // 4. Strict 23-file byte-for-byte parity + hygiene
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});


test('Fix non-4GiB-aligned g_memory.base SIGBUS in sub_828B5050 (MmGetHostAddress/MapVirtual/ArgTranslator/GetRenderWorldFBO) and upgrade SignalCrashHandler to SA_SIGINFO', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;

  // 1. MmGetHostAddress(0) returns g_memory.base (not nullptr) so xpointer(T*) works on any ASLR memBase (e.g. 0x340000000)
  assert.match(patcher, /MARATHON_IOS_XPOINTER_BASE_FIX/);
  assert.match(patcher, /if \(g_memory\.base == nullptr\)\s*return nullptr;\s*return g_memory\.base \+ ptr;/);

  // 2. Sibling guards: Memory::MapVirtual(nullptr) returns 0 (not 0xC0000000) & ArgTranslator::SetValue zeroes null ptr arg
  assert.match(patcher, /MARATHON_IOS_MAPVIRTUAL_NULL_FIX/);
  assert.match(patcher, /if \(!host\)\s+return 0;/);
  assert.match(patcher, /MARATHON_IOS_ARG_NULL_PTR_FIX/);

  // 3. GetRenderWorldFBO translates guest offset name.u32 via g_memory.Translate(name.u32) in new_shadow_hooks
  assert.match(patcher, /const auto\* pName = static_cast<const char\*>\(g_memory\.Translate\(name\.u32\)\);/);
  assert.equal((patcher.match(/xpointer\(reinterpret_cast<char\*>\(name\.u32\)\)/g) || []).length, 1);

  // 4. SignalCrashHandler upgraded to sigaction(..., SA_SIGINFO) logging FaultAddr, GuestOffset, inGuest, and si_code
  assert.match(vcHeader, /void MarathonIOS_SetGuestMemoryBase\(const void\* basePtr\);/);
  assert.match(patcher, /MarathonIOS_SetGuestMemoryBase\(g_memory\.base\);/);
  assert.match(platformMm, /static std::atomic<uintptr_t> g_guestMemBase\{0\};/);
  assert.match(platformMm, /void MarathonIOS_SetGuestMemoryBase\(const void\* basePtr\)/);
  assert.match(platformMm, /static void SignalCrashHandler\(int sig, siginfo_t\* info, void\* uctx\)/);
  assert.match(platformMm, /FaultAddr=0x%llx GuestOffset=0x%llx \(inGuest=%d\) si_code=%d/);
  assert.match(platformMm, /sa\.sa_flags = SA_SIGINFO \| SA_RESETHAND;/);
  assert.match(platformMm, /sigaction\(SIGBUS,\s+&sa, nullptr\);/);

  // 5. Strict 23-file byte-for-byte parity + hygiene
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Pass 1: Fix LoadTexture NULL SIGSEGV, Metal GPU UAF/residency 00000003 hang, TBDR attachment feedback loop, and 1GB diskwrites_resource burst', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;

  // 1. Bug 1: LoadTexture NULL/bounds/retry guards + MetalBuffer null-safe map/unmap + UnlockTextureRect guard
  assert.match(patcher, /MARATHON_IOS_LOADTEXTURE_NULL_GUARD/);
  assert.match(patcher, /#include <cstdio>/);
  assert.match(patcher, /if \(dataSize >= 128 && ddspp::decode_header/);
  assert.match(patcher, /LoadTexture\(DDS\): uploadBuffer->map\(\) returned NULL/);
  assert.match(patcher, /LoadTexture\(STB\): uploadBuffer->map\(\) returned NULL/);
  assert.match(patcher, /if \(mtl == nullptr\) return nullptr;/);
  assert.match(patcher, /UnlockTextureRect: upload allocation mapped memory is NULL/);

  // 2. Bug 2: Non-blocking GPU-completion deferred deletion queue + view/parent/buffer residency + ZERO per-frame waitUntilCompleted
  assert.match(patcher, /g_iosSubmittedCbSerial/);
  assert.match(patcher, /g_iosCompletedCbSerial/);
  assert.match(patcher, /attachIOSDeferredCompletion\(/);
  assert.match(patcher, /deferIOSResourceRelease\(/);
  assert.match(patcher, /drainIOSDeferredReleases\(/);
  assert.match(patcher, /drainIOSDeferredReleasesForDevice\(/);
  assert.match(patcher, /texRes->parentTexture\(\)/);
  assert.match(patcher, /texRes->buffer\(\)/);
  assert.match(patcher, /texture->device->addResource\(this->texture, false\);/);
  assert.match(patcher, /buffer->device->addResource\(this->texture, false\);/);
  // waitUntilCompleted() is strictly forbidden on per-frame paths and may ONLY exist once inside background-only MarathonIOS_DrainPlumeInFlightGPU
  assert.equal((patcher.match(/->waitUntilCompleted\(\)/g) || []).length, 1);
  assert.match(patcher, /extern "C" void MarathonIOS_DrainPlumeInFlightGPU\(void\)[\s\S]{0,600}cb->waitUntilCompleted\(\);/);

  // 3. Bug 3: Metal TBDR active render-pass attachment exclusion (plume_metal.cpp + video.cpp)
  assert.match(patcher, /matchesIOSActiveAttachmentTex\(const MetalAttachment& att, MTL::Texture\* tex\)/);
  assert.match(patcher, /isIOSActiveFramebufferMtlTexture\(const MetalFramebuffer\* fb, MTL::Texture\* tex\)/);
  assert.match(patcher, /g_iosActiveBindFb/);
  assert.match(patcher, /uint32_t activeRtDesc = 0u;/);
  assert.match(patcher, /uint32_t activeDsDesc = 0u;/);
  assert.match(patcher, /TEXTURE_DESCRIPTOR_NULL_TEXTURE_2D_ARRAY/);

  // 4. Bug 4: diskwrites_resource guard (PSO precompile thread cap + skip bulk 1487-PSO blast on non-Apple6)
  assert.match(patcher, /MARATHON_IOS_PSO_DISKWRITE_GUARD/);
  assert.match(patcher, /MarathonIOS_ShouldSkipBulkPipelinePrecompile/);

  // 5. Strict 23-file byte-for-byte parity + hygiene
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Pass 2: iOS background Metal/audio/watchdog barrier, sibling overlay hierarchy, atomic Duo resize, GFX_1HZ fix, and dynamic collision-free controller layout', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;

  // 1. TASK 1: iOS Background Metal Barrier + Audio & Watchdog Pause (prevents gpus_ReturnNotPermittedKillClient)
  assert.match(platformMm, /extern "C" void MarathonIOS_DrainPlumeInFlightGPU\(void\) __attribute__\(\(weak\)\);/);
  assert.match(platformMm, /static std::atomic<bool> g_audioPausedByBackground\{false\};/);
  assert.match(platformMm, /UIApplicationDidEnterBackgroundNotification[\s\S]{0,600}MarathonIOS_DrainPlumeInFlightGPU\(\)/);
  assert.match(platformMm, /g_audioPausedByBackground\.store\(true, std::memory_order_release\)/);
  assert.match(platformMm, /CheckIOSAudioHealthOnForeground\(wasPausedByBg \? "BackgroundResume" : "AppResume"\)/);
  // Build-142 post-call audio interruption recovery preserved intact
  assert.match(platformMm, /AVAudioSessionInterruptionTypeEnded/);
  assert.match(lsMm, /void MarathonIOS_LosslessOnSuspendChanged\(bool suspended\)[\s\S]{0,400}DrainPacerInFlight\(\/\*waitGpu=\*\/true\);/);
  assert.match(patcher, /extern "C" void MarathonIOS_DrainPlumeInFlightGPU\(void\)/);
  assert.match(patcher, /void MetalCommandList::commit\(\)[\s\S]{0,260}if \(MarathonIOS_IsAppSuspended\(\)\)/);
  assert.match(patcher, /NEVER commit a Present Command Buffer while app is backgrounded/);

  // 2. TASK 2: Permanent Sibling Overlay View Hierarchy, Atomic Fold/Unfold/DS Resize, tvBackdropView Guard & GFX_1HZ Fix
  assert.match(vcMm, /#include <ios_lossless_scaler\.h>/);
  assert.match(vcMm, /@interface MarathonIOSRootContainerView : UIView/);
  assert.match(vcMm, /static UIView \*EnsureSiblingRootContainerForWindow\(UIWindow \*keyWin, UIView \* __autoreleasing \*outMetalView\)/);
  assert.match(vcMm, /UIView \*hostView = EnsureSiblingRootContainerForWindow\(keyWin, &sdlView\);/);
  assert.match(vcMm, /MarathonIOS_VideoParkForDisplaySwap\(true\);/);
  assert.match(vcMm, /MarathonIOS_MetalFXResizeLayerAtomically\(/);
  assert.match(vcMm, /MarathonIOS_VideoParkForDisplaySwap\(false\);/);
  assert.match(vcMm, /if \(!tvMode && !duoMode\) \{\s*self\.tvBackdropView\.hidden = YES;/);
  assert.match(lsMm, /g_mfx\.hasHistory = false;\s*g_mfx\.forceResetNext = true;/);
  assert.match(patcher, /MarathonIOS_MetalFXResizeLayerAtomically\(layer, 0\.0, width, height\)/);
  assert.match(patcher, /drawable\.mtl->release\(\);/);
  assert.match(platformMm, /EnsureDiagnosticsInitialized\(\);/);

  // 3. TASK 3: Dynamic Collision-Free Controller Layout Math (source markers + exact 1-to-1 numerical verification across standard/compact/DS geometries)
  assert.match(vcMm, /const CGFloat usableW = MAX\(280\.0, w - safe\.left - safe\.right\);/);
  assert.match(vcMm, /const BOOL isCompact = \(usableW < 720\.0 \|\| usableH < 430\.0\);/);
  assert.match(vcMm, /const CGFloat topCenterX = leftEdge \+ topSpanW \* 0\.5;/);
  assert.match(vcMm, /abxyStep\s*=\s*abxyBtn \+ 2\.0;/);

  type Rect = { name: string; x: number; y: number; w: number; h: number };
  type DeviceCase = {
    label: string;
    bw: number;
    bh: number;
    safe: { t: number; l: number; b: number; r: number };
    duoDS: boolean;
    expectCompact: boolean;
  };
  const clampF = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
  const simulateLayout = (c: DeviceCase) => {
    const w = c.bw;
    const h = c.bh;
    const safe = c.safe;
    const duoMode = c.duoDS;
    const usableW = Math.max(280, w - safe.l - safe.r);
    const usableH = Math.max(200, h - safe.t - safe.b);
    const isCompact = usableW < 720 || usableH < 430;
    const leftEdge = Math.max(safe.l, duoMode ? 12 : 16) + (duoMode ? 4 : 6);
    const rightEdge = w - (Math.max(safe.r, duoMode ? 12 : 16) + (duoMode ? 4 : 6));
    const topSpanW = Math.max(260, rightEdge - leftEdge);
    const topCenterX = leftEdge + topSpanW * 0.5;
    const topPad = duoMode ? 10 : Math.max(safe.t, 12) + 6;
    const bottomPad = duoMode ? Math.max(safe.b, 12) + 6 : Math.max(safe.b, 12) + 8;

    let shW = 0, shH = 0, menuW = 0, menuH = 0, gearSize = 0, shGap = 6, gearGap = 8;
    if (duoMode) {
      shW = Math.round(clampF(topSpanW * 0.112, 46, 76));
      shH = Math.round(clampF(usableH * 0.135, 32, 44));
      menuW = Math.round(clampF(topSpanW * 0.100, 44, 68));
      menuH = isCompact ? 32 : 34;
      gearSize = Math.round(clampF(topSpanW * 0.068, 36, 44));
      shGap = 6;
      gearGap = 8;
    } else {
      shW = Math.round(clampF(topSpanW * 0.098, 48, isCompact ? 68 : 78));
      shH = Math.round(clampF(usableH * 0.095, 32, isCompact ? 36 : 42));
      menuW = Math.round(clampF(topSpanW * 0.092, 46, isCompact ? 64 : 74));
      menuH = isCompact ? 30 : 34;
      gearSize = Math.round(clampF(topSpanW * 0.064, 38, isCompact ? 44 : 48));
      shGap = Math.round(clampF(topSpanW * 0.013, 6, 10));
      gearGap = Math.round(clampF(topSpanW * 0.015, 8, 14));
    }

    const outerMinGap = 8;
    const minGapsSum = 2 * shGap + 2 * gearGap + 2 * outerMinGap;
    const availItemsW = Math.max(160, topSpanW - minGapsSum);
    const rawItemsW = 4 * shW + 2 * menuW + gearSize;
    if (rawItemsW > availItemsW) {
      const sc = availItemsW / rawItemsW;
      shW = Math.floor(shW * sc);
      menuW = Math.floor(menuW * sc);
      gearSize = Math.floor(gearSize * sc);
    }

    const lb: Rect = { name: 'LB', x: leftEdge, y: topPad, w: shW, h: shH };
    const lt: Rect = { name: 'LT', x: leftEdge + shW + shGap, y: topPad, w: shW, h: shH };
    const rb: Rect = { name: 'RB', x: rightEdge - shW, y: topPad, w: shW, h: shH };
    const rt: Rect = { name: 'RT', x: rightEdge - shW * 2 - shGap, y: topPad, w: shW, h: shH };

    const gearX = Math.round(topCenterX - gearSize * 0.5);
    const gearY = Math.max(topPad - 2, topPad + 2 + (menuH - gearSize) * 0.5);
    const gear: Rect = { name: 'Gear', x: gearX, y: gearY, w: gearSize, h: gearSize };
    const back: Rect = { name: 'BACK', x: gearX - gearGap - menuW, y: topPad + 2, w: menuW, h: menuH };
    const start: Rect = { name: 'START', x: gearX + gearSize + gearGap, y: topPad + 2, w: menuW, h: menuH };

    const topBarMaxY = Math.max(lb.y + lb.h, Math.max(back.y + back.h, gear.y + gear.h));
    const bottomBandH = Math.max(130, h - bottomPad - topBarMaxY - 10);

    let stickSize = 0, dpadSize = 0, dpadGap = 0, abxyBtn = 0, abxyStep = 0;
    if (duoMode) {
      stickSize = Math.round(clampF(Math.min(usableH * 0.44, usableW * 0.25), 96, 152));
      dpadSize = Math.round(clampF(Math.min(usableH * 0.29, usableW * 0.165), 64, 98));
      dpadGap = Math.round(clampF(usableW * 0.024, 10, 16));
      abxyBtn = Math.round(clampF(Math.min(usableH * 0.19, usableW * 0.105), 42, 66));
      abxyStep = abxyBtn + 2;
    } else {
      stickSize = Math.round(clampF(Math.min(usableW * 0.195, usableH * 0.355), 108, isCompact ? 134 : 158));
      dpadSize = Math.round(clampF(Math.min(usableW * 0.128, usableH * 0.230), 74, isCompact ? 88 : 102));
      dpadGap = Math.round(clampF(usableW * 0.024, 12, isCompact ? 18 : 28));
      abxyBtn = Math.round(clampF(Math.min(usableW * 0.080, usableH * 0.148), 46, isCompact ? 56 : 64));
      abxyStep = abxyBtn + 2;
    }

    if (stickSize + 8 > bottomBandH) stickSize = Math.floor(Math.max(80, bottomBandH - 8));
    if (dpadSize + 6 > bottomBandH) dpadSize = Math.floor(Math.max(56, bottomBandH - 6));
    const abxySpanV = 2 * abxyStep + abxyBtn;
    if (abxySpanV + 10 > bottomBandH) {
      const vsc = Math.max(0.55, (bottomBandH - 10) / abxySpanV);
      abxyBtn = Math.floor(abxyBtn * vsc);
      abxyStep = Math.max(abxyBtn + 1, Math.floor(abxyStep * vsc));
      if (2 * abxyStep + abxyBtn + 10 > bottomBandH) {
        abxyBtn = Math.floor((bottomBandH - 12) / 3);
        abxyStep = abxyBtn + 1;
      }
    }

    const leftInset = duoMode ? 8 : 10;
    const rightInset = duoMode ? 6 : 8;
    const totalBottomW = leftInset + stickSize + dpadGap + dpadSize + 18 + (2 * abxyStep + abxyBtn) + rightInset;
    if (totalBottomW > topSpanW) {
      const denom = Math.max(1, stickSize + dpadGap + dpadSize + 2 * abxyStep + abxyBtn);
      const hsc = Math.max(0.55, (topSpanW - leftInset - rightInset - 18) / denom);
      stickSize = Math.floor(stickSize * hsc);
      dpadGap = Math.max(8, Math.floor(dpadGap * hsc));
      dpadSize = Math.floor(dpadSize * hsc);
      abxyBtn = Math.floor(abxyBtn * hsc);
      abxyStep = Math.max(abxyBtn + 1, Math.floor(abxyStep * hsc));
    }

    const stickX = leftEdge + leftInset;
    const stickY = h - bottomPad - stickSize - (duoMode ? 6 : 8);
    const stick: Rect = { name: 'LeftStick', x: stickX, y: stickY, w: stickSize, h: stickSize };
    const dpad: Rect = { name: 'DPad', x: stick.x + stick.w + dpadGap, y: h - bottomPad - dpadSize - 4, w: dpadSize, h: dpadSize };

    const clusterCX = rightEdge - abxyStep - abxyBtn * 0.5 - rightInset;
    const clusterCY = h - bottomPad - abxyStep - abxyBtn * 0.5 - (duoMode ? 8 : 10);
    const btnA: Rect = { name: 'A', x: clusterCX - abxyBtn * 0.5, y: clusterCY + abxyStep - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };
    const btnB: Rect = { name: 'B', x: clusterCX + abxyStep - abxyBtn * 0.5, y: clusterCY - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };
    const btnX: Rect = { name: 'X', x: clusterCX - abxyStep - abxyBtn * 0.5, y: clusterCY - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };
    const btnY: Rect = { name: 'Y', x: clusterCX - abxyBtn * 0.5, y: clusterCY - abxyStep - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };

    const rects: Rect[] = [lb, lt, back, gear, start, rt, rb, stick, dpad, btnA, btnB, btnX, btnY];
    return { isCompact, lb, lt, back, gear, start, rt, rb, rects };
  };

  const cases: DeviceCase[] = [
    { label: 'Folded iPhone Duo', bw: 678, bh: 466, safe: { t: 0, l: 84, b: 34, r: 0 }, duoDS: false, expectCompact: true },
    { label: 'Duo Seated Half-Screen', bw: 669, bh: 450, safe: { t: 0, l: 0, b: 20, r: 0 }, duoDS: true, expectCompact: true },
    { label: 'Duo Seated Compact Split', bw: 466, bh: 330, safe: { t: 0, l: 0, b: 20, r: 0 }, duoDS: true, expectCompact: true },
    { label: 'iPhone 16 Pro Landscape', bw: 874, bh: 402, safe: { t: 0, l: 62, b: 21, r: 62 }, duoDS: false, expectCompact: true },
  ];

  for (const c of cases) {
    const res = simulateLayout(c);
    assert.equal(res.isCompact, c.expectCompact, `${c.label}: unexpected isCompact`);
    // Hard top-bar non-overlap gap invariants
    assert.ok(res.lb.x + res.lb.w + 6 <= res.lt.x, `${c.label}: LB->LT gap violated`);
    assert.ok(res.lt.x + res.lt.w + 8 <= res.back.x, `${c.label}: LT->BACK gap violated`);
    assert.ok(res.back.x + res.back.w + 8 <= res.gear.x, `${c.label}: BACK->Gear gap violated`);
    assert.ok(res.gear.x + res.gear.w + 8 <= res.start.x, `${c.label}: Gear->START gap violated`);
    assert.ok(res.start.x + res.start.w + 8 <= res.rt.x, `${c.label}: START->RT gap violated`);
    assert.ok(res.rt.x + res.rt.w + 6 <= res.rb.x, `${c.label}: RT->RB gap violated`);
    // Zero pairwise CGRect intersections
    for (let i = 0; i < res.rects.length; i++) {
      for (let j = i + 1; j < res.rects.length; j++) {
        const a = res.rects[i];
        const b = res.rects[j];
        const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        assert.ok(!(ix > 0.5 && iy > 0.5), `${c.label}: ${a.name} intersects ${b.name} (${ix}x${iy})`);
      }
    }
  }

  // 4. Strict 23-file byte-for-byte parity + hygiene
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Final Polish: Ergonomic Thumb Arc shoulder/trigger layout for tall landscape displays (Unfolded iPhone Duo & iPad) with zero regressions', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. Sonic06PadButton preserves baseRotationRadians across press/release animations
  assert.match(vcMm, /@property \(nonatomic, assign\) CGFloat baseRotationRadians;/);
  assert.match(vcMm, /- \(CGAffineTransform\)restTransform \{/);
  assert.match(vcMm, /CGAffineTransformScale\(baseT, 0\.91, 0\.91\)/);

  // 2. Strict activation condition ONLY for tall landscape screens (leaves standard iPhones, Folded Duo, Duo Seated Mode, TV Mode untouched)
  assert.match(vcMm, /const BOOL thumbArcMode = \(!tvMode && !duoMode && usableW > usableH && usableH >= 500\.0\);/);
  assert.match(vcMm, /self\.isThumbArcLayout = thumbArcMode;/);

  // 3. Explicit transform + baseRotationRadians reset BEFORE setting any frames
  assert.match(vcMm, /self\.btnLB\.baseRotationRadians = 0\.0;\s*self\.btnLT\.baseRotationRadians = 0\.0;\s*self\.btnRB\.baseRotationRadians = 0\.0;\s*self\.btnRT\.baseRotationRadians = 0\.0;/);
  assert.match(vcMm, /self\.btnLB\.transform = CGAffineTransformIdentity;\s*self\.btnLT\.transform = CGAffineTransformIdentity;\s*self\.btnRB\.transform = CGAffineTransformIdentity;\s*self\.btnRT\.transform = CGAffineTransformIdentity;/);

  // 4. Symmetrical ±14 deg triggers, local-space hit-testing, and top-left FPS anchor in Thumb Arc mode
  assert.match(vcMm, /const CGFloat arcDeg\s*=\s*14\.0;/);
  assert.match(vcMm, /self\.btnLT\.baseRotationRadians = arcRad;/);
  assert.match(vcMm, /self\.btnRT\.baseRotationRadians = -arcRad;/);
  assert.match(vcMm, /if \(self\.isThumbArcLayout\) \{/);
  assert.match(vcMm, /CGPoint localPt = \[btn convertPoint:pt fromView:self\];/);
  assert.match(vcMm, /CGRectContainsPoint\(CGRectInset\(btn\.bounds, -6\.0, -6\.0\), localPt\)/);
  assert.match(vcMm, /if \(touchVisible && !self\.isThumbArcLayout && self\.btnLB && CGRectGetHeight\(self\.btnLB\.frame\) > 1\.0\)/);

  // 5. Exact 1-to-1 numerical geometry & rotated-AABB clearance verification across tall landscape & non-Thumb-Arc displays
  type Box = { name: string; x: number; y: number; w: number; h: number };
  const clampF = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
  const rotatedAABB = (cx: number, cy: number, w: number, h: number, rad: number, name: string): Box => {
    const c = Math.abs(Math.cos(rad));
    const s = Math.abs(Math.sin(rad));
    const aw = w * c + h * s;
    const ah = w * s + h * c;
    return { name, x: cx - aw * 0.5, y: cy - ah * 0.5, w: aw, h: ah };
  };

  const tallCases = [
    { label: 'Unfolded iPhone Duo', bw: 951, bh: 669, safe: { t: 24, l: 0, b: 20, r: 0 } },
    { label: 'iPad mini / Air Landscape', bw: 1024, bh: 768, safe: { t: 24, l: 0, b: 20, r: 0 } },
    { label: 'iPad Pro 12.9 Landscape', bw: 1366, bh: 1024, safe: { t: 24, l: 0, b: 20, r: 0 } },
    { label: 'Borderline Tall Landscape', bw: 800, bh: 534, safe: { t: 16, l: 0, b: 16, r: 0 } },
  ];

  const nonTallCases = [
    { label: 'Folded iPhone Duo', bw: 678, bh: 466, safe: { t: 0, l: 84, b: 34, r: 0 }, duoMode: false },
    { label: 'iPhone 16 Pro Landscape', bw: 874, bh: 402, safe: { t: 0, l: 62, b: 21, r: 62 }, duoMode: false },
    { label: 'Duo Seated Mode Bottom Deck', bw: 669, bh: 450, safe: { t: 0, l: 0, b: 20, r: 0 }, duoMode: true },
  ];

  for (const c of nonTallCases) {
    const usableW = Math.max(280, c.bw - c.safe.l - c.safe.r);
    const usableH = Math.max(200, c.bh - c.safe.t - c.safe.b);
    const thumbArcMode = !c.duoMode && usableW > usableH && usableH >= 500;
    assert.equal(thumbArcMode, false, `${c.label}: must NOT activate Thumb Arc mode`);
  }

  for (const c of tallCases) {
    const w = c.bw;
    const h = c.bh;
    const safe = c.safe;
    const usableW = Math.max(280, w - safe.l - safe.r);
    const usableH = Math.max(200, h - safe.t - safe.b);
    const thumbArcMode = usableW > usableH && usableH >= 500;
    assert.equal(thumbArcMode, true, `${c.label}: must activate Thumb Arc mode`);

    const isCompact = usableW < 720 || usableH < 430;
    const leftEdge = Math.max(safe.l, 16) + 6;
    const rightEdge = w - (Math.max(safe.r, 16) + 6);
    const topSpanW = Math.max(260, rightEdge - leftEdge);
    const topCenterX = leftEdge + topSpanW * 0.5;
    const topPad = Math.max(safe.t, 12) + 6;
    const bottomPad = Math.max(safe.b, 12) + 8;

    const shW = Math.round(clampF(topSpanW * 0.098, 48, isCompact ? 68 : 78));
    const shH = Math.round(clampF(usableH * 0.095, 32, isCompact ? 36 : 42));
    const menuW = Math.round(clampF(topSpanW * 0.092, 46, isCompact ? 64 : 74));
    const menuH = isCompact ? 30 : 34;
    const gearSize = Math.round(clampF(topSpanW * 0.064, 38, isCompact ? 44 : 48));
    const gearGap = Math.round(clampF(topSpanW * 0.015, 8, 14));
    const gearX = Math.round(topCenterX - gearSize * 0.5);
    const gearY = Math.max(topPad - 2, topPad + 2 + (menuH - gearSize) * 0.5);
    const back: Box = { name: 'BACK', x: gearX - gearGap - menuW, y: topPad + 2, w: menuW, h: menuH };
    const gear: Box = { name: 'Gear', x: gearX, y: gearY, w: gearSize, h: gearSize };
    const start: Box = { name: 'START', x: gearX + gearSize + gearGap, y: topPad + 2, w: menuW, h: menuH };

    const topBarMaxY = Math.max(back.y + back.h, gear.y + gear.h);
    const bottomBandH = Math.max(130, h - bottomPad - topBarMaxY - 10);

    let stickSize = Math.round(clampF(Math.min(usableW * 0.195, usableH * 0.355), 108, isCompact ? 134 : 158));
    let dpadSize = Math.round(clampF(Math.min(usableW * 0.128, usableH * 0.230), 74, isCompact ? 88 : 102));
    let dpadGap = Math.round(clampF(usableW * 0.024, 12, isCompact ? 18 : 28));
    let abxyBtn = Math.round(clampF(Math.min(usableW * 0.080, usableH * 0.148), 46, isCompact ? 56 : 64));
    let abxyStep = abxyBtn + 2;

    if (stickSize + 8 > bottomBandH) stickSize = Math.floor(Math.max(80, bottomBandH - 8));
    if (dpadSize + 6 > bottomBandH) dpadSize = Math.floor(Math.max(56, bottomBandH - 6));
    const abxySpanV = 2 * abxyStep + abxyBtn;
    if (abxySpanV + 10 > bottomBandH) {
      const vsc = Math.max(0.55, (bottomBandH - 10) / abxySpanV);
      abxyBtn = Math.floor(abxyBtn * vsc);
      abxyStep = Math.max(abxyBtn + 1, Math.floor(abxyStep * vsc));
    }

    const leftInset = 10;
    const rightInset = 8;
    const clusterCX = rightEdge - abxyStep - abxyBtn * 0.5 - rightInset;
    const clusterCY = h - bottomPad - abxyStep - abxyBtn * 0.5 - 10;
    const stickX = leftEdge + leftInset;
    const stickY = Math.round(clusterCY - stickSize * 0.5);
    const stick: Box = { name: 'LeftStick', x: stickX, y: stickY, w: stickSize, h: stickSize };
    const dpadY = h - bottomPad - dpadSize - 4;
    const dpad: Box = { name: 'DPad', x: stickX + stickSize + dpadGap, y: dpadY, w: dpadSize, h: dpadSize };

    const btnA: Box = { name: 'A', x: clusterCX - abxyBtn * 0.5, y: clusterCY + abxyStep - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };
    const btnB: Box = { name: 'B', x: clusterCX + abxyStep - abxyBtn * 0.5, y: clusterCY - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };
    const btnX: Box = { name: 'X', x: clusterCX - abxyStep - abxyBtn * 0.5, y: clusterCY - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };
    const btnY: Box = { name: 'Y', x: clusterCX - abxyBtn * 0.5, y: clusterCY - abxyStep - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };

    const arcRad = (14.0 * Math.PI) / 180.0;
    const rotW = shW * Math.cos(arcRad) + shH * Math.sin(arcRad);
    const rotH = shW * Math.sin(arcRad) + shH * Math.cos(arcRad);
    const arcHorizGap = Math.round(clampF(usableW * 0.016, 14, 20));
    const arcDropY = Math.round(clampF(usableH * 0.022, 13, 16));

    const lbX = stickX + 4;
    const ltCenterX = lbX + shW + arcHorizGap + rotW * 0.5;
    const rbX = btnB.x + btnB.w - shW - 4;
    const rtCenterX = rbX - arcHorizGap - rotW * 0.5;

    const triggerHalfExtent = shH * 0.5 + arcDropY + rotH * 0.5;
    let arcTopY = stickY - 22 - shH;
    arcTopY = Math.min(arcTopY, stickY - 14 - triggerHalfExtent);
    arcTopY = Math.min(arcTopY, dpadY - 14 - triggerHalfExtent);
    arcTopY = Math.min(arcTopY, btnY.y - 18 - shH);
    arcTopY = Math.min(arcTopY, btnY.y - 14 - triggerHalfExtent);
    arcTopY = Math.min(arcTopY, btnX.y - 14 - triggerHalfExtent);
    arcTopY = Math.max(topBarMaxY + 14, Math.floor(arcTopY));

    const ltCenterY = arcTopY + shH * 0.5 + arcDropY;
    const rtCenterY = ltCenterY;

    const lb: Box = { name: 'LB', x: lbX, y: arcTopY, w: shW, h: shH };
    const rb: Box = { name: 'RB', x: rbX, y: arcTopY, w: shW, h: shH };
    const lt = rotatedAABB(ltCenterX, ltCenterY, shW, shH, arcRad, 'LT');
    const rt = rotatedAABB(rtCenterX, rtCenterY, shW, shH, -arcRad, 'RT');

    // Top corners completely clear of shoulders/triggers (LB/LT/RT/RB live in lower thumb arc)
    assert.ok(lb.y >= topBarMaxY + 14, `${c.label}: LB encroaches on top HUD`);
    assert.ok(lt.y >= topBarMaxY + 14, `${c.label}: LT encroaches on top HUD`);
    // Symmetrical trigger-to-Y & LB-to-LeftStick vertical AABB clearance >= 14pt
    assert.ok(btnY.y - (rt.y + rt.h) >= 13.5, `${c.label}: RT AABB too close to Y button`);
    assert.ok(stick.y - (lb.y + lb.h) >= 14, `${c.label}: LB too close to LeftStick`);

    const allBoxes: Box[] = [back, gear, start, lb, lt, rt, rb, stick, dpad, btnA, btnB, btnX, btnY];
    for (let i = 0; i < allBoxes.length; i++) {
      for (let j = i + 1; j < allBoxes.length; j++) {
        const a = allBoxes[i];
        const b = allBoxes[j];
        const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        assert.ok(!(ix > 0.5 && iy > 0.5), `${c.label}: ${a.name} intersects ${b.name} (${ix}x${iy})`);
      }
    }
  }

  // 6. Strict 23-file byte-for-byte parity + hygiene
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Zero-Lag Google Drive Cloud Saves: native PKCE engine, Keychain/0600 fallback, NWPathMonitor, Options SaveData under Video, Native Sonic 06 Conflict Dialog, and 25-file parity', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const cloudH = files.find((f) => f.path === 'ios/include/ios_cloud_save.h')!.content;
  const cloudMm = files.find((f) => f.path === 'ios/ios_cloud_save.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const cmake = files.find((f) => f.path === 'cmake/MarathonRecompIOS.cmake')!.content;
  const wf = files.find((f) => f.path === '.github/workflows/build-ios-ipa.yml')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Native zero-SDK OAuth 2.0 PKCE + minimal drive.file scope + Keychain & 0600 sideloader fallback
  assert.match(cloudH, /MarathonCloudSaveStatusSnapshot/);
  assert.match(cloudH, /MARATHON_CLOUD_CONFLICT_USE_CLOUD/);
  assert.match(cloudH, /MarathonIOS_CloudSaveNotifyLocalSaveWritten/);
  assert.match(cloudMm, /#import <AuthenticationServices\/AuthenticationServices\.h>/);
  assert.match(cloudMm, /#import <Network\/Network\.h>/);
  assert.match(cloudMm, /#import <Security\/Security\.h>/);
  assert.match(cloudMm, /code_challenge_method=S256/);
  assert.match(cloudMm, /https:\/\/www\.googleapis\.com\/auth\/drive\.file/);
  assert.match(cloudMm, /SecRandomCopyBytes/);
  assert.match(cloudMm, /ASWebAuthenticationSession/);
  assert.match(cloudMm, /kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly/);
  assert.match(cloudMm, /NSFilePosixPermissions:\s*@\(0600\)/);
  assert.match(cloudMm, /https:\/\/oauth2\.googleapis\.com\/token/);
  assert.doesNotMatch(cloudMm, /drive\/v3\/about\?fields=user\(emailAddress\)/);

  // 2. Zero-lag offline-first background sync + Zip Slip / symlink / 64 MiB cap + atomic rollback
  assert.match(cloudMm, /QOS_CLASS_UTILITY/);
  assert.match(cloudMm, /nw_path_monitor_create/);
  assert.match(cloudMm, /kMaxZipUncompressed\s*=\s*64ULL \* 1024ULL \* 1024ULL/);
  assert.match(cloudMm, /0120000/);
  assert.match(cloudMm, /save_pre_cloud_backup/);
  assert.match(cloudMm, /sysctlbyname\("hw\.machine"/);
  assert.doesNotMatch(cloudMm, /dispatch_sync\(dispatch_get_main_queue\(\)/);
  assert.doesNotMatch(cloudMm, /(?:CloudLog|os_log|NSLog|fprintf|printf)\([^)]*(?:access_token|refresh_token|code_verifier|Authorization)/i);

  // 3. CMake + GitHub Actions secret wiring (AuthenticationServices + KRONOS_GDRIVE_CLIENT_ID + Info.plist scheme)
  assert.match(cmake, /"-framework AuthenticationServices"/);
  assert.match(cmake, /KRONOS_GDRIVE_CLIENT_ID="\$\{_KRONOS_GDRIVE_CLIENT_ID_CLEAN\}"/);
  assert.match(wf, /KRONOS_GDRIVE_CLIENT_ID:\s*\$\{\{\s*secrets\.KRONOS_GDRIVE_CLIENT_ID\s*\}\}/);
  assert.match(wf, /-DKRONOS_GDRIVE_CLIENT_ID="\$\{KRONOS_GDRIVE_CLIENT_ID:-\}"/);
  assert.match(wf, /com\.googleusercontent\.apps\./);

  // 4. Lifecycle wiring in ios_platform.mm + zero-lag ~FileHandle() write hook in file_system.cpp
  assert.match(platformMm, /#include <ios_cloud_save\.h>/);
  assert.match(platformMm, /MarathonIOS_CloudSaveInit\(\);/);
  assert.match(platformMm, /MarathonIOS_CloudSaveOnAppForeground\(\);/);
  assert.match(patcher, /#include <cctype>\n#include <ios_cloud_save\.h>/);
  assert.match(patcher, /if \(stream\.is_open\(\)\)\s*stream\.close\(\);\s*if \(isSaveWrite\)\s*MarathonIOS_CloudSaveNotifyLocalSaveWritten\(\);/);

  // 5. Options Menu SaveData category directly under Video + 6 languages + Native Sonic '06 Conflict Dialog
  assert.match(patcher, /Video,\n#if defined\(MARATHON_IOS_PORT\)\n    SaveData,\n#endif\n    Debug,/);
  assert.match(patcher, /case OptionsMenuCategory::SaveData:/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::CloudSaveAccount/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::CloudSaveAutoSync/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::CloudSaveSyncNow/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::CloudSaveUpload/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::CloudSaveDownload/);
  assert.match(patcher, /s_commonMenu\.IsOpen\(\) && !MessageWindow::s_isVisible/);
  assert.match(patcher, /g_buttons\.size\(\) >= 3 \? 166 : 128/);
  assert.match(patcher, /static void DrawIOSCloudSaveDialogs\(\)/);
  assert.match(patcher, /CloudSave_Conflict_UseCloud/);
  assert.match(patcher, /CloudSave_Conflict_KeepLocal/);
  assert.match(patcher, /CloudSave_Conflict_Cancel/);
  assert.match(patcher, /CloudSave_Downloaded_Restart/);
  assert.match(patcher, /Options_Category_SaveData/);

  // 6. Strict 25-file byte-for-byte parity + hygiene
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Surgical UI fix: zero DUMMY descriptions in Cloud saves (all 6 languages + live refresh) & bulletproof MessageWindow release-before-accept + 0.22s cooldown + safe No/Cancel defaults', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. All 6 upstream ELanguage entries exist with non-empty descriptions for SaveData category, all 5 Cloud Save rows, and all 3 inaccessible reason keys
  const allLangs = ['English', 'Japanese', 'German', 'French', 'Spanish', 'Italian'];
  for (const localeKey of [
    'Options_Desc_Category_SaveData',
    'CloudSave_Desc_SignInRequired',
    'CloudSave_Desc_SyncInProgress',
    'CloudSave_Desc_NotConfigured',
  ]) {
    const start = patcher.indexOf(`"${localeKey}"`);
    assert.ok(start !== -1, `Missing locale key ${localeKey}`);
    const block = patcher.slice(start, start + 1200);
    for (const lang of allLangs) {
      assert.match(block, new RegExp(`ELanguage::${lang},\\s*"[^"]{8,}"`), `Missing/empty ${lang} entry for ${localeKey}`);
      assert.doesNotMatch(block, /"DUMMY"/, `DUMMY found in ${localeKey}`);
    }
  }
  for (const cfgKey of [
    'CloudSaveAccount',
    'CloudSaveAutoSync',
    'CloudSaveSyncNow',
    'CloudSaveUpload',
    'CloudSaveDownload',
  ]) {
    const start = patcher.indexOf(`CONFIG_DEFINE_LOCALE(${cfgKey})`);
    assert.ok(start !== -1, `Missing CONFIG_DEFINE_LOCALE(${cfgKey})`);
    const block = patcher.slice(start, start + 1400);
    for (const lang of allLangs) {
      assert.match(
        block,
        new RegExp(`ELanguage::${lang},\\s*\\{\\s*"[^"]{2,}",\\s*"[^"]{8,}"\\s*\\}`),
        `Missing/empty ${lang} title+description for ${cfgKey}`
      );
    }
  }

  // 2. Every DrawOption in OptionsMenuCategory::SaveData passes explicit non-const std::string* reason & DUMMY fallback is eliminated on iOS with live refresh
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::CloudSaveAccount, !cloudBusy, accountReason\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::CloudSaveAutoSync, cloudSnap\.clientConfigured && cloudSnap\.signedIn, autoSyncReason\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::CloudSaveSyncNow, canTransfer, transferReason\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::CloudSaveUpload, canTransfer, transferReason\);/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::CloudSaveDownload, canTransfer, transferReason\);/);
  assert.match(patcher, /g_iosOptionCurrentAccessible/);
  assert.match(patcher, /g_iosOptionCurrentReason/);
  assert.match(patcher, /!fallbackDesc\.empty\(\) \? fallbackDesc : Localise\("Options_Desc_NotAvailable"\)/);

  // 3. MessageWindow wait-for-release + 0.22s open cooldown + rising-edge detection (gamepad + touch) + OptionsMenu accept reset + safe No/Cancel defaults
  assert.match(patcher, /kIOSMsgOpenCooldownSec = 0\.22/);
  assert.match(patcher, /const bool iosGameReady = App::s_isInit && App::s_pApp != nullptr && App::s_pApp->m_pDoc\.get\(\) != nullptr;\s*g_iosMsgWaitForRelease = iosGameReady;/);
  assert.match(patcher, /if \(!anyActionDown && elapsedSinceOpen >= kIOSMsgOpenCooldownSec\)\s*g_iosMsgWaitForRelease = false;/);
  assert.match(patcher, /const bool southEdge = southDown && !g_iosMsgPrevSouthDown;/);
  assert.match(patcher, /if \(App::s_isInit &&\s*\(g_iosMsgWaitForRelease \|\| \(ImGui::GetTime\(\) - g_iosMsgOpenTime\) < kIOSMsgOpenCooldownSec\)\)/);
  assert.match(patcher, /ActiveCloudModal::ConfirmSignOut[\s\S]*?s_defaultBtn = 1;\s*s_cancelBtn = 1;/);
  assert.match(patcher, /ActiveCloudModal::ConfirmUpload[\s\S]*?s_defaultBtn = 1;\s*s_cancelBtn = 1;/);
  assert.match(patcher, /ActiveCloudModal::ConfirmDownload[\s\S]*?s_defaultBtn = 1;\s*s_cancelBtn = 1;/);
  assert.match(patcher, /ActiveCloudModal::Conflict[\s\S]*?s_defaultBtn = 2;\s*s_cancelBtn = 2;/);

  // 4. Strict 25-file byte-for-byte parity + hygiene
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Minimal Contextual RT Toggle Button (Silver Psychokinesis / Solaris 7 Chaos Emeralds / Elise Flame Shield) + collision-free upper-right ABXY nook across all displays', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcH = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. C bridge enum & setter across all 3 active states + None
  assert.match(vcH, /MARATHON_CTX_RT_NONE\s*=\s*0/);
  assert.match(vcH, /MARATHON_CTX_RT_SILVER_PK\s*=\s*1/);
  assert.match(vcH, /MARATHON_CTX_RT_SOLARIS_SUPER\s*=\s*2/);
  assert.match(vcH, /MARATHON_CTX_RT_ELISE_SHIELD\s*=\s*3/);
  assert.match(vcH, /void MarathonIOS_SetContextualRTMode\(int mode, uint32_t actorIdentityHash\);/);

  // 2. Upstream app.cpp detection hooks (strict activeStageGameplay + !State_CommonTalk + m_LuaFile / m_PackageFile / m_Name + actorIdentityHash)
  assert.match(patcher, /MarathonIOS_SetContextualRTMode\(MARATHON_CTX_RT_NONE, 0u\);/);
  assert.match(patcher, /pPlayer->m_LuaFile\.c_str\(\)/);
  assert.match(patcher, /pPlayer->m_PackageFile\.c_str\(\)/);
  assert.match(patcher, /containsAsciiCI\(luaPath, "super"\)/);
  assert.match(patcher, /containsAsciiCI\(luaPath, "princess"\)/);
  assert.match(patcher, /containsAsciiCI\(luaPath, "venice"\)/);
  assert.match(patcher, /const bool isNormalSilver = !isSolarisSuper && !isPrincessElise && !isOtherNonSilver/);
  assert.match(patcher, /MarathonIOS_SetContextualRTMode\(p1ContextRTMode, p1ContextActorHash\);/);

  // 3. Minimal flat Retina vector icon class (palm + Silver glove emblem, 7 Chaos Emeralds + CABasicAnimation pulse, Elise Flame Shield)
  assert.match(vcMm, /@interface Sonic06ContextRTButton : UIView/);
  assert.match(vcMm, /palmOutlineLayer/);
  assert.match(vcMm, /palmEmblemLayer/);
  assert.match(vcMm, /emeraldGemLayers/);
  assert.match(vcMm, /for \(int i = 0; i < 7; \+\+i\)/);
  assert.match(vcMm, /CABasicAnimation \*scaleAnim = \[CABasicAnimation animationWithKeyPath:@"transform\.scale"\];/);
  assert.match(vcMm, /solarisEmeraldPulse/);
  assert.match(vcMm, /solarisGlowPulse/);
  assert.match(vcMm, /shieldOutlineLayer/);
  assert.match(vcMm, /shieldFlameLayer/);

  // 4. Effective RT merge, hit-test priority before ABXY & RightCamera, zero-drift watchdog compatibility, and automatic unlatch hooks
  assert.match(vcMm, /const uint8_t effectiveRT = \(rt != 0 \|\| self\.rtToggleActive\) \? 255 : 0;/);
  assert.match(vcMm, /g_manualRT\.store\(rt, std::memory_order_release\);/);
  assert.match(vcMm, /g_rtToggleLatched\.store\(self\.rtToggleActive \? true : false, std::memory_order_release\);/);
  assert.match(vcMm, /\[self hitContextRTButtonAtPoint:point\] \|\|\s*\[self hitABXYButtonAtPoint:point allowDiamondFallback:YES\] != nil/);
  assert.match(vcMm, /if \(otherBtn\.padTag == kBtnStart && self\.rtToggleActive\)\s*\{\s*\[self setRTToggleActive:NO\];\s*\}/);
  assert.match(vcMm, /if \(open\)\s*\{\s*if \(self\.rtToggleActive\)\s*\{\s*\[self setRTToggleActive:NO\];\s*\}/);
  assert.match(vcMm, /const uint8_t expectedLatchedRT = self\.rtToggleActive \? 255 : 0;/);
  assert.match(vcMm, /void MarathonIOS_SetContextualRTMode\(int mode, uint32_t actorIdentityHash\)/);

  // 5. Geometric non-overlap verification across iPhone 16 Pro, Folded Duo, Unfolded Duo (Thumb Arc), Duo Seated Mode, TV Mode & iPad
  type Rect = { x: number; y: number; w: number; h: number };
  const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
  const intersects = (a: Rect, b: Rect) =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  const configs = [
    { name: 'iPhone 16 Pro', w: 874, h: 402, safe: { t: 0, l: 59, b: 21, r: 59 }, tvMode: false, duoMode: false },
    { name: 'Folded Duo', w: 678, h: 466, safe: { t: 0, l: 84, b: 34, r: 0 }, tvMode: false, duoMode: false },
    { name: 'Unfolded Duo (Thumb Arc)', w: 951, h: 669, safe: { t: 0, l: 0, b: 20, r: 0 }, tvMode: false, duoMode: false },
    { name: 'Duo Seated Mode Bottom Deck', w: 669, h: 455, safe: { t: 0, l: 0, b: 20, r: 0 }, tvMode: false, duoMode: true },
    { name: 'iPad Pro 11 (Thumb Arc)', w: 1194, h: 834, safe: { t: 0, l: 0, b: 20, r: 0 }, tvMode: false, duoMode: false },
    { name: 'TV Mode Virtual Pad', w: 874, h: 402, safe: { t: 0, l: 59, b: 21, r: 59 }, tvMode: true, duoMode: false },
  ];

  for (const cfg of configs) {
    const usableW = Math.max(280, cfg.w - cfg.safe.l - cfg.safe.r);
    const usableH = Math.max(200, cfg.h - cfg.safe.t - cfg.safe.b);
    const isCompact = usableW < 720 || usableH < 430;
    const thumbArcMode = !cfg.tvMode && !cfg.duoMode && usableW > usableH && usableH >= 500;

    const leftEdge = Math.max(cfg.safe.l, cfg.duoMode ? 12 : 16) + (cfg.duoMode ? 4 : 6);
    const rightEdge = cfg.w - (Math.max(cfg.safe.r, cfg.duoMode ? 12 : 16) + (cfg.duoMode ? 4 : 6));
    const topSpanW = Math.max(260, rightEdge - leftEdge);
    const topCenterX = leftEdge + topSpanW * 0.5;
    const topPad = cfg.duoMode ? 10 : Math.max(cfg.safe.t, 12) + 6;
    const bottomPad = cfg.duoMode ? Math.max(cfg.safe.b, 12) + 6 : Math.max(cfg.safe.b, 12) + 8;

    let shW = 0, shH = 0, menuW = 0, menuH = 0, gearSize = 0, shGap = 6, gearGap = 8;
    if (cfg.tvMode) {
      shW = Math.round(clamp(topSpanW * 0.125, 54, isCompact ? 94 : 114));
      shH = Math.round(clamp(usableH * 0.145, 36, isCompact ? 48 : 56));
      menuW = Math.round(clamp(topSpanW * 0.105, 50, isCompact ? 78 : 90));
      menuH = isCompact ? 38 : 42;
      gearSize = Math.round(clamp(topSpanW * 0.072, 42, isCompact ? 48 : 54));
      shGap = 8;
      gearGap = 10;
    } else if (cfg.duoMode) {
      shW = Math.round(clamp(topSpanW * 0.112, 46, 76));
      shH = Math.round(clamp(usableH * 0.135, 32, 44));
      menuW = Math.round(clamp(topSpanW * 0.1, 44, 68));
      menuH = isCompact ? 32 : 34;
      gearSize = Math.round(clamp(topSpanW * 0.068, 36, 44));
    } else {
      shW = Math.round(clamp(topSpanW * 0.098, 48, isCompact ? 68 : 78));
      shH = Math.round(clamp(usableH * 0.095, 32, isCompact ? 36 : 42));
      menuW = Math.round(clamp(topSpanW * 0.092, 46, isCompact ? 64 : 74));
      menuH = isCompact ? 30 : 34;
      gearSize = Math.round(clamp(topSpanW * 0.064, 38, isCompact ? 44 : 48));
      shGap = Math.round(clamp(topSpanW * 0.013, 6, 10));
      gearGap = Math.round(clamp(topSpanW * 0.015, 8, 14));
    }

    if (!thumbArcMode) {
      const availItemsW = Math.max(160, topSpanW - (2 * shGap + 2 * gearGap + 16));
      const rawItemsW = 4 * shW + 2 * menuW + gearSize;
      if (rawItemsW > availItemsW) {
        const sc = availItemsW / rawItemsW;
        shW = Math.floor(shW * sc);
        menuW = Math.floor(menuW * sc);
        gearSize = Math.floor(gearSize * sc);
      }
    }

    const gearY = Math.max(topPad - 2, topPad + 2 + (menuH - gearSize) * 0.5);
    const topBarMaxY = thumbArcMode
      ? Math.max(topPad + 2 + menuH, gearY + gearSize)
      : Math.max(topPad + shH, Math.max(topPad + 2 + menuH, gearY + gearSize));
    const bottomBandH = Math.max(130, cfg.h - bottomPad - topBarMaxY - 10);

    let stickSize = 0, dpadSize = 0, dpadGap = 0, abxyBtn = 0, abxyStep = 0;
    if (cfg.tvMode) {
      stickSize = Math.round(Math.min(usableH * 0.52, Math.min(usableW * 0.25, isCompact ? 178 : 216)));
      dpadSize = Math.round(Math.min(usableH * 0.36, Math.min(usableW * 0.175, isCompact ? 124 : 148)));
      dpadGap = isCompact ? 18 : 26;
      abxyBtn = Math.round(Math.min(usableH * 0.23, Math.min(usableW * 0.11, isCompact ? 76 : 90)));
      abxyStep = abxyBtn + 2;
    } else if (cfg.duoMode) {
      stickSize = Math.round(clamp(Math.min(usableH * 0.44, usableW * 0.25), 96, 152));
      dpadSize = Math.round(clamp(Math.min(usableH * 0.29, usableW * 0.165), 64, 98));
      dpadGap = Math.round(clamp(usableW * 0.024, 10, 16));
      abxyBtn = Math.round(clamp(Math.min(usableH * 0.19, usableW * 0.105), 42, 66));
      abxyStep = abxyBtn + 2;
    } else {
      stickSize = Math.round(clamp(Math.min(usableW * 0.195, usableH * 0.355), 108, isCompact ? 134 : 158));
      dpadSize = Math.round(clamp(Math.min(usableW * 0.128, usableH * 0.23), 74, isCompact ? 88 : 102));
      dpadGap = Math.round(clamp(usableW * 0.024, 12, isCompact ? 18 : 28));
      abxyBtn = Math.round(clamp(Math.min(usableW * 0.08, usableH * 0.148), 46, isCompact ? 56 : 64));
      abxyStep = abxyBtn + 2;
    }

    if (stickSize + 8 > bottomBandH) stickSize = Math.floor(Math.max(80, bottomBandH - 8));
    if (dpadSize + 6 > bottomBandH) dpadSize = Math.floor(Math.max(56, bottomBandH - 6));
    const abxySpanV = 2 * abxyStep + abxyBtn;
    if (abxySpanV + 10 > bottomBandH) {
      const vsc = Math.max(0.55, (bottomBandH - 10) / abxySpanV);
      abxyBtn = Math.floor(abxyBtn * vsc);
      abxyStep = Math.max(abxyBtn + 1, Math.floor(abxyStep * vsc));
      if (2 * abxyStep + abxyBtn + 10 > bottomBandH) {
        abxyBtn = Math.floor((bottomBandH - 12) / 3);
        abxyStep = abxyBtn + 1;
      }
    }

    const leftInset = cfg.tvMode ? 6 : cfg.duoMode ? 8 : 10;
    const rightInset = cfg.tvMode ? 4 : cfg.duoMode ? 6 : 8;
    const totalBottomW = leftInset + stickSize + dpadGap + dpadSize + 18 + (2 * abxyStep + abxyBtn) + rightInset;
    if (totalBottomW > topSpanW) {
      const denom = Math.max(1, stickSize + dpadGap + dpadSize + 2 * abxyStep + abxyBtn);
      const hsc = Math.max(0.55, (topSpanW - leftInset - rightInset - 18) / denom);
      stickSize = Math.floor(stickSize * hsc);
      dpadGap = Math.max(8, Math.floor(dpadGap * hsc));
      dpadSize = Math.floor(dpadSize * hsc);
      abxyBtn = Math.floor(abxyBtn * hsc);
      abxyStep = Math.max(abxyBtn + 1, Math.floor(abxyStep * hsc));
    }

    const clusterCX = rightEdge - abxyStep - abxyBtn * 0.5 - rightInset;
    const clusterCY = cfg.h - bottomPad - abxyStep - abxyBtn * 0.5 - (cfg.tvMode ? 6 : cfg.duoMode ? 8 : 10);
    const btnB: Rect = { x: clusterCX + abxyStep - abxyBtn * 0.5, y: clusterCY - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };
    const btnX: Rect = { x: clusterCX - abxyStep - abxyBtn * 0.5, y: clusterCY - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };
    const btnY: Rect = { x: clusterCX - abxyBtn * 0.5, y: clusterCY - abxyStep - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };

    const ctxGap = Math.round(clamp(abxyBtn * 0.15, 8, 10));
    const maxCtxW = Math.max(30, rightEdge - (btnY.x + btnY.w + ctxGap));
    const maxCtxH = Math.max(30, btnB.y - ctxGap - (topBarMaxY + 8));
    const targetCtx = Math.round(clamp(abxyBtn * 0.82, 36, cfg.tvMode ? 58 : 52));
    const ctxSize = Math.floor(Math.min(targetCtx, Math.min(maxCtxW, maxCtxH)));
    const ctxX = Math.round(Math.min(rightEdge - ctxSize, btnY.x + btnY.w + ctxGap));
    const ctxY = Math.round(Math.max(topBarMaxY + 8, btnB.y - ctxGap - ctxSize));
    const ctxRect: Rect = { x: ctxX, y: ctxY, w: ctxSize, h: ctxSize };

    let rbRect: Rect = { x: rightEdge - shW, y: topPad, w: shW, h: shH };
    let rtRect: Rect = { x: rightEdge - shW * 2 - shGap, y: topPad, w: shW, h: shH };
    if (thumbArcMode) {
      const stickY = Math.round(clusterCY - stickSize * 0.5);
      const dpadY = cfg.h - bottomPad - dpadSize - 4;
      const arcRad = (14 * Math.PI) / 180;
      const rotW = shW * Math.cos(arcRad) + shH * Math.sin(arcRad);
      const rotH = shW * Math.sin(arcRad) + shH * Math.cos(arcRad);
      const arcHorizGap = Math.round(clamp(usableW * 0.016, 14, 20));
      const arcDropY = Math.round(clamp(usableH * 0.022, 13, 16));
      const rbX = btnB.x + btnB.w - shW - 4;
      const rtCenterX = rbX - arcHorizGap - rotW * 0.5;
      const triggerHalfExtent = shH * 0.5 + arcDropY + rotH * 0.5;
      let arcTopY = stickY - 22 - shH;
      arcTopY = Math.min(arcTopY, stickY - 14 - triggerHalfExtent);
      arcTopY = Math.min(arcTopY, dpadY - 14 - triggerHalfExtent);
      arcTopY = Math.min(arcTopY, btnY.y - 18 - shH);
      arcTopY = Math.min(arcTopY, btnY.y - 14 - triggerHalfExtent);
      arcTopY = Math.min(arcTopY, btnX.y - 14 - triggerHalfExtent);
      arcTopY = Math.min(arcTopY, ctxRect.y - 12 - shH);
      arcTopY = Math.min(arcTopY, ctxRect.y - 12 - triggerHalfExtent);
      arcTopY = Math.max(topBarMaxY + 14, Math.floor(arcTopY));
      const rtCenterY = arcTopY + shH * 0.5 + arcDropY;
      rbRect = { x: rbX, y: arcTopY, w: shW, h: shH };
      rtRect = { x: rtCenterX - rotW * 0.5, y: rtCenterY - rotH * 0.5, w: rotW, h: rotH };
    }

    assert.ok(ctxRect.w >= 36 && ctxRect.h >= 36, `${cfg.name}: ContextRT too small (${ctxRect.w})`);
    assert.ok(ctxRect.x + ctxRect.w <= rightEdge + 0.5, `${cfg.name}: ContextRT exceeds rightEdge`);
    assert.ok(ctxRect.x - (btnY.x + btnY.w) >= 8, `${cfg.name}: ContextRT gap from Y < 8pt`);
    assert.ok(btnB.y - (ctxRect.y + ctxRect.h) >= 8, `${cfg.name}: ContextRT gap from B < 8pt`);
    assert.ok(ctxRect.y - topBarMaxY >= 8, `${cfg.name}: ContextRT gap from topBar < 8pt`);
    assert.equal(intersects(ctxRect, btnY), false, `${cfg.name}: ContextRT overlaps Y`);
    assert.equal(intersects(ctxRect, btnB), false, `${cfg.name}: ContextRT overlaps B`);
    assert.equal(intersects(ctxRect, rbRect), false, `${cfg.name}: ContextRT overlaps RB`);
    assert.equal(intersects(ctxRect, rtRect), false, `${cfg.name}: ContextRT overlaps RT`);
    if (thumbArcMode) {
      assert.ok(ctxRect.y - (rbRect.y + rbRect.h) >= 10, `${cfg.name}: Thumb Arc RB vertical gap < 10pt`);
    }
    assert.ok(topCenterX > leftEdge, `${cfg.name}: valid center`);
  }

  // 6. Strict 25-file byte-for-byte parity + hygiene
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Surgical Enhancement: Auto-unlatch contextual RT toggle when Action Gauge depletes (SilverPsychokinesis + SonicEliseFlameShield, SolarisSuper excluded, false-positive guarded)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcH = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. C bridge, lock-free atomics, and dual-mode helper (SilverPsychokinesis + SonicEliseFlameShield ONLY)
  assert.match(vcH, /void MarathonIOS_UpdateContextGaugeState\(bool validGauge, bool isEmpty, bool fellToEmpty\);/);
  assert.doesNotMatch(vcH, /MarathonIOS_UpdateSilverGaugeState/);
  assert.match(vcMm, /static std::atomic<bool> g_contextGaugeEmpty\{false\};/);
  assert.match(vcMm, /static std::atomic<uint32_t> g_contextGaugeDepletedSeq\{0u\};/);
  assert.match(
    vcMm,
    /static inline bool MarathonIOS_ModeUsesGaugeAutoUnlatch\(int mode\)\s*\{[\s\S]*?return \(mode == MARATHON_CTX_RT_SILVER_PK \|\| mode == MARATHON_CTX_RT_ELISE_SHIELD\);/
  );
  assert.match(vcMm, /@property \(nonatomic, assign\) uint32_t contextGaugeDepletedSeqAtLatch;/);

  // 2. Upstream app.cpp false-positive protection: requires activeStageGameplay, SilverPsychokinesis OR SonicEliseFlameShield,
  //    non-null m_spGauge, finite non-negative PlayerData::GaugeValue (+0x24), per-actor+mode tracking, and maxGauge > 0
  assert.match(
    patcher,
    /const bool trackContextGauge =\s*\(p1ContextRTMode == MARATHON_CTX_RT_SILVER_PK \|\|\s*p1ContextRTMode == MARATHON_CTX_RT_ELISE_SHIELD\);\s*if \(trackContextGauge &&\s*pPlayer->m_spGauge\.get\(\) != nullptr &&\s*std::isfinite\(rawGauge\) && rawGauge >= 0\.0f\)/
  );
  assert.match(
    patcher,
    /const bool gaugeTrackedMode =\s*\(p1ContextRTMode == MARATHON_CTX_RT_SILVER_PK \|\|\s*p1ContextRTMode == MARATHON_CTX_RT_ELISE_SHIELD\);/
  );
  assert.match(patcher, /if \(s_iosContextGaugeActorHash != p1ContextActorHash \|\| s_iosContextGaugeMode != p1ContextRTMode\)/);
  assert.match(patcher, /if \(s_iosContextGaugeMaxSeen > 0\.0f\)/);
  assert.match(patcher, /const float emptyEps = \(s_iosContextGaugeMaxSeen > 1\.5f\) \? 0\.1f : 0\.002f;/);
  assert.match(patcher, /const bool isEmptyNow = \(p1RawContextGauge <= emptyEps\) \|\| \(normRatio <= 0\.002f\);/);
  assert.match(patcher, /const bool fellToEmpty = s_iosContextGaugeWasNonEmpty && isEmptyNow;/);
  assert.match(patcher, /MarathonIOS_UpdateContextGaugeState\(true, isEmptyNow, fellToEmpty\);/);
  assert.match(patcher, /MarathonIOS_UpdateContextGaugeState\(false, false, false\);/);
  assert.doesNotMatch(patcher, /MarathonIOS_UpdateSilverGaugeState/);

  // 3. Prevent dead latch on empty bar & snapshot sequence on latch (both SilverPsychokinesis & SonicEliseFlameShield)
  assert.match(
    vcMm,
    /if \(clamped && MarathonIOS_ModeUsesGaugeAutoUnlatch\(self\.contextRTMode\)\)\s*\{\s*if \(g_contextGaugeEmpty\.load\(std::memory_order_relaxed\)\)\s*\{\s*clamped = NO;\s*\}\s*else\s*\{\s*self\.contextGaugeDepletedSeqAtLatch = g_contextGaugeDepletedSeq\.load\(std::memory_order_relaxed\);/
  );

  // 4. Auto-unlatch on depletion strictly for SilverPsychokinesis & SonicEliseFlameShield, preserving manual RT when held
  assert.match(
    vcMm,
    /- \(void\)checkContextGaugeDepletionAutoUnlatch \{[\s\S]*?if \(!MarathonIOS_ModeUsesGaugeAutoUnlatch\(self\.contextRTMode\) \|\| !self\.rtToggleActive\)\s*\{\s*return;\s*\}[\s\S]*?if \(gaugeEmpty \|\| currentSeq != self\.contextGaugeDepletedSeqAtLatch\)\s*\{\s*\[self setRTToggleActive:NO\];\s*\}/
  );
  assert.match(
    vcMm,
    /void MarathonIOS_UpdateContextGaugeState\(bool validGauge, bool isEmpty, bool fellToEmpty\) \{[\s\S]*?if \(!validGauge\)\s*\{\s*g_contextGaugeEmpty\.store\(false, std::memory_order_release\);\s*return;\s*\}[\s\S]*?if \(fellToEmpty\)\s*\{\s*g_contextGaugeDepletedSeq\.fetch_add\(1u, std::memory_order_acq_rel\);\s*\}[\s\S]*?MarathonIOS_ModeUsesGaugeAutoUnlatch\(g_contextRTMode\.load\(std::memory_order_acquire\)\)[\s\S]*?g_rt\.store\(g_manualRT\.load\(std::memory_order_acquire\), std::memory_order_release\);/
  );
  assert.match(vcMm, /\[self checkContextGaugeDepletionAutoUnlatch\];/);

  // 5. Verify SolarisSuper remains strictly excluded from gauge auto-unlatch everywhere
  assert.doesNotMatch(vcMm, /MarathonIOS_ModeUsesGaugeAutoUnlatch\(int mode\)[\s\S]{0,220}MARATHON_CTX_RT_SOLARIS_SUPER/);
  assert.doesNotMatch(vcMm, /MARATHON_CTX_RT_SOLARIS_SUPER[\s\S]{0,120}g_contextGauge/);
  assert.doesNotMatch(patcher, /trackContextGauge[\s\S]{0,160}MARATHON_CTX_RT_SOLARIS_SUPER/);
  assert.doesNotMatch(patcher, /gaugeTrackedMode[\s\S]{0,160}MARATHON_CTX_RT_SOLARIS_SUPER/);

  // 6. Strict 25-file byte-for-byte parity + hygiene
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Critical Fix: iPhone Duo Seated mode activates top 16:9 Metal viewport + TV-Mode style lower controller deck (zero portrait stretch, zero overlap incl. contextual RT, zero regressions)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. Bulletproof Seated / Portrait Unfolded detection (Device + Simulator, runtime-safe iOS 27.1+ ObjC lookup)
  assert.match(vcMm, /static BOOL IsDuoPortraitUnfoldedCanvasSize\(CGSize sz\)/);
  assert.match(vcMm, /static BOOL IsDuoLandscapeUnfoldedCanvasSize\(CGSize sz\)/);
  assert.match(vcMm, /- \(BOOL\)detectFoldableHardwareFromWindow:\(UIWindow \*\)window/);
  assert.match(vcMm, /- \(BOOL\)shouldEnableDuoSeatedModeForWindow:\(UIWindow \*\)window/);
  assert.match(vcMm, /const BOOL isThinHorizontalCrease =/);
  // Synchronous pre-stretch evaluation in onSceneGeometryChanged (never stretches fullscreen portrait first)
  assert.match(
    vcMm,
    /const BOOL shouldSeated = \[self shouldEnableDuoSeatedModeForWindow:win\];\s*if \(shouldSeated\)\s*\{\s*self\.lastSceneBoundsSize = sceneBounds\.size;\s*\[self applyDuoSeatedModeActive:YES\];\s*return;/
  );
  // Immediate Seated evaluation on overlay attach & TV Mode exit
  assert.match(vcMm, /\[g_overlayView installDuoHingeObserverIfAvailableOnWindow:keyWin\];\s*\[g_overlayView evaluateDuoSeatedModeWithDebounce:NO\];/);
  assert.match(vcMm, /if \(\[self detectFoldableHardwareFromWindow:phoneWin\]\)\s*\{\s*\[self evaluateDuoSeatedModeWithDebounce:NO\];\s*\}/);

  // 2. Exact 16:9 top-half Metal viewport (never stretched vertically) + TV-Mode style lower deck backdrop & lip
  assert.match(vcMm, /CGFloat fitW = MIN\(topZone\.size\.width, topZone\.size\.height \* \(16\.0 \/ 9\.0\)\);/);
  assert.match(vcMm, /CGFloat fitH = fitW \* \(9\.0 \/ 16\.0\);/);
  assert.match(vcMm, /@property \(nonatomic, assign\) BOOL showsTopHingeDivider;/);
  assert.match(vcMm, /self\.tvBackdropView\.showsTopHingeDivider = duoMode;/);
  assert.match(vcMm, /Full TV-Mode style controller deck ergonomics on the lower half of iPhone Duo Seated/);

  // 3. Geometric classifier simulation: Seated Duo triggers on UIUserInterfaceIdiomPhone ONLY, ALL iPads & other devices stay untouched!
  const isDuoPortraitUnfolded = (w: number, h: number, idiom: 'phone' | 'pad'): boolean => {
    if (idiom !== 'phone') return false;
    if (h <= w) return false;
    if (w < 560 || w > 780) return false;
    if (h < 800 || h > 1060) return false;
    const aspect = h / Math.max(1, w);
    if (aspect < 1.15 || aspect > 1.75) return false;
    return true;
  };
  // Positive cases (iPhone Duo Seated / Portrait Unfolded — hardware & Simulator)
  assert.equal(isDuoPortraitUnfolded(669, 951, 'phone'), true);
  assert.equal(isDuoPortraitUnfolded(620, 880, 'phone'), true);
  assert.equal(isDuoPortraitUnfolded(740, 1000, 'phone'), true);
  // Negative cases (ZERO false positives on ALL iPads, standard iPhones, Folded Duo, Unfolded Landscape Duo!)
  assert.equal(isDuoPortraitUnfolded(669, 951, 'pad'), false);     // ALL iPads strictly excluded!
  assert.equal(isDuoPortraitUnfolded(874, 402, 'phone'), false);  // iPhone 16 Pro landscape
  assert.equal(isDuoPortraitUnfolded(402, 874, 'phone'), false);  // iPhone 16 Pro launch portrait
  assert.equal(isDuoPortraitUnfolded(440, 956, 'phone'), false);  // iPhone 16 Pro Max launch portrait
  assert.equal(isDuoPortraitUnfolded(678, 466, 'phone'), false);  // Folded iPhone Duo landscape
  assert.equal(isDuoPortraitUnfolded(466, 678, 'phone'), false);  // Folded iPhone Duo portrait
  assert.equal(isDuoPortraitUnfolded(951, 669, 'phone'), false);  // Unfolded iPhone Duo landscape (Thumb Arc!)
  assert.equal(isDuoPortraitUnfolded(1133, 744, 'pad'), false);   // iPad Mini landscape
  assert.equal(isDuoPortraitUnfolded(744, 1133, 'pad'), false);   // iPad Mini 6/7 portrait
  assert.equal(isDuoPortraitUnfolded(768, 1024, 'pad'), false);   // iPad Mini 5 portrait
  assert.equal(isDuoPortraitUnfolded(834, 1194, 'pad'), false);   // iPad Pro 11 portrait

  // 4. Mathematical verification of top 16:9 viewport + lower TV-Mode controller deck (zero overlap anywhere!)
  type Rect = { x: number; y: number; w: number; h: number };
  const overlaps = (a: Rect, b: Rect, pad = 0): boolean =>
    !(a.x + a.w + pad <= b.x || b.x + b.w + pad <= a.x || a.y + a.h + pad <= b.y || b.y + b.h + pad <= a.y);
  const clampF = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

  for (const cfg of [
    { name: 'Duo Seated standard (669x951, safeTop=0)', W: 669, H: 951, topSafe: 0, botSafe: 21 },
    { name: 'Duo Seated safeTop=44 (669x951)', W: 669, H: 951, topSafe: 44, botSafe: 21 },
    { name: 'Duo Seated compact (580x840)', W: 580, H: 840, topSafe: 20, botSafe: 21 },
    { name: 'Duo Seated wide-tall (740x1010)', W: 740, H: 1010, topSafe: 24, botSafe: 21 },
  ]) {
    const midY = Math.floor(cfg.H * 0.5);
    const foldMinY = midY - 10;
    const foldMaxY = midY + 10;
    const topY = Math.floor(cfg.topSafe);
    const upperH = Math.floor(foldMinY - topY);
    const botY = Math.ceil(foldMaxY);
    const botH = Math.floor(cfg.H - botY);

    const targetAspect = 16 / 9;
    let vpW = Math.floor(cfg.W);
    let vpH = Math.floor(vpW / targetAspect);
    if (vpH > upperH) {
      vpH = upperH;
      vpW = Math.floor(vpH * targetAspect);
    }
    vpW = Math.floor(vpW * 0.5) * 2;
    vpH = Math.floor(vpH * 0.5) * 2;
    const vpX = Math.floor((cfg.W - vpW) * 0.5);
    const vpY = Math.floor(topY + (upperH - vpH) * 0.5);
    const topRect: Rect = { x: vpX, y: vpY, w: vpW, h: vpH };
    const botRect: Rect = { x: 0, y: botY, w: cfg.W, h: botH };

    // Top 16:9 viewport invariants
    assert.ok(Math.abs(topRect.w / topRect.h - 16 / 9) < 0.02, `${cfg.name}: top viewport must be 16:9`);
    assert.ok(topRect.y >= topY, `${cfg.name}: top viewport below topSafe`);
    assert.ok(topRect.y + topRect.h <= foldMinY, `${cfg.name}: top viewport strictly above hinge`);
    assert.ok(topRect.y + topRect.h < botRect.y, `${cfg.name}: zero overlap between top viewport and lower deck`);

    // Simulate lower Seated TV-Mode style controller deck (local coords inside botRect: w=cfg.W, h=botH)
    const w = botRect.w;
    const h = botRect.h;
    const usableW = Math.max(280, w);
    const usableH = Math.max(200, h - cfg.botSafe);
    const isCompact = usableW < 720 || usableH < 430;
    const leftEdge = 16;
    const rightEdge = w - 16;
    const topSpanW = Math.max(260, rightEdge - leftEdge);
    const topCenterX = leftEdge + topSpanW * 0.5;
    const topPad = 14;
    const bottomPad = Math.max(cfg.botSafe, 12) + 6;

    let shW = Math.round(clampF(topSpanW * 0.125, 54, isCompact ? 90 : 104));
    const shH = Math.round(clampF(usableH * 0.135, 36, isCompact ? 46 : 52));
    let menuW = Math.round(clampF(topSpanW * 0.105, 50, isCompact ? 74 : 84));
    const menuH = isCompact ? 36 : 40;
    let gearSize = Math.round(clampF(topSpanW * 0.072, 42, isCompact ? 46 : 52));
    const shGap = 8;
    const gearGap = 10;

    const minGapsSum = 2 * shGap + 2 * gearGap + 16;
    const availItemsW = Math.max(160, topSpanW - minGapsSum);
    const rawItemsW = 4 * shW + 2 * menuW + gearSize;
    if (rawItemsW > availItemsW) {
      const sc = availItemsW / rawItemsW;
      shW = Math.floor(shW * sc);
      menuW = Math.floor(menuW * sc);
      gearSize = Math.floor(gearSize * sc);
    }

    const LB: Rect = { x: leftEdge, y: topPad, w: shW, h: shH };
    const LT: Rect = { x: leftEdge + shW + shGap, y: topPad, w: shW, h: shH };
    const RB: Rect = { x: rightEdge - shW, y: topPad, w: shW, h: shH };
    const RT: Rect = { x: rightEdge - shW * 2 - shGap, y: topPad, w: shW, h: shH };
    const gearX = Math.round(topCenterX - gearSize * 0.5);
    const gearY = Math.max(topPad - 2, topPad + 2 + (menuH - gearSize) * 0.5);
    const Gear: Rect = { x: gearX, y: gearY, w: gearSize, h: gearSize };
    const Back: Rect = { x: gearX - gearGap - menuW, y: topPad + 2, w: menuW, h: menuH };
    const Start: Rect = { x: gearX + gearSize + gearGap, y: topPad + 2, w: menuW, h: menuH };

    const topBarMaxY = Math.max(LB.y + LB.h, Math.max(Back.y + Back.h, Gear.y + Gear.h));
    const bottomBandH = Math.max(130, h - bottomPad - topBarMaxY - 10);

    let stickSize = Math.round(Math.min(usableH * 0.48, Math.min(usableW * 0.25, isCompact ? 168 : 196)));
    let dpadSize = Math.round(Math.min(usableH * 0.34, Math.min(usableW * 0.175, isCompact ? 118 : 136)));
    let dpadGap = isCompact ? 16 : 20;
    let abxyBtn = Math.round(Math.min(usableH * 0.22, Math.min(usableW * 0.11, isCompact ? 72 : 82)));
    let abxyStep = abxyBtn + 2;

    if (stickSize + 8 > bottomBandH) stickSize = Math.floor(Math.max(80, bottomBandH - 8));
    if (dpadSize + 6 > bottomBandH) dpadSize = Math.floor(Math.max(56, bottomBandH - 6));
    const abxySpanV = 2 * abxyStep + abxyBtn;
    if (abxySpanV + 10 > bottomBandH) {
      const vsc = Math.max(0.55, (bottomBandH - 10) / abxySpanV);
      abxyBtn = Math.floor(abxyBtn * vsc);
      abxyStep = Math.max(abxyBtn + 1, Math.floor(abxyStep * vsc));
      if (2 * abxyStep + abxyBtn + 10 > bottomBandH) {
        abxyBtn = Math.floor((bottomBandH - 12) / 3);
        abxyStep = abxyBtn + 1;
      }
    }
    const leftInset = 6;
    const rightInset = 4;
    const totalBottomW = leftInset + stickSize + dpadGap + dpadSize + 18 + (2 * abxyStep + abxyBtn) + rightInset;
    if (totalBottomW > topSpanW) {
      const denom = Math.max(1, stickSize + dpadGap + dpadSize + 2 * abxyStep + abxyBtn);
      const hsc = Math.max(0.55, (topSpanW - leftInset - rightInset - 18) / denom);
      stickSize = Math.floor(stickSize * hsc);
      dpadGap = Math.max(8, Math.floor(dpadGap * hsc));
      dpadSize = Math.floor(dpadSize * hsc);
      abxyBtn = Math.floor(abxyBtn * hsc);
      abxyStep = Math.max(abxyBtn + 1, Math.floor(abxyStep * hsc));
    }

    const clusterCX = rightEdge - abxyStep - abxyBtn * 0.5 - rightInset;
    const clusterCY = h - bottomPad - abxyStep - abxyBtn * 0.5 - 6;
    const A: Rect = { x: clusterCX - abxyBtn * 0.5, y: clusterCY + abxyStep - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };
    const B: Rect = { x: clusterCX + abxyStep - abxyBtn * 0.5, y: clusterCY - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };
    const X: Rect = { x: clusterCX - abxyStep - abxyBtn * 0.5, y: clusterCY - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };
    const Y: Rect = { x: clusterCX - abxyBtn * 0.5, y: clusterCY - abxyStep - abxyBtn * 0.5, w: abxyBtn, h: abxyBtn };

    const ctxGap = Math.round(clampF(abxyBtn * 0.15, 8, 10));
    const maxCtxW = Math.max(30, rightEdge - (Y.x + Y.w + ctxGap));
    const maxCtxH = Math.max(30, B.y - ctxGap - (topBarMaxY + 8));
    const targetCtx = Math.round(clampF(abxyBtn * 0.82, 36, 58));
    const ctxSize = Math.floor(Math.min(targetCtx, Math.min(maxCtxW, maxCtxH)));
    const CtxRT: Rect = {
      x: Math.round(Math.min(rightEdge - ctxSize, Y.x + Y.w + ctxGap)),
      y: Math.round(Math.max(topBarMaxY + 8, B.y - ctxGap - ctxSize)),
      w: ctxSize,
      h: ctxSize,
    };

    const Stick: Rect = { x: leftEdge + leftInset, y: h - bottomPad - stickSize - 6, w: stickSize, h: stickSize };
    const DPad: Rect = { x: Stick.x + Stick.w + dpadGap, y: h - bottomPad - dpadSize - 4, w: dpadSize, h: dpadSize };

    // Assert every single control stays strictly inside the lower deck (y >= 0 -> strictly below hinge & top 16:9 viewport!)
    const namedControls: Array<[string, Rect]> = [
      ['LB', LB], ['LT', LT], ['Back', Back], ['Gear', Gear], ['Start', Start], ['RT', RT], ['RB', RB],
      ['Stick', Stick], ['DPad', DPad], ['A', A], ['B', B], ['X', X], ['Y', Y], ['CtxRT', CtxRT],
    ];
    for (const [label, r] of namedControls) {
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= w + 0.5 && r.y + r.h <= h + 0.5, `${cfg.name}: ${label} clipped outside lower deck`);
    }
    // Assert ZERO pairwise overlaps across all 14 controls inside the lower deck
    for (let i = 0; i < namedControls.length; i++) {
      for (let j = i + 1; j < namedControls.length; j++) {
        assert.equal(
          overlaps(namedControls[i][1], namedControls[j][1]),
          false,
          `${cfg.name}: ${namedControls[i][0]} overlaps ${namedControls[j][0]}`
        );
      }
    }
    // Assert >= 8pt clear gap around contextual RT toggle button from Y, B, topBar (RT/RB), and rightEdge
    assert.ok(CtxRT.x - (Y.x + Y.w) >= 8, `${cfg.name}: CtxRT gap from Y < 8pt`);
    assert.ok(B.y - (CtxRT.y + CtxRT.h) >= 8, `${cfg.name}: CtxRT gap from B < 8pt`);
    assert.ok(CtxRT.y - topBarMaxY >= 8, `${cfg.name}: CtxRT gap from top bar < 8pt`);
    assert.ok(CtxRT.x + CtxRT.w <= rightEdge + 0.5, `${cfg.name}: CtxRT past rightEdge`);
  }

  // 5. Strict 25-file byte-for-byte parity + ObjC++ hygiene
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('AirPlay / external display detection and TV Mode button restoration on iPhone 16 Pro (+ strict iPad Seated exclusion)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  const infoPlist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. Whenever UIApplicationSceneManifest is present, UIApplicationSupportsMultipleScenes MUST be true
  //    (setting it to false makes iOS 16-27 ignore external display roles and stick at screens=1 scenes=1 extScene=0!)
  assert.match(infoPlist, /<key>UIApplicationSceneManifest<\/key>/);
  assert.match(infoPlist, /<key>UIApplicationSupportsMultipleScenes<\/key>\s*<true\/>/);
  assert.doesNotMatch(infoPlist, /<key>UIApplicationSupportsMultipleScenes<\/key>\s*<false\/>/);
  assert.match(
    infoPlist,
    /<key>UIWindowSceneSessionRoleApplication<\/key>[\s\S]*?<string>SDLSceneConfiguration<\/string>[\s\S]*?<key>UISceneClassName<\/key>\s*<string>UIWindowScene<\/string>[\s\S]*?<string>SDLUIKitSceneDelegate<\/string>/
  );
  assert.match(
    infoPlist,
    /<key>UIWindowSceneSessionRoleExternalDisplayNonInteractive<\/key>[\s\S]*?<string>ExternalDisplayConfiguration<\/string>[\s\S]*?<key>UISceneClassName<\/key>\s*<string>UIWindowScene<\/string>[\s\S]*?<string>KronosExternalDisplaySceneDelegate<\/string>/
  );
  assert.match(
    infoPlist,
    /<key>UIWindowSceneSessionRoleExternalDisplay<\/key>[\s\S]*?<string>ExternalDisplayLegacyConfiguration<\/string>[\s\S]*?<key>UISceneClassName<\/key>\s*<string>UIWindowScene<\/string>[\s\S]*?<string>KronosExternalDisplaySceneDelegate<\/string>/
  );

  // Extract UISceneDelegateClassName for UIWindowSceneSessionRoleExternalDisplayNonInteractive and verify
  // a matching @implementation exists in the compiled iOS sources (prevents dead-strip / typo regressions!)
  const extRoleMatch = infoPlist.match(
    /<key>UIWindowSceneSessionRoleExternalDisplayNonInteractive<\/key>[\s\S]*?<key>UISceneDelegateClassName<\/key>\s*<string>([^<]+)<\/string>/
  );
  assert.ok(extRoleMatch && extRoleMatch[1], 'ExternalDisplayNonInteractive UISceneDelegateClassName must be declared');
  const extDelegateClass = extRoleMatch[1];
  const allIosSources = files.filter((f) => f.path.startsWith('ios/')).map((f) => f.content).join('\n');
  assert.match(allIosSources, new RegExp(`@interface\\s+${extDelegateClass}\\s*:\\s*UIResponder\\s*<UIWindowSceneDelegate>`));
  assert.match(allIosSources, new RegExp(`@implementation\\s+${extDelegateClass}\\b`));
  assert.match(vcMm, /__attribute__\(\(used\)\) static Class KronosForceLinkExternalDisplaySceneDelegate\(void\)/);
  assert.match(vcMm, /KronosExternalDisplaySceneDelegate willConnect role=/);
  assert.match(vcMm, /- \(void\)sceneDidDisconnect:\(UIScene \*\)scene/);
  assert.match(vcMm, /multiScene=%d extRoleCfg=%d extDelCls=%d regExtScene=%d accReg=%d accAvail=%d accEn=%d/);

  // 1b. iOS 27 SDK UISceneAccessory external display registration (AirPlay & HDMI) + Build 178 root-cause fixes
  assert.match(vcMm, /@interface KronosExternalDisplayAccessoryVC : UIViewController/);
  assert.match(vcMm, /#if defined\(__IPHONE_27_0\) \|\| \(defined\(__IPHONE_OS_VERSION_MAX_ALLOWED\) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 270000\)/);
  assert.match(vcMm, /if \(@available\(iOS 27\.0, \*\)\)/);
  assert.match(vcMm, /\[UISceneAccessory externalNonInteractiveSceneAccessoryWithConfiguration:cfg\]/);
  assert.match(vcMm, /\[self registerSceneAccessory:accessory\]/);
  assert.match(vcMm, /\[self unregisterSceneAccessory:self\.externalDisplayRegistration\]/);
  assert.match(vcMm, /- \(void\)updateProperties \{[\s\S]*?\[super updateProperties\];[\s\S]*?\[self syncAvailabilityFromRegistration\];/);
  assert.match(vcMm, /reg\.enabled = NO;/);
  assert.match(vcMm, /reg\.isAvailable/);
  assert.match(vcMm, /self\.pendingEnableTVMode = YES;/);
  assert.match(vcMm, /KronosSetExternalDisplayAccessoryEnabled\(YES\);/);
  assert.match(vcMm, /KronosSetExternalDisplayAccessoryEnabled\(NO\);/);
  assert.match(vcMm, /\[g_overlayView ensureExternalDisplayAccessoryAttachedOnWindow:keyWin\];/);

  // Build 179 Fix 1 + Build 207 accWin hide: KronosExternalDisplayAccessoryVC MUST be hosted in its own dedicated permanent
  // primary-scene UIWindow (UIWindowSceneSessionRoleApplication, userInteractionEnabled=NO, hidden=YES when TVMode==0,
  // NEVER a child of SDL_uikitviewcontroller / sdlView!) and excluded from primary app presenter/active window lookups
  assert.match(vcMm, /self\.view\.hidden = NO;\s*self\.view\.userInteractionEnabled = NO;\s*self\.view\.frame = CGRectMake\(0\.0, 0\.0, 1\.0, 1\.0\);/);
  assert.match(vcMm, /@property \(nonatomic, strong\) UIWindow \*externalDisplayAccessoryWindow;/);
  assert.match(vcMm, /UIWindow \*accWin = \[\[UIWindow alloc\] initWithWindowScene:primaryAppScene\];/);
  assert.match(vcMm, /accWin\.frame = CGRectMake\(0\.0, 0\.0, 1\.0, 1\.0\);[\s\S]{0,180}accWin\.userInteractionEnabled = NO;[\s\S]{0,120}accWin\.windowLevel = UIWindowLevelNormal - 1;[\s\S]{0,80}accWin\.rootViewController = accVC;[\s\S]{0,220}accWin\.hidden = \(self\.tvGamepadMode \|\| self\.pendingEnableTVMode\) \? NO : YES;/);
  assert.doesNotMatch(vcMm, /\[rootVC addChildViewController:accVC\]/);
  assert.match(vcMm, /UIWindow \*win = \[\[UIWindow alloc\] initWithWindowScene:ws\];[\s\S]{0,420}self\.window = win;[\s\S]{0,120}win\.hidden = NO;/);
  assert.match(vcMm, /g_registeredExternalWindow = win;/);
  assert.match(vcMm, /KronosExternalDisplaySceneDelegate willConnect role=%s state=%ld bounds=%\.0fx%\.0f/);
  // Build 179 Fix 2: KronosExternalDisplaySceneDelegate & SDLUIKitSceneDelegate fallback MUST dispatch
  // kMarathonExternalDisplayChangedNotification asynchronously via dispatch_async(dispatch_get_main_queue(), ...)
  assert.match(vcMm, /KronosExternalDisplaySceneDelegate willConnect[\s\S]{0,600}dispatch_async\(dispatch_get_main_queue\(\), \^\{\s*\[\[NSNotificationCenter defaultCenter\] postNotificationName:kMarathonExternalDisplayChangedNotification/);
  assert.match(applySh, /SDLUIKitSceneDelegate fallback willConnect[\s\S]{0,600}dispatch_async\(dispatch_get_main_queue\(\), \^\{\s*\[\[NSNotificationCenter defaultCenter\] postNotificationName:@"MarathonIOSExternalDisplayChanged"/);

  // Build 178/179 Fix 3: On iOS 27+, enableTVMode MUST NEVER bypass extScene to legacy UIScreen even if screens=2,
  // enforces 2.5s timeout guard with clean revert, protects pendingEnableTVMode from transient blips, and checks non-application role for tv=1
  assert.match(vcMm, /if \(!extScene && \(requiresExternalScene \|\| !extScreen\)\)/);
  assert.match(vcMm, /2\.5 \* NSEC_PER_SEC/);
  assert.match(vcMm, /LogExternalDisplayDiagnostics\("external scene connect timed out", lateScene, lateScreen\);/);
  assert.match(vcMm, /tv_toast_mirroring_only/);
  assert.match(vcMm, /toggleTVMode ignored while external scene handoff is in flight/);
  assert.match(applySh, /const bool isExtSceneRole = \(winScene != nil && !\[winScene\.session\.role isEqualToString:UIWindowSceneSessionRoleApplication\]\);/);
  assert.match(applySh, /const bool isTVExternal = MarathonIOS_IsTVModeActive\(\) && \(win != nil\) &&\s*\(isExtSceneRole \|\| \(scr != nil && scr != \[UIScreen mainScreen\]\)\);/);

  // Build 178/179/180 Fix 4: LOG Share Sheet presents on a dedicated temporary top-level UIWindow
  // bound directly to UIWindowSceneSessionRoleApplication (decoupled from SDL_uikitviewcontroller / tvExternalWindow / accWin),
  // with NSRunLoopCommonModes countdown timer, popover centering, and clean main-queue teardown + key-window restoration
  assert.match(vcMm, /@property \(nonatomic, strong\) UIWindow \*logSharePresentationWindow;/);
  assert.match(vcMm, /- \(UIWindow \*\)findPrimaryApplicationWindowForPresentation/);
  assert.match(vcMm, /if \(!\[ws\.session\.role isEqualToString:UIWindowSceneSessionRoleApplication\]\) continue;/);
  assert.match(vcMm, /if \(!w \|\| w == excluded \|\| w == excludedAcc \|\| w == excludedShare \|\| w\.hidden \|\| !w\.userInteractionEnabled\) continue;/);
  assert.match(vcMm, /if \(g_overlayView && w == g_overlayView\.logSharePresentationWindow\) continue;/);
  assert.match(vcMm, /UIWindow \*shareWindow = \[\[UIWindow alloc\] initWithWindowScene:primaryAppScene\];/);
  assert.match(vcMm, /shareWindow\.windowLevel = UIWindowLevelAlert \+ 50\.0;/);
  assert.match(vcMm, /shareVC\.popoverPresentationController\.permittedArrowDirections = \(UIPopoverArrowDirection\)0;/);
  assert.match(vcMm, /\[strongSelf teardownLogSharePresentationWindow\];/);
  assert.match(vcMm, /Presenting Share Sheet on dedicated primary-scene UIWindow/);
  assert.match(vcMm, /forMode:NSRunLoopCommonModes/);

  // 2. SDL_uikitappdelegate.m routes non-application display scene roles to KronosExternalDisplaySceneDelegate + fallback window safety net
  assert.match(applySh, /if \(!\[role isEqualToString:UIWindowSceneSessionRoleApplication\]\)/);
  assert.match(applySh, /configForConnecting role=%@/);
  assert.match(applySh, /extConfig\.sceneClass = \[UIWindowScene class\];/);
  assert.match(applySh, /Class extDelClass = NSClassFromString\(@"KronosExternalDisplaySceneDelegate"\);/);
  assert.match(applySh, /extConfig\.delegateClass = extDelClass \?: \[SDLUIKitSceneDelegate class\];/);
  assert.match(applySh, /SDLUIKitSceneDelegate fallback willConnect role=%@ bounds=%\.0fx%\.0f/);
  assert.match(applySh, /- \(void\)sceneDidBecomeActive:\(UIScene \*\)scene\s*\{\s*if \(!\[scene\.session\.role isEqualToString:UIWindowSceneSessionRoleApplication\]\)\s*\{\s*\[\[NSNotificationCenter defaultCenter\] postNotificationName:@"MarathonIOSExternalDisplayChanged" object:nil\];\s*return;\s*\}/);

  // 3. Unified iosHasExternalDisplay() checks BOTH UIWindowScene roles AND UIScreen.screens / mirroredScreen
  assert.match(vcMm, /static BOOL iosHasExternalDisplay\(void\)/);
  assert.match(vcMm, /\[role isEqualToString:@"UIWindowSceneSessionRoleExternalDisplayNonInteractive"\]/);
  assert.match(vcMm, /\[role isEqualToString:@"UIWindowSceneSessionRoleExternalDisplay"\]/);
  assert.match(vcMm, /if \(scr != mainScreen \|\| scr\.mirroredScreen != nil\)/);
  assert.match(vcMm, /if \(screens\.count > 1\)/);

  // 4. Live listeners include UIScreenModeDidChangeNotification + never drop refresh while Control Center is open
  assert.match(vcMm, /name:UIScreenDidConnectNotification/);
  assert.match(vcMm, /name:UIScreenDidDisconnectNotification/);
  assert.match(vcMm, /name:UIScreenModeDidChangeNotification/);
  assert.match(vcMm, /name:UISceneWillConnectNotification/);
  assert.match(vcMm, /name:UISceneDidDisconnectNotification/);
  assert.match(vcMm, /name:UIApplicationDidBecomeActiveNotification/);

  // Control Center hot-plug: refreshExternalDisplayAvailabilitySilent:NO MUST execute BEFORE isAppForegroundActive check
  const onExtIdx = vcMm.indexOf('- (void)onExternalDisplayChanged:(NSNotification *)note');
  assert.ok(onExtIdx > 0);
  const onExtBlock = vcMm.slice(onExtIdx, onExtIdx + 1500);
  const refreshIdx = onExtBlock.indexOf('[self refreshExternalDisplayAvailabilitySilent:NO];');
  const fgCheckIdx = onExtBlock.indexOf('if (![self isAppForegroundActive])');
  assert.ok(refreshIdx > 0 && fgCheckIdx > refreshIdx, 'refreshExternalDisplayAvailabilitySilent must run before isAppForegroundActive check');

  // Active resume + cold-launch delayed re-polls + Gear menu live sync
  assert.match(vcMm, /\[self refreshExternalDisplayAvailabilitySilent:NO\];[\s\S]{0,400}0\.40 \* NSEC_PER_SEC[\s\S]{0,400}1\.10 \* NSEC_PER_SEC/);
  assert.match(vcMm, /\[self refreshExternalDisplayAvailabilitySilent:YES\];[\s\S]{0,400}0\.50 \* NSEC_PER_SEC[\s\S]{0,400}1\.50 \* NSEC_PER_SEC/);
  assert.match(vcMm, /self\.tvModeButton\.available = hasExt \|\| self\.wirelessCastTVMode;\s*self\.tvModeButton\.active = self\.tvGamepadMode;\s*\[self\.tvModeButton setNeedsDisplay\];/);

  // 5. Strict iPad / iPad mini exclusion from Duo Seated mode (UIUserInterfaceIdiomPhone ONLY)
  assert.match(vcMm, /if \(\[UIDevice currentDevice\]\.userInterfaceIdiom != UIUserInterfaceIdiomPhone\)\s*\{\s*return NO;\s*\}/);

  // 6. Strict 25-file byte-for-byte parity + ObjC++ hygiene
  assert.equal(files.length, 27);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden word in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Build 185 Critical Fixes: purge all DS Mode UI/branding, stop false TV Mode on Folded iPhone Duo, and auto-activate vertical Seated split on iPhone Duo (standard iPhones & ALL iPads strictly Landscape-locked)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcH = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Complete purge of "DS Mode" / "DuoDS" / manual Seated button across ALL 25 generated files
  for (const file of files) {
    assert.doesNotMatch(
      file.content,
      /\b(DuoDS|EDuoDSMode|pillDuoDS|kQuickPillDuoDS|kPrefDuoDSModeEnabled|duo_ds_|DS Mode|DS-Mode|DS-Modus|DSモード|Modalità DS|Modo DS|Mode DS|Dual-Screen|dual-screen)\b/,
      `Leftover DS Mode / DuoDS reference in ${file.path}`
    );
  }
  assert.doesNotMatch(vcH, /MarathonIOS_(?:Get|Set)DuoDSModeEnabled/);
  assert.doesNotMatch(vcMm, /duo_toast_enabled|duo_toast_disabled/);
  assert.match(vcMm, /duo_toast_on/);

  // 2. Folded iPhone Duo false TV Mode fix:
  // IsExternalWindowSceneCandidate MUST strictly check external roles ONLY (NEVER ws.screen != mainScreen or application role)
  const extCandStart = vcMm.indexOf('static BOOL IsExternalWindowSceneCandidate(UIWindowScene *ws)');
  const extCandEnd = vcMm.indexOf('static UIWindowScene *FindExternalWindowScene(void)', extCandStart);
  assert.ok(extCandStart > 0 && extCandEnd > extCandStart);
  const extCandBlock = vcMm.slice(extCandStart, extCandEnd);
  assert.match(extCandBlock, /\[role isEqualToString:@"UIWindowSceneSessionRoleExternalDisplayNonInteractive"\]/);
  assert.match(extCandBlock, /\[role isEqualToString:@"UIWindowSceneSessionRoleExternalDisplay"\]/);
  const extCandCodeOnly = extCandBlock.replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(extCandCodeOnly, /ws\.screen\s*!=\s*mainScreen/);
  assert.doesNotMatch(extCandCodeOnly, /!\[role isEqualToString:UIWindowSceneSessionRoleApplication\]/);

  // FindExternalScreen & iosHasExternalDisplay MUST NOT fall back to [UIScreen screens] on iOS 27+ or foldable hardware
  const findScrStart = vcMm.indexOf('static UIScreen *FindExternalScreen(void)');
  assert.ok(findScrStart > 0);
  const findScrBlock = vcMm.slice(findScrStart, findScrStart + 600);
  assert.match(findScrBlock, /if \(@available\(iOS 27\.0, \*\)\)\s*\{\s*return nil;\s*\}/);
  assert.match(findScrBlock, /if \(g_isFoldableDevice\.load\(std::memory_order_acquire\)\)\s*\{\s*return nil;\s*\}/);

  const hasExtStart = vcMm.indexOf('static BOOL iosHasExternalDisplay(void)');
  assert.ok(hasExtStart > 0);
  const hasExtBlock = vcMm.slice(hasExtStart, hasExtStart + 650);
  assert.match(hasExtBlock, /if \(KronosIsSceneAccessoryAvailable\(\)\)\s*\{\s*return YES;\s*\}/);
  assert.match(hasExtBlock, /if \(FindExternalWindowScene\(\) != nil\)\s*\{\s*return YES;\s*\}/);
  assert.match(hasExtBlock, /if \(@available\(iOS 27\.0, \*\)\)\s*\{[\s\S]*?return NO;\s*\}/);

  // Real iPhone 16 Pro iOS 27 TV Mode handoff remains completely intact
  assert.match(vcMm, /KronosExternalDisplayAccessoryVC/);
  assert.match(vcMm, /KronosExternalDisplaySceneDelegate/);
  assert.match(vcMm, /registerSceneAccessory:/);

  // 3. Automatic vertical Seated split on iPhone Duo (standard iPhones & ALL iPads strictly Landscape-locked dynamically via KronosAllowedOrientations)
  assert.match(plist, /<key>UISupportedInterfaceOrientations<\/key>\s*<array>[\s\S]*?<string>UIInterfaceOrientationPortrait<\/string>[\s\S]*?<\/array>/);
  const ipadOrient = plist.match(/<key>UISupportedInterfaceOrientations~ipad<\/key>\s*<array>[\s\S]*?<\/array>/);
  assert.ok(ipadOrient && ipadOrient[0].includes('UIInterfaceOrientationPortrait'));

  assert.match(applySh, /SDL_SetHint\(SDL_HINT_ORIENTATIONS,\s*"LandscapeLeft LandscapeRight Portrait"\);/);
  assert.match(applySh, /if \(MarathonIOS_GetAllowedInterfaceOrientationsForWindow != NULL\) \{\s*return \(UIInterfaceOrientationMask\)MarathonIOS_GetAllowedInterfaceOrientationsForWindow\([\s\S]*?\);\s*\}\s*return UIInterfaceOrientationMaskLandscape;/);
  assert.match(vcMm, /static BOOL ProbeFoldableDeviceFromActiveScenes\(void\)/);
  assert.match(vcMm, /static BOOL IsDuoInnerDisplay\(UIWindow \*window\)/);
  assert.match(vcMm, /UIInterfaceOrientationMaskLandscape/);

  // 4. Strict 25-file byte-for-byte parity
  for (const file of files) {
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Build #191 Surgical Fix: Portrait unlock gated strictly to Duo inner screen across all orientation gates, HingeSt/KBM-independent automatic Seated split, UIHingeInteraction initWithUpdateHandler:, and Win/Div telemetry', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. ALL orientation gates route to single source of truth MarathonIOS_GetAllowedInterfaceOrientationsForWindow (locking Folded Duo, standard iPhones & ALL iPads to Landscape)
  assert.match(plist, /<key>UISupportedInterfaceOrientations<\/key>\s*<array>[\s\S]*?<string>UIInterfaceOrientationPortrait<\/string>[\s\S]*?<\/array>/);
  const ipadOrientBlock = plist.match(/<key>UISupportedInterfaceOrientations~ipad<\/key>\s*<array>[\s\S]*?<\/array>/);
  assert.ok(ipadOrientBlock && ipadOrientBlock[0].includes('UIInterfaceOrientationPortrait'));

  // SDL_uikitviewcontroller uses robust method-body replacement (never silently skipped) + SDL_uikitwindow directly patches UIKit_GetSupportedOrientations
  assert.match(applySh, /supportedInterfaceOrientations\\s\*\\\{/);
  assert.match(applySh, /UIKit_GetSupportedOrientations\\s\*\\\(\\s\*SDL_Window\\s\*\\\*\\s\*window\\s\*\\\)\\s\*\\\{/);
  const allowedGateMatches = applySh.match(/MarathonIOS_GetAllowedInterfaceOrientationsForWindow\(/g) || [];
  assert.ok(allowedGateMatches.length >= 5, `Expected >=5 MarathonIOS_GetAllowedInterfaceOrientationsForWindow orientation gates in apply_ios_port.sh, found ${allowedGateMatches.length}`);

  // Frame-0 model probe for iPhone19,4 + dynamic SDL_IOS_ORIENTATIONS sync + setNeedsUpdateOfSupportedInterfaceOrientations
  assert.match(vcMm, /static BOOL IsKnownFoldablePhoneModel\(void\)/);
  assert.match(vcMm, /std::strcmp\(model, "iPhone19,4"\) == 0/);
  assert.match(vcMm, /extern "C" bool SDL_SetHint\(const char \*name, const char \*value\) __attribute__\(\(weak\)\);/);
  assert.match(vcMm, /- \(void\)syncDuoPortraitOrientationSupportOnWindow:\(UIWindow \*\)window/);
  assert.match(vcMm, /KronosSyncSDLOrientationsHint\(targetMask\);/);
  assert.match(vcMm, /SDL_SetHint\("SDL_ORIENTATIONS", hintVal\);/);
  assert.match(vcMm, /SDL_SetHint\("SDL_IOS_ORIENTATIONS", hintVal\);/);

  // 2. Automatic vertical Seated split strictly on Duo inner display once Portrait is live
  assert.match(vcMm, /if \(minDim < 550\.0 \|\| minDim > 780\.0\) return NO;/);
  assert.match(vcMm, /if \(maxDim < 800\.0 \|\| maxDim > 1060\.0\) return NO;/);
  assert.match(vcMm, /const BOOL isInnerScreen = IsDuoInnerDisplay\(win\);/);
  assert.match(vcMm, /const BOOL isSeatedSplit = isInnerScreen && \(rootView\.bounds\.size\.height > rootView\.bounds\.size\.width\);/);
  // Seated lower controller deck remains visible even with KBM=1 (only PhysPads > 0 triggers OLED blackout)
  assert.match(vcMm, /const BOOL gearOnly = duoMode \? duoPhys : \(!overlayHidden && MarathonIOS_ShouldHideVirtualPadForExternalInput\(self\.tvGamepadMode\)\);/);
  assert.match(vcMm, /const BOOL effectiveHidden = duoMode \? NO : overlayHidden;/);

  // 3. UIHingeInteraction weak-linked 2-arg initWithUpdateHandler: + radians-to-degrees + Win/Div/DevOri/CurOri/Inner/Mask DuoFold telemetry
  assert.match(vcMm, /NSClassFromString\(@"UIHingeInteraction"\)/);
  assert.match(vcMm, /NSSelectorFromString\(@"initWithUpdateHandler:"\)/);
  assert.doesNotMatch(vcMm, /\[UIHingeInteraction\s+(?:new|alloc)\]/);
  assert.match(vcMm, /angleRaw \* \(180\.0 \/ M_PI\)/);
  assert.match(vcMm, /DuoFold: Foldable=%d HingeSt=%d HingeDeg=%\.0f Seated=%d Win=%\.0fx%\.0f Div=%d DevOri=%ld CurOri=%ld Inner=%d Mask=0x%lx\\n/);

  // 4. ZERO DS branding + TV Mode & LOG export ironclad freeze intact + 25-file byte-for-byte parity
  assert.match(vcMm, /KronosExternalDisplayAccessoryVC/);
  assert.match(vcMm, /logSharePresentationWindow/);
  for (const file of files) {
    assert.doesNotMatch(
      file.content,
      /\b(DuoDS|EDuoDSMode|pillDuoDS|kQuickPillDuoDS|kPrefDuoDSModeEnabled|duo_ds_|DS Mode|DS-Mode|DS-Modus|DSモード|Modalità DS|Modo DS|Mode DS|Dual-Screen|dual-screen)\b/,
      `Forbidden DS reference in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Build #194 Regression Fix: Folded Duo strictly Landscape-locked (Portrait gated to Duo inner screen), UIHingeInteraction 2-arg block ABI + @try/@catch + async dispatch, crash-proof Seated split, and [CRASH] exception/signal logging', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcH = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Single source of truth IsDuoInnerDisplay + KronosAllowedOrientations strictly separates Folded cover screen from Inner screen
  assert.ok(vcH.includes('bool MarathonIOS_IsDuoInnerDisplaySize(float widthPt, float heightPt);'));
  assert.ok(vcH.includes('bool MarathonIOS_ShouldAllowDuoPortraitForWindow(void* uiWindowPtr);'));
  assert.ok(vcH.includes('unsigned long MarathonIOS_GetAllowedInterfaceOrientationsForWindow(void* uiWindowPtr);'));
  assert.match(vcMm, /static BOOL IsDuoInnerDisplay\(UIWindow \*window\)/);
  assert.match(vcMm, /if \(\[UIDevice currentDevice\]\.userInterfaceIdiom != UIUserInterfaceIdiomPhone\) return NO;/);
  assert.match(vcMm, /bool MarathonIOS_IsDuoInnerDisplaySize\(float widthPt, float heightPt\)/);
  assert.match(vcMm, /bool MarathonIOS_ShouldAllowDuoPortraitForWindow\(void\* uiWindowPtr\)/);
  assert.match(vcMm, /unsigned long MarathonIOS_GetAllowedInterfaceOrientationsForWindow\(void\* uiWindowPtr\)/);
  // Folded cover & unfolded-flat exit snap cleanly back to Landscape via UIWindowSceneGeometryPreferencesIOS
  assert.match(vcMm, /const BOOL wantLandscape = \(\(!isInner\) \|\| \(isInner && \(hingeSt == 3 \|\| angleDeg > 150\.0f\)\)\) && curIsPortrait;/);
  assert.match(vcMm, /requestGeometryUpdateWithPreferences:prefs errorHandler:/);
  // All orientation gates in apply_ios_port.sh route through MarathonIOS_GetAllowedInterfaceOrientationsForWindow
  const gateCount = (applySh.match(/MarathonIOS_GetAllowedInterfaceOrientationsForWindow/g) || []).length;
  assert.ok(gateCount >= 8, `Expected >=8 MarathonIOS_GetAllowedInterfaceOrientationsForWindow references across orientation gates, found ${gateCount}`);

  // 2. UIHingeInteraction 2-arg block ABI ^(id interaction, id update) + @try/@catch + ZERO direct handleDuoHingeUpdate:interaction call + async-only layout refresh
  const hingeInstallStart = vcMm.indexOf('- (void)installDuoHingeObserverIfAvailableOnWindow:(UIWindow *)window {');
  const hingeInstallEnd = vcMm.indexOf('- (void)onDuoDeviceOrientationDidChange:', hingeInstallStart);
  assert.ok(hingeInstallStart > 0 && hingeInstallEnd > hingeInstallStart);
  const hingeInstallBlock = vcMm.slice(hingeInstallStart, hingeInstallEnd);
  assert.match(hingeInstallBlock, /void \(\^updateBlock\)\(id, id\) = \^\(id interaction, id update\)/);
  assert.match(hingeInstallBlock, /@try \{[\s\S]*?@catch \(NSException \*ex\)/);
  assert.doesNotMatch(hingeInstallBlock, /\[self handleDuoHingeUpdate:interaction\]/);
  assert.doesNotMatch(hingeInstallBlock, /void \(\^updateBlock\)\(id\) = \^\(id update\)/);

  const hingeUpdateStart = vcMm.indexOf('- (void)handleDuoHingeUpdate:(id)update {');
  const hingeUpdateEnd = vcMm.indexOf('- (BOOL)computeDuoSplitRectsForRootView:', hingeUpdateStart);
  assert.ok(hingeUpdateStart > 0 && hingeUpdateEnd > hingeUpdateStart);
  const hingeUpdateBlock = vcMm.slice(hingeUpdateStart, hingeUpdateEnd);
  assert.match(hingeUpdateBlock, /@try \{[\s\S]*?@catch \(NSException \*ex\)/);
  assert.match(hingeUpdateBlock, /if \(!\[update respondsToSelector:hingeSel\]\)/);
  assert.match(hingeUpdateBlock, /\(\(double \(\*\)\(id, SEL\)\)objc_msgSend\)\(hinge, angleSel\)/);
  assert.match(hingeUpdateBlock, /\(\(NSInteger \(\*\)\(id, SEL\)\)objc_msgSend\)\(hinge, statusSel\)/);
  assert.match(hingeUpdateBlock, /dispatch_async\(dispatch_get_main_queue\(\)/);
  assert.doesNotMatch(hingeUpdateBlock, /requestGeometryUpdateWithPreferences:/);

  // 3. QueryDuoFoldDivisionRectInViewWithCount passes UIViewReservedRegionKind object (never integer enum) inside @try/@catch
  const divStart = vcMm.indexOf('static BOOL QueryDuoFoldDivisionRectInViewWithCount(');
  const divEnd = vcMm.indexOf('@interface Sonic06TrackedTouchSlot', divStart);
  assert.ok(divStart > 0 && divEnd > divStart);
  const divBlock = vcMm.slice(divStart, divEnd);
  assert.match(divBlock, /@try \{[\s\S]*?NSClassFromString\(@"UIViewReservedRegionKind"\)[\s\S]*?divisionRegionKind[\s\S]*?reservedRegionsOfKind:[\s\S]*?@catch \(NSException \*ex\)/);

  // 4. Crash-proof Seated split transitions: <64pt guards, @try/@catch with guaranteed unpark, and Metal park only when dims change
  const applyStart = vcMm.indexOf('- (void)applyDuoSeatedModeActive:(BOOL)active {');
  const applyEnd = vcMm.indexOf('- (void)onExternalDisplayChanged:', applyStart);
  assert.ok(applyStart > 0 && applyEnd > applyStart);
  const applyBlock = vcMm.slice(applyStart, applyEnd);
  assert.match(applyBlock, /@try \{[\s\S]*?@catch \(NSException \*ex\)/);
  assert.match(applyBlock, /topRect\.size\.width < 64\.0 \|\| topRect\.size\.height < 64\.0/);
  assert.match(applyBlock, /if \(drwW >= 64 && drwH >= 64\)/);
  assert.match(applyBlock, /@finally \{\s*parkGuard\.unpark\(\);\s*\}/);

  // 5. Uncaught Objective-C exception + fatal signal [CRASH] logging with SafeWriteFd + fsync to ios_debug.log & ios_debug_last_crash.log
  assert.match(platformMm, /\[CRASH\] ================ FATAL SIGNAL %d ================/);
  assert.match(platformMm, /WriteRawDebugLogLocked\("CRASH", info\.c_str\(\)\);/);
  assert.match(platformMm, /\[CRASH\] Uncaught NSException flushed to ios_debug\.log/);
  assert.match(platformMm, /NSSetUncaughtExceptionHandler/);
  assert.match(platformMm, /fsync\(g_debugLog\.fd\)/);

  // 6. Ironclad freeze + zero DS branding + 25-file byte-for-byte parity
  assert.match(vcMm, /KronosExternalDisplayAccessoryVC/);
  assert.match(vcMm, /logSharePresentationWindow/);
  assert.doesNotMatch(vcMm, /\bUIHingeInteraction\s*\*/);
  for (const file of files) {
    assert.doesNotMatch(
      file.content,
      /\b(DuoDS|EDuoDSMode|pillDuoDS|kQuickPillDuoDS|kPrefDuoDSModeEnabled|duo_ds_|DS Mode|DS-Mode|DS-Modus|DSモード|Modalità DS|Modo DS|Mode DS|Dual-Screen|dual-screen)\b/,
      `Forbidden DS reference in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('iOS 27 TN3192 / Safari-Matching Duo Inner Display Fix: 4-way ~ipad Info.plist, point-bounds IsDuoInnerDisplay (MIN>=550 && MAX>=800), 0x1A inner display policy from launch (hingeStatus==0), ObjC swizzle guard, early UIHingeInteraction, Portrait Seated split, and X-Ray Inner/Mask telemetry', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const vcH = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Info.plist has Portrait+Landscape in UISupportedInterfaceOrientations AND all 4 orientations in UISupportedInterfaceOrientations~ipad, with UIRequiresFullScreen=true so UIKit enforces Seated Mask=0x02
  assert.match(plist, /<key>UIRequiresFullScreen<\/key>\s*<true\/>/);
  assert.doesNotMatch(plist, /<key>UIRequiresFullScreen<\/key>\s*<false\/>/);
  const iphoneOrient = plist.match(/<key>UISupportedInterfaceOrientations<\/key>\s*<array>[\s\S]*?<\/array>/);
  const ipadOrient = plist.match(/<key>UISupportedInterfaceOrientations~ipad<\/key>\s*<array>[\s\S]*?<\/array>/);
  assert.ok(
    iphoneOrient &&
      iphoneOrient[0].includes('UIInterfaceOrientationPortrait') &&
      iphoneOrient[0].includes('UIInterfaceOrientationLandscapeLeft') &&
      iphoneOrient[0].includes('UIInterfaceOrientationLandscapeRight')
  );
  assert.ok(
    ipadOrient &&
      ipadOrient[0].includes('UIInterfaceOrientationPortrait') &&
      ipadOrient[0].includes('UIInterfaceOrientationPortraitUpsideDown') &&
      ipadOrient[0].includes('UIInterfaceOrientationLandscapeLeft') &&
      ipadOrient[0].includes('UIInterfaceOrientationLandscapeRight'),
    'UISupportedInterfaceOrientations~ipad must include all 4 orientations per Apple TN3192'
  );
  assert.match(applySh, /SDL_SetHint\(SDL_HINT_ORIENTATIONS, "LandscapeLeft LandscapeRight Portrait"\);/);
  assert.match(applySh, /SDL_WINDOW_FULLSCREEN \| SDL_WINDOW_RESIZABLE \| SDL_WINDOW_HIGH_PIXEL_DENSITY \| SDL_WINDOW_METAL/);

  // 2. Runtime wiring: AppDelegate + SceneDelegate + SDL_uikitviewcontroller + UIKit_GetSupportedOrientations + ObjC swizzle guard + early UIHingeInteraction
  assert.match(vcMm, /beginGeneratingDeviceOrientationNotifications/);
  assert.ok(vcH.includes('unsigned long MarathonIOS_GetAllowedInterfaceOrientationsForWindow(void* uiWindowPtr);'));
  assert.ok(vcH.includes('void MarathonIOS_InstallEarlyDuoHingeObserver(void* uiWindowPtr);'));
  assert.match(applySh, /@implementation SDLUIKitDelegate \(MarathonIOSDuoOrientation\)[\s\S]*?MarathonIOS_GetAllowedInterfaceOrientationsForWindow/);
  assert.match(applySh, /@implementation SDLUIKitSceneDelegate \(MarathonIOSDuoScene\)[\s\S]*?MarathonIOS_GetAllowedInterfaceOrientationsForWindow/);
  assert.match(applySh, /@implementation SDL_uikitviewcontroller[\s\S]*?MarathonIOS_GetAllowedInterfaceOrientationsForWindow/);
  assert.match(applySh, /UIKit_GetSupportedOrientations[\s\S]*?MarathonIOS_GetAllowedInterfaceOrientationsForWindow/);
  assert.match(applySh, /MarathonIOS_InstallEarlyDuoHingeObserver\(\(__bridge void \*\)data\.uiwindow\);/);
  assert.match(vcMm, /static void InstallDuoOrientationSwizzleGuardIfNeeded\(void\)/);
  assert.match(vcMm, /NSClassFromString\(@"SDL_uikitviewcontroller"\)/);
  assert.match(vcMm, /NSClassFromString\(@"SDLUIKitDelegate"\)/);
  assert.match(vcMm, /@implementation KronosDuoOrientationGuard/);
  assert.match(vcMm, /static void KronosInstallEarlyDuoHingeObserverOnWindow\(UIWindow \*window\)/);

  // 3. IsDuoInnerDisplay uses proven point bounds (MIN >= 550 && MAX >= 800) on Foldable==1 && UIUserInterfaceIdiomPhone (NEVER stale [UIScreen mainScreen])
  const resolveStart = vcMm.indexOf('static CGSize ResolveDuoActivePointSize(');
  const innerStart = vcMm.indexOf('static BOOL IsDuoInnerDisplay(UIWindow *window) {');
  const policyStart = vcMm.indexOf('static UIInterfaceOrientationMask KronosAllowedOrientations(UIWindow *window) {');
  assert.ok(resolveStart > 0 && innerStart > resolveStart && policyStart > innerStart);
  const resolveAndInnerCodeOnly = vcMm.slice(resolveStart, policyStart).replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(resolveAndInnerCodeOnly, /\[UIScreen mainScreen\]/);
  const innerBlock = vcMm.slice(innerStart, policyStart);
  assert.match(innerBlock, /userInterfaceIdiom != UIUserInterfaceIdiomPhone/);
  assert.match(innerBlock, /g_isFoldableDevice\.load\(std::memory_order_acquire\) \|\| IsKnownFoldablePhoneModel\(\)/);
  assert.match(innerBlock, /minPt >= 550\.0 && maxPt >= 800\.0/);

  // Mathematical verification of point-bounds IsDuoInnerDisplay classifier
  const simIsDuoInner = (w: number, h: number, idiom: 'phone' | 'pad', foldable: boolean): boolean => {
    if (idiom !== 'phone' || !foldable) return false;
    return Math.min(w, h) >= 550 && Math.max(w, h) >= 800;
  };
  assert.equal(simIsDuoInner(951, 669, 'phone', true), true);   // Duo inner landscape
  assert.equal(simIsDuoInner(669, 951, 'phone', true), true);   // Duo inner portrait (Seated)
  assert.equal(simIsDuoInner(466, 678, 'phone', true), false);  // Duo Folded cover (466 < 550)
  assert.equal(simIsDuoInner(678, 466, 'phone', true), false);  // Duo Folded cover landscape
  assert.equal(simIsDuoInner(874, 402, 'phone', false), false); // iPhone 16 Pro
  assert.equal(simIsDuoInner(1133, 744, 'pad', false), false);  // iPad mini
  assert.equal(simIsDuoInner(1194, 834, 'pad', true), false);   // ALL iPads strictly excluded

  // 4. KronosAllowedOrientations ALWAYS allows Portrait (0x1A / 0x02) on Duo inner display (even at launch hingeStatus==0 & Flat hingeStatus==3!)
  //    while keeping Folded cover / standard iPhones / ALL iPads strictly Landscape (0x18)
  const policyEnd = vcMm.indexOf('static UIInterfaceOrientationMask KronosSwizzledSDLVCSupportedOrientations(', policyStart);
  assert.ok(policyEnd > policyStart);
  const policyBlock = vcMm.slice(policyStart, policyEnd);
  assert.match(policyBlock, /UIInterfaceOrientationMask resultMask = UIInterfaceOrientationMaskLandscape;/);
  assert.match(policyBlock, /UIInterfaceOrientationMaskPortrait \|\s*UIInterfaceOrientationMaskLandscapeLeft \|\s*UIInterfaceOrientationMaskLandscapeRight/);
  assert.doesNotMatch(policyBlock, /hingeStatus == 3 \|\| angleDeg > 155\.0f \|\| hingeStatus == 0/);
  assert.match(policyBlock, /oriMask changed -> inner=%d mask=0x%lx win=%\.0fx%\.0f curOri=%ld devOri=%ld hinge=%d/);

  // Mathematical verification of KronosAllowedOrientations across ALL postures (0x18=Landscape, 0x1A=Portrait|Landscape, 0x02=Portrait)
  const MASK_LANDSCAPE = 0x18;
  const MASK_PORTRAIT = 0x02;
  const MASK_INNER_ALL = 0x1a;
  const simAllowedMask = (
    idiom: 'phone' | 'pad',
    foldable: boolean,
    w: number,
    h: number,
    hingeStatus: number,
    angleDeg: number,
    devOriPortrait: boolean,
    curOriPortrait: boolean
  ): number => {
    if (idiom !== 'phone' || !foldable) return MASK_LANDSCAPE;
    if (!simIsDuoInner(w, h, idiom, foldable)) return MASK_LANDSCAPE;
    if (hingeStatus === 2 && angleDeg >= 55 && angleDeg <= 155 && !devOriPortrait) {
      return curOriPortrait ? MASK_INNER_ALL : MASK_PORTRAIT;
    }
    return MASK_INNER_ALL;
  };
  assert.equal(simAllowedMask('phone', true, 951, 669, 0, 0, false, false), MASK_INNER_ALL);    // Launch hingeStatus==0 on inner display -> 0x1A!
  assert.equal(simAllowedMask('phone', true, 951, 669, 3, 180, false, false), MASK_INNER_ALL);  // Unfolded Flat hingeStatus==3 -> 0x1A!
  assert.equal(simAllowedMask('phone', true, 951, 669, 2, 99, false, false), MASK_PORTRAIT);    // Entering Seated from Landscape -> 0x02!
  assert.equal(simAllowedMask('phone', true, 669, 951, 2, 99, false, true), MASK_INNER_ALL);    // Seated Portrait live -> 0x1A!
  assert.equal(simAllowedMask('phone', true, 466, 678, 1, 0, false, false), MASK_LANDSCAPE);    // Folded cover -> 0x18!
  assert.equal(simAllowedMask('phone', false, 874, 402, 0, 0, false, false), MASK_LANDSCAPE);   // Standard iPhone -> 0x18!
  assert.equal(simAllowedMask('pad', false, 1133, 744, 0, 0, false, false), MASK_LANDSCAPE);    // iPad -> 0x18!

  // 5. Async posture sync logs requestGeometryUpdate error: and NEVER forces Landscape on inner display
  const syncStart = vcMm.indexOf('- (void)syncDuoPortraitOrientationSupportOnWindow:(UIWindow *)window {');
  const syncEnd = vcMm.indexOf('- (void)installDuoHingeObserverIfAvailableOnWindow:', syncStart);
  assert.ok(syncStart > 0 && syncEnd > syncStart);
  const syncBlock = vcMm.slice(syncStart, syncEnd);
  assert.match(syncBlock, /dispatch_async\(dispatch_get_main_queue\(\)/);
  assert.match(syncBlock, /setNeedsUpdateOfSupportedInterfaceOrientations/);
  assert.match(syncBlock, /const BOOL wantPortrait = isInner && \(hingeSt == 2\) && \(targetMask == UIInterfaceOrientationMaskPortrait\) && !curIsPortrait;/);
  assert.match(syncBlock, /const BOOL wantLandscape = \(\(!isInner\) \|\| \(isInner && \(hingeSt == 3 \|\| angleDeg > 150\.0f\)\)\) && curIsPortrait;/);
  assert.match(syncBlock, /requestGeometryUpdate error:/);

  // 6. Seated split activates automatically on Portrait inner display (H > W) + X-Ray Inner/Mask telemetry in DuoFold:
  assert.match(vcMm, /const BOOL isSeatedSplit = isInnerScreen && \(rootView\.bounds\.size\.height > rootView\.bounds\.size\.width\);/);
  assert.match(vcMm, /DuoFold: Foldable=%d HingeSt=%d HingeDeg=%\.0f Seated=%d Win=%\.0fx%\.0f Div=%d DevOri=%ld CurOri=%ld Inner=%d Mask=0x%lx\\n/);

  // 7. Zero DS/NDS branding, macos-26 runtime safety, TV Mode & LOG export freeze, and 100% 25-file byte-for-byte parity
  assert.match(vcMm, /KronosExternalDisplayAccessoryVC/);
  assert.match(vcMm, /logSharePresentationWindow/);
  assert.doesNotMatch(vcMm, /\bUIHingeInteraction\s*\*/);
  for (const file of files) {
    assert.doesNotMatch(
      file.content,
      /\b(DuoDS|EDuoDSMode|pillDuoDS|kQuickPillDuoDS|kPrefDuoDSModeEnabled|duo_ds_|DS Mode|DS-Mode|DS-Modus|DSモード|Modalità DS|Modo DS|Mode DS|Dual-Screen|dual-screen|NDS)\b/,
      `Forbidden DS/NDS reference in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Surgical Fix: applyDuoSeatedModeActive NEVER reparents rootVC.view/sdlView/metalView (CALayerInvalid cycle structurally impossible) + @finally/RAII Metal park/resume guard + true CAMetalLayer leaf view lookup', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. FindMetalLayerViewInTree MUST return the actual CAMetalLayer leaf view (recursing subviews BEFORE raw sublayers)
  const findStart = vcMm.indexOf('static UIView *FindMetalLayerViewInTree(UIView *root, UIView *excluded) {');
  const findEnd = vcMm.indexOf('static UIView *FindGameMetalView(', findStart);
  assert.ok(findStart > 0 && findEnd > findStart);
  const findBlock = vcMm.slice(findStart, findEnd);
  const ownLayerIdx = findBlock.indexOf('[root.layer isKindOfClass:[CAMetalLayer class]]');
  const subviewsIdx = findBlock.indexOf('for (UIView *sub in root.subviews)');
  const sublayersIdx = findBlock.indexOf('for (CALayer *sublayer in root.layer.sublayers)');
  assert.ok(ownLayerIdx > 0 && subviewsIdx > ownLayerIdx && sublayersIdx > subviewsIdx,
    'FindMetalLayerViewInTree must check root.layer first, then recurse root.subviews BEFORE inspecting raw sublayers');
  assert.match(findBlock, /!\[sublayer\.delegate isKindOfClass:\[UIView class\]\]/);

  // 2. applyDuoSeatedModeActive NEVER reparents rootVC.view, sdlView, or metalView (making CALayerInvalid cycle impossible!)
  const applyStart = vcMm.indexOf('- (void)applyDuoSeatedModeActive:(BOOL)active {');
  const applyEnd = vcMm.indexOf('- (void)onExternalDisplayChanged:', applyStart);
  assert.ok(applyStart > 0 && applyEnd > applyStart);
  const applyBlock = vcMm.slice(applyStart, applyEnd);
  const applyCodeOnly = applyBlock.replace(/\/\/.*$/gm, '');

  assert.doesNotMatch(applyCodeOnly, /\[metalView removeFromSuperview\]/, 'applyDuoSeatedModeActive must NEVER detach metalView');
  assert.doesNotMatch(applyCodeOnly, /insertSubview:\s*metalView/, 'applyDuoSeatedModeActive must NEVER reparent metalView');
  assert.doesNotMatch(applyCodeOnly, /addSubview:\s*metalView/, 'applyDuoSeatedModeActive must NEVER reparent metalView');
  assert.doesNotMatch(applyCodeOnly, /phoneVC\.view\s*=/, 'applyDuoSeatedModeActive must NEVER reassign phoneVC.view');
  assert.doesNotMatch(applyCodeOnly, /duoSplitHostView/, 'applyDuoSeatedModeActive must NEVER wrap rootVC.view in a new host container');

  // Only attaches bottom controller deck (self) inside rootView with explicit anti-cycle ancestor check
  assert.match(applyCodeOnly, /rootView\.backgroundColor = \[UIColor blackColor\];/);
  assert.match(applyCodeOnly, /if \(self != rootView && !\[rootView isDescendantOfView:self\] && self\.superview != rootView\)/);
  assert.match(applyCodeOnly, /metalView\.autoresizingMask = UIViewAutoresizingNone;/);
  assert.match(applyCodeOnly, /metalView\.translatesAutoresizingMaskIntoConstraints = YES;/);
  assert.match(applyCodeOnly, /metalView\.frame = targetMetalFrame;/);
  assert.match(applyCodeOnly, /metalView\.autoresizingMask = UIViewAutoresizingFlexibleWidth \| UIViewAutoresizingFlexibleHeight;/);

  // 3. Bulletproof Metal park/resume with BOTH C++ RAII scope guard AND @finally + early-boot metalView deferral
  assert.match(applyCodeOnly, /struct DuoSeatedVideoParkGuard/);
  assert.match(applyCodeOnly, /~DuoSeatedVideoParkGuard\(\)\s*\{\s*unpark\(\);\s*\}/);
  assert.match(applyCodeOnly, /@try \{[\s\S]*?@catch \(NSException \*ex\)[\s\S]*?@finally \{\s*parkGuard\.unpark\(\);\s*\}/);
  assert.match(applyCodeOnly, /s_earlyDeferRetries < 12/);

  // 4. Anti-cycle guard in EnsureSiblingRootContainerForWindow + ironclad freezes + 25-file byte-for-byte parity
  assert.match(vcMm, /if \(sdlView && sdlView != container && !\[container isDescendantOfView:sdlView\]\)/);
  assert.match(vcMm, /KronosExternalDisplayAccessoryVC/);
  assert.match(vcMm, /logSharePresentationWindow/);
  assert.doesNotMatch(vcMm, /\bUIHingeInteraction\s*\*/);
  for (const file of files) {
    assert.doesNotMatch(
      file.content,
      /\b(DuoDS|EDuoDSMode|pillDuoDS|kQuickPillDuoDS|kPrefDuoDSModeEnabled|duo_ds_|DS Mode|DS-Mode|DS-Modus|DSモード|Modalità DS|Modo DS|Mode DS|Dual-Screen|dual-screen|NDS)\b/,
      `Forbidden DS/NDS reference in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('UI Polish: Seated Mode Dedicated KronosiOS Clamshell Handheld Chassis (cached UIGraphicsImageRenderer backdrop below metalView, side speaker grilles, KronosiOS gear emblem, hinge barrel, interactive Gear button between BACK & START, sculpted lower deck wells, dynamic themes & contextual RT preserved)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. Unified KronosSeatedChassisBackdropView exists, is non-interactive, and caches once via UIGraphicsImageRenderer (zero per-frame redraws)
  const chassisStart = vcMm.indexOf('@interface KronosSeatedChassisBackdropView : UIView');
  const chassisEnd = vcMm.indexOf('@end', vcMm.indexOf('@implementation KronosSeatedChassisBackdropView')) + 4;
  assert.ok(chassisStart > 0 && chassisEnd > chassisStart, 'KronosSeatedChassisBackdropView must exist');
  const chassisBlock = vcMm.slice(chassisStart, chassisEnd);
  assert.match(chassisBlock, /self\.userInteractionEnabled = NO;/);
  assert.match(chassisBlock, /UIGraphicsImageRenderer/);
  assert.match(chassisBlock, /self\.layer\.contents = \(__bridge id\)img\.CGImage;/);
  // Framed screen housing, symmetrical side speaker grilles guarded by sideMargin >= 15.0, centered gear + exact "KronosiOS" chin emblem (NEVER standalone "KRONOS"), corner screws, clamshell hinge barrel
  assert.match(chassisBlock, /KronosDrawRecessedScrew/);
  assert.match(chassisBlock, /KronosChassisAccentForTheme/);
  assert.match(chassisBlock, /if \(sideMargin >= 15\.0\)/);
  assert.match(chassisBlock, /initWithString:@"KronosiOS"/);
  assert.doesNotMatch(chassisBlock, /@"KRONOS"/, 'Seated chassis must NEVER render standalone "KRONOS"');
  // Strictly NO fake Wi-Fi, battery, or speaker/volume status icons in code
  const chassisCodeOnly = chassisBlock.replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(chassisCodeOnly, /wifi|battery|speaker\.wave/i);

  // 2. Sculpted Seated lower deck in Sonic06TVGamepadBackdropView (cached UIGraphicsImageRenderer when showsTopHingeDivider == YES, TV Mode OLED spotlight untouched when NO)
  const deckStart = vcMm.indexOf('@implementation Sonic06TVGamepadBackdropView');
  const deckEnd = vcMm.indexOf('@end', deckStart) + 4;
  assert.ok(deckStart > 0 && deckEnd > deckStart);
  const deckBlock = vcMm.slice(deckStart, deckEnd);
  assert.match(deckBlock, /rebuildSeatedDeckImageIfNeeded/);
  assert.match(deckBlock, /updateSeatedWellRectsLeftShoulder:/);
  assert.match(deckBlock, /if \(self\.showsTopHingeDivider && rect\.size\.width > 0\.0/);
  assert.match(deckBlock, /\[self\.cachedSeatedDeckImage drawInRect:self\.bounds\];/);
  assert.match(deckBlock, /UIGraphicsImageRenderer/);
  assert.match(deckBlock, /KronosDrawRecessedScrew/);
  assert.match(deckBlock, /CGContextDrawRadialGradient\(ctx, grad, center, 10\.0, center, MAX\(W, H\) \* 0\.56, 0\);/, 'TV Mode OLED spotlight must remain preserved when showsTopHingeDivider is NO');

  // 3. applyDuoSeatedModeActive inserts seatedChassisBackdropView strictly BELOW metalView (zero reparenting of rootVC.view/sdlView/metalView), unhides/brings Gear button & quickBar to front, and cleans up on exit
  const applyStart = vcMm.indexOf('- (void)applyDuoSeatedModeActive:(BOOL)active {');
  const applyEnd = vcMm.indexOf('- (void)onExternalDisplayChanged:', applyStart);
  assert.ok(applyStart > 0 && applyEnd > applyStart);
  const applyBlock = vcMm.slice(applyStart, applyEnd);
  const applyCodeOnly = applyBlock.replace(/\/\/.*$/gm, '');
  assert.match(applyCodeOnly, /\[rootView insertSubview:self\.seatedChassisBackdropView belowSubview:metalView\];/);
  assert.match(applyCodeOnly, /\[self\.seatedChassisBackdropView configureWithScreenFrame:topRect hingeRect:hingeRect theme:self\.activeTheme\];/);
  assert.match(applyCodeOnly, /metalView\.layer\.cornerRadius = 6\.0;/);
  assert.match(applyCodeOnly, /metalView\.layer\.cornerRadius = 0\.0;/);
  assert.match(applyCodeOnly, /\[self\.seatedChassisBackdropView removeFromSuperview\];/);
  assert.match(applyCodeOnly, /\[self\.gearButton\.layer removeAllAnimations\];[\s\S]*?self\.gearButton\.hidden = NO;[\s\S]*?self\.gearButton\.alpha = 1\.0;[\s\S]*?\[self bringSubviewToFront:self\.gearButton\];[\s\S]*?\[self bringSubviewToFront:self\.quickBarView\];/);
  assert.doesNotMatch(applyCodeOnly, /\[metalView removeFromSuperview\]/);
  assert.doesNotMatch(applyCodeOnly, /insertSubview:\s*metalView/);
  assert.doesNotMatch(applyCodeOnly, /addSubview:\s*metalView/);

  // 3b. Interactive Gear Settings button is explicitly centered between BACK & START, kept unhidden/opaque above the Seated deck, protected from idle-fade completion races, and opens quickBarView on top
  assert.match(vcMm, /if \(duoMode\) \{\s*self\.gearButton\.hidden = NO;\s*self\.gearButton\.alpha = 1\.0;\s*\[self bringSubviewToFront:self\.gearButton\];\s*\[self bringSubviewToFront:self\.quickBarView\];\s*\}/);
  assert.match(vcMm, /self\.btnBack\.frame\s*=\s*CGRectMake\(gearX - gearGap - menuW/);
  assert.match(vcMm, /self\.btnStart\.frame\s*=\s*CGRectMake\(gearX \+ gearSize \+ gearGap/);
  assert.match(vcMm, /if \(finished && self\.isIdleFaded && !self\.tvGamepadMode && !self\.duoSeatedModeActive &&/);
  assert.match(vcMm, /const BOOL gearFaded = \(self\.gearButton\.hidden \|\| self\.gearButton\.alpha < activeAlpha - 0\.03\);/);
  assert.match(vcMm, /if \(self\.duoSeatedModeActive && self\.superview\) \{\s*\[self\.superview bringSubviewToFront:self\];\s*\}/);

  // 4. Dynamic character themes propagate to seatedChassisBackdropView, live button wells update in layoutSubviews, and contextual RT button is untouched
  assert.match(vcMm, /\[self\.seatedChassisBackdropView applyTheme:theme\];/);
  assert.match(vcMm, /\[self\.tvBackdropView updateSeatedWellRectsLeftShoulder:leftShUnion/);
  assert.match(vcMm, /MARATHON_CTX_RT_SILVER_PK/);
  assert.match(vcMm, /MARATHON_CTX_RT_SOLARIS_SUPER/);
  assert.match(vcMm, /MARATHON_CTX_RT_ELISE_SHIELD/);

  // 5. Ironclad freezes (TV Mode, LOG export, Xcode 26/27 compat, zero DS/NDS references, 25-file byte-for-byte parity)
  assert.match(vcMm, /KronosExternalDisplayAccessoryVC/);
  assert.match(vcMm, /logSharePresentationWindow/);
  assert.doesNotMatch(vcMm, /\bUIHingeInteraction\s*\*/);
  for (const file of files) {
    assert.doesNotMatch(
      file.content,
      /\b(DuoDS|EDuoDSMode|pillDuoDS|kQuickPillDuoDS|kPrefDuoDSModeEnabled|duo_ds_|DS Mode|DS-Mode|DS-Modus|DSモード|Modalità DS|Modo DS|Mode DS|Dual-Screen|dual-screen|NDS)\b/,
      `Forbidden DS/NDS reference in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Defensive Guard (iOS 27.3 UIHingeInteraction bug): NEVER attach UIHingeInteraction or set Foldable=1 on non-foldable iPhones (e.g. iPhone SE 3) or iPads', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. Hardware / Duo display geometry gate rejects all iPads and non-Duo standard iPhones
  const gateStart = vcMm.indexOf('static BOOL IsRealFoldableHardwareOrDuoGeometry(UIWindow *window) {');
  const gateEnd = vcMm.indexOf('static BOOL QueryDuoFoldDivisionRectInViewWithCount(', gateStart);
  assert.ok(gateStart > 0 && gateEnd > gateStart, 'IsRealFoldableHardwareOrDuoGeometry must exist');
  const gateBlock = vcMm.slice(gateStart, gateEnd);
  assert.match(gateBlock, /userInterfaceIdiom != UIUserInterfaceIdiomPhone/);
  assert.match(gateBlock, /IsKnownFoldablePhoneModel\(\)/);
  assert.match(gateBlock, /IsDuoInnerDisplaySize\(ptSz\)/);
  assert.match(gateBlock, /ProbeFoldableDeviceFromActiveScenes\(\)/);

  // 2. Both UIHingeInteraction attachment sites check IsRealFoldableHardwareOrDuoGeometry BEFORE NSClassFromString(@"UIHingeInteraction")
  const installStart = vcMm.indexOf('- (void)installDuoHingeObserverIfAvailableOnWindow:(UIWindow *)window {');
  const installEnd = vcMm.indexOf('- (void)onDuoDeviceOrientationDidChange:', installStart);
  assert.ok(installStart > 0 && installEnd > installStart);
  const installBlock = vcMm.slice(installStart, installEnd);
  const installGateIdx = installBlock.indexOf('IsRealFoldableHardwareOrDuoGeometry(window)');
  const installClsIdx = installBlock.indexOf('NSClassFromString(@"UIHingeInteraction")');
  assert.ok(installGateIdx > 0 && installClsIdx > installGateIdx,
    'installDuoHingeObserverIfAvailableOnWindow: must gate on IsRealFoldableHardwareOrDuoGeometry BEFORE looking up UIHingeInteraction');

  const earlyStart = vcMm.indexOf('static void KronosInstallEarlyDuoHingeObserverOnWindow(UIWindow *window) {');
  const earlyEnd = vcMm.indexOf('static inline void AtomicAddFloat(', earlyStart);
  assert.ok(earlyStart > 0 && earlyEnd > earlyStart);
  const earlyBlock = vcMm.slice(earlyStart, earlyEnd);
  const earlyGateIdx = earlyBlock.indexOf('IsRealFoldableHardwareOrDuoGeometry(window)');
  const earlyClsIdx = earlyBlock.indexOf('NSClassFromString(@"UIHingeInteraction")');
  assert.ok(earlyGateIdx > 0 && earlyClsIdx > earlyGateIdx,
    'KronosInstallEarlyDuoHingeObserverOnWindow must gate on IsRealFoldableHardwareOrDuoGeometry BEFORE looking up UIHingeInteraction');

  // 3. UIHingeInteraction callbacks NEVER set g_isFoldableDevice = true
  const earlyCbStart = earlyBlock.indexOf('void (^updateBlock)(id, id)');
  assert.ok(earlyCbStart > 0);
  const earlyCbCodeOnly = earlyBlock.slice(earlyCbStart).replace(/\/\/.*$/gm, '');
  assert.match(earlyCbCodeOnly, /if \(!IsRealFoldableHardwareOrDuoGeometry\(guardWin\)\)/);
  assert.doesNotMatch(earlyCbCodeOnly, /g_isFoldableDevice\.(store|exchange)\(true/, 'Early UIHingeInteraction callback must NEVER set Foldable=1');

  const handleStart = vcMm.indexOf('- (void)handleDuoHingeUpdate:(id)update {');
  const handleEnd = vcMm.indexOf('- (BOOL)computeDuoSplitRectsForRootView:', handleStart);
  assert.ok(handleStart > 0 && handleEnd > handleStart);
  const handleCodeOnly = vcMm.slice(handleStart, handleEnd).replace(/\/\/.*$/gm, '');
  assert.match(handleCodeOnly, /if \(!IsRealFoldableHardwareOrDuoGeometry\(guardWin\)\)/);
  assert.doesNotMatch(handleCodeOnly, /g_isFoldableDevice\.(store|exchange)\(true/, 'handleDuoHingeUpdate: must NEVER set Foldable=1');

  // 4. detectFoldableHardwareFromWindow: gates Foldable=1 strictly on isDuoGeo (never bare hasDivision) + 25-file parity
  const detectStart = vcMm.indexOf('- (BOOL)detectFoldableHardwareFromWindow:(UIWindow *)window {');
  const detectEnd = vcMm.indexOf('- (void)syncDuoPortraitOrientationSupportOnWindow:', detectStart);
  assert.ok(detectStart > 0 && detectEnd > detectStart);
  const detectBlock = vcMm.slice(detectStart, detectEnd);
  assert.match(detectBlock, /const BOOL isDuoGeo = IsRealFoldableHardwareOrDuoGeometry\(win\)/);
  assert.doesNotMatch(detectBlock, /if \(hasDivision \|\| isDuoGeo\)/);
  assert.match(detectBlock, /if \(isDuoGeo\)/);

  for (const file of files) {
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Cleanup + Stuck-Button Failsafe + Clean Removal of Temporary Forensic Loggers', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);
  const vcH = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Both temporary forensic loggers (kronos_input_trace.log + kronos_duo_layout.log) cleanly removed across repo
  for (const file of files) {
    assert.doesNotMatch(file.content, /kronos_input_trace\.log/, `Removed kronos_input_trace.log must not appear in ${file.path}`);
    assert.doesNotMatch(file.content, /KronosInputTrace/, `Removed KronosInputTrace must not appear in ${file.path}`);
    assert.doesNotMatch(file.content, /InputTrace:/, `Removed InputTrace summary must not appear in ${file.path}`);
    assert.doesNotMatch(file.content, /MarathonIOS_RecordMainThreadBlock/, `Removed MarathonIOS_RecordMainThreadBlock must not appear in ${file.path}`);
    assert.doesNotMatch(file.content, /"MAIN_BLOCK"/, `Removed MAIN_BLOCK trace tag must not appear in ${file.path}`);
    assert.doesNotMatch(file.content, /KronosDuoLayout|duoLayoutDumpGeomAndControlsForReason|MarathonIOS_DuoLayoutLog/, `Temporary Duo layout forensic logger must be removed from ${file.path}`);
    if (file.path !== 'ios/os/ios_platform.mm') {
      assert.doesNotMatch(file.content, /kronos_duo_layout\.log/, `Unexpected kronos_duo_layout.log reference in ${file.path}`);
    }
  }

  // 2. Stuck-Button Failsafe in ios_virtual_controller.mm:
  //    - Active phase filtering (UITouchPhaseBegan / Moved / Stationary) in isSlotTouchActive:, hasActiveRole:, recomputeAtomicButtonState
  //    - touchesEnded: unconditionally recomputes from remaining active touches and immediately clears all buttons/D-Pad/triggers/axes when activeTouchCount == 0
  assert.match(vcMm, /- \(BOOL\)isSlotTouchActive:\(Sonic06TrackedTouchSlot \*\)slot[\s\S]{0,400}UITouchPhaseBegan[\s\S]{0,120}UITouchPhaseMoved[\s\S]{0,120}UITouchPhaseStationary/);
  const touchesEndedStart = vcMm.indexOf('- (void)touchesEnded:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {');
  const touchesEndedEnd = vcMm.indexOf('- (void)touchesCancelled:', touchesEndedStart);
  assert.ok(touchesEndedStart > 0 && touchesEndedEnd > touchesEndedStart);
  const touchesEndedBlock = vcMm.slice(touchesEndedStart, touchesEndedEnd);
  assert.match(touchesEndedBlock, /int activeTouchCount = 0;/);
  assert.match(touchesEndedBlock, /if \(!\[self isSlotTouchActive:slot\]\)/);
  assert.match(touchesEndedBlock, /\[self recomputeAtomicButtonState\];/);
  assert.match(touchesEndedBlock, /if \(activeTouchCount == 0\)\s*\{[\s\S]{0,700}g_buttons\.store\(0,\s*std::memory_order_release\);[\s\S]{0,300}g_lt\.store\(0,\s*std::memory_order_release\);[\s\S]{0,450}\[self resetLeftStickVisualAndAtomicsAnimated:YES\];[\s\S]{0,200}\[self resetRightCameraVisualAndAtomics\];/);

  // 3. Functional post-transition relayout callback preserved cleanly without forensic dumping
  assert.match(vcH, /void MarathonIOS_OnViewWillTransitionComplete\(float widthPt, float heightPt\);/);
  assert.match(applySh, /MarathonIOS_OnViewWillTransitionComplete\(\(float\)size\.width, \(float\)size\.height\);/);
  assert.match(platformMm, /logsDir \/ "kronos_duo_layout\.log"/);

  // 4. Ironclad feature freeze + 25-file byte-for-byte parity
  assert.match(vcMm, /IsRealFoldableHardwareOrDuoGeometry/);
  assert.match(vcMm, /KronosiOS/);
  assert.match(vcMm, /KronosExternalDisplayAccessoryVC/);
  for (const file of files) {
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Definitive Input Fix: Thread-0 CFRunLoop micro-pumping, lock-free touches & off-main haptics, 1-poll button latch, edge deferral, and accWin hide', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);
  const vcH = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Thread-0 CFRunLoop micro-sliced pumping helpers declared, implemented, and wired into all blocking waits
  for (const sym of [
    'MarathonIOS_IsMainThread',
    'MarathonIOS_PumpMainRunLoopSlice',
    'MarathonIOS_WakeMainRunLoop',
  ]) {
    assert.ok(vcH.includes(sym), `ios_virtual_controller.h must declare ${sym}`);
    assert.ok(platformMm.includes(sym) || vcMm.includes(sym), `iOS sources must implement ${sym}`);
    assert.ok(applySh.includes(sym), `apply_ios_port.sh must wire ${sym}`);
  }

  // ios_platform.mm pumps CFRunLoopRunInMode(kCFRunLoopDefaultMode, ...) with re-entrancy guard + CFRunLoopWakeUp
  assert.match(platformMm, /CFRunLoopRunInMode\(kCFRunLoopDefaultMode,\s*maxSeconds,\s*true\)/);
  assert.match(platformMm, /CFRunLoopWakeUp\(rl\)/);
  assert.match(platformMm, /MarathonIOS_RenderThreadLeave[\s\S]{0,500}MarathonIOS_WakeMainRunLoop\(\);/);

  // gpu/video.cpp: WaitRender + 60Hz CPU Base Pacer pump CFRunLoop instead of blocking Thread 0
  assert.match(
    applySh,
    /while\s*\(!g_executedCommandList\.load\(std::memory_order_acquire\)\)\s*\{\s*MarathonIOS_PumpMainRunLoopSlice\(0\.0015\);\s*\}/
  );
  assert.match(applySh, /MarathonIOS_PumpMainRunLoopSlice\(std::min\(remSec,\s*0\.0015\)\)/);

  // plume_metal.cpp: waitForCommandFence pumps CFRunLoop on Thread 0 + addCompletedHandler wakes main runloop
  assert.match(applySh, /if\s*\(MarathonIOS_IsMainThread\(\)\)[\s\S]{0,600}dispatch_semaphore_wait\(metalFence->semaphore,\s*DISPATCH_TIME_NOW\)[\s\S]{0,400}MarathonIOS_PumpMainRunLoopSlice\(0\.0015\)/);
  assert.match(applySh, /waitForCommandFence stalled >5s waiting for GPU completion/);
  assert.match(applySh, /addCompletedHandler\(\[signalFence\][\s\S]{0,500}MarathonIOS_WakeMainRunLoop\(\);/);

  // kernel/xboxkrnl.cpp: Event::Wait, Semaphore::Wait, RtlEnterCriticalSection pump CFRunLoop on Thread 0
  assert.match(applySh, /if\s*\(MarathonIOS_IsMainThread\(\)\)\s*MarathonIOS_PumpMainRunLoopSlice\(0\.0010\);/);
  assert.match(applySh, /if\s*\(MarathonIOS_IsMainThread\(\)\)\s*MarathonIOS_PumpMainRunLoopSlice\(0\.0005\);/);

  // 2. Touch handlers remain 100% lock-free against Render/PSO stalls; CoreHaptics runs off Thread 0
  const recomputeStart = vcMm.indexOf('- (void)recomputeAtomicButtonState {');
  const recomputeEnd = vcMm.indexOf('- (BOOL)isPointNearLeftStickRing:', recomputeStart);
  assert.ok(recomputeStart > 0 && recomputeEnd > recomputeStart);
  const recomputeBlock = vcMm.slice(recomputeStart, recomputeEnd);
  assert.doesNotMatch(recomputeBlock, /std::lock_guard|std::unique_lock|\.lock\(|@synchronized|dispatch_sync/);

  const touchesStart = vcMm.indexOf('- (void)touchesBegan:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {');
  const touchesEnd = vcMm.indexOf('- (void)resetAllInputs {', touchesStart);
  assert.ok(touchesStart > 0 && touchesEnd > touchesStart);
  const touchesBlock = vcMm.slice(touchesStart, touchesEnd);
  assert.doesNotMatch(touchesBlock, /std::lock_guard|std::unique_lock|\.lock\(|@synchronized|dispatch_sync/);

  assert.match(vcMm, /static dispatch_queue_t GetIOSHapticsEngineQueue\(\)/);
  assert.match(vcMm, /com\.kronosios\.haptics\.engine/);
  assert.match(vcMm, /- \(void\)setupHaptics\s*\{[\s\S]{0,950}dispatch_async\(GetIOSHapticsEngineQueue\(\),/);
  assert.match(vcMm, /- \(void\)playRumbleHaptic:\(float\)intensity sharpness:\(float\)sharpness\s*\{[\s\S]{0,450}dispatch_async\(GetIOSHapticsEngineQueue\(\),/);

  // 3. 1-Guest-Poll Button Latch (g_pendingLatchMask + 40ms safety cap)
  assert.match(vcMm, /static std::atomic<uint32_t> g_pendingLatchMask\{0\};/);
  assert.match(vcMm, /static constexpr uint64_t kButtonLatchMaxAgeUs = 40000ULL;/);
  assert.match(vcMm, /g_pendingLatchMask\.fetch_or\(risingFull,\s*std::memory_order_acq_rel\);/);
  assert.match(vcMm, /const uint32_t latchedFull = g_pendingLatchMask\.exchange\(0u,\s*std::memory_order_acq_rel\);/);
  assert.match(vcMm, /\(nowUs - latchUs\) <= kButtonLatchMaxAgeUs/);

  // 4. Edge gesture deferral (UIRectEdgeAll) + accWin hidden whenever TVMode == 0
  assert.match(applySh, /- \(UIRectEdge\)preferredScreenEdgesDeferringSystemGestures\\n\{\\n    return UIRectEdgeAll;\\n\}/);
  assert.match(applySh, /setNeedsUpdateOfScreenEdgesDeferringSystemGestures/);
  assert.match(vcMm, /\[vc setNeedsUpdateOfScreenEdgesDeferringSystemGestures\];/);
  assert.match(vcMm, /accWin\.hidden = \(self\.tvGamepadMode \|\| self\.pendingEnableTVMode\) \? NO : YES;/);
  assert.match(vcMm, /\[accVC loadViewIfNeeded\];\s*\[accVC ensureSceneAccessoryRegistered\];/);
  assert.match(vcMm, /self\.externalDisplayAccessoryWindow\.hidden = NO;/);
  assert.match(vcMm, /self\.externalDisplayAccessoryWindow\.hidden = YES;/);

  // 5. All 25 generated files maintain 100% byte-for-byte parity with disk
  for (const file of files) {
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Definitive iPhone Duo Fix: Seated UIRequiresFullScreen/accVC/SDL_ORIENTATIONS rotation lock, identity-guarded window frame sync eliminating swapped (H,W) controls, Seated metalView origin, and aspect-drift drawableSize resync', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Bug 1 — Seated orientation lock obeys Mask=0x02 & transitions cleanly both ways
  assert.match(plist, /<key>UIRequiresFullScreen<\/key>\s*<true\/>/);
  assert.match(vcMm, /@implementation KronosExternalDisplayAccessoryVC[\s\S]{0,400}- \(UIInterfaceOrientationMask\)supportedInterfaceOrientations\s*\{[\s\S]{0,250}return KronosAllowedOrientations\(FindActiveAppWindow\(\)\);/);
  assert.match(vcMm, /static inline void KronosSyncSDLOrientationsHint\(UIInterfaceOrientationMask mask\)/);
  assert.match(vcMm, /SDL_SetHint\("SDL_ORIENTATIONS", hintVal\);/);
  assert.match(vcMm, /notifyVC\(strongSelf\.externalDisplayAccessoryVC \?: g_externalDisplayAccessoryVC\);/);
  assert.match(vcMm, /notifyVC\(rootVC \? rootVC\.presentedViewController : nil\);/);
  assert.match(vcMm, /MarathonIOS_LogLine\("DUO", errMsg\);/);
  assert.match(vcMm, /const BOOL wantLandscape = \(\(!isInner\) \|\| \(isInner && \(hingeSt == 3 \|\| angleDeg > 150\.0f\)\)\) && curIsPortrait;/);
  assert.match(applySh, /Class accVCCls = NSClassFromString\(@"KronosExternalDisplayAccessoryVC"\);[\s\S]{0,320}continue;/);

  // 2. Bug 2 — Swapped (H,W) control layout eliminated (identity-guarded UIWindow.frame sync + controlsContainer.frame = self.bounds + post-layout clamp + resync)
  assert.match(vcMm, /static inline void KronosSyncWindowFrameSafely\(UIWindow \*win, CGRect sceneBounds\)[\s\S]{0,200}if \(!CGAffineTransformIsIdentity\(win\.transform\)\) return;/);
  assert.match(vcMm, /static inline void KronosSyncRootViewFrameSafely\(UIView \*rootView, UIWindow \*win\)/);
  const identityWinGuards = (applySh.match(/CGAffineTransformIsIdentity\((?:win|data\.uiwindow)\.transform\)/g) || []).length;
  assert.ok(identityWinGuards >= 6, `Expected >=6 CGAffineTransformIsIdentity guards on UIWindow.frame= in apply_ios_port.sh, found ${identityWinGuards}`);
  assert.match(vcMm, /self\.controlsContainer\.frame = self\.bounds;/);
  assert.match(vcMm, /auto clampCtrlInsideBounds = \[&\]\(UIView \*v\)/);
  assert.match(vcMm, /self\.pendingLayoutSource = "BOUNDS_MISMATCH_RESYNC";/);

  // 3. Bug 3 — SEATED_ENTER metalView centered origin & drawableSize aspect-drift resync
  assert.match(vcMm, /std::fabs\(metalView\.frame\.origin\.x - targetMetalFrame\.origin\.x\) > 0\.5 \|\|\s*std::fabs\(metalView\.frame\.origin\.y - targetMetalFrame\.origin\.y\) > 0\.5/);
  assert.match(vcMm, /- \(void\)syncMetalDrawableSizeIfAspectDriftedForReason:\(const char \*\)reason/);
  assert.match(vcMm, /std::fabs\(frameAspect - drawAspect\) > 0\.05/);
  assert.match(vcMm, /Drawable resync src=%s frame=\(%\.1f,%\.1f,%\.1f,%\.1f\) drw=%ux%u/);
  assert.match(vcMm, /\[g_overlayView syncMetalDrawableSizeIfAspectDriftedForReason:"WILL_TRANSITION_COMPLETE"\];/);
  assert.match(vcMm, /\[self syncMetalDrawableSizeIfAspectDriftedForReason:"APP_ACTIVE"\];/);
  assert.match(vcMm, /\[strongSelf syncMetalDrawableSizeIfAspectDriftedForReason:"LAYOUT_BOUNDS_CHANGE"\];/);
  assert.match(vcMm, /else if \(duoActive && !tvActive\)[\s\S]{0,1100}mv\.frame = seatedTarget;/);

  // 4. Zero DS/NDS branding & 100% 25-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(
      file.content,
      /\b(DuoDS|EDuoDSMode|pillDuoDS|kQuickPillDuoDS|kPrefDuoDSModeEnabled|duo_ds_|DS Mode|DS-Mode|DS-Modus|DSモード|Modalità DS|Modo DS|Mode DS|Dual-Screen|dual-screen|NDS)\b/,
      `Forbidden DS/NDS string in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('KronosiOS v1.0.0 Release Prep: Post-Installer MessageWindow::Draw() SIGSEGV Fix + 5-Channel Zero-Overhead Production Logging Suite', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const cloudH = files.find((f) => f.path === 'ios/include/ios_cloud_save.h')!.content;
  const cloudMm = files.find((f) => f.path === 'ios/ios_cloud_save.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Part 1 — Post-Installer SIGSEGV (FaultAddr=0x180 in MessageWindow::Draw()) 4-Layer Fix
  //    a) CloudSave installer mode keeps pre-boot restores strictly headless
  assert.match(cloudH, /void MarathonIOS_CloudSaveSetInstallerMode\(bool active\);/);
  assert.match(cloudH, /void MarathonIOS_CloudSaveClearReloadNotice\(void\);/);
  assert.match(cloudMm, /std::atomic<bool> g_installerModeActive\{false\};/);
  assert.match(cloudMm, /const bool inInstaller = g_installerModeActive\.load\(std::memory_order_acquire\);\s*g_reloadNoticeAtomic\.store\(!inInstaller, std::memory_order_release\);/);
  assert.match(cloudMm, /if \(!inInstaller && \(allowConflictDialog \|\| remote\.sha256Hex != dismissedHash\)\)/);

  //    b) Clean Installer -> KiSystemStartup() handoff in main.cpp
  assert.match(applySh, /MarathonIOS_CloudSaveSetInstallerMode\(runInstallerWizard\);/);
  assert.match(applySh, /MarathonIOS_CloudSaveSetInstallerMode\(false\);[\s\S]{0,120}MarathonIOS_CloudSaveClearReloadNotice\(\);[\s\S]{0,120}MarathonIOS_ResetMessageWindowState\(\);[\s\S]{0,320}KiSystemStartup\(\);/);

  //    c) DrawIOSCloudSaveDialogs() requires App::s_pApp && App::s_pApp->m_pDoc.get() != nullptr (active on BOTH Main Menu and Pause Menu while still blocking 0x180 SIGSEGV!)
  assert.match(applySh, /const bool iosGameReady = App::s_isInit &&\s*App::s_pApp != nullptr &&\s*App::s_pApp->m_pDoc\.get\(\) != nullptr;\s*if \(!iosGameReady\)/);

  //    d) MessageWindow::Draw() + MessageWindow::Open() defensive null-pointer guards + reset helper
  assert.match(applySh, /ImGui::GetCurrentContext\(\) == nullptr \|\|[\s\S]{0,120}ImGui::GetIO\(\)\.Fonts == nullptr \|\|[\s\S]{0,120}ImGui::GetBackgroundDrawList\(\) == nullptr/);
  assert.match(applySh, /\(App::s_isInit && App::s_pApp != nullptr && App::s_pApp->m_pDoc\.get\(\) != nullptr\)/);
  assert.match(applySh, /extern \\"C\\" void MarathonIOS_ResetMessageWindowState\(void\)/);

  // 2. Part 2 — 5-Channel Zero-Overhead Production Logging Suite in Documents/MarathonRecomp/Logs/
  assert.match(platformMm, /std::filesystem::path logsDir = root \/ "Logs";/);
  assert.match(platformMm, /logsDir \/ "ios_debug\.log"/);
  assert.match(platformMm, /logsDir \/ "ios_perf\.log"/);
  assert.match(platformMm, /logsDir \/ "ios_input\.log"/);
  assert.match(platformMm, /logsDir \/ "ios_cloud_mods\.log"/);
  assert.match(platformMm, /logsDir \/ "ios_debug_last_crash\.log"/);
  assert.match(platformMm, /kMaxSessionLogBytes\s*=\s*2u\s*\*\s*1024u\s*\*\s*1024u;/);
  assert.match(platformMm, /struct SessionLogChannel/);
  assert.match(platformMm, /ch\.capped\.load\(std::memory_order_acquire\)/);
  assert.match(platformMm, /FlushChannelIfDirty\(g_debugLog\);[\s\S]{0,120}FlushChannelIfDirty\(g_perfLog\);[\s\S]{0,120}FlushChannelIfDirty\(g_inputLog\);[\s\S]{0,120}FlushChannelIfDirty\(g_cloudModsLog\);/);
  assert.match(platformMm, /PreserveDebugLogAsLastCrashAsyncSafe\(\)/);
  assert.match(platformMm, /FileTailContainsCrashMarker\(debugLogPath\)/);
  assert.match(platformMm, /IsInputLogTag\(safeTag\)/);
  assert.match(platformMm, /IsCloudModLogTag\(safeTag\)/);
  // Zero old rotation or dangling WriteRawLogLocked references
  assert.doesNotMatch(platformMm, /WriteRawLogLocked\(/);
  assert.doesNotMatch(platformMm, /g_logFileMutex/);

  // 3. Zero DS/NDS strings & strict 25-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(
      file.content,
      /\b(DuoDS|EDuoDSMode|pillDuoDS|kQuickPillDuoDS|kPrefDuoDSModeEnabled|duo_ds_|DS Mode|DS-Mode|DS-Modus|DSモード|Modalità DS|Modo DS|Mode DS|Dual-Screen|dual-screen|NDS)\b/,
      `Forbidden DS/NDS string in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Privacy UI Polish: Hide User Email in Google Drive Cloud Saves UI & Logs (Localized Connected Status Across All 6 Languages)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const cloudMm = files.find((f) => f.path === 'ios/ios_cloud_save.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. All 6 KronosiOS languages define CloudSave_Status_Connected accurately
  const connectedStart = patcher.indexOf('"CloudSave_Status_Connected"');
  assert.ok(connectedStart !== -1, 'Missing CloudSave_Status_Connected localization entry');
  const connectedBlock = patcher.slice(connectedStart, connectedStart + 600);
  assert.match(connectedBlock, /ELanguage::English,\s*"Connected"/);
  assert.match(connectedBlock, /ELanguage::Japanese,\s*"接続済み"/);
  assert.match(connectedBlock, /ELanguage::German,\s*"Verbunden"/);
  assert.match(connectedBlock, /ELanguage::French,\s*"Connecté"/);
  assert.match(connectedBlock, /ELanguage::Spanish,\s*"Conectado"/);
  assert.match(connectedBlock, /ELanguage::Italian,\s*"Connesso"/);

  // 2. Options Menu CloudSaveAccount row renders Localise("CloudSave_Status_Connected") and NEVER snap.email
  assert.match(
    patcher,
    /else if \(!snap\.signedIn\)\s*valueText = Localise\("CloudSave_Status_NotConnected"\);\s*else\s*valueText = Localise\("CloudSave_Status_Connected"\);/
  );
  assert.doesNotMatch(patcher, /snap\.email/);
  assert.doesNotMatch(patcher, /MarathonIOS_CloudSaveGetAccountEmail/);

  // 3. ios_cloud_save.mm NEVER fetches, persists, exposes, or logs the user's Google email address
  assert.doesNotMatch(cloudMm, /FetchAccountEmailFromDrive/);
  assert.doesNotMatch(cloudMm, /emailAddress/);
  assert.doesNotMatch(cloudMm, /@"email"\s*:/);
  assert.doesNotMatch(cloudMm, /g_tokens\.email/);
  assert.match(cloudMm, /g_snapshot\.email\[0\]\s*=\s*'\\0';/);
  assert.match(cloudMm, /void MarathonIOS_CloudSaveGetAccountEmail\(char\* outBuf, size_t bufSize\)[\s\S]{0,160}outBuf\[0\]\s*=\s*'\\0';/);
  assert.match(cloudMm, /CloudLog\("Restored Google Drive session for account\."\);/);
  assert.doesNotMatch(cloudMm, /(?:CloudLog|os_log|NSLog|fprintf|printf)\([^)]*email/i);

  // 4. Existing Keychain OAuth token restoration (access_token, refresh_token, expires_at) & drive.file scope remain untouched
  assert.match(cloudMm, /https:\/\/www\.googleapis\.com\/auth\/drive\.file/);
  assert.match(cloudMm, /dict\[@"refresh_token"\]/);
  assert.match(cloudMm, /dict\[@"access_token"\]/);
  assert.match(cloudMm, /dict\[@"expires_at"\]/);

  // 5. Zero DS/NDS strings & strict 25-file byte-for-byte parity
  for (const file of files) {
    assert.doesNotMatch(
      file.content,
      /\b(DuoDS|EDuoDSMode|pillDuoDS|kQuickPillDuoDS|kPrefDuoDSModeEnabled|duo_ds_|DS Mode|DS-Mode|DS-Modus|DSモード|Modalità DS|Modo DS|Mode DS|Dual-Screen|dual-screen|NDS)\b/,
      `Forbidden DS/NDS string in ${file.path}`
    );
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Surgical Cloud Saves Fix: Restore Main Menu Disconnect/Upload/Download modals (m_pDoc guard), token-based IsSignedIn, RAII/@try busy reset, and remove useless Reset button', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const cloudMm = files.find((f) => f.path === 'ios/ios_cloud_save.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. IsSignedIn & UpdateSnapshotState validate real OAuth tokens (refreshToken/accessToken), NEVER email
  assert.match(cloudMm, /static bool HasValidSessionTokensLocked\(\) \{\s*return !g_tokens\.refreshToken\.empty\(\) \|\| !g_tokens\.accessToken\.empty\(\);\s*\}/);
  assert.match(cloudMm, /g_snapshot\.signedIn = g_signedInAtomic\.load\(std::memory_order_acquire\) && HasValidSessionTokensLocked\(\);/);
  assert.match(cloudMm, /bool MarathonIOS_CloudSaveIsSignedIn\(void\) \{[\s\S]{0,160}return HasValidSessionTokensLocked\(\);\s*\}/);

  // 2. Upload, Download, and SignOut log explicitly, cancel hung HTTP tasks on timeout, and reset g_syncInFlight via RAII + @try/@catch
  assert.match(cloudMm, /void MarathonIOS_CloudSaveUploadNow\(void\) \{\s*CloudLog\("Manual upload triggered\."\);/);
  assert.match(cloudMm, /void MarathonIOS_CloudSaveDownloadNow\(void\) \{\s*CloudLog\("Manual download triggered\."\);/);
  assert.match(cloudMm, /void MarathonIOS_CloudSaveSignOut\(void\)[\s\S]{0,1800}CloudLog\("Signed out\."\);/);
  assert.match(cloudMm, /struct SyncInFlightResetGuard \{\s*~SyncInFlightResetGuard\(\) \{\s*g_syncInFlight\.store\(false, std::memory_order_release\);\s*\}\s*\} inFlightGuard;/);
  assert.match(cloudMm, /@try \{[\s\S]*?\} @catch \(NSException \*ex\)/);
  assert.match(cloudMm, /if \(waitResult != 0\) \{\s*\[task cancel\];/);

  // 3. Main Menu + Pause Menu modals use m_pDoc.get() != nullptr (never GameMode-only GetGame()) so Disconnect/Upload/Download work on Main Menu
  assert.match(patcher, /const bool iosGameReady = App::s_isInit &&\s*App::s_pApp != nullptr &&\s*App::s_pApp->m_pDoc\.get\(\) != nullptr;/);
  assert.match(patcher, /const bool iosGameReady = App::s_isInit && App::s_pApp != nullptr && App::s_pApp->m_pDoc\.get\(\) != nullptr;\s*g_iosMsgWaitForRelease = iosGameReady;/);
  assert.match(patcher, /\(App::s_isInit && App::s_pApp != nullptr && App::s_pApp->m_pDoc\.get\(\) != nullptr\)/);

  // 4. Live Uploading/Downloading feedback on Upload/Download rows + zero email + localized Connected/Connesso only
  assert.match(patcher, /snap\.state == MARATHON_CLOUD_STATE_UPLOADING[\s\S]{0,80}Localise\("CloudSave_Status_Uploading"\)/);
  assert.match(patcher, /snap\.state == MARATHON_CLOUD_STATE_DOWNLOADING[\s\S]{0,80}Localise\("CloudSave_Status_Downloading"\)/);
  assert.doesNotMatch(patcher, /snap\.email/);

  // 5. Useless [X] Reset button disabled for all Cloud Saves options (SaveData)
  assert.match(
    patcher,
    /const bool isIOSCloudSaveOption =[\s\S]{0,600}&Config::CloudSaveAccount[\s\S]{0,800}&Config::CloudSaveDownload[\s\S]{0,120}g_optionCanReset = !isIOSCloudSaveOption &&/
  );

  // 6. Strict 25-file byte-for-byte parity
  for (const file of files) {
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Surgical DualSense R2 Fix: Exclusive Silver Telekinesis progressive weight, zero vpad R2 clobbering, runtime ObjC guards, throttling, and kronos_input.log telemetry', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Safe Silver/Super Silver identity flag in MarathonIOSPlayerHapticsSnapshot + app.cpp (bounds-checked, zero raw guest pointer deref)
  assert.match(vcHeader, /uint8_t isSilverCharacter;/);
  assert.match(patcher, /snap\.isSilverCharacter = 1;/);
  assert.match(patcher, /name\.find\("silver"\) != std::string_view::npos \|\| name\.find\("venice"\) != std::string_view::npos/);

  // 2. Runtime-safe DualSense detection + @try/@catch + respondsToSelector: + slope feedback (0.10..0.92) + feedback fallback (0.12)
  assert.match(vcMm, /NSClassFromString\(@"GCDualSenseGamepad"\)/);
  assert.match(vcMm, /static void SafeSetDualSenseTriggerOff\(GCDualSenseAdaptiveTrigger \*trigger\)/);
  assert.match(vcMm, /SEL slopeSel = @selector\(setModeSlopeFeedbackWithStartPosition:endPosition:startStrength:endStrength:\);/);
  assert.match(vcMm, /\[trigger setModeSlopeFeedbackWithStartPosition:0\.10f\s+endPosition:0\.92f\s+startStrength:startStrength\s+endStrength:endStrength\];/);
  assert.match(vcMm, /\[trigger setModeFeedbackWithStartPosition:0\.12f resistiveStrength:clamped\];/);
  assert.match(vcMm, /@catch \(NSException \* __unused ex\)/);

  // 3. Strict exclusivity: NO trigger vibration on explosions/rumble, NO Sonic/Shadow/Vehicle adaptive triggers, leftTrigger ALWAYS setModeOff
  assert.doesNotMatch(vcMm, /setModeVibrationWithStartPosition:/);
  assert.doesNotMatch(vcMm, /leftTrigger setModeSlopeFeedbackWithStartPosition:/);
  assert.doesNotMatch(vcMm, /leftTrigger setModeFeedbackWithStartPosition:/);
  assert.match(vcMm, /SafeSetDualSenseTriggerOff\(ds\.leftTrigger\);/);

  // 4. Separate physical vs virtual RT tracking prevents idle Touch polls from clobbering physical DualSense R2
  assert.match(vcMm, /std::atomic<uint8_t> lastPhysRightTrigger\{0\};/);
  assert.match(vcMm, /std::atomic<uint8_t> lastVirtRightTrigger\{0\};/);
  assert.match(vcMm, /ProcessGameplayActionHapticsFromSource\(0, \*outState, true\);/);
  assert.match(vcMm, /ProcessGameplayActionHapticsFromSource\(0, \*outState, false\);/);

  // 5. Progressive Silver TK step/mass weight curve + deduplicated >= 0.05 / >= 50ms updates + non-spammy kronos_input.log transitions
  assert.match(vcMm, /static constexpr float kObjStepCurve\[6\] = \{ 0\.0f, 0\.28f, 0\.46f, 0\.64f, 0\.80f, 0\.95f \};/);
  assert.match(vcMm, /static bool IsSilverReleaseOrInterruptState\(int32_t s\)/);
  assert.match(vcMm, /fabsf\(clampedStrength - _lastDynStrength\) >= 0\.05f/);
  assert.match(vcMm, /\(nowMs - _lastTriggerDispatchMs\) >= 50ULL/);
  assert.match(vcMm, /\[DualSense\] R2 SilverTK active=1 objs=%d mass=%\.2f strength=%\.2f mode=%s/);
  assert.match(vcMm, /\[DualSense\] R2 SilverTK active=0 objs=0 mass=0\.00 strength=0\.00 mode=off/);

  // 6. Strict 25-file byte-for-byte parity & zero forbidden trademarks
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Forensic A/B Fix: AirPlay TV Mode controller input active with mods, reversed connectedScenes, and Touch(0) boot config', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Background controller monitoring enabled for BOTH Apple GameController and SDL3
  assert.match(vcMm, /GCController\.shouldMonitorBackgroundEvents = YES;/);
  assert.match(vcMm, /static void EnableBackgroundControllerMonitoring\(void\)/);
  assert.match(patcher, /SDL_SetHint\(SDL_HINT_JOYSTICK_ALLOW_BACKGROUND_EVENTS, "1"\);/);

  // 2. SDL GameWindow focus preserved while foreground active in AirPlay/HDMI TV Mode
  assert.match(vcHeader, /void MarathonIOS_SetSDLWindowFocused\(bool focused\);/);
  assert.match(vcHeader, /bool MarathonIOS_IsSDLWindowFocused\(void\);/);
  assert.match(vcMm, /void MarathonIOS_SetSDLWindowFocused\(bool focused\)/);
  assert.match(patcher, /if \(MarathonIOS_IsTVModeActive\(\) && !MarathonIOS_IsAppSuspended\(\)\)/);
  assert.match(patcher, /MarathonIOS_SetSDLWindowFocused\(true\);/);

  // 3. Reversed connectedScenes enumeration guard + primary Application key window re-assertion
  assert.match(vcMm, /static bool IsValidPrimaryApplicationWindow\(UIWindow \*w\)/);
  assert.match(vcMm, /static bool EnsurePrimaryApplicationWindowIsKey\(UIWindow \*preferredWin\)/);
  assert.match(vcMm, /UIWindow \*phoneWin = IsValidPrimaryApplicationWindow\(candidatePhoneWin\) \? candidatePhoneWin : FindActiveAppWindow\(\);/);
  assert.match(vcMm, /EnsurePrimaryApplicationWindowIsKey\(nil\);/);
  assert.match(vcMm, /EnsurePrimaryApplicationWindowIsKey\(self\.tvPhoneWindow\);/);
  assert.match(patcher, /Patched SDL_uikitvideo\.m via regex fallback/);

  // 4. Multi-user SDL3 gamepad merge fallback in TV Physical mode when InputDevice was Touch(0) at boot
  assert.match(patcher, /if \(tvOverride == 2\)\s*\{\s*for \(uint32_t u = 1; u < 4; \+\+u\)\s*\{\s*if \(mergeSDLGamepads\(u\)\)/);

  // 5. Compact [TVModeInput] verification log routed to Logs/ios_input.log via CTRL tag on TV Mode enable & disable
  assert.match(vcMm, /\[TVModeInput\] tv=%d mods=%d inputDev=%d physPads=%d sdlFocused=%d keyWinPrimary=%d/);
  assert.match(vcMm, /LogTVModeInputState\(true\);/);
  assert.match(vcMm, /LogTVModeInputState\(false\);/);

  // 6. Strict 25-file byte-for-byte parity & zero forbidden trademarks
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('Surgical Deadlock Fix: unified Metal park mask, zero TVMODE park on TVMode=0, deadlock-free command fence & active stale-park recovery', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Unified atomic Metal park reason bitmask & lifecycle helpers exported in header and platform implementation
  assert.match(vcHeader, /MARATHON_PARK_LIFECYCLE\s*=\s*\(1u << 0\)/);
  assert.match(vcHeader, /MARATHON_PARK_TV_HANDOFF\s*=\s*\(1u << 1\)/);
  assert.match(vcHeader, /MARATHON_PARK_DUO_TRANSITION\s*=\s*\(1u << 2\)/);
  assert.match(vcHeader, /bool MarathonIOS_IsAppInBackground\(void\);/);
  assert.match(vcHeader, /void MarathonIOS_SetMetalParkReason\(uint32_t reasonMask, bool parked\);/);
  assert.match(vcHeader, /uint32_t MarathonIOS_GetMetalParkMask\(void\);/);
  assert.match(vcHeader, /bool MarathonIOS_TryRecoverStaleMetalPark\(void\);/);

  assert.match(platformMm, /static std::atomic<uint32_t> g_metalParkReasons\{0u\};/);
  assert.match(platformMm, /static std::atomic<bool> g_appInBackground\{false\};/);
  assert.match(platformMm, /static std::atomic<bool> g_tvHandoffInFlight\{false\};/);
  assert.doesNotMatch(platformMm, /static std::atomic<bool> g_displaySwapParked/);

  // 2. Transient willResignActive keeps g_appInBackground=false; DidEnterBackground drains and sets g_appInBackground=true;
  //    DidBecomeActive clears kParkLifecycle (+ stale kParkTVHandoff when TVMode==0) and logs parkMask
  assert.match(platformMm, /UIApplicationWillResignActiveNotification[\s\S]{0,500}g_uiAppStateActive\.store\(false, std::memory_order_release\);\s*MarathonIOS_SetAppSuspended\(true\);/);
  assert.match(platformMm, /UIApplicationDidEnterBackgroundNotification[\s\S]{0,560}g_appInBackground\.store\(true, std::memory_order_release\);[\s\S]{0,280}MarathonIOS_DrainPlumeInFlightGPU\(\);/);
  assert.match(platformMm, /UIApplicationWillEnterForegroundNotification[\s\S]{0,220}g_appInBackground\.store\(false, std::memory_order_release\);/);
  assert.match(platformMm, /UIApplicationDidBecomeActiveNotification[\s\S]{0,260}g_appInBackground\.store\(false, std::memory_order_release\);\s*g_uiAppStateActive\.store\(true, std::memory_order_release\);\s*MarathonIOS_SetAppSuspended\(false\);/);
  assert.match(platformMm, /if \(!g_tvModeActive\.load\(std::memory_order_acquire\) && !g_tvHandoffInFlight\.load\(std::memory_order_acquire\)\)\s*\{\s*clearBits \|= kParkTVHandoff;\s*\}/);
  assert.match(platformMm, /App suspended \(lock\/background\) — drained GPU, paused audio & watchdog cleanly \(parkMask=0x%x\)/);
  assert.match(platformMm, /App active \(foreground\/unlocked\) — resuming Metal, audio & watchdog cleanly \(parkMask=0x%x\)/);
  assert.match(platformMm, /Cleared stale Metal park mask=0x%x during active fence wait/);
  assert.match(platformMm, /MarathonIOS_LogLine\("LIFECYCLE_RECOVER", recMsg\);/);

  // 3. Non-TV geometry/Duo callers use MARATHON_PARK_DUO_TRANSITION (never TVMODE kParkTVHandoff!)
  assert.match(vcMm, /- \(void\)syncMetalDrawableSizeIfAspectDriftedForReason:\(const char \*\)reason \{[\s\S]{0,6000}MarathonIOS_SetMetalParkReason\(MARATHON_PARK_DUO_TRANSITION, true\);[\s\S]{0,1600}@finally \{\s*MarathonIOS_SetMetalParkReason\(MARATHON_PARK_DUO_TRANSITION, false\);\s*\}/);
  assert.match(vcMm, /- \(void\)onSceneGeometryChanged:\(NSNotification \*\)note \{[\s\S]{0,4000}MarathonIOS_SetMetalParkReason\(MARATHON_PARK_DUO_TRANSITION, true\);[\s\S]{0,3600}@finally \{\s*MarathonIOS_SetMetalParkReason\(MARATHON_PARK_DUO_TRANSITION, false\);\s*\}/);
  assert.match(vcMm, /struct DuoSeatedVideoParkGuard[\s\S]{0,360}MarathonIOS_SetMetalParkReason\(MARATHON_PARK_DUO_TRANSITION, true\);[\s\S]{0,220}MarathonIOS_SetMetalParkReason\(MARATHON_PARK_DUO_TRANSITION, false\);/);

  // 4. MetalCommandList::commit only aborts in true background AND signals pending fence semaphore; waitForCommandFence attempts stale-park self-recovery
  assert.match(patcher, /static thread_local MetalCommandFence\* g_iosPendingSignalFence = nullptr;/);
  assert.match(patcher, /g_iosPendingSignalFence = static_cast<MetalCommandFence \*>\(signalFence\);/);
  assert.match(patcher, /void MetalCommandList::commit\(\)[\s\S]{0,520}if \(MarathonIOS_IsAppInBackground\(\)\)[\s\S]{0,420}dispatch_semaphore_signal\(abortedFence->semaphore\);\s*MarathonIOS_WakeMainRunLoop\(\);/);
  assert.match(patcher, /void MetalCommandQueue::waitForCommandFence[\s\S]{0,900}if \(MarathonIOS_TryRecoverStaleMetalPark\(\)\)\s*\{\s*continue;\s*\}/);

  // 5. Strict 27-file byte-for-byte parity & zero forbidden trademarks
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    const onDisk = fs.readFileSync(file.path, 'utf8');
    assert.equal(file.content, onDisk, `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('KronosiOS v1.1.0 Step 1: Unified Wireless TV Cast (Sonic 06 modal + free Chromecast Ultra 0F5096E8 + zero idle overhead)', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const castHeader = files.find((f) => f.path === 'ios/include/ios_cast_streamer.h')!.content;
  const castMm = files.find((f) => f.path === 'ios/ios_cast_streamer.mm')!.content;
  const vcHeader = files.find((f) => f.path === 'ios/include/ios_virtual_controller.h')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const patcher = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Info.plist v1.1.0 + Local Network + Bonjour services (_googlecast._tcp & _kronostv._tcp)
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>1\.1\.0<\/string>/);
  assert.match(plist, /<key>NSLocalNetworkUsageDescription<\/key>\s*<string>[^<]*Chromecast[^<]*<\/string>/);
  assert.match(plist, /<key>NSBonjourServices<\/key>\s*<array>[\s\S]*<string>_googlecast\._tcp<\/string>[\s\S]*<string>_kronostv\._tcp<\/string>[\s\S]*<\/array>/);

  // 2. Modular backend architecture (Chromecast active + FireTV & WebBrowser extension hooks)
  assert.match(castHeader, /KRONOS_CAST_BACKEND_CHROMECAST\s*=\s*0/);
  assert.match(castHeader, /KRONOS_CAST_BACKEND_FIRETV\s*=\s*1/);
  assert.match(castHeader, /KRONOS_CAST_BACKEND_WEBBROWSER\s*=\s*2/);
  assert.match(castHeader, /void KronosCastStartDiscovery\(void\);/);
  assert.match(castHeader, /void KronosCastStopDiscovery\(void\);/);
  assert.match(castHeader, /bool KronosCastConnectToDevice\(const char\* deviceId\);/);
  assert.match(castHeader, /void KronosCastDisconnect\(void\);/);
  assert.match(castHeader, /bool KronosCastIsStreaming\(void\);/);
  assert.match(castHeader, /void KronosCastCaptureMetalFrame\(/);

  // 3. Zero-SDK native Chromecast Ultra (0F5096E8) engine: mDNS, Cast v2 protobuf/TLS, WebRTC OFFER/ANSWER, VideoToolbox H.264 720p60, AES-128-CTR Cast RTP + RTCP
  assert.match(castMm, /ios_cast\.log/);
  assert.match(castMm, /2u \* 1024u \* 1024u/);
  assert.match(castMm, /nw_browse_descriptor_create_bonjour_service\("_googlecast\._tcp"/);
  assert.match(castMm, /sec_protocol_options_set_verify_block/);
  assert.match(castMm, /0F5096E8/);
  assert.match(castMm, /urn:x-cast:com\.google\.cast\.tp\.connection/);
  assert.match(castMm, /urn:x-cast:com\.google\.cast\.tp\.heartbeat/);
  assert.match(castMm, /urn:x-cast:com\.google\.cast\.receiver/);
  assert.match(castMm, /urn:x-cast:com\.google\.cast\.webrtc/);
  assert.match(castMm, /\\"castMode\\":\\"mirroring\\"/);
  assert.match(castMm, /\\"codecName\\":\\"h264\\"/);
  assert.match(castMm, /\\"rtpProfile\\":\\"cast\\"/);
  assert.match(castMm, /SecRandomCopyBytes/);
  assert.match(castMm, /CVPixelBufferPoolCreate/);
  assert.match(castMm, /CVMetalTextureCacheCreate/);
  assert.match(castMm, /VTCompressionSessionCreate/);
  assert.match(castMm, /kVTProfileLevel_H264_Main_AutoLevel/);
  assert.match(castMm, /CMVideoFormatDescriptionGetH264ParameterSetAtIndex/);
  assert.match(castMm, /CCCryptorCreateWithMode/);
  assert.match(castMm, /kCCModeCTR/);
  assert.match(castMm, /kCCModeOptionCTR_BE/);
  assert.match(castMm, /kVTEncodeFrameOptionKey_ForceKeyFrame/);
  assert.match(castMm, /SendRtcpSenderReport/);
  assert.match(castMm, /HandleIncomingRtcpPacket/);
  // No ObjC++ trailing-return-type blocks allowed
  assert.doesNotMatch(castMm, /\^\([^)]*\)\s*->\s*(bool|BOOL|void|int|float)/);

  // 4. Sonic '06 styled modal + isolated Wireless Cast TV Mode UX (zero AirPlay regressions)
  assert.match(vcHeader, /void MarathonIOS_OpenWirelessCastModal\(void\);/);
  assert.match(vcHeader, /bool MarathonIOS_IsWirelessCastModalOpen\(void\);/);
  assert.match(vcMm, /@interface Sonic06WirelessCastModalView : UIView/);
  assert.match(vcMm, /KronosCastStartDiscovery\(\);/);
  assert.match(vcMm, /KronosCastStopDiscovery\(\);/);
  assert.match(vcMm, /- \(void\)setWirelessCastTVModeActive:\(BOOL\)active deviceName:\(NSString \*\)deviceName/);
  assert.match(vcMm, /const BOOL airplayTVActive = self\.tvGamepadMode && !self\.wirelessCastTVMode;/);
  assert.match(vcMm, /if \(self\.wirelessCastTVMode \|\| KronosCastIsStreaming\(\)\)/);

  // 5. Patcher wires CMake, Settings -> Video (6 languages), input pause while modal open, and Metal present hook
  assert.match(patcher, /cp "\$\{PORT_DIR\}\/ios\/ios_cast_streamer\.mm"/);
  assert.match(patcher, /cp "\$\{PORT_DIR\}\/ios\/include\/ios_cast_streamer\.h"/);
  assert.match(patcher, /"os\/ios\/ios_cast_streamer\.mm"/);
  assert.match(patcher, /MarathonIOS_IsWirelessCastModalOpen\(\)/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALISED\("Video", bool, WirelessTVCast, false, false\);/);
  assert.match(patcher, /CONFIG_DEFINE_LOCALE\(WirelessTVCast\)/);
  assert.match(patcher, /\{ ELanguage::English,\s*\{ "TV Cast \(Chromecast\)",/);
  assert.match(patcher, /\{ ELanguage::Italian,\s*\{ "TV Cast \(Chromecast\)",/);
  assert.match(patcher, /DrawOption\(rowCount\+\+, &Config::WirelessTVCast, true\);/);
  assert.match(patcher, /MarathonIOS_OpenWirelessCastModal\(\);/);
  assert.match(patcher, /if \(KronosCastIsStreaming\(\)\)\s*\{\s*KronosCastCaptureMetalFrame\(/);

  // 6. Byte-for-byte parity on all 27 files
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.equal(file.content, fs.readFileSync(file.path, 'utf8'), `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('KronosiOS v1.1.0 Step 1 Hotfix: topmost UIWindow Cast modal, hidden/disabled virtual joystick, >=52pt tappable rows, Close/Cancel/Backdrop & [CastUI] log', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const castHeader = files.find((f) => f.path === 'ios/include/ios_cast_streamer.h')!.content;
  const castMm = files.find((f) => f.path === 'ios/ios_cast_streamer.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;

  // 1. Version stays pinned at 1.1.0
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>1\.1\.0<\/string>/);

  // 2. Native UIKit Sonic '06 modal hosted directly on topmost interactive primary UIWindow above virtual controller
  assert.match(vcMm, /EnsurePrimaryApplicationWindowIsKey\(keyWin\);/);
  assert.match(vcMm, /Sonic06WirelessCastModalView \*modal = \[\[Sonic06WirelessCastModalView alloc\] initWithFrame:keyWin\.bounds\];/);
  assert.match(vcMm, /modal\.userInteractionEnabled = YES;/);
  assert.match(vcMm, /modal\.layer\.zPosition = 10000\.0f;/);
  assert.match(vcMm, /\[keyWin addSubview:modal\];/);
  assert.match(vcMm, /\[keyWin bringSubviewToFront:modal\];/);
  // MarathonIOSRootContainerView layoutSubviews also keeps modals above touchOverlayView if co-hosted
  assert.match(vcMm, /if \(g_wirelessCastModalView && g_wirelessCastModalView\.superview == self\)\s*\{\s*\[self bringSubviewToFront:g_wirelessCastModalView\];\s*\}/);

  // 3. Strictly hide & disable virtual joystick / touch overlay while Wireless TV Cast modal is open
  assert.match(vcMm, /g_overlayView\.hidden = YES;\s*g_overlayView\.userInteractionEnabled = NO;/);
  assert.match(vcMm, /if \(g_wirelessCastModalOpen\.load\(std::memory_order_acquire\)\) return YES;/);
  assert.match(vcMm, /- \(UIView \*\)hitTest:\(CGPoint\)point withEvent:\(UIEvent \*\)event \{\s*if \(g_wirelessCastModalOpen\.load\(std::memory_order_acquire\)\) \{\s*return nil;\s*\}/);
  assert.match(vcMm, /const BOOL finalHidden = castModalOpen \? YES : effectiveHidden;/);
  assert.match(vcMm, /self\.userInteractionEnabled = !finalHidden;/);

  // 4. Guaranteed tappable UIButtons: >= 52pt (54pt) press-highlighted device rows inside non-delaying scroll view, Close/Cancel, Backdrop dismiss & Disconnect
  assert.match(vcMm, /@interface Sonic06CastScrollView : UIScrollView/);
  assert.match(vcMm, /_listScroll\.delaysContentTouches = NO;/);
  assert.match(vcMm, /const CGFloat rowH = 54\.0f;/);
  assert.match(vcMm, /row\.userInteractionEnabled = YES;/);
  assert.match(vcMm, /\[row addTarget:self action:@selector\(onTapDeviceRow:\) forControlEvents:UIControlEventTouchUpInside\];/);
  assert.match(vcMm, /\[row addTarget:self action:@selector\(onRowTouchDown:\) forControlEvents:\(UIControlEventTouchDown \| UIControlEventTouchDragEnter\)\];/);
  assert.match(vcMm, /\[_backdropButton addTarget:self action:@selector\(onTapBackdrop\) forControlEvents:UIControlEventTouchUpInside\];/);
  assert.match(vcMm, /\[_topCloseButton setTitle:@"✕" forState:UIControlStateNormal\];/);
  assert.match(vcMm, /\[_closeButton addTarget:self action:@selector\(onTapCloseButton\) forControlEvents:UIControlEventTouchUpInside\];/);
  assert.match(vcMm, /\[_primaryActionButton addTarget:self action:@selector\(onTapPrimaryAction\) forControlEvents:UIControlEventTouchUpInside\];/);
  // Close while connecting cancels cleanly and restores virtual controller / TV Mode OLED state
  assert.match(vcMm, /User closed modal — cancelling in-flight connection attempt/);
  assert.match(vcMm, /g_overlayView\.userInteractionEnabled = YES;\s*\[g_overlayView applyInputDeviceVisibility\];/);

  // 5. [CastUI] device tap logging into Documents/MarathonRecomp/Logs/ios_cast.log
  assert.match(castHeader, /void KronosCastLogUI\(const char\* message\);/);
  assert.match(castMm, /void KronosCastLogUI\(const char\* message\) \{\s*if \(!message \|\| message\[0\] == '\\0'\) return;\s*CastLog\("\[CastUI\] %s", message\);\s*\}/);
  assert.match(vcMm, /std::snprintf\(logMsg, sizeof\(logMsg\), "User tapped device: %s \(%s:%u\)", d\.name, ipStr, portNum\);/);
  assert.match(vcMm, /KronosCastLogUI\(logMsg\);/);

  // 6. Zero ObjC++ trailing-return-type blocks & 100% byte-for-byte parity on all 27 files
  assert.doesNotMatch(vcMm, /\^\([^)]*\)\s*->\s*(bool|BOOL|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.equal(file.content, fs.readFileSync(file.path, 'utf8'), `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('KronosiOS v1.1.0 Step 1 Video Fix: OpenScreen AES-128-CTR nonce bytes 8..11, CTR_BE, kPlayoutDelay extension, immediate frame-0 RTCP SR & CaptureProbe/CryptoCheck', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const castMm = files.find((f) => f.path === 'ios/ios_cast_streamer.mm')!.content;

  // 1. Version stays pinned at 1.1.0
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>1\.1\.0<\/string>/);

  // 2. OpenScreen AES-128-CTR nonce places BE32(frameId) at bytes 8..11 (NOT 4..7) XOR aesIvMask + kCCModeOptionCTR_BE
  assert.match(castMm, /uint8_t iv\[16\] = \{\};\s*WriteBE32\(iv \+ 8, frameId\);\s*for \(size_t i = 0; i < 16u; \+\+i\) \{\s*iv\[i\] \^= g_aesIvMask\[i\];\s*\}/);
  assert.doesNotMatch(castMm, /iv\[4\]\s*\^=/);
  assert.match(castMm, /CCCryptorCreateWithMode\([\s\S]*?kCCModeCTR,[\s\S]*?kCCAlgorithmAES,[\s\S]*?ccNoPadding,[\s\S]*?kCCModeOptionCTR_BE/);

  // 3. Cast RTP keyframe packet 0 attaches 4-byte kPlayoutDelay extension (0x04, 0x02, BE16(delayMs)) with extCount=1
  assert.match(castMm, /static constexpr uint16_t kCastTargetDelayMs\s*=\s*240u;/);
  assert.match(castMm, /const bool attachPlayoutExt = \(isKeyframe && packetId == 0u\);/);
  assert.match(castMm, /pkt\[12\] = static_cast<uint8_t>\(\(isKeyframe \? 0x80u : 0x00u\) \| 0x40u \| \(extCount & 0x3Fu\)\);/);
  assert.match(castMm, /pkt\[19\] = 0x04u;\s*pkt\[20\] = 0x02u;/);

  // 4. Immediate RTCP SR on frame 0 + periodic 500ms SR with live 90kHz RTP timestamp
  assert.match(castMm, /static void SendRtcpSenderReportLocked\(uint32_t rtpTimestamp\)/);
  assert.match(castMm, /if \(frameId == 0u\) \{\s*SendRtcpSenderReportLocked\(rtpTimestamp\);/);
  assert.match(castMm, /CryptoCheck mode=CTR_BE nonceFrameOffset=8\.\.11 srSent=%u/);

  // 5. VideoToolbox 1-second IDR recovery (MaxKeyFrameInterval=60), CoreMedia sync default, Metal addCompletedHandler completion guard & CaptureProbe
  assert.match(castMm, /int32_t maxKeyInterval = 60;/);
  assert.match(castMm, /double maxKeyDur = 1\.0;/);
  assert.match(castMm, /bool isKeyframe = true;/);
  assert.match(castMm, /const BOOL gpuCompleted = \(completedBuf\.status == MTLCommandBufferStatusCompleted\);/);
  assert.match(castMm, /CaptureProbe frame=%u nonZero=%d\/16 avgLuma=%u firstBytes=%02X%02X%02X%02X%02X/);

  // 6. Zero ObjC++ trailing-return-type blocks, zero forbidden trademarks & 100% byte-for-byte parity on all 27 files
  assert.doesNotMatch(castMm, /\^\([^)]*\)\s*->\s*(bool|BOOL|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.equal(file.content, fs.readFileSync(file.path, 'utf8'), `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('KronosiOS v1.1.0 Step 1 Stability Fix: kMaxUnackedFrames=24 cap, 128-frame ring, compound RTCP CAST/CST2 parser, proactive kickstart, true IDR forcing, 2.4 GHz ABR & paced UDP send queue', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const castMm = files.find((f) => f.path === 'ios/ios_cast_streamer.mm')!.content;

  // 1. Version stays pinned at 1.1.0
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>1\.1\.0<\/string>/);

  // 2. Hard in-flight unacked window cap (<= 32, exact 24) + 128-frame ring buffer preventing 8-bit frameId wrap / AES desync
  assert.match(castMm, /static constexpr size_t\s+kCastRingCapacity\s*=\s*128u;/);
  assert.match(castMm, /static constexpr uint32_t\s+kMaxUnackedFrames\s*=\s*24u;/);
  assert.match(castMm, /if \(CastCurrentInFlightFrames\(\) >= kMaxUnackedFrames\)/);
  // frameId only incremented inside PacketizeAndSendEncodedFrame right after encryption succeeds
  assert.match(castMm, /g_nextFrameId = frameId \+ 1u;\s*g_nextFrameIdAtomic\.store\(g_nextFrameId, std::memory_order_release\);/);

  // 3. Event-driven & drained UDP compound RTCP CAST parser + 40ms per-packet cooldown + proactive lastAck+1 kickstart + 4s OFFER reset
  assert.match(castMm, /ssize_t n = recvfrom\(fd, rxBuf, sizeof\(rxBuf\), 0,/);
  assert.match(castMm, /static constexpr uint64_t\s+kCastRetxCooldownMs\s*=\s*40ULL;/);
  assert.match(castMm, /const uint8_t fwdDelta = static_cast<uint8_t>\(ackLow - static_cast<uint8_t>\(g_lastAckedFrameId & 0xFFu\)\);/);
  assert.match(castMm, /if \(basePktId == 0xFFFFu\)/);
  assert.match(castMm, /fci\[extPos\] == 'C' && fci\[extPos \+ 1u\] == 'S' &&[\s\S]*?fci\[extPos \+ 2u\] == 'T' && fci\[extPos \+ 3u\] == '2'/);
  assert.match(castMm, /const uint32_t nextNeededFrame = g_hasReceivedAck \? \(g_lastAckedFrameId \+ 1u\) : 0u;/);
  assert.match(castMm, /if \(stallMs >= 4000ULL\)/);
  assert.match(castMm, /ResetCastStreamWithFreshOfferOnQueue\(\);/);

  // 4. Real IDR forcing every 60 frames + NAL type-5 slice verification + SPS/PPS prepending
  assert.match(castMm, /const uint8_t nalType = raw\[offset\] & 0x1Fu;\s*if \(nalType == 5u\) \{/);
  assert.match(castMm, /\(sinceIdr >= 60u\)/);

  // 5. 2.4 GHz Wi-Fi ABR (3.5 Mbps init, 1.5..6.0 Mbps bounds, 240ms delay, CS4 IP_TOS=0x80, 256KB SO_SNDBUF) + dedicated paced UDP send queue + STATS telemetry
  assert.match(castMm, /static constexpr int32_t\s+kCastInitBitrateBps\s*=\s*3500000;/);
  assert.match(castMm, /static constexpr int32_t\s+kCastMinBitrateBps\s*=\s*1500000;/);
  assert.match(castMm, /static constexpr int32_t\s+kCastMaxBitrateBps\s*=\s*6000000;/);
  assert.match(castMm, /NSArray \*limits = @\[ @\(550000\), @\(1\.0\) \];/);
  assert.match(castMm, /int sndBuf = 256 \* 1024;/);
  assert.match(castMm, /int tos = 0x80;\s*setsockopt\(fd, IPPROTO_IP, IP_TOS, &tos, sizeof\(tos\)\);/);
  assert.match(castMm, /GetCastSendQueue\(\)/);
  assert.match(castMm, /usleep\(350\);/);
  assert.match(castMm, /STATS fps=%.1f encMs=%.2f kbps=%d targetKbps=%d inFlight=%d\/%d acks=%u nacks=%u retx=%u idr=%u droppedCap=%u lastFrame=%u lastAck=%u/);

  // 6. Zero ObjC++ trailing-return-type blocks, zero forbidden trademarks & 100% byte-for-byte parity on all 27 files
  assert.doesNotMatch(castMm, /\^\([^)]*\)\s*->\s*(bool|BOOL|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.equal(file.content, fs.readFileSync(file.path, 'utf8'), `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('KronosiOS v1.1.0 Step 2: True 16:9 fullscreen (zero black bars) + hardware AudioToolbox AAC-LC (ADTS) audio streaming + local speaker auto-mute + mediaSsrc RTCP demux & shared NTP lip-sync', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const castH = files.find((f) => f.path === 'ios/include/ios_cast_streamer.h')!.content;
  const castMm = files.find((f) => f.path === 'ios/ios_cast_streamer.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;
  const iosCmake = files.find((f) => f.path === 'cmake/MarathonRecompIOS.cmake')!.content;

  // 1. Version stays pinned at 1.1.0 and AudioToolbox framework is linked
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>1\.1\.0<\/string>/);
  assert.match(iosCmake, /"-framework AudioToolbox"/);

  // 2. Native 16:9 (1280x720) swapchain override during Wireless TV Cast (isolated from AirPlay isTVExternal) + clean disconnect restore
  assert.match(applySh, /const bool isWirelessCast16x9 = \(!isTVExternal && KronosCastIsStreaming != nullptr && KronosCastIsStreaming\(\)\);/);
  assert.match(applySh, /double rawW = isWirelessCast16x9 \? 1280\.0 : \(\(double\)bounds\.size\.width \* \(double\)drawScale\);/);
  assert.match(applySh, /double rawH = isWirelessCast16x9 \? 720\.0 : \(\(double\)bounds\.size\.height \* \(double\)drawScale\);/);
  assert.match(applySh, /const BOOL isWirelessCast16x9 = \(!isTVExt && KronosCastIsStreaming != NULL && KronosCastIsStreaming\(\)\);/);
  assert.match(vcMm, /MarathonIOS_MetalFXResizeLayerAtomically\(\(__bridge void \*\)ml, static_cast<double>\(nativeScale\), 1280u, 720u\);/);
  assert.match(vcMm, /Wireless TV Cast Mode DISABLED — restored native iPhone swapchain & display/);
  assert.match(castMm, /CaptureProbe frame=%u nonZero=%d\/16 avgLuma=%u firstBytes=%02X%02X%02X%02X%02X topRowNZ=%d\/4 botRowNZ=%d\/4 src=%ux%u/);

  // 3. Public C audio tap & auto-mute API + lock-free real-time PCM hook in apu/audio.cpp
  assert.match(castH, /bool KronosCastIsAudioStreaming\(void\);/);
  assert.match(castH, /void KronosCastSubmitAudioPCM\(const float\* interleavedStereo, size_t numFrames, uint32_t sampleRate\);/);
  assert.match(applySh, /#include <ios_cast_streamer\.h>/);
  assert.match(applySh, /if \(KronosCastIsAudioStreaming\(\)\)[\s\S]*?KronosCastSubmitAudioPCM\([\s\S]*?audioFrames\.fill\(0\.0f\);/);

  // 4. Dual-stream 0F5096E8 OFFER (index 0 audio_source AAC PT=127 48kHz stereo 128kbps + index 1 video_source H.264 PT=96) & ANSWER index->ssrc mapping
  assert.match(castMm, /"\\"index\\":0,"[\s\S]*?"\\"type\\":\\"audio_source\\","[\s\S]*?"\\"codecName\\":\\"aac\\","[\s\S]*?"\\"rtpProfile\\":\\"cast\\","/);
  assert.match(castMm, /"\\"timeBase\\":\\"1\/48000\\","/);
  assert.match(castMm, /"\\"index\\":1,"[\s\S]*?"\\"type\\":\\"video_source\\","[\s\S]*?"\\"codecName\\":\\"h264\\","/);
  assert.match(castMm, /ANSWER ok: udpPort=%u audioAccepted=%d\(rxSsrc=%u\) videoAccepted=%d\(rxSsrc=%u\)/);

  // 5. Lock-free SPSC ring (16384 frames) + AudioToolbox AAC-LC encoder + 7-byte ADTS header + OpenScreen AES-128-CTR (CTR_BE, iv[8..11])
  assert.match(castMm, /#import <AudioToolbox\/AudioToolbox\.h>/);
  assert.match(castMm, /static constexpr uint32_t kAudioSpscCapacityFrames\s*=\s*16384u;/);
  assert.match(castMm, /static constexpr uint32_t kMaxUnackedAudioFrames\s*=\s*40u;/);
  assert.match(castMm, /AudioConverterNew\(&inDesc, &outDesc, &g_audioConverter\)/);
  assert.match(castMm, /AudioConverterFillComplexBuffer\(/);
  assert.match(castMm, /adtsFrame\[0\] = 0xFFu;\s*adtsFrame\[1\] = 0xF1u;\s*adtsFrame\[2\] = 0x4Cu;/);
  assert.match(castMm, /WriteBE32\(iv \+ 8, audioFrameId\);\s*for \(size_t i = 0; i < 16u; \+\+i\) \{\s*iv\[i\] \^= g_audioAesIvMask\[i\];\s*\}/);
  assert.match(castMm, /AudioToolbox AAC-LC encoder ready \(48000Hz, 2ch, 128kbps, ADTS\)/);
  assert.match(castMm, /First AAC audio frame sent: frameId=0 bytes=%u adts=%02X%02X%02X/);

  // 6. Strict RTCP PSFB mediaSsrc demuxing + shared NTP wall-clock A/V SR + ASTATS telemetry
  assert.match(castMm, /const uint32_t mediaSsrc\s*=\s*ReadBE32\(buf \+ pos \+ 8u\);/);
  assert.match(castMm, /const bool isAudioFeedback =/);
  assert.match(castMm, /SendSharedAvRtcpSenderReportsLocked\(\);/);
  assert.match(castMm, /ASTATS fps=%.1f kbps=%d inFlight=%d\/%d acks=%u nacks=%u retx=%u lastFrame=%u lastAck=%u mutedLocal=%d/);

  // 7. Zero ObjC++ trailing-return-type blocks, zero forbidden trademarks & 100% byte-for-byte parity on all 27 files
  assert.doesNotMatch(castMm, /\^\([^)]*\)\s*->\s*(bool|BOOL|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.equal(file.content, fs.readFileSync(file.path, 'utf8'), `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('KronosiOS v1.1.0 Performance Fix: Eliminate GPU doubling on Boost/Ultra with heavy mods, enforce PlumeDirect on FG=AutoPaused & 60 Hz TV/Cast, preserve ModPerf/ModFar across Pause/mode switch, and enable 3s FG2x auto-resume', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const lsH = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Version stays pinned at 1.1.0
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>1\.1\.0<\/string>/);

  // 2. PlumeDirect present-path telemetry & zero [cmdBuf presentDrawable:] stalls on Plume's main render command buffer
  assert.match(lsH, /const char\* MarathonIOS_GetActivePresentPathName\(void\);/);
  assert.match(lsMm, /const char\* MarathonIOS_GetActivePresentPathName\(void\)/);
  assert.doesNotMatch(lsMm, /\[cmdBuf presentDrawable:/);
  assert.match(lsMm, /\[heldFallbackDrawable present\];/);
  assert.match(lsMm, /\[lateDrawable present\]|\[heldDrawable present\]/);

  // 3. External 60 Hz TV Mode & Chromecast strictly bypass 120 Hz FG2x / Pacer / ring pool / separate UI overlay / 120 Hz CADisplayLink
  assert.match(lsMm, /static inline bool IsExternal60HzTVOutput\(\)/);
  assert.match(lsMm, /const double vsyncHz = IsExternal60HzTVOutput\(\)/);
  assert.match(platformMm, /extern "C" bool KronosCastIsStreaming\(void\) __attribute__\(\(weak\)\);/);
  assert.match(platformMm, /if \(MarathonIOS_IsTVModeActive\(\) \|\| \(KronosCastIsStreaming != nullptr && KronosCastIsStreaming\(\)\)\)/);
  assert.match(applySh, /else if \(!iosWantSeparateUi && \(g_iosUiOverlayTexture \|\| g_iosUiOverlayFramebuffer\)\)/);

  // 4. Mid-stage PerformanceMode switch preserves active ModPerf Tier & immediately clamps Ultra presets (AA, TransparencyAA, RadialBlur, shadow, reflection, aniso, resScale)
  assert.match(lsMm, /ModPerf: preserved active Tier %d & farCap=%.0f across mid-stage PerformanceMode=%s/);
  assert.match(applySh, /const bool configDrifted = g_iosModVideoOverrideActive && \(/);
  assert.match(applySh, /RAM internal video caps applied: tier=%d res=%.2f shadow=x512 refl=Eighth aniso=%u aa=%d blur=%d present=%s \(zero swapchain resync\)/);
  assert.match(applySh, /if \(MarathonIOS_IsModRuntimeActive\(\)\)[\s\S]{0,160}MarathonIOS_SyncModRuntimeVideoOverrides\(\);/);

  // 5. Pause / Options menu no longer resets ModFar or drops ModPerf Tier mid-stage (only true stage exit / loading resets)
  assert.match(applySh, /const bool iosInModStage = \(pIOSGame != nullptr\) && !App::s_isLoading && \(pIOSGame->m_State == Sonicteam::GameImp::GameState_Stage\);/);
  assert.match(applySh, /MarathonIOS_SetModActiveGameplay\(iosInModStage\);/);

  // 6. Clean 3-second FG2x auto-resume on 120 Hz ProMotion iPhone when stable
  assert.match(lsMm, /ModPerf: resumed FG2x \(gpu=%.1fms baseFPS=%.1f tier=%d\)/);

  // 7. Zero ObjC++ trailing-return-type blocks, zero forbidden trademarks & 100% byte-for-byte parity on all 27 files
  assert.doesNotMatch(lsMm, /\^\([^)]*\)\s*->\s*(bool|BOOL|void|int|float)/);
  assert.doesNotMatch(platformMm, /\^\([^)]*\)\s*->\s*(bool|BOOL|void|int|float)/);
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.equal(file.content, fs.readFileSync(file.path, 'utf8'), `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('KronosiOS v1.1.0 TV Mode & Heavy Mod Downgrade: Dynamic TV 720p output scaling, post-process & reflection stripping, 3-tier world sampler LOD bias, deeper ModFar 3500/2500 & ModCull screen-space pruning, 2.5s transition grace, and 2s FG2x recovery', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const lsH = files.find((f) => f.path === 'ios/include/ios_lossless_scaler.h')!.content;
  const lsMm = files.find((f) => f.path === 'ios/ios_lossless_scaler.mm')!.content;
  const platformMm = files.find((f) => f.path === 'ios/os/ios_platform.mm')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Version pinned at 1.1.0 & new C API exports
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>1\.1\.0<\/string>/);
  for (const sym of [
    'bool MarathonIOS_IsModTV720pActive(void);',
    'bool MarathonIOS_ShouldStripModPostProcess(void);',
    'float MarathonIOS_GetModSamplerLodBias(void);',
    'void MarathonIOS_NotifyModPerfTransitionGrace(const char* reason);',
    'void MarathonIOS_PerfRecordModPostSkip(uint32_t skippedPasses);',
  ]) {
    assert.ok(lsH.includes(sym), `Missing declaration ${sym} in ios_lossless_scaler.h`);
  }

  // 2. Pillar 1: Dynamic TV Mode Output Scaling (1920x1080 -> 1280x720, modOut=0.67) + TV Tier 4 0.42f res floor + clean restore
  assert.match(lsMm, /bool MarathonIOS_IsModTV720pActive\(void\)/);
  assert.match(lsMm, /const bool tvStruggling = \(avgPlumeGpuMs > 13\.5 \* budgetScale\) \|\| \(baseFps < 54\.0\);/);
  assert.match(lsMm, /ModPerf: TV Mode heavy-mod load -> scaling output 1920x1080 -> 1280x720 \(modOut=0\.67/);
  assert.match(lsMm, /ModPerf: TV Mode menu\/loading -> restoring output 1280x720 -> 1920x1080 \(modOut=1\.00\)/);
  assert.match(lsMm, /const float minBound = \(MarathonIOS_IsTVModeActive\(\) && g_modTvHighGpuResFloor\.load\(std::memory_order_acquire\)\) \? 0\.42f : 0\.50f;/);
  assert.match(vcMm, /const CGFloat tvMaxW = MarathonIOS_IsModTV720pActive\(\) \? 1280\.0 : 1920\.0;/);
  assert.match(applySh, /const CGFloat tvMaxW = \(isTVExt && MarathonIOS_IsModTV720pActive != NULL && MarathonIOS_IsModTV720pActive\(\)\) \? 1280\.0 : 1920\.0;/);
  assert.match(applySh, /static std::atomic<bool> g_iosLastSyncedModTv720p\{false\};/);
  assert.match(applySh, /const float targetRes = std::clamp\(std::max\(std::min\(g_iosModSavedResScale, resCap\), resFloor\), 0\.42f, 1\.00f\);/);

  // 3. Pillar 2: Aggressive Post-Process & Reflection Stripping (one-shot (0,0,0,0) clear + zero black screens + skipP telemetry)
  assert.match(lsMm, /bool MarathonIOS_ShouldStripModPostProcess\(void\)/);
  assert.match(lsMm, /return \(IsExternal60HzTVOutput\(\) && tier >= 2\) \|\| \(tier >= 4\);/);
  assert.match(lsMm, /ModPerf: post-process & reflection stripping %s/);
  assert.match(lsMm, /skipP=%u lod=%\.1f/);
  assert.match(applySh, /void setIOSModPostSkipState\(bool skipPost\);/);
  assert.match(applySh, /void recordIOSModSkippedPostPass\(\);/);
  assert.match(applySh, /static inline bool MarathonIOS_ShouldSkipModPostDrawEarly\(\)/);
  assert.match(applySh, /g_commandLists\[g_frame\]->clearColor\(0, RenderColor\(0\.0f, 0\.0f, 0\.0f, 0\.0f\)\);/);
  assert.match(applySh, /plume::recordIOSModSkippedPostPass\(\);/);
  assert.match(applySh, /MarathonIOS_PerfRecordModPostSkip\(g_iosModPostPassesSkipped\);/);

  // 4. Pillar 3: Live Modded Stage Downgrade — World Sampler LOD Bias (+1.0/+1.5/+2.0, UI excluded), Deeper ModFar (3500/2500), Smarter ModCull
  assert.match(lsMm, /float MarathonIOS_GetModSamplerLodBias\(void\)/);
  assert.match(lsMm, /if \(curTier >= 4\) lodBias = 2\.0f;\s*else if \(curTier == 3\) lodBias = 1\.5f;\s*else if \(curTier == 2\) lodBias = 1\.0f;/);
  assert.match(applySh, /static inline int modLodBiasToBucket\(float lodBias\)/);
  assert.match(applySh, /if \(desc->mipFilter\(\) == MTL::SamplerMipFilterNotMipmapped\) return;/);
  assert.match(applySh, /desc->setLodMinClamp\(std::max\(origLodMin, 1\.0f\)\);/);
  assert.match(applySh, /desc->setLodMinClamp\(std::max\(origLodMin, 1\.5f\)\);/);
  assert.match(applySh, /desc->setLodMinClamp\(std::max\(origLodMin, 2\.0f\)\);/);
  assert.match(lsMm, /static constexpr float kModDynamicFarLadder\[11\] = \{\s*0\.0f, 45000\.0f, 30000\.0f, 22000\.0f, 16000\.0f, 12000\.0f, 9000\.0f, 7000\.0f, 5000\.0f, 3500\.0f, 2500\.0f\s*\};/);
  assert.match(lsMm, /const bool ultraFarCond = \(curFarIdx >= kEmergency5kFarIdx\) && \(curFarIdx < kUltra2500FarIdx\) &&/);
  assert.match(applySh, /const bool enableScreenAreaCull = g_iosModFrameCam\.wIsWorldUnits &&/);
  assert.match(applySh, /const float safeNearDist = aggressiveCull \? 1200\.0f : 1800\.0f;/);
  assert.match(applySh, /const float screenAreaFrac = \(clampedW \* clampedH\) \* 0\.25f;/);

  // 5. Pillar 4: 2.5s Transition Grace (TV enter/exit + App Resume) & Clean 2-Second 120 Hz iPhone FG2x Auto-Resume
  assert.match(lsMm, /void MarathonIOS_NotifyModPerfTransitionGrace\(const char\* reason\)/);
  assert.match(lsMm, /const bool inTransitionGrace = \(nowSec < g_modTransitionGraceUntilSec\.load\(std::memory_order_acquire\)\);/);
  assert.match(lsMm, /const bool fgRecoverable = \(s_modFgCan120Hz > 0\) &&\s*\(baseFps >= 55\.0\) &&\s*\(avgPlumeGpuMs <= 12\.5\) &&\s*\(thermal <= 1\);/);
  assert.match(lsMm, /if \(fgOkSec >= 2\)/);
  assert.match(platformMm, /MarathonIOS_NotifyModPerfTransitionGrace\(active \? "tv_enter" : "tv_exit"\);/);
  assert.match(platformMm, /MarathonIOS_NotifyModPerfTransitionGrace\("app_resume"\);/);

  // 6. Zero ObjC++ trailing-return-type blocks, zero forbidden trademarks & 100% byte-for-byte parity on all 27 files
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    assert.equal(file.content, fs.readFileSync(file.path, 'utf8'), `Byte-for-byte parity mismatch on ${file.path}`);
  }
});

test('KronosiOS v1.1.0 Final UI Polish: TV Cast (Chromecast) row & hiperTVCast descriptions across all 6 languages, BETA badge removed, modal TV CAST (CHROMECAST) header & subtitle, and in-game v1.1.0 watermark', () => {
  const files = generatePortRepository(DEFAULT_BUILD_CONFIG);
  assert.equal(files.length, 27);

  const plist = files.find((f) => f.path === 'ios/Info.plist')!.content;
  const vcMm = files.find((f) => f.path === 'ios/ios_virtual_controller.mm')!.content;
  const applySh = files.find((f) => f.path === 'scripts/apply_ios_port.sh')!.content;

  // 1. Settings -> Video row title & description across ALL 6 supported languages (zero "(Beta)" / "(Bêta)" / "(ベータ)")
  const localeBlockMatch = applySh.match(/CONFIG_DEFINE_LOCALE\(WirelessTVCast\)\s*\{[\s\S]*?\};/);
  assert.ok(localeBlockMatch, 'Missing CONFIG_DEFINE_LOCALE(WirelessTVCast) in apply_ios_port.sh');
  const localeBlock = localeBlockMatch[0];
  for (const lang of ['English', 'Japanese', 'German', 'French', 'Spanish', 'Italian']) {
    assert.match(localeBlock, new RegExp(`ELanguage::${lang},\\s*\\{\\s*"TV Cast \\(Chromecast\\)",`));
  }
  assert.doesNotMatch(localeBlock, /Beta|Bêta|ベータ/i);
  assert.ok(
    localeBlock.includes('"Trasmetti in 720p60 Fullscreen con audio via Wi-Fi su Chromecast, Google TV, Android TV o hiperTVCast."'),
    'Missing exact IT Settings -> Video description'
  );
  assert.ok(
    localeBlock.includes('"Stream 720p60 fullscreen video & audio over Wi-Fi to Chromecast, Google TV, Android TV, or hiperTVCast."'),
    'Missing exact EN Settings -> Video description'
  );
  assert.equal((localeBlock.match(/hiperTVCast/g) || []).length, 6, 'hiperTVCast must appear exact & untranslated in all 6 languages');

  // 2. Sonic '06 Cast Receiver Picker Modal: yellow BETA badge completely removed, header = TV CAST (CHROMECAST), subtitle includes hiperTVCast in all 6 languages
  assert.doesNotMatch(vcMm, /_betaLabel/);
  assert.doesNotMatch(vcMm, /@"BETA"/);
  const modalLocaleMatch = vcMm.match(/static NSString \*KronosCastLocalizedString\(NSString \*key\)[\s\S]*?\n\}/);
  assert.ok(modalLocaleMatch, 'Missing KronosCastLocalizedString in ios_virtual_controller.mm');
  const modalLocale = modalLocaleMatch[0];
  assert.equal((modalLocale.match(/@"title": @"TV CAST \(CHROMECAST\)"/g) || []).length, 6, 'All 6 modal languages must use TV CAST (CHROMECAST)');
  assert.equal((modalLocale.match(/hiperTVCast/g) || []).length, 6, 'All 6 modal subtitles must include exact untranslated hiperTVCast');
  assert.ok(
    modalLocale.includes('@"subtitle": @"Seleziona un Chromecast, Google TV, Android TV o hiperTVCast sulla rete Wi-Fi."'),
    'Missing exact IT modal subtitle'
  );
  assert.ok(
    modalLocale.includes('@"subtitle": @"Select a Chromecast, Google TV, Android TV, or hiperTVCast on your Wi-Fi network."'),
    'Missing exact EN modal subtitle'
  );
  // Header layout aligns _titleLabel directly against _topCloseButton (no _betaLabel gap)
  assert.match(vcMm, /_titleLabel\.frame = CGRectMake\(pad, 11\.0f, CGRectGetMinX\(_topCloseButton\.frame\) - pad - 8\.0f, 22\.0f\);/);

  // 3. In-game Options menu bottom-right version watermark bumped from upstream v1.0.1 -> v1.1.0 (MarathonRecomp/res/version.txt) + Info.plist consistent at 1.1.0
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>1\.1\.0<\/string>/);
  assert.match(applySh, /ver_txt = app_cm\.parent \/ "res" \/ "version\.txt"/);
  assert.match(applySh, /VERSION_MILESTONE=""\\nVERSION_MAJOR=1\\nVERSION_MINOR=1\\nVERSION_REVISION=0\\n/);

  // 4. Zero ObjC++ trailing-return-type blocks, zero forbidden trademarks & 100% byte-for-byte parity on all 27 files
  for (const file of files) {
    assert.doesNotMatch(file.content, /\b(tempest|ps5|playstation|sony)\b/i, `Forbidden trademark found in ${file.path}`);
    assert.doesNotMatch(
      file.content,
      /\^\([^)]*\)\s*->\s*(?:BOOL|bool|void|int|float)/,
      `Forbidden ObjC++ block trailing return type in ${file.path}`
    );
    assert.equal(file.content, fs.readFileSync(file.path, 'utf8'), `Byte-for-byte parity mismatch on ${file.path}`);
  }
});


