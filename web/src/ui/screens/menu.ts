import { soundEngine } from '../../audio/soundEngine';
import { birthday, claimBirthday, eventList, fashionContests, heartSenders, loadSettings, loginPopups, mailList, menuRows, receiveMail, saveSetting, shopRows, tipList, type EventRow, type LoginPopup, type MailRow, type MenuRow } from '../../net/gameApi';
import { fetchRandomRoom } from '../../net/roomApi';
import { fetchProfile, sendHeart } from '../../net/socialApi';
import { resolveAssetUrl } from '../../net/urls';
import { art, errorText, esc, face, icon, tell } from '../dom';
import { circleScreen } from './circle';
import { diaryScreen, emptyList, openProfiles, paint, when } from './diary';
import { period, playHearts, todaysBest } from './news';
import { atelierScreen, bagScreen, butlerScreen, gardenEditScreen } from './garden';
import type { Screen, ScreenHost } from './host';
import { loungeScreen } from './lounge';
import { attendanceScreen, questScreen } from './quest';
import {
  baseItemShop,
  gachaShop,
  giftShop,
  iconGrid,
  type GridEntry,
  interiorShop,
  petBookScreen,
  itemArt,
  petShop,
  remodelShop,
  setShop,
} from './shop';
import { deleteAvatarScreen } from './profile';
import { jackpotSpin, luckySpin } from './spin';
import { treasureWorld } from './treasure';

const mailText = (m: MailRow): string =>
  m.postType === 'item'
    ? m.title
    : m.postType === 'voucher'
      ? `Face Shop Ticket x${m.productDataDetail}`
      : `${Number(m.productData).toLocaleString()} ${m.postType === 'cash' ? 'Cash' : 'Gems'}`;

export const mailbox: Screen = {
  title: 'Mailbox',
  look: 'lp-theme-postbox',
  async draw(body, host) {
    const mail = await mailList();
    if (mail.length === 0) {
      body.innerHTML = `<div class="sb-empty lp-art-empty">${art('/ui_assets/UIImage_hd/gift_img_nomsg.png')}<span>You have no messages.</span></div>`;
      return;
    }
    let at = 0;
    const take = async (rows: MailRow[]) => {
      try {
        for (const m of rows) await receiveMail(m.postSeq);
        await tell('Received the gift.');
      } catch (err) {
        await tell(errorText(err));
      }
      host.game.refreshBalances();
      host.show();
    };
    const show = () => {
      const m = mail[at];
      const ui = '/ui_assets/UIImage_hd/';
      const picture = { item: '', gem: 'gift_item_gem', cash: 'gift_item_cash', voucher: 'gift_item_faceticket' }[m.postType];
      const left = Math.ceil((Number(m.expireDate) - Date.now()) / 86_400_000);
      body.innerHTML = `
        <div class="lp-mail">
          ${left > 0 ? `<p class="lp-mail-time">${art(`${ui}gift_timemsg_icon.png`)}${left}d</p>` : ''}
          <div class="lp-mail-gift">
            <span>${picture ? art(`${ui}${picture}.png`) : itemArt(m.productData, host.game.cdnHost())}</span>
            <h3>${esc(mailText(m))}</h3>
            ${m.content ? `<p>${esc(m.content)}</p>` : ''}
          </div>
          ${mail.length > 1 ? `<button class="lp-mail-prev" type="button" aria-label="Previous" ${at ? '' : 'disabled'}>${art(`${ui}gift_prev_01.png`)}</button><button class="lp-mail-next" type="button" aria-label="Next" ${at < mail.length - 1 ? '' : 'disabled'}>${art(`${ui}gift_next_01.png`)}</button>` : ''}
          <footer>
            <div class="lp-mail-from">${face()}<span>From<b>${esc(m.senderAvatar?.name ?? '')}</b><small>${esc(when(m.sent))}</small></span></div>
            <button class="lp-mail-take" type="button">Receive</button>
            ${mail.length > 1 ? `<button class="lp-link" type="button" data-all>Receive All (${mail.length})</button>` : ''}
          </footer>
        </div>`;
      const on = (sel: string, run: () => void) => body.querySelector(sel)?.addEventListener('click', run);
      const turn = (by: number) => () => {
        at += by;
        show();
      };
      on('.lp-mail-prev', turn(-1));
      on('.lp-mail-next', turn(1));
      on('.lp-mail-take', () => void take([m]));
      on('[data-all]', () => void take(mail));
    };
    show();
  },
};

