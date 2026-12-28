import {
  bestPosts,
  canShare,
  commentDiary,
  diaryAlbum,
  diaryEntry,
  diaryComments,
  diaryIntro,
  diarySkin,
  diarySkins,
  diaryPosts,
  eraseComment,
  eraseDiary,
  eraseGuestbook,
  eraseReply,
  guestbook,
  likeDiary,
  loadAbout,
  replyGuestbook,
  saveDiaryIntro,
  shareDiary,
  uploadDiaryPhoto,
  writeDiary,
  writeGuestbook,
  type DiaryIntro,
  type BestPost,
  type DiaryPost,
} from '../../net/gameApi';
import { fetchProfile, formatChatTime, resolveProfilePhotoUrl } from '../../net/socialApi';
import { sendReport, type Subject } from '../../net/safety';
import { art, ask, choose, errorText, esc, face, icon, tell } from '../dom';
import { reportAvatar } from '../report';
import { type Screen, type ScreenHost } from './host';
import { avatarPicScreen } from './avatarPic';

/** `7h` for a day, then the date. */
export function when(ms: string): string {
  const minutes = Math.floor((Date.now() - Number(ms)) / 60_000);
  if (minutes >= 0 && minutes < 60) return `${Math.max(1, minutes)}m`;
  return minutes >= 0 && minutes < 1440 ? `${Math.floor(minutes / 60)}h` : formatChatTime(Math.floor(Number(ms) / 1000));
}
const photo = (path: string): string => (/^https?:/.test(path) ? path : `/${path.replace(/^\//, '')}`);
/** Runs an action from a button; a refusal shows the original's message. */
const attempt = async (run: () => Promise<unknown>): Promise<boolean> => {
  try {
    await run();
    return true;
  } catch (err) {
    await tell(errorText(err));
    return false;
  }
};

/** The entry a post shares, or the note that it is gone. */
function shared(p: DiaryPost): string {
  const s = p.diaryScrap;
  if (!s) return '';
  if (s.status !== 0) return '<blockquote class="lp-scrap">This diary has been deleted.</blockquote>';
  return `<blockquote class="lp-scrap">${s.imageLocationType !== 'none' && s.imageUrl ? art(photo(s.imageUrl), 'lp-post-photo') : ''}<button class="lp-link" type="button" data-act="original">${esc(s.avatarName)}</button><p>${esc(s.content)}</p></blockquote>`;
}

const report = (aid: string, name: string, subject: Subject): Promise<boolean> => reportAvatar(aid, name, (c) => sendReport(aid, subject, c));

function postCard(p: DiaryPost, me: string, picture: string | null): string {
  const more = p.avatarId === me ? 'erase' : 'report';
  return `
    <article class="lp-post" data-no="${esc(p.diaryNo)}">
      <header>${face(picture)}<strong>${esc(p.nickname)}</strong><time>${esc(when(p.regDate))}${p.openState === 'public' ? '' : ' · Private'}</time></header>
      ${p.blind ? '<p class="sb-hint">Hidden Diary entry</p>' : `${p.images.map((i) => art(photo(i.imageUrl), 'lp-post-photo')).join('')}${p.content ? `<p>${esc(p.content)}</p>` : ''}${shared(p)}`}
      <footer>
        <button type="button" data-act="like" aria-pressed="${p.myLikeType > 0}" aria-label="Like">${uiArt('btn_list_like01')}<span>${p.likeCount || ''}</span></button>
        <button type="button" data-act="comments" aria-label="Comment">${uiArt('btn_list_comment01')}<span>${p.commentCount || ''}</span></button>
        ${p.avatarId !== me && p.openState === 'public' && !p.blind ? `<button type="button" data-act="share" aria-label="Share">${uiArt('btn_list_share01')}<span>${p.scrapCount || ''}</span></button>` : ''}
        <button type="button" data-act="${more}" aria-label="${more === 'erase' ? 'Delete' : 'Report'}">${uiArt('btn_list_more01')}</button>
      </footer>
    </article>`;
}

