import { describe, expect, it } from 'vitest';
import { BOARD, decodeResult, decodeStart, decodeTouch, noteUnder, noteY, timetable, updateRaiders } from './boss';
import { pbBytes, pbConcat, pbString, pbVarint } from './proto';

const chart = (notes: string) =>
  decodeStart(
    pbConcat(
      pbBytes(
        1,
        pbConcat(
          pbBytes(1, pbConcat(pbString(2, 'Leviathan'), pbVarint(4, 1000))),
          pbVarint(2, 10000),
          pbVarint(3, 45000),
          pbString(5, notes),
          pbBytes(6, pbBytes(1, pbConcat(pbVarint(1, 1), pbVarint(2, 3)))),
        ),
      ),
      pbVarint(2, 10),
      pbVarint(2, 11),
    ),
  );

describe('Boss Raid', () => {
  it('drops the notes one after the other', () => {
    const b = chart('1'.repeat(30));
    expect(b).toMatchObject({ time: 45, speed: 30, aids: ['10', '11'], boss: { name: 'Leviathan', maxHp: 1000 } });
    expect(b.notes[1].at).toBeCloseTo(43 / 30);
    expect(b.notes[29].at).toBeLessThan(b.time);
    expect(b.notes[0].max).toBe(3);
  });

  it('skips the characters a tall note covers and never lets an invisible one be hit', () => {
    const notes = timetable('2901', 30, new Map([[1, 3]]));
    expect(notes.map((n) => [n.index, n.height, n.max])).toEqual([[0, 84, 5], [2, 42, 0], [3, 42, 3]]);
  });

  it('counts a press only on the note under the float', () => {
    const b = chart('11');
    const t = b.notes[0].at + (BOARD + 1 - 60) / b.speed; // first note at 60..102, second at 103..145
    expect(noteY(b.notes[0], b.speed, t)).toBeCloseTo(60);
    expect(noteUnder(b, t, 70, 90)?.index).toBe(0);
    expect(noteUnder(b, t, 110, 90)).toBeNull();
    expect(noteUnder(b, t, 70, 50)).toBeNull();
    expect(noteUnder(b, 0, 70, 90)).toBeNull();
  });

  it('follows members, damage and the result', () => {
    const user = (aid: number, master: number, state: number) => pbConcat(pbVarint(1, aid), pbVarint(2, master), pbVarint(3, state), pbString(7, `P${aid}`));
    const one = updateRaiders([], pbBytes(2, user(10, 1, 2))).raiders;
    const two = updateRaiders(one, pbBytes(2, user(11, 0, 1))).raiders;
    expect(two.map((r) => [r.aid, r.master, r.ready])).toEqual([['10', true, true], ['11', false, false]]);
    const left = updateRaiders(two, pbConcat(pbVarint(1, 10), pbBytes(2, user(11, 1, 2))));
    expect(left).toMatchObject({ gone: '10', raiders: [{ aid: '11', master: true, ready: true }] });
    expect(decodeTouch(pbConcat(pbVarint(1, 1), pbBytes(2, pbVarint(1, 950)), pbBytes(3, pbConcat(pbVarint(1, 11), pbVarint(2, 50)))))).toEqual({ hit: true, hp: 950, aid: '11', damage: 50 });
    expect(decodeResult(pbConcat(pbVarint(1, 1), pbBytes(2, pbConcat(pbVarint(1, 11), pbVarint(2, 1), pbVarint(3, 30))), pbBytes(3, pbConcat(pbVarint(1, 6), pbVarint(3, 8)))))).toEqual({
      caught: true,
      ranks: [{ aid: '11', rank: 1, gems: 30 }],
      coins: 6,
      owned: 8,
    });
  });
});
