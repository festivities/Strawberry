import { soundEngine } from '../audio/soundEngine';

/** One switch shared between CSS and TypeScript for the 1:1 phone layout (`<= 600px`; tablets keep the dock). */
export const PHONE_QUERY = '(max-width: 600px)';

export function isPhone(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches;
}

/** The original's round back button (`home_380_btn_back.png`, 34×34 pt) used on phone scenes without a bottom dock. */
export function backButton(id: string, label = 'Back', extraClass = ''): string {
  return `<button id="${id}" class="lp-back-btn ${extraClass}" type="button" aria-label="${esc(label)}">${art('/ui_assets/UIImage_hd/home_380_btn_back.png')}</button>`;
}

export function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** One-colour original icon, tinted with the current text colour. `name` is a UIImage_hd texture. */
export function icon(name: string): string {
  return `<i class="lp-ic" style="--ic:url('/ui_assets/UIImage_hd/${name}.png')"></i>`;
}

/** Full-colour original image; tries `fallback`, then disappears when the operator serves neither. */
export function art(url: string, className = '', fallback = ''): string {
  const next = fallback ? ` data-next="${esc(fallback)}"` : '';
  const onerror = `const n=this.dataset.next;if(n){delete this.dataset.next;this.src=n}else this.remove()`;
  return `<img class="${className}" src="${esc(url)}"${next} alt="" onerror="${onerror}" />`;
}

/** A player's round picture; the original's blank face without one. */
export const face = (path?: string | null): string =>
  `<span class="sb-ava-circle">${art(path?.startsWith('/') ? path : '/ui_assets/UIImage_hd/avatar_40.png', '', '/ui_assets/UIImage_hd/avatar_40.png')}</span>`;

/**
 * 1:1 `HomeNew.plist` `VISIT_COUNTING_NUM #616` (`NaGardenUILayer::MsgProc` 0x1f9e670, `SetFootStep` 0x1f41818 [S]):
 * footprint prefix icon, comma-separated digits capped at 9,999, and `+` (`homenew_profile_counting_plus.png`) above 9,999.
 */
export function footprintDigitsHtml(count: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  const display = Math.min(safe, 9999).toLocaleString('en-US');
  const digits = [...display]
    .map((n) => (n === ',' ? '<i data-n="c"></i>' : `<i data-n="${n}" style="--n:${n}"></i>`))
    .join('');
  return `<i data-n="f"></i>${digits}${safe > 9999 ? '<i data-n="p"></i>' : ''}`;
}

/** The badge a player wears, before their name; `path` as Cherry sends it. */
export const badge = (path?: string | null): string => (path ? art(`/${path.replace(/^\//, '')}`, 'lp-badge') : '');

/** The original's wording for a failure; transport details never reach the player. */
export function errorText(err: unknown, fallback = 'An error has occurred. Please try again.'): string {
  const text = err instanceof Error ? err.message : '';
  if (!text) return fallback;
  // A failed `fetch` is a TypeError as well ("Failed to fetch", Safari's "Load failed"); any other one is a fault of ours.
  if (err instanceof TypeError) return /fetch|load failed|network/i.test(text) ? 'Network Error. Please try again later.' : fallback;
  if (/\(code \d+\)|^cherry:/i.test(text)) return fallback;
  if (/HTTP \d|fetch|timed out|closed|disconnected|not connected|network/i.test(text)) {
    return 'Network Error. Please try again later.';
  }
  return text;
}