/** Who sent the player Hearts lately, with a Heart to send back (`Diary2_HeartSender_cell.plist`, `Diary2_HeartSender_no.plist`). */
export const hearts: Screen = {
  title: 'Received Hearts',
  look: 'lp-theme-diary lp-hearts',
  async draw(body, host) {
    const me = host.game.aid();
    paint(body.closest<HTMLElement>('.lp-screen')!, me);
    const rows = await heartSenders(me);
    body.innerHTML = rows.length
      ? `<div>${rows
          .map((n) => `<article><button type="button" data-aid="${esc(n.avatarId)}" aria-label="${esc(n.name)}">${face(n.obsProfileImagePath)}</button><b>${esc(n.name)}</b>${n.heartReceivable ? `<button class="lp-nw-heart" type="button" data-back="${esc(n.avatarId)}" aria-label="Give Hearts: ${esc(n.name)}"><canvas width="96" height="96"></canvas></button>` : ''}</article>`)
          .join('')}</div>`
      : emptyList('diary_no_contents_heartsender', 'No avatars have sent you Hearts \nin the past 7 days.');
    openProfiles(body, host);
    playHearts(body.firstElementChild as HTMLElement, () => host.game.cdnHost());
    body.querySelectorAll<HTMLButtonElement>('[data-back]').forEach((b) =>
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await sendHeart(b.dataset.back!);
          b.dataset.given = String(performance.now());
          soundEngine.playSfx('heart');
          host.game.refreshBalances();
        } catch (err) {
          await tell(errorText(err, 'Already gave a heart to this avatar.'));
        }
      }),
    );
  },
};

const NOTIFICATIONS: ReadonlyArray<readonly [string, string]> = [
  ['onlineNotiYn', 'Notifications (App on)'],
  ['onlineMessageNotiYn', 'Receive Messages'],
  ['onlineFriendNotiYn', 'Friend Requests'],
  ['onlineNewsNotiYn', 'Receive News'],
  ['onlineCircleNotiYn', 'Circle Notifications'],
];
const PRIVACY: ReadonlyArray<readonly [string, string]> = [
  ['searchYn', 'Allow Search'],
  ['friendApplyYn', 'Allow Friend Requests'],
  ['frndDiaryRcvYn', 'Posts from Friends'],
  ['myDiaryNotiYn', 'When You Post'],
];

const settings: Screen = {
  title: 'Settings',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const cfg = await loadSettings();
    const row = (kind: string, id: string, label: string, on: boolean) =>
      `<label class="lp-row"><span class="lp-grow">${esc(label)}</span><input class="lp-switch" type="checkbox" role="switch" data-kind="${kind}" name="${id}" ${on ? 'checked' : ''} /></label>`;
    body.innerHTML = `
      <div class="lp-list">
        <h3 class="sb-list-heading">Sound</h3>
        ${row('sound', 'sound', 'SOUND', !soundEngine.isMuted())}
        <h3 class="sb-list-heading">Notifications</h3>
        ${NOTIFICATIONS.map(([id, label]) => row('notification', id, label, cfg.notiConfig[id] === true)).join('')}
        <h3 class="sb-list-heading">Privacy</h3>
        ${PRIVACY.map(([id, label]) => row('privacy', id, label, cfg.privacyConfig[id] === true)).join('')}
      </div>
      <div class="sb-panel-footer"><button class="lp-btn lp-btn-white" type="button" data-logout>Logout</button><button class="lp-link" type="button" data-delete>Delete Avatar</button></div>`;
    body.querySelector('[data-delete]')!.addEventListener('click', () =>
      host.open(
        deleteAvatarScreen(() => {
          host.close();
          host.game.logout();
        }),
      ),
    );
    body.addEventListener('change', async (e) => {
      const box = e.target as HTMLInputElement;
      const kind = box.dataset.kind;
      if (kind === 'sound') soundEngine.toggleMute();
      else if (kind === 'notification' || kind === 'privacy') {
        try {
          await saveSetting(kind, { [box.name]: box.checked });
        } catch (err) {
          box.checked = !box.checked;
          await tell(errorText(err));
        }
      }
    });
    body.querySelector('[data-logout]')?.addEventListener('click', () => {
      host.close();
      host.game.logout();
    });
  },
};

