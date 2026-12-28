import { expect, it } from 'vitest';
import { evaluateAniprojSymbol, type AnProp, type AnSymbol } from './aniproj';

const prop = (p: Partial<AnProp>): AnProp => ({ frame: 0, sym: '', keep: -1, blend: 0, px: 0, py: 0, bx: 0, by: 0, rot: 0, cr: 255, cg: 255, cb: 255, ca: 255, interp: null, ...p });

it('tilts a picture that carries a skew, as the faces on the Circle sign do', () => {
  const layer = { index: 0, procs: [{ key: 0, props: [prop({ sym: 'face.png' })] }, { key: 6, props: [prop({ px: 0, py: 45 })] }] };
  const symbols = new Map<string, AnSymbol>([['IA_4', { name: 'IA_4', totalFrames: 10, frameTimeMs: 32, layers: [layer] }]]);
  const [{ m }] = evaluateAniprojSymbol(symbols, 'IA_4', 0);
  // One to the right goes one up (y points down here); up and down stay as they are.
  expect(m.map((v) => Math.round(v * 1000) / 1000 + 0)).toEqual([1, 0, 0, -1, 1, 0]);
});
