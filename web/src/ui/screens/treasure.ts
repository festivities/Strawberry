import { soundEngine } from '../../audio/soundEngine';
import { AvatarEngine, ClipClock, type AvatarAppearance } from '../../avatar/avatarRenderer';
import { skinNumber } from '../../avatar/colors';
import { fetchAvatarInfo } from '../../net/avatarApi';
import { AgentLink } from '../../net/gateway';
import { pbFirstNumber } from '../../net/proto';
import {
  buyTicketCap,
  CELL,
  claimPointReward,
  claimRankReward,
  claimSecret,
  claimTask,
  drawCard,
  enableSecret,
  endTutorial,
  exchange,
  fly,
  loadPointRewards,
  loadRanking,
  loadTasks,
  openBoard,
  playCups,
  refreshQuests,
  resetExchange,
  resetPrice,
  roll,
  ticketCap,
  TREASURE_AGENT,
  type Board,
  type CellDetail,
  type Landing,
  type Task,
} from '../../net/treasure';
import { resolveAssetUrl } from '../../net/urls';
import { art, ask, esc, tell } from '../dom';
import { openProfiles } from './diary';
import { guard, refused } from './garden';
import { tabs, type Screen, type ScreenHost } from './host';
import { coin, gachaShop, itemArt } from './shop';

const SIDE = 7;
const STEP = 36.5; // CELL_nn pitch in MarbleMain.plist, points
const RING = SIDE * 4;
const UI = '/ui_assets/UIImage_hd/';
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Square `p` of the ring in points from the board's bottom-left corner: along the bottom, then up the right side. */
export function ringAt(p: number): { x: number; y: number } {
  const i = ((p % RING) + RING) % RING;
  const along = (i % SIDE) * STEP;
  const far = SIDE * STEP;
  return [
    { x: along, y: 0 },
    { x: far, y: along },
    { x: far - along, y: far },
    { x: 0, y: far - along },
  ][Math.floor(i / SIDE)];
}

const url = (path: string, host: ScreenHost): string => (path ? resolveAssetUrl(`/${path.replace(/^\//, '')}`, host.game.cdnHost()) : '');

/** The original's number popup; null when closed. */
function amount(title: string, note: string, max: number): Promise<number | null> {
  const box = document.createElement('dialog');
  box.className = 'lp-popup lp-ask lp-tw-pop';
  box.innerHTML = `
    <form method="dialog" class="lp-popup-body"><p>${esc(title)}</p>
      <div class="lp-tw-amount"><button type="button" data-by="-1" aria-label="Less">−</button><input class="sb-input" name="n" type="number" inputmode="numeric" min="1" max="${max}" value="${max}" aria-label="${esc(title)}" required /><button type="button" data-by="1" aria-label="More">+</button></div>
      <p class="sb-hint">${esc(note)}</p>
      <div class="sb-btn-row"><button class="lp-btn lp-btn-white" value="" formnovalidate>CANCEL</button><button class="lp-btn lp-btn-coral" value="ok">OK</button></div>
    </form>`;
  document.body.append(box);
  const input = box.querySelector('input')!;
  box.querySelectorAll<HTMLElement>('[data-by]').forEach((b) =>
    b.addEventListener('click', () => (input.value = String(Math.min(max, Math.max(1, Number(input.value) + Number(b.dataset.by)))))),
  );
  box.showModal();
  return new Promise((resolve) => {
    const done = (e: Event) => {
      e.preventDefault();
      const by = (e as SubmitEvent).submitter;
      const n = Math.floor(Number(input.value));
      box.close();
      box.remove();
      resolve(by instanceof HTMLButtonElement && by.value === 'ok' && n >= 1 && n <= max ? n : null);
    };
    box.addEventListener('submit', done);
    box.addEventListener('cancel', done);
  });
}

