import { describe, expect, it } from 'vitest';
import { createEmptyDatabase, INBOX_PROJECT_ID } from './defaults';
import { LinkShelfDatabaseSchema, type LinkShelfDatabase, type ParkingSession, type Project, type SavedLink } from './schemas';
import {
  hashPayload,
  localChanges,
  localRecords,
  mergeRemoteChanges,
  recordKey,
  withAgreed,
  type SyncChange,
  type SyncShadow,
} from './sync';

const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const iso = (offsetMs: number) => new Date(T0 + offsetMs).toISOString();

function project(id: string, offset = 0, extra: Partial<Project> = {}): Project {
  return { id, name: `Project ${id}`, isInbox: false, createdAt: iso(0), updatedAt: iso(offset), ...extra };
}

function session(id: string, projectId: string, offset = 0, extra: Partial<ParkingSession> = {}): ParkingSession {
  return { id, projectId, createdAt: iso(0), updatedAt: iso(offset), ...extra };
}

function link(id: string, sessionId: string, projectId: string, offset = 0, extra: Partial<SavedLink> = {}): SavedLink {
  return {
    id, sessionId, projectId, title: `Link ${id}`, url: `https://${id}.test/`, normalizedUrl: `https://${id}.test/`, domain: `${id}.test`,
    status: 'parked', pinnedBeforeParking: false, createdAt: iso(0), updatedAt: iso(offset), ...extra,
  };
}

function library(extra: Partial<LinkShelfDatabase> = {}): LinkShelfDatabase {
  const db = createEmptyDatabase(iso(0));
  return {
    ...db,
    projects: [...db.projects, project('p1')],
    sessions: [session('s1', 'p1')],
    links: [link('l1', 's1', 'p1'), link('l2', 's1', 'p1')],
    ...extra,
  };
}

/** The shadow after every current record was synced. */
function agreedAll(db: LinkShelfDatabase): SyncShadow {
  return localChanges(db, {}, T0).reduce(withAgreed, {});
}

const remoteLink = (value: SavedLink, updatedAt = Date.parse(value.updatedAt)): SyncChange => {
  const { bookmarkId: _b, bookmarkedAt: _ba, ...payload } = value;
  return { kind: 'link', id: value.id, updatedAt, deleted: false, payload };
};
const remoteDelete = (kind: SyncChange['kind'], id: string, updatedAt: number): SyncChange => ({ kind, id, updatedAt, deleted: true, payload: null });

describe('sync records', () => {
  it('leaves out fields that only mean something on this computer', () => {
    const db = library({
      sessions: [session('s1', 'p1', 0, { sourceWindowId: 42 })],
      links: [link('l1', 's1', 'p1', 0, { status: 'removed', removedAt: iso(0), bookmarkId: '17', bookmarkedAt: iso(0) })],
    });
    const records = localRecords(db);

    expect(records.get(recordKey('session', 's1'))?.payload).not.toHaveProperty('sourceWindowId');
    expect(records.get(recordKey('link', 'l1'))?.payload).not.toHaveProperty('bookmarkId');
    expect(records.get(recordKey('link', 'l1'))?.payload).not.toHaveProperty('bookmarkedAt');
    expect(records.get(recordKey('settings', 'settings'))?.payload).not.toHaveProperty('schemaVersion');
  });

  it('fingerprints content regardless of key order', () => {
    expect(hashPayload({ a: 1, b: [1, { c: 2, d: 3 }] })).toBe(hashPayload({ b: [1, { d: 3, c: 2 }], a: 1 }));
    expect(hashPayload({ a: 1 })).not.toBe(hashPayload({ a: 2 }));
    expect(hashPayload({ a: 1, b: undefined })).toBe(hashPayload({ a: 1 }));
  });
});

