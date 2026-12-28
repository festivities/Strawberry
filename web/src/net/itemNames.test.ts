import { afterEach, expect, it, vi } from 'vitest';
import { loadItemNames, searchRows } from './itemNames';

afterEach(() => vi.unstubAllGlobals());

it('finds items by every word of a looked-up or given name, once each', async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ A: 'Pink Ribbon Dress', B: 'Blue Dress' })));
  vi.stubGlobal('fetch', fetch);
  await loadItemNames(['A', 'B']);
  await loadItemNames(['A', 'B']);
  expect(fetch).toHaveBeenCalledTimes(1);
  const rows = [{ itemCode: 'A' }, { itemCode: 'B', name: '' }, { itemCode: 'A' }, { itemCode: 'C', name: 'Dress up doll' }, { itemCode: 'D' }];
  expect(searchRows(rows, ' dress  PINK').map((r) => r.itemCode)).toEqual(['A']);
  expect(searchRows(rows, 'dress').map((r) => r.itemCode)).toEqual(['A', 'B', 'C']);
});
