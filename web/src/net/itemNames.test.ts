import { afterEach, expect, it, vi } from 'vitest';
import { ITEM_NAME_CHUNK, itemName, loadItemNames, searchRows } from './itemNames';

afterEach(() => vi.unstubAllGlobals());

it('finds items by every word of a looked-up or given name, once each, and by exact 9-char code', async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ A: 'Pink Ribbon Dress', B: 'Blue Dress' })));
  vi.stubGlobal('fetch', fetch);
  await loadItemNames(['A', 'B']);
  await loadItemNames(['A', 'B']);
  expect(fetch).toHaveBeenCalledTimes(1);
  const rows = [
    { itemCode: 'A' },
    { itemCode: 'B', name: '' },
    { itemCode: 'A' },
    { itemCode: 'C', name: 'Dress up doll' },
    { itemCode: 'CUHA00099' },
  ];
  expect(searchRows(rows, ' dress  PINK').map((r) => r.itemCode)).toEqual(['A']);
  expect(searchRows(rows, 'dress').map((r) => r.itemCode)).toEqual(['A', 'B', 'C']);
  expect(searchRows(rows, 'cuha00099').map((r) => r.itemCode)).toEqual(['CUHA00099']);
});

it('deduplicates and chunks large catalogs into bounded /api/item-names requests so >20k shops succeed', async () => {
  const chunkSizes: number[] = [];
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    const batch = JSON.parse(String(init?.body ?? '[]')) as string[];
    chunkSizes.push(batch.length);
    const out: Record<string, string> = {};
    for (const c of batch) out[c] = `Item ${c}`;
    return new Response(JSON.stringify(out));
  });
  vi.stubGlobal('fetch', fetch);

  const total = ITEM_NAME_CHUNK * 2 + 123;
  const codes: string[] = [];
  for (let i = 0; i < total; i++) {
    codes.push(`CUTO${String(i).padStart(5, '0')}`);
  }
  // Include duplicates to verify deduplication before chunking.
  codes.push(codes[0], codes[1], codes[total - 1]);

  await loadItemNames(codes);
  expect(chunkSizes).toEqual([ITEM_NAME_CHUNK, ITEM_NAME_CHUNK, 123]);
  expect(itemName({ itemCode: 'CUTO00000' })).toBe('Item CUTO00000');
  expect(itemName({ itemCode: codes[total - 1] })).toBe(`Item ${codes[total - 1]}`);
});
