import { soundEngine } from '../audio/soundEngine';
import { AvatarEngine, ClipClock, type AvatarAppearance } from '../avatar/avatarRenderer';
import { HUMAN_SKIN_COLORS, skinNumber } from '../avatar/colors';
import { EffectSet } from '../avatar/effects';
import { codeToId, itemArchiveKindFromId, itemSlot } from '../avatar/itemcode';
import { fetchAvatarInfo, fetchFaceShop, purchaseFaceShop, type AvatarInfo, type FaceShopData } from '../net/avatarApi';
import { faceTickets } from '../net/gameApi';
import { AssetCache } from '../net/cache';
import { uiImage } from '../world/isoView';
import { ask, errorText, tell } from './dom';
import { openTicketShop } from './faceTickets';
import { bindHScrollStrip, hscrollChromeHtml } from './hscroll';
import { ROTATIONS } from './profilePopup';
import { itemArt } from './screens/shop';
import { beginStage, fitStage } from './stage';

const UI = '/ui_assets/UIImage_hd/';
const pic = (name: string): string => `<img src="${UI}${name}.png" alt="" />`;

/** The tabs in the original's order: name, picture, and the server's list after the letter of the avatar's kind. */
const HUMAN_TABS = [
  ['Sets', 'm_all', 'SET'],
  ['Face', 'm_face', 'FACE'],
  ['Eyebrows', 'm_eyebrow', 'BROW'],
  ['Eyes', 'm_eye', 'EYE'],
  ['Nose', 'm_nose', 'NOSE'],
  ['Mouth', 'm_mouth', 'MOUTH'],
  ['Skin', 'm_color', 'SKIN'],
] as const;
const ANIMAL_TABS = [
  ['Sets', 'a_all', 'SET'],
  ['Face', 'a_face', 'FACE'],
  ['Eyes', 'a_eye', 'EYE'],
  ['Nose', 'a_nose', 'NOSE'],
  ['Mouth', 'a_mouth', 'MOUTH'],
  ['Ears', 'a_ear', 'EAR'],
  ['Tail', 'a_tail', 'TAIL'],
] as const;
/** The shop offers the first 16 tones [S] `NaFaceShop::GetSkinList` 0x1c07738. */
const SKINS = 16;
const PAGE = 8;
/** What an animal gets when it takes its fur off again [S] `NaFaceShop::MsgProc` 0x1c09984, message 10446. */
const PLAIN_FUR = 'CAFA0005O';
/** An animal's fur, ears and tail are bought by a list of their own [S] `DoBuyFaceItem` 0x1c08448. */
const ANIMAL_WEAR = ['FA', 'EA', 'TL'];
/** Length of the walk between two steps (`beautyshop.aniproj`: 30 frames of 31 ms). */
const WALK = 930;
const TIP_SEEN = 'strawberry.faceshop';

export type Step = 1 | 2 | 3;

/**
 * What the avatar wears: its own clothes at the start and at the end; while choosing, the shop's gown with the face, to which
 * hair belongs, and for animals ears and tail [S] `EquipFaceShopCloth` 0x1b4abe8, `GoToStep3` 0x1b02498.
 * The gown is the server's.
 */
export function dressed(step: Step, worn: readonly string[], picks: ReadonlyMap<string, string>, gown: readonly string[]): string[] {
  const face = [...worn.filter((c) => !picks.has(itemSlot(c))), ...picks.values()];
  if (step !== 2) return face;
  return [...face.filter((c) => itemArchiveKindFromId(codeToId(c) ?? 0) === 'custom' || ['EA', 'TL'].includes(itemSlot(c))), ...gown];
}

export interface FaceShopDeps {
  aid: string;
  cdnHost: string;
  /** Tickets were bought. */
  onMoney: () => void;
  /** `saved`: a new face was bought; `share`: the player wants it in the diary. */
  onClose: (saved: boolean, share: boolean) => void;
}