describe('local changes', () => {
  it('sends every record on the first sync with its own time, and settings as the oldest possible version', () => {
    const changes = localChanges(library(), {}, T0 + 1000);

    expect(changes.map(change => recordKey(change.kind, change.id)).sort()).toEqual(['l:l1', 'l:l2', 'p:inbox', 'p:p1', 's:s1', 'x:settings']);
    expect(changes.find(change => change.kind === 'link')?.updatedAt).toBe(T0);
    expect(changes.find(change => change.kind === 'settings')?.updatedAt).toBe(0);
  });

  it('finds edits, additions and deletions since the last sync', () => {
    const synced = library();
    const shadow = agreedAll(synced);
    expect(localChanges(synced, shadow, T0 + 5000)).toEqual([]);

    const edited = {
      ...synced,
      links: [link('l1', 's1', 'p1', 2000, { title: 'Renamed' }), link('l3', 's1', 'p1', 3000)],
      settings: { ...synced.settings, displayDensity: 'compact' as const },
    };
    const changes = localChanges(edited, shadow, T0 + 5000);
    const byKey = Object.fromEntries(changes.map(change => [recordKey(change.kind, change.id), change]));

    expect(Object.keys(byKey).sort()).toEqual(['l:l1', 'l:l2', 'l:l3', 'x:settings']);
    expect(byKey['l:l1']).toMatchObject({ updatedAt: T0 + 2000, deleted: false });
    expect(byKey['l:l3']).toMatchObject({ updatedAt: T0 + 3000, deleted: false });
    expect(byKey['l:l2']).toEqual({ kind: 'link', id: 'l2', updatedAt: T0 + 5000, deleted: true, payload: null });
    // Settings have no time of their own, so a change counts from now.
    expect(byKey['x:settings']).toMatchObject({ updatedAt: T0 + 5000 });
  });

  it('dates an edit that kept its old time from now, and ignores device-only fields', () => {
    const synced = library();
    const shadow = agreedAll(synced);
    const quiet = { ...synced, links: [{ ...synced.links[0], note: 'added without a new time' }, synced.links[1]] };
    expect(localChanges(quiet, shadow, T0 + 9000)).toEqual([expect.objectContaining({ id: 'l1', updatedAt: T0 + 9000 })]);

    const windowOnly = { ...synced, sessions: [{ ...synced.sessions[0], sourceWindowId: 7 }] };
    expect(localChanges(windowOnly, shadow, T0 + 9000)).toEqual([]);
  });

  it('never deletes the Inbox or the settings', () => {
    const shadow: SyncShadow = { ...agreedAll(library()), 'p:inbox': [T0, 'x'], 'x:settings': [T0, 'y'] };
    const withoutInbox = { ...library(), projects: [project('p1')] };

    const deletes = localChanges(withoutInbox, shadow, T0 + 1).filter(change => change.deleted);
    expect(deletes).toEqual([]);
  });
});