const uiArt = (name: string): string => art(`/ui_assets/UIImage_hd/${name}.png`);

const DIARY_TABS = [
  ['list', 'Diary'],
  ['thumbnail', 'Photo'],
  ['guestbook', 'Guestbook'],
  ['profile', 'Profile'],
] as const;

/** The original's counter line (`NaDiaryIntroduceData::RefreshDiaryPostInfo`; strings 3031, 3047, 3046). */
export const counters = (d: Pick<DiaryIntro, 'diaryCount' | 'totalVisitor' | 'todayVisitor'>): string =>
  `Posts ${d.diaryCount}   Total ${d.totalVisitor}   Today ${d.todayVisitor}`;

/** A player's Diary: picture, title, introduction and counters over the four tabs (`Diary2Main_profile`, `Diary2Main_cell2_tab`). */
export function diaryScreen(aid: string, name: string, tab: string = DIARY_TABS[0][0]): Screen {
  return {
    title: 'Diary',
    bare: true,
    async draw(body, host) {
      const own = aid === host.game.aid();
      const [intro, player] = await Promise.all([diaryIntro(aid), fetchProfile(aid)]);
      const skin = await diarySkin(intro.skinId || undefined).catch(() => ({}) as Record<number, string>);
      for (const [name, part] of [['', 1], ['-icon', 2], ['-title', 5], ['-text', 7], ['-on', 10], ['-off', 11], ['-name', 12], ['-count', 8]] as const) {
        if (/^#[0-9a-f]{6}$/i.test(skin[part] ?? '')) body.style.setProperty(`--skin${name}`, skin[part]);
      }
      const pic = resolveProfilePhotoUrl(player.obsProfileImagePath, player.profileImageUrl);
      body.innerHTML = `
        <section class="lp-sheet lp-screen lp-theme-diary lp-diary-home" aria-label="Diary">
        <header class="lp-diary-top">
          <button class="lp-diary-back" type="button" aria-label="Back">${icon('btn_back01')}</button>
          ${own ? `<button class="lp-diary-new" type="button" aria-label="Diary Entry">${icon('btn_new01')}</button>` : ''}
          <span class="lp-diary-pic">${pic ? art(pic) : ''}</span>
          ${own ? `<button class="lp-diary-set" type="button" aria-label="Diary Intro Settings">${icon('btn_setting01')}</button>` : ''}
          <h3>${esc(intro.diaryName || name)}</h3>
          ${intro.introduce ? `<p>${esc(intro.introduce)}</p>` : ''}
          <small>${counters(intro)}</small>
        </header>
        <nav class="lp-diary-tabs">${DIARY_TABS.map(([id, label]) => `<button type="button" data-id="${id}" aria-label="${label}">${icon(`btn_tab_${id}`)}</button>`).join('')}</nav>
        <div class="lp-diary"></div></section>`;
      body.querySelector('.lp-diary-back')!.addEventListener('click', () => host.back());
      body.querySelector('.lp-diary-new')?.addEventListener('click', () => host.open(writeScreen()));
      body.querySelector('.lp-diary-set')?.addEventListener('click', () => host.open(introScreen(intro)));
      const erased = () => {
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
        if (id === 'list') void entries(page, host, aid, { erased, picture: pic });
        else if (id === 'thumbnail') void album(page, host, aid, pic);
        else if (id === 'guestbook') void guests(page, host, aid);
        else void about(page, aid, player);
      };
      buttons.forEach((b) => b.addEventListener('click', () => pick(b.dataset.id!)));
      pick(tab);
    },
  };
}

/** Diary Title and Self-Introduction (`Diary2setting_introduction`). */
const introScreen = (intro: DiaryIntro): Screen => ({
  title: 'Diary Intro Settings',
  look: 'lp-theme-diary',
  draw(body, host) {
    body.innerHTML = `
      <form class="lp-form">
        <label class="sb-field">Diary Title<input class="sb-input" name="title" maxlength="64" required value="${esc(intro.diaryName)}" /></label>
        <label class="sb-field">Self-Introduction<textarea class="sb-input" name="intro" rows="6" maxlength="200">${esc(intro.introduce)}</textarea></label>
        <p class="sb-hint">Exchange of LINE IDs or other personal information is forbidden. Users who violate this rule will face punitive measures.</p>
        <button class="lp-btn lp-btn-coral" type="submit">SAVE</button>
        <button class="lp-btn lp-btn-white" type="button" data-design>Change Diary Design</button>
      </form>`;
    const form = body.querySelector('form')!;
    body.querySelector('[data-design]')!.addEventListener('click', () => host.open(designScreen(intro.skinId || 'default')));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const title = String(data.get('title')).trim();
      if (!title) await tell('Please enter a title.');
      else if (await attempt(() => saveDiaryIntro(host.game.aid(), { diaryName: title, introduce: String(data.get('intro')).trim() }))) host.back();
    });
  },
});

