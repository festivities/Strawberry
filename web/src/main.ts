import './styles.css';
import {
  checkSession,
  fetchBootstrap,
  logout,
  startAuth,
  type AccountSummary,
  type BootstrapResponse,
} from './net/api';
import { SessionSocket, type SessionSocketState } from './net/sessionWs';
import { StageRenderer } from './render/stage';

type NavTab = 'home' | 'dressup' | 'dm' | 'garden' | 'room' | 'square';

interface AppState {
  bootstrap: BootstrapResponse | null;
  account: AccountSummary | null;
  wsState: SessionSocketState;
  wsDetail: string;
  activeTab: NavTab;
  busy: boolean;
  error: string | null;
  devName: string;
  rendererBackend: string;
}

const state: AppState = {
  bootstrap: null,
  account: null,
  wsState: 'disconnected',
  wsDetail: '',
  activeTab: 'home',
  busy: false,
  error: null,
  devName: 'strawberry',
  rendererBackend: 'initializing',
};

let stage: StageRenderer | null = null;
let sessionWs: SessionSocket | null = null;

function installVisualViewportTracking(): void {
  const vv = window.visualViewport;
  if (!vv) {
    return;
  }
  const sync = () => {
    const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    document.documentElement.style.setProperty('--kb-inset', `${inset}px`);
  };
  vv.addEventListener('resize', sync);
  vv.addEventListener('scroll', sync);
  sync();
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
  if (!root) {
    return;
  }
  root.innerHTML = `
    <div class="sb-shell">
      <div class="sb-stage-layer">
        <canvas id="sb-canvas" class="sb-stage-canvas"></canvas>
      </div>
      <header class="sb-topbar">
        <div class="sb-brand">
          <span class="sb-logo-dot" aria-hidden="true"></span>
          <span class="sb-title">Strawberry</span>
          <span id="sb-server-tag" class="sb-server-tag">Connecting…</span>
        </div>
        <div class="sb-status-group">
          <span id="sb-render-pill" class="sb-pill" data-state="ok">
            <span class="sb-pill-dot"></span>
            <span id="sb-render-label">Stage</span>
          </span>
          <span id="sb-ws-pill" class="sb-pill" data-state="warn">
            <span class="sb-pill-dot"></span>
            <span id="sb-ws-label">Offline</span>
          </span>
        </div>
      </header>
      <main id="sb-main" class="sb-main"></main>
      <nav id="sb-dock" class="sb-dock" aria-label="Game Navigation"></nav>
    </div>
  `;

  const canvas = document.getElementById('sb-canvas') as HTMLCanvasElement;
  stage = new StageRenderer(canvas);
  state.rendererBackend = stage.backend.toUpperCase();

  sessionWs = new SessionSocket({
    onState: (wsState, detail) => {
      state.wsState = wsState;
      state.wsDetail = detail ?? '';
      render();
    },
    onFrame: () => {
      // Phase 2 hooks 1:1 DMs and presence pushes here.
    },
    onKick: () => {
      state.account = null;
      state.error = 'This account was signed in on another device. Please sign in again.';
      render();
    },
  });

  // Re-verify session when returning to a suspended mobile tab (REFERENCE.md §3).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.account) {
      void checkSession().then((res) => {
        if (!res.loggedIn) {
          sessionWs?.disconnect();
          state.account = null;
          state.error = 'Your session ended while the tab was inactive. Please sign in again.';
          render();
        }
      });
    }
  });
}

