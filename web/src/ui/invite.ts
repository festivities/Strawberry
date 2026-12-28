import { fetchFriendsSync, REL_FRIENDS } from '../net/socialApi';
import { esc, errorText, tell } from './dom';

/** Friends who are not `here`, each with an Invite button. `send` resolves to whether the invitation went out. */
export async function inviteFriends(
  title: string,
  text: string,
  here: ReadonlySet<string>,
  send: (aid: string) => boolean | Promise<boolean>,
  gone: () => boolean = () => false,
): Promise<void> {
  const friends = (await fetchFriendsSync()).buddyList.filter((b) => b.status === REL_FRIENDS && !here.has(String(b.avatarNo)));
  if (gone()) return;
  const box = document.createElement('dialog');
  box.className = 'lp-popup lp-boss-friends';
  box.innerHTML = `<form method="dialog" class="lp-popup-body"><h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
    <div class="lp-list">${
      friends
        .map((f) => `<div class="lp-row"><strong>${esc(f.avatarName)}</strong><button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-aid="${esc(String(f.avatarNo))}">Invite</button></div>`)
        .join('') || '<div class="sb-empty">There are no friends to invite.</div>'
    }</div><button class="lp-btn lp-btn-white">OK</button></form>`;
  box.querySelectorAll<HTMLButtonElement>('[data-aid]').forEach((b) =>
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        b.textContent = (await send(b.dataset.aid!)) ? 'Invitation Complete' : 'Cannot invite';
      } catch (err) {
        b.disabled = false;
        void tell(errorText(err));
      }
    }),
  );
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
}
