import { z } from 'zod';
import { BACKUP_SIZE_LIMIT_LABEL, MAX_BACKUP_BYTES } from './constants';

/**
 * Compression and Private (end-to-end) encryption for cloud backups, using only the
 * browser's WebCrypto and CompressionStream. The format is documented in the backend's
 * docs/cloud-backup.md; keep both in step.
 *
 * - Data key: 32 random bytes that encrypt every backup (AES-256-GCM).
 * - The data key is stored on the server only wrapped, once by a passphrase-derived key
 *   (PBKDF2-SHA-256) and once by a recovery key, so the server can never read backups.
 * - Encrypted backup bytes: "LSE1" ‖ 12-byte IV ‖ AES-GCM ciphertext.
 */

export const PBKDF2_ITERATIONS = 600_000;
export const MIN_PASSPHRASE_LENGTH = 10;
const MAGIC = new TextEncoder().encode('LSE1');
const IV_BYTES = 12;

type Bytes = Uint8Array<ArrayBuffer>;

/** A wrong passphrase or recovery key, or data that was changed. */
export class CloudKeyError extends Error {}

const Base64Schema = z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/);
const SealedSchema = z.strictObject({ iv: Base64Schema, ct: Base64Schema });

export const KeyBundleSchema = z.strictObject({
  version: z.literal(1),
  kdf: z.strictObject({
    name: z.literal('PBKDF2'),
    hash: z.literal('SHA-256'),
    iterations: z.number().int().min(100_000).max(10_000_000),
    salt: Base64Schema,
  }),
  passphrase: SealedSchema,
  recovery: SealedSchema,
});
export type KeyBundle = z.infer<typeof KeyBundleSchema>;

/**
 * Names the data key inside a bundle without revealing it. A new passphrase leaves the part wrapped by
 * the recovery key as it was, so this only changes when the data key itself is replaced.
 */
export function dataKeyId(bundle: KeyBundle): string {
  return bundle.recovery.ct;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(value: string): Bytes {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function randomBytes(length: number): Bytes {
  return crypto.getRandomValues(new Uint8Array(new ArrayBuffer(length)));
}

function copy(bytes: Uint8Array): Bytes {
  const out = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  out.set(bytes);
  return out;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', copy(bytes)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function gzip(bytes: Uint8Array): Promise<Bytes> {
  const stream = new Blob([copy(bytes)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Decompress, refusing output larger than the backup limit (a guard against decompression bombs). */
export async function gunzip(bytes: Uint8Array, limit = MAX_BACKUP_BYTES): Promise<Bytes> {
  const reader = new Blob([copy(bytes)]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new Error(`This cloud backup is larger than the ${BACKUP_SIZE_LIMIT_LABEL} limit and was not restored.`);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes(BACKUP_SIZE_LIMIT_LABEL)) throw error;
    throw new Error('This cloud backup could not be decompressed. It may be damaged.');
  }
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}

async function aesKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', copy(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function passphraseKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: copy(salt), iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function seal(key: CryptoKey, plaintext: Uint8Array): Promise<{ iv: string; ct: string }> {
  const iv = randomBytes(IV_BYTES);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, copy(plaintext)));
  return { iv: toBase64(iv), ct: toBase64(ct) };
}

async function open(key: CryptoKey, sealed: { iv: string; ct: string }): Promise<Bytes> {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(sealed.iv) }, key, fromBase64(sealed.ct)));
  } catch {
    throw new CloudKeyError('That passphrase or recovery key is not correct.');
  }
}

/* Recovery keys: 32 bytes shown as Crockford base32 in groups of four. */
const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function formatRecoveryKey(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += BASE32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out.match(/.{1,4}/g)!.join('-');
}

export function parseRecoveryKey(text: string): Bytes {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (!/^[0-9A-HJKMNP-TV-Z]{52}$/.test(clean)) throw new CloudKeyError('That recovery key is not complete. Check it and try again.');
  const bytes = new Uint8Array(new ArrayBuffer(32));
  let bits = 0, value = 0, index = 0;
  for (const char of clean) {
    value = (value << 5) | BASE32.indexOf(char); bits += 5;
    if (bits >= 8) { if (index < 32) bytes[index++] = (value >>> (bits - 8)) & 255; bits -= 8; }
  }
  return bytes;
}

/** Create a new data key and its bundle for a passphrase. The recovery key is shown once. */
export async function createKeyBundle(passphrase: string, iterations = PBKDF2_ITERATIONS): Promise<{ bundle: KeyBundle; dataKey: Bytes; recoveryKey: string }> {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) throw new CloudKeyError(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  const dataKey = randomBytes(32);
  const recovery = randomBytes(32);
  const salt = randomBytes(16);
  const bundle: KeyBundle = {
    version: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toBase64(salt) },
    passphrase: await seal(await passphraseKey(passphrase, salt, iterations), dataKey),
    recovery: await seal(await aesKey(recovery), dataKey),
  };
  return { bundle, dataKey, recoveryKey: formatRecoveryKey(recovery) };
}

export async function unwrapWithPassphrase(bundle: KeyBundle, passphrase: string): Promise<Bytes> {
  return open(await passphraseKey(passphrase, fromBase64(bundle.kdf.salt), bundle.kdf.iterations), bundle.passphrase);
}

export async function unwrapWithRecoveryKey(bundle: KeyBundle, recoveryKey: string): Promise<Bytes> {
  return open(await aesKey(parseRecoveryKey(recoveryKey)), bundle.recovery);
}

/** Protect the same data key with a new passphrase; the recovery key and every backup stay valid. */
export async function rewrapWithPassphrase(bundle: KeyBundle, dataKey: Uint8Array, passphrase: string, iterations = bundle.kdf.iterations): Promise<KeyBundle> {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) throw new CloudKeyError(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  const salt = randomBytes(16);
  return {
    ...bundle,
    kdf: { ...bundle.kdf, iterations, salt: toBase64(salt) },
    passphrase: await seal(await passphraseKey(passphrase, salt, iterations), dataKey),
  };
}

export async function encryptPayload(dataKey: Uint8Array, plaintext: Uint8Array): Promise<Bytes> {
  const iv = randomBytes(IV_BYTES);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(dataKey), copy(plaintext)));
  const out = new Uint8Array(new ArrayBuffer(MAGIC.length + IV_BYTES + ct.length));
  out.set(MAGIC, 0); out.set(iv, MAGIC.length); out.set(ct, MAGIC.length + IV_BYTES);
  return out;
}

export async function decryptPayload(dataKey: Uint8Array, payload: Uint8Array): Promise<Bytes> {
  if (payload.length <= MAGIC.length + IV_BYTES || !MAGIC.every((byte, i) => payload[i] === byte)) {
    throw new CloudKeyError('This is not an end-to-end encrypted LinkShelf backup.');
  }
  try {
    return new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: copy(payload.subarray(MAGIC.length, MAGIC.length + IV_BYTES)) },
      await aesKey(dataKey),
      copy(payload.subarray(MAGIC.length + IV_BYTES)),
    ));
  } catch {
    throw new CloudKeyError('This backup could not be decrypted with this account\'s key. It may be damaged or from another account.');
  }
}
