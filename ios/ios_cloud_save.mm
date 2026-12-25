// Zero-SDK Native iOS Google Drive Cloud Save Engine for KronosiOS (MarathonRecomp iOS)
// Uses AuthenticationServices (ASWebAuthenticationSession + OAuth 2.0 PKCE S256),
// Network (NWPathMonitor), Security (Keychain + sideloader fallback), NSURLSession,
// CommonCrypto (SHA-256), and zlib (built-in PKZIP writer/reader with Zip Slip confinement).
// Strictly zero blocking calls on main/render/guest threads!

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <AuthenticationServices/AuthenticationServices.h>
#import <Network/Network.h>
#import <Security/Security.h>
#import <CommonCrypto/CommonDigest.h>
#import <os/log.h>
#import <zlib.h>

#include <ios_cloud_save.h>
#include <ios_virtual_controller.h>

#include <algorithm>
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <mutex>
#include <string>
#include <sys/sysctl.h>
#include <vector>

#ifndef KRONOS_GDRIVE_CLIENT_ID
#define KRONOS_GDRIVE_CLIENT_ID ""
#endif

static os_log_t g_cloudLog = nil;

static NSString* const kCloudKeychainService     = @"com.hiperema.kronos06.gdrive.oauth";
static NSString* const kCloudKeychainAccount     = @"default_user";
static NSString* const kCloudPrefAutoSyncKey     = @"KronosIOS_CloudSaveAutoSync";
static NSString* const kCloudDriveScope          = @"https://www.googleapis.com/auth/drive.file";
static NSString* const kCloudFolderName          = @"KronosiOS Saves";
static NSString* const kCloudZipFileName         = @"kronosios_save_v1.zip";
static NSString* const kCloudMetaFileName        = @"kronosios_meta.json";

static constexpr uint32_t kMaxZipEntries         = 256u;
static constexpr uint64_t kMaxZipUncompressed    = 64ULL * 1024ULL * 1024ULL; // 64 MiB hard cap
static constexpr double   kSaveDebounceSeconds   = 2.0;
static constexpr double   kForegroundMinGapSec   = 20.0;

// ============================================================================
// Presentation Context Provider for ASWebAuthenticationSession
// ============================================================================
@interface KronosCloudAuthContextProvider : NSObject <ASWebAuthenticationPresentationContextProviding>
@end

@implementation KronosCloudAuthContextProvider
- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session {
    (void)session;
    UIWindow *best = nil;
    for (UIScene *scene in [UIApplication sharedApplication].connectedScenes) {
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)scene;
        if (ws.activationState == UISceneActivationStateForegroundActive) {
            for (UIWindow *w in ws.windows) {
                if (w.isKeyWindow) return w;
                if (!best) best = w;
            }
        }
    }
    if (best) return best;
    for (UIScene *scene in [UIApplication sharedApplication].connectedScenes) {
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)scene;
        if (ws.windows.firstObject) return ws.windows.firstObject;
    }
    return [[UIWindow alloc] initWithFrame:[UIScreen mainScreen].bounds];
}
@end

// ============================================================================
// Internal State (Protected by g_stateMutex; network/disk runs on g_cloudQueue)
// ============================================================================
namespace {

struct CloudTokens {
    std::string accessToken;
    std::string refreshToken;
    int64_t     expiresAtEpoch = 0;
};

struct LocalSaveBundle {
    bool        exists = false;
    std::string sha256Hex;
    int64_t     mtimeEpoch = 0;
    uint64_t    totalRawBytes = 0;
    uint32_t    fileCount = 0;
    std::vector<uint8_t> zipBytes;
};

struct RemoteMetaInfo {
    bool        exists = false;
    std::string folderId;
    std::string zipFileId;
    std::string metaFileId;
    std::string sha256Hex;
    int64_t     mtimeEpoch = 0;
    uint64_t    sizeBytes = 0;
    std::string deviceName;
};

std::mutex g_stateMutex;
std::atomic<bool> g_initialized{false};
std::atomic<bool> g_syncInFlight{false};
std::atomic<bool> g_conflictPendingAtomic{false};
std::atomic<bool> g_reloadNoticeAtomic{false};
std::atomic<bool> g_onlineAtomic{true};
std::atomic<bool> g_autoSyncAtomic{true};
std::atomic<bool> g_signedInAtomic{false};
std::atomic<bool> g_dirtySaveWriteAtomic{false};
std::atomic<bool> g_installerModeActive{false};

dispatch_queue_t  g_cloudQueue = nil;
dispatch_source_t g_debounceTimer = nil;
nw_path_monitor_t g_pathMonitor = nil;
ASWebAuthenticationSession *g_activeAuthSession = nil;
KronosCloudAuthContextProvider *g_authContextProvider = nil;
NSURLSession *g_urlSession = nil;

CloudTokens g_tokens{};
std::string g_lastSyncedHash{};
std::string g_dismissedConflictRemoteHash{};
RemoteMetaInfo g_pendingConflictRemote{};
int64_t g_lastForegroundSyncEpoch = 0;

MarathonCloudSaveStatusSnapshot g_snapshot{};

static void CloudLog(const char* fmt, ...) __attribute__((format(printf, 1, 2)));
static void CloudLog(const char* fmt, ...) {
    char buf[512];
    va_list args;
    va_start(args, fmt);
    vsnprintf(buf, sizeof(buf), fmt, args);
    va_end(args);
    if (g_cloudLog) {
        os_log_info(g_cloudLog, "%{public}s", buf);
    }
    MarathonIOS_LogLine("CloudSave", buf);
}

static std::string GetConfiguredClientId() {
    const char* raw = KRONOS_GDRIVE_CLIENT_ID;
    if (!raw || raw[0] == '\0') return {};
    std::string s(raw);
    while (!s.empty() && (s.back() == ' ' || s.back() == '\t' || s.back() == '\r' || s.back() == '\n')) s.pop_back();
    size_t start = 0;
    while (start < s.size() && (s[start] == ' ' || s[start] == '\t')) ++start;
    s = s.substr(start);
    if (s.find("YOUR_") != std::string::npos || s.find("PLACEHOLDER") != std::string::npos) return {};
    if (s.find(".apps.googleusercontent.com") == std::string::npos) return {};
    return s;
}

static std::string BuildCallbackScheme(const std::string& clientId) {
    const std::string suffix = ".apps.googleusercontent.com";
    const size_t pos = clientId.rfind(suffix);
    if (pos == std::string::npos || pos == 0) return {};
    std::string prefix = clientId.substr(0, pos);
    return "com.googleusercontent.apps." + prefix;
}

static std::string BuildRedirectUri(const std::string& clientId) {
    std::string scheme = BuildCallbackScheme(clientId);
    if (scheme.empty()) return {};
    return scheme + ":/oauth2redirect";
}

static NSString* GetMarathonRootDir() {
    NSArray<NSString *> *docs = NSSearchPathForDirectoriesInDomains(NSDocumentDirectory, NSUserDomainMask, YES);
    NSString *base = docs.firstObject ?: NSTemporaryDirectory();
    return [base stringByAppendingPathComponent:@"MarathonRecomp"];
}

static NSString* GetCloudSupportDir() {
    NSArray<NSString *> *appSup = NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES);
    NSString *base = appSup.firstObject ?: NSTemporaryDirectory();
    NSString *dir = [base stringByAppendingPathComponent:@"KronosiOS"];
    [[NSFileManager defaultManager] createDirectoryAtPath:dir
                              withIntermediateDirectories:YES
                                               attributes:nil
                                                    error:nil];
    return dir;
}

static NSString* GetFallbackTokenFilePath() {
    return [GetCloudSupportDir() stringByAppendingPathComponent:@"cloud_auth.dat"];
}

static NSString* GetSyncStateFilePath() {
    return [GetMarathonRootDir() stringByAppendingPathComponent:@"cloud_sync_state.json"];
}

static std::string Base64UrlEncode(const uint8_t* bytes, size_t len) {
    NSData *data = [NSData dataWithBytes:bytes length:len];
    NSString *b64 = [data base64EncodedStringWithOptions:0];
    b64 = [b64 stringByReplacingOccurrencesOfString:@"+" withString:@"-"];
    b64 = [b64 stringByReplacingOccurrencesOfString:@"/" withString:@"_"];
    b64 = [b64 stringByReplacingOccurrencesOfString:@"=" withString:@""];
    return std::string(b64.UTF8String ?: "");
}

static std::string GenerateRandomBase64Url(size_t numBytes) {
    std::vector<uint8_t> buf(numBytes, 0);
    if (SecRandomCopyBytes(kSecRandomDefault, numBytes, buf.data()) != errSecSuccess) {
        arc4random_buf(buf.data(), numBytes);
    }
    return Base64UrlEncode(buf.data(), buf.size());
}

static std::string ComputePkceChallengeS256(const std::string& verifier) {
    uint8_t digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(verifier.data(), (CC_LONG)verifier.size(), digest);
    return Base64UrlEncode(digest, sizeof(digest));
}

static NSString* UrlEncodeComponent(NSString *str) {
    static NSCharacterSet *allowed = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        NSMutableCharacterSet *cs = [[NSCharacterSet alphanumericCharacterSet] mutableCopy];
        [cs addCharactersInString:@"-._~"];
        allowed = [cs copy];
    });
    return [str stringByAddingPercentEncodingWithAllowedCharacters:allowed] ?: @"";
}

static void CopyStrSafe(char* dst, size_t dstSize, const std::string& src) {
    if (!dst || dstSize == 0) return;
    size_t n = std::min(dstSize - 1, src.size());
    if (n > 0) std::memcpy(dst, src.data(), n);
    dst[n] = '\0';
}

static bool HasValidSessionTokensLocked() {
    return !g_tokens.refreshToken.empty() || !g_tokens.accessToken.empty();
}

static void UpdateSnapshotState(MarathonCloudSaveState st, const std::string& errCode = {}) {
    std::lock_guard<std::mutex> lk(g_stateMutex);
    g_snapshot.state = static_cast<int32_t>(st);
    g_snapshot.clientConfigured = !GetConfiguredClientId().empty();
    g_snapshot.signedIn = g_signedInAtomic.load(std::memory_order_acquire) && HasValidSessionTokensLocked();
    g_snapshot.autoSync = g_autoSyncAtomic.load(std::memory_order_acquire);
    g_snapshot.online = g_onlineAtomic.load(std::memory_order_acquire);
    g_snapshot.conflictPending = g_conflictPendingAtomic.load(std::memory_order_acquire);
    g_snapshot.cloudAppliedNeedsReload = g_reloadNoticeAtomic.load(std::memory_order_acquire);
    // Privacy: never populate or expose the user's Google account email address in UI snapshots
    g_snapshot.email[0] = '\0';
    if (!errCode.empty() || st != MARATHON_CLOUD_STATE_ERROR) {
        CopyStrSafe(g_snapshot.errorCode, sizeof(g_snapshot.errorCode), errCode);
    }
}

