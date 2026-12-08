/**
 * Native-safe API base resolver for Web, Capacitor (Android/iOS), and Tauri (Windows/macOS).
 * - On web browser (http/https), relative `/api/...` paths work out-of-the-box.
 * - Inside packaged Capacitor/Tauri shells, set `VITE_API_BASE_URL` in `.env` to your
 *   deployed BIS backend URL (e.g. https://api.bis-school.uz) and every API/WS request
 *   resolves seamlessly.
 */

export function isNativeRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  return Boolean(
    w.__TAURI__ ||
      w.__TAURI_INTERNALS__ ||
      w.Capacitor?.isNativePlatform?.() ||
      window.location.protocol === 'capacitor:' ||
      window.location.protocol === 'tauri:'
  );
}

export function getApiBaseUrl(): string {
  const configured = String((import.meta as any)?.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  return '';
}

export function resolveApiUrl(path: string): string {
  const clean = String(path || '');
  if (!clean || /^https?:\/\//i.test(clean)) return clean;
  const base = getApiBaseUrl();
  if (!base) return clean;
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
}

export interface WsLocationLike {
  protocol?: string;
  host?: string;
}

/**
 * Pure WebSocket URL builder that works seamlessly on Web, Capacitor (Android/iOS),
 * Tauri (Windows/macOS), and Node.js unit tests:
 * - When `apiBaseUrl` is configured (`https://...` or `http://...`), converts it to `wss://` or `ws://`.
 * - Otherwise falls back to `locationObj` (`https:` -> `wss:`, else `ws:`).
 */
export function buildWebSocketUrl(
  apiBaseUrl: string,
  locationObj?: WsLocationLike | null,
  token?: string
): string {
  const cleanBase = String(apiBaseUrl || '').trim().replace(/\/+$/, '');
  const query = token ? `?token=${encodeURIComponent(token)}` : '';

  if (cleanBase && /^https?:\/\//i.test(cleanBase)) {
    const wsBase = cleanBase
      .replace(/^https:\/\//i, 'wss://')
      .replace(/^http:\/\//i, 'ws://');
    return `${wsBase}/api/ws${query}`;
  }

  if (cleanBase && /^wss?:\/\//i.test(cleanBase)) {
    return `${cleanBase}/api/ws${query}`;
  }

  const proto = locationObj?.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = String(locationObj?.host || 'localhost:3000').trim();
  return `${proto}//${host}/api/ws${query}`;
}

