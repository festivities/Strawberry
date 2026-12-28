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
import {
  classifyPushNotification,
  fetchBadgeInfos,
  fetchProfile,
  resolveProfilePhotoUrl,
  type BadgeInfos,
} from './net/socialApi';
import { StageRenderer, type StageBackdrop } from './render/stage';
import { DressupController } from './ui/dressupView';
import { ask, errorText, esc, icon } from './ui/dom';
import { ScreenHost } from './ui/screens/host';
import { diaryScreen } from './ui/screens/diary';
import { butlerScreen } from './ui/screens/garden';
import { mailbox, mainMenu, news } from './ui/screens/menu';
import { nameTiles } from './net/itemNames';
import { transition } from './ui/transition';
import { editProfile, pictureScreen, wishScreen, wornScreen } from './ui/screens/profile';
import { sellScreen } from './ui/screens/sell';
import { CherryIntro } from './ui/intro';
import { openLink, showPopups } from './ui/screens/menu';
import { loadVersions } from './net/versions';
import { attendanceScreen, attendToday, neighborCall, questScreen } from './ui/screens/quest';
import { GardenController } from './ui/gardenView';
import { RoomController } from './ui/roomView';
import { SocialController } from './ui/socialView';
import { SquareController } from './ui/squareView';

/** `garden` is the home screen: since 10.x the original opens in the player's own Garden (`HomeNew.plist`). */
type NavTab = 'garden' | 'dressup' | 'dm' | 'room' | 'square';

interface AppState {
  bootstrap: BootstrapResponse | null;
  account: AccountSummary | null;
  wsState: SessionSocketState;
  activeTab: NavTab;
  gems: number;
  cash: number;
  photo: string | null;
  footprints: number;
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
  activeTab: 'garden',
  gems: 0,
  cash: 0,
  photo: null,
  footprints: 0,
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
let screens: ScreenHost | null = null;
let pendingGardenTarget: { aid: string; name?: string } | null = null;
let pendingRoomTarget: { aid: string; name?: string } | null = null;
/** The chat session dropped and has not come back yet. */
let sceneTimer: ReturnType<typeof setTimeout> | undefined;
let sceneTries = 0;
let sceneLostAt = 0;
let sceneWaits = false;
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
    stage.setActive(true, false);
    stage.setBackdrop('login');
    soundEngine.setSceneBgm('login');
    return;
  }
  const isCreation = !state.account.hasAvatar;
  const isStudio = isCreation || state.activeTab === 'dressup';
  const mobile = window.innerWidth <= 860;

  const bg: StageBackdrop = isCreation ? 'create' : isStudio ? 'closet' : 'login';
  stage.setActive(isStudio || state.activeTab === 'dm', isStudio);
  stage.setBackdrop(bg);

  if (isCreation) soundEngine.setSceneBgm('create');
  else if (state.activeTab === 'room') soundEngine.setSceneBgm('myroom');
  else if (state.activeTab === 'square') soundEngine.setSceneBgm('square');
  else if (state.activeTab === 'dressup') soundEngine.setSceneBgm('closet');
  else if (state.activeTab === 'garden') soundEngine.setSceneBgm('garden');
  else soundEngine.setSceneBgm('home');

  if (isStudio) {
    stage.setFraming(mobile ? 0.5 : 0.34, mobile ? 0.36 : 0.67);
  }
}

