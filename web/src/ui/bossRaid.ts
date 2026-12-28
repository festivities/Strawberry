import { soundEngine } from '../audio/soundEngine';
import { AvatarEngine, type AvatarAppearance } from '../avatar/avatarRenderer';
import { skinNumber } from '../avatar/colors';
import { EffectSet } from '../avatar/effects';
import {
  BOARD,
  BOSS_PUSH,
  decodeResult,
  decodeStart,
  decodeSticker,
  decodeTouch,
  kickRaider,
  loadLobby,
  NOTE,
  notesAt,
  noteUnder,
  noteY,
  RAID_STATE,
  raidInvite,
  raidState,
  raidSticker,
  raidTouch,
  updateRaiders,
  type Battle,
  type Boss,
  type Raider,
  type RaidResult,
} from '../net/boss';
import { fetchAvatarInfo } from '../net/avatarApi';
import type { SquareAsk } from '../net/fishing';
import { AssetCache } from '../net/cache';
import { pbVarint } from '../net/proto';
import { fetchFriendsSync, REL_FRIENDS } from '../net/socialApi';
import { resolveAssetUrl } from '../net/urls';
import { nineSlice, uiImage } from '../world/isoView';
import { art, ask as question, errorText, esc, tell } from './dom';
import { coin } from './screens/shop';

const UI = '/ui_assets/UIImage_hd/';
const NONE = new Uint8Array(0);
/** The original's sticker order (`FishingBossGame_StickerList.plist`). */
const STICKERS = ['hello', 'ready2', 'hi', 'bye', 'good', 'gogo', 'sorry', 'heart', 'feelgood', 'cutword', 'question', 'ready1'];
const SEATS = 5;
/** Lower edge of the note board, up from the middle of the screen. */
const BOARD_LOW = -90 - BOARD / 2;
/** The float drifts between random points of this box of the board [S] `NaFishingBossFloat::Init` 0x1dbe420, `StartMove` 0x1dbe0ac. */
const DRIFT = { x: 11, y: 58, w: 298, h: 42, speed: 100 };
/** A miss blocks the next press this long [S] `NaFishingBossBattlePopup::OnUpdate` 0x1eca290. */
const LOCK_MS = 1500;
const LOADING_MS = 2000;

export interface BossRaidDeps {
  ask: SquareAsk;
  send: (msgid: number, body: Uint8Array) => void;
  aid: string;
  cdnHost: string;
  onMoney: () => void;
  onLeave: () => void;
}

type Phase = 'lobby' | 'loading' | 'ready' | 'fight' | 'end' | 'catch' | 'cheer' | 'coins' | 'ranks';

/** A Boss Raid over the whole page: the waiting room, the battle and its result (`FishingBossGame_*.plist`). */
export class BossRaid {
  private readonly d: BossRaidDeps;
  private readonly root = document.createElement('div');
  private readonly stage: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly cache = new AssetCache(64);
  private readonly avatars = new AvatarEngine();
  private readonly island: EffectSet;
  private readonly floats: EffectSet;
  private readonly lights: EffectSet;
  private readonly icons: EffectSet;
  private readonly pictures = new Map<string, HTMLImageElement>();
  /** By account, since an invited player may come from anywhere. */
  private readonly looks = new Map<string, AvatarAppearance>();

  private phase: Phase = 'lobby';
  private since = 0;
  private boss: Boss | null = null;
  private raiders: Raider[] = [];
  private battle: Battle | null = null;
  private hp = 0;
  private readonly damage = new Map<string, number>();
  private readonly presses = new Map<number, number>();
  private float = { x: 160, y: DRIFT.y, toX: 160, toY: DRIFT.y };
  private lockedUntil = 0;
  private hitAt = -Infinity;
  private missAt = -Infinity;
  private begun = false;
  private result: RaidResult | null = null;

