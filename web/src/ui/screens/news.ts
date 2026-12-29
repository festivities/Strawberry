import { soundEngine } from '../../audio/soundEngine';
import { EffectSet } from '../../avatar/effects';
import { AssetCache } from '../../net/cache';
import { alertsRead, bannerSeen, bestPosts, guestbookGone, likeEntry, loadNews, newsRead, type NewsEntry } from '../../net/gameApi';
import { acceptFriend, sendHeart } from '../../net/socialApi';
import { art, badge, errorText, esc, face, tell } from '../dom';
import { circleInfo } from './circle';
import { diaryScreen, emptyList, onEnd, openEntry, pickSticker, RING, uiArt, when } from './diary';
import type { Screen, ScreenHost } from './host';
import { markCut, shareCard } from './shareCard';

const UI = '/ui_assets/UIImage_hd/';
const ui = (name: string, cls = ''): string => art(`${UI}${name}.png`, cls);
const picture = (path: string): string => (/^https?:/.test(path) ? path : `/${path.replace(/^\//, '')}`);

/** The lines of the Bell list by type (strings 4019, 6005 to 6056, 5243 to 5323); a type without one is not shown. */
const LINES: Record<string, (n: NewsEntry) => string> = {
  FRIEND_ACCEPT: () => 'Approved the friend request.',
  FRIEND_RECEIVE: (n) => `${n.data.name} sent you a Friend Request.`,
  HEART_RECEIVE: () => 'Sent a heart.',
  POSTBOX_RECEIVE: () => 'Gift sent.',
  POSTBOX_OPEN: () => 'Received the gift.',
  DIARY_COMMENT_SAVE: () => 'Left a comment on your Diary.',
  DIARY_STICKER_SAVE: () => 'Left a sticker on your Diary.',
  DIARY_SCRAP: () => 'Your post has been shared.',
  GUESTBOOK_WRITE_SAVE: () => 'Left a message in your Guestbook.',
  GUESTBOOK_COMMENT_SAVE: () => 'Commented on your guestbook message.',
  ROOM_INVITE_RECEIVE: () => 'Invited to room party.',
  SQUARE_INVITE_RECEIVE: () => 'Invited to square.',
  PET_SOMEONE_TOUCHED: (n) => `Petted ${n.data.petName}.`,
  PET_HEART_RECEIVE: (n) => `${n.data.petName} was given a Heart.`,
  CIRCLE_APPLY_JOIN: (n) => `Sent request to ${n.data.circleName}.`,
  CIRCLE_INVITE_AVATAR: (n) => `You've been invited to ${n.data.circleName}.`,
  CIRCLE_MEMBER_JOIN: () => "You're now a member of this Circle!",
  CIRCLE_CHANGE_MASTER: () => 'You are now the new Circle leader.',
  CIRCLE_ACCEPT_INVITATION: () => 'Circle invitation accepted.',
};

/** One banner, then up to three posts, and so on [S] `ResNewsPlayWithTimeStamp` 0x1be8478. */
export function feedOrder<T extends { type: string }>(list: readonly T[]): T[] {
  const banners = list.filter((n) => n.type === 'BANNERS');
  const posts = list.filter((n) => n.type === 'DIARY_WRITE_SAVE');
  const out: T[] = [];
  while (banners.length || posts.length) out.push(...banners.splice(0, 1), ...posts.splice(0, 3));
  return out;
}

const isPost = (n: NewsEntry): boolean => n.type === 'DIARY_WRITE_SAVE' || n.data.linkType === 'goSomewhere(diaryDetail)';
/** Whose entry it is, and which: a hot post names them elsewhere than a friend's post. */
const entryOf = (n: NewsEntry): { aid: string; no: string } =>
  n.type === 'BANNERS' ? { aid: n.data.link ?? '', no: n.refId } : { aid: n.data.avatarId ?? '', no: n.data.giftBoxId ?? '' };

/** The news say nothing about the own stickers, so the original keeps them on the device, too. */
const likeKey = (me: string, n: NewsEntry): string => `strawberry.like:${me}:${entryOf(n).aid}:${entryOf(n).no}`;
const liked = (key: string): number => {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
};

