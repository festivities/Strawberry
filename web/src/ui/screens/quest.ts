import { soundEngine } from '../../audio/soundEngine';
import { api } from '../../net/gameApi';
import {
  acceptQuest,
  callNeighbor,
  claimQuest,
  loadQuests,
  pickNeighbors,
  rejectQuest,
  type Quest,
  type QuestBook,
  type QuestStep,
} from '../../net/quests';
import { resolveAssetUrl } from '../../net/urls';
import { ask, esc, tell } from '../dom';
import { asker, guard, pic, refused } from './garden';
import { tabs, type Screen, type ScreenHost } from './host';
import { coin, itemArt } from './shop';

type Kind = 'task' | 'request' | 'episode';

const rewards = (q: Quest): string => q.rewards.map((r) => `${coin(r.coin)}${r.count.toLocaleString()}`).join(' ');
const bar = (s: QuestStep): string =>
  `<span class="lp-progress"><i style="width:${s.goal ? Math.min(100, (100 * s.current) / s.goal) : 0}%"></i></span><small><b>${s.current}</b>/${s.goal}</small>`;
const claimed = (q: Quest, kind: Kind): boolean => kind === 'task' && q.status === 2;

function untilText(ms: number): string {
  const min = Math.max(0, Math.ceil((ms - Date.now()) / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`;
}

let openTab: Kind = 'task';

/** The QUEST window (`CommonQuestList.plist`): Tasks, Requests from visiting neighbours, and the Episode. */
export const questScreen: Screen = {
  title: 'QUEST',
  look: 'lp-quest',
  async draw(body, host) {
    const book = await loadQuests(asker(host));
    host.game.setQuestBadge([...book.tasks, ...book.requests, ...book.episodes].some((q) => q.status === 3));
    body.innerHTML = '<div class="sb-subtabs"></div><div class="lp-quest-list lp-grow"></div>';
    const [bar1, list] = [...body.children] as HTMLElement[];
    const waiting = (rows: Quest[]) => (rows.some((q) => q.status === 3) ? ' •' : '');
    const all: Array<[Kind, string]> = [
      ['task', `Tasks${waiting(book.tasks)}`],
      ['request', `Requests${waiting(book.requests)}`],
      ['episode', `Episode${waiting(book.episodes)}`],
    ];
    const first = openTab;
    tabs(bar1, all, (id) => {
      openTab = id as Kind;
      drawList(list, host, book, openTab);
    });
    if (first !== 'task') bar1.querySelector<HTMLElement>(`[data-id="${first}"]`)?.click();
  },
};

function drawList(list: HTMLElement, host: ScreenHost, book: QuestBook, kind: Kind): void {
  const rows = kind === 'task' ? book.tasks : kind === 'request' ? book.requests : book.episodes;
  const cell = (q: Quest, i: number) => `
    <article class="lp-quest-cell">
      <span class="lp-quest-icon">${pic(q.npc || q.step.icon, host)}</span>
      <div class="lp-grow">
        <strong>${esc(q.name)}</strong>
        ${kind === 'task' ? '' : `<p>${esc(q.desc)}</p>`}
        <div class="lp-quest-step">${q.before ? `<em>Next Quest Requirements</em> ${esc(q.before.title)} ${bar(q.before)}` : claimed(q, kind) ? '' : bar(q.step)}<span>${rewards(q)}</span></div>
      </div>
      ${claimed(q, kind) ? '<img src="/ui_assets/UIImage_hd/common_quest_list_complete.png" alt="Done" width="39" height="39" />' : q.before ? '' : `<button class="lp-quest-btn" type="button" data-i="${i}">${q.status === 3 ? 'Claim' : 'VIEW'}</button>`}
    </article>`;
  const gift = `
    <button class="lp-quest-gift" type="button" data-gift><strong>Today's Gift Log</strong><span class="lp-quest-btn">VIEW</span></button>`;
  const next = `
    <div class="lp-quest-next">
      <span><strong>Neighbor's next visit</strong><time>${book.canInvite ? '' : untilText(book.reset)}</time></span>
      ${book.canInvite ? `<button class="lp-quest-call" type="button" data-call>Invite ${book.freeCalls ? `<em>${book.freeCalls}</em>` : `${coin('GEM')}${book.callGems}`}</button>` : ''}
    </div>`;
  list.innerHTML = `
    ${kind === 'task' ? gift : ''}
    ${kind === 'request' ? `<p class="lp-quest-today">Today's Quests<b>${book.done}/${book.max}</b></p>` : ''}
    ${rows.map(cell).join('') || (kind === 'request' ? '' : '<p class="lp-quest-today">Empty</p>')}
    ${kind === 'request' ? next : ''}`;
  list.querySelector('[data-gift]')?.addEventListener('click', () => host.open(attendanceScreen));
  list.querySelector('[data-call]')?.addEventListener('click', () => host.open(neighborScreen(book)));
  list.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
    b.addEventListener('click', guard(async () => {
      const q = rows[Number(b.dataset.i)];
      if (q.status !== 3) return host.open(detailScreen(q, kind));
      if (await claimQuest(asker(host), q.id)) {
        await celebrate(q, host);
        host.game.refreshQuestBadge();
      }
      else await refused();
      host.show();
    })),
  );
}

async function celebrate(q: Quest, host: ScreenHost): Promise<void> {
  soundEngine.playSfx('reward');
  host.game.refreshBalances();
  await tell(`Quest Complete!\nYou got ${q.rewards.map((r) => `${r.count} ${r.coin === 'CASH' ? 'Cash' : 'Gems'}`).join(' and ')}!`);
}

function detailScreen(q: Quest, kind: Kind): Screen {
  return {
    title: 'Quest Details',
    look: 'lp-quest',
    draw(body, host) {
      const open = kind !== 'task' && q.status === 1;
      body.innerHTML = `
        <div class="lp-quest-detail lp-grow">
          <span class="lp-quest-icon">${pic(q.npc || q.step.icon, host)}</span>
          <h3>${esc(q.name)}</h3><p>${esc(q.desc)}</p>
          <div class="lp-quest-step">${bar(q.step)}</div>
          <p class="lp-quest-reward">${rewards(q)}</p>
        </div>
        <div class="sb-btn-row lp-quest-foot">
          ${kind === 'request' ? '<button class="lp-btn lp-btn-white" type="button" data-act="no">Decline</button>' : ''}
          <button class="lp-btn lp-btn-coral" type="button" data-act="${open ? 'yes' : 'ok'}">${open ? 'Accept' : 'OK'}</button>
        </div>`;
      const on = (name: string, run: () => Promise<boolean>) =>
        body.querySelector(`[data-act="${name}"]`)?.addEventListener('click', guard(async () => {
          if (!(await run())) await refused();
          host.back();
        }));
      on('ok', async () => true);
      on('yes', () => acceptQuest(asker(host), q.id));
      on('no', () => rejectQuest(asker(host), q.id));
    },
  };
}

/** The Garden bell. */
export function neighborCall(): Screen {
  let screen: Screen | undefined;
  return {
    title: 'Invite',
    look: 'lp-quest',
    async draw(body, host) {
      screen ??= neighborScreen(await loadQuests(asker(host)));
      await screen.draw(body, host);
    },
  };
}

/** Neighbours to invite (`CommonQuestNpcList.plist`): the first calls of a day are free. */
function neighborScreen(book: QuestBook): Screen {
  let again = false;
  return {
    title: 'Invite',
    look: 'lp-quest',
    async draw(body, host) {
      const refresh = again;
      again = false;
      const { rows, refreshGems, ok } = await pickNeighbors(asker(host), refresh);
      if (!ok) throw new Error(refresh ? 'Not enough gems.' : '');
      if (refresh) host.game.refreshBalances();
      body.innerHTML = `
        <div class="lp-quest-list lp-grow">${rows
          .map((q, i) => `
          <article class="lp-quest-cell"><span class="lp-quest-icon">${pic(q.npc, host)}</span>
            <div class="lp-grow"><strong>${esc(q.name)}</strong><p>${esc(q.desc)}</p><div class="lp-quest-step"><span>${rewards(q)}</span></div></div>
            <button class="lp-quest-btn" type="button" data-i="${i}">SELECT</button></article>`)
          .join('') || '<p class="lp-quest-today">Empty</p>'}</div>
        <div class="sb-btn-row lp-quest-foot"><button class="lp-btn lp-btn-white" type="button" data-refresh>Refresh ${refreshGems ? `${coin('GEM')}${refreshGems}` : ''}</button></div>`;
      body.querySelector('[data-refresh]')?.addEventListener('click', () => {
        again = true;
        host.show();
      });
      body.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
        b.addEventListener('click', guard(async () => {
          const free = book.freeCalls > 0;
          if (!free && !(await ask(`Use ${book.callGems} Gems to invite ${rows[Number(b.dataset.i)].name}?`))) return;
          if (!(await callNeighbor(asker(host), rows[Number(b.dataset.i)].id, free))) await tell(free ? 'Invite failed' : 'Not enough gems.');
          else if (!free) host.game.refreshBalances();
          host.back();
        })),
      );
    },
  };
}

// ---- Attendance ----

interface Attendance {
  dailyBonusId: string;
  scheduleId: number;
  todayCount: number;
  attendable: boolean;
  nextAttdFrom: { hour: string; min: string };
  bonus: Array<{ count: number; attendYN: boolean; bonusType: string; gem: number; cash: number; itemCd: string }>;
}

export const attendToday = async (): Promise<boolean> =>
  (await api<{ attendable: boolean }>('/v4/dailybonus/today')).attendable;

/** The calendar (`DailybonusMainPopupNew.plist`, 320 pt wide, five days a row); the server's skin carries the rewards. */
export const attendanceScreen: Screen = {
  title: 'Attendance check',
  bare: true,
  async draw(body, host) {
    const info = await api<Attendance>('/v4/dailybonus/info');
    const skin = resolveAssetUrl(
      `/arts_attendance_en_${info.dailyBonusId.padStart(5, '0')}_${info.scheduleId}/UIImage_hd/`,
      host.game.cdnHost(),
    );
    const { hour, min } = info.nextAttdFrom;
    const done = info.bonus.every((b) => b.attendYN);
    const today = info.bonus[info.todayCount - 1];
    body.innerHTML = `
      <div class="lp-attend" role="dialog" aria-label="Attendance check" style="background-image:url('${esc(skin)}dailybonus_bg.png')">
        <button class="lp-attend-x" type="button" aria-label="Close"></button>
        <div class="lp-attend-in">
          ${done ? `<img class="lp-attend-perfect" src="${esc(skin)}tag_complete.png" alt="PERFECT!" /><p>Received all of Today’s Gifts.</p>` : `<p>${info.attendable ? 'Check in daily for amazing \nbonuses each day!' : Number(hour) > 0 ? `${esc(hour)} hrs till next Sticker Time.` : `${esc(min)} mins till next Sticker Time.`}</p>`}
          <div class="lp-attend-days">${info.bonus
            .map((b, i) => `<span data-today="${b === today && info.attendable}"><img src="${esc(skin)}${b.attendYN ? `check_type_${1 + (i % 2)}` : `cherry_day${String(b.count).padStart(2, '0')}`}.png" alt="Day ${b.count}${b.attendYN ? ', received' : ''}" /></span>`)
            .join('')}</div>
          ${info.attendable ? '<button class="lp-btn lp-btn-coral" type="button" data-take>Receive</button>' : ''}
        </div>
      </div>`;
    body.querySelector('.lp-attend-x')?.addEventListener('click', () => host.back());
    body.querySelector('[data-take]')?.addEventListener('click', guard(async () => {
      await api('/v4/dailybonus/attend');
      soundEngine.playSfx('reward');
      host.game.refreshBalances();
      host.game.refreshBadges();
      if (today.bonusType === 'ITEM') await tell('Item received!', itemArt(today.itemCd, host.game.cdnHost()));
      else await tell(today.bonusType === 'CASH' ? `You got ${today.cash} Cash!` : today.bonusType === 'VOUCH' ? 'You got a Face Shop Ticket!' : `You got ${today.gem} Gems!`);
      host.show();
    }));
  },
};
