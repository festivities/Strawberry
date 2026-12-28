import { soundEngine } from '../audio/soundEngine';
import { beginFishing, castLine, endFishing, finishFishing, type Cast, type Catch, type SquareAsk, type SquareNpc } from '../net/fishing';
import { resolveAssetUrl } from '../net/urls';
import type { SquareRenderer } from '../world/squareRenderer';
import { art, errorText, esc, tell } from './dom';
import { coin } from './screens/shop';

const UI = '/ui_assets/UIImage_hd/';
/** The cast [S] `NaWorldFishing::Casting`: 1.5 s in the hand, then the float flies for 1 s. */
export const CAST_MS = 2500;
const RANKS = ['', 'c', 'b', 'a', 's'];

/**
 * The bite [S] `NaFSBitingGame`: after `wait` the player has `hook` milliseconds. A press before the bite, or none in
 * time, loses the fish. Times count from the moment the float lies in the water.
 */
export function pressResult(cast: Cast, at: number): 'early' | 'hit' | 'late' {
  if (at <= cast.wait) return 'early';
  return at - cast.wait <= cast.hook ? 'hit' : 'late';
}

export interface FishingDeps {
  ask: SquareAsk;
  scene: SquareRenderer;
  aid: string;
  cdnHost: string;
  onGems: () => void;
  onLeave: () => void;
}

/** Fishing at one spot, from sitting down to walking away (`FishingMain.plist`, `FishingResultPopup_*.plist`). */
export class FishingGame {
  private readonly host: HTMLElement;
  private readonly d: FishingDeps;
  private readonly spot: SquareNpc;
  private cast: Cast | null = null;
  /** Clock value when the float lies in the water. */
  private wet = 0;
  private timers: Array<ReturnType<typeof setTimeout>> = [];
  private closed = false;

  constructor(host: HTMLElement, spot: SquareNpc, deps: FishingDeps) {
    this.host = host;
    this.spot = spot;
    this.d = deps;
    host.innerHTML = '<button class="lp-fish-back" type="button" aria-label="Back"></button><div class="lp-fish-main"></div>';
    host.querySelector('.lp-fish-back')!.addEventListener('click', () => void this.leave());
    void this.run(async () => {
      if ((await beginFishing(deps.ask, spot.serial)) === null) throw new Error('');
      this.ready();
    });
  }

  private get main(): HTMLElement {
    return this.host.querySelector<HTMLElement>('.lp-fish-main')!;
  }

  private async run(step: () => Promise<void>): Promise<void> {
    try {
      await step();
    } catch (err) {
      if (this.closed) return;
      await tell(errorText(err));
      void this.leave();
    }
  }

  private later(ms: number, run: () => void): void {
    this.timers.push(setTimeout(() => !this.closed && run(), ms));
  }

  private stopTimers(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  private button(kind: 'start' | 'hit', run: () => void): HTMLButtonElement {
    this.main.innerHTML = `<button class="lp-fish-btn" type="button" aria-label="${kind === 'hit' ? 'HIT!' : 'START'}"><img src="${UI}btn_fishing_${kind}.png" alt="" /></button>`;
    const btn = this.main.querySelector('button')!;
    // The press counts, not the release: the window is two seconds.
    btn.addEventListener(kind === 'hit' ? 'pointerdown' : 'click', run);
    if (kind === 'hit') btn.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && !e.repeat && run());
    btn.focus({ preventScroll: true });
    return btn;
  }

  private ready(): void {
    if (this.closed) return;
    this.stopTimers();
    this.cast = null;
    this.d.scene.setFisher(this.d.aid, 'fish_idle', this.spot);
    this.button('start', () => void this.run(() => this.throwLine(false)));
  }

