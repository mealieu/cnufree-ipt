import { NativeModules, Platform } from 'react-native';

const DEFAULT_BACKEND_PORT = 4000;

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

export const API_BASE_URL = resolveApiBaseUrl();
