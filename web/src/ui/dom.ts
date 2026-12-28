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

/** The original's wording for a failure; transport details never reach the player. */
export function errorText(err: unknown, fallback = 'An error has occurred. Please try again.'): string {
  const text = err instanceof Error ? err.message : '';
  if (!text) return fallback;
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
    if (caret !== null) next.setSelectionRange(caret, caret);
  }
}

/** Avatar actions a player can send in Squares and Room Parties, by the original's state id. */
export function emoteButtons(): string {
  const emotes: Array<[number, string]> = [
    [43, 'Hello'],
    [14, 'Joy'],
    [31, 'Smile'],
    [30, 'Love'],
    [54, 'Dance'],
    [33, 'Cry'],
  ];
  return emotes
    .map(([id, name]) => `<button class="lp-chip" type="button" data-emote="${id}">${name}</button>`)
    .join('');
}

/** The original's message box. Resolves true for the first button; Esc and `cancel` give false. */
export function ask(text: string, ok = 'OK', cancel: string | null = 'CANCEL', picture = ''): Promise<boolean> {
  const box = document.createElement('dialog');
  box.className = 'lp-popup lp-ask';
  box.innerHTML = `
    <form method="dialog" class="lp-popup-body">
      ${picture && `<span class="lp-shop-art">${picture}</span>`}
      <p>${esc(text)}</p>
      <div class="sb-btn-row">
        ${cancel ? `<button class="lp-btn lp-btn-white" value="">${esc(cancel)}</button>` : ''}
        <button class="lp-btn lp-btn-green" value="ok" autofocus>${esc(ok)}</button>
      </div>
    </form>`;
  document.body.append(box);
  box.showModal();
  return new Promise((resolve) => {
    const done = (e: Event) => {
      e.preventDefault();
      const by = (e as SubmitEvent).submitter;
      box.close();
      box.remove();
      resolve(by instanceof HTMLButtonElement && by.value === 'ok');
    };
    box.addEventListener('submit', done);
    box.addEventListener('cancel', done); // Esc
  });
}

/** The same box with a list of things to do; resolves to the place of the chosen one, -1 for Close. */
export function choose(text: string, options: readonly string[]): Promise<number> {
  const box = document.createElement('dialog');
  box.className = 'lp-popup lp-ask';
  box.innerHTML = `
    <form method="dialog" class="lp-popup-body">
      <p>${esc(text)}</p>
      ${options.map((o, i) => `<button class="lp-btn lp-btn-green" value="${i}">${esc(o)}</button>`).join('')}
      <button class="lp-btn lp-btn-white" value="-1">Close</button>
    </form>`;
  document.body.append(box);
  box.showModal();
  return new Promise((resolve) =>
    box.addEventListener('close', () => {
      box.remove();
      resolve(Number(box.returnValue || -1));
    }),
  );
}

export const tell = (text: string, picture = ''): Promise<boolean> => ask(text, 'OK', null, picture);
