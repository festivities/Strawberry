/** The Profile tab of a Diary [S] `NaDiaryMainView::InitTableViewData` 0x1e5bae8, case 3: pictures, buttons, who it is, wish list. */
import { loadAbout, pinList, profileShots, setPin, shotUrl, wishList, type ProfileShot } from '../../net/gameApi';
import { REL_FRIENDS, type AvatarProfile } from '../../net/socialApi';
import { art, attempt, esc, icon } from '../dom';
import { RING, uiArt } from './diary';
import { guestWriteScreen } from './guestbook';
import type { ScreenHost } from './host';
import { hearts } from './menu';
import { photo, photoScreen } from './photo';
import { wishScreen } from './profile';
import { giftShop, itemArt } from './shop';

type Button = 'edit' | 'heartsender' | 'pin' | 'pinned' | 'chat' | 'guestbook';
const LABELS: Record<Button, string> = { edit: 'Edit Profile', heartsender: 'Received Hearts', pin: 'Pin !', pinned: 'Pinned !', chat: 'Chat', guestbook: 'Guestbook' };

/** [S] `NaDiaryProfileMenuCell::SetOwnerType` 0x1e846e4. */
export const profileButtons = (own: boolean, friend: boolean, pinned: boolean): Button[] =>
  own ? ['edit', 'heartsender'] : [friend ? 'chat' : pinned ? 'pinned' : 'pin', 'guestbook'];

export async function profileTab(page: HTMLElement, host: ScreenHost, aid: string, player: AvatarProfile): Promise<void> {
  const own = aid === host.game.aid();
  page.innerHTML = RING;
  await attempt(async () => {
    const [about, shots, pins, wishes] = await Promise.all([
      loadAbout(aid),
      profileShots(aid).catch((): ProfileShot[] => []),
      own ? [] : pinList().catch(() => []),
      wishList(aid).catch(() => []),
    ]);
    // Fields marked private come empty from the server.
    const rows = [
      ['location', 'Location', about.location],
      ['gender', 'Gender', about.sex],
      ['birthday', 'Birthday', about.birthDay],
      ['blood', 'Blood Type', about.bloodType],
      ['occupation', 'Occupation', about.job],
    ].filter((r) => r[2]);
    const thumbs = shots.slice(0, 6);
    let at = Math.max(0, thumbs.findIndex((s) => s.mainImage));
    page.innerHTML = `
      <div class="lp-dp">
        <button class="lp-dp-big" type="button" data-act="big" aria-label="Photo"></button>
        <div class="lp-dp-thumbs">${Array.from({ length: 6 }, (_, i) => (thumbs[i] ? `<button type="button" data-act="thumb" data-i="${i}" aria-label="Photo ${i + 1}">${art(photo(shotUrl(thumbs[i], 150)))}</button>` : `<span>${uiArt('diary_profile_default_small')}</span>`)).join('')}</div>
        <div class="lp-dp-buttons">${profileButtons(own, player.friendStatus === REL_FRIENDS, pins.some((p) => p.avatarNo === aid))
          .map((id) => `<button type="button" data-act="${id}" ${id === 'pinned' ? 'disabled' : ''}>${uiArt(`diary_profile_btn_${id}`)}${LABELS[id]}</button>`)
          .join('')}</div>
        <div class="lp-dp-info"><h3>${esc(player.name)}</h3>${player.intro ? `<p>${esc(player.intro)}</p>` : ''}${rows
          .map(([key, label, value]) => `<div title="${label}">${icon(`diary_profile_icon_${key}`)}<span>${esc(value)}</span></div>`)
          .join('')}</div>
        ${
          own || wishes.some((w) => w.selling) // another player's list shows while something on it is on sale [S] `NaWishListCell::setMode` 0x1d645a4
            ? `<section class="lp-dp-wishes"><header><h3>WISH LIST</h3>${own ? '<button type="button" data-act="wishes">Edit</button>' : ''}</header>${
                wishes.length
                  ? `<div>${wishes.map((w) => `<figure><span>${itemArt(w.itemCode, host.game.cdnHost())}${w.selling ? '' : uiArt('diary_wishlist_img_soldout')}</span>${own || !w.selling ? '' : `<button type="button" data-act="gift">${uiArt('diary_wishlist_icon_gift')}Gift</button>`}</figure>`).join('')}</div>`
                  : `<p>${uiArt('diary_wishlist_noimg')}Try creating a wishlist.</p>`
              }</section>`
            : ''
        }
      </div>`;
    const big = page.querySelector<HTMLButtonElement>('.lp-dp-big')!;
    const show = () => {
      const s = thumbs[at];
      big.disabled = !s || s.blind;
      big.innerHTML = !s
        ? uiArt('diary_profile_default')
        : s.blind
          ? '<span>This picture has been hidden as it is in violation of the Terms of Use.</span>'
          : art(photo(shotUrl(s, 640)), 'lp-dp-shot'); // its Heart and count stay hidden in the original [S] `SetImage` 0x1d70b14
      page.querySelectorAll('[data-act="thumb"]').forEach((b, i) => b.setAttribute('aria-pressed', String(i === at)));
    };
    show();
    page.onclick = async (e) => {
      const btn = (e.target as Element).closest<HTMLButtonElement>('[data-act]');
      switch (btn?.dataset.act) {
        case 'thumb':
          at = Number(btn.dataset.i);
          return show();
        case 'big':
          return host.open(photoScreen(thumbs[at].imageUrl));
        case 'edit':
          return host.game.editProfile();
        case 'heartsender':
          return host.open(hearts);
        case 'chat':
          return host.game.chatWith(aid);
        case 'guestbook':
          return host.open(guestWriteScreen(aid));
        case 'wishes':
          return host.open(wishScreen(aid, player.name));
        case 'gift':
          return host.open(giftShop);
        case 'pin':
          if (!(await attempt(() => setPin(aid, true)))) return;
          btn.disabled = true;
          btn.dataset.act = 'pinned';
          btn.innerHTML = `${uiArt('diary_profile_btn_pinned')}${LABELS.pinned}`;
      }
    };
  });
}
