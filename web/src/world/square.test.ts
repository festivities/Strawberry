import { describe, expect, it, vi } from 'vitest';
import { pbBytes, pbConcat, pbString, pbVarint } from '../net/proto';
import {
  SQUARE_DATA_BYTE1,
  SQUARE_ENTER_OK,
  SQUARE_OPEN_BYTE1,
  SQUARE_RELAY_OK,
  WHISPER_STEP_CONNECT,
  buildSquareDataFrame,
  decodeHighFiveAchieve,
  decodeHighFiveTargets,
  decodeSquareChat,
  decodeSquareEnter,
  decodeSquarePlayerInfo,
  decodeSquareRelayRoster,
  decodeSquareWhisper,
  decodeThemeList,
  encodeSquareMove,
  encodeSquareWhisper,
  type SquarePlayer,
} from '../net/squareWs';
import { NPC_FISHING_SPOT, NPC_RIDE, RIDE_SHOP, type SquareNpc } from '../net/fishing';
import { NPC_BALL } from './ball';
import { squarePxToTile, squareTileToPx } from './iso';
import { SquareRenderer } from './squareRenderer';
import { SquareController } from '../ui/squareView';

describe('Square isometric math and Agent 7 codecs', () => {
  it('matches Cherry Square.spawnPx across map sizes (N=120..220)', () => {
    // LINE City: N=160, spawn=(93,80) -> px=40*(160+93-80)=6920, py=20*(319-93-80)=2920
    const city = squareTileToPx(93, 80, 160);
    expect(city).toEqual({ px: 6920, py: 2920 });
    expect(squarePxToTile(city.px, city.py, 160)).toEqual({ tx: 93, ty: 80 });

    // Disney Square: N=220, spawn=(153,153)
    const disney = squareTileToPx(153, 153, 220);
    expect(disney).toEqual({ px: 40 * 220, py: 20 * (439 - 306) });
    expect(squarePxToTile(disney.px, disney.py, 220)).toEqual({ tx: 153, ty: 153 });

    // Lucky 7: N=120, spawn=(75,75)
    const l7 = squareTileToPx(75, 75, 120);
    expect(squarePxToTile(l7.px, l7.py, 120)).toEqual({ tx: 75, ty: 75 });
  });

  it('builds Agent 7 open/data framing bytes', () => {
    expect(SQUARE_OPEN_BYTE1).toBe(0x31);
    expect(SQUARE_DATA_BYTE1).toBe(0x30);
    const sid = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const frame = buildSquareDataFrame(sid, 18, pbVarint(1, 11));
    expect(frame[0]).toBe(0x47);
    expect(frame[1]).toBe(0x30);
    expect(frame[10]).toBe(0);
    expect(frame[11]).toBe(18);
  });

  it('decodes rc_themelist_res sorted by ThemeIndex', () => {
    const island = pbConcat(
      pbVarint(1, 6),
      pbVarint(2, 1),
      pbString(7, 'animation/world_icon/square_thum_island.png'),
      pbVarint(8, 5),
      pbString(9, 'Treasure Island'),
      pbVarint(11, 1),
      pbVarint(14, 1),
      pbVarint(16, 4),
      pbString(17, 'Treasure Island'),
    );
    const city = pbConcat(
      pbVarint(1, 1),
      pbVarint(2, 1),
      pbString(7, 'animation/world_icon/square_thum_city.png'),
      pbVarint(8, 0),
      pbString(9, 'LINE City'),
      pbVarint(11, 1),
      pbVarint(14, 1),
      pbVarint(16, 12),
      pbString(17, 'LINE City'),
    );
    const themes = decodeThemeList(pbConcat(pbBytes(1, island), pbBytes(1, city), pbVarint(3, 0)));
    expect(themes).toHaveLength(2);
    expect(themes[0].themeId).toBe(1);
    expect(themes[0].name).toBe('LINE City');
    expect(themes[0].userCount).toBe(12);
    expect(themes[1].themeId).toBe(6);
    expect(themes[1].codeSquareEnabled).toBe(true);
  });

  it('decodes rc_room_enter_res and rc_room_relaystart_res with avatar pet', () => {
    const enter = decodeSquareEnter(
      pbConcat(
        pbVarint(1, SQUARE_ENTER_OK),
        pbVarint(3, 4242),
        pbVarint(4, 6),
        pbString(6, '2108176000'),
      ),
    );
    expect(enter).toEqual({
      result: SQUARE_ENTER_OK,
      squareCode: 4242,
      themeId: 6,
      mapFile: '2108176000',
      npcs: [],
    });

    const petFeat = pbConcat(
      pbVarint(1, 501),
      pbVarint(2, 10),
      pbString(3, 'Mochi'),
      pbString(4, 'UPET0001'),
      pbString(5, 'UPET'),
    );
    const petBase = pbConcat(pbBytes(1, petFeat), pbVarint(2, 0));
    const avInfo = pbConcat(
      pbString(1, '10'),
      pbString(3, 'Berry'),
      pbVarint(4, 1),
      pbString(6, 'JP'),
      pbString(10, '2'),
      pbVarint(19, WHISPER_STEP_CONNECT),
      pbBytes(23, petBase),
      pbBytes(24, pbVarint(1, 20001001)),
    );
    const pos = pbConcat(
      pbVarint(1, 6920),
      pbVarint(2, 2920),
      pbVarint(3, 6920),
      pbVarint(4, 2920),
      pbVarint(5, 2),
      pbVarint(6, 1),
    );
    const playerRaw = pbConcat(pbVarint(1, 10), pbBytes(2, avInfo), pbBytes(3, pos));
    const single = decodeSquarePlayerInfo(playerRaw);
    expect(single?.aid).toBe('10');
    expect(single?.name).toBe('Berry');
    expect(single?.pet?.name).toBe('Mochi');
    expect(single?.whisperStep).toBe(WHISPER_STEP_CONNECT);
    expect(single?.px).toBe(6920);

    const roster = decodeSquareRelayRoster(
      pbConcat(pbVarint(1, SQUARE_RELAY_OK), pbBytes(2, playerRaw)),
    );
    expect(roster.result).toBe(SQUARE_RELAY_OK);
    expect(roster.players).toHaveLength(1);
  });

  it('encodes/decodes Square move, chat, whisper, and high-five messages', () => {
    const mv = encodeSquareMove(100, 200, 300, 400, 1);
    expect(mv.length).toBeGreaterThan(8);

    const chat = decodeSquareChat(
      pbConcat(pbVarint(1, 11), pbVarint(2, 7), pbString(3, 'Hello Square!'), pbVarint(4, 0)),
    );
    expect(chat).toEqual({ aid: '11', serial: 7, msg: 'Hello Square!', type: 0 });

    const wReq = encodeSquareWhisper('11', WHISPER_STEP_CONNECT, 'psst!');
    expect(wReq.length).toBeGreaterThan(6);
    const wRes = decodeSquareWhisper(
      pbConcat(
        pbVarint(1, 10),
        pbVarint(2, 11),
        pbVarint(3, 9),
        pbString(4, 'psst!'),
        pbVarint(5, WHISPER_STEP_CONNECT),
        pbVarint(6, 0),
      ),
    );
    expect(wRes).toEqual({
      sendAid: '10',
      targetAid: '11',
      serial: 9,
      msg: 'psst!',
      step: WHISPER_STEP_CONNECT,
      result: 0,
    });

    const targets = decodeHighFiveTargets(pbConcat(pbVarint(1, 11), pbVarint(1, 12)));
    expect(targets).toEqual(['11', '12']);

    const hf = decodeHighFiveAchieve(
      pbConcat(pbVarint(1, 1), pbVarint(2, 10), pbVarint(3, 11), pbVarint(4, 3)),
    );
    expect(hf).toEqual({ ok: true, myAid: '10', targetAid: '11', count: 3 });
  });
});