const head = (n: NewsEntry, name: string, photo: string, under: string): string => `
  <header>
    <button class="lp-nw-ava" type="button" data-act="who" aria-label="${esc(name)}">${face(photo && picture(photo))}</button>
    <b>${badge(n.data.badgeIcon)}${esc(name)}</b>${under}
  </header>`;

const likeFace = (given: number): string => (given ? ui(`diary_deco_photoalbum_sticker_0${given}`, 'lp-nw-mine') : `${ui('btn_list_like01')}<span>Like</span>`);

/** `NewsCell_diary.plist`, `NewsCell_diary_hotpost.plist` and `NewsCell_diary_share.plist`; texts are cut after 4 lines [S] `SetAvatarUI` 0x21e51f0. */
function postCell(n: NewsEntry, i: number, me: string, best = false): string {
  const d = n.data;
  const hot = n.type === 'BANNERS';
  const image = hot ? d.image : d.imageLocationType !== 'none' ? d.imageUrl : '';
  const text = (hot ? d.description : d.message) ?? '';
  const mine = liked(likeKey(me, n));
  const words = text ? `<p>${esc(text)}</p>` : '';
  const original =
    d.imageTypeKind === 'scrp_post' &&
    shareCard({
      diaryNo: '',
      avatarId: '',
      avatarName: d.scrapAvatarName ?? '',
      obsProfileImagePath: d.scrapAvatarObsProfileImageUrl ?? '',
      profileImageUrl: d.scrapAvatarProfileImageUrl,
      diaryDate: d.scrapAvatarDiaryDate ?? '',
      content: d.scrapAvatarContent ?? '',
      imageUrl: d.scrapAvatarImageUrl ?? '',
      imageLocationType: d.scrapAvatarImageLocationType ?? 'none',
      status: d.scrapAvatarStatus === '0' ? 0 : 1,
    });
  return `
    <article class="lp-nw-post${hot ? ' is-hot' : ''}" data-i="${i}">
      ${head(n, (hot ? d.categoryTypeNm : d.name) ?? '', (hot ? d.icnImage : d.obsProfileImagePath) ?? '', best ? '' : hot ? `<button class="lp-nw-best" type="button" data-act="best">${ui('news_flag_hotpost_icon')}Today's Best${ui('news_flag_hotpost_arrow')}</button>` : `<time>${esc(when(n.regDate))}</time>`)}
      ${
        original
          ? `<div class="lp-nw-open" data-act="open">${words}${original}</div>`
          : `<button class="lp-nw-open" type="button" data-act="open" aria-label="Diary">${image ? art(picture(image), 'lp-nw-photo', `${UI}diary_photo_default.png`) : ''}${words}</button>`
      }
      <footer><button type="button" data-act="like" aria-pressed="${mine > 0}" aria-label="Like">${likeFace(mine)}</button></footer>
    </article>`;
}

/** `02:00 pm, Dec 5` [S] `TimeByCountryMonthDateHour` 0x2b2ca08. */
const at = (ms: number): string => {
  const d = new Date(ms);
  const two = (v: number) => String(v).padStart(2, '0');
  return `${two(d.getHours() % 12 || 12)}:${two(d.getMinutes())} ${d.getHours() < 12 ? 'am' : 'pm'}, ${d.toLocaleDateString('en', { month: 'short' })} ${d.getDate()}`;
};
/** Strings 10593 to 10595 [S] `SetEventPeriodTimeText` 0x21eb79c. */
export const period = (from = 0, to = 0): string => (from && to ? `From ${at(from)} to ${at(to)}` : from ? `From ${at(from)}` : to ? `Until ${at(to)}` : '');

/** `NewsCell_event.plist`: "ENDING SOON" stands over the name, the time under it. */
function bannerCell(n: NewsEntry, i: number): string {
  const d = n.data;
  const time = period(d.eventPeriodStartYmdt, d.eventPeriodEndYmdt);
  return `
    <article class="lp-nw-post is-event" data-i="${i}">
      <header><span class="lp-nw-ava">${d.icnImage ? face(picture(d.icnImage)) : ui('news_avatar_noimg')}${d.flag === 'NEW' ? ui('common_deco_new_s', 'lp-nw-new') : ''}</span><div>${d.showEndingNotiYn === 'Y' ? '<em>ENDING SOON</em>' : ''}<b>${esc(d.categoryTypeNm ?? '')}</b>${time ? `<time>${esc(time)}</time>` : ''}</div></header>
      <button class="lp-nw-open" type="button" data-act="banner" aria-label="${esc(d.description ?? 'Event')}">
        ${d.image ? art(picture(d.image), 'lp-nw-photo', `${UI}more_event_error.png`) : ''}
        ${d.description ? `<p>${esc(d.description)}</p>` : ''}
      </button>
    </article>`;
}

/** `NewsCell.plist`. */
function alertCell(n: NewsEntry, i: number, fresh: boolean): string {
  return `
    <article class="lp-nw-row" data-i="${i}">
      <button class="lp-nw-ava" type="button" data-act="who" aria-label="${esc(n.data.name ?? '')}">${face(n.data.obsProfileImagePath)}${fresh ? ui('common_deco_new_s', 'lp-nw-new') : ''}</button>
      <button class="lp-nw-line" type="button" data-act="open"><b>${badge(n.data.badgeIcon)}${esc(n.data.name || n.data.circleName || '')}</b><time>${esc(when(n.regDate))}</time><span>${esc(LINES[n.type](n))}</span></button>
      ${n.type === 'HEART_RECEIVE' ? `<button class="lp-nw-heart" type="button" data-act="heart" ${n.heartReceivable ? '' : 'disabled'} aria-label="Give Hearts: ${esc(n.data.name ?? '')}"><canvas width="96" height="96"></canvas></button>` : ''}
      ${n.type === 'FRIEND_RECEIVE' ? `<button class="lp-nw-add" type="button" data-act="add" aria-label="Accept: ${esc(n.data.name ?? '')}">${ui('news_btn_friends_add01')}</button>` : ''}
    </article>`;
}

/** The list shown last comes back next time, as `NewViewType` in the original [S] `NaNewsLayerDX::init` 0x22b1d40. */
const VIEW = 'strawberry.news-view';
const lastView = (): boolean => {
  try {
    return localStorage.getItem(VIEW) === '1';
  } catch {
    return false;
  }
};

const cache = new AssetCache();
let bubbles: EffectSet | null = null;

/** The bubbles with a Heart in them move, and burst once theirs is given (symbols `45_news_heart_r` and `45_news_heart`). */
export function playHearts(root: HTMLElement, cdn: () => string): void {
  bubbles ??= new EffectSet(cache, cdn, 'icon_effect.aniproj', 'icon_effect/');
  const effects = bubbles;
  const tick = (now: number) => {
    if (!root.isConnected) return;
    const ready = effects.ready(['45_news_heart_r', '45_news_heart']);
    for (const b of root.querySelectorAll<HTMLButtonElement>('.lp-nw-heart')) {
      const canvas = b.querySelector('canvas')!;
      const ctx = canvas.getContext('2d');
      if (!ctx || !ready) continue;
      const given = Number(b.dataset.given) || 0;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.translate(canvas.width / 2, canvas.height / 2);
      if (given) effects.draw(ctx, '45_news_heart', now - given, false);
      else effects.draw(ctx, '45_news_heart_r', b.disabled ? 0 : now, !b.disabled);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** The page `openLink` belongs to imports this one, so it is handed over. */
export type LinkOpener = (host: ScreenHost, linkType: string, link: string) => void;

/**
 * What's NEW [S] `NaNewsLayerDX` 0x2258178, `News.plist`: first the friends' entries and the server's banners; the bell at
 * the upper left turns to the notifications and back.
 */
export function newsScreen(link: LinkOpener): Screen {
  let bell = lastView();
  let scroll = 0;
  let body: HTMLElement | null = null;
  return {
    title: "What's NEW",
    look: 'lp-theme-news',
    hide(gone, host) {
      scroll = body?.scrollTop ?? 0;
      if (gone) void alertsRead().then(() => host.game.refreshBadges(), () => undefined);
    },
    async draw(el, host) {
      body = el;
      const news = await loadNews();
      if (!el.isConnected) return;
      void newsRead().then(() => host.game.refreshBadges(), () => undefined);
      const alerts = news.alerts.filter((n) => LINES[n.type]);
      const feed = feedOrder(news.feed);
      const me = host.game.aid();
      let fresh = news.fresh;
      const top = el.parentElement!.querySelector('.lp-sheet-head')!;
      top.querySelector('.lp-nw-bell')?.remove();
      top.insertAdjacentHTML('afterbegin', `<button class="lp-nw-bell" type="button" aria-label="Notifications">${ui('news_btn_notice')}<i></i></button>`);
      const button = top.querySelector<HTMLButtonElement>('.lp-nw-bell')!;

      const show = () => {
        const list = bell ? alerts : feed;
        button.setAttribute('aria-pressed', String(bell));
        const count = button.querySelector('i')!;
        count.hidden = fresh <= 0;
        count.textContent = fresh > 999 ? '999+' : String(fresh);
        el.innerHTML = list.length
          ? `<div class="lp-nw">${list.map((n, i) => (bell ? alertCell(n, i, i < news.fresh) : isPost(n) ? postCell(n, i, me) : bannerCell(n, i))).join('')}</div>`
          : !alerts.length && !feed.length
            ? `<div class="sb-empty lp-art-empty lp-nw-none">${ui('news_img_girl_no')}<span>You have no notifications.</span></div>`
            : `<div class="sb-empty lp-art-empty lp-nw-none is-list">${ui('news_err_cherry')}<span>${bell ? "It looks like nothing's new." : 'Make new friends \nto see all their updates here!'}</span></div>`;
        markCut(el);
        if (bell) playHearts(el.firstElementChild as HTMLElement, () => host.game.cdnHost());
      };
      button.addEventListener('click', () => {
        bell = !bell;
        try {
          localStorage.setItem(VIEW, bell ? '1' : '0');
        } catch {
          // Private browsing: it starts with the entries next time.
        }
        if (fresh) void alertsRead().then(() => host.game.refreshBadges(), () => undefined);
        fresh = 0;
        show();
        el.scrollTop = 0;
      });
      el.onclick = (e) => {
        const btn = (e.target as Element).closest<HTMLButtonElement>('[data-act]');
        const n = btn && (bell ? alerts : feed)[Number(btn.closest<HTMLElement>('[data-i]')!.dataset.i)];
        if (btn && n) void act(btn, n, host, link);
      };
      show();
      el.scrollTop = scroll;
    },
  };
}

async function act(btn: HTMLButtonElement, n: NewsEntry, host: ScreenHost, link: LinkOpener): Promise<void> {
  const { aid, no } = entryOf(n);
  switch (btn.dataset.act) {
    case 'who':
      return host.game.profile(n.type === 'BANNERS' ? aid : (n.data.avatarId ?? ''));
    case 'best':
      return host.open(todaysBest);
    case 'banner':
      void bannerSeen(n.data.bannerId ?? 0).catch(() => undefined);
      return link(host, n.data.linkType ?? '', n.data.link ?? '');
    case 'like':
      return like(btn, n, host);
    case 'heart':
      btn.disabled = true;
      try {
        await sendHeart(aid);
        btn.dataset.given = String(performance.now());
        n.heartReceivable = false;
        soundEngine.playSfx('heart');
        host.game.refreshBalances();
      } catch (err) {
        await tell(errorText(err, 'Already gave a heart to this avatar.'));
      }
      return;
    case 'add':
      btn.disabled = true;
      try {
        await acceptFriend(aid);
        host.game.refreshBadges();
      } catch {
        await tell('Failed to approve the friend request.');
      }
      return host.show();
    default:
      return isPost(n) ? openEntry(host, aid, no, (n.type === 'BANNERS' ? n.data.icnImage : n.data.obsProfileImagePath) ?? '') : openAlert(n, host);
  }
}

/** Where a tap on a notification leads [S] `NaNewsLayerDX::tableCellTouched` 0x21f4554. */
async function openAlert(n: NewsEntry, host: ScreenHost): Promise<void> {
  const me = host.game.aid();
  const { avatarId: aid = '', giftBoxId: ref = '', name = '', circleId } = n.data;
  if (/^DIARY_/.test(n.type)) return openEntry(host, me, ref, '');
  if (/^GUESTBOOK_/.test(n.type)) {
    // A message stands in the own guestbook, an answer in that of the player who gave it.
    const answer = n.type === 'GUESTBOOK_COMMENT_SAVE';
    const owner = answer ? aid : me;
    if (await guestbookGone(owner, ref, answer).catch(() => false)) return void tell(answer ? 'This comment has been deleted.' : 'This message has \nalready been deleted.');
    return host.open(diaryScreen(owner, answer ? name : '', 'guestbook'));
  }
  if (/^CIRCLE_/.test(n.type) && circleId) return host.open(circleInfo(circleId));
  if (n.type === 'SQUARE_INVITE_RECEIVE') return host.game.joinSquare(aid);
  if (n.type === 'ROOM_INVITE_RECEIVE') {
    host.close();
    return host.game.visitRoom(aid);
  }
  // While a heart can be given back, only its bubble does something.
  if (n.type !== 'HEART_RECEIVE' || !n.heartReceivable) host.game.profile(aid);
}

/** The six stickers (`NewsCell_diary_Emo.plist`) open for a given one, too [S] `CNaNewsDiaryCell::ClickLike` 0x21e3d24. */
function like(btn: HTMLButtonElement, n: NewsEntry, host: ScreenHost): void {
  const { aid, no } = entryOf(n);
  const me = host.game.aid();
  const key = likeKey(me, n);
  pickSticker(btn, liked(key), async (type) => {
    await likeEntry(aid, no, me, type);
    try {
      localStorage.setItem(key, String(type));
    } catch {
      // Private browsing: the sticker is given all the same.
    }
    btn.setAttribute('aria-pressed', 'true');
    btn.innerHTML = likeFace(type);
  });
}

/** `Today_hot_post_main.plist`: a picture on top, then the entries as cells like those of What's NEW, or their pictures alone. */
export const todaysBest: Screen = {
  title: 'Today’s Best',
  look: 'lp-theme-hotpost',
  async draw(body, host) {
    const me = host.game.aid();
    let mode: 'list' | 'album' = 'album';
    let posts: NewsEntry[] = [];
    let last = '-1';
    let end = false;
    const more = async () => {
      const next = await bestPosts(last);
      end = next.length < 50;
      last = next[next.length - 1]?.orderSeq ?? last;
      posts = [
        ...posts,
        ...next.map((p) => ({ type: 'BANNERS', regDate: '', refId: p.postId, heartReceivable: false, data: { link: p.postAvatarId, linkType: 'goSomewhere(diaryDetail)', categoryTypeNm: p.postAvatarName, icnImage: p.icnImage, image: p.image, description: p.description } })),
      ];
    };
    await more();
    const show = () => {
      const tab = (id: typeof mode, label: string) =>
        `<button type="button" data-mode="${id}" aria-label="${label}" aria-pressed="${mode === id}">${ui(`today_hot_post_mu_${id}_icon_${mode === id ? 'on' : 'off'}`)}</button>`;
      const tile = (n: NewsEntry, i: number) =>
        `<button type="button" data-i="${i}" data-act="open" aria-label="${i + 1}. ${esc(n.data.categoryTypeNm ?? '')}">${n.data.image ? art(picture(n.data.image), '', `${UI}diary_photo_default_small.png`) : uiArt('diary_photo_default_small')}</button>`;
      body.innerHTML = `
        ${ui('today_hot_post_banner', 'lp-best-top')}
        <nav class="lp-best-modes">${tab('list', 'List')}${tab('album', 'Photo')}</nav>
        ${
          !posts.length
            ? emptyList('diary_no_contents_list', 'No entries.')
            : mode === 'album'
              ? `<div class="lp-album">${posts.map(tile).join('')}</div>`
              : `<div class="lp-nw">${posts.map((n, i) => postCell(n, i, me, true)).join('')}</div>`
        }${end ? '' : RING}`;
      onEnd(body, () => more().then(show, () => undefined));
    };
    show();
    body.onclick = (e) => {
      const btn = (e.target as Element).closest<HTMLButtonElement>('[data-mode], [data-act]');
      if (btn?.dataset.mode) {
        mode = btn.dataset.mode as typeof mode;
        return show();
      }
      const n = btn && posts[Number(btn.closest<HTMLElement>('[data-i]')!.dataset.i)];
      if (btn && n) void act(btn, n, host, () => undefined);
    };
  },
};
