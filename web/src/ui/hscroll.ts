/**
 * 1:1 `arts::CTableViewScrollBar` (`CalcImageSizeAndRatio` 0x2b9a8c4, `SetTableViewOffset` 0x2b9a6c4 [S])
 * and cross-platform horizontal strip controls (native touch swipe + draggable scrollbar on mobile,
 * plus mouse wheel, click-drag, draggable scrollbar, and step buttons on desktop).
 */

export interface HScrollMetrics {
  visible: boolean;
  thumbWidth: number;
  thumbLeft: number;
  canLeft: boolean;
  canRight: boolean;
}

/**
 * Computes exact proportional scrollbar geometry matching `arts::CTableViewScrollBar`:
 * thumb width = clamp(minThumb, trackWidth, round(trackWidth * clientWidth / scrollWidth)),
 * thumb offset = round((trackWidth - thumbWidth) * (scrollLeft / (scrollWidth - clientWidth))).
 */
export function computeHScrollMetrics(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
  trackWidth: number,
  minThumb = 28,
): HScrollMetrics {
  const maxScroll = Math.max(0, scrollWidth - clientWidth);
  if (maxScroll <= 1 || clientWidth <= 0 || trackWidth <= 0) {
    return { visible: false, thumbWidth: 0, thumbLeft: 0, canLeft: false, canRight: false };
  }
  const ratio = Math.min(1, clientWidth / scrollWidth);
  const thumbWidth = Math.min(trackWidth, Math.max(minThumb, Math.round(trackWidth * ratio)));
  const maxTravel = Math.max(0, trackWidth - thumbWidth);
  const progress = Math.max(0, Math.min(1, scrollLeft / maxScroll));
  const thumbLeft = Math.round(maxTravel * progress);
  return {
    visible: true,
    thumbWidth,
    thumbLeft,
    canLeft: scrollLeft > 2,
    canRight: scrollLeft < maxScroll - 2,
  };
}

/**
 * Blank SHOP filler cell count for `RoomEditCell.plist` (`NaMyRoomEditLayer::numberOfCellsInTableView`
 * 0x209f090 [S]: `3 * ((count - 1) / 3 + 1)`), completing the final page of 3 tiles.
 */
export function roomEditFillerCount(itemCount: number): number {
  if (itemCount <= 0) return 3;
  const rem = itemCount % 3;
  return rem === 0 ? 0 : 3 - rem;
}

let wheelInstalled = false;

/**
 * Translates vertical mouse-wheel scrolling into horizontal scrolling whenever the pointer rests
 * over a horizontal-only scrollable strip (`scrollWidth > clientWidth`, no vertical overflow).
 */
export function installGlobalHorizontalWheel(): void {
  if (wheelInstalled || typeof document === 'undefined') return;
  wheelInstalled = true;
  document.addEventListener(
    'wheel',
    (e) => {
      if (e.defaultPrevented || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      let el = e.target instanceof Element ? e.target : null;
      while (el && el !== document.body && el !== document.documentElement) {
        if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 2) {
          const ox = getComputedStyle(el).overflowX;
          if (ox === 'auto' || ox === 'scroll') {
            el.scrollLeft += e.deltaY;
            e.preventDefault();
            return;
          }
        }
        el = el.parentElement;
      }
    },
    { passive: false },
  );
}

export interface HScrollOptions {
  /** Custom step size in local px for arrow buttons and paged wheel (defaults to 75% of clientWidth). */
  stepPx?: () => number;
  /** Custom arrow/step handler (e.g. Face Shop stepping across tab boundaries). */
  onStep?: (dir: -1 | 1) => void;
  /** When true (for `scroll-snap-type: x mandatory` strips), mouse wheel steps one full page per tick. */
  pagedWheel?: boolean;
}

/** Markup for desktop-only left/right step buttons (for strips with their own dot pager like `WorldChat.plist`). */
export function hscrollArrowsOnlyHtml(): string {
  return `
    <button class="lp-hscroll-arrow lp-hscroll-prev lp-desk-only" type="button" data-hscroll-prev aria-label="Scroll left" hidden>&#8249;</button>
    <button class="lp-hscroll-arrow lp-hscroll-next lp-desk-only" type="button" data-hscroll-next aria-label="Scroll right" hidden>&#8250;</button>`;
}

/** Markup for the 1:1 bottom scrollbar track + thumb (`CTableViewScrollBar`) and desktop step buttons. */
export function hscrollChromeHtml(label = 'Scroll items'): string {
  return `${hscrollArrowsOnlyHtml()}
    <div class="lp-hscroll-bar" data-hscroll-bar role="scrollbar" aria-orientation="horizontal" aria-label="${label}" data-hidden="true">
      <div class="lp-hscroll-thumb" data-hscroll-thumb></div>
    </div>`;
}

/**
 * Wires a horizontal strip with:
 * - synced, clickable/draggable 1:1 bottom scrollbar thumb (`CTableViewScrollBar`)
 * - desktop mouse click-and-drag panning (touch keeps native browser momentum swipe)
 * - desktop left/right step buttons (and optional paged mouse wheel for `scroll-snap-type: x mandatory`)
 * Automatically accounts for CSS `transform: scale(...)` (e.g. Face Shop virtual 320pt stage).
 * Returns a `sync` callback for callers that replace items or unhide the strip dynamically.
 */
