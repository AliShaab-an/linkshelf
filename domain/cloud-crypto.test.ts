import { describe, expect, it } from 'vitest';
import {
  CloudKeyError,
  KeyBundleSchema,
  createKeyBundle,
  decryptPayload,
  encryptPayload,
  formatRecoveryKey,
  fromBase64,
  gunzip,
  gzip,
  parseRecoveryKey,
  rewrapWithPassphrase,
  sha256Hex,
  toBase64,
  unwrapWithPassphrase,
  unwrapWithRecoveryKey,
} from './cloud-crypto';

// Fewer PBKDF2 rounds keep tests fast; production uses PBKDF2_ITERATIONS.
const FAST = 100_000;
const text = (value: string) => new TextEncoder().encode(value);

describe('cloud crypto', () => {
  it('compresses and restores bytes, and refuses oversized output', async () => {
    const json = text(JSON.stringify({ links: Array.from({ length: 500 }, (_, i) => ({ url: `https://example.test/${i}` })) }));
    const packed = await gzip(json);

    expect(packed.length).toBeLessThan(json.length / 4);
    expect(await gunzip(packed)).toEqual(json);
    await expect(gunzip(packed, 100)).rejects.toThrow('larger than');
    await expect(gunzip(text('not gzip'))).rejects.toThrow('could not be decompressed');
  });

  it('hashes like the server (SHA-256 hex)', async () => {
    expect(await sha256Hex(text('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('round-trips base64 and recovery keys', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);

    const key = formatRecoveryKey(bytes);
    expect(key).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){12}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(parseRecoveryKey(key)).toEqual(bytes);
    expect(parseRecoveryKey(key.toLowerCase().replace(/-/g, ' '))).toEqual(bytes);
    expect(() => parseRecoveryKey('ABCD-EFGH')).toThrow(CloudKeyError);
  });

  it('wraps one data key for the passphrase and the recovery key', async () => {
    const { bundle, dataKey, recoveryKey } = await createKeyBundle('correct horse battery', FAST);

    expect(KeyBundleSchema.parse(bundle)).toEqual(bundle);
    expect(JSON.stringify(bundle)).not.toContain(toBase64(dataKey));
    expect(await unwrapWithPassphrase(bundle, 'correct horse battery')).toEqual(dataKey);
    expect(await unwrapWithRecoveryKey(bundle, recoveryKey)).toEqual(dataKey);
    await expect(unwrapWithPassphrase(bundle, 'wrong horse battery')).rejects.toBeInstanceOf(CloudKeyError);
  });

  it('refuses short passphrases', async () => {
    await expect(createKeyBundle('short', FAST)).rejects.toThrow('at least 10');
  });

  it('changes the passphrase without changing the data key or recovery key', async () => {
    const { bundle, dataKey, recoveryKey } = await createKeyBundle('first passphrase', FAST);

    const next = await rewrapWithPassphrase(bundle, dataKey, 'second passphrase');

    expect(next.recovery).toEqual(bundle.recovery);
    expect(next.kdf.salt).not.toBe(bundle.kdf.salt);
    expect(await unwrapWithPassphrase(next, 'second passphrase')).toEqual(dataKey);
    expect(await unwrapWithRecoveryKey(next, recoveryKey)).toEqual(dataKey);
    await expect(unwrapWithPassphrase(next, 'first passphrase')).rejects.toBeInstanceOf(CloudKeyError);
  });

  it('encrypts backups so only the data key opens them', async () => {
    const { dataKey } = await createKeyBundle('my long passphrase', FAST);
    const other = crypto.getRandomValues(new Uint8Array(32));
    const plain = text('{"format":"linkshelf-backup"}');

    const sealed = await encryptPayload(dataKey, plain);

    expect(new TextDecoder().decode(sealed.subarray(0, 4))).toBe('LSE1');
    expect(new TextDecoder().decode(sealed)).not.toContain('linkshelf-backup');
    expect(await decryptPayload(dataKey, sealed)).toEqual(plain);
    await expect(decryptPayload(other, sealed)).rejects.toBeInstanceOf(CloudKeyError);

    const tampered = sealed.slice();
    tampered[tampered.length - 1] ^= 1;
    await expect(decryptPayload(dataKey, tampered)).rejects.toBeInstanceOf(CloudKeyError);
    await expect(decryptPayload(dataKey, plain)).rejects.toThrow('not an end-to-end encrypted');
  });
});
