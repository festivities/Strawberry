import { soundEngine } from '../audio/soundEngine';
import { AvatarEngine, ClipClock, type AvatarAppearance } from '../avatar/avatarRenderer';
import { EffectSet } from '../avatar/effects';
import { AssetCache } from '../net/cache';
import { uiImage } from '../world/isoView';
import { esc } from './dom';
import { itemArt } from './screens/shop';
import { beginStage, fitStage } from './stage';

const UI = '/ui_assets/UIImage_hd/';

/** The first-launch tutorial [S] `NaExperienceOfApp` 0x1cfac48: the client's own words, wardrobe and order. */
const SCENES: ReadonlyArray<readonly [string, string]> = [
  ['01_cherry_closet_sc1', 'Hey! I haven’t seen you around here before!\nAre you new to LINE PLAY?'],
  ['02_cherry_closet_sc2', 'I’m LINE PLAY’s mascot, Cherry!'],
  ['03_cherry_closet_sc3', 'This is really sudden, but can you help me out? There’s a party I need to get to, and...'],
  ['04_cherry_closet_sc4', 'Could you help me pick my outfit?'],
];
const WELCOME = 'You’ll help out? Thanks!\nThis is my closet!';
const UNDECIDED = 'Hmm... \nI just can’t decide which clothes to wear!';
const PRAISE = [
  'You can choose any style you can imagine!',
  'My closet is full of hairstyles, dresses,\nshoes, accessories, and tons of clothes!',
  'What should I do with my hair today?',
  'Being stylish starts from the feet!',
  'Whoa! I didn’t think this level of style was possible! I’m so happy!',
  'Keep this between us, but special makeup can completely transform you!',
];
const GOODBYE = 'What do you think? Want to make your own avatar and hang out with me?\nLet’s go to the world of \nLINE PLAY!';

const FACE = ['CUHE0000M', 'CUNO00042', 'CUEY000K3', 'CUEB0009Y', 'CUMO000E9', 'CUFE000AV'];
const SKIN = 1;
/** What she wears at first, and again wherever nothing else is chosen. */
export const OWN = { HA: 'CUHA002GJ', ON: 'CUON0059S', SH: 'CUSH002BH', AH: 'CUAH0067V' } as const;
const CLOSET = (
  'CUHA002Z3 CUHA003S5 CUHA0046L CUHA0036Z CUHA003U7 CUHA003Q5 CUHA003KQ CUHA003IN CUON004HR CUON005OE CUON0069L CUON004TV ' +
  'CUON005QX CUON005LZ CUON005DQ CUON005B8 CUTO0012U CUTO0015U CUTO000RF CUTO000QH CUTO000L9 CUTO0018Z CUTO0017U CUTO0014S ' +
  'CUPA000L1 CUPA000NN CUPA000NE CUPA000N7 CUPA000MC CUPA000M8 CUPA000ME CUPA000NF CUSH00227 CUSH002FS CUSH002MD CUSH00267 ' +
  'CUSH002GO CUSH002EW CUSH002CK CUSH002BW CUAH0048Y CUAE006RJ CUAH005O8 CUAH004JH CUAE006OV CUAE006VP CUAH00503 CUAH004Y1'
).split(' ');
/** Category buttons with their pictures; the first and last of the original's eight are switched off here. */
const TABS: ReadonlyArray<readonly [string, string, string]> = [
  ['HA', 'fashion_deco_02', 'Hair'],
  ['ON', 'fashion_deco_03', 'Dress'],
  ['TO', 'fashion_deco_04', 'Top'],
  ['PA', 'fashion_deco_05', 'Bottoms'],
  ['SH', 'fashion_deco_06', 'Shoes'],
  ['AH AE', 'fashion_deco_07', 'Accessories'],
];

const kind = (code: string): string => code.slice(2, 4);

/**
 * Her clothes after a tap on `code` [S] `SelectItem` 0x1cfebb0, `SetUnUsedItem` 0x1cfe67c: a worn piece comes off, a new
 * one replaces what it cannot be worn with, and her own piece returns to a part left bare.
 */
export function dress(worn: readonly string[], code: string): string[] {
  const k = kind(code);
  const clash = k === 'ON' ? ['ON', 'TO', 'PA'] : k === 'TO' || k === 'PA' ? [k, 'ON'] : [k];
  const next = worn.filter((c) => c !== code && !clash.includes(kind(c)));
  if (!worn.includes(code)) next.push(code);
  const bare = (...kinds: string[]) => !next.some((c) => kinds.includes(kind(c)));
  if (bare('HA')) next.push(OWN.HA);
  if (bare('ON', 'TO', 'PA')) next.push(OWN.ON);
  if (bare('SH')) next.push(OWN.SH);
  if (bare('AH')) next.push(OWN.AH);
  return next;
}

