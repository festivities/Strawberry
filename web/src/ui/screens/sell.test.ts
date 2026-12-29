import { afterEach, expect, it, vi } from 'vitest';
import { excess, sell } from './sell';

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

it('organizes all but one of each thing, and nothing in use or dyed', () => {
  const r = (code: string, seq: number, more = {}) => ({ code, seq: String(seq), price: 1, ...more });
  const list = [r('A', 1), r('A', 2), r('A', 3), r('B', 4), r('C', 5, { inUse: true }), r('C', 6), r('D', 7, { dyed: true }), r('D', 8), r('E', 9, { dyed: true }), r('E', 10, { dyed: true })];
  expect(excess(list).map((x) => x.seq)).toEqual(['2', '3', '6', '8']);
});