// ============================================================================
// Secure Token Persistence (Keychain + Sideloader App-Local Fallback)
// ============================================================================
static NSData* SerializeTokens(const CloudTokens& t) {
    NSDictionary *dict = @{
        @"access_token":  [NSString stringWithUTF8String:t.accessToken.c_str()] ?: @"",
        @"refresh_token": [NSString stringWithUTF8String:t.refreshToken.c_str()] ?: @"",
        @"expires_at":    @(t.expiresAtEpoch)
    };
    return [NSJSONSerialization dataWithJSONObject:dict options:0 error:nil];
}

static bool DeserializeTokens(NSData* data, CloudTokens& out) {
    if (!data || data.length == 0) return false;
    id obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if (![obj isKindOfClass:[NSDictionary class]]) return false;
    NSDictionary *dict = (NSDictionary *)obj;
    NSString *rt = [dict[@"refresh_token"] isKindOfClass:[NSString class]] ? dict[@"refresh_token"] : @"";
    NSString *at = [dict[@"access_token"] isKindOfClass:[NSString class]] ? dict[@"access_token"] : @"";
    NSNumber *ex = [dict[@"expires_at"] isKindOfClass:[NSNumber class]] ? dict[@"expires_at"] : @(0);
    if (rt.length == 0 && at.length == 0) return false;
    out.refreshToken = rt.UTF8String ?: "";
    out.accessToken = at.UTF8String ?: "";
    out.expiresAtEpoch = ex.longLongValue;
    return true;
}