const ownDiary = async (host: Parameters<Screen['draw']>[1]): Promise<void> => {
  const aid = host.game.aid();
  const name = await fetchProfile(aid).then((p) => p.name, () => '');
  host.open(diaryScreen(aid, name || 'My'));
};

/** Where a server link `goSomewhere(<name>)` leads, under the server's name for it; undefined for one without a screen here. */
function linkTarget(linkType: string, title = ''): ((host: ScreenHost) => void) | undefined {
  const open = (screen: Screen) => (h: ScreenHost) => h.open(screen);
  const leave = (run: (g: ScreenHost['game']) => void) => (h: ScreenHost) => {
    h.close();
    run(h.game);
  };
  const places: Record<string, (host: ScreenHost) => void> = {
    closet: leave((g) => g.studio('closet')),
    fashionShop: leave((g) => g.studio('fashion')),
    faceShop: leave((g) => g.studio('faceshop')),
    colorantShop: leave((g) => g.studio('dye')),
    colorantInven: leave((g) => g.studio('dye')),
    myfriends: leave((g) => g.friends('friends')),
    avatarChat: leave((g) => g.friends('talks')),
    myRoom: leave((g) => g.go('room')),
    roomEdit: leave((g) => g.go('room')),
    square: leave((g) => g.go('square')),
    diary: (h) => void ownDiary(h),
    subMoreShop: open(shopMenu),
    subMoreGacha: open(gachaShop),
    subMoreEvent: open(listScreen(title || 'Event', eventList, 'No events going on right now.')),
    cherrytip: open(listScreen(title, tipList, 'Empty')),
    fashionista: () => void fashionista(),
    randomRoom: (h) => void visitRandomRoom(h),
    interiorShop: open(interiorShop),
    minipetShop: open(petShop),
    modelhouse: open(setShop),
    giftShop: open(giftShop),
    remodelingShop: open(remodelShop),
    colorantBaseShop: open(baseItemShop),
    postbox: open(mailbox),
    bag: open(bagScreen),
    factory: open(atelierScreen),
    minipetBook: open(petBookScreen),
    gardenedit: open(gardenEditScreen),
    gardeneditcloud: open(gardenEditScreen),
    butlerShop: open(butlerScreen),
    butlerBook: open(butlerScreen),
    butlerSkinSelect: open(butlerScreen),
    quest: open(questScreen),
    attendance: open(attendanceScreen),
    luckyspin: open(luckySpin),
    jackpotspin: open(jackpotSpin),
    circle: open(circleScreen),
    loungeChat: open(loungeScreen),
    treasureWorld: (h) => h.open(treasureWorld()),
    recommendPostList: open(todaysBest),
    setting: open(settings),
  };
  const name = /^goSomewhere\((\w+)\)$/.exec(linkType)?.[1] ?? '';
  return name.startsWith('gacha') ? open(gachaShop) : Object.hasOwn(places, name) ? places[name] : undefined;
}

async function fashionista(): Promise<void> {
  try {
    const running = (await fashionContests()).length > 0;
    await tell(running ? 'Coming soon.\nPlease wait.' : 'There are no contests running at the moment. \nBut stay tuned for new contests coming soon!');
  } catch (err) {
    await tell(errorText(err));
  }
}

