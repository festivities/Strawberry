import { soundEngine } from '../audio/soundEngine';
import { EffectSet } from '../avatar/effects';
import { AssetCache } from '../net/cache';
import { WORLD_FONT } from '../world/isoView';
import { art, esc } from './dom';

const SYMBOL = '27_get_gem_first';
/** Its 320 frames of 33 ms; the end of it closes the popup [S] `NaQuestCompletePopupLayer::OnEndAnimation` 0x2266350. */
const STAYS = 10_560;
const cache = new AssetCache();

/** The Gems on the ribbon, yellow under a breath of black [S] `NaQuestCompletePopupLayer::OnPlanSprite` 0x21d8598, string 8047. */
function writeGems(ctx: CanvasRenderingContext2D, w: number, h: number, gems: number): void {
  ctx.font = `700 32px ${WORLD_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const text = `${Math.min(gems, 9_999_999).toLocaleString('en-US')} Gems`;
  ctx.fillStyle = 'rgb(255, 249, 92)';
  ctx.fillText(text, w / 2, h - 45);
  ctx.fillStyle = `rgba(0, 0, 0, ${10 / 255})`;
  ctx.fillText(text, w / 2, h - 43);
}

/**
 * "QUEST COMPLETE" over the whole screen, until its animation has played or it is touched
 * [S] `NaQuestCompletePopupLayer` 0x2210664, 0x22103d0, 0x2210098; `QuestPopupComplete.plist`.
 */
export function showQuestComplete(text: string, gems: number, cdn: string): void {
  const box = document.createElement('dialog');
  box.className = 'lp-quest-done';
  box.setAttribute('aria-label', `${text} ${gems} Gems`);
  box.innerHTML = `${art('/ui_assets/UIImage_hd/common_deco_quest_bottombg.png')}<p>${esc(text)}</p><canvas aria-hidden="true"></canvas>
    <button type="button" aria-label="Close" autofocus></button>`;
  const canvas = box.querySelector('canvas')!;
  const ctx = canvas.getContext('2d')!;
  const effects = new EffectSet(cache, () => cdn, 'icon_effect.aniproj', 'icon_effect/');
  void effects.paint('gg_gemribbon.png', (c, w, h) => writeGems(c, w, h, gems));
  const close = () => {
    clearTimeout(timer);
    if (box.open) box.close();
    box.remove();
  };
  const timer = setTimeout(close, STAYS + 2000); // also when nothing of it can be drawn
  const touched = () => {
    soundEngine.playSfx('delete');
    close();
  };
  box.querySelector('button')!.addEventListener('click', touched);
  box.addEventListener('cancel', (e) => {
    e.preventDefault();
    touched();
  });
  document.body.append(box);
  box.showModal();
  soundEngine.playClipSound(24);
  let start = 0;
  const tick = (now: number) => {
    if (!box.isConnected) return;
    requestAnimationFrame(tick);
    if (!start && !effects.ready([SYMBOL])) return;
    start ||= now;
    if (now - start >= STAYS) return close();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = canvas.getBoundingClientRect();
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      [canvas.width, canvas.height] = [Math.round(width * dpr), Math.round(height * dpr)];
    }
    // Two of its pixels make a point of the 320 x 480 screen; the words are 275 points wide.
    const pt = box.querySelector('p')!.offsetWidth / 275;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform((dpr * pt) / 2, 0, 0, (dpr * pt) / 2, canvas.width / 2, canvas.height / 2);
    effects.draw(ctx, SYMBOL, now - start, false);
  };
  requestAnimationFrame(tick);
}
