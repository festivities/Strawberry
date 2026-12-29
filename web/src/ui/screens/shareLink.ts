/** Share Diary and Share Your Room [S] `NaShareURLNotiPopup` 0x19f5be8, `ShareURL_tip_popup.plist`, `ShareURL_toast_popup.plist`. */
import { ApiError, shareAddress } from '../../net/gameApi';
import type { SharedLink } from '../../net/sharedLink';
import { art, errorText, esc, tell } from '../dom';

/** Strings 1167, 1141 to 1143 and 3238, 3232 to 3234, the spelling too, and the key that remembers the tip (`GetKeyCallInstance` 0x19f5fec). */
const WORDS = {
  room: { text: "Come visit my avatar's room!", tip: 'TIP! Sharing Your Room', what: 'your room', note: 'Your Room URL has been copied.', seen: 'RmShareURL' },
  diary: { text: 'Check out my diary for the latest news about my avatar!', tip: 'TIP! Sharing Your Dairy', what: 'your Diary', note: 'The URL for your Diary has been copied.', seen: 'DPShareURL' },
} as const;

/** What is copied and sent on [S] `InitUI`: the words, string 10251 (`#LINEPLAY`, here the site's own name), the link. */
export const shareText = (to: SharedLink['to'], brand: string, link: string): string => `${WORDS[to].text}\n #${brand.replace(/\s/g, '')} ${link}`;

/** The first time with an explanation; true for OK, false for the cross. */
function showTip(to: SharedLink['to']): Promise<boolean> {
  const w = WORDS[to];
  const box = document.createElement('dialog');
  box.className = 'lp-link-tip';
  box.innerHTML = `<form method="dialog">
    <h2>${esc(w.tip)}</h2>
    <p>The URL for ${w.what} has been copied. Paste the copied URL and share it by sending it your friends on other social networks.</p>
    <button class="lp-link-ok" value="ok" autofocus>OK</button>
    <button class="lp-link-x" value="" aria-label="Close">${art('/ui_assets/UIImage_hd/n_common_deco_popup_x.png')}</button></form>`;
  document.body.append(box);
  box.showModal();
  return new Promise((resolve) =>
    box.addEventListener('close', () => {
      box.remove();
      resolve(box.returnValue === 'ok');
    }),
  );
}

/** Every other time a note: 0.3 s in, 1 s there, 0.2 s out (`StartAction` 0x19f5e20). */
function showNote(to: SharedLink['to']): Promise<void> {
  const box = document.createElement('div');
  box.className = 'lp-link-note';
  box.setAttribute('role', 'status');
  box.textContent = WORDS[to].note;
  document.body.append(box);
  return new Promise((resolve) =>
    box.addEventListener('animationend', () => {
      box.remove();
      resolve();
    }),
  );
}

/** Copies the link of the player's own Diary or room, then opens the device's share sheet where the browser has one. */
export async function shareLink(to: SharedLink['to'], aid: string): Promise<void> {
  const making = shareAddress(to, aid).then((link) => shareText(to, document.title, link));
  // Handed over before the answer is there: Safari lets a page copy only straight after a tap.
  const copy = async () => navigator.clipboard.write([new ClipboardItem({ 'text/plain': making.then((t) => new Blob([t], { type: 'text/plain' })) })]);
  const copying = copy().then(() => true, () => false);
  let text: string;
  try {
    text = await making;
  } catch (err) {
    return void (await tell(err instanceof ApiError && err.code === '404' ? 'This feature is not offered.' : errorText(err)));
  }
  if (!(await copying)) return void (await tell(text)); // nothing was copied: the player sees the link at least
  const { seen } = WORDS[to];
  try {
    if (localStorage.getItem(seen)) await showNote(to);
    else if (await showTip(to)) localStorage.setItem(seen, '1');
    else return;
  } catch {
    // No storage in this browser: the tip comes again.
  }
  await navigator.share?.({ text }).catch(() => undefined); // closed, or too long after the tap: the link is copied already
}
