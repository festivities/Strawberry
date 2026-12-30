/**
 * 1:1 clean-room Settings hierarchy (`NaSettingMainLayer`, `NaSettingProfileLayer`,
 * `NaSettingProfileDeleteAvataPopupLayer`, `NaSettingPrivacyLayer`, `NaSettingDiaryNotiLayer`,
 * `NaSettingGlobalLayer`, `NaSettingFriendManageLayer`, `NaFriendBlockedAvatar`,
 * `NaSettingNotiLayer`, `NaSettingDoNotDisturbLayer`, `NaSettingLanguageLayer`,
 * `NaSettingKeyboardLayer`, `NaSettingAboutLayer`, `NaSettingCleanLayer`,
 * `NaMyGemsLayerSe`, `NaMyCashLayerSe`, `NaMyExtraHeartsLayerSe`, `NaMyInventoryLayerSe`,
 * `NaMyVoucherLayerSe`, `NaMyMagicPowderLayerSe`, `NaVipPointLayerSe`, `NaRecommandCodeCopyLayer`).
 * Static-confirmed against `libgame.so` + `settings_*.plist` + Cherry `internal/web/{notisettings,deleteaccount,social}.go`.
 */

import { soundEngine } from '../../audio/soundEngine';
import { fetchClosetItems } from '../../net/avatarApi';
import { clearAssetCache } from '../../net/cache';
import {
  avatarCode,
  coinBalanceDetail,
  extraHeartBalance,
  faceTicketList,
  faceTickets,
  fairyDustCount,
  inventoryCounts,
  loadSettings,
  removeAvatar,
  removeCode,
  saveSetting,
  vipBalance,
  type Settings,
} from '../../net/gameApi';
import { fetchInteriorInventory } from '../../net/roomApi';
import {
  REL_BLOCKED,
  acceptFriend,
  fetchFriendsSync,
  fetchProfile,
  resolveProfilePhotoUrl,
  unblockFriend,
  type BuddyEntry,
} from '../../net/socialApi';
import { art, ask, badge, errorText, esc, face, tell, toast } from '../dom';
import { openTicketShop } from '../faceTickets';
import { guard } from './garden';
import type { Screen, ScreenHost } from './host';
import { pictureScreen } from './profile';
import { sellScreen } from './sell';

