import { blockAvatar, REASONS, type Complaint } from '../net/safety';
import { ask, errorText, esc, tell } from './dom';

/** Asks for the reason and sends; then offers to block, as the original does. Resolves true once the player is blocked. */
export async function reportAvatar(aid: string, name: string, send: (c: Complaint) => unknown): Promise<boolean> {
  const box = document.createElement('dialog');
  box.className = 'lp-popup lp-ask lp-report';
  box.innerHTML = `
    <form method="dialog" class="lp-popup-body">
      <h3>Report</h3>
      <p>Target: ${esc(name)}</p>
      <label class="sb-field">Kind<select class="sb-input" name="reason" required>
        <option value="">Select a category</option>${REASONS.map((r, i) => `<option value="R${i + 1}">${r}</option>`).join('')}</select></label>
      <label class="sb-field">Content<textarea class="sb-input" name="text" rows="4" maxlength="500"></textarea></label>
      <div class="sb-btn-row"><button class="lp-btn lp-btn-white" value="" formnovalidate>CANCEL</button><button class="lp-btn lp-btn-coral" value="ok">Report</button></div>
    </form>`;
  document.body.append(box);
  box.showModal();
  await new Promise((resolve) => box.addEventListener('close', resolve, { once: true }));
  const data = new FormData(box.querySelector('form')!);
  box.remove();
  if (box.returnValue !== 'ok') return false;
  try {
    await send({ reason: String(data.get('reason')), text: String(data.get('text') ?? '').trim() });
  } catch (err) {
    await tell(errorText(err));
    return false;
  }
  if (!(await ask('The report has been sent.\nDo you want to block this user?', 'Block'))) return false;
  return block(aid);
}

export async function askBlock(aid: string, name: string): Promise<boolean> {
  return (await ask(`Do you want to block this user?\n${name}`, 'Block')) && block(aid);
}

async function block(aid: string): Promise<boolean> {
  try {
    await blockAvatar(aid);
    await tell('Blocked');
    return true;
  } catch (err) {
    await tell(errorText(err));
    return false;
  }
}