  private scale = 1;
  private last = 0;
  private frame = 0;
  private closed = false;
  private timers: Array<ReturnType<typeof setTimeout>> = [];
  private readonly fit = () => this.resize();
  private readonly key = (e: KeyboardEvent) => {
    if (this.phase !== 'fight' || e.repeat || (e.key !== ' ' && e.key !== 'Enter') || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    this.press(this.float.x, this.float.y);
  };

  constructor(deps: BossRaidDeps) {
    this.d = deps;
    const cdn = () => deps.cdnHost;
    this.avatars.setCdnHost(deps.cdnHost);
    this.island = new EffectSet(this.cache, cdn, 'treasureisland_ef.aniproj', 'treasureisland_ef');
    this.floats = new EffectSet(this.cache, cdn, 'ncraft_effect.aniproj', 'ncraft_effect');
    this.lights = new EffectSet(this.cache, cdn, 'compen_effect.aniproj', 'compen_effect');
    this.icons = new EffectSet(this.cache, cdn, 'world_icon.aniproj', 'world_icon');
    this.root.className = 'lp-boss';
    this.root.innerHTML = '<canvas></canvas><div class="lp-boss-stage"></div>';
    this.canvas = this.root.querySelector('canvas')!;
    this.stage = this.root.querySelector<HTMLElement>('.lp-boss-stage')!;
    this.root.addEventListener('pointerdown', (e) => this.tap(e));
    document.body.append(this.root);
    window.addEventListener('resize', this.fit);
    window.addEventListener('keydown', this.key);
    this.resize();
    soundEngine.setSceneBgm('boss_lobby');
    void this.run(async () => {
      const { boss, raiders } = await loadLobby(deps.ask);
      this.boss = boss;
      this.raiders = raiders;
      this.drawLobby();
    });
    this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  /** Messages of the raid nobody asked for. */
  push(msgid: number, body: Uint8Array): void {
    if (this.closed) return;
    if (msgid === BOSS_PUSH.member) {
      const { raiders, gone } = updateRaiders(this.raiders, body);
      this.raiders = raiders;
      if (gone === this.d.aid) {
        void tell('Kicked out from \nthe waiting room.').then(() => this.leave());
        return;
      }
      if (this.phase === 'lobby') this.drawLobby();
      else this.drawUsers();
    } else if (msgid === BOSS_PUSH.sticker) this.showSticker(decodeSticker(body));
    else if (msgid === BOSS_PUSH.start) this.start(decodeStart(body));
    else if (msgid === BOSS_PUSH.touch) {
      const t = decodeTouch(body);
      this.hp = t.hp;
      this.damage.set(t.aid, t.damage);
      this.drawUsers();
      if (t.hp <= 0) this.finish();
    }
  }

  async leave(quiet = false): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.timers.forEach(clearTimeout);
    cancelAnimationFrame(this.frame);
    window.removeEventListener('resize', this.fit);
    window.removeEventListener('keydown', this.key);
    this.root.remove();
    if (!quiet) this.d.onLeave();
  }

  private async askLeave(): Promise<void> {
    const text = this.phase === 'lobby' ? 'Leave the Boss Raid?' : 'You’re leaving the current Boss Raid. Continue?';
    if (await question(text, 'Leave')) void this.leave();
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

  private enter(phase: Phase): void {
    this.phase = phase;
    this.since = performance.now();
    this.root.dataset.phase = phase;
  }

  private resize(): void {
    const { innerWidth: w, innerHeight: h } = window;
    const s = Math.min(w / 320, h / 480);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.scale = s;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.stage.style.height = `${h / s}px`;
    this.stage.style.transform = `translate(${(w - 320 * s) / 2}px, 0) scale(${s})`;
    this.stage.style.setProperty('--s', String(s));
  }

  private photo(url: string): string {
    return art(url ? resolveAssetUrl(url, this.d.cdnHost) : `${UI}avatar_78.png`, '', `${UI}avatar_78.png`);
  }

  // ---- the waiting room (`FishingBossGame_PartyRoom.plist`) ----

  private drawLobby(): void {
    const { boss, raiders } = this;
    if (!boss || this.closed) return;
    const me = raiders.find((r) => r.aid === this.d.aid);
    const host = me?.master === true;
    const all = raiders.every((r) => r.master || r.ready);
    const row = (r: Raider) => `
      <div class="lp-boss-row" data-aid="${esc(r.aid)}" data-kind="${r.master ? 'master' : r.aid === this.d.aid ? 'me' : 'member'}">
        <span class="lp-boss-rod">${r.rod ? art(resolveAssetUrl(r.rod, this.d.cdnHost)) : ''}</span>
        <span class="lp-boss-face">${this.photo(r.picture)}</span>
        <strong>${esc(r.name)}</strong>
        <img src="${UI}fishingboss_tx_ready_${r.ready ? 'on' : 'off'}.png" alt="${r.ready ? 'READY' : 'Not ready'}" />
        ${host && !r.master ? `<button type="button" data-kick="${esc(r.aid)}" aria-label="Clear ${esc(r.name)}"></button>` : ''}
      </div>`;
    const empty = host ? '<button class="lp-boss-invite" type="button" aria-label="Ask for help?"></button>' : '<div class="lp-boss-invite" data-off="true"></div>';
    const go = host ? (all ? 'Start Boss Raid!' : 'Start Boss Raid') : me?.ready ? 'Waiting for members' : 'Boss Raid Ready';
    this.stage.innerHTML = `
      <div class="lp-boss-room">
        <div class="lp-boss-view">
          ${art(resolveAssetUrl(/^https?:/.test(boss.image) ? boss.image : `/${boss.image}`, this.d.cdnHost), 'lp-boss-pic')}
          <div class="lp-boss-hp"><b>HP</b> ${boss.maxHp.toLocaleString()}</div>
          <div class="lp-boss-about"><strong>${esc(boss.name)}</strong><p>${esc(boss.text)}</p></div>
        </div>
        <div class="lp-boss-list">${raiders.filter((r) => r.master).map(row).join('')}${raiders.filter((r) => !r.master).map(row).join('')}${empty.repeat(Math.max(0, SEATS - raiders.length))}</div>
        <div class="lp-boss-bar">
          <button class="lp-boss-go" type="button" data-on="${host ? all : !me?.ready}">${go}</button>
          <button class="lp-boss-talk" type="button" aria-label="Stickers"></button>
        </div>
        <button class="lp-boss-x" type="button" aria-label="Close"></button>
      </div>`;
    const on = (sel: string, run: (e: HTMLElement) => void) =>
      this.stage.querySelectorAll<HTMLElement>(sel).forEach((e) => e.addEventListener('click', () => run(e)));
    on('.lp-boss-x', () => void this.askLeave());
    on('button.lp-boss-invite', () => void this.run(() => this.invite()));
    on('.lp-boss-talk', () => this.pickSticker());
    on('[data-kick]', (e) => void this.kick(e.dataset.kick!));
    on('.lp-boss-go', () => {
      if (!host) this.d.send(47, raidState(me?.ready ? RAID_STATE.unready : RAID_STATE.ready));
      else if (all) this.d.send(47, raidState(RAID_STATE.start));
      else void tell('Some members are \n still preparing.');
    });
  }

  private async kick(aid: string): Promise<void> {
    if (!(await question('Clearing the selected member.\nContinue?', 'Clear'))) return;
    if (await kickRaider(this.d.ask, aid).catch(() => false)) await tell('You’ve cleared the member');
  }

  private async invite(): Promise<void> {
    const here = new Set(this.raiders.map((r) => r.aid));
    const friends = (await fetchFriendsSync()).buddyList.filter((b) => b.status === REL_FRIENDS && !here.has(String(b.avatarNo)));
    if (this.closed) return;
    const box = document.createElement('dialog');
    box.className = 'lp-popup lp-boss-friends';
    box.innerHTML = `<form method="dialog" class="lp-popup-body"><h3>Ask for help?</h3>
      <p>More users in the Raid, easier to defeat the Boss!</p>
      <div class="lp-list">${
        friends
          .map((f) => `<div class="lp-row"><strong>${esc(f.avatarName)}</strong><button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-aid="${esc(String(f.avatarNo))}">Invite</button></div>`)
          .join('') || '<div class="sb-empty">There are no friends to invite.</div>'
      }</div><button class="lp-btn lp-btn-white">OK</button></form>`;
    box.querySelectorAll<HTMLButtonElement>('[data-aid]').forEach((b) =>
      b.addEventListener('click', () => {
        b.disabled = true;
        b.textContent = 'Invitation Complete';
        this.d.send(35, raidInvite(b.dataset.aid!)); // no reply: the server drops a blocked friend silently
      }),
    );
    box.addEventListener('close', () => box.remove());
    document.body.append(box);
    box.showModal();
  }

  private pickSticker(): void {
    const old = this.stage.querySelector('.lp-boss-stickers');
    if (old) return old.remove();
    const list = document.createElement('div');
    list.className = 'lp-boss-stickers';
    list.innerHTML = STICKERS.map((s, i) => `<button type="button" data-i="${i}" aria-label="${s}"><img src="${UI}fishingboss_sticker_${s}.png" alt="" /></button>`).join('');
    list.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      if (b) this.d.send(60, raidSticker(Number(b.dataset.i)));
      list.remove();
    });
    this.stage.append(list);
  }

