import { Platform } from 'react-native';

export interface PasswordRecoveryLinkParams {
  accessToken?: string;
  refreshToken?: string;
  tokenHash?: string;
  error?: string;
  errorCode?: string;
  errorDescription?: string;
}

function parseParamString(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  const cleaned = raw.replace(/^[?#]/, '').trim();
  if (!cleaned) {
    return result;
  }

  for (const pair of cleaned.split('&')) {
    if (!pair) {
      continue;
    }
    const eqIdx = pair.indexOf('=');
    const rawKey = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
    const rawVal = eqIdx === -1 ? '' : pair.slice(eqIdx + 1);
    try {
      const key = decodeURIComponent(rawKey.replace(/\+/g, ' '));
      const value = decodeURIComponent(rawVal.replace(/\+/g, ' '));
      if (key) {
        result[key] = value;
      }
    } catch {
      if (rawKey) {
        result[rawKey] = rawVal;
      }
    }
  }

  return result;
}

/**
 * Parses a web URL or mobile deep link for Supabase password recovery parameters.
 * Supports:
 * - Implicit flow: /reset-password#access_token=...&refresh_token=...&type=recovery
 * - Token hash flow: /reset-password?token_hash=...&type=recovery
 * - Error redirects: /reset-password#error=access_denied&error_code=otp_expired&error_description=...
 * - Custom scheme deep links: cnufree://reset-password#...
 */
export function parsePasswordRecoveryUrl(
  url: string | null | undefined
): PasswordRecoveryLinkParams | null {
  if (!url || typeof url !== 'string') {
    return null;
  }

  const trimmed = url.trim();
  if (!trimmed) {
    return null;
  }

  const hashIdx = trimmed.indexOf('#');
  const beforeHash = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
  const hashPart = hashIdx === -1 ? '' : trimmed.slice(hashIdx + 1);

  const queryIdx = beforeHash.indexOf('?');
  const pathPart = queryIdx === -1 ? beforeHash : beforeHash.slice(0, queryIdx);
  const queryPart = queryIdx === -1 ? '' : beforeHash.slice(queryIdx + 1);

  const queryParams = parseParamString(queryPart);
  const hashParams = parseParamString(hashPart);
  const params: Record<string, string> = { ...queryParams, ...hashParams };

  const normalizedPath = pathPart.toLowerCase();
  const isResetPath =
    normalizedPath.includes('/reset-password') ||
    normalizedPath.startsWith('cnufree://reset-password');
  const isRecoveryType = params.type === 'recovery';

  if (!isResetPath && !isRecoveryType) {
    return null;
  }

  const accessToken = params.access_token || params.accessToken || undefined;
  const refreshToken = params.refresh_token || params.refreshToken || undefined;
  const tokenHash = params.token_hash || params.tokenHash || undefined;
  const error = params.error || undefined;
  const errorCode = params.error_code || params.errorCode || undefined;
  const errorDescription =
    params.error_description || params.errorDescription || undefined;

  return {
    accessToken,
    refreshToken,
    tokenHash,
    error,
    errorCode,
    errorDescription,
  };
}

export function buildResetRedirectUrl(): string {
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    window.location?.origin
  ) {
    return `${window.location.origin}/reset-password`;
  }
  return 'cnufree://reset-password';
}

export function clearRecoveryUrlFromBrowser(): void {
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    typeof window.history?.replaceState === 'function'
  ) {
    try {
      window.history.replaceState(null, '', '/');
    } catch {
      // Ignore history API restrictions
    }
  }
}