static void SaveTokensToSecureStore(const CloudTokens& t) {
    NSData *payload = SerializeTokens(t);
    if (!payload) return;

    NSDictionary *query = @{
        (__bridge id)kSecClass:       (__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService: kCloudKeychainService,
        (__bridge id)kSecAttrAccount: kCloudKeychainAccount
    };
    SecItemDelete((__bridge CFDictionaryRef)query);

    NSDictionary *attrs = @{
        (__bridge id)kSecClass:          (__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService:    kCloudKeychainService,
        (__bridge id)kSecAttrAccount:    kCloudKeychainAccount,
        (__bridge id)kSecAttrAccessible: (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        (__bridge id)kSecValueData:      payload
    };
    OSStatus status = SecItemAdd((__bridge CFDictionaryRef)attrs, NULL);
    NSString *fallbackPath = GetFallbackTokenFilePath();
    if (status == errSecSuccess) {
        // Keychain succeeded — remove any legacy fallback file
        [[NSFileManager defaultManager] removeItemAtPath:fallbackPath error:nil];
    } else {
        // Sideloader (e.g. LiveContainer / missing keychain entitlement) fallback: protected app-local file (0600)
        CloudLog("Keychain store status=%d; using protected app-local fallback.", (int)status);
        NSError *err = nil;
        [payload writeToFile:fallbackPath
                     options:(NSDataWritingAtomic | NSDataWritingFileProtectionCompleteUntilFirstUserAuthentication)
                       error:&err];
        if (!err) {
            NSDictionary *perms = @{ NSFilePosixPermissions: @(0600) };
            [[NSFileManager defaultManager] setAttributes:perms ofItemAtPath:fallbackPath error:nil];
        }
    }
}

static bool LoadTokensFromSecureStore(CloudTokens& out) {
    NSDictionary *query = @{
        (__bridge id)kSecClass:       (__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService: kCloudKeychainService,
        (__bridge id)kSecAttrAccount: kCloudKeychainAccount,
        (__bridge id)kSecReturnData:  @YES,
        (__bridge id)kSecMatchLimit:  (__bridge id)kSecMatchLimitOne
    };
    CFTypeRef result = NULL;
    OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &result);
    if (status == errSecSuccess && result) {
        NSData *data = (__bridge_transfer NSData *)result;
        if (DeserializeTokens(data, out)) return true;
    }
    NSData *fallbackData = [NSData dataWithContentsOfFile:GetFallbackTokenFilePath()];
    if (fallbackData && DeserializeTokens(fallbackData, out)) {
        return true;
    }
    return false;
}

static void ClearTokensFromSecureStore() {
    NSDictionary *query = @{
        (__bridge id)kSecClass:       (__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService: kCloudKeychainService,
        (__bridge id)kSecAttrAccount: kCloudKeychainAccount
    };
    SecItemDelete((__bridge CFDictionaryRef)query);
    [[NSFileManager defaultManager] removeItemAtPath:GetFallbackTokenFilePath() error:nil];
}

// ============================================================================
// Sync State Persistence (Documents/MarathonRecomp/cloud_sync_state.json)
// ============================================================================
static void LoadLocalSyncState() {
    NSData *data = [NSData dataWithContentsOfFile:GetSyncStateFilePath()];
    if (!data) return;
    id obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if (![obj isKindOfClass:[NSDictionary class]]) return;
    NSDictionary *d = (NSDictionary *)obj;
    std::lock_guard<std::mutex> lk(g_stateMutex);
    NSString *lh = [d[@"last_synced_hash"] isKindOfClass:[NSString class]] ? d[@"last_synced_hash"] : @"";
    g_lastSyncedHash = lh.UTF8String ?: "";
    if ([d[@"last_sync_epoch"] isKindOfClass:[NSNumber class]]) {
        g_snapshot.lastSyncEpoch = [d[@"last_sync_epoch"] longLongValue];
    }
    if ([d[@"pending_offline_upload"] isKindOfClass:[NSNumber class]]) {
        g_snapshot.pendingOfflineUpload = [d[@"pending_offline_upload"] boolValue];
    }
}

static void SaveLocalSyncState() {
    std::string lastHash;
    int64_t lastSyncEpoch = 0;
    bool pendingOffline = false;
    {
        std::lock_guard<std::mutex> lk(g_stateMutex);
        lastHash = g_lastSyncedHash;
        lastSyncEpoch = g_snapshot.lastSyncEpoch;
        pendingOffline = g_snapshot.pendingOfflineUpload;
    }
    NSDictionary *d = @{
        @"schema":                 @(1),
        @"last_synced_hash":       [NSString stringWithUTF8String:lastHash.c_str()] ?: @"",
        @"last_sync_epoch":        @(lastSyncEpoch),
        @"pending_offline_upload": @(pendingOffline)
    };
    NSData *json = [NSJSONSerialization dataWithJSONObject:d options:NSJSONWritingPrettyPrinted error:nil];
    if (json) {
        NSString *root = GetMarathonRootDir();
        [[NSFileManager defaultManager] createDirectoryAtPath:root withIntermediateDirectories:YES attributes:nil error:nil];
        [json writeToFile:GetSyncStateFilePath() options:NSDataWritingAtomic error:nil];
    }
}

// ============================================================================
// Self-Contained PKZIP Writer & Reader (zlib raw deflate + Zip Slip protection)
// ============================================================================
static void AppendU16LE(std::vector<uint8_t>& out, uint16_t v) {
    out.push_back(static_cast<uint8_t>(v & 0xFF));
    out.push_back(static_cast<uint8_t>((v >> 8) & 0xFF));
}
static void AppendU32LE(std::vector<uint8_t>& out, uint32_t v) {
    out.push_back(static_cast<uint8_t>(v & 0xFF));
    out.push_back(static_cast<uint8_t>((v >> 8) & 0xFF));
    out.push_back(static_cast<uint8_t>((v >> 16) & 0xFF));
    out.push_back(static_cast<uint8_t>((v >> 24) & 0xFF));
}
static uint16_t ReadU16LE(const uint8_t* p) {
    return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
}
static uint32_t ReadU32LE(const uint8_t* p) {
    return static_cast<uint32_t>(p[0]) |
           (static_cast<uint32_t>(p[1]) << 8) |
           (static_cast<uint32_t>(p[2]) << 16) |
           (static_cast<uint32_t>(p[3]) << 24);
}

struct ZipEntryInput {
    std::string relPath;
    std::vector<uint8_t> data;
};

static bool DeflateRaw(const std::vector<uint8_t>& src, std::vector<uint8_t>& dst) {
    dst.clear();
    if (src.empty()) return true;
    z_stream zs{};
    if (deflateInit2(&zs, Z_DEFAULT_COMPRESSION, Z_DEFLATED, -MAX_WBITS, 8, Z_DEFAULT_STRATEGY) != Z_OK) {
        return false;
    }
    zs.next_in = const_cast<Bytef*>(src.data());
    zs.avail_in = static_cast<uInt>(src.size());
    std::vector<uint8_t> chunk(16384);
    int ret = Z_OK;
    while (ret == Z_OK) {
        zs.next_out = chunk.data();
        zs.avail_out = static_cast<uInt>(chunk.size());
        ret = deflate(&zs, Z_FINISH);
        size_t produced = chunk.size() - zs.avail_out;
        if (produced > 0) dst.insert(dst.end(), chunk.data(), chunk.data() + produced);
    }
    deflateEnd(&zs);
    return ret == Z_STREAM_END;
}

static bool InflateRaw(const uint8_t* src, size_t srcLen, size_t expectedOutLen, std::vector<uint8_t>& dst) {
    dst.clear();
    if (expectedOutLen > kMaxZipUncompressed) return false;
    if (expectedOutLen == 0) return true;
    dst.reserve(expectedOutLen);
    z_stream zs{};
    if (inflateInit2(&zs, -MAX_WBITS) != Z_OK) return false;
    zs.next_in = const_cast<Bytef*>(src);
    zs.avail_in = static_cast<uInt>(srcLen);
    std::vector<uint8_t> chunk(16384);
    int ret = Z_OK;
    while (ret == Z_OK) {
        zs.next_out = chunk.data();
        zs.avail_out = static_cast<uInt>(chunk.size());
        ret = inflate(&zs, Z_NO_FLUSH);
        if (ret != Z_OK && ret != Z_STREAM_END) {
            inflateEnd(&zs);
            return false;
        }
        size_t produced = chunk.size() - zs.avail_out;
        if (dst.size() + produced > kMaxZipUncompressed) {
            inflateEnd(&zs);
            return false;
        }
        if (produced > 0) dst.insert(dst.end(), chunk.data(), chunk.data() + produced);
    }
    inflateEnd(&zs);
    return ret == Z_STREAM_END && dst.size() == expectedOutLen;
}

static bool BuildZipArchive(const std::vector<ZipEntryInput>& entries, std::vector<uint8_t>& outZip) {
    outZip.clear();
    struct CentralRec {
        std::string name;
        uint16_t method;
        uint32_t crc;
        uint32_t compSize;
        uint32_t uncompSize;
        uint32_t localOffset;
    };
    std::vector<CentralRec> records;
    records.reserve(entries.size());

    for (const auto& e : entries) {
        if (e.relPath.empty() || e.relPath.size() > 512) return false;
        uint32_t crc = static_cast<uint32_t>(crc32(0L, Z_NULL, 0));
        if (!e.data.empty()) {
            crc = static_cast<uint32_t>(crc32(crc, e.data.data(), static_cast<uInt>(e.data.size())));
        }
        std::vector<uint8_t> deflated;
        uint16_t method = 0; // Store
        const std::vector<uint8_t>* payload = &e.data;
        if (e.data.size() > 64 && DeflateRaw(e.data, deflated) && deflated.size() < e.data.size()) {
            method = 8; // Deflate
            payload = &deflated;
        }
        uint32_t localOff = static_cast<uint32_t>(outZip.size());
        // Local File Header
        AppendU32LE(outZip, 0x04034B50u);
        AppendU16LE(outZip, 20);
        AppendU16LE(outZip, 0x0800); // UTF-8
        AppendU16LE(outZip, method);
        AppendU16LE(outZip, 0);
        AppendU16LE(outZip, 0);
        AppendU32LE(outZip, crc);
        AppendU32LE(outZip, static_cast<uint32_t>(payload->size()));
        AppendU32LE(outZip, static_cast<uint32_t>(e.data.size()));
        AppendU16LE(outZip, static_cast<uint16_t>(e.relPath.size()));
        AppendU16LE(outZip, 0);
        outZip.insert(outZip.end(), e.relPath.begin(), e.relPath.end());
        outZip.insert(outZip.end(), payload->begin(), payload->end());

        records.push_back(CentralRec{
            e.relPath,
            method,
            crc,
            static_cast<uint32_t>(payload->size()),
            static_cast<uint32_t>(e.data.size()),
            localOff
        });
    }

    uint32_t cdOffset = static_cast<uint32_t>(outZip.size());
    for (const auto& r : records) {
        AppendU32LE(outZip, 0x02014B50u);
        AppendU16LE(outZip, 20);
        AppendU16LE(outZip, 20);
        AppendU16LE(outZip, 0x0800);
        AppendU16LE(outZip, r.method);
        AppendU16LE(outZip, 0);
        AppendU16LE(outZip, 0);
        AppendU32LE(outZip, r.crc);
        AppendU32LE(outZip, r.compSize);
        AppendU32LE(outZip, r.uncompSize);
        AppendU16LE(outZip, static_cast<uint16_t>(r.name.size()));
        AppendU16LE(outZip, 0);
        AppendU16LE(outZip, 0);
        AppendU16LE(outZip, 0);
        AppendU16LE(outZip, 0);
        AppendU32LE(outZip, 0);
        AppendU32LE(outZip, r.localOffset);
        outZip.insert(outZip.end(), r.name.begin(), r.name.end());
    }
    uint32_t cdSize = static_cast<uint32_t>(outZip.size()) - cdOffset;

    // End of Central Directory
    AppendU32LE(outZip, 0x06054B50u);
    AppendU16LE(outZip, 0);
    AppendU16LE(outZip, 0);
    AppendU16LE(outZip, static_cast<uint16_t>(records.size()));
    AppendU16LE(outZip, static_cast<uint16_t>(records.size()));
    AppendU32LE(outZip, cdSize);
    AppendU32LE(outZip, cdOffset);
    AppendU16LE(outZip, 0);
    return true;
}

static bool IsSafeZipRelativePath(const std::string& p) {
    if (p.empty() || p.size() > 512) return false;
    if (p[0] == '/' || p[0] == '\\') return false;
    if (p.find('\0') != std::string::npos || p.find('\\') != std::string::npos) return false;
    // Must only target save/ or mlsave/ directories
    const bool allowedRoot = (p.rfind("save/", 0) == 0) || (p.rfind("mlsave/", 0) == 0);
    if (!allowedRoot) return false;
    if (p.back() == '/') return false;
    // Reject any "." or ".." path component
    size_t i = 0;
    while (i < p.size()) {
        size_t slash = p.find('/', i);
        std::string comp = (slash == std::string::npos) ? p.substr(i) : p.substr(i, slash - i);
        if (comp.empty() || comp == "." || comp == "..") return false;
        if (slash == std::string::npos) break;
        i = slash + 1;
    }
    return true;
}

static bool ExtractZipArchiveSafely(const uint8_t* zipData, size_t zipLen, NSString* stagingRoot) {
    if (!zipData || zipLen < 22) return false;
    // Locate EOCD scanning backwards up to 64KB + 22
    size_t minSearch = (zipLen > 65557) ? (zipLen - 65557) : 0;
    size_t eocdOff = SIZE_MAX;
    for (size_t pos = zipLen - 22; ; --pos) {
        if (ReadU32LE(zipData + pos) == 0x06054B50u) {
            uint16_t commentLen = ReadU16LE(zipData + pos + 20);
            if (pos + 22 + commentLen == zipLen) {
                eocdOff = pos;
                break;
            }
        }
        if (pos == minSearch) break;
    }
    if (eocdOff == SIZE_MAX) return false;

    uint16_t totalEntries = ReadU16LE(zipData + eocdOff + 10);
    uint32_t cdSize       = ReadU32LE(zipData + eocdOff + 12);
    uint32_t cdOffset     = ReadU32LE(zipData + eocdOff + 16);
    if (totalEntries == 0 || totalEntries > kMaxZipEntries) return false;
    if (static_cast<uint64_t>(cdOffset) + static_cast<uint64_t>(cdSize) > eocdOff) return false;

    NSFileManager *fm = [NSFileManager defaultManager];
    [fm removeItemAtPath:stagingRoot error:nil];
    if (![fm createDirectoryAtPath:stagingRoot withIntermediateDirectories:YES attributes:nil error:nil]) {
        return false;
    }
    NSString *canonicalRoot = [stagingRoot stringByStandardizingPath];
    NSString *canonicalPrefix = [canonicalRoot hasSuffix:@"/"] ? canonicalRoot : [canonicalRoot stringByAppendingString:@"/"];

    uint64_t totalExtracted = 0;
    size_t cursor = cdOffset;
    for (uint16_t idx = 0; idx < totalEntries; ++idx) {
        if (cursor + 46 > cdOffset + cdSize) return false;
        if (ReadU32LE(zipData + cursor) != 0x02014B50u) return false;
        uint16_t method     = ReadU16LE(zipData + cursor + 10);
        uint32_t expectedCrc = ReadU32LE(zipData + cursor + 16);
        uint32_t compSize   = ReadU32LE(zipData + cursor + 20);
        uint32_t uncompSize = ReadU32LE(zipData + cursor + 24);
        uint16_t nameLen    = ReadU16LE(zipData + cursor + 28);
        uint16_t extraLen   = ReadU16LE(zipData + cursor + 30);
        uint16_t commLen    = ReadU16LE(zipData + cursor + 32);
        uint32_t extAttr    = ReadU32LE(zipData + cursor + 38);
        uint32_t localOff   = ReadU32LE(zipData + cursor + 42);
        if (cursor + 46 + nameLen + extraLen + commLen > cdOffset + cdSize) return false;

        // Reject Unix symlinks (S_IFLNK = 0120000 in upper 16 bits of external attributes)
        uint16_t unixMode = static_cast<uint16_t>((extAttr >> 16) & 0xF000u);
        if (unixMode == 0xA000u) return false;

        std::string entryName(reinterpret_cast<const char*>(zipData + cursor + 46), nameLen);
        cursor += 46 + nameLen + extraLen + commLen;

        if (!IsSafeZipRelativePath(entryName)) return false;
        if (uncompSize > kMaxZipUncompressed || totalExtracted + uncompSize > kMaxZipUncompressed) return false;

        if (static_cast<uint64_t>(localOff) + 30 > zipLen) return false;
        if (ReadU32LE(zipData + localOff) != 0x04034B50u) return false;
        uint16_t lNameLen  = ReadU16LE(zipData + localOff + 26);
        uint16_t lExtraLen = ReadU16LE(zipData + localOff + 28);
        uint64_t dataStart = static_cast<uint64_t>(localOff) + 30ULL + lNameLen + lExtraLen;
        if (dataStart + compSize > zipLen) return false;

        std::vector<uint8_t> plain;
        if (method == 0) {
            if (compSize != uncompSize) return false;
            plain.assign(zipData + dataStart, zipData + dataStart + compSize);
        } else if (method == 8) {
            if (!InflateRaw(zipData + dataStart, compSize, uncompSize, plain)) return false;
        } else {
            return false;
        }

        uint32_t actualCrc = static_cast<uint32_t>(crc32(0L, Z_NULL, 0));
        if (!plain.empty()) {
            actualCrc = static_cast<uint32_t>(crc32(actualCrc, plain.data(), static_cast<uInt>(plain.size())));
        }
        if (actualCrc != expectedCrc) return false;

        NSString *relNS = [NSString stringWithUTF8String:entryName.c_str()];
        if (!relNS) return false;
        NSString *destPath = [[canonicalRoot stringByAppendingPathComponent:relNS] stringByStandardizingPath];
        if (![destPath hasPrefix:canonicalPrefix]) return false;

        NSString *parentDir = [destPath stringByDeletingLastPathComponent];
        if (![fm createDirectoryAtPath:parentDir withIntermediateDirectories:YES attributes:nil error:nil]) {
            return false;
        }
        NSData *outData = [NSData dataWithBytes:plain.data() length:plain.size()];
        if (![outData writeToFile:destPath options:NSDataWritingAtomic error:nil]) {
            return false;
        }
        totalExtracted += plain.size();
    }
    return true;
}

// ============================================================================
// Local Save Snapshot Scanner (Deterministic Hash over save/ and mlsave/)
// ============================================================================
static LocalSaveBundle ScanAndPackLocalSaves(bool buildZip) {
    LocalSaveBundle bundle{};
    NSFileManager *fm = [NSFileManager defaultManager];
    NSString *rootDir = GetMarathonRootDir();
    NSArray<NSString *> *subDirs = @[@"save", @"mlsave"];

    struct DiscoveredFile {
        std::string relPath;
        NSString *fullPath;
        int64_t mtime;
    };
    std::vector<DiscoveredFile> discovered;

    for (NSString *sub in subDirs) {
        NSString *subPath = [rootDir stringByAppendingPathComponent:sub];
        BOOL isDir = NO;
        if (![fm fileExistsAtPath:subPath isDirectory:&isDir] || !isDir) continue;
        NSDirectoryEnumerator *en = [fm enumeratorAtPath:subPath];
        NSString *rel = nil;
        while ((rel = [en nextObject]) != nil) {
            if ([rel hasPrefix:@"."]) continue;
            NSString *full = [subPath stringByAppendingPathComponent:rel];
            NSDictionary *attrs = [fm attributesOfItemAtPath:full error:nil];
            if (!attrs || ![attrs[NSFileType] isEqualToString:NSFileTypeRegular]) continue;
            NSString *normRel = [[sub stringByAppendingPathComponent:rel] stringByReplacingOccurrencesOfString:@"\\" withString:@"/"];
            std::string relUtf8(normRel.UTF8String ?: "");
            if (!IsSafeZipRelativePath(relUtf8)) continue;
            NSDate *mod = attrs[NSFileModificationDate];
            int64_t mtime = mod ? static_cast<int64_t>(mod.timeIntervalSince1970) : 0;
            discovered.push_back(DiscoveredFile{ relUtf8, full, mtime });
        }
    }

    if (discovered.empty()) {
        return bundle;
    }

    std::sort(discovered.begin(), discovered.end(), [](const DiscoveredFile& a, const DiscoveredFile& b) {
        return a.relPath < b.relPath;
    });

    CC_SHA256_CTX shaCtx;
    CC_SHA256_Init(&shaCtx);
    std::vector<ZipEntryInput> entries;
    if (buildZip) entries.reserve(discovered.size());

    for (const auto& df : discovered) {
        NSData *fileData = [NSData dataWithContentsOfFile:df.fullPath options:0 error:nil];
        if (!fileData) continue;
        if (bundle.totalRawBytes + fileData.length > kMaxZipUncompressed) break;

        // Deterministic hash includes relative path + NUL + raw bytes
        CC_SHA256_Update(&shaCtx, df.relPath.data(), static_cast<CC_LONG>(df.relPath.size()));
        const uint8_t sep = 0;
        CC_SHA256_Update(&shaCtx, &sep, 1);
        if (fileData.length > 0) {
            CC_SHA256_Update(&shaCtx, fileData.bytes, static_cast<CC_LONG>(fileData.length));
        }

        bundle.exists = true;
        bundle.fileCount++;
        bundle.totalRawBytes += fileData.length;
        if (df.mtime > bundle.mtimeEpoch) bundle.mtimeEpoch = df.mtime;

        if (buildZip) {
            ZipEntryInput zi;
            zi.relPath = df.relPath;
            const uint8_t* ptr = static_cast<const uint8_t*>(fileData.bytes);
            zi.data.assign(ptr, ptr + fileData.length);
            entries.push_back(std::move(zi));
        }
    }

    if (!bundle.exists) return bundle;

    uint8_t digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256_Final(digest, &shaCtx);
    static const char kHex[] = "0123456789abcdef";
    bundle.sha256Hex.resize(CC_SHA256_DIGEST_LENGTH * 2);
    for (int i = 0; i < CC_SHA256_DIGEST_LENGTH; ++i) {
        bundle.sha256Hex[i * 2]     = kHex[(digest[i] >> 4) & 0xF];
        bundle.sha256Hex[i * 2 + 1] = kHex[digest[i] & 0xF];
    }

    if (buildZip && !entries.empty()) {
        if (!BuildZipArchive(entries, bundle.zipBytes)) {
            bundle.zipBytes.clear();
        }
    }
    return bundle;
}

static bool ApplyStagedSavesAtomically(NSString* stagingRoot) {
    NSFileManager *fm = [NSFileManager defaultManager];
    NSString *rootDir = GetMarathonRootDir();
    NSString *backupDir = [rootDir stringByAppendingPathComponent:@"save_pre_cloud_backup"];
    NSArray<NSString *> *subDirs = @[@"save", @"mlsave"];

    [fm removeItemAtPath:backupDir error:nil];
    if (![fm createDirectoryAtPath:backupDir withIntermediateDirectories:YES attributes:nil error:nil]) {
        return false;
    }

    bool ok = true;
    for (NSString *sub in subDirs) {
        NSString *stagedSub = [stagingRoot stringByAppendingPathComponent:sub];
        BOOL stagedIsDir = NO;
        if (![fm fileExistsAtPath:stagedSub isDirectory:&stagedIsDir] || !stagedIsDir) {
            continue;
        }
        NSString *liveSub = [rootDir stringByAppendingPathComponent:sub];
        NSString *bakSub  = [backupDir stringByAppendingPathComponent:sub];
        if ([fm fileExistsAtPath:liveSub]) {
            NSError *bakErr = nil;
            if (![fm moveItemAtPath:liveSub toPath:bakSub error:&bakErr]) {
                ok = false;
                break;
            }
        }
        NSError *mvErr = nil;
        if (![fm moveItemAtPath:stagedSub toPath:liveSub error:&mvErr]) {
            ok = false;
            // Rollback
            if ([fm fileExistsAtPath:bakSub]) {
                [fm removeItemAtPath:liveSub error:nil];
                [fm moveItemAtPath:bakSub toPath:liveSub error:nil];
            }
            break;
        }
    }

    if (!ok) {
        for (NSString *sub in subDirs) {
            NSString *liveSub = [rootDir stringByAppendingPathComponent:sub];
            NSString *bakSub  = [backupDir stringByAppendingPathComponent:sub];
            if ([fm fileExistsAtPath:bakSub]) {
                [fm removeItemAtPath:liveSub error:nil];
                [fm moveItemAtPath:bakSub toPath:liveSub error:nil];
            }
        }
    }
    [fm removeItemAtPath:stagingRoot error:nil];
    return ok;
}

// ============================================================================
// Synchronous HTTP Helper (ONLY ever called from background g_cloudQueue!)
// ============================================================================
struct HttpResult {
    int statusCode = 0;
    NSData *body = nil;
    bool networkError = false;
};

static HttpResult PerformSyncHttp(NSURLRequest *req) {
    HttpResult res{};
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    __block int code = 0;
    __block NSData *respData = nil;
    __block BOOL netErr = NO;

    NSURLSessionDataTask *task = [g_urlSession dataTaskWithRequest:req
                                                 completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        if (error) {
            netErr = YES;
        } else if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
            code = (int)[(NSHTTPURLResponse *)response statusCode];
            respData = data;
        }
        dispatch_semaphore_signal(sem);
    }];
    [task resume];
    const long waitResult = dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(30.0 * NSEC_PER_SEC)));
    if (waitResult != 0) {
        [task cancel];
        res.statusCode = 0;
        res.body = nil;
        res.networkError = true;
        return res;
    }
    res.statusCode = code;
    res.body = respData;
    res.networkError = (netErr == YES);
    return res;
}

