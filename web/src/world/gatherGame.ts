import type { EffectSet } from '../avatar/effects';
import { soundEngine } from '../audio/soundEngine';
import { uiImage } from './isoView';

/** Taps that fill one row of the ore's gauge [S] `NaTouchGameTouchController::onInit` 0x1ed7b4c. */
const TAPS = 3;
/** A gem grows in this time, and the next blow counts once it stands (`uicomp_action` of `DiggingGauge.plist`). */
const GEM = 310;
/** Lengths of the clips: `mining_act` 18, `absorb_act` 60 and both `_surprise` 41 frames of 1/30 s. */
const BLOW = 600;
const RUBBING = 2000;
const SURPRISE = 1367;

export interface GatherHooks {
  /** Tells the server; false when it no longer counts. */
  touch: () => Promise<boolean>;
  /** The avatar's clip; `once` returns to standing. */
  pose: (clip: string, once?: boolean) => void;
  over: (won: boolean) => void;
}

/** What the scene needs to know of a game: its touches, and a drawing over everything. */
export interface SceneGame {
  /** `unit` is one of the original's 640 across a phone, in CSS px. */
  pointer: (type: 'down' | 'move' | 'up', x: number, y: number, unit: number) => void;
  /** `at` is the middle of the thing on the screen, `top` its upper edge, `scale` CSS px per world px. */
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number, now: number, at: { x: number; y: number; top: number }, scale: number) => void;
}

function drawEffect(ctx: CanvasRenderingContext2D, art: EffectSet, symbol: string, x: number, y: number, s: number, ms: number, loop = false): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  art.draw(ctx, symbol, ms, loop);
  ctx.restore();
}

/** Size of a gem `ms` after it was won: it grows to 1.08, falls to 0.92 and settles, each in a tenth of a second. */
export function gemSize(ms: number): number {
  const steps = [0, 0, 1.08, 0.92, 1];
  const times = [0, 10, 110, 210, 310];
  for (let i = 1; i < times.length; i++) {
    if (ms < times[i]) return steps[i - 1] + ((steps[i] - steps[i - 1]) * (ms - times[i - 1])) / (times[i] - times[i - 1]);
  }
  return 1;
}

/**
 * The game at the Garden's ore and tree: blows of a hammer, or rubbing with a wand (`DiggingGauge.plist`,
 * `EssenceGauge.plist`, `NaGardenTouchGameMiningLayer`, `NaGardenTouchGameEssenceLayer`).
 */
export class GatherGame implements SceneGame {
  private stage = 0;
  private filled = 0;
  private gemAt = -GEM;
  private actUntil = 0;
  private speech: { symbol: string; start: number } | null = null;
  private spark = 0;
  private pausedUntil = 0;
  private last: { x: number; y: number } | null = null;
  private rubbedAt = 0;
  private touchedAt = performance.now();
  private overAt = 0;

  private readonly kind: 'ore' | 'essence';
  private readonly stages: number;
  private readonly patience: number;
  private readonly rub: number;
  private readonly art: EffectSet;
  private readonly hooks: GatherHooks;

  /** `patience`: milliseconds without a touch after which it is lost. `rub`: how far a finger goes to fill one bar. */
  constructor(kind: 'ore' | 'essence', stages: number, patience: number, rub: number, art: EffectSet, hooks: GatherHooks) {
    this.kind = kind;
    this.stages = stages;
    this.patience = patience;
    this.rub = rub;
    this.art = art;
    this.hooks = hooks;
  }

  pointer(type: 'down' | 'move' | 'up', x: number, y: number, unit: number): void {
    const now = performance.now();
    if (this.overAt) return;
    this.touchedAt = now;
    if (now < this.pausedUntil) return;
    const mine = this.kind === 'ore';
    if ((type === 'down' || (type === 'move' && !mine)) && now >= this.actUntil) {
      this.actUntil = now + (mine ? BLOW : RUBBING);
      this.hooks.pose(mine ? 'mining_act' : 'absorb_act', true);
    }
    if (mine) {
      if (type !== 'up' || this.filled >= TAPS || now - this.gemAt < GEM) return;
      this.filled++;
      this.gemAt = now;
      this.sparkle('007_mining_eff', now);
      return this.tell();
    }
    if (type === 'move' && this.last) {
      this.filled += Math.hypot(x - this.last.x, y - this.last.y) / unit / this.rub;
      this.sparkle('002_col_eff', now);
      if (now - this.rubbedAt > 260) {
        this.rubbedAt = now;
        soundEngine.playSfx('gather');
      }
      if (this.filled >= 1) {
        this.last = null;
        this.tell();
        return this.nextStage(now);
      }
    }
    this.last = type === 'up' ? null : { x, y };
  }

