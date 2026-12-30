import { soundEngine } from '../audio/soundEngine';
import { AvatarEngine, ClipClock, type AvatarAppearance } from '../avatar/avatarRenderer';
import { EffectSet } from '../avatar/effects';
import { AssetCache } from '../net/cache';
import { WORLD_FONT, uiImage } from '../world/isoView';

/**
 * Where the player goes [S]:
 * - `mygarden` (`17`) / `garden` (`18`): leaves close over My Garden / Friend's Garden on sign-in or Garden visits
 *   (`CSceneManager::changeToMyGarden` 0x1c8c240, `changeToGarden` 0x1cba000: `11 -> 17 / 18`).
 * - `cloud` (`11`): clouds into a Room (`CSceneChange::ChangeMyRoom` 0x1c8b6c8, `NaProfilePopupData::MoveScene` 0x21e075c)
 *   AND returning from Room (`302`/`303`/`304`) to Garden (`NaMyRoomUI::OnBackBtnTouch` 0x221e928 -> msg `10070` ->
 *   `NaMyRoomBaseScene::MsgProc` 0x22835a8 -> `CSceneManager::changePrev(0)` 0x1c8cbc8 -> `CSceneManager::change(27, 11, ...)`).
 * - `curtain` (`12`): only for Interior Set Shop Preview (`depth == 305`: `NaInteriorSetShopLayer::CButtonHandler` 0x1af2758,
 *   `NaMyRoomUI::OnBackBtnTouch` 0x221e928 L19-22).
 * - `square` / `circle`: dedicated loading pages (`WorldLoading.plist`, `Circle_Loading.plist`).
 * - `wait`: keeps the old screen under the loading ring until the new one stands (`scene_action` 9, 10, 0, and 13 out of a Square).
 */
export type Move = 'mygarden' | 'garden' | 'cloud' | 'curtain' | 'square' | 'circle' | 'wait';

export type TabId = 'garden' | 'dressup' | 'dm' | 'room' | 'square';

/**
 * Picks the 1:1 scene transition for a top-level tab change [S]:
 * visiting another player's Garden uses friend-garden leaves (`18`), entering or returning from a Room uses clouds (`11`),
 * returning to an active Square uses the Square page, and other returns to Garden keep the screen under the loading ring (`wait`).
 */
export function resolveTabTransition(
  from: TabId,
  to: TabId,
  visitingOtherGarden: boolean,
  returningToSquare: boolean,
): Move | null {
  if (to === 'garden') return visitingOtherGarden ? 'garden' : from === 'room' ? 'cloud' : 'wait';
  if (to === 'room') return 'cloud';
  if (to === 'square' && returningToSquare) return 'square';
  return null;
}

/** Symbols of `cloudts.aniproj` [S] `NaSceneLoadingActionLayer::GetActionAniSymbolName` 0x1c8535c and `ShowGardenLoadingAnimation` 0x1c8a6ec. */
const CURTAINS = {
  mygarden: { name: '000_garden', wait: '00_loading_mygarden' },
  garden: { name: '000_garden', wait: '01_loading_friendgarden' },
  cloud: { name: 'cloud', wait: 'loading' },
  curtain: { name: 'curtain', wait: 'loading' },
} as const;

/** A change that takes less shows no ring. */
const RING_AFTER = 150;

/** `WorldLoading.plist` and `Circle_Loading.plist`; places in points from the middle, up is positive. */
const PAGES = {
  square: { fill: 'rgb(36, 240, 245)', deco: 'square_loading_deco', decoY: 10, scene: '00_common_loading', sceneY: 7.5, icon: '08_square_stone', text: 'Going to the Square!' },
  circle: { fill: 'rgb(56, 213, 255)', deco: 'circle_loading_deco', decoY: 66, scene: '02_circle_loading', sceneY: 0, icon: '06_circle_puzzles', text: 'Set off to meet up with Circle friends!' },
} as const;

/** Strings 9414 to 9428, those that hold here. */
const TIPS = [
  'Visit the Face Shop and create a new you!',
  'Decorating’s hard. Buy interior sets instead!',
  'Meet avatars who have entered the same Square code.',
  'Tap the yellow Warpstone to visit the Square!',
  'Add items that you want to your Wish List!',
  'Add a hot profile pic to your Diary!',
  'Invite your friends to room parties!',
];

