import { resolveAssetUrl } from '../net/urls';
import { art, esc } from './dom';
import { bindHScrollStrip, hscrollArrowsOnlyHtml } from './hscroll';

const UI = '/ui_assets/UIImage_hd/';

/** Emote pictures from the last number (10024) to the first [S] `NaSingleChatStickerManager::init` 0x171d368: file, avatar action, name. */
const EMOTES: ReadonlyArray<readonly [string, number, string]> = [
  ['hello', 68, 'Hello'],
  ['iloveyou', 73, 'I love you'],
  ['congratulate', 77, 'Congratulations'],
  ['good', 70, 'Good'],
  ['yes', 74, 'Yes'],
  ['no', 75, 'No'],
  ['byebye', 76, 'Bye bye'],
  ['goodnight', 72, 'Good night'],
  ['smile', 31, 'Smile'],
  ['thankyou', 71, 'Thank you'],
  ['tumbling', 27, 'Tumbling'],
  ['pride', 84, 'Pride'],
  ['fighting', 81, 'Cheer'],
  ['surprise', 28, 'Surprise'],
  ['question', 26, 'Question'],
  ['nonsense', 79, 'Speechless'],
  ['sulk', 69, 'Sulk'],
  ['love', 30, 'Love'],
  ['sorry', 78, 'Sorry'],
  ['soul', 83, 'Shock'],
  ['gloom', 80, 'Gloom'],
  ['failure', 82, 'Failure'],
  ['angry', 32, 'Angry'],
  ['attack', 29, 'Attack'],
];
const PER_PAGE = 8;

export interface ChatLine {
  name: string;
  text: string;
  isWhisper?: boolean;
}

interface ChatBarOptions {
  max: number;
  cdn: string;
  /** Returns false when the message could not be sent and is to stay in the field. */
  send: (text: string) => boolean | void;
  emote: (action: number) => void;
  /** Opens the list of who is here; its button stands beside the chat's. */
  members?: () => void;
}

/**
 * Chat of the live scenes (`WorldChatNotificationBg4.plist`, `WorldChat.plist`, `WorldStickerCell.plist`): a strip with
 * the last message that opens to the whole talk, and a yellow button that brings the field and the emote pictures.
 * It lives beside a scene's overlay, not in it, so drawing the overlay again never takes the player's field away.
 */
/**
 * QoL shortcut guard: returns true when pressing `Enter` in a live avatar scene (Square, Room Party, Circle Room)
 * should open and focus the scene's `ChatBar` without interfering with dialogs, overlays, or focused controls.
 */
export function canOpenChatOnEnter(e: KeyboardEvent, root: HTMLElement): boolean {
  if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.repeat) return false;
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return false;
  if (!root.isConnected || root.hidden || root.dataset.mode === 'keys') return false;
  if (root.closest('[hidden], [inert]')) return false;
  if (document.querySelector('dialog[open]')) return false;
  const profile = document.getElementById('sb-profile-popup');
  if (profile && !profile.hidden && profile.childElementCount > 0) return false;
  const screens = document.getElementById('sb-screens');
  if (screens && !screens.hidden && !screens.contains(root)) return false;
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body && active !== document.documentElement) {
    if (
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement ||
      active instanceof HTMLButtonElement ||
      active instanceof HTMLAnchorElement ||
      active.isContentEditable ||
      active.matches('[role="button"], [role="menuitem"], [role="tab"], [role="textbox"]')
    ) {
      return false;
    }
  }
  return true;
}

export class ChatBar {
  readonly root = document.createElement('div');
  private readonly field: HTMLInputElement;
  private readonly abort = new AbortController();
  private readonly syncEmotes: () => void;

