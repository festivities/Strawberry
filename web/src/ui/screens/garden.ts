import {
  buyBlueprint,
  claimButler,
  craft,
  hireButler,
  loadAtelier,
  loadBag,
  loadButlerBook,
  loadButlerShop,
  loadCraftInputs,
  loadCraftTheme,
  loadGardenParts,
  loadSmiles,
  saveGardenParts,
  setChief,
  startButler,
  type CraftDesign,
  type GardenPart,
  type GardenRequest,
} from '../../net/gardenItems';
import { resolveAssetUrl } from '../../net/urls';
import { art, ask, errorText, esc, tell } from '../dom';
import { tabs, type Screen, type ScreenHost } from './host';
import { coin, itemArt } from './shop';

const asker = (host: ScreenHost): GardenRequest => (m, b, r) => host.game.garden(m, b, r);
const pic = (path: string, host: ScreenHost): string =>
  path ? art(resolveAssetUrl(`/${path.replace(/^\//, '')}`, host.game.cdnHost())) : '';
const refused = (): Promise<boolean> => tell('An error has occurred. Please try again.');
/** Runs a handler's requests; a lost connection shows the original's message. */
const guard = (run: () => Promise<void>) => (): void =>
  void run().catch((err: unknown) => tell(errorText(err)));

export const bagScreen: Screen = {
  title: 'Bag',
  async draw(body, host) {
    const smiles = await loadSmiles(asker(host));
    const stacks = await loadBag(asker(host));
    body.innerHTML = `
      <p class="lp-bar">Materials<span>Smiles ${smiles.toLocaleString()}</span></p>
      <div class="lp-shop-grid">${
        stacks
          .map((s) => `<figure class="lp-shop-tile" title="${esc(s.detail)}"><span class="lp-shop-art">${pic(s.image, host)}</span><b>${esc(s.name)}</b><span class="lp-price">x${s.count}</span></figure>`)
          .join('') || '<div class="sb-empty">Collect materials and start crafting!</div>'
      }</div>`;
  },
};

export const atelierScreen: Screen = {
  title: 'Atelier',
  async draw(body, host) {
    const { state, themes } = await loadAtelier(asker(host));
    body.innerHTML = `
      <p class="lp-bar">Stamina ${state.stamina}/${state.staminaMax}<span>Smiles ${state.smiles.toLocaleString()}</span></p>
      <div class="sb-subtabs"></div><div class="lp-list"></div>`;
    const list = body.querySelector<HTMLElement>('.lp-list')!;
    const show = async (id: number) => {
      const designs = await loadCraftTheme(asker(host), id);
      list.innerHTML = designs
        .map(
          (d, i) => `
          <button class="lp-row" type="button" data-i="${i}">
            <span class="lp-row-art">${d.clothes ? itemArt(d.code, host.game.cdnHost()) : pic(d.image, host)}</span>
            <strong>${esc(d.product)}</strong>
            <span class="sb-hint">${d.blueprint ? `Blueprint ${d.blueprint} Smiles` : `Stamina ${d.stamina}`}</span>
          </button>`,
        )
        .join('');
      list.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
        b.addEventListener('click', guard(async () => {
          const d = designs[Number(b.dataset.i)];
          if (!d.blueprint) return host.open(craftScreen(d));
          if (!(await ask('You haven’t acquired this Blueprint.\nUse Smiles to get it?'))) return;
          if (await buyBlueprint(asker(host), d)) await tell('You did it!\nYou got a Blueprint!');
          else await refused();
          host.show();
        })),
      );
    };
    tabs(body.querySelector<HTMLElement>('.sb-subtabs')!, themes.map((t) => [String(t.id), t.name] as const), (id) =>
      guard(() => show(Number(id)))(),
    );
  },
};

