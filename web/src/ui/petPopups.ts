import { itemAssetBasePath } from '../avatar/itemcode';
import { soundEngine } from '../audio/soundEngine';
import { callPet, callPetForGems, petDetail, savePetMemo, touchPet, type PetAnswer, type PetSpecies } from '../net/gameApi';
import { resolveAssetUrl } from '../net/urls';
import { art, ask, errorText, esc, tell } from './dom';

/** Popups about pets: Details of the Minipet Book, somebody's pet, the wait for the next visit, and a new pet. */

const UI = '/ui_assets/UIImage_hd/';
const ui = (name: string, className = ''): string => art(`${UI}${name}.png`, className);
const MEMO_MAX = 50;

const picture = (code: string, cdn: string): string => {
  const base = resolveAssetUrl(itemAssetBasePath(code) ?? '', cdn);
  return art(`${base}/dp.png`, '', `${base}/0_0.png`);
};

/** `NaPetCallPurchasePopup::GetActivityRemainTimeStr` with the letters of strings 1217 and 1218. */
export function remainText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const [d, h, m] = [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60];
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return m > 0 ? `${m}m` : `${s}s`;
}

/** What a pet is up to [S] `NaPetBookDetailPopup::SetPetCurrentState` 0x1f253b8 and `NaPetProfilePopup` 0x210fbbc. */
export function petState(p: PetSpecies, inRoom: boolean): string {
  if (p.level > 0) {
    if (p.petSleepingYn) return 'Sleeping';
    return p.representYn || p.arrangedYn || inRoom ? 'My Pet' : 'Wandering';
  }
  if (!p.arrangedYn) return 'Not sure';
  return p.exposureYn ? 'Visiting a Room' : 'Out and About';
}

function open(html: string, className: string): { box: HTMLDialogElement; done: Promise<void> } {
  const box = document.createElement('dialog');
  box.className = `lp-pet ${className}`;
  box.innerHTML = html;
  document.body.append(box);
  box.addEventListener('click', (e) => {
    if (e.target === box || (e.target as Element).closest('[data-close]')) box.close();
  });
  const done = new Promise<void>((resolve) =>
    box.addEventListener('close', () => {
      box.remove();
      resolve();
    }),
  );
  box.showModal();
  return { box, done };
}

const closeButton = `<button class="lp-pet-x" type="button" data-close aria-label="Close">${ui('img_minipet_btn_popclose')}</button>`;

interface PetPopup {
  cdn: string;
  /** The player's own: with the memo to write and the calls. */
  own: boolean;
  /** Seen in a scene, not in the book. */
  inRoom?: boolean;
}