function brandName(): string {
  const b = state.bootstrap?.brandName?.trim();
  return b || 'LINE PLAY';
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
      <div id="sb-screens" class="lp-screens" hidden></div>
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
    onPurchase: () => void refreshBalances(),
    onSaved: () => void offerPicture(),
    onRecycle: () => screens?.open(sellScreen('closet', () => void dressup?.refreshCloset())),
    onAvatarCreated: (aid, name) => {
      if (state.account) {
        state.account = { ...state.account, aid, name, hasAvatar: true };
      }
      sessionStorage.removeItem(INTRO_SEEN); // the next new account in this tab meets Cherry too
      sessionWs?.connect();
      void refreshBalances();
      void refreshBadges();
      void refreshPhoto();
      render();
    },
  });

  document.addEventListener('pointerover', nameTiles);
  document.addEventListener('focusin', nameTiles);
  window.addEventListener('resize', updateStageBackdropAndFraming);

  sessionWs = new SessionSocket({
    onState: (wsState) => {
      state.wsState = wsState;
      renderTopHud();
    },
    onFrame: () => {},
    onPush: (push) => {
      handleGlobalPush(push);
    },
    onKick: () => signedOut('This account was signed in on another device. Please log in again.'),
    onTaken: () => {
      leaveScenes();
      void ask('The game is open in another tab.', 'Use here', null).then(() => location.reload());
    },
    canReconnect: verifySession,
  });

  social = new SocialController({
    sessionWs,
    onBadgesChanged: () => {
      void refreshBadges();
    },
    onBalanceChanged: () => {
      void refreshBalances();
    },
    onDiary: (aid, name) => screens?.open(diaryScreen(aid, name)),
    onWishes: (aid, name) => screens?.open(wishScreen(aid, name)),
    onWorn: (aid, name) => screens?.open(wornScreen(aid, name)),
    onEditProfile: () =>
      screens?.open(
        editProfile((name) => {
          if (state.account) state.account = { ...state.account, name };
          renderTopHud();
          void refreshPhoto();
        }, () => void refreshPhoto()),
      ),
    onVisitGarden: (aid, name) => {
      pendingGardenTarget = { aid, name };
      go('garden');
    },
  });

  garden = new GardenController({
    onLost: recoverScene,
    onLink: (linkType, detail) => openLink(screens!, linkType, detail),
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    onBalanceChanged: () => {
      void refreshBalances();
    },
    onNavigateTab: go,
    onRoom: (aid) => {
      pendingRoomTarget = { aid };
      go('room');
    },
    onMailbox: () => screens?.open(mailbox),
    onButler: () => screens?.open(butlerScreen),
    onNews: () => screens?.open(news),
    onQuest: () => screens?.open(questScreen),
    onNeighborCall: () => screens?.open(neighborCall()),
    onProfile: (aid) => {
      state.activeTab = 'dm';
      render();
      void social?.openProfile(aid);
    },
  });

  roomCtrl = new RoomController({
    onGarden: (aid, name) => {
      pendingGardenTarget = { aid, name };
      go('garden');
    },
    onLost: recoverScene,
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    onBalanceChanged: () => {
      void refreshBalances();
    },
  });

  squareCtrl = new SquareController({
    onLost: recoverScene,
    openScreen: (screen) => screens?.open(screen),
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    onBalanceChanged: () => {
      void refreshBalances();
    },
    onVisitGarden: (aid, name) => {
      pendingGardenTarget = { aid, name };
      go('garden');
    },
    onVisitRoom: (aid, name) => {
      pendingRoomTarget = { aid, name };
      go('room');
    },
  });

  screens = new ScreenHost(document.getElementById('sb-screens')!, {
    aid: () => state.account?.aid ?? '',
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    refreshBalances: () => void refreshBalances(),
    garden: async (msgid, body, replyId) => {
      if (state.activeTab !== 'garden') {
        state.activeTab = 'garden'; // at once: the request below needs its connection
        render();
      }
      if (!garden) throw new Error('Garden not connected');
      return garden.request(msgid, body, replyId);
    },
    reloadGarden: () => garden?.reload(),
    sceneMusic: updateStageBackdropAndFraming,
    chat: (command, payload) => sessionWs!.sendChatCmd(command, payload),
    onPush: (listener) => sessionWs!.onPush(listener),
    go,
    visitRoom: (aid) => {
      pendingRoomTarget = { aid };
      go('room');
    },
    studio: (mode) => {
      dressup?.openAt(mode);
      go('dressup');
    },
    friends: (tab) => {
      social?.showTab(tab);
      go('dm');
    },
    profile: (aid) => {
      go('dm');
      void social?.openProfile(aid);
    },
    logout: () => void handleLogout(),
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !state.account) return;
    if (sceneWaits) enterSceneAgain();
    void verifySession();
    sessionWs?.wake();
  });
}

/** A scene's connection fell (locked phone, lost signal): enter again, at once and then ever more slowly. */
function recoverScene(): void {
  sceneTries = Date.now() - sceneLostAt > 60_000 ? 0 : sceneTries + 1;
  sceneLostAt = Date.now();
  clearTimeout(sceneTimer);
  sceneTimer = setTimeout(enterSceneAgain, Math.min(15_000, 500 * 2 ** sceneTries));
}

function enterSceneAgain(): void {
  sceneWaits = document.visibilityState !== 'visible'; // a hidden page would only lose it again
  if (!sceneWaits && state.account && state.activeTab !== 'dressup' && state.activeTab !== 'dm') render();
}

