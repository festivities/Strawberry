import { soundEngine } from '../../audio/soundEngine';
import {
  buyBlueprint,
  buyButlerSkin,
  claimButler,
  craft,
  hireButler,
  loadAtelier,
  loadBag,
  loadButlerBook,
  loadButlerShop,
  loadButlerSkins,
  loadCraftInputs,
  loadCraftTheme,
  loadGardenParts,
  loadVoiceBook,
  saveGardenParts,
  setChief,
  startButler,
  wearButlerSkin,
  type Butler,
  type CraftDesign,
  type CraftState,
  type CraftTheme,
  type GardenPart,
  type GardenRequest,
} from '../../net/gardenItems';
import { unzipStored } from '../../net/zip';
import { resolveAssetUrl } from '../../net/urls';
import { itemName, loadItemNames } from '../../net/itemNames';
import { art, ask, backButton, errorText, esc, tell } from '../dom';
import { bindHScrollStrip, hscrollChromeHtml } from '../hscroll';
import { tabs, type Screen, type ScreenHost } from './host';
import { butlerChat } from './butler';
import { coin, itemArt } from './shop';

export const asker = (host: ScreenHost): GardenRequest => (m, b, r) => host.game.garden(m, b, r);
export const pic = (path: string, host: ScreenHost): string =>
  path ? art(resolveAssetUrl(`/${path.replace(/^\//, '')}`, host.game.cdnHost())) : '';
export const refused = (): Promise<boolean> => tell('An error has occurred. Please try again.');
/** Runs a handler's requests; a lost connection shows the original's message. */
export const guard = (run: () => Promise<void>) => (): void =>
  void run().catch((err: unknown) => tell(errorText(err)));

const UI = '/ui_assets/UIImage_hd/';
const closeButton = `<button class="lp-atl-x" type="button" data-x aria-label="Close">${art(`${UI}craft_btn_close_2.png`)}</button>`;

/** `CraftCommonTop`: the workshop's level, Stamina and Smiles. */
const craftTop = (s: CraftState): string => `
  <header class="lp-atl-top">
    <span class="lp-atl-level" aria-label="Lv.${s.level}">${art(`${UI}craft_home_gauge_bg.png`)}<b>${s.level}</b></span>
    <span class="lp-atl-info">
      <span aria-label="Stamina ${s.stamina}/${s.staminaMax}">${art(`${UI}craft_home_energy_4.png`)}${s.stamina}/${s.staminaMax}</span>
      <span aria-label="Smiles ${s.smiles}">${art(`${UI}craft_home_point.png`)}${s.smiles.toLocaleString()}</span>
    </span>
    ${closeButton}
  </header>`;

/** `CraftBagList`: a sheet over the page it was opened from. */
export const bagScreen: Screen = {
  title: 'Bag',
  bare: true,
  async draw(body, host) {
    const stacks = await loadBag(asker(host));
    body.innerHTML = `
      <div class="lp-bag" role="dialog" aria-label="Bag">
        ${closeButton}
        <div class="lp-bag-sheet">
          <h2>Bag</h2>
          ${
            stacks.length
              ? `<div class="lp-bag-list">${stacks
                  .map((s, i) => `<button class="lp-bag-item" type="button" data-i="${i}">${pic(s.image, host)}<i>${s.count}</i><b>${esc(s.name)}</b></button>`)
                  .join('')}</div>`
              : `<div class="lp-bag-none">${art(`${UI}craft_bag_blank_big.png`)}<p>Collect materials and start crafting!</p></div>`
          }
        </div>
      </div>`;
    body.querySelector('[data-x]')!.addEventListener('click', () => host.back());
    body.querySelector('.lp-bag')!.addEventListener('click', (e) => e.target === e.currentTarget && host.back());
    body.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
      b.addEventListener('click', () => {
        const s = stacks[Number(b.dataset.i)];
        void tell(`${s.name}\n${s.detail}`, pic(s.image, host));
      }),
    );
  },
};