/** The designs three in a row, each in its own colour (`Diary2setting_skin_cell.plist`). */
const designScreen = (now: string): Screen => ({
  title: 'Change Diary Design',
  look: 'lp-theme-diary',
  async draw(body, host) {
    const ids = await diarySkins();
    const colours = await Promise.all(ids.map((id) => diarySkin(id).then((s) => s[1], () => '')));
    body.innerHTML = `<div class="lp-designs">${ids
      .map((id, i) => `<button type="button" data-id="${esc(id)}" aria-pressed="${id === now}" aria-label="Design ${i + 1}" style="--skin:${/^#[0-9a-f]{6}$/i.test(colours[i]) ? colours[i] : '#ccc'}"></button>`)
      .join('')}</div>`;
    body.querySelectorAll<HTMLElement>('[data-id]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!(await attempt(() => saveDiaryIntro(host.game.aid(), { skinId: b.dataset.id! })))) return;
        body.querySelectorAll('[data-id]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      }),
    );
  },
});

async function album(page: HTMLElement, host: ScreenHost, aid: string, picture: string | null): Promise<void> {
  page.innerHTML = '<div class="sb-empty">Loading</div>';
  let posts: DiaryPost[] = [];
  let last = true;
  const more = () =>
    attempt(async () => {
      const next = await diaryAlbum(aid, posts[posts.length - 1]?.diaryNo);
      posts = [...posts, ...next.items];
      last = next.lastData;
    });
  const draw = () => {
    page.innerHTML = posts.length
      ? `<div class="lp-album">${posts
          .map((p, i) => {
            const image = p.blind ? '' : p.images[0]?.imageUrl || p.diaryScrap?.imageUrl || '';
            return `<button type="button" data-i="${i}" aria-label="Diary Entry">${image ? art(photo(image)) : uiArt('diary_photo_default_small')}</button>`;
          })
          .join('')}</div>${last ? '' : '<button class="lp-btn lp-btn-white" type="button" data-more>More</button>'}`
      : '<div class="sb-empty">No entries.</div>';
  };
  if (!(await more()) || !page.isConnected) return;
  draw();
  page.onclick = async (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('button');
    if (btn?.dataset.i) host.open(entryScreen(posts[Number(btn.dataset.i)], picture));
    else if (btn && (await more())) draw();
  };
}

const entryScreen = (post: DiaryPost, picture: string | null): Screen => ({
  title: 'Diary',
  look: 'lp-theme-diary',
  draw(body, host) {
    body.innerHTML = '<div class="lp-diary"></div>';
    void entries(body.firstElementChild as HTMLElement, host, post.avatarId, { only: post, erased: () => host.back(), picture });
  },
});

/** Opens one entry of a Diary, or says why it cannot be shown. */
export async function openEntry(host: ScreenHost, aid: string, no: string, picture: string): Promise<void> {
  await attempt(async () => host.open(entryScreen(await diaryEntry(aid, no), resolveProfilePhotoUrl(picture))));
}

/** What the player tells about themselves (`Diary2_ProfileCell_info`); fields marked private come empty from the server. */
async function about(page: HTMLElement, aid: string, player: { name: string; intro?: string }): Promise<void> {
  page.innerHTML = '<div class="sb-empty">Loading</div>';
  await attempt(async () => {
    const a = await loadAbout(aid);
    const rows = [
      ['location', 'Location', a.location],
      ['gender', 'Gender', a.sex],
      ['birthday', 'Birthday', a.birthDay],
      ['blood', 'Blood Type', a.bloodType],
      ['occupation', 'Occupation', a.job],
    ].filter((r) => r[2]);
    page.innerHTML = `<div class="lp-post lp-aboutme"><h3>${esc(player.name)}</h3>${player.intro ? `<p>${esc(player.intro)}</p>` : ''}${rows
      .map(([key, label, value]) => `<div title="${label}">${icon(`diary_profile_icon_${key}`)}<span>${esc(value)}</span></div>`)
      .join('')}</div>`;
  });
}

/** The entries of a Diary, or `only` one of them. */
async function entries(page: HTMLElement, host: ScreenHost, aid: string, { only, erased, picture }: { only?: DiaryPost; erased: () => void; picture: string | null }): Promise<void> {
  const me = host.game.aid();
  page.innerHTML = '<div class="sb-empty">Loading</div>';
  let posts: DiaryPost[] = only ? [only] : [];
  let last = true;
  if (!only && !(await attempt(async () => ({ items: posts, lastData: last } = await diaryPosts(aid))))) return;
  const draw = () => {
    page.innerHTML = `
      ${posts.length ? posts.map((p) => postCard(p, me, picture)).join('') : '<div class="sb-empty">No entries.</div>'}
      ${last ? '' : '<button class="lp-btn lp-btn-white" type="button" data-act="more">More</button>'}`;
  };
  draw();
  page.onclick = async (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!btn) return;
    const post = posts.find((p) => p.diaryNo === btn.closest<HTMLElement>('[data-no]')?.dataset.no);
    if (btn.dataset.act === 'more') {
      await attempt(async () => {
        const next = await diaryPosts(aid, posts[posts.length - 1].diaryNo);
        posts = [...posts, ...next.items];
        last = next.lastData;
      });
      draw();
    } else if (!post) return;
    else if (btn.dataset.act === 'comments') host.open(commentScreen(post));
    else if (btn.dataset.act === 'like') {
      const on = post.myLikeType === 0;
      if (!(await attempt(() => likeDiary(post, me, on ? 1 : 0)))) return;
      post.myLikeType = on ? 1 : 0;
      post.likeCount += on ? 1 : -1;
      draw();
    } else if (btn.dataset.act === 'report') void report(post.avatarId, post.nickname, { kind: 'diary', ref: post.diaryNo });
    else if (btn.dataset.act === 'original') host.open(diaryScreen(post.diaryScrap!.avatarId, post.diaryScrap!.avatarName));
    else if (btn.dataset.act === 'share') {
      if (!(await canShare(post).catch(() => false))) await tell('An error has occurred. Please try again.');
      else host.open(shareScreen(post));
    } else if (btn.dataset.act === 'erase') {
      if (!(await ask('If you delete your diary, all photos \nand comments will be deleted. \nAre you sure you want to delete it?'))) return;
      if (!(await attempt(() => eraseDiary(post)))) return;
      posts = posts.filter((p) => p !== post);
      draw();
      erased();
    }
  };
}

