import { AvatarEngine, ClipClock, type AvatarAppearance } from '../../avatar/avatarRenderer';
import { skinNumber } from '../../avatar/colors';
import { itemSlot } from '../../avatar/itemcode';
import { fetchStyleSlots, type StyleSlot } from '../../net/avatarApi';
import { saveMagazine, styleMagazine, styleMagazineItems, type StyleMagazine } from '../../net/gameApi';
import { ask, esc } from '../dom';
import { guard } from './garden';
import type { Screen } from './host';
import { wornScreen } from './profile';

/** What a style wears; it keeps the owner's own face where it brings no part of that kind. */
export function styleItems(style: StyleSlot, faces: StyleMagazine['basicFaceList']): StyleSlot['styleSlotItems'] {
  const kinds = new Set(style.styleSlotItems.map((i) => itemSlot(i.itemCode)));
  const own = faces.filter((f) => !kinds.has(itemSlot(f.itemCode)));
  return [...own.map((f) => ({ itemCode: f.itemCode, inventorySeq: '0', dyeType: 0 })), ...style.styleSlotItems];
}

/** Draws each style on its canvas for as long as the page is shown. */
function drawStyles(body: HTMLElement, cdn: string, book: StyleMagazine, styles: StyleSlot[]): void {
  const cells = [...body.querySelectorAll<HTMLCanvasElement>('canvas')].map((canvas, i) => {
    const engine = new AvatarEngine();
    const clock = new ClipClock();
    engine.setCdnHost(cdn);
    const appearance: AvatarAppearance = {
      animal: book.magazineAvatarGender === 'ANIMAL',
      skin: skinNumber(book.magazineAvatarSkin),
      items: styleItems(styles[i], book.basicFaceList).map((it) => ({ code: it.itemCode, dyes: it.colorAndTransparencies })),
      facingRight: true,
      animation: 'idle',
    };
    engine.setAppearance(appearance);
    return { canvas, engine, clock, appearance };
  });
  const tick = (now: number) => {
    if (!cells.some((c) => c.canvas.isConnected)) return;
    for (const c of cells) {
      const { canvas, engine, clock, appearance } = c;
      const { width, height, top, bottom } = canvas.getBoundingClientRect();
      const ctx = canvas.getContext('2d');
      if (!ctx || !width || bottom < 0 || top > innerHeight) continue;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(width * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const pt = canvas.width / 151; // the cell is 151 points wide
      appearance.animationStart = clock.sync(engine.activeClipKey(appearance), now);
      engine.draw(ctx, now, canvas.width / 2, 150 * pt, 0.6 * pt);
    }
    requestAnimationFrame(tick);
  };
  if (cells.length) requestAnimationFrame(tick);
}

/** `Profile_StyleMagazine_list`: the styles a player shows to others. */
export const magazineScreen = (aid: string): Screen => ({
  title: 'Style Magazine',
  look: 'lp-theme-wearing',
  async draw(body, host) {
    const book = await styleMagazine(aid);
    const styles = book.styleSlotResponses;
    body.innerHTML = `
      ${
        styles.length
          ? `<div class="lp-mag lp-grow">${styles
              .map((_, i) => `<div class="lp-mag-cell"><canvas></canvas>${book.wearItemViewableYn ? `<button class="lp-mag-worn" type="button" data-i="${i}">Worn items</button>` : ''}</div>`)
              .join('')}</div>`
          : `<div class="sb-empty lp-grow">${
              book.editableYn
                ? 'There is no registered style.<br />Want to register and show off your style? Choose a styling you like to show on the Style Magazine.'
                : 'No registered styles<br />found.'
            }</div>`
      }
      ${book.editableYn ? '<div class="lp-mag-foot"><button class="lp-closet-save" type="button" data-register>Style Magazine Registration</button></div>' : ''}`;
    drawStyles(body, host.game.cdnHost(), book, styles);
    body.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
      b.addEventListener('click', () => host.open(wornScreen(aid, '', () => styleMagazineItems(aid, styles[Number(b.dataset.i)].slotId)))),
    );
    body.querySelector('[data-register]')?.addEventListener('click', () => host.open(registerScreen(book)));
  },
});

/** `Profile_StyleMagazine_setting`: the player picks among the stylings saved in the Closet. */
const registerScreen = (book: StyleMagazine): Screen => ({
  title: 'Style Magazine Registration',
  look: 'lp-theme-wearing',
  async draw(body, host) {
    const styles = (await fetchStyleSlots()).styleSlotResponses;
    if (!styles.length) {
      body.innerHTML = '<div class="sb-empty">No registered styles found.<br />You can register your style<br />in Closet &gt; Styling.</div>';
      return;
    }
    const picked = new Set(book.styleSlotResponses.map((s) => s.slotId));
    body.innerHTML = `
      <div class="lp-mag lp-grow">${styles
        .map((s) => `<button class="lp-mag-cell" type="button" data-slot="${s.slotId}" aria-pressed="${picked.has(s.slotId)}"><canvas></canvas><b>${esc(s.styleName)}</b></button>`)
        .join('')}</div>
      <div class="lp-mag-foot"><button class="lp-closet-save" type="button" data-save>Register the selected style</button></div>`;
    drawStyles(body, host.game.cdnHost(), book, styles);
    body.querySelectorAll<HTMLElement>('[data-slot]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.dataset.slot);
        if (!picked.delete(id)) picked.add(id);
        b.setAttribute('aria-pressed', String(picked.has(id)));
      }),
    );
    body.querySelector('[data-save]')!.addEventListener('click', guard(async () => {
      if (!(await ask('Do you want to apply the style you selected to the Style Magazine? Your last selection will be applied, and its title will be unexposed.'))) return;
      await saveMagazine([...picked].filter((id) => styles.some((s) => s.slotId === id)));
      host.back();
    }));
  },
});
