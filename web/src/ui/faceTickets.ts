import { ApiError, buyTickets, ticketPacks } from '../net/gameApi';
import { fetchCoinBalance } from '../net/avatarApi';
import { art, ask, errorText, esc, tell } from './dom';

const ui = (name: string): string => art(`/ui_assets/UIImage_hd/${name}.png`);

/**
 * The shop for Face Shop tickets (`FaceShopTicket_popup.plist`, strings 8458, 8385, 2044, 8390) [S] `NaFSVoucherShopLayer`
 * 0x1be3154. Packs and prices are the server's. It closes by itself after a purchase; resolves to whether there was one.
 */
export async function openTicketShop(onBalance: () => void): Promise<boolean> {
  const packs = await ticketPacks();
  let bought = false;
  const box = document.createElement('dialog');
  box.className = 'lp-tickets';
  box.innerHTML = `
    <button class="lp-tickets-back" type="button" aria-label="Close">${ui('btn_back01')}</button>
    <header>${ui('faceshop_popup_banner1')}<p>How do you like the new look?
Now make your avatar even better!</p></header>
    <ul>${packs
      .map(
        (p, i) => `<li>${ui('faceshop_popup_item01')}<div><strong>Face Shop tickets ${ui('faceshop_popup_icon_x')}${p.voucherGiveCount}</strong>
          ${p.baseDiscountPercentage > 0 ? `<small>${p.baseDiscountPercentage}% off!</small>` : ''}
          <button type="button" data-i="${i}" aria-label="BUY ${esc(p.productName)}, ${p.finalPrice} ${p.paymentType === 'CASH' ? 'Cash' : 'Gems'}">${ui(p.paymentType === 'CASH' ? 'faceshop_popup_btn_icon_cash' : 'faceshop_popup_btn_icon_gem')}${p.finalPrice.toLocaleString()}</button></div></li>`,
      )
      .join('')}</ul>
    <footer>${ui('faceshop_ticket_noti_icon')}Your tickets will be activated on purchase.</footer>`;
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
          bought = true;
          onBalance();
          box.close();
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
      resolve(bought);
    }),
  );
}