static bool RefreshAccessTokenIfNeeded(bool forceRefresh) {
    std::string clientId = GetConfiguredClientId();
    if (clientId.empty()) return false;

    std::string refreshTok;
    int64_t expiresAt = 0;
    std::string accessTok;
    {
        std::lock_guard<std::mutex> lk(g_stateMutex);
        refreshTok = g_tokens.refreshToken;
        expiresAt = g_tokens.expiresAtEpoch;
        accessTok = g_tokens.accessToken;
    }

    int64_t nowEpoch = static_cast<int64_t>(std::time(nullptr));
    if (!forceRefresh && !accessTok.empty() && expiresAt > nowEpoch + 120) {
        return true;
    }
    if (refreshTok.empty()) {
        return !accessTok.empty() && expiresAt > nowEpoch + 30;
    }

    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:@"https://oauth2.googleapis.com/token"]];
    req.HTTPMethod = @"POST";
    [req setValue:@"application/x-www-form-urlencoded" forHTTPHeaderField:@"Content-Type"];
    NSString *bodyStr = [NSString stringWithFormat:@"client_id=%@&grant_type=refresh_token&refresh_token=%@",
                         UrlEncodeComponent([NSString stringWithUTF8String:clientId.c_str()]),
                         UrlEncodeComponent([NSString stringWithUTF8String:refreshTok.c_str()])];
    req.HTTPBody = [bodyStr dataUsingEncoding:NSUTF8StringEncoding];

    HttpResult hr = PerformSyncHttp(req);
    if (hr.networkError) return false;
    if (hr.statusCode == 400 || hr.statusCode == 401) {
        // Refresh token revoked/expired — sign out cleanly
        CloudLog("OAuth refresh rejected (HTTP %d); clearing session.", hr.statusCode);
        ClearTokensFromSecureStore();
        {
            std::lock_guard<std::mutex> lk(g_stateMutex);
            g_tokens = CloudTokens{};
        }
        g_signedInAtomic.store(false, std::memory_order_release);
        UpdateSnapshotState(MARATHON_CLOUD_STATE_SIGNED_OUT, "auth_expired");
        return false;
    }
    if (hr.statusCode != 200 || !hr.body) return false;

    id obj = [NSJSONSerialization JSONObjectWithData:hr.body options:0 error:nil];
    if (![obj isKindOfClass:[NSDictionary class]]) return false;
    NSDictionary *dict = (NSDictionary *)obj;
    NSString *newAccess = [dict[@"access_token"] isKindOfClass:[NSString class]] ? dict[@"access_token"] : nil;
    NSNumber *expiresIn = [dict[@"expires_in"] isKindOfClass:[NSNumber class]] ? dict[@"expires_in"] : @(3600);
    if (!newAccess || newAccess.length == 0) return false;

    CloudTokens updated{};
    {
        std::lock_guard<std::mutex> lk(g_stateMutex);
        g_tokens.accessToken = newAccess.UTF8String ?: "";
        g_tokens.expiresAtEpoch = static_cast<int64_t>(std::time(nullptr)) + expiresIn.longLongValue;
        updated = g_tokens;
    }
    SaveTokensToSecureStore(updated);
    return true;
}

