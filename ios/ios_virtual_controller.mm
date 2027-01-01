// Clean-room Sonic '06 Action-Gauge Virtual Controller for MarathonRecomp iOS
// Ultra-low-latency direct multi-touch implementation:
// - Direct UITouch tracking across ALL controls (zero UIButton event delay, expanded hit padding, seamless ABXY thumb-sliding)
// - Zero-IPC pre-prepared UIImpactFeedbackGenerator for instant button/D-Pad haptics + async CoreHaptics for Xbox rumble
// - Zero-lag CATransaction visual updates (eliminates CoreAnimation 250ms implicit fade on D-Pad & 80ms press lag on buttons)
// - Dynamic Sonic '06 character theming (Sonic Cobalt Blue/White, Shadow Crimson/Black, Silver White/Cyan)
// - Snappy responsive Left Stick (shorter throw, instant directional engagement, clean radial deadzone & boost curve)
// - Agile Right Camera Swipe Zone & automatic input reset on app suspend / physical controller attach

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <QuartzCore/QuartzCore.h>
#import <CoreImage/CoreImage.h>
#import <CoreHaptics/CoreHaptics.h>
#import <GameController/GameController.h>
#import <AVFoundation/AVFoundation.h>
#import <objc/runtime.h>
#import <objc/message.h>
#include <ios_virtual_controller.h>
#include <ios_lossless_scaler.h>
#include <ios_p2_server.h>
#include <ios_cast_streamer.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdarg>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <mutex>
#include <utility>
#include <sys/sysctl.h>
#include <time.h>
#include <unistd.h>

extern "C" bool SDL_SetHint(const char *name, const char *value) __attribute__((weak));
extern "C" bool MarathonIOS_IsModRuntimeActive(void) __attribute__((weak));

static std::atomic<uint32_t> g_buttons{0};
static std::atomic<uint32_t> g_pendingLatchMask{0};
static std::atomic<uint64_t> g_pendingLatchTimeUs{0};
static std::atomic<uint32_t> g_prevPublishedFullMask{0};
static constexpr uint64_t kButtonLatchMaxAgeUs = 40000ULL; // 40ms safety cap so nothing can ever stick if guest pauses
static std::atomic<uint8_t> g_lt{0};
static std::atomic<uint8_t> g_rt{0};
static std::atomic<uint8_t> g_manualRT{0};
static std::atomic<bool> g_rtToggleLatched{false};
static std::atomic<int> g_contextRTMode{MARATHON_CTX_RT_NONE};
static std::atomic<uint32_t> g_contextRTActorHash{0u};
static std::atomic<bool> g_contextGaugeEmpty{false};
static std::atomic<uint32_t> g_contextGaugeDepletedSeq{0u};

static inline bool MarathonIOS_ModeUsesGaugeAutoUnlatch(int mode) {
    // Strictly SilverPsychokinesis + SonicEliseFlameShield; SolarisSuper (7 Chaos Emeralds) is intentionally excluded!
    return (mode == MARATHON_CTX_RT_SILVER_PK || mode == MARATHON_CTX_RT_ELISE_SHIELD);
}
static std::atomic<int16_t> g_lx{0};
static std::atomic<int16_t> g_ly{0};
static std::atomic<int16_t> g_rx{0};
static std::atomic<int16_t> g_ry{0};
static std::atomic<int> g_currentTheme{MARATHON_THEME_SONIC};
static std::atomic<float> g_fpsAnchorWinX{24.0f};
static std::atomic<float> g_fpsAnchorWinY{18.0f};
static std::atomic<bool> g_hasPhysicalController{false};
static std::atomic<int> g_physicalControllerCount{0};
static std::atomic<bool> g_hasKeyboardOrMouse{false};
static std::atomic<int> g_selectedInputDevice{MARATHON_INPUT_TOUCH};
static std::atomic<float> g_mouseSensitivity{0.5f};
static std::atomic<float> g_mouseAccumX{0.0f};
static std::atomic<float> g_mouseAccumY{0.0f};
static std::atomic<bool> g_lastVirtualVisibleRequested{true};
static std::atomic<int> g_tvControllerOverride{0}; // 0=normal, 1=TV virtual P1, 2=TV physical P1/P2
static std::atomic<bool> g_sdlWindowFocused{true};
static std::atomic<bool> g_genericMapperOpen{false};
static std::atomic<bool> g_wirelessCastModalOpen{false};
static std::atomic<bool> g_genericCustomMapActive{false};
static constexpr int kGenericMapSlotCount = 12;
static std::atomic<int> g_genericActionToPhys[kGenericMapSlotCount] = {
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11
};
static std::atomic<uint64_t> g_lastTapHapticMs{0};
static std::atomic<uint32_t> g_stickStaleResets{0};
static std::atomic<uint32_t> g_stickStalePhase{0};
static std::atomic<uint32_t> g_stickStaleMissing{0};
static std::atomic<uint32_t> g_stickStaleFrame{0};
static std::atomic<uint32_t> g_stickDriftGuards{0};
static std::atomic<bool> g_hapticsInGameplay{false};
static std::atomic<bool> g_hapticsPlayerTalking{false};

// Runtime-safe iPhone Duo foldable & automatic Seated split-deck shared state
static std::atomic<bool> g_isFoldableDevice{false};
static std::atomic<bool> g_duoSeatedModeActive{false};
static std::atomic<int> g_duoHingeStatus{0};         // 0=unknown, 1=closed, 2=partiallyOpen, 3=fullyOpen
static std::atomic<float> g_duoHingeAngleDeg{0.0f};
static std::atomic<float> g_duoGameViewportX{0.0f};
static std::atomic<float> g_duoGameViewportY{0.0f};
static std::atomic<float> g_duoGameViewportW{0.0f};
static std::atomic<float> g_duoGameViewportH{0.0f};
static std::atomic<float> g_duoLastWinW{0.0f};
static std::atomic<float> g_duoLastWinH{0.0f};
static std::atomic<bool> g_duoHasDivRegion{false};
static std::atomic<long> g_duoLastDevOri{0};
static std::atomic<long> g_duoLastCurOri{0};
static std::atomic<bool> g_duoLastInnerScreen{false};
static std::atomic<unsigned long> g_duoLastAllowedMask{static_cast<unsigned long>(UIInterfaceOrientationMaskLandscape)};
static id g_earlyDuoHingeInteraction = nil;
static __weak UIWindow *g_earlyDuoHingeHostWindow = nil;

enum StaleTouchReason : int {
    kStaleNone = 0,
    kStalePhase = 1,
    kStaleMissing = 2
};

static dispatch_queue_t GetIOSPrefsIOQueue() {
    static dispatch_queue_t s_queue = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        dispatch_queue_attr_t attr = dispatch_queue_attr_make_with_qos_class(
            DISPATCH_QUEUE_SERIAL, QOS_CLASS_UTILITY, 0);
        s_queue = dispatch_queue_create("com.kronosios.prefs.io", attr);
    });
    return s_queue;
}

static dispatch_queue_t GetIOSHapticsEngineQueue() {
    static dispatch_queue_t s_queue = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        dispatch_queue_attr_t attr = dispatch_queue_attr_make_with_qos_class(
            DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INITIATED, 0);
        s_queue = dispatch_queue_create("com.kronosios.haptics.engine", attr);
    });
    return s_queue;
}

static inline uint64_t TouchMonotonicNowMs() {
    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<uint64_t>(ts.tv_sec) * 1000ULL + static_cast<uint64_t>(ts.tv_nsec) / 1000000ULL;
}

static inline uint64_t TouchMonotonicNowUs() {
    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<uint64_t>(ts.tv_sec) * 1000000ULL + static_cast<uint64_t>(ts.tv_nsec) / 1000ULL;
}

// Standard XAMINPUT_GAMEPAD_* bitmask constants (matching MarathonRecomp/hid)
static constexpr uint32_t kBtnDPadUp    = 0x0001;
static constexpr uint32_t kBtnDPadDown  = 0x0002;
static constexpr uint32_t kBtnDPadLeft  = 0x0004;
static constexpr uint32_t kBtnDPadRight = 0x0008;
static constexpr uint32_t kBtnStart     = 0x0010;
static constexpr uint32_t kBtnBack      = 0x0020;
static constexpr uint32_t kBtnLThumb    = 0x0040;
static constexpr uint32_t kBtnRThumb    = 0x0080;
static constexpr uint32_t kBtnLB        = 0x0100;
static constexpr uint32_t kBtnRB        = 0x0200;
static constexpr uint32_t kBtnA         = 0x1000;
static constexpr uint32_t kBtnB         = 0x2000;
static constexpr uint32_t kBtnX         = 0x4000;
static constexpr uint32_t kBtnY         = 0x8000;

static constexpr NSInteger kTagLT = -1;
static constexpr NSInteger kTagRT = -2;

static constexpr NSInteger kQuickPillOpacity    = 1;
static constexpr NSInteger kQuickPillHaptics    = 2;
static constexpr NSInteger kQuickPillAutoFade   = 3;
static constexpr NSInteger kQuickPillTVMode     = 4;
static constexpr NSInteger kQuickPillTVInput    = 5;
static constexpr NSInteger kQuickPillTwoPlayers = 6;
static constexpr NSInteger kQuickPillDiagLog    = 7;

static constexpr NSTimeInterval kP2ConnectedPillAutoHideSeconds = 4.5;
static constexpr NSTimeInterval kTVOledBlackoutDelaySeconds     = 4.0;
static constexpr NSTimeInterval kDuoSeatedDebounceSeconds       = 0.25;

static NSString *const kPrefOverlayOpacity     = @"MarathonIOS_OverlayOpacity";
static NSString *const kPrefHapticsEnabled     = @"MarathonIOS_HapticsOn";
static NSString *const kPrefAutoFadeSeconds    = @"MarathonIOS_AutoFadeSeconds";
static NSString *const kPrefGenericButtonMap   = @"MarathonIOS_GenericButtonMap";
static NSString *const kPrefGenericButtonNames = @"MarathonIOS_GenericButtonNames";
static NSString *const kMarathonExternalDisplayChangedNotification = @"MarathonIOSExternalDisplayChanged";
static NSString *const kMarathonSceneGeometryChangedNotification   = @"MarathonIOSSceneGeometryChanged";

static BOOL MarathonIOS_ShouldHideTouchOverlay(BOOL tvMode);
static BOOL MarathonIOS_ShouldHideVirtualPadForExternalInput(BOOL tvMode);
static void MarathonIOS_RefreshConnectedInputHardware(void);
static void MarathonIOS_LoadSavedGenericButtonMap(void);
static UIWindow *FindActiveAppWindow(void);
static bool IsValidPrimaryApplicationWindow(UIWindow *w);
static bool EnsurePrimaryApplicationWindowIsKey(UIWindow *preferredWin);
static void EnableBackgroundControllerMonitoring(void);
static void LogTVModeInputState(bool tvActive);

static constexpr int kMaxTrackedTouches = 10;

enum TouchRole : int {
    kRoleNone = 0,
    kRoleLeftStick,
    kRoleRightCamera,
    kRoleDPad,
    kRoleABXY,
    kRoleButton,
    kRoleGearMenu,
    kRoleQuickBar,
    kRoleP2Pill,
    kRoleP2Modal,
    kRoleContextRT
};

static NSString *MarathonIOSCurrentLangCode() {
    NSArray<NSString *> *langs = [NSLocale preferredLanguages];
    for (NSString *raw in langs) {
        NSString *l = raw.lowercaseString;
        if ([l hasPrefix:@"it"]) return @"it";
        if ([l hasPrefix:@"ja"]) return @"ja";
        if ([l hasPrefix:@"de"]) return @"de";
        if ([l hasPrefix:@"fr"]) return @"fr";
        if ([l hasPrefix:@"es"]) return @"es";
        if ([l hasPrefix:@"pt"]) return @"pt";
        if ([l hasPrefix:@"zh-hant"] || [l hasPrefix:@"zh-tw"] || [l hasPrefix:@"zh-hk"] || [l hasPrefix:@"zh-mo"]) return @"zh-Hant";
        if ([l hasPrefix:@"zh"]) return @"zh-Hans";
        if ([l hasPrefix:@"ko"]) return @"ko";
        if ([l hasPrefix:@"ru"]) return @"ru";
        if ([l hasPrefix:@"nl"]) return @"nl";
        if ([l hasPrefix:@"pl"]) return @"pl";
        if ([l hasPrefix:@"tr"]) return @"tr";
        if ([l hasPrefix:@"ar"]) return @"ar";
        if ([l hasPrefix:@"en"]) return @"en";
    }
    return @"en";
}

static NSString *MarathonIOSLocalizedString(NSString *key) {
    static NSDictionary<NSString *, NSDictionary<NSString *, NSString *> *> *s_table = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        s_table = @{
            @"en": @{
                @"opacity_fmt": @"Opacity %d%%",
                @"haptics_on": @"Haptics ON",
                @"haptics_off": @"Haptics OFF",
                @"fade_fmt": @"Fade %lds",
                @"fade_off": @"Fade Off",
                @"p2_status_connected": @"Connected",
                @"p2_status_pairing": @"Pairing",
                @"p2_title_pairing": @"2P CONTROLLER • PAIRING",
                @"p2_title_connected": @"2P CONTROLLER • CONNECTED",
                @"p2_title_hotspot": @"2P • HOTSPOT READY",
                @"p2_title_wifi": @"2P • LOCAL WI-FI",
                @"p2_subtitle": @"Scan this QR on Smartphone 2 (same Wi-Fi or Hotspot) or open the link: includes controller + live video!",
                @"p2_copy_link": @"Copy Link",
                @"p2_close": @"Close",
                @"p2_toast_copied_connected_fmt": @"2P Connected • Link copied: %@",
                @"p2_toast_copied_fmt": @"Link copied: %@",
                @"p2_toast_disabled": @"2P Multiplayer disabled",
                @"p2_toast_server_err": @"2P server error — allow Local Network in Settings",
                @"p2_toast_connected_tv": @"2P Controller connected (TV • Controller Only) • Eco 60 FPS active",
                @"p2_toast_connected": @"2P Controller connected • Eco 60 FPS active",
                @"p2_toast_disconnected": @"2P Controller disconnected — tap Pairing to reconnect",
                @"p2_toast_video_dedicated": @"2P Live Video active (Dedicated Screen)",
                @"p2_toast_video_phone": @"2P Live Video active on Smartphone 2",
                @"tv_toast_disconnected": @"AirPlay/HDMI disconnected — video returned to iPhone",
                @"tv_toast_livecontainer_blocked": @"AirPlay external display blocked by LiveContainer — use Feather or HDMI",
                @"tv_toast_connect_prompt": @"Connect AirPlay or HDMI to enable TV Mode",
                @"tv_toast_detected": @"AirPlay/HDMI detected — TV Mode available",
                @"tv_toast_not_ready": @"Video display not ready — try again in a moment",
                @"tv_toast_mirroring_only": @"TV receiver only supports screen mirroring — staying on iPhone",
                @"tv_toast_active": @"TV Mode active • Video on TV, Controller on iPhone",
                @"tv_toast_off": @"TV Mode off — video returned to iPhone",
                @"tv_input_virtual": @"Virtual",
                @"tv_input_controller": @"Controller",
                @"tv_toast_ctrl_mode": @"TV Mode • Controller active (OLED black in 4s)",
                @"tv_toast_virt_mode": @"TV Mode • Virtual controller active",
                @"tv_toast_ctrl_lost": @"Controller disconnected — switched to Virtual",
                @"tv_toast_no_ctrl": @"Connect a controller to use this mode",
                @"diag_log_idle": @"LOG",
                @"diag_log_rec_fmt": @"REC %lds",
                @"diag_toast_started": @"Diagnostic log recording (10s) — tap LOG again to export early",
                @"diag_toast_exported": @"Diagnostic log ready — save to Files or Share",
                @"diag_toast_failed": @"Could not export diagnostic log",
                @"duo_toast_on": @"iPhone Duo Seated Mode active",
                @"duo_toast_off": @"Fullscreen widescreen restored"
            },
            @"it": @{
                @"opacity_fmt": @"Opacità %d%%",
                @"haptics_on": @"Aptica Sì",
                @"haptics_off": @"Aptica No",
                @"fade_fmt": @"Sfuma %lds",
                @"fade_off": @"Sfuma Off",
                @"p2_status_connected": @"Connesso",
                @"p2_status_pairing": @"Abbina",
                @"p2_title_pairing": @"CONTROLLER 2P • ABBINA",
                @"p2_title_connected": @"CONTROLLER 2P • CONNESSO",
                @"p2_title_hotspot": @"2P • HOTSPOT PRONTO",
                @"p2_title_wifi": @"2P • WI-FI LOCALE",
                @"p2_subtitle": @"Inquadra il QR con Smartphone 2 (stesso Wi-Fi o Hotspot) o apri il link: include controller + video live!",
                @"p2_copy_link": @"Copia Link",
                @"p2_close": @"Chiudi",
                @"p2_toast_copied_connected_fmt": @"2P Connesso • Link copiato: %@",
                @"p2_toast_copied_fmt": @"Link copiato: %@",
                @"p2_toast_disabled": @"Multiplayer 2P disattivato",
                @"p2_toast_server_err": @"Errore avvio server 2P — consenti Rete Locale in Impostazioni",
                @"p2_toast_connected_tv": @"Controller 2P connesso (TV • Solo Controller) • Eco 60 FPS attivo",
                @"p2_toast_connected": @"Controller 2P connesso • Eco 60 FPS attivo",
                @"p2_toast_disconnected": @"Controller 2P disconnesso — tocca Abbina per riconnettere",
                @"p2_toast_video_dedicated": @"Video Live 2P attivo (Schermo Dedicato)",
                @"p2_toast_video_phone": @"Video Live 2P attivo su Smartphone 2",
                @"tv_toast_disconnected": @"AirPlay/HDMI disconnesso — gioco tornato su iPhone",
                @"tv_toast_livecontainer_blocked": @"AirPlay esterno bloccato da LiveContainer — usa Feather o HDMI",
                @"tv_toast_connect_prompt": @"Collega AirPlay o HDMI per attivare la Modalità TV",
                @"tv_toast_detected": @"AirPlay/HDMI rilevato — Modalità TV disponibile",
                @"tv_toast_not_ready": @"Schermo video non pronto — riprova tra un istante",
                @"tv_toast_mirroring_only": @"Questo ricevitore TV supporta solo il mirroring — resto su iPhone",
                @"tv_toast_active": @"Modalità TV attiva • Gioco su TV, Controller su iPhone",
                @"tv_toast_off": @"Modalità TV disattivata — gioco tornato su iPhone",
                @"tv_input_virtual": @"Virtuale",
                @"tv_input_controller": @"Controller",
                @"tv_toast_ctrl_mode": @"Modalità TV • Controller attivo (schermo OLED nero tra 4s)",
                @"tv_toast_virt_mode": @"Modalità TV • Controller virtuale attivo",
                @"tv_toast_ctrl_lost": @"Controller disconnesso — passato a Virtuale",
                @"tv_toast_no_ctrl": @"Collega un controller per usare questa modalità",
                @"diag_log_idle": @"LOG",
                @"diag_log_rec_fmt": @"REG %lds",
                @"diag_toast_started": @"Registrazione log diagnostico (10s) — tocca LOG per salvare subito",
                @"diag_toast_exported": @"Log diagnostico pronto — salva su File o Condividi",
                @"diag_toast_failed": @"Impossibile creare il log diagnostico",
                @"duo_toast_on": @"Modalità Seated iPhone Duo attiva",
                @"duo_toast_off": @"Schermo intero ripristinato"
            },
            @"ja": @{
                @"opacity_fmt": @"透過度 %d%%",
                @"haptics_on": @"振動 オン",
                @"haptics_off": @"振動 オフ",
                @"fade_fmt": @"自動消灯 %ld秒",
                @"fade_off": @"自動消灯 オフ",
                @"p2_status_connected": @"接続済み",
                @"p2_status_pairing": @"ペアリング",
                @"p2_title_pairing": @"2Pコントローラー • ペアリング",
                @"p2_title_connected": @"2Pコントローラー • 接続済み",
                @"p2_title_hotspot": @"2P • テザリング準備完了",
                @"p2_title_wifi": @"2P • ローカルWi-Fi",
                @"p2_subtitle": @"2台目のスマホでQRを読み取るかリンクを開いてください（同じWi-Fiまたはテザリング）：操作＋ライブ映像対応！",
                @"p2_copy_link": @"リンクをコピー",
                @"p2_close": @"閉じる",
                @"p2_toast_copied_connected_fmt": @"2P接続済み • リンクをコピー: %@",
                @"p2_toast_copied_fmt": @"リンクをコピー: %@",
                @"p2_toast_disabled": @"2Pマルチプレイを無効にしました",
                @"p2_toast_server_err": @"2Pサーバーエラー — 設定でローカルネットワークを許可してください",
                @"p2_toast_connected_tv": @"2Pコントローラー接続 (TV • 操作専用) • Eco 60 FPS有効",
                @"p2_toast_connected": @"2Pコントローラー接続 • Eco 60 FPS有効",
                @"p2_toast_disconnected": @"2Pコントローラー切断 — ペアリングをタップして再接続",
                @"p2_toast_video_dedicated": @"2Pライブ映像アクティブ（専用画面）",
                @"p2_toast_video_phone": @"2台目のスマホで2Pライブ映像を表示中",
                @"tv_toast_disconnected": @"AirPlay/HDMI切断 — 映像がiPhoneに戻りました",
                @"tv_toast_livecontainer_blocked": @"LiveContainerにより外部AirPlayが制限されています — FeatherまたはHDMIを使用",
                @"tv_toast_connect_prompt": @"TVモードを有効にするにはAirPlayまたはHDMIを接続してください",
                @"tv_toast_detected": @"AirPlay/HDMIを検出 — TVモードが利用可能です",
                @"tv_toast_not_ready": @"映像出力の準備ができていません — しばらくしてから再試行してください",
                @"tv_toast_active": @"TVモード有効 • TVに映像、iPhoneがコントローラー",
                @"tv_toast_off": @"TVモード終了 — 映像がiPhoneに戻りました",
                @"tv_input_virtual": @"仮想パッド",
                @"tv_input_controller": @"コントローラー",
                @"tv_toast_ctrl_mode": @"TVモード • コントローラー有効（4秒後に画面消灯）",
                @"tv_toast_virt_mode": @"TVモード • 仮想コントローラー有効",
                @"tv_toast_ctrl_lost": @"コントローラー切断 — 仮想パッドに切替",
                @"tv_toast_no_ctrl": @"このモードにはコントローラーを接続してください",
                @"diag_log_idle": @"ログ",
                @"diag_log_rec_fmt": @"記録 %ld秒",
                @"diag_toast_started": @"診断ログを記録中（10秒）— もう一度タップで即時保存",
                @"diag_toast_exported": @"診断ログが完成しました — ファイルに保存または共有",
                @"diag_toast_failed": @"診断ログを作成できませんでした",
                @"duo_toast_on": @"iPhone Duo Seatedモード有効",
                @"duo_toast_off": @"フルスクリーン表示に戻しました"
            },
            @"de": @{
                @"opacity_fmt": @"Deckkraft %d%%",
                @"haptics_on": @"Haptik EIN",
                @"haptics_off": @"Haptik AUS",
                @"fade_fmt": @"Ausbl. %lds",
                @"fade_off": @"Ausbl. Aus",
                @"p2_status_connected": @"Verbunden",
                @"p2_status_pairing": @"Koppeln",
                @"p2_title_pairing": @"2P-CONTROLLER • KOPPELN",
                @"p2_title_connected": @"2P-CONTROLLER • VERBUNDEN",
                @"p2_title_hotspot": @"2P • HOTSPOT BEREIT",
                @"p2_title_wifi": @"2P • LOKALES WLAN",
                @"p2_subtitle": @"QR-Code mit Smartphone 2 scannen (gleiches WLAN oder Hotspot) oder Link öffnen: Controller + Live-Video!",
                @"p2_copy_link": @"Link kopieren",
                @"p2_close": @"Schließen",
                @"p2_toast_copied_connected_fmt": @"2P Verbunden • Link kopiert: %@",
                @"p2_toast_copied_fmt": @"Link kopiert: %@",
                @"p2_toast_disabled": @"2P-Mehrspieler deaktiviert",
                @"p2_toast_server_err": @"2P-Serverfehler — Lokales Netzwerk in Einstellungen erlauben",
                @"p2_toast_connected_tv": @"2P-Controller verbunden (TV • Nur Controller) • Eco 60 FPS aktiv",
                @"p2_toast_connected": @"2P-Controller verbunden • Eco 60 FPS aktiv",
                @"p2_toast_disconnected": @"2P-Controller getrennt — zum Verbinden auf Koppeln tippen",
                @"p2_toast_video_dedicated": @"2P-Live-Video aktiv (Eigener Bildschirm)",
                @"p2_toast_video_phone": @"2P-Live-Video auf Smartphone 2 aktiv",
                @"tv_toast_disconnected": @"AirPlay/HDMI getrennt — Bild zurück auf iPhone",
                @"tv_toast_livecontainer_blocked": @"Externes AirPlay durch LiveContainer blockiert — Feather oder HDMI nutzen",
                @"tv_toast_connect_prompt": @"AirPlay oder HDMI verbinden, um den TV-Modus zu aktivieren",
                @"tv_toast_detected": @"AirPlay/HDMI erkannt — TV-Modus verfügbar",
                @"tv_toast_not_ready": @"Bildausgabe nicht bereit — gleich erneut versuchen",
                @"tv_toast_active": @"TV-Modus aktiv • Bild auf TV, Controller auf iPhone",
                @"tv_toast_off": @"TV-Modus aus — Bild zurück auf iPhone",
                @"tv_input_virtual": @"Virtuell",
                @"tv_input_controller": @"Controller",
                @"tv_toast_ctrl_mode": @"TV-Modus • Controller aktiv (OLED-Aus in 4s)",
                @"tv_toast_virt_mode": @"TV-Modus • Virtueller Controller aktiv",
                @"tv_toast_ctrl_lost": @"Controller getrennt — auf Virtuell gewechselt",
                @"tv_toast_no_ctrl": @"Verbinde einen Controller für diesen Modus",
                @"diag_log_idle": @"LOG",
                @"diag_log_rec_fmt": @"AUFN %lds",
                @"diag_toast_started": @"Diagnose-Log läuft (10s) — erneut tippen zum sofortigen Export",
                @"diag_toast_exported": @"Diagnose-Log bereit — in Dateien sichern oder teilen",
                @"diag_toast_failed": @"Diagnose-Log konnte nicht erstellt werden",
                @"duo_toast_on": @"iPhone Duo Seated-Modus aktiv",
                @"duo_toast_off": @"Vollbild wiederhergestellt"
            },
            @"fr": @{
                @"opacity_fmt": @"Opacité %d%%",
                @"haptics_on": @"Haptique OUI",
                @"haptics_off": @"Haptique NON",
                @"fade_fmt": @"Fondu %lds",
                @"fade_off": @"Fondu Non",
                @"p2_status_connected": @"Connecté",
                @"p2_status_pairing": @"Jumeler",
                @"p2_title_pairing": @"MANETTE 2J • JUMELAGE",
                @"p2_title_connected": @"MANETTE 2J • CONNECTÉE",
                @"p2_title_hotspot": @"2J • PARTAGE PRÊT",
                @"p2_title_wifi": @"2J • WI-FI LOCAL",
                @"p2_subtitle": @"Scannez ce QR sur le Smartphone 2 (même Wi-Fi ou Partage) ou ouvrez le lien : manette + vidéo live !",
                @"p2_copy_link": @"Copier le lien",
                @"p2_close": @"Fermer",
                @"p2_toast_copied_connected_fmt": @"2J Connecté • Lien copié : %@",
                @"p2_toast_copied_fmt": @"Lien copié : %@",
                @"p2_toast_disabled": @"Multijoueur 2J désactivé",
                @"p2_toast_server_err": @"Erreur serveur 2J — autorisez Réseau local dans Réglages",
                @"p2_toast_connected_tv": @"Manette 2J connectée (TV • Manette seule) • Eco 60 IPS actif",
                @"p2_toast_connected": @"Manette 2J connectée • Eco 60 IPS actif",
                @"p2_toast_disconnected": @"Manette 2J déconnectée — touchez Jumeler pour reconnecter",
                @"p2_toast_video_dedicated": @"Vidéo Live 2J active (Écran dédié)",
                @"p2_toast_video_phone": @"Vidéo Live 2J active sur Smartphone 2",
                @"tv_toast_disconnected": @"AirPlay/HDMI déconnecté — image de retour sur iPhone",
                @"tv_toast_livecontainer_blocked": @"AirPlay externe bloqué par LiveContainer — utilisez Feather ou HDMI",
                @"tv_toast_connect_prompt": @"Connectez AirPlay ou HDMI pour activer le mode TV",
                @"tv_toast_detected": @"AirPlay/HDMI détecté — Mode TV disponible",
                @"tv_toast_not_ready": @"Affichage vidéo non prêt — réessayez dans un instant",
                @"tv_toast_active": @"Mode TV actif • Image sur TV, Manette sur iPhone",
                @"tv_toast_off": @"Mode TV désactivé — image de retour sur iPhone",
                @"tv_input_virtual": @"Virtuel",
                @"tv_input_controller": @"Manette",
                @"tv_toast_ctrl_mode": @"Mode TV • Manette active (écran OLED noir dans 4s)",
                @"tv_toast_virt_mode": @"Mode TV • Manette virtuelle active",
                @"tv_toast_ctrl_lost": @"Manette déconnectée — passage en Virtuel",
                @"tv_toast_no_ctrl": @"Connectez une manette pour utiliser ce mode",
                @"diag_log_idle": @"LOG",
                @"diag_log_rec_fmt": @"ENR %lds",
                @"diag_toast_started": @"Journal diagnostic en cours (10s) — touchez LOG pour exporter tôt",
                @"diag_toast_exported": @"Journal diagnostic prêt — enregistrez dans Fichiers ou partagez",
                @"diag_toast_failed": @"Impossible de créer le journal diagnostic",
                @"duo_toast_on": @"Mode Seated iPhone Duo actif",
                @"duo_toast_off": @"Plein écran rétabli"
            },
            @"es": @{
                @"opacity_fmt": @"Opacidad %d%%",
                @"haptics_on": @"Háptica SÍ",
                @"haptics_off": @"Háptica NO",
                @"fade_fmt": @"Atenuar %lds",
                @"fade_off": @"Atenuar No",
                @"p2_status_connected": @"Conectado",
                @"p2_status_pairing": @"Vincular",
                @"p2_title_pairing": @"MANDO 2J • VINCULAR",
                @"p2_title_connected": @"MANDO 2J • CONECTADO",
                @"p2_title_hotspot": @"2J • HOTSPOT LISTO",
                @"p2_title_wifi": @"2J • WI-FI LOCAL",
                @"p2_subtitle": @"Escanea este QR con el Smartphone 2 (mismo Wi-Fi o Hotspot) o abre el enlace: ¡incluye mando y vídeo en vivo!",
                @"p2_copy_link": @"Copiar enlace",
                @"p2_close": @"Cerrar",
                @"p2_toast_copied_connected_fmt": @"2J Conectado • Enlace copiado: %@",
                @"p2_toast_copied_fmt": @"Enlace copiado: %@",
                @"p2_toast_disabled": @"Multijugador 2J desactivado",
                @"p2_toast_server_err": @"Error servidor 2J — permite Red local en Ajustes",
                @"p2_toast_connected_tv": @"Mando 2J conectado (TV • Solo mando) • Eco 60 FPS activo",
                @"p2_toast_connected": @"Mando 2J conectado • Eco 60 FPS activo",
                @"p2_toast_disconnected": @"Mando 2J desconectado — toca Vincular para reconectar",
                @"p2_toast_video_dedicated": @"Vídeo en vivo 2J activo (Pantalla dedicada)",
                @"p2_toast_video_phone": @"Vídeo en vivo 2J activo en Smartphone 2",
                @"tv_toast_disconnected": @"AirPlay/HDMI desconectado — vídeo de vuelta al iPhone",
                @"tv_toast_livecontainer_blocked": @"AirPlay externo bloqueado por LiveContainer — usa Feather o HDMI",
                @"tv_toast_connect_prompt": @"Conecta AirPlay o HDMI para activar el Modo TV",
                @"tv_toast_detected": @"AirPlay/HDMI detectado — Modo TV disponible",
                @"tv_toast_not_ready": @"Pantalla de vídeo no lista — inténtalo en un momento",
                @"tv_toast_active": @"Modo TV activo • Vídeo en TV, Mando en iPhone",
                @"tv_toast_off": @"Modo TV desactivado — vídeo de vuelta al iPhone",
                @"tv_input_virtual": @"Virtual",
                @"tv_input_controller": @"Mando",
                @"tv_toast_ctrl_mode": @"Modo TV • Mando activo (pantalla OLED negra en 4s)",
                @"tv_toast_virt_mode": @"Modo TV • Mando virtual activo",
                @"tv_toast_ctrl_lost": @"Mando desconectado — cambiado a Virtual",
                @"tv_toast_no_ctrl": @"Conecta un mando para usar este modo",
                @"diag_log_idle": @"LOG",
                @"diag_log_rec_fmt": @"GRAB %lds",
                @"diag_toast_started": @"Grabando registro diagnóstico (10s) — toca LOG para exportar antes",
                @"diag_toast_exported": @"Registro diagnóstico listo — guarda en Archivos o comparte",
                @"diag_toast_failed": @"No se pudo generar el registro diagnóstico",
                @"duo_toast_on": @"Modo Seated iPhone Duo activo",
                @"duo_toast_off": @"Pantalla completa restaurada"
            },
            @"pt": @{
                @"opacity_fmt": @"Opacidade %d%%",
                @"haptics_on": @"Háptico SIM",
                @"haptics_off": @"Háptico NÃO",
                @"fade_fmt": @"Ocultar %lds",
                @"fade_off": @"Ocultar Não",
                @"p2_status_connected": @"Conectado",
                @"p2_status_pairing": @"Parear",
                @"p2_title_pairing": @"CONTROLE 2J • PAREAR",
                @"p2_title_connected": @"CONTROLE 2J • CONECTADO",
                @"p2_title_hotspot": @"2J • HOTSPOT PRONTO",
                @"p2_title_wifi": @"2J • WI-FI LOCAL",
                @"p2_subtitle": @"Escaneie este QR no Smartphone 2 (mesmo Wi-Fi ou Hotspot) ou abra o link: inclui controle + vídeo ao vivo!",
                @"p2_copy_link": @"Copiar link",
                @"p2_close": @"Fechar",
                @"p2_toast_copied_connected_fmt": @"2J Conectado • Link copiado: %@",
                @"p2_toast_copied_fmt": @"Link copiado: %@",
                @"p2_toast_disabled": @"Multijogador 2J desativado",
                @"p2_toast_server_err": @"Erro no servidor 2J — permita Rede Local nos Ajustes",
                @"p2_toast_connected_tv": @"Controle 2J conectado (TV • Só Controle) • Eco 60 FPS ativo",
                @"p2_toast_connected": @"Controle 2J conectado • Eco 60 FPS ativo",
                @"p2_toast_disconnected": @"Controle 2J desconectado — toque em Parear para reconectar",
                @"p2_toast_video_dedicated": @"Vídeo ao vivo 2J ativo (Tela Dedicada)",
                @"p2_toast_video_phone": @"Vídeo ao vivo 2J ativo no Smartphone 2",
                @"tv_toast_disconnected": @"AirPlay/HDMI desconectado — vídeo retornou ao iPhone",
                @"tv_toast_livecontainer_blocked": @"AirPlay externo bloqueado pelo LiveContainer — use Feather ou HDMI",
                @"tv_toast_connect_prompt": @"Conecte AirPlay ou HDMI para ativar o Modo TV",
                @"tv_toast_detected": @"AirPlay/HDMI detectado — Modo TV disponível",
                @"tv_toast_not_ready": @"Tela de vídeo não pronta — tente novamente em instantes",
                @"tv_toast_active": @"Modo TV ativo • Vídeo na TV, Controle no iPhone",
                @"tv_toast_off": @"Modo TV desativado — vídeo retornou ao iPhone",
                @"tv_input_virtual": @"Virtual",
                @"tv_input_controller": @"Controle",
                @"tv_toast_ctrl_mode": @"Modo TV • Controle ativo (tela OLED preta em 4s)",
                @"tv_toast_virt_mode": @"Modo TV • Controle virtual ativo",
                @"tv_toast_ctrl_lost": @"Controle desconectado — alternado para Virtual",
                @"tv_toast_no_ctrl": @"Conecte um controle para usar este modo",
                @"diag_log_idle": @"LOG",
                @"diag_log_rec_fmt": @"GRAV %lds",
                @"diag_toast_started": @"Gravando log de diagnóstico (10s) — toque em LOG para exportar antes",
                @"diag_toast_exported": @"Log de diagnóstico pronto — salve em Arquivos ou compartilhe",
                @"diag_toast_failed": @"Não foi possível gerar o log de diagnóstico"
            },
            @"zh-Hans": @{
                @"opacity_fmt": @"透明度 %d%%",
                @"haptics_on": @"触感 开",
                @"haptics_off": @"触感 关",
                @"fade_fmt": @"淡出 %ld秒",
                @"fade_off": @"淡出 关",
                @"p2_status_connected": @"已连接",
                @"p2_status_pairing": @"配对",
                @"p2_title_pairing": @"2P手柄 • 配对",
                @"p2_title_connected": @"2P手柄 • 已连接",
                @"p2_title_hotspot": @"2P • 热点就绪",
                @"p2_title_wifi": @"2P • 本地 Wi-Fi",
                @"p2_subtitle": @"用手机2扫描二维码（同一Wi-Fi或热点）或打开链接：含手柄与实时画面！",
                @"p2_copy_link": @"复制链接",
                @"p2_close": @"关闭",
                @"p2_toast_copied_connected_fmt": @"2P已连接 • 链接已复制：%@",
                @"p2_toast_copied_fmt": @"链接已复制：%@",
                @"p2_toast_disabled": @"已关闭 2P 双人模式",
                @"p2_toast_server_err": @"2P服务器错误 — 请在设置中允许本地网络",
                @"p2_toast_connected_tv": @"2P手柄已连接（电视 • 仅手柄）• Eco 60 FPS 已开启",
                @"p2_toast_connected": @"2P手柄已连接 • Eco 60 FPS 已开启",
                @"p2_toast_disconnected": @"2P手柄已断开 — 点击“配对”重新连接",
                @"p2_toast_video_dedicated": @"2P实时画面已开启（独立屏幕）",
                @"p2_toast_video_phone": @"手机2上的 2P 实时画面已开启",
                @"tv_toast_disconnected": @"AirPlay/HDMI 已断开 — 画面已返回 iPhone",
                @"tv_toast_livecontainer_blocked": @"LiveContainer 限制了外部 AirPlay — 请使用 Feather 或 HDMI",
                @"tv_toast_connect_prompt": @"请连接 AirPlay 或 HDMI 以启用电视模式",
                @"tv_toast_detected": @"检测到 AirPlay/HDMI — 电视模式可用",
                @"tv_toast_not_ready": @"视频画面未就绪 — 请稍后重试",
                @"tv_toast_active": @"电视模式已开启 • 电视显示画面，iPhone 作手柄",
                @"tv_toast_off": @"电视模式已关闭 — 画面已返回 iPhone",
                @"tv_input_virtual": @"虚拟手柄",
                @"tv_input_controller": @"实体手柄",
                @"tv_toast_ctrl_mode": @"电视模式 • 实体手柄已启用（4秒后息屏省电）",
                @"tv_toast_virt_mode": @"电视模式 • 虚拟手柄已启用",
                @"tv_toast_ctrl_lost": @"手柄已断开 — 已自动切换为虚拟手柄",
                @"tv_toast_no_ctrl": @"请先连接手柄以使用此模式",
                @"diag_log_idle": @"日志",
                @"diag_log_rec_fmt": @"录制 %ld秒",
                @"diag_toast_started": @"正在记录诊断日志（10秒）— 再次点击可提前导出",
                @"diag_toast_exported": @"诊断日志已就绪 — 保存到“文件”或分享",
                @"diag_toast_failed": @"无法生成诊断日志"
            },
            @"zh-Hant": @{
                @"opacity_fmt": @"透明度 %d%%",
                @"haptics_on": @"觸覺 開",
                @"haptics_off": @"觸覺 關",
                @"fade_fmt": @"淡出 %ld秒",
                @"fade_off": @"淡出 關",
                @"p2_status_connected": @"已連線",
                @"p2_status_pairing": @"配對",
                @"p2_title_pairing": @"2P控制器 • 配對",
                @"p2_title_connected": @"2P控制器 • 已連線",
                @"p2_title_hotspot": @"2P • 熱點就緒",
                @"p2_title_wifi": @"2P • 區域 Wi-Fi",
                @"p2_subtitle": @"用手機2掃描QR碼（相同Wi-Fi或熱點）或開啟連結：內含控制器與即時畫面！",
                @"p2_copy_link": @"複製連結",
                @"p2_close": @"關閉",
                @"p2_toast_copied_connected_fmt": @"2P已連線 • 連結已複製：%@",
                @"p2_toast_copied_fmt": @"連結已複製：%@",
                @"p2_toast_disabled": @"已關閉 2P 雙人模式",
                @"p2_toast_server_err": @"2P伺服器錯誤 — 請在設定中允許區域網路",
                @"p2_toast_connected_tv": @"2P控制器已連線（電視 • 僅控制器）• Eco 60 FPS 啟用",
                @"p2_toast_connected": @"2P控制器已連線 • Eco 60 FPS 啟用",
                @"p2_toast_disconnected": @"2P控制器已斷線 — 點擊「配對」重新連線",
                @"p2_toast_video_dedicated": @"2P即時畫面已啟用（專屬畫面）",
                @"p2_toast_video_phone": @"手機2上的 2P 即時畫面已啟用",
                @"tv_toast_disconnected": @"AirPlay/HDMI 已中斷 — 畫面已回到 iPhone",
                @"tv_toast_livecontainer_blocked": @"LiveContainer 限制外部 AirPlay — 請改用 Feather 或 HDMI",
                @"tv_toast_connect_prompt": @"請連接 AirPlay 或 HDMI 以啟用電視模式",
                @"tv_toast_detected": @"偵測到 AirPlay/HDMI — 可使用電視模式",
                @"tv_toast_not_ready": @"視訊畫面尚未就緒 — 請稍後再試",
                @"tv_toast_active": @"電視模式已啟用 • 電視顯示畫面，iPhone 當控制器",
                @"tv_toast_off": @"電視模式已關閉 — 畫面已回到 iPhone",
                @"tv_input_virtual": @"虛擬手把",
                @"tv_input_controller": @"實體手把",
                @"tv_toast_ctrl_mode": @"電視模式 • 實體手把已啟用（4秒後全黑省電）",
                @"tv_toast_virt_mode": @"電視模式 • 虛擬手把已啟用",
                @"tv_toast_ctrl_lost": @"控制器已斷線 — 已自動切換為虛擬手把",
                @"tv_toast_no_ctrl": @"請先連接控制器以使用此模式",
                @"diag_log_idle": @"日誌",
                @"diag_log_rec_fmt": @"錄製 %ld秒",
                @"diag_toast_started": @"正在記錄診斷日誌（10秒）— 再次點擊可提前匯出",
                @"diag_toast_exported": @"診斷日誌已就緒 — 儲存至「檔案」或分享",
                @"diag_toast_failed": @"無法產生診斷日誌"
            },
            @"ko": @{
                @"opacity_fmt": @"투명도 %d%%",
                @"haptics_on": @"햅틱 켜짐",
                @"haptics_off": @"햅틱 꺼짐",
                @"fade_fmt": @"페이드 %ld초",
                @"fade_off": @"페이드 끔",
                @"p2_status_connected": @"연결됨",
                @"p2_status_pairing": @"페어링",
                @"p2_title_pairing": @"2P 컨트롤러 • 페어링",
                @"p2_title_connected": @"2P 컨트롤러 • 연결됨",
                @"p2_title_hotspot": @"2P • 핫스팟 준비됨",
                @"p2_title_wifi": @"2P • 로컬 Wi-Fi",
                @"p2_subtitle": @"스마트폰 2로 QR을 스캔하거나 링크를 여세요 (같은 Wi-Fi/핫스팟): 컨트롤러 + 실시간 영상 포함!",
                @"p2_copy_link": @"링크 복사",
                @"p2_close": @"닫기",
                @"p2_toast_copied_connected_fmt": @"2P 연결됨 • 링크 복사됨: %@",
                @"p2_toast_copied_fmt": @"링크 복사됨: %@",
                @"p2_toast_disabled": @"2P 멀티플레이어 비활성화됨",
                @"p2_toast_server_err": @"2P 서버 오류 — 설정에서 로컬 네트워크를 허용하세요",
                @"p2_toast_connected_tv": @"2P 컨트롤러 연결됨 (TV • 컨트롤러 전용) • Eco 60 FPS 활성",
                @"p2_toast_connected": @"2P 컨트롤러 연결됨 • Eco 60 FPS 활성",
                @"p2_toast_disconnected": @"2P 컨트롤러 연결 해제됨 — 페어링을 탭해 재연결",
                @"p2_toast_video_dedicated": @"2P 실시간 영상 활성 (전용 화면)",
                @"p2_toast_video_phone": @"스마트폰 2에서 2P 실시간 영상 활성",
                @"tv_toast_disconnected": @"AirPlay/HDMI 연결 해제 — 영상이 iPhone으로 돌아왔습니다",
                @"tv_toast_livecontainer_blocked": @"LiveContainer에서 외부 AirPlay가 차단됨 — Feather 또는 HDMI 사용",
                @"tv_toast_connect_prompt": @"TV 모드를 켜려면 AirPlay 또는 HDMI를 연결하세요",
                @"tv_toast_detected": @"AirPlay/HDMI 감지됨 — TV 모드 사용 가능",
                @"tv_toast_not_ready": @"비디오 화면 준비 안 됨 — 잠시 후 다시 시도하세요",
                @"tv_toast_active": @"TV 모드 활성 • TV에 영상, iPhone은 컨트롤러",
                @"tv_toast_off": @"TV 모드 꺼짐 — 영상이 iPhone으로 돌아왔습니다",
                @"tv_input_virtual": @"가상 패드",
                @"tv_input_controller": @"컨트롤러",
                @"tv_toast_ctrl_mode": @"TV 모드 • 컨트롤러 활성 (4초 후 OLED 절전)",
                @"tv_toast_virt_mode": @"TV 모드 • 가상 컨트롤러 활성",
                @"tv_toast_ctrl_lost": @"컨트롤러 연결 해제 — 가상 패드로 전환됨",
                @"tv_toast_no_ctrl": @"이 모드를 사용하려면 컨트롤러를 연결하세요",
                @"diag_log_idle": @"로그",
                @"diag_log_rec_fmt": @"기록 %ld초",
                @"diag_toast_started": @"진단 로그 기록 중(10초) — 다시 탭하면 바로 내보냅니다",
                @"diag_toast_exported": @"진단 로그 준비 완료 — 파일에 저장하거나 공유하세요",
                @"diag_toast_failed": @"진단 로그를 생성할 수 없습니다"
            },
            @"ru": @{
                @"opacity_fmt": @"Прозр. %d%%",
                @"haptics_on": @"Вибро ВКЛ",
                @"haptics_off": @"Вибро ВЫКЛ",
                @"fade_fmt": @"Скрыть %ldс",
                @"fade_off": @"Скрыть Выкл",
                @"p2_status_connected": @"Подключён",
                @"p2_status_pairing": @"Подкл.",
                @"p2_title_pairing": @"ГЕЙМПАД 2P • ПОДКЛЮЧЕНИЕ",
                @"p2_title_connected": @"ГЕЙМПАД 2P • ПОДКЛЮЧЁН",
                @"p2_title_hotspot": @"2P • РЕЖИМ МОДЕМА ГОТОВ",
                @"p2_title_wifi": @"2P • ЛОКАЛЬНЫЙ WI-FI",
                @"p2_subtitle": @"Отсканируйте QR на 2-м смартфоне (общий Wi-Fi или модем) или откройте ссылку: геймпад + видео!",
                @"p2_copy_link": @"Копировать",
                @"p2_close": @"Закрыть",
                @"p2_toast_copied_connected_fmt": @"2P Подключён • Ссылка скопирована: %@",
                @"p2_toast_copied_fmt": @"Ссылка скопирована: %@",
                @"p2_toast_disabled": @"Режим 2P отключён",
                @"p2_toast_server_err": @"Ошибка сервера 2P — разрешите Локальную сеть в Настройках",
                @"p2_toast_connected_tv": @"Геймпад 2P подключён (ТВ • Только геймпад) • Eco 60 FPS",
                @"p2_toast_connected": @"Геймпад 2P подключён • Eco 60 FPS активен",
                @"p2_toast_disconnected": @"Геймпад 2P отключён — нажмите Подкл. для переподключения",
                @"p2_toast_video_dedicated": @"Видео 2P активно (Отдельный экран)",
                @"p2_toast_video_phone": @"Видео 2P активно на 2-м смартфоне",
                @"tv_toast_disconnected": @"AirPlay/HDMI отключён — видео возвращено на iPhone",
                @"tv_toast_livecontainer_blocked": @"Внешний AirPlay заблокирован LiveContainer — используйте Feather или HDMI",
                @"tv_toast_connect_prompt": @"Подключите AirPlay или HDMI для включения режима ТВ",
                @"tv_toast_detected": @"Обнаружен AirPlay/HDMI — доступен режим ТВ",
                @"tv_toast_not_ready": @"Экран видео не готов — повторите через секунду",
                @"tv_toast_active": @"Режим ТВ активен • Видео на ТВ, Геймпад на iPhone",
                @"tv_toast_off": @"Режим ТВ выключен — видео возвращено на iPhone",
                @"tv_input_virtual": @"Вирт.",
                @"tv_input_controller": @"Геймпад",
                @"tv_toast_ctrl_mode": @"Режим ТВ • Геймпад активен (OLED-сон через 4с)",
                @"tv_toast_virt_mode": @"Режим ТВ • Виртуальный геймпад активен",
                @"tv_toast_ctrl_lost": @"Геймпад отключён — переключено на виртуальный",
                @"tv_toast_no_ctrl": @"Подключите геймпад для этого режима",
                @"diag_log_idle": @"ЛОГ",
                @"diag_log_rec_fmt": @"ЗАП %ldс",
                @"diag_toast_started": @"Запись диагностического лога (10с) — нажмите ещё раз для экспорта",
                @"diag_toast_exported": @"Лог готов — сохраните в Файлы или поделитесь",
                @"diag_toast_failed": @"Не удалось сохранить диагностический лог"
            },
            @"nl": @{
                @"opacity_fmt": @"Dekking %d%%",
                @"haptics_on": @"Trillen AAN",
                @"haptics_off": @"Trillen UIT",
                @"fade_fmt": @"Verv. %lds",
                @"fade_off": @"Verv. Uit",
                @"p2_status_connected": @"Verbonden",
                @"p2_status_pairing": @"Koppelen",
                @"p2_title_pairing": @"2P-CONTROLLER • KOPPELEN",
                @"p2_title_connected": @"2P-CONTROLLER • VERBONDEN",
                @"p2_title_hotspot": @"2P • HOTSPOT KLAAR",
                @"p2_title_wifi": @"2P • LOKALE WI-FI",
                @"p2_subtitle": @"Scan deze QR op Smartphone 2 (zelfde Wi-Fi of Hotspot) of open de link: controller + live video!",
                @"p2_copy_link": @"Link kopiëren",
                @"p2_close": @"Sluiten",
                @"p2_toast_copied_connected_fmt": @"2P Verbonden • Link gekopieerd: %@",
                @"p2_toast_copied_fmt": @"Link gekopieerd: %@",
                @"p2_toast_disabled": @"2P-multiplayer uitgeschakeld",
                @"p2_toast_server_err": @"2P-serverfout — sta Lokaal netwerk toe in Instellingen",
                @"p2_toast_connected_tv": @"2P-controller verbonden (TV • Alleen controller) • Eco 60 FPS actief",
                @"p2_toast_connected": @"2P-controller verbonden • Eco 60 FPS actief",
                @"p2_toast_disconnected": @"2P-controller losgekoppeld — tik op Koppelen om opnieuw te verbinden",
                @"p2_toast_video_dedicated": @"2P Live Video actief (Eigen scherm)",
                @"p2_toast_video_phone": @"2P Live Video actief op Smartphone 2",
                @"tv_toast_disconnected": @"AirPlay/HDMI losgekoppeld — video terug op iPhone",
                @"tv_toast_livecontainer_blocked": @"Externe AirPlay geblokkeerd door LiveContainer — gebruik Feather of HDMI",
                @"tv_toast_connect_prompt": @"Verbind AirPlay of HDMI om de TV-modus in te schakelen",
                @"tv_toast_detected": @"AirPlay/HDMI gedetecteerd — TV-modus beschikbaar",
                @"tv_toast_not_ready": @"Videoscherm niet gereed — probeer het zo opnieuw",
                @"tv_toast_active": @"TV-modus actief • Video op TV, Controller op iPhone",
                @"tv_toast_off": @"TV-modus uit — video terug op iPhone",
                @"tv_input_virtual": @"Virtueel",
                @"tv_input_controller": @"Controller",
                @"tv_toast_ctrl_mode": @"TV-modus • Controller actief (OLED zwart over 4s)",
                @"tv_toast_virt_mode": @"TV-modus • Virtuele controller actief",
                @"tv_toast_ctrl_lost": @"Controller losgekoppeld — overgeschakeld op Virtueel",
                @"tv_toast_no_ctrl": @"Sluit een controller aan voor deze modus",
                @"diag_log_idle": @"LOG",
                @"diag_log_rec_fmt": @"OPN %lds",
                @"diag_toast_started": @"Diagnoselog actief (10s) — tik nogmaals om direct te exporteren",
                @"diag_toast_exported": @"Diagnoselog gereed — bewaar in Bestanden of deel",
                @"diag_toast_failed": @"Kan diagnoselog niet opslaan"
            },
            @"pl": @{
                @"opacity_fmt": @"Krycie %d%%",
                @"haptics_on": @"Haptyka WŁ",
                @"haptics_off": @"Haptyka WYŁ",
                @"fade_fmt": @"Zanik %lds",
                @"fade_off": @"Zanik Wył",
                @"p2_status_connected": @"Połączono",
                @"p2_status_pairing": @"Paruj",
                @"p2_title_pairing": @"KONTROLER 2P • PAROWANIE",
                @"p2_title_connected": @"KONTROLER 2P • POŁĄCZONO",
                @"p2_title_hotspot": @"2P • HOTSPOT GOTOWY",
                @"p2_title_wifi": @"2P • LOKALNE WI-FI",
                @"p2_subtitle": @"Zeskanuj kod QR na Smartfonie 2 (to samo Wi-Fi lub Hotspot) lub otwórz link: kontroler + obraz na żywo!",
                @"p2_copy_link": @"Kopiuj link",
                @"p2_close": @"Zamknij",
                @"p2_toast_copied_connected_fmt": @"2P Połączono • Skopiowano link: %@",
                @"p2_toast_copied_fmt": @"Skopiowano link: %@",
                @"p2_toast_disabled": @"Tryb 2P wyłączony",
                @"p2_toast_server_err": @"Błąd serwera 2P — zezwól na Sieć lokalną w Ustawieniach",
                @"p2_toast_connected_tv": @"Kontroler 2P połączony (TV • Tylko kontroler) • Eco 60 FPS",
                @"p2_toast_connected": @"Kontroler 2P połączony • Eco 60 FPS aktywny",
                @"p2_toast_disconnected": @"Kontroler 2P rozłączony — dotknij Paruj, aby połączyć ponownie",
                @"p2_toast_video_dedicated": @"Obraz na żywo 2P aktywny (Osobny ekran)",
                @"p2_toast_video_phone": @"Obraz na żywo 2P aktywny na Smartfonie 2",
                @"tv_toast_disconnected": @"AirPlay/HDMI rozłączony — obraz wrócił na iPhone'a",
                @"tv_toast_livecontainer_blocked": @"Zewnętrzny AirPlay zablokowany przez LiveContainer — użyj Feather lub HDMI",
                @"tv_toast_connect_prompt": @"Podłącz AirPlay lub HDMI, aby włączyć Tryb TV",
                @"tv_toast_detected": @"Wykryto AirPlay/HDMI — Tryb TV dostępny",
                @"tv_toast_not_ready": @"Ekran wideo nie jest gotowy — spróbuj za chwilę",
                @"tv_toast_active": @"Tryb TV aktywny • Obraz na TV, Kontroler na iPhonie",
                @"tv_toast_off": @"Tryb TV wyłączony — obraz wrócił na iPhone'a",
                @"tv_input_virtual": @"Wirtualny",
                @"tv_input_controller": @"Kontroler",
                @"tv_toast_ctrl_mode": @"Tryb TV • Kontroler aktywny (wygaszenie OLED za 4s)",
                @"tv_toast_virt_mode": @"Tryb TV • Wirtualny kontroler aktywny",
                @"tv_toast_ctrl_lost": @"Kontroler rozłączony — przełączono na Wirtualny",
                @"tv_toast_no_ctrl": @"Podłącz kontroler, aby użyć tego trybu",
                @"diag_log_idle": @"LOG",
                @"diag_log_rec_fmt": @"NAG %lds",
                @"diag_toast_started": @"Nagrywanie logu diagnostycznego (10s) — dotknij ponownie, aby zapisać",
                @"diag_toast_exported": @"Log diagnostyczny gotowy — zapisz w Plikach lub udostępnij",
                @"diag_toast_failed": @"Nie udało się zapisać logu diagnostycznego"
            },
            @"tr": @{
                @"opacity_fmt": @"Opaklık %%%d",
                @"haptics_on": @"Titreşim AÇIK",
                @"haptics_off": @"Titreşim KAP.",
                @"fade_fmt": @"Solma %lds",
                @"fade_off": @"Solma Kap.",
                @"p2_status_connected": @"Bağlı",
                @"p2_status_pairing": @"Eşleştir",
                @"p2_title_pairing": @"2P KONTROLCÜ • EŞLEŞTİRME",
                @"p2_title_connected": @"2P KONTROLCÜ • BAĞLI",
                @"p2_title_hotspot": @"2P • HOTSPOT HAZIR",
                @"p2_title_wifi": @"2P • YEREL WI-FI",
                @"p2_subtitle": @"2. telefonda bu QR'ı tarayın (aynı Wi-Fi veya Hotspot) ya da bağlantıyı açın: kontrolcü + canlı video!",
                @"p2_copy_link": @"Bağlantıyı Kopyala",
                @"p2_close": @"Kapat",
                @"p2_toast_copied_connected_fmt": @"2P Bağlı • Bağlantı kopyalandı: %@",
                @"p2_toast_copied_fmt": @"Bağlantı kopyalandı: %@",
                @"p2_toast_disabled": @"2P Çok Oyunculu kapatıldı",
                @"p2_toast_server_err": @"2P sunucu hatası — Ayarlar'dan Yerel Ağ izni verin",
                @"p2_toast_connected_tv": @"2P Kontrolcü bağlandı (TV • Sadece Kontrolcü) • Eco 60 FPS aktif",
                @"p2_toast_connected": @"2P Kontrolcü bağlandı • Eco 60 FPS aktif",
                @"p2_toast_disconnected": @"2P Kontrolcü bağlantısı kesildi — tekrar bağlamak için Eşleştir'e dokunun",
                @"p2_toast_video_dedicated": @"2P Canlı Video aktif (Ayrı Ekran)",
                @"p2_toast_video_phone": @"2. telefonda 2P Canlı Video aktif",
                @"tv_toast_disconnected": @"AirPlay/HDMI bağlantısı kesildi — görüntü iPhone'a döndü",
                @"tv_toast_livecontainer_blocked": @"Harici AirPlay LiveContainer tarafından engellendi — Feather veya HDMI kullanın",
                @"tv_toast_connect_prompt": @"TV Modu için AirPlay veya HDMI bağlayın",
                @"tv_toast_detected": @"AirPlay/HDMI algılandı — TV Modu kullanılabilir",
                @"tv_toast_not_ready": @"Video ekranı hazır değil — birazdan tekrar deneyin",
                @"tv_toast_active": @"TV Modu aktif • Görüntü TV'de, Kontrolcü iPhone'da",
                @"tv_toast_off": @"TV Modu kapalı — görüntü iPhone'a döndü",
                @"tv_input_virtual": @"Sanal",
                @"tv_input_controller": @"Kontrolcü",
                @"tv_toast_ctrl_mode": @"TV Modu • Kontrolcü aktif (4 sn sonra OLED siyah)",
                @"tv_toast_virt_mode": @"TV Modu • Sanal kontrolcü aktif",
                @"tv_toast_ctrl_lost": @"Kontrolcü kesildi — Sanal moda geçildi",
                @"tv_toast_no_ctrl": @"Bu mod için bir kontrolcü bağlayın",
                @"diag_log_idle": @"LOG",
                @"diag_log_rec_fmt": @"KAY %lds",
                @"diag_toast_started": @"Tanı günlüğü kaydediliyor (10 sn) — erken dışa aktarmak için dokunun",
                @"diag_toast_exported": @"Tanı günlüğü hazır — Dosyalar'a kaydedin veya paylaşın",
                @"diag_toast_failed": @"Tanı günlüğü oluşturulamadı"
            },
            @"ar": @{
                @"opacity_fmt": @"الشفافية %d%%",
                @"haptics_on": @"الاهتزاز مفعل",
                @"haptics_off": @"الاهتزاز متوقف",
                @"fade_fmt": @"إخفاء %ldث",
                @"fade_off": @"إخفاء متوقف",
                @"p2_status_connected": @"متصل",
                @"p2_status_pairing": @"اقتران",
                @"p2_title_pairing": @"وحدة تحكم 2P • اقتران",
                @"p2_title_connected": @"وحدة تحكم 2P • متصل",
                @"p2_title_hotspot": @"2P • نقطة الاتصال جاهزة",
                @"p2_title_wifi": @"2P • Wi-Fi محلي",
                @"p2_subtitle": @"امسح رمز QR بالهاتف الثاني (نفس Wi-Fi أو نقطة الاتصال) أو افتح الرابط: تحكم + فيديو مباشر!",
                @"p2_copy_link": @"نسخ الرابط",
                @"p2_close": @"إغلاق",
                @"p2_toast_copied_connected_fmt": @"2P متصل • تم نسخ الرابط: %@",
                @"p2_toast_copied_fmt": @"تم نسخ الرابط: %@",
                @"p2_toast_disabled": @"تم إيقاف وضع اللاعبين 2P",
                @"p2_toast_server_err": @"خطأ خادم 2P — اسمح بالشبكة المحلية في الإعدادات",
                @"p2_toast_connected_tv": @"تم توصيل وحدة تحكم 2P (تلفاز • تحكم فقط) • Eco 60 FPS",
                @"p2_toast_connected": @"تم توصيل وحدة تحكم 2P • Eco 60 FPS مفعل",
                @"p2_toast_disconnected": @"انقطع اتصال 2P — اضغط اقتران لإعادة الاتصال",
                @"p2_toast_video_dedicated": @"فيديو 2P المباشر مفعل (شاشة مخصصة)",
                @"p2_toast_video_phone": @"فيديو 2P المباشر مفعل على الهاتف الثاني",
                @"tv_toast_disconnected": @"انقطع AirPlay/HDMI — عاد الفيديو إلى iPhone",
                @"tv_toast_livecontainer_blocked": @"AirPlay الخارجي محظور في LiveContainer — استخدم Feather أو HDMI",
                @"tv_toast_connect_prompt": @"صل AirPlay أو HDMI لتفعيل وضع التلفاز",
                @"tv_toast_detected": @"تم اكتشاف AirPlay/HDMI — وضع التلفاز متاح",
                @"tv_toast_not_ready": @"شاشة الفيديو غير جاهزة — حاول مرة أخرى بعد لحظة",
                @"tv_toast_active": @"وضع التلفاز مفعل • الفيديو على التلفاز والتحكم على iPhone",
                @"tv_toast_off": @"تم إيقاف وضع التلفاز — عاد الفيديو إلى iPhone",
                @"tv_input_virtual": @"افتراضي",
                @"tv_input_controller": @"يد تحكم",
                @"tv_toast_ctrl_mode": @"وضع التلفاز • يد التحكم مفعلة (شاشة سوداء خلال 4ث)",
                @"tv_toast_virt_mode": @"وضع التلفاز • التحكم الافتراضي مفعل",
                @"tv_toast_ctrl_lost": @"انقطعت يد التحكم — تم التبديل إلى الافتراضي",
                @"tv_toast_no_ctrl": @"صل يد تحكم لاستخدام هذا الوضع",
                @"diag_log_idle": @"سجل",
                @"diag_log_rec_fmt": @"تسجيل %ldث",
                @"diag_toast_started": @"جارٍ تسجيل سجل التشخيص (10ث) — اضغط مجدداً للحفظ فوراً",
                @"diag_toast_exported": @"سجل التشخيص جاهز — احفظه في الملفات أو شاركه",
                @"diag_toast_failed": @"تعذر إنشاء سجل التشخيص"
            }
        };
    });
    NSString *lang = MarathonIOSCurrentLangCode();
    NSString *val = s_table[lang][key];
    if (val) return val;
    return s_table[@"en"][key] ?: key;
}

static void GetPaletteForTheme(int theme,
                               UIColor **outPrimary,
                               UIColor **outSecondary,
                               UIColor **outFill,
                               UIColor **outKnobFill,
                               UIColor **outLabel,
                               UIColor **outPressedFill) {
    switch (theme) {
        case MARATHON_THEME_SHADOW:
            // Shadow the Hedgehog: Chaos Crimson Red & Obsidian Jet Black
            *outPrimary     = [UIColor colorWithRed:0.92 green:0.11 blue:0.18 alpha:1.0];
            *outSecondary   = [UIColor colorWithRed:1.00 green:0.78 blue:0.24 alpha:0.92];
            *outFill        = [UIColor colorWithRed:0.05 green:0.04 blue:0.05 alpha:0.74];
            *outKnobFill    = [UIColor colorWithRed:0.14 green:0.03 blue:0.05 alpha:0.94];
            *outLabel       = [UIColor colorWithRed:1.00 green:0.94 blue:0.94 alpha:1.0];
            *outPressedFill = [UIColor colorWithRed:0.86 green:0.10 blue:0.16 alpha:0.68];
            break;
        case MARATHON_THEME_SILVER:
            // Silver the Hedgehog: Psychokinetic Pure White & Bright Azure/Cyan
            *outPrimary     = [UIColor colorWithRed:0.24 green:0.86 blue:1.00 alpha:1.0];
            *outSecondary   = [UIColor colorWithRed:0.96 green:0.99 blue:1.00 alpha:0.98];
            *outFill        = [UIColor colorWithRed:0.09 green:0.22 blue:0.30 alpha:0.56];
            *outKnobFill    = [UIColor colorWithRed:0.92 green:0.98 blue:1.00 alpha:0.90];
            *outLabel       = [UIColor colorWithRed:0.98 green:1.00 blue:1.00 alpha:1.0];
            *outPressedFill = [UIColor colorWithRed:0.32 green:0.90 blue:1.00 alpha:0.64];
            break;
        case MARATHON_THEME_SONIC:
        default:
            // Sonic the Hedgehog: Electric Cobalt Blue & Crisp Pure White
            *outPrimary     = [UIColor colorWithRed:0.10 green:0.48 blue:1.00 alpha:1.0];
            *outSecondary   = [UIColor colorWithRed:0.96 green:0.98 blue:1.00 alpha:0.98];
            *outFill        = [UIColor colorWithRed:0.04 green:0.11 blue:0.26 alpha:0.64];
            *outKnobFill    = [UIColor colorWithRed:0.12 green:0.46 blue:0.98 alpha:0.92];
            *outLabel       = [UIColor colorWithRed:1.00 green:1.00 blue:1.00 alpha:1.0];
            *outPressedFill = [UIColor colorWithRed:0.16 green:0.58 blue:1.00 alpha:0.68];
            break;
    }
}

// Cap cached virtual-controller bitmap scale at 2.0x (crisp on 3x Retina while cutting backboardd GPU fill-rate by 55%!)
static CGFloat MarathonOverlayRasterScale(void) {
    CGFloat s = [UIScreen mainScreen] ? [UIScreen mainScreen].scale : 2.0;
    return (s > 2.0) ? 2.0 : (s > 0.0 ? s : 2.0);
}

// ============================================================================
// Sonic '06 Action-Gauge Concentric Analog Stick View
// ============================================================================
@interface Sonic06StickView : UIView
@property (nonatomic, strong) UIView *baseRingView;
@property (nonatomic, strong) CAShapeLayer *outerRingLayer;
@property (nonatomic, strong) CAShapeLayer *actionArcLayer;
@property (nonatomic, strong) CAShapeLayer *notchesLayer;
@property (nonatomic, strong) UIView *knobView;
@property (nonatomic, strong) CAShapeLayer *knobGlowLayer;
@property (nonatomic, strong) CAShapeLayer *knobCoreRing;
@property (nonatomic, assign) CGPoint normalizedVector;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill knobFill:(UIColor *)knobFill;
- (void)setStickVectorX:(CGFloat)nx y:(CGFloat)ny animated:(BOOL)animated;
@end

@implementation Sonic06StickView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.backgroundColor = [UIColor clearColor];
        self.layer.allowsGroupOpacity = NO;

        const CGFloat rasterScale = MarathonOverlayRasterScale();

        // Flatten the 3 static vector ring layers into 1 pre-cached GPU bitmap (zero per-frame vector rasterization!)
        _baseRingView = [[UIView alloc] initWithFrame:self.bounds];
        _baseRingView.userInteractionEnabled = NO;
        _baseRingView.backgroundColor = [UIColor clearColor];
        _baseRingView.layer.shouldRasterize = YES;
        _baseRingView.layer.rasterizationScale = rasterScale;
        _baseRingView.layer.allowsGroupOpacity = NO;
        [self addSubview:_baseRingView];

        _outerRingLayer = [CAShapeLayer layer];
        _outerRingLayer.lineWidth = 2.2;
        [_baseRingView.layer addSublayer:_outerRingLayer];

        _actionArcLayer = [CAShapeLayer layer];
        _actionArcLayer.fillColor = [UIColor clearColor].CGColor;
        _actionArcLayer.lineWidth = 3.2;
        _actionArcLayer.lineCap = kCALineCapRound;
        [_baseRingView.layer addSublayer:_actionArcLayer];

        _notchesLayer = [CAShapeLayer layer];
        _notchesLayer.fillColor = [UIColor clearColor].CGColor;
        _notchesLayer.lineWidth = 1.6;
        _notchesLayer.lineCap = kCALineCapRound;
        [_baseRingView.layer addSublayer:_notchesLayer];

        // Zero-shadow pre-rasterized knob sprite: replaces live 24px Gaussian shadow blur with a crisp baked neon rim!
        _knobView = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 52, 52)];
        _knobView.userInteractionEnabled = NO;
        _knobView.layer.borderWidth = 2.2;
        _knobView.layer.shouldRasterize = YES;
        _knobView.layer.rasterizationScale = rasterScale;
        _knobView.layer.allowsGroupOpacity = NO;
        [self addSubview:_knobView];

        _knobGlowLayer = [CAShapeLayer layer];
        _knobGlowLayer.fillColor = [UIColor clearColor].CGColor;
        _knobGlowLayer.lineWidth = 4.5;
        [_knobView.layer addSublayer:_knobGlowLayer];

        _knobCoreRing = [CAShapeLayer layer];
        _knobCoreRing.fillColor = [UIColor clearColor].CGColor;
        _knobCoreRing.lineWidth = 1.5;
        [_knobView.layer addSublayer:_knobCoreRing];
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGFloat w = self.bounds.size.width;
    CGFloat h = self.bounds.size.height;
    CGFloat r = MIN(w, h) * 0.5 - 3.0;
    CGPoint c = CGPointMake(w * 0.5, h * 0.5);

    self.baseRingView.frame = self.bounds;
    self.outerRingLayer.frame = self.bounds;
    self.outerRingLayer.path = [UIBezierPath bezierPathWithArcCenter:c radius:r startAngle:0 endAngle:M_PI * 2.0 clockwise:YES].CGPath;

    UIBezierPath *arcPath = [UIBezierPath bezierPath];
    [arcPath addArcWithCenter:c radius:(r - 6.0) startAngle:(-M_PI * 0.78) endAngle:(-M_PI * 0.22) clockwise:YES];
    [arcPath moveToPoint:CGPointMake(c.x + (r - 6.0) * cos(M_PI * 0.22), c.y + (r - 6.0) * sin(M_PI * 0.22))];
    [arcPath addArcWithCenter:c radius:(r - 6.0) startAngle:(M_PI * 0.22) endAngle:(M_PI * 0.78) clockwise:YES];
    self.actionArcLayer.frame = self.bounds;
    self.actionArcLayer.path = arcPath.CGPath;

    UIBezierPath *notches = [UIBezierPath bezierPath];
    CGFloat innerR = r - 13.0;
    CGFloat outerR = r - 5.0;
    for (int i = 0; i < 4; ++i) {
        CGFloat ang = i * (M_PI * 0.5);
        [notches moveToPoint:CGPointMake(c.x + cos(ang) * innerR, c.y + sin(ang) * innerR)];
        [notches addLineToPoint:CGPointMake(c.x + cos(ang) * outerR, c.y + sin(ang) * outerR)];
    }
    self.notchesLayer.frame = self.bounds;
    self.notchesLayer.path = notches.CGPath;

    CGFloat knobDim = MIN(w, h) * 0.42;
    self.knobView.bounds = CGRectMake(0, 0, knobDim, knobDim);
    self.knobView.layer.cornerRadius = knobDim * 0.5;
    self.knobGlowLayer.frame = self.knobView.bounds;
    self.knobGlowLayer.path = [UIBezierPath bezierPathWithOvalInRect:CGRectInset(self.knobView.bounds, 2.2, 2.2)].CGPath;
    self.knobCoreRing.frame = self.knobView.bounds;
    self.knobCoreRing.path = [UIBezierPath bezierPathWithOvalInRect:CGRectInset(self.knobView.bounds, 6.0, 6.0)].CGPath;

    [self setStickVectorX:self.normalizedVector.x y:self.normalizedVector.y animated:NO];
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill knobFill:(UIColor *)knobFill {
    self.outerRingLayer.strokeColor = [primary colorWithAlphaComponent:0.90].CGColor;
    self.outerRingLayer.fillColor = fill.CGColor;
    self.actionArcLayer.strokeColor = [secondary colorWithAlphaComponent:0.88].CGColor;
    self.notchesLayer.strokeColor = [secondary colorWithAlphaComponent:0.55].CGColor;
    self.knobView.backgroundColor = knobFill;
    self.knobView.layer.borderColor = secondary.CGColor;
    self.knobGlowLayer.strokeColor = [primary colorWithAlphaComponent:0.36].CGColor;
    self.knobCoreRing.strokeColor = [primary colorWithAlphaComponent:0.85].CGColor;
}

- (void)setStickVectorX:(CGFloat)nx y:(CGFloat)ny animated:(BOOL)animated {
    self.normalizedVector = CGPointMake(nx, ny);
    CGFloat w = self.bounds.size.width;
    CGFloat h = self.bounds.size.height;
    CGFloat travel = MIN(w, h) * 0.31;
    CGPoint target = CGPointMake(w * 0.5 + nx * travel, h * 0.5 - ny * travel);
    if (animated) {
        [UIView animateWithDuration:0.09 delay:0 options:(UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionCurveEaseOut) animations:^{
            self.knobView.center = target;
        } completion:nil];
    } else {
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        self.knobView.center = target;
        [CATransaction commit];
    }
}

@end

// ============================================================================
// Sonic '06 8-Way Chamfered D-Pad Visual View (driven by direct multi-touch)
// ============================================================================
@interface Sonic06DPadView : UIView
@property (nonatomic, strong) CAShapeLayer *crossLayer;
@property (nonatomic, strong) CAShapeLayer *upHighlight;
@property (nonatomic, strong) CAShapeLayer *downHighlight;
@property (nonatomic, strong) CAShapeLayer *leftHighlight;
@property (nonatomic, strong) CAShapeLayer *rightHighlight;
@property (nonatomic, assign) uint32_t activeMask;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill;
- (uint32_t)directionMaskForLocalPoint:(CGPoint)pt;
- (void)setVisualMask:(uint32_t)mask;
@end

@implementation Sonic06DPadView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.backgroundColor = [UIColor clearColor];
        self.layer.allowsGroupOpacity = NO;

        const CGFloat rasterScale = MarathonOverlayRasterScale();
        _crossLayer = [CAShapeLayer layer];
        _crossLayer.lineWidth = 1.8;
        _crossLayer.lineJoin = kCALineJoinRound;
        _crossLayer.shouldRasterize = YES;
        _crossLayer.rasterizationScale = rasterScale;
        [self.layer addSublayer:_crossLayer];

        _upHighlight    = [CAShapeLayer layer];
        _downHighlight  = [CAShapeLayer layer];
        _leftHighlight  = [CAShapeLayer layer];
        _rightHighlight = [CAShapeLayer layer];
        for (CAShapeLayer *hl in @[_upHighlight, _downHighlight, _leftHighlight, _rightHighlight]) {
            hl.opacity = 0.0f;
            hl.hidden = YES;
            [self.layer addSublayer:hl];
        }
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGFloat w = self.bounds.size.width;
    CGFloat h = self.bounds.size.height;
    CGFloat arm = w * 0.34;
    CGFloat lo = (w - arm) * 0.5;
    CGFloat hi = lo + arm;

    UIBezierPath *cross = [UIBezierPath bezierPath];
    [cross moveToPoint:CGPointMake(lo, 2)];
    [cross addLineToPoint:CGPointMake(hi, 2)];
    [cross addLineToPoint:CGPointMake(hi, lo)];
    [cross addLineToPoint:CGPointMake(w - 2, lo)];
    [cross addLineToPoint:CGPointMake(w - 2, hi)];
    [cross addLineToPoint:CGPointMake(hi, hi)];
    [cross addLineToPoint:CGPointMake(hi, h - 2)];
    [cross addLineToPoint:CGPointMake(lo, h - 2)];
    [cross addLineToPoint:CGPointMake(lo, hi)];
    [cross addLineToPoint:CGPointMake(2, hi)];
    [cross addLineToPoint:CGPointMake(2, lo)];
    [cross addLineToPoint:CGPointMake(lo, lo)];
    [cross closePath];

    self.crossLayer.frame = self.bounds;
    self.crossLayer.path = cross.CGPath;

    CGFloat pad = 4.0;
    self.upHighlight.frame    = self.bounds;
    self.upHighlight.path     = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(lo + pad, pad, arm - pad * 2, lo - pad) cornerRadius:4].CGPath;
    self.downHighlight.frame  = self.bounds;
    self.downHighlight.path   = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(lo + pad, hi, arm - pad * 2, (h - hi) - pad) cornerRadius:4].CGPath;
    self.leftHighlight.frame  = self.bounds;
    self.leftHighlight.path   = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(pad, lo + pad, lo - pad, arm - pad * 2) cornerRadius:4].CGPath;
    self.rightHighlight.frame = self.bounds;
    self.rightHighlight.path  = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(hi, lo + pad, (w - hi) - pad, arm - pad * 2) cornerRadius:4].CGPath;
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill {
    self.crossLayer.strokeColor = [primary colorWithAlphaComponent:0.90].CGColor;
    self.crossLayer.fillColor = fill.CGColor;
    CGColorRef hlColor = [secondary colorWithAlphaComponent:0.80].CGColor;
    self.upHighlight.fillColor    = hlColor;
    self.downHighlight.fillColor  = hlColor;
    self.leftHighlight.fillColor  = hlColor;
    self.rightHighlight.fillColor = hlColor;
}

- (uint32_t)directionMaskForLocalPoint:(CGPoint)pt {
    CGFloat cx = self.bounds.size.width * 0.5;
    CGFloat cy = self.bounds.size.height * 0.5;
    CGFloat dx = pt.x - cx;
    CGFloat dy = pt.y - cy;
    CGFloat deadzone = MIN(cx, cy) * 0.13;
    uint32_t mask = 0;
    if (std::hypot(dx, dy) >= deadzone) {
        CGFloat angle = std::atan2(dy, dx);
        if (dx > deadzone * 0.5 && std::fabs(angle) < M_PI * 0.375) mask |= kBtnDPadRight;
        if (dx < -deadzone * 0.5 && std::fabs(angle) > M_PI * 0.625) mask |= kBtnDPadLeft;
        if (dy < -deadzone * 0.5 && angle > -M_PI * 0.875 && angle < -M_PI * 0.125) mask |= kBtnDPadUp;
        if (dy > deadzone * 0.5 && angle > M_PI * 0.125 && angle < M_PI * 0.875) mask |= kBtnDPadDown;
    }
    return mask;
}

- (void)setVisualMask:(uint32_t)mask {
    if (_activeMask == mask) return;
    _activeMask = mask;
    // Disable implicit 250ms CoreAnimation fade so D-Pad highlights snap instantaneously & hide inactive layers
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    const BOOL upOn    = (mask & kBtnDPadUp)    != 0;
    const BOOL downOn  = (mask & kBtnDPadDown)  != 0;
    const BOOL leftOn  = (mask & kBtnDPadLeft)  != 0;
    const BOOL rightOn = (mask & kBtnDPadRight) != 0;
    self.upHighlight.hidden     = !upOn;
    self.upHighlight.opacity    = upOn ? 1.0f : 0.0f;
    self.downHighlight.hidden   = !downOn;
    self.downHighlight.opacity  = downOn ? 1.0f : 0.0f;
    self.leftHighlight.hidden   = !leftOn;
    self.leftHighlight.opacity  = leftOn ? 1.0f : 0.0f;
    self.rightHighlight.hidden  = !rightOn;
    self.rightHighlight.opacity = rightOn ? 1.0f : 0.0f;
    [CATransaction commit];
}

@end

// ============================================================================
// Sonic '06 Bevel Glass Pad Button (visual-only UIView driven by direct multi-touch)
// ============================================================================
@interface Sonic06PadButton : UIView
@property (nonatomic, assign) NSInteger padTag;
@property (nonatomic, strong) UILabel *titleLabel;
@property (nonatomic, strong) UIColor *xboxDotColor;
@property (nonatomic, strong) UIColor *normalFillColor;
@property (nonatomic, strong) UIColor *pressedFillColor;
@property (nonatomic, strong) CAShapeLayer *rimGlowLayer;
@property (nonatomic, strong) CAShapeLayer *innerRingLayer;
@property (nonatomic, strong) CAShapeLayer *accentDotLayer;
@property (nonatomic, assign) BOOL isPillStyle;
@property (nonatomic, assign) BOOL isABXY;
@property (nonatomic, assign) BOOL pressedState;
@property (nonatomic, assign) CGFloat baseRotationRadians;
- (CGAffineTransform)restTransform;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill pressedFill:(UIColor *)pressedFill labelColor:(UIColor *)labelColor;
- (void)setPressedVisual:(BOOL)pressed;
@end

@implementation Sonic06PadButton

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.layer.borderWidth = 2.0;
        // Pre-rasterize each button into 1 flat cached GPU bitmap with ZERO live CALayer Gaussian shadow blur!
        // Prevents backboardd from spending ~6-8ms compositing 10 live 21px blur passes + 40 sublayers at 3x Retina.
        self.layer.shouldRasterize = YES;
        self.layer.rasterizationScale = MarathonOverlayRasterScale();
        self.layer.allowsGroupOpacity = NO;

        _rimGlowLayer = [CAShapeLayer layer];
        _rimGlowLayer.fillColor = [UIColor clearColor].CGColor;
        _rimGlowLayer.lineWidth = 4.5;
        [self.layer addSublayer:_rimGlowLayer];

        _innerRingLayer = [CAShapeLayer layer];
        _innerRingLayer.fillColor = [UIColor clearColor].CGColor;
        _innerRingLayer.lineWidth = 1.0;
        [self.layer addSublayer:_innerRingLayer];

        _accentDotLayer = [CAShapeLayer layer];
        [self.layer addSublayer:_accentDotLayer];

        _titleLabel = [[UILabel alloc] initWithFrame:CGRectZero];
        _titleLabel.textAlignment = NSTextAlignmentCenter;
        _titleLabel.userInteractionEnabled = NO;
        [self addSubview:_titleLabel];
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGFloat corner = self.isPillStyle ? (self.bounds.size.height * 0.45) : (self.bounds.size.height * 0.5);
    self.layer.cornerRadius = corner;

    self.titleLabel.frame = self.bounds;
    self.rimGlowLayer.frame = self.bounds;
    CGRect rimInset = CGRectInset(self.bounds, 2.2, 2.2);
    self.rimGlowLayer.path = [UIBezierPath bezierPathWithRoundedRect:rimInset cornerRadius:MAX(2.0, corner - 2.0)].CGPath;

    self.innerRingLayer.frame = self.bounds;
    CGRect inset = CGRectInset(self.bounds, 4.5, 4.5);
    self.innerRingLayer.path = [UIBezierPath bezierPathWithRoundedRect:inset cornerRadius:MAX(2.0, corner - 4.0)].CGPath;

    if (self.xboxDotColor) {
        CGFloat dotR = MAX(3.2, self.bounds.size.height * 0.054);
        CGRect dotRect = CGRectMake(self.bounds.size.width * 0.5 - dotR, self.bounds.size.height - dotR * 3.1, dotR * 2, dotR * 2);
        self.accentDotLayer.frame = self.bounds;
        self.accentDotLayer.path = [UIBezierPath bezierPathWithOvalInRect:dotRect].CGPath;
        self.accentDotLayer.fillColor = self.xboxDotColor.CGColor;
        self.accentDotLayer.hidden = NO;
    } else {
        self.accentDotLayer.hidden = YES;
    }
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill pressedFill:(UIColor *)pressedFill labelColor:(UIColor *)labelColor {
    self.normalFillColor = fill;
    self.pressedFillColor = pressedFill;
    self.backgroundColor = self.pressedState ? pressedFill : fill;
    self.layer.borderColor = [primary colorWithAlphaComponent:0.92].CGColor;
    self.rimGlowLayer.strokeColor = [primary colorWithAlphaComponent:0.32].CGColor;
    self.innerRingLayer.strokeColor = [secondary colorWithAlphaComponent:0.42].CGColor;
    self.titleLabel.textColor = labelColor;
}

- (CGAffineTransform)restTransform {
    return (std::fabs(self.baseRotationRadians) > 0.0001)
        ? CGAffineTransformMakeRotation(self.baseRotationRadians)
        : CGAffineTransformIdentity;
}

- (void)setPressedVisual:(BOOL)pressed {
    if (_pressedState == pressed) return;
    _pressedState = pressed;
    const CGAffineTransform baseT = [self restTransform];
    if (pressed) {
        // Instant zero-latency press response (preserves baseRotationRadians for rotated Thumb Arc triggers)
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        self.backgroundColor = self.pressedFillColor ?: self.normalFillColor;
        self.transform = CGAffineTransformScale(baseT, 0.91, 0.91);
        [CATransaction commit];
    } else {
        self.backgroundColor = self.normalFillColor;
        [UIView animateWithDuration:0.055 delay:0 options:UIViewAnimationOptionBeginFromCurrentState animations:^{
            self.transform = baseT;
        } completion:nil];
    }
}

@end

// ============================================================================
// Minimal Contextual RT Toggle Button (Upper-Right ABXY Nook)
// Clean flat Retina vector glyphs (CoreGraphics/CAShapeLayer, 1.5-2.0pt strokes,
// zero 3D bevels):
//   1) SilverPsychokinesis: open palm outline + Silver glove circle/wrist line
//   2) SolarisSuper: 7 flat Chaos Emerald diamond polygons + CABasicAnimation pulse
//   3) SonicEliseFlameShield: geometric shield outline + sleek flat flame glyph
// ============================================================================
@interface Sonic06ContextRTButton : UIView
@property (nonatomic, assign) int contextMode;
@property (nonatomic, assign) BOOL toggleActive;
@property (nonatomic, assign) BOOL pressedState;
@property (nonatomic, strong) CAShapeLayer *borderRingLayer;
@property (nonatomic, strong) CAShapeLayer *glowRingLayer;
@property (nonatomic, strong) CAShapeLayer *palmOutlineLayer;
@property (nonatomic, strong) CAShapeLayer *palmEmblemLayer;
@property (nonatomic, strong) CALayer *emeraldRingLayer;
@property (nonatomic, strong) NSArray<CAShapeLayer *> *emeraldGemLayers;
@property (nonatomic, strong) CAShapeLayer *shieldOutlineLayer;
@property (nonatomic, strong) CAShapeLayer *shieldFlameLayer;
- (void)setContextMode:(int)mode;
- (void)setToggleActive:(BOOL)active animated:(BOOL)animated;
- (void)setPressedVisual:(BOOL)pressed;
@end

@implementation Sonic06ContextRTButton

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.opaque = NO;
        self.clipsToBounds = NO;
        self.hidden = YES;
        self.alpha = 0.0;
        self.layer.allowsGroupOpacity = NO;

        const CGFloat scale = MarathonOverlayRasterScale();

        _glowRingLayer = [CAShapeLayer layer];
        _glowRingLayer.fillColor = [UIColor clearColor].CGColor;
        _glowRingLayer.lineWidth = 2.0;
        _glowRingLayer.contentsScale = scale;
        _glowRingLayer.opacity = 0.0;
        [self.layer addSublayer:_glowRingLayer];

        _borderRingLayer = [CAShapeLayer layer];
        _borderRingLayer.fillColor = [UIColor colorWithRed:0.04 green:0.06 blue:0.11 alpha:0.62].CGColor;
        _borderRingLayer.lineWidth = 1.75;
        _borderRingLayer.contentsScale = scale;
        [self.layer addSublayer:_borderRingLayer];

        // Mode 1: Silver Psychokinesis (minimal open palm + Silver glove circle & wrist line)
        _palmOutlineLayer = [CAShapeLayer layer];
        _palmOutlineLayer.fillColor = [UIColor clearColor].CGColor;
        _palmOutlineLayer.lineWidth = 1.65;
        _palmOutlineLayer.lineCap = kCALineCapRound;
        _palmOutlineLayer.lineJoin = kCALineJoinRound;
        _palmOutlineLayer.contentsScale = scale;
        _palmOutlineLayer.hidden = YES;
        [self.layer addSublayer:_palmOutlineLayer];

        _palmEmblemLayer = [CAShapeLayer layer];
        _palmEmblemLayer.fillColor = [UIColor clearColor].CGColor;
        _palmEmblemLayer.lineWidth = 1.55;
        _palmEmblemLayer.lineCap = kCALineCapRound;
        _palmEmblemLayer.lineJoin = kCALineJoinRound;
        _palmEmblemLayer.contentsScale = scale;
        _palmEmblemLayer.hidden = YES;
        [self.layer addSublayer:_palmEmblemLayer];

        // Mode 2: Solaris Super (7 flat Chaos Emerald cut-gem polygons in a symmetrical ring)
        _emeraldRingLayer = [CALayer layer];
        _emeraldRingLayer.contentsScale = scale;
        _emeraldRingLayer.hidden = YES;
        [self.layer addSublayer:_emeraldRingLayer];

        NSMutableArray<CAShapeLayer *> *gems = [NSMutableArray arrayWithCapacity:7];
        for (int i = 0; i < 7; ++i) {
            CAShapeLayer *gem = [CAShapeLayer layer];
            gem.lineWidth = 0.75;
            gem.lineJoin = kCALineJoinRound;
            gem.contentsScale = scale;
            [_emeraldRingLayer addSublayer:gem];
            [gems addObject:gem];
        }
        _emeraldGemLayers = [gems copy];

        // Mode 3: Sonic carrying Elise Flame Shield (geometric shield + minimal flat flame)
        _shieldOutlineLayer = [CAShapeLayer layer];
        _shieldOutlineLayer.fillColor = [UIColor clearColor].CGColor;
        _shieldOutlineLayer.lineWidth = 1.75;
        _shieldOutlineLayer.lineCap = kCALineCapRound;
        _shieldOutlineLayer.lineJoin = kCALineJoinRound;
        _shieldOutlineLayer.contentsScale = scale;
        _shieldOutlineLayer.hidden = YES;
        [self.layer addSublayer:_shieldOutlineLayer];

        _shieldFlameLayer = [CAShapeLayer layer];
        _shieldFlameLayer.lineWidth = 1.55;
        _shieldFlameLayer.lineCap = kCALineCapRound;
        _shieldFlameLayer.lineJoin = kCALineJoinRound;
        _shieldFlameLayer.contentsScale = scale;
        _shieldFlameLayer.hidden = YES;
        [self.layer addSublayer:_shieldFlameLayer];

        _contextMode = MARATHON_CTX_RT_NONE;
        _toggleActive = NO;
        _pressedState = NO;
        [self updateAppearanceAnimated:NO];
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    const CGRect b = self.bounds;
    const CGFloat s = MIN(b.size.width, b.size.height);
    if (s < 8.0) return;
    const CGFloat cx = b.size.width * 0.5;
    const CGFloat cy = b.size.height * 0.5;

    [CATransaction begin];
    [CATransaction setDisableActions:YES];

    const CGRect ringRect = CGRectInset(b, 1.0, 1.0);
    UIBezierPath *circlePath = [UIBezierPath bezierPathWithOvalInRect:ringRect];
    self.borderRingLayer.frame = b;
    self.borderRingLayer.path = circlePath.CGPath;

    const CGRect glowRect = CGRectInset(b, 0.5, 0.5);
    UIBezierPath *glowPath = [UIBezierPath bezierPathWithOvalInRect:glowRect];
    self.glowRingLayer.frame = b;
    self.glowRingLayer.path = glowPath.CGPath;
    self.glowRingLayer.shadowPath = glowPath.CGPath;
    self.glowRingLayer.shadowOffset = CGSizeZero;
    self.glowRingLayer.shadowRadius = 7.0;

    // 1. Silver Psychokinesis: minimal open hand silhouette + Silver's circular glove emblem & wrist line
    // Coordinates normalized in [-0.5..+0.5] mapped cleanly into an inner icon box (58% of button diameter)
    const CGFloat iconR = s * 0.30;
    auto ptAt = [=](CGFloat nx, CGFloat ny) -> CGPoint {
        return CGPointMake(cx + nx * iconR, cy + ny * iconR);
    };

    UIBezierPath *palm = [UIBezierPath bezierPath];
    // Open palm silhouette starting at left wrist, sweeping thumb -> 4 fingers -> right wrist
    [palm moveToPoint:ptAt(-0.44, 0.88)];
    [palm addLineToPoint:ptAt(-0.48, 0.34)];
    // Thumb
    [palm addQuadCurveToPoint:ptAt(-0.88, -0.10) controlPoint:ptAt(-0.80, 0.16)];
    [palm addQuadCurveToPoint:ptAt(-0.62, -0.26) controlPoint:ptAt(-0.86, -0.32)];
    [palm addLineToPoint:ptAt(-0.42, -0.02)];
    // Index finger
    [palm addLineToPoint:ptAt(-0.44, -0.74)];
    [palm addQuadCurveToPoint:ptAt(-0.18, -0.74) controlPoint:ptAt(-0.31, -0.94)];
    [palm addLineToPoint:ptAt(-0.16, -0.18)];
    // Middle finger
    [palm addLineToPoint:ptAt(-0.13, -0.90)];
    [palm addQuadCurveToPoint:ptAt(0.13, -0.90) controlPoint:ptAt(0.00, -1.08)];
    [palm addLineToPoint:ptAt(0.16, -0.18)];
    // Ring finger
    [palm addLineToPoint:ptAt(0.19, -0.76)];
    [palm addQuadCurveToPoint:ptAt(0.45, -0.74) controlPoint:ptAt(0.32, -0.95)];
    [palm addLineToPoint:ptAt(0.44, -0.08)];
    // Pinky finger
    [palm addLineToPoint:ptAt(0.52, -0.46)];
    [palm addQuadCurveToPoint:ptAt(0.75, -0.38) controlPoint:ptAt(0.68, -0.62)];
    [palm addLineToPoint:ptAt(0.62, 0.32)];
    [palm addQuadCurveToPoint:ptAt(0.44, 0.88) controlPoint:ptAt(0.56, 0.68)];
    [palm closePath];
    self.palmOutlineLayer.frame = b;
    self.palmOutlineLayer.path = palm.CGPath;
    self.palmOutlineLayer.lineWidth = MAX(1.5, MIN(1.9, s * 0.036));

    // Silver's iconic glove emblem: crisp circle in center of palm + vertical line down to wrist
    UIBezierPath *emblem = [UIBezierPath bezierPath];
    const CGPoint emblemCenter = ptAt(0.04, 0.30);
    const CGFloat emblemR = iconR * 0.25;
    [emblem addArcWithCenter:emblemCenter radius:emblemR startAngle:0.0 endAngle:(CGFloat)(M_PI * 2.0) clockwise:YES];
    [emblem moveToPoint:CGPointMake(emblemCenter.x, emblemCenter.y + emblemR)];
    [emblem addLineToPoint:ptAt(0.04, 0.84)];
    self.palmEmblemLayer.frame = b;
    self.palmEmblemLayer.path = emblem.CGPath;
    self.palmEmblemLayer.lineWidth = MAX(1.5, MIN(1.85, s * 0.034));

    // 2. Solaris Super: 7 flat cut-gem diamond polygons evenly arranged around a circle
    self.emeraldRingLayer.frame = b;
    const CGFloat orbitR = s * 0.275;
    const CGFloat gemLen = s * 0.135;
    const CGFloat gemWid = s * 0.088;
    for (NSUInteger i = 0; i < self.emeraldGemLayers.count; ++i) {
        const double ang = -M_PI_2 + (static_cast<double>(i) * (2.0 * M_PI / 7.0));
        const CGFloat dirX = static_cast<CGFloat>(std::cos(ang));
        const CGFloat dirY = static_cast<CGFloat>(std::sin(ang));
        const CGFloat perpX = -dirY;
        const CGFloat perpY = dirX;
        const CGFloat gx = cx + dirX * orbitR;
        const CGFloat gy = cy + dirY * orbitR;

        // Clean 4-point flat cut diamond oriented radially
        UIBezierPath *gemPath = [UIBezierPath bezierPath];
        [gemPath moveToPoint:CGPointMake(gx + dirX * gemLen * 0.56, gy + dirY * gemLen * 0.56)];
        [gemPath addLineToPoint:CGPointMake(gx + perpX * gemWid * 0.54, gy + perpY * gemWid * 0.54)];
        [gemPath addLineToPoint:CGPointMake(gx - dirX * gemLen * 0.50, gy - dirY * gemLen * 0.50)];
        [gemPath addLineToPoint:CGPointMake(gx - perpX * gemWid * 0.54, gy - perpY * gemWid * 0.54)];
        [gemPath closePath];

        CAShapeLayer *gemLayer = self.emeraldGemLayers[i];
        gemLayer.frame = b;
        gemLayer.path = gemPath.CGPath;
    }

    // 3. Elise Flame Shield: sleek geometric shield outline + single minimal flat flame glyph
    const CGFloat shR = s * 0.30;
    auto sPt = [=](CGFloat nx, CGFloat ny) -> CGPoint {
        return CGPointMake(cx + nx * shR, cy + ny * shR);
    };
    UIBezierPath *shield = [UIBezierPath bezierPath];
    [shield moveToPoint:sPt(0.0, -0.94)];
    [shield addQuadCurveToPoint:sPt(0.78, -0.62) controlPoint:sPt(0.46, -0.84)];
    [shield addLineToPoint:sPt(0.78, 0.04)];
    [shield addQuadCurveToPoint:sPt(0.0, 0.96) controlPoint:sPt(0.70, 0.62)];
    [shield addQuadCurveToPoint:sPt(-0.78, 0.04) controlPoint:sPt(-0.70, 0.62)];
    [shield addLineToPoint:sPt(-0.78, -0.62)];
    [shield addQuadCurveToPoint:sPt(0.0, -0.94) controlPoint:sPt(-0.46, -0.84)];
    [shield closePath];
    self.shieldOutlineLayer.frame = b;
    self.shieldOutlineLayer.path = shield.CGPath;
    self.shieldOutlineLayer.lineWidth = MAX(1.6, MIN(2.0, s * 0.038));

    UIBezierPath *flame = [UIBezierPath bezierPath];
    [flame moveToPoint:sPt(0.0, -0.46)];
    [flame addCurveToPoint:sPt(0.36, 0.16) controlPoint1:sPt(0.28, -0.22) controlPoint2:sPt(0.40, -0.02)];
    [flame addQuadCurveToPoint:sPt(0.0, 0.50) controlPoint:sPt(0.32, 0.46)];
    [flame addQuadCurveToPoint:sPt(-0.36, 0.16) controlPoint:sPt(-0.32, 0.46)];
    [flame addCurveToPoint:sPt(0.0, -0.46) controlPoint1:sPt(-0.40, -0.02) controlPoint2:sPt(-0.24, -0.18)];
    [flame closePath];
    self.shieldFlameLayer.frame = b;
    self.shieldFlameLayer.path = flame.CGPath;
    self.shieldFlameLayer.lineWidth = MAX(1.5, MIN(1.85, s * 0.034));

    [CATransaction commit];
}

- (void)stopSolarisPulseAnimations {
    [self.emeraldRingLayer removeAnimationForKey:@"solarisEmeraldPulse"];
    [self.glowRingLayer removeAnimationForKey:@"solarisGlowPulse"];
}

- (void)startSolarisPulseAnimationsIfNeeded {
    if (self.contextMode != MARATHON_CTX_RT_SOLARIS_SUPER || !self.toggleActive || self.hidden) {
        [self stopSolarisPulseAnimations];
        return;
    }
    if (![self.emeraldRingLayer animationForKey:@"solarisEmeraldPulse"]) {
        CABasicAnimation *scaleAnim = [CABasicAnimation animationWithKeyPath:@"transform.scale"];
        scaleAnim.fromValue = @(0.95);
        scaleAnim.toValue = @(1.06);
        CABasicAnimation *opacityAnim = [CABasicAnimation animationWithKeyPath:@"opacity"];
        opacityAnim.fromValue = @(0.80);
        opacityAnim.toValue = @(1.00);
        CAAnimationGroup *group = [CAAnimationGroup animation];
        group.animations = @[ scaleAnim, opacityAnim ];
        group.duration = 0.82;
        group.autoreverses = YES;
        group.repeatCount = HUGE_VALF;
        group.timingFunction = [CAMediaTimingFunction functionWithName:kCAMediaTimingFunctionEaseInEaseOut];
        group.removedOnCompletion = NO;
        [self.emeraldRingLayer addAnimation:group forKey:@"solarisEmeraldPulse"];
    }
    if (![self.glowRingLayer animationForKey:@"solarisGlowPulse"]) {
        CABasicAnimation *glowAnim = [CABasicAnimation animationWithKeyPath:@"opacity"];
        glowAnim.fromValue = @(0.55);
        glowAnim.toValue = @(1.00);
        glowAnim.duration = 0.82;
        glowAnim.autoreverses = YES;
        glowAnim.repeatCount = HUGE_VALF;
        glowAnim.timingFunction = [CAMediaTimingFunction functionWithName:kCAMediaTimingFunctionEaseInEaseOut];
        glowAnim.removedOnCompletion = NO;
        [self.glowRingLayer addAnimation:glowAnim forKey:@"solarisGlowPulse"];
    }
}

- (void)updateAppearanceAnimated:(BOOL)animated {
    const BOOL active = self.toggleActive;
    const int mode = self.contextMode;

    static NSArray<UIColor *> *s_emeraldColors = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        // Canonical 7 Chaos Emerald colors: Cyan, Blue, Green, Yellow, Red, Purple, White
        s_emeraldColors = @[
            [UIColor colorWithRed:0.00 green:0.90 blue:1.00 alpha:1.0],
            [UIColor colorWithRed:0.18 green:0.50 blue:1.00 alpha:1.0],
            [UIColor colorWithRed:0.05 green:0.90 blue:0.46 alpha:1.0],
            [UIColor colorWithRed:1.00 green:0.84 blue:0.05 alpha:1.0],
            [UIColor colorWithRed:1.00 green:0.14 blue:0.30 alpha:1.0],
            [UIColor colorWithRed:0.82 green:0.18 blue:1.00 alpha:1.0],
            [UIColor colorWithRed:0.96 green:0.98 blue:1.00 alpha:1.0]
        ];
    });

    [CATransaction begin];
    [CATransaction setDisableActions:!animated];
    if (animated) {
        [CATransaction setAnimationDuration:0.14];
    }

    self.palmOutlineLayer.hidden   = (mode != MARATHON_CTX_RT_SILVER_PK);
    self.palmEmblemLayer.hidden    = (mode != MARATHON_CTX_RT_SILVER_PK);
    self.emeraldRingLayer.hidden   = (mode != MARATHON_CTX_RT_SOLARIS_SUPER);
    self.shieldOutlineLayer.hidden = (mode != MARATHON_CTX_RT_ELISE_SHIELD);
    self.shieldFlameLayer.hidden   = (mode != MARATHON_CTX_RT_ELISE_SHIELD);

    if (mode == MARATHON_CTX_RT_SILVER_PK) {
        UIColor *offStroke = [UIColor colorWithRed:0.84 green:0.96 blue:1.00 alpha:0.65];
        UIColor *onStroke  = [UIColor colorWithRed:0.00 green:0.898 blue:1.00 alpha:1.0]; // #00E5FF
        self.palmOutlineLayer.strokeColor = (active ? onStroke : offStroke).CGColor;
        self.palmEmblemLayer.strokeColor  = (active ? onStroke : offStroke).CGColor;
        self.palmEmblemLayer.fillColor    = (active
            ? [UIColor colorWithRed:0.00 green:0.898 blue:1.00 alpha:0.22]
            : [UIColor clearColor]).CGColor;
        self.borderRingLayer.fillColor = (active
            ? [UIColor colorWithRed:0.00 green:0.72 blue:0.90 alpha:0.26]
            : [UIColor colorWithRed:0.04 green:0.06 blue:0.11 alpha:0.60]).CGColor;
        self.borderRingLayer.strokeColor = (active
            ? onStroke
            : [UIColor colorWithRed:0.74 green:0.92 blue:1.00 alpha:0.42]).CGColor;
        self.glowRingLayer.strokeColor = onStroke.CGColor;
        self.glowRingLayer.shadowColor = onStroke.CGColor;
        self.glowRingLayer.shadowOpacity = active ? 0.72f : 0.0f;
        self.glowRingLayer.opacity = active ? 0.95f : 0.0f;
    } else if (mode == MARATHON_CTX_RT_SOLARIS_SUPER) {
        UIColor *goldRing = [UIColor colorWithRed:1.00 green:0.84 blue:0.32 alpha:1.0];
        const CGFloat gemAlpha = active ? 1.0 : 0.55;
        const CGFloat strokeAlpha = active ? 0.90 : 0.30;
        for (NSUInteger i = 0; i < self.emeraldGemLayers.count && i < s_emeraldColors.count; ++i) {
            CAShapeLayer *gem = self.emeraldGemLayers[i];
            UIColor *c = s_emeraldColors[i];
            gem.fillColor = [c colorWithAlphaComponent:gemAlpha].CGColor;
            gem.strokeColor = [[UIColor whiteColor] colorWithAlphaComponent:strokeAlpha].CGColor;
        }
        self.borderRingLayer.fillColor = (active
            ? [UIColor colorWithRed:0.96 green:0.76 blue:0.18 alpha:0.22]
            : [UIColor colorWithRed:0.05 green:0.06 blue:0.11 alpha:0.60]).CGColor;
        self.borderRingLayer.strokeColor = (active
            ? goldRing
            : [UIColor colorWithRed:1.00 green:0.90 blue:0.62 alpha:0.40]).CGColor;
        self.glowRingLayer.strokeColor = goldRing.CGColor;
        self.glowRingLayer.shadowColor = goldRing.CGColor;
        self.glowRingLayer.shadowOpacity = active ? 0.78f : 0.0f;
        self.glowRingLayer.opacity = active ? 0.95f : 0.0f;
    } else if (mode == MARATHON_CTX_RT_ELISE_SHIELD) {
        UIColor *offStroke = [UIColor colorWithRed:1.00 green:0.91 blue:0.78 alpha:0.65];
        UIColor *onOuter   = [UIColor colorWithRed:1.00 green:0.541 blue:0.00 alpha:1.0]; // #FF8A00
        UIColor *onInner   = [UIColor colorWithRed:1.00 green:0.784 blue:0.341 alpha:1.0]; // #FFC857
        self.shieldOutlineLayer.strokeColor = (active ? onOuter : offStroke).CGColor;
        self.shieldOutlineLayer.fillColor   = (active
            ? [UIColor colorWithRed:1.00 green:0.541 blue:0.00 alpha:0.16]
            : [UIColor clearColor]).CGColor;
        self.shieldFlameLayer.strokeColor   = (active ? onInner : offStroke).CGColor;
        self.shieldFlameLayer.fillColor     = (active
            ? [UIColor colorWithRed:1.00 green:0.72 blue:0.18 alpha:0.38]
            : [UIColor clearColor]).CGColor;
        self.borderRingLayer.fillColor = (active
            ? [UIColor colorWithRed:0.95 green:0.46 blue:0.04 alpha:0.25]
            : [UIColor colorWithRed:0.05 green:0.06 blue:0.11 alpha:0.60]).CGColor;
        self.borderRingLayer.strokeColor = (active
            ? onOuter
            : [UIColor colorWithRed:1.00 green:0.80 blue:0.54 alpha:0.42]).CGColor;
        self.glowRingLayer.strokeColor = onInner.CGColor;
        self.glowRingLayer.shadowColor = onOuter.CGColor;
        self.glowRingLayer.shadowOpacity = active ? 0.75f : 0.0f;
        self.glowRingLayer.opacity = active ? 0.95f : 0.0f;
    } else {
        self.glowRingLayer.shadowOpacity = 0.0f;
        self.glowRingLayer.opacity = 0.0f;
    }

    [CATransaction commit];

    if (mode == MARATHON_CTX_RT_SOLARIS_SUPER && active && !self.hidden) {
        [self startSolarisPulseAnimationsIfNeeded];
    } else {
        [self stopSolarisPulseAnimations];
    }
}

- (void)setContextMode:(int)mode {
    if (_contextMode == mode) return;
    _contextMode = mode;
    [self updateAppearanceAnimated:NO];
}

- (void)setToggleActive:(BOOL)active animated:(BOOL)animated {
    if (_toggleActive == active) {
        if (!active) [self stopSolarisPulseAnimations];
        return;
    }
    _toggleActive = active;
    [self updateAppearanceAnimated:animated];
}

- (void)setPressedVisual:(BOOL)pressed {
    if (_pressedState == pressed) return;
    _pressedState = pressed;
    if (pressed) {
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        self.transform = CGAffineTransformMakeScale(0.90, 0.90);
        [CATransaction commit];
    } else {
        [UIView animateWithDuration:0.07 delay:0 options:UIViewAnimationOptionBeginFromCurrentState animations:^{
            self.transform = CGAffineTransformIdentity;
        } completion:nil];
    }
}

@end

// ============================================================================
// Sonic '06 Clockwork Gear Multifunction Button (AppIcon-inspired)
// Outer 12-tooth bevelled gear rotates smoothly when toggling the Quick-HUD drawer;
// Inner minimalist neon emblem stays upright and adapts live to Sonic / Shadow / Silver!
// ============================================================================
@interface Sonic06GearRingView : UIView
@property (nonatomic, assign) int theme;
@property (nonatomic, assign) BOOL drawerOpen;
@property (nonatomic, assign) BOOL pressedState;
@end

@implementation Sonic06GearRingView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.backgroundColor = [UIColor clearColor];
        self.opaque = NO;
        self.contentMode = UIViewContentModeRedraw;
    }
    return self;
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    CGFloat w = rect.size.width;
    CGFloat h = rect.size.height;
    CGPoint c = CGPointMake(w * 0.5, h * 0.5);
    CGFloat R = MIN(w, h) * 0.5 - 2.0;
    if (R < 8.0) return;

    UIColor *primary = nil, *secondary = nil, *fill = nil, *knobFill = nil, *label = nil, *pressedFill = nil;
    GetPaletteForTheme(self.theme, &primary, &secondary, &fill, &knobFill, &label, &pressedFill);

    // Metallic rim accent inspired by AppIcon.jpg's clockwork ring, fused with active character palette
    UIColor *gearRimLight = nil;
    UIColor *gearRimDark  = nil;
    UIColor *dialBg       = nil;
    switch (self.theme) {
        case MARATHON_THEME_SHADOW:
            gearRimLight = [UIColor colorWithRed:1.00 green:0.76 blue:0.32 alpha:0.96];
            gearRimDark  = [UIColor colorWithRed:0.78 green:0.12 blue:0.18 alpha:0.94];
            dialBg       = [UIColor colorWithRed:0.06 green:0.03 blue:0.05 alpha:0.88];
            break;
        case MARATHON_THEME_SILVER:
            gearRimLight = [UIColor colorWithRed:0.94 green:0.99 blue:1.00 alpha:0.96];
            gearRimDark  = [UIColor colorWithRed:0.20 green:0.76 blue:0.96 alpha:0.92];
            dialBg       = [UIColor colorWithRed:0.06 green:0.16 blue:0.22 alpha:0.86];
            break;
        case MARATHON_THEME_SONIC:
        default:
            gearRimLight = [UIColor colorWithRed:0.98 green:0.86 blue:0.46 alpha:0.95];
            gearRimDark  = [UIColor colorWithRed:0.14 green:0.50 blue:0.98 alpha:0.94];
            dialBg       = [UIColor colorWithRed:0.04 green:0.09 blue:0.21 alpha:0.88];
            break;
    }

    // 1. Build 12-tooth bevelled trapezoid clockwork cogwheel path
    const int kTeeth = 12;
    const CGFloat rOuter = R * 0.98;
    const CGFloat rRoot  = R * 0.81;
    const CGFloat step   = (M_PI * 2.0) / static_cast<CGFloat>(kTeeth);

    UIBezierPath *gearPath = [UIBezierPath bezierPath];
    for (int i = 0; i < kTeeth; ++i) {
        CGFloat baseA = i * step - M_PI * 0.5;
        CGFloat a0 = baseA - step * 0.25; // root left
        CGFloat a1 = baseA - step * 0.14; // tip left
        CGFloat a2 = baseA + step * 0.14; // tip right
        CGFloat a3 = baseA + step * 0.25; // root right

        CGPoint p0 = CGPointMake(c.x + std::cos(a0) * rRoot,  c.y + std::sin(a0) * rRoot);
        CGPoint p1 = CGPointMake(c.x + std::cos(a1) * rOuter, c.y + std::sin(a1) * rOuter);
        CGPoint p2 = CGPointMake(c.x + std::cos(a2) * rOuter, c.y + std::sin(a2) * rOuter);
        CGPoint p3 = CGPointMake(c.x + std::cos(a3) * rRoot,  c.y + std::sin(a3) * rRoot);

        if (i == 0) {
            [gearPath moveToPoint:p0];
        } else {
            [gearPath addLineToPoint:p0];
        }
        [gearPath addLineToPoint:p1];
        [gearPath addLineToPoint:p2];
        [gearPath addLineToPoint:p3];
    }
    [gearPath closePath];

    // Outer subtle aura glow when drawer is open or pressed
    CGContextSaveGState(ctx);
    CGFloat glowAlpha = self.drawerOpen ? 0.85 : (self.pressedState ? 0.95 : 0.45);
    CGContextSetShadowWithColor(ctx, CGSizeZero, self.drawerOpen ? 7.0 : 4.0, [primary colorWithAlphaComponent:glowAlpha].CGColor);
    [gearPath addClip];

    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    NSArray *gradColors = @[
        (id)[gearRimLight colorWithAlphaComponent:self.drawerOpen ? 1.0 : 0.88].CGColor,
        (id)[gearRimDark colorWithAlphaComponent:0.92].CGColor
    ];
    CGFloat locs[2] = { 0.0, 1.0 };
    CGGradientRef grad = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)gradColors, locs);
    CGContextDrawLinearGradient(ctx, grad,
                                CGPointMake(c.x - R, c.y - R),
                                CGPointMake(c.x + R, c.y + R), 0);
    CGGradientRelease(grad);
    CGColorSpaceRelease(cs);
    CGContextRestoreGState(ctx);

    // Crisp outer cog outline
    [[gearRimLight colorWithAlphaComponent:0.85] setStroke];
    gearPath.lineWidth = 1.1;
    gearPath.lineJoinStyle = kCGLineJoinRound;
    [gearPath stroke];

    // 2. Inner dark clockwork dial face
    CGFloat rDial = R * 0.72;
    UIBezierPath *dialPath = [UIBezierPath bezierPathWithArcCenter:c radius:rDial startAngle:0 endAngle:M_PI * 2.0 clockwise:YES];
    [(self.pressedState ? pressedFill : dialBg) setFill];
    [dialPath fill];

    // Inner bevel ring
    [[primary colorWithAlphaComponent:self.drawerOpen ? 0.95 : 0.70] setStroke];
    dialPath.lineWidth = 1.4;
    [dialPath stroke];

    // 3. 12 subtle clock-dial tick marks (cardinals slightly longer, matching AppIcon.jpg)
    for (int i = 0; i < 12; ++i) {
        CGFloat a = i * (M_PI / 6.0) - M_PI * 0.5;
        BOOL isCardinal = (i % 3 == 0);
        CGFloat tOuter = rDial - 2.0;
        CGFloat tInner = rDial - (isCardinal ? 5.2 : 3.6);
        UIBezierPath *tick = [UIBezierPath bezierPath];
        [tick moveToPoint:CGPointMake(c.x + std::cos(a) * tInner, c.y + std::sin(a) * tInner)];
        [tick addLineToPoint:CGPointMake(c.x + std::cos(a) * tOuter, c.y + std::sin(a) * tOuter)];
        [(isCardinal ? [gearRimLight colorWithAlphaComponent:0.85] : [secondary colorWithAlphaComponent:0.45]) setStroke];
        tick.lineWidth = isCardinal ? 1.3 : 0.85;
        tick.lineCapStyle = kCGLineCapRound;
        [tick stroke];
    }
}

@end

@interface Sonic06CharacterEmblemView : UIView
@property (nonatomic, assign) int theme;
@property (nonatomic, assign) BOOL highlighted;
@end

@implementation Sonic06CharacterEmblemView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.backgroundColor = [UIColor clearColor];
        self.opaque = NO;
        self.contentMode = UIViewContentModeRedraw;
    }
    return self;
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    CGFloat w = rect.size.width;
    CGFloat h = rect.size.height;
    CGPoint c = CGPointMake(w * 0.5, h * 0.5);
    CGFloat u = MIN(w, h) * 0.285; // Normalized emblem scale inside clock dial
    if (u < 4.0) return;

    auto P = [&](CGFloat x, CGFloat y) -> CGPoint {
        return CGPointMake(c.x + x * u, c.y + y * u);
    };

    CGContextSaveGState(ctx);
    CGContextSetLineCap(ctx, kCGLineCapRound);
    CGContextSetLineJoin(ctx, kCGLineJoinRound);

    if (self.theme == MARATHON_THEME_SHADOW) {
        // Shadow the Hedgehog: Minimalist glowing crimson/amber upturned quills + sharp ear (AppIcon right motif)
        UIColor *glowColor   = [UIColor colorWithRed:1.00 green:0.14 blue:0.20 alpha:1.0];
        UIColor *strokeColor = [UIColor colorWithRed:1.00 green:0.30 blue:0.24 alpha:1.0];
        UIColor *accentColor = [UIColor colorWithRed:1.00 green:0.78 blue:0.28 alpha:0.96];

        CGContextSetShadowWithColor(ctx, CGSizeZero, self.highlighted ? 6.5 : 4.0, glowColor.CGColor);

        UIBezierPath *quills = [UIBezierPath bezierPath];
        // Upper crest sweeping into sharp ear + upturned top quill
        [quills moveToPoint:P(-0.78, -0.58)];
        [quills addQuadCurveToPoint:P(0.18, -0.82) controlPoint:P(-0.22, -0.88)];
        // Sharp ear peak
        [quills addLineToPoint:P(0.42, -0.96)];
        [quills addLineToPoint:P(0.46, -0.56)];
        // Top upturned quill
        [quills addQuadCurveToPoint:P(0.96, -0.44) controlPoint:P(0.76, -0.64)];
        [quills addQuadCurveToPoint:P(0.48, -0.10) controlPoint:P(0.76, -0.14)];
        // Middle upturned quill
        [quills addQuadCurveToPoint:P(0.92, 0.14) controlPoint:P(0.78, -0.02)];
        [quills addQuadCurveToPoint:P(0.36, 0.34) controlPoint:P(0.70, 0.32)];
        // Lower upturned quill
        [quills addQuadCurveToPoint:P(0.68, 0.68) controlPoint:P(0.58, 0.52)];
        [quills addQuadCurveToPoint:P(-0.08, 0.62) controlPoint:P(0.30, 0.78)];
        // Inner cheek curve
        [quills addQuadCurveToPoint:P(-0.34, 0.12) controlPoint:P(-0.42, 0.40)];

        [strokeColor setStroke];
        quills.lineWidth = 2.0;
        [quills stroke];

        // Signature Shadow crimson/gold brow stripe accent
        UIBezierPath *stripe = [UIBezierPath bezierPath];
        [stripe moveToPoint:P(-0.56, -0.34)];
        [stripe addQuadCurveToPoint:P(0.34, -0.34) controlPoint:P(-0.04, -0.56)];
        [stripe addQuadCurveToPoint:P(0.12, 0.14) controlPoint:P(0.34, -0.06)];
        [accentColor setStroke];
        stripe.lineWidth = 1.45;
        [stripe stroke];
    } else if (self.theme == MARATHON_THEME_SILVER) {
        // Silver the Hedgehog: Minimalist 5-spike flared forehead quills + twin glowing cyan eyes (AppIcon bottom motif)
        UIColor *glowColor  = [UIColor colorWithRed:0.22 green:0.90 blue:1.00 alpha:1.0];
        UIColor *quillColor = [UIColor colorWithRed:0.94 green:0.99 blue:1.00 alpha:1.0];
        UIColor *eyeColor   = [UIColor colorWithRed:0.24 green:0.92 blue:1.00 alpha:1.0];

        CGContextSetShadowWithColor(ctx, CGSizeZero, self.highlighted ? 6.5 : 4.2, glowColor.CGColor);

        UIBezierPath *crown = [UIBezierPath bezierPath];
        // Left wide side quill -> left upper spike -> tall center spike -> right upper spike -> right wide side quill
        [crown moveToPoint:P(-0.42, 0.24)];
        [crown addQuadCurveToPoint:P(-0.96, -0.04) controlPoint:P(-0.76, 0.18)];
        [crown addQuadCurveToPoint:P(-0.42, -0.18) controlPoint:P(-0.72, -0.22)];
        [crown addQuadCurveToPoint:P(-0.60, -0.70) controlPoint:P(-0.58, -0.44)];
        [crown addQuadCurveToPoint:P(-0.18, -0.32) controlPoint:P(-0.34, -0.52)];
        [crown addLineToPoint:P(0.00, -0.94)];
        [crown addLineToPoint:P(0.18, -0.32)];
        [crown addQuadCurveToPoint:P(0.60, -0.70) controlPoint:P(0.34, -0.52)];
        [crown addQuadCurveToPoint:P(0.42, -0.18) controlPoint:P(0.58, -0.44)];
        [crown addQuadCurveToPoint:P(0.96, -0.04) controlPoint:P(0.72, -0.22)];
        [crown addQuadCurveToPoint:P(0.42, 0.24) controlPoint:P(0.76, 0.18)];
        // Sleek forehead brow arch connecting across center
        [crown addQuadCurveToPoint:P(0.00, 0.42) controlPoint:P(0.22, 0.26)];
        [crown addQuadCurveToPoint:P(-0.42, 0.24) controlPoint:P(-0.22, 0.26)];

        [quillColor setStroke];
        crown.lineWidth = 1.85;
        [crown stroke];

        // Twin glowing cyan psychokinetic eyes + nose dot (AppIcon bottom motif)
        UIBezierPath *eyes = [UIBezierPath bezierPath];
        [eyes moveToPoint:P(-0.44, 0.56)];
        [eyes addQuadCurveToPoint:P(-0.14, 0.62) controlPoint:P(-0.30, 0.42)];
        [eyes moveToPoint:P(0.44, 0.56)];
        [eyes addQuadCurveToPoint:P(0.14, 0.62) controlPoint:P(0.30, 0.42)];
        [eyeColor setStroke];
        eyes.lineWidth = 1.7;
        [eyes stroke];

        UIBezierPath *dot = [UIBezierPath bezierPathWithArcCenter:P(0.0, 0.74) radius:MAX(1.2, u * 0.10) startAngle:0 endAngle:M_PI * 2.0 clockwise:YES];
        [quillColor setFill];
        [dot fill];
    } else {
        // Sonic the Hedgehog: Minimalist glowing cobalt/cyan 3 swept-back left-pointing quills (AppIcon left motif)
        UIColor *glowColor   = [UIColor colorWithRed:0.12 green:0.56 blue:1.00 alpha:1.0];
        UIColor *strokeColor = [UIColor colorWithRed:0.32 green:0.78 blue:1.00 alpha:1.0];
        UIColor *coreColor   = [UIColor colorWithRed:0.90 green:0.97 blue:1.00 alpha:0.95];

        CGContextSetShadowWithColor(ctx, CGSizeZero, self.highlighted ? 6.5 : 4.2, glowColor.CGColor);

        UIBezierPath *quills = [UIBezierPath bezierPath];
        // Upper forehead crest sweeping back-left into top Sonic quill
        [quills moveToPoint:P(0.68, -0.58)];
        [quills addQuadCurveToPoint:P(-0.18, -0.84) controlPoint:P(0.28, -0.88)];
        [quills addQuadCurveToPoint:P(-0.92, -0.44) controlPoint:P(-0.62, -0.78)];
        [quills addQuadCurveToPoint:P(-0.32, -0.26) controlPoint:P(-0.62, -0.32)];
        // Middle swept-back Sonic quill
        [quills addQuadCurveToPoint:P(-0.98, 0.08) controlPoint:P(-0.74, -0.18)];
        [quills addQuadCurveToPoint:P(-0.24, 0.24) controlPoint:P(-0.62, 0.16)];
        // Lower swept-back Sonic quill
        [quills addQuadCurveToPoint:P(-0.64, 0.76) controlPoint:P(-0.56, 0.44)];
        [quills addQuadCurveToPoint:P(0.18, 0.50) controlPoint:P(-0.20, 0.76)];

        [strokeColor setStroke];
        quills.lineWidth = 2.05;
        [quills stroke];

        // Speed-line ear/brow glint inside emblem
        UIBezierPath *glint = [UIBezierPath bezierPath];
        [glint moveToPoint:P(0.46, -0.34)];
        [glint addQuadCurveToPoint:P(0.12, 0.16) controlPoint:P(0.54, -0.02)];
        [glint addQuadCurveToPoint:P(0.56, 0.24) controlPoint:P(0.32, 0.26)];
        [coreColor setStroke];
        glint.lineWidth = 1.45;
        [glint stroke];
    }

    CGContextRestoreGState(ctx);
}

@end

@interface Sonic06GearMenuButton : UIView
@property (nonatomic, strong) Sonic06GearRingView *gearRingView;
@property (nonatomic, strong) Sonic06CharacterEmblemView *emblemView;
@property (nonatomic, assign) int theme;
@property (nonatomic, assign) BOOL drawerOpen;
@property (nonatomic, assign) BOOL pressedState;
- (void)applyTheme:(int)theme;
- (void)setDrawerOpen:(BOOL)open animated:(BOOL)animated;
- (void)setPressedVisual:(BOOL)pressed;
@end

@implementation Sonic06GearMenuButton

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.backgroundColor = [UIColor clearColor];
        self.layer.allowsGroupOpacity = NO;

        const CGFloat rasterScale = MarathonOverlayRasterScale();
        _gearRingView = [[Sonic06GearRingView alloc] initWithFrame:CGRectZero];
        _gearRingView.layer.shouldRasterize = YES;
        _gearRingView.layer.rasterizationScale = rasterScale;
        [self addSubview:_gearRingView];

        _emblemView = [[Sonic06CharacterEmblemView alloc] initWithFrame:CGRectZero];
        _emblemView.layer.shouldRasterize = YES;
        _emblemView.layer.rasterizationScale = rasterScale;
        [self addSubview:_emblemView];
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGAffineTransform prevRot = self.gearRingView.transform;
    self.gearRingView.transform = CGAffineTransformIdentity;
    self.gearRingView.frame = self.bounds;
    self.gearRingView.transform = prevRot;
    self.emblemView.frame = self.bounds;
}

- (void)applyTheme:(int)theme {
    _theme = theme;
    self.gearRingView.theme = theme;
    self.emblemView.theme = theme;
    [self.gearRingView setNeedsDisplay];
    [self.emblemView setNeedsDisplay];
}

- (void)setDrawerOpen:(BOOL)open animated:(BOOL)animated {
    _drawerOpen = open;
    self.gearRingView.drawerOpen = open;
    self.emblemView.highlighted = open;
    [self.gearRingView setNeedsDisplay];
    [self.emblemView setNeedsDisplay];

    CGAffineTransform targetGear = open ? CGAffineTransformMakeRotation(M_PI / 3.0) : CGAffineTransformIdentity;
    CGAffineTransform targetEmblem = open ? CGAffineTransformMakeScale(1.07, 1.07) : CGAffineTransformIdentity;
    if (animated) {
        [UIView animateWithDuration:0.32
                              delay:0.0
             usingSpringWithDamping:0.72
              initialSpringVelocity:0.65
                            options:(UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionAllowUserInteraction)
                         animations:^{
            self.gearRingView.transform = targetGear;
            self.emblemView.transform = targetEmblem;
        } completion:nil];
    } else {
        self.gearRingView.transform = targetGear;
        self.emblemView.transform = targetEmblem;
    }
}

- (void)setPressedVisual:(BOOL)pressed {
    if (_pressedState == pressed) return;
    _pressedState = pressed;
    self.gearRingView.pressedState = pressed;
    [self.gearRingView setNeedsDisplay];
    if (pressed) {
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        self.transform = CGAffineTransformMakeScale(0.90, 0.90);
        [CATransaction commit];
    } else {
        [UIView animateWithDuration:0.10 delay:0 options:UIViewAnimationOptionBeginFromCurrentState animations:^{
            self.transform = CGAffineTransformIdentity;
        } completion:nil];
    }
}

@end

// ============================================================================
// Sonic '06 Quick-HUD Drawer Pill & Bar (Opacità / Aptica / Sfuma)
// ============================================================================
@interface Sonic06QuickBarPill : UIView
@property (nonatomic, assign) NSInteger pillId;
@property (nonatomic, strong) UILabel *titleLabel;
@property (nonatomic, strong) UIView *statusDotView;
@property (nonatomic, assign) BOOL showsStatusDot;
@property (nonatomic, assign) BOOL recordingAccent;
@property (nonatomic, assign) BOOL activeHighlight;
@property (nonatomic, assign) BOOL pressedState;
@property (nonatomic, strong) UIColor *primaryColor;
@property (nonatomic, strong) UIColor *secondaryColor;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary;
- (void)updateAppearance;
@end

@implementation Sonic06QuickBarPill

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.layer.borderWidth = 1.1;
        self.layer.masksToBounds = YES;

        _titleLabel = [[UILabel alloc] initWithFrame:CGRectZero];
        _titleLabel.textAlignment = NSTextAlignmentCenter;
        _titleLabel.font = [UIFont systemFontOfSize:12.0 weight:UIFontWeightSemibold];
        _titleLabel.adjustsFontSizeToFitWidth = YES;
        _titleLabel.minimumScaleFactor = 0.72;
        _titleLabel.userInteractionEnabled = NO;
        [self addSubview:_titleLabel];

        _statusDotView = [[UIView alloc] initWithFrame:CGRectZero];
        _statusDotView.userInteractionEnabled = NO;
        _statusDotView.hidden = YES;
        _statusDotView.layer.cornerRadius = 3.0;
        [self addSubview:_statusDotView];
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    self.layer.cornerRadius = self.bounds.size.height * 0.48;
    self.titleLabel.frame = CGRectInset(self.bounds, 6.0, 0.0);
    CGFloat dotD = 6.0;
    self.statusDotView.frame = CGRectMake(self.bounds.size.width - dotD - 7.0, 5.5, dotD, dotD);
    self.statusDotView.layer.cornerRadius = dotD * 0.5;
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary {
    self.primaryColor = primary;
    self.secondaryColor = secondary;
    [self updateAppearance];
}

- (void)updateAppearance {
    UIColor *pri = self.primaryColor ?: [UIColor colorWithRed:0.16 green:0.56 blue:1.0 alpha:1.0];
    self.statusDotView.hidden = !self.showsStatusDot;
    if (self.recordingAccent) {
        UIColor *recRed = [UIColor colorWithRed:0.98 green:0.22 blue:0.24 alpha:1.0];
        self.backgroundColor = [recRed colorWithAlphaComponent:self.pressedState ? 0.52 : 0.30];
        self.layer.borderColor = [recRed colorWithAlphaComponent:0.95].CGColor;
        self.titleLabel.textColor = [UIColor whiteColor];
        self.statusDotView.backgroundColor = recRed;
    } else if (self.pressedState) {
        self.backgroundColor = [pri colorWithAlphaComponent:0.46];
        self.layer.borderColor = [pri colorWithAlphaComponent:0.95].CGColor;
        self.titleLabel.textColor = [UIColor whiteColor];
        self.statusDotView.backgroundColor = [UIColor colorWithRed:1.0 green:0.78 blue:0.24 alpha:1.0];
    } else if (self.activeHighlight) {
        self.backgroundColor = [pri colorWithAlphaComponent:0.24];
        self.layer.borderColor = [pri colorWithAlphaComponent:0.78].CGColor;
        self.titleLabel.textColor = [UIColor colorWithWhite:0.98 alpha:1.0];
        self.statusDotView.backgroundColor = [UIColor colorWithRed:1.0 green:0.78 blue:0.24 alpha:1.0];
    } else {
        self.backgroundColor = [UIColor colorWithRed:0.12 green:0.14 blue:0.19 alpha:0.64];
        self.layer.borderColor = [UIColor colorWithWhite:1.0 alpha:0.14].CGColor;
        self.titleLabel.textColor = [UIColor colorWithWhite:0.86 alpha:0.94];
        self.statusDotView.backgroundColor = [UIColor colorWithRed:1.0 green:0.78 blue:0.24 alpha:0.95];
    }
}

- (void)setShowsStatusDot:(BOOL)showsStatusDot {
    _showsStatusDot = showsStatusDot;
    [self updateAppearance];
}

- (void)setRecordingAccent:(BOOL)recordingAccent {
    _recordingAccent = recordingAccent;
    [self updateAppearance];
}

- (void)setActiveHighlight:(BOOL)activeHighlight {
    _activeHighlight = activeHighlight;
    [self updateAppearance];
}

- (void)setPressedState:(BOOL)pressedState {
    if (_pressedState == pressedState) return;
    _pressedState = pressedState;
    [self updateAppearance];
}

@end

// ============================================================================
// AirPlay / HDMI TV Mode Vector Icon Button (EdgyiOS-style, character-themed)
// ============================================================================
@interface Sonic06TVModeButton : UIView
@property (nonatomic, assign) BOOL available;    // YES when AirPlay or HDMI external display is connected
@property (nonatomic, assign) BOOL active;       // YES when TV Mode is active (video on TV, controller on iPhone)
@property (nonatomic, assign) BOOL pressedState;
@property (nonatomic, strong) UIColor *primaryColor;
@property (nonatomic, strong) UIColor *secondaryColor;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary;
@end

@implementation Sonic06TVModeButton

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor clearColor];
        self.opaque = NO;
        self.userInteractionEnabled = NO;
        self.layer.masksToBounds = YES;
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    self.layer.cornerRadius = self.bounds.size.height * 0.48;
    [self setNeedsDisplay];
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary {
    self.primaryColor = primary;
    self.secondaryColor = secondary;
    [self setNeedsDisplay];
}

- (void)setAvailable:(BOOL)available {
    if (_available != available) {
        _available = available;
        [self setNeedsDisplay];
    }
}

- (void)setActive:(BOOL)active {
    if (_active != active) {
        _active = active;
        [self setNeedsDisplay];
    }
}

- (void)setPressedState:(BOOL)pressedState {
    if (_pressedState != pressedState) {
        _pressedState = pressedState;
        [self setNeedsDisplay];
    }
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    CGFloat corner = rect.size.height * 0.48;
    CGRect box = CGRectInset(rect, 0.75, 0.75);
    UIBezierPath *bg = [UIBezierPath bezierPathWithRoundedRect:box cornerRadius:MAX(6.0, corner - 0.75)];
    UIColor *cyanAccent = [UIColor colorWithRed:0.220 green:0.741 blue:0.973 alpha:1.0]; // #38BDF8
    UIColor *pri = self.primaryColor ?: cyanAccent;

    if (self.pressedState) {
        [[pri colorWithAlphaComponent:0.46] setFill];
        [bg fill];
        [[pri colorWithAlphaComponent:0.98] setStroke];
        bg.lineWidth = 1.4;
        [bg stroke];
    } else if (self.active) {
        [[cyanAccent colorWithAlphaComponent:0.32] setFill];
        [bg fill];
        [[cyanAccent colorWithAlphaComponent:0.98] setStroke];
        bg.lineWidth = 1.4;
        [bg stroke];
    } else if (self.available) {
        [[cyanAccent colorWithAlphaComponent:0.15] setFill];
        [bg fill];
        [[cyanAccent colorWithAlphaComponent:0.78] setStroke];
        bg.lineWidth = 1.15;
        [bg stroke];
    } else {
        [[UIColor colorWithRed:0.12 green:0.14 blue:0.19 alpha:0.64] setFill];
        [bg fill];
        [[UIColor colorWithWhite:1.0 alpha:0.14] setStroke];
        bg.lineWidth = 1.0;
        [bg stroke];
    }

    // Crisp vector TV/Monitor icon (16:10 display bezel + screen glint + stand)
    CGFloat w = rect.size.width;
    CGFloat h = rect.size.height;
    CGFloat tvW = MIN(w * 0.50, h * 0.78);
    CGFloat tvH = tvW * 0.64;
    CGFloat tvX = (w - tvW) * 0.5;
    CGFloat tvY = (h - tvH) * 0.5 - h * 0.08;

    UIColor *strokeCol = self.active
        ? [UIColor colorWithRed:0.88 green:0.98 blue:1.0 alpha:1.0]
        : (self.available
            ? [UIColor colorWithWhite:0.97 alpha:0.96]
            : [UIColor colorWithWhite:0.68 alpha:0.42]);

    CGRect screenRect = CGRectMake(tvX, tvY, tvW, tvH);
    UIBezierPath *tvFrame = [UIBezierPath bezierPathWithRoundedRect:screenRect cornerRadius:2.4];

    if (self.active) {
        [[cyanAccent colorWithAlphaComponent:0.42] setFill];
        [tvFrame fill];
    } else if (self.available) {
        [[cyanAccent colorWithAlphaComponent:0.14] setFill];
        [tvFrame fill];
    }

    [strokeCol setStroke];
    tvFrame.lineWidth = self.active ? 1.7 : 1.45;
    [tvFrame stroke];

    // Subtle reflection glint inside screen when external display is connected or active
    if (self.available || self.active) {
        UIBezierPath *glint = [UIBezierPath bezierPath];
        [glint moveToPoint:CGPointMake(tvX + tvW * 0.22, tvY + tvH * 0.26)];
        [glint addLineToPoint:CGPointMake(tvX + tvW * 0.46, tvY + tvH * 0.26)];
        [[UIColor colorWithWhite:1.0 alpha:self.active ? 0.88 : 0.48] setStroke];
        glint.lineWidth = 1.1;
        glint.lineCapStyle = kCGLineCapRound;
        [glint stroke];
    }

    // Monitor stand neck & base
    CGFloat standTopY = tvY + tvH + 1.0;
    CGFloat standBotY = standTopY + MAX(2.4, h * 0.10);
    UIBezierPath *stand = [UIBezierPath bezierPath];
    [stand moveToPoint:CGPointMake(w * 0.5, standTopY)];
    [stand addLineToPoint:CGPointMake(w * 0.5, standBotY)];
    [stand moveToPoint:CGPointMake(w * 0.5 - tvW * 0.28, standBotY)];
    [stand addLineToPoint:CGPointMake(w * 0.5 + tvW * 0.28, standBotY)];
    [strokeCol setStroke];
    stand.lineWidth = 1.45;
    stand.lineCapStyle = kCGLineCapRound;
    [stand stroke];

    // Status indicator dot in top-right (cyan when AirPlay/HDMI ready, emerald green when TV Mode ON)
    if (self.available || self.active) {
        CGFloat dotR = 2.5;
        CGRect dotRect = CGRectMake(box.origin.x + box.size.width - dotR * 2.0 - 5.0,
                                    box.origin.y + 4.0,
                                    dotR * 2.0, dotR * 2.0);
        UIBezierPath *dot = [UIBezierPath bezierPathWithOvalInRect:dotRect];
        [(self.active ? [UIColor colorWithRed:0.18 green:0.92 blue:0.55 alpha:1.0] : cyanAccent) setFill];
        [dot fill];
    }
}

@end

// ============================================================================
// Local 2-Player Multiplayer Icon Button inside Quick-HUD Drawer
// Crisp vector two-people silhouettes + green live indicator when P2 is connected
// ============================================================================
@interface Sonic06TwoPlayersButton : UIView
@property (nonatomic, assign) BOOL active;
@property (nonatomic, assign) BOOL connected;
@property (nonatomic, assign) BOOL pressedState;
@property (nonatomic, strong) UIColor *themePrimary;
@property (nonatomic, strong) UIColor *themeSecondary;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary;
@end

@implementation Sonic06TwoPlayersButton

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor clearColor];
        self.opaque = NO;
        self.userInteractionEnabled = NO;
        self.contentMode = UIViewContentModeRedraw;
    }
    return self;
}

- (void)setActive:(BOOL)active {
    if (_active == active) return;
    _active = active;
    [self setNeedsDisplay];
}

- (void)setConnected:(BOOL)connected {
    if (_connected == connected) return;
    _connected = connected;
    [self setNeedsDisplay];
}

- (void)setPressedState:(BOOL)pressedState {
    if (_pressedState == pressedState) return;
    _pressedState = pressedState;
    [self setNeedsDisplay];
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary {
    self.themePrimary = primary;
    self.themeSecondary = secondary;
    [self setNeedsDisplay];
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    CGFloat w = rect.size.width;
    CGFloat h = rect.size.height;
    CGRect pill = CGRectInset(rect, 1.0, 1.0);
    CGFloat r = pill.size.height * 0.5;

    UIColor *primary = self.themePrimary ?: [UIColor colorWithRed:0.08 green:0.50 blue:1.0 alpha:1.0];
    UIColor *fillColor = nil;
    UIColor *borderColor = nil;
    UIColor *iconColor = nil;

    if (self.pressedState) {
        fillColor   = [primary colorWithAlphaComponent:0.54];
        borderColor = [UIColor colorWithWhite:1.0 alpha:0.96];
        iconColor   = [UIColor whiteColor];
    } else if (self.connected) {
        fillColor   = [UIColor colorWithRed:0.06 green:0.32 blue:0.18 alpha:0.92];
        borderColor = [UIColor colorWithRed:0.20 green:0.92 blue:0.50 alpha:0.95];
        iconColor   = [UIColor colorWithRed:0.88 green:1.0 blue:0.92 alpha:1.0];
    } else if (self.active) {
        fillColor   = [primary colorWithAlphaComponent:0.34];
        borderColor = [primary colorWithAlphaComponent:0.94];
        iconColor   = [UIColor whiteColor];
    } else {
        fillColor   = [UIColor colorWithWhite:0.14 alpha:0.62];
        borderColor = [UIColor colorWithWhite:1.0 alpha:0.22];
        iconColor   = [UIColor colorWithWhite:0.82 alpha:0.90];
    }

    UIBezierPath *bg = [UIBezierPath bezierPathWithRoundedRect:pill cornerRadius:r];
    [fillColor setFill];
    [bg fill];
    [borderColor setStroke];
    bg.lineWidth = (self.active || self.connected) ? 1.55 : 1.15;
    [bg stroke];

    // Vector Two-People Silhouettes (matches EdgyiOS quick-bar icon cleanly)
    CGFloat cx = w * 0.5;
    CGFloat cy = h * 0.5 + 0.5;

    // Back/right secondary person (slightly smaller & softer)
    [[iconColor colorWithAlphaComponent:0.78] setFill];
    CGFloat r2Head = 3.2;
    CGContextFillEllipseInRect(ctx, CGRectMake(cx + 2.2 - r2Head, cy - 6.6, r2Head * 2.0, r2Head * 2.0));
    UIBezierPath *p2Body = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(cx - 1.2, cy + 0.4, 10.0, 6.2)
                                                 byRoundingCorners:(UIRectCornerTopLeft | UIRectCornerTopRight)
                                                       cornerRadii:CGSizeMake(4.8, 4.8)];
    [p2Body fill];

    // Front/left primary person
    [iconColor setFill];
    CGFloat r1Head = 3.7;
    CGContextFillEllipseInRect(ctx, CGRectMake(cx - 4.4 - r1Head, cy - 7.3, r1Head * 2.0, r1Head * 2.0));
    UIBezierPath *p1Body = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(cx - 10.6, cy + 0.3, 12.4, 7.0)
                                                 byRoundingCorners:(UIRectCornerTopLeft | UIRectCornerTopRight)
                                                       cornerRadii:CGSizeMake(5.8, 5.8)];
    [p1Body fill];

    // Live connection status dot (top-right inside button)
    if (self.connected || self.active) {
        UIColor *dotColor = self.connected
            ? [UIColor colorWithRed:0.18 green:0.95 blue:0.52 alpha:1.0]
            : [UIColor colorWithRed:0.98 green:0.74 blue:0.14 alpha:1.0];
        [dotColor setFill];
        CGContextFillEllipseInRect(ctx, CGRectMake(w - 10.0, 4.5, 5.0, 5.0));
    }
}

@end

// Crisp pixel-sharp QR Code generator via Apple CoreImage (zero third-party libs!)
static UIImage *GenerateQRCodeImage(NSString *text, CGFloat sizePx) {
    if (text.length == 0) return nil;
    NSData *data = [text dataUsingEncoding:NSUTF8StringEncoding];
    CIFilter *filter = [CIFilter filterWithName:@"CIQRCodeGenerator"];
    if (!filter) return nil;
    [filter setValue:data forKey:@"inputMessage"];
    [filter setValue:@"M" forKey:@"inputCorrectionLevel"];
    CIImage *ciImage = filter.outputImage;
    if (!ciImage) return nil;

    static CIContext *s_qrSoftwareCtx = nil;
    static dispatch_once_t qrCtxOnce;
    dispatch_once(&qrCtxOnce, ^{
        s_qrSoftwareCtx = [CIContext contextWithOptions:@{
            kCIContextUseSoftwareRenderer: @YES,
            kCIContextPriorityRequestLow: @YES
        }];
    });
    CGImageRef cgImg = [s_qrSoftwareCtx createCGImage:ciImage fromRect:ciImage.extent];
    if (!cgImg) return nil;

    CGSize sz = CGSizeMake(sizePx, sizePx);
    UIGraphicsImageRendererFormat *fmt = [UIGraphicsImageRendererFormat defaultFormat];
    fmt.scale = 1.0;
    fmt.opaque = YES;
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:sz format:fmt];
    UIImage *out = [renderer imageWithActions:^(UIGraphicsImageRendererContext * _Nonnull rctx) {
        CGContextRef ctx = rctx.CGContext;
        [[UIColor whiteColor] setFill];
        CGContextFillRect(ctx, CGRectMake(0, 0, sz.width, sz.height));
        CGContextSetInterpolationQuality(ctx, kCGInterpolationNone);
        CGFloat inset = 6.0;
        CGContextDrawImage(ctx, CGRectInset(CGRectMake(0, 0, sz.width, sz.height), inset, inset), cgImg);
    }];
    CGImageRelease(cgImg);
    return out;
}

// ============================================================================
// Dedicated Controller Backdrop (TV Mode OLED Spotlight + Duo Seated Sculpted Clamshell Deck)
// Cached via UIGraphicsImageRenderer — ZERO per-frame rendering overhead!
// ============================================================================
@interface Sonic06TVGamepadBackdropView : UIView
@property (nonatomic, assign) int themeMode;
@property (nonatomic, assign) BOOL showsTopHingeDivider;
@property (nonatomic, assign) CGRect wellLeftShoulder;
@property (nonatomic, assign) CGRect wellCenterMenu;
@property (nonatomic, assign) CGRect wellRightShoulder;
@property (nonatomic, assign) CGRect wellLeftStick;
@property (nonatomic, assign) CGRect wellDPad;
@property (nonatomic, assign) CGRect wellBtnA;
@property (nonatomic, assign) CGRect wellBtnB;
@property (nonatomic, assign) CGRect wellBtnX;
@property (nonatomic, assign) CGRect wellBtnY;
@property (nonatomic, strong) UIImage *cachedSeatedDeckImage;
@property (nonatomic, assign) CGSize cachedSeatedSize;
@property (nonatomic, assign) int cachedSeatedTheme;
@property (nonatomic, assign) BOOL seatedWellsDirty;
- (void)applyTheme:(int)theme;
- (void)updateSeatedWellRectsLeftShoulder:(CGRect)leftSh
                               centerMenu:(CGRect)centerMenu
                            rightShoulder:(CGRect)rightSh
                                    stick:(CGRect)stick
                                     dpad:(CGRect)dpad
                                     btnA:(CGRect)btnA
                                     btnB:(CGRect)btnB
                                     btnX:(CGRect)btnX
                                     btnY:(CGRect)btnY;
@end

static void KronosDrawRecessedScrew(CGContextRef ctx, CGPoint center, CGFloat radius) {
    CGRect outer = CGRectMake(center.x - radius, center.y - radius, radius * 2.0, radius * 2.0);
    CGContextSaveGState(ctx);
    [[UIColor colorWithRed:0.035 green:0.055 blue:0.095 alpha:0.95] setFill];
    CGContextFillEllipseInRect(ctx, outer);
    [[UIColor colorWithRed:0.42 green:0.56 blue:0.78 alpha:0.20] setStroke];
    CGContextSetLineWidth(ctx, 0.75);
    CGContextStrokeEllipseInRect(ctx, CGRectInset(outer, 0.4, 0.4));
    // Subtle machined cross slot
    const CGFloat arm = radius * 0.52;
    [[UIColor colorWithRed:0.14 green:0.20 blue:0.30 alpha:0.85] setStroke];
    CGContextSetLineWidth(ctx, 0.85);
    CGContextMoveToPoint(ctx, center.x - arm, center.y);
    CGContextAddLineToPoint(ctx, center.x + arm, center.y);
    CGContextMoveToPoint(ctx, center.x, center.y - arm);
    CGContextAddLineToPoint(ctx, center.x, center.y + arm);
    CGContextStrokePath(ctx);
    CGContextRestoreGState(ctx);
}

static UIColor *KronosChassisAccentForTheme(int theme, CGFloat alpha) {
    switch (theme) {
        case MARATHON_THEME_SHADOW:
            return [UIColor colorWithRed:0.92 green:0.24 blue:0.30 alpha:alpha];
        case MARATHON_THEME_SILVER:
            return [UIColor colorWithRed:0.34 green:0.88 blue:1.00 alpha:alpha];
        case MARATHON_THEME_SONIC:
        default:
            return [UIColor colorWithRed:0.47 green:0.69 blue:1.00 alpha:alpha];
    }
}

@implementation Sonic06TVGamepadBackdropView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor colorWithRed:0.025 green:0.030 blue:0.048 alpha:1.0];
        self.opaque = YES;
        self.userInteractionEnabled = NO;
        _themeMode = MARATHON_THEME_SONIC;
        _showsTopHingeDivider = NO;
        _cachedSeatedTheme = -1;
        _seatedWellsDirty = YES;
    }
    return self;
}

- (void)setShowsTopHingeDivider:(BOOL)showsTopHingeDivider {
    if (_showsTopHingeDivider != showsTopHingeDivider) {
        _showsTopHingeDivider = showsTopHingeDivider;
        _seatedWellsDirty = YES;
        if (!showsTopHingeDivider) {
            self.cachedSeatedDeckImage = nil;
        }
        [self setNeedsDisplay];
    }
}

- (void)applyTheme:(int)theme {
    if (_themeMode != theme) {
        _themeMode = theme;
        _seatedWellsDirty = YES;
        [self setNeedsDisplay];
    }
}

- (void)updateSeatedWellRectsLeftShoulder:(CGRect)leftSh
                               centerMenu:(CGRect)centerMenu
                            rightShoulder:(CGRect)rightSh
                                    stick:(CGRect)stick
                                     dpad:(CGRect)dpad
                                     btnA:(CGRect)btnA
                                     btnB:(CGRect)btnB
                                     btnX:(CGRect)btnX
                                     btnY:(CGRect)btnY {
    if (CGRectEqualToRect(self.wellLeftShoulder, leftSh) &&
        CGRectEqualToRect(self.wellCenterMenu, centerMenu) &&
        CGRectEqualToRect(self.wellRightShoulder, rightSh) &&
        CGRectEqualToRect(self.wellLeftStick, stick) &&
        CGRectEqualToRect(self.wellDPad, dpad) &&
        CGRectEqualToRect(self.wellBtnA, btnA) &&
        CGRectEqualToRect(self.wellBtnB, btnB) &&
        CGRectEqualToRect(self.wellBtnX, btnX) &&
        CGRectEqualToRect(self.wellBtnY, btnY)) {
        return;
    }
    self.wellLeftShoulder = leftSh;
    self.wellCenterMenu = centerMenu;
    self.wellRightShoulder = rightSh;
    self.wellLeftStick = stick;
    self.wellDPad = dpad;
    self.wellBtnA = btnA;
    self.wellBtnB = btnB;
    self.wellBtnX = btnX;
    self.wellBtnY = btnY;
    self.seatedWellsDirty = YES;
    if (self.showsTopHingeDivider) {
        [self setNeedsDisplay];
    }
}

- (void)layoutSubviews {
    [super layoutSubviews];
    if (std::fabs(self.bounds.size.width - self.cachedSeatedSize.width) > 0.5 ||
        std::fabs(self.bounds.size.height - self.cachedSeatedSize.height) > 0.5) {
        self.seatedWellsDirty = YES;
        [self setNeedsDisplay];
    }
}

- (void)rebuildSeatedDeckImageIfNeeded {
    const CGSize sz = self.bounds.size;
    if (sz.width < 32.0 || sz.height < 32.0) return;
    if (!self.seatedWellsDirty &&
        self.cachedSeatedDeckImage != nil &&
        self.cachedSeatedTheme == self.themeMode &&
        std::fabs(self.cachedSeatedSize.width - sz.width) < 0.5 &&
        std::fabs(self.cachedSeatedSize.height - sz.height) < 0.5) {
        return;
    }

    UIGraphicsImageRendererFormat *fmt = [UIGraphicsImageRendererFormat defaultFormat];
    fmt.scale = MarathonOverlayRasterScale();
    fmt.opaque = YES;
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:sz format:fmt];
    const int theme = self.themeMode;
    const CGRect leftSh = self.wellLeftShoulder;
    const CGRect centerMenu = self.wellCenterMenu;
    const CGRect rightSh = self.wellRightShoulder;
    const CGRect stickR = self.wellLeftStick;
    const CGRect dpadR = self.wellDPad;
    const CGRect aR = self.wellBtnA;
    const CGRect bR = self.wellBtnB;
    const CGRect xR = self.wellBtnX;
    const CGRect yR = self.wellBtnY;

    self.cachedSeatedDeckImage = [renderer imageWithActions:^(UIGraphicsImageRendererContext * _Nonnull rctx) {
        CGContextRef ctx = rctx.CGContext;
        const CGFloat W = sz.width;
        const CGFloat H = sz.height;
        CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();

        // 1. Matte anodized midnight-navy surface (#162133 -> #101928 -> #0D1523) matching upper clamshell lid
        NSArray *bgColors = @[
            (__bridge id)[UIColor colorWithRed:0.086 green:0.129 blue:0.200 alpha:1.0].CGColor,
            (__bridge id)[UIColor colorWithRed:0.067 green:0.102 blue:0.165 alpha:1.0].CGColor,
            (__bridge id)[UIColor colorWithRed:0.055 green:0.086 blue:0.141 alpha:1.0].CGColor
        ];
        CGFloat bgLocs[] = { 0.0, 0.45, 1.0 };
        CGGradientRef bgGrad = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)bgColors, bgLocs);
        CGContextDrawLinearGradient(ctx, bgGrad, CGPointMake(0, 0), CGPointMake(0, H), 0);
        CGGradientRelease(bgGrad);

        // Subtle center anodized metallic sheen
        UIColor *accentGlow = KronosChassisAccentForTheme(theme, 0.06);
        NSArray *sheenCols = @[
            (__bridge id)accentGlow.CGColor,
            (__bridge id)[UIColor colorWithRed:0.08 green:0.12 blue:0.20 alpha:0.0].CGColor
        ];
        CGFloat sheenLocs[] = { 0.0, 1.0 };
        CGGradientRef sheenGrad = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)sheenCols, sheenLocs);
        CGContextDrawRadialGradient(ctx, sheenGrad, CGPointMake(W * 0.5, H * 0.42), 12.0, CGPointMake(W * 0.5, H * 0.42), MAX(W, H) * 0.60, 0);
        CGGradientRelease(sheenGrad);

        // 2. Top hinge seam drop shadow & molded top bevel edge
        NSArray *topShadowCols = @[
            (__bridge id)[UIColor colorWithRed:0.015 green:0.024 blue:0.045 alpha:0.82].CGColor,
            (__bridge id)[UIColor colorWithRed:0.015 green:0.024 blue:0.045 alpha:0.0].CGColor
        ];
        CGFloat tsLocs[] = { 0.0, 1.0 };
        CGGradientRef tsGrad = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)topShadowCols, tsLocs);
        CGContextDrawLinearGradient(ctx, tsGrad, CGPointMake(0, 0), CGPointMake(0, 10.0), 0);
        CGGradientRelease(tsGrad);

        UIColor *lipHighlight = KronosChassisAccentForTheme(theme, 0.24);
        [lipHighlight setFill];
        CGContextFillRect(ctx, CGRectMake(0.0, 0.0, W, 1.0));

        // 3. Molded outer panel contour lines & chamfered side rails matching reference clamshell lower half
        const CGFloat railInset = 8.0;
        const CGFloat sideStepY = MIN(H * 0.22, 92.0);
        UIBezierPath *deckContour = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(railInset, 4.0, W - railInset * 2.0, H - 12.0) cornerRadius:14.0];
        [[UIColor colorWithRed:0.03 green:0.05 blue:0.09 alpha:0.62] setStroke];
        deckContour.lineWidth = 1.5;
        [deckContour stroke];

        UIBezierPath *deckHi = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(railInset + 1.0, 5.0, W - (railInset + 1.0) * 2.0, H - 14.0) cornerRadius:13.0];
        [[UIColor colorWithRed:0.56 green:0.74 blue:0.98 alpha:0.10] setStroke];
        deckHi.lineWidth = 0.75;
        [deckHi stroke];

        // Subtle side grip seam step lines (below shoulder row, matching reference chassis side chamfer)
        if (sideStepY > 36.0 && H > 180.0) {
            UIBezierPath *leftRail = [UIBezierPath bezierPath];
            [leftRail moveToPoint:CGPointMake(railInset, sideStepY)];
            [leftRail addLineToPoint:CGPointMake(railInset + 5.0, sideStepY + 10.0)];
            [leftRail addLineToPoint:CGPointMake(railInset + 5.0, H - 28.0)];
            [leftRail addLineToPoint:CGPointMake(railInset, H - 18.0)];
            [[UIColor colorWithRed:0.03 green:0.05 blue:0.09 alpha:0.50] setStroke];
            leftRail.lineWidth = 1.2;
            [leftRail stroke];

            UIBezierPath *rightRail = [UIBezierPath bezierPath];
            [rightRail moveToPoint:CGPointMake(W - railInset, sideStepY)];
            [rightRail addLineToPoint:CGPointMake(W - railInset - 5.0, sideStepY + 10.0)];
            [rightRail addLineToPoint:CGPointMake(W - railInset - 5.0, H - 28.0)];
            [rightRail addLineToPoint:CGPointMake(W - railInset, H - 18.0)];
            [rightRail stroke];
        }

        // 4. Sculpted dark recessed pill wells behind top shoulder & menu row ([LB LT], [BACK Gear START], [RT RB])
        auto drawPillWell = ^(CGRect rawRect, CGFloat padX, CGFloat padY) {
            if (CGRectIsEmpty(rawRect) || rawRect.size.width < 20.0 || rawRect.size.height < 16.0) return;
            CGRect r = CGRectInset(rawRect, -padX, -padY);
            CGFloat cr = MIN(r.size.height * 0.5, 24.0);
            UIBezierPath *wellPath = [UIBezierPath bezierPathWithRoundedRect:r cornerRadius:cr];

            CGContextSaveGState(ctx);
            [wellPath addClip];
            NSArray *wellCols = @[
                (__bridge id)[UIColor colorWithRed:0.038 green:0.062 blue:0.108 alpha:1.0].CGColor,
                (__bridge id)[UIColor colorWithRed:0.058 green:0.090 blue:0.148 alpha:1.0].CGColor
            ];
            CGFloat wLocs[] = { 0.0, 1.0 };
            CGGradientRef wGrad = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)wellCols, wLocs);
            CGContextDrawLinearGradient(ctx, wGrad, CGPointMake(0, CGRectGetMinY(r)), CGPointMake(0, CGRectGetMaxY(r)), 0);
            CGGradientRelease(wGrad);
            CGContextRestoreGState(ctx);

            // Deep inner rim + crisp subtle anodized highlight border
            [[UIColor colorWithRed:0.02 green:0.035 blue:0.065 alpha:0.85] setStroke];
            wellPath.lineWidth = 1.6;
            [wellPath stroke];

            UIBezierPath *outerHi = [UIBezierPath bezierPathWithRoundedRect:CGRectInset(r, -1.0, -1.0) cornerRadius:cr + 1.0];
            [KronosChassisAccentForTheme(theme, 0.16) setStroke];
            outerHi.lineWidth = 0.85;
            [outerHi stroke];
        };

        drawPillWell(leftSh, 7.0, 5.5);
        drawPillWell(centerMenu, 8.0, 5.5);
        drawPillWell(rightSh, 7.0, 5.5);

        // 5. Subtle sculpted recessed circular wells under Left Analog Stick and ABXY buttons
        auto drawRoundWell = ^(CGRect rawRect, CGFloat pad) {
            if (CGRectIsEmpty(rawRect) || rawRect.size.width < 20.0 || rawRect.size.height < 20.0) return;
            CGRect r = CGRectInset(rawRect, -pad, -pad);
            UIBezierPath *p = [UIBezierPath bezierPathWithOvalInRect:r];
            [[UIColor colorWithRed:0.042 green:0.068 blue:0.118 alpha:0.92] setFill];
            [p fill];
            [[UIColor colorWithRed:0.02 green:0.035 blue:0.065 alpha:0.80] setStroke];
            p.lineWidth = 1.4;
            [p stroke];
            UIBezierPath *hi = [UIBezierPath bezierPathWithOvalInRect:CGRectInset(r, -1.0, -1.0)];
            [KronosChassisAccentForTheme(theme, 0.14) setStroke];
            hi.lineWidth = 0.8;
            [hi stroke];
        };

        drawRoundWell(stickR, 7.0);
        drawRoundWell(aR, 5.0);
        drawRoundWell(bR, 5.0);
        drawRoundWell(xR, 5.0);
        drawRoundWell(yR, 5.0);

        // Subtle sculpted cross-well behind D-Pad
        if (!CGRectIsEmpty(dpadR) && dpadR.size.width >= 36.0 && dpadR.size.height >= 36.0) {
            CGRect dr = CGRectInset(dpadR, -5.0, -5.0);
            CGFloat armW = dr.size.width * 0.36;
            CGFloat armH = dr.size.height * 0.36;
            UIBezierPath *cross = [UIBezierPath bezierPath];
            [cross appendPath:[UIBezierPath bezierPathWithRoundedRect:CGRectMake(CGRectGetMidX(dr) - armW * 0.5, CGRectGetMinY(dr), armW, dr.size.height) cornerRadius:8.0]];
            [cross appendPath:[UIBezierPath bezierPathWithRoundedRect:CGRectMake(CGRectGetMinX(dr), CGRectGetMidY(dr) - armH * 0.5, dr.size.width, armH) cornerRadius:8.0]];
            [[UIColor colorWithRed:0.040 green:0.065 blue:0.112 alpha:0.88] setFill];
            [cross fill];
            [KronosChassisAccentForTheme(theme, 0.14) setStroke];
            cross.lineWidth = 0.85;
            [cross stroke];
        }

        // 6. Subtle bottom recessed corner screws
        KronosDrawRecessedScrew(ctx, CGPointMake(19.0, H - 19.0), 3.3);
        KronosDrawRecessedScrew(ctx, CGPointMake(W - 19.0, H - 19.0), 3.3);

        CGColorSpaceRelease(cs);
    }];

    self.cachedSeatedSize = sz;
    self.cachedSeatedTheme = self.themeMode;
    self.seatedWellsDirty = NO;
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    // Duo Seated Mode: draw pre-rendered matte anodized clamshell deck image (zero per-frame path/gradient cost!)
    if (self.showsTopHingeDivider && rect.size.width > 0.0 && rect.size.height > 0.0) {
        [self rebuildSeatedDeckImageIfNeeded];
        if (self.cachedSeatedDeckImage) {
            [self.cachedSeatedDeckImage drawInRect:self.bounds];
            return;
        }
    }

    // TV Mode (iPhone 16 Pro AirPlay/HDMI): preserve exact existing OLED-friendly radial spotlight!
    CGFloat W = rect.size.width;
    CGFloat H = rect.size.height;
    CGPoint center = CGPointMake(W * 0.5, H * 0.5);

    UIColor *baseCol = nil;
    UIColor *glowCol = nil;
    switch (self.themeMode) {
        case MARATHON_THEME_SHADOW:
            baseCol = [UIColor colorWithRed:0.032 green:0.020 blue:0.026 alpha:1.0];
            glowCol = [UIColor colorWithRed:0.24 green:0.03 blue:0.06 alpha:0.38];
            break;
        case MARATHON_THEME_SILVER:
            baseCol = [UIColor colorWithRed:0.020 green:0.042 blue:0.058 alpha:1.0];
            glowCol = [UIColor colorWithRed:0.06 green:0.22 blue:0.30 alpha:0.36];
            break;
        case MARATHON_THEME_SONIC:
        default:
            baseCol = [UIColor colorWithRed:0.018 green:0.030 blue:0.060 alpha:1.0];
            glowCol = [UIColor colorWithRed:0.04 green:0.13 blue:0.32 alpha:0.38];
            break;
    }

    [baseCol setFill];
    CGContextFillRect(ctx, rect);

    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    NSArray *colors = @[
        (__bridge id)glowCol.CGColor,
        (__bridge id)[UIColor colorWithRed:0.03 green:0.04 blue:0.07 alpha:0.14].CGColor,
        (__bridge id)[UIColor colorWithRed:0.015 green:0.020 blue:0.035 alpha:0.0].CGColor
    ];
    CGFloat locs[] = { 0.0, 0.48, 1.0 };
    CGGradientRef grad = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)colors, locs);
    CGContextDrawRadialGradient(ctx, grad, center, 10.0, center, MAX(W, H) * 0.56, 0);
    CGGradientRelease(grad);
    CGColorSpaceRelease(cs);
}

@end

// ============================================================================
// Unified Kronos Clamshell Handheld Chassis Backdrop (Duo Seated Mode ONLY)
// Inserted strictly BELOW metalView inside rootVC.view (ZERO reparenting!).
// Rendered ONCE via cached UIGraphicsImageRenderer on Seated enter/resize/theme change.
// ============================================================================
@interface KronosSeatedChassisBackdropView : UIView
@property (nonatomic, assign) CGRect screenFrame;
@property (nonatomic, assign) CGRect hingeRect;
@property (nonatomic, assign) int themeMode;
@property (nonatomic, assign) CGSize lastRenderedSize;
@property (nonatomic, assign) CGRect lastRenderedScreenFrame;
@property (nonatomic, assign) CGRect lastRenderedHingeRect;
@property (nonatomic, assign) int lastRenderedTheme;
@property (nonatomic, strong) UIImage *cachedChassisImage;
- (void)configureWithScreenFrame:(CGRect)screenFrame hingeRect:(CGRect)hingeRect theme:(int)theme;
- (void)applyTheme:(int)theme;
@end

@implementation KronosSeatedChassisBackdropView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor colorWithRed:0.086 green:0.129 blue:0.200 alpha:1.0];
        self.opaque = YES;
        self.userInteractionEnabled = NO;
        _themeMode = MARATHON_THEME_SONIC;
        _lastRenderedTheme = -1;
    }
    return self;
}

- (void)configureWithScreenFrame:(CGRect)screenFrame hingeRect:(CGRect)hingeRect theme:(int)theme {
    self.screenFrame = screenFrame;
    self.hingeRect = hingeRect;
    self.themeMode = theme;
    [self rebuildChassisImageIfNeeded];
}

- (void)applyTheme:(int)theme {
    if (_themeMode != theme) {
        _themeMode = theme;
        [self rebuildChassisImageIfNeeded];
    }
}

- (void)layoutSubviews {
    [super layoutSubviews];
    [self rebuildChassisImageIfNeeded];
}

- (void)rebuildChassisImageIfNeeded {
    const CGSize sz = self.bounds.size;
    if (sz.width < 64.0 || sz.height < 64.0) return;
    if (self.cachedChassisImage != nil &&
        self.lastRenderedTheme == self.themeMode &&
        std::fabs(self.lastRenderedSize.width - sz.width) < 0.5 &&
        std::fabs(self.lastRenderedSize.height - sz.height) < 0.5 &&
        CGRectEqualToRect(self.lastRenderedScreenFrame, self.screenFrame) &&
        CGRectEqualToRect(self.lastRenderedHingeRect, self.hingeRect)) {
        return;
    }

    UIGraphicsImageRendererFormat *fmt = [UIGraphicsImageRendererFormat defaultFormat];
    fmt.scale = MarathonOverlayRasterScale();
    fmt.opaque = YES;
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:sz format:fmt];
    const CGRect scrF = self.screenFrame;
    const CGRect hngF = self.hingeRect;
    const int theme = self.themeMode;

    UIImage *img = [renderer imageWithActions:^(UIGraphicsImageRendererContext * _Nonnull rctx) {
        CGContextRef ctx = rctx.CGContext;
        const CGFloat W = sz.width;
        const CGFloat H = sz.height;
        CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();

        // 1. Unified matte anodized midnight-navy surface (#162133 -> #101928) across entire clamshell
        NSArray *chassisCols = @[
            (__bridge id)[UIColor colorWithRed:0.086 green:0.129 blue:0.200 alpha:1.0].CGColor,
            (__bridge id)[UIColor colorWithRed:0.071 green:0.106 blue:0.169 alpha:1.0].CGColor,
            (__bridge id)[UIColor colorWithRed:0.063 green:0.098 blue:0.157 alpha:1.0].CGColor
        ];
        CGFloat chLocs[] = { 0.0, 0.50, 1.0 };
        CGGradientRef chGrad = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)chassisCols, chLocs);
        CGContextDrawLinearGradient(ctx, chGrad, CGPointMake(0, 0), CGPointMake(0, H), 0);
        CGGradientRelease(chGrad);

        const CGFloat hingeTop = (hngF.size.height > 0.0) ? CGRectGetMinY(hngF) : std::floor(H * 0.5 - 10.0);
        const CGFloat hingeH   = (hngF.size.height > 0.0) ? MIN(22.0, MAX(16.0, hngF.size.height)) : 20.0;
        const CGFloat hingeBot = hingeTop + hingeH;

        // 2. Top lid beveled outer contour with clean symmetrical top-center chamfer notch (no fake status icons!)
        const CGFloat lidInset = 8.0;
        const CGFloat lidH = MAX(40.0, hingeTop - 8.0);
        UIBezierPath *lidContour = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(lidInset, 6.0, W - lidInset * 2.0, lidH) cornerRadius:14.0];
        [[UIColor colorWithRed:0.035 green:0.055 blue:0.095 alpha:0.65] setStroke];
        lidContour.lineWidth = 1.5;
        [lidContour stroke];

        UIBezierPath *lidHighlight = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(lidInset + 1.0, 7.0, W - (lidInset + 1.0) * 2.0, lidH - 2.0) cornerRadius:13.0];
        [[UIColor colorWithRed:0.58 green:0.76 blue:1.00 alpha:0.13] setStroke];
        lidHighlight.lineWidth = 0.85;
        [lidHighlight stroke];

        // Subtle architectural trapezoidal latch chamfer at top center of lid
        if (W >= 260.0) {
            const CGFloat notchW = MIN(180.0, W * 0.28);
            const CGFloat nx1 = (W - notchW) * 0.5;
            const CGFloat nx2 = nx1 + notchW;
            UIBezierPath *notchPath = [UIBezierPath bezierPath];
            [notchPath moveToPoint:CGPointMake(nx1 - 12.0, 6.0)];
            [notchPath addLineToPoint:CGPointMake(nx1, 14.0)];
            [notchPath addLineToPoint:CGPointMake(nx2, 14.0)];
            [notchPath addLineToPoint:CGPointMake(nx2 + 12.0, 6.0)];
            [[UIColor colorWithRed:0.03 green:0.05 blue:0.09 alpha:0.55] setStroke];
            notchPath.lineWidth = 1.25;
            [notchPath stroke];
        }

        // Subtle tiny corner screws & 2 minimal top-left pinhole dots (ZERO fake Wi-Fi/battery/volume icons!)
        KronosDrawRecessedScrew(ctx, CGPointMake(19.0, 19.0), 3.2);
        KronosDrawRecessedScrew(ctx, CGPointMake(W - 19.0, 19.0), 3.2);
        if (hingeTop > 70.0) {
            KronosDrawRecessedScrew(ctx, CGPointMake(19.0, hingeTop - 16.0), 3.2);
            KronosDrawRecessedScrew(ctx, CGPointMake(W - 19.0, hingeTop - 16.0), 3.2);
        }
        // Two subtle tiny pinhole indicator dots near top-left bezel edge
        [[UIColor colorWithRed:0.04 green:0.07 blue:0.12 alpha:0.90] setFill];
        CGContextFillEllipseInRect(ctx, CGRectMake(34.0, 17.5, 3.0, 3.0));
        CGContextFillEllipseInRect(ctx, CGRectMake(41.0, 17.5, 3.0, 3.0));

        // 3. Framed handheld screen housing around 16:9 metalView.frame
        if (!CGRectIsEmpty(scrF) && scrF.size.width >= 64.0 && scrF.size.height >= 64.0) {
            const CGRect housingRect = CGRectInset(scrF, -9.0, -9.0);
            const CGRect outerLipRect = CGRectInset(housingRect, -1.5, -1.5);

            // Outer molded bezel bevel
            UIBezierPath *outerLip = [UIBezierPath bezierPathWithRoundedRect:outerLipRect cornerRadius:12.5];
            [[UIColor colorWithRed:0.11 green:0.17 blue:0.26 alpha:0.95] setFill];
            [outerLip fill];
            [KronosChassisAccentForTheme(theme, 0.22) setStroke];
            outerLip.lineWidth = 1.0;
            [outerLip stroke];

            // Dark recessed screen bay
            UIBezierPath *housingPath = [UIBezierPath bezierPathWithRoundedRect:housingRect cornerRadius:11.0];
            [[UIColor colorWithRed:0.035 green:0.055 blue:0.090 alpha:1.0] setFill];
            [housingPath fill];

            // Crisp hairline inner rim around recessed glass housing
            UIBezierPath *innerHairline = [UIBezierPath bezierPathWithRoundedRect:CGRectInset(housingRect, 1.0, 1.0) cornerRadius:10.0];
            [[UIColor colorWithRed:0.47 green:0.69 blue:1.00 alpha:0.22] setStroke];
            innerHairline.lineWidth = 0.85;
            [innerHairline stroke];

            // Pure obsidian recess directly behind metalView
            UIBezierPath *screenRecess = [UIBezierPath bezierPathWithRoundedRect:CGRectInset(scrF, -2.0, -2.0) cornerRadius:7.5];
            [[UIColor colorWithRed:0.012 green:0.018 blue:0.032 alpha:1.0] setFill];
            [screenRecess fill];

            // 4. Symmetrical minimalist side speaker grilles (ONLY when side bezel margin >= 15pt — zero overlap with metalView!)
            const CGFloat sideMargin = CGRectGetMinX(housingRect) - lidInset;
            if (sideMargin >= 15.0) {
                const CGFloat grilleW = MIN(9.0, MAX(6.0, sideMargin - 8.0));
                const CGFloat grilleH = MIN(scrF.size.height * 0.42, 146.0);
                const CGFloat grilleY = std::floor(CGRectGetMidY(scrF) - grilleH * 0.5);
                const CGFloat leftGX  = std::floor(lidInset + (sideMargin - grilleW) * 0.5);
                const CGFloat rightGX = std::floor(W - lidInset - sideMargin + (sideMargin - grilleW) * 0.5);

                auto drawSpeakerGrille = ^(CGFloat gx) {
                    CGRect gr = CGRectMake(gx, grilleY, grilleW, grilleH);
                    UIBezierPath *slot = [UIBezierPath bezierPathWithRoundedRect:gr cornerRadius:grilleW * 0.5];
                    [[UIColor colorWithRed:0.042 green:0.065 blue:0.108 alpha:0.92] setFill];
                    [slot fill];
                    [[UIColor colorWithRed:0.52 green:0.70 blue:0.96 alpha:0.12] setStroke];
                    slot.lineWidth = 0.7;
                    [slot stroke];

                    // 2-column perforated micro-dot matrix inside pill
                    const CGFloat dotD = 1.7;
                    const CGFloat colOff = grilleW * 0.23;
                    const CGFloat cx = CGRectGetMidX(gr);
                    const CGFloat stepY = 4.6;
                    for (CGFloat py = CGRectGetMinY(gr) + 6.0; py <= CGRectGetMaxY(gr) - 6.0; py += stepY) {
                        [[UIColor colorWithRed:0.015 green:0.022 blue:0.040 alpha:0.98] setFill];
                        CGContextFillEllipseInRect(ctx, CGRectMake(cx - colOff - dotD * 0.5, py - dotD * 0.5, dotD, dotD));
                        CGContextFillEllipseInRect(ctx, CGRectMake(cx + colOff - dotD * 0.5, py - dotD * 0.5, dotD, dotD));
                    }
                };
                drawSpeakerGrille(leftGX);
                drawSpeakerGrille(rightGX);
            }

            // 5. Centered minimalist KronosiOS emblem (tiny gear + tracked KronosiOS wordmark) in upper chin above hinge
            const CGFloat chinTop = CGRectGetMaxY(housingRect);
            const CGFloat chinH = hingeTop - chinTop;
            if (chinH >= 24.0) {
                const CGFloat emblemMidY = chinTop + chinH * 0.5;
                const CGFloat gearCY = emblemMidY - 5.5;
                const CGFloat gearCX = W * 0.5;
                const CGFloat gearR  = 4.6;
                UIColor *emblemCol = [UIColor colorWithRed:0.68 green:0.79 blue:0.92 alpha:0.76];

                // Crisp 8-tooth minimalist gear glyph
                CGContextSaveGState(ctx);
                [emblemCol setStroke];
                CGContextSetLineWidth(ctx, 1.25);
                CGContextStrokeEllipseInRect(ctx, CGRectMake(gearCX - gearR * 0.58, gearCY - gearR * 0.58, gearR * 1.16, gearR * 1.16));
                for (int t = 0; t < 8; ++t) {
                    const CGFloat ang = static_cast<CGFloat>(t) * static_cast<CGFloat>(M_PI * 0.25);
                    CGContextMoveToPoint(ctx, gearCX + std::cos(ang) * (gearR * 0.62), gearCY + std::sin(ang) * (gearR * 0.62));
                    CGContextAddLineToPoint(ctx, gearCX + std::cos(ang) * (gearR * 1.08), gearCY + std::sin(ang) * (gearR * 1.08));
                }
                CGContextStrokePath(ctx);
                CGContextRestoreGState(ctx);

                // Clean tracked KronosiOS wordmark right below the gear
                NSDictionary *attrs = @{
                    NSFontAttributeName: [UIFont systemFontOfSize:9.0 weight:UIFontWeightSemibold],
                    NSForegroundColorAttributeName: emblemCol,
                    NSKernAttributeName: @(1.2)
                };
                NSAttributedString *wordmark = [[NSAttributedString alloc] initWithString:@"KronosiOS" attributes:attrs];
                const CGSize textSz = [wordmark size];
                [wordmark drawAtPoint:CGPointMake(std::floor(W * 0.5 - textSz.width * 0.5), std::floor(gearCY + gearR + 2.5))];
            }
        }

        // 6. Realistic horizontal recessed clamshell hinge barrel aligned to divRect / 50% crease
        // Deep crease shadow grooves above & below barrel
        [[UIColor colorWithRed:0.016 green:0.025 blue:0.048 alpha:1.0] setFill];
        CGContextFillRect(ctx, CGRectMake(0.0, hingeTop - 2.0, W, hingeH + 4.0));

        // Cylindrical metallic barrel gradient
        CGRect barrelRect = CGRectMake(0.0, hingeTop, W, hingeH);
        CGContextSaveGState(ctx);
        CGContextClipToRect(ctx, barrelRect);
        NSArray *barrelCols = @[
            (__bridge id)[UIColor colorWithRed:0.038 green:0.060 blue:0.105 alpha:1.0].CGColor,
            (__bridge id)[UIColor colorWithRed:0.145 green:0.208 blue:0.306 alpha:1.0].CGColor,
            (__bridge id)[UIColor colorWithRed:0.215 green:0.298 blue:0.424 alpha:1.0].CGColor,
            (__bridge id)[UIColor colorWithRed:0.094 green:0.141 blue:0.216 alpha:1.0].CGColor,
            (__bridge id)[UIColor colorWithRed:0.048 green:0.075 blue:0.125 alpha:1.0].CGColor,
            (__bridge id)[UIColor colorWithRed:0.024 green:0.038 blue:0.070 alpha:1.0].CGColor
        ];
        CGFloat bLocs[] = { 0.0, 0.18, 0.34, 0.62, 0.85, 1.0 };
        CGGradientRef bGrad = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)barrelCols, bLocs);
        CGContextDrawLinearGradient(ctx, bGrad, CGPointMake(0, hingeTop), CGPointMake(0, hingeBot), 0);
        CGGradientRelease(bGrad);

        // Machined left & right hinge barrel endcap collars separated by crisp dark recessed vertical seam notches
        const CGFloat endcapW = std::floor(W * 0.148);
        [[UIColor colorWithRed:0.02 green:0.035 blue:0.065 alpha:0.92] setFill];
        CGContextFillRect(ctx, CGRectMake(endcapW - 1.5, hingeTop, 3.0, hingeH));
        CGContextFillRect(ctx, CGRectMake(W - endcapW - 1.5, hingeTop, 3.0, hingeH));

        [[UIColor colorWithRed:0.58 green:0.76 blue:1.00 alpha:0.18] setFill];
        CGContextFillRect(ctx, CGRectMake(endcapW + 1.5, hingeTop + 2.0, 1.0, hingeH - 4.0));
        CGContextFillRect(ctx, CGRectMake(W - endcapW - 2.5, hingeTop + 2.0, 1.0, hingeH - 4.0));
        CGContextRestoreGState(ctx);

        // Crisp hairline specular along top lip of lower deck
        [[UIColor colorWithRed:0.45 green:0.65 blue:0.92 alpha:0.18] setFill];
        CGContextFillRect(ctx, CGRectMake(0.0, hingeBot, W, 1.0));

        CGColorSpaceRelease(cs);
    }];

    self.cachedChassisImage = img;
    self.lastRenderedSize = sz;
    self.lastRenderedScreenFrame = scrF;
    self.lastRenderedHingeRect = hngF;
    self.lastRenderedTheme = theme;
    self.layer.contents = (__bridge id)img.CGImage;
    self.layer.contentsScale = img.scale;
}

@end

// ============================================================================
// External Display (AirPlay / HDMI) & Metal View Discovery Helpers
// ============================================================================
static BOOL IsRunningInsideLiveContainer(void) {
    if (NSClassFromString(@"LCSharedUtils") != nil) return YES;
    if ([[NSUserDefaults class] respondsToSelector:NSSelectorFromString(@"isLiveProcess")]) return YES;
    NSString *home = NSHomeDirectory() ?: @"";
    if ([home containsString:@"/Documents/Data/Application/"]) return YES;
    return NO;
}

static __weak UIWindowScene *g_registeredExternalWindowScene = nil;
static __weak UIWindow *g_registeredExternalWindow = nil;

// Dedicated UIWindowSceneDelegate for AirPlay / HDMI external displays (iOS 16–27).
// Registered in Info.plist under UIWindowSceneSessionRoleExternalDisplayNonInteractive &
// UIWindowSceneSessionRoleExternalDisplay. Because UISceneAccessory starts disabled on iOS 27,
// AirPlay mirrors normally until TV Mode is enabled; once this delegate receives willConnect,
// it immediately attaches a non-key UIWindow(windowScene:) so the external scene is live & bound.
@interface KronosExternalDisplaySceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@end

@implementation KronosExternalDisplaySceneDelegate

- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)connectionOptions {
    (void)connectionOptions;
    if (![scene isKindOfClass:[UIWindowScene class]]) return;
    UIWindowScene *ws = (UIWindowScene *)scene;
    CGRect bounds = ws.coordinateSpace.bounds;
    if (bounds.size.width <= 0.0 || bounds.size.height <= 0.0) {
        bounds = ws.screen ? ws.screen.bounds : CGRectMake(0.0, 0.0, 1280.0, 720.0);
    }
    UIWindow *win = [[UIWindow alloc] initWithWindowScene:ws];
    win.frame = bounds;
    win.backgroundColor = [UIColor blackColor];
    win.userInteractionEnabled = NO;
    UIViewController *rootVC = [[UIViewController alloc] init];
    rootVC.view.backgroundColor = [UIColor blackColor];
    rootVC.view.frame = win.bounds;
    rootVC.view.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    win.rootViewController = rootVC;
    self.window = win;
    // CRITICAL: hidden = NO (NEVER makeKeyAndVisible!) so iPhone stays the interactive keyWindow!
    win.hidden = NO;

    g_registeredExternalWindowScene = ws;
    g_registeredExternalWindow = win;
    char msg[224];
    snprintf(msg, sizeof(msg), "KronosExternalDisplaySceneDelegate willConnect role=%s state=%ld bounds=%.0fx%.0f",
             (session.role ?: @"?").UTF8String, (long)ws.activationState,
             bounds.size.width, bounds.size.height);
    MarathonIOS_LogLine("TVMODE", msg);
    // Defer notification asynchronously so UIKit finishes connecting & activating the external UIWindowScene
    // BEFORE enableTVMode reparents the Metal view into win.rootViewController.view (zero state=-1 re-entrancy!).
    dispatch_async(dispatch_get_main_queue(), ^{
        [[NSNotificationCenter defaultCenter] postNotificationName:kMarathonExternalDisplayChangedNotification
                                                            object:ws
                                                          userInfo:@{ @"window": win }];
    });
}

- (void)sceneDidBecomeActive:(UIScene *)scene {
    if ([scene isKindOfClass:[UIWindowScene class]]) {
        g_registeredExternalWindowScene = (UIWindowScene *)scene;
        if (self.window && self.window.windowScene == scene) {
            g_registeredExternalWindow = self.window;
        }
    }
    dispatch_async(dispatch_get_main_queue(), ^{
        EnsurePrimaryApplicationWindowIsKey(nil);
        [[NSNotificationCenter defaultCenter] postNotificationName:kMarathonExternalDisplayChangedNotification object:scene];
    });
}

- (void)sceneDidDisconnect:(UIScene *)scene {
    if (g_registeredExternalWindowScene == scene) {
        g_registeredExternalWindowScene = nil;
    }
    if (self.window) {
        if (g_registeredExternalWindow == self.window) {
            g_registeredExternalWindow = nil;
        }
        self.window.hidden = YES;
        self.window.rootViewController = nil;
        self.window = nil;
    }
    MarathonIOS_LogLine("TVMODE", "KronosExternalDisplaySceneDelegate didDisconnect");
    dispatch_async(dispatch_get_main_queue(), ^{
        [[NSNotificationCenter defaultCenter] postNotificationName:kMarathonExternalDisplayChangedNotification
                                                            object:nil
                                                          userInfo:@{ @"disconnected": @YES }];
    });
}

@end

// Prevent LTO / -dead_strip from ever stripping KronosExternalDisplaySceneDelegate (referenced dynamically via Info.plist)
__attribute__((used)) static Class KronosForceLinkExternalDisplaySceneDelegate(void) {
    return [KronosExternalDisplaySceneDelegate class];
}

// ============================================================================
// iOS 27+ UISceneAccessory External Display Registration (AirPlay & HDMI)
// Apps linked against iOS 27 SDK only receive external display availability &
// UIWindowSceneSessionRoleExternalDisplayNonInteractive scenes when a live
// UIViewController registers a UISceneAccessory via registerSceneAccessory:.
// ============================================================================
static std::atomic<bool> g_sceneAccessoryRegistered{false};
static std::atomic<bool> g_sceneAccessoryAvailable{false};
static std::atomic<bool> g_sceneAccessoryEnabled{false};

static UIInterfaceOrientationMask KronosAllowedOrientations(UIWindow *window);

@class KronosExternalDisplayAccessoryVC;
static __weak KronosExternalDisplayAccessoryVC *g_externalDisplayAccessoryVC = nil;
static UIWindow *g_externalDisplayAccessoryWindow = nil;

@interface KronosExternalDisplayAccessoryVC : UIViewController
#if defined(__IPHONE_27_0) || (defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 270000)
@property (nonatomic, strong, nullable) UISceneAccessoryRegistration *externalDisplayRegistration API_AVAILABLE(ios(27.0));
#endif
- (void)ensureSceneAccessoryRegistered;
- (void)unregisterSceneAccessoryIfNeeded;
- (void)syncAvailabilityFromRegistration;
- (BOOL)isSceneAccessoryAvailable;
- (void)setSceneAccessoryEnabled:(BOOL)enabled;
- (void)requestPropertiesUpdate;
@end

@implementation KronosExternalDisplayAccessoryVC

- (UIInterfaceOrientationMask)supportedInterfaceOrientations {
    // CRITICAL: accWin lives inside the SAME primary UIWindowScene as SDL's window.
    // Delegate directly to KronosAllowedOrientations so accVC NEVER vetoes Seated Mask=0x02!
    return KronosAllowedOrientations(FindActiveAppWindow());
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor clearColor];
    self.view.opaque = NO;
    self.view.hidden = NO;
    self.view.userInteractionEnabled = NO;
    self.view.frame = CGRectMake(0.0, 0.0, 1.0, 1.0);
    [self ensureSceneAccessoryRegistered];
}

- (void)willMoveToParentViewController:(UIViewController *)parent {
    [super willMoveToParentViewController:parent];
    if (parent == nil) {
        [self unregisterSceneAccessoryIfNeeded];
    }
}

- (void)didMoveToParentViewController:(UIViewController *)parent {
    [super didMoveToParentViewController:parent];
    if (parent != nil) {
        [self ensureSceneAccessoryRegistered];
    }
}

- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    [self syncAvailabilityFromRegistration];
}

#if defined(__IPHONE_27_0) || (defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 270000)
- (void)updateProperties {
    if (@available(iOS 26.0, *)) {
        [super updateProperties];
    }
    if (@available(iOS 27.0, *)) {
        [self syncAvailabilityFromRegistration];
    }
}
#endif

- (void)ensureSceneAccessoryRegistered {
#if defined(__IPHONE_27_0) || (defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 270000)
    if (@available(iOS 27.0, *)) {
        if (self.externalDisplayRegistration != nil) {
            [self syncAvailabilityFromRegistration];
            return;
        }
        UISceneConfiguration *cfg = [[UISceneConfiguration alloc]
            initWithName:@"ExternalDisplayConfiguration"
             sessionRole:UIWindowSceneSessionRoleExternalDisplayNonInteractive];
        cfg.sceneClass = [UIWindowScene class];
        cfg.delegateClass = [KronosExternalDisplaySceneDelegate class];
        UISceneAccessory *accessory = [UISceneAccessory externalNonInteractiveSceneAccessoryWithConfiguration:cfg];
        UISceneAccessoryRegistration *reg = [self registerSceneAccessory:accessory];
        self.externalDisplayRegistration = reg;
        if (reg != nil) {
            // Start disabled so AirPlay mirrors normally until user explicitly taps TV Mode ON!
            reg.enabled = NO;
            g_sceneAccessoryRegistered.store(true, std::memory_order_release);
            g_sceneAccessoryEnabled.store(reg.isEnabled ? true : false, std::memory_order_release);
            const bool avail = reg.isAvailable ? true : false;
            const bool prevAvail = g_sceneAccessoryAvailable.exchange(avail, std::memory_order_acq_rel);
            char msg[160];
            snprintf(msg, sizeof(msg), "UISceneAccessory registered (avail=%d enabled=%d)",
                     avail ? 1 : 0, reg.isEnabled ? 1 : 0);
            MarathonIOS_LogLine("TVMODE", msg);
            if (avail != prevAvail || avail) {
                [[NSNotificationCenter defaultCenter] postNotificationName:kMarathonExternalDisplayChangedNotification object:nil];
            }
            if (@available(iOS 26.0, *)) {
                [self setNeedsUpdateProperties];
            }
        }
    }
#endif
}

- (void)syncAvailabilityFromRegistration {
#if defined(__IPHONE_27_0) || (defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 270000)
    if (@available(iOS 27.0, *)) {
        UISceneAccessoryRegistration *reg = self.externalDisplayRegistration;
        if (!reg) return;
        const bool avail = reg.isAvailable ? true : false;
        const bool en = reg.isEnabled ? true : false;
        g_sceneAccessoryRegistered.store(true, std::memory_order_release);
        g_sceneAccessoryEnabled.store(en, std::memory_order_release);
        const bool prevAvail = g_sceneAccessoryAvailable.exchange(avail, std::memory_order_acq_rel);
        if (avail != prevAvail) {
            char msg[160];
            snprintf(msg, sizeof(msg), "UISceneAccessory availability changed -> %d (enabled=%d)",
                     avail ? 1 : 0, en ? 1 : 0);
            MarathonIOS_LogLine("TVMODE", msg);
            if (!avail && g_registeredExternalWindowScene &&
                g_registeredExternalWindowScene.activationState == UISceneActivationStateUnattached) {
                g_registeredExternalWindowScene = nil;
            }
            dispatch_async(dispatch_get_main_queue(), ^{
                [[NSNotificationCenter defaultCenter] postNotificationName:kMarathonExternalDisplayChangedNotification object:nil];
            });
        }
    }
#endif
}

- (BOOL)isSceneAccessoryAvailable {
#if defined(__IPHONE_27_0) || (defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 270000)
    if (@available(iOS 27.0, *)) {
        UISceneAccessoryRegistration *reg = self.externalDisplayRegistration;
        if (reg) {
            const bool avail = reg.isAvailable ? true : false;
            g_sceneAccessoryAvailable.store(avail, std::memory_order_release);
            g_sceneAccessoryEnabled.store(reg.isEnabled ? true : false, std::memory_order_release);
            return avail ? YES : NO;
        }
    }
#endif
    return g_sceneAccessoryAvailable.load(std::memory_order_acquire) ? YES : NO;
}

- (void)setSceneAccessoryEnabled:(BOOL)enabled {
#if defined(__IPHONE_27_0) || (defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 270000)
    if (@available(iOS 27.0, *)) {
        UISceneAccessoryRegistration *reg = self.externalDisplayRegistration;
        if (!reg) return;
        const BOOL prev = reg.isEnabled;
        reg.enabled = enabled;
        const BOOL cur = reg.isEnabled;
        g_sceneAccessoryEnabled.store(cur ? true : false, std::memory_order_release);
        if (prev != cur) {
            char msg[160];
            snprintf(msg, sizeof(msg), "UISceneAccessory enabled -> %d (avail=%d)",
                     cur ? 1 : 0, reg.isAvailable ? 1 : 0);
            MarathonIOS_LogLine("TVMODE", msg);
        }
    }
#else
    (void)enabled;
#endif
}

- (void)requestPropertiesUpdate {
#if defined(__IPHONE_27_0) || (defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 270000)
    if (@available(iOS 26.0, *)) {
        [self setNeedsUpdateProperties];
    }
    if (@available(iOS 27.0, *)) {
        [self syncAvailabilityFromRegistration];
    }
#endif
}

- (void)unregisterSceneAccessoryIfNeeded {
#if defined(__IPHONE_27_0) || (defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 270000)
    if (@available(iOS 27.0, *)) {
        if (self.externalDisplayRegistration != nil) {
            [self unregisterSceneAccessory:self.externalDisplayRegistration];
            self.externalDisplayRegistration = nil;
        }
    }
#endif
    if (g_externalDisplayAccessoryVC == self) {
        g_sceneAccessoryRegistered.store(false, std::memory_order_release);
        g_sceneAccessoryAvailable.store(false, std::memory_order_release);
        g_sceneAccessoryEnabled.store(false, std::memory_order_release);
    }
}

- (void)dealloc {
#if defined(__IPHONE_27_0) || (defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 270000)
    _externalDisplayRegistration = nil;
#endif
    if (g_externalDisplayAccessoryVC == self) {
        g_externalDisplayAccessoryVC = nil;
        g_sceneAccessoryRegistered.store(false, std::memory_order_release);
        g_sceneAccessoryAvailable.store(false, std::memory_order_release);
        g_sceneAccessoryEnabled.store(false, std::memory_order_release);
    }
}

@end

static BOOL KronosIsSceneAccessoryAvailable(void) {
    KronosExternalDisplayAccessoryVC *accVC = g_externalDisplayAccessoryVC;
    if (accVC && [NSThread isMainThread]) {
        return [accVC isSceneAccessoryAvailable];
    }
    return g_sceneAccessoryAvailable.load(std::memory_order_acquire) ? YES : NO;
}

static void KronosSetExternalDisplayAccessoryEnabled(BOOL enabled) {
    KronosExternalDisplayAccessoryVC *accVC = g_externalDisplayAccessoryVC;
    if (!accVC) return;
    if ([NSThread isMainThread]) {
        [accVC setSceneAccessoryEnabled:enabled];
    } else {
        dispatch_async(dispatch_get_main_queue(), ^{
            [accVC setSceneAccessoryEnabled:enabled];
        });
    }
}

static BOOL IsExternalWindowSceneCandidate(UIWindowScene *ws) {
    if (!ws) return NO;
    NSString *role = ws.session.role ?: @"";
    // STRICTLY match external display roles ONLY — NEVER match UIWindowSceneSessionRoleApplication
    // and NEVER fall back to ws.screen != [UIScreen mainScreen] (on Folded iPhone Duo, the app's own
    // application scene runs on the cover panel while [UIScreen mainScreen] can still reference the
    // internal 951x669 panel, which previously caused false extScene=1 with scenes=1 & accAvail=0!).
    return ([role isEqualToString:@"UIWindowSceneSessionRoleExternalDisplayNonInteractive"] ||
            [role isEqualToString:@"UIWindowSceneSessionRoleExternalDisplay"]);
}

static UIWindowScene *FindExternalWindowScene(void) {
    UIApplication *app = [UIApplication sharedApplication];

    // 0. Prefer external scene actively delivered to KronosExternalDisplaySceneDelegate
    UIWindowScene *registered = g_registeredExternalWindowScene;
    if (registered && IsExternalWindowSceneCandidate(registered) &&
        registered.activationState != UISceneActivationStateUnattached) {
        return registered;
    }

    // 1. Scan all connectedScenes strictly for external display scene roles
    UIWindowScene *unattachedFallback = nil;
    for (UIScene *scene in app.connectedScenes) {
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)scene;
        if (!IsExternalWindowSceneCandidate(ws)) continue;
        if (ws.activationState != UISceneActivationStateUnattached) {
            return ws;
        }
        if (!unattachedFallback) {
            unattachedFallback = ws;
        }
    }
    if (unattachedFallback) {
        return unattachedFallback;
    }

    // 2. Fallback: inspect openSessions (catches external display scenes before activation)
    for (UISceneSession *session in app.openSessions) {
        UIScene *scene = session.scene;
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)scene;
        if (IsExternalWindowSceneCandidate(ws)) {
            return ws;
        }
    }
    if (registered && IsExternalWindowSceneCandidate(registered)) {
        return registered;
    }
    return nil;
}

static UIScreen *FindExternalScreen(void) {
    // On iOS 27+, UISceneAccessory (isAvailable) and external UIWindowScene roles are authoritative.
    // NEVER fall back to [UIScreen screens] on iOS 27+ or on foldable dual-display hardware (iPhone Duo
    // exposes 2 internal physical panels in [UIScreen screens] even when NO TV is connected!).
    if (@available(iOS 27.0, *)) {
        return nil;
    }
    if (g_isFoldableDevice.load(std::memory_order_acquire)) {
        return nil;
    }
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    UIScreen *mainScreen = [UIScreen mainScreen];
    NSArray<UIScreen *> *screens = [UIScreen screens];
    for (UIScreen *scr in screens) {
        if (scr != mainScreen || scr.mirroredScreen != nil) {
            return scr;
        }
    }
    if (screens.count > 1) {
        return screens.lastObject;
    }
#pragma clang diagnostic pop
    return nil;
}

static BOOL iosHasExternalDisplay(void) {
    if (KronosIsSceneAccessoryAvailable()) {
        return YES;
    }
    if (FindExternalWindowScene() != nil) {
        return YES;
    }
    if (@available(iOS 27.0, *)) {
        // Authoritative iOS 27 gate: never probe [UIScreen screens] when UISceneAccessory is active
        return NO;
    }
    if (FindExternalScreen() != nil) {
        return YES;
    }
    return NO;
}

static BOOL IsMainScreenMirroredOrCaptured(void) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    UIScreen *mainScreen = [UIScreen mainScreen];
    if (mainScreen && mainScreen.isCaptured) {
        return YES;
    }
#pragma clang diagnostic pop
    AVAudioSessionRouteDescription *route = [AVAudioSession sharedInstance].currentRoute;
    for (AVAudioSessionPortDescription *outPort in route.outputs) {
        if ([outPort.portType isEqualToString:AVAudioSessionPortAirPlay] ||
            [outPort.portType isEqualToString:AVAudioSessionPortHDMI]) {
            return YES;
        }
    }
    return NO;
}

static void LogExternalDisplayDiagnostics(const char *tag, UIWindowScene *extScene, UIScreen *extScreen) {
    UIApplication *app = [UIApplication sharedApplication];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    NSArray<UIScreen *> *screens = [UIScreen screens];
    UIScreen *mainScreen = [UIScreen mainScreen];
    BOOL mainCaptured = mainScreen ? mainScreen.isCaptured : NO;
#pragma clang diagnostic pop
    NSDictionary *manifest = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"UIApplicationSceneManifest"];
    BOOL multiScene = [manifest isKindOfClass:[NSDictionary class]] && [manifest[@"UIApplicationSupportsMultipleScenes"] boolValue];
    NSDictionary *cfgs = [manifest isKindOfClass:[NSDictionary class]] ? manifest[@"UISceneConfigurations"] : nil;
    NSArray *extRoleArr = [cfgs isKindOfClass:[NSDictionary class]] ? cfgs[@"UIWindowSceneSessionRoleExternalDisplayNonInteractive"] : nil;
    BOOL extRoleCfg = [extRoleArr isKindOfClass:[NSArray class]] && extRoleArr.count > 0;
    NSString *extDelName = (extRoleCfg && [extRoleArr.firstObject isKindOfClass:[NSDictionary class]])
        ? extRoleArr.firstObject[@"UISceneDelegateClassName"]
        : nil;
    BOOL extDelCls = (extDelName.length > 0 && NSClassFromString(extDelName) != nil);
    BOOL regExtScene = (g_registeredExternalWindowScene != nil);
    BOOL accReg = g_sceneAccessoryRegistered.load(std::memory_order_acquire) ? YES : NO;
    BOOL accAvail = KronosIsSceneAccessoryAvailable();
    BOOL accEn = g_sceneAccessoryEnabled.load(std::memory_order_acquire) ? YES : NO;

    NSMutableString *sceneDesc = [NSMutableString string];
    for (UIScene *s in app.connectedScenes) {
        NSString *role = s.session.role ?: @"?";
        long state = (long)s.activationState;
        BOOL isMainScr = NO;
        if ([s isKindOfClass:[UIWindowScene class]]) {
            UIWindowScene *ws = (UIWindowScene *)s;
            isMainScr = (ws.screen == mainScreen);
        }
        if (sceneDesc.length > 0) [sceneDesc appendString:@", "];
        [sceneDesc appendFormat:@"(role=%@ state=%ld mainScr=%d del=%d)", role, state, isMainScr ? 1 : 0, s.delegate ? 1 : 0];
    }
    char buf[704];
    snprintf(buf, sizeof(buf),
             "%s: liveContainer=%d screens=%lu scenes=%lu mainCaptured=%d extScene=%d extScreen=%d multiScene=%d extRoleCfg=%d extDelCls=%d regExtScene=%d accReg=%d accAvail=%d accEn=%d [%s]",
             tag ? tag : "probe",
             IsRunningInsideLiveContainer() ? 1 : 0,
             (unsigned long)screens.count,
             (unsigned long)app.connectedScenes.count,
             mainCaptured ? 1 : 0,
             extScene ? 1 : 0,
             extScreen ? 1 : 0,
             multiScene ? 1 : 0,
             extRoleCfg ? 1 : 0,
             extDelCls ? 1 : 0,
             regExtScene ? 1 : 0,
             accReg ? 1 : 0,
             accAvail ? 1 : 0,
             accEn ? 1 : 0,
             sceneDesc.UTF8String);
    MarathonIOS_LogLine("TVMODE", buf);
}

static CAMetalLayer *FindCAMetalLayerInView(UIView *view) {
    if (!view) return nil;
    if ([view.layer isKindOfClass:[CAMetalLayer class]]) {
        return (CAMetalLayer *)view.layer;
    }
    for (CALayer *sublayer in view.layer.sublayers) {
        if ([sublayer isKindOfClass:[CAMetalLayer class]]) {
            return (CAMetalLayer *)sublayer;
        }
    }
    return nil;
}

static UIView *FindMetalLayerViewInTree(UIView *root, UIView *excluded) {
    if (!root || root == excluded) return nil;
    // 1. Exact match: this UIView's OWN backing layer is a CAMetalLayer (e.g., SDL_uikitmetalview).
    if ([root.layer isKindOfClass:[CAMetalLayer class]]) {
        return root;
    }
    // 2. Recurse into child UIViews BEFORE checking raw sublayers!
    //    Checking root.layer.sublayers first would wrongly return rootVC.view (the parent container)
    //    because a child SDL_uikitmetalview's CAMetalLayer appears in its parent's layer.sublayers!
    for (UIView *sub in root.subviews) {
        if (sub == excluded) continue;
        UIView *nested = FindMetalLayerViewInTree(sub, excluded);
        if (nested) return nested;
    }
    // 3. Fallback ONLY for standalone (non-UIView-backed) CAMetalLayer sublayers directly hosted on root.layer.
    for (CALayer *sublayer in root.layer.sublayers) {
        if ([sublayer isKindOfClass:[CAMetalLayer class]] &&
            ![sublayer.delegate isKindOfClass:[UIView class]]) {
            return root;
        }
    }
    return nil;
}

static UIView *FindGameMetalView(UIView *overlaySelf) {
    // 1. In SDL3 UIKit, rootViewController.view is often SDL_uikitmetalview itself (overlaySelf.superview)!
    UIView *hostView = overlaySelf.superview;
    if (hostView && hostView != overlaySelf) {
        UIView *found = FindMetalLayerViewInTree(hostView, overlaySelf);
        if (found) return found;
    }
    // 2. Scan the entire iPhone UIWindow
    if (overlaySelf.window) {
        UIView *found = FindMetalLayerViewInTree(overlaySelf.window, overlaySelf);
        if (found) return found;
    }
    // 3. Fallback across all Application-role UIWindows (covers LiveContainer / multi-window wrappers)
    for (UIScene *scene in [UIApplication sharedApplication].connectedScenes) {
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)scene;
        if (![ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
        for (UIWindow *w in ws.windows) {
            UIView *found = FindMetalLayerViewInTree(w, overlaySelf);
            if (found) return found;
        }
    }
    return nil;
}

// Single source of truth separating iPhone Duo's large inner display (~951x669pt / 669x951pt)
// from its Folded cover display (~466x678pt), standard iPhones (<= 440pt), and ALL iPads (UIUserInterfaceIdiomPad).
// Portrait orientation & Seated split-deck mode are strictly allowed ONLY when IsDuoInnerDisplaySize == YES!
static BOOL IsDuoInnerDisplaySize(CGSize sz) {
    if ([UIDevice currentDevice].userInterfaceIdiom != UIUserInterfaceIdiomPhone) return NO;
    if (!std::isfinite(sz.width) || !std::isfinite(sz.height) || sz.width <= 0.0 || sz.height <= 0.0) return NO;
    const CGFloat minDim = MIN(sz.width, sz.height);
    const CGFloat maxDim = MAX(sz.width, sz.height);
    if (minDim < 550.0 || minDim > 780.0) return NO;
    if (maxDim < 800.0 || maxDim > 1060.0) return NO;
    const CGFloat aspect = maxDim / MAX(1.0, minDim);
    return (aspect >= 1.15 && aspect <= 1.75);
}

static BOOL IsDuoPortraitUnfoldedCanvasSize(CGSize sz) {
    return (sz.height > sz.width) && IsDuoInnerDisplaySize(sz);
}

static BOOL IsDuoLandscapeUnfoldedCanvasSize(CGSize sz) {
    return (sz.width > sz.height) && IsDuoInnerDisplaySize(sz);
}

static CGSize ResolveWindowDisplaySizePt(UIWindow *win) {
    if (win) {
        if (win.windowScene &&
            win.windowScene.coordinateSpace.bounds.size.width > 0.0 &&
            win.windowScene.coordinateSpace.bounds.size.height > 0.0) {
            return win.windowScene.coordinateSpace.bounds.size;
        }
        if (win.bounds.size.width > 0.0 && win.bounds.size.height > 0.0) {
            return win.bounds.size;
        }
        if (win.screen && win.screen.bounds.size.width > 0.0 && win.screen.bounds.size.height > 0.0) {
            return win.screen.bounds.size;
        }
    }
    for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
        if (![s isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)s;
        if (![ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
        CGSize sz = ws.coordinateSpace.bounds.size;
        if (sz.width > 0.0 && sz.height > 0.0) {
            return sz;
        }
    }
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    CGSize mainSz = [UIScreen mainScreen].bounds.size;
#pragma clang diagnostic pop
    return mainSz;
}

// Frame-0 hardware identifier check so SDL_HINT_ORIENTATIONS, supportedInterfaceOrientationsForWindow:,
// SDL_uikitviewcontroller, and UIKit_ShowWindow immediately recognize iPhone Duo (e.g. iPhone19,4)
// even before the first UIWindowScene layout or when cold-launched Folded. Strictly Phone idiom ONLY!
static BOOL IsKnownFoldablePhoneModel(void) {
    if ([UIDevice currentDevice].userInterfaceIdiom != UIUserInterfaceIdiomPhone) {
        return NO;
    }
    static BOOL s_isFoldableModel = NO;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        char hwModel[64] = {};
        size_t hwLen = sizeof(hwModel) - 1;
        if (sysctlbyname("hw.machine", hwModel, &hwLen, nullptr, 0) != 0) {
            hwModel[0] = '\0';
        }
        const char *simModel = std::getenv("SIMULATOR_MODEL_IDENTIFIER");
        const char *model = (simModel && simModel[0] != '\0') ? simModel : hwModel;
        if (model && std::strcmp(model, "iPhone19,4") == 0) {
            s_isFoldableModel = YES;
        }
    });
    return s_isFoldableModel;
}

// Resolve active scene/window/screen point bounds without EVER trusting a stale [UIScreen mainScreen] cover panel.
static CGSize ResolveDuoActivePointSize(UIWindow *window, UIWindowScene * __autoreleasing *outScene) {
    UIWindowScene *resolvedScene = nil;
    if (window) {
        if (window.windowScene) {
            resolvedScene = window.windowScene;
            const CGSize scSz = resolvedScene.coordinateSpace.bounds.size;
            if (std::isfinite(scSz.width) && std::isfinite(scSz.height) && scSz.width > 0.0 && scSz.height > 0.0) {
                if (outScene) *outScene = resolvedScene;
                return scSz;
            }
        }
        const CGSize winSz = window.bounds.size;
        if (std::isfinite(winSz.width) && std::isfinite(winSz.height) && winSz.width > 0.0 && winSz.height > 0.0) {
            if (outScene) *outScene = resolvedScene;
            return winSz;
        }
        if (resolvedScene && resolvedScene.screen) {
            const CGSize scrSz = resolvedScene.screen.bounds.size;
            if (std::isfinite(scrSz.width) && std::isfinite(scrSz.height) && scrSz.width > 0.0 && scrSz.height > 0.0) {
                if (outScene) *outScene = resolvedScene;
                return scrSz;
            }
        }
        if (window.screen) {
            const CGSize wScrSz = window.screen.bounds.size;
            if (std::isfinite(wScrSz.width) && std::isfinite(wScrSz.height) && wScrSz.width > 0.0 && wScrSz.height > 0.0) {
                if (outScene) *outScene = resolvedScene;
                return wScrSz;
            }
        }
    }

    // Fallback when window == nil or before window frame commits: inspect active UIWindowSceneSessionRoleApplication scene
    UIWindowScene *fallbackScene = nil;
    for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
        if (![s isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)s;
        if (![ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
        if (!fallbackScene || ws.activationState == UISceneActivationStateForegroundActive) {
            fallbackScene = ws;
            if (ws.activationState == UISceneActivationStateForegroundActive) break;
        }
    }
    if (fallbackScene) {
        if (outScene) *outScene = fallbackScene;
        const CGSize scSz = fallbackScene.coordinateSpace.bounds.size;
        if (std::isfinite(scSz.width) && std::isfinite(scSz.height) && scSz.width > 0.0 && scSz.height > 0.0) {
            return scSz;
        }
        if (fallbackScene.screen) {
            const CGSize scrSz = fallbackScene.screen.bounds.size;
            if (std::isfinite(scrSz.width) && std::isfinite(scrSz.height) && scrSz.width > 0.0 && scrSz.height > 0.0) {
                return scrSz;
            }
        }
        for (UIWindow *w in fallbackScene.windows) {
            const CGSize wSz = w.bounds.size;
            if (std::isfinite(wSz.width) && std::isfinite(wSz.height) && wSz.width > 0.0 && wSz.height > 0.0) {
                return wSz;
            }
        }
    }
    if (outScene) *outScene = resolvedScene;
    return CGSizeZero;
}

// Bulletproof point-bounds inner vs. Folded cover display classifier for iPhone Duo:
// - Strictly requires Foldable == 1 && UIUserInterfaceIdiomPhone (rejects standard iPhones & ALL iPads immediately!)
// - Matches Duo inner display (951x669 pt / 669x951 pt: MIN >= 550.0 && MAX >= 800.0)
// - Strictly rejects Folded cover display (466x678 pt: MIN = 466 < 550.0) and NEVER trusts stale [UIScreen mainScreen]!
static BOOL IsDuoInnerDisplay(UIWindow *window) {
    if ([UIDevice currentDevice].userInterfaceIdiom != UIUserInterfaceIdiomPhone) {
        return NO;
    }
    const BOOL isFoldable = g_isFoldableDevice.load(std::memory_order_acquire) || IsKnownFoldablePhoneModel();
    if (!isFoldable) {
        return NO;
    }
    const CGSize ptSz = ResolveDuoActivePointSize(window, nullptr);
    if (!std::isfinite(ptSz.width) || !std::isfinite(ptSz.height) || ptSz.width <= 0.0 || ptSz.height <= 0.0) {
        return NO;
    }
    const CGFloat minPt = MIN(ptSz.width, ptSz.height);
    const CGFloat maxPt = MAX(ptSz.width, ptSz.height);
    return (minPt >= 550.0 && maxPt >= 800.0);
}

// Single source of truth for ALL UIKit / SDL3 orientation gates (matches Safari & iOS 27 TN3192):
// - Standard iPhone (Foldable == 0), ALL iPads (UIUserInterfaceIdiomPad), or Folded Cover (!isInnerScreen):
//     -> UIInterfaceOrientationMaskLandscape (0x18)
// - Duo Inner Display (isInnerScreen == YES):
//     -> Seated pose (hingeStatus == 2 && 55..155 deg && devOri != Portrait):
//          UIInterfaceOrientationMaskPortrait (0x02) (or 0x1A if Portrait is already active)
//     -> ALL OTHER inner display states (including launch hingeStatus == 0 AND Unfolded Flat hingeStatus == 3!):
//          UIInterfaceOrientationMaskPortrait | UIInterfaceOrientationMaskLandscapeLeft | UIInterfaceOrientationMaskLandscapeRight (0x1A)
//        NEVER return 0x18 on the Duo inner display so iOS 27 TN3192 resizable scenes never lock out Seated Portrait!
// CRITICAL UIKit invariant: NEVER assign UIWindow.frame when win.transform is non-identity
// (e.g. a 90-degree Landscape rotation transform), because setting win.frame=(W,H) through a
// 90-degree transform SWAPS win.bounds to (H,W) (669x951 inside 951x669 or 678x466 inside 466x678)!
static inline void KronosSyncWindowFrameSafely(UIWindow *win, CGRect sceneBounds) {
    if (!win || sceneBounds.size.width < 64.0 || sceneBounds.size.height < 64.0) return;
    if (!CGAffineTransformIsIdentity(win.transform)) return;
    if (std::fabs(win.bounds.size.width - sceneBounds.size.width) > 1.0 ||
        std::fabs(win.bounds.size.height - sceneBounds.size.height) > 1.0 ||
        !CGRectEqualToRect(win.frame, sceneBounds)) {
        win.frame = sceneBounds;
    }
}

static inline void KronosSyncRootViewFrameSafely(UIView *rootView, UIWindow *win) {
    if (!rootView || !win || rootView == win) return;
    if (!CGAffineTransformIsIdentity(rootView.transform)) return;
    const CGRect target = win.bounds;
    if (target.size.width < 64.0 || target.size.height < 64.0) return;
    if (!CGRectEqualToRect(rootView.frame, target)) {
        rootView.frame = target;
    }
}

static inline void KronosSyncSDLOrientationsHint(UIInterfaceOrientationMask mask) {
    if (SDL_SetHint == NULL) return;
    const char *hintVal = "LandscapeLeft LandscapeRight Portrait";
    if (mask == UIInterfaceOrientationMaskPortrait) {
        hintVal = "Portrait";
    } else if (mask == UIInterfaceOrientationMaskLandscape) {
        hintVal = "LandscapeLeft LandscapeRight";
    }
    SDL_SetHint("SDL_ORIENTATIONS", hintVal);
    SDL_SetHint("SDL_IOS_ORIENTATIONS", hintVal);
}

static UIInterfaceOrientationMask KronosAllowedOrientations(UIWindow *window) {
    UIWindowScene *activeScene = nil;
    const CGSize winSz = ResolveDuoActivePointSize(window, &activeScene);
    const UIInterfaceOrientation curOri = activeScene ? activeScene.interfaceOrientation : UIInterfaceOrientationUnknown;
    const UIDeviceOrientation devOri = [UIDevice currentDevice].orientation;
    const int hingeStatus = g_duoHingeStatus.load(std::memory_order_acquire);
    const float angleDeg = g_duoHingeAngleDeg.load(std::memory_order_acquire);

    g_duoLastDevOri.store(static_cast<long>(devOri), std::memory_order_release);
    if (curOri != UIInterfaceOrientationUnknown) {
        g_duoLastCurOri.store(static_cast<long>(curOri), std::memory_order_release);
    }
    if (winSz.width > 0.0 && winSz.height > 0.0) {
        g_duoLastWinW.store(static_cast<float>(winSz.width), std::memory_order_release);
        g_duoLastWinH.store(static_cast<float>(winSz.height), std::memory_order_release);
    }

    BOOL isInnerScreen = NO;
    UIInterfaceOrientationMask resultMask = UIInterfaceOrientationMaskLandscape;

    if ([UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPhone) {
        const BOOL isFoldable = g_isFoldableDevice.load(std::memory_order_acquire) || IsKnownFoldablePhoneModel();
        if (isFoldable) {
            isInnerScreen = IsDuoInnerDisplay(window);
            if (isInnerScreen) {
                const UIInterfaceOrientationMask kDuoInnerAll =
                    (UIInterfaceOrientationMaskPortrait |
                     UIInterfaceOrientationMaskLandscapeLeft |
                     UIInterfaceOrientationMaskLandscapeRight);
                if (hingeStatus == 2 && angleDeg >= 55.0f && angleDeg <= 150.0f &&
                    devOri != UIDeviceOrientationPortrait &&
                    devOri != UIDeviceOrientationPortraitUpsideDown) {
                    // Stay strictly locked to Portrait (0x02) throughout Seated posture;
                    // cleanly releases back to kDuoInnerAll (0x1A) when unfolded flat (hingeStatus==3 || angleDeg>150)
                    // or back to Landscape (0x18) when folded closed (!isInnerScreen).
                    resultMask = UIInterfaceOrientationMaskPortrait;
                } else {
                    resultMask = kDuoInnerAll;
                }
            }
        }
    }

    g_duoLastInnerScreen.store(isInnerScreen ? true : false, std::memory_order_release);
    g_duoLastAllowedMask.store(static_cast<unsigned long>(resultMask), std::memory_order_release);

    static int s_lastLoggedInner = -1;
    static unsigned long s_lastLoggedMask = 0;
    static int s_lastLoggedHinge = -1;
    const int curInnerInt = isInnerScreen ? 1 : 0;
    const unsigned long curMaskUL = static_cast<unsigned long>(resultMask);
    if (s_lastLoggedInner != curInnerInt || s_lastLoggedMask != curMaskUL || s_lastLoggedHinge != hingeStatus) {
        s_lastLoggedInner = curInnerInt;
        s_lastLoggedMask = curMaskUL;
        s_lastLoggedHinge = hingeStatus;
        char oriMsg[224];
        std::snprintf(oriMsg, sizeof(oriMsg),
            "oriMask changed -> inner=%d mask=0x%lx win=%.0fx%.0f curOri=%ld devOri=%ld hinge=%d",
            curInnerInt,
            curMaskUL,
            static_cast<double>(winSz.width),
            static_cast<double>(winSz.height),
            static_cast<long>(curOri),
            static_cast<long>(devOri),
            hingeStatus);
        MarathonIOS_LogLine("DUO", oriMsg);
    }

    return resultMask;
}

static UIInterfaceOrientationMask KronosSwizzledSDLVCSupportedOrientations(id selfObj, SEL _cmd) {
    (void)_cmd;
    UIViewController *vc = (UIViewController *)selfObj;
    UIWindow *vcWin = (vc && vc.viewIfLoaded) ? vc.viewIfLoaded.window : nil;
    return KronosAllowedOrientations(vcWin);
}

static UIInterfaceOrientationMask KronosSwizzledSDLAppDelegateSupportedOrientations(id selfObj, SEL _cmd, UIApplication *app, UIWindow *window) {
    (void)selfObj;
    (void)_cmd;
    (void)app;
    return KronosAllowedOrientations(window);
}

// Runtime ObjC swizzle guard: guarantees SDL_uikitviewcontroller & SDLUIKitDelegate ALWAYS delegate to
// KronosAllowedOrientations(...) and can NEVER silently veto Duo Portrait with SDL3's internal 0x18!
static void InstallDuoOrientationSwizzleGuardIfNeeded(void) {
    static BOOL s_swizzledVC = NO;
    static BOOL s_swizzledAppDel = NO;
    if (!s_swizzledVC) {
        Class sdlVCCls = NSClassFromString(@"SDL_uikitviewcontroller");
        if (sdlVCCls) {
            SEL sel = @selector(supportedInterfaceOrientations);
            Method m = class_getInstanceMethod(sdlVCCls, sel);
            const char *types = m ? method_getTypeEncoding(m) : "Q16@0:8";
            class_replaceMethod(sdlVCCls, sel, (IMP)KronosSwizzledSDLVCSupportedOrientations, types);
            s_swizzledVC = YES;
        }
    }
    if (!s_swizzledAppDel) {
        Class sdlAppDelCls = NSClassFromString(@"SDLUIKitDelegate");
        if (sdlAppDelCls) {
            SEL sel = @selector(application:supportedInterfaceOrientationsForWindow:);
            Method m = class_getInstanceMethod(sdlAppDelCls, sel);
            const char *types = m ? method_getTypeEncoding(m) : "Q32@0:8@16@24";
            class_replaceMethod(sdlAppDelCls, sel, (IMP)KronosSwizzledSDLAppDelegateSupportedOrientations, types);
            s_swizzledAppDel = YES;
        }
    }
}

@interface KronosDuoOrientationGuard : NSObject
@end

@implementation KronosDuoOrientationGuard
+ (void)load {
    InstallDuoOrientationSwizzleGuardIfNeeded();
}
@end

static void KronosInstallEarlyDuoHingeObserverOnWindow(UIWindow *window);

static BOOL QueryDuoFoldDivisionRectInViewWithCount(UIView *rootView, CGRect *outRect, NSUInteger *outCount);
static BOOL QueryDuoFoldDivisionRectInView(UIView *rootView, CGRect *outRect);

// Fast cold-launch probe so UIKit supportedInterfaceOrientationsForWindow / SDL_uikitwindow
// know iPhone Duo is foldable BEFORE the overlay finishes attaching (strictly Phone idiom only!).
static BOOL ProbeFoldableDeviceFromActiveScenes(void) {
    if ([UIDevice currentDevice].userInterfaceIdiom != UIUserInterfaceIdiomPhone) {
        return NO;
    }
    if (IsKnownFoldablePhoneModel()) {
        return YES;
    }
    for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
        if (![s isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)s;
        if (![ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
        CGSize sz = ws.coordinateSpace.bounds.size;
        if (IsDuoPortraitUnfoldedCanvasSize(sz) || IsDuoLandscapeUnfoldedCanvasSize(sz)) {
            return YES;
        }
        for (UIWindow *w in ws.windows) {
            UIView *rv = w.rootViewController ? w.rootViewController.view : w;
            CGRect divRect = CGRectZero;
            if (rv && IsDuoInnerDisplaySize(rv.bounds.size) && QueryDuoFoldDivisionRectInView(rv, &divRect)) {
                return YES;
            }
        }
    }
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    // On Folded iPhone Duo, the internal unfolded panel (~951x669pt) is present in [UIScreen screens]
    // (standard iPhones are <= 440pt wide/tall; AirPlay/HDMI TVs are >= 1280x720 / 1920x1080 / 3840x2160).
    for (UIScreen *scr in [UIScreen screens]) {
        CGSize sb = scr.bounds.size;
        if (IsDuoPortraitUnfoldedCanvasSize(sb) || IsDuoLandscapeUnfoldedCanvasSize(sb)) {
            return YES;
        }
    }
#pragma clang diagnostic pop
    return NO;
}

// Defensive iOS 27.3 hardware/geometry gate: strictly requires Phone idiom AND either a known
// foldable phone model identifier (e.g. iPhone19,4) OR genuine Duo inner display geometry (~951x669pt).
// Keeps standard non-foldable iPhones (e.g. iPhone SE 3, iPhone 16 Pro) and ALL iPads 100% immune
// to the iOS 27.3 UIKit bug where UIHingeInteraction can fire callbacks on non-foldable iPhones.
static BOOL IsRealFoldableHardwareOrDuoGeometry(UIWindow *window) {
    if ([UIDevice currentDevice].userInterfaceIdiom != UIUserInterfaceIdiomPhone) {
        return NO;
    }
    if (IsKnownFoldablePhoneModel()) {
        return YES;
    }
    const CGSize ptSz = ResolveDuoActivePointSize(window, nullptr);
    if (IsDuoInnerDisplaySize(ptSz)) {
        return YES;
    }
    if (window) {
        UIView *rv = window.rootViewController ? window.rootViewController.view : window;
        if (rv && IsDuoInnerDisplaySize(rv.bounds.size)) {
            return YES;
        }
        if (IsDuoInnerDisplaySize(window.bounds.size)) {
            return YES;
        }
    }
    return ProbeFoldableDeviceFromActiveScenes();
}

// Runtime-safe query for iOS 27.1+ reserved division region (fold/hinge strip) in rootView coordinates.
// Always passes UIViewReservedRegionKind.divisionRegionKind object (NEVER an integer enum) inside @try/@catch.
// Returns NO on non-foldable devices or SDKs < iOS 27.1. Supports both non-zero strip rects and thin 0..1pt horizontal creases.
static BOOL QueryDuoFoldDivisionRectInViewWithCount(UIView *rootView, CGRect *outRect, NSUInteger *outCount) {
    if (outCount) *outCount = 0;
    if (!rootView || !outRect) return NO;
    @try {
        Class kindCls = NSClassFromString(@"UIViewReservedRegionKind");
        SEL divKindSel = NSSelectorFromString(@"divisionRegionKind");
        SEL regionsSel = NSSelectorFromString(@"reservedRegionsOfKind:");
        if (!kindCls || ![kindCls respondsToSelector:divKindSel] || ![rootView respondsToSelector:regionsSel]) {
            return NO;
        }
        id divKind = ((id (*)(id, SEL))objc_msgSend)((id)kindCls, divKindSel);
        if (!divKind) return NO;
        id regionsObj = ((id (*)(id, SEL, id))objc_msgSend)(rootView, regionsSel, divKind);
        if (![regionsObj isKindOfClass:[NSArray class]]) return NO;

        NSArray *regions = (NSArray *)regionsObj;
        if (outCount) *outCount = regions.count;
        SEL frameSel = NSSelectorFromString(@"frame");
        SEL rectSel  = NSSelectorFromString(@"rect");
        CGRect fallbackRect = CGRectZero;
        BOOL hasFallback = NO;
        const CGSize viewSz = rootView.bounds.size;

        for (id region in regions) {
            if (!region) continue;
            CGRect r = CGRectZero;
            BOOL gotRect = NO;
#if defined(__arm64__) || defined(__aarch64__)
            if ([region respondsToSelector:frameSel]) {
                r = ((CGRect (*)(id, SEL))objc_msgSend)(region, frameSel);
                gotRect = YES;
            } else if ([region respondsToSelector:rectSel]) {
                r = ((CGRect (*)(id, SEL))objc_msgSend)(region, rectSel);
                gotRect = YES;
            }
#else
            NSValue *val = nil;
            if ([region respondsToSelector:frameSel]) {
                val = [region valueForKey:@"frame"];
            } else if ([region respondsToSelector:rectSel]) {
                val = [region valueForKey:@"rect"];
            }
            if ([val isKindOfClass:[NSValue class]]) {
                r = [val CGRectValue];
                gotRect = YES;
            }
#endif
            if (!gotRect || CGRectIsNull(r) || CGRectIsInfinite(r) ||
                !std::isfinite(r.origin.x) || !std::isfinite(r.origin.y) ||
                !std::isfinite(r.size.width) || !std::isfinite(r.size.height)) {
                continue;
            }
            // Accept horizontal creases even when thickness is 0..1pt (zero-thickness hinge line across display width)
            const BOOL isThinHorizontalCrease =
                (r.size.width >= 100.0 && r.size.height >= 0.0 && r.size.height <= 4.0 &&
                 r.origin.y >= 80.0 && r.origin.y <= MAX(80.0, viewSz.height - 80.0));
            if (isThinHorizontalCrease) {
                const CGFloat midY = CGRectGetMidY(r);
                *outRect = CGRectMake(r.origin.x, midY - 6.0, r.size.width, 12.0);
                return YES;
            }
            const BOOL isThinVerticalCrease =
                (r.size.height >= 100.0 && r.size.width >= 0.0 && r.size.width <= 4.0 &&
                 r.origin.x >= 80.0 && r.origin.x <= MAX(80.0, viewSz.width - 80.0));
            if (isThinVerticalCrease) {
                if (!hasFallback) {
                    const CGFloat midX = CGRectGetMidX(r);
                    fallbackRect = CGRectMake(midX - 6.0, r.origin.y, 12.0, r.size.height);
                    hasFallback = YES;
                }
                continue;
            }
            if (CGRectIsEmpty(r) || r.size.width <= 1.0 || r.size.height <= 1.0) {
                continue;
            }
            if (r.size.width > r.size.height) {
                *outRect = r;
                return YES;
            }
            if (!hasFallback) {
                fallbackRect = r;
                hasFallback = YES;
            }
        }
        if (hasFallback) {
            *outRect = fallbackRect;
            return YES;
        }
        return NO;
    } @catch (NSException *ex) {
        char errMsg[224];
        std::snprintf(errMsg, sizeof(errMsg),
            "QueryDuoFoldDivisionRectInView caught NSException: %s (%s)",
            ex.name ? ex.name.UTF8String : "unknown",
            ex.reason ? ex.reason.UTF8String : "none");
        MarathonIOS_LogLine("DUO", errMsg);
        return NO;
    }
}

static BOOL QueryDuoFoldDivisionRectInView(UIView *rootView, CGRect *outRect) {
    return QueryDuoFoldDivisionRectInViewWithCount(rootView, outRect, nullptr);
}

// ============================================================================
// Direct Multi-Touch Tracking Slot (__weak UITouch* — zero zombie touch retention!)
// ============================================================================
@interface Sonic06TrackedTouchSlot : NSObject
@property (nonatomic, weak) UITouch *touch;
@property (nonatomic, assign) TouchRole role;
@property (nonatomic, weak) Sonic06PadButton *activeButton;
@property (nonatomic, assign) NSInteger quickPillId;
@property (nonatomic, assign) uint64_t lastSeenMs;
@property (nonatomic, assign) uint64_t lastMovedMs;
@property (nonatomic, assign) CGPoint lastPoint;
- (void)reset;
@end

@implementation Sonic06TrackedTouchSlot
- (void)reset {
    self.touch = nil;
    self.role = kRoleNone;
    self.activeButton = nil;
    self.quickPillId = 0;
    self.lastSeenMs = 0;
    self.lastMovedMs = 0;
    self.lastPoint = CGPointZero;
}
@end

// ============================================================================
// Main Virtual Controller Overlay View (Direct Multi-Touch Engine)
// ============================================================================
@interface MarathonTouchOverlayView : UIView
@property (nonatomic, strong) NSArray<Sonic06TrackedTouchSlot *> *touchSlots;
@property (nonatomic, strong) dispatch_source_t stickWatchdogTimer;
@property (nonatomic, assign) BOOL stickWatchdogArmed;
@property (nonatomic, strong) UIImpactFeedbackGenerator *lightTapHaptic;
@property (nonatomic, strong) UIImpactFeedbackGenerator *buttonTapHaptic;
@property (nonatomic, strong) UIImpactFeedbackGenerator *tvHeavyTapHaptic;
@property (nonatomic, strong) UIImpactFeedbackGenerator *tvRigidTapHaptic;
@property (nonatomic, assign) BOOL leftStickAtOuterRim;
@property (nonatomic, strong) CHHapticEngine *rumbleEngine;
@property (nonatomic, assign) BOOL rumbleReady;

@property (nonatomic, strong) Sonic06TVGamepadBackdropView *tvBackdropView;
@property (nonatomic, strong) UIView *controlsContainer;
@property (nonatomic, strong) Sonic06StickView *leftStickView;
@property (nonatomic, strong) Sonic06DPadView *dpadView;
@property (nonatomic, strong) UIView *cameraGhostRing;

@property (nonatomic, strong) Sonic06PadButton *btnA;
@property (nonatomic, strong) Sonic06PadButton *btnB;
@property (nonatomic, strong) Sonic06PadButton *btnX;
@property (nonatomic, strong) Sonic06PadButton *btnY;
@property (nonatomic, strong) Sonic06PadButton *btnLB;
@property (nonatomic, strong) Sonic06PadButton *btnRB;
@property (nonatomic, strong) Sonic06PadButton *btnLT;
@property (nonatomic, strong) Sonic06PadButton *btnRT;
@property (nonatomic, strong) Sonic06PadButton *btnBack;
@property (nonatomic, strong) Sonic06PadButton *btnStart;
@property (nonatomic, strong) NSArray<Sonic06PadButton *> *abxyButtons;
@property (nonatomic, strong) NSArray<Sonic06PadButton *> *otherButtons;
@property (nonatomic, strong) NSArray<Sonic06PadButton *> *allButtons;
@property (nonatomic, strong) Sonic06ContextRTButton *contextRTButton;
@property (nonatomic, assign) int contextRTMode;
@property (nonatomic, assign) uint32_t contextRTActorHash;
@property (nonatomic, assign) BOOL rtToggleActive;
@property (nonatomic, assign) uint32_t contextGaugeDepletedSeqAtLatch;

// Multifunction Clockwork Gear Button & Quick-HUD Drawer
@property (nonatomic, strong) Sonic06GearMenuButton *gearButton;
@property (nonatomic, strong) UIView *quickBarView;
@property (nonatomic, strong) Sonic06QuickBarPill *pillOpacity;
@property (nonatomic, strong) Sonic06QuickBarPill *pillHaptics;
@property (nonatomic, strong) Sonic06QuickBarPill *pillAutoFade;
@property (nonatomic, strong) Sonic06QuickBarPill *pillTVInput;
@property (nonatomic, strong) Sonic06TVModeButton *tvModeButton;
@property (nonatomic, strong) Sonic06TwoPlayersButton *twoPlayersButton;
@property (nonatomic, strong) Sonic06QuickBarPill *pillDiagLog;
@property (nonatomic, strong) NSArray<Sonic06QuickBarPill *> *quickPills;
@property (nonatomic, assign) BOOL diagLogRecording;
@property (nonatomic, assign) NSInteger diagLogSecondsLeft;
@property (nonatomic, strong) NSTimer *diagLogTimer;
@property (nonatomic, strong) UIWindow *logSharePresentationWindow;
@property (nonatomic, weak) UIWindow *logSharePreviousKeyWindow;

// Local 2-Player Multiplayer ("Abbina" / "Connesso" pill + QR Pairing Modal)
@property (nonatomic, strong) UIView *p2StatusPillView;
@property (nonatomic, strong) UIView *p2StatusDotView;
@property (nonatomic, strong) UILabel *p2StatusLabel;
@property (nonatomic, strong) UIView *p2PairingBackdropView;
@property (nonatomic, strong) UIView *p2PairingCardView;
@property (nonatomic, strong) UIView *p2QrFrameView;
@property (nonatomic, strong) UIImageView *p2QrImageView;
@property (nonatomic, strong) UILabel *p2CardTitleLabel;
@property (nonatomic, strong) UILabel *p2CardSubLabel;
@property (nonatomic, strong) UILabel *p2CardUrlLabel;
@property (nonatomic, strong) UILabel *p2CardCopyBtn;
@property (nonatomic, strong) UILabel *p2CardCloseBtn;
@property (nonatomic, assign) BOOL twoPlayerEnabled;
@property (nonatomic, assign) BOOL p2ServerRunning;
@property (nonatomic, assign) BOOL p2ClientConnected;
@property (nonatomic, assign) BOOL p2VideoStreaming;
@property (nonatomic, assign) BOOL p2PairingModalOpen;
@property (nonatomic, assign) BOOL p2ConnectedPillDismissed;
@property (nonatomic, copy) NSString *p2CurrentUrl;
@property (nonatomic, strong) NSTimer *p2ConnectedAutoHideTimer;

// Sleek Toast Banner (AirPlay/HDMI/2P feedback)
@property (nonatomic, strong) UILabel *toastLabel;
@property (nonatomic, strong) NSTimer *toastTimer;

// Crash-safe AirPlay / HDMI TV Mode state
@property (nonatomic, assign) BOOL tvGamepadMode;
@property (nonatomic, assign) BOOL wirelessCastTVMode;
@property (nonatomic, copy) NSString *wirelessCastDeviceName;
@property (nonatomic, assign) BOOL tvPhysicalControllerMode;
@property (nonatomic, assign) BOOL tvOledBlackoutActive;
@property (nonatomic, assign) NSInteger tvConnectedControllerCount;
@property (nonatomic, strong) UIView *tvOledBlackoutView;
@property (nonatomic, strong) NSTimer *tvOledBlackoutTimer;
@property (nonatomic, assign) BOOL tvDisplayAvailable;
@property (nonatomic, assign) BOOL tvHasCachedDisplayState;
@property (nonatomic, assign) BOOL tvModeSuspendedForBackground;
@property (nonatomic, assign) uint64_t tvResumeGeneration;
@property (nonatomic, strong) UIWindow *tvExternalWindow;
@property (nonatomic, strong) UIViewController *tvExternalRootVC;
@property (nonatomic, weak) UIWindow *tvPhoneWindow;
@property (nonatomic, weak) UIViewController *tvPhoneRootVC;
@property (nonatomic, strong) UIView *tvPhoneHostView;
@property (nonatomic, strong) UIView *tvMovedMetalView;
@property (nonatomic, weak) UIView *tvOriginalMetalSuperview;
@property (nonatomic, assign) BOOL tvMetalWasRootVCView;
@property (nonatomic, assign) BOOL tvOverlayWasInMetalView;
@property (nonatomic, assign) BOOL tvOriginalMetalUserInteraction;
@property (nonatomic, assign) CGRect tvOriginalMetalFrame;
@property (nonatomic, assign) UIViewAutoresizing tvOriginalMetalAutoresizing;
@property (nonatomic, assign) CGFloat tvOriginalMetalScale;
@property (nonatomic, strong) KronosExternalDisplayAccessoryVC *externalDisplayAccessoryVC;
@property (nonatomic, strong) UIWindow *externalDisplayAccessoryWindow;
@property (nonatomic, assign) BOOL pendingEnableTVMode;
@property (nonatomic, assign) uint64_t pendingEnableTVModeGeneration;

@property (nonatomic, assign) BOOL quickBarOpen;
@property (nonatomic, assign) BOOL gearOnlyControllerMode;
@property (nonatomic, assign) CGFloat preferredOpacity;
@property (nonatomic, assign) BOOL hapticsEnabled;
@property (nonatomic, assign) NSInteger autoFadeSeconds; // 0 = Off, 4 = 4s, 8 = 8s
@property (nonatomic, assign) BOOL isIdleFaded;
@property (nonatomic, strong) NSTimer *idleFadeTimer;

@property (nonatomic, assign) CGPoint leftStickOrigin;
@property (nonatomic, assign) CGPoint rightStickOrigin;
@property (nonatomic, assign) CGRect leftStickZone;
@property (nonatomic, assign) CGRect dpadHitZone;
@property (nonatomic, assign) CGRect abxyClusterZone;
@property (nonatomic, assign) CGRect rightCameraZone;
@property (nonatomic, assign) CGRect gearHitZone;
@property (nonatomic, assign) BOOL isCompactLayout;
@property (nonatomic, assign) BOOL isThumbArcLayout;
@property (nonatomic, assign) int activeTheme;
@property (nonatomic, assign) CGSize lastConfiguredBoundsSize;
@property (nonatomic, assign) CGSize lastSceneBoundsSize;

- (void)applyTheme:(int)theme animated:(BOOL)animated;
- (void)playRumbleHaptic:(float)intensity sharpness:(float)sharpness;
- (void)resetAllInputs;
- (void)updateFPSOverlayAnchor;
- (void)toggleQuickBarOpen:(BOOL)open animated:(BOOL)animated;
- (void)handleP2StateChangedRunning:(BOOL)running connected:(BOOL)connected url:(NSString *)url videoStreaming:(BOOL)streaming;
- (void)toggleTwoPlayerMode;
- (void)setP2PairingModalOpen:(BOOL)open animated:(BOOL)animated;
- (void)refreshP2StatusPillAnimated:(BOOL)animated;
- (void)updateP2FloatingFrames;
- (void)copyP2LinkToPasteboard;
- (void)wakeControlsAnimated:(BOOL)animated;
- (void)scheduleIdleFadeTimer;
- (void)showToast:(NSString *)message duration:(NSTimeInterval)seconds;
- (void)setContextualRTMode:(int)mode actorHash:(uint32_t)actorHash;
- (void)setRTToggleActive:(BOOL)active;
- (void)checkContextGaugeDepletionAutoUnlatch;
- (BOOL)hitContextRTButtonAtPoint:(CGPoint)pt;
- (void)refreshExternalDisplayAvailabilitySilent:(BOOL)silent;
- (void)enableTVMode;
- (void)disableTVModeWithNotify:(BOOL)notify;
- (void)setWirelessCastTVModeActive:(BOOL)active deviceName:(NSString *)deviceName;
- (void)toggleTVMode;
- (void)toggleDiagLogRecording;
- (void)finishDiagLogAndPresentShareSheet;
- (UIWindow *)findPrimaryApplicationWindowForPresentation;
- (void)teardownLogSharePresentationWindow;
- (void)presentDiagLogShareSheetForPath:(NSString *)filePath;
- (void)presentDiagLogShareSheetForPath:(NSString *)filePath attempt:(int)attempt;
// Runtime-safe iPhone Duo automatic Seated split-deck state (no-op on non-foldable devices & iPads)
@property (nonatomic, assign) BOOL duoSeatedModeActive;
@property (nonatomic, assign) BOOL duoPhysicalControllerActive;
@property (nonatomic, strong) id duoHingeInteraction;
@property (nonatomic, weak) UIView *duoHingeHostView;
@property (nonatomic, strong) NSTimer *duoDebounceTimer;
@property (nonatomic, assign) BOOL duoPendingTargetSeated;
@property (nonatomic, assign) BOOL duoPendingTargetValid;
@property (nonatomic, strong) UIView *duoSplitHostView;
@property (nonatomic, weak) UIView *duoMetalView;
@property (nonatomic, weak) UIView *duoOriginalMetalSuperview;
@property (nonatomic, weak) UIViewController *duoRootVC;
@property (nonatomic, assign) BOOL duoMetalWasRootVCView;
@property (nonatomic, assign) BOOL duoOverlayWasInMetalView;
@property (nonatomic, assign) CGRect duoOriginalMetalFrame;
@property (nonatomic, assign) UIViewAutoresizing duoOriginalMetalAutoresizing;
@property (nonatomic, strong) UIColor *duoOriginalHostBgColor;
@property (nonatomic, assign) CGRect duoLastRootBounds;
@property (nonatomic, assign) NSInteger duoLastInnerDisplayState; // -1 = unset, 0 = Folded (Landscape ONLY), 1 = Inner (Portrait + Landscape)
@property (nonatomic, assign) BOOL duoOrientationRefreshPending;
@property (nonatomic, strong) KronosSeatedChassisBackdropView *seatedChassisBackdropView;
@property (nonatomic, assign) BOOL layoutReentryGuard;
@property (nonatomic, assign) const char *pendingLayoutSource;

- (void)cancelTVOledBlackoutTimer;
- (void)scheduleTVOledBlackoutTimer;
- (void)wakeTVOledScreenAnimated:(BOOL)animated;
- (void)setTVPhysicalControllerMode:(BOOL)usePhysical animated:(BOOL)animated showToast:(BOOL)showToast;
- (void)syncDuoPortraitOrientationSupportOnWindow:(UIWindow *)window;
- (void)installDuoHingeObserverIfAvailableOnWindow:(UIWindow *)window;
- (void)ensureExternalDisplayAccessoryAttachedOnWindow:(UIWindow *)window;
- (BOOL)detectFoldableHardwareFromWindow:(UIWindow *)window;
- (BOOL)shouldEnableDuoSeatedModeForWindow:(UIWindow *)window;
- (void)handleDuoHingeUpdate:(id)update;
- (void)evaluateDuoSeatedModeWithDebounce:(BOOL)debounce;
- (void)applyDuoSeatedModeActive:(BOOL)active;
- (void)syncMetalDrawableSizeIfAspectDriftedForReason:(const char *)reason;
@end

static void ConfigureInstantTouchDelivery(UIWindow *keyWin, UIView *hostView);
static __weak MarathonTouchOverlayView *g_p2CallbackOverlay = nil;

static void OnMarathonP2StateChanged(bool serverRunning, bool p2Connected, const char *url, bool videoStreaming) {
    MarathonTouchOverlayView *overlay = g_p2CallbackOverlay;
    if (!overlay) return;
    NSString *urlStr = (url && url[0] != '\0') ? [NSString stringWithUTF8String:url] : nil;
    [overlay handleP2StateChangedRunning:(serverRunning ? YES : NO)
                               connected:(p2Connected ? YES : NO)
                                     url:urlStr
                          videoStreaming:(videoStreaming ? YES : NO)];
}

@implementation MarathonTouchOverlayView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor clearColor];
        self.multipleTouchEnabled = YES;
        self.exclusiveTouch = NO;
        self.layer.allowsGroupOpacity = NO;
        _activeTheme = g_currentTheme.load(std::memory_order_relaxed);
        _p2CurrentUrl = @"http://172.20.10.1:8765";
        _lastConfiguredBoundsSize = CGSizeZero;
        _duoLastInnerDisplayState = -1;
        _duoOrientationRefreshPending = NO;
        NSMutableArray<Sonic06TrackedTouchSlot *> *slotsArr = [NSMutableArray arrayWithCapacity:kMaxTrackedTouches];
        for (int i = 0; i < kMaxTrackedTouches; ++i) {
            [slotsArr addObject:[[Sonic06TrackedTouchSlot alloc] init]];
        }
        _touchSlots = [slotsArr copy];
        _stickWatchdogArmed = NO;

        [self loadSavedPreferences];
        [self setupHaptics];
        [self buildControls];
        [self applyTheme:_activeTheme animated:NO];
        [self refreshQuickBarLabels];
        [self observePhysicalControllers];
        // Keep KronosExternalDisplaySceneDelegate firmly retained against LTO / -dead_strip
        volatile Class retainedExtSceneDelegate = KronosForceLinkExternalDisplaySceneDelegate();
        (void)retainedExtSceneDelegate;
        [self observeExternalDisplayAndLifecycle];
        [self refreshExternalDisplayAvailabilitySilent:YES];
        // Catch AirPlay / HDMI external scenes & iOS 27 UISceneAccessory attachment right after cold launch
        __weak typeof(self) weakLaunchSelf = self;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.50 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
            [weakLaunchSelf ensureExternalDisplayAccessoryAttachedOnWindow:weakLaunchSelf.window];
            [weakLaunchSelf refreshExternalDisplayAvailabilitySilent:YES];
        });
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(1.50 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
            [weakLaunchSelf ensureExternalDisplayAccessoryAttachedOnWindow:weakLaunchSelf.window];
            [weakLaunchSelf refreshExternalDisplayAvailabilitySilent:YES];
        });

        // Register real-time callback from local 2P Wi-Fi/Hotspot server
        g_p2CallbackOverlay = self;
        MarathonIOS_P2SetStateCallback(&OnMarathonP2StateChanged);
        MarathonIOS_P2SetCharacterTheme(_activeTheme);
        _p2ServerRunning = MarathonIOS_P2IsServerRunning() ? YES : NO;
        _p2ClientConnected = MarathonIOS_P2IsConnected() ? YES : NO;
        _p2VideoStreaming = MarathonIOS_P2IsVideoStreaming() ? YES : NO;
        if (_p2ServerRunning || _p2ClientConnected) {
            char urlBuf[128] = {};
            MarathonIOS_P2GetURL(urlBuf, sizeof(urlBuf));
            if (urlBuf[0] != '\0') {
                _p2CurrentUrl = [NSString stringWithUTF8String:urlBuf];
            }
            _twoPlayerEnabled = YES;
            [self refreshP2StatusPillAnimated:NO];
        }

        // Keep root overlay alpha = 1.0 so hitTest: ALWAYS catches taps to wake faded controls!
        self.alpha = 1.0;
        self.controlsContainer.alpha = self.preferredOpacity;
        self.gearButton.alpha = self.preferredOpacity;
        [self scheduleIdleFadeTimer];
    }
    return self;
}

- (void)dealloc {
    if (g_p2CallbackOverlay == self) {
        g_p2CallbackOverlay = nil;
        MarathonIOS_P2SetStateCallback(nullptr);
    }
    [_idleFadeTimer invalidate];
    _idleFadeTimer = nil;
    [_toastTimer invalidate];
    _toastTimer = nil;
    [_p2ConnectedAutoHideTimer invalidate];
    _p2ConnectedAutoHideTimer = nil;
    [_tvOledBlackoutTimer invalidate];
    _tvOledBlackoutTimer = nil;
    [_diagLogTimer invalidate];
    _diagLogTimer = nil;
    [_duoDebounceTimer invalidate];
    _duoDebounceTimer = nil;
    if (_duoHingeInteraction && _duoHingeHostView) {
        SEL removeSel = NSSelectorFromString(@"removeInteraction:");
        if ([_duoHingeHostView respondsToSelector:removeSel]) {
            ((void (*)(id, SEL, id))objc_msgSend)(_duoHingeHostView, removeSel, _duoHingeInteraction);
        }
        _duoHingeInteraction = nil;
        _duoHingeHostView = nil;
    }
    if (_stickWatchdogTimer) {
        if (!_stickWatchdogArmed) {
            dispatch_resume(_stickWatchdogTimer);
        }
        dispatch_source_cancel(_stickWatchdogTimer);
        _stickWatchdogTimer = nil;
        _stickWatchdogArmed = NO;
    }
    if (_externalDisplayAccessoryVC) {
        [_externalDisplayAccessoryVC unregisterSceneAccessoryIfNeeded];
        if (_externalDisplayAccessoryVC.parentViewController) {
            [_externalDisplayAccessoryVC willMoveToParentViewController:nil];
            [_externalDisplayAccessoryVC.view removeFromSuperview];
            [_externalDisplayAccessoryVC removeFromParentViewController];
        }
        _externalDisplayAccessoryVC = nil;
    }
    [[NSNotificationCenter defaultCenter] removeObserver:self];
}

- (void)loadSavedPreferences {
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    if ([ud objectForKey:kPrefOverlayOpacity] != nil) {
        double savedOp = [ud doubleForKey:kPrefOverlayOpacity];
        self.preferredOpacity = static_cast<CGFloat>(std::fmax(0.25, std::fmin(1.0, savedOp)));
    } else {
        self.preferredOpacity = 0.80;
    }
    if ([ud objectForKey:kPrefHapticsEnabled] != nil) {
        self.hapticsEnabled = [ud boolForKey:kPrefHapticsEnabled];
    } else {
        self.hapticsEnabled = YES;
    }
    if ([ud objectForKey:kPrefAutoFadeSeconds] != nil) {
        NSInteger sec = [ud integerForKey:kPrefAutoFadeSeconds];
        self.autoFadeSeconds = (sec == 4 || sec == 8) ? sec : 0;
    } else {
        self.autoFadeSeconds = 4;
    }
}

- (void)setupHaptics {
    // Ultra-fast pre-warmed UIImpactFeedbackGenerators (0-allocation, zero XPC stall on button taps!)
    self.lightTapHaptic = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleLight];
    self.buttonTapHaptic = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleMedium];
    self.tvHeavyTapHaptic = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleHeavy];
    self.tvRigidTapHaptic = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleRigid];
    [self.lightTapHaptic prepare];
    [self.buttonTapHaptic prepare];
    [self.tvHeavyTapHaptic prepare];
    [self.tvRigidTapHaptic prepare];

    // CoreHaptics engine initialized and started strictly off the Main Thread (dedicated serial queue)
    if (![CHHapticEngine capabilitiesForHardware].supportsHaptics) return;
    __weak typeof(self) weakSelf = self;
    dispatch_async(GetIOSHapticsEngineQueue(), ^{
        NSError *err = nil;
        CHHapticEngine *engine = [[CHHapticEngine alloc] initAndReturnError:&err];
        if (err || !engine) return;
        // CRITICAL: playsHapticsOnly = YES prevents any conflict with AVAudioSession / CoreAudio game audio!
        engine.playsHapticsOnly = YES;
        engine.stoppedHandler = ^(CHHapticEngineStoppedReason reason) {
            (void)reason;
            MarathonTouchOverlayView *s = weakSelf;
            if (s) s.rumbleReady = NO;
        };
        engine.resetHandler = ^{
            dispatch_async(GetIOSHapticsEngineQueue(), ^{
                MarathonTouchOverlayView *s = weakSelf;
                if (!s || !s.rumbleEngine) return;
                [s.rumbleEngine startWithCompletionHandler:^(NSError *startErr) {
                    MarathonTouchOverlayView *s2 = weakSelf;
                    if (s2) s2.rumbleReady = (startErr == nil);
                }];
            });
        };
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        strongSelf.rumbleEngine = engine;
        [engine startWithCompletionHandler:^(NSError *startErr) {
            MarathonTouchOverlayView *s2 = weakSelf;
            if (s2) s2.rumbleReady = (startErr == nil);
        }];
    });
}

- (void)triggerFastTapHaptic:(BOOL)isPrimaryFaceButton {
    if (!self.hapticsEnabled) return;
    const uint64_t nowMs = TouchMonotonicNowMs();
    const uint64_t minIntervalMs = self.tvGamepadMode ? 16 : 28;
    uint64_t last = g_lastTapHapticMs.load(std::memory_order_relaxed);
    if (nowMs - last < minIntervalMs) return;
    if (!g_lastTapHapticMs.compare_exchange_strong(last, nowMs, std::memory_order_relaxed)) return;

    if (self.tvGamepadMode) {
        // Eyes-free TV Mode: unmistakable Heavy/Rigid Taptic feedback so thumbs feel every button without looking
        if (isPrimaryFaceButton) {
            [self.tvHeavyTapHaptic impactOccurredWithIntensity:1.0];
            [self.tvHeavyTapHaptic prepare];
        } else {
            [self.tvRigidTapHaptic impactOccurredWithIntensity:0.95];
            [self.tvRigidTapHaptic prepare];
        }
        return;
    }

    if (isPrimaryFaceButton) {
        [self.buttonTapHaptic impactOccurredWithIntensity:0.54];
    } else {
        [self.lightTapHaptic impactOccurredWithIntensity:0.42];
    }
}

- (void)triggerTVTactileDetentWithIntensity:(CGFloat)intensity {
    if (!self.hapticsEnabled || !self.tvGamepadMode) return;
    const uint64_t nowMs = TouchMonotonicNowMs();
    uint64_t last = g_lastTapHapticMs.load(std::memory_order_relaxed);
    if (nowMs - last < 16) return;
    if (!g_lastTapHapticMs.compare_exchange_strong(last, nowMs, std::memory_order_relaxed)) return;
    [self.tvRigidTapHaptic impactOccurredWithIntensity:intensity];
    [self.tvRigidTapHaptic prepare];
}

- (void)playRumbleHaptic:(float)intensity sharpness:(float)sharpness {
    if (!self.hapticsEnabled || !self.rumbleEngine || !self.rumbleReady) return;
    CHHapticEngine *engine = self.rumbleEngine;
    const float finalIntensity = self.tvGamepadMode ? std::fmin(1.0f, intensity * 1.25f) : intensity;
    dispatch_async(GetIOSHapticsEngineQueue(), ^{
        CHHapticEventParameter *pInt = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:finalIntensity];
        CHHapticEventParameter *pSharp = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:sharpness];
        CHHapticEvent *ev = [[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticTransient parameters:@[pInt, pSharp] relativeTime:0];
        NSError *err = nil;
        CHHapticPattern *pat = [[CHHapticPattern alloc] initWithEvents:@[ev] parameters:@[] error:&err];
        if (err || !pat) return;
        id<CHHapticPatternPlayer> player = [engine createPlayerWithPattern:pat error:&err];
        if (!err && player) {
            [player startAtTime:CHHapticTimeImmediate error:nil];
        }
    });
}

- (Sonic06PadButton *)makeButton:(NSString *)title tag:(NSInteger)tag fontSize:(CGFloat)fontSize pill:(BOOL)pill abxy:(BOOL)isABXY xboxDot:(UIColor *)dotColor {
    Sonic06PadButton *btn = [[Sonic06PadButton alloc] initWithFrame:CGRectZero];
    btn.padTag = tag;
    btn.isPillStyle = pill;
    btn.isABXY = isABXY;
    btn.xboxDotColor = dotColor;
    btn.titleLabel.text = title;
    btn.titleLabel.font = [UIFont systemFontOfSize:fontSize weight:UIFontWeightHeavy];
    [self.controlsContainer addSubview:btn];
    return btn;
}

- (Sonic06QuickBarPill *)makeQuickPillWithId:(NSInteger)pillId {
    Sonic06QuickBarPill *pill = [[Sonic06QuickBarPill alloc] initWithFrame:CGRectZero];
    pill.pillId = pillId;
    [self.quickBarView addSubview:pill];
    return pill;
}

- (void)buildControls {
    // Dedicated full-screen controller backdrop (hidden until TV Mode is active!)
    self.tvBackdropView = [[Sonic06TVGamepadBackdropView alloc] initWithFrame:self.bounds];
    self.tvBackdropView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.tvBackdropView.hidden = YES;
    self.tvBackdropView.alpha = 0.0;
    [self addSubview:self.tvBackdropView];

    // Container for all opacity-managed & auto-fading virtual controller visuals
    self.controlsContainer = [[UIView alloc] initWithFrame:self.bounds];
    self.controlsContainer.userInteractionEnabled = NO;
    self.controlsContainer.backgroundColor = [UIColor clearColor];
    self.controlsContainer.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.controlsContainer.layer.allowsGroupOpacity = NO;
    [self addSubview:self.controlsContainer];

    self.leftStickView = [[Sonic06StickView alloc] initWithFrame:CGRectZero];
    [self.controlsContainer addSubview:self.leftStickView];

    self.dpadView = [[Sonic06DPadView alloc] initWithFrame:CGRectZero];
    [self.controlsContainer addSubview:self.dpadView];

    self.cameraGhostRing = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 52, 52)];
    self.cameraGhostRing.userInteractionEnabled = NO;
    self.cameraGhostRing.layer.cornerRadius = 26;
    self.cameraGhostRing.layer.borderWidth = 1.6;
    self.cameraGhostRing.backgroundColor = [UIColor clearColor];
    self.cameraGhostRing.alpha = 0.0;
    self.cameraGhostRing.hidden = YES;
    [self.controlsContainer addSubview:self.cameraGhostRing];

    self.btnA = [self makeButton:@"A" tag:kBtnA fontSize:18 pill:NO abxy:YES xboxDot:[UIColor colorWithRed:0.22 green:0.88 blue:0.38 alpha:0.95]];
    self.btnB = [self makeButton:@"B" tag:kBtnB fontSize:18 pill:NO abxy:YES xboxDot:[UIColor colorWithRed:0.98 green:0.26 blue:0.26 alpha:0.95]];
    self.btnX = [self makeButton:@"X" tag:kBtnX fontSize:18 pill:NO abxy:YES xboxDot:[UIColor colorWithRed:0.22 green:0.62 blue:1.00 alpha:0.95]];
    self.btnY = [self makeButton:@"Y" tag:kBtnY fontSize:18 pill:NO abxy:YES xboxDot:[UIColor colorWithRed:1.00 green:0.82 blue:0.18 alpha:0.95]];

    self.btnLB = [self makeButton:@"LB" tag:kBtnLB fontSize:13 pill:YES abxy:NO xboxDot:nil];
    self.btnLT = [self makeButton:@"LT" tag:kTagLT fontSize:13 pill:YES abxy:NO xboxDot:nil];
    self.btnRB = [self makeButton:@"RB" tag:kBtnRB fontSize:13 pill:YES abxy:NO xboxDot:nil];
    self.btnRT = [self makeButton:@"RT" tag:kTagRT fontSize:13 pill:YES abxy:NO xboxDot:nil];

    self.btnBack  = [self makeButton:@"BACK"  tag:kBtnBack  fontSize:11 pill:YES abxy:NO xboxDot:nil];
    self.btnStart = [self makeButton:@"START" tag:kBtnStart fontSize:11 pill:YES abxy:NO xboxDot:nil];

    self.abxyButtons = @[ self.btnA, self.btnB, self.btnX, self.btnY ];
    self.otherButtons = @[ self.btnLB, self.btnLT, self.btnRB, self.btnRT, self.btnBack, self.btnStart ];
    self.allButtons = @[
        self.btnA, self.btnB, self.btnX, self.btnY,
        self.btnLB, self.btnLT, self.btnRB, self.btnRT,
        self.btnBack, self.btnStart
    ];

    // Minimal Contextual RT Toggle Button (Silver Psychokinesis / Solaris 7 Emeralds / Elise Flame Shield)
    // Mounted in controlsContainer right beside Y & B so it inherits opacity, idle auto-fade & Duo/TV visibility!
    self.contextRTButton = [[Sonic06ContextRTButton alloc] initWithFrame:CGRectZero];
    self.contextRTMode = MARATHON_CTX_RT_NONE;
    self.contextRTActorHash = 0u;
    self.rtToggleActive = NO;
    self.contextGaugeDepletedSeqAtLatch = 0u;
    [self.controlsContainer addSubview:self.contextRTButton];

    // Pure #000000 OLED Blackout Curtain for TV Mode Physical Controller battery saving (4s auto-sleep)
    self.tvOledBlackoutView = [[UIView alloc] initWithFrame:self.bounds];
    self.tvOledBlackoutView.userInteractionEnabled = NO;
    self.tvOledBlackoutView.backgroundColor = [UIColor blackColor];
    self.tvOledBlackoutView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.tvOledBlackoutView.alpha = 0.0;
    self.tvOledBlackoutView.hidden = YES;
    [self addSubview:self.tvOledBlackoutView];

    // Top-Center Multifunction Clockwork Gear Button (mounted on self so it stays wakeable over OLED black in TV Physical Controller mode)
    self.gearButton = [[Sonic06GearMenuButton alloc] initWithFrame:CGRectZero];
    [self addSubview:self.gearButton];

    // Quick-HUD Drawer mounted directly on self (expands cleanly BELOW the Gear Button!)
    self.quickBarView = [[UIView alloc] initWithFrame:CGRectZero];
    self.quickBarView.userInteractionEnabled = NO;
    self.quickBarView.backgroundColor = [UIColor colorWithRed:0.05 green:0.06 blue:0.10 alpha:0.88];
    self.quickBarView.layer.borderWidth = 1.4;
    self.quickBarView.layer.shadowRadius = 10.0;
    self.quickBarView.layer.shadowOpacity = 0.45;
    self.quickBarView.layer.shadowOffset = CGSizeZero;
    self.quickBarView.alpha = 0.0;
    self.quickBarView.hidden = YES;
    [self addSubview:self.quickBarView];

    self.pillOpacity  = [self makeQuickPillWithId:kQuickPillOpacity];
    self.pillHaptics  = [self makeQuickPillWithId:kQuickPillHaptics];
    self.pillAutoFade = [self makeQuickPillWithId:kQuickPillAutoFade];
    self.pillTVInput  = [self makeQuickPillWithId:kQuickPillTVInput];
    self.quickPills = @[ self.pillOpacity, self.pillHaptics, self.pillAutoFade, self.pillTVInput ];

    self.tvModeButton = [[Sonic06TVModeButton alloc] initWithFrame:CGRectZero];
    [self.quickBarView addSubview:self.tvModeButton];

    self.twoPlayersButton = [[Sonic06TwoPlayersButton alloc] initWithFrame:CGRectZero];
    [self.quickBarView addSubview:self.twoPlayersButton];

    self.pillDiagLog = [self makeQuickPillWithId:kQuickPillDiagLog];
    self.pillDiagLog.showsStatusDot = YES;
    self.pillDiagLog.titleLabel.font = [UIFont systemFontOfSize:11.5 weight:UIFontWeightBold];

    // Floating 2P Pairing / Connected Pill ("Abbina" / "Connesso") below Quick-HUD
    self.p2StatusPillView = [[UIView alloc] initWithFrame:CGRectZero];
    self.p2StatusPillView.userInteractionEnabled = NO;
    self.p2StatusPillView.backgroundColor = [UIColor colorWithRed:0.06 green:0.08 blue:0.14 alpha:0.94];
    self.p2StatusPillView.layer.borderWidth = 1.4;
    self.p2StatusPillView.layer.masksToBounds = YES;
    self.p2StatusPillView.alpha = 0.0;
    self.p2StatusPillView.hidden = YES;
    [self addSubview:self.p2StatusPillView];

    self.p2StatusDotView = [[UIView alloc] initWithFrame:CGRectZero];
    self.p2StatusDotView.userInteractionEnabled = NO;
    self.p2StatusDotView.layer.cornerRadius = 4.0;
    [self.p2StatusPillView addSubview:self.p2StatusDotView];

    self.p2StatusLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2StatusLabel.userInteractionEnabled = NO;
    self.p2StatusLabel.font = [UIFont systemFontOfSize:11.5 weight:UIFontWeightHeavy];
    self.p2StatusLabel.textColor = [UIColor whiteColor];
    self.p2StatusLabel.textAlignment = NSTextAlignmentCenter;
    self.p2StatusLabel.adjustsFontSizeToFitWidth = YES;
    self.p2StatusLabel.minimumScaleFactor = 0.78;
    [self.p2StatusPillView addSubview:self.p2StatusLabel];

    // Sleek Character-Themed QR Pairing Modal (Scan QR / Copy Link / Close)
    self.p2PairingBackdropView = [[UIView alloc] initWithFrame:CGRectZero];
    self.p2PairingBackdropView.userInteractionEnabled = NO;
    self.p2PairingBackdropView.backgroundColor = [UIColor colorWithWhite:0.0 alpha:0.56];
    self.p2PairingBackdropView.alpha = 0.0;
    self.p2PairingBackdropView.hidden = YES;
    [self addSubview:self.p2PairingBackdropView];

    self.p2PairingCardView = [[UIView alloc] initWithFrame:CGRectZero];
    self.p2PairingCardView.userInteractionEnabled = NO;
    self.p2PairingCardView.backgroundColor = [UIColor colorWithRed:0.05 green:0.07 blue:0.13 alpha:0.96];
    self.p2PairingCardView.layer.cornerRadius = 18.0;
    self.p2PairingCardView.layer.borderWidth = 1.6;
    self.p2PairingCardView.layer.shadowRadius = 18.0;
    self.p2PairingCardView.layer.shadowOpacity = 0.55;
    self.p2PairingCardView.layer.shadowOffset = CGSizeMake(0.0, 6.0);
    [self.p2PairingBackdropView addSubview:self.p2PairingCardView];

    self.p2QrFrameView = [[UIView alloc] initWithFrame:CGRectZero];
    self.p2QrFrameView.userInteractionEnabled = NO;
    self.p2QrFrameView.backgroundColor = [UIColor whiteColor];
    self.p2QrFrameView.layer.cornerRadius = 12.0;
    self.p2QrFrameView.layer.masksToBounds = YES;
    [self.p2PairingCardView addSubview:self.p2QrFrameView];

    self.p2QrImageView = [[UIImageView alloc] initWithFrame:CGRectZero];
    self.p2QrImageView.userInteractionEnabled = NO;
    self.p2QrImageView.contentMode = UIViewContentModeScaleAspectFit;
    [self.p2QrFrameView addSubview:self.p2QrImageView];

    self.p2CardTitleLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2CardTitleLabel.userInteractionEnabled = NO;
    self.p2CardTitleLabel.text = MarathonIOSLocalizedString(@"p2_title_pairing");
    self.p2CardTitleLabel.font = [UIFont systemFontOfSize:13.0 weight:UIFontWeightHeavy];
    self.p2CardTitleLabel.textColor = [UIColor whiteColor];
    self.p2CardTitleLabel.adjustsFontSizeToFitWidth = YES;
    self.p2CardTitleLabel.minimumScaleFactor = 0.78;
    [self.p2PairingCardView addSubview:self.p2CardTitleLabel];

    self.p2CardSubLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2CardSubLabel.userInteractionEnabled = NO;
    self.p2CardSubLabel.text = MarathonIOSLocalizedString(@"p2_subtitle");
    self.p2CardSubLabel.font = [UIFont systemFontOfSize:10.5 weight:UIFontWeightMedium];
    self.p2CardSubLabel.textColor = [UIColor colorWithRed:0.78 green:0.84 blue:0.94 alpha:1.0];
    self.p2CardSubLabel.numberOfLines = 3;
    [self.p2PairingCardView addSubview:self.p2CardSubLabel];

    self.p2CardUrlLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2CardUrlLabel.userInteractionEnabled = NO;
    self.p2CardUrlLabel.text = @"http://172.20.10.1:8765";
    self.p2CardUrlLabel.font = [UIFont monospacedSystemFontOfSize:11.5 weight:UIFontWeightBold];
    self.p2CardUrlLabel.textColor = [UIColor colorWithRed:1.0 green:0.86 blue:0.38 alpha:1.0];
    self.p2CardUrlLabel.backgroundColor = [UIColor colorWithRed:0.02 green:0.03 blue:0.06 alpha:0.95];
    self.p2CardUrlLabel.textAlignment = NSTextAlignmentCenter;
    self.p2CardUrlLabel.layer.cornerRadius = 8.0;
    self.p2CardUrlLabel.layer.masksToBounds = YES;
    self.p2CardUrlLabel.layer.borderWidth = 1.0;
    self.p2CardUrlLabel.layer.borderColor = [UIColor colorWithWhite:1.0 alpha:0.16].CGColor;
    self.p2CardUrlLabel.adjustsFontSizeToFitWidth = YES;
    self.p2CardUrlLabel.minimumScaleFactor = 0.72;
    [self.p2PairingCardView addSubview:self.p2CardUrlLabel];

    self.p2CardCopyBtn = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2CardCopyBtn.userInteractionEnabled = NO;
    self.p2CardCopyBtn.text = MarathonIOSLocalizedString(@"p2_copy_link");
    self.p2CardCopyBtn.font = [UIFont systemFontOfSize:11.5 weight:UIFontWeightBold];
    self.p2CardCopyBtn.textColor = [UIColor whiteColor];
    self.p2CardCopyBtn.textAlignment = NSTextAlignmentCenter;
    self.p2CardCopyBtn.layer.cornerRadius = 9.0;
    self.p2CardCopyBtn.layer.masksToBounds = YES;
    [self.p2PairingCardView addSubview:self.p2CardCopyBtn];

    self.p2CardCloseBtn = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2CardCloseBtn.userInteractionEnabled = NO;
    self.p2CardCloseBtn.text = MarathonIOSLocalizedString(@"p2_close");
    self.p2CardCloseBtn.font = [UIFont systemFontOfSize:11.5 weight:UIFontWeightSemibold];
    self.p2CardCloseBtn.textColor = [UIColor colorWithWhite:0.92 alpha:1.0];
    self.p2CardCloseBtn.textAlignment = NSTextAlignmentCenter;
    self.p2CardCloseBtn.backgroundColor = [UIColor colorWithWhite:1.0 alpha:0.13];
    self.p2CardCloseBtn.layer.cornerRadius = 9.0;
    self.p2CardCloseBtn.layer.masksToBounds = YES;
    [self.p2PairingCardView addSubview:self.p2CardCloseBtn];

    // Sleek Toast Pill Banner (AirPlay / HDMI / Audio / 2P feedback)
    self.toastLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    self.toastLabel.textAlignment = NSTextAlignmentCenter;
    self.toastLabel.font = [UIFont monospacedSystemFontOfSize:12.0 weight:UIFontWeightSemibold];
    self.toastLabel.textColor = [UIColor colorWithWhite:0.98 alpha:1.0];
    self.toastLabel.backgroundColor = [UIColor colorWithRed:0.05 green:0.06 blue:0.10 alpha:0.92];
    self.toastLabel.layer.borderWidth = 1.25;
    self.toastLabel.layer.masksToBounds = YES;
    self.toastLabel.numberOfLines = 1;
    self.toastLabel.adjustsFontSizeToFitWidth = YES;
    self.toastLabel.minimumScaleFactor = 0.72;
    self.toastLabel.userInteractionEnabled = NO;
    self.toastLabel.alpha = 0.0;
    self.toastLabel.hidden = YES;
    [self addSubview:self.toastLabel];

    const int initCtxMode = g_contextRTMode.load(std::memory_order_acquire);
    const uint32_t initCtxHash = g_contextRTActorHash.load(std::memory_order_acquire);
    if (initCtxMode != MARATHON_CTX_RT_NONE) {
        [self setContextualRTMode:initCtxMode actorHash:initCtxHash];
    }
}

- (void)applyTheme:(int)theme animated:(BOOL)animated {
    self.activeTheme = theme;
    UIColor *primary = nil, *secondary = nil, *fill = nil, *knobFill = nil, *label = nil, *pressedFill = nil;
    GetPaletteForTheme(theme, &primary, &secondary, &fill, &knobFill, &label, &pressedFill);

    UIColor *barBg = nil;
    switch (theme) {
        case MARATHON_THEME_SHADOW:
            barBg = [UIColor colorWithRed:0.07 green:0.03 blue:0.05 alpha:0.90];
            break;
        case MARATHON_THEME_SILVER:
            barBg = [UIColor colorWithRed:0.05 green:0.14 blue:0.20 alpha:0.88];
            break;
        case MARATHON_THEME_SONIC:
        default:
            barBg = [UIColor colorWithRed:0.04 green:0.08 blue:0.18 alpha:0.90];
            break;
    }

    void (^applyBlock)(void) = ^{
        [self.leftStickView applyThemePrimary:primary secondary:secondary fill:fill knobFill:knobFill];
        [self.dpadView applyThemePrimary:primary secondary:secondary fill:fill];
        self.cameraGhostRing.layer.borderColor = [primary colorWithAlphaComponent:0.72].CGColor;
        for (Sonic06PadButton *btn in self.allButtons) {
            [btn applyThemePrimary:primary secondary:secondary fill:fill pressedFill:pressedFill labelColor:label];
        }
        [self.tvBackdropView applyTheme:theme];
        if (self.seatedChassisBackdropView && !self.seatedChassisBackdropView.hidden) {
            [self.seatedChassisBackdropView applyTheme:theme];
        }
        [self.gearButton applyTheme:theme];
        self.quickBarView.backgroundColor = barBg;
        self.quickBarView.layer.borderColor = [primary colorWithAlphaComponent:0.86].CGColor;
        self.quickBarView.layer.shadowColor = primary.CGColor;
        for (Sonic06QuickBarPill *pill in self.quickPills) {
            [pill applyThemePrimary:primary secondary:secondary];
        }
        [self.pillDiagLog applyThemePrimary:primary secondary:secondary];
        [self.tvModeButton applyThemePrimary:primary secondary:secondary];
        [self.twoPlayersButton applyThemePrimary:primary secondary:secondary];
        self.p2PairingCardView.backgroundColor = [barBg colorWithAlphaComponent:0.97];
        self.p2PairingCardView.layer.borderColor = [primary colorWithAlphaComponent:0.90].CGColor;
        self.p2PairingCardView.layer.shadowColor = primary.CGColor;
        self.p2CardCopyBtn.backgroundColor = [primary colorWithAlphaComponent:0.92];
        self.toastLabel.backgroundColor = barBg;
        self.toastLabel.layer.borderColor = [primary colorWithAlphaComponent:0.90].CGColor;
    };

    if (animated) {
        [UIView animateWithDuration:0.35 animations:applyBlock];
    } else {
        applyBlock();
    }
}

- (void)refreshQuickBarLabels {
    int pct = static_cast<int>(std::lround(self.preferredOpacity * 100.0));

    // In TV Mode or Duo Seated Mode hide Opacity & Auto-Fade pills (dedicated opaque controller deck)
    self.pillOpacity.hidden  = self.tvGamepadMode;
    self.pillAutoFade.hidden = self.tvGamepadMode;
    if (self.duoSeatedModeActive) {
        self.pillOpacity.hidden  = YES;
        self.pillAutoFade.hidden = YES;
    }
    self.pillTVInput.hidden  = !self.tvGamepadMode;

    self.pillOpacity.titleLabel.text = [NSString stringWithFormat:MarathonIOSLocalizedString(@"opacity_fmt"), pct];
    self.pillOpacity.activeHighlight = (pct >= 75);

    self.pillHaptics.titleLabel.text = self.hapticsEnabled
        ? MarathonIOSLocalizedString(@"haptics_on")
        : MarathonIOSLocalizedString(@"haptics_off");
    self.pillHaptics.activeHighlight = self.hapticsEnabled;

    if (self.autoFadeSeconds > 0) {
        self.pillAutoFade.titleLabel.text = [NSString stringWithFormat:MarathonIOSLocalizedString(@"fade_fmt"), (long)self.autoFadeSeconds];
        self.pillAutoFade.activeHighlight = YES;
    } else {
        self.pillAutoFade.titleLabel.text = MarathonIOSLocalizedString(@"fade_off");
        self.pillAutoFade.activeHighlight = NO;
    }

    self.pillTVInput.titleLabel.text = self.tvPhysicalControllerMode
        ? MarathonIOSLocalizedString(@"tv_input_controller")
        : MarathonIOSLocalizedString(@"tv_input_virtual");
    self.pillTVInput.activeHighlight = self.tvPhysicalControllerMode;

    self.tvModeButton.available = self.tvDisplayAvailable;
    self.tvModeButton.active = self.tvGamepadMode;

    self.twoPlayersButton.active = self.twoPlayerEnabled;
    self.twoPlayersButton.connected = self.p2ClientConnected;

    if (self.diagLogRecording) {
        NSInteger secs = MAX(1, self.diagLogSecondsLeft);
        self.pillDiagLog.titleLabel.text = [NSString stringWithFormat:MarathonIOSLocalizedString(@"diag_log_rec_fmt"), (long)secs];
        self.pillDiagLog.recordingAccent = YES;
        self.pillDiagLog.activeHighlight = YES;
    } else {
        self.pillDiagLog.titleLabel.text = MarathonIOSLocalizedString(@"diag_log_idle");
        self.pillDiagLog.recordingAccent = NO;
        self.pillDiagLog.activeHighlight = NO;
    }
}

- (void)updateToastFrame {
    CGFloat w = self.bounds.size.width;
    if (w <= 0.0) return;
    CGSize fit = [self.toastLabel sizeThatFits:CGSizeMake(w - 48.0, 32.0)];
    CGFloat toastW = MIN(w - 32.0, MAX(180.0, fit.width + 26.0));
    CGFloat toastH = self.isCompactLayout ? 30.0 : 34.0;
    CGFloat toastX = (w - toastW) * 0.5;
    CGFloat toastY = (self.quickBarOpen && !self.quickBarView.hidden)
        ? (CGRectGetMaxY(self.quickBarView.frame) + 10.0)
        : (CGRectGetMaxY(self.gearButton.frame) + 12.0);
    if (!self.p2StatusPillView.hidden && self.p2StatusPillView.alpha > 0.25) {
        toastY = MAX(toastY, CGRectGetMaxY(self.p2StatusPillView.frame) + 8.0);
    }
    self.toastLabel.frame = CGRectMake(toastX, toastY, toastW, toastH);
    self.toastLabel.layer.cornerRadius = toastH * 0.5;
}

- (void)showToast:(NSString *)message duration:(NSTimeInterval)seconds {
    if (message.length == 0) return;
    [self.toastTimer invalidate];
    self.toastTimer = nil;

    self.toastLabel.text = [NSString stringWithFormat:@"  %@  ", message];
    self.toastLabel.hidden = NO;
    [self updateToastFrame];
    [self bringSubviewToFront:self.toastLabel];

    [UIView animateWithDuration:0.18 animations:^{
        self.toastLabel.alpha = 1.0;
    }];

    __weak typeof(self) weakSelf = self;
    self.toastTimer = [NSTimer scheduledTimerWithTimeInterval:seconds repeats:NO block:^(NSTimer * _Nonnull timer) {
        (void)timer;
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        [UIView animateWithDuration:0.25 animations:^{
            strongSelf.toastLabel.alpha = 0.0;
        } completion:^(BOOL finished) {
            (void)finished;
            if (strongSelf.toastLabel.alpha < 0.05) {
                strongSelf.toastLabel.hidden = YES;
            }
        }];
    }];
}

- (void)applyControlsOpacityAnimated:(BOOL)animated {
    if (self.tvGamepadMode && self.tvPhysicalControllerMode) {
        self.controlsContainer.hidden = YES;
        self.controlsContainer.alpha = 0.0;
        return;
    }
    if (self.duoSeatedModeActive && !self.tvGamepadMode) {
        [self.gearButton.layer removeAllAnimations];
        if (self.duoPhysicalControllerActive) {
            self.controlsContainer.hidden = YES;
            self.controlsContainer.alpha = 0.0;
        } else {
            self.controlsContainer.hidden = NO;
            self.controlsContainer.alpha = 1.0;
        }
        self.gearButton.hidden = NO;
        self.gearButton.alpha = 1.0;
        [self bringSubviewToFront:self.gearButton];
        [self bringSubviewToFront:self.quickBarView];
        return;
    }
    CGFloat activeAlpha = self.tvGamepadMode ? 1.0 : self.preferredOpacity;
    CGFloat targetAlpha = (self.isIdleFaded && !self.tvGamepadMode) ? 0.0 : activeAlpha;
    const BOOL gearOnly = self.gearOnlyControllerMode && !self.tvGamepadMode;
    if (gearOnly) {
        self.controlsContainer.hidden = YES;
        self.controlsContainer.alpha = 0.0;
    }
    if (targetAlpha >= 0.01) {
        if (!gearOnly) {
            self.controlsContainer.hidden = NO;
        }
        self.gearButton.hidden = NO;
    }
    NSTimeInterval dur = animated ? (targetAlpha < 0.01 ? 0.60 : 0.20) : 0.0;
    [UIView animateWithDuration:dur
                          delay:0.0
                        options:(UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionAllowUserInteraction)
                     animations:^{
        if (!gearOnly) {
            self.controlsContainer.alpha = targetAlpha;
        }
        self.gearButton.alpha = targetAlpha;
    } completion:^(BOOL finished) {
        if (finished && self.isIdleFaded && !self.tvGamepadMode && !self.duoSeatedModeActive &&
            ((gearOnly && self.gearButton.alpha < 0.01) || (!gearOnly && self.controlsContainer.alpha < 0.01))) {
            // Hiding the faded container/gear lets backboardd bypass UIKit compositing & enter Direct-to-Display scanout!
            self.controlsContainer.hidden = YES;
            self.gearButton.hidden = YES;
        }
    }];
}

- (BOOL)hasAnyActiveTouch {
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        Sonic06TrackedTouchSlot *slot = self.touchSlots[i];
        if (slot.role != kRoleNone && slot.touch != nil) return YES;
    }
    return NO;
}

- (void)scheduleIdleFadeTimer {
    [self.idleFadeTimer invalidate];
    self.idleFadeTimer = nil;

    if (self.tvGamepadMode || self.duoSeatedModeActive || self.autoFadeSeconds <= 0 || self.hidden || self.quickBarOpen || [self hasAnyActiveTouch]) {
        return;
    }

    __weak typeof(self) weakSelf = self;
    self.idleFadeTimer = [NSTimer scheduledTimerWithTimeInterval:static_cast<NSTimeInterval>(self.autoFadeSeconds)
                                                         repeats:NO
                                                           block:^(NSTimer * _Nonnull timer) {
        (void)timer;
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        if (strongSelf.tvGamepadMode || strongSelf.duoSeatedModeActive || strongSelf.autoFadeSeconds <= 0 || strongSelf.hidden || strongSelf.quickBarOpen || [strongSelf hasAnyActiveTouch]) {
            return;
        }
        strongSelf.isIdleFaded = YES;
        [strongSelf applyControlsOpacityAnimated:YES];
    }];
}

- (void)wakeControlsAnimated:(BOOL)animated {
    if (self.hidden) return;
    if ((self.tvGamepadMode && self.tvPhysicalControllerMode) ||
        (self.duoSeatedModeActive && self.duoPhysicalControllerActive)) {
        return;
    }
    [self.idleFadeTimer invalidate];
    self.idleFadeTimer = nil;

    const BOOL deckMode = self.tvGamepadMode || self.duoSeatedModeActive;
    CGFloat activeAlpha = deckMode ? 1.0 : self.preferredOpacity;
    const BOOL gearOnly = self.gearOnlyControllerMode && !deckMode;
    const BOOL gearFaded = (self.gearButton.hidden || self.gearButton.alpha < activeAlpha - 0.03);
    BOOL wasFaded = self.isIdleFaded || gearFaded ||
        (!gearOnly && (self.controlsContainer.hidden || self.controlsContainer.alpha < activeAlpha - 0.03));
    self.isIdleFaded = NO;
    if (wasFaded) {
        [self applyControlsOpacityAnimated:animated];
    }
    if (!deckMode && !self.quickBarOpen && ![self hasAnyActiveTouch]) {
        [self scheduleIdleFadeTimer];
    }
}

- (void)cancelTVOledBlackoutTimer {
    [self.tvOledBlackoutTimer invalidate];
    self.tvOledBlackoutTimer = nil;
}

- (void)scheduleTVOledBlackoutTimer {
    [self cancelTVOledBlackoutTimer];
    if (!self.tvGamepadMode || !self.tvPhysicalControllerMode || self.quickBarOpen || self.p2PairingModalOpen ||
        g_wirelessCastModalOpen.load(std::memory_order_acquire)) {
        return;
    }
    __weak typeof(self) weakSelf = self;
    self.tvOledBlackoutTimer = [NSTimer scheduledTimerWithTimeInterval:kTVOledBlackoutDelaySeconds
                                                               repeats:NO
                                                                 block:^(NSTimer * _Nonnull timer) {
        (void)timer;
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        strongSelf.tvOledBlackoutTimer = nil;
        if (!strongSelf.tvGamepadMode || !strongSelf.tvPhysicalControllerMode ||
            strongSelf.quickBarOpen || strongSelf.p2PairingModalOpen ||
            g_wirelessCastModalOpen.load(std::memory_order_acquire)) {
            return;
        }
        strongSelf.tvOledBlackoutActive = YES;
        strongSelf.tvOledBlackoutView.hidden = NO;
        strongSelf.tvOledBlackoutView.alpha = 1.0;
        [UIView animateWithDuration:0.55
                              delay:0.0
                            options:(UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionCurveEaseOut)
                         animations:^{
            strongSelf.gearButton.alpha = 0.0;
            strongSelf.p2StatusPillView.alpha = 0.0;
            strongSelf.toastLabel.alpha = 0.0;
            strongSelf.tvBackdropView.alpha = 0.0;
        } completion:^(BOOL finished) {
            if (finished && strongSelf.tvOledBlackoutActive &&
                strongSelf.tvGamepadMode && strongSelf.tvPhysicalControllerMode) {
                strongSelf.gearButton.hidden = YES;
                strongSelf.toastLabel.hidden = YES;
                strongSelf.tvBackdropView.hidden = YES;
            }
        }];
    }];
}

- (void)wakeTVOledScreenAnimated:(BOOL)animated {
    if (!self.tvGamepadMode || !self.tvPhysicalControllerMode) return;
    [self cancelTVOledBlackoutTimer];
    self.tvOledBlackoutActive = NO;
    self.tvOledBlackoutView.hidden = NO;
    self.tvOledBlackoutView.alpha = 1.0;
    self.gearButton.hidden = NO;
    [self bringSubviewToFront:self.gearButton];
    [self bringSubviewToFront:self.quickBarView];
    if (self.twoPlayerEnabled) {
        [self bringSubviewToFront:self.p2StatusPillView];
    }
    if (self.p2PairingModalOpen) {
        [self bringSubviewToFront:self.p2PairingBackdropView];
    }
    [self bringSubviewToFront:self.toastLabel];
    NSTimeInterval dur = animated ? 0.22 : 0.0;
    [UIView animateWithDuration:dur
                          delay:0.0
                        options:(UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionAllowUserInteraction)
                     animations:^{
        self.gearButton.alpha = 1.0;
    } completion:nil];
    if (self.twoPlayerEnabled) {
        [self refreshP2StatusPillAnimated:animated];
    }
    [self scheduleTVOledBlackoutTimer];
}

- (void)setTVPhysicalControllerMode:(BOOL)usePhysical animated:(BOOL)animated showToast:(BOOL)showToast {
    if (!self.tvGamepadMode) return;
    EnableBackgroundControllerMonitoring();
    MarathonIOS_RefreshConnectedInputHardware();
    const int physCount = g_physicalControllerCount.load(std::memory_order_acquire);
    if (usePhysical && physCount <= 0) {
        if (showToast) {
            [self showToast:MarathonIOSLocalizedString(@"tv_toast_no_ctrl") duration:2.4];
        }
        return;
    }

    self.tvPhysicalControllerMode = usePhysical;
    self.tvOledBlackoutActive = NO;
    g_tvControllerOverride.store(usePhysical ? 2 : 1, std::memory_order_release);
    MarathonIOS_RefreshConnectedInputHardware();
    EnsurePrimaryApplicationWindowIsKey(self.tvPhoneWindow);

    if (usePhysical) {
        self.tvConnectedControllerCount = g_physicalControllerCount.load(std::memory_order_acquire);
        [self resetAllInputs];
        [self cancelTVOledBlackoutTimer];
        self.tvOledBlackoutView.hidden = NO;
        self.tvOledBlackoutView.alpha = 1.0;
        self.gearButton.hidden = NO;
        self.gearButton.alpha = 1.0;
        if (self.quickBarOpen) {
            [self toggleQuickBarOpen:NO animated:animated];
        }
        NSTimeInterval dur = animated ? 0.28 : 0.0;
        [UIView animateWithDuration:dur animations:^{
            self.controlsContainer.alpha = 0.0;
            self.tvBackdropView.alpha = 0.0;
        } completion:^(BOOL finished) {
            (void)finished;
            if (self.tvGamepadMode && self.tvPhysicalControllerMode) {
                self.controlsContainer.hidden = YES;
                self.tvBackdropView.hidden = YES;
            }
        }];
        [self bringSubviewToFront:self.gearButton];
        [self bringSubviewToFront:self.quickBarView];
        [self bringSubviewToFront:self.toastLabel];
        [self scheduleTVOledBlackoutTimer];
        if (showToast) {
            [self showToast:MarathonIOSLocalizedString(@"tv_toast_ctrl_mode") duration:3.0];
        }
        MarathonIOS_LogLine("TVMODE", "Switched to Physical Controller mode (OLED blackout armed for 4.0s)");
    } else {
        self.tvConnectedControllerCount = 0;
        [self cancelTVOledBlackoutTimer];
        self.tvBackdropView.hidden = NO;
        self.controlsContainer.hidden = NO;
        self.gearButton.hidden = NO;
        NSTimeInterval dur = animated ? 0.24 : 0.0;
        [UIView animateWithDuration:dur animations:^{
            self.tvOledBlackoutView.alpha = 0.0;
            self.tvBackdropView.alpha = 1.0;
            self.controlsContainer.alpha = 1.0;
            self.gearButton.alpha = 1.0;
        } completion:^(BOOL finished) {
            (void)finished;
            if (!self.tvPhysicalControllerMode) {
                self.tvOledBlackoutView.hidden = YES;
            }
        }];
        if (showToast) {
            [self showToast:MarathonIOSLocalizedString(@"tv_toast_virt_mode") duration:2.6];
        }
        MarathonIOS_LogLine("TVMODE", "Switched to Virtual Controller mode on iPhone");
    }

    [self refreshQuickBarLabels];
    [self setNeedsLayout];
    [self layoutIfNeeded];
}

- (void)toggleQuickBarOpen:(BOOL)open animated:(BOOL)animated {
    if (self.quickBarOpen == open) return;
    self.quickBarOpen = open;
    [self.gearButton setDrawerOpen:open animated:animated];

    if (open) {
        if (self.rtToggleActive) {
            [self setRTToggleActive:NO];
        }
        [self wakeControlsAnimated:YES];
        [self.idleFadeTimer invalidate];
        self.idleFadeTimer = nil;
        [self cancelTVOledBlackoutTimer];
        [self cancelP2ConnectedPillAutoHide];
        [self ensureExternalDisplayAccessoryAttachedOnWindow:self.window];
        [self.externalDisplayAccessoryVC requestPropertiesUpdate];
        [self refreshExternalDisplayAvailabilitySilent:YES];
        [self refreshQuickBarLabels];
        [self setNeedsLayout];
        [self layoutIfNeeded];
        if (self.duoSeatedModeActive && self.superview) {
            [self.superview bringSubviewToFront:self];
        }
        self.gearButton.hidden = NO;
        self.gearButton.alpha = (self.tvGamepadMode || self.duoSeatedModeActive) ? 1.0 : self.preferredOpacity;
        [self bringSubviewToFront:self.gearButton];
        [self bringSubviewToFront:self.quickBarView];
        self.quickBarView.hidden = NO;
        self.quickBarView.userInteractionEnabled = YES;
        if (animated) {
            self.quickBarView.alpha = 0.0;
            // Slide smoothly downward from the top-center Gear Button
            self.quickBarView.transform = CGAffineTransformConcat(
                CGAffineTransformMakeScale(0.88, 0.88),
                CGAffineTransformMakeTranslation(0.0, -8.0)
            );
        }
    } else {
        // Immediately disable hit-testing on closing drawer so fade-out never intercepts gameplay touches
        self.quickBarView.userInteractionEnabled = NO;
    }

    void (^animBlock)(void) = ^{
        self.quickBarView.alpha = open ? 1.0 : 0.0;
        self.quickBarView.transform = open
            ? CGAffineTransformIdentity
            : CGAffineTransformConcat(
                CGAffineTransformMakeScale(0.90, 0.90),
                CGAffineTransformMakeTranslation(0.0, -6.0)
            );
        if (self.twoPlayerEnabled) {
            [self updateP2FloatingFrames];
        }
    };
    void (^doneBlock)(BOOL) = ^(BOOL finished) {
        (void)finished;
        if (!self.quickBarOpen) {
            self.quickBarView.hidden = YES;
            self.quickBarView.transform = CGAffineTransformIdentity;
            [self scheduleIdleFadeTimer];
            if (self.tvGamepadMode && self.tvPhysicalControllerMode) {
                [self scheduleTVOledBlackoutTimer];
            }
            if (self.twoPlayerEnabled && self.p2ClientConnected && !self.p2ConnectedPillDismissed) {
                [self scheduleP2ConnectedPillAutoHideAfter:3.0];
            }
        }
    };

    if (animated) {
        [UIView animateWithDuration:open ? 0.24 : 0.16
                              delay:0.0
             usingSpringWithDamping:open ? 0.78 : 1.0
              initialSpringVelocity:open ? 0.55 : 0.0
                            options:(UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionAllowUserInteraction)
                         animations:animBlock
                         completion:doneBlock];
    } else {
        animBlock();
        doneBlock(YES);
    }
    if (self.twoPlayerEnabled) {
        [self refreshP2StatusPillAnimated:animated];
    }
    if (!self.toastLabel.hidden) {
        [self updateToastFrame];
    }
}

- (void)handleQuickPillAction:(NSInteger)pillId {
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    if (pillId == kQuickPillOpacity) {
        if (self.tvGamepadMode) {
            [self triggerFastTapHaptic:NO];
            return;
        }
        // Cycle cleanly: 35% -> 58% -> 80% -> 100% -> 35%
        if (self.preferredOpacity < 0.45)      self.preferredOpacity = 0.58;
        else if (self.preferredOpacity < 0.70) self.preferredOpacity = 0.80;
        else if (self.preferredOpacity < 0.92) self.preferredOpacity = 1.00;
        else                                   self.preferredOpacity = 0.35;
        [ud setDouble:self.preferredOpacity forKey:kPrefOverlayOpacity];
        self.isIdleFaded = NO;
        [self applyControlsOpacityAnimated:YES];
        [self triggerFastTapHaptic:NO];
    } else if (pillId == kQuickPillHaptics) {
        self.hapticsEnabled = !self.hapticsEnabled;
        [ud setBool:self.hapticsEnabled forKey:kPrefHapticsEnabled];
        if (self.hapticsEnabled) {
            [self.lightTapHaptic prepare];
            [self.buttonTapHaptic prepare];
            [self.tvHeavyTapHaptic prepare];
            [self.tvRigidTapHaptic prepare];
            [self triggerFastTapHaptic:YES];
        }
    } else if (pillId == kQuickPillAutoFade) {
        if (self.tvGamepadMode) {
            [self triggerFastTapHaptic:NO];
            return;
        }
        // Cycle cleanly: 4s -> 8s -> Off -> 4s
        if (self.autoFadeSeconds == 4)      self.autoFadeSeconds = 8;
        else if (self.autoFadeSeconds == 8) self.autoFadeSeconds = 0;
        else                                self.autoFadeSeconds = 4;
        [ud setInteger:self.autoFadeSeconds forKey:kPrefAutoFadeSeconds];
        self.isIdleFaded = NO;
        [self applyControlsOpacityAnimated:YES];
        [self triggerFastTapHaptic:NO];
    } else if (pillId == kQuickPillTVInput) {
        [self triggerFastTapHaptic:YES];
        if (self.tvGamepadMode) {
            [self setTVPhysicalControllerMode:!self.tvPhysicalControllerMode animated:YES showToast:YES];
        }
    } else if (pillId == kQuickPillTVMode) {
        [self triggerFastTapHaptic:YES];
        [self toggleTVMode];
    } else if (pillId == kQuickPillTwoPlayers) {
        [self triggerFastTapHaptic:YES];
        [self toggleTwoPlayerMode];
    } else if (pillId == kQuickPillDiagLog) {
        [self triggerFastTapHaptic:YES];
        [self toggleDiagLogRecording];
    }
    [self refreshQuickBarLabels];
}

// ============================================================================
// 10-Second Compact Anomaly Diagnostic Log Recorder + Native iOS Share Sheet
// ============================================================================
- (void)toggleDiagLogRecording {
    if (self.logSharePresentationWindow != nil) {
        return;
    }
    if (self.diagLogRecording) {
        [self finishDiagLogAndPresentShareSheet];
        return;
    }

    self.diagLogRecording = YES;
    self.diagLogSecondsLeft = 10;
    MarathonIOS_DiagSessionStart();
    [self refreshQuickBarLabels];
    [self showToast:MarathonIOSLocalizedString(@"diag_toast_started") duration:2.8];

    [self.diagLogTimer invalidate];
    __weak typeof(self) weakSelf = self;
    self.diagLogTimer = [NSTimer scheduledTimerWithTimeInterval:1.0 repeats:YES block:^(NSTimer * _Nonnull timer) {
        (void)timer;
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        if (!strongSelf.diagLogRecording) {
            [strongSelf.diagLogTimer invalidate];
            strongSelf.diagLogTimer = nil;
            return;
        }
        strongSelf.diagLogSecondsLeft -= 1;
        if (strongSelf.diagLogSecondsLeft <= 0) {
            [strongSelf finishDiagLogAndPresentShareSheet];
        } else {
            [strongSelf refreshQuickBarLabels];
            // Subtle recording dot pulse
            strongSelf.pillDiagLog.statusDotView.alpha = (strongSelf.diagLogSecondsLeft % 2 == 0) ? 1.0 : 0.35;
        }
    }];
    [[NSRunLoop mainRunLoop] addTimer:self.diagLogTimer forMode:NSRunLoopCommonModes];
}

- (void)finishDiagLogAndPresentShareSheet {
    [self.diagLogTimer invalidate];
    self.diagLogTimer = nil;
    self.diagLogRecording = NO;
    self.diagLogSecondsLeft = 0;
    self.pillDiagLog.statusDotView.alpha = 1.0;
    [self refreshQuickBarLabels];

    __weak typeof(self) weakSelf = self;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        char pathBuf[1024] = {};
        const bool ok = MarathonIOS_DiagSessionStopAndExport(pathBuf, sizeof(pathBuf));
        NSString *filePath = (ok && pathBuf[0] != '\0') ? [NSString stringWithUTF8String:pathBuf] : nil;
        unsigned long long fileSizeBytes = 0ULL;
        if (filePath.length > 0) {
            NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:filePath error:nil];
            fileSizeBytes = attrs ? [attrs fileSize] : 0ULL;
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            MarathonTouchOverlayView *strongSelf = weakSelf;
            if (!strongSelf) return;
            if (filePath.length == 0) {
                [strongSelf showToast:MarathonIOSLocalizedString(@"diag_toast_failed") duration:3.0];
                return;
            }
            char diagMsg[320];
            snprintf(diagMsg, sizeof(diagMsg), "Exported diagnostic log (tvMode=%d bytes=%llu): %s",
                     strongSelf.tvGamepadMode ? 1 : 0, fileSizeBytes, filePath.lastPathComponent.UTF8String);
            MarathonIOS_LogLine("DIAG", diagMsg);
            [strongSelf showToast:MarathonIOSLocalizedString(@"diag_toast_exported") duration:2.6];
            [strongSelf presentDiagLogShareSheetForPath:filePath attempt:0];
        });
    });
}

// Resolve a live, interactive UIWindow strictly on the primary iPhone/iPad
// UIWindowSceneSessionRoleApplication scene — NEVER tvExternalWindow, accWin, or logSharePresentationWindow.
- (UIWindow *)findPrimaryApplicationWindowForPresentation {
    UIWindow *excluded = self.tvExternalWindow;
    UIWindow *excludedAcc = self.externalDisplayAccessoryWindow ?: g_externalDisplayAccessoryWindow;
    UIWindow *excludedShare = self.logSharePresentationWindow;
    UIWindow *fallback = nil;
    for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
        if (![s isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)s;
        if (![ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
        for (UIWindow *w in ws.windows) {
            if (!w || w == excluded || w == excludedAcc || w == excludedShare || w.hidden || !w.userInteractionEnabled) continue;
            UIViewController *rvc = w.rootViewController;
            if (rvc && [rvc isKindOfClass:[KronosExternalDisplayAccessoryVC class]]) continue;
            if (w.isKeyWindow) return w;
            if (!fallback) fallback = w;
        }
    }
    if (fallback) return fallback;
    if (self.tvPhoneWindow && self.tvPhoneWindow != excluded && self.tvPhoneWindow != excludedAcc &&
        self.tvPhoneWindow != excludedShare && !self.tvPhoneWindow.hidden) {
        return self.tvPhoneWindow;
    }
    if (self.window && self.window != excluded && self.window != excludedAcc &&
        self.window != excludedShare && !self.window.hidden) {
        return self.window;
    }
    return nil;
}

- (void)teardownLogSharePresentationWindow {
    void (^cleanupBlock)(void) = ^{
        UIWindow *shareWin = self.logSharePresentationWindow;
        if (shareWin) {
            shareWin.hidden = YES;
            shareWin.rootViewController = nil;
            shareWin.windowScene = nil;
            self.logSharePresentationWindow = nil;
        }
        UIWindow *restoreWin = self.logSharePreviousKeyWindow;
        self.logSharePreviousKeyWindow = nil;
        UIWindow *excludedAcc = self.externalDisplayAccessoryWindow ?: g_externalDisplayAccessoryWindow;
        if (restoreWin && restoreWin != self.tvExternalWindow && restoreWin != excludedAcc &&
            !restoreWin.hidden && restoreWin.userInteractionEnabled) {
            [restoreWin makeKeyAndVisible];
        } else {
            UIWindow *fallbackWin = [self findPrimaryApplicationWindowForPresentation];
            if (fallbackWin) {
                [fallbackWin makeKeyAndVisible];
            }
        }
    };
    if ([NSThread isMainThread]) {
        cleanupBlock();
    } else {
        dispatch_async(dispatch_get_main_queue(), cleanupBlock);
    }
}

- (void)presentDiagLogShareSheetForPath:(NSString *)filePath {
    [self presentDiagLogShareSheetForPath:filePath attempt:0];
}

- (void)presentDiagLogShareSheetForPath:(NSString *)filePath attempt:(int)attempt {
    (void)attempt;
    if (filePath.length == 0) return;
    NSURL *fileURL = [NSURL fileURLWithPath:filePath];
    if (!fileURL) return;

    // Guard against double-taps while a Share Sheet is already presented
    if (self.logSharePresentationWindow != nil) {
        MarathonIOS_LogLine("DIAG", "Share Sheet already presented — ignoring duplicate request");
        return;
    }

    // Wake iPhone screen & pause OLED blackout timer while the Share Sheet is open in TV Mode
    [self cancelTVOledBlackoutTimer];
    if (self.tvOledBlackoutActive) {
        [self wakeTVOledScreenAnimated:YES];
    }

    // Locate the active primary UIWindowSceneSessionRoleApplication scene directly
    // (100% decoupled from SDL_uikitviewcontroller, sdlView, tvExternalWindow, and accWin!)
    UIWindowScene *primaryAppScene = nil;
    for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
        if (![s isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)s;
        if (![ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
        if (ws.activationState == UISceneActivationStateForegroundActive) {
            primaryAppScene = ws;
            break;
        }
        if (!primaryAppScene) {
            primaryAppScene = ws;
        }
    }
    if (!primaryAppScene) {
        MarathonIOS_LogLine("DIAG", "Share Sheet presentation failed: no UIWindowSceneSessionRoleApplication scene");
        return;
    }

    // Remember the primary interactive iPhone window (NEVER tvExternalWindow and NEVER accWin)
    self.logSharePreviousKeyWindow = [self findPrimaryApplicationWindowForPresentation];

    // Create a clean temporary top-level presentation UIWindow above the TV Mode gamepad overlay
    UIWindow *shareWindow = [[UIWindow alloc] initWithWindowScene:primaryAppScene];
    CGRect sceneBounds = primaryAppScene.coordinateSpace.bounds;
    if (sceneBounds.size.width <= 0.0 || sceneBounds.size.height <= 0.0) {
        sceneBounds = primaryAppScene.screen ? primaryAppScene.screen.bounds : CGRectMake(0.0, 0.0, 393.0, 852.0);
    }
    shareWindow.frame = sceneBounds;
    shareWindow.backgroundColor = [UIColor clearColor];
    shareWindow.windowLevel = UIWindowLevelAlert + 50.0;

    UIViewController *hostVC = [[UIViewController alloc] init];
    hostVC.view.backgroundColor = [UIColor clearColor];
    hostVC.view.frame = shareWindow.bounds;
    hostVC.view.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    shareWindow.rootViewController = hostVC;

    self.logSharePresentationWindow = shareWindow;
    [shareWindow makeKeyAndVisible];
    [shareWindow layoutIfNeeded];

    UIActivityViewController *shareVC = [[UIActivityViewController alloc] initWithActivityItems:@[ fileURL ]
                                                                          applicationActivities:nil];
    if (shareVC.popoverPresentationController) {
        UIView *anchorView = hostVC.view;
        shareVC.popoverPresentationController.sourceView = anchorView;
        shareVC.popoverPresentationController.sourceRect = CGRectMake(
            CGRectGetMidX(anchorView.bounds),
            CGRectGetMidY(anchorView.bounds),
            1.0,
            1.0
        );
        shareVC.popoverPresentationController.permittedArrowDirections = (UIPopoverArrowDirection)0;
    }

    __weak typeof(self) weakSelf = self;
    shareVC.completionWithItemsHandler = ^(__unused UIActivityType activityType, __unused BOOL completed, __unused NSArray *returnedItems, __unused NSError *activityError) {
        dispatch_async(dispatch_get_main_queue(), ^{
            MarathonTouchOverlayView *strongSelf = weakSelf;
            if (!strongSelf) return;
            [strongSelf teardownLogSharePresentationWindow];
            [strongSelf scheduleIdleFadeTimer];
            if (strongSelf.tvGamepadMode && strongSelf.tvPhysicalControllerMode) {
                [strongSelf scheduleTVOledBlackoutTimer];
            }
        });
    };

    char presMsg[192];
    snprintf(presMsg, sizeof(presMsg), "Presenting Share Sheet on dedicated primary-scene UIWindow (tvMode=%d bounds=%.0fx%.0f)",
             self.tvGamepadMode ? 1 : 0, shareWindow.bounds.size.width, shareWindow.bounds.size.height);
    MarathonIOS_LogLine("DIAG", presMsg);
    [hostVC presentViewController:shareVC animated:YES completion:nil];
}

// ============================================================================
// Local 2-Player Wi-Fi / Hotspot Server UI ("Abbina" / "Connesso" + QR Modal)
// ============================================================================
- (void)cancelP2ConnectedPillAutoHide {
    [self.p2ConnectedAutoHideTimer invalidate];
    self.p2ConnectedAutoHideTimer = nil;
}

- (void)scheduleP2ConnectedPillAutoHideAfter:(NSTimeInterval)delay {
    [self cancelP2ConnectedPillAutoHide];
    if (!self.twoPlayerEnabled || !self.p2ClientConnected || self.quickBarOpen) {
        return;
    }
    __weak typeof(self) weakSelf = self;
    self.p2ConnectedAutoHideTimer = [NSTimer scheduledTimerWithTimeInterval:delay repeats:NO block:^(NSTimer * _Nonnull timer) {
        (void)timer;
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        strongSelf.p2ConnectedAutoHideTimer = nil;
        if (strongSelf.twoPlayerEnabled && strongSelf.p2ClientConnected && !strongSelf.quickBarOpen) {
            strongSelf.p2ConnectedPillDismissed = YES;
            [strongSelf refreshP2StatusPillAnimated:YES];
        }
    }];
}

- (void)updateP2FloatingFrames {
    CGFloat w = self.bounds.size.width;
    CGFloat h = self.bounds.size.height;
    if (w <= 0.0 || h <= 0.0) return;

    // 1. Floating "Abbina" / "Connesso" pill centered cleanly below Quick-HUD (or Gear when closed)
    CGFloat pillW = self.isCompactLayout ? 114.0 : 124.0;
    CGFloat pillH = self.isCompactLayout ? 28.0 : 30.0;
    CGFloat pillX = (w - pillW) * 0.5;
    CGFloat pillY = (self.quickBarOpen && !self.quickBarView.hidden)
        ? (CGRectGetMaxY(self.quickBarView.frame) + 8.0)
        : (CGRectGetMaxY(self.gearButton.frame) + 10.0);
    CGAffineTransform prevPT = self.p2StatusPillView.transform;
    self.p2StatusPillView.transform = CGAffineTransformIdentity;
    self.p2StatusPillView.frame = CGRectMake(pillX, pillY, pillW, pillH);
    self.p2StatusPillView.layer.cornerRadius = pillH * 0.5;
    self.p2StatusDotView.frame = CGRectMake(12.0, (pillH - 8.0) * 0.5, 8.0, 8.0);
    self.p2StatusLabel.frame = CGRectMake(24.0, 0.0, pillW - 32.0, pillH);
    self.p2StatusPillView.transform = prevPT;

    // 2. Centered QR Pairing Modal Card (Landscape-friendly horizontal split: QR left, info + buttons right)
    self.p2PairingBackdropView.frame = self.bounds;
    CGFloat cardW = MIN(w - 36.0, self.isCompactLayout ? 410.0 : 458.0);
    CGFloat cardH = MIN(h - 36.0, self.isCompactLayout ? 202.0 : 220.0);
    CGFloat cardX = (w - cardW) * 0.5;
    CGFloat cardY = (h - cardH) * 0.5;
    CGAffineTransform prevCT = self.p2PairingCardView.transform;
    self.p2PairingCardView.transform = CGAffineTransformIdentity;
    self.p2PairingCardView.frame = CGRectMake(cardX, cardY, cardW, cardH);

    CGFloat pad = 16.0;
    CGFloat qrSize = cardH - pad * 2.0;
    self.p2QrFrameView.frame = CGRectMake(pad, pad, qrSize, qrSize);
    self.p2QrImageView.frame = self.p2QrFrameView.bounds;

    CGFloat rightX = pad + qrSize + 14.0;
    CGFloat rightW = cardW - rightX - pad;
    self.p2CardTitleLabel.frame = CGRectMake(rightX, pad, rightW, 20.0);
    self.p2CardSubLabel.frame   = CGRectMake(rightX, pad + 22.0, rightW, 48.0);
    self.p2CardUrlLabel.frame   = CGRectMake(rightX, pad + 76.0, rightW, 30.0);

    CGFloat btnH = 34.0;
    CGFloat btnY = cardH - pad - btnH;
    CGFloat btnGap = 10.0;
    CGFloat copyW = std::floor((rightW - btnGap) * 0.58);
    CGFloat closeW = rightW - btnGap - copyW;
    self.p2CardCopyBtn.frame  = CGRectMake(rightX, btnY, copyW, btnH);
    self.p2CardCloseBtn.frame = CGRectMake(rightX + copyW + btnGap, btnY, closeW, btnH);
    self.p2PairingCardView.transform = prevCT;
}

- (void)refreshP2PairingCardContent {
    char urlBuf[128] = {};
    MarathonIOS_P2GetURL(urlBuf, sizeof(urlBuf));
    if (urlBuf[0] != '\0') {
        self.p2CurrentUrl = [NSString stringWithUTF8String:urlBuf];
    }
    NSString *url = self.p2CurrentUrl.length > 0 ? self.p2CurrentUrl : @"http://172.20.10.1:8765";
    BOOL isHotspot = [url containsString:@"172.20.10."];
    if (self.p2ClientConnected) {
        self.p2CardTitleLabel.text = MarathonIOSLocalizedString(@"p2_title_connected");
    } else if (isHotspot) {
        self.p2CardTitleLabel.text = MarathonIOSLocalizedString(@"p2_title_hotspot");
    } else {
        self.p2CardTitleLabel.text = MarathonIOSLocalizedString(@"p2_title_wifi");
    }
    self.p2CardSubLabel.text = MarathonIOSLocalizedString(@"p2_subtitle");
    self.p2CardCopyBtn.text = MarathonIOSLocalizedString(@"p2_copy_link");
    self.p2CardCloseBtn.text = MarathonIOSLocalizedString(@"p2_close");
    const BOOL urlChanged = (self.p2QrImageView.image == nil) || ![self.p2CardUrlLabel.text isEqualToString:url];
    self.p2CardUrlLabel.text = url;
    if (urlChanged) {
        self.p2QrImageView.image = GenerateQRCodeImage(url, 320.0);
    }
}

- (void)refreshP2StatusPillAnimated:(BOOL)animated {
    BOOL shouldShow = self.twoPlayerEnabled && (!self.p2ClientConnected || !self.p2ConnectedPillDismissed || self.quickBarOpen);

    if (self.p2ClientConnected) {
        self.p2StatusLabel.text = MarathonIOSLocalizedString(@"p2_status_connected");
        self.p2StatusLabel.textColor = [UIColor colorWithRed:0.84 green:1.0 blue:0.90 alpha:1.0];
        self.p2StatusDotView.backgroundColor = [UIColor colorWithRed:0.14 green:0.92 blue:0.48 alpha:1.0];
        self.p2StatusPillView.backgroundColor = [UIColor colorWithRed:0.04 green:0.20 blue:0.11 alpha:0.94];
        self.p2StatusPillView.layer.borderColor = [UIColor colorWithRed:0.18 green:0.90 blue:0.50 alpha:0.95].CGColor;
    } else {
        self.p2StatusLabel.text = MarathonIOSLocalizedString(@"p2_status_pairing");
        self.p2StatusLabel.textColor = [UIColor whiteColor];
        self.p2StatusDotView.backgroundColor = [UIColor colorWithRed:0.98 green:0.74 blue:0.14 alpha:1.0];
        self.p2StatusPillView.backgroundColor = [UIColor colorWithRed:0.06 green:0.08 blue:0.15 alpha:0.94];
        self.p2StatusPillView.layer.borderColor = [UIColor colorWithRed:0.98 green:0.74 blue:0.14 alpha:0.95].CGColor;
    }
    self.twoPlayersButton.active = self.twoPlayerEnabled;
    self.twoPlayersButton.connected = self.p2ClientConnected;

    if (shouldShow) {
        self.p2StatusPillView.hidden = NO;
        [self updateP2FloatingFrames];
        [self bringSubviewToFront:self.p2StatusPillView];
        if (self.p2PairingModalOpen) {
            [self bringSubviewToFront:self.p2PairingBackdropView];
        }
        [self bringSubviewToFront:self.toastLabel];
    }

    NSTimeInterval dur = animated ? 0.20 : 0.0;
    [UIView animateWithDuration:dur animations:^{
        self.p2StatusPillView.alpha = shouldShow ? 1.0 : 0.0;
    } completion:^(BOOL finished) {
        (void)finished;
        BOOL stillShow = self.twoPlayerEnabled && (!self.p2ClientConnected || !self.p2ConnectedPillDismissed || self.quickBarOpen);
        if (!stillShow) {
            self.p2StatusPillView.hidden = YES;
        }
    }];
}

- (void)setP2PairingModalOpen:(BOOL)open animated:(BOOL)animated {
    if (open) {
        [self resetAllInputs];
        [self refreshP2PairingCardContent];
    }
    self.p2PairingModalOpen = open;
    self.p2PairingBackdropView.userInteractionEnabled = open;
    if (open) {
        self.p2PairingBackdropView.hidden = NO;
        [self updateP2FloatingFrames];
        [self bringSubviewToFront:self.p2PairingBackdropView];
        [self bringSubviewToFront:self.toastLabel];
        if (animated) {
            self.p2PairingCardView.transform = CGAffineTransformMakeScale(0.92, 0.92);
        }
    }
    NSTimeInterval dur = animated ? 0.20 : 0.0;
    [UIView animateWithDuration:dur
                          delay:0.0
                        options:UIViewAnimationOptionBeginFromCurrentState
                     animations:^{
        self.p2PairingBackdropView.alpha = open ? 1.0 : 0.0;
        self.p2PairingCardView.transform = open ? CGAffineTransformIdentity : CGAffineTransformMakeScale(0.94, 0.94);
    } completion:^(BOOL finished) {
        (void)finished;
        if (!self.p2PairingModalOpen) {
            self.p2PairingBackdropView.hidden = YES;
            self.p2PairingCardView.transform = CGAffineTransformIdentity;
        }
    }];
}

- (void)copyP2LinkToPasteboard {
    [self refreshP2PairingCardContent];
    NSString *url = self.p2CurrentUrl.length > 0 ? self.p2CurrentUrl : @"http://172.20.10.1:8765";
    [UIPasteboard generalPasteboard].string = url;
    [self triggerFastTapHaptic:YES];
    NSString *msg = self.p2ClientConnected
        ? [NSString stringWithFormat:MarathonIOSLocalizedString(@"p2_toast_copied_connected_fmt"), url]
        : [NSString stringWithFormat:MarathonIOSLocalizedString(@"p2_toast_copied_fmt"), url];
    [self showToast:msg duration:2.8];
}

- (void)toggleTwoPlayerMode {
    if (self.twoPlayerEnabled) {
        self.twoPlayerEnabled = NO;
        self.p2ServerRunning = NO;
        self.p2ClientConnected = NO;
        self.p2VideoStreaming = NO;
        self.p2ConnectedPillDismissed = NO;
        [self cancelP2ConnectedPillAutoHide];
        [self setP2PairingModalOpen:NO animated:YES];
        MarathonIOS_P2StopServer();
        [self refreshP2StatusPillAnimated:YES];
        [self refreshQuickBarLabels];
        [self showToast:MarathonIOSLocalizedString(@"p2_toast_disabled") duration:2.2];
        return;
    }

    BOOL ok = MarathonIOS_P2StartServer(8765) ? YES : NO;
    if (!ok) {
        [self showToast:MarathonIOSLocalizedString(@"p2_toast_server_err") duration:3.6];
        return;
    }

    self.twoPlayerEnabled = YES;
    self.p2ServerRunning = YES;
    self.p2ConnectedPillDismissed = NO;
    MarathonIOS_P2SetTVModeActive(self.tvGamepadMode ? true : false);
    [self refreshP2StatusPillAnimated:YES];
    [self refreshQuickBarLabels];
    [self setP2PairingModalOpen:YES animated:YES];
}

- (void)handleP2StateChangedRunning:(BOOL)running
                          connected:(BOOL)connected
                                url:(NSString *)url
                     videoStreaming:(BOOL)streaming {
    BOOL wasConnected = self.p2ClientConnected;
    BOOL wasStreaming = self.p2VideoStreaming;
    self.p2ServerRunning = running;
    self.p2ClientConnected = connected;
    self.p2VideoStreaming = streaming;
    if (url.length > 0) {
        self.p2CurrentUrl = url;
    }

    if (connected && !wasConnected) {
        self.p2ConnectedPillDismissed = NO;
        [self triggerFastTapHaptic:YES];
        if (self.p2PairingModalOpen) {
            [self setP2PairingModalOpen:NO animated:YES];
        }
        NSString *connectMsg = self.tvGamepadMode
            ? MarathonIOSLocalizedString(@"p2_toast_connected_tv")
            : MarathonIOSLocalizedString(@"p2_toast_connected");
        [self showToast:connectMsg duration:3.2];
        [self scheduleP2ConnectedPillAutoHideAfter:kP2ConnectedPillAutoHideSeconds];
    } else if (!connected && wasConnected && self.twoPlayerEnabled) {
        self.p2ConnectedPillDismissed = NO;
        [self cancelP2ConnectedPillAutoHide];
        [self showToast:MarathonIOSLocalizedString(@"p2_toast_disconnected") duration:3.2];
    } else if (connected && streaming && !wasStreaming) {
        const BOOL dedicated = MarathonIOS_P2GetDedicatedScreenEnabled();
        NSString *streamMsg = dedicated
            ? MarathonIOSLocalizedString(@"p2_toast_video_dedicated")
            : MarathonIOSLocalizedString(@"p2_toast_video_phone");
        [self showToast:streamMsg duration:2.6];
    }

    if (self.p2PairingModalOpen) {
        [self refreshP2PairingCardContent];
    }
    [self refreshQuickBarLabels];
    [self refreshP2StatusPillAnimated:YES];
}

// ============================================================================
// Crash-Safe AirPlay / HDMI TV Mode Engine (Zero Lock-Screen / App-Switch Crashes)
// ============================================================================
- (BOOL)isAppForegroundActive {
    UIApplication *app = [UIApplication sharedApplication];
    if (app.applicationState == UIApplicationStateActive) {
        return YES;
    }
    for (UIScene *scene in app.connectedScenes) {
        if ([scene isKindOfClass:[UIWindowScene class]]) {
            UIWindowScene *ws = (UIWindowScene *)scene;
            if ([ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication] &&
                ws.activationState == UISceneActivationStateForegroundActive) {
                return YES;
            }
        }
    }
    return NO;
}

- (void)teardownTVExternalWindowOnly {
    UIView *metalView = self.tvMovedMetalView;
    if (metalView && self.tvExternalRootVC && metalView.superview == self.tvExternalRootVC.view) {
        [metalView removeFromSuperview];
    }
    if (self.tvExternalWindow) {
        UIWindow *extWin = self.tvExternalWindow;
        // On scene-backed external windows (owned by KronosExternalDisplaySceneDelegate), do NOT nil
        // delegate.window here — let sceneDidDisconnect: tear down the scene window cleanly!
        if (extWin.windowScene == nil) {
            extWin.hidden = YES;
            extWin.rootViewController = nil;
            if (g_registeredExternalWindow == extWin) {
                g_registeredExternalWindow = nil;
            }
        }
        self.tvExternalWindow = nil;
    }
    self.tvExternalRootVC = nil;
}

- (void)syncTVMetalLayerDrawableForWindow:(UIWindow *)tvWin screen:(UIScreen *)extScreen {
    UIView *metalView = self.tvMovedMetalView;
    if (!metalView || !tvWin) return;

    CGRect tvBounds = CGRectZero;
    if (tvWin.windowScene) {
        tvBounds = tvWin.windowScene.coordinateSpace.bounds;
    }
    if (tvBounds.size.width <= 0.0 || tvBounds.size.height <= 0.0) {
        tvBounds = tvWin.bounds;
    }
    if (tvBounds.size.width <= 0.0 || tvBounds.size.height <= 0.0) {
        tvBounds = extScreen ? extScreen.bounds : CGRectMake(0, 0, 1280, 720);
    }
    if (!CGRectEqualToRect(tvWin.frame, tvBounds)) {
        tvWin.frame = tvBounds;
    }

    metalView.frame = tvWin.bounds;
    [tvWin setNeedsLayout];
    [tvWin layoutIfNeeded];
    [metalView setNeedsLayout];
    [metalView layoutIfNeeded];

    CAMetalLayer *ml = FindCAMetalLayerInView(metalView);
    if (ml) {
        UIScreen *tvScr = (tvWin.windowScene && tvWin.windowScene.screen) ? tvWin.windowScene.screen : extScreen;
        CGFloat tvScale = tvScr ? tvScr.scale : 1.0;
        if (tvScale <= 0.0) tvScale = 1.0;

        // Cap TV drawable width to 1920px (1080p) normally, or 1280px (720p) when heavy-mod TV Mode scaling is active!
        CGFloat rawW = tvBounds.size.width * tvScale;
        CGFloat rawH = tvBounds.size.height * tvScale;
        const CGFloat tvMaxW = MarathonIOS_IsModTV720pActive() ? 1280.0 : 1920.0;
        if (rawW > tvMaxW && rawW > 0.0) {
            CGFloat factor = tvMaxW / rawW;
            rawW = tvMaxW;
            rawH = std::round(rawH * factor);
        }
        ml.contentsScale = tvScale;
        ml.framebufferOnly = YES;
        ml.opaque = YES;
        if (rawW >= 64.0 && rawH >= 64.0) {
            ml.drawableSize = CGSizeMake(std::round(rawW), std::round(rawH));
        }
        ml.frame = metalView.bounds;
    }

    MarathonIOS_RequestSwapChainResync();
}

- (BOOL)attachMetalViewToExternalDisplay:(UIView *)metalView
                                   scene:(UIWindowScene *)extScene
                                  screen:(UIScreen *)extScreen {
    if (!metalView) return NO;
    if (@available(iOS 27.0, *)) {
        // On iOS 27+, NEVER fall back to legacy non-scene UIWindow — require a real external UIWindowScene!
        if (!extScene) return NO;
    } else if (!extScene && !extScreen) {
        return NO;
    }

    UIWindow *reusableSceneWin = nil;
    if (extScene) {
        if (g_registeredExternalWindow && g_registeredExternalWindow.windowScene == extScene) {
            reusableSceneWin = g_registeredExternalWindow;
        } else if (extScene.delegate && [extScene.delegate respondsToSelector:@selector(window)]) {
            UIWindow *delWin = [(id<UIWindowSceneDelegate>)extScene.delegate window];
            if (delWin && delWin.windowScene == extScene) {
                reusableSceneWin = delWin;
            }
        }
    }

    if (self.tvExternalWindow && self.tvExternalWindow != reusableSceneWin) {
        [self teardownTVExternalWindowOnly];
    }

    UIWindow *tvWin = nil;
    if (extScene) {
        CGRect sceneBounds = extScene.coordinateSpace.bounds;
        if (sceneBounds.size.width <= 0.0 || sceneBounds.size.height <= 0.0) {
            sceneBounds = extScene.screen ? extScene.screen.bounds : (extScreen ? extScreen.bounds : CGRectMake(0, 0, 1280, 720));
        }
        tvWin = reusableSceneWin ?: [[UIWindow alloc] initWithWindowScene:extScene];
        tvWin.frame = sceneBounds;
        if (extScene.delegate && [extScene.delegate respondsToSelector:@selector(setWindow:)]) {
            [(id<UIWindowSceneDelegate>)extScene.delegate setWindow:tvWin];
        }
        g_registeredExternalWindow = tvWin;
    } else if (extScreen) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        tvWin = [[UIWindow alloc] initWithFrame:extScreen.bounds];
        tvWin.screen = extScreen;
#pragma clang diagnostic pop
    }
    if (!tvWin) return NO;
    if (extScene && tvWin.windowScene != extScene) {
        return NO;
    }

    tvWin.backgroundColor = [UIColor blackColor];
    tvWin.userInteractionEnabled = NO;

    UIViewController *tvVC = tvWin.rootViewController ?: [[UIViewController alloc] init];
    tvVC.view.backgroundColor = [UIColor blackColor];
    tvVC.view.frame = tvWin.bounds;
    tvVC.view.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    if (tvWin.rootViewController != tvVC) {
        tvWin.rootViewController = tvVC;
    }

    [metalView removeFromSuperview];
    metalView.userInteractionEnabled = NO;
    metalView.frame = tvVC.view.bounds;
    metalView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [tvVC.view addSubview:metalView];

    // CRITICAL: use hidden = NO (NEVER makeKeyAndVisible!) so iPhone remains keyWindow for multi-touch & CoreHaptics!
    tvWin.hidden = NO;

    self.tvExternalWindow = tvWin;
    self.tvExternalRootVC = tvVC;

    UIScreen *tvScreen = (extScene && extScene.screen) ? extScene.screen : extScreen;
    [self syncTVMetalLayerDrawableForWindow:tvWin screen:tvScreen];

    char attachMsg[192];
    snprintf(attachMsg, sizeof(attachMsg), "Attached Metal view to external window (sceneBound=%d bounds=%.0fx%.0f)",
             (extScene && tvWin.windowScene == extScene) ? 1 : 0,
             tvWin.bounds.size.width, tvWin.bounds.size.height);
    MarathonIOS_LogLine("TVMODE", attachMsg);

    EnsurePrimaryApplicationWindowIsKey(self.tvPhoneWindow);
    return YES;
}

- (void)scheduleTVSwapChainFollowUpNudgesForGeneration:(uint64_t)gen {
    static const double kDelays[] = { 0.35, 0.95 };
    __weak typeof(self) weakSelf = self;
    for (int i = 0; i < 2; ++i) {
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kDelays[i] * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
            MarathonTouchOverlayView *strongSelf = weakSelf;
            if (!strongSelf || gen != strongSelf.tvResumeGeneration) return;
            if (!strongSelf.tvGamepadMode || strongSelf.tvModeSuspendedForBackground) return;
            if (![strongSelf isAppForegroundActive]) return;
            UIWindowScene *curScene = FindExternalWindowScene();
            UIScreen *curScreen = curScene ? curScene.screen : FindExternalScreen();
            if (!curScene && !curScreen) return;
            if (strongSelf.tvExternalWindow) {
                [strongSelf syncTVMetalLayerDrawableForWindow:strongSelf.tvExternalWindow screen:curScreen];
            }
        });
    }
}

- (void)resumeTVModeAfterForegroundActivationWithAttempt:(int)attempt generation:(uint64_t)gen {
    if (gen != self.tvResumeGeneration || !self.tvGamepadMode) return;
    if (![self isAppForegroundActive]) return;

    BOOL requiresExternalScene = NO;
    if (@available(iOS 27.0, *)) {
        requiresExternalScene = YES;
        KronosSetExternalDisplayAccessoryEnabled(YES);
    }
    UIWindowScene *extScene = FindExternalWindowScene();
    UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
    BOOL readyToAttach = requiresExternalScene ? (extScene != nil) : (extScene != nil || extScreen != nil);
    if (readyToAttach) {
        // Park Metal render pipeline before attaching fresh external UIWindow & reparenting CAMetalLayer!
        MarathonIOS_VideoParkForDisplaySwap(true);

        BOOL attached = [self attachMetalViewToExternalDisplay:self.tvMovedMetalView scene:extScene screen:extScreen];
        if (attached) {
            self.tvModeSuspendedForBackground = NO;
            self.tvDisplayAvailable = YES;
            self.tvModeButton.available = YES;
            self.tvModeButton.active = YES;
            if ([self isAppForegroundActive]) {
                MarathonIOS_VideoParkForDisplaySwap(false);
                [self scheduleTVSwapChainFollowUpNudgesForGeneration:gen];
            }
            MarathonIOS_LogLine("TVMODE", "Resumed AirPlay/HDMI TV Mode cleanly after foreground activation");
            return;
        }
    }

    // AirPlay often takes 0.3s-1.5s to renegotiate after screen unlock: keep Metal safely parked while retrying!
    if (attempt < 4) {
        const double delaySec = (attempt == 0) ? 0.30 : (attempt == 1 ? 0.40 : 0.50);
        __weak typeof(self) weakSelf = self;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(delaySec * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
            [weakSelf resumeTVModeAfterForegroundActivationWithAttempt:(attempt + 1) generation:gen];
        });
        return;
    }

    // External display did not return after unlock -> cleanly restore video onto iPhone!
    self.tvModeSuspendedForBackground = NO;
    [self disableTVModeWithNotify:NO];
    [self showToast:MarathonIOSLocalizedString(@"tv_toast_disconnected") duration:3.5];
}

- (void)showUnavailableTVModeToast {
    if (IsRunningInsideLiveContainer() && IsMainScreenMirroredOrCaptured()) {
        [self showToast:MarathonIOSLocalizedString(@"tv_toast_livecontainer_blocked") duration:4.0];
    } else {
        [self showToast:MarathonIOSLocalizedString(@"tv_toast_connect_prompt") duration:2.8];
    }
}

- (void)refreshExternalDisplayAvailabilitySilent:(BOOL)silent {
    UIWindowScene *extScene = FindExternalWindowScene();
    UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
    BOOL hasExt = iosHasExternalDisplay() || (extScene != nil) || (extScreen != nil);
    BOOL prev = self.tvDisplayAvailable;
    const BOOL airplayTVActive = self.tvGamepadMode && !self.wirelessCastTVMode;
    const BOOL topologyChanged = (hasExt != prev) ||
                                 (!hasExt && (airplayTVActive || self.tvExternalWindow != nil));
    // Always sync TV Mode button enabled/active state so Control Center / Gear menu opens never display stale state
    self.tvDisplayAvailable = hasExt;
    self.tvModeButton.available = hasExt || self.wirelessCastTVMode;
    self.tvModeButton.active = self.tvGamepadMode;
    [self.tvModeButton setNeedsDisplay];
    if (self.tvHasCachedDisplayState && !topologyChanged) {
        return;
    }
    self.tvHasCachedDisplayState = YES;

    if (!silent || hasExt != prev) {
        LogExternalDisplayDiagnostics(silent ? "refresh-silent" : "refresh-event", extScene, extScreen);
    }

    // Never tear down or mutate UIWindows while backgrounded — handled cleanly on foreground resume!
    if (![self isAppForegroundActive]) {
        return;
    }

    if (!hasExt && (airplayTVActive || self.tvExternalWindow != nil)) {
        [self disableTVModeWithNotify:NO];
        if (!silent) {
            [self showToast:MarathonIOSLocalizedString(@"tv_toast_disconnected") duration:3.5];
        }
    } else if (hasExt && !prev && !silent && !self.tvGamepadMode) {
        [self showToast:MarathonIOSLocalizedString(@"tv_toast_detected") duration:2.6];
    }
}

- (void)ensureExternalDisplayAccessoryAttachedOnWindow:(UIWindow *)window {
#if defined(__IPHONE_27_0) || (defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 270000)
    if (@available(iOS 27.0, *)) {
        // Resolve the primary UIWindowSceneSessionRoleApplication scene strictly — NEVER attach
        // KronosExternalDisplayAccessoryVC as a child of mainWindow.rootViewController / sdlView,
        // because reparenting sdlView into tvExternalWindow would drag the accessory VC out of the
        // primary scene and make iOS 27 immediately fire didDisconnect!
        UIWindowScene *primaryAppScene = nil;
        UIWindow *hintWin = window ?: self.window ?: FindActiveAppWindow();
        if (hintWin && hintWin.windowScene &&
            [hintWin.windowScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) {
            primaryAppScene = hintWin.windowScene;
        }
        if (!primaryAppScene) {
            for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
                if (![s isKindOfClass:[UIWindowScene class]]) continue;
                UIWindowScene *ws = (UIWindowScene *)s;
                if ([ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) {
                    primaryAppScene = ws;
                    break;
                }
            }
        }
        if (!primaryAppScene) return;

        if (!self.externalDisplayAccessoryVC) {
            self.externalDisplayAccessoryVC = [[KronosExternalDisplayAccessoryVC alloc] init];
        }
        KronosExternalDisplayAccessoryVC *accVC = self.externalDisplayAccessoryVC;
        g_externalDisplayAccessoryVC = accVC;

        // Permanently host accessoryVC in its own dedicated pass-through UIWindow bound to primaryAppScene
        // (100% isolated from SDL_uikitviewcontroller / sdlView reparenting across TV Mode enter & exit!).
        if (!self.externalDisplayAccessoryWindow || self.externalDisplayAccessoryWindow.windowScene != primaryAppScene) {
            if (accVC.parentViewController) {
                [accVC willMoveToParentViewController:nil];
                [accVC.view removeFromSuperview];
                [accVC removeFromParentViewController];
            }
            UIWindow *accWin = [[UIWindow alloc] initWithWindowScene:primaryAppScene];
            accWin.frame = CGRectMake(0.0, 0.0, 1.0, 1.0);
            accWin.backgroundColor = [UIColor clearColor];
            accWin.opaque = NO;
            accWin.userInteractionEnabled = NO;
            accWin.windowLevel = UIWindowLevelNormal - 1;
            accWin.rootViewController = accVC;
            // Keep accWin hidden whenever TVMode == 0 (unhide ONLY during TV Mode or external-scene handoff), NEVER call makeKeyAndVisible!
            accWin.hidden = (self.tvGamepadMode || self.pendingEnableTVMode) ? NO : YES;
            self.externalDisplayAccessoryWindow = accWin;
            g_externalDisplayAccessoryWindow = accWin;
            MarathonIOS_LogLine("TVMODE", "Hosted KronosExternalDisplayAccessoryVC in dedicated primary-scene UIWindow");
        } else {
            self.externalDisplayAccessoryWindow.userInteractionEnabled = NO;
            self.externalDisplayAccessoryWindow.hidden = (self.tvGamepadMode || self.pendingEnableTVMode) ? NO : YES;
        }
        [accVC loadViewIfNeeded];
        [accVC ensureSceneAccessoryRegistered];
    }
#else
    (void)window;
#endif
}

- (void)enableTVMode {
    if (self.tvGamepadMode) return;
    if (self.duoSeatedModeActive) {
        [self applyDuoSeatedModeActive:NO];
    }

    [self ensureExternalDisplayAccessoryAttachedOnWindow:self.window];

    UIWindowScene *extScene = FindExternalWindowScene();
    UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
    LogExternalDisplayDiagnostics("enableTVMode", extScene, extScreen);

    BOOL requiresExternalScene = NO;
    if (@available(iOS 27.0, *)) {
        requiresExternalScene = YES;
    }

    if (!extScene && (requiresExternalScene || !extScreen)) {
        // On iOS 27+, NEVER bypass extScene to a legacy UIScreen UIWindow even if screens=2!
        // Enable UISceneAccessory registration and wait for KronosExternalDisplaySceneDelegate willConnect
        // (with a safe 2.5s timeout guard so the user is NEVER trapped on a blank gamepad screen).
        if (KronosIsSceneAccessoryAvailable()) {
            self.pendingEnableTVMode = YES;
            self.pendingEnableTVModeGeneration += 1;
            const uint64_t pendingGen = self.pendingEnableTVModeGeneration;
            if (self.externalDisplayAccessoryWindow) {
                self.externalDisplayAccessoryWindow.hidden = NO;
            }
            KronosSetExternalDisplayAccessoryEnabled(YES);
            MarathonIOS_LogLine("TVMODE", "UISceneAccessory enabled for TV Mode handoff — awaiting external UIWindowScene connection");

            __weak typeof(self) weakPendingSelf = self;
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(2.5 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                MarathonTouchOverlayView *s = weakPendingSelf;
                if (!s || !s.pendingEnableTVMode || s.pendingEnableTVModeGeneration != pendingGen) return;
                s.pendingEnableTVMode = NO;
                if (!s.tvGamepadMode) {
                    UIWindowScene *lateScene = FindExternalWindowScene();
                    UIScreen *lateScreen = lateScene ? lateScene.screen : FindExternalScreen();
                    BOOL lateReady = requiresExternalScene ? (lateScene != nil) : (lateScene != nil || lateScreen != nil);
                    if (lateReady) {
                        [s enableTVMode];
                        return;
                    }
                    KronosSetExternalDisplayAccessoryEnabled(NO);
                    if (s.externalDisplayAccessoryWindow) {
                        s.externalDisplayAccessoryWindow.hidden = YES;
                    }
                    LogExternalDisplayDiagnostics("external scene connect timed out", lateScene, lateScreen);
                    [s showToast:MarathonIOSLocalizedString(@"tv_toast_mirroring_only") duration:3.4];
                }
            });
            return;
        }
        self.tvDisplayAvailable = NO;
        self.tvModeButton.available = NO;
        [self showUnavailableTVModeToast];
        return;
    }

    self.pendingEnableTVMode = NO;
    self.pendingEnableTVModeGeneration += 1;
    if (self.externalDisplayAccessoryWindow) {
        self.externalDisplayAccessoryWindow.hidden = NO;
    }
    KronosSetExternalDisplayAccessoryEnabled(YES);

    UIView *metalView = FindGameMetalView(self);
    if (!metalView) {
        [self showToast:MarathonIOSLocalizedString(@"tv_toast_not_ready") duration:2.5];
        return;
    }

    UIWindow *candidatePhoneWin = self.window ?: metalView.window;
    UIWindow *phoneWin = IsValidPrimaryApplicationWindow(candidatePhoneWin) ? candidatePhoneWin : FindActiveAppWindow();
    UIViewController *phoneVC = phoneWin ? phoneWin.rootViewController : nil;
    if (!phoneWin || !phoneVC) {
        [self showToast:MarathonIOSLocalizedString(@"tv_toast_not_ready") duration:2.5];
        return;
    }

    // 1. CRITICAL: Park Metal render pipeline + MetalFX Pacer synchronously BEFORE reparenting CAMetalLayer!
    MarathonIOS_VideoParkForDisplaySwap(true);

    // 2. Save exact iPhone view hierarchy state for zero-glitch restoration
    self.tvPhoneWindow = phoneWin;
    self.tvPhoneRootVC = phoneVC;
    self.tvMovedMetalView = metalView;
    self.tvOriginalMetalSuperview = metalView.superview;
    self.tvMetalWasRootVCView = (phoneVC.view == metalView);
    self.tvOverlayWasInMetalView = (self.superview == metalView);
    self.tvOriginalMetalUserInteraction = metalView.userInteractionEnabled;
    self.tvOriginalMetalFrame = metalView.frame;
    self.tvOriginalMetalAutoresizing = metalView.autoresizingMask;
    CAMetalLayer *ml = FindCAMetalLayerInView(metalView);
    UIScreen *phoneScreen = (phoneWin && phoneWin.windowScene && phoneWin.windowScene.screen)
        ? phoneWin.windowScene.screen
        : (phoneWin && phoneWin.screen ? phoneWin.screen : [UIScreen mainScreen]);
    self.tvOriginalMetalScale = ml ? ml.contentsScale : (phoneScreen ? phoneScreen.nativeScale : 2.0);

    // 3. Detach touch overlay from metalView so ZERO virtual buttons ever render on the TV!
    if (self.tvMetalWasRootVCView) {
        UIView *host = [[UIView alloc] initWithFrame:phoneWin.bounds];
        host.backgroundColor = [UIColor blackColor];
        host.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        host.multipleTouchEnabled = YES;
        self.tvPhoneHostView = host;

        [self removeFromSuperview];
        phoneVC.view = host;
        self.frame = host.bounds;
        self.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        [host addSubview:self];
        [host bringSubviewToFront:self];
    } else if (self.tvOverlayWasInMetalView) {
        UIView *host = phoneVC.view ?: phoneWin;
        [self removeFromSuperview];
        self.frame = host.bounds;
        self.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        [host addSubview:self];
        [host bringSubviewToFront:self];
    }

    // 4. Attach metalView cleanly to the external TV UIWindow (reusing delegate.window; 1080p capped!)
    MarathonIOS_SetTVModeActive(true);
    BOOL attached = [self attachMetalViewToExternalDisplay:metalView scene:extScene screen:extScreen];
    if (!attached) {
        MarathonIOS_SetTVModeActive(false);
        KronosSetExternalDisplayAccessoryEnabled(NO);
        if (self.externalDisplayAccessoryWindow) {
            self.externalDisplayAccessoryWindow.hidden = YES;
        }
        // Roll back cleanly to iPhone if external window creation failed
        if (self.tvMetalWasRootVCView && phoneVC) {
            [self removeFromSuperview];
            metalView.frame = self.tvOriginalMetalFrame;
            metalView.autoresizingMask = self.tvOriginalMetalAutoresizing;
            metalView.userInteractionEnabled = self.tvOriginalMetalUserInteraction;
            phoneVC.view = metalView;
            self.frame = metalView.bounds;
            [metalView addSubview:self];
            self.tvPhoneHostView = nil;
        }
        MarathonIOS_VideoParkForDisplaySwap(false);
        [self showToast:MarathonIOSLocalizedString(@"tv_toast_not_ready") duration:2.5];
        return;
    }

    self.tvGamepadMode = YES;
    self.gearOnlyControllerMode = NO;
    MarathonIOS_P2SetTVModeActive(true);
    self.tvModeSuspendedForBackground = NO;
    self.tvResumeGeneration += 1;
    uint64_t gen = self.tvResumeGeneration;

    // 5. Transform iPhone into either a Physical-Controller OLED-sleep console companion (if physical controller(s) are connected)
    //    or a dedicated full-screen virtual controller pad (user can switch anytime from the TV Mode Gear menu!)
    [self.idleFadeTimer invalidate];
    self.idleFadeTimer = nil;
    self.isIdleFaded = NO;
    [self.tvHeavyTapHaptic prepare];
    [self.tvRigidTapHaptic prepare];
    MarathonIOS_RefreshConnectedInputHardware();
    const BOOL autoUsePhysical = (g_physicalControllerCount.load(std::memory_order_acquire) > 0);
    [self setTVPhysicalControllerMode:autoUsePhysical animated:NO showToast:NO];

    // 6. Resume Metal rendering + force swapchain resync + follow-up AirPlay nudges
    if ([self isAppForegroundActive]) {
        MarathonIOS_VideoParkForDisplaySwap(false);
        [self scheduleTVSwapChainFollowUpNudgesForGeneration:gen];
    }

    EnableBackgroundControllerMonitoring();
    EnsurePrimaryApplicationWindowIsKey(self.tvPhoneWindow);
    LogTVModeInputState(true);
    MarathonIOS_LogLine("TVMODE", autoUsePhysical
        ? "AirPlay/HDMI TV Mode ENABLED — video on TV, physical controller priority + 4s OLED sleep"
        : "AirPlay/HDMI TV Mode ENABLED — video on TV, dedicated controller on iPhone");
    [self showToast:MarathonIOSLocalizedString(autoUsePhysical ? @"tv_toast_ctrl_mode" : @"tv_toast_active") duration:3.2];
}

- (void)disableTVModeWithNotify:(BOOL)notify {
    self.pendingEnableTVMode = NO;
    self.pendingEnableTVModeGeneration += 1;
    if (!self.tvGamepadMode && !self.tvExternalWindow) {
        KronosSetExternalDisplayAccessoryEnabled(NO);
        if (self.externalDisplayAccessoryWindow) {
            self.externalDisplayAccessoryWindow.hidden = YES;
        }
        return;
    }

    self.tvResumeGeneration += 1;
    self.tvModeSuspendedForBackground = NO;

    // 1. CRITICAL: Park Metal render pipeline synchronously BEFORE moving CAMetalLayer back to iPhone!
    MarathonIOS_VideoParkForDisplaySwap(true);
    MarathonIOS_SetTVModeActive(false);

    UIView *metalView = self.tvMovedMetalView;
    UIWindow *phoneWin = self.tvPhoneWindow ?: self.window;
    UIViewController *phoneVC = self.tvPhoneRootVC ?: (phoneWin ? phoneWin.rootViewController : nil);

    // 2. Tear down dedicated external TV window & disable iOS 27 UISceneAccessory so AirPlay resumes normal mirroring!
    [self teardownTVExternalWindowOnly];
    KronosSetExternalDisplayAccessoryEnabled(NO);
    if (self.externalDisplayAccessoryWindow) {
        self.externalDisplayAccessoryWindow.hidden = YES;
    }

    // 3. Restore metalView & touch overlay onto iPhone window cleanly
    if (metalView) {
        [metalView removeFromSuperview];
        metalView.userInteractionEnabled = self.tvOriginalMetalUserInteraction;
        metalView.autoresizingMask = self.tvOriginalMetalAutoresizing;

        if (self.tvMetalWasRootVCView && phoneVC) {
            [self removeFromSuperview];
            CGRect targetBounds = CGRectZero;
            if (phoneWin && phoneWin.windowScene) {
                targetBounds = phoneWin.windowScene.coordinateSpace.bounds;
            }
            if (targetBounds.size.width <= 0 || targetBounds.size.height <= 0) {
                targetBounds = phoneWin ? phoneWin.bounds : self.tvOriginalMetalFrame;
            }
            if (targetBounds.size.width <= 0 || targetBounds.size.height <= 0) {
                targetBounds = self.tvOriginalMetalFrame;
            }
            metalView.frame = targetBounds;
            phoneVC.view = metalView;
            self.tvPhoneHostView = nil;

            self.frame = metalView.bounds;
            self.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
            [metalView addSubview:self];
            [metalView bringSubviewToFront:self];
        } else {
            UIView *origSuper = self.tvOriginalMetalSuperview ?: (phoneVC ? phoneVC.view : phoneWin);
            if (origSuper) {
                CGRect targetBounds = origSuper.bounds;
                metalView.frame = (targetBounds.size.width > 0 && targetBounds.size.height > 0)
                    ? targetBounds
                    : self.tvOriginalMetalFrame;
                [origSuper insertSubview:metalView atIndex:0];
                if (self.tvOverlayWasInMetalView) {
                    [self removeFromSuperview];
                    self.frame = metalView.bounds;
                    [metalView addSubview:self];
                    [metalView bringSubviewToFront:self];
                } else {
                    [origSuper bringSubviewToFront:self];
                }
            }
        }

        // Restore iPhone native CAMetalLayer scale & force Plume swapchain resync back to iPhone dimensions
        CAMetalLayer *ml = FindCAMetalLayerInView(metalView);
        if (ml) {
            UIScreen *phoneScreen = (phoneWin && phoneWin.windowScene && phoneWin.windowScene.screen)
                ? phoneWin.windowScene.screen
                : (phoneWin && phoneWin.screen ? phoneWin.screen : [UIScreen mainScreen]);
            CGFloat phoneScale = (self.tvOriginalMetalScale > 0.0)
                ? self.tvOriginalMetalScale
                : (phoneScreen ? phoneScreen.nativeScale : 2.0);
            if (phoneScale <= 0.0) phoneScale = 2.0;
            ml.contentsScale = phoneScale;
            ml.frame = metalView.bounds;
            ml.drawableSize = CGSizeMake(std::round(metalView.bounds.size.width * phoneScale),
                                         std::round(metalView.bounds.size.height * phoneScale));
        }
        [metalView setNeedsLayout];
        [metalView layoutIfNeeded];
    }

    self.tvMovedMetalView = nil;
    self.tvOriginalMetalSuperview = nil;
    self.tvPhoneHostView = nil;
    self.tvGamepadMode = NO;
    self.tvPhysicalControllerMode = NO;
    self.tvOledBlackoutActive = NO;
    self.tvConnectedControllerCount = 0;
    g_tvControllerOverride.store(0, std::memory_order_release);
    [self cancelTVOledBlackoutTimer];
    MarathonIOS_P2SetTVModeActive(false);

    self.tvOledBlackoutView.alpha = 0.0;
    self.tvOledBlackoutView.hidden = YES;
    self.tvBackdropView.alpha = 0.0;
    self.tvBackdropView.hidden = YES;

    [self applyInputDeviceVisibility];

    [self refreshQuickBarLabels];
    [self setNeedsLayout];
    [self layoutIfNeeded];
    [self scheduleIdleFadeTimer];

    EnsurePrimaryApplicationWindowIsKey(phoneWin);

    // 4. ONLY resume Metal if app is currently active in foreground (NEVER commit Metal while backgrounded!)
    MarathonIOS_RequestSwapChainResync();
    if ([self isAppForegroundActive]) {
        MarathonIOS_VideoParkForDisplaySwap(false);
    }

    LogTVModeInputState(false);
    MarathonIOS_LogLine("TVMODE", "AirPlay/HDMI TV Mode DISABLED — video restored cleanly to iPhone");
    if (notify) {
        [self showToast:MarathonIOSLocalizedString(@"tv_toast_off") duration:2.6];
    }
    if ([self detectFoldableHardwareFromWindow:phoneWin]) {
        [self evaluateDuoSeatedModeWithDebounce:NO];
    }
}

- (void)setWirelessCastTVModeActive:(BOOL)active deviceName:(NSString *)deviceName {
    if (active) {
        // Never disturb an active AirPlay/HDMI external-window TV Mode session
        if (self.tvGamepadMode && !self.wirelessCastTVMode) {
            return;
        }
        self.wirelessCastDeviceName = deviceName ?: @"TV";
        if (self.wirelessCastTVMode) {
            return;
        }
        // Keep metalView in place on iPhone so Plume renders at 60Hz to feed VideoToolbox;
        // engage the exact same TV Mode iPhone UX (virtual controller or 4s OLED blackout).
        self.wirelessCastTVMode = YES;
        self.tvGamepadMode = YES;
        self.tvModeButton.available = YES;
        self.tvModeButton.active = YES;
        [self.tvModeButton setNeedsDisplay];
        MarathonIOS_SetTVModeActive(true);
        MarathonIOS_P2SetTVModeActive(true);
        EnableBackgroundControllerMonitoring();
        MarathonIOS_RefreshConnectedInputHardware();
        const int physCount = g_physicalControllerCount.load(std::memory_order_acquire);
        const BOOL usePhys = (physCount > 0);
        self.tvPhoneWindow = self.window ?: FindActiveAppWindow();
        [self setTVPhysicalControllerMode:usePhys animated:YES showToast:NO];
        [self applyInputDeviceVisibility];
        [self refreshQuickBarLabels];
        EnsurePrimaryApplicationWindowIsKey(self.tvPhoneWindow);
        NSString *toastMsg = [NSString stringWithFormat:@"TV Cast: %@", self.wirelessCastDeviceName];
        [self showToast:toastMsg duration:2.8];
        // Switch game swapchain atomically to native 16:9 (1280x720) for zero-black-bar fullscreen on TV
        {
            UIView *metalView = FindGameMetalView(self);
            CAMetalLayer *ml = (metalView && [metalView.layer isKindOfClass:[CAMetalLayer class]])
                ? (CAMetalLayer *)metalView.layer : nil;
            if (ml) {
                MarathonIOS_VideoParkForDisplaySwap(true);
                @try {
                    const CGFloat nativeScale = (ml.contentsScale > 0.0) ? ml.contentsScale : [UIScreen mainScreen].nativeScale;
                    MarathonIOS_MetalFXResizeLayerAtomically((__bridge void *)ml, static_cast<double>(nativeScale), 1280u, 720u);
                    MarathonIOS_RequestSwapChainResync();
                } @finally {
                    MarathonIOS_VideoParkForDisplaySwap(false);
                }
            } else {
                MarathonIOS_RequestSwapChainResync();
            }
        }
        MarathonIOS_LogLine("TVMODE", "Wireless TV Cast Mode ENABLED — switched swapchain to native 16:9 (1280x720) + TV controller/OLED UX");
    } else {
        if (!self.wirelessCastTVMode) {
            return;
        }
        [self cancelTVOledBlackoutTimer];
        self.wirelessCastTVMode = NO;
        self.wirelessCastDeviceName = nil;
        self.tvGamepadMode = NO;
        self.tvPhysicalControllerMode = NO;
        self.tvOledBlackoutActive = NO;
        self.tvConnectedControllerCount = 0;
        self.tvOledBlackoutView.alpha = 0.0;
        self.tvOledBlackoutView.hidden = YES;
        self.tvBackdropView.alpha = 0.0;
        self.tvBackdropView.hidden = YES;
        self.controlsContainer.hidden = NO;
        self.gearButton.hidden = NO;
        self.gearButton.alpha = 1.0;
        g_tvControllerOverride.store(0, std::memory_order_release);
        MarathonIOS_SetTVModeActive(false);
        MarathonIOS_P2SetTVModeActive(false);
        MarathonIOS_RefreshConnectedInputHardware();
        [self applyInputDeviceVisibility];
        [self refreshExternalDisplayAvailabilitySilent:YES];
        [self refreshQuickBarLabels];
        [self setNeedsLayout];
        [self layoutIfNeeded];
        // Restore iPhone's native aspect ratio & drawableSize cleanly on Wireless TV Cast disconnect
        {
            UIView *metalView = FindGameMetalView(self);
            CAMetalLayer *ml = (metalView && [metalView.layer isKindOfClass:[CAMetalLayer class]])
                ? (CAMetalLayer *)metalView.layer : nil;
            if (ml) {
                MarathonIOS_VideoParkForDisplaySwap(true);
                @try {
                    const CGFloat nativeScale = (ml.contentsScale > 0.0) ? ml.contentsScale : [UIScreen mainScreen].nativeScale;
                    const double effScale = MarathonIOS_GetEffectiveContentScale(static_cast<double>(nativeScale));
                    const CGSize b = metalView.bounds.size;
                    const uint32_t restW = static_cast<uint32_t>(std::lround(static_cast<double>(b.width) * effScale));
                    const uint32_t restH = static_cast<uint32_t>(std::lround(static_cast<double>(b.height) * effScale));
                    if (restW > 0u && restH > 0u) {
                        MarathonIOS_MetalFXResizeLayerAtomically((__bridge void *)ml, static_cast<double>(nativeScale), restW, restH);
                    }
                    MarathonIOS_RequestSwapChainResync();
                } @finally {
                    MarathonIOS_VideoParkForDisplaySwap(false);
                }
            } else {
                MarathonIOS_RequestSwapChainResync();
            }
        }
        MarathonIOS_LogLine("TVMODE", "Wireless TV Cast Mode DISABLED — restored native iPhone swapchain & display");
    }
}

- (void)toggleTVMode {
    if (self.wirelessCastTVMode) {
        MarathonIOS_OpenWirelessCastModal();
        return;
    }
    if (self.tvGamepadMode) {
        [self disableTVModeWithNotify:YES];
    } else if (self.pendingEnableTVMode) {
        // Ignore duplicate taps while the 2.5s UISceneAccessory external-scene handoff is in flight
        // so AirPlay renegotiation is never aborted prematurely!
        MarathonIOS_LogLine("TVMODE", "toggleTVMode ignored while external scene handoff is in flight");
        return;
    } else {
        [self ensureExternalDisplayAccessoryAttachedOnWindow:self.window];
        [self refreshExternalDisplayAvailabilitySilent:YES];
        if (!self.tvDisplayAvailable) {
            UIWindowScene *extScene = FindExternalWindowScene();
            UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
            LogExternalDisplayDiagnostics("toggleTVMode-unavailable", extScene, extScreen);
            [self showUnavailableTVModeToast];
            return;
        }
        [self enableTVMode];
    }
}

- (void)observeExternalDisplayAndLifecycle {
    NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UISceneWillConnectNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UISceneDidDisconnectNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UISceneDidActivateNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:kMarathonExternalDisplayChangedNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UIScreenCapturedDidChangeNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:AVAudioSessionRouteChangeNotification object:nil];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UIScreenDidConnectNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UIScreenDidDisconnectNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UIScreenModeDidChangeNotification object:nil];
#pragma clang diagnostic pop
    [nc addObserver:self selector:@selector(onAppWillResignActive:) name:UIApplicationWillResignActiveNotification object:nil];
    [nc addObserver:self selector:@selector(onAppDidEnterBackground:) name:UIApplicationDidEnterBackgroundNotification object:nil];
    [nc addObserver:self selector:@selector(onAppDidBecomeActive:) name:UIApplicationDidBecomeActiveNotification object:nil];
    if (![UIDevice currentDevice].generatesDeviceOrientationNotifications) {
        [[UIDevice currentDevice] beginGeneratingDeviceOrientationNotifications];
    }
    [nc addObserver:self selector:@selector(onDuoDeviceOrientationDidChange:) name:UIDeviceOrientationDidChangeNotification object:nil];
    [nc addObserver:self selector:@selector(onSceneGeometryChanged:) name:kMarathonSceneGeometryChangedNotification object:nil];
}

// ============================================================================
// Native iPhone Duo Automatic Seated Split-Deck Mode (iOS 27.1+ Runtime-Safe)
// Complete no-op on non-foldable devices, all iPads, and SDKs < iOS 27.1.
// ============================================================================
- (BOOL)detectFoldableHardwareFromWindow:(UIWindow *)window {
    if ([UIDevice currentDevice].userInterfaceIdiom != UIUserInterfaceIdiomPhone) {
        g_isFoldableDevice.store(false, std::memory_order_release);
        return NO;
    }
    UIWindow *win = window ?: self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
    UIView *rootView = (win && win.rootViewController) ? win.rootViewController.view : win;
    CGSize checkSz = CGSizeZero;
    if (win && win.windowScene &&
        win.windowScene.coordinateSpace.bounds.size.width > 0.0 &&
        win.windowScene.coordinateSpace.bounds.size.height > 0.0) {
        checkSz = win.windowScene.coordinateSpace.bounds.size;
    } else if (rootView && rootView.bounds.size.width > 0.0 && rootView.bounds.size.height > 0.0) {
        checkSz = rootView.bounds.size;
    } else if (win) {
        checkSz = win.bounds.size;
    }

    if (checkSz.width > 0.0 && checkSz.height > 0.0) {
        g_duoLastWinW.store(static_cast<float>(checkSz.width), std::memory_order_release);
        g_duoLastWinH.store(static_cast<float>(checkSz.height), std::memory_order_release);
    }

    const BOOL isDuoGeo = IsRealFoldableHardwareOrDuoGeometry(win) ||
                          IsDuoPortraitUnfoldedCanvasSize(checkSz) ||
                          IsDuoLandscapeUnfoldedCanvasSize(checkSz);
    CGRect divRect = CGRectZero;
    const BOOL hasDivision = isDuoGeo && (rootView != nil) && QueryDuoFoldDivisionRectInView(rootView, &divRect);
    g_duoHasDivRegion.store(hasDivision ? true : false, std::memory_order_release);

    if (isDuoGeo) {
        const bool wasFoldable = g_isFoldableDevice.exchange(true, std::memory_order_acq_rel);
        [self syncDuoPortraitOrientationSupportOnWindow:win];
        if (!wasFoldable) {
            [self refreshQuickBarLabels];
            [self setNeedsLayout];
        }
        return YES;
    }
    return g_isFoldableDevice.load(std::memory_order_acquire) ? YES : NO;
}

- (void)syncDuoPortraitOrientationSupportOnWindow:(UIWindow *)window {
    if ([UIDevice currentDevice].userInterfaceIdiom != UIUserInterfaceIdiomPhone) return;
    if (!g_isFoldableDevice.load(std::memory_order_acquire) && !IsKnownFoldablePhoneModel()) return;

    InstallDuoOrientationSwizzleGuardIfNeeded();
    UIWindow *immediateWin = window ?: self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
    const UIInterfaceOrientationMask immediateMask = KronosAllowedOrientations(immediateWin);
    KronosSyncSDLOrientationsHint(immediateMask);

    // Debounced async posture + geometry sync — NEVER synchronously inside layoutSubviews or UIHingeInteraction callback!
    if (!self.duoOrientationRefreshPending) {
        self.duoOrientationRefreshPending = YES;
        __weak typeof(self) weakSelf = self;
        dispatch_async(dispatch_get_main_queue(), ^{
            MarathonTouchOverlayView *strongSelf = weakSelf;
            if (!strongSelf) return;
            strongSelf.duoOrientationRefreshPending = NO;
            @try {
                UIWindow *targetWin = strongSelf.window ?: (UIWindow *)strongSelf.duoHingeHostView ?: FindActiveAppWindow();
                if (!targetWin) return;

                const BOOL isInner = IsDuoInnerDisplay(targetWin);
                const int hingeSt = g_duoHingeStatus.load(std::memory_order_acquire);
                const float angleDeg = g_duoHingeAngleDeg.load(std::memory_order_acquire);
                const UIInterfaceOrientationMask targetMask = KronosAllowedOrientations(targetWin);
                KronosSyncSDLOrientationsHint(targetMask);

                const UIDeviceOrientation devOri = [UIDevice currentDevice].orientation;
                g_duoLastDevOri.store(static_cast<long>(devOri), std::memory_order_release);

                // Notify EVERY controller in the primary scene BEFORE requesting geometry update
                // (rootVC + presentedVC + parentVC + accWin.rootViewController) so UIKit never vetoes Mask=0x02!
                UIViewController *rootVC = targetWin.rootViewController;
                auto notifyVC = [](UIViewController *vc) {
                    if (vc && [vc respondsToSelector:@selector(setNeedsUpdateOfSupportedInterfaceOrientations)]) {
                        [vc setNeedsUpdateOfSupportedInterfaceOrientations];
                    }
                };
                notifyVC(rootVC);
                notifyVC(rootVC ? rootVC.presentedViewController : nil);
                notifyVC(rootVC ? rootVC.parentViewController : nil);
                notifyVC(strongSelf.externalDisplayAccessoryVC ?: g_externalDisplayAccessoryVC);

                if (@available(iOS 16.0, *)) {
                    UIWindowScene *ws = targetWin.windowScene;
                    if (ws) {
                        const UIInterfaceOrientation curOri = ws.interfaceOrientation;
                        g_duoLastCurOri.store(static_cast<long>(curOri), std::memory_order_release);
                        if (!strongSelf.tvGamepadMode && !MarathonIOS_IsTVModeActive()) {
                            const BOOL curIsPortrait = UIInterfaceOrientationIsPortrait(curOri);
                            const BOOL wantPortrait = isInner && (hingeSt == 2) && (targetMask == UIInterfaceOrientationMaskPortrait) && !curIsPortrait;
                            const BOOL wantLandscape = ((!isInner) || (isInner && (hingeSt == 3 || angleDeg > 150.0f))) && curIsPortrait;
                            if (wantPortrait || wantLandscape) {
                                const UIInterfaceOrientationMask reqMask = wantPortrait
                                    ? UIInterfaceOrientationMaskPortrait
                                    : UIInterfaceOrientationMaskLandscape;
                                static UIInterfaceOrientationMask s_lastReqMask = 0;
                                static CFAbsoluteTime s_lastReqSec = 0.0;
                                const CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
                                if (s_lastReqMask != reqMask || (now - s_lastReqSec) >= 0.15) {
                                    s_lastReqMask = reqMask;
                                    s_lastReqSec = now;
                                    UIWindowSceneGeometryPreferencesIOS *prefs =
                                        [[UIWindowSceneGeometryPreferencesIOS alloc] initWithInterfaceOrientations:reqMask];
                                    [ws requestGeometryUpdateWithPreferences:prefs errorHandler:^(NSError *err) {
                                        if (err) {
                                            char errMsg[256];
                                            std::snprintf(errMsg, sizeof(errMsg),
                                                "requestGeometryUpdate error: (%s) code=%ld domain=%s %s",
                                                wantPortrait ? "Portrait" : "Landscape",
                                                static_cast<long>(err.code),
                                                err.domain ? err.domain.UTF8String : "none",
                                                err.localizedDescription ? err.localizedDescription.UTF8String : "unknown");
                                            MarathonIOS_LogLine("DUO", errMsg);
                                        }
                                    }];
                                }
                            }
                        }
                    }
                }
            } @catch (NSException *ex) {
                char errMsg[224];
                std::snprintf(errMsg, sizeof(errMsg),
                    "syncDuoPortraitOrientationSupport caught NSException: %s (%s)",
                    ex.name ? ex.name.UTF8String : "unknown",
                    ex.reason ? ex.reason.UTF8String : "none");
                MarathonIOS_LogLine("DUO", errMsg);
            }
        });
    }
}

- (void)installDuoHingeObserverIfAvailableOnWindow:(UIWindow *)window {
    if (!window) return;
    InstallDuoOrientationSwizzleGuardIfNeeded();
    // iOS 27.3 defensive guard: NEVER attach UIHingeInteraction on non-foldable iPhones (e.g. iPhone SE 3) or iPads!
    const BOOL isRealFoldable = [self detectFoldableHardwareFromWindow:window] && IsRealFoldableHardwareOrDuoGeometry(window);
    if (!isRealFoldable) {
        return;
    }
    if (!self.duoHingeHostView) {
        self.duoHingeHostView = window;
    }

    // Reuse early UIHingeInteraction already attached at UIKit_ShowWindow time (no duplicate observer!)
    if (g_earlyDuoHingeInteraction != nil && g_earlyDuoHingeHostWindow == window) {
        self.duoHingeInteraction = g_earlyDuoHingeInteraction;
        self.duoHingeHostView = window;
        return;
    }

    if (self.duoHingeInteraction != nil) return;

    @try {
        Class hingeCls = NSClassFromString(@"UIHingeInteraction");
        SEL initSel = NSSelectorFromString(@"initWithUpdateHandler:");
        SEL addIntSel = NSSelectorFromString(@"addInteraction:");
        if (!hingeCls || ![hingeCls instancesRespondToSelector:initSel] || ![window respondsToSelector:addIntSel]) {
            // Do NOT wipe foldable detection if Duo geometry or division region already confirmed foldable hardware!
            if (!g_isFoldableDevice.load(std::memory_order_acquire)) {
                g_duoSeatedModeActive.store(false, std::memory_order_release);
            }
            return;
        }

        __weak typeof(self) weakSelf = self;
        // CRITICAL iOS 27.1 ABI FIX: UIHingeInteraction initWithUpdateHandler: takes a 2-argument block
        // ^(id interaction, id update) — NEVER a 1-arg block!
        // Never mutate views, windows, orientation, or Metal synchronously inside the hinge callback.
        void (^updateBlock)(id, id) = ^(id interaction, id update) {
            @try {
                (void)interaction;
                if (!update) return;
                MarathonTouchOverlayView *strongSelf = weakSelf;
                if (!strongSelf) return;
                [strongSelf handleDuoHingeUpdate:update];
            } @catch (NSException *ex) {
                char errMsg[224];
                std::snprintf(errMsg, sizeof(errMsg),
                    "UIHingeInteraction updateHandler caught NSException: %s (%s)",
                    ex.name ? ex.name.UTF8String : "unknown",
                    ex.reason ? ex.reason.UTF8String : "none");
                MarathonIOS_LogLine("DUO", errMsg);
            }
        };

        // iOS 27.1+ UIHingeInteraction strictly uses initWithUpdateHandler: (init/new unavailable; weak-linked for MinimumOSVersion 17.0)
        id allocObj = ((id (*)(id, SEL))objc_msgSend)((id)hingeCls, @selector(alloc));
        if (!allocObj) return;
        id interaction = ((id (*)(id, SEL, id))objc_msgSend)(allocObj, initSel, [updateBlock copy]);
        if (!interaction) return;

        ((void (*)(id, SEL, id))objc_msgSend)(window, addIntSel, interaction);
        self.duoHingeInteraction = interaction;
        self.duoHingeHostView = window;
        g_earlyDuoHingeInteraction = interaction;
        g_earlyDuoHingeHostWindow = window;
        MarathonIOS_LogLine("DUO", "Attached runtime UIHingeInteraction observer (2-arg updateHandler) to root UIWindow");
    } @catch (NSException *ex) {
        char errMsg[224];
        std::snprintf(errMsg, sizeof(errMsg),
            "installDuoHingeObserver caught NSException: %s (%s)",
            ex.name ? ex.name.UTF8String : "unknown",
            ex.reason ? ex.reason.UTF8String : "none");
        MarathonIOS_LogLine("DUO", errMsg);
    }
}

- (void)onDuoDeviceOrientationDidChange:(NSNotification *)note {
    (void)note;
    dispatch_async(dispatch_get_main_queue(), ^{
        UIWindow *win = self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
        if (![self detectFoldableHardwareFromWindow:win]) return;
        [self syncDuoPortraitOrientationSupportOnWindow:win];
        [self evaluateDuoSeatedModeWithDebounce:YES];
    });
}

- (void)syncMetalDrawableSizeIfAspectDriftedForReason:(const char *)reason {
    if (self.tvGamepadMode || MarathonIOS_IsTVModeActive()) return;
    if (![self isAppForegroundActive]) return;
    UIWindow *win = self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
    if (!win) return;
    UIView *rootView = (win.rootViewController && win.rootViewController.view) ? win.rootViewController.view : win;
    UIView *metalView = self.duoMetalView ?: FindGameMetalView(self);
    if (!metalView) return;

    const BOOL metalIsRootView = (metalView == rootView);
    CGRect expectedMetalFrame = CGRectZero;
    if (self.duoSeatedModeActive) {
        const float dx = g_duoGameViewportX.load(std::memory_order_acquire);
        const float dy = g_duoGameViewportY.load(std::memory_order_acquire);
        const float dw = g_duoGameViewportW.load(std::memory_order_acquire);
        const float dh = g_duoGameViewportH.load(std::memory_order_acquire);
        if (dw >= 64.0f && dh >= 64.0f) {
            CGRect topRect = CGRectMake((CGFloat)dx, (CGFloat)dy, (CGFloat)dw, (CGFloat)dh);
            expectedMetalFrame = (!metalIsRootView && metalView.superview != nil && metalView.superview != rootView && rootView != nil)
                ? [rootView convertRect:topRect toView:metalView.superview]
                : topRect;
        }
    } else if (!metalIsRootView) {
        expectedMetalFrame = (metalView.superview && metalView.superview.bounds.size.width >= 64.0 && metalView.superview.bounds.size.height >= 64.0)
            ? metalView.superview.bounds
            : (rootView ? rootView.bounds : win.bounds);
    }

    const BOOL frameDrifted = (!metalIsRootView &&
                               CGAffineTransformIsIdentity(metalView.transform) &&
                               expectedMetalFrame.size.width >= 64.0 &&
                               expectedMetalFrame.size.height >= 64.0 &&
                               (std::fabs(metalView.frame.origin.x - expectedMetalFrame.origin.x) > 0.5 ||
                                std::fabs(metalView.frame.origin.y - expectedMetalFrame.origin.y) > 0.5 ||
                                std::fabs(metalView.frame.size.width - expectedMetalFrame.size.width) > 0.5 ||
                                std::fabs(metalView.frame.size.height - expectedMetalFrame.size.height) > 0.5));

    CAMetalLayer *ml = FindCAMetalLayerInView(metalView);
    CGRect targetLayerBounds = metalIsRootView
        ? (self.duoSeatedModeActive && expectedMetalFrame.size.width >= 64.0 ? expectedMetalFrame : (rootView ? rootView.bounds : metalView.bounds))
        : (expectedMetalFrame.size.width >= 64.0 ? CGRectMake(0.0, 0.0, expectedMetalFrame.size.width, expectedMetalFrame.size.height) : metalView.bounds);
    if (targetLayerBounds.size.width < 64.0 || targetLayerBounds.size.height < 64.0) return;

    UIScreen *scr = (win.windowScene && win.windowScene.screen) ? win.windowScene.screen
        : (win.screen ?: [UIScreen mainScreen]);
    CGFloat nativeScale = (scr && scr.nativeScale > 0.0) ? scr.nativeScale
        : ((scr && scr.scale > 0.0) ? scr.scale : 2.0);
    CGFloat effScale = static_cast<CGFloat>(MarathonIOS_GetEffectiveContentScale(static_cast<double>(nativeScale)));
    if (effScale <= 0.0) effScale = nativeScale;
    const uint32_t expectedDrwW = static_cast<uint32_t>(std::lround(targetLayerBounds.size.width * effScale));
    const uint32_t expectedDrwH = static_cast<uint32_t>(std::lround(targetLayerBounds.size.height * effScale));
    if (expectedDrwW < 64 || expectedDrwH < 64) return;

    BOOL drawableDrifted = NO;
    if (ml) {
        const CGSize curDrw = ml.drawableSize;
        if (curDrw.width < 1.0 || curDrw.height < 1.0) {
            drawableDrifted = YES;
        } else {
            const double frameAspect = static_cast<double>(targetLayerBounds.size.width) / static_cast<double>(targetLayerBounds.size.height);
            const double drawAspect  = static_cast<double>(curDrw.width) / static_cast<double>(curDrw.height);
            if (std::fabs(frameAspect - drawAspect) > 0.05 ||
                std::fabs(static_cast<double>(curDrw.width) - static_cast<double>(expectedDrwW)) > 4.0 ||
                std::fabs(static_cast<double>(curDrw.height) - static_cast<double>(expectedDrwH)) > 4.0) {
                drawableDrifted = YES;
            }
        }
    }

    if (!frameDrifted && !drawableDrifted) return;

    MarathonIOS_SetMetalParkReason(MARATHON_PARK_DUO_TRANSITION, true);
    @try {
        if (frameDrifted) {
            metalView.frame = expectedMetalFrame;
            [metalView setNeedsLayout];
            [metalView layoutIfNeeded];
            if (!CGRectEqualToRect(metalView.frame, expectedMetalFrame)) {
                metalView.frame = expectedMetalFrame;
            }
        }
        if (ml && (drawableDrifted || frameDrifted)) {
            const CGRect finalLayerBounds = metalIsRootView ? targetLayerBounds : metalView.bounds;
            if (finalLayerBounds.size.width >= 64.0 && finalLayerBounds.size.height >= 64.0) {
                ml.frame = finalLayerBounds;
                MarathonIOS_MetalFXResizeLayerAtomically((__bridge void *)ml, static_cast<double>(nativeScale), expectedDrwW, expectedDrwH);
                MarathonIOS_RequestSwapChainResync();
            }
        }
    } @finally {
        MarathonIOS_SetMetalParkReason(MARATHON_PARK_DUO_TRANSITION, false);
    }

    char resyncMsg[192];
    std::snprintf(resyncMsg, sizeof(resyncMsg), "Drawable resync src=%s frame=(%.1f,%.1f,%.1f,%.1f) drw=%ux%u",
        reason ? reason : "sync",
        static_cast<double>(metalView.frame.origin.x), static_cast<double>(metalView.frame.origin.y),
        static_cast<double>(metalView.frame.size.width), static_cast<double>(metalView.frame.size.height),
        expectedDrwW, expectedDrwH);
    MarathonIOS_LogLine("DUO", resyncMsg);
}

- (void)onSceneGeometryChanged:(NSNotification *)note {
    UIWindowScene *notifiedScene = [note.object isKindOfClass:[UIWindowScene class]] ? (UIWindowScene *)note.object : nil;
    dispatch_async(dispatch_get_main_queue(), ^{
        UIWindow *win = self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
        UIWindowScene *scene = notifiedScene ?: (win ? win.windowScene : nil);
        CGRect sceneBounds = (scene != nil) ? scene.coordinateSpace.bounds : (win ? win.bounds : CGRectZero);
        if (sceneBounds.size.width < 64.0 || sceneBounds.size.height < 64.0) {
            return;
        }
        KronosSyncWindowFrameSafely(win, sceneBounds);
        UIView *rootView = (win && win.rootViewController) ? win.rootViewController.view : nil;
        KronosSyncRootViewFrameSafely(rootView, win);

        // CRITICAL: Detect Duo foldable geometry, update Folded vs Inner Portrait eligibility,
        // and evaluate Seated split mode BEFORE any fullscreen stretch!
        const BOOL isFoldable = [self detectFoldableHardwareFromWindow:win];
        if (isFoldable) {
            if (self.duoHingeInteraction == nil && win != nil) {
                [self installDuoHingeObserverIfAvailableOnWindow:win];
            }
            [self syncDuoPortraitOrientationSupportOnWindow:win];
        }
        if (!self.tvGamepadMode && !MarathonIOS_IsTVModeActive()) {
            const BOOL shouldSeated = [self shouldEnableDuoSeatedModeForWindow:win];
            if (shouldSeated) {
                self.lastSceneBoundsSize = sceneBounds.size;
                [self applyDuoSeatedModeActive:YES];
                return;
            } else if (self.duoSeatedModeActive) {
                self.lastSceneBoundsSize = sceneBounds.size;
                [self applyDuoSeatedModeActive:NO];
                return;
            }
        }

        const BOOL boundsChanged = (sceneBounds.size.width >= 64.0 && sceneBounds.size.height >= 64.0) &&
            (std::fabs(sceneBounds.size.width - self.lastSceneBoundsSize.width) > 1.0 ||
             std::fabs(sceneBounds.size.height - self.lastSceneBoundsSize.height) > 1.0);
        if (boundsChanged) {
            self.lastSceneBoundsSize = sceneBounds.size;
            if (!self.tvGamepadMode && !self.duoSeatedModeActive) {
                // PASS 2 (Task 2): Serialize Fold <-> Unfold resize against Render Thread so CAMetalLayer,
                // Plume swapchain, and MetalFX NEVER race an active command buffer or sample stale textures!
                MarathonIOS_SetMetalParkReason(MARATHON_PARK_DUO_TRANSITION, true);
                @try {
                    UIView *metalView = FindGameMetalView(self);
                    if (metalView && metalView.superview && CGAffineTransformIsIdentity(metalView.transform)) {
                        CGRect target = metalView.superview.bounds;
                        if (target.size.width >= 64.0 && target.size.height >= 64.0 &&
                            !CGRectEqualToRect(metalView.frame, target)) {
                            metalView.frame = target;
                        }
                        [metalView setNeedsLayout];
                        [metalView layoutIfNeeded];
                        CAMetalLayer *ml = FindCAMetalLayerInView(metalView);
                        if (ml && metalView.bounds.size.width >= 64.0 && metalView.bounds.size.height >= 64.0) {
                            UIScreen *scr = (scene && scene.screen) ? scene.screen
                                : ((win && win.screen) ? win.screen : [UIScreen mainScreen]);
                            CGFloat nativeScale = (scr && scr.nativeScale > 0.0) ? scr.nativeScale
                                : ((scr && scr.scale > 0.0) ? scr.scale : 2.0);
                            CGFloat effScale = static_cast<CGFloat>(MarathonIOS_GetEffectiveContentScale(static_cast<double>(nativeScale)));
                            if (effScale <= 0.0) effScale = nativeScale;
                            const uint32_t drwW = static_cast<uint32_t>(std::lround(metalView.bounds.size.width * effScale));
                            const uint32_t drwH = static_cast<uint32_t>(std::lround(metalView.bounds.size.height * effScale));
                            if (drwW >= 64 && drwH >= 64) {
                                ml.frame = metalView.bounds;
                                MarathonIOS_MetalFXResizeLayerAtomically((__bridge void *)ml, static_cast<double>(nativeScale), drwW, drwH);
                            }
                        }
                    }
                    if (self.superview && !CGRectEqualToRect(self.frame, self.superview.bounds)) {
                        self.frame = self.superview.bounds;
                    }
                    if (self.superview) {
                        [self.superview bringSubviewToFront:self];
                    }
                    // Guarantee tvBackdropView is ALWAYS hidden outside TV Mode and active Duo Seated Mode!
                    self.tvBackdropView.alpha = 0.0;
                    self.tvBackdropView.hidden = YES;
                    self.tvOledBlackoutView.alpha = 0.0;
                    self.tvOledBlackoutView.hidden = YES;
                    if (!self.hidden && !self.gearOnlyControllerMode) {
                        self.controlsContainer.hidden = NO;
                        self.controlsContainer.alpha = self.preferredOpacity;
                        self.gearButton.hidden = NO;
                        self.gearButton.alpha = self.preferredOpacity;
                        [self wakeControlsAnimated:NO];
                    }
                    self.pendingLayoutSource = "SCENE_GEOMETRY";
                    [self setNeedsLayout];
                    [self layoutIfNeeded];
                } @finally {
                    MarathonIOS_SetMetalParkReason(MARATHON_PARK_DUO_TRANSITION, false);
                }
            }
        } else if (!self.tvGamepadMode && !self.duoSeatedModeActive) {
            [self syncMetalDrawableSizeIfAspectDriftedForReason:"SCENE_GEOMETRY"];
        }
        if (isFoldable && !self.tvGamepadMode) {
            [self evaluateDuoSeatedModeWithDebounce:YES];
        }
    });
}

- (void)handleDuoHingeUpdate:(id)update {
    @try {
        if (!update) return;
        if ([UIDevice currentDevice].userInterfaceIdiom != UIUserInterfaceIdiomPhone) return;
        UIWindow *guardWin = self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
        if (!IsRealFoldableHardwareOrDuoGeometry(guardWin)) {
            return;
        }

        // UIHingeInteractionUpdate exposes .hinge (UIHinge *). Guard strictly before messaging!
        SEL hingeSel = NSSelectorFromString(@"hinge");
        if (![update respondsToSelector:hingeSel]) {
            return;
        }
        id hinge = ((id (*)(id, SEL))objc_msgSend)(update, hingeSel);

        if (!hinge) {
            g_duoHingeStatus.store(0, std::memory_order_release);
            g_duoHingeAngleDeg.store(0.0f, std::memory_order_release);
            __weak typeof(self) weakSelf = self;
            dispatch_async(dispatch_get_main_queue(), ^{
                MarathonTouchOverlayView *strongSelf = weakSelf;
                if (!strongSelf) return;
                UIWindow *win = strongSelf.window ?: (UIWindow *)strongSelf.duoHingeHostView ?: FindActiveAppWindow();
                [strongSelf detectFoldableHardwareFromWindow:win];
                [strongSelf syncDuoPortraitOrientationSupportOnWindow:win];
                [strongSelf evaluateDuoSeatedModeWithDebounce:YES];
            });
            return;
        }

        NSInteger status = 0;
        SEL statusSel = NSSelectorFromString(@"status");
        if ([hinge respondsToSelector:statusSel]) {
            status = ((NSInteger (*)(id, SEL))objc_msgSend)(hinge, statusSel);
        }

        double angleDeg = 0.0;
        SEL angleSel = NSSelectorFromString(@"angle");
        if ([hinge respondsToSelector:angleSel]) {
            const double angleRaw = ((double (*)(id, SEL))objc_msgSend)(hinge, angleSel);
            if (std::isfinite(angleRaw)) {
                // UIKit UIHinge.angle is in radians (0..pi); convert radians -> degrees
                angleDeg = (angleRaw <= 6.5) ? (angleRaw * (180.0 / M_PI)) : angleRaw;
            }
        }

        // NEVER set g_isFoldableDevice = true from a UIHingeInteraction callback (iOS 27.3 fires it on non-Duo iPhones!).
        // Store ONLY atomic hinge state synchronously inside UIKit's callback — ZERO synchronous layout/window/Metal mutations!
        if (!g_isFoldableDevice.load(std::memory_order_acquire)) {
            return;
        }
        g_duoHingeStatus.store(static_cast<int>(status), std::memory_order_release);
        g_duoHingeAngleDeg.store(static_cast<float>(angleDeg), std::memory_order_release);

        __weak typeof(self) weakSelf = self;
        dispatch_async(dispatch_get_main_queue(), ^{
            MarathonTouchOverlayView *strongSelf = weakSelf;
            if (!strongSelf) return;
            UIWindow *win = strongSelf.window ?: (UIWindow *)strongSelf.duoHingeHostView ?: FindActiveAppWindow();
            [strongSelf syncDuoPortraitOrientationSupportOnWindow:win];
            [strongSelf evaluateDuoSeatedModeWithDebounce:YES];
        });
    } @catch (NSException *ex) {
        char errMsg[224];
        std::snprintf(errMsg, sizeof(errMsg),
            "handleDuoHingeUpdate caught NSException: %s (%s)",
            ex.name ? ex.name.UTF8String : "unknown",
            ex.reason ? ex.reason.UTF8String : "none");
        MarathonIOS_LogLine("DUO", errMsg);
    }
}

- (BOOL)computeDuoSplitRectsForRootView:(UIView *)rootView
                             outTopRect:(CGRect *)outTopRect
                          outBottomRect:(CGRect *)outBottomRect
                           outHingeRect:(CGRect *)outHingeRect {
    if (!rootView || !outTopRect || !outBottomRect) return NO;
    CGRect bounds = rootView.bounds;
    if (bounds.size.width < 200.0 || bounds.size.height < 320.0) return NO;
    if (bounds.size.height <= bounds.size.width) return NO;

    UIWindow *win = rootView.window ?: self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
    if (!IsDuoInnerDisplay(win) && !IsDuoInnerDisplaySize(bounds.size)) return NO;

    const CGFloat W = bounds.size.width;
    const CGFloat H = bounds.size.height;
    const UIEdgeInsets safe = rootView.safeAreaInsets;
    CGFloat foldMinY = 0.0;
    CGFloat foldMaxY = 0.0;

    // Query iOS 27.1+ division reserved region dynamically (fallback to mid-screen horizontal crease when unavailable in Portrait Seated)
    CGRect divRect = CGRectZero;
    NSUInteger divRegionsCount = 0;
    const BOOL hasDiv = QueryDuoFoldDivisionRectInViewWithCount(rootView, &divRect, &divRegionsCount);
    if (hasDiv && divRect.size.width > divRect.size.height) {
        const CGFloat midY = std::floor(CGRectGetMidY(divRect));
        const CGFloat halfH = MAX(10.0, std::ceil(divRect.size.height * 0.5));
        foldMinY = midY - halfH;
        foldMaxY = midY + halfH;
    } else {
        // Fallback horizontal split when division region is unavailable or degenerate in Portrait Seated pose (Device & Simulator)
        const CGFloat midY = std::floor(H * 0.5);
        divRect = CGRectMake(0.0, midY, W, 0.0);
        foldMinY = midY - 10.0;
        foldMaxY = midY + 10.0;
    }

    const CGFloat hingeH = MIN(22.0, MAX(16.0, std::ceil(foldMaxY - foldMinY)));
    const CGFloat hingeMidY = std::floor((foldMinY + foldMaxY) * 0.5);
    const CGRect hingeRect = CGRectMake(0.0, std::floor(hingeMidY - hingeH * 0.5), W, hingeH);
    foldMinY = CGRectGetMinY(hingeRect);
    foldMaxY = CGRectGetMaxY(hingeRect);

    // Symmetrical handheld bezel margins framing the centered 16:9 game screen (room for bezel housing, side speaker grilles, and centered Kronos chin emblem)
    const CGFloat topY = std::floor(safe.top);
    const CGFloat bezelSide = std::floor(MIN(34.0, MAX(22.0, W * 0.048)));
    const CGFloat bezelTop  = 18.0;
    const CGFloat bezelChin = 38.0;
    const CGRect topZone = CGRectMake(bezelSide,
                                      topY + bezelTop,
                                      MAX(160.0, W - bezelSide * 2.0),
                                      MAX(1.0, std::floor(foldMinY - (topY + bezelTop) - bezelChin)));
    const CGFloat botY = std::ceil(foldMaxY);
    const CGFloat botH = std::floor(MAX(1.0, H - botY));
    if (topZone.size.height < 120.0 || botH < 140.0) return NO;

    // Fit an EXACT 16:9 game viewport centered inside topZone on the framed clamshell lid (zero vertical stretching!)
    CGFloat fitW = MIN(topZone.size.width, topZone.size.height * (16.0 / 9.0));
    CGFloat fitH = fitW * (9.0 / 16.0);
    // Even-align point dimensions for crisp Metal swapchain & MetalFX scaling
    fitW = std::floor(fitW * 0.5) * 2.0;
    fitH = std::floor(fitH * 0.5) * 2.0;
    if (fitW < 160.0 || fitH < 90.0) return NO;

    const CGFloat vpX = std::floor((W - fitW) * 0.5);
    const CGFloat vpY = std::floor(topZone.origin.y + (topZone.size.height - fitH) * 0.5);

    *outTopRect = CGRectMake(vpX, vpY, fitW, fitH);
    *outBottomRect = CGRectMake(0.0, botY, W, botH);
    if (outHingeRect) {
        *outHingeRect = hingeRect;
    }
    return YES;
}

- (BOOL)computeDuoSplitRectsForRootView:(UIView *)rootView
                             outTopRect:(CGRect *)outTopRect
                          outBottomRect:(CGRect *)outBottomRect {
    return [self computeDuoSplitRectsForRootView:rootView outTopRect:outTopRect outBottomRect:outBottomRect outHingeRect:NULL];
}

- (BOOL)shouldEnableDuoSeatedModeForWindow:(UIWindow *)window {
    // 100% automatic on foldable iPhone Duo INNER DISPLAY ONLY — NEVER on Folded cover screen (466x678 pt),
    // NEVER on Unfolded Landscape (951x669 pt), NEVER on iPad / iPad mini, NEVER during TV Mode, NO manual toggle!
    if ([UIDevice currentDevice].userInterfaceIdiom != UIUserInterfaceIdiomPhone) {
        return NO;
    }
    if (self.tvGamepadMode || MarathonIOS_IsTVModeActive()) {
        return NO;
    }
    UIWindow *win = window ?: self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
    UIView *rootView = (win && win.rootViewController) ? win.rootViewController.view : win;
    if (!rootView) return NO;

    // Sync window & rootView safely (never mutate win.frame when rotated!) before computing split geometry
    if (win && win.windowScene) {
        CGRect sb = win.windowScene.coordinateSpace.bounds;
        KronosSyncWindowFrameSafely(win, sb);
        KronosSyncRootViewFrameSafely(rootView, win);
        g_duoLastCurOri.store(static_cast<long>(win.windowScene.interfaceOrientation), std::memory_order_release);
    }
    g_duoLastDevOri.store(static_cast<long>([UIDevice currentDevice].orientation), std::memory_order_release);

    const CGSize rsz = rootView.bounds.size;
    if (rsz.width < 64.0 || rsz.height < 64.0) {
        return NO;
    }
    g_duoLastWinW.store(static_cast<float>(rsz.width), std::memory_order_release);
    g_duoLastWinH.store(static_cast<float>(rsz.height), std::memory_order_release);

    // STRICT INNER-DISPLAY GATE: point bounds MIN >= 550 && MAX >= 800 on Foldable Phone ONLY!
    const BOOL isInnerScreen = IsDuoInnerDisplay(win);
    if (!isInnerScreen) {
        g_duoHasDivRegion.store(false, std::memory_order_release);
        return NO;
    }

    CGRect divRect = CGRectZero;
    NSUInteger divRegionsCount = 0;
    const BOOL hasAnyDiv = QueryDuoFoldDivisionRectInViewWithCount(rootView, &divRect, &divRegionsCount);
    g_duoHasDivRegion.store((hasAnyDiv || divRegionsCount > 0) ? true : false, std::memory_order_release);

    // Activate Top/Bottom Seated Split automatically whenever Duo inner display is Portrait (669x951),
    // whether driven by hingeStatus == 2, Div == 1, or upright Portrait inner bounds; exit immediately when Landscape!
    const BOOL isSeatedSplit = isInnerScreen && (rootView.bounds.size.height > rootView.bounds.size.width);
    if (!isSeatedSplit) {
        return NO;
    }

    CGRect topRect = CGRectZero;
    CGRect botRect = CGRectZero;
    return [self computeDuoSplitRectsForRootView:rootView outTopRect:&topRect outBottomRect:&botRect];
}

- (void)evaluateDuoSeatedModeWithDebounce:(BOOL)debounce {
    UIWindow *win = self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
    [self detectFoldableHardwareFromWindow:win];

    if (!g_isFoldableDevice.load(std::memory_order_acquire)) {
        if (self.duoSeatedModeActive) {
            [self applyDuoSeatedModeActive:NO];
        }
        return;
    }

    UIView *rootView = (win && win.rootViewController) ? win.rootViewController.view : win;
    if (!rootView) return;

    const BOOL shouldEnable = [self shouldEnableDuoSeatedModeForWindow:win];

    if (shouldEnable == self.duoSeatedModeActive) {
        [self.duoDebounceTimer invalidate];
        self.duoDebounceTimer = nil;
        self.duoPendingTargetValid = NO;
        // If already active and root bounds/fold rect shifted cleanly, update split frames in place
        if (shouldEnable && !CGRectEqualToRect(self.duoLastRootBounds, rootView.bounds)) {
            [self applyDuoSeatedModeActive:YES];
        }
        return;
    }

    if (!debounce) {
        [self.duoDebounceTimer invalidate];
        self.duoDebounceTimer = nil;
        self.duoPendingTargetValid = NO;
        [self applyDuoSeatedModeActive:shouldEnable];
        return;
    }

    // 250ms hysteresis debounce to avoid jitter while folding/unfolding
    if (self.duoPendingTargetValid && self.duoPendingTargetSeated == shouldEnable && self.duoDebounceTimer != nil) {
        return;
    }
    [self.duoDebounceTimer invalidate];
    self.duoDebounceTimer = nil;
    self.duoPendingTargetSeated = shouldEnable;
    self.duoPendingTargetValid = YES;

    __weak typeof(self) weakSelf = self;
    self.duoDebounceTimer = [NSTimer scheduledTimerWithTimeInterval:kDuoSeatedDebounceSeconds
                                                            repeats:NO
                                                              block:^(__unused NSTimer *timer) {
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        const BOOL target = strongSelf.duoPendingTargetSeated;
        strongSelf.duoDebounceTimer = nil;
        strongSelf.duoPendingTargetValid = NO;
        [strongSelf applyDuoSeatedModeActive:target];
    }];
}

- (void)applyDuoSeatedModeActive:(BOOL)active {
    // C++ RAII scope guard + @finally: guarantees MARATHON_PARK_DUO_TRANSITION unparks on any return or exception!
    struct DuoSeatedVideoParkGuard {
        bool parked = false;
        void park() {
            if (!parked) {
                MarathonIOS_SetMetalParkReason(MARATHON_PARK_DUO_TRANSITION, true);
                parked = true;
            }
        }
        void unpark() {
            if (parked) {
                MarathonIOS_SetMetalParkReason(MARATHON_PARK_DUO_TRANSITION, false);
                parked = false;
            }
        }
        ~DuoSeatedVideoParkGuard() { unpark(); }
    } parkGuard;

    @try {
        [self.duoDebounceTimer invalidate];
        self.duoDebounceTimer = nil;
        self.duoPendingTargetValid = NO;

        UIWindow *win = self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
        UIViewController *phoneVC = self.duoRootVC ?: (win ? win.rootViewController : nil);
        if (!win || !phoneVC) return;

        // Ensure window & root host frame match live bounds safely (never swap W/H via rotated win.frame!)
        CGRect liveSceneBounds = (win.windowScene != nil &&
                                  win.windowScene.coordinateSpace.bounds.size.width >= 64.0 &&
                                  win.windowScene.coordinateSpace.bounds.size.height >= 64.0)
            ? win.windowScene.coordinateSpace.bounds
            : win.bounds;
        if (liveSceneBounds.size.width < 64.0 || liveSceneBounds.size.height < 64.0) {
            return;
        }
        KronosSyncWindowFrameSafely(win, liveSceneBounds);

        // ZERO REPARENTING of rootVC.view, sdlView, or metalView: leave SDL3's view hierarchy 100% intact!
        UIView *rootView = phoneVC.view ?: win;
        if (!rootView) return;

        if (active) {
            if (self.tvGamepadMode || MarathonIOS_IsTVModeActive()) {
                return;
            }
            KronosSyncRootViewFrameSafely(rootView, win);

            UIView *metalView = self.duoMetalView ?: FindGameMetalView(self);
            // Defer cleanly during early boot before SDL_uikitmetalview is attached or laid out
            if (!metalView || metalView == self ||
                rootView.bounds.size.width < 64.0 || rootView.bounds.size.height < 64.0 ||
                (metalView.bounds.size.width < 1.0 && metalView.bounds.size.height < 1.0 &&
                 metalView.frame.size.width < 1.0 && metalView.frame.size.height < 1.0)) {
                static int s_earlyDeferRetries = 0;
                if (s_earlyDeferRetries < 12) {
                    s_earlyDeferRetries++;
                    __weak typeof(self) weakSelf = self;
                    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.10 * NSEC_PER_SEC)),
                                   dispatch_get_main_queue(), ^{
                        MarathonTouchOverlayView *strongSelf = weakSelf;
                        if (!strongSelf || strongSelf.tvGamepadMode || MarathonIOS_IsTVModeActive()) return;
                        [strongSelf evaluateDuoSeatedModeWithDebounce:NO];
                    });
                }
                return;
            }

            CGRect topRect = CGRectZero;
            CGRect botRect = CGRectZero;
            CGRect hingeRect = CGRectZero;
            if (![self computeDuoSplitRectsForRootView:rootView outTopRect:&topRect outBottomRect:&botRect outHingeRect:&hingeRect] ||
                topRect.size.width < 64.0 || topRect.size.height < 64.0 ||
                botRect.size.width < 64.0 || botRect.size.height < 64.0) {
                if (self.duoSeatedModeActive) {
                    [self applyDuoSeatedModeActive:NO];
                }
                return;
            }

            const BOOL wasActive = self.duoSeatedModeActive;
            const BOOL metalIsRootView = (metalView == rootView);
            const CGRect targetMetalFrame = (!metalIsRootView && metalView.superview != nil && metalView.superview != rootView)
                ? [rootView convertRect:topRect toView:metalView.superview]
                : topRect;

            // Avoid redundant Metal park/resync when already active with identical split rects
            if (wasActive &&
                CGRectEqualToRect(self.duoLastRootBounds, rootView.bounds) &&
                (metalIsRootView || CGRectEqualToRect(metalView.frame, targetMetalFrame)) &&
                CGRectEqualToRect(self.frame, botRect) &&
                self.seatedChassisBackdropView != nil &&
                self.seatedChassisBackdropView.superview == rootView &&
                !self.seatedChassisBackdropView.hidden) {
                return;
            }

            // CRITICAL: Clear every active virtual stick/button before re-laying out on transition!
            if (!wasActive) {
                [self resetAllInputs];
                self.duoRootVC = phoneVC;
                self.duoMetalView = metalView;
                self.duoOriginalMetalSuperview = metalView.superview;
                self.duoMetalWasRootVCView = metalIsRootView;
                self.duoOverlayWasInMetalView = (self.superview == metalView);
                self.duoOriginalMetalFrame = metalView.frame;
                self.duoOriginalMetalAutoresizing = metalView.autoresizingMask;
                self.duoOriginalHostBgColor = rootView.backgroundColor;
            }

            // Clean matte navy base on rootVC.view + non-interactive Kronos clamshell chassis strictly BELOW metalView!
            // NEVER call removeFromSuperview / addSubview: / insertSubview: on rootVC.view, sdlView, or metalView!
            rootView.backgroundColor = [UIColor colorWithRed:0.086 green:0.129 blue:0.200 alpha:1.0];

            if (!self.seatedChassisBackdropView) {
                KronosSeatedChassisBackdropView *chassis = [[KronosSeatedChassisBackdropView alloc] initWithFrame:rootView.bounds];
                chassis.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
                self.seatedChassisBackdropView = chassis;
            }
            self.seatedChassisBackdropView.frame = rootView.bounds;
            self.seatedChassisBackdropView.hidden = NO;
            if (self.seatedChassisBackdropView != rootView &&
                ![rootView isDescendantOfView:self.seatedChassisBackdropView] &&
                self.seatedChassisBackdropView.superview != rootView) {
                [self.seatedChassisBackdropView removeFromSuperview];
                if (!metalIsRootView && metalView.superview == rootView) {
                    [rootView insertSubview:self.seatedChassisBackdropView belowSubview:metalView];
                } else {
                    [rootView insertSubview:self.seatedChassisBackdropView atIndex:0];
                }
            }
            [self.seatedChassisBackdropView configureWithScreenFrame:topRect hingeRect:hingeRect theme:self.activeTheme];

            // Attach ONLY the bottom controller deck (self) inside rootView with strict anti-cycle ancestor check!
            if (self != rootView && ![rootView isDescendantOfView:self] && self.superview != rootView) {
                [self removeFromSuperview];
                [rootView addSubview:self];
            }

            self.duoLastRootBounds = rootView.bounds;

            g_duoGameViewportX.store(static_cast<float>(topRect.origin.x), std::memory_order_release);
            g_duoGameViewportY.store(static_cast<float>(topRect.origin.y), std::memory_order_release);
            g_duoGameViewportW.store(static_cast<float>(topRect.size.width), std::memory_order_release);
            g_duoGameViewportH.store(static_cast<float>(topRect.size.height), std::memory_order_release);
            g_duoSeatedModeActive.store(true, std::memory_order_release);
            self.duoSeatedModeActive = YES;

            const BOOL metalDimsChanged =
                (metalIsRootView ||
                 std::fabs(metalView.frame.origin.x - targetMetalFrame.origin.x) > 0.5 ||
                 std::fabs(metalView.frame.origin.y - targetMetalFrame.origin.y) > 0.5 ||
                 std::fabs(metalView.frame.size.width - targetMetalFrame.size.width) > 0.5 ||
                 std::fabs(metalView.frame.size.height - targetMetalFrame.size.height) > 0.5 ||
                 !wasActive);

            // Park Render Thread ONLY when Metal viewport origin or dimensions change (guaranteed unpark in @finally + RAII!)
            if (metalDimsChanged) {
                parkGuard.park();
            }

            if (!metalIsRootView) {
                metalView.autoresizingMask = UIViewAutoresizingNone;
                metalView.translatesAutoresizingMaskIntoConstraints = YES;
                metalView.frame = targetMetalFrame;
                metalView.layer.cornerRadius = 6.0;
                metalView.layer.masksToBounds = YES;
            }

            // Position the opaque TV-Mode style controller deck strictly inside bottomZone (below the crease)
            self.autoresizingMask = UIViewAutoresizingNone;
            self.translatesAutoresizingMaskIntoConstraints = YES;
            self.frame = botRect;
            if (self.superview == rootView) {
                [rootView bringSubviewToFront:self];
            }

            [self.idleFadeTimer invalidate];
            self.idleFadeTimer = nil;
            self.isIdleFaded = NO;

            if (!metalIsRootView) {
                [metalView setNeedsLayout];
                [metalView layoutIfNeeded];
                // Re-assert exact centered Seated origin & size (32,52,604,340) BEFORE resuming Metal
                // in case SDL_uikitmetalview / rootView layout attempted to snap origin back to (0,0)!
                if (!CGRectEqualToRect(metalView.frame, targetMetalFrame)) {
                    metalView.frame = targetMetalFrame;
                }
            }
            if (metalDimsChanged) {
                CAMetalLayer *ml = FindCAMetalLayerInView(metalView);
                const CGRect targetLayerBounds = metalIsRootView
                    ? topRect
                    : metalView.bounds;
                if (ml && targetLayerBounds.size.width >= 64.0 && targetLayerBounds.size.height >= 64.0) {
                    UIScreen *scr = (win && win.windowScene && win.windowScene.screen) ? win.windowScene.screen
                        : ((win && win.screen) ? win.screen : [UIScreen mainScreen]);
                    CGFloat nativeScale = (scr && scr.nativeScale > 0.0) ? scr.nativeScale
                        : ((scr && scr.scale > 0.0) ? scr.scale : 2.0);
                    CGFloat effScale = static_cast<CGFloat>(MarathonIOS_GetEffectiveContentScale(static_cast<double>(nativeScale)));
                    if (effScale <= 0.0) effScale = nativeScale;
                    const uint32_t drwW = static_cast<uint32_t>(std::lround(targetLayerBounds.size.width * effScale));
                    const uint32_t drwH = static_cast<uint32_t>(std::lround(targetLayerBounds.size.height * effScale));
                    if (drwW >= 64 && drwH >= 64) {
                        ml.frame = targetLayerBounds;
                        MarathonIOS_MetalFXResizeLayerAtomically((__bridge void *)ml, static_cast<double>(nativeScale), drwW, drwH);
                    }
                }
            }
            [self applyInputDeviceVisibility];
            [self.gearButton.layer removeAllAnimations];
            self.gearButton.hidden = NO;
            self.gearButton.alpha = 1.0;
            [self bringSubviewToFront:self.gearButton];
            [self bringSubviewToFront:self.quickBarView];
            [self refreshQuickBarLabels];
            self.pendingLayoutSource = "SEATED_ENTER";
            [self setNeedsLayout];
            [self layoutIfNeeded];
            if (!metalIsRootView && !CGRectEqualToRect(metalView.frame, targetMetalFrame)) {
                metalView.frame = targetMetalFrame;
            }
            [self.gearButton setNeedsLayout];
            [self.gearButton layoutIfNeeded];
            [self.gearButton.gearRingView setNeedsDisplay];
            [self.gearButton.emblemView setNeedsDisplay];

            parkGuard.unpark();

            if (!wasActive) {
                char duoMsg[224];
                std::snprintf(duoMsg, sizeof(duoMsg),
                    "iPhone Duo Seated Mode ENABLED — top16x9=(%.0f,%.0f %.0fx%.0f) bottomDeck=(%.0f,%.0f %.0fx%.0f) st=%d deg=%.0f",
                    (double)topRect.origin.x, (double)topRect.origin.y, (double)topRect.size.width, (double)topRect.size.height,
                    (double)botRect.origin.x, (double)botRect.origin.y, (double)botRect.size.width, (double)botRect.size.height,
                    g_duoHingeStatus.load(std::memory_order_acquire),
                    (double)g_duoHingeAngleDeg.load(std::memory_order_acquire));
                MarathonIOS_LogLine("DUO", duoMsg);
                [self showToast:MarathonIOSLocalizedString(@"duo_toast_on") duration:2.4];
            }
            return;
        }

        // Reverting ON -> OFF: cleanly restore full-screen widescreen Metal view + transparent overlay (ZERO reparenting!)
        if (!self.duoSeatedModeActive && !g_duoSeatedModeActive.load(std::memory_order_acquire)) {
            if (self.seatedChassisBackdropView) {
                self.seatedChassisBackdropView.hidden = YES;
                [self.seatedChassisBackdropView removeFromSuperview];
            }
            return;
        }

        // CRITICAL: Clear every active virtual input before restoring widescreen layout!
        [self resetAllInputs];

        g_duoSeatedModeActive.store(false, std::memory_order_release);
        g_duoGameViewportX.store(0.0f, std::memory_order_release);
        g_duoGameViewportY.store(0.0f, std::memory_order_release);
        g_duoGameViewportW.store(0.0f, std::memory_order_release);
        g_duoGameViewportH.store(0.0f, std::memory_order_release);
        self.duoSeatedModeActive = NO;
        self.duoPhysicalControllerActive = NO;
        self.duoLastRootBounds = CGRectZero;

        // Hide & detach ONLY the Seated clamshell chassis backdrop (NEVER touch metalView/rootVC.view hierarchy!)
        if (self.seatedChassisBackdropView) {
            self.seatedChassisBackdropView.hidden = YES;
            [self.seatedChassisBackdropView removeFromSuperview];
        }

        // Park Render Thread across widescreen restore (guaranteed unpark in @finally + RAII!)
        parkGuard.park();

        if (self.duoOriginalHostBgColor) {
            rootView.backgroundColor = self.duoOriginalHostBgColor;
        } else {
            rootView.backgroundColor = [UIColor blackColor];
        }
        KronosSyncRootViewFrameSafely(rootView, win);

        UIView *metalView = self.duoMetalView ?: FindGameMetalView(self);
        if (metalView) {
            const BOOL metalIsRootView = (metalView == rootView);
            if (!metalIsRootView) {
                CGRect restoreBounds = (metalView.superview &&
                                        metalView.superview.bounds.size.width >= 64.0 &&
                                        metalView.superview.bounds.size.height >= 64.0)
                    ? metalView.superview.bounds
                    : rootView.bounds;
                if (restoreBounds.size.width < 64.0 || restoreBounds.size.height < 64.0) {
                    restoreBounds = liveSceneBounds;
                }
                metalView.layer.cornerRadius = 0.0;
                metalView.layer.masksToBounds = NO;
                metalView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
                metalView.translatesAutoresizingMaskIntoConstraints = YES;
                metalView.frame = restoreBounds;
                [metalView setNeedsLayout];
                [metalView layoutIfNeeded];
            }
            CAMetalLayer *ml = FindCAMetalLayerInView(metalView);
            const CGRect restoreLayerBounds = metalIsRootView ? rootView.bounds : metalView.bounds;
            if (ml && restoreLayerBounds.size.width >= 64.0 && restoreLayerBounds.size.height >= 64.0) {
                UIScreen *scr = (win && win.windowScene && win.windowScene.screen) ? win.windowScene.screen
                    : ((win && win.screen) ? win.screen : [UIScreen mainScreen]);
                CGFloat nativeScale = (scr && scr.nativeScale > 0.0) ? scr.nativeScale
                    : ((scr && scr.scale > 0.0) ? scr.scale : 2.0);
                CGFloat effScale = static_cast<CGFloat>(MarathonIOS_GetEffectiveContentScale(static_cast<double>(nativeScale)));
                if (effScale <= 0.0) effScale = nativeScale;
                const uint32_t drwW = static_cast<uint32_t>(std::lround(restoreLayerBounds.size.width * effScale));
                const uint32_t drwH = static_cast<uint32_t>(std::lround(restoreLayerBounds.size.height * effScale));
                if (drwW >= 64 && drwH >= 64) {
                    ml.frame = restoreLayerBounds;
                    MarathonIOS_MetalFXResizeLayerAtomically((__bridge void *)ml, static_cast<double>(nativeScale), drwW, drwH);
                }
            }
        }

        // Restore overlay to full-screen transparent Landscape frame inside rootView (strict anti-cycle guard)
        if (self != rootView && ![rootView isDescendantOfView:self]) {
            if (self.superview != rootView) {
                [self removeFromSuperview];
                [rootView addSubview:self];
            }
            self.frame = rootView.bounds;
            self.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
            [rootView bringSubviewToFront:self];
        }

        self.duoMetalView = nil;
        self.duoOriginalMetalSuperview = nil;
        self.duoRootVC = nil;
        self.duoOriginalHostBgColor = nil;

        if (!self.tvGamepadMode) {
            self.tvOledBlackoutView.alpha = 0.0;
            self.tvOledBlackoutView.hidden = YES;
            self.tvBackdropView.alpha = 0.0;
            self.tvBackdropView.hidden = YES;
        }

        [self applyInputDeviceVisibility];
        if (!self.hidden && !self.gearOnlyControllerMode && !self.tvGamepadMode) {
            self.controlsContainer.hidden = NO;
            self.controlsContainer.alpha = self.preferredOpacity;
            self.gearButton.hidden = NO;
            self.gearButton.alpha = self.preferredOpacity;
            [self wakeControlsAnimated:NO];
        }
        [self refreshQuickBarLabels];
        self.pendingLayoutSource = "SEATED_EXIT";
        [self setNeedsLayout];
        [self layoutIfNeeded];
        [self scheduleIdleFadeTimer];

        parkGuard.unpark();

        MarathonIOS_LogLine("DUO", "iPhone Duo Seated Mode DISABLED — full-screen widescreen restored cleanly");
        if (!self.tvGamepadMode) {
            [self showToast:MarathonIOSLocalizedString(@"duo_toast_off") duration:2.2];
        }
    } @catch (NSException *ex) {
        char errMsg[224];
        std::snprintf(errMsg, sizeof(errMsg),
            "applyDuoSeatedModeActive caught NSException: %s (%s)",
            ex.name ? ex.name.UTF8String : "unknown",
            ex.reason ? ex.reason.UTF8String : "none");
        MarathonIOS_LogLine("DUO", errMsg);
    } @finally {
        parkGuard.unpark();
    }
}

- (void)onExternalDisplayChanged:(NSNotification *)note {
    const BOOL explicitDisconnect = [note.userInfo[@"disconnected"] boolValue];
    UIWindowScene *notifiedScene = [note.object isKindOfClass:[UIWindowScene class]] ? (UIWindowScene *)note.object : nil;
    UIWindow *notifiedWindow = [note.userInfo[@"window"] isKindOfClass:[UIWindow class]] ? (UIWindow *)note.userInfo[@"window"] : nil;
    if (notifiedScene && ![notifiedScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) {
        g_registeredExternalWindowScene = notifiedScene;
        if (notifiedWindow && notifiedWindow.windowScene == notifiedScene) {
            g_registeredExternalWindow = notifiedWindow;
        }
    }
    dispatch_async(dispatch_get_main_queue(), ^{
        // Always update TV Mode availability even while Control Center is open (UIApplicationStateInactive)
        // so hot-plugging AirPlay mid-game is NEVER dropped! (Window mutations remain guarded inside.)
        [self refreshExternalDisplayAvailabilitySilent:NO];
        if (![self isAppForegroundActive]) {
            return;
        }
        // If AirPlay/HDMI disconnected while TV Mode is active, immediately restore video to iPhone & disable accessory
        if (explicitDisconnect && (self.tvGamepadMode || self.tvExternalWindow != nil)) {
            UIWindowScene *remainingScene = FindExternalWindowScene();
            UIScreen *remainingScreen = remainingScene ? remainingScene.screen : FindExternalScreen();
            if (!remainingScene && !remainingScreen) {
                [self disableTVModeWithNotify:NO];
                [self showToast:MarathonIOSLocalizedString(@"tv_toast_disconnected") duration:3.5];
                return;
            }
        }
        // Complete pending iOS 27 UISceneAccessory handoff ONLY once a real external UIWindowScene connects on iOS 27+!
        // While pendingEnableTVMode == YES, NEVER reset externalDisplayRegistration.enabled = NO on transient
        // AirPlay mirroring -> external-scene renegotiation blips; let the 2.5s timeout guard own cancellation cleanly!
        if (self.pendingEnableTVMode && !self.tvGamepadMode) {
            BOOL requiresExternalScene = NO;
            if (@available(iOS 27.0, *)) {
                requiresExternalScene = YES;
            }
            UIWindowScene *readyScene = FindExternalWindowScene();
            UIScreen *readyScreen = readyScene ? readyScene.screen : FindExternalScreen();
            BOOL sceneReady = requiresExternalScene ? (readyScene != nil) : (readyScene != nil || readyScreen != nil);
            if (sceneReady) {
                self.pendingEnableTVMode = NO;
                self.pendingEnableTVModeGeneration += 1;
                [self enableTVMode];
                return;
            }
        }
        if (self.tvGamepadMode) {
            UIWindowScene *extScene = FindExternalWindowScene();
            UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
            BOOL requiresExternalScene = NO;
            if (@available(iOS 27.0, *)) {
                requiresExternalScene = YES;
            }
            BOOL hasValidTarget = requiresExternalScene ? (extScene != nil) : (extScene != nil || extScreen != nil);
            if (hasValidTarget) {
                BOOL sceneChanged = (extScene != nil && self.tvExternalWindow.windowScene != extScene);
                if (!self.tvExternalWindow || sceneChanged) {
                    MarathonIOS_VideoParkForDisplaySwap(true);
                    [self attachMetalViewToExternalDisplay:self.tvMovedMetalView scene:extScene screen:extScreen];
                    if ([self isAppForegroundActive]) {
                        MarathonIOS_VideoParkForDisplaySwap(false);
                        self.tvResumeGeneration += 1;
                        [self scheduleTVSwapChainFollowUpNudgesForGeneration:self.tvResumeGeneration];
                    }
                } else {
                    [self syncTVMetalLayerDrawableForWindow:self.tvExternalWindow screen:extScreen];
                }
            }
        }
    });
}

- (void)onAppWillResignActive:(NSNotification *)note {
    (void)note;
    [self resetAllInputs];
}

- (void)onAppDidEnterBackground:(NSNotification *)note {
    (void)note;
    [self resetAllInputs];
    if (self.twoPlayerEnabled) {
        MarathonIOS_P2SetAppInBackground(true);
    }
    if (self.wirelessCastTVMode || KronosCastIsStreaming()) {
        KronosCastDisconnect();
        [self setWirelessCastTVModeActive:NO deviceName:nil];
        MarathonIOS_LogLine("TVMODE", "Background/lock detected — disconnected Wireless TV Cast cleanly");
    } else if (self.tvGamepadMode) {
        // CRITICAL: Tear down external TV UIWindow while keeping tvPhoneHostView intact so AirPlay/WindowServer
        // NEVER leaves a dead orphaned CAMetalLayer surface across screen lock or app switch!
        self.tvResumeGeneration += 1;
        self.tvModeSuspendedForBackground = YES;
        MarathonIOS_VideoParkForDisplaySwap(true);
        [self teardownTVExternalWindowOnly];
        MarathonIOS_LogLine("TVMODE", "Background/lock detected — parked Metal & tore down external TV window safely");
    }
}

- (void)onAppDidBecomeActive:(NSNotification *)note {
    (void)note;
    dispatch_async(dispatch_get_main_queue(), ^{
        [self ensureExternalDisplayAccessoryAttachedOnWindow:self.window];
        if (self.twoPlayerEnabled) {
            MarathonIOS_P2SetAppInBackground(false);
            MarathonIOS_P2EnsureAlive();
        }
        if (self.tvGamepadMode && !self.wirelessCastTVMode) {
            KronosSetExternalDisplayAccessoryEnabled(YES);
            self.tvResumeGeneration += 1;
            uint64_t gen = self.tvResumeGeneration;
            [self resumeTVModeAfterForegroundActivationWithAttempt:0 generation:gen];
        } else {
            // Re-poll immediately + short delayed follow-ups after Control Center dismisses AirPlay Screen Mirroring
            [self.externalDisplayAccessoryVC requestPropertiesUpdate];
            [self refreshExternalDisplayAvailabilitySilent:NO];
            __weak typeof(self) weakActiveSelf = self;
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.40 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                [weakActiveSelf.externalDisplayAccessoryVC requestPropertiesUpdate];
                [weakActiveSelf refreshExternalDisplayAvailabilitySilent:NO];
            });
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(1.10 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                [weakActiveSelf.externalDisplayAccessoryVC requestPropertiesUpdate];
                [weakActiveSelf refreshExternalDisplayAvailabilitySilent:NO];
            });
            UIWindow *activeWin = self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
            if ([self detectFoldableHardwareFromWindow:activeWin]) {
                [self syncDuoPortraitOrientationSupportOnWindow:activeWin];
                [self evaluateDuoSeatedModeWithDebounce:NO];
            }
            [self syncMetalDrawableSizeIfAspectDriftedForReason:"APP_ACTIVE"];
            self.pendingLayoutSource = "APP_ACTIVE";
            [self setNeedsLayout];
        }
    });
}

- (void)safeAreaInsetsDidChange {
    [super safeAreaInsetsDidChange];
    self.pendingLayoutSource = "SAFE_AREA";
    [self setNeedsLayout];
}

- (void)layoutSubviews {
    [super layoutSubviews];
    // Non-Seated full-screen mode: ALWAYS align self.frame strictly to rootVC.view.bounds BEFORE reading (W, H)
    // so controls are NEVER laid out from stale or swapped orientation dimensions!
    UIWindow *layoutWin = self.window ?: (UIWindow *)self.duoHingeHostView ?: FindActiveAppWindow();
    UIView *layoutRootView = (layoutWin && layoutWin.rootViewController && layoutWin.rootViewController.view)
        ? layoutWin.rootViewController.view
        : self.superview;
    if (!self.duoSeatedModeActive && !self.tvGamepadMode &&
        layoutRootView && self.superview == layoutRootView &&
        layoutRootView.bounds.size.width >= 64.0 && layoutRootView.bounds.size.height >= 64.0) {
        if (std::fabs(self.frame.origin.x - layoutRootView.bounds.origin.x) > 1.0 ||
            std::fabs(self.frame.origin.y - layoutRootView.bounds.origin.y) > 1.0 ||
            std::fabs(self.frame.size.width - layoutRootView.bounds.size.width) > 1.0 ||
            std::fabs(self.frame.size.height - layoutRootView.bounds.size.height) > 1.0) {
            self.frame = layoutRootView.bounds;
        }
    }
    // Derive (W, H) strictly from self.bounds.size (single source of truth for both Fullscreen & Seated lower deck)
    CGFloat w = self.bounds.size.width;
    CGFloat h = self.bounds.size.height;
    if (w <= 0 || h <= 0) return;

    // Re-apply instant touch delivery, edge-gesture deferral, control wake, & drawable sync after bounds changes
    if (std::fabs(w - self.lastConfiguredBoundsSize.width) > 1.0 ||
        std::fabs(h - self.lastConfiguredBoundsSize.height) > 1.0) {
        self.lastConfiguredBoundsSize = CGSizeMake(w, h);
        if (self.window) {
            ConfigureInstantTouchDelivery(self.window, self.superview);
        }
        if (self.superview) {
            [self.superview bringSubviewToFront:self];
        }
        // Wake/unhide virtual controls on Folded/Unfolded/Seated transitions when Touch mode is active (no physical controller)
        if (!self.hidden && !self.gearOnlyControllerMode && !self.tvGamepadMode &&
            !(self.duoSeatedModeActive && self.duoPhysicalControllerActive)) {
            const CGFloat wakeAlpha = self.duoSeatedModeActive ? 1.0 : self.preferredOpacity;
            self.controlsContainer.hidden = NO;
            self.controlsContainer.alpha = wakeAlpha;
            self.gearButton.hidden = NO;
            self.gearButton.alpha = wakeAlpha;
            self.isIdleFaded = NO;
        }
        // Re-evaluate Duo Seated split bounds & check drawable aspect drift after window resize / rotation
        if (!self.tvGamepadMode) {
            __weak typeof(self) weakLayoutSelf = self;
            dispatch_async(dispatch_get_main_queue(), ^{
                MarathonTouchOverlayView *strongSelf = weakLayoutSelf;
                if (!strongSelf) return;
                [strongSelf syncMetalDrawableSizeIfAspectDriftedForReason:"LAYOUT_BOUNDS_CHANGE"];
            });
            UIWindow *win = layoutWin;
            if ([self detectFoldableHardwareFromWindow:win]) {
                UIView *rootView = (win && win.rootViewController) ? win.rootViewController.view : win;
                const BOOL wantsSeated = [self shouldEnableDuoSeatedModeForWindow:win];
                if (wantsSeated != self.duoSeatedModeActive ||
                    (wantsSeated && rootView && !CGRectEqualToRect(rootView.bounds, self.duoLastRootBounds))) {
                    dispatch_async(dispatch_get_main_queue(), ^{
                        [self evaluateDuoSeatedModeWithDebounce:NO];
                    });
                }
            }
        }
    }

    // Keep controlsContainer & backdrop strictly locked to self.bounds on EVERY layout pass!
    self.controlsContainer.frame = self.bounds;
    self.tvBackdropView.frame = self.bounds;
    self.tvOledBlackoutView.frame = self.bounds;

    // While Seated Mode is active, enforce centered 16:9 metalView origin & size (e.g. 32,52,604,340) on every layout pass
    if (self.duoSeatedModeActive && !self.tvGamepadMode) {
        UIView *seatedMetal = self.duoMetalView ?: FindGameMetalView(self);
        const float dx = g_duoGameViewportX.load(std::memory_order_acquire);
        const float dy = g_duoGameViewportY.load(std::memory_order_acquire);
        const float dw = g_duoGameViewportW.load(std::memory_order_acquire);
        const float dh = g_duoGameViewportH.load(std::memory_order_acquire);
        if (seatedMetal && seatedMetal != layoutRootView && CGAffineTransformIsIdentity(seatedMetal.transform) &&
            dw >= 64.0f && dh >= 64.0f) {
            CGRect topRect = CGRectMake((CGFloat)dx, (CGFloat)dy, (CGFloat)dw, (CGFloat)dh);
            CGRect targetMF = (seatedMetal.superview != nil && seatedMetal.superview != layoutRootView && layoutRootView != nil)
                ? [layoutRootView convertRect:topRect toView:seatedMetal.superview]
                : topRect;
            if (std::fabs(seatedMetal.frame.origin.x - targetMF.origin.x) > 0.5 ||
                std::fabs(seatedMetal.frame.origin.y - targetMF.origin.y) > 0.5 ||
                std::fabs(seatedMetal.frame.size.width - targetMF.size.width) > 0.5 ||
                std::fabs(seatedMetal.frame.size.height - targetMF.size.height) > 0.5) {
                seatedMetal.frame = targetMF;
            }
        }
    }

    UIEdgeInsets safe = self.safeAreaInsets;
    const BOOL tvMode = self.tvGamepadMode;
    const BOOL duoMode = self.duoSeatedModeActive && !tvMode;
    self.tvBackdropView.showsTopHingeDivider = duoMode;

    // Guarantee tvBackdropView is ALWAYS hidden outside TV Mode and active Duo Seated Mode!
    if (!tvMode && !duoMode) {
        self.tvBackdropView.hidden = YES;
        self.tvBackdropView.alpha = 0.0;
        self.tvOledBlackoutView.hidden = YES;
        self.tvOledBlackoutView.alpha = 0.0;
    }

    // PASS 2 (Task 3): Fully dynamic, mathematically collision-free layout across ALL screen sizes
    // (Folded Duo 678x466 safe.l=84, Unfolded Duo 951x669, Duo Seated half-screen TV-style deck, iPhone 16 Pro 874x402, iPad)
    const CGFloat usableW = MAX(280.0, w - safe.left - safe.right);
    const CGFloat usableH = MAX(200.0, h - safe.top - safe.bottom);
    const BOOL isCompact = (usableW < 720.0 || usableH < 430.0);
    self.isCompactLayout = isCompact;

    // Ergonomic "Thumb Arc" shoulder/trigger layout ONLY on tall landscape screens
    // (iPhone Duo Unfolded ~951x669pt & iPads in landscape; leaves standard iPhones, Folded Duo, Seated Mode & TV Mode 100% untouched!)
    const BOOL thumbArcMode = (!tvMode && !duoMode && usableW > usableH && usableH >= 500.0);
    self.isThumbArcLayout = thumbArcMode;

    // CRITICAL: Always reset shoulder/trigger transforms to Identity BEFORE assigning frames so transitioning
    // out of Thumb Arc mode (e.g. Duo Unfolded -> Folded / Seated / TV) NEVER corrupts UIView frames or hitboxes!
    self.btnLB.baseRotationRadians = 0.0;
    self.btnLT.baseRotationRadians = 0.0;
    self.btnRB.baseRotationRadians = 0.0;
    self.btnRT.baseRotationRadians = 0.0;
    self.btnLB.transform = CGAffineTransformIdentity;
    self.btnLT.transform = CGAffineTransformIdentity;
    self.btnRB.transform = CGAffineTransformIdentity;
    self.btnRT.transform = CGAffineTransformIdentity;

    const CGFloat leftEdge   = MAX(safe.left, duoMode ? 12.0 : 16.0) + (duoMode ? 4.0 : 6.0);
    const CGFloat rightEdge  = w - (MAX(safe.right, duoMode ? 12.0 : 16.0) + (duoMode ? 4.0 : 6.0));
    const CGFloat topSpanW   = MAX(260.0, rightEdge - leftEdge);
    // Center BACK / Gear / START inside the USABLE horizontal span (NOT raw w*0.5 when safeAreaInsets is asymmetric!)
    const CGFloat topCenterX = leftEdge + topSpanW * 0.5;
    const CGFloat topPad     = duoMode ? 14.0 : (MAX(safe.top, 12.0) + 6.0);
    const CGFloat bottomPad  = duoMode ? (MAX(safe.bottom, 12.0) + 6.0) : (MAX(safe.bottom, 12.0) + 8.0);

    auto clampF = [](CGFloat v, CGFloat lo, CGFloat hi) -> CGFloat {
        return (v < lo) ? lo : ((v > hi) ? hi : v);
    };

    // Top bar target dimensions scaled proportionally to usable topSpanW
    // Duo Seated lower deck adopts the exact TV-Mode style controller deck proportions & bold typography!
    CGFloat shW = 0.0, shH = 0.0, menuW = 0.0, menuH = 0.0, gearSize = 0.0;
    CGFloat shGap = 6.0, gearGap = 8.0;
    if (tvMode) {
        shW      = std::round(clampF(topSpanW * 0.125, 54.0, isCompact ? 94.0 : 114.0));
        shH      = std::round(clampF(usableH * 0.145, 36.0, isCompact ? 48.0 : 56.0));
        menuW    = std::round(clampF(topSpanW * 0.105, 50.0, isCompact ? 78.0 : 90.0));
        menuH    = isCompact ? 38.0 : 42.0;
        gearSize = std::round(clampF(topSpanW * 0.072, 42.0, isCompact ? 48.0 : 54.0));
        shGap    = 8.0;
        gearGap  = 10.0;
    } else if (duoMode) {
        shW      = std::round(clampF(topSpanW * 0.125, 54.0, isCompact ? 90.0 : 104.0));
        shH      = std::round(clampF(usableH * 0.135, 36.0, isCompact ? 46.0 : 52.0));
        menuW    = std::round(clampF(topSpanW * 0.105, 50.0, isCompact ? 74.0 : 84.0));
        menuH    = isCompact ? 36.0 : 40.0;
        gearSize = std::round(clampF(topSpanW * 0.068, 40.0, 44.0));
        shGap    = 8.0;
        gearGap  = 10.0;
    } else {
        shW      = std::round(clampF(topSpanW * 0.098, 48.0, isCompact ? 68.0 : 78.0));
        shH      = std::round(clampF(usableH * 0.095, 32.0, isCompact ? 36.0 : 42.0));
        menuW    = std::round(clampF(topSpanW * 0.092, 46.0, isCompact ? 64.0 : 74.0));
        menuH    = isCompact ? 30.0 : 34.0;
        gearSize = std::round(clampF(topSpanW * 0.064, 38.0, isCompact ? 44.0 : 48.0));
        shGap    = std::round(clampF(topSpanW * 0.013, 6.0, 10.0));
        gearGap  = std::round(clampF(topSpanW * 0.015, 8.0, 14.0));
    }

    // Hard top-bar non-overlap invariant:
    // Outside Thumb Arc: [LB] [LT] ... [BACK] (Gear) [START] ... [RT] [RB]
    // Inside Thumb Arc: Top bar holds ONLY [BACK] (Gear) [START], keeping top-left HUD & top-right minimap 100% clear!
    if (!thumbArcMode) {
        const CGFloat outerMinGap = 8.0;
        const CGFloat minGapsSum  = 2.0 * shGap + 2.0 * gearGap + 2.0 * outerMinGap;
        const CGFloat availItemsW = MAX(160.0, topSpanW - minGapsSum);
        const CGFloat rawItemsW   = 4.0 * shW + 2.0 * menuW + gearSize;
        if (rawItemsW > availItemsW) {
            const CGFloat sc = availItemsW / rawItemsW;
            shW      = std::floor(shW * sc);
            menuW    = std::floor(menuW * sc);
            gearSize = std::floor(gearSize * sc);
        }

        // 4. Top-Left & Top-Right Shoulders/Triggers (standard handheld, Folded Duo, Seated Mode, TV Mode)
        self.btnLB.frame = CGRectMake(leftEdge, topPad, shW, shH);
        self.btnLT.frame = CGRectMake(leftEdge + shW + shGap, topPad, shW, shH);
        self.btnRB.frame = CGRectMake(rightEdge - shW, topPad, shW, shH);
        self.btnRT.frame = CGRectMake(rightEdge - shW * 2.0 - shGap, topPad, shW, shH);
        for (Sonic06PadButton *shBtn in @[ self.btnLB, self.btnLT, self.btnRB, self.btnRT ]) {
            shBtn.transform = shBtn.pressedState ? CGAffineTransformMakeScale(0.91, 0.91) : CGAffineTransformIdentity;
        }
    } else {
        const CGFloat availCenterW = MAX(140.0, topSpanW - 2.0 * gearGap);
        const CGFloat rawCenterW   = 2.0 * menuW + gearSize;
        if (rawCenterW > availCenterW) {
            const CGFloat sc = availCenterW / rawCenterW;
            menuW    = std::floor(menuW * sc);
            gearSize = std::floor(gearSize * sc);
        }
    }

    // 5. Top-Center Cluster: [ BACK ]   ( GEAR )   [ START ] centered inside usable horizontal span
    const CGFloat gearX = std::round(topCenterX - gearSize * 0.5);
    const CGFloat gearY = MAX(topPad - 2.0, topPad + 2.0 + (menuH - gearSize) * 0.5);

    CGAffineTransform prevGearT = self.gearButton.transform;
    self.gearButton.transform = CGAffineTransformIdentity;
    self.gearButton.frame = CGRectMake(gearX, gearY, gearSize, gearSize);
    self.gearButton.transform = prevGearT;
    self.gearHitZone = CGRectInset(self.gearButton.frame, -10.0, -10.0);
    if (duoMode) {
        self.gearButton.hidden = NO;
        self.gearButton.alpha = 1.0;
        [self bringSubviewToFront:self.gearButton];
        [self bringSubviewToFront:self.quickBarView];
    }

    self.btnBack.frame  = CGRectMake(gearX - gearGap - menuW, topPad + 2.0, menuW, menuH);
    self.btnStart.frame = CGRectMake(gearX + gearSize + gearGap, topPad + 2.0, menuW, menuH);

    const CGFloat topBarMaxY  = thumbArcMode
        ? MAX(CGRectGetMaxY(self.btnBack.frame), CGRectGetMaxY(self.gearButton.frame))
        : MAX(CGRectGetMaxY(self.btnLB.frame), MAX(CGRectGetMaxY(self.btnBack.frame), CGRectGetMaxY(self.gearButton.frame)));
    const CGFloat bottomBandH = MAX(130.0, h - bottomPad - topBarMaxY - 10.0);

    // Proportional dynamic bottom controls (Left Stick, D-Pad, ABXY diamond)
    CGFloat stickSize = 0.0, dpadSize = 0.0, dpadGap = 0.0, abxyBtn = 0.0, abxyStep = 0.0;
    if (tvMode) {
        stickSize = std::round(MIN(usableH * 0.52, MIN(usableW * 0.25, isCompact ? 178.0 : 216.0)));
        dpadSize  = std::round(MIN(usableH * 0.36, MIN(usableW * 0.175, isCompact ? 124.0 : 148.0)));
        dpadGap   = isCompact ? 18.0 : 26.0;
        abxyBtn   = std::round(MIN(usableH * 0.23, MIN(usableW * 0.11, isCompact ? 76.0 : 90.0)));
        abxyStep  = abxyBtn + 2.0;
    } else if (duoMode) {
        // Full TV-Mode style controller deck ergonomics on the lower half of iPhone Duo Seated
        stickSize = std::round(MIN(usableH * 0.48, MIN(usableW * 0.25, isCompact ? 168.0 : 196.0)));
        dpadSize  = std::round(MIN(usableH * 0.34, MIN(usableW * 0.175, isCompact ? 118.0 : 136.0)));
        dpadGap   = isCompact ? 16.0 : 20.0;
        abxyBtn   = std::round(MIN(usableH * 0.22, MIN(usableW * 0.11, isCompact ? 72.0 : 82.0)));
        abxyStep  = abxyBtn + 2.0;
    } else {
        stickSize = std::round(clampF(MIN(usableW * 0.195, usableH * 0.355), 108.0, isCompact ? 134.0 : 158.0));
        dpadSize  = std::round(clampF(MIN(usableW * 0.128, usableH * 0.230), 74.0, isCompact ? 88.0 : 102.0));
        dpadGap   = std::round(clampF(usableW * 0.024, 12.0, isCompact ? 18.0 : 28.0));
        abxyBtn   = std::round(clampF(MIN(usableW * 0.080, usableH * 0.148), 46.0, isCompact ? 56.0 : 64.0));
        abxyStep  = abxyBtn + 2.0;
    }

    // Vertical fit guard: guarantee LeftStick, DPad, and ABXY diamond NEVER collide with top bar
    if (stickSize + 8.0 > bottomBandH) {
        stickSize = std::floor(MAX(80.0, bottomBandH - 8.0));
    }
    if (dpadSize + 6.0 > bottomBandH) {
        dpadSize = std::floor(MAX(56.0, bottomBandH - 6.0));
    }
    const CGFloat abxySpanV = 2.0 * abxyStep + abxyBtn;
    if (abxySpanV + 10.0 > bottomBandH) {
        const CGFloat vsc = MAX(0.55, (bottomBandH - 10.0) / abxySpanV);
        abxyBtn  = std::floor(abxyBtn * vsc);
        abxyStep = MAX(abxyBtn + 1.0, std::floor(abxyStep * vsc));
        if (2.0 * abxyStep + abxyBtn + 10.0 > bottomBandH) {
            abxyBtn  = std::floor((bottomBandH - 12.0) / 3.0);
            abxyStep = abxyBtn + 1.0;
        }
    }

    // Horizontal fit guard: guarantee DPad and ABXY X NEVER collide on narrow screens
    const CGFloat leftInset  = tvMode ? 6.0 : (duoMode ? 6.0 : 10.0);
    const CGFloat rightInset = tvMode ? 4.0 : (duoMode ? 4.0 : 8.0);
    const CGFloat totalBottomW = leftInset + stickSize + dpadGap + dpadSize + 18.0 + (2.0 * abxyStep + abxyBtn) + rightInset;
    if (totalBottomW > topSpanW) {
        const CGFloat denom = MAX(1.0, stickSize + dpadGap + dpadSize + 2.0 * abxyStep + abxyBtn);
        const CGFloat hsc   = MAX(0.55, (topSpanW - leftInset - rightInset - 18.0) / denom);
        stickSize = std::floor(stickSize * hsc);
        dpadGap   = MAX(8.0, std::floor(dpadGap * hsc));
        dpadSize  = std::floor(dpadSize * hsc);
        abxyBtn   = std::floor(abxyBtn * hsc);
        abxyStep  = MAX(abxyBtn + 1.0, std::floor(abxyStep * hsc));
    }

    // Scale button typography cleanly between handheld, Duo Seated TV-style deck, and dedicated TV Mode controller
    CGFloat abxyFont = tvMode ? (isCompact ? 24.0 : 28.0) : (duoMode ? (isCompact ? 23.0 : 26.0) : (isCompact ? 17.0 : 18.0));
    CGFloat shFont   = tvMode ? (isCompact ? 16.0 : 18.0) : (duoMode ? (isCompact ? 15.0 : 17.0) : (isCompact ? 12.0 : 13.0));
    CGFloat menuFont = tvMode ? (isCompact ? 13.0 : 14.0) : (duoMode ? (isCompact ? 12.5 : 14.0) : (isCompact ? 10.0 : 11.0));
    for (Sonic06PadButton *btn in self.abxyButtons) {
        btn.titleLabel.font = [UIFont systemFontOfSize:abxyFont weight:UIFontWeightHeavy];
    }
    self.btnLB.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnLT.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnRB.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnRT.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnBack.titleLabel.font  = [UIFont systemFontOfSize:menuFont weight:UIFontWeightHeavy];
    self.btnStart.titleLabel.font = [UIFont systemFontOfSize:menuFont weight:UIFontWeightHeavy];

    // 3. ABXY Diamond Cluster (computed before LeftStick in Thumb Arc mode so stick aligns cleanly with ABXY height)
    const CGFloat clusterCX = rightEdge - abxyStep - abxyBtn * 0.5 - rightInset;
    const CGFloat clusterCY = h - bottomPad - abxyStep - abxyBtn * 0.5 - (tvMode ? 6.0 : (duoMode ? 6.0 : 10.0));
    self.btnA.frame = CGRectMake(clusterCX - abxyBtn * 0.5, clusterCY + abxyStep - abxyBtn * 0.5, abxyBtn, abxyBtn);
    self.btnB.frame = CGRectMake(clusterCX + abxyStep - abxyBtn * 0.5, clusterCY - abxyBtn * 0.5, abxyBtn, abxyBtn);
    self.btnX.frame = CGRectMake(clusterCX - abxyStep - abxyBtn * 0.5, clusterCY - abxyBtn * 0.5, abxyBtn, abxyBtn);
    self.btnY.frame = CGRectMake(clusterCX - abxyBtn * 0.5, clusterCY - abxyStep - abxyBtn * 0.5, abxyBtn, abxyBtn);

    const CGFloat abxyExtent = abxyStep + abxyBtn * 0.5 + (tvMode ? 18.0 : (duoMode ? 16.0 : 14.0));
    self.abxyClusterZone = CGRectMake(clusterCX - abxyExtent, clusterCY - abxyExtent, abxyExtent * 2.0, abxyExtent * 2.0);

    // 3b. Minimal Contextual RT Toggle Button nestled in the upper-right ABXY nook (near Y & B)
    // Strict >= 8pt clear gap from Y, B, top bar (RT/RB), rightEdge, and >= 12pt vertical clearance below RB/RT in Thumb Arc mode!
    const CGFloat ctxGap    = std::round(clampF(abxyBtn * 0.15, 8.0, 10.0));
    const CGFloat maxCtxW   = MAX(30.0, rightEdge - (CGRectGetMaxX(self.btnY.frame) + ctxGap));
    const CGFloat maxCtxH   = MAX(30.0, CGRectGetMinY(self.btnB.frame) - ctxGap - (topBarMaxY + 8.0));
    const CGFloat targetCtx = std::round(clampF(abxyBtn * 0.82, 36.0, (tvMode || duoMode) ? 58.0 : 52.0));
    const CGFloat ctxSize   = std::floor(MIN(targetCtx, MIN(maxCtxW, maxCtxH)));
    const CGFloat ctxX      = std::round(MIN(rightEdge - ctxSize, CGRectGetMaxX(self.btnY.frame) + ctxGap));
    const CGFloat ctxY      = std::round(MAX(topBarMaxY + 8.0, CGRectGetMinY(self.btnB.frame) - ctxGap - ctxSize));
    CGAffineTransform prevCtxT = self.contextRTButton.transform;
    self.contextRTButton.transform = CGAffineTransformIdentity;
    self.contextRTButton.frame = CGRectMake(ctxX, ctxY, ctxSize, ctxSize);
    self.contextRTButton.transform = prevCtxT;

    // 1. Left Analog Stick
    const CGFloat stickX = leftEdge + leftInset;
    const CGFloat stickY = thumbArcMode
        ? std::round(clusterCY - stickSize * 0.5)
        : (h - bottomPad - stickSize - (tvMode ? 4.0 : (duoMode ? 6.0 : 8.0)));
    self.leftStickView.frame = CGRectMake(stickX, stickY, stickSize, stickSize);

    // 2. 8-Way D-Pad (cleanly positioned to inner-right of left stick)
    const CGFloat dpadX = CGRectGetMaxX(self.leftStickView.frame) + dpadGap;
    const CGFloat dpadY = h - bottomPad - dpadSize - 4.0;
    self.dpadView.frame = CGRectMake(dpadX, dpadY, dpadSize, dpadSize);
    // Keep D-Pad's LEFT hit expansion tight (-4pt) so right-side left-stick drags NEVER get stolen by D-Pad!
    const CGFloat dpadOuterPad = tvMode ? 18.0 : (duoMode ? 16.0 : 14.0);
    self.dpadHitZone = CGRectMake(
        CGRectGetMinX(self.dpadView.frame) - 4.0,
        CGRectGetMinY(self.dpadView.frame) - dpadOuterPad,
        dpadSize + 4.0 + dpadOuterPad,
        dpadSize + dpadOuterPad * 2.0
    );

    // 4b. Tall Landscape "Thumb Arc" Shoulders & Triggers (iPhone Duo Unfolded & iPads ONLY)
    // Symmetrical left/right arcs comfortably above LeftStick/DPad and ABXY with zero overlap & unobstructed top HUD/minimap!
    if (thumbArcMode) {
        const CGFloat arcDeg      = 14.0;
        const CGFloat arcRad      = static_cast<CGFloat>(arcDeg * M_PI / 180.0);
        const CGFloat rotW        = shW * std::cos(arcRad) + shH * std::sin(arcRad);
        const CGFloat rotH        = shW * std::sin(arcRad) + shH * std::cos(arcRad);
        const CGFloat arcHorizGap = std::round(clampF(usableW * 0.016, 14.0, 20.0));
        const CGFloat arcDropY    = std::round(clampF(usableH * 0.022, 13.0, 16.0));

        const CGFloat lbX       = stickX + 4.0;
        const CGFloat ltCenterX = lbX + shW + arcHorizGap + rotW * 0.5;
        const CGFloat rbX       = CGRectGetMaxX(self.btnB.frame) - shW - 4.0;
        const CGFloat rtCenterX = rbX - arcHorizGap - rotW * 0.5;

        const CGFloat triggerHalfExtent = shH * 0.5 + arcDropY + rotH * 0.5;
        CGFloat arcTopY = stickY - 22.0 - shH;
        arcTopY = MIN(arcTopY, stickY - 14.0 - triggerHalfExtent);
        arcTopY = MIN(arcTopY, dpadY  - 14.0 - triggerHalfExtent);
        arcTopY = MIN(arcTopY, CGRectGetMinY(self.btnY.frame) - 18.0 - shH);
        arcTopY = MIN(arcTopY, CGRectGetMinY(self.btnY.frame) - 14.0 - triggerHalfExtent);
        arcTopY = MIN(arcTopY, CGRectGetMinY(self.btnX.frame) - 14.0 - triggerHalfExtent);
        arcTopY = MIN(arcTopY, CGRectGetMinY(self.contextRTButton.frame) - 12.0 - shH);
        arcTopY = MIN(arcTopY, CGRectGetMinY(self.contextRTButton.frame) - 12.0 - triggerHalfExtent);
        arcTopY = MAX(topBarMaxY + 14.0, std::floor(arcTopY));

        const CGFloat ltCenterY = arcTopY + shH * 0.5 + arcDropY;
        const CGFloat rtCenterY = ltCenterY;

        // Assign unrotated frames while transform == CGAffineTransformIdentity, then apply Thumb Arc tilt!
        self.btnLB.frame = CGRectMake(lbX, arcTopY, shW, shH);
        self.btnLT.frame = CGRectMake(std::round(ltCenterX - shW * 0.5), std::round(ltCenterY - shH * 0.5), shW, shH);
        self.btnRB.frame = CGRectMake(rbX, arcTopY, shW, shH);
        self.btnRT.frame = CGRectMake(std::round(rtCenterX - shW * 0.5), std::round(rtCenterY - shH * 0.5), shW, shH);

        self.btnLT.baseRotationRadians = arcRad;   // +14 deg clockwise following left thumb arc
        self.btnRT.baseRotationRadians = -arcRad;  // -14 deg counter-clockwise mirroring LT
        for (Sonic06PadButton *shBtn in @[ self.btnLB, self.btnLT, self.btnRB, self.btnRT ]) {
            const CGAffineTransform restT = [shBtn restTransform];
            shBtn.transform = shBtn.pressedState ? CGAffineTransformScale(restT, 0.91, 0.91) : restT;
        }
    }

    // Left stick capture zone covers the full left thumb region below LB/LT cleanly past the stick's right rim
    const CGFloat stickZoneTop = thumbArcMode
        ? (MAX(CGRectGetMaxY(self.btnLB.frame), CGRectGetMaxY(self.btnLT.frame)) + 4.0)
        : (topPad + shH + 4.0);
    self.leftStickZone = CGRectMake(0.0, stickZoneTop, CGRectGetMinX(self.dpadHitZone), MAX(0.0, h - stickZoneTop));

    // 6. Quick-HUD Drawer expanding cleanly BELOW the Top-Center Gear Button (clamped inside usable horizontal span)
    CGFloat qbH    = isCompact ? 40.0 : 44.0;
    CGFloat qbPad  = 5.0;
    CGFloat itemH  = qbH - qbPad * 2.0;
    CGFloat tvBtnW = isCompact ? 42.0 : 48.0;
    CGFloat p2BtnW = isCompact ? 42.0 : 48.0;
    CGFloat logW   = isCompact ? 62.0 : 72.0;
    NSMutableArray<Sonic06QuickBarPill *> *visiblePills = [NSMutableArray arrayWithCapacity:self.quickPills.count];
    for (Sonic06QuickBarPill *pill in self.quickPills) {
        if (!pill.hidden) {
            [visiblePills addObject:pill];
        }
    }
    NSUInteger pillCount = visiblePills.count;
    CGFloat desiredW = (tvMode || duoMode)
        ? (isCompact ? 388.0 : 444.0)
        : (isCompact ? 468.0 : 546.0);
    CGFloat qbW    = MIN(topSpanW, desiredW);
    CGFloat qbX    = clampF(topCenterX - qbW * 0.5, leftEdge, MAX(leftEdge, rightEdge - qbW));
    CGFloat qbY    = CGRectGetMaxY(self.gearButton.frame) + 8.0;

    CGAffineTransform prevQbT = self.quickBarView.transform;
    self.quickBarView.transform = CGAffineTransformIdentity;
    self.quickBarView.frame = CGRectMake(qbX, qbY, qbW, qbH);
    self.quickBarView.layer.cornerRadius = qbH * 0.5;
    self.quickBarView.layer.shadowPath = [UIBezierPath bezierPathWithRoundedRect:self.quickBarView.bounds cornerRadius:qbH * 0.5].CGPath;

    NSUInteger fixedTrailingCount = 3; // TV + 2P + LOG
    CGFloat totalFixedW = tvBtnW + p2BtnW + logW;
    CGFloat totalPillSpace = qbW - qbPad * (pillCount + fixedTrailingCount + 1) - totalFixedW;
    CGFloat itemW = (pillCount > 0) ? MAX(46.0, totalPillSpace / static_cast<CGFloat>(pillCount)) : 0.0;
    CGFloat cursorX = qbPad;
    for (Sonic06QuickBarPill *pill in visiblePills) {
        pill.frame = CGRectMake(cursorX, qbPad, itemW, itemH);
        cursorX += itemW + qbPad;
    }
    self.tvModeButton.frame = CGRectMake(cursorX, qbPad, tvBtnW, itemH);
    cursorX += tvBtnW + qbPad;
    self.twoPlayersButton.frame = CGRectMake(cursorX, qbPad, p2BtnW, itemH);
    cursorX += p2BtnW + qbPad;
    self.pillDiagLog.frame = CGRectMake(cursorX, qbPad, logW, itemH);
    self.quickBarView.transform = prevQbT;

    // 6b. Local 2P floating "Abbina"/"Connesso" pill + QR Pairing Modal
    [self updateP2FloatingFrames];

    if (!self.toastLabel.hidden) {
        [self updateToastFrame];
    }

    // 6c. In Duo Seated Mode, update sculpted recessed pill wells & control bowls on cached lower deck image
    if (duoMode) {
        const CGRect leftShUnion = CGRectUnion(self.btnLB.frame, self.btnLT.frame);
        const CGRect centerUnion = CGRectUnion(CGRectUnion(self.btnBack.frame, self.gearButton.frame), self.btnStart.frame);
        const CGRect rightShUnion = CGRectUnion(self.btnRT.frame, self.btnRB.frame);
        [self.tvBackdropView updateSeatedWellRectsLeftShoulder:leftShUnion
                                                    centerMenu:centerUnion
                                                 rightShoulder:rightShUnion
                                                         stick:self.leftStickView.frame
                                                          dpad:self.dpadView.frame
                                                          btnA:self.btnA.frame
                                                          btnB:self.btnB.frame
                                                          btnX:self.btnX.frame
                                                          btnY:self.btnY.frame];
    }

    // 7. Right-side camera swipe zone (recomputed cleanly from live D-Pad & top-bar frames)
    const CGFloat camMinX = MAX(topCenterX, CGRectGetMaxX(self.dpadHitZone) + 4.0);
    const CGFloat camMinY = thumbArcMode ? (topBarMaxY + 10.0) : (topPad + shH + 10.0);
    self.rightCameraZone = CGRectMake(camMinX, camMinY, MAX(0.0, w - camMinX), MAX(0.0, h - camMinY));

    // Post-layout bounds safety clamp: guarantee NO visible control can ever be placed outside self.bounds!
    auto clampCtrlInsideBounds = [&](UIView *v) {
        if (!v || v.bounds.size.width <= 0.0 || v.bounds.size.height <= 0.0) return;
        const CGRect f = v.frame;
        if (f.size.width <= 0.0 || f.size.height <= 0.0) return;
        CGFloat dx = 0.0;
        CGFloat dy = 0.0;
        if (CGRectGetMinX(f) < 0.0) dx = -CGRectGetMinX(f);
        else if (CGRectGetMaxX(f) > w) dx = w - CGRectGetMaxX(f);
        if (CGRectGetMinY(f) < 0.0) dy = -CGRectGetMinY(f);
        else if (CGRectGetMaxY(f) > h) dy = h - CGRectGetMaxY(f);
        if (std::fabs(dx) > 0.5 || std::fabs(dy) > 0.5) {
            v.center = CGPointMake(v.center.x + dx, v.center.y + dy);
        }
    };
    for (UIView *ctrlView in @[ self.btnLB, self.btnLT, self.btnRB, self.btnRT,
                                self.btnBack, self.btnStart, self.gearButton,
                                self.leftStickView, self.dpadView,
                                self.btnA, self.btnB, self.btnX, self.btnY,
                                self.contextRTButton ]) {
        clampCtrlInsideBounds(ctrlView);
    }
    self.gearHitZone = CGRectInset(self.gearButton.frame, -10.0, -10.0);

    // Non-Seated mismatch safety net: if self.bounds.size still disagrees with rootVC.view.bounds.size by >1.5pt,
    // immediately resync self.frame = rootVC.view.bounds and re-run layout once (guarded against re-entrancy)!
    if (!duoMode && !tvMode && !self.layoutReentryGuard &&
        layoutRootView && self.superview == layoutRootView &&
        layoutRootView.bounds.size.width >= 64.0 && layoutRootView.bounds.size.height >= 64.0 &&
        (std::fabs(self.bounds.size.width - layoutRootView.bounds.size.width) > 1.5 ||
         std::fabs(self.bounds.size.height - layoutRootView.bounds.size.height) > 1.5)) {
        self.layoutReentryGuard = YES;
        self.frame = layoutRootView.bounds;
        self.pendingLayoutSource = "BOUNDS_MISMATCH_RESYNC";
        [self layoutSubviews];
        self.layoutReentryGuard = NO;
        return;
    }

    [self updateFPSOverlayAnchor];
    self.pendingLayoutSource = nullptr;
}

- (void)updateFPSOverlayAnchor {
    if (self.duoSeatedModeActive && !self.tvGamepadMode) {
        // In Duo Seated Mode the Metal game canvas lives in the top screen with zero virtual buttons overlaid on it!
        g_fpsAnchorWinX.store(16.0f, std::memory_order_release);
        g_fpsAnchorWinY.store(12.0f, std::memory_order_release);
        return;
    }
    UIEdgeInsets safe = self.safeAreaInsets;
    CGFloat leftPad = MAX(safe.left, 18.0) + 6.0;
    CGFloat topPad  = MAX(safe.top, 12.0) + 6.0;
    BOOL touchVisible = !self.hidden && !self.gearOnlyControllerMode && !(self.tvGamepadMode && self.tvPhysicalControllerMode);
    CGFloat anchorY = topPad;
    // In Thumb Arc mode top-left is 100% clear (LB/LT live above LeftStick), so keep FPS cleanly at topPad!
    if (touchVisible && !self.isThumbArcLayout && self.btnLB && CGRectGetHeight(self.btnLB.frame) > 1.0) {
        anchorY = CGRectGetMaxY(self.btnLB.frame) + 8.0;
    }
    g_fpsAnchorWinX.store(static_cast<float>(leftPad), std::memory_order_release);
    g_fpsAnchorWinY.store(static_cast<float>(anchorY), std::memory_order_release);
}

// Find expanded hit on shoulder/menu buttons (local-space oriented hit-testing in Thumb Arc mode!)
- (Sonic06PadButton *)hitOtherButtonAtPoint:(CGPoint)pt {
    if (self.isThumbArcLayout) {
        for (Sonic06PadButton *btn in self.otherButtons) {
            CGPoint localPt = [btn convertPoint:pt fromView:self];
            if (btn == self.btnBack || btn == self.btnStart) {
                if (CGRectContainsPoint(CGRectInset(btn.bounds, -6.0, -12.0), localPt)) {
                    return btn;
                }
            } else {
                // Exact local-space check for LB/LT/RT/RB (handles +/-14 deg rotation with zero AABB bleed!)
                if (CGRectContainsPoint(CGRectInset(btn.bounds, -6.0, -6.0), localPt)) {
                    return btn;
                }
            }
        }
        return nil;
    }
    for (Sonic06PadButton *btn in self.otherButtons) {
        CGFloat xPad = (btn == self.btnBack || btn == self.btnStart) ? 6.0 : 14.0;
        CGFloat topPad = 16.0;
        CGFloat botPad = (btn == self.btnLB || btn == self.btnLT) ? 8.0 : 14.0;
        CGRect hitRect = CGRectMake(
            CGRectGetMinX(btn.frame) - xPad,
            CGRectGetMinY(btn.frame) - topPad,
            CGRectGetWidth(btn.frame) + xPad * 2.0,
            CGRectGetHeight(btn.frame) + topPad + botPad
        );
        if (CGRectContainsPoint(hitRect, pt)) {
            return btn;
        }
    }
    return nil;
}

- (NSInteger)hitQuickBarItemIdAtPoint:(CGPoint)pt {
    if (!self.quickBarOpen || self.quickBarView.hidden) return 0;
    CGPoint localPt = [self convertPoint:pt toView:self.quickBarView];
    if (CGRectContainsPoint(CGRectInset(self.pillDiagLog.frame, -4.0, -5.0), localPt)) {
        return kQuickPillDiagLog;
    }
    if (CGRectContainsPoint(CGRectInset(self.twoPlayersButton.frame, -4.0, -5.0), localPt)) {
        return kQuickPillTwoPlayers;
    }
    if (CGRectContainsPoint(CGRectInset(self.tvModeButton.frame, -4.0, -5.0), localPt)) {
        return kQuickPillTVMode;
    }
    for (Sonic06QuickBarPill *pill in self.quickPills) {
        if (pill.hidden) continue;
        if (CGRectContainsPoint(CGRectInset(pill.frame, -3.0, -5.0), localPt)) {
            return pill.pillId;
        }
    }
    return 0;
}

// Find nearest ABXY face button inside the expanded diamond (zero dead gaps + supports thumb-sliding!)
- (Sonic06PadButton *)hitABXYButtonAtPoint:(CGPoint)pt allowDiamondFallback:(BOOL)allowFallback {
    Sonic06PadButton *best = nil;
    CGFloat bestDist = CGFLOAT_MAX;
    const CGFloat directPad = self.tvGamepadMode ? 20.0 : 16.0;
    for (Sonic06PadButton *btn in self.abxyButtons) {
        CGFloat radius = btn.bounds.size.width * 0.5 + directPad;
        CGFloat d = std::hypot(pt.x - btn.center.x, pt.y - btn.center.y);
        if (d <= radius && d < bestDist) {
            bestDist = d;
            best = btn;
        }
    }
    if (best || !allowFallback) return best;

    if (CGRectContainsPoint(self.abxyClusterZone, pt)) {
        for (Sonic06PadButton *btn in self.abxyButtons) {
            CGFloat d = std::hypot(pt.x - btn.center.x, pt.y - btn.center.y);
            if (d < bestDist) {
                bestDist = d;
                best = btn;
            }
        }
    }
    return best;
}

- (BOOL)hitContextRTButtonAtPoint:(CGPoint)pt {
    if (!self.contextRTButton || self.contextRTButton.hidden || self.contextRTButton.alpha < 0.05) {
        return NO;
    }
    if (self.contextRTMode == MARATHON_CTX_RT_NONE) {
        return NO;
    }
    const CGRect f = self.contextRTButton.frame;
    if (CGRectGetWidth(f) < 10.0 || CGRectGetHeight(f) < 10.0) {
        return NO;
    }
    const CGPoint c = CGPointMake(CGRectGetMidX(f), CGRectGetMidY(f));
    const CGFloat r = CGRectGetWidth(f) * 0.5 + 4.0;
    return std::hypot(pt.x - c.x, pt.y - c.y) <= r;
}

- (void)setRTToggleActive:(BOOL)active {
    BOOL clamped = (active && self.contextRTMode != MARATHON_CTX_RT_NONE && !self.contextRTButton.hidden);
    // Strictly for SilverPsychokinesis & SonicEliseFlameShield: refuse dead latch on empty Action Gauge
    // & snapshot depletion sequence when latching ON! SolarisSuper is intentionally excluded.
    if (clamped && MarathonIOS_ModeUsesGaugeAutoUnlatch(self.contextRTMode)) {
        if (g_contextGaugeEmpty.load(std::memory_order_relaxed)) {
            clamped = NO;
        } else {
            self.contextGaugeDepletedSeqAtLatch = g_contextGaugeDepletedSeq.load(std::memory_order_relaxed);
        }
    }
    const BOOL changed = (self.rtToggleActive != clamped);
    self.rtToggleActive = clamped;
    g_rtToggleLatched.store(clamped ? true : false, std::memory_order_release);
    if (changed || !clamped) {
        [self.contextRTButton setToggleActive:clamped animated:YES];
    }
    [self recomputeAtomicButtonState];
}

- (void)checkContextGaugeDepletionAutoUnlatch {
    // Strictly scoped to SilverPsychokinesis and SonicEliseFlameShield ONLY (SolarisSuper is excluded).
    if (!MarathonIOS_ModeUsesGaugeAutoUnlatch(self.contextRTMode) || !self.rtToggleActive) {
        return;
    }
    const BOOL gaugeEmpty = g_contextGaugeEmpty.load(std::memory_order_relaxed);
    const uint32_t currentSeq = g_contextGaugeDepletedSeq.load(std::memory_order_relaxed);
    if (gaugeEmpty || currentSeq != self.contextGaugeDepletedSeqAtLatch) {
        [self setRTToggleActive:NO];
    }
}

- (void)setContextualRTMode:(int)mode actorHash:(uint32_t)actorHash {
    if (mode < MARATHON_CTX_RT_NONE || mode > MARATHON_CTX_RT_ELISE_SHIELD) {
        mode = MARATHON_CTX_RT_NONE;
    }
    const BOOL modeChanged  = (self.contextRTMode != mode);
    const BOOL actorChanged = (self.contextRTActorHash != actorHash);
    if (!modeChanged && !actorChanged) {
        return;
    }

    // Auto-unlatch whenever mode changes, exits to None, or active Super Hedgehog actor switches in Solaris!
    if (self.rtToggleActive) {
        self.rtToggleActive = NO;
        g_rtToggleLatched.store(false, std::memory_order_release);
        [self.contextRTButton setToggleActive:NO animated:NO];
        [self recomputeAtomicButtonState];
    }

    self.contextRTMode = mode;
    self.contextRTActorHash = actorHash;
    [self.contextRTButton setContextMode:mode];

    if (mode == MARATHON_CTX_RT_NONE) {
        [self.contextRTButton setToggleActive:NO animated:NO];
        [self.contextRTButton setPressedVisual:NO];
        self.contextRTButton.alpha = 0.0;
        self.contextRTButton.hidden = YES;
    } else if (self.contextRTButton.hidden) {
        self.contextRTButton.hidden = NO;
        self.contextRTButton.alpha = 0.0;
        self.contextRTButton.transform = CGAffineTransformMakeScale(0.84, 0.84);
        [UIView animateWithDuration:0.16 delay:0 options:UIViewAnimationOptionBeginFromCurrentState animations:^{
            self.contextRTButton.alpha = 1.0;
            self.contextRTButton.transform = CGAffineTransformIdentity;
        } completion:nil];
    } else {
        self.contextRTButton.alpha = 1.0;
    }
}

// Pass-through center touches outside controls/zones so ImGui menus remain tappable,
// while ALWAYS waking auto-faded controls on any touch anywhere on screen!
- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
    if (g_wirelessCastModalOpen.load(std::memory_order_acquire)) {
        return nil;
    }
    if (self.hidden || !self.userInteractionEnabled || self.alpha < 0.01) {
        return nil;
    }
    // CRITICAL for Duo Seated split-deck: never capture touches outside our bottom-screen frame!
    if (![self pointInside:point withEvent:event]) {
        return nil;
    }
    if (self.tvGamepadMode && self.tvPhysicalControllerMode) {
        // In TV Physical Controller mode, capture all taps on iPhone so tapping wakes OLED blackout or interacts with Gear/Quick-HUD
        if (self.quickBarOpen && !CGRectContainsPoint(CGRectInset(self.quickBarView.frame, -8.0, -8.0), point) &&
            !CGRectContainsPoint(self.gearHitZone, point) && !self.p2PairingModalOpen) {
            [self toggleQuickBarOpen:NO animated:YES];
        }
        return self;
    }
    // Any tap anywhere on screen immediately wakes faded controls (useful during/after cutscenes!)
    [self wakeControlsAnimated:YES];

    // QR Pairing Modal & Floating 2P Pill take top priority when visible
    if (self.p2PairingModalOpen && !self.p2PairingBackdropView.hidden) {
        return self;
    }
    if (self.twoPlayerEnabled && !self.p2StatusPillView.hidden && self.p2StatusPillView.alpha > 0.25 &&
        CGRectContainsPoint(CGRectInset(self.p2StatusPillView.frame, -8.0, -8.0), point)) {
        return self;
    }

    // Quick-HUD Drawer & Center Clockwork Gear Button take top priority
    if (self.quickBarOpen && CGRectContainsPoint(CGRectInset(self.quickBarView.frame, -8.0, -8.0), point)) {
        return self;
    }
    if (CGRectContainsPoint(self.gearHitZone, point)) {
        return self;
    }
    // In Duo Seated Mode with a physical controller connected, the bottom half is a pure OLED resting surface + Gear button
    if (self.duoSeatedModeActive && self.duoPhysicalControllerActive && !self.tvGamepadMode) {
        if (self.quickBarOpen) {
            [self toggleQuickBarOpen:NO animated:YES];
        }
        return self;
    }
    // When physical controller / KB+M hides the virtual joystick, only the Gear/Quick-HUD/2P controls capture touches;
    // any tap elsewhere wakes the auto-faded Gear button cleanly and passes through to the game / ImGui!
    if (self.gearOnlyControllerMode && !self.tvGamepadMode) {
        if (self.quickBarOpen) {
            [self toggleQuickBarOpen:NO animated:YES];
        }
        return nil;
    }
    if ([self isPointNearLeftStickRing:point] ||
        CGRectContainsPoint(self.leftStickZone, point) ||
        [self hitOtherButtonAtPoint:point] != nil ||
        [self hitContextRTButtonAtPoint:point] ||
        [self hitABXYButtonAtPoint:point allowDiamondFallback:YES] != nil ||
        CGRectContainsPoint(self.dpadHitZone, point) ||
        CGRectContainsPoint(self.rightCameraZone, point)) {
        return self;
    }
    // Tapping outside controls closes the Quick-HUD Drawer cleanly without blocking ImGui
    if (self.quickBarOpen) {
        [self toggleQuickBarOpen:NO animated:YES];
    }
    // In TV Mode or Duo Seated Mode, bottom deck is a dedicated controller surface (never pass touches through to empty black host view)
    return (self.tvGamepadMode || self.duoSeatedModeActive) ? self : nil;
}

- (BOOL)isSlotTouchActive:(Sonic06TrackedTouchSlot *)slot {
    if (!slot || slot.role == kRoleNone || slot.touch == nil || slot.touch.window == nil) {
        return NO;
    }
    const UITouchPhase phase = slot.touch.phase;
    return (phase == UITouchPhaseBegan ||
            phase == UITouchPhaseMoved ||
            phase == UITouchPhaseStationary);
}

- (void)recomputeAtomicButtonState {
    const BOOL hasLiveDPad = [self hasActiveRole:kRoleDPad];
    if (!hasLiveDPad && self.dpadView.activeMask != 0) {
        [self.dpadView setVisualMask:0];
    }
    uint32_t btnMask = hasLiveDPad ? self.dpadView.activeMask : 0;
    uint8_t lt = 0;
    uint8_t rt = 0;
    BOOL pressedFlags[10] = {};
    NSUInteger count = MIN(self.allButtons.count, (NSUInteger)10);

    // 1. Recompute & commit atomic gamepad state strictly from actively tracked touches (Began/Moved/Stationary)!
    for (NSUInteger b = 0; b < count; ++b) {
        Sonic06PadButton *btn = self.allButtons[b];
        BOOL pressed = NO;
        for (int i = 0; i < kMaxTrackedTouches; ++i) {
            Sonic06TrackedTouchSlot *slot = self.touchSlots[i];
            if ([self isSlotTouchActive:slot] && slot.activeButton == btn) {
                pressed = YES;
                break;
            }
        }
        pressedFlags[b] = pressed;
        if (pressed) {
            if (btn.padTag == kTagLT) lt = 255;
            else if (btn.padTag == kTagRT) rt = 255;
            else btnMask |= static_cast<uint32_t>(btn.padTag);
        }
    }

    // Race-free check: strictly for SilverPsychokinesis & SonicEliseFlameShield, ensure depletion auto-unlatches before publishing RT
    if (MarathonIOS_ModeUsesGaugeAutoUnlatch(self.contextRTMode) && self.rtToggleActive) {
        if (g_contextGaugeEmpty.load(std::memory_order_relaxed) ||
            g_contextGaugeDepletedSeq.load(std::memory_order_relaxed) != self.contextGaugeDepletedSeqAtLatch) {
            self.rtToggleActive = NO;
            [self.contextRTButton setToggleActive:NO animated:YES];
        }
    }

    const uint8_t effectiveRT = (rt != 0 || self.rtToggleActive) ? 255 : 0;
    const uint32_t fullMask = (btnMask & 0xFFFFu) |
                              (lt != 0 ? (1u << 16) : 0u) |
                              (effectiveRT != 0 ? (1u << 17) : 0u);
    const uint32_t prevFull = g_prevPublishedFullMask.exchange(fullMask, std::memory_order_acq_rel);
    const uint32_t risingFull = fullMask & ~prevFull;
    if (risingFull != 0u) {
        g_pendingLatchTimeUs.store(TouchMonotonicNowUs(), std::memory_order_release);
        g_pendingLatchMask.fetch_or(risingFull, std::memory_order_acq_rel);
    }
    g_buttons.store(btnMask, std::memory_order_release);
    g_lt.store(lt, std::memory_order_release);
    g_manualRT.store(rt, std::memory_order_release);
    g_rtToggleLatched.store(self.rtToggleActive ? true : false, std::memory_order_release);
    g_rt.store(effectiveRT, std::memory_order_release);

    // 2. Update button visuals AFTER atomic state is already visible to the game thread!
    for (NSUInteger b = 0; b < count; ++b) {
        [self.allButtons[b] setPressedVisual:pressedFlags[b]];
    }
}

- (BOOL)isPointNearLeftStickRing:(CGPoint)pt {
    CGPoint center = self.leftStickView.center;
    CGFloat stickRadius = self.leftStickView.bounds.size.width * 0.5;
    if (stickRadius < 10.0) return NO;
    return std::hypot(pt.x - center.x, pt.y - center.y) <= (stickRadius + 14.0);
}

- (BOOL)beginLeftStickForTouch:(UITouch *)t atPoint:(CGPoint)pt {
    if ([self hasActiveRole:kRoleLeftStick]) return NO;
    int slotIdx = [self allocSlotForTouch:t role:kRoleLeftStick button:nil atPoint:pt];
    if (slotIdx < 0) return NO;
    CGPoint center = self.leftStickView.center;
    CGFloat stickRadius = self.leftStickView.bounds.size.width * 0.5;
    CGFloat distFromCenter = std::hypot(pt.x - center.x, pt.y - center.y);
    if (distFromCenter <= stickRadius * 1.10) {
        // Direct tap inside/around stick ring: anchor to ring center for immediate directional throw!
        self.leftStickOrigin = center;
    } else {
        // Outer floating tap in leftStickZone: anchor cleanly at thumb landing point (zero wrong-way bias!)
        self.leftStickOrigin = pt;
    }
    [self updateLeftStickForPoint:pt];
    [self updateStickFrameWatchdogState];
    return YES;
}

- (void)updateLeftStickForPoint:(CGPoint)pt {
    // Tighter throw radius in handheld mode, proportionally wider ergonomic throw in TV Mode
    const CGFloat maxR = self.tvGamepadMode
        ? (self.isCompactLayout ? 46.0 : 56.0)
        : (self.isCompactLayout ? 34.0 : 42.0);
    CGFloat dx = pt.x - self.leftStickOrigin.x;
    CGFloat dy = -(pt.y - self.leftStickOrigin.y); // Xbox 360 +Y is Up
    CGFloat dist = std::hypot(dx, dy);

    // Soft-leashed dynamic stick origin: when the thumb drags past the rim, gently pull the origin along
    // (clamped around stick center) so fast left<->right or up<->down reversals respond immediately!
    const CGFloat leashR = maxR * 1.18;
    if (dist > leashR && dist > 0.001) {
        CGFloat pull = dist - leashR;
        CGFloat ux = dx / dist;
        CGFloat uy = (pt.y - self.leftStickOrigin.y) / dist;
        CGPoint nextOrigin = CGPointMake(self.leftStickOrigin.x + ux * pull,
                                         self.leftStickOrigin.y + uy * pull);
        CGPoint baseCenter = self.leftStickView.center;
        CGFloat anchorMaxR = self.leftStickView.bounds.size.width * 0.5 * 0.95;
        CGFloat adx = nextOrigin.x - baseCenter.x;
        CGFloat ady = nextOrigin.y - baseCenter.y;
        CGFloat adist = std::hypot(adx, ady);
        if (adist > anchorMaxR && adist > 0.001) {
            nextOrigin = CGPointMake(baseCenter.x + (adx / adist) * anchorMaxR,
                                     baseCenter.y + (ady / adist) * anchorMaxR);
        }
        self.leftStickOrigin = nextOrigin;
        dx = pt.x - self.leftStickOrigin.x;
        dy = -(pt.y - self.leftStickOrigin.y);
        dist = std::hypot(dx, dy);
    }

    CGFloat nx = 0.0;
    CGFloat ny = 0.0;
    CGFloat visX = 0.0;
    CGFloat visY = 0.0;

    if (dist > 0.001) {
        CGFloat rawMag = std::fmin(1.0, dist / maxR);
        CGFloat dirX = dx / dist;
        CGFloat dirY = dy / dist;
        visX = dirX * rawMag;
        visY = dirY * rawMag;

        // Eyes-free TV Mode haptic gate detent when thumb reaches the outer analog rim
        if (self.tvGamepadMode) {
            if (rawMag >= 0.85 && !self.leftStickAtOuterRim) {
                self.leftStickAtOuterRim = YES;
                [self triggerTVTactileDetentWithIntensity:0.74];
            } else if (rawMag < 0.70 && self.leftStickAtOuterRim) {
                self.leftStickAtOuterRim = NO;
            }
        }

        // 4% micro-deadzone + Xbox 360 deadzone floor (0.24) so subtle thumb tilts move Sonic immediately
        constexpr CGFloat kDead = 0.04;
        constexpr CGFloat kSat  = 0.85;
        constexpr CGFloat kMinActiveOut = 0.24;
        if (rawMag > kDead) {
            CGFloat remapped = std::fmin(1.0, (rawMag - kDead) / (kSat - kDead));
            CGFloat curved = kMinActiveOut + (1.0 - kMinActiveOut) * std::pow(remapped, 0.78);
            nx = dirX * curved;
            ny = dirY * curved;
        }
    } else {
        self.leftStickAtOuterRim = NO;
    }

    g_lx.store(static_cast<int16_t>(std::lround(nx * 32767.0)), std::memory_order_release);
    g_ly.store(static_cast<int16_t>(std::lround(ny * 32767.0)), std::memory_order_release);
    [self.leftStickView setStickVectorX:visX y:visY animated:NO];
}

- (void)updateRightCameraForPoint:(CGPoint)pt {
    constexpr CGFloat kCamRadius = 40.0;
    CGFloat dx = pt.x - self.rightStickOrigin.x;
    CGFloat dy = -(pt.y - self.rightStickOrigin.y);
    CGFloat dist = std::hypot(dx, dy);

    CGFloat nx = 0.0;
    CGFloat ny = 0.0;
    CGFloat clampedDx = dx;
    CGFloat clampedDy = dy;
    if (dist > 0.001) {
        if (dist > kCamRadius) {
            clampedDx = (dx / dist) * kCamRadius;
            clampedDy = (dy / dist) * kCamRadius;
        }
        CGFloat rawMag = std::fmin(1.0, dist / kCamRadius);
        constexpr CGFloat kCamDead = 0.04;
        if (rawMag > kCamDead) {
            CGFloat remapped = (rawMag - kCamDead) / (1.0 - kCamDead);
            CGFloat curved = std::pow(remapped, 0.82);
            nx = (dx / dist) * curved;
            ny = (dy / dist) * curved;
        }
    }

    g_rx.store(static_cast<int16_t>(std::lround(nx * 32767.0)), std::memory_order_release);
    g_ry.store(static_cast<int16_t>(std::lround(ny * 32767.0)), std::memory_order_release);

    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    self.cameraGhostRing.center = CGPointMake(self.rightStickOrigin.x + clampedDx * 0.40,
                                              self.rightStickOrigin.y - clampedDy * 0.40);
    [CATransaction commit];
}

- (int)findSlotForTouch:(UITouch *)t {
    if (!t) return -1;
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        Sonic06TrackedTouchSlot *slot = self.touchSlots[i];
        if (slot.role != kRoleNone && slot.touch == t) return i;
    }
    return -1;
}

- (void)clearSlotAtIndex:(int)idx {
    if (idx < 0 || idx >= kMaxTrackedTouches) return;
    [self.touchSlots[idx] reset];
}

// Single authoritative slot release path: ALWAYS resets visual + atomic state for the slot's role
// before clearing the slot, making it mathematically impossible to orphan a latched axis or D-Pad mask!
- (void)releaseSlotAtIndex:(int)idx animated:(BOOL)animated needButtonRecompute:(BOOL *)needRecompute {
    if (idx < 0 || idx >= kMaxTrackedTouches) return;
    Sonic06TrackedTouchSlot *slot = self.touchSlots[idx];
    const TouchRole role = slot.role;
    const NSInteger pillId = slot.quickPillId;
    [self clearSlotAtIndex:idx];

    switch (role) {
        case kRoleLeftStick:
            [self resetLeftStickVisualAndAtomicsAnimated:animated];
            break;

        case kRoleRightCamera:
            [self resetRightCameraVisualAndAtomics];
            break;

        case kRoleDPad:
            [self.dpadView setVisualMask:0];
            if (needRecompute) *needRecompute = YES;
            break;

        case kRoleABXY:
        case kRoleButton:
            if (needRecompute) *needRecompute = YES;
            break;

        case kRoleGearMenu:
            [self.gearButton setPressedVisual:NO];
            break;

        case kRoleQuickBar:
            for (Sonic06QuickBarPill *pill in self.quickPills) {
                if (pill.pillId == pillId || pill.pressedState) {
                    pill.pressedState = NO;
                }
            }
            if (pillId == kQuickPillTVMode || self.tvModeButton.pressedState) {
                self.tvModeButton.pressedState = NO;
            }
            if (pillId == kQuickPillTwoPlayers || self.twoPlayersButton.pressedState) {
                self.twoPlayersButton.pressedState = NO;
            }
            if (pillId == kQuickPillDiagLog || self.pillDiagLog.pressedState) {
                self.pillDiagLog.pressedState = NO;
            }
            break;

        case kRoleContextRT:
            [self.contextRTButton setPressedVisual:NO];
            break;

        case kRoleNone:
        default:
            break;
    }
}

- (int)allocSlotForTouch:(UITouch *)t role:(TouchRole)role button:(Sonic06PadButton *)btn atPoint:(CGPoint)pt {
    // First release ANY orphaned slot whose __weak UITouch became nil so we NEVER silently overwrite
    // a slot while leaving its axis/D-Pad/button latched!
    BOOL needRecompute = NO;
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        Sonic06TrackedTouchSlot *slot = self.touchSlots[i];
        if (slot.role != kRoleNone && slot.touch == nil) {
            const TouchRole orphanedRole = slot.role;
            const CGPoint lastPt = slot.lastPoint;
            [self releaseSlotAtIndex:i animated:NO needButtonRecompute:&needRecompute];
            if (orphanedRole == kRoleLeftStick || orphanedRole == kRoleRightCamera || orphanedRole == kRoleDPad) {
                g_stickStaleResets.fetch_add(1u, std::memory_order_relaxed);
                g_stickStalePhase.fetch_add(1u, std::memory_order_relaxed);
                [self logTouchAnomaly:(orphanedRole == kRoleLeftStick ? "LeftStick orphan" :
                                       (orphanedRole == kRoleRightCamera ? "RightCam orphan" : "DPad orphan"))
                               reason:"alloc-nil"
                                phase:-1
                                   pt:lastPt
                                newPt:pt
                               hasNew:YES
                               radius:0.0];
            }
        }
    }
    if (needRecompute) {
        [self recomputeAtomicButtonState];
    }

    const uint64_t nowMs = TouchMonotonicNowMs();
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        Sonic06TrackedTouchSlot *slot = self.touchSlots[i];
        if (slot.role == kRoleNone) {
            [slot reset];
            slot.touch = t;
            slot.role = role;
            slot.activeButton = btn;
            slot.quickPillId = 0;
            slot.lastSeenMs = nowMs;
            slot.lastMovedMs = nowMs;
            slot.lastPoint = pt;
            [self updateStickFrameWatchdogState];
            return i;
        }
    }
    return -1;
}

- (BOOL)hasActiveRole:(TouchRole)role {
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        Sonic06TrackedTouchSlot *slot = self.touchSlots[i];
        if (slot.role == role && [self isSlotTouchActive:slot]) return YES;
    }
    return NO;
}

- (BOOL)hasAnyActiveTouchOrLatchedInput {
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        if (self.touchSlots[i].role != kRoleNone) return YES;
    }
    if (g_lx.load(std::memory_order_acquire) != 0 ||
        g_ly.load(std::memory_order_acquire) != 0 ||
        g_rx.load(std::memory_order_acquire) != 0 ||
        g_ry.load(std::memory_order_acquire) != 0 ||
        g_buttons.load(std::memory_order_acquire) != 0 ||
        g_lt.load(std::memory_order_acquire) != 0 ||
        (!self.rtToggleActive && g_rt.load(std::memory_order_acquire) != 0) ||
        self.dpadView.activeMask != 0) {
        return YES;
    }
    return NO;
}

- (void)updateStickFrameWatchdogState {
    const BOOL needWatchdog = [self hasAnyActiveTouchOrLatchedInput];
    if (needWatchdog) {
        if (!self.stickWatchdogTimer) {
            dispatch_source_t timer = dispatch_source_create(
                DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
            dispatch_source_set_timer(
                timer,
                dispatch_time(DISPATCH_TIME_NOW, 16LL * NSEC_PER_MSEC),
                16ULL * NSEC_PER_MSEC,
                2ULL * NSEC_PER_MSEC);
            __weak typeof(self) weakSelf = self;
            dispatch_source_set_event_handler(timer, ^{
                [weakSelf checkActiveSticksOnFrameTick];
            });
            self.stickWatchdogTimer = timer;
            self.stickWatchdogArmed = YES;
            dispatch_resume(timer);
        } else if (!self.stickWatchdogArmed) {
            self.stickWatchdogArmed = YES;
            dispatch_resume(self.stickWatchdogTimer);
        }
    } else if (self.stickWatchdogTimer && self.stickWatchdogArmed) {
        self.stickWatchdogArmed = NO;
        dispatch_suspend(self.stickWatchdogTimer);
    }
}

- (void)logTouchAnomaly:(const char *)kind
                 reason:(const char *)reason
                  phase:(NSInteger)phase
                     pt:(CGPoint)pt
                  newPt:(CGPoint)newPt
                  hasNew:(BOOL)hasNew
                 radius:(CGFloat)radius {
    char msg[192];
    if (hasNew) {
        std::snprintf(msg, sizeof(msg),
                      "%s (%s phase=%ld pt=%.0f,%.0f -> %.0f,%.0f r=%.1f)",
                      kind ? kind : "Stick",
                      reason ? reason : "stale",
                      static_cast<long>(phase),
                      static_cast<double>(pt.x), static_cast<double>(pt.y),
                      static_cast<double>(newPt.x), static_cast<double>(newPt.y),
                      static_cast<double>(radius));
    } else {
        std::snprintf(msg, sizeof(msg),
                      "%s (%s phase=%ld pt=%.0f,%.0f)",
                      kind ? kind : "Stick",
                      reason ? reason : "stale",
                      static_cast<long>(phase),
                      static_cast<double>(pt.x), static_cast<double>(pt.y));
    }
    MarathonIOS_LogLine("TOUCH", msg);
}

- (void)resetLeftStickVisualAndAtomicsAnimated:(BOOL)animated {
    self.leftStickAtOuterRim = NO;
    g_lx.store(0, std::memory_order_release);
    g_ly.store(0, std::memory_order_release);
    [self.leftStickView setStickVectorX:0 y:0 animated:animated];
}

- (void)resetRightCameraVisualAndAtomics {
    g_rx.store(0, std::memory_order_release);
    g_ry.store(0, std::memory_order_release);
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    self.cameraGhostRing.alpha = 0.0;
    self.cameraGhostRing.hidden = YES;
    [CATransaction commit];
}

// Universal 16ms Main-Thread Zero-Drift Watchdog: covers ALL tracked roles (LeftStick, RightCamera,
// D-Pad, ABXY, Buttons, Gear, QuickBar) AND enforces hard zero-drift invariants on every tick!
- (void)checkActiveSticksOnFrameTick {
    const BOOL viewUnavailable = (self.hidden || self.window == nil || self.controlsContainer.hidden);
    BOOL needButtonRecompute = NO;

    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        Sonic06TrackedTouchSlot *slot = self.touchSlots[i];
        const TouchRole role = slot.role;
        if (role == kRoleNone) continue;

        UITouch *tracked = slot.touch;
        const BOOL isNil = (tracked == nil);
        const NSInteger phase = tracked ? static_cast<NSInteger>(tracked.phase) : -1;
        const BOOL badPhase = (!isNil && (tracked.phase == UITouchPhaseEnded || tracked.phase == UITouchPhaseCancelled));
        const BOOL noWindow = (!isNil && tracked.window == nil);
        if (isNil || badPhase || noWindow || viewUnavailable) {
            const CGPoint lastPt = slot.lastPoint;
            const char *reason = isNil ? "frame-nil" : (badPhase ? "frame-phase" : (noWindow ? "frame-window" : "frame-hidden"));
            [self releaseSlotAtIndex:i animated:NO needButtonRecompute:&needButtonRecompute];
            if (role == kRoleLeftStick || role == kRoleRightCamera || role == kRoleDPad) {
                g_stickStaleResets.fetch_add(1u, std::memory_order_relaxed);
                g_stickStaleFrame.fetch_add(1u, std::memory_order_relaxed);
                [self logTouchAnomaly:(role == kRoleLeftStick ? "LeftStick stale" :
                                       (role == kRoleRightCamera ? "RightCam stale" : "DPad stale"))
                               reason:reason
                                phase:phase
                                   pt:lastPt
                                newPt:CGPointZero
                               hasNew:NO
                               radius:0.0];
            }
        }
    }

    if (needButtonRecompute) {
        [self recomputeAtomicButtonState];
    }

    // Hard Zero-Drift Invariants: impossible for any axis, D-Pad, or button to stay non-zero with zero live touches!
    if (![self hasActiveRole:kRoleLeftStick] &&
        (g_lx.load(std::memory_order_acquire) != 0 || g_ly.load(std::memory_order_acquire) != 0)) {
        [self resetLeftStickVisualAndAtomicsAnimated:NO];
        g_stickDriftGuards.fetch_add(1u, std::memory_order_relaxed);
        [self logTouchAnomaly:"LeftStick driftGuard"
                       reason:"zero-drift"
                        phase:-1
                           pt:CGPointZero
                        newPt:CGPointZero
                       hasNew:NO
                       radius:0.0];
    }
    if (![self hasActiveRole:kRoleRightCamera] &&
        (g_rx.load(std::memory_order_acquire) != 0 || g_ry.load(std::memory_order_acquire) != 0)) {
        [self resetRightCameraVisualAndAtomics];
        g_stickDriftGuards.fetch_add(1u, std::memory_order_relaxed);
        [self logTouchAnomaly:"RightCam driftGuard"
                       reason:"zero-drift"
                        phase:-1
                           pt:CGPointZero
                        newPt:CGPointZero
                       hasNew:NO
                       radius:0.0];
    }
    if (![self hasActiveRole:kRoleDPad] && self.dpadView.activeMask != 0) {
        [self.dpadView setVisualMask:0];
        [self recomputeAtomicButtonState];
        g_stickDriftGuards.fetch_add(1u, std::memory_order_relaxed);
    }
    if (viewUnavailable && self.rtToggleActive) {
        [self setRTToggleActive:NO];
    } else {
        [self checkContextGaugeDepletionAutoUnlatch];
    }
    const uint8_t expectedLatchedRT = self.rtToggleActive ? 255 : 0;
    if (![self hasActiveRole:kRoleDPad] &&
        ![self hasActiveRole:kRoleABXY] &&
        ![self hasActiveRole:kRoleButton] &&
        (g_buttons.load(std::memory_order_acquire) != 0 ||
         g_lt.load(std::memory_order_acquire) != 0 ||
         g_rt.load(std::memory_order_acquire) != expectedLatchedRT)) {
        [self.dpadView setVisualMask:0];
        [self recomputeAtomicButtonState];
        g_buttons.store(0, std::memory_order_release);
        g_pendingLatchMask.store(0u, std::memory_order_release);
        g_prevPublishedFullMask.store(0u, std::memory_order_release);
        g_lt.store(0, std::memory_order_release);
        g_manualRT.store(0, std::memory_order_release);
        g_rt.store(expectedLatchedRT, std::memory_order_release);
        g_stickDriftGuards.fetch_add(1u, std::memory_order_relaxed);
    }

    [self updateStickFrameWatchdogState];
}

- (StaleTouchReason)staleReasonForSlot:(Sonic06TrackedTouchSlot *)slot withAllTouches:(NSSet<UITouch *> *)allTouches {
    if (!slot || slot.role == kRoleNone) return kStaleNone;
    UITouch *tracked = slot.touch;
    if (tracked == nil) return kStalePhase;
    const UITouchPhase phase = tracked.phase;
    if (phase == UITouchPhaseEnded || phase == UITouchPhaseCancelled) return kStalePhase;
    if (tracked.window == nil) return kStalePhase;
    // CRITICAL iOS FIX: Only treat event.allTouches as authoritative for UIEventTypeTouches events
    // with a non-empty touch set; absent tracked touches are silently cancelled/dropped zombies.
    if (allTouches != nil && allTouches.count > 0 && ![allTouches containsObject:tracked]) return kStaleMissing;
    return kStaleNone;
}

- (BOOL)canClaimOrTakeoverLeftStickForTouch:(UITouch *)incoming
                                    atPoint:(CGPoint)pt
                                  withEvent:(UIEvent *)event {
    if (!incoming) return NO;
    NSSet<UITouch *> *allTouches = (event != nil && event.type == UIEventTypeTouches) ? [event allTouches] : nil;
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        Sonic06TrackedTouchSlot *slot = self.touchSlots[i];
        if (slot.role != kRoleLeftStick) continue;

        UITouch *tracked = slot.touch;
        const StaleTouchReason staleReason = [self staleReasonForSlot:slot withAllTouches:allTouches];
        if (staleReason != kStaleNone) {
            const NSInteger phase = tracked ? static_cast<NSInteger>(tracked.phase) : -1;
            const CGPoint oldPt = tracked ? [tracked locationInView:self] : slot.lastPoint;
            [self releaseSlotAtIndex:i animated:NO needButtonRecompute:nil];
            g_stickStaleResets.fetch_add(1u, std::memory_order_relaxed);
            if (staleReason == kStaleMissing) {
                g_stickStaleMissing.fetch_add(1u, std::memory_order_relaxed);
            } else {
                g_stickStalePhase.fetch_add(1u, std::memory_order_relaxed);
            }
            [self logTouchAnomaly:"LeftStick stale"
                           reason:(staleReason == kStaleMissing ? "missing" : "phase")
                            phase:phase
                               pt:oldPt
                            newPt:pt
                           hasNew:YES
                           radius:incoming.majorRadius];
            return YES;
        }
        return NO;
    }
    return YES;
}

// Automatically release any touch slot whose UITouch ended/cancelled, detached from window,
// or disappeared from UIKit's active UIEventTypeTouches event.allTouches set.
- (BOOL)pruneStaleTouchSlotsWithEvent:(UIEvent *)event {
    NSSet<UITouch *> *allTouches = (event != nil && event.type == UIEventTypeTouches) ? [event allTouches] : nil;
    BOOL needButtonRecompute = NO;
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        Sonic06TrackedTouchSlot *slot = self.touchSlots[i];
        if (slot.role == kRoleNone) continue;
        const StaleTouchReason staleReason = [self staleReasonForSlot:slot withAllTouches:allTouches];
        if (staleReason != kStaleNone) {
            const TouchRole role = slot.role;
            UITouch *tracked = slot.touch;
            const NSInteger phase = tracked ? static_cast<NSInteger>(tracked.phase) : -1;
            const CGPoint oldPt = tracked ? [tracked locationInView:self] : slot.lastPoint;
            [self releaseSlotAtIndex:i animated:NO needButtonRecompute:&needButtonRecompute];
            if (role == kRoleLeftStick || role == kRoleRightCamera || role == kRoleDPad) {
                g_stickStaleResets.fetch_add(1u, std::memory_order_relaxed);
                if (staleReason == kStaleMissing) {
                    g_stickStaleMissing.fetch_add(1u, std::memory_order_relaxed);
                } else {
                    g_stickStalePhase.fetch_add(1u, std::memory_order_relaxed);
                }
                [self logTouchAnomaly:(role == kRoleLeftStick ? "LeftStick stale" :
                                       (role == kRoleRightCamera ? "RightCam stale" : "DPad stale"))
                               reason:(staleReason == kStaleMissing ? "missing" : "phase")
                                phase:phase
                                   pt:oldPt
                                newPt:CGPointZero
                               hasNew:NO
                               radius:0.0];
            }
        }
    }
    [self updateStickFrameWatchdogState];
    return needButtonRecompute;
}

- (void)touchesBegan:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    if (self.tvGamepadMode && self.tvPhysicalControllerMode && self.tvOledBlackoutActive) {
        [self wakeTVOledScreenAnimated:YES];
        [self triggerFastTapHaptic:NO];
        return;
    }
    if (self.tvGamepadMode && self.tvPhysicalControllerMode) {
        [self scheduleTVOledBlackoutTimer];
    }
    [self wakeControlsAnimated:YES];
    BOOL needButtonRecompute = [self pruneStaleTouchSlotsWithEvent:event];
    int pendingHaptic = 0; // 0=none, 1=light, 2=primary ABXY

    for (UITouch *t in touches) {
        if ([self findSlotForTouch:t] >= 0) continue;
        CGPoint pt = [t locationInView:self];

        // -1. QR Pairing Modal captures all touches cleanly when open (Copy Link / Close / outside dismiss)
        if (self.p2PairingModalOpen && !self.p2PairingBackdropView.hidden) {
            [self allocSlotForTouch:t role:kRoleP2Modal button:nil atPoint:pt];
            CGPoint cardPt = [self convertPoint:pt toView:self.p2PairingCardView];
            if (CGRectContainsPoint(CGRectInset(self.p2CardCopyBtn.frame, -8.0, -8.0), cardPt)) {
                [self copyP2LinkToPasteboard];
            } else if (CGRectContainsPoint(CGRectInset(self.p2CardCloseBtn.frame, -8.0, -8.0), cardPt)) {
                [self triggerFastTapHaptic:NO];
                [self setP2PairingModalOpen:NO animated:YES];
            } else if (!CGRectContainsPoint(self.p2PairingCardView.frame, pt)) {
                [self triggerFastTapHaptic:NO];
                [self setP2PairingModalOpen:NO animated:YES];
            }
            continue;
        }

        // -0.5. Floating "Abbina" / "Connesso" Pill opens QR Pairing Modal on tap
        if (self.twoPlayerEnabled && !self.p2StatusPillView.hidden && self.p2StatusPillView.alpha > 0.25 &&
            CGRectContainsPoint(CGRectInset(self.p2StatusPillView.frame, -8.0, -8.0), pt)) {
            [self allocSlotForTouch:t role:kRoleP2Pill button:nil atPoint:pt];
            [self triggerFastTapHaptic:YES];
            [self setP2PairingModalOpen:YES animated:YES];
            continue;
        }

        // 0a. Quick-HUD Drawer pills, TV Mode button & 2-Player button (when open)
        if (self.quickBarOpen && CGRectContainsPoint(CGRectInset(self.quickBarView.frame, -8.0, -8.0), pt)) {
            NSInteger itemId = [self hitQuickBarItemIdAtPoint:pt];
            int slot = [self allocSlotForTouch:t role:kRoleQuickBar button:nil atPoint:pt];
            if (slot >= 0 && itemId != 0) {
                self.touchSlots[slot].quickPillId = itemId;
                if (itemId == kQuickPillTVMode) {
                    self.tvModeButton.pressedState = YES;
                } else if (itemId == kQuickPillTwoPlayers) {
                    self.twoPlayersButton.pressedState = YES;
                } else if (itemId == kQuickPillDiagLog) {
                    self.pillDiagLog.pressedState = YES;
                } else {
                    for (Sonic06QuickBarPill *pill in self.quickPills) {
                        if (pill.pillId == itemId) {
                            pill.pressedState = YES;
                            break;
                        }
                    }
                }
                [self handleQuickPillAction:itemId];
            }
            continue;
        }

        // 0b. Top-Center Multifunction Clockwork Gear Button
        if (CGRectContainsPoint(self.gearHitZone, pt)) {
            if ([self allocSlotForTouch:t role:kRoleGearMenu button:nil atPoint:pt] >= 0) {
                [self.gearButton setPressedVisual:YES];
                [self toggleQuickBarOpen:!self.quickBarOpen animated:YES];
                if (pendingHaptic == 0) pendingHaptic = 1;
            }
            continue;
        }

        // In TV Physical Controller mode or Handheld/Duo Controller-Only mode, virtual gamepad controls are hidden & disabled
        if ((self.tvGamepadMode && self.tvPhysicalControllerMode) || (self.gearOnlyControllerMode && !self.tvGamepadMode)) {
            continue;
        }

        // 1. Check shoulders / triggers / BACK / START (expanded +16pt hit rect)
        Sonic06PadButton *otherBtn = [self hitOtherButtonAtPoint:pt];
        if (otherBtn) {
            if ([self allocSlotForTouch:t role:kRoleButton button:otherBtn atPoint:pt] >= 0) {
                if (otherBtn.padTag == kBtnStart && self.rtToggleActive) {
                    [self setRTToggleActive:NO];
                }
                if (self.tvGamepadMode) {
                    pendingHaptic = 2;
                } else if (pendingHaptic == 0) {
                    pendingHaptic = 1;
                }
                needButtonRecompute = YES;
            }
            continue;
        }

        // 1b. Minimal Contextual RT Toggle Button (hit-tested BEFORE ABXY diamond fallback & RightCamera!)
        if ([self hitContextRTButtonAtPoint:pt]) {
            if ([self allocSlotForTouch:t role:kRoleContextRT button:nil atPoint:pt] >= 0) {
                [self.contextRTButton setPressedVisual:YES];
                [self setRTToggleActive:!self.rtToggleActive];
                if (pendingHaptic == 0) pendingHaptic = 1;
            }
            continue;
        }

        // 2. Check ABXY face buttons (zero dead gaps inside diamond + supports thumb-sliding!)
        Sonic06PadButton *abxyBtn = [self hitABXYButtonAtPoint:pt allowDiamondFallback:YES];
        if (abxyBtn) {
            if ([self allocSlotForTouch:t role:kRoleABXY button:abxyBtn atPoint:pt] >= 0) {
                pendingHaptic = 2;
                needButtonRecompute = YES;
            }
            continue;
        }

        // 2b. Prioritize direct touches on/around the Left Analog Stick ring BEFORE D-Pad
        // so pushing right on the joystick NEVER gets accidentally captured as D-Pad!
        const BOOL nearLeftRing = [self isPointNearLeftStickRing:pt];
        if (nearLeftRing) {
            if ([self canClaimOrTakeoverLeftStickForTouch:t atPoint:pt withEvent:event]) {
                if ([self beginLeftStickForTouch:t atPoint:pt]) {
                    if (pendingHaptic == 0) pendingHaptic = 1;
                }
                continue;
            }
        }

        // 3. Check 8-way D-Pad (tight left edge so stick never loses right-side touches)
        if (CGRectContainsPoint(self.dpadHitZone, pt)) {
            if (![self hasActiveRole:kRoleDPad]) {
                if ([self allocSlotForTouch:t role:kRoleDPad button:nil atPoint:pt] >= 0) {
                    CGPoint localPt = [self convertPoint:pt toView:self.dpadView];
                    uint32_t newMask = [self.dpadView directionMaskForLocalPoint:localPt];
                    [self.dpadView setVisualMask:newMask];
                    if (newMask != 0 && pendingHaptic == 0) pendingHaptic = 1;
                    needButtonRecompute = YES;
                }
                continue;
            }
        }

        // 4. Check Left Analog Stick outer floating capture zone (with palm/bezel rejection + smart handoff!)
        if (CGRectContainsPoint(self.leftStickZone, pt)) {
            if ([self canClaimOrTakeoverLeftStickForTouch:t atPoint:pt withEvent:event]) {
                if ([self beginLeftStickForTouch:t atPoint:pt]) {
                    if (pendingHaptic == 0) pendingHaptic = 1;
                }
                continue;
            }
        }

        // 5. Right camera swipe zone
        if (CGRectContainsPoint(self.rightCameraZone, pt)) {
            if (![self hasActiveRole:kRoleRightCamera]) {
                if ([self allocSlotForTouch:t role:kRoleRightCamera button:nil atPoint:pt] >= 0) {
                    self.rightStickOrigin = pt;
                    [CATransaction begin];
                    [CATransaction setDisableActions:YES];
                    self.cameraGhostRing.hidden = NO;
                    self.cameraGhostRing.center = pt;
                    self.cameraGhostRing.alpha = 0.55;
                    [CATransaction commit];
                    [self updateStickFrameWatchdogState];
                }
                continue;
            }
        }
    }

    // Commit atomic button state BEFORE triggering haptics so game thread sees press with zero delay!
    if (needButtonRecompute) {
        [self recomputeAtomicButtonState];
    }
    if (pendingHaptic != 0) {
        [self triggerFastTapHaptic:(pendingHaptic == 2)];
    }
}

- (void)touchesMoved:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    BOOL needButtonRecompute = [self pruneStaleTouchSlotsWithEvent:event];
    int pendingHaptic = 0;
    const uint64_t nowMs = TouchMonotonicNowMs();

    for (UITouch *t in touches) {
        CGPoint pt = [t locationInView:self];
        int idx = [self findSlotForTouch:t];
        if (idx < 0) {
            // Seamless left-stick drag adoption: if a quick thumb re-press overlapped a previous touch
            // or recovered from a screen-edge gesture, adopt the drag immediately (still guarded by palm/bezel filter!).
            if (!self.p2PairingModalOpen &&
                !(self.tvGamepadMode && self.tvPhysicalControllerMode) &&
                !(self.gearOnlyControllerMode && !self.tvGamepadMode) &&
                ([self isPointNearLeftStickRing:pt] || CGRectContainsPoint(self.leftStickZone, pt)) &&
                !CGRectContainsPoint(self.gearHitZone, pt) &&
                !CGRectContainsPoint(self.dpadHitZone, pt) &&
                [self hitOtherButtonAtPoint:pt] == nil &&
                [self canClaimOrTakeoverLeftStickForTouch:t atPoint:pt withEvent:event]) {
                [self beginLeftStickForTouch:t atPoint:pt];
            }
            continue;
        }
        Sonic06TrackedTouchSlot *slot = self.touchSlots[idx];
        slot.lastSeenMs = nowMs;
        if (std::hypot(pt.x - slot.lastPoint.x, pt.y - slot.lastPoint.y) > 1.5) {
            slot.lastMovedMs = nowMs;
            slot.lastPoint = pt;
        }

        switch (slot.role) {
            case kRoleLeftStick:
                [self updateLeftStickForPoint:pt];
                break;

            case kRoleRightCamera:
                [self updateRightCameraForPoint:pt];
                break;

            case kRoleDPad: {
                CGPoint localPt = [self convertPoint:pt toView:self.dpadView];
                uint32_t prevMask = self.dpadView.activeMask;
                uint32_t newMask = [self.dpadView directionMaskForLocalPoint:localPt];
                if (newMask != prevMask) {
                    [self.dpadView setVisualMask:newMask];
                    if (newMask != 0 && pendingHaptic == 0) pendingHaptic = 1;
                    needButtonRecompute = YES;
                }
                break;
            }

            case kRoleABXY: {
                // Seamless thumb-sliding across A / B / X / Y (essential for Sonic combos!)
                Sonic06PadButton *nextBtn = [self hitABXYButtonAtPoint:pt allowDiamondFallback:YES];
                if (nextBtn != slot.activeButton) {
                    slot.activeButton = nextBtn;
                    if (nextBtn != nil) pendingHaptic = 2;
                    needButtonRecompute = YES;
                }
                break;
            }

            case kRoleQuickBar:
            case kRoleButton:
            default:
                break;
        }
    }

    if (needButtonRecompute) {
        [self recomputeAtomicButtonState];
    }
    if (pendingHaptic != 0) {
        [self triggerFastTapHaptic:(pendingHaptic == 2)];
    }
}

- (void)touchesEnded:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    BOOL needButtonRecompute = NO;
    BOOL releasedPrimaryButton = NO;

    // CRITICAL FIX: Process every explicitly ended/cancelled touch in `touches` FIRST so normal
    // finger lifts are cleanly released (never misclassified as stale before this loop runs!).
    for (UITouch *t in touches) {
        int idx = [self findSlotForTouch:t];
        if (idx < 0) continue;

        const TouchRole role = self.touchSlots[idx].role;
        if (role == kRoleABXY || role == kRoleButton) {
            releasedPrimaryButton = YES;
        }
        [self releaseSlotAtIndex:idx animated:YES needButtonRecompute:&needButtonRecompute];
    }

    // Now prune any OTHER tracked slots whose UITouch ended/cancelled/vanished without being delivered in `touches`.
    if ([self pruneStaleTouchSlotsWithEvent:event]) {
        needButtonRecompute = YES;
    }

    // Stuck-Button Failsafe: verify remaining slots strictly require an actively tracked touch
    // (UITouchPhaseBegan / Moved / Stationary) and count remaining active touches.
    int activeTouchCount = 0;
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        Sonic06TrackedTouchSlot *slot = self.touchSlots[i];
        if (slot.role == kRoleNone) continue;
        if (![self isSlotTouchActive:slot]) {
            [self releaseSlotAtIndex:i animated:YES needButtonRecompute:&needButtonRecompute];
        } else {
            activeTouchCount += 1;
        }
    }

    // Always recompute virtual button + D-Pad + trigger bitmask strictly from remaining active touches!
    [self recomputeAtomicButtonState];

    // Hard failsafe: when zero fingers remain on screen (activeTouchCount == 0), immediately clear
    // the entire virtual button mask, D-Pad, triggers, and stick axes so no button (BTN_START, BTN_A,
    // etc.) can EVER stay stuck (while preserving 1-poll g_pendingLatchMask for just-released taps
    // and intentional contextual RT toggle).
    if (activeTouchCount == 0) {
        [self.dpadView setVisualMask:0];
        const uint8_t effectiveRT = self.rtToggleActive ? 255 : 0;
        g_buttons.store(0, std::memory_order_release);
        g_lt.store(0, std::memory_order_release);
        g_manualRT.store(0, std::memory_order_release);
        g_rtToggleLatched.store(self.rtToggleActive ? true : false, std::memory_order_release);
        g_rt.store(effectiveRT, std::memory_order_release);
        g_prevPublishedFullMask.store(effectiveRT != 0 ? (1u << 17) : 0u, std::memory_order_release);
        [self resetLeftStickVisualAndAtomicsAnimated:YES];
        [self resetRightCameraVisualAndAtomics];
        for (Sonic06PadButton *btn in self.allButtons) {
            [btn setPressedVisual:NO];
        }
        [self.contextRTButton setPressedVisual:NO];
        [self.gearButton setPressedVisual:NO];
    }

    [self updateStickFrameWatchdogState];
    // Crisp tactile microswitch release click in TV Mode so eyes-free fingers confirm button lift
    if (releasedPrimaryButton && self.tvGamepadMode) {
        [self triggerTVTactileDetentWithIntensity:0.55];
    }
    if (![self hasAnyActiveTouch]) {
        [self scheduleIdleFadeTimer];
    }
}

- (void)touchesCancelled:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    [self touchesEnded:touches withEvent:event];
}

- (void)resetAllInputs {
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        [self.touchSlots[i] reset];
    }
    [self updateStickFrameWatchdogState];
    self.leftStickAtOuterRim = NO;
    self.rtToggleActive = NO;
    g_buttons.store(0, std::memory_order_release);
    g_pendingLatchMask.store(0u, std::memory_order_release);
    g_prevPublishedFullMask.store(0u, std::memory_order_release);
    g_lt.store(0, std::memory_order_release);
    g_manualRT.store(0, std::memory_order_release);
    g_rtToggleLatched.store(false, std::memory_order_release);
    g_rt.store(0, std::memory_order_release);
    g_lx.store(0, std::memory_order_release);
    g_ly.store(0, std::memory_order_release);
    g_rx.store(0, std::memory_order_release);
    g_ry.store(0, std::memory_order_release);

    [self.leftStickView setStickVectorX:0 y:0 animated:NO];
    [self.dpadView setVisualMask:0];
    self.cameraGhostRing.alpha = 0.0;
    self.cameraGhostRing.hidden = YES;
    for (Sonic06PadButton *btn in self.allButtons) {
        [btn setPressedVisual:NO];
    }
    [self.contextRTButton setToggleActive:NO animated:NO];
    [self.contextRTButton setPressedVisual:NO];
    [self.gearButton setPressedVisual:NO];
    for (Sonic06QuickBarPill *pill in self.quickPills) {
        pill.pressedState = NO;
    }
    self.tvModeButton.pressedState = NO;
    self.twoPlayersButton.pressedState = NO;
    [self scheduleIdleFadeTimer];
}

- (void)applyInputDeviceVisibility {
    MarathonIOS_RefreshConnectedInputHardware();
    if (self.tvGamepadMode && self.tvPhysicalControllerMode) {
        const int currentPhysCount = g_physicalControllerCount.load(std::memory_order_acquire);
        if (currentPhysCount == 0 || (self.tvConnectedControllerCount > 0 && currentPhysCount < self.tvConnectedControllerCount)) {
            // A physical controller disconnected while in TV Physical Controller mode:
            // automatically wake the iPhone OLED screen and fall back to Virtual Controller!
            [self setTVPhysicalControllerMode:NO animated:YES showToast:NO];
            [self showToast:MarathonIOSLocalizedString(@"tv_toast_ctrl_lost") duration:3.0];
        } else {
            self.tvConnectedControllerCount = currentPhysCount;
        }
    }
    const BOOL castModalOpen = g_wirelessCastModalOpen.load(std::memory_order_acquire);
    const BOOL duoMode = self.duoSeatedModeActive && !self.tvGamepadMode;
    // In Duo Seated Mode, keep the dedicated lower TV-Mode style controller deck VISIBLE even when KBM=1!
    // Only hide the virtual deck in Seated mode when an actual physical gamepad controller (PhysPads > 0) is connected.
    const BOOL duoPhys = duoMode && (g_physicalControllerCount.load(std::memory_order_acquire) > 0);
    const BOOL overlayHidden = MarathonIOS_ShouldHideTouchOverlay(self.tvGamepadMode);
    const BOOL gearOnly = duoMode ? duoPhys : (!overlayHidden && MarathonIOS_ShouldHideVirtualPadForExternalInput(self.tvGamepadMode));
    const BOOL effectiveHidden = duoMode ? NO : overlayHidden;
    const BOOL finalHidden = castModalOpen ? YES : effectiveHidden;
    if (finalHidden) {
        [self cancelTVOledBlackoutTimer];
        if (!self.hidden || castModalOpen) {
            [self toggleQuickBarOpen:NO animated:NO];
            [self resetAllInputs];
        }
    } else if ((gearOnly && !self.gearOnlyControllerMode) || (duoPhys && !self.duoPhysicalControllerActive)) {
        [self resetAllInputs];
    }
    self.hidden = finalHidden;
    self.userInteractionEnabled = !finalHidden;
    self.gearOnlyControllerMode = gearOnly;
    self.duoPhysicalControllerActive = duoPhys;
    if (castModalOpen) {
        [self updateFPSOverlayAnchor];
        return;
    }
    if (duoMode) {
        self.gearOnlyControllerMode = duoPhys;
        if (duoPhys) {
            // Physical controller connected in Duo Seated Mode: pure OLED black resting surface + Gear button, ZERO redundant virtual buttons!
            self.tvOledBlackoutView.hidden = NO;
            self.tvOledBlackoutView.alpha = 1.0;
            self.tvBackdropView.hidden = YES;
            self.tvBackdropView.alpha = 0.0;
            self.controlsContainer.hidden = YES;
            self.controlsContainer.alpha = 0.0;
        } else {
            self.tvOledBlackoutView.hidden = YES;
            self.tvOledBlackoutView.alpha = 0.0;
            self.tvBackdropView.hidden = NO;
            self.tvBackdropView.alpha = 1.0;
            self.controlsContainer.hidden = NO;
            self.controlsContainer.alpha = 1.0;
        }
        [self.gearButton.layer removeAllAnimations];
        self.gearButton.hidden = NO;
        self.gearButton.alpha = 1.0;
        [self bringSubviewToFront:self.gearButton];
        [self bringSubviewToFront:self.quickBarView];
        if (self.twoPlayerEnabled) {
            [self bringSubviewToFront:self.p2StatusPillView];
        }
        if (self.p2PairingModalOpen) {
            [self bringSubviewToFront:self.p2PairingBackdropView];
        }
        [self bringSubviewToFront:self.toastLabel];
    } else if (!effectiveHidden && !(self.tvGamepadMode && self.tvPhysicalControllerMode)) {
        if (!self.tvGamepadMode) {
            self.tvBackdropView.hidden = YES;
            self.tvBackdropView.alpha = 0.0;
            self.tvOledBlackoutView.hidden = YES;
            self.tvOledBlackoutView.alpha = 0.0;
        }
        if (gearOnly) {
            self.controlsContainer.hidden = YES;
            self.controlsContainer.alpha = 0.0;
        } else {
            self.controlsContainer.hidden = NO;
            self.controlsContainer.alpha = self.tvGamepadMode ? 1.0 : self.preferredOpacity;
        }
        if (!self.isIdleFaded || self.tvGamepadMode) {
            self.gearButton.hidden = NO;
            self.gearButton.alpha = self.tvGamepadMode ? 1.0 : self.preferredOpacity;
        }
        [self bringSubviewToFront:self.gearButton];
        [self bringSubviewToFront:self.quickBarView];
        if (self.twoPlayerEnabled) {
            [self bringSubviewToFront:self.p2StatusPillView];
        }
        if (self.p2PairingModalOpen) {
            [self bringSubviewToFront:self.p2PairingBackdropView];
        }
        [self bringSubviewToFront:self.toastLabel];
    } else if (!self.tvGamepadMode && !duoMode) {
        self.tvBackdropView.hidden = YES;
        self.tvBackdropView.alpha = 0.0;
        self.tvOledBlackoutView.hidden = YES;
        self.tvOledBlackoutView.alpha = 0.0;
    }
    [self updateFPSOverlayAnchor];
    if (!effectiveHidden) {
        [self wakeControlsAnimated:YES];
    }
}

- (void)observePhysicalControllers {
    EnableBackgroundControllerMonitoring();
    MarathonIOS_LoadSavedGenericButtonMap();
    MarathonIOS_RefreshConnectedInputHardware();
    NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
    void (^onHardwareChange)(NSNotification *) = ^(__unused NSNotification *note) {
        [self applyInputDeviceVisibility];
    };
    [nc addObserverForName:GCControllerDidConnectNotification
                    object:nil
                     queue:[NSOperationQueue mainQueue]
                usingBlock:onHardwareChange];
    [nc addObserverForName:GCControllerDidDisconnectNotification
                    object:nil
                     queue:[NSOperationQueue mainQueue]
                usingBlock:onHardwareChange];
    [nc addObserverForName:GCKeyboardDidConnectNotification
                    object:nil
                     queue:[NSOperationQueue mainQueue]
                usingBlock:onHardwareChange];
    [nc addObserverForName:GCKeyboardDidDisconnectNotification
                    object:nil
                     queue:[NSOperationQueue mainQueue]
                usingBlock:onHardwareChange];
    [nc addObserverForName:GCMouseDidConnectNotification
                    object:nil
                     queue:[NSOperationQueue mainQueue]
                usingBlock:onHardwareChange];
    [nc addObserverForName:GCMouseDidDisconnectNotification
                    object:nil
                     queue:[NSOperationQueue mainQueue]
                usingBlock:onHardwareChange];
}

@end

static MarathonTouchOverlayView *g_overlayView = nil;
static UIView *g_genericMapperView = nil;
static UIView *g_wirelessCastModalView = nil;
static std::atomic<uint64_t> g_lastRumbleMs{0};
static std::atomic<uint64_t> g_lastPhysRumbleMs[2] = {0, 0};
static std::atomic<bool> g_edgeDeferralInstalled{false};

// Early runtime-safe UIHingeInteraction observer attached as soon as UIKit_ShowWindow creates the root UIWindow
// (millisecond 0 instead of waiting ~1s for virtual controller overlay attach). Strictly Phone idiom & weak-linked!
static void KronosInstallEarlyDuoHingeObserverOnWindow(UIWindow *window) {
    InstallDuoOrientationSwizzleGuardIfNeeded();
    if ([UIDevice currentDevice].userInterfaceIdiom != UIUserInterfaceIdiomPhone) return;
    if (!window) return;
    // iOS 27.3 defensive guard: NEVER attach UIHingeInteraction or set Foldable=1 on non-foldable iPhones or iPads!
    if (!IsRealFoldableHardwareOrDuoGeometry(window)) {
        return;
    }
    g_isFoldableDevice.store(true, std::memory_order_release);
    static dispatch_once_t s_devOriOnce;
    dispatch_once(&s_devOriOnce, ^{
        [[UIDevice currentDevice] beginGeneratingDeviceOrientationNotifications];
    });
    if (g_earlyDuoHingeInteraction != nil && g_earlyDuoHingeHostWindow == window) return;

    @try {
        Class hingeCls = NSClassFromString(@"UIHingeInteraction");
        SEL initSel = NSSelectorFromString(@"initWithUpdateHandler:");
        SEL addIntSel = NSSelectorFromString(@"addInteraction:");
        if (!hingeCls || ![hingeCls instancesRespondToSelector:initSel] || ![window respondsToSelector:addIntSel]) {
            return;
        }
        __weak UIWindow *weakWin = window;
        void (^updateBlock)(id, id) = ^(id interaction, id update) {
            @try {
                (void)interaction;
                if (!update) return;
                UIWindow *guardWin = weakWin ?: FindActiveAppWindow();
                if (!IsRealFoldableHardwareOrDuoGeometry(guardWin)) {
                    return;
                }
                if (g_overlayView) {
                    [g_overlayView handleDuoHingeUpdate:update];
                    return;
                }
                SEL hingeSel = NSSelectorFromString(@"hinge");
                if (![update respondsToSelector:hingeSel]) return;
                id hinge = ((id (*)(id, SEL))objc_msgSend)(update, hingeSel);
                if (!hinge) {
                    g_duoHingeStatus.store(0, std::memory_order_release);
                    g_duoHingeAngleDeg.store(0.0f, std::memory_order_release);
                    return;
                }
                NSInteger status = 0;
                SEL statusSel = NSSelectorFromString(@"status");
                if ([hinge respondsToSelector:statusSel]) {
                    status = ((NSInteger (*)(id, SEL))objc_msgSend)(hinge, statusSel);
                }
                double angleDeg = 0.0;
                SEL angleSel = NSSelectorFromString(@"angle");
                if ([hinge respondsToSelector:angleSel]) {
                    const double angleRaw = ((double (*)(id, SEL))objc_msgSend)(hinge, angleSel);
                    if (std::isfinite(angleRaw)) {
                        angleDeg = (angleRaw <= 6.5) ? (angleRaw * (180.0 / M_PI)) : angleRaw;
                    }
                }
                // NEVER set g_isFoldableDevice = true from a UIHingeInteraction callback!
                if (!g_isFoldableDevice.load(std::memory_order_acquire)) {
                    return;
                }
                g_duoHingeStatus.store(static_cast<int>(status), std::memory_order_release);
                g_duoHingeAngleDeg.store(static_cast<float>(angleDeg), std::memory_order_release);

                dispatch_async(dispatch_get_main_queue(), ^{
                    UIWindow *w = weakWin ?: FindActiveAppWindow();
                    if (!w) return;
                    if (g_overlayView) {
                        [g_overlayView syncDuoPortraitOrientationSupportOnWindow:w];
                        [g_overlayView evaluateDuoSeatedModeWithDebounce:YES];
                        return;
                    }
                    const UIInterfaceOrientationMask mask = KronosAllowedOrientations(w);
                    KronosSyncSDLOrientationsHint(mask);
                    UIViewController *rootVC = w.rootViewController;
                    if (rootVC && [rootVC respondsToSelector:@selector(setNeedsUpdateOfSupportedInterfaceOrientations)]) {
                        [rootVC setNeedsUpdateOfSupportedInterfaceOrientations];
                    }
                    if (rootVC && rootVC.presentedViewController &&
                        [rootVC.presentedViewController respondsToSelector:@selector(setNeedsUpdateOfSupportedInterfaceOrientations)]) {
                        [rootVC.presentedViewController setNeedsUpdateOfSupportedInterfaceOrientations];
                    }
                    if (g_externalDisplayAccessoryVC &&
                        [g_externalDisplayAccessoryVC respondsToSelector:@selector(setNeedsUpdateOfSupportedInterfaceOrientations)]) {
                        [g_externalDisplayAccessoryVC setNeedsUpdateOfSupportedInterfaceOrientations];
                    }
                    if (@available(iOS 16.0, *)) {
                        UIWindowScene *ws = w.windowScene;
                        if (ws && IsDuoInnerDisplay(w) &&
                            g_duoHingeStatus.load(std::memory_order_acquire) == 2 &&
                            mask == UIInterfaceOrientationMaskPortrait &&
                            !UIInterfaceOrientationIsPortrait(ws.interfaceOrientation)) {
                            UIWindowSceneGeometryPreferencesIOS *prefs =
                                [[UIWindowSceneGeometryPreferencesIOS alloc] initWithInterfaceOrientations:UIInterfaceOrientationMaskPortrait];
                            [ws requestGeometryUpdateWithPreferences:prefs errorHandler:^(NSError *err) {
                                if (err) {
                                    char errMsg[256];
                                    std::snprintf(errMsg, sizeof(errMsg),
                                        "requestGeometryUpdate error: (early Portrait) code=%ld %s",
                                        static_cast<long>(err.code),
                                        err.localizedDescription ? err.localizedDescription.UTF8String : "unknown");
                                    MarathonIOS_LogLine("DUO", errMsg);
                                }
                            }];
                        }
                    }
                });
            } @catch (NSException *ex) {
                char errMsg[224];
                std::snprintf(errMsg, sizeof(errMsg),
                    "early UIHingeInteraction updateHandler caught NSException: %s (%s)",
                    ex.name ? ex.name.UTF8String : "unknown",
                    ex.reason ? ex.reason.UTF8String : "none");
                MarathonIOS_LogLine("DUO", errMsg);
            }
        };

        id allocObj = ((id (*)(id, SEL))objc_msgSend)((id)hingeCls, @selector(alloc));
        if (!allocObj) return;
        id interaction = ((id (*)(id, SEL, id))objc_msgSend)(allocObj, initSel, [updateBlock copy]);
        if (!interaction) return;

        ((void (*)(id, SEL, id))objc_msgSend)(window, addIntSel, interaction);
        g_earlyDuoHingeInteraction = interaction;
        g_earlyDuoHingeHostWindow = window;
        MarathonIOS_LogLine("DUO", "Attached early runtime UIHingeInteraction observer (2-arg updateHandler) to root UIWindow");
    } @catch (NSException *ex) {
        char errMsg[224];
        std::snprintf(errMsg, sizeof(errMsg),
            "KronosInstallEarlyDuoHingeObserver caught NSException: %s (%s)",
            ex.name ? ex.name.UTF8String : "unknown",
            ex.reason ? ex.reason.UTF8String : "none");
        MarathonIOS_LogLine("DUO", errMsg);
    }
}

static inline void AtomicAddFloat(std::atomic<float>& target, float delta) {
    float oldVal = target.load(std::memory_order_relaxed);
    while (!target.compare_exchange_weak(oldVal, oldVal + delta, std::memory_order_relaxed)) {}
}

static NSString *MarathonIOSMapperLocalizedString(NSString *key) {
    static NSDictionary<NSString *, NSDictionary<NSString *, NSString *> *> *s_table = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        s_table = @{
            @"en": @{
                @"title": @"Generic Controller Mapping",
                @"subtitle": @"Tap an action, then press a button on your controller.",
                @"listening": @"Press any button...",
                @"reset": @"Reset (Xbox)",
                @"done": @"Done",
                @"no_ctrl": @"Connect a physical controller to remap buttons.",
                @"default_tag": @"Xbox"
            },
            @"it": @{
                @"title": @"Mappatura Controller Generico",
                @"subtitle": @"Tocca un'azione, poi premi un pulsante sul controller.",
                @"listening": @"Premi un pulsante...",
                @"reset": @"Ripristina (Xbox)",
                @"done": @"Fine",
                @"no_ctrl": @"Collega un controller fisico per rimappare i pulsanti.",
                @"default_tag": @"Xbox"
            },
            @"ja": @{
                @"title": @"汎用コントローラー割り当て",
                @"subtitle": @"アクションをタップし、コントローラーのボタンを押してください。",
                @"listening": @"ボタンを押してください...",
                @"reset": @"リセット (Xbox)",
                @"done": @"完了",
                @"no_ctrl": @"ボタンを割り当てるにはコントローラーを接続してください。",
                @"default_tag": @"Xbox"
            },
            @"de": @{
                @"title": @"Generische Tastenbelegung",
                @"subtitle": @"Tippe auf eine Aktion und drücke eine Taste am Controller.",
                @"listening": @"Taste drücken...",
                @"reset": @"Zurücksetzen (Xbox)",
                @"done": @"Fertig",
                @"no_ctrl": @"Verbinde einen Controller, um Tasten zuzuweisen.",
                @"default_tag": @"Xbox"
            },
            @"fr": @{
                @"title": @"Configuration Manette Générique",
                @"subtitle": @"Touchez une action, puis appuyez sur un bouton de la manette.",
                @"listening": @"Appuyez sur un bouton...",
                @"reset": @"Réinitialiser (Xbox)",
                @"done": @"Terminer",
                @"no_ctrl": @"Connectez une manette pour configurer les boutons.",
                @"default_tag": @"Xbox"
            },
            @"es": @{
                @"title": @"Mapeo de Mando Genérico",
                @"subtitle": @"Toca una acción y pulsa un botón en tu mando.",
                @"listening": @"Pulsa un botón...",
                @"reset": @"Restablecer (Xbox)",
                @"done": @"Listo",
                @"no_ctrl": @"Conecta un mando físico para reasignar botones.",
                @"default_tag": @"Xbox"
            },
            @"pt": @{
                @"title": @"Mapeamento de Controle Genérico",
                @"subtitle": @"Toque em uma ação e pressione um botão no controle.",
                @"listening": @"Pressione um botão...",
                @"reset": @"Redefinir (Xbox)",
                @"done": @"Concluir",
                @"no_ctrl": @"Conecte um controle físico para remapear botões.",
                @"default_tag": @"Xbox"
            },
            @"zh-Hans": @{
                @"title": @"通用手柄按键映射",
                @"subtitle": @"点击一个动作，然后按下手柄上的任意按键。",
                @"listening": @"请按下按键...",
                @"reset": @"重置 (Xbox)",
                @"done": @"完成",
                @"no_ctrl": @"请连接实体手柄以映射按键。",
                @"default_tag": @"Xbox"
            },
            @"zh-Hant": @{
                @"title": @"通用控制器按鍵對應",
                @"subtitle": @"點一下動作，再按下控制器上的任意按鍵。",
                @"listening": @"請按下按鍵...",
                @"reset": @"重設 (Xbox)",
                @"done": @"完成",
                @"no_ctrl": @"請連接實體控制器以對應按鍵。",
                @"default_tag": @"Xbox"
            },
            @"ko": @{
                @"title": @"일반 컨트롤러 버튼 매핑",
                @"subtitle": @"동작을 탭한 다음 컨트롤러 버튼을 누르세요.",
                @"listening": @"버튼을 누르세요...",
                @"reset": @"초기화 (Xbox)",
                @"done": @"완료",
                @"no_ctrl": @"버튼을 매핑하려면 컨트롤러를 연결하세요.",
                @"default_tag": @"Xbox"
            },
            @"ru": @{
                @"title": @"Настройка обычного геймпада",
                @"subtitle": @"Нажмите на действие, затем нажмите кнопку на геймпаде.",
                @"listening": @"Нажмите кнопку...",
                @"reset": @"Сброс (Xbox)",
                @"done": @"Готово",
                @"no_ctrl": @"Подключите геймпад для настройки кнопок.",
                @"default_tag": @"Xbox"
            },
            @"nl": @{
                @"title": @"Generieke Controller Toewijzing",
                @"subtitle": @"Tik op een actie en druk op een knop op je controller.",
                @"listening": @"Druk op een knop...",
                @"reset": @"Herstellen (Xbox)",
                @"done": @"Gereed",
                @"no_ctrl": @"Sluit een controller aan om knoppen toe te wijzen.",
                @"default_tag": @"Xbox"
            },
            @"pl": @{
                @"title": @"Mapowanie Kontrolera Ogólnego",
                @"subtitle": @"Dotknij akcji, a następnie naciśnij przycisk na kontrolerze.",
                @"listening": @"Naciśnij przycisk...",
                @"reset": @"Resetuj (Xbox)",
                @"done": @"Gotowe",
                @"no_ctrl": @"Podłącz kontroler, aby przypisać przyciski.",
                @"default_tag": @"Xbox"
            },
            @"tr": @{
                @"title": @"Genel Kontrolcü Tuş Eşleme",
                @"subtitle": @"Bir eyleme dokunun, ardından kontrolcüde bir tuşa basın.",
                @"listening": @"Bir tuşa basın...",
                @"reset": @"Sıfırla (Xbox)",
                @"done": @"Bitti",
                @"no_ctrl": @"Tuşları eşlemek için bir kontrolcü bağlayın.",
                @"default_tag": @"Xbox"
            },
            @"ar": @{
                @"title": @"تخصيص أزرار وحدة التحكم العامة",
                @"subtitle": @"انقر على إجراء ثم اضغط على زر في وحدة التحكم.",
                @"listening": @"اضغط على أي زر...",
                @"reset": @"إعادة تعيين (Xbox)",
                @"done": @"تم",
                @"no_ctrl": @"صل وحدة تحكم لتخصيص الأزرار.",
                @"default_tag": @"Xbox"
            }
        };
    });
    NSString *lang = MarathonIOSCurrentLangCode();
    NSDictionary<NSString *, NSString *> *dict = s_table[lang] ?: s_table[@"en"];
    return dict[key] ?: s_table[@"en"][key] ?: key;
}

static NSString *MarathonIOSPhysicalSlotName(int slot) {
    static NSString *const kNames[kGenericMapSlotCount] = {
        @"A", @"B", @"X", @"Y", @"LB", @"RB", @"LT", @"RT", @"START", @"BACK", @"LS", @"RS"
    };
    if (slot < 0 || slot >= kGenericMapSlotCount) return @"?";
    return kNames[slot];
}

static UIColor *MarathonIOSActionBadgeColor(int slot) {
    switch (slot) {
        case 0:  return [UIColor colorWithRed:0.06f green:0.73f blue:0.51f alpha:1.0f]; // A - Green
        case 1:  return [UIColor colorWithRed:0.94f green:0.27f blue:0.27f alpha:1.0f]; // B - Red
        case 2:  return [UIColor colorWithRed:0.23f green:0.51f blue:0.96f alpha:1.0f]; // X - Blue
        case 3:  return [UIColor colorWithRed:0.96f green:0.62f blue:0.04f alpha:1.0f]; // Y - Yellow
        case 4:  return [UIColor colorWithRed:0.39f green:0.45f blue:0.55f alpha:1.0f]; // LB
        case 5:  return [UIColor colorWithRed:0.39f green:0.45f blue:0.55f alpha:1.0f]; // RB
        case 6:  return [UIColor colorWithRed:0.39f green:0.40f blue:0.95f alpha:1.0f]; // LT
        case 7:  return [UIColor colorWithRed:0.39f green:0.40f blue:0.95f alpha:1.0f]; // RT
        case 8:  return [UIColor colorWithRed:0.32f green:0.35f blue:0.42f alpha:1.0f]; // START
        case 9:  return [UIColor colorWithRed:0.32f green:0.35f blue:0.42f alpha:1.0f]; // BACK
        case 10: return [UIColor colorWithRed:0.05f green:0.65f blue:0.91f alpha:1.0f]; // LS
        case 11: return [UIColor colorWithRed:0.05f green:0.65f blue:0.91f alpha:1.0f]; // RS
        default: return [UIColor darkGrayColor];
    }
}

static void MarathonIOS_LoadSavedGenericButtonMap(void) {
    static std::atomic<bool> s_loaded{false};
    if (s_loaded.exchange(true, std::memory_order_acq_rel)) return;
    NSArray *saved = [[NSUserDefaults standardUserDefaults] arrayForKey:kPrefGenericButtonMap];
    bool anyCustom = false;
    if ([saved isKindOfClass:[NSArray class]] && saved.count == kGenericMapSlotCount) {
        for (int i = 0; i < kGenericMapSlotCount; ++i) {
            id obj = saved[i];
            int val = [obj respondsToSelector:@selector(intValue)] ? [obj intValue] : i;
            if (val < 0 || val >= kGenericMapSlotCount) val = i;
            g_genericActionToPhys[i].store(val, std::memory_order_release);
            if (val != i) anyCustom = true;
        }
    } else {
        for (int i = 0; i < kGenericMapSlotCount; ++i) {
            g_genericActionToPhys[i].store(i, std::memory_order_release);
        }
    }
    g_genericCustomMapActive.store(anyCustom, std::memory_order_release);
}

static void MarathonIOS_SaveGenericButtonMap(void) {
    NSMutableArray<NSNumber *> *arr = [NSMutableArray arrayWithCapacity:kGenericMapSlotCount];
    bool anyCustom = false;
    for (int i = 0; i < kGenericMapSlotCount; ++i) {
        int val = g_genericActionToPhys[i].load(std::memory_order_acquire);
        if (val < 0 || val >= kGenericMapSlotCount) val = i;
        if (val != i) anyCustom = true;
        [arr addObject:@(val)];
    }
    g_genericCustomMapActive.store(anyCustom, std::memory_order_release);
    NSArray<NSNumber *> *snapshot = [arr copy];
    dispatch_async(GetIOSPrefsIOQueue(), ^{
        NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
        if (anyCustom) {
            [ud setObject:snapshot forKey:kPrefGenericButtonMap];
        } else {
            [ud removeObjectForKey:kPrefGenericButtonMap];
            [ud removeObjectForKey:kPrefGenericButtonNames];
        }
    });
}

static int DetectGCControllerStyle(GCController *ctrl) {
    if (!ctrl) return MARATHON_CTRL_STYLE_XBOX;
    NSString *vendor = (ctrl.vendorName ?: @"").lowercaseString;
    NSString *category = (ctrl.productCategory ?: @"").lowercaseString;
    NSString *gpClass = ctrl.extendedGamepad ? NSStringFromClass([ctrl.extendedGamepad class]).lowercaseString : @"";
    if ([vendor containsString:@"dualsense"] || [vendor containsString:@"dualshock"] ||
        [category containsString:@"dualsense"] || [category containsString:@"dualshock"] ||
        [gpClass containsString:@"dualsense"] || [gpClass containsString:@"dualshock"]) {
        return MARATHON_CTRL_STYLE_PS;
    }
    if ([vendor containsString:@"xbox"] || [vendor containsString:@"microsoft"] ||
        [category containsString:@"xbox"] || [gpClass containsString:@"xbox"]) {
        return MARATHON_CTRL_STYLE_XBOX;
    }
    return MARATHON_CTRL_STYLE_GENERIC;
}

static NSArray<GCController *> *GetExtendedGamepads(void) {
    NSArray<GCController *> *all = [GCController controllers];
    if (all.count == 0) return @[];
    NSMutableArray<GCController *> *result = [NSMutableArray arrayWithCapacity:all.count];
    for (GCController *c in all) {
        if (c.extendedGamepad != nil) {
            [result addObject:c];
        }
    }
    return result;
}

static GCController *SelectGCControllerForPlayer(uint32_t playerIndex) {
    NSArray<GCController *> *pads = GetExtendedGamepads();
    if (pads.count == 0) return nil;
    const int dev = g_selectedInputDevice.load(std::memory_order_acquire);
    const int tvOverride = g_tvControllerOverride.load(std::memory_order_acquire);
    const bool p1IsTouchOrKbm = (tvOverride == 1) ||
                                (tvOverride == 0 && (dev == MARATHON_INPUT_TOUCH || dev == MARATHON_INPUT_KEYBOARD_MOUSE));
    if (playerIndex == 0) {
        if (p1IsTouchOrKbm) {
            return nil; // Touch or KB+M is P1; physical controllers belong to P2+
        }
        int wantedStyle = MARATHON_CTRL_STYLE_XBOX;
        if (dev == MARATHON_INPUT_PS) wantedStyle = MARATHON_CTRL_STYLE_PS;
        else if (dev == MARATHON_INPUT_GENERIC) wantedStyle = MARATHON_CTRL_STYLE_GENERIC;
        if (tvOverride == 0 || dev == MARATHON_INPUT_PS || dev == MARATHON_INPUT_XBOX) {
            for (GCController *c in pads) {
                if (DetectGCControllerStyle(c) == wantedStyle) return c;
            }
        }
        return pads[0];
    }
    if (playerIndex == 1) {
        if (p1IsTouchOrKbm) {
            // When P1 is Touch (or TV Virtual mode) or KB+M, first connected physical controller automatically becomes Player 2!
            return pads[0];
        }
        GCController *p1 = SelectGCControllerForPlayer(0);
        for (GCController *c in pads) {
            if (c != p1) return c;
        }
        return nil;
    }
    return nil;
}

static void AttachMouseHandlersIfNeeded(void) {
    for (GCMouse *mouse in [GCMouse mice]) {
        if (!mouse.mouseInput) continue;
        if (mouse.mouseInput.mouseMovedHandler == nil) {
            mouse.mouseInput.mouseMovedHandler = ^(__unused GCMouseInput *m, float deltaX, float deltaY) {
                AtomicAddFloat(g_mouseAccumX, deltaX);
                AtomicAddFloat(g_mouseAccumY, deltaY);
            };
        }
    }
}

// ============================================================================
// Universal HD Stereo CoreHaptics + Xbox Impulse Triggers + DualSense Adaptive
// Triggers & Dynamic Lightbar + 5.1 Audio-to-Haptics + Character Action Sim
// ============================================================================
static const void *kDualSenseHapticsCtxAssocKey = &kDualSenseHapticsCtxAssocKey;

static std::atomic<int> g_activeHUDChar{MARATHON_HUD_CHAR_NONE};
static std::atomic<int> g_p2ControllerTheme{MARATHON_THEME_SONIC};
static std::atomic<int> g_p2HUDChar{MARATHON_HUD_CHAR_NONE};
static std::atomic<bool> g_controllerVibrationEnabled{true};
static std::atomic<bool> g_hapticsInCutscene{false};
static std::atomic<bool> g_hapticsPausedOrMenu{true};
static std::atomic<uint64_t> g_lastAudioHapticDispatchMs{0};
static std::atomic<uint64_t> g_lastNativeRumbleActiveMs{0};
static std::atomic<uint64_t> g_lastActionHapticMs[2] = {0, 0};

static void ResolveControllerLEDColor(int hudChar, int fallbackTheme, float *outR, float *outG, float *outB) {
    // Hardware-calibrated vivid RGB values for DualSense / DualShock 4 lightbars:
    // - Sonic: deep rich cobalt/royal blue (low green so it NEVER washes into light sky-blue)
    // - Shadow: pure vivid crimson red (zero green/blue so it NEVER washes into pink/magenta)
    // - Silver: crisp luminous cyan (approved exact color)
    // - Buddies (when actively shown on the Life-Counter HUD): distinct vivid character colors
    int effectiveChar = hudChar;
    if (effectiveChar < MARATHON_HUD_CHAR_SONIC || effectiveChar > MARATHON_HUD_CHAR_BLAZE) {
        if (fallbackTheme == MARATHON_THEME_SHADOW) effectiveChar = MARATHON_HUD_CHAR_SHADOW;
        else if (fallbackTheme == MARATHON_THEME_SILVER) effectiveChar = MARATHON_HUD_CHAR_SILVER;
        else effectiveChar = MARATHON_HUD_CHAR_SONIC;
    }
    switch (effectiveChar) {
        case MARATHON_HUD_CHAR_SHADOW:   *outR = 1.00f; *outG = 0.00f; *outB = 0.00f; break; // Pure Vivid Red
        case MARATHON_HUD_CHAR_SILVER:   *outR = 0.15f; *outG = 0.92f; *outB = 0.98f; break; // Silver Cyan
        case MARATHON_HUD_CHAR_TAILS:    *outR = 1.00f; *outG = 0.65f; *outB = 0.00f; break; // Tails Golden Yellow
        case MARATHON_HUD_CHAR_AMY:      *outR = 1.00f; *outG = 0.04f; *outB = 0.42f; break; // Amy Rose Pink
        case MARATHON_HUD_CHAR_KNUCKLES: *outR = 1.00f; *outG = 0.14f; *outB = 0.00f; break; // Knuckles Scarlet
        case MARATHON_HUD_CHAR_OMEGA:    *outR = 1.00f; *outG = 0.30f; *outB = 0.00f; break; // Omega Fiery Amber
        case MARATHON_HUD_CHAR_ROUGE:    *outR = 0.72f; *outG = 0.00f; *outB = 0.95f; break; // Rouge Violet-Magenta
        case MARATHON_HUD_CHAR_BLAZE:    *outR = 0.50f; *outG = 0.00f; *outB = 1.00f; break; // Blaze Royal Purple
        case MARATHON_HUD_CHAR_SONIC:
        default:                         *outR = 0.00f; *outG = 0.05f; *outB = 1.00f; break; // Deep Royal Blue
    }
}

static BOOL IsDualSenseGamepadObject(GCExtendedGamepad *gp) {
    if (!gp) return NO;
    Class dsClass = NSClassFromString(@"GCDualSenseGamepad");
    if (dsClass != Nil && [gp isKindOfClass:dsClass]) {
        return YES;
    }
    return [gp isKindOfClass:[GCDualSenseGamepad class]];
}

static void SafeSetDualSenseTriggerOff(GCDualSenseAdaptiveTrigger *trigger) {
    if (!trigger) return;
    @try {
        if ([trigger respondsToSelector:@selector(setModeOff)]) {
            [trigger setModeOff];
        }
    } @catch (NSException * __unused ex) {
    }
}

static const char *SafeApplySilverTelekinesisRightTrigger(GCDualSenseAdaptiveTrigger *trigger, float strength) {
    if (!trigger) return "off";
    const float clamped = fminf(1.0f, fmaxf(0.22f, strength));
    @try {
        SEL slopeSel = @selector(setModeSlopeFeedbackWithStartPosition:endPosition:startStrength:endStrength:);
        if ([trigger respondsToSelector:slopeSel]) {
            const float startStrength = fminf(0.85f, fmaxf(0.15f, clamped * 0.55f));
            const float endStrength = fminf(1.00f, fmaxf(0.25f, clamped));
            [trigger setModeSlopeFeedbackWithStartPosition:0.10f
                                               endPosition:0.92f
                                             startStrength:startStrength
                                               endStrength:endStrength];
            return "slope";
        }
        SEL fbSel = @selector(setModeFeedbackWithStartPosition:resistiveStrength:);
        if ([trigger respondsToSelector:fbSel]) {
            [trigger setModeFeedbackWithStartPosition:0.12f resistiveStrength:clamped];
            return "feedback";
        }
    } @catch (NSException * __unused ex) {
    }
    return "off";
}

@interface MarathonDualSenseHapticsContext : NSObject {
    CHHapticEngine *_leftEngine;
    CHHapticEngine *_rightEngine;
    CHHapticEngine *_leftTriggerEngine;
    CHHapticEngine *_rightTriggerEngine;
    CHHapticEngine *_defaultEngine;
    BOOL _isDualSense;
    BOOL _enginesStopped;
    BOOL _inMenuSoftTriggers;
    BOOL _dynamicTriggerActive;
    BOOL _leftTriggerForcedOff;
    float _lastDynStrength;
    uint64_t _lastTriggerDispatchMs;
    int _activeTheme;
    float _prevLow;
    float _prevHigh;
}
- (instancetype)initWithController:(GCController *)ctrl;
- (void)applyThemeLightAndBaselineTriggers:(int)theme hudChar:(int)hudChar controller:(GCController *)ctrl;
- (void)setMenuSoftTriggers:(BOOL)soft controller:(GCController *)ctrl;
- (void)applySilverTelekinesisStrength:(float)strength
                              objCount:(int)objCount
                                  mass:(float)mass
                            controller:(GCController *)ctrl;
- (void)playHDTactileLeftLow:(float)leftLow
                    rightLow:(float)rightLow
                    leftHigh:(float)leftHigh
                   rightHigh:(float)rightHigh
               transientLeft:(float)transL
              transientRight:(float)transR
                   sharpness:(float)sharpness
                    duration:(NSTimeInterval)duration
                 triggerKick:(float)triggerKick
                  controller:(GCController *)ctrl;
- (void)playRumbleLow:(float)low high:(float)high controller:(GCController *)ctrl;
- (void)releaseAdaptiveTriggers:(GCController *)ctrl;
- (void)stopAllHapticsAndTriggers:(GCController *)ctrl;
@end

@implementation MarathonDualSenseHapticsContext

- (CHHapticEngine *)createEngineForController:(GCController *)ctrl locality:(GCHapticsLocality)locality {
    if (!ctrl || !ctrl.haptics) return nil;
    CHHapticEngine *eng = [ctrl.haptics createEngineWithLocality:locality];
    if (!eng) return nil;
    // CRITICAL: playsHapticsOnly = YES prevents AVAudioSession / CoreAudio contention
    // with SDL3 game audio, which otherwise silently mutes controller motors!
    eng.playsHapticsOnly = YES;
    eng.autoShutdownEnabled = NO;
    __weak typeof(self) weakSelf = self;
    eng.stoppedHandler = ^(__unused CHHapticEngineStoppedReason reason) {
        __strong typeof(self) strongSelf = weakSelf;
        if (strongSelf) strongSelf->_enginesStopped = YES;
    };
    eng.resetHandler = ^{
        __strong typeof(self) strongSelf = weakSelf;
        if (strongSelf) strongSelf->_enginesStopped = YES;
    };
    [eng startWithCompletionHandler:^(NSError *startErr) {
        if (startErr) {
            __strong typeof(self) strongSelf = weakSelf;
            if (strongSelf) strongSelf->_enginesStopped = YES;
        }
    }];
    return eng;
}

- (instancetype)initWithController:(GCController *)ctrl {
    self = [super init];
    if (!self) return nil;
    _isDualSense = IsDualSenseGamepadObject(ctrl.extendedGamepad);
    _enginesStopped = NO;
    _inMenuSoftTriggers = g_hapticsPausedOrMenu.load(std::memory_order_acquire) ? YES : NO;
    _dynamicTriggerActive = NO;
    _leftTriggerForcedOff = NO;
    _lastDynStrength = 0.0f;
    _lastTriggerDispatchMs = 0;
    _activeTheme = g_currentTheme.load(std::memory_order_acquire);
    _prevLow = 0.0f;
    _prevHigh = 0.0f;

    if (ctrl.haptics) {
        // Universal probing across ALL connected controllers (DualSense, DualShock 4,
        // Xbox Wireless/Series/Elite, Switch Pro, Backbone, Razer Kishi, Generic MFi)
        NSSet<GCHapticsLocality> *locs = ctrl.haptics.supportedLocalities;
        if (!locs || locs.count == 0 || [locs containsObject:GCHapticsLocalityLeftHandle]) {
            _leftEngine = [self createEngineForController:ctrl locality:GCHapticsLocalityLeftHandle];
        }
        if (!locs || locs.count == 0 || [locs containsObject:GCHapticsLocalityRightHandle]) {
            _rightEngine = [self createEngineForController:ctrl locality:GCHapticsLocalityRightHandle];
        }
        if (locs && [locs containsObject:GCHapticsLocalityLeftTrigger]) {
            _leftTriggerEngine = [self createEngineForController:ctrl locality:GCHapticsLocalityLeftTrigger];
        }
        if (locs && [locs containsObject:GCHapticsLocalityRightTrigger]) {
            _rightTriggerEngine = [self createEngineForController:ctrl locality:GCHapticsLocalityRightTrigger];
        }
        if (!_leftEngine && !_rightEngine) {
            _defaultEngine = [self createEngineForController:ctrl locality:GCHapticsLocalityDefault];
            if (!_defaultEngine && locs && [locs containsObject:GCHapticsLocalityHandles]) {
                _defaultEngine = [self createEngineForController:ctrl locality:GCHapticsLocalityHandles];
            }
        }
    }
    return self;
}

- (void)ensureEnginesStarted {
    if (!_enginesStopped) return;
    _enginesStopped = NO;
    CHHapticEngine *lEng = _leftEngine;
    CHHapticEngine *rEng = _rightEngine;
    CHHapticEngine *ltEng = _leftTriggerEngine;
    CHHapticEngine *rtEng = _rightTriggerEngine;
    CHHapticEngine *defEng = _defaultEngine;
    dispatch_async(GetIOSHapticsEngineQueue(), ^{
        if (lEng) [lEng startAndReturnError:nil];
        if (rEng) [rEng startAndReturnError:nil];
        if (ltEng) [ltEng startAndReturnError:nil];
        if (rtEng) [rtEng startAndReturnError:nil];
        if (defEng) [defEng startAndReturnError:nil];
    });
}

- (void)applyBaselineTriggersOnDualSense:(GCDualSenseGamepad *)ds {
    if (!ds) return;
    // Left trigger is strictly off at all times.
    SafeSetDualSenseTriggerOff(ds.leftTrigger);
    _leftTriggerForcedOff = YES;
    // Right trigger activates EXCLUSIVELY for Silver's telekinesis carrying weight.
    if (_dynamicTriggerActive && !_inMenuSoftTriggers && _lastDynStrength > 0.02f) {
        SafeApplySilverTelekinesisRightTrigger(ds.rightTrigger, _lastDynStrength);
        return;
    }
    SafeSetDualSenseTriggerOff(ds.rightTrigger);
}

- (void)applySilverTelekinesisStrength:(float)strength
                              objCount:(int)objCount
                                  mass:(float)mass
                            controller:(GCController *)ctrl {
    if (!ctrl || !IsDualSenseGamepadObject(ctrl.extendedGamepad)) return;
    GCDualSenseGamepad *ds = (GCDualSenseGamepad *)ctrl.extendedGamepad;
    const uint64_t nowMs = TouchMonotonicNowMs();

    // Ensure leftTrigger stays cleanly off (sent once per session/reset, never spammed)
    if (!_leftTriggerForcedOff) {
        SafeSetDualSenseTriggerOff(ds.leftTrigger);
        _leftTriggerForcedOff = YES;
    }

    const BOOL active = (strength > 0.02f) && !_inMenuSoftTriggers;
    if (!active) {
        if (_dynamicTriggerActive) {
            _dynamicTriggerActive = NO;
            _lastDynStrength = 0.0f;
            _lastTriggerDispatchMs = nowMs;
            SafeSetDualSenseTriggerOff(ds.leftTrigger);
            SafeSetDualSenseTriggerOff(ds.rightTrigger);
            char logBuf[160];
            std::snprintf(logBuf, sizeof(logBuf),
                          "[DualSense] R2 SilverTK active=0 objs=0 mass=0.00 strength=0.00 mode=off");
            MarathonIOS_LogLine("HAPTICS", logBuf);
        }
        return;
    }

    const float clampedStrength = fminf(1.0f, fmaxf(0.22f, strength));
    const BOOL firstEngage = !_dynamicTriggerActive;
    const BOOL deltaEnough = fabsf(clampedStrength - _lastDynStrength) >= 0.05f;
    const BOOL intervalOk = (nowMs >= _lastTriggerDispatchMs) && ((nowMs - _lastTriggerDispatchMs) >= 50ULL);
    if (!firstEngage && (!deltaEnough || !intervalOk)) {
        return;
    }

    _dynamicTriggerActive = YES;
    _lastDynStrength = clampedStrength;
    _lastTriggerDispatchMs = nowMs;
    const char *modeStr = SafeApplySilverTelekinesisRightTrigger(ds.rightTrigger, clampedStrength);
    char logBuf[160];
    std::snprintf(logBuf, sizeof(logBuf),
                  "[DualSense] R2 SilverTK active=1 objs=%d mass=%.2f strength=%.2f mode=%s",
                  objCount, mass, clampedStrength, modeStr);
    MarathonIOS_LogLine("HAPTICS", logBuf);
}

- (void)setMenuSoftTriggers:(BOOL)soft controller:(GCController *)ctrl {
    const BOOL wasActive = _dynamicTriggerActive;
    _inMenuSoftTriggers = soft;
    if (soft) {
        _dynamicTriggerActive = NO;
        _lastDynStrength = 0.0f;
    }
    if (ctrl && IsDualSenseGamepadObject(ctrl.extendedGamepad)) {
        [self applyBaselineTriggersOnDualSense:(GCDualSenseGamepad *)ctrl.extendedGamepad];
        if (soft && wasActive) {
            MarathonIOS_LogLine("HAPTICS", "[DualSense] R2 SilverTK active=0 objs=0 mass=0.00 strength=0.00 mode=off");
        }
    }
}

- (void)applyThemeLightAndBaselineTriggers:(int)theme hudChar:(int)hudChar controller:(GCController *)ctrl {
    _activeTheme = theme;
    if (!ctrl) return;
    if (ctrl.light) {
        float r = 0.00f, g = 0.05f, b = 1.00f;
        ResolveControllerLEDColor(hudChar, theme, &r, &g, &b);
        ctrl.light.color = [[GCColor alloc] initWithRed:r green:g blue:b];
    }
    if (IsDualSenseGamepadObject(ctrl.extendedGamepad)) {
        [self applyBaselineTriggersOnDualSense:(GCDualSenseGamepad *)ctrl.extendedGamepad];
    }
}

- (void)releaseAdaptiveTriggers:(GCController *)ctrl {
    const BOOL wasActive = _dynamicTriggerActive;
    _dynamicTriggerActive = NO;
    _lastDynStrength = 0.0f;
    if (ctrl && IsDualSenseGamepadObject(ctrl.extendedGamepad)) {
        GCDualSenseGamepad *ds = (GCDualSenseGamepad *)ctrl.extendedGamepad;
        SafeSetDualSenseTriggerOff(ds.leftTrigger);
        SafeSetDualSenseTriggerOff(ds.rightTrigger);
        _leftTriggerForcedOff = YES;
        if (wasActive) {
            MarathonIOS_LogLine("HAPTICS", "[DualSense] R2 SilverTK active=0 objs=0 mass=0.00 strength=0.00 mode=off");
        }
    }
}

- (void)stopAllHapticsAndTriggers:(GCController *)ctrl {
    [self releaseAdaptiveTriggers:ctrl];
    _prevLow = 0.0f;
    _prevHigh = 0.0f;
    if (_leftEngine) { [_leftEngine stopWithCompletionHandler:nil]; _enginesStopped = YES; }
    if (_rightEngine) { [_rightEngine stopWithCompletionHandler:nil]; _enginesStopped = YES; }
    if (_leftTriggerEngine) { [_leftTriggerEngine stopWithCompletionHandler:nil]; _enginesStopped = YES; }
    if (_rightTriggerEngine) { [_rightTriggerEngine stopWithCompletionHandler:nil]; _enginesStopped = YES; }
    if (_defaultEngine) { [_defaultEngine stopWithCompletionHandler:nil]; _enginesStopped = YES; }
}

- (void)playPatternOnEngine:(CHHapticEngine *)engine
                  intensity:(float)intensity
                  sharpness:(float)sharpness
                   duration:(NSTimeInterval)duration
         transientIntensity:(float)transIntensity
         transientSharpness:(float)transSharpness {
    if (!engine) return;
    const BOOL hasCont = (intensity >= 0.03f && duration >= 0.015);
    const BOOL hasTrans = (transIntensity >= 0.04f);
    if (!hasCont && !hasTrans) return;

    __weak typeof(self) weakSelf = self;
    dispatch_async(GetIOSHapticsEngineQueue(), ^{
        NSMutableArray<CHHapticEvent *> *events = [NSMutableArray arrayWithCapacity:(hasCont && hasTrans) ? 2 : 1];
        if (hasCont) {
            CHHapticEventParameter *cInt = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:fminf(1.0f, fmaxf(0.0f, intensity))];
            CHHapticEventParameter *cShp = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:fminf(1.0f, fmaxf(0.0f, sharpness))];
            [events addObject:[[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticContinuous
                                                            parameters:@[cInt, cShp]
                                                          relativeTime:0.0
                                                              duration:duration]];
        }
        if (hasTrans) {
            CHHapticEventParameter *tInt = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:fminf(1.0f, fmaxf(0.0f, transIntensity))];
            CHHapticEventParameter *tShp = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:fminf(1.0f, fmaxf(0.0f, transSharpness))];
            [events addObject:[[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticTransient
                                                            parameters:@[tInt, tShp]
                                                          relativeTime:0.0]];
        }
        NSError *err = nil;
        CHHapticPattern *pat = [[CHHapticPattern alloc] initWithEvents:events parameters:@[] error:&err];
        if (!pat || err) return;
        id<CHHapticPatternPlayer> player = [engine createPlayerWithPattern:pat error:&err];
        if (!player || err) return;

        NSError *playErr = nil;
        if (![player startAtTime:CHHapticTimeImmediate error:&playErr] && playErr) {
            // Recover automatically off the Main Thread if engine went idle or audio session cycled
            NSError *restartErr = nil;
            [engine startAndReturnError:&restartErr];
            if (!restartErr) {
                [player startAtTime:CHHapticTimeImmediate error:nil];
            } else {
                __strong typeof(self) strongSelf = weakSelf;
                if (strongSelf) strongSelf->_enginesStopped = YES;
            }
        }
    });
}

- (void)playHDTactileLeftLow:(float)leftLow
                    rightLow:(float)rightLow
                    leftHigh:(float)leftHigh
                   rightHigh:(float)rightHigh
               transientLeft:(float)transL
              transientRight:(float)transR
                   sharpness:(float)sharpness
                    duration:(NSTimeInterval)duration
                 triggerKick:(float)triggerKick
                  controller:(GCController *)ctrl {
    if (!ctrl) return;
    [self ensureEnginesStarted];

    leftLow   = fminf(1.0f, fmaxf(0.0f, leftLow));
    rightLow  = fminf(1.0f, fmaxf(0.0f, rightLow));
    leftHigh  = fminf(1.0f, fmaxf(0.0f, leftHigh));
    rightHigh = fminf(1.0f, fmaxf(0.0f, rightHigh));
    transL    = fminf(1.0f, fmaxf(0.0f, transL));
    transR    = fminf(1.0f, fmaxf(0.0f, transR));
    sharpness = fminf(1.0f, fmaxf(0.0f, sharpness));
    triggerKick = fminf(1.0f, fmaxf(0.0f, triggerKick));
    if (duration < 0.025) duration = 0.025;
    if (duration > 0.250) duration = 0.250;

    // Combine low + high bands per palm with gentle cross-bleed so stereo hits stay directional yet full
    float leftAmp = fminf(1.0f, leftLow + leftHigh * 0.68f);
    float rightAmp = fminf(1.0f, rightLow * 0.80f + rightHigh);
    if (leftAmp < 0.05f && rightAmp >= 0.30f) leftAmp = rightAmp * 0.24f;
    if (rightAmp < 0.05f && leftAmp >= 0.30f) rightAmp = leftAmp * 0.26f;

    const float leftSharp = fminf(1.0f, fmaxf(0.12f,
        (leftLow + leftHigh > 0.01f)
            ? ((leftLow * 0.24f + leftHigh * (0.68f + 0.28f * sharpness)) / (leftLow + leftHigh))
            : sharpness));
    const float rightSharp = fminf(1.0f, fmaxf(0.18f,
        (rightLow + rightHigh > 0.01f)
            ? ((rightLow * 0.30f + rightHigh * (0.72f + 0.26f * sharpness)) / (rightLow + rightHigh))
            : sharpness));

    if (_leftEngine || _rightEngine) {
        if (_leftEngine) {
            [self playPatternOnEngine:_leftEngine
                            intensity:leftAmp
                            sharpness:leftSharp
                             duration:duration
                   transientIntensity:transL
                   transientSharpness:fmaxf(0.26f, sharpness * 0.85f)];
        }
        if (_rightEngine) {
            [self playPatternOnEngine:_rightEngine
                            intensity:rightAmp
                            sharpness:rightSharp
                             duration:duration
                   transientIntensity:transR
                   transientSharpness:fmaxf(0.45f, sharpness)];
        }
    } else if (_defaultEngine) {
        const float monoAmp = fminf(1.0f, fmaxf(leftAmp, rightAmp) + 0.22f * fminf(leftAmp, rightAmp));
        const float monoTrans = fmaxf(transL, transR);
        const float monoSharp = (rightAmp > leftAmp) ? rightSharp : leftSharp;
        [self playPatternOnEngine:_defaultEngine
                        intensity:monoAmp
                        sharpness:monoSharp
                         duration:duration
               transientIntensity:monoTrans
               transientSharpness:sharpness];
    }

    // Xbox Wireless / Series / Elite Impulse Triggers (independent left & right trigger motors!)
    if (_leftTriggerEngine || _rightTriggerEngine) {
        const float ltAmp = fminf(1.0f, fmaxf(triggerKick * 0.70f, leftHigh * 0.58f + transL * 0.45f));
        const float rtAmp = fminf(1.0f, fmaxf(triggerKick * 0.85f, rightHigh * 0.65f + transR * 0.52f));
        if (_leftTriggerEngine && ltAmp >= 0.14f) {
            [self playPatternOnEngine:_leftTriggerEngine
                            intensity:ltAmp
                            sharpness:fmaxf(0.45f, leftSharp)
                             duration:fmin(duration, 0.095)
                   transientIntensity:transL * 0.72f
                   transientSharpness:0.82f];
        }
        if (_rightTriggerEngine && rtAmp >= 0.14f) {
            [self playPatternOnEngine:_rightTriggerEngine
                            intensity:rtAmp
                            sharpness:fmaxf(0.55f, rightSharp)
                             duration:fmin(duration, 0.095)
                   transientIntensity:transR * 0.80f
                   transientSharpness:0.90f];
        }
    }

    // DualSense adaptive triggers are strictly reserved for Silver's telekinesis carrying weight
    // (never overwritten here by rumble/explosion pulses or other characters).
}

- (void)playRumbleLow:(float)low high:(float)high controller:(GCController *)ctrl {
    if (!ctrl || !g_controllerVibrationEnabled.load(std::memory_order_acquire)) return;
    [self ensureEnginesStarted];

    if (low < 0.04f && high < 0.04f) {
        _prevLow = 0.0f;
        _prevHigh = 0.0f;
        return;
    }

    const BOOL lowSpike = (low - _prevLow) > 0.24f;
    const BOOL highSpike = (high - _prevHigh) > 0.18f;
    _prevLow = low;
    _prevHigh = high;

    const float transL = lowSpike ? fminf(1.0f, low * 1.15f) : 0.0f;
    const float transR = highSpike ? fminf(1.0f, high * 1.15f) : (lowSpike ? low * 0.45f : 0.0f);
    const float sharp = (high > low) ? (0.64f + 0.34f * high) : (0.22f + 0.26f * low);
    const float trigKick = fmaxf(low * 0.80f, high * 0.90f);

    [self playHDTactileLeftLow:low
                      rightLow:low * 0.45f
                      leftHigh:high * 0.35f
                     rightHigh:high
                 transientLeft:transL
                transientRight:transR
                     sharpness:sharp
                      duration:0.095
                   triggerKick:trigKick
                    controller:ctrl];
}

@end

static MarathonDualSenseHapticsContext *GetOrCreateHapticsContext(GCController *ctrl) {
    if (!ctrl) return nil;
    MarathonDualSenseHapticsContext *ctx = objc_getAssociatedObject(ctrl, kDualSenseHapticsCtxAssocKey);
    if (!ctx) {
        ctx = [[MarathonDualSenseHapticsContext alloc] initWithController:ctrl];
        objc_setAssociatedObject(ctrl, kDualSenseHapticsCtxAssocKey, ctx, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    }
    return ctx;
}

static void SyncDualSenseThemeOnAllControllers(int p1Theme) {
    GCController *p2Ctrl = SelectGCControllerForPlayer(1);
    const int p1HudChar = g_activeHUDChar.load(std::memory_order_acquire);
    const int p2ThemeRaw = g_p2ControllerTheme.load(std::memory_order_acquire);
    const int p2HudCharRaw = g_p2HUDChar.load(std::memory_order_acquire);
    const BOOL hasIndependentP2 = (p2HudCharRaw >= MARATHON_HUD_CHAR_SONIC && p2HudCharRaw <= MARATHON_HUD_CHAR_BLAZE);

    for (GCController *c in GetExtendedGamepads()) {
        if ([c.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]] || c.light != nil || c.haptics != nil) {
            const BOOL isP2 = (p2Ctrl != nil && c == p2Ctrl && hasIndependentP2);
            const int ctrlTheme = isP2 ? p2ThemeRaw : p1Theme;
            const int ctrlHudChar = isP2 ? p2HudCharRaw : p1HudChar;
            MarathonDualSenseHapticsContext *ctx = GetOrCreateHapticsContext(c);
            [ctx applyThemeLightAndBaselineTriggers:ctrlTheme hudChar:ctrlHudChar controller:c];
        }
    }
}

static void DispatchHDTactile(uint32_t playerIndex,
                              bool broadcastAllIn1P,
                              float leftLow,
                              float rightLow,
                              float leftHigh,
                              float rightHigh,
                              float transL,
                              float transR,
                              float sharpness,
                              double durationSec,
                              float triggerKick) {
    if (!g_controllerVibrationEnabled.load(std::memory_order_acquire) ||
        MarathonIOS_IsAppSuspended() ||
        g_genericMapperOpen.load(std::memory_order_acquire)) {
        return;
    }

    const float peak = std::fmax(std::fmax(leftLow, rightLow),
                       std::fmax(std::fmax(leftHigh, rightHigh), std::fmax(transL, transR)));
    if (peak < 0.04f) return;

    dispatch_async(dispatch_get_main_queue(), ^{
        if (!g_controllerVibrationEnabled.load(std::memory_order_acquire) ||
            MarathonIOS_IsAppSuspended() ||
            g_genericMapperOpen.load(std::memory_order_acquire)) {
            return;
        }

        NSArray<GCController *> *pads = GetExtendedGamepads();
        const bool hasP2Phys = (SelectGCControllerForPlayer(1) != nil);

        if (broadcastAllIn1P && !hasP2Phys) {
            // 1P mode: deliver tactile simulation to EVERY connected physical controller
            for (GCController *c in pads) {
                MarathonDualSenseHapticsContext *ctx = GetOrCreateHapticsContext(c);
                [ctx playHDTactileLeftLow:leftLow
                                 rightLow:rightLow
                                 leftHigh:leftHigh
                                rightHigh:rightHigh
                            transientLeft:transL
                           transientRight:transR
                                sharpness:sharpness
                                 duration:durationSec
                              triggerKick:triggerKick
                               controller:c];
            }
        } else {
            GCController *target = SelectGCControllerForPlayer(playerIndex);
            if (!target && playerIndex == 0) target = pads.firstObject;
            if (target) {
                MarathonDualSenseHapticsContext *ctx = GetOrCreateHapticsContext(target);
                [ctx playHDTactileLeftLow:leftLow
                                 rightLow:rightLow
                                 leftHigh:leftHigh
                                rightHigh:rightHigh
                            transientLeft:transL
                           transientRight:transR
                                sharpness:sharpness
                                 duration:durationSec
                              triggerKick:triggerKick
                               controller:target];
            }
        }

        // Also enrich iPhone Taptic Engine when playing with Touch controls (skip when virtual pad is hidden for physical controller)
        if (playerIndex == 0 && g_overlayView && !g_overlayView.hidden &&
            !g_overlayView.gearOnlyControllerMode &&
            !(g_overlayView.tvGamepadMode && g_overlayView.tvPhysicalControllerMode) &&
            g_overlayView.hapticsEnabled && peak >= 0.24f) {
            uint64_t nowMs = TouchMonotonicNowMs();
            uint64_t last = g_lastRumbleMs.load(std::memory_order_relaxed);
            if (nowMs - last >= 55 && g_lastRumbleMs.compare_exchange_strong(last, nowMs, std::memory_order_relaxed)) {
                [g_overlayView playRumbleHaptic:std::fmin(1.0f, peak * 0.92f) sharpness:sharpness];
            }
        }
    });
}

static void DispatchSilverTelekinesisTrigger(uint32_t playerIndex,
                                             bool broadcastAllIn1P,
                                             float strength,
                                             int objCount,
                                             float mass) {
    dispatch_async(dispatch_get_main_queue(), ^{
        NSArray<GCController *> *pads = GetExtendedGamepads();
        const bool hasP2Phys = (SelectGCControllerForPlayer(1) != nil);
        if (broadcastAllIn1P && !hasP2Phys) {
            for (GCController *c in pads) {
                if (IsDualSenseGamepadObject(c.extendedGamepad)) {
                    MarathonDualSenseHapticsContext *ctx = GetOrCreateHapticsContext(c);
                    [ctx applySilverTelekinesisStrength:strength objCount:objCount mass:mass controller:c];
                }
            }
        } else {
            GCController *target = SelectGCControllerForPlayer(playerIndex);
            if (!target && playerIndex == 0) target = pads.firstObject;
            if (target && IsDualSenseGamepadObject(target.extendedGamepad)) {
                MarathonDualSenseHapticsContext *ctx = GetOrCreateHapticsContext(target);
                [ctx applySilverTelekinesisStrength:strength objCount:objCount mass:mass controller:target];
            }
        }
    });
}

// ============================================================================
// Layer 3: True Animation- & Engine-State-Driven Tactile + Adaptive Trigger Engine
// Driven strictly by Sonic '06 live Player::State::Machine2::m_StateID,
// ICommonContext velocity/animation, and Action Gauge telemetry (never blind button presses!).
// - Zero rumble on unused buttons (B/Circle, Y/Triangle), normal jumps, or NPC town dialogue
// - Gradual Sonic Spin Dash rev strictly synced to State_SonicSpinDash animation
// - Progressive Silver Psychokinesis kinetic weight on R2 (heavier per grabbed object + gauge drain)
// - Authentic Sonic X Shadow Generations style rail grind, speed rush, Chaos Spear & combo impacts
// ============================================================================
namespace MarathonStateID {
    static constexpr int32_t CommonWait           = 0;
    static constexpr int32_t CommonWalk           = 1;
    static constexpr int32_t CommonRun            = 2;
    static constexpr int32_t CommonFall           = 3;
    static constexpr int32_t CommonJump           = 4;
    static constexpr int32_t CommonDamageLight    = 9;
    static constexpr int32_t CommonDamage         = 11;
    static constexpr int32_t CommonGrind          = 12;
    static constexpr int32_t CommonSpring         = 17;
    static constexpr int32_t CommonWideSpring     = 18;
    static constexpr int32_t CommonSpringB        = 19;
    static constexpr int32_t CommonDashPanel      = 20;
    static constexpr int32_t CommonJumpPanel      = 21;
    static constexpr int32_t CommonLanding        = 25;
    static constexpr int32_t CommonChainJump      = 31;
    static constexpr int32_t CommonRainbowRing    = 32;
    static constexpr int32_t CommonWallLanding    = 33;
    static constexpr int32_t CommonBlastJump      = 36;
    static constexpr int32_t CommonTalk           = 37;
    static constexpr int32_t CommonVeniceSpring   = 39;
    static constexpr int32_t CommonStun           = 40;
    static constexpr int32_t CommonFlight         = 44;
    static constexpr int32_t CommonThrow          = 46;
    static constexpr int32_t VeniceTeleportDash   = 51;
    static constexpr int32_t VeniceFloat          = 52;
    static constexpr int32_t VeniceCatchRide      = 56;
    static constexpr int32_t VeniceUseUpheave     = 57;
    static constexpr int32_t VeniceUseCatchOne    = 58;
    static constexpr int32_t VeniceUseCatchOneJmp = 59;
    static constexpr int32_t VeniceUseCatchAll    = 60;
    static constexpr int32_t VenicePsychoShock    = 61;
    static constexpr int32_t VeniceUseSmash2      = 62;
    static constexpr int32_t VeniceUseSmash2Jump  = 63;
    static constexpr int32_t VeniceUseReflect     = 64;
    static constexpr int32_t SonicHomingSmash     = 65;
    static constexpr int32_t SonicHoming          = 66;
    static constexpr int32_t SonicHomingAfter     = 67;
    static constexpr int32_t SonicSliding         = 68;
    static constexpr int32_t SonicAttack          = 69;
    static constexpr int32_t SonicSpinDash        = 70;
    static constexpr int32_t SonicBound           = 71;
    static constexpr int32_t SonicLightDash       = 72;
    static constexpr int32_t SonicMachSpeed       = 73;
    static constexpr int32_t SonicTornadoGround   = 74;
    static constexpr int32_t SonicTornadoAir      = 75;
    static constexpr int32_t OmegaHovering        = 78;
    static constexpr int32_t OmegaShot            = 79;
    static constexpr int32_t OmegaLockOnLaser     = 80;
    static constexpr int32_t ShadowOverDrive      = 81;
    static constexpr int32_t ShadowChaosSpear     = 82;
    static constexpr int32_t ShadowChaosSpearAft  = 83;
    static constexpr int32_t ShadowChaosBlast     = 84;
    static constexpr int32_t ShadowChaosCharge    = 85;
    static constexpr int32_t ShadowHomingSmash    = 86;
    static constexpr int32_t ShadowChaosAttack    = 87;
    static constexpr int32_t ShadowChaosSnap      = 88;
    static constexpr int32_t ShadowSpinKick       = 89;
    static constexpr int32_t ShadowEdgeAttack     = 90;
    static constexpr int32_t AmyAttack            = 96;
    static constexpr int32_t BlazeAccelTornado    = 97;
    static constexpr int32_t BlazeSpinningClaw    = 98;
    static constexpr int32_t BlazeHoming          = 99;
    static constexpr int32_t KnucklesHeatKnuckle  = 100;
    static constexpr int32_t KnucklesScrewDriver  = 101;
    static constexpr int32_t KnucklesGroundShaker = 103;
    static constexpr int32_t RougeJumpCracker     = 104;
    static constexpr int32_t RougeJumpBombSpread  = 105;
    static constexpr int32_t RougeHeartMine       = 106;
    static constexpr int32_t SuperAttack          = 107;
    static constexpr int32_t SuperSilverSmash     = 108;
    static constexpr int32_t VehicleRunningBike   = 111;
    static constexpr int32_t VehicleRunningJeep   = 112;
    static constexpr int32_t VehicleRunningHover  = 113;
    static constexpr int32_t VehicleRunningGlider = 114;
    static constexpr uint32_t PostureRailGrind    = (1u << 6);
    static constexpr uint32_t PostureLightDash    = (1u << 14);
}

struct PlayerActionHapticsState {
    // Live input steering & trigger telemetry (separate physical vs virtual so idle Touch polls NEVER clobber DualSense R2!)
    std::atomic<int16_t> lastThumbLX{0};
    std::atomic<uint8_t> lastLeftTrigger{0};
    std::atomic<uint8_t> lastRightTrigger{0};
    std::atomic<uint8_t> lastPhysRightTrigger{0};
    std::atomic<uint8_t> lastVirtRightTrigger{0};
    std::atomic<uint64_t> lastPhysPollMs{0};

    // Real engine state tracking (updated at 60 Hz on GuestThread via MarathonIOS_UpdatePlayerHapticsSnapshot)
    int32_t prevStateId = -1;
    uint32_t prevAnimId = 0;
    uint32_t prevRingCount = 0;
    bool hasPrevRings = false;
    float prevGauge = 1.0f;
    float prevVerticalSpeed = 0.0f;
    uint64_t stateEnterMs = 0;
    uint64_t lastContinuousMs = 0;
    uint64_t lastRingTickMs = 0;
    uint64_t lastTriggerUpdateMs = 0;
    uint64_t lastSnapshotMs = 0;
    uint32_t cycleParity = 0;

    // Sonic Spin Dash gradual charge tracking
    float spinDashPeakCharge = 0.0f;

    // Silver Psychokinesis kinetic weight & caught-object tracker (EXCLUSIVELY drives DualSense R2)
    bool psiHoldActive = false;
    bool psiConfirmedDrain = false;
    int psiObjCount = 0;          // Estimated held object count (1..5+)
    float psiEstimatedMass = 0.0f;// Estimated carried mass/weight units
    float psiGrabLoad = 0.0f;     // 0.0..1.0 normalized telekinesis carried weight
    float psiPeakTension = 0.0f;  // Peak kinetic tension reached before throw/release
    float psiDrainRateEma = 0.0f; // Smoothed gauge drain/sec while carrying
    uint64_t psiLastCatchTickMs = 0;
    uint64_t psiLastDrainMs = 0;

    // Shadow Chaos Spear / Charge gradual ramp tracking
    float shadowChargePeak = 0.0f;

    // Deduplicated DualSense R2 trigger tracking
    bool triggersEngaged = false;
    float lastSentTriggerStrength = 0.0f;
};

static PlayerActionHapticsState g_playerActionHaptics[2]{};

static void ProcessGameplayActionHapticsFromSource(uint32_t playerIndex,
                                                   const MarathonTouchGamepadState& st,
                                                   bool isPhysical) {
    if (playerIndex > 1) return;
    PlayerActionHapticsState& ps = g_playerActionHaptics[playerIndex];
    const uint64_t nowMs = TouchMonotonicNowMs();
    if (isPhysical) {
        ps.lastPhysRightTrigger.store(st.rightTrigger, std::memory_order_relaxed);
        ps.lastPhysPollMs.store(nowMs, std::memory_order_relaxed);
        ps.lastThumbLX.store(st.thumbLX, std::memory_order_relaxed);
        ps.lastLeftTrigger.store(st.leftTrigger, std::memory_order_relaxed);
        ps.lastRightTrigger.store(st.rightTrigger, std::memory_order_relaxed);
    } else {
        ps.lastVirtRightTrigger.store(st.rightTrigger, std::memory_order_relaxed);
        const uint64_t physMs = ps.lastPhysPollMs.load(std::memory_order_relaxed);
        const bool physRecentlyActive = (physMs != 0 && nowMs >= physMs && (nowMs - physMs) <= 250ULL);
        const bool hasTouchInput = (st.rightTrigger != 0 || st.leftTrigger != 0 || st.thumbLX != 0);
        if (!physRecentlyActive || hasTouchInput) {
            ps.lastThumbLX.store(st.thumbLX, std::memory_order_relaxed);
            ps.lastLeftTrigger.store(st.leftTrigger, std::memory_order_relaxed);
            ps.lastRightTrigger.store(st.rightTrigger, std::memory_order_relaxed);
        }
    }
}

static void ResetPlayerHapticsTracker(uint32_t playerIndex) {
    if (playerIndex > 1) return;
    PlayerActionHapticsState& ps = g_playerActionHaptics[playerIndex];
    ps.prevStateId = -1;
    ps.prevAnimId = 0;
    ps.hasPrevRings = false;
    ps.prevGauge = 1.0f;
    ps.prevVerticalSpeed = 0.0f;
    ps.stateEnterMs = 0;
    ps.spinDashPeakCharge = 0.0f;
    ps.psiHoldActive = false;
    ps.psiConfirmedDrain = false;
    ps.psiObjCount = 0;
    ps.psiEstimatedMass = 0.0f;
    ps.psiGrabLoad = 0.0f;
    ps.psiPeakTension = 0.0f;
    ps.psiDrainRateEma = 0.0f;
    ps.psiLastDrainMs = 0;
    ps.shadowChargePeak = 0.0f;
    if (ps.triggersEngaged) {
        ps.triggersEngaged = false;
        ps.lastSentTriggerStrength = 0.0f;
        DispatchSilverTelekinesisTrigger(playerIndex, (playerIndex == 0), 0.0f, 0, 0.0f);
    }
}

static bool IsSilverCatchState(int32_t s) {
    return (s == MarathonStateID::VeniceUseCatchOne ||
            s == MarathonStateID::VeniceUseCatchOneJmp ||
            s == MarathonStateID::VeniceUseCatchAll ||
            s == MarathonStateID::VeniceCatchRide ||
            s == MarathonStateID::VeniceUseReflect);
}

static bool IsSilverReleaseOrInterruptState(int32_t s) {
    return (s == MarathonStateID::VeniceUseSmash2 ||
            s == MarathonStateID::VeniceUseSmash2Jump ||
            s == MarathonStateID::CommonThrow ||
            s == MarathonStateID::VeniceUseUpheave ||
            s == MarathonStateID::VenicePsychoShock ||
            s == MarathonStateID::SuperSilverSmash ||
            s == MarathonStateID::CommonDamage ||
            s == MarathonStateID::CommonDamageLight ||
            s == MarathonStateID::CommonStun ||
            s == MarathonStateID::CommonTalk);
}

static float ComputeSilverTelekinesisStrength(int objCount, float estimatedMass, float gaugeDepletion) {
    if (objCount <= 0 && estimatedMass <= 0.01f) return 0.0f;
    // Progressive step-by-step resistance curve:
    // 1 obj -> 0.28, 2 objs -> 0.46, 3 objs -> 0.64, 4 objs -> 0.80, 5+ objs -> 0.95..1.00
    static constexpr float kObjStepCurve[6] = { 0.0f, 0.28f, 0.46f, 0.64f, 0.80f, 0.95f };
    const int clampedObjs = std::max(1, std::min(5, objCount));
    float stepStrength = kObjStepCurve[clampedObjs];
    if (objCount > 5) {
        stepStrength = std::fmin(1.00f, 0.95f + 0.025f * static_cast<float>(objCount - 5));
    }
    const float massNorm = std::fmax(0.0f, std::fmin(1.0f, (estimatedMass - 1.0f) / 4.5f));
    const float massStrength = 0.28f + 0.72f * massNorm;
    float strength = std::fmax(stepStrength, massStrength);
    strength += std::fmin(0.08f, std::fmax(0.0f, gaugeDepletion) * 0.08f);
    return std::fmax(0.22f, std::fmin(1.00f, strength));
}

static void ProcessEngineStateHaptics(uint32_t playerIndex, const MarathonIOSPlayerHapticsSnapshot& snap) {
    if (playerIndex > 1) return;
    PlayerActionHapticsState& ps = g_playerActionHaptics[playerIndex];
    const uint64_t nowMs = TouchMonotonicNowMs();

    const bool vibEnabled = g_controllerVibrationEnabled.load(std::memory_order_acquire);
    const bool talkingOrLocked = (snap.isTalkingOrLocked != 0) || (snap.stateId == MarathonStateID::CommonTalk);
    if (playerIndex == 0) {
        g_hapticsPlayerTalking.store(talkingOrLocked, std::memory_order_release);
    }

    const bool inActiveGameplay = (snap.isInGameplay != 0) &&
                                  !talkingOrLocked &&
                                  !g_hapticsPausedOrMenu.load(std::memory_order_acquire) &&
                                  !MarathonIOS_IsAppSuspended() &&
                                  !g_genericMapperOpen.load(std::memory_order_acquire);

    if (!inActiveGameplay || snap.stateId < 0) {
        ResetPlayerHapticsTracker(playerIndex);
        ps.lastSnapshotMs = nowMs;
        return;
    }

    const float dtSec = (ps.lastSnapshotMs != 0 && nowMs > ps.lastSnapshotMs)
        ? std::fmin(0.10f, static_cast<float>(nowMs - ps.lastSnapshotMs) * 0.001f)
        : (1.0f / 60.0f);
    ps.lastSnapshotMs = nowMs;

    const int32_t s = snap.stateId;
    const int32_t prevS = ps.prevStateId;
    const bool stateEntered = (s != prevS);
    const bool animChanged = (!stateEntered && snap.animId != ps.prevAnimId);
    if (stateEntered) {
        ps.stateEnterMs = nowMs;
        ps.lastContinuousMs = 0;
    }
    const float stateTimeSec = (ps.stateEnterMs != 0 && nowMs >= ps.stateEnterMs)
        ? static_cast<float>(nowMs - ps.stateEnterMs) * 0.001f
        : 0.0f;

    const int p2HudRaw = (playerIndex == 1) ? g_p2HUDChar.load(std::memory_order_acquire) : MARATHON_HUD_CHAR_NONE;
    const bool useP2Char = (playerIndex == 1 && p2HudRaw >= MARATHON_HUD_CHAR_SONIC && p2HudRaw <= MARATHON_HUD_CHAR_BLAZE);
    const int theme = useP2Char
        ? g_p2ControllerTheme.load(std::memory_order_acquire)
        : g_currentTheme.load(std::memory_order_acquire);
    const int hudChar = useP2Char
        ? p2HudRaw
        : g_activeHUDChar.load(std::memory_order_acquire);
    const int activeChar = (hudChar >= MARATHON_HUD_CHAR_SONIC && hudChar <= MARATHON_HUD_CHAR_BLAZE)
        ? hudChar
        : (theme == MARATHON_THEME_SHADOW ? MARATHON_HUD_CHAR_SHADOW
           : (theme == MARATHON_THEME_SILVER ? MARATHON_HUD_CHAR_SILVER : MARATHON_HUD_CHAR_SONIC));

    const float pan = std::fmax(-1.0f, std::fmin(1.0f, static_cast<float>(ps.lastThumbLX.load(std::memory_order_relaxed)) / 32767.0f));
    const float biasL = 1.0f - 0.18f * std::fmax(0.0f, pan);
    const float biasR = 1.0f - 0.18f * std::fmax(0.0f, -pan);

    // Combine physical DualSense R2 & virtual RT cleanly without letting idle touch polls wipe physical R2
    const uint64_t physPollMs = ps.lastPhysPollMs.load(std::memory_order_relaxed);
    const uint8_t physRT = (physPollMs != 0 && nowMs >= physPollMs && (nowMs - physPollMs) <= 250ULL)
        ? ps.lastPhysRightTrigger.load(std::memory_order_relaxed)
        : 0;
    const uint8_t virtRT = ps.lastVirtRightTrigger.load(std::memory_order_relaxed);
    const uint8_t curRT = std::max(physRT, virtRT);

    auto emit = [&](float lL, float rL, float lH, float rH,
                    float tL, float tR, float sharp, double dur, float trig,
                    uint64_t minGapMs) {
        if (!vibEnabled) return;
        uint64_t last = g_lastActionHapticMs[playerIndex].load(std::memory_order_relaxed);
        if (nowMs - last < minGapMs) return;
        g_lastActionHapticMs[playerIndex].store(nowMs, std::memory_order_relaxed);
        DispatchHDTactile(playerIndex, (playerIndex == 0),
                          lL * biasL, rL * biasR,
                          lH * biasL, rH * biasR,
                          tL * biasL, tR * biasR,
                          sharp, dur, trig);
    };

    float desiredSilverTKStrength = 0.0f;
    int desiredSilverTKObjs = 0;
    float desiredSilverTKMass = 0.0f;

    // ------------------------------------------------------------------------
    // 1. SILVER PSYCHOKINESIS WEIGHT ENGINE (EXCLUSIVELY DRIVES DUALSENSE R2!)
    //    - Progressive R2 resistance strictly proportional to Silver's carried objects/weight
    //    - Left trigger stays cleanly off at all times
    //    - Zero resistance for Sonic, Shadow, other abilities, empty air, pause, or cutscenes
    // ------------------------------------------------------------------------
    const float gauge = std::fmax(0.0f, std::fmin(1.0f, snap.gaugeFraction));
    const float gaugeDrop = ps.prevGauge - gauge;
    const float drainPerSec = (dtSec > 0.001f && gaugeDrop > 0.0f) ? (gaugeDrop / dtSec) : 0.0f;
    const bool gaugeRecharging = (gauge > ps.prevGauge + 0.002f);
    const bool isSilver = (snap.isSilverCharacter != 0) || (activeChar == MARATHON_HUD_CHAR_SILVER);

    if (isSilver) {
        const bool inCatchState = IsSilverCatchState(s);
        const bool inReleaseState = IsSilverReleaseOrInterruptState(s);
        const bool inPureFloat = (s == MarathonStateID::VeniceFloat);
        const bool rtHeld = (curRT >= 40);
        const bool gaugeActivelyDraining = (drainPerSec >= 0.014f);

        if (gaugeActivelyDraining) {
            ps.psiDrainRateEma = ps.psiDrainRateEma * 0.78f + drainPerSec * 0.22f;
        } else {
            ps.psiDrainRateEma *= 0.86f;
        }

        const bool canStartOrContinueCarry =
            !inReleaseState &&
            (inCatchState ||
             (rtHeld && gauge > 0.005f && (ps.psiHoldActive || (!inPureFloat && drainPerSec >= 0.025f))));

        bool dropWhiffedOrCleared = false;
        if (canStartOrContinueCarry && ps.psiHoldActive && !inCatchState) {
            if (gaugeActivelyDraining) {
                ps.psiLastDrainMs = nowMs;
                ps.psiConfirmedDrain = true;
            }
            const uint64_t noDrainMs = (nowMs >= ps.psiLastDrainMs) ? (nowMs - ps.psiLastDrainMs) : 0ULL;
            if (gaugeRecharging ||
                (!ps.psiConfirmedDrain && noDrainMs > 420ULL) ||
                (ps.psiConfirmedDrain && noDrainMs > 750ULL)) {
                dropWhiffedOrCleared = true;
            }
        }

        if (canStartOrContinueCarry && !dropWhiffedOrCleared) {
            if (!ps.psiHoldActive) {
                ps.psiHoldActive = true;
                ps.psiConfirmedDrain = gaugeActivelyDraining;
                ps.psiLastDrainMs = nowMs;
                ps.psiLastCatchTickMs = nowMs;
                if (s == MarathonStateID::VeniceUseCatchAll) {
                    ps.psiObjCount = 3;
                    ps.psiEstimatedMass = 3.0f;
                } else if (s == MarathonStateID::VeniceCatchRide) {
                    ps.psiObjCount = 2;
                    ps.psiEstimatedMass = 2.4f;
                } else {
                    ps.psiObjCount = 1;
                    ps.psiEstimatedMass = 1.0f;
                }
                ps.psiGrabLoad = std::fmin(1.0f, static_cast<float>(ps.psiObjCount) / 5.0f);
                ps.psiPeakTension = ps.psiGrabLoad;
                emit(0.08f, 0.08f, 0.24f, 0.28f, 0.20f, 0.26f, 0.90f, 0.048, 0.0f, 35);
            } else {
                if (gaugeActivelyDraining) {
                    ps.psiLastDrainMs = nowMs;
                    ps.psiConfirmedDrain = true;
                }
                const bool enteredCatchAll = (stateEntered && s == MarathonStateID::VeniceUseCatchAll);
                const bool enteredCatchOne = (stateEntered && (s == MarathonStateID::VeniceUseCatchOne || s == MarathonStateID::VeniceUseCatchOneJmp));
                const bool sharpCatchDrop  = (gaugeDrop >= 0.014f && (nowMs - ps.psiLastCatchTickMs) >= 140ULL);
                const bool animCatchStep   = (inCatchState && animChanged && (nowMs - ps.psiLastCatchTickMs) >= 150ULL);

                if (enteredCatchAll) {
                    ps.psiObjCount = std::min(8, std::max(ps.psiObjCount + 2, 3));
                    ps.psiEstimatedMass = std::fmin(6.0f, std::fmax(ps.psiEstimatedMass + 1.8f, 3.0f));
                    ps.psiLastCatchTickMs = nowMs;
                    emit(0.14f, 0.16f, 0.34f, 0.40f, 0.30f, 0.38f, 0.92f, 0.055, 0.0f, 40);
                } else if (enteredCatchOne || sharpCatchDrop || animCatchStep) {
                    ps.psiObjCount = std::min(8, ps.psiObjCount + 1);
                    ps.psiEstimatedMass = std::fmin(6.0f, ps.psiEstimatedMass + 1.0f);
                    ps.psiLastCatchTickMs = nowMs;
                    emit(0.10f, 0.12f, 0.28f, 0.34f, 0.24f, 0.32f, 0.92f, 0.045, 0.0f, 45);
                } else if (s == MarathonStateID::VeniceUseCatchAll && (nowMs - ps.psiLastCatchTickMs) >= 240ULL) {
                    // Holding CatchAll pulls additional surrounding objects/cars into the field
                    ps.psiObjCount = std::min(8, ps.psiObjCount + 1);
                    ps.psiEstimatedMass = std::fmin(6.0f, ps.psiEstimatedMass + 0.85f);
                    ps.psiLastCatchTickMs = nowMs;
                } else if (ps.psiDrainRateEma > 0.065f) {
                    // Faster sustained gauge drain indicates heavier carried mass (e.g., cars / multi-crate cluster)
                    const float extraMass = std::fmin(1.6f, (ps.psiDrainRateEma - 0.065f) * 8.0f) * dtSec;
                    ps.psiEstimatedMass = std::fmin(6.0f, ps.psiEstimatedMass + extraMass);
                    const int massImpliedObjs = std::min(8, static_cast<int>(std::floor(ps.psiEstimatedMass + 0.25f)));
                    if (massImpliedObjs > ps.psiObjCount) {
                        ps.psiObjCount = massImpliedObjs;
                    }
                }
            }

            ps.psiGrabLoad = std::fmax(0.0f, std::fmin(1.0f, ps.psiEstimatedMass / 5.0f));
            const float depletion = 1.0f - gauge;
            desiredSilverTKObjs = ps.psiObjCount;
            desiredSilverTKMass = ps.psiEstimatedMass;
            desiredSilverTKStrength = ComputeSilverTelekinesisStrength(ps.psiObjCount, ps.psiEstimatedMass, depletion);
            if (desiredSilverTKStrength > ps.psiPeakTension) {
                ps.psiPeakTension = desiredSilverTKStrength;
            }

            // Silky, harmonic stereo telekinetic hum scaled gradually with carried weight
            if (nowMs - ps.lastContinuousMs >= 88ULL) {
                ps.lastContinuousMs = nowMs;
                ps.cycleParity ^= 1U;
                const float baseHum = 0.07f + 0.28f * desiredSilverTKStrength;
                const float shimmerL = baseHum * (ps.cycleParity ? 1.08f : 0.78f);
                const float shimmerR = baseHum * (ps.cycleParity ? 0.80f : 1.10f);
                const float lowWeight = (desiredSilverTKStrength > 0.32f) ? ((desiredSilverTKStrength - 0.32f) * 0.32f) : 0.0f;
                emit(lowWeight, lowWeight * 0.92f, shimmerL, shimmerR, 0.0f, 0.0f,
                     0.82f + 0.12f * desiredSilverTKStrength, 0.078, 0.0f, 70);
            }
        } else if (ps.psiHoldActive) {
            // Psychokinesis released / thrown / cleared -> immediately reset R2 to setModeOff
            const float releasePower = ps.psiPeakTension;
            ps.psiHoldActive = false;
            ps.psiConfirmedDrain = false;
            ps.psiObjCount = 0;
            ps.psiEstimatedMass = 0.0f;
            ps.psiGrabLoad = 0.0f;
            ps.psiPeakTension = 0.0f;
            ps.psiDrainRateEma = 0.0f;
            const bool isThrowExit = (s == MarathonStateID::VeniceUseSmash2 ||
                                      s == MarathonStateID::VeniceUseSmash2Jump ||
                                      s == MarathonStateID::CommonThrow ||
                                      releasePower >= 0.28f);
            if (isThrowExit && !dropWhiffedOrCleared) {
                const float p = std::fmax(0.24f, std::fmin(1.0f, releasePower));
                emit(0.24f + 0.36f * p, 0.22f + 0.34f * p,
                     0.34f + 0.40f * p, 0.40f + 0.44f * p,
                     0.36f + 0.42f * p, 0.42f + 0.46f * p,
                     0.86f, 0.082, 0.0f, 35);
            }
        }
    } else if (ps.psiHoldActive) {
        ps.psiHoldActive = false;
        ps.psiConfirmedDrain = false;
        ps.psiObjCount = 0;
        ps.psiEstimatedMass = 0.0f;
        ps.psiGrabLoad = 0.0f;
        ps.psiPeakTension = 0.0f;
        ps.psiDrainRateEma = 0.0f;
    }

    // ------------------------------------------------------------------------
    // 2. SONIC SPIN DASH — 100% SYNCED TO State_SonicSpinDash ANIMATION & GRADUAL!
    // ------------------------------------------------------------------------
    if (s == MarathonStateID::SonicSpinDash) {
        const float charge = std::fmin(1.0f, stateTimeSec / 1.45f);
        const float curve = std::pow(charge, 1.35f);
        if (charge > ps.spinDashPeakCharge) ps.spinDashPeakCharge = charge;

        // Progressive cadence: starts gentle (104ms) and accelerates smoothly into a tight turbine rev (48ms)
        const uint64_t intervalMs = static_cast<uint64_t>(104.0f - 56.0f * charge);
        if (stateEntered) {
            // Very delicate initial curl-up tick (NEVER a harsh blast!)
            emit(0.08f, 0.07f, 0.14f, 0.16f, 0.14f, 0.16f, 0.56f, 0.042, 0.0f, 30);
            ps.lastContinuousMs = nowMs;
        } else if (nowMs - ps.lastContinuousMs >= intervalMs) {
            ps.lastContinuousMs = nowMs;
            ps.cycleParity ^= 1U;
            const float lowAmp  = 0.08f + 0.44f * curve;
            const float highAmp = 0.12f + 0.52f * curve;
            const float lMul = ps.cycleParity ? 1.0f : 0.72f;
            const float rMul = ps.cycleParity ? 0.72f : 1.0f;
            emit(lowAmp * lMul, lowAmp * rMul * 0.90f,
                 highAmp * lMul * 0.86f, highAmp * rMul,
                 0.08f + 0.16f * curve, 0.10f + 0.18f * curve,
                 0.52f + 0.38f * charge, 0.056, 0.0f, 38);
        }
    } else if (prevS == MarathonStateID::SonicSpinDash) {
        // Release launch punch ONLY when Sonic actually dashes forward out of Spin Dash!
        const float launchPower = ps.spinDashPeakCharge;
        ps.spinDashPeakCharge = 0.0f;
        const bool launchedForward = (s == MarathonStateID::CommonRun ||
                                      s == MarathonStateID::SonicAttack ||
                                      snap.forwardSpeed > 650.0f);
        if (launchedForward && launchPower >= 0.08f) {
            const float p = std::fmin(1.0f, launchPower);
            emit(0.26f + 0.44f * p, 0.22f + 0.38f * p,
                 0.28f + 0.40f * p, 0.32f + 0.44f * p,
                 0.32f + 0.46f * p, 0.30f + 0.42f * p,
                 0.78f, 0.082, 0.24f + 0.36f * p, 30);
        }
    }

    // ------------------------------------------------------------------------
    // 3. SHADOW CHAOS SPEAR / CHAOS CHARGE — GRADUAL ENERGY BUILDUP + RELEASE!
    // ------------------------------------------------------------------------
    if (s == MarathonStateID::ShadowChaosSpear || s == MarathonStateID::ShadowChaosCharge) {
        const float charge = std::fmin(1.0f, stateTimeSec / 1.10f);
        const float curve = std::pow(charge, 1.25f);
        if (charge > ps.shadowChargePeak) ps.shadowChargePeak = charge;

        if (stateEntered) {
            emit(0.14f, 0.12f, 0.22f, 0.26f, 0.22f, 0.26f, 0.68f, 0.045, 0.0f, 30);
            ps.lastContinuousMs = nowMs;
        } else if (nowMs - ps.lastContinuousMs >= 78ULL) {
            ps.lastContinuousMs = nowMs;
            ps.cycleParity ^= 1U;
            const float lowA = 0.12f + 0.36f * curve;
            const float hiA  = 0.18f + 0.40f * curve;
            emit(lowA, lowA * 0.90f, hiA * (ps.cycleParity ? 1.0f : 0.78f), hiA * (ps.cycleParity ? 0.80f : 1.0f),
                 0.0f, 0.0f, 0.62f + 0.28f * charge, 0.068, 0.0f, 60);
        }
    } else if (prevS == MarathonStateID::ShadowChaosSpear || prevS == MarathonStateID::ShadowChaosCharge) {
        const float p = std::fmax(0.25f, ps.shadowChargePeak);
        ps.shadowChargePeak = 0.0f;
        if (s == MarathonStateID::ShadowChaosSpearAft) {
            emit(0.28f + 0.34f * p, 0.24f + 0.30f * p,
                 0.40f + 0.38f * p, 0.46f + 0.40f * p,
                 0.44f + 0.36f * p, 0.50f + 0.38f * p,
                 0.84f, 0.072, 0.28f + 0.30f * p, 30);
        }
    }

    // ------------------------------------------------------------------------
    // 4. ANIMATION-DRIVEN COMBAT, HOMING, BOOST, RAIL GRIND, FLOAT & VEHICLES
    //    (Zero vibration on State_CommonWait, State_CommonWalk, State_CommonJump, State_CommonTalk!)
    // ------------------------------------------------------------------------
    switch (s) {
        // --- Sonic Attacks & Homing ---
        case MarathonStateID::SonicHoming:
        case MarathonStateID::SonicHomingSmash:
            if (stateEntered) {
                emit(0.24f, 0.22f, 0.44f, 0.52f, 0.42f, 0.50f, 0.88f, 0.062, 0.0f, 35);
            }
            break;
        case MarathonStateID::SonicHomingAfter:
            if (stateEntered) {
                // Crisp impact confirmation ONLY after Homing Attack actually hits a target!
                emit(0.46f, 0.38f, 0.42f, 0.50f, 0.60f, 0.56f, 0.72f, 0.070, 0.36f, 35);
            }
            break;
        case MarathonStateID::SonicBound:
            if (stateEntered) {
                emit(0.40f, 0.34f, 0.28f, 0.32f, 0.48f, 0.42f, 0.56f, 0.065, 0.0f, 40);
            }
            break;
        case MarathonStateID::SonicSliding:
        case MarathonStateID::SonicAttack:
            if (stateEntered) {
                emit(0.22f, 0.18f, 0.26f, 0.30f, 0.28f, 0.30f, 0.68f, 0.055, 0.0f, 40);
            }
            break;
        case MarathonStateID::SonicTornadoGround:
        case MarathonStateID::SonicTornadoAir:
            if (stateEntered || (nowMs - ps.lastContinuousMs >= 80ULL)) {
                ps.lastContinuousMs = nowMs;
                ps.cycleParity ^= 1U;
                emit(0.20f, 0.18f, ps.cycleParity ? 0.36f : 0.22f, ps.cycleParity ? 0.22f : 0.38f,
                     stateEntered ? 0.34f : 0.0f, stateEntered ? 0.36f : 0.0f,
                     0.80f, 0.068, 0.0f, 55);
            }
            break;
        case MarathonStateID::SonicLightDash:
            if (stateEntered || (nowMs - ps.lastContinuousMs >= 72ULL)) {
                ps.lastContinuousMs = nowMs;
                emit(0.06f, 0.06f, 0.26f, 0.32f, stateEntered ? 0.28f : 0.0f, stateEntered ? 0.32f : 0.0f,
                     0.94f, 0.056, 0.0f, 55);
            }
            break;
        case MarathonStateID::SonicMachSpeed: {
            const float spdFrac = std::fmax(0.0f, std::fmin(1.0f, (snap.forwardSpeed - 1200.0f) / 3800.0f));
            if (spdFrac > 0.10f && (nowMs - ps.lastContinuousMs >= 85ULL)) {
                ps.lastContinuousMs = nowMs;
                ps.cycleParity ^= 1U;
                const float tex = 0.06f + 0.12f * spdFrac;
                emit(tex * 0.70f, tex * 0.65f, tex * (ps.cycleParity ? 1.0f : 0.75f), tex * (ps.cycleParity ? 0.78f : 1.0f),
                     0.0f, 0.0f, 0.80f + 0.12f * spdFrac, 0.068, 0.0f, 70);
            }
            break;
        }

        // --- Silver Telekinetic Attacks & Levitation ---
        case MarathonStateID::VeniceFloat: {
            const float dep = 1.0f - gauge;
            if (stateEntered) {
                emit(0.08f, 0.08f, 0.22f, 0.26f, 0.18f, 0.22f, 0.90f, 0.052, 0.0f, 40);
                ps.lastContinuousMs = nowMs;
            } else if (nowMs - ps.lastContinuousMs >= 105ULL) {
                ps.lastContinuousMs = nowMs;
                ps.cycleParity ^= 1U;
                const float airy = 0.07f + 0.10f * dep;
                emit(0.04f, 0.04f, airy * (ps.cycleParity ? 1.0f : 0.75f), airy * (ps.cycleParity ? 0.75f : 1.0f),
                     0.0f, 0.0f, 0.90f, 0.082, 0.0f, 85);
            }
            break;
        }
        case MarathonStateID::VeniceTeleportDash:
            if (stateEntered) {
                emit(0.14f, 0.16f, 0.42f, 0.48f, 0.36f, 0.44f, 0.92f, 0.052, 0.0f, 40);
            }
            break;
        case MarathonStateID::VeniceUseUpheave:
        case MarathonStateID::VenicePsychoShock:
        case MarathonStateID::SuperSilverSmash:
            if (stateEntered) {
                emit(0.46f, 0.48f, 0.56f, 0.62f, 0.62f, 0.66f, 0.82f, 0.095, 0.44f, 40);
            }
            break;
        case MarathonStateID::VeniceUseSmash2:
        case MarathonStateID::VeniceUseSmash2Jump:
            if (stateEntered && !ps.psiHoldActive) {
                emit(0.34f, 0.36f, 0.48f, 0.54f, 0.48f, 0.54f, 0.86f, 0.078, 0.0f, 40);
            }
            break;

        // --- Shadow Combat, Chaos Boost & Chaos Blast ---
        case MarathonStateID::ShadowChaosAttack:
        case MarathonStateID::ShadowChaosSnap:
        case MarathonStateID::ShadowSpinKick:
        case MarathonStateID::ShadowEdgeAttack:
        case MarathonStateID::ShadowHomingSmash:
            if (stateEntered || animChanged) {
                emit(0.48f, 0.40f, 0.36f, 0.44f, 0.58f, 0.52f, 0.60f, 0.072, 0.34f, 45);
            }
            break;
        case MarathonStateID::ShadowOverDrive:
            if (stateEntered) {
                emit(0.60f, 0.54f, 0.44f, 0.50f, 0.66f, 0.60f, 0.54f, 0.105, 0.52f, 45);
            }
            break;
        case MarathonStateID::ShadowChaosBlast: {
            const float build = std::fmin(1.0f, stateTimeSec / 0.85f);
            if (stateEntered) {
                emit(0.48f, 0.44f, 0.38f, 0.44f, 0.62f, 0.56f, 0.48f, 0.095, 0.48f, 40);
                ps.lastContinuousMs = nowMs;
            } else if (nowMs - ps.lastContinuousMs >= 75ULL) {
                ps.lastContinuousMs = nowMs;
                const float wave = 0.34f + 0.54f * build;
                emit(wave, wave * 0.94f, wave * 0.65f, wave * 0.70f, 0.25f * build, 0.25f * build,
                     0.42f + 0.22f * build, 0.070, 0.42f + 0.38f * build, 60);
            }
            break;
        }

        // --- Rail Grinding (Sonic X Shadow Generations metallic micro-texture!) ---
        case MarathonStateID::CommonGrind: {
            const float grindSpd = std::fmax(0.15f, std::fmin(1.0f, std::fabs(snap.forwardSpeed) / 2600.0f));
            if (stateEntered) {
                emit(0.14f, 0.14f, 0.28f, 0.32f, 0.26f, 0.30f, 0.88f, 0.045, 0.0f, 35);
                ps.lastContinuousMs = nowMs;
            } else if (nowMs - ps.lastContinuousMs >= 76ULL) {
                ps.lastContinuousMs = nowMs;
                ps.cycleParity ^= 1U;
                const float gAmp = 0.08f + 0.18f * grindSpd;
                emit(gAmp * 0.35f, gAmp * 0.35f, gAmp * (ps.cycleParity ? 1.0f : 0.78f), gAmp * (ps.cycleParity ? 0.80f : 1.0f),
                     0.0f, 0.0f, 0.90f, 0.062, 0.0f, 60);
            }
            break;
        }

        // --- Springs, Dash Panels, Rainbow Rings, Blast Jump ---
        case MarathonStateID::CommonSpring:
        case MarathonStateID::CommonWideSpring:
        case MarathonStateID::CommonSpringB:
        case MarathonStateID::CommonDashPanel:
        case MarathonStateID::CommonJumpPanel:
        case MarathonStateID::CommonChainJump:
        case MarathonStateID::CommonRainbowRing:
        case MarathonStateID::CommonBlastJump:
        case MarathonStateID::CommonVeniceSpring:
            if (stateEntered) {
                emit(0.26f, 0.24f, 0.40f, 0.46f, 0.42f, 0.48f, 0.82f, 0.064, 0.0f, 45);
            }
            break;

        // --- Heavy Landing ONLY (zero rumble on gentle hops or normal jumps!) ---
        case MarathonStateID::CommonLanding:
        case MarathonStateID::CommonWallLanding:
            if (stateEntered && ps.prevVerticalSpeed < -1450.0f) {
                const float impact = std::fmin(1.0f, (-ps.prevVerticalSpeed - 1450.0f) / 2200.0f);
                emit(0.18f + 0.26f * impact, 0.16f + 0.24f * impact, 0.14f + 0.16f * impact, 0.16f + 0.18f * impact,
                     0.24f + 0.28f * impact, 0.22f + 0.26f * impact, 0.44f, 0.052, 0.0f, 60);
            }
            break;

        // --- Real Damage / Stun ---
        case MarathonStateID::CommonDamage:
        case MarathonStateID::CommonDamageLight:
        case MarathonStateID::CommonStun:
            if (stateEntered) {
                const bool heavy = (s != MarathonStateID::CommonDamageLight);
                emit(heavy ? 0.68f : 0.42f, heavy ? 0.60f : 0.36f,
                     heavy ? 0.46f : 0.32f, heavy ? 0.50f : 0.36f,
                     heavy ? 0.76f : 0.48f, heavy ? 0.70f : 0.44f,
                     0.42f, heavy ? 0.105 : 0.072, heavy ? 0.52f : 0.0f, 50);
            }
            break;

        // --- Buddies (Tails, Knuckles, Amy, Blaze, Omega, Rouge) ---
        case MarathonStateID::CommonFlight:
        case MarathonStateID::OmegaHovering:
            if (nowMs - ps.lastContinuousMs >= 105ULL) {
                ps.lastContinuousMs = nowMs;
                ps.cycleParity ^= 1U;
                emit(ps.cycleParity ? 0.12f : 0.07f, ps.cycleParity ? 0.07f : 0.12f,
                     0.11f, 0.11f, 0.0f, 0.0f, 0.62f, 0.078, 0.0f, 85);
            }
            break;
        case MarathonStateID::KnucklesHeatKnuckle:
        case MarathonStateID::KnucklesScrewDriver:
        case MarathonStateID::KnucklesGroundShaker:
        case MarathonStateID::AmyAttack:
        case MarathonStateID::BlazeAccelTornado:
        case MarathonStateID::BlazeSpinningClaw:
        case MarathonStateID::BlazeHoming:
        case MarathonStateID::OmegaShot:
        case MarathonStateID::OmegaLockOnLaser:
        case MarathonStateID::RougeJumpCracker:
        case MarathonStateID::RougeJumpBombSpread:
        case MarathonStateID::RougeHeartMine:
        case MarathonStateID::SuperAttack:
            if (stateEntered || animChanged) {
                emit(0.40f, 0.36f, 0.38f, 0.44f, 0.48f, 0.46f, 0.66f, 0.072, 0.0f, 45);
            }
            break;

        // --- Vehicles (Subtle engine hum only; DualSense adaptive triggers remain strictly reserved for Silver TK) ---
        case MarathonStateID::VehicleRunningBike:
        case MarathonStateID::VehicleRunningJeep:
        case MarathonStateID::VehicleRunningHover:
        case MarathonStateID::VehicleRunningGlider: {
            const float vSpd = std::fmax(0.0f, std::fmin(1.0f, std::fabs(snap.forwardSpeed) / 2800.0f));
            if (vSpd > 0.22f && (nowMs - ps.lastContinuousMs >= 95ULL)) {
                ps.lastContinuousMs = nowMs;
                const float eng = 0.06f + 0.12f * vSpd;
                emit(eng, eng * 0.92f, eng * 0.65f, eng * 0.70f, 0.0f, 0.0f, 0.46f, 0.072, 0.0f, 80);
            }
            break;
        }

        // --- High-speed running road texture (ONLY at genuine top speed > 2100, NEVER while walking/idle/jumping!) ---
        case MarathonStateID::CommonRun: {
            if ((snap.postureFlags & MarathonStateID::PostureRailGrind) != 0) {
                if (nowMs - ps.lastContinuousMs >= 78ULL) {
                    ps.lastContinuousMs = nowMs;
                    emit(0.05f, 0.05f, 0.16f, 0.18f, 0.0f, 0.0f, 0.90f, 0.060, 0.0f, 65);
                }
            } else if ((snap.postureFlags & MarathonStateID::PostureLightDash) != 0) {
                if (nowMs - ps.lastContinuousMs >= 75ULL) {
                    ps.lastContinuousMs = nowMs;
                    emit(0.05f, 0.05f, 0.24f, 0.28f, 0.0f, 0.0f, 0.94f, 0.056, 0.0f, 65);
                }
            } else if (snap.forwardSpeed > 2150.0f && (nowMs - ps.lastContinuousMs >= 92ULL)) {
                ps.lastContinuousMs = nowMs;
                const float hiSpd = std::fmin(1.0f, (snap.forwardSpeed - 2150.0f) / 2400.0f);
                const float wind = 0.05f + 0.08f * hiSpd;
                emit(wind * 0.55f, wind * 0.55f, wind, wind, 0.0f, 0.0f, 0.84f, 0.068, 0.0f, 80);
            }
            break;
        }

        default:
            // State_CommonWait, State_CommonWalk, State_CommonJump, State_CommonFall, etc. -> 100% SILENT!
            break;
    }

    // 5. Ultra-delicate Ring Pickup sparkle tick (throttled so dense ring lines feel silky, never buzzy)
    if (ps.hasPrevRings && snap.ringCount > ps.prevRingCount &&
        (nowMs - ps.lastRingTickMs) >= 105ULL) {
        ps.lastRingTickMs = nowMs;
        emit(0.0f, 0.0f, 0.08f, 0.10f, 0.09f, 0.11f, 0.96f, 0.020, 0.0f, 25);
    }

    // 6. Commit DualSense R2 adaptive trigger strictly for Silver telekinesis weight
    //    (deduplicated: immediate on/off transitions; >= 0.05 strength delta & >= 50 ms throttle while active)
    const bool wantsTriggers = (desiredSilverTKStrength > 0.02f);
    if (wantsTriggers) {
        const bool firstEngage = !ps.triggersEngaged;
        const bool deltaEnough = std::fabs(desiredSilverTKStrength - ps.lastSentTriggerStrength) >= 0.05f;
        const bool intervalOk = (nowMs >= ps.lastTriggerUpdateMs) && ((nowMs - ps.lastTriggerUpdateMs) >= 50ULL);
        if (firstEngage || (deltaEnough && intervalOk)) {
            ps.triggersEngaged = true;
            ps.lastSentTriggerStrength = desiredSilverTKStrength;
            ps.lastTriggerUpdateMs = nowMs;
            DispatchSilverTelekinesisTrigger(playerIndex, (playerIndex == 0),
                                             desiredSilverTKStrength, desiredSilverTKObjs, desiredSilverTKMass);
        }
    } else if (ps.triggersEngaged) {
        ps.triggersEngaged = false;
        ps.lastSentTriggerStrength = 0.0f;
        ps.lastTriggerUpdateMs = nowMs;
        DispatchSilverTelekinesisTrigger(playerIndex, (playerIndex == 0), 0.0f, 0, 0.0f);
    }

    ps.prevStateId = s;
    ps.prevAnimId = snap.animId;
    ps.prevRingCount = snap.ringCount;
    ps.hasPrevRings = true;
    ps.prevGauge = gauge;
    ps.prevVerticalSpeed = snap.verticalSpeed;
}


static void MarathonIOS_RefreshConnectedInputHardware(void) {
    EnableBackgroundControllerMonitoring();
    NSArray<GCController *> *pads = GetExtendedGamepads();
    const int count = static_cast<int>(pads.count);
    const int prevCount = g_physicalControllerCount.exchange(count, std::memory_order_acq_rel);
    g_hasPhysicalController.store(count > 0, std::memory_order_release);
    if (prevCount != count) {
        char ctrlMsg[160];
        std::snprintf(ctrlMsg, sizeof(ctrlMsg), "Physical controllers changed: %d -> %d (inputDev=%d)",
                      prevCount, count, g_selectedInputDevice.load(std::memory_order_acquire));
        MarathonIOS_LogLine("CTRL", ctrlMsg);
    }

    const bool hasKbm = ([GCKeyboard coalescedKeyboard] != nil) ||
                        ([GCMouse current] != nil) ||
                        ([GCMouse mice].count > 0);
    g_hasKeyboardOrMouse.store(hasKbm, std::memory_order_release);
    if (hasKbm) {
        AttachMouseHandlersIfNeeded();
    }

    GCController *p1 = SelectGCControllerForPlayer(0);
    GCController *p2 = SelectGCControllerForPlayer(1);
    if (p1 && p1.playerIndex != GCControllerPlayerIndex1) p1.playerIndex = GCControllerPlayerIndex1;
    if (p2 && p2.playerIndex != GCControllerPlayerIndex2) p2.playerIndex = GCControllerPlayerIndex2;

    // Auto-initialize DualSense stereo CoreHaptics, adaptive triggers & character lightbar asynchronously
    // so applyInputDeviceVisibility() NEVER blocks UIKit / OptionsMenu transitions on the main thread!
    const int activeTheme = g_currentTheme.load(std::memory_order_relaxed);
    dispatch_async(dispatch_get_main_queue(), ^{
        SyncDualSenseThemeOnAllControllers(activeTheme);
    });
}

static BOOL MarathonIOS_ShouldHideTouchOverlay(BOOL tvMode) {
    if (g_wirelessCastModalOpen.load(std::memory_order_acquire)) return YES;
    if (tvMode) return NO;
    // Hide entire overlay only when explicitly hidden (setup wizard) or Cast modal is open;
    // external controller/KB+M hides only the virtual pad while keeping Clockwork Gear accessible.
    return !g_lastVirtualVisibleRequested.load(std::memory_order_acquire);
}

static BOOL MarathonIOS_ShouldHideVirtualPadForExternalInput(BOOL tvMode) {
    if (tvMode) return NO;
    const int dev = g_selectedInputDevice.load(std::memory_order_acquire);
    switch (dev) {
        case MARATHON_INPUT_TOUCH:
            // Touch stays primary P1 even when a physical controller is connected (it becomes P2).
            return NO;
        case MARATHON_INPUT_KEYBOARD_MOUSE:
            return g_hasKeyboardOrMouse.load(std::memory_order_acquire) ? YES : NO;
        case MARATHON_INPUT_XBOX:
        case MARATHON_INPUT_PS:
        case MARATHON_INPUT_GENERIC:
            return (g_physicalControllerCount.load(std::memory_order_acquire) > 0) ? YES : NO;
        default:
            return NO;
    }
}

static void SampleGCPhysicalSlots(GCExtendedGamepad *gp, bool outPressed[kGenericMapSlotCount], float outAnalog[kGenericMapSlotCount]) {
    outPressed[0]  = gp.buttonA.pressed;                               outAnalog[0]  = gp.buttonA.value;
    outPressed[1]  = gp.buttonB.pressed;                               outAnalog[1]  = gp.buttonB.value;
    outPressed[2]  = gp.buttonX.pressed;                               outAnalog[2]  = gp.buttonX.value;
    outPressed[3]  = gp.buttonY.pressed;                               outAnalog[3]  = gp.buttonY.value;
    outPressed[4]  = gp.leftShoulder.pressed;                          outAnalog[4]  = gp.leftShoulder.value;
    outPressed[5]  = gp.rightShoulder.pressed;                         outAnalog[5]  = gp.rightShoulder.value;
    outPressed[6]  = gp.leftTrigger.pressed || gp.leftTrigger.value > 0.25f;   outAnalog[6]  = gp.leftTrigger.value;
    outPressed[7]  = gp.rightTrigger.pressed || gp.rightTrigger.value > 0.25f; outAnalog[7]  = gp.rightTrigger.value;
    outPressed[8]  = gp.buttonMenu.pressed;                            outAnalog[8]  = gp.buttonMenu.value;
    outPressed[9]  = gp.buttonOptions ? gp.buttonOptions.pressed : NO; outAnalog[9]  = gp.buttonOptions ? gp.buttonOptions.value : 0.0f;
    outPressed[10] = gp.leftThumbstickButton ? gp.leftThumbstickButton.pressed : NO;
    outAnalog[10]  = gp.leftThumbstickButton ? gp.leftThumbstickButton.value : 0.0f;
    outPressed[11] = gp.rightThumbstickButton ? gp.rightThumbstickButton.pressed : NO;
    outAnalog[11]  = gp.rightThumbstickButton ? gp.rightThumbstickButton.value : 0.0f;
}

static inline int16_t ClampAxisToS16(float v) {
    if (v > 1.0f) v = 1.0f;
    if (v < -1.0f) v = -1.0f;
    return static_cast<int16_t>(std::lround(v * 32767.0f));
}

static bool ReadGCControllerState(GCController *ctrl, bool useGenericCustomMap, MarathonTouchGamepadState *outState) {
    if (!ctrl || !ctrl.extendedGamepad || !outState) return false;
    GCExtendedGamepad *gp = ctrl.extendedGamepad;
    uint32_t buttons = 0;
    if (gp.dpad.up.pressed)    buttons |= kBtnDPadUp;
    if (gp.dpad.down.pressed)  buttons |= kBtnDPadDown;
    if (gp.dpad.left.pressed)  buttons |= kBtnDPadLeft;
    if (gp.dpad.right.pressed) buttons |= kBtnDPadRight;

    bool physPressed[kGenericMapSlotCount] = {};
    float physAnalog[kGenericMapSlotCount] = {};
    SampleGCPhysicalSlots(gp, physPressed, physAnalog);

    const bool applyCustom = useGenericCustomMap && g_genericCustomMapActive.load(std::memory_order_acquire);
    auto slotFor = [&](int logicalAction) -> int {
        if (!applyCustom) return logicalAction;
        int s = g_genericActionToPhys[logicalAction].load(std::memory_order_acquire);
        return (s >= 0 && s < kGenericMapSlotCount) ? s : logicalAction;
    };

    static constexpr uint32_t kActionBits[kGenericMapSlotCount] = {
        kBtnA, kBtnB, kBtnX, kBtnY, kBtnLB, kBtnRB, 0, 0, kBtnStart, kBtnBack, kBtnLThumb, kBtnRThumb
    };
    for (int a = 0; a < kGenericMapSlotCount; ++a) {
        if (kActionBits[a] == 0) continue;
        if (physPressed[slotFor(a)]) {
            buttons |= kActionBits[a];
        }
    }

    int ltSlot = slotFor(6);
    int rtSlot = slotFor(7);
    float ltVal = (ltSlot == 6 || ltSlot == 7) ? physAnalog[ltSlot] : (physPressed[ltSlot] ? 1.0f : 0.0f);
    float rtVal = (rtSlot == 6 || rtSlot == 7) ? physAnalog[rtSlot] : (physPressed[rtSlot] ? 1.0f : 0.0f);
    if (ltVal < 0.0f) ltVal = 0.0f;
    if (ltVal > 1.0f) ltVal = 1.0f;
    if (rtVal < 0.0f) rtVal = 0.0f;
    if (rtVal > 1.0f) rtVal = 1.0f;

    outState->buttons      = buttons;
    outState->leftTrigger  = static_cast<uint8_t>(std::lround(ltVal * 255.0f));
    outState->rightTrigger = static_cast<uint8_t>(std::lround(rtVal * 255.0f));
    outState->thumbLX      = ClampAxisToS16(gp.leftThumbstick.xAxis.value);
    outState->thumbLY      = ClampAxisToS16(gp.leftThumbstick.yAxis.value);
    outState->thumbRX      = ClampAxisToS16(gp.rightThumbstick.xAxis.value);
    outState->thumbRY      = ClampAxisToS16(gp.rightThumbstick.yAxis.value);
    return true;
}

static bool ReadGCKeyboardMouseState(MarathonTouchGamepadState *outState) {
    if (!outState) return false;
    GCKeyboard *kb = [GCKeyboard coalescedKeyboard];
    GCMouse *mouse = [GCMouse current];
    if (!kb && !mouse) return false;

    uint32_t buttons = 0;
    uint8_t lt = 0;
    uint8_t rt = 0;
    float lx = 0.0f, ly = 0.0f, rx = 0.0f, ry = 0.0f;

    if (kb && kb.keyboardInput) {
        GCKeyboardInput *ki = kb.keyboardInput;
        auto isDown = [&](GCKeyCode code) -> bool {
            GCControllerButtonInput *b = [ki buttonForKeyCode:code];
            return b != nil && b.pressed;
        };
        if (isDown(GCKeyCodeKeyW)) ly += 1.0f;
        if (isDown(GCKeyCodeKeyS)) ly -= 1.0f;
        if (isDown(GCKeyCodeKeyA)) lx -= 1.0f;
        if (isDown(GCKeyCodeKeyD)) lx += 1.0f;
        if (lx != 0.0f && ly != 0.0f) {
            const float inv = 0.70710678f;
            lx *= inv;
            ly *= inv;
        }
        if (isDown(GCKeyCodeUpArrow))    ry += 0.85f;
        if (isDown(GCKeyCodeDownArrow))  ry -= 0.85f;
        if (isDown(GCKeyCodeLeftArrow))  rx -= 0.85f;
        if (isDown(GCKeyCodeRightArrow)) rx += 0.85f;

        if (isDown(GCKeyCodeSpacebar) || isDown(GCKeyCodeReturnOrEnter)) buttons |= kBtnA;
        if (isDown(GCKeyCodeLeftControl) || isDown(GCKeyCodeKeyC) || isDown(GCKeyCodeDeleteOrBackspace)) buttons |= kBtnB;
        if (isDown(GCKeyCodeKeyE) || isDown(GCKeyCodeLeftShift)) buttons |= kBtnX;
        if (isDown(GCKeyCodeKeyF) || isDown(GCKeyCodeKeyR)) buttons |= kBtnY;
        if (isDown(GCKeyCodeKeyQ)) buttons |= kBtnLB;
        if (isDown(GCKeyCodeTab))  buttons |= kBtnRB;
        if (isDown(GCKeyCodeKeyZ) || isDown(GCKeyCodeOne)) lt = 255;
        if (isDown(GCKeyCodeKeyX) || isDown(GCKeyCodeTwo)) rt = 255;
        if (isDown(GCKeyCodeEscape) || isDown(GCKeyCodeKeyP)) buttons |= kBtnStart;
        if (isDown(GCKeyCodeKeyM)) buttons |= kBtnBack;
    }

    if (mouse && mouse.mouseInput) {
        GCMouseInput *mi = mouse.mouseInput;
        if (mi.leftButton.pressed) buttons |= kBtnX;
        if (mi.rightButton && mi.rightButton.pressed) buttons |= kBtnB;
        if (mi.middleButton && mi.middleButton.pressed) buttons |= kBtnRThumb;

        float dx = g_mouseAccumX.exchange(0.0f, std::memory_order_acq_rel);
        float dy = g_mouseAccumY.exchange(0.0f, std::memory_order_acq_rel);
        float sens = g_mouseSensitivity.load(std::memory_order_relaxed);
        if (sens < 0.05f) sens = 0.05f;
        rx += dx * sens * 0.06f;
        ry += dy * sens * 0.06f;
    }

    outState->buttons      = buttons;
    outState->leftTrigger  = lt;
    outState->rightTrigger = rt;
    outState->thumbLX      = ClampAxisToS16(lx);
    outState->thumbLY      = ClampAxisToS16(ly);
    outState->thumbRX      = ClampAxisToS16(rx);
    outState->thumbRY      = ClampAxisToS16(ry);
    return true;
}

// ============================================================================
// Interactive Generic Controller Button Remapper Modal (12 Xbox Actions)
// ============================================================================
@interface Sonic06GenericMapperOverlayView : UIView {
    UIView *_cardView;
    UILabel *_titleLabel;
    UILabel *_subtitleLabel;
    UILabel *_noCtrlLabel;
    UIScrollView *_gridScroll;
    UIButton *_rowButtons[kGenericMapSlotCount];
    UILabel *_bindingLabels[kGenericMapSlotCount];
    UIButton *_resetButton;
    UIButton *_doneButton;
    NSTimer *_pollTimer;
    UIImpactFeedbackGenerator *_haptic;
    int _listeningAction;
    bool _prevPhysPressed[kGenericMapSlotCount];
}
- (void)closeModal;
@end

@implementation Sonic06GenericMapperOverlayView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (!self) return nil;

    _listeningAction = -1;
    for (int i = 0; i < kGenericMapSlotCount; ++i) _prevPhysPressed[i] = false;
    _haptic = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleMedium];
    [_haptic prepare];

    self.backgroundColor = [UIColor colorWithRed:0.02f green:0.04f blue:0.09f alpha:0.84f];
    self.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;

    _cardView = [[UIView alloc] initWithFrame:CGRectZero];
    _cardView.backgroundColor = [UIColor colorWithRed:0.07f green:0.10f blue:0.17f alpha:0.97f];
    _cardView.layer.cornerRadius = 18.0f;
    _cardView.layer.borderWidth = 1.25f;
    _cardView.layer.borderColor = [UIColor colorWithRed:0.25f green:0.45f blue:0.85f alpha:0.55f].CGColor;
    _cardView.clipsToBounds = YES;
    [self addSubview:_cardView];

    _titleLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    _titleLabel.text = MarathonIOSMapperLocalizedString(@"title");
    _titleLabel.textColor = [UIColor whiteColor];
    _titleLabel.font = [UIFont systemFontOfSize:17.0f weight:UIFontWeightBold];
    [_cardView addSubview:_titleLabel];

    _subtitleLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    _subtitleLabel.text = MarathonIOSMapperLocalizedString(@"subtitle");
    _subtitleLabel.textColor = [UIColor colorWithWhite:0.75f alpha:1.0f];
    _subtitleLabel.font = [UIFont systemFontOfSize:12.0f weight:UIFontWeightMedium];
    _subtitleLabel.numberOfLines = 2;
    [_cardView addSubview:_subtitleLabel];

    _noCtrlLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    _noCtrlLabel.text = MarathonIOSMapperLocalizedString(@"no_ctrl");
    _noCtrlLabel.textColor = [UIColor colorWithRed:0.98f green:0.75f blue:0.14f alpha:1.0f];
    _noCtrlLabel.font = [UIFont systemFontOfSize:11.5f weight:UIFontWeightSemibold];
    _noCtrlLabel.hidden = YES;
    [_cardView addSubview:_noCtrlLabel];

    _gridScroll = [[UIScrollView alloc] initWithFrame:CGRectZero];
    _gridScroll.showsVerticalScrollIndicator = YES;
    [_cardView addSubview:_gridScroll];

    for (int i = 0; i < kGenericMapSlotCount; ++i) {
        UIButton *btn = [UIButton buttonWithType:UIButtonTypeCustom];
        btn.tag = i;
        btn.backgroundColor = [UIColor colorWithWhite:1.0f alpha:0.06f];
        btn.layer.cornerRadius = 10.0f;
        btn.layer.borderWidth = 1.0f;
        btn.layer.borderColor = [UIColor colorWithWhite:1.0f alpha:0.12f].CGColor;
        [btn addTarget:self action:@selector(onTapActionRow:) forControlEvents:UIControlEventTouchUpInside];

        UILabel *badge = [[UILabel alloc] initWithFrame:CGRectMake(8.0f, 6.0f, 54.0f, 24.0f)];
        badge.text = MarathonIOSPhysicalSlotName(i);
        badge.textColor = [UIColor whiteColor];
        badge.textAlignment = NSTextAlignmentCenter;
        badge.font = [UIFont systemFontOfSize:12.0f weight:UIFontWeightHeavy];
        badge.backgroundColor = MarathonIOSActionBadgeColor(i);
        badge.layer.cornerRadius = 7.0f;
        badge.clipsToBounds = YES;
        badge.userInteractionEnabled = NO;
        [btn addSubview:badge];

        UILabel *valLbl = [[UILabel alloc] initWithFrame:CGRectZero];
        valLbl.textAlignment = NSTextAlignmentRight;
        valLbl.font = [UIFont monospacedSystemFontOfSize:12.5f weight:UIFontWeightSemibold];
        valLbl.textColor = [UIColor colorWithWhite:0.92f alpha:1.0f];
        valLbl.userInteractionEnabled = NO;
        [btn addSubview:valLbl];

        _rowButtons[i] = btn;
        _bindingLabels[i] = valLbl;
        [_gridScroll addSubview:btn];
    }

    _resetButton = [UIButton buttonWithType:UIButtonTypeSystem];
    [_resetButton setTitle:MarathonIOSMapperLocalizedString(@"reset") forState:UIControlStateNormal];
    [_resetButton setTitleColor:[UIColor colorWithRed:0.98f green:0.75f blue:0.14f alpha:1.0f] forState:UIControlStateNormal];
    _resetButton.titleLabel.font = [UIFont systemFontOfSize:13.0f weight:UIFontWeightBold];
    _resetButton.backgroundColor = [UIColor colorWithWhite:1.0f alpha:0.08f];
    _resetButton.layer.cornerRadius = 10.0f;
    [_resetButton addTarget:self action:@selector(onTapReset) forControlEvents:UIControlEventTouchUpInside];
    [_cardView addSubview:_resetButton];

    _doneButton = [UIButton buttonWithType:UIButtonTypeSystem];
    [_doneButton setTitle:MarathonIOSMapperLocalizedString(@"done") forState:UIControlStateNormal];
    [_doneButton setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
    _doneButton.titleLabel.font = [UIFont systemFontOfSize:13.5f weight:UIFontWeightBold];
    _doneButton.backgroundColor = [UIColor colorWithRed:0.15f green:0.45f blue:0.95f alpha:1.0f];
    _doneButton.layer.cornerRadius = 10.0f;
    [_doneButton addTarget:self action:@selector(closeModal) forControlEvents:UIControlEventTouchUpInside];
    [_cardView addSubview:_doneButton];

    [self refreshRowLabels];
    [self snapshotCurrentButtons];

    __weak typeof(self) weakSelf = self;
    _pollTimer = [NSTimer scheduledTimerWithTimeInterval:(1.0 / 60.0) repeats:YES block:^(__unused NSTimer *t) {
        [weakSelf pollControllerForBinding];
    }];
    [[NSRunLoop mainRunLoop] addTimer:_pollTimer forMode:NSRunLoopCommonModes];
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    UIEdgeInsets safe = self.safeAreaInsets;
    CGFloat availW = self.bounds.size.width - safe.left - safe.right - 24.0f;
    CGFloat availH = self.bounds.size.height - safe.top - safe.bottom - 20.0f;
    CGFloat cardW = fmin(560.0f, fmax(300.0f, availW));
    CGFloat cardH = fmin(372.0f, fmax(260.0f, availH));
    _cardView.frame = CGRectMake(
        safe.left + (self.bounds.size.width - safe.left - safe.right - cardW) * 0.5f,
        safe.top + (self.bounds.size.height - safe.top - safe.bottom - cardH) * 0.5f,
        cardW, cardH
    );

    const CGFloat pad = 14.0f;
    _titleLabel.frame = CGRectMake(pad, 12.0f, cardW - pad * 2.0f, 22.0f);
    _subtitleLabel.frame = CGRectMake(pad, 35.0f, cardW - pad * 2.0f, 28.0f);

    BOOL hasPad = (GetExtendedGamepads().count > 0);
    _noCtrlLabel.hidden = hasPad;
    CGFloat gridTop = 66.0f;
    if (!hasPad) {
        _noCtrlLabel.frame = CGRectMake(pad, 64.0f, cardW - pad * 2.0f, 18.0f);
        gridTop = 84.0f;
    }

    const CGFloat footerH = 44.0f;
    CGFloat gridH = fmax(80.0f, cardH - gridTop - footerH - 8.0f);
    _gridScroll.frame = CGRectMake(pad, gridTop, cardW - pad * 2.0f, gridH);

    const CGFloat colGap = 10.0f;
    const CGFloat rowGap = 7.0f;
    const CGFloat rowH = 36.0f;
    const CGFloat colW = (_gridScroll.bounds.size.width - colGap) * 0.5f;
    for (int i = 0; i < kGenericMapSlotCount; ++i) {
        int col = i % 2;
        int row = i / 2;
        CGFloat x = col * (colW + colGap);
        CGFloat y = row * (rowH + rowGap);
        _rowButtons[i].frame = CGRectMake(x, y, colW, rowH);
        _bindingLabels[i].frame = CGRectMake(68.0f, 0.0f, colW - 78.0f, rowH);
    }
    _gridScroll.contentSize = CGSizeMake(_gridScroll.bounds.size.width, 6 * (rowH + rowGap));

    CGFloat btnY = cardH - footerH + 4.0f;
    CGFloat resetW = 148.0f;
    CGFloat doneW = 110.0f;
    _resetButton.frame = CGRectMake(pad, btnY, resetW, 34.0f);
    _doneButton.frame = CGRectMake(cardW - pad - doneW, btnY, doneW, 34.0f);
}

- (void)refreshRowLabels {
    NSString *listenStr = MarathonIOSMapperLocalizedString(@"listening");
    NSString *defTag = MarathonIOSMapperLocalizedString(@"default_tag");
    for (int i = 0; i < kGenericMapSlotCount; ++i) {
        int bound = g_genericActionToPhys[i].load(std::memory_order_acquire);
        if (_listeningAction == i) {
            _bindingLabels[i].text = listenStr;
            _bindingLabels[i].textColor = [UIColor colorWithRed:0.98f green:0.75f blue:0.14f alpha:1.0f];
            _rowButtons[i].layer.borderColor = [UIColor colorWithRed:0.98f green:0.75f blue:0.14f alpha:0.95f].CGColor;
            _rowButtons[i].backgroundColor = [UIColor colorWithRed:0.98f green:0.75f blue:0.14f alpha:0.14f];
        } else {
            NSString *physName = MarathonIOSPhysicalSlotName(bound);
            _bindingLabels[i].text = (bound == i)
                ? [NSString stringWithFormat:@"%@ (%@)", physName, defTag]
                : [NSString stringWithFormat:@"→ %@", physName];
            _bindingLabels[i].textColor = (bound == i)
                ? [UIColor colorWithWhite:0.78f alpha:1.0f]
                : [UIColor colorWithRed:0.40f green:0.85f blue:1.0f alpha:1.0f];
            _rowButtons[i].layer.borderColor = [UIColor colorWithWhite:1.0f alpha:0.12f].CGColor;
            _rowButtons[i].backgroundColor = [UIColor colorWithWhite:1.0f alpha:0.06f];
        }
    }
}

- (void)snapshotCurrentButtons {
    GCController *ctrl = SelectGCControllerForPlayer(0) ?: GetExtendedGamepads().firstObject;
    if (!ctrl || !ctrl.extendedGamepad) {
        for (int i = 0; i < kGenericMapSlotCount; ++i) _prevPhysPressed[i] = false;
        return;
    }
    float dummy[kGenericMapSlotCount] = {};
    SampleGCPhysicalSlots(ctrl.extendedGamepad, _prevPhysPressed, dummy);
}

- (void)onTapActionRow:(UIButton *)sender {
    int idx = static_cast<int>(sender.tag);
    if (idx < 0 || idx >= kGenericMapSlotCount) return;
    _listeningAction = (_listeningAction == idx) ? -1 : idx;
    [self snapshotCurrentButtons];
    [_haptic impactOccurred];
    [self refreshRowLabels];
}

- (void)onTapReset {
    MarathonIOS_ResetGenericButtonMap();
    _listeningAction = -1;
    [_haptic impactOccurred];
    [self refreshRowLabels];
}

- (void)pollControllerForBinding {
    GCController *ctrl = SelectGCControllerForPlayer(0) ?: GetExtendedGamepads().firstObject;
    BOOL hasPad = (ctrl != nil && ctrl.extendedGamepad != nil);
    if (_noCtrlLabel.hidden != hasPad) {
        [self setNeedsLayout];
    }
    if (!hasPad || _listeningAction < 0) return;

    bool curr[kGenericMapSlotCount] = {};
    float analog[kGenericMapSlotCount] = {};
    SampleGCPhysicalSlots(ctrl.extendedGamepad, curr, analog);

    for (int p = 0; p < kGenericMapSlotCount; ++p) {
        if (curr[p] && !_prevPhysPressed[p]) {
            g_genericActionToPhys[_listeningAction].store(p, std::memory_order_release);
            MarathonIOS_SaveGenericButtonMap();
            _listeningAction = -1;
            [_haptic impactOccurred];
            [self refreshRowLabels];
            break;
        }
    }
    for (int p = 0; p < kGenericMapSlotCount; ++p) _prevPhysPressed[p] = curr[p];
}

- (void)closeModal {
    [_pollTimer invalidate];
    _pollTimer = nil;
    g_genericMapperOpen.store(false, std::memory_order_release);
    if (g_genericMapperView == self) {
        g_genericMapperView = nil;
    }
    [self removeFromSuperview];
    if (g_overlayView) {
        [g_overlayView applyInputDeviceVisibility];
    }
}

- (void)dealloc {
    [_pollTimer invalidate];
    _pollTimer = nil;
}

@end

// ============================================================================
// Sonic '06 Styled Unified Wireless TV Cast Picker Modal (v1.1.0)
// Matches exact Sonic '06 Cloud Save Conflict / MessageWindow frame & palette.
// Supports Touch taps + Gamepad D-Pad/A/B navigation; mDNS runs ONLY while open.
// ============================================================================
static NSString *KronosCastLocalizedString(NSString *key) {
    NSString *lang = [NSLocale preferredLanguages].firstObject.lowercaseString ?: @"en";
    if ([lang hasPrefix:@"it"]) {
        static NSDictionary<NSString *, NSString *> *it = nil;
        static dispatch_once_t once;
        dispatch_once(&once, ^{
            it = @{
                @"title": @"TRASMISSIONE TV WIRELESS",
                @"subtitle": @"Seleziona la TV o il ricevitore sulla rete Wi-Fi locale.",
                @"scanning": @"Ricerca sulla rete locale...",
                @"empty": @"Nessuna TV trovata ancora. Assicurati che iPhone e Chromecast siano sullo stesso Wi-Fi.",
                @"connecting": @"Connessione in corso...",
                @"launching": @"Avvio ricevitore...",
                @"negotiating": @"Negoziazione flusso video...",
                @"streaming": @"Trasmissione attiva su %@",
                @"disconnect": @"Disconnetti",
                @"refresh": @"Aggiorna",
                @"close": @"Chiudi",
                @"resolving": @"Risoluzione..."
            };
        });
        return it[key] ?: key;
    } else if ([lang hasPrefix:@"ja"]) {
        static NSDictionary<NSString *, NSString *> *ja = nil;
        static dispatch_once_t once;
        dispatch_once(&once, ^{
            ja = @{
                @"title": @"ワイヤレスTVキャスト",
                @"subtitle": @"同じWi-Fiネットワーク上のTV/レシーバーを選択してください。",
                @"scanning": @"ローカルネットワークを検索中...",
                @"empty": @"TVがまだ見つかりません。iPhoneとChromecastが同じWi-Fiに接続されているか確認してください。",
                @"connecting": @"接続中...",
                @"launching": @"レシーバーを起動中...",
                @"negotiating": @"ストリーム接続中...",
                @"streaming": @"%@ へ配信中",
                @"disconnect": @"切断",
                @"refresh": @"再検索",
                @"close": @"閉じる",
                @"resolving": @"アドレス取得中..."
            };
        });
        return ja[key] ?: key;
    } else if ([lang hasPrefix:@"de"]) {
        static NSDictionary<NSString *, NSString *> *de = nil;
        static dispatch_once_t once;
        dispatch_once(&once, ^{
            de = @{
                @"title": @"DRAHTLOSES TV-CASTING",
                @"subtitle": @"Wähle deinen Fernseher oder Empfänger im lokalen WLAN.",
                @"scanning": @"Suche im lokalen Netzwerk...",
                @"empty": @"Noch kein TV gefunden. Prüfe, ob iPhone und Chromecast im selben WLAN sind.",
                @"connecting": @"Verbinden...",
                @"launching": @"Empfänger wird gestartet...",
                @"negotiating": @"Videostream wird ausgehandelt...",
                @"streaming": @"Streamt auf %@",
                @"disconnect": @"Trennen",
                @"refresh": @"Aktualisieren",
                @"close": @"Schließen",
                @"resolving": @"Adresse wird ermittelt..."
            };
        });
        return de[key] ?: key;
    } else if ([lang hasPrefix:@"fr"]) {
        static NSDictionary<NSString *, NSString *> *fr = nil;
        static dispatch_once_t once;
        dispatch_once(&once, ^{
            fr = @{
                @"title": @"DIFFUSION TV SANS FIL",
                @"subtitle": @"Sélectionnez votre TV ou récepteur sur le réseau Wi-Fi local.",
                @"scanning": @"Recherche sur le réseau local...",
                @"empty": @"Aucune TV détectée. Vérifiez que l'iPhone et le Chromecast partagent le même Wi-Fi.",
                @"connecting": @"Connexion...",
                @"launching": @"Lancement du récepteur...",
                @"negotiating": @"Négociation du flux...",
                @"streaming": @"Diffusion vers %@",
                @"disconnect": @"Déconnecter",
                @"refresh": @"Actualiser",
                @"close": @"Fermer",
                @"resolving": @"Résolution..."
            };
        });
        return fr[key] ?: key;
    } else if ([lang hasPrefix:@"es"]) {
        static NSDictionary<NSString *, NSString *> *es = nil;
        static dispatch_once_t once;
        dispatch_once(&once, ^{
            es = @{
                @"title": @"TRANSMISIÓN TV INALÁMBRICA",
                @"subtitle": @"Selecciona tu TV o receptor en la red Wi-Fi local.",
                @"scanning": @"Buscando en la red local...",
                @"empty": @"Aún no se encontraron TVs. Asegúrate de que el iPhone y el Chromecast usen el mismo Wi-Fi.",
                @"connecting": @"Conectando...",
                @"launching": @"Iniciando receptor...",
                @"negotiating": @"Negociando transmisión...",
                @"streaming": @"Transmitiendo en %@",
                @"disconnect": @"Desconectar",
                @"refresh": @"Actualizar",
                @"close": @"Cerrar",
                @"resolving": @"Resolviendo..."
            };
        });
        return es[key] ?: key;
    }
    static NSDictionary<NSString *, NSString *> *en = nil;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        en = @{
            @"title": @"WIRELESS TV CAST",
            @"subtitle": @"Select a TV or receiver on your local Wi-Fi network.",
            @"scanning": @"Scanning local network...",
            @"empty": @"No TVs found yet. Ensure your iPhone and Chromecast are on the same Wi-Fi.",
            @"connecting": @"Connecting...",
            @"launching": @"Launching Receiver...",
            @"negotiating": @"Negotiating Stream...",
            @"streaming": @"Streaming to %@",
            @"disconnect": @"Disconnect",
            @"refresh": @"Refresh",
            @"close": @"Close",
            @"resolving": @"Resolving..."
        };
    });
    return en[key] ?: key;
}

@interface Sonic06CastScrollView : UIScrollView
@end

@implementation Sonic06CastScrollView
- (BOOL)touchesShouldCancelInContentView:(UIView *)view {
    (void)view;
    return YES;
}
@end

@interface Sonic06WirelessCastModalView : UIView {
    UIButton *_backdropButton;
    UIView *_outerFrame;
    UIView *_innerCard;
    CAGradientLayer *_cardGradient;
    UIView *_goldAccentBar;
    UILabel *_titleLabel;
    UILabel *_betaLabel;
    UIButton *_topCloseButton;
    UILabel *_subtitleLabel;
    UIView *_statusBar;
    UIActivityIndicatorView *_spinner;
    UIView *_liveDot;
    UILabel *_statusLabel;
    Sonic06CastScrollView *_listScroll;
    UILabel *_emptyLabel;
    UIButton *_primaryActionButton;
    UIButton *_closeButton;
    NSTimer *_pollTimer;
    UIImpactFeedbackGenerator *_haptic;
    NSMutableArray<UIButton *> *_deviceRows;
    KronosCastDeviceInfo _devices[16];
    int _deviceCount;
    int _selectedIndex;
    int _lastRenderedState;
    NSString *_lastRenderedDeviceSig;
    BOOL _prevUp;
    BOOL _prevDown;
    BOOL _prevA;
    BOOL _prevB;
}
- (void)refreshStateAndDeviceList;
- (void)closeModal;
@end

static void KronosCastGlobalStateChanged(int state, const char* deviceName) {
    NSString *nameStr = (deviceName && deviceName[0] != '\0') ? [NSString stringWithUTF8String:deviceName] : @"TV";
    if (g_overlayView) {
        if (state == KRONOS_CAST_STATE_STREAMING) {
            [g_overlayView setWirelessCastTVModeActive:YES deviceName:nameStr];
        } else if (state == KRONOS_CAST_STATE_IDLE || state == KRONOS_CAST_STATE_ERROR) {
            [g_overlayView setWirelessCastTVModeActive:NO deviceName:nil];
        }
    }
    if (g_wirelessCastModalView && [g_wirelessCastModalView isKindOfClass:[Sonic06WirelessCastModalView class]]) {
        [(Sonic06WirelessCastModalView *)g_wirelessCastModalView refreshStateAndDeviceList];
    }
}

@implementation Sonic06WirelessCastModalView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (!self) return nil;

    _deviceRows = [[NSMutableArray alloc] init];
    _deviceCount = 0;
    _selectedIndex = 0;
    _lastRenderedState = -1;
    _haptic = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleMedium];
    [_haptic prepare];

    // Dimmed midnight backdrop matching Sonic '06 MessageWindow / Cloud Save Conflict modal
    self.backgroundColor = [UIColor colorWithRed:0.01f green:0.03f blue:0.08f alpha:0.86f];
    self.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.userInteractionEnabled = YES;
    self.multipleTouchEnabled = NO;
    self.exclusiveTouch = NO;

    // Dedicated full-screen backdrop UIButton behind the Sonic '06 dialog box for clean tap-outside dismiss
    _backdropButton = [UIButton buttonWithType:UIButtonTypeCustom];
    _backdropButton.backgroundColor = [UIColor clearColor];
    _backdropButton.userInteractionEnabled = YES;
    _backdropButton.accessibilityLabel = KronosCastLocalizedString(@"close");
    [_backdropButton addTarget:self action:@selector(onTapBackdrop) forControlEvents:UIControlEventTouchUpInside];
    [self addSubview:_backdropButton];

    // Outer metallic silver-blue Sonic '06 window frame
    _outerFrame = [[UIView alloc] initWithFrame:CGRectZero];
    _outerFrame.backgroundColor = [UIColor colorWithRed:0.04f green:0.09f blue:0.20f alpha:0.98f];
    _outerFrame.userInteractionEnabled = YES;
    _outerFrame.layer.cornerRadius = 12.0f;
    _outerFrame.layer.borderWidth = 2.0f;
    _outerFrame.layer.borderColor = [UIColor colorWithRed:0.42f green:0.72f blue:1.0f alpha:0.88f].CGColor;
    _outerFrame.layer.shadowColor = [UIColor colorWithRed:0.0f green:0.35f blue:0.95f alpha:0.55f].CGColor;
    _outerFrame.layer.shadowRadius = 18.0f;
    _outerFrame.layer.shadowOpacity = 0.75f;
    _outerFrame.layer.shadowOffset = CGSizeZero;
    [self addSubview:_outerFrame];

    // Inner framed Sonic '06 midnight-navy panel with fine cyan inner bevel
    _innerCard = [[UIView alloc] initWithFrame:CGRectZero];
    _innerCard.userInteractionEnabled = YES;
    _innerCard.layer.cornerRadius = 9.0f;
    _innerCard.layer.borderWidth = 1.0f;
    _innerCard.layer.borderColor = [UIColor colorWithRed:0.20f green:0.55f blue:0.95f alpha:0.48f].CGColor;
    _innerCard.clipsToBounds = YES;
    [_outerFrame addSubview:_innerCard];

    _cardGradient = [CAGradientLayer layer];
    _cardGradient.colors = @[
        (id)[UIColor colorWithRed:0.05f green:0.12f blue:0.27f alpha:0.98f].CGColor,
        (id)[UIColor colorWithRed:0.03f green:0.07f blue:0.17f alpha:0.99f].CGColor
    ];
    _cardGradient.startPoint = CGPointMake(0.5, 0.0);
    _cardGradient.endPoint = CGPointMake(0.5, 1.0);
    [_innerCard.layer insertSublayer:_cardGradient atIndex:0];

    // Iconic Sonic '06 gold-amber header accent strip
    _goldAccentBar = [[UIView alloc] initWithFrame:CGRectZero];
    _goldAccentBar.backgroundColor = [UIColor colorWithRed:0.96f green:0.73f blue:0.18f alpha:1.0f];
    _goldAccentBar.userInteractionEnabled = NO;
    [_innerCard addSubview:_goldAccentBar];

    _titleLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    _titleLabel.text = KronosCastLocalizedString(@"title");
    _titleLabel.textColor = [UIColor whiteColor];
    _titleLabel.font = [UIFont systemFontOfSize:16.5f weight:UIFontWeightHeavy];
    _titleLabel.userInteractionEnabled = NO;
    [_innerCard addSubview:_titleLabel];

    _betaLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    _betaLabel.text = @"BETA";
    _betaLabel.textColor = [UIColor colorWithRed:0.98f green:0.80f blue:0.24f alpha:1.0f];
    _betaLabel.font = [UIFont monospacedSystemFontOfSize:10.0f weight:UIFontWeightBold];
    _betaLabel.textAlignment = NSTextAlignmentCenter;
    _betaLabel.layer.borderWidth = 1.0f;
    _betaLabel.layer.borderColor = [UIColor colorWithRed:0.96f green:0.73f blue:0.18f alpha:0.75f].CGColor;
    _betaLabel.layer.cornerRadius = 4.0f;
    _betaLabel.userInteractionEnabled = NO;
    [_innerCard addSubview:_betaLabel];

    // Top-right always-enabled ✕ dismiss button
    _topCloseButton = [UIButton buttonWithType:UIButtonTypeCustom];
    [_topCloseButton setTitle:@"✕" forState:UIControlStateNormal];
    [_topCloseButton setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
    [_topCloseButton setTitleColor:[UIColor colorWithRed:0.98f green:0.80f blue:0.24f alpha:1.0f] forState:UIControlStateHighlighted];
    _topCloseButton.titleLabel.font = [UIFont systemFontOfSize:17.0f weight:UIFontWeightBold];
    _topCloseButton.backgroundColor = [UIColor colorWithRed:0.10f green:0.22f blue:0.46f alpha:0.92f];
    _topCloseButton.layer.cornerRadius = 8.0f;
    _topCloseButton.layer.borderWidth = 1.2f;
    _topCloseButton.layer.borderColor = [UIColor colorWithRed:0.45f green:0.75f blue:1.0f alpha:0.65f].CGColor;
    _topCloseButton.userInteractionEnabled = YES;
    _topCloseButton.enabled = YES;
    [_topCloseButton addTarget:self action:@selector(onTapCloseButton) forControlEvents:UIControlEventTouchUpInside];
    [_topCloseButton addTarget:self action:@selector(onActionBtnTouchDown:) forControlEvents:(UIControlEventTouchDown | UIControlEventTouchDragEnter)];
    [_topCloseButton addTarget:self action:@selector(onActionBtnTouchUp:) forControlEvents:(UIControlEventTouchUpInside | UIControlEventTouchUpOutside | UIControlEventTouchCancel | UIControlEventTouchDragExit)];
    [_innerCard addSubview:_topCloseButton];

    _subtitleLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    _subtitleLabel.text = KronosCastLocalizedString(@"subtitle");
    _subtitleLabel.textColor = [UIColor colorWithRed:0.75f green:0.85f blue:0.98f alpha:0.88f];
    _subtitleLabel.font = [UIFont systemFontOfSize:12.0f weight:UIFontWeightMedium];
    _subtitleLabel.numberOfLines = 1;
    _subtitleLabel.userInteractionEnabled = NO;
    [_innerCard addSubview:_subtitleLabel];

    _statusBar = [[UIView alloc] initWithFrame:CGRectZero];
    _statusBar.backgroundColor = [UIColor colorWithRed:0.08f green:0.18f blue:0.38f alpha:0.72f];
    _statusBar.layer.cornerRadius = 6.0f;
    _statusBar.layer.borderWidth = 1.0f;
    _statusBar.layer.borderColor = [UIColor colorWithRed:0.30f green:0.60f blue:1.0f alpha:0.38f].CGColor;
    _statusBar.userInteractionEnabled = NO;
    [_innerCard addSubview:_statusBar];

    _spinner = [[UIActivityIndicatorView alloc] initWithActivityIndicatorStyle:UIActivityIndicatorViewStyleMedium];
    _spinner.color = [UIColor colorWithRed:0.45f green:0.82f blue:1.0f alpha:1.0f];
    _spinner.transform = CGAffineTransformMakeScale(0.82f, 0.82f);
    [_statusBar addSubview:_spinner];

    _liveDot = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 9.0f, 9.0f)];
    _liveDot.layer.cornerRadius = 4.5f;
    _liveDot.backgroundColor = [UIColor colorWithRed:0.18f green:0.92f blue:0.55f alpha:1.0f];
    _liveDot.hidden = YES;
    [_statusBar addSubview:_liveDot];

    _statusLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    _statusLabel.textColor = [UIColor colorWithRed:0.88f green:0.95f blue:1.0f alpha:1.0f];
    _statusLabel.font = [UIFont systemFontOfSize:12.5f weight:UIFontWeightSemibold];
    [_statusBar addSubview:_statusLabel];

    _listScroll = [[Sonic06CastScrollView alloc] initWithFrame:CGRectZero];
    _listScroll.showsVerticalScrollIndicator = YES;
    _listScroll.delaysContentTouches = NO;
    _listScroll.canCancelContentTouches = YES;
    _listScroll.alwaysBounceVertical = NO;
    _listScroll.userInteractionEnabled = YES;
    [_innerCard addSubview:_listScroll];

    _emptyLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    _emptyLabel.text = KronosCastLocalizedString(@"empty");
    _emptyLabel.textColor = [UIColor colorWithRed:0.66f green:0.78f blue:0.94f alpha:0.80f];
    _emptyLabel.font = [UIFont systemFontOfSize:12.5f weight:UIFontWeightMedium];
    _emptyLabel.textAlignment = NSTextAlignmentCenter;
    _emptyLabel.numberOfLines = 3;
    _emptyLabel.userInteractionEnabled = NO;
    [_listScroll addSubview:_emptyLabel];

    _primaryActionButton = [UIButton buttonWithType:UIButtonTypeCustom];
    _primaryActionButton.titleLabel.font = [UIFont systemFontOfSize:14.0f weight:UIFontWeightBold];
    _primaryActionButton.layer.cornerRadius = 8.0f;
    _primaryActionButton.layer.borderWidth = 1.35f;
    _primaryActionButton.userInteractionEnabled = YES;
    _primaryActionButton.enabled = YES;
    [_primaryActionButton addTarget:self action:@selector(onTapPrimaryAction) forControlEvents:UIControlEventTouchUpInside];
    [_primaryActionButton addTarget:self action:@selector(onActionBtnTouchDown:) forControlEvents:(UIControlEventTouchDown | UIControlEventTouchDragEnter)];
    [_primaryActionButton addTarget:self action:@selector(onActionBtnTouchUp:) forControlEvents:(UIControlEventTouchUpInside | UIControlEventTouchUpOutside | UIControlEventTouchCancel | UIControlEventTouchDragExit)];
    [_innerCard addSubview:_primaryActionButton];

    _closeButton = [UIButton buttonWithType:UIButtonTypeCustom];
    NSString *closeTitle = [NSString stringWithFormat:@"✕  %@", KronosCastLocalizedString(@"close")];
    [_closeButton setTitle:closeTitle forState:UIControlStateNormal];
    [_closeButton setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
    _closeButton.titleLabel.font = [UIFont systemFontOfSize:14.0f weight:UIFontWeightBold];
    _closeButton.backgroundColor = [UIColor colorWithRed:0.12f green:0.32f blue:0.68f alpha:0.96f];
    _closeButton.layer.cornerRadius = 8.0f;
    _closeButton.layer.borderWidth = 1.35f;
    _closeButton.layer.borderColor = [UIColor colorWithRed:0.45f green:0.75f blue:1.0f alpha:0.78f].CGColor;
    _closeButton.userInteractionEnabled = YES;
    _closeButton.enabled = YES;
    [_closeButton addTarget:self action:@selector(onTapCloseButton) forControlEvents:UIControlEventTouchUpInside];
    [_closeButton addTarget:self action:@selector(onActionBtnTouchDown:) forControlEvents:(UIControlEventTouchDown | UIControlEventTouchDragEnter)];
    [_closeButton addTarget:self action:@selector(onActionBtnTouchUp:) forControlEvents:(UIControlEventTouchUpInside | UIControlEventTouchUpOutside | UIControlEventTouchCancel | UIControlEventTouchDragExit)];
    [_innerCard addSubview:_closeButton];

    // Start mDNS discovery ONLY when this modal is open
    KronosCastStartDiscovery();
    [self refreshStateAndDeviceList];

    __weak typeof(self) weakSelf = self;
    _pollTimer = [NSTimer scheduledTimerWithTimeInterval:(1.0 / 15.0) repeats:YES block:^(__unused NSTimer *t) {
        [weakSelf onPollTick];
    }];
    [[NSRunLoop mainRunLoop] addTimer:_pollTimer forMode:NSRunLoopCommonModes];
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    _backdropButton.frame = self.bounds;

    UIEdgeInsets safe = self.safeAreaInsets;
    CGFloat availW = self.bounds.size.width - safe.left - safe.right - 24.0f;
    CGFloat availH = self.bounds.size.height - safe.top - safe.bottom - 16.0f;
    CGFloat cardW = fmin(540.0f, fmax(308.0f, availW));
    CGFloat cardH = fmin(352.0f, fmax(264.0f, availH));

    _outerFrame.frame = CGRectMake(
        safe.left + (self.bounds.size.width - safe.left - safe.right - cardW) * 0.5f,
        safe.top + (self.bounds.size.height - safe.top - safe.bottom - cardH) * 0.5f,
        cardW, cardH);
    _innerCard.frame = CGRectInset(_outerFrame.bounds, 4.0f, 4.0f);
    _cardGradient.frame = _innerCard.bounds;

    const CGFloat w = _innerCard.bounds.size.width;
    const CGFloat h = _innerCard.bounds.size.height;
    const CGFloat pad = 14.0f;

    _goldAccentBar.frame = CGRectMake(0.0f, 0.0f, w, 3.0f);
    _topCloseButton.frame = CGRectMake(w - pad - 38.0f, 9.0f, 38.0f, 34.0f);
    _betaLabel.frame = CGRectMake(CGRectGetMinX(_topCloseButton.frame) - 54.0f, 15.0f, 46.0f, 18.0f);
    _titleLabel.frame = CGRectMake(pad, 11.0f, CGRectGetMinX(_betaLabel.frame) - pad - 8.0f, 22.0f);
    _subtitleLabel.frame = CGRectMake(pad, 34.0f, CGRectGetMinX(_topCloseButton.frame) - pad - 8.0f, 17.0f);

    _statusBar.frame = CGRectMake(pad, 56.0f, w - pad * 2.0f, 30.0f);
    _spinner.center = CGPointMake(16.0f, 15.0f);
    _liveDot.center = CGPointMake(16.0f, 15.0f);
    _statusLabel.frame = CGRectMake(32.0f, 0.0f, _statusBar.bounds.size.width - 40.0f, 30.0f);

    const CGFloat footerH = 44.0f;
    const CGFloat footerY = h - footerH - 12.0f;
    const CGFloat listTop = 94.0f;
    const CGFloat listH = fmax(76.0f, footerY - listTop - 10.0f);
    _listScroll.frame = CGRectMake(pad, listTop, w - pad * 2.0f, listH);
    _emptyLabel.frame = CGRectMake(12.0f, (listH - 54.0f) * 0.5f, _listScroll.bounds.size.width - 24.0f, 54.0f);

    [self layoutDeviceRows];

    const CGFloat btnGap = 12.0f;
    const CGFloat btnW = (w - pad * 2.0f - btnGap) * 0.5f;
    _primaryActionButton.frame = CGRectMake(pad, footerY, btnW, footerH);
    _closeButton.frame = CGRectMake(pad + btnW + btnGap, footerY, btnW, footerH);
}

- (void)layoutDeviceRows {
    const CGFloat rowW = _listScroll.bounds.size.width;
    const CGFloat rowH = 54.0f;
    const CGFloat gap = 8.0f;
    for (NSUInteger i = 0; i < _deviceRows.count; ++i) {
        UIButton *row = _deviceRows[i];
        row.frame = CGRectMake(0.0f, i * (rowH + gap), rowW, rowH);
        UILabel *nameLbl = [row viewWithTag:101];
        UILabel *badgeLbl = [row viewWithTag:102];
        UILabel *detailLbl = [row viewWithTag:103];
        if (badgeLbl) badgeLbl.frame = CGRectMake(rowW - 70.0f, (rowH - 24.0f) * 0.5f, 58.0f, 24.0f);
        if (nameLbl) nameLbl.frame = CGRectMake(14.0f, 7.0f, rowW - 94.0f, 21.0f);
        if (detailLbl) detailLbl.frame = CGRectMake(14.0f, 29.0f, rowW - 94.0f, 17.0f);
    }
    CGFloat contentH = (_deviceRows.count > 0)
        ? (_deviceRows.count * (rowH + gap) - gap)
        : _listScroll.bounds.size.height;
    _listScroll.contentSize = CGSizeMake(rowW, fmax(contentH, _listScroll.bounds.size.height));
}

- (void)onActionBtnTouchDown:(UIButton *)sender {
    sender.alpha = 0.72f;
    sender.transform = CGAffineTransformMakeScale(0.975f, 0.975f);
}

- (void)onActionBtnTouchUp:(UIButton *)sender {
    sender.alpha = 1.0f;
    sender.transform = CGAffineTransformIdentity;
}

- (void)onRowTouchDown:(UIButton *)sender {
    sender.alpha = 0.82f;
    sender.transform = CGAffineTransformMakeScale(0.985f, 0.985f);
    sender.layer.borderColor = [UIColor colorWithRed:0.98f green:0.84f blue:0.28f alpha:1.0f].CGColor;
}

- (void)onRowTouchUp:(UIButton *)sender {
    sender.alpha = 1.0f;
    sender.transform = CGAffineTransformIdentity;
}

- (BOOL)isAnyDeviceRowTracking {
    for (UIButton *row in _deviceRows) {
        if (row.isTracking || row.isHighlighted) {
            return YES;
        }
    }
    return NO;
}

- (void)refreshStateAndDeviceList {
    KronosCastStatusSnapshot snap{};
    KronosCastGetStatusSnapshot(&snap);

    _deviceCount = KronosCastGetDiscoveredDevices(_devices, 16);
    if (_deviceCount > 0 && _selectedIndex >= _deviceCount) {
        _selectedIndex = _deviceCount - 1;
    }

    // Update live status strip
    const BOOL isBusy = (snap.state == KRONOS_CAST_STATE_CONNECTING ||
                         snap.state == KRONOS_CAST_STATE_LAUNCHING ||
                         snap.state == KRONOS_CAST_STATE_NEGOTIATING);
    const BOOL isActive = isBusy || (snap.state == KRONOS_CAST_STATE_STREAMING);

    if (snap.state == KRONOS_CAST_STATE_STREAMING) {
        [_spinner stopAnimating];
        _spinner.hidden = YES;
        _liveDot.hidden = NO;
        _liveDot.backgroundColor = [UIColor colorWithRed:0.18f green:0.94f blue:0.55f alpha:1.0f];
        NSString *devName = snap.activeDeviceName[0] ? [NSString stringWithUTF8String:snap.activeDeviceName] : @"TV";
        _statusLabel.text = [NSString stringWithFormat:KronosCastLocalizedString(@"streaming"), devName];
        _statusLabel.textColor = [UIColor colorWithRed:0.42f green:1.0f blue:0.70f alpha:1.0f];
    } else if (snap.state == KRONOS_CAST_STATE_CONNECTING) {
        _liveDot.hidden = YES;
        _spinner.hidden = NO;
        [_spinner startAnimating];
        _statusLabel.text = KronosCastLocalizedString(@"connecting");
        _statusLabel.textColor = [UIColor colorWithRed:0.98f green:0.84f blue:0.35f alpha:1.0f];
    } else if (snap.state == KRONOS_CAST_STATE_LAUNCHING) {
        _liveDot.hidden = YES;
        _spinner.hidden = NO;
        [_spinner startAnimating];
        _statusLabel.text = KronosCastLocalizedString(@"launching");
        _statusLabel.textColor = [UIColor colorWithRed:0.98f green:0.84f blue:0.35f alpha:1.0f];
    } else if (snap.state == KRONOS_CAST_STATE_NEGOTIATING) {
        _liveDot.hidden = YES;
        _spinner.hidden = NO;
        [_spinner startAnimating];
        _statusLabel.text = KronosCastLocalizedString(@"negotiating");
        _statusLabel.textColor = [UIColor colorWithRed:0.55f green:0.88f blue:1.0f alpha:1.0f];
    } else if (snap.state == KRONOS_CAST_STATE_ERROR) {
        [_spinner stopAnimating];
        _spinner.hidden = YES;
        _liveDot.hidden = NO;
        _liveDot.backgroundColor = [UIColor colorWithRed:1.0f green:0.32f blue:0.32f alpha:1.0f];
        _statusLabel.text = snap.errorMessage[0] ? [NSString stringWithUTF8String:snap.errorMessage] : @"Cast error";
        _statusLabel.textColor = [UIColor colorWithRed:1.0f green:0.62f blue:0.58f alpha:1.0f];
    } else {
        _liveDot.hidden = YES;
        _spinner.hidden = NO;
        [_spinner startAnimating];
        _statusLabel.text = KronosCastLocalizedString(@"scanning");
        _statusLabel.textColor = [UIColor colorWithRed:0.85f green:0.93f blue:1.0f alpha:1.0f];
    }

    // Close controls are ALWAYS enabled so the user can never be trapped
    _closeButton.enabled = YES;
    _topCloseButton.enabled = YES;

    // Primary button switches cleanly between Disconnect (when active) and Refresh (when idle)
    if (isActive) {
        [_primaryActionButton setTitle:KronosCastLocalizedString(@"disconnect") forState:UIControlStateNormal];
        [_primaryActionButton setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
        _primaryActionButton.backgroundColor = [UIColor colorWithRed:0.74f green:0.14f blue:0.18f alpha:0.96f];
        _primaryActionButton.layer.borderColor = [UIColor colorWithRed:1.0f green:0.52f blue:0.48f alpha:0.85f].CGColor;
    } else {
        [_primaryActionButton setTitle:KronosCastLocalizedString(@"refresh") forState:UIControlStateNormal];
        [_primaryActionButton setTitleColor:[UIColor colorWithRed:0.98f green:0.82f blue:0.28f alpha:1.0f] forState:UIControlStateNormal];
        _primaryActionButton.backgroundColor = [UIColor colorWithRed:0.08f green:0.16f blue:0.32f alpha:0.95f];
        _primaryActionButton.layer.borderColor = [UIColor colorWithRed:0.96f green:0.73f blue:0.18f alpha:0.65f].CGColor;
    }

    // Never tear down and rebuild device row buttons while a finger is actively pressing one
    if ([self isAnyDeviceRowTracking]) {
        return;
    }

    // Rebuild device rows only when discovered list or highlight/active state actually changes
    NSMutableString *sig = [NSMutableString stringWithFormat:@"%d|%d|%s|", snap.state, _selectedIndex, snap.activeDeviceId];
    for (int i = 0; i < _deviceCount; ++i) {
        [sig appendFormat:@"%s:%s:%s:%u:%d;", _devices[i].id, _devices[i].name, _devices[i].ip, (unsigned)_devices[i].port, _devices[i].resolved ? 1 : 0];
    }
    if (_lastRenderedDeviceSig && [_lastRenderedDeviceSig isEqualToString:sig]) {
        return;
    }
    _lastRenderedDeviceSig = [sig copy];
    _lastRenderedState = snap.state;

    for (UIButton *oldBtn in _deviceRows) {
        [oldBtn removeFromSuperview];
    }
    [_deviceRows removeAllObjects];

    _emptyLabel.hidden = (_deviceCount > 0);
    for (int i = 0; i < _deviceCount; ++i) {
        const KronosCastDeviceInfo& d = _devices[i];
        const BOOL isCurrent = (snap.activeDeviceId[0] != '\0' && std::strcmp(snap.activeDeviceId, d.id) == 0 && isActive);
        const BOOL isFocused = (i == _selectedIndex);

        UIButton *row = [UIButton buttonWithType:UIButtonTypeCustom];
        row.tag = i;
        row.userInteractionEnabled = YES;
        row.enabled = YES;
        row.layer.cornerRadius = 8.0f;
        row.layer.borderWidth = isCurrent ? 1.8f : (isFocused ? 1.4f : 1.1f);
        if (isCurrent) {
            row.backgroundColor = [UIColor colorWithRed:0.08f green:0.34f blue:0.28f alpha:0.90f];
            row.layer.borderColor = [UIColor colorWithRed:0.25f green:0.95f blue:0.62f alpha:0.92f].CGColor;
        } else if (isFocused) {
            row.backgroundColor = [UIColor colorWithRed:0.12f green:0.28f blue:0.56f alpha:0.94f];
            row.layer.borderColor = [UIColor colorWithRed:0.96f green:0.75f blue:0.20f alpha:0.92f].CGColor;
        } else {
            row.backgroundColor = [UIColor colorWithRed:0.07f green:0.15f blue:0.31f alpha:0.84f];
            row.layer.borderColor = [UIColor colorWithRed:0.30f green:0.55f blue:0.90f alpha:0.42f].CGColor;
        }
        [row addTarget:self action:@selector(onTapDeviceRow:) forControlEvents:UIControlEventTouchUpInside];
        [row addTarget:self action:@selector(onRowTouchDown:) forControlEvents:(UIControlEventTouchDown | UIControlEventTouchDragEnter)];
        [row addTarget:self action:@selector(onRowTouchUp:) forControlEvents:(UIControlEventTouchUpInside | UIControlEventTouchUpOutside | UIControlEventTouchCancel | UIControlEventTouchDragExit)];

        UILabel *nameLbl = [[UILabel alloc] initWithFrame:CGRectZero];
        nameLbl.tag = 101;
        nameLbl.text = [NSString stringWithUTF8String:d.name];
        nameLbl.textColor = d.resolved ? [UIColor whiteColor] : [UIColor colorWithWhite:0.78f alpha:0.88f];
        nameLbl.font = [UIFont systemFontOfSize:14.5f weight:UIFontWeightBold];
        nameLbl.userInteractionEnabled = NO;
        [row addSubview:nameLbl];

        UILabel *detailLbl = [[UILabel alloc] initWithFrame:CGRectZero];
        detailLbl.tag = 103;
        if (d.resolved && d.ip[0] != '\0') {
            detailLbl.text = [NSString stringWithFormat:@"%s:%u", d.ip, (unsigned)(d.port ? d.port : 8009u)];
            detailLbl.textColor = isCurrent
                ? [UIColor colorWithRed:0.55f green:1.0f blue:0.78f alpha:0.95f]
                : [UIColor colorWithRed:0.68f green:0.84f blue:1.0f alpha:0.86f];
        } else {
            detailLbl.text = KronosCastLocalizedString(@"resolving");
            detailLbl.textColor = [UIColor colorWithRed:0.95f green:0.82f blue:0.42f alpha:0.88f];
        }
        detailLbl.font = [UIFont monospacedSystemFontOfSize:11.5f weight:UIFontWeightMedium];
        detailLbl.userInteractionEnabled = NO;
        [row addSubview:detailLbl];

        UILabel *badgeLbl = [[UILabel alloc] initWithFrame:CGRectZero];
        badgeLbl.tag = 102;
        badgeLbl.text = [NSString stringWithUTF8String:d.badge[0] ? d.badge : "Cast"];
        badgeLbl.textAlignment = NSTextAlignmentCenter;
        badgeLbl.font = [UIFont systemFontOfSize:11.5f weight:UIFontWeightBold];
        badgeLbl.textColor = isCurrent
            ? [UIColor colorWithRed:0.35f green:1.0f blue:0.70f alpha:1.0f]
            : [UIColor colorWithRed:0.65f green:0.88f blue:1.0f alpha:0.95f];
        badgeLbl.backgroundColor = [UIColor colorWithRed:0.04f green:0.10f blue:0.22f alpha:0.88f];
        badgeLbl.layer.cornerRadius = 5.0f;
        badgeLbl.layer.borderWidth = 1.0f;
        badgeLbl.layer.borderColor = [UIColor colorWithRed:0.35f green:0.68f blue:1.0f alpha:0.48f].CGColor;
        badgeLbl.clipsToBounds = YES;
        badgeLbl.userInteractionEnabled = NO;
        [row addSubview:badgeLbl];

        [_listScroll addSubview:row];
        [_deviceRows addObject:row];
    }
    [self layoutDeviceRows];
}

- (void)connectToDeviceAtIndex:(int)idx {
    if (idx < 0 || idx >= _deviceCount) return;
    _selectedIndex = idx;
    const KronosCastDeviceInfo d = _devices[idx];
    const char *ipStr = (d.ip[0] != '\0') ? d.ip : "unresolved";
    const unsigned portNum = (unsigned)(d.port ? d.port : 8009u);
    char logMsg[256];
    std::snprintf(logMsg, sizeof(logMsg), "User tapped device: %s (%s:%u)", d.name, ipStr, portNum);
    KronosCastLogUI(logMsg);

    [_haptic impactOccurred];
    if (KronosCastConnectToDevice(d.id)) {
        // Immediate visual transition to Connecting... before async session queue updates state
        _liveDot.hidden = YES;
        _spinner.hidden = NO;
        [_spinner startAnimating];
        _statusLabel.text = KronosCastLocalizedString(@"connecting");
        _statusLabel.textColor = [UIColor colorWithRed:0.98f green:0.84f blue:0.35f alpha:1.0f];
    }
    [self refreshStateAndDeviceList];
}

- (void)onPollTick {
    [self refreshStateAndDeviceList];

    // Also allow physical controller navigation (D-Pad Up/Down, A = Connect/Disconnect, B = Close)
    NSArray<GCController *> *pads = GetExtendedGamepads();
    if (pads.count == 0) {
        _prevUp = _prevDown = _prevA = _prevB = NO;
        return;
    }
    GCExtendedGamepad *gp = pads.firstObject.extendedGamepad;
    if (!gp) return;
    const BOOL up = gp.dpad.up.pressed || gp.leftThumbstick.yAxis.value > 0.55f;
    const BOOL dn = gp.dpad.down.pressed || gp.leftThumbstick.yAxis.value < -0.55f;
    const BOOL btnA = gp.buttonA.pressed;
    const BOOL btnB = gp.buttonB.pressed;

    if (up && !_prevUp && _deviceCount > 0) {
        _selectedIndex = (_selectedIndex > 0) ? (_selectedIndex - 1) : (_deviceCount - 1);
        [_haptic impactOccurred];
        [self refreshStateAndDeviceList];
    } else if (dn && !_prevDown && _deviceCount > 0) {
        _selectedIndex = (_selectedIndex + 1) % _deviceCount;
        [_haptic impactOccurred];
        [self refreshStateAndDeviceList];
    } else if (btnA && !_prevA) {
        KronosCastStatusSnapshot snap{};
        KronosCastGetStatusSnapshot(&snap);
        if (snap.state == KRONOS_CAST_STATE_STREAMING) {
            [self onTapPrimaryAction];
        } else if (_deviceCount > 0 && _selectedIndex >= 0 && _selectedIndex < _deviceCount) {
            [self connectToDeviceAtIndex:_selectedIndex];
        }
    } else if (btnB && !_prevB) {
        [self closeModal];
    }

    _prevUp = up;
    _prevDown = dn;
    _prevA = btnA;
    _prevB = btnB;
}

- (void)onTapDeviceRow:(UIButton *)sender {
    [self onRowTouchUp:sender];
    const int idx = static_cast<int>(sender.tag);
    [self connectToDeviceAtIndex:idx];
}

- (void)onTapPrimaryAction {
    [_haptic impactOccurred];
    KronosCastStatusSnapshot snap{};
    KronosCastGetStatusSnapshot(&snap);
    if (snap.state == KRONOS_CAST_STATE_STREAMING ||
        snap.state == KRONOS_CAST_STATE_CONNECTING ||
        snap.state == KRONOS_CAST_STATE_LAUNCHING ||
        snap.state == KRONOS_CAST_STATE_NEGOTIATING) {
        KronosCastLogUI("User tapped Disconnect");
        KronosCastDisconnect();
        if (g_overlayView) {
            [g_overlayView setWirelessCastTVModeActive:NO deviceName:nil];
        }
    } else {
        KronosCastLogUI("User tapped Refresh");
        KronosCastStopDiscovery();
        KronosCastStartDiscovery();
    }
    [self refreshStateAndDeviceList];
}

- (void)onTapBackdrop {
    KronosCastLogUI("User tapped dimmed backdrop to close modal");
    [self closeModal];
}

- (void)onTapCloseButton {
    [_haptic impactOccurred];
    [self closeModal];
}

- (void)closeModal {
    [_pollTimer invalidate];
    _pollTimer = nil;

    // If a connection attempt is still in flight, cancel it cleanly on Close so the user is never trapped
    KronosCastStatusSnapshot snap{};
    KronosCastGetStatusSnapshot(&snap);
    if (snap.state == KRONOS_CAST_STATE_CONNECTING ||
        snap.state == KRONOS_CAST_STATE_LAUNCHING ||
        snap.state == KRONOS_CAST_STATE_NEGOTIATING) {
        KronosCastLogUI("User closed modal — cancelling in-flight connection attempt");
        KronosCastDisconnect();
    } else {
        KronosCastLogUI("User closed modal");
    }

    // STRICT: Stop mDNS scanning immediately on modal dismiss
    KronosCastStopDiscovery();
    g_wirelessCastModalOpen.store(false, std::memory_order_release);
    if (g_wirelessCastModalView == self) {
        g_wirelessCastModalView = nil;
    }
    [self removeFromSuperview];
    if (g_overlayView) {
        g_overlayView.userInteractionEnabled = YES;
        [g_overlayView applyInputDeviceVisibility];
        if (g_overlayView.wirelessCastTVMode && g_overlayView.tvPhysicalControllerMode) {
            [g_overlayView wakeTVOledScreenAnimated:YES];
        }
    }
}

- (void)dealloc {
    [_pollTimer invalidate];
    _pollTimer = nil;
}

@end

// Defer ALL 4 screen edges on SDL's root UIViewController so iOS NEVER delays touches near edges by 150-300ms!
static UIRectEdge MarathonIOSDeferAllEdgesIMP(id self, SEL _cmd) {
    (void)self;
    (void)_cmd;
    return UIRectEdgeAll;
}

static void InstallEdgeDeferralOnVC(UIViewController *vc, NSMutableSet<NSString *> *swizzledClasses) {
    if (!vc) return;
    Class vcCls = [vc class];
    if (vcCls) {
        NSString *clsName = NSStringFromClass(vcCls);
        if (clsName && ![swizzledClasses containsObject:clsName]) {
            [swizzledClasses addObject:clsName];
            class_replaceMethod(
                vcCls,
                @selector(preferredScreenEdgesDeferringSystemGestures),
                (IMP)MarathonIOSDeferAllEdgesIMP,
                "Q@:"
            );
        }
    }
    [vc setNeedsUpdateOfScreenEdgesDeferringSystemGestures];
    for (UIViewController *child in vc.childViewControllers) {
        InstallEdgeDeferralOnVC(child, swizzledClasses);
    }
}

static void ConfigureInstantTouchDelivery(UIWindow *keyWin, UIView *hostView) {
    if (!keyWin) return;
    static NSMutableSet<NSString *> *s_swizzledVCClasses = nil;
    if (!s_swizzledVCClasses) {
        s_swizzledVCClasses = [NSMutableSet set];
    }
    UIViewController *rootVC = keyWin.rootViewController;
    if (rootVC) {
        g_edgeDeferralInstalled.store(true, std::memory_order_relaxed);
        InstallEdgeDeferralOnVC(rootVC, s_swizzledVCClasses);
    }
    for (UIGestureRecognizer *gr in keyWin.gestureRecognizers) {
        gr.delaysTouchesBegan = NO;
        gr.delaysTouchesEnded = NO;
        NSString *grName = NSStringFromClass([gr class]) ?: @"";
        if (![grName hasPrefix:@"_UI"]) {
            gr.cancelsTouchesInView = NO;
        }
    }
    if (hostView) {
        hostView.multipleTouchEnabled = YES;
        hostView.exclusiveTouch = NO;
        for (UIGestureRecognizer *gr in hostView.gestureRecognizers) {
            gr.delaysTouchesBegan = NO;
            gr.delaysTouchesEnded = NO;
            NSString *grName = NSStringFromClass([gr class]) ?: @"";
            if (![grName hasPrefix:@"_UI"]) {
                gr.cancelsTouchesInView = NO;
            }
        }
    }
}

static void EnableBackgroundControllerMonitoring(void) {
    if (@available(iOS 14.5, *)) {
        if (!GCController.shouldMonitorBackgroundEvents) {
            GCController.shouldMonitorBackgroundEvents = YES;
        }
    }
}

static bool IsValidPrimaryApplicationWindow(UIWindow *w) {
    if (!w) return false;
    if (w == g_externalDisplayAccessoryWindow || w == g_registeredExternalWindow) return false;
    if (!w.userInteractionEnabled) return false;
    if (g_overlayView && w == g_overlayView.logSharePresentationWindow) return false;
    if (w.windowLevel >= UIWindowLevelAlert) return false;
    if ([w.rootViewController isKindOfClass:[KronosExternalDisplayAccessoryVC class]]) return false;
    if (w.windowScene && ![w.windowScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) return false;
    return true;
}

static UIWindow *FindActiveAppWindow() {
    UIWindow *activeFallback = nil;
    UIWindow *fallback = nil;
    for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
        if (![s isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)s;
        if (![ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
        const BOOL isFgActive = (ws.activationState == UISceneActivationStateForegroundActive);
        for (UIWindow *w in ws.windows) {
            if (g_overlayView && w == g_overlayView.logSharePresentationWindow) continue;
            if (!IsValidPrimaryApplicationWindow(w)) continue;
            if (w.isKeyWindow && isFgActive) return w;
            if (!activeFallback && isFgActive && !w.hidden) activeFallback = w;
            if (w.isKeyWindow && !fallback) fallback = w;
            if (!fallback && !w.hidden) fallback = w;
        }
    }
    return activeFallback ?: fallback;
}

static bool EnsurePrimaryApplicationWindowIsKey(UIWindow *preferredWin) {
    UIWindow *target = IsValidPrimaryApplicationWindow(preferredWin) ? preferredWin : FindActiveAppWindow();
    if (target && !target.isKeyWindow) {
        [target makeKeyAndVisible];
    }
    return (target != nil && target.isKeyWindow);
}

static void LogTVModeInputState(bool tvActive) {
    const int mods = (MarathonIOS_IsModRuntimeActive != nullptr && MarathonIOS_IsModRuntimeActive()) ? 1 : 0;
    const int inputDev = g_selectedInputDevice.load(std::memory_order_acquire);
    const int physPads = g_physicalControllerCount.load(std::memory_order_acquire);
    const int sdlFocused = g_sdlWindowFocused.load(std::memory_order_acquire) ? 1 : 0;
    UIWindow *primaryWin = FindActiveAppWindow();
    const int keyWinPrimary = (primaryWin != nil && primaryWin.isKeyWindow) ? 1 : 0;
    char tvInputMsg[192];
    std::snprintf(tvInputMsg, sizeof(tvInputMsg),
                  "[TVModeInput] tv=%d mods=%d inputDev=%d physPads=%d sdlFocused=%d keyWinPrimary=%d",
                  tvActive ? 1 : 0, mods, inputDev, physPads, sdlFocused, keyWinPrimary);
    MarathonIOS_LogLine("CTRL", tvInputMsg);
}

// PASS 2 (Task 2): Dedicated sibling root container view holding sdlView (z=0) and MarathonTouchOverlayView (z=1)
// so overlayView is NEVER clipped inside sdlView (ovInSdl=0, sameSuper=1) during Fold <-> Unfold or Duo Seated split-deck!
@interface MarathonIOSRootContainerView : UIView
@property (nonatomic, weak) UIView *sdlMetalView;
@property (nonatomic, weak) UIView *touchOverlayView;
@end

@implementation MarathonIOSRootContainerView
- (void)layoutSubviews {
    [super layoutSubviews];
    if (self.bounds.size.width <= 0.0 || self.bounds.size.height <= 0.0) return;
    const BOOL duoActive = g_duoSeatedModeActive.load(std::memory_order_acquire);
    const BOOL tvActive  = MarathonIOS_IsTVModeActive();
    if (!duoActive && !tvActive) {
        UIView *mv = self.sdlMetalView;
        if (mv && mv.superview == self && CGAffineTransformIsIdentity(mv.transform) &&
            !CGRectEqualToRect(mv.frame, self.bounds)) {
            mv.frame = self.bounds;
        }
        UIView *ov = self.touchOverlayView;
        if (ov && ov.superview == self && !CGRectEqualToRect(ov.frame, self.bounds)) {
            ov.frame = self.bounds;
        }
    } else if (duoActive && !tvActive) {
        // Keep sdlMetalView locked to the exact centered Seated 16:9 viewport (never snapped to origin 0,0!)
        UIView *mv = self.sdlMetalView;
        const float dx = g_duoGameViewportX.load(std::memory_order_acquire);
        const float dy = g_duoGameViewportY.load(std::memory_order_acquire);
        const float dw = g_duoGameViewportW.load(std::memory_order_acquire);
        const float dh = g_duoGameViewportH.load(std::memory_order_acquire);
        if (mv && mv.superview == self && CGAffineTransformIsIdentity(mv.transform) &&
            dw >= 64.0f && dh >= 64.0f) {
            const CGRect seatedTarget = CGRectMake((CGFloat)dx, (CGFloat)dy, (CGFloat)dw, (CGFloat)dh);
            if (std::fabs(mv.frame.origin.x - seatedTarget.origin.x) > 0.5 ||
                std::fabs(mv.frame.origin.y - seatedTarget.origin.y) > 0.5 ||
                std::fabs(mv.frame.size.width - seatedTarget.size.width) > 0.5 ||
                std::fabs(mv.frame.size.height - seatedTarget.size.height) > 0.5) {
                mv.frame = seatedTarget;
            }
        }
    }
    if (self.touchOverlayView && self.touchOverlayView.superview == self) {
        [self bringSubviewToFront:self.touchOverlayView];
    }
    if (g_genericMapperView && g_genericMapperView.superview == self) {
        [self bringSubviewToFront:g_genericMapperView];
    }
    if (g_wirelessCastModalView && g_wirelessCastModalView.superview == self) {
        [self bringSubviewToFront:g_wirelessCastModalView];
    }
}
@end

static UIView *EnsureSiblingRootContainerForWindow(UIWindow *keyWin, UIView * __autoreleasing *outMetalView) {
    UIView *sdlView = FindMetalLayerViewInTree(keyWin, g_overlayView);
    if (outMetalView) *outMetalView = sdlView;

    UIViewController *rootVC = keyWin.rootViewController;
    if (rootVC) {
        if ([rootVC.view isKindOfClass:[MarathonIOSRootContainerView class]]) {
            MarathonIOSRootContainerView *container = (MarathonIOSRootContainerView *)rootVC.view;
            if (sdlView && sdlView != container && ![container isDescendantOfView:sdlView]) {
                container.sdlMetalView = sdlView;
                if (sdlView.superview != container && !MarathonIOS_IsTVModeActive()) {
                    [sdlView removeFromSuperview];
                    sdlView.frame = container.bounds;
                    sdlView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
                    [container insertSubview:sdlView atIndex:0];
                }
            }
            return container;
        }
        if (sdlView && rootVC.view == sdlView) {
            CGRect hostBounds = (keyWin.windowScene != nil &&
                                 keyWin.windowScene.coordinateSpace.bounds.size.width > 0 &&
                                 keyWin.windowScene.coordinateSpace.bounds.size.height > 0)
                ? keyWin.windowScene.coordinateSpace.bounds
                : keyWin.bounds;
            MarathonIOSRootContainerView *container = [[MarathonIOSRootContainerView alloc] initWithFrame:hostBounds];
            container.backgroundColor = [UIColor blackColor];
            container.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
            container.multipleTouchEnabled = YES;
            container.sdlMetalView = sdlView;
            if (g_overlayView && g_overlayView.superview == sdlView) {
                [g_overlayView removeFromSuperview];
            }
            rootVC.view = container;
            sdlView.frame = container.bounds;
            sdlView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
            [container insertSubview:sdlView atIndex:0];
            return container;
        }
        if (sdlView && sdlView.superview != nil && sdlView.superview != g_overlayView) {
            return sdlView.superview;
        }
        if (rootVC.view) {
            return rootVC.view;
        }
    }
    return (sdlView && sdlView.superview && sdlView.superview != g_overlayView) ? sdlView.superview : keyWin;
}

static void AttachVirtualControllerAttempt(int remainingAttempts) {
    dispatch_async(dispatch_get_main_queue(), ^{
        UIWindow *keyWin = FindActiveAppWindow();
        if (!keyWin) {
            if (remainingAttempts > 0) {
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.25 * NSEC_PER_SEC)),
                               dispatch_get_main_queue(), ^{
                    AttachVirtualControllerAttempt(remainingAttempts - 1);
                });
            }
            return;
        }
        UIView *sdlView = nil;
        UIView *hostView = EnsureSiblingRootContainerForWindow(keyWin, &sdlView);
        ConfigureInstantTouchDelivery(keyWin, hostView);
        if (sdlView && sdlView != hostView) {
            ConfigureInstantTouchDelivery(keyWin, sdlView);
        }
        MarathonIOS_LoadSavedGenericButtonMap();
        MarathonIOS_RefreshConnectedInputHardware();
        if (g_overlayView) {
            if (!g_overlayView.tvGamepadMode && !g_overlayView.duoSeatedModeActive && g_overlayView.superview != hostView) {
                [g_overlayView removeFromSuperview];
                g_overlayView.frame = hostView.bounds;
                g_overlayView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
                [hostView addSubview:g_overlayView];
                [g_overlayView setNeedsLayout];
            }
            if ([hostView isKindOfClass:[MarathonIOSRootContainerView class]]) {
                ((MarathonIOSRootContainerView *)hostView).touchOverlayView = g_overlayView;
            }
            [g_overlayView installDuoHingeObserverIfAvailableOnWindow:keyWin];
            [g_overlayView evaluateDuoSeatedModeWithDebounce:NO];
            [g_overlayView ensureExternalDisplayAccessoryAttachedOnWindow:keyWin];
            [g_overlayView applyInputDeviceVisibility];
            if (!g_overlayView.duoSeatedModeActive && g_overlayView.superview == hostView) {
                [hostView bringSubviewToFront:g_overlayView];
            }
            if (g_genericMapperView && g_genericMapperView.superview) {
                [g_genericMapperView.superview bringSubviewToFront:g_genericMapperView];
            }
            if (g_wirelessCastModalView && g_wirelessCastModalView.superview) {
                [g_wirelessCastModalView.superview bringSubviewToFront:g_wirelessCastModalView];
            }
            return;
        }
        g_overlayView = [[MarathonTouchOverlayView alloc] initWithFrame:hostView.bounds];
        g_overlayView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        KronosCastSetStateCallback(KronosCastGlobalStateChanged);
        [hostView addSubview:g_overlayView];
        [hostView bringSubviewToFront:g_overlayView];
        if ([hostView isKindOfClass:[MarathonIOSRootContainerView class]]) {
            ((MarathonIOSRootContainerView *)hostView).touchOverlayView = g_overlayView;
        }
        [g_overlayView installDuoHingeObserverIfAvailableOnWindow:keyWin];
        [g_overlayView evaluateDuoSeatedModeWithDebounce:NO];
        [g_overlayView ensureExternalDisplayAccessoryAttachedOnWindow:keyWin];
        [g_overlayView applyInputDeviceVisibility];
        [g_overlayView setNeedsLayout];
        [g_overlayView layoutIfNeeded];
    });
}

extern "C" {

void MarathonIOS_AttachVirtualController(void*) {
    AttachVirtualControllerAttempt(12);
}

void MarathonIOS_SetVirtualControllerVisible(bool visible) {
    g_lastVirtualVisibleRequested.store(visible, std::memory_order_release);
    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_overlayView) {
            if (!visible) {
                if (g_overlayView.tvGamepadMode) {
                    [g_overlayView disableTVModeWithNotify:NO];
                }
                [g_overlayView toggleQuickBarOpen:NO animated:NO];
                [g_overlayView resetAllInputs];
            }
            [g_overlayView applyInputDeviceVisibility];
        } else {
            MarathonIOS_RefreshConnectedInputHardware();
        }
    });
}

void MarathonIOS_GetFPSOverlayAnchorPoints(float* outWinX, float* outWinY) {
    if (outWinX) *outWinX = g_fpsAnchorWinX.load(std::memory_order_acquire);
    if (outWinY) *outWinY = g_fpsAnchorWinY.load(std::memory_order_acquire);
}

bool MarathonIOS_HasPhysicalController(void) {
    return g_hasPhysicalController.load(std::memory_order_acquire);
}

int MarathonIOS_GetPhysicalControllerCount(void) {
    return g_physicalControllerCount.load(std::memory_order_acquire);
}

bool MarathonIOS_HasKeyboardOrMouse(void) {
    return g_hasKeyboardOrMouse.load(std::memory_order_acquire);
}

void MarathonIOS_SetInputDevice(int device) {
    if (device < MARATHON_INPUT_TOUCH || device > MARATHON_INPUT_GENERIC) {
        device = MARATHON_INPUT_TOUCH;
    }
    int prev = g_selectedInputDevice.exchange(device, std::memory_order_acq_rel);
    if (prev == device) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_overlayView) {
            [g_overlayView applyInputDeviceVisibility];
        } else {
            MarathonIOS_RefreshConnectedInputHardware();
        }
    });
}

int MarathonIOS_GetInputDevice(void) {
    return g_selectedInputDevice.load(std::memory_order_acquire);
}

void MarathonIOS_SetMouseSensitivity(float sensitivity) {
    if (sensitivity < 0.05f) sensitivity = 0.05f;
    if (sensitivity > 2.0f) sensitivity = 2.0f;
    g_mouseSensitivity.store(sensitivity, std::memory_order_release);
}

int MarathonIOS_GetTVControllerOverride(void) {
    return g_tvControllerOverride.load(std::memory_order_acquire);
}

void MarathonIOS_SetSDLWindowFocused(bool focused) {
    g_sdlWindowFocused.store(focused, std::memory_order_release);
}

bool MarathonIOS_IsSDLWindowFocused(void) {
    return g_sdlWindowFocused.load(std::memory_order_acquire);
}

bool MarathonIOS_HasPhysicalPlayer(uint32_t playerIndex) {
    @autoreleasepool {
        if (playerIndex == 0) {
            const int tvOverride = g_tvControllerOverride.load(std::memory_order_acquire);
            if (tvOverride == 1) return false;
            if (tvOverride == 2) return SelectGCControllerForPlayer(0) != nil;
            const int dev = g_selectedInputDevice.load(std::memory_order_acquire);
            if (dev == MARATHON_INPUT_TOUCH) return false;
            if (dev == MARATHON_INPUT_KEYBOARD_MOUSE) {
                return g_hasKeyboardOrMouse.load(std::memory_order_acquire);
            }
            return SelectGCControllerForPlayer(0) != nil;
        }
        if (playerIndex == 1) {
            return SelectGCControllerForPlayer(1) != nil;
        }
        return false;
    }
}

bool MarathonIOS_GetPhysicalPlayerState(uint32_t playerIndex, MarathonTouchGamepadState* outState) {
    if (!outState) return false;
    *outState = {};
    if (g_genericMapperOpen.load(std::memory_order_acquire)) {
        return true;
    }
    @autoreleasepool {
        const int dev = g_selectedInputDevice.load(std::memory_order_acquire);
        const int tvOverride = g_tvControllerOverride.load(std::memory_order_acquire);
        if (playerIndex == 0) {
            if (tvOverride == 1) return false;
            if (tvOverride == 0 && dev == MARATHON_INPUT_TOUCH) return false;
            if (tvOverride == 0 && dev == MARATHON_INPUT_KEYBOARD_MOUSE) {
                const bool ok = ReadGCKeyboardMouseState(outState);
                if (ok) ProcessGameplayActionHapticsFromSource(0, *outState, true);
                return ok;
            }
            GCController *ctrl = SelectGCControllerForPlayer(0);
            if (!ctrl) return false;
            const bool useGenericMap = (dev == MARATHON_INPUT_GENERIC);
            const bool ok = ReadGCControllerState(ctrl, useGenericMap, outState);
            if (ok) ProcessGameplayActionHapticsFromSource(0, *outState, true);
            return ok;
        }
        if (playerIndex == 1) {
            GCController *ctrl = SelectGCControllerForPlayer(1);
            if (!ctrl) return false;
            // Player 2 NEVER uses P1's custom generic map: P2 Generic always uses classic Xbox mapping!
            const bool ok = ReadGCControllerState(ctrl, false, outState);
            if (ok) ProcessGameplayActionHapticsFromSource(1, *outState, true);
            return ok;
        }
        return false;
    }
}

int MarathonIOS_GetPlayerControllerStyle(uint32_t playerIndex) {
    @autoreleasepool {
        const int dev = g_selectedInputDevice.load(std::memory_order_acquire);
        const int tvOverride = g_tvControllerOverride.load(std::memory_order_acquire);
        if (playerIndex == 0) {
            if (tvOverride == 1) {
                return MARATHON_CTRL_STYLE_XBOX;
            }
            if (tvOverride == 2) {
                GCController *ctrl = SelectGCControllerForPlayer(0);
                if (ctrl) {
                    const int detected = DetectGCControllerStyle(ctrl);
                    return (detected == MARATHON_CTRL_STYLE_PS) ? MARATHON_CTRL_STYLE_PS : MARATHON_CTRL_STYLE_XBOX;
                }
            }
            switch (dev) {
                case MARATHON_INPUT_KEYBOARD_MOUSE: return MARATHON_CTRL_STYLE_KBM;
                case MARATHON_INPUT_PS:             return MARATHON_CTRL_STYLE_PS;
                case MARATHON_INPUT_GENERIC: {
                    GCController *ctrl = SelectGCControllerForPlayer(0);
                    if (ctrl && DetectGCControllerStyle(ctrl) == MARATHON_CTRL_STYLE_PS) {
                        return MARATHON_CTRL_STYLE_PS;
                    }
                    return MARATHON_CTRL_STYLE_GENERIC;
                }
                case MARATHON_INPUT_TOUCH:
                case MARATHON_INPUT_XBOX:
                default:                            return MARATHON_CTRL_STYLE_XBOX;
            }
        }
        if (playerIndex == 1) {
            GCController *ctrl = SelectGCControllerForPlayer(1);
            if (ctrl) {
                return DetectGCControllerStyle(ctrl);
            }
            return MARATHON_CTRL_STYLE_XBOX;
        }
        return MARATHON_CTRL_STYLE_XBOX;
    }
}

void MarathonIOS_SetPhysicalPlayerRumble(uint32_t playerIndex, uint16_t lowFreqMotor, uint16_t highFreqMotor) {
    if (playerIndex > 1) return;
    if (!g_controllerVibrationEnabled.load(std::memory_order_acquire)) return;
    if (playerIndex == 0 && g_hapticsPlayerTalking.load(std::memory_order_acquire)) return;
    const float low = std::fmin(1.0f, static_cast<float>(lowFreqMotor) / 65535.0f);
    const float high = std::fmin(1.0f, static_cast<float>(highFreqMotor) / 65535.0f);
    const bool isZero = (low < 0.04f && high < 0.04f);

    uint64_t nowMs = TouchMonotonicNowMs();
    if (!isZero) {
        g_lastNativeRumbleActiveMs.store(nowMs, std::memory_order_relaxed);
    }
    uint64_t last = g_lastPhysRumbleMs[playerIndex].load(std::memory_order_relaxed);
    if (!isZero && (nowMs - last < 45)) return;
    if (isZero && (nowMs - last < 25)) return;
    if (!g_lastPhysRumbleMs[playerIndex].compare_exchange_strong(last, nowMs, std::memory_order_relaxed)) return;

    dispatch_async(dispatch_get_main_queue(), ^{
        if (!g_controllerVibrationEnabled.load(std::memory_order_acquire)) return;
        NSArray<GCController *> *pads = GetExtendedGamepads();
        if (playerIndex == 0 && SelectGCControllerForPlayer(1) == nil) {
            // In 1P mode, drive native Xbox 360 rumble on ALL connected controllers
            for (GCController *c in pads) {
                MarathonDualSenseHapticsContext *ctx = GetOrCreateHapticsContext(c);
                [ctx playRumbleLow:low high:high controller:c];
            }
            return;
        }
        GCController *ctrl = SelectGCControllerForPlayer(playerIndex);
        if (!ctrl && playerIndex == 0) ctrl = pads.firstObject;
        if (!ctrl) return;
        MarathonDualSenseHapticsContext *ctx = GetOrCreateHapticsContext(ctrl);
        [ctx playRumbleLow:low high:high controller:ctrl];
    });
}

void MarathonIOS_SetControllerVibrationEnabled(bool enabled) {
    const bool prev = g_controllerVibrationEnabled.exchange(enabled, std::memory_order_acq_rel);
    const bool inGameplay = g_hapticsInGameplay.load(std::memory_order_acquire);
    const bool inCutscene = g_hapticsInCutscene.load(std::memory_order_acquire);
    const bool paused = g_hapticsPausedOrMenu.load(std::memory_order_acquire);
    MarathonIOS_SetAudioHapticsMode(enabled && inGameplay && !paused, enabled && inCutscene && !paused);
    if (!enabled) {
        ResetPlayerHapticsTracker(0);
        ResetPlayerHapticsTracker(1);
        dispatch_async(dispatch_get_main_queue(), ^{
            for (GCController *c in GetExtendedGamepads()) {
                MarathonDualSenseHapticsContext *ctx = objc_getAssociatedObject(c, kDualSenseHapticsCtxAssocKey);
                if (ctx) {
                    [ctx stopAllHapticsAndTriggers:c];
                } else if (IsDualSenseGamepadObject(c.extendedGamepad)) {
                    GCDualSenseGamepad *ds = (GCDualSenseGamepad *)c.extendedGamepad;
                    SafeSetDualSenseTriggerOff(ds.leftTrigger);
                    SafeSetDualSenseTriggerOff(ds.rightTrigger);
                }
            }
        });
    } else if (!prev) {
        dispatch_async(dispatch_get_main_queue(), ^{
            for (GCController *c in GetExtendedGamepads()) {
                MarathonDualSenseHapticsContext *ctx = objc_getAssociatedObject(c, kDualSenseHapticsCtxAssocKey);
                if (ctx) {
                    [ctx ensureEnginesStarted];
                }
            }
        });
    }
}

bool MarathonIOS_GetControllerVibrationEnabled(void) {
    return g_controllerVibrationEnabled.load(std::memory_order_acquire);
}

static std::mutex g_diagSnapMutex;
static MarathonIOSPlayerHapticsSnapshot g_lastDiagHapticsSnap[2]{};

void MarathonIOS_UpdatePlayerHapticsSnapshot(uint32_t playerIndex,
                                             const MarathonIOSPlayerHapticsSnapshot* snapshot) {
    if (playerIndex > 1) return;
    {
        std::lock_guard<std::mutex> lock(g_diagSnapMutex);
        if (snapshot) {
            g_lastDiagHapticsSnap[playerIndex] = *snapshot;
        } else {
            g_lastDiagHapticsSnap[playerIndex] = MarathonIOSPlayerHapticsSnapshot{};
            g_lastDiagHapticsSnap[playerIndex].stateId = -1;
        }
    }
    if (!snapshot) {
        ResetPlayerHapticsTracker(playerIndex);
        return;
    }
    ProcessEngineStateHaptics(playerIndex, *snapshot);
}

static void AppendCtrlDiagFmt(char* outBuf, size_t outBufSize, size_t& pos, const char* fmt, ...) {
    if (!outBuf || pos + 1 >= outBufSize) return;
    va_list ap;
    va_start(ap, fmt);
    int n = std::vsnprintf(outBuf + pos, outBufSize - pos, fmt, ap);
    va_end(ap);
    if (n > 0) {
        pos += std::min<size_t>(static_cast<size_t>(n), outBufSize - pos - 1);
    }
}

void MarathonIOS_AppendControllerDiagSummary(char* outBuf, size_t outBufSize) {
    if (!outBuf || outBufSize == 0) return;
    size_t pos = 0;

    static const char* kDevNames[5] = { "Touch", "KB+M", "Xbox", "PS", "Generic" };
    static const char* kStyleNames[4] = { "Xbox", "PS", "KB+M", "Generic" };
    const int dev = g_selectedInputDevice.load(std::memory_order_acquire);
    const bool vib = g_controllerVibrationEnabled.load(std::memory_order_acquire);
    const int physCnt = g_physicalControllerCount.load(std::memory_order_acquire);
    const bool hasKbm = g_hasKeyboardOrMouse.load(std::memory_order_acquire);
    const int p1Theme = g_currentTheme.load(std::memory_order_acquire);
    const int p1Hud = g_activeHUDChar.load(std::memory_order_acquire);
    const int p2Hud = g_p2HUDChar.load(std::memory_order_acquire);
    const bool p2Web = MarathonIOS_P2IsConnected();

    AppendCtrlDiagFmt(outBuf, outBufSize, pos,
        "InputDev=%s(%d) Vib=%s PhysPads=%d KBM=%d Theme=%d P1HUD=%d P2HUD=%d P2Web=%d\n",
        kDevNames[(dev >= 0 && dev < 5) ? dev : 0], dev,
        vib ? "ON" : "OFF", physCnt, hasKbm ? 1 : 0,
        p1Theme, p1Hud, p2Hud, p2Web ? 1 : 0);
    const uint32_t staleResets  = g_stickStaleResets.load(std::memory_order_acquire);
    const uint32_t stalePhase   = g_stickStalePhase.load(std::memory_order_acquire);
    const uint32_t staleMissing = g_stickStaleMissing.load(std::memory_order_acquire);
    const uint32_t staleFrame   = g_stickStaleFrame.load(std::memory_order_acquire);
    const uint32_t driftGuards  = g_stickDriftGuards.load(std::memory_order_acquire);
    const double liveLX         = static_cast<double>(g_lx.load(std::memory_order_acquire)) / 32767.0;
    const double liveLY         = static_cast<double>(g_ly.load(std::memory_order_acquire)) / 32767.0;
    const double liveRX         = static_cast<double>(g_rx.load(std::memory_order_acquire)) / 32767.0;
    const double liveRY         = static_cast<double>(g_ry.load(std::memory_order_acquire)) / 32767.0;
    const uint32_t liveBtns     = g_buttons.load(std::memory_order_acquire);
    const uint32_t liveDPad     = (liveBtns & 0x000Fu);
    const double mainStallMs    = MarathonIOS_GetMainRunloopMaxStallMs();
    AppendCtrlDiagFmt(outBuf, outBufSize, pos,
        "TouchHealth: StickStaleResets=%u(phase=%u,missing=%u,frame=%u,driftGuard=%u) LiveL=(%.2f,%.2f) LiveR=(%.2f,%.2f) DPad=0x%X Btn=0x%X MainStallMs=%.1f\n",
        staleResets, stalePhase, staleMissing, staleFrame, driftGuards,
        liveLX, liveLY, liveRX, liveRY, liveDPad, liveBtns, mainStallMs);
    if ([NSThread isMainThread]) {
        UIWindow *diagWin = FindActiveAppWindow();
        if (diagWin) {
            CGSize diagSz = (diagWin.windowScene != nil &&
                             diagWin.windowScene.coordinateSpace.bounds.size.width > 0.0 &&
                             diagWin.windowScene.coordinateSpace.bounds.size.height > 0.0)
                ? diagWin.windowScene.coordinateSpace.bounds.size
                : diagWin.bounds.size;
            if (diagSz.width > 0.0 && diagSz.height > 0.0) {
                g_duoLastWinW.store(static_cast<float>(diagSz.width), std::memory_order_release);
                g_duoLastWinH.store(static_cast<float>(diagSz.height), std::memory_order_release);
            }
            UIView *diagRoot = diagWin.rootViewController ? diagWin.rootViewController.view : diagWin;
            CGRect diagDiv = CGRectZero;
            if (diagRoot) {
                g_duoHasDivRegion.store(QueryDuoFoldDivisionRectInView(diagRoot, &diagDiv) ? true : false, std::memory_order_release);
            }
            if (diagWin.windowScene) {
                g_duoLastCurOri.store(static_cast<long>(diagWin.windowScene.interfaceOrientation), std::memory_order_release);
            }
            g_duoLastDevOri.store(static_cast<long>([UIDevice currentDevice].orientation), std::memory_order_release);
            (void)KronosAllowedOrientations(diagWin);
        }
    }
    AppendCtrlDiagFmt(outBuf, outBufSize, pos,
        "DuoFold: Foldable=%d HingeSt=%d HingeDeg=%.0f Seated=%d Win=%.0fx%.0f Div=%d DevOri=%ld CurOri=%ld Inner=%d Mask=0x%lx\n",
        g_isFoldableDevice.load(std::memory_order_acquire) ? 1 : 0,
        g_duoHingeStatus.load(std::memory_order_acquire),
        g_duoHingeAngleDeg.load(std::memory_order_acquire),
        g_duoSeatedModeActive.load(std::memory_order_acquire) ? 1 : 0,
        static_cast<double>(g_duoLastWinW.load(std::memory_order_acquire)),
        static_cast<double>(g_duoLastWinH.load(std::memory_order_acquire)),
        g_duoHasDivRegion.load(std::memory_order_acquire) ? 1 : 0,
        g_duoLastDevOri.load(std::memory_order_acquire),
        g_duoLastCurOri.load(std::memory_order_acquire),
        g_duoLastInnerScreen.load(std::memory_order_acquire) ? 1 : 0,
        g_duoLastAllowedMask.load(std::memory_order_acquire));

    @autoreleasepool {
        NSArray<GCController *> *pads = GetExtendedGamepads();
        if (pads.count == 0) {
            AppendCtrlDiagFmt(outBuf, outBufSize, pos, "Controllers: none\n");
        } else {
            NSUInteger idx = 0;
            for (GCController *c in pads) {
                const int st = DetectGCControllerStyle(c);
                const BOOL hasHap = (c.haptics != nil);
                const BOOL isDS = [c.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]];
                const BOOL hasLed = (c.light != nil);
                NSString *vName = c.vendorName ?: @"Unknown";
                NSString *cat = c.productCategory ?: @"?";
                AppendCtrlDiagFmt(outBuf, outBufSize, pos,
                    "  Pad#%lu: \"%s\" cat=\"%s\" style=%s pIdx=%ld hap=%d dsTrig=%d led=%d\n",
                    static_cast<unsigned long>(idx++),
                    vName.UTF8String, cat.UTF8String,
                    kStyleNames[(st >= 0 && st < 4) ? st : 0],
                    static_cast<long>(c.playerIndex),
                    hasHap ? 1 : 0, isDS ? 1 : 0, hasLed ? 1 : 0);
            }
        }
    }

    MarathonIOSPlayerHapticsSnapshot snapCopy[2]{};
    {
        std::lock_guard<std::mutex> lock(g_diagSnapMutex);
        snapCopy[0] = g_lastDiagHapticsSnap[0];
        snapCopy[1] = g_lastDiagHapticsSnap[1];
    }
    for (int i = 0; i < 2; ++i) {
        const auto& s = snapCopy[i];
        if (i == 1 && !s.isInGameplay && s.stateId < 0) continue;
        AppendCtrlDiagFmt(outBuf, outBufSize, pos,
            "  HapticsP%d: inGame=%u talk=%u state=%d anim=%u posture=0x%x v=(%.1f,%.1f) gauge=%.2f mat=%.2f rings=%u\n",
            i + 1, static_cast<unsigned>(s.isInGameplay), static_cast<unsigned>(s.isTalkingOrLocked),
            static_cast<int>(s.stateId), static_cast<unsigned>(s.animId),
            static_cast<unsigned>(s.postureFlags), s.forwardSpeed, s.verticalSpeed,
            s.gaugeFraction, s.maturityFraction, static_cast<unsigned>(s.ringCount));
    }
}

void MarathonIOS_SetGameplayHapticsContext(bool inGameplay, bool inCutscene, bool pausedOrMenu) {
    g_hapticsInGameplay.store(inGameplay, std::memory_order_release);
    g_hapticsInCutscene.store(inCutscene, std::memory_order_release);
    const bool vibOn = g_controllerVibrationEnabled.load(std::memory_order_acquire);
    MarathonIOS_SetAudioHapticsMode(vibOn && inGameplay && !pausedOrMenu, vibOn && inCutscene && !pausedOrMenu);
    const bool prevPaused = g_hapticsPausedOrMenu.exchange(pausedOrMenu, std::memory_order_acq_rel);
    if (pausedOrMenu || !inGameplay) {
        g_hapticsPlayerTalking.store(false, std::memory_order_release);
        ResetPlayerHapticsTracker(0);
        ResetPlayerHapticsTracker(1);
    }
    if (prevPaused != pausedOrMenu) {
        const bool enteringMenu = (!prevPaused && pausedOrMenu);
        dispatch_async(dispatch_get_main_queue(), ^{
            if (enteringMenu && g_overlayView) {
                [g_overlayView resetAllInputs];
            }
            for (GCController *c in GetExtendedGamepads()) {
                if (IsDualSenseGamepadObject(c.extendedGamepad)) {
                    MarathonDualSenseHapticsContext *ctx = GetOrCreateHapticsContext(c);
                    [ctx setMenuSoftTriggers:pausedOrMenu ? YES : NO controller:c];
                }
            }
        });
    }
}

void MarathonIOS_OnAudioHapticsPulse(float leftLow,
                                     float rightLow,
                                     float leftHigh,
                                     float rightHigh,
                                     float transientLeft,
                                     float transientRight,
                                     float transientSharpness) {
    if (!g_controllerVibrationEnabled.load(std::memory_order_acquire)) return;
    if (MarathonIOS_IsAppSuspended() || g_genericMapperOpen.load(std::memory_order_acquire)) return;
    if (g_hapticsPausedOrMenu.load(std::memory_order_acquire)) return;
    if (g_hapticsPlayerTalking.load(std::memory_order_acquire)) return;

    const bool inGameplay = g_hapticsInGameplay.load(std::memory_order_acquire);
    const bool inCutscene = g_hapticsInCutscene.load(std::memory_order_acquire);
    if (!inGameplay && !inCutscene) return;

    const float rawPeak = std::fmax(std::fmax(leftLow, rightLow),
                          std::fmax(std::fmax(leftHigh, rightHigh), std::fmax(transientLeft, transientRight)));
    if (rawPeak < 0.12f) return;

    const uint64_t nowMs = TouchMonotonicNowMs();
    uint64_t last = g_lastAudioHapticDispatchMs.load(std::memory_order_relaxed);
    if (nowMs - last < 32ULL) return;
    if (!g_lastAudioHapticDispatchMs.compare_exchange_strong(last, nowMs, std::memory_order_relaxed)) return;

    // If native Xbox 360 rumble fired within the last 180ms, duck audio-low so native impacts stay crisp
    const uint64_t lastNative = g_lastNativeRumbleActiveMs.load(std::memory_order_relaxed);
    const float lowDuck = (lastNative != 0 && (nowMs - lastNative) < 180ULL) ? 0.50f : 1.0f;

    const float lL = leftLow * lowDuck;
    const float rL = rightLow * lowDuck;
    const float lH = leftHigh;
    const float rH = rightHigh;
    const float tL = transientLeft;
    const float tR = transientRight;

    // Only kick adaptive/impulse triggers on genuine heavy earthquakes/explosions/impacts (not subtle footsteps)
    const float maxHit = std::fmax(std::fmax(lL, rL), std::fmax(tL, tR));
    const float triggerKick = (maxHit >= 0.48f) ? std::fmin(1.0f, (maxHit - 0.28f) * 1.10f) : 0.0f;
    const double dur = (lL > 0.22f || rL > 0.22f) ? 0.078 : 0.046;

    DispatchHDTactile(0, true, lL, rL, lH, rH, tL, tR, transientSharpness, dur, triggerKick);
}

void MarathonIOS_OpenGenericButtonMapper(void) {
    MarathonIOS_LoadSavedGenericButtonMap();
    g_genericMapperOpen.store(true, std::memory_order_release);
    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_overlayView) {
            [g_overlayView resetAllInputs];
        }
        for (GCController *c in GetExtendedGamepads()) {
            MarathonDualSenseHapticsContext *ctx = objc_getAssociatedObject(c, kDualSenseHapticsCtxAssocKey);
            if (ctx) [ctx releaseAdaptiveTriggers:c];
        }
        if (g_genericMapperView) {
            [g_genericMapperView.superview bringSubviewToFront:g_genericMapperView];
            return;
        }
        UIWindow *keyWin = FindActiveAppWindow();
        if (!keyWin) {
            g_genericMapperOpen.store(false, std::memory_order_release);
            return;
        }
        UIView *hostView = keyWin.rootViewController ? keyWin.rootViewController.view : keyWin;
        Sonic06GenericMapperOverlayView *modal = [[Sonic06GenericMapperOverlayView alloc] initWithFrame:hostView.bounds];
        g_genericMapperView = modal;
        [hostView addSubview:modal];
        [hostView bringSubviewToFront:modal];
        [modal setNeedsLayout];
        [modal layoutIfNeeded];
    });
}

bool MarathonIOS_IsGenericButtonMapperOpen(void) {
    return g_genericMapperOpen.load(std::memory_order_acquire);
}

void MarathonIOS_OpenWirelessCastModal(void) {
    g_wirelessCastModalOpen.store(true, std::memory_order_release);
    KronosCastSetStateCallback(KronosCastGlobalStateChanged);
    dispatch_async(dispatch_get_main_queue(), ^{
        // Strictly hide & disable the virtual controller / joystick overlay immediately so ZERO touch controls
        // remain visible over or behind the Wireless TV Cast modal or steal direct finger taps!
        if (g_overlayView) {
            [g_overlayView cancelTVOledBlackoutTimer];
            [g_overlayView toggleQuickBarOpen:NO animated:NO];
            [g_overlayView resetAllInputs];
            g_overlayView.hidden = YES;
            g_overlayView.userInteractionEnabled = NO;
            [g_overlayView applyInputDeviceVisibility];
        }
        UIWindow *keyWin = FindActiveAppWindow();
        if (!keyWin) {
            g_wirelessCastModalOpen.store(false, std::memory_order_release);
            if (g_overlayView) {
                g_overlayView.userInteractionEnabled = YES;
                [g_overlayView applyInputDeviceVisibility];
            }
            return;
        }
        EnsurePrimaryApplicationWindowIsKey(keyWin);
        if (g_wirelessCastModalView) {
            if (g_wirelessCastModalView.superview != keyWin) {
                [g_wirelessCastModalView removeFromSuperview];
                g_wirelessCastModalView.frame = keyWin.bounds;
                [keyWin addSubview:g_wirelessCastModalView];
            }
            g_wirelessCastModalView.userInteractionEnabled = YES;
            g_wirelessCastModalView.layer.zPosition = 10000.0f;
            [keyWin bringSubviewToFront:g_wirelessCastModalView];
            return;
        }
        // Host directly on the topmost interactive primary UIWindow (above BOTH the Metal view AND
        // MarathonIOSRootContainerView / MarathonTouchOverlayView) so layoutSubviews can never re-stack
        // the virtual joystick on top of the Wireless TV Cast picker!
        Sonic06WirelessCastModalView *modal = [[Sonic06WirelessCastModalView alloc] initWithFrame:keyWin.bounds];
        modal.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        modal.userInteractionEnabled = YES;
        modal.layer.zPosition = 10000.0f;
        g_wirelessCastModalView = modal;
        [keyWin addSubview:modal];
        [keyWin bringSubviewToFront:modal];
        [modal setNeedsLayout];
        [modal layoutIfNeeded];
        KronosCastLogUI("Opened Wireless TV Cast modal on primary UIWindow (virtual joystick hidden & disabled)");
    });
}

bool MarathonIOS_IsWirelessCastModalOpen(void) {
    return g_wirelessCastModalOpen.load(std::memory_order_acquire);
}

bool MarathonIOS_HasCustomGenericButtonMap(void) {
    MarathonIOS_LoadSavedGenericButtonMap();
    return g_genericCustomMapActive.load(std::memory_order_acquire);
}

void MarathonIOS_ResetGenericButtonMap(void) {
    for (int i = 0; i < kGenericMapSlotCount; ++i) {
        g_genericActionToPhys[i].store(i, std::memory_order_release);
    }
    g_genericCustomMapActive.store(false, std::memory_order_release);
    dispatch_async(GetIOSPrefsIOQueue(), ^{
        NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
        [ud removeObjectForKey:kPrefGenericButtonMap];
        [ud removeObjectForKey:kPrefGenericButtonNames];
    });
}

void MarathonIOS_ResetTouchDiagCounters(void) {
    g_stickStaleResets.store(0u, std::memory_order_release);
    g_stickStalePhase.store(0u, std::memory_order_release);
    g_stickStaleMissing.store(0u, std::memory_order_release);
    g_stickStaleFrame.store(0u, std::memory_order_release);
    g_stickDriftGuards.store(0u, std::memory_order_release);
}

uint32_t MarathonIOS_GetTouchStickStaleResets(void) {
    return g_stickStaleResets.load(std::memory_order_acquire);
}

void MarathonIOS_SetCharacterTheme(int theme) {
    if (theme < MARATHON_THEME_SONIC || theme > MARATHON_THEME_SILVER) {
        theme = MARATHON_THEME_SONIC;
    }
    int prev = g_currentTheme.exchange(theme, std::memory_order_relaxed);
    if (prev == theme) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_overlayView) {
            [g_overlayView applyTheme:theme animated:YES];
        }
        SyncDualSenseThemeOnAllControllers(theme);
    });
}

void MarathonIOS_SetHUDCharacter(int hudCharId) {
    if (hudCharId < MARATHON_HUD_CHAR_NONE || hudCharId > MARATHON_HUD_CHAR_BLAZE) {
        hudCharId = MARATHON_HUD_CHAR_NONE;
    }
    int prev = g_activeHUDChar.exchange(hudCharId, std::memory_order_acq_rel);
    if (prev == hudCharId) return;
    const int theme = g_currentTheme.load(std::memory_order_acquire);
    dispatch_async(dispatch_get_main_queue(), ^{
        SyncDualSenseThemeOnAllControllers(theme);
    });
}

void MarathonIOS_SetPlayerCharacterTheme(uint32_t playerIndex, int theme) {
    if (playerIndex == 0) {
        MarathonIOS_SetCharacterTheme(theme);
        return;
    }
    if (playerIndex != 1) return;
    if (theme < MARATHON_THEME_SONIC || theme > MARATHON_THEME_SILVER) {
        theme = MARATHON_THEME_SONIC;
    }
    int prev = g_p2ControllerTheme.exchange(theme, std::memory_order_acq_rel);
    if (prev == theme) return;
    const int p1Theme = g_currentTheme.load(std::memory_order_acquire);
    dispatch_async(dispatch_get_main_queue(), ^{
        SyncDualSenseThemeOnAllControllers(p1Theme);
    });
}

void MarathonIOS_SetPlayerHUDCharacter(uint32_t playerIndex, int hudCharId) {
    if (playerIndex == 0) {
        MarathonIOS_SetHUDCharacter(hudCharId);
        return;
    }
    if (playerIndex != 1) return;
    if (hudCharId < MARATHON_HUD_CHAR_NONE || hudCharId > MARATHON_HUD_CHAR_BLAZE) {
        hudCharId = MARATHON_HUD_CHAR_NONE;
    }
    int prev = g_p2HUDChar.exchange(hudCharId, std::memory_order_acq_rel);
    if (prev == hudCharId) return;
    const int p1Theme = g_currentTheme.load(std::memory_order_acquire);
    dispatch_async(dispatch_get_main_queue(), ^{
        SyncDualSenseThemeOnAllControllers(p1Theme);
    });
}

void MarathonIOS_SetContextualRTMode(int mode, uint32_t actorIdentityHash) {
    if (mode < MARATHON_CTX_RT_NONE || mode > MARATHON_CTX_RT_ELISE_SHIELD) {
        mode = MARATHON_CTX_RT_NONE;
    }
    if (mode == MARATHON_CTX_RT_NONE) {
        actorIdentityHash = 0u;
    }
    const int prevMode = g_contextRTMode.load(std::memory_order_acquire);
    const uint32_t prevHash = g_contextRTActorHash.load(std::memory_order_acquire);
    if (prevMode == mode && prevHash == actorIdentityHash) {
        return;
    }

    g_contextRTMode.store(mode, std::memory_order_release);
    g_contextRTActorHash.store(actorIdentityHash, std::memory_order_release);

    // Zero-latency auto-unlatch on the calling thread whenever mode or Solaris Super Hedgehog switches!
    g_rtToggleLatched.store(false, std::memory_order_release);
    g_rt.store(g_manualRT.load(std::memory_order_acquire), std::memory_order_release);

    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_overlayView) {
            [g_overlayView setContextualRTMode:mode actorHash:actorIdentityHash];
        }
    });
}

void MarathonIOS_UpdateContextGaugeState(bool validGauge, bool isEmpty, bool fellToEmpty) {
    if (!validGauge) {
        g_contextGaugeEmpty.store(false, std::memory_order_release);
        return;
    }
    g_contextGaugeEmpty.store(isEmpty, std::memory_order_release);
    if (fellToEmpty) {
        g_contextGaugeDepletedSeq.fetch_add(1u, std::memory_order_acq_rel);
    }
    // Immediate auto-unlatch strictly for SilverPsychokinesis & SonicEliseFlameShield (SolarisSuper is excluded)
    if ((isEmpty || fellToEmpty) &&
        MarathonIOS_ModeUsesGaugeAutoUnlatch(g_contextRTMode.load(std::memory_order_acquire)) &&
        g_rtToggleLatched.load(std::memory_order_acquire)) {
        g_rtToggleLatched.store(false, std::memory_order_release);
        g_rt.store(g_manualRT.load(std::memory_order_acquire), std::memory_order_release);
        dispatch_async(dispatch_get_main_queue(), ^{
            if (g_overlayView) {
                [g_overlayView checkContextGaugeDepletionAutoUnlatch];
            }
        });
    }
}

void MarathonIOS_GetVirtualControllerState(MarathonTouchGamepadState* outState) {
    if (!outState) return;
    uint32_t liveBtns = g_buttons.load(std::memory_order_acquire);
    uint8_t  liveLT   = g_lt.load(std::memory_order_acquire);
    uint8_t  liveRT   = (g_rt.load(std::memory_order_acquire) != 0 ||
                         g_rtToggleLatched.load(std::memory_order_acquire)) ? 255 : 0;
    const uint32_t latchedFull = g_pendingLatchMask.exchange(0u, std::memory_order_acq_rel);
    if (latchedFull != 0u) {
        const uint64_t nowUs = TouchMonotonicNowUs();
        const uint64_t latchUs = g_pendingLatchTimeUs.load(std::memory_order_acquire);
        if (latchUs > 0u && nowUs >= latchUs && (nowUs - latchUs) <= kButtonLatchMaxAgeUs) {
            liveBtns |= (latchedFull & 0xFFFFu);
            if (latchedFull & (1u << 16)) liveLT = 255;
            if (latchedFull & (1u << 17)) liveRT = 255;
        }
    }
    outState->buttons      = liveBtns;
    outState->leftTrigger  = liveLT;
    outState->rightTrigger = liveRT;
    outState->thumbLX      = g_lx.load(std::memory_order_acquire);
    outState->thumbLY      = g_ly.load(std::memory_order_acquire);
    outState->thumbRX      = g_rx.load(std::memory_order_acquire);
    outState->thumbRY      = g_ry.load(std::memory_order_acquire);
    ProcessGameplayActionHapticsFromSource(0, *outState, false);
}

void MarathonIOS_ResetVirtualControllerInputs(void) {
    g_buttons.store(0, std::memory_order_release);
    g_pendingLatchMask.store(0u, std::memory_order_release);
    g_prevPublishedFullMask.store(0u, std::memory_order_release);
    g_lt.store(0, std::memory_order_release);
    g_manualRT.store(0, std::memory_order_release);
    g_rtToggleLatched.store(false, std::memory_order_release);
    g_rt.store(0, std::memory_order_release);
    g_lx.store(0, std::memory_order_release);
    g_ly.store(0, std::memory_order_release);
    g_rx.store(0, std::memory_order_release);
    g_ry.store(0, std::memory_order_release);

    if ([NSThread isMainThread]) {
        if (g_overlayView) [g_overlayView resetAllInputs];
    } else {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (g_overlayView) [g_overlayView resetAllInputs];
        });
    }
}

void MarathonIOS_TriggerHapticRumble(uint16_t lowFreqMotor, uint16_t highFreqMotor) {
    if (!g_controllerVibrationEnabled.load(std::memory_order_acquire)) return;
    if (g_hapticsPlayerTalking.load(std::memory_order_acquire)) return;
    float intensity = std::fmin(1.0f, (static_cast<float>(lowFreqMotor) + static_cast<float>(highFreqMotor)) / 65535.0f);
    if (intensity < 0.12f) return;

    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    uint64_t nowMs = static_cast<uint64_t>(ts.tv_sec) * 1000ULL + static_cast<uint64_t>(ts.tv_nsec) / 1000000ULL;
    uint64_t last = g_lastRumbleMs.load(std::memory_order_relaxed);
    if (nowMs - last < 60) return;
    if (!g_lastRumbleMs.compare_exchange_strong(last, nowMs, std::memory_order_relaxed)) return;

    float sharpness = (highFreqMotor > lowFreqMotor) ? 0.78f : 0.35f;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_overlayView && !g_overlayView.hidden &&
            !g_overlayView.gearOnlyControllerMode &&
            !(g_overlayView.tvGamepadMode && g_overlayView.tvPhysicalControllerMode)) {
            [g_overlayView playRumbleHaptic:intensity sharpness:sharpness];
        }
    });
}

bool MarathonIOS_IsFoldableDevice(void) {
    if (g_isFoldableDevice.load(std::memory_order_acquire)) {
        return true;
    }
    if (IsKnownFoldablePhoneModel()) {
        g_isFoldableDevice.store(true, std::memory_order_release);
        return true;
    }
    if ([NSThread isMainThread] && ProbeFoldableDeviceFromActiveScenes()) {
        g_isFoldableDevice.store(true, std::memory_order_release);
        return true;
    }
    return false;
}

bool MarathonIOS_IsDuoInnerDisplaySize(float widthPt, float heightPt) {
    return IsDuoInnerDisplaySize(CGSizeMake(static_cast<CGFloat>(widthPt), static_cast<CGFloat>(heightPt))) ? true : false;
}

unsigned long MarathonIOS_GetAllowedInterfaceOrientationsForWindow(void* uiWindowPtr) {
    if (![NSThread isMainThread]) {
        return static_cast<unsigned long>(UIInterfaceOrientationMaskLandscape);
    }
    UIWindow *win = uiWindowPtr ? (__bridge UIWindow *)uiWindowPtr : nil;
    return static_cast<unsigned long>(KronosAllowedOrientations(win));
}

void MarathonIOS_InstallEarlyDuoHingeObserver(void* uiWindowPtr) {
    UIWindow *win = uiWindowPtr ? (__bridge UIWindow *)uiWindowPtr : nil;
    if ([NSThread isMainThread]) {
        KronosInstallEarlyDuoHingeObserverOnWindow(win);
    } else {
        dispatch_async(dispatch_get_main_queue(), ^{
            KronosInstallEarlyDuoHingeObserverOnWindow(win);
        });
    }
}

bool MarathonIOS_ShouldAllowDuoPortraitForWindow(void* uiWindowPtr) {
    const UIInterfaceOrientationMask mask =
        static_cast<UIInterfaceOrientationMask>(MarathonIOS_GetAllowedInterfaceOrientationsForWindow(uiWindowPtr));
    return ((mask & UIInterfaceOrientationMaskPortrait) != 0);
}

bool MarathonIOS_IsDuoSeatedModeActive(void) {
    return g_duoSeatedModeActive.load(std::memory_order_acquire);
}

bool MarathonIOS_GetDuoSeatedGameViewportRect(float* outX, float* outY, float* outW, float* outH) {
    if (!g_duoSeatedModeActive.load(std::memory_order_acquire)) {
        return false;
    }
    const float w = g_duoGameViewportW.load(std::memory_order_acquire);
    const float h = g_duoGameViewportH.load(std::memory_order_acquire);
    if (w <= 1.0f || h <= 1.0f) {
        return false;
    }
    if (outX) *outX = g_duoGameViewportX.load(std::memory_order_acquire);
    if (outY) *outY = g_duoGameViewportY.load(std::memory_order_acquire);
    if (outW) *outW = w;
    if (outH) *outH = h;
    return true;
}

void MarathonIOS_GetDuoHingeTelemetry(bool* outFoldable, int* outStatus, float* outAngleDeg, bool* outSeatedActive) {
    if (outFoldable) *outFoldable = g_isFoldableDevice.load(std::memory_order_acquire);
    if (outStatus)   *outStatus   = g_duoHingeStatus.load(std::memory_order_acquire);
    if (outAngleDeg) *outAngleDeg = g_duoHingeAngleDeg.load(std::memory_order_acquire);
    if (outSeatedActive) *outSeatedActive = g_duoSeatedModeActive.load(std::memory_order_acquire);
}

void MarathonIOS_OnViewWillTransitionComplete(float widthPt, float heightPt) {
    (void)widthPt;
    (void)heightPt;
    if (![NSThread isMainThread]) {
        dispatch_async(dispatch_get_main_queue(), ^{
            MarathonIOS_OnViewWillTransitionComplete(widthPt, heightPt);
        });
        return;
    }
    @autoreleasepool {
        if (g_overlayView) {
            g_overlayView.pendingLayoutSource = "WILL_TRANSITION_COMPLETE";
            [g_overlayView setNeedsLayout];
            [g_overlayView layoutIfNeeded];
            [g_overlayView syncMetalDrawableSizeIfAspectDriftedForReason:"WILL_TRANSITION_COMPLETE"];
        }
    }
}

} // extern "C"