/** `NaCraftItemPageSelect` 0x21a4b38: MATERIAL opens the theme the server names, WARDROBE leaves for the Closet; the shop (POWDER) is empty on Cherry.
 * `CraftHomeList`: the themes, as cards (`CraftHomeListCell_1`) or rows (`_2`). */
let themesAsRows = false;
export const atelierScreen: Screen = {
  title: 'Atelier',
  bare: true,
  async draw(body, host) {
    const { state, themes, materials } = await loadAtelier(asker(host));
    const draw = () => {
      body.innerHTML = `
        <div class="lp-atl">
          ${craftTop(state)}
          <button class="lp-atl-mode" type="button" aria-label="${themesAsRows ? 'Show cards' : 'Show list'}">${art(`${UI}craft_btn_menu_${themesAsRows ? 2 : 1}.png`)}</button>
          ${
            themesAsRows
              ? `<div class="lp-atl-rows">${themes
                  .map(
                    (t, i) => `<button type="button" data-i="${i}"><span>${pic(t.icon || t.banner, host)}</span><b>${esc(t.name)}</b>${t.detail ? `<small>${esc(t.detail)}</small>` : ''}</button>`,
                  )
                  .join('')}</div>`
              : `<div class="lp-atl-cards-wrap"><div class="lp-atl-cards">${themes
                  .map(
                    (t, i) => `<button type="button" data-i="${i}"><span>${pic(t.banner || t.icon, host)}</span><b>${esc(t.name)}</b>${t.detail ? `<small>${esc(t.detail)}</small>` : ''}</button>`,
                  )
                  .join('')}</div>${hscrollChromeHtml('Atelier themes')}</div>`
          }
          <nav class="lp-atl-nav">
            <button type="button" data-go="material" aria-label="Materials">${art(`${UI}craft_btn_material.png`)}</button>
            <button type="button" data-go="bag" aria-label="Bag">${art(`${UI}craft_btn_bag.png`)}</button>
            <button type="button" data-go="closet" aria-label="Closet">${art(`${UI}craft_btn_wardrobe.png`)}</button>
          </nav>
        </div>`;
      body.querySelector('[data-x]')!.addEventListener('click', () => host.back());
      const go = (to: string, run: () => void) => body.querySelector(`[data-go="${to}"]`)!.addEventListener('click', run);
      go('bag', () => host.open(bagScreen));
      go('closet', () => {
        host.close();
        host.game.studio('closet');
      });
      go('material', () => {
        const theme = themes.find((t) => t.id === materials);
        if (theme) host.open(themeScreen(theme));
      });
      body.querySelector('.lp-atl-mode')!.addEventListener('click', () => {
        themesAsRows = !themesAsRows;
        draw();
      });
      body.querySelectorAll<HTMLElement>('[data-i]').forEach((b) => b.addEventListener('click', () => host.open(themeScreen(themes[Number(b.dataset.i)]))));
      const cardsWrap = body.querySelector<HTMLElement>('.lp-atl-cards-wrap');
      const cards = body.querySelector<HTMLElement>('.lp-atl-cards');
      if (cardsWrap && cards) {
        bindHScrollStrip(cardsWrap, cards, {
          pagedWheel: true,
          stepPx: () => {
            const c = cards.querySelector<HTMLElement>('button');
            return c ? c.offsetWidth + 12 : cards.clientWidth;
          },
        });
      }
    };
    draw();
  },
};

const productArt = (d: CraftDesign, host: ScreenHost): string => (d.clothes ? itemArt(d.code, host.game.cdnHost()) : pic(d.image, host));