const shareScreen = (post: DiaryPost): Screen => ({
  title: 'Share',
  draw(body, host) {
    body.innerHTML = `
      <form class="lp-form">
        <textarea class="sb-input" name="text" rows="4" maxlength="2000" aria-label="Diary Entry" placeholder="Record your thoughts in your Diary♪"></textarea>
        <blockquote class="lp-scrap">${post.images.map((i) => art(photo(i.imageUrl), 'lp-post-photo')).join('')}<strong>${esc(post.nickname)}</strong><p>${esc(post.content)}</p></blockquote>
        <button class="lp-btn lp-btn-coral" type="submit">Share</button>
      </form>`;
    body.querySelector('form')!.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = String(new FormData(e.target as HTMLFormElement).get('text') ?? '').trim();
      if (await attempt(() => shareDiary(post, host.game.aid(), text))) host.back();
    });
  },
});

const writeScreen = (): Screen => {
  /** Kept while the Avatar Pic screen is open; `pic` is its picture or a photo. */
  let draft = '';
  let secret = false;
  let pic: Blob | null = null;
  return {
    title: 'Diary Entry',
    draw(body, host) {
      body.innerHTML = `
        <form class="lp-form">
          <textarea class="sb-input" name="text" rows="7" maxlength="2000" aria-label="Diary Entry" placeholder="Record your thoughts in your Diary♪"></textarea>
          <label class="sb-field">Photo <input type="file" name="photo" accept="image/png,image/jpeg,image/webp" /></label>
          <button class="lp-write-pic" type="button" data-pic>${art('/ui_assets/UIImage_hd/diary_write_post_pose.png')}Avatar Pic</button>
          <figure class="lp-write-shown" hidden></figure>
          <label class="lp-check"><input type="checkbox" name="secret" /> Only I can see this</label>
          <button class="lp-btn lp-btn-coral" type="submit">Post</button>
        </form>`;
      const form = body.querySelector('form')!;
      const words = form.querySelector('textarea')!;
      const only = form.querySelector<HTMLInputElement>('[name="secret"]')!;
      const file = form.querySelector<HTMLInputElement>('[name="photo"]')!;
      const shown = form.querySelector<HTMLElement>('.lp-write-shown')!;
      words.value = draft;
      only.checked = secret;
      const show = () => {
        shown.hidden = !pic;
        shown.replaceChildren();
        if (!pic) return;
        const img = new Image();
        img.alt = 'Photo';
        img.src = URL.createObjectURL(pic);
        img.onload = () => URL.revokeObjectURL(img.src);
        shown.append(img);
      };
      show();
      // One picture for an entry: the later choice counts.
      file.addEventListener('change', () => {
        pic = file.files?.[0] ?? null;
        show();
      });
      form.querySelector('[data-pic]')!.addEventListener('click', () => {
        draft = words.value;
        secret = only.checked;
        host.open(avatarPicScreen(async (made, h) => {
          pic = made;
          h.back();
        }));
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = new FormData(form);
        const text = String(data.get('text') ?? '').trim();
        const picture = pic;
        if (!text && !picture) return;
        const send = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
        send.disabled = true;
        const aid = host.game.aid();
        const ok = await attempt(async () => {
          const url = picture ? await uploadDiaryPhoto(aid, picture) : '';
          await writeDiary(aid, text, data.get('secret') ? 'private' : 'public', url);
        });
        send.disabled = false;
        if (ok) host.back();
      });
    },
  };
};

