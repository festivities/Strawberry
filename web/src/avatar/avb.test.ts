import { describe, expect, it } from 'vitest';
import { parseAvb, sampleAvbNode } from './avb';

function buildSyntheticAvb(): ArrayBuffer {
  // 1 node ("head", parent "chest"), hasTranslate=true, hasScale=false, hasFlip=false, hasExtra=false
  // Header: 12B
  // Node fixed: 33B + 20B = 53B
  // Rot keys: 2B + 2*8B = 18B (key0: dur=0, val=10; key1: dur=1, delta=20 => 30 at t=1)
  // Trans keys: 2B + 2*12B = 26B (key0: dur=0, x=5, y=2; key1: dur=2, dx=10, dy=-4)
  const buf = new ArrayBuffer(12 + 53 + 18 + 26);
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);

  view.setUint16(0, 1, true); // nodeCount = 1
  bytes[2] = 0; // isBase
  bytes[3] = 0; // hasScale
  bytes[4] = 1; // hasTranslate
  bytes[5] = 0; // hasFlip
  bytes[6] = 0; // hasExtra

  let o = 12;
  const writeStr = (s: string, offset: number) => {
    for (let i = 0; i < s.length; i++) bytes[offset + i] = s.charCodeAt(i);
  };
  writeStr('head', o);
  writeStr('chest', o + 16);
  o += 33;

  view.setFloat32(o, 12.5, true); // px
  view.setFloat32(o + 4, 34.0, true); // py
  view.setFloat32(o + 8, 0, true);
  view.setFloat32(o + 12, 0.5, true); // ax
  view.setFloat32(o + 16, 0.25, true); // ay
  o += 20;

  // Rotation keys
  view.setUint16(o, 2, true);
  o += 2;
  view.setFloat32(o, 0.0, true);
  view.setFloat32(o + 4, 10.0, true);
  o += 8;
  view.setFloat32(o, 1.0, true);
  view.setFloat32(o + 4, 20.0, true);
  o += 8;

  // Translate keys
  view.setUint16(o, 2, true);
  o += 2;
  view.setFloat32(o, 0.0, true);
  view.setFloat32(o + 4, 5.0, true);
  view.setFloat32(o + 8, 2.0, true);
  o += 12;
  view.setFloat32(o, 2.0, true);
  view.setFloat32(o + 4, 10.0, true);
  view.setFloat32(o + 8, -4.0, true);

  return buf;
}

describe('avb parser and CCRotateTo/CCRotateBy evaluator', () => {
  it('parses node geometry and accumulates relative delta keys accurately', () => {
    const avb = parseAvb(buildSyntheticAvb());
    const head = avb.nodes.get('head');
    expect(head).toBeDefined();
    expect(head?.parent).toBe('chest');
    expect(head?.px).toBeCloseTo(12.5);
    expect(head?.py).toBeCloseTo(34.0);
    expect(head?.ax).toBeCloseTo(0.5);
    expect(head?.ay).toBeCloseTo(0.25);

    const p0 = sampleAvbNode(head, 0.0);
    expect(p0.rot).toBeCloseTo(10);
    expect(p0.dx).toBeCloseTo(5);
    expect(p0.dy).toBeCloseTo(2);

    const pMid = sampleAvbNode(head, 0.5);
    expect(pMid.rot).toBeCloseTo(20); // 10 + 0.5 * 20
    expect(pMid.dx).toBeCloseTo(7.5); // 5 + (0.5/2) * 10
    expect(pMid.dy).toBeCloseTo(1.0); // 2 + (0.5/2) * -4

    const pRev = sampleAvbNode(head, 0.5, true);
    expect(pRev.rot).toBeCloseTo(-20);
    expect(pRev.dx).toBeCloseTo(-7.5);
    expect(pRev.dy).toBeCloseTo(1.0);
  });

  it('moves the back-hair node with the head in clips, but not in the base rig', () => {
    const clip = parseAvb(buildSyntheticAvb());
    expect(sampleAvbNode(clip.nodes.get('none_head'), 0.5)).toEqual(sampleAvbNode(clip.nodes.get('head'), 0.5));
    const base = buildSyntheticAvb();
    new Uint8Array(base)[2] = 1;
    expect(parseAvb(base).nodes.has('none_head')).toBe(false);
  });

  it('prefers the native 8-byte AVB footer totalDuration over track sums (_OpenAVBFile 0x299efdc)', () => {
    const core = new Uint8Array(buildSyntheticAvb());
    const withFooter = new ArrayBuffer(core.byteLength + 8);
    new Uint8Array(withFooter).set(core, 0);
    const dv = new DataView(withFooter, core.byteLength);
    dv.setFloat32(0, 1 / 30, true); // frameTime
    dv.setFloat32(4, 9.333, true); // totalDuration
    expect(parseAvb(withFooter).duration).toBeCloseTo(9.333, 3);
  });
});