/** Follows a link of the server from outside the MENU: a web page, or one of this client's screens. */
export function openLink(host: ScreenHost, linkType: string, detail: string): void {
  if (linkType === 'avatarBirthday') return host.open(birthdayScreen);
  if (linkType === 'openWithBrowser') {
    if (/^https:\/\//.test(detail)) window.open(detail, '_blank', 'noopener');
    return;
  }
  (linkTarget(linkType) ?? (() => void tell('Coming soon.\nPlease wait.')))(host);
}

/** `birth_avatar.plist`: the gift of this year's birthday; once it is taken, the way to the cheaper Gacha. */
const birthdayScreen: Screen = {
  title: 'Avatar Birthday',
  bare: true,
  async draw(body, host) {
    const b = await birthday();
    const taken = b.status === 'RECEIVED';
    const pic = (name: string, cls = '') => art(`/ui_assets/UIImage_hd/birth_ava_${name}.png`, cls);
    const until = Number(b.expireDate) ? new Date(Number(b.expireDate)).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
    body.innerHTML = `
      <div class="lp-bday" role="dialog" aria-label="Avatar Birthday">
        <button class="lp-bday-x" type="button" aria-label="Close">${icon('common_top_close_x_01')}</button>
        ${
          taken
            ? `${pic('box_open', 'lp-bday-box')}${pic('cherry_s', 'lp-bday-small')}
               ${b.gachaDiscount ? `<p class="lp-bday-deal">Gacha ${b.gachaDiscount}% off!${until && `<span>${until}</span>`}</p><button class="lp-bday-go" type="button">Go to Gacha</button>` : ''}`
            : `${pic('box_close', 'lp-bday-box')}${pic('cherry_b', 'lp-bday-cherry')}
               <p class="lp-bday-says">I've prepared<br />some gifts<br />for your birthday!</p>
               <button class="lp-bday-go" type="button" ${b.status === 'RECEIVABLE' ? '' : 'disabled'}>Receive</button>`
        }
      </div>`;
    body.querySelector('.lp-bday-x')!.addEventListener('click', () => host.back());
    body.querySelector('.lp-bday-go')?.addEventListener('click', async () => {
      if (taken) return host.open(gachaShop);
      const ok = await claimBirthday(b.avatarTurn).catch(() => false);
      await tell(ok ? 'Received the gift.' : 'An error has occurred. Please try again.');
      host.game.refreshBalances();
      host.show();
    });
  },
};

/** Button pictures in the frame order of `Event_Popup_Cell_Btn.plist`. */
const POPUP_BUTTONS = '00 09 10 11 12 13 14 01 02 03 04 05 06 07 08'.split(' ');

/** 06:00 JST game-day index matching Cherry's `AttendDayKey` (`(unix + 3h) / 86400`). */
export const popupDayKey = (nowMs = Date.now()): number => Math.floor((nowMs / 1000 + 10_800) / 86_400);

const POPUP_SEEN_PREFIX = 'strawberry.popupSeen:';

function readSeenPopups(aid: string, store?: Pick<Storage, 'getItem'>): Record<string, number> {
  try {
    const raw = (store ?? localStorage).getItem(POPUP_SEEN_PREFIX + aid);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeSeenPopups(aid: string, seen: Record<string, number>, store?: Pick<Storage, 'setItem'>): void {
  try {
    (store ?? localStorage).setItem(POPUP_SEEN_PREFIX + aid, JSON.stringify(seen));
  } catch {
    // Storage full or disabled; Cherry's server-side PopupDay still enforces once per game day.
  }
}

/**
 * Filters a `/v4/popup/list` batch using the native `cookieTime` (hours) window per `popupNo`
 * (`NaImageEventPopupDataManager::CheckShowPopup` 0x21514b4 & `CompareToDeleteVisibleData` 0x2125f40 `[S]`).
 */
export function filterUnseenPopups(
  rows: readonly LoginPopup[],
  aid: string,
  nowMs = Date.now(),
  store?: Pick<Storage, 'getItem' | 'setItem'>,
): LoginPopup[] {
  if (!aid || aid === '0') return [];
  const active = new Set(rows.map((r) => String(r.popupNo)));
  const prev = readSeenPopups(aid, store);
  const pruned: Record<string, number> = {};
  for (const [k, v] of Object.entries(prev)) {
    if (active.has(k) && typeof v === 'number' && Number.isFinite(v)) pruned[k] = v;
  }
  if (Object.keys(pruned).length !== Object.keys(prev).length) writeSeenPopups(aid, pruned, store);
  return rows.filter((p) => {
    const hours = Number(p.cookieTime) || 0;
    if (hours <= 0) return true;
    const last = pruned[String(p.popupNo)];
    return last === undefined || nowMs > last + hours * 3_600_000;
  });
}

/** Records a popup's shown timestamp for `cookieTime` gating (`InsertVisibleData` 0x2151440 `[S]`). */
export function recordPopupShown(
  aid: string,
  popupNo: number,
  activeNos: readonly number[],
  nowMs = Date.now(),
  store?: Pick<Storage, 'getItem' | 'setItem'>,
): void {
  if (!aid || aid === '0') return;
  const active = new Set(activeNos.map(String));
  const prev = readSeenPopups(aid, store);
  const next: Record<string, number> = {};
  for (const [k, v] of Object.entries(prev)) {
    if (active.has(k) && typeof v === 'number' && Number.isFinite(v)) next[k] = v;
  }
  next[String(popupNo)] = nowMs;
  writeSeenPopups(aid, next, store);
}

let closeActivePopup: (() => void) | null = null;

/** Closes any currently open startup event popup immediately (e.g. on sign-out or session kick). */
export function closeLoginPopups(): void {
  closeActivePopup?.();
}

/**
 * The server's startup event popups, one after the other (`Event_Popup.plist` + `Event_Popup_Cell_*.plist` `[S]`).
 * Only opens while `isAllowed()` holds (logged in with an avatar and standing in My Garden, matching
 * `NaGardenEventManager::CheckCurMainHomeScene` 0x1f4447c `[S]`).
 */
export async function showPopups(host: ScreenHost, isAllowed: () => boolean = () => true): Promise<void> {
  const aid = host.game.aid();
  if (!aid || aid === '0' || !isAllowed()) return;
  const all = await loginPopups();
  if (!isAllowed() || all.length === 0) return;
  const rows = filterUnseenPopups(all, aid);
  if (rows.length === 0) return;

  const activeNos = all.map((r) => r.popupNo);
  const colour = (c: string | undefined, or: string) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : or);

  for (const p of rows) {
    if (!isAllowed()) return;
    if ((Number(p.cookieTime) || 0) > 0) recordPopupShown(aid, p.popupNo, activeNos);

    const bg = colour(p.backgroundColorCode, '#ffffff');
    const titleColor = colour(p.mainTitleColorCode, '#1d1d1f');
    const titleBg = colour(p.mainTitleBackgroundColorCode, bg);
    const bodyColor = colour(p.subTitleColorCode, titleColor);
    const bodyBg = colour(p.subTitleBackgroundColorCode, bg);
    const dateColor = colour(p.ymdtColorCode, titleColor);
    const dateBg = colour(p.ymdtBackgroundColorCode, bg);
    const btnBg = colour(p.linkBackgroundColorCode, bg);
    const noticeColor = colour(p.cautionColorCode, titleColor);
    const noticeBg = colour(p.cautionBackgroundColorCode, bg);

    const startMs = Number(p.startYmdt) || 0;
    const endMs = Number(p.endYmdt) || 0;
    const dateText = period(startMs, endMs);
    // `NaImageEventCell_Image::SetEndingSoonFlag` 0x20fe1b0: shown when ending within 3 days (259,200 s).
    const endingSoon = endMs > 0 && Date.now() + 259_200_000 > endMs;
    const hasLink = Boolean(p.linkType);
    const picture = p.imageUrl
      ? resolveAssetUrl(/^https?:/.test(p.imageUrl) ? p.imageUrl : `/${p.imageUrl.replace(/^\//, '')}`, host.game.cdnHost())
      : '';

    const brand = host.game.brandName?.() || 'LINE PLAY';
    const topTitle =
      brand === 'LINE PLAY'
        ? art('/ui_assets/UIImage_hd/event_popup_title.png', 'lp-login-popup-title')
        : `<span class="lp-login-popup-brand">${esc(brand)}</span>`;

    const box = document.createElement('dialog');
    box.className = 'lp-login-popup';
    box.setAttribute('aria-label', p.mainTitle || brand);
    box.tabIndex = -1;
    box.innerHTML = `
      <div class="lp-login-popup-shell" style="background:${bg}">
        <header class="lp-login-popup-top">
          ${topTitle}
          <button class="lp-login-x" type="button" aria-label="Close"></button>
        </header>
        <div class="lp-login-popup-body" style="background:${bg}">
          ${
            picture
              ? `<div class="lp-ep-cell lp-ep-img${hasLink ? ' is-link' : ''}" ${hasLink ? 'data-go role="button" tabindex="0"' : ''}>
                   ${art(picture)}
                   ${endingSoon ? art('/ui_assets/UIImage_hd/event_popup_tag_ending.png', 'lp-ep-ending') : ''}
                 </div>`
              : ''
          }
          ${
            p.mainTitle
              ? `<div class="lp-ep-cell lp-ep-head${hasLink ? ' is-link' : ''}" style="background:${titleBg};color:${titleColor}" ${hasLink ? 'data-go' : ''}><strong>${esc(p.mainTitle)}</strong></div>`
              : ''
          }
          ${
            p.subTitle
              ? `<div class="lp-ep-cell lp-ep-sub${hasLink ? ' is-link' : ''}" style="background:${bodyBg};color:${bodyColor}" ${hasLink ? 'data-go' : ''}><p>${esc(p.subTitle)}</p></div>`
              : ''
          }
          ${
            dateText
              ? `<div class="lp-ep-cell lp-ep-date" style="background:${dateBg};color:${dateColor}"><small>${esc(dateText)}</small></div>`
              : ''
          }
          ${
            p.linkColorCode > 0
              ? `<div class="lp-ep-cell lp-ep-btn" style="background:${btnBg}">
                   <button class="lp-login-go" type="button" data-go style="--skin:url('/ui_assets/UIImage_hd/event_popup_btn_${POPUP_BUTTONS[p.linkColorCode - 1] ?? '00'}.png')" aria-label="GO NOW"><img src="/ui_assets/UIImage_hd/event_popup_btn_txt.png" alt="GO NOW" /></button>
                 </div>`
              : ''
          }
          ${
            p.caution
              ? `<div class="lp-ep-cell lp-ep-notice${hasLink ? ' is-link' : ''}" style="background:${noticeBg};color:${noticeColor}" ${hasLink ? 'data-go' : ''}><small>${esc(p.caution)}</small></div>`
              : ''
          }
        </div>
      </div>`;

    let outcome = 'close';
    let done = false;
    let resolveClose!: () => void;
    const closed = new Promise<void>((r) => {
      resolveClose = r;
    });
    const finish = (rv: string) => {
      if (done) return;
      done = true;
      outcome = rv;
      if (box.open) box.close(rv);
      resolveClose();
    };

    let openedExternal = false;
    const triggerLink = () => {
      if (!hasLink) return;
      // Open external links synchronously inside the user gesture so iOS Safari's popup blocker allows it.
      if (p.linkType === 'openWithBrowser') {
        if (/^https:\/\//.test(p.linkData)) window.open(p.linkData, '_blank', 'noopener');
        openedExternal = true;
      }
      finish('go');
    };
    box.addEventListener('close', () => finish(box.returnValue || 'close'), { once: true });
    box.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish('close');
    });
    box.querySelector('.lp-login-x')?.addEventListener('click', () => finish('close'));
    box.querySelectorAll<HTMLElement>('[data-go]').forEach((el) => {
      el.addEventListener('click', triggerLink);
      if (el.tagName !== 'BUTTON') {
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            triggerLink();
          }
        });
      }
    });

    const abort = () => finish('abort');
    closeActivePopup = abort;
    document.body.append(box);
    box.showModal();
    box.focus({ preventScroll: true });
    await closed;
    if (closeActivePopup === abort) closeActivePopup = null;
    box.remove();

    if (outcome === 'abort' || !isAllowed()) return;
    if (outcome === 'go') {
      if (!openedExternal) openLink(host, p.linkType, p.linkData);
      return;
    }
  }
}