const UI = '/ui_assets/UIImage_hd/';
const NOT_OFFERED = 'This feature is not offered.';
const ENTER_TO_SEND_KEY = 'strawberry.enterToSend';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Exact `TimeByCountryYearMonthDateGMT9` + string 10156 (`Nov 21 2026(GMT+9)`). */
export function formatAvatarBirthdayGmt9(createdMs: number): string {
  if (!Number.isFinite(createdMs) || createdMs <= 0) return '-';
  const d = new Date(createdMs + 9 * 3_600_000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${d.getUTCFullYear()}(GMT+9)`;
}

/** Formats `"HHMM"` to native `NaSettingDoNotDisturbLayer` display `"HH : MM"`. */
export function formatDndTime(hhmm: string): string {
  const clean = normalizeDndTime(hhmm);
  return `${clean.slice(0, 2)} : ${clean.slice(2, 4)}`;
}

/** Converts `"HH:MM"` or `"HHMM"` to a validated 4-digit `"HHMM"` string. */
export function normalizeDndTime(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 4) {
    const hh = Math.min(23, Number(digits.slice(0, 2)) || 0);
    const mm = Math.min(59, Number(digits.slice(2, 4)) || 0);
    return `${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}`;
  }
  return '0000';
}

export function isEnterToSendEnabled(store?: Pick<Storage, 'getItem'>): boolean {
  try {
    const v = (store ?? localStorage).getItem(ENTER_TO_SEND_KEY);
    return v === null ? true : v === '1';
  } catch {
    return true;
  }
}

export function setEnterToSendEnabled(on: boolean, store?: Pick<Storage, 'setItem'>): void {
  try {
    (store ?? localStorage).setItem(ENTER_TO_SEND_KEY, on ? '1' : '0');
  } catch {
    // Storage disabled.
  }
}

// Notification switch hierarchy (`NaSettingNotiLayer::SettingData` 0x195ec2c, `VerifyNotiSettingData` 0x1933768).
const OFFLINE_NOTI_CHILDREN = [
  ['messageNotiYn', '  - Receive Messages'],
  ['messagePrevYn', '  - Show Preview'],
  ['newsNotiYn', '  - Receive News'],
  ['friendNotiYn', '  - Friend Requests'],
  ['roomPartyNotiYn', '  - Room Party Invitations'],
  ['gameNotiYn', '  - Game Notifications'],
  ['petNotiYn', '  - Pet Notifications'],
  ['squareInvtNotiYn', '  - Square Invitations'],
  ['circleNotiYn', '  - Circle Notifications'],
  ['footstepNotiYn', '  - Footprints Notification'],
] as const;

const ONLINE_NOTI_CHILDREN = [
  ['onlineMessageNotiYn', '  - Receive Messages'],
  ['onlineNewsNotiYn', '  - Receive News'],
  ['onlineFriendNotiYn', '  - Friend Requests'],
  ['ingameNotiYn', '  - During Gameplay'],
  ['onlineCircleNotiYn', '  - Circle Notifications'],
  ['onlineFootstepNotiYn', '  - Footprints Notification'],
] as const;

const ALL_NOTI_BOOL_KEYS = [
  'pushNotiYn',
  'messageNotiYn',
  'messagePrevYn',
  'friendNotiYn',
  'roomPartyNotiYn',
  'gameNotiYn',
  'newsNotiYn',
  'giftNotiYn',
  'petNotiYn',
  'squareInvtNotiYn',
  'circleNotiYn',
  'footstepNotiYn',
  'factoryNotiYn',
  'onlineNotiYn',
  'onlineMessageNotiYn',
  'onlineFriendNotiYn',
  'onlineNewsNotiYn',
  'ingameNotiYn',
  'onlineCircleNotiYn',
  'onlineFootstepNotiYn',
  'onlineFactoryNotiYn',
  'doNotDisturbYn',
] as const;

const ALL_PRIVACY_BOOL_KEYS = [
  'searchYn',
  'friendApplyYn',
  'notOnlyLineYn',
  'gameApplyYn',
  'foafSearchYn',
  'friendNotOnlyVisit',
  'nearbyFriendsYn',
  'globalSearchYn',
  'myGlobalSearchYn',
  'globalVisitYn',
  'myGlobalVisitYn',
  'myDiaryScrapYn',
  'frndDiaryRcvYn',
  'brndDiaryRcvYn',
  'myDiaryNotiYn',
] as const;

/** Applies native parent/child coupling for `Notifications (App off)` and `Notifications (App on)`. */
export function syncNotiSwitchGroup(
  noti: Readonly<Record<string, boolean | string>>,
  changedKey: string,
  value: boolean,
): Record<string, boolean | string> {
  const next: Record<string, boolean | string> = { ...noti, [changedKey]: value };
  const offKeys = OFFLINE_NOTI_CHILDREN.map(([k]) => k);
  const onKeys = ONLINE_NOTI_CHILDREN.map(([k]) => k);

  if (changedKey === 'pushNotiYn') {
    for (const k of offKeys) next[k] = value;
  } else if (offKeys.includes(changedKey as (typeof offKeys)[number])) {
    if (value) next.pushNotiYn = true;
    else if (!offKeys.some((k) => next[k] === true)) next.pushNotiYn = false;
  }

  if (changedKey === 'onlineNotiYn') {
    for (const k of onKeys) next[k] = value;
  } else if (onKeys.includes(changedKey as (typeof onKeys)[number])) {
    if (value) next.onlineNotiYn = true;
    else if (!onKeys.some((k) => next[k] === true)) next.onlineNotiYn = false;
  }
  return next;
}

/** Builds the complete `PUT /v4/setting/notification` payload (`ReqSettingSaveNotification` 0x1bdb568). */
export function buildNotificationPayload(
  noti: Readonly<Record<string, boolean | string>>,
  aid: string,
): Record<string, boolean | string> {
  const out: Record<string, boolean | string> = {
    avatarId: aid,
    doNotDisturbStart: normalizeDndTime(String(noti.doNotDisturbStart ?? '0000')),
    doNotDisturbEnd: normalizeDndTime(String(noti.doNotDisturbEnd ?? '0000')),
  };
  for (const k of ALL_NOTI_BOOL_KEYS) {
    out[k] = noti[k] === true;
  }
  return out;
}

/** Builds the complete `PUT /v4/setting/privacy` payload (`ReqSettingSetPrivacyWithData` 0x1bdc19c). */
export function buildPrivacyPayload(privacy: Readonly<Record<string, boolean>>): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const k of ALL_PRIVACY_BOOL_KEYS) {
    out[k] = privacy[k] === true;
  }
  return out;
}

const arrow = (): string => art(`${UI}settings_deco_arrow.png`, 'lp-set-arrow');
const countIcon = (name: string): string => art(`${UI}${name}.png`, 'lp-set-ico');
const brandCopy = (host: ScreenHost, text: string): string => text.replace(/LINE PLAY/g, host.game.brandName());

function navRow(id: string, label: string, rightHtml = arrow(), leftHtml = '', extraClass = ''): string {
  return `<button class="lp-set-row ${extraClass}" type="button" data-row="${esc(id)}">${leftHtml}<span class="lp-set-label">${esc(label)}</span><span class="lp-set-right">${rightHtml}</span></button>`;
}

function assetRow(id: string, label: string, iconName: string, count: number): string {
  const right = `${countIcon(iconName)}<span class="lp-set-num">${count.toLocaleString()}</span>${arrow()}`;
  return navRow(id, label, right);
}

function switchRow(name: string, label: string, on: boolean, disabled = false, indent = false): string {
  return `<label class="lp-set-row lp-set-switch-row${indent ? ' is-indent' : ''}${disabled ? ' is-disabled' : ''}"><span class="lp-set-label">${esc(label)}</span><input class="lp-switch" type="checkbox" role="switch" name="${esc(name)}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''} /></label>`;
}

function staticRow(label: string, rightHtml = '', extraClass = ''): string {
  return `<div class="lp-set-row lp-set-static ${extraClass}"><span class="lp-set-label">${esc(label)}</span>${rightHtml ? `<span class="lp-set-right">${rightHtml}</span>` : ''}</div>`;
}

function group(rows: string[]): string {
  return `<div class="lp-set-group">${rows.join('')}</div>`;
}

async function settled<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch {
    return fallback;
  }
}

