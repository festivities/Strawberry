/**
 * 1:1 Avatar Profile Popup (`Profile_popup_main.plist`, `[S]` `NaProfilePopup` 0x2282a70).
 * Opens directly over the active scene without leaving Garden, My Room, Square, or Chat.
 */

import { soundEngine } from '../audio/soundEngine';
import { AvatarEngine, ClipClock, type AvatarAppearance } from '../avatar/avatarRenderer';
import { skinNumber } from '../avatar/colors';
import { EffectSet } from '../avatar/effects';
import { fetchAvatarInfo } from '../net/avatarApi';
import { AssetCache } from '../net/cache';
import { pinList, setPin } from '../net/gameApi';
import { sendReport, unblockAvatar } from '../net/safety';
import {
  REL_BLOCKED,
  REL_FRIENDS,
  REL_RECEIVED,
  REL_SENT,
  acceptFriend,
  applyFriend,
  deferFriend,
  fetchFriendsSync,
  fetchProfile,
  removeFriends,
  resolveProfilePhotoUrl,
  sendHeart,
  toggleFriendBookmark,
  type AvatarProfile,
} from '../net/socialApi';
import { resolveAssetUrl } from '../net/urls';
import { art, ask, errorText, esc, tell } from './dom';
import { askBlock, reportAvatar } from './report';
import { circleToInviteTo, inviteToCircle } from './screens/circle';

const PLANET_ICONS = [
  'profile_popup_ico_element_common_s',
  'profile_popup_ico_element_blue_s',
  'profile_popup_ico_element_yellow_s',
  'profile_popup_ico_element_red_s',
] as const;

/** `[S]` `AvActor::RotateAction` 0x29d9740: a tap adds 1 to the direction (0 right-front, 1 right-back, 2 left-back, 3 left-front). */
export const ROTATIONS: ReadonlyArray<{ facingRight: boolean; back: boolean }> = [
  { facingRight: true, back: false },
  { facingRight: true, back: true },
  { facingRight: false, back: true },
  { facingRight: false, back: false },
];

/** `[S]` `NaProfilePopup::CButtonHandler` 0x22b3e90 (cases 70 and 85): a stranger is stopped at a friends-only player's Garden (string 4037) and Diary (4048). */
export function profileRefusal(
  tab: ProfileBottomTabId,
  p: Pick<AvatarProfile, 'name' | 'friendStatus' | 'friendOnlyVisit' | 'friendApplyYn'>,
  own: boolean,
): string {
  if (own) return '';
  if (tab === 'add' && p.friendApplyYn === false) return 'This user is currently not accepting\nFriend Requests.';
  if (!p.friendOnlyVisit || p.friendStatus === REL_FRIENDS) return '';
  if (tab === 'visit') return `${p.name} only allows friends\nto visit his/her room.`;
  return tab === 'diary' ? 'This diary cannot be displayed.' : '';
}

export type ProfileBottomTabId = 'mygarden' | 'friends' | 'diary' | 'magazine' | 'setting' | 'visit' | 'chat' | 'accept' | 'add' | 'gift';

export interface ProfileBottomTab {
  id: ProfileBottomTabId;
  label: string;
  icon: string;
  disabled: boolean;
}

/** `Profile_popup_main.plist` `ELEMENT` MultiImage (0..3). */
export function planetIconName(planet: number): string {
  return PLANET_ICONS[planet >= 0 && planet < PLANET_ICONS.length ? planet : 0];
}

/** `NaProfilePopup::SetMyInfo` (`GetMoneyStrComma` with cap 999,999+ / 9,999,999). */
export function formatProfileCount(n: number, cap: number): string {
  const safe = Math.max(0, Math.floor(n));
  return safe > cap ? `${cap.toLocaleString('en-US')}+` : safe.toLocaleString('en-US');
}

/** `NaProfilePopup::SetBirthday` (0x21de278): `created` epoch ms rendered in GMT+9 as `YYYY.M.D`. */
export function formatBirthdayGmt9(createdMs: number): string {
  if (!Number.isFinite(createdMs) || createdMs <= 0) return '';
  const d = new Date(createdMs + 9 * 3600_000);
  return `${d.getUTCFullYear()}.${d.getUTCMonth() + 1}.${d.getUTCDate()}`;
}