async function visitRandomRoom(host: ScreenHost): Promise<void> {
  try {
    const { hostAvatarId } = await fetchRandomRoom();
    if (!hostAvatarId) return void tell('Now all rooms are full, please wait and try again.');
    host.close();
    soundEngine.playSfx('visit');
    host.game.visitRoom(hostAvatarId);
  } catch (err) {
    await tell(errorText(err));
  }
}

/** A list of the server (`more_shop_cell3.plist`): banner, title, period and text; a tap follows the row's link. */
const listScreen = (title: string, load: () => Promise<EventRow[]>, empty: string): Screen => ({
  title,
  look: 'lp-theme-news',
  async draw(body, host) {
    const rows = await load();
    if (rows.length === 0) {
      body.innerHTML = `<div class="sb-empty">${empty}</div>`;
      return;
    }
    const banner = (path: string) =>
      path ? art(resolveAssetUrl(/^https?:/.test(path) ? path : `/${path.replace(/^\//, '')}`, host.game.cdnHost())) : '';
    body.innerHTML = rows
      .map(
        (e, i) => `
        <button class="lp-event" type="button" data-i="${i}" ${linkTarget(e.linkType) ? '' : 'disabled'}>
          ${banner(e.image)}
          <strong>${esc(e.title)}</strong>
          ${e.eventPeriodTxt ? `<small class="sb-hint">${esc(e.eventPeriodTxt)}</small>` : ''}
          ${e.description ? `<p>${esc(e.description)}</p>` : ''}
        </button>`,
      )
      .join('');
    body.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
      b.addEventListener('click', () => linkTarget(rows[Number(b.dataset.i)].linkType)?.(host)),
    );
  },
});

