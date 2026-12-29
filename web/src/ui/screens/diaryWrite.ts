/** The page to write an entry or to change one [S] `NaDiaryPostEdit`, `Diary2WritePost.plist`. */
import { modifyDiary, shareDiary, uploadDiaryPhoto, writeDiary, type DiaryPost } from '../../net/gameApi';
import { art, ask, attempt, icon, tell, whileBusy } from '../dom';
import { avatarPicScreen } from './avatarPic';
import { type Screen, type ScreenHost } from './host';
import { photo, sharePicture } from './photo';
import { markCut } from './shareCard';

type Source = '' | 'camera' | 'picture' | 'pose';
/** From left to right, as in the layout. */
const TOOLS = [
  ['camera', 'Camera'],
  ['picture', 'Photo'],
  ['pose', 'Avatar Pic'],
  ['line', 'LINE Camera'],
  ['share', 'Share'],
] as const;

export interface Writing {
  /** The own entry to change. */
  entry?: DiaryPost;
  /** Another player's entry to share. */
  share?: DiaryPost;
  /** The shared entry under the text; it stays as it is, and the page has no tools for pictures [S] `NaDiaryPostScrapEdit`. */
  card?: string;
}

export interface DonePage {
  title: string;
  /** Gives the page its Diary's colours. */
  paint(el: HTMLElement): void;
  className?: string;
  html(): string;
  /** `show` puts the Done button right again. */
  wire(page: HTMLElement, host: ScreenHost, show: () => void): void;
  /** Whether Done can be pressed. */
  ready(): boolean;
  /** Asked before leaving with something not saved. */
  question?(): string;
  /** On success the page closes. */
  save(host: ScreenHost): Promise<unknown>;
}

export const NOT_SAVED = 'The information you have entered \nhas not been saved. Continue?';

/** A page with a cross at its left and Done at its right [S] `NaDiaryDataMgr::MakeTopViewInfo` 0x1e63724, cases 6, 7, 9, 11, 14, 15. */
export const donePage = (o: DonePage): Screen => ({
  title: o.title,
  bare: true,
  draw(body, host) {
    body.innerHTML = `
      <section class="lp-sheet lp-screen lp-theme-diary lp-dw ${o.className ?? ''}" aria-label="${o.title}">
        <header class="lp-sheet-head"><button type="button" data-x aria-label="Close">${icon('btn_close01')}</button><h2>${o.title}</h2><button type="button" data-done>Done</button></header>
        ${o.html()}
      </section>`;
    const page = body.querySelector<HTMLElement>('.lp-dw')!;
    const done = page.querySelector<HTMLButtonElement>('[data-done]')!;
    o.paint(page);
    const show = () => void (done.disabled = !o.ready());
    const leave = async () => {
      const question = o.question?.();
      if (!question || (await ask(question))) host.back();
    };
    page.querySelector('[data-x]')!.addEventListener('click', () => void leave());
    page.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // the host would leave without asking
      void leave();
    });
    done.addEventListener('click', async () => {
      if (await attempt(() => whileBusy(() => o.save(host)))) host.back();
    });
    o.wire(page, host, show);
    show();
  },
});

export const writeScreen = (paint: (el: HTMLElement) => void, { entry, share, card = '' }: Writing = {}): Screen => {
  // Kept while the Avatar Pic screen lies over this one.
  let text = entry?.content ?? '';
  let fresh: File | null = null;
  let stored = entry?.images[0]?.imageUrl ?? '';
  let source: Source = '';
  return donePage({
    title: entry ? 'Edit Entry' : 'New Entry',
    paint,
    className: card ? 'is-share' : '',
    html: () => `
      ${card ? '<div class="lp-dw-page">' : ''}<textarea maxlength="1000" placeholder="${card ? 'Comment on this post?' : 'Please write something.'}" aria-label="${entry ? 'Edit Entry' : 'New Entry'}"></textarea>${card ? `<hr />${card}</div>` : ''}
      ${card ? '' : `<nav>${TOOLS.map(([id, label]) => `<button type="button" data-tool="${id}" aria-label="${label}"></button>`).join('')}</nav><figure hidden><span><img alt="Photo" /><button type="button" data-drop aria-label="Delete">${art('/ui_assets/UIImage_hd/diary_write_post_image_delete.png')}</button></span></figure>`}
      <input type="file" data-file="camera" accept="image/*" capture="environment" hidden />
      <input type="file" data-file="picture" accept="image/png,image/jpeg,image/webp" hidden />`,
    ready: () => Boolean(card || text.trim() || fresh || stored),
    question: () => (!text && !fresh && !stored ? '' : entry ? 'Changes have not been saved. \nContinue?' : NOT_SAVED),
    save: submit,
    wire(page, host, showDone) {
      const words = page.querySelector('textarea')!;
      const figure = page.querySelector('figure');
      words.value = text;
      const show = () => {
        showDone();
        if (!figure) return;
        page.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => {
          const on = b.dataset.tool === source;
          b.setAttribute('aria-pressed', String(on));
          b.innerHTML = art(`/ui_assets/UIImage_hd/diary_write_post_${b.dataset.tool}${on ? '_on' : ''}.png`);
        });
        figure.hidden = !fresh && !stored;
        const img = figure.querySelector('img')!;
        if (fresh) {
          img.src = URL.createObjectURL(fresh);
          img.onload = () => URL.revokeObjectURL(img.src);
        } else if (stored) img.src = photo(stored);
      };
      const take = (file: File, from: Source) => {
        fresh = file;
        stored = '';
        source = from;
      };
      words.addEventListener('input', () => {
        text = words.value;
        show();
      });
      page.querySelectorAll<HTMLInputElement>('[data-file]').forEach((f) =>
        f.addEventListener('change', () => {
          if (f.files?.[0]) take(f.files[0], f.dataset.file as Source);
          f.value = '';
          show();
        }),
      );
      page.querySelector('nav')?.addEventListener('click', async (e) => {
        const tool = (e.target as Element).closest<HTMLElement>('[data-tool]')?.dataset.tool;
        if (!tool) return;
        if (tool === 'share') return sharePicture(fresh ?? stored);
        if (tool === 'line') return void tell('This feature is not offered.'); // another app, which cannot give its picture to a page
        if ((fresh || stored) && !(await ask('You can only upload one photo or video. Delete this file and choose another? '))) return;
        if (tool !== 'pose') return page.querySelector<HTMLInputElement>(`[data-file="${tool}"]`)!.click();
        host.open(
          avatarPicScreen(async (made, h) => {
            take(new File([made], 'diary.png', { type: made.type }), 'pose');
            h.back();
          }),
        );
      });
      page.querySelector('[data-drop]')?.addEventListener('click', () => {
        fresh = null;
        stored = '';
        source = '';
        show();
      });
      show();
      markCut(page);
      if (!card && !fresh && !stored) words.focus({ preventScroll: true });
    },
  });

  async function submit(host: ScreenHost): Promise<void> {
    const aid = host.game.aid();
    const content = text.trim();
    if (share) {
      await shareDiary(share, aid, content);
      share.scrapCount = (share.scrapCount ?? 0) + 1;
      return;
    }
    const imageUrl = fresh ? await uploadDiaryPhoto(aid, fresh) : stored;
    if (!entry) return void (await writeDiary(aid, content, imageUrl));
    // The list and the page under this one hold the same entry.
    Object.assign(entry, await modifyDiary(entry, { content, imageUrl, fresh: Boolean(fresh) }));
  }
};
