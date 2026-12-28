/** Content versions as the server announces them. They are part of every download address, so cached files never go stale. */
let versions: Record<string, string> = {};
let loading: Promise<void> | null = null;

export function loadVersions(): Promise<void> {
  loading ??= fetch('/notice/adr/checkresource2.json', { credentials: 'same-origin' })
    .then((r) => r.json())
    .then((d: { adr?: Record<string, string>; resource?: Record<string, Record<string, string>> }) => {
      versions = d.resource?.[d.adr?.['10.1.0.0'] ?? ''] ?? {};
    })
    .catch(() => {
      loading = null; // asked again next time
    });
  return loading;
}

export const resourceVersion = (kind: 'animation' | 'sound', fallback = '1'): string =>
  (versions[kind] || fallback).padStart(5, '0');
export const animationUrl = (path: string): string => `/arts_animation_en_${resourceVersion('animation')}/${path}`;