/** Main Settings (`NaSettingMainLayer::SettingData` 0x19618cc, `settings_00base.plist`, `settings_00main_01cell.plist`). */
export const settingsScreen: Screen = {
  title: 'SETTINGS',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const [cfg, gems, cash, hearts, inv, tickets, dust, vip] = await Promise.all([
      loadSettings(),
      settled(coinBalanceDetail('GEM'), { totalCoinBalance: 0, freeCoinBalance: 0, payedCoinBalance: 0 }),
      settled(coinBalanceDetail('CASH'), { totalCoinBalance: 0, freeCoinBalance: 0, payedCoinBalance: 0 }),
      settled(extraHeartBalance(), { totalCount: 0, freeTotalCount: 0, paidCount: 0 }),
      settled(inventoryCounts(), {}),
      settled(faceTickets(), 0),
      settled(fairyDustCount(), { magicPowderCount: 0, stampCount: 0 }),
      settled(vipBalance(), { balance: 0, balanceTotal: 0, balanceTotalRevised: 0, grade: 'NONE' }),
    ]);

    const itemTotal =
      inv.totalCount ?? ((inv.fashionCount ?? 0) + (inv.interiorCount ?? 0));
    const brand = host.game.brandName();

    body.innerHTML = `
      <div class="lp-set-list">
        ${group([navRow('profile', 'Profile')])}
        ${group([
          assetRow('gems', 'My Gems', 'settings_list_deco_gem', gems.totalCoinBalance),
          assetRow('cash', 'My Cash', 'settings_list_deco_cash', cash.totalCoinBalance),
          assetRow('hearts', 'My Extra Hearts', 'settings_list_deco_hearts', hearts.totalCount),
          assetRow('items', 'My Items', 'settings_list_deco_invent', itemTotal),
          assetRow('tickets', 'My Tickets', 'settings_list_deco_faceshop_ticket', tickets),
          assetRow('dust', 'My Fairy Dust', 'settings_list_deco_popo', dust.magicPowderCount),
          assetRow('vip', 'Lifetime VIP Exp', 'settings_list_deco_vip_mystar', vip.balanceTotal),
        ])}
        ${group([
          navRow('privacy', 'Privacy'),
          navRow('friends', 'Manage Friends'),
          navRow('notifications', 'Notifications'),
          navRow('dnd', 'Do Not Disturb Mode'),
        ])}
        ${group([
          switchRow('sound', 'Sounds', !soundEngine.isMuted()),
          navRow('language', 'Language Settings'),
          navRow('keyboard', 'Keyboard'),
        ])}
        ${group([
          navRow('privacyPolicy', 'Privacy Policy'),
          navRow('terms', 'Terms of Use'),
          navRow('help', 'Help'),
          navRow('notices', 'Notices', ''),
        ])}
        ${group([
          navRow('about', `About ${brand}`),
          navRow('storage', 'Manage Storage'),
        ])}
        ${group([navRow('delete', 'Delete Avatar')])}
      </div>`;

    const soundToggle = body.querySelector<HTMLInputElement>('input[name="sound"]');
    soundToggle?.addEventListener('change', () => {
      const wantOn = soundToggle.checked;
      if (soundEngine.isMuted() === wantOn) {
        soundEngine.toggleMute();
      }
      if (wantOn) soundEngine.playSfx('click');
    });

    const actions: Record<string, () => void> = {
      profile: () => host.open(profileSettingsScreen),
      gems: () =>
        host.open(
          myMoneyScreen({
            title: 'GEMS',
            icon: 'settings_my_gems_icon',
            heading: 'My Gems',
            chargedLabel: 'Charged Gems',
            bonusLabel: 'Bonus Gems',
            load: async () => {
              const d = await coinBalanceDetail('GEM');
              return { total: d.totalCoinBalance, charged: d.payedCoinBalance, bonus: d.freeCoinBalance };
            },
          }),
        ),
      cash: () =>
        host.open(
          myMoneyScreen({
            title: 'CASH',
            icon: 'settings_my_cash_icon',
            heading: 'My Cash',
            chargedLabel: 'Charged Cash',
            bonusLabel: 'Bonus Cash',
            load: async () => {
              const d = await coinBalanceDetail('CASH');
              return { total: d.totalCoinBalance, charged: d.payedCoinBalance, bonus: d.freeCoinBalance };
            },
          }),
        ),
      hearts: () =>
        host.open(
          myMoneyScreen({
            title: 'EXTRA HEARTS',
            icon: 'settings_extra_hearts_icon',
            heading: 'My Extra Hearts',
            chargedLabel: 'Charged Hearts',
            bonusLabel: 'Bonus Hearts',
            load: async () => {
              const d = await extraHeartBalance();
              return { total: d.totalCount, charged: d.paidCount, bonus: d.freeTotalCount };
            },
          }),
        ),
      items: () => host.open(myItemsScreen),
      tickets: () => host.open(myTicketsScreen),
      dust: () =>
        host.open(
          myMoneyScreen({
            title: 'MY FAIRY DUST',
            icon: 'settings_my_popo_icon',
            heading: 'Owned Fairy Dust',
            note: 'Your owned Fairy Dust count will be reset\nevery year at 12am, Jan 1 (GMT+9).',
            load: async () => {
              const d = await fairyDustCount();
              return { total: d.magicPowderCount };
            },
          }),
        ),
      vip: () =>
        host.open(
          myMoneyScreen({
            title: 'Lifetime VIP Exp',
            icon: 'settings_my_star_icon',
            heading: 'Lifetime VIP Exp',
            note: brandCopy(
              host,
              "Your Lifetime VIP Exp is the total VIP Exp\nyou have obtained up until now in LINE PLAY. \n- This is different from your VIP Exp for the month, so don't mix them up!",
            ),
            load: async () => {
              const d = await vipBalance();
              return { total: d.balanceTotal };
            },
          }),
        ),
      privacy: () => host.open(privacySettingsScreen(cfg)),
      friends: () => host.open(manageFriendsScreen),
      notifications: () => host.open(notificationsSettingsScreen(cfg)),
      dnd: () => host.open(doNotDisturbScreen(cfg)),
      language: () => host.open(languageSettingsScreen),
      keyboard: () => host.open(keyboardSettingsScreen),
      privacyPolicy: () => void tell(NOT_OFFERED),
      terms: () => void tell(NOT_OFFERED),
      help: () => void tell(NOT_OFFERED),
      notices: () => void tell(NOT_OFFERED),
      about: () => host.open(aboutSettingsScreen(brand)),
      storage: () => host.open(manageStorageScreen),
      delete: () =>
        host.open(
          deleteAvatarPopupScreen(() => {
            host.close();
            host.game.logout();
          }),
        ),
    };

    body.querySelectorAll<HTMLElement>('[data-row]').forEach((el) => {
      el.addEventListener('click', () => actions[el.dataset.row ?? '']?.());
    });
  },
};

