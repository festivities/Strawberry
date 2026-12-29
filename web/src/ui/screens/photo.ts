/** The picture of a Diary entry on a page of its own, saving it, and handing it to the device's share sheet. */
import { art, tell, toast } from '../dom';
import { type Screen } from './host';

const UI = '/ui_assets/UIImage_hd/';

/** Address of an entry's picture. */
export const photo = (path: string): string => (/^https?:/.test(path) ? path : `/${path.replace(/^\//, '')}`);

const load = async (url: string): Promise<File> => {
  const resp = await fetch(url);
  const type = resp.headers.get('Content-Type')?.split(';')[0] ?? '';
  if (!resp.ok || !type.startsWith('image/')) throw new Error('');
  return new File([await resp.blob()], `diary.${type === 'image/png' ? 'png' : 'jpg'}`, { type });
};

/** Strings 5015 and 5014. */
function save(file: File): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  toast('Image saved');
}

/**
 * Share on one's own entry [S] `NaDiaryPostShareManager::StartShareToMoreView` 0x1e1e1e0: the device's own sheet with the
 * picture alone. A browser without such a sheet saves the picture instead.
 */
export async function sharePicture(from: string | File | undefined): Promise<void> {
  if (!from) return void (await tell('This feature can only be used for entries with photos.'));
  try {
    const file = typeof from === 'string' ? await load(photo(from)) : from;
    if (!navigator.canShare?.({ files: [file] })) return save(file);
    await navigator.share({ files: [file] });
  } catch (err) {
    if (!(err instanceof DOMException && err.name === 'AbortError')) await tell('Unable to share\nto some services.');
  }
}

export interface View {
  scale: number;
  x: number;
  y: number;
}
export const MAX_ZOOM = 3;

/** Keeps the picture's edges outside the page, or the picture in its middle [S] `GetLimitPosition` 0x1d52d10. */
export function limited(v: View, picture: { w: number; h: number }, page: { w: number; h: number }): View {
  const room = (size: number, frame: number) => Math.max(0, (size * v.scale - frame) / 2);
  const x = room(picture.w, page.w);
  const y = room(picture.h, page.h);
  return { scale: v.scale, x: Math.min(x, Math.max(-x, v.x)), y: Math.min(y, Math.max(-y, v.y)) };
}

/**
 * `Diary2PhotoDetail.plist`, `NaDiaryPhotoDetailView`: the bar shows after half a second and comes and goes with a tap; two
 * taps zoom to three times and back, two fingers in between, one finger moves the picture.
 */
export const photoScreen = (path: string): Screen => ({
  title: 'Photo',
  bare: true,
  draw(body, host) {
    const url = photo(path);
    body.innerHTML = `
      <section class="lp-photo" aria-label="Photo">
        <div class="lp-photo-view"><img alt="Photo" draggable="false" /></div>
        <header><button type="button" data-x aria-label="Close">${art(`${UI}btn_close01_black.png`)}</button><button type="button" data-save aria-label="Save">${art(`${UI}btn_download.png`)}</button></header>
        <div class="lp-photo-failed" hidden>${art(`${UI}diary_photodetail_error.png`)}<b>Unable to connect to network.</b><button type="button">Retry</button></div>
      </section>`;
    const page = body.querySelector<HTMLElement>('.lp-photo')!;
    const area = page.querySelector<HTMLElement>('.lp-photo-view')!;
    const img = page.querySelector('img')!;
    const failed = page.querySelector<HTMLElement>('.lp-photo-failed')!;
    let view: View = { scale: 1, x: 0, y: 0 };
    const bar = (on: boolean) => page.classList.toggle('is-bar', on);
    const put = (next: View, smooth = false) => {
      view = limited(next, { w: img.offsetWidth, h: img.offsetHeight }, { w: area.clientWidth, h: area.clientHeight });
      img.classList.toggle('is-smooth', smooth);
      img.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    };
    const show = () => {
      failed.hidden = true;
      img.src = url;
    };
    img.addEventListener('error', () => (failed.hidden = false));
    failed.querySelector('button')!.addEventListener('click', show);
    show();
    setTimeout(() => page.isConnected && view.scale === 1 && bar(true), 500);

    const fingers = new Map<number, { x: number; y: number }>();
    const gap = () => {
      const [a, b] = [...fingers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    let moved = 0;
    let pinched = false;
    let last = { at: -1000, x: 0, y: 0 };
    area.addEventListener('pointerdown', (e) => {
      area.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) {
        moved = 0;
        pinched = false;
      } else pinched = true;
    });
    area.addEventListener('pointermove', (e) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      const before = fingers.size === 2 ? gap() : 0;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (before) {
        bar(false);
        put({ ...view, scale: Math.max(1, (view.scale * gap()) / before) });
      } else if (fingers.size === 1) {
        moved += Math.hypot(e.clientX - was.x, e.clientY - was.y);
        put({ ...view, x: view.x + e.clientX - was.x, y: view.y + e.clientY - was.y });
      }
    });
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || fingers.size) return;
      if (view.scale > MAX_ZOOM) return put({ ...view, scale: MAX_ZOOM }, true);
      if (pinched || moved > 10 || e.type === 'pointercancel') return;
      const now = performance.now();
      const twice = now - last.at < 600 && Math.hypot(e.clientX - last.x, e.clientY - last.y) <= 70;
      last = twice ? { at: -1000, x: 0, y: 0 } : { at: now, x: e.clientX, y: e.clientY };
      if (twice) {
        bar(false);
        put({ scale: view.scale === 1 ? MAX_ZOOM : 1, x: 0, y: 0 }, true);
      } else if (view.scale === 1) bar(!page.classList.contains('is-bar'));
    };
    area.addEventListener('pointerup', up);
    area.addEventListener('pointercancel', up);
    page.querySelector('[data-x]')!.addEventListener('click', () => host.back());
    page.querySelector('[data-save]')!.addEventListener('click', () => void load(url).then(save, () => toast('Failed to save image', true)));
  },
});
