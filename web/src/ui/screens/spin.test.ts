import { expect, it } from 'vitest';
import { slotTurn } from './spin';

it('stops with the middle of the won slot under the arrow', () => {
  for (let p = 1; p <= 8; p++) {
    const centre = (p - 0.5) * 45;
    expect((slotTurn(p) + centre) % 360).toBe(0);
  }
});