/** `Minipet_book_pop_petinfo.plist`, and `Minipet_petprofile.plist` for a pet met in a scene. Resolves true when it changed something. */
export async function petInfo(petId: string, { cdn, own, inRoom = false }: PetPopup): Promise<boolean> {
  let pet: PetSpecies;
  try {
    pet = await petDetail(petId);
  } catch (err) {
    await tell(errorText(err));
    return false;
  }
  let changed = false;
  const { box, done } = open('', 'lp-pet-info');
  const draw = () => {
    const name = pet.petName || pet.raceNm;
    const met = new Date(Number(pet.firstVisited));
    const hasMet = Number(pet.firstVisited) > 0;
    const two = (n: number) => String(n).padStart(2, '0');
    const teased = ui('img_minipet_book_petinfo_gift_tease', 'lp-pet-tease');
    const remain = Number(pet.defaultCallRemainTimestamp);
    const callable = own && !inRoom && !pet.finalLevelYn && !pet.exposureYn && petId !== '0';
    box.innerHTML = `
      ${pet.level > 0 ? ui('img_minipet_petinfo_mypet_badge', 'lp-pet-mine') : ''}${closeButton}
      <div class="lp-pet-stage">
        ${ui('img_minipet_book_petinfo_title', 'lp-pet-title')}
        <span class="lp-pet-dp">${picture(pet.skinCode, cdn)}</span>
        ${pet.level > 0 ? `<button class="lp-pet-heart" type="button" data-heart aria-label="Give Hearts">${ui('profile_popup_ico_heart')}</button>` : ''}
        <p class="lp-pet-hearts">${ui('profile_popup_ico_heart')}<b data-hearts>${pet.receiveHeart.toLocaleString()}</b></p>
        <strong>${esc(name)}</strong>
        <p class="lp-pet-gauge" style="--v:${pet.maxExp > 0 ? Math.min(1, pet.exp / pet.maxExp) : 0}" data-empty="${pet.exp <= 0}"><b>${pet.exp}</b>/${pet.maxExp}</p>
        <dl>
          <div>${ui('img_minipet_book_petinfo_icon01')}<dt>First Met</dt><dd>${hasMet ? `<small>${met.getFullYear()}</small>${two(met.getMonth() + 1)}/${two(met.getDate())}` : teased}</dd></div>
          <div>${ui('img_minipet_book_petinfo_icon02')}<dt>Status</dt><dd class="lp-pet-state">${petState(pet, inRoom)}</dd></div>
          <div>${ui('img_minipet_book_petinfo_icon03')}<dt>Gift</dt><dd>${pet.giftItemCode ? picture(pet.giftItemCode, cdn) : teased}</dd></div>
        </dl>
      </div>
      <div class="lp-pet-memo"><b>Memo</b>${own && petId !== '0' ? '<button type="button" data-edit>Edit</button>' : ''}<p>${esc(pet.petMemo) || (own ? 'Enter a memo.' : '')}</p></div>
      ${
        callable
          ? `<div class="lp-pet-call">${
              pet.defaultCallYn
                ? `<button class="lp-pet-btn" type="button" data-call>${ui('img_minipet_book_petinfo_icon_call')}Call now</button>`
                : `${remain > 0 ? `<p>${ui('img_minipet_book_card_timericon')}Can call again in ${remainText(remain)}.</p>` : ''}<button class="lp-pet-btn" type="button" data-pay>Call Now ${ui('img_minipet_gem01')}<em>${pet.callPrice.toLocaleString()}</em></button>`
            }</div>`
          : ''
      }`;
    const on = (what: string, run: () => Promise<void>) => {
      const b = box.querySelector<HTMLButtonElement>(`[data-${what}]`);
      b?.addEventListener('click', () => {
        b.disabled = true;
        void run()
          .catch((err: unknown) => tell(errorText(err)))
          .finally(() => (b.disabled = false));
      });
    };
    on('heart', async () => {
      const answer = await touchPet(petId, true);
      if (!answer) return void (await tell('Please try again later.'));
      soundEngine.playSfx('heart');
      pet.receiveHeart = Number(answer.pet_heart_recv_count ?? pet.receiveHeart + 1);
      box.querySelector('[data-hearts]')!.textContent = pet.receiveHeart.toLocaleString();
    });
    on('edit', async () => {
      const memo = await askMemo(pet.petMemo);
      if (memo === null) return;
      await savePetMemo(petId, memo);
      pet = await petDetail(petId); // as the server keeps it
      changed = true;
      draw();
    });
    on('call', async () => {
      await callPet(petId);
      changed = true;
      box.close();
    });
    on('pay', async () => {
      if (!(await payForCall(pet))) return;
      changed = true;
      box.close();
    });
  };
  draw();
  await done;
  return changed;
}

/** String 1199, then the paid call. */
async function payForCall(pet: PetSpecies): Promise<boolean> {
  if (!pet.arrangedYn) {
    await tell('Try placing pet items \nto attract pets into your room!');
    return false;
  }
  if (!(await ask(`Use ${pet.callPrice} Gems to call your selected pets?\nYour pets will only stay for a limited time, so don't forget to pet them soon!`))) return false;
  await callPetForGems(pet.petId);
  return true;
}

