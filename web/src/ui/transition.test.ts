import { afterEach, describe, expect, it, vi } from 'vitest';
import { SceneTransition, resolveTabTransition, type CurtainSource } from './transition';

interface DrawCall {
  symbol: string;
  ms: number;
  loop: boolean | undefined;
}

function makeEnv() {
  const rafQueue: FrameRequestCallback[] = [];
  let removed = false;
  const fakeCtx = {
    canvas: { width: 0, height: 0, style: { opacity: '' } },
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
  const fakeCanvas = {
    className: '',
    getContext: () => fakeCtx,
    remove: () => {
      removed = true;
    },
  };
  vi.stubGlobal('window', { innerWidth: 390, innerHeight: 844, devicePixelRatio: 2 });
  vi.stubGlobal('document', {
    createElement: () => fakeCanvas,
    body: { append: vi.fn() },
    getElementById: () => null,
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    rafQueue.push(cb);
    return rafQueue.length;
  });
  return {
    step(now: number) {
      const cb = rafQueue.shift();
      expect(cb).toBeTypeOf('function');
      cb!(now);
    },
    pendingFrames: () => rafQueue.length,
    isRemoved: () => removed,
  };
}

function makeCurtain(durations: Record<string, number>, readySymbols?: Set<string>) {
  const draws: DrawCall[] = [];
  const curtain: CurtainSource = {
    ready: (syms) => (readySymbols ? syms.every((s) => readySymbols.has(s)) : true),
    settled: (syms) => (readySymbols ? syms.every((s) => readySymbols.has(s)) : true),
    duration: (sym) => durations[sym] ?? 900,
    draw: (_ctx, symbol, ms, loop) => {
      draws.push({ symbol, ms, loop });
    },
  };
  return { curtain, draws };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('resolveTabTransition', () => {
  it('uses cloud when returning from Room to Garden [S] NaMyRoomBaseScene::MsgProc 0x22835a8', () => {
    expect(resolveTabTransition('room', 'garden', false, false)).toBe('cloud');
  });

  it('uses cloud when entering Room from Garden or other tabs [S] CSceneChange::ChangeMyRoom 0x1c8b6c8', () => {
    expect(resolveTabTransition('garden', 'room', false, false)).toBe('cloud');
    expect(resolveTabTransition('dressup', 'room', false, false)).toBe('cloud');
  });

  it('uses friend-garden leaves when visiting another player’s Garden', () => {
    expect(resolveTabTransition('room', 'garden', true, false)).toBe('garden');
    expect(resolveTabTransition('garden', 'garden', true, false)).toBe('garden');
  });

  it('uses wait ring when returning to Garden from Closet, Friends, or Square', () => {
    expect(resolveTabTransition('dressup', 'garden', false, false)).toBe('wait');
    expect(resolveTabTransition('dm', 'garden', false, false)).toBe('wait');
    expect(resolveTabTransition('square', 'garden', false, false)).toBe('wait');
  });

  it('uses square loading page only when returning to an active Square', () => {
    expect(resolveTabTransition('garden', 'square', false, true)).toBe('square');
    expect(resolveTabTransition('garden', 'square', false, false)).toBeNull();
  });
});

describe('SceneTransition', () => {
  it('plays full mygarden in -> hold -> out from frame 0 even if first rAF arrives late', async () => {
    const env = makeEnv();
    const { curtain, draws } = makeCurtain({
      '000_garden_in': 900,
      '000_garden_hold': 60,
      '000_garden_out': 900,
    });
    const sfx: string[] = [];
    const t = new SceneTransition({ curtain, playSfx: (s) => sfx.push(s) });

    let changed = 0;
    let sceneReady = false;
    t.run('mygarden', () => changed++, () => sceneReady);
    const finished = t.done();

    // Synchronous frame 0 painted at ms=0, change deferred until `in` finishes, opening SFX played.
    expect(changed).toBe(0);
    expect(sfx).toEqual(['loading_open']);
    expect(draws).toEqual([
      { symbol: '000_garden_in', ms: 0, loop: false },
      { symbol: '00_loading_mygarden', ms: 0, loop: undefined },
    ]);

    // First rAF arrives after a 400ms page-load stall: must anchor at ms=0 rather than jumping to 400ms.
    draws.length = 0;
    env.step(1400);
    expect(changed).toBe(0);
    expect(draws).toEqual([
      { symbol: '000_garden_in', ms: 0, loop: false },
      { symbol: '00_loading_mygarden', ms: 0, loop: undefined },
    ]);

    // Mid-`in` at +450ms: still closing, scene still unmounted.
    draws.length = 0;
    env.step(1850);
    expect(changed).toBe(0);
    expect(draws).toEqual([
      { symbol: '000_garden_in', ms: 450, loop: false },
      { symbol: '00_loading_mygarden', ms: 450, loop: undefined },
    ]);

    // End of `in` at +900ms: mounts scene behind opaque leaves and enters `hold` without resetting indicator clock.
    draws.length = 0;
    env.step(2300);
    expect(changed).toBe(1);
    expect(draws).toEqual([
      { symbol: '000_garden_hold', ms: 0, loop: false },
      { symbol: '00_loading_mygarden', ms: 900, loop: undefined },
    ]);

    // Scene becomes ready early (+200ms into hold), but MIN_HOLD (600ms) keeps it covered.
    sceneReady = true;
    draws.length = 0;
    env.step(2500);
    expect(draws[0].symbol).toBe('000_garden_hold');
    expect(draws[1]).toEqual({ symbol: '00_loading_mygarden', ms: 1100, loop: undefined });

    // Once MIN_HOLD elapses (+600ms into hold): switches to `out`, clears indicator, plays closing SFX.
    draws.length = 0;
    env.step(2900);
    expect(sfx).toEqual(['loading_open', 'loading_close']);
    expect(draws).toEqual([{ symbol: '000_garden_out', ms: 0, loop: false }]);

    // End of `out` (+900ms): removes canvas and resolves done().
    env.step(3800);
    expect(env.isRemoved()).toBe(true);
    await finished;
  });

  it('plays cloud_in on entry, keeps loading ring across in -> hold, and plays cloud_out on exit', () => {
    const env = makeEnv();
    const { curtain, draws } = makeCurtain({
      cloud_in: 528,
      cloud_hold: 33,
      cloud_out: 396,
    });
    const sfx: string[] = [];
    const t = new SceneTransition({ curtain, playSfx: (s) => sfx.push(s) });

    let changed = 0;
    t.run('cloud', () => changed++, () => true);
    expect(sfx).toEqual(['cloud_in']);
    expect(draws).toEqual([
      { symbol: 'cloud_in', ms: 0, loop: false },
      { symbol: 'loading', ms: 0, loop: undefined },
    ]);

    env.step(100);
    draws.length = 0;
    env.step(628); // cloud_in finished -> hold
    expect(changed).toBe(1);
    expect(draws).toEqual([
      { symbol: 'cloud_hold', ms: 0, loop: false },
      { symbol: 'loading', ms: 528, loop: undefined },
    ]);

    draws.length = 0;
    env.step(1228); // hold >= 600ms -> cloud_out
    expect(sfx).toEqual(['cloud_in', 'cloud_out']);
    expect(draws).toEqual([{ symbol: 'cloud_out', ms: 0, loop: false }]);

    env.step(1624);
    expect(env.isRemoved()).toBe(true);
  });

  it('only requires the requested move’s own symbols to run', () => {
    makeEnv();
    const myGardenOnly = new Set(['000_garden_in', '000_garden_hold', '000_garden_out', '00_loading_mygarden']);
    const { curtain, draws } = makeCurtain({ '000_garden_in': 900 }, myGardenOnly);
    const t = new SceneTransition({ curtain, playSfx: () => undefined });

    let changed = 0;
    t.run('mygarden', () => changed++, () => true);
    // Runs even though curtain_* and cloud_* symbols are not loaded yet.
    expect(changed).toBe(0);
    expect(draws[0].symbol).toBe('000_garden_in');
  });
});