const MAGAZINE: ProfileBottomTab = { id: 'magazine', label: 'Style\nMagazine', icon: 'profile_popup_deco_style_on', disabled: false };

/** Five tabs use the original's small pictures (`L_BTN_SMALL_GROUP`), whose names carry an `_s`. */
function smallIcon(icon: string): string {
  const [, base, state = ''] = /^(.*?)(_on|_off)?$/.exec(icon)!;
  return `${base}_s${state || (/friends|setting/.test(base) ? '_on' : '')}`;
}
const fitIcons = (tabs: ProfileBottomTab[]): ProfileBottomTab[] =>
  tabs.length < 5 ? tabs : tabs.map((t) => ({ ...t, icon: smallIcon(t.icon) }));

/** `NaProfilePopup::SetBottomButton` (0x2286da8): exact bottom bar tabs for own vs other profile. */
export function profileBottomTabs(
  p: Pick<AvatarProfile, 'friendStatus' | 'isBirthday'>,
  opts: { own: boolean; inTargetGarden: boolean },
): ProfileBottomTab[] {
  if (opts.own) {
    return fitIcons([
      {
        id: 'mygarden',
        label: 'MY GARDEN',
        icon: opts.inTargetGarden ? 'profile_popup_deco_visit_off' : 'profile_popup_deco_visit_on',
        disabled: opts.inTargetGarden,
      },
      { id: 'friends', label: 'FRIENDS', icon: 'profile_popup_deco_friends', disabled: false },
      { id: 'diary', label: 'DIARY', icon: 'profile_popup_deco_diary', disabled: false },
      MAGAZINE,
      { id: 'setting', label: 'SETTING', icon: 'profile_popup_deco_setting', disabled: false },
    ]);
  }
  const tabs: ProfileBottomTab[] = [
    {
      id: 'visit',
      label: 'VISIT',
      icon: opts.inTargetGarden ? 'profile_popup_deco_visit_off' : 'profile_popup_deco_visit_on',
      disabled: opts.inTargetGarden,
    },
  ];
  if (p.friendStatus !== REL_BLOCKED) {
    if (p.friendStatus === REL_FRIENDS) {
      tabs.push({ id: 'chat', label: 'CHAT', icon: 'profile_popup_deco_talk_on', disabled: false });
    } else if (p.friendStatus === REL_RECEIVED) {
      tabs.push({ id: 'accept', label: 'ACCEPT', icon: 'profile_popup_deco_add_on', disabled: false });
    } else if (p.friendStatus === REL_SENT) {
      tabs.push({ id: 'add', label: 'ADD', icon: 'profile_popup_deco_add_off', disabled: true });
    } else {
      tabs.push({ id: 'add', label: 'ADD', icon: 'profile_popup_deco_add_on', disabled: false });
    }
  }
  tabs.push({ id: 'diary', label: 'DIARY', icon: 'profile_popup_deco_diary', disabled: false }, MAGAZINE);
  if (p.friendStatus !== REL_BLOCKED) {
    tabs.push({
      id: 'gift',
      label: 'GIFT',
      icon: p.isBirthday ? 'profile_popup_deco_gift_birthday' : 'profile_popup_deco_gift',
      disabled: false,
    });
  }
  return fitIcons(tabs);
}

export interface ProfilePopupDeps {
  selfAid: () => string;
  cdnHost: () => string;
  isInGardenOf: (aid: string) => boolean;
  onVisitGarden: (aid: string, name: string) => void;
  onFriends: () => void;
  onChat: (aid: string) => void;
  onDiary: (aid: string, name: string) => void;
  onMagazine: (aid: string) => void;
  onEditProfile: () => void;
  onWorn: (aid: string, name: string) => void;
  /** Who sent the player Hearts. */
  onHearts: () => void;
  onWishes: (aid: string, name: string) => void;
  onCircle: (circleId: string) => void;
  /** `goneAid`: no friend any more, by Remove or Block. */
  onSocialChanged: (goneAid?: string) => void;
  onBalanceChanged: () => void;
}

