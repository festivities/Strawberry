import { describe, expect, it } from 'vitest';
import { pbBytes, pbConcat, pbFirstBytes, pbFirstNumber, pbString, pbVarint } from './proto';
import { decodeRaceInfo, decodeRaceResult, decodeRideShop, decodeTrack, racePosition } from './race';
import { deliverOrder, loadButlerOrder, openMemory } from './gardenItems';
import { ballAt, decodeKick, kickDegrees } from '../world/ball';

const point = (x: number, y: number) => pbConcat(pbVarint(1, x), pbVarint(2, y));

describe('Riding Pet Race', () => {
  it('reads the pets, the track and the result', () => {
    const stat = pbConcat(pbVarint(1, 30), pbVarint(2, 25), pbVarint(3, 20));
    const pet = pbConcat(pbVarint(1, 326400259), pbString(3, 'PUPE00077'), pbString(4, 'Duck'), pbBytes(7, stat));
    const user = pbConcat(pbBytes(1, pbConcat(pbVarint(5, 3), pbVarint(8, 2), pbString(9, 'Silver'))), pbBytes(2, pbConcat(pbVarint(1, 4), pbVarint(2, 5))));
    expect(decodeRaceInfo(pbConcat(pbVarint(2, 326400259), pbBytes(3, pet), pbBytes(5, user)))).toEqual({
      chosen: 326400259,
      pets: [{ id: 326400259, code: 'PUPE00077', name: 'Duck', power: 30, speed: 25, stamina: 20 }],
      level: 3,
      grade: 2,
      gradeName: 'Silver',
      tickets: 4,
      maxTickets: 5,
    });

    const area = (x: number) => pbConcat(pbVarint(1, x), pbVarint(2, 69), pbVarint(3, x), pbVarint(4, 69));
    const rider = pbConcat(pbBytes(4, area(75)), pbBytes(5, pbConcat(pbBytes(2, stat), pbString(3, 'PUPE00077'))), pbBytes(6, area(112)));
    expect(decodeTrack(pbConcat(pbBytes(2, rider), pbVarint(4, 1), pbVarint(4, 2), pbVarint(7, 90)))).toEqual({
      start: { tx: 75, ty: 69 },
      finish: { tx: 112, ty: 69 },
      pet: 'PUPE00077',
      speed: 25,
      seconds: 90,
      keys: [1, 2],
    });
    expect(decodeTrack(pbVarint(1, 1))).toBeNull();

    const pos = racePosition({ px: 10, py: 20 }, { px: 30, py: 40 }, 0, { tx: 111.9, ty: 69 }, 7, 25);
    expect(pbFirstNumber(pbFirstBytes(pos, 2)!, 1)).toBe(111);
    expect(pbFirstNumber(pos, 4)).toBe(7 ^ 25);

    const race = pbConcat(pbVarint(2, 1), pbVarint(3, 2), pbVarint(6, 1));
    expect(decodeRaceResult(pbConcat(pbBytes(1, race), pbBytes(4, pbConcat(pbVarint(2, 5), pbVarint(4, 3))), pbVarint(5, 15)))).toMatchObject({ rank: 1, level: 2, levelUp: true, tickets: 3, maxTickets: 5, points: 15 });
  });

  it('marks what the player already has in the Ride Exchange', () => {
    const row = (id: number, status: number) => pbBytes(7, pbConcat(pbVarint(1, id), pbString(3, 'CUTO00001'), pbVarint(7, 20), pbVarint(17, status)));
    const shop = decodeRideShop(pbConcat(pbBytes(1, pbConcat(pbVarint(1, 1), row(1, 0), row(2, 2))), pbBytes(2, pbConcat(pbVarint(1, 5), pbVarint(2, 45)))));
    expect(shop.points).toBe(45);
    expect(shop.offers.map((o) => o.owned)).toEqual([false, true]);
  });
});

describe('the ball of LINE Stadium', () => {
  const kick = decodeKick(
    pbConcat(pbVarint(1, 12), pbBytes(3, point(0, 0)), pbBytes(4, point(100, 0)), pbBytes(4, point(100, 90)), pbVarint(7, 4), pbVarint(8, 400), pbVarint(9, 200), pbVarint(9, 1000)),
  );
  it('rolls to the touchline, bounces on and comes to rest where the server says', () => {
    expect(kick).toMatchObject({ aid: '12', type: 4, delay: 400 });
    expect(ballAt(kick, 100)).toMatchObject({ px: 50, py: 0, height: 0 });
    expect(ballAt(kick, 200 + 350, 60)).toMatchObject({ px: 100, py: 30, height: 60 });
    expect(ballAt(kick, 200 + 700).py).toBeCloseTo(60);
    expect(ballAt(kick, 200 + 1600)).toMatchObject({ px: 100, py: 90, done: true });
  });
  it('is kicked the way the avatar faces', () => {
    for (const [dir, low] of [[0, 270], [1, 0], [2, 90], [3, 180]] as const) {
      expect(kickDegrees(dir, 0)).toBe(low);
      expect(kickDegrees(dir, 0.999)).toBe(low + 90);
    }
  });
});

describe('butler orders and memories', () => {
  it('reads an order or the refusal, and sends what was picked', async () => {
    const reward = pbConcat(pbVarint(3, 15), pbVarint(4, 106));
    const order = pbConcat(pbVarint(3, 20800003), pbVarint(4, 1800000000), pbVarint(5, 1), pbVarint(6, 3), pbBytes(7, reward));
    expect(await loadButlerOrder(async () => order, 1)).toEqual({ id: 20800003, end: 1800000000, stars: 2, count: 3, reward: { type: 106, amount: 15, name: '' } });
    expect(await loadButlerOrder(async () => pbVarint(1, 217116), 1)).toBe(217116);
    let sent = new Uint8Array(0);
    const paid = pbBytes(2, pbConcat(pbBytes(4, pbBytes(1, reward)), pbString(5, 'Thank you')));
    const got = await deliverOrder(async (_m, body) => ((sent = new Uint8Array(body)), paid), 9, 8, new Map([[120000, 3]]));
    expect(got).toMatchObject({ text: 'Thank you', reward: { amount: 15 } });
    expect([pbFirstNumber(sent, 1), pbFirstNumber(sent, 2)]).toEqual([9, 8]);
    expect([pbFirstNumber(pbFirstBytes(sent, 3)!, 2), pbFirstNumber(pbFirstBytes(sent, 3)!, 3)]).toEqual([120000, 3]);
  });
  it('reads the pages of a memory', async () => {
    const scene = pbConcat(pbString(4, 'cherry/butler/memory/a.png'), pbBytes(5, pbString(3, 'Welcome!')));
    expect(await openMemory(async () => pbBytes(4, scene), 1, 1)).toEqual([{ image: 'cherry/butler/memory/a.png', line: 'Welcome!' }]);
    expect(await openMemory(async () => pbVarint(1, 1), 1, 9)).toBeNull();
  });
});