static HttpResult PerformDriveRequest(NSString *method, NSString *urlString, NSString *contentType, NSData *body) {
    if (!RefreshAccessTokenIfNeeded(false)) {
        HttpResult fail{};
        fail.statusCode = 401;
        return fail;
    }
    for (int attempt = 0; attempt < 2; ++attempt) {
        std::string accessTok;
        {
            std::lock_guard<std::mutex> lk(g_stateMutex);
            accessTok = g_tokens.accessToken;
        }
        NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlString]];
        req.HTTPMethod = method;
        [req setValue:[NSString stringWithFormat:@"Bearer %s", accessTok.c_str()] forHTTPHeaderField:@"Authorization"];
        if (contentType) {
            [req setValue:contentType forHTTPHeaderField:@"Content-Type"];
        }
        if (body) {
            req.HTTPBody = body;
        }
        HttpResult hr = PerformSyncHttp(req);
        if (hr.statusCode == 401 && attempt == 0 && RefreshAccessTokenIfNeeded(true)) {
            continue;
        }
        return hr;
    }
    return HttpResult{};
}

// ============================================================================
// Google Drive v3 Operations (Strictly scoped to drive.file app folder)
// ============================================================================
static std::string FindOrCreateDriveFolder(bool createIfMissing) {
    NSString *q = [NSString stringWithFormat:@"name='%@' and mimeType='application/vnd.google-apps.folder' and trashed=false", kCloudFolderName];
    NSString *url = [NSString stringWithFormat:@"https://www.googleapis.com/drive/v3/files?q=%@&spaces=drive&fields=files(id,name)&pageSize=5",
                     UrlEncodeComponent(q)];
    HttpResult hr = PerformDriveRequest(@"GET", url, nil, nil);
    if (hr.statusCode == 200 && hr.body) {
        id obj = [NSJSONSerialization JSONObjectWithData:hr.body options:0 error:nil];
        if ([obj isKindOfClass:[NSDictionary class]]) {
            NSArray *files = [obj[@"files"] isKindOfClass:[NSArray class]] ? obj[@"files"] : nil;
            if (files.count > 0 && [files[0] isKindOfClass:[NSDictionary class]]) {
                NSString *fid = files[0][@"id"];
                if ([fid isKindOfClass:[NSString class]] && fid.length > 0) {
                    return std::string(fid.UTF8String ?: "");
                }
            }
        }
    }
    if (!createIfMissing) return {};

    NSDictionary *meta = @{
        @"name":     kCloudFolderName,
        @"mimeType": @"application/vnd.google-apps.folder"
    };
    NSData *body = [NSJSONSerialization dataWithJSONObject:meta options:0 error:nil];
    HttpResult cr = PerformDriveRequest(@"POST",
                                        @"https://www.googleapis.com/drive/v3/files?fields=id",
                                        @"application/json; charset=UTF-8",
                                        body);
    if (cr.statusCode == 200 && cr.body) {
        id obj = [NSJSONSerialization JSONObjectWithData:cr.body options:0 error:nil];
        if ([obj isKindOfClass:[NSDictionary class]]) {
            NSString *fid = obj[@"id"];
            if ([fid isKindOfClass:[NSString class]] && fid.length > 0) {
                return std::string(fid.UTF8String ?: "");
            }
        }
    }
    return {};
}

static bool FetchRemoteMetaInfo(RemoteMetaInfo& outMeta, bool createFolder) {
    outMeta = RemoteMetaInfo{};
    outMeta.folderId = FindOrCreateDriveFolder(createFolder);
    if (outMeta.folderId.empty()) {
        return !createFolder; // Folder not created yet simply means no remote save exists
    }

    NSString *q = [NSString stringWithFormat:@"'%s' in parents and trashed=false", outMeta.folderId.c_str()];
    NSString *url = [NSString stringWithFormat:@"https://www.googleapis.com/drive/v3/files?q=%@&spaces=drive&fields=files(id,name,modifiedTime,size)&pageSize=20",
                     UrlEncodeComponent(q)];
    HttpResult hr = PerformDriveRequest(@"GET", url, nil, nil);
    if (hr.statusCode != 200 || !hr.body) return false;

    id obj = [NSJSONSerialization JSONObjectWithData:hr.body options:0 error:nil];
    if (![obj isKindOfClass:[NSDictionary class]]) return false;
    NSArray *files = [obj[@"files"] isKindOfClass:[NSArray class]] ? obj[@"files"] : nil;
    for (id item in files) {
        if (![item isKindOfClass:[NSDictionary class]]) continue;
        NSString *name = item[@"name"];
        NSString *fid  = item[@"id"];
        if (![name isKindOfClass:[NSString class]] || ![fid isKindOfClass:[NSString class]]) continue;
        if ([name isEqualToString:kCloudZipFileName]) {
            outMeta.zipFileId = fid.UTF8String ?: "";
            if ([item[@"size"] isKindOfClass:[NSString class]]) {
                outMeta.sizeBytes = static_cast<uint64_t>([item[@"size"] longLongValue]);
            }
        } else if ([name isEqualToString:kCloudMetaFileName]) {
            outMeta.metaFileId = fid.UTF8String ?: "";
        }
    }

    if (outMeta.zipFileId.empty()) {
        outMeta.exists = false;
        return true;
    }

    outMeta.exists = true;
    if (!outMeta.metaFileId.empty()) {
        NSString *dlUrl = [NSString stringWithFormat:@"https://www.googleapis.com/drive/v3/files/%s?alt=media", outMeta.metaFileId.c_str()];
        HttpResult mr = PerformDriveRequest(@"GET", dlUrl, nil, nil);
        if (mr.statusCode == 200 && mr.body) {
            id mObj = [NSJSONSerialization JSONObjectWithData:mr.body options:0 error:nil];
            if ([mObj isKindOfClass:[NSDictionary class]]) {
                NSDictionary *md = (NSDictionary *)mObj;
                if ([md[@"sha256"] isKindOfClass:[NSString class]]) {
                    outMeta.sha256Hex = [md[@"sha256"] UTF8String] ?: "";
                }
                if ([md[@"mtime"] isKindOfClass:[NSNumber class]]) {
                    outMeta.mtimeEpoch = [md[@"mtime"] longLongValue];
                }
                if ([md[@"size"] isKindOfClass:[NSNumber class]]) {
                    outMeta.sizeBytes = static_cast<uint64_t>([md[@"size"] unsignedLongLongValue]);
                }
                if ([md[@"device"] isKindOfClass:[NSString class]]) {
                    outMeta.deviceName = [md[@"device"] UTF8String] ?: "";
                }
            }
        }
    }
    return true;
}

static bool UploadOrUpdateDriveFile(const std::string& folderId,
                                    const std::string& existingFileId,
                                    NSString* fileName,
                                    NSString* mimeType,
                                    NSData* payload) {
    if (!existingFileId.empty()) {
        NSString *url = [NSString stringWithFormat:@"https://www.googleapis.com/upload/drive/v3/files/%s?uploadType=media&fields=id",
                         existingFileId.c_str()];
        HttpResult hr = PerformDriveRequest(@"PATCH", url, mimeType, payload);
        return hr.statusCode == 200;
    }

    NSString *boundary = [NSString stringWithFormat:@"KronosBoundary%@", [[NSUUID UUID] UUIDString]];
    NSDictionary *meta = @{
        @"name":    fileName,
        @"parents": @[[NSString stringWithUTF8String:folderId.c_str()]]
    };
    NSData *metaJson = [NSJSONSerialization dataWithJSONObject:meta options:0 error:nil];
    if (!metaJson) return false;

    NSMutableData *body = [NSMutableData data];
    [body appendData:[[NSString stringWithFormat:@"--%@\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n", boundary] dataUsingEncoding:NSUTF8StringEncoding]];
    [body appendData:metaJson];
    [body appendData:[[NSString stringWithFormat:@"\r\n--%@\r\nContent-Type: %@\r\n\r\n", boundary, mimeType] dataUsingEncoding:NSUTF8StringEncoding]];
    [body appendData:payload];
    [body appendData:[[NSString stringWithFormat:@"\r\n--%@--\r\n", boundary] dataUsingEncoding:NSUTF8StringEncoding]];

    NSString *contentType = [NSString stringWithFormat:@"multipart/related; boundary=%@", boundary];
    HttpResult hr = PerformDriveRequest(@"POST",
                                        @"https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id",
                                        contentType,
                                        body);
    return hr.statusCode == 200;
}

static bool PerformUploadLocked(const LocalSaveBundle& local, RemoteMetaInfo& remote) {
    if (!local.exists || local.zipBytes.empty()) {
        CloudLog("Upload skipped: no local save files found.");
        UpdateSnapshotState(MARATHON_CLOUD_STATE_IDLE);
        return true;
    }
    UpdateSnapshotState(MARATHON_CLOUD_STATE_UPLOADING);

    if (remote.folderId.empty()) {
        remote.folderId = FindOrCreateDriveFolder(true);
    }
    if (remote.folderId.empty()) {
        UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "folder_create_failed");
        return false;
    }

    NSData *zipData = [NSData dataWithBytes:local.zipBytes.data() length:local.zipBytes.size()];
    if (!UploadOrUpdateDriveFile(remote.folderId, remote.zipFileId, kCloudZipFileName, @"application/zip", zipData)) {
        UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "upload_zip_failed");
        return false;
    }

    // Thread-safe device label without ever blocking on main queue
    std::string deviceLabel = "iPhone";
    {
        char hwBuf[64] = {};
        size_t hwLen = sizeof(hwBuf) - 1;
        if (sysctlbyname("hw.machine", hwBuf, &hwLen, nullptr, 0) == 0 && hwBuf[0] != '\0') {
            if (std::strncmp(hwBuf, "iPad", 4) == 0) deviceLabel = "iPad";
            else if (std::strncmp(hwBuf, "iPhone", 6) == 0) deviceLabel = "iPhone";
            else deviceLabel = hwBuf;
        }
    }
    NSString *deviceName = [NSString stringWithUTF8String:deviceLabel.c_str()] ?: @"iPhone";

    const int64_t nowEpoch = static_cast<int64_t>(std::time(nullptr));
    NSDictionary *metaDict = @{
        @"schema":     @(1),
        @"sha256":     [NSString stringWithUTF8String:local.sha256Hex.c_str()] ?: @"",
        @"mtime":      @(local.mtimeEpoch > 0 ? local.mtimeEpoch : nowEpoch),
        @"size":       @(local.totalRawBytes),
        @"file_count": @(local.fileCount),
        @"device":     deviceName
    };
    NSData *metaData = [NSJSONSerialization dataWithJSONObject:metaDict options:NSJSONWritingPrettyPrinted error:nil];
    if (!UploadOrUpdateDriveFile(remote.folderId, remote.metaFileId, kCloudMetaFileName, @"application/json", metaData)) {
        UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "upload_meta_failed");
        return false;
    }

    {
        std::lock_guard<std::mutex> lk(g_stateMutex);
        g_lastSyncedHash = local.sha256Hex;
        g_dismissedConflictRemoteHash.clear();
        g_snapshot.lastSyncEpoch = nowEpoch;
        g_snapshot.localMtimeEpoch = local.mtimeEpoch;
        g_snapshot.localSizeBytes = local.totalRawBytes;
        g_snapshot.remoteMtimeEpoch = local.mtimeEpoch;
        g_snapshot.remoteSizeBytes = local.totalRawBytes;
        g_snapshot.pendingOfflineUpload = false;
        CopyStrSafe(g_snapshot.remoteDevice, sizeof(g_snapshot.remoteDevice), deviceName.UTF8String ?: "iPhone");
    }
    g_conflictPendingAtomic.store(false, std::memory_order_release);
    SaveLocalSyncState();
    UpdateSnapshotState(MARATHON_CLOUD_STATE_SYNCED);
    CloudLog("Uploaded save bundle (%llu bytes, %u files).", (unsigned long long)local.totalRawBytes, local.fileCount);
    return true;
}

