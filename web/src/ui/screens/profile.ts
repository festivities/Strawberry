import { soundEngine } from '../../audio/soundEngine';
import { AvatarEngine, type AvatarAppearance } from '../../avatar/avatarRenderer';
import { skinNumber } from '../../avatar/colors';
import { fetchAvatarInfo } from '../../net/avatarApi';
import {
  PICTURE_BACKGROUNDS,
  avatarCode,
  badgeList,
  buyRows,
  loadAbout,
  saveAbout,
  saveProfile,
  saveWishes,
  takePicture,
  wishList,
  wornItems,
  type About,
} from '../../net/gameApi';
import { fetchProfile } from '../../net/socialApi';
import { resolveAssetUrl } from '../../net/urls';
import { withPreviewBase } from '../closetLogic';
import { art, errorText, esc, tell } from '../dom';
import { guard } from './garden';
import type { Screen } from './host';
import { askBuy, itemArt, shopTile } from './shop';

export const PROFILE_HEAD_SIDE = 150;
export const PROFILE_WHOLE_SIDE = 260;

/**
 * 1:1 `profile_avatar_background.plist` + `NaSettingProfileBgEditPopupLayer::Init` (0x194d398) /
 * `SetProfileScale` (0x192ed2c) / `CButtonHandler` (0x1972d20) [S]:
 * - `L_PROFILE` (`75×75 pt` = `150×150 px @2x`): `IMG_AVATA_ON_HUMAN` (`coordi=1, posX=0, posY=-34 pt` -> `(75, 218)`),
 *   `IMG_AVATA_ON_ANIMAL` (`coordi=1, posX=3.5, posY=-26 pt` -> `(82, 202)`), `SetDir4(0)` (`facingRight: true`),
 *   state `159` (`photo_01`). `IMG_PROFILE_FRAME` (`profile_avatar_cover_150.png`) is shown in preview and hidden on capture.
 * - `L_PROFILE_260` (`130×130 pt` = `260×260 px @2x`): `IMG_AVATA_ON_260` (`coordi=1, posX=0, posY=10 pt` -> `(130, 240)`),
 *   `profile_avatar_cover_260.png` stays visible on capture.
 */
export function profilePictureFraming(animal: boolean): {
  headOriginX: number;
  headOriginY: number;
  wholeOriginX: number;
  wholeOriginY: number;
} {
  return {
    headOriginX: animal ? PROFILE_HEAD_SIDE / 2 + 7 : PROFILE_HEAD_SIDE / 2,
    headOriginY: animal ? PROFILE_HEAD_SIDE + 52 : PROFILE_HEAD_SIDE + 68,
    wholeOriginX: PROFILE_WHOLE_SIDE / 2,
    wholeOriginY: PROFILE_WHOLE_SIDE - 20,
  };
}

/**
 * 1:1 `NaSettingProfileBgEditPopupLayer::Init` (`0x194d66c`) / `ConvertToLocalBGName` (`0x1a9b904`) [S]:
 * maps `"profilebg/12.jpg".."profilebg/20.jpg"` -> `1..9` (also accepts legacy `"profilebg/1.jpg".."profilebg/9.jpg"`).
 */
export function parseProfileBgIndex(bg?: string | null): number {
  if (!bg) return 1;
  const m = /\/(\d+)\.jpg$/i.exec(bg.trim());
  if (!m) return 1;
  const n = Number(m[1]);
  if (n >= 12 && n <= 20) return n - 11;
  if (n >= 1 && n <= PICTURE_BACKGROUNDS) return n;
  return 1;
}

function loadUiImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCentered(ctx: CanvasRenderingContext2D, img: HTMLImageElement, side: number): void {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return;
  ctx.drawImage(img, Math.round((side - w) / 2), Math.round((side - h) / 2), w, h);
}

/** Choices of the Diary profile (strings 3074 to 3086). */
const CHOICES: Partial<Record<keyof About, readonly string[]>> = {
  sex: ['Male', 'Female'],
  bloodType: ['Type A', 'Type B', 'Type O', 'Type AB'],
  job: ['Student', 'Employee', 'Civil servant', 'Self-employed', 'Unemployed', 'Housewife', 'Other'],
};
const FIELDS = [
  ['location', 'Location'],
  ['sex', 'Gender'],
  ['birthDay', 'Birthday'],
  ['bloodType', 'Blood Type'],
  ['job', 'Job'],
] as const;

/**
 * 1:1 `NaSettingProfileBgEditPopupLayer` (`profile_avatar_background.plist` + `profile_avatar_background_cell.plist`):
 * live `photo_01` avatar preview on the chosen background (`settings_img_profile_bg_01..09.png`) inside the circular
 * `profile_avatar_cover_150.png` aperture; captures exact 150×150 head (without cover) and 260×260 whole body (with
 * `profile_avatar_cover_260.png`) directly from `AvatarEngine` so large accessories never shift or shrink the head.
 */
