// Headless ChaosLoaderiOS Mod Folder Bridge for Documents/MarathonRecomp/mods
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
void MarathonIOS_GetActiveModNames(char* outBuf, size_t outBufSize);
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
