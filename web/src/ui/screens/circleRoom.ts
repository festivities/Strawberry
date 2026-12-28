import { soundEngine } from '../../audio/soundEngine';
import {
  buySkin,
  buyUpgrade,
  CIRCLE_AGENT,
  circleHistory,
  circleMembers,
  circleMission,
  circleUpgrade,
  claimMission,
  claimPoints,
  decodeChat,
  decodeCirclePlayer,
  decodePoints,
  enterCircle,
  giveLead,
  kickMember,
  ownedSkins,
  setVice,
  skinsOnSale,
  useSkin,
  type CirclePoints,
  type CircleSkin,
} from '../../net/circleRoom';
import { api } from '../../net/gameApi';
import { AgentLink } from '../../net/gateway';
import { pbBytes, pbConcat, pbFirstBigInt, pbFirstBytes, pbFirstNumber, pbString, pbVarint } from '../../net/proto';
import { fetchFriendsSync, REL_FRIENDS } from '../../net/socialApi';
import { encodeSquareMove } from '../../net/squareWs';
import { resolveAssetUrl } from '../../net/urls';
import { SquareRenderer } from '../../world/squareRenderer';
import { art, ask, backButton, emoteButtons, esc, icon, tell } from '../dom';
import { transition } from '../transition';
import { openProfiles } from './diary';
import { guard, refused } from './garden';
import type { Screen, ScreenHost } from './host';
import { coin, iconGrid } from './shop';

const ENDED = 'An unexpected error has occurred. Please try reconnecting to the Circle room.';
const RESUME = 131074;
const LOGGED_IN = 131073;
const ROLE = ['', 'Vice-Leader', 'Leader'];
const shot = (path: string, host: ScreenHost): string => (path ? art(resolveAssetUrl(`/${path.replace(/^\//, '')}`, host.game.cdnHost())) : '');