  private showSticker(s: { aid: string; index: number }): void {
    const row = this.stage.querySelector(`.lp-boss-row[data-aid="${CSS.escape(s.aid)}"]`);
    if (!row || !STICKERS[s.index]) return;
    row.querySelector('.lp-boss-sticker')?.remove();
    const img = document.createElement('img');
    img.className = 'lp-boss-sticker';
    img.src = `${UI}fishingboss_sticker_${STICKERS[s.index]}.png`;
    img.alt = STICKERS[s.index];
    row.append(img);
    this.later(2500, () => img.remove());
  }

  // ---- the battle (`FishingBossGame_Main.plist`) ----

  private start(battle: Battle): void {
    if (this.battle) return;
    this.battle = battle;
    this.boss = battle.boss;
    this.hp = battle.boss.maxHp;
    for (const aid of battle.aids) {
      void fetchAvatarInfo(aid).then(
        (av) =>
          this.looks.set(aid, {
            animal: av.gender === 'ANIMAL',
            skin: skinNumber(av.skin),
            items: av.items.map((it) => ({ code: it.cd, dyes: it.colorAndTransparencies })),
          }),
        () => undefined, // their picture stands in
      );
    }
    document.querySelector<HTMLDialogElement>('dialog.lp-boss-friends')?.close();
    this.enter('loading');
    soundEngine.setSceneBgm('boss_play');
    this.stage.innerHTML = '<div class="lp-boss-users"></div><button class="lp-boss-x" type="button" aria-label="Close"></button>';
    this.stage.querySelector('.lp-boss-x')!.addEventListener('click', () => void this.askLeave());
    this.drawUsers();
    this.later(LOADING_MS, () =>
      void this.run(async () => {
        await this.d.ask(55, NONE, 73);
        if (this.closed) return;
        this.enter('ready');
        soundEngine.playSfx('boss_ready');
        this.later(Math.max(1500, this.island.duration('02_ingame_ready_go')), () => {
          this.enter('fight');
          this.later(battle.time * 1000, () => this.finish());
        });
      }),
    );
  }