/** Settings > Profile (`NaSettingProfileLayer` 0x195c6b4, `settings_profile00_cell01..06.plist`). */
const profileSettingsScreen: Screen = {
  title: 'PROFILE',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const aid = host.game.aid();
    const p = await fetchProfile(aid);
    const photo = resolveProfilePhotoUrl(p.obsProfileImagePath, p.profileImageUrl) ?? host.game.photo();
    const bday = formatAvatarBirthdayGmt9(p.createdMs);
    const status = p.intro?.trim() || '';

    body.innerHTML = `
      <div class="lp-set-list">
        <div class="lp-set-group">
          <button class="lp-set-profile-card" type="button" data-row="edit">
            <span class="lp-set-profile-ava">${face(photo)}</span>
            <span class="lp-set-profile-meta">
              <strong class="lp-set-profile-name">${badge(p.badgeIcon)}${esc(p.name)}</strong>
              <span class="lp-set-profile-intro${status ? '' : ' is-empty'}">${esc(status || 'Enter your status message')}</span>
            </span>
            <span class="lp-set-right">${arrow()}</span>
          </button>
        </div>
        ${group([staticRow('Avatar Birthday', `<span class="lp-set-bday">${esc(bday)}</span>`)])}
        ${group([navRow('code', 'Avatar Code')])}
        ${group([
          navRow(
            'camera',
            'Use Avatar on LINE Camera',
            arrow(),
            art(`${UI}settings_deco_line_camera_badge.png`, 'lp-set-lead-ico'),
          ),
        ])}
        ${group([navRow('bg', 'Profile Background'), navRow('logout', 'Logout')])}
      </div>`;

    body.querySelector('[data-row="edit"]')?.addEventListener('click', () => host.game.editProfile());
    body.querySelector('[data-row="code"]')?.addEventListener('click', () => host.open(avatarCodeScreen(photo)));
    body.querySelector('[data-row="camera"]')?.addEventListener('click', () => void tell(NOT_OFFERED));
    body.querySelector('[data-row="bg"]')?.addEventListener('click', () =>
      host.open(
        pictureScreen(() => {
          host.game.refreshPhoto();
        }),
      ),
    );
    body.querySelector('[data-row="logout"]')?.addEventListener('click', () => {
      void ask(brandCopy(host, 'Do you want to log out \nof LINE PLAY?'), 'OK', 'CANCEL').then((ok) => {
        if (!ok) return;
        host.close();
        host.game.logout();
      });
    });
  },
};

/** Settings > Profile > Avatar Code (`NaRecommandCodeCopyLayer`, `settings_profile_code_cell01.plist`). */
const avatarCodeScreen = (photo: string | null): Screen => ({
  title: 'AVATAR CODE',
  look: 'lp-theme-settings',
  async draw(body) {
    const code = await avatarCode();
    body.innerHTML = `
      <div class="lp-set-card lp-set-code-card">
        <div class="lp-set-code-ava">${face(photo)}</div>
        <p class="lp-set-code-sub">Unique Avatar Code</p>
        <p class="lp-set-code-val">${esc(code || '-')}</p>
        <button class="lp-set-copy-btn" type="button" ${code ? '' : 'disabled'}>COPY CODE</button>
      </div>`;
    body.querySelector<HTMLButtonElement>('.lp-set-copy-btn')?.addEventListener('click', async () => {
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        toast('Copied!');
      } catch {
        await tell(code);
      }
    });
  },
});

interface MoneyScreenOpts {
  title: string;
  icon: string;
  heading: string;
  chargedLabel?: string;
  bonusLabel?: string;
  note?: string;
  load: () => Promise<{ total: number; charged?: number; bonus?: number }>;
}

/** Shared currency / Fairy Dust / Lifetime VIP Exp detail screen (`NaMyMoneyCommonCell` 0x1924cc8, `settings_charged_cell01.plist`). */
const myMoneyScreen = (opts: MoneyScreenOpts): Screen => ({
  title: opts.title,
  look: 'lp-theme-settings',
  async draw(body) {
    const d = await opts.load();
    body.innerHTML = `
      <div class="lp-set-list">
        <section class="lp-set-card lp-set-money-card">
          <div class="lp-set-money-head">
            ${art(`${UI}${opts.icon}.png`, 'lp-set-money-ico')}
            <div class="lp-set-money-title">
              <span>${esc(opts.heading)}</span>
              <strong>${d.total.toLocaleString()}</strong>
            </div>
          </div>
          ${
            opts.chargedLabel && opts.bonusLabel
              ? `<div class="lp-set-money-rows">
                   <div class="lp-set-money-line">
                     ${art(`${UI}settings_my_gems_bullet.png`, 'lp-set-bullet')}
                     <span>${esc(opts.chargedLabel)}</span>
                     <b>${(d.charged ?? 0).toLocaleString()}</b>
                   </div>
                   <div class="lp-set-money-line">
                     ${art(`${UI}settings_my_gems_bullet.png`, 'lp-set-bullet')}
                     <span>${esc(opts.bonusLabel)}</span>
                     <b>${(d.bonus ?? 0).toLocaleString()}</b>
                   </div>
                 </div>`
              : ''
          }
          ${opts.note ? `<p class="lp-set-money-note">${esc(opts.note).replace(/\n/g, '<br />')}</p>` : ''}
        </section>
      </div>`;
  },
});