static bool PerformDownloadLocked(const RemoteMetaInfo& remote) {
    if (!remote.exists || remote.zipFileId.empty()) {
        UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "no_cloud_save");
        return false;
    }
    UpdateSnapshotState(MARATHON_CLOUD_STATE_DOWNLOADING);

    NSString *dlUrl = [NSString stringWithFormat:@"https://www.googleapis.com/drive/v3/files/%s?alt=media", remote.zipFileId.c_str()];
    HttpResult hr = PerformDriveRequest(@"GET", dlUrl, nil, nil);
    if (hr.statusCode != 200 || !hr.body || hr.body.length < 22) {
        UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "download_failed");
        return false;
    }

    NSString *stagingRoot = [GetMarathonRootDir() stringByAppendingPathComponent:@"cloud_save_staging"];
    const uint8_t* bytes = static_cast<const uint8_t*>(hr.body.bytes);
    if (!ExtractZipArchiveSafely(bytes, hr.body.length, stagingRoot)) {
        [[NSFileManager defaultManager] removeItemAtPath:stagingRoot error:nil];
        UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "corrupt_archive");
        return false;
    }

    if (!ApplyStagedSavesAtomically(stagingRoot)) {
        UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "apply_failed");
        return false;
    }

    // Re-hash installed local save so lastSyncedHash matches local exactly
    LocalSaveBundle installed = ScanAndPackLocalSaves(false);
    const int64_t nowEpoch = static_cast<int64_t>(std::time(nullptr));
    {
        std::lock_guard<std::mutex> lk(g_stateMutex);
        g_lastSyncedHash = !remote.sha256Hex.empty() ? remote.sha256Hex : installed.sha256Hex;
        g_dismissedConflictRemoteHash.clear();
        g_snapshot.lastSyncEpoch = nowEpoch;
        g_snapshot.localMtimeEpoch = installed.mtimeEpoch;
        g_snapshot.localSizeBytes = installed.totalRawBytes;
        g_snapshot.remoteMtimeEpoch = remote.mtimeEpoch;
        g_snapshot.remoteSizeBytes = remote.sizeBytes;
        g_snapshot.pendingOfflineUpload = false;
    }
    g_conflictPendingAtomic.store(false, std::memory_order_release);
    // Keep pre-boot installer restores strictly headless: the game has not started yet,
    // so the fresh save will be loaded automatically on boot without a reload modal!
    const bool inInstaller = g_installerModeActive.load(std::memory_order_acquire);
    g_reloadNoticeAtomic.store(!inInstaller, std::memory_order_release);
    SaveLocalSyncState();
    UpdateSnapshotState(MARATHON_CLOUD_STATE_SYNCED);
    CloudLog("Downloaded & installed cloud save atomically (%llu bytes, headless=%d).",
             (unsigned long long)installed.totalRawBytes, inInstaller ? 1 : 0);
    return true;
}

enum class SyncJobKind {
    SmartSync,
    ForceUpload,
    ForceDownload,
    ResolveUseCloud,
    ResolveKeepLocal
};

static void ExecuteSyncJobOnCloudQueue(SyncJobKind kind, bool allowConflictDialog) {
    if (!g_signedInAtomic.load(std::memory_order_acquire)) {
        UpdateSnapshotState(GetConfiguredClientId().empty() ? MARATHON_CLOUD_STATE_NOT_CONFIGURED : MARATHON_CLOUD_STATE_SIGNED_OUT);
        return;
    }
    if (!g_onlineAtomic.load(std::memory_order_acquire)) {
        if (kind == SyncJobKind::SmartSync || kind == SyncJobKind::ForceUpload || kind == SyncJobKind::ResolveKeepLocal) {
            {
                std::lock_guard<std::mutex> lk(g_stateMutex);
                g_snapshot.pendingOfflineUpload = true;
            }
            SaveLocalSyncState();
            UpdateSnapshotState(MARATHON_CLOUD_STATE_OFFLINE_QUEUED);
        } else {
            UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "offline");
        }
        return;
    }

    bool expected = false;
    if (!g_syncInFlight.compare_exchange_strong(expected, true, std::memory_order_acq_rel)) {
        CloudLog("Sync job skipped: another CloudSave operation is already in flight.");
        return;
    }

    struct SyncInFlightResetGuard {
        ~SyncInFlightResetGuard() {
            g_syncInFlight.store(false, std::memory_order_release);
        }
    } inFlightGuard;

    @autoreleasepool {
        @try {
            UpdateSnapshotState(MARATHON_CLOUD_STATE_SYNCING);
            const bool needZipNow = (kind == SyncJobKind::ForceUpload || kind == SyncJobKind::ResolveKeepLocal);
            LocalSaveBundle local = ScanAndPackLocalSaves(needZipNow);

            {
                std::lock_guard<std::mutex> lk(g_stateMutex);
                g_snapshot.localMtimeEpoch = local.mtimeEpoch;
                g_snapshot.localSizeBytes = local.totalRawBytes;
            }

            RemoteMetaInfo remote{};
            if (!FetchRemoteMetaInfo(remote, /*createFolder=*/(kind == SyncJobKind::ForceUpload || kind == SyncJobKind::ResolveKeepLocal))) {
                if (!g_signedInAtomic.load(std::memory_order_acquire)) {
                    return;
                }
                CloudLog("Remote metadata fetch failed during CloudSave job.");
                if (g_dirtySaveWriteAtomic.load(std::memory_order_acquire)) {
                    {
                        std::lock_guard<std::mutex> lk(g_stateMutex);
                        g_snapshot.pendingOfflineUpload = true;
                    }
                    SaveLocalSyncState();
                    UpdateSnapshotState(MARATHON_CLOUD_STATE_OFFLINE_QUEUED);
                } else {
                    UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "network_error");
                }
                return;
            }

            {
                std::lock_guard<std::mutex> lk(g_stateMutex);
                g_snapshot.remoteMtimeEpoch = remote.mtimeEpoch;
                g_snapshot.remoteSizeBytes = remote.sizeBytes;
                CopyStrSafe(g_snapshot.remoteDevice, sizeof(g_snapshot.remoteDevice),
                            remote.deviceName.empty() ? "Google Drive" : remote.deviceName);
            }

            if (kind == SyncJobKind::ForceUpload || kind == SyncJobKind::ResolveKeepLocal) {
                if (local.exists && local.zipBytes.empty()) {
                    local = ScanAndPackLocalSaves(true);
                }
                PerformUploadLocked(local, remote);
                g_dirtySaveWriteAtomic.store(false, std::memory_order_release);
                return;
            }

            if (kind == SyncJobKind::ForceDownload || kind == SyncJobKind::ResolveUseCloud) {
                PerformDownloadLocked(remote);
                g_dirtySaveWriteAtomic.store(false, std::memory_order_release);
                return;
            }

            // Smart 2-way comparison
            std::string lastHash;
            std::string dismissedHash;
            {
                std::lock_guard<std::mutex> lk(g_stateMutex);
                lastHash = g_lastSyncedHash;
                dismissedHash = g_dismissedConflictRemoteHash;
            }

            if (!local.exists && !remote.exists) {
                UpdateSnapshotState(MARATHON_CLOUD_STATE_SYNCED);
            } else if (local.exists && !remote.exists) {
                local = ScanAndPackLocalSaves(true);
                PerformUploadLocked(local, remote);
            } else if (!local.exists && remote.exists) {
                PerformDownloadLocked(remote);
            } else if (!remote.sha256Hex.empty() && local.sha256Hex == remote.sha256Hex) {
                // Identical saves — already up to date
                const int64_t nowEpoch = static_cast<int64_t>(std::time(nullptr));
                {
                    std::lock_guard<std::mutex> lk(g_stateMutex);
                    g_lastSyncedHash = local.sha256Hex;
                    g_snapshot.lastSyncEpoch = nowEpoch;
                    g_snapshot.pendingOfflineUpload = false;
                }
                g_conflictPendingAtomic.store(false, std::memory_order_release);
                SaveLocalSyncState();
                UpdateSnapshotState(MARATHON_CLOUD_STATE_SYNCED);
            } else if (!lastHash.empty() && remote.sha256Hex == lastHash && local.sha256Hex != lastHash) {
                // Fast-forward: only local changed since last sync -> background upload!
                local = ScanAndPackLocalSaves(true);
                PerformUploadLocked(local, remote);
            } else {
                // Either both diverged OR remote is newer than local while local save exists!
                // Never silently overwrite local progress: surface the native Sonic '06 Conflict Dialog
                // (deferred while the pre-boot installer wizard is running).
                const bool inInstaller = g_installerModeActive.load(std::memory_order_acquire);
                if (!inInstaller && (allowConflictDialog || remote.sha256Hex != dismissedHash)) {
                    {
                        std::lock_guard<std::mutex> lk(g_stateMutex);
                        g_pendingConflictRemote = remote;
                    }
                    g_conflictPendingAtomic.store(true, std::memory_order_release);
                    UpdateSnapshotState(MARATHON_CLOUD_STATE_CONFLICT);
                    CloudLog("Cloud save conflict detected (local=%lluB vs cloud=%lluB); awaiting player choice.",
                             (unsigned long long)local.totalRawBytes, (unsigned long long)remote.sizeBytes);
                } else {
                    UpdateSnapshotState(MARATHON_CLOUD_STATE_IDLE);
                }
            }
            g_dirtySaveWriteAtomic.store(false, std::memory_order_release);
        } @catch (NSException *ex) {
            CloudLog("Unexpected exception during CloudSave sync: %s", ex.name.UTF8String ?: "unknown");
            UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "unexpected_exception");
        }
    }
}