  private async throwLine(retry: boolean): Promise<void> {
    this.main.innerHTML = '';
    const cast = await castLine(this.d.ask, retry);
    if (this.closed) return;
    if (!cast) {
      await tell(retry ? 'Not enough gems.' : 'An error has occurred. Please try again.');
      return this.ready();
    }
    if (retry) this.d.onGems();
    this.cast = cast;
    const { scene, aid } = this.d;
    soundEngine.playSfx('fish_cast');
    scene.setFisher(aid, 'fish_casting_1', this.spot);
    scene.setFloat(aid, 'float_casting');
    this.later(1300, () => scene.setFisher(aid, 'fish_casting_2', this.spot));
    this.wet = performance.now() + CAST_MS;
    this.later(CAST_MS, () => {
      scene.setFisher(aid, 'fish_wait', this.spot);
      scene.setFloat(aid, '02_float_ready');
    });
    if (cast.rare) this.later(CAST_MS + 2000, () => scene.setFloat(aid, '17_rare_fish'));
    this.later(CAST_MS + cast.wait, () => {
      soundEngine.playSfx('fish_hit');
      scene.setFisher(aid, 'fish_strike', this.spot);
      scene.setFloat(aid, '04_float_hit');
      this.main.querySelector<HTMLElement>('.lp-fish-btn')?.style.setProperty('--hook', `${cast.hook}ms`);
      this.main.querySelector('.lp-fish-btn')?.setAttribute('data-bite', 'true');
    });
    this.later(CAST_MS + cast.wait + cast.hook + 1, () => void this.pull(false));
    this.button('hit', () => {
      if (this.cast && performance.now() >= this.wet) void this.pull(pressResult(this.cast, performance.now() - this.wet) === 'hit');
    });
  }

  private pull(hooked: boolean): Promise<void> {
    if (!this.cast) return Promise.resolve();
    this.cast = null; // one result per cast
    this.stopTimers();
    this.main.innerHTML = '';
    return this.run(async () => {
      const got = await finishFishing(this.d.ask, hooked);
      if (this.closed) return;
      const { scene, aid } = this.d;
      scene.setFisher(aid, got.caught ? 'fish_success_1' : 'fish_fail', this.spot);
      scene.setFloat(aid, got.caught ? '15_success_water' : null);
      soundEngine.playSfx(got.caught ? 'fish_get' : 'fish_miss');
      if (got.gems) this.d.onGems();
      this.later(got.caught ? 1400 : 900, () => this.result(got));
    });
  }

  private result(got: Catch): void {
    this.d.scene.setFloat(this.d.aid, null);
    const badge = RANKS[got.level];
    this.main.innerHTML = got.caught
      ? `<div class="lp-fish-pop" role="dialog" aria-label="GET!">
          <img class="lp-fish-title" src="${UI}fishing_resultpop_title_get.png" alt="GET!" />
          <div class="lp-fish-pic">${art(resolveAssetUrl(got.image, this.d.cdnHost), '', `${UI}dummy_fish.png`)}${badge ? art(`${UI}img_fishing_badge_big_${badge}1.png`, 'lp-fish-badge') : ''}</div>
          <strong>${esc(got.name)}</strong><button class="lp-fish-ok" type="button">OK</button></div>`
      : `<div class="lp-fish-pop" role="dialog" aria-label="MISS!">
          <img class="lp-fish-title" src="${UI}fishing_resultpop_title_fail.png" alt="MISS!" />
          <div class="lp-fish-pic" data-miss="true">${art(`${UI}img_fishing_miss${got.retry ? '_rare' : ''}.png`)}</div>
          <p>${got.retry ? 'Go fishing again with the same fish?' : 'Try perfecting your timing \nfor the best catches.'}</p>
          <div class="lp-fish-row"><button class="lp-fish-ok" type="button">${got.retry ? 'CANCEL' : 'OK'}</button>${got.retry ? `<button class="lp-fish-ok" type="button" data-retry><small>Retry</small>${coin('GEM')}${got.retry.toLocaleString()}</button>` : ''}</div></div>`;
    const buttons = this.main.querySelectorAll('button');
    buttons[0].focus({ preventScroll: true });
    buttons[0].addEventListener('click', async () => {
      if (got.baitGone) await tell('You’ve used all baits.\nChanged to basic bait.');
      this.ready();
    });
    this.main.querySelector('[data-retry]')?.addEventListener('click', () => void this.run(() => this.throwLine(true)));
  }

  /** Stands up. `quiet` is for a scene that is already gone. */
  async leave(quiet = false): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.stopTimers();
    this.host.replaceChildren();
    this.d.scene.setFisher(this.d.aid, null);
    this.d.scene.setFloat(this.d.aid, null);
    if (quiet) return;
    this.d.onLeave();
    await endFishing(this.d.ask).catch(() => undefined); // the server also ends it when the player walks out
  }
}
