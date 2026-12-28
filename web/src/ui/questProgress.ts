import { art, esc } from './dom';

/** [S] `NaQuestInfoProgress` 0x2261e30, `QuestLayerPopup.plist`: seconds until it shows, until it counts up, until it goes, fading. */
const [WAIT, COUNT, STAY, FADE] = [1000, 1000, 1000, 400];

/** The card that says how far a quest is, such as "3/20"; it counts up from the number before. */
export function showQuestProgress(host: HTMLElement, picture: string, text: string, count: number, goal: number): void {
  host.querySelector('.lp-quest-card')?.remove();
  const card = document.createElement('div');
  card.className = 'lp-quest-card';
  card.setAttribute('role', 'status');
  const bar = (n: number) => `${(Math.min(1, n / goal) * 100).toFixed(1)}%`;
  card.innerHTML = `<i class="lp-quest-card-pic">${art(`/ui_assets/UIImage_hd/${picture}`)}</i>
    <p>${esc(text)}</p><span class="lp-quest-card-bar"><i style="width:${bar(count - 1)}"></i><b>${count - 1}</b><small>/${goal}</small></span>`;
  const next = (ms: number, run: () => void) => setTimeout(() => card.isConnected && run(), ms);
  host.append(card);
  next(WAIT, () => {
    card.dataset.step = 'in';
    next(COUNT, () => {
      const now = card.querySelector('b')!;
      now.textContent = String(count);
      now.dataset.up = '';
      card.querySelector<HTMLElement>('.lp-quest-card-bar i')!.style.width = bar(count);
      next(STAY, () => {
        card.dataset.step = 'out';
        next(FADE, () => card.remove());
      });
    });
  });
}