/** Runs a full re-render of `root` without losing the caret of someone typing or the scroll of `[data-keep]` parts. */
export function keepFocus(root: HTMLElement, render: () => void): void {
  const scroll = new Map(
    [...root.querySelectorAll<HTMLElement>('[data-keep]')].map((e) => [e.dataset.keep, [e.scrollLeft, e.scrollTop]]),
  );
  const old = document.activeElement;
  const id = old instanceof HTMLInputElement && root.contains(old) ? old.id : '';
  const caret = id ? (old as HTMLInputElement).selectionStart : null;
  render();
  root.querySelectorAll<HTMLElement>('[data-keep]').forEach((e) => {
    const at = scroll.get(e.dataset.keep);
    if (at) [e.scrollLeft, e.scrollTop] = at;
  });
  const next = id ? document.getElementById(id) : null;
  if (next instanceof HTMLInputElement) {
    next.focus({ preventScroll: true });
    if (caret !== null) {
      try {
        next.setSelectionRange(caret, caret);
      } catch {
        // Inputs that do not support selection ranges ignore caret restoration.
      }
    }
  }
}

/**
 * 1:1 `NaMessageBox` / `NaCommonDialog` (`Common_popup.plist`, `SetTextAndDialogSize` 0x20c8578,
 * `SetImageChangeMessageBoxBtn` 0x20c91ec [S]):
 * 309 pt `common_popup_bg_normal.png` 9-slice card, top-right `BTN_POPUP_X` (`common_deco_popup_x_1.png`),
 * centered 15 pt regular `#333` message (`TX_POPUP`), left yellow cancel (`common_btn_mid_yellow.png`)
 * and right red confirm (`common_btn_mid_red.png`) buttons (`106×40 pt`).
 * Resolves true for `ok`; Cancel, top-right X, and Esc resolve false.
 */
export function ask(text: string, ok = 'OK', cancel: string | null = 'CANCEL', picture = ''): Promise<boolean> {
  const box = document.createElement('dialog');
  box.className = 'lp-popup lp-ask';
  box.innerHTML = `
    <form method="dialog" class="lp-popup-body lp-ask-form">
      <button class="lp-ask-x" type="button" value="x" aria-label="Close"></button>
      ${picture ? `<span class="lp-shop-art">${picture}</span>` : ''}
      <p class="lp-ask-msg">${esc(text)}</p>
      <div class="lp-ask-btns" data-count="${cancel ? '2' : '1'}">
        ${cancel ? `<button class="lp-ask-btn lp-ask-btn-cancel" type="button" value="">${esc(cancel)}</button>` : ''}
        <button class="lp-ask-btn lp-ask-btn-ok" type="submit" value="ok" autofocus>${esc(ok)}</button>
      </div>
    </form>`;
  document.body.append(box);
  box.showModal();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (confirmed: boolean, dismissSound: boolean) => {
      if (settled) return;
      settled = true;
      soundEngine.playSfx(dismissSound ? 'delete' : 'click');
      if (box.open) box.close();
      box.remove();
      resolve(confirmed);
    };
    box.querySelector('.lp-ask-x')?.addEventListener('click', () => finish(false, true));
    box.querySelector('.lp-ask-btn-cancel')?.addEventListener('click', () => finish(false, false));
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      const by = (e as SubmitEvent).submitter;
      const val = by instanceof HTMLButtonElement ? by.value : 'ok';
      finish(val === 'ok', val === 'x');
    });
    box.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(false, true);
    });
  });
}