  private name(aid: string): string {
    return this.raiders.find((r) => r.aid === aid)?.name ?? 'Avatar';
  }

  /** `FishingBossGame_UserIcon.plist`: share of the damage as a ring, best first. */
  private drawUsers(): void {
    const host = this.stage.querySelector('.lp-boss-users');
    if (!host || !this.battle) return;
    const max = this.battle.boss.maxHp || 1;
    const dealt = (r: Raider) => this.damage.get(r.aid) ?? 0;
    host.innerHTML = [...this.raiders]
      .sort((a, b) => dealt(b) - dealt(a))
      .map(
        (r, i) => `<span style="--part:${Math.min(100, (dealt(r) / max) * 100)}%" title="${esc(r.name)}">${this.photo(r.picture)}${dealt(r) && i < 3 ? `<img class="lp-boss-rank" src="${UI}fishingboss_user_rank${i + 1}.png" alt="${i + 1}" />` : ''}</span>`,
      )
      .join('');
  }

  private tap(e: PointerEvent): void {
    if ((e.target as HTMLElement).closest('button')) return;
    if (this.phase === 'cheer') return this.showCoins();
    if (this.phase === 'coins') return this.showRanks();
    const x = (e.clientX - window.innerWidth / 2) / this.scale + 160;
    const y = (window.innerHeight / 2 - e.clientY) / this.scale - BOARD_LOW;
    if (x >= 0 && x <= 320) this.press(x, y);
  }

  /** A press at a point of the board [S] `NaFishingBossBattlePopup::ccTouchBegan` 0x1e412cc. */
  private press(x: number, y: number): void {
    const now = performance.now();
    if (this.phase !== 'fight' || !this.battle || now < this.lockedUntil || y > BOARD) return;
    const note = Math.abs(x - 160) <= 149 ? noteUnder(this.battle, (now - this.since) / 1000, y, this.float.y) : null;
    if (!note) {
      this.lockedUntil = now + LOCK_MS;
      this.missAt = now;
      soundEngine.playSfx('fish_miss');
      this.d.send(50, raidTouch(null));
      return;
    }
    const count = (this.presses.get(note.index) ?? 0) + 1;
    if (count > note.max) return; // used up: neither a hit nor a miss
    this.presses.set(note.index, count);
    this.hitAt = now;
    soundEngine.playSfx('boss_tap');
    this.d.send(50, raidTouch({ note: note.index, count }));
  }

