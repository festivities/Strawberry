import '@fontsource-variable/noto-sans';
import './styles.css';
import { soundEngine } from './audio/soundEngine';
import {
  checkSession,
  fetchBootstrap,
  logout,
  startAuth,
  type AccountSummary,
  type BootstrapResponse,
} from './net/api';
import { fetchCoinBalance } from './net/avatarApi';
import { SessionSocket, type PushNotification, type SessionSocketState } from './net/sessionWs';
import { classifyPushNotification, fetchBadgeInfos, type BadgeInfos } from './net/socialApi';
import { StageRenderer, type StageBackdrop } from './render/stage';
import { DressupController } from './ui/dressupView';
import { GardenController } from './ui/gardenView';
import { RoomController } from './ui/roomView';
import { SocialController } from './ui/socialView';
import { SquareController } from './ui/squareView';

type NavTab = 'home' | 'dressup' | 'dm' | 'garden' | 'room' | 'square';

interface AppState {
  bootstrap: BootstrapResponse | null;
  account: AccountSummary | null;
  wsState: SessionSocketState;
  wsDetail: string;
  activeTab: NavTab;
  gems: number;
  cash: number;
  badges: BadgeInfos;
  toast: { title: string; text: string; roomId?: string; senderAid?: string } | null;
  busy: boolean;
  error: string | null;
  devName: string;
}

const emptyBadges = (): BadgeInfos => ({
  NEWS: 0,
  CHAT: 0,
  NFRD: 0,
  IFRD: 0,
  GIFT: 0,
  POSTBOX: 0,
  CSET: 0,
  FACE: 0,
  ROOM: 0,
  ALERT: 0,
});

const state: AppState = {
  bootstrap: null,
  account: null,
  wsState: 'disconnected',
  wsDetail: '',
  activeTab: 'dressup',
  gems: 0,
  cash: 0,
  badges: emptyBadges(),
  toast: null,
  busy: false,
  error: null,
  devName: 'strawberry',
};

let stage: StageRenderer | null = null;
let sessionWs: SessionSocket | null = null;
let dressup: DressupController | null = null;
let social: SocialController | null = null;
let garden: GardenController | null = null;
let roomCtrl: RoomController | null = null;
let squareCtrl: SquareController | null = null;
let pendingGardenTarget: { aid: string; name?: string } | null = null;
let pendingRoomTarget: { aid: string; name?: string } | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function installVisualViewportTracking(): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const sync = () => {
    const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    document.documentElement.style.setProperty('--kb-inset', `${inset}px`);
  };
  vv.addEventListener('resize', sync);
  vv.addEventListener('scroll', sync);
  sync();
}

function updateStageBackdropAndFraming(): void {
  if (!stage) return;
  if (!state.account) {
    stage.setBackdrop('login');
    stage.setFraming(0.5, 0.7);
    soundEngine.setSceneBgm('login');
    return;
  }
  const isCreation = !state.account.hasAvatar;
  const isStudio = isCreation || state.activeTab === 'dressup';
  const mobile = window.innerWidth <= 860;

  let bg: StageBackdrop = 'home';
  if (isCreation) bg = 'create';
  else if (state.activeTab === 'dressup') bg = 'closet';
  stage.setBackdrop(bg);

  if (isCreation) soundEngine.setSceneBgm('create');
  else if (state.activeTab === 'garden') soundEngine.setSceneBgm('garden');
  else if (state.activeTab === 'room') soundEngine.setSceneBgm('myroom');
  else if (state.activeTab === 'square') soundEngine.setSceneBgm('square');
  else if (state.activeTab === 'dressup') soundEngine.setSceneBgm('closet');
  else soundEngine.setSceneBgm('home');

  if (isStudio) {
    stage.setFraming(mobile ? 0.5 : 0.34, mobile ? 0.36 : 0.67);
  } else {
    stage.setFraming(0.5, 0.62);
  }
}