/** The live room of the player's own Circle. Its connection stays while its own screens are open above it. */
export function circleRoom(circle: { id: string; name: string }, profile: Screen, search: Screen): Screen {
  let link: AgentLink | null = null;
  let view: SquareRenderer | null = null;
  let points: CirclePoints | null = null;
  let role = 0;
  let shown = false;
  let lines: Array<{ name: string; text: string }> | null = null;
  /** Draws a message in the room while it is on screen. */
  let refresh: ((id: number, b: Uint8Array) => void) | null = null;

  const room: Screen = {
    title: circle.name,
    bare: true,
    async draw(body, host) {
      shown = true;
      let resume = false;
      if (!link?.isOpen) {
        const mine: AgentLink = new AgentLink(CIRCLE_AGENT, (id, b) => link === mine && onMessage(id, b), () => {
          if (link !== mine || !shown) return;
          void ask(ENDED, 'Reconnect').then((again) => (again ? host.show() : host.back()));
        });
        link = mine;
        const result = await mine.login();
        if (result !== LOGGED_IN && result !== RESUME) throw new Error(ENDED);
        resume = result === RESUME;
      }
      const live = link;
      const names = new Map<string, string>();
      const state = await enterCircle(live, resume);
      ({ role, points } = state);
      lines ??= (await circleHistory(live)).filter((c) => c.type === 0).map((c) => ({ name: c.name, text: c.text }));
      if (!body.isConnected) return;
      body.innerHTML = `
        <div class="lp-circle-room">
          <canvas class="sb-sq-canvas"></canvas>
          <div class="sb-sq-overlay">
            <div class="sb-garden-bar-top">
              ${backButton('circle-btn-back', 'Leave', 'lp-phone-only')}
              <div class="lp-title"><strong>${esc(circle.name)}</strong><span data-count></span></div>
              <div class="sb-garden-top-actions">
                <button class="lp-top" type="button" data-act="points">${art('/ui_assets/UIImage_hd/circle_main_right_point_icon2.png', 'lp-coin')}<span data-points></span></button>
                <button class="lp-top" type="button" data-act="mission">Missions</button>
                <button class="lp-top" type="button" data-act="menu">MENU</button>
                <button class="lp-top lp-desk-only" type="button" data-act="leave">${icon('room_party_end_icon')}Leave</button>
              </div>
            </div>
            <div class="sb-sq-bottom">
              <div class="sb-sq-feed" aria-live="polite"></div>
              <div class="sb-party-bar">
                <div class="sb-party-emotes">${emoteButtons()}</div>
                <form class="sb-party-composer"><input class="sb-input" name="text" maxlength="170" autocomplete="off" placeholder="Write a message" aria-label="Write a message" /><button class="lp-btn lp-btn-green lp-btn-sm" type="submit">Send</button></form>
              </div>
            </div>
          </div>
        </div>`;
      const scene = new SquareRenderer(body.querySelector('canvas')!, {
        onActorTap: (a) => a.aid !== host.game.aid() && host.game.profile(a.aid),
        onWalk: (cx, cy, tx, ty, dir) => live.send(5, encodeSquareMove(cx, cy, tx, ty, dir)),
      });
      view = scene;
      scene.setCdnHost(host.game.cdnHost());
      scene.setLocalAid(host.game.aid());
      scene.loadCircleMap(state.map);
      scene.setRoster(state.players);
      state.players.forEach((p) => names.set(p.aid, p.name));
      soundEngine.setSceneBgm('friendroom');

      const feed = body.querySelector<HTMLElement>('.sb-sq-feed')!;
      const paint = () => {
        feed.innerHTML = lines!.slice(-5).map((l) => `<div class="sb-sq-feed-line"><strong>${esc(l.name)}:</strong> ${esc(l.text)}</div>`).join('');
        body.querySelector('[data-count]')!.textContent = `In room now! ${names.size}`;
        body.querySelector('[data-points]')!.textContent = `${points!.points.toLocaleString()}P${points!.reached > points!.claimed ? ' •' : ''}`;
      };
      paint();
      refresh = (id, b) => {
        const aid = pbFirstBigInt(b, 1).toString();
        const inner = pbFirstBytes(b, id === 5 || id === 12 ? 1 : 2);
        if (id === 5 && inner) {
          const p = decodeCirclePlayer(inner);
          names.set(p.aid, p.name);
          scene.upsertPlayer(p);
        } else if (id === 6) {
          names.delete(aid);
          scene.removePlayer(aid);
        } else if (id === 8 && inner) scene.moveRemotePlayer(aid, pbFirstNumber(inner, 3), pbFirstNumber(inner, 4));
        else if (id === 10 && inner) scene.playAction(aid, pbFirstNumber(inner, 1));
        else if (id === 12 && inner) {
          const c = decodeChat(inner);
          if (c.type === 0) {
            scene.say(c.aid, c.text);
            if (c.aid !== host.game.aid()) soundEngine.playSfx('square_chat');
          }
        } else if (id === 2) host.show(); // the room got another skin
        paint();
      };

      body.querySelector('#circle-btn-back')?.addEventListener('click', () => {
        body.querySelector<HTMLButtonElement>('[data-act="leave"]')?.click();
      });
      const act = (name: string, run: () => void) => body.querySelector(`[data-act="${name}"]`)?.addEventListener('click', run);
      act('leave', () => host.back());
      act('points', () => host.open(pointScreen(live)));
      act('mission', () => host.open(missionScreen(live)));
      act('menu', () => host.open(menuScreen(live, circle.id, role, profile, search)));
      body.querySelectorAll<HTMLElement>('[data-emote]').forEach((b) =>
        b.addEventListener('click', () => {
          live.send(7, pbBytes(1, pbVarint(1, Number(b.dataset.emote))));
          scene.playAction(host.game.aid(), Number(b.dataset.emote));
        }),
      );
      const form = body.querySelector('form')!;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = form.elements.namedItem('text') as HTMLInputElement;
        const text = input.value.trim();
        if (text) live.send(12, pbConcat(pbString(1, text), pbVarint(2, 0)));
        input.value = '';
      });
    },
    hide(gone, host) {
      shown = false;
      refresh = null;
      view?.destroy();
      view = null;
      if (!gone) return;
      link?.send(3);
      link?.close();
      link = null;
      lines = null;
      host.game.sceneMusic();
    },
  };
  let failed = false;
  return {
    ...room,
    async draw(body, host) {
      if (!lines) transition.run('circle', () => undefined, () => failed || (view?.settled ?? false));
      try {
        await room.draw(body, host);
      } catch (err) {
        failed = true;
        throw err;
      }
    },
  };

  /** Messages also arrive while one of the room's screens covers it: the log and the points must not miss them. */
  function onMessage(id: number, b: Uint8Array): void {
    const inner = pbFirstBytes(b, 1);
    if (id === 12 && inner) {
      const c = decodeChat(inner);
      if (c.type === 0) lines?.push({ name: c.name, text: c.text });
    } else if (id === 48 && inner) points = decodePoints(inner);
    refresh?.(id, b);
  }
}

