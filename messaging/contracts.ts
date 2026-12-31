import { QUICK_PARK_SCOPES, type QuickParkScope } from '@/features/parking/quick-park';
import type { OperationWarnings } from '@/features/operations/secondary-result';
import type { RawRecoveryExport, StorageStatus } from '@/domain/recovery';
import type { RecoveryBackupPreview } from '@/storage/repository';
import { SettingsPatchSchema, type SettingsPatch } from '@/domain/schemas';
import { ManagerSectionSchema, SettingsPageSchema, type ManagerSection, type SettingsPage } from '@/domain/manager';
import type { SnapshotSummary } from '@/domain/snapshots';
import type { AutoBackupList } from '@/features/backups/auto-backup-service';
import type { AccountResult } from '@/features/account/account-service';
import type { CloudResult, CloudView } from '@/features/account/cloud-backup-service';
import type { ShareResult, ShareView } from '@/features/account/share-service';
import type { SyncResult, SyncView } from '@/features/account/sync-service';
import type { SharedCollectionSummary } from '@/features/account/share-api';
import type {
  LinkShelfBackup,
  ParkingSession,
  Project,
  SavedLink,
  Settings,
} from '@/domain/schemas';
import type {
  ImportBackupPreview,
  ImportBackupResult,
  ImportMode,
} from '@/storage/repository';

export interface GetSettingsMessage { type: 'GET_SETTINGS' }

export type StorageRecoveryMessage =
  | { type: 'GET_STORAGE_STATUS' | 'RECHECK_STORAGE' | 'EXPORT_RECOVERY_DATA' }
  | { type: 'PREVIEW_RECOVERY_BACKUP'; payload: { backup: unknown; rawRevisionToken: string } }
  | { type: 'RESTORE_RECOVERY_BACKUP'; payload: { backup: unknown; rawRevisionToken: string; revisionToken: string; confirmed: boolean } };
type RecoveryFailure = { success: false; error: { message: string } };
export type StorageStatusResponse = { success: true; status: StorageStatus } | RecoveryFailure;
export type ExportRecoveryResponse = { success: true; recovery: RawRecoveryExport } | RecoveryFailure;
export type PreviewRecoveryResponse = { success: true; preview: RecoveryBackupPreview } | RecoveryFailure;
export type RestoreRecoveryResponse = OperationWarnings & ({ success: true; result: ImportBackupResult } | RecoveryFailure);

export function isStorageRecoveryMessage(value: unknown): value is StorageRecoveryMessage {
  if (!value || typeof value !== 'object' || !('type' in value)) return false;
  if (value.type === 'GET_STORAGE_STATUS' || value.type === 'RECHECK_STORAGE' || value.type === 'EXPORT_RECOVERY_DATA') return true;
  if (value.type !== 'PREVIEW_RECOVERY_BACKUP' && value.type !== 'RESTORE_RECOVERY_BACKUP') return false;
  const payload = (value as { payload?: Record<string, unknown> }).payload;
  if (!payload || typeof payload !== 'object' || !('backup' in payload) || typeof payload.rawRevisionToken !== 'string') return false;
  return value.type === 'PREVIEW_RECOVERY_BACKUP' || (typeof payload.revisionToken === 'string' && typeof payload.confirmed === 'boolean');
}

async function sendRecoveryRequest<T>(message: StorageRecoveryMessage): Promise<T> {
  const response: unknown = await browser.runtime.sendMessage(message);
  assertResponse(response);
  return response as T;
}
export const getStorageStatus = (recheck = false) => sendRecoveryRequest<StorageStatusResponse>({ type: recheck ? 'RECHECK_STORAGE' : 'GET_STORAGE_STATUS' });
export const exportRecoveryData = () => sendRecoveryRequest<ExportRecoveryResponse>({ type: 'EXPORT_RECOVERY_DATA' });
export const previewRecoveryBackup = (backup: unknown, rawRevisionToken: string) => sendRecoveryRequest<PreviewRecoveryResponse>({ type: 'PREVIEW_RECOVERY_BACKUP', payload: { backup, rawRevisionToken } });
export const restoreRecoveryBackup = (backup: unknown, rawRevisionToken: string, revisionToken: string, confirmed: boolean) => sendRecoveryRequest<RestoreRecoveryResponse>({ type: 'RESTORE_RECOVERY_BACKUP', payload: { backup, rawRevisionToken, revisionToken, confirmed } });
export type GetSettingsResponse =
  | { success: true; settings: Settings; projects: Project[] }
  | { success: false; error: { message: string } };

export interface UpdateSettingsMessage {
  type: 'UPDATE_SETTINGS';
  payload: Pick<Settings, 'defaultProjectId' | 'includePinnedTabsByDefault' | 'confirmBeforeBulkClose' | 'notificationsEnabled' | 'defaultRestoreBehavior' | 'displayDensity' | 'defaultRestoreMode'>;
}
export interface PatchSettingsMessage {
  type: 'PATCH_SETTINGS';
  payload: SettingsPatch;
}
export type UpdateSettingsResponse = OperationWarnings & (
  | { success: true; settings: Settings }
  | { success: false; error: { message: string } }
);

export interface ExportDataMessage { type: 'EXPORT_DATA' }
export type ExportDataResponse =
  | { success: true; backup: LinkShelfBackup }
  | { success: false; error: { message: string } };

export interface PreviewImportDataMessage {
  type: 'PREVIEW_IMPORT_DATA';
  payload: { backup: unknown; mode: ImportMode };
}
export type PreviewImportDataResponse =
  | { success: true; preview: ImportBackupPreview }
  | { success: false; error: { message: string } };

export interface ImportDataMessage {
  type: 'IMPORT_DATA';
  payload: { backup: unknown; mode: ImportMode; revisionToken: string };
}
export type ImportDataResponse = OperationWarnings & (
  | { success: true; result: ImportBackupResult }
  | { success: false; error: { message: string } }
);

export interface ParkedSessionGroup {
  session: ParkingSession;
  links: SavedLink[];
}

export interface LinkSearchResult {
  link: SavedLink;
  projectName: string;
}

export interface NativeBookmarkResult {
  id: string;
  parentId?: string;
  title: string;
  url: string;
}

export interface BookmarkFolderOption {
  id: string;
  title: string;
  path: string;
}

export interface SearchLinksMessage {
  type: 'SEARCH_LINKS';
  payload: { query: string; page?: SearchPageRequest };
}

export type SearchPageRequest = {
  /** First page only: leave out this project's parked links, which Saved shows by itself. */
  elsewhere?: string;
} | {
  cursor: string;
  category: 'results' | 'bookmarks';
  offset: number;
};

export interface SearchPage {
  cursor: string;
  totalResults: number;
  totalBookmarks: number;
  nextResults?: number;
  nextBookmarks?: number;
}

export type SearchLinksResponse =
  | {
      success: true;
      results: LinkSearchResult[];
      bookmarks: NativeBookmarkResult[];
      page?: SearchPage;
    }
  | { success: false; error: { message: string; code?: 'SEARCH_EXPIRED' | 'INVALID_SEARCH_PAGE' } };

export interface GetBookmarkFoldersMessage {
  type: 'GET_BOOKMARK_FOLDERS';
}

export type GetBookmarkFoldersResponse =
  | { success: true; folders: BookmarkFolderOption[] }
  | { success: false; error: { message: string } };

export interface BookmarkLinkMessage {
  type: 'BOOKMARK_LINK';
  payload: { linkId: string; parentId: string };
}

