import { describe, expect, it } from 'vitest';
import {
  AccountStateSchema,
  ApiUserSchema,
  clientNameForPlatform,
  hasAccountFeature,
  normalizeApiBaseUrl,
  profileFromApi,
  toAccountView,
  type AccountProfile,
  type AccountState,
} from './account';

const profile: AccountProfile = {
  id: 1, name: 'Test Person', email: 'person@example.test', emailVerified: true,
  plan: 'premium', premiumEndsAt: null,
  entitlements: { cloud_backup: true, shared_collections: false, sync: true },
};

describe('account domain', () => {
  it('never exposes the token or device code to the interface', () => {
    const signedIn: AccountState = { status: 'signed_in', token: '1|secret-token', tokenExpiresAt: null, profile, refreshedAt: '2026-11-27T10:00:00.000Z' };
    const pending: AccountState = { status: 'pending', pending: {
      deviceCode: 'secret-device-code', userCode: 'BCDF-GHJK', verificationUri: 'https://linkshelf.test/extension/connect?code=BCDF-GHJK',
      expiresAt: '2026-11-27T10:10:00.000Z', interval: 5, nextPollAt: '2026-11-27T10:00:05.000Z',
    } };

    expect(JSON.stringify(toAccountView(signedIn))).not.toContain('secret');
    expect(JSON.stringify(toAccountView(pending))).not.toContain('secret');
    expect(toAccountView(pending)).toEqual({ status: 'pending', userCode: 'BCDF-GHJK', verificationUri: 'https://linkshelf.test/extension/connect?code=BCDF-GHJK', expiresAt: '2026-11-27T10:10:00.000Z' });
  });

  it('only grants features the signed-in plan includes', () => {
    const view = toAccountView({ status: 'signed_in', token: 't', tokenExpiresAt: null, profile, refreshedAt: '2026-11-27T10:00:00.000Z' });

    expect(hasAccountFeature(view, 'cloud_backup')).toBe(true);
    expect(hasAccountFeature(view, 'shared_collections')).toBe(false);
    expect(hasAccountFeature({ status: 'signed_out' }, 'cloud_backup')).toBe(false);
    expect(hasAccountFeature({ status: 'unavailable' }, 'sync')).toBe(false);
    expect(hasAccountFeature({ ...view, profile: { ...profile, entitlements: {} } } as typeof view, 'sync')).toBe(false);
  });

  it('rejects damaged stored records', () => {
    expect(AccountStateSchema.safeParse({ status: 'signed_in', token: '' }).success).toBe(false);
    expect(AccountStateSchema.safeParse({ status: 'somewhere' }).success).toBe(false);
    expect(AccountStateSchema.safeParse({ status: 'signed_out' }).success).toBe(true);
  });

  it('names the browser for the connect page', () => {
    expect(clientNameForPlatform('win')).toBe('LinkShelf on Chrome (Windows)');
    expect(clientNameForPlatform('mac')).toBe('LinkShelf on Chrome (macOS)');
    expect(clientNameForPlatform(undefined)).toBe('LinkShelf on Chrome');
    expect(clientNameForPlatform('openbsd')).toBe('LinkShelf on Chrome');
  });

  it('accepts only https backends, or localhost for development', () => {
    expect(normalizeApiBaseUrl('https://linkshelf-backend.test/')).toBe('https://linkshelf-backend.test');
    expect(normalizeApiBaseUrl('https://api.example.com/some/path')).toBe('https://api.example.com');
    expect(normalizeApiBaseUrl('http://localhost:8000')).toBe('http://localhost:8000');
    expect(normalizeApiBaseUrl('http://api.example.com')).toBeNull();
    expect(normalizeApiBaseUrl('not a url')).toBeNull();
    expect(normalizeApiBaseUrl('')).toBeNull();
    expect(normalizeApiBaseUrl(undefined)).toBeNull();
  });

  it('reads the subscription and trial from the account, and accepts older answers and stored profiles', () => {
    const base = { id: 1, name: 'A', email: 'a@example.test', email_verified: true, plan: 'premium' as const, premium_ends_at: null, entitlements: { sync: true } };

    expect(profileFromApi(ApiUserSchema.parse({
      ...base,
      subscription: { plan: 'yearly', status: 'active', renews_at: '2027-12-01T00:00:00+00:00', cancels_at: null },
      trial_available: false,
      trial_days: 14,
    }))).toMatchObject({ subscription: { plan: 'yearly', status: 'active', renewsAt: '2027-12-01T00:00:00+00:00', cancelsAt: null }, trialAvailable: false, trialDays: 14 });

    const older = profileFromApi(ApiUserSchema.parse(base));
    expect(older.subscription).toBeNull();
    expect(older).not.toHaveProperty('trialAvailable');

    // Profiles stored by earlier versions (without these fields) still load.
    const stored: AccountState = { status: 'signed_in', token: 't', tokenExpiresAt: null, profile, refreshedAt: '2026-11-29T10:00:00.000Z' };
    expect(AccountStateSchema.safeParse(stored).success).toBe(true);
  });
});
