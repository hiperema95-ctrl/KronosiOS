// Headless ChaosLoaderiOS Mod Folder Bridge for Documents/MarathonRecomp/mods
// Zero UIKit mod-manager UI: reads profiles written by ChaosLoaderiOS
// (https://github.com/hiperema95-ctrl/ChaosLoaderiOS) directly from the mods folder.

#import <Foundation/Foundation.h>
#include <ios_mod_manager.h>
#include <atomic>
#include <cstdio>
#include <mutex>
#include <string>

static std::atomic<bool> g_modRuntimeActive{false};
static std::atomic<uint32_t> g_activeModCount{0};
static std::atomic<uint32_t> g_modIndexedFileCount{0};
static std::atomic<bool> g_modActiveGameplay{false};
static std::mutex g_activeModNamesMutex;
static std::string g_activeModNamesSummary;

static void AppendActiveModName(const char* name) {
    if (!name || name[0] == '\0') return;
    std::lock_guard<std::mutex> lk(g_activeModNamesMutex);
    if (!g_activeModNamesSummary.empty()) {
        g_activeModNamesSummary += ", ";
    }
    g_activeModNamesSummary += name;
}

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
                    AppendActiveModName(s.UTF8String);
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
        NSRegularExpression *regex = [NSRegularExpression regularExpressionWithPattern:@"\"([^\"]+)\""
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
                    AppendActiveModName(folder.UTF8String);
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

void MarathonIOS_GetActiveModNames(char* outBuf, size_t outBufSize) {
    if (!outBuf || outBufSize == 0) return;
    std::lock_guard<std::mutex> lk(g_activeModNamesMutex);
    std::snprintf(outBuf, outBufSize, "%s", g_activeModNamesSummary.c_str());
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
    {
        std::lock_guard<std::mutex> lk(g_activeModNamesMutex);
        g_activeModNamesSummary.clear();
    }
    @autoreleasepool {
        NSFileManager *fm = [NSFileManager defaultManager];
        NSURL *rootURL = nil;
        if (userRootUtf8 && userRootUtf8[0] != '\0') {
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