/** `CraftMaterialProductList`: what one theme makes; `craft_product_item_ok` marks what the Bag suffices for. */
const themeScreen = (theme: CraftTheme): Screen => ({
  title: theme.name,
  bare: true,
  async draw(body, host) {
    const [{ state }, designs] = [await loadAtelier(asker(host)), await loadCraftTheme(asker(host), theme.id)];
    body.innerHTML = `
      <div class="lp-atl">
        ${craftTop(state)}
        <div class="lp-atl-title"><b>${esc(theme.name)}</b>${theme.detail ? `<small>${esc(theme.detail)}</small>` : ''}</div>
        <div class="lp-atl-goods">${designs
          .map(
            (d, i) => `<button type="button" data-i="${i}" data-state="${d.blueprint ? 'locked' : d.enough ? 'ok' : ''}" aria-label="${esc(d.product)}${d.blueprint ? `, Blueprint ${d.blueprint} Smiles` : `, Stamina ${d.stamina}`}">
              ${productArt(d, host)}<b>${esc(d.product)}</b>${d.blueprint ? `<i>${art(`${UI}craft_home_point.png`)}${d.blueprint}</i>` : ''}</button>`,
          )
          .join('')}</div>
      </div>`;
    body.querySelector('[data-x]')!.addEventListener('click', () => host.back());
    body.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
      b.addEventListener('click', guard(async () => {
        const d = designs[Number(b.dataset.i)];
        if (!d.blueprint) return host.open(craftScreen(d));
        if (!(await ask('You haven’t acquired this Blueprint.\nUse Smiles to get it?'))) return;
        if (await buyBlueprint(asker(host), d)) await tell('You did it!\nYou got a Blueprint!');
        else await refused();
        host.show();
      })),
    );
  },
});

/** Exact `M_TYPE_1..6` input-bubble offsets (pt, from top-center of `TOP`, `CraftMaterialListCell.plist` / `CraftClothesListCell.plist`). */
const ORBIT_SLOTS: Readonly<Record<number, ReadonlyArray<readonly [number, number]>>> = {
  1: [[0, 248.5]],
  2: [[97.5, 151], [-97.5, 151]],
  3: [[0, 53.5], [84.5, 200], [-84.5, 200]],
  4: [[0, 53.5], [97.5, 151], [0, 248.5], [-96, 151]],
  5: [[0, 53.5], [95, 134], [59, 243], [-59, 243], [-95, 134]],
  6: [[55, 58.5], [97.5, 151], [55, 243.5], [-55, 243.5], [-97.5, 151], [-55, 58.5]],
};

/** Maximum batch count (1..99) craftable from current material counts (0 when short for even 1). */
export function craftMaxBatch(inputs: ReadonlyArray<{ have: number; need: number }>): number {
  if (!inputs.length) return 1;
  let max = 99;
  for (const i of inputs) {
    if (i.need <= 0) continue;
    max = Math.min(max, Math.floor(i.have / i.need));
  }
  return Math.max(0, max);
}

/**
 * 1:1 `CraftMaterial` / `CraftClothes` (`NaCraftItemSubPageMake_MaterialCell` 0x216d7f8 / `NaCraftMaterialCircle` 0x210d4d8):
 * fixed `CraftCommonTop` over a vertically scrollable `LIST` containing the orbiting-material stage,
 * `"Items you can craft"` box (with `<< / < / N / > / >>` batch stepper for materials), notice, and `Craft` button.
 */