describe('merging remote changes', () => {
  it('keeps the newer version of a record; a tie goes to the server', () => {
    const db = library({ links: [link('l1', 's1', 'p1', 1000, { title: 'Local' }), link('l2', 's1', 'p1')] });
    const shadow = agreedAll(library());

    const older = mergeRemoteChanges(db, [remoteLink(link('l1', 's1', 'p1', 500, { title: 'Older' }))], shadow, T0 + 2000);
    expect(older.database.links.find(item => item.id === 'l1')?.title).toBe('Local');
    expect(older.applied).toBe(0);

    const newer = mergeRemoteChanges(db, [remoteLink(link('l1', 's1', 'p1', 1500, { title: 'Newer' }))], shadow, T0 + 2000);
    expect(newer.database.links.find(item => item.id === 'l1')?.title).toBe('Newer');
    expect(newer.applied).toBe(1);
    expect(newer.shadow['l:l1'][0]).toBe(T0 + 1500);

    const tie = mergeRemoteChanges(db, [remoteLink(link('l1', 's1', 'p1', 1000, { title: 'Server' }))], shadow, T0 + 2000);
    expect(tie.database.links.find(item => item.id === 'l1')?.title).toBe('Server');
  });

  it('records its own change coming back without counting it as new', () => {
    const db = library();
    const result = mergeRemoteChanges(db, [remoteLink(db.links[0])], {}, T0 + 1);

    expect(result.applied).toBe(0);
    expect(result.database).toEqual(db);
    expect(result.shadow['l:l1']).toEqual([T0, hashPayload(localRecords(db).get('l:l1')!.payload)]);
  });

  it('applies a newer delete and refuses an older one', () => {
    const db = library({ links: [link('l1', 's1', 'p1', 1000), link('l2', 's1', 'p1')] });
    const shadow = agreedAll(db);

    expect(mergeRemoteChanges(db, [remoteDelete('link', 'l1', T0 + 500)], shadow, T0 + 2000).database.links.map(item => item.id)).toEqual(['l1', 'l2']);
    const deleted = mergeRemoteChanges(db, [remoteDelete('link', 'l1', T0 + 1500)], shadow, T0 + 2000);
    expect(deleted.database.links.map(item => item.id)).toEqual(['l2']);
    expect(deleted.shadow).not.toHaveProperty('l:l1');
  });

  it('adds records it has never seen', () => {
    const remote: SyncChange[] = [
      { kind: 'project', id: 'p2', updatedAt: T0, deleted: false, payload: { ...project('p2') } },
      { kind: 'session', id: 's2', updatedAt: T0, deleted: false, payload: { ...session('s2', 'p2') } },
      remoteLink(link('l9', 's2', 'p2')),
    ];
    const result = mergeRemoteChanges(library(), remote, {}, T0);

    expect(result.applied).toBe(3);
    expect(result.database.links.map(item => item.id)).toContain('l9');
    expect(LinkShelfDatabaseSchema.safeParse(result.database).success).toBe(true);
  });

  it('moves sessions and links to the Inbox when their project was deleted elsewhere', () => {
    const db = library({ settings: { ...library().settings, defaultProjectId: 'p1' } });
    const now = T0 + 60_000;
    const result = mergeRemoteChanges(db, [remoteDelete('project', 'p1', T0 + 1000)], agreedAll(db), now);

    expect(result.database.projects.map(item => item.id)).toEqual([INBOX_PROJECT_ID]);
    expect(result.database.sessions[0]).toMatchObject({ projectId: INBOX_PROJECT_ID, updatedAt: iso(60_000) });
    expect(result.database.links.every(item => item.projectId === INBOX_PROJECT_ID && item.updatedAt === iso(60_000))).toBe(true);
    expect(result.database.settings.defaultProjectId).toBe(INBOX_PROJECT_ID);
    expect(LinkShelfDatabaseSchema.safeParse(result.database).success).toBe(true);
    // The repaired records are new local changes, so the fix reaches the other computers.
    expect(localChanges(result.database, result.shadow, now + 1).map(change => change.id).sort()).toEqual(['l1', 'l2', 's1', 'settings']);
  });

  it('keeps a session a link still needs, even if it was deleted elsewhere', () => {
    const db = library();
    const result = mergeRemoteChanges(db, [remoteDelete('session', 's1', T0 + 1000)], agreedAll(db), T0 + 5000);

    expect(result.database.sessions).toEqual([expect.objectContaining({ id: 's1', projectId: 'p1', updatedAt: iso(5000) })]);
    expect(LinkShelfDatabaseSchema.safeParse(result.database).success).toBe(true);
  });

  it('gives a link from another computer a session when its session never arrived', () => {
    const result = mergeRemoteChanges(library(), [remoteLink(link('l9', 'missing', 'p1'))], {}, T0 + 5000);

    expect(result.database.sessions.find(item => item.id === 'missing')).toMatchObject({ projectId: 'p1', updatedAt: iso(5000) });
    expect(LinkShelfDatabaseSchema.safeParse(result.database).success).toBe(true);
  });

  it('puts a link into its session\'s project', () => {
    const remote = remoteLink(link('l9', 's1', INBOX_PROJECT_ID));
    const result = mergeRemoteChanges(library(), [remote], {}, T0 + 5000);

    expect(result.database.links.find(item => item.id === 'l9')).toMatchObject({ projectId: 'p1', updatedAt: iso(5000) });
  });

  it('keeps this computer\'s window and bookmark ids when a remote version replaces a record', () => {
    const db = library({
      sessions: [session('s1', 'p1', 0, { sourceWindowId: 42 })],
      links: [link('l1', 's1', 'p1', 0, { status: 'removed', removedAt: iso(0), bookmarkId: '17', bookmarkedAt: iso(0) })],
    });
    const remote: SyncChange[] = [
      { kind: 'session', id: 's1', updatedAt: T0 + 10, deleted: false, payload: { ...session('s1', 'p1', 10, { name: 'Renamed' }) } },
      remoteLink(link('l1', 's1', 'p1', 10, { status: 'removed', removedAt: iso(0), title: 'Renamed' })),
    ];
    const result = mergeRemoteChanges(db, remote, agreedAll(db), T0 + 20);

    expect(result.database.sessions[0]).toMatchObject({ name: 'Renamed', sourceWindowId: 42 });
    expect(result.database.links[0]).toMatchObject({ title: 'Renamed', bookmarkId: '17', bookmarkedAt: iso(0) });
  });

  it('skips records it cannot read, without forgetting them', () => {
    const shadow = agreedAll(library());
    const result = mergeRemoteChanges(library(), [
      { kind: 'link', id: 'l1', updatedAt: T0 + 10, deleted: false, payload: { id: 'l1', futureField: true } },
      { kind: 'project', id: 'p9', updatedAt: T0 + 10, deleted: false, payload: { ...project('p9'), isInbox: true } },
      { kind: 'project', id: 'inbox', updatedAt: T0 + 10, deleted: false, payload: { ...project('inbox') } },
    ], shadow, T0 + 20);

    expect(result.unreadable).toBe(3);
    expect(result.applied).toBe(0);
    expect(result.shadow).toEqual(shadow);
    expect(result.database).toEqual(library());
  });

  it('never deletes the Inbox or the settings', () => {
    const db = library();
    const result = mergeRemoteChanges(db, [remoteDelete('project', INBOX_PROJECT_ID, T0 + 10), remoteDelete('settings', 'settings', T0 + 10)], agreedAll(db), T0 + 20);

    expect(result.database.projects.map(item => item.id)).toContain(INBOX_PROJECT_ID);
    expect(result.database.settings).toEqual(db.settings);
  });

  it('takes synced settings, keeping this version\'s schema and a valid default project', () => {
    const db = library();
    const { schemaVersion: _version, ...settings } = db.settings;
    const result = mergeRemoteChanges(db, [{
      kind: 'settings', id: 'settings', updatedAt: T0 + 10, deleted: false,
      payload: { ...settings, displayDensity: 'compact', defaultProjectId: 'gone' },
    }], agreedAll(db), T0 + 20);

    expect(result.database.settings).toMatchObject({ schemaVersion: db.settings.schemaVersion, displayDensity: 'compact', defaultProjectId: INBOX_PROJECT_ID });
  });

  it('lets a new computer adopt the existing settings instead of resetting them', () => {
    const db = library();
    const { schemaVersion: _version, ...settings } = db.settings;
    // No shadow yet: the local settings count as the oldest possible version.
    const result = mergeRemoteChanges(db, [{ kind: 'settings', id: 'settings', updatedAt: 0, deleted: false, payload: { ...settings, displayDensity: 'compact' } }], {}, T0);

    expect(result.database.settings.displayDensity).toBe('compact');
  });

  it('uses the newest of several versions of one record', () => {
    const result = mergeRemoteChanges(library(), [
      remoteLink(link('l1', 's1', 'p1', 30, { title: 'Third' })),
      remoteLink(link('l1', 's1', 'p1', 10, { title: 'First' })),
    ], agreedAll(library()), T0 + 40);

    expect(result.database.links.find(item => item.id === 'l1')?.title).toBe('Third');
  });
});
