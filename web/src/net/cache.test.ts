import { describe, expect, it } from 'vitest';
import { tidy } from './cache';

describe('assets kept on the device', () => {
  it('drops the oldest once there are too many', async () => {
    let kept = Array.from({ length: 12 }, (_, i) => ({ url: `/${i}` }) as Request);
    const cache = { keys: async () => [...kept], delete: async (k: Request) => ((kept = kept.filter((x) => x !== k)), true) } as unknown as Cache;
    await tidy(cache, 12, 5);
    expect(kept).toHaveLength(12);
    await tidy(cache, 11, 5);
    expect(kept.map((k) => k.url)).toEqual(['/7', '/8', '/9', '/10', '/11']);
  });
});
