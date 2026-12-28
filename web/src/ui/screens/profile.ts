import {
  PICTURE_BACKGROUNDS,
  avatarCode,
  badgeList,
  buyRows,
  loadAbout,
  picturePreview,
  removeAvatar,
  removeCode,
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
import { art, ask, errorText, esc, tell } from '../dom';
import { guard } from './garden';
import type { Screen } from './host';
import { askBuy, itemArt, shopTile } from './shop';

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

/** The avatar's head on one of the nine backgrounds (`profile_avatar_background`). */
export const pictureScreen = (taken: () => void): Screen => ({
  title: 'Select background',
  look: 'lp-theme-settings',
  draw(body, host) {
    let picked = 1;
    body.innerHTML = `
      <div class="lp-picture"><img alt="Profile picture" /></div>
      <div class="lp-picture-list">${Array.from({ length: PICTURE_BACKGROUNDS }, (_, i) => `<button type="button" data-bg="${i + 1}" aria-label="Background ${i + 1}">${art(`/ui_assets/UIImage_hd/settings_img_profile_bg_0${i + 1}.png`)}</button>`).join('')}</div>
      <button class="lp-btn lp-btn-coral lp-picture-ok" type="button">OK</button>`;
    const tiles = body.querySelectorAll<HTMLElement>('[data-bg]');
    const pick = (n: number) => {
      picked = n;
      body.querySelector<HTMLImageElement>('.lp-picture img')!.src = picturePreview(n);
      tiles.forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.bg === String(n))));
    };
    tiles.forEach((t) => t.addEventListener('click', () => pick(Number(t.dataset.bg))));
    pick(picked);
    const ok = body.querySelector<HTMLButtonElement>('.lp-picture-ok')!;
    ok.addEventListener('click', async () => {
      ok.disabled = true;
      try {
        await takePicture(picked);
        taken();
        await tell('Saved.');
        host.back();
      } catch (err) {
        await tell(errorText(err));
        ok.disabled = false;
      }
    });
  },
});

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

/** Settings > Delete Avatar: the server names a code, and the player types it back. There is no way to undo it. */
export const deleteAvatarScreen = (gone: () => void): Screen => ({
  title: 'Delete Avatar',
  look: 'lp-theme-settings',
  async draw(body, host) {
    const aid = host.game.aid();
    const { key, code } = await removeCode(aid);
    body.innerHTML = `
      <form class="lp-form">
        <p>To delete your avatar, \nplease enter the deletion code.</p>
        <p class="lp-code">${esc(String(code))}</p>
        <input class="sb-input" name="code" inputmode="numeric" autocomplete="off" maxlength="6" required aria-label="Deletion code" />
        <button class="lp-btn lp-btn-coral" type="submit">Delete Avatar</button>
      </form>`;
    const form = body.querySelector('form')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      guard(async () => {
        const typed = String(new FormData(form).get('code')).trim();
        if (typed !== String(code)) return void (await tell('To delete your avatar, \nplease enter the deletion code.'));
        if (!(await ask('My avatar will be permanently \ndeleted and cannot be retrieved.\nAre you sure to continue?', 'Delete'))) return;
        await removeAvatar(aid, key, typed);
        gone();
      })();
    });
  },
});