function menuScreen(link: AgentLink, circleId: string, role: number, profile: Screen, search: Screen): Screen {
  const ui = (name: string) => `UIImage_hd/circle_deco_ico_${name}`;
  return {
    title: 'Circle',
    look: 'lp-circle-menu lp-theme-circle',
    draw(body, host) {
      body.append(
        iconGrid(host, [
          { label: 'Members', icon: ui('member'), run: (h) => h.open(memberScreen(link, role)) },
          { label: 'Skin Shop', icon: ui('skinshop'), run: (h) => h.open(skinScreen(link, true, role)) },
          { label: 'Set Skin', icon: ui('skin_setting'), run: (h) => h.open(skinScreen(link, false, role)) },
          { label: 'Upgrade', icon: ui('upgrade'), run: (h) => h.open(upgradeScreen(link)) },
          ...(role > 0 ? [{ label: 'Invite', icon: ui('invite'), run: (h: ScreenHost) => h.open(inviteScreen(circleId)) }] : []),
          { label: 'Search Circles', icon: ui('search'), run: (h) => h.open(search) },
          { label: 'Circle Settings', icon: ui('setting'), run: (h) => h.open(profile) },
        ]),
      );
    },
  };
}

const memberScreen = (link: AgentLink, role: number): Screen => ({
  title: 'Members',
  look: 'lp-theme-circle',
  async draw(body, host) {
    const members = await circleMembers(link);
    const me = host.game.aid();
    const own = (aid: string, their: number) =>
      aid === me || role <= their
        ? ''
        : `${role === 2 ? `<button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-act="${their ? 'demote' : 'promote'}">${their ? 'DEMOTE' : 'PROMOTE'}</button><button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-act="lead">TRANSFER</button>` : ''}<button class="lp-btn lp-btn-coral lp-btn-sm" type="button" data-act="kick">KICK</button>`;
    body.innerHTML = `<div class="lp-list">${members
      .map((m, i) => `<div class="lp-row lp-row-text" data-i="${i}"><button class="lp-link lp-grow" type="button" data-aid="${esc(m.aid)}">${esc(m.name)}</button><span class="sb-hint">${ROLE[m.role] ?? ''} ${m.here ? 'In room now!' : ''}</span>${own(m.aid, m.role)}</div>`)
      .join('')}</div>`;
    openProfiles(body, host);
    body.querySelectorAll<HTMLElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', guard(async () => {
        const m = members[Number(b.closest<HTMLElement>('[data-i]')?.dataset.i)];
        const [text, run] = {
          promote: ['Promote selected avatar to vice-leader? Vice-leaders can increase the capacity of the Circle, invite new avatars, and kick avatars from the Circle.', () => setVice(link, m.aid, true)] as const,
          demote: ['Make selected avatar into a regular member?', () => setVice(link, m.aid, false)] as const,
          lead: ['Transfer leadership?\nYou will become a regular member.', () => giveLead(link, m.aid)] as const,
          kick: ['Kick 1 member(s)?', () => kickMember(link, m.aid)] as const,
        }[b.dataset.act as 'promote' | 'demote' | 'lead' | 'kick'];
        if (!(await ask(text))) return;
        if (!(await run())) return void (await tell('The change could not be completed. Please wait a while and try again.'));
        if (b.dataset.act === 'lead') host.close();
        else host.show();
      })),
    );
  },
});