export const pictureScreen = (taken: () => void): Screen => {
  let rafId = 0;
  let closed = false;
  return {
    title: 'Select background',
    look: 'lp-theme-settings',
    hide() {
      closed = true;
      cancelAnimationFrame(rafId);
      rafId = 0;
    },
    async draw(body, host) {
      closed = false;
      const aid = host.game.aid();
      const cdn = host.game.cdnHost();
      const [me, prof] = await Promise.all([fetchAvatarInfo(aid), fetchProfile(aid).catch(() => null)]);
      if (closed) return;

      const animal = me.gender.toUpperCase() === 'ANIMAL';
      const framing = profilePictureFraming(animal);
      const dyeByCode = new Map(
        me.items
          .filter((it) => it.colorAndTransparencies && it.colorAndTransparencies.length > 0)
          .map((it) => [it.cd, it.colorAndTransparencies]),
      );
      const codes = withPreviewBase(
        me.items.map((it) => it.cd),
        me.gender,
      );
      const poseAt = performance.now();
      const appearance: AvatarAppearance = {
        animal,
        skin: skinNumber(me.skin),
        items: codes.map((code) => ({ code, dyes: dyeByCode.get(code) })),
        facingRight: true, // [S] `SetDir4(0)` in `NaSettingProfileBgEditPopupLayer::Init` (0x194d5ac)
        animation: 'photo_01', // [S] `BeginStateAction(159, ...)` (0x194d5c0)
        animationStart: poseAt,
      };

      const avatars = new AvatarEngine();
      avatars.setCdnHost(cdn);
      avatars.setAppearance(appearance);

      let picked = parseProfileBgIndex(prof?.bg);
      let saving = false;
      const bgCache = new Map<number, HTMLImageElement | null>();
      let cover260Img: HTMLImageElement | null = null;
      void loadUiImage('/ui_assets/UIImage_hd/profile_avatar_cover_260.png').then((img) => {
        cover260Img = img;
      });

      const ensureBg = (n: number): HTMLImageElement | null => {
        if (bgCache.has(n)) return bgCache.get(n) ?? null;
        bgCache.set(n, null);
        const primary = `/ui_assets/UIImage_hd/settings_img_profile_bg_0${n}.png`;
        const fallback = `/ui_assets/UIImage_hd/profile_bg_0${n}.png`;
        void loadUiImage(primary).then(async (img) => {
          bgCache.set(n, img ?? (await loadUiImage(fallback)));
        });
        return null;
      };

      body.innerHTML = `
        <div class="lp-picture">
          <div class="lp-picture-stage">
            <canvas class="lp-picture-canvas" width="${PROFILE_HEAD_SIDE}" height="${PROFILE_HEAD_SIDE}" aria-label="Profile picture preview"></canvas>
            <img class="lp-picture-cover" src="/ui_assets/UIImage_hd/profile_avatar_cover_150.png" alt="" onerror="this.remove()" />
          </div>
        </div>
        <div class="lp-picture-list">${Array.from({ length: PICTURE_BACKGROUNDS }, (_, i) => `<button type="button" data-bg="${i + 1}" aria-label="Background ${i + 1}">${art(`/ui_assets/UIImage_hd/settings_img_profile_bg_0${i + 1}.png`)}</button>`).join('')}</div>
        <button class="lp-btn lp-btn-coral lp-picture-ok" type="button" disabled>OK</button>`;

      const canvas = body.querySelector<HTMLCanvasElement>('.lp-picture-canvas')!;
      const ctx = canvas.getContext('2d')!;
      const tiles = body.querySelectorAll<HTMLElement>('[data-bg]');
      const ok = body.querySelector<HTMLButtonElement>('.lp-picture-ok')!;

      const paintHead = (target: CanvasRenderingContext2D, now: number, bgImg: HTMLImageElement | null): boolean => {
        target.clearRect(0, 0, PROFILE_HEAD_SIDE, PROFILE_HEAD_SIDE);
        if (bgImg) {
          drawCentered(target, bgImg, PROFILE_HEAD_SIDE);
        } else {
          target.fillStyle = '#ffffff';
          target.fillRect(0, 0, PROFILE_HEAD_SIDE, PROFILE_HEAD_SIDE);
        }
        return avatars.draw(target, now, framing.headOriginX, framing.headOriginY, 1);
      };

      const paint = (now: number) => {
        if (closed) return;
        rafId = requestAnimationFrame(paint);
        const bgImg = ensureBg(picked);
        const drawn = paintHead(ctx, now, bgImg);
        ok.disabled = saving || !drawn || !avatars.isReady() || !bgImg;
      };

      const pick = (n: number, playClick: boolean) => {
        picked = n;
        ensureBg(n);
        if (playClick) soundEngine.playSfx('click');
        tiles.forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.bg === String(n))));
      };
      tiles.forEach((t) => t.addEventListener('click', () => pick(Number(t.dataset.bg), true)));
      pick(picked, false);
      rafId = requestAnimationFrame(paint);

      ok.addEventListener('click', async () => {
        if (saving) return;
        saving = true;
        ok.disabled = true;
        soundEngine.playSfx('click');
        try {
          const now = performance.now();
          const bgImg = bgCache.get(picked) ?? null;

          // 1. Capture 150×150 head (`L_PROFILE` without `IMG_PROFILE_FRAME` cover, 1:1 with `CButtonHandler` 0x1972d20).
          const headCanvas = document.createElement('canvas');
          headCanvas.width = PROFILE_HEAD_SIDE;
          headCanvas.height = PROFILE_HEAD_SIDE;
          const headCtx = headCanvas.getContext('2d');
          if (!headCtx) throw new Error('Canvas unavailable');
          paintHead(headCtx, now, bgImg);
          const headData = headCanvas.toDataURL('image/png');
          const headB64 = headData.slice(headData.indexOf(',') + 1);

          // 2. Capture 260×260 whole body (`L_PROFILE_260` on white + `profile_avatar_cover_260.png`).
          const wholeCanvas = document.createElement('canvas');
          wholeCanvas.width = PROFILE_WHOLE_SIDE;
          wholeCanvas.height = PROFILE_WHOLE_SIDE;
          const wholeCtx = wholeCanvas.getContext('2d');
          if (!wholeCtx) throw new Error('Canvas unavailable');
          wholeCtx.fillStyle = '#ffffff';
          wholeCtx.fillRect(0, 0, PROFILE_WHOLE_SIDE, PROFILE_WHOLE_SIDE);
          avatars.draw(wholeCtx, now, framing.wholeOriginX, framing.wholeOriginY, 1);
          if (cover260Img) drawCentered(wholeCtx, cover260Img, PROFILE_WHOLE_SIDE);
          const wholeData = wholeCanvas.toDataURL('image/png');
          const wholeB64 = wholeData.slice(wholeData.indexOf(',') + 1);

          await takePicture(picked, { head: headB64, whole: wholeB64 });
          soundEngine.playSfx('save');
          taken();
          await tell('Saved.');
          host.back();
        } catch (err) {
          await tell(errorText(err));
          saving = false;
          ok.disabled = false;
        }
      });
    },
  };
};