/** Settings > My Items (`NaMyInventoryLayerSe`, `settings_inventory_cell01..02.plist`). */
const myItemsScreen: Screen = {
  title: 'MY ITEMS',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const raw = await settled(inventoryCounts(), {});
    let fashion = raw.fashionCount;
    let interior = raw.interiorCount;
    if (fashion === undefined || interior === undefined) {
      const [closet, roomInv] = await Promise.all([
        settled(fetchClosetItems(), { inventoryList: [], basicFaceList: [] }),
        settled(fetchInteriorInventory(), []),
      ]);
      fashion = closet.inventoryList.length;
      interior = roomInv.length;
    }
    const total = raw.totalCount ?? fashion + interior;
    const maxCount = raw.maxCount && raw.maxCount > 0 ? raw.maxCount : 5000;

    body.innerHTML = `
      <div class="lp-set-list">
        <section class="lp-set-card lp-set-money-card">
          <div class="lp-set-money-head">
            ${art(`${UI}settings_my_inventory_icon1.png`, 'lp-set-money-ico')}
            <div class="lp-set-money-title">
              <span>Total No. of Items</span>
              <strong>${total.toLocaleString()} <small>/ ${maxCount.toLocaleString()}</small></strong>
            </div>
          </div>
          <div class="lp-set-money-rows">
            <div class="lp-set-money-line">
              ${art(`${UI}settings_my_gems_bullet.png`, 'lp-set-bullet')}
              <span>Fashion Items</span>
              <b>${fashion.toLocaleString()}</b>
            </div>
            <div class="lp-set-money-line">
              ${art(`${UI}settings_my_gems_bullet.png`, 'lp-set-bullet')}
              <span>Interior Items</span>
              <b>${interior.toLocaleString()}</b>
            </div>
          </div>
        </section>
        <section class="lp-set-card lp-set-manage-card">
          <div class="lp-set-manage-head">
            ${art(`${UI}settings_my_inventory_icon2.png`, 'lp-set-manage-ico')}
            <h3>Manage Your Items</h3>
          </div>
          <p class="lp-set-money-note">You can own up to ${maxCount.toLocaleString()} fashion and interior items in all. You can still purchase Gacha items even if you've already reached the maximum number of items you can own.</p>
          <div class="lp-set-btn-stack">
            <button class="lp-set-action-btn is-red" type="button" data-act="fashion">Recycle Fashion Items</button>
            <button class="lp-set-action-btn is-orange" type="button" data-act="interior">Recycle Interior Items</button>
          </div>
        </section>
      </div>`;

    body.querySelector('[data-act="fashion"]')?.addEventListener('click', () =>
      host.open(sellScreen('closet', () => undefined)),
    );
    body.querySelector('[data-act="interior"]')?.addEventListener('click', () =>
      host.open(sellScreen('interior', () => undefined)),
    );
  },
};

/** Settings > My Tickets (`NaMyVoucherLayerSe`, `settings_faceshopticket_cell01..03.plist`). */
const myTicketsScreen: Screen = {
  title: 'MY TICKETS',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const [count, list] = await Promise.all([settled(faceTickets(), 0), settled(faceTicketList(), [])]);
    body.innerHTML = `
      <div class="lp-set-list">
        <section class="lp-set-card lp-set-money-card">
          <div class="lp-set-money-head">
            ${art(`${UI}settings_my_faceticket_icon1.png`, 'lp-set-money-ico')}
            <div class="lp-set-money-title">
              <span>My Tickets</span>
              <strong>${count.toLocaleString()}</strong>
            </div>
          </div>
          ${
            list.length > 0
              ? `<div class="lp-set-money-rows">${list
                  .map(
                    (t) =>
                      `<div class="lp-set-money-line"><span>${esc(t.voucherName || 'Face Shop Ticket')}</span><b>${esc(t.expireDate || '')}</b></div>`,
                  )
                  .join('')}</div>`
              : ''
          }
          <div class="lp-set-btn-stack">
            <button class="lp-set-action-btn is-orange" type="button" data-act="faceshop">Go to Face Shop</button>
            <button class="lp-set-action-btn is-red" type="button" data-act="buy">Buy Face Shop tickets</button>
          </div>
        </section>
      </div>`;

    body.querySelector('[data-act="faceshop"]')?.addEventListener('click', () => {
      host.close();
      host.game.studio('faceshop');
    });
    body.querySelector('[data-act="buy"]')?.addEventListener('click', () => {
      void openTicketShop(() => {
        host.game.refreshBalances();
        host.show();
      });
    });
  },
};

/** Settings > Privacy (`NaSettingPrivacyLayer::SettingData` 0x195d274). */
const privacySettingsScreen = (cfg: Settings): Screen => ({
  title: 'PRIVACY',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const latest = await settled(loadSettings(), cfg);
    Object.assign(cfg.privacyConfig, latest.privacyConfig);
    if (latest.countryName !== undefined) cfg.countryName = latest.countryName;

    const render = () => {
      const p = cfg.privacyConfig;
      const allowFriends = p.friendApplyYn === true;
      body.innerHTML = `
        <div class="lp-set-list">
          ${group([switchRow('searchYn', 'Allow Search', p.searchYn === true)])}
          ${group([
            switchRow('friendApplyYn', 'Allow Friend Requests', allowFriends),
            switchRow('notOnlyLineYn', '  - Allow Non-LINE friends', p.notOnlyLineYn === true, !allowFriends, true),
          ])}
          ${group([switchRow('friendNotOnlyVisit', 'Allow everyone to visit', p.friendNotOnlyVisit === true)])}
          ${group([navRow('diary', 'Diary'), navRow('global', 'Global')])}
        </div>`;

      body.querySelector('[data-row="diary"]')?.addEventListener('click', () => host.open(diaryPrivacyScreen(cfg)));
      body.querySelector('[data-row="global"]')?.addEventListener('click', () => host.open(globalPrivacyScreen(cfg)));
      body.querySelectorAll<HTMLInputElement>('input.lp-switch').forEach((box) => {
        box.addEventListener('change', async () => {
          const prev = { ...cfg.privacyConfig };
          cfg.privacyConfig[box.name] = box.checked;
          if (box.name === 'friendApplyYn' && !box.checked) {
            cfg.privacyConfig.notOnlyLineYn = false;
          }
          render();
          try {
            await saveSetting('privacy', buildPrivacyPayload(cfg.privacyConfig));
          } catch (err) {
            cfg.privacyConfig = prev;
            render();
            await tell(errorText(err));
          }
        });
      });
    };
    render();
  },
});