const skinScreen = (link: AgentLink, shop: boolean, role: number): Screen => ({
  title: shop ? 'Skin Shop' : 'Set Skin',
  look: 'lp-theme-circle',
  async draw(body, host) {
    const skins = await (shop ? skinsOnSale(link) : ownedSkins(link));
    const label = (s: CircleSkin) => (s.inUse ? 'IN USE' : s.owned ? 'Owned' : `${coin('GEM')}${s.gems.toLocaleString()}`);
    body.innerHTML = `<div class="lp-shop-grid lp-skin-grid">${skins
      .map((s, i) => `<button class="lp-shop-tile" type="button" data-i="${i}" ${s.inUse || (shop && s.owned) || (!shop && role < 2) ? 'disabled' : ''}><span class="lp-shop-art">${shot(s.image, host)}<em>${s.size}</em></span><b>${esc(s.name)}</b><span class="lp-price">${label(s)}</span></button>`)
      .join('')}</div>`;
    body.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
      b.addEventListener('click', guard(async () => {
        const s = skins[Number(b.dataset.i)];
        if (!(await ask(shop ? `Purchase this skin for \n${s.gems.toLocaleString()} Gems?` : 'Change to this skin?'))) return;
        if (!(await (shop ? buySkin(link, s) : useSkin(link, s)))) await (shop ? tell('Not enough gems.') : refused());
        else if (shop) {
          host.game.refreshBalances();
          await tell(role === 2 ? 'Purchase complete! \nYou can apply this skin right away or continue shopping.' : 'Purchase complete! \nAsk the leader to apply this new skin.');
        }
        host.show();
      })),
    );
  },
});

const upgradeScreen = (link: AgentLink): Screen => ({
  title: 'Upgrade',
  look: 'lp-theme-circle',
  async draw(body, host) {
    const u = await circleUpgrade(link);
    body.innerHTML = u?.possible
      ? `<div class="lp-craft lp-grow">${art('/ui_assets/UIImage_hd/circle_deco_ico_upgrade_member.png')}<h3>Need more avatar friends? <br />Upgrade your Circle!</h3><p>Max members <b>${u.now}</b> → Max after upgrade <b>${u.next}</b></p></div><div class="sb-panel-footer"><button class="lp-btn lp-btn-coral" type="button">${coin('GEM')}${u.gems.toLocaleString()}</button></div>`
      : '<div class="sb-empty">You cannot upgrade any more.</div>';
    body.querySelector('button')?.addEventListener('click', guard(async () => {
      if (!u || !(await ask(`Upgrading will raise your max member count to ${u.next}.`, 'Buy'))) return;
      if (!(await buyUpgrade(link, u))) await tell('Not enough gems.');
      host.game.refreshBalances();
      host.show();
    }));
  },
});