function brandName(): string {
  const b = state.bootstrap?.brandName?.trim();
  return b || 'LINE PLAY';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function initShell(): void {
  const root = document.getElementById('app');
  if (!root) return;
  root.innerHTML = `
    <div class="sb-shell">
      <div class="sb-stage-layer">
        <canvas id="sb-canvas" class="sb-stage-canvas"></canvas>
      </div>
      <header id="sb-hud-top" class="sb-hud-top"></header>
      <div id="sb-toast-host" class="sb-toast-host" aria-live="polite"></div>
      <main id="sb-main" class="sb-main"></main>
      <nav id="sb-dock" class="sb-dock" aria-label="Game Navigation"></nav>
    </div>
  `;

  const canvas = document.getElementById('sb-canvas') as HTMLCanvasElement;
  stage = new StageRenderer(canvas);

  dressup = new DressupController({
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    onAppearanceChange: (appearance) => {
      stage?.setAvatar(appearance);
    },
    onBalanceChange: (gems) => {
      state.gems = gems;
      renderTopHud();
    },
    onAvatarCreated: (aid, name) => {
      if (state.account) {
        state.account = { ...state.account, aid, name, hasAvatar: true };
      }
      sessionWs?.connect();
      void refreshBalances();
      void refreshBadges();
      render();
    },
  });

  window.addEventListener('resize', updateStageBackdropAndFraming);

  sessionWs = new SessionSocket({
    onState: (wsState, detail) => {
      state.wsState = wsState;
      state.wsDetail = detail ?? '';
      renderTopHud();
    },
    onFrame: () => {},
    onPush: (push) => {
      handleGlobalPush(push);
    },
    onKick: () => {
      state.account = null;
      stage?.setAvatar(null);
      social?.reset();
      garden?.reset();
      roomCtrl?.reset();
      squareCtrl?.reset();
      state.badges = emptyBadges();
      state.error = 'This account was signed in on another device. Please sign in again.';
      render();
    },
  });

  social = new SocialController({
    sessionWs,
    onBadgesChanged: () => {
      void refreshBadges();
    },
    onBalanceChanged: () => {
      void refreshBalances();
    },
    onVisitGarden: (aid, name) => {
      pendingGardenTarget = { aid, name };
      state.activeTab = 'garden';
      render();
    },
  });

  garden = new GardenController({
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    onBalanceChanged: () => {
      void refreshBalances();
    },
    onNavigateTab: (tab) => {
      state.activeTab = tab;
      render();
    },
  });

  roomCtrl = new RoomController({
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    onBalanceChanged: () => {
      void refreshBalances();
    },
  });

  squareCtrl = new SquareController({
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    onBalanceChanged: () => {
      void refreshBalances();
    },
    onVisitGarden: (aid, name) => {
      pendingGardenTarget = { aid, name };
      state.activeTab = 'garden';
      render();
    },
    onVisitRoom: (aid, name) => {
      pendingRoomTarget = { aid, name };
      state.activeTab = 'room';
      render();
    },
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.account) {
      void checkSession().then((res) => {
        if (!res.loggedIn) {
          sessionWs?.disconnect();
          state.account = null;
          stage?.setAvatar(null);
          state.error = 'Your session ended while the tab was inactive. Please sign in again.';
          render();
        }
      });
    }
  });
}

async function refreshBalances(): Promise<void> {
  if (!state.account?.hasAvatar) return;
  try {
    const [gems, cash] = await Promise.all([
      fetchCoinBalance('GEM').catch(() => state.gems),
      fetchCoinBalance('CASH').catch(() => state.cash),
    ]);
    state.gems = gems;
    state.cash = cash;
    renderTopHud();
  } catch {
    // Keep existing counts
  }
}

async function refreshBadges(): Promise<void> {
  if (!state.account?.hasAvatar) return;
  try {
    state.badges = await fetchBadgeInfos();
    renderDockBadges();
  } catch {
    // Ignore transient errors
  }
}

function showPushToast(title: string, text: string, roomId?: string, senderAid?: string): void {
  state.toast = { title, text, roomId, senderAid };
  renderToast();
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    state.toast = null;
    renderToast();
  }, 5500);
}

