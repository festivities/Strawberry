import { describe, expect, it } from 'vitest';
import { dress, OWN } from './intro';

const own = Object.values(OWN);

describe('Cherry’s closet', () => {
  it('swaps a piece, and gives her own back when it comes off', () => {
    const shoes = dress(own, 'CUSH00227');
    expect(shoes).toEqual([OWN.HA, OWN.ON, OWN.AH, 'CUSH00227']);
    expect([...dress(shoes, 'CUSH00227')].sort()).toEqual([...own].sort());
  });

  it('keeps a dress apart from tops and bottoms', () => {
    const two = dress(dress(own, 'CUTO0012U'), 'CUPA000L1');
    expect(two).toEqual([OWN.HA, OWN.SH, OWN.AH, 'CUTO0012U', 'CUPA000L1']);
    expect(dress(two, 'CUON004HR')).toEqual([OWN.HA, OWN.SH, OWN.AH, 'CUON004HR']);
    expect(dress(dress(two, 'CUTO0012U'), 'CUPA000L1')).toContain(OWN.ON);
  });
});