export type BookmarkLinkResponse = OperationWarnings & (
  | {
      success: true;
      linkId: string;
      bookmark: NativeBookmarkResult;
    }
  | {
      success: false;
      bookmarkCreated: boolean;
      bookmark?: NativeBookmarkResult;
      duplicates?: NativeBookmarkResult[];
      error: {
        code:
          | 'LINK_NOT_FOUND'
          | 'LINK_NOT_PARKED'
          | 'DUPLICATE_BOOKMARK'
          | 'BOOKMARK_RECOVERY_REQUIRED'
          | 'BOOKMARK_CREATE_FAILED'
          | 'STORAGE_FAILED'
          | 'OPERATION_IN_PROGRESS'
          | 'UNEXPECTED_ERROR';
        message: string;
      };
    }
);

export interface OpenBookmarkMessage {
  type: 'OPEN_BOOKMARK';
  payload: { url: string };
}

export type OpenBookmarkResponse =
  | { success: true }
  | { success: false; error: { message: string } };

export type WindowTabStatus = 'eligible' | 'pinned' | 'restricted';

export interface WindowTabCandidate {
  id: number;
  title: string;
  url: string;
  domain: string;
  index: number;
  active: boolean;
  pinned: boolean;
  faviconUrl?: string;
  status: WindowTabStatus;
  reason?: string;
}

export interface GetCurrentWindowTabsMessage {
  type: 'GET_CURRENT_WINDOW_TABS';
}

export type GetCurrentWindowTabsResponse =
  | {
      success: true;
      tabs: WindowTabCandidate[];
    }
  | {
      success: false;
      error: { message: string };
    };

export interface ParkCurrentTabMessage {
  type: 'PARK_CURRENT_TAB';
  payload: {
    tabId: number;
    projectId: string;
    note?: string;
    reminderAt?: string;
    /** What to do when this URL is already parked. Defaults to `park`. */
    duplicates?: 'park' | 'skip';
  };
}

export interface ParkSelectedTabsMessage {
  type: 'PARK_SELECTED_TABS';
  payload: {
    tabIds: number[];
    projectId: string;
    /** A short name for the session. */
    name?: string;
    note?: string;
    reminderAt?: string;
    /** What to do with tabs whose URL is already parked. Defaults to `park`. */
    duplicates?: 'park' | 'skip';
  };
}

export interface GetParkDuplicatesMessage {
  type: 'GET_PARK_DUPLICATES';
  payload: { tabIds: number[] };
}

export type GetParkDuplicatesResponse =
  | { success: true; duplicateTabIds: number[] }
  | { success: false; error: { message: string } };

export type ParkSelectedTabsResponse = OperationWarnings & (
  | {
      success: true;
      saved: true;
      /** Absent when every selected tab was an already-parked duplicate. */
      sessionId?: string;
      linkIds: string[];
      skippedDuplicateTabIds?: number[];
      closedTabIds: number[];
      failedToCloseTabIds: number[];
    }
  | {
      success: false;
      saved: false;
      closedTabIds: [];
      error: {
        code:
          | 'INVALID_SELECTION'
          | 'OPERATION_IN_PROGRESS'
          | 'TAB_NOT_FOUND'
          | 'TAB_NOT_ELIGIBLE'
          | 'TABS_MOVED'
          | 'STORAGE_FAILED'
          | 'UNEXPECTED_ERROR';
        message: string;
      };
    }
);

export interface GetParkedLinksMessage {
  type: 'GET_PARKED_LINKS';
  payload?: {
    projectId?: string;
  };
}

export interface GetParkedSessionGroupsMessage {
  type: 'GET_PARKED_SESSION_GROUPS';
  payload?: { projectId?: string };
}

export type GetParkedSessionGroupsResponse =
  | { success: true; groups: ParkedSessionGroup[] }
  | { success: false; error: { message: string } };

export interface GetArchivedLinksMessage {
  type: 'GET_ARCHIVED_LINKS';
  payload?: { projectId?: string };
}

export type GetArchivedLinksResponse =
  | { success: true; links: SavedLink[] }
  | { success: false; error: { message: string } };

export interface GetDueReminderLinksMessage {
  type: 'GET_DUE_REMINDER_LINKS';
}

export type GetDueReminderLinksResponse = OperationWarnings & (
  | {
      success: true;
      links: SavedLink[];
    }
  | {
      success: false;
      error: {
        message: string;
      };
    }
);

export type GetParkedLinksResponse =
  | {
      success: true;
      links: SavedLink[];
    }
  | {
      success: false;
      error: {
        message: string;
      };
    };

export interface GetProjectsMessage {
  type: 'GET_PROJECTS';
}

export type GetProjectsResponse =
  | {
      success: true;
      projects: Project[];
    }
  | {
      success: false;
      error: {
        message: string;
      };
    };

export interface CreateProjectMessage {
  type: 'CREATE_PROJECT';
  payload: {
    name: string;
  };
}

export type CreateProjectResponse =
  | {
      success: true;
      project: Project;
    }
  | {
      success: false;
      error: {
        code: 'INVALID_NAME' | 'DUPLICATE_NAME' | 'UNEXPECTED_ERROR';
        message: string;
      };
    };

export interface RenameProjectMessage {
  type: 'RENAME_PROJECT';
  payload: {
    projectId: string;
    name: string;
  };
}

export type RenameProjectResponse =
  | {
      success: true;
      project: Project;
    }
  | {
      success: false;
      error: {
        code:
          | 'INVALID_NAME'
          | 'DUPLICATE_NAME'
          | 'PROJECT_NOT_FOUND'
          | 'INBOX_PROTECTED'
          | 'UNEXPECTED_ERROR';
        message: string;
      };
    };

export interface DeleteProjectMessage {
  type: 'DELETE_PROJECT';
  payload: {
    projectId: string;
  };
}

export type DeleteProjectResponse =
  | {
      success: true;
      deletedProjectId: string;
      inboxProjectId: string;
      movedLinks: number;
      movedSessions: number;
    }
  | {
      success: false;
      error: {
        code:
          | 'PROJECT_NOT_FOUND'
          | 'INBOX_PROTECTED'
          | 'UNEXPECTED_ERROR';
        message: string;
      };
    };

export interface RestoreLinkMessage {
  type: 'RESTORE_LINK';
  payload: {
    linkId: string;
    behavior?: 'restore-and-remove';
    undoable?: true;
  };
}

export interface ArchiveLinkMessage {
  type: 'ARCHIVE_LINK';
  payload: { linkId: string };
}

export interface UnarchiveLinkMessage {
  type: 'UNARCHIVE_LINK';
  payload: { linkId: string };
}

export interface RemoveLinkMessage {
  type: 'REMOVE_LINK';
  payload: { linkId: string };
}

export interface UndoParkedLinkMessage {
  type: 'UNDO_PARKED_LINK';
  payload: { linkId: string; projectId: string; sessionId: string; updatedAt: string; status: 'restored' | 'removed' };
}

export interface MoveLinkMessage {
  type: 'MOVE_LINK';
  payload: { linkId: string; projectId: string };
}

export interface SetLinkTagsMessage {
  type: 'SET_LINK_TAGS';
  payload: { linkId: string; tags: string[] };
}

export type SetLinkTagsResponse =
  | { success: true; link: SavedLink }
  | {
      success: false;
      error: {
        code: 'LINK_NOT_FOUND' | 'INVALID_STATE' | 'INVALID_TAGS' | 'OPERATION_IN_PROGRESS' | 'UNEXPECTED_ERROR';
        message: string;
      };
    };

