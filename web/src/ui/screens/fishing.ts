import { soundEngine } from '../../audio/soundEngine';
import { claimBossPage, loadBossPage } from '../../net/boss';
import { buyGear, claimFishPage, loadExchange, loadFishPage, loadGear, trade, useGear, type SquareAsk } from '../../net/fishing';
import { resolveAssetUrl } from '../../net/urls';
import { art, ask as question, esc, tell } from '../dom';
import { guard, refused } from './garden';
import type { Screen } from './host';
import { coin, itemArt } from './shop';

const UI = '/ui_assets/UIImage_hd/';
const RANKS = ['', 'c', 'b', 'a', 's'];

/** The fish book (`FishingCollectionListPopup2.plist`): nine fish a page, and a reward for a full page. */
export function fishBook(ask: SquareAsk): Screen {
  let page = 1;
  return {
    title: 'Fish',
    look: 'lp-fishbook',
    async draw(body, host) {
      const p = await loadFishPage(ask, page);
      body.innerHTML = `
        <div class="lp-fish-grid lp-grow">${p.fish
          .map((f) =>
            f.count
              ? `<figure>${art(`${UI}img_fishing_badge_small_${RANKS[f.level] ?? 'c'}1.png`, 'lp-fish-badge')}<small>${f.count > 99 ? '99+' : f.count}</small>${art(resolveAssetUrl(f.image, host.game.cdnHost()), 'lp-fish-img')}<figcaption>${esc(f.name)}</figcaption></figure>`
              : `<figure data-locked="true">${art(`${UI}img_fishing_collectionpop_fishsilhouette.png`, 'lp-fish-img')}<figcaption>?</figcaption></figure>`,
          )
          .join('')}</div>
        <button class="lp-fish-claim" type="button" ${p.complete && !p.claimed ? '' : 'disabled'}>${p.claimed ? 'Done' : `Claim Reward ${coin('GEM')}${p.gems}`}</button>
        <button class="lp-btn lp-btn-white lp-btn-sm lp-fish-boss" type="button">Boss Fish</button>
        <div class="lp-fish-pages"><button type="button" data-to="${p.page - 1}" ${p.page > 1 ? '' : 'disabled'} aria-label="Back">${art(`${UI}btn_fishing_collectionpop_pagearrow_r.png`)}</button><span>${p.page} / ${p.pages}</span><button type="button" data-to="${p.page + 1}" ${p.page < p.pages ? '' : 'disabled'} aria-label="Next">${art(`${UI}btn_fishing_collectionpop_pagearrow_l.png`)}</button></div>`;
      body.querySelectorAll<HTMLElement>('[data-to]').forEach((b) =>
        b.addEventListener('click', () => {
          page = Number(b.dataset.to);
          host.show();
        }),
      );
      body.querySelector('.lp-fish-boss')!.addEventListener('click', () => host.open(bossBook(ask)));
      body.querySelector('.lp-fish-claim')?.addEventListener('click', guard(async () => {
        if (await claimFishPage(ask, p.page)) {
          soundEngine.playSfx('reward');
          await tell(`You got ${p.gems} Gems!`);
          host.game.refreshBalances();
        } else await refused();
        host.show();
      }));
    },
  };
}

/** The bosses caught in raids (`FishingCollection_Cell_Boss.plist`), with one reward a page. */
function bossBook(ask: SquareAsk): Screen {
  let page = 1;
  return {
    title: 'Boss Fish',
    look: 'lp-fishbook',
    async draw(body, host) {
      const p = await loadBossPage(ask, page);
      const picture = art(p.caught ? resolveAssetUrl(p.image, host.game.cdnHost()) : `${UI}img_fishing_collectionpop_fishsilhouette.png`, 'lp-fish-img');
      body.innerHTML = `
        <div class="lp-fish-bosspage lp-grow">${picture}<strong>${p.caught ? esc(p.name) : '?'}</strong>
          <p>${p.caught ? esc(p.text) : 'You have no\n Boss Fish.'}</p><small>Total Fish: ${p.caught.toLocaleString()}</small><p>${esc(p.reward)}</p></div>
        <button class="lp-fish-claim" type="button" ${p.caught && !p.claimed ? '' : 'disabled'}>${p.claimed ? 'Done' : 'Claim Reward'}</button>
        ${p.pages > 1 ? `<div class="lp-fish-pages"><button type="button" data-to="${p.page - 1}" ${p.page > 1 ? '' : 'disabled'} aria-label="Back">${art(`${UI}btn_fishing_collectionpop_pagearrow_r.png`)}</button><span>${p.page} / ${p.pages}</span><button type="button" data-to="${p.page + 1}" ${p.page < p.pages ? '' : 'disabled'} aria-label="Next">${art(`${UI}btn_fishing_collectionpop_pagearrow_l.png`)}</button></div>` : ''}`;
      body.querySelectorAll<HTMLElement>('[data-to]').forEach((b) =>
        b.addEventListener('click', () => {
          page = Number(b.dataset.to);
          host.show();
        }),
      );
      body.querySelector('.lp-fish-claim')!.addEventListener('click', guard(async () => {
        if (await claimBossPage(ask, p.page)) {
          soundEngine.playSfx('reward');
          await tell(p.reward);
          host.game.refreshBalances();
        } else await refused();
        host.show();
      }));
    },
  };
}