export class ProfilePopup {
  private readonly host: HTMLElement;
  private readonly deps: ProfilePopupDeps;
  private readonly avatars = new AvatarEngine();
  private readonly clipClock = new ClipClock();
  private readonly cache = new AssetCache();
  private readonly effects: EffectSet;

  private seq = 0;
  private targetAid = '';
  private loading = false;
  private busy = false;
  private profile: AvatarProfile | null = null;
  private appearance: AvatarAppearance | null = null;
  private bookmarked = false;
  private pinned = false;
  /** Circle of ours to invite this player to. */
  private inviteCircle = '';
  private rotIdx = 0;
  private opener: Element | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private rafId = 0;
  private heartStart = 0;

  constructor(host: HTMLElement, deps: ProfilePopupDeps) {
    this.host = host;
    this.deps = deps;
    this.effects = new EffectSet(this.cache, () => this.deps.cdnHost(), 'icon_effect.aniproj', 'icon_effect/');
    window.addEventListener('keydown', this.onKey);
  }

  get isOpen(): boolean {
    return !this.host.hidden;
  }

  async open(aid: string): Promise<void> {
    if (!aid) return;
    const mySeq = ++this.seq;
    if (!this.isOpen) {
      this.opener = document.activeElement;
      this.setBehindInert(true);
    }
    this.targetAid = aid;
    this.loading = true;
    this.busy = false;
    this.profile = null;
    this.appearance = null;
    this.clipClock.reset();
    this.rotIdx = 0;
    this.heartStart = performance.now();
    this.avatars.setCdnHost(this.deps.cdnHost());
    this.host.hidden = false;
    this.render();
    this.host.querySelector<HTMLElement>('.lp-prof-card')?.focus({ preventScroll: true });
    await this.load(aid, mySeq);
  }

  close(): void {
    if (!this.isOpen) return;
    this.seq++;
    this.stopLoop();
    this.targetAid = '';
    this.profile = null;
    this.appearance = null;
    this.loading = false;
    this.busy = false;
    this.host.hidden = true;
    this.host.innerHTML = '';
    this.setBehindInert(false);
    if (this.opener instanceof HTMLElement) this.opener.focus({ preventScroll: true });
    this.opener = null;
  }

  /** No keyboard focus behind the popup; a MENU screen below keeps its own hold on the scene. */
  private setBehindInert(on: boolean): void {
    for (const el of (this.host.parentElement?.children ?? []) as Iterable<HTMLElement>) {
      if (el !== this.host && el.id !== 'sb-toast-host') el.inert = on;
    }
    const screens = document.getElementById('sb-screens');
    const scene = document.getElementById('sb-main');
    if (scene && screens && !screens.hidden) scene.inert = true;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    // Esc on a message box closes that box only.
    if (e.key === 'Escape' && this.isOpen && !document.querySelector('dialog[open]')) this.close();
  };

  private async load(aid: string, mySeq: number): Promise<void> {
    const own = aid === this.deps.selfAid();
    try {
      const [p, av, friends, pins] = await Promise.all([
        fetchProfile(aid),
        fetchAvatarInfo(aid).catch(() => null),
        own ? Promise.resolve(null) : fetchFriendsSync().catch(() => null),
        own ? Promise.resolve(null) : pinList().catch(() => null),
      ]);
      const inviteCircle = !own && !p.circleId && !p.bot && p.friendStatus !== REL_BLOCKED ? await circleToInviteTo().catch(() => '') : '';
      if (mySeq !== this.seq) return;
      this.inviteCircle = inviteCircle;
      this.profile = p;
      this.bookmarked = Boolean(friends?.bookmarks.map(String).includes(aid));
      this.pinned = Boolean(pins?.some((x) => x.avatarNo === aid));
      if (av) {
        const rot = ROTATIONS[this.rotIdx];
        this.clipClock.reset();
        this.appearance = {
          animal: av.gender === 'ANIMAL',
          skin: skinNumber(av.skin),
          items: av.items.map((it) => ({ code: it.cd, dyes: it.colorAndTransparencies })),
          facingRight: rot.facingRight,
          back: rot.back,
          animation: 'idle',
          animationStart: performance.now(),
        };
        this.avatars.setAppearance(this.appearance);
      } else {
        this.appearance = null;
      }
      if (!own && p.haveHeart && p.heartReceivable) {
        this.effects.ready(['09_profile_heart_give_r']);
      }
    } catch (err) {
      if (mySeq !== this.seq) return;
      this.close();
      await tell(errorText(err));
      return;
    }
    this.loading = false;
    this.render();
    this.startLoop();
  }