/** `[S]` `NaHomeMoreViewCell::UpdateBadge` 0x172ff38 & `GetBadgeInfoType` 0x16a1a60. */
function menuCellBadge(linkType: string, host: ScreenHost): boolean {
  const b = host.game.badges();
  if (linkType === 'goSomewhere(avatarChat)') return (b.CHAT || 0) > 0;
  if (linkType === 'goSomewhere(myfriends)') return (b.NFRD || 0) + (b.IFRD || 0) > 0;
  if (linkType === 'goSomewhere(closet)') return (b.CSET || 0) + (b.FACE || 0) > 0;
  return false;
}

/** The server alone chooses the cells, their order, names and pictures. One without a screen here says so when tapped. */
const cells = (rows: MenuRow[], cdn: string, host?: ScreenHost): GridEntry[] =>
  rows.map((r) => ({
    label: r.name,
    icon: r.image && resolveAssetUrl(/^https?:/.test(r.image) ? r.image : `/${r.image}`, cdn),
    badge: host ? menuCellBadge(r.linkType, host) : false,
    run: linkTarget(r.linkType, r.name) ?? (() => void tell('Coming soon.\nPlease wait.')),
  }));

const shopMenu: Screen = {
  title: 'SHOP',
  look: 'lp-theme-postbox',
  async draw(body, host) {
    const grid = iconGrid(host, cells(await shopRows(), host.game.cdnHost()));
    grid.classList.add('lp-shop-menu');
    body.append(grid);
  },
};