export interface RenameSessionMessage {
  type: 'RENAME_SESSION';
  /** null clears the name. */
  payload: { sessionId: string; name: string | null };
}

export type RenameSessionResponse =
  | { success: true; session: ParkingSession }
  | {
      success: false;
      error: {
        code: 'SESSION_NOT_FOUND' | 'INVALID_NAME' | 'OPERATION_IN_PROGRESS' | 'UNEXPECTED_ERROR';
        message: string;
      };
    };

export interface SetLinkReminderMessage {
  type: 'SET_LINK_REMINDER';
  /** null clears the reminder. */
  payload: { linkId: string; reminderAt: string | null };
}

export type SetLinkReminderResponse = OperationWarnings & (
  | { success: true; link: SavedLink }
  | {
      success: false;
      error: {
        code: 'LINK_NOT_FOUND' | 'INVALID_STATE' | 'INVALID_REMINDER' | 'OPERATION_IN_PROGRESS' | 'UNEXPECTED_ERROR';
        message: string;
      };
    }
);

export interface GetTagsMessage {
  type: 'GET_TAGS';
}

export type GetTagsResponse =
  | { success: true; tags: Array<{ tag: string; count: number }> }
  | { success: false; error: { message: string } };

export type LinkLifecycleResponse = OperationWarnings & (
  | { success: true; link: SavedLink }
  | {
      success: false;
      error: {
        code: 'LINK_NOT_FOUND' | 'PROJECT_NOT_FOUND' | 'INVALID_STATE' | 'OPERATION_IN_PROGRESS' | 'UNEXPECTED_ERROR';
        message: string;
      };
    }
);

export interface RestoreSessionMessage {
  type: 'RESTORE_SESSION';
  /** `newWindow` opens the session in a window of its own whatever the setting says. */
  payload: { sessionId: string; newWindow?: boolean };
}

export type RestoreMode = 'normal' | 'unloaded';

export interface RestoreProgress {
  openedLinkIds: string[];
  restoredLinkIds: string[];
  failedLinkIds: string[];
  discardedLinkIds: string[];
  fallbackLinkIds: string[];
}

export interface RestoreProjectMessage {
  type: 'RESTORE_PROJECT';
  payload: { projectId: string; mode: RestoreMode };
}

export type RestoreProjectResponse = OperationWarnings & (
  | {
      success: true;
      projectId: string;
      openedLinkIds: string[];
      restoredLinkIds: string[];
      failedLinkIds: string[];
      discardedLinkIds: string[];
      fallbackLinkIds: string[];
      complete: boolean;
    }
  | {
      success: false;
      opened: boolean;
      progress?: RestoreProgress;
      error: {
        code:
          | 'PROJECT_EMPTY'
          | 'TAB_OPEN_FAILED'
          | 'STORAGE_FAILED'
          | 'OPERATION_IN_PROGRESS'
          | 'UNEXPECTED_ERROR';
        message: string;
      };
    }
);

export type RestoreSessionResponse = OperationWarnings & (
  | {
      success: true;
      sessionId: string;
      openedLinkIds: string[];
      restoredLinkIds: string[];
      failedLinkIds: string[];
      discardedLinkIds: string[];
      fallbackLinkIds: string[];
      complete: boolean;
    }
  | {
      success: false;
      opened: boolean;
      progress?: RestoreProgress;
      error: {
        code:
          | 'SESSION_EMPTY'
          | 'TAB_OPEN_FAILED'
          | 'STORAGE_FAILED'
          | 'OPERATION_IN_PROGRESS'
          | 'UNEXPECTED_ERROR';
        message: string;
      };
    }
);

export type RestoreLinkResponse = OperationWarnings & (
  | {
      success: true;
      linkId: string;
      opened: true;
      restored: boolean;
      restoredAt?: string;
    }
  | {
      success: false;
      opened: boolean;
      error: {
        code:
          | 'LINK_NOT_FOUND'
          | 'LINK_NOT_PARKED'
          | 'TAB_OPEN_FAILED'
          | 'STORAGE_FAILED'
          | 'OPERATION_IN_PROGRESS'
          | 'UNEXPECTED_ERROR';
        message: string;
      };
    }
);

export type ParkCurrentTabResponse = OperationWarnings & (
  | {
      success: true;
      saved: true;
      closed: true;
      /** Absent when the tab was an already-parked duplicate and was only closed. */
      linkId?: string;
      sessionId?: string;
      skippedDuplicate?: true;
    }
  | {
      success: false;
      saved: boolean;
      closed: false;
      linkId?: string;
      sessionId?: string;
      error: {
        code:
          | 'TAB_NOT_FOUND'
          | 'TAB_NOT_ELIGIBLE'
          | 'STORAGE_FAILED'
          | 'TAB_CLOSE_FAILED'
          | 'TAB_CHANGED'
          | 'OPERATION_IN_PROGRESS'
          | 'UNEXPECTED_ERROR';
        message: string;
      };
    }
);

export function isParkCurrentTabMessage(
  message: unknown,
): message is ParkCurrentTabMessage {
  if (typeof message !== 'object' || message === null) {
    return false;
  }

  const candidate = message as Partial<ParkCurrentTabMessage>;

  return (
    candidate.type === 'PARK_CURRENT_TAB' &&
    typeof candidate.payload?.tabId === 'number' &&
    typeof candidate.payload.projectId === 'string' &&
    candidate.payload.projectId.length > 0 &&
    (candidate.payload.note === undefined ||
      typeof candidate.payload.note === 'string') &&
    (candidate.payload.reminderAt === undefined ||
      typeof candidate.payload.reminderAt === 'string') &&
    (candidate.payload.duplicates === undefined ||
      candidate.payload.duplicates === 'park' || candidate.payload.duplicates === 'skip')
  );
}

export function isSearchLinksMessage(
  message: unknown,
): message is SearchLinksMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<SearchLinksMessage>;
  return (
    candidate.type === 'SEARCH_LINKS' &&
    typeof candidate.payload?.query === 'string'
  );
}

export function isGetSettingsMessage(message: unknown): message is GetSettingsMessage {
  return typeof message === 'object' && message !== null &&
    (message as Partial<GetSettingsMessage>).type === 'GET_SETTINGS';
}

export function isUpdateSettingsMessage(message: unknown): message is UpdateSettingsMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<UpdateSettingsMessage>;
  const payload = candidate.payload;
  return candidate.type === 'UPDATE_SETTINGS' && !!payload &&
    typeof payload.defaultProjectId === 'string' &&
    typeof payload.includePinnedTabsByDefault === 'boolean' &&
    typeof payload.confirmBeforeBulkClose === 'boolean' &&
    typeof payload.notificationsEnabled === 'boolean' &&
    (payload.defaultRestoreBehavior === 'restore-and-remove' || payload.defaultRestoreBehavior === 'open-copy') &&
    (payload.displayDensity === 'comfortable' || payload.displayDensity === 'compact') &&
    (payload.defaultRestoreMode === 'normal' || payload.defaultRestoreMode === 'unloaded');
}

export function isPatchSettingsMessage(message: unknown): message is PatchSettingsMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<PatchSettingsMessage>;
  return candidate.type === 'PATCH_SETTINGS' && SettingsPatchSchema.safeParse(candidate.payload).success;
}

export function isExportDataMessage(message: unknown): message is ExportDataMessage {
  return typeof message === 'object' && message !== null &&
    (message as Partial<ExportDataMessage>).type === 'EXPORT_DATA';
}