/** The same box with a list of things to do; resolves to the place of the chosen one, -1 for Close. */
export function choose(text: string, options: readonly string[]): Promise<number> {
  const box = document.createElement('dialog');
  box.className = text ? 'lp-popup lp-ask' : 'lp-actions';
  box.innerHTML = !text
    ? // Without a question: the rows from the bottom edge [S] `NaShowCommonButtonPopup`, `CommonActionsheet.plist`.
      `<form method="dialog">${options.map((o, i) => `<button value="${i}">${esc(o)}</button>`).join('')}<button class="lp-actions-close" value="-1">Cancel</button></form>`
    : `
    <form method="dialog" class="lp-popup-body lp-ask-form">
      <button class="lp-ask-x" type="button" value="-1" aria-label="Close"></button>
      <p class="lp-ask-msg">${esc(text)}</p>
      <div class="lp-ask-list">
        ${options.map((o, i) => `<button class="lp-ask-btn lp-ask-btn-ok" value="${i}">${esc(o)}</button>`).join('')}
        <button class="lp-ask-btn lp-ask-btn-cancel" value="-1">Close</button>
      </div>
    </form>`;
  document.body.append(box);
  box.showModal();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (raw: string) => {
      if (settled) return;
      settled = true;
      if (box.open) box.close(raw);
      box.remove();
      resolve(Number(raw || -1));
    };
    box.querySelector('.lp-ask-x')?.addEventListener('click', () => {
      soundEngine.playSfx('delete');
      finish('-1');
    });
    box.addEventListener('click', (e) => {
      if (e.target === box && !text) finish('-1');
    });
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      const by = (e as SubmitEvent).submitter;
      finish(by instanceof HTMLButtonElement ? by.value : '-1');
    });
    box.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish('-1');
    });
    box.addEventListener('close', () => finish(box.returnValue || '-1'));
  });
}

export type SavedNextChoice = 'camera' | 'diary' | 'close';

/**
 * 1:1 `NaProfileSaveAndDiarySharePopup` (`profile_avatar_background_popup.plist`, 0x1ff1e60–0x1ff224c [S]):
 * 300×215 pt `common_bg_popup.png` card with top-right `common_btn_close_new.png` X button,
 * regular-weight black `"Saved!\nWhat next?"` (t1539), coral `"Take profile picture"` (`profile_btn_go_camera.png`, t1540),
 * and mint `"Share to Diary"` (`profile_btn_go_share_diary.png`, t5335) over an `rgba(0,0,0,0.6)` backdrop.
 */
export function showSavedNextPopup(): Promise<SavedNextChoice> {
  const box = document.createElement('dialog');
  box.className = 'lp-saved-pop';
  box.tabIndex = -1;
  box.setAttribute('aria-label', 'Saved! What next?');
  box.innerHTML = `
    <form method="dialog" class="lp-saved-form">
      <button class="lp-saved-x" value="close" aria-label="Close">${art('/ui_assets/UIImage_hd/common_btn_close_new.png')}</button>
      <p class="lp-saved-msg">Saved!\nWhat next?</p>
      <div class="lp-saved-actions">
        <button class="lp-saved-btn lp-saved-btn-camera" value="camera">Take profile picture</button>
        <button class="lp-saved-btn lp-saved-btn-diary" value="diary">Share to Diary</button>
      </div>
    </form>`;
  document.body.append(box);
  box.showModal();
  box.focus({ preventScroll: true });
  return new Promise((resolve) => {
    let settled = false;
    const finish = (choice: SavedNextChoice) => {
      if (settled) return;
      settled = true;
      if (choice === 'close') soundEngine.playSfx('delete');
      box.close();
      box.remove();
      resolve(choice);
    };
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      const by = (e as SubmitEvent).submitter;
      const val = by instanceof HTMLButtonElement ? by.value : 'close';
      finish(val === 'camera' || val === 'diary' ? val : 'close');
    });
    box.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish('close');
    });
  });
}

/** Keeps the page still under the original's loading ring (`CommonIndicator.plist`) while `run` works. */
export async function whileBusy<T>(run: () => Promise<T>): Promise<T> {
  const box = document.createElement('dialog');
  box.className = 'lp-busy';
  box.setAttribute('aria-label', 'Loading');
  box.innerHTML = art('/ui_assets/UIImage_hd/loading_deco_s.png');
  box.addEventListener('cancel', (e) => e.preventDefault());
  document.body.append(box);
  box.showModal();
  try {
    return await run();
  } finally {
    box.close();
    box.remove();
  }
}