/** Closes every live room and screen. */
function leaveScenes(): void {
  social?.reset();
  garden?.reset();
  roomCtrl?.reset();
  squareCtrl?.reset();
  screens?.close();
}

function signedOut(message: string | null): void {
  sessionWs?.disconnect();
  leaveScenes();
  stage?.setAvatar(null);
  state.account = null;
  state.photo = null;
  state.badges = emptyBadges();
  state.error = message;
  render();
}

/** False only when the server says the login has ended; an unreachable server is not a sign-out. */
async function verifySession(): Promise<boolean> {
  if (!state.account) return false;
  try {
    if ((await checkSession()).loggedIn) return true;
  } catch {
    return true;
  }
  if (state.account) signedOut('Session period has ended. Please log in again.');
  return false;
}

/** The original opens the attendance calendar on the first visit of a day. */
const INTRO_SEEN = 'strawberry.intro';

async function greet(): Promise<void> {
  if (state.account && !state.account.hasAvatar) {
    if (sessionStorage.getItem(INTRO_SEEN)) return;
    new CherryIntro(state.bootstrap?.cdnHost ?? '', () => sessionStorage.setItem(INTRO_SEEN, '1'));
    return;
  }
  if (!state.account) return;
  await transition.done();
  await showPopups(screens!).catch(() => undefined);
  if ((await attendToday().catch(() => false)) && !screens?.isOpen) screens?.open(attendanceScreen);
}

/** The original's question after a save (`NaProfileSaveAndDiarySharePopup`). */
async function offerPicture(): Promise<void> {
  void refreshPhoto(); // without a photo the server draws the new outfit
  if (await ask('Saved!\nWhat next?', 'Take profile picture', 'Close')) screens?.open(pictureScreen(() => void refreshPhoto()));
}

async function refreshPhoto(): Promise<void> {
  const aid = state.account?.aid;
  if (!aid || !state.account?.hasAvatar) return;
  try {
    const p = await fetchProfile(aid);
    state.photo = resolveProfilePhotoUrl(p.obsProfileImagePath, p.profileImageUrl);
    state.footprints = p.footprints;
    renderTopHud();
  } catch {
    // The original's default picture stays.
  }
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
        <strong>${esc(t.title)}</strong>
        <small>${esc(t.text)}</small>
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
  if (push.catg === 'tchat') return; // Lounge Chat: its room listens itself
  const c = classifyPushNotification(push, brandName());
  soundEngine.playSfx(c.kind === 'chat_dm' ? 'chat' : 'push');
  if (c.badgeInfo) {
    state.badges = { ...state.badges, ...c.badgeInfo };
    renderDockBadges();
  } else {
    void refreshBadges();
  }
  // Boss Raid (SIR) and Square (FIR) invitations; the friend's session is found by their aid.
  if (push.catg === 'square' && /^[SF]IR$/.test(push.params?.pType ?? '') && push.sender && !squareCtrl?.raiding) {
    void answerInvite(push.sender, c.text, push.params?.pType === 'SIR');
    return;
  }
  showPushToast(c.title, c.text, c.roomId, c.senderAid);
}

async function answerInvite(aid: string, text: string, raid: boolean): Promise<void> {
  if (!(await ask(raid ? `${text}\nParticipate in Treasure Island Boss Raid?` : text, 'OK')) || !state.account) return;
  if (state.activeTab !== 'square') {
    screens?.close();
    state.activeTab = 'square';
    render();
  }
  squareCtrl?.acceptInvite(aid);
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
  const acc = state.account;
  const muted = soundEngine.isMuted();
  const sound = `<button id="hud-btn-sound" class="lp-top lp-mini" type="button" aria-pressed="${!muted}">${icon('common_deco_sound_icon')}<span>SOUND ${muted ? 'OFF' : 'ON'}</span></button>`;

  hud.innerHTML = !acc
    ? `<div></div><div class="sb-hud-cluster">${sound}</div>`
    : `
      <div class="sb-hud-cluster">
        ${
          acc.hasAvatar
            ? `<button id="hud-btn-profile" class="lp-profile" type="button" aria-label="Edit Profile">
                 <img src="${esc(state.photo ?? '/ui_assets/UIImage_hd/homenew_profile_thum.png')}" alt="" onerror="this.remove()" />
                 <span class="lp-prints" aria-label="Footprints ${state.footprints}"><i data-n="f"></i>${[...state.footprints.toLocaleString('en-US')].map((n) => `<i data-n="${n === ',' ? 'c' : n}" style="--n:${n}"></i>`).join('')}</span>
               </button>`
            : ''
        }
        ${acc.hasAvatar && state.wsState === 'disconnected' ? '<span class="lp-hud-warn" role="status">The network is unstable.</span>' : ''}
      </div>
      <div class="sb-hud-cluster">
        ${
          acc.hasAvatar
            ? `<div class="lp-top lp-money" aria-label="Gems and Cash">
                 <img src="/ui_assets/UIImage_hd/home_380_icon_gem.png" alt="Gems" /><span>${state.gems.toLocaleString()}</span>
                 <img src="/ui_assets/UIImage_hd/home_380_icon_cash.png" alt="Cash" /><span>${state.cash.toLocaleString()}</span>
               </div>`
            : ''
        }
        ${sound}
        <button id="hud-btn-logout" class="lp-top lp-mini" type="button">${icon('room_party_end_icon')}<span>Logout</span></button>
      </div>
    `;
  hud.querySelector('#hud-btn-sound')?.addEventListener('click', () => {
    soundEngine.toggleMute();
    renderTopHud();
  });
  hud.querySelector('#hud-btn-profile')?.addEventListener('click', () => {
    state.activeTab = 'dm';
    render();
    if (acc) void social?.openProfile(acc.aid);
  });
  hud.querySelector('#hud-btn-logout')?.addEventListener('click', () => {
    void handleLogout();
  });
}