/** Treasure World (`MarbleMain.plist`). One connection serves the board and the screens over it. */
export function treasureWorld(): Screen {
  let link: AgentLink | null = null;
  let shown = false;
  let raf = 0;
  let clock: ReturnType<typeof setInterval> | undefined;
  const pause = () => {
    shown = false;
    cancelAnimationFrame(raf);
    clearInterval(clock);
  };

  return {
    title: 'Treasure World',
    bare: true,
    async draw(body, host) {
      pause();
      shown = true;
      if (!link?.isOpen) {
        const mine: AgentLink = new AgentLink(
          TREASURE_AGENT,
          (id, b) => {
            if (link !== mine) return;
            if (id === 35) setJewels(pbFirstNumber(b, 2));
            // The season ended under an open board.
            if (id === 25) void tell('The season has ended.\nYou can claim rewards during the reward distribution period.\nYou can see details by going to Menu > Treasure World.').then(() => shown && host.show());
          },
          () => {
            if (link === mine && shown) void ask('The network is unstable.', 'Reconnect').then((again) => (again ? host.show() : host.back()));
          },
        );
        link = mine;
        if ((await mine.login()) !== 0) throw new Error('');
      }
      const live = link;
      const b = await openBoard(live);
      // The server posts a player's quests on the first look, and counts from then on.
      const tasks = b.open ? await loadTasks(live) : null;
      const claimable = [...(tasks?.quests ?? []), ...(tasks?.missions ?? [])].some((t) => t.state === 1);
      soundEngine.setSceneBgm('treasure');
      if (!body.isConnected) return;
      if (!b.open) return closedSeason(body, host, live, b);
      let { jewels, points, position } = b;

      body.innerHTML = `
        <div class="lp-tw" role="dialog" aria-label="Treasure World" style="background-image:url('${esc(url(b.art.background, host))}')">
          <div class="lp-tw-in">
            <div class="lp-tw-bar">
              <button class="lp-tw-x" type="button" aria-label="Close"><img src="${UI}marble_btn_close01.png" alt="" /></button>
              <button class="lp-tw-chip" type="button" data-act="cap" aria-label="${esc(b.names.ticket)}">${art(url(b.art.ticket, host))}<span data-tickets></span><small data-wait></small></button>
              <span class="lp-tw-chip" aria-label="${esc(b.names.coin)}">${art(url(b.art.coin, host))}<span data-jewels></span></span>
              <span class="lp-tw-chip">${art(`${UI}marble_buff_icon.png`)}${b.buff}%</span>
            </div>
            <div class="lp-tw-bar">
              <button class="lp-tw-chip lp-tw-points" type="button" data-act="rank" aria-label="Rankings">${art(url(b.art.point, host))}<span data-points></span></button>
              <button class="lp-tw-quest" type="button" data-act="quest" aria-label="Quests">${art(url(b.art.quest, host))}${claimable ? '<em class="lp-new">N</em>' : ''}</button>
            </div>
            <div class="lp-tw-board">
              ${art(url(b.art.board, host), 'lp-tw-skin')}
              <div class="lp-tw-ring">${b.cells.map((c) => `<button type="button" data-cell="${c.position}" style="left:${ringAt(c.position).x}px;bottom:${ringAt(c.position).y}px" aria-label="Square ${c.position + 1}" tabindex="-1"></button>`).join('')}
                <canvas class="lp-tw-token" width="312" height="312"></canvas>
              </div>
              <button class="lp-tw-dice" type="button" aria-label="Roll the die"><img src="${UI}marble_dice_result_06.png" alt="" /></button>
              <p class="lp-tw-say" role="status">Swipe up or tap\nto roll the die!</p>
            </div>
            <button class="lp-tw-banner" type="button" data-act="reward" aria-label="Season Reward">${art(url(b.art.banner, host))}</button>
          </div>
        </div>`;
      const $ = <T extends HTMLElement>(q: string) => body.querySelector<T>(q)!;
      const token = $<HTMLCanvasElement>('.lp-tw-token');
      const dice = $<HTMLButtonElement>('.lp-tw-dice');
      const say = (text: string) => ($('.lp-tw-say').textContent = text);
      const hold = b.tickets;
      let due = Date.now() + hold.wait * 1000;
      const counts = () => {
        $('[data-tickets]').textContent = `${hold.count}/${hold.max}`;
        $('[data-jewels]').textContent = jewels.toLocaleString();
        $('[data-points]').textContent = points.toLocaleString();
      };
      const setTickets = (t: Landing['tickets']) => {
        Object.assign(hold, t);
        due = Date.now() + t.wait * 1000;
        counts();
      };
      setJewels = (n) => {
        jewels = n;
        counts();
      };
      counts();
      let busy = false;
      clock = setInterval(() => {
        const left = Math.ceil((due - Date.now()) / 1000);
        const waiting = hold.count < hold.max && hold.wait > 0;
        $('[data-wait]').textContent = waiting ? `${Math.floor(Math.max(0, left) / 60)}:${String(Math.max(0, left) % 60).padStart(2, '0')}` : '';
        if (waiting && left < 0 && !busy) host.show(); // the server holds the true count
      }, 1000);

      const place = () => {
        const { x, y } = ringAt(position);
        token.style.left = `${x + STEP / 2}px`;
        token.style.bottom = `${y + 7.5}px`;
      };
      place();
      void drawToken(token, host.game.aid(), host.game.cdnHost(), () => shown && token.isConnected, (id) => (raf = id));

      /** Walks the ring square by square, back for a negative count. */
      const walk = async (steps: number) => {
        for (let i = 0; i < Math.abs(steps); i++) {
          position = (position + Math.sign(steps) + RING) % RING;
          place();
          await wait(230);
        }
      };

      const land = async (l: Landing): Promise<void> => {
        position = l.to.position;
        place();
        setTickets(l.tickets);
        if (l.lap) await tell(`You passed Start!\n${l.lap}`);
        await visit(l.to.type, l.detail);
      };

      const trade = async (d: NonNullable<CellDetail['exchange']>): Promise<void> => {
        const most = Math.min(jewels, d.left);
        if (d.left === 0) {
          await tell('You’ve reached today’s limit of Jewels tradable for Ranking Points on this space.\nTry trading in Jewels on other tradable Exchange spaces!');
          const gems = d.reset ? await resetPrice(live) : null;
          if (gems === null || !(await ask('You can’t exchange Ranking Points\non this space until you reset it.', `Reset ${gems} Gems`))) return;
          const open = await resetExchange(live);
          if (!open?.exchange) return void (await tell('Not enough gems.'));
          host.game.refreshBalances();
          return trade(open.exchange);
        }
        if (most === 0) return void (await tell(`You don't have enough ${b.names.coin} to get ${b.names.point}.`));
        const n = await amount(`Select how many\n${b.names.coin} to use.`, `1 → ${d.rate} · Maximum usable ${b.names.coin}: ${d.left}`, most);
        const won = n && (await exchange(live, n));
        if (!n) return;
        if (!won) return void (await refused());
        points = won.points;
        setJewels(jewels - n);
        await tell(won.text);
      };

      const cups = async (g: NonNullable<CellDetail['game']>): Promise<void> => {
        if (g.most === 0) return void (await tell(jewels ? 'You’ve reached today’s limit of Jewels tradable for Ranking Points on this space.' : `You don't have enough ${b.names.coin} to get ${b.names.point}.`));
        const n = await amount(`Play mini-games and get lots of rank points!\nSelect an amount of ${b.names.coin} to use in the game.`, `If you're lucky, you can get a multiplier of up to ${Math.max(...g.multiples)}x!`, g.most);
        if (!n) return;
        const pick = await pickCup(g.multiples.length);
        const won = await playCups(live, n);
        if (!won) return void (await refused());
        points = won.points;
        setJewels(jewels - n);
        await tell(`${pick ? `Cup ${pick}: ` : ''}x${won.multiple}\n${won.text}\n${won.multiple > 1 ? 'Nice choice!' : 'Too bad! Try a different mini-game!'}`);
      };

      const visit = async (type: number, d: CellDetail | null): Promise<void> => {
        if (type === CELL.key) {
          await tell('Mystery Cards\nWho knows what will happen?', art(`${UI}marble_goldenkey_item_1.png`));
          const card = await drawCard(live);
          if (!card) return void (await refused());
          if (card.card === 1 || card.card === 2) {
            await tell(`Move ${card.value} ${card.value === 1 ? 'square' : 'squares'} ${card.card === 1 ? 'forward' : 'back'}`, art(`${UI}marble_goldenkey_item_${card.card}.png`));
            await walk(card.card === 1 ? card.value : -card.value);
            return land(card);
          }
          setTickets(card.tickets);
          setJewels(jewels + (card.detail?.coins ?? 0));
          return void (await tell(card.detail?.text ?? '', art(url(b.art.coin, host))));
        }
        if (!d) return;
        if (type === CELL.coin || type === CELL.bonus) {
          if (type === CELL.bonus) setJewels(d.held);
          else setJewels(jewels + d.coins);
          soundEngine.playSfx('reward');
          say(d.text);
        } else if (d.exchange) await trade(d.exchange);
        else if (d.game) await cups(d.game);
        else if (d.trap) await tell(`${d.trap.done ? `Too bad... I hope you get ${d.trap.dice} or higher next time!` : 'Oh no! You were caught in a trap!'}\nYou can escape by either rolling the dice and getting ${d.trap.dice} or higher, or by rolling the dice ${d.trap.tries} times or more.`);
        else if (d.broom) await flight(d.broom);
        else if (d.buff) {
          const text = d.buff.state === 'WEAR' ? 'You already have this buff item equipped. \nPlay this gacha?' : d.buff.state === 'INVEN' ? 'You already have this buff item.\nEquip it?' : `Get this item and equip it\nto get a ${d.buff.percent}％ buff.`;
          if (await ask(text, d.buff.state === 'INVEN' ? 'Closet' : 'Go gacha', 'CANCEL', itemArt(d.buff.code, host.game.cdnHost()))) {
            if (d.buff.state === 'INVEN') {
              host.close();
              host.game.studio('closet');
            } else host.open(gachaShop);
          }
        } else if (d.secret) {
          const prize = `${b.names.ticket} X ${d.secret.reward}`;
          if (d.secret.ready) {
            const text = await claimSecret(live);
            await (text ? tell(text) : refused());
            return host.show();
          }
          if (await ask(`Attempt the secret quest!\nPlay the Gacha ${d.secret.goal} ${d.secret.goal === 1 ? 'time' : 'times'} (${d.secret.count}/${d.secret.goal}) to get\n${prize}!`, 'Go gacha')) {
            if (await enableSecret(live)) host.open(gachaShop);
            else await refused();
          }
        }
      };

      /** The broom's targets light up; the die takes the player's place back without a flight. */
      const flight = async (targets: number[]): Promise<void> => {
        say('Whee!\nTap where you want to go.');
        const spots = targets.map((t) => $(`[data-cell="${t}"]`));
        const to = await new Promise<number>((resolve) => {
          spots.forEach((s, i) => {
            s.dataset.fly = 'true';
            s.tabIndex = 0;
            s.onclick = () => resolve(targets[i]);
          });
          dice.disabled = false;
          dice.dataset.stay = 'true';
          dice.onclick = () => resolve(position);
        });
        spots.forEach((s) => {
          delete s.dataset.fly;
          s.tabIndex = -1;
          s.onclick = null;
        });
        delete dice.dataset.stay;
        dice.onclick = null;
        dice.disabled = true;
        const l = await fly(live, to);
        await land(l);
      };

      /** One move at a time: the die waits until the square's popups are done. */
      const turn = (run: () => Promise<void>) =>
        guard(async () => {
          if (busy) return;
          busy = true;
          dice.disabled = true;
          try {
            await run();
          } finally {
            busy = false;
            dice.disabled = false;
          }
        });
      const throwDie = turn(async () => {
        if (hold.count === 0) return void (await tell(`You don't have enough ${b.names.ticket}. Get more ${b.names.ticket} via quests!`));
        const held = b.cells.find((c) => c.position === position)?.type === CELL.trap;
        const r = await roll(live);
        if (!r) return void host.show();
        soundEngine.playSfx('dice');
        dice.dataset.rolling = 'true';
        await wait(700);
        delete dice.dataset.rolling;
        dice.querySelector('img')!.src = `${UI}marble_dice_result_0${r.dice}.png`;
        say('');
        const from = position;
        if (r.to.position !== from) {
          if (held) say('You escaped the trap!');
          await walk((r.to.position - from + RING) % RING);
        }
        await land(r);
      });
      dice.addEventListener('click', () => {
        if (!dice.dataset.stay) throwDie();
      });
      let fromY = 0;
      dice.addEventListener('pointerdown', (e) => (fromY = e.clientY));
      dice.addEventListener('pointercancel', (e) => {
        if (fromY - e.clientY > 25 && !dice.dataset.stay) throwDie();
      });
      dice.style.touchAction = 'none';

      const act = (name: string, run: () => void) => $(`[data-act="${name}"]`).addEventListener('click', () => (busy ? undefined : run()));
      $('.lp-tw-x').addEventListener('click', () => host.back());
      act('quest', () => host.open(taskScreen(live, b)));
      act('rank', () => host.open(rankScreen(live, b)));
      act('reward', () => host.open(rewardScreen(live, b)));
      act('cap', guard(async () => {
        const offer = await ticketCap(live);
        if (!offer) return void (await tell('You can’t increase your auto-refill max any more this season.'));
        if (!(await ask(`Increase your auto-refill\nmax by 1!\nYour current auto-refill max: ${offer.cap}`, `${offer.gems} Gems`))) return;
        const t = await buyTicketCap(live);
        if (t) setTickets(t);
        else await tell('Not enough gems.');
        host.game.refreshBalances();
      }));

      if (b.newcomer) {
        await tell('This is just a taste of the treasure we’ll get in this adventure.\nTap the QUEST button to see how to get tickets.');
        await endTutorial(live);
      }
      // A trap, broom or finished secret quest left open shows again.
      if (b.detail && (b.detail.broom || b.detail.secret?.ready)) turn(() => visit(b.cells.find((c) => c.position === position)?.type ?? -1, b.detail))();
    },
    hide(gone, host) {
      pause();
      if (!gone) return;
      link?.send(2);
      link?.close();
      link = null;
      host.game.sceneMusic();
    },
  };
}