/** A note that leaves by itself (`CommonToast_Save.plist`; times: `NaCommonToastPopup::StartAction` 0x19e187c [S]). */
export function toast(text: string, failed = false): void {
  const box = document.createElement('div');
  box.className = 'lp-toast';
  box.setAttribute('role', 'status');
  box.innerHTML = `${art(`/ui_assets/UIImage_hd/commontoast_${failed ? 'failed' : 'shared'}.png`)}<p>${esc(text)}</p>`;
  box.addEventListener('animationend', () => box.remove());
  document.body.append(box);
}

/** Riding, in the original's words (1702, 1705, 1709). */
export const askToDismount = (): Promise<boolean> => ask('Want to do some activities? Get down from the pet and try again!');
export const NOT_MAIN_PET = 'You can only ride a pet set as Main Pet.';
export const NO_EMOTE_RIDING = 'You cannot send stickers while riding on the pet.';

/** `ScheduleErrPopup.plist`. It cannot be waved away; a page cannot close itself, so its button starts the game anew. */
export function showMaintenance({ reason, duration }: { reason: string; duration: string }): Promise<void> {
  const box = document.createElement('dialog');
  box.className = 'lp-maint';
  box.innerHTML = `
    ${art('/ui_assets/UIImage_hd/common_popup_cherry.png')}
    <h2>Maintenance in progress.</h2>
    <dl><dt>Reason</dt><dd>${esc(reason)}</dd><dt>Duration</dt><dd>${esc(duration)}</dd></dl>
    <button type="button" autofocus>OK</button>`;
  document.body.append(box);
  box.addEventListener('cancel', (e) => e.preventDefault());
  box.showModal();
  return new Promise((resolve) => box.querySelector('button')!.addEventListener('click', () => resolve()));
}

export const tell = (text: string, picture = ''): Promise<boolean> => ask(text, 'OK', null, picture);

/** Single-line text prompt popup (`Common_popup.plist` / `Closet_StyleName_Popup.plist`); resolves to trimmed text or null on cancel. */
export function promptText(
  title: string,
  placeholder: string,
  initial = '',
  ok = 'Save',
  maxLength = 40,
): Promise<string | null> {
  const box = document.createElement('dialog');
  box.className = 'lp-popup lp-ask';
  box.innerHTML = `
    <form method="dialog" class="lp-popup-body lp-ask-form">
      <button class="lp-ask-x" type="button" value="x" aria-label="Close"></button>
      <p class="lp-ask-msg">${esc(title)}</p>
      <input class="sb-input lp-ask-input" type="text" maxlength="${maxLength}" value="${esc(initial)}" placeholder="${esc(placeholder)}" autofocus />
      <div class="lp-ask-btns" data-count="2">
        <button class="lp-ask-btn lp-ask-btn-cancel" type="button" value="">CANCEL</button>
        <button class="lp-ask-btn lp-ask-btn-ok" type="submit" value="ok">${esc(ok)}</button>
      </div>
    </form>`;
  document.body.append(box);
  box.showModal();
  const input = box.querySelector('input')!;
  input.select();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: string | null, dismissSound: boolean) => {
      if (settled) return;
      settled = true;
      soundEngine.playSfx(dismissSound ? 'delete' : 'click');
      if (box.open) box.close();
      box.remove();
      resolve(val);
    };
    box.querySelector('.lp-ask-x')?.addEventListener('click', () => finish(null, true));
    box.querySelector('.lp-ask-btn-cancel')?.addEventListener('click', () => finish(null, false));
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      const by = (e as SubmitEvent).submitter;
      const val = !by || (by instanceof HTMLButtonElement && by.value === 'ok') ? input.value.trim() : null;
      const isX = by instanceof HTMLButtonElement && by.value === 'x';
      finish(val, isX);
    });
    box.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(null, true);
    });
  });
}

/** Runs an action from a button; a refusal shows the original's message. */
export const attempt = async (run: () => Promise<unknown>): Promise<boolean> => {
  try {
    await run();
    return true;
  } catch (err) {
    await tell(errorText(err));
    return false;
  }
};
