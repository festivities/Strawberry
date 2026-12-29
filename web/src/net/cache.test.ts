import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssetCache, tidy } from './cache';

describe('assets kept on the device', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('drops the oldest once there are too many', async () => {
    let kept = Array.from({ length: 12 }, (_, i) => ({ url: `/${i}` }) as Request);
    const cache = { keys: async () => [...kept], delete: async (k: Request) => ((kept = kept.filter((x) => x !== k)), true) } as unknown as Cache;
    await tidy(cache, 12, 5);
    expect(kept).toHaveLength(12);
    await tidy(cache, 11, 5);
    expect(kept.map((k) => k.url)).toEqual(['/7', '/8', '/9', '/10', '/11']);
  });

  it('does not pin Cache-Control: no-store fallback images in memory', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        return new Response(new Uint8Array([calls]), {
          status: 200,
          headers: { 'Cache-Control': 'no-store' },
        });
      }),
    );
    const cache = new AssetCache();
    const first = new Uint8Array(await cache.fetchBuffer('/cherry/avatar/1-stale.png'));
    const second = new Uint8Array(await cache.fetchBuffer('/cherry/avatar/1-stale.png'));
    expect(calls).toBe(2);
    expect(first[0]).toBe(1);
    expect(second[0]).toBe(2);
  });
});
