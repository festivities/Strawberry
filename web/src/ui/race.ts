import { soundEngine } from '../audio/soundEngine';
import { EffectSet } from '../avatar/effects';
import { AssetCache } from '../net/cache';
import type { SquareAsk } from '../net/fishing';
import {
  decodeFinish,
  decodeRaceResult,
  decodeRaceRoom,
  decodeTrack,
  PX_PER_SPEED,
  RACE_PUSH,
  raceAgain,
  racePosition,
  raceReady,
  type RaceOutcome,
  type RaceTrack,
} from '../net/race';
import { pbFirstNumber } from '../net/proto';
import type { SquareEnterInfo, SquarePlayer } from '../net/squareWs';
import { squareTileToPx } from '../world/iso';
import { SquareRenderer } from '../world/squareRenderer';
import { art, ask as question, errorText, esc, tell } from './dom';
import { NO_TICKETS } from './screens/ride';
import { itemArt } from './screens/shop';

const UI = '/ui_assets/UIImage_hd/';
const NONE = new Uint8Array(0);
/** The original answers the track after its loading page [S] message 0x30A0, 3 s. */
const LOADED_AFTER = 3000;
const REPORT_EVERY = 500;

export interface RaceDeps {
  ask: SquareAsk;
  send: (msgid: number, body: Uint8Array) => void;
  me: SquarePlayer;
  cdnHost: string;
  /** Goes to the world the server named (`cr_move_Ingame_theme_req`); `enter` follows. */
  move: (world: Uint8Array) => void;
  onMoney: () => void;
  onLeave: () => void;
}

/** The Riding Pet Race over the whole page: waiting room, race and result (`square_ridingpet_game*.plist`). */
export class PetRace {
  private readonly d: RaceDeps;
  private readonly root = document.createElement('div');
  private readonly hud: HTMLElement;
  private readonly fx: HTMLCanvasElement;
  private readonly scene: SquareRenderer;
  private readonly effects: EffectSet;
  private readonly pages: EffectSet;
  private mapSize = 160;
  private ready = false;
  private racing = false;
  private pet = { code: '', name: '' };
  private track: RaceTrack | null = null;
  private startedAt = 0;
  private shown: { symbol: string; start: number } | null = null;
  private loading = true;
  private frame = 0;
  private closed = false;
  private timers: Array<ReturnType<typeof setTimeout>> = [];
  private reports: ReturnType<typeof setInterval> | undefined;