/** Changes the scene as the original does: leaves over a Garden, clouds over a room, the Square's own page. */
function go(tab: NavTab): void {
  const other = pendingGardenTarget && pendingGardenTarget.aid !== state.account?.aid;
  const change = () => {
    state.activeTab = tab;
    render();
  };
  if (tab === state.activeTab && !pendingGardenTarget && !pendingRoomTarget) change();
  else if (tab === 'garden') transition.run(other ? 'garden' : 'mygarden', change, () => garden?.ready ?? true);
  else if (tab === 'room') transition.run('cloud', change, () => roomCtrl?.ready ?? true);
  else if (tab === 'square' && squareCtrl?.returning) transition.run('square', change, () => squareCtrl?.ready ?? true);
  else change();
}

function render(): void {
  renderTopHud();
  updateStageBackdropAndFraming();

  const mainEl = document.getElementById('sb-main');
  const dockEl = document.getElementById('sb-dock');
  if (!mainEl || !dockEl) return;

  const boot = state.bootstrap;
  const errHtml = state.error
    ? `<div class="sb-alert" role="alert">${esc(state.error)}</div>`
    : '';

  const only = !boot || !state.account ? null : !state.account.hasAvatar ? 'dressup' : state.activeTab;
  if (only !== 'dressup') dressup?.unmount();
  if (only !== 'dm') social?.unmount();
  if (only !== 'garden') garden?.unmount();
  if (only !== 'room') roomCtrl?.unmount();
  if (only !== 'square') squareCtrl?.unmount();

  if (!boot) {
    dockEl.innerHTML = '';
    mainEl.className = 'sb-main';
    mainEl.innerHTML = `
      <section class="lp-popup">
        <header class="lp-popup-head"><h1>${esc(brandName())}</h1></header>
        <div class="lp-popup-body">
          ${errHtml || '<p>Connecting to the server...<br />Please wait.</p>'}
          ${errHtml ? '<button id="btn-retry-boot" class="lp-btn lp-btn-green" type="button">OK</button>' : ''}
        </div>
      </section>
    `;
    document.getElementById('btn-retry-boot')?.addEventListener('click', () => {
      void loadBootstrap();
    });
    return;
  }

  if (!state.account) {
    stage?.setAvatar(null);
    dockEl.innerHTML = '';
    mainEl.className = 'sb-main';
    const mode = boot.authModes[0] ?? 'unknown';
    const isDevFake = mode === 'dev-fake';
    mainEl.innerHTML = `
      <section class="lp-popup">
        <header class="lp-popup-head"><h1>${esc(brandName())}</h1></header>
        <div class="lp-popup-body">
          ${errHtml || `<p>Create your own avatar<br />to represent yourself.</p>`}
          ${
            isDevFake
              ? `<label class="sb-field">Test account
                   <input id="dev-name-input" class="sb-input" type="text" maxlength="24" value="${esc(state.devName)}" />
                 </label>`
              : ''
          }
          <button id="btn-signin" class="lp-btn lp-btn-green" type="button" ${state.busy ? 'disabled' : ''}>
            ${mode === 'discord' ? 'Log In with Discord' : isDevFake ? 'START' : 'Start as Guest'}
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
    return;
  }

  const acc = state.account;
  const name = acc.name || 'Avatar';
  if (only === 'dressup') {
    mainEl.className = 'sb-main sb-main-studio';
    dressup?.mount(mainEl, acc.aid || '0');
  } else if (only === 'dm') {
    mainEl.className = 'sb-main sb-main-social';
    social?.mount(mainEl, acc.aid);
  } else if (only === 'garden') {
    mainEl.className = 'sb-main sb-main-garden';
    const target = pendingGardenTarget;
    pendingGardenTarget = null;
    garden?.mount(mainEl, acc.aid, name, target?.aid, target?.name);
  } else if (only === 'room') {
    mainEl.className = 'sb-main sb-main-garden';
    const target = pendingRoomTarget;
    pendingRoomTarget = null;
    roomCtrl?.mount(mainEl, acc.aid, name, target?.aid);
  } else {
    mainEl.className = 'sb-main sb-main-garden';
    squareCtrl?.mount(mainEl, acc.aid, name);
  }
  document.body.dataset.scene = only ?? '';

  if (!acc.hasAvatar) {
    dockEl.innerHTML = '';
    return;
  }
  const tabs: Array<{ id: NavTab; label: string; icon: string }> = [
    { id: 'garden', label: 'Home', icon: 'myroom_ic_home' },
    { id: 'dressup', label: 'Closet', icon: 'myroom_ic_closet' },
    { id: 'dm', label: 'Friends', icon: 'home_380_icon_friends' },
    { id: 'room', label: 'My Room', icon: 'myroom_ic_myroom' },
    { id: 'square', label: 'Square', icon: 'home_380_playsub_btn_square' },
  ];
  const menu = `<button class="sb-tab lp-menu-btn" type="button" data-menu aria-haspopup="dialog"><img src="/ui_assets/UIImage_hd/homenew_btn_menu.png" alt="" onerror="this.remove()" /><span>MENU</span></button>`;
  dockEl.innerHTML = menu + tabs
    .map(
      (t) =>
        `<button class="sb-tab" type="button" data-tab="${t.id}" data-active="${only === t.id}" aria-current="${only === t.id ? 'page' : 'false'}">${icon(t.icon)}<span>${t.label}</span></button>`,
    )
    .join('');
  renderDockBadges();

  dockEl.querySelector('[data-menu]')?.addEventListener('click', () => {
    if (screens?.isOpen) screens.close();
    else screens?.open(mainMenu);
  });
  dockEl.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      screens?.close();
      const id = btn.dataset.tab as NavTab | undefined;
      if (id) go(id);
    });
  });
}

async function loadBootstrap(): Promise<void> {
  state.error = null;
  try {
    const params = new URLSearchParams(window.location.search);
    const authErr = params.get('auth_error');
    if (authErr) {
      state.error = 'Unable to log in. Please try again.';
      window.history.replaceState({}, '', '/');
    } else if (params.get('auth') === 'ok') {
      window.history.replaceState({}, '', '/');
    }

    const boot = await fetchBootstrap();
    state.bootstrap = boot;
    document.title = `${brandName()} — ${boot.serverName}`;
    stage?.setCdnHost(boot.cdnHost);
    soundEngine.setCdnHost(boot.cdnHost);
    await loadVersions();
    const inside = boot.loggedIn && boot.account?.hasAvatar;
    const pictures = transition.preload(boot.cdnHost, 2500);
    if (inside) await pictures;
    state.account = boot.account;
    if (inside) transition.run('mygarden', render, () => garden?.ready ?? true, true);
    else render();
    if (boot.loggedIn && boot.account) {
      sessionWs?.connect();
      void refreshBalances();
      void refreshBadges();
      void refreshPhoto();
      void greet();
    }
  } catch {
    state.error = 'Cannot connect to server. Please check your network.';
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
      state.activeTab = 'garden';
      sessionWs?.connect();
      void refreshBalances();
      void refreshBadges();
      void refreshPhoto();
    }
  } catch (err) {
    state.error = errorText(err);
  }
  state.busy = false;
  if (state.account?.hasAvatar) transition.run('mygarden', render, () => garden?.ready ?? true);
  else render();
  void greet();
}

async function handleLogout(): Promise<void> {
  await logout().catch(() => undefined);
  signedOut(null);
}

installVisualViewportTracking();
soundEngine.installGlobalHooks();
initShell();
render();
void loadBootstrap();
