import { INBOX_PROJECT_ID } from './constants';
import {
  ParkingSessionSchema,
  ProjectSchema,
  SavedLinkSchema,
  SettingsSchema,
  type LinkShelfDatabase,
  type ParkingSession,
  type SavedLink,
  type Settings,
} from './schemas';

/**
 * Sync works on records: every project, session and saved link, plus the settings. The
 * newest version of each record wins (by its modified time); deletes travel as markers.
 * Everything here is pure so the rules can be tested without Chrome or a server.
 * The server side is documented in the backend's docs/sync.md.
 */

export type SyncKind = 'project' | 'session' | 'link' | 'settings';

export const SETTINGS_RECORD_ID = 'settings';

/** One record as sent to, or received from, the server. `payload` is null for deletes. */
export interface SyncChange {
  kind: SyncKind;
  id: string;
  /** The record's modified time in Unix milliseconds. */
  updatedAt: number;
  deleted: boolean;
  payload: Record<string, unknown> | null;
}

/**
 * What this device last agreed with the server, per record key: [modified time, content hash].
 * A record whose hash differs has changed here; a key with no record was deleted here.
 */
export type SyncShadow = Record<string, [number, string]>;

interface LocalRecord {
  kind: SyncKind;
  id: string;
  /** The record's own updatedAt, or 0 for settings (which have none). */
  updatedAt: number;
  payload: Record<string, unknown>;
}

const KIND_PREFIX: Record<SyncKind, string> = { project: 'p', session: 's', link: 'l', settings: 'x' };

export function recordKey(kind: SyncKind, id: string): string {
  return `${KIND_PREFIX[kind]}:${id}`;
}

/**
 * Fields that only mean something on this computer: Chrome window and bookmark ids. They are
 * never sent, and are kept from the local record when a remote version replaces it.
 */
function syncedSession({ sourceWindowId: _sourceWindowId, ...session }: ParkingSession): Record<string, unknown> {
  return session;
}

function syncedLink({ bookmarkId: _bookmarkId, bookmarkedAt: _bookmarkedAt, ...link }: SavedLink): Record<string, unknown> {
  return link;
}

function syncedSettings({ schemaVersion: _schemaVersion, ...settings }: Settings): Record<string, unknown> {
  return settings;
}