export function isPreviewImportDataMessage(
  message: unknown,
): message is PreviewImportDataMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<PreviewImportDataMessage>;
  return candidate.type === 'PREVIEW_IMPORT_DATA' && !!candidate.payload &&
    'backup' in candidate.payload &&
    (candidate.payload.mode === 'merge' || candidate.payload.mode === 'replace');
}

export function isImportDataMessage(message: unknown): message is ImportDataMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<ImportDataMessage>;
  return candidate.type === 'IMPORT_DATA' && !!candidate.payload &&
    'backup' in candidate.payload &&
    (candidate.payload.mode === 'merge' || candidate.payload.mode === 'replace') &&
    typeof candidate.payload.revisionToken === 'string' &&
    candidate.payload.revisionToken.length > 0;
}

export function isGetBookmarkFoldersMessage(
  message: unknown,
): message is GetBookmarkFoldersMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as Partial<GetBookmarkFoldersMessage>).type ===
      'GET_BOOKMARK_FOLDERS'
  );
}

export function isBookmarkLinkMessage(
  message: unknown,
): message is BookmarkLinkMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<BookmarkLinkMessage>;
  return (
    candidate.type === 'BOOKMARK_LINK' &&
    typeof candidate.payload?.linkId === 'string' &&
    candidate.payload.linkId.length > 0 &&
    typeof candidate.payload.parentId === 'string' &&
    candidate.payload.parentId.length > 0
  );
}

export function isOpenBookmarkMessage(
  message: unknown,
): message is OpenBookmarkMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<OpenBookmarkMessage>;
  return (
    candidate.type === 'OPEN_BOOKMARK' &&
    typeof candidate.payload?.url === 'string' &&
    candidate.payload.url.length > 0
  );
}

export function isParkSelectedTabsMessage(
  message: unknown,
): message is ParkSelectedTabsMessage {
  if (typeof message !== 'object' || message === null) {
    return false;
  }

  const candidate = message as Partial<ParkSelectedTabsMessage>;
  const tabIds = candidate.payload?.tabIds;

  return (
    candidate.type === 'PARK_SELECTED_TABS' &&
    Array.isArray(tabIds) &&
    tabIds.length > 0 &&
    tabIds.every((tabId) => Number.isInteger(tabId) && tabId >= 0) &&
    new Set(tabIds).size === tabIds.length &&
    typeof candidate.payload?.projectId === 'string' &&
    candidate.payload.projectId.length > 0 &&
    (candidate.payload.name === undefined || typeof candidate.payload.name === 'string') &&
    (candidate.payload.note === undefined ||
      typeof candidate.payload.note === 'string') &&
    (candidate.payload.reminderAt === undefined ||
      typeof candidate.payload.reminderAt === 'string') &&
    (candidate.payload.duplicates === undefined ||
      candidate.payload.duplicates === 'park' || candidate.payload.duplicates === 'skip')
  );
}

export function isGetParkDuplicatesMessage(message: unknown): message is GetParkDuplicatesMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<GetParkDuplicatesMessage>;
  const tabIds = candidate.payload?.tabIds;
  return candidate.type === 'GET_PARK_DUPLICATES' && Array.isArray(tabIds) && tabIds.length > 0 &&
    tabIds.every((tabId) => Number.isInteger(tabId) && tabId >= 0) && new Set(tabIds).size === tabIds.length;
}

export function isGetCurrentWindowTabsMessage(
  message: unknown,
): message is GetCurrentWindowTabsMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as Partial<GetCurrentWindowTabsMessage>).type ===
      'GET_CURRENT_WINDOW_TABS'
  );
}

export function isGetParkedLinksMessage(
  message: unknown,
): message is GetParkedLinksMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as Partial<GetParkedLinksMessage>).type === 'GET_PARKED_LINKS'
  );
}

export function isGetParkedSessionGroupsMessage(
  message: unknown,
): message is GetParkedSessionGroupsMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as Partial<GetParkedSessionGroupsMessage>).type ===
      'GET_PARKED_SESSION_GROUPS'
  );
}

export function isGetArchivedLinksMessage(
  message: unknown,
): message is GetArchivedLinksMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as Partial<GetArchivedLinksMessage>).type === 'GET_ARCHIVED_LINKS'
  );
}

export function isGetDueReminderLinksMessage(
  message: unknown,
): message is GetDueReminderLinksMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as Partial<GetDueReminderLinksMessage>).type ===
      'GET_DUE_REMINDER_LINKS'
  );
}

export function isGetProjectsMessage(message: unknown): message is GetProjectsMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as Partial<GetProjectsMessage>).type === 'GET_PROJECTS'
  );
}

export function isCreateProjectMessage(
  message: unknown,
): message is CreateProjectMessage {
  if (typeof message !== 'object' || message === null) {
    return false;
  }

  const candidate = message as Partial<CreateProjectMessage>;

  return (
    candidate.type === 'CREATE_PROJECT' &&
    typeof candidate.payload?.name === 'string'
  );
}

export function isRenameProjectMessage(
  message: unknown,
): message is RenameProjectMessage {
  if (typeof message !== 'object' || message === null) {
    return false;
  }

  const candidate = message as Partial<RenameProjectMessage>;

  return (
    candidate.type === 'RENAME_PROJECT' &&
    typeof candidate.payload?.projectId === 'string' &&
    candidate.payload.projectId.length > 0 &&
    typeof candidate.payload.name === 'string'
  );
}

export function isDeleteProjectMessage(
  message: unknown,
): message is DeleteProjectMessage {
  if (typeof message !== 'object' || message === null) {
    return false;
  }

  const candidate = message as Partial<DeleteProjectMessage>;

  return (
    candidate.type === 'DELETE_PROJECT' &&
    typeof candidate.payload?.projectId === 'string' &&
    candidate.payload.projectId.length > 0
  );
}

export function isRestoreLinkMessage(
  message: unknown,
): message is RestoreLinkMessage {
  if (typeof message !== 'object' || message === null) {
    return false;
  }

  const candidate = message as Partial<RestoreLinkMessage>;

  return (
    candidate.type === 'RESTORE_LINK' &&
    typeof candidate.payload?.linkId === 'string' &&
    candidate.payload.linkId.length > 0 &&
    (candidate.payload.behavior === undefined || candidate.payload.behavior === 'restore-and-remove') &&
    (candidate.payload.undoable === undefined || candidate.payload.undoable === true)
  );
}

function isLinkLifecycleMessage<T extends string>(
  message: unknown,
  type: T,
): message is { type: T; payload: { linkId: string } } {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as { type?: unknown; payload?: { linkId?: unknown } };
  return (
    candidate.type === type &&
    typeof candidate.payload?.linkId === 'string' &&
    candidate.payload.linkId.length > 0
  );
}

export function isArchiveLinkMessage(message: unknown): message is ArchiveLinkMessage {
  return isLinkLifecycleMessage(message, 'ARCHIVE_LINK');
}

export function isUnarchiveLinkMessage(message: unknown): message is UnarchiveLinkMessage {
  return isLinkLifecycleMessage(message, 'UNARCHIVE_LINK');
}

export function isRemoveLinkMessage(message: unknown): message is RemoveLinkMessage {
  return isLinkLifecycleMessage(message, 'REMOVE_LINK');
}

export function isUndoParkedLinkMessage(message: unknown): message is UndoParkedLinkMessage {
  if (!isLinkLifecycleMessage(message, 'UNDO_PARKED_LINK')) return false;
  const { payload } = message as UndoParkedLinkMessage;
  return typeof payload.projectId === 'string' && payload.projectId.length > 0 &&
    typeof payload.sessionId === 'string' && payload.sessionId.length > 0 &&
    typeof payload.updatedAt === 'string' &&
    (payload.status === 'restored' || payload.status === 'removed');
}

