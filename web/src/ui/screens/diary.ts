import {
  canShare,
  commentDiary,
  diaryAlbum,
  diaryComments,
  diaryEntry,
  diaryExists,
  diaryIntro,
  diaryLink,
  diaryLikes,
  diarySkin,
  diarySkins,
  diaryPosts,
  diaryShares,
  eraseComment,
  eraseDiary,
  ApiError,
  guestbookUnread,
  likeDiary,
  saveDiaryIntro,
  type DiaryComment,
  type DiaryDetail,
  type DiaryIntro,
  type DiaryLike,
  type DiaryPost,
  type DiaryShare,
} from '../../net/gameApi';
import { fetchProfile, resolveProfilePhotoUrl } from '../../net/socialApi';
import { sendReport, type Subject } from '../../net/safety';
import { art, ask, attempt, choose, errorText, esc, face, icon, tell } from '../dom';
import { profileRefusal } from '../profilePopup';
import { askBlock, reportAvatar } from '../report';
import { type Screen, type ScreenHost } from './host';
import { profileTab } from './diaryProfile';
import { donePage, NOT_SAVED, writeScreen } from './diaryWrite';
import { guests } from './guestbook';
import { photo, photoScreen, sharePicture } from './photo';
import { asShared, markCut, shareCard, when } from './shareCard';

export { when };

export const report = (aid: string, name: string, subject: Subject): Promise<boolean> => reportAvatar(aid, name, (c) => sendReport(aid, subject, c));