/** Name, Status Message and badge, then the Diary profile with its secret marks (`NaDiaryProfileEditView`). */
export const editProfile = (saved: (name: string) => void, pictureTaken: () => void): Screen => ({
  title: 'Edit Profile',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const aid = host.game.aid();
    const [p, code, about, badges] = await Promise.all([fetchProfile(aid), avatarCode().catch(() => ''), loadAbout(aid), badgeList()]);
    const field = ([key, label]: (typeof FIELDS)[number]) => {
      const value = about[key];
      const list = CHOICES[key];
      return `<div class="lp-about"><label class="sb-field">${label}${
        list
          ? `<select class="sb-input" name="${key}"><option value="">-</option>${[...new Set([...list, ...(value ? [value] : [])])].map((c) => `<option ${c === value ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`
          : `<input class="sb-input" name="${key}" maxlength="32" value="${esc(value)}" />`
      }</label><label class="lp-check"><input type="checkbox" name="${key}Secret" ${about[`${key}Secret`] ? 'checked' : ''} /> Private</label></div>`;
    };
    body.innerHTML = `
      <form class="lp-form">
        ${code ? `<p class="lp-bar">Avatar Code <strong>${esc(code)}</strong></p>` : ''}
        <button class="lp-btn lp-btn-blue lp-btn-sm" type="button" data-picture>Take profile picture</button>
        <div class="sb-btn-row">
          <button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-worn>Worn items</button>
          <button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-wishes>Wish List</button>
        </div>
        <label class="sb-field">Avatar Name<input class="sb-input" name="name" maxlength="20" required value="${esc(p.name)}" /></label>
        <label class="sb-field">Status Message<input class="sb-input" name="intro" maxlength="50" value="${esc(p.intro ?? '')}" /></label>
        ${
          badges.length
            ? `<fieldset class="lp-badges"><legend>Badge</legend><label><input type="radio" name="badge" value="-1" ${badges.some((b) => b.nowSetYn) ? '' : 'checked'} /><span>-</span></label>${badges
                .map(
                  (b) =>
                    `<label title="${esc(b.itemName)}"><input type="radio" name="badge" value="${esc(b.inventorySeq)}" ${b.nowSetYn ? 'checked' : ''} aria-label="${esc(b.itemName)}" />${art(resolveAssetUrl(`/${b.itemImagePath.replace(/^\//, '')}`, host.game.cdnHost()))}</label>`,
                )
                .join('')}</fieldset>`
            : ''
        }
        ${FIELDS.map(field).join('')}
        <button class="lp-btn lp-btn-coral" type="submit">SAVE</button>
      </form>`;
    body.querySelector('[data-picture]')!.addEventListener('click', () => host.open(pictureScreen(pictureTaken)));
    body.querySelector('[data-worn]')!.addEventListener('click', () => host.open(wornScreen(aid, p.name)));
    body.querySelector('[data-wishes]')!.addEventListener('click', () => host.open(wishScreen(aid, p.name)));
    const form = body.querySelector('form')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      guard(async () => {
        const data = new FormData(form);
        const text = (key: string) => String(data.get(key) ?? '').trim();
        const name = text('name');
        if (!name) return;
        await saveProfile(aid, name, text('intro'), text('badge') || '-1');
        const next = { ...about };
        for (const [key] of FIELDS) {
          next[key] = text(key);
          next[`${key}Secret`] = data.has(`${key}Secret`);
        }
        await saveAbout(next);
        saved((await fetchProfile(aid)).name); // the server masks banned words
        await tell('Saved.');
        host.back();
      })();
    });
  },
});

/** The items a player wears; those on sale can be bought (`NaFollowFashionBaseLayer`). */
export const wornScreen = (aid: string, name: string, load = () => wornItems(aid)): Screen => ({
  title: 'Worn items',
  look: 'lp-theme-wearing',
  async draw(body, host) {
    const [rows, wishes] = await Promise.all([load(), wishList(host.game.aid())]);
    const wished = new Set(wishes.map((w) => w.itemCode));
    body.innerHTML = `${name && `<p class="lp-bar">${esc(name)}</p>`}<div class="lp-shop-grid">${rows
      .map(
        (r, i) => `
      <div class="lp-worn">${r.selling && !r.existInven ? shopTile(r, host.game.cdnHost()) : `<figure class="lp-shop-tile"><span class="lp-shop-art">${itemArt(r.itemCode, host.game.cdnHost())}</span><b>${esc(r.name)}</b><span class="lp-price">${r.existInven ? 'Owned' : 'Not for sale'}</span></figure>`}
        ${r.selling || wished.has(r.itemCode) ? `<button class="lp-link" type="button" data-wish="${i}" aria-pressed="${wished.has(r.itemCode)}">${wished.has(r.itemCode) ? 'Remove from Wish List' : 'Add to Wish List'}</button>` : ''}</div>`,
      )
      .join('')}</div>`;
    const cells = [...body.querySelectorAll('.lp-worn')];
    cells.forEach((c, i) =>
      c.querySelector('button.lp-shop-tile')?.addEventListener('click', guard(async () => {
        if (!(await askBuy([rows[i]]))) return;
        await buyRows('dress', [rows[i]]);
        host.game.refreshBalances();
        await tell('Purchase Complete!');
        host.show();
      })),
    );
    body.querySelectorAll<HTMLElement>('[data-wish]').forEach((b) =>
      b.addEventListener('click', guard(async () => {
        const { itemCode } = rows[Number(b.dataset.wish)];
        if (!wished.delete(itemCode)) wished.add(itemCode);
        await saveWishes([...wished]);
        host.show();
      })),
    );
  },
});

/** A wish list; only friends may read another player's. */
export const wishScreen = (aid: string, name: string): Screen => ({
  title: 'Wish List',
  look: 'lp-theme-wearing',
  async draw(body, host) {
    const mine = aid === host.game.aid();
    const rows = await wishList(aid);
    body.innerHTML = `<p class="lp-bar">${esc(name)}</p>${
      rows.length
        ? `<div class="lp-shop-grid">${rows
            .map(
              (r) => `<figure class="lp-shop-tile"><span class="lp-shop-art">${itemArt(r.itemCode, host.game.cdnHost())}</span>${mine ? `<button class="lp-link" type="button" data-drop="${esc(r.itemCode)}">Remove</button>` : ''}</figure>`,
            )
            .join('')}</div>`
        : '<div class="sb-empty">Empty</div>'
    }`;
    body.querySelectorAll<HTMLElement>('[data-drop]').forEach((b) =>
      b.addEventListener('click', guard(async () => {
        await saveWishes(rows.map((r) => r.itemCode).filter((c) => c !== b.dataset.drop));
        host.show();
      })),
    );
  },
});

export { deleteAvatarPopupScreen as deleteAvatarScreen } from './settings';