function render(): void {
  const serverTag = document.getElementById('sb-server-tag');
  const renderLabel = document.getElementById('sb-render-label');
  const wsPill = document.getElementById('sb-ws-pill');
  const wsLabel = document.getElementById('sb-ws-label');
  const mainEl = document.getElementById('sb-main');
  const dockEl = document.getElementById('sb-dock');
  if (!serverTag || !renderLabel || !wsPill || !wsLabel || !mainEl || !dockEl) {
    return;
  }

  const boot = state.bootstrap;
  serverTag.textContent = boot
    ? `${boot.serverName} (${boot.authModes.join(', ')})`
    : 'Connecting to Cherry…';
  renderLabel.textContent = state.rendererBackend;

  if (state.wsState === 'connected') {
    wsPill.setAttribute('data-state', 'ok');
    wsLabel.textContent = 'Session Live';
  } else if (state.wsState === 'connecting') {
    wsPill.setAttribute('data-state', 'warn');
    wsLabel.textContent = 'Linking…';
  } else if (state.wsState === 'kicked') {
    wsPill.setAttribute('data-state', 'err');
    wsLabel.textContent = 'Signed Out';
  } else {
    wsPill.setAttribute('data-state', 'warn');
    wsLabel.textContent = state.account ? 'Reconnecting' : 'Offline';
  }

  const errHtml = state.error
    ? `<div class="sb-alert" role="alert">${escapeHtml(state.error)}</div>`
    : '';

  if (!boot) {
    mainEl.innerHTML = `
      <section class="sb-card">
        <h1>Connecting to Cherry</h1>
        ${errHtml}
        <p>Checking server discovery at <code>/api/bootstrap</code>…</p>
        <div class="sb-btn-row">
          <button id="btn-retry-boot" class="sb-btn">Retry</button>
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
    const mode = boot.authModes[0] ?? 'unknown';
    const isDevFake = mode === 'dev-fake';
    const buttonLabel =
      mode === 'discord'
        ? 'Sign in with Discord'
        : isDevFake
          ? 'Sign in (Dev Sandbox)'
          : 'Start as Guest';

    mainEl.innerHTML = `
      <section class="sb-card">
        <h1>Welcome to ${escapeHtml(boot.serverName)}</h1>
        ${errHtml}
        <p>Clean-room LINE PLAY browser client connected via Strawberry Bridge. Accounts and progress sync 1:1 with Android &amp; iOS.</p>
        <div class="sb-meta-grid">
          <div class="sb-meta-item">
            <span class="sb-meta-label">Auth Mode</span>
            <span class="sb-meta-val">${escapeHtml(mode)}</span>
          </div>
          <div class="sb-meta-item">
            <span class="sb-meta-label">Renderer</span>
            <span class="sb-meta-val">${escapeHtml(state.rendererBackend)}</span>
          </div>
        </div>
        ${
          isDevFake
            ? `<div class="sb-field">
                 <label for="dev-name-input">Dev Account Name</label>
                 <input id="dev-name-input" class="sb-input" type="text" maxlength="24" value="${escapeHtml(state.devName)}" placeholder="strawberry" />
               </div>`
            : ''
        }
        <div class="sb-btn-row">
          <button id="btn-signin" class="sb-btn" ${state.busy ? 'disabled' : ''}>
            ${state.busy ? 'Signing in…' : buttonLabel}
          </button>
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
  const tabTitles: Record<NavTab, { title: string; body: string }> = {
    home: {
      title: acc.hasAvatar ? `Hello, ${acc.name || `Avatar #${acc.aid}`}` : 'Ready to Create Your Avatar',
      body: acc.hasAvatar
        ? 'Your Cherry session and :10123 LO channel are active. Choose a milestone area below as each phase lands.'
        : 'Signed in with aid=0 (new account). Phase 1 will add 1:1 Avatar Creation and Closet Dress Up here.',
    },
    dressup: {
      title: 'Dress Up & Closet (Phase 1 — Next)',
      body: '1:1 .avb/.avc skeletal avatar renderer, Closet inventory, Face Shop, Colorant dyes, and PUT /v4/avatar/save/v2.',
    },
    dm: {
      title: '1:1 Friend DMs (Phase 2)',
      body: 'Live friend chat over the active :10123 LO channel with history sync, unread badges, and push alerts.',
    },
    garden: {
      title: 'Garden World (Phase 3)',
      body: '1:1 isometric .mworldpack/.mworld map engine over :10000 Agent 10 with live walking, visits, and footprints.',
    },
    room: {
      title: 'My Room & Parties (Phase 4)',
      body: 'Isometric furniture placement, multi-floor editing, pets, and live Room Parties over :10000 Agent 4.',
    },
    square: {
      title: 'Squares (Phase 5)',
      body: 'Live 20-player multiplayer Squares with movement, chat bubbles, whispers, high-fives, and pets.',
    },
  };
  const current = tabTitles[state.activeTab];

  mainEl.innerHTML = `
    <section class="sb-card">
      <h2>${escapeHtml(current.title)}</h2>
      ${errHtml}
      <p>${escapeHtml(current.body)}</p>
      <div class="sb-meta-grid">
        <div class="sb-meta-item">
          <span class="sb-meta-label">Avatar ID</span>
          <span class="sb-meta-val">${escapeHtml(acc.aid || '0')}</span>
        </div>
        <div class="sb-meta-item">
          <span class="sb-meta-label">Session Channel</span>
          <span class="sb-meta-val">${escapeHtml(state.wsState)}${state.wsDetail ? ` (${escapeHtml(state.wsDetail)})` : ''}</span>
        </div>
      </div>
      <div class="sb-btn-row">
        <button id="btn-verify-session" class="sb-btn sb-btn-ghost" ${state.busy ? 'disabled' : ''}>Check Session</button>
        <button id="btn-logout" class="sb-btn sb-btn-ghost" ${state.busy ? 'disabled' : ''}>Sign Out</button>
      </div>
    </section>
  `;

  document.getElementById('btn-verify-session')?.addEventListener('click', () => {
    void handleVerifySession();
  });
  document.getElementById('btn-logout')?.addEventListener('click', () => {
    void handleLogout();
  });

  const tabs: Array<{ id: NavTab; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'dressup', label: 'Dress Up' },
    { id: 'dm', label: 'DMs' },
    { id: 'garden', label: 'Garden' },
    { id: 'room', label: 'My Room' },
    { id: 'square', label: 'Squares' },
  ];
  dockEl.innerHTML = tabs
    .map(
      (t) =>
        `<button class="sb-tab" data-tab="${t.id}" data-active="${state.activeTab === t.id}">${t.label}</button>`,
    )
    .join('');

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
    state.account = boot.account;
    render();
    if (boot.loggedIn && boot.account) {
      sessionWs?.connect();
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
      sessionWs?.connect();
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
      state.error = 'Session expired. Please sign in again.';
    } else if (res.account) {
      state.account = res.account;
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
    await logout();
    state.account = null;
  } finally {
    state.busy = false;
    render();
  }
}

installVisualViewportTracking();
initShell();
render();
void loadBootstrap();