export function isMoveLinkMessage(message: unknown): message is MoveLinkMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<MoveLinkMessage>;
  return candidate.type === 'MOVE_LINK' &&
    typeof candidate.payload?.linkId === 'string' && candidate.payload.linkId.length > 0 &&
    typeof candidate.payload.projectId === 'string' && candidate.payload.projectId.length > 0;
}

export function isSetLinkTagsMessage(message: unknown): message is SetLinkTagsMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<SetLinkTagsMessage>;
  return candidate.type === 'SET_LINK_TAGS' &&
    typeof candidate.payload?.linkId === 'string' && candidate.payload.linkId.length > 0 &&
    Array.isArray(candidate.payload.tags);
}

export function isRenameSessionMessage(message: unknown): message is RenameSessionMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<RenameSessionMessage>;
  return candidate.type === 'RENAME_SESSION' &&
    typeof candidate.payload?.sessionId === 'string' && candidate.payload.sessionId.length > 0 &&
    (candidate.payload.name === null || typeof candidate.payload.name === 'string');
}

export function isSetLinkReminderMessage(message: unknown): message is SetLinkReminderMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<SetLinkReminderMessage>;
  return candidate.type === 'SET_LINK_REMINDER' &&
    typeof candidate.payload?.linkId === 'string' && candidate.payload.linkId.length > 0 &&
    (candidate.payload.reminderAt === null || typeof candidate.payload.reminderAt === 'string');
}

export function isGetTagsMessage(message: unknown): message is GetTagsMessage {
  return typeof message === 'object' && message !== null && (message as Partial<GetTagsMessage>).type === 'GET_TAGS';
}

export function isRestoreSessionMessage(
  message: unknown,
): message is RestoreSessionMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<RestoreSessionMessage>;
  return (
    candidate.type === 'RESTORE_SESSION' &&
    typeof candidate.payload?.sessionId === 'string' &&
    candidate.payload.sessionId.length > 0 &&
    (candidate.payload.newWindow === undefined || typeof candidate.payload.newWindow === 'boolean')
  );
}

export function isRestoreProjectMessage(
  message: unknown,
): message is RestoreProjectMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Partial<RestoreProjectMessage>;
  return (
    candidate.type === 'RESTORE_PROJECT' &&
    typeof candidate.payload?.projectId === 'string' &&
    candidate.payload.projectId.length > 0 &&
    (candidate.payload.mode === 'normal' || candidate.payload.mode === 'unloaded')
  );
}

function assertResponse(value: unknown): asserts value is { success: boolean } {
  if (typeof value !== 'object' || value === null || !('success' in value)) {
    throw new Error(
      'LinkShelf was updated. Reload it from chrome://extensions and try again.',
    );
  }
}

export async function getSettings(): Promise<GetSettingsResponse> {
  const response = (await browser.runtime.sendMessage({
    type: 'GET_SETTINGS',
  } satisfies GetSettingsMessage)) as unknown;
  assertResponse(response);
  return response as GetSettingsResponse;
}

export async function updateSettings(
  settings: UpdateSettingsMessage['payload'],
): Promise<UpdateSettingsResponse> {
  const response = (await browser.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    payload: settings,
  } satisfies UpdateSettingsMessage)) as unknown;
  assertResponse(response);
  return response as UpdateSettingsResponse;
}

export async function patchSettings(patch: SettingsPatch): Promise<UpdateSettingsResponse> {
  const response = await browser.runtime.sendMessage({ type: 'PATCH_SETTINGS', payload: patch } satisfies PatchSettingsMessage);
  assertResponse(response);
  return response as UpdateSettingsResponse;
}

export async function exportData(): Promise<ExportDataResponse> {
  const response = (await browser.runtime.sendMessage({
    type: 'EXPORT_DATA',
  } satisfies ExportDataMessage)) as unknown;
  assertResponse(response);
  return response as ExportDataResponse;
}

export async function previewImportData(
  backup: unknown,
  mode: ImportMode,
): Promise<PreviewImportDataResponse> {
  const response = (await browser.runtime.sendMessage({
    type: 'PREVIEW_IMPORT_DATA',
    payload: { backup, mode },
  } satisfies PreviewImportDataMessage)) as unknown;
  assertResponse(response);
  return response as PreviewImportDataResponse;
}

export async function importData(
  backup: unknown,
  mode: ImportMode,
  revisionToken: string,
): Promise<ImportDataResponse> {
  const response = (await browser.runtime.sendMessage({
    type: 'IMPORT_DATA',
    payload: { backup, mode, revisionToken },
  } satisfies ImportDataMessage)) as unknown;
  assertResponse(response);
  return response as ImportDataResponse;
}

export async function parkCurrentTab(
  tabId: number,
  options: {
    projectId: string;
    note?: string;
    reminderAt?: string;
    duplicates?: 'park' | 'skip';
  },
): Promise<ParkCurrentTabResponse> {
  const message: ParkCurrentTabMessage = {
    type: 'PARK_CURRENT_TAB',
    payload: { tabId, ...options },
  };

  const response = (await browser.runtime.sendMessage(message)) as unknown;

  assertResponse(response);

  return response as ParkCurrentTabResponse;
}

