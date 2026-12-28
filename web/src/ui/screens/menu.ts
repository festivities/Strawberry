import { soundEngine } from '../../audio/soundEngine';
import { eventList, loadSettings, mailList, newsList, receiveMail, saveSetting, type MailRow } from '../../net/gameApi';
import { fetchProfile } from '../../net/socialApi';
import { resolveAssetUrl } from '../../net/urls';
import { art, errorText, esc, tell } from '../dom';
import { circleScreen } from './circle';
import { diaryScreen, openProfiles, todaysBest, when } from './diary';
import { atelierScreen, bagScreen, butlerScreen, gardenEditScreen } from './garden';
import type { Screen, ScreenHost } from './host';
import { loungeScreen } from './lounge';
import { attendanceScreen, questScreen } from './quest';
import {
  baseItemShop,
  coin,
  gachaShop,
  giftShop,
  iconGrid,
  interiorShop,
  itemArt,
  petShop,
  remodelShop,
  setShop,
  shopMenu,
} from './shop';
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
  async draw(body, host) {
    const mail = await mailList();
    if (mail.length === 0) {
      body.innerHTML = '<div class="sb-empty">You have no messages.</div>';
      return;
    }
    body.innerHTML = `
      <div class="lp-list lp-grow">${mail
        .map(
          (m, i) => `
        <div class="lp-row">
          <span class="lp-row-art">${m.postType === 'item' ? itemArt(m.productData, host.game.cdnHost()) : coin(m.postType === 'cash' ? 'CASH' : 'GEM')}</span>
          <div class="lp-grow"><strong>${esc(mailText(m))}</strong><p>${esc(m.content)}</p><small class="sb-hint">${esc(m.senderAvatar?.name ?? '')} ${esc(when(m.sent))}</small></div>
          <button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-i="${i}">Receive</button>
        </div>`,
        )
        .join('')}</div>
      <div class="sb-panel-footer"><button class="lp-btn lp-btn-coral" type="button" data-all>Receive All</button></div>`;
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
    body.querySelectorAll<HTMLButtonElement>('[data-i]').forEach((b) => b.addEventListener('click', () => void take([mail[Number(b.dataset.i)]])));
    body.querySelector('[data-all]')?.addEventListener('click', () => void take(mail));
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
  GUESTBOOK_COMMENT_SAVE: () => 'Commented on your guestbook message.',
};

export const news: Screen = {
  title: 'News',
  async draw(body, host) {
    const rows = (await newsList()).filter((n) => NEWS[n.type]);
    body.innerHTML = rows.length
      ? `<div class="lp-list">${rows
          .map((n) => `<div class="lp-row lp-row-text"><button class="lp-link" type="button" data-aid="${esc(n.avatarId)}">${esc(n.name)}</button><p>${esc(NEWS[n.type](n.name))}</p><time>${esc(when(n.regDate))}</time></div>`)
          .join('')}</div>`
      : '<div class="sb-empty">You have no notifications.</div>';
    openProfiles(body, host);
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
      <div class="sb-panel-footer"><button class="lp-btn lp-btn-white" type="button">Logout</button></div>`;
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
    body.querySelector('button')?.addEventListener('click', () => {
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

/** Where a server link `goSomewhere(<name>)` leads; undefined for places this client has no screen for. */
function linkTarget(linkType: string): ((host: ScreenHost) => void) | undefined {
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
    interiorShop: open(interiorShop),
    minipetShop: open(petShop),
    modelhouse: open(setShop),
    giftShop: open(giftShop),
    remodelingShop: open(remodelShop),
    colorantBaseShop: open(baseItemShop),
    postbox: open(mailbox),
    bag: open(bagScreen),
    factory: open(atelierScreen),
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

/** The Event list (`more_shop_cell3.plist`): banner, title, period and text; a tap follows the row's link. */
const events: Screen = {
  title: 'Event',
  async draw(body, host) {
    const rows = await eventList();
    if (rows.length === 0) {
      body.innerHTML = '<div class="sb-empty">No events going on right now.</div>';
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
};

/** The original MENU board (`HomeNew_Menu.plist`), without rows the server has nothing for. */
export const mainMenu: Screen = {
  title: 'MENU',
  bare: true,
  draw(body, host) {
    body.innerHTML = `
      <div class="lp-menu" role="dialog" aria-label="MENU">
        <button class="lp-menu-x" type="button" aria-label="Close"></button>
        <div class="lp-menu-frame"><h2>MENU</h2><div class="lp-menu-list"></div></div>
      </div>`;
    const go = (run: () => void) => () => {
      host.close();
      run();
    };
    const g = host.game;
    body.querySelector('.lp-menu-list')?.append(
      iconGrid(host, [
        { label: 'Profile', icon: 'UIImage_hd/homenew_menu_profile_common', run: go(() => g.profile(g.aid())) },
        { label: 'Diary', icon: 'hmmn_icn_img/968_dp', run: (h) => void ownDiary(h) },
        { label: 'Friends', icon: 'hmmn_icn_img/971_dp', run: go(() => g.friends('friends')) },
        { label: 'Chat', icon: 'hmmn_icn_img/980_dp', run: go(() => g.friends('talks')) },
        { label: 'Shop', icon: 'hmmn_icn_img/978_dp', run: (h) => h.open(shopMenu) },
        { label: 'Gacha', icon: 'hmmn_icn_img/985_dp', run: (h) => h.open(gachaShop) },
        { label: 'Lucky Spin', icon: '/cherry/menu/rotate-clockwise-2.png', run: (h) => h.open(luckySpin) },
        { label: 'Jackpot Spin', icon: '/cherry/menu/coins.png', run: (h) => h.open(jackpotSpin) },
        { label: 'Closet', icon: 'hmmn_icn_img/965_dp', run: go(() => g.studio('closet')) },
        { label: 'Bag', icon: 'hmmn_icn_img/961_dp', run: (h) => h.open(bagScreen) },
        { label: 'Atelier', icon: 'hmmn_icn_img/967_dp', run: (h) => h.open(atelierScreen) },
        { label: 'Edit\nGarden', icon: 'hmmn_icn_img/972_dp', run: (h) => h.open(gardenEditScreen) },
        { label: 'Event', icon: 'hmmn_icn_img/969_dp', run: (h) => h.open(events) },
        { label: 'Lounge Chat', icon: '/cherry/menu/messages.png', run: (h) => h.open(loungeScreen) },
        { label: 'Square', icon: 'hmmn_icn_img/979_dp', run: go(() => g.go('square')) },
        { label: 'Treasure World', icon: '/cherry/menu/barrel.png', run: (h) => h.open(treasureWorld()) },
        { label: 'Butler', icon: 'hmmn_icn_img/987_dp', run: (h) => h.open(butlerScreen) },
        { label: 'Circle', icon: 'hmmn_icn_img/964_dp', run: (h) => h.open(circleScreen) },
        { label: 'Today’s Best', icon: 'hmmn_icn_img/981_dp', run: (h) => h.open(todaysBest) },
        { label: 'Settings', icon: 'hmmn_icn_img/977_dp', run: (h) => h.open(settings) },
      ]),
    );
    body.querySelector('.lp-menu-x')?.addEventListener('click', () => host.close());
  },
};