function withSquareCanvas<T>(run: (renderer: SquareRenderer, onWalk: ReturnType<typeof vi.fn>) => T): T {
  const g = globalThis as Record<string, unknown>;
  const origWin = g.window;
  const origRaf = g.requestAnimationFrame;
  const origCancel = g.cancelAnimationFrame;
  g.window = {
    innerWidth: 960,
    innerHeight: 640,
    devicePixelRatio: 1,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  g.requestAnimationFrame = () => 1;
  g.cancelAnimationFrame = () => undefined;
  const canvas = {
    width: 960,
    height: 640,
    style: { touchAction: '' },
    getContext: () => ({}),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 640 }),
    addEventListener: () => undefined,
    setPointerCapture: () => undefined,
    toggleAttribute: () => undefined,
  } as unknown as HTMLCanvasElement;
  const onWalk = vi.fn();
  const renderer = new SquareRenderer(canvas, { onActorTap: () => undefined, onWalk });
  try {
    return run(renderer, onWalk);
  } finally {
    renderer.destroy();
    if (origWin === undefined) delete g.window;
    else g.window = origWin;
    if (origRaf === undefined) delete g.requestAnimationFrame;
    else g.requestAnimationFrame = origRaf;
    if (origCancel === undefined) delete g.cancelAnimationFrame;
    else g.cancelAnimationFrame = origCancel;
  }
}