/** Puts a Jewel count from the server on the open board. */
let setJewels: (n: number) => void = () => undefined;

/** Three cups; which one is taken makes no difference to the server's draw. */
function pickCup(count: number): Promise<number> {
  const box = document.createElement('dialog');
  box.className = 'lp-popup lp-ask lp-tw-pop';
  box.innerHTML = `<form method="dialog" class="lp-popup-body"><p>Make a selection!</p><div class="lp-tw-cups">${Array.from({ length: count }, (_, i) => `<button value="${i + 1}" aria-label="Cup ${i + 1}"></button>`).join('')}</div></form>`;
  document.body.append(box);
  box.showModal();
  return new Promise((resolve) => {
    box.addEventListener('cancel', (e) => e.preventDefault()); // the Jewels are chosen: a cup must be too
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      const by = (e as SubmitEvent).submitter;
      box.close();
      box.remove();
      resolve(by instanceof HTMLButtonElement ? Number(by.value) : 1);
    });
  });
}

/** The player's own avatar as the board's token. */
async function drawToken(canvas: HTMLCanvasElement, aid: string, cdnHost: string, alive: () => boolean, keep: (id: number) => void): Promise<void> {
  const info = await fetchAvatarInfo(aid).catch(() => null);
  const ctx = canvas.getContext('2d');
  if (!info || !ctx) return;
  const engine = new AvatarEngine();
  const clock = new ClipClock();
  engine.setCdnHost(cdnHost);
  const appearance: AvatarAppearance = {
    animal: info.gender === 'ANIMAL',
    skin: skinNumber(info.skin),
    items: info.items.map((i) => ({ code: i.cd, dyes: i.colorAndTransparencies })),
  };
  engine.setAppearance(appearance);
  const loop = (now: number) => {
    if (!alive()) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    appearance.animationStart = clock.sync(engine.activeClipKey(appearance), now);
    engine.draw(ctx, now, canvas.width / 2, canvas.height - 20, 0.95);
    keep(requestAnimationFrame(loop));
  };
  keep(requestAnimationFrame(loop));
}