  constructor(o: ChatBarOptions) {
    const pages = Array.from({ length: Math.ceil(EMOTES.length / PER_PAGE) }, (_, p) => EMOTES.slice(p * PER_PAGE, (p + 1) * PER_PAGE));
    this.root.className = 'lp-chat';
    this.root.innerHTML = `
      <div class="lp-chat-keys">
        ${o.members ? `<button type="button" data-members aria-label="Members">${art(`${UI}btn_yellow_friendslist.png`)}</button>` : ''}
        <button type="button" data-open aria-label="Chat">${art(`${UI}btn_yellow_chat.png`)}</button>
      </div>
      <button class="lp-chat-shut" type="button" aria-label="Close chat">${art(`${UI}common_deco_keyboard_down.png`)}</button>
      <div class="lp-chat-box">
        <button class="lp-chat-tab" type="button" aria-label="Expand chat" title="Expand chat" aria-expanded="false">${art(`${UI}world_deco_chat_indicator.png`)}</button>
        <div class="lp-chat-log" role="log" aria-live="polite"></div>
      </div>
      <form class="lp-chat-form">
        <button class="lp-chat-swap" type="button" aria-label="Emotes" aria-pressed="false"></button>
        <input type="text" id="lp-chat-text" maxlength="${o.max}" autocomplete="off" enterkeyhint="send" aria-label="Message" />
        <button class="lp-chat-send" type="submit">Send</button>
      </form>
      <div class="lp-chat-emotes">
        <div class="lp-chat-pages-wrap">
          <div class="lp-chat-pages">${pages
            .map(
              (page) =>
                `<div>${page
                  .map(([file, action, name]) => `<button type="button" data-emote="${action}" aria-label="${name}"><img src="${esc(resolveAssetUrl(`/arts_chatting_00005/action_hd/chatting_deco_action_${file}.png`, o.cdn))}" alt="${name}" loading="lazy" draggable="false" /></button>`)
                  .join('')}</div>`,
            )
            .join('')}</div>
          ${hscrollArrowsOnlyHtml()}
        </div>
        <div class="lp-chat-dots" role="tablist" aria-label="Emote pages">${pages.map((_, i) => `<button type="button" role="tab" data-page="${i}" aria-label="Page ${i + 1}" aria-selected="${i === 0}" ${i ? '' : 'data-on'}></button>`).join('')}</div>
      </div>`;
    const $ = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
    this.field = $<HTMLInputElement>('input');
    $('[data-open]').addEventListener('click', () => this.show('keys'));
    this.root.querySelector('[data-members]')?.addEventListener('click', () => o.members?.());
    $('.lp-chat-shut').addEventListener('click', () => this.show(null));
    $('.lp-chat-swap').addEventListener('click', () => this.show(this.root.dataset.mode === 'emotes' ? 'keys' : 'emotes'));
    this.field.addEventListener('focus', () => this.root.dataset.mode !== 'keys' && this.show('keys'));
    let slideTimer: ReturnType<typeof setTimeout> | null = null;
    const setTall = (open: boolean) => {
      if (this.root.hasAttribute('data-tall') === open) return;
      if (slideTimer !== null) clearTimeout(slideTimer);
      // [S] `ExpandChattingView` 0x1afa52c / `MinimalizeChattingView` 0x1b336e8:
      // 0.3s slide (`CCMoveTo(0.3f)` + `CCEaseOut(0.2f)`), chevron hidden during slide (`SetVisibleChattingUpDownBtn(-1)`)
      // and revealed on finish (`AfterExpandFunc` 0x1b33ccc / `AfterMinimailzeFunc` 0x1b33b00).
      this.root.setAttribute('data-sliding', 'true');
      this.root.toggleAttribute('data-tall', open);
      const tab = $('.lp-chat-tab');
      const label = open ? 'Minimize chat' : 'Expand chat';
      tab.setAttribute('aria-expanded', String(open));
      tab.setAttribute('aria-label', label);
      tab.setAttribute('title', label);
      $('.lp-chat-tab img').setAttribute('src', `${UI}world_deco_chat_indicator${open ? '_down' : ''}.png`);
      this.toEnd();
      slideTimer = setTimeout(() => {
        slideTimer = null;
        this.root.removeAttribute('data-sliding');
        this.toEnd();
      }, 310);
    };
    const unfold = () => setTall(!this.root.hasAttribute('data-tall'));
    $('.lp-chat-tab').addEventListener('click', unfold);
    // [S] `BTN_BLOCK_BG` (tag 109) in `NaWorldChatListLayer::CButtonHandler` (0x1b337e0) & `NaRoomPartyChatListLayer` (0x1ef9264) toggles both expand & minimize.
    $('.lp-chat-log').addEventListener('click', () => {
      if (window.getSelection()?.toString()) return;
      unfold();
    });
    $<HTMLFormElement>('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.field.value.trim();
      if (text && o.send(text) !== false) this.field.value = '';
    });
    this.root.querySelectorAll<HTMLElement>('[data-emote]').forEach((b) => b.addEventListener('click', () => o.emote(Number(b.dataset.emote))));
    const stripWrap = $('.lp-chat-pages-wrap');
    const strip = $('.lp-chat-pages');
    this.syncEmotes = bindHScrollStrip(stripWrap, strip, { pagedWheel: true, stepPx: () => strip.clientWidth });
    const dots = [...this.root.querySelectorAll<HTMLButtonElement>('.lp-chat-dots button')];
    dots.forEach((dot, i) =>
      dot.addEventListener('click', () => {
        strip.scrollTo({ left: i * strip.clientWidth, behavior: 'smooth' });
      }),
    );
    strip.addEventListener('scroll', () => {
      const at = Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth));
      dots.forEach((d, i) => {
        d.toggleAttribute('data-on', i === at);
        d.setAttribute('aria-selected', String(i === at));
      });
    });
    // A tap on the scene puts the chat away; Escape minimizes expanded chat [S] `NaWorldChatListLayer::NaKeyBackClicked` 0x1b33ac4.
    document.addEventListener('pointerdown', (e) => {
      if (!this.root.isConnected) this.abort.abort();
      else if (e.target instanceof HTMLCanvasElement) {
        if (this.root.dataset.mode) this.show(null);
        if (this.root.hasAttribute('data-tall')) setTall(false);
      }
    }, { signal: this.abort.signal, capture: true });
    document.addEventListener('keydown', (e) => {
      if (!this.root.isConnected) return this.abort.abort();
      if (e.key === 'Escape') {
        if (this.root.hidden || document.querySelector('dialog[open]')) return;
        if (this.root.dataset.mode) this.show(null);
        else if (this.root.hasAttribute('data-tall')) setTall(false);
        return;
      }
      if (canOpenChatOnEnter(e, this.root)) {
        e.preventDefault();
        this.show('keys');
      }
    }, { signal: this.abort.signal });
    this.lines([]);
  }

  destroy(): void {
    this.abort.abort();
  }

  private show(mode: 'keys' | 'emotes' | null): void {
    if (mode) this.root.dataset.mode = mode;
    else delete this.root.dataset.mode;
    this.root.querySelector('.lp-chat-swap')!.setAttribute('aria-pressed', String(mode === 'emotes'));
    if (mode === 'keys') this.field.focus();
    else this.field.blur();
    if (mode === 'emotes') requestAnimationFrame(() => this.syncEmotes());
  }

  private toEnd(): void {
    const log = this.root.querySelector('.lp-chat-log')!;
    log.scrollTop = log.scrollHeight;
  }

  lines(all: readonly ChatLine[]): void {
    const log = this.root.querySelector<HTMLElement>('.lp-chat-log')!;
    const low = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
    log.innerHTML = all.map((l) => `<p ${l.isWhisper ? 'data-whisper' : ''}><b>${esc(l.name)}:</b> ${esc(l.text)}</p>`).join('');
    if (low) this.toEnd();
  }

  /** The field shows whom it writes to. */
  whisperTo(name: string): void {
    this.field.placeholder = name ? `Whisper to ${name}` : '';
    this.root.toggleAttribute('data-whisper', name !== '');
  }
}
