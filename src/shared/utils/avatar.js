/**
 * Avatar URL normalization & initials utilities.
 * Converts expired R2 presigned URLs to permanent `/api/media/stream?path=...`
 * routes and attaches the user's access token so `<img>` elements authenticate cleanly.
 */

export function getStoredAccessToken() {
  try {
    return (
      localStorage.getItem('bis_access_token') ||
      sessionStorage.getItem('bis_access_token') ||
      ''
    );
  } catch {
    return '';
  }
}

export function getInitials(name = '', fallback = 'BU') {
  const cleaned = String(name || '')
    .replace(/\([^)]*\)/g, '')
    .trim();
  if (!cleaned) return fallback;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function normalizeR2PathFromUrl(rawUrl = '') {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  if (url.startsWith('/api/media/stream')) {
    try {
      const parsed = new URL(url, window.location.origin);
      return parsed.searchParams.get('path') || '';
    } catch {
      return '';
    }
  }
  // Convert Cloudflare R2 presigned URLs (which expire after 7 days) to canonical stream path
  if (/\.r2\.cloudflarestorage\.com\//i.test(url)) {
    try {
      const parsed = new URL(url);
      const segments = parsed.pathname.split('/').filter(Boolean);
      // Drop bucket prefix (e.g. "bis-education-media/chat-media/...")
      if (segments.length >= 2) {
        const knownBuckets = new Set([
          'chat-media',
          'bis-chat-media',
          'bis-avatars',
          'avatars',
          'library-books',
          'course-books',
          'catalog-books',
          'bis-library',
          'homework-uploads',
        ]);
        const rel = knownBuckets.has(segments[0])
          ? segments.join('/')
          : segments.slice(1).join('/');
        return decodeURIComponent(rel);
      }
    } catch {
      return '';
    }
  }
  return '';
}

export function resolveAvatarUrl(rawUrl = '') {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  // Reject stale external placeholder images
  if (/images\.unsplash\.com/i.test(url)) return '';
  if (/^(data:|blob:)/i.test(url)) return url;

  const r2Path = normalizeR2PathFromUrl(url);
  if (r2Path) {
    const token = getStoredAccessToken();
    const params = new URLSearchParams({ path: r2Path });
    if (token) params.set('token', token);
    return `/api/media/stream?${params.toString()}`;
  }

  if (url.startsWith('/api/media/stream')) {
    const token = getStoredAccessToken();
    if (!token || /[?&]token=/.test(url)) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}token=${encodeURIComponent(token)}`;
  }

  return url;
}