  private finish(): void {
    if (this.phase !== 'fight') return;
    this.enter('end');
    void this.run(async () => {
      this.result = decodeResult(await this.d.ask(58, NONE, 65));
      if (this.closed) return;
      this.d.onMoney();
      if (!this.result.caught) {
        soundEngine.playSfx('fish_miss');
        await tell('Boss Fish fishing failed.\n Catch ’em next time!');
        return this.leave();
      }
      this.enter('catch');
      soundEngine.playSfx('boss_get');
      this.later(Math.max(1200, this.island.duration('08_ingame_fish_catch')), () => {
        this.enter('cheer');
        soundEngine.playSfx('boss_result');
        this.stage.innerHTML = `<div class="lp-boss-cheer" role="button" tabindex="0"><p>You caught the Boss Fish!</p><strong>${esc(this.boss?.name ?? '')}</strong></div>`;
        this.advance(() => this.showCoins());
      });
    });
  }

  /** The result pages go on with a tap anywhere, or Enter. */
  private advance(next: () => void): void {
    const page = this.stage.firstElementChild as HTMLElement;
    page.focus({ preventScroll: true });
    page.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && next());
  }

  private showCoins(): void {
    this.enter('coins');
    const r = this.result!;
    this.stage.innerHTML = `<div class="lp-boss-coins" role="button" tabindex="0">${art(`${UI}fishingboss_reward_coin.png`)}<strong>${r.coins.toLocaleString()}</strong><p>You’ve earned Boss Coin!</p><small>${art(`${UI}fishingboss_img_fishcoin_l.png`)}Owned Coins: ${r.owned.toLocaleString()}</small></div>`;
    this.advance(() => this.showRanks());
  }

  /** `FishingBossGame_PartyReward.plist` lists the best three. */
  private showRanks(): void {
    this.enter('ranks');
    this.stage.innerHTML = `<div class="lp-boss-ranks"><div class="lp-boss-board">${this.result!.ranks
      .slice(0, 3)
      .map((u) => {
        const r = this.raiders.find((x) => x.aid === u.aid);
        return `<div><img src="${UI}fishingboss_reward_crown_r${u.rank}.png" alt="${u.rank}" /><span class="lp-boss-face">${this.photo(r?.picture ?? '')}</span><strong>${esc(this.name(u.aid))}</strong><b>${coin('GEM')}${u.gems.toLocaleString()}</b></div>`;
      })
      .join('')}</div><button type="button">Go to Square</button></div>`;
    const b = this.stage.querySelector('button')!;
    b.focus({ preventScroll: true });
    b.addEventListener('click', () => void this.leave());
  }

  // ---- the picture under the page: battle and result scenes, in the original's points around the middle, y down ----

  private tick(now: number): void {
    if (this.closed) return;
    this.frame = requestAnimationFrame((t) => this.tick(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.phase === 'lobby') return;
    const k = (this.canvas.width / window.innerWidth) * this.scale;
    ctx.setTransform(k, 0, 0, k, this.canvas.width / 2, this.canvas.height / 2);
    const h = window.innerHeight / this.scale;
    ctx.beginPath();
    ctx.rect(-160, -h / 2, 320, h);
    ctx.save();
    ctx.clip();
    const age = Math.max(0, now - this.since);
    if (this.phase === 'cheer') this.drawCheer(ctx, now, age, h);
    else if (this.phase !== 'ranks' && this.phase !== 'coins') this.drawBattle(ctx, now, age, h, dt);
    else this.effect(ctx, this.lights, '10_treasureisland_light', age, 0, -46, this.phase === 'coins');
    ctx.restore();
  }

  private pic(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, w?: number, h?: number): void {
    const img = uiImage(name);
    if (!img) return;
    const pw = w ?? img.naturalWidth / 2;
    const ph = h ?? img.naturalHeight / 2;
    ctx.drawImage(img, x - pw / 2, y - ph / 2, pw, ph);
  }

  /** Effects are drawn for a 640 px wide screen: half size in points. */
  private effect(ctx: CanvasRenderingContext2D, set: EffectSet, symbol: string, ms: number, x: number, y: number, show = true, loop = true): void {
    if (!show) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(0.5, 0.5);
    set.draw(ctx, symbol, ms, loop);
    ctx.restore();
  }

  private avatar(ctx: CanvasRenderingContext2D, aid: string, now: number, x: number, y: number, clip = 'idle', start = 0): boolean {
    const look = this.looks.get(aid);
    if (!look) return false;
    this.avatars.setAppearance({ ...look, back: false, facingRight: true, animation: clip, animationStart: start });
    this.avatars.draw(ctx, now, x, y, 0.5);
    return true;
  }

  /** `value` as a percentage in the gauge's own digits, from `x` to the right, or ending at it. */
  private percent(ctx: CanvasRenderingContext2D, value: number, x: number, y: number, right: boolean): void {
    const digits = uiImage('fishingboss_game_gauge_num');
    const sign = uiImage('fishingboss_game_gauge_numper');
    if (!digits || !sign) return;
    const text = String(Math.ceil(value));
    let at = right ? x : x - text.length * 9.5 - 12;
    for (const c of text) {
      ctx.drawImage(digits, Number(c) * 19, 0, 19, 22, at, y - 5.5, 9.5, 11);
      at += 9.5;
    }
    ctx.drawImage(sign, at, y - 5.5, 12, 11);
  }

  private drawBattle(ctx: CanvasRenderingContext2D, now: number, age: number, h: number, dt: number): void {
    const b = this.battle!;
    const fighting = this.phase === 'fight';
    const time = fighting ? age / 1000 : this.phase === 'end' || this.phase === 'catch' ? b.time : 0;
    if (fighting) {
      this.drift(dt);
      if (!this.begun && noteY(b.notes[0], b.speed, time) <= DRIFT.y + DRIFT.h) {
        this.begun = true;
        this.d.send(49, pbVarint(1, Date.now()));
      }
    }
    this.pic(ctx, 'fishingboss_game_bg', 0, 0, 320, Math.max(750, h));
    for (const n of fighting ? notesAt(b, time) : []) {
      if (!n.max) continue;
      const y = -BOARD_LOW - noteY(n, b.speed, time) - n.height;
      const off = (this.presses.get(n.index) ?? 0) >= n.max ? '_off' : '';
      const img = uiImage(`fishingboss_hit_btn${off}`);
      if (img) nineSlice(ctx, img, -149, y, 298, n.height, NOTE - 1);
      this.pic(ctx, `fishingboss_tap_btn_txt${off}`, 0, y + n.height / 2);
    }
    this.pic(ctx, 'fishingboss_game_bottom_bg', 0, h / 2 - 128);
    this.pic(ctx, 'fishingboss_game_bg2', 0, -284 + 123.5);
    this.pic(ctx, 'fishingboss_game_top_bg', 0, -h / 2 + 134);
    this.pic(ctx, 'fishingboss_avatar_area', 0, -99);
    const missed = now < this.lockedUntil;
    this.avatar(ctx, this.d.aid, now, 5, -97, missed ? 'fish_fail' : 'fish_wait', missed ? this.missAt : 0);
    this.drawGauge(ctx, Math.max(0, 1 - time / (b.time || 1)), Math.max(0, this.hp / (b.boss.maxHp || 1)));
    if (this.phase === 'loading') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.fillRect(-160, -h / 2, 320, h);
      this.pic(ctx, 'fishingboss_loading_bg', 0, 0);
      this.effect(ctx, this.island, '00_loading_cat_ef', age, 0, 0);
      this.effect(ctx, this.island, '00_loading_fish', age, 0, 44);
    } else if (this.phase === 'ready') {
      this.pic(ctx, 'fishingboss_game_readygo_t_bg', 0, 0);
      this.pic(ctx, 'fishingboss_game_readygo_b_bg', 0, 0);
      this.effect(ctx, this.island, '02_ingame_ready_go', age, 0, 6, true, false);
    } else if (fighting) {
      const x = this.float.x - 160;
      const y = -BOARD_LOW - this.float.y;
      // No line in the failing pose [S] `NaFishingBossBattlePopup::DrawFishingLine` 0x1e52e78.
      if (!missed) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(ROD_TIP.x, ROD_TIP.y);
        ctx.quadraticCurveTo((ROD_TIP.x + x) / 2, y - 20, x, y - 5);
        ctx.stroke();
      }
      const cast = this.floats.duration('102_float_casting');
      const hit = now - this.hitAt;
      if (hit < cast) this.effect(ctx, this.floats, '102_float_casting', hit, x, y, true, false);
      else this.effect(ctx, this.floats, '101_float_ready', now, x, y);
      this.effect(ctx, this.island, '04_ingame_hit_ef', hit, x - 35, y - 20, true, false);
      this.effect(ctx, this.island, '04_ingame_miss_ef', now - this.missAt, x - 35, y - 20, true, false);
      this.effect(ctx, this.island, '05_ingame_warning', age, 0, -h / 2, time > b.time * 0.9);
    } else if (this.phase === 'catch') this.effect(ctx, this.island, '08_ingame_fish_catch', age, 0, 0, true, false);
  }

  private drift(dt: number): void {
    const f = this.float;
    const far = Math.hypot(f.toX - f.x, f.toY - f.y);
    const step = DRIFT.speed * dt;
    if (far <= step) {
      f.x = f.toX;
      f.y = f.toY;
      f.toX = DRIFT.x + Math.random() * DRIFT.w;
      f.toY = DRIFT.y + Math.random() * DRIFT.h;
    } else {
      f.x += ((f.toX - f.x) * step) / far;
      f.y += ((f.toY - f.y) * step) / far;
    }
  }

  /** Time to the right of the middle, the boss's HP to the left. */
  private drawGauge(ctx: CanvasRenderingContext2D, time: number, hp: number): void {
    this.pic(ctx, 'fishingboss_gauge_bg', 0, -53);
    const bar = (name: string, x: number, w: number) => {
      const img = uiImage(name);
      if (img && w > 0) ctx.drawImage(img, x, -66.5, w, 16);
    };
    bar(time <= 0.1 ? 'fishingboss_gauge_c' : 'fishingboss_gauge_b', 0, 127.5 * time);
    bar('fishingboss_gauge_a', -127.5 * hp, 127.5 * hp);
    this.pic(ctx, 'fishingboss_bosstime_ico', 129, -58.5);
    this.pic(ctx, 'fishingboss_bosshp_ico', -128.5, -57.5);
    this.percent(ctx, time * 100, 50, -58.5, true);
    this.percent(ctx, hp * 100, -50, -58.5, false);
  }

  /** `FishingBossGame_Result_1.plist`: the crew by rank, and the boss in the water. */
  private drawCheer(ctx: CanvasRenderingContext2D, now: number, age: number, h: number): void {
    this.pic(ctx, 'fishingboss_result_bg', 0, 0, 320, Math.max(750, h));
    this.pic(ctx, 'fishingboss_result_white_bg', 0, -132.5);
    const seats: Array<[number, number]> = [[0, 49.5], [-60, 55], [60, 55], [112.5, 55], [-112.5, 55]];
    this.pic(ctx, 'fishingboss_result_avatar_area', 0, 49.5);
    // The back row first, the winner last.
    for (const u of [...this.result!.ranks].reverse()) {
      const at = seats[u.rank - 1];
      if (!at) continue;
      if (!this.avatar(ctx, u.aid, now, at[0], at[1])) this.portrait(ctx, u.aid, at[0], at[1] - 45);
      if (u.rank < 4) this.pic(ctx, `fishingboss_result_rank${u.rank}`, at[0], at[1] - 122);
    }
    this.effect(ctx, this.icons, '00_common_light_2', age, 0, 99);
    const boss = this.picture(this.boss?.image ?? '');
    if (boss) ctx.drawImage(boss, -60, 59, 120, 80);
    this.effect(ctx, this.lights, '0_shine_ef_2', age, 0, 124);
    const once = Math.max(1, this.island.duration('07_result_congratulation_txt'));
    this.effect(ctx, this.island, '07_result_congratulation_txt', Math.min(age, once - 1), 0, -199);
  }

  /** Someone whose look is not known here: their picture instead. */
  private portrait(ctx: CanvasRenderingContext2D, aid: string, x: number, y: number): void {
    const img = this.picture(this.raiders.find((r) => r.aid === aid)?.picture ?? '');
    if (!img) return;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, x - 22, y - 22, 44, 44);
    ctx.restore();
  }

  private picture(url: string): HTMLImageElement | null {
    if (!url) return null;
    let img = this.pictures.get(url);
    if (!img) {
      img = new Image();
      img.src = resolveAssetUrl(/^https?:/.test(url) ? url : `/${url}`, this.d.cdnHost);
      this.pictures.set(url, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }
}

/** Tip of the waiting pole over the avatar's plate. `[I]`, by eye. */
const ROD_TIP = { x: 85, y: -126 };