export function craftScreen(d: CraftDesign): Screen {
  return {
    title: 'Atelier',
    bare: true,
    async draw(body, host) {
      const [{ state }, inputs] = [await loadAtelier(asker(host)), await loadCraftInputs(asker(host), d)];
      const maxBatch = d.clothes ? (inputs.every((i) => i.have >= i.need) ? 1 : 0) : craftMaxBatch(inputs);
      let count = 1;
      const slots = ORBIT_SLOTS[Math.min(6, Math.max(1, inputs.length))] ?? ORBIT_SLOTS[6];

      const render = () => {
        const ready = maxBatch >= count && count >= 1;
        const canMinus = count > 1;
        const canPlus = maxBatch > count;
        const orbits = inputs
          .slice(0, 6)
          .map((inp, idx) => {
            const [ox, oy] = slots[idx] ?? [0, 151];
            const need = inp.need * count;
            const ok = inp.have >= need;
            return `<button class="lp-atl-orbit" type="button" data-mat="${idx}" title="${esc(inp.name)}" aria-label="${esc(inp.name)} ${inp.have}/${need}" style="--ox:${ox};--oy:${oy}">
              ${pic(inp.image, host)}
              <span class="lp-atl-orbit-num"><em data-short="${!ok}">${inp.have}</em>/${need}</span>
              ${ok ? art(`${UI}craft_material_check.png`, 'lp-atl-orbit-ok') : ''}
            </button>`;
          })
          .join('');

        body.innerHTML = `
          <div class="lp-atl lp-atl-make${d.clothes ? ' is-clothes' : ''}">
            ${craftTop(state)}
            <div class="lp-atl-make-body">
              <div class="lp-atl-stage">
                <div class="lp-atl-circle">${productArt(d, host)}</div>
                ${orbits}
              </div>
              <div class="lp-atl-bottom">
                <h2 class="lp-atl-ribbon">Items you can craft</h2>
                ${
                  d.clothes
                    ? `<div class="lp-atl-board is-clothes">
                        <figure class="lp-atl-prod-clothes">
                          <span class="lp-atl-prod-frame">${productArt(d, host)}</span>
                          <figcaption><b>${esc(d.product)}</b><span>100%</span></figcaption>
                        </figure>
                      </div>`
                    : `<div class="lp-atl-board is-mat">
                        <div class="lp-atl-prod-mat">
                          <span class="lp-atl-prod-frame">${productArt(d, host)}<i>${count}</i></span>
                          <b>${esc(d.product)}</b>
                        </div>
                        <div class="lp-atl-stepper" role="group" aria-label="Craft quantity">
                          <button type="button" data-step="min" aria-label="Minimum" ${canMinus ? '' : 'disabled'}>${art(`${UI}craft_btn_material_${canMinus ? 1 : 2}.png`)}</button>
                          <button type="button" data-step="dec" aria-label="Decrease" ${canMinus ? '' : 'disabled'}>${art(`${UI}craft_btn_material_${canMinus ? 3 : 4}.png`)}</button>
                          <span class="lp-atl-qty" aria-live="polite">${count}</span>
                          <button type="button" data-step="inc" aria-label="Increase" ${canPlus ? '' : 'disabled'}>${art(`${UI}craft_btn_material_${canPlus ? 5 : 6}.png`)}</button>
                          <button type="button" data-step="max" aria-label="Maximum" ${canPlus ? '' : 'disabled'}>${art(`${UI}craft_btn_material_${canPlus ? 7 : 8}.png`)}</button>
                        </div>
                      </div>`
                }
                <p class="lp-atl-notice">A guaranteed craft. Items used will disappear.</p>
                <button class="lp-atl-craft" type="button" ${ready ? '' : 'disabled'}>Craft</button>
              </div>
            </div>
          </div>`;

        body.querySelector('[data-x]')!.addEventListener('click', () => host.back());
        body.querySelectorAll<HTMLElement>('[data-mat]').forEach((el) =>
          el.addEventListener('click', () => {
            const inp = inputs[Number(el.dataset.mat)];
            if (inp) void tell(`${inp.name}\n${inp.have}/${inp.need * count}`, pic(inp.image, host));
          }),
        );
        body.querySelectorAll<HTMLElement>('[data-step]').forEach((el) =>
          el.addEventListener('click', () => {
            const prev = count;
            if (el.dataset.step === 'min') count = 1;
            else if (el.dataset.step === 'dec') count = Math.max(1, count - 1);
            else if (el.dataset.step === 'inc') count = Math.min(Math.max(1, maxBatch), count + 1);
            else if (el.dataset.step === 'max') count = Math.max(1, maxBatch);
            if (count !== prev) {
              soundEngine.playClipSound(14);
              render();
            }
          }),
        );
        body.querySelector('.lp-atl-craft')!.addEventListener('click', guard(async () => {
          soundEngine.playClipSound(14);
          const cost = d.stamina * count;
          if (!(await ask(`${cost} Stamina will be consumed.\nCraft this item?`))) return;
          if (await craft(asker(host), d, count)) {
            await tell(`Crafted ${count > 1 ? `${d.product} ×${count}` : d.product}!`, productArt(d, host));
          } else {
            await refused();
          }
          host.show();
        }));
      };
      render();
    },
  };
}

