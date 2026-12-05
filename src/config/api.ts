import { NativeModules, Platform } from 'react-native';

const DEFAULT_BACKEND_PORT = 4000;
const PRODUCTION_APP_DOMAIN = 'https://www.cnufree.com';

function extractMetroHost(): string | null {
  try {
    const scriptUrl: unknown = NativeModules?.SourceCode?.scriptURL;
    if (typeof scriptUrl !== 'string' || !scriptUrl) {
      return null;
    }
    const match = scriptUrl.match(/^https?:\/\/([^/:?#]+)/i);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

export function resolveApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.hostname) {
      return `http://${window.location.hostname}:${DEFAULT_BACKEND_PORT}/api`;
    }
    return `http://localhost:${DEFAULT_BACKEND_PORT}/api`;
  }

  const metroHost = extractMetroHost();
  if (metroHost) {
    if (
      Platform.OS === 'android' &&
      (metroHost === 'localhost' || metroHost === '127.0.0.1')
    ) {
      return `http://10.0.2.2:${DEFAULT_BACKEND_PORT}/api`;
    }
    return `http://${metroHost}:${DEFAULT_BACKEND_PORT}/api`;
  }

  if (Platform.OS === 'android') {
    return `http://10.0.2.2:${DEFAULT_BACKEND_PORT}/api`;
  }

  return `http://localhost:${DEFAULT_BACKEND_PORT}/api`;
}

/**
 * Resolves the public-facing base URL used for shareable profile & schedule links.
 * - Uses `EXPO_PUBLIC_APP_URL` when explicitly configured (e.g., https://www.cnufree.com in production).
 * - In local web development without an explicit env override, uses `window.location.origin`
 *   (e.g., http://localhost:8082) so copied links work immediately during local testing.
 * - Falls back to the production domain otherwise.
 */
export function resolvePublicAppBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }

  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    window.location?.origin
  ) {
    return window.location.origin.replace(/\/+$/, '');
  }

  return PRODUCTION_APP_DOMAIN;
}

/**
 * Returns the canonical production URL (configurable via EXPO_PUBLIC_APP_URL)
 * for display alongside local testing URLs when running on localhost.
 */
export function resolveProductionAppBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  return PRODUCTION_APP_DOMAIN;
}

export function buildProfileShareUrl(username: string, useProductionDomain = false): string {
  const cleanUsername = (username || '').trim().replace(/^@+/, '');
  const base = useProductionDomain
    ? resolveProductionAppBaseUrl()
    : resolvePublicAppBaseUrl();
  return `${base}/profile/${encodeURIComponent(cleanUsername)}`;
}

export function buildSharedScheduleUrl(token: string, useProductionDomain = false): string {
  const cleanToken = (token || '').trim();
  const base = useProductionDomain
    ? resolveProductionAppBaseUrl()
    : resolvePublicAppBaseUrl();
  return `${base}/shared/${encodeURIComponent(cleanToken)}`;
}

export const API_BASE_URL = resolveApiBaseUrl();
export const PUBLIC_APP_BASE_URL = resolvePublicAppBaseUrl();
