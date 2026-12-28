import { ApiError, buyTickets, faceTickets, ticketPacks, type TicketPack } from '../net/gameApi';
import { fetchCoinBalance } from '../net/avatarApi';
import { soundEngine } from '../audio/soundEngine';
import { art, ask, errorText, esc, tell } from './dom';

const ui = (name: string): string => art(`/ui_assets/UIImage_hd/${name}.png`);

/**
 * The shop for Face Shop tickets (`FaceShopTicket_popup.plist`) [S] `NaFSVoucherShopLayer` 0x1be3154. Packs and prices are
 * the server's. Resolves to the number of tickets the player has when it closes.
 */
export async function openTicketShop(onBalance: () => void): Promise<number> {
  const packs = await ticketPacks();
  let own = await faceTickets();
  const box = document.createElement('dialog');
  box.className = 'lp-tickets';
  const price = (p: TicketPack) => `${ui(p.paymentType === 'CASH' ? 'faceshop_popup_btn_icon_cash' : 'faceshop_popup_btn_icon_gem')}${p.finalPrice.toLocaleString()}`;
  box.innerHTML = `
    <button class="lp-tickets-back" type="button" aria-label="Close">${ui('btn_back01')}</button>
    <header>${ui('faceshop_popup_banner1')}<p>Change as many face parts
as you like with just one ticket.
Make your avatar stand out 
more than ever before!</p></header>
    <p class="lp-tickets-own">${ui('faceshop_icon_ticket')}MY TICKETS <b>${own}</b></p>
    <ul>${packs
      .map(
        (p, i) => `<li>${ui('faceshop_popup_item01')}<div><strong>${esc(p.productName || 'Face Shop tickets')}</strong>
          ${p.baseDiscountPercentage > 0 ? `<small><s>${p.standardPrice.toLocaleString()}</s> ${p.baseDiscountPercentage}% off!</small>` : ''}
          <button type="button" data-i="${i}" aria-label="BUY ${esc(p.productName)}, ${p.finalPrice} ${p.paymentType === 'CASH' ? 'Cash' : 'Gems'}">${price(p)}</button></div></li>`,
      )
      .join('')}</ul>`;
  document.body.append(box);
  box.showModal();
  box.querySelector('.lp-tickets-back')!.addEventListener('click', () => box.close());
  box.querySelectorAll<HTMLButtonElement>('[data-i]').forEach((b) =>
    b.addEventListener('click', async () => {
      const pack = packs[Number(b.dataset.i)];
      if (!(await ask('If you press the Buy button, it will be purchased immediately and you can use it right away. You cannot cancel after the purchase.', 'BUY'))) return;
      b.disabled = true;
      try {
        if ((await fetchCoinBalance(pack.paymentType)) < pack.finalPrice) await tell(pack.paymentType === 'CASH' ? 'Not enough Cash.' : 'Not enough gems.');
        else {
          await buyTickets(pack);
          own = await faceTickets();
          box.querySelector('.lp-tickets-own b')!.textContent = String(own);
          soundEngine.playSfx('save');
          onBalance();
          await tell('You got Face Shop tickets!');
        }
      } catch (err) {
        await tell(err instanceof ApiError ? 'Failed to purchase.' : errorText(err));
      }
      b.disabled = false;
    }),
  );
  return new Promise((resolve) =>
    box.addEventListener('close', () => {
      box.remove();
      resolve(own);
    }),
  );
}