/** "Could you help me pick my outfit?": Cherry's closet, before a player makes their own avatar (`Closet_Experience.plist`). */
export class CherryIntro {
  private readonly root = document.createElement('div');
  private readonly canvas: HTMLCanvasElement;
  private readonly stage: HTMLElement;
  private readonly cdnHost: string;
  private readonly done: () => void;
  private readonly avatars = new AvatarEngine();
  private readonly clipClock = new ClipClock();
  private readonly scenes: EffectSet;
  private phase: 'meet' | 'closet' | 'bye' = 'meet';
  private scene = 0;
  private since = performance.now();
  private worn: string[] = Object.values(OWN);
  private tab = 0;
  private pose = { clip: 'selectshop_npc_01', start: 0, loop: false };
  private right = true;
  private scale = 1;
  private frame = 0;
  private readonly fit = () => (this.scale = fitStage(this.canvas, this.stage));

  constructor(cdnHost: string, done: () => void) {
    this.cdnHost = cdnHost;
    this.done = done;
    this.avatars.setCdnHost(cdnHost);
    // The four scenes are part of the app itself, so the operator serves them with the other app art.
    this.scenes = new EffectSet(new AssetCache(32), () => '', 'cherry_closet.aniproj', 'cherry_closet/', (p) => `/ui_assets/animation/${p}`);
    this.root.className = 'lp-boss lp-intro';
    this.root.innerHTML = '<canvas></canvas><div class="lp-boss-stage"></div>';
    this.canvas = this.root.querySelector('canvas')!;
    this.stage = this.root.querySelector<HTMLElement>('.lp-boss-stage')!;
    document.body.append(this.root);
    window.addEventListener('resize', this.fit);
    this.fit();
    soundEngine.setSceneBgm('create');
    this.drawTalk(SCENES[0][1], null);
    this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  close(): void {
    cancelAnimationFrame(this.frame);
    window.removeEventListener('resize', this.fit);
    this.root.remove();
  }

  private finish(): void {
    this.close();
    this.done();
  }

  /** Bubble and answers over the cloud. */
  private drawTalk(text: string, answer: string | null, refuse = ''): void {
    this.stage.innerHTML = `
      <div class="lp-intro-bubble" role="status"><p>${esc(text)}</p></div>
      ${answer ? `<button class="lp-intro-yes" type="button">${esc(answer)}</button>` : ''}
      ${refuse ? `<button class="lp-intro-no" type="button">${esc(refuse)}</button>` : ''}`;
    const yes = this.stage.querySelector<HTMLElement>('.lp-intro-yes');
    yes?.focus({ preventScroll: true });
    yes?.addEventListener('click', () => {
      soundEngine.playSfx('click');
      if (this.phase === 'bye') this.finish();
      else this.openCloset();
    });
    this.stage.querySelector('.lp-intro-no')?.addEventListener('click', () => this.finish());
  }

  private nextScene(now: number): void {
    this.since = now;
    if (this.scene < SCENES.length - 1) {
      this.scene++;
      const last = this.scene === SCENES.length - 1;
      this.drawTalk(SCENES[this.scene][1], last ? 'Yeah, I’ll help!' : null, last ? 'Sorry, I’m busy...' : '');
    }
  }

  private play(clip: string, loop = false): void {
    this.pose = { clip, start: performance.now(), loop };
  }

  private openCloset(): void {
    this.phase = 'closet';
    this.play('selectshop_npc_01');
    this.stage.innerHTML = `
      <p class="lp-intro-talk" role="status">${esc(WELCOME)}</p>
      <button class="lp-intro-turn" type="button" aria-label="Rotate"></button>
      <div class="lp-intro-closet">
        <div class="lp-intro-tabs"><b>Closet</b><span>Makeup</span></div>
        <div class="lp-intro-kinds"></div>
        <div class="lp-intro-items"></div>
        <button class="lp-intro-yes" type="button">SAVE</button>
      </div>`;
    this.stage.querySelector('.lp-intro-turn')!.addEventListener('click', () => (this.right = !this.right));
    this.stage.querySelector('.lp-intro-yes')!.addEventListener('click', () => {
      soundEngine.playSfx('save');
      this.phase = 'bye';
      this.right = true;
      this.play('welcome');
      this.drawTalk(GOODBYE, 'Off to the world of LINE PLAY!');
    });
    this.drawItems();
  }

  private drawItems(): void {
    const kinds = this.stage.querySelector('.lp-intro-kinds')!;
    kinds.innerHTML = `<img src="${UI}shop_imgtxt_all.png" alt="" data-off="true" />${TABS.map(([, pic, name], i) => `<button type="button" aria-label="${name}" aria-pressed="${i === this.tab}"><img src="${UI}${pic}${i === this.tab ? '_on' : ''}.png" alt="" /></button>`).join('')}<img src="${UI}fashion_deco_08.png" alt="" data-off="true" />`;
    kinds.querySelectorAll('button').forEach((b, i) =>
      b.addEventListener('click', () => {
        soundEngine.playSfx('click');
        this.tab = i;
        this.drawItems();
      }),
    );
    const items = this.stage.querySelector('.lp-intro-items')!;
    const codes = CLOSET.filter((c) => TABS[this.tab][0].includes(kind(c)));
    items.innerHTML = codes.map((c) => `<button type="button" data-code="${c}" aria-pressed="${this.worn.includes(c)}">${itemArt(c, this.cdnHost)}</button>`).join('');
    items.querySelectorAll<HTMLElement>('button').forEach((b) => {
      const ready = this.avatars.load(b.dataset.code!);
      void ready.then((ok) => ok || b.remove()); // nothing to wear: the art of some pieces is lost
      b.addEventListener('click', async () => {
        soundEngine.playSfx('click');
        // As in the original, she changes when the piece has arrived.
        if (!(await ready) || this.phase !== 'closet') return;
        this.worn = dress(this.worn, b.dataset.code!);
        items.querySelectorAll<HTMLElement>('button').forEach((x) => x.setAttribute('aria-pressed', String(this.worn.includes(x.dataset.code!))));
        const own = Object.values(OWN).every((c) => this.worn.includes(c));
        if (own) this.play('selectshop_npc_05', true);
        else this.play(`selectshop_pose_0${1 + Math.floor(Math.random() * 5)}`);
        this.stage.querySelector('.lp-intro-talk')!.textContent = own ? UNDECIDED : PRAISE[Math.floor(Math.random() * PRAISE.length)];
      });
    });
  }

  private tick(now: number): void {
    this.frame = requestAnimationFrame((t) => this.tick(t));
    const ctx = this.canvas.getContext('2d')!;
    const h = beginStage(ctx, this.scale);
    ctx.beginPath();
    ctx.rect(-160, -h / 2, 320, h);
    ctx.save();
    ctx.clip();
    this.paint(ctx, now, h);
    ctx.restore();
  }

  private paint(ctx: CanvasRenderingContext2D, now: number, h: number): void {
    const pic = (name: string, x: number, y: number, pw?: number, ph?: number) => {
      const img = uiImage(name);
      if (img) ctx.drawImage(img, x - (pw ?? img.naturalWidth / 2) / 2, y - (ph ?? img.naturalHeight / 2) / 2, pw ?? img.naturalWidth / 2, ph ?? img.naturalHeight / 2);
    };
    const backdrop = (name: string, high: number) => {
      const k = Math.max(1, h / high);
      pic(name, 0, 0, 320 * k, high * k);
    };
    if (this.phase === 'closet') {
      backdrop('closet_bg', 690);
      const feet = h / 2 - 340;
      pic('fashionshop_deco_stage', 0, feet + 5);
      this.drawCherry(ctx, now, feet, Math.min(0.65, (h - 340 - 48) / 186)); // below her words on a low screen
      return;
    }
    backdrop('avatar_create_bg2', 660);
    pic('avatar_closet_bg_cloud', 0, 140);
    const cloud = uiImage('avatar_closet_bg_cloud'); // its last row goes on below, for a tall screen
    if (cloud && h > 660) ctx.drawImage(cloud, 0, cloud.naturalHeight - 1, cloud.naturalWidth, 1, -160, 329, 320, h / 2 - 329);
    if (this.phase === 'bye') {
      this.drawCherry(ctx, now, 130, 1);
      return;
    }
    const [symbol] = SCENES[this.scene];
    const length = this.scenes.duration(symbol);
    const age = Math.max(0, now - this.since);
    ctx.save();
    ctx.translate(0, 130);
    ctx.scale(0.5, 0.5);
    this.scenes.draw(ctx, symbol, age);
    ctx.restore();
    // Without the scenes her talk goes on, and she stands there herself.
    if (!length) this.drawCherry(ctx, now, 130, 1);
    if (age > (length || 2700)) this.nextScene(now);
  }

  private drawCherry(ctx: CanvasRenderingContext2D, now: number, y: number, size: number): void {
    const long = this.avatars.clipDuration(false, this.pose.clip);
    const over = !this.pose.loop && long !== null && now - this.pose.start > long * 1000;
    const look: AvatarAppearance = {
      animal: false,
      skin: SKIN,
      items: [...FACE, ...this.worn].map((code) => ({ code })),
      facingRight: this.right,
      animation: over ? 'idle' : this.pose.clip,
    };
    look.animationStart = this.clipClock.sync(
      `${this.right}|${this.avatars.activeClipKey(look)}`,
      now,
      over ? undefined : this.pose.start,
    );
    this.avatars.setAppearance(look);
    this.avatars.draw(ctx, now, 0, y, size);
  }
}