function makePlayer(aid: string, px: number, py: number, dir = 0): SquarePlayer {
  return {
    aid,
    name: `Player ${aid}`,
    gender: 'FEMALE',
    country: 'US',
    skin: '1',
    badgeIcon: '',
    itemCodes: [],
    pet: null,
    whisperStep: 0,
    px,
    py,
    dir,
  };
}

describe('Taps on LINE City things', () => {
  it('lets a tap through to the ground at the race pole, the Ride Point shop and the ball, unless there is a bubble', () => {
    withSquareCanvas((renderer) => {
      const onNpc = vi.fn();
      const inner = renderer as unknown as { cb: { onNpc: unknown }; npcs: SquareNpc[]; onGroundTap(p: { px: number; py: number }): boolean };
      inner.cb.onNpc = onNpc;
      renderer.setLocalAid('1');
      renderer.setRoster([makePlayer('1', 6840, 3080)]);
      const tap = (kind: number, event: number) => {
        inner.npcs = [{ serial: 4, kind, interiorId: 122003296, px: 6840, py: 3080, event, tellusEventId: 1, tellusEventValues: [] }];
        return inner.onGroundTap({ px: 6840, py: 3080 });
      };
      expect(tap(NPC_RIDE, 0)).toBe(false);
      expect(tap(NPC_BALL, 0)).toBe(false);
      expect(onNpc).not.toHaveBeenCalled();
      expect(tap(NPC_RIDE, RIDE_SHOP)).toBe(true);
      expect(tap(NPC_FISHING_SPOT, 0)).toBe(true);
    });
  });
});