export function bindHScrollStrip(wrap: HTMLElement, strip: HTMLElement, options: HScrollOptions = {}): () => void {
  const bar = wrap.querySelector<HTMLElement>('[data-hscroll-bar]');
  const thumb = wrap.querySelector<HTMLElement>('[data-hscroll-thumb]');
  const prev = wrap.querySelector<HTMLButtonElement>('[data-hscroll-prev]');
  const next = wrap.querySelector<HTMLButtonElement>('[data-hscroll-next]');

  const sync = () => {
    const overflows = strip.scrollWidth > strip.clientWidth + 1;
    if (bar) {
      bar.dataset.hidden = overflows ? 'false' : 'true';
      bar.setAttribute('aria-hidden', overflows ? 'false' : 'true');
    }
    const trackW = bar ? bar.clientWidth || Math.max(0, strip.clientWidth - 16) : strip.clientWidth;
    const m = computeHScrollMetrics(strip.scrollLeft, strip.clientWidth, strip.scrollWidth, trackW);
    if (bar && thumb && m.visible) {
      thumb.style.width = `${m.thumbWidth}px`;
      thumb.style.transform = `translateX(${m.thumbLeft}px)`;
    }
    if (prev) prev.hidden = !m.canLeft;
    if (next) next.hidden = !m.canRight;
  };

  strip.addEventListener('scroll', sync, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(sync);
    ro.observe(strip);
    if (bar) ro.observe(bar);
  }
  sync();
  requestAnimationFrame(sync);

  const step = (dir: -1 | 1) => {
    if (options.onStep) return options.onStep(dir);
    const delta = options.stepPx ? options.stepPx() : Math.max(128, Math.round(strip.clientWidth * 0.75));
    strip.scrollBy({ left: dir * delta, behavior: 'smooth' });
  };
  prev?.addEventListener('click', () => step(-1));
  next?.addEventListener('click', () => step(1));

  if (options.pagedWheel) {
    let lastWheel = 0;
    strip.addEventListener(
      'wheel',
      (e) => {
        if (strip.scrollWidth <= strip.clientWidth + 1) return;
        const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        const dir = Math.sign(raw) as -1 | 0 | 1;
        if (!dir) return;
        e.preventDefault();
        const now = performance.now();
        if (now - lastWheel < 260) return;
        lastWheel = now;
        step(dir);
      },
      { passive: false },
    );
  }

  // Interactive scrollbar track & thumb dragging (mouse + touch), scale-aware.
  if (bar && thumb) {
    let drag: { startX: number; startLeft: number; maxScroll: number; maxTravel: number; scale: number } | null = null;
    bar.addEventListener('pointerdown', (e) => {
      const maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
      const trackRect = bar.getBoundingClientRect();
      const localTrackW = bar.clientWidth || trackRect.width;
      const scale = trackRect.width > 0 && localTrackW > 0 ? trackRect.width / localTrackW : 1;
      const m = computeHScrollMetrics(strip.scrollLeft, strip.clientWidth, strip.scrollWidth, localTrackW);
      if (!m.visible || maxScroll <= 0) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        bar.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or already-ended pointers cannot be captured.
      }
      bar.dataset.dragging = 'true';
      strip.dataset.dragging = 'true';
      const maxTravel = Math.max(1, localTrackW - m.thumbWidth);
      const clickX = (e.clientX - trackRect.left) / scale;
      // Clicking outside the thumb jumps immediately so the thumb centers on the pointer.
      if (clickX < m.thumbLeft || clickX > m.thumbLeft + m.thumbWidth) {
        const target = Math.max(0, Math.min(maxTravel, clickX - m.thumbWidth / 2));
        strip.scrollLeft = (target / maxTravel) * maxScroll;
      }
      drag = { startX: e.clientX, startLeft: strip.scrollLeft, maxScroll, maxTravel, scale };
      sync();
    });
    bar.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = (e.clientX - drag.startX) / drag.scale;
      strip.scrollLeft = Math.max(0, Math.min(drag.maxScroll, drag.startLeft + (dx / drag.maxTravel) * drag.maxScroll));
    });
    const endBar = () => {
      if (!drag) return;
      drag = null;
      delete bar.dataset.dragging;
      delete strip.dataset.dragging;
    };
    bar.addEventListener('pointerup', endBar);
    bar.addEventListener('pointercancel', endBar);
  }

  // Mouse click-and-drag directly on the strip (touch keeps native momentum pan-x), scale-aware.
  let pan: { id: number; startX: number; startLeft: number; scale: number; moved: boolean } | null = null;
  strip.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || strip.scrollWidth <= strip.clientWidth + 1) return;
    const rect = strip.getBoundingClientRect();
    const scale = rect.width > 0 && strip.clientWidth > 0 ? rect.width / strip.clientWidth : 1;
    pan = { id: e.pointerId, startX: e.clientX, startLeft: strip.scrollLeft, scale, moved: false };
  });
  strip.addEventListener('pointermove', (e) => {
    if (!pan || e.pointerId !== pan.id) return;
    const dx = (e.clientX - pan.startX) / pan.scale;
    if (!pan.moved && Math.abs(e.clientX - pan.startX) > 6) {
      pan.moved = true;
      strip.dataset.dragging = 'true';
      try {
        strip.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or already-ended pointers cannot be captured.
      }
    }
    if (pan.moved) {
      strip.scrollLeft = pan.startLeft - dx;
    }
  });
  const endPan = (e: PointerEvent) => {
    if (!pan || e.pointerId !== pan.id) return;
    const dragged = pan.moved;
    pan = null;
    delete strip.dataset.dragging;
    if (dragged) {
      // Suppress the synthetic click on the tile under the pointer after a drag gesture.
      strip.addEventListener(
        'click',
        (ce) => {
          ce.preventDefault();
          ce.stopPropagation();
        },
        { capture: true, once: true },
      );
    }
  };
  strip.addEventListener('pointerup', endPan);
  strip.addEventListener('pointercancel', endPan);
  return sync;
}
