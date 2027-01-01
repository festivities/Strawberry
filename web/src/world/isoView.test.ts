import { describe, expect, it } from 'vitest';
import { ClipClock } from '../avatar/avatarRenderer';
import { ACTION_CLIPS } from '../avatar/colors';
import { interiorFiles, interiorOrigin, parseInteriorInfo } from './interior';
import { RANDOM_IDLE_INTERVAL_MS, RANDOM_IDLE_STATES, RandomIdleClock, aniButtonSqueeze, syncActorAnim, wrapText } from './isoView';
import { WALK_SPEED, dir4, nativeScale, simplifyPath, squareTileToPx, tileKey } from './iso';
import { parseWorldGround } from './mworldpack';
import { GARDEN_BUTTON_STAGGER_MS, gardenButtonEntranceScale } from './gardenRenderer';
import { ROOM_PRESET_THUMB_SIDE, floorCell, presetThumbnailFrame, wallOrigin } from './roomRenderer';

describe('native walking', () => {
  it('moves 5 px per 20 ms (SbActor::GetSpeedFromNextPos)', () => {
    expect(WALK_SPEED).toBeCloseTo(5 / 0.02);
  });

  it('faces like CalcDir4WithTargetPos', () => {
    expect([dir4(1, -1), dir4(1, 1), dir4(-1, 1), dir4(-1, -1)]).toEqual([0, 1, 2, 3]);
    expect(dir4(5, 0)).toBe(0);
    expect(dir4(0, 0)).toBe(3);
  });

  it('collapses an open path to one segment and bends around a wall', () => {
    const steps = [1, 2, 3, 4].map((i) => ({ tx: i, ty: i }));
    expect(simplifyPath({ tx: 0, ty: 0 }, steps, new Set())).toEqual([{ tx: 4, ty: 4 }]);
    const around = [{ tx: 0, ty: 1 }, { tx: 0, ty: 2 }, { tx: 1, ty: 2 }, { tx: 2, ty: 2 }, { tx: 2, ty: 1 }, { tx: 2, ty: 0 }];
    const bent = simplifyPath({ tx: 0, ty: 0 }, around, new Set([tileKey(1, 0), tileKey(1, 1)]));
    expect(bent.length).toBeGreaterThan(1);
    expect(bent[bent.length - 1]).toEqual({ tx: 2, ty: 0 });
  });

  it('shows 640 world px across a phone', () => {
    expect(nativeScale(390, 844)).toBeCloseTo(390 / 640);
    expect(nativeScale(1440, 900)).toBeCloseTo(900 / 960);
  });
});

describe('placed objects', () => {
  const water = '0;1;3;128;3;3;1;0;1;0;0;1;0;0;0;0;0;0;64;0;0;0;9;0;0;0;1;0;0;0;0;0;0;0;0;1';

  it('centres a 3x3 floor sprite on its tiles', () => {
    const info = parseInteriorInfo(water)!;
    expect(info).toMatchObject({ sizeX: 3, sizeY: 3, dirMask: 64 });
    const back = squareTileToPx(36, 54, 60);
    const front = squareTileToPx(38, 56, 60);
    const at = interiorOrigin(info, 3, 0, back.px, back.py);
    expect(at.left + 242 / 2).toBeCloseTo(back.px, 0); // the art is 242 px wide
    expect(at.bottom).toBeCloseTo(front.py - 20 + 1, 0);
  });

  it('mirrors a missing direction', () => {
    expect(interiorFiles(64, 3)).toEqual([{ file: 'fl_l0_a00.png', flip: false, layer: 0 }]);
    expect(interiorFiles(64, 0)).toEqual([{ file: 'fl_l0_a00.png', flip: true, layer: 0 }]);
    expect(interiorFiles(0b11, 0).map((f) => f.file)).toEqual(['fr_l0_a00.png', 'fr_l1_a00.png']);
  });
});