describe('Square switching and spawn reset (1:1 ClearWorldMapSquareToSquare / AddHeroToWorld_2_0)', () => {
  it('teleports local and shared players to the new Square spawn when switching from LINE Park (180) to LINE Cafe (160)', () => {
    withSquareCanvas((renderer, onWalk) => {
      renderer.setLocalAid('2292');
      // Enter LINE Park (theme 16, N=180, spawn (93,70) -> px=8120, py=3920)
      const parkSpawn = squareTileToPx(93, 70, 180);
      expect(parkSpawn).toEqual({ px: 8120, py: 3920 });
      renderer.setRoster([makePlayer('2292', parkSpawn.px, parkSpawn.py, 2), makePlayer('344661', 8200, 3880, 1)]);
      const inPark = renderer.getActor('2292')!;
      expect(inPark.px).toBe(8120);
      expect(inPark.py).toBe(3920);
      // Simulate seated/mid-walk state in LINE Park before switching
      inPark.route = [{ px: 8400, py: 3800 }];
      inPark.seat = { up: { px: 8120, py: 3920 }, on: { code: 'CHAIR0001', tx: 93, ty: 70, dir: 0 } };
      inPark.pose = { clip: 'sit_chair', start: 0 };

      // Switch directly to LINE Cafe (theme 3, N=160, spawn (87,85) -> px=6480, py=2940)
      const cafeSpawn = squareTileToPx(87, 85, 160);
      expect(cafeSpawn).toEqual({ px: 6480, py: 2940 });
      renderer.setRoster([makePlayer('2292', cafeSpawn.px, cafeSpawn.py, 0), makePlayer('344661', 6560, 2900, 3)]);

      const inCafe = renderer.getActor('2292')!;
      expect(inCafe.px).toBe(6480);
      expect(inCafe.py).toBe(2940);
      expect(inCafe.dir).toBe(0);
      expect(inCafe.route).toEqual([]);
      expect(inCafe.seat).toBeUndefined();
      expect(inCafe.pose).toBeFalsy();

      // Upserting an existing seated/mid-walk actor also teleports and clears seat/pose
      inCafe.route = [{ px: 6600, py: 2840 }];
      inCafe.seat = { up: { px: 6480, py: 2940 }, on: { code: 'CHAIR0001', tx: 87, ty: 85, dir: 0 } };
      inCafe.pose = { clip: 'sit_chair', start: 0 };
      renderer.upsertPlayer(makePlayer('2292', cafeSpawn.px, cafeSpawn.py, 1));
      expect(inCafe.px).toBe(6480);
      expect(inCafe.py).toBe(2940);
      expect(inCafe.dir).toBe(1);
      expect(inCafe.route).toEqual([]);
      expect(inCafe.seat).toBeUndefined();
      expect(inCafe.pose).toBeNull();

      // Shared remote player also gets their LINE Cafe position, not stale LINE Park coords
      const friend = renderer.getActor('344661')!;
      expect(friend.px).toBe(6560);
      expect(friend.py).toBe(2900);

      // Local player can walk immediately from LINE Cafe spawn (87,85)
      const step = squareTileToPx(88, 85, 160);
      renderer.walkTo(step);
      expect(onWalk).toHaveBeenCalledTimes(1);
    });
  });

  it('clears actors on clearWorld() and blocks walkTo while mapLoading is in flight', () => {
    withSquareCanvas((renderer, onWalk) => {
      renderer.setLocalAid('2292');
      renderer.setRoster([makePlayer('2292', 8120, 3920, 0)]);
      expect(renderer.getActor('2292')).toBeDefined();

      renderer.clearWorld();
      expect(renderer.getActor('2292')).toBeUndefined();

      // Re-entering sets roster while async loadMap is still running -> walkTo must wait until map collision loads
      const cafeSpawn = squareTileToPx(87, 85, 160);
      renderer.setRoster([makePlayer('2292', cafeSpawn.px, cafeSpawn.py, 0)]);
      (renderer as unknown as { mapLoading: boolean }).mapLoading = true;
      renderer.walkTo(squareTileToPx(88, 85, 160));
      expect(onWalk).not.toHaveBeenCalled();

      (renderer as unknown as { mapLoading: boolean }).mapLoading = false;
      renderer.walkTo(squareTileToPx(88, 85, 160));
      expect(onWalk).toHaveBeenCalledTimes(1);
    });
  });

  it('clears returnTo and resets to the Square list on intentional unmount (MENU / Warp Stone 1:1)', () => {
    const ctrl = new SquareController({
      onLost: () => undefined,
      onBack: () => undefined,
      onQuest: () => undefined,
      questBadge: () => false,
      cdnHost: () => '',
      onBalanceChanged: () => undefined,
      onProfile: () => undefined,
      onVisitGarden: () => undefined,
      onVisitRoom: () => undefined,
      openScreen: () => undefined,
    });
    const exitSquare = vi.fn();
    const internal = ctrl as unknown as {
      inSquare: boolean;
      pickerOpen: boolean;
      activeEnter: { result: number; squareCode: number; themeId: number; mapFile: string; npcs: [] } | null;
      client: { exitSquare: () => void };
    };
    internal.inSquare = true;
    internal.pickerOpen = false;
    internal.activeEnter = { result: SQUARE_ENTER_OK, squareCode: 0, themeId: 3, mapFile: '1612191001', npcs: [] };
    internal.client = { exitSquare };

    ctrl.unmount();
    expect(exitSquare).toHaveBeenCalledTimes(1);
    expect(ctrl.returning).toBe(false);
    expect(internal.inSquare).toBe(false);
    expect(internal.pickerOpen).toBe(true);
    expect(internal.activeEnter).toBeNull();
  });
});
