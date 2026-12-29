/** The Guestbook tab of a Diary with its page to write in and the one to answer on. */
import { eraseGuestbook, eraseReply, guestbook, guestbookRead, replyGuestbook, writeGuestbook, type GuestbookReply, type GuestbookRow } from '../../net/gameApi';
import { fetchProfile } from '../../net/socialApi';
import { art, ask, attempt, choose, esc } from '../dom';
import { copyText, emptyList, onEnd, paint, report, RING, uiArt, visitDiary } from './diary';
import { donePage, NOT_SAVED } from './diaryWrite';
import type { Screen, ScreenHost } from './host';
import { when } from './shareCard';

/** What the menu of a message offers [S] `ShowDiaryGuestBookMenu` 0x1ea9964. Write Back does not answer the message (that is
 * "Reply"): it opens the Guestbook of who wrote it, so everyone but the writer has it. */
export function guestMenu(writer: string, owner: string, me: string): string[] {
  if (writer === me) return ['Copy Text', 'Delete Message'];
  return ['Copy Text', 'Report Message', ...(owner === me ? ['Delete Message'] : []), 'Write Back'];
}
/** And of an answer [S] `ShowDiaryGuestBookReplyMenu` 0x1ea2c4c. */
export const answerMenu = (writer: string, me: string): string[] => ['Copy Text', writer === me ? 'Delete Message' : 'Report Message'];

const whole = (path = ''): string => (path ? art(`/${path.replace(/^\//, '')}`) : '');

const answer = (r: GuestbookReply, menu: boolean): string => `
  <section data-answer="${esc(r.replyHistNo)}">${uiArt('diary_guestbook_ic_reply')}<b>${esc(r.replyNickname)}</b><time>${esc(when(r.regYmdt))}</time><p>${esc(r.content)}</p>
    ${menu ? `<button class="lp-guest-more" type="button" data-act="more" aria-label="More: ${esc(r.replyNickname)}">${uiArt('diary_guestbook_replybtn_more')}</button>` : ''}</section>`;

/** `Diary2Guestbook_cell2.plist`, `_cell3` for a secret message, `_cell_reply` for the answers. */
/** "Reply" stands under a message in one's own Guestbook until it has an answer [S] `NaDiaryGuestBookCell::InitReplyUI` 0x1d7fbd4. */
const row = (g: GuestbookRow, own: boolean, menu = true): string => `
  <article class="lp-guest" data-no="${esc(g.guestHistNo)}">
    <button class="lp-guest-body" type="button" data-act="who" aria-label="${esc(g.guestNickname)}">${whole(g.guestWholeProfile)}</button>
    <div><b>${g.secret ? uiArt('diary_guestbook_ic_secret') : ''}${esc(g.guestNickname)}</b><time>${esc(when(g.regYmdt))}</time>${g.secret ? '<small>Secret Message</small>' : ''}<p>${esc(g.content)}</p>
      ${own && !g.reply?.length ? `<button class="lp-guest-reply" type="button" data-act="answer">${uiArt('diary_guestbook_ic_reply')}Reply</button>` : ''}</div>
    ${menu ? `<button class="lp-guest-more" type="button" data-act="more" aria-label="More: ${esc(g.guestNickname)}">${uiArt('diary_guestbook_more')}</button>` : ''}
    ${(g.reply ?? []).map((r) => answer(r, menu)).join('')}
  </article>`;

/** `NaDiaryGuestBook`: `Diary2Guestbook_Edt_tx.plist`, `Diary2Guestbook_WriteSecret.plist`. */
export function guestWriteScreen(owner: string): Screen {
  let text = '';
  let secret = false;
  return donePage({
    title: 'New Message',
    paint: (el) => paint(el, owner),
    html: () => `
      <textarea maxlength="1000" placeholder="Write your message here." aria-label="Write your message here."></textarea>
      <div class="lp-guest-secret"><button type="button" aria-pressed="false">${uiArt('diary_guestbook_write_secret01')}<span>Make this a secret message</span></button></div>`,
    ready: () => Boolean(text.trim()),
    question: () => (text ? NOT_SAVED : ''),
    save: (host) => writeGuestbook(owner, host.game.aid(), text.trim(), secret),
    wire(page, _host, show) {
      const words = page.querySelector('textarea')!;
      words.addEventListener('input', () => {
        text = words.value;
        show();
      });
      const lock = page.querySelector<HTMLButtonElement>('.lp-guest-secret button')!;
      lock.addEventListener('click', () => {
        secret = !secret;
        lock.setAttribute('aria-pressed', String(secret));
        lock.querySelector('img')?.replaceWith(document.createRange().createContextualFragment(uiArt(`diary_guestbook_write_secret0${secret ? 2 : 1}`)));
      });
      words.focus({ preventScroll: true });
    },
  });
}

