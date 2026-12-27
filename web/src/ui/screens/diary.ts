import {
  bestPosts,
  commentDiary,
  diaryComments,
  diaryPosts,
  eraseDiary,
  guestbook,
  likeDiary,
  uploadDiaryPhoto,
  writeDiary,
  writeGuestbook,
  type DiaryPost,
} from '../../net/gameApi';
import { formatChatTime, resolveProfilePhotoUrl } from '../../net/socialApi';
import { art, ask, errorText, esc, icon, tell } from '../dom';
import { tabs, type Screen, type ScreenHost } from './host';

export const when = (ms: string): string => formatChatTime(Math.floor(Number(ms) / 1000));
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

function postCard(p: DiaryPost, me: string): string {
  return `
    <article class="lp-post" data-no="${esc(p.diaryNo)}">
      <header><strong>${esc(p.nickname)}</strong><time>${esc(when(p.regDate))}${p.openState === 'public' ? '' : ' · Private'}</time>
        ${p.avatarId === me ? `<button class="lp-link" type="button" data-act="erase">Delete</button>` : ''}
      </header>
      ${p.blind ? '<p class="sb-hint">Hidden Diary entry</p>' : `${p.images.map((i) => art(photo(i.imageUrl), 'lp-post-photo')).join('')}<p>${esc(p.content)}</p>`}
      <footer>
        <button type="button" data-act="like" aria-pressed="${p.myLikeType > 0}">${icon('diary2_profile_heart')}<span>${p.likeCount}</span></button>
        <button type="button" data-act="comments">${icon('home_380_icon_chat')}<span>${p.commentCount}</span></button>
      </footer>
    </article>`;
}

/** A player's Diary: entries and guestbook. */
export function diaryScreen(aid: string, name: string): Screen {
  return {
    title: 'Diary',
    draw(body, host) {
      body.innerHTML = '<div class="sb-subtabs"></div><div class="lp-diary"></div>';
      const [bar, page] = [...body.children] as HTMLElement[];
      tabs(
        bar,
        [
          ['diary', `${name}’s diary`],
          ['guest', 'Guestbook'],
        ],
        (id) => void (id === 'diary' ? entries(page, host, aid) : guests(page, host, aid)),
      );
    },
  };
}

async function entries(page: HTMLElement, host: ScreenHost, aid: string): Promise<void> {
  const me = host.game.aid();
  page.innerHTML = '<div class="sb-empty">Loading</div>';
  let posts: DiaryPost[] = [];
  let last = true;
  if (!(await attempt(async () => ({ items: posts, lastData: last } = await diaryPosts(aid))))) return;
  const draw = () => {
    page.innerHTML = `
      ${aid === me ? `<button class="lp-btn lp-btn-coral lp-write" type="button" data-act="write">Diary Entry</button>` : ''}
      ${posts.length ? posts.map((p) => postCard(p, me)).join('') : '<div class="sb-empty">No entries.</div>'}
      ${last ? '' : '<button class="lp-btn lp-btn-white" type="button" data-act="more">More</button>'}`;
  };
  draw();
  page.onclick = async (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!btn) return;
    const post = posts.find((p) => p.diaryNo === btn.closest<HTMLElement>('[data-no]')?.dataset.no);
    if (btn.dataset.act === 'write') host.open(writeScreen);
    else if (btn.dataset.act === 'more') {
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
    } else if (btn.dataset.act === 'erase') {
      if (!(await ask('If you delete your diary, all photos \nand comments will be deleted. \nAre you sure you want to delete it?'))) return;
      if (!(await attempt(() => eraseDiary(post)))) return;
      posts = posts.filter((p) => p !== post);
      draw();
    }
  };
}

