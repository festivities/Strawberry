import type { ChatReplyEnvelope, PushNotification } from '../../net/sessionWs';
import type { BadgeInfos } from '../../net/socialApi';
import { errorText, esc, icon } from '../dom';

/** What a MENU screen may use from the shell. */
export interface GameContext {
  aid(): string;
  brandName(): string;
  cdnHost(): string;
  photo(): string | null;
  badges(): BadgeInfos;
  refreshBalances(): void;
  refreshBadges(): void;
  refreshPhoto(): void;
  setQuestBadge(on: boolean): void;
  refreshQuestBadge(): void;
  /** Request on the player's own Garden connection; opens the Garden first when needed. */
  garden(msgid: number, body: Uint8Array, replyId: number): Promise<Uint8Array>;
  /** Shows other parts in the own Garden, by the item code of the part each replaces, without saving them. */
  previewGarden(swap: ReadonlyMap<string, string>): void;
  reloadGarden(): void;
  /** One command on the live chat session. */
  chat(command: number, payload: Record<string, unknown>): Promise<ChatReplyEnvelope>;
  onPush(listener: (push: PushNotification) => void): () => void;
  /** Back to the music of the scene under the screens. */
  sceneMusic(): void;
  go(tab: 'garden' | 'dressup' | 'dm' | 'room' | 'square'): void;
  visitRoom(aid: string): void;
  /** Follows a friend's invitation into their Square. */
  joinSquare(aid: string): void;
  studio(mode: 'closet' | 'fashion' | 'faceshop' | 'dye'): void;
  friends(tab: 'talks' | 'friends'): void;
  profile(aid: string): void;
  chatWith(aid: string): void;
  editProfile(): void;
  logout(): void;
}

export interface Screen {
  title: string;
  /** Fills an empty body. A rejected promise shows its message with a Retry button. */
  draw(body: HTMLElement, host: ScreenHost): void | Promise<void>;
  /** Draws its own frame instead of the green title bar. */
  bare?: boolean;
  /** Extra class of the frame, for a screen with its own colours. */
  look?: string;
  /** Called when another screen covers this one, or with `gone` when it is closed for good. */
  hide?(gone: boolean, host: ScreenHost): void;
}

/** The stack of MENU screens over the current scene. Going back draws the screen below afresh. */
export class ScreenHost {
  readonly game: GameContext;
  private readonly root: HTMLElement;
  private stack: Screen[] = [];
  private opener: Element | null = null;