/** Settings > Privacy > Diary (`NaSettingDiaryNotiLayer::SettingData` 0x195a9b0). */
const diaryPrivacyScreen = (cfg: Settings): Screen => ({
  title: 'Diary',
  look: 'lp-theme-settings',
  draw(body) {
    const render = () => {
      const p = cfg.privacyConfig;
      body.innerHTML = `
        <div class="lp-set-list">
          ${group([switchRow('myDiaryScrapYn', 'Allow your posts to be shared', p.myDiaryScrapYn === true)])}
          ${group([
            staticRow('Diary Entry Notifications', '', 'lp-set-subhead'),
            switchRow('frndDiaryRcvYn', '  - Posts from Friends', p.frndDiaryRcvYn === true, false, true),
            switchRow('brndDiaryRcvYn', '  - Posts from Official Avatars', p.brndDiaryRcvYn === true, false, true),
            switchRow('myDiaryNotiYn', '  - When You Post', p.myDiaryNotiYn === true, false, true),
          ])}
          <p class="lp-set-footnote">※ If you set notifications for new posts from official avatars to ON, you will receive notifications when any official avatars you are friends with update their diaries with a new post.</p>
        </div>`;

      body.querySelectorAll<HTMLInputElement>('input.lp-switch').forEach((box) => {
        box.addEventListener('change', async () => {
          const prev = { ...cfg.privacyConfig };
          cfg.privacyConfig[box.name] = box.checked;
          try {
            await saveSetting('privacy', buildPrivacyPayload(cfg.privacyConfig));
          } catch (err) {
            cfg.privacyConfig = prev;
            render();
            await tell(errorText(err));
          }
        });
      });
    };
    render();
  },
});

/** Settings > Privacy > Global (`NaSettingGlobalLayer::SettingData` 0x19656dc). */
const globalPrivacyScreen = (cfg: Settings): Screen => ({
  title: 'Global',
  look: 'lp-theme-settings',
  draw(body) {
    const render = () => {
      const p = cfg.privacyConfig;
      body.innerHTML = `
        <div class="lp-set-list">
          ${group([
            staticRow('Region', `<span class="lp-set-cyan">${esc(cfg.countryName || '-')}</span>`),
            switchRow('globalSearchYn', 'Search Others Globally', p.globalSearchYn === true),
            switchRow('myGlobalSearchYn', 'Display on Global Search', p.myGlobalSearchYn === true),
            switchRow('globalVisitYn', 'Visit Others Globally', p.globalVisitYn === true),
            switchRow('myGlobalVisitYn', 'Allow Random Global Visits', p.myGlobalVisitYn === true),
          ])}
        </div>`;

      body.querySelectorAll<HTMLInputElement>('input.lp-switch').forEach((box) => {
        box.addEventListener('change', async () => {
          const prev = { ...cfg.privacyConfig };
          cfg.privacyConfig[box.name] = box.checked;
          try {
            await saveSetting('privacy', buildPrivacyPayload(cfg.privacyConfig));
          } catch (err) {
            cfg.privacyConfig = prev;
            render();
            await tell(errorText(err));
          }
        });
      });
    };
    render();
  },
});

/** Settings > Manage Friends (`NaSettingFriendManageLayer::SettingData` 0x195a3b8). */
const manageFriendsScreen: Screen = {
  title: 'MANAGE FRIENDS',
  look: 'lp-theme-settings',
  draw(body, host) {
    body.innerHTML = `
      <div class="lp-set-list">
        ${group([navRow('blocked', 'Blocked Avatars'), navRow('pending', 'Pending')])}
      </div>`;
    body.querySelector('[data-row="blocked"]')?.addEventListener('click', () =>
      host.open(friendManageListScreen(true)),
    );
    body.querySelector('[data-row="pending"]')?.addEventListener('click', () =>
      host.open(friendManageListScreen(false)),
    );
  },
};

/** Settings > Manage Friends > Blocked Avatars / Pending (`NaFriendBlockedAvatar`, `settings_friends_cell01.plist`). */
const friendManageListScreen = (blocked: boolean): Screen => ({
  title: blocked ? 'BLOCKED AVATAR' : 'Pending',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const sync = await fetchFriendsSync();
    const rows: BuddyEntry[] = sync.buddyList.filter((b) =>
      blocked ? b.status === REL_BLOCKED || b.friendStatus === REL_BLOCKED : b.status === 2 || b.friendStatus === 2,
    );

    if (rows.length === 0) {
      body.innerHTML = `<div class="lp-set-empty">${blocked ? 'No blocked avatars' : 'No friends waiting'}</div>`;
      return;
    }

    body.innerHTML = `
      <div class="lp-set-list">
        <div class="lp-set-group">
          ${rows
            .map((b) => {
              const aid = b.avatarNo || b.buddyAvatarNo || '';
              const photo = resolveProfilePhotoUrl(b.obsProfileImagePath, b.profileImageUrl);
              return `
                <div class="lp-set-friend-row">
                  <button class="lp-set-friend-info" type="button" data-aid="${esc(aid)}">
                    ${face(photo)}
                    <span>${esc(b.avatarName || 'Avatar')}</span>
                  </button>
                  <button class="lp-set-friend-btn ${blocked ? 'is-unblock' : 'is-add'}" type="button" data-act="${esc(aid)}">${blocked ? 'Unblock' : 'ADD'}</button>
                </div>`;
            })
            .join('')}
        </div>
      </div>`;

    body.querySelectorAll<HTMLElement>('[data-aid]').forEach((el) => {
      el.addEventListener('click', () => {
        if (el.dataset.aid) host.game.profile(el.dataset.aid);
      });
    });
    body.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((btn) => {
      btn.addEventListener(
        'click',
        guard(async () => {
          const aid = btn.dataset.act ?? '';
          if (!aid) return;
          btn.disabled = true;
          if (blocked) await unblockFriend(aid);
          else await acceptFriend(aid);
          host.game.refreshBadges();
          host.show();
        }),
      );
    });
  },
});