/** The Face Shop [S] `NaFaceShop`, `CosmeticShop.plist`: the entrance, the chair where the face is chosen, the last look before paying. */
export class FaceShop {
  private readonly d: FaceShopDeps;
  private readonly root = document.createElement('div');
  private readonly canvas: HTMLCanvasElement;
  private readonly stage: HTMLElement;
  private readonly avatars = new AvatarEngine();
  private readonly clipClock = new ClipClock();
  private readonly rooms: EffectSet;
  private step: Step = 1;
  private scene = '@step_01_02';
  /** When the walk to the current step began; 0 before the first. */
  private since = 0;
  private walkTo = 0;
  private dir = 0;
  private avatar: AvatarInfo | null = null;
  private shop: FaceShopData | null = null;
  private tickets = 0;
  private tab = 0;
  private picks = new Map<string, string>();
  private skin = 0;
  private busy = false;
  private closed = false;
  private scale = 1;
  private frame = 0;
  private syncScroll: () => void = () => undefined;
  private readonly loaded: Promise<void>;
  private readonly fit = () => (this.scale = fitStage(this.canvas, this.stage));

  constructor(deps: FaceShopDeps) {
    this.d = deps;
    this.avatars.setCdnHost(deps.cdnHost);
    this.rooms = new EffectSet(new AssetCache(32), () => deps.cdnHost, 'beautyshop.aniproj', 'beautyshop/');
    this.root.className = 'lp-boss lp-face';
    this.root.innerHTML = `
      <canvas></canvas>
      <div class="lp-boss-stage" role="dialog" aria-label="Face Shop">
        <button class="lp-face-turn" type="button" aria-label="Rotate"></button>
        <section class="lp-face-1"><h2>Take control over your avatar's face!<p>Change as many face parts
as you like with just one ticket.
Make your avatar stand out 
more than ever before!<button class="lp-face-go" type="button">Start</button></p></h2></section>
        <section class="lp-face-2">
          <button class="lp-face-reset" type="button">${pic('common_btn_ico_new_reset')}RESET</button>
          <div class="lp-face-tabs" role="tablist"></div>
          <div class="lp-face-items-wrap">
            <div class="lp-face-items" tabindex="-1"></div>
            ${hscrollChromeHtml('Face items')}
          </div>
        </section>
        <section class="lp-face-3"><h2>Keep this face?<p>Your avatar's original face will be restored. Nothing will be added to your closet's makeup inventory.<button class="lp-face-prev" type="button">Previous</button><button class="lp-face-buy" type="button">Use tickets</button></p></h2></section>
        <button class="lp-face-back" type="button" aria-label="Back">${pic('home_380_btn_back')}</button>
        <button class="lp-face-ok" type="button" disabled>${pic('cosmetic_btn_ico_ok')}OK</button>
        <button class="lp-face-spot" type="button" aria-label="Face Shop tickets">${pic('faceshop_icon_ticket')}<b>0</b></button>
        <button class="lp-face-tip" type="button" hidden><span>You can now switch categories by selecting their icons.</span>${pic('cosmetic_tip_icon_arrow')}<strong>${pic('cosmetic_img_tip')}Swipe to see more items</strong></button>
      </div>`;
    this.canvas = this.root.querySelector('canvas')!;
    this.stage = this.root.querySelector<HTMLElement>('.lp-boss-stage')!;
    document.body.append(this.root);
    window.addEventListener('resize', this.fit);
    this.fit();
    this.bind();
    this.show();
    this.$('.lp-face-go').focus({ preventScroll: true });
    this.frame = requestAnimationFrame((t) => this.tick(t));
    this.loaded = this.load();
  }

  private $(sel: string): HTMLButtonElement {
    return this.root.querySelector<HTMLButtonElement>(sel)!;
  }

