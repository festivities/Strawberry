import { soundEngine } from '../../audio/soundEngine';
import { birthday, claimBirthday, eventList, fashionContests, heartSenders, loadSettings, loginPopups, mailList, menuRows, newsList, receiveMail, saveSetting, shopRows, tipList, type EventRow, type MailRow, type MenuRow } from '../../net/gameApi';
import { fetchRandomRoom } from '../../net/roomApi';
import { fetchProfile, sendHeart } from '../../net/socialApi';
import { resolveAssetUrl } from '../../net/urls';
import { art, badge, errorText, esc, face, icon, tell } from '../dom';
import { circleScreen } from './circle';
import { diaryScreen, openProfiles, todaysBest, when } from './diary';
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

/** The original's News lines (strings 4019, 6005-6051, 10104, 10156) by alert type. */
const NEWS: Record<string, (name: string) => string> = {
  FRIEND_ACCEPT: () => 'Approved the friend request.',
  FRIEND_RECEIVE: (n) => `${n} sent you a Friend Request.`,
  HEART_RECEIVE: () => 'Sent a heart.',
  POSTBOX_RECEIVE: (n) => `${n} sent you a gift.`,
  POSTBOX_OPEN: () => 'Received the gift.',
  DIARY_WRITE_SAVE: () => 'A Diary has been updated.',
  DIARY_COMMENT_SAVE: () => 'Left a comment on your Diary.',
  DIARY_STICKER_SAVE: () => 'Left a sticker on your Diary.',
  DIARY_SCRAP: () => 'Shared in diary.',
  GUESTBOOK_WRITE_SAVE: () => 'Left a message in your Guestbook.',
  SQUARE_INVITE_RECEIVE: (n) => `${n} invited you to a Square.`,
  GUESTBOOK_COMMENT_SAVE: () => 'Commented on your guestbook message.',
};

export const news: Screen = {
  title: 'News',
  look: 'lp-theme-news',
  async draw(body, host) {
    const rows = (await newsList()).filter((n) => NEWS[n.type]);
    body.innerHTML = rows.length
      ? `<div class="lp-list lp-news-list">${rows
          .map((n) => `<div class="lp-cell"><button type="button" data-aid="${esc(n.avatarId)}" aria-label="${esc(n.name)}">${face(n.photo)}</button><b>${badge(n.badgeIcon)}${esc(n.name)}</b><p>${esc(NEWS[n.type](n.name))}</p>${n.type === 'SQUARE_INVITE_RECEIVE' ? `<button class="lp-go" type="button" data-join="${esc(n.avatarId)}">GO</button>` : ''}<time>${esc(when(n.regDate))}</time></div>`)
          .join('')}</div>`
      : `<div class="sb-empty lp-art-empty">${art('/ui_assets/UIImage_hd/news_img_girl_no.png')}<span>You have no notifications.</span></div>`;
    openProfiles(body, host);
    body.querySelectorAll<HTMLElement>('[data-join]').forEach((b) => b.addEventListener('click', () => host.game.joinSquare(b.dataset.join!)));
  },
};

/** Who sent the player Hearts lately, with a Heart to send back (`Diary2_HeartSender_cell.plist`). */
export const hearts: Screen = {
  title: 'Hearts',
  look: 'lp-theme-news',
  async draw(body, host) {
    const rows = await heartSenders(host.game.aid());
    body.innerHTML = rows.length
      ? `<div class="lp-list lp-news-list">${rows
          .map((n) => `<div class="lp-cell"><button type="button" data-aid="${esc(n.avatarId)}" aria-label="${esc(n.name)}">${face(n.obsProfileImagePath)}</button><b>${esc(n.name)}</b><p>Sent a heart.</p><button class="lp-heart-back" type="button" data-back="${esc(n.avatarId)}" ${n.heartReceivable ? '' : 'disabled'} aria-label="Give Hearts: ${esc(n.name)}">${art('/ui_assets/UIImage_hd/profile_popup_ico_heart.png')}</button></div>`)
          .join('')}</div>`
      : `<div class="sb-empty lp-art-empty">${art('/ui_assets/UIImage_hd/news_img_girl_no.png')}<span>No avatars have recently sent you Hearts.</span></div>`;
    openProfiles(body, host);
    body.querySelectorAll<HTMLButtonElement>('[data-back]').forEach((b) =>
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await sendHeart(b.dataset.back!);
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

/** The server's popups after login, one after the other (`Event_Popup.plist`). */
export async function showPopups(host: ScreenHost): Promise<void> {
  const colour = (c: string, or: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : or);
  const day = (ms: string) => new Date(Number(ms)).toLocaleDateString();
  for (const p of await loginPopups()) {
    const box = document.createElement('dialog');
    box.className = 'lp-popup lp-ask lp-login-popup';
    box.style.background = colour(p.backgroundColorCode, '#ffffff');
    box.style.color = colour(p.mainTitleColorCode, '#333333');
    const picture = resolveAssetUrl(/^https?:/.test(p.imageUrl) ? p.imageUrl : `/${p.imageUrl}`, host.game.cdnHost());
    box.innerHTML = `<form method="dialog">
      <button class="lp-login-x" aria-label="Close"></button>
      ${p.imageUrl ? art(picture) : ''}
      <strong>${esc(p.mainTitle)}</strong>${p.subTitle ? `<p>${esc(p.subTitle)}</p>` : ''}
      ${Number(p.startYmdt) && Number(p.endYmdt) ? `<small>${day(p.startYmdt)} ~ ${day(p.endYmdt)}</small>` : ''}
      ${p.linkColorCode ? `<button class="lp-login-go" value="go" style="--skin:url('/ui_assets/UIImage_hd/event_popup_btn_${POPUP_BUTTONS[p.linkColorCode - 1] ?? '00'}.png')" aria-label="GO"><img src="/ui_assets/UIImage_hd/event_popup_btn_txt.png" alt="" /></button>` : ''}
      ${p.caution ? `<small>${esc(p.caution)}</small>` : ''}</form>`;
    document.body.append(box);
    box.showModal();
    await new Promise((resolve) => box.addEventListener('close', resolve, { once: true }));
    box.remove();
    if (box.returnValue === 'go') return openLink(host, p.linkType, p.linkData);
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
