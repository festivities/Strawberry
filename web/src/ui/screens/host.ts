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
  /** Current floor of the player's own room when in My Room (1..3); defaults to 1 elsewhere. */
  roomFloor?(): number;
  /** True while a live Room Party is running (`RoomPartyService::GetMyRoomAlive`). */
  inRoomParty?(): boolean;
  /** Opens My Room on `floor` (or the current floor) directly in Room Deco edit mode (`CSceneChange::ChangeRoomEdit`). */
  openRoomEdit?(floor?: number): void;
  /** Reloads My Room if currently viewing own room (after remodeling applies or buys a new size/floor). */
  reloadOwnRoom?(floor?: number): void;
  /** Current player Gems & Cash balances for shop HUD headers. */
  balances?(): { gems: number; cash: number };
  /** Into some stranger's Garden, as the Warp Hole does. */
  randomGarden(): void;
  /** Follows a friend's invitation into their Square. */
  joinSquare(aid: string): void;
  studio(mode: 'closet' | 'fashion' | 'faceshop' | 'dye'): void;
  friends(tab: 'talks' | 'friends' | 'find'): void;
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

type ScrollSnap = Map<string, [number, number]>;

interface StackEntry {
  screen: Screen;
  scrolls: ScrollSnap;
}

function scrollKey(el: HTMLElement, seen: Map<string, number>): string {
  const keep = el.dataset?.keep;
  if (keep) return `keep:${keep}`;
  const base = `${el.tagName}.${el.className ?? ''}`;
  const idx = seen.get(base) ?? 0;
  seen.set(base, idx + 1);
  return `${base}#${idx}`;
}

/** Captures non-zero scroll positions of `.lp-screen-body` and any scrolled descendants. */
export function captureScrolls(body: HTMLElement): ScrollSnap {
  const snap: ScrollSnap = new Map();
  if (body.scrollTop > 0 || body.scrollLeft > 0) {
    snap.set('__body__', [body.scrollLeft, body.scrollTop]);
  }
  const seen = new Map<string, number>();
  for (const el of body.querySelectorAll<HTMLElement>('*')) {
    const key = scrollKey(el, seen);
    if (el.scrollTop > 0 || el.scrollLeft > 0) {
      snap.set(key, [el.scrollLeft, el.scrollTop]);
    }
  }
  return snap;
}

/** Restores previously captured non-zero scroll positions onto `.lp-screen-body` and matching descendants. */
export function restoreScrolls(body: HTMLElement, snap: ScrollSnap): void {
  if (snap.size === 0) return;
  const apply = (el: HTMLElement, [left, top]: [number, number]) => {
    if (left > 0) el.scrollLeft = left;
    if (top > 0) el.scrollTop = top;
    if (left > 0 && typeof Event === 'function') el.dispatchEvent(new Event('scroll'));
  };
  const rootPos = snap.get('__body__');
  if (rootPos) apply(body, rootPos);
  const seen = new Map<string, number>();
  for (const el of body.querySelectorAll<HTMLElement>('*')) {
    const key = scrollKey(el, seen);
    const pos = snap.get(key);
    if (pos) apply(el, pos);
  }
}

const gridObservers = new WeakMap<HTMLElement, IntersectionObserver>();

/** The stack of MENU screens over the current scene. Going back or refreshing preserves scroll position. */
export class ScreenHost {
  readonly game: GameContext;
  private readonly root: HTMLElement;
  private stack: StackEntry[] = [];
  private rendered: StackEntry | null = null;
  private drawSeq = 0;
  private opener: Element | null = null;