  private bind(): void {
    const on = (sel: string, run: () => void) =>
      this.$(sel).addEventListener('click', () => {
        if (this.busy) return;
        soundEngine.playSfx('click');
        run();
      });
    on('.lp-face-back', () => void this.leave());
    on('.lp-face-spot', () => void this.buyTickets());
    on('.lp-face-go', () => void this.start());
    on('.lp-face-turn', () => this.turn());
    on('.lp-face-reset', () => this.reset());
    on('.lp-face-ok', () => this.go(3));
    on('.lp-face-prev', () => this.go(2));
    on('.lp-face-buy', () => void this.pay());
    on('.lp-face-tip', () => (this.$('.lp-face-tip').hidden = true));
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.busy) void this.leave();
    });

    // A page past the last one leads to the next tab, one before the first to the last page of the tab before
    // [S] `PagingTableViewWithDir` 0x1b73f68; a tenth of the width turns a page (`PagingSchedule`).
    const listWrap = this.root.querySelector<HTMLElement>('.lp-face-items-wrap')!;
    const list = this.$('.lp-face-items');
    const past = (by: number) => (by > 0 ? list.scrollLeft + list.clientWidth >= list.scrollWidth - 2 : list.scrollLeft <= 2);
    // [S] `NaFaceShop::InitPlist` 0x1b00d68: `SetVisibleScrollBar(true)` + `SetScrollBarAdjustPos(+10, 0)`.
    this.syncScroll = bindHScrollStrip(listWrap, list, {
      stepPx: () => list.clientWidth,
      onStep: (dir) => {
        if (past(dir)) this.nextTab(dir);
        else list.scrollBy({ left: dir * list.clientWidth, behavior: 'smooth' });
      },
    });
    let from: { x: number; left: boolean; right: boolean } | null = null;
    list.addEventListener('touchstart', (e) => (from = { x: e.touches[0].clientX, left: past(-1), right: past(1) }), { passive: true });
    // Where the list ends, the swipe is ours: the browser would leave the game by its back gesture.
    list.addEventListener('touchmove', (e) => {
      const by = from ? from.x - e.touches[0].clientX : 0;
      if (from && e.cancelable && (by > 0 ? from.right : from.left)) e.preventDefault();
    }, { passive: false });
    list.addEventListener('touchend', (e) => {
      const by = from ? from.x - e.changedTouches[0].clientX : 0;
      if (from && Math.abs(by) > 32 * this.scale && (by > 0 ? from.right : from.left)) this.nextTab(Math.sign(by));
      from = null;
    });
    let wheel = 0;
    list.addEventListener('wheel', (e) => {
      e.preventDefault();
      const by = Math.sign(e.deltaY || e.deltaX);
      if (!by || performance.now() - wheel < 350) return;
      wheel = performance.now();
      if (past(by)) this.nextTab(by);
      else list.scrollBy({ left: by * list.clientWidth, behavior: 'smooth' });
    }, { passive: false });
  }

  private async load(): Promise<void> {
    for (;;) {
      try {
        [this.avatar, this.shop] = await Promise.all([this.avatar ?? fetchAvatarInfo(this.d.aid), fetchFaceShop()]);
        break;
      } catch (err) {
        if (this.closed) return;
        if (!(await ask(errorText(err), 'Retry'))) return this.close();
      }
    }
    if (this.closed) return;
    this.skin = skinNumber(this.avatar.skin);
    await this.countTickets();
    if (!this.closed) this.drawTabs();
  }

  private async countTickets(): Promise<void> {
    for (;;) {
      try {
        this.tickets = await faceTickets();
        break;
      } catch {
        if (this.closed) return;
        if (!(await ask('Unable to load Face Shop ticket data.\nTry again?', 'Retry'))) return this.close();
      }
    }
    this.$('.lp-face-spot b').textContent = this.tickets.toLocaleString();
  }

  private get animal(): boolean {
    return this.shop?.avatarType === 'A';
  }

  private get worn(): string[] {
    return (this.avatar?.items ?? []).map((i) => i.cd);
  }

  /** [S] `CheckChangeAvatar` 0x1b0226c. */
  private get changed(): boolean {
    return (!this.animal && this.skin !== skinNumber(this.avatar?.skin)) || [...this.picks.values()].some((c) => !this.worn.includes(c));
  }

  private show(): void {
    this.root.dataset.step = String(this.step);
    this.$('.lp-face-ok').disabled = !this.changed || this.busy;
  }

  private setBusy(on: boolean): void {
    this.busy = on;
    this.root.toggleAttribute('data-busy', on);
    this.show();
  }

  private async start(): Promise<void> {
    this.setBusy(true);
    await this.loaded;
    if (this.closed) return;
    this.reset();
    this.go(2);
    setTimeout(() => this.setBusy(false), WALK);
    try {
      this.$('.lp-face-tip').hidden = localStorage.getItem(TIP_SEEN) !== null;
      localStorage.setItem(TIP_SEEN, '1');
    } catch {
      // Private browsing: no tip.
    }
  }

  /** The avatar walks to the next room; it goes to the left only on the way back from the last one [S] `GoBackStep2` 0x1b4b254. */
  private go(step: Step): void {
    this.scene = step === 3 ? '@step_02_03' : this.step === 3 ? '@step_03_02' : '@step_01_02';
    this.walkTo = this.step === 3 ? 3 : 0;
    this.step = step;
    this.since = performance.now();
    this.dir = 0;
    this.show();
    if (step === 2) requestAnimationFrame(() => this.syncScroll());
  }

  private get walking(): boolean {
    return this.since > 0 && performance.now() - this.since < WALK;
  }

  private turn(): void {
    if (this.step > 1 && !this.walking) this.dir = (this.dir + 1) % 4;
  }

  private reset(): void {
    this.picks.clear();
    this.skin = skinNumber(this.avatar?.skin);
    this.mark();
    this.syncScroll();
  }

  private get tabs(): ReadonlyArray<readonly [string, string, string]> {
    return this.animal ? ANIMAL_TABS : HUMAN_TABS;
  }

  private nextTab(by: number): void {
    if (this.busy || !this.tabs[this.tab + by]) return;
    this.tab += by;
    this.drawTabs();
    if (by < 0) this.$('.lp-face-items').scrollLeft = this.$('.lp-face-items').scrollWidth;
    this.syncScroll();
  }

  private drawTabs(): void {
    const tabs = this.$('.lp-face-tabs');
    tabs.innerHTML = this.tabs
      .map(([name, icon], i) => `<button type="button" role="tab" aria-label="${name}" aria-selected="${i === this.tab}">${pic(`cosmetic_menu_ico_${icon}_${i === this.tab ? 2 : 1}`)}</button>`)
      .join('');
    tabs.querySelectorAll('button').forEach((b, i) =>
      b.addEventListener('click', () => {
        if (this.busy) return;
        soundEngine.playSfx('click');
        this.tab = i;
        this.drawTabs();
      }),
    );
    const kind = this.tabs[this.tab][2];
    const cat = this.shop?.[kind === 'SET' ? kind : `${this.shop.avatarType}${kind}`] as { items?: Array<{ cd: string }> } | undefined;
    const cells =
      kind === 'SKIN'
        ? HUMAN_SKIN_COLORS.slice(0, SKINS).map((c, i) => `<button type="button" data-skin="${i}" aria-label="Skin ${i + 1}"><i style="background: rgb(${c.join()})"></i></button>`)
        : (cat?.items ?? []).map((it) => `<button type="button" data-code="${it.cd}" aria-label="${this.tabs[this.tab][0]}">${itemArt(it.cd, this.d.cdnHost)}</button>`);
    const list = this.$('.lp-face-items');
    list.innerHTML = Array.from({ length: Math.ceil(cells.length / PAGE) }, (_, i) => `<div>${cells.slice(i * PAGE, (i + 1) * PAGE).join('')}</div>`).join('');
    list.scrollLeft = 0;
    list.querySelectorAll<HTMLElement>('button').forEach((b) =>
      b.addEventListener('click', () => {
        if (this.busy) return;
        soundEngine.playSfx('click');
        this.pick(b.dataset.code, Number(b.dataset.skin));
      }),
    );
    this.mark();
    this.syncScroll();
  }

  private pick(code: string | undefined, skin: number): void {
    if (!code) this.skin = skin;
    else {
      const slot = itemSlot(code);
      const again = slot === 'FA' && (this.picks.get(slot) ?? this.worn.find((c) => itemSlot(c) === slot)) === code;
      this.picks.set(slot, again ? PLAIN_FUR : code);
    }
    this.mark();
    this.syncScroll();
  }

  private mark(): void {
    const on = dressed(1, this.worn, this.picks, []);
    this.root.querySelectorAll<HTMLElement>('.lp-face-items button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.code ? on.includes(b.dataset.code) : Number(b.dataset.skin) === this.skin));
    });
    this.show();
  }

  /** After a purchase the original closes its ticket shop and buys the face at once [S] messages 11634 and 11636. */
  private async buyTickets(): Promise<void> {
    try {
      if (!(await openTicketShop(this.d.onMoney))) return;
    } catch (err) {
      return void tell(errorText(err));
    }
    this.setBusy(true);
    await this.countTickets();
    this.setBusy(false);
    // From the entrance the original would ask for the unchanged face and be refused; here nothing is asked.
    if (!this.closed && this.tickets && this.step === 3) await this.pay();
  }

  /** [S] `CheckVoucherPurchase` 0x1c092cc: without a ticket the ticket shop opens. */
  private async pay(): Promise<void> {
    if (!this.tickets) return this.buyTickets();
    this.setBusy(true);
    const codes = [...this.picks.values()];
    try {
      await purchaseFaceShop(
        [...(this.animal ? [] : [`SKN${String(this.skin).padStart(3, '0')}`]), ...codes].map((itemCode) => ({ itemCode })),
        this.animal ? codes.filter((c) => ANIMAL_WEAR.includes(itemSlot(c))) : [],
      );
    } catch (err) {
      await tell(errorText(err));
      return this.setBusy(false);
    }
    soundEngine.playSfx('save');
    this.close(true, await ask('Saved. Do you want to record \nthe changes to your diary?', 'YES', 'NO'));
  }

  /** From the entrance at once, later after a question; it leads out of the shop [S] `keyBackClicked` 0x1b00d1c. */
  private async leave(): Promise<void> {
    if (this.step === 1 || (await ask('Return to previous screen?', 'YES', 'NO'))) this.close();
  }

  close(saved = false, share = false): void {
    if (this.closed) return;
    this.closed = true;
    cancelAnimationFrame(this.frame);
    window.removeEventListener('resize', this.fit);
    this.root.remove();
    this.d.onClose(saved, share);
  }

  private tick(now: number): void {
    this.frame = requestAnimationFrame((t) => this.tick(t));
    const ctx = this.canvas.getContext('2d')!;
    const h = beginStage(ctx, this.scale);
    ctx.save();
    ctx.translate(-160, -h / 2); // points from the upper left, as in the layout
    ctx.beginPath();
    ctx.rect(0, 0, 320, h);
    ctx.clip();
    const wall = uiImage('cosmetic_sample_bg');
    if (wall) {
      ctx.drawImage(wall, 0, 0, 320, 660);
      if (h > 660) ctx.drawImage(wall, 0, wall.naturalHeight - 1, wall.naturalWidth, 1, 0, 659, 320, h - 659); // a taller screen than the original knew
    }
    ctx.save();
    ctx.translate(160, 275);
    ctx.scale(0.5, 0.5);
    this.rooms.draw(ctx, this.scene, this.since ? Math.min(now - this.since, WALK - 1) : 0);
    ctx.restore();
    if (this.avatar) this.drawAvatar(ctx, now, h);
    ctx.restore();
  }

  private drawAvatar(ctx: CanvasRenderingContext2D, now: number, h: number): void {
    const gown = ((this.shop?.pGown ?? []) as Array<{ cd: string }>).map((g) => g.cd);
    const dyes = new Map((this.avatar!.items ?? []).map((i) => [i.cd, i.colorAndTransparencies]));
    const walking = this.walking;
    const dir = walking ? this.walkTo : this.dir;
    const look: AvatarAppearance = {
      animal: this.animal || this.avatar!.gender?.toUpperCase() === 'ANIMAL',
      skin: this.skin,
      items: dressed(this.step, this.worn, this.picks, gown).map((code) => ({ code, dyes: dyes.get(code) })),
      ...ROTATIONS[dir],
      animation: walking ? 'walk' : 'idle',
    };
    look.animationStart = this.clipClock.sync(
      `${walking ? 'walk' : 'idle'}|${dir}|${this.avatars.activeClipKey(look)}`,
      now,
      walking ? this.since : undefined,
    );
    this.avatars.setAppearance(look);
    // `BTN9_ROTATE_AV` 68 from the top and 164 high; in it `LAYER_AVATAR`, which grows with the screen; the feet 15 over its edge.
    const feet = 68 + (185 * h) / 480 - 15 - (this.animal ? 10 : 0);
    this.avatars.draw(ctx, now, 160, feet, 1);
  }
}