  constructor(root: HTMLElement, game: GameContext) {
    this.root = root;
    this.game = game;
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.back();
    });
  }

  private get top(): Screen | undefined {
    return this.stack[this.stack.length - 1];
  }

  get isOpen(): boolean {
    return this.stack.length > 0;
  }

  open(screen: Screen): void {
    if (!this.isOpen) this.opener = document.activeElement;
    this.top?.hide?.(false, this);
    this.stack.push(screen);
    this.show();
  }

  /** Puts `screen` in the place of the current one. */
  replace(screen: Screen): void {
    this.stack.pop()?.hide?.(true, this);
    this.open(screen);
  }

  back(): void {
    this.stack.pop()?.hide?.(true, this);
    this.show();
  }

  close(): void {
    const all = this.stack;
    this.stack = [];
    for (const screen of all) screen.hide?.(true, this);
    this.show();
  }

  /** Draws the current screen again, for example after a purchase. */
  show(): void {
    const screen = this.top;
    this.root.hidden = !screen;
    const scene = document.getElementById('sb-main');
    if (scene) scene.inert = Boolean(screen); // no keyboard focus behind the screen
    if (!screen) {
      this.root.replaceChildren();
      if (this.opener instanceof HTMLElement) this.opener.focus({ preventScroll: true });
      this.opener = null;
      return;
    }
    const depth = this.stack.length;
    this.root.innerHTML = screen.bare
      ? '<div class="lp-screen-body" tabindex="-1"></div>'
      : `<section class="lp-sheet lp-screen ${screen.look ?? ''}">
          <header class="lp-sheet-head">
            ${depth > 1 ? `<button class="lp-head-btn" type="button" data-nav="back" aria-label="Back">${icon('common_top_back_x_01')}</button>` : ''}
            <h2>${esc(screen.title)}</h2>
            <button class="lp-head-btn lp-head-right" type="button" data-nav="close" aria-label="Close">${icon('common_top_close_x_01')}</button>
          </header>
          <div class="lp-screen-body" tabindex="-1"></div>
        </section>`;
    this.root.querySelector('[data-nav="back"]')?.addEventListener('click', () => this.back());
    this.root.querySelector('[data-nav="close"]')?.addEventListener('click', () => this.close());
    const body = this.root.querySelector<HTMLElement>('.lp-screen-body')!;
    body.focus({ preventScroll: true });
    void this.fill(screen, body);
  }

  private async fill(screen: Screen, body: HTMLElement): Promise<void> {
    body.setAttribute('aria-busy', 'true');
    try {
      await screen.draw(body, this);
    } catch (err) {
      body.innerHTML = `<div class="sb-social-empty"><p>${esc(errorText(err))}</p><button class="lp-btn lp-btn-green" type="button">Retry</button></div>`;
      body.querySelector('button')?.addEventListener('click', () => this.show());
    }
    body.removeAttribute('aria-busy');
  }
}

/** Fills `grid` page by page as it is scrolled: some shop tabs hold thousands of rows. */
export function pagedGrid<T>(
  grid: HTMLElement,
  rows: readonly T[],
  tile: (row: T) => string,
  onTap: (row: T, el: HTMLElement) => void,
  empty = 'Empty',
  onMore?: () => void,
): void {
  const PAGE = 48;
  if (rows.length === 0) {
    grid.innerHTML = `<div class="sb-empty">${esc(empty)}</div>`;
    return;
  }
  const end = document.createElement('i');
  end.className = 'lp-page-end';
  let shown = 0;
  let scrollRoot: HTMLElement | null = null;
  for (let el: HTMLElement | null = grid; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if (/(auto|scroll)/.test(`${cs.overflowX} ${cs.overflowY}`)) {
      scrollRoot = el;
      break;
    }
  }
  const more = () => {
    const html = rows.slice(shown, shown + PAGE).map(tile).join('');
    const at = grid.children.length;
    end.remove();
    grid.insertAdjacentHTML('beforeend', html);
    const first = shown;
    [...grid.children].slice(first ? at - 1 : 0).forEach((el, i) => {
      el.addEventListener('click', () => onTap(rows[first + i], el as HTMLElement));
    });
    shown += PAGE;
    if (shown < rows.length) {
      grid.append(end);
      watch.observe(end);
    } else watch.disconnect();
    onMore?.();
  };
  const watch = new IntersectionObserver(
    (es) => {
      if (es.some((e) => e.isIntersecting)) {
        watch.unobserve(end);
        more();
      }
    },
    { root: scrollRoot, rootMargin: '200px' },
  );
  grid.replaceChildren();
  more();
}

/** A row of tabs; the first is chosen. */
export function tabs(host: HTMLElement, list: ReadonlyArray<readonly [string, string]>, onPick: (id: string) => void): void {
  host.innerHTML = list
    .map(([id, label]) => `<button class="sb-subtab" type="button" data-id="${esc(id)}">${esc(label)}</button>`)
    .join('');
  const pick = (btn: Element) => {
    host.querySelectorAll('button').forEach((b) => (b.dataset.active = String(b === btn)));
    if (host.scrollWidth > host.clientWidth + 1) btn.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    onPick((btn as HTMLElement).dataset.id ?? '');
  };
  host.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => pick(b)));
  if (host.firstElementChild) pick(host.firstElementChild);
}
