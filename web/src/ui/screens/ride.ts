import { soundEngine } from '../../audio/soundEngine';
import type { SquareAsk } from '../../net/fishing';
import { buyRideOffer, chooseRidePet, loadRaceInfo, loadRideShop, makeRaceRoom, type RidePet } from '../../net/race';
import { art, ask as question, esc, tell } from '../dom';
import { guard, refused } from './garden';
import type { Screen } from './host';
import { itemArt } from './shop';

const UI = '/ui_assets/UIImage_hd/';
const point = `<img class="lp-coin" src="${UI}square_ridingpet_exchange_shop_point2.png" alt="Ride Points" />`;
export const NO_TICKETS = 'Not enough Entry Tickets. Please check it again.';

/** The Ride Exchange (`square_ridingpet_exchange_shop.plist`). `play` moves the player to the race. */
export function rideShop(ask: SquareAsk, play: (world: Uint8Array) => void): Screen {
  return {
    title: 'Ride Exchange',
    look: 'lp-theme-ride',
    async draw(body, host) {
      const s = await loadRideShop(ask);
      const cdn = host.game.cdnHost();
      body.innerHTML = `
        <div class="lp-ride-banner"><p>You can change the items below with Ride Points. Your points would be diminished according to the items after the exchange.</p><span>${point}${s.points.toLocaleString()}</span></div>
        <button class="lp-ride-race" type="button">Riding Pet Race</button>
        <div class="lp-ride-grid lp-grow">${
          s.offers
            .map(
              (o, i) =>
                `<button type="button" data-i="${i}" ${o.owned ? 'disabled' : ''} aria-label="${esc(o.name)}, ${o.price} Ride Points"><span class="lp-shop-art">${itemArt(o.code, cdn)}</span>${o.owned ? '<em>Collected</em>' : ''}<b>${point}${o.price.toLocaleString()}</b></button>`,
            )
            .join('') || '<div class="sb-empty">Empty</div>'
        }</div>
        <p class="lp-ride-note">All your Ride Points will reset after Ride Exchange closes. Please use them all before the closure.</p>`;
      body.querySelector('.lp-ride-race')!.addEventListener('click', () => host.open(raceScreen(ask, play)));
      body.querySelectorAll<HTMLElement>('[data-i]').forEach((el) =>
        el.addEventListener('click', guard(async () => {
          const o = s.offers[Number(el.dataset.i)];
          if (o.price > s.points) return void (await tell('You have not enough Ride Points to make the purchase.'));
          if (!(await question(`${o.name}\nExchange it for ${o.price.toLocaleString()} Ride Points?`, 'OK', 'CANCEL', itemArt(o.code, cdn)))) return;
          if (await buyRideOffer(ask, s.shop, o)) {
            soundEngine.playSfx('reward');
            await tell('Purchase Complete');
          } else await refused();
          host.show();
        })),
      );
    },
  };
}

const STATS: ReadonlyArray<readonly [keyof RidePet & ('power' | 'speed' | 'stamina'), string]> = [
  ['power', 'Strength'],
  ['speed', 'Speed'],
  ['stamina', 'Stamina'],
];

/** Choose Race (`square_ridingpet_game_select.plist`) with My Ride Pets (`square_ridingpet_game_choice_pet.plist`) under it. */
export function raceScreen(ask: SquareAsk, play: (world: Uint8Array) => void): Screen {
  return {
    title: 'Choose Race',
    look: 'lp-theme-race',
    async draw(body, host) {
      const info = await loadRaceInfo(ask);
      const cdn = host.game.cdnHost();
      body.innerHTML = `
        <p class="lp-race-me"><span aria-label="Holding Entry Ticket ${info.tickets}/${info.maxTickets}">${art(`${UI}square_ridingpet_game_ticket.png`)}${info.tickets}/${info.maxTickets}</span>
          <span>Lv.${info.level}</span><span>${art(`${UI}ridingpet_grade_ico_s_0${Math.min(5, Math.max(1, info.grade))}.png`)}${esc(info.gradeName)}</span></p>
        <div class="lp-race-banner">${art(`${UI}square_ridingpet_game_main_subtitle.png`)}<button type="button" data-go>Normal Game</button></div>
        <div class="lp-race-pets lp-grow">${art(`${UI}square_ridingpet_choose_pet_title.png`, 'lp-race-title')}${
          info.pets
            .map(
              (p, i) =>
                `<button type="button" data-i="${i}" aria-pressed="${p.id === info.chosen}"><strong>${esc(p.name)}</strong><span class="lp-shop-art">${itemArt(p.code, cdn)}</span><span class="lp-race-stats">${STATS.map(([k, label], n) => `<i style="--v:${Math.min(100, p[k])}%;--k:${n + 1}">${label}<b>${p[k]}</b></i>`).join('')}</span></button>`,
            )
            .join('') ||
          `<p class="lp-race-none">${art(`${UI}square_ridingpet_info_empty.png`)}No Riding Pets are available.\nOnly Pets with My Pet status can be played. \nCheck your pet status.</p>`
        }</div>`;
      body.querySelectorAll<HTMLElement>('[data-i]').forEach((el) =>
        el.addEventListener('click', guard(async () => {
          if (!(await chooseRidePet(ask, info.pets[Number(el.dataset.i)].id))) await refused();
          host.show();
        })),
      );
      body.querySelector('[data-go]')!.addEventListener('click', guard(async () => {
        if (!info.pets.length) return void (await tell('No Riding Pets are available.\nOnly Pets with My Pet status can be played. \nCheck your pet status.'));
        if (!info.tickets) return void (await tell(NO_TICKETS));
        const world = await makeRaceRoom(ask);
        if (!world) return void (await tell("You can't make the Room. Please try later."));
        host.close();
        play(world);
      }));
    },
  };
}