static void ScheduleDebouncedSaveUpload() {
    if (!g_cloudQueue) return;
    dispatch_async(g_cloudQueue, ^{
        if (!g_signedInAtomic.load(std::memory_order_acquire) ||
            !g_autoSyncAtomic.load(std::memory_order_acquire)) {
            return;
        }
        if (!g_onlineAtomic.load(std::memory_order_acquire)) {
            {
                std::lock_guard<std::mutex> lk(g_stateMutex);
                g_snapshot.pendingOfflineUpload = true;
            }
            SaveLocalSyncState();
            UpdateSnapshotState(MARATHON_CLOUD_STATE_OFFLINE_QUEUED);
            return;
        }
        if (!g_debounceTimer) {
            g_debounceTimer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, g_cloudQueue);
            dispatch_source_set_event_handler(g_debounceTimer, ^{
                dispatch_source_set_timer(g_debounceTimer, DISPATCH_TIME_FOREVER, DISPATCH_TIME_FOREVER, 0);
                ExecuteSyncJobOnCloudQueue(SyncJobKind::SmartSync, /*allowConflictDialog=*/false);
            });
            dispatch_resume(g_debounceTimer);
        }
        dispatch_time_t fireTime = dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kSaveDebounceSeconds * NSEC_PER_SEC));
        dispatch_source_set_timer(g_debounceTimer, fireTime, DISPATCH_TIME_FOREVER, (uint64_t)(0.25 * NSEC_PER_SEC));
    });
}

} // namespace

// ============================================================================
// C ABI Exports
// ============================================================================
extern "C" {

void MarathonIOS_CloudSaveInit(void) {
    bool expected = false;
    if (!g_initialized.compare_exchange_strong(expected, true, std::memory_order_acq_rel)) {
        return;
    }

    g_cloudLog = os_log_create("com.hiperema.kronos06.ios", "CloudSave");
    dispatch_queue_attr_t attr = dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_UTILITY, 0);
    g_cloudQueue = dispatch_queue_create("com.hiperema.kronos06.cloudsave", attr);

    NSURLSessionConfiguration *cfg = [NSURLSessionConfiguration ephemeralSessionConfiguration];
    cfg.timeoutIntervalForRequest = 20.0;
    cfg.timeoutIntervalForResource = 45.0;
    cfg.waitsForConnectivity = NO;
    g_urlSession = [NSURLSession sessionWithConfiguration:cfg];
    g_authContextProvider = [[KronosCloudAuthContextProvider alloc] init];

    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    BOOL autoSyncPref = ([ud objectForKey:kCloudPrefAutoSyncKey] == nil) ? YES : [ud boolForKey:kCloudPrefAutoSyncKey];
    g_autoSyncAtomic.store(autoSyncPref == YES, std::memory_order_release);

    const bool hasClient = !GetConfiguredClientId().empty();
    {
        std::lock_guard<std::mutex> lk(g_stateMutex);
        std::memset(&g_snapshot, 0, sizeof(g_snapshot));
        g_snapshot.clientConfigured = hasClient;
        g_snapshot.autoSync = (autoSyncPref == YES);
        g_snapshot.online = true;
    }

    LoadLocalSyncState();

    // Load saved OAuth tokens off the main thread so boot latency stays 0ms!
    dispatch_async(g_cloudQueue, ^{
        CloudTokens loaded{};
        if (hasClient && LoadTokensFromSecureStore(loaded)) {
            {
                std::lock_guard<std::mutex> lk(g_stateMutex);
                g_tokens = loaded;
            }
            g_signedInAtomic.store(true, std::memory_order_release);
            UpdateSnapshotState(g_snapshot.pendingOfflineUpload ? MARATHON_CLOUD_STATE_OFFLINE_QUEUED : MARATHON_CLOUD_STATE_IDLE);
            CloudLog("Restored Google Drive session for account.");
        } else {
            UpdateSnapshotState(hasClient ? MARATHON_CLOUD_STATE_SIGNED_OUT : MARATHON_CLOUD_STATE_NOT_CONFIGURED);
        }

        // Start reachability watcher
        g_pathMonitor = nw_path_monitor_create();
        nw_path_monitor_set_queue(g_pathMonitor, g_cloudQueue);
        nw_path_monitor_set_update_handler(g_pathMonitor, ^(nw_path_t path) {
            const bool isOnline = (nw_path_get_status(path) == nw_path_status_satisfied);
            const bool wasOnline = g_onlineAtomic.exchange(isOnline, std::memory_order_acq_rel);
            bool hasPending = false;
            {
                std::lock_guard<std::mutex> lk(g_stateMutex);
                g_snapshot.online = isOnline;
                hasPending = g_snapshot.pendingOfflineUpload;
            }
            if (isOnline && !wasOnline && hasPending &&
                g_signedInAtomic.load(std::memory_order_acquire) &&
                g_autoSyncAtomic.load(std::memory_order_acquire)) {
                CloudLog("Connectivity restored; flushing queued offline cloud save.");
                ExecuteSyncJobOnCloudQueue(SyncJobKind::SmartSync, /*allowConflictDialog=*/false);
            }
        });
        nw_path_monitor_start(g_pathMonitor);

        // Deferred startup sync check (1.5s after boot so title/boot remains zero-stutter)
        if (g_signedInAtomic.load(std::memory_order_acquire) && g_autoSyncAtomic.load(std::memory_order_acquire)) {
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(1.5 * NSEC_PER_SEC)), g_cloudQueue, ^{
                ExecuteSyncJobOnCloudQueue(SyncJobKind::SmartSync, /*allowConflictDialog=*/true);
            });
        }
    });
}

void MarathonIOS_CloudSaveOnAppForeground(void) {
    if (!g_initialized.load(std::memory_order_acquire)) return;
    if (!g_signedInAtomic.load(std::memory_order_acquire)) return;
    if (!g_autoSyncAtomic.load(std::memory_order_acquire)) return;

    dispatch_async(g_cloudQueue, ^{
        const int64_t nowEpoch = static_cast<int64_t>(std::time(nullptr));
        bool pending = false;
        {
            std::lock_guard<std::mutex> lk(g_stateMutex);
            pending = g_snapshot.pendingOfflineUpload;
        }
        if (!pending && (nowEpoch - g_lastForegroundSyncEpoch) < static_cast<int64_t>(kForegroundMinGapSec)) {
            return;
        }
        g_lastForegroundSyncEpoch = nowEpoch;
        ExecuteSyncJobOnCloudQueue(SyncJobKind::SmartSync, /*allowConflictDialog=*/false);
    });
}

void MarathonIOS_CloudSaveNotifyLocalSaveWritten(void) {
    // Ultra-fast path called from Xbox 360 guest thread after FileHandle::stream closes!
    g_dirtySaveWriteAtomic.store(true, std::memory_order_release);
    if (!g_initialized.load(std::memory_order_acquire)) return;
    if (!g_signedInAtomic.load(std::memory_order_acquire)) return;
    if (!g_autoSyncAtomic.load(std::memory_order_acquire)) return;
    ScheduleDebouncedSaveUpload();
}

bool MarathonIOS_CloudSaveIsClientConfigured(void) {
    return !GetConfiguredClientId().empty();
}

bool MarathonIOS_CloudSaveIsSignedIn(void) {
    if (!g_signedInAtomic.load(std::memory_order_acquire)) return false;
    std::lock_guard<std::mutex> lk(g_stateMutex);
    return HasValidSessionTokensLocked();
}

void MarathonIOS_CloudSaveGetAccountEmail(char* outBuf, size_t bufSize) {
    // Privacy: never expose personal Google account email to UI, alerts, or logs
    if (!outBuf || bufSize == 0) return;
    outBuf[0] = '\0';
}

bool MarathonIOS_CloudSaveGetAutoSyncEnabled(void) {
    return g_autoSyncAtomic.load(std::memory_order_acquire);
}

void MarathonIOS_CloudSaveSetAutoSyncEnabled(bool enabled) {
    g_autoSyncAtomic.store(enabled, std::memory_order_release);
    {
        std::lock_guard<std::mutex> lk(g_stateMutex);
        g_snapshot.autoSync = enabled;
    }
    [[NSUserDefaults standardUserDefaults] setBool:(enabled ? YES : NO) forKey:kCloudPrefAutoSyncKey];
}