describe('room surfaces', () => {
  it('lays an eight-cell floor pattern', () => {
    expect([0, 1, 2, 3].map((x) => floorCell(x, 0, 8))).toEqual([0, 1, 4, 5]);
    expect(floorCell(0, 1, 8)).toBe(2);
  });

  it('stands a four-row door (z 3) on the floor of the right wall', () => {
    const corner = { px: 480, py: 480 };
    expect(wallOrigin(corner, { tx: 5, ty: 0, dir: 3 }, 3, 2, 4)).toEqual({ left: 680, bottom: 340 });
    expect(wallOrigin(corner, { tx: 0, ty: 5, dir: 0 }, 3, 2, 4)).toEqual({ left: 200, bottom: 340 });
  });

  it('frames 200x200 room preset thumbnails matching SaveToFileRenderTextureImageFromMap (0x20fba78)', () => {
    const f12 = presetThumbnailFrame(12);
    expect(ROOM_PRESET_THUMB_SIDE).toBe(200);
    expect(f12.camX).toBe(480);
    expect(f12.camY).toBe((480 + 315) / 2);
    expect(f12.scale).toBeCloseTo(200 / (((480 * 397.5) / Math.hypot(480, 240)) * Math.SQRT2), 5);
    const f24 = presetThumbnailFrame(24);
    expect(f24.scale).toBeLessThan(f12.scale);
  });
});

describe('map ground', () => {
  it('reads palette cells, spawn, zoom limits and collision', () => {
    const w = new Uint8Array(8 + 5 + 51 + 4 + 2 + 4 + 4 + 4 + 4);
    const v = new DataView(w.buffer);
    v.setUint32(4, 5, true);
    const p = 13;
    [1, 1, 2, 2].forEach((n, i) => v.setUint16(p + i * 2, n, true));
    v.setUint16(p + 16, 960, true);
    v.setUint16(p + 18, 20, true);
    w.set([89, 85, 79], p + 28);
    v.setFloat32(p + 20, 1, true);
    v.setFloat32(p + 31, 0.5, true);
    v.setFloat32(p + 35, 1.5, true);
    v.setUint32(p + 51, 2, true); // atlas name length
    v.setUint32(p + 57, 2, true); // palette size
    v.setUint16(p + 61, 7, true);
    v.setUint16(p + 63, 9, true);
    v.setUint16(p + 65, 2, true);
    v.setUint16(p + 67, 2, true);
    w.set([0, 1, 5, 2], p + 69);
    const sector = new Uint8Array(13 + 4);
    sector.set([1, 0, 2, 1], 13);
    const g = parseWorldGround(w, [sector])!;
    expect([...g.cells]).toEqual([7, -1, 9, 7]);
    expect([...g.blocked]).toEqual([tileKey(1, 0), tileKey(1, 1)]);
    expect(g).toMatchObject({ spawnX: 1, minZoom: 0.5, maxZoom: 1.5, marginX: 960, marginY: 20, beyond: 'rgb(89, 85, 79)' });
  });

  it('refuses a truncated record', () => {
    expect(parseWorldGround(new Uint8Array(20), [])).toBeNull();
  });
});

describe('speech bubble text', () => {
  it('wraps words, long runs and scripts without spaces', () => {
    const m = (t: string) => t.length;
    expect(wrapText('hello big world', 9, m)).toEqual(['hello big', 'world']);
    expect(wrapText('aaaaaaaaaa', 4, m)).toEqual(['aaaa', 'aaaa', 'aa']);
    expect(wrapText('こんにちは', 3, m)).toEqual(['こんに', 'ちは']);
    expect(wrapText('', 5, m)).toEqual(['']);
  });
});

