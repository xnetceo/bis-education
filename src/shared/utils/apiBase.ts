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
