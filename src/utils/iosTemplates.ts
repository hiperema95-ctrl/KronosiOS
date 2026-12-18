/**
 * Native iOS (Objective-C++, CMake, Info.plist, Entitlements) clean-room templates
 * for sonicnext-dev/MarathonRecomp v1.0.0.
 *
 * Key architectural upgrades over third-party forks:
 * - Direct .xiso / .iso selection in the base-game launcher step (no PC extraction required)
 * - Streaming pread() ISOFileSystem avoiding 6+ GB mmap virtual address exhaustion on iOS
 * - Separate DLC step preserving upstream 7-pack STFS/XContent & folder validation
 * - Full NFD-Extended multi-file/multi-folder UIDocumentPickerViewController bridge
 * - Native Metal 3 via Plume (or optional MoltenVK), CoreHaptics Xbox 360 touch controller,
 *   and zero-copyright public repository structure.
 */

export interface MarathonIosTemplateParams {
  appName: string;
  bundleId: string;
  appVersion: string;
  deploymentTarget: '17.0' | '17.4' | '18.0';
  rendererBackend: 'metal3-native' | 'moltenvk-metal3';
  enable120HzProMotion: boolean;
  enableIncreasedMemoryLimit: boolean;
  enableVirtualGamepad: boolean;
  enableDirectXisoImport: boolean;
  enableFileSharingApp: boolean;
  targetInstaller: 'both' | 'feather' | 'livecontainer';
}

export function generateInfoPlist(p: MarathonIosTemplateParams): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>en</string>
    <key>CFBundleLocalizations</key>
    <array>
        <string>en</string>
        <string>it</string>
        <string>ja</string>
        <string>de</string>
        <string>fr</string>
        <string>es</string>
        <string>pt</string>
        <string>zh-Hans</string>
        <string>zh-Hant</string>
        <string>ko</string>
        <string>ru</string>
        <string>nl</string>
        <string>pl</string>
        <string>tr</string>
        <string>ar</string>
    </array>
    <key>CFBundleDisplayName</key>
    <string>${p.appName}</string>
    <key>CFBundleExecutable</key>
    <string>MarathonRecomp</string>
    <key>CFBundleIdentifier</key>
    <string>${p.bundleId}</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>${p.appName}</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>${p.appVersion}</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>CFBundleIconName</key>
    <string>AppIcon</string>
    <key>CFBundleIcons</key>
    <dict>
        <key>CFBundlePrimaryIcon</key>
        <dict>
            <key>CFBundleIconName</key>
            <string>AppIcon</string>
            <key>CFBundleIconFiles</key>
            <array>
                <string>AppIcon60x60</string>
            </array>
        </dict>
    </dict>
    <key>CFBundleIcons~ipad</key>
    <dict>
        <key>CFBundlePrimaryIcon</key>
        <dict>
            <key>CFBundleIconName</key>
            <string>AppIcon</string>
            <key>CFBundleIconFiles</key>
            <array>
                <string>AppIcon60x60</string>
                <string>AppIcon76x76</string>
            </array>
        </dict>
    </dict>
    <key>LSRequiresIPhoneOS</key>
    <true/>
    <key>MinimumOSVersion</key>
    <string>${p.deploymentTarget}</string>
    <key>UIDeviceFamily</key>
    <array>
        <integer>1</integer>
        <integer>2</integer>
    </array>
    <key>UILaunchScreen</key>
    <dict/>
    <key>UIApplicationSupportsIndirectInputEvents</key>
    <true/>
    <key>UIRequiredDeviceCapabilities</key>
    <array>
        <string>arm64</string>
        <string>metal</string>
    </array>
    <key>UIRequiresFullScreen</key>
    <true/>
    <key>UIStatusBarHidden</key>
    <true/>
    <key>UIViewControllerBasedStatusBarAppearance</key>
    <false/>
    <key>UISupportedInterfaceOrientations</key>
    <array>
        <string>UIInterfaceOrientationLandscapeLeft</string>
        <string>UIInterfaceOrientationLandscapeRight</string>
    </array>
    <key>UISupportedInterfaceOrientations~ipad</key>
    <array>
        <string>UIInterfaceOrientationLandscapeLeft</string>
        <string>UIInterfaceOrientationLandscapeRight</string>
    </array>
    <key>CADisableMinimumFrameDurationOnPhone</key>
    <${p.enable120HzProMotion ? 'true' : 'false'}/>
    <key>LSSupportsGameMode</key>
    <true/>
    <key>UIFileSharingEnabled</key>
    <${p.enableFileSharingApp ? 'true' : 'false'}/>
    <key>LSSupportsOpeningDocumentsInPlace</key>
    <${p.enableFileSharingApp ? 'true' : 'false'}/>
    <key>UISupportsDocumentBrowser</key>
    <false/>
    <key>GCSupportsControllerUserInteraction</key>
    <true/>
    <key>GCSupportedGameControllers</key>
    <array>
        <dict>
            <key>ProfileName</key>
            <string>ExtendedGamepad</string>
        </dict>
    </array>
    <key>NSBluetoothAlwaysUsageDescription</key>
    <string>Used to detect and connect wireless Bluetooth game controllers.</string>
    <key>NSBluetoothPeripheralUsageDescription</key>
    <string>Used to detect and connect wireless Bluetooth game controllers.</string>
    <key>NSLocalNetworkUsageDescription</key>
    <string>Used to host the local Wi-Fi / Hotspot 2-Player browser controller and live game screen stream.</string>
    <key>UTImportedTypeDeclarations</key>
    <array>
        <dict>
            <key>UTTypeIdentifier</key>
            <string>com.marathonrecomp.xbox360-xiso</string>
            <key>UTTypeDescription</key>
            <string>Xbox 360 XISO Disc Image</string>
            <key>UTTypeConformsTo</key>
            <array>
                <string>public.disk-image</string>
                <string>public.data</string>
            </array>
            <key>UTTypeTagSpecification</key>
            <dict>
                <key>public.filename-extension</key>
                <array>
                    <string>xiso</string>
                    <string>iso</string>
                </array>
            </dict>
        </dict>
    </array>
</dict>
</plist>
`;
}

export function generateEntitlementsPlist(p: MarathonIosTemplateParams): string {
  const memEntries = p.enableIncreasedMemoryLimit
    ? `    <key>com.apple.developer.kernel.increased-memory-limit</key>
    <true/>
    <key>com.apple.developer.kernel.extended-virtual-addressing</key>
    <true/>
    <key>get-task-allow</key>
    <true/>`
    : `    <key>com.apple.developer.kernel.extended-virtual-addressing</key>
    <true/>
    <key>get-task-allow</key>
    <true/>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${memEntries}
</dict>
</plist>
`;
}

export function generateNfdHeader(): string {
  return `// Clean-room Native File Dialog Extended (NFD) compatible header for iOS 17+
// Implements single and multi-selection file/folder APIs used by MarathonRecomp v1.0.0 installer_wizard.cpp
#pragma once

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef char nfdu8char_t;
typedef nfdu8char_t nfdnchar_t;
typedef size_t nfdfiltersize_t;
typedef size_t nfdpathsetsize_t;

typedef struct {
    const nfdu8char_t* name;
    const nfdu8char_t* spec;
} nfdu8filteritem_t;

typedef nfdu8filteritem_t nfdnfilteritem_t;
typedef void nfdpathset_t;

typedef enum {
    NFD_ERROR = 0,
    NFD_OKAY = 1,
    NFD_CANCEL = 2
} nfdresult_t;

nfdresult_t NFD_Init(void);
void NFD_Quit(void);
const char* NFD_GetError(void);
void NFD_ClearError(void);

void NFD_FreePathU8(nfdu8char_t* filePath);
#define NFD_FreePathN NFD_FreePathU8

nfdresult_t NFD_OpenDialogU8(
    nfdu8char_t** outPath,
    const nfdu8filteritem_t* filterList,
    nfdfiltersize_t filterCount,
    const nfdu8char_t* defaultPath
);

nfdresult_t NFD_PickFolderU8(
    nfdu8char_t** outPath,
    const nfdu8char_t* defaultPath
);

nfdresult_t NFD_OpenDialogMultipleN(
    const nfdpathset_t** outPaths,
    const nfdnfilteritem_t* filterList,
    nfdfiltersize_t filterCount,
    const nfdnchar_t* defaultPath
);

nfdresult_t NFD_PickFolderMultipleN(
    const nfdpathset_t** outPaths,
    const nfdnchar_t* defaultPath
);

typedef struct {
    size_t type;
    void* handle;
} nfdwindowhandle_t;

typedef struct {
    const nfdu8filteritem_t* filterList;
    nfdfiltersize_t filterCount;
    const nfdu8char_t* defaultPath;
    const nfdu8char_t* defaultName;
    nfdwindowhandle_t parentWindow;
} nfdsavedialogu8args_t;

nfdresult_t NFD_SaveDialogU8_With(
    nfdu8char_t** outPath,
    const nfdsavedialogu8args_t* args
);

nfdresult_t NFD_PathSet_GetCount(const nfdpathset_t* pathSet, nfdpathsetsize_t* count);
nfdresult_t NFD_PathSet_GetPathN(const nfdpathset_t* pathSet, nfdpathsetsize_t index, nfdnchar_t** outPath);
void NFD_PathSet_FreePathN(nfdnchar_t* filePath);
void NFD_PathSet_Free(const nfdpathset_t* pathSet);

// iOS-specific helper: sets launcher hint so SelectGame prioritizes direct .xiso/.iso
// while SelectDLC allows multi-selection of Xbox 360 STFS DLC packages or folders.
typedef enum {
    MARATHON_IOS_PICKER_MODE_GENERIC = 0,
    MARATHON_IOS_PICKER_MODE_GAME_XISO = 1,
    MARATHON_IOS_PICKER_MODE_DLC_SEPARATE = 2
} MarathonIOSPickerMode;

void MarathonIOS_SetPickerMode(MarathonIOSPickerMode mode);

#ifdef __cplusplus
}
#endif
`;
}

export function generateNfdIosMm(p: MarathonIosTemplateParams): string {
  return `// Clean-room iOS UIDocumentPickerViewController bridge for MarathonRecomp v1.0.0
// Inspired by hiperema95-ctrl/edgyios:
// - Direct .xiso / .iso selection in SelectGame (no external unpacking required!)
// - Zero-copy local detection inside Documents/MarathonRecomp/
// - APFS O(1) clone/move via asCopy:YES for Feather & LiveContainer compatibility
// - Full multi-file & folder support for separate Xbox 360 DLC installation in SelectDLC

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <nfd.h>

#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

struct MarathonPathSet {
    std::vector<std::string> paths;
};

static std::string g_lastNfdError;
static MarathonIOSPickerMode g_pickerMode = MARATHON_IOS_PICKER_MODE_GENERIC;

extern "C" void MarathonIOS_SetPickerMode(MarathonIOSPickerMode mode) {
    g_pickerMode = mode;
}

static char* DuplicateCString(const std::string& str) {
    char* copy = static_cast<char*>(std::malloc(str.size() + 1));
    if (!copy) return nullptr;
    std::memcpy(copy, str.c_str(), str.size() + 1);
    return copy;
}

@interface MarathonDocumentPickerDelegate : NSObject <UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate>
@property (nonatomic, assign) BOOL pickFolder;
@property (nonatomic, assign) BOOL usedCopyMode;
@property (nonatomic, assign) BOOL finished;
@property (nonatomic, assign) BOOL cancelled;
@property (nonatomic, strong) NSMutableArray<NSString *> *resolvedPaths;
@end

@implementation MarathonDocumentPickerDelegate

- (instancetype)init {
    self = [super init];
    if (self) {
        _resolvedPaths = [NSMutableArray array];
    }
    return self;
}

- (void)finishCancelled:(BOOL)cancelled {
    self.cancelled = cancelled;
    self.finished = YES;
}

- (NSString *)stageURLForMarathon:(NSURL *)url {
    if (!url) return nil;
    BOOL accessed = [url startAccessingSecurityScopedResource];
    NSFileManager *fm = [NSFileManager defaultManager];
    NSURL *docs = [[fm URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];

    NSString *subDir = (g_pickerMode == MARATHON_IOS_PICKER_MODE_DLC_SEPARATE)
        ? @"MarathonRecomp/imports/dlc"
        : @"MarathonRecomp/imports/game";
    NSURL *importDir = [docs URLByAppendingPathComponent:subDir isDirectory:YES];
    [fm createDirectoryAtURL:importDir withIntermediateDirectories:YES attributes:nil error:nil];

    NSString *resolved = nil;
    // 1. Already inside Documents/ -> use directly with zero extra disk usage
    if ([url.path hasPrefix:docs.path]) {
        resolved = url.path;
    } else if (self.pickFolder) {
        // 2. Folder picker uses asCopy:NO -> retain security-scoped access directly without copying gigabytes on main thread
        if (accessed) {
            static NSMutableArray<NSURL *> *g_retainedScopedURLs = nil;
            if (!g_retainedScopedURLs) g_retainedScopedURLs = [NSMutableArray array];
            [g_retainedScopedURLs addObject:url];
        }
        resolved = url.path;
    } else {
        NSURL *destURL = [importDir URLByAppendingPathComponent:url.lastPathComponent];
        [fm removeItemAtURL:destURL error:nil];
        NSError *fsErr = nil;

        // 3. With asCopy:YES iOS already creates an APFS CoW clone in tmp/Inbox;
        //    moveItemAtURL is O(1) instant even for 6.5 GB Xbox 360 .xiso images!
        if (self.usedCopyMode && [fm moveItemAtURL:url toURL:destURL error:&fsErr]) {
            resolved = destURL.path;
        } else if ([fm copyItemAtURL:url toURL:destURL error:&fsErr]) {
            resolved = destURL.path;
        } else {
            // 4. Fallback: retain security-scoped URL directly
            if (accessed) {
                static NSMutableArray<NSURL *> *g_retainedScopedURLs = nil;
                if (!g_retainedScopedURLs) g_retainedScopedURLs = [NSMutableArray array];
                [g_retainedScopedURLs addObject:url];
            }
            resolved = url.path;
        }
    }

    if (accessed && ![resolved isEqualToString:url.path]) {
        [url stopAccessingSecurityScopedResource];
    }
    return resolved;
}

- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    for (NSURL *url in urls) {
        NSString *staged = [self stageURLForMarathon:url];
        if (staged.length > 0) {
            [self.resolvedPaths addObject:staged];
        }
    }
    [self finishCancelled:(self.resolvedPaths.count == 0)];
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
    [self finishCancelled:YES];
}

- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController {
    [self finishCancelled:YES];
}

@end

static UIViewController* GetTopViewController(void) {
    UIWindow *keyWindow = nil;
    for (UIScene *scene in [UIApplication sharedApplication].connectedScenes) {
        if (scene.activationState == UISceneActivationStateForegroundActive &&
            [scene isKindOfClass:[UIWindowScene class]]) {
            UIWindowScene *ws = (UIWindowScene *)scene;
            if (![ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
            for (UIWindow *w in ws.windows) {
                if (w.isKeyWindow) { keyWindow = w; break; }
            }
            if (!keyWindow) keyWindow = ws.windows.firstObject;
        }
    }
    UIViewController *top = keyWindow.rootViewController;
    while (top.presentedViewController) {
        top = top.presentedViewController;
    }
    return top;
}

static NSArray<NSURL *> *ScanLocalXisoCandidates(void) {
    NSMutableArray<NSURL *> *found = [NSMutableArray array];
    NSFileManager *fm = [NSFileManager defaultManager];
    NSURL *docs = [[fm URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
    if (!docs) return found;

    NSArray<NSURL *> *dirs = @[
        docs,
        [docs URLByAppendingPathComponent:@"MarathonRecomp" isDirectory:YES],
        [docs URLByAppendingPathComponent:@"MarathonRecomp/imports/game" isDirectory:YES]
    ];

    for (NSURL *dir in dirs) {
        NSArray<NSURL *> *items = [fm contentsOfDirectoryAtURL:dir
                                    includingPropertiesForKeys:@[NSURLIsDirectoryKey]
                                                       options:NSDirectoryEnumerationSkipsHiddenFiles
                                                         error:nil];
        for (NSURL *item in items) {
            NSNumber *isDir = nil;
            [item getResourceValue:&isDir forKey:NSURLIsDirectoryKey error:nil];
            if (isDir.boolValue) continue;
            NSString *ext = item.pathExtension.lowercaseString;
            if ([ext isEqualToString:@"xiso"] || [ext isEqualToString:@"iso"]) {
                [found addObject:item];
            }
        }
    }
    return found;
}

static MarathonDocumentPickerDelegate *g_activeDelegate = nil;

static nfdresult_t RunIOSPicker(std::vector<std::string>& outPaths, BOOL folderMode, BOOL allowMultiple) {
    outPaths.clear();

    MarathonDocumentPickerDelegate *delegate = [[MarathonDocumentPickerDelegate alloc] init];
    delegate.pickFolder = folderMode;
    delegate.usedCopyMode = !folderMode;
    delegate.finished = NO;
    delegate.cancelled = YES;
    g_activeDelegate = delegate;

    void (^presentSystemPicker)(UIViewController *) = ^(UIViewController *presenter) {
        NSArray<UTType *> *types = folderMode
            ? @[UTTypeFolder]
            : @[UTTypeDiskImage, UTTypeData, UTTypeContent, UTTypeItem];

        UIDocumentPickerViewController *picker =
            [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:types asCopy:!folderMode];
        picker.delegate = delegate;
        picker.allowsMultipleSelection = allowMultiple;
        picker.modalPresentationStyle = UIModalPresentationFormSheet;
        picker.presentationController.delegate = delegate;
        [presenter presentViewController:picker animated:YES completion:nil];
    };

    dispatch_async(dispatch_get_main_queue(), ^{
        UIViewController *presenter = GetTopViewController();
        if (!presenter) {
            g_lastNfdError = "No active UIViewController found to present Files picker";
            [delegate finishCancelled:YES];
            return;
        }

${p.enableDirectXisoImport ? `        // Direct XISO quick-select sheet (edgyios pattern):
        // If user already placed a Sonic '06 .xiso/.iso in Files -> On My iPhone -> MarathonRecomp,
        // offer instant zero-copy selection without duplicating 6.5 GB!
        if (!folderMode && g_pickerMode == MARATHON_IOS_PICKER_MODE_GAME_XISO) {
            NSArray<NSURL *> *localIsos = ScanLocalXisoCandidates();
            if (localIsos.count > 0) {
                auto localizedNfd = ^NSString *(NSString *key) {
                    static NSDictionary<NSString *, NSDictionary<NSString *, NSString *> *> *s_nfdTable = nil;
                    static dispatch_once_t onceToken;
                    dispatch_once(&onceToken, ^{
                        s_nfdTable = @{
                            @"en": @{
                                @"title": @"Select XISO / ISO Image",
                                @"msg": @"Xbox 360 disc images found in Documents/MarathonRecomp. Select the .xiso directly without extracting:",
                                @"browse": @"Browse Files App (.xiso / .iso)...",
                                @"cancel": @"Cancel"
                            },
                            @"it": @{
                                @"title": @"Seleziona Immagine XISO / ISO",
                                @"msg": @"Trovati file Xbox 360 in Documenti/MarathonRecomp. Seleziona direttamente il file .xiso senza scompattarlo:",
                                @"browse": @"Sfoglia App File (.xiso / .iso)...",
                                @"cancel": @"Annulla"
                            },
                            @"ja": @{
                                @"title": @"XISO / ISO イメージを選択",
                                @"msg": @"Documents/MarathonRecomp に Xbox 360 ファイルが見つかりました。展開せずに .xiso を直接選択できます:",
                                @"browse": @"「ファイル」アプリを参照 (.xiso / .iso)...",
                                @"cancel": @"キャンセル"
                            },
                            @"de": @{
                                @"title": @"XISO-/ISO-Abbild auswählen",
                                @"msg": @"Xbox-360-Dateien in Dokumente/MarathonRecomp gefunden. Wähle die .xiso-Datei direkt ohne Entpacken:",
                                @"browse": @"Dateien-App durchsuchen (.xiso / .iso)...",
                                @"cancel": @"Abbrechen"
                            },
                            @"fr": @{
                                @"title": @"Sélectionner une image XISO / ISO",
                                @"msg": @"Fichiers Xbox 360 trouvés dans Documents/MarathonRecomp. Sélectionnez directement le fichier .xiso sans l'extraire :",
                                @"browse": @"Parcourir l'app Fichiers (.xiso / .iso)...",
                                @"cancel": @"Annuler"
                            },
                            @"es": @{
                                @"title": @"Seleccionar imagen XISO / ISO",
                                @"msg": @"Se encontraron archivos de Xbox 360 en Documentos/MarathonRecomp. Selecciona el .xiso directamente sin extraer:",
                                @"browse": @"Explorar app Archivos (.xiso / .iso)...",
                                @"cancel": @"Cancelar"
                            },
                            @"pt": @{
                                @"title": @"Selecionar imagem XISO / ISO",
                                @"msg": @"Arquivos de Xbox 360 encontrados em Documentos/MarathonRecomp. Selecione o .xiso diretamente sem extrair:",
                                @"browse": @"Explorar app Arquivos (.xiso / .iso)...",
                                @"cancel": @"Cancelar"
                            },
                            @"zh-Hans": @{
                                @"title": @"选择 XISO / ISO 镜像",
                                @"msg": @"在“文稿/MarathonRecomp”中找到 Xbox 360 文件。无需解压即可直接选择 .xiso 文件：",
                                @"browse": @"浏览“文件”App (.xiso / .iso)...",
                                @"cancel": @"取消"
                            },
                            @"zh-Hant": @{
                                @"title": @"選擇 XISO / ISO 映像檔",
                                @"msg": @"在「文件/MarathonRecomp」找到 Xbox 360 檔案。無需解壓即可直接選擇 .xiso 檔案：",
                                @"browse": @"瀏覽「檔案」App (.xiso / .iso)...",
                                @"cancel": @"取消"
                            },
                            @"ko": @{
                                @"title": @"XISO / ISO 이미지 선택",
                                @"msg": @"Documents/MarathonRecomp에서 Xbox 360 파일을 찾았습니다. 압축 해제 없이 .xiso를 바로 선택하세요:",
                                @"browse": @"파일 앱 찾아보기 (.xiso / .iso)...",
                                @"cancel": @"취소"
                            },
                            @"ru": @{
                                @"title": @"Выбрать образ XISO / ISO",
                                @"msg": @"В Documents/MarathonRecomp найдены файлы Xbox 360. Выберите .xiso напрямую без распаковки:",
                                @"browse": @"Открыть «Файлы» (.xiso / .iso)...",
                                @"cancel": @"Отмена"
                            },
                            @"nl": @{
                                @"title": @"XISO- / ISO-image kiezen",
                                @"msg": @"Xbox 360-bestanden gevonden in Documenten/MarathonRecomp. Selecteer het .xiso-bestand direct zonder uitpakken:",
                                @"browse": @"Bladeren in Bestanden-app (.xiso / .iso)...",
                                @"cancel": @"Annuleren"
                            },
                            @"pl": @{
                                @"title": @"Wybierz obraz XISO / ISO",
                                @"msg": @"Znaleziono pliki Xbox 360 w Dokumenty/MarathonRecomp. Wybierz plik .xiso bezpośrednio bez rozpakowywania:",
                                @"browse": @"Przeglądaj aplikację Pliki (.xiso / .iso)...",
                                @"cancel": @"Anuluj"
                            },
                            @"tr": @{
                                @"title": @"XISO / ISO Görüntüsü Seç",
                                @"msg": @"Belgeler/MarathonRecomp içinde Xbox 360 dosyaları bulundu. Çıkarmadan doğrudan .xiso dosyasını seçin:",
                                @"browse": @"Dosyalar Uygulamasına Göz At (.xiso / .iso)...",
                                @"cancel": @"İptal"
                            },
                            @"ar": @{
                                @"title": @"اختر ملف XISO / ISO",
                                @"msg": @"تم العثور على ملفات Xbox 360 في Documents/MarathonRecomp. اختر ملف .xiso مباشرة دون فك الضغط:",
                                @"browse": @"تصفح تطبيق الملفات (.xiso / .iso)...",
                                @"cancel": @"إلغاء"
                            }
                        };
                    });
                    NSString *lang = @"en";
                    for (NSString *raw in [NSLocale preferredLanguages]) {
                        NSString *l = raw.lowercaseString;
                        if ([l hasPrefix:@"it"]) { lang = @"it"; break; }
                        if ([l hasPrefix:@"ja"]) { lang = @"ja"; break; }
                        if ([l hasPrefix:@"de"]) { lang = @"de"; break; }
                        if ([l hasPrefix:@"fr"]) { lang = @"fr"; break; }
                        if ([l hasPrefix:@"es"]) { lang = @"es"; break; }
                        if ([l hasPrefix:@"pt"]) { lang = @"pt"; break; }
                        if ([l hasPrefix:@"zh-hant"] || [l hasPrefix:@"zh-tw"] || [l hasPrefix:@"zh-hk"] || [l hasPrefix:@"zh-mo"]) { lang = @"zh-Hant"; break; }
                        if ([l hasPrefix:@"zh"]) { lang = @"zh-Hans"; break; }
                        if ([l hasPrefix:@"ko"]) { lang = @"ko"; break; }
                        if ([l hasPrefix:@"ru"]) { lang = @"ru"; break; }
                        if ([l hasPrefix:@"nl"]) { lang = @"nl"; break; }
                        if ([l hasPrefix:@"pl"]) { lang = @"pl"; break; }
                        if ([l hasPrefix:@"tr"]) { lang = @"tr"; break; }
                        if ([l hasPrefix:@"ar"]) { lang = @"ar"; break; }
                        if ([l hasPrefix:@"en"]) { lang = @"en"; break; }
                    }
                    return s_nfdTable[lang][key] ?: s_nfdTable[@"en"][key] ?: key;
                };

                UIAlertController *sheet = [UIAlertController
                    alertControllerWithTitle:localizedNfd(@"title")
                                     message:localizedNfd(@"msg")
                              preferredStyle:UIAlertControllerStyleActionSheet];
                for (NSURL *isoURL in localIsos) {
                    UIAlertAction *pickLocal = [UIAlertAction
                        actionWithTitle:isoURL.lastPathComponent
                                  style:UIAlertActionStyleDefault
                                handler:^(__unused UIAlertAction *action) {
                                    [delegate.resolvedPaths addObject:isoURL.path];
                                    [delegate finishCancelled:NO];
                                }];
                    [sheet addAction:pickLocal];
                }
                [sheet addAction:[UIAlertAction
                    actionWithTitle:localizedNfd(@"browse")
                              style:UIAlertActionStyleDefault
                            handler:^(__unused UIAlertAction *action) {
                                presentSystemPicker(presenter);
                            }]];
                [sheet addAction:[UIAlertAction
                    actionWithTitle:localizedNfd(@"cancel")
                              style:UIAlertActionStyleCancel
                            handler:^(__unused UIAlertAction *action) {
                                [delegate finishCancelled:YES];
                            }]];
                if (sheet.popoverPresentationController) {
                    sheet.popoverPresentationController.sourceView = presenter.view;
                    sheet.popoverPresentationController.sourceRect = CGRectMake(
                        CGRectGetMidX(presenter.view.bounds),
                        CGRectGetMidY(presenter.view.bounds), 1, 1);
                }
                [presenter presentViewController:sheet animated:YES completion:nil];
                return;
            }
        }` : `        // Standard system document picker`}

        presentSystemPicker(presenter);
    });

    // Pump runloop safely until picker completes (called from MarathonRecomp installer thread/main)
    while (!delegate.finished) {
        if ([NSThread isMainThread]) {
            [[NSRunLoop currentRunLoop] runMode:NSDefaultRunLoopMode
                                     beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.02]];
        } else {
            [NSThread sleepForTimeInterval:0.02];
        }
    }

    nfdresult_t result = NFD_CANCEL;
    if (!delegate.cancelled && delegate.resolvedPaths.count > 0) {
        for (NSString *path in delegate.resolvedPaths) {
            outPaths.emplace_back(path.fileSystemRepresentation);
        }
        result = NFD_OKAY;
    }

    g_activeDelegate = nil;
    return result;
}

extern "C" {

nfdresult_t NFD_Init(void) {
    g_lastNfdError.clear();
    return NFD_OKAY;
}

void NFD_Quit(void) {}

const char* NFD_GetError(void) {
    return g_lastNfdError.empty() ? nullptr : g_lastNfdError.c_str();
}

void NFD_ClearError(void) {
    g_lastNfdError.clear();
}

void NFD_FreePathU8(nfdu8char_t* filePath) {
    std::free(filePath);
}

nfdresult_t NFD_OpenDialogU8(
    nfdu8char_t** outPath,
    const nfdu8filteritem_t*,
    nfdfiltersize_t,
    const nfdu8char_t*
) {
    if (!outPath) return NFD_ERROR;
    *outPath = nullptr;
    std::vector<std::string> picked;
    auto res = RunIOSPicker(picked, NO, NO);
    if (res == NFD_OKAY && !picked.empty()) {
        *outPath = DuplicateCString(picked.front());
        return *outPath ? NFD_OKAY : NFD_ERROR;
    }
    return res;
}

nfdresult_t NFD_PickFolderU8(nfdu8char_t** outPath, const nfdu8char_t*) {
    if (!outPath) return NFD_ERROR;
    *outPath = nullptr;
    std::vector<std::string> picked;
    auto res = RunIOSPicker(picked, YES, NO);
    if (res == NFD_OKAY && !picked.empty()) {
        *outPath = DuplicateCString(picked.front());
        return *outPath ? NFD_OKAY : NFD_ERROR;
    }
    return res;
}

nfdresult_t NFD_OpenDialogMultipleN(
    const nfdpathset_t** outPaths,
    const nfdnfilteritem_t*,
    nfdfiltersize_t,
    const nfdnchar_t*
) {
    if (!outPaths) return NFD_ERROR;
    *outPaths = nullptr;
    auto* set = new MarathonPathSet();
    BOOL allowMulti = (g_pickerMode == MARATHON_IOS_PICKER_MODE_DLC_SEPARATE) ? YES : NO;
    auto res = RunIOSPicker(set->paths, NO, allowMulti);
    if (res == NFD_OKAY && !set->paths.empty()) {
        *outPaths = set;
        return NFD_OKAY;
    }
    delete set;
    return res;
}

nfdresult_t NFD_PickFolderMultipleN(const nfdpathset_t** outPaths, const nfdnchar_t*) {
    if (!outPaths) return NFD_ERROR;
    *outPaths = nullptr;
    auto* set = new MarathonPathSet();
    auto res = RunIOSPicker(set->paths, YES, YES);
    if (res == NFD_OKAY && !set->paths.empty()) {
        *outPaths = set;
        return NFD_OKAY;
    }
    delete set;
    return res;
}

nfdresult_t NFD_SaveDialogU8_With(
    nfdu8char_t** outPath,
    const nfdsavedialogu8args_t* args
) {
    (void)args;
    if (outPath) {
        *outPath = nullptr;
    }
    return NFD_CANCEL;
}

nfdresult_t NFD_PathSet_GetCount(const nfdpathset_t* pathSet, nfdpathsetsize_t* count) {
    if (!pathSet || !count) return NFD_ERROR;
    auto* set = static_cast<const MarathonPathSet*>(pathSet);
    *count = set->paths.size();
    return NFD_OKAY;
}

nfdresult_t NFD_PathSet_GetPathN(const nfdpathset_t* pathSet, nfdpathsetsize_t index, nfdnchar_t** outPath) {
    if (!pathSet || !outPath) return NFD_ERROR;
    auto* set = static_cast<const MarathonPathSet*>(pathSet);
    if (index >= set->paths.size()) return NFD_ERROR;
    *outPath = DuplicateCString(set->paths[index]);
    return *outPath ? NFD_OKAY : NFD_ERROR;
}

void NFD_PathSet_FreePathN(nfdnchar_t* filePath) {
    std::free(filePath);
}

void NFD_PathSet_Free(const nfdpathset_t* pathSet) {
    delete static_cast<const MarathonPathSet*>(pathSet);
}

} // extern "C"
`;
}

export function generateIosPlatformMm(): string {
  return `// Clean-room iOS OS Platform Implementation for MarathonRecomp v1.0.0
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
#include <ios_mod_manager.h>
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
    const BOOL wantPaused = (suspended || (MarathonIOS_IsModRuntimeActive() && fps < 100)) ? YES : NO;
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
extern "C" void MarathonIOS_AudioSuspendOutput(void) __attribute__((weak));
extern "C" bool MarathonIOS_AudioRestartOutput(bool forceReopen) __attribute__((weak));
extern "C" bool MarathonIOS_AudioIsOutputRunning(void) __attribute__((weak));

static std::atomic<bool> g_audioSessionInterrupted{false};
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
    for (size_t i = 0; src[i] != '\\0' && out.size() < maxChars; ++i) {
        unsigned char c = static_cast<unsigned char>(src[i]);
        if (c == '\\r' || c == '\\n' || c == '\\t') {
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
    if (g_appSuspended.load(std::memory_order_acquire)) {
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
        if (g_appSuspended.load(std::memory_order_acquire)) {
            return;
        }
        const bool interrupted = g_audioSessionInterrupted.load(std::memory_order_acquire);
        const bool outputStopped = (MarathonIOS_AudioIsOutputRunning != nullptr) && !MarathonIOS_AudioIsOutputRunning();
        if (interrupted || outputStopped) {
            TriggerIOSAudioRecovery(safeReason, true);
        }
    });
}

static void WriteRawLogLocked(const char* tag, const char* msg) {
    uint64_t now = MonotonicNowMs();
    uint64_t boot = g_bootMonotonicMs.load(std::memory_order_relaxed);
    double elapsedSec = (now >= boot) ? (static_cast<double>(now - boot) / 1000.0) : 0.0;
    DiagRecordLogLine(elapsedSec, tag, msg);
    if (!g_logFile) return;
    std::fprintf(g_logFile, "[+%8.3fs][T:%06llx][%s] %s\\n",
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

static void SignalCrashHandler(int sig) {
    int fd = g_logFd;
    if (fd >= 0) {
        char hdr[160];
        std::snprintf(hdr, sizeof(hdr),
                      "\\n================ FATAL SIGNAL %d ================\\n"
                      "MainPhase=%s | RenderPhase=%s | Frames=%llu\\n",
                      sig,
                      g_lastMainPhase.load(std::memory_order_relaxed),
                      g_lastRenderPhase.load(std::memory_order_relaxed),
                      static_cast<unsigned long long>(g_hbFrameCount.load(std::memory_order_relaxed)));
        SafeWriteFd(fd, hdr);
        void* frames[64];
        int count = backtrace(frames, 64);
        backtrace_symbols_fd(frames, count, fd);
        SafeWriteFd(fd, "================ END SIGNAL ================\\n");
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
                 "\\n================ FREEZE WATCHDOG: STALL %llums (frames=%llu) ================\\n"
                 "MainPhase=%s (age=%llums) | RenderPhase=%s (age=%llums)\\n",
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
        std::fprintf(g_logFile, "Active Mach threads: %u\\n", static_cast<unsigned int>(threadCount));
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
                             "  [T#%02u port=0x%x state=%d cpu=%d] PC=%s | LR=%s\\n",
                             static_cast<unsigned int>(i),
                             static_cast<unsigned int>(threads[i]),
                             runState, cpuUsage, pcSym, lrSym);
            } else {
                std::fprintf(g_logFile, "  [T#%02u port=0x%x state=%d cpu=%d] (thread_get_state unavailable)\\n",
                             static_cast<unsigned int>(i),
                             static_cast<unsigned int>(threads[i]),
                             runState, cpuUsage);
            }
#else
            std::fprintf(g_logFile, "  [T#%02u port=0x%x state=%d cpu=%d]\\n",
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
        std::fprintf(g_logFile, "task_threads failed: kr=%d\\n", static_cast<int>(kr));
    }
    mach_port_deallocate(mach_task_self(), selfThread);

    std::fprintf(g_logFile, "================ END FREEZE WATCHDOG ================\\n");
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
            CheckIOSAudioHealthOnForeground("DidBecomeActive");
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
            if (relevantRouteShift && !g_appSuspended.load(std::memory_order_acquire)) {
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
    NSString *appVerStr = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"1.0.0";
    NSString *buildNumStr = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @"1";

    {
        std::lock_guard<std::mutex> lock(g_logFileMutex);
        g_logFile = std::fopen(logPath.c_str(), "wb");
        if (g_logFile) {
            g_logFd = fileno(g_logFile);
            std::fprintf(g_logFile,
                         "=== MarathonRecomp iOS Debug Log ===\\n"
                         "App: v%s (build %s) | BundleID: %s\\n"
                         "Device: %s | iOS %ld.%ld.%ld | RAM: %llu MiB\\n"
                         "LogPath: %s\\n"
                         "====================================\\n",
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
                         "=== MarathonRecomp iOS Performance & FrameGen Telemetry Log ===\\n"
                         "App=v%s (build %s) | Device=%s | iOS=%ld.%ld.%ld | RAM=%lluMiB | BundleID=%s\\n"
                         "Screen=%.0fx%.0fpt nativeScale=%.2fx (%.0fx%.0fpx) maxFPS=%dHz | Plist120Hz=%d | LowPowerMode=%d\\n"
                         "PerfLogPath=%s\\n"
                         "Columns: [t] baseFPS outFPS(plume/pacer) | cfgFPS tgtBase mode up fg | vsyncHz thermal lpm | res(swap/vp/int/scene/drw scale outScale resScale) | cpuMs(pace/acq/waitF/enc) gpuMs(plume/pacer) | pacer(sub/ok/ovw/early/nilL/nilD/szM/nilCb/errCb nextDrwMs=avg/max)\\n"
                         "===============================================================\\n",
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
    DiagRecordPerfLine(elapsedSec, line);
    std::lock_guard<std::mutex> plock(g_perfLogMutex);
    if (!g_perfLogFile) return;
    std::fprintf(g_perfLogFile, "[+%7.2fs] %s\\n", elapsedSec, line);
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
        RefreshSpatialAudioRouteProfile(true);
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
    if (g_appSuspended.load(std::memory_order_acquire) || (!inGameplay && !inCutscene)) {
        g_audioHapticsAnalyzer.Reset();
        return;
    }
    g_audioHapticsAnalyzer.ProcessFrame(in6chPlanar, frameCount, inGameplay, inCutscene);
}

void MarathonIOS_SetAppSuspended(bool suspended) {
    EnsureDiagnosticsInitialized();
    bool prev = g_appSuspended.exchange(suspended, std::memory_order_acq_rel);
    if (prev == suspended) return;

    if (suspended) {
        MarathonIOS_LosslessOnSuspendChanged(true);
        MarathonIOS_ResetVirtualControllerInputs();
        MarathonIOS_ApplyProMotionRefreshRate(g_effectiveTargetFps.load(std::memory_order_acquire));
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
            RefreshSpatialAudioRouteProfile(false);
            CheckIOSAudioHealthOnForeground("AppResume");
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
    const BOOL modActive = MarathonIOS_IsModRuntimeActive() ? YES : NO;
    static std::atomic<int> s_lastAppliedKey{-1};
    const int key = (targetFps << 2) | (suspended ? 2 : 0) | (modActive ? 1 : 0);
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
            if (!g_appSuspended.load(std::memory_order_acquire)) {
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
    NSString *appVerStr = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"1.0.0";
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

    DiagAppendFmt(report, "=== KRONOSIOS COMPACT DIAGNOSTIC LOG (%.1fs WINDOW) ===\\n", windowSec);
    DiagAppendFmt(report, "App=v%s(%s) | Device=%s | iOS=%ld.%ld.%ld | Lang=%s\\n",
                  appVerStr.UTF8String, buildNumStr.UTF8String, hwModel,
                  static_cast<long>(osVer.majorVersion),
                  static_cast<long>(osVer.minorVersion),
                  static_cast<long>(osVer.patchVersion),
                  sysLang.UTF8String);
    DiagAppendFmt(report, "HW: Tier=%d GPU=Apple%d RAM=%uMiB MaxHz=%d 120HzOK=%d HW_BC=%d Pad=%d Scale=%.1fx\\n",
                  hp.tier, hp.gpuFamily, hp.ramMiB, hp.maxRefreshHz,
                  hp.supports120Hz ? 1 : 0, hp.supportsBC ? 1 : 0,
                  hp.isPad ? 1 : 0, hp.screenScale);
    DiagAppendFmt(report, "Runtime: Uptime=%.1fs Mem=%lluMiB Thermal=%s(%d) LPM=%d TVMode=%d TVOverride=%d\\n",
                  uptimeSec, static_cast<unsigned long long>(footprintMiB),
                  kThermalNames[thermalState & 3], thermalState, lpm ? 1 : 0,
                  tvActive ? 1 : 0, tvOverride);
    DiagAppendFmt(report, "Watchdog: MainPhase=%s RenderPhase=%s Frames=%llu Stalls10s=%u SwapResyncs10s=%u ThermalChg10s=%u\\n\\n",
                  g_lastMainPhase.load(std::memory_order_relaxed),
                  g_lastRenderPhase.load(std::memory_order_relaxed),
                  static_cast<unsigned long long>(g_hbFrameCount.load(std::memory_order_relaxed)),
                  stalls, swapResyncs, thermalChanges);

    DiagAppendStr(report, "[VIDEO & PERFORMANCE]\\n");
    DiagAppendFmt(report, "PerfMode=%s Up=%s FG=%d(rt=%d) RenderScale=%.2f OutScale=%.2f BaseCap=%d EffTarget=%d MeasuredOutFPS=%.1f ThermalScale=%d Backend=%s\\n",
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
        if (modCamSummary[0] != '\\0') {
            DiagAppendFmt(report, "ModCameras: %s\\n", modCamSummary);
        }
        char modFboSummary[384] = {};
        MarathonIOS_GetModFboDiscoverySummary(modFboSummary, sizeof(modFboSummary));
        if (modFboSummary[0] != '\\0') {
            DiagAppendFmt(report, "ModFBOs: %s\\n", modFboSummary);
        }
        char modCullSummary[384] = {};
        MarathonIOS_GetModCullStatusSummary(modCullSummary, sizeof(modCullSummary));
        if (modCullSummary[0] != '\\0') {
            DiagAppendFmt(report, "ModCull: %s\\n", modCullSummary);
        }
    }
    if (!perfRowsCopy.empty()) {
        DiagAppendStr(report, "Perf1Hz:\\n");
        for (const auto& row : perfRowsCopy) {
            DiagAppendFmt(report, "  %s\\n", row.c_str());
        }
    } else {
        DiagAppendStr(report, "Perf1Hz: (no 1Hz samples during window)\\n");
    }
    if (!perfEventsCopy.empty()) {
        DiagAppendStr(report, "PerfAnomalies:\\n");
        for (const auto& ev : perfEventsCopy) {
            if (ev.count > 1) {
                DiagAppendFmt(report, "  [+%6.1fs] %s (x%u)\\n", ev.elapsedSec, ev.text.c_str(), ev.count);
            } else {
                DiagAppendFmt(report, "  [+%6.1fs] %s\\n", ev.elapsedSec, ev.text.c_str());
            }
        }
        if (perfDropped > 0) DiagAppendFmt(report, "  (... %u additional perf events omitted)\\n", perfDropped);
    }

    DiagAppendStr(report, "\\n[AUDIO & 3D DSP]\\n");
    const int audioMode = g_spatialAudioMode.load(std::memory_order_acquire);
    const int audioProf = MarathonIOS_GetActiveSpatialAudioProfile();
    DiagAppendFmt(report, "3DMode=%s(%d) ActiveProfile=%s(%d) Ports=[%s] SR=%.0fHz Ch=%d IOBuf=%.1fms RouteChg10s=%u Int10s=%u\\n",
                  kAudioNames[(audioMode >= 0 && audioMode < 5) ? audioMode : 0], audioMode,
                  kAudioNames[(audioProf >= 0 && audioProf < 5) ? audioProf : 0], audioProf,
                  audioRouteSummary.c_str(), audioSR, audioCh, audioBufMs, routeChanges, audioInts);

    DiagAppendStr(report, "\\n[CONTROLLERS, INPUT & HAPTICS]\\n");
    if (ctrlDiagBuf[0] != '\\0') {
        DiagAppendStr(report, ctrlDiagBuf);
    } else {
        DiagAppendStr(report, "(controller summary unavailable)\\n");
    }

    DiagAppendStr(report, "\\n[ANOMALIES & LIVE EVENTS (DEDUPLICATED)]\\n");
    if (!liveLogsCopy.empty()) {
        DiagAppendStr(report, "-- Live Window --\\n");
        for (const auto& e : liveLogsCopy) {
            if (e.count > 1) {
                DiagAppendFmt(report, "  [+%6.1fs][%s] %s (x%u)\\n", e.elapsedSec, e.tag.c_str(), e.text.c_str(), e.count);
            } else {
                DiagAppendFmt(report, "  [+%6.1fs][%s] %s\\n", e.elapsedSec, e.tag.c_str(), e.text.c_str());
            }
        }
        if (liveDropped > 0) DiagAppendFmt(report, "  (... %u additional events collapsed)\\n", liveDropped);
    } else {
        DiagAppendStr(report, "-- Live Window: 0 anomalies recorded --\\n");
    }
    if (!preWindowCopy.empty()) {
        DiagAppendStr(report, "-- Recent Pre-Window Alerts --\\n");
        const size_t startIdx = (preWindowCopy.size() > 14) ? (preWindowCopy.size() - 14) : 0;
        for (size_t i = startIdx; i < preWindowCopy.size(); ++i) {
            const auto& e = preWindowCopy[i];
            if (e.count > 1) {
                DiagAppendFmt(report, "  [+%6.1fs][%s] %s (x%u)\\n", e.elapsedSec, e.tag.c_str(), e.text.c_str(), e.count);
            } else {
                DiagAppendFmt(report, "  [+%6.1fs][%s] %s\\n", e.elapsedSec, e.tag.c_str(), e.text.c_str());
            }
        }
    }

    char footer[96];
    std::snprintf(footer, sizeof(footer), "=== END KRONOSIOS LOG (%zu bytes) ===\\n", report.size());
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
        if (outFilePath && outFilePathSize > 0) outFilePath[0] = '\\0';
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
    // the Guest Thread on os_log_with_type + g_logFileMutex during modded gameplay (vanilla untouched).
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
`;
}

export function generateVirtualControllerHeader(): string {
  return `// Clean-room Sonic '06 Action-Gauge Virtual Controller, Lifecycle, Hardware Auto-Config & Diagnostics bridge for iOS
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

void MarathonIOS_AttachVirtualController(void* sdlWindowPtr);
void MarathonIOS_SetVirtualControllerVisible(bool visible);
void MarathonIOS_SetCharacterTheme(int theme);
void MarathonIOS_SetHUDCharacter(int hudCharId);
void MarathonIOS_SetPlayerCharacterTheme(uint32_t playerIndex, int theme);
void MarathonIOS_SetPlayerHUDCharacter(uint32_t playerIndex, int hudCharId);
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

// On-device diagnostics, lifecycle pause/resume, ProMotion 120Hz LTPO driver, Thermal Guardian, 3D Audio & hardware auto-config (ios/os/ios_platform.mm)
void MarathonIOS_LogLine(const char* tag, const char* msg);
void MarathonIOS_PerfLogWriteRaw(const char* line);
void MarathonIOS_Heartbeat(const char* phase);
void MarathonIOS_RenderHeartbeat(const char* phase);
bool MarathonIOS_IsAppSuspended(void);
void MarathonIOS_SetAppSuspended(bool suspended);
void MarathonIOS_WaitUntilActive(void);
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

#ifdef __cplusplus
}
#endif
`;
}

export function generateVirtualControllerMm(_p: MarathonIosTemplateParams): string {
  return `// Clean-room Sonic '06 Action-Gauge Virtual Controller for MarathonRecomp iOS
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
#include <ios_virtual_controller.h>
#include <ios_p2_server.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdarg>
#include <cstdio>
#include <mutex>
#include <utility>
#include <time.h>

static std::atomic<uint32_t> g_buttons{0};
static std::atomic<uint8_t> g_lt{0};
static std::atomic<uint8_t> g_rt{0};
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
static std::atomic<bool> g_genericMapperOpen{false};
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

static inline uint64_t TouchMonotonicNowMs() {
    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<uint64_t>(ts.tv_sec) * 1000ULL + static_cast<uint64_t>(ts.tv_nsec) / 1000000ULL;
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

static NSString *const kPrefOverlayOpacity     = @"MarathonIOS_OverlayOpacity";
static NSString *const kPrefHapticsEnabled     = @"MarathonIOS_HapticsOn";
static NSString *const kPrefAutoFadeSeconds    = @"MarathonIOS_AutoFadeSeconds";
static NSString *const kPrefGenericButtonMap   = @"MarathonIOS_GenericButtonMap";
static NSString *const kPrefGenericButtonNames = @"MarathonIOS_GenericButtonNames";
static NSString *const kMarathonExternalDisplayChangedNotification = @"MarathonIOSExternalDisplayChanged";

static BOOL MarathonIOS_ShouldHideTouchOverlay(BOOL tvMode);
static BOOL MarathonIOS_ShouldHideVirtualPadForExternalInput(BOOL tvMode);
static void MarathonIOS_RefreshConnectedInputHardware(void);
static void MarathonIOS_LoadSavedGenericButtonMap(void);
static UIWindow *FindActiveAppWindow(void);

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
    kRoleP2Modal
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
                @"diag_toast_failed": @"Could not export diagnostic log"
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
                @"diag_toast_failed": @"Impossibile creare il log diagnostico"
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
                @"diag_toast_failed": @"診断ログを作成できませんでした"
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
                @"diag_toast_failed": @"Diagnose-Log konnte nicht erstellt werden"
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
                @"diag_toast_failed": @"Impossible de créer le journal diagnostic"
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
                @"diag_toast_failed": @"No se pudo generar el registro diagnóstico"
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

- (void)setPressedVisual:(BOOL)pressed {
    if (_pressedState == pressed) return;
    _pressedState = pressed;
    if (pressed) {
        // Instant zero-latency press response
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        self.backgroundColor = self.pressedFillColor ?: self.normalFillColor;
        self.transform = CGAffineTransformMakeScale(0.91, 0.91);
        [CATransaction commit];
    } else {
        self.backgroundColor = self.normalFillColor;
        [UIView animateWithDuration:0.055 delay:0 options:UIViewAnimationOptionBeginFromCurrentState animations:^{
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
// Dedicated Full-Screen Controller Backdrop for iPhone when TV Mode is Active
// ============================================================================
@interface Sonic06TVGamepadBackdropView : UIView
@property (nonatomic, assign) int themeMode;
- (void)applyTheme:(int)theme;
@end

@implementation Sonic06TVGamepadBackdropView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor colorWithRed:0.025 green:0.030 blue:0.048 alpha:1.0];
        self.opaque = YES;
        self.userInteractionEnabled = NO;
        _themeMode = MARATHON_THEME_SONIC;
    }
    return self;
}

- (void)applyTheme:(int)theme {
    if (_themeMode != theme) {
        _themeMode = theme;
        [self setNeedsDisplay];
    }
}

- (void)layoutSubviews {
    [super layoutSubviews];
    [self setNeedsDisplay];
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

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

    // Clean OLED-friendly radial spotlight centered on the controller pad (zero distracting text/lines)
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
// External Display (AirPlay / HDMI) & Metal View Discovery Helpers
// ============================================================================
static BOOL IsRunningInsideLiveContainer(void) {
    if (NSClassFromString(@"LCSharedUtils") != nil) return YES;
    if ([[NSUserDefaults class] respondsToSelector:NSSelectorFromString(@"isLiveProcess")]) return YES;
    NSString *home = NSHomeDirectory() ?: @"";
    if ([home containsString:@"/Documents/Data/Application/"]) return YES;
    return NO;
}

static BOOL IsExternalWindowSceneCandidate(UIWindowScene *ws, UIScreen *mainScreen) {
    if (!ws) return NO;
    NSString *role = ws.session.role ?: @"";
    if (![role isEqualToString:UIWindowSceneSessionRoleApplication]) {
        // Covers UIWindowSceneSessionRoleExternalDisplayNonInteractive, legacy ExternalDisplay,
        // and unclaimed LiveContainer iOS 27 scenes (delegateClass == nil / Unattached)
        return YES;
    }
    if (ws.screen != nil && mainScreen != nil && ws.screen != mainScreen) {
        return YES;
    }
    return NO;
}

static UIWindowScene *FindExternalWindowScene(void) {
    UIApplication *app = [UIApplication sharedApplication];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    UIScreen *mainScreen = [UIScreen mainScreen];
#pragma clang diagnostic pop

    // 1. Scan all connectedScenes (including unclaimed/unattached external display scenes under LiveContainer!)
    UIWindowScene *unattachedFallback = nil;
    for (UIScene *scene in app.connectedScenes) {
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)scene;
        if (!IsExternalWindowSceneCandidate(ws, mainScreen)) continue;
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

    // 2. Fallback: inspect openSessions (catches scenes whose session is open even before activation)
    for (UISceneSession *session in app.openSessions) {
        UIScene *scene = session.scene;
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)scene;
        if (IsExternalWindowSceneCandidate(ws, mainScreen)) {
            return ws;
        }
    }
    return nil;
}

static UIScreen *FindExternalScreen(void) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    UIScreen *mainScreen = [UIScreen mainScreen];
    for (UIScreen *scr in [UIScreen screens]) {
        if (scr != mainScreen) {
            return scr;
        }
    }
#pragma clang diagnostic pop
    return nil;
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
    char buf[512];
    snprintf(buf, sizeof(buf),
             "%s: liveContainer=%d screens=%lu scenes=%lu mainCaptured=%d extScene=%d extScreen=%d [%s]",
             tag ? tag : "probe",
             IsRunningInsideLiveContainer() ? 1 : 0,
             (unsigned long)screens.count,
             (unsigned long)app.connectedScenes.count,
             mainCaptured ? 1 : 0,
             extScene ? 1 : 0,
             extScreen ? 1 : 0,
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
    if (FindCAMetalLayerInView(root) != nil) {
        return root;
    }
    for (UIView *sub in root.subviews) {
        if (sub == excluded) continue;
        UIView *nested = FindMetalLayerViewInTree(sub, excluded);
        if (nested) return nested;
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
@property (nonatomic, assign) int activeTheme;
@property (nonatomic, assign) CGSize lastConfiguredBoundsSize;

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
- (void)refreshExternalDisplayAvailabilitySilent:(BOOL)silent;
- (void)enableTVMode;
- (void)disableTVModeWithNotify:(BOOL)notify;
- (void)toggleTVMode;
- (void)toggleDiagLogRecording;
- (void)finishDiagLogAndPresentShareSheet;
- (void)presentDiagLogShareSheetForPath:(NSString *)filePath;
- (void)cancelTVOledBlackoutTimer;
- (void)scheduleTVOledBlackoutTimer;
- (void)wakeTVOledScreenAnimated:(BOOL)animated;
- (void)setTVPhysicalControllerMode:(BOOL)usePhysical animated:(BOOL)animated showToast:(BOOL)showToast;
@end

static void ConfigureInstantTouchDelivery(UIWindow *keyWin, UIView *hostView);
static __weak MarathonTouchOverlayView *g_p2CallbackOverlay = nil;

static void OnMarathonP2StateChanged(bool serverRunning, bool p2Connected, const char *url, bool videoStreaming) {
    MarathonTouchOverlayView *overlay = g_p2CallbackOverlay;
    if (!overlay) return;
    NSString *urlStr = (url && url[0] != '\\0') ? [NSString stringWithUTF8String:url] : nil;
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
        [self observeExternalDisplayAndLifecycle];
        [self refreshExternalDisplayAvailabilitySilent:YES];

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
            if (urlBuf[0] != '\\0') {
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
    if (_stickWatchdogTimer) {
        if (!_stickWatchdogArmed) {
            dispatch_resume(_stickWatchdogTimer);
        }
        dispatch_source_cancel(_stickWatchdogTimer);
        _stickWatchdogTimer = nil;
        _stickWatchdogArmed = NO;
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

    // CoreHaptics engine reserved asynchronously ONLY for Xbox 360 rumble forwarding
    if (![CHHapticEngine capabilitiesForHardware].supportsHaptics) return;
    NSError *err = nil;
    self.rumbleEngine = [[CHHapticEngine alloc] initAndReturnError:&err];
    if (err || !self.rumbleEngine) return;

    // CRITICAL: playsHapticsOnly = YES prevents any conflict with AVAudioSession / CoreAudio game audio!
    self.rumbleEngine.playsHapticsOnly = YES;

    __weak typeof(self) weakSelf = self;
    self.rumbleEngine.stoppedHandler = ^(CHHapticEngineStoppedReason reason) {
        (void)reason;
        weakSelf.rumbleReady = NO;
    };
    self.rumbleEngine.resetHandler = ^{
        [weakSelf.rumbleEngine startWithCompletionHandler:^(NSError *startErr) {
            weakSelf.rumbleReady = (startErr == nil);
        }];
    };
    [self.rumbleEngine startWithCompletionHandler:^(NSError *startErr) {
        weakSelf.rumbleReady = (startErr == nil);
    }];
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
    float finalIntensity = self.tvGamepadMode ? std::fmin(1.0f, intensity * 1.25f) : intensity;
    CHHapticEventParameter *pInt = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:finalIntensity];
    CHHapticEventParameter *pSharp = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:sharpness];
    CHHapticEvent *ev = [[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticTransient parameters:@[pInt, pSharp] relativeTime:0];
    NSError *err = nil;
    CHHapticPattern *pat = [[CHHapticPattern alloc] initWithEvents:@[ev] parameters:@[] error:&err];
    if (err || !pat) return;
    id<CHHapticPatternPlayer> player = [self.rumbleEngine createPlayerWithPattern:pat error:&err];
    if (!err && player) {
        [player startAtTime:CHHapticTimeImmediate error:nil];
    }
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

    // In TV Mode hide Opacity & Auto-Fade pills and show Virtual <-> Physical Controller switch pill
    self.pillOpacity.hidden  = self.tvGamepadMode;
    self.pillAutoFade.hidden = self.tvGamepadMode;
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
        if (finished && self.isIdleFaded && !self.tvGamepadMode &&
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

    if (self.tvGamepadMode || self.autoFadeSeconds <= 0 || self.hidden || self.quickBarOpen || [self hasAnyActiveTouch]) {
        return;
    }

    __weak typeof(self) weakSelf = self;
    self.idleFadeTimer = [NSTimer scheduledTimerWithTimeInterval:static_cast<NSTimeInterval>(self.autoFadeSeconds)
                                                         repeats:NO
                                                           block:^(NSTimer * _Nonnull timer) {
        (void)timer;
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        if (strongSelf.tvGamepadMode || strongSelf.autoFadeSeconds <= 0 || strongSelf.hidden || strongSelf.quickBarOpen || [strongSelf hasAnyActiveTouch]) {
            return;
        }
        strongSelf.isIdleFaded = YES;
        [strongSelf applyControlsOpacityAnimated:YES];
    }];
}

- (void)wakeControlsAnimated:(BOOL)animated {
    if (self.hidden) return;
    if (self.tvGamepadMode && self.tvPhysicalControllerMode) {
        return;
    }
    [self.idleFadeTimer invalidate];
    self.idleFadeTimer = nil;

    CGFloat activeAlpha = self.tvGamepadMode ? 1.0 : self.preferredOpacity;
    const BOOL gearOnly = self.gearOnlyControllerMode && !self.tvGamepadMode;
    BOOL wasFaded = self.isIdleFaded ||
        (gearOnly
            ? (self.gearButton.hidden || self.gearButton.alpha < activeAlpha - 0.03)
            : (self.controlsContainer.hidden || self.controlsContainer.alpha < activeAlpha - 0.03));
    self.isIdleFaded = NO;
    if (wasFaded) {
        [self applyControlsOpacityAnimated:animated];
    }
    if (!self.tvGamepadMode && !self.quickBarOpen && ![self hasAnyActiveTouch]) {
        [self scheduleIdleFadeTimer];
    }
}

- (void)cancelTVOledBlackoutTimer {
    [self.tvOledBlackoutTimer invalidate];
    self.tvOledBlackoutTimer = nil;
}

- (void)scheduleTVOledBlackoutTimer {
    [self cancelTVOledBlackoutTimer];
    if (!self.tvGamepadMode || !self.tvPhysicalControllerMode || self.quickBarOpen || self.p2PairingModalOpen) {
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
            strongSelf.quickBarOpen || strongSelf.p2PairingModalOpen) {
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
        [self wakeControlsAnimated:YES];
        [self.idleFadeTimer invalidate];
        self.idleFadeTimer = nil;
        [self cancelTVOledBlackoutTimer];
        [self cancelP2ConnectedPillAutoHide];
        [self refreshExternalDisplayAvailabilitySilent:YES];
        [self refreshQuickBarLabels];
        [self setNeedsLayout];
        [self layoutIfNeeded];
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
        NSString *filePath = (ok && pathBuf[0] != '\\0') ? [NSString stringWithUTF8String:pathBuf] : nil;
        dispatch_async(dispatch_get_main_queue(), ^{
            MarathonTouchOverlayView *strongSelf = weakSelf;
            if (!strongSelf) return;
            if (filePath.length == 0) {
                [strongSelf showToast:MarathonIOSLocalizedString(@"diag_toast_failed") duration:3.0];
                return;
            }
            [strongSelf showToast:MarathonIOSLocalizedString(@"diag_toast_exported") duration:2.6];
            [strongSelf presentDiagLogShareSheetForPath:filePath];
        });
    });
}

- (void)presentDiagLogShareSheetForPath:(NSString *)filePath {
    if (filePath.length == 0) return;
    NSURL *fileURL = [NSURL fileURLWithPath:filePath];
    if (!fileURL) return;

    // Wake iPhone screen cleanly if OLED blackout was active in TV Mode
    if (self.tvOledBlackoutActive) {
        [self wakeTVOledScreenAnimated:YES];
    }

    UIWindow *hostWin = self.tvPhoneWindow ?: self.window ?: FindActiveAppWindow();
    UIViewController *topVC = hostWin ? hostWin.rootViewController : nil;
    while (topVC.presentedViewController && !topVC.presentedViewController.isBeingDismissed) {
        topVC = topVC.presentedViewController;
    }
    if (!topVC) return;

    UIActivityViewController *shareVC = [[UIActivityViewController alloc] initWithActivityItems:@[ fileURL ]
                                                                          applicationActivities:nil];
    if (shareVC.popoverPresentationController) {
        shareVC.popoverPresentationController.sourceView = self;
        shareVC.popoverPresentationController.sourceRect = (self.quickBarOpen && !self.quickBarView.hidden)
            ? self.quickBarView.frame
            : self.gearButton.frame;
        shareVC.popoverPresentationController.permittedArrowDirections = UIPopoverArrowDirectionUp | UIPopoverArrowDirectionAny;
    }

    __weak typeof(self) weakSelf = self;
    shareVC.completionWithItemsHandler = ^(__unused UIActivityType activityType, __unused BOOL completed, __unused NSArray *returnedItems, __unused NSError *activityError) {
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        [strongSelf scheduleIdleFadeTimer];
        if (strongSelf.tvGamepadMode && strongSelf.tvPhysicalControllerMode) {
            [strongSelf scheduleTVOledBlackoutTimer];
        }
    };

    [topVC presentViewController:shareVC animated:YES completion:nil];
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
    if (urlBuf[0] != '\\0') {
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
        self.tvExternalWindow.hidden = YES;
        self.tvExternalWindow.rootViewController = nil;
        self.tvExternalWindow = nil;
    }
    self.tvExternalRootVC = nil;
}

- (void)syncTVMetalLayerDrawableForWindow:(UIWindow *)tvWin screen:(UIScreen *)extScreen {
    UIView *metalView = self.tvMovedMetalView;
    if (!metalView || !tvWin) return;

    CGRect tvBounds = tvWin.bounds;
    if (tvBounds.size.width <= 0.0 || tvBounds.size.height <= 0.0) {
        tvBounds = extScreen ? extScreen.bounds : CGRectMake(0, 0, 1280, 720);
    }

    metalView.frame = tvBounds;
    [tvWin setNeedsLayout];
    [tvWin layoutIfNeeded];
    [metalView setNeedsLayout];
    [metalView layoutIfNeeded];

    CAMetalLayer *ml = FindCAMetalLayerInView(metalView);
    if (ml) {
        CGFloat tvScale = extScreen ? extScreen.scale : 1.0;
        if (tvScale <= 0.0) tvScale = 1.0;

        // Cap TV drawable width to 1920px (1080p) to prevent 4K Jetsam OOM & guarantee locked 60 FPS on TV!
        CGFloat rawW = tvBounds.size.width * tvScale;
        CGFloat rawH = tvBounds.size.height * tvScale;
        if (rawW > 1920.0 && rawW > 0.0) {
            CGFloat factor = 1920.0 / rawW;
            rawW = 1920.0;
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
    if (!metalView || (!extScene && !extScreen)) return NO;

    [self teardownTVExternalWindowOnly];

    UIWindow *tvWin = nil;
    if (extScene) {
        tvWin = [[UIWindow alloc] initWithWindowScene:extScene];
        CGRect sceneBounds = extScene.coordinateSpace.bounds;
        if (sceneBounds.size.width <= 0.0 || sceneBounds.size.height <= 0.0) {
            sceneBounds = extScene.screen ? extScene.screen.bounds : (extScreen ? extScreen.bounds : CGRectMake(0, 0, 1280, 720));
        }
        tvWin.frame = sceneBounds;
    } else if (extScreen) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        tvWin = [[UIWindow alloc] initWithFrame:extScreen.bounds];
        tvWin.screen = extScreen;
#pragma clang diagnostic pop
    }
    if (!tvWin) return NO;

    tvWin.backgroundColor = [UIColor blackColor];
    tvWin.userInteractionEnabled = NO;

    UIViewController *tvVC = [[UIViewController alloc] init];
    tvVC.view.backgroundColor = [UIColor blackColor];
    tvVC.view.frame = tvWin.bounds;
    tvVC.view.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    tvWin.rootViewController = tvVC;

    [metalView removeFromSuperview];
    metalView.userInteractionEnabled = NO;
    metalView.frame = tvVC.view.bounds;
    metalView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [tvVC.view addSubview:metalView];

    // CRITICAL: use hidden = NO (NEVER makeKeyAndVisible!) so iPhone remains keyWindow for multi-touch & CoreHaptics!
    tvWin.hidden = NO;

    self.tvExternalWindow = tvWin;
    self.tvExternalRootVC = tvVC;

    [self syncTVMetalLayerDrawableForWindow:tvWin screen:extScreen];

    if (self.tvPhoneWindow) {
        [self.tvPhoneWindow makeKeyAndVisible];
    }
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

    UIWindowScene *extScene = FindExternalWindowScene();
    UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
    if (extScene || extScreen) {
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
    BOOL hasExt = (extScene != nil) || (extScreen != nil);
    BOOL prev = self.tvDisplayAvailable;
    const BOOL topologyChanged = (hasExt != prev) ||
                                 (!hasExt && (self.tvGamepadMode || self.tvExternalWindow != nil));
    if (self.tvHasCachedDisplayState && !topologyChanged) {
        return;
    }
    self.tvHasCachedDisplayState = YES;
    self.tvDisplayAvailable = hasExt;
    self.tvModeButton.available = hasExt;
    self.tvModeButton.active = self.tvGamepadMode;

    if (!silent || hasExt != prev) {
        LogExternalDisplayDiagnostics(silent ? "refresh-silent" : "refresh-event", extScene, extScreen);
    }

    // Never tear down or mutate UIWindows while backgrounded — handled cleanly on foreground resume!
    if (![self isAppForegroundActive]) {
        return;
    }

    if (!hasExt && (self.tvGamepadMode || self.tvExternalWindow != nil)) {
        [self disableTVModeWithNotify:NO];
        if (!silent) {
            [self showToast:MarathonIOSLocalizedString(@"tv_toast_disconnected") duration:3.5];
        }
    } else if (hasExt && !prev && !silent && !self.tvGamepadMode) {
        [self showToast:MarathonIOSLocalizedString(@"tv_toast_detected") duration:2.6];
    }
}

- (void)enableTVMode {
    if (self.tvGamepadMode) return;

    UIWindowScene *extScene = FindExternalWindowScene();
    UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
    LogExternalDisplayDiagnostics("enableTVMode", extScene, extScreen);
    if (!extScene && !extScreen) {
        self.tvDisplayAvailable = NO;
        self.tvModeButton.available = NO;
        [self showUnavailableTVModeToast];
        return;
    }

    UIView *metalView = FindGameMetalView(self);
    if (!metalView) {
        [self showToast:MarathonIOSLocalizedString(@"tv_toast_not_ready") duration:2.5];
        return;
    }

    UIWindow *phoneWin = self.window ?: metalView.window;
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
    self.tvOriginalMetalScale = ml ? ml.contentsScale : [UIScreen mainScreen].nativeScale;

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

    // 4. Create dedicated external TV UIWindow and attach metalView cleanly (1080p capped!)
    MarathonIOS_SetTVModeActive(true);
    BOOL attached = [self attachMetalViewToExternalDisplay:metalView scene:extScene screen:extScreen];
    if (!attached) {
        MarathonIOS_SetTVModeActive(false);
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

    MarathonIOS_LogLine("TVMODE", autoUsePhysical
        ? "AirPlay/HDMI TV Mode ENABLED — video on TV, physical controller priority + 4s OLED sleep"
        : "AirPlay/HDMI TV Mode ENABLED — video on TV, dedicated controller on iPhone");
    [self showToast:MarathonIOSLocalizedString(autoUsePhysical ? @"tv_toast_ctrl_mode" : @"tv_toast_active") duration:3.2];
}

- (void)disableTVModeWithNotify:(BOOL)notify {
    if (!self.tvGamepadMode && !self.tvExternalWindow) return;

    self.tvResumeGeneration += 1;
    self.tvModeSuspendedForBackground = NO;

    // 1. CRITICAL: Park Metal render pipeline synchronously BEFORE moving CAMetalLayer back to iPhone!
    MarathonIOS_VideoParkForDisplaySwap(true);
    MarathonIOS_SetTVModeActive(false);

    UIView *metalView = self.tvMovedMetalView;
    UIWindow *phoneWin = self.tvPhoneWindow ?: self.window;
    UIViewController *phoneVC = self.tvPhoneRootVC ?: (phoneWin ? phoneWin.rootViewController : nil);

    // 2. Tear down dedicated external TV window
    [self teardownTVExternalWindowOnly];

    // 3. Restore metalView & touch overlay onto iPhone window cleanly
    if (metalView) {
        [metalView removeFromSuperview];
        metalView.userInteractionEnabled = self.tvOriginalMetalUserInteraction;
        metalView.autoresizingMask = self.tvOriginalMetalAutoresizing;

        if (self.tvMetalWasRootVCView && phoneVC) {
            [self removeFromSuperview];
            CGRect targetBounds = phoneWin ? phoneWin.bounds : self.tvOriginalMetalFrame;
            if (targetBounds.size.width <= 0 || targetBounds.size.height <= 0) {
                targetBounds = [UIScreen mainScreen].bounds;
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
            CGFloat phoneScale = (self.tvOriginalMetalScale > 0.0) ? self.tvOriginalMetalScale : [UIScreen mainScreen].nativeScale;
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

    if (phoneWin) {
        [phoneWin makeKeyAndVisible];
    }

    // 4. ONLY resume Metal if app is currently active in foreground (NEVER commit Metal while backgrounded!)
    MarathonIOS_RequestSwapChainResync();
    if ([self isAppForegroundActive]) {
        MarathonIOS_VideoParkForDisplaySwap(false);
    }

    MarathonIOS_LogLine("TVMODE", "AirPlay/HDMI TV Mode DISABLED — video restored cleanly to iPhone");
    if (notify) {
        [self showToast:MarathonIOSLocalizedString(@"tv_toast_off") duration:2.6];
    }
}

- (void)toggleTVMode {
    if (self.tvGamepadMode) {
        [self disableTVModeWithNotify:YES];
    } else {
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
#pragma clang diagnostic pop
    [nc addObserver:self selector:@selector(onAppWillResignActive:) name:UIApplicationWillResignActiveNotification object:nil];
    [nc addObserver:self selector:@selector(onAppDidEnterBackground:) name:UIApplicationDidEnterBackgroundNotification object:nil];
    [nc addObserver:self selector:@selector(onAppDidBecomeActive:) name:UIApplicationDidBecomeActiveNotification object:nil];
}

- (void)onExternalDisplayChanged:(NSNotification *)note {
    (void)note;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (![self isAppForegroundActive]) {
            return;
        }
        [self refreshExternalDisplayAvailabilitySilent:NO];
        if (self.tvGamepadMode) {
            UIWindowScene *extScene = FindExternalWindowScene();
            UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
            if (extScene || extScreen) {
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
    if (self.tvGamepadMode) {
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
        if (self.twoPlayerEnabled) {
            MarathonIOS_P2SetAppInBackground(false);
            MarathonIOS_P2EnsureAlive();
        }
        if (self.tvGamepadMode) {
            self.tvResumeGeneration += 1;
            uint64_t gen = self.tvResumeGeneration;
            [self resumeTVModeAfterForegroundActivationWithAttempt:0 generation:gen];
        } else {
            [self refreshExternalDisplayAvailabilitySilent:YES];
        }
    });
}

- (void)safeAreaInsetsDidChange {
    [super safeAreaInsetsDidChange];
    [self setNeedsLayout];
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGFloat w = self.bounds.size.width;
    CGFloat h = self.bounds.size.height;
    if (w <= 0 || h <= 0) return;

    // Re-apply instant touch delivery & edge-gesture deferral after orientation/bounds changes
    // (e.g. startup portrait 603x1311 -> landscape 1311x603 transition under LiveContainer/iOS 27)
    if (std::fabs(w - self.lastConfiguredBoundsSize.width) > 1.0 ||
        std::fabs(h - self.lastConfiguredBoundsSize.height) > 1.0) {
        self.lastConfiguredBoundsSize = CGSizeMake(w, h);
        if (self.window) {
            ConfigureInstantTouchDelivery(self.window, self.superview);
        }
        if (self.superview) {
            [self.superview bringSubviewToFront:self];
        }
    }

    self.tvBackdropView.frame = self.bounds;
    self.tvOledBlackoutView.frame = self.bounds;

    UIEdgeInsets safe = self.safeAreaInsets;
    CGFloat leftPad   = MAX(safe.left, 18.0) + 6.0;
    CGFloat rightPad  = MAX(safe.right, 18.0) + 6.0;
    CGFloat topPad    = MAX(safe.top, 12.0) + 6.0;
    CGFloat bottomPad = MAX(safe.bottom, 12.0) + 8.0;

    BOOL isCompact = (MIN(w, h) < 420.0);
    self.isCompactLayout = isCompact;
    BOOL tvMode = self.tvGamepadMode;

    CGFloat usableW = MAX(320.0, w - leftPad - rightPad);
    CGFloat usableH = MAX(240.0, h - topPad - bottomPad);

    // Dedicated full-screen TV Mode scales every control generously for comfortable eyes-free play!
    CGFloat stickSize = tvMode
        ? std::round(MIN(usableH * 0.52, MIN(usableW * 0.25, isCompact ? 178.0 : 216.0)))
        : (isCompact ? 132.0 : 158.0);
    CGFloat dpadSize  = tvMode
        ? std::round(MIN(usableH * 0.36, MIN(usableW * 0.175, isCompact ? 124.0 : 148.0)))
        : (isCompact ? 86.0  : 102.0);
    CGFloat abxyBtn   = tvMode
        ? std::round(MIN(usableH * 0.23, MIN(usableW * 0.11, isCompact ? 76.0 : 90.0)))
        : (isCompact ? 56.0  : 64.0);
    CGFloat abxyStep  = tvMode
        ? std::round(abxyBtn * 0.98)
        : (isCompact ? 55.0  : 64.0);
    CGFloat shW       = tvMode
        ? std::round(MIN(usableW * 0.132, isCompact ? 94.0 : 114.0))
        : (isCompact ? 66.0  : 78.0);
    CGFloat shH       = tvMode
        ? std::round(MIN(usableH * 0.145, isCompact ? 48.0 : 56.0))
        : (isCompact ? 36.0  : 42.0);
    CGFloat menuW     = tvMode
        ? std::round(MIN(usableW * 0.11, isCompact ? 78.0 : 90.0))
        : (isCompact ? 64.0  : 74.0);
    CGFloat menuH     = tvMode
        ? (isCompact ? 38.0 : 42.0)
        : (isCompact ? 30.0 : 34.0);
    CGFloat gearSize  = tvMode
        ? (isCompact ? 48.0 : 54.0)
        : (isCompact ? 42.0 : 48.0);

    // Scale button typography cleanly between handheld and dedicated TV Mode controller
    CGFloat abxyFont = tvMode ? (isCompact ? 24.0 : 28.0) : 18.0;
    CGFloat shFont   = tvMode ? (isCompact ? 16.0 : 18.0) : 13.0;
    CGFloat menuFont = tvMode ? (isCompact ? 13.0 : 14.0) : 11.0;
    for (Sonic06PadButton *btn in self.abxyButtons) {
        btn.titleLabel.font = [UIFont systemFontOfSize:abxyFont weight:UIFontWeightHeavy];
    }
    self.btnLB.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnLT.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnRB.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnRT.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnBack.titleLabel.font  = [UIFont systemFontOfSize:menuFont weight:UIFontWeightHeavy];
    self.btnStart.titleLabel.font = [UIFont systemFontOfSize:menuFont weight:UIFontWeightHeavy];

    // 1. Left Analog Stick
    CGFloat stickX = leftPad + (tvMode ? 6.0 : 12.0);
    CGFloat stickY = h - bottomPad - stickSize - (tvMode ? 4.0 : 8.0);
    self.leftStickView.frame = CGRectMake(stickX, stickY, stickSize, stickSize);

    // 2. 8-Way D-Pad (cleanly positioned to inner-right of left stick)
    CGFloat dpadGap = tvMode ? (isCompact ? 18.0 : 26.0) : (isCompact ? 18.0 : 28.0);
    CGFloat dpadX = CGRectGetMaxX(self.leftStickView.frame) + dpadGap;
    CGFloat dpadY = h - bottomPad - dpadSize - 4.0;
    self.dpadView.frame = CGRectMake(dpadX, dpadY, dpadSize, dpadSize);
    // Keep D-Pad's LEFT hit expansion tight (-4pt) so right-side left-stick drags NEVER get stolen by D-Pad!
    CGFloat dpadOuterPad = tvMode ? 18.0 : 14.0;
    self.dpadHitZone = CGRectMake(
        CGRectGetMinX(self.dpadView.frame) - 4.0,
        CGRectGetMinY(self.dpadView.frame) - dpadOuterPad,
        dpadSize + 4.0 + dpadOuterPad,
        dpadSize + dpadOuterPad * 2.0
    );

    // Left stick capture zone covers the full left thumb region below LB/LT cleanly past the stick's right rim
    CGFloat stickZoneTop = topPad + shH + 4.0;
    self.leftStickZone = CGRectMake(0, stickZoneTop, CGRectGetMinX(self.dpadHitZone), h - stickZoneTop);

    // 3. ABXY Diamond Cluster
    CGFloat clusterCX = w - rightPad - abxyStep - abxyBtn * 0.5 - (tvMode ? 4.0 : 8.0);
    CGFloat clusterCY = h - bottomPad - abxyStep - abxyBtn * 0.5 - (tvMode ? 6.0 : 10.0);
    self.btnA.frame = CGRectMake(clusterCX - abxyBtn * 0.5, clusterCY + abxyStep - abxyBtn * 0.5, abxyBtn, abxyBtn);
    self.btnB.frame = CGRectMake(clusterCX + abxyStep - abxyBtn * 0.5, clusterCY - abxyBtn * 0.5, abxyBtn, abxyBtn);
    self.btnX.frame = CGRectMake(clusterCX - abxyStep - abxyBtn * 0.5, clusterCY - abxyBtn * 0.5, abxyBtn, abxyBtn);
    self.btnY.frame = CGRectMake(clusterCX - abxyBtn * 0.5, clusterCY - abxyStep - abxyBtn * 0.5, abxyBtn, abxyBtn);

    CGFloat abxyExtent = abxyStep + abxyBtn * 0.5 + (tvMode ? 18.0 : 14.0);
    self.abxyClusterZone = CGRectMake(clusterCX - abxyExtent, clusterCY - abxyExtent, abxyExtent * 2.0, abxyExtent * 2.0);

    // 4. Top-Left & Top-Right Shoulders/Triggers
    CGFloat shGap = 10.0;
    self.btnLB.frame = CGRectMake(leftPad, topPad, shW, shH);
    self.btnLT.frame = CGRectMake(leftPad + shW + shGap, topPad, shW, shH);
    self.btnRB.frame = CGRectMake(w - rightPad - shW, topPad, shW, shH);
    self.btnRT.frame = CGRectMake(w - rightPad - shW * 2.0 - shGap, topPad, shW, shH);

    // 5. Top-Center Cluster: [ BACK ]   ( GEAR )   [ START ]
    CGFloat centerX  = w * 0.5;
    CGFloat gearGap  = isCompact ? 10.0 : 14.0;
    CGFloat gearX    = centerX - gearSize * 0.5;
    CGFloat gearY    = MAX(topPad - 2.0, topPad + 2.0 + (menuH - gearSize) * 0.5);

    CGAffineTransform prevGearT = self.gearButton.transform;
    self.gearButton.transform = CGAffineTransformIdentity;
    self.gearButton.frame = CGRectMake(gearX, gearY, gearSize, gearSize);
    self.gearButton.transform = prevGearT;
    self.gearHitZone = CGRectInset(self.gearButton.frame, -10.0, -10.0);

    self.btnBack.frame  = CGRectMake(gearX - gearGap - menuW, topPad + 2.0, menuW, menuH);
    self.btnStart.frame = CGRectMake(gearX + gearSize + gearGap, topPad + 2.0, menuW, menuH);

    // 6. Quick-HUD Drawer expanding cleanly BELOW the Top-Center Gear Button
    // Handheld: [ Opacità ] [ Aptica ] [ Sfuma ] [ TV ] [ 2P ] [ LOG • ]
    // TV Mode:  [ Aptica ] [ Virtuale/Controller ] [ TV ] [ 2P ] [ LOG • ]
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
    CGFloat desiredW = tvMode
        ? (isCompact ? 388.0 : 444.0)
        : (isCompact ? 468.0 : 546.0);
    CGFloat qbW    = MIN(w - 20.0, desiredW);
    CGFloat qbX    = centerX - qbW * 0.5;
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

    // 7. Right-side camera swipe zone
    CGFloat camMinX = w * 0.54;
    CGFloat camMinY = topPad + shH + 10.0;
    self.rightCameraZone = CGRectMake(camMinX, camMinY, w - camMinX, h - camMinY);

    [self updateFPSOverlayAnchor];
}

- (void)updateFPSOverlayAnchor {
    UIEdgeInsets safe = self.safeAreaInsets;
    CGFloat leftPad = MAX(safe.left, 18.0) + 6.0;
    CGFloat topPad  = MAX(safe.top, 12.0) + 6.0;
    BOOL touchVisible = !self.hidden && !self.gearOnlyControllerMode && !(self.tvGamepadMode && self.tvPhysicalControllerMode);
    CGFloat anchorY = topPad;
    if (touchVisible && self.btnLB && CGRectGetHeight(self.btnLB.frame) > 1.0) {
        anchorY = CGRectGetMaxY(self.btnLB.frame) + 8.0;
    }
    g_fpsAnchorWinX.store(static_cast<float>(leftPad), std::memory_order_release);
    g_fpsAnchorWinY.store(static_cast<float>(anchorY), std::memory_order_release);
}

// Find expanded hit on shoulder/menu buttons (tighter bottom pad on LB/LT so high left-stick drags aren't stolen!)
- (Sonic06PadButton *)hitOtherButtonAtPoint:(CGPoint)pt {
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

// Pass-through center touches outside controls/zones so ImGui menus remain tappable,
// while ALWAYS waking auto-faded controls on any touch anywhere on screen!
- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
    if (self.hidden || !self.userInteractionEnabled || self.alpha < 0.01) {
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
        [self hitABXYButtonAtPoint:point allowDiamondFallback:YES] != nil ||
        CGRectContainsPoint(self.dpadHitZone, point) ||
        CGRectContainsPoint(self.rightCameraZone, point)) {
        return self;
    }
    // Tapping outside controls closes the Quick-HUD Drawer cleanly without blocking ImGui
    if (self.quickBarOpen) {
        [self toggleQuickBarOpen:NO animated:YES];
    }
    // In TV Mode, iPhone is a dedicated controller surface (never pass touches through to empty black host view)
    return self.tvGamepadMode ? self : nil;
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

    // 1. Compute & commit atomic gamepad state FIRST for zero-latency input registration!
    for (NSUInteger b = 0; b < count; ++b) {
        Sonic06PadButton *btn = self.allButtons[b];
        BOOL pressed = NO;
        for (int i = 0; i < kMaxTrackedTouches; ++i) {
            Sonic06TrackedTouchSlot *slot = self.touchSlots[i];
            if (slot.role != kRoleNone && slot.touch != nil && slot.activeButton == btn) {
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

    g_buttons.store(btnMask, std::memory_order_release);
    g_lt.store(lt, std::memory_order_release);
    g_rt.store(rt, std::memory_order_release);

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
        if (slot.role == role && slot.touch != nil) return YES;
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
        g_rt.load(std::memory_order_acquire) != 0 ||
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
    if (![self hasActiveRole:kRoleDPad] &&
        ![self hasActiveRole:kRoleABXY] &&
        ![self hasActiveRole:kRoleButton] &&
        (g_buttons.load(std::memory_order_acquire) != 0 ||
         g_lt.load(std::memory_order_acquire) != 0 ||
         g_rt.load(std::memory_order_acquire) != 0)) {
        [self.dpadView setVisualMask:0];
        [self recomputeAtomicButtonState];
        g_buttons.store(0, std::memory_order_release);
        g_lt.store(0, std::memory_order_release);
        g_rt.store(0, std::memory_order_release);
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

        // In TV Physical Controller mode or Handheld Controller-Only mode, virtual gamepad controls are hidden & disabled
        if ((self.tvGamepadMode && self.tvPhysicalControllerMode) || (self.gearOnlyControllerMode && !self.tvGamepadMode)) {
            continue;
        }

        // 1. Check shoulders / triggers / BACK / START (expanded +16pt hit rect)
        Sonic06PadButton *otherBtn = [self hitOtherButtonAtPoint:pt];
        if (otherBtn) {
            if ([self allocSlotForTouch:t role:kRoleButton button:otherBtn atPoint:pt] >= 0) {
                if (self.tvGamepadMode) {
                    pendingHaptic = 2;
                } else if (pendingHaptic == 0) {
                    pendingHaptic = 1;
                }
                needButtonRecompute = YES;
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
        if ([self isPointNearLeftStickRing:pt] &&
            [self canClaimOrTakeoverLeftStickForTouch:t atPoint:pt withEvent:event]) {
            if ([self beginLeftStickForTouch:t atPoint:pt]) {
                if (pendingHaptic == 0) pendingHaptic = 1;
            }
            continue;
        }

        // 3. Check 8-way D-Pad (tight left edge so stick never loses right-side touches)
        if (![self hasActiveRole:kRoleDPad] && CGRectContainsPoint(self.dpadHitZone, pt)) {
            if ([self allocSlotForTouch:t role:kRoleDPad button:nil atPoint:pt] >= 0) {
                CGPoint localPt = [self convertPoint:pt toView:self.dpadView];
                uint32_t newMask = [self.dpadView directionMaskForLocalPoint:localPt];
                [self.dpadView setVisualMask:newMask];
                if (newMask != 0 && pendingHaptic == 0) pendingHaptic = 1;
                needButtonRecompute = YES;
            }
            continue;
        }

        // 4. Check Left Analog Stick outer floating capture zone (with palm/bezel rejection + smart handoff!)
        if (CGRectContainsPoint(self.leftStickZone, pt) &&
            [self canClaimOrTakeoverLeftStickForTouch:t atPoint:pt withEvent:event]) {
            if ([self beginLeftStickForTouch:t atPoint:pt]) {
                if (pendingHaptic == 0) pendingHaptic = 1;
            }
            continue;
        }

        // 5. Right camera swipe zone
        if (![self hasActiveRole:kRoleRightCamera] && CGRectContainsPoint(self.rightCameraZone, pt)) {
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

    // CRITICAL FIX: Process every explicitly ended/cancelled touch in \`touches\` FIRST so normal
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

    // Now prune any OTHER tracked slots whose UITouch ended/cancelled/vanished without being delivered in \`touches\`.
    if ([self pruneStaleTouchSlotsWithEvent:event]) {
        needButtonRecompute = YES;
    }

    if (needButtonRecompute) {
        [self recomputeAtomicButtonState];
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
    g_buttons.store(0, std::memory_order_release);
    g_lt.store(0, std::memory_order_release);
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
    const BOOL overlayHidden = MarathonIOS_ShouldHideTouchOverlay(self.tvGamepadMode);
    const BOOL gearOnly = !overlayHidden && MarathonIOS_ShouldHideVirtualPadForExternalInput(self.tvGamepadMode);
    if (overlayHidden && !self.hidden) {
        [self toggleQuickBarOpen:NO animated:NO];
        [self resetAllInputs];
    } else if (gearOnly && !self.gearOnlyControllerMode) {
        [self resetAllInputs];
    }
    self.hidden = overlayHidden;
    self.gearOnlyControllerMode = gearOnly;
    if (!overlayHidden && !(self.tvGamepadMode && self.tvPhysicalControllerMode)) {
        if (gearOnly) {
            self.controlsContainer.hidden = YES;
            self.controlsContainer.alpha = 0.0;
        } else {
            self.controlsContainer.hidden = NO;
            self.controlsContainer.alpha = self.tvGamepadMode ? 1.0 : self.preferredOpacity;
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
    }
    [self updateFPSOverlayAnchor];
    if (!overlayHidden) {
        [self wakeControlsAnimated:YES];
    }
}

- (void)observePhysicalControllers {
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
static std::atomic<uint64_t> g_lastRumbleMs{0};
static std::atomic<uint64_t> g_lastPhysRumbleMs[2] = {0, 0};
static std::atomic<bool> g_edgeDeferralInstalled{false};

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
static std::atomic<bool> g_hapticsInGameplay{false};
static std::atomic<bool> g_hapticsInCutscene{false};
static std::atomic<bool> g_hapticsPausedOrMenu{true};
static std::atomic<bool> g_hapticsPlayerTalking{false};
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

@interface MarathonDualSenseHapticsContext : NSObject {
    CHHapticEngine *_leftEngine;
    CHHapticEngine *_rightEngine;
    CHHapticEngine *_leftTriggerEngine;
    CHHapticEngine *_rightTriggerEngine;
    CHHapticEngine *_defaultEngine;
    BOOL _isDualSense;
    BOOL _enginesStopped;
    BOOL _triggersVibrating;
    BOOL _inMenuSoftTriggers;
    BOOL _dynamicTriggerActive;
    float _lastDynLStart;
    float _lastDynLEnd;
    float _lastDynRStart;
    float _lastDynREnd;
    int _activeTheme;
    float _prevLow;
    float _prevHigh;
    uint64_t _triggerRestoreToken;
}
- (instancetype)initWithController:(GCController *)ctrl;
- (void)applyThemeLightAndBaselineTriggers:(int)theme hudChar:(int)hudChar controller:(GCController *)ctrl;
- (void)setMenuSoftTriggers:(BOOL)soft controller:(GCController *)ctrl;
- (void)applyProgressiveTriggersLeftStart:(float)lStart
                                  leftEnd:(float)lEnd
                               rightStart:(float)rStart
                                 rightEnd:(float)rEnd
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
    NSError *err = nil;
    [eng startAndReturnError:&err];
    if (err) {
        _enginesStopped = YES;
    }
    return eng;
}

- (instancetype)initWithController:(GCController *)ctrl {
    self = [super init];
    if (!self) return nil;
    _isDualSense = [ctrl.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]];
    _enginesStopped = NO;
    _triggersVibrating = NO;
    _inMenuSoftTriggers = g_hapticsPausedOrMenu.load(std::memory_order_acquire) ? YES : NO;
    _activeTheme = g_currentTheme.load(std::memory_order_acquire);
    _prevLow = 0.0f;
    _prevHigh = 0.0f;
    _triggerRestoreToken = 0;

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
    if (_leftEngine) [_leftEngine startAndReturnError:nil];
    if (_rightEngine) [_rightEngine startAndReturnError:nil];
    if (_leftTriggerEngine) [_leftTriggerEngine startAndReturnError:nil];
    if (_rightTriggerEngine) [_rightTriggerEngine startAndReturnError:nil];
    if (_defaultEngine) [_defaultEngine startAndReturnError:nil];
}

- (void)applyBaselineTriggersOnDualSense:(GCDualSenseGamepad *)ds {
    if (!ds) return;
    _triggersVibrating = NO;
    // Modern DualSense design (like Sonic X Shadow Generations):
    // Keep triggers completely effortless & natural during menus, town exploration, walking, and idle.
    // Adaptive resistance activates dynamically ONLY during real psychokinesis, charging, boost, or vehicles!
    if (_dynamicTriggerActive && g_controllerVibrationEnabled.load(std::memory_order_acquire) && !_inMenuSoftTriggers) {
        [self applyDynamicSlopeOnDualSense:ds];
        return;
    }
    [ds.leftTrigger setModeOff];
    [ds.rightTrigger setModeOff];
}

- (void)applyDynamicSlopeOnDualSense:(GCDualSenseGamepad *)ds {
    if (!ds) return;
    if (!g_controllerVibrationEnabled.load(std::memory_order_acquire) || _inMenuSoftTriggers) {
        [ds.leftTrigger setModeOff];
        [ds.rightTrigger setModeOff];
        return;
    }
    if (_lastDynLStart > 0.02f || _lastDynLEnd > 0.02f) {
        [ds.leftTrigger setModeSlopeFeedbackWithStartPosition:0.12f
                                                  endPosition:0.92f
                                                startStrength:fminf(1.0f, fmaxf(0.0f, _lastDynLStart))
                                                  endStrength:fminf(1.0f, fmaxf(0.0f, _lastDynLEnd))];
    } else {
        [ds.leftTrigger setModeOff];
    }
    if (_lastDynRStart > 0.02f || _lastDynREnd > 0.02f) {
        [ds.rightTrigger setModeSlopeFeedbackWithStartPosition:0.08f
                                                   endPosition:0.94f
                                                 startStrength:fminf(1.0f, fmaxf(0.0f, _lastDynRStart))
                                                   endStrength:fminf(1.0f, fmaxf(0.0f, _lastDynREnd))];
    } else {
        [ds.rightTrigger setModeOff];
    }
}

- (void)applyProgressiveTriggersLeftStart:(float)lStart
                                  leftEnd:(float)lEnd
                               rightStart:(float)rStart
                                 rightEnd:(float)rEnd
                               controller:(GCController *)ctrl {
    if (!ctrl || ![ctrl.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]]) return;
    GCDualSenseGamepad *ds = (GCDualSenseGamepad *)ctrl.extendedGamepad;
    const BOOL active = (lStart > 0.02f || lEnd > 0.02f || rStart > 0.02f || rEnd > 0.02f) &&
                        g_controllerVibrationEnabled.load(std::memory_order_acquire) && !_inMenuSoftTriggers;
    if (!active) {
        if (_dynamicTriggerActive || _triggersVibrating) {
            _dynamicTriggerActive = NO;
            _lastDynLStart = _lastDynLEnd = _lastDynRStart = _lastDynREnd = 0.0f;
            [self applyBaselineTriggersOnDualSense:ds];
        }
        return;
    }
    const BOOL changed = !_dynamicTriggerActive ||
        fabsf(lStart - _lastDynLStart) >= 0.035f ||
        fabsf(lEnd   - _lastDynLEnd)   >= 0.035f ||
        fabsf(rStart - _lastDynRStart) >= 0.035f ||
        fabsf(rEnd   - _lastDynREnd)   >= 0.035f;
    if (!changed) return;
    _dynamicTriggerActive = YES;
    _triggersVibrating = NO;
    _triggerRestoreToken++;
    _lastDynLStart = lStart;
    _lastDynLEnd   = lEnd;
    _lastDynRStart = rStart;
    _lastDynREnd   = rEnd;
    [self applyDynamicSlopeOnDualSense:ds];
}

- (void)setMenuSoftTriggers:(BOOL)soft controller:(GCController *)ctrl {
    _inMenuSoftTriggers = soft;
    if (soft) {
        _dynamicTriggerActive = NO;
        _lastDynLStart = _lastDynLEnd = _lastDynRStart = _lastDynREnd = 0.0f;
    }
    if (ctrl && [ctrl.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]]) {
        _triggerRestoreToken++;
        [self applyBaselineTriggersOnDualSense:(GCDualSenseGamepad *)ctrl.extendedGamepad];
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
    if ([ctrl.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]]) {
        [self applyBaselineTriggersOnDualSense:(GCDualSenseGamepad *)ctrl.extendedGamepad];
    }
}

- (void)releaseAdaptiveTriggers:(GCController *)ctrl {
    _triggersVibrating = NO;
    _dynamicTriggerActive = NO;
    _lastDynLStart = _lastDynLEnd = _lastDynRStart = _lastDynREnd = 0.0f;
    _triggerRestoreToken++;
    if (ctrl && [ctrl.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]]) {
        GCDualSenseGamepad *ds = (GCDualSenseGamepad *)ctrl.extendedGamepad;
        [ds.leftTrigger setModeOff];
        [ds.rightTrigger setModeOff];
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
        // Recover automatically if engine went idle or audio session cycled
        NSError *restartErr = nil;
        [engine startAndReturnError:&restartErr];
        if (!restartErr) {
            [player startAtTime:CHHapticTimeImmediate error:nil];
        } else {
            _enginesStopped = YES;
        }
    }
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

    // DualSense Adaptive Trigger dynamic pulse coupled to strong attacks/explosions (never overrides active progressive kinetic R2!)
    if (_isDualSense && !_dynamicTriggerActive &&
        g_controllerVibrationEnabled.load(std::memory_order_acquire) &&
        [ctrl.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]]) {
        GCDualSenseGamepad *ds = (GCDualSenseGamepad *)ctrl.extendedGamepad;
        const float peak = fmaxf(triggerKick, fmaxf(fmaxf(leftAmp, rightAmp), fmaxf(transL, transR)));
        if (peak >= 0.44f && triggerKick >= 0.34f && !_inMenuSoftTriggers) {
            _triggersVibrating = YES;
            const float vibAmp = fminf(0.84f, peak * 0.80f);
            const float vibFreq = fminf(1.0f, 0.24f + sharpness * 0.70f);
            const float ltResist = fminf(0.62f, 0.16f + fmaxf(leftLow, triggerKick) * 0.44f);
            [ds.rightTrigger setModeVibrationWithStartPosition:0.22f amplitude:vibAmp frequency:vibFreq];
            [ds.leftTrigger setModeFeedbackWithStartPosition:0.36f resistiveStrength:ltResist];

            const uint64_t tok = ++_triggerRestoreToken;
            __weak typeof(self) weakSelf = self;
            __weak GCController *weakCtrl = ctrl;
            const NSTimeInterval restoreDelay = fmax(0.11, duration + 0.065);
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(restoreDelay * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                __strong typeof(self) strongSelf = weakSelf;
                GCController *strongCtrl = weakCtrl;
                if (!strongSelf || !strongCtrl || strongSelf->_triggerRestoreToken != tok) return;
                if ([strongCtrl.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]]) {
                    [strongSelf applyBaselineTriggersOnDualSense:(GCDualSenseGamepad *)strongCtrl.extendedGamepad];
                }
            });
        }
    }
}

- (void)playRumbleLow:(float)low high:(float)high controller:(GCController *)ctrl {
    if (!ctrl || !g_controllerVibrationEnabled.load(std::memory_order_acquire)) return;
    [self ensureEnginesStarted];

    GCDualSenseGamepad *ds = [ctrl.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]]
        ? (GCDualSenseGamepad *)ctrl.extendedGamepad
        : nil;

    if (low < 0.04f && high < 0.04f) {
        _prevLow = 0.0f;
        _prevHigh = 0.0f;
        if (ds && _triggersVibrating) {
            [self applyBaselineTriggersOnDualSense:ds];
        }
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

static void DispatchProgressiveAdaptiveTriggers(uint32_t playerIndex,
                                                bool broadcastAllIn1P,
                                                float lStart,
                                                float lEnd,
                                                float rStart,
                                                float rEnd) {
    dispatch_async(dispatch_get_main_queue(), ^{
        NSArray<GCController *> *pads = GetExtendedGamepads();
        const bool hasP2Phys = (SelectGCControllerForPlayer(1) != nil);
        if (broadcastAllIn1P && !hasP2Phys) {
            for (GCController *c in pads) {
                if ([c.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]]) {
                    MarathonDualSenseHapticsContext *ctx = GetOrCreateHapticsContext(c);
                    [ctx applyProgressiveTriggersLeftStart:lStart leftEnd:lEnd rightStart:rStart rightEnd:rEnd controller:c];
                }
            }
        } else {
            GCController *target = SelectGCControllerForPlayer(playerIndex);
            if (!target && playerIndex == 0) target = pads.firstObject;
            if (target && [target.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]]) {
                MarathonDualSenseHapticsContext *ctx = GetOrCreateHapticsContext(target);
                [ctx applyProgressiveTriggersLeftStart:lStart leftEnd:lEnd rightStart:rStart rightEnd:rEnd controller:target];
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
    // Live input steering & trigger telemetry (updated by ProcessGameplayActionHaptics; NEVER vibrates blindly!)
    std::atomic<int16_t> lastThumbLX{0};
    std::atomic<uint8_t> lastLeftTrigger{0};
    std::atomic<uint8_t> lastRightTrigger{0};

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

    // Silver Psychokinesis kinetic weight & caught-load simulator
    bool psiHoldActive = false;
    float psiGrabLoad = 0.0f;     // 0.0..1.0 progressive weight as Silver catches more objects/enemies
    float psiPeakTension = 0.0f;  // Peak kinetic tension reached before throw/release
    uint64_t psiLastCatchTickMs = 0;

    // Shadow Chaos Spear / Charge gradual ramp tracking
    float shadowChargePeak = 0.0f;

    // Track whether progressive triggers were last non-zero so we release cleanly to off
    bool triggersEngaged = false;
};

static PlayerActionHapticsState g_playerActionHaptics[2]{};

static void ProcessGameplayActionHaptics(uint32_t playerIndex, const MarathonTouchGamepadState& st) {
    if (playerIndex > 1) return;
    PlayerActionHapticsState& ps = g_playerActionHaptics[playerIndex];
    // Strictly capture steering pan & trigger squeeze positions for the engine-state simulator.
    // NEVER fire blind button-press haptics on A/B/X/Y/RB/RT (prevents false rumble on Jump, Circle/Triangle, and NPC talk!).
    ps.lastThumbLX.store(st.thumbLX, std::memory_order_relaxed);
    ps.lastLeftTrigger.store(st.leftTrigger, std::memory_order_relaxed);
    ps.lastRightTrigger.store(st.rightTrigger, std::memory_order_relaxed);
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
    ps.psiGrabLoad = 0.0f;
    ps.psiPeakTension = 0.0f;
    ps.shadowChargePeak = 0.0f;
    if (ps.triggersEngaged) {
        ps.triggersEngaged = false;
        DispatchProgressiveAdaptiveTriggers(playerIndex, (playerIndex == 0), 0.0f, 0.0f, 0.0f, 0.0f);
    }
}

static bool IsSilverCatchState(int32_t s) {
    return (s == MarathonStateID::VeniceUseCatchOne ||
            s == MarathonStateID::VeniceUseCatchOneJmp ||
            s == MarathonStateID::VeniceUseCatchAll ||
            s == MarathonStateID::VeniceCatchRide ||
            s == MarathonStateID::VeniceUseReflect);
}

static bool IsVehicleState(int32_t s) {
    return (s >= MarathonStateID::VehicleRunningBike && s <= MarathonStateID::VehicleRunningGlider);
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

    const bool canVibrate = vibEnabled &&
                            (snap.isInGameplay != 0) &&
                            !talkingOrLocked &&
                            !g_hapticsPausedOrMenu.load(std::memory_order_acquire) &&
                            !MarathonIOS_IsAppSuspended() &&
                            !g_genericMapperOpen.load(std::memory_order_acquire);

    if (!canVibrate || snap.stateId < 0) {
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
    const uint8_t curRT = ps.lastRightTrigger.load(std::memory_order_relaxed);
    const uint8_t curLT = ps.lastLeftTrigger.load(std::memory_order_relaxed);

    auto emit = [&](float lL, float rL, float lH, float rH,
                    float tL, float tR, float sharp, double dur, float trig,
                    uint64_t minGapMs) {
        uint64_t last = g_lastActionHapticMs[playerIndex].load(std::memory_order_relaxed);
        if (nowMs - last < minGapMs) return;
        g_lastActionHapticMs[playerIndex].store(nowMs, std::memory_order_relaxed);
        DispatchHDTactile(playerIndex, (playerIndex == 0),
                          lL * biasL, rL * biasR,
                          lH * biasL, rH * biasR,
                          tL * biasL, tR * biasR,
                          sharp, dur, trig);
    };

    float desiredLStart = 0.0f, desiredLEnd = 0.0f;
    float desiredRStart = 0.0f, desiredREnd = 0.0f;

    // ------------------------------------------------------------------------
    // 1. SILVER PSYCHOKINESIS KINETIC POWER SIMULATOR (Progressive R2 Weight + Crystalline Hum)
    //    - Heavier R2 trigger resistance as Silver grabs more enemies/objects AND as his Action Gauge depletes!
    //    - Instant weightless trigger release + directional kinetic throw wave on launch!
    // ------------------------------------------------------------------------
    const float gauge = std::fmax(0.0f, std::fmin(1.0f, snap.gaugeFraction));
    const float gaugeDrop = ps.prevGauge - gauge;
    const float drainPerSec = (dtSec > 0.001f && gaugeDrop > 0.0f) ? (gaugeDrop / dtSec) : 0.0f;
    const bool isSilver = (activeChar == MARATHON_HUD_CHAR_SILVER);

    if (isSilver) {
        const bool inCatchState = IsSilverCatchState(s);
        const bool rtHeld = (curRT >= 55);
        const bool gaugeActivelyDraining = (drainPerSec >= 0.025f);
        const bool shouldHoldPsi = inCatchState || (rtHeld && (ps.psiHoldActive || gaugeActivelyDraining) && gauge > 0.01f);

        if (shouldHoldPsi) {
            if (!ps.psiHoldActive) {
                ps.psiHoldActive = true;
                ps.psiGrabLoad = (s == MarathonStateID::VeniceUseCatchAll) ? 0.52f
                               : (inCatchState ? 0.24f : 0.08f);
                ps.psiPeakTension = ps.psiGrabLoad;
                ps.psiLastCatchTickMs = nowMs;
                // Delicate crystalline psychokinetic field ignition tick
                emit(0.08f, 0.08f, 0.24f, 0.28f, 0.20f, 0.26f, 0.90f, 0.048, 0.0f, 35);
            } else {
                // Detect catching additional enemies/objects via CatchAll transition, catch anim step, or faster gauge drain!
                const bool enteredCatchAll = (stateEntered && s == MarathonStateID::VeniceUseCatchAll);
                const bool enteredCatchOne = (stateEntered && (s == MarathonStateID::VeniceUseCatchOne || s == MarathonStateID::VeniceUseCatchOneJmp));
                const bool sharpCatchDrop  = (gaugeDrop >= 0.016f && (nowMs - ps.psiLastCatchTickMs) >= 140ULL);
                const bool animCatchStep   = (inCatchState && animChanged && (nowMs - ps.psiLastCatchTickMs) >= 160ULL);

                if (enteredCatchAll) {
                    ps.psiGrabLoad = std::fmin(1.0f, std::fmax(ps.psiGrabLoad + 0.22f, 0.56f));
                    ps.psiLastCatchTickMs = nowMs;
                    emit(0.14f, 0.16f, 0.34f, 0.40f, 0.30f, 0.38f, 0.92f, 0.055, 0.0f, 40);
                } else if (enteredCatchOne || sharpCatchDrop || animCatchStep) {
                    ps.psiGrabLoad = std::fmin(1.0f, ps.psiGrabLoad + 0.16f);
                    ps.psiLastCatchTickMs = nowMs;
                    // Crisp kinetic grab lock-on tick as each enemy/crate enters Silver's field
                    emit(0.10f, 0.12f, 0.28f, 0.34f, 0.24f, 0.32f, 0.92f, 0.045, 0.0f, 45);
                } else if (drainPerSec > 0.095f) {
                    // Sustained multi-object drain gradually builds telekinetic weight
                    const float extraLoad = std::fmin(0.45f, (drainPerSec - 0.095f) * 1.4f);
                    ps.psiGrabLoad = std::fmin(1.0f, ps.psiGrabLoad + extraLoad * dtSec);
                }
            }

            // Combine grabbed mass + Action Gauge depletion into smooth kinetic tension (0.14 -> 1.00)
            const float depletion = 1.0f - gauge;
            const float tension = std::fmax(0.14f, std::fmin(1.0f, 0.14f + 0.44f * ps.psiGrabLoad + 0.46f * depletion));
            if (tension > ps.psiPeakTension) ps.psiPeakTension = tension;

            // Progressive DualSense R2 kinetic weight curve (start -> end slope gets progressively harder to hold!)
            desiredRStart = 0.12f + 0.44f * tension; // 0.18 -> 0.56
            desiredREnd   = 0.26f + 0.72f * tension; // 0.36 -> 0.98
            if (tension > 0.45f) {
                const float counterBal = (tension - 0.45f) * 0.48f;
                desiredLStart = 0.08f + counterBal * 0.45f;
                desiredLEnd   = 0.16f + counterBal * 0.75f;
            }

            // Silky, harmonic stereo telekinetic hum scaled gradually with tension (zero harsh buzzing!)
            if (nowMs - ps.lastContinuousMs >= 88ULL) {
                ps.lastContinuousMs = nowMs;
                ps.cycleParity ^= 1U;
                const float baseHum = 0.07f + 0.28f * tension;
                const float shimmerL = baseHum * (ps.cycleParity ? 1.08f : 0.78f);
                const float shimmerR = baseHum * (ps.cycleParity ? 0.80f : 1.10f);
                const float lowWeight = (tension > 0.32f) ? ((tension - 0.32f) * 0.32f) : 0.0f;
                emit(lowWeight, lowWeight * 0.92f, shimmerL, shimmerR, 0.0f, 0.0f,
                     0.82f + 0.12f * tension, 0.078, 0.0f, 70);
            }
        } else if (ps.psiHoldActive) {
            // Psychokinesis just released / thrown! Snap R2 back to effortless & fire kinetic throw wave!
            const float releasePower = ps.psiPeakTension;
            ps.psiHoldActive = false;
            ps.psiGrabLoad = 0.0f;
            ps.psiPeakTension = 0.0f;
            const bool isThrowExit = (s == MarathonStateID::VeniceUseSmash2 ||
                                      s == MarathonStateID::VeniceUseSmash2Jump ||
                                      s == MarathonStateID::CommonThrow ||
                                      releasePower >= 0.28f);
            if (isThrowExit) {
                const float p = std::fmax(0.24f, std::fmin(1.0f, releasePower));
                emit(0.24f + 0.36f * p, 0.22f + 0.34f * p,
                     0.34f + 0.40f * p, 0.40f + 0.44f * p,
                     0.36f + 0.42f * p, 0.42f + 0.46f * p,
                     0.86f, 0.082, 0.0f, 35);
            }
        }
    } else if (ps.psiHoldActive) {
        ps.psiHoldActive = false;
        ps.psiGrabLoad = 0.0f;
        ps.psiPeakTension = 0.0f;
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
        // Subtle progressive tension on R2 during Spin Dash charge
        desiredRStart = 0.10f + 0.24f * curve;
        desiredREnd   = 0.20f + 0.44f * curve;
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
        desiredRStart = 0.14f + 0.32f * curve;
        desiredREnd   = 0.28f + 0.54f * curve;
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
            if (spdFrac > 0.20f && desiredREnd < 0.02f) {
                desiredRStart = 0.08f + 0.14f * spdFrac;
                desiredREnd   = 0.16f + 0.24f * spdFrac;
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

        // --- Vehicles (Progressive R2 accelerator & L2 brake resistance + subtle engine hum) ---
        case MarathonStateID::VehicleRunningBike:
        case MarathonStateID::VehicleRunningJeep:
        case MarathonStateID::VehicleRunningHover:
        case MarathonStateID::VehicleRunningGlider: {
            const float vSpd = std::fmax(0.0f, std::fmin(1.0f, std::fabs(snap.forwardSpeed) / 2800.0f));
            if (curRT >= 35) {
                desiredRStart = 0.12f + 0.18f * vSpd;
                desiredREnd   = 0.24f + 0.32f * vSpd;
            }
            if (curLT >= 35) {
                desiredLStart = 0.16f + 0.22f * vSpd;
                desiredLEnd   = 0.32f + 0.38f * vSpd;
            }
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

    // 6. Commit progressive DualSense adaptive triggers (throttled cleanly to ~16 Hz max, or immediate on release)
    const bool wantsTriggers = (desiredLStart > 0.02f || desiredLEnd > 0.02f ||
                                desiredRStart > 0.02f || desiredREnd > 0.02f);
    if (wantsTriggers) {
        if (!ps.triggersEngaged || (nowMs - ps.lastTriggerUpdateMs) >= 60ULL) {
            ps.triggersEngaged = true;
            ps.lastTriggerUpdateMs = nowMs;
            DispatchProgressiveAdaptiveTriggers(playerIndex, (playerIndex == 0),
                                                desiredLStart, desiredLEnd, desiredRStart, desiredREnd);
        }
    } else if (ps.triggersEngaged) {
        ps.triggersEngaged = false;
        ps.lastTriggerUpdateMs = nowMs;
        DispatchProgressiveAdaptiveTriggers(playerIndex, (playerIndex == 0), 0.0f, 0.0f, 0.0f, 0.0f);
    }

    ps.prevStateId = s;
    ps.prevAnimId = snap.animId;
    ps.prevRingCount = snap.ringCount;
    ps.hasPrevRings = true;
    ps.prevGauge = gauge;
    ps.prevVerticalSpeed = snap.verticalSpeed;
}


static void MarathonIOS_RefreshConnectedInputHardware(void) {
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
    if (tvMode) return NO;
    // Hide the ENTIRE overlay (including Gear button) only when the app explicitly hides it (e.g., setup/installer wizard).
    // When a physical controller or KB+M is active during gameplay, the virtual joystick hides via
    // MarathonIOS_ShouldHideVirtualPadForExternalInput() while the Clockwork Gear stays accessible with auto-fade + tap-to-wake!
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

static UIWindow *FindActiveAppWindow() {
    UIWindow *fallback = nil;
    for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
        if (![s isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)s;
        if (![ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
        for (UIWindow *w in ws.windows) {
            if (w.isKeyWindow) return w;
            if (!fallback && !w.hidden) fallback = w;
        }
    }
    return fallback;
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
        UIView *hostView = keyWin.rootViewController ? keyWin.rootViewController.view : keyWin;
        ConfigureInstantTouchDelivery(keyWin, hostView);
        MarathonIOS_LoadSavedGenericButtonMap();
        MarathonIOS_RefreshConnectedInputHardware();
        if (g_overlayView) {
            if (g_overlayView.superview != hostView) {
                [g_overlayView removeFromSuperview];
                g_overlayView.frame = hostView.bounds;
                [hostView addSubview:g_overlayView];
                [g_overlayView setNeedsLayout];
            }
            [g_overlayView applyInputDeviceVisibility];
            [hostView bringSubviewToFront:g_overlayView];
            if (g_genericMapperView) [hostView bringSubviewToFront:g_genericMapperView];
            return;
        }
        g_overlayView = [[MarathonTouchOverlayView alloc] initWithFrame:hostView.bounds];
        g_overlayView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        [hostView addSubview:g_overlayView];
        [hostView bringSubviewToFront:g_overlayView];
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
                if (ok) ProcessGameplayActionHaptics(0, *outState);
                return ok;
            }
            GCController *ctrl = SelectGCControllerForPlayer(0);
            if (!ctrl) return false;
            const bool useGenericMap = (dev == MARATHON_INPUT_GENERIC);
            const bool ok = ReadGCControllerState(ctrl, useGenericMap, outState);
            if (ok) ProcessGameplayActionHaptics(0, *outState);
            return ok;
        }
        if (playerIndex == 1) {
            GCController *ctrl = SelectGCControllerForPlayer(1);
            if (!ctrl) return false;
            // Player 2 NEVER uses P1's custom generic map: P2 Generic always uses classic Xbox mapping!
            const bool ok = ReadGCControllerState(ctrl, false, outState);
            if (ok) ProcessGameplayActionHaptics(1, *outState);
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
                } else if ([c.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]]) {
                    GCDualSenseGamepad *ds = (GCDualSenseGamepad *)c.extendedGamepad;
                    [ds.leftTrigger setModeOff];
                    [ds.rightTrigger setModeOff];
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
        "InputDev=%s(%d) Vib=%s PhysPads=%d KBM=%d Theme=%d P1HUD=%d P2HUD=%d P2Web=%d\\n",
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
        "TouchHealth: StickStaleResets=%u(phase=%u,missing=%u,frame=%u,driftGuard=%u) LiveL=(%.2f,%.2f) LiveR=(%.2f,%.2f) DPad=0x%X Btn=0x%X MainStallMs=%.1f\\n",
        staleResets, stalePhase, staleMissing, staleFrame, driftGuards,
        liveLX, liveLY, liveRX, liveRY, liveDPad, liveBtns, mainStallMs);

    @autoreleasepool {
        NSArray<GCController *> *pads = GetExtendedGamepads();
        if (pads.count == 0) {
            AppendCtrlDiagFmt(outBuf, outBufSize, pos, "Controllers: none\\n");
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
                    "  Pad#%lu: \\"%s\\" cat=\\"%s\\" style=%s pIdx=%ld hap=%d dsTrig=%d led=%d\\n",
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
            "  HapticsP%d: inGame=%u talk=%u state=%d anim=%u posture=0x%x v=(%.1f,%.1f) gauge=%.2f mat=%.2f rings=%u\\n",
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
                if ([c.extendedGamepad isKindOfClass:[GCDualSenseGamepad class]]) {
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

void MarathonIOS_GetVirtualControllerState(MarathonTouchGamepadState* outState) {
    if (!outState) return;
    outState->buttons      = g_buttons.load(std::memory_order_acquire);
    outState->leftTrigger  = g_lt.load(std::memory_order_acquire);
    outState->rightTrigger = g_rt.load(std::memory_order_acquire);
    outState->thumbLX      = g_lx.load(std::memory_order_acquire);
    outState->thumbLY      = g_ly.load(std::memory_order_acquire);
    outState->thumbRX      = g_rx.load(std::memory_order_acquire);
    outState->thumbRY      = g_ry.load(std::memory_order_acquire);
    ProcessGameplayActionHaptics(0, *outState);
}

void MarathonIOS_ResetVirtualControllerInputs(void) {
    g_buttons.store(0, std::memory_order_release);
    g_lt.store(0, std::memory_order_release);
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

} // extern "C"
`;
}

export function generateModManagerFiles(): { header: string; mm: string } {
  const header = `// Headless ChaosLoaderiOS Mod Folder Bridge for Documents/MarathonRecomp/mods
// (No in-app UI mod manager: external mod management is handled by ChaosLoaderiOS)
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef void (*MarathonIOS_ModStringCallback)(const char* value, void* userData);

// Ensures Documents/MarathonRecomp/mods exists so ChaosLoaderiOS and iOS Files always see it.
void MarathonIOS_EnsureModsDirectory(void);

// Lock-free atomic Mod runtime state (single authoritative isolation gate: false when zero active mods).
void MarathonIOS_SetModRuntimeState(bool active, uint32_t activeModCount, uint32_t indexedFileCount);
bool MarathonIOS_IsModRuntimeActive(void);
uint32_t MarathonIOS_GetActiveModCount(void);
uint32_t MarathonIOS_GetModIndexedFileCount(void);
void MarathonIOS_SetModActiveGameplay(bool inGameplay);
bool MarathonIOS_IsModActiveGameplay(void);

// Reads active mod load order & enabled codes written by ChaosLoaderiOS:
//   1. <userRoot>/mods/.modloader/profiles/profiles.json -> active profile JSON (Default.json)
//   2. <userRoot>/mods/.modloader/profiles/Default.json
//   3. <userRoot>/profiles/Default.json (legacy fallback)
//   4. <userRoot>/ModsConfig.toml or <userRoot>/mods/ModsConfig.toml ([Mods] ActiveMods = [...])
// Returns true if a ChaosLoaderiOS profile/config file exists on disk (even if EnabledMods is empty),
// or false if no profile file exists yet (caller may auto-discover all folders in mods/).
bool MarathonIOS_LoadChaosLoaderProfile(const char* userRootUtf8,
                                        MarathonIOS_ModStringCallback onEnabledMod,
                                        MarathonIOS_ModStringCallback onEnabledCode,
                                        void* userData,
                                        char* outSourceBuf,
                                        size_t outSourceBufSize);

#ifdef __cplusplus
}
#endif
`;

  const mm = `// Headless ChaosLoaderiOS Mod Folder Bridge for Documents/MarathonRecomp/mods
// Zero UIKit mod-manager UI: reads profiles written by ChaosLoaderiOS
// (https://github.com/hiperema95-ctrl/ChaosLoaderiOS) directly from the mods folder.

#import <Foundation/Foundation.h>
#include <ios_mod_manager.h>
#include <atomic>
#include <cstdio>

static std::atomic<bool> g_modRuntimeActive{false};
static std::atomic<uint32_t> g_activeModCount{0};
static std::atomic<uint32_t> g_modIndexedFileCount{0};
static std::atomic<bool> g_modActiveGameplay{false};

static void SetSourceLabel(char* outSourceBuf, size_t outSourceBufSize, const char* label) {
    if (outSourceBuf && outSourceBufSize > 0) {
        std::snprintf(outSourceBuf, outSourceBufSize, "%s", label ? label : "");
    }
}

static BOOL ParseChaosProfileJsonAtURL(NSURL *profileURL,
                                       MarathonIOS_ModStringCallback onEnabledMod,
                                       MarathonIOS_ModStringCallback onEnabledCode,
                                       void *userData) {
    if (!profileURL) return NO;
    NSData *data = [NSData dataWithContentsOfURL:profileURL];
    if (!data || data.length == 0) return NO;

    NSError *err = nil;
    id obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:&err];
    if (err || ![obj isKindOfClass:[NSDictionary class]]) {
        return NO;
    }

    NSDictionary *dict = (NSDictionary *)obj;
    id enabledModsObj = dict[@"EnabledMods"];
    if ([enabledModsObj isKindOfClass:[NSArray class]] && onEnabledMod) {
        for (id item in (NSArray *)enabledModsObj) {
            if ([item isKindOfClass:[NSString class]]) {
                NSString *s = [(NSString *)item stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
                if (s.length > 0) {
                    onEnabledMod(s.UTF8String, userData);
                }
            }
        }
    }

    id enabledCodesObj = dict[@"EnabledCodes"];
    if ([enabledCodesObj isKindOfClass:[NSArray class]] && onEnabledCode) {
        for (id item in (NSArray *)enabledCodesObj) {
            if ([item isKindOfClass:[NSString class]]) {
                NSString *s = [(NSString *)item stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
                if (s.length > 0) {
                    onEnabledCode(s.UTF8String, userData);
                }
            }
        }
    }

    return YES;
}

static BOOL ParseModsConfigTomlAtURL(NSURL *tomlURL,
                                     MarathonIOS_ModStringCallback onEnabledMod,
                                     void *userData) {
    if (!tomlURL) return NO;
    NSString *text = [NSString stringWithContentsOfURL:tomlURL encoding:NSUTF8StringEncoding error:nil];
    if (!text || text.length == 0) return NO;

    NSRange activeRange = [text rangeOfString:@"ActiveMods"];
    if (activeRange.location == NSNotFound) return NO;

    NSUInteger searchStart = NSMaxRange(activeRange);
    NSRange openBracket = [text rangeOfString:@"["
                                      options:0
                                        range:NSMakeRange(searchStart, text.length - searchStart)];
    if (openBracket.location == NSNotFound) return NO;

    NSUInteger innerStart = NSMaxRange(openBracket);
    NSRange closeBracket = [text rangeOfString:@"]"
                                       options:0
                                         range:NSMakeRange(innerStart, text.length - innerStart)];
    if (closeBracket.location == NSNotFound) return NO;

    NSString *listBody = [text substringWithRange:NSMakeRange(innerStart, closeBracket.location - innerStart)];
    if (onEnabledMod) {
        NSRegularExpression *regex = [NSRegularExpression regularExpressionWithPattern:@"\\"([^\\"]+)\\""
                                                                               options:0
                                                                                 error:nil];
        NSArray<NSTextCheckingResult *> *matches = [regex matchesInString:listBody
                                                                  options:0
                                                                    range:NSMakeRange(0, listBody.length)];
        for (NSTextCheckingResult *m in matches) {
            if (m.numberOfRanges >= 2) {
                NSString *folder = [listBody substringWithRange:[m rangeAtIndex:1]];
                folder = [folder stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
                if (folder.length > 0) {
                    onEnabledMod(folder.UTF8String, userData);
                }
            }
        }
    }

    return YES;
}

extern "C" {

void MarathonIOS_EnsureModsDirectory(void) {
    @autoreleasepool {
        NSFileManager *fm = [NSFileManager defaultManager];
        NSURL *docs = [[fm URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
        if (!docs) return;
        NSURL *modsRoot = [docs URLByAppendingPathComponent:@"MarathonRecomp/mods" isDirectory:YES];
        [fm createDirectoryAtURL:modsRoot withIntermediateDirectories:YES attributes:nil error:nil];
    }
}

void MarathonIOS_SetModRuntimeState(bool active, uint32_t activeModCount, uint32_t indexedFileCount) {
    g_activeModCount.store(active ? activeModCount : 0u, std::memory_order_relaxed);
    g_modIndexedFileCount.store(active ? indexedFileCount : 0u, std::memory_order_relaxed);
    g_modRuntimeActive.store(active, std::memory_order_release);
}

bool MarathonIOS_IsModRuntimeActive(void) {
    return g_modRuntimeActive.load(std::memory_order_acquire);
}

uint32_t MarathonIOS_GetActiveModCount(void) {
    return g_activeModCount.load(std::memory_order_acquire);
}

uint32_t MarathonIOS_GetModIndexedFileCount(void) {
    return g_modIndexedFileCount.load(std::memory_order_acquire);
}

void MarathonIOS_SetModActiveGameplay(bool inGameplay) {
    g_modActiveGameplay.store(inGameplay, std::memory_order_release);
}

bool MarathonIOS_IsModActiveGameplay(void) {
    return g_modActiveGameplay.load(std::memory_order_acquire);
}

bool MarathonIOS_LoadChaosLoaderProfile(const char* userRootUtf8,
                                        MarathonIOS_ModStringCallback onEnabledMod,
                                        MarathonIOS_ModStringCallback onEnabledCode,
                                        void* userData,
                                        char* outSourceBuf,
                                        size_t outSourceBufSize) {
    SetSourceLabel(outSourceBuf, outSourceBufSize, "");
    @autoreleasepool {
        NSFileManager *fm = [NSFileManager defaultManager];
        NSURL *rootURL = nil;
        if (userRootUtf8 && userRootUtf8[0] != '\\0') {
            rootURL = [NSURL fileURLWithPath:[NSString stringWithUTF8String:userRootUtf8] isDirectory:YES];
        } else {
            NSURL *docs = [[fm URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
            if (docs) {
                rootURL = [docs URLByAppendingPathComponent:@"MarathonRecomp" isDirectory:YES];
            }
        }
        if (!rootURL) return false;

        NSURL *modsRoot = [rootURL URLByAppendingPathComponent:@"mods" isDirectory:YES];
        [fm createDirectoryAtURL:modsRoot withIntermediateDirectories:YES attributes:nil error:nil];

        // 1. ChaosLoaderiOS standard profile directory: mods/.modloader/profiles/profiles.json -> active profile JSON
        NSURL *profilesDir = [modsRoot URLByAppendingPathComponent:@".modloader/profiles" isDirectory:YES];
        NSURL *profilesIndexURL = [profilesDir URLByAppendingPathComponent:@"profiles.json"];
        NSString *activeFilename = @"Default.json";

        NSData *indexData = [NSData dataWithContentsOfURL:profilesIndexURL];
        if (indexData && indexData.length > 0) {
            id idxObj = [NSJSONSerialization JSONObjectWithData:indexData options:0 error:nil];
            if ([idxObj isKindOfClass:[NSDictionary class]]) {
                NSDictionary *idxDict = (NSDictionary *)idxObj;
                NSInteger profIdx = [idxDict[@"ProfileIndex"] respondsToSelector:@selector(integerValue)]
                    ? [idxDict[@"ProfileIndex"] integerValue]
                    : 0;
                id listObj = idxDict[@"ProfilesList"];
                if ([listObj isKindOfClass:[NSArray class]]) {
                    NSArray *list = (NSArray *)listObj;
                    if (profIdx >= 0 && profIdx < (NSInteger)list.count) {
                        id entry = list[(NSUInteger)profIdx];
                        if ([entry isKindOfClass:[NSDictionary class]]) {
                            id fn = ((NSDictionary *)entry)[@"Filename"];
                            if ([fn isKindOfClass:[NSString class]] && ((NSString *)fn).length > 0) {
                                activeFilename = (NSString *)fn;
                            }
                        }
                    }
                }
            }
        }

        NSURL *activeProfileURL = [profilesDir URLByAppendingPathComponent:activeFilename];
        if ([fm fileExistsAtPath:activeProfileURL.path] &&
            ParseChaosProfileJsonAtURL(activeProfileURL, onEnabledMod, onEnabledCode, userData)) {
            SetSourceLabel(outSourceBuf, outSourceBufSize, "ChaosLoaderProfile");
            return true;
        }

        // 2. Direct fallback to mods/.modloader/profiles/Default.json if activeFilename differed
        if (![activeFilename isEqualToString:@"Default.json"]) {
            NSURL *defaultURL = [profilesDir URLByAppendingPathComponent:@"Default.json"];
            if ([fm fileExistsAtPath:defaultURL.path] &&
                ParseChaosProfileJsonAtURL(defaultURL, onEnabledMod, onEnabledCode, userData)) {
                SetSourceLabel(outSourceBuf, outSourceBufSize, "ChaosLoaderDefault");
                return true;
            }
        }

        // 3. Legacy fallback: <userRoot>/profiles/Default.json
        NSURL *legacyDefaultURL = [rootURL URLByAppendingPathComponent:@"profiles/Default.json"];
        if ([fm fileExistsAtPath:legacyDefaultURL.path] &&
            ParseChaosProfileJsonAtURL(legacyDefaultURL, onEnabledMod, onEnabledCode, userData)) {
            SetSourceLabel(outSourceBuf, outSourceBufSize, "LegacyProfile");
            return true;
        }

        // 4. ChaosLoaderiOS ModsConfig.toml (<userRoot>/ModsConfig.toml or <userRoot>/mods/ModsConfig.toml)
        NSURL *rootToml = [rootURL URLByAppendingPathComponent:@"ModsConfig.toml"];
        if ([fm fileExistsAtPath:rootToml.path] &&
            ParseModsConfigTomlAtURL(rootToml, onEnabledMod, userData)) {
            SetSourceLabel(outSourceBuf, outSourceBufSize, "ModsConfigToml");
            return true;
        }
        NSURL *modsToml = [modsRoot URLByAppendingPathComponent:@"ModsConfig.toml"];
        if ([fm fileExistsAtPath:modsToml.path] &&
            ParseModsConfigTomlAtURL(modsToml, onEnabledMod, userData)) {
            SetSourceLabel(outSourceBuf, outSourceBufSize, "ModsConfigToml");
            return true;
        }

        return false;
    }
}

} // extern "C"
`;

  return { header, mm };
}

export function generateCurlStubFiles(): { header: string; mm: string } {
  const header = `// Clean-room libcurl compatibility header for MarathonRecomp v1.0.0 on iOS
// Backed by native NSURLSession in ios/curl_ios_stub.mm (used by install/update_checker.cpp)
#pragma once

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef void CURL;

typedef enum {
    CURLE_OK = 0,
    CURLE_UNSUPPORTED_PROTOCOL = 1,
    CURLE_FAILED_INIT = 2,
    CURLE_URL_MALFORMAT = 3,
    CURLE_COULDNT_CONNECT = 7,
    CURLE_OUT_OF_MEMORY = 27,
    CURLE_OPERATION_TIMEDOUT = 28,
    CURLE_HTTP_RETURNED_ERROR = 22
} CURLcode;

typedef int CURLoption;
enum {
    CURLOPT_URL = 10002,
    CURLOPT_WRITEDATA = 10001,
    CURLOPT_USERAGENT = 10018,
    CURLOPT_WRITEFUNCTION = 20011,
    CURLOPT_FOLLOWLOCATION = 52
};

#define CURL_GLOBAL_DEFAULT 3L

typedef size_t (*curl_write_callback)(void* contents, size_t size, size_t nmemb, void* userdata);

CURLcode curl_global_init(long flags);
void curl_global_cleanup(void);
CURL* curl_easy_init(void);
CURLcode curl_easy_setopt(CURL* handle, CURLoption option, ...);
CURLcode curl_easy_perform(CURL* handle);
void curl_easy_cleanup(CURL* handle);
const char* curl_easy_strerror(CURLcode code);

// Replaces unavailable std::system("open ...") in UpdateChecker::visitWebsite() on iOS
void MarathonIOS_OpenURL(const char* url);

#ifdef __cplusplus
}
#endif
`;

  const mm = `// Clean-room NSURLSession-backed libcurl compatibility layer for iOS 17+
// Eliminates desktop libcurl dependency while keeping UpdateChecker functional on iOS.

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#include <curl/curl.h>

#include <cstdarg>
#include <memory>
#include <mutex>
#include <string>

struct MarathonCurlHandle {
    std::string url;
    std::string userAgent;
    curl_write_callback writeFn = nullptr;
    void* writeData = nullptr;
    long followLocation = 1;
};

struct MarathonCurlAsyncState {
    std::mutex mtx;
    std::string body;
    NSInteger statusCode = 0;
    bool hasError = false;
    bool hasData = false;
};

extern "C" {

CURLcode curl_global_init(long) {
    return CURLE_OK;
}

void curl_global_cleanup(void) {}

CURL* curl_easy_init(void) {
    return new MarathonCurlHandle();
}

CURLcode curl_easy_setopt(CURL* handle, CURLoption option, ...) {
    if (!handle) return CURLE_FAILED_INIT;
    auto* ctx = static_cast<MarathonCurlHandle*>(handle);
    va_list args;
    va_start(args, option);
    switch (option) {
        case CURLOPT_URL: {
            const char* s = va_arg(args, const char*);
            ctx->url = s ? s : "";
            break;
        }
        case CURLOPT_USERAGENT: {
            const char* s = va_arg(args, const char*);
            ctx->userAgent = s ? s : "";
            break;
        }
        case CURLOPT_WRITEFUNCTION: {
            ctx->writeFn = va_arg(args, curl_write_callback);
            break;
        }
        case CURLOPT_WRITEDATA: {
            ctx->writeData = va_arg(args, void*);
            break;
        }
        case CURLOPT_FOLLOWLOCATION: {
            ctx->followLocation = va_arg(args, long);
            break;
        }
        default:
            break;
    }
    va_end(args);
    return CURLE_OK;
}

CURLcode curl_easy_perform(CURL* handle) {
    if (!handle) return CURLE_FAILED_INIT;
    auto* ctx = static_cast<MarathonCurlHandle*>(handle);
    if (ctx->url.empty()) return CURLE_URL_MALFORMAT;

    @autoreleasepool {
        NSString* urlStr = [NSString stringWithUTF8String:ctx->url.c_str()];
        NSURL* nsUrl = [NSURL URLWithString:urlStr];
        if (!nsUrl) return CURLE_URL_MALFORMAT;

        NSMutableURLRequest* req = [NSMutableURLRequest requestWithURL:nsUrl];
        req.timeoutInterval = 12.0;
        if (!ctx->userAgent.empty()) {
            NSString* ua = [NSString stringWithUTF8String:ctx->userAgent.c_str()];
            [req setValue:ua forHTTPHeaderField:@"User-Agent"];
        }

        // Use an ephemeral NSURLSession (RAM-only, no Library/Caches SQLite DB creation on first launch in LiveContainer)
        // and copy response bytes into heap-owned std::shared_ptr inside the completion handler to guarantee zero use-after-free.
        NSURLSessionConfiguration* cfg = [NSURLSessionConfiguration ephemeralSessionConfiguration];
        cfg.timeoutIntervalForRequest = 12.0;
        cfg.timeoutIntervalForResource = 15.0;
        NSURLSession* session = [NSURLSession sessionWithConfiguration:cfg];

        auto state = std::make_shared<MarathonCurlAsyncState>();
        dispatch_semaphore_t sem = dispatch_semaphore_create(0);

        NSURLSessionDataTask* task = [session
            dataTaskWithRequest:req
              completionHandler:^(NSData* data, NSURLResponse* response, NSError* error) {
                  {
                      std::lock_guard<std::mutex> lock(state->mtx);
                      state->hasError = (error != nil);
                      if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
                          state->statusCode = ((NSHTTPURLResponse*)response).statusCode;
                      }
                      if (data != nil) {
                          state->hasData = true;
                          if (data.length > 0 && data.bytes != nullptr) {
                              state->body.assign(static_cast<const char*>(data.bytes), static_cast<size_t>(data.length));
                          }
                      }
                  }
                  dispatch_semaphore_signal(sem);
              }];
        [task resume];

        if (dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(15 * NSEC_PER_SEC))) != 0) {
            [task cancel];
            [session invalidateAndCancel];
            return CURLE_OPERATION_TIMEDOUT;
        }
        [session finishTasksAndInvalidate];

        std::string bodyCopy;
        NSInteger statusCode = 0;
        bool hasError = false;
        bool hasData = false;
        {
            std::lock_guard<std::mutex> lock(state->mtx);
            hasError = state->hasError;
            hasData = state->hasData;
            statusCode = state->statusCode;
            bodyCopy = std::move(state->body);
        }

        if (hasError || !hasData) {
            return CURLE_COULDNT_CONNECT;
        }
        if (statusCode >= 400) {
            return CURLE_HTTP_RETURNED_ERROR;
        }

        if (ctx->writeFn && !bodyCopy.empty()) {
            ctx->writeFn(bodyCopy.data(), 1, bodyCopy.size(), ctx->writeData);
        }
        return CURLE_OK;
    }
}

void curl_easy_cleanup(CURL* handle) {
    delete static_cast<MarathonCurlHandle*>(handle);
}

const char* curl_easy_strerror(CURLcode code) {
    switch (code) {
        case CURLE_OK: return "No error";
        case CURLE_URL_MALFORMAT: return "Malformed URL";
        case CURLE_COULDNT_CONNECT: return "Couldn't connect to server";
        case CURLE_OPERATION_TIMEDOUT: return "Operation timed out";
        case CURLE_HTTP_RETURNED_ERROR: return "HTTP server returned error";
        default: return "iOS NSURLSession request error";
    }
}

void MarathonIOS_OpenURL(const char* url) {
    if (!url || !url[0]) return;
    NSString* urlStr = [NSString stringWithUTF8String:url];
    NSURL* nsUrl = [NSURL URLWithString:urlStr];
    if (!nsUrl) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        [[UIApplication sharedApplication] openURL:nsUrl options:@{} completionHandler:nil];
    });
}

} // extern "C"
`;

  return { header, mm };
}

export function generateCMakeFiles(p: MarathonIosTemplateParams): {
  marathonIosCmake: string;
  iosPortTargetCmake: string;
} {
  const isLiveContainerCompat = p.targetInstaller === 'both' || p.targetInstaller === 'livecontainer';
  const rendererDef =
    p.rendererBackend === 'metal3-native'
      ? 'MARATHON_RECOMP_METAL=1\n    MARATHON_IOS_NATIVE_METAL=1'
      : 'MARATHON_IOS_MOLTENVK=1';

  const marathonIosCmake = `# Clean-room iOS arm64 CMake configuration for sonicnext-dev/MarathonRecomp v1.0.0
# Included at root CMakeLists.txt BEFORE thirdparty/ and tools/ so iOS cross-compilation
# finds static FreeType, FFmpeg, NFD, CURL, and macOS host tools cleanly.

option(MARATHON_IOS_PORT "Enable iOS arm64 clean-room port" ON)

if(CMAKE_SYSTEM_NAME STREQUAL "iOS")
    message(STATUS "Configuring MarathonRecomp v1.0.0 for iOS arm64 (Deployment Target: ${p.deploymentTarget})")

    # Allow find_package(Freetype) and static iOS deps outside Xcode iPhoneOS.sdk sysroot
    set(CMAKE_FIND_ROOT_PATH_MODE_PACKAGE BOTH)
    set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY BOTH)
    set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE BOTH)
    set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)

    if(DEFINED MARATHON_IOS_FREETYPE_ROOT AND EXISTS "\${MARATHON_IOS_FREETYPE_ROOT}/lib/libfreetype.a")
        list(APPEND CMAKE_FIND_ROOT_PATH "\${MARATHON_IOS_FREETYPE_ROOT}")
        list(APPEND CMAKE_PREFIX_PATH "\${MARATHON_IOS_FREETYPE_ROOT}")
        set(FREETYPE_LIBRARY "\${MARATHON_IOS_FREETYPE_ROOT}/lib/libfreetype.a" CACHE FILEPATH "Static iOS FreeType library" FORCE)
        set(FREETYPE_INCLUDE_DIRS "\${MARATHON_IOS_FREETYPE_ROOT}/include/freetype2" CACHE PATH "Static iOS FreeType headers" FORCE)
        set(FREETYPE_INCLUDE_DIR_ft2build "\${MARATHON_IOS_FREETYPE_ROOT}/include/freetype2" CACHE PATH "FreeType ft2build.h dir" FORCE)
        set(FREETYPE_INCLUDE_DIR_freetype2 "\${MARATHON_IOS_FREETYPE_ROOT}/include/freetype2" CACHE PATH "FreeType freetype2 headers dir" FORCE)
        set(MARATHON_IOS_FREETYPE_LIB "\${MARATHON_IOS_FREETYPE_ROOT}/lib/libfreetype.a")
        message(STATUS "Using static iOS FreeType: \${MARATHON_IOS_FREETYPE_LIB}")
    endif()

    if(DEFINED MARATHON_IOS_FFMPEG_ROOT AND EXISTS "\${MARATHON_IOS_FFMPEG_ROOT}/include/libavcodec/avcodec.h")
        list(APPEND CMAKE_FIND_ROOT_PATH "\${MARATHON_IOS_FFMPEG_ROOT}")
        message(STATUS "Using static iOS FFmpeg (XMA decoder): \${MARATHON_IOS_FFMPEG_ROOT}")
    endif()

    add_compile_definitions(
        MARATHON_IOS_PORT=1
        MARATHON_IOS_PROMOTION_120HZ=1
        MARATHON_IOS_METALFX=1
        ${rendererDef}
        ${p.enableDirectXisoImport ? 'MARATHON_IOS_STREAMING_XISO=1' : 'MARATHON_IOS_STREAMING_XISO=0'}
    )

    # Apple Silicon ARMv8.4-A codegen (LSE single-instruction atomics, RCPC, FP16, dotprod, P-core scheduling)
    # Runs cleanly on Apple A13..A18 Pro (iPhone 11..16 Pro, SE 2/3) and A13+/M-series iPads without ARMv8.5 SIGILL.
    add_compile_options(-mcpu=apple-a13 -fno-math-errno)

    ${isLiveContainerCompat ? `# Position-independent executable required for both Feather and LiveContainer
    add_compile_options(-fPIC)
    add_link_options(-Wl,-pie)` : `# Standard iOS arm64 executable flags`}

    set(MARATHON_IOS_FRAMEWORKS
        "-framework Foundation"
        "-framework UIKit"
        "-framework Metal"
        "-weak_framework MetalFX"
        "-framework QuartzCore"
        "-framework CoreGraphics"
        "-framework CoreImage"
        "-framework ImageIO"
        "-framework Network"
        "-framework CoreFoundation"
        "-framework CoreHaptics"
        "-framework GameController"
        "-framework AVFoundation"
        "-framework AudioToolbox"
        "-framework UniformTypeIdentifiers"
        "-framework CoreMedia"
        "-framework CoreVideo"
        "-framework VideoToolbox"
        "-framework IOSurface"
        "-framework Security"
    )
endif()

# Called from thirdparty/CMakeLists.txt when cross-compiling for iOS
function(marathon_setup_ios_thirdparty)
    if(NOT CMAKE_SYSTEM_NAME STREQUAL "iOS")
        return()
    endif()

    # 1. Native iOS Files Picker (nfd::nfd) replacing desktop nativefiledialog-extended
    if(NOT TARGET nfd)
        add_library(nfd INTERFACE)
        add_library(nfd::nfd ALIAS nfd)
        target_include_directories(nfd INTERFACE
            "\${CMAKE_SOURCE_DIR}/MarathonRecomp/ios_compat/include"
        )
    endif()

    # 2. Static iOS arm64 FFmpeg (ffmpeg) replacing desktop prebuilt ffmpeg-core
    if(NOT TARGET ffmpeg)
        if(NOT DEFINED MARATHON_IOS_FFMPEG_ROOT OR NOT EXISTS "\${MARATHON_IOS_FFMPEG_ROOT}/include/libavcodec/avcodec.h")
            message(FATAL_ERROR "Missing iOS FFmpeg root. Set MARATHON_IOS_FFMPEG_ROOT to the static arm64 FFmpeg install prefix.")
        endif()
        add_library(ffmpeg INTERFACE)
        target_include_directories(ffmpeg INTERFACE "\${MARATHON_IOS_FFMPEG_ROOT}/include")
        foreach(component avformat avcodec swscale avutil swresample)
            set(archive "\${MARATHON_IOS_FFMPEG_ROOT}/lib/lib\${component}.a")
            if(NOT EXISTS "\${archive}")
                message(FATAL_ERROR "Missing static iOS FFmpeg archive: \${archive}")
            endif()
            target_link_libraries(ffmpeg INTERFACE "\${archive}")
        endforeach()
        target_link_libraries(ffmpeg INTERFACE
            z bz2 iconv
            "-framework AudioToolbox"
            "-framework CoreMedia"
            "-framework VideoToolbox"
            "-framework CoreVideo"
            "-framework Security"
        )
    endif()

    # 3. Clean-room NSURLSession libcurl compatibility target (CURL::libcurl)
    if(NOT TARGET CURL::libcurl)
        add_library(marathon_ios_curl INTERFACE)
        add_library(CURL::libcurl ALIAS marathon_ios_curl)
        target_include_directories(marathon_ios_curl INTERFACE
            "\${CMAKE_SOURCE_DIR}/MarathonRecomp/ios_compat/include"
        )
    endif()
endfunction()

# Called from root CMakeLists.txt instead of add_subdirectory(tools) when cross-compiling for iOS
macro(marathon_setup_ios_host_tools)
    if(CMAKE_SYSTEM_NAME STREQUAL "iOS")
        set(_HOST_TOOL_MAP
            "file_to_c:MARATHON_HOST_FILE_TO_C"
            "u8extract:MARATHON_HOST_U8EXTRACT"
            "xexshaderextract:MARATHON_HOST_XEXSHADEREXTRACT"
            "XenonRecomp:MARATHON_HOST_XENON_RECOMP"
            "XenosRecomp:MARATHON_HOST_XENOS_RECOMP"
        )
        foreach(_entry IN LISTS _HOST_TOOL_MAP)
            string(REPLACE ":" ";" _pair "\${_entry}")
            list(GET _pair 0 _tool_name)
            list(GET _pair 1 _tool_var)
            if(NOT DEFINED \${_tool_var} OR NOT EXISTS "\${\${_tool_var}}")
                message(FATAL_ERROR "Missing macOS host tool \${_tool_name} (\${_tool_var}='\${\${_tool_var}}'). Build host tools first.")
            endif()
            if(NOT TARGET \${_tool_name})
                add_executable(\${_tool_name} IMPORTED GLOBAL)
                set_target_properties(\${_tool_name} PROPERTIES IMPORTED_LOCATION "\${\${_tool_var}}")
            endif()
        endforeach()

        # Cross-compile only the runtime libraries from tools/ needed by MarathonRecomp
        set(THIRDPARTY_ROOT "\${CMAKE_SOURCE_DIR}/tools/XenonRecomp/thirdparty")
        add_subdirectory("\${THIRDPARTY_ROOT}" "xenon-thirdparty")
        add_subdirectory("\${CMAKE_SOURCE_DIR}/tools/XenonRecomp/XenonUtils" "xenon-utils")
        add_subdirectory("\${CMAKE_SOURCE_DIR}/tools/XenosRecomp/thirdparty/zstd/build/cmake" "zstd")

        # Keep host macOS dxc-macos available for compile_shader SPIR-V generation
        set(DXC_HOST_ROOT "\${CMAKE_SOURCE_DIR}/tools/XenosRecomp/thirdparty/dxc-bin")
        if(CMAKE_HOST_SYSTEM_PROCESSOR MATCHES "arm64|aarch64")
            set(DXC_HOST_ARCH arm64)
        else()
            set(DXC_HOST_ARCH x64)
        endif()
        set(DIRECTX_DXC_TOOL
            "DYLD_LIBRARY_PATH=\${DXC_HOST_ROOT}/lib/\${DXC_HOST_ARCH}"
            "\${DXC_HOST_ROOT}/bin/\${DXC_HOST_ARCH}/dxc-macos"
            CACHE INTERNAL "Host macOS DXC compiler for iOS cross-compile" FORCE
        )
    endif()
endmacro()
`;

  const iosPortTargetCmake = `# Target-level iOS linking & app bundle metadata helper
function(marathon_configure_ios_target TARGET_NAME)
    if(NOT CMAKE_SYSTEM_NAME STREQUAL "iOS")
        return()
    endif()

    target_compile_options(\${TARGET_NAME} PRIVATE -fvisibility=hidden)

    target_include_directories(\${TARGET_NAME} PRIVATE
        "\${CMAKE_SOURCE_DIR}/MarathonRecomp/ios_compat/include"
    )

    target_link_libraries(\${TARGET_NAME} PRIVATE
        \${MARATHON_IOS_FRAMEWORKS}
        \${MARATHON_IOS_FREETYPE_LIB}
        "-lz"
        "-lbz2"
        "-liconv"
    )

    set_target_properties(\${TARGET_NAME} PROPERTIES
        OUTPUT_NAME "MarathonRecomp"
        MACOSX_BUNDLE TRUE
        MACOSX_BUNDLE_INFO_PLIST "\${CMAKE_SOURCE_DIR}/ios/Info.plist"
        XCODE_ATTRIBUTE_PRODUCT_BUNDLE_IDENTIFIER "${p.bundleId}"
        XCODE_ATTRIBUTE_IPHONEOS_DEPLOYMENT_TARGET "${p.deploymentTarget}"
        XCODE_ATTRIBUTE_CODE_SIGN_ENTITLEMENTS "\${CMAKE_SOURCE_DIR}/ios/Entitlements.plist"
    )
endfunction()
`;

  return { marathonIosCmake, iosPortTargetCmake };
}

export function generateLosslessScalerHeader(): string {
  return `// Native Apple MetalFX Upscaling (MTLFXTemporalScaler / MTLFXSpatialScaler)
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
`;
}

export function generateLosslessScalerMm(): string {
  return `// Native Apple MetalFX Upscaling + Two-Tier 2x Frame Interpolation Pipeline for MarathonRecomp iOS
// Target: iPhone 16 Pro (Apple A18 Pro GPU, 120Hz ProMotion OLED, iOS 17..27+)
//
// Key Architectural Guarantees:
//   1. ZERO double-resampling: g_intermediaryBackBufferTexture is already at viewport output resolution (containing
//      Sonic '06's crisp native-res rings/score/menus). Spatial/Off modes NEVER downscale it — they preserve 1:1
//      pixel sharpness + optional Contrast-Adaptive Sharpening (CAS) in the final composite pass (~0.08ms!).
//   2. ZERO wasted optical-flow compute when FrameGen=Off and Upscaling!=Temporal (keeps A18 Pro ice-cold!).
//   3. GUARANTEED 2x Frame Generation (60->120, 40->80, 30->60 FPS):
//        - Tier 1: Native Apple MTLFXFrameInterpolator (iOS 26+/27+ when available on Metal 3 command buffers)
//        - Tier 2: Ultra-fast Native Metal 3 Depth-Guided Bidirectional Optical Flow Interpolator (mfx_interp_bidir)
//                  using a tiny 1/8 -> 1/4 pyramid (~0.35ms total on A18 Pro!) with static-HUD lock & occlusion guard.
//   4. ZERO presentAfterMinimumDuration stalls: CAMetalLayer.framebufferOnly = YES (full AFBC!) + plain [drawable present]
//      + dedicated MarathonIOSMetalFXPacer thread synced via MTLSharedEvent at exact +halfPeriod cadence (~8.33ms @ 120Hz).
//   5. Clean UI/HUD separation: ImGui overlay (g_iosUiOverlayTexture) is composited razor-sharp POST-interpolation
//      onto BOTH the interpolated frame and the real frame (zero ghosting/warping on FPS counter, menus & text).

#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#import <QuartzCore/QuartzCore.h>
#import <UIKit/UIKit.h>
#import <objc/message.h>
#import <objc/runtime.h>
#import <os/lock.h>
#include <pthread.h>
#include <pthread/qos.h>

#if __has_include(<MetalFX/MetalFX.h>)
#define MARATHON_HAS_METALFX_SDK 1
#import <MetalFX/MetalFX.h>
#else
#define MARATHON_HAS_METALFX_SDK 0
#endif

// Always probe/invoke iOS 26+ MTLFXFrameInterpolator dynamically via objc_msgSend so the file
// compiles cleanly across Xcode 16, Xcode 26, and Xcode 27 SDK header revisions.
#define MARATHON_HAS_METALFX_FI_HEADERS 0

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <cstdio>
#include <cstring>
#include <mutex>
#include <thread>

#include <ios_lossless_scaler.h>
#include <ios_mod_manager.h>
#include <ios_virtual_controller.h>
#include <ios_p2_server.h>

#if !MARATHON_HAS_METALFX_FI_HEADERS
@protocol MarathonMTLFXFrameInterpolatorProto <NSObject>
@property (nonatomic, readonly) MTLTextureUsage colorTextureUsage;
@property (nonatomic, readonly) MTLTextureUsage outputTextureUsage;
@property (nonatomic, readonly) MTLTextureUsage depthTextureUsage;
@property (nonatomic, readonly) MTLTextureUsage motionTextureUsage;
@property (nonatomic, readonly) MTLTextureUsage uiTextureUsage;
@property (nonatomic, retain, nullable) id<MTLTexture> colorTexture;
@property (nonatomic, retain, nullable) id<MTLTexture> prevColorTexture;
@property (nonatomic, retain, nullable) id<MTLTexture> depthTexture;
@property (nonatomic, retain, nullable) id<MTLTexture> motionTexture;
@property (nonatomic, retain, nullable) id<MTLTexture> uiTexture;
@property (nonatomic, retain, nullable) id<MTLTexture> outputTexture;
@property (nonatomic, assign) float motionVectorScaleX;
@property (nonatomic, assign) float motionVectorScaleY;
@property (nonatomic, assign) float deltaTime;
@property (nonatomic, assign) float nearPlane;
@property (nonatomic, assign) float farPlane;
@property (nonatomic, assign) float fieldOfView;
@property (nonatomic, assign) float aspectRatio;
@property (nonatomic, assign) float jitterOffsetX;
@property (nonatomic, assign) float jitterOffsetY;
@property (nonatomic, assign) BOOL isDepthReversed;
@property (nonatomic, assign) BOOL isUITextureComposited;
@property (nonatomic, assign) BOOL shouldResetHistory;
@property (nonatomic, retain, nullable) id<MTLFence> fence;
- (void)encodeToCommandBuffer:(id<MTLCommandBuffer>)commandBuffer;
@end
#endif

namespace {

struct MfxPrepParams {
    uint32_t dstWidth;
    uint32_t dstHeight;
    uint32_t luma4Width;
    uint32_t luma4Height;
    uint32_t hasDepth;
    uint32_t writeFullDepth;
    uint32_t writeLuma4;
    uint32_t pad0;
};

struct MfxLuma4Params {
    uint32_t luma4Width;
    uint32_t luma4Height;
    uint32_t hasDepth;
    uint32_t pad0;
};

struct MfxDownParams {
    uint32_t dstWidth;
    uint32_t dstHeight;
};

struct MfxMotionParams {
    uint32_t currW;
    uint32_t currH;
    uint32_t flowW;
    uint32_t flowH;
    uint32_t hasPrev;
    uint32_t hasCameraMatrices;
    uint32_t pad0;
    uint32_t pad1;
    float currToPrevClip[16];
};

struct MfxCompositeParams {
    float vpOffsetX;
    float vpOffsetY;
    float vpScaleX;
    float vpScaleY;
    float gamma;
    float sharpenStrength;
    uint32_t applyGamma;
    uint32_t hasUi;
    uint32_t flowW;
    uint32_t flowH;
    float interpT;
    uint32_t hasPrev;
    float sceneCropX;
    float sceneCropY;
    float sceneCropW;
    float sceneCropH;
};

// Ultra-lightweight native Apple Silicon Metal shaders (<0.4ms Plume overhead + zero-write fused Pacer Frame A!)
static const char * const kMetalFXHelperMSL = R"MSL(
#include <metal_stdlib>
using namespace metal;

struct MfxPrepParams {
    uint dstWidth;
    uint dstHeight;
    uint luma4Width;
    uint luma4Height;
    uint hasDepth;
    uint writeFullDepth;
    uint writeLuma4;
    uint pad0;
};

struct MfxLuma4Params {
    uint luma4Width;
    uint luma4Height;
    uint hasDepth;
    uint pad0;
};

struct MfxDownParams {
    uint dstWidth;
    uint dstHeight;
};

struct MfxMotionParams {
    uint currW;
    uint currH;
    uint flowW;
    uint flowH;
    uint hasPrev;
    uint hasCameraMatrices;
    uint pad0;
    uint pad1;
    float4x4 currToPrevClip;
};

struct MfxCompositeParams {
    float vpOffsetX;
    float vpOffsetY;
    float vpScaleX;
    float vpScaleY;
    float gamma;
    float sharpenStrength;
    uint applyGamma;
    uint hasUi;
    uint flowW;
    uint flowH;
    float interpT;
    uint hasPrev;
    float sceneCropX;
    float sceneCropY;
    float sceneCropW;
    float sceneCropH;
};

struct MfxVSOut {
    float4 position [[position]];
    float2 uv;
};

// 1a. Scene prep for Temporal mode (or mismatched size fallback): copies scene color + optional R32F depth + 1/4 luma/depth.
//     Gamma is deferred to the final composite pass so every mode shares identical brightness & zero redundant pow()!
kernel void mfx_prep_color_depth(
    texture2d<half, access::sample>  srcScene   [[texture(0)]],
    texture2d<float, access::sample> srcDepth   [[texture(1)]],
    texture2d<half, access::write>   dstColor   [[texture(2)]],
    texture2d<float, access::write>  dstDepth   [[texture(3)]],
    texture2d<half, access::write>   dstLuma4   [[texture(4)]],
    texture2d<float, access::write>  dstDepth4  [[texture(5)]],
    constant MfxPrepParams& p [[buffer(0)]],
    uint2 gid [[thread_position_in_grid]])
{
    if (gid.x >= p.dstWidth || gid.y >= p.dstHeight) {
        return;
    }
    constexpr sampler linSamp(coord::normalized, address::clamp_to_edge, filter::linear);
    constexpr sampler ptSamp(coord::normalized, address::clamp_to_edge, filter::nearest);

    float2 uv = (float2(gid) + 0.5f) / float2(float(p.dstWidth), float(p.dstHeight));
    half3 rgb = srcScene.sample(linSamp, uv).rgb;
    dstColor.write(half4(rgb, 1.0h), gid);

    float d = 1.0f;
    if (p.hasDepth != 0u && (p.writeFullDepth != 0u || p.writeLuma4 != 0u)) {
        d = clamp(srcDepth.sample(ptSamp, uv).r, 0.0f, 1.0f);
    }
    if (p.writeFullDepth != 0u) {
        dstDepth.write(float4(d, 0.0f, 0.0f, 1.0f), gid);
    }
    if (p.writeLuma4 != 0u && (gid.x & 3u) == 0u && (gid.y & 3u) == 0u) {
        uint2 qCoord = gid >> 2u;
        if (qCoord.x < p.luma4Width && qCoord.y < p.luma4Height) {
            half luma = dot(rgb, half3(0.2126h, 0.7152h, 0.0722h));
            dstLuma4.write(half4(luma, 0.0h, 0.0h, 1.0h), qCoord);
            dstDepth4.write(float4(d, 0.0f, 0.0f, 1.0f), qCoord);
        }
    }
}

// 1b. Ultra-fast 1/4-resolution luma & depth builder (16x fewer threads than full-res -> ~0.04ms on A18 Pro!)
//     Paired with a 0.08ms hardware MTLBlitCommandEncoder copy of BGRA8Unorm sceneTex -> currUpscaled!
kernel void mfx_build_luma4(
    texture2d<half, access::sample>  srcScene  [[texture(0)]],
    texture2d<float, access::sample> srcDepth  [[texture(1)]],
    texture2d<half, access::write>   dstLuma4  [[texture(2)]],
    texture2d<float, access::write>  dstDepth4 [[texture(3)]],
    constant MfxLuma4Params& p [[buffer(0)]],
    uint2 gid [[thread_position_in_grid]])
{
    if (gid.x >= p.luma4Width || gid.y >= p.luma4Height) {
        return;
    }
    constexpr sampler linSamp(coord::normalized, address::clamp_to_edge, filter::linear);
    constexpr sampler ptSamp(coord::normalized, address::clamp_to_edge, filter::nearest);
    float2 uv = (float2(gid) + 0.5f) / float2(float(p.luma4Width), float(p.luma4Height));
    half3 rgb = srcScene.sample(linSamp, uv).rgb;
    half luma = dot(rgb, half3(0.2126h, 0.7152h, 0.0722h));
    dstLuma4.write(half4(luma, 0.0h, 0.0h, 1.0h), gid);
    float d = (p.hasDepth != 0u) ? clamp(srcDepth.sample(ptSamp, uv).r, 0.0f, 1.0f) : 1.0f;
    dstDepth4.write(float4(d, 0.0f, 0.0f, 1.0f), gid);
}

// 2. Fast 2x bilinear luma pyramid downsample (1/4 -> 1/8)
kernel void mfx_luma_down2x(
    texture2d<half, access::sample> srcLuma [[texture(0)]],
    texture2d<half, access::write>  dstLuma [[texture(1)]],
    constant MfxDownParams& p [[buffer(0)]],
    uint2 gid [[thread_position_in_grid]])
{
    if (gid.x >= p.dstWidth || gid.y >= p.dstHeight) {
        return;
    }
    constexpr sampler linSamp(coord::normalized, address::clamp_to_edge, filter::linear);
    float2 uv = (float2(gid) + 0.5f) / float2(float(p.dstWidth), float(p.dstHeight));
    half l = srcLuma.sample(linSamp, uv).r;
    dstLuma.write(half4(l, 0.0h, 0.0h, 1.0h), gid);
}

// Pre-loaded 3-tap L-patch SAD: current-frame taps are sampled ONCE into registers (5x fewer texture reads!)
inline float evalPatchSAD3(
    half3 currPatch,
    texture2d<half, access::sample> prevTex,
    sampler samp,
    float2 prevUv,
    float2 texel)
{
    float s = fabs(float(currPatch.x) - float(prevTex.sample(samp, prevUv).r));
    s += fabs(float(currPatch.y) - float(prevTex.sample(samp, prevUv + float2(texel.x, 0.0f)).r));
    s += fabs(float(currPatch.z) - float(prevTex.sample(samp, prevUv + float2(0.0f, texel.y)).r));
    return s * (1.0f / 3.0f);
}

constant float2 kMfxStep4[8] = {
    float2( 4.0f,  0.0f), float2(-4.0f,  0.0f),
    float2( 0.0f,  4.0f), float2( 0.0f, -4.0f),
    float2( 3.0f,  3.0f), float2(-3.0f,  3.0f),
    float2( 3.0f, -3.0f), float2(-3.0f, -3.0f)
};

constant float2 kMfxCardinal[4] = {
    float2( 1.0f,  0.0f), float2(-1.0f,  0.0f),
    float2( 0.0f,  1.0f), float2( 0.0f, -1.0f)
};

// 3a. Ultra-fast 3-step hierarchical diamond flow at 1/8 resolution (~246x114 -> 54 taps vs 330 taps -> ~0.06ms!)
kernel void mfx_flow_coarse(
    texture2d<half, access::sample> currLuma8 [[texture(0)]],
    texture2d<half, access::sample> prevLuma8 [[texture(1)]],
    texture2d<half, access::write>  dstFlow8  [[texture(2)]],
    constant MfxMotionParams& p [[buffer(0)]],
    uint2 gid [[thread_position_in_grid]])
{
    if (gid.x >= p.currW || gid.y >= p.currH) {
        return;
    }
    if (p.hasPrev == 0u) {
        dstFlow8.write(half4(0.0h, 0.0h, 0.0h, 1.0h), gid);
        return;
    }
    constexpr sampler linSamp(coord::normalized, address::clamp_to_edge, filter::linear);
    float2 inv = float2(1.0f / float(p.currW), 1.0f / float(p.currH));
    float2 uv = (float2(gid) + 0.5f) * inv;

    half3 currPatch = half3(
        currLuma8.sample(linSamp, uv).r,
        currLuma8.sample(linSamp, uv + float2(inv.x, 0.0f)).r,
        currLuma8.sample(linSamp, uv + float2(0.0f, inv.y)).r);

    float zeroErr = evalPatchSAD3(currPatch, prevLuma8, linSamp, uv, inv);
    float bestErr = zeroErr;
    float2 bestOff = float2(0.0f);

    if (zeroErr > 0.012f) {
        for (int i = 0; i < 8; ++i) {
            float2 off = kMfxStep4[i];
            float err = evalPatchSAD3(currPatch, prevLuma8, linSamp, uv + off * inv, inv);
            float reg = (fabs(off.x) + fabs(off.y)) * 0.0014f;
            if (err + reg < bestErr) {
                bestErr = err + reg;
                bestOff = off;
            }
        }
        float2 c2 = bestOff;
        for (int i = 0; i < 4; ++i) {
            float2 off = c2 + kMfxCardinal[i] * 2.0f;
            float err = evalPatchSAD3(currPatch, prevLuma8, linSamp, uv + off * inv, inv);
            float reg = (fabs(off.x) + fabs(off.y)) * 0.0013f;
            if (err + reg < bestErr) {
                bestErr = err + reg;
                bestOff = off;
            }
        }
        float2 c1 = bestOff;
        for (int i = 0; i < 4; ++i) {
            float2 off = c1 + kMfxCardinal[i];
            float err = evalPatchSAD3(currPatch, prevLuma8, linSamp, uv + off * inv, inv);
            float reg = (fabs(off.x) + fabs(off.y)) * 0.0012f;
            if (err + reg < bestErr) {
                bestErr = err + reg;
                bestOff = off;
            }
        }
    }

    if (zeroErr <= bestErr * 1.15f + 0.014f || bestErr > 0.35f) {
        bestOff = float2(0.0f);
    }
    dstFlow8.write(half4(half(bestOff.x), half(bestOff.y), 0.0h, 1.0h), gid);
}

// 3b. Depth-guarded 1/4-res 4-neighbor cross flow refine (21 taps vs 100 taps -> ~0.12ms on A18 Pro!)
//     Locks static 2D HUD regions & depth-disoccluded edges to clean zero motion.
kernel void mfx_flow_refine(
    texture2d<half, access::sample>  currLuma4  [[texture(0)]],
    texture2d<half, access::sample>  prevLuma4  [[texture(1)]],
    texture2d<half, access::sample>  prevFlow8  [[texture(2)]],
    texture2d<float, access::sample> currDepth4 [[texture(3)]],
    texture2d<float, access::sample> prevDepth4 [[texture(4)]],
    texture2d<half, access::write>   dstFlow4   [[texture(5)]],
    constant MfxMotionParams& p [[buffer(0)]],
    uint2 gid [[thread_position_in_grid]])
{
    if (gid.x >= p.currW || gid.y >= p.currH) {
        return;
    }
    if (p.hasPrev == 0u) {
        dstFlow4.write(half4(0.0h, 0.0h, 0.0h, 1.0h), gid);
        return;
    }
    constexpr sampler linSamp(coord::normalized, address::clamp_to_edge, filter::linear);
    constexpr sampler ptSamp(coord::normalized, address::clamp_to_edge, filter::nearest);
    float2 inv = float2(1.0f / float(p.currW), 1.0f / float(p.currH));
    float2 uv = (float2(gid) + 0.5f) * inv;

    half3 currPatch = half3(
        currLuma4.sample(linSamp, uv).r,
        currLuma4.sample(linSamp, uv + float2(inv.x, 0.0f)).r,
        currLuma4.sample(linSamp, uv + float2(0.0f, inv.y)).r);

    float zeroErr = evalPatchSAD3(currPatch, prevLuma4, linSamp, uv, inv);
    // Static pixel / HUD lock: prevents Sonic's rings, timer & speedometer from EVER warping!
    if (zeroErr < 0.012f) {
        dstFlow4.write(half4(0.0h, 0.0h, 0.0h, 1.0h), gid);
        return;
    }

    float2 pred = float2(prevFlow8.sample(linSamp, uv).rg) * 2.0f;
    float bestErr = evalPatchSAD3(currPatch, prevLuma4, linSamp, uv + pred * inv, inv);
    float2 bestOff = pred;

    for (int i = 0; i < 4; ++i) {
        float2 cand = pred + kMfxCardinal[i];
        float err = evalPatchSAD3(currPatch, prevLuma4, linSamp, uv + cand * inv, inv);
        if (err + 0.002f < bestErr) {
            bestErr = err;
            bestOff = cand;
        }
    }

    // Depth-discontinuity guard
    float dCurr = currDepth4.sample(ptSamp, uv).r;
    float dPrev = prevDepth4.sample(ptSamp, clamp(uv + bestOff * inv, float2(0.0f), float2(1.0f))).r;
    if ((dCurr < 0.9999f && dPrev < 0.9999f && fabs(dCurr - dPrev) > 0.08f) ||
        zeroErr <= bestErr * 1.12f + 0.012f || bestErr > 0.32f) {
        bestOff = float2(0.0f);
    }

    dstFlow4.write(half4(half(bestOff.x), half(bestOff.y), 0.0h, 1.0h), gid);
}

// 3c. Full-res MetalFX RG16Float Motion Vector expansion (ONLY executed when Apple MTLFXTemporalScaler
//     or Apple MTLFXFrameInterpolator needs full-res RG16Float motion vectors!)
kernel void mfx_motion_vectors(
    texture2d<half, access::sample>  flow4     [[texture(0)]],
    texture2d<float, access::sample> currDepth [[texture(1)]],
    texture2d<half, access::write>   dstMotion [[texture(2)]],
    constant MfxMotionParams& p [[buffer(0)]],
    uint2 gid [[thread_position_in_grid]])
{
    if (gid.x >= p.currW || gid.y >= p.currH) {
        return;
    }
    if (p.hasPrev == 0u) {
        dstMotion.write(half4(0.0h, 0.0h, 0.0h, 1.0h), gid);
        return;
    }
    constexpr sampler linSamp(coord::normalized, address::clamp_to_edge, filter::linear);
    constexpr sampler ptSamp(coord::normalized, address::clamp_to_edge, filter::nearest);
    float2 sizeF = float2(float(p.currW), float(p.currH));
    float2 uv = (float2(gid) + 0.5f) / sizeF;

    float2 mvPx = float2(0.0f);
    if (p.hasCameraMatrices != 0u) {
        float d = currDepth.sample(ptSamp, uv).r;
        float2 ndc = float2(uv.x * 2.0f - 1.0f, 1.0f - uv.y * 2.0f);
        float4 prevClip = p.currToPrevClip * float4(ndc, d, 1.0f);
        if (fabs(prevClip.w) > 1e-5f) {
            float2 prevNdc = prevClip.xy / prevClip.w;
            float2 prevUv = float2(prevNdc.x * 0.5f + 0.5f, 0.5f - prevNdc.y * 0.5f);
            mvPx = (prevUv - uv) * sizeF;
        }
    } else {
        float2 f4 = float2(flow4.sample(linSamp, uv).rg);
        float2 scale = sizeF / float2(float(p.flowW), float(p.flowH));
        mvPx = f4 * scale;
    }
    mvPx = clamp(mvPx, float2(-128.0f), float2(128.0f));
    dstMotion.write(half4(half(mvPx.x), half(mvPx.y), 0.0h, 1.0h), gid);
}

// 4. Fullscreen triangle vertex shader
vertex MfxVSOut mfx_composite_vs(uint vid [[vertex_id]]) {
    MfxVSOut out;
    float2 pos = float2((vid == 1) ? 3.0f : -1.0f, (vid == 2) ? 3.0f : -1.0f);
    out.position = float4(pos, 0.0f, 1.0f);
    out.uv = float2(pos.x * 0.5f + 0.5f, 0.5f - pos.y * 0.5f);
    return out;
}

// 5. ZERO-WRITE FUSED Depth-Guided Bidirectional 2x Frame Interpolation + Gamma + Post-Interp UI Composite!
//    Runs directly inside the Pacer's TBDR tile pass into CAMetalDrawable (framebufferOnly = YES AFBC),
//    completely eliminating the full-res interpTex compute pass & DRAM write from Plume's command buffer!
fragment half4 mfx_interp_composite_fs(
    MfxVSOut in [[stage_in]],
    texture2d<half, access::sample>  currScene  [[texture(0)]],
    texture2d<half, access::sample>  prevScene  [[texture(1)]],
    texture2d<half, access::sample>  flow4      [[texture(2)]],
    texture2d<float, access::sample> currDepth4 [[texture(3)]],
    texture2d<float, access::sample> prevDepth4 [[texture(4)]],
    texture2d<half, access::sample>  uiTex      [[texture(5)]],
    constant MfxCompositeParams& p [[buffer(0)]])
{
    constexpr sampler linSamp(coord::normalized, address::clamp_to_edge, filter::linear);
    constexpr sampler ptSamp(coord::normalized, address::clamp_to_edge, filter::nearest);

    float2 vpUv = (in.uv - float2(p.vpOffsetX, p.vpOffsetY)) * float2(p.vpScaleX, p.vpScaleY);
    if (vpUv.x < 0.0f || vpUv.x > 1.0f || vpUv.y < 0.0f || vpUv.y > 1.0f) {
        return half4(0.0h, 0.0h, 0.0h, 1.0h);
    }

    float2 cropMin = float2(p.sceneCropX, p.sceneCropY);
    float2 cropSize = float2((p.sceneCropW > 0.01f) ? p.sceneCropW : 1.0f,
                             (p.sceneCropH > 0.01f) ? p.sceneCropH : 1.0f);
    float2 texelSz = float2(1.0f / float(currScene.get_width()), 1.0f / float(currScene.get_height()));
    float2 safeMin = cropMin + texelSz * 0.5f;
    float2 safeMax = cropMin + cropSize - texelSz * 0.5f;
    float2 sceneUv = clamp(cropMin + vpUv * cropSize, safeMin, safeMax);

    half3 cCurrRaw = currScene.sample(linSamp, sceneUv).rgb;
    half3 col = cCurrRaw;

    if (p.hasPrev != 0u) {
        half3 cPrevRaw = prevScene.sample(linSamp, sceneUv).rgb;
        half staticDiff = dot(abs(cCurrRaw - cPrevRaw), half3(0.299h, 0.587h, 0.114h));
        if (staticDiff >= 0.014h) {
            float2 mv4 = float2(flow4.sample(linSamp, sceneUv).rg);
            if (fabs(mv4.x) < 0.04f && fabs(mv4.y) < 0.04f) {
                col = mix(cPrevRaw, cCurrRaw, half(p.interpT));
            } else if (dot(mv4, mv4) <= 324.0f) {
                float2 mvUV = mv4 / float2(float(p.flowW), float(p.flowH));
                float2 uvPrev = clamp(sceneUv + mvUV * (1.0f - p.interpT), safeMin, safeMax);
                float2 uvCurr = clamp(sceneUv - mvUV * p.interpT,          safeMin, safeMax);

                half3 wPrev = prevScene.sample(linSamp, uvPrev).rgb;
                half3 wCurr = currScene.sample(linSamp, uvCurr).rgb;
                half warpDiff = dot(abs(wCurr - wPrev), half3(0.299h, 0.587h, 0.114h));

                float dCurr = currDepth4.sample(ptSamp, uvCurr).r;
                float dPrev = prevDepth4.sample(ptSamp, uvPrev).r;
                half depthDiff = (dCurr < 0.9999f && dPrev < 0.9999f) ? half(fabs(dCurr - dPrev)) : 0.0h;

                half colorConf = 1.0h - smoothstep(0.08h, 0.24h, warpDiff);
                half depthConf = 1.0h - smoothstep(0.04h, 0.12h, depthDiff);
                half conf = colorConf * depthConf;

                half3 midWarp = mix(wPrev, wCurr, half(p.interpT));
                col = mix(cCurrRaw, midWarp, conf);
            }
        }
    }

    if (p.applyGamma != 0u) {
        col = half3(pow(max(float3(col), float3(0.0f)), float3(p.gamma)));
    }
    if (p.hasUi != 0u) {
        half4 ui = uiTex.sample(linSamp, vpUv);
        col = ui.rgb + col * (1.0h - ui.a);
    }
    return half4(saturate(col), 1.0h);
}

// 6. Final Output + Optional Contrast-Adaptive Sharpening (CAS) + Razor-Sharp Post-Interpolation UI Composite
//    Writes directly into CAMetalLayer drawable (framebufferOnly = YES -> full A18 Pro AFBC!).
fragment half4 mfx_composite_fs(
    MfxVSOut in [[stage_in]],
    texture2d<half, access::sample> sceneTex [[texture(0)]],
    texture2d<half, access::sample> uiTex    [[texture(1)]],
    constant MfxCompositeParams& p [[buffer(0)]])
{
    constexpr sampler linSamp(coord::normalized, address::clamp_to_edge, filter::linear);
    float2 vpUv = (in.uv - float2(p.vpOffsetX, p.vpOffsetY)) * float2(p.vpScaleX, p.vpScaleY);
    if (vpUv.x < 0.0f || vpUv.x > 1.0f || vpUv.y < 0.0f || vpUv.y > 1.0f) {
        return half4(0.0h, 0.0h, 0.0h, 1.0h);
    }

    float2 cropMin = float2(p.sceneCropX, p.sceneCropY);
    float2 cropSize = float2((p.sceneCropW > 0.01f) ? p.sceneCropW : 1.0f,
                             (p.sceneCropH > 0.01f) ? p.sceneCropH : 1.0f);
    float2 texel = float2(1.0f / float(sceneTex.get_width()), 1.0f / float(sceneTex.get_height()));
    float2 safeMin = cropMin + texel * 0.5f;
    float2 safeMax = cropMin + cropSize - texel * 0.5f;
    float2 sceneUv = clamp(cropMin + vpUv * cropSize, safeMin, safeMax);

    half3 col = sceneTex.sample(linSamp, sceneUv).rgb;

    // Optional lightweight 5-tap Contrast-Adaptive Sharpening (zero ringing, zero downscale blur, seam-clamped!)
    if (p.sharpenStrength > 0.01f) {
        half3 n = sceneTex.sample(linSamp, clamp(sceneUv + float2(0.0f, -texel.y), safeMin, safeMax)).rgb;
        half3 s = sceneTex.sample(linSamp, clamp(sceneUv + float2(0.0f,  texel.y), safeMin, safeMax)).rgb;
        half3 w = sceneTex.sample(linSamp, clamp(sceneUv + float2(-texel.x, 0.0f), safeMin, safeMax)).rgb;
        half3 e = sceneTex.sample(linSamp, clamp(sceneUv + float2( texel.x, 0.0f), safeMin, safeMax)).rgb;
        half3 mn = min(col, min(min(n, s), min(w, e)));
        half3 mx = max(col, max(max(n, s), max(w, e)));
        half3 avg = (n + s + w + e) * 0.25h;
        // Adaptive weight suppresses sharpening on already high-contrast text/edges (prevents halos!)
        half contrast = max(mx.g - mn.g, 0.001h);
        half amp = clamp((1.0h - contrast) * half(p.sharpenStrength), 0.0h, 0.45h);
        col = clamp(col + (col - avg) * amp, mn, mx);
    }

    if (p.applyGamma != 0u) {
        col = half3(pow(max(float3(col), float3(0.0f)), float3(p.gamma)));
    }
    if (p.hasUi != 0u) {
        half4 ui = uiTex.sample(linSamp, vpUv);
        col = ui.rgb + col * (1.0h - ui.a);
    }
    return half4(saturate(col), 1.0h);
}
)MSL";

// Halton (2, 3) 16-sample sequence centered in [-0.5, +0.5] pixels
static constexpr float kHalton2[16] = {
    0.000000f, -0.250000f,  0.250000f, -0.375000f,
    0.125000f, -0.125000f,  0.375000f, -0.437500f,
    0.062500f, -0.187500f,  0.312500f, -0.312500f,
    0.187500f, -0.062500f,  0.437500f, -0.468750f
};
static constexpr float kHalton3[16] = {
    -0.166667f,  0.166667f, -0.388889f, -0.055556f,
     0.277778f, -0.277778f,  0.055556f,  0.388889f,
    -0.462963f, -0.129630f,  0.203704f, -0.351852f,
    -0.018519f,  0.314815f, -0.240741f,  0.092593f
};

// Runtime config atomics
static std::atomic<int> g_upscaleMode{MARATHON_IOS_MFX_SPATIAL};
static std::atomic<float> g_renderScale{0.65f};
static std::atomic<int> g_frameGenMode{MARATHON_IOS_FG_OFF};
static std::atomic<int> g_baseFpsLimit{60};
static std::atomic<int> g_perfMode{MARATHON_IOS_PERF_NORMAL};
static std::atomic<bool> g_thermalScalingEnabled{true};
static std::atomic<bool> g_unrestrictedThermal{false};
static std::atomic<float> g_outputResScale{0.75f};
static std::atomic<float> g_thermalScaleCap{1.00f};
static std::atomic<double> g_thermalCoolSinceSec{0.0};
static std::atomic<int> g_thermalHighLoadSec{0};
static std::atomic<bool> g_fgAutoPaused{false};
static std::atomic<int> g_fgOverloadSec{0};
static std::atomic<int> g_fgHeadroomSec{0};
static std::atomic<bool> g_mfxSuspended{false};

// Unified reactive <60 baseFPS Backend=NATIVE fallback (strictly inactive while holding 60 FPS!)
static std::atomic<bool> g_reactiveNativeActive{false};
static std::atomic<int> g_reactiveNativeOverloadSec{0};
static std::atomic<int> g_reactiveNativeHeadroomSec{0};
static std::atomic<bool> g_reactiveDirectProMotionSynced{false};

// Isolated Mod Runtime Perf Controller state (strictly untouched when !MarathonIOS_IsModRuntimeActive())
static std::atomic<bool> g_lastFrameWasLoading{false};
static std::atomic<int> g_modPerfTier{0};
static std::atomic<float> g_modOutScaleCap{1.00f};
static std::atomic<float> g_modRenderScaleCap{1.00f};
static std::atomic<float> g_modRenderScaleFloor{0.50f};
static std::atomic<int> g_modOverloadSec{0};
static std::atomic<int> g_modAntiCookSec{0};
static std::atomic<int> g_modHeadroomSec{0};

// Step E2 + F3 + I3: Universal Dynamic Mod Draw-Distance Controller state (strictly Mod-only; 0.0f = unlimited)
static constexpr float kModDynamicFarLadder[9] = {
    0.0f, 45000.0f, 30000.0f, 22000.0f, 16000.0f, 12000.0f, 9000.0f, 7000.0f, 5000.0f
};
static std::atomic<int> g_modFarLadderIdx{0};
static std::atomic<float> g_modDynamicFarCap{0.0f};
static std::atomic<int> g_modFarHeadroomSec{0};
static std::atomic<int> g_modFarEmergency5kSec{0};
static std::atomic<float> g_modCamAppliedFar{0.0f};
static std::atomic<float> g_modCamOrigFar{0.0f};
static std::atomic<uint32_t> g_modCamOverwriteCount{0u};
static std::atomic<uint32_t> g_modCamShadowClampedCount{0u};
static std::atomic<uint32_t> g_modShadowLoadSkip{0u};
static std::atomic<uint32_t> g_modShadowHookCalls{0u};
static std::atomic<uint32_t> g_modShadowOrigScope{0u};
static std::atomic<uint32_t> g_modFboLoadCount{0u};
static std::atomic<void*> g_modActiveGamePtr{nullptr};
static os_unfair_lock g_modCamSummaryLock = OS_UNFAIR_LOCK_INIT;
static char g_modCamDiscoverySummary[384] = {};
static os_unfair_lock g_modFboSummaryLock = OS_UNFAIR_LOCK_INIT;
static char g_modFboUniqueNames[12][32] = {};
static uint32_t g_modFboUniqueCount = 0u;
static std::atomic<int> g_modFgOverloadSec{0};
static std::atomic<int> g_modFgHeadroomSec{0};
static std::atomic<double> g_modLastTierChangeSec{0.0};
static std::atomic<bool> g_modGpuFreeMode{false};
static std::atomic<int> g_modGpuFreeSec{0};
static std::atomic<int> g_modGpuBusySec{0};
static std::atomic<float> g_modLoadingOutScaleCap{1.00f};

// Build 2: Advanced "Ottimizzazione Mod" overrides (100% ignored when !MarathonIOS_IsModRuntimeActive())
static std::atomic<int> g_modPerfControlMode{0};         // 0=Dinamica (Auto), 1=Personalizzata (Custom)
static std::atomic<int> g_modDrawDistanceOverride{0};    // 0=Auto, 1=Orig(100%), 2..9=45000..5000
static std::atomic<int> g_modFrustumCullOverride{0};     // 0=Attivo, 1=Disattivato
static std::atomic<int> g_modShadowOverride{0};          // 0=Auto, 1=Tutte(4), 2=Solo vicina(1), 3=Spente(0)
static std::atomic<int> g_modResolutionOverride{0};      // 0=Auto, 1=Usa preset utente (Nessun taglio)
static std::atomic<int> g_modFgOverride{0};              // 0=Auto, 1=Forza Attivo, 2=Disattivato
static std::atomic<int> g_modThermalTierOverride{0};     // 0=Auto, 1=Disattivata

static inline bool IsModCustomModeActive(void) {
    return MarathonIOS_IsModRuntimeActive() &&
           (g_perfMode.load(std::memory_order_acquire) == MARATHON_IOS_PERF_ADVANCED) &&
           (g_modPerfControlMode.load(std::memory_order_acquire) == 1);
}
static inline int GetEffectiveModDrawDistanceMode(void) {
    return IsModCustomModeActive() ? std::clamp(g_modDrawDistanceOverride.load(std::memory_order_acquire), 0, 9) : 0;
}
static inline int GetEffectiveModShadowMode(void) {
    return IsModCustomModeActive() ? std::clamp(g_modShadowOverride.load(std::memory_order_acquire), 0, 3) : 0;
}
static inline int GetEffectiveModResolutionMode(void) {
    return IsModCustomModeActive() ? std::clamp(g_modResolutionOverride.load(std::memory_order_acquire), 0, 1) : 0;
}
static inline int GetEffectiveModFgMode(void) {
    return IsModCustomModeActive() ? std::clamp(g_modFgOverride.load(std::memory_order_acquire), 0, 2) : 0;
}
static inline int GetEffectiveModThermalTierMode(void) {
    return IsModCustomModeActive() ? std::clamp(g_modThermalTierOverride.load(std::memory_order_acquire), 0, 1) : 0;
}

// Capabilities & active status
// Tier 2 native Metal 3 bidirectional interpolator is always supported on every Metal iPhone,
// while Tier 1 Apple MTLFXFrameInterpolator is preferred automatically when exposed by iOS!
static std::atomic<bool> g_appleFiSupported{false};
static std::atomic<bool> g_fgSupported{true};
static std::atomic<bool> g_fgRuntimeActive{false};
// 0=NATIVE, 1=MFX-S, 2=MFX-T, 3=MFX-T+FG (Apple), 4=MFX-S+FG (Apple), 5=MFX-T+FG2x, 6=MFX-S+FG2x, 7=FG2x
static std::atomic<int> g_activeBackendCode{0};

static std::atomic<double> g_lastVsyncPeriodSec{0.0};
static std::atomic<uint32_t> g_consecutive60HzTicks{0};
static std::atomic<bool> g_displaySustained60Hz{false};

static os_unfair_lock g_fpsLock = OS_UNFAIR_LOCK_INIT;
static double g_presentStamps[256] = {};
static uint32_t g_presentStampHead = 0;
static uint32_t g_presentStampCount = 0;
static std::atomic<double> g_measuredOutFps{0.0};

// Zero-overhead relaxed atomic telemetry counters flushed every 1Hz on E-core to ios_perf.log
struct PerfTelemetryCounters {
    std::atomic<uint32_t> baseFrames{0};
    std::atomic<uint32_t> plumePresents{0};
    std::atomic<uint32_t> pacerPresents{0};
    std::atomic<uint32_t> pacerSubmitted{0};
    std::atomic<uint32_t> pacerOverwritten{0};
    std::atomic<uint32_t> pacerWokeEarly{0};
    std::atomic<uint32_t> pacerNoLayer{0};
    std::atomic<uint32_t> pacerNoDrawable{0};
    std::atomic<uint32_t> pacerSizeMismatch{0};
    std::atomic<uint32_t> pacerNoCb{0};
    std::atomic<uint32_t> pacerCbErr{0};
    std::atomic<uint64_t> pacerNextDrwSumUs{0};
    std::atomic<uint64_t> pacerNextDrwMaxUs{0};
    std::atomic<uint32_t> pacerNextDrwCount{0};
    std::atomic<uint64_t> pacerGpuSumUs{0};
    std::atomic<uint32_t> pacerGpuCount{0};
    std::atomic<uint64_t> plumeGpuSumUs{0};
    std::atomic<uint32_t> plumeGpuCount{0};
    std::atomic<uint64_t> waitFenceSumUs{0};
    std::atomic<uint32_t> waitFenceCount{0};
    std::atomic<uint64_t> frameSumUs{0};
    std::atomic<uint64_t> paceSleepSumUs{0};
    std::atomic<uint64_t> acquireSumUs{0};
    std::atomic<uint64_t> encodeSumUs{0};
    std::atomic<uint64_t> metalDrawsSum{0};
    std::atomic<uint64_t> metalPassesSum{0};
    std::atomic<uint64_t> metalKeptBarriersSum{0};
    std::atomic<uint64_t> metalSplitBarriersSum{0};
    std::atomic<uint32_t> metalStatsCount{0};
    std::atomic<uint64_t> modDrwMainSum{0};
    std::atomic<uint64_t> modDrwZPreSum{0};
    std::atomic<uint64_t> modDrwShdwSum{0};
    std::atomic<uint64_t> modDrwReflSum{0};
    std::atomic<uint64_t> modDrwPostSum{0};
    std::atomic<uint64_t> modPassMainSum{0};
    std::atomic<uint64_t> modPassZPreSum{0};
    std::atomic<uint64_t> modPassShdwSum{0};
    std::atomic<uint64_t> modPassReflSum{0};
    std::atomic<uint64_t> modPassPostSum{0};
    std::atomic<uint32_t> modPassStatsCount{0};
    std::atomic<uint64_t> modShdwSkipSum{0};
    std::atomic<uint32_t> modShdwSkipCount{0};
    std::atomic<uint64_t> modShdwCullSum{0};
    std::atomic<uint32_t> modShdwCullCount{0};
    std::atomic<uint64_t> constCacheHitsSum{0};
    std::atomic<uint64_t> constCacheMissesSum{0};
    std::atomic<uint64_t> constUploadKBSum{0};
    std::atomic<uint32_t> constStatsCount{0};
    std::atomic<uint32_t> swapW{0};
    std::atomic<uint32_t> swapH{0};
    std::atomic<uint32_t> vpW{0};
    std::atomic<uint32_t> vpH{0};
    std::atomic<uint32_t> intW{0};
    std::atomic<uint32_t> intH{0};
    std::atomic<uint32_t> sceneW{0};
    std::atomic<uint32_t> sceneH{0};
    std::atomic<uint32_t> drwW{0};
    std::atomic<uint32_t> drwH{0};
    std::atomic<float> layerScale{0.0f};
    std::atomic<float> resScale{0.85f};
    std::atomic<int> cfgFps{60};
    std::atomic<int> targetBaseFps{60};
    std::atomic<int> vsync{1};
    std::atomic<uint32_t> diagEventBudget{0};
    std::atomic<double> lastTickSec{0.0};
    // Step J: Mod-only pre-Metal Main frustum+distance culling counters (never written in Vanilla)
    std::atomic<uint64_t> modCullMainDrawsSum{0};
    std::atomic<uint64_t> modCullMainTrisSum{0};
    std::atomic<uint64_t> modKeptMainTrisSum{0};
    std::atomic<uint32_t> modCullMainCount{0};
};
static PerfTelemetryCounters g_perf;

// Step J1: Lock-free seq-lock Main camera snapshot for Mod-only pre-Metal frustum culling (zero heap allocs)
static std::atomic<uint32_t> g_modMainCamSeq{0u};
static MarathonIOSModMainCameraSnapshot g_modMainCamBuf{};

// Step J3: Lock-free 4-way set-associative static/dynamic VB/IB generation table (4096 sets x 4 ways = 16384 slots, zero heap allocs)
static constexpr uint32_t kModCullBufSetMask = 4095u;
static constexpr uint32_t kModCullBufWays = 4u;
struct ModCullBufTrackWay {
    std::atomic<uintptr_t> ptr{0};
    std::atomic<uint32_t> epoch{0};
    std::atomic<uint32_t> gen{0};
    std::atomic<uint32_t> unlocks{0};
};
static ModCullBufTrackWay g_modCullBufTable[4096u * kModCullBufWays];
static std::atomic<uint32_t> g_modCullStageEpoch{1u};

static os_unfair_lock g_modCullSummaryLock = OS_UNFAIR_LOCK_INIT;
static char g_modCullStatusSummary[384] = {};

static inline uint32_t ModCullHashBufferSet(uintptr_t key) {
    return static_cast<uint32_t>(((key >> 4) * 2654435761ULL) & kModCullBufSetMask);
}

static double MonotonicNowSec() {
    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<double>(ts.tv_sec) + static_cast<double>(ts.tv_nsec) * 1e-9;
}

static bool Invert4x4(const float m[16], float out[16]) {
    float inv[16];
    inv[0] = m[5]*m[10]*m[15] - m[5]*m[11]*m[14] - m[9]*m[6]*m[15] + m[9]*m[7]*m[14] + m[13]*m[6]*m[11] - m[13]*m[7]*m[10];
    inv[4] = -m[4]*m[10]*m[15] + m[4]*m[11]*m[14] + m[8]*m[6]*m[15] - m[8]*m[7]*m[14] - m[12]*m[6]*m[11] + m[12]*m[7]*m[10];
    inv[8] = m[4]*m[9]*m[15] - m[4]*m[11]*m[13] - m[8]*m[5]*m[15] + m[8]*m[7]*m[13] + m[12]*m[5]*m[11] - m[12]*m[7]*m[9];
    inv[12] = -m[4]*m[9]*m[14] + m[4]*m[10]*m[13] + m[8]*m[5]*m[14] - m[8]*m[6]*m[13] - m[12]*m[5]*m[10] + m[12]*m[6]*m[9];
    inv[1] = -m[1]*m[10]*m[15] + m[1]*m[11]*m[14] + m[9]*m[2]*m[15] - m[9]*m[3]*m[14] - m[13]*m[2]*m[11] + m[13]*m[3]*m[10];
    inv[5] = m[0]*m[10]*m[15] - m[0]*m[11]*m[14] - m[8]*m[2]*m[15] + m[8]*m[3]*m[14] + m[12]*m[2]*m[11] - m[12]*m[3]*m[10];
    inv[9] = -m[0]*m[9]*m[15] + m[0]*m[11]*m[13] + m[8]*m[1]*m[15] - m[8]*m[3]*m[13] - m[12]*m[1]*m[11] + m[12]*m[3]*m[9];
    inv[13] = m[0]*m[9]*m[14] - m[0]*m[10]*m[13] - m[8]*m[1]*m[14] + m[8]*m[2]*m[13] + m[12]*m[1]*m[10] - m[12]*m[2]*m[9];
    inv[2] = m[1]*m[6]*m[15] - m[1]*m[7]*m[14] - m[5]*m[2]*m[15] + m[5]*m[3]*m[14] + m[13]*m[2]*m[7] - m[13]*m[3]*m[6];
    inv[6] = -m[0]*m[6]*m[15] + m[0]*m[7]*m[14] + m[4]*m[2]*m[15] - m[4]*m[3]*m[14] - m[12]*m[2]*m[7] + m[12]*m[3]*m[6];
    inv[10] = m[0]*m[5]*m[15] - m[0]*m[7]*m[13] - m[4]*m[1]*m[15] + m[4]*m[3]*m[13] + m[12]*m[1]*m[7] - m[12]*m[3]*m[5];
    inv[14] = -m[0]*m[5]*m[14] + m[0]*m[6]*m[13] + m[4]*m[1]*m[14] - m[4]*m[2]*m[13] - m[12]*m[1]*m[6] + m[12]*m[2]*m[5];
    inv[3] = -m[1]*m[6]*m[11] + m[1]*m[7]*m[10] + m[5]*m[2]*m[11] - m[5]*m[3]*m[10] - m[9]*m[2]*m[7] + m[9]*m[3]*m[6];
    inv[7] = m[0]*m[6]*m[11] - m[0]*m[7]*m[10] - m[4]*m[2]*m[11] + m[4]*m[3]*m[10] + m[8]*m[2]*m[7] - m[8]*m[3]*m[6];
    inv[11] = -m[0]*m[5]*m[11] + m[0]*m[7]*m[9] + m[4]*m[1]*m[11] - m[4]*m[3]*m[9] - m[8]*m[1]*m[7] + m[8]*m[3]*m[5];
    inv[15] = m[0]*m[5]*m[10] - m[0]*m[6]*m[9] - m[4]*m[1]*m[10] + m[4]*m[2]*m[9] + m[8]*m[1]*m[6] - m[8]*m[2]*m[5];
    float det = m[0]*inv[0] + m[1]*inv[4] + m[2]*inv[8] + m[3]*inv[12];
    if (std::fabs(det) < 1e-8f) return false;
    float invDet = 1.0f / det;
    for (int i = 0; i < 16; ++i) out[i] = inv[i] * invDet;
    return true;
}

static void Mul4x4(const float a[16], const float b[16], float out[16]) {
    for (int col = 0; col < 4; ++col) {
        for (int row = 0; row < 4; ++row) {
            out[col * 4 + row] =
                a[0 * 4 + row] * b[col * 4 + 0] +
                a[1 * 4 + row] * b[col * 4 + 1] +
                a[2 * 4 + row] * b[col * 4 + 2] +
                a[3 * 4 + row] * b[col * 4 + 3];
        }
    }
}

static void ComputeEffectiveFGSchedule(int fgMode, int baseLimit, int thermal, int& outBaseFps, int& outDisplayFps, int& outMult) {
    (void)baseLimit;
    if (fgMode == MARATHON_IOS_FG_OFF ||
        (MarathonIOS_IsModRuntimeActive() && GetEffectiveModFgMode() == 2) ||
        g_fgAutoPaused.load(std::memory_order_acquire) ||
        g_reactiveNativeActive.load(std::memory_order_acquire) ||
        MarathonIOS_IsLowPowerModeEnabled() ||
        !g_fgRuntimeActive.load(std::memory_order_acquire)) {
        outBaseFps = 0;
        outDisplayFps = 0;
        outMult = 1;
        return;
    }
    // NEVER drop below 60 base FPS (Sonic '06 enters slow-motion at 30/40 FPS!).
    // On Critical heat (thermal >= 3), cleanly pause FrameGen to native 60 FPS unless experimental UnrestrictedThermal is enabled.
    if (thermal >= 3 && !g_unrestrictedThermal.load(std::memory_order_acquire)) {
        outBaseFps = 0;
        outDisplayFps = 0;
        outMult = 1;
        return;
    }
    outBaseFps = 60;
    outDisplayFps = 120;
    outMult = 2;
}

// Single-Owner Deferred Frame Presentation Pair:
// Plume holds ZERO CAMetalDrawables during 3D rendering when FrameGen is active!
// RunMetalFXPacerThread exclusively owns [layer nextDrawable] and acquires each drawable
// ONLY for the ~0.4-0.7ms final fused-interp / composite pass AFTER Plume's GPU work signals MTLSharedEvent.
struct PacerFramePair {
    id<MTLCommandQueue> queue = nil;
    __weak CAMetalLayer *layer = nil;
    id<MTLSharedEvent> sharedEvent = nil;
    uint64_t waitEventValue = 0;
    id<MTLRenderPipelineState> compositePSO = nil;
    id<MTLRenderPipelineState> interpCompositePSO = nil;
    id<MTLTexture> frameATex = nil;      // Pre-computed Frame A (Apple FI or single-frame fallback)
    id<MTLTexture> frameBTex = nil;      // Real current frame t (also currScene for fused Frame A!)
    id<MTLTexture> prevSceneTex = nil;   // Real previous frame t-1 (for zero-write fused Frame A!)
    id<MTLTexture> flow4Tex = nil;       // 1/4-res optical flow for THIS frame (ring-buffered!)
    id<MTLTexture> currDepth4Tex = nil;  // 1/4-res current depth (ring-buffered!)
    id<MTLTexture> prevDepth4Tex = nil;  // 1/4-res previous depth (ring-buffered!)
    id<MTLTexture> uiTex = nil;          // Clean premultiplied ImGui snapshot (composited post-interp)
    MfxCompositeParams compParams{};
    uint32_t expectedW = 0;
    uint32_t expectedH = 0;
    uint64_t epoch = 0;
    int targetOutFps = 120;
    bool useFusedInterp = false;
    bool hasFrameB = false;
    bool valid = false;
};

struct MetalFXPipelineState {
    static constexpr uint32_t kRingSlots = 8;          // Zero hazard across active pair (curr+prev) + 4 queued + 2 Plume in-flight
    static constexpr uint32_t kPacerQueueCapacity = 4; // 4-slot FIFO absorbs iOS notification banner VBlank stalls with ovw=0!

    os_unfair_lock lock = OS_UNFAIR_LOCK_INIT;
    id<MTLDevice> device = nil;
    id<MTLCommandQueue> pacerQueue = nil; // Dedicated Pacer queue: NEVER waits behind Plume's next 18ms 3D frame in FIFO!
    id<MTLSharedEvent> sharedEvent = nil;
    MTLSharedEventListener *sharedEventListener = nil;
    std::atomic<uint64_t> nextEventValue{1};
    std::atomic<uint64_t> gpuCompletedEventValue{0};

    // Compiled lightweight MSL pipelines (compiled once per device)
    id<MTLLibrary> library = nil;
    id<MTLComputePipelineState> prepPSO = nil;
    id<MTLComputePipelineState> luma4PSO = nil;
    id<MTLComputePipelineState> down2xPSO = nil;
    id<MTLComputePipelineState> flowCoarsePSO = nil;
    id<MTLComputePipelineState> flowRefinePSO = nil;
    id<MTLComputePipelineState> motionPSO = nil;
    id<MTLRenderPipelineState> compositePSO = nil;
    id<MTLRenderPipelineState> interpCompositePSO = nil;
    MTLPixelFormat compositeFormat = MTLPixelFormatInvalid;
    bool compileFailed = false;

    // Native Apple MetalFX objects (recreated ONLY on resolution change!)
#if MARATHON_HAS_METALFX_SDK
    id<MTLFXTemporalScaler> temporalScaler = nil;
    id<MTLFXSpatialScaler> spatialScaler = nil;
#endif
    id frameInterpolator = nil;
    bool frameInterpolatorUsesScaler = false;
    bool temporalSupported = false;
    bool spatialSupported = false;
    bool appleFiChecked = false;
    bool appleFiSupported = false;

    // Pre-allocated zero-allocation MTLStorageModePrivate texture pool (BGRA8Unorm = 50% DRAM bandwidth!)
    uint32_t inW = 0;
    uint32_t inH = 0;
    uint32_t outW = 0;
    uint32_t outH = 0;
    uint32_t luma4W = 0;
    uint32_t luma4H = 0;
    uint32_t luma8W = 0;
    uint32_t luma8H = 0;

    id<MTLTexture> colorInputTex = nil;                      // BGRA8Unorm [inW x inH] (used for Temporal mode)
    id<MTLTexture> depthFullTex = nil;                       // R32Float [inW x inH] (used for Temporal/Apple FI)
    id<MTLTexture> motionTex = nil;                          // RG16Float [inW x inH] (used for Temporal/Apple FI)
    id<MTLTexture> luma4Ring[2] = { nil, nil };              // R8Unorm [outW/4 x outH/4]
    id<MTLTexture> luma8Ring[2] = { nil, nil };              // R8Unorm [outW/8 x outH/8]
    id<MTLTexture> flow8Tex = nil;                           // RG16Float [outW/8 x outH/8]
    id<MTLTexture> flow4Ring[kRingSlots] = {};               // RG16Float [outW/4 x outH/4] (8-slot ring: zero pacer hazard!)
    id<MTLTexture> depth4Ring[kRingSlots] = {};              // R32Float [outW/4 x outH/4] (8-slot ring: zero pacer hazard!)
    id<MTLTexture> upscaledRing[kRingSlots] = {};            // BGRA8Unorm [outW x outH] (8-slot ring: zero pacer/plume hazard!)
    id<MTLTexture> uiRing[kRingSlots] = {};                  // BGRA8Unorm [outW x outH] (clean UI snapshot)
    id<MTLTexture> appleFiInterpRing[kRingSlots] = {};       // Ring-buffered BGRA8Unorm [outW x outH] ONLY when Apple FI exists
    bool slotWritten[kRingSlots] = {};                       // Guards against sampling unwritten black history textures
    id<MTLTexture> dummyBlackTex = nil;                      // 1x1 transparent fallback
    id<MTLTexture> dummyDepthTex = nil;                      // 1x1 R32Float fallback when Temporal depth buffer not allocated
    id<MTLTexture> modSpatialOutputTex = nil;                // BGRA8Unorm [outW x outH] for Mod-only MTLFXSpatialScaler DRS
    uint32_t modSpatialOutW = 0;
    uint32_t modSpatialOutH = 0;
    bool spatialResourcesReady = false;
    bool temporalResourcesReady = false;                     // Lazy-allocated ONLY when Temporal mode is active (saves ~250MB + 1.7s boot stall!)
    bool ringResourcesReady = false;                         // Lazy-allocated ONLY when Temporal / FG2x / deferredPresent needs ring/flow pool (saves ~180-220MB on 60Hz devices!)

    uint32_t ringWrite = 0;
    uint32_t ringPrev = 0;
    uint32_t pyrWrite = 0;
    uint64_t frameCounter = 0;
    bool hasHistory = false;
    bool forceResetNext = true;
    bool loggedActiveMode = false;

    // Dedicated single-owner frame pacer thread FIFO queue (eliminates 1-slot overwrite half-rate drops!)
    std::mutex pacerMutex;
    std::condition_variable pacerCv;
    std::condition_variable pacerIdleCv;
    PacerFramePair pairQueue[kPacerQueueCapacity];
    uint32_t queueHead = 0;
    uint32_t queueCount = 0;
    bool pacerStarted = false;
    bool pacerPresenting = false;
    std::atomic<uint64_t> pacerEpoch{1};
    id<MTLCommandBuffer> lastPacerCb = nil;

    // Serializes [layer nextDrawable] & atomic CATransaction resize bridge (zero 1ms black flash on resolution step-down!)
    std::mutex layerPresentMutex;
    id<MTLTexture> bridgeSceneTex = nil;
    id<MTLTexture> bridgeUiTex = nil;
    id<MTLRenderPipelineState> bridgePSO = nil;
    id<MTLCommandQueue> bridgeQueue = nil;
    MfxCompositeParams bridgeCompParams{};
};

static MetalFXPipelineState g_mfx;

static void FlushPacerQueueLocked() {
    g_mfx.pacerEpoch.fetch_add(1, std::memory_order_acq_rel);
    for (uint32_t i = 0; i < MetalFXPipelineState::kPacerQueueCapacity; ++i) {
        g_mfx.pairQueue[i] = PacerFramePair{};
    }
    g_mfx.queueHead = 0;
    g_mfx.queueCount = 0;
}

// Fully drains queued AND currently-popped in-flight pacer frames and optionally waits for
// the last committed pacer command buffer before releasing/recreating MetalFX ring textures.
// MUST NOT be called while holding g_mfx.lock or g_mfx.layerPresentMutex!
static void DrainPacerInFlight(bool waitGpu) {
    id<MTLCommandBuffer> inflightCb = nil;
    {
        std::unique_lock<std::mutex> lk(g_mfx.pacerMutex);
        FlushPacerQueueLocked();
        g_mfx.pacerCv.notify_all();
        if (g_mfx.pacerPresenting) {
            g_mfx.pacerIdleCv.wait_for(lk, std::chrono::milliseconds(150), []() {
                return !g_mfx.pacerPresenting;
            });
        }
        inflightCb = g_mfx.lastPacerCb;
        g_mfx.lastPacerCb = nil;
    }
    if (waitGpu && inflightCb != nil) {
        [inflightCb waitUntilCompleted];
    }
}

static bool PresentSingleFrameToLayer(const PacerFramePair& pair, bool isFrameB) {
    if (g_mfxSuspended.load(std::memory_order_acquire)) {
        return false;
    }
    if (pair.epoch != 0 && pair.epoch != g_mfx.pacerEpoch.load(std::memory_order_acquire)) {
        return false;
    }
    // If user turned FG Off (or AutoFG paused it), immediately abort any pending 2x pair so
    // Pacer NEVER races Plume for [layer nextDrawable] (eliminates 1.5s nilD stall on toggle!).
    if (pair.hasFrameB && !g_fgRuntimeActive.load(std::memory_order_acquire)) {
        return false;
    }
    const bool fusedPass = (!isFrameB && pair.useFusedInterp && pair.interpCompositePSO != nil &&
                            pair.frameBTex != nil && pair.prevSceneTex != nil && pair.flow4Tex != nil);
    id<MTLTexture> sceneTex = isFrameB ? pair.frameBTex : pair.frameATex;
    if (!fusedPass && !sceneTex) {
        return false;
    }
    @autoreleasepool {
        CAMetalLayer *layer = pair.layer;
        if (!layer || !pair.queue || (!fusedPass && !pair.compositePSO)) {
            g_perf.pacerNoLayer.fetch_add(1, std::memory_order_relaxed);
            return false;
        }
        std::lock_guard<std::mutex> presentLk(g_mfx.layerPresentMutex);
        if (g_mfxSuspended.load(std::memory_order_acquire) ||
            (pair.epoch != 0 && pair.epoch != g_mfx.pacerEpoch.load(std::memory_order_acquire))) {
            return false;
        }
        const double tDrw0 = MonotonicNowSec();
        id<CAMetalDrawable> drawable = [layer nextDrawable];
        const uint64_t drwUs = static_cast<uint64_t>(std::max(0.0, (MonotonicNowSec() - tDrw0) * 1e6));
        g_perf.pacerNextDrwSumUs.fetch_add(drwUs, std::memory_order_relaxed);
        g_perf.pacerNextDrwCount.fetch_add(1, std::memory_order_relaxed);
        uint64_t curMax = g_perf.pacerNextDrwMaxUs.load(std::memory_order_relaxed);
        while (drwUs > curMax && !g_perf.pacerNextDrwMaxUs.compare_exchange_weak(curMax, drwUs, std::memory_order_relaxed)) {}

        if (!drawable || !drawable.texture) {
            g_perf.pacerNoDrawable.fetch_add(1, std::memory_order_relaxed);
            if (g_perf.diagEventBudget.fetch_add(1, std::memory_order_relaxed) < 16) {
                char msg[160];
                std::snprintf(msg, sizeof(msg), "pacer nextDrawable returned nil after %.2fms (layerMaxDrw=%lu)",
                              drwUs / 1000.0, (unsigned long)layer.maximumDrawableCount);
                MarathonIOS_PerfLogEvent("PACER_DROP", msg);
            }
            return false;
        }
        const bool sizeMismatch = (drawable.texture.width != pair.expectedW || drawable.texture.height != pair.expectedH);
        if (sizeMismatch) {
            g_perf.pacerSizeMismatch.fetch_add(1, std::memory_order_relaxed);
            if (g_perf.diagEventBudget.fetch_add(1, std::memory_order_relaxed) < 16) {
                char msg[208];
                std::snprintf(msg, sizeof(msg), "pacer sizeMismatch (scaled fallback, zero black flash): drw=%lux%lu vs exp=%ux%u (layerSize=%.0fx%.0f scale=%.2f)",
                              (unsigned long)drawable.texture.width, (unsigned long)drawable.texture.height,
                              pair.expectedW, pair.expectedH,
                              layer.drawableSize.width, layer.drawableSize.height, (double)layer.contentsScale);
                MarathonIOS_PerfLogEvent("PACER_DROP", msg);
            }
            // CRITICAL: NEVER drop the drawable on sizeMismatch! CoreAnimation clears a newly-resized
            // CAMetalLayer backing store; dropping it exposes a black frame! Instead, scale-composite
            // the latest valid scene texture cleanly onto the new-size drawable with normalized UVs.
            if (!pair.compositePSO) {
                return false;
            }
        }
        id<MTLCommandBuffer> cb = [pair.queue commandBuffer];
        if (!cb) {
            g_perf.pacerNoCb.fetch_add(1, std::memory_order_relaxed);
            return false;
        }
        cb.label = isFrameB ? @"MetalFX Pacer Frame B (Real)" : @"MetalFX Pacer Frame A (FusedInterp)";
        // Only encode cross-queue MTLSharedEvent wait if not yet signaled (avoids wedging pacerQueue FIFO).
        if (pair.sharedEvent && pair.waitEventValue > 0 &&
            pair.sharedEvent.signaledValue < pair.waitEventValue) {
            [cb encodeWaitForEvent:pair.sharedEvent value:pair.waitEventValue];
        }

        const bool useFusedNow = fusedPass && !sizeMismatch;
        id<MTLTexture> safeScene = useFusedNow ? pair.frameBTex : (sizeMismatch ? (pair.frameBTex ? pair.frameBTex : sceneTex) : sceneTex);
        if (!safeScene) {
            return false;
        }
        MfxCompositeParams drawParams = pair.compParams;
        if (sizeMismatch) {
            drawParams.vpOffsetX = 0.0f;
            drawParams.vpOffsetY = 0.0f;
            drawParams.vpScaleX = 1.0f;
            drawParams.vpScaleY = 1.0f;
        }

        MTLRenderPassDescriptor *rpd = [MTLRenderPassDescriptor renderPassDescriptor];
        rpd.colorAttachments[0].texture = drawable.texture;
        rpd.colorAttachments[0].loadAction = MTLLoadActionDontCare;
        rpd.colorAttachments[0].storeAction = MTLStoreActionStore;
        id<MTLRenderCommandEncoder> enc = [cb renderCommandEncoderWithDescriptor:rpd];
        if (!enc) {
            return false;
        }
        if (useFusedNow) {
            [enc setRenderPipelineState:pair.interpCompositePSO];
            [enc setFragmentTexture:pair.frameBTex atIndex:0];
            [enc setFragmentTexture:pair.prevSceneTex atIndex:1];
            [enc setFragmentTexture:pair.flow4Tex atIndex:2];
            [enc setFragmentTexture:pair.currDepth4Tex ? pair.currDepth4Tex : pair.frameBTex atIndex:3];
            [enc setFragmentTexture:pair.prevDepth4Tex ? pair.prevDepth4Tex : pair.frameBTex atIndex:4];
            [enc setFragmentTexture:pair.uiTex ? pair.uiTex : pair.frameBTex atIndex:5];
            [enc setFragmentBytes:&drawParams length:sizeof(drawParams) atIndex:0];
        } else {
            [enc setRenderPipelineState:pair.compositePSO];
            [enc setFragmentTexture:safeScene atIndex:0];
            [enc setFragmentTexture:pair.uiTex ? pair.uiTex : safeScene atIndex:1];
            [enc setFragmentBytes:&drawParams length:sizeof(drawParams) atIndex:0];
        }
        [enc drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
        [enc endEncoding];

        // GPU-synchronized presentDrawable guarantees CoreAnimation NEVER scans out a drawable before
        // encodeWaitForEvent + composite/interp finish on GPU (eliminates 1ms black screen flash on frame drops!).
        [cb presentDrawable:drawable];
        [cb addScheduledHandler:^(id<MTLCommandBuffer> _Nonnull cmdBuf) {
            (void)cmdBuf;
            if (isFrameB) {
                g_perf.pacerPresents.fetch_add(1, std::memory_order_relaxed);
            } else {
                g_perf.plumePresents.fetch_add(1, std::memory_order_relaxed);
            }
            MarathonIOS_LosslessRecordPresentedFrame();
        }];
        [cb addCompletedHandler:^(id<MTLCommandBuffer> _Nonnull cmdBuf) {
            if (cmdBuf.status == MTLCommandBufferStatusError) {
                g_perf.pacerCbErr.fetch_add(1, std::memory_order_relaxed);
                if (g_perf.diagEventBudget.fetch_add(1, std::memory_order_relaxed) < 16) {
                    const char* err = cmdBuf.error && cmdBuf.error.localizedDescription
                        ? cmdBuf.error.localizedDescription.UTF8String : "unknown";
                    MarathonIOS_PerfLogEvent("PACER_ERR", err);
                }
            } else if (cmdBuf.GPUEndTime > cmdBuf.GPUStartTime) {
                const uint64_t gpuUs = static_cast<uint64_t>((cmdBuf.GPUEndTime - cmdBuf.GPUStartTime) * 1e6);
                g_perf.pacerGpuSumUs.fetch_add(gpuUs, std::memory_order_relaxed);
                g_perf.pacerGpuCount.fetch_add(1, std::memory_order_relaxed);
            }
        }];
        {
            std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
            g_mfx.lastPacerCb = cb;
        }
        [cb commit];
        return true;
    }
}

static void RunMetalFXPacerThread() {
    pthread_setname_np("MarathonIOSMetalFXPacer");
    pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0);

    std::chrono::steady_clock::time_point lastFrameATime{};
    double emaBasePeriodUs = 16667.0;

    struct PacerPresentingScope {
        ~PacerPresentingScope() {
            std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
            g_mfx.pacerPresenting = false;
            g_mfx.pacerIdleCv.notify_all();
        }
    };

    for (;;) {
        PacerFramePair pair{};
        {
            std::unique_lock<std::mutex> lk(g_mfx.pacerMutex);
            // Step 1: Wait ONLY for a queued frame pair from Plume's render thread
            g_mfx.pacerCv.wait(lk, []() { return g_mfx.queueCount > 0; });
            // Step 2: Pop FIFO front IMMEDIATELY into local immutable pair BEFORE waiting on GPU!
            // With 4-slot FIFO + zero steady-state queue backlog, transient iOS notification banner stalls
            // are absorbed cleanly without dropping Frame A or overflowing (ovw=0!).
            pair = g_mfx.pairQueue[g_mfx.queueHead];
            g_mfx.pairQueue[g_mfx.queueHead] = PacerFramePair{};
            g_mfx.queueHead = (g_mfx.queueHead + 1u) % MetalFXPipelineState::kPacerQueueCapacity;
            g_mfx.queueCount--;
            g_mfx.pacerPresenting = true;
        }
        PacerPresentingScope presentingGuard{};

        if (g_mfxSuspended.load(std::memory_order_acquire) ||
            (pair.epoch != 0 && pair.epoch != g_mfx.pacerEpoch.load(std::memory_order_acquire)) ||
            (pair.hasFrameB && !g_fgRuntimeActive.load(std::memory_order_acquire))) {
            continue;
        }

        // Step 3: Wait until THIS popped pair's 3D + MetalFX GPU work finishes BEFORE
        // calling [layer nextDrawable]! Guarantees ZERO drawables held during 3D rendering,
        // and drops any stale/aborted pair on timeout instead of wedging pacerQueue FIFO forever!
        {
            auto gpuReadyPred = [&]() {
                if (g_mfxSuspended.load(std::memory_order_acquire)) return true;
                if (pair.epoch != 0 && pair.epoch != g_mfx.pacerEpoch.load(std::memory_order_acquire)) return true;
                if (pair.hasFrameB && !g_fgRuntimeActive.load(std::memory_order_acquire)) return true;
                if (pair.waitEventValue == 0) return true;
                if (g_mfx.gpuCompletedEventValue.load(std::memory_order_acquire) >= pair.waitEventValue) return true;
                return (pair.sharedEvent != nil && pair.sharedEvent.signaledValue >= pair.waitEventValue);
            };
            bool gpuReady = gpuReadyPred();
            if (!gpuReady) {
                std::unique_lock<std::mutex> lk(g_mfx.pacerMutex);
                gpuReady = g_mfx.pacerCv.wait_for(lk, std::chrono::milliseconds(100), gpuReadyPred);
            }
            if (!gpuReady) {
                if (g_perf.diagEventBudget.fetch_add(1, std::memory_order_relaxed) < 16) {
                    char msg[160];
                    std::snprintf(msg, sizeof(msg), "pacer skipped unsignaled pair (waitVal=%llu sigVal=%llu) to prevent FIFO freeze",
                                  (unsigned long long)pair.waitEventValue,
                                  (unsigned long long)(pair.sharedEvent ? pair.sharedEvent.signaledValue : 0ULL));
                    MarathonIOS_PerfLogEvent("PACER_DROP", msg);
                }
                continue;
            }
        }

        if (g_mfxSuspended.load(std::memory_order_acquire) ||
            (pair.epoch != 0 && pair.epoch != g_mfx.pacerEpoch.load(std::memory_order_acquire)) ||
            (pair.hasFrameB && !g_fgRuntimeActive.load(std::memory_order_acquire))) {
            continue;
        }

        // Sustained 60Hz Lock (Low Power Mode) / Severe Backlog Catch-Up:
        // 1. Require SUSTAINED 60Hz (>= 20 consecutive CADisplayLink ticks) so a transient 1-3 tick iOS
        //    notification banner hiccup NEVER kills Frame A or drops 120 FPS -> 60 FPS!
        // 2. Only skip Frame A for catch-up when backlog reaches >= 3 newer frames (severe stall);
        //    normal 1-2 frame notification hiccups drain smoothly at full 120 FPS!
        if (pair.hasFrameB && pair.frameBTex != nil) {
            const bool displayLockedTo60Hz = g_displaySustained60Hz.load(std::memory_order_relaxed);
            uint32_t curBacklog = 0;
            {
                std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
                curBacklog = g_mfx.queueCount;
            }
            if (displayLockedTo60Hz || curBacklog >= 3u) {
                lastFrameATime = std::chrono::steady_clock::now();
                PresentSingleFrameToLayer(pair, /*isFrameB=*/true);
                continue;
            }
        }

        // Step 4: Immediately present Frame A (zero-write fused interp t-0.5 when 2x FG active, else real frame)
        const auto tAStart = std::chrono::steady_clock::now();
        if (lastFrameATime.time_since_epoch().count() != 0) {
            const double dtUs = static_cast<double>(
                std::chrono::duration_cast<std::chrono::microseconds>(tAStart - lastFrameATime).count());
            if (dtUs >= 11000.0 && dtUs <= 45000.0) {
                emaBasePeriodUs = emaBasePeriodUs * 0.85 + dtUs * 0.15;
            }
        }
        lastFrameATime = tAStart;

        PresentSingleFrameToLayer(pair, /*isFrameB=*/false);

        // Step 5: If 2x FrameGen active, pace Frame B (real frame t) cleanly onto the NEXT 120Hz VBlank!
        // With the dedicated pacerQueue, Frame A's nextDrawable returns in ~0.5-2.5ms (zero Plume FIFO blocking!).
        // If Frame A's nextDrawable ever blocked longer (e.g. notification banner), shrink the minimum separation
        // guard proportionally so Pacer NEVER falls behind Plume or enters a backlog/Frame-A-skip spiral!
        if (pair.hasFrameB && pair.frameBTex != nil) {
            const auto tAfterA = std::chrono::steady_clock::now();
            const int64_t aElapsedUs = std::max<int64_t>(0, static_cast<int64_t>(
                std::chrono::duration_cast<std::chrono::microseconds>(tAfterA - tAStart).count()));
            const double targetHalfUs = (pair.targetOutFps >= 100) ? 8333.0 : (1e6 / std::max(60, pair.targetOutFps));
            const double halfUs = std::clamp(emaBasePeriodUs * 0.5, targetHalfUs * 0.85, 16500.0);
            // Wake ~600us early relative to tAStart so Frame B lands cleanly on the +8.33ms 120Hz VBlank
            const int64_t halfFromStartUs = std::max<int64_t>(3800, static_cast<int64_t>(std::llround(halfUs)) - 600);
            const int64_t minSepUs = std::clamp<int64_t>(3600 - (aElapsedUs / 2), 1200, 3600);
            const auto tMinSep = tAfterA + std::chrono::microseconds(minSepUs);
            const auto tHalfDue = tAStart + std::chrono::microseconds(halfFromStartUs);
            const auto tBDue = (tHalfDue > tMinSep) ? tHalfDue : tMinSep;

            bool supersededByReadyGpu = false;
            {
                std::unique_lock<std::mutex> lk(g_mfx.pacerMutex);
                g_mfx.pacerCv.wait_until(lk, tBDue, [&]() {
                    if (g_mfxSuspended.load(std::memory_order_acquire)) return true;
                    if (pair.epoch != 0 && pair.epoch != g_mfx.pacerEpoch.load(std::memory_order_acquire)) return true;
                    if (!g_fgRuntimeActive.load(std::memory_order_acquire)) return true;
                    // Only wake early if minSep has passed since Frame A AND >= 2 frames are queued with GPU ready
                    if (g_mfx.queueCount >= 2u && std::chrono::steady_clock::now() >= tMinSep) {
                        const PacerFramePair& nextPair = g_mfx.pairQueue[g_mfx.queueHead];
                        if (nextPair.waitEventValue > 0 &&
                            g_mfx.gpuCompletedEventValue.load(std::memory_order_acquire) >= nextPair.waitEventValue) {
                            supersededByReadyGpu = true;
                            return true;
                        }
                    }
                    return false;
                });
            }
            if (supersededByReadyGpu) {
                g_perf.pacerWokeEarly.fetch_add(1, std::memory_order_relaxed);
            }
            if (!g_mfxSuspended.load(std::memory_order_acquire) &&
                (pair.epoch == 0 || pair.epoch == g_mfx.pacerEpoch.load(std::memory_order_acquire)) &&
                g_fgRuntimeActive.load(std::memory_order_acquire)) {
                PresentSingleFrameToLayer(pair, /*isFrameB=*/true);
            }
        }
    }
}

static void EnsurePacerThreadStarted() {
    if (g_mfx.pacerStarted) return;
    g_mfx.pacerStarted = true;
    std::thread(RunMetalFXPacerThread).detach();
}

static bool ProbeAppleFrameInterpolatorSupportLocked(id<MTLDevice> dev) {
    if (g_mfx.appleFiChecked) return g_mfx.appleFiSupported;
    g_mfx.appleFiChecked = true;
    g_mfx.appleFiSupported = false;

    if (!dev) return false;
#if MARATHON_HAS_METALFX_FI_HEADERS
    if (@available(iOS 26.0, *)) {
        if ([MTLFXFrameInterpolatorDescriptor supportsDevice:dev]) {
            g_mfx.appleFiSupported = true;
        }
    }
#else
    Class descCls = NSClassFromString(@"MTLFXFrameInterpolatorDescriptor");
    if (descCls && [descCls respondsToSelector:@selector(supportsDevice:)]) {
        @try {
            BOOL ok = ((BOOL (*)(id, SEL, id))objc_msgSend)(descCls, @selector(supportsDevice:), dev);
            g_mfx.appleFiSupported = (ok == YES);
        } @catch (NSException *ex) {
            (void)ex;
            g_mfx.appleFiSupported = false;
        }
    }
#endif
    g_appleFiSupported.store(g_mfx.appleFiSupported, std::memory_order_release);
    g_fgSupported.store(true, std::memory_order_release); // Tier 2 Metal 3 Bidir FG always supported
    char buf[192];
    std::snprintf(buf, sizeof(buf),
                  "MetalFX capability probe: Temporal=%d Spatial=%d AppleFrameInterp=%d Metal3BidirFG=1",
                  g_mfx.temporalSupported ? 1 : 0,
                  g_mfx.spatialSupported ? 1 : 0,
                  g_mfx.appleFiSupported ? 1 : 0);
    MarathonIOS_LogLine("METAL_INFO", buf);
    return g_mfx.appleFiSupported;
}

static bool EnsureHelperPipelinesLocked(id<MTLDevice> dev, MTLPixelFormat drawableFmt) {
    if (g_mfx.compileFailed || !dev) return false;

    if (g_mfx.device != dev) {
        g_mfx.device = dev;
        g_mfx.pacerQueue = [dev newCommandQueue];
        if (g_mfx.pacerQueue) {
            g_mfx.pacerQueue.label = @"MarathonIOS MetalFX Pacer Queue";
        }
        g_mfx.sharedEvent = [dev newSharedEvent];
        dispatch_queue_attr_t evAttr = dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0);
        dispatch_queue_t evQueue = dispatch_queue_create("com.marathonrecomp.metalfx.sharedEvent", evAttr);
        g_mfx.sharedEventListener = [[MTLSharedEventListener alloc] initWithDispatchQueue:evQueue];
        g_mfx.gpuCompletedEventValue.store(0, std::memory_order_release);
        g_mfx.nextEventValue.store(1, std::memory_order_release);
        g_mfx.dummyBlackTex = nil;
        g_mfx.dummyDepthTex = nil;
        g_mfx.temporalResourcesReady = false;
        g_mfx.library = nil;
        g_mfx.prepPSO = nil;
        g_mfx.luma4PSO = nil;
        g_mfx.down2xPSO = nil;
        g_mfx.flowCoarsePSO = nil;
        g_mfx.flowRefinePSO = nil;
        g_mfx.motionPSO = nil;
        g_mfx.compositePSO = nil;
        g_mfx.interpCompositePSO = nil;
        g_mfx.compositeFormat = MTLPixelFormatInvalid;
#if MARATHON_HAS_METALFX_SDK
        g_mfx.temporalScaler = nil;
        g_mfx.spatialScaler = nil;
        g_mfx.temporalSupported = false;
        g_mfx.spatialSupported = false;
        if (@available(iOS 16.0, *)) {
            if ([MTLFXTemporalScalerDescriptor class] != nil) {
                g_mfx.temporalSupported = ([MTLFXTemporalScalerDescriptor supportsDevice:dev] == YES);
            }
            if ([MTLFXSpatialScalerDescriptor class] != nil) {
                g_mfx.spatialSupported = ([MTLFXSpatialScalerDescriptor supportsDevice:dev] == YES);
            }
        }
#endif
        g_mfx.frameInterpolator = nil;
        g_mfx.appleFiChecked = false;
        ProbeAppleFrameInterpolatorSupportLocked(dev);

        g_mfx.inW = g_mfx.inH = g_mfx.outW = g_mfx.outH = 0;
        g_mfx.hasHistory = false;
        g_mfx.forceResetNext = true;
    }

    if (!g_mfx.library) {
        MTLCompileOptions *opts = [[MTLCompileOptions alloc] init];
        opts.fastMathEnabled = YES;
        NSError *err = nil;
        NSString *src = [NSString stringWithUTF8String:kMetalFXHelperMSL];
        g_mfx.library = src ? [dev newLibraryWithSource:src options:opts error:&err] : nil;
        if (!g_mfx.library) {
            g_mfx.compileFailed = true;
            MarathonIOS_LogLine("METAL_ERR", (err && err.localizedDescription) ? err.localizedDescription.UTF8String : "MetalFX helper MSL compile failed");
            return false;
        }
        id<MTLFunction> fPrep = [g_mfx.library newFunctionWithName:@"mfx_prep_color_depth"];
        id<MTLFunction> fLuma4 = [g_mfx.library newFunctionWithName:@"mfx_build_luma4"];
        id<MTLFunction> fDown = [g_mfx.library newFunctionWithName:@"mfx_luma_down2x"];
        id<MTLFunction> fCoarse = [g_mfx.library newFunctionWithName:@"mfx_flow_coarse"];
        id<MTLFunction> fRefine = [g_mfx.library newFunctionWithName:@"mfx_flow_refine"];
        id<MTLFunction> fMotion = [g_mfx.library newFunctionWithName:@"mfx_motion_vectors"];
        if (!fPrep || !fLuma4 || !fDown || !fCoarse || !fRefine || !fMotion) {
            g_mfx.compileFailed = true;
            MarathonIOS_LogLine("METAL_ERR", "MetalFX helper: missing compute entry points");
            return false;
        }
        g_mfx.prepPSO = [dev newComputePipelineStateWithFunction:fPrep error:&err];
        g_mfx.luma4PSO = [dev newComputePipelineStateWithFunction:fLuma4 error:&err];
        g_mfx.down2xPSO = [dev newComputePipelineStateWithFunction:fDown error:&err];
        g_mfx.flowCoarsePSO = [dev newComputePipelineStateWithFunction:fCoarse error:&err];
        g_mfx.flowRefinePSO = [dev newComputePipelineStateWithFunction:fRefine error:&err];
        g_mfx.motionPSO = [dev newComputePipelineStateWithFunction:fMotion error:&err];
        if (!g_mfx.prepPSO || !g_mfx.luma4PSO || !g_mfx.down2xPSO || !g_mfx.flowCoarsePSO ||
            !g_mfx.flowRefinePSO || !g_mfx.motionPSO) {
            g_mfx.compileFailed = true;
            MarathonIOS_LogLine("METAL_ERR", "MetalFX helper: compute PSO creation failed");
            return false;
        }

        MTLTextureDescriptor *d1 = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm width:1 height:1 mipmapped:NO];
        d1.storageMode = MTLStorageModePrivate;
        d1.usage = MTLTextureUsageShaderRead;
        g_mfx.dummyBlackTex = [dev newTextureWithDescriptor:d1];

        MTLTextureDescriptor *d2 = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatR32Float width:1 height:1 mipmapped:NO];
        d2.storageMode = MTLStorageModePrivate;
        d2.usage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite;
        g_mfx.dummyDepthTex = [dev newTextureWithDescriptor:d2];
    }

    if (!g_mfx.compositePSO || !g_mfx.interpCompositePSO || g_mfx.compositeFormat != drawableFmt) {
        id<MTLFunction> vs = [g_mfx.library newFunctionWithName:@"mfx_composite_vs"];
        id<MTLFunction> fs = [g_mfx.library newFunctionWithName:@"mfx_composite_fs"];
        id<MTLFunction> fsInterp = [g_mfx.library newFunctionWithName:@"mfx_interp_composite_fs"];
        MTLRenderPipelineDescriptor *rpd = [[MTLRenderPipelineDescriptor alloc] init];
        rpd.vertexFunction = vs;
        rpd.fragmentFunction = fs;
        rpd.colorAttachments[0].pixelFormat = drawableFmt;
        NSError *err = nil;
        g_mfx.compositePSO = [dev newRenderPipelineStateWithDescriptor:rpd error:&err];
        if (!g_mfx.compositePSO) {
            g_mfx.compileFailed = true;
            MarathonIOS_LogLine("METAL_ERR", (err && err.localizedDescription) ? err.localizedDescription.UTF8String : "MetalFX composite PSO failed");
            return false;
        }
        rpd.fragmentFunction = fsInterp;
        g_mfx.interpCompositePSO = [dev newRenderPipelineStateWithDescriptor:rpd error:&err];
        if (!g_mfx.interpCompositePSO) {
            g_mfx.compileFailed = true;
            MarathonIOS_LogLine("METAL_ERR", (err && err.localizedDescription) ? err.localizedDescription.UTF8String : "MetalFX fused interp+composite PSO failed");
            return false;
        }
        g_mfx.compositeFormat = drawableFmt;
    }

    return true;
}

static id CreateAppleFrameInterpolatorLocked(id<MTLDevice> dev,
                                             uint32_t inW, uint32_t inH,
                                             uint32_t outW, uint32_t outH,
                                             id temporalScalerObj,
                                             bool& outLinkedScaler)
{
    outLinkedScaler = false;
    if (!g_mfx.appleFiSupported || !dev) return nil;

    auto tryCreate = [&](BOOL linkScaler, uint32_t descInW, uint32_t descInH) -> id {
#if MARATHON_HAS_METALFX_FI_HEADERS
        if (@available(iOS 26.0, *)) {
            MTLFXFrameInterpolatorDescriptor *fiDesc = [[MTLFXFrameInterpolatorDescriptor alloc] init];
            fiDesc.colorTextureFormat = MTLPixelFormatBGRA8Unorm;
            fiDesc.outputTextureFormat = MTLPixelFormatBGRA8Unorm;
            fiDesc.depthTextureFormat = MTLPixelFormatR32Float;
            fiDesc.motionTextureFormat = MTLPixelFormatRG16Float;
            fiDesc.inputWidth = descInW;
            fiDesc.inputHeight = descInH;
            fiDesc.outputWidth = outW;
            fiDesc.outputHeight = outH;
            if (linkScaler && temporalScalerObj && [fiDesc respondsToSelector:@selector(setScaler:)]) {
                fiDesc.scaler = temporalScalerObj;
            }
            return [fiDesc newFrameInterpolatorWithDevice:dev];
        }
        return nil;
#else
        Class descCls = NSClassFromString(@"MTLFXFrameInterpolatorDescriptor");
        if (!descCls) return nil;
        @try {
            id fiDesc = [[descCls alloc] init];
            if (!fiDesc) return nil;
            if ([fiDesc respondsToSelector:@selector(setColorTextureFormat:)]) {
                ((void (*)(id, SEL, MTLPixelFormat))objc_msgSend)(fiDesc, @selector(setColorTextureFormat:), MTLPixelFormatBGRA8Unorm);
            }
            if ([fiDesc respondsToSelector:@selector(setOutputTextureFormat:)]) {
                ((void (*)(id, SEL, MTLPixelFormat))objc_msgSend)(fiDesc, @selector(setOutputTextureFormat:), MTLPixelFormatBGRA8Unorm);
            }
            if ([fiDesc respondsToSelector:@selector(setDepthTextureFormat:)]) {
                ((void (*)(id, SEL, MTLPixelFormat))objc_msgSend)(fiDesc, @selector(setDepthTextureFormat:), MTLPixelFormatR32Float);
            }
            if ([fiDesc respondsToSelector:@selector(setMotionTextureFormat:)]) {
                ((void (*)(id, SEL, MTLPixelFormat))objc_msgSend)(fiDesc, @selector(setMotionTextureFormat:), MTLPixelFormatRG16Float);
            }
            if ([fiDesc respondsToSelector:@selector(setInputWidth:)]) {
                ((void (*)(id, SEL, NSUInteger))objc_msgSend)(fiDesc, @selector(setInputWidth:), descInW);
            }
            if ([fiDesc respondsToSelector:@selector(setInputHeight:)]) {
                ((void (*)(id, SEL, NSUInteger))objc_msgSend)(fiDesc, @selector(setInputHeight:), descInH);
            }
            if ([fiDesc respondsToSelector:@selector(setOutputWidth:)]) {
                ((void (*)(id, SEL, NSUInteger))objc_msgSend)(fiDesc, @selector(setOutputWidth:), outW);
            }
            if ([fiDesc respondsToSelector:@selector(setOutputHeight:)]) {
                ((void (*)(id, SEL, NSUInteger))objc_msgSend)(fiDesc, @selector(setOutputHeight:), outH);
            }
            if (linkScaler && temporalScalerObj && [fiDesc respondsToSelector:@selector(setScaler:)]) {
                ((void (*)(id, SEL, id))objc_msgSend)(fiDesc, @selector(setScaler:), temporalScalerObj);
            }
            if ([fiDesc respondsToSelector:@selector(newFrameInterpolatorWithDevice:)]) {
                void *rawFi = ((void * (*)(id, SEL, id))objc_msgSend)(fiDesc, @selector(newFrameInterpolatorWithDevice:), dev);
                return rawFi ? (__bridge_transfer id)rawFi : nil;
            }
        } @catch (NSException *ex) {
            MarathonIOS_LogLine("METAL_WARN", ex.reason ? ex.reason.UTF8String : "MTLFXFrameInterpolatorDescriptor exception");
        }
        return nil;
#endif
    };

    if (temporalScalerObj) {
        id fi = tryCreate(YES, outW, outH);
        if (!fi && (inW != outW || inH != outH)) {
            fi = tryCreate(YES, inW, inH);
        }
        if (fi) {
            outLinkedScaler = true;
            return fi;
        }
    }
    if (inW == outW && inH == outH) {
        id fi = tryCreate(NO, outW, outH);
        if (fi) {
            outLinkedScaler = false;
            return fi;
        }
    }
    return nil;
}

static NSMutableArray* CollectMetalFXObjectsForRetirementLocked() {
    NSMutableArray *retired = [NSMutableArray arrayWithCapacity:48];
    auto addObj = [&](id obj) {
        if (obj != nil) [retired addObject:obj];
    };
#if MARATHON_HAS_METALFX_SDK
    addObj(g_mfx.temporalScaler);
    addObj(g_mfx.spatialScaler);
#endif
    addObj(g_mfx.frameInterpolator);
    addObj(g_mfx.modSpatialOutputTex);
    addObj(g_mfx.colorInputTex);
    addObj(g_mfx.depthFullTex);
    addObj(g_mfx.motionTex);
    addObj(g_mfx.luma4Ring[0]);
    addObj(g_mfx.luma4Ring[1]);
    addObj(g_mfx.luma8Ring[0]);
    addObj(g_mfx.luma8Ring[1]);
    addObj(g_mfx.flow8Tex);
    for (uint32_t i = 0; i < MetalFXPipelineState::kRingSlots; ++i) {
        addObj(g_mfx.flow4Ring[i]);
        addObj(g_mfx.depth4Ring[i]);
        addObj(g_mfx.upscaledRing[i]);
        addObj(g_mfx.uiRing[i]);
        addObj(g_mfx.appleFiInterpRing[i]);
    }
    return retired;
}

static void EnsureModSpatialScalerLocked(id<MTLDevice> dev, uint32_t outW, uint32_t outH) {
    if (!dev || outW < 64 || outH < 64 || !MarathonIOS_IsModRuntimeActive()) {
        return;
    }
#if MARATHON_HAS_METALFX_SDK
    if (@available(iOS 16.0, *)) {
        if (!g_mfx.spatialSupported) {
            return;
        }
        if (g_mfx.spatialResourcesReady &&
            g_mfx.spatialScaler != nil &&
            g_mfx.modSpatialOutputTex != nil &&
            g_mfx.modSpatialOutW == outW &&
            g_mfx.modSpatialOutH == outH) {
            return;
        }
        MTLFXSpatialScalerDescriptor *sDesc = [[MTLFXSpatialScalerDescriptor alloc] init];
        sDesc.colorTextureFormat = MTLPixelFormatBGRA8Unorm;
        sDesc.outputTextureFormat = MTLPixelFormatBGRA8Unorm;
        sDesc.inputWidth = outW;
        sDesc.inputHeight = outH;
        sDesc.outputWidth = outW;
        sDesc.outputHeight = outH;
        sDesc.colorProcessingMode = MTLFXSpatialScalerColorProcessingModePerceptual;
        id<MTLFXSpatialScaler> scaler = [sDesc newSpatialScalerWithDevice:dev];
        if (!scaler) {
            g_mfx.spatialScaler = nil;
            g_mfx.modSpatialOutputTex = nil;
            g_mfx.modSpatialOutW = 0;
            g_mfx.modSpatialOutH = 0;
            g_mfx.spatialResourcesReady = false;
            return;
        }
        MTLTextureDescriptor *td = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm
                                                                                      width:outW
                                                                                     height:outH
                                                                                  mipmapped:NO];
        td.storageMode = MTLStorageModePrivate;
        td.usage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite | MTLTextureUsageRenderTarget | scaler.outputTextureUsage;
        id<MTLTexture> outTex = [dev newTextureWithDescriptor:td];
        if (!outTex) {
            g_mfx.spatialScaler = nil;
            g_mfx.modSpatialOutputTex = nil;
            g_mfx.modSpatialOutW = 0;
            g_mfx.modSpatialOutH = 0;
            g_mfx.spatialResourcesReady = false;
            return;
        }
        g_mfx.spatialScaler = scaler;
        g_mfx.modSpatialOutputTex = outTex;
        g_mfx.modSpatialOutW = outW;
        g_mfx.modSpatialOutH = outH;
        g_mfx.spatialResourcesReady = true;
    }
#else
    (void)dev;
    (void)outW;
    (void)outH;
#endif
}

static bool NeedsMetalFXResourceRebuildLocked(uint32_t reqInW, uint32_t reqInH, uint32_t reqOutW, uint32_t reqOutH, bool needTemporalResources, bool needRingResources, bool isLoading) {
    if (reqOutW < 64 || reqOutH < 64) return false;
    const uint32_t minInW = std::max<uint32_t>(64, (reqOutW + 2) / 3);
    const uint32_t minInH = std::max<uint32_t>(64, (reqOutH + 2) / 3);
    const uint32_t inW = std::clamp(reqInW, minInW, reqOutW);
    const uint32_t inH = std::clamp(reqInH, minInH, reqOutH);
    const bool modShouldReleaseUnusedPool = MarathonIOS_IsModRuntimeActive() && !isLoading &&
        !needRingResources && !needTemporalResources &&
        (g_mfx.ringResourcesReady || g_mfx.temporalResourcesReady);
    // Lean direct Spatial/Native path holds ZERO size-dependent textures (compositePSO samples sceneTex directly
    // at any internal resolution) -> internal resolution shifts (e.g. ModPerf 600p <-> 540p <-> 480p) require
    // ZERO pool teardown, ZERO DrainPacerInFlight stalls, and ZERO swapchain resyncs!
    const bool leanDirectInPlace = !needRingResources && !needTemporalResources &&
        !g_mfx.ringResourcesReady && !g_mfx.temporalResourcesReady &&
        (g_mfx.outW == reqOutW) && (g_mfx.outH == reqOutH);
    if (leanDirectInPlace) {
        return false;
    }
    if (!modShouldReleaseUnusedPool &&
        g_mfx.inW == inW && g_mfx.inH == inH && g_mfx.outW == reqOutW && g_mfx.outH == reqOutH &&
        (!needRingResources || (g_mfx.ringResourcesReady && g_mfx.upscaledRing[0] != nil)) &&
        (!needTemporalResources || g_mfx.temporalResourcesReady)) {
        return false;
    }
    return true;
}

static bool EnsureMetalFXResourcesLocked(id<MTLDevice> dev, uint32_t reqInW, uint32_t reqInH, uint32_t reqOutW, uint32_t reqOutH, bool needTemporalResources, bool needRingResources, bool isLoading, NSMutableArray* __strong* outRetired) {
    if (!dev || reqOutW < 64 || reqOutH < 64) return false;

    const uint32_t minInW = std::max<uint32_t>(64, (reqOutW + 2) / 3);
    const uint32_t minInH = std::max<uint32_t>(64, (reqOutH + 2) / 3);
    const uint32_t inW = std::clamp(reqInW, minInW, reqOutW);
    const uint32_t inH = std::clamp(reqInH, minInH, reqOutH);
    const uint32_t outW = reqOutW;
    const uint32_t outH = reqOutH;

    if (!NeedsMetalFXResourceRebuildLocked(reqInW, reqInH, reqOutW, reqOutH, needTemporalResources, needRingResources, isLoading)) {
        if (!needRingResources && !needTemporalResources && !g_mfx.ringResourcesReady && !g_mfx.temporalResourcesReady) {
            g_mfx.inW = inW;
            g_mfx.inH = inH;
        }
        return true;
    }

    if (outRetired) {
        *outRetired = CollectMetalFXObjectsForRetirementLocked();
    }

    {
        std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
        FlushPacerQueueLocked();
    }
    g_mfx.pacerCv.notify_all();

    g_mfx.inW = inW;
    g_mfx.inH = inH;
    g_mfx.outW = outW;
    g_mfx.outH = outH;
    g_mfx.luma4W = std::max<uint32_t>(16, (outW + 3) / 4);
    g_mfx.luma4H = std::max<uint32_t>(16, (outH + 3) / 4);
    g_mfx.luma8W = std::max<uint32_t>(8, (g_mfx.luma4W + 1) / 2);
    g_mfx.luma8H = std::max<uint32_t>(8, (g_mfx.luma4H + 1) / 2);
    g_mfx.ringWrite = 0;
    g_mfx.ringPrev = 0;
    g_mfx.pyrWrite = 0;
    g_mfx.hasHistory = false;
    g_mfx.forceResetNext = true;
    g_mfx.loggedActiveMode = false;
    g_mfx.temporalResourcesReady = false;
    g_mfx.ringResourcesReady = false;
    g_mfx.spatialResourcesReady = false;
    g_mfx.modSpatialOutputTex = nil;
    g_mfx.modSpatialOutW = 0;
    g_mfx.modSpatialOutH = 0;

    // Zero-VRAM-waste fast path for 60Hz / Spatial-only (FG=Off, Temporal=Off, PlumeDirect):
    // Skip allocating all 37 private ring/flow/luma/uiRing textures (~180-220 MB Unified Memory saved on 4GB-6GB iPhones!).
    if (!needRingResources && !needTemporalResources) {
#if MARATHON_HAS_METALFX_SDK
        g_mfx.temporalScaler = nil;
        g_mfx.spatialScaler = nil;
#endif
        g_mfx.frameInterpolator = nil;
        g_mfx.frameInterpolatorUsesScaler = false;
        g_mfx.colorInputTex = nil;
        g_mfx.depthFullTex = nil;
        g_mfx.motionTex = nil;
        g_mfx.luma4Ring[0] = nil;
        g_mfx.luma4Ring[1] = nil;
        g_mfx.luma8Ring[0] = nil;
        g_mfx.luma8Ring[1] = nil;
        g_mfx.flow8Tex = nil;
        for (uint32_t i = 0; i < MetalFXPipelineState::kRingSlots; ++i) {
            g_mfx.flow4Ring[i] = nil;
            g_mfx.depth4Ring[i] = nil;
            g_mfx.upscaledRing[i] = nil;
            g_mfx.uiRing[i] = nil;
            g_mfx.appleFiInterpRing[i] = nil;
            g_mfx.slotWritten[i] = false;
        }
        char buf[192];
        std::snprintf(buf, sizeof(buf),
                      "MetalFX lean direct path ready: internal=%ux%u -> output=%ux%u (0MB ring pool, Spatial=CAS, FG=Off)",
                      inW, inH, outW, outH);
        MarathonIOS_LogLine("METAL_INFO", buf);
        MarathonIOS_PerfLogEvent("METALFX", buf);
        return true;
    }

    MTLTextureUsage colorUsage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite;
    MTLTextureUsage depthUsage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite;
    MTLTextureUsage motionUsage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite;
    MTLTextureUsage outputUsage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite | MTLTextureUsageRenderTarget;
    MTLTextureUsage interpUsage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite | MTLTextureUsageRenderTarget;

    // Lazy-allocate heavy Apple MetalFX Temporal & AppleFI neural scalers ONLY when Temporal mode is active!
    // In Spatial / Off + Fused Metal 3 FG2x mode this saves ~250MB Unified Memory AND eliminates the 1.77s
    // MetalFX weight-compilation stall on boot and resolution step-downs!
#if MARATHON_HAS_METALFX_SDK
    g_mfx.temporalScaler = nil;
    g_mfx.spatialScaler = nil;
    if (@available(iOS 16.0, *)) {
        if (needTemporalResources && g_mfx.temporalSupported) {
            MTLFXTemporalScalerDescriptor *tDesc = [[MTLFXTemporalScalerDescriptor alloc] init];
            tDesc.colorTextureFormat = MTLPixelFormatBGRA8Unorm;
            tDesc.depthTextureFormat = MTLPixelFormatR32Float;
            tDesc.motionTextureFormat = MTLPixelFormatRG16Float;
            tDesc.outputTextureFormat = MTLPixelFormatBGRA8Unorm;
            tDesc.inputWidth = inW;
            tDesc.inputHeight = inH;
            tDesc.outputWidth = outW;
            tDesc.outputHeight = outH;
            tDesc.autoExposureEnabled = NO;
            tDesc.inputContentPropertiesEnabled = NO;
            g_mfx.temporalScaler = [tDesc newTemporalScalerWithDevice:dev];
            if (g_mfx.temporalScaler) {
                colorUsage |= g_mfx.temporalScaler.colorTextureUsage;
                depthUsage |= g_mfx.temporalScaler.depthTextureUsage;
                motionUsage |= g_mfx.temporalScaler.motionTextureUsage;
                outputUsage |= g_mfx.temporalScaler.outputTextureUsage;
            }
        }
    }
#endif

    g_mfx.frameInterpolator = nil;
    g_mfx.frameInterpolatorUsesScaler = false;
#if MARATHON_HAS_METALFX_SDK
    id tsObj = g_mfx.temporalScaler;
#else
    id tsObj = nil;
#endif
    const bool wantAppleFI = needTemporalResources && g_mfx.appleFiSupported && (tsObj != nil) &&
                             (static_cast<uint64_t>(outW) * static_cast<uint64_t>(outH) <= 1850000ULL);
    if (wantAppleFI) {
        g_mfx.frameInterpolator = CreateAppleFrameInterpolatorLocked(dev, inW, inH, outW, outH, tsObj, g_mfx.frameInterpolatorUsesScaler);
        if (g_mfx.frameInterpolator) {
            @try {
                if ([g_mfx.frameInterpolator respondsToSelector:@selector(colorTextureUsage)]) {
                    outputUsage |= ((MTLTextureUsage (*)(id, SEL))objc_msgSend)(g_mfx.frameInterpolator, @selector(colorTextureUsage));
                }
                if ([g_mfx.frameInterpolator respondsToSelector:@selector(outputTextureUsage)]) {
                    interpUsage |= ((MTLTextureUsage (*)(id, SEL))objc_msgSend)(g_mfx.frameInterpolator, @selector(outputTextureUsage));
                }
                if ([g_mfx.frameInterpolator respondsToSelector:@selector(depthTextureUsage)]) {
                    depthUsage |= ((MTLTextureUsage (*)(id, SEL))objc_msgSend)(g_mfx.frameInterpolator, @selector(depthTextureUsage));
                }
                if ([g_mfx.frameInterpolator respondsToSelector:@selector(motionTextureUsage)]) {
                    motionUsage |= ((MTLTextureUsage (*)(id, SEL))objc_msgSend)(g_mfx.frameInterpolator, @selector(motionTextureUsage));
                }
            } @catch (NSException *ex) {
                (void)ex;
            }
        }
    }

    auto makePrivateTex = [&](MTLPixelFormat fmt, uint32_t w, uint32_t h, MTLTextureUsage usage) -> id<MTLTexture> {
        MTLTextureDescriptor *d = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:fmt width:w height:h mipmapped:NO];
        d.storageMode = MTLStorageModePrivate;
        d.usage = usage;
        return [dev newTextureWithDescriptor:d];
    };

    const MTLTextureUsage rwUsage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite;
    if (needTemporalResources) {
        g_mfx.colorInputTex = makePrivateTex(MTLPixelFormatBGRA8Unorm, inW, inH, colorUsage);
        g_mfx.depthFullTex  = makePrivateTex(MTLPixelFormatR32Float, inW, inH, depthUsage);
        g_mfx.motionTex     = makePrivateTex(MTLPixelFormatRG16Float, inW, inH, motionUsage);
    } else {
        g_mfx.colorInputTex = nil;
        g_mfx.depthFullTex  = nil;
        g_mfx.motionTex     = nil;
    }

    g_mfx.luma4Ring[0]  = makePrivateTex(MTLPixelFormatR8Unorm, g_mfx.luma4W, g_mfx.luma4H, rwUsage);
    g_mfx.luma4Ring[1]  = makePrivateTex(MTLPixelFormatR8Unorm, g_mfx.luma4W, g_mfx.luma4H, rwUsage);
    g_mfx.luma8Ring[0]  = makePrivateTex(MTLPixelFormatR8Unorm, g_mfx.luma8W, g_mfx.luma8H, rwUsage);
    g_mfx.luma8Ring[1]  = makePrivateTex(MTLPixelFormatR8Unorm, g_mfx.luma8W, g_mfx.luma8H, rwUsage);
    g_mfx.flow8Tex      = makePrivateTex(MTLPixelFormatRG16Float, g_mfx.luma8W, g_mfx.luma8H, rwUsage);

    // Zero-write fused Pacer Frame A eliminates interpRing overhead and uses an 8-slot ring
    // (zero Plume/Pacer hazard even during heavy frame drops or notification banner stalls).
    bool ringOk = true;
    for (uint32_t i = 0; i < MetalFXPipelineState::kRingSlots; ++i) {
        g_mfx.flow4Ring[i]         = makePrivateTex(MTLPixelFormatRG16Float, g_mfx.luma4W, g_mfx.luma4H, rwUsage);
        g_mfx.depth4Ring[i]        = makePrivateTex(MTLPixelFormatR32Float, g_mfx.luma4W, g_mfx.luma4H, rwUsage);
        g_mfx.upscaledRing[i]      = makePrivateTex(MTLPixelFormatBGRA8Unorm, outW, outH, outputUsage);
        g_mfx.uiRing[i]            = makePrivateTex(MTLPixelFormatBGRA8Unorm, outW, outH, MTLTextureUsageShaderRead);
        g_mfx.appleFiInterpRing[i] = g_mfx.frameInterpolator ? makePrivateTex(MTLPixelFormatBGRA8Unorm, outW, outH, interpUsage) : nil;
        g_mfx.slotWritten[i]       = false;
        if (!g_mfx.flow4Ring[i] || !g_mfx.depth4Ring[i] || !g_mfx.upscaledRing[i] || !g_mfx.uiRing[i]) {
            ringOk = false;
        }
    }

    const bool temporalTexOk = !needTemporalResources || (g_mfx.colorInputTex && g_mfx.depthFullTex && g_mfx.motionTex);
    if (!temporalTexOk || !g_mfx.flow8Tex || !ringOk) {
        MarathonIOS_LogLine("METAL_ERR", "MetalFX: private texture pool allocation failed");
        return false;
    }
    g_mfx.temporalResourcesReady = needTemporalResources;
    g_mfx.ringResourcesReady = true;

    char buf[224];
    std::snprintf(buf, sizeof(buf),
                  "MetalFX pool ready: internal=%ux%u -> output=%ux%u (Temporal=%d Spatial=CAS AppleFI=%d FusedMetal3FG=1 DedicatedPacerQ=%d)",
                  inW, inH, outW, outH,
#if MARATHON_HAS_METALFX_SDK
                  g_mfx.temporalScaler != nil ? 1 : 0,
#else
                  0,
#endif
                  g_mfx.frameInterpolator != nil ? 1 : 0,
                  g_mfx.pacerQueue != nil ? 1 : 0);
    MarathonIOS_LogLine("METAL_INFO", buf);
    MarathonIOS_PerfLogEvent("METALFX", buf);
    return true;
}

static void EncodeCompositeToDrawable(
    id<MTLCommandBuffer> cmdBuf,
    id<MTLTexture> drawableTex,
    id<MTLRenderPipelineState> pso,
    id<MTLTexture> sceneTex,
    id<MTLTexture> uiTex,
    const MfxCompositeParams& compParams)
{
    MTLRenderPassDescriptor *rpd = [MTLRenderPassDescriptor renderPassDescriptor];
    rpd.colorAttachments[0].texture = drawableTex;
    rpd.colorAttachments[0].loadAction = MTLLoadActionDontCare;
    rpd.colorAttachments[0].storeAction = MTLStoreActionStore;
    id<MTLRenderCommandEncoder> enc = [cmdBuf renderCommandEncoderWithDescriptor:rpd];
    if (!enc) return;
    [enc setRenderPipelineState:pso];
    [enc setFragmentTexture:sceneTex atIndex:0];
    [enc setFragmentTexture:uiTex ? uiTex : sceneTex atIndex:1];
    [enc setFragmentBytes:&compParams length:sizeof(compParams) atIndex:0];
    [enc drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
    [enc endEncoding];
}

} // anonymous namespace

extern "C" {

void MarathonIOS_MetalFXGetConfig(MarathonIOSMetalFXConfig* outConfig) {
    if (!outConfig) return;
    const int mode = g_upscaleMode.load(std::memory_order_acquire);
    outConfig->upscalingEnabled = (mode != MARATHON_IOS_MFX_OFF);
    outConfig->upscaleMode = mode;
    outConfig->renderScale = g_renderScale.load(std::memory_order_acquire);
    outConfig->frameGenEnabled = (g_frameGenMode.load(std::memory_order_acquire) != MARATHON_IOS_FG_OFF);
    outConfig->baseFpsLimit = g_baseFpsLimit.load(std::memory_order_acquire);
    outConfig->outputResolutionScale = g_outputResScale.load(std::memory_order_acquire);
}

void MarathonIOS_MetalFXSetConfig(const MarathonIOSMetalFXConfig* inConfig) {
    if (!inConfig) return;
    MarathonIOS_SetUpscaleMode(inConfig->upscalingEnabled ? (inConfig->upscaleMode > 0 ? inConfig->upscaleMode : MARATHON_IOS_MFX_SPATIAL) : MARATHON_IOS_MFX_OFF);
    MarathonIOS_SetRenderScale(inConfig->renderScale);
    MarathonIOS_SetFrameGenMode(inConfig->frameGenEnabled ? MARATHON_IOS_FG_ON_2X : MARATHON_IOS_FG_OFF);
    MarathonIOS_SetBaseFpsLimit(inConfig->baseFpsLimit);
    MarathonIOS_SetOutputResolutionScale(inConfig->outputResolutionScale);
}

void MarathonIOS_SetUpscaleMode(int mode) {
    if (mode < MARATHON_IOS_MFX_OFF || mode > MARATHON_IOS_MFX_SPATIAL) {
        mode = MARATHON_IOS_MFX_SPATIAL;
    }
    const int prev = g_upscaleMode.exchange(mode, std::memory_order_acq_rel);
    if (prev != mode) {
        os_unfair_lock_lock(&g_mfx.lock);
        g_mfx.forceResetNext = true;
        g_mfx.loggedActiveMode = false;
        os_unfair_lock_unlock(&g_mfx.lock);
        char buf[128];
        std::snprintf(buf, sizeof(buf), "MetalFXUpscaling=%d (0=Off, 1=Temporal, 2=Spatial)", mode);
        MarathonIOS_LogLine("METAL_INFO", buf);
        MarathonIOS_PerfLogEvent("CONFIG", buf);
    }
}

int MarathonIOS_GetUpscaleMode(void) {
    return g_upscaleMode.load(std::memory_order_acquire);
}

void MarathonIOS_SetRenderScale(float scale) {
    const float minScale = MarathonIOS_IsModRuntimeActive() ? 0.45f : 0.50f;
    const float clamped = std::clamp(scale, minScale, 1.00f);
    g_renderScale.store(clamped, std::memory_order_release);
}

float MarathonIOS_GetRenderScale(void) {
    return g_renderScale.load(std::memory_order_acquire);
}

void MarathonIOS_SetFrameGenMode(int mode) {
    const int normalized = (mode != MARATHON_IOS_FG_OFF) ? MARATHON_IOS_FG_ON_2X : MARATHON_IOS_FG_OFF;
    const int prev = g_frameGenMode.exchange(normalized, std::memory_order_acq_rel);
    // Reset any AutoFG headroom pause on explicit user toggle so user choice takes immediate effect
    g_fgAutoPaused.store(false, std::memory_order_release);
    g_fgOverloadSec.store(0, std::memory_order_relaxed);
    g_fgHeadroomSec.store(0, std::memory_order_relaxed);
    // Synchronously update runtime FG flag so video.cpp base FPS pacer switches cleanly on the very next frame!
    g_fgRuntimeActive.store(normalized != MARATHON_IOS_FG_OFF, std::memory_order_release);
    if (prev != normalized) {
        os_unfair_lock_lock(&g_mfx.lock);
        g_mfx.forceResetNext = true;
        g_mfx.hasHistory = false;
        g_mfx.loggedActiveMode = false;
        os_unfair_lock_unlock(&g_mfx.lock);
        {
            std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
            FlushPacerQueueLocked();
        }
        g_mfx.pacerCv.notify_all();
        char buf[128];
        std::snprintf(buf, sizeof(buf), "MetalFX FrameGeneration=%s (appleFI=%d, fusedMetal3FG=1)",
                      normalized ? "On (2x)" : "Off",
                      g_appleFiSupported.load(std::memory_order_acquire) ? 1 : 0);
        MarathonIOS_LogLine("METAL_INFO", buf);
        MarathonIOS_PerfLogEvent("CONFIG", buf);
    }
}

int MarathonIOS_GetFrameGenMode(void) {
    return g_frameGenMode.load(std::memory_order_acquire);
}

void MarathonIOS_SetBaseFpsLimit(int fps) {
    // Strictly 60 FPS base on Vanilla (frozen); Mods support multi-FPS dynamic budgets (30..120 FPS).
    const int stored = MarathonIOS_IsModRuntimeActive() ? std::clamp(fps, 30, 120) : 60;
    g_baseFpsLimit.store(stored, std::memory_order_release);
}

int MarathonIOS_GetBaseFpsLimit(void) {
    return g_baseFpsLimit.load(std::memory_order_acquire);
}

// Mode-Aware Proactive Thermal + GPU-Load Resolution Guardian (v3):
// Tailors dynamic output scaling strictly to the user's selected Performance Mode:
//   - Normal (0): Real 60 FPS — temperature may rise freely; only steps down if GPU > 16.2ms to lock 60.0 FPS.
//   - Eco    (1): Ultra-cool 60 FPS — keeps phone cool (steps down early to 0.45 if th>=1 or GPU > 12.0ms).
//   - Boost  (2): 120 FPS Cool (60Hz sim + 2x FG @ 60% scale) — sheds output scale if GPU > 16.0ms so 120 FPS NEVER collapses!
//   - Ultra  (3): 120 FPS HD (60Hz sim + 2x FG @ 85% Retina / 100% internal, true 1x game speed!) — steps down gently on sustained GPU > 16.2ms.
//   - Advanced (4): Respects manual ThermalScaling toggle (Off = strictly locked to user Output Scale).
static void UpdateThermalResolutionGuardian(int thermal, double nowSec, double avgPlumeGpuMs, double baseFps) {
    // When iOS Low Power Mode (LPM=1) is enabled, route cleanly to the Eco thermal curve
    // without mutating config.toml or forcing Backend=NATIVE.
    const bool lpmNow = MarathonIOS_IsLowPowerModeEnabled();
    const int perfMode = lpmNow ? MARATHON_IOS_PERF_ECO : g_perfMode.load(std::memory_order_acquire);
    const bool thermalScalingOn = g_thermalScalingEnabled.load(std::memory_order_acquire);
    const float userScale = g_outputResScale.load(std::memory_order_acquire);
    const float curCap = g_thermalScaleCap.load(std::memory_order_acquire);
    const float effectiveNow = std::min(userScale, curCap);

    // Experimental Unrestricted Thermal override OR Advanced mode with ThermalScaling explicitly disabled
    // -> bypass ALL app-side thermal/load resolution capping!
    if (g_unrestrictedThermal.load(std::memory_order_acquire) ||
        (perfMode == MARATHON_IOS_PERF_ADVANCED && !thermalScalingOn)) {
        if (curCap < 0.995f) {
            g_thermalScaleCap.store(1.00f, std::memory_order_release);
        }
        g_thermalHighLoadSec.store(0, std::memory_order_relaxed);
        g_thermalCoolSinceSec.store(0.0, std::memory_order_relaxed);
        return;
    }

    static bool s_hwQueried = false;
    static bool s_is60HzLegacy = false;
    if (!s_hwQueried) {
        MarathonIOSHardwareProfile hp{};
        MarathonIOS_GetHardwareProfile(&hp);
        s_is60HzLegacy = !hp.supports120Hz;
        s_hwQueried = true;
    }

    // Hard thermal ceiling ONLY on Critical heat (th>=3) for 120Hz ProMotion performance modes (Normal/Boost/Ultra),
    // early at th>=2 on 60Hz legacy GPUs (prevents A13-A16 from hitting th=3 Critical where iOS locks the phone to 40 FPS!),
    // or early at th>=1 for Eco mode to keep the smartphone cool!
    float hardCeil = 1.00f;
    if (perfMode == MARATHON_IOS_PERF_ECO) {
        if (thermal >= 2) hardCeil = 0.45f;
        else if (thermal == 1) hardCeil = 0.48f;
    } else {
        if (thermal >= 3) hardCeil = 0.45f;
        else if (thermal == 2 && s_is60HzLegacy && perfMode == MARATHON_IOS_PERF_NORMAL) hardCeil = 0.50f;
        else if (thermal == 2 && perfMode == MARATHON_IOS_PERF_ADVANCED) hardCeil = 0.55f;
    }

    // 1. Immediate step-down if current cap exceeds hard thermal ceiling
    if (hardCeil < curCap - 0.005f) {
        g_thermalCoolSinceSec.store(0.0, std::memory_order_relaxed);
        g_thermalHighLoadSec.store(0, std::memory_order_relaxed);
        g_thermalScaleCap.store(hardCeil, std::memory_order_release);
        if (effectiveNow > hardCeil + 0.005f) {
            char msg[192];
            std::snprintf(msg, sizeof(msg),
                          "ThermalGuardian[m=%d]: th=%d -> capping outputScale %.2f -> %.2f (gpu=%.1fms)",
                          perfMode, thermal, effectiveNow, hardCeil, avgPlumeGpuMs);
            MarathonIOS_LogLine("THERMAL", msg);
            MarathonIOS_PerfLogEvent("THERMAL", msg);
        }
        return;
    }

    // 2. Non-thrashing GPU-headroom step-down:
    // IMPORTANT: Changing CAMetalLayer.drawableSize mid-gameplay triggers Sonic '06's full shader reload
    // (92 .fx/.fxo files -> ~500-800ms freeze + swapchain recreation). Therefore NEVER step down on brief
    // 2-4s GPU spikes or notifications at Nominal/Fair thermal — require genuine sustained overload or Serious+ heat!
    const bool validSample = (avgPlumeGpuMs > 0.1 && baseFps > 5.0);
    bool highGpuLoad = false;
    int neededSec = 8;
    float floorCap = 0.48f;
    float stepDown = 0.10f;
    double coolRestoreGpuMs = 9.0;
    double coolRestoreMinFps = 58.0;

    switch (perfMode) {
        case MARATHON_IOS_PERF_NORMAL:
            if (s_is60HzLegacy) {
                // On 60Hz A13-A16 devices (16.67ms frame budget): step down proactively at >14.5ms before VBlank misses!
                highGpuLoad = validSample && (avgPlumeGpuMs > 14.5 && baseFps < 57.5);
                neededSec = 4;
                floorCap = 0.45f;
                stepDown = (effectiveNow > 0.85f) ? 0.15f : 0.10f;
                coolRestoreGpuMs = 8.5;
            } else {
                highGpuLoad = validSample && (avgPlumeGpuMs > 16.2 && baseFps < 57.0);
                neededSec = 6;
                floorCap = 0.50f;
                stepDown = (effectiveNow > 0.88f) ? 0.15f : 0.10f;
                coolRestoreGpuMs = 9.5;
            }
            break;
        case MARATHON_IOS_PERF_ECO:
            highGpuLoad = validSample && ((thermal >= 1 && avgPlumeGpuMs > 12.0) ||
                          (avgPlumeGpuMs > (s_is60HzLegacy ? 13.0 : 14.0) && baseFps < 57.0));
            neededSec = s_is60HzLegacy ? 5 : 8;
            floorCap = 0.45f;
            stepDown = 0.08f;
            coolRestoreGpuMs = 7.0;
            break;
        case MARATHON_IOS_PERF_BOOST:
            highGpuLoad = validSample && (avgPlumeGpuMs > 16.0 && baseFps < 57.0);
            neededSec = 6;
            floorCap = 0.48f;
            stepDown = (effectiveNow > 0.88f) ? 0.15f : 0.08f;
            coolRestoreGpuMs = 8.5;
            break;
        case MARATHON_IOS_PERF_ULTRA:
            // Ultra (120 FPS HD = 60Hz sim + 2x MetalFX FrameGen @ 85% Retina / 100% internal):
            // True 1.0x game & cutscene speed; steps down gently (0.85 -> 0.75 -> 0.65 -> 0.55 -> 0.48) ONLY on sustained GPU overload!
            highGpuLoad = validSample && (avgPlumeGpuMs > 16.2 && baseFps < 57.0);
            neededSec = 6;
            floorCap = 0.48f;
            stepDown = (effectiveNow > 0.88f) ? 0.15f : 0.10f;
            coolRestoreGpuMs = 9.0;
            coolRestoreMinFps = 58.0;
            break;
        case MARATHON_IOS_PERF_ADVANCED:
        default:
            // Advanced mode (with ThermalScaling=Auto) respects user's chosen resolution cleanly during normal
            // gameplay and brief spikes, stepping down ONLY on Serious+ thermal pressure (th >= 2) OR sustained
            // GPU overload (e.g. A18 Pro PMU silent GPU clock step-down at th=0 where GPU > 16.5ms & baseFPS < 57
            // for 6s!). Stepping 1.00 -> 0.85 (-28% pixels) restores locked 60/120 FPS in a SINGLE resize!
            // Users who want zero automatic scaling can set ThermalScaling=Off or UnrestrictedThermal=On.
            highGpuLoad = validSample &&
                ((thermal >= 2 && (avgPlumeGpuMs > 15.8 || baseFps < 55.0)) ||
                 (avgPlumeGpuMs > 16.5 && baseFps < 57.0));
            neededSec = 6;
            floorCap = 0.55f;
            stepDown = (effectiveNow > 0.88f) ? 0.15f : 0.10f;
            coolRestoreGpuMs = 9.0;
            break;
    }

    if (highGpuLoad && effectiveNow > floorCap + 0.005f) {
        g_thermalCoolSinceSec.store(0.0, std::memory_order_relaxed);
        const int hotSec = g_thermalHighLoadSec.fetch_add(1, std::memory_order_relaxed) + 1;
        if (hotSec >= neededSec) {
            g_thermalHighLoadSec.store(0, std::memory_order_relaxed);
            const float nextCap = std::max(floorCap, effectiveNow - stepDown);
            if (nextCap < curCap - 0.005f) {
                g_thermalScaleCap.store(nextCap, std::memory_order_release);
                char msg[208];
                std::snprintf(msg, sizeof(msg),
                              "ThermalGuardian[m=%d]: proactive step-down %.2f -> %.2f (th=%d gpu=%.1fms baseFPS=%.1f)",
                              perfMode, effectiveNow, nextCap, thermal, avgPlumeGpuMs, baseFps);
                MarathonIOS_LogLine("THERMAL", msg);
                MarathonIOS_PerfLogEvent("THERMAL", msg);
            }
        }
        return;
    }

    // Gentle -1 decay instead of hard reset to 0 so a single fluctuating 57 FPS second doesn't stall recovery!
    const int curHotSec = g_thermalHighLoadSec.load(std::memory_order_relaxed);
    if (curHotSec > 0) {
        g_thermalHighLoadSec.store(curHotSec - 1, std::memory_order_relaxed);
    }

    // 3. Long 60-second cool hysteresis step-up only when device is cool (th==0) with wide GPU margin (prevents ping-pong resizes!)
    const float targetCeil = std::min(userScale, hardCeil);
    const bool allowStepUpThermal = (thermal == 0);
    const bool hasCoolHeadroom = validSample && allowStepUpThermal &&
                                 (avgPlumeGpuMs < coolRestoreGpuMs) && (baseFps >= coolRestoreMinFps);
    if (curCap < targetCeil - 0.005f && hasCoolHeadroom) {
        double coolSince = g_thermalCoolSinceSec.load(std::memory_order_relaxed);
        if (coolSince <= 0.0) {
            g_thermalCoolSinceSec.store(nowSec, std::memory_order_relaxed);
        } else if ((nowSec - coolSince) >= 60.0) {
            g_thermalCoolSinceSec.store(0.0, std::memory_order_relaxed);
            const float nextCap = std::min(hardCeil, curCap + 0.08f);
            g_thermalScaleCap.store(nextCap, std::memory_order_release);
            char msg[208];
            std::snprintf(msg, sizeof(msg),
                          "ThermalGuardian[m=%d]: headroom restored (th=%d gpu=%.1fms) -> stepping outputScale cap %.2f -> %.2f",
                          perfMode, thermal, avgPlumeGpuMs, curCap, nextCap);
            MarathonIOS_LogLine("THERMAL", msg);
            MarathonIOS_PerfLogEvent("THERMAL", msg);
        }
    } else if (!validSample || avgPlumeGpuMs > (coolRestoreGpuMs + 2.0) || thermal >= 1) {
        g_thermalCoolSinceSec.store(0.0, std::memory_order_relaxed);
    }
}

static void ComputeModTierScaleCaps(int tier, bool gpuIsFree, float& outCap, float& resCap, float& outMinResFloor) {
    // ZERO-FLASH STABLE SWAPCHAIN POLICY:
    // NEVER dynamically resize CAMetalLayer.drawableSize during ModPerf Tier shifts (0 <-> 1..4 or stage exit)!
    // Keep outCap strictly locked at 1.00f so CoreAnimation never discards in-flight drawables or flashes black;
    // express all ModPerf resolution scaling strictly on the internal render resolution (resCap), upscaled
    // seamlessly by MetalFX Spatial into the stable output drawable.
    static constexpr float kModTierResCaps[5] = { 1.00f, 0.72f, 0.60f, 0.52f, 0.46f };
    const int clampedTier = std::clamp(tier, 0, 4);
    outCap = 1.00f;
    resCap = kModTierResCaps[clampedTier];
    outMinResFloor = 0.50f;
    if (clampedTier <= 0) {
        return;
    }

    const float userOut = std::clamp(MarathonIOS_GetOutputResolutionScale(), 0.45f, 1.00f);
    const uint32_t curSwapH = g_perf.swapH.load(std::memory_order_relaxed);
    const float stableSwapH = (curSwapH >= 240u)
        ? std::clamp(static_cast<float>(curSwapH), 360.0f, 3200.0f)
        : (1206.0f * userOut);

    // Target internal height per tier (600p when CPU-bound with GPU headroom, 540p for Tiers 1..3,
    // 480p for GPU-bound Tier 4 Thermal/Overload Lock) mapped cleanly against the stable output drawable.
    float targetHeightPx = stableSwapH * resCap;
    float minHeightPx = 540.0f;
    if (gpuIsFree && clampedTier >= 2) {
        targetHeightPx = std::max(targetHeightPx, 600.0f);
        minHeightPx = 600.0f;
    } else if (clampedTier >= 4) {
        targetHeightPx = 480.0f;
        minHeightPx = 480.0f;
    } else if (clampedTier == 3) {
        targetHeightPx = 540.0f;
        minHeightPx = 540.0f;
    } else if (clampedTier == 2) {
        targetHeightPx = std::max(540.0f, std::min(stableSwapH * 0.62f, 600.0f));
        minHeightPx = 540.0f;
    } else {
        targetHeightPx = std::max(540.0f, stableSwapH * 0.72f);
        minHeightPx = 540.0f;
    }

    const float minResForFloor = (stableSwapH > 1.0f) ? std::clamp(minHeightPx / stableSwapH, 0.45f, 1.00f) : 0.85f;
    const float targetRes = (stableSwapH > 1.0f) ? std::clamp(targetHeightPx / stableSwapH, 0.45f, 1.00f) : resCap;
    outMinResFloor = minResForFloor;
    resCap = std::clamp(std::max(targetRes, minResForFloor), 0.45f, 1.00f);
}

// Isolated Mod Runtime Performance Controller (Phase 1 / Step A / Step B / Step C):
// Runs ONLY when MarathonIOS_IsModRuntimeActive() == true. Leaves vanilla UpdateThermalResolutionGuardian &
// vanilla AutoFG 100% untouched. Protects locked 60 baseFPS on heavy mods even when UnrestrictedThermal=ON:
//   - Immediate Smart FG2x Bypass: pauses FG2x in 1s (severe) or 2s (overload) to release ~200 MiB ring pool & UI pass.
//   - Proportional Single-Jump Dual DRS (Tiers 1..3 with 540p floor; Tier 4 Thermal/Overload Lock with zero shadow passes).
//   - Step C2.2 CPU-Bound GPU-Free Resolution Preservation: holds crisp 600p when GPU < 11.5ms && wf < 1.0ms.
//   - Thermal policy: th=0,1,2 NEVER cap resolution on heat alone; only th>=3 Critical enforces a safety ceiling when !unrestricted.
static void UpdateModRuntimePerfController(int thermal, double nowSec, double avgPlumeGpuMs, double avgWfMs,
                                           double baseFps, uint32_t avgDraws, uint32_t baseF,
                                           double estCpuMs, uint32_t avgShdwSkip) {
    if (g_mfxSuspended.load(std::memory_order_acquire)) {
        return;
    }

    const bool isLoading = g_lastFrameWasLoading.load(std::memory_order_acquire);
    const bool validSample = (baseF > 0u) && !isLoading && (avgDraws >= 150u) && (avgPlumeGpuMs > 0.1) && (baseFps > 5.0);
    const bool unrestrictedThermalNow = g_unrestrictedThermal.load(std::memory_order_acquire);
    const int fgWantedNow = g_frameGenMode.load(std::memory_order_acquire);
    const int thermalTierMode = GetEffectiveModThermalTierMode();
    const int modFgMode = GetEffectiveModFgMode();
    const int drawDistMode = GetEffectiveModDrawDistanceMode();

    const double baseCapFps = std::max(30.0, static_cast<double>(std::max(30, g_baseFpsLimit.load(std::memory_order_acquire))));
    const double frameBudgetMs = 1000.0 / baseCapFps;
    const double budgetScale = frameBudgetMs / (1000.0 / 60.0);
    const double gpuFreeEnterMs = 11.5 * budgetScale;
    const double gpuFreeExitMs = 14.0 * budgetScale;

    int curTier = std::clamp(g_modPerfTier.load(std::memory_order_acquire), 0, 4);
    bool gpuFreeNow = g_modGpuFreeMode.load(std::memory_order_acquire);

    if (thermalTierMode == 1) {
        if (curTier != 0) {
            curTier = 0;
            g_modPerfTier.store(0, std::memory_order_release);
        }
        g_modOutScaleCap.store(1.00f, std::memory_order_release);
        g_modRenderScaleCap.store(1.00f, std::memory_order_release);
        g_modRenderScaleFloor.store(0.50f, std::memory_order_release);
        g_modOverloadSec.store(0, std::memory_order_relaxed);
        g_modAntiCookSec.store(0, std::memory_order_relaxed);
        g_modHeadroomSec.store(0, std::memory_order_relaxed);
        if (gpuFreeNow) {
            gpuFreeNow = false;
            g_modGpuFreeMode.store(false, std::memory_order_release);
        }
        g_modGpuFreeSec.store(0, std::memory_order_relaxed);
        g_modGpuBusySec.store(0, std::memory_order_relaxed);
    } else {
        // Track hysteresis-hardened CPU-bound / GPU-free state so we never crush resolution to 480p when GPU has wide headroom!
        if (curTier < 2) {
            if (gpuFreeNow) {
                gpuFreeNow = false;
                g_modGpuFreeMode.store(false, std::memory_order_release);
            }
            g_modGpuFreeSec.store(0, std::memory_order_relaxed);
            g_modGpuBusySec.store(0, std::memory_order_relaxed);
        } else if (validSample) {
            if (!gpuFreeNow) {
                if (avgPlumeGpuMs < gpuFreeEnterMs && avgWfMs < 1.0) {
                    g_modGpuBusySec.store(0, std::memory_order_relaxed);
                    const int sec = g_modGpuFreeSec.fetch_add(1, std::memory_order_relaxed) + 1;
                    if (sec >= 3) {
                        g_modGpuFreeSec.store(0, std::memory_order_relaxed);
                        gpuFreeNow = true;
                        g_modGpuFreeMode.store(true, std::memory_order_release);
                        char msg[192];
                        std::snprintf(msg, sizeof(msg),
                                      "ModPerf: CPU-bound with GPU headroom (gpu=%.1fms wf=%.1fms tier=%d) -> preserving 600p resolution",
                                      avgPlumeGpuMs, avgWfMs, curTier);
                        MarathonIOS_LogLine("THERMAL", msg);
                        MarathonIOS_PerfLogEvent("MODPERF", msg);
                    }
                } else {
                    g_modGpuFreeSec.store(0, std::memory_order_relaxed);
                }
            } else {
                if (avgPlumeGpuMs > gpuFreeExitMs || avgWfMs > 2.0) {
                    g_modGpuFreeSec.store(0, std::memory_order_relaxed);
                    const int sec = g_modGpuBusySec.fetch_add(1, std::memory_order_relaxed) + 1;
                    if (sec >= 2) {
                        g_modGpuBusySec.store(0, std::memory_order_relaxed);
                        gpuFreeNow = false;
                        g_modGpuFreeMode.store(false, std::memory_order_release);
                        char msg[192];
                        std::snprintf(msg, sizeof(msg),
                                      "ModPerf: GPU load returned (gpu=%.1fms wf=%.1fms tier=%d) -> re-enabling tier resolution floor",
                                      avgPlumeGpuMs, avgWfMs, curTier);
                        MarathonIOS_LogLine("THERMAL", msg);
                        MarathonIOS_PerfLogEvent("MODPERF", msg);
                    }
                } else {
                    g_modGpuBusySec.store(0, std::memory_order_relaxed);
                }
            }
        }

        // 1. Proportional Single-Jump Dual DRS + Tier 4 Thermal/Overload Lock (scaled dynamically to baseCapFps!)
        const int minThermalTier = (!unrestrictedThermalNow && thermal >= 3) ? 2 : 0;
        if (curTier < minThermalTier) {
            const int prevTier = curTier;
            curTier = minThermalTier;
            float outCap = 1.00f, resCap = 1.00f, resFloor = 0.50f;
            ComputeModTierScaleCaps(curTier, gpuFreeNow, outCap, resCap, resFloor);
            g_modPerfTier.store(curTier, std::memory_order_release);
            g_modOutScaleCap.store(outCap, std::memory_order_release);
            g_modRenderScaleCap.store(resCap, std::memory_order_release);
            g_modRenderScaleFloor.store(resFloor, std::memory_order_release);
            g_modOverloadSec.store(0, std::memory_order_relaxed);
            g_modAntiCookSec.store(0, std::memory_order_relaxed);
            g_modHeadroomSec.store(0, std::memory_order_relaxed);
            g_modLastTierChangeSec.store(nowSec, std::memory_order_relaxed);
            char msg[208];
            std::snprintf(msg, sizeof(msg),
                          "ModPerf: critical thermal (th=%d) -> Tier %d->%d (outCap=%.2f resCap=%.2f gpu=%.1fms)",
                          thermal, prevTier, curTier, outCap, resCap, avgPlumeGpuMs);
            MarathonIOS_LogLine("THERMAL", msg);
            MarathonIOS_PerfLogEvent("MODPERF", msg);
        } else {
            const double lastChangeSec = g_modLastTierChangeSec.load(std::memory_order_relaxed);
            const bool inSettleGrace = (lastChangeSec > 0.0) && ((nowSec - lastChangeSec) < 2.0);
            const uint32_t totalSubmittedDraws = avgDraws + avgShdwSkip;
            const bool lightModHeadroom = (avgPlumeGpuMs < gpuFreeEnterMs) && (baseFps >= baseCapFps * 0.98) && (thermal <= 1);
            const bool gpuOverload = (avgPlumeGpuMs > frameBudgetMs * 0.936) && (baseFps < baseCapFps * 0.958);
            const bool cpuDrawOverload = (avgDraws > 7500u) && (baseFps < baseCapFps * 0.90);
            const bool tier4Overload = (curTier == 3) && ((baseFps < baseCapFps * 0.933) || (avgPlumeGpuMs > frameBudgetMs * 0.96));
            // Step I2: Proactive anti-cook escalation prevents burning Apple Silicon's ~50s GPU power envelope
            // at Tier 2/3 while preserving full fidelity on light mods & fast devices (lightModHeadroom never escalates).
            const bool proactiveTier3 = !lightModHeadroom && (curTier < 3) &&
                (totalSubmittedDraws > 8500u) && ((avgPlumeGpuMs > frameBudgetMs * 0.84) || (baseFps < baseCapFps * 0.958));
            const bool proactiveTier4 = !lightModHeadroom && (curTier == 3) &&
                ((avgPlumeGpuMs > frameBudgetMs * 0.89) || (baseFps < baseCapFps * 0.95));
            if (!inSettleGrace && validSample && curTier == 3 && tier4Overload) {
                g_modHeadroomSec.store(0, std::memory_order_relaxed);
                g_modAntiCookSec.store(0, std::memory_order_relaxed);
                const int sec = g_modOverloadSec.fetch_add(1, std::memory_order_relaxed) + 1;
                if (sec >= 2) {
                    const int prevTier = curTier;
                    curTier = 4;
                    float outCap = 1.00f, resCap = 1.00f, resFloor = 0.50f;
                    ComputeModTierScaleCaps(curTier, gpuFreeNow, outCap, resCap, resFloor);
                    g_modPerfTier.store(curTier, std::memory_order_release);
                    g_modOutScaleCap.store(outCap, std::memory_order_release);
                    g_modRenderScaleCap.store(resCap, std::memory_order_release);
                    g_modRenderScaleFloor.store(resFloor, std::memory_order_release);
                    g_modOverloadSec.store(0, std::memory_order_relaxed);
                    g_modAntiCookSec.store(0, std::memory_order_relaxed);
                    g_modHeadroomSec.store(0, std::memory_order_relaxed);
                    g_modLastTierChangeSec.store(nowSec, std::memory_order_relaxed);
                    char msg[208];
                    std::snprintf(msg, sizeof(msg),
                                  "ModPerf: thermal/overload lock Tier %d->%d (gpu=%.1fms baseFPS=%.1f drw=%u outCap=%.2f resCap=%.2f gpuFree=%d)",
                                  prevTier, curTier, avgPlumeGpuMs, baseFps, avgDraws,
                                  outCap, resCap, gpuFreeNow ? 1 : 0);
                    MarathonIOS_LogLine("THERMAL", msg);
                    MarathonIOS_PerfLogEvent("MODPERF", msg);
                }
            } else if (!inSettleGrace && validSample && curTier < 3 && (gpuOverload || cpuDrawOverload)) {
                g_modHeadroomSec.store(0, std::memory_order_relaxed);
                g_modAntiCookSec.store(0, std::memory_order_relaxed);
                const bool severeLoad = (avgPlumeGpuMs > 22.0 * budgetScale) || (avgDraws > 11000u && baseFps < baseCapFps * 0.75);
                const int sec = g_modOverloadSec.fetch_add(1, std::memory_order_relaxed) + 1;
                const int neededSec = severeLoad ? 1 : 2;
                if (sec >= neededSec) {
                    const double gpuOverloadRatio = avgPlumeGpuMs / (13.2 * budgetScale);
                    int ratioTier = 1;
                    if (gpuOverloadRatio > 2.40) {
                        ratioTier = 3;
                    } else if (gpuOverloadRatio > 1.55) {
                        ratioTier = 2;
                    }
                    const int targetTier = std::min(3, std::max(curTier + 1, ratioTier));
                    const int prevTier = curTier;
                    curTier = targetTier;
                    float outCap = 1.00f, resCap = 1.00f, resFloor = 0.50f;
                    ComputeModTierScaleCaps(curTier, gpuFreeNow, outCap, resCap, resFloor);
                    g_modPerfTier.store(curTier, std::memory_order_release);
                    g_modOutScaleCap.store(outCap, std::memory_order_release);
                    g_modRenderScaleCap.store(resCap, std::memory_order_release);
                    g_modRenderScaleFloor.store(resFloor, std::memory_order_release);
                    g_modOverloadSec.store(0, std::memory_order_relaxed);
                    g_modAntiCookSec.store(0, std::memory_order_relaxed);
                    g_modHeadroomSec.store(0, std::memory_order_relaxed);
                    g_modLastTierChangeSec.store(nowSec, std::memory_order_relaxed);
                    char msg[208];
                    std::snprintf(msg, sizeof(msg),
                                  "ModPerf: single-jump Tier %d->%d (gpu=%.1fms ratio=%.2f baseFPS=%.1f drw=%u outCap=%.2f resCap=%.2f)",
                                  prevTier, curTier, avgPlumeGpuMs, gpuOverloadRatio, baseFps, avgDraws,
                                  outCap, resCap);
                    MarathonIOS_LogLine("THERMAL", msg);
                    MarathonIOS_PerfLogEvent("MODPERF", msg);
                }
            } else if (!inSettleGrace && validSample && (proactiveTier3 || proactiveTier4)) {
                g_modOverloadSec.store(0, std::memory_order_relaxed);
                g_modHeadroomSec.store(0, std::memory_order_relaxed);
                const int antiCookSec = g_modAntiCookSec.fetch_add(1, std::memory_order_relaxed) + 1;
                if (antiCookSec >= 3) {
                    const int prevTier = curTier;
                    curTier = proactiveTier4 ? 4 : 3;
                    float outCap = 1.00f, resCap = 1.00f, resFloor = 0.50f;
                    ComputeModTierScaleCaps(curTier, gpuFreeNow, outCap, resCap, resFloor);
                    g_modPerfTier.store(curTier, std::memory_order_release);
                    g_modOutScaleCap.store(outCap, std::memory_order_release);
                    g_modRenderScaleCap.store(resCap, std::memory_order_release);
                    g_modRenderScaleFloor.store(resFloor, std::memory_order_release);
                    g_modOverloadSec.store(0, std::memory_order_relaxed);
                    g_modAntiCookSec.store(0, std::memory_order_relaxed);
                    g_modHeadroomSec.store(0, std::memory_order_relaxed);
                    g_modLastTierChangeSec.store(nowSec, std::memory_order_relaxed);
                    char msg[208];
                    std::snprintf(msg, sizeof(msg),
                                  "ModPerf: proactive anti-cook Tier %d->%d (gpu=%.1fms baseFPS=%.1f drw=%u skipS=%u total=%u outCap=%.2f resCap=%.2f)",
                                  prevTier, curTier, avgPlumeGpuMs, baseFps, avgDraws, avgShdwSkip, totalSubmittedDraws,
                                  outCap, resCap);
                    MarathonIOS_LogLine("THERMAL", msg);
                    MarathonIOS_PerfLogEvent("MODPERF", msg);
                }
            } else {
                g_modOverloadSec.store(0, std::memory_order_relaxed);
                g_modAntiCookSec.store(0, std::memory_order_relaxed);
                const bool hasStepUpHeadroom = (curTier >= 4)
                    ? ((avgPlumeGpuMs < 10.5 * budgetScale) && (baseFps >= baseCapFps * 0.98))
                    : ((avgPlumeGpuMs < 8.5 * budgetScale) && (avgDraws < 6500u) && (baseFps >= baseCapFps * 0.98));
                const double resetGpuMs = (curTier >= 4) ? (12.0 * budgetScale) : (10.5 * budgetScale);
                if (!inSettleGrace && curTier > minThermalTier && validSample && hasStepUpHeadroom) {
                    const int sec = g_modHeadroomSec.fetch_add(1, std::memory_order_relaxed) + 1;
                    if (sec >= 30) {
                        const int prevTier = curTier;
                        curTier = std::max(minThermalTier, curTier - 1);
                        if (curTier < 2) {
                            gpuFreeNow = false;
                            g_modGpuFreeMode.store(false, std::memory_order_release);
                        }
                        float outCap = 1.00f, resCap = 1.00f, resFloor = 0.50f;
                        ComputeModTierScaleCaps(curTier, gpuFreeNow, outCap, resCap, resFloor);
                        g_modPerfTier.store(curTier, std::memory_order_release);
                        g_modOutScaleCap.store(outCap, std::memory_order_release);
                        g_modRenderScaleCap.store(resCap, std::memory_order_release);
                        g_modRenderScaleFloor.store(resFloor, std::memory_order_release);
                        g_modHeadroomSec.store(0, std::memory_order_relaxed);
                        g_modAntiCookSec.store(0, std::memory_order_relaxed);
                        g_modLastTierChangeSec.store(nowSec, std::memory_order_relaxed);
                        char msg[208];
                        std::snprintf(msg, sizeof(msg),
                                      "ModPerf: 30s headroom -> step-up Tier %d->%d (gpu=%.1fms baseFPS=%.1f outCap=%.2f resCap=%.2f)",
                                      prevTier, curTier, avgPlumeGpuMs, baseFps,
                                      outCap, resCap);
                        MarathonIOS_LogLine("THERMAL", msg);
                        MarathonIOS_PerfLogEvent("MODPERF", msg);
                    }
                } else if (!validSample || (avgPlumeGpuMs > resetGpuMs) || (baseFps < baseCapFps * 0.958)) {
                    g_modHeadroomSec.store(0, std::memory_order_relaxed);
                }
            }
        }

        // Keep 600p/540p/480p internal height floor synced if user switches OutputResolutionScale or swapchain settles while at Tier > 0
        if (curTier > 0) {
            float outCap = 1.00f, resCap = 1.00f, resFloor = 0.50f;
            ComputeModTierScaleCaps(curTier, gpuFreeNow, outCap, resCap, resFloor);
            g_modOutScaleCap.store(outCap, std::memory_order_release);
            g_modRenderScaleCap.store(resCap, std::memory_order_release);
            g_modRenderScaleFloor.store(resFloor, std::memory_order_release);
        }
    }

    // 2. Multi-FPS Smart FG2x Guardrail + Seamless 6s Headroom Auto-Recovery (respects Custom ModFgOverride!)
    if (fgWantedNow != MARATHON_IOS_FG_OFF) {
        if (modFgMode == 2) {
            const bool wasPaused = g_fgAutoPaused.exchange(true, std::memory_order_acq_rel);
            g_fgRuntimeActive.store(false, std::memory_order_release);
            g_modFgOverloadSec.store(0, std::memory_order_relaxed);
            g_modFgHeadroomSec.store(0, std::memory_order_relaxed);
            if (!wasPaused) {
                {
                    std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
                    FlushPacerQueueLocked();
                }
                g_mfx.pacerCv.notify_all();
                MarathonIOS_NotifyFrameGenChanged();
            }
        } else if (modFgMode == 1) {
            g_modFgOverloadSec.store(0, std::memory_order_relaxed);
            g_modFgHeadroomSec.store(0, std::memory_order_relaxed);
            const bool wasPaused = g_fgAutoPaused.exchange(false, std::memory_order_acq_rel);
            if (wasPaused && !MarathonIOS_IsLowPowerModeEnabled()) {
                g_fgRuntimeActive.store(true, std::memory_order_release);
                os_unfair_lock_lock(&g_mfx.lock);
                g_mfx.forceResetNext = true;
                g_mfx.hasHistory = false;
                g_mfx.loggedActiveMode = false;
                os_unfair_lock_unlock(&g_mfx.lock);
                MarathonIOS_NotifyFrameGenChanged();
            }
        } else {
            const bool isAutoPaused = g_fgAutoPaused.load(std::memory_order_acquire);
            if (!isAutoPaused) {
                if (baseF > 0u && !isLoading && avgDraws >= 150u) {
                    const bool severeFgOverload = (avgPlumeGpuMs > 22.0 * budgetScale) || (avgDraws > 9500u);
                    const bool normalFgOverload = (avgPlumeGpuMs > 15.5 * budgetScale) || (baseFps < baseCapFps * 0.917);
                    if (severeFgOverload || normalFgOverload) {
                        const int sec = g_modFgOverloadSec.fetch_add(1, std::memory_order_relaxed) + 1;
                        const int neededSec = severeFgOverload ? 1 : 2;
                        if (sec >= neededSec) {
                            g_modFgOverloadSec.store(0, std::memory_order_relaxed);
                            g_modFgHeadroomSec.store(0, std::memory_order_relaxed);
                            g_fgAutoPaused.store(true, std::memory_order_release);
                            g_fgRuntimeActive.store(false, std::memory_order_release);
                            {
                                std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
                                FlushPacerQueueLocked();
                            }
                            g_mfx.pacerCv.notify_all();
                            MarathonIOS_NotifyFrameGenChanged();
                            char msg[208];
                            std::snprintf(msg, sizeof(msg),
                                          "ModPerf: auto-paused FG2x to protect %.0f baseFPS (gpu=%.1fms baseFPS=%.1f drw=%u tier=%d)",
                                          baseCapFps, avgPlumeGpuMs, baseFps, avgDraws, curTier);
                            MarathonIOS_LogLine("THERMAL", msg);
                            MarathonIOS_PerfLogEvent("AUTOFG", msg);
                        }
                    } else {
                        g_modFgOverloadSec.store(0, std::memory_order_relaxed);
                    }
                } else {
                    g_modFgOverloadSec.store(0, std::memory_order_relaxed);
                }
            } else {
                // Seamless 6s headroom auto-recovery whenever GPU+2ms and realCpu fit comfortably inside 78% of frameBudgetMs
                const bool fgRecoverable = (avgPlumeGpuMs + 2.0 < frameBudgetMs * 0.78) && (estCpuMs < frameBudgetMs * 0.78) && (thermal <= 1);
                const bool fgHeadroom = validSample && fgRecoverable &&
                                        !g_reactiveNativeActive.load(std::memory_order_acquire) &&
                                        !MarathonIOS_IsLowPowerModeEnabled();
                if (fgHeadroom) {
                    const int fgOkSec = g_modFgHeadroomSec.fetch_add(1, std::memory_order_relaxed) + 1;
                    if (fgOkSec >= 6) {
                        g_modFgHeadroomSec.store(0, std::memory_order_relaxed);
                        g_modFgOverloadSec.store(0, std::memory_order_relaxed);
                        g_reactiveDirectProMotionSynced.store(false, std::memory_order_release);
                        g_fgAutoPaused.store(false, std::memory_order_release);
                        g_fgRuntimeActive.store(true, std::memory_order_release);
                        os_unfair_lock_lock(&g_mfx.lock);
                        g_mfx.forceResetNext = true;
                        g_mfx.hasHistory = false;
                        g_mfx.loggedActiveMode = false;
                        os_unfair_lock_unlock(&g_mfx.lock);
                        MarathonIOS_NotifyFrameGenChanged();
                        char msg[224];
                        std::snprintf(msg, sizeof(msg),
                                      "ModPerf: auto-resumed FG2x (6s headroom, gpu=%.1fms realCpu=%.1fms baseFPS=%.1f tier=%d)",
                                      avgPlumeGpuMs, estCpuMs, baseFps, curTier);
                        MarathonIOS_LogLine("THERMAL", msg);
                        MarathonIOS_PerfLogEvent("AUTOFG", msg);
                    }
                } else {
                    g_modFgHeadroomSec.store(0, std::memory_order_relaxed);
                }
            }
        }
    }

    // 3. Universal Dynamic Mod Draw-Distance Budget Controller (Step E2 + F3 + I3 + Build 2 Custom override)
    const bool activeGameplay = MarathonIOS_IsModActiveGameplay();
    if (isLoading || !activeGameplay) {
        const int prevIdx = g_modFarLadderIdx.exchange(0, std::memory_order_acq_rel);
        g_modDynamicFarCap.store(0.0f, std::memory_order_release);
        g_modFarHeadroomSec.store(0, std::memory_order_relaxed);
        g_modFarEmergency5kSec.store(0, std::memory_order_relaxed);
        if (prevIdx != 0) {
            MarathonIOS_LogLine("MODCAM", "ModFar: reset to unlimited (loading/menu)");
            MarathonIOS_PerfLogEvent("MODCAM", "ModFar: reset to unlimited (loading/menu)");
        }
    } else if (drawDistMode == 1) {
        g_modFarLadderIdx.store(0, std::memory_order_release);
        g_modDynamicFarCap.store(0.0f, std::memory_order_release);
        g_modFarHeadroomSec.store(0, std::memory_order_relaxed);
        g_modFarEmergency5kSec.store(0, std::memory_order_relaxed);
    } else if (drawDistMode >= 2 && drawDistMode <= 9) {
        const int fixedIdx = drawDistMode - 1;
        g_modFarLadderIdx.store(fixedIdx, std::memory_order_release);
        g_modDynamicFarCap.store(kModDynamicFarLadder[fixedIdx], std::memory_order_release);
        g_modFarHeadroomSec.store(0, std::memory_order_relaxed);
        g_modFarEmergency5kSec.store(0, std::memory_order_relaxed);
    } else if (validSample) {
        static constexpr int kNormalMaxFarIdx = 7;     // kModDynamicFarLadder[7] = 7000.0f (~70m)
        static constexpr int kEmergency5kFarIdx = 8;   // kModDynamicFarLadder[8] = 5000.0f (~50m emergency rung, 3s Tier 4 gate)
        const int curFarIdx = std::clamp(g_modFarLadderIdx.load(std::memory_order_acquire), 0, kEmergency5kFarIdx);
        const uint32_t totalSceneDraws = avgDraws + avgShdwSkip;
        const double cpuTightenMs = 15.0 * budgetScale;
        const bool cpuTighten = (estCpuMs > cpuTightenMs);
        const bool gpuTighten = (curTier >= 2) && (avgPlumeGpuMs > 14.5 * budgetScale) && (baseFps < baseCapFps * 0.958);
        const bool thermalTighten = (thermal >= 2) && ((estCpuMs > 13.5 * budgetScale) || (avgPlumeGpuMs > 14.0 * budgetScale));
        const bool normalTighten = cpuTighten || gpuTighten || thermalTighten;
        const bool emergency5kCond = (curFarIdx >= kNormalMaxFarIdx) && (curTier >= 4) && (avgPlumeGpuMs > 16.0 * budgetScale);
        bool emergency5kReady = false;
        if (emergency5kCond) {
            const int emSec = g_modFarEmergency5kSec.fetch_add(1, std::memory_order_relaxed) + 1;
            emergency5kReady = (emSec >= 3);
        } else {
            g_modFarEmergency5kSec.store(0, std::memory_order_relaxed);
        }

        const bool allowStepDown =
            (normalTighten && curFarIdx < kNormalMaxFarIdx) ||
            (emergency5kReady && curFarIdx < kEmergency5kFarIdx);
        if (allowStepDown) {
            g_modFarHeadroomSec.store(0, std::memory_order_relaxed);
            const int dropSteps = ((estCpuMs > 19.0 * budgetScale) || (avgPlumeGpuMs > 18.0 * budgetScale) || (totalSceneDraws > 10000u)) ? 2 : 1;
            const int nextFarIdx = (curFarIdx < kNormalMaxFarIdx)
                ? std::min(kNormalMaxFarIdx, curFarIdx + dropSteps)
                : kEmergency5kFarIdx;
            if (nextFarIdx != curFarIdx) {
                const float prevCap = kModDynamicFarLadder[curFarIdx];
                const float nextCap = kModDynamicFarLadder[nextFarIdx];
                g_modFarLadderIdx.store(nextFarIdx, std::memory_order_release);
                g_modDynamicFarCap.store(nextCap, std::memory_order_release);
                if (nextFarIdx >= kEmergency5kFarIdx) {
                    g_modFarEmergency5kSec.store(0, std::memory_order_relaxed);
                }
                char msg[224];
                std::snprintf(msg, sizeof(msg),
                              "ModFar: tighten %.0f->%.0f (rung %d->%d gpu=%.1fms realCpu=%.1fms baseFPS=%.1f drw=%u skipS=%u th=%d tier=%d)",
                              prevCap, nextCap, curFarIdx, nextFarIdx, avgPlumeGpuMs, estCpuMs, baseFps, avgDraws, avgShdwSkip, thermal, curTier);
                MarathonIOS_LogLine("MODCAM", msg);
                MarathonIOS_PerfLogEvent("MODCAM", msg);
            }
        } else {
            const bool canStepUp =
                (curFarIdx > 0) && (avgPlumeGpuMs < 12.5 * budgetScale) && (baseFps >= baseCapFps * 0.98) && (thermal <= 1);
            if (canStepUp) {
                const int sec = g_modFarHeadroomSec.fetch_add(1, std::memory_order_relaxed) + 1;
                if (sec >= 6) {
                    g_modFarHeadroomSec.store(0, std::memory_order_relaxed);
                    g_modFarEmergency5kSec.store(0, std::memory_order_relaxed);
                    const int nextFarIdx = std::max(0, curFarIdx - 1);
                    const float prevCap = kModDynamicFarLadder[curFarIdx];
                    const float nextCap = kModDynamicFarLadder[nextFarIdx];
                    g_modFarLadderIdx.store(nextFarIdx, std::memory_order_release);
                    g_modDynamicFarCap.store(nextCap, std::memory_order_release);
                    char msg[224];
                    std::snprintf(msg, sizeof(msg),
                                  "ModFar: 6s headroom -> restore %.0f->%.0f (rung %d->%d gpu=%.1fms realCpu=%.1fms baseFPS=%.1f th=%d)",
                                  prevCap, nextCap, curFarIdx, nextFarIdx, avgPlumeGpuMs, estCpuMs, baseFps, thermal);
                    MarathonIOS_LogLine("MODCAM", msg);
                    MarathonIOS_PerfLogEvent("MODCAM", msg);
                }
            } else {
                g_modFarHeadroomSec.store(0, std::memory_order_relaxed);
            }
        }
    }
}

// Mod-ONLY Reactive <48 (0.80 * baseCapFps) Backend=NATIVE Fallback with pixel-cost guard (NEVER runs on Vanilla mod=0!).
// - When !MarathonIOS_IsModRuntimeActive(), Vanilla stays 100% untouched on original UpdateThermalResolutionGuardian + AutoFG.
// - Inside Mod runtime ONLY: triggers after 3 consecutive 1Hz ticks of active 3D gameplay (avgDraws >= 150, !isLoading)
//   with baseFps < nativeDropFps unless spatial upscaling is actively saving significant GPU fillrate (spatialWorthKeeping).
// - Recovers cleanly once baseFps >= recoverFps && avgPlumeGpuMs < recoverGpuMs for 10 consecutive 1Hz ticks (or on stage transition).
static void UpdateReactiveNativeFallback(int thermal, double avgPlumeGpuMs, double baseFps, uint32_t avgDraws, uint32_t baseF) {
    if (!MarathonIOS_IsModRuntimeActive() || g_mfxSuspended.load(std::memory_order_acquire)) {
        return;
    }
    const bool isLoading = g_lastFrameWasLoading.load(std::memory_order_acquire);
    const bool validSample = (baseF > 0u) && !isLoading && (avgDraws >= 150u) && (avgPlumeGpuMs > 0.1) && (baseFps > 5.0);
    const bool unrestrictedThermalNow = g_unrestrictedThermal.load(std::memory_order_acquire);
    const int fgWantedNow = g_frameGenMode.load(std::memory_order_acquire);
    const bool reactiveNow = g_reactiveNativeActive.load(std::memory_order_acquire);

    const double baseCapFps = std::max(30.0, static_cast<double>(std::max(30, g_baseFpsLimit.load(std::memory_order_acquire))));
    const double frameBudgetMs = 1000.0 / baseCapFps;
    const double nativeDropFps = baseCapFps * 0.80;
    const double recoverFps = baseCapFps * 0.967;
    const double recoverGpuMs = frameBudgetMs * 0.87;
    const float curResScale = g_perf.resScale.load(std::memory_order_relaxed);
    const bool spatialWorthKeeping = (curResScale < 0.90f) && (avgPlumeGpuMs > frameBudgetMs * 0.85);

    if (!reactiveNow) {
        const bool below48 = validSample && (baseFps < nativeDropFps);
        if (below48 && !spatialWorthKeeping) {
            const int sec = g_reactiveNativeOverloadSec.fetch_add(1, std::memory_order_relaxed) + 1;
            if (sec >= 3) {
                g_reactiveNativeOverloadSec.store(0, std::memory_order_relaxed);
                g_reactiveNativeHeadroomSec.store(0, std::memory_order_relaxed);
                g_reactiveNativeActive.store(true, std::memory_order_release);
                if (fgWantedNow != MARATHON_IOS_FG_OFF && !g_fgAutoPaused.load(std::memory_order_acquire)) {
                    g_fgAutoPaused.store(true, std::memory_order_release);
                    g_fgRuntimeActive.store(false, std::memory_order_release);
                    {
                        std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
                        FlushPacerQueueLocked();
                    }
                    g_mfx.pacerCv.notify_all();
                }
                MarathonIOS_NotifyFrameGenChanged();
                char msg[224];
                std::snprintf(msg, sizeof(msg),
                              "ReactiveNative[MOD]: sustained <%.0f baseFPS (baseFPS=%.1f gpu=%.1fms drw=%u res=%.2f lpm=%d) -> switching to Backend=NATIVE",
                              nativeDropFps, baseFps, avgPlumeGpuMs, avgDraws, curResScale, MarathonIOS_IsLowPowerModeEnabled() ? 1 : 0);
                MarathonIOS_LogLine("THERMAL", msg);
                MarathonIOS_PerfLogEvent("NATIVE", msg);
            }
        } else {
            g_reactiveNativeOverloadSec.store(0, std::memory_order_relaxed);
        }
    } else {
        const bool thermalOk = (thermal < 3 || unrestrictedThermalNow);
        const bool hasRecoveryHeadroom = validSample && thermalOk &&
                                         (baseFps >= recoverFps) && (avgPlumeGpuMs < recoverGpuMs);
        if (hasRecoveryHeadroom) {
            const int sec = g_reactiveNativeHeadroomSec.fetch_add(1, std::memory_order_relaxed) + 1;
            if (sec >= 10) {
                g_reactiveNativeHeadroomSec.store(0, std::memory_order_relaxed);
                g_reactiveNativeOverloadSec.store(0, std::memory_order_relaxed);
                g_reactiveNativeActive.store(false, std::memory_order_release);
                g_reactiveDirectProMotionSynced.store(false, std::memory_order_release);
                if (fgWantedNow != MARATHON_IOS_FG_OFF && !MarathonIOS_IsLowPowerModeEnabled() && GetEffectiveModFgMode() != 2) {
                    g_fgAutoPaused.store(false, std::memory_order_release);
                    g_fgRuntimeActive.store(true, std::memory_order_release);
                }
                os_unfair_lock_lock(&g_mfx.lock);
                g_mfx.forceResetNext = true;
                g_mfx.hasHistory = false;
                g_mfx.loggedActiveMode = false;
                os_unfair_lock_unlock(&g_mfx.lock);
                MarathonIOS_NotifyFrameGenChanged();
                char msg[208];
                std::snprintf(msg, sizeof(msg),
                              "ReactiveNative[MOD]: 10s headroom restored (baseFPS=%.1f gpu=%.1fms) -> restoring upscaler/FG",
                              baseFps, avgPlumeGpuMs);
                MarathonIOS_LogLine("THERMAL", msg);
                MarathonIOS_PerfLogEvent("NATIVE", msg);
            }
        } else if (!validSample || (baseFps < baseCapFps * 0.94) || (avgPlumeGpuMs > frameBudgetMs * 0.93)) {
            g_reactiveNativeHeadroomSec.store(0, std::memory_order_relaxed);
        }
    }
}

bool MarathonIOS_IsReactiveNativeActive(void) {
    if (!MarathonIOS_IsModRuntimeActive()) return false;
    return g_reactiveNativeActive.load(std::memory_order_acquire);
}

int MarathonIOS_GetModPerfTier(void) {
    if (!MarathonIOS_IsModRuntimeActive()) return 0;
    if (GetEffectiveModThermalTierMode() == 1) return 0;
    return std::clamp(g_modPerfTier.load(std::memory_order_acquire), 0, 4);
}

float MarathonIOS_GetModOutScaleCap(void) {
    if (!MarathonIOS_IsModRuntimeActive()) return 1.00f;
    return std::clamp(g_modOutScaleCap.load(std::memory_order_acquire), 0.45f, 1.00f);
}

float MarathonIOS_GetModRenderScaleCap(void) {
    if (!MarathonIOS_IsModRuntimeActive()) return 1.00f;
    if (GetEffectiveModResolutionMode() == 1 || GetEffectiveModThermalTierMode() == 1) return 1.00f;
    return std::clamp(g_modRenderScaleCap.load(std::memory_order_acquire), 0.50f, 1.00f);
}

float MarathonIOS_GetModRenderScaleFloor(void) {
    if (!MarathonIOS_IsModRuntimeActive()) return 0.50f;
    if (GetEffectiveModResolutionMode() == 1 || GetEffectiveModThermalTierMode() == 1) return 0.50f;
    return std::clamp(g_modRenderScaleFloor.load(std::memory_order_acquire), 0.50f, 1.00f);
}

float MarathonIOS_GetModDynamicFarDistanceCap(void) {
    if (!MarathonIOS_IsModRuntimeActive()) return 0.0f;
    if (g_lastFrameWasLoading.load(std::memory_order_acquire) || !MarathonIOS_IsModActiveGameplay()) {
        return 0.0f;
    }
    const int drawMode = GetEffectiveModDrawDistanceMode();
    if (drawMode == 1) {
        return 0.0f;
    }
    if (drawMode >= 2 && drawMode <= 9) {
        return kModDynamicFarLadder[drawMode - 1];
    }
    const float cap = g_modDynamicFarCap.load(std::memory_order_acquire);
    return (cap > 0.0f) ? std::max(5000.0f, cap) : 0.0f;
}

bool MarathonIOS_SyncModLoadingOutScale(bool isLoading) {
    if (!MarathonIOS_IsModRuntimeActive()) {
        const float prev = g_modLoadingOutScaleCap.exchange(1.00f, std::memory_order_acq_rel);
        return std::fabs(prev - 1.00f) > 0.005f;
    }
    if (!isLoading) {
        return false;
    }
    const bool keepUserPreset = (GetEffectiveModResolutionMode() == 1) ||
                                (GetEffectiveModThermalTierMode() == 1);
    const float desired = keepUserPreset ? 1.00f : 0.65f;
    const float prev = g_modLoadingOutScaleCap.exchange(desired, std::memory_order_acq_rel);
    return std::fabs(prev - desired) > 0.005f;
}

// Build 2: Advanced "Ottimizzazione Mod" C API setters & getters (100% no-op in Vanilla runtime!)
void MarathonIOS_SetModPerfControlMode(int mode) {
    g_modPerfControlMode.store(std::clamp(mode, 0, 1), std::memory_order_release);
}
int MarathonIOS_GetModPerfControlMode(void) {
    return g_modPerfControlMode.load(std::memory_order_acquire);
}
void MarathonIOS_SetModDrawDistanceOverride(int mode) {
    g_modDrawDistanceOverride.store(std::clamp(mode, 0, 9), std::memory_order_release);
}
int MarathonIOS_GetModDrawDistanceOverride(void) {
    return g_modDrawDistanceOverride.load(std::memory_order_acquire);
}
void MarathonIOS_SetModFrustumCullOverride(int mode) {
    g_modFrustumCullOverride.store(std::clamp(mode, 0, 1), std::memory_order_release);
}
int MarathonIOS_GetModFrustumCullOverride(void) {
    return g_modFrustumCullOverride.load(std::memory_order_acquire);
}
bool MarathonIOS_IsModFrustumCullEnabled(void) {
    if (!MarathonIOS_IsModRuntimeActive()) return false;
    if (IsModCustomModeActive() && g_modFrustumCullOverride.load(std::memory_order_acquire) == 1) {
        return false;
    }
    return true;
}
void MarathonIOS_SetModShadowOverride(int mode) {
    g_modShadowOverride.store(std::clamp(mode, 0, 3), std::memory_order_release);
}
int MarathonIOS_GetModShadowOverride(void) {
    return g_modShadowOverride.load(std::memory_order_acquire);
}
int MarathonIOS_GetEffectiveModShadowOverride(void) {
    return GetEffectiveModShadowMode();
}
void MarathonIOS_SetModResolutionOverride(int mode) {
    g_modResolutionOverride.store(std::clamp(mode, 0, 1), std::memory_order_release);
}
int MarathonIOS_GetModResolutionOverride(void) {
    return g_modResolutionOverride.load(std::memory_order_acquire);
}
int MarathonIOS_GetEffectiveModResolutionOverride(void) {
    return GetEffectiveModResolutionMode();
}
void MarathonIOS_SetModFgOverride(int mode) {
    const int clamped = std::clamp(mode, 0, 2);
    g_modFgOverride.store(clamped, std::memory_order_release);
    if (IsModCustomModeActive()) {
        if (clamped == 2) {
            g_fgAutoPaused.store(true, std::memory_order_release);
            g_fgRuntimeActive.store(false, std::memory_order_release);
            MarathonIOS_NotifyFrameGenChanged();
        } else if (clamped == 1 && g_frameGenMode.load(std::memory_order_acquire) != MARATHON_IOS_FG_OFF) {
            g_fgAutoPaused.store(false, std::memory_order_release);
            g_fgRuntimeActive.store(true, std::memory_order_release);
            MarathonIOS_NotifyFrameGenChanged();
        }
    }
}
int MarathonIOS_GetModFgOverride(void) {
    return g_modFgOverride.load(std::memory_order_acquire);
}
int MarathonIOS_GetEffectiveModFgOverride(void) {
    return GetEffectiveModFgMode();
}
void MarathonIOS_SetModThermalTierOverride(int mode) {
    g_modThermalTierOverride.store(std::clamp(mode, 0, 1), std::memory_order_release);
}
int MarathonIOS_GetModThermalTierOverride(void) {
    return g_modThermalTierOverride.load(std::memory_order_acquire);
}
int MarathonIOS_GetEffectiveModThermalTierOverride(void) {
    return GetEffectiveModThermalTierMode();
}

void MarathonIOS_ReportModCameraFarState(float appliedFar, float origFar, uint32_t overwriteCount, uint32_t shadowClampedCount) {
    if (!MarathonIOS_IsModRuntimeActive()) return;
    g_modCamAppliedFar.store((appliedFar > 0.0f && std::isfinite(appliedFar)) ? appliedFar : 0.0f, std::memory_order_relaxed);
    g_modCamOrigFar.store((origFar > 0.0f && std::isfinite(origFar)) ? origFar : 0.0f, std::memory_order_relaxed);
    g_modCamOverwriteCount.store(overwriteCount, std::memory_order_relaxed);
    g_modCamShadowClampedCount.store(shadowClampedCount, std::memory_order_relaxed);
}

void MarathonIOS_SetModCameraDiscoverySummary(const char* summary) {
    if (!MarathonIOS_IsModRuntimeActive()) return;
    os_unfair_lock_lock(&g_modCamSummaryLock);
    if (!summary || summary[0] == '\\0') {
        g_modCamDiscoverySummary[0] = '\\0';
    } else {
        std::snprintf(g_modCamDiscoverySummary, sizeof(g_modCamDiscoverySummary), "%s", summary);
    }
    os_unfair_lock_unlock(&g_modCamSummaryLock);
}

void MarathonIOS_GetModCameraDiscoverySummary(char* outBuf, size_t outBufSize) {
    if (!outBuf || outBufSize == 0) return;
    if (!MarathonIOS_IsModRuntimeActive()) {
        outBuf[0] = '\\0';
        return;
    }
    os_unfair_lock_lock(&g_modCamSummaryLock);
    std::snprintf(outBuf, outBufSize, "%s", g_modCamDiscoverySummary);
    os_unfair_lock_unlock(&g_modCamSummaryLock);
}

void MarathonIOS_RecordModRenderWorldFBO(const char* fboName) {
    if (!MarathonIOS_IsModRuntimeActive()) return;
    g_modFboLoadCount.fetch_add(1u, std::memory_order_relaxed);
    if (!fboName || fboName[0] == '\\0') return;
    os_unfair_lock_lock(&g_modFboSummaryLock);
    bool exists = false;
    for (uint32_t i = 0; i < g_modFboUniqueCount; ++i) {
        if (std::strncmp(g_modFboUniqueNames[i], fboName, sizeof(g_modFboUniqueNames[i]) - 1) == 0) {
            exists = true;
            break;
        }
    }
    if (!exists && g_modFboUniqueCount < 12u) {
        std::snprintf(g_modFboUniqueNames[g_modFboUniqueCount], sizeof(g_modFboUniqueNames[0]), "%s", fboName);
        ++g_modFboUniqueCount;
    }
    os_unfair_lock_unlock(&g_modFboSummaryLock);
}

void MarathonIOS_RecordModFurtherShadowHook(bool isShadowMap, uint32_t origScope) {
    if (!MarathonIOS_IsModRuntimeActive()) return;
    g_modShadowHookCalls.fetch_add(1u, std::memory_order_relaxed);
    if (isShadowMap) {
        g_modShadowOrigScope.store(origScope, std::memory_order_relaxed);
        g_modShadowLoadSkip.fetch_add(1u, std::memory_order_relaxed);
    }
}

void MarathonIOS_GetModFboDiscoverySummary(char* outBuf, size_t outBufSize) {
    if (!outBuf || outBufSize == 0) return;
    if (!MarathonIOS_IsModRuntimeActive()) {
        outBuf[0] = '\\0';
        return;
    }
    const uint32_t fboLoads = g_modFboLoadCount.load(std::memory_order_relaxed);
    const uint32_t hookCalls = g_modShadowHookCalls.load(std::memory_order_relaxed);
    const uint32_t shLoadSkip = g_modShadowLoadSkip.load(std::memory_order_relaxed);
    const uint32_t shOrig = g_modShadowOrigScope.load(std::memory_order_relaxed);

    os_unfair_lock_lock(&g_modFboSummaryLock);
    int n = std::snprintf(outBuf, outBufSize,
                          "loads=%u hooks=%u shLoad=%u shOrig=%u fbos=[",
                          fboLoads, hookCalls, shLoadSkip, shOrig);
    size_t pos = (n > 0) ? std::min<size_t>(static_cast<size_t>(n), outBufSize - 1) : 0u;
    for (uint32_t i = 0; i < g_modFboUniqueCount && pos + 2 < outBufSize; ++i) {
        int w = std::snprintf(outBuf + pos, outBufSize - pos, "%s%s", (i > 0u) ? "," : "", g_modFboUniqueNames[i]);
        if (w > 0) pos = std::min<size_t>(pos + static_cast<size_t>(w), outBufSize - 1);
    }
    if (pos + 1 < outBufSize) {
        outBuf[pos++] = ']';
        outBuf[pos] = '\\0';
    }
    os_unfair_lock_unlock(&g_modFboSummaryLock);
}

void MarathonIOS_SetModActiveGamePtr(void* pGame) {
    if (!MarathonIOS_IsModRuntimeActive()) {
        g_modActiveGamePtr.store(nullptr, std::memory_order_release);
        return;
    }
    g_modActiveGamePtr.store(pGame, std::memory_order_release);
}

void* MarathonIOS_GetModActiveGamePtr(void) {
    if (!MarathonIOS_IsModRuntimeActive()) return nullptr;
    return g_modActiveGamePtr.load(std::memory_order_acquire);
}

void MarathonIOS_NotifyReactiveDirectBlit(bool isLoading) {
    if (!MarathonIOS_IsModRuntimeActive()) return;
    g_lastFrameWasLoading.store(isLoading, std::memory_order_release);
    g_activeBackendCode.store(0, std::memory_order_relaxed);
    if (!g_reactiveDirectProMotionSynced.exchange(true, std::memory_order_acq_rel)) {
        MarathonIOS_NotifyFrameGenChanged();
    }
    // Never tear down the MetalFX pool while shaders/stage assets are actively loading!
    if (!isLoading && (g_mfx.ringResourcesReady || g_mfx.temporalResourcesReady || g_mfx.spatialResourcesReady)) {
        // Drain any active pacer presentation + wait for last pacer CB BEFORE clearing ring textures!
        DrainPacerInFlight(/*waitGpu=*/true);
        os_unfair_lock_lock(&g_mfx.lock);
        if (g_mfx.ringResourcesReady || g_mfx.temporalResourcesReady || g_mfx.spatialResourcesReady) {
            {
                std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
                FlushPacerQueueLocked();
            }
            g_mfx.pacerCv.notify_all();
#if MARATHON_HAS_METALFX_SDK
            g_mfx.temporalScaler = nil;
            g_mfx.spatialScaler = nil;
#endif
            g_mfx.frameInterpolator = nil;
            g_mfx.frameInterpolatorUsesScaler = false;
            g_mfx.modSpatialOutputTex = nil;
            g_mfx.modSpatialOutW = 0;
            g_mfx.modSpatialOutH = 0;
            g_mfx.spatialResourcesReady = false;
            g_mfx.colorInputTex = nil;
            g_mfx.depthFullTex = nil;
            g_mfx.motionTex = nil;
            g_mfx.luma4Ring[0] = nil;
            g_mfx.luma4Ring[1] = nil;
            g_mfx.luma8Ring[0] = nil;
            g_mfx.luma8Ring[1] = nil;
            g_mfx.flow8Tex = nil;
            for (uint32_t i = 0; i < MetalFXPipelineState::kRingSlots; ++i) {
                g_mfx.flow4Ring[i] = nil;
                g_mfx.depth4Ring[i] = nil;
                g_mfx.upscaledRing[i] = nil;
                g_mfx.uiRing[i] = nil;
                g_mfx.appleFiInterpRing[i] = nil;
                g_mfx.slotWritten[i] = false;
            }
            g_mfx.temporalResourcesReady = false;
            g_mfx.ringResourcesReady = false;
            g_mfx.hasHistory = false;
            g_mfx.forceResetNext = true;
            g_mfx.loggedActiveMode = false;
        }
        os_unfair_lock_unlock(&g_mfx.lock);
    }
}

void MarathonIOS_NotifyModDirectBlit(bool isLoading) {
    if (!MarathonIOS_IsModRuntimeActive()) return;
    MarathonIOS_NotifyReactiveDirectBlit(isLoading);
}

void MarathonIOS_NotifyModStageTransition(void) {
    if (!MarathonIOS_IsModRuntimeActive()) return;
    const int prevTier = g_modPerfTier.exchange(0, std::memory_order_acq_rel);
    g_modOutScaleCap.store(1.00f, std::memory_order_release);
    g_modRenderScaleCap.store(1.00f, std::memory_order_release);
    g_modRenderScaleFloor.store(0.50f, std::memory_order_release);
    g_modOverloadSec.store(0, std::memory_order_relaxed);
    g_modAntiCookSec.store(0, std::memory_order_relaxed);
    g_modHeadroomSec.store(0, std::memory_order_relaxed);
    g_modFgOverloadSec.store(0, std::memory_order_relaxed);
    g_modFgHeadroomSec.store(0, std::memory_order_relaxed);
    g_modLastTierChangeSec.store(0.0, std::memory_order_relaxed);
    g_modGpuFreeMode.store(false, std::memory_order_release);
    g_modGpuFreeSec.store(0, std::memory_order_relaxed);
    g_modGpuBusySec.store(0, std::memory_order_relaxed);
    g_reactiveNativeActive.store(false, std::memory_order_release);
    g_reactiveNativeOverloadSec.store(0, std::memory_order_relaxed);
    g_reactiveNativeHeadroomSec.store(0, std::memory_order_relaxed);
    g_reactiveDirectProMotionSynced.store(false, std::memory_order_release);
    g_modFarLadderIdx.store(0, std::memory_order_release);
    g_modDynamicFarCap.store(0.0f, std::memory_order_release);
    g_modFarHeadroomSec.store(0, std::memory_order_relaxed);
    g_modFarEmergency5kSec.store(0, std::memory_order_relaxed);
    g_modCamAppliedFar.store(0.0f, std::memory_order_relaxed);
    g_modCamOrigFar.store(0.0f, std::memory_order_relaxed);
    g_modCamOverwriteCount.store(0u, std::memory_order_relaxed);
    g_modCamShadowClampedCount.store(0u, std::memory_order_relaxed);
    g_modActiveGamePtr.store(nullptr, std::memory_order_release);
    g_modCullStageEpoch.fetch_add(1u, std::memory_order_acq_rel);
    {
        const uint32_t seq = g_modMainCamSeq.load(std::memory_order_relaxed);
        g_modMainCamSeq.store(seq + 1u, std::memory_order_release);
        g_modMainCamBuf.valid = 0u;
        g_modMainCamSeq.store(seq + 2u, std::memory_order_release);
    }
    os_unfair_lock_lock(&g_modCamSummaryLock);
    g_modCamDiscoverySummary[0] = '\\0';
    os_unfair_lock_unlock(&g_modCamSummaryLock);
    os_unfair_lock_lock(&g_modCullSummaryLock);
    g_modCullStatusSummary[0] = '\\0';
    os_unfair_lock_unlock(&g_modCullSummaryLock);

    // Always restore auto-paused FG2x on stage/hub transition unless user explicitly disabled FG on Mods
    const bool fgExplicitOff = (GetEffectiveModFgMode() == 2);
    const bool wasFgPaused = g_fgAutoPaused.exchange(fgExplicitOff, std::memory_order_acq_rel);
    if (wasFgPaused && !fgExplicitOff &&
        g_frameGenMode.load(std::memory_order_acquire) != MARATHON_IOS_FG_OFF &&
        !MarathonIOS_IsLowPowerModeEnabled()) {
        g_fgRuntimeActive.store(true, std::memory_order_release);
        os_unfair_lock_lock(&g_mfx.lock);
        g_mfx.forceResetNext = true;
        g_mfx.hasHistory = false;
        g_mfx.loggedActiveMode = false;
        os_unfair_lock_unlock(&g_mfx.lock);
        MarathonIOS_NotifyFrameGenChanged();
    }

    if (prevTier > 0 || (wasFgPaused && !fgExplicitOff)) {
        char msg[192];
        std::snprintf(msg, sizeof(msg),
                      "ModPerf: stage transition -> reset Tier %d->0 (full scale restored, fgResumed=%d)",
                      prevTier, (wasFgPaused && !fgExplicitOff) ? 1 : 0);
        MarathonIOS_LogLine("THERMAL", msg);
        MarathonIOS_PerfLogEvent("MODPERF", msg);
    }
}

void MarathonIOS_SetOutputResolutionScale(float scale) {
    const float clamped = std::clamp(scale, 0.45f, 1.00f);
    const float prev = g_outputResScale.exchange(clamped, std::memory_order_acq_rel);
    if (std::fabs(prev - clamped) > 0.005f) {
        g_thermalHighLoadSec.store(0, std::memory_order_relaxed);
        if (MarathonIOS_GetThermalState() == 0 || !g_thermalScalingEnabled.load(std::memory_order_acquire)) {
            g_thermalScaleCap.store(1.00f, std::memory_order_release);
            g_thermalCoolSinceSec.store(0.0, std::memory_order_relaxed);
        }
        char buf[96];
        std::snprintf(buf, sizeof(buf), "MetalFX OutputResolutionScale=%.2f", clamped);
        MarathonIOS_LogLine("METAL_INFO", buf);
        MarathonIOS_PerfLogEvent("CONFIG", buf);
    }
}

float MarathonIOS_GetOutputResolutionScale(void) {
    const float userScale = g_outputResScale.load(std::memory_order_acquire);
    float cap = g_thermalScaleCap.load(std::memory_order_acquire);
    // Route Low Power Mode cleanly to Eco's 0.50 output scale (RAM-only, never mutates config.toml!)
    if (MarathonIOS_IsLowPowerModeEnabled() && !g_unrestrictedThermal.load(std::memory_order_acquire)) {
        cap = std::min(cap, 0.50f);
    }
    // Apply the loading-screen-only 0.65 swapchain outScale cap in Mod Dynamic mode (never changes mid-gameplay!).
    if (MarathonIOS_IsModRuntimeActive()) {
        cap = std::min(cap, g_modLoadingOutScaleCap.load(std::memory_order_acquire));
    }
    return std::clamp(std::min(userScale, cap), 0.45f, 1.00f);
}

double MarathonIOS_GetEffectiveContentScale(double nativeScale) {
    if (nativeScale <= 0.0) nativeScale = 2.0;
    const double outScale = static_cast<double>(MarathonIOS_GetOutputResolutionScale());
    const double eff = nativeScale * std::clamp(outScale, 0.45, 1.00);
    return std::clamp(eff, 1.0, nativeScale);
}

void MarathonIOS_SetPerformanceMode(int mode) {
    if (mode < MARATHON_IOS_PERF_NORMAL || mode > MARATHON_IOS_PERF_ADVANCED) {
        mode = MARATHON_IOS_PERF_NORMAL;
    }
    const int prev = g_perfMode.exchange(mode, std::memory_order_acq_rel);
    // Reset adaptive thermal cap, reactive NATIVE & AutoFG state cleanly whenever switching modes
    g_thermalScaleCap.store(1.00f, std::memory_order_release);
    g_thermalHighLoadSec.store(0, std::memory_order_relaxed);
    g_thermalCoolSinceSec.store(0.0, std::memory_order_relaxed);
    g_fgAutoPaused.store(false, std::memory_order_release);
    g_fgOverloadSec.store(0, std::memory_order_relaxed);
    g_fgHeadroomSec.store(0, std::memory_order_relaxed);
    g_reactiveNativeActive.store(false, std::memory_order_release);
    g_reactiveNativeOverloadSec.store(0, std::memory_order_relaxed);
    g_reactiveNativeHeadroomSec.store(0, std::memory_order_relaxed);
    g_reactiveDirectProMotionSynced.store(false, std::memory_order_release);
    g_modPerfTier.store(0, std::memory_order_release);
    g_modOutScaleCap.store(1.00f, std::memory_order_release);
    g_modRenderScaleCap.store(1.00f, std::memory_order_release);
    g_modRenderScaleFloor.store(0.50f, std::memory_order_release);
    g_modOverloadSec.store(0, std::memory_order_relaxed);
    g_modHeadroomSec.store(0, std::memory_order_relaxed);
    g_modFgOverloadSec.store(0, std::memory_order_relaxed);
    g_modFgHeadroomSec.store(0, std::memory_order_relaxed);
    g_modLastTierChangeSec.store(0.0, std::memory_order_relaxed);
    g_modGpuFreeMode.store(false, std::memory_order_release);
    g_modGpuFreeSec.store(0, std::memory_order_relaxed);
    g_modGpuBusySec.store(0, std::memory_order_relaxed);
    if (prev != mode) {
        os_unfair_lock_lock(&g_mfx.lock);
        g_mfx.forceResetNext = true;
        g_mfx.hasHistory = false;
        g_mfx.loggedActiveMode = false;
        os_unfair_lock_unlock(&g_mfx.lock);
        {
            std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
            FlushPacerQueueLocked();
        }
        g_mfx.pacerCv.notify_all();
        static const char* kModeNames[5] = { "Normal", "Eco", "Boost", "Ultra", "Advanced" };
        char buf[128];
        std::snprintf(buf, sizeof(buf), "PerformanceMode=%s (%d)", kModeNames[mode], mode);
        MarathonIOS_LogLine("METAL_INFO", buf);
        MarathonIOS_PerfLogEvent("CONFIG", buf);
    }
}

int MarathonIOS_GetPerformanceMode(void) {
    return g_perfMode.load(std::memory_order_acquire);
}

void MarathonIOS_SetThermalScalingEnabled(bool enabled) {
    const bool prev = g_thermalScalingEnabled.exchange(enabled, std::memory_order_acq_rel);
    if (!enabled) {
        g_thermalScaleCap.store(1.00f, std::memory_order_release);
        g_thermalHighLoadSec.store(0, std::memory_order_relaxed);
        g_thermalCoolSinceSec.store(0.0, std::memory_order_relaxed);
    }
    if (prev != enabled) {
        char buf[96];
        std::snprintf(buf, sizeof(buf), "ThermalScaling=%s", enabled ? "Auto" : "Off");
        MarathonIOS_LogLine("METAL_INFO", buf);
        MarathonIOS_PerfLogEvent("CONFIG", buf);
    }
}

bool MarathonIOS_GetThermalScalingEnabled(void) {
    return g_thermalScalingEnabled.load(std::memory_order_acquire);
}

void MarathonIOS_SetUnrestrictedThermalEnabled(bool enabled) {
    const bool prev = g_unrestrictedThermal.exchange(enabled, std::memory_order_acq_rel);
    if (enabled) {
        g_thermalScaleCap.store(1.00f, std::memory_order_release);
        g_thermalHighLoadSec.store(0, std::memory_order_relaxed);
        g_thermalCoolSinceSec.store(0.0, std::memory_order_relaxed);
        g_reactiveNativeActive.store(false, std::memory_order_release);
        g_reactiveNativeOverloadSec.store(0, std::memory_order_relaxed);
        g_reactiveNativeHeadroomSec.store(0, std::memory_order_relaxed);
        g_reactiveDirectProMotionSynced.store(false, std::memory_order_release);
        const bool wasAutoPaused = g_fgAutoPaused.exchange(false, std::memory_order_acq_rel);
        g_fgOverloadSec.store(0, std::memory_order_relaxed);
        g_fgHeadroomSec.store(0, std::memory_order_relaxed);
        if (wasAutoPaused && g_frameGenMode.load(std::memory_order_acquire) != MARATHON_IOS_FG_OFF) {
            g_fgRuntimeActive.store(true, std::memory_order_release);
            os_unfair_lock_lock(&g_mfx.lock);
            g_mfx.forceResetNext = true;
            g_mfx.hasHistory = false;
            g_mfx.loggedActiveMode = false;
            os_unfair_lock_unlock(&g_mfx.lock);
        }
    }
    if (prev != enabled) {
        MarathonIOS_NotifyFrameGenChanged();
        char buf[128];
        std::snprintf(buf, sizeof(buf), "UnrestrictedThermal=%s (EXPERIMENTAL)", enabled ? "ON" : "OFF");
        MarathonIOS_LogLine("THERMAL", buf);
        MarathonIOS_PerfLogEvent("CONFIG", buf);
    }
}

bool MarathonIOS_GetUnrestrictedThermalEnabled(void) {
    return g_unrestrictedThermal.load(std::memory_order_acquire);
}

bool MarathonIOS_IsMetalFXActive(void) {
    if (g_mfxSuspended.load(std::memory_order_acquire)) return false;
    return g_upscaleMode.load(std::memory_order_acquire) != MARATHON_IOS_MFX_OFF ||
           g_frameGenMode.load(std::memory_order_acquire) != MARATHON_IOS_FG_OFF ||
           MarathonIOS_P2IsDedicatedSplitActive();
}

bool MarathonIOS_NeedsSeparateUiOverlay(void) {
    if (g_mfxSuspended.load(std::memory_order_acquire)) return false;
    if (MarathonIOS_P2IsDedicatedSplitActive()) return true;
    // Skip separate UI overlay pass when Mod-only reactive Backend=NATIVE direct blit is active.
    if (MarathonIOS_IsReactiveNativeActive()) return false;
    // Separate premultiplied UI render pass is ONLY needed when Temporal upscaling or active 2x FrameGen runs.
    const bool fgNeedsUi = (g_frameGenMode.load(std::memory_order_acquire) != MARATHON_IOS_FG_OFF) &&
                           !MarathonIOS_IsLowPowerModeEnabled() &&
                           !g_fgAutoPaused.load(std::memory_order_acquire);
    const bool temporalNeedsUi = (g_upscaleMode.load(std::memory_order_acquire) == MARATHON_IOS_MFX_TEMPORAL);
    return temporalNeedsUi || fgNeedsUi;
}

bool MarathonIOS_ShouldUseCpuBasePacer(bool vsyncEnabled) {
    (void)vsyncEnabled;
    // Always pace guest simulation cleanly at 60 FPS BEFORE CheckSwapChain() on BOTH 60Hz and 120Hz displays!
    // Sleeping before nextDrawable() keeps ZERO drawables checked out during the ~11-13ms idle budget,
    // preventing CAImageQueue triple-buffer saturation & 40 FPS VBlank stalling on 60Hz OLED devices.
    return true;
}

bool MarathonIOS_MetalFXOwnsPresentation(void) {
    if (g_mfxSuspended.load(std::memory_order_acquire)) return false;
    // Single-owner deferred presentation is ONLY used when 2x Frame Generation is actively running
    // (so RunMetalFXPacerThread exclusively owns the 3-drawable pool). When FG=Off, LPM=1, or Mod reactive NATIVE,
    // use clean PlumeDirect + Apple-recommended addScheduledHandler([drawable present])!
    return (g_frameGenMode.load(std::memory_order_acquire) != MARATHON_IOS_FG_OFF) &&
           !g_fgAutoPaused.load(std::memory_order_acquire) &&
           !MarathonIOS_IsReactiveNativeActive() &&
           !MarathonIOS_IsLowPowerModeEnabled();
}

bool MarathonIOS_IsFrameGenSupported(void) {
    return g_fgSupported.load(std::memory_order_acquire);
}

bool MarathonIOS_IsFrameGenRuntimeActive(void) {
    return g_fgRuntimeActive.load(std::memory_order_acquire);
}

const char* MarathonIOS_GetActiveBackendTag(void) {
    switch (g_activeBackendCode.load(std::memory_order_relaxed)) {
        case 1: return "MFX-S";
        case 2: return "MFX-T";
        case 3: return "MFX-T+FG";
        case 4: return "MFX-S+FG";
        case 5: return "MFX-T+FG2x";
        case 6: return "MFX-S+FG2x";
        case 7: return "FG2x";
        default: return "NATIVE";
    }
}

int MarathonIOS_GetFrameGenBaseFPS(void) {
    int base = 0, outFps = 0, mult = 1;
    ComputeEffectiveFGSchedule(g_frameGenMode.load(std::memory_order_acquire),
                               g_baseFpsLimit.load(std::memory_order_acquire),
                               MarathonIOS_GetThermalState(), base, outFps, mult);
    return base;
}

int MarathonIOS_GetFrameGenOutputFPS(void) {
    int base = 0, outFps = 0, mult = 1;
    ComputeEffectiveFGSchedule(g_frameGenMode.load(std::memory_order_acquire),
                               g_baseFpsLimit.load(std::memory_order_acquire),
                               MarathonIOS_GetThermalState(), base, outFps, mult);
    return outFps;
}

int MarathonIOS_GetFrameGenMultiplier(void) {
    int base = 0, outFps = 0, mult = 1;
    ComputeEffectiveFGSchedule(g_frameGenMode.load(std::memory_order_acquire),
                               g_baseFpsLimit.load(std::memory_order_acquire),
                               MarathonIOS_GetThermalState(), base, outFps, mult);
    return mult;
}

void MarathonIOS_GetHaltonJitter(uint64_t frameIndex, float* outX, float* outY) {
    const uint32_t idx = static_cast<uint32_t>(frameIndex & 15ULL);
    if (outX) *outX = kHalton2[idx];
    if (outY) *outY = kHalton3[idx];
}

void MarathonIOS_OnProMotionVSync(double timestampSec, double targetTimestampSec) {
    const double dt = targetTimestampSec - timestampSec;
    if (dt >= 0.004 && dt <= 0.040) {
        g_lastVsyncPeriodSec.store(dt, std::memory_order_relaxed);
        // Require >= 20 consecutive 60Hz ticks (~330ms, e.g. Low Power Mode) before treating display
        // as 60Hz-locked, so a 1-3 tick iOS notification banner hiccup NEVER kills FrameGen!
        if (dt > 0.0125 && dt < 0.030) {
            const uint32_t streak = g_consecutive60HzTicks.fetch_add(1, std::memory_order_relaxed) + 1u;
            if (streak >= 20u) {
                g_displaySustained60Hz.store(true, std::memory_order_relaxed);
            }
        } else {
            g_consecutive60HzTicks.store(0, std::memory_order_relaxed);
            g_displaySustained60Hz.store(false, std::memory_order_relaxed);
        }
    }
}

void MarathonIOS_LosslessRecordPresentedFrame(void) {
    const double now = MonotonicNowSec();
    os_unfair_lock_lock(&g_fpsLock);
    g_presentStamps[g_presentStampHead] = now;
    g_presentStampHead = (g_presentStampHead + 1u) & 255u;
    if (g_presentStampCount < 256u) {
        g_presentStampCount++;
    }
    uint32_t inWindow = 0;
    double oldest = now;
    for (uint32_t i = 0; i < g_presentStampCount; ++i) {
        const double t = g_presentStamps[(g_presentStampHead + 256u - 1u - i) & 255u];
        if (now - t <= 0.50) {
            inWindow++;
            oldest = t;
        } else {
            break;
        }
    }
    const double span = now - oldest;
    if (inWindow >= 3 && span >= 0.08) {
        g_measuredOutFps.store(static_cast<double>(inWindow - 1u) / span, std::memory_order_relaxed);
    }
    os_unfair_lock_unlock(&g_fpsLock);
}

double MarathonIOS_GetMeasuredOutputFPS(void) {
    return g_measuredOutFps.load(std::memory_order_relaxed);
}

void MarathonIOS_PublishModMainCamera(const MarathonIOSModMainCameraSnapshot* snap) {
    if (!MarathonIOS_IsModRuntimeActive() || !snap) return;
    const uint32_t seq = g_modMainCamSeq.load(std::memory_order_relaxed);
    g_modMainCamSeq.store(seq + 1u, std::memory_order_release);
    std::memcpy(&g_modMainCamBuf, snap, sizeof(MarathonIOSModMainCameraSnapshot));
    g_modMainCamSeq.store(seq + 2u, std::memory_order_release);
}

bool MarathonIOS_ReadModMainCamera(MarathonIOSModMainCameraSnapshot* outSnap) {
    if (!MarathonIOS_IsModRuntimeActive() || !outSnap) return false;
    for (int retry = 0; retry < 4; ++retry) {
        const uint32_t s1 = g_modMainCamSeq.load(std::memory_order_acquire);
        if ((s1 & 1u) != 0u) continue;
        std::memcpy(outSnap, &g_modMainCamBuf, sizeof(MarathonIOSModMainCameraSnapshot));
        std::atomic_thread_fence(std::memory_order_acquire);
        const uint32_t s2 = g_modMainCamSeq.load(std::memory_order_acquire);
        if (s1 == s2) {
            return outSnap->valid != 0u;
        }
    }
    return false;
}

void MarathonIOS_ModCullNotifyBufferUnlock(const void* bufferPtr) {
    if (!MarathonIOS_IsModRuntimeActive() || !bufferPtr) return;
    const uintptr_t key = reinterpret_cast<uintptr_t>(bufferPtr);
    const uint32_t epoch = g_modCullStageEpoch.load(std::memory_order_acquire);
    const uint32_t base = ModCullHashBufferSet(key) * kModCullBufWays;
    uint32_t evictIdx = base;
    uint32_t minUnlocks = 0xFFFFFFFFu;
    for (uint32_t w = 0u; w < kModCullBufWays; ++w) {
        ModCullBufTrackWay& slot = g_modCullBufTable[base + w];
        const uintptr_t p = slot.ptr.load(std::memory_order_relaxed);
        const uint32_t e = slot.epoch.load(std::memory_order_relaxed);
        if (p == key && e == epoch) {
            slot.gen.fetch_add(1u, std::memory_order_release);
            const uint32_t prevU = slot.unlocks.load(std::memory_order_relaxed);
            if (prevU < 1000u) {
                slot.unlocks.store(prevU + 1u, std::memory_order_release);
            }
            return;
        }
        if (p == 0 || e != epoch) {
            evictIdx = base + w;
            minUnlocks = 0u;
        } else if (minUnlocks > 0u) {
            const uint32_t u = slot.unlocks.load(std::memory_order_relaxed);
            if (u < minUnlocks) {
                minUnlocks = u;
                evictIdx = base + w;
            }
        }
    }
    ModCullBufTrackWay& dst = g_modCullBufTable[evictIdx];
    dst.epoch.store(epoch, std::memory_order_relaxed);
    dst.unlocks.store(1u, std::memory_order_relaxed);
    dst.gen.fetch_add(1u, std::memory_order_relaxed);
    dst.ptr.store(key, std::memory_order_release);
}

void MarathonIOS_ModCullNotifyBufferDestroy(const void* bufferPtr) {
    if (!MarathonIOS_IsModRuntimeActive() || !bufferPtr) return;
    const uintptr_t key = reinterpret_cast<uintptr_t>(bufferPtr);
    const uint32_t epoch = g_modCullStageEpoch.load(std::memory_order_acquire);
    const uint32_t base = ModCullHashBufferSet(key) * kModCullBufWays;
    for (uint32_t w = 0u; w < kModCullBufWays; ++w) {
        ModCullBufTrackWay& slot = g_modCullBufTable[base + w];
        if (slot.ptr.load(std::memory_order_relaxed) == key &&
            slot.epoch.load(std::memory_order_relaxed) == epoch) {
            slot.gen.fetch_add(1u, std::memory_order_release);
            slot.unlocks.store(0u, std::memory_order_relaxed);
            slot.ptr.store(0, std::memory_order_release);
            return;
        }
    }
}

bool MarathonIOS_ModCullIsBufferDynamic(const void* bufferPtr, uint32_t* outGen) {
    if (outGen) *outGen = 0u;
    if (!MarathonIOS_IsModRuntimeActive() || !bufferPtr) return true;
    const uintptr_t key = reinterpret_cast<uintptr_t>(bufferPtr);
    const uint32_t epoch = g_modCullStageEpoch.load(std::memory_order_acquire);
    const uint32_t base = ModCullHashBufferSet(key) * kModCullBufWays;
    uint32_t dynamicWays = 0u;
    for (uint32_t w = 0u; w < kModCullBufWays; ++w) {
        const ModCullBufTrackWay& slot = g_modCullBufTable[base + w];
        const uintptr_t p = slot.ptr.load(std::memory_order_acquire);
        const uint32_t e = slot.epoch.load(std::memory_order_relaxed);
        if (p == key && e == epoch) {
            if (outGen) *outGen = slot.gen.load(std::memory_order_acquire);
            return slot.unlocks.load(std::memory_order_acquire) > 2u;
        }
        if (p != 0 && e == epoch && slot.unlocks.load(std::memory_order_relaxed) > 2u) {
            ++dynamicWays;
        }
    }
    // Fail-open safety: if all 4 ways in this set are saturated with dynamic buffers, treat unknown pointer as dynamic
    return dynamicWays >= kModCullBufWays;
}

uint32_t MarathonIOS_GetModCullStageEpoch(void) {
    return g_modCullStageEpoch.load(std::memory_order_acquire);
}

void MarathonIOS_PerfRecordModMainCull(uint32_t culledDraws, uint32_t culledTris, uint32_t keptTris) {
    if (!MarathonIOS_IsModRuntimeActive()) return;
    g_perf.modCullMainDrawsSum.fetch_add(culledDraws, std::memory_order_relaxed);
    g_perf.modCullMainTrisSum.fetch_add(culledTris, std::memory_order_relaxed);
    g_perf.modKeptMainTrisSum.fetch_add(keptTris, std::memory_order_relaxed);
    g_perf.modCullMainCount.fetch_add(1u, std::memory_order_relaxed);
}

void MarathonIOS_SetModCullStatusSummary(const char* summary) {
    if (!MarathonIOS_IsModRuntimeActive()) return;
    os_unfair_lock_lock(&g_modCullSummaryLock);
    if (!summary || summary[0] == '\\0') {
        g_modCullStatusSummary[0] = '\\0';
    } else {
        std::snprintf(g_modCullStatusSummary, sizeof(g_modCullStatusSummary), "%s", summary);
    }
    os_unfair_lock_unlock(&g_modCullSummaryLock);
}

void MarathonIOS_GetModCullStatusSummary(char* outBuf, size_t outBufSize) {
    if (!outBuf || outBufSize == 0) return;
    if (!MarathonIOS_IsModRuntimeActive()) {
        outBuf[0] = '\\0';
        return;
    }
    os_unfair_lock_lock(&g_modCullSummaryLock);
    std::snprintf(outBuf, outBufSize, "%s", g_modCullStatusSummary);
    os_unfair_lock_unlock(&g_modCullSummaryLock);
}

void MarathonIOS_PerfLogEvent(const char* tag, const char* msg) {
    char line[384];
    std::snprintf(line, sizeof(line), "EVENT [%s] %s", tag ? tag : "INFO", msg ? msg : "");
    MarathonIOS_PerfLogWriteRaw(line);
}

void MarathonIOS_PerfRecordBaseFrame(double frameMs, double paceSleepMs, double acquireMs, double encodeMs,
                                     uint32_t swapW, uint32_t swapH, uint32_t vpW, uint32_t vpH,
                                     uint32_t intW, uint32_t intH, int cfgFps, int targetBaseFps,
                                     float resScale, bool vsync) {
    g_perf.baseFrames.fetch_add(1, std::memory_order_relaxed);
    if (frameMs > 0.0 && frameMs < 5000.0) {
        g_perf.frameSumUs.fetch_add(static_cast<uint64_t>(frameMs * 1000.0), std::memory_order_relaxed);
    }
    if (paceSleepMs > 0.0 && paceSleepMs < 5000.0) {
        g_perf.paceSleepSumUs.fetch_add(static_cast<uint64_t>(paceSleepMs * 1000.0), std::memory_order_relaxed);
    }
    if (acquireMs > 0.0 && acquireMs < 5000.0) {
        g_perf.acquireSumUs.fetch_add(static_cast<uint64_t>(acquireMs * 1000.0), std::memory_order_relaxed);
    }
    if (encodeMs > 0.0 && encodeMs < 5000.0) {
        g_perf.encodeSumUs.fetch_add(static_cast<uint64_t>(encodeMs * 1000.0), std::memory_order_relaxed);
    }
    g_perf.swapW.store(swapW, std::memory_order_relaxed);
    g_perf.swapH.store(swapH, std::memory_order_relaxed);
    g_perf.vpW.store(vpW, std::memory_order_relaxed);
    g_perf.vpH.store(vpH, std::memory_order_relaxed);
    g_perf.intW.store(intW, std::memory_order_relaxed);
    g_perf.intH.store(intH, std::memory_order_relaxed);
    g_perf.cfgFps.store(cfgFps, std::memory_order_relaxed);
    g_perf.targetBaseFps.store(targetBaseFps, std::memory_order_relaxed);
    if (MarathonIOS_IsModRuntimeActive() && targetBaseFps >= 30 && targetBaseFps <= 120) {
        g_baseFpsLimit.store(targetBaseFps, std::memory_order_release);
    }
    g_perf.resScale.store(resScale, std::memory_order_relaxed);
    g_perf.vsync.store(vsync ? 1 : 0, std::memory_order_relaxed);
}

void MarathonIOS_PerfRecordPlumePresent(void) {
    g_perf.plumePresents.fetch_add(1, std::memory_order_relaxed);
    MarathonIOS_LosslessRecordPresentedFrame();
}

void MarathonIOS_PerfRecordPlumeGpuMs(double gpuMs) {
    if (gpuMs > 0.0 && gpuMs < 1000.0) {
        g_perf.plumeGpuSumUs.fetch_add(static_cast<uint64_t>(gpuMs * 1000.0), std::memory_order_relaxed);
        g_perf.plumeGpuCount.fetch_add(1, std::memory_order_relaxed);
    }
}

void MarathonIOS_PerfRecordWaitFenceMs(double waitMs) {
    if (waitMs > 0.0 && waitMs < 5000.0) {
        g_perf.waitFenceSumUs.fetch_add(static_cast<uint64_t>(waitMs * 1000.0), std::memory_order_relaxed);
        g_perf.waitFenceCount.fetch_add(1, std::memory_order_relaxed);
    }
}

void MarathonIOS_PerfRecordNextDrawableUs(uint64_t us) {
    g_perf.pacerNextDrwSumUs.fetch_add(us, std::memory_order_relaxed);
    g_perf.pacerNextDrwCount.fetch_add(1, std::memory_order_relaxed);
    uint64_t curMax = g_perf.pacerNextDrwMaxUs.load(std::memory_order_relaxed);
    while (us > curMax && !g_perf.pacerNextDrwMaxUs.compare_exchange_weak(curMax, us, std::memory_order_relaxed)) {}
}

void MarathonIOS_PerfRecordMetalStats(uint32_t draws, uint32_t passes, uint32_t keptBarriers, uint32_t splitBarriers) {
    g_perf.metalDrawsSum.fetch_add(draws, std::memory_order_relaxed);
    g_perf.metalPassesSum.fetch_add(passes, std::memory_order_relaxed);
    g_perf.metalKeptBarriersSum.fetch_add(keptBarriers, std::memory_order_relaxed);
    g_perf.metalSplitBarriersSum.fetch_add(splitBarriers, std::memory_order_relaxed);
    g_perf.metalStatsCount.fetch_add(1, std::memory_order_relaxed);
}

void MarathonIOS_PerfRecordModPassStats(uint32_t drwMain, uint32_t drwZPre, uint32_t drwShdw, uint32_t drwRefl, uint32_t drwPost,
                                        uint32_t passMain, uint32_t passZPre, uint32_t passShdw, uint32_t passRefl, uint32_t passPost) {
    g_perf.modDrwMainSum.fetch_add(drwMain, std::memory_order_relaxed);
    g_perf.modDrwZPreSum.fetch_add(drwZPre, std::memory_order_relaxed);
    g_perf.modDrwShdwSum.fetch_add(drwShdw, std::memory_order_relaxed);
    g_perf.modDrwReflSum.fetch_add(drwRefl, std::memory_order_relaxed);
    g_perf.modDrwPostSum.fetch_add(drwPost, std::memory_order_relaxed);
    g_perf.modPassMainSum.fetch_add(passMain, std::memory_order_relaxed);
    g_perf.modPassZPreSum.fetch_add(passZPre, std::memory_order_relaxed);
    g_perf.modPassShdwSum.fetch_add(passShdw, std::memory_order_relaxed);
    g_perf.modPassReflSum.fetch_add(passRefl, std::memory_order_relaxed);
    g_perf.modPassPostSum.fetch_add(passPost, std::memory_order_relaxed);
    g_perf.modPassStatsCount.fetch_add(1, std::memory_order_relaxed);
}

void MarathonIOS_PerfRecordModShadowSkip(uint32_t skippedDraws) {
    g_perf.modShdwSkipSum.fetch_add(skippedDraws, std::memory_order_relaxed);
    g_perf.modShdwSkipCount.fetch_add(1, std::memory_order_relaxed);
}

void MarathonIOS_PerfRecordModShadowCull(uint32_t culledDraws) {
    g_perf.modShdwCullSum.fetch_add(culledDraws, std::memory_order_relaxed);
    g_perf.modShdwCullCount.fetch_add(1, std::memory_order_relaxed);
}

void MarathonIOS_PerfRecordConstCacheStats(uint32_t hits, uint32_t misses, uint32_t uploadKB) {
    g_perf.constCacheHitsSum.fetch_add(hits, std::memory_order_relaxed);
    g_perf.constCacheMissesSum.fetch_add(misses, std::memory_order_relaxed);
    g_perf.constUploadKBSum.fetch_add(uploadKB, std::memory_order_relaxed);
    g_perf.constStatsCount.fetch_add(1, std::memory_order_relaxed);
}

void MarathonIOS_PerfLogTick1Hz(void) {
    const double now = MonotonicNowSec();
    const double prev = g_perf.lastTickSec.exchange(now, std::memory_order_relaxed);
    const double dt = (prev > 0.0 && now > prev) ? (now - prev) : 1.0;

    const uint32_t baseF = g_perf.baseFrames.exchange(0, std::memory_order_relaxed);
    const uint32_t plumeP = g_perf.plumePresents.exchange(0, std::memory_order_relaxed);
    const uint32_t pacerP = g_perf.pacerPresents.exchange(0, std::memory_order_relaxed);
    if (baseF == 0 && plumeP == 0 && pacerP == 0) {
        return; // Don't spam before rendering begins
    }

    const uint32_t pSub = g_perf.pacerSubmitted.exchange(0, std::memory_order_relaxed);
    const uint32_t pOvw = g_perf.pacerOverwritten.exchange(0, std::memory_order_relaxed);
    const uint32_t pEarly = g_perf.pacerWokeEarly.exchange(0, std::memory_order_relaxed);
    const uint32_t pNilL = g_perf.pacerNoLayer.exchange(0, std::memory_order_relaxed);
    const uint32_t pNilD = g_perf.pacerNoDrawable.exchange(0, std::memory_order_relaxed);
    const uint32_t pSzM = g_perf.pacerSizeMismatch.exchange(0, std::memory_order_relaxed);
    const uint32_t pNilCb = g_perf.pacerNoCb.exchange(0, std::memory_order_relaxed);
    const uint32_t pErrCb = g_perf.pacerCbErr.exchange(0, std::memory_order_relaxed);

    const uint64_t drwSumUs = g_perf.pacerNextDrwSumUs.exchange(0, std::memory_order_relaxed);
    const uint64_t drwMaxUs = g_perf.pacerNextDrwMaxUs.exchange(0, std::memory_order_relaxed);
    const uint32_t drwCnt = g_perf.pacerNextDrwCount.exchange(0, std::memory_order_relaxed);

    const uint64_t pGpuSum = g_perf.pacerGpuSumUs.exchange(0, std::memory_order_relaxed);
    const uint32_t pGpuCnt = g_perf.pacerGpuCount.exchange(0, std::memory_order_relaxed);
    const uint64_t gGpuSum = g_perf.plumeGpuSumUs.exchange(0, std::memory_order_relaxed);
    const uint32_t gGpuCnt = g_perf.plumeGpuCount.exchange(0, std::memory_order_relaxed);
    const uint64_t wfSum = g_perf.waitFenceSumUs.exchange(0, std::memory_order_relaxed);
    const uint32_t wfCnt = g_perf.waitFenceCount.exchange(0, std::memory_order_relaxed);

    const uint64_t frSum = g_perf.frameSumUs.exchange(0, std::memory_order_relaxed);
    const uint64_t psSum = g_perf.paceSleepSumUs.exchange(0, std::memory_order_relaxed);
    const uint64_t acqSum = g_perf.acquireSumUs.exchange(0, std::memory_order_relaxed);
    const uint64_t encSum = g_perf.encodeSumUs.exchange(0, std::memory_order_relaxed);
    const uint64_t mDrwSum = g_perf.metalDrawsSum.exchange(0, std::memory_order_relaxed);
    const uint64_t mPassSum = g_perf.metalPassesSum.exchange(0, std::memory_order_relaxed);
    const uint64_t mKeepSum = g_perf.metalKeptBarriersSum.exchange(0, std::memory_order_relaxed);
    const uint64_t mSplitSum = g_perf.metalSplitBarriersSum.exchange(0, std::memory_order_relaxed);
    const uint32_t mStatCnt = g_perf.metalStatsCount.exchange(0, std::memory_order_relaxed);
    const uint64_t ccHits = g_perf.constCacheHitsSum.exchange(0, std::memory_order_relaxed);
    const uint64_t ccMisses = g_perf.constCacheMissesSum.exchange(0, std::memory_order_relaxed);
    const uint64_t ccUpKB = g_perf.constUploadKBSum.exchange(0, std::memory_order_relaxed);
    const uint32_t ccCnt = g_perf.constStatsCount.exchange(0, std::memory_order_relaxed);

    const double baseFps = static_cast<double>(baseF) / dt;
    const double outFps = static_cast<double>(plumeP + pacerP) / dt;
    const double vsyncPeriod = g_lastVsyncPeriodSec.load(std::memory_order_relaxed);
    static int s_perfMaxHz = 0;
    if (s_perfMaxHz == 0) {
        MarathonIOSHardwareProfile hp{};
        MarathonIOS_GetHardwareProfile(&hp);
        s_perfMaxHz = (hp.maxRefreshHz > 0) ? hp.maxRefreshHz : 60;
    }
    const double vsyncHz = (vsyncPeriod > 0.001) ? (1.0 / vsyncPeriod) : static_cast<double>(s_perfMaxHz);
    const int lpm = [[NSProcessInfo processInfo] isLowPowerModeEnabled] ? 1 : 0;

    const double avgFrameMs = (baseF > 0) ? (static_cast<double>(frSum) / (baseF * 1000.0)) : 0.0;
    const double avgPaceMs = (baseF > 0) ? (static_cast<double>(psSum) / (baseF * 1000.0)) : 0.0;
    const double avgAcqMs = (baseF > 0) ? (static_cast<double>(acqSum) / (baseF * 1000.0)) : 0.0;
    const double avgEncMs = (baseF > 0) ? (static_cast<double>(encSum) / (baseF * 1000.0)) : 0.0;
    const double avgWfMs = (wfCnt > 0) ? (static_cast<double>(wfSum) / (wfCnt * 1000.0)) : 0.0;
    const double avgPlumeGpuMs = (gGpuCnt > 0) ? (static_cast<double>(gGpuSum) / (gGpuCnt * 1000.0)) : 0.0;
    const double avgPacerGpuMs = (pGpuCnt > 0) ? (static_cast<double>(pGpuSum) / (pGpuCnt * 1000.0)) : 0.0;
    const double avgNextDrwMs = (drwCnt > 0) ? (static_cast<double>(drwSumUs) / (drwCnt * 1000.0)) : 0.0;
    const double maxNextDrwMs = static_cast<double>(drwMaxUs) / 1000.0;
    const uint32_t avgDraws = (mStatCnt > 0) ? static_cast<uint32_t>(mDrwSum / mStatCnt) : 0u;
    const uint32_t avgPasses = (mStatCnt > 0) ? static_cast<uint32_t>(mPassSum / mStatCnt) : 0u;
    const uint32_t avgTbdrKeep = (mStatCnt > 0) ? static_cast<uint32_t>(mKeepSum / mStatCnt) : 0u;
    (void)mSplitSum;
    const uint64_t ccTotal = ccHits + ccMisses;
    const uint32_t ccHitPct = (ccTotal > 0) ? static_cast<uint32_t>((ccHits * 100ULL) / ccTotal) : 0u;
    const double avgUploadMB = (ccCnt > 0) ? (static_cast<double>(ccUpKB) / (ccCnt * 1024.0)) : 0.0;

    const int curThermal = MarathonIOS_GetThermalState();
    const int fgWantedNow = g_frameGenMode.load(std::memory_order_acquire);
    const int perfModeNow = g_perfMode.load(std::memory_order_acquire);
    const bool unrestrictedThermalNow = g_unrestrictedThermal.load(std::memory_order_acquire);
    uint32_t avgDMain = 0u, avgDZPre = 0u, avgDShdw = 0u, avgDRefl = 0u, avgDPost = 0u;
    uint32_t avgPMain = 0u, avgPZPre = 0u, avgPShdw = 0u, avgPRefl = 0u, avgPPost = 0u;
    uint32_t avgShdwSkip = 0u, avgShdwCull = 0u;
    double estCpuMs = 0.0;
    const bool modActiveNow = MarathonIOS_IsModRuntimeActive();
    if (!modActiveNow) {
        UpdateThermalResolutionGuardian(curThermal, now, avgPlumeGpuMs, baseFps);

        // Coordinated GPU-Headroom Auto-Pause & Auto-Resume for FrameGen:
        // Priority 1: If experimental UnrestrictedThermal is enabled, NEVER auto-pause FG2x (user explicitly allowed max heat!).
        // Priority 2: ThermalGuardian sheds output resolution first (down to 0.45) to keep 120 FPS alive!
        // Priority 3: Hysteresis-hardened AutoFG (pause after 5s severe overload; resume only once GPU < 13.5ms for 5s -> zero ping-pong!).
        const bool manualNoThrottle = unrestrictedThermalNow ||
                                      (perfModeNow == MARATHON_IOS_PERF_ADVANCED &&
                                       !g_thermalScalingEnabled.load(std::memory_order_acquire));
        if (fgWantedNow != MARATHON_IOS_FG_OFF && !g_mfxSuspended.load(std::memory_order_acquire)) {
            const bool isAutoPaused = g_fgAutoPaused.load(std::memory_order_acquire);
            const float effOutScale = MarathonIOS_GetOutputResolutionScale();
            if (unrestrictedThermalNow) {
                if (isAutoPaused) {
                    g_fgAutoPaused.store(false, std::memory_order_release);
                    g_fgRuntimeActive.store(true, std::memory_order_release);
                    g_fgOverloadSec.store(0, std::memory_order_relaxed);
                    g_fgHeadroomSec.store(0, std::memory_order_relaxed);
                    os_unfair_lock_lock(&g_mfx.lock);
                    g_mfx.forceResetNext = true;
                    g_mfx.hasHistory = false;
                    g_mfx.loggedActiveMode = false;
                    os_unfair_lock_unlock(&g_mfx.lock);
                    MarathonIOS_NotifyFrameGenChanged();
                }
            } else if (!isAutoPaused) {
                const bool criticalThermal = (curThermal >= 3);
                const bool catastrophicOverload = !manualNoThrottle && (baseFps > 5.0) &&
                    ((perfModeNow == MARATHON_IOS_PERF_BOOST)
                        ? (effOutScale <= 0.485f && avgPlumeGpuMs > 22.0)
                        : (avgPlumeGpuMs > 24.0 || (effOutScale <= 0.555f && (avgPlumeGpuMs > 19.5 || (baseFps < 48.0 && avgPlumeGpuMs > 17.5)))));
                const int pauseThresholdSec = criticalThermal ? 3 : 5;
                if (criticalThermal || catastrophicOverload) {
                    const int sec = g_fgOverloadSec.fetch_add(1, std::memory_order_relaxed) + 1;
                    if (sec >= pauseThresholdSec) {
                        g_fgOverloadSec.store(0, std::memory_order_relaxed);
                        g_fgHeadroomSec.store(0, std::memory_order_relaxed);
                        g_fgAutoPaused.store(true, std::memory_order_release);
                        g_fgRuntimeActive.store(false, std::memory_order_release);
                        {
                            std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
                            FlushPacerQueueLocked();
                        }
                        g_mfx.pacerCv.notify_all();
                        MarathonIOS_NotifyFrameGenChanged();
                        char msg[208];
                        std::snprintf(msg, sizeof(msg),
                                      "GPU overloaded[m=%d] (gpu=%.1fms baseFPS=%.1f th=%d out=%.2f) -> auto-pausing FG2x to protect 60 FPS",
                                      perfModeNow, avgPlumeGpuMs, baseFps, curThermal, effOutScale);
                        MarathonIOS_LogLine("THERMAL", msg);
                        MarathonIOS_PerfLogEvent("AUTOFG", msg);
                    }
                } else {
                    g_fgOverloadSec.store(0, std::memory_order_relaxed);
                }
            } else {
                // Require genuine headroom (< 13.5ms GPU at >= 54 baseFPS for 5 consecutive seconds) to prevent ping-pong!
                const bool hasHeadroom = (curThermal < 3) && (avgPlumeGpuMs > 0.1 && avgPlumeGpuMs < 13.5) && (baseFps >= 54.0);
                if (hasHeadroom) {
                    const int sec = g_fgHeadroomSec.fetch_add(1, std::memory_order_relaxed) + 1;
                    if (sec >= 5) {
                        g_fgHeadroomSec.store(0, std::memory_order_relaxed);
                        g_fgOverloadSec.store(0, std::memory_order_relaxed);
                        g_fgAutoPaused.store(false, std::memory_order_release);
                        g_fgRuntimeActive.store(true, std::memory_order_release);
                        os_unfair_lock_lock(&g_mfx.lock);
                        g_mfx.forceResetNext = true;
                        g_mfx.hasHistory = false;
                        g_mfx.loggedActiveMode = false;
                        os_unfair_lock_unlock(&g_mfx.lock);
                        MarathonIOS_NotifyFrameGenChanged();
                        char msg[208];
                        std::snprintf(msg, sizeof(msg),
                                      "GPU headroom restored[m=%d] (gpu=%.1fms baseFPS=%.1f th=%d out=%.2f) -> resuming FG2x",
                                      perfModeNow, avgPlumeGpuMs, baseFps, curThermal, effOutScale);
                        MarathonIOS_LogLine("THERMAL", msg);
                        MarathonIOS_PerfLogEvent("AUTOFG", msg);
                    }
                } else {
                    g_fgHeadroomSec.store(0, std::memory_order_relaxed);
                }
            }
        }
    } else {
        const uint64_t dMain = g_perf.modDrwMainSum.exchange(0, std::memory_order_relaxed);
        const uint64_t dZPre = g_perf.modDrwZPreSum.exchange(0, std::memory_order_relaxed);
        const uint64_t dShdw = g_perf.modDrwShdwSum.exchange(0, std::memory_order_relaxed);
        const uint64_t dRefl = g_perf.modDrwReflSum.exchange(0, std::memory_order_relaxed);
        const uint64_t dPost = g_perf.modDrwPostSum.exchange(0, std::memory_order_relaxed);
        const uint64_t pMain = g_perf.modPassMainSum.exchange(0, std::memory_order_relaxed);
        const uint64_t pZPre = g_perf.modPassZPreSum.exchange(0, std::memory_order_relaxed);
        const uint64_t pShdw = g_perf.modPassShdwSum.exchange(0, std::memory_order_relaxed);
        const uint64_t pRefl = g_perf.modPassReflSum.exchange(0, std::memory_order_relaxed);
        const uint64_t pPost = g_perf.modPassPostSum.exchange(0, std::memory_order_relaxed);
        const uint32_t mpCnt = g_perf.modPassStatsCount.exchange(0, std::memory_order_relaxed);
        const uint64_t sSkipSum = g_perf.modShdwSkipSum.exchange(0, std::memory_order_relaxed);
        const uint32_t sSkipCnt = g_perf.modShdwSkipCount.exchange(0, std::memory_order_relaxed);
        const uint64_t sCullSum = g_perf.modShdwCullSum.exchange(0, std::memory_order_relaxed);
        const uint32_t sCullCnt = g_perf.modShdwCullCount.exchange(0, std::memory_order_relaxed);

        avgDMain = (mpCnt > 0) ? static_cast<uint32_t>(dMain / mpCnt) : 0u;
        avgDZPre = (mpCnt > 0) ? static_cast<uint32_t>(dZPre / mpCnt) : 0u;
        avgDShdw = (mpCnt > 0) ? static_cast<uint32_t>(dShdw / mpCnt) : 0u;
        avgDRefl = (mpCnt > 0) ? static_cast<uint32_t>(dRefl / mpCnt) : 0u;
        avgDPost = (mpCnt > 0) ? static_cast<uint32_t>(dPost / mpCnt) : 0u;
        avgPMain = (mpCnt > 0) ? static_cast<uint32_t>(pMain / mpCnt) : 0u;
        avgPZPre = (mpCnt > 0) ? static_cast<uint32_t>(pZPre / mpCnt) : 0u;
        avgPShdw = (mpCnt > 0) ? static_cast<uint32_t>(pShdw / mpCnt) : 0u;
        avgPRefl = (mpCnt > 0) ? static_cast<uint32_t>(pRefl / mpCnt) : 0u;
        avgPPost = (mpCnt > 0) ? static_cast<uint32_t>(pPost / mpCnt) : 0u;
        avgShdwSkip = (sSkipCnt > 0) ? static_cast<uint32_t>(sSkipSum / sSkipCnt) : 0u;
        avgShdwCull = (sCullCnt > 0) ? static_cast<uint32_t>(sCullSum / sCullCnt) : 0u;

        // Step I3: True CPU work subtracts GPU waits (wf + acq) and frame-pacer sleep (pace) from wall frame time!
        estCpuMs = std::max(0.0, avgFrameMs - avgWfMs - avgAcqMs - avgPaceMs);

        UpdateModRuntimePerfController(curThermal, now, avgPlumeGpuMs, avgWfMs, baseFps, avgDraws, baseF, estCpuMs, avgShdwSkip);
        // Mod-ONLY reactive <52 baseFPS Backend=NATIVE fallback (NEVER runs on Vanilla mod=0!)
        UpdateReactiveNativeFallback(curThermal, avgPlumeGpuMs, baseFps, avgDraws, baseF);
    }

    static const char* kPerfTags[5] = { "Norm", "Eco", "Boost", "Ultra", "Adv" };
    char line[600];
    std::snprintf(line, sizeof(line),
                  "baseFPS=%5.1f outFPS=%5.1f(%u/%u) gpu=%.1fms wf=%.1f drw=%u pass=%u cc=%u%%(%.1fMB) | perf=%s mode=%s fg=%d th=%d | int=%ux%u swap=%ux%u out=%.2f | vsyncHz=%5.1f lpm=%d unres=%d cfgFPS=%d tgtBase=%d vsync=%d up=%d vp=%ux%u sc=%ux%u drw=%ux%u sc=%.2f res=%.2f cpu=%.1fms(pace=%.1f acq=%.1f enc=%.1f) pacerGpu=%.1fms pacer:sub=%u ok=%u ovw=%u early=%u nilL=%u nilD=%u szM=%u nilCb=%u errCb=%u nextDrw=%.1f/%.1fms",
                  baseFps, outFps, plumeP, pacerP,
                  avgPlumeGpuMs, avgWfMs, avgDraws, avgPasses, ccHitPct, avgUploadMB,
                  kPerfTags[(perfModeNow >= 0 && perfModeNow <= 4) ? perfModeNow : 0],
                  MarathonIOS_GetActiveBackendTag(),
                  g_frameGenMode.load(std::memory_order_relaxed),
                  curThermal,
                  g_perf.intW.load(std::memory_order_relaxed), g_perf.intH.load(std::memory_order_relaxed),
                  g_perf.swapW.load(std::memory_order_relaxed), g_perf.swapH.load(std::memory_order_relaxed),
                  MarathonIOS_GetOutputResolutionScale(),
                  vsyncHz, lpm, unrestrictedThermalNow ? 1 : 0,
                  g_perf.cfgFps.load(std::memory_order_relaxed),
                  g_perf.targetBaseFps.load(std::memory_order_relaxed),
                  g_perf.vsync.load(std::memory_order_relaxed),
                  g_upscaleMode.load(std::memory_order_relaxed),
                  g_perf.vpW.load(std::memory_order_relaxed), g_perf.vpH.load(std::memory_order_relaxed),
                  g_perf.sceneW.load(std::memory_order_relaxed), g_perf.sceneH.load(std::memory_order_relaxed),
                  g_perf.drwW.load(std::memory_order_relaxed), g_perf.drwH.load(std::memory_order_relaxed),
                  g_perf.layerScale.load(std::memory_order_relaxed),
                  g_perf.resScale.load(std::memory_order_relaxed),
                  avgFrameMs, avgPaceMs, avgAcqMs, avgEncMs,
                  avgPacerGpuMs,
                  pSub, pacerP, pOvw, pEarly, pNilL, pNilD, pSzM, pNilCb, pErrCb,
                  avgNextDrwMs, maxNextDrwMs);
    MarathonIOS_PerfLogWriteRaw(line);

    if (modActiveNow) {
        char modLine[384];
        std::snprintf(modLine, sizeof(modLine),
                      "MOD1Hz: mods=%u tier=%d modOut=%.2f modRes=%.2f gpuFree=%d rNat=%d fgPause=%d cpu=%.1f(e=%.1f p=%.1f) estCpu=%.1f | drw[m=%u z=%u s=%u r=%u p=%u] pass[m=%u z=%u s=%u r=%u p=%u] skipS=%u cullS=%u tbdrKeep=%u",
                      MarathonIOS_GetActiveModCount(),
                      MarathonIOS_GetModPerfTier(),
                      MarathonIOS_GetModOutScaleCap(),
                      MarathonIOS_GetModRenderScaleCap(),
                      g_modGpuFreeMode.load(std::memory_order_acquire) ? 1 : 0,
                      g_reactiveNativeActive.load(std::memory_order_acquire) ? 1 : 0,
                      g_fgAutoPaused.load(std::memory_order_acquire) ? 1 : 0,
                      avgFrameMs, avgEncMs, avgPaceMs, estCpuMs,
                      avgDMain, avgDZPre, avgDShdw, avgDRefl, avgDPost,
                      avgPMain, avgPZPre, avgPShdw, avgPRefl, avgPPost,
                      avgShdwSkip,
                      avgShdwCull,
                      avgTbdrKeep);
        MarathonIOS_PerfLogWriteRaw(modLine);

        const uint32_t shLoadSkip = g_modShadowLoadSkip.load(std::memory_order_relaxed);
        const uint32_t shOrigScope = g_modShadowOrigScope.load(std::memory_order_relaxed);
        const uint64_t cullMDrawsSum = g_perf.modCullMainDrawsSum.exchange(0, std::memory_order_relaxed);
        const uint64_t cullMTrisSum = g_perf.modCullMainTrisSum.exchange(0, std::memory_order_relaxed);
        const uint64_t keptMTrisSum = g_perf.modKeptMainTrisSum.exchange(0, std::memory_order_relaxed);
        const uint32_t cullMCnt = g_perf.modCullMainCount.exchange(0, std::memory_order_relaxed);
        const uint32_t avgCullM = (cullMCnt > 0u) ? static_cast<uint32_t>(cullMDrawsSum / cullMCnt) : 0u;
        const uint32_t avgCullMTris = (cullMCnt > 0u) ? static_cast<uint32_t>(cullMTrisSum / cullMCnt) : 0u;
        const uint32_t avgKeptMTris = (cullMCnt > 0u) ? static_cast<uint32_t>(keptMTrisSum / cullMCnt) : 0u;
        const uint32_t keptK = (avgKeptMTris + 500u) / 1000u;
        const uint32_t totalK = (avgKeptMTris + avgCullMTris + 500u) / 1000u;
        char modCamLine[224];
        std::snprintf(modCamLine, sizeof(modCamLine),
                      "MODCAM1Hz: farCap=%.0f camFar=%.0f/%.0f camOver=%u shCam=%u tbdr=%u shLoad=%u shOrig=%u cullM=%u mTri=%uk/%uk",
                      MarathonIOS_GetModDynamicFarDistanceCap(),
                      g_modCamAppliedFar.load(std::memory_order_relaxed),
                      g_modCamOrigFar.load(std::memory_order_relaxed),
                      g_modCamOverwriteCount.load(std::memory_order_relaxed),
                      g_modCamShadowClampedCount.load(std::memory_order_relaxed),
                      avgTbdrKeep,
                      shLoadSkip,
                      shOrigScope,
                      avgCullM,
                      keptK,
                      totalK);
        MarathonIOS_PerfLogWriteRaw(modCamLine);
    }
}

void MarathonIOS_LosslessOnSuspendChanged(bool suspended) {
    g_mfxSuspended.store(suspended, std::memory_order_release);
    {
        std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
        FlushPacerQueueLocked();
    }
    g_mfx.pacerCv.notify_all();
    if (suspended) {
        std::lock_guard<std::mutex> presentLk(g_mfx.layerPresentMutex);
        g_mfx.bridgeSceneTex = nil;
        g_mfx.bridgeUiTex = nil;
    }
    os_unfair_lock_lock(&g_mfx.lock);
    g_mfx.hasHistory = false;
    g_mfx.forceResetNext = true;
    os_unfair_lock_unlock(&g_mfx.lock);
}

bool MarathonIOS_MetalFXResizeLayerAtomically(void* metalLayerPtr, double contentScale, uint32_t width, uint32_t height) {
    CAMetalLayer *layer = (__bridge CAMetalLayer *)metalLayerPtr;
    if (!layer || width == 0 || height == 0) return false;

    const CGFloat scale = (contentScale > 0.0) ? static_cast<CGFloat>(contentScale) : 1.0;
    const CGSize expected = CGSizeMake(static_cast<CGFloat>(width), static_cast<CGFloat>(height));

    // DEADLOCK-SAFE ATOMIC RESIZE:
    // NEVER toggle layer.presentsWithTransaction = YES or call [layer nextDrawable] / [cb waitUntilScheduled]
    // on the UIKit Main Thread! Calling presentDrawable: from RunMetalFXPacerThread while QuartzCore still has
    // presentsWithTransaction = YES committed (or waiting on pacerQueue FIFO) permanently freezes video while
    // game simulation & audio keep running! Updating contentsScale & drawableSize inside an explicit
    // disableActions CATransaction under layerPresentMutex takes <0.05ms and is 100% deadlock-free.
    // Bump pacer epoch + drain any active pacer presentation BEFORE resizing CAMetalLayer so
    // RunMetalFXPacerThread NEVER acquires or presents an old-size drawable after CATransaction resize!
    if (!CGSizeEqualToSize(layer.drawableSize, expected)) {
        std::unique_lock<std::mutex> lk(g_mfx.pacerMutex);
        FlushPacerQueueLocked();
        g_mfx.pacerCv.notify_all();
        if (g_mfx.pacerPresenting) {
            g_mfx.pacerIdleCv.wait_for(lk, std::chrono::milliseconds(50), []() {
                return !g_mfx.pacerPresenting;
            });
        }
    }
    bool sizeChanged = false;
    {
        std::lock_guard<std::mutex> presentLk(g_mfx.layerPresentMutex);
        sizeChanged = !CGSizeEqualToSize(layer.drawableSize, expected);
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        if (layer.presentsWithTransaction) {
            layer.presentsWithTransaction = NO;
        }
        if (layer.contentsScale != scale) {
            layer.contentsScale = scale;
        }
        if (sizeChanged) {
            layer.drawableSize = expected;
        }
        [CATransaction commit];
    }
    if (sizeChanged) {
        std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
        FlushPacerQueueLocked();
        g_mfx.pacerCv.notify_all();
    }
    return false;
}

bool MarathonIOS_MetalFXEncodeFrame(const MarathonIOSMetalFXFrameInput* in) {
    if (!in || !in->commandQueueMtl || !in->commandBufferMtl || !in->sceneColorTexMtl ||
        (!in->drawableTexMtl && !in->metalLayerPtr)) {
        return false;
    }
    if (g_mfxSuspended.load(std::memory_order_acquire)) {
        return false;
    }
    g_lastFrameWasLoading.store(in->isLoading, std::memory_order_release);

    const int upscaleMode = g_upscaleMode.load(std::memory_order_acquire);
    const int fgWanted = g_frameGenMode.load(std::memory_order_acquire);
    const bool deferredPresent = (in->drawableTexMtl == nullptr);

    if (!deferredPresent && upscaleMode == MARATHON_IOS_MFX_OFF && fgWanted == MARATHON_IOS_FG_OFF) {
        g_activeBackendCode.store(0, std::memory_order_relaxed);
        g_fgRuntimeActive.store(false, std::memory_order_release);
        return false;
    }

    id<MTLCommandQueue> queue = (__bridge id<MTLCommandQueue>)in->commandQueueMtl;
    CAMetalLayer *layer = in->metalLayerPtr ? (__bridge CAMetalLayer *)in->metalLayerPtr : nil;
    id<MTLCommandBuffer> cmdBuf = (__bridge id<MTLCommandBuffer>)in->commandBufferMtl;
    id<MTLTexture> sceneTex = (__bridge id<MTLTexture>)in->sceneColorTexMtl;
    id<MTLTexture> depthTex = in->depthTexMtl ? (__bridge id<MTLTexture>)in->depthTexMtl : nil;
    id<MTLTexture> uiTex = in->uiOverlayTexMtl ? (__bridge id<MTLTexture>)in->uiOverlayTexMtl : nil;
    id<MTLTexture> drawableTex = in->drawableTexMtl ? (__bridge id<MTLTexture>)in->drawableTexMtl : nil;

    const uint32_t drwW = drawableTex ? static_cast<uint32_t>(drawableTex.width) : std::max<uint32_t>(1, in->outputWidth);
    const uint32_t drwH = drawableTex ? static_cast<uint32_t>(drawableTex.height) : std::max<uint32_t>(1, in->outputHeight);
    const MTLPixelFormat drwFmt = drawableTex ? drawableTex.pixelFormat : (layer ? layer.pixelFormat : MTLPixelFormatBGRA8Unorm);

    g_perf.sceneW.store(static_cast<uint32_t>(sceneTex.width), std::memory_order_relaxed);
    g_perf.sceneH.store(static_cast<uint32_t>(sceneTex.height), std::memory_order_relaxed);
    g_perf.drwW.store(drwW, std::memory_order_relaxed);
    g_perf.drwH.store(drwH, std::memory_order_relaxed);
    if (layer) {
        g_perf.layerScale.store(static_cast<float>(layer.contentsScale), std::memory_order_relaxed);
    }

    const uint32_t outW = (in->viewportWidth > 0) ? in->viewportWidth : drwW;
    const uint32_t outH = (in->viewportHeight > 0) ? in->viewportHeight : drwH;
    const float minCfgScale = MarathonIOS_IsModRuntimeActive() ? 0.45f : 0.50f;
    const float cfgScale = std::clamp(g_renderScale.load(std::memory_order_acquire), minCfgScale, 1.00f);
    const uint32_t reqInW = (in->internalWidth >= 64) ? in->internalWidth : static_cast<uint32_t>(std::lround(outW * cfgScale));
    const uint32_t reqInH = (in->internalHeight >= 64) ? in->internalHeight : static_cast<uint32_t>(std::lround(outH * cfgScale));

    os_unfair_lock_lock(&g_mfx.lock);
    if (!EnsureHelperPipelinesLocked(queue.device, drwFmt)) {
        os_unfair_lock_unlock(&g_mfx.lock);
        return false;
    }

    const bool needTemporalResources = (upscaleMode == MARATHON_IOS_MFX_TEMPORAL);
    const bool fgAutoPausedEarly = g_fgAutoPaused.load(std::memory_order_acquire) ||
                                   MarathonIOS_IsReactiveNativeActive() ||
                                   MarathonIOS_IsLowPowerModeEnabled();
    const bool fgActiveEarly = (fgWanted != MARATHON_IOS_FG_OFF) && !fgAutoPausedEarly && (layer != nil);
    const bool needRingResources = needTemporalResources || fgActiveEarly;
    if (NeedsMetalFXResourceRebuildLocked(reqInW, reqInH, outW, outH, needTemporalResources, needRingResources, in->isLoading)) {
        // Release g_mfx.lock before draining in-flight pacer frames & GPU CB to avoid holding os_unfair_lock across waits!
        os_unfair_lock_unlock(&g_mfx.lock);
        DrainPacerInFlight(/*waitGpu=*/true);
        os_unfair_lock_lock(&g_mfx.lock);
    }
    NSMutableArray *retiredMfxObjects = nil;
    const bool resReady = EnsureMetalFXResourcesLocked(queue.device, reqInW, reqInH, outW, outH, needTemporalResources, needRingResources, in->isLoading, &retiredMfxObjects);
    if (retiredMfxObjects != nil && retiredMfxObjects.count > 0) {
        NSArray *keepAliveUntilGpuDone = [retiredMfxObjects copy];
        [cmdBuf addCompletedHandler:^(id<MTLCommandBuffer> _Nonnull completedCb) {
            (void)completedCb;
            (void)keepAliveUntilGpuDone;
        }];
    }
    if (!resReady) {
        id<MTLRenderPipelineState> compPSO = g_mfx.compositePSO;
        os_unfair_lock_unlock(&g_mfx.lock);
        MfxCompositeParams cp{};
        cp.vpOffsetX = static_cast<float>(in->viewportOffsetX) / static_cast<float>(drwW);
        cp.vpOffsetY = static_cast<float>(in->viewportOffsetY) / static_cast<float>(drwH);
        cp.vpScaleX = static_cast<float>(drwW) / static_cast<float>(std::max<uint32_t>(1, outW));
        cp.vpScaleY = static_cast<float>(drwH) / static_cast<float>(std::max<uint32_t>(1, outH));
        cp.gamma = in->gamma;
        cp.sharpenStrength = 0.0f;
        cp.applyGamma = 1u;
        cp.hasUi = (uiTex != nil) ? 1u : 0u;
        cp.sceneCropX = in->sceneCropX;
        cp.sceneCropY = in->sceneCropY;
        cp.sceneCropW = (in->sceneCropW > 0.01f) ? in->sceneCropW : 1.0f;
        cp.sceneCropH = (in->sceneCropH > 0.01f) ? in->sceneCropH : 1.0f;
        if (drawableTex) {
            EncodeCompositeToDrawable(cmdBuf, drawableTex, compPSO, sceneTex, uiTex, cp);
            g_activeBackendCode.store(0, std::memory_order_relaxed);
            return true;
        }
        if (layer && compPSO) {
            @autoreleasepool {
                std::lock_guard<std::mutex> presentLk(g_mfx.layerPresentMutex);
                if (!g_mfxSuspended.load(std::memory_order_acquire)) {
                    const double tDrw0 = MonotonicNowSec();
                    id<CAMetalDrawable> lateDrawable = [layer nextDrawable];
                    const uint64_t drwUs = static_cast<uint64_t>(std::max(0.0, (MonotonicNowSec() - tDrw0) * 1e6));
                    g_perf.pacerNextDrwSumUs.fetch_add(drwUs, std::memory_order_relaxed);
                    g_perf.pacerNextDrwCount.fetch_add(1, std::memory_order_relaxed);
                    uint64_t curMax = g_perf.pacerNextDrwMaxUs.load(std::memory_order_relaxed);
                    while (drwUs > curMax && !g_perf.pacerNextDrwMaxUs.compare_exchange_weak(curMax, drwUs, std::memory_order_relaxed)) {}
                    if (lateDrawable && lateDrawable.texture) {
                        if (lateDrawable.texture.width != drwW || lateDrawable.texture.height != drwH) {
                            cp.vpOffsetX = 0.0f;
                            cp.vpOffsetY = 0.0f;
                            cp.vpScaleX = 1.0f;
                            cp.vpScaleY = 1.0f;
                        }
                        EncodeCompositeToDrawable(cmdBuf, lateDrawable.texture, compPSO, sceneTex, uiTex, cp);
                        [cmdBuf presentDrawable:lateDrawable];
                        [cmdBuf addScheduledHandler:^(id<MTLCommandBuffer> _Nonnull cb) {
                            (void)cb;
                            MarathonIOS_PerfRecordPlumePresent();
                        }];
                        g_activeBackendCode.store(0, std::memory_order_relaxed);
                        return true;
                    }
                    g_perf.pacerNoDrawable.fetch_add(1, std::memory_order_relaxed);
                }
            }
        }
        return false;
    }

    const uint32_t inW = g_mfx.inW;
    const uint32_t inH = g_mfx.inH;
    const uint32_t currSlot = g_mfx.ringWrite;
    const uint32_t prevSlot = g_mfx.ringPrev;
    const uint32_t pCurr = g_mfx.pyrWrite;
    const uint32_t pPrev = pCurr ^ 1u;

    const bool prevSlotValid = g_mfx.slotWritten[prevSlot];
    const bool shouldReset = g_mfx.forceResetNext || !g_mfx.hasHistory || !prevSlotValid || in->isLoading;
    const uint64_t frameIdx = g_mfx.frameCounter++;

#if MARATHON_HAS_METALFX_SDK
    id<MTLFXTemporalScaler> temporalScaler = g_mfx.temporalScaler;
    id<MTLFXSpatialScaler> spatialScaler = nil;
#else
    id temporalScaler = nil;
    id spatialScaler = nil;
#endif
    id<MTLTexture> modSpatialOutTex = nil;
    id appleFI = g_mfx.frameInterpolator;

    const bool useTemporal = (upscaleMode == MARATHON_IOS_MFX_TEMPORAL) && (temporalScaler != nil);
    const bool useSpatial = (upscaleMode == MARATHON_IOS_MFX_SPATIAL) ||
                            (upscaleMode == MARATHON_IOS_MFX_TEMPORAL && !useTemporal);
    const bool wantModSpatialDRS = MarathonIOS_IsModRuntimeActive() && useSpatial && !useTemporal &&
                                   (sceneTex.width <= outW && sceneTex.height <= outH) &&
                                   (sceneTex.width < outW || sceneTex.height < outH) &&
                                   (sceneTex.pixelFormat == MTLPixelFormatBGRA8Unorm);
    if (wantModSpatialDRS) {
        EnsureModSpatialScalerLocked(queue.device, outW, outH);
#if MARATHON_HAS_METALFX_SDK
        spatialScaler = g_mfx.spatialScaler;
#endif
        modSpatialOutTex = g_mfx.modSpatialOutputTex;
    }
    const bool fgAutoPaused = g_fgAutoPaused.load(std::memory_order_acquire) ||
                              MarathonIOS_IsReactiveNativeActive() ||
                              MarathonIOS_IsLowPowerModeEnabled();
    const bool fgEnabled = (fgWanted != MARATHON_IOS_FG_OFF) && !fgAutoPaused && (layer != nil);
    // Prefer ultra-light zero-write fused Metal 3 Bidir FG2x (<0.4ms Plume overhead!) over stacking
    // Apple's heavy MTLFXFrameInterpolator (+9-11ms) on top of MTLFXTemporalScaler when warm/high-res.
    const bool tryAppleFI = fgEnabled && (appleFI != nil) && (g_mfx.appleFiInterpRing[currSlot] != nil) && useTemporal &&
                            (MarathonIOS_GetThermalState() == 0) && (outW * outH <= 1850000u);

    const bool prevFgRuntime = g_fgRuntimeActive.exchange(fgEnabled, std::memory_order_acq_rel);
    if (prevFgRuntime != fgEnabled) {
        MarathonIOS_NotifyFrameGenChanged();
    }
    if (fgEnabled) {
        EnsurePacerThreadStarted();
    }

    id<MTLComputePipelineState> prepPSO = g_mfx.prepPSO;
    id<MTLComputePipelineState> luma4PSO = g_mfx.luma4PSO;
    id<MTLComputePipelineState> down2xPSO = g_mfx.down2xPSO;
    id<MTLComputePipelineState> flowCoarsePSO = g_mfx.flowCoarsePSO;
    id<MTLComputePipelineState> flowRefinePSO = g_mfx.flowRefinePSO;
    id<MTLComputePipelineState> motionPSO = g_mfx.motionPSO;
    id<MTLRenderPipelineState> compositePSO = g_mfx.compositePSO;
    id<MTLRenderPipelineState> interpCompositePSO = g_mfx.interpCompositePSO;

    id<MTLTexture> colorInputTex = g_mfx.colorInputTex;
    id<MTLTexture> depthFullTex = g_mfx.depthFullTex;
    id<MTLTexture> motionTex = g_mfx.motionTex;
    id<MTLTexture> currLuma4 = g_mfx.luma4Ring[pCurr];
    id<MTLTexture> prevLuma4 = g_mfx.luma4Ring[pPrev];
    id<MTLTexture> currDepth4 = g_mfx.depth4Ring[currSlot];
    id<MTLTexture> prevDepth4 = g_mfx.depth4Ring[prevSlot];
    id<MTLTexture> currLuma8 = g_mfx.luma8Ring[pCurr];
    id<MTLTexture> prevLuma8 = g_mfx.luma8Ring[pPrev];
    id<MTLTexture> flow8Tex = g_mfx.flow8Tex;
    id<MTLTexture> currFlow4 = g_mfx.flow4Ring[currSlot];
    id<MTLTexture> currUpscaled = g_mfx.upscaledRing[currSlot];
    id<MTLTexture> prevUpscaled = g_mfx.upscaledRing[prevSlot];
    id<MTLTexture> appleFiInterpTex = g_mfx.appleFiInterpRing[currSlot];
    id<MTLTexture> uiSnapshotTex = g_mfx.uiRing[currSlot];
    id<MTLTexture> dummyTex = g_mfx.dummyBlackTex;
    id<MTLTexture> dummyDepthTex = g_mfx.dummyDepthTex;
    id<MTLCommandQueue> pacerQueue = g_mfx.pacerQueue;
    id<MTLSharedEvent> sharedEvent = g_mfx.sharedEvent;
    MTLSharedEventListener *sharedEventListener = g_mfx.sharedEventListener;

    const uint32_t l4W = g_mfx.luma4W, l4H = g_mfx.luma4H;
    const uint32_t l8W = g_mfx.luma8W, l8H = g_mfx.luma8H;

    if (!g_mfx.loggedActiveMode) {
        g_mfx.loggedActiveMode = true;
        char buf[224];
        std::snprintf(buf, sizeof(buf),
                      "MetalFX active: %s | out=%ux%u (in=%ux%u) | FrameGen=%s | Present=%s",
                      useTemporal ? "MTLFXTemporalScaler" : (useSpatial ? "Spatial+CAS(BGRA8)" : "Native(BGRA8)"),
                      outW, outH, inW, inH,
                      tryAppleFI ? "AppleMTLFXFrameInterpolator(2x)" : (fgEnabled ? "FusedMetal3BidirFG(2x-ZeroWrite)" : (fgAutoPaused ? "AutoPaused" : "Off")),
                      deferredPresent ? (fgEnabled ? "SingleOwnerDeferredFIFO" : "LateAcquireDirect") : "PlumeDirect");
        MarathonIOS_LogLine("METAL_INFO", buf);
    }

    g_mfx.slotWritten[currSlot] = (useTemporal || fgEnabled);
    g_mfx.ringPrev = currSlot;
    g_mfx.ringWrite = (currSlot + 1u) % MetalFXPipelineState::kRingSlots;
    g_mfx.pyrWrite = pCurr ^ 1u;
    g_mfx.hasHistory = !in->isLoading && (useTemporal || fgEnabled);
    g_mfx.forceResetNext = false;
    os_unfair_lock_unlock(&g_mfx.lock);

    MfxCompositeParams cp{};
    cp.vpOffsetX = static_cast<float>(in->viewportOffsetX) / static_cast<float>(drwW);
    cp.vpOffsetY = static_cast<float>(in->viewportOffsetY) / static_cast<float>(drwH);
    cp.vpScaleX = static_cast<float>(drwW) / static_cast<float>(std::max<uint32_t>(1, outW));
    cp.vpScaleY = static_cast<float>(drwH) / static_cast<float>(std::max<uint32_t>(1, outH));
    cp.gamma = in->gamma;
    cp.sharpenStrength = useSpatial ? 0.36f : 0.0f;
    cp.applyGamma = 1u; // Gamma always applied once cleanly in final composite pass!
    cp.hasUi = (uiTex != nil) ? 1u : 0u;
    cp.flowW = l4W;
    cp.flowH = l4H;
    cp.interpT = 0.5f;
    cp.hasPrev = shouldReset ? 0u : 1u;
    cp.sceneCropX = in->sceneCropX;
    cp.sceneCropY = in->sceneCropY;
    cp.sceneCropW = (in->sceneCropW > 0.01f) ? in->sceneCropW : 1.0f;
    cp.sceneCropH = (in->sceneCropH > 0.01f) ? in->sceneCropH : 1.0f;

    // Mod-only zero-flash MTLFXSpatialScaler DRS pass (strictly bypassed on Vanilla -> activeSceneTex == sceneTex)
    id<MTLTexture> activeSceneTex = sceneTex;
#if MARATHON_HAS_METALFX_SDK
    if (@available(iOS 16.0, *)) {
        if (wantModSpatialDRS && spatialScaler != nil && modSpatialOutTex != nil &&
            sceneTex.width <= spatialScaler.inputWidth &&
            sceneTex.height <= spatialScaler.inputHeight) {
            spatialScaler.colorTexture = sceneTex;
            spatialScaler.outputTexture = modSpatialOutTex;
            spatialScaler.inputContentWidth = sceneTex.width;
            spatialScaler.inputContentHeight = sceneTex.height;
            spatialScaler.fence = nil;
            [spatialScaler encodeToCommandBuffer:cmdBuf];
            activeSceneTex = modSpatialOutTex;
            cp.sharpenStrength = 0.0f;
        }
    }
#endif

    auto registerSignalAndEnqueue = [&](id<MTLTexture> frameA, id<MTLTexture> frameB, bool hasB, bool useFusedA, id<MTLTexture> pacerUi) {
        const uint64_t signalVal = sharedEvent ? g_mfx.nextEventValue.fetch_add(1, std::memory_order_acq_rel) : 0;
        if (sharedEvent && signalVal > 0) {
            if (sharedEventListener) {
                [sharedEvent notifyListener:sharedEventListener
                                    atValue:signalVal
                                      block:^(id<MTLSharedEvent> ev, uint64_t val) {
                    (void)ev;
                    uint64_t prev = g_mfx.gpuCompletedEventValue.load(std::memory_order_relaxed);
                    while (val > prev && !g_mfx.gpuCompletedEventValue.compare_exchange_weak(prev, val, std::memory_order_release)) {}
                    {
                        std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
                    }
                    g_mfx.pacerCv.notify_all();
                }];
            }
            [cmdBuf encodeSignalEvent:sharedEvent value:signalVal];
            // Completion safety net: guarantees pacerCv ALWAYS wakes and sharedEvent NEVER deadlocks on CB error!
            id<MTLSharedEvent> evRef = sharedEvent;
            [cmdBuf addCompletedHandler:^(id<MTLCommandBuffer> _Nonnull completedCb) {
                if (completedCb.status == MTLCommandBufferStatusError && evRef && evRef.signaledValue < signalVal) {
                    evRef.signaledValue = signalVal;
                }
                uint64_t prev = g_mfx.gpuCompletedEventValue.load(std::memory_order_relaxed);
                while (signalVal > prev && !g_mfx.gpuCompletedEventValue.compare_exchange_weak(prev, signalVal, std::memory_order_release)) {}
                {
                    std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
                }
                g_mfx.pacerCv.notify_all();
            }];
        }

        int baseFps = 60, outFps = 120, mult = 2;
        ComputeEffectiveFGSchedule(fgWanted, g_baseFpsLimit.load(std::memory_order_acquire),
                                   MarathonIOS_GetThermalState(), baseFps, outFps, mult);
        if (outFps <= 0) outFps = 120;

        PacerFramePair pair{};
        pair.queue = pacerQueue ? pacerQueue : queue;
        pair.layer = layer;
        pair.sharedEvent = sharedEvent;
        pair.waitEventValue = signalVal;
        pair.compositePSO = compositePSO;
        pair.interpCompositePSO = interpCompositePSO;
        pair.frameATex = frameA;
        pair.frameBTex = hasB ? frameB : nil;
        pair.prevSceneTex = useFusedA ? prevUpscaled : nil;
        pair.flow4Tex = useFusedA ? currFlow4 : nil;
        pair.currDepth4Tex = useFusedA ? currDepth4 : nil;
        pair.prevDepth4Tex = useFusedA ? prevDepth4 : nil;
        pair.uiTex = pacerUi;
        pair.compParams = cp;
        pair.compParams.hasUi = (pacerUi != nil) ? 1u : 0u;
        pair.expectedW = drwW;
        pair.expectedH = drwH;
        pair.targetOutFps = outFps;
        pair.useFusedInterp = useFusedA;
        pair.hasFrameB = hasB;
        pair.valid = true;

        {
            std::lock_guard<std::mutex> lk(g_mfx.pacerMutex);
            pair.epoch = g_mfx.pacerEpoch.load(std::memory_order_acquire);
            if (g_mfx.queueCount >= MetalFXPipelineState::kPacerQueueCapacity) {
                g_mfx.queueHead = (g_mfx.queueHead + 1u) % MetalFXPipelineState::kPacerQueueCapacity;
                g_mfx.queueCount--;
                g_perf.pacerOverwritten.fetch_add(1, std::memory_order_relaxed);
            }
            const uint32_t tail = (g_mfx.queueHead + g_mfx.queueCount) % MetalFXPipelineState::kPacerQueueCapacity;
            g_mfx.pairQueue[tail] = pair;
            g_mfx.queueCount++;
            g_perf.pacerSubmitted.fetch_add(1, std::memory_order_relaxed);
        }
        g_mfx.pacerCv.notify_all();
    };

    auto encodeLateDirectPresent = [&](id<MTLTexture> outScene, id<MTLTexture> outUi) -> bool {
        if (!layer || !compositePSO || !outScene) {
            if (!layer) g_perf.pacerNoLayer.fetch_add(1, std::memory_order_relaxed);
            return false;
        }
        @autoreleasepool {
            std::lock_guard<std::mutex> presentLk(g_mfx.layerPresentMutex);
            if (g_mfxSuspended.load(std::memory_order_acquire)) {
                return false;
            }
            const double tDrw0 = MonotonicNowSec();
            id<CAMetalDrawable> lateDrawable = [layer nextDrawable];
            const uint64_t drwUs = static_cast<uint64_t>(std::max(0.0, (MonotonicNowSec() - tDrw0) * 1e6));
            g_perf.pacerNextDrwSumUs.fetch_add(drwUs, std::memory_order_relaxed);
            g_perf.pacerNextDrwCount.fetch_add(1, std::memory_order_relaxed);
            uint64_t curMax = g_perf.pacerNextDrwMaxUs.load(std::memory_order_relaxed);
            while (drwUs > curMax && !g_perf.pacerNextDrwMaxUs.compare_exchange_weak(curMax, drwUs, std::memory_order_relaxed)) {}

            if (!lateDrawable || !lateDrawable.texture) {
                g_perf.pacerNoDrawable.fetch_add(1, std::memory_order_relaxed);
                if (g_perf.diagEventBudget.fetch_add(1, std::memory_order_relaxed) < 16) {
                    char msg[160];
                    std::snprintf(msg, sizeof(msg), "late-acquire nextDrawable returned nil after %.2fms (layerMaxDrw=%lu)",
                                  drwUs / 1000.0, (unsigned long)layer.maximumDrawableCount);
                    MarathonIOS_PerfLogEvent("LATE_DRW", msg);
                }
                return false;
            }

            MfxCompositeParams localCp = cp;
            localCp.hasUi = (outUi != nil) ? 1u : 0u;
            const bool sizeMismatch = (lateDrawable.texture.width != drwW || lateDrawable.texture.height != drwH);
            if (sizeMismatch) {
                g_perf.pacerSizeMismatch.fetch_add(1, std::memory_order_relaxed);
                localCp.vpOffsetX = 0.0f;
                localCp.vpOffsetY = 0.0f;
                localCp.vpScaleX = 1.0f;
                localCp.vpScaleY = 1.0f;
            }

            EncodeCompositeToDrawable(cmdBuf, lateDrawable.texture, compositePSO, outScene, outUi, localCp);
            [cmdBuf presentDrawable:lateDrawable];
            [cmdBuf addScheduledHandler:^(id<MTLCommandBuffer> _Nonnull cb) {
                (void)cb;
                MarathonIOS_PerfRecordPlumePresent();
            }];
            return true;
        }
    };

    // -------------------------------------------------------------------------
    // FAST PATH: Spatial/Native with FrameGen OFF (or AutoPaused) -> ZERO compute passes, ZERO motion pyramid!
    // -------------------------------------------------------------------------
    if (!useTemporal && !fgEnabled) {
        g_activeBackendCode.store(useSpatial ? 1 : 0, std::memory_order_relaxed);
        if (!deferredPresent && drawableTex) {
            EncodeCompositeToDrawable(cmdBuf, drawableTex, compositePSO, activeSceneTex, uiTex, cp);
        } else if (layer) {
            // Transition frame safety: if FG2x just handed back ownership to direct presentation mid-frame,
            // drain any remaining pacer presentation BEFORE acquiring lateDrawable so we NEVER present
            // an unrendered/black drawable or drop the transition frame!
            if (prevFgRuntime) {
                DrainPacerInFlight(/*waitGpu=*/true);
            }
            if (!encodeLateDirectPresent(activeSceneTex, uiTex)) {
                std::this_thread::sleep_for(std::chrono::milliseconds(2));
                encodeLateDirectPresent(activeSceneTex, uiTex);
            }
        }
        (void)frameIdx;
        return true;
    }

    // -------------------------------------------------------------------------
    // PASS 1..3: Hardware BGRA8Unorm Blit (0.08ms) + 1/4-res Luma/Depth (0.04ms) + Ultra-Fast Diamond Pyramid Flow (~0.2ms)!
    // -------------------------------------------------------------------------
    id<MTLTexture> fgSourceTex = useTemporal ? sceneTex : activeSceneTex;
    const bool needFullMotion = useTemporal || tryAppleFI;
    const bool canDirectBlit = !useTemporal && !needFullMotion &&
                               fgSourceTex.width == currUpscaled.width &&
                               fgSourceTex.height == currUpscaled.height &&
                               fgSourceTex.pixelFormat == currUpscaled.pixelFormat;

    bool pacerHasUi = false;
    {
        // Combine fgSourceTex -> currUpscaled blit AND uiTex -> uiSnapshotTex blit into ONE zero-overhead blit encoder!
        const bool needUiBlit = fgEnabled && uiTex != nil && uiSnapshotTex != nil &&
                                uiTex.width == uiSnapshotTex.width && uiTex.height == uiSnapshotTex.height &&
                                uiTex.pixelFormat == uiSnapshotTex.pixelFormat;
        if (canDirectBlit || needUiBlit) {
            id<MTLBlitCommandEncoder> blit = [cmdBuf blitCommandEncoder];
            if (blit) {
                if (canDirectBlit) {
                    [blit copyFromTexture:fgSourceTex sourceSlice:0 sourceLevel:0
                             sourceOrigin:MTLOriginMake(0, 0, 0)
                               sourceSize:MTLSizeMake(fgSourceTex.width, fgSourceTex.height, 1)
                                toTexture:currUpscaled destinationSlice:0 destinationLevel:0
                        destinationOrigin:MTLOriginMake(0, 0, 0)];
                }
                if (needUiBlit) {
                    [blit copyFromTexture:uiTex sourceSlice:0 sourceLevel:0
                             sourceOrigin:MTLOriginMake(0, 0, 0)
                               sourceSize:MTLSizeMake(uiTex.width, uiTex.height, 1)
                                toTexture:uiSnapshotTex destinationSlice:0 destinationLevel:0
                        destinationOrigin:MTLOriginMake(0, 0, 0)];
                    pacerHasUi = true;
                }
                [blit endEncoding];
            }
        }
    }

    {
        id<MTLComputeCommandEncoder> comp = [cmdBuf computeCommandEncoder];
        if (comp) {
            MTLSize tg = MTLSizeMake(16, 16, 1);

            if (canDirectBlit) {
                // 1b. Ultra-fast 1/4-res luma & depth builder (16x fewer threads -> ~0.04ms!)
                MfxLuma4Params lp{ l4W, l4H, (depthTex != nil) ? 1u : 0u, 0u };
                [comp setComputePipelineState:luma4PSO];
                [comp setTexture:fgSourceTex atIndex:0];
                [comp setTexture:(depthTex != nil ? depthTex : dummyTex) atIndex:1];
                [comp setTexture:currLuma4 atIndex:2];
                [comp setTexture:currDepth4 atIndex:3];
                [comp setBytes:&lp length:sizeof(lp) atIndex:0];
                [comp dispatchThreads:MTLSizeMake(l4W, l4H, 1) threadsPerThreadgroup:tg];
            } else {
                // 1a. Temporal / mismatched-size scene prep
                MfxPrepParams pp{};
                pp.dstWidth = useTemporal ? inW : outW;
                pp.dstHeight = useTemporal ? inH : outH;
                pp.luma4Width = l4W;
                pp.luma4Height = l4H;
                pp.hasDepth = (depthTex != nil) ? 1u : 0u;
                pp.writeFullDepth = needFullMotion ? 1u : 0u;
                pp.writeLuma4 = 1u;

                [comp setComputePipelineState:prepPSO];
                [comp setTexture:fgSourceTex atIndex:0];
                [comp setTexture:(depthTex != nil ? depthTex : dummyTex) atIndex:1];
                [comp setTexture:(useTemporal && colorInputTex != nil ? colorInputTex : currUpscaled) atIndex:2];
                [comp setTexture:(depthFullTex != nil ? depthFullTex : dummyDepthTex) atIndex:3];
                [comp setTexture:currLuma4 atIndex:4];
                [comp setTexture:currDepth4 atIndex:5];
                [comp setBytes:&pp length:sizeof(pp) atIndex:0];
                [comp dispatchThreads:MTLSizeMake(pp.dstWidth, pp.dstHeight, 1) threadsPerThreadgroup:tg];
            }

            // 2. Downsample 1/4 luma -> 1/8 luma
            MfxDownParams d8{ l8W, l8H };
            [comp setComputePipelineState:down2xPSO];
            [comp setTexture:currLuma4 atIndex:0];
            [comp setTexture:currLuma8 atIndex:1];
            [comp setBytes:&d8 length:sizeof(d8) atIndex:0];
            [comp dispatchThreads:MTLSizeMake(l8W, l8H, 1) threadsPerThreadgroup:tg];

            // 3a. Coarse 1/8 3-step diamond flow search (6x fewer texture reads!)
            MfxMotionParams mp{};
            mp.currW = l8W;
            mp.currH = l8H;
            mp.flowW = l4W;
            mp.flowH = l4H;
            mp.hasPrev = shouldReset ? 0u : 1u;
            mp.hasCameraMatrices = 0u;
            if (!shouldReset && in->hasValidCameraMatrices) {
                float invCurr[16];
                if (Invert4x4(in->currViewProj, invCurr)) {
                    Mul4x4(in->prevViewProj, invCurr, mp.currToPrevClip);
                    mp.hasCameraMatrices = 1u;
                }
            }

            if (mp.hasCameraMatrices == 0u) {
                [comp setComputePipelineState:flowCoarsePSO];
                [comp setTexture:currLuma8 atIndex:0];
                [comp setTexture:prevLuma8 atIndex:1];
                [comp setTexture:flow8Tex atIndex:2];
                [comp setBytes:&mp length:sizeof(mp) atIndex:0];
                [comp dispatchThreads:MTLSizeMake(l8W, l8H, 1) threadsPerThreadgroup:tg];

                // 3b. Depth-guarded 1/4 cross flow refine -> writes into ring-buffered flow4Ring[currSlot]
                mp.currW = l4W;
                mp.currH = l4H;
                [comp setComputePipelineState:flowRefinePSO];
                [comp setTexture:currLuma4 atIndex:0];
                [comp setTexture:prevLuma4 atIndex:1];
                [comp setTexture:flow8Tex atIndex:2];
                [comp setTexture:currDepth4 atIndex:3];
                [comp setTexture:prevDepth4 atIndex:4];
                [comp setTexture:currFlow4 atIndex:5];
                [comp setBytes:&mp length:sizeof(mp) atIndex:0];
                [comp dispatchThreads:MTLSizeMake(l4W, l4H, 1) threadsPerThreadgroup:tg];
            }

            // 3c. Expand to full-res RG16Float motionTex ONLY if Apple MTLFXTemporalScaler / Apple FI needs it
            if (needFullMotion) {
                mp.currW = inW;
                mp.currH = inH;
                [comp setComputePipelineState:motionPSO];
                [comp setTexture:currFlow4 atIndex:0];
                [comp setTexture:depthFullTex atIndex:1];
                [comp setTexture:motionTex atIndex:2];
                [comp setBytes:&mp length:sizeof(mp) atIndex:0];
                [comp dispatchThreads:MTLSizeMake(inW, inH, 1) threadsPerThreadgroup:tg];
            }
            [comp endEncoding];
        }
    }

    // -------------------------------------------------------------------------
    // PASS 4: Apple MTLFXTemporalScaler (only when user explicitly chose Temporal mode)
    // -------------------------------------------------------------------------
    const float jitterX = in->cameraJitterApplied ? in->jitterOffsetX : 0.0f;
    const float jitterY = in->cameraJitterApplied ? in->jitterOffsetY : 0.0f;

#if MARATHON_HAS_METALFX_SDK
    if (@available(iOS 16.0, *)) {
        if (useTemporal && temporalScaler) {
            temporalScaler.colorTexture = colorInputTex;
            temporalScaler.depthTexture = depthFullTex;
            temporalScaler.motionTexture = motionTex;
            temporalScaler.outputTexture = currUpscaled;
            temporalScaler.jitterOffsetX = jitterX;
            temporalScaler.jitterOffsetY = jitterY;
            temporalScaler.motionVectorScaleX = 1.0f;
            temporalScaler.motionVectorScaleY = 1.0f;
            temporalScaler.depthReversed = NO;
            temporalScaler.reset = shouldReset ? YES : NO;
            temporalScaler.fence = nil;
            [temporalScaler encodeToCommandBuffer:cmdBuf];
        }
    }
#endif

    // -------------------------------------------------------------------------
    // PASS 5: Two-Tier Hardware 2x Frame Generation
    //   - Tier 1 (Cold Temporal): Apple MTLFXFrameInterpolator -> appleFiInterpTex
    //   - Tier 2 (Primary A18 Pro Path): ZERO-WRITE Fused Metal 3 Bidir FG2x executed directly
    //     inside the Pacer's TBDR tile pass (ZERO full-res compute pass on Plume's command buffer!)
    // -------------------------------------------------------------------------
    id<MTLTexture> immediateScene = currUpscaled;
    bool didInterpolate = false;
    bool useFusedPacerInterp = false;
    bool usedAppleFI = false;

    if (fgEnabled && !shouldReset) {
        if (tryAppleFI && appleFI && appleFiInterpTex) {
            @try {
                if ([appleFI respondsToSelector:@selector(setColorTexture:)]) {
                    ((void (*)(id, SEL, id))objc_msgSend)(appleFI, @selector(setColorTexture:), currUpscaled);
                }
                if ([appleFI respondsToSelector:@selector(setPrevColorTexture:)]) {
                    ((void (*)(id, SEL, id))objc_msgSend)(appleFI, @selector(setPrevColorTexture:), prevUpscaled);
                }
                if ([appleFI respondsToSelector:@selector(setDepthTexture:)]) {
                    ((void (*)(id, SEL, id))objc_msgSend)(appleFI, @selector(setDepthTexture:), depthFullTex);
                }
                if ([appleFI respondsToSelector:@selector(setMotionTexture:)]) {
                    ((void (*)(id, SEL, id))objc_msgSend)(appleFI, @selector(setMotionTexture:), motionTex);
                }
                if ([appleFI respondsToSelector:@selector(setOutputTexture:)]) {
                    ((void (*)(id, SEL, id))objc_msgSend)(appleFI, @selector(setOutputTexture:), appleFiInterpTex);
                }
                if ([appleFI respondsToSelector:@selector(setUiTexture:)]) {
                    ((void (*)(id, SEL, id))objc_msgSend)(appleFI, @selector(setUiTexture:), nil);
                }
                if ([appleFI respondsToSelector:@selector(setIsUITextureComposited:)]) {
                    ((void (*)(id, SEL, BOOL))objc_msgSend)(appleFI, @selector(setIsUITextureComposited:), NO);
                }
                if ([appleFI respondsToSelector:@selector(setMotionVectorScaleX:)]) {
                    ((void (*)(id, SEL, float))objc_msgSend)(appleFI, @selector(setMotionVectorScaleX:), 1.0f);
                }
                if ([appleFI respondsToSelector:@selector(setMotionVectorScaleY:)]) {
                    ((void (*)(id, SEL, float))objc_msgSend)(appleFI, @selector(setMotionVectorScaleY:), 1.0f);
                }
                if ([appleFI respondsToSelector:@selector(setDeltaTime:)]) {
                    const float dt = std::clamp(in->deltaTimeSec > 0.001f ? in->deltaTimeSec : (1.0f / 60.0f), 0.004f, 0.10f);
                    ((void (*)(id, SEL, float))objc_msgSend)(appleFI, @selector(setDeltaTime:), dt);
                }
                if ([appleFI respondsToSelector:@selector(setIsDepthReversed:)]) {
                    ((void (*)(id, SEL, BOOL))objc_msgSend)(appleFI, @selector(setIsDepthReversed:), NO);
                }
                if ([appleFI respondsToSelector:@selector(setShouldResetHistory:)]) {
                    ((void (*)(id, SEL, BOOL))objc_msgSend)(appleFI, @selector(setShouldResetHistory:), NO);
                }
                if ([appleFI respondsToSelector:@selector(setFence:)]) {
                    ((void (*)(id, SEL, id))objc_msgSend)(appleFI, @selector(setFence:), nil);
                }
                if ([appleFI respondsToSelector:@selector(encodeToCommandBuffer:)]) {
                    ((void (*)(id, SEL, id))objc_msgSend)(appleFI, @selector(encodeToCommandBuffer:), cmdBuf);
                    immediateScene = appleFiInterpTex;
                    didInterpolate = true;
                    usedAppleFI = true;
                }
            } @catch (NSException *ex) {
                MarathonIOS_LogLine("METAL_WARN", ex.reason ? ex.reason.UTF8String : "Apple MTLFXFrameInterpolator failed -> seamlessly using Fused Metal 3 Bidir FG2x");
                os_unfair_lock_lock(&g_mfx.lock);
                g_mfx.frameInterpolator = nil;
                g_mfx.appleFiSupported = false;
                os_unfair_lock_unlock(&g_mfx.lock);
                g_appleFiSupported.store(false, std::memory_order_release);
            }
        }

        // Tier 2 (GUARANTEED Zero-Write 2x FrameGen on A18 Pro): Fused on Pacer Frame A!
        if (!didInterpolate && deferredPresent && interpCompositePSO != nil) {
            didInterpolate = true;
            useFusedPacerInterp = true;
        }
    }

    // Update active backend badge for ShowFPS overlay
    int backendCode = 0;
    if (didInterpolate) {
        if (usedAppleFI) backendCode = useTemporal ? 3 : 4;
        else if (useTemporal) backendCode = 5;
        else if (useSpatial) backendCode = 6;
        else backendCode = 7;
    } else {
        if (useTemporal) backendCode = 2;
        else if (useSpatial) backendCode = 1;
        else backendCode = 0;
    }
    g_activeBackendCode.store(backendCode, std::memory_order_relaxed);

    // -------------------------------------------------------------------------
    // PASS 6: Single-Owner Deferred FIFO (FG2x), Late-Acquire Direct (60Hz MetalFX), or Plume Direct
    // -------------------------------------------------------------------------
    if (deferredPresent && fgEnabled) {
        // Plume holds ZERO CAMetalDrawables! Pacer thread waits on sharedEvent, then presents:
        //   Frame A (zero-write fused interp or appleFiInterpTex) immediately + Frame B (currUpscaled) at +8.33ms!
        registerSignalAndEnqueue(immediateScene, currUpscaled, didInterpolate, useFusedPacerInterp, pacerHasUi ? uiSnapshotTex : nil);
    } else if (deferredPresent && layer) {
        // Late-Acquire Single-CB Direct Present (e.g. 60Hz Temporal upscaling or AutoPaused FG):
        encodeLateDirectPresent(immediateScene, uiTex);
    } else if (drawableTex) {
        // Single-owner transition frame (Plume already acquired CAMetalDrawable before FG toggled ON):
        // composite cleanly onto Plume's drawable and NEVER also enqueue Pacer on the same frame!
        EncodeCompositeToDrawable(cmdBuf, drawableTex, compositePSO, immediateScene, uiTex, cp);
    }

    (void)frameIdx;
    return true;
}

} // extern "C"
`;
}

export function generateBcDecodeHeader(): string {
  return `// Clean-room Software BC1-BC7 (DXT1/DXT3/DXT5/ATI1/ATI2/BC6H/BC7) Texture Decoder for iOS Metal
// Used ONLY on Apple GPUs where MTLDevice.supportsBCTextureCompression == NO
// (Apple A13 / A14 / A15 / A16: iPhone 11..15, SE 2/3, iPad 9/10/Air 4/mini 6/A16).
// On Apple9 (iPhone 15 Pro / 16 series) and M1-M4 iPads, hardware BC decompression is used directly (0% CPU overhead).
#pragma once

#include <algorithm>
#include <cstdint>
#include <cstring>

namespace marathon_ios {

enum class BCFormat : uint8_t {
    None = 0,
    BC1_UNORM,
    BC1_SRGB,
    BC2_UNORM,
    BC2_SRGB,
    BC3_UNORM,
    BC3_SRGB,
    BC4_UNORM,
    BC4_SNORM,
    BC5_UNORM,
    BC5_SNORM,
    BC6H_UF16,
    BC6H_SF16,
    BC7_UNORM,
    BC7_SRGB
};

static inline uint32_t GetBCDecodedBytesPerPixel(BCFormat fmt) {
    switch (fmt) {
        case BCFormat::BC4_UNORM:
        case BCFormat::BC4_SNORM:
            return 1;
        case BCFormat::BC5_UNORM:
        case BCFormat::BC5_SNORM:
            return 2;
        case BCFormat::BC6H_UF16:
        case BCFormat::BC6H_SF16:
            return 8; // RGBA16Float
        case BCFormat::None:
            return 0;
        default:
            return 4; // RGBA8
    }
}

static inline uint32_t GetBCBlockBytes(BCFormat fmt) {
    switch (fmt) {
        case BCFormat::BC1_UNORM:
        case BCFormat::BC1_SRGB:
        case BCFormat::BC4_UNORM:
        case BCFormat::BC4_SNORM:
            return 8;
        case BCFormat::None:
            return 0;
        default:
            return 16;
    }
}

namespace detail {

static inline uint16_t ReadU16LE(const uint8_t* p) {
    return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
}

static inline uint32_t ReadU32LE(const uint8_t* p) {
    return static_cast<uint32_t>(p[0]) |
           (static_cast<uint32_t>(p[1]) << 8) |
           (static_cast<uint32_t>(p[2]) << 16) |
           (static_cast<uint32_t>(p[3]) << 24);
}

static inline uint64_t ReadU64LE(const uint8_t* p) {
    return static_cast<uint64_t>(ReadU32LE(p)) |
           (static_cast<uint64_t>(ReadU32LE(p + 4)) << 32);
}

struct BitReader128 {
    uint64_t lo;
    uint64_t hi;
    uint32_t pos;

    explicit BitReader128(const uint8_t* block)
        : lo(ReadU64LE(block)), hi(ReadU64LE(block + 8)), pos(0) {}

    uint32_t Read(uint32_t bits) {
        if (bits == 0) return 0;
        uint32_t val = 0;
        if (pos < 64) {
            if (pos + bits <= 64) {
                val = static_cast<uint32_t>((lo >> pos) & ((1ULL << bits) - 1ULL));
            } else {
                const uint32_t loBits = 64 - pos;
                const uint32_t hiBits = bits - loBits;
                val = static_cast<uint32_t>(lo >> pos) |
                      (static_cast<uint32_t>(hi & ((1ULL << hiBits) - 1ULL)) << loBits);
            }
        } else {
            val = static_cast<uint32_t>((hi >> (pos - 64)) & ((1ULL << bits) - 1ULL));
        }
        pos += bits;
        return val;
    }

    uint32_t PeekAt(uint32_t bitPos, uint32_t bits) const {
        if (bits == 0) return 0;
        if (bitPos < 64) {
            if (bitPos + bits <= 64) {
                return static_cast<uint32_t>((lo >> bitPos) & ((1ULL << bits) - 1ULL));
            }
            const uint32_t loBits = 64 - bitPos;
            const uint32_t hiBits = bits - loBits;
            return static_cast<uint32_t>(lo >> bitPos) |
                   (static_cast<uint32_t>(hi & ((1ULL << hiBits) - 1ULL)) << loBits);
        }
        return static_cast<uint32_t>((hi >> (bitPos - 64)) & ((1ULL << bits) - 1ULL));
    }
};

static inline void DecodeRGB565(uint16_t c, uint8_t& r, uint8_t& g, uint8_t& b) {
    const uint32_t r5 = (c >> 11) & 0x1F;
    const uint32_t g6 = (c >> 5) & 0x3F;
    const uint32_t b5 = c & 0x1F;
    r = static_cast<uint8_t>((r5 << 3) | (r5 >> 2));
    g = static_cast<uint8_t>((g6 << 2) | (g6 >> 4));
    b = static_cast<uint8_t>((b5 << 3) | (b5 >> 2));
}

static inline void DecodeBC1Block(const uint8_t* src, uint8_t outRGBA[16 * 4], bool forceFourColor) {
    const uint16_t c0 = ReadU16LE(src);
    const uint16_t c1 = ReadU16LE(src + 2);
    const uint32_t indices = ReadU32LE(src + 4);

    uint8_t pal[4][4];
    DecodeRGB565(c0, pal[0][0], pal[0][1], pal[0][2]);
    pal[0][3] = 255;
    DecodeRGB565(c1, pal[1][0], pal[1][1], pal[1][2]);
    pal[1][3] = 255;

    if (forceFourColor || c0 > c1) {
        pal[2][0] = static_cast<uint8_t>((2 * pal[0][0] + pal[1][0] + 1) / 3);
        pal[2][1] = static_cast<uint8_t>((2 * pal[0][1] + pal[1][1] + 1) / 3);
        pal[2][2] = static_cast<uint8_t>((2 * pal[0][2] + pal[1][2] + 1) / 3);
        pal[2][3] = 255;
        pal[3][0] = static_cast<uint8_t>((pal[0][0] + 2 * pal[1][0] + 1) / 3);
        pal[3][1] = static_cast<uint8_t>((pal[0][1] + 2 * pal[1][1] + 1) / 3);
        pal[3][2] = static_cast<uint8_t>((pal[0][2] + 2 * pal[1][2] + 1) / 3);
        pal[3][3] = 255;
    } else {
        pal[2][0] = static_cast<uint8_t>((pal[0][0] + pal[1][0]) >> 1);
        pal[2][1] = static_cast<uint8_t>((pal[0][1] + pal[1][1]) >> 1);
        pal[2][2] = static_cast<uint8_t>((pal[0][2] + pal[1][2]) >> 1);
        pal[2][3] = 255;
        pal[3][0] = 0;
        pal[3][1] = 0;
        pal[3][2] = 0;
        pal[3][3] = 0;
    }

    for (uint32_t i = 0; i < 16; ++i) {
        const uint32_t idx = (indices >> (i * 2)) & 0x3u;
        outRGBA[i * 4 + 0] = pal[idx][0];
        outRGBA[i * 4 + 1] = pal[idx][1];
        outRGBA[i * 4 + 2] = pal[idx][2];
        outRGBA[i * 4 + 3] = pal[idx][3];
    }
}

static inline void DecodeBC4UnormBlock(const uint8_t* src, uint8_t outR[16]) {
    const uint32_t a0 = src[0];
    const uint32_t a1 = src[1];
    uint8_t lut[8];
    lut[0] = static_cast<uint8_t>(a0);
    lut[1] = static_cast<uint8_t>(a1);
    if (a0 > a1) {
        for (uint32_t i = 1; i <= 6; ++i) {
            lut[i + 1] = static_cast<uint8_t>(((7 - i) * a0 + i * a1 + 3) / 7);
        }
    } else {
        for (uint32_t i = 1; i <= 4; ++i) {
            lut[i + 1] = static_cast<uint8_t>(((5 - i) * a0 + i * a1 + 2) / 5);
        }
        lut[6] = 0;
        lut[7] = 255;
    }
    uint64_t bits = 0;
    for (uint32_t b = 0; b < 6; ++b) {
        bits |= static_cast<uint64_t>(src[2 + b]) << (b * 8);
    }
    for (uint32_t i = 0; i < 16; ++i) {
        outR[i] = lut[(bits >> (i * 3)) & 0x7u];
    }
}

static inline void DecodeBC4SnormBlock(const uint8_t* src, uint8_t outR[16]) {
    int32_t a0 = static_cast<int8_t>(src[0]);
    int32_t a1 = static_cast<int8_t>(src[1]);
    if (a0 == -128) a0 = -127;
    if (a1 == -128) a1 = -127;
    int8_t lut[8];
    lut[0] = static_cast<int8_t>(a0);
    lut[1] = static_cast<int8_t>(a1);
    if (a0 > a1) {
        for (int32_t i = 1; i <= 6; ++i) {
            const int32_t num = (7 - i) * a0 + i * a1;
            const int32_t v = (num >= 0) ? ((num + 3) / 7) : ((num - 3) / 7);
            lut[i + 1] = static_cast<int8_t>(std::clamp(v, -127, 127));
        }
    } else {
        for (int32_t i = 1; i <= 4; ++i) {
            const int32_t num = (5 - i) * a0 + i * a1;
            const int32_t v = (num >= 0) ? ((num + 2) / 5) : ((num - 2) / 5);
            lut[i + 1] = static_cast<int8_t>(std::clamp(v, -127, 127));
        }
        lut[6] = -127;
        lut[7] = 127;
    }
    uint64_t bits = 0;
    for (uint32_t b = 0; b < 6; ++b) {
        bits |= static_cast<uint64_t>(src[2 + b]) << (b * 8);
    }
    for (uint32_t i = 0; i < 16; ++i) {
        outR[i] = static_cast<uint8_t>(lut[(bits >> (i * 3)) & 0x7u]);
    }
}

static inline void DecodeBC2Block(const uint8_t* src, uint8_t outRGBA[16 * 4]) {
    DecodeBC1Block(src + 8, outRGBA, true);
    const uint64_t alphaBits = ReadU64LE(src);
    for (uint32_t i = 0; i < 16; ++i) {
        const uint32_t nib = static_cast<uint32_t>((alphaBits >> (i * 4)) & 0xFu);
        outRGBA[i * 4 + 3] = static_cast<uint8_t>((nib << 4) | nib);
    }
}

static inline void DecodeBC3Block(const uint8_t* src, uint8_t outRGBA[16 * 4]) {
    DecodeBC1Block(src + 8, outRGBA, true);
    uint8_t alpha[16];
    DecodeBC4UnormBlock(src, alpha);
    for (uint32_t i = 0; i < 16; ++i) {
        outRGBA[i * 4 + 3] = alpha[i];
    }
}

static inline void DecodeBC5Block(const uint8_t* src, uint8_t outRG[16 * 2], bool isSigned) {
    uint8_t ch0[16];
    uint8_t ch1[16];
    if (isSigned) {
        DecodeBC4SnormBlock(src, ch0);
        DecodeBC4SnormBlock(src + 8, ch1);
    } else {
        DecodeBC4UnormBlock(src, ch0);
        DecodeBC4UnormBlock(src + 8, ch1);
    }
    for (uint32_t i = 0; i < 16; ++i) {
        outRG[i * 2 + 0] = ch0[i];
        outRG[i * 2 + 1] = ch1[i];
    }
}

// Direct3D 11 / Khronos BPTC 2-subset (64 entries, 1 bit/texel) & 3-subset (64 entries, 2 bits/texel) partition tables
static constexpr uint16_t kBPTCPartition2[64] = {
    0xCCCC, 0x8888, 0xEEEE, 0xECC8, 0xC880, 0xFEEC, 0xFEC8, 0xEC80,
    0xC800, 0xFFEC, 0xFE80, 0xE800, 0xFFE8, 0xFF00, 0xFFF0, 0xF000,
    0xF710, 0x008E, 0x7100, 0x08CE, 0x008C, 0x7310, 0x3100, 0x8CCE,
    0x088C, 0x3110, 0x6666, 0x366C, 0x17E8, 0x0FF0, 0x718E, 0x399C,
    0xAAAA, 0xF0F0, 0x5A5A, 0x33CC, 0x3C3C, 0x55AA, 0x9696, 0xA55A,
    0x73CE, 0x13C8, 0x324C, 0x3BDC, 0x6996, 0xC33C, 0x9966, 0x0660,
    0x0272, 0x04E4, 0x4E40, 0x2720, 0xC936, 0x936C, 0x39C6, 0x639C,
    0x9336, 0x9CC6, 0x817E, 0xE718, 0xCCF0, 0x0FCC, 0x7744, 0xEE22
};

static constexpr uint32_t kBPTCPartition3[64] = {
    0xAA685050u, 0x6A5A5040u, 0x5A5A4200u, 0x5450A0A8u,
    0xA5A50000u, 0xA0A05050u, 0x5555A0A0u, 0x5A5A5050u,
    0xAA550000u, 0xAA555500u, 0xAAAA5500u, 0x90909090u,
    0x94949494u, 0xA4A4A4A4u, 0xA9A59450u, 0x2A0A4250u,
    0xA5945040u, 0x0A425054u, 0xA5A5A500u, 0x55A0A0A0u,
    0xA8A85454u, 0x6A6A4040u, 0xA4A45000u, 0x1A1A0500u,
    0x0050A4A4u, 0xAAA59090u, 0x14696914u, 0x69691400u,
    0xA08585A0u, 0xAA821414u, 0x50A4A450u, 0x6A5A0200u,
    0xA9A58000u, 0x5090A0A8u, 0xA8A09050u, 0x24242424u,
    0x00AA5500u, 0x24924924u, 0x24499224u, 0x50A50A50u,
    0x500AA550u, 0xAAAA4444u, 0x66660000u, 0xA5A0A5A0u,
    0x50A050A0u, 0x69286928u, 0x44AAAA44u, 0x66666600u,
    0xAA444444u, 0x54A854A8u, 0x95809580u, 0x96969600u,
    0xA85454A8u, 0x80959580u, 0xAA141414u, 0x96960000u,
    0xAAAA1414u, 0xA05050A0u, 0xA0A5A5A0u, 0x96000000u,
    0x40804080u, 0xA9A8A9A8u, 0xAAAAAA44u, 0x2A4A5254u
};

static constexpr uint8_t kBPTCAnchor2[64] = {
    15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15,
    15,  2,  8,  2,  2,  8,  8, 15,  2,  8,  2,  2,  8,  8,  2,  2,
    15, 15,  6,  8,  2,  8, 15, 15,  2,  8,  2,  2,  2, 15, 15,  6,
     6,  2,  6,  8, 15, 15,  2,  2, 15, 15, 15, 15, 15,  2,  2, 15
};

static constexpr uint8_t kBPTCAnchor3_2[64] = {
     3,  3, 15, 15,  8,  3, 15, 15,  8,  8,  6,  6,  6,  5,  3,  3,
     3,  3,  8, 15,  3,  3,  6, 10,  5,  8,  8,  6,  8,  5, 15, 15,
     8, 15,  3,  5,  6, 10,  8, 15, 15,  3, 15,  5, 15, 15, 15, 15,
     3, 15,  5,  5,  5,  8,  5, 10,  5, 10,  8, 13, 15, 12,  3,  3
};

static constexpr uint8_t kBPTCAnchor3_3[64] = {
    15,  8,  8,  3, 15, 15,  3,  8, 15, 15, 15, 15, 15, 15, 15,  8,
    15,  8, 15,  3, 15,  8, 15,  8,  3, 15,  6, 10, 15, 15, 10,  8,
    15,  3, 15, 10, 10,  8,  9, 10,  6, 15,  8, 15,  3,  6,  6,  8,
    15,  3, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15,  3, 15, 15,  8
};

static constexpr uint8_t kBPTCWeights2[4]  = { 0, 21, 43, 64 };
static constexpr uint8_t kBPTCWeights3[8]  = { 0, 9, 18, 27, 37, 46, 55, 64 };
static constexpr uint8_t kBPTCWeights4[16] = { 0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64 };

static inline uint8_t BPTCInterpolate(uint32_t e0, uint32_t e1, uint32_t idx, uint32_t indexBits) {
    uint32_t w = 0;
    if (indexBits == 2) w = kBPTCWeights2[idx & 3u];
    else if (indexBits == 3) w = kBPTCWeights3[idx & 7u];
    else w = kBPTCWeights4[idx & 15u];
    return static_cast<uint8_t>((((64u - w) * e0 + w * e1 + 32u) >> 6));
}

static inline uint8_t BC7Unquantize(uint32_t val, uint32_t bits) {
    val <<= (8u - bits);
    return static_cast<uint8_t>(val | (val >> bits));
}

static inline void DecodeBC7Block(const uint8_t* src, uint8_t outRGBA[16 * 4]) {
    const uint8_t firstByte = src[0];
    if (firstByte == 0) {
        std::memset(outRGBA, 0, 16 * 4);
        return;
    }

    uint32_t mode = 0;
    while (((firstByte >> mode) & 1u) == 0u) {
        ++mode;
    }

    struct BC7ModeInfo {
        uint8_t subsets;
        uint8_t partitionBits;
        uint8_t rotationBits;
        uint8_t indexSelectionBit;
        uint8_t colorBits;
        uint8_t alphaBits;
        uint8_t endpointPBits;
        uint8_t sharedPBits;
        uint8_t indexBits;
        uint8_t indexBits2;
    };

    static constexpr BC7ModeInfo kModes[8] = {
        { 3, 4, 0, 0, 4, 0, 1, 0, 3, 0 }, // Mode 0
        { 2, 6, 0, 0, 6, 0, 0, 1, 3, 0 }, // Mode 1
        { 3, 6, 0, 0, 5, 0, 0, 0, 2, 0 }, // Mode 2
        { 2, 6, 0, 0, 7, 0, 1, 0, 2, 0 }, // Mode 3
        { 1, 0, 2, 1, 5, 6, 0, 0, 2, 3 }, // Mode 4
        { 1, 0, 2, 0, 7, 8, 0, 0, 2, 2 }, // Mode 5
        { 1, 0, 0, 0, 7, 7, 1, 0, 4, 0 }, // Mode 6
        { 2, 6, 0, 0, 5, 5, 1, 0, 2, 0 }, // Mode 7
    };

    const BC7ModeInfo& m = kModes[mode];
    BitReader128 br(src);
    br.Read(mode + 1); // consume mode bits

    const uint32_t partition = br.Read(m.partitionBits);
    const uint32_t rotation = br.Read(m.rotationBits);
    const uint32_t indexSelection = br.Read(m.indexSelectionBit);

    const uint32_t numEndpoints = static_cast<uint32_t>(m.subsets) * 2u;
    uint32_t ep[6][4] = {};

    for (uint32_t c = 0; c < 3; ++c) {
        for (uint32_t i = 0; i < numEndpoints; ++i) {
            ep[i][c] = br.Read(m.colorBits);
        }
    }
    if (m.alphaBits > 0) {
        for (uint32_t i = 0; i < numEndpoints; ++i) {
            ep[i][3] = br.Read(m.alphaBits);
        }
    }

    uint32_t colorPrec = m.colorBits;
    uint32_t alphaPrec = m.alphaBits;
    if (m.endpointPBits) {
        for (uint32_t i = 0; i < numEndpoints; ++i) {
            const uint32_t p = br.Read(1);
            ep[i][0] = (ep[i][0] << 1) | p;
            ep[i][1] = (ep[i][1] << 1) | p;
            ep[i][2] = (ep[i][2] << 1) | p;
            if (m.alphaBits > 0) {
                ep[i][3] = (ep[i][3] << 1) | p;
            }
        }
        colorPrec += 1;
        if (m.alphaBits > 0) alphaPrec += 1;
    } else if (m.sharedPBits) {
        for (uint32_t s = 0; s < m.subsets; ++s) {
            const uint32_t p = br.Read(1);
            for (uint32_t k = 0; k < 2; ++k) {
                const uint32_t i = s * 2 + k;
                ep[i][0] = (ep[i][0] << 1) | p;
                ep[i][1] = (ep[i][1] << 1) | p;
                ep[i][2] = (ep[i][2] << 1) | p;
            }
        }
        colorPrec += 1;
    }

    for (uint32_t i = 0; i < numEndpoints; ++i) {
        ep[i][0] = BC7Unquantize(ep[i][0], colorPrec);
        ep[i][1] = BC7Unquantize(ep[i][1], colorPrec);
        ep[i][2] = BC7Unquantize(ep[i][2], colorPrec);
        ep[i][3] = (alphaPrec > 0) ? BC7Unquantize(ep[i][3], alphaPrec) : 255u;
    }

    uint8_t subsetOf[16];
    uint8_t anchor1 = 0xFF;
    uint8_t anchor2 = 0xFF;
    if (m.subsets == 1) {
        std::memset(subsetOf, 0, sizeof(subsetOf));
    } else if (m.subsets == 2) {
        const uint16_t mask = kBPTCPartition2[partition & 63u];
        anchor1 = kBPTCAnchor2[partition & 63u];
        for (uint32_t i = 0; i < 16; ++i) {
            subsetOf[i] = static_cast<uint8_t>((mask >> i) & 1u);
        }
    } else {
        const uint32_t mask = kBPTCPartition3[partition & 63u];
        anchor1 = kBPTCAnchor3_2[partition & 63u];
        anchor2 = kBPTCAnchor3_3[partition & 63u];
        for (uint32_t i = 0; i < 16; ++i) {
            subsetOf[i] = static_cast<uint8_t>((mask >> (i * 2)) & 3u);
        }
    }

    uint8_t idx1[16];
    for (uint32_t i = 0; i < 16; ++i) {
        const bool isAnchor = (i == 0 || i == anchor1 || i == anchor2);
        idx1[i] = static_cast<uint8_t>(br.Read(isAnchor ? (m.indexBits - 1u) : m.indexBits));
    }

    uint8_t idx2[16] = {};
    if (m.indexBits2 > 0) {
        for (uint32_t i = 0; i < 16; ++i) {
            const bool isAnchor = (i == 0);
            idx2[i] = static_cast<uint8_t>(br.Read(isAnchor ? (m.indexBits2 - 1u) : m.indexBits2));
        }
    }

    for (uint32_t i = 0; i < 16; ++i) {
        const uint32_t s = subsetOf[i];
        const uint32_t e0 = s * 2u;
        const uint32_t e1 = e0 + 1u;

        uint32_t colorIdx = idx1[i];
        uint32_t colorIdxBits = m.indexBits;
        uint32_t alphaIdx = idx1[i];
        uint32_t alphaIdxBits = m.indexBits;

        if (m.indexBits2 > 0) {
            if (indexSelection == 0) {
                alphaIdx = idx2[i];
                alphaIdxBits = m.indexBits2;
            } else {
                colorIdx = idx2[i];
                colorIdxBits = m.indexBits2;
            }
        }

        uint8_t r = BPTCInterpolate(ep[e0][0], ep[e1][0], colorIdx, colorIdxBits);
        uint8_t g = BPTCInterpolate(ep[e0][1], ep[e1][1], colorIdx, colorIdxBits);
        uint8_t b = BPTCInterpolate(ep[e0][2], ep[e1][2], colorIdx, colorIdxBits);
        uint8_t a = (m.alphaBits > 0) ? BPTCInterpolate(ep[e0][3], ep[e1][3], alphaIdx, alphaIdxBits) : 255u;

        if (rotation == 1) std::swap(r, a);
        else if (rotation == 2) std::swap(g, a);
        else if (rotation == 3) std::swap(b, a);

        outRGBA[i * 4 + 0] = r;
        outRGBA[i * 4 + 1] = g;
        outRGBA[i * 4 + 2] = b;
        outRGBA[i * 4 + 3] = a;
    }
}

static inline int32_t SignExtend(int32_t val, uint32_t bits) {
    const uint32_t shift = 32u - bits;
    return (val << shift) >> shift;
}

static inline int32_t BC6HUnquantize(int32_t val, uint32_t bits, bool isSigned) {
    if (!isSigned) {
        if (bits >= 15) return val;
        if (val == 0) return 0;
        if (val == ((1 << bits) - 1)) return 0xFFFF;
        return ((val << 16) + 0x8000) >> bits;
    }
    if (bits >= 16) return val;
    bool neg = false;
    if (val < 0) {
        neg = true;
        val = -val;
    }
    int32_t unq = 0;
    if (val == 0) {
        unq = 0;
    } else if (val >= ((1 << (bits - 1)) - 1)) {
        unq = 0x7FFF;
    } else {
        unq = ((val << 15) + 0x4000) >> (bits - 1);
    }
    return neg ? -unq : unq;
}

static inline uint16_t BC6HFinishUnquantize(int32_t val, bool isSigned) {
    if (!isSigned) {
        return static_cast<uint16_t>((val * 31) >> 6);
    }
    val = (val < 0) ? -(((-val) * 31) >> 5) : ((val * 31) >> 5);
    uint16_t signBit = 0;
    if (val < 0) {
        signBit = 0x8000u;
        val = -val;
    }
    if (val > 0x7BFF) val = 0x7BFF;
    return static_cast<uint16_t>(signBit | static_cast<uint16_t>(val));
}

static inline uint32_t ReverseBits(uint32_t v, uint32_t n) {
    uint32_t r = 0;
    for (uint32_t i = 0; i < n; ++i) {
        r = (r << 1) | ((v >> i) & 1u);
    }
    return r;
}

static inline void DecodeBC6HBlock(const uint8_t* src, uint16_t outRGBA16F[16 * 4], bool isSigned) {
    BitReader128 br(src);
    const uint32_t mode2 = br.PeekAt(0, 2);
    const uint32_t mode5 = br.PeekAt(0, 5);

    int modeIdx = -1;
    if (mode2 == 0x00) modeIdx = 0;
    else if (mode2 == 0x01) modeIdx = 1;
    else {
        switch (mode5) {
            case 0x02: modeIdx = 2; break;
            case 0x06: modeIdx = 3; break;
            case 0x0A: modeIdx = 4; break;
            case 0x0E: modeIdx = 5; break;
            case 0x12: modeIdx = 6; break;
            case 0x16: modeIdx = 7; break;
            case 0x1A: modeIdx = 8; break;
            case 0x1E: modeIdx = 9; break;
            case 0x03: modeIdx = 10; break;
            case 0x07: modeIdx = 11; break;
            case 0x0B: modeIdx = 12; break;
            case 0x0F: modeIdx = 13; break;
            default: modeIdx = -1; break;
        }
    }

    if (modeIdx < 0) {
        for (uint32_t i = 0; i < 16; ++i) {
            outRGBA16F[i * 4 + 0] = 0;
            outRGBA16F[i * 4 + 1] = 0;
            outRGBA16F[i * 4 + 2] = 0;
            outRGBA16F[i * 4 + 3] = 0x3C00u;
        }
        return;
    }

    const bool twoSubsets = (modeIdx <= 9);
    const bool transformed = (modeIdx != 9 && modeIdx != 10);
    static constexpr uint8_t kEpBits[14] = { 10, 7, 11, 11, 11, 9, 8, 8, 8, 6, 10, 11, 12, 16 };
    static constexpr uint8_t kDeltaR[14] = {  5, 6,  5,  4,  4, 5, 6, 5, 5, 6, 10,  9,  8,  4 };
    static constexpr uint8_t kDeltaG[14] = {  5, 6,  4,  5,  4, 5, 5, 6, 5, 6, 10,  9,  8,  4 };
    static constexpr uint8_t kDeltaB[14] = {  5, 6,  4,  4,  5, 5, 5, 5, 6, 6, 10,  9,  8,  4 };

    const uint32_t epPrec = kEpBits[modeIdx];
    const uint32_t dPrec[3] = { kDeltaR[modeIdx], kDeltaG[modeIdx], kDeltaB[modeIdx] };

    int32_t r0 = 0, g0 = 0, b0 = 0, r1 = 0, g1 = 0, b1 = 0;
    int32_t r2 = 0, g2 = 0, b2 = 0, r3 = 0, g3 = 0, b3 = 0;
    uint32_t partition = 0;

    auto gbits = [&](uint32_t pos, uint32_t len) -> int32_t {
        return static_cast<int32_t>(br.PeekAt(pos, len));
    };

    switch (modeIdx) {
        case 0: // 10.5.5.5
            g2 = gbits(2, 1) << 4; b2 = gbits(3, 1) << 4; b3 = gbits(4, 1) << 4;
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 5); g3 |= gbits(40, 1) << 4; g2 |= gbits(41, 4);
            g1 = gbits(45, 5); b3 |= gbits(50, 1); g3 |= gbits(51, 4);
            b1 = gbits(55, 5); b3 |= gbits(60, 1) << 1; b2 |= gbits(61, 4);
            r2 = gbits(65, 5); b3 |= gbits(70, 1) << 2; r3 = gbits(71, 5); b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 1: // 7.6.6.6
            g2 = gbits(2, 1) << 5; g3 = gbits(3, 2) << 4;
            r0 = gbits(5, 7); b3 = gbits(12, 2); b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 7); b2 |= gbits(22, 1) << 5; b3 |= gbits(23, 1) << 2; g2 |= gbits(24, 1) << 4;
            b0 = gbits(25, 7); b3 |= gbits(32, 1) << 3; b3 |= gbits(33, 1) << 5; b3 |= gbits(34, 1) << 4;
            r1 = gbits(35, 6); g2 |= gbits(41, 4); g1 = gbits(45, 6); g3 |= gbits(51, 4);
            b1 = gbits(55, 6); b2 |= gbits(61, 4); r2 = gbits(65, 6); r3 = gbits(71, 6);
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 2: // 11.5.4.4
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 5); r0 |= gbits(40, 1) << 10; g2 = gbits(41, 4);
            g1 = gbits(45, 4); g0 |= gbits(49, 1) << 10; b3 = gbits(50, 1); g3 = gbits(51, 4);
            b1 = gbits(55, 4); b0 |= gbits(59, 1) << 10; b3 |= gbits(60, 1) << 1; b2 = gbits(61, 4);
            r2 = gbits(65, 5); b3 |= gbits(70, 1) << 2; r3 = gbits(71, 5); b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 3: // 11.4.5.4
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 4); r0 |= gbits(39, 1) << 10; g3 = gbits(40, 1) << 4; g2 = gbits(41, 4);
            g1 = gbits(45, 5); g0 |= gbits(50, 1) << 10; g3 |= gbits(51, 4);
            b1 = gbits(55, 4); b0 |= gbits(59, 1) << 10; b3 = gbits(60, 1) << 1; b2 = gbits(61, 4);
            r2 = gbits(65, 4); b3 |= gbits(69, 1); b3 |= gbits(70, 1) << 2;
            r3 = gbits(71, 4); g2 |= gbits(75, 1) << 4; b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 4: // 11.4.4.5
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 4); r0 |= gbits(39, 1) << 10; b2 = gbits(40, 1) << 4; g2 = gbits(41, 4);
            g1 = gbits(45, 4); g0 |= gbits(49, 1) << 10; b3 = gbits(50, 1); g3 = gbits(51, 4);
            b1 = gbits(55, 5); b0 |= gbits(60, 1) << 10; b2 |= gbits(61, 4);
            r2 = gbits(65, 4); b3 |= gbits(69, 1) << 1; b3 |= gbits(70, 1) << 2;
            r3 = gbits(71, 4); b3 |= gbits(75, 1) << 4; b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 5: // 9.5.5.5
            r0 = gbits(5, 9); b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 9); g2 = gbits(24, 1) << 4;
            b0 = gbits(25, 9); b3 = gbits(34, 1) << 4;
            r1 = gbits(35, 5); g3 = gbits(40, 1) << 4; g2 |= gbits(41, 4);
            g1 = gbits(45, 5); b3 |= gbits(50, 1); g3 |= gbits(51, 4);
            b1 = gbits(55, 5); b3 |= gbits(60, 1) << 1; b2 |= gbits(61, 4);
            r2 = gbits(65, 5); b3 |= gbits(70, 1) << 2; r3 = gbits(71, 5); b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 6: // 8.6.5.5
            r0 = gbits(5, 8); g3 = gbits(13, 1) << 4; b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 8); b3 = gbits(23, 1) << 2; g2 = gbits(24, 1) << 4;
            b0 = gbits(25, 8); b3 |= gbits(33, 1) << 3; b3 |= gbits(34, 1) << 4;
            r1 = gbits(35, 6); g2 |= gbits(41, 4);
            g1 = gbits(45, 5); b3 |= gbits(50, 1); g3 |= gbits(51, 4);
            b1 = gbits(55, 5); b3 |= gbits(60, 1) << 1; b2 |= gbits(61, 4);
            r2 = gbits(65, 6); r3 = gbits(71, 6);
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 7: // 8.5.6.5
            r0 = gbits(5, 8); b3 = gbits(13, 1); b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 8); g2 = gbits(23, 1) << 5; g2 |= gbits(24, 1) << 4;
            b0 = gbits(25, 8); g3 = gbits(33, 1) << 5; b3 |= gbits(34, 1) << 4;
            r1 = gbits(35, 5); g3 |= gbits(40, 1) << 4; g2 |= gbits(41, 4);
            g1 = gbits(45, 6); g3 |= gbits(51, 4);
            b1 = gbits(55, 5); b3 |= gbits(60, 1) << 1; b2 |= gbits(61, 4);
            r2 = gbits(65, 5); b3 |= gbits(70, 1) << 2; r3 = gbits(71, 5); b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 8: // 8.5.5.6
            r0 = gbits(5, 8); b3 = gbits(13, 1) << 1; b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 8); b2 |= gbits(23, 1) << 5; g2 = gbits(24, 1) << 4;
            b0 = gbits(25, 8); b3 |= gbits(33, 1) << 5; b3 |= gbits(34, 1) << 4;
            r1 = gbits(35, 5); g3 = gbits(40, 1) << 4; g2 |= gbits(41, 4);
            g1 = gbits(45, 5); b3 |= gbits(50, 1); g3 |= gbits(51, 4);
            b1 = gbits(55, 6); b2 |= gbits(61, 4);
            r2 = gbits(65, 5); b3 |= gbits(70, 1) << 2; r3 = gbits(71, 5); b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 9: // 6.6.6.6 (untransformed)
            r0 = gbits(5, 6); g3 = gbits(11, 1) << 4; b3 = gbits(12, 2); b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 6); g2 = gbits(21, 1) << 5; b2 |= gbits(22, 1) << 5; b3 |= gbits(23, 1) << 2; g2 |= gbits(24, 1) << 4;
            b0 = gbits(25, 6); g3 |= gbits(31, 1) << 5; b3 |= gbits(32, 1) << 3; b3 |= gbits(33, 1) << 5; b3 |= gbits(34, 1) << 4;
            r1 = gbits(35, 6); g2 |= gbits(41, 4); g1 = gbits(45, 6); g3 |= gbits(51, 4);
            b1 = gbits(55, 6); b2 |= gbits(61, 4); r2 = gbits(65, 6); r3 = gbits(71, 6);
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 10: // 10.10 (1 subset, untransformed)
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 10); g1 = gbits(45, 10); b1 = gbits(55, 10);
            break;
        case 11: // 11.9 (1 subset)
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 9); r0 |= gbits(44, 1) << 10;
            g1 = gbits(45, 9); g0 |= gbits(54, 1) << 10;
            b1 = gbits(55, 9); b0 |= gbits(64, 1) << 10;
            break;
        case 12: // 12.8 (1 subset)
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 8); r0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(43, 2)), 2)) << 10;
            g1 = gbits(45, 8); g0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(53, 2)), 2)) << 10;
            b1 = gbits(55, 8); b0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(63, 2)), 2)) << 10;
            break;
        case 13: // 16.4 (1 subset)
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 4); r0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(39, 6)), 6)) << 10;
            g1 = gbits(45, 4); g0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(49, 6)), 6)) << 10;
            b1 = gbits(55, 4); b0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(59, 6)), 6)) << 10;
            break;
    }

    int32_t ep[4][3] = { {r0, g0, b0}, {r1, g1, b1}, {r2, g2, b2}, {r3, g3, b3} };
    const uint32_t numEp = twoSubsets ? 4u : 2u;

    if (isSigned) {
        for (uint32_t c = 0; c < 3; ++c) {
            ep[0][c] = SignExtend(ep[0][c], epPrec);
        }
    }
    if (transformed) {
        const int32_t mask = (1 << epPrec) - 1;
        for (uint32_t i = 1; i < numEp; ++i) {
            for (uint32_t c = 0; c < 3; ++c) {
                const int32_t delta = SignExtend(ep[i][c], dPrec[c]);
                ep[i][c] = (ep[0][c] + delta) & mask;
                if (isSigned) {
                    ep[i][c] = SignExtend(ep[i][c], epPrec);
                }
            }
        }
    } else if (isSigned) {
        for (uint32_t i = 1; i < numEp; ++i) {
            for (uint32_t c = 0; c < 3; ++c) {
                ep[i][c] = SignExtend(ep[i][c], epPrec);
            }
        }
    }

    for (uint32_t i = 0; i < numEp; ++i) {
        for (uint32_t c = 0; c < 3; ++c) {
            ep[i][c] = BC6HUnquantize(ep[i][c], epPrec, isSigned);
        }
    }

    const uint32_t indexBits = twoSubsets ? 3u : 4u;
    br.pos = twoSubsets ? 82u : 65u;
    const uint16_t partMask = twoSubsets ? kBPTCPartition2[partition & 31u] : 0u;
    const uint8_t anchor1 = twoSubsets ? kBPTCAnchor2[partition & 31u] : 0xFFu;

    for (uint32_t i = 0; i < 16; ++i) {
        const uint32_t s = twoSubsets ? ((partMask >> i) & 1u) : 0u;
        const bool isAnchor = (i == 0 || i == anchor1);
        const uint32_t idx = br.Read(isAnchor ? (indexBits - 1u) : indexBits);
        const uint32_t w = (indexBits == 3u) ? kBPTCWeights3[idx & 7u] : kBPTCWeights4[idx & 15u];
        const uint32_t e0 = s * 2u;
        const uint32_t e1 = e0 + 1u;
        for (uint32_t c = 0; c < 3; ++c) {
            const int32_t interp = ((64 - static_cast<int32_t>(w)) * ep[e0][c] + static_cast<int32_t>(w) * ep[e1][c] + 32) >> 6;
            outRGBA16F[i * 4 + c] = BC6HFinishUnquantize(interp, isSigned);
        }
        outRGBA16F[i * 4 + 3] = 0x3C00u; // 1.0h
    }
}

} // namespace detail

// Decodes a 2D/3D BC-compressed image (including non-multiple-of-4 mipmaps such as 2x2 or 1x1)
// into a tightly-packed uncompressed Metal staging buffer (RGBA8, R8, RG8, or RGBA16Float).
static inline bool DecodeBCImage(
    BCFormat fmt,
    const uint8_t* srcData,
    uint32_t srcBytesPerRow,
    uint32_t srcBytesPerImage,
    uint8_t* dstData,
    uint32_t dstBytesPerRow,
    uint32_t dstBytesPerImage,
    uint32_t width,
    uint32_t height,
    uint32_t depth
) {
    if (fmt == BCFormat::None || !srcData || !dstData || width == 0 || height == 0 || depth == 0) {
        return false;
    }

    const uint32_t blockBytes = GetBCBlockBytes(fmt);
    const uint32_t bpp = GetBCDecodedBytesPerPixel(fmt);
    const uint32_t blocksX = (width + 3u) / 4u;
    const uint32_t blocksY = (height + 3u) / 4u;

    uint8_t blockRGBA[16 * 4];
    uint16_t blockRGBA16F[16 * 4];

    for (uint32_t z = 0; z < depth; ++z) {
        const uint8_t* srcSlice = srcData + static_cast<size_t>(z) * srcBytesPerImage;
        uint8_t* dstSlice = dstData + static_cast<size_t>(z) * dstBytesPerImage;

        for (uint32_t by = 0; by < blocksY; ++by) {
            const uint8_t* srcRow = srcSlice + static_cast<size_t>(by) * srcBytesPerRow;
            const uint32_t pyBase = by * 4u;
            const uint32_t validH = std::min(4u, height - pyBase);

            for (uint32_t bx = 0; bx < blocksX; ++bx) {
                const uint8_t* blockPtr = srcRow + static_cast<size_t>(bx) * blockBytes;
                const uint32_t pxBase = bx * 4u;
                const uint32_t validW = std::min(4u, width - pxBase);

                switch (fmt) {
                    case BCFormat::BC1_UNORM:
                    case BCFormat::BC1_SRGB:
                        detail::DecodeBC1Block(blockPtr, blockRGBA, false);
                        break;
                    case BCFormat::BC2_UNORM:
                    case BCFormat::BC2_SRGB:
                        detail::DecodeBC2Block(blockPtr, blockRGBA);
                        break;
                    case BCFormat::BC3_UNORM:
                    case BCFormat::BC3_SRGB:
                        detail::DecodeBC3Block(blockPtr, blockRGBA);
                        break;
                    case BCFormat::BC4_UNORM:
                        detail::DecodeBC4UnormBlock(blockPtr, blockRGBA);
                        break;
                    case BCFormat::BC4_SNORM:
                        detail::DecodeBC4SnormBlock(blockPtr, blockRGBA);
                        break;
                    case BCFormat::BC5_UNORM:
                        detail::DecodeBC5Block(blockPtr, blockRGBA, false);
                        break;
                    case BCFormat::BC5_SNORM:
                        detail::DecodeBC5Block(blockPtr, blockRGBA, true);
                        break;
                    case BCFormat::BC6H_UF16:
                        detail::DecodeBC6HBlock(blockPtr, blockRGBA16F, false);
                        break;
                    case BCFormat::BC6H_SF16:
                        detail::DecodeBC6HBlock(blockPtr, blockRGBA16F, true);
                        break;
                    case BCFormat::BC7_UNORM:
                    case BCFormat::BC7_SRGB:
                        detail::DecodeBC7Block(blockPtr, blockRGBA);
                        break;
                    default:
                        return false;
                }

                const uint8_t* decodedPixels =
                    (fmt == BCFormat::BC6H_UF16 || fmt == BCFormat::BC6H_SF16)
                        ? reinterpret_cast<const uint8_t*>(blockRGBA16F)
                        : blockRGBA;

                for (uint32_t y = 0; y < validH; ++y) {
                    uint8_t* dstPixelRow = dstSlice +
                        static_cast<size_t>(pyBase + y) * dstBytesPerRow +
                        static_cast<size_t>(pxBase) * bpp;
                    std::memcpy(dstPixelRow, decodedPixels + static_cast<size_t>(y * 4u) * bpp, static_cast<size_t>(validW) * bpp);
                }
            }
        }
    }

    return true;
}

} // namespace marathon_ios
`;
}

export function generateP2ServerHeader(): string {
  return `// Clean-room Local 2P LAN Server (HTTP + WebSocket + Live MJPEG Video Stream) for KronosiOS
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
`;
}

export function generateP2ServerMm(): string {
  return `// Clean-room Local 2P LAN Server (HTTP + RFC 6455 WebSocket + Live MJPEG Video Stream) for KronosiOS
// Powered by Apple Network.framework (nw_listener_t / nw_connection_t) for native iOS 17/18/26
// Personal Hotspot (bridge100), Local Wi-Fi (en0), Local Network permission, and background survival.
// Includes zero-overhead optional GPU->Shared->JPEG live frame streaming (/stream.mjpg) to Smartphone 2.

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <Network/Network.h>
#import <Metal/Metal.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <CommonCrypto/CommonDigest.h>

#include <ios_p2_server.h>

#include <algorithm>
#include <arpa/inet.h>
#include <atomic>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ifaddrs.h>
#include <mutex>
#include <net/if.h>
#include <netinet/in.h>
#include <string>
#include <sys/socket.h>
#include <unistd.h>
#include <vector>

@interface KronosP2Conn : NSObject
@property (nonatomic, strong) nw_connection_t conn;
@property (nonatomic, assign) BOOL isWebSocket;
@property (nonatomic, assign) BOOL isVideoStream;
@property (nonatomic, assign) BOOL videoSendInFlight;
@property (nonatomic, assign) BOOL closed;
@property (nonatomic, strong) NSMutableData *rxBuf;
@property (nonatomic, assign) CFAbsoluteTime lastActivity;
@end

@implementation KronosP2Conn
- (instancetype)initWithConnection:(nw_connection_t)connection {
    self = [super init];
    if (self) {
        _conn = connection;
        _isWebSocket = NO;
        _isVideoStream = NO;
        _videoSendInFlight = NO;
        _closed = NO;
        _rxBuf = [[NSMutableData alloc] initWithCapacity:4096];
        _lastActivity = CFAbsoluteTimeGetCurrent();
    }
    return self;
}
@end

namespace {

struct P2StreamQualitySpec {
    uint32_t width;
    uint32_t height;
    float jpegQuality;
    double minIntervalSec;
};

static inline P2StreamQualitySpec GetStreamQualitySpec(int quality) {
    switch (quality) {
        case MARATHON_P2_QUALITY_SMOOTH:
            return { 480u, 270u, 0.42f, 0.025 }; // ~40 FPS cap, ~9-13 KB/frame (Hotspot optimal)
        case MARATHON_P2_QUALITY_HIGH:
            return { 854u, 480u, 0.72f, 0.032 }; // ~31 FPS cap, crisp HD (Wi-Fi)
        case MARATHON_P2_QUALITY_BALANCED:
        default:
            return { 640u, 360u, 0.56f, 0.030 }; // ~33 FPS cap, balanced clarity & FPS
    }
}

static const char * const kP2StreamMSL = R"MSL(
#include <metal_stdlib>
using namespace metal;

struct P2StreamOut {
    float4 position [[position]];
    float2 uv;
};

struct P2StreamUniforms {
    float gamma;
    float cropX;
    float cropY;
    float cropW;
    float cropH;
    uint hasUi;
    uint _pad0;
    uint _pad1;
};

vertex P2StreamOut p2_stream_vs(uint vid [[vertex_id]]) {
    float2 pos[3] = { float2(-1.0, -1.0), float2(3.0, -1.0), float2(-1.0, 3.0) };
    float2 uv[3]  = { float2( 0.0,  1.0), float2(2.0,  1.0), float2( 0.0, -1.0) };
    P2StreamOut o;
    o.position = float4(pos[vid], 0.0, 1.0);
    o.uv = uv[vid];
    return o;
}

fragment float4 p2_stream_fs(P2StreamOut in [[stage_in]],
                             texture2d<float> sceneTex [[texture(0)]],
                             texture2d<float> uiTex [[texture(1)]],
                             constant P2StreamUniforms &u [[buffer(0)]]) {
    constexpr sampler s(mag_filter::linear, min_filter::linear, address::clamp_to_edge);
    float2 cropMin = float2(u.cropX, u.cropY);
    float2 cropSize = float2((u.cropW > 0.01f) ? u.cropW : 1.0f,
                             (u.cropH > 0.01f) ? u.cropH : 1.0f);
    float2 texel = float2(1.0f / float(sceneTex.get_width()), 1.0f / float(sceneTex.get_height()));
    float2 safeMin = cropMin + texel * 0.5f;
    float2 safeMax = cropMin + cropSize - texel * 0.5f;
    float2 sampleUv = clamp(cropMin + in.uv * cropSize, safeMin, safeMax);

    float4 c = sceneTex.sample(s, sampleUv);
    float g = (u.gamma > 0.05 && u.gamma < 6.0) ? u.gamma : 1.0;
    float3 rgb = pow(max(c.rgb, float3(0.0)), float3(g));
    if (u.hasUi != 0u) {
        float4 ui = uiTex.sample(s, in.uv);
        rgb = ui.rgb + rgb * (1.0 - clamp(ui.a, 0.0, 1.0));
    }
    return float4(clamp(rgb, 0.0, 1.0), 1.0);
}
)MSL";

// Self-contained KronosiOS 2P Browser Controller + Live Video Stream App (zero external assets!)
// - Automatically starts with LARGE ergonomic buttons (ideal when looking at TV/host screen)
// - Connects live MJPEG video stream (/stream.mjpg) upon pairing -> automatically morphs into
//   full-screen Live Game Video with CLASSIC-SIZE translucent Sonic '06 controls so P2 can play
//   completely independently from their own phone!
// - Toggle "Video ON/OFF" anytime to switch instantaneously between Live Screen (classic) & Big Pad!
static const char* const kKronosP2ControllerHtml = R"KRONOS_P2_HTML(<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta id="vpMeta" name="viewport" content="width=device-width,initial-scale=1.0,minimum-scale=1.0,maximum-scale=1.0,user-scalable=no,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="mobile-web-app-capable" content="yes">
<meta name="theme-color" content="#050814">
<title>KronosiOS — 2P Controller</title>
<style>
  /* Exact P1 Sonic '06 Action-Gauge Theme Palettes (Sonic / Shadow / Silver) */
  :root {
    --primary: #1a7aff;
    --primary-soft: rgba(26, 122, 255, 0.52);
    --primary-glow: rgba(31, 134, 255, 0.78);
    --secondary: #f5faff;
    --secondary-ring: rgba(245, 250, 255, 0.44);
    --fill: rgba(10, 28, 66, 0.68);
    --fill-pressed: rgba(41, 148, 255, 0.74);
    --knob-fill: rgba(31, 117, 250, 0.94);
    --gear-rim: #c4a46b;
    --gear-rim-light: #fae075;
    --gear-rim-dark: #2480fa;
    --gear-bg: rgba(10, 23, 54, 0.88);
    --bg-a: #0a1738;
    --bg-b: #040814;

    /* Large / TV Controller-Only ergonomic sizing (lifted comfortably off bottom edge) */
    --ctrl-opacity: 0.96;
    --stick-size: clamp(144px, 40dvh, 188px);
    --knob-size: clamp(60px, 16.8dvh, 80px);
    --dpad-size: clamp(98px, 27.5dvh, 128px);
    --face-size: clamp(60px, 16.8dvh, 78px);
    --face-spread: clamp(54px, 15.0dvh, 70px);
    --sh-w: clamp(78px, 12.2vw, 102px);
    --sh-h: clamp(36px, 9.8dvh, 44px);
    --menu-w: clamp(70px, 10.2vw, 86px);
    --menu-h: clamp(32px, 8.8dvh, 38px);
    --gear-size: clamp(42px, 11.2dvh, 50px);
    --bottom-lift: max(36px, calc(env(safe-area-inset-bottom) + 12dvh));
    --side-pad-l: max(34px, calc(env(safe-area-inset-left) + 16px));
    --side-pad-r: max(32px, calc(env(safe-area-inset-right) + 16px));
  }
  body[data-theme="shadow"] {
    --primary: #eb1c2e;
    --primary-soft: rgba(235, 28, 46, 0.56);
    --primary-glow: rgba(255, 42, 62, 0.84);
    --secondary: #ffc73d;
    --secondary-ring: rgba(255, 199, 61, 0.48);
    --fill: rgba(13, 10, 13, 0.76);
    --fill-pressed: rgba(219, 26, 41, 0.76);
    --knob-fill: rgba(36, 8, 13, 0.95);
    --gear-rim: #d9a73a;
    --gear-rim-light: #ffc252;
    --gear-rim-dark: #c71f2e;
    --gear-bg: rgba(15, 8, 13, 0.88);
    --bg-a: #260911;
    --bg-b: #080407;
  }
  body[data-theme="silver"] {
    --primary: #3ddbff;
    --primary-soft: rgba(61, 219, 255, 0.56);
    --primary-glow: rgba(92, 232, 255, 0.86);
    --secondary: #f5fcff;
    --secondary-ring: rgba(245, 252, 255, 0.52);
    --fill: rgba(23, 56, 77, 0.60);
    --fill-pressed: rgba(82, 230, 255, 0.70);
    --knob-fill: rgba(235, 250, 255, 0.92);
    --gear-rim: #b8e8f5;
    --gear-rim-light: #f0fcff;
    --gear-rim-dark: #33c2f5;
    --gear-bg: rgba(15, 41, 56, 0.86);
    --bg-a: #0a2530;
    --bg-b: #040c12;
  }

  /* Handheld Live-Video overlay sizing matching P1's exact on-screen Sonic '06 proportions */
  body.mode-video {
    --ctrl-opacity: 0.78;
    --stick-size: clamp(118px, 31.5dvh, 148px);
    --knob-size: clamp(50px, 13.4dvh, 63px);
    --dpad-size: clamp(82px, 22dvh, 104px);
    --face-size: clamp(50px, 13.6dvh, 62px);
    --face-spread: clamp(46px, 12.2dvh, 56px);
    --sh-w: clamp(68px, 10.6vw, 84px);
    --sh-h: clamp(32px, 8.6dvh, 38px);
    --menu-w: clamp(64px, 9.2vw, 76px);
    --menu-h: clamp(29px, 7.8dvh, 34px);
    --gear-size: clamp(38px, 10.2dvh, 44px);
    --bottom-lift: max(28px, calc(env(safe-area-inset-bottom) + 9.5dvh));
    --side-pad-l: max(42px, calc(env(safe-area-inset-left) + 22px));
    --side-pad-r: max(36px, calc(env(safe-area-inset-right) + 18px));
  }
  body.mode-video[data-op="low"]  { --ctrl-opacity: 0.48; }
  body.mode-video[data-op="high"] { --ctrl-opacity: 0.94; }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
  }
  html, body {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    height: 100dvh;
    overflow: hidden;
    overscroll-behavior: none;
    touch-action: none;
    -webkit-text-size-adjust: 100%;
    background: radial-gradient(circle at 50% 42%, var(--bg-a) 0%, var(--bg-b) 72%, #020308 100%);
    color: #fff;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
  }

  /* Full-screen Live Video layer behind controls */
  #videoWrap {
    position: fixed;
    inset: 0;
    background: #000;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    pointer-events: none;
    transition: opacity 220ms ease;
    z-index: 1;
  }
  body.mode-video #videoWrap { opacity: 1; }
  #liveVideo {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    background: #000;
  }
  /* Always preserve exact 1:1 widescreen aspect ratio on Phone 2 (zero stretching) */
  body.dedicated-2p #liveVideo {
    object-fit: contain;
  }

  #pad {
    position: fixed;
    inset: 0;
    z-index: 5;
    overflow: hidden;
    touch-action: none;
  }
  #pad.rumble {
    box-shadow: inset 0 0 42px var(--primary-glow);
  }
  #controlsLayer {
    position: absolute;
    inset: 0;
    opacity: var(--ctrl-opacity);
    transition: opacity 180ms ease;
  }

  /* Top-center Clockwork Gear button (exact P1 placement between BACK and START) */
  #gearBtn {
    position: fixed;
    top: max(8px, env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    width: var(--gear-size);
    height: var(--gear-size);
    border-radius: 50%;
    background: transparent;
    border: none;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 32;
    cursor: pointer;
    padding: 0;
    filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.55));
  }
  #gearBtn svg {
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }
  #gearBtn .gear-teeth {
    transform-origin: 32px 32px;
    transition: transform 240ms ease;
  }
  #gearBtn.open .gear-teeth {
    transform: rotate(45deg);
  }
  #gearBtn .gear-stop-a { stop-color: var(--gear-rim-light); }
  #gearBtn .gear-stop-b { stop-color: var(--gear-rim-dark); }
  #gearBtn .emblem { display: none; }
  body[data-theme="sonic"]  #gearBtn .emblem-sonic  { display: block; filter: drop-shadow(0 0 3.5px rgba(31, 143, 255, 0.95)); }
  body[data-theme="shadow"] #gearBtn .emblem-shadow { display: block; filter: drop-shadow(0 0 3.5px rgba(255, 36, 51, 0.95)); }
  body[data-theme="silver"] #gearBtn .emblem-silver { display: block; filter: drop-shadow(0 0 3.5px rgba(56, 230, 255, 0.95)); }
  #gearDot {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #f59e0b;
    border: 1.5px solid #050814;
    box-shadow: 0 0 7px #f59e0b;
    pointer-events: none;
  }
  #gearBtn.ok #gearDot {
    background: #2ee07e;
    box-shadow: 0 0 7px #2ee07e;
  }

  /* Compact downward Quick-HUD drawer below Gear (matches P1 Quick-HUD bar) */
  #hud {
    position: fixed;
    top: calc(max(8px, env(safe-area-inset-top)) + var(--gear-size) + 8px);
    left: 50%;
    transform: translateX(-50%) translateY(-8px);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 7px;
    border-radius: 999px;
    background: rgba(6, 10, 22, 0.90);
    border: 1.5px solid var(--primary-soft);
    box-shadow: 0 8px 26px rgba(0, 0, 0, 0.62), 0 0 14px var(--primary-glow);
    z-index: 35;
    opacity: 0;
    pointer-events: none;
    transition: opacity 160ms ease, transform 180ms ease;
    max-width: calc(100vw - 24px);
    flex-wrap: nowrap;
  }
  #hud.open {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
    pointer-events: auto;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 10px;
    border-radius: 999px;
    background: rgba(12, 20, 42, 0.92);
    border: 1.5px solid var(--primary-soft);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.25px;
    color: #fff;
    cursor: pointer;
    white-space: nowrap;
  }
  .pill.ok {
    border-color: rgba(46, 224, 126, 0.85);
    background: rgba(10, 32, 20, 0.92);
  }
  .pill.active {
    border-color: var(--primary);
    background: var(--fill-pressed);
    box-shadow: 0 0 10px var(--primary-glow);
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #f59e0b;
    box-shadow: 0 0 8px #f59e0b;
  }
  .pill.ok .dot {
    background: #2ee07e;
    box-shadow: 0 0 8px #2ee07e;
  }
  #opBtn, #qualBtn { display: none; }
  body.mode-video #opBtn, body.mode-video #qualBtn { display: inline-flex; }
  body.tv-locked #videoBtn, body.tv-locked #qualBtn, body.tv-locked #opBtn { display: none !important; }

  /* Bevel-glass double-ring P1 Shoulders, Triggers & Menu pills */
  .sh, .menuBtn {
    position: absolute;
    border-radius: 999px;
    background: linear-gradient(180deg, rgba(255,255,255,0.14) 0%, var(--fill) 48%, rgba(4,8,20,0.82) 100%);
    border: 2.2px solid var(--primary);
    color: #fff;
    font-weight: 800;
    letter-spacing: 0.6px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 0 14px var(--primary-soft), inset 0 1px 0 rgba(255,255,255,0.22);
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.72);
    transition: transform 40ms ease, border-color 40ms ease, background 40ms ease;
  }
  .sh::before, .menuBtn::before {
    content: "";
    position: absolute;
    inset: 3.5px;
    border-radius: 999px;
    border: 1.25px solid var(--secondary-ring);
    pointer-events: none;
  }
  .sh {
    width: var(--sh-w);
    height: var(--sh-h);
    font-size: 13px;
  }
  .menuBtn {
    width: var(--menu-w);
    height: var(--menu-h);
    font-size: 11px;
    letter-spacing: 0.75px;
    top: calc(max(8px, env(safe-area-inset-top)) + (var(--gear-size) - var(--menu-h)) * 0.5);
  }
  .sh.pressed, .menuBtn.pressed, .face.pressed {
    transform: scale(0.93);
    border-color: var(--secondary);
    background: var(--fill-pressed);
    box-shadow: 0 0 20px var(--primary-glow);
  }
  #btnLB { top: max(10px, env(safe-area-inset-top)); left: var(--side-pad-l); }
  #btnLT { top: max(10px, env(safe-area-inset-top)); left: calc(var(--side-pad-l) + var(--sh-w) + 10px); }
  #btnRB { top: max(10px, env(safe-area-inset-top)); right: var(--side-pad-r); }
  #btnRT { top: max(10px, env(safe-area-inset-top)); right: calc(var(--side-pad-r) + var(--sh-w) + 10px); }

  /* Exact P1 top-center symmetry: [ BACK ]  (Gear)  [ START ] */
  #btnBack  { left: calc(50% - var(--gear-size) * 0.5 - var(--menu-w) - 10px); }
  #btnStart { left: calc(50% + var(--gear-size) * 0.5 + 10px); }

  /* P1 Sonic '06 Action-Gauge Left Analog Stick (lifted ergonomically off bottom) */
  #stickBase {
    position: absolute;
    left: var(--side-pad-l);
    bottom: var(--bottom-lift);
    width: var(--stick-size);
    height: var(--stick-size);
    border-radius: 50%;
    background: radial-gradient(circle at 50% 45%, rgba(255,255,255,0.08) 0%, var(--fill) 70%, rgba(4,10,24,0.82) 100%);
    box-shadow: 0 0 20px rgba(0, 0, 0, 0.45), 0 0 14px var(--primary-soft);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  #stickRingSvg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  #stickKnob {
    position: relative;
    width: var(--knob-size);
    height: var(--knob-size);
    border-radius: 50%;
    background: radial-gradient(circle at 38% 32%, rgba(255,255,255,0.28) 0%, var(--knob-fill) 52%, var(--primary) 100%);
    border: 2.5px solid var(--secondary);
    box-shadow: 0 0 18px var(--primary-glow), inset 0 2px 5px rgba(255,255,255,0.28);
    will-change: transform;
    pointer-events: none;
  }
  #stickKnob::after {
    content: "";
    position: absolute;
    inset: 6px;
    border-radius: 50%;
    border: 1.25px solid rgba(255,255,255,0.28);
  }

  /* P1 Seamless 12-Vertex Cross D-Pad (elevated beside Left Stick) */
  #dpad {
    position: absolute;
    left: calc(var(--side-pad-l) + var(--stick-size) + clamp(14px, 2.4vw, 24px));
    bottom: var(--bottom-lift);
    width: var(--dpad-size);
    height: var(--dpad-size);
    filter: drop-shadow(0 0 10px var(--primary-soft));
  }
  #dpadSvg {
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;
  }
  .darm-hi {
    fill: var(--fill-pressed);
    opacity: 0;
    transition: opacity 45ms ease;
  }
  .darm-hi.lit {
    opacity: 0.92;
  }

  /* P1 Double-Ring Bevel ABXY Diamond (Xbox 360 colored dots + thumb slide) */
  #abxy {
    position: absolute;
    right: var(--side-pad-r);
    bottom: var(--bottom-lift);
    width: calc(var(--face-spread) * 2 + var(--face-size));
    height: calc(var(--face-spread) * 2 + var(--face-size));
  }
  .face {
    position: absolute;
    width: var(--face-size);
    height: var(--face-size);
    border-radius: 50%;
    background: linear-gradient(180deg, rgba(255,255,255,0.14) 0%, var(--fill) 52%, rgba(4,8,20,0.82) 100%);
    border: 2.2px solid var(--primary);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 20px;
    font-weight: 900;
    color: #fff;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.72);
    box-shadow: 0 0 16px var(--primary-soft), inset 0 1px 0 rgba(255,255,255,0.22);
    pointer-events: none;
    transition: transform 40ms ease, border-color 40ms ease, background 40ms ease;
  }
  .face::before {
    content: "";
    position: absolute;
    inset: 4px;
    border-radius: 50%;
    border: 1.25px solid var(--secondary-ring);
    pointer-events: none;
  }
  body.mode-video .face { font-size: 17px; }
  .face .pip {
    width: 6.5px;
    height: 6.5px;
    border-radius: 50%;
    position: absolute;
    bottom: 6px;
  }
  #btnY { left: var(--face-spread); top: 0; }
  #btnA { left: var(--face-spread); bottom: 0; }
  #btnX { left: 0; top: var(--face-spread); }
  #btnB { right: 0; top: var(--face-spread); }
  #btnA .pip { background: #34d399; box-shadow: 0 0 6px #34d399; }
  #btnB .pip { background: #f87171; box-shadow: 0 0 6px #f87171; }
  #btnX .pip { background: #60a5fa; box-shadow: 0 0 6px #60a5fa; }
  #btnY .pip { background: #fbbf24; box-shadow: 0 0 6px #fbbf24; }

  /* Right camera swipe pad (center-right empty area) */
  #camZone {
    position: absolute;
    left: 44%;
    right: 0;
    top: 52px;
    bottom: 0;
    z-index: 2;
  }
  #camRing {
    position: fixed;
    width: 68px;
    height: 68px;
    margin-left: -34px;
    margin-top: -34px;
    border-radius: 50%;
    border: 2px solid var(--primary);
    box-shadow: 0 0 14px var(--primary-glow);
    opacity: 0;
    pointer-events: none;
    z-index: 6;
  }

  /* Portrait rotation hint */
  #rotateHint {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: rgba(4, 7, 16, 0.96);
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 28px;
    gap: 12px;
  }
  @media (orientation: portrait) {
    #rotateHint { display: flex; }
  }
  #rotateHint h2 { font-size: 20px; font-weight: 800; color: #fff; }
  #rotateHint p  { font-size: 13px; color: rgba(255,255,255,0.72); max-width: 280px; line-height: 1.45; }
</style>
</head>
<body class="mode-large" data-theme="sonic" data-op="mid">
  <div id="videoWrap">
    <img id="liveVideo" alt="" decoding="async">
  </div>

  <!-- Top-center Clockwork Gear button with exact P1 12-tooth cogwheel & Sonic/Shadow/Silver emblems -->
  <button id="gearBtn" type="button" aria-label="2P Settings">
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="p2GearGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" class="gear-stop-a"/>
          <stop offset="100%" class="gear-stop-b"/>
        </linearGradient>
      </defs>
      <!-- 12-tooth bevelled trapezoid clockwork cogwheel + 12 clock-dial ticks matching P1 Sonic06GearRingView -->
      <g class="gear-teeth">
        <path d="M28.83,7.91 L29.85,2.68 L34.15,2.68 L35.17,7.91 L41.3,9.55 L44.8,5.53 L48.53,7.68 L46.79,12.72 L51.28,17.21 L56.32,15.47 L58.47,19.2 L54.45,22.7 L56.09,28.83 L61.32,29.85 L61.32,34.15 L56.09,35.17 L54.45,41.3 L58.47,44.8 L56.32,48.53 L51.28,46.79 L46.79,51.28 L48.53,56.32 L44.8,58.47 L41.3,54.45 L35.17,56.09 L34.15,61.32 L29.85,61.32 L28.83,56.09 L22.7,54.45 L19.2,58.47 L15.47,56.32 L17.21,51.28 L12.72,46.79 L7.68,48.53 L5.53,44.8 L9.55,41.3 L7.91,35.17 L2.68,34.15 L2.68,29.85 L7.91,28.83 L9.55,22.7 L5.53,19.2 L7.68,15.47 L12.72,17.21 L17.21,12.72 L15.47,7.68 L19.2,5.53 L22.7,9.55 Z" fill="url(#p2GearGrad)" stroke="var(--gear-rim-light)" stroke-opacity="0.85" stroke-width="1.15" stroke-linejoin="round"/>
        <circle cx="32" cy="32" r="21.6" fill="var(--gear-bg)" stroke="var(--primary)" stroke-opacity="0.82" stroke-width="1.5"/>
        <path d="M32 15.6L32 12.4 M48.4 32L51.6 32 M32 48.4L32 51.6 M15.6 32L12.4 32" fill="none" stroke="var(--gear-rim-light)" stroke-opacity="0.85" stroke-width="1.35" stroke-linecap="round"/>
        <path d="M41 16.41L41.8 15.03 M47.59 23L48.97 22.2 M47.59 41L48.97 41.8 M41 47.59L41.8 48.97 M23 47.59L22.2 48.97 M16.41 41L15.03 41.8 M16.41 23L15.03 22.2 M23 16.41L22.2 15.03" fill="none" stroke="var(--secondary)" stroke-opacity="0.45" stroke-width="0.9" stroke-linecap="round"/>
      </g>
      <!-- Exact P1 Sonic emblem: glowing cobalt/cyan 3 swept-back left-pointing quills + inner speed-line glint -->
      <g class="emblem emblem-sonic" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="M44.4 21.42 Q37.11 15.95 28.72 16.68 Q20.69 17.77 15.22 23.97 Q20.69 26.16 26.16 27.26 Q18.5 28.72 14.12 33.46 Q20.69 34.92 27.62 36.38 Q21.79 40.03 20.33 45.86 Q28.35 45.86 35.28 41.12" stroke="#52c7ff" stroke-width="2.35"/>
        <path d="M40.39 25.8 Q41.85 31.64 34.19 34.92 Q37.84 36.74 42.21 36.38" stroke="rgba(230,247,255,0.95)" stroke-width="1.65"/>
      </g>
      <!-- Exact P1 Shadow emblem: glowing crimson/amber upturned quills + sharp ear + signature brow stripe -->
      <g class="emblem emblem-shadow" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="M17.77 21.42 Q27.99 15.95 35.28 17.04 L39.66 14.49 L40.39 21.79 Q45.86 20.33 49.51 23.97 Q45.86 29.45 40.76 30.18 Q46.23 31.64 48.78 34.55 Q44.77 37.84 38.57 38.2 Q42.58 41.48 44.4 44.4 Q37.47 46.23 30.54 43.31 Q24.34 39.3 25.8 34.19" stroke="#ff4d3d" stroke-width="2.3"/>
        <path d="M21.79 25.8 Q31.27 21.79 38.2 25.8 Q38.2 30.91 34.19 34.55" stroke="rgba(255,199,71,0.96)" stroke-width="1.65"/>
      </g>
      <!-- Exact P1 Silver emblem: 5-spike flared forehead quills + twin glowing cyan eyes + nose dot -->
      <g class="emblem emblem-silver" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="M24.34 36.38 Q18.14 35.28 14.49 31.27 Q18.87 27.99 24.34 28.72 Q21.42 23.97 21.06 19.23 Q25.8 22.52 28.72 26.16 L32 14.85 L35.28 26.16 Q38.2 22.52 42.94 19.23 Q42.58 23.97 39.66 28.72 Q45.13 27.99 49.51 31.27 Q45.86 35.28 39.66 36.38 Q36.01 36.74 32 39.66 Q27.99 36.74 24.34 36.38" stroke="#f0fcff" stroke-width="2.1"/>
        <path d="M23.97 42.21 Q26.53 39.66 29.45 43.31 M40.03 42.21 Q37.47 39.66 34.55 43.31" stroke="#3debff" stroke-width="1.95"/>
        <circle cx="32" cy="45.5" r="1.82" fill="#f0fcff" stroke="none"/>
      </g>
    </svg>
    <span id="gearDot"></span>
  </button>

  <div id="hud">
    <div id="statusPill" class="pill"><span class="dot"></span><span id="statusTxt">Connecting...</span></div>
    <button id="videoBtn" class="pill active" type="button">Live Video: ON</button>
    <button id="qualBtn" class="pill" type="button">Quality: Balanced</button>
    <button id="opBtn" class="pill" type="button">Opacity 78%</button>
    <button id="fsBtn" class="pill" type="button">⛶</button>
  </div>

  <div id="pad">
    <div id="camZone"></div>
    <div id="camRing"></div>
    <div id="controlsLayer">
      <div id="btnLB" class="sh" data-bit="256">LB</div>
      <div id="btnLT" class="sh" data-trig="lt">LT</div>
      <div id="btnRT" class="sh" data-trig="rt">RT</div>
      <div id="btnRB" class="sh" data-bit="512">RB</div>

      <div id="btnBack" class="menuBtn" data-bit="32">BACK</div>
      <div id="btnStart" class="menuBtn" data-bit="16">START</div>

      <div id="stickBase">
        <svg id="stickRingSvg" viewBox="0 0 120 120" aria-hidden="true">
          <!-- Outer primary ring matching P1 Sonic06StickView -->
          <circle cx="60" cy="60" r="57.5" fill="none" stroke="var(--primary)" stroke-width="2.8"/>
          <!-- Twin curved top & bottom Action-Gauge arcs -->
          <path d="M 21.8 28.0 A 50 50 0 0 1 98.2 28.0" fill="none" stroke="var(--secondary)" stroke-opacity="0.82" stroke-width="2.6" stroke-linecap="round"/>
          <path d="M 98.2 92.0 A 50 50 0 0 1 21.8 92.0" fill="none" stroke="var(--secondary)" stroke-opacity="0.82" stroke-width="2.6" stroke-linecap="round"/>
          <!-- 4 cardinal tick notches (N/S/E/W) -->
          <g stroke="var(--secondary)" stroke-opacity="0.52" stroke-width="1.6" stroke-linecap="round">
            <line x1="60" y1="6.5" x2="60" y2="14.5"/>
            <line x1="60" y1="105.5" x2="60" y2="113.5"/>
            <line x1="6.5" y1="60" x2="14.5" y2="60"/>
            <line x1="105.5" y1="60" x2="113.5" y2="60"/>
          </g>
        </svg>
        <div id="stickKnob"></div>
      </div>

      <div id="dpad">
        <svg id="dpadSvg" viewBox="0 0 100 100" aria-hidden="true">
          <!-- Seamless 12-vertex cross silhouette matching P1 Sonic06DPadView -->
          <polygon points="34,3 66,3 66,34 97,34 97,66 66,66 66,97 34,97 34,66 3,66 3,34 34,34"
                   fill="var(--fill)" stroke="var(--primary)" stroke-width="2.4" stroke-linejoin="round"/>
          <rect id="dUp"    class="darm-hi" x="36.5" y="5.5"  width="27" height="30" rx="5"/>
          <rect id="dDown"  class="darm-hi" x="36.5" y="64.5" width="27" height="30" rx="5"/>
          <rect id="dLeft"  class="darm-hi" x="5.5"  y="36.5" width="30" height="27" rx="5"/>
          <rect id="dRight" class="darm-hi" x="64.5" y="36.5" width="30" height="27" rx="5"/>
        </svg>
      </div>

      <div id="abxy">
        <div id="btnY" class="face"><span>Y</span><span class="pip"></span></div>
        <div id="btnX" class="face"><span>X</span><span class="pip"></span></div>
        <div id="btnB" class="face"><span>B</span><span class="pip"></span></div>
        <div id="btnA" class="face"><span>A</span><span class="pip"></span></div>
      </div>
    </div>
  </div>

  <div id="rotateHint">
    <h2 id="rotateTitle">Rotate your smartphone to landscape</h2>
    <p id="rotateDesc">KronosiOS 2P Controller works in landscape mode with multi-touch controls and live video from the host device.</p>
  </div>

<script>
(() => {
  const BIT_UP = 0x0001, BIT_DOWN = 0x0002, BIT_LEFT = 0x0004, BIT_RIGHT = 0x0008;
  const BIT_A = 0x1000, BIT_B = 0x2000, BIT_X = 0x4000, BIT_Y = 0x8000;

  const vpMeta = document.getElementById('vpMeta');
  const pad = document.getElementById('pad');
  const gearBtn = document.getElementById('gearBtn');
  const hud = document.getElementById('hud');
  const statusPill = document.getElementById('statusPill');
  const statusTxt = document.getElementById('statusTxt');
  const videoBtn = document.getElementById('videoBtn');
  const qualBtn = document.getElementById('qualBtn');
  const opBtn = document.getElementById('opBtn');
  const fsBtn = document.getElementById('fsBtn');
  const liveVideo = document.getElementById('liveVideo');
  const stickBase = document.getElementById('stickBase');
  const stickKnob = document.getElementById('stickKnob');
  const dpad = document.getElementById('dpad');
  const dUp = document.getElementById('dUp'), dDown = document.getElementById('dDown');
  const dLeft = document.getElementById('dLeft'), dRight = document.getElementById('dRight');
  const abxy = document.getElementById('abxy');
  const faceEls = {
    [BIT_A]: document.getElementById('btnA'),
    [BIT_B]: document.getElementById('btnB'),
    [BIT_X]: document.getElementById('btnX'),
    [BIT_Y]: document.getElementById('btnY'),
  };
  const camZone = document.getElementById('camZone');
  const camRing = document.getElementById('camRing');

  // Bulletproof iOS Safari anti-zoom lockout + visualViewport auto-recovery
  const kViewportLock = 'width=device-width,initial-scale=1.0,minimum-scale=1.0,maximum-scale=1.0,user-scalable=no,viewport-fit=cover';
  let lastTouchEndAt = 0;
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gestureend', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', (e) => { e.preventDefault(); }, { passive: false });
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (now - lastTouchEndAt <= 380) {
      e.preventDefault();
    }
    lastTouchEndAt = now;
  }, { passive: false });

  function recoverSafariZoom() {
    if (window.scrollX !== 0 || window.scrollY !== 0) {
      window.scrollTo(0, 0);
    }
    if (window.visualViewport && window.visualViewport.scale > 1.01) {
      window.scrollTo(0, 0);
      if (vpMeta) {
        vpMeta.setAttribute('content', 'width=device-width,initial-scale=1.0,minimum-scale=1.0,maximum-scale=1.0001,user-scalable=no,viewport-fit=cover');
        requestAnimationFrame(() => {
          vpMeta.setAttribute('content', kViewportLock);
          window.scrollTo(0, 0);
        });
      }
    }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', recoverSafariZoom);
    window.visualViewport.addEventListener('scroll', recoverSafariZoom);
  }
  setInterval(recoverSafariZoom, 800);

  // Automatic 15-language locale detection from browser/OS language settings
  const I18N = {
    en: {
      title: 'KronosiOS — 2P Controller',
      gearAria: '2P Settings',
      rotateTitle: 'Rotate your smartphone to landscape',
      rotateDesc: 'KronosiOS 2P Controller works in landscape mode with multi-touch controls and live video from the host device.',
      connecting: 'Connecting...',
      reconnecting: 'Reconnecting...',
      videoOn: 'Live Video: ON',
      videoWait: 'Video: Waiting...',
      ctrlOnly: 'Controller Only',
      qualPrefix: 'Quality: ',
      qual: ['Smooth', 'Balanced', 'High'],
      opPrefix: 'Opacity ',
      tvCtrlOnly: 'TV • Controller Only',
      dedicated2p: '2P • Dedicated Screen',
      connected2p: '2P Connected'
    },
    it: {
      title: 'KronosiOS — Controller 2P',
      gearAria: 'Impostazioni 2P',
      rotateTitle: 'Ruota lo smartphone in orizzontale',
      rotateDesc: 'KronosiOS Controller 2P funziona in modalità landscape con comandi multi-touch e video live dal dispositivo host.',
      connecting: 'Connessione...',
      reconnecting: 'Riconnessione...',
      videoOn: 'Video Live: ON',
      videoWait: 'Video: Attesa...',
      ctrlOnly: 'Solo Controller',
      qualPrefix: 'Qualità: ',
      qual: ['Fluida', 'Bilanciata', 'Alta'],
      opPrefix: 'Opacità ',
      tvCtrlOnly: 'TV • Solo Controller',
      dedicated2p: '2P • Schermo Dedicato',
      connected2p: '2P Connesso'
    },
    ja: {
      title: 'KronosiOS — 2Pコントローラー',
      gearAria: '2P設定',
      rotateTitle: 'スマートフォンを横向きにしてください',
      rotateDesc: 'KronosiOS 2Pコントローラーは横向き画面でマルチタッチ操作とホストからのライブ映像に対応します。',
      connecting: '接続中...',
      reconnecting: '再接続中...',
      videoOn: 'ライブ映像: ON',
      videoWait: '映像: 待機中...',
      ctrlOnly: 'コントローラー専用',
      qualPrefix: '画質: ',
      qual: ['スムーズ', 'バランス', '高画質'],
      opPrefix: '透過度 ',
      tvCtrlOnly: 'TV • コントローラー専用',
      dedicated2p: '2P • 専用画面',
      connected2p: '2P 接続済み'
    },
    de: {
      title: 'KronosiOS — 2P-Controller',
      gearAria: '2P-Einstellungen',
      rotateTitle: 'Smartphone ins Querformat drehen',
      rotateDesc: 'KronosiOS 2P-Controller funktioniert im Querformat mit Multi-Touch-Steuerung und Live-Video vom Host-Gerät.',
      connecting: 'Verbinden...',
      reconnecting: 'Neu verbinden...',
      videoOn: 'Live-Video: EIN',
      videoWait: 'Video: Warten...',
      ctrlOnly: 'Nur Controller',
      qualPrefix: 'Qualität: ',
      qual: ['Flüssig', 'Ausgewogen', 'Hoch'],
      opPrefix: 'Deckkraft ',
      tvCtrlOnly: 'TV • Nur Controller',
      dedicated2p: '2P • Eigener Bildschirm',
      connected2p: '2P Verbunden'
    },
    fr: {
      title: 'KronosiOS — Manette 2J',
      gearAria: 'Paramètres 2J',
      rotateTitle: 'Tournez votre smartphone en mode paysage',
      rotateDesc: 'La manette KronosiOS 2J fonctionne en mode paysage avec commandes multi-touch et vidéo live depuis l’appareil hôte.',
      connecting: 'Connexion...',
      reconnecting: 'Reconnexion...',
      videoOn: 'Vidéo Live : ON',
      videoWait: 'Vidéo : Attente...',
      ctrlOnly: 'Manette seule',
      qualPrefix: 'Qualité : ',
      qual: ['Fluide', 'Équilibrée', 'Élevée'],
      opPrefix: 'Opacité ',
      tvCtrlOnly: 'TV • Manette seule',
      dedicated2p: '2J • Écran dédié',
      connected2p: '2J Connecté'
    },
    es: {
      title: 'KronosiOS — Mando 2J',
      gearAria: 'Ajustes 2J',
      rotateTitle: 'Gira tu smartphone en horizontal',
      rotateDesc: 'KronosiOS Mando 2J funciona en modo horizontal con controles multitáctiles y vídeo en vivo desde el dispositivo host.',
      connecting: 'Conectando...',
      reconnecting: 'Reconectando...',
      videoOn: 'Vídeo en vivo: ON',
      videoWait: 'Vídeo: Esperando...',
      ctrlOnly: 'Solo Mando',
      qualPrefix: 'Calidad: ',
      qual: ['Fluida', 'Equilibrada', 'Alta'],
      opPrefix: 'Opacidad ',
      tvCtrlOnly: 'TV • Solo Mando',
      dedicated2p: '2J • Pantalla Dedicada',
      connected2p: '2J Conectado'
    },
    pt: {
      title: 'KronosiOS — Controle 2J',
      gearAria: 'Configurações 2J',
      rotateTitle: 'Gire o smartphone para a horizontal',
      rotateDesc: 'O Controle 2J do KronosiOS funciona em modo paisagem com controles multitoque e vídeo ao vivo do dispositivo host.',
      connecting: 'Conectando...',
      reconnecting: 'Reconectando...',
      videoOn: 'Vídeo ao vivo: ON',
      videoWait: 'Vídeo: Aguardando...',
      ctrlOnly: 'Só Controle',
      qualPrefix: 'Qualidade: ',
      qual: ['Fluida', 'Equilibrada', 'Alta'],
      opPrefix: 'Opacidade ',
      tvCtrlOnly: 'TV • Só Controle',
      dedicated2p: '2J • Tela Dedicada',
      connected2p: '2J Conectado'
    },
    'zh-Hans': {
      title: 'KronosiOS — 2P手柄',
      gearAria: '2P设置',
      rotateTitle: '请将手机横屏使用',
      rotateDesc: 'KronosiOS 2P手柄需在横屏模式下使用，支持多点触控与主机实时画面。',
      connecting: '连接中...',
      reconnecting: '重新连接中...',
      videoOn: '实时画面: 开',
      videoWait: '画面: 等待中...',
      ctrlOnly: '仅手柄',
      qualPrefix: '画质: ',
      qual: ['流畅', '均衡', '高画质'],
      opPrefix: '透明度 ',
      tvCtrlOnly: '电视 • 仅手柄',
      dedicated2p: '2P • 独立屏幕',
      connected2p: '2P 已连接'
    },
    'zh-Hant': {
      title: 'KronosiOS — 2P控制器',
      gearAria: '2P設定',
      rotateTitle: '請將手機轉為橫向',
      rotateDesc: 'KronosiOS 2P控制器在橫向模式運作，支援多點觸控與主機即時畫面。',
      connecting: '連線中...',
      reconnecting: '重新連線中...',
      videoOn: '即時畫面: 開',
      videoWait: '畫面: 等待中...',
      ctrlOnly: '僅控制器',
      qualPrefix: '畫質: ',
      qual: ['流暢', '均衡', '高畫質'],
      opPrefix: '透明度 ',
      tvCtrlOnly: '電視 • 僅控制器',
      dedicated2p: '2P • 專屬畫面',
      connected2p: '2P 已連線'
    },
    ko: {
      title: 'KronosiOS — 2P 컨트롤러',
      gearAria: '2P 설정',
      rotateTitle: '스마트폰을 가로로 회전하세요',
      rotateDesc: 'KronosiOS 2P 컨트롤러는 가로 모드에서 멀티터치 조작과 호스트 실시간 영상을 지원합니다.',
      connecting: '연결 중...',
      reconnecting: '재연결 중...',
      videoOn: '실시간 영상: 켜짐',
      videoWait: '영상: 대기 중...',
      ctrlOnly: '컨트롤러 전용',
      qualPrefix: '화질: ',
      qual: ['부드러움', '균형', '높음'],
      opPrefix: '투명도 ',
      tvCtrlOnly: 'TV • 컨트롤러 전용',
      dedicated2p: '2P • 전용 화면',
      connected2p: '2P 연결됨'
    },
    ru: {
      title: 'KronosiOS — Геймпад 2P',
      gearAria: 'Настройки 2P',
      rotateTitle: 'Поверните смартфон горизонтально',
      rotateDesc: 'Геймпад KronosiOS 2P работает в альбомной ориентации с мультитачем и трансляцией экрана с хоста.',
      connecting: 'Подключение...',
      reconnecting: 'Переподключение...',
      videoOn: 'Видео: ВКЛ',
      videoWait: 'Видео: Ожидание...',
      ctrlOnly: 'Только геймпад',
      qualPrefix: 'Качество: ',
      qual: ['Плавное', 'Баланс', 'Высокое'],
      opPrefix: 'Прозр. ',
      tvCtrlOnly: 'ТВ • Только геймпад',
      dedicated2p: '2P • Отдельный экран',
      connected2p: '2P Подключён'
    },
    nl: {
      title: 'KronosiOS — 2P-controller',
      gearAria: '2P-instellingen',
      rotateTitle: 'Draai je smartphone naar liggend',
      rotateDesc: 'KronosiOS 2P-controller werkt liggend met multi-touchbediening en live video vanaf het hostapparaat.',
      connecting: 'Verbinden...',
      reconnecting: 'Opnieuw verbinden...',
      videoOn: 'Live Video: AAN',
      videoWait: 'Video: Wachten...',
      ctrlOnly: 'Alleen Controller',
      qualPrefix: 'Kwaliteit: ',
      qual: ['Vloeiend', 'Gebalanceerd', 'Hoog'],
      opPrefix: 'Dekking ',
      tvCtrlOnly: 'TV • Alleen Controller',
      dedicated2p: '2P • Eigen Scherm',
      connected2p: '2P Verbonden'
    },
    pl: {
      title: 'KronosiOS — Kontroler 2P',
      gearAria: 'Ustawienia 2P',
      rotateTitle: 'Obróć smartfon poziomo',
      rotateDesc: 'Kontroler KronosiOS 2P działa w trybie poziomym z obsługą wielodotyku i obrazem na żywo z hosta.',
      connecting: 'Łączenie...',
      reconnecting: 'Ponowne łączenie...',
      videoOn: 'Wideo na żywo: WŁ',
      videoWait: 'Wideo: Oczekiwanie...',
      ctrlOnly: 'Tylko Kontroler',
      qualPrefix: 'Jakość: ',
      qual: ['Płynna', 'Zbalansowana', 'Wysoka'],
      opPrefix: 'Krycie ',
      tvCtrlOnly: 'TV • Tylko Kontroler',
      dedicated2p: '2P • Osobny Ekran',
      connected2p: '2P Połączono'
    },
    tr: {
      title: 'KronosiOS — 2P Kontrolcü',
      gearAria: '2P Ayarları',
      rotateTitle: 'Telefonunuzu yatay konuma çevirin',
      rotateDesc: 'KronosiOS 2P Kontrolcü yatay modda çoklu dokunmatik kontroller ve ana cihazdan canlı görüntü ile çalışır.',
      connecting: 'Bağlanıyor...',
      reconnecting: 'Yeniden bağlanıyor...',
      videoOn: 'Canlı Video: AÇIK',
      videoWait: 'Video: Bekleniyor...',
      ctrlOnly: 'Sadece Kontrolcü',
      qualPrefix: 'Kalite: ',
      qual: ['Akıcı', 'Dengeli', 'Yüksek'],
      opPrefix: 'Opaklık ',
      tvCtrlOnly: 'TV • Sadece Kontrolcü',
      dedicated2p: '2P • Ayrı Ekran',
      connected2p: '2P Bağlı'
    },
    ar: {
      title: 'KronosiOS — وحدة تحكم 2P',
      gearAria: 'إعدادات 2P',
      rotateTitle: 'أدر هاتفك إلى الوضع الأفقي',
      rotateDesc: 'تعمل وحدة تحكم KronosiOS 2P في الوضع الأفقي مع اللمس المتعدد والفيديو المباشر من الجهاز المضيف.',
      connecting: 'جارٍ الاتصال...',
      reconnecting: 'جارٍ إعادة الاتصال...',
      videoOn: 'فيديو مباشر: مفعل',
      videoWait: 'فيديو: انتظار...',
      ctrlOnly: 'تحكم فقط',
      qualPrefix: 'الجودة: ',
      qual: ['سلسة', 'متوازنة', 'عالية'],
      opPrefix: 'الشفافية ',
      tvCtrlOnly: 'تلفاز • تحكم فقط',
      dedicated2p: '2P • شاشة مخصصة',
      connected2p: '2P متصل'
    }
  };

  function detectLangCode() {
    const rawList = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || 'en'];
    for (let i = 0; i < rawList.length; i++) {
      const l = String(rawList[i] || '').toLowerCase();
      if (l.startsWith('it')) return 'it';
      if (l.startsWith('ja')) return 'ja';
      if (l.startsWith('de')) return 'de';
      if (l.startsWith('fr')) return 'fr';
      if (l.startsWith('es')) return 'es';
      if (l.startsWith('pt')) return 'pt';
      if (l.startsWith('zh-hant') || l.startsWith('zh-tw') || l.startsWith('zh-hk') || l.startsWith('zh-mo')) return 'zh-Hant';
      if (l.startsWith('zh')) return 'zh-Hans';
      if (l.startsWith('ko')) return 'ko';
      if (l.startsWith('ru')) return 'ru';
      if (l.startsWith('nl')) return 'nl';
      if (l.startsWith('pl')) return 'pl';
      if (l.startsWith('tr')) return 'tr';
      if (l.startsWith('ar')) return 'ar';
      if (l.startsWith('en')) return 'en';
    }
    return 'en';
  }
  const activeLang = detectLangCode();
  const L = I18N[activeLang] || I18N.en;
  document.documentElement.lang = activeLang;
  document.title = L.title;
  gearBtn.setAttribute('aria-label', L.gearAria);
  const rotateTitleEl = document.getElementById('rotateTitle');
  const rotateDescEl = document.getElementById('rotateDesc');
  if (rotateTitleEl) rotateTitleEl.textContent = L.rotateTitle;
  if (rotateDescEl) rotateDescEl.textContent = L.rotateDesc;
  statusTxt.textContent = L.connecting;

  // State
  let ws = null;
  let wsConnected = false;
  let hostTvLocked = false;
  let dedicated2P = false;
  let qualityIdx = 1;
  const qualityLabels = L.qual;
  let videoWanted = true;
  let videoLiveReady = false;
  let hudOpen = false;
  let hudAutoCloseTimer = null;
  let opLevels = [
    { key: 'mid', label: L.opPrefix + '78%' },
    { key: 'low', label: L.opPrefix + '48%' },
    { key: 'high', label: L.opPrefix + '94%' }
  ];
  let opIdx = 0;
  opBtn.textContent = opLevels[opIdx].label;

  // Per-pointer tracking for rock-solid multi-touch
  const pointers = new Map();
  let stickPointerId = null;
  let stickOriginX = 0, stickOriginY = 0;
  let state = { buttons: 0, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 };
  let lastSent = '';
  let wsFlushTimer = null;
  let rumbleTimer = null;
  let cachedGeo = null;

  function refreshLayoutCache() {
    const sr = stickBase.getBoundingClientRect();
    const dr = dpad.getBoundingClientRect();
    const ar = abxy.getBoundingClientRect();
    const cr = camZone.getBoundingClientRect();
    const lbR = document.getElementById('btnLB').getBoundingClientRect();
    const btns = Array.from(document.querySelectorAll('.sh, .menuBtn')).map((el) => ({
      el,
      rect: el.getBoundingClientRect(),
      isShoulder: el.classList.contains('sh')
    }));
    const faces = Object.entries(faceEls).map(([bit, el]) => {
      const r = el.getBoundingClientRect();
      return { bit: Number(bit), cx: r.left + r.width * 0.5, cy: r.top + r.height * 0.5 };
    });
    cachedGeo = {
      stick: sr,
      stickCX: sr.left + sr.width * 0.5,
      stickCY: sr.top + sr.height * 0.5,
      stickR: sr.width * 0.5,
      stickZoneTop: lbR.bottom + 4,
      stickZoneRight: Math.max(sr.right + 14, dr.left - 4),
      dpad: dr,
      abxy: ar,
      cam: cr,
      btns,
      faces
    };
  }
  function getGeo() {
    if (!cachedGeo || cachedGeo.stick.width < 10) refreshLayoutCache();
    return cachedGeo;
  }
  window.addEventListener('resize', () => { cachedGeo = null; requestAnimationFrame(refreshLayoutCache); });
  window.addEventListener('orientationchange', () => { cachedGeo = null; setTimeout(refreshLayoutCache, 120); });

  function setHudOpen(open, autoCloseMs) {
    hudOpen = open;
    hud.classList.toggle('open', open);
    gearBtn.classList.toggle('open', open);
    clearTimeout(hudAutoCloseTimer);
    if (open && autoCloseMs > 0) {
      hudAutoCloseTimer = setTimeout(() => setHudOpen(false, 0), autoCloseMs);
    }
  }

  function applyLayoutMode() {
    const showVideo = !hostTvLocked && videoWanted && videoLiveReady;
    document.body.classList.toggle('tv-locked', hostTvLocked);
    document.body.classList.toggle('dedicated-2p', !hostTvLocked && dedicated2P);
    document.body.classList.toggle('mode-video', showVideo);
    document.body.classList.toggle('mode-large', !showVideo);
    gearBtn.classList.toggle('ok', wsConnected);
    videoBtn.classList.toggle('active', !hostTvLocked && videoWanted);
    videoBtn.textContent = videoWanted ? (videoLiveReady ? L.videoOn : L.videoWait) : L.ctrlOnly;
    qualBtn.textContent = L.qualPrefix + (qualityLabels[qualityIdx] || qualityLabels[1]);
    if (wsConnected) {
      if (hostTvLocked) statusTxt.textContent = L.tvCtrlOnly;
      else if (dedicated2P) statusTxt.textContent = L.dedicated2p;
      else statusTxt.textContent = L.connected2p;
    }
    cachedGeo = null;
    requestAnimationFrame(refreshLayoutCache);
  }

  function startVideoStream() {
    if (hostTvLocked || !videoWanted) return;
    liveVideo.src = '/stream.mjpg?t=' + Date.now();
  }

  function stopVideoStream() {
    videoLiveReady = false;
    liveVideo.removeAttribute('src');
    liveVideo.src = '';
    applyLayoutMode();
  }

  liveVideo.addEventListener('load', () => {
    if (hostTvLocked || !videoWanted) return;
    if (!videoLiveReady) {
      videoLiveReady = true;
      applyLayoutMode();
    }
  });
  liveVideo.addEventListener('error', () => {
    if (hostTvLocked || !videoWanted) return;
    videoLiveReady = false;
    applyLayoutMode();
    setTimeout(() => { if (!hostTvLocked && videoWanted && wsConnected) startVideoStream(); }, 1200);
  });

  // Instant pointerdown bindings on HUD buttons (eliminates Safari click/double-tap zoom!)
  function bindInstantTap(el, fn) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn(e);
    }, { passive: false });
  }

  bindInstantTap(gearBtn, () => {
    setHudOpen(!hudOpen, hudOpen ? 0 : 7500);
  });

  bindInstantTap(videoBtn, () => {
    if (hostTvLocked) return;
    videoWanted = !videoWanted;
    if (videoWanted) {
      applyLayoutMode();
      startVideoStream();
    } else {
      stopVideoStream();
    }
    setHudOpen(true, 4500);
  });

  bindInstantTap(qualBtn, () => {
    if (hostTvLocked) return;
    qualityIdx = (qualityIdx + 1) % 3;
    applyLayoutMode();
    if (ws && ws.readyState === 1) {
      try { ws.send('Q,' + qualityIdx); } catch (_) {}
    }
    setHudOpen(true, 4500);
  });

  bindInstantTap(opBtn, () => {
    opIdx = (opIdx + 1) % opLevels.length;
    document.body.setAttribute('data-op', opLevels[opIdx].key);
    opBtn.textContent = opLevels[opIdx].label;
    setHudOpen(true, 4500);
  });

  bindInstantTap(fsBtn, () => {
    const el = document.documentElement;
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    } else {
      if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
    setHudOpen(false, 0);
  });

  function sendState(force, urgent) {
    if (!ws || ws.readyState !== 1) return;
    const msg = \`S,\${state.buttons},\${state.lt},\${state.rt},\${state.lx},\${state.ly},\${state.rx},\${state.ry}\`;
    if (!force && msg === lastSent) return;
    // Prevent Hotspot/Wi-Fi TCP queue bloat during rapid analog drags while never delaying button presses/releases
    if (!force && !urgent && ws.bufferedAmount > 512) {
      if (!wsFlushTimer) {
        wsFlushTimer = setTimeout(() => {
          wsFlushTimer = null;
          sendState(false, true);
        }, 12);
      }
      return;
    }
    if (wsFlushTimer) { clearTimeout(wsFlushTimer); wsFlushTimer = null; }
    lastSent = msg;
    try { ws.send(msg); } catch (_) {}
  }

  function recomputeButtons() {
    let bits = 0, lt = 0, rt = 0;
    let dmask = 0;
    const pressedFaces = new Set();
    document.querySelectorAll('.sh, .menuBtn').forEach(el => el.classList.remove('pressed'));

    for (const p of pointers.values()) {
      if (p.role === 'btn') {
        if (p.bit) bits |= p.bit;
        if (p.trig === 'lt') lt = 255;
        if (p.trig === 'rt') rt = 255;
        if (p.el) p.el.classList.add('pressed');
      } else if (p.role === 'dpad') {
        bits |= p.dmask;
        dmask |= p.dmask;
      } else if (p.role === 'abxy') {
        if (p.faceBit) {
          bits |= p.faceBit;
          pressedFaces.add(p.faceBit);
        }
      }
    }
    dUp.classList.toggle('lit', !!(dmask & BIT_UP));
    dDown.classList.toggle('lit', !!(dmask & BIT_DOWN));
    dLeft.classList.toggle('lit', !!(dmask & BIT_LEFT));
    dRight.classList.toggle('lit', !!(dmask & BIT_RIGHT));
    for (const [b, el] of Object.entries(faceEls)) {
      el.classList.toggle('pressed', pressedFaces.has(Number(b)));
    }
    state.buttons = bits;
    state.lt = lt;
    state.rt = rt;
    sendState(false, true);
  }

  function beginStickAt(pointerId, cx, cy) {
    const g = getGeo();
    const distFromCenter = Math.hypot(cx - g.stickCX, cy - g.stickCY);
    if (distFromCenter <= g.stickR * 1.10) {
      stickOriginX = g.stickCX;
      stickOriginY = g.stickCY;
    } else {
      stickOriginX = cx;
      stickOriginY = cy;
    }
    stickPointerId = pointerId;
    pointers.set(pointerId, { role: 'stick' });
    evalStick(cx, cy);
  }

  function evalStick(cx, cy) {
    const g = getGeo();
    const maxR = Math.max(26, g.stick.width * 0.30);
    let dx = cx - stickOriginX;
    let dy = -(cy - stickOriginY);
    let dist = Math.hypot(dx, dy);

    // Soft-leashed dynamic stick origin so fast direction reversals respond instantly
    const leashR = maxR * 1.18;
    if (dist > leashR && dist > 0.5) {
      const pull = dist - leashR;
      const ux = dx / dist;
      const uy = (cy - stickOriginY) / dist;
      let nextOX = stickOriginX + ux * pull;
      let nextOY = stickOriginY + uy * pull;
      const anchorDX = nextOX - g.stickCX;
      const anchorDY = nextOY - g.stickCY;
      const anchorDist = Math.hypot(anchorDX, anchorDY);
      const anchorMax = g.stickR * 0.95;
      if (anchorDist > anchorMax && anchorDist > 0.5) {
        nextOX = g.stickCX + (anchorDX / anchorDist) * anchorMax;
        nextOY = g.stickCY + (anchorDY / anchorDist) * anchorMax;
      }
      stickOriginX = nextOX;
      stickOriginY = nextOY;
      dx = cx - stickOriginX;
      dy = -(cy - stickOriginY);
      dist = Math.hypot(dx, dy);
    }

    let nx = 0, ny = 0, vx = 0, vy = 0;
    if (dist > 0.5) {
      const mag = Math.min(1, dist / maxR);
      const ux = dx / dist, uy = dy / dist;
      vx = ux * mag * maxR;
      vy = -uy * mag * maxR;
      // 4% micro-deadzone + Xbox 360 deadzone floor (0.24) so subtle tilts move Sonic immediately
      const kDead = 0.04, kSat = 0.85, kMinActiveOut = 0.24;
      if (mag > kDead) {
        const rem = Math.min(1, (mag - kDead) / (kSat - kDead));
        const curv = kMinActiveOut + (1 - kMinActiveOut) * Math.pow(rem, 0.78);
        nx = ux * curv;
        ny = uy * curv;
      }
    }
    stickKnob.style.transform = \`translate3d(\${vx.toFixed(1)}px, \${vy.toFixed(1)}px, 0)\`;
    state.lx = Math.round(nx * 32767);
    state.ly = Math.round(ny * 32767);
    sendState(false, false);
  }

  function evalDPad(cx, cy) {
    const r = getGeo().dpad;
    const dx = cx - (r.left + r.width * 0.5);
    const dy = cy - (r.top + r.height * 0.5);
    const dead = r.width * 0.12;
    if (Math.hypot(dx, dy) < dead) return 0;
    const deg = Math.atan2(dy, dx) * 180 / Math.PI;
    let m = 0;
    if (deg > -157.5 && deg < -22.5) m |= BIT_UP;
    if (deg > 22.5 && deg < 157.5) m |= BIT_DOWN;
    if (deg > 112.5 || deg < -112.5) m |= BIT_LEFT;
    if (deg > -67.5 && deg < 67.5) m |= BIT_RIGHT;
    return m;
  }

  function evalABXY(cx, cy) {
    let bestBit = 0, bestD = 1e9;
    for (const f of getGeo().faces) {
      const d = Math.hypot(cx - f.cx, cy - f.cy);
      if (d < bestD) { bestD = d; bestBit = f.bit; }
    }
    return bestD <= 68 ? bestBit : 0;
  }

  function evalCam(p, cx, cy) {
    const dx = cx - p.ox;
    const dy = -(cy - p.oy);
    const maxR = 64;
    const dist = Math.hypot(dx, dy);
    let nx = 0, ny = 0;
    if (dist > 4) {
      const mag = Math.min(1, (dist - 4) / maxR);
      nx = (dx / dist) * mag;
      ny = (dy / dist) * mag;
    }
    camRing.style.left = cx + 'px';
    camRing.style.top = cy + 'px';
    camRing.style.opacity = '0.72';
    state.rx = Math.round(nx * 32767);
    state.ry = Math.round(ny * 32767);
    sendState(false, false);
  }

  function hitStaticBtn(cx, cy) {
    for (const item of getGeo().btns) {
      const r = item.rect;
      const botPad = item.isShoulder ? 8 : 12;
      if (cx >= r.left - 12 && cx <= r.right + 12 && cy >= r.top - 12 && cy <= r.bottom + botPad) {
        return item.el;
      }
    }
    return null;
  }

  function inRectObj(r, cx, cy, marginL, marginT, marginR, marginB) {
    return cx >= r.left - marginL && cx <= r.right + marginR && cy >= r.top - marginT && cy <= r.bottom + marginB;
  }

  function inLeftStickZone(cx, cy) {
    const g = getGeo();
    return cx >= 0 && cx <= g.stickZoneRight && cy >= g.stickZoneTop;
  }

  function isDirectStickHit(cx, cy) {
    const g = getGeo();
    return Math.hypot(cx - g.stickCX, cy - g.stickCY) <= g.stickR + 14;
  }

  pad.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#hud') || e.target.closest('#gearBtn')) return;
    if (hudOpen) setHudOpen(false, 0);
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch (_) {}
    const cx = e.clientX, cy = e.clientY;
    const g = getGeo();

    const btn = hitStaticBtn(cx, cy);
    if (btn) {
      pointers.set(e.pointerId, {
        role: 'btn', el: btn,
        bit: Number(btn.dataset.bit || 0),
        trig: btn.dataset.trig || ''
      });
      if (navigator.vibrate) navigator.vibrate(10);
      recomputeButtons();
      return;
    }
    // Prioritize direct hits on/around the analog stick BEFORE D-Pad so right-edge drags never trigger D-Pad
    if (stickPointerId === null && isDirectStickHit(cx, cy)) {
      beginStickAt(e.pointerId, cx, cy);
      return;
    }
    if (inRectObj(g.dpad, cx, cy, 4, 14, 14, 14)) {
      pointers.set(e.pointerId, { role: 'dpad', dmask: evalDPad(cx, cy) });
      if (navigator.vibrate) navigator.vibrate(8);
      recomputeButtons();
      return;
    }
    if (stickPointerId === null && inLeftStickZone(cx, cy)) {
      beginStickAt(e.pointerId, cx, cy);
      return;
    }
    if (inRectObj(g.abxy, cx, cy, 18, 18, 18, 18)) {
      const fb = evalABXY(cx, cy);
      if (fb) {
        pointers.set(e.pointerId, { role: 'abxy', faceBit: fb });
        if (navigator.vibrate) navigator.vibrate(12);
        recomputeButtons();
        return;
      }
    }
    if (inRectObj(g.cam, cx, cy, 0, 0, 0, 0)) {
      const rec = { role: 'cam', ox: cx, oy: cy };
      pointers.set(e.pointerId, rec);
      evalCam(rec, cx, cy);
    }
  }, { passive: false });

  pad.addEventListener('pointermove', (e) => {
    let p = pointers.get(e.pointerId);
    const cx = e.clientX, cy = e.clientY;
    if (!p) {
      // Seamless drag adoption if a thumb started during a quick handoff and is now moving in left-stick zone
      if (stickPointerId === null && e.buttons !== 0 && inLeftStickZone(cx, cy)) {
        e.preventDefault();
        beginStickAt(e.pointerId, cx, cy);
      }
      return;
    }
    e.preventDefault();
    if (p.role === 'stick') {
      if (e.pointerId === stickPointerId) evalStick(cx, cy);
    } else if (p.role === 'dpad') {
      const m = evalDPad(cx, cy);
      if (m !== p.dmask) { p.dmask = m; recomputeButtons(); }
    } else if (p.role === 'abxy') {
      const fb = evalABXY(cx, cy);
      if (fb !== p.faceBit) { p.faceBit = fb; recomputeButtons(); }
    } else if (p.role === 'cam') {
      evalCam(p, cx, cy);
    }
  }, { passive: false });

  function endPointer(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    if (p.role === 'stick') {
      if (e.pointerId === stickPointerId) {
        stickPointerId = null;
        stickKnob.style.transform = 'translate3d(0,0,0)';
        state.lx = 0; state.ly = 0;
        sendState(false, true);
      }
    } else if (p.role === 'cam') {
      camRing.style.opacity = '0';
      state.rx = 0; state.ry = 0;
      sendState(false, true);
    } else {
      recomputeButtons();
    }
  }
  pad.addEventListener('pointerup', endPointer);
  pad.addEventListener('pointercancel', endPointer);
  pad.addEventListener('lostpointercapture', endPointer);
  window.addEventListener('blur', () => {
    pointers.clear();
    stickPointerId = null;
    stickKnob.style.transform = 'translate3d(0,0,0)';
    camRing.style.opacity = '0';
    state = { buttons: 0, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 };
    recomputeButtons();
    sendState(true, true);
  });

  function connectWS() {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(proto + location.host + '/ws');
    ws.onopen = () => {
      wsConnected = true;
      statusPill.classList.add('ok');
      applyLayoutMode();
      setHudOpen(true, 2400);
      sendState(true);
      if (!hostTvLocked && videoWanted) startVideoStream();
    };
    ws.onmessage = (ev) => {
      const t = String(ev.data || '');
      if (t.startsWith('R,')) {
        const parts = t.split(',');
        const lo = Number(parts[1] || 0), hi = Number(parts[2] || 0);
        const active = (lo > 4000 || hi > 4000);
        pad.classList.toggle('rumble', active);
        if (active && navigator.vibrate) navigator.vibrate(28);
        clearTimeout(rumbleTimer);
        if (active) rumbleTimer = setTimeout(() => pad.classList.remove('rumble'), 220);
      } else if (t.startsWith('T,')) {
        const idx = Number(t.slice(2));
        const names = ['sonic', 'shadow', 'silver'];
        document.body.setAttribute('data-theme', names[idx] || 'sonic');
      } else if (t.startsWith('M,')) {
        const parts = t.split(',');
        const prevTv = hostTvLocked;
        hostTvLocked = Number(parts[1] || 0) !== 0;
        dedicated2P = Number(parts[2] || 0) !== 0;
        const q = Number(parts[3]);
        if (!Number.isNaN(q) && q >= 0 && q <= 2) qualityIdx = q;
        if (hostTvLocked) {
          stopVideoStream();
        } else if (prevTv && videoWanted && wsConnected) {
          startVideoStream();
        }
        applyLayoutMode();
      }
    };
    ws.onclose = () => {
      wsConnected = false;
      statusPill.classList.remove('ok');
      gearBtn.classList.remove('ok');
      statusTxt.textContent = L.reconnecting;
      setHudOpen(true, 0);
      setTimeout(connectWS, 900);
    };
    ws.onerror = () => { try { ws.close(); } catch (_) {} };
  }

  // Heartbeat keeps NAT/Hotspot WebSocket snappy
  setInterval(() => { if (wsConnected) sendState(true); }, 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (!ws || ws.readyState > 1)) connectWS();
  });

  applyLayoutMode();
  connectWS();
})();
</script>
</body>
</html>)KRONOS_P2_HTML";

// Thread-safe 4-slot P2 gamepad snapshot
MarathonTouchGamepadState g_p2Slots[4]{};
std::atomic<uint32_t> g_p2ActiveSlot{0};
std::atomic<int> g_p2Theme{MARATHON_THEME_SONIC};
std::atomic<bool> g_p2DedicatedEnabled{false};
std::atomic<int> g_p2VideoQuality{MARATHON_P2_QUALITY_BALANCED};
std::atomic<bool> g_p2TvModeActive{false};
std::atomic<int> g_p2DetectedSplitLayout{MARATHON_P2_SPLIT_NONE};

std::mutex g_p2NetMutex;
std::string g_p2Url = "http://172.20.10.1:8765";
uint16_t g_p2Port = 8765;
uint16_t g_preferredPort = 8765;

std::atomic<bool> g_serverWanted{false};
std::atomic<bool> g_serverRunning{false};
std::atomic<bool> g_listenerReady{false};
std::atomic<bool> g_p2Connected{false};
std::atomic<int>  g_videoClientCount{0};
std::atomic<MarathonP2StateCallback> g_stateCallback{nullptr};

static dispatch_queue_t g_p2Queue = nil;
static dispatch_queue_t g_jpegQueue = nil;
static nw_listener_t g_listener = nil;
static dispatch_source_t g_watchdogTimer = nil;
static NSMutableSet<KronosP2Conn *> *g_activeConns = nil;
static NSMutableSet<KronosP2Conn *> *g_videoConns = nil;
static KronosP2Conn *g_wsConn = nil;
static NSData *g_lastJpegFrame = nil;
static UIBackgroundTaskIdentifier g_bgTaskId = UIBackgroundTaskInvalid;

// Lazy Metal capture pipeline (0 MB allocated unless a browser connects to /stream.mjpg!)
static std::mutex g_captureInitMutex;
static id<MTLDevice> g_captureDevice = nil;
static id<MTLRenderPipelineState> g_capturePSO = nil;
static id<MTLTexture> g_captureTex[2] = { nil, nil };
static uint32_t g_captureTexW = 0u;
static uint32_t g_captureTexH = 0u;
static std::atomic<bool> g_captureSlotBusy[2] = { false, false };
static std::atomic<uint32_t> g_captureNextSlot{0};
static std::atomic<double> g_lastCaptureTimeSec{0.0};
static std::vector<uint8_t> g_jpegScratchRgb;

struct P2StreamUniforms {
    float gamma;
    float cropX;
    float cropY;
    float cropW;
    float cropH;
    uint32_t hasUi;
    uint32_t pad0;
    uint32_t pad1;
};

static dispatch_queue_t GetP2Queue() {
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        dispatch_queue_attr_t attr = dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_UTILITY, 0);
        g_p2Queue = dispatch_queue_create("com.hiperema.kronos06.p2server", attr);
        g_jpegQueue = dispatch_queue_create("com.hiperema.kronos06.p2jpeg", attr);
        g_activeConns = [[NSMutableSet alloc] init];
        g_videoConns = [[NSMutableSet alloc] init];
    });
    return g_p2Queue;
}

static void NotifyStateChanged() {
    MarathonP2StateCallback cb = g_stateCallback.load(std::memory_order_acquire);
    if (!cb) return;
    const bool running   = g_serverRunning.load(std::memory_order_acquire);
    const bool connected = g_p2Connected.load(std::memory_order_acquire);
    const bool streaming = (g_videoClientCount.load(std::memory_order_acquire) > 0);
    std::string urlCopy;
    {
        std::lock_guard<std::mutex> lock(g_p2NetMutex);
        urlCopy = g_p2Url;
    }
    NSString *nsUrl = [NSString stringWithUTF8String:urlCopy.c_str()];
    dispatch_async(dispatch_get_main_queue(), ^{
        cb(running, connected, nsUrl ? nsUrl.UTF8String : "http://172.20.10.1:8765", streaming);
    });
}

// Triggers iOS Local Network permission dialog at most once per app launch (prevents repeated AirPlay/TV interruptions)
static void TriggerLocalNetworkPromptAsync() {
    static std::atomic<bool> s_localNetPrompted{false};
    if (s_localNetPrompted.exchange(true, std::memory_order_acq_rel)) return;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        int s = socket(AF_INET, SOCK_DGRAM, 0);
        if (s < 0) return;
        int broadcast = 1;
        setsockopt(s, SOL_SOCKET, SO_BROADCAST, &broadcast, sizeof(broadcast));
        struct sockaddr_in dst{};
        dst.sin_family = AF_INET;
        dst.sin_port = htons(9);
        dst.sin_addr.s_addr = inet_addr("255.255.255.255");
        const char pingByte = 0;
        sendto(s, &pingByte, 1, 0, reinterpret_cast<struct sockaddr*>(&dst), sizeof(dst));
        close(s);
    });
}

// Prioritizes iOS Personal Hotspot (bridge100 -> 172.20.10.1), then Wi-Fi LAN (en0), then other local interfaces
static std::string DetectBestHostIPv4() {
    struct ifaddrs* ifaddr = nullptr;
    if (getifaddrs(&ifaddr) != 0 || !ifaddr) {
        return "172.20.10.1";
    }
    std::string hotspotIp;
    std::string wifiIp;
    std::string fallbackIp;
    for (struct ifaddrs* ifa = ifaddr; ifa != nullptr; ifa = ifa->ifa_next) {
        if (!ifa->ifa_addr || ifa->ifa_addr->sa_family != AF_INET) continue;
        if (!(ifa->ifa_flags & IFF_UP) || (ifa->ifa_flags & IFF_LOOPBACK)) continue;
        char ipBuf[INET_ADDRSTRLEN] = {};
        auto* sin = reinterpret_cast<struct sockaddr_in*>(ifa->ifa_addr);
        if (!inet_ntop(AF_INET, &sin->sin_addr, ipBuf, sizeof(ipBuf))) continue;
        std::string ip(ipBuf);
        if (ip.rfind("169.254.", 0) == 0 || ip.rfind("127.", 0) == 0) continue;
        std::string name(ifa->ifa_name ? ifa->ifa_name : "");
        if (name.rfind("pdp_ip", 0) == 0 || name.rfind("utun", 0) == 0 || name.rfind("ipsec", 0) == 0) {
            continue;
        }
        if (name == "bridge100" || name.rfind("bridge", 0) == 0 || ip.rfind("172.20.10.", 0) == 0) {
            if (hotspotIp.empty()) hotspotIp = ip;
        } else if (name == "en0") {
            if (wifiIp.empty()) wifiIp = ip;
        } else if (name.rfind("en", 0) == 0 || name.rfind("ap", 0) == 0) {
            if (fallbackIp.empty()) fallbackIp = ip;
        }
    }
    freeifaddrs(ifaddr);
    if (!hotspotIp.empty()) return hotspotIp;
    if (!wifiIp.empty()) return wifiIp;
    if (!fallbackIp.empty()) return fallbackIp;
    return "172.20.10.1";
}

static std::string ComputeWebSocketAcceptKey(const std::string& clientKey) {
    static const char* kGuid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    std::string combined = clientKey + kGuid;
    unsigned char sha1[CC_SHA1_DIGEST_LENGTH];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    CC_SHA1(combined.data(), static_cast<CC_LONG>(combined.size()), sha1);
#pragma clang diagnostic pop
    @autoreleasepool {
        NSData *digest = [NSData dataWithBytes:sha1 length:CC_SHA1_DIGEST_LENGTH];
        NSString *b64 = [digest base64EncodedStringWithOptions:0];
        return b64 ? std::string(b64.UTF8String) : std::string();
    }
}

static void PublishP2Snapshot(const MarathonTouchGamepadState& snap) {
    uint32_t next = (g_p2ActiveSlot.load(std::memory_order_relaxed) + 1u) & 3u;
    g_p2Slots[next] = snap;
    g_p2ActiveSlot.store(next, std::memory_order_release);
}

static void ResetP2Snapshot() {
    MarathonTouchGamepadState empty{};
    PublishP2Snapshot(empty);
}

static void PushModeStateToClientAsync();

static void ParseP2StateMessage(const std::string& msg) {
    if (msg.size() >= 3 && msg[0] == 'Q' && msg[1] == ',') {
        int q = std::atoi(msg.c_str() + 2);
        q = std::clamp(q, static_cast<int>(MARATHON_P2_QUALITY_SMOOTH), static_cast<int>(MARATHON_P2_QUALITY_HIGH));
        g_p2VideoQuality.store(q, std::memory_order_release);
        PushModeStateToClientAsync();
        return;
    }
    if (msg.size() < 3 || msg[0] != 'S' || msg[1] != ',') return;
    int buttons = 0, lt = 0, rt = 0, lx = 0, ly = 0, rx = 0, ry = 0;
    int parsed = std::sscanf(msg.c_str(), "S,%d,%d,%d,%d,%d,%d,%d",
                             &buttons, &lt, &rt, &lx, &ly, &rx, &ry);
    if (parsed < 7) return;
    auto clampU8 = [](int v) -> uint8_t {
        return static_cast<uint8_t>(std::clamp(v, 0, 255));
    };
    auto clampI16 = [](int v) -> int16_t {
        return static_cast<int16_t>(std::clamp(v, -32768, 32767));
    };
    MarathonTouchGamepadState snap{};
    snap.buttons      = static_cast<uint32_t>(buttons & 0xFFFF);
    snap.leftTrigger  = clampU8(lt);
    snap.rightTrigger = clampU8(rt);
    snap.thumbLX      = clampI16(lx);
    snap.thumbLY      = clampI16(ly);
    snap.thumbRX      = clampI16(rx);
    snap.thumbRY      = clampI16(ry);
    PublishP2Snapshot(snap);
}

static std::string ExtractHeaderValue(const std::string& req, const char* headerName) {
    std::string lowerReq = req;
    for (char& c : lowerReq) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    std::string needle = std::string("\\r\\n") + headerName + ":";
    for (char& c : needle) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    size_t pos = lowerReq.find(needle);
    if (pos == std::string::npos) return {};
    size_t valStart = pos + needle.size();
    while (valStart < req.size() && (req[valStart] == ' ' || req[valStart] == '\\t')) valStart++;
    size_t valEnd = req.find("\\r\\n", valStart);
    if (valEnd == std::string::npos) valEnd = req.size();
    while (valEnd > valStart && (req[valEnd - 1] == ' ' || req[valEnd - 1] == '\\r')) valEnd--;
    return req.substr(valStart, valEnd - valStart);
}

static void CloseConnOnQueue(KronosP2Conn *wrapper) {
    if (!wrapper || wrapper.closed) return;
    wrapper.closed = YES;
    if (wrapper.conn) {
        nw_connection_cancel(wrapper.conn);
        wrapper.conn = nil;
    }
    [g_activeConns removeObject:wrapper];
    bool stateChanged = false;
    if (wrapper.isVideoStream) {
        [g_videoConns removeObject:wrapper];
        g_videoClientCount.store(static_cast<int>(g_videoConns.count), std::memory_order_release);
        stateChanged = true;
    }
    if (g_wsConn == wrapper) {
        g_wsConn = nil;
        ResetP2Snapshot();
        g_p2Connected.store(false, std::memory_order_release);
        stateChanged = true;
    }
    if (stateChanged) {
        NotifyStateChanged();
    }
}

static void SendRawOnQueue(KronosP2Conn *wrapper, const void* data, size_t len, BOOL closeAfter) {
    if (!wrapper || wrapper.closed || !wrapper.conn || !data || len == 0) return;
    dispatch_data_t payload = dispatch_data_create(data, len, g_p2Queue, DISPATCH_DATA_DESTRUCTOR_DEFAULT);
    nw_connection_send(wrapper.conn, payload, NW_CONNECTION_DEFAULT_MESSAGE_CONTEXT, closeAfter, ^(nw_error_t error) {
        if (error || closeAfter) {
            CloseConnOnQueue(wrapper);
        }
    });
}

static void SendWsFrameOnQueue(KronosP2Conn *wrapper, uint8_t opcode, const void* data, size_t len) {
    if (!wrapper || wrapper.closed || !wrapper.conn) return;
    std::vector<uint8_t> frame;
    frame.reserve(len + 10);
    frame.push_back(static_cast<uint8_t>(0x80u | (opcode & 0x0Fu)));
    if (len < 126) {
        frame.push_back(static_cast<uint8_t>(len));
    } else if (len <= 0xFFFF) {
        frame.push_back(126);
        frame.push_back(static_cast<uint8_t>((len >> 8) & 0xFF));
        frame.push_back(static_cast<uint8_t>(len & 0xFF));
    } else {
        frame.push_back(127);
        for (int shift = 56; shift >= 0; shift -= 8) {
            frame.push_back(static_cast<uint8_t>((static_cast<uint64_t>(len) >> shift) & 0xFF));
        }
    }
    if (data && len > 0) {
        const auto* bytes = static_cast<const uint8_t*>(data);
        frame.insert(frame.end(), bytes, bytes + len);
    }
    SendRawOnQueue(wrapper, frame.data(), frame.size(), NO);
}

static void SendModeStateToConnOnQueue(KronosP2Conn *wrapper) {
    if (!wrapper || wrapper.closed || !wrapper.conn) return;
    const int tv = g_p2TvModeActive.load(std::memory_order_acquire) ? 1 : 0;
    const int dedicated = (!tv && MarathonIOS_P2IsDedicatedSplitActive()) ? 1 : 0;
    const int qual = g_p2VideoQuality.load(std::memory_order_acquire);
    char msg[32];
    int len = std::snprintf(msg, sizeof(msg), "M,%d,%d,%d", tv, dedicated, qual);
    if (len > 0) {
        SendWsFrameOnQueue(wrapper, 0x1, msg, static_cast<size_t>(len));
    }
}

static void PushModeStateToClientAsync() {
    if (!g_p2Connected.load(std::memory_order_acquire)) return;
    dispatch_async(GetP2Queue(), ^{
        if (g_wsConn && !g_wsConn.closed) {
            SendModeStateToConnOnQueue(g_wsConn);
        }
    });
}

static void CloseAllVideoStreamsOnQueue() {
    if (g_videoConns.count == 0) return;
    NSArray<KronosP2Conn *> *vids = [g_videoConns allObjects];
    for (KronosP2Conn *c in vids) {
        CloseConnOnQueue(c);
    }
    g_lastJpegFrame = nil;
}

static void SendMjpegFrameToConnOnQueue(KronosP2Conn *wrapper, NSData *jpegData) {
    if (!wrapper || wrapper.closed || !wrapper.conn || !jpegData || jpegData.length == 0) return;
    if (wrapper.videoSendInFlight) return; // Smart backpressure: drop frame on slow Wi-Fi instead of building latency!
    wrapper.videoSendInFlight = YES;

    char partHeader[160];
    int hdrLen = std::snprintf(
        partHeader, sizeof(partHeader),
        "--kronosframe\\r\\nContent-Type: image/jpeg\\r\\nContent-Length: %lu\\r\\n\\r\\n",
        static_cast<unsigned long>(jpegData.length)
    );
    if (hdrLen <= 0) {
        wrapper.videoSendInFlight = NO;
        return;
    }
    NSMutableData *packet = [NSMutableData dataWithCapacity:(static_cast<NSUInteger>(hdrLen) + jpegData.length + 2)];
    [packet appendBytes:partHeader length:static_cast<NSUInteger>(hdrLen)];
    [packet appendData:jpegData];
    [packet appendBytes:"\\r\\n" length:2];

    dispatch_data_t payload = dispatch_data_create(packet.bytes, packet.length, g_p2Queue, DISPATCH_DATA_DESTRUCTOR_DEFAULT);
    nw_connection_send(wrapper.conn, payload, NW_CONNECTION_DEFAULT_MESSAGE_CONTEXT, false, ^(nw_error_t error) {
        wrapper.videoSendInFlight = NO;
        if (error) {
            CloseConnOnQueue(wrapper);
        }
    });
}

static void BroadcastJpegFrameOnQueue(NSData *jpegData) {
    if (!jpegData || jpegData.length == 0) return;
    g_lastJpegFrame = jpegData;
    if (g_videoConns.count == 0) return;
    NSArray<KronosP2Conn *> *targets = [g_videoConns allObjects];
    for (KronosP2Conn *conn in targets) {
        SendMjpegFrameToConnOnQueue(conn, jpegData);
    }
}

static void DrainWebSocketFramesOnQueue(KronosP2Conn *wrapper) {
    while (!wrapper.closed) {
        const uint8_t* buf = static_cast<const uint8_t*>(wrapper.rxBuf.bytes);
        size_t avail = wrapper.rxBuf.length;
        if (avail < 2) return;

        uint8_t opcode = buf[0] & 0x0Fu;
        bool masked = (buf[1] & 0x80u) != 0;
        uint64_t payloadLen = buf[1] & 0x7Fu;
        size_t offset = 2;

        if (payloadLen == 126) {
            if (avail < 4) return;
            payloadLen = (static_cast<uint64_t>(buf[2]) << 8) | buf[3];
            offset = 4;
        } else if (payloadLen == 127) {
            if (avail < 10) return;
            payloadLen = 0;
            for (int i = 0; i < 8; ++i) {
                payloadLen = (payloadLen << 8) | buf[2 + i];
            }
            offset = 10;
        }

        if (payloadLen > 65536) {
            CloseConnOnQueue(wrapper);
            return;
        }

        size_t maskLen = masked ? 4 : 0;
        size_t totalLen = offset + maskLen + static_cast<size_t>(payloadLen);
        if (avail < totalLen) return;

        uint8_t maskKey[4] = {};
        if (masked) {
            std::memcpy(maskKey, buf + offset, 4);
            offset += 4;
        }

        std::string payload(static_cast<size_t>(payloadLen), '\\0');
        for (size_t i = 0; i < static_cast<size_t>(payloadLen); ++i) {
            payload[i] = static_cast<char>(masked ? (buf[offset + i] ^ maskKey[i & 3]) : buf[offset + i]);
        }

        [wrapper.rxBuf replaceBytesInRange:NSMakeRange(0, totalLen) withBytes:NULL length:0];
        wrapper.lastActivity = CFAbsoluteTimeGetCurrent();

        if (opcode == 0x8) {
            CloseConnOnQueue(wrapper);
            return;
        } else if (opcode == 0x9) {
            SendWsFrameOnQueue(wrapper, 0xA, payload.data(), payload.size());
        } else if (opcode == 0x1 || opcode == 0x2) {
            ParseP2StateMessage(payload);
        }
    }
}

static void HandleHttpRequestOnQueue(KronosP2Conn *wrapper) {
    const char* raw = static_cast<const char*>(wrapper.rxBuf.bytes);
    size_t len = wrapper.rxBuf.length;
    std::string req(raw, len);
    size_t hdrEnd = req.find("\\r\\n\\r\\n");
    if (hdrEnd == std::string::npos) {
        if (len > 16384) CloseConnOnQueue(wrapper);
        return;
    }

    std::string headers = req.substr(0, hdrEnd + 2);
    [wrapper.rxBuf replaceBytesInRange:NSMakeRange(0, hdrEnd + 4) withBytes:NULL length:0];

    std::string firstLine = headers.substr(0, headers.find("\\r\\n"));
    std::string path = "/";
    size_t sp1 = firstLine.find(' ');
    if (sp1 != std::string::npos) {
        size_t sp2 = firstLine.find(' ', sp1 + 1);
        if (sp2 != std::string::npos) {
            path = firstLine.substr(sp1 + 1, sp2 - sp1 - 1);
        }
    }
    size_t qpos = path.find('?');
    if (qpos != std::string::npos) path = path.substr(0, qpos);

    std::string upgrade = ExtractHeaderValue(headers, "Upgrade");
    std::string wsKey   = ExtractHeaderValue(headers, "Sec-WebSocket-Key");

    // 1. WebSocket Upgrade (/ws)
    if (path == "/ws" && !wsKey.empty()) {
        std::string acceptKey = ComputeWebSocketAcceptKey(wsKey);
        std::string resp =
            "HTTP/1.1 101 Switching Protocols\\r\\n"
            "Upgrade: websocket\\r\\n"
            "Connection: Upgrade\\r\\n"
            "Sec-WebSocket-Accept: " + acceptKey + "\\r\\n\\r\\n";

        if (g_wsConn && g_wsConn != wrapper) {
            CloseConnOnQueue(g_wsConn);
        }
        wrapper.isWebSocket = YES;
        wrapper.lastActivity = CFAbsoluteTimeGetCurrent();
        g_wsConn = wrapper;
        g_p2Connected.store(true, std::memory_order_release);

        SendRawOnQueue(wrapper, resp.data(), resp.size(), NO);
        // Immediately sync current Sonic / Shadow / Silver character theme + TV/Dedicated/Quality state to Smartphone 2
        char themeMsg[16];
        int tLen = std::snprintf(themeMsg, sizeof(themeMsg), "T,%d", g_p2Theme.load(std::memory_order_acquire));
        if (tLen > 0) {
            SendWsFrameOnQueue(wrapper, 0x1, themeMsg, static_cast<size_t>(tLen));
        }
        SendModeStateToConnOnQueue(wrapper);
        NotifyStateChanged();
        DrainWebSocketFramesOnQueue(wrapper);
        return;
    }

    // 2. Live MJPEG Video Stream (/stream.mjpg) — strictly blocked in TV Mode (P2 = Controller-Only on TV!)
    if (path == "/stream.mjpg") {
        if (g_p2TvModeActive.load(std::memory_order_acquire)) {
            static const char* kTvBlocked = "HTTP/1.1 204 No Content\\r\\nConnection: close\\r\\n\\r\\n";
            SendRawOnQueue(wrapper, kTvBlocked, std::strlen(kTvBlocked), YES);
            return;
        }
        // Keep max 2 concurrent video streams so host bandwidth stays silky smooth
        while (g_videoConns.count >= 2) {
            KronosP2Conn *oldest = [g_videoConns anyObject];
            if (oldest) CloseConnOnQueue(oldest);
            else break;
        }
        static const char* kMjpegHdr =
            "HTTP/1.1 200 OK\\r\\n"
            "Content-Type: multipart/x-mixed-replace; boundary=kronosframe\\r\\n"
            "Cache-Control: no-store, no-cache, must-revalidate\\r\\n"
            "Pragma: no-cache\\r\\n"
            "Connection: keep-alive\\r\\n"
            "Access-Control-Allow-Origin: *\\r\\n\\r\\n";
        wrapper.isVideoStream = YES;
        wrapper.videoSendInFlight = NO;
        wrapper.lastActivity = CFAbsoluteTimeGetCurrent();
        [g_videoConns addObject:wrapper];
        g_videoClientCount.store(static_cast<int>(g_videoConns.count), std::memory_order_release);
        SendRawOnQueue(wrapper, kMjpegHdr, std::strlen(kMjpegHdr), NO);
        if (g_lastJpegFrame) {
            SendMjpegFrameToConnOnQueue(wrapper, g_lastJpegFrame);
        }
        NotifyStateChanged();
        return;
    }

    // 3. Main Controller HTML5 Page (/)
    if (path == "/" || path == "/index.html") {
        size_t htmlLen = std::strlen(kKronosP2ControllerHtml);
        std::string resp =
            "HTTP/1.1 200 OK\\r\\n"
            "Content-Type: text/html; charset=utf-8\\r\\n"
            "Cache-Control: no-store, no-cache, must-revalidate\\r\\n"
            "Connection: close\\r\\n"
            "Content-Length: " + std::to_string(htmlLen) + "\\r\\n\\r\\n";
        resp.append(kKronosP2ControllerHtml, htmlLen);
        SendRawOnQueue(wrapper, resp.data(), resp.size(), YES);
        return;
    }

    // 4. 204 for favicon/other probes
    static const char* kNotFound = "HTTP/1.1 204 No Content\\r\\nConnection: close\\r\\n\\r\\n";
    SendRawOnQueue(wrapper, kNotFound, std::strlen(kNotFound), YES);
}

static void ScheduleReceiveOnQueue(KronosP2Conn *wrapper) {
    if (!wrapper || wrapper.closed || !wrapper.conn) return;
    nw_connection_receive(wrapper.conn, 1, 16384, ^(dispatch_data_t content,
                                                    nw_content_context_t context,
                                                    bool is_complete,
                                                    nw_error_t error) {
        (void)context;
        if (wrapper.closed) return;
        if (content) {
            dispatch_data_apply(content, ^bool(dispatch_data_t region, size_t offset, const void *buffer, size_t size) {
                (void)region; (void)offset;
                if (buffer && size > 0) {
                    [wrapper.rxBuf appendBytes:buffer length:size];
                }
                return true;
            });
            if (wrapper.isWebSocket) {
                DrainWebSocketFramesOnQueue(wrapper);
            } else if (!wrapper.isVideoStream) {
                HandleHttpRequestOnQueue(wrapper);
            }
        }
        if (error || is_complete) {
            CloseConnOnQueue(wrapper);
            return;
        }
        ScheduleReceiveOnQueue(wrapper);
    });
}

static void ReleaseCaptureResources() {
    std::lock_guard<std::mutex> lock(g_captureInitMutex);
    g_captureTex[0] = nil;
    g_captureTex[1] = nil;
    g_capturePSO = nil;
    g_captureDevice = nil;
    g_captureSlotBusy[0].store(false, std::memory_order_release);
    g_captureSlotBusy[1].store(false, std::memory_order_release);
}

static void CancelListenerAndConnsOnQueue() {
    if (g_watchdogTimer) {
        dispatch_source_cancel(g_watchdogTimer);
        g_watchdogTimer = nil;
    }
    if (g_listener) {
        nw_listener_cancel(g_listener);
        g_listener = nil;
    }
    NSArray<KronosP2Conn *> *all = [g_activeConns allObjects];
    for (KronosP2Conn *c in all) {
        c.closed = YES;
        if (c.conn) {
            nw_connection_cancel(c.conn);
            c.conn = nil;
        }
    }
    [g_activeConns removeAllObjects];
    [g_videoConns removeAllObjects];
    g_wsConn = nil;
    g_lastJpegFrame = nil;
    g_videoClientCount.store(0, std::memory_order_release);
    g_listenerReady.store(false, std::memory_order_release);
}

static void StartWatchdogOnQueue() {
    if (g_watchdogTimer) {
        dispatch_source_cancel(g_watchdogTimer);
        g_watchdogTimer = nil;
    }
    g_watchdogTimer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, g_p2Queue);
    dispatch_source_set_timer(g_watchdogTimer,
                              dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC),
                              3 * NSEC_PER_SEC,
                              NSEC_PER_SEC);
    dispatch_source_set_event_handler(g_watchdogTimer, ^{
        if (!g_serverRunning.load(std::memory_order_acquire)) return;
        CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
        if (g_wsConn && !g_wsConn.closed) {
            if ((now - g_wsConn.lastActivity) > 8.0) {
                CloseConnOnQueue(g_wsConn);
            }
        }
    });
    dispatch_resume(g_watchdogTimer);
}

static std::atomic<uint64_t> g_startGeneration{0};

static void TryStartPortOnQueue(uint16_t preferredPort, uint16_t offset, uint64_t generation) {
    if (!g_serverWanted.load(std::memory_order_acquire) ||
        g_startGeneration.load(std::memory_order_acquire) != generation) {
        return;
    }
    if (offset >= 6) {
        g_serverRunning.store(false, std::memory_order_release);
        g_listenerReady.store(false, std::memory_order_release);
        NotifyStateChanged();
        return;
    }

    const uint16_t tryPort = static_cast<uint16_t>(preferredPort + offset);
    char portStr[16];
    std::snprintf(portStr, sizeof(portStr), "%u", tryPort);

    nw_parameters_t params = nw_parameters_create_secure_tcp(
        NW_PARAMETERS_DISABLE_PROTOCOL,
        ^(nw_protocol_options_t tcpOptions) {
            // Disable Nagle's algorithm so Hotspot MJPEG frames & WS controller packets flush immediately!
            nw_tcp_options_set_no_delay(tcpOptions, true);
        }
    );
    if (!params) {
        TryStartPortOnQueue(preferredPort, static_cast<uint16_t>(offset + 1), generation);
        return;
    }
    nw_parameters_set_reuse_local_address(params, true);
    nw_parameters_set_service_class(params, nw_service_class_interactive_video);

    nw_listener_t listener = nw_listener_create_with_port(portStr, params);
    if (!listener) {
        TryStartPortOnQueue(preferredPort, static_cast<uint16_t>(offset + 1), generation);
        return;
    }

    dispatch_queue_t q = GetP2Queue();
    nw_listener_set_queue(listener, q);
    nw_listener_set_new_connection_handler(listener, ^(nw_connection_t connection) {
        KronosP2Conn *wrapper = [[KronosP2Conn alloc] initWithConnection:connection];
        [g_activeConns addObject:wrapper];
        nw_connection_set_queue(connection, q);
        nw_connection_set_state_changed_handler(connection, ^(nw_connection_state_t state, nw_error_t error) {
            (void)error;
            if (state == nw_connection_state_ready) {
                ScheduleReceiveOnQueue(wrapper);
            } else if (state == nw_connection_state_failed || state == nw_connection_state_cancelled) {
                CloseConnOnQueue(wrapper);
            }
        });
        nw_connection_start(connection);
    });

    nw_listener_set_state_changed_handler(listener, ^(nw_listener_state_t state, nw_error_t error) {
        (void)error;
        if (g_startGeneration.load(std::memory_order_acquire) != generation) {
            if (state != nw_listener_state_cancelled) {
                nw_listener_cancel(listener);
            }
            return;
        }
        if (state == nw_listener_state_ready) {
            uint16_t actualPort = nw_listener_get_port(listener);
            uint16_t boundPort = (actualPort > 0) ? actualPort : tryPort;
            std::string ip = DetectBestHostIPv4();
            {
                std::lock_guard<std::mutex> lock(g_p2NetMutex);
                g_p2Port = boundPort;
                g_p2Url = "http://" + ip + ":" + std::to_string(boundPort);
            }
            g_listenerReady.store(true, std::memory_order_release);
            g_serverRunning.store(true, std::memory_order_release);
            StartWatchdogOnQueue();
            NotifyStateChanged();
        } else if (state == nw_listener_state_waiting) {
            g_listenerReady.store(false, std::memory_order_release);
        } else if (state == nw_listener_state_failed) {
            g_listenerReady.store(false, std::memory_order_release);
            if (g_listener == listener) {
                nw_listener_cancel(listener);
                g_listener = nil;
                TryStartPortOnQueue(preferredPort, static_cast<uint16_t>(offset + 1), generation);
            }
        } else if (state == nw_listener_state_cancelled) {
            g_listenerReady.store(false, std::memory_order_release);
        }
    });

    CancelListenerAndConnsOnQueue();
    g_listener = listener;
    nw_listener_start(listener);
}

static bool StartNWListenerInternal(uint16_t preferredPort) {
    if (preferredPort == 0) preferredPort = 8765;
    g_preferredPort = preferredPort;
    g_serverWanted.store(true, std::memory_order_release);
    const uint64_t gen = g_startGeneration.fetch_add(1, std::memory_order_acq_rel) + 1;

    TriggerLocalNetworkPromptAsync();

    // Publish optimistic LAN/Hotspot URL immediately without blocking UIKit main thread (critical for AirPlay/TV Mode!)
    std::string ip = DetectBestHostIPv4();
    {
        std::lock_guard<std::mutex> lock(g_p2NetMutex);
        g_p2Port = preferredPort;
        g_p2Url = "http://" + ip + ":" + std::to_string(preferredPort);
    }
    ResetP2Snapshot();
    g_p2Connected.store(false, std::memory_order_release);
    g_listenerReady.store(false, std::memory_order_release);
    g_serverRunning.store(true, std::memory_order_release);

    dispatch_queue_t q = GetP2Queue();
    dispatch_async(q, ^{
        TryStartPortOnQueue(preferredPort, 0, gen);
    });
    NotifyStateChanged();
    return true;
}

static bool EnsureCapturePipelineForDevice(id<MTLDevice> device, uint32_t targetW, uint32_t targetH) {
    if (!device || targetW == 0u || targetH == 0u) return false;
    std::lock_guard<std::mutex> lock(g_captureInitMutex);
    if (g_captureDevice == device && g_capturePSO && g_captureTex[0] && g_captureTex[1] &&
        g_captureTexW == targetW && g_captureTexH == targetH) {
        return true;
    }

    if (g_captureDevice != device || !g_capturePSO) {
        NSError *err = nil;
        NSString *src = [NSString stringWithUTF8String:kP2StreamMSL];
        id<MTLLibrary> lib = [device newLibraryWithSource:src options:nil error:&err];
        if (!lib) return false;

        id<MTLFunction> vs = [lib newFunctionWithName:@"p2_stream_vs"];
        id<MTLFunction> fs = [lib newFunctionWithName:@"p2_stream_fs"];
        if (!vs || !fs) return false;

        MTLRenderPipelineDescriptor *desc = [[MTLRenderPipelineDescriptor alloc] init];
        desc.vertexFunction = vs;
        desc.fragmentFunction = fs;
        desc.colorAttachments[0].pixelFormat = MTLPixelFormatBGRA8Unorm;

        id<MTLRenderPipelineState> pso = [device newRenderPipelineStateWithDescriptor:desc error:&err];
        if (!pso) return false;
        g_captureDevice = device;
        g_capturePSO = pso;
    }

    // Reallocate ping-pong capture targets cleanly when quality preset resolution changes
    MTLTextureDescriptor *td = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm
                                                                                  width:targetW
                                                                                 height:targetH
                                                                              mipmapped:NO];
    td.storageMode = MTLStorageModeShared;
    td.usage = MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead;

    id<MTLTexture> t0 = [device newTextureWithDescriptor:td];
    id<MTLTexture> t1 = [device newTextureWithDescriptor:td];
    if (!t0 || !t1) return false;

    g_captureTex[0] = t0;
    g_captureTex[1] = t1;
    g_captureTexW = targetW;
    g_captureTexH = targetH;
    return true;
}

static void EncodeSharedTextureToJpegAndBroadcast(id<MTLTexture> tex, uint32_t slot, float jpegQuality) {
    @autoreleasepool {
        if (tex && !g_p2TvModeActive.load(std::memory_order_acquire) &&
            g_videoClientCount.load(std::memory_order_acquire) > 0) {
            const uint32_t w = static_cast<uint32_t>(tex.width);
            const uint32_t h = static_cast<uint32_t>(tex.height);
            const size_t rowBytes = static_cast<size_t>(w) * 4u;
            const size_t totalBytes = rowBytes * static_cast<size_t>(h);
            if (w > 0u && h > 0u) {
                if (g_jpegScratchRgb.size() != totalBytes) {
                    g_jpegScratchRgb.resize(totalBytes);
                }
                [tex getBytes:g_jpegScratchRgb.data()
                  bytesPerRow:rowBytes
                   fromRegion:MTLRegionMake2D(0, 0, w, h)
                  mipmapLevel:0];

                CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
                CGDataProviderRef provider = CGDataProviderCreateWithData(nullptr, g_jpegScratchRgb.data(), totalBytes, nullptr);
                CGImageRef img = (cs && provider)
                    ? CGImageCreate(w, h, 8, 32, rowBytes, cs,
                                    static_cast<CGBitmapInfo>(kCGBitmapByteOrder32Little | kCGImageAlphaNoneSkipFirst),
                                    provider, nullptr, false, kCGRenderingIntentDefault)
                    : nullptr;

                NSMutableData *jpegOut = nil;
                if (img) {
                    jpegOut = [[NSMutableData alloc] initWithCapacity:32768];
                    CGImageDestinationRef dst = CGImageDestinationCreateWithData(
                        (__bridge CFMutableDataRef)jpegOut,
                        (__bridge CFStringRef)UTTypeJPEG.identifier,
                        1,
                        nullptr
                    );
                    if (dst) {
                        NSDictionary *opts = @{
                            (__bridge NSString *)kCGImageDestinationLossyCompressionQuality: @(jpegQuality)
                        };
                        CGImageDestinationAddImage(dst, img, (__bridge CFDictionaryRef)opts);
                        if (!CGImageDestinationFinalize(dst)) {
                            jpegOut = nil;
                        }
                        CFRelease(dst);
                    } else {
                        jpegOut = nil;
                    }
                    CGImageRelease(img);
                }
                if (provider) CFRelease(provider);
                if (cs) CGColorSpaceRelease(cs);

                if (jpegOut && jpegOut.length > 0) {
                    dispatch_async(GetP2Queue(), ^{
                        BroadcastJpegFrameOnQueue(jpegOut);
                    });
                }
            }
        }
    }
    g_captureSlotBusy[slot].store(false, std::memory_order_release);
}

static void EndBackgroundTaskOnMain() {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_bgTaskId != UIBackgroundTaskInvalid) {
            UIBackgroundTaskIdentifier tid = g_bgTaskId;
            g_bgTaskId = UIBackgroundTaskInvalid;
            [[UIApplication sharedApplication] endBackgroundTask:tid];
        }
    });
}

} // namespace

extern "C" {

bool MarathonIOS_P2StartServer(uint16_t preferredPort) {
    if (preferredPort == 0) preferredPort = 8765;
    if (g_serverRunning.load(std::memory_order_acquire) && g_listenerReady.load(std::memory_order_acquire)) {
        std::string ip = DetectBestHostIPv4();
        {
            std::lock_guard<std::mutex> lock(g_p2NetMutex);
            g_p2Url = "http://" + ip + ":" + std::to_string(g_p2Port);
        }
        NotifyStateChanged();
        return true;
    }
    return StartNWListenerInternal(preferredPort);
}

void MarathonIOS_P2StopServer(void) {
    g_serverWanted.store(false, std::memory_order_release);
    g_startGeneration.fetch_add(1, std::memory_order_acq_rel);
    EndBackgroundTaskOnMain();
    ResetP2Snapshot();
    g_p2Connected.store(false, std::memory_order_release);
    g_listenerReady.store(false, std::memory_order_release);
    g_serverRunning.store(false, std::memory_order_release);
    dispatch_queue_t q = GetP2Queue();
    dispatch_async(q, ^{
        CancelListenerAndConnsOnQueue();
        ReleaseCaptureResources();
    });
    NotifyStateChanged();
}

void MarathonIOS_P2EnsureAlive(void) {
    if (!g_serverWanted.load(std::memory_order_acquire)) return;
    if (g_serverRunning.load(std::memory_order_acquire) && g_listenerReady.load(std::memory_order_acquire)) {
        std::string ip = DetectBestHostIPv4();
        {
            std::lock_guard<std::mutex> lock(g_p2NetMutex);
            g_p2Url = "http://" + ip + ":" + std::to_string(g_p2Port);
        }
        NotifyStateChanged();
        return;
    }
    uint16_t port = g_preferredPort ? g_preferredPort : 8765;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        StartNWListenerInternal(port);
    });
}

void MarathonIOS_P2SetAppInBackground(bool inBackground) {
    if (inBackground) {
        if (!g_serverWanted.load(std::memory_order_acquire)) return;
        dispatch_async(dispatch_get_main_queue(), ^{
            if (g_bgTaskId != UIBackgroundTaskInvalid) return;
            UIApplication *app = [UIApplication sharedApplication];
            g_bgTaskId = [app beginBackgroundTaskWithName:@"KronosIOS2PServer" expirationHandler:^{
                if (g_bgTaskId != UIBackgroundTaskInvalid) {
                    UIBackgroundTaskIdentifier expiredId = g_bgTaskId;
                    g_bgTaskId = UIBackgroundTaskInvalid;
                    [app endBackgroundTask:expiredId];
                }
            }];
        });
    } else {
        EndBackgroundTaskOnMain();
    }
}

bool MarathonIOS_P2IsServerRunning(void) {
    return g_serverRunning.load(std::memory_order_acquire);
}

bool MarathonIOS_P2IsConnected(void) {
    return g_p2Connected.load(std::memory_order_acquire);
}

bool MarathonIOS_P2IsVideoStreaming(void) {
    return g_videoClientCount.load(std::memory_order_acquire) > 0;
}

void MarathonIOS_P2GetURL(char* outBuf, size_t bufLen) {
    if (!outBuf || bufLen == 0) return;
    std::string ip = DetectBestHostIPv4();
    std::string url;
    {
        std::lock_guard<std::mutex> lock(g_p2NetMutex);
        g_p2Url = "http://" + ip + ":" + std::to_string(g_p2Port);
        url = g_p2Url;
    }
    std::snprintf(outBuf, bufLen, "%s", url.c_str());
}

bool MarathonIOS_P2GetState(MarathonTouchGamepadState* outState) {
    if (!outState || !g_p2Connected.load(std::memory_order_acquire)) {
        return false;
    }
    uint32_t cur = g_p2ActiveSlot.load(std::memory_order_acquire);
    *outState = g_p2Slots[cur];
    return true;
}

void MarathonIOS_P2SetRumble(uint16_t lowFreqMotor, uint16_t highFreqMotor) {
    if (!g_p2Connected.load(std::memory_order_acquire)) return;
    static std::atomic<uint32_t> s_lastSentVal{0};
    static std::atomic<int64_t> s_lastSentMs{0};
    uint32_t packed = (static_cast<uint32_t>(lowFreqMotor) << 16) | highFreqMotor;
    if (s_lastSentVal.load(std::memory_order_relaxed) == packed) return;
    int64_t nowMs = static_cast<int64_t>(CFAbsoluteTimeGetCurrent() * 1000.0);
    int64_t prevMs = s_lastSentMs.load(std::memory_order_relaxed);
    if (packed != 0 && (nowMs - prevMs) < 55) return;
    s_lastSentVal.store(packed, std::memory_order_relaxed);
    s_lastSentMs.store(nowMs, std::memory_order_relaxed);

    char msg[32];
    int len = std::snprintf(msg, sizeof(msg), "R,%u,%u", lowFreqMotor, highFreqMotor);
    if (len <= 0) return;
    std::string payload(msg, static_cast<size_t>(len));
    dispatch_async(GetP2Queue(), ^{
        if (g_wsConn && !g_wsConn.closed) {
            SendWsFrameOnQueue(g_wsConn, 0x1, payload.data(), payload.size());
        }
    });
}

void MarathonIOS_P2SetCharacterTheme(int theme) {
    if (theme < MARATHON_THEME_SONIC || theme > MARATHON_THEME_SILVER) {
        theme = MARATHON_THEME_SONIC;
    }
    int prev = g_p2Theme.exchange(theme, std::memory_order_acq_rel);
    if (prev == theme || !g_p2Connected.load(std::memory_order_acquire)) return;

    char msg[16];
    int len = std::snprintf(msg, sizeof(msg), "T,%d", theme);
    if (len <= 0) return;
    std::string payload(msg, static_cast<size_t>(len));
    dispatch_async(GetP2Queue(), ^{
        if (g_wsConn && !g_wsConn.closed) {
            SendWsFrameOnQueue(g_wsConn, 0x1, payload.data(), payload.size());
        }
    });
}

void MarathonIOS_P2SetDedicatedScreenEnabled(bool enabled) {
    bool prev = g_p2DedicatedEnabled.exchange(enabled, std::memory_order_acq_rel);
    if (prev != enabled) {
        PushModeStateToClientAsync();
    }
}

bool MarathonIOS_P2GetDedicatedScreenEnabled(void) {
    return g_p2DedicatedEnabled.load(std::memory_order_acquire);
}

void MarathonIOS_P2SetVideoQuality(int quality) {
    quality = std::clamp(quality, static_cast<int>(MARATHON_P2_QUALITY_SMOOTH), static_cast<int>(MARATHON_P2_QUALITY_HIGH));
    int prev = g_p2VideoQuality.exchange(quality, std::memory_order_acq_rel);
    if (prev != quality) {
        PushModeStateToClientAsync();
    }
}

int MarathonIOS_P2GetVideoQuality(void) {
    return g_p2VideoQuality.load(std::memory_order_acquire);
}

void MarathonIOS_P2SetTVModeActive(bool tvMode) {
    bool prev = g_p2TvModeActive.exchange(tvMode, std::memory_order_acq_rel);
    if (prev != tvMode) {
        if (tvMode) {
            dispatch_async(GetP2Queue(), ^{
                CloseAllVideoStreamsOnQueue();
                if (g_wsConn && !g_wsConn.closed) {
                    SendModeStateToConnOnQueue(g_wsConn);
                }
            });
        } else {
            PushModeStateToClientAsync();
        }
    }
}

bool MarathonIOS_P2IsTVModeLocked(void) {
    return g_p2TvModeActive.load(std::memory_order_acquire);
}

void MarathonIOS_P2SetDetectedSplitLayout(int layout) {
    if (layout < MARATHON_P2_SPLIT_NONE || layout > MARATHON_P2_SPLIT_VERTICAL) {
        layout = MARATHON_P2_SPLIT_NONE;
    }
    const bool prevActive = MarathonIOS_P2IsDedicatedSplitActive();
    g_p2DetectedSplitLayout.store(layout, std::memory_order_release);
    const bool nowActive = MarathonIOS_P2IsDedicatedSplitActive();
    if (prevActive != nowActive) {
        PushModeStateToClientAsync();
    }
}

int MarathonIOS_P2GetDetectedSplitLayout(void) {
    return g_p2DetectedSplitLayout.load(std::memory_order_acquire);
}

int MarathonIOS_P2GetActiveSplitLayout(void) {
    // Strictly active ONLY in Smartphone Mode (!TV), when System Setting is ON, P2 is paired, and split-screen is detected!
    if (g_p2TvModeActive.load(std::memory_order_acquire)) return MARATHON_P2_SPLIT_NONE;
    if (!g_p2DedicatedEnabled.load(std::memory_order_acquire)) return MARATHON_P2_SPLIT_NONE;
    if (!g_p2Connected.load(std::memory_order_acquire)) return MARATHON_P2_SPLIT_NONE;
    return g_p2DetectedSplitLayout.load(std::memory_order_acquire);
}

bool MarathonIOS_P2IsDedicatedSplitActive(void) {
    return MarathonIOS_P2GetActiveSplitLayout() != MARATHON_P2_SPLIT_NONE;
}

void MarathonIOS_P2SetStateCallback(MarathonP2StateCallback cb) {
    g_stateCallback.store(cb, std::memory_order_release);
}

bool MarathonIOS_P2NeedsVideoCapture(void) {
    if (g_p2TvModeActive.load(std::memory_order_acquire)) return false;
    return g_serverRunning.load(std::memory_order_acquire) &&
           (g_videoClientCount.load(std::memory_order_acquire) > 0);
}

void MarathonIOS_P2CaptureMetalFrame(void* commandBufferMtl,
                                     void* sceneColorTexMtl,
                                     void* uiOverlayTexMtl,
                                     float gamma) {
    if (!commandBufferMtl || !sceneColorTexMtl) return;
    if (!MarathonIOS_P2NeedsVideoCapture()) return;

    const int qIdx = g_p2VideoQuality.load(std::memory_order_acquire);
    const P2StreamQualitySpec qSpec = GetStreamQualitySpec(qIdx);

    const double nowSec = CFAbsoluteTimeGetCurrent();
    const double prevSec = g_lastCaptureTimeSec.load(std::memory_order_relaxed);
    if ((nowSec - prevSec) < qSpec.minIntervalSec) return;

    uint32_t slot = g_captureNextSlot.load(std::memory_order_relaxed) & 1u;
    bool expected = false;
    if (!g_captureSlotBusy[slot].compare_exchange_strong(expected, true, std::memory_order_acq_rel)) {
        slot ^= 1u;
        expected = false;
        if (!g_captureSlotBusy[slot].compare_exchange_strong(expected, true, std::memory_order_acq_rel)) {
            return; // Both slots busy — skip frame cleanly with zero stall!
        }
    }
    g_lastCaptureTimeSec.store(nowSec, std::memory_order_relaxed);
    g_captureNextSlot.store(slot ^ 1u, std::memory_order_relaxed);

    @autoreleasepool {
        id<MTLCommandBuffer> cmdBuf = (__bridge id<MTLCommandBuffer>)commandBufferMtl;
        id<MTLTexture> sceneTex = (__bridge id<MTLTexture>)sceneColorTexMtl;
        id<MTLTexture> uiTex = uiOverlayTexMtl ? (__bridge id<MTLTexture>)uiOverlayTexMtl : nil;
        id<MTLDevice> dev = cmdBuf.device;

        // Match P2 stream aspect ratio dynamically to Host widescreen sceneTex so Phone 2
        // receives exact 1:1 undistorted widescreen frames (zero horizontal/vertical stretch).
        uint32_t streamH = qSpec.height;
        uint32_t streamW = qSpec.width;
        if (sceneTex && sceneTex.width > 0 && sceneTex.height > 0) {
            const float hostAspect = std::clamp(
                static_cast<float>(sceneTex.width) / static_cast<float>(sceneTex.height),
                1.25f, 2.40f);
            const uint32_t evenW = (static_cast<uint32_t>(std::lround(static_cast<float>(streamH) * hostAspect)) + 1u) & ~1u;
            streamW = std::clamp<uint32_t>(evenW, 320u, 1152u);
        }

        if (!dev || !EnsureCapturePipelineForDevice(dev, streamW, streamH)) {
            g_captureSlotBusy[slot].store(false, std::memory_order_release);
            return;
        }

        id<MTLTexture> dstTex = nil;
        id<MTLRenderPipelineState> pso = nil;
        {
            std::lock_guard<std::mutex> lock(g_captureInitMutex);
            dstTex = g_captureTex[slot];
            pso = g_capturePSO;
        }
        if (!dstTex || !pso) {
            g_captureSlotBusy[slot].store(false, std::memory_order_release);
            return;
        }

        MTLRenderPassDescriptor *rpd = [MTLRenderPassDescriptor renderPassDescriptor];
        rpd.colorAttachments[0].texture = dstTex;
        rpd.colorAttachments[0].loadAction = MTLLoadActionDontCare;
        rpd.colorAttachments[0].storeAction = MTLStoreActionStore;

        id<MTLRenderCommandEncoder> enc = [cmdBuf renderCommandEncoderWithDescriptor:rpd];
        if (!enc) {
            g_captureSlotBusy[slot].store(false, std::memory_order_release);
            return;
        }

        const int activeSplit = MarathonIOS_P2GetActiveSplitLayout();
        P2StreamUniforms uniforms{};
        uniforms.gamma = (gamma > 0.05f && gamma < 6.0f) ? gamma : 1.0f;
        if (activeSplit == MARATHON_P2_SPLIT_HORIZONTAL) {
            // Player 2 gets Bottom Half stretched seamlessly to full screen!
            uniforms.cropX = 0.0f;
            uniforms.cropY = 0.5f;
            uniforms.cropW = 1.0f;
            uniforms.cropH = 0.5f;
            uniforms.hasUi = 0u; // Never leak Host's FPS badge/HUD onto Player 2's dedicated screen
        } else if (activeSplit == MARATHON_P2_SPLIT_VERTICAL) {
            // Player 2 gets Right Half stretched seamlessly to full screen!
            uniforms.cropX = 0.5f;
            uniforms.cropY = 0.0f;
            uniforms.cropW = 0.5f;
            uniforms.cropH = 1.0f;
            uniforms.hasUi = 0u;
        } else {
            uniforms.cropX = 0.0f;
            uniforms.cropY = 0.0f;
            uniforms.cropW = 1.0f;
            uniforms.cropH = 1.0f;
            uniforms.hasUi = (uiTex != nil) ? 1u : 0u;
        }

        const double vpW = static_cast<double>(dstTex.width);
        const double vpH = static_cast<double>(dstTex.height);
        [enc setRenderPipelineState:pso];
        [enc setViewport:(MTLViewport){ 0.0, 0.0, vpW, vpH, 0.0, 1.0 }];
        [enc setFragmentTexture:sceneTex atIndex:0];
        [enc setFragmentTexture:(uiTex ? uiTex : sceneTex) atIndex:1];
        [enc setFragmentBytes:&uniforms length:sizeof(uniforms) atIndex:0];
        [enc drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
        [enc endEncoding];

        // Zero GPU wait on render thread: encode JPEG on E-cores once GPU finishes this command buffer!
        dispatch_queue_t jq = g_jpegQueue;
        const float jpegQ = qSpec.jpegQuality;
        [cmdBuf addCompletedHandler:^(id<MTLCommandBuffer> completedBuf) {
            (void)completedBuf;
            if (!jq) {
                g_captureSlotBusy[slot].store(false, std::memory_order_release);
                return;
            }
            dispatch_async(jq, ^{
                EncodeSharedTextureToJpegAndBroadcast(dstTex, slot, jpegQ);
            });
        }];
    }
}

} // extern "C"
`;
}