describe('item animations', () => {
  it('reads where the looping symbols of an item stand', () => {
    const head = Array.from({ length: 41 }, (_, i) => ({ 1: '1', 4: '2', 5: '1', 18: '65' })[i] ?? '0');
    const info = parseInteriorInfo([...head, '2', 'a.png', 'b.png', '2', '0', '1', '43.0', '101.0', '8', '0', '0', '3', '0', '57.5', '101.0', '13', '0', '0', '1', '3', '1', '130', '64', '1', '0', '1', ''].join(';'))!;
    expect(info.plays).toEqual([{ dir: 3, depth: 1, x: 130, y: 64, symbol: 'IA_1', times: 1 }]); // a fish in a water tile
    expect(info.anis).toEqual([
      { dir: 0, depth: 1, x: 43, y: 101, symbol: 'IA_8', times: 0 },
      { dir: 3, depth: 0, x: 57.5, y: 101, symbol: 'IA_13', times: 0 },
    ]);
  });

  it('reads where a button over an item stands', () => {
    const spot = '1;90;100;90;69;91;68;90;101;0;0;0;';
    const item = (version: number, rest: string) => parseInteriorInfo(`0;1;${version};128;2;2;${'0;'.repeat(35)}0;0;0;${rest}`)!.icon;
    expect(item(3, spot)).toEqual([{ x: 90, y: 100 }, { x: 90, y: 69 }, { x: 91, y: 68 }, { x: 90, y: 101 }]);
    expect(item(3, '0;0;0;0;')).toBeNull();
    expect(item(0, spot)).toBeNull(); // older files end before it
  });

  it('reads wallpaper strip count from field 17 and clamps invalid values to 1', () => {
    const wall = (n: number) =>
      parseInteriorInfo(Array.from({ length: 44 }, (_, i) => ({ 4: '2', 5: '7', 17: String(n), 18: '65' })[i] ?? '0').join(';'), 14)!.wallStrips;
    expect(wall(1)).toBe(1);
    expect(wall(2)).toBe(2);
    expect(wall(3)).toBe(3);
    expect(wall(0)).toBe(1);
    expect(wall(4)).toBe(1);
  });
});