function commentScreen(post: DiaryPost): Screen {
  return {
    title: 'Comment',
    async draw(body, host) {
      const me = host.game.aid();
      const { items } = await diaryComments(post);
      body.innerHTML = `
        <div class="lp-list lp-grow">${
          items.length
            ? items
                .map((c) => `<div class="lp-row lp-row-text"><button class="lp-link" type="button" data-aid="${esc(c.avatarId)}">${esc(c.nickname)}</button><p>${esc(c.content)}</p><time>${esc(when(c.regDate))}</time>${c.avatarId === me || post.avatarId === me ? `<button class="lp-link" type="button" data-erase="${esc(c.commentNo)}">Delete</button>` : ''}${c.avatarId === me ? '' : `<button class="lp-link" type="button" data-report="${esc(c.commentNo)}">Report</button>`}</div>`)
                .join('')
            : '<div class="sb-empty">There aren’t any comments yet!</div>'
        }</div>
        <form class="sb-chat-composer"><input class="sb-input" name="text" maxlength="300" placeholder="Write a comment…" aria-label="Write a comment…" /><button class="lp-btn lp-btn-green" type="submit">Send</button></form>`;
      openProfiles(body, host);
      body.querySelectorAll<HTMLElement>('[data-erase]').forEach((b) =>
        b.addEventListener('click', async () => {
          if ((await ask('Delete Comment')) && (await attempt(() => eraseComment(post, b.dataset.erase!)))) host.show();
        }),
      );
      body.querySelectorAll<HTMLElement>('[data-report]').forEach((b) =>
        b.addEventListener('click', () => {
          const c = items.find((x) => x.commentNo === b.dataset.report)!;
          void report(c.avatarId, c.nickname, { kind: 'diary/comment', ref: c.commentNo, post: post.diaryNo });
        }),
      );
      body.querySelector('form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const text = String(new FormData(e.target as HTMLFormElement).get('text') ?? '').trim();
        if (text && (await attempt(() => commentDiary(post, host.game.aid(), text)))) host.show();
      });
    },
  };
}