/** Between seasons there is no board: the message, the rank reward and the lists. */
async function closedSeason(body: HTMLElement, host: ScreenHost, link: AgentLink, b: Board): Promise<void> {
  body.innerHTML = `
    <div class="lp-tw" style="background-image:url('${esc(url(b.art.background, host))}')"><div class="lp-tw-in lp-tw-closed">
      <p>${esc(b.message || 'The season has ended.')}</p>
      <button class="lp-btn lp-btn-coral" type="button" data-act="claim">Claim Reward</button>
      <button class="lp-btn lp-btn-white" type="button" data-act="rewards">Season Reward</button>
      <button class="lp-btn lp-btn-white" type="button" data-act="back">Go back</button>
    </div></div>`;
  const act = (name: string, run: () => void) => body.querySelector(`[data-act="${name}"]`)?.addEventListener('click', run);
  act('claim', guard(async () => void (await tell((await claimRankReward(link)) || 'You have no rewards to claim.'))));
  act('rewards', () => host.open(rewardScreen(link, b)));
  act('back', () => host.back());
}

const taskScreen = (link: AgentLink, b: Board): Screen => ({
  title: 'Quests',
  look: 'lp-tw-sheet',
  async draw(body, host) {
    const t = await loadTasks(link);
    body.innerHTML = '<div class="sb-subtabs"></div><div class="lp-list lp-grow"></div><div class="sb-panel-footer" hidden><button class="lp-btn lp-btn-green" type="button">Refresh</button></div>';
    const [bar, list, foot] = [...body.children] as HTMLElement[];
    const hours = Math.max(1, Math.ceil((t.reset * 1000 - Date.now()) / 3_600_000));
    const show = (isMission: boolean) => {
      const rows: Task[] = isMission ? t.missions : t.quests;
      foot.hidden = isMission || !t.free;
      const icon = url(isMission ? b.art.coin : b.art.ticket, host);
      list.innerHTML =
        rows
          .map((r, i) => `<div class="lp-row"><span class="lp-row-art">${art(isMission || r.type === 1 ? `${UI}marble_achiev_thumb_0${r.type}.png` : url(r.type === 2 ? b.art.coin : b.art.ticket, host), '', icon)}</span><div class="lp-grow"><strong>${esc(r.text)}</strong><p class="lp-tw-prize">${art(icon)}x${r.reward} <span class="sb-hint">${Math.min(r.count, r.goal)}/${r.goal}</span></p></div>${r.state === 2 ? '<span class="sb-hint">Done</span>' : r.state === 1 ? `<button class="lp-btn lp-btn-coral lp-btn-sm" type="button" data-i="${i}">Claim</button>` : ''}</div>`)
          .join('') +
        `<p class="sb-hint lp-tw-note">${isMission ? 'Missions are reset each season.' : t.free ? 'Refresh for free to get a new quest list.' : `Time remaining for free Refresh: ${hours}h`}</p>`;
      list.querySelectorAll<HTMLElement>('[data-i]').forEach((el) =>
        el.addEventListener('click', guard(async () => {
          const text = await claimTask(link, rows[Number(el.dataset.i)], isMission);
          if (text) soundEngine.playSfx('reward');
          await (text ? tell(text) : refused());
          host.show();
        })),
      );
    };
    tabs(bar, [['quest', 'Quests'], ['mission', 'Missions']], (id) => show(id === 'mission'));
    foot.querySelector('button')?.addEventListener('click', guard(async () => {
      if (!(await ask('Refresh the quest list for free? Progress for quests that you have not completed will be reset.', 'Refresh'))) return;
      if (!(await refreshQuests(link))) await tell('Refresh status has changed. Please try refreshing again.');
      host.show();
    }));
  },
});