  private async reload(): Promise<void> {
    if (!this.targetAid) return;
    const aid = this.targetAid;
    const mySeq = ++this.seq;
    await this.load(aid, mySeq);
  }

  private flash(msg: string): void {
    const toast = this.host.querySelector<HTMLElement>('.lp-prof-toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => (toast.hidden = true), 3000);
  }

  /** One action at a time. `work` answers false when the player changed their mind. */
  private async act(aid: string, work: () => Promise<unknown>, done = '', gone = false): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const shown = () => this.isOpen && this.targetAid === aid; // not closed, nor on another player, meanwhile
    let text = done;
    try {
      if ((await work()) === false) text = '';
      else {
        this.deps.onSocialChanged(gone ? aid : undefined);
        if (shown()) await this.reload();
      }
    } catch (err) {
      text = errorText(err);
    }
    if (!shown()) return;
    this.busy = false;
    if (text) this.flash(text);
  }

  private stopLoop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private startLoop(): void {
    this.stopLoop();
    const tick = (now: number) => {
      if (!this.isOpen) {
        this.rafId = 0;
        return;
      }
      this.drawCanvases(now);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private drawCanvases(now: number): void {
    const avaCanvas = this.host.querySelector<HTMLCanvasElement>('.lp-prof-canvas');
    if (avaCanvas && this.appearance) {
      const rect = avaCanvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cw = Math.round(rect.width * dpr);
        const ch = Math.round(rect.height * dpr);
        if (avaCanvas.width !== cw || avaCanvas.height !== ch) {
          avaCanvas.width = cw;
          avaCanvas.height = ch;
        }
        const ctx = avaCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, cw, ch);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          // 1:1 scale from `NaProfilePopup::SetAvatar` (0x2282b5c): `0.6f * GetUIContentsFactor()`.
          // Canvas CSS height is 160pt -> ptPx = rect.height / 160.
          const ptPx = rect.height / 160;
          const scale = 0.6 * ptPx * dpr;
          const clipKey = this.avatars.activeClipKey(this.appearance);
          const start = this.clipClock.sync(`${this.rotIdx}|${clipKey}`, now, this.appearance.animationStart);
          if (start !== this.appearance.animationStart) {
            this.appearance = { ...this.appearance, animationStart: start };
            this.avatars.setAppearance(this.appearance);
          }
          this.avatars.draw(ctx, now, cw * 0.5, ch - 14 * ptPx * dpr, scale);
        }
      }
    }