/** Garden part kinds in the order the editor shows them; labels from strings 12001-12070. */
const PARTS: ReadonlyArray<readonly [string, string]> = [
  ['LS', 'Landscape'],
  ['HO', 'House'],
  ['MB', 'Mailbox'],
  ['CI', 'Circle Sign'],
  ['FC', 'Atelier'],
  ['SS', 'Warp Stone'],
  ['GH', 'Warp Hole'],
  ['ET', 'Drop Tree'],
  ['OR', 'Star Fragment'],
  ['BL', 'Quest Bell'],
  ['FS', 'Footprints'],
  ['BH', 'Bench'],
  ['EV', 'Event'],
  ['EF', 'Weather'],
  ['BP', 'Mood'],
  ['MG', 'Audio'],
];

/** `Garden_Skin_Edit`: a drawer over the Garden itself, which shows each part as soon as it is picked. */
export const gardenEditScreen: Screen = {
  title: 'Edit Garden',
  bare: true,
  hide: (_gone, host) => host.game.previewGarden(new Map()),
  async draw(body, host) {
    const parts = await loadGardenParts(asker(host));
    await loadItemNames(parts.map((p) => p.code)).catch(() => undefined);
    const using = new Map<string, GardenPart>();
    for (const p of parts) if (p.using) using.set(p.category, p);
    let chosen = new Map(using);
    let kind = '';
    body.innerHTML = `
      <div class="lp-ge">
        <header>${backButton('ge-back')}<h2>Edit</h2></header>
        <div class="lp-ge-drawer">
          <div class="lp-ge-menu"><div class="sb-subtabs"></div><div class="lp-ge-items-wrap"><div class="lp-ge-items"></div>${hscrollChromeHtml('Garden parts')}</div></div>
          <footer>
            <button type="button" data-reset aria-label="Reset">${art(`${UI}garden_edit_reset_btn.png`)}</button>
            <button class="lp-ge-save" type="button" disabled>SAVE</button>
            <button type="button" data-fold aria-label="Hide items" aria-expanded="true">${art(`${UI}garden_edit_close_btn.png`)}</button>
          </footer>
        </div>
      </div>`;
    const gridWrap = body.querySelector<HTMLElement>('.lp-ge-items-wrap')!;
    const grid = body.querySelector<HTMLElement>('.lp-ge-items')!;
    const syncGrid = bindHScrollStrip(gridWrap, grid);
    const save = body.querySelector<HTMLButtonElement>('.lp-ge-save')!;
    const changed = () => [...chosen].flatMap(([k, p]) => (using.get(k) && using.get(k) !== p ? [{ before: using.get(k)!, after: p }] : []));
    const show = () => {
      const rows = parts.filter((p) => p.category === kind);
      grid.innerHTML = rows
        .map((p, i) => {
          const on = chosen.get(kind) === p;
          return `<button type="button" data-i="${i}" aria-pressed="${on}" aria-label="${esc(itemName({ itemCode: p.code }) || p.code)}">${itemArt(p.code, host.game.cdnHost())}${p.using ? `<em>${art(`${UI}common_flag_inuse_interior.png`)}</em>` : ''}<b>${esc(itemName({ itemCode: p.code }))}</b></button>`;
        })
        .join('');
      grid.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
        b.addEventListener('click', () => {
          chosen.set(kind, rows[Number(b.dataset.i)]);
          update();
        }),
      );
      syncGrid();
    };
    const update = () => {
      const at = grid.scrollLeft;
      show();
      grid.scrollLeft = at;
      save.disabled = changed().length === 0;
      host.game.previewGarden(new Map(changed().map((c) => [c.before.code, c.after.code])));
    };
    tabs(
      body.querySelector<HTMLElement>('.sb-subtabs')!,
      PARTS.filter(([k]) => parts.some((p) => p.category === k)),
      (k) => {
        kind = k;
        grid.scrollLeft = 0;
        show();
      },
    );
    body.querySelector('#ge-back')!.addEventListener('click', guard(async () => {
      if (!changed().length || (await ask('Changes have not been saved. Continue?'))) host.close();
    }));
    body.querySelector('[data-reset]')!.addEventListener('click', () => {
      chosen = new Map(using);
      update();
    });
    body.querySelector<HTMLElement>('[data-fold]')!.addEventListener('click', (e) => {
      const b = e.currentTarget as HTMLElement;
      const open = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', String(open));
      b.setAttribute('aria-label', open ? 'Hide items' : 'Show items');
      b.innerHTML = art(`${UI}garden_edit_${open ? 'close' : 'open'}_btn.png`);
      body.querySelector<HTMLElement>('.lp-ge-menu')!.hidden = !open;
      if (open) requestAnimationFrame(syncGrid);
    });
    save.addEventListener('click', guard(async () => {
      if (!(await ask('Save and move to Garden?'))) return;
      if (!(await saveGardenParts(asker(host), changed().map((c) => ({ before: c.before.seq, after: c.after.seq }))))) {
        await refused();
        return;
      }
      host.close();
      host.game.reloadGarden();
    }));
  },
};

