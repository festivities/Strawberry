import { soundEngine } from '../../audio/soundEngine';
import {
  deliverOrder,
  loadButlerBook,
  loadButlerOrder,
  loadMemories,
  loadOrderMaterials,
  openButlerChat,
  openMemory,
  startButler,
  talkToButler,
  type Butler,
  type ButlerOrder,
  type ButlerPay,
} from '../../net/gardenItems';
import { art, ask, esc, tell } from '../dom';
import { asker, butlerScreen, guard, pic, refused } from './garden';
import type { Screen, ScreenHost } from './host';

const UI = '/ui_assets/UIImage_hd/';
const ONE_TASK = 'You can only give your butler 1 task a day (resets at 6:00 am (GMT+9) every day).';
const closeX = `<button class="lp-bt-x" type="button" data-x aria-label="Close">${art(`${UI}butler_btn_popup_close.png`)}</button>`;
const stars = (n: number): string => `<i class="lp-bt-stars" style="--n:${n}" role="img" aria-label="${n} stars"></i>`;

/** The original's messages for a refused request [S] `NaButlerDialoguePopup::ShowErrorPopup` 0x223df74. */
async function refusal(code: number, host: ScreenHost): Promise<void> {
  if (code === 217116) await tell(ONE_TASK);
  else if (code === 217103) {
    await tell('Refreshing because there is a butler whose contract has expired.');
    host.replace(butlerScreen);
  } else await tell('Failed to load the data. \nPlease try again later.');
}

const payArt = (r: ButlerPay): string =>
  r.type === 105 || r.type === 106 ? art(`${UI}chargeshop_2020_goods_${r.type === 105 ? 'cash' : 'gem'}01.png`) : '';
const payText = (r: ButlerPay): string => (r.type === 105 ? `${r.amount} CASH` : r.type === 106 ? `${r.amount} GEMS` : `${r.name} x ${r.amount}`);

/** What a tap on the butler in the own Garden opens: their chat, or the list when nobody is under contract. */
export const chiefScreen: Screen = {
  title: 'Butler',
  bare: true,
  async draw(_body, host) {
    const chief = (await loadButlerBook(asker(host))).find((b) => b.chief);
    host.replace(chief ? butlerChat(chief) : butlerScreen);
  },
};

/** Chat with a butler under contract (`ButlerTalk.plist`). */
export function butlerChat(b: Butler): Screen {
  let said = '';
  return {
    title: b.name,
    bare: true,
    async draw(body, host) {
      const request = asker(host);
      const chat = await openButlerChat(request, b.id);
      if (chat.result) {
        await refusal(chat.result, host);
        return host.back();
      }
      const button = (place: number, art_: number) => {
        const it = chat.buttons.find((x) => x.place === place);
        const mark = place === 2 || place === 4 ? art(`${UI}butler_bg_talk_${['off', 'ing', 'on'][it?.state ?? 0]}.png`) : '';
        return it ? `<button type="button" data-place="${place}" style="background-image:url('${UI}butler_bg_msg${art_}.png')"><span>${esc(it.label)}</span>${mark}</button>` : '';
      };
      body.innerHTML = `
        <div class="lp-bchat" role="dialog" aria-label="${esc(b.name)}">
          ${closeX}
          <div class="lp-bchat-list">${button(1, 3)}${button(2, 2)}${button(4, 4)}${button(5, 5)}${button(3, 1)}</div>
          <div class="lp-bchat-say">${pic(b.image, host)}<strong>[${esc(b.name)}]</strong><p aria-live="polite">${esc(said || chat.text)}</p></div>
        </div>`;
      body.querySelector('[data-x]')!.addEventListener('click', () => host.back());
      const toList = (text: string) => async () => {
        if (await ask(text)) host.replace(butlerScreen);
      };
      const run: Record<string, () => Promise<void>> = {
        1: async () => {
          const line = await talkToButler(request, b.id);
          if (line === null) return void (await refused());
          said = line;
          body.querySelector('.lp-bchat-say p')!.textContent = line;
        },
        2: [
          async () => {
            await tell((await startButler(request, b.id)) ? 'Proceeding to auto-collect.' : ONE_TASK);
            host.show();
          },
          toList('The Butler is currently collecting.\nGo to the butler list and\ncheck the remaining time?'),
          toList('Butler has completed collecting.\nMove to butler list and\ncomplete collecting?'),
        ][chat.buttons.find((x) => x.place === 2)?.state ?? 0],
        3: async () => host.replace(butlerScreen),
        4: async () => {
          const order = await loadButlerOrder(request, b.id);
          if (typeof order === 'number') await refusal(order, host);
          else host.open(orderScreen(b, order));
        },
        5: async () => host.open(memoriesScreen(b)),
      };
      body.querySelectorAll<HTMLElement>('[data-place]').forEach((el) => el.addEventListener('click', guard(() => run[el.dataset.place!]())));
    },
  };
}