    const heartCanvas = this.host.querySelector<HTMLCanvasElement>('.lp-prof-heart-canvas');
    if (heartCanvas) {
      const rect = heartCanvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cw = Math.round(rect.width * dpr);
        const ch = Math.round(rect.height * dpr);
        if (heartCanvas.width !== cw || heartCanvas.height !== ch) {
          heartCanvas.width = cw;
          heartCanvas.height = ch;
        }
        const ctx = heartCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, cw, ch);
          if (this.effects.ready(['09_profile_heart_give_r'])) {
            const ptPx = rect.width / 50;
            ctx.save();
            ctx.translate(cw * 0.5, ch * 0.5);
            ctx.scale(0.5 * ptPx * dpr, 0.5 * ptPx * dpr);
            this.effects.draw(ctx, '09_profile_heart_give_r', now - this.heartStart, true);
            ctx.restore();
            const fallback = this.host.querySelector<HTMLElement>('.lp-prof-heart-fallback');
            if (fallback) fallback.hidden = true;
          }
        }
      }
    }
  }

  private render(): void {
    if (this.loading || !this.profile) {
      this.host.innerHTML = `
        <div class="lp-prof-backdrop" data-close>
          <section class="lp-prof-card" role="dialog" tabindex="-1" aria-modal="true" aria-label="Avatar Profile">
            <header class="lp-prof-top">
              <span></span>
              <button class="lp-prof-close" type="button" data-close aria-label="Close">${art('/ui_assets/UIImage_hd/profile_popup_x_2.png')}</button>
            </header>
            <div class="lp-prof-loading">Loading</div>
          </section>
        </div>`;
      this.host.querySelectorAll('[data-close]').forEach((el) =>
        el.addEventListener('click', (e) => {
          if (e.target === e.currentTarget || el.tagName === 'BUTTON') this.close();
        }),
      );
      return;
    }

    const p = this.profile;
    const own = p.avatarId === this.deps.selfAid();
    const inTargetGarden = this.deps.isInGardenOf(p.avatarId);
    const tabs = profileBottomTabs(p, { own, inTargetGarden });
    const canHeart = !own && p.haveHeart && p.heartReceivable;
    const photo = resolveProfilePhotoUrl(p.obsProfileImagePath, p.profileImageUrl);
    const bday = (!p.bot || p.useBrthYn) && p.createdMs > 0 ? formatBirthdayGmt9(p.createdMs) : '';
    const badgeUrl = p.badgeIcon
      ? resolveAssetUrl(`/${p.badgeIcon.replace(/^\//, '')}`, this.deps.cdnHost())
      : p.bot
        ? '/ui_assets/UIImage_hd/profile_popup_deco_official.png'
        : '';
    const showStats = !p.bot;
    const showCircle = p.circleId > 0 && Boolean(p.circleName) && p.friendStatus !== REL_BLOCKED;
    const isBlocked = p.friendStatus === REL_BLOCKED;

    this.host.innerHTML = `
      <div class="lp-prof-backdrop" data-close>
        <section class="lp-prof-card${p.isBirthday ? ' is-birthday' : ''}" role="dialog" tabindex="-1" aria-modal="true" aria-label="Avatar Profile">
          ${p.isBirthday ? art('/ui_assets/UIImage_hd/profile_popup_birthday_deco01.png', 'lp-prof-bday-top') : ''}

          <header class="lp-prof-top">
            ${
              own
                ? '<span></span>'
                : `<span class="lp-prof-state" aria-label="${p.online ? 'Online' : 'Offline'}">${art(`/ui_assets/UIImage_hd/${p.online ? 'profile_popup_deco_on' : 'profile_popup_deco_off'}.png`)}</span>`
            }
            <button class="lp-prof-close" type="button" data-close aria-label="Close">${art('/ui_assets/UIImage_hd/profile_popup_x_2.png')}</button>
          </header>

          <div class="lp-prof-body">
            <div class="lp-prof-ava-stage">
              ${p.isBirthday ? art('/ui_assets/UIImage_hd/profile_popup_birthday_deco02.png', 'lp-prof-bday-ava') : ''}
              ${
                this.appearance
                  ? `<button class="lp-prof-ava-btn" type="button" data-rotate aria-label="Rotate avatar"><canvas class="lp-prof-canvas"></canvas></button>`
                  : photo
                    ? `<div class="lp-prof-ava-fallback">${art(photo)}</div>`
                    : ''
              }
              ${
                canHeart
                  ? `<button class="lp-prof-heart-btn" type="button" data-heart aria-label="Give Hearts">
                       <canvas class="lp-prof-heart-canvas"></canvas>
                       <span class="lp-prof-heart-fallback">${art('/ui_assets/UIImage_hd/profile_popup_ico_heart.png')}</span>
                     </button>`
                  : ''
              }
            </div>

            <div class="lp-prof-info">
              <h2 class="lp-prof-name">
                ${badgeUrl ? `<img class="lp-prof-badge" src="${esc(badgeUrl)}" alt="" onerror="this.remove()" />` : ''}
                <span>${esc(p.name)}</span>
              </h2>
              ${p.intro ? `<p class="lp-prof-intro">${esc(p.intro)}</p>` : ''}

              ${
                showStats
                  ? `<div class="lp-prof-stats">
                       <${own ? 'button type="button" data-hearts' : 'span'} class="lp-prof-stat" aria-label="Hearts ${p.heartCount}">${art('/ui_assets/UIImage_hd/profile_popup_ico_heart.png')}<span>${formatProfileCount(p.heartCount, 999999)}</span></${own ? 'button' : 'span'}>
                       <span class="lp-prof-stat" aria-label="Friends ${p.friendsCount}">${art('/ui_assets/UIImage_hd/profile_popup_ico_friends.png')}<span>${formatProfileCount(p.friendsCount, 9999999)}</span></span>
                       <span class="lp-prof-stat" aria-label="Workshop level ${p.craftLevel}">${art(`/ui_assets/UIImage_hd/${planetIconName(p.userPlanet)}.png`)}${art('/ui_assets/UIImage_hd/profile_popup_ico_craft_s.png')}<span>Lv.${p.craftLevel}</span></span>
                       <span class="lp-prof-stat" aria-label="Footprints ${p.footprints}">${art('/ui_assets/UIImage_hd/profile_popup_ico_visiter_s.png')}<span>${formatProfileCount(p.footprints, 999999)}</span></span>
                     </div>`
                  : ''
              }

              ${
                !own
                  ? `<div class="lp-prof-pills">
                       ${
                         p.friendStatus === REL_FRIENDS
                           ? `<button class="lp-prof-pill${this.bookmarked ? ' is-on' : ''}" type="button" data-bookmark>${art(`/ui_assets/UIImage_hd/${this.bookmarked ? 'profile_popup_btn_favorite_on' : 'profile_popup_btn_favorite_off'}.png`)}<span>Favorite</span></button>`
                           : ''
                       }
                       <button class="lp-prof-pill${isBlocked ? ' is-on' : ''}" type="button" data-block>${art(`/ui_assets/UIImage_hd/${isBlocked ? 'profile_popup_btn_block_on' : 'profile_popup_btn_block_off'}.png`)}<span>${isBlocked ? 'Unblock' : 'Block'}</span></button>
                       <button class="lp-prof-pill is-on" type="button" data-worn><span>Worn items</span></button>
                     </div>`
                  : ''
              }

              ${
                bday
                  ? `<div class="lp-prof-bday">${art('/ui_assets/UIImage_hd/profile_popup_ico_birthday.png')}<span>Avatar Birthday ${esc(bday)}</span></div>`
                  : ''
              }

              ${
                !own
                  ? `<div class="lp-prof-extra">
                       <button class="lp-link" type="button" data-pin>${this.pinned ? 'Unpin' : 'Pin'}</button>
                       ${p.friendStatus === REL_FRIENDS ? '<button class="lp-link" type="button" data-remove>Remove</button>' : ''}
                       ${p.friendStatus === REL_RECEIVED ? '<button class="lp-link" type="button" data-defer>Decline</button>' : ''}
                       <button class="lp-link" type="button" data-report>Report</button>
                     </div>`
                  : ''
              }
            </div>
          </div>

          <div class="lp-prof-toast" role="status" hidden></div>

          <footer class="lp-prof-bottom">
            <div class="lp-prof-tabs" style="--cols:${tabs.length}">
              ${tabs
                .map(
                  (t) => `<button class="lp-prof-tab" type="button" data-tab="${t.id}" ${t.disabled ? 'disabled' : ''}>
                    ${art(`/ui_assets/UIImage_hd/${t.icon}.png`)}
                    <span>${esc(t.label)}</span>
                  </button>`,
                )
                .join('')}
            </div>
            ${
              showCircle
                ? `<button class="lp-prof-circle" type="button" data-circle>
                     ${art('/ui_assets/UIImage_hd/profile_popup_circle_ico_m.png')}
                     <span>${esc(p.circleName!)}</span>
                   </button>`
                : this.inviteCircle
                  ? `<button class="lp-prof-circle is-invite" type="button" data-invite>
                     ${art('/ui_assets/UIImage_hd/profile_popup_circle_ico_m.png')}
                     <span>Invite to Circle</span>
                   </button>`
                  : ''
            }
          </footer>
        </section>
      </div>`;

    this.bindEvents(p, own);
  }

  private bindEvents(p: AvatarProfile, own: boolean): void {
    this.host.querySelectorAll('[data-close]').forEach((el) =>
      el.addEventListener('click', (e) => {
        if (e.target === e.currentTarget || el.tagName === 'BUTTON') this.close();
      }),
    );

    this.host.querySelector('[data-rotate]')?.addEventListener('click', () => {
      soundEngine.playSfx('click');
      this.rotIdx = (this.rotIdx + 1) % ROTATIONS.length;
      if (this.appearance) {
        const rot = ROTATIONS[this.rotIdx];
        this.appearance = { ...this.appearance, facingRight: rot.facingRight, back: rot.back, animationStart: performance.now() };
        this.avatars.setAppearance(this.appearance);
      }
    });

    const aid = p.avatarId;
    const on = (what: string, run: () => void) => this.host.querySelector(`[data-${what}]`)?.addEventListener('click', run);
    const leave = (then: () => void) => {
      this.close();
      then();
    };

    on('heart', () =>
      void this.act(aid, async () => {
        await sendHeart(aid);
        soundEngine.playSfx('heart');
        this.deps.onBalanceChanged();
      }, `You gave ${p.name} a Heart.`),
    );
    on('bookmark', () => void this.act(aid, () => toggleFriendBookmark(aid, this.bookmarked)));
    on('block', () => {
      const blocked = p.friendStatus === REL_BLOCKED;
      void this.act(aid, () => (blocked ? unblockAvatar(aid) : askBlock(aid, p.name)), '', !blocked);
    });
    on('pin', () => void this.act(aid, () => setPin(aid, !this.pinned)));
    on('remove', () =>
      void this.act(aid, async () => (await ask(`Remove ${p.name} from Friends?`, 'Remove')) && removeFriends([aid]), '', true),
    );
    on('defer', () => void this.act(aid, () => deferFriend(aid), 'Friend request saved.'));
    on('report', () => void this.act(aid, () => reportAvatar(aid, p.name, (c) => sendReport(aid, { kind: 'chat' }, c)), '', true));
    on('invite', () =>
      void this.act(aid, async () => (await ask('Invite the selected user to the circle?')) && inviteToCircle(this.inviteCircle, aid), 'Invite Sent'),
    );
    on('hearts', () => leave(() => this.deps.onHearts()));
    on('worn', () => leave(() => this.deps.onWorn(aid, p.name)));
    on('circle', () => leave(() => this.deps.onCircle(String(p.circleId))));

    const tabs: Record<ProfileBottomTabId, () => void> = {
      mygarden: () => leave(() => this.deps.onVisitGarden(aid, p.name)),
      visit: () => leave(() => this.deps.onVisitGarden(aid, p.name)),
      friends: () => leave(() => this.deps.onFriends()),
      chat: () => leave(() => this.deps.onChat(aid)),
      diary: () => leave(() => this.deps.onDiary(aid, p.name)),
      magazine: () => leave(() => this.deps.onMagazine(aid)),
      setting: () => leave(() => this.deps.onEditProfile()),
      gift: () => leave(() => this.deps.onWishes(aid, p.name)),
      add: () => void this.act(aid, () => applyFriend(aid), 'Friend Request sent'),
      accept: () => void this.act(aid, () => acceptFriend(aid), 'Approved the friend request.'),
    };
    this.host.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = btn.dataset.tab as ProfileBottomTabId;
        const refusal = profileRefusal(id, p, own);
        if (refusal) void tell(refusal);
        else tabs[id]();
      }),
    );
  }
}