const days = (sec: number): string => (sec >= 86400 ? `${Math.floor(sec / 86400)}d` : `${Math.max(1, Math.floor(sec / 3600))}h`);

export const butlerScreen: Screen = {
  title: 'Butler',
  look: 'lp-theme-butler',
  draw(body, host) {
    body.innerHTML = '<div class="sb-subtabs"></div><div></div>';
    const [bar, page] = [...body.children] as HTMLElement[];
    let wanted = 0;
    const hire = (butler: number) => {
      wanted = butler;
      bar.querySelector<HTMLElement>('[data-id="shop"]')!.click();
    };
    tabs(
      bar,
      [
        ['book', 'Butler'],
        ['shop', 'Hire Butler'],
      ],
      (id) => guard(() => (id === 'book' ? book(page, host, hire) : offers(page, host, wanted)))(),
    );
  },
};

async function book(page: HTMLElement, host: ScreenHost, hire: (butler: number) => void): Promise<void> {
  const request = asker(host);
  const butlers = await loadButlerBook(request);
  const now = Date.now() / 1000;
  page.className = 'lp-butler-book lp-grow';
  page.innerHTML =
    butlers
      .map(
        (b, i) => `
      <article data-i="${i}">
        <span class="lp-butler-pic">${pic(b.image, host)}</span>
        ${b.remain ? `<button class="lp-butler-rep" type="button" ${b.chief ? 'disabled aria-label="Chief butler"' : 'data-act="chief" aria-label="Set as chief"'}>${art(`${UI}butler_deco_rep${b.chief ? '_on' : ''}.png`)}</button>` : ''}
        <span class="lp-butler-pills"><button type="button" data-act="voice">Voice</button><button type="button" data-act="skin">Skin</button>${b.remain ? '<button type="button" data-act="chat">Chat</button>' : ''}</span>
        <h3>${esc(b.name)}${b.remain ? `<small>Contract: ${days(b.remain)}</small>` : ''}</h3>
        ${!b.remain ? '<button class="lp-butler-go" type="button" data-act="hire">Hire</button>' : b.gathering === 'busy' ? `<p>Collecting<b>${days(b.gatherEnd - now)}</b></p>` : `<button class="lp-butler-go" type="button" data-act="gather">${b.gathering === 'done' ? 'Receive' : 'Auto-collect'}</button>`}
      </article>`,
      )
      .join('') || '<div class="sb-empty">You have no butler. Hire one!</div>';
  page.onclick = (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-act]');
    const b = butlers[Number(btn?.closest<HTMLElement>('[data-i]')?.dataset.i)];
    if (!btn || !b) return;
    if (btn.dataset.act === 'hire') return hire(b.id);
    if (btn.dataset.act === 'skin') return host.open(skinScreen(b));
    if (btn.dataset.act === 'voice') return host.open(voiceScreen(b));
    if (btn.dataset.act === 'chat') return host.open(butlerChat(b));
    guard(async () => {
      if (btn.dataset.act === 'chief') {
        if (!(await ask('Change the selected butler as chief butler of Garden?'))) return;
        if (await setChief(request, b.id)) {
          await tell('Chief butler has changed.');
          host.game.reloadGarden();
        } else await refused();
      } else if (b.gathering === 'done') {
        const items = await claimButler(request, b.id);
        if (items) await tell(`I worked hard on this!\n${items.join('\n')}`);
        else await refused();
        host.game.refreshBalances();
      } else await tell((await startButler(request, b.id)) ? 'Proceeding to auto-collect.' : 'You can only give your butler 1 task a day (resets at 6:00 am (GMT+9) every day).');
      await book(page, host, hire);
    })();
  };
}