/** The original MENU board (`HomeNew_Menu.plist`). As in the original, the client adds its own Profile cell first. */
export const mainMenu: Screen = {
  title: 'MENU',
  bare: true,
  async draw(body, host) {
    body.innerHTML = `
      <div class="lp-menu" role="dialog" aria-label="MENU">
        <button class="lp-menu-x" type="button" aria-label="Close" tabindex="-1"></button>
        <button class="lp-menu-close" type="button" aria-label="Close">${art('/ui_assets/UIImage_hd/storygacha_btn_close.png')}</button>
        <div class="lp-menu-frame">
          <h2>MENU</h2>
          <div class="lp-menu-list"></div>
          <i class="lp-menu-mask-top" aria-hidden="true"></i>
          <i class="lp-menu-mask-foot" aria-hidden="true"></i>
        </div>
      </div>`;
    body.querySelector('.lp-menu-x')?.addEventListener('click', () => host.close());
    body.querySelector('.lp-menu-close')?.addEventListener('click', () => host.close());
    const profile: GridEntry = {
      label: 'Profile',
      icon: host.game.photo() ?? 'UIImage_hd/homenew_menu_profile_common',
      profile: true,
      run: (h) => {
        h.close();
        h.game.profile(h.game.aid());
      },
    };
    const rows = await menuRows();
    body.querySelector('.lp-menu-list')?.append(iconGrid(host, [profile, ...cells(rows, host.game.cdnHost(), host)]));
  },
};