function renderToast(): void {
  const host = document.getElementById('sb-toast-host');
  if (!host) return;
  if (!state.toast) {
    host.innerHTML = '';
    return;
  }
  const t = state.toast;
  host.innerHTML = `
    <button id="sb-push-toast" class="sb-push-toast" type="button">
      <img src="/ui_assets/UIImage_hd/common_deco_notice_alarm.png" alt="" onerror="this.style.display='none'" />
      <span>
        <strong>${escapeHtml(t.title)}</strong>
        <small>${escapeHtml(t.text)}</small>
      </span>
    </button>
  `;
  host.querySelector('#sb-push-toast')?.addEventListener('click', () => {
    const clicked = state.toast;
    state.toast = null;
    renderToast();
    if (state.account?.hasAvatar) {
      state.activeTab = 'dm';
      render();
      if (clicked && (clicked.roomId || clicked.senderAid)) {
        void social?.openFromPush(clicked.roomId, clicked.senderAid);
      }
    }
  });
}

function handleGlobalPush(push: PushNotification): void {
  const c = classifyPushNotification(push, brandName());
  soundEngine.playSfx(c.kind === 'chat_dm' ? 'chat' : 'push');
  if (c.badgeInfo) {
    state.badges = { ...state.badges, ...c.badgeInfo };
    renderDockBadges();
  } else {
    void refreshBadges();
  }
  showPushToast(c.title, c.text, c.roomId, c.senderAid);
}

function renderDockBadges(): void {
  const dmTab = document.querySelector<HTMLElement>('.sb-tab[data-tab="dm"]');
  if (!dmTab) return;
  const count = (state.badges.CHAT || 0) + (state.badges.IFRD || 0);
  let pill = dmTab.querySelector<HTMLElement>('.sb-dock-badge');
  if (count <= 0) {
    pill?.remove();
    return;
  }
  if (!pill) {
    pill = document.createElement('span');
    pill.className = 'sb-dock-badge';
    dmTab.appendChild(pill);
  }
  pill.textContent = count > 99 ? '99+' : String(count);
}

function renderTopHud(): void {
  const hud = document.getElementById('sb-hud-top');
  if (!hud) return;
  const boot = state.bootstrap;
  const acc = state.account;

  const dotState =
    state.wsState === 'connected' ? 'ok' : state.wsState === 'kicked' ? 'err' : 'warn';

  const muted = soundEngine.isMuted();
  const soundBtnHtml = `
    <button id="hud-btn-sound" class="sb-hud-capsule sb-hud-capsule-btn" type="button" title="${muted ? 'Unmute Sound' : 'Mute Sound'}">
      <span>${muted ? '🔇' : '🔊'}</span>
    </button>
  `;

  if (!acc) {
    hud.innerHTML = `
      <div class="sb-hud-cluster">
        <div class="sb-hud-capsule">
          <span>${escapeHtml(brandName())}</span>
          ${boot ? `<span class="sb-server-sub">· ${escapeHtml(boot.serverName)}</span>` : ''}
        </div>
      </div>
      <div class="sb-hud-cluster">
        ${soundBtnHtml}
      </div>
    `;
    hud.querySelector('#hud-btn-sound')?.addEventListener('click', () => {
      soundEngine.toggleMute();
      renderTopHud();
    });
    return;
  }

  const label = acc.hasAvatar ? acc.name || `Avatar #${acc.aid}` : 'New Avatar';
  hud.innerHTML = `
    <div class="sb-hud-cluster">
      <div class="sb-hud-capsule" title="Session: ${escapeHtml(state.wsState)}">
        <span class="sb-live-dot" data-state="${dotState}"></span>
        <span>${escapeHtml(label)}</span>
      </div>
    </div>
    <div class="sb-hud-cluster">
      ${
        acc.hasAvatar
          ? `<div class="sb-hud-capsule" title="Gems">
               <img class="sb-hud-icon" src="/ui_assets/UIImage_hd/common_deco_home_gem.png" alt="Gems" onerror="this.style.display='none'" />
               <span>${state.gems.toLocaleString()}</span>
             </div>
             <div class="sb-hud-capsule" title="Cash">
               <img class="sb-hud-icon" src="/ui_assets/UIImage_hd/common_deco_home_cash.png" alt="Cash" onerror="this.style.display='none'" />
               <span>${state.cash.toLocaleString()}</span>
             </div>`
          : ''
      }
      ${soundBtnHtml}
      <button id="hud-btn-logout" class="sb-hud-capsule sb-hud-capsule-btn" type="button" title="Sign Out">
        <img class="sb-hud-icon" src="/ui_assets/UIImage_hd/home_deco_icon_setting.png" alt="Sign Out" onerror="this.style.display='none'" />
        <span>Out</span>
      </button>
    </div>
  `;
  hud.querySelector('#hud-btn-sound')?.addEventListener('click', () => {
    soundEngine.toggleMute();
    renderTopHud();
  });
  hud.querySelector('#hud-btn-logout')?.addEventListener('click', () => {
    void handleLogout();
  });
}