/** `Minipet_book_pop_petinfo_memoedit.plist`; null when left alone. */
async function askMemo(old: string): Promise<string | null> {
  let saved: string | null = null;
  const { box, done } = open(
    `<div class="lp-pet-memo"><b>Memo</b><output>${[...old].length}/${MEMO_MAX}</output><textarea maxlength="${MEMO_MAX}" aria-label="Memo" placeholder="Enter a memo.">${esc(old)}</textarea></div>
     <button class="lp-pet-save" type="button" data-save>SAVE</button>`,
    'lp-pet-write',
  );
  const field = box.querySelector('textarea')!;
  field.focus();
  field.addEventListener('input', () => (box.querySelector('output')!.textContent = `${[...field.value].length}/${MEMO_MAX}`));
  box.querySelector('[data-save]')!.addEventListener('click', () => {
    saved = field.value.replace(/[\r\n]+/g, ' ').trim();
    box.close();
  });
  await done;
  return saved;
}

/** `Minipet_pop_waiting.plist`: the pet is out; Gems bring it at once. Resolves true when it was called. */
export async function petWaiting(petId: string, cdn: string): Promise<boolean> {
  const pet = await petDetail(petId);
  const until = Date.now() + Number(pet.defaultCallRemainTimestamp);
  const left = pet.maxPaidCallCount - pet.paidCallCount;
  let called = false;
  const { box, done } = open(
    `${closeButton}
     <h2>Time till next visit</h2>
     <p class="lp-pet-left">${ui('img_minipet_timericon')}<b data-left>${remainText(until - Date.now())}</b></p>
     <div class="lp-pet-deco">${ui('minipet_img_popdeco01')}<span>${picture(pet.skinCode, cdn)}</span></div>
     <strong>${esc(pet.petName || pet.raceNm)}</strong>
     <p class="lp-pet-gauge" style="--v:${pet.maxExp > 0 ? Math.min(1, pet.exp / pet.maxExp) : 0}" data-empty="${pet.exp <= 0}"><b>${pet.exp}</b>/${pet.maxExp}</p>
     <p class="lp-pet-tip">Pets will leave after a certain amount of time.<br />Don't forget to cuddle them!</p>
     <button class="lp-pet-btn" type="button" data-pay ${left > 0 ? '' : 'disabled'}>Call Now ${ui('img_minipet_gem01')}<em>${pet.callPrice.toLocaleString()}</em></button>
     <p class="lp-pet-chance">Remaining 'Call Now' <b>${left}</b>/${pet.maxPaidCallCount}</p>`,
    'lp-pet-wait',
  );
  const clock = setInterval(() => (box.querySelector('[data-left]')!.textContent = remainText(until - Date.now())), 1000);
  box.querySelector('[data-pay]')!.addEventListener('click', () =>
    void payForCall(pet).then(
      (ok) => {
        called = ok;
        if (ok) box.close();
      },
      (err: unknown) => tell(errorText(err)),
    ),
  );
  await done;
  clearInterval(clock);
  return called;
}

/** `Minipet_popup_mypet.plist`, then `Minipet_popup_gift.plist`: a pet has become the player's own. */
export async function petAdopted(answer: PetAnswer, cdn: string): Promise<void> {
  soundEngine.playSfx('reward');
  const ok = '<button class="lp-pet-ok" type="button" data-close autofocus>OK</button>';
  await open(
    `<p class="lp-pet-news">Yes! You got a new pet! <br />Now we'll always be together.</p>
     <div class="lp-pet-frame">${ui('img_minipet_pop_mypet_bg')}<span>${picture(answer.petSkinCode ?? '', cdn)}</span></div>${ok}`,
    'lp-pet-party',
  ).done;
  if (!answer.giftItemCode) return;
  soundEngine.playSfx('reward');
  await open(
    `<p class="lp-pet-news">As a symbol of friendship, <br />you got a present.</p>
     <div class="lp-pet-frame">${ui('img_minipet_pop_bl_bg')}<span>${picture(answer.giftItemCode, cdn)}</span></div>
     <p>${esc(answer.giftItemName ?? '')}</p>${ok}`,
    'lp-pet-party',
  ).done;
}
