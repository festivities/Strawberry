import { expect, it } from 'vitest';
import { ringAt } from './treasure';

it('lays the ring out as MarbleMain.plist does', () => {
  // CELL_01, CELL_08 (bottom right), CELL_15 (top right), CELL_22 (top left), CELL_28
  expect([0, 7, 14, 21, 27].map(ringAt)).toEqual([
    { x: 0, y: 0 },
    { x: 255.5, y: 0 },
    { x: 255.5, y: 255.5 },
    { x: 0, y: 255.5 },
    { x: 0, y: 36.5 },
  ]);
  expect(ringAt(28)).toEqual(ringAt(0));
});