const timeLeft = (end: number): string => {
  const s = Math.max(0, Math.floor(end - Date.now() / 1000));
  return [s / 3600, (s / 60) % 60, s % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');
};

/** A special order (`Butler_Quest.plist`): materials of one star grade for a reward. */
function orderScreen(b: Butler, order: ButlerOrder): Screen {
  let picked = new Map<number, number>();
  let clock: ReturnType<typeof setInterval> | undefined;
  return {
    title: 'Special Order',
    bare: true,
    hide: () => clearInterval(clock),
    draw(body, host) {
      const request = asker(host);
      const total = () => [...picked.values()].reduce((a, n) => a + n, 0);
      body.innerHTML = `
        <div class="lp-bq" role="dialog" aria-label="Special Order">
          <div class="lp-bq-card">
            ${art(`${UI}butler_quest_bg_ribbon.png`, 'lp-bq-ribbon')}
            ${closeX}
            <div class="lp-bq-head"><span>${pic(b.image, host)}</span><p>Select materials as shown below and I'll get you awesome rewards in return!</p></div>
            <div class="lp-bq-frame">
              <time></time>
              <strong></strong>
              <button type="button" data-pick aria-label="Selectable Materials">${stars(order.stars)}<b></b></button>
              <small>When time is up, try again with new challenges.</small>
            </div>
            <div class="lp-bq-prize"><strong>Reward</strong>${payArt(order.reward)}<b>${esc(payText(order.reward))}</b></div>
            <button class="lp-bq-go" type="button">Get me!</button>
          </div>
        </div>`;
      const go = body.querySelector<HTMLButtonElement>('.lp-bq-go')!;
      const pick = body.querySelector<HTMLButtonElement>('[data-pick]')!;
      const show = () => {
        const over = order.end * 1000 <= Date.now();
        body.querySelector('time')!.textContent = `Time remaining: ${timeLeft(order.end)}`;
        body.querySelector('.lp-bq-frame strong')!.textContent = over ? 'Special Order ended.' : `${order.stars}-star required: ${order.count} material(s)`;
        pick.dataset.on = String(total() > 0);
        pick.disabled = over;
        pick.querySelector('b')!.textContent = `${total()}/${order.count}`;
        go.disabled = over || total() < order.count; // the server takes the exact number only
      };
      show();
      clearInterval(clock);
      clock = setInterval(show, 1000);
      body.querySelector('[data-x]')!.addEventListener('click', () => host.back());
      pick.addEventListener('click', () => host.open(materialsScreen(order, picked, (next) => (picked = next))));
      go.addEventListener('click', guard(async () => {
        const got = await deliverOrder(request, b.id, order.id, picked);
        if (typeof got === 'number') {
          await tell(got === 217118 ? 'Special Order ended.' : 'Failed to load the data. \nPlease try again later.');
          if (got === 217118) host.back();
          return;
        }
        soundEngine.playSfx('reward');
        host.game.refreshBalances();
        host.replace(rewardScreen(got, b));
      }));
    },
  };
}

/** `Butler_Quest_bag.plist`: the player's materials of the wanted grade; a second tap takes another one of the stack. */
function materialsScreen(order: ButlerOrder, before: ReadonlyMap<number, number>, done: (picked: Map<number, number>) => void): Screen {
  return {
    title: 'Selectable Materials',
    bare: true,
    async draw(body, host) {
      const list = await loadOrderMaterials(asker(host), order.stars);
      const picked = new Map(before);
      const total = () => [...picked.values()].reduce((a, n) => a + n, 0);
      body.innerHTML = `
        <div class="lp-bq lp-bq-bag" role="dialog" aria-label="Selectable Materials">
          ${closeX}
          <div class="lp-bq-sheet">
            ${art(`${UI}butler_quest_bag_title.png`, 'lp-bq-title')}
            <p>Only materials you own that meet the conditions will be shown. Select according to the amount shown below.</p>
            <div class="lp-bq-list">${
              list.map((m) => `<button type="button" data-id="${m.id}">${stars(order.stars)}${pic(m.image, host)}<b></b></button>`).join('') ||
              `<div class="lp-bq-none">${art(`${UI}butler_collection_empty.png`)}</div>`
            }</div>
            <footer><span></span><button type="button" data-less>Reset</button><button type="button" data-done>Done</button></footer>
          </div>
        </div>`;
      const show = () => {
        body.querySelector('footer span')!.textContent = `${total()}/${order.count}`;
        body.querySelector<HTMLButtonElement>('[data-less]')!.disabled = total() === 0;
        body.querySelectorAll<HTMLElement>('[data-id]').forEach((el, i) => {
          const n = picked.get(list[i].id) ?? 0;
          el.setAttribute('aria-pressed', String(n > 0));
          el.querySelector('b')!.textContent = n ? `${n}/${list[i].owned}` : String(list[i].owned);
        });
      };
      show();
      body.querySelector('[data-x]')!.addEventListener('click', () => host.back());
      body.querySelector('[data-less]')!.addEventListener('click', () => {
        picked.clear();
        show();
      });
      body.querySelector('[data-done]')!.addEventListener('click', () => {
        done(picked);
        host.back();
      });
      body.querySelectorAll<HTMLElement>('[data-id]').forEach((el, i) =>
        el.addEventListener('click', () => {
          const n = picked.get(list[i].id) ?? 0;
          if (n >= list[i].owned) picked.delete(list[i].id); // around again
          else if (total() >= order.count) return void tell('Please check the maximum number of materials that can be selected.');
          else picked.set(list[i].id, n + 1);
          show();
        }),
      );
    },
  };
}

/** `Butler_Quest_reward.plist`: the letter with what the butler found. */
const rewardScreen = (got: { text: string; image: string; reward: ButlerPay }, b: Butler): Screen => ({
  title: 'Special Order Reward',
  bare: true,
  draw(body, host) {
    body.innerHTML = `
      <div class="lp-bq" role="dialog" aria-label="Special Order Reward">
        ${closeX}
        <div class="lp-bq-letter">
          ${art(`${UI}butler_quest_reward_ribbon.png`, 'lp-bq-ribbon')}
          <span class="lp-bq-by">${pic(got.image || b.image, host)}</span><p>${esc(got.text)}</p>
          <span class="lp-bq-got">${payArt(got.reward)}</span><strong>${esc(payText(got.reward))}</strong>
        </div>
      </div>`;
    body.querySelector('[data-x]')!.addEventListener('click', () => host.back());
  },
});

/** `ButlerMemories_Main.plist`. */
function memoriesScreen(b: Butler): Screen {
  return {
    title: `Making Memories - ${b.name}`,
    look: 'lp-theme-butler',
    async draw(body, host) {
      const { text, list } = await loadMemories(asker(host), b.id);
      body.innerHTML = list.length
        ? `<div class="lp-mem lp-grow"><p>${pic(b.image, host)}<span>${esc(text)}</span></p>${list
            .map((m) => `<article>${pic(m.image, host)}<h3>${esc(m.title)}</h3><button type="button" data-id="${m.id}">Reminisce</button></article>`)
            .join('')}</div>`
        : `<div class="lp-mem lp-mem-none lp-grow">${art(`${UI}butler_memory_main_no_list.png`)}</div>`;
      body.querySelectorAll<HTMLElement>('[data-id]').forEach((el) =>
        el.addEventListener('click', guard(async () => {
          const pages = await openMemory(asker(host), b.id, Number(el.dataset.id));
          if (pages?.length) host.open(storyScreen(b, pages));
          else await refused();
        })),
      );
    },
  };
}

/** A memory played page by page (`ButlerMemories_Make.plist`). */
function storyScreen(b: Butler, pages: Array<{ image: string; line: string }>): Screen {
  let at = 0;
  return {
    title: b.name,
    bare: true,
    draw(body, host) {
      const p = pages[at];
      const last = at === pages.length - 1;
      body.innerHTML = `
        <div class="lp-story" role="dialog" aria-label="${esc(b.name)}">
          ${pic(p.image, host)}
          <button class="lp-story-back" type="button" data-x aria-label="Back">${art(`${UI}butler_btn_back.png`)}</button>
          <button class="lp-story-say" type="button" data-next><strong>[${esc(b.name)}]</strong><span>${esc(p.line)}</span>${art(`${UI}butler_memory_btn_${last ? 'end' : 'next'}.png`)}</button>
        </div>`;
      body.querySelector('[data-x]')!.addEventListener('click', () => host.back());
      body.querySelector('[data-next]')!.addEventListener('click', () => {
        if (last) return host.back();
        at++;
        host.show();
      });
    },
  };
}
