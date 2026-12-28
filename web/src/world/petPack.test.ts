import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IsoActor } from './isoView';
import { PetPack, ownerDoes, type PetScene } from './petPack';
import type { PetSprites } from './pets';

afterEach(() => vi.restoreAllMocks());

const CLIPS = ['idle', 'walk', 'run', 'happy', 'secret'];
function pack(over: Partial<PetScene> = {}) {
  const me = { aid: '7', px: 100, py: 100, dir: 1, route: [], appearance: { items: [] }, action: null } as unknown as IsoActor;
  const sent: unknown[] = [];
  const art = { about: () => ({ clips: CLIPS, brain: null, pace: 0.2, wide: 130, tall: 77.5 }), seconds: () => 1 } as unknown as PetSprites;
  const pets = new PetPack(
    art,
    {
      rate: 1,
      actor: (aid) => (aid === '7' ? me : undefined),
      isMe: (aid) => aid === '7',
      way: (_from, to) => [to],
      freeSpot: () => ({ px: 0, py: 0 }),
      went: (p, to, speed, clip) => sent.push(['went', p.id, to, speed, clip]),
      posed: (p, clip) => sent.push(['posed', p.id, clip]),
      ...over,
    },
    () => Promise.reject(new Error('no file')),
  );
  return { pets, me, sent };
}

describe('pets of a scene', () => {
  it('knows what an owner does from the clip', () => {
    expect(['sit_chair_idle', 'fish_wait', 'lie_idle', 'heart_get', 'highfive', 'nfish_wait', 'hello', ''].map(ownerDoes)).toEqual(['sit', 'sit', 'sleep', 'happy', 'highfive', 'idle', 'idle', 'idle']);
  });

  it('runs after its owner at its own pace, stops before them, and says so', () => {
    const { pets, me, sent } = pack({ rate: 1.4 });
    pets.put({ id: 'a', owner: '7', code: 'PUPE0000G' });
    pets.step(0, 0);
    expect(sent).toEqual([['posed', 'a', 0]]);
    me.px = 300;
    pets.step(0, 1000); // the clip is over
    pets.step(0, 1001);
    expect(sent.at(-1)).toEqual(['went', 'a', { px: 300, py: 60 }, 70, 2]);
    pets.step(1, 2001);
    expect([...pets.loose()][0].px).toBeCloseTo(100 + 70 * (200 / Math.hypot(200, 40)));
  });

  it('is ridden: goes with its owner, whose pace it sets until they get off', () => {
    const { pets, me } = pack();
    pets.put({ id: 'a', owner: '7', code: 'PUPE0000G', rideable: true });
    pets.step(0, 0);
    expect(pets.touch({ id: 'a', owner: '7', code: '' })?.id).toBe('a');
    pets.ride('7', 'a', true);
    me.px = 500;
    pets.step(0.1, 100);
    expect(pets.mount('7')?.id).toBe('a');
    expect(me.speed).toBe(50);
    expect([...pets.loose()]).toHaveLength(0);
    pets.ride('7', 'a', false);
    expect(me.speed).toBeUndefined();
    expect([...pets.loose()][0].px).toBe(500);
  });

  it("goes where its owner's game says in a party, and leaves with its owner", () => {
    const { pets, sent } = pack({ actor: (aid) => (aid === '7' ? undefined : ({ aid, px: 0, py: 0, route: [], appearance: { items: [] } } as unknown as IsoActor)) });
    pets.put({ id: 'b', owner: '9', code: 'PUPE0000G', led: true });
    pets.put({ id: 'gone', owner: '7', code: 'PUPE0000G' });
    pets.led('9', 'b', 2, { to: { px: 50, py: 0 }, speed: 50 });
    pets.step(0.5, 500);
    const [pet, ...rest] = [...pets.loose()];
    expect(rest).toHaveLength(0);
    expect([pet.px, pet.clip]).toEqual([25, 'run']);
    pets.led('9', 'b', 3, undefined, 2);
    expect([pet.clip, pet.dir]).toEqual(['happy', 2]);
    expect(sent).toHaveLength(0);
  });
});