const inviteScreen = (circleId: string): Screen => ({
  title: 'Invite to Circle',
  look: 'lp-theme-circle',
  async draw(body) {
    const friends = (await fetchFriendsSync()).buddyList.filter((b) => b.status === REL_FRIENDS);
    body.innerHTML = friends.length
      ? `<div class="lp-list">${friends.map((f) => `<div class="lp-row"><strong>${esc(f.avatarName)}</strong><button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-aid="${esc(String(f.avatarNo))}">Invite</button></div>`).join('')}</div>`
      : '<div class="sb-empty">There are no friends to invite.</div>';
    body.querySelectorAll<HTMLButtonElement>('[data-aid]').forEach((b) =>
      b.addEventListener('click', async () => {
        b.disabled = true;
        b.textContent = await api(`/v4/circle/invite/${circleId}/${b.dataset.aid}`, {}).then(() => 'Invite Sent', () => 'Cannot invite');
      }),
    );
  },
});

const pointScreen = (link: AgentLink): Screen => ({
  title: 'Circle points',
  look: 'lp-theme-circle',
  async draw(body, host) {
    const p = decodePoints(pbFirstBytes(await link.ask(32, undefined, 48), 1) ?? new Uint8Array(0));
    const next = p.claimed + 1;
    const ready = p.reached > p.claimed;
    const share = p.goal > p.from ? Math.min(100, (100 * (p.points - p.from)) / (p.goal - p.from)) : 100;
    const done = p.claimed >= p.steps;
    body.innerHTML = `
      <div class="lp-craft lp-grow">
        ${art('/ui_assets/UIImage_hd/circle_point_explan_top_img.png', 'lp-wide')}
        <h3>${done ? 'You got all the rewards \nfor this season!' : `Current stage: ${next}`}</h3>
        <span class="lp-progress lp-wide"><i style="width:${Math.max(0, share)}%"></i></span>
        <p><b>${p.points.toLocaleString()}P</b> / ${p.goal.toLocaleString()}P</p>
        ${done || ready ? '' : `<p class="sb-hint">${(p.goal - p.points).toLocaleString()}P more until reward</p>`}
        ${p.canEarn ? '' : '<p class="sb-hint">You joined midseason,\nso you can’t get any Circle points or rewards.\nTry again next season!</p>'}
      </div>
      <div class="sb-panel-footer"><button class="lp-btn lp-btn-coral" type="button" ${ready && !done && p.canEarn ? '' : 'disabled'}>Claim Reward for Stage ${Math.min(next, p.steps)}</button></div>`;
    body.querySelector('.sb-panel-footer button')?.addEventListener('click', guard(async () => {
      const gems = await claimPoints(link, next);
      if (gems === null) await tell('You have already received this reward. Check your Mailbox or try reconnecting to the Circle room.');
      else {
        soundEngine.playSfx('reward');
        await tell(`You got ${gems.toLocaleString()} Gems!`);
        host.game.refreshBalances();
      }
      host.show();
    }));
  },
});

const missionScreen = (link: AgentLink): Screen => ({
  title: 'Circle Missions',
  look: 'lp-theme-circle',
  async draw(body, host) {
    const m = await circleMission(link);
    if (!m) {
      body.innerHTML = '<div class="sb-empty">The next mission’s now underway.\nStay tuned!</div>';
      return;
    }
    const days = Math.max(0, Math.ceil((m.end - Date.now()) / 86_400_000));
    body.innerHTML = `
      <div class="lp-craft lp-grow">
        <h3>Work together to\nget great rewards!</h3>
        <p>Clear <b>Stage ${esc(m.stage)}</b> for \nCircle points! (${m.goal.toLocaleString()}P)</p>
        <h4>Mission Rewards</h4>${m.rewards.map((r) => `<p>${esc(r)}</p>`).join('')}
        <p class="sb-hint">${days} days left</p>
      </div>
      <div class="sb-panel-footer"><button class="lp-btn lp-btn-coral" type="button" ${m.claimable ? '' : 'disabled'}>Claim Reward</button></div>`;
    body.querySelector('.sb-panel-footer button')?.addEventListener('click', guard(async () => {
      if (await claimMission(link)) {
        await tell('You got Circle mission rewards!');
        host.game.refreshBalances();
      } else await refused();
      host.show();
    }));
  },
});