/** Settings > Notifications (`NaSettingNotiLayer::SettingData` 0x195ec2c). */
const notificationsSettingsScreen = (cfg: Settings): Screen => ({
  title: 'NOTIFICATIONS',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const latest = await settled(loadSettings(), cfg);
    Object.assign(cfg.notiConfig, latest.notiConfig);

    const render = () => {
      const n = cfg.notiConfig;
      const offMaster = n.pushNotiYn === true;
      const onMaster = n.onlineNotiYn === true;
      body.innerHTML = `
        <div class="lp-set-list">
          ${group([
            switchRow('pushNotiYn', 'Notifications (App off)', offMaster),
            ...OFFLINE_NOTI_CHILDREN.map(([key, label]) =>
              switchRow(key, label, n[key] === true, !offMaster, true),
            ),
          ])}
          ${group([
            switchRow('onlineNotiYn', 'Notifications (App on)', onMaster),
            ...ONLINE_NOTI_CHILDREN.map(([key, label]) =>
              switchRow(key, label, n[key] === true, !onMaster, true),
            ),
          ])}
        </div>`;

      body.querySelectorAll<HTMLInputElement>('input.lp-switch').forEach((box) => {
        box.addEventListener('change', async () => {
          const prev = { ...cfg.notiConfig };
          cfg.notiConfig = syncNotiSwitchGroup(cfg.notiConfig, box.name, box.checked);
          render();
          try {
            await saveSetting('notification', buildNotificationPayload(cfg.notiConfig, host.game.aid()));
          } catch (err) {
            cfg.notiConfig = prev;
            render();
            await tell(errorText(err));
          }
        });
      });
    };
    render();
  },
});

/** Settings > Do Not Disturb Mode (`NaSettingDoNotDisturbLayer::SettingData` 0x195b558). */
const doNotDisturbScreen = (cfg: Settings): Screen => ({
  title: 'Do Not Disturb Mode',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const latest = await settled(loadSettings(), cfg);
    Object.assign(cfg.notiConfig, latest.notiConfig);

    const save = async (prev: Record<string, boolean | string>) => {
      try {
        await saveSetting('notification', buildNotificationPayload(cfg.notiConfig, host.game.aid()));
      } catch (err) {
        cfg.notiConfig = prev;
        render();
        await tell(errorText(err));
      }
    };

    const toInputTime = (hhmm: string): string => {
      const c = normalizeDndTime(hhmm);
      return `${c.slice(0, 2)}:${c.slice(2, 4)}`;
    };

    const render = () => {
      const enabled = cfg.notiConfig.doNotDisturbYn === true;
      const start = normalizeDndTime(String(cfg.notiConfig.doNotDisturbStart ?? '0000'));
      const end = normalizeDndTime(String(cfg.notiConfig.doNotDisturbEnd ?? '0000'));

      body.innerHTML = `
        <div class="lp-set-list">
          ${group([switchRow('doNotDisturbYn', 'Do Not Disturb Mode Settings', enabled)])}
          ${
            enabled
              ? group([
                  `<label class="lp-set-row lp-set-time-row"><span class="lp-set-label">Start time</span><span class="lp-set-right"><span class="lp-set-time-val">${esc(formatDndTime(start))}</span><input class="lp-set-time-input" type="time" name="doNotDisturbStart" value="${esc(toInputTime(start))}" aria-label="Start time" /></span></label>`,
                  `<label class="lp-set-row lp-set-time-row"><span class="lp-set-label">Finish time</span><span class="lp-set-right"><span class="lp-set-time-val">${esc(formatDndTime(end))}</span><input class="lp-set-time-input" type="time" name="doNotDisturbEnd" value="${esc(toInputTime(end))}" aria-label="Finish time" /></span></label>`,
                ])
              : ''
          }
        </div>`;

      const toggle = body.querySelector<HTMLInputElement>('input[name="doNotDisturbYn"]');
      toggle?.addEventListener('change', () => {
        const prev = { ...cfg.notiConfig };
        cfg.notiConfig.doNotDisturbYn = toggle.checked;
        render();
        void save(prev);
      });

      body.querySelectorAll<HTMLInputElement>('input.lp-set-time-input').forEach((inp) => {
        inp.addEventListener('change', () => {
          const prev = { ...cfg.notiConfig };
          cfg.notiConfig[inp.name] = normalizeDndTime(inp.value);
          render();
          void save(prev);
        });
      });
    };
    render();
  },
});

const LANGUAGES = ['English', '日本語', '한국어', '繁體中文', 'ภาษาไทย'] as const;

/** Settings > Language Settings (`NaSettingLanguageLayer`, selected color rgb(40,186,183)). */
const languageSettingsScreen: Screen = {
  title: 'LANGUAGE',
  look: 'lp-theme-settings',
  draw(body) {
    body.innerHTML = `
      <div class="lp-set-list">
        ${group(
          LANGUAGES.map(
            (lang, i) =>
              `<button class="lp-set-row${i === 0 ? ' is-selected-lang' : ''}" type="button" data-lang="${i}"><span class="lp-set-label">${esc(lang)}</span></button>`,
          ),
        )}
      </div>`;
    body.querySelectorAll<HTMLElement>('[data-lang]').forEach((el) => {
      el.addEventListener('click', () => {
        if (el.dataset.lang !== '0') void tell(NOT_OFFERED);
      });
    });
  },
};