void MarathonIOS_CloudSaveSignIn(void) {
    if (!g_initialized.load(std::memory_order_acquire)) {
        MarathonIOS_CloudSaveInit();
    }
    const std::string clientId = GetConfiguredClientId();
    if (clientId.empty()) {
        UpdateSnapshotState(MARATHON_CLOUD_STATE_NOT_CONFIGURED, "missing_client_id");
        return;
    }
    const std::string callbackScheme = BuildCallbackScheme(clientId);
    const std::string redirectUri    = BuildRedirectUri(clientId);
    if (callbackScheme.empty() || redirectUri.empty()) {
        UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "invalid_client_id");
        return;
    }

    const std::string codeVerifier  = GenerateRandomBase64Url(32);
    const std::string codeChallenge = ComputePkceChallengeS256(codeVerifier);
    const std::string expectedState = GenerateRandomBase64Url(24);

    NSString *authUrlStr = [NSString stringWithFormat:
        @"https://accounts.google.com/o/oauth2/v2/auth?"
         "client_id=%@&redirect_uri=%@&response_type=code&scope=%@"
         "&code_challenge=%@&code_challenge_method=S256&state=%@&access_type=offline&prompt=consent",
        UrlEncodeComponent([NSString stringWithUTF8String:clientId.c_str()]),
        UrlEncodeComponent([NSString stringWithUTF8String:redirectUri.c_str()]),
        UrlEncodeComponent(kCloudDriveScope),
        UrlEncodeComponent([NSString stringWithUTF8String:codeChallenge.c_str()]),
        UrlEncodeComponent([NSString stringWithUTF8String:expectedState.c_str()])];

    NSURL *authUrl = [NSURL URLWithString:authUrlStr];
    NSString *schemeNS = [NSString stringWithUTF8String:callbackScheme.c_str()];
    if (!authUrl || !schemeNS) {
        UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "auth_url_error");
        return;
    }

    UpdateSnapshotState(MARATHON_CLOUD_STATE_SIGNING_IN);

    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_activeAuthSession) {
            [g_activeAuthSession cancel];
            g_activeAuthSession = nil;
        }
        ASWebAuthenticationSession *session = [[ASWebAuthenticationSession alloc]
            initWithURL:authUrl
            callbackURLScheme:schemeNS
            completionHandler:^(NSURL *callbackURL, NSError *error) {
                g_activeAuthSession = nil;
                if (error || !callbackURL) {
                    const BOOL cancelled = (error && error.code == ASWebAuthenticationSessionErrorCodeCanceledLogin);
                    UpdateSnapshotState(MARATHON_CLOUD_STATE_SIGNED_OUT, cancelled ? "" : "auth_failed");
                    return;
                }

                NSURLComponents *comps = [NSURLComponents componentsWithURL:callbackURL resolvingAgainstBaseURL:NO];
                NSString *authCode = nil;
                NSString *returnedState = nil;
                NSString *oauthError = nil;
                for (NSURLQueryItem *qi in comps.queryItems) {
                    if ([qi.name isEqualToString:@"code"]) authCode = qi.value;
                    else if ([qi.name isEqualToString:@"state"]) returnedState = qi.value;
                    else if ([qi.name isEqualToString:@"error"]) oauthError = qi.value;
                }

                if (oauthError || !authCode || !returnedState ||
                    std::string(returnedState.UTF8String ?: "") != expectedState) {
                    CloudLog("OAuth callback state mismatch or error.");
                    UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "auth_state_mismatch");
                    return;
                }

                const std::string codeStr(authCode.UTF8String ?: "");
                dispatch_async(g_cloudQueue, ^{
                    @autoreleasepool {
                        NSMutableURLRequest *tokReq = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:@"https://oauth2.googleapis.com/token"]];
                        tokReq.HTTPMethod = @"POST";
                        [tokReq setValue:@"application/x-www-form-urlencoded" forHTTPHeaderField:@"Content-Type"];
                        NSString *form = [NSString stringWithFormat:
                            @"client_id=%@&code=%@&code_verifier=%@&grant_type=authorization_code&redirect_uri=%@",
                            UrlEncodeComponent([NSString stringWithUTF8String:clientId.c_str()]),
                            UrlEncodeComponent([NSString stringWithUTF8String:codeStr.c_str()]),
                            UrlEncodeComponent([NSString stringWithUTF8String:codeVerifier.c_str()]),
                            UrlEncodeComponent([NSString stringWithUTF8String:redirectUri.c_str()])];
                        tokReq.HTTPBody = [form dataUsingEncoding:NSUTF8StringEncoding];

                        HttpResult hr = PerformSyncHttp(tokReq);
                        if (hr.statusCode != 200 || !hr.body) {
                            CloudLog("OAuth token exchange failed (HTTP %d).", hr.statusCode);
                            UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "token_exchange_failed");
                            return;
                        }
                        id obj = [NSJSONSerialization JSONObjectWithData:hr.body options:0 error:nil];
                        if (![obj isKindOfClass:[NSDictionary class]]) {
                            UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "token_parse_failed");
                            return;
                        }
                        NSDictionary *d = (NSDictionary *)obj;
                        NSString *at = [d[@"access_token"] isKindOfClass:[NSString class]] ? d[@"access_token"] : nil;
                        NSString *rt = [d[@"refresh_token"] isKindOfClass:[NSString class]] ? d[@"refresh_token"] : nil;
                        NSNumber *ex = [d[@"expires_in"] isKindOfClass:[NSNumber class]] ? d[@"expires_in"] : @(3600);
                        if (!at || at.length == 0) {
                            UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "token_empty");
                            return;
                        }

                        CloudTokens newTok{};
                        newTok.accessToken = at.UTF8String ?: "";
                        newTok.refreshToken = rt ? (rt.UTF8String ?: "") : "";
                        newTok.expiresAtEpoch = static_cast<int64_t>(std::time(nullptr)) + ex.longLongValue;

                        {
                            std::lock_guard<std::mutex> lk(g_stateMutex);
                            g_tokens = newTok;
                        }
                        g_signedInAtomic.store(true, std::memory_order_release);

                        // Privacy: do NOT fetch or store the user's personal Google email address
                        SaveTokensToSecureStore(newTok);
                        UpdateSnapshotState(MARATHON_CLOUD_STATE_IDLE);
                        CloudLog("Google Drive connected successfully.");

                        // Immediately run initial sync check (will open Conflict Dialog if local & cloud both exist and differ!)
                        ExecuteSyncJobOnCloudQueue(SyncJobKind::SmartSync, /*allowConflictDialog=*/true);
                    }
                });
            }];
        session.presentationContextProvider = g_authContextProvider;
        session.prefersEphemeralWebBrowserSession = NO;
        g_activeAuthSession = session;
        if (![session start]) {
            g_activeAuthSession = nil;
            UpdateSnapshotState(MARATHON_CLOUD_STATE_ERROR, "session_start_failed");
        }
    });
}

void MarathonIOS_CloudSaveSignOut(void) {
    if (!g_initialized.load(std::memory_order_acquire)) return;
    std::string tokenToRevoke;
    {
        std::lock_guard<std::mutex> lk(g_stateMutex);
        tokenToRevoke = !g_tokens.refreshToken.empty() ? g_tokens.refreshToken : g_tokens.accessToken;
        g_tokens = CloudTokens{};
        g_lastSyncedHash.clear();
        g_dismissedConflictRemoteHash.clear();
        g_snapshot.pendingOfflineUpload = false;
        g_snapshot.lastSyncEpoch = 0;
        g_snapshot.remoteMtimeEpoch = 0;
        g_snapshot.remoteSizeBytes = 0;
        g_snapshot.email[0] = '\0';
        g_snapshot.remoteDevice[0] = '\0';
    }
    g_signedInAtomic.store(false, std::memory_order_release);
    g_conflictPendingAtomic.store(false, std::memory_order_release);
    g_dirtySaveWriteAtomic.store(false, std::memory_order_release);
    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_activeAuthSession) {
            [g_activeAuthSession cancel];
            g_activeAuthSession = nil;
        }
    });
    ClearTokensFromSecureStore();
    SaveLocalSyncState();
    UpdateSnapshotState(GetConfiguredClientId().empty() ? MARATHON_CLOUD_STATE_NOT_CONFIGURED : MARATHON_CLOUD_STATE_SIGNED_OUT);
    CloudLog("Signed out.");

    if (!tokenToRevoke.empty() && g_cloudQueue) {
        dispatch_async(g_cloudQueue, ^{
            @autoreleasepool {
                NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:@"https://oauth2.googleapis.com/revoke"]];
                req.HTTPMethod = @"POST";
                [req setValue:@"application/x-www-form-urlencoded" forHTTPHeaderField:@"Content-Type"];
                NSString *form = [NSString stringWithFormat:@"token=%@",
                                  UrlEncodeComponent([NSString stringWithUTF8String:tokenToRevoke.c_str()])];
                req.HTTPBody = [form dataUsingEncoding:NSUTF8StringEncoding];
                PerformSyncHttp(req);
            }
        });
    }
}

void MarathonIOS_CloudSaveSyncNow(void) {
    CloudLog("Manual sync triggered.");
    if (!g_initialized.load(std::memory_order_acquire)) MarathonIOS_CloudSaveInit();
    if (!g_cloudQueue) return;
    dispatch_async(g_cloudQueue, ^{
        {
            std::lock_guard<std::mutex> lk(g_stateMutex);
            g_dismissedConflictRemoteHash.clear();
        }
        ExecuteSyncJobOnCloudQueue(SyncJobKind::SmartSync, /*allowConflictDialog=*/true);
    });
}

void MarathonIOS_CloudSaveUploadNow(void) {
    CloudLog("Manual upload triggered.");
    if (!g_initialized.load(std::memory_order_acquire)) MarathonIOS_CloudSaveInit();
    if (!g_cloudQueue) return;
    dispatch_async(g_cloudQueue, ^{
        ExecuteSyncJobOnCloudQueue(SyncJobKind::ForceUpload, /*allowConflictDialog=*/false);
    });
}

void MarathonIOS_CloudSaveDownloadNow(void) {
    CloudLog("Manual download triggered.");
    if (!g_initialized.load(std::memory_order_acquire)) MarathonIOS_CloudSaveInit();
    if (!g_cloudQueue) return;
    dispatch_async(g_cloudQueue, ^{
        ExecuteSyncJobOnCloudQueue(SyncJobKind::ForceDownload, /*allowConflictDialog=*/false);
    });
}

bool MarathonIOS_CloudSaveHasPendingConflict(void) {
    return g_conflictPendingAtomic.load(std::memory_order_acquire);
}

void MarathonIOS_CloudSaveResolveConflict(int32_t choice) {
    if (!g_conflictPendingAtomic.exchange(false, std::memory_order_acq_rel)) {
        return;
    }
    if (!g_cloudQueue) return;

    if (choice == MARATHON_CLOUD_CONFLICT_USE_CLOUD) {
        dispatch_async(g_cloudQueue, ^{
            ExecuteSyncJobOnCloudQueue(SyncJobKind::ResolveUseCloud, /*allowConflictDialog=*/false);
        });
    } else if (choice == MARATHON_CLOUD_CONFLICT_KEEP_LOCAL) {
        dispatch_async(g_cloudQueue, ^{
            ExecuteSyncJobOnCloudQueue(SyncJobKind::ResolveKeepLocal, /*allowConflictDialog=*/false);
        });
    } else {
        // Cancel / Decide Later
        {
            std::lock_guard<std::mutex> lk(g_stateMutex);
            g_dismissedConflictRemoteHash = g_pendingConflictRemote.sha256Hex;
        }
        UpdateSnapshotState(MARATHON_CLOUD_STATE_IDLE);
    }
}

void MarathonIOS_CloudSaveSetInstallerMode(bool active) {
    g_installerModeActive.store(active, std::memory_order_release);
    if (active) {
        g_reloadNoticeAtomic.store(false, std::memory_order_release);
        g_conflictPendingAtomic.store(false, std::memory_order_release);
    }
}

bool MarathonIOS_CloudSaveConsumeReloadNotice(void) {
    if (g_installerModeActive.load(std::memory_order_acquire)) {
        g_reloadNoticeAtomic.store(false, std::memory_order_release);
        return false;
    }
    return g_reloadNoticeAtomic.exchange(false, std::memory_order_acq_rel);
}

void MarathonIOS_CloudSaveClearReloadNotice(void) {
    g_reloadNoticeAtomic.store(false, std::memory_order_release);
}

void MarathonIOS_CloudSaveGetStatusSnapshot(MarathonCloudSaveStatusSnapshot* outSnapshot) {
    if (!outSnapshot) return;
    std::lock_guard<std::mutex> lk(g_stateMutex);
    *outSnapshot = g_snapshot;
}

} // extern "C"
