import { describe, expect, it } from 'vitest';
import { ACCOUNT_MESSAGE_TYPES, isAccountMessage, isCloudBackupMessage, isOpenManagerMessage, isSharedCollectionsMessage, isSyncMessage } from '@/messaging/contracts';

describe('account messages', () => {
  it('recognises only account message types', () => {
    for (const type of ACCOUNT_MESSAGE_TYPES) expect(isAccountMessage({ type })).toBe(true);
    expect(isAccountMessage({ type: 'ACCOUNT_DELETE_EVERYTHING' })).toBe(false);
    expect(isAccountMessage({ type: 'GET_SETTINGS' })).toBe(false);
    expect(isAccountMessage(null)).toBe(false);
    expect(isAccountMessage('ACCOUNT_GET')).toBe(false);
  });

  it('opens the Manager at a Settings page only for settings', () => {
    expect(isOpenManagerMessage({ type: 'OPEN_MANAGER', payload: { section: 'settings', page: 'account' } })).toBe(true);
    expect(isOpenManagerMessage({ type: 'OPEN_MANAGER', payload: { section: 'settings' } })).toBe(true);
    expect(isOpenManagerMessage({ type: 'OPEN_MANAGER', payload: { section: 'archive', page: 'account' } })).toBe(false);
    expect(isOpenManagerMessage({ type: 'OPEN_MANAGER', payload: { section: 'settings', page: 'billing' } })).toBe(false);
  });

  it('accepts only well-formed cloud backup actions', () => {
    const ok = (payload: unknown) => isCloudBackupMessage({ type: 'CLOUD_BACKUP', payload });
    expect(ok({ action: 'state' })).toBe(true);
    expect(ok({ action: 'setup', encryption: 'standard' })).toBe(true);
    expect(ok({ action: 'setup', encryption: 'private', passphrase: 'long enough phrase' })).toBe(true);
    expect(ok({ action: 'setup', encryption: 'private' })).toBe(false);
    expect(ok({ action: 'setup', encryption: 'other' })).toBe(false);
    expect(ok({ action: 'restore', id: '01JZ' })).toBe(true);
    expect(ok({ action: 'restore' })).toBe(false);
    expect(ok({ action: 'automatic', enabled: 'yes' })).toBe(false);
    expect(ok({ action: 'unlock', passphrase: 'x'.repeat(2000) })).toBe(false);
    expect(ok({ action: 'drop-database' })).toBe(false);
  });

  it('accepts only well-formed sharing actions', () => {
    const ok = (payload: unknown) => isSharedCollectionsMessage({ type: 'SHARED_COLLECTIONS', payload });
    expect(ok({ action: 'state' })).toBe(true);
    expect(ok({ action: 'share', projectId: 'p1', includeNotes: false })).toBe(true);
    expect(ok({ action: 'share', projectId: 'p1', includeNotes: true, expiresInDays: 30 })).toBe(true);
    expect(ok({ action: 'share', projectId: 'p1', includeNotes: true, expiresInDays: null })).toBe(true);
    expect(ok({ action: 'share', projectId: 'p1', includeNotes: true, expiresInDays: 5 })).toBe(false);
    expect(ok({ action: 'share', projectId: 'p1' })).toBe(false);
    expect(ok({ action: 'stop', id: 's1' })).toBe(true);
    expect(ok({ action: 'stop' })).toBe(false);
    expect(ok({ action: 'publish-everything' })).toBe(false);
  });

  it('accepts only known sync actions', () => {
    const ok = (payload: unknown) => isSyncMessage({ type: 'SYNC', payload });
    for (const action of ['state', 'enable', 'disable', 'sync-now', 'delete-server-copy']) expect(ok({ action })).toBe(true);
    expect(ok({ action: 'wipe' })).toBe(false);
    expect(ok(null)).toBe(false);
    expect(isSyncMessage({ type: 'CLOUD_BACKUP', payload: { action: 'state' } })).toBe(false);
  });
});