  /** One at a time: a new one waits until the last has gone. */
  private sparkle(symbol: string, now: number): void {
    if (now - this.spark > this.art.duration(symbol)) this.spark = now;
  }

  private tell(): void {
    void this.hooks.touch().then((ok) => !ok && this.finish(false), () => this.finish(false));
  }

  private nextStage(now: number): void {
    this.stage++;
    const mine = this.kind === 'ore';
    if (this.stage >= this.stages) return this.finish(true);
    this.filled = 0;
    this.pausedUntil = now + SURPRISE;
    this.actUntil = 0;
    this.speech = { symbol: this.stage === 1 ? '005_speech_rare' : '006_speech_super', start: now };
    soundEngine.playSfx('gather_stage');
    this.hooks.pose(mine ? 'mining_surprise' : 'absorb_surprise', true);
  }

  private finish(won: boolean): void {
    if (this.overAt) return;
    this.overAt = performance.now();
    this.hooks.pose(`${this.kind === 'ore' ? 'mining' : 'absorb'}_${won ? 'like' : 'fail'}`, true);
    this.hooks.over(won);
  }

  private step(now: number): void {
    if (this.overAt) return;
    if (this.kind === 'ore' && this.filled >= TAPS && now - this.gemAt >= GEM) this.nextStage(now);
    if (now < this.pausedUntil) this.touchedAt = now;
    if (now - this.touchedAt > this.patience) this.finish(false);
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, now: number, at: { x: number; y: number; top: number }, scale: number): void {
    this.step(now);
    const mine = this.kind === 'ore';
    const pt = Math.min(w / 320, h / 480, 1.8);
    if (this.spark) drawEffect(ctx, this.art, mine ? '007_mining_eff' : '002_col_eff', at.x, mine ? at.top : at.y, scale, now - this.spark);
    if (this.overAt) return;
    // Everything below is in points from the middle of the screen, up is positive; pictures have two pixels to a point.
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(pt, pt);
    const put = (name: string, x: number, y: number, part = 1, size = 1) => {
      const img = uiImage(name);
      if (!img || part <= 0 || size <= 0) return;
      const [iw, ih] = [(img.naturalWidth / 2) * size, (img.naturalHeight / 2) * size];
      ctx.drawImage(img, 0, 0, img.naturalWidth * part, img.naturalHeight, x - iw / 2, -y - ih / 2, iw * part, ih);
    };
    if (mine) {
      put('digging_gauge_bg_1', 0, 68);
      const socket = (i: number) => 36 * (i - 1);
      const since = now - this.gemAt;
      // The next socket fills with light in a second after a blow (`SetTimer` 0x1f4dd14).
      if (this.filled > 0 && this.filled < TAPS) {
        const [x, turn] = [socket(this.filled), Math.min(1, since / 1000) * 2 * Math.PI];
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x, -68);
        ctx.arc(x, -68, 20, -Math.PI / 2, turn - Math.PI / 2);
        ctx.clip();
        put('digging_gauge_timer', x, 68);
        ctx.restore();
      }
      for (let i = 0; i < this.filled; i++) {
        const newest = i === this.filled - 1;
        ctx.globalAlpha = newest ? Math.min(1, Math.max(0, since - 10) / 200) : 1;
        put(`digging_gauge_${Math.min(3, this.stage + 1)}`, socket(i), 68, 1, newest ? gemSize(since) : 1);
      }
      ctx.globalAlpha = 1;
    } else {
      const bar = `essence_gauge_${Math.min(3, this.stage + 1)}`;
      put('essence_gauge_bg_1', 0, 117);
      put(bar, 0, 117, Math.min(1, this.filled));
      put('essence_gauge_effect', 0, 117);
      put('essence_gauge_bg_2', 0, 117);
      put('essence_gauge_bg_3', 0, 117);
      const wide = (uiImage(bar)?.naturalWidth ?? 0) / 2;
      // A glow runs ahead of the bar and stays behind at 93 of 100 (`SetGaugeEffect` 0x1f4cd70).
      if (this.filled > 0) drawEffect(ctx, this.art, '004_gauge_eff', (Math.min(0.93, this.filled) - 0.5) * wide, -117, 0.5, now, true);
    }
    if (this.speech) drawEffect(ctx, this.art, this.speech.symbol, 0, mine ? -130 : -175, 0.5, now - this.speech.start);
    ctx.restore();
  }
}