const time = (iso: string) => {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Every syncable record in the library, by key. */
export function localRecords(database: LinkShelfDatabase): Map<string, LocalRecord> {
  const records = new Map<string, LocalRecord>();
  const add = (record: LocalRecord) => records.set(recordKey(record.kind, record.id), record);
  for (const project of database.projects) add({ kind: 'project', id: project.id, updatedAt: time(project.updatedAt), payload: { ...project } });
  for (const session of database.sessions) add({ kind: 'session', id: session.id, updatedAt: time(session.updatedAt), payload: syncedSession(session) });
  for (const link of database.links) add({ kind: 'link', id: link.id, updatedAt: time(link.updatedAt), payload: syncedLink(link) });
  add({ kind: 'settings', id: SETTINGS_RECORD_ID, updatedAt: 0, payload: syncedSettings(database.settings) });
  return records;
}

/** JSON with object keys sorted, so equal records always produce equal text. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort()
      .filter(key => (value as Record<string, unknown>)[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** A short, stable content fingerprint (cyrb53). Only compared between versions of one record. */
export function hashPayload(payload: Record<string, unknown>): string {
  const text = canonical(payload);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * The time a local record counts as modified, for comparing with a remote version.
 * Unchanged since the last sync: the agreed time. Changed: its own updatedAt when that moved
 * forward, otherwise now (some edits, and settings, do not carry a newer time). A record this
 * device has never synced (first sync, or after a full re-sync) keeps its own time, except
 * settings, which then lose to any synced version so a new computer does not reset them.
 */
function localTime(record: LocalRecord, hash: string, agreed: [number, string] | undefined, now: number): number {
  if (!agreed) return record.updatedAt;
  if (agreed[1] === hash) return agreed[0];
  const changed = record.updatedAt > agreed[0] ? record.updatedAt : now;
  return Math.max(changed, agreed[0] + 1);
}

/** Records changed, added or deleted on this device since the last sync. */
export function localChanges(database: LinkShelfDatabase, shadow: SyncShadow, now: number): SyncChange[] {
  const changes: SyncChange[] = [];
  const records = localRecords(database);
  for (const [key, record] of records) {
    const hash = hashPayload(record.payload);
    const agreed = shadow[key];
    if (agreed && agreed[1] === hash) continue;
    changes.push({ kind: record.kind, id: record.id, updatedAt: localTime(record, hash, agreed, now), deleted: false, payload: record.payload });
  }
  for (const [key, agreed] of Object.entries(shadow)) {
    if (records.has(key)) continue;
    const [kind, id] = parseKey(key);
    // The Inbox and the settings always exist; they are never deleted.
    if (!kind || kind === 'settings' || (kind === 'project' && id === INBOX_PROJECT_ID)) continue;
    changes.push({ kind, id, updatedAt: Math.max(now, agreed[0] + 1), deleted: true, payload: null });
  }
  return changes;
}

function parseKey(key: string): [SyncKind | undefined, string] {
  const separator = key.indexOf(':');
  const prefix = key.slice(0, separator);
  const kind = (Object.keys(KIND_PREFIX) as SyncKind[]).find(candidate => KIND_PREFIX[candidate] === prefix);
  return [kind, key.slice(separator + 1)];
}

/** The shadow entry for a change the server stored (or a remote change this device applied). */
export function agreedEntry(change: SyncChange): [number, string] | null {
  return change.deleted || !change.payload ? null : [change.updatedAt, hashPayload(change.payload)];
}

export function withAgreed(shadow: SyncShadow, change: SyncChange): SyncShadow {
  const key = recordKey(change.kind, change.id);
  const entry = agreedEntry(change);
  const next = { ...shadow };
  if (entry) next[key] = entry;
  else delete next[key];
  return next;
}

export interface MergeResult {
  database: LinkShelfDatabase;
  shadow: SyncShadow;
  /** Remote changes that altered this library. */
  applied: number;
  /** Remote changes this version of LinkShelf could not read (for example, from a newer version). */
  unreadable: number;
}

/**
 * Apply remote changes to the library: per record, the newer version wins (a tie goes to the
 * server, which every device then agrees on). Broken references are repaired afterwards, and
 * repaired records get a new time so the repair reaches the other computers too.
 */
export function mergeRemoteChanges(database: LinkShelfDatabase, remote: readonly SyncChange[], shadow: SyncShadow, now: number): MergeResult {
  const projects = new Map(database.projects.map(project => [project.id, project]));
  const sessions = new Map(database.sessions.map(session => [session.id, session]));
  const links = new Map(database.links.map(link => [link.id, link]));
  let settings = database.settings;
  const local = localRecords(database);
  const inboxId = database.projects.find(project => project.isInbox)?.id ?? INBOX_PROJECT_ID;
  /** Sessions removed by a remote delete, kept in case a link still needs them. */
  const deletedSessions = new Map<string, ParkingSession>();
  let next = { ...shadow };
  let applied = 0;
  let unreadable = 0;

  for (const change of newestPerRecord(remote)) {
    const key = recordKey(change.kind, change.id);
    const current = local.get(key);
    const remoteHash = change.payload ? hashPayload(change.payload) : null;

    // Already the same here (often this device's own change coming back).
    if (change.deleted ? !current : current && remoteHash === hashPayload(current.payload)) {
      next = withAgreed(next, change);
      continue;
    }
    if (current && change.updatedAt < localTime(current, hashPayload(current.payload), shadow[key], now)) continue;

    if (change.deleted) {
      if (change.kind === 'project' && change.id === inboxId) continue;
      if (change.kind === 'settings') continue;
      if (change.kind === 'project') projects.delete(change.id);
      if (change.kind === 'session') {
        const removed = sessions.get(change.id);
        if (removed) deletedSessions.set(change.id, removed);
        sessions.delete(change.id);
      }
      if (change.kind === 'link') links.delete(change.id);
      next = withAgreed(next, change);
      applied++;
      continue;
    }

    const payload = change.payload!;
    let ok = true;
    if (change.kind === 'project') {
      const parsed = ProjectSchema.safeParse(payload);
      // Only one Inbox exists, with the same fixed id on every computer.
      if (!parsed.success || parsed.data.id !== change.id || parsed.data.isInbox !== (parsed.data.id === inboxId)) ok = false;
      else projects.set(parsed.data.id, parsed.data);
    } else if (change.kind === 'session') {
      const keep = sessions.get(change.id)?.sourceWindowId;
      const parsed = ParkingSessionSchema.safeParse({ ...payload, ...(keep !== undefined ? { sourceWindowId: keep } : {}) });
      if (!parsed.success || parsed.data.id !== change.id) ok = false;
      else sessions.set(parsed.data.id, parsed.data);
    } else if (change.kind === 'link') {
      const existing = links.get(change.id);
      const parsed = SavedLinkSchema.safeParse({
        ...payload,
        ...(existing?.bookmarkId !== undefined ? { bookmarkId: existing.bookmarkId } : {}),
        ...(existing?.bookmarkedAt !== undefined ? { bookmarkedAt: existing.bookmarkedAt } : {}),
      });
      if (!parsed.success || parsed.data.id !== change.id) ok = false;
      else links.set(parsed.data.id, parsed.data);
    } else {
      const parsed = SettingsSchema.safeParse({ ...payload, schemaVersion: settings.schemaVersion });
      if (!parsed.success) ok = false;
      else settings = parsed.data;
    }
    if (!ok) { unreadable++; continue; }
    next = withAgreed(next, change);
    applied++;
  }

  const repaired = repairReferences({
    projects: [...projects.values()],
    sessions: [...sessions.values()],
    links: [...links.values()],
    settings,
  }, { inboxId, deletedSessions, now: new Date(now).toISOString() });

  return { database: repaired, shadow: next, applied, unreadable };
}

/** The newest version of each record (several pages may mention one record). */
function newestPerRecord(changes: readonly SyncChange[]): SyncChange[] {
  const newest = new Map<string, SyncChange>();
  for (const change of changes) {
    const key = recordKey(change.kind, change.id);
    const seen = newest.get(key);
    if (!seen || change.updatedAt >= seen.updatedAt) newest.set(key, change);
  }
  return [...newest.values()];
}

/**
 * Make relationships valid again, deterministically, following the storage integrity rules:
 * - sessions and links whose project is gone move to the Inbox;
 * - a link whose session is gone gets that session back (or a new one with the same id);
 * - a link always belongs to its session's project;
 * - the default project falls back to the Inbox.
 * Anything changed gets updatedAt = now, so the fix is synced like any other edit.
 */
export function repairReferences(
  database: LinkShelfDatabase,
  context: { inboxId: string; deletedSessions?: ReadonlyMap<string, ParkingSession>; now: string },
): LinkShelfDatabase {
  const { inboxId, now } = context;
  const projectIds = new Set(database.projects.map(project => project.id));
  const target = (projectId: string) => projectIds.has(projectId) ? projectId : inboxId;

  const sessions = new Map<string, ParkingSession>();
  for (const session of database.sessions) {
    const projectId = target(session.projectId);
    sessions.set(session.id, projectId === session.projectId ? session : { ...session, projectId, updatedAt: now });
  }

  const links = database.links.map((link): SavedLink => {
    let session = sessions.get(link.sessionId);
    if (!session) {
      const removed = context.deletedSessions?.get(link.sessionId);
      session = removed
        ? { ...removed, projectId: target(removed.projectId), updatedAt: now }
        : { id: link.sessionId, projectId: target(link.projectId), createdAt: link.createdAt, updatedAt: now };
      sessions.set(session.id, session);
    }
    return link.projectId === session.projectId ? link : { ...link, projectId: session.projectId, updatedAt: now };
  });

  const settings = projectIds.has(database.settings.defaultProjectId)
    ? database.settings
    : { ...database.settings, defaultProjectId: inboxId };

  return {
    projects: database.projects,
    sessions: [...sessions.values()],
    links,
    settings,
  };
}
