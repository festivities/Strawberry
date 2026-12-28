import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EffectSet } from '../avatar/effects';
import { GatherGame, gemSize, PondGame, type GatherHooks } from './gatherGame';

vi.mock('../audio/soundEngine', () => ({ soundEngine: { playSfx: () => undefined } }));
vi.mock('./isoView', () => ({ uiImage: () => null }));

const nothing = new Proxy({}, { get: () => () => undefined, set: () => true }) as CanvasRenderingContext2D;
const art = { draw: () => undefined, duration: () => 1000 } as unknown as EffectSet;
const at = { x: 0, y: 0, top: 0 };
let told = 0;
let over: boolean[] = [];
const hooks = (): GatherHooks => ({ touch: async () => (told++, true), pose: () => undefined, over: (won) => over.push(won) });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
  [told, over] = [0, []];
});
afterEach(() => vi.useRealTimers());

const run = (g: GatherGame | PondGame, ms: number) => {
  for (let t = 0; t < ms; t += 20) {
    vi.advanceTimersByTime(20);
    g.draw(nothing, 320, 480, performance.now(), at, 1);
  }
};
const tap = (g: GatherGame) => (g.pointer('down', 0, 0, 1), g.pointer('up', 0, 0, 1));

it('wins the ore with three blows a row, each once the gem before stands', () => {
  const g = new GatherGame('ore', 2, 10_000, 0, art, hooks());
  tap(g);
  tap(g); // too soon
  expect(told).toBe(1);
  for (let i = 0; i < 2; i++) (run(g, 320), tap(g));
  run(g, 320);
  tap(g); // the avatar marvels
  expect(told).toBe(3);
  run(g, 1400);
  for (let i = 0; i < 3; i++) (tap(g), run(g, 320));
  expect([told, over]).toEqual([6, [true]]);
});

it('fills the bar of the tree by rubbing and gives up without a touch', () => {
  const g = new GatherGame('essence', 1, 1000, 100, art, hooks());
  g.pointer('down', 0, 0, 2);
  g.pointer('move', 100, 0, 2);
  expect(over).toEqual([]);
  g.pointer('move', 0, 0, 2);
  expect([told, over]).toEqual([1, [true]]);
  const idle = new GatherGame('essence', 1, 1000, 100, art, hooks());
  run(idle, 1100);
  expect(over).toEqual([true, false]);
});

it('catches the fish only between the bite and three seconds later', () => {
  const caught = new PondGame(0, art, hooks());
  run(caught, 3500 + 4600);
  caught.pointer('down');
  run(caught, 2000 + 1600);
  const early = new PondGame(0, art, hooks());
  run(early, 3600);
  early.pointer('down');
  run(early, 1600);
  const late = new PondGame(0, art, hooks());
  run(late, 3500 + 4500 + 3000 + 1700);
  expect([told, over]).toEqual([1, [true, false, false]]);
});

it('lets a gem overshoot before it settles', () => {
  expect([0, 110, 210, 400].map((ms) => Math.round(gemSize(ms) * 100))).toEqual([0, 108, 92, 100]);
});