/** `NaDiaryGuestBookReplyEdit`: the message with its answers, and the line to write one under it. */
const answerScreen = (owner: string, g: GuestbookRow): Screen => ({
  title: 'Reply',
  look: 'lp-theme-diary',
  draw(body, host) {
    paint(body.closest<HTMLElement>('.lp-screen')!, owner);
    body.innerHTML = `
      <div class="lp-diary lp-dt lp-guest-page">${row(g, false, false)}</div>
      <form class="lp-dt-write"><input name="text" maxlength="150" autocomplete="off" placeholder="Write a comment…" aria-label="Write a comment…" /><button type="submit" disabled>Send</button></form>`;
    const line = body.querySelector('input')!;
    const send = body.querySelector<HTMLButtonElement>('.lp-dt-write button')!;
    line.addEventListener('input', () => (send.disabled = !line.value.trim()));
    body.querySelector('form')!.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (send.disabled) return;
      send.disabled = true;
      if (await attempt(() => replyGuestbook(owner, host.game.aid(), g.guestHistNo, line.value.trim()))) host.back();
      else send.disabled = false;
    });
    line.focus({ preventScroll: true });
  },
});

/** `seen` is called once the owner has read the messages. */
export async function guests(page: HTMLElement, host: ScreenHost, owner: string, seen: () => void): Promise<void> {
  const me = host.game.aid();
  page.innerHTML = RING;
  await attempt(async () => {
    const [first, mine] = await Promise.all([guestbook(owner), fetchProfile(me)]);
    let { items, lastData } = first;
    if (owner === me) void guestbookRead(owner).then(seen, () => undefined);
    const rows = (list: readonly GuestbookRow[]) => `${list.map((g) => row(g, owner === me)).join('')}${lastData ? '' : RING}`;
    page.innerHTML = `
      <div class="lp-guest lp-guest-write"><span class="lp-guest-body">${whole(mine.wholeBody)}</span><div><b>${esc(mine.name)}</b><button type="button" data-act="write">Write your message here.</button></div></div>
      ${items.length ? rows(items) : emptyList('diary_no_contents_guestbook', `There are no messages \nin this guestbook yet.${owner === me ? '' : ' \nBe the first to write one!'}`)}`;
    const more = () =>
      attempt(async () => {
        const next = await guestbook(owner, items[items.length - 1].guestHistNo);
        items = [...items, ...next.items];
        lastData = next.lastData;
        page.querySelector('[data-end]')?.remove();
        page.insertAdjacentHTML('beforeend', rows(next.items));
        onEnd(page, more);
      });
    onEnd(page, more);
    page.onclick = async (e) => {
      const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'write') return host.open(guestWriteScreen(owner));
      const g = items.find((x) => x.guestHistNo === (e.target as Element).closest<HTMLElement>('[data-no]')?.dataset.no);
      if (!g || !act) return;
      if (act === 'who') return host.game.profile(g.guestAvtNo);
      if (act === 'answer') return host.open(answerScreen(owner, g));
      const reply = g.reply?.find((r) => r.replyHistNo === (e.target as Element).closest<HTMLElement>('[data-answer]')?.dataset.answer);
      const can = reply ? answerMenu(reply.replyAvtNo, me) : guestMenu(g.guestAvtNo, owner, me);
      const pick = can[await choose('', can)];
      if (pick === 'Copy Text') copyText((reply ?? g).content);
      else if (pick === 'Write Back') await visitDiary(host, g.guestAvtNo, 'guestbook');
      else if (pick === 'Report Message') {
        if (reply) await report(reply.replyAvtNo, reply.replyNickname, { kind: 'guestbookreply', ref: reply.replyHistNo, host: owner, parent: g.guestHistNo });
        else await report(g.guestAvtNo, g.guestNickname, { kind: 'guestbook', ref: g.guestHistNo, host: owner });
      } else if (pick === 'Delete Message' && (await ask('Do you want to delete \nthis message?'))) {
        if (await attempt(() => (reply ? eraseReply(owner, reply.replyHistNo) : eraseGuestbook(owner, g.guestHistNo)))) void guests(page, host, owner, seen);
      }
    };
  });
}