  constructor(deps: RaceDeps, info: SquareEnterInfo) {
    this.d = deps;
    const cache = new AssetCache(64);
    this.effects = new EffectSet(cache, () => deps.cdnHost, 'pet_minigame_ef.aniproj', 'pet_minigame_ef/');
    this.pages = new EffectSet(cache, () => deps.cdnHost, 'disneysq_loading.aniproj', 'disneysq_loading/');
    this.root.className = 'lp-race';
    this.root.innerHTML = '<canvas></canvas><canvas></canvas><div class="lp-race-hud"></div>';
    this.hud = this.root.querySelector<HTMLElement>('.lp-race-hud')!;
    const [world, fx] = this.root.querySelectorAll('canvas');
    this.fx = fx;
    document.body.append(this.root);
    this.scene = new SquareRenderer(world, { onActorTap: () => undefined, onWalk: () => undefined });
    this.scene.setCdnHost(deps.cdnHost);
    this.scene.setLocalAid(deps.me.aid);
    this.effects.ready(['01_start_count', '01_start_txt', '02_2_finish_txt_ef']);
    soundEngine.setSceneBgm('race');
    this.enter(info);
    this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  /** The racing world is loading: the server sends the waiting room a moment later. */
  enter(info: SquareEnterInfo): void {
    this.scene.loadSquareMap(info.themeId, info.mapFile);
    this.ready = false;
    this.racing = false;
    this.track = null;
    this.shown = null;
    this.loading = true;
    this.hud.innerHTML = '<p class="lp-race-wait" role="status">Connecting to the server...</p>';
  }

  /** Messages of the race nobody asked for. */
  push(msgid: number, body: Uint8Array): void {
    if (this.closed) return;
    if (msgid === RACE_PUSH.room) {
      const room = decodeRaceRoom(body);
      this.ready = room.ready;
      this.pet = { code: room.pet, name: room.petName };
      this.loading = false;
      if (!this.track) this.drawRoom();
    } else if (msgid === RACE_PUSH.track) this.load(decodeTrack(body));
    else if (msgid === RACE_PUSH.countdown) this.count(pbFirstNumber(body, 1));
    else if (msgid === RACE_PUSH.go) this.go();
    else if (msgid === RACE_PUSH.finish) this.arrived(decodeFinish(body).seconds);
    else if (msgid === RACE_PUSH.result) this.end(decodeRaceResult(body));
  }

  leave(quiet = false): void {
    if (this.closed) return;
    this.closed = true;
    cancelAnimationFrame(this.frame);
    clearInterval(this.reports);
    this.timers.forEach(clearTimeout);
    this.scene.destroy();
    this.root.remove();
    if (!quiet) this.d.onLeave();
  }

  private later(ms: number, run: () => void): void {
    this.timers.push(setTimeout(() => !this.closed && run(), ms));
  }

  private on(sel: string, run: () => void): void {
    this.hud.querySelector(sel)?.addEventListener('click', run);
  }

  private async askLeave(): Promise<void> {
    if (!this.racing || (await question('Leave?', 'Exit'))) this.leave();
  }

  /** `square_ridingpet_game_ready.plist`; Cherry's races have one seat. */
  private drawRoom(): void {
    const seat = `<div class="lp-race-seat">${art(`${UI}square_ridingpet_game_ready_master.png`, 'lp-race-master')}<strong>${esc(this.d.me.name)}</strong><span class="lp-shop-art">${itemArt(this.pet.code, this.d.cdnHost)}</span>${art(`${UI}square_ridingpet_game_ready_list_ready${this.ready ? '' : '_off'}.png`, 'lp-race-flag')}</div>`;
    this.hud.innerHTML = `
      <div class="lp-race-room" role="dialog" aria-label="Ready for Normal Game">
        <header>${art(`${UI}square_ridingpet_game_ready_title.png`)}<button type="button" data-x aria-label="Close">${art(`${UI}square_ridingpet_close.png`)}</button></header>
        <div class="lp-race-board">
          <figure><span class="lp-shop-art">${itemArt(this.pet.code, this.d.cdnHost)}</span><figcaption>${esc(this.pet.name)}</figcaption></figure>
          <div>${seat}</div>
        </div>
        <footer><button type="button" data-ready>${this.ready ? 'Cancel Ready' : 'Ready'}</button><button type="button" data-start ${this.ready ? '' : 'disabled'}>Game Start</button></footer>
      </div>`;
    this.on('[data-x]', () => void this.askLeave());
    this.on('[data-ready]', () => {
      soundEngine.playSfx('race_ready');
      this.d.send(86, raceReady(!this.ready));
    });
    this.on('[data-start]', () => this.d.send(71, NONE));
  }

  private load(track: RaceTrack | null): void {
    if (!track) return void tell(NO_TICKETS);
    this.track = track;
    this.racing = true;
    this.scene.mountRacer(this.d.me, track.pet, track.start);
    this.hud.innerHTML = `
      <div class="lp-race-top">
        <div class="lp-race-name"><strong>${esc(this.d.me.name)}</strong><small>${esc(this.pet.name)}</small></div>
        <div class="lp-race-map" role="progressbar" aria-label="FINISH" aria-valuemin="0" aria-valuemax="100"><i></i>${art(`${UI}ridingpet_game_map_goal.png`)}</div>
        <button type="button" data-x aria-label="Close">${art(`${UI}ridingpet_game_close.png`)}</button>
        <time>${art(`${UI}ridingpet_game_time_on.png`)}<b>${track.seconds}</b></time>
      </div>`;
    this.on('[data-x]', () => void this.askLeave());
    this.later(LOADED_AFTER, () => this.d.send(72, NONE));
  }

  private count(seconds: number): void {
    this.shown = { symbol: '01_start_count', start: performance.now() };
    soundEngine.playSfx('race_ready');
    this.hud.querySelector('.lp-race-top')?.setAttribute('data-count', String(seconds));
  }

  private go(): void {
    const t = this.track;
    if (!t) return;
    this.shown = { symbol: '01_start_txt', start: performance.now() };
    soundEngine.playSfx('race_start');
    this.startedAt = performance.now();
    this.scene.race(t.finish, t.speed * PX_PER_SPEED);
    this.report();
    this.reports = setInterval(() => this.report(), REPORT_EVERY);
  }

  /** The server watches the positions and calls the arrival. */
  private report(): void {
    const at = this.scene.racer;
    const t = this.track;
    if (!at || !t) return;
    const to = squareTileToPx(t.finish.tx, t.finish.ty, this.mapSize);
    this.d.send(76, racePosition(at, to, at.dir, at.running ? at : t.finish, t.keys.shift() ?? 0, t.speed));
  }

  private arrived(seconds: number): void {
    clearInterval(this.reports);
    this.shown = { symbol: '02_2_finish_txt_ef', start: performance.now() };
    soundEngine.playSfx('race_finish');
    this.startedAt = 0;
    const clock = this.hud.querySelector('time b');
    for (let s = seconds; s >= 0; s--) this.later((seconds - s) * 1000, () => clock && (clock.textContent = String(s)));
  }

  /** `square_ridingpet_game_result_list.plist`. */
  private end(r: RaceOutcome): void {
    clearInterval(this.reports);
    this.racing = false;
    this.shown = null;
    soundEngine.playSfx(r.rank ? 'race_win' : 'race_retire');
    this.d.onMoney();
    this.hud.innerHTML = `
      <div class="lp-race-end" role="dialog" aria-label="${r.rank ? 'FINISH' : 'RETIRE'}">
        <p class="lp-race-purse"><span>${art(`${UI}ridingpet_game_result_top_btn_ico1.png`)}${r.tickets}/${r.maxTickets}</span><span>${art(`${UI}ridingpet_game_result_top_btn_ico2.png`)}${r.points.toLocaleString()}</span></p>
        <button type="button" data-x aria-label="Close">${art(`${UI}ridingpet_game_result_close.png`)}</button>
        <h2>${r.rank ? `FINISH ${r.rank}${['th', 'st', 'nd', 'rd'][r.rank] ?? 'th'} place!` : 'RETIRE…'}</h2>
        <p>${r.rank ? "Congratulations. You're in!" : "Though you didn't make it\nyour passion was amazing!"}</p>
        <div class="lp-race-list">${art(`${UI}ridingpet_game_result_list_deco.png`, 'lp-race-cat')}
          <div class="lp-race-row">${r.rank ? art(`${UI}ridingpet_game_result_list_rank${r.rank}.png`) : ''}<strong>${esc(this.d.me.name)}</strong>
            <small>Lv.${r.level} ${esc(r.gradeName)}</small><i style="--v:${r.expMax ? Math.min(100, (100 * r.exp) / r.expMax) : 0}%"></i></div></div>
        <footer><button type="button" data-again>Rematch</button><button type="button" data-out>Move to Lobby</button></footer>
      </div>`;
    this.on('[data-x]', () => this.leave());
    this.on('[data-out]', () => this.leave());
    this.on('[data-again]', () => void this.again());
    if (r.levelUp) void tell(`Congratulations!\nNow you're Level ${r.level}.`);
  }

  private async again(): Promise<void> {
    try {
      const world = await raceAgain(this.d.ask);
      if (world) this.d.move(world);
      else await tell(NO_TICKETS);
    } catch (err) {
      await tell(errorText(err));
    }
  }

  private tick(now: number): void {
    if (this.closed) return;
    this.frame = requestAnimationFrame((t) => this.tick(t));
    const t = this.track;
    const at = this.scene.racer;
    if (t && at && this.racing) {
      const share = Math.max(0, Math.min(1, (at.tx + at.ty - t.start.tx - t.start.ty) / (t.finish.tx + t.finish.ty - t.start.tx - t.start.ty || 1)));
      const map = this.hud.querySelector<HTMLElement>('.lp-race-map');
      map?.style.setProperty('--at', `${share * 100}%`);
      map?.setAttribute('aria-valuenow', String(Math.round(share * 100)));
      const clock = this.startedAt && this.hud.querySelector('time b');
      if (clock) clock.textContent = String(Math.max(0, Math.ceil(t.seconds - (now - this.startedAt) / 1000)));
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { clientWidth: w, clientHeight: h } = this.root;
    if (this.fx.width !== Math.round(w * dpr) || this.fx.height !== Math.round(h * dpr)) {
      this.fx.width = Math.round(w * dpr);
      this.fx.height = Math.round(h * dpr);
    }
    const ctx = this.fx.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.fx.width, this.fx.height);
    const pt = Math.min(w / 320, h / 480) * dpr;
    if (this.loading) {
      // `WorldLoading_riding_pet.plist`; the page covers any shape of screen.
      ctx.translate(this.fx.width / 2, this.fx.height / 2);
      const fill = Math.max((w * dpr) / 640, (h * dpr) / 1320, pt / 2);
      ctx.save();
      ctx.scale(fill, fill);
      this.pages.draw(ctx, '18_pet_square_loading', now);
      ctx.restore();
      ctx.translate(0, this.fx.height * 0.32);
      ctx.scale(pt / 2, pt / 2);
      this.pages.draw(ctx, '19_pet_square_loading_icon', now);
      return;
    }
    if (!this.shown) return;
    ctx.translate(this.fx.width / 2, this.fx.height / 2);
    ctx.scale(pt / 2, pt / 2);
    this.effects.draw(ctx, this.shown.symbol, now - this.shown.start, false);
  }
}