export async function searchLinks(query: string, page?: SearchPageRequest): Promise<SearchLinksResponse> {
  const message: SearchLinksMessage = {
    type: 'SEARCH_LINKS',
    payload: { query, ...(page && { page }) },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as SearchLinksResponse;
}

export async function getBookmarkFolders(): Promise<GetBookmarkFoldersResponse> {
  const response = (await browser.runtime.sendMessage({
    type: 'GET_BOOKMARK_FOLDERS',
  } satisfies GetBookmarkFoldersMessage)) as unknown;
  assertResponse(response);
  return response as GetBookmarkFoldersResponse;
}

export async function bookmarkLink(
  linkId: string,
  parentId: string,
): Promise<BookmarkLinkResponse> {
  const message: BookmarkLinkMessage = {
    type: 'BOOKMARK_LINK',
    payload: { linkId, parentId },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as BookmarkLinkResponse;
}

export async function openBookmark(url: string): Promise<OpenBookmarkResponse> {
  const message: OpenBookmarkMessage = {
    type: 'OPEN_BOOKMARK',
    payload: { url },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as OpenBookmarkResponse;
}

export async function parkSelectedTabs(
  tabIds: number[],
  options: {
    projectId: string;
    name?: string;
    note?: string;
    reminderAt?: string;
    duplicates?: 'park' | 'skip';
  },
): Promise<ParkSelectedTabsResponse> {
  const message: ParkSelectedTabsMessage = {
    type: 'PARK_SELECTED_TABS',
    payload: { tabIds, ...options },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;

  assertResponse(response);

  return response as ParkSelectedTabsResponse;
}

export async function getCurrentWindowTabs(): Promise<GetCurrentWindowTabsResponse> {
  const message: GetCurrentWindowTabsMessage = {
    type: 'GET_CURRENT_WINDOW_TABS',
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;

  assertResponse(response);

  return response as GetCurrentWindowTabsResponse;
}

export async function getParkedLinks(
  projectId?: string,
): Promise<GetParkedLinksResponse> {
  const message: GetParkedLinksMessage = {
    type: 'GET_PARKED_LINKS',
    payload: { projectId },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;

  assertResponse(response);

  return response as GetParkedLinksResponse;
}

export async function getParkedSessionGroups(
  projectId?: string,
): Promise<GetParkedSessionGroupsResponse> {
  const message: GetParkedSessionGroupsMessage = {
    type: 'GET_PARKED_SESSION_GROUPS',
    payload: { projectId },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as GetParkedSessionGroupsResponse;
}

export async function getArchivedLinks(
  projectId?: string,
): Promise<GetArchivedLinksResponse> {
  const message: GetArchivedLinksMessage = {
    type: 'GET_ARCHIVED_LINKS',
    payload: { projectId },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as GetArchivedLinksResponse;
}

export async function getDueReminderLinks(): Promise<GetDueReminderLinksResponse> {
  const message: GetDueReminderLinksMessage = {
    type: 'GET_DUE_REMINDER_LINKS',
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;

  assertResponse(response);

  return response as GetDueReminderLinksResponse;
}

export async function getProjects(): Promise<GetProjectsResponse> {
  const message: GetProjectsMessage = { type: 'GET_PROJECTS' };
  const response = (await browser.runtime.sendMessage(message)) as unknown;

  assertResponse(response);

  return response as GetProjectsResponse;
}

export async function createProject(
  name: string,
): Promise<CreateProjectResponse> {
  const message: CreateProjectMessage = {
    type: 'CREATE_PROJECT',
    payload: { name },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;

  assertResponse(response);

  return response as CreateProjectResponse;
}

export async function renameProject(
  projectId: string,
  name: string,
): Promise<RenameProjectResponse> {
  const message: RenameProjectMessage = {
    type: 'RENAME_PROJECT',
    payload: { projectId, name },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;

  assertResponse(response);

  return response as RenameProjectResponse;
}

export async function deleteProject(
  projectId: string,
): Promise<DeleteProjectResponse> {
  const message: DeleteProjectMessage = {
    type: 'DELETE_PROJECT',
    payload: { projectId },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;

  assertResponse(response);

  return response as DeleteProjectResponse;
}

export async function restoreLink(
  linkId: string,
  options: Omit<RestoreLinkMessage['payload'], 'linkId'> = {},
): Promise<RestoreLinkResponse> {
  const message: RestoreLinkMessage = {
    type: 'RESTORE_LINK',
    payload: { linkId, ...options },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;

  assertResponse(response);

  return response as RestoreLinkResponse;
}

async function sendLifecycleMessage(
  message: ArchiveLinkMessage | UnarchiveLinkMessage | RemoveLinkMessage | UndoParkedLinkMessage,
): Promise<LinkLifecycleResponse> {
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as LinkLifecycleResponse;
}

export function archiveLink(linkId: string): Promise<LinkLifecycleResponse> {
  return sendLifecycleMessage({ type: 'ARCHIVE_LINK', payload: { linkId } });
}

export function unarchiveLink(linkId: string): Promise<LinkLifecycleResponse> {
  return sendLifecycleMessage({ type: 'UNARCHIVE_LINK', payload: { linkId } });
}

export function removeLink(linkId: string): Promise<LinkLifecycleResponse> {
  return sendLifecycleMessage({ type: 'REMOVE_LINK', payload: { linkId } });
}

export function undoParkedLink(payload: UndoParkedLinkMessage['payload']): Promise<LinkLifecycleResponse> {
  return sendLifecycleMessage({ type: 'UNDO_PARKED_LINK', payload });
}

export async function moveLink(linkId: string, projectId: string): Promise<LinkLifecycleResponse> {
  const response = (await browser.runtime.sendMessage({
    type: 'MOVE_LINK',
    payload: { linkId, projectId },
  } satisfies MoveLinkMessage)) as unknown;
  assertResponse(response);
  return response as LinkLifecycleResponse;
}

export async function setLinkReminder(linkId: string, reminderAt: string | null): Promise<SetLinkReminderResponse> {
  const response = (await browser.runtime.sendMessage({
    type: 'SET_LINK_REMINDER',
    payload: { linkId, reminderAt },
  } satisfies SetLinkReminderMessage)) as unknown;
  assertResponse(response);
  return response as SetLinkReminderResponse;
}

export async function setLinkTags(linkId: string, tags: string[]): Promise<SetLinkTagsResponse> {
  const response = (await browser.runtime.sendMessage({
    type: 'SET_LINK_TAGS',
    payload: { linkId, tags },
  } satisfies SetLinkTagsMessage)) as unknown;
  assertResponse(response);
  return response as SetLinkTagsResponse;
}

export async function renameSession(sessionId: string, name: string | null): Promise<RenameSessionResponse> {
  const response = (await browser.runtime.sendMessage({
    type: 'RENAME_SESSION',
    payload: { sessionId, name },
  } satisfies RenameSessionMessage)) as unknown;
  assertResponse(response);
  return response as RenameSessionResponse;
}

export async function getParkDuplicates(tabIds: number[]): Promise<GetParkDuplicatesResponse> {
  const response = (await browser.runtime.sendMessage({ type: 'GET_PARK_DUPLICATES', payload: { tabIds } } satisfies GetParkDuplicatesMessage)) as unknown;
  assertResponse(response);
  return response as GetParkDuplicatesResponse;
}

export async function getTags(): Promise<GetTagsResponse> {
  const response = (await browser.runtime.sendMessage({ type: 'GET_TAGS' } satisfies GetTagsMessage)) as unknown;
  assertResponse(response);
  return response as GetTagsResponse;
}

export async function restoreSession(
  sessionId: string,
  options: { newWindow?: boolean } = {},
): Promise<RestoreSessionResponse> {
  const message: RestoreSessionMessage = {
    type: 'RESTORE_SESSION',
    payload: { sessionId, ...(options.newWindow ? { newWindow: true } : {}) },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as RestoreSessionResponse;
}

export async function restoreProject(
  projectId: string,
  mode: RestoreMode,
): Promise<RestoreProjectResponse> {
  const message: RestoreProjectMessage = {
    type: 'RESTORE_PROJECT',
    payload: { projectId, mode },
  };
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as RestoreProjectResponse;
}

export type SnapshotListResponse =
  | { success: true; enabled: boolean; snapshots: SnapshotSummary[] }
  | { success: false; error: { message: string } };

export interface GetSnapshotsMessage { type: 'GET_SNAPSHOTS' }
export interface SetSnapshotsEnabledMessage { type: 'SET_SNAPSHOTS_ENABLED'; payload: { enabled: boolean } }
export interface DeleteSnapshotsMessage { type: 'DELETE_SNAPSHOTS' }
export interface RestoreSnapshotMessage { type: 'RESTORE_SNAPSHOT'; payload: { snapshotId: string } }

export type RestoreSnapshotResponse =
  | { success: true; opened: number; failed: number; total: number }
  | {
      success: false;
      opened: number;
      error: { code: 'SNAPSHOT_NOT_FOUND' | 'TAB_OPEN_FAILED' | 'OPERATION_IN_PROGRESS' | 'UNEXPECTED_ERROR'; message: string };
    };

export function isGetSnapshotsMessage(message: unknown): message is GetSnapshotsMessage {
  return typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'GET_SNAPSHOTS';
}

export function isSetSnapshotsEnabledMessage(message: unknown): message is SetSnapshotsEnabledMessage {
  const candidate = message as Partial<SetSnapshotsEnabledMessage> | null;
  return typeof candidate === 'object' && candidate !== null && candidate.type === 'SET_SNAPSHOTS_ENABLED' &&
    typeof candidate.payload?.enabled === 'boolean';
}

export function isDeleteSnapshotsMessage(message: unknown): message is DeleteSnapshotsMessage {
  return typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'DELETE_SNAPSHOTS';
}

export function isRestoreSnapshotMessage(message: unknown): message is RestoreSnapshotMessage {
  const candidate = message as Partial<RestoreSnapshotMessage> | null;
  return typeof candidate === 'object' && candidate !== null && candidate.type === 'RESTORE_SNAPSHOT' &&
    typeof candidate.payload?.snapshotId === 'string' && candidate.payload.snapshotId.length > 0;
}

async function sendSnapshotMessage<T>(message: unknown): Promise<T> {
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as T;
}

export const getSnapshots = () => sendSnapshotMessage<SnapshotListResponse>({ type: 'GET_SNAPSHOTS' } satisfies GetSnapshotsMessage);
export const setSnapshotsEnabled = (enabled: boolean) =>
  sendSnapshotMessage<SnapshotListResponse>({ type: 'SET_SNAPSHOTS_ENABLED', payload: { enabled } } satisfies SetSnapshotsEnabledMessage);
export const deleteSnapshots = () => sendSnapshotMessage<SnapshotListResponse>({ type: 'DELETE_SNAPSHOTS' } satisfies DeleteSnapshotsMessage);
export const restoreSnapshot = (snapshotId: string) =>
  sendSnapshotMessage<RestoreSnapshotResponse>({ type: 'RESTORE_SNAPSHOT', payload: { snapshotId } } satisfies RestoreSnapshotMessage);

export type TrashAction = 'list' | 'restore' | 'delete' | 'empty';
export interface TrashMessage { type: 'TRASH'; payload: { action: TrashAction; linkId?: string } }
export type TrashResponse =
  | { success: true; links: SavedLink[]; retentionDays: number; affected: number }
  | { success: false; error: { message: string } };

export function isTrashMessage(message: unknown): message is TrashMessage {
  const candidate = message as Partial<TrashMessage> | null;
  if (typeof candidate !== 'object' || candidate === null || candidate.type !== 'TRASH') return false;
  const payload = candidate.payload;
  if (typeof payload !== 'object' || payload === null) return false;
  if (!['list', 'restore', 'delete', 'empty'].includes(payload.action as string)) return false;
  const needsLink = payload.action === 'restore' || payload.action === 'delete';
  return needsLink ? typeof payload.linkId === 'string' && payload.linkId.length > 0 : payload.linkId === undefined;
}

async function sendTrashMessage(action: TrashAction, linkId?: string): Promise<TrashResponse> {
  const message: TrashMessage = { type: 'TRASH', payload: linkId === undefined ? { action } : { action, linkId } };
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as TrashResponse;
}

export const getTrash = () => sendTrashMessage('list');
export const restoreFromTrash = (linkId: string) => sendTrashMessage('restore', linkId);
export const deleteFromTrash = (linkId: string) => sendTrashMessage('delete', linkId);
export const emptyTrash = () => sendTrashMessage('empty');

export type AutoBackupAction = 'list' | 'enable' | 'disable' | 'delete' | 'get';
export interface AutoBackupMessage { type: 'AUTO_BACKUP'; payload: { action: AutoBackupAction; id?: string } }
export type AutoBackupResponse =
  | ({ success: true; backup?: LinkShelfBackup } & AutoBackupList)
  | { success: false; error: { message: string } };

export function isAutoBackupMessage(message: unknown): message is AutoBackupMessage {
  const candidate = message as Partial<AutoBackupMessage> | null;
  if (typeof candidate !== 'object' || candidate === null || candidate.type !== 'AUTO_BACKUP') return false;
  const payload = candidate.payload;
  if (typeof payload !== 'object' || payload === null) return false;
  if (!['list', 'enable', 'disable', 'delete', 'get'].includes(payload.action as string)) return false;
  const needsId = payload.action === 'delete' || payload.action === 'get';
  return needsId ? typeof payload.id === 'string' && payload.id.length > 0 : payload.id === undefined;
}

async function sendAutoBackupMessage(action: AutoBackupAction, id?: string): Promise<AutoBackupResponse> {
  const message: AutoBackupMessage = { type: 'AUTO_BACKUP', payload: id === undefined ? { action } : { action, id } };
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as AutoBackupResponse;
}

export const getAutoBackups = () => sendAutoBackupMessage('list');
export const setAutoBackupsEnabled = (enabled: boolean) => sendAutoBackupMessage(enabled ? 'enable' : 'disable');
export const deleteAutoBackup = (id: string) => sendAutoBackupMessage('delete', id);
export const getAutoBackup = (id: string) => sendAutoBackupMessage('get', id);

export type RatePromptAction = 'get' | 'rate' | 'later' | 'never';
export interface RatePromptMessage { type: 'RATE_PROMPT'; payload: { action: RatePromptAction } }
export type RatePromptResponse =
  | { success: true; visible: boolean }
  | { success: false; error: { message: string } };

export function isRatePromptMessage(message: unknown): message is RatePromptMessage {
  const candidate = message as Partial<RatePromptMessage> | null;
  if (typeof candidate !== 'object' || candidate === null || candidate.type !== 'RATE_PROMPT') return false;
  const payload = candidate.payload;
  return typeof payload === 'object' && payload !== null && ['get', 'rate', 'later', 'never'].includes(payload.action as string);
}

async function sendRatePromptMessage(action: RatePromptAction): Promise<RatePromptResponse> {
  const message: RatePromptMessage = { type: 'RATE_PROMPT', payload: { action } };
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as RatePromptResponse;
}

export const getRatePrompt = () => sendRatePromptMessage('get');
export const answerRatePrompt = (answer: Exclude<RatePromptAction, 'get'>) => sendRatePromptMessage(answer);

/** Parks several tabs at once into the default project, following the person's one-click settings. */
export interface QuickParkMessage { type: 'QUICK_PARK'; payload: { scope: QuickParkScope; tabId: number } }
export type QuickParkResponse = { success: true; title: string; message: string } | { success: false; error: { message: string } };

export function isQuickParkMessage(message: unknown): message is QuickParkMessage {
  const candidate = message as Partial<QuickParkMessage> | null;
  return typeof candidate === 'object' && candidate !== null && candidate.type === 'QUICK_PARK' &&
    QUICK_PARK_SCOPES.includes(candidate.payload?.scope as QuickParkScope) && Number.isInteger(candidate.payload?.tabId);
}

export async function quickPark(scope: QuickParkScope, tabId: number): Promise<QuickParkResponse> {
  const response = (await browser.runtime.sendMessage({ type: 'QUICK_PARK', payload: { scope, tabId } } satisfies QuickParkMessage)) as unknown;
  assertResponse(response);
  return response as QuickParkResponse;
}

export interface OpenManagerMessage { type: 'OPEN_MANAGER'; payload: { section: ManagerSection; windowId?: number; page?: SettingsPage } }
export type OpenManagerResponse = { success: true } | { success: false; error: { message: string } };

export function isOpenManagerMessage(message: unknown): message is OpenManagerMessage {
  const candidate = message as Partial<OpenManagerMessage> | null;
  if (typeof candidate !== 'object' || candidate === null || candidate.type !== 'OPEN_MANAGER') return false;
  const payload = candidate.payload;
  return typeof payload === 'object' && payload !== null && ManagerSectionSchema.safeParse(payload.section).success &&
    (payload.windowId === undefined || Number.isInteger(payload.windowId)) &&
    (payload.page === undefined || (payload.section === 'settings' && SettingsPageSchema.safeParse(payload.page).success));
}

/** Opens the Manager page at a section (and a Settings page), reusing an open Manager tab. */
export async function openManager(section: ManagerSection, windowId?: number, page?: SettingsPage): Promise<OpenManagerResponse> {
  const message: OpenManagerMessage = { type: 'OPEN_MANAGER', payload: { section, windowId, ...(page ? { page } : {}) } };
  const response = (await browser.runtime.sendMessage(message)) as unknown;
  assertResponse(response);
  return response as OpenManagerResponse;
}

export const ACCOUNT_MESSAGE_TYPES = [
  'ACCOUNT_GET',
  'ACCOUNT_START_SIGN_IN',
  'ACCOUNT_START_SIGN_UP',
  'ACCOUNT_POLL_SIGN_IN',
  'ACCOUNT_OPEN_SIGN_IN_PAGE',
  'ACCOUNT_CANCEL_SIGN_IN',
  'ACCOUNT_REFRESH',
  'ACCOUNT_SIGN_OUT',
] as const;
export interface AccountMessage { type: typeof ACCOUNT_MESSAGE_TYPES[number] }
export type AccountResponse = AccountResult;

export function isAccountMessage(message: unknown): message is AccountMessage {
  const candidate = message as Partial<AccountMessage> | null;
  return typeof candidate === 'object' && candidate !== null &&
    (ACCOUNT_MESSAGE_TYPES as readonly unknown[]).includes(candidate.type);
}

async function sendAccountMessage(type: AccountMessage['type']): Promise<AccountResponse> {
  const response = (await browser.runtime.sendMessage({ type } satisfies AccountMessage)) as unknown;
  assertResponse(response);
  return response as AccountResponse;
}
export const getAccount = () => sendAccountMessage('ACCOUNT_GET');
export const startAccountSignIn = () => sendAccountMessage('ACCOUNT_START_SIGN_IN');
export const startAccountSignUp = () => sendAccountMessage('ACCOUNT_START_SIGN_UP');
export const pollAccountSignIn = () => sendAccountMessage('ACCOUNT_POLL_SIGN_IN');
export const openAccountSignInPage = () => sendAccountMessage('ACCOUNT_OPEN_SIGN_IN_PAGE');
export const cancelAccountSignIn = () => sendAccountMessage('ACCOUNT_CANCEL_SIGN_IN');
export const refreshAccount = () => sendAccountMessage('ACCOUNT_REFRESH');
export const signOutAccount = () => sendAccountMessage('ACCOUNT_SIGN_OUT');

export type CloudBackupAction =
  | { action: 'state' }
  | { action: 'setup'; encryption: 'standard' | 'private'; passphrase?: string; replaceExisting?: boolean }
  | { action: 'unlock'; passphrase: string }
  | { action: 'recover'; recoveryKey: string; newPassphrase: string }
  | { action: 'change-passphrase'; newPassphrase: string }
  | { action: 'backup' }
  | { action: 'restore'; id: string }
  | { action: 'delete'; id: string }
  | { action: 'automatic'; enabled: boolean };
export interface CloudBackupMessage { type: 'CLOUD_BACKUP'; payload: CloudBackupAction }
export type CloudBackupResponse = CloudResult<{ recoveryKey?: string; backup?: LinkShelfBackup; name?: string }>;
export type { CloudView };

export function isCloudBackupMessage(message: unknown): message is CloudBackupMessage {
  const candidate = message as Partial<CloudBackupMessage> | null;
  if (typeof candidate !== 'object' || candidate === null || candidate.type !== 'CLOUD_BACKUP') return false;
  const payload = candidate.payload as Record<string, unknown> | undefined;
  if (typeof payload !== 'object' || payload === null) return false;
  const text = (key: string) => typeof payload[key] === 'string' && (payload[key] as string).length > 0 && (payload[key] as string).length <= 1024;
  switch (payload.action) {
    case 'state': case 'backup': return true;
    case 'setup':
      return (payload.encryption === 'standard' || (payload.encryption === 'private' && text('passphrase'))) &&
        (payload.replaceExisting === undefined || typeof payload.replaceExisting === 'boolean');
    case 'unlock': return text('passphrase');
    case 'recover': return text('recoveryKey') && text('newPassphrase');
    case 'change-passphrase': return text('newPassphrase');
    case 'restore': case 'delete': return text('id');
    case 'automatic': return typeof payload.enabled === 'boolean';
    default: return false;
  }
}

export async function cloudBackup(payload: CloudBackupAction): Promise<CloudBackupResponse> {
  const response = (await browser.runtime.sendMessage({ type: 'CLOUD_BACKUP', payload } satisfies CloudBackupMessage)) as unknown;
  assertResponse(response);
  return response as CloudBackupResponse;
}

export type SharedCollectionsAction =
  | { action: 'state' }
  | { action: 'share'; projectId: string; includeNotes: boolean; expiresInDays?: 1 | 7 | 30 | 90 | null }
  | { action: 'stop'; id: string };
export interface SharedCollectionsMessage { type: 'SHARED_COLLECTIONS'; payload: SharedCollectionsAction }
export type SharedCollectionsResponse = ShareResult<{ shared?: SharedCollectionSummary }>;
export type { ShareView };

export function isSharedCollectionsMessage(message: unknown): message is SharedCollectionsMessage {
  const candidate = message as Partial<SharedCollectionsMessage> | null;
  if (typeof candidate !== 'object' || candidate === null || candidate.type !== 'SHARED_COLLECTIONS') return false;
  const payload = candidate.payload as Record<string, unknown> | undefined;
  if (typeof payload !== 'object' || payload === null) return false;
  const id = (key: string) => typeof payload[key] === 'string' && (payload[key] as string).length > 0 && (payload[key] as string).length <= 64;
  switch (payload.action) {
    case 'state': return true;
    case 'share':
      return id('projectId') && typeof payload.includeNotes === 'boolean' &&
        (payload.expiresInDays === undefined || payload.expiresInDays === null || [1, 7, 30, 90].includes(payload.expiresInDays as number));
    case 'stop': return id('id');
    default: return false;
  }
}

export async function sharedCollections(payload: SharedCollectionsAction): Promise<SharedCollectionsResponse> {
  const response = (await browser.runtime.sendMessage({ type: 'SHARED_COLLECTIONS', payload } satisfies SharedCollectionsMessage)) as unknown;
  assertResponse(response);
  return response as SharedCollectionsResponse;
}

export type SyncAction =
  | { action: 'state' }
  | { action: 'enable' }
  | { action: 'disable' }
  | { action: 'sync-now' }
  | { action: 'delete-server-copy' };
export interface SyncMessage { type: 'SYNC'; payload: SyncAction }
export type SyncResponse = SyncResult;
export type { SyncView };

export function isSyncMessage(message: unknown): message is SyncMessage {
  const candidate = message as Partial<SyncMessage> | null;
  if (typeof candidate !== 'object' || candidate === null || candidate.type !== 'SYNC') return false;
  const payload = candidate.payload as Record<string, unknown> | undefined;
  return typeof payload === 'object' && payload !== null &&
    ['state', 'enable', 'disable', 'sync-now', 'delete-server-copy'].includes(payload.action as string);
}

export async function sync(payload: SyncAction): Promise<SyncResponse> {
  const response = (await browser.runtime.sendMessage({ type: 'SYNC', payload } satisfies SyncMessage)) as unknown;
  assertResponse(response);
  return response as SyncResponse;
}
