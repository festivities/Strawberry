import { soundEngine } from '../../audio/soundEngine';
import { EffectSet } from '../../avatar/effects';
import { AssetCache } from '../../net/cache';
import { alertsRead, bannerSeen, guestbookGone, likeEntry, loadNews, newsRead, type NewsEntry } from '../../net/gameApi';
import { acceptFriend, sendHeart } from '../../net/socialApi';
import { art, badge, errorText, esc, face, tell } from '../dom';
import { circleInfo } from './circle';
import { diaryScreen, openEntry, todaysBest, when } from './diary';
import type { Screen, ScreenHost } from './host';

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

const head = (n: NewsEntry, name: string, photo: string, more = ''): string => `
  <header>
    <button class="lp-nw-ava" type="button" data-act="who" aria-label="${esc(name)}">${face(photo && picture(photo))}</button>
    <b>${badge(n.data.badgeIcon)}${esc(name)}</b><time>${esc(when(n.regDate))}</time>${more}
  </header>`;

/** `NewsCell_diary.plist`, `NewsCell_diary_hotpost.plist` and `NewsCell_diary_share.plist`. */
function postCell(n: NewsEntry, i: number, me: string): string {
  const d = n.data;
  const hot = n.type === 'BANNERS';
  const image = hot ? d.image : d.imageLocationType !== 'none' ? d.imageUrl : '';
  const text = (hot ? d.description : d.message) ?? '';
  const mine = liked(likeKey(me, n));
  const original =
    d.imageTypeKind !== 'scrp_post'
      ? ''
      : d.scrapAvatarStatus !== '0'
        ? '<blockquote class="lp-scrap">This diary has been deleted.</blockquote>'
        : `<blockquote class="lp-scrap"><strong>${esc(d.scrapAvatarName ?? '')}</strong>${d.scrapAvatarImageUrl && d.scrapAvatarImageLocationType !== 'none' ? art(picture(d.scrapAvatarImageUrl), 'lp-nw-photo') : ''}<p>${esc(d.scrapAvatarContent ?? '')}</p></blockquote>`;
  return `
    <article class="lp-nw-post" data-i="${i}">
      ${head(n, (hot ? d.categoryTypeNm : d.name) ?? '', (hot ? d.icnImage : d.obsProfileImagePath) ?? '', hot ? `<button class="lp-nw-best" type="button" data-act="best">${ui('news_flag_hotpost_icon')}Today's Best${ui('news_flag_hotpost_arrow')}</button>` : '')}
      <button class="lp-nw-open" type="button" data-act="open" aria-label="Diary">
        ${original ? '' : image ? art(picture(image), 'lp-nw-photo', `${UI}diary_photo_default.png`) : ''}${text ? `<p>${esc(text)}</p>` : ''}${original}
      </button>
      <footer><button type="button" data-act="like" aria-pressed="${mine > 0}">${mine ? ui(`diary_deco_write_sticker_big0${mine}`) : ui('btn_list_like01')}<span>Like</span></button></footer>
    </article>`;
}

/** `NewsCell_event.plist`. */
function bannerCell(n: NewsEntry, i: number): string {
  const d = n.data;
  const day = (ms?: number) => (ms ? new Date(ms).toLocaleDateString('en', { month: 'short', day: 'numeric' }) : '');
  const [from, to] = [day(d.eventPeriodStartYmdt), day(d.eventPeriodEndYmdt)];
  const period = from && to ? `From ${from} to ${to}` : from ? `From ${from}` : to ? `Until ${to}` : '';
  return `
    <article class="lp-nw-post" data-i="${i}">
      <header><span class="lp-nw-ava">${face(d.icnImage && picture(d.icnImage))}${d.flag === 'NEW' ? ui('common_deco_new_s', 'lp-nw-new') : ''}</span><b>${esc(d.categoryTypeNm ?? '')}</b>${period ? `<time>${esc(period)}</time>` : ''}</header>
      <button class="lp-nw-open" type="button" data-act="banner" aria-label="${esc(d.description ?? 'Event')}">
        ${d.image ? art(picture(d.image), 'lp-nw-photo', `${UI}more_event_error.png`) : ''}
        ${d.description ? `<p>${esc(d.description)}${d.showEndingNotiYn === 'Y' ? ' <em>ENDING SOON</em>' : ''}</p>` : ''}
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

const cache = new AssetCache();
let bubbles: EffectSet | null = null;

/** The bubbles with a Heart in them move, and burst once theirs is given (symbols `45_news_heart_r` and `45_news_heart`). */
function playHearts(root: HTMLElement, cdn: () => string): void {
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
  let bell = false;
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
            ? `<div class="sb-empty lp-art-empty">${ui('news_img_girl_no')}<span>You have no notifications.</span></div>`
            : `<div class="sb-empty lp-art-empty">${ui('news_err_cherry')}<span>${bell ? "It looks like nothing's new." : 'Make new friends \nto see all their updates here!'}</span></div>`;
        if (bell) playHearts(el.firstElementChild as HTMLElement, () => host.game.cdnHost());
      };
      button.addEventListener('click', () => {
        bell = !bell;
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

/** The six stickers over the button (`NewsCell_diary_Emo.plist`); a tap on a given one takes it back. */
async function like(btn: HTMLButtonElement, n: NewsEntry, host: ScreenHost): Promise<void> {
  const { aid, no } = entryOf(n);
  const me = host.game.aid();
  const key = likeKey(me, n);
  const footer = btn.closest('footer')!;
  const send = async (type: number) => {
    footer.querySelector('.lp-nw-stickers')?.remove();
    try {
      await likeEntry(aid, no, me, type);
      try {
        localStorage.setItem(key, String(type));
      } catch {
        // Private browsing: the sticker is given all the same.
      }
      btn.setAttribute('aria-pressed', String(type > 0));
      btn.querySelector('img')?.remove();
      btn.insertAdjacentHTML('afterbegin', type ? ui(`diary_deco_write_sticker_big0${type}`) : ui('btn_list_like01'));
    } catch (err) {
      await tell(errorText(err));
    }
  };
  if (liked(key)) return send(0);
  if (footer.querySelector('.lp-nw-stickers')) return void footer.querySelector('.lp-nw-stickers')!.remove();
  footer.insertAdjacentHTML('beforeend', `<div class="lp-nw-stickers">${[1, 2, 3, 4, 5, 6].map((t) => `<button type="button" data-sticker="${t}" aria-label="Sticker ${t}">${ui(`diary_deco_write_sticker_big0${t}`)}</button>`).join('')}</div>`);
  footer.querySelectorAll<HTMLElement>('[data-sticker]').forEach((b) => b.addEventListener('click', () => void send(Number(b.dataset.sticker))));
}