async function guests(page: HTMLElement, host: ScreenHost, aid: string): Promise<void> {
  page.onclick = null;
  page.innerHTML = '<div class="sb-empty">Loading</div>';
  await attempt(async () => {
    const me = host.game.aid();
    const [{ items }, mine] = await Promise.all([guestbook(aid), fetchProfile(me)]);
    const whole = (path?: string) => `<span class="lp-guest-body">${path ? art(path) : ''}</span>`;
    page.innerHTML = `
      <form class="lp-guest lp-guest-write">
        ${whole(mine.wholeBody)}
        <div><b>${esc(mine.name)}</b><textarea name="text" maxlength="300" placeholder="Write your message here." aria-label="Write in Guestbook"></textarea>
          <p><label><input type="checkbox" name="secret" />Make this a secret message</label><button type="submit">Send</button></p></div>
      </form>
      ${
        items
          .map(
            (g) => `<article class="lp-guest">
              <button class="lp-guest-body" type="button" data-aid="${esc(g.guestAvtNo)}" aria-label="${esc(g.guestNickname)}">${g.guestWholeProfile ? art(`/${g.guestWholeProfile.replace(/^\//, '')}`) : ''}</button>
              <div><b>${g.secret ? uiArt('diary_guestbook_ic_secret') : ''}${esc(g.guestNickname)}</b><time>${esc(when(g.regYmdt))}</time>${g.secret ? '<small>Secret Message</small>' : ''}<p>${esc(g.content)}</p>
              ${aid === me || g.guestAvtNo === me ? `<button class="lp-guest-reply" type="button" data-reply="${esc(g.guestHistNo)}">${uiArt('diary_guestbook_ic_reply')}Reply</button>` : ''}</div>
              <button class="lp-guest-more" type="button" data-more="${esc(g.guestHistNo)}" aria-label="More"></button>
              ${(g.reply ?? [])
                .map((r) => `<section>${uiArt('diary_guestbook_ic_reply')}<b>${esc(r.replyNickname)}</b><time>${esc(when(r.regYmdt))}</time><p>${esc(r.content)}</p><button class="lp-guest-more" type="button" data-more="${esc(r.replyHistNo)}" data-parent="${esc(g.guestHistNo)}" aria-label="More"></button></section>`)
                .join('')}
            </article>`,
          )
          .join('') || `<div class="lp-guest-none">${uiArt('diary_no_contents_guestbook')}There are no messages \nin this guestbook yet.</div>`
      }`;
    openProfiles(page, host);
    const again = (ok: boolean) => ok && void guests(page, host, aid);
    const on = (key: string, run: (e: HTMLElement) => Promise<boolean>) =>
      page.querySelectorAll<HTMLElement>(`[data-${key}]`).forEach((b) => b.addEventListener('click', () => void run(b).then(again)));
    on('reply', async (b) => {
      host.open(answerScreen(aid, b.dataset.reply!));
      return false;
    });
    on('more', async (b) => {
      const entry = items.find((g) => g.guestHistNo === (b.dataset.parent ?? b.dataset.more))!;
      const reply = b.dataset.parent ? entry.reply?.find((r) => r.replyHistNo === b.dataset.more) : undefined;
      const writer = reply?.replyAvtNo ?? entry.guestAvtNo;
      const can = [...(aid === me || writer === me ? ['Delete'] : []), ...(writer === me ? [] : ['Report'])];
      const pick = can[await choose('', can)];
      if (pick === 'Delete') {
        if (!(await ask('Do you want to delete \nthis message?'))) return false;
        return attempt(() => (reply ? eraseReply(aid, reply.replyHistNo) : eraseGuestbook(aid, entry.guestHistNo)));
      }
      if (pick !== 'Report') return false;
      if (reply) await report(writer, reply.replyNickname, { kind: 'guestbookreply', ref: reply.replyHistNo, host: aid, parent: entry.guestHistNo });
      else await report(writer, entry.guestNickname, { kind: 'guestbook', ref: entry.guestHistNo, host: aid });
      return false;
    });
    page.querySelector('form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(e.target as HTMLFormElement);
      const text = String(data.get('text') ?? '').trim();
      if (text && (await attempt(() => writeGuestbook(aid, host.game.aid(), text, Boolean(data.get('secret')))))) void guests(page, host, aid);
    });
  });
}

