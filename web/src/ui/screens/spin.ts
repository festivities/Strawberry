import { soundEngine } from '../../audio/soundEngine';
import { api } from '../../net/gameApi';
import { itemName, loadItemNames } from '../../net/itemNames';
import { resolveAssetUrl } from '../../net/urls';
import { art, errorText, esc, tell } from '../dom';
import type { Screen, ScreenHost } from './host';
import { coin, itemArt } from './shop';

interface Prize {
  getImagePath: string;
  rewardValue: number;
  itemCd: string;
  probability: number;
  showPriority: number;
}

interface Group {
  detailList: Prize[];
}

interface Spin {
  spinSeq: number;
  price: number;
  paymentType: string;
  freeChanceList: Array<{ freeChangeType: number }>;
  resourceList: Array<{ resourceType: number; imagePath: string }>;
  rewardList: Group[];
  paymentTypeHigh?: string;
  priceHigh?: number;
  rewardListHigh?: Group[];
}

interface Won {
  showPriority: number;
  rewardValue: number;
  itemCode: string;
  itemName: string;
}

const SLOTS = 8;
/** Clockwise turn that puts slot `p` (1 to 8, clockwise from the top of the picture) under the arrow. */
export const slotTurn = (p: number): number => (SLOTS + 1 - p) * (360 / SLOTS) - 180 / SLOTS;

/** Lucky Spin (`luckyspin01.plist`) and Jackpot Spin (`jackpot_spin.plist`), laid out on their 320 x 690 board. */
function spinScreen(jackpot: boolean): Screen {
  const name = jackpot ? 'Jackpot Spin' : 'Lucky Spin';
  let high = false;
  return {
    title: name,
    bare: true,
    async draw(body, host) {
      const spin = (await api<Spin[]>(jackpot ? '/v4/luckyspin/jackpot/list/inprogress' : '/v4/luckyspin/list/inprogress'))[0];
      if (!spin) throw new Error(`No ${name}s in progress.`);
      const url = (type: number) => {
        const path = spin.resourceList.find((r) => r.resourceType === type)?.imagePath;
        return path ? resolveAssetUrl(`/${path}`, host.game.cdnHost()) : '';
      };
      const free = !jackpot && spin.freeChanceList.some((f) => f.freeChangeType > 0);
      const price = high ? (spin.priceHigh ?? 0) : spin.price;
      const unit = high ? (spin.paymentTypeHigh ?? 'CASH') : spin.paymentType;
      body.innerHTML = `
        <div class="lp-spin" role="dialog" aria-label="${name}">
          <div class="lp-spin-board" style="background-image:url('${esc(url(2))}'),url('${esc(url(1))}')">
            <img class="lp-spin-wheel" src="${esc(url(high ? 6 : 0))}" alt="" />
            <img class="lp-spin-arrow" src="/ui_assets/UIImage_hd/luckyspin_arrow.png" alt="" />
            <button class="lp-spin-x" type="button" aria-label="Close"><img src="/ui_assets/UIImage_hd/luckyspin_btn_close.png" alt="" /></button>
            ${jackpot ? `<button class="lp-spin-switch" type="button" aria-label="${high ? 'Cash' : 'Gems'}"><img src="/ui_assets/UIImage_hd/jackpotspin_btn_switch_${high ? 'cash' : 'gem'}.png" alt="" /></button>` : ''}
            <button class="lp-spin-go" type="button" data-red="${!jackpot}">${free ? 'Free' : `${coin(unit)}${price.toLocaleString()}`}</button>
            <button class="lp-spin-list" type="button">Item List</button>
          </div>
        </div>`;
      const wheel = body.querySelector<HTMLElement>('.lp-spin-wheel')!;
      let busy = false;
      const idle = (run: () => void) => () => void (busy ? tell("You can't do that while spinning.\nWait for the spin to end and then try again.") : run());
      body.querySelector('.lp-spin-x')?.addEventListener('click', idle(() => host.back()));
      body.querySelector('.lp-spin-switch')?.addEventListener('click', idle(() => {
        high = !high;
        host.show();
      }));
      body.querySelector('.lp-spin-list')?.addEventListener('click', idle(() =>
        host.open(prizeScreen((high ? spin.rewardListHigh : spin.rewardList) ?? [])),
      ));
      body.querySelector('.lp-spin-go')?.addEventListener('click', idle(async () => {
        busy = true;
        try {
          const reply = await api<{ historyList: Won[] }>('/v4/luckyspin/purchasenplay', {
            spinSeq: spin.spinSeq,
            coinUnit: unit,
            price,
            freeChance: free ? 1 : 0,
            spinType: jackpot ? 'JACKPOT' : 'LUCKY',
            isHighPrice: high,
          });
          const won = reply.historyList[0];
          const turn = 5 * 360 + slotTurn(won.showPriority);
          await wheel
            .animate([{ transform: 'rotate(0)' }, { transform: `rotate(${turn}deg)` }], { duration: 4200, easing: 'cubic-bezier(.12,.7,.15,1)', fill: 'forwards' })
            .finished;
          soundEngine.playSfx('reward');
          if (won.itemCode) await tell(`You got ${won.itemName}!`, itemArt(won.itemCode, host.game.cdnHost()));
          else await tell(`You got ${won.rewardValue.toLocaleString()} Gems!`);
        } catch (err) {
          const text = errorText(err);
          await tell(high && text === 'Not enough gems.' ? 'Not enough Cash.' : text);
        }
        host.game.refreshBalances();
        if (body.isConnected) host.show();
      }));
    },
  };
}

function prizeScreen(groups: Group[]): Screen {
  return {
    title: 'Item List',
    look: 'lp-theme-wearing',
    async draw(body, host: ScreenHost) {
      const rows = groups.flatMap((g) => g.detailList).sort((a, b) => a.showPriority - b.showPriority);
      await loadItemNames(rows.flatMap((r) => r.itemCd || [])).catch(() => undefined);
      const total = rows.reduce((n, r) => n + r.probability, 0) || 1;
      body.innerHTML = `
        <p class="lp-bar">Get one of the following items randomly each time you spin.</p>
        <div class="lp-list">${rows
          .map((r) => `<div class="lp-row"><span class="lp-row-art">${r.itemCd ? itemArt(r.itemCd, host.game.cdnHost()) : art(resolveAssetUrl(`/${r.getImagePath}`, host.game.cdnHost()))}</span><strong>${r.itemCd ? esc(itemName({ itemCode: r.itemCd }) || 'Item') : `${r.rewardValue.toLocaleString()} Gems`}</strong><span class="sb-hint">${((100 * r.probability) / total).toFixed(1).replace(/\.0$/, '')}%</span></div>`)
          .join('')}</div>`;
    },
  };
}

export const luckySpin = spinScreen(false);
export const jackpotSpin = spinScreen(true);
