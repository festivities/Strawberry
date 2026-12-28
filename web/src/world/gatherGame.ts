import type { EffectSet } from '../avatar/effects';
import { soundEngine } from '../audio/soundEngine';
import { uiImage } from './isoView';

/** Taps that fill one row of the ore's gauge [S] `NaTouchGameTouchController::onInit` 0x1ed7b4c. */
const TAPS = 3;
/** One blow of the hammer, and when it lands: 18 frames, the sparks at the 8th (`h_f_mining_act.avc`). */
const BLOW = 600;
const LANDS = 270;
/** `[I]` how far a finger rubs the crystal to fill one bar, in 640ths of the screen's width. */
const RUB = 3500;
const SURPRISE = 1370;

export interface GatherHooks {
  /** Tells the server; false when it no longer counts. */
  touch: () => Promise<boolean>;
  /** The avatar's clip; `once` returns to standing. */
  pose: (clip: string | null, once?: boolean) => void;
  over: (won: boolean) => void;
}

/**
 * The game at the Garden's ore and crystal: blows of a hammer, or rubbing with a wand (`DiggingGauge.plist`,
 * `EssenceGauge.plist`, `NaGardenTouchGameMiningLayer`, `NaGardenTouchGameEssenceLayer`).
 */
export class GatherGame {
  private stage = 0;
  private filled = 0;
  private blowAt = 0;
  private landed = true;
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
  private readonly art: EffectSet;
  private readonly hooks: GatherHooks;

  /** `patience`: milliseconds without a touch after which it is lost. */
  constructor(kind: 'ore' | 'essence', stages: number, patience: number, art: EffectSet, hooks: GatherHooks) {
    this.kind = kind;
    this.stages = stages;
    this.patience = patience;
    this.art = art;
    this.hooks = hooks;
  }

  pointer(type: 'down' | 'move' | 'up', x: number, y: number, width: number): void {
    const now = performance.now();
    if (this.overAt || now < this.pausedUntil) return;
    this.touchedAt = now;
    if (this.kind === 'ore') {
      if (type !== 'down' || now - this.blowAt < BLOW) return;
      this.blowAt = now;
      this.landed = false;
      this.hooks.pose('mining_act');
      return;
    }
    if (type === 'down') this.hooks.pose('absorb_act');
    if (type === 'move' && this.last) {
      this.filled += (Math.hypot(x - this.last.x, y - this.last.y) * 640) / width / RUB;
      if (now - this.rubbedAt > 260) {
        this.rubbedAt = now;
        soundEngine.playSfx('gather');
      }
      if (now - this.spark > this.art.duration('002_col_eff')) this.spark = now;
      if (this.filled >= 1) {
        this.last = null;
        this.count();
        return this.nextStage(now);
      }
    }
    this.last = type === 'up' ? null : { x, y };
    if (type === 'up') this.hooks.pose(null);
  }

  private count(): void {
    void this.hooks.touch().then((ok) => !ok && this.finish(false), () => this.finish(false));
  }

  private nextStage(now: number): void {
    this.stage++;
    const mine = this.kind === 'ore';
    if (this.stage >= this.stages) return this.finish(true);
    this.filled = 0;
    this.pausedUntil = now + SURPRISE;
    this.speech = { symbol: this.stage === 1 ? '005_speech_rare' : '006_speech_super', start: now };
    soundEngine.playSfx('gather_stage');
    this.hooks.pose(mine ? 'mining_surprise' : 'absorb_surprise', true);
  }

  private finish(won: boolean): void {
    if (this.overAt) return;
    this.overAt = performance.now();
    if (won) soundEngine.playSfx('gather_done');
    this.hooks.pose(`${this.kind === 'ore' ? 'mining' : 'absorb'}_${won ? 'like' : 'fail'}`, true);
    this.hooks.over(won);
  }

  private step(now: number): void {
    if (this.overAt) return;
    if (!this.landed && now - this.blowAt >= LANDS) {
      this.landed = true;
      this.spark = now;
      this.filled++;
      this.count();
    }
    if (this.landed && this.blowAt && now - this.blowAt >= BLOW) {
      this.blowAt = 0;
      this.hooks.pose(null);
      if (this.filled >= TAPS) this.nextStage(now);
    }
    if (now < this.pausedUntil) this.touchedAt = now;
    if (now - this.touchedAt > this.patience) this.finish(false);
  }

  /** `at` is the middle of the ore or crystal on the screen, `top` its upper edge, `scale` CSS px per world px. */
  draw(ctx: CanvasRenderingContext2D, w: number, h: number, now: number, at: { x: number; y: number; top: number }, scale: number): void {
    this.step(now);
    const mine = this.kind === 'ore';
    const pt = Math.min(w / 320, h / 480, 1.8);
    const effect = (symbol: string, x: number, y: number, s: number, ms: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(s, s);
      this.art.draw(ctx, symbol, ms, false);
      ctx.restore();
    };
    if (this.spark && mine) effect('007_mining_eff', at.x, at.top, scale, now - this.spark);
    else if (this.spark) effect('002_col_eff', at.x, at.y, pt / 2, now - this.spark);
    if (this.overAt) return;
    // Everything below is in points from the middle of the screen, up is positive; pictures have two pixels to a point.
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(pt, pt);
    const put = (name: string, x: number, y: number, part = 1) => {
      const img = uiImage(name);
      if (!img || part <= 0) return;
      const [iw, ih] = [img.naturalWidth / 2, img.naturalHeight / 2];
      ctx.drawImage(img, 0, 0, img.naturalWidth * part, img.naturalHeight, x - iw / 2, -y - ih / 2, iw * part, ih);
    };
    if (mine) {
      put('digging_gauge_bg_1', 0, 68);
      const socket = (i: number) => 36 * (i - 1);
      for (let i = 0; i < Math.min(TAPS, this.filled); i++) put(`digging_gauge_${Math.min(3, this.stage + 1)}`, socket(i), 68);
      if (this.blowAt && !this.landed && this.filled < TAPS) {
        ctx.save();
        ctx.beginPath();
        const turn = Math.min(1, (now - this.blowAt) / LANDS) * 2 * Math.PI;
        ctx.moveTo(socket(this.filled), -68);
        ctx.arc(socket(this.filled), -68, 20, -Math.PI / 2, turn - Math.PI / 2);
        ctx.clip();
        put('digging_gauge_timer', socket(this.filled), 68);
        ctx.restore();
      }
    } else {
      put('essence_gauge_bg_1', 0, 117);
      put(`essence_gauge_${Math.min(3, this.stage + 1)}`, 0, 117, Math.min(1, this.filled));
      put('essence_gauge_effect', 0, 117);
      put('essence_gauge_bg_2', 0, 117);
      put('essence_gauge_bg_3', 0, 117);
    }
    if (this.speech) effect(this.speech.symbol, 0, mine ? -130 : -175, 0.5, now - this.speech.start);
    ctx.restore();
  }
}