describe('1:1 actor action restart lifecycle (ChangeAction 0x29d055c / MoveStop 0x29d9320)', () => {
  const idleItem = 'item:225304416:h_f_idle';
  const walkItem = 'item:225304416:h_f_walk';

  it('restarts custom idle action from t=0 after walking is interrupted and finishes', () => {
    const clock = new ClipClock();
    // Spawn idle at t=1000
    expect(syncActorAnim(clock, { mode: 'idle', dir: 0, clipKey: idleItem, now: 1000, wasWalking: false, isLocal: true, phase: 4321 })).toBe(1000);
    // Mid-action at t=5200: still anchored at 1000
    expect(syncActorAnim(clock, { mode: 'idle', dir: 0, clipKey: idleItem, now: 5200, wasWalking: false, isLocal: true, phase: 4321 })).toBe(1000);
    // Tap target to walk at t=5500: walk starts at t=0 (animationStart = 5500, NOT 0)
    expect(syncActorAnim(clock, { mode: 'walk', dir: 3, clipKey: walkItem, now: 5500, wasWalking: true, isLocal: true, phase: 4321 })).toBe(5500);
    // Continuing walk in the same dir4 keeps walk running smoothly (`MoveStateAction` GetCurOldDir4CMP)
    expect(syncActorAnim(clock, { mode: 'walk', dir: 3, clipKey: walkItem, now: 6100, wasWalking: true, isLocal: true, phase: 4321 })).toBe(5500);
    // Turning to a new dir4 mid-walk restarts walk from t=0 (`!GetCurOldDir4CMP`)
    expect(syncActorAnim(clock, { mode: 'walk', dir: 2, clipKey: 'item:225304416:h_b_walk', now: 6400, wasWalking: true, isLocal: true, phase: 4321 })).toBe(6400);
    // Arriving at target at t=7200: custom idle action restarts from frame 0 (7200, NOT 1000 and NOT -phase)
    expect(syncActorAnim(clock, { mode: 'idle', dir: 2, clipKey: 'item:225304416:h_b_idle', now: 7200, wasWalking: true, isLocal: true, phase: 4321 })).toBe(7200);
    // Subsequent idle frames stay anchored to 7200
    expect(syncActorAnim(clock, { mode: 'idle', dir: 2, clipKey: 'item:225304416:h_b_idle', now: 8500, wasWalking: false, isLocal: true, phase: 4321 })).toBe(7200);
  });

  it('restarts custom idle action even when a very short walk finishes inside one frame', () => {
    const clock = new ClipClock();
    expect(syncActorAnim(clock, { mode: 'idle', dir: 0, clipKey: idleItem, now: 1000, wasWalking: false, isLocal: true, phase: 999 })).toBe(1000);
    // Single-frame micro-walk: route was non-empty before step, became empty before sync
    expect(syncActorAnim(clock, { mode: 'idle', dir: 0, clipKey: idleItem, now: 4800, wasWalking: true, isLocal: true, phase: 999 })).toBe(4800);
  });

  it('restarts custom idle action after emotes, sitting poses, pet rides, and async clip loads', () => {
    const clock = new ClipClock();
    // Spawn before custom clip finishes loading -> base idle at 1000
    expect(syncActorAnim(clock, { mode: 'idle', dir: 0, clipKey: 'base:h_f_idle', now: 1000, wasWalking: false, isLocal: true, phase: 5000 })).toBe(1000);
    // Custom item finishes loading at 1350 -> starts cleanly from t=0 at 1350
    expect(syncActorAnim(clock, { mode: 'idle', dir: 0, clipKey: idleItem, now: 1350, wasWalking: false, isLocal: true, phase: 5000 })).toBe(1350);
    // Emote plays at 3000, ends at 5000 -> idle restarts at 5000
    expect(syncActorAnim(clock, { mode: 'action', dir: 0, clipKey: 'clip:h_f_smile', now: 3000, explicitStart: 3000, wasWalking: false, isLocal: true, phase: 5000 })).toBe(3000);
    expect(syncActorAnim(clock, { mode: 'idle', dir: 0, clipKey: idleItem, now: 5000, wasWalking: false, isLocal: true, phase: 5000 })).toBe(5000);
    // Sit pose at 7000, stand up at 9000 -> idle restarts at 9000
    expect(syncActorAnim(clock, { mode: 'pose', dir: 0, clipKey: 'clip:h_f_sit_chair_idle', now: 7000, explicitStart: 7000, wasWalking: false, isLocal: true, phase: 5000 })).toBe(7000);
    expect(syncActorAnim(clock, { mode: 'idle', dir: 0, clipKey: idleItem, now: 9000, wasWalking: false, isLocal: true, phase: 5000 })).toBe(9000);
    // Mount pet at 11000, dismount at 13000 -> idle restarts at 13000
    expect(syncActorAnim(clock, { mode: 'ride', dir: 0, clipKey: 'clip:h_f_ride_idle', now: 11000, wasWalking: false, isLocal: true, phase: 5000 })).toBe(11000);
    expect(syncActorAnim(clock, { mode: 'idle', dir: 0, clipKey: idleItem, now: 13000, wasWalking: false, isLocal: true, phase: 5000 })).toBe(13000);
  });

  it('staggers non-local plain idle on initial spawn only, never custom item actions or post-walk idle', () => {
    const plainNpc = new ClipClock();
    expect(syncActorAnim(plainNpc, { mode: 'idle', dir: 0, clipKey: 'base:h_f_idle', now: 5000, wasWalking: false, isLocal: false, phase: 2300 })).toBe(2700);
    expect(syncActorAnim(plainNpc, { mode: 'walk', dir: 0, clipKey: 'clip:h_f_walk', now: 6000, wasWalking: true, isLocal: false, phase: 2300 })).toBe(6000);
    expect(syncActorAnim(plainNpc, { mode: 'idle', dir: 0, clipKey: 'base:h_f_idle', now: 7500, wasWalking: true, isLocal: false, phase: 2300 })).toBe(7500);

    const actionPeer = new ClipClock();
    expect(syncActorAnim(actionPeer, { mode: 'idle', dir: 0, clipKey: idleItem, now: 5000, wasWalking: false, isLocal: false, phase: 2300 })).toBe(5000);
  });
});

