const CDN_ELIGIBLE_HOSTS = new Set([
  'play-static.line-scdn.net',
  'play-static.line-apps.com',
  'obs.line-scdn.net',
]);

/**
 * Remaps LINE static asset URLs or relative paths to either the operator's CDN host
 * (mirroring Raspberry's --cdn-host allowlist) or Strawberry's same-origin bridge.
 * Keeps /notice/ and /v4/ off the CDN per CONTRACT.md §1.3.
 */
export function resolveAssetUrl(rawUrl: string, cdnHost: string): string {
  const cleanCdn = cdnHost.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return '';
  }

  let pathname: string;
  let search = '';
  let host = '';

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      host = parsed.hostname.toLowerCase();
      pathname = parsed.pathname;
      search = parsed.search;
    } catch {
      return trimmed;
    }
  } else {
    const qIdx = trimmed.indexOf('?');
    if (qIdx >= 0) {
      pathname = trimmed.slice(0, qIdx);
      search = trimmed.slice(qIdx);
    } else {
      pathname = trimmed;
    }
    if (!pathname.startsWith('/')) {
      pathname = '/' + pathname;
    }
    host = 'play-static.line-scdn.net';
  }

  const isMutableOrNotice =
    pathname.startsWith('/notice/') ||
    pathname.startsWith('/img/read/notice/') ||
    pathname.startsWith('/img/read/lineplay/') ||
    pathname.startsWith('/lineplay/') ||
    pathname.startsWith('/r/lineplay/') ||
    pathname.startsWith('/cherry/avatar/') ||
    pathname.startsWith('/v4/') ||
    pathname.startsWith('/v2/') ||
    pathname.startsWith('/api/');

  if (cleanCdn && !isMutableOrNotice && CDN_ELIGIBLE_HOSTS.has(host)) {
    return `https://${cleanCdn}${pathname}${search}`;
  }

  return `${pathname}${search}`;
}
