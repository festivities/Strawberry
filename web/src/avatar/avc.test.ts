import { expect, it } from 'vitest';
import { faceAt, parseAvc, parseAvcClip } from './avc';

it('reads faces, sounds and attachments by frame', () => {
  const name = 'set/01_symbol';
  const b = new DataView(new ArrayBuffer(100));
  let o = 0;
  const u8 = (n: number) => b.setInt8(o++, n);
  const u16 = (n: number) => b.setInt16((o += 2) - 2, n, true);
  u16(4);
  u8(1); [0, 0, 0].forEach(u8); u16(1); u16(120); u16(0); u16(0);
  u8(0);
  u8(0);
  u8(1); [2, -1, 3].forEach(u8); u16(0); u16(0); u16(1);
  u16(name.length);
  for (const c of name) u8(c.charCodeAt(0));
  u8(7); b.setFloat32(o, -4, true); b.setFloat32(o + 4, 22, true); o += 8; u16(-1000); u8(1);
  const frames = parseAvc(b.buffer.slice(0, o));
  expect(frames.map((f) => Math.round(f.at * 30))).toEqual([0, 3]);
  expect(frames[0].sounds).toEqual([120]);
  expect(frames[1].attached).toEqual([{ symbol: name, node: 7, x: -4, y: 22, z: -1000, times: 1 }]);
  expect(faceAt(frames, 0.05)).toEqual({ eye: 0, brow: 0, mouth: 0 });
  expect(faceAt(frames, 0.1)).toEqual({ eye: 2, brow: 0, mouth: 3 });
});

it('reads item-owned sounds and .aniproj attachments when itemAction is true', () => {
  const fxBack = '392_3_Magicbox59/00_idle_2_H';
  const fxFront = '392_3_Magicbox59/00_idle_1_H';
  const snd = 'magic_chime';
  const b = new DataView(new ArrayBuffer(256));
  let o = 0;
  const u8 = (n: number) => b.setUint8(o++, n);
  const i8 = (n: number) => b.setInt8(o++, n);
  const u16 = (n: number) => b.setUint16((o += 2) - 2, n, true);
  const i16 = (n: number) => b.setInt16((o += 2) - 2, n, true);
  const f32 = (n: number) => b.setFloat32((o += 4) - 4, n, true);
  const str = (s: string) => {
    u16(s.length);
    for (const c of s) u8(c.charCodeAt(0));
  };

  u16(3); // 3 frames
  // Frame 0: active, 0 sounds1, 0 particles, 0 anims1, 1 itemSound, 2 itemAnims (nodes 20 & 21)
  u8(1); i8(0); i8(0); i8(0);
  u16(0); u16(0); u16(0);
  u16(1); str(snd);
  u16(2);
  str(fxBack); u8(20); f32(0); f32(0); i16(0); u8(1);
  str(fxFront); u8(21); f32(2.5); f32(-3.5); i16(5); u8(0);
  // Frame 1: inactive
  u8(0);
  // Frame 2: active face change (verifies frame alignment after item sections)
  u8(1); i8(1); i8(-1); i8(2);
  u16(0); u16(0); u16(0);
  u16(0); u16(0);

  const clip = parseAvcClip(b.buffer.slice(0, o), true);
  const frames = clip.frames;
  expect(frames.map((f) => Math.round(f.at * 30))).toEqual([0, 2]);
  // Frame 2 is the last frame (count=3) and active => duration is (count - 1) / 30 (`OpenAVCFile` 0x29a3084).
  expect(clip.duration).toBeCloseTo(2 / 30, 5);
  expect(frames[0].attached).toEqual([
    { symbol: fxBack, node: 20, x: 0, y: 0, z: 0, times: 1, itemResource: true },
    { symbol: fxFront, node: 21, x: 2.5, y: -3.5, z: 5, times: 0, itemResource: true },
  ]);
  expect(faceAt(frames, 0.1)).toEqual({ eye: 1, brow: 0, mouth: 2 });
});

it('pads AVC clip duration to count/30 when the final frame is inactive (OpenAVCFile 0x29a3084)', () => {
  const b = new DataView(new ArrayBuffer(32));
  let o = 0;
  b.setUint16(o, 5, true); o += 2; // 5 frames (0..4)
  b.setUint8(o++, 1); b.setInt8(o++, 0); b.setInt8(o++, 0); b.setInt8(o++, 0);
  b.setUint16(o, 0, true); o += 2;
  b.setUint16(o, 0, true); o += 2;
  b.setUint16(o, 0, true); o += 2;
  for (let i = 1; i < 5; i++) b.setUint8(o++, 0); // frames 1..4 inactive
  const clip = parseAvcClip(b.buffer.slice(0, o));
  expect(clip.frames).toHaveLength(1);
  expect(clip.duration).toBeCloseTo(5 / 30, 5);
});