function craftScreen(d: CraftDesign): Screen {
  return {
    title: 'Atelier',
    async draw(body, host) {
      const inputs = await loadCraftInputs(asker(host), d);
      const ready = inputs.every((i) => i.have >= i.need);
      body.innerHTML = `
        <div class="lp-craft">
          <span class="lp-shop-art">${d.clothes ? itemArt(d.code, host.game.cdnHost()) : pic(d.image, host)}</span>
          <h3>${esc(d.product)}</h3>
          <p class="sb-hint">A guaranteed craft. Items used will disappear.</p>
        </div>
        <div class="lp-list lp-grow">${inputs
          .map((i) => `<div class="lp-row"><span class="lp-row-art">${pic(i.image, host)}</span><strong>${esc(i.name)}</strong><span data-short="${i.have < i.need}">${i.have}/${i.need}</span></div>`)
          .join('')}</div>
        <div class="sb-panel-footer"><button class="lp-btn lp-btn-coral" type="button" ${ready ? '' : 'disabled'}>Craft</button></div>`;
      body.querySelector('.sb-panel-footer button')?.addEventListener('click', guard(async () => {
        if (!(await ask(`${d.stamina} Stamina will be consumed.\nCraft this item?`))) return;
        if (await craft(asker(host), d)) await tell(`Crafted ${d.product}!`);
        else await refused();
        host.show();
      }));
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

export const gardenEditScreen: Screen = {
  title: 'Edit Garden',
  async draw(body, host) {
    const parts = await loadGardenParts(asker(host));
    const using = new Map<string, GardenPart>();
    for (const p of parts) if (p.using) using.set(p.category, p);
    const chosen = new Map(using);
    body.innerHTML = `
      <div class="sb-subtabs"></div><div class="lp-shop-grid lp-grow"></div>
      <div class="sb-panel-footer"><button class="lp-btn lp-btn-coral" type="button" disabled>SAVE</button></div>`;
    const grid = body.querySelector<HTMLElement>('.lp-shop-grid')!;
    const save = body.querySelector<HTMLButtonElement>('.sb-panel-footer button')!;
    const changes = () =>
      [...chosen].flatMap(([kind, p]) => {
        const old = using.get(kind);
        return old && old !== p ? [{ before: old.seq, after: p.seq }] : [];
      });
    const show = (kind: string) => {
      const rows = parts.filter((p) => p.category === kind);
      grid.innerHTML = rows
        .map((p, i) => `<button class="lp-shop-tile" type="button" data-i="${i}" data-active="${chosen.get(kind) === p}" aria-pressed="${chosen.get(kind) === p}" aria-label="${esc(p.code)}"><span class="lp-shop-art">${itemArt(p.code, host.game.cdnHost())}</span></button>`)
        .join('');
      grid.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
        b.addEventListener('click', () => {
          chosen.set(kind, rows[Number(b.dataset.i)]);
          save.disabled = changes().length === 0;
          show(kind);
        }),
      );
    };
    tabs(
      body.querySelector<HTMLElement>('.sb-subtabs')!,
      PARTS.filter(([kind]) => parts.some((p) => p.category === kind)),
      show,
    );
    save.addEventListener('click', guard(async () => {
      if (!(await ask('Save and move to Garden?'))) return;
      if (!(await saveGardenParts(asker(host), changes()))) {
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
  draw(body, host) {
    body.innerHTML = '<div class="sb-subtabs"></div><div class="lp-butlers"></div>';
    const [bar, page] = [...body.children] as HTMLElement[];
    tabs(
      bar,
      [
        ['book', 'Butler'],
        ['shop', 'Hire Butler'],
      ],
      (id) => guard(() => (id === 'book' ? book(page, host) : offers(page, host)))(),
    );
  },
};

async function book(page: HTMLElement, host: ScreenHost): Promise<void> {
  const request = asker(host);
  const butlers = await loadButlerBook(request);
  const now = Date.now() / 1000;
  page.innerHTML =
    butlers
      .map(
        (b, i) => `
      <article class="lp-butler" data-i="${i}">
        ${pic(b.image, host)}
        <div><h3>${esc(b.name)}</h3>
          <p class="sb-hint">Contract: ${days(b.remain)}${b.gathering === 'busy' ? `<br />Collecting: ${days(b.gatherEnd - now)}` : ''}</p>
          <div class="sb-btn-row">
            ${b.gathering === 'busy' ? '' : `<button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-act="gather">${b.gathering === 'done' ? 'Receive' : 'Auto-collect'}</button>`}
            ${b.chief ? '<span class="sb-hint">Chief butler</span>' : '<button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-act="chief">Set as chief</button>'}
          </div>
        </div>
      </article>`,
      )
      .join('') || '<div class="sb-empty">You have no butler. Hire one!</div>';
  page.onclick = (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-act]');
    const b = butlers[Number(btn?.closest<HTMLElement>('[data-i]')?.dataset.i)];
    if (!btn || !b) return;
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
      await book(page, host);
    })();
  };
}

async function offers(page: HTMLElement, host: ScreenHost): Promise<void> {
  const request = asker(host);
  const list = await loadButlerShop(request);
  page.innerHTML = list
    .map(
      (b, i) => `
    <article class="lp-butler" data-i="${i}">
      ${pic(b.image, host)}
      <div><h3>${esc(b.name)}</h3>
        <div class="sb-btn-row">
          ${b.freeDays ? `<button class="lp-btn lp-btn-coral lp-btn-sm" type="button" data-days="${b.freeDays}" data-cash="0">${b.freeDays}d FREE</button>` : ''}
          ${b.periods.map((p) => `<button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-days="${p.days}" data-cash="${p.cash}">${p.days}d ${coin('CASH')}${p.cash}</button>`).join('')}
        </div>
      </div>
    </article>`,
    )
    .join('');
  page.onclick = (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-days]');
    const b = list[Number(btn?.closest<HTMLElement>('[data-i]')?.dataset.i)];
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