const rankScreen = (link: AgentLink, b: Board): Screen => ({
  title: 'Rankings',
  look: 'lp-tw-sheet',
  async draw(body, host) {
    const { me, rows } = await loadRanking(link);
    body.innerHTML = `
      <p class="lp-bar">Your current rank ${me.rank || '-'} ${esc(me.grade)}<span>${me.points.toLocaleString()} ${esc(b.names.point)}</span></p>
      <div class="lp-list">${rows
        .map((r) => `<div class="lp-row"><b class="lp-tw-rank">${r.rank}</b><button class="lp-link lp-grow" type="button" data-aid="${esc(r.aid)}">${esc(r.name)}</button><span class="sb-hint">${esc(r.grade)}</span><b>${r.points.toLocaleString()}</b></div>`)
        .join('') || '<div class="sb-empty">Empty</div>'}</div>`;
    openProfiles(body, host);
  },
});

const rewardScreen = (link: AgentLink, b: Board): Screen => ({
  title: 'Season Reward',
  look: 'lp-tw-sheet',
  async draw(body, host) {
    const rows = await loadPointRewards(link);
    const { me } = await loadRanking(link);
    body.innerHTML = `
      <p class="lp-bar">${esc(b.season)}<span>${me.points.toLocaleString()} ${esc(b.names.point)}</span></p>
      <div class="lp-list">${rows
        .map((r, i) => `<div class="lp-row"><span class="lp-row-art">${r.code ? itemArt(r.code, host.game.cdnHost()) : coin('GEM')}</span><div class="lp-grow"><strong>${esc(r.name)}</strong><p class="sb-hint">${r.points.toLocaleString()} ${esc(b.names.point)}</p></div>${r.claimed ? '<span class="sb-hint">Done</span>' : `<button class="lp-btn lp-btn-coral lp-btn-sm" type="button" data-i="${i}" ${me.points >= r.points ? '' : 'disabled'}>Claim</button>`}</div>`)
        .join('')}</div>`;
    body.querySelectorAll<HTMLElement>('[data-i]').forEach((el) =>
      el.addEventListener('click', guard(async () => {
        const text = await claimPointReward(link, rows[Number(el.dataset.i)].id);
        await (text ? tell(text) : refused());
        host.show();
      })),
    );
  },
});