  constructor(root: HTMLElement, game: GameContext) {
    this.root = root;
    this.game = game;
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.back();
    });
  }

  private get topEntry(): StackEntry | undefined {
    return this.stack[this.stack.length - 1];
  }

  get isOpen(): boolean {
    return this.stack.length > 0;
  }

  private currentBody(): HTMLElement | null {
    return this.root.querySelector<HTMLElement>('.lp-screen-body');
  }

  open(screen: Screen): void {
    if (!this.isOpen) this.opener = document.activeElement;
    const prev = this.topEntry;
    if (prev && prev === this.rendered) {
      const body = this.currentBody();
      prev.scrolls = body ? captureScrolls(body) : new Map();
    }
    prev?.screen.hide?.(false, this);
    this.stack.push({ screen, scrolls: new Map() });
    this.show();
  }

  /** Puts `screen` in the place of the current one without re-hiding the screen beneath it. */
  replace(screen: Screen): void {
    if (!this.isOpen) this.opener = typeof document !== 'undefined' ? document.activeElement : null;
    this.stack.pop()?.screen.hide?.(true, this);
    this.rendered = null;
    this.stack.push({ screen, scrolls: new Map() });
    this.show();
  }

  back(): void {
    this.stack.pop()?.screen.hide?.(true, this);
    this.show();
  }

  close(): void {
    const all = this.stack;
    this.stack = [];
    this.rendered = null;
    for (const entry of all) entry.screen.hide?.(true, this);
    this.show();
  }

  /** Draws the current screen again, for example after a purchase, preserving its scroll position. */
  show(): void {
    const entry = this.topEntry;
    const screen = entry?.screen;
    let saved: ScrollSnap = new Map();
    if (entry) {
      if (entry === this.rendered) {
        const prevBody = this.currentBody();
        if (prevBody) saved = captureScrolls(prevBody);
      } else if (entry.scrolls.size > 0) {
        saved = entry.scrolls;
        entry.scrolls = new Map();
      }
    }
    this.rendered = entry ?? null;
    const seq = ++this.drawSeq;
    this.root.hidden = !screen;
    const scene = typeof document !== 'undefined' ? document.getElementById('sb-main') : null;
    if (scene) scene.inert = Boolean(screen); // no keyboard focus behind the screen
    if (!screen) {
      this.root.replaceChildren();
      if (typeof HTMLElement !== 'undefined' && this.opener instanceof HTMLElement) {
        this.opener.focus({ preventScroll: true });
      }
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
    void this.fill(screen, body, seq, saved);
  }

  private async fill(screen: Screen, body: HTMLElement, seq: number, saved: ScrollSnap): Promise<void> {
    body.setAttribute('aria-busy', 'true');
    try {
      await screen.draw(body, this);
      if (seq === this.drawSeq && body.isConnected !== false) {
        restoreScrolls(body, saved);
      }
    } catch (err) {
      if (seq !== this.drawSeq) return;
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
  onMore?: (shown: number) => void,
  initialCount = 48,
): void {
  const PAGE = 48;
  gridObservers.get(grid)?.disconnect();
  gridObservers.delete(grid);
  if (rows.length === 0) {
    grid.innerHTML = `<div class="sb-empty">${esc(empty)}</div>`;
    return;
  }
  const end = document.createElement('i');
  end.className = 'lp-page-end';
  let shown = 0;
  let scrollRoot: HTMLElement | null = null;
  if (typeof getComputedStyle === 'function') {
    for (let el: HTMLElement | null = grid; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(`${cs.overflowX} ${cs.overflowY}`)) {
        scrollRoot = el;
        break;
      }
    }
  }
  const watch =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (es) => {
            if (es.some((e) => e.isIntersecting)) {
              watch?.unobserve(end);
              more(PAGE);
            }
          },
          { root: scrollRoot, rootMargin: '200px' },
        )
      : null;
  if (watch) gridObservers.set(grid, watch);
  const more = (count: number) => {
    const html = rows.slice(shown, shown + count).map(tile).join('');
    end.remove();
    const at = grid.children.length;
    grid.insertAdjacentHTML('beforeend', html);
    const first = shown;
    [...grid.children].slice(at).forEach((el, i) => {
      el.addEventListener('click', () => onTap(rows[first + i], el as HTMLElement));
    });
    shown = Math.min(rows.length, shown + count);
    if (shown < rows.length && watch) {
      grid.append(end);
      watch.observe(end);
    } else {
      watch?.disconnect();
    }
    onMore?.(shown);
  };
  grid.replaceChildren();
  more(Math.max(PAGE, initialCount));
}

/** A row of tabs; the first (or `initial`, if present) is chosen. */
export function tabs(
  host: HTMLElement,
  list: ReadonlyArray<readonly [string, string]>,
  onPick: (id: string) => void,
  initial?: string,
): void {
  host.innerHTML = list
    .map(([id, label]) => `<button class="sb-subtab" type="button" data-id="${esc(id)}">${esc(label)}</button>`)
    .join('');
  const pick = (btn: Element) => {
    host.querySelectorAll('button').forEach((b) => (b.dataset.active = String(b === btn)));
    if (host.scrollWidth > host.clientWidth + 1) btn.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    onPick((btn as HTMLElement).dataset.id ?? '');
  };
  host.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => pick(b)));
  const start =
    (initial ? [...host.children].find((b) => (b as HTMLElement).dataset.id === initial) : null) ??
    host.firstElementChild;
  if (start) pick(start);
}
