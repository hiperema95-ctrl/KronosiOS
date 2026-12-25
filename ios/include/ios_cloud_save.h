#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum MarathonCloudSaveState {
    MARATHON_CLOUD_STATE_NOT_CONFIGURED = 0,
    MARATHON_CLOUD_STATE_SIGNED_OUT     = 1,
    MARATHON_CLOUD_STATE_SIGNING_IN     = 2,
    MARATHON_CLOUD_STATE_IDLE           = 3,
    MARATHON_CLOUD_STATE_SYNCING        = 4,
    MARATHON_CLOUD_STATE_UPLOADING      = 5,
    MARATHON_CLOUD_STATE_DOWNLOADING    = 6,
    MARATHON_CLOUD_STATE_SYNCED         = 7,
    MARATHON_CLOUD_STATE_OFFLINE_QUEUED = 8,
    MARATHON_CLOUD_STATE_CONFLICT       = 9,
    MARATHON_CLOUD_STATE_ERROR          = 10
} MarathonCloudSaveState;

typedef enum MarathonCloudConflictChoice {
    MARATHON_CLOUD_CONFLICT_USE_CLOUD  = 0,
    MARATHON_CLOUD_CONFLICT_KEEP_LOCAL = 1,
    MARATHON_CLOUD_CONFLICT_CANCEL     = 2
} MarathonCloudConflictChoice;

typedef struct MarathonCloudSaveStatusSnapshot {
    int32_t  state;
    bool     clientConfigured;
    bool     signedIn;
    bool     autoSync;
    bool     online;
    bool     pendingOfflineUpload;
    bool     conflictPending;
    bool     cloudAppliedNeedsReload;
    int64_t  lastSyncEpoch;
    int64_t  localMtimeEpoch;
    uint64_t localSizeBytes;
    int64_t  remoteMtimeEpoch;
    uint64_t remoteSizeBytes;
    char     email[128];
    char     remoteDevice[64];
    char     errorCode[64];
} MarathonCloudSaveStatusSnapshot;

// Lifecycle (safe to call from main/boot thread; zero blocking work)
void MarathonIOS_CloudSaveInit(void);
void MarathonIOS_CloudSaveOnAppForeground(void);
void MarathonIOS_CloudSaveSetInstallerMode(bool active);

// Lock-free / non-blocking save write trigger (safe to call from Xbox 360 guest thread!)
void MarathonIOS_CloudSaveNotifyLocalSaveWritten(void);

// Auth & Preferences
bool MarathonIOS_CloudSaveIsClientConfigured(void);
bool MarathonIOS_CloudSaveIsSignedIn(void);
void MarathonIOS_CloudSaveGetAccountEmail(char* outBuf, size_t bufSize);
bool MarathonIOS_CloudSaveGetAutoSyncEnabled(void);
void MarathonIOS_CloudSaveSetAutoSyncEnabled(bool enabled);
void MarathonIOS_CloudSaveSignIn(void);
void MarathonIOS_CloudSaveSignOut(void);

// Sync actions (all run asynchronously on background QOS_CLASS_UTILITY queue)
void MarathonIOS_CloudSaveSyncNow(void);
void MarathonIOS_CloudSaveUploadNow(void);
void MarathonIOS_CloudSaveDownloadNow(void);

// Conflict & reload notifications (polled lock-free/cheaply by native Sonic '06 UI)
bool MarathonIOS_CloudSaveHasPendingConflict(void);
void MarathonIOS_CloudSaveResolveConflict(int32_t choice);
bool MarathonIOS_CloudSaveConsumeReloadNotice(void);
void MarathonIOS_CloudSaveClearReloadNotice(void);
void MarathonIOS_CloudSaveGetStatusSnapshot(MarathonCloudSaveStatusSnapshot* outSnapshot);

#ifdef __cplusplus
}
#endif