const writeScreen: Screen = {
  title: 'Diary Entry',
  draw(body, host) {
    body.innerHTML = `
      <form class="lp-form">
        <textarea class="sb-input" name="text" rows="7" maxlength="2000" aria-label="Diary Entry" placeholder="Record your thoughts in your Diary♪"></textarea>
        <label class="sb-field">Photo <input type="file" name="photo" accept="image/png,image/jpeg,image/webp" /></label>
        <label class="lp-check"><input type="checkbox" name="secret" /> Only I can see this</label>
        <button class="lp-btn lp-btn-coral" type="submit">Post</button>
      </form>`;
    const form = body.querySelector('form')!;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const text = String(data.get('text') ?? '').trim();
      const file = data.get('photo');
      const picture = file instanceof File && file.size > 0 ? file : null;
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

function commentScreen(post: DiaryPost): Screen {
  return {
    title: 'Comment',
    async draw(body, host) {
      const { items } = await diaryComments(post);
      body.innerHTML = `
        <div class="lp-list lp-grow">${
          items.length
            ? items
                .map((c) => `<div class="lp-row lp-row-text"><button class="lp-link" type="button" data-aid="${esc(c.avatarId)}">${esc(c.nickname)}</button><p>${esc(c.content)}</p><time>${esc(when(c.regDate))}</time></div>`)
                .join('')
            : '<div class="sb-empty">There aren’t any comments yet!</div>'
        }</div>
        <form class="sb-chat-composer"><input class="sb-input" name="text" maxlength="300" placeholder="Write a comment…" aria-label="Write a comment…" /><button class="lp-btn lp-btn-green" type="submit">Send</button></form>`;
      openProfiles(body, host);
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
    const { items } = await guestbook(aid);
    page.innerHTML = `
      <form class="lp-form"><input class="sb-input" name="text" maxlength="300" placeholder="Write a message in the guestbook." aria-label="Write in Guestbook" />
        <div class="sb-btn-row"><label class="lp-check"><input type="checkbox" name="secret" /> Secret Message</label><button class="lp-btn lp-btn-green lp-btn-sm" type="submit">Send</button></div>
      </form>
      <div class="lp-list">${
        items.length
          ? items
              .map((g) => {
                const pic = resolveProfilePhotoUrl(g.obsProfileImagePath, '');
                return `<div class="lp-row lp-row-text"><span class="sb-ava-circle">${pic ? art(pic) : ''}</span><div><button class="lp-link" type="button" data-aid="${esc(g.guestAvtNo)}">${esc(g.guestNickname)}</button>${g.secret ? ' <small>Secret Message</small>' : ''}<p>${esc(g.content)}</p></div><time>${esc(when(g.regYmdt))}</time></div>`;
              })
              .join('')
          : '<div class="sb-empty">There are no messages \nin this guestbook yet.</div>'
      }</div>`;
    openProfiles(page, host);
    page.querySelector('form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(e.target as HTMLFormElement);
      const text = String(data.get('text') ?? '').trim();
      if (text && (await attempt(() => writeGuestbook(aid, host.game.aid(), text, Boolean(data.get('secret')))))) void guests(page, host, aid);
    });
  });
}

/** `[data-aid]` buttons open that player's profile. */
export function openProfiles(root: HTMLElement, host: ScreenHost): void {
  root.querySelectorAll<HTMLElement>('[data-aid]').forEach((b) =>
    b.addEventListener('click', () => {
      host.close();
      host.game.profile(b.dataset.aid ?? '');
    }),
  );
}

export const todaysBest: Screen = {
  title: 'Today’s Best',
  async draw(body, host) {
    const posts = await bestPosts();
    body.innerHTML = posts.length
      ? `<div class="lp-best">${posts.map((p, i) => `<button type="button" data-i="${i}">${art(photo(p.image))}<strong>${i + 1}. ${esc(p.postAvatarName)}</strong></button>`).join('')}</div>`
      : '<div class="sb-empty">No entries.</div>';
    body.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = posts[Number(b.dataset.i)];
        host.open(diaryScreen(p.postAvatarId, p.postAvatarName));
      }),
    );
  },
};
