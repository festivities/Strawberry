import { expect, it } from 'vitest';
import { feedOrder, period } from './news';

it('puts up to three posts after each banner and leaves the rest out', () => {
  const n = (type: string, id: number) => ({ type, id });
  const list = [n('BANNERS', 1), n('BANNERS', 2), n('HEART_RECEIVE', 9), ...[11, 12, 13, 14].map((id) => n('DIARY_WRITE_SAVE', id))];
  expect(feedOrder(list).map((x) => x.id)).toEqual([1, 11, 12, 13, 2, 14]);
});

it('tells how long an event runs', () => {
  const from = new Date(2026, 11, 5, 14, 5).getTime();
  const to = new Date(2026, 11, 8, 0, 0).getTime();
  expect(period(from, to)).toBe('From 02:05 pm, Dec 5 to 12:00 am, Dec 8');
  expect(period(0, from)).toBe('Until 02:05 pm, Dec 5');
  expect(period()).toBe('');
});