async function offers(page: HTMLElement, host: ScreenHost, wanted: number): Promise<void> {
  const request = asker(host);
  const list = await loadButlerShop(request);
  let at = Math.max(0, list.findIndex((o) => o.id === wanted));
  const show = () => {
    const b = list[at];
    if (!b) return void (page.innerHTML = '<div class="sb-empty">Empty</div>');
    const top = page.querySelector('.lp-hire-list')?.scrollTop ?? 0;
    page.className = 'lp-hire lp-grow';
    page.innerHTML = `
      <div class="lp-hire-stage"><h3>${esc(b.name)}</h3>${pic(b.image, host)}</div>
      <div class="lp-hire-list">${list
        .map((o, i) => `<button type="button" data-pick="${i}" aria-pressed="${i === at}" aria-label="${esc(o.name)}"><span>${pic(o.image, host)}</span></button>`)
        .join('')}</div>
      <div class="lp-hire-terms">
        ${b.freeDays ? `<button type="button" data-days="${b.freeDays}" data-cash="0">${b.freeDays}d FREE</button>` : ''}
        ${b.periods.map((p) => `<button type="button" data-days="${p.days}" data-cash="${p.cash}">${p.days}d ${coin('CASH')}${p.cash}</button>`).join('')}
      </div>`;
    page.querySelector('.lp-hire-list')!.scrollTop = top;
  };
  show();
  page.onclick = (e) => {
    const chosen = (e.target as Element).closest<HTMLElement>('[data-pick]');
    if (chosen) {
      at = Number(chosen.dataset.pick);
      return show();
    }
    const btn = (e.target as Element).closest<HTMLElement>('[data-days]');
    const b = list[at];
    if (!btn || !b) return;
    guard(async () => {
      const period = Number(btn.dataset.days);
      const cash = Number(btn.dataset.cash);
      if (!(await ask(cash ? `Would you like to purchase ${b.name} for ${cash} Cash?` : `Hire ${b.name}?`, 'Hire'))) return;
      if (await hireButler(request, b.id, period, cash, cash === 0)) {
        await tell('A contract between you and \nbutler has been successfully signed.');
        host.game.reloadGarden(); // the first butler becomes the chief at once
      } else await tell(cash ? 'Not enough Cash.' : 'An error has occurred. Please try again.');
      host.game.refreshBalances();
      host.show();
    })();
  };
}

