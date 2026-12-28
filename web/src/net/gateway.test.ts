import { describe, expect, it } from 'vitest';
import { decodeCirclePlayer, decodePoints } from './circleRoom';
import { decodeFrame, encodeFrame } from './gateway';
import { pbBytes, pbConcat, pbString, pbVarint } from './proto';

describe('gateway agent frames', () => {
  const sid = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  it('round-trips open and data frames of one agent only', () => {
    expect([...encodeFrame(8, sid)]).toEqual([0x47, 0x39, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(decodeFrame(8, encodeFrame(8, sid))).toBe('open');
    const data = encodeFrame(9, sid, 0x0123, new Uint8Array([9]));
    expect(decodeFrame(9, data)).toEqual({ msgid: 0x0123, body: new Uint8Array([9]) });
    expect(decodeFrame(8, data)).toBeNull();
    expect(decodeFrame(8, new Uint8Array([0x4d, 0x53]))).toBeNull();
  });
  it('reads a Circle player and the point state', () => {
    const av = pbConcat(pbString(2, 'Peach'), pbVarint(3, 0), pbString(9, '3'));
    const pos = pbConcat(pbVarint(1, 1), pbVarint(2, 2), pbVarint(3, 640), pbVarint(4, 320), pbVarint(5, 2));
    const p = decodeCirclePlayer(pbConcat(pbVarint(1, 11), pbBytes(2, av), pbBytes(3, pos), pbVarint(7, 2)));
    expect(p).toMatchObject({ aid: '11', name: 'Peach', gender: 'MALE', skin: '3', px: 640, py: 320, dir: 2 });
    expect(decodePoints(pbConcat(pbVarint(1, 2), pbVarint(2, 1), pbVarint(5, 90)))).toMatchObject({ reached: 2, claimed: 1, points: 90, canEarn: false });
  });
});