function render(): void {
  renderTopHud();
  updateStageBackdropAndFraming();

  const mainEl = document.getElementById('sb-main');
  const dockEl = document.getElementById('sb-dock');
  if (!mainEl || !dockEl) return;

  const boot = state.bootstrap;
  const errHtml = state.error
    ? `<div class="sb-alert" role="alert">${escapeHtml(state.error)}</div>`
    : '';

  if (!boot) {
    dressup?.unmount();
    social?.unmount();
    garden?.unmount();
    roomCtrl?.unmount();
    squareCtrl?.unmount();
    mainEl.className = 'sb-main';
    mainEl.innerHTML = `
      <section class="lp-popup">
        <div class="lp-popup-head">
          <h1>${escapeHtml(brandName())}</h1>
          <div class="lp-popup-sub">Connecting…</div>
        </div>
        <div class="lp-popup-body">
          ${errHtml}
          <p>Checking server status…</p>
          <div class="sb-btn-row">
            <button id="btn-retry-boot" class="lp-btn lp-btn-green">Retry</button>
          </div>
        </div>
      </section>
    `;
    document.getElementById('btn-retry-boot')?.addEventListener('click', () => {
      void loadBootstrap();
    });
    dockEl.innerHTML = '';
    return;
  }

  if (!state.account) {
    dressup?.unmount();
    social?.unmount();
    garden?.unmount();
    roomCtrl?.unmount();
    squareCtrl?.unmount();
    stage?.setAvatar(null);
    mainEl.className = 'sb-main';
    const mode = boot.authModes[0] ?? 'unknown';
    const isDevFake = mode === 'dev-fake';
    const buttonLabel =
      mode === 'discord'
        ? 'Sign in with Discord'
        : isDevFake
          ? 'Start (Dev Sandbox)'
          : 'Start as Guest';

    mainEl.innerHTML = `
      <section class="lp-popup">
        <div class="lp-popup-head">
          <h1>${escapeHtml(brandName())}</h1>
          <div class="lp-popup-sub">${escapeHtml(boot.serverName)}</div>
        </div>
        <div class="lp-popup-body">
          ${errHtml}
          <p>Play with your shared ${escapeHtml(brandName())} account across browser, Android, and iOS.</p>
          ${
            isDevFake
              ? `<div class="sb-field">
                   <label for="dev-name-input">Dev Account Name</label>
                   <input id="dev-name-input" class="sb-input" type="text" maxlength="24" value="${escapeHtml(state.devName)}" placeholder="strawberry" />
                 </div>`
              : ''
          }
          <div class="sb-btn-row">
            <button id="btn-signin" class="lp-btn lp-btn-green" ${state.busy ? 'disabled' : ''}>
              ${state.busy ? 'Signing in…' : buttonLabel}
            </button>
          </div>
        </div>
      </section>
    `;

    const nameInput = document.getElementById('dev-name-input') as HTMLInputElement | null;
    nameInput?.addEventListener('input', () => {
      state.devName = nameInput.value;
    });
    document.getElementById('btn-signin')?.addEventListener('click', () => {
      void handleSignIn();
    });
    dockEl.innerHTML = '';
    return;
  }

  const acc = state.account;
  const showStudio = state.activeTab === 'dressup' || !acc.hasAvatar;

  if (showStudio) {
    social?.unmount();
    garden?.unmount();
    roomCtrl?.unmount();
    squareCtrl?.unmount();
    mainEl.className = 'sb-main sb-main-studio';
    dressup?.mount(mainEl, acc.aid || '0');
  } else if (state.activeTab === 'dm') {
    dressup?.unmount();
    garden?.unmount();
    roomCtrl?.unmount();
    squareCtrl?.unmount();
    mainEl.className = 'sb-main sb-main-social';
    social?.mount(mainEl, acc.aid || '0');
  } else if (state.activeTab === 'garden') {
    dressup?.unmount();
    social?.unmount();
    roomCtrl?.unmount();
    squareCtrl?.unmount();
    mainEl.className = 'sb-main sb-main-garden';
    const target = pendingGardenTarget;
    pendingGardenTarget = null;
    garden?.mount(mainEl, acc.aid || '0', acc.name || `Avatar #${acc.aid}`, target?.aid, target?.name);
  } else if (state.activeTab === 'room') {
    dressup?.unmount();
    social?.unmount();
    garden?.unmount();
    squareCtrl?.unmount();
    mainEl.className = 'sb-main sb-main-garden';
    const target = pendingRoomTarget;
    pendingRoomTarget = null;
    roomCtrl?.mount(mainEl, acc.aid || '0', acc.name || `Avatar #${acc.aid}`, target?.aid);
  } else if (state.activeTab === 'square') {
    dressup?.unmount();
    social?.unmount();
    garden?.unmount();
    roomCtrl?.unmount();
    mainEl.className = 'sb-main sb-main-garden';
    squareCtrl?.mount(mainEl, acc.aid || '0', acc.name || `Avatar #${acc.aid}`);
  } else {
    dressup?.unmount();
    social?.unmount();
    garden?.unmount();
    roomCtrl?.unmount();
    squareCtrl?.unmount();
    if (state.activeTab === 'home') {
      mainEl.className = 'sb-main sb-main-home';
      mainEl.innerHTML = `
        <section class="lp-home-banner">
          <div>
            <h2>${escapeHtml(acc.name || `Avatar #${acc.aid}`)}</h2>
            <p>Avatar #${escapeHtml(acc.aid)} · Session ${escapeHtml(state.wsState)}</p>
          </div>
          <div class="sb-btn-row" style="flex:0 0 auto">
            <button id="btn-open-closet" class="lp-btn lp-btn-coral lp-btn-sm">Closet</button>
            <button id="btn-verify-session" class="lp-btn lp-btn-white lp-btn-sm">Sync</button>
          </div>
        </section>
      `;
      document.getElementById('btn-open-closet')?.addEventListener('click', () => {
        state.activeTab = 'dressup';
        render();
      });
      document.getElementById('btn-verify-session')?.addEventListener('click', () => {
        void handleVerifySession();
      });
    } else {
      mainEl.className = 'sb-main';
      const upcoming: Record<string, { title: string; body: string }> = {
        dm: {
          title: '1:1 Chat (Phase 2 — Next)',
          body: 'Live friend DMs over Cherry :10123 LO channel with room sync, unread badges, and pushes.',
        },
        garden: {
          title: 'Garden (Phase 3)',
          body: '1:1 isometric .mworldpack/.mworld Garden with live walking, visits, gathering, and footprints.',
        },
        room: {
          title: 'My Room & Parties (Phase 4)',
          body: 'Isometric furniture placement, multi-floor room editing, pets, and live Room Parties.',
        },
        square: {
          title: 'Squares (Phase 5)',
          body: '20-player multiplayer Squares with walking, chat bubbles, whispers, high-fives, and pets.',
        },
      };
      const cur = upcoming[state.activeTab] ?? upcoming.dm;
      mainEl.innerHTML = `
        <section class="lp-popup">
          <div class="lp-popup-head">
            <h2>${escapeHtml(cur.title)}</h2>
          </div>
          <div class="lp-popup-body">
            ${errHtml}
            <p>${escapeHtml(cur.body)}</p>
            <div class="sb-btn-row">
              <button id="btn-back-closet" class="lp-btn lp-btn-blue">Back to Closet</button>
            </div>
          </div>
        </section>
      `;
      document.getElementById('btn-back-closet')?.addEventListener('click', () => {
        state.activeTab = 'dressup';
        render();
      });
    }
  }

  // Authentic Cherry /cherry/menu/*.png icons on the bottom game dock
  const tabs: Array<{ id: NavTab; label: string; icon: string }> = [
    { id: 'home', label: 'Home', icon: '/cherry/menu/home.png' },
    { id: 'dressup', label: 'Closet', icon: '/cherry/menu/hanger.png' },
    { id: 'dm', label: 'Chat', icon: '/cherry/menu/messages.png' },
    { id: 'garden', label: 'Garden', icon: '/cherry/menu/trees.png' },
    { id: 'room', label: 'My Room', icon: '/cherry/menu/armchair-2.png' },
    { id: 'square', label: 'Square', icon: '/cherry/menu/world.png' },
  ];
  dockEl.innerHTML = tabs
    .map(
      (t) =>
        `<button class="sb-tab" data-tab="${t.id}" data-active="${state.activeTab === t.id}">
           <img src="${t.icon}" alt="" onerror="this.style.display='none'" />
           <span>${t.label}</span>
         </button>`,
    )
    .join('');
  renderDockBadges();

  dockEl.querySelectorAll<HTMLButtonElement>('.sb-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.tab as NavTab | undefined;
      if (id) {
        state.activeTab = id;
        render();
      }
    });
  });
}

async function loadBootstrap(): Promise<void> {
  state.error = null;
  try {
    const params = new URLSearchParams(window.location.search);
    const authErr = params.get('auth_error');
    if (authErr) {
      state.error = `Sign-in did not complete (${authErr}).`;
      window.history.replaceState({}, '', '/');
    } else if (params.get('auth') === 'ok') {
      window.history.replaceState({}, '', '/');
    }

    const boot = await fetchBootstrap();
    state.bootstrap = boot;
    document.title = `${brandName()} — ${boot.serverName}`;
    stage?.setCdnHost(boot.cdnHost);
    soundEngine.setCdnHost(boot.cdnHost);
    state.account = boot.account;
    render();
    if (boot.loggedIn && boot.account) {
      sessionWs?.connect();
      void refreshBalances();
      void refreshBadges();
    }
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Unable to reach Strawberry bridge.';
    render();
  }
}

async function handleSignIn(): Promise<void> {
  state.busy = true;
  state.error = null;
  render();
  try {
    const res = await startAuth(state.devName.trim() || 'strawberry');
    if (res.authorizeUrl) {
      window.location.assign(res.authorizeUrl);
      return;
    }
    if (res.loggedIn && res.account) {
      state.account = res.account;
      state.activeTab = 'dressup';
      sessionWs?.connect();
      void refreshBalances();
      void refreshBadges();
    }
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Sign-in failed.';
  } finally {
    state.busy = false;
    render();
  }
}

async function handleVerifySession(): Promise<void> {
  state.busy = true;
  state.error = null;
  render();
  try {
    const res = await checkSession();
    if (!res.loggedIn) {
      sessionWs?.disconnect();
      state.account = null;
      stage?.setAvatar(null);
      state.error = 'Session expired. Please sign in again.';
    } else if (res.account) {
      state.account = res.account;
      void refreshBalances();
    }
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Session check failed.';
  } finally {
    state.busy = false;
    render();
  }
}

async function handleLogout(): Promise<void> {
  state.busy = true;
  state.error = null;
  render();
  try {
    sessionWs?.disconnect();
    social?.reset();
    garden?.reset();
    roomCtrl?.reset();
    squareCtrl?.reset();
    state.badges = emptyBadges();
    await logout();
    state.account = null;
    stage?.setAvatar(null);
  } finally {
    state.busy = false;
    render();
  }
}

installVisualViewportTracking();
soundEngine.installGlobalHooks();
initShell();
render();
void loadBootstrap();