const answerScreen = (host: string, entry: string): Screen => ({
  title: 'Write Back',
  draw(body, screens) {
    body.innerHTML = '<form class="lp-form"><textarea class="sb-input" name="text" rows="4" maxlength="300" aria-label="Write Back"></textarea><button class="lp-btn lp-btn-green" type="submit">Send</button></form>';
    body.querySelector('form')!.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = String(new FormData(e.target as HTMLFormElement).get('text') ?? '').trim();
      if (text && (await attempt(() => replyGuestbook(host, screens.game.aid(), entry, text)))) screens.back();
    });
  },
});

/** `[data-aid]` buttons open that player's profile. */
export function openProfiles(root: HTMLElement, host: ScreenHost): void {
  root.querySelectorAll<HTMLElement>('[data-aid]').forEach((b) =>
    b.addEventListener('click', () => host.game.profile(b.dataset.aid ?? '')),
  );
}

export const todaysBest: Screen = {
  title: 'Today’s Best',
  look: 'lp-theme-hotpost',
  async draw(body, host) {
    const posts = await bestPosts();
    let mode: 'list' | 'album' = 'album';
    const show = () => {
      const tab = (id: typeof mode, label: string) =>
        `<button type="button" data-mode="${id}" aria-label="${label}" aria-pressed="${mode === id}">${uiArt(`today_hot_post_mu_${id}_icon_${mode === id ? 'on' : 'off'}`)}</button>`;
      const picture = (p: BestPost) => (p.image ? art(photo(p.image)) : uiArt('diary_photo_default'));
      body.innerHTML = `
        <nav class="lp-best-modes">${tab('list', 'List')}${tab('album', 'Photo')}</nav>
        ${
          !posts.length
            ? '<div class="sb-empty">No entries.</div>'
            : mode === 'album'
              ? `<div class="lp-album">${posts.map((p, i) => `<button type="button" data-i="${i}" aria-label="${i + 1}. ${esc(p.postAvatarName)}">${picture(p)}</button>`).join('')}</div>`
              : `<div class="lp-diary">${posts
                  .map((p, i) => `<button class="lp-post" type="button" data-i="${i}"><header>${face(p.icnImage && `/${p.icnImage}`)}<strong>${esc(p.postAvatarName)}</strong></header><span class="lp-post-photo">${picture(p)}</span>${p.description ? `<p>${esc(p.description)}</p>` : ''}</button>`)
                  .join('')}</div>`
        }`;
      body.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) =>
        b.addEventListener('click', () => {
          mode = b.dataset.mode as typeof mode;
          show();
        }),
      );
      body.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
        b.addEventListener('click', () => {
          const p = posts[Number(b.dataset.i)];
          host.open(diaryScreen(p.postAvatarId, p.postAvatarName));
        }),
      );
    };
    show();
  },
};
