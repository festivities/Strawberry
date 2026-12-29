import { afterEach, expect, it, vi } from 'vitest';
import { sell } from './sell';

afterEach(() => vi.unstubAllGlobals());

const rows = Array.from({ length: 464 }, (_, i) => ({ code: `CUHA${i}`, seq: String(i), price: 175 }));
const answers = (...status: number[]) => {
  const sent: number[][] = [];
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).recycleItems.map((r: { invenSeq: number }) => r.invenSeq));
    return new Response('{"result":{"balance":1}}', { status: status[sent.length - 1] ?? 200 });
  });
  return sent;
};

it('sells in hundreds, each thing once', async () => {
  const sent = answers();
  await sell('closet', rows);
  expect(sent.map((s) => s.length)).toEqual([100, 100, 100, 100, 64]);
  expect(sent.flat()).toEqual(rows.map((r) => Number(r.seq)));
});

it('stops at a refusal and says so', async () => {
  const sent = answers(200, 400);
  await expect(sell('interior', rows)).rejects.toThrow();
  expect(sent.length).toBe(2);
});
