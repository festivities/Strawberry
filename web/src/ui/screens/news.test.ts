import { expect, it } from 'vitest';
import { feedOrder } from './news';

it('puts up to three posts after each banner and leaves the rest out', () => {
  const n = (type: string, id: number) => ({ type, id });
  const list = [n('BANNERS', 1), n('BANNERS', 2), n('HEART_RECEIVE', 9), ...[11, 12, 13, 14].map((id) => n('DIARY_WRITE_SAVE', id))];
  expect(feedOrder(list).map((x) => x.id)).toEqual([1, 11, 12, 13, 2, 14]);
});