/** Seconds of the Garden's fishing [S] `NaFishingGameLayer::NaFishingGameLayer` 0x1f509c0. */
const CAST = 3500;
const BITE = [2000, 4500] as const;
const WINDOW = 3000;
const REEL = 2000;
const SHOWN = 1500;

/**
 * Fishing in the Garden's pond [S] `NaFishingGameLayer` (`Casting` 0x1fc6ac8, `update` 0x1fc6c80, `ccTouchBegan`
 * 0x1f8a238, `Result` 0x1f89e8c): the line goes out by itself, a fish bites, and a touch in time brings it in.
 */
export class PondGame implements SceneGame {
  private state: 'cast' | 'wait' | 'bite' | 'reel' | 'out' = 'cast';
  private since = performance.now();
  private bite = this.nextBite();
  private hits = 0;
  private float: { symbol: string; start: number; loop: boolean } | null = null;
  private readonly start = this.since;
  private readonly later: Array<{ at: number; run: () => void }> = [];

  private readonly need: number;
  private readonly art: EffectSet;
  private readonly hooks: GatherHooks;

  /** `rare` is the server's grade: 0 takes one touch, 1 two and 2 three. */
  constructor(rare: number, art: EffectSet, hooks: GatherHooks) {
    this.need = [1, 2, 3][rare] ?? 1;
    this.art = art;
    this.hooks = hooks;
    hooks.pose('nfish_throw_1');
    this.later.push(
      { at: this.start + 700, run: () => this.state === 'cast' && hooks.pose('nfish_throw_2') },
      { at: this.start + 1300, run: () => this.show('float_casting', false) },
      { at: this.start + 2900, run: () => this.state === 'cast' && hooks.pose('nfish_wait') },
      { at: this.start + 1300 + 2077, run: () => this.show('101_float_ready') },
    );
  }

  private nextBite(): number {
    return BITE[0] + Math.random() * (BITE[1] - BITE[0]);
  }

  private show(symbol: string, loop = true): void {
    this.float = { symbol, start: performance.now(), loop };
  }

  private enter(state: PondGame['state']): void {
    this.state = state;
    this.since = performance.now();
  }

  pointer(type: 'down' | 'move' | 'up'): void {
    if (type !== 'down') return;
    if (this.state === 'wait') this.result('early');
    if (this.state !== 'bite') return;
    this.hits++;
    void this.hooks.touch().catch(() => undefined);
    if (this.hits < this.need) {
      this.hooks.pose('nfish_fight');
      this.bite = this.nextBite();
      return this.enter('wait');
    }
    this.enter('reel');
    this.hooks.pose('nfish_hit');
    this.later.push({ at: this.since + 167, run: () => this.state === 'reel' && this.hooks.pose('nfish_hitting') });
    this.show('102_float_hit');
    soundEngine.playSfx('pond_reel');
  }

  private result(how: 'caught' | 'early' | 'late'): void {
    this.enter('out');
    this.float = null;
    if (how === 'caught') {
      this.show('103_success_water', false);
      this.hooks.pose('nfish_success');
      this.later.push({ at: this.since + 767, run: () => this.hooks.pose('nfish_like') });
    } else this.hooks.pose(how === 'early' ? 'nfish_collect' : 'nfish_fail', true);
    this.later.push({ at: this.since + SHOWN, run: () => this.hooks.over(how === 'caught') });
  }

  private step(now: number): void {
    for (const l of this.later.splice(0)) l.at <= now ? l.run() : this.later.push(l);
    const ms = now - this.since;
    if (this.state === 'cast' && ms > CAST) this.enter('wait');
    else if (this.state === 'wait' && ms > this.bite) {
      this.enter('bite');
      this.hooks.pose(this.need > 1 ? 'nfish_surprise' : 'nfish_fight');
      this.show(['108_hit_ani_normal', '109_hit_ani_rare', '110_hit_ani_super'][this.hits] ?? '110_hit_ani_super');
      soundEngine.playSfx(this.need > 1 ? 'gather_stage' : 'fish_hit');
    } else if (this.state === 'bite' && ms > WINDOW) this.result('late');
    else if (this.state === 'reel' && ms > REEL) this.result('caught');
  }

  /** Whether the float is out, and how far it still is on its way: 1 at the throw, 0 where it lies. */
  get flight(): number {
    return Math.max(0, Math.min(1, 1 - (performance.now() - this.start - 1500) / 1000));
  }

  draw(ctx: CanvasRenderingContext2D, _w: number, _h: number, now: number, at: { x: number; y: number }, scale: number): void {
    this.step(now);
    if (this.float) drawEffect(ctx, this.art, this.float.symbol, at.x, at.y, scale, now - this.float.start, this.float.loop);
  }
}
