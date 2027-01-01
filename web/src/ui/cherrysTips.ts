import { soundEngine } from '../audio/soundEngine';
import { tipList, type EventRow } from '../net/gameApi';
import { resolveAssetUrl } from '../net/urls';
import { art, errorText, esc, tell, whileBusy } from './dom';

const UI = '/ui_assets/UIImage_hd/';
/** `FadeAndSildeUpPopupLayer` 0x19f8150. */
const SLIDE_MS = 200;

const picture = (path: string, cdn: string): string =>
  path && resolveAssetUrl(/^https?:/.test(path) ? path : `/${path.replace(/^\//, '')}`, cdn);

/**
 * The list [S] `NaCherrysTipPopup::SetTableViewData` 0x19f241c: always the banner first (the first tip's picture, else
 * Cherry's own), then the tips numbered downwards. Even numbers wear the first badge and pink, odd ones the second and
 * purple (`NaCherryTipNormalCell::SetUI` 0x19f2054); two digits up to 99, then three (`SetImageNumber` 0x19f1a30).
 * The "new" dot is left out: it needs `dispStartYmdt`, which Cherry sends as "0".
 */
export function tipsHtml(rows: readonly EventRow[], cdn = ''): string {
  const shown = rows.find((r) => r.image)?.image ?? '';
  const own = `${UI}cherrytips_img_banner01.png`;
  return `<button class="lp-tips-banner" type="button" aria-label="Cherry's Tips" ${shown ? '' : 'disabled'}>${art(picture(shown, cdn) || own, '', shown)}</button>${rows
    .map((r, i) => {
      const no = rows.length - i;
      const digits = [...String(no).padStart(2, '0')].map((d) => `<i style="--n:${d}"></i>`).join('');
      return `<button class="lp-tip" type="button" data-odd="${no % 2}">
        <span class="lp-tip-no" aria-hidden="true">${digits}</span>
        <span class="lp-tip-text"><strong>${esc(r.title)}</strong><span>${esc(r.description)}</span>${
          r.eventPeriodTxt ? `<small><b>Until</b>${esc(r.eventPeriodTxt)}</small>` : ''
        }</span>
      </button>`;
    })
    .join('')}`;
}

/** "Cherry's Tips" slides up over the MENU (`CherrysTips_popup.plist`, `_cell_default`, `_cell_imgbanner`). */
export async function showCherrysTips(cdn: string): Promise<void> {
  const box = document.createElement('dialog');
  box.className = 'lp-tips';
  box.setAttribute('aria-label', "Cherry's Tips");
  box.addEventListener('cancel', (e) => e.preventDefault());
  document.body.append(box);
  box.showModal();
  let rows: EventRow[];
  try {
    rows = await whileBusy(tipList);
  } catch (err) {
    box.remove();
    return void tell(errorText(err));
  }
  box.innerHTML = `<section>
    <header><h2>Cherry's Tips</h2><button type="button" aria-label="Close" autofocus></button></header>
    <div class="lp-tips-list" tabindex="-1">${tipsHtml(rows, cdn)}</div>
  </section>`;
  const sheet = box.querySelector('section')!;
  const slide = [{ transform: 'translateY(100%)' }, { transform: 'none' }];
  sheet.animate(slide, SLIDE_MS);
  box.querySelector<HTMLElement>('header button')!.focus();
  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    soundEngine.playSfx('delete');
    sheet.animate(slide, { duration: SLIDE_MS, direction: 'reverse', fill: 'forwards' });
    setTimeout(() => box.remove(), SLIDE_MS);
  };
  box.querySelector('header button')!.addEventListener('click', close);
  box.addEventListener('cancel', close);
  // A tip opens the web page of an `event` link; every other link, and so the empty one Cherry sends, ends in this
  // message [S] `NaCherrysTipPopup::MsgProc` 0x1a50034, text 10130.
  box.querySelectorAll('.lp-tips-list button').forEach((b) =>
    b.addEventListener('click', () => void tell('Network Error. \nPlease try again later.')),
  );
}