/** `3 Likes   1 Comment` [S] `NaDiaryPostData::RefreshDiaryPostInfo` 0x1d91e90, strings 3117, 3161, 3118, 3162. */
export const reactions = (p: Pick<DiaryPost, 'likeCount' | 'commentCount'>): string =>
  [
    [p.likeCount, 'Like'],
    [p.commentCount, 'Comment'],
  ]
    .filter(([n]) => n)
    .map(([n, word]) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`)
    .join('   ');

/** Who wrote it and when (`Diary2Main_cell8_contents_top`, `Diary2Detail_cell2_top`). */
const postHead = (p: DiaryPost, picture: string | null): string =>
  `<header>${face(picture)}<strong>${esc(p.nickname)}</strong><time>${esc(when(p.regDate))}</time></header>`;

const postBody = (p: DiaryPost, whole = false): string => {
  if (p.blind) return '<p class="sb-hint">Hidden Diary entry</p>';
  const shares = p.scrapCount ? `<button class="lp-post-shares" type="button" data-act="shares">${p.scrapCount.toLocaleString()} Share${p.scrapCount === 1 ? '' : 's'}</button>` : '';
  const picture = p.images[0]?.imageUrl;
  const photos = p.images.map((i) => art(photo(i.imageUrl), 'lp-post-photo')).join('');
  // Cut after 5 lines under a picture, after 15 without one [S] `NaDiaryPostContentCell::InitUI` 0x1e66cd0; whole on its own page.
  const text = p.content ? `<p class="lp-post-text${whole ? ' is-whole' : picture ? '' : ' is-long'}">${esc(p.content)}</p>` : '';
  return `${whole && picture ? `<button class="lp-post-zoom" type="button" data-act="photo" aria-label="Photo">${photos}</button>` : photos}${shares}${text}${p.diaryScrap ? shareCard(p.diaryScrap) : ''}`;
};

/** The four buttons (`Diary2Main_cell6_bottom_btns`, `Diary2Detail_cell4_btns`); the given sticker stands on the first. */
const postButtons = (p: DiaryPost): string => `
  <footer>
    <button type="button" data-act="like" aria-pressed="${p.myLikeType > 0}" aria-label="Like">${p.myLikeType > 0 ? uiArt(`diary_deco_photoalbum_sticker_0${p.myLikeType}`, 'lp-post-mine') : uiArt('btn_list_like01')}</button>
    <button type="button" data-act="comments" aria-label="Comment">${uiArt('btn_list_comment01')}</button>
    <button type="button" data-act="share" aria-label="Share">${uiArt('btn_list_share01')}</button>
    <button type="button" data-act="more" aria-label="More">${uiArt('btn_list_more01')}</button>
  </footer>`;

const postCard = (p: DiaryPost, picture: string | null): string => `
  <article class="lp-post" data-no="${esc(p.diaryNo)}">
    <div data-act="open">${postHead(p, picture)}${postBody(p)}${p.likeCount || p.commentCount ? `<p class="lp-post-count">${reactions(p)}</p>` : ''}</div>
    ${postButtons(p)}
  </article>`;

/**
 * The six stickers over the button [S] `NaDiaryLikePopup`, `Diary2Main_Emo.plist`, `NaNewsLikePopup`; the given one cannot be
 * chosen again. `give` sends the choice.
 */
export function pickSticker(button: HTMLElement, given: number, give: (type: number) => Promise<unknown>): void {
  const footer = button.closest('footer')!;
  const open = footer.querySelector('.lp-emo');
  if (open) return open.remove();
  const bar = document.createElement('div');
  bar.className = 'lp-emo';
  // Near the lower edge it opens upwards, else downwards, as in the original's `InitUI` 0x1d99330.
  bar.classList.toggle('is-below', footer.closest('.lp-dt, .lp-diary-home, .lp-screen-body')!.getBoundingClientRect().bottom - footer.getBoundingClientRect().bottom > 80);
  bar.innerHTML = [1, 2, 3, 4, 5, 6]
    .map((t) => `<button type="button" data-t="${t}" aria-label="Sticker ${t}" ${t === given ? 'disabled' : ''}>${uiArt(`diary_deco_write_sticker_big0${t}`)}</button>`)
    .join('');
  footer.append(bar);
  bar.addEventListener('click', (e) => {
    e.stopPropagation();
    const type = Number((e.target as Element).closest<HTMLElement>('[data-t]')?.dataset.t);
    if (!type) return;
    bar.remove();
    void attempt(() => give(type));
  });
}
const givePost = (button: HTMLElement, p: DiaryPost, me: string, done: () => void): void =>
  pickSticker(button, p.myLikeType, async (type) => {
    await likeDiary(p, me, type);
    if (!p.myLikeType) p.likeCount++;
    p.myLikeType = type;
    done();
  });

/**
 * An own entry goes to the device's share sheet, another player's into the own Diary, once the player said yes [S]
 * `NaDiaryPostDetailView` message 10634, `NaMessageBox(3288)`, then `ReqCheckScrap`.
 */
async function sharePost(p: DiaryPost, host: ScreenHost, picture: string | null): Promise<void> {
  if (p.avatarId === host.game.aid()) return sharePicture(p.images[0]?.imageUrl);
  const gone = Boolean(p.diaryScrap && p.diaryScrap.status !== 0);
  if (!gone && !(await ask('Share this post in your diary?'))) return;
  if (gone || !(await canShare(p).catch(() => false))) await tell('This post cannot be shared.');
  else host.open(writeScreen((el) => paint(el, p.avatarId), { share: p, card: shareCard(asShared(p, picture)) }));
}

/** A tap on the card of a shared entry [S] `NaDiaryScrapPostDetailCell::CButtonHandler` 0x1d4a920: the entry, or the note that it is gone. */
async function openShared(p: DiaryPost, host: ScreenHost, redraw: () => void): Promise<void> {
  const s = p.diaryScrap!;
  if (await canShare(s).catch(() => false)) return openEntry(host, s.avatarId, s.diaryNo, s.obsProfileImagePath);
  s.status = 1;
  redraw();
}

export const copyText = (text: string) => void navigator.clipboard?.writeText(text).catch(() => undefined);

/** What the menu of an entry offers [S] `ShowDiaryPostMenu` 0x1ea3898, `ShowDiaryPostAchieveMenu` 0x1e9fc2c. */
export function postChoices(p: Pick<DiaryPost, 'content' | 'blind' | 'avatarId' | 'achieveType'>, me: string): string[] {
  const copy = p.content && !p.blind ? ['Copy Text'] : [];
  if (p.avatarId === me) return [...copy, 'Delete Entry', ...(p.blind || p.achieveType ? [] : ['Edit Entry'])];
  return p.achieveType ? copy : [...copy, 'Report Entry', 'Block'];
}

/** True: the entry was deleted. */
async function postMenu(p: DiaryPost, host: ScreenHost): Promise<boolean> {
  const can = postChoices(p, host.game.aid());
  if (!can.length) return false;
  const pick = can[await choose('', can)];
  if (pick === 'Copy Text') copyText(p.content);
  else if (pick === 'Edit Entry') host.open(writeScreen((el) => paint(el, p.avatarId), { entry: p, card: p.diaryScrap && shareCard(p.diaryScrap) }));
  else if (pick === 'Report Entry') await report(p.avatarId, p.nickname, { kind: 'diary', ref: p.diaryNo });
  else if (pick === 'Block') await askBlock(p.avatarId, p.nickname);
  else if (pick === 'Delete Entry') {
    return (await ask('If you delete your diary, all photos \nand comments will be deleted. \nAre you sure you want to delete it?')) && attempt(() => eraseDiary(p));
  }
  return false;
}

export const uiArt = (name: string, className = ''): string => art(`/ui_assets/UIImage_hd/${name}.png`, className);

/** `Diary2_loading_cell.plist`: at the end of a list the next rows come by themselves; the button is for the keyboard. */
export const RING = '<button class="lp-ring" type="button" data-end aria-label="More"><img src="/ui_assets/UIImage_hd/loading_deco_s_01.png" alt="" onerror="this.remove()" /></button>';
export function onEnd(page: HTMLElement, more: () => unknown): void {
  const end = page.querySelector<HTMLElement>('[data-end]');
  if (!end) return;
  const watch = new IntersectionObserver((seen) => {
    if (!seen.some((s) => s.isIntersecting)) return;
    watch.disconnect(); // after a failure it waits for a tap
    void more();
  });
  watch.observe(end);
  end.addEventListener('click', () => void more());
}
/** `Diary2_list_no_contents.plist` and its two sisters. */
export const emptyList = (picture: string, text: string): string => `<div class="lp-diary-none">${uiArt(picture)}${esc(text)}</div>`;

const DIARY_TABS = [
  ['list', 'Diary'],
  ['thumbnail', 'Photo'],
  ['guestbook', 'Guestbook'],
  ['profile', 'Profile'],
] as const;

/** The original's counter line (`NaDiaryIntroduceData::RefreshDiaryPostInfo`; strings 3031, 3047, 3046). */
export const counters = (d: Pick<DiaryIntro, 'diaryCount' | 'totalVisitor' | 'todayVisitor'>): string =>
  `Posts ${d.diaryCount}   Total ${d.totalVisitor}   Today ${d.todayVisitor}`;

interface Kept {
  posts: DiaryPost[];
  last: boolean;
  top: number;
}

/** Name and design of the Diaries seen so far, for the pages under them [S] `NaDiaryTopView::ChangeDiarySkin` 0x1e299f8. */
const seen = new Map<string, { name: string; skin: Record<number, string> }>();
/** Asks for a Diary's head, as every page of it does in the original; the server counts the visit. */
async function openDiary(aid: string): Promise<DiaryIntro> {
  const intro = await diaryIntro(aid);
  const skin = await diarySkin(intro.skinId || undefined).catch(() => ({}));
  seen.set(aid, { name: intro.diaryName, skin });
  return intro;
}
export const paint = (el: HTMLElement, aid: string): void => paintSkin(el, seen.get(aid)?.skin ?? {});
function paintSkin(el: HTMLElement, skin: Record<number, string>): void {
  for (const [name, part] of [['', 1], ['-icon', 2], ['-title', 5], ['-text', 7], ['-on', 10], ['-off', 11], ['-name', 12], ['-count', 8]] as const) {
    if (/^#[0-9a-f]{6}$/i.test(skin[part] ?? '')) el.style.setProperty(`--skin${name}`, skin[part]);
  }
}

/** Another player's Diary from outside their profile, refused as there: a shared link, or Write Back in a Guestbook. */
export async function visitDiary(host: ScreenHost, aid: string, tab?: string): Promise<void> {
  await attempt(async () => {
    await diaryExists(aid, '0');
    const player = await fetchProfile(aid);
    const refusal = profileRefusal('diary', player, aid === host.game.aid());
    if (refusal) await tell(refusal);
    else host.open(diaryScreen(aid, player.name, tab));
  });
}

/** Share Diary [S] `NaDiaryMainView::OnCommonBtnPopup` 0x1e596a0: the link goes to the clipboard in string 3238, then 3232 (its spelling is the original's) and 3233. */
async function shareDiary(aid: string): Promise<void> {
  const text = diaryLink(aid).then((link) => `Check out my diary for the latest news about my avatar!\n${link}`);
  // Handed over before the answer is there: Safari lets a page copy only straight after a tap.
  const copy = async () => navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })]);
  const copied = copy().then(() => true, () => false);
  try {
    const words = await text;
    await tell((await copied) ? 'TIP! Sharing Your Dairy\n\nThe URL for your Diary has been copied. Paste the copied URL and share it by sending it your friends on other social networks.' : words);
  } catch (err) {
    await tell(err instanceof ApiError && err.code === '404' ? 'This feature is not offered.' : errorText(err));
  }
}

/** A player's Diary: picture, title, introduction and counters over the four tabs (`Diary2Main_profile`, `Diary2Main_cell2_tab`). */
export function diaryScreen(aid: string, name: string, tab: string = DIARY_TABS[0][0]): Screen {
  /** Read entries and the place in them, for the way back from one of them. */
  const kept: Kept = { posts: [], last: true, top: 0 };
  let frame: HTMLElement | null = null;
  return {
    title: 'Diary',
    bare: true,
    hide() {
      kept.top = frame?.querySelector('.lp-diary-home')?.scrollTop ?? 0;
    },
    async draw(body, host) {
      frame = body;
      const own = aid === host.game.aid();
      const [intro, player] = await Promise.all([openDiary(aid), fetchProfile(aid)]);
      paint(body, aid);
      const pic = resolveProfilePhotoUrl(player.obsProfileImagePath, player.profileImageUrl);
      body.innerHTML = `
        <section class="lp-sheet lp-screen lp-theme-diary lp-diary-home" aria-label="Diary">
        <div class="lp-diary-bar">
          <button type="button" class="lp-diary-back" aria-label="Back">${icon('btn_back01')}</button>
          <b>${esc(intro.diaryName || name)}</b>
          ${own ? `<button class="lp-diary-new" type="button" aria-label="Diary Entry">${icon('btn_new01')}</button>` : ''}
        </div>
        <header class="lp-diary-top">
          <span class="lp-diary-pic">${pic ? art(pic) : ''}</span>
          ${own ? `<button class="lp-diary-set" type="button" aria-label="Diary Intro Settings">${icon('btn_setting01')}</button>` : ''}
          <h3>${esc(intro.diaryName || name)}</h3>
          ${intro.introduce ? `<p>${esc(intro.introduce)}</p>` : ''}
          <small>${counters(intro)}</small>
        </header>
        <nav class="lp-diary-tabs">${DIARY_TABS.map(([id, label]) => `<button type="button" data-id="${id}" aria-label="${label}">${icon(`btn_tab_${id}`)}${id === 'guestbook' ? '<i hidden></i>' : ''}</button>`).join('')}</nav>
        <div class="lp-diary"></div></section>`;
      // The page slides over the head, and the bar with the name comes in [S] `scrollViewDidScroll` 0x1d975a0, `CheckDiaryIntroduceRect` 0x1d58e1c.
      const home = body.querySelector<HTMLElement>('.lp-diary-home')!;
      const bar = body.querySelector<HTMLElement>('.lp-diary-bar')!;
      const head = body.querySelector<HTMLElement>('.lp-diary-top')!;
      home.addEventListener('scroll', () => bar.style.setProperty('--shown', String(Math.min(1, home.scrollTop / Math.max(1, head.offsetHeight - bar.offsetHeight)))), { passive: true });
      body.querySelector('.lp-diary-back')!.addEventListener('click', () => host.back());
      body.querySelector('.lp-diary-new')?.addEventListener('click', () => {
        kept.posts = [];
        host.open(writeScreen((el) => paint(el, aid)));
      });
      // The whole head is a button [S] `NaDiaryMainView::CButtonHandler` 0x1ea26f4.
      head.addEventListener('click', async () => {
        if (!own) return host.game.profile(aid);
        const pick = await choose('', ['Share Diary', 'Change Diary Design', 'Diary Intro Settings']);
        if (pick === 0) await shareDiary(aid);
        else if (pick === 1) host.open(designScreen(aid, intro.skinId || 'default'));
        else if (pick === 2) host.open(introScreen(aid, intro));
      });
      const unread = body.querySelector<HTMLElement>('.lp-diary-tabs i:not(.lp-ic)')!;
      const mark = (n: number) => {
        unread.hidden = n <= 0;
        unread.textContent = n > 99 ? '99+' : String(n);
      };
      if (own && tab !== 'guestbook') void guestbookUnread(aid).then(mark, () => undefined);
      const erased = (gone: DiaryPost) => {
        kept.posts = kept.posts.filter((p) => p !== gone);
        intro.diaryCount--;
        body.querySelector('.lp-diary-top small')!.textContent = counters(intro);
      };
      const buttons = body.querySelectorAll<HTMLElement>('.lp-diary-tabs button');
      const pick = (id: string) => {
        tab = id;
        buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === id)));
        const page = document.createElement('div'); // a late answer for another tab must not land here
        page.className = 'lp-diary';
        body.querySelector('.lp-diary')!.replaceWith(page);
        if (id === 'list') void entries(page, host, aid, { erased, kept, picture: pic });
        else if (id === 'thumbnail') void album(page, host, aid, pic);
        else if (id === 'guestbook') void guests(page, host, aid, () => mark(0));
        else void profileTab(page, host, aid, player);
      };
      buttons.forEach((b) =>
        b.addEventListener('click', () => {
          kept.top = home.scrollTop = 0;
          pick(b.dataset.id!);
        }),
      );
      pick(tab);
    },
  };
}

/** Title and introduction (`Diary2setting_introduction.plist`). */
function introScreen(aid: string, was: DiaryIntro): Screen {
  let title = was.diaryName;
  let intro = was.introduce;
  return donePage({
    title: 'Diary Intro Settings',
    className: 'lp-di',
    paint: (el) => paint(el, aid),
    html: () => `
      <p><input maxlength="64" placeholder="Diary Title" aria-label="Diary Title" value="${esc(title)}" /><button type="button" aria-label="Delete">${uiArt('setting_introduction_delete')}</button></p>
      <textarea maxlength="200" placeholder="Description" aria-label="Description">${esc(intro)}</textarea>
      <footer>${uiArt('setting_introduction_notice')}Exchange of LINE IDs or other personal information is forbidden. Users who violate this rule will face punitive measures.</footer>`,
    ready: () => Boolean(title.trim()),
    question: () => (title !== was.diaryName || intro !== was.introduce ? NOT_SAVED : ''),
    // Line breaks leave the introduction [S] `NaDiaryIntroEditView::Submit` 0x1e13d14.
    save: () => saveDiaryIntro(aid, { diaryName: title.trim(), introduce: intro.replace(/\s*\n\s*/g, ' ').trim() }),
    wire(page, _host, show) {
      const line = page.querySelector('input')!;
      const words = page.querySelector('textarea')!;
      const clear = page.querySelector<HTMLButtonElement>('p button')!;
      const typed = () => {
        title = line.value;
        intro = words.value;
        clear.hidden = !title;
        show();
      };
      page.addEventListener('input', typed);
      clear.addEventListener('click', () => {
        line.value = '';
        typed();
        line.focus();
      });
      clear.hidden = !title;
    },
  });
}

/** The designs three in a row, each in its own colour (`Diary2setting_skin_cell.plist`); the page shows the chosen one. */
function designScreen(aid: string, now: string): Screen {
  let id = now;
  return donePage({
    title: 'Design',
    paint: (el) => paint(el, aid),
    html: () => `<div class="lp-designs">${RING}</div>`,
    ready: () => true,
    save: () => saveDiaryIntro(aid, { skinId: id }),
    async wire(page) {
      await attempt(async () => {
        const ids = await diarySkins();
        const skins = await Promise.all(ids.map((s) => diarySkin(s).catch((): Record<number, string> => ({}))));
        const grid = page.querySelector('.lp-designs')!;
        grid.innerHTML = ids
          .map((s, i) => `<button type="button" data-id="${esc(s)}" aria-pressed="${s === id}" aria-label="Design ${i + 1}" style="--tile:${/^#[0-9a-f]{6}$/i.test(skins[i][1] ?? '') ? skins[i][1] : '#ccc'}"></button>`)
          .join('');
        grid.addEventListener('click', (e) => {
          const tile = (e.target as Element).closest<HTMLElement>('[data-id]');
          if (!tile) return;
          id = tile.dataset.id!;
          paintSkin(page, skins[ids.indexOf(id)]);
          grid.querySelectorAll('[data-id]').forEach((x) => x.setAttribute('aria-pressed', String(x === tile)));
        });
      });
    },
  });
}

/** `Diary2Main_cell4_album.plist`. */
async function album(page: HTMLElement, host: ScreenHost, aid: string, picture: string | null): Promise<void> {
  page.innerHTML = RING;
  let posts: DiaryPost[] = [];
  const tile = (p: DiaryPost) => {
    const image = p.images[0]?.imageUrl || p.diaryScrap?.imageUrl || '';
    const inside = p.blind ? '<span>Hidden\nDiary entry</span>' : `${image ? art(photo(image), '', '/ui_assets/UIImage_hd/diary_photo_default_small.png') : uiArt('diary_photo_default_small')}${p.images.length > 1 ? uiArt('diary_multi_photo', 'lp-album-many') : ''}`;
    return `<button type="button" data-no="${esc(p.diaryNo)}" aria-label="Diary Entry">${inside}</button>`;
  };
  const more = () =>
    attempt(async () => {
      const next = await diaryAlbum(aid, posts[posts.length - 1]?.diaryNo);
      if (!posts.length) {
        page.innerHTML = next.items.length ? '<div class="lp-album"></div>' : emptyList('diary_no_contents_list', aid === host.game.aid() ? 'No photos.\nPress the button on the top right\nto start uploading photos.' : 'No photos.');
      }
      posts = [...posts, ...next.items];
      page.querySelector('[data-end]')?.remove();
      page.querySelector('.lp-album')?.insertAdjacentHTML('beforeend', next.items.map(tile).join(''));
      if (!next.lastData) page.insertAdjacentHTML('beforeend', RING);
      onEnd(page, more);
    });
  page.onclick = (e) => {
    const post = posts.find((p) => p.diaryNo === (e.target as Element).closest<HTMLElement>('[data-no]')?.dataset.no);
    if (post) host.open(entryScreen(post, picture));
  };
  await more();
}

/** Where a comment's own menu leads [S] `ShowDiaryCommentMenu` 0x1ea5f40 (strings 3123, 3125, 3119, 3267). */
export function commentMenu(c: DiaryComment, owner: string, me: string): string[] {
  const own = c.commentAvatarId === me;
  return [...(c.content ? ['Copy Text'] : []), ...(own ? [] : ['Report Comment']), ...(own || owner === me ? ['Delete Comment'] : []), ...(own ? [] : ['Comment'])];
}

const commentRow = (c: DiaryComment): string =>
  c.blind
    ? `<div class="lp-dt-row">${face('')}<b>Unknown</b><p class="is-blind">This comment is hidden as it goes against our Terms of Use.</p></div>`
    : `<div class="lp-dt-row" data-no="${esc(c.commentNo)}">
        <button class="lp-dt-face" type="button" data-aid="${esc(c.commentAvatarId)}" aria-label="${esc(c.nickname)}">${face(resolveProfilePhotoUrl(c.obsProfileImagePath))}</button>
        <b>${esc(c.nickname)}</b><time>${esc(when(c.date))}</time><p>${esc(c.content)}</p>
        <button class="lp-dt-more" type="button" data-act="comment" aria-label="More: ${esc(c.nickname)}">${uiArt('diary2_comment_more')}</button>
      </div>`;

/** The newest five who gave a sticker, and how many did (`Diary2Detail_cell5_likes`). */
const likeRow = (p: DiaryPost, likes: readonly DiaryLike[]): string =>
  likes.length
    ? `<div class="lp-dt-likes">${likes
        .slice(0, 5)
        .map((l) => `<button type="button" data-aid="${esc(l.likeAvatarId)}" aria-label="${esc(l.nickname)}">${face(resolveProfilePhotoUrl(l.obsProfileImagePath))}${uiArt(`diary_deco_photoalbum_sticker_0${l.likeType}`)}</button>`)
        .join('')}<button class="lp-dt-all" type="button" data-act="likes" aria-label="${reactions({ likeCount: p.likeCount, commentCount: 0 })}">${uiArt('diary2_like_friends_more')}<span>${p.likeCount.toLocaleString()}</span></button></div>`
    : '';

/**
 * One entry with its stickers and comments [S] `NaDiaryPostDetailView::InitTableViewData` 0x1e5e704: writer, photo, text, buttons,
 * stickers, "View more comments", the comments with the newest at the bottom, and the line to write one under it all.
 */
const entryScreen = (post: DiaryPost, picture: string | null, { typing = false, erased }: { typing?: boolean; erased?: (post: DiaryPost) => void } = {}): Screen => ({
  title: seen.get(post.avatarId)?.name ?? '',
  look: 'lp-theme-diary',
  async draw(body, host) {
    const me = host.game.aid();
    const sheet = body.closest<HTMLElement>('.lp-screen')!;
    if (!seen.has(post.avatarId)) await openDiary(post.avatarId).catch(() => undefined); // from What's NEW
    // The title is the Diary's name [S] `NaDiaryDataMgr::MakeTopViewInfo` 0x1e63724 case 4, `NaDiaryIntroduceData::GetDiaryName`.
    sheet.querySelector('h2')!.innerHTML = `<span>${esc(seen.get(post.avatarId)?.name ?? post.nickname)}</span>`;
    paint(sheet, post.avatarId);
    if (!picture) {
      const writer = await fetchProfile(post.avatarId).catch(() => null); // an alert brings no picture
      picture = writer && resolveProfilePhotoUrl(writer.obsProfileImagePath, writer.profileImageUrl);
    }
    let entry: DiaryDetail;
    let comments: DiaryComment[] = [];
    const read = async () => {
      entry = await diaryEntry(post.avatarId, post.diaryNo);
      comments = [...entry.comments.items].reverse();
      Object.assign(post, entry); // the list under this page shows the same entry
    };
    await read();
    body.innerHTML = `
      <div class="lp-diary lp-dt"></div>
      <form class="lp-dt-write"><input name="text" maxlength="150" autocomplete="off" placeholder="Write a comment…" aria-label="Write a comment…" /><button type="submit" disabled>Send</button></form>`;
    const page = body.querySelector<HTMLElement>('.lp-dt')!;
    const line = body.querySelector('input')!;
    const send = body.querySelector<HTMLButtonElement>('.lp-dt-write button')!;
    const show = () => {
      page.innerHTML = `<article class="lp-post">${postHead(post, picture)}${postBody(post, true)}${postButtons(post)}</article>
        ${likeRow(post, entry.likes.items)}
        ${entry.comments.lastData || !comments.length ? '' : '<button class="lp-dt-older" type="button" data-act="older">View more comments</button>'}
        ${comments.map(commentRow).join('')}`;
      markCut(page);
    };
    const again = async () => {
      if (await attempt(read)) show();
    };
    line.addEventListener('input', () => (send.disabled = !line.value.trim()));
    show();
    if (typing) {
      typing = false; // not again on the way back from a profile
      page.scrollTop = page.scrollHeight;
      line.focus();
    }
    page.addEventListener('click', async (e) => {
      const btn = (e.target as Element).closest<HTMLElement>('[data-act], [data-aid]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (btn.dataset.aid) host.game.profile(btn.dataset.aid);
      else if (act === 'like') givePost(btn, post, me, () => void again());
      else if (act === 'comments') line.focus();
      else if (act === 'share') await sharePost(post, host, picture);
      else if (act === 'original') await openShared(post, host, show);
      else if (act === 'owner') host.game.profile(post.diaryScrap!.avatarId);
      else if (act === 'likes') host.open(likesScreen(post));
      else if (act === 'shares') host.open(sharesScreen(post));
      else if (act === 'photo') host.open(photoScreen(post.images[0].imageUrl));
      else if (act === 'more') {
        if (!(await postMenu(post, host))) return;
        erased?.(post);
        host.back();
      } else if (act === 'older') {
        await attempt(async () => {
          const older = await diaryComments(post, comments[0].commentNo);
          comments = [...older.items.reverse(), ...comments];
          entry.comments.lastData = older.lastData;
          const under = page.scrollHeight - page.scrollTop;
          show();
          page.scrollTop = page.scrollHeight - under;
        });
      } else if (act === 'comment') {
        const c = comments.find((x) => x.commentNo === btn.closest<HTMLElement>('[data-no]')!.dataset.no)!;
        const can = commentMenu(c, post.avatarId, me);
        const pick = can[await choose('', can)];
        if (pick === 'Copy Text') copyText(c.content);
        else if (pick === 'Report Comment') await report(c.commentAvatarId, c.nickname, { kind: 'diary/comment', ref: c.commentNo, post: post.diaryNo });
        else if (pick === 'Comment') {
          line.value = `@${c.nickname} ${line.value}`;
          send.disabled = false;
          line.focus();
        } else if (pick === 'Delete Comment' && (await ask('Do you want to delete \nthis comment?')) && (await attempt(() => eraseComment(post, c.commentNo)))) await again();
      }
    });
    body.querySelector('form')!.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = line.value.trim();
      if (!text || send.disabled) return;
      send.disabled = true;
      const ok = await attempt(async () => {
        if ((await commentDiary(post, me, text)).blocked) throw new Error('Unable to write comments to this avatar.');
      });
      if (!ok) return void (send.disabled = false);
      line.value = '';
      await again();
      page.scrollTop = page.scrollHeight;
    });
  },
});

/** Rows of players under a number (`Diary2StampList_Cell1`), the newest first. */
const peopleScreen = <T>(
  post: DiaryPost,
  head: string,
  ask: (before?: string) => Promise<{ items: T[]; lastData: boolean }>,
  row: (r: T) => { no: string; aid: string; name: string; face: string; sticker?: number },
): Screen => ({
  title: '',
  look: 'lp-theme-diary',
  async draw(body, host) {
    const sheet = body.closest<HTMLElement>('.lp-screen')!;
    paint(sheet, post.avatarId);
    sheet.querySelector('h2')!.innerHTML = head;
    let { items, lastData } = await ask();
    const show = () => {
      body.innerHTML = `<div class="lp-dt">${items
        .map(row)
        .map((r) => `<button class="lp-dt-like" type="button" data-aid="${esc(r.aid)}">${face(resolveProfilePhotoUrl(r.face))}${r.sticker ? uiArt(`diary_deco_photoalbum_sticker_0${r.sticker}`) : ''}<b>${esc(r.name)}</b></button>`)
        .join('')}${lastData ? '' : RING}</div>`;
      openProfiles(body, host);
      onEnd(body, () =>
        attempt(async () => {
          const next = await ask(row(items[items.length - 1]).no);
          items = [...items, ...next.items];
          lastData = next.lastData;
          show();
        }),
      );
    };
    show();
  },
});
const likesScreen = (p: DiaryPost): Screen =>
  peopleScreen<DiaryLike>(p, `${uiArt('diary2_stamp_top')}${p.likeCount.toLocaleString()}`, (before) => diaryLikes(p, before), (l) => ({ no: l.likeNo, aid: l.likeAvatarId, name: l.nickname, face: l.obsProfileImagePath, sticker: l.likeType }));
const sharesScreen = (p: DiaryPost): Screen =>
  peopleScreen<DiaryShare>(p, `${uiArt('diary2_write_post_share_mini_icon')}${(p.scrapCount ?? 0).toLocaleString()}`, (before) => diaryShares(p, before), (s) => ({ no: s.scrapHistoryNo, aid: s.avatarId, name: s.avatarName, face: s.obsProfileImagePath }));

/** Opens one entry of a Diary, or says why it cannot be shown. */
export async function openEntry(host: ScreenHost, aid: string, no: string, picture: string): Promise<void> {
  await attempt(async () => {
    await diaryExists(aid, no);
    host.open(entryScreen(await diaryEntry(aid, no), resolveProfilePhotoUrl(picture)));
  });
}

/** The entries of a Diary. */
async function entries(page: HTMLElement, host: ScreenHost, aid: string, { erased, kept, picture }: { erased: (post: DiaryPost) => void; kept: Kept; picture: string | null }): Promise<void> {
  const me = host.game.aid();
  if (!kept.posts.length) {
    page.innerHTML = RING;
    kept.top = 0;
    if (!(await attempt(async () => ({ items: kept.posts, lastData: kept.last } = await diaryPosts(aid))))) return;
  }
  const more = () =>
    attempt(async () => {
      const next = await diaryPosts(aid, kept.posts[kept.posts.length - 1].diaryNo);
      kept.posts = [...kept.posts, ...next.items];
      kept.last = next.lastData;
      page.querySelector('[data-end]')?.remove();
      page.insertAdjacentHTML('beforeend', next.items.map((p) => postCard(p, picture)).join('') + (kept.last ? '' : RING));
      markCut(page);
      onEnd(page, more);
    });
  const draw = () => {
    page.innerHTML = kept.posts.length
      ? kept.posts.map((p) => postCard(p, picture)).join('') + (kept.last ? '' : RING)
      : emptyList('diary_no_contents_list', aid === me ? 'No entries.\nPress the button on the top right\nto make a new diary entry.' : 'No entries.');
    markCut(page);
    onEnd(page, more);
  };
  draw();
  page.closest('.lp-diary-home')!.scrollTop = kept.top;
  page.onclick = async (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const post = kept.posts.find((p) => p.diaryNo === btn.closest<HTMLElement>('[data-no]')?.dataset.no);
    if (!post) return;
    if (act === 'open') host.open(entryScreen(post, picture, { erased }));
    else if (act === 'comments') host.open(entryScreen(post, picture, { erased, typing: true }));
    else if (act === 'like') givePost(btn, post, me, draw);
    else if (act === 'original') await openShared(post, host, draw);
    else if (act === 'owner') host.game.profile(post.diaryScrap!.avatarId);
    else if (act === 'share') await sharePost(post, host, picture);
    else if (act === 'shares') host.open(sharesScreen(post));
    else if (act === 'more' && (await postMenu(post, host))) {
      erased(post);
      draw();
    }
  };
}

/** `[data-aid]` buttons open that player's profile. */
export function openProfiles(root: HTMLElement, host: ScreenHost): void {
  root.querySelectorAll<HTMLElement>('[data-aid]').forEach((b) =>
    b.addEventListener('click', () => host.game.profile(b.dataset.aid ?? '')),
  );
}