/** The Butler Skin Shop (`Butler_Skinshop.plist`); Cherry sells skins for hired butlers only. */
function skinScreen(b: Butler): Screen {
  let pickedId: number | null = null;
  return {
    title: 'Butler Skin Shop',
    look: 'lp-theme-butler',
    async draw(body, host) {
      const request = asker(host);
      const skins = await loadButlerSkins(request, b.id);
      let picked = skins.find((s) => s.id === pickedId) ?? skins.find((s) => s.worn) ?? skins[0];
      pickedId = picked?.id ?? null;
      body.innerHTML = `
        <div class="lp-skin-stage lp-grow"></div>
        <div class="lp-skin-row-wrap">
          <div class="lp-skin-row">${skins
            .map((s, i) => `<button type="button" data-i="${i}">${pic(s.image, host)}<b>${s.worn ? 'Applied' : s.owned ? 'Owned' : `${coin('CASH')}${s.cash}`}</b></button>`)
            .join('')}</div>
          ${hscrollChromeHtml('Butler skins')}
        </div>
        <div class="sb-panel-footer"><button class="lp-btn lp-btn-coral" type="button"></button></div>`;
      bindHScrollStrip(body.querySelector<HTMLElement>('.lp-skin-row-wrap')!, body.querySelector<HTMLElement>('.lp-skin-row')!);
      const stage = body.querySelector<HTMLElement>('.lp-skin-stage')!;
      const go = body.querySelector<HTMLButtonElement>('.sb-panel-footer button')!;
      const show = () => {
        stage.innerHTML = picked ? `${pic(picked.image, host)}<strong>${esc(picked.name)}</strong>` : '';
        body.querySelectorAll<HTMLElement>('[data-i]').forEach((el, i) => el.setAttribute('aria-pressed', String(skins[i] === picked)));
        go.disabled = !picked || picked.worn;
        go.innerHTML = picked?.worn ? 'Applied' : picked?.owned ? 'Apply' : 'Purchase';
      };
      body.querySelectorAll<HTMLElement>('[data-i]').forEach((el) =>
        el.addEventListener('click', () => {
          picked = skins[Number(el.dataset.i)];
          pickedId = picked?.id ?? null;
          show();
        }),
      );
      go.addEventListener('click', guard(async () => {
        const buying = !picked.owned;
        if (buying && !b.remain) return void (await tell('Please hire the butler first \nto purchase their skin.'));
        if (!(await ask(buying ? 'Purchase this skin?\nIt will be immediately applied to your butler.' : 'Change to this skin?'))) return;
        if (buying && !(await buyButlerSkin(request, b.id, picked.id))) return void (await tell('Not enough Cash.'));
        if (!(await wearButlerSkin(request, b.id, picked.id))) return void (await refused());
        await tell(buying ? 'Skin successfully\npurchased and applied.' : 'Skin successfully applied.');
        host.game.refreshBalances();
        if (b.chief) host.game.reloadGarden();
        host.show();
      }));
      show();
    },
  };
}

/** The butler's Voice Collection (`Butler_Voice_Book_main.plist`): the pack is fetched on the first play. */
function voiceScreen(b: Butler): Screen {
  let pack: Promise<Map<string, ArrayBuffer>> | null = null;
  return {
    title: `${b.name}'s Voice Collection`,
    look: 'lp-theme-butler',
    async draw(body, host) {
      const book = await loadVoiceBook(asker(host), b.id);
      const load = async () => {
        const resp = await fetch(resolveAssetUrl(`/${book.zip}`, host.game.cdnHost()));
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return unzipStored(await resp.arrayBuffer());
      };
      body.innerHTML = `
        <div class="lp-voice-top">${pic(b.image, host)}</div>
        <div class="lp-list lp-grow">${book.lines
          .map((l, i) => `<button class="lp-row lp-voice" type="button" data-i="${i}"><small>#${l.order}</small><strong>${esc(l.label)}</strong></button>`)
          .join('') || '<div class="sb-empty">Empty</div>'}</div>`;
      body.querySelectorAll<HTMLElement>('[data-i]').forEach((el) =>
        el.addEventListener('click', guard(async () => {
          if (soundEngine.isMuted()) return void (await tell('Turn on Sounds\nto enjoy voice items!'));
          pack ??= load();
          pack.catch(() => (pack = null)); // a failed download is tried again on the next tap
          const file = (await pack).get(book.lines[Number(el.dataset.i)].file);
          if (file) await soundEngine.playVoice(file);
          else await refused();
        })),
      );
    },
  };
}