/** Bait Shop and Fishing Bag in one (`Fishing_Shop.plist`, `Fishing_Bag.plist`): buy a pack, or use one that is owned. */
export function baitShop(ask: SquareAsk): Screen {
  let using = 0;
  return {
    title: 'Bait Shop',
    look: 'lp-fishbook',
    async draw(body, host) {
      const gear = await loadGear(ask);
      body.innerHTML = `
        <div class="lp-fish-shop lp-grow">${gear
          .map(
            (g, i) => `
          <article><span class="lp-fish-pouch">${art(resolveAssetUrl(/^https?:/.test(g.image) ? g.image : `/${g.image}`, host.game.cdnHost()))}</span>
            <div class="lp-grow"><strong>${esc(g.name)}</strong><p>${esc(g.text)}</p><small>Owned ${g.owned.toLocaleString()}</small></div>
            <div class="lp-fish-act"><button class="lp-btn lp-btn-coral lp-btn-sm" type="button" data-buy="${i}">${coin('GEM')}${g.gems.toLocaleString()}</button>${g.owned ? (using === g.id ? '<b>IN USE</b>' : `<button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-use="${i}">Use</button>`) : ''}</div></article>`,
          )
          .join('')}</div>
        <p class="lp-fish-note">Basic bait is set by default.</p>`;
      body.querySelectorAll<HTMLElement>('[data-buy]').forEach((b) =>
        b.addEventListener('click', guard(async () => {
          const g = gear[Number(b.dataset.buy)];
          if (!(await question(`Would you like to purchase ${g.name} for ${g.gems.toLocaleString()} Gems?`, 'BUY'))) return;
          const no = await buyGear(ask, g);
          await tell(no ?? 'Purchase complete!');
          host.game.refreshBalances();
          host.show();
        })),
      );
      body.querySelectorAll<HTMLElement>('[data-use]').forEach((b) =>
        b.addEventListener('click', guard(async () => {
          const g = gear[Number(b.dataset.use)];
          if (!(await question('Use this bait?', 'Use'))) return;
          if (await useGear(ask, g)) {
            using = g.id;
            await tell('Bait Change Complete');
          } else await refused();
          host.show();
        })),
      );
    },
  };
}

/** The Boss Coin exchange: what the coins from Boss Raids are for. */
export function exchangeOffice(ask: SquareAsk): Screen {
  const boss = `<img class="lp-coin" src="${UI}fishing_exchangeoffice_fishcoin_m.png" alt="Boss Coins" />`;
  return {
    title: 'Exchange',
    look: 'lp-fishbook',
    async draw(body, host) {
      const e = await loadExchange(ask);
      body.innerHTML = `
        <p class="lp-bar">${esc(e.title)}<span>${boss}${e.coins.toLocaleString()}</span></p>
        <p class="lp-fish-note">${esc(e.text)}</p>
        <div class="lp-shop-grid lp-grow">${e.trades
          .map(
            (t, i) =>
              `<button class="lp-shop-tile" type="button" data-i="${i}" aria-label="${esc(t.name)}, ${t.price} Boss Coins"><span class="lp-shop-art">${itemArt(t.code, host.game.cdnHost())}</span><b>${esc(t.name)}</b><span class="lp-price">${boss}${t.price.toLocaleString()}</span></button>`,
          )
          .join('')}</div>`;
      body.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
        b.addEventListener('click', guard(async () => {
          const t = e.trades[Number(b.dataset.i)];
          if (t.price > e.coins) return void (await tell('Not enough Boss Coins.\nCollect them more at Boss Raids.'));
          if (!(await question(`${t.name}\nExchange it for ${t.price.toLocaleString()} Boss Coins?`, 'OK', 'CANCEL', itemArt(t.code, host.game.cdnHost())))) return;
          if (await trade(ask, t)) {
            soundEngine.playSfx('reward');
            await tell('Purchase Complete!');
          } else await refused();
          host.show();
        })),
      );
    },
  };
}
