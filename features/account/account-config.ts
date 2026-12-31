import { normalizeApiBaseUrl } from '@/domain/account';

/**
 * The LinkShelf backend for this build: the live one in release builds, or WXT_API_BASE_URL when it is
 * set at build time (for example in .env.development). Null, or an empty value, hides every account feature.
 */
export const ACCOUNT_API_BASE_URL = normalizeApiBaseUrl(
  import.meta.env.WXT_API_BASE_URL ?? (import.meta.env.PROD ? 'https://linkshelf.space' : undefined));