const MIN_HOLD = 600;
const MAX_HOLD = 9000; // whatever still loads then shows up in the open scene


const isPage = (m: Move): m is keyof typeof PAGES => m in PAGES;

/** A picture of the screen as it is now, laid over it. */
function freeze(): HTMLElement | null {
  const main = document.getElementById('sb-main');
  if (!main) return null;
  const still = main.cloneNode(true) as HTMLElement;
  const from = main.querySelectorAll('canvas');
  still.querySelectorAll('canvas').forEach((c, i) => from[i].width && c.getContext('2d')?.drawImage(from[i], 0, 0));
  for (const e of [still, ...still.querySelectorAll('[id]')]) e.removeAttribute('id');
  const r = main.getBoundingClientRect();
  Object.assign(still.style, { position: 'fixed', zIndex: '50', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0' });
  still.inert = true;
  main.after(still);
  const tops = [...main.querySelectorAll('*')].map((e) => e.scrollTop);
  still.querySelectorAll('*').forEach((e, i) => tops[i] && (e.scrollTop = tops[i]));
  return still;
}

interface Running {
  move: Move;
  phase: 'in' | 'hold' | 'out';
  /** Timestamp when the current phase started, or `-1` until anchored on the first live `rAF` paint. */
  start: number;
  /** Timestamp when the transition began (`in` -> `hold` keeps the z=5/6 indicator running continuously [S] `ShowBeginAction` 0x1c8a8a0). */
  begun: number;
  change: (() => void) | null;
  ready: () => boolean;
  tip: string;
}

export interface CurtainSource {
  ready(symbols: readonly string[]): boolean;
  settled(symbols: readonly string[]): boolean;
  duration(symbol: string): number;
  draw(ctx: CanvasRenderingContext2D, symbol: string, ms: number, loop?: boolean): void;
}

export interface SceneTransitionDeps {
  curtain?: CurtainSource;
  playSfx?: (sfx: 'loading_bell' | 'loading_open' | 'loading_close' | 'cloud_in' | 'cloud_out') => void;
}

function symbolsForMove(move: keyof typeof CURTAINS): string[] {
  const c = CURTAINS[move];
  return [`${c.name}_in`, `${c.name}_hold`, `${c.name}_out`, c.wait];
}

const MYGARDEN_SYMBOLS = symbolsForMove('mygarden');

/** The original's scene changes: something closes over the old scene, waits for the new one, and opens. */
export class SceneTransition {
  private readonly cache = new AssetCache();
  private cdn = '';
  private readonly curtain: CurtainSource;
  private readonly playSfx: (sfx: 'loading_bell' | 'loading_open' | 'loading_close' | 'cloud_in' | 'cloud_out') => void;
  private readonly pages = new EffectSet(this.cache, () => this.cdn, 'disneysq_loading.aniproj', 'disneysq_loading/');
  private readonly avatars = new AvatarEngine();
  private readonly clipClock = new ClipClock();
  private avatar: AvatarAppearance | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private still: HTMLElement | null = null;
  private now: Running | null = null;
  private waiting: Array<() => void> = [];

  constructor(deps?: SceneTransitionDeps) {
    this.curtain = deps?.curtain ?? new EffectSet(this.cache, () => this.cdn, 'cloudts.aniproj', 'cloudts/');
    this.playSfx = deps?.playSfx ?? ((sfx) => soundEngine.playSfx(sfx));
  }

  /** Loads the pictures ahead; resolves as soon as the sign-in leaves are ready (or settled), or after `limit` ms. */
  async preload(cdnHost: string, limit: number): Promise<void> {
    this.cdn = cdnHost;
    this.avatars.setCdnHost(cdnHost);
    const until = performance.now() + limit;
    while (!this.curtain.settled(MYGARDEN_SYMBOLS) && performance.now() < until) await new Promise((r) => setTimeout(r, 50));
    this.curtain.ready(CURTAIN_SYMBOLS); // kick off clouds & friend-garden leaves in the background
    this.pages.ready([PAGES.square.scene, PAGES.square.icon]); // the next likely one
    uiImage(PAGES.square.deco);
  }

  setAvatar(appearance: AvatarAppearance): void {
    this.avatar = { ...appearance, animation: 'idle', animationStart: 0, back: false };
  }

  /** Resolves once no transition is on the screen. */
  done(): Promise<void> {
    return this.now ? new Promise((r) => this.waiting.push(r)) : Promise.resolve();
  }

  /** Drops an active transition immediately (e.g. when signed out mid-transition). */
  cancel(): void {
    if (!this.now) return;
    this.canvas?.remove();
    this.canvas = null;
    this.still?.remove();
    this.still = null;
    this.now = null;
    for (const done of this.waiting.splice(0)) done();
  }

  /**
   * Covers the screen, calls `change`, and uncovers it when `ready` says so. `covered` starts with the screen already
   * covered. Without the pictures, or when the player asked for less motion, the change is immediate.
   */
  run(move: Move, change: () => void, ready: () => boolean, covered = false): void {
    if (this.now) {
      this.now.change?.();
      Object.assign(this.now, { change: null, ready });
      return change();
    }
    const shown = isPage(move) || move === 'wait' || this.curtain.ready(symbolsForMove(move)); // a page fills in as its pictures arrive
    if (!shown || matchMedia('(prefers-reduced-motion: reduce)').matches) return change();
    const straight = covered || isPage(move) || move === 'wait';
    if (move === 'wait') this.still = freeze();
    this.clipClock.reset();
    this.now = {
      move,
      phase: straight ? 'hold' : 'in',
      start: -1,
      begun: -1,
      change: straight ? null : change,
      ready,
      tip: TIPS[Math.floor(Math.random() * TIPS.length)],
    };
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'lp-transition';
    document.body.append(this.canvas);
    if (move === 'garden') this.playSfx('loading_bell');
    if (move === 'garden' || move === 'mygarden') this.playSfx('loading_open');
    else if (move === 'cloud') this.playSfx('cloud_in');
    if (straight) change();
    this.paint(this.now, 0, 0);
    requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    const t = this.now;
    if (!t || !this.canvas) return;
    if (t.start < 0) {
      // Anchor on the first live vsync paint so page navigation/decode never clips frame 0 of `*_in`.
      t.start = now;
      t.begun = now;
    }
    this.advance(t, now);
    if (!this.now) return;
    const ms = Math.max(0, now - t.start);
    const ringMs = Math.max(0, now - t.begun);
    this.paint(t, ms, ringMs);
    requestAnimationFrame(this.frame);
  };

  private paint(t: Running, ms: number, ringMs: number): void {
    const ctx = this.canvas?.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const [w, h] = [window.innerWidth, window.innerHeight];
    if (ctx.canvas.width !== Math.round(w * dpr) || ctx.canvas.height !== Math.round(h * dpr)) {
      ctx.canvas.width = Math.round(w * dpr);
      ctx.canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    if (isPage(t.move)) this.drawPage(ctx, PAGES[t.move], t, ms, w, h);
    else if (t.move === 'wait') ms > RING_AFTER && this.drawRing(ctx, 'loading', ms, Math.max(w / 640, h / 1136));
    else this.drawCurtain(ctx, CURTAINS[t.move], t, ms, ringMs, w, h);
  }

  private advance(t: Running, now: number): void {
    const ms = now - t.start;
    if (t.move === 'wait' && !t.ready() && ms < MAX_HOLD) return;
    if (t.move === 'wait') t.phase = 'out';
    const length = t.move === 'wait' ? 0 : isPage(t.move) ? 200 : this.curtain.duration(`${CURTAINS[t.move].name}_${t.phase}`);
    if (t.phase === 'in' && ms >= length) {
      Object.assign(t, { phase: 'hold', start: now });
      const { change } = t;
      t.change = null;
      change?.();
    } else if (t.phase === 'hold' && ms >= MIN_HOLD && (t.ready() || ms >= MAX_HOLD)) {
      Object.assign(t, { phase: 'out', start: now });
      if (t.move === 'cloud') this.playSfx('cloud_out');
      else if (t.move === 'garden' || t.move === 'mygarden') this.playSfx('loading_close');
    } else if (t.phase === 'out' && ms >= length) {
      this.canvas?.remove();
      this.canvas = null;
      this.still?.remove();
      this.still = null;
      this.now = null;
      for (const done of this.waiting.splice(0)) done();
    }
  }

  /**
   * `createWithSymbolNameForUIWithAutoFit` 0x2989874: drawn for 640 x 1136 and enlarged until it covers the screen.
   * `ShowBeginAction` 0x1c8a8a0 adds the loading indicator (z=5/6) during `in`, keeps it running seamlessly through
   * `hold` (`ShowHoldAction` 0x1c85820), and removes it via `ClearAction` at `ShowEndAction` 0x1c85dc4 (`out`).
   */
  private drawCurtain(
    ctx: CanvasRenderingContext2D,
    c: (typeof CURTAINS)[keyof typeof CURTAINS],
    t: Running,
    ms: number,
    ringMs: number,
    w: number,
    h: number,
  ): void {
    const s = Math.max(w / 640, h / 1136);
    ctx.scale(s, s);
    this.curtain.draw(ctx, `${c.name}_${t.phase}`, t.phase === 'hold' ? 0 : ms, false); // the hold is a single frame
    if (t.phase === 'in' || t.phase === 'hold') {
      ctx.scale(1 / s, 1 / s);
      this.drawRing(ctx, c.wait, ringMs, s);
    }
  }

  private drawRing(ctx: CanvasRenderingContext2D, symbol: string, ms: number, s: number): void {
    const sign = Math.min(s, 1.1); // the sign in the middle does not grow with a wide screen
    ctx.scale(sign, sign);
    this.curtain.draw(ctx, symbol, ms);
  }

  private drawPage(ctx: CanvasRenderingContext2D, p: (typeof PAGES)[keyof typeof PAGES], t: Running, ms: number, w: number, h: number): void {
    if (t.phase === 'out') ctx.canvas.style.opacity = String(Math.max(0, 1 - ms / 200));
    ctx.fillStyle = p.fill;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    const s = Math.min(w / 320, h / 480);
    ctx.scale(s, s);
    const at = (y: number, draw: () => void) => {
      ctx.save();
      ctx.translate(0, -y);
      ctx.scale(0.5, 0.5); // two texture pixels to a point
      draw();
      ctx.restore();
    };
    const deco = uiImage(p.deco);
    if (deco) {
      at(p.decoY, () => {
        const [dw, dh] = [deco.naturalWidth, deco.naturalHeight];
        ctx.drawImage(deco, -dw / 2, -dh / 2);
        const side = w / s - dw / 2; // on a wide screen its outer columns run on to the edges
        if (side <= 0) return;
        ctx.drawImage(deco, 0, 0, 1, dh, -dw / 2 - side, -dh / 2, side + 1, dh);
        ctx.drawImage(deco, dw - 1, 0, 1, dh, dw / 2 - 1, -dh / 2, side + 1, dh);
      });
    }
    const run = t.phase === 'out' ? 0 : ms;
    at(p.sceneY, () => this.pages.draw(ctx, p.scene, run));
    at(-105, () => this.pages.draw(ctx, p.icon, run));
    if (this.avatar) {
      const now = performance.now();
      const start = this.clipClock.sync(this.avatars.activeClipKey(this.avatar), now);
      this.avatars.setAppearance(
        start === this.avatar.animationStart ? this.avatar : { ...this.avatar, animationStart: start },
      );
      at(-50, () => this.avatars.draw(ctx, now, 0, 0, 1));
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.font = `700 9.5px ${WORLD_FONT}`;
    ctx.fillText(p.text, 0, 122);
    const bottom = h / 2 / s - 24;
    ctx.font = `700 10px ${WORLD_FONT}`;
    ctx.fillStyle = 'rgb(246, 255, 0)';
    ctx.fillText('TIP!', 0, bottom - 14);
    ctx.fillStyle = '#fff';
    ctx.fillText(t.tip, 0, bottom, 300);
  }
}

const CURTAIN_SYMBOLS = Object.values(CURTAINS).flatMap((c) => [`${c.name}_in`, `${c.name}_hold`, `${c.name}_out`, c.wait]);

export const transition = new SceneTransition();