/** Settings > Keyboard (`NaSettingKeyboardLayer::SettingData` 0x19597f4). */
const keyboardSettingsScreen: Screen = {
  title: 'KEYBOARD',
  look: 'lp-theme-settings',
  draw(body) {
    body.innerHTML = `
      <div class="lp-set-list">
        ${group([switchRow('enterToSend', 'Select Done to send', isEnterToSendEnabled())])}
      </div>`;
    const box = body.querySelector<HTMLInputElement>('input[name="enterToSend"]');
    box?.addEventListener('change', () => setEnterToSendEnabled(box.checked));
  },
};

/** Settings > About (`NaSettingAboutLayer::SettingData` 0x196608c). */
const aboutSettingsScreen = (brand: string): Screen => ({
  title: `ABOUT ${brand.toUpperCase()}`,
  look: 'lp-theme-settings',
  draw(body) {
    body.innerHTML = `
      <div class="lp-set-list">
        ${group([
          staticRow('Current Version', '<span class="lp-set-cyan">10.1.0</span>'),
          staticRow('Latest Version', '<span class="lp-set-cyan">10.1.0</span>'),
          navRow('license', 'Display License'),
        ])}
      </div>`;
    body.querySelector('[data-row="license"]')?.addEventListener('click', () => {
      void tell('Strawberry browser client (GPLv3).\nClean-room preservation client.');
    });
  },
});

/** Settings > Manage Storage (`NaSettingCleanLayer`, `settings_12manageStorage.plist` & `settings_12manageStorage_layer.plist`). */
const manageStorageScreen: Screen = {
  title: 'MANAGE STORAGE',
  look: 'lp-theme-settings',
  draw(body, host) {
    const brand = host.game.brandName();
    const bullets = [
      'By optimizing, you can preserve the amount of free memory space you have.',
      `Optimization may remove errors in ${brand} or games.`,
      `We recommend optimizing periodically to ensure the best ${brand} experience.`,
      'After optimization, Shop and Room images may take a little time to load.',
    ];
    body.innerHTML = `
      <div class="lp-set-storage">
        <p class="lp-set-storage-lead">All data except downloaded data will be deleted when installing. This may take a few minutes.</p>
        <button class="lp-set-optimize-btn" type="button" data-optimize>OPTIMIZE</button>
        <hr class="lp-set-divider" />
        <ul class="lp-set-storage-tips">
          ${bullets.map((line) => `<li>${art(`${UI}common_bullet_gray.png`, 'lp-set-tip-dot')}<span>${esc(line)}</span></li>`).join('')}
        </ul>
        <div class="lp-set-storage-busy" hidden>
          ${art(`${UI}loading_deco_s.png`, 'lp-set-spinner')}
          <p>Deleting</p>
        </div>
      </div>`;

    const btn = body.querySelector<HTMLButtonElement>('[data-optimize]')!;
    const busy = body.querySelector<HTMLElement>('.lp-set-storage-busy')!;
    btn.addEventListener('click', async () => {
      soundEngine.playSfx('click');
      btn.disabled = true;
      busy.hidden = false;
      try {
        await clearAssetCache();
      } finally {
        busy.hidden = true;
        btn.disabled = false;
      }
      toast('Completed.');
    });
  },
};

/**
 * Settings > Delete Avatar (`NaSettingProfileDeleteAvataPopupLayer`, `settings_profile05_deleteavatar_popup.plist`).
 * Fetches a 4-digit deletion code from Cherry (`GET /v4/avatar/<aid>/removeCode`), verifies exact entry
 * (string 8023 on mismatch), confirms permanently (string 15575), calls `POST /v4/r/avatar/<aid>/<key>/<code>`,
 * then invokes `gone()` to clear the session and return to sign-in.
 */
export const deleteAvatarPopupScreen = (gone: () => void): Screen => ({
  title: 'DELETE AVATAR',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const aid = host.game.aid();
    const { key, code } = await removeCode(aid);
    body.innerHTML = `
      <form class="lp-set-delete" novalidate>
        <p class="lp-set-del-warn">All information such as Gems, Cash, items, friend lists, chat history, game history, Circle points, etc. will be deleted.</p>
        <div class="lp-set-del-codebox" aria-label="Deletion code">${esc(String(code))}</div>
        <hr class="lp-set-divider" />
        <div class="lp-set-del-input-wrap">
          <input class="lp-set-del-input" name="code" type="text" inputmode="numeric" autocomplete="off" maxlength="6" aria-label="Deletion code" />
          <button class="lp-set-del-clear" type="button" aria-label="Clear" hidden>${art(`${UI}common_btn_x_01.png`)}</button>
        </div>
        <p class="lp-set-del-hint">To delete your avatar,<br />please enter the deletion code.</p>
        <button class="lp-set-del-submit" type="submit">Delete Avatar</button>
      </form>`;

    const form = body.querySelector<HTMLFormElement>('form')!;
    const input = form.querySelector<HTMLInputElement>('input[name="code"]')!;
    const clearBtn = form.querySelector<HTMLButtonElement>('.lp-set-del-clear')!;
    const submitBtn = form.querySelector<HTMLButtonElement>('.lp-set-del-submit')!;

    const syncClear = () => {
      clearBtn.hidden = input.value.length === 0;
    };
    input.addEventListener('input', syncClear);
    clearBtn.addEventListener('click', () => {
      input.value = '';
      syncClear();
      input.focus();
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void (async () => {
        const typed = input.value.trim();
        if (typed !== String(code)) {
          await tell('Please enter the exact deletion code.');
          input.focus();
          return;
        }
        const ok = await ask(
          'My avatar will be permanently \ndeleted and cannot be retrieved.\nAre you sure to continue?',
          'OK',
          'CANCEL',
        );
        if (!ok) return;
        submitBtn.disabled = true;
        try {
          await removeAvatar(aid, key, typed);
          gone();
        } catch (err) {
          submitBtn.disabled = false;
          await tell(errorText(err));
          host.show();
        }
      })();
    });
  },
});