describe('1:1 NaAniButton squeeze bounce and Garden sign-in button entrance', () => {
  it('follows NaAniButton::ccTouchBegan (0x20c3ca0) 0.8 -> 1.1 -> 0.94 -> 1.0 keyframes', () => {
    expect(aniButtonSqueeze(-10)).toBe(1);
    expect(aniButtonSqueeze(0)).toBeCloseTo(1, 5);
    expect(aniButtonSqueeze(150)).toBeCloseTo(0.8, 5);
    expect(aniButtonSqueeze(300)).toBeCloseTo(1.1, 5);
    expect(aniButtonSqueeze(400)).toBeCloseTo(0.94, 5);
    expect(aniButtonSqueeze(500)).toBe(1);
    expect(aniButtonSqueeze(999)).toBe(1);
  });

  it('follows mainhome_button/button_00 (0.1 -> 1.1 sin ease-out over 297ms, 1.1 -> 1.0 linear to 429ms) with 150ms stagger', () => {
    expect(GARDEN_BUTTON_STAGGER_MS).toBe(150);
    expect(gardenButtonEntranceScale(-1)).toBeNull();
    expect(gardenButtonEntranceScale(0)).toBeCloseTo(0.1, 5);
    // Midpoint of sin ease-out: 0.1 + 1.0 * sin(pi/4) = 0.8071...
    expect(gardenButtonEntranceScale(148.5)).toBeCloseTo(0.1 + Math.SQRT1_2, 4);
    expect(gardenButtonEntranceScale(297)).toBeCloseTo(1.1, 5);
    expect(gardenButtonEntranceScale(363)).toBeCloseTo(1.05, 5);
    expect(gardenButtonEntranceScale(429)).toBe(1);
    expect(gardenButtonEntranceScale(1200)).toBe(1);
  });
});

describe('1:1 Hero random idle animations (AvAvatar::UpdateRandomIdle 0x29ae4c0 / StartRandomIdle 0x29ae33c)', () => {
  it('maps all 18 random-idle states plus sleep/situp follow-ups in ACTION_CLIPS', () => {
    expect(RANDOM_IDLE_INTERVAL_MS).toBe(40_000);
    expect(RANDOM_IDLE_STATES).toHaveLength(18);
    expect(RANDOM_IDLE_STATES).toEqual([10, 12, 13, 14, 15, 53, 54, 55, 56, 57, 58, 43, 44, 35, 87, 88, 105, 116]);
    for (const s of [...RANDOM_IDLE_STATES, 11, 59]) {
      expect(ACTION_CLIPS[s]).toBeTruthy();
    }
  });

  it('ticks every 40s, triggers only when idle, and resyncs stale gaps without firing on frame 1', () => {
    let pick = 5; // case 5 -> 53 (away_dance_01)
    const clock = new RandomIdleClock(() => pick / 18);
    // First frame establishes baseline without firing
    expect(clock.step(10_000, true)).toBeNull();
    // Before 40s -> null
    expect(clock.step(50_000, true)).toBeNull();
    // Just after 40s while idle -> fires case 5 (53: away_dance_01)
    expect(clock.step(50_016, true)).toBe(53);
    // Next beat 40s later while busy (walking/sitting/sleeping) -> advances tick and skips
    expect(clock.step(90_032, false)).toBeNull();
    // Not ready yet 1s later even when back to idle (matches m_fRandomIdleTime = now)
    expect(clock.step(91_000, true)).toBeNull();
    // Next 40s beat while idle -> fires case 14 (87: idle_balloon)
    pick = 14;
    expect(clock.step(130_048, true)).toBe(87);
    // Large gap (> 41s, e.g. returning from Closet/Shops or hidden tab) -> resyncs phase without instant burst
    expect(clock.step(200_048, true)).toBeNull();
    // Next beat fires at the aligned phase (200_048 - 70_000 % 40_000 = 170_048 -> +40s = 210_048)
    expect(clock.step(210_048, true)).toBeNull();
    pick = 0;
    expect(clock.step(210_064, true)).toBe(10); // away_sleep
  });
});
