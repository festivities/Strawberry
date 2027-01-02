import '@fontsource-variable/roboto';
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
  maintenanceOf,
  fetchBadgeInfos,
  fetchProfile,
  resolveProfilePhotoUrl,
  type BadgeInfos,
} from './net/socialApi';
import { StageRenderer, type StageBackdrop } from './render/stage';
import { DressupController, type StudioMode } from './ui/dressupView';
import { FaceShop } from './ui/faceShop';
import { installGlobalHorizontalWheel } from './ui/hscroll';
import { PHONE_QUERY, ask, attempt, errorText, esc, footprintDigitsHtml, icon, isPhone, showMaintenance, showSavedNextPopup, tell } from './ui/dom';
import { ScreenHost } from './ui/screens/host';
import { picToDiary } from './ui/screens/avatarPic';
import { diaryScreen, visitDiary } from './ui/screens/diary';
import { circleInfo } from './ui/screens/circle';
import { chiefScreen } from './ui/screens/butler';
import { mailbox, mainMenu, hearts } from './ui/screens/menu';
import { newsScreen } from './ui/screens/news';
import { gachaShop, interiorShop, petBookScreen, petShop, remodelShop, setShop } from './ui/screens/shop';
import { loadQuests } from './net/quests';
import { nameTiles } from './net/itemNames';
import { resolveTabTransition, transition } from './ui/transition';
import { magazineScreen } from './ui/screens/magazine';
import { editProfile, pictureScreen, wishScreen, wornScreen } from './ui/screens/profile';
import { sellScreen } from './ui/screens/sell';
import { CherryIntro } from './ui/intro';
import { closeLoginPopups, openLink, popupDayKey, showPopups } from './ui/screens/menu';
import { diaryExists } from './net/gameApi';
import { RefreshCoalescer, clearShopCaches, syncShopSession } from './net/shopCache';
import { loadVersions } from './net/versions';
import { keepLink, keptLink, linkIn, type SharedLink } from './net/sharedLink';
import { attendanceScreen, attendToday, neighborCall, questScreen } from './ui/screens/quest';
import { GardenController } from './ui/gardenView';
import { ProfilePopup, profileRefusal } from './ui/profilePopup';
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
  questBadge: boolean;
  toast: { text: string; opens: boolean; roomId?: string; senderAid?: string } | null;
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
  questBadge: false,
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
let profilePopup: ProfilePopup | null = null;
let pendingGardenTarget: { aid: string; name?: string } | null = null;
let pendingRoomTarget: { aid: string; name?: string; floor?: number; edit?: boolean } | null = null;
/** The shared link this page was opened with, until its Diary or room stands open. */
let sharedLink: SharedLink | null = null;
/** Incremented on every sign-in and sign-out so stale async greetings/popups abort cleanly. */
let loginEpoch = 0;
/** Last JST game day checked for startup event popups for the active account. */
let popupCheckedDay = 0;
let popupCheckedAid = '';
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

function installPhoneTracking(): void {
  const sync = () => {
    document.body.dataset.phone = isPhone() ? 'true' : '';
    syncMoneySpotWidth();
  };
  const mq = window.matchMedia?.(PHONE_QUERY);
  mq?.addEventListener?.('change', sync);
  window.addEventListener('resize', sync);
  sync();
}

/** Keeps `--money-w` in sync with `.lp-money` so NEWS & QUEST sit flush beside it (`NaMoneySpotManager::ResetPosMoneySpotGroup` 0x20dd138 `[S]`). */
function syncMoneySpotWidth(): void {
  const el = document.querySelector<HTMLElement>('#sb-hud-top .lp-money');
  if (el && el.offsetWidth > 0) {
    document.documentElement.style.setProperty('--money-w', `${el.offsetWidth}px`);
  }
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

  const bg: StageBackdrop = isCreation
    ? 'create'
    : isStudio
      ? dressup?.mode === 'fashion'
        ? 'fashion'
        : 'closet'
      : 'login';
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
      <div id="sb-profile-popup" class="lp-prof-host" hidden></div>
      <nav id="sb-dock" class="sb-dock" aria-label="Game Navigation"></nav>
    </div>
  `;

  const canvas = document.getElementById('sb-canvas') as HTMLCanvasElement;
  stage = new StageRenderer(canvas);

  dressup = new DressupController({
    onBack: () => go('garden'),
    onModeChange: () => updateStageBackdropAndFraming(),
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
    onOpenGacha: () => screens?.open(gachaShop),
    onOpenFaceShop: () => openStudio('faceshop'),
    onAvatarCreated: (aid, name) => {
      if (state.account) {
        state.account = { ...state.account, aid, name, hasAvatar: true };
      }
      syncShopSession(aid);
      popupCheckedAid = aid;
      popupCheckedDay = popupDayKey();
      sessionStorage.removeItem(INTRO_SEEN); // the next new account in this tab meets Cherry too
      sessionWs?.connect();
      void refreshBalances();
      void refreshBadges();
      void refreshPhoto();
      render();
      void followLink();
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
      loginEpoch++;
      balanceRefresher.cancel();
      syncShopSession('');
      clearShopCaches();
      transition.cancel();
      leaveScenes();
      void ask('The game is open in another tab.', 'Use here', null).then(() => location.reload());
    },
    canReconnect: verifySession,
  });

  social = new SocialController({
    sessionWs,
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    onBack: () => go('garden'),
    onOpenProfile: (aid) => void profilePopup?.open(aid),
    onBadgesChanged: () => {
      void refreshBadges();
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
    onButler: () => screens?.open(chiefScreen),
    onNews: () => screens?.open(newsScreen(openLink)),
    onQuest: () => screens?.open(questScreen),
    onMenu: () => screens?.open(mainMenu),
    onNeighborCall: () => screens?.open(neighborCall()),
    badges: () => state.badges,
    questBadge: () => state.questBadge,
    onProfile: (aid) => {
      void profilePopup?.open(aid);
    },
  });

  roomCtrl = new RoomController({
    onGarden: (aid, name) => {
      pendingGardenTarget = { aid, name };
      go('garden');
    },
    onBack: () => go('garden'),
    onQuest: () => screens?.open(questScreen),
    onProfile: (aid) => void profilePopup?.open(aid),
    questBadge: () => state.questBadge,
    onStudio: openStudio,
    onScreen: (kind) => {
      const target = { petbook: petBookScreen, petshop: petShop, interior: interiorShop, gacha: gachaShop, sets: setShop, remodel: remodelShop, recycle: sellScreen('interior', () => void roomCtrl?.loadBox()) }[kind];
      screens?.open(target);
    },
    onLost: recoverScene,
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    onBalanceChanged: () => {
      void refreshBalances();
    },
  });

  squareCtrl = new SquareController({
    onLost: recoverScene,
    onBack: () => go('garden'),
    onQuest: () => screens?.open(questScreen),
    questBadge: () => state.questBadge,
    openScreen: (screen) => screens?.open(screen),
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    onBalanceChanged: () => {
      void refreshBalances();
    },
    onProfile: (aid) => void profilePopup?.open(aid),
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
    brandName,
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    photo: () => state.photo,
    badges: () => state.badges,
    refreshBalances: () => void refreshBalances(),
    refreshBadges: () => void refreshBadges(),
    refreshPhoto: () => void refreshPhoto(),
    joinSquare,
    setQuestBadge: (on) => {
      state.questBadge = on;
      renderDockBadges();
    },
    refreshQuestBadge: () => void refreshQuestBadge(),
    garden: async (msgid, body, replyId) => {
      if (state.activeTab !== 'garden') {
        state.activeTab = 'garden'; // at once: the request below needs its connection
        render();
      }
      if (!garden) throw new Error('Garden not connected');
      return garden.request(msgid, body, replyId);
    },
    previewGarden: (swap) => garden?.preview(swap),
    reloadGarden: () => garden?.reload(),
    sceneMusic: updateStageBackdropAndFraming,
    chat: (command, payload) => sessionWs!.sendChatCmd(command, payload),
    onPush: (listener) => sessionWs!.onPush(listener),
    go,
    visitRoom: (aid) => {
      pendingRoomTarget = { aid };
      go('room');
    },
    roomFloor: () => (state.activeTab === 'room' && roomCtrl?.isViewingOwnRoom ? roomCtrl.activeFloor : 1),
    inRoomParty: () => Boolean(state.activeTab === 'room' && roomCtrl?.isPartyLive),
    openRoomEdit: (floor) => {
      screens?.close();
      const aid = state.account?.aid ?? '';
      if (!aid) return;
      if (state.activeTab === 'room' && roomCtrl?.isViewingOwnRoom) {
        void roomCtrl.enterOwnRoomEdit(floor);
        return;
      }
      pendingRoomTarget = { aid, floor, edit: true };
      go('room');
    },
    reloadOwnRoom: (floor) => {
      if (state.activeTab === 'room' && roomCtrl?.isViewingOwnRoom) {
        void roomCtrl.reloadOwnRoom(floor);
      }
    },
    balances: () => ({ gems: state.gems, cash: state.cash }),
    randomGarden: () => {
      if (state.activeTab !== 'garden') {
        state.activeTab = 'garden';
        render();
      }
      void garden?.handleRandomVisit();
    },
    studio: openStudio,
    friends: (tab) => {
      social?.showTab(tab);
      go('dm');
    },
    profile: (aid) => void profilePopup?.open(aid),
    chatWith,
    editProfile: () => openEditProfile(),
    logout: () => void handleLogout(),
  });

  const openEditProfile = () =>
    screens?.open(
      editProfile((name) => {
        if (state.account) state.account = { ...state.account, name };
        renderTopHud();
        void refreshPhoto();
      }, () => void refreshPhoto()),
    );

  profilePopup = new ProfilePopup(document.getElementById('sb-profile-popup')!, {
    selfAid: () => state.account?.aid ?? '',
    cdnHost: () => state.bootstrap?.cdnHost ?? '',
    isInGardenOf: (aid) => state.activeTab === 'garden' && garden?.currentOwnerAid === aid,
    onVisitGarden: (aid, name) => {
      screens?.close();
      pendingGardenTarget = { aid, name };
      go('garden');
    },
    onFriends: () => {
      screens?.close();
      social?.showTab('friends');
      go('dm');
    },
    onChat: chatWith,
    onDiary: (aid, name) => screens?.open(diaryScreen(aid, name)),
    onMagazine: (aid) => screens?.open(magazineScreen(aid)),
    onEditProfile: openEditProfile,
    onWorn: (aid, name) => screens?.open(wornScreen(aid, name)),
    onHearts: () => screens?.open(hearts),
    onWishes: (aid, name) => screens?.open(wishScreen(aid, name)),
    onCircle: (id) => screens?.open(circleInfo(id)),
    onSocialChanged: (goneAid) => {
      void refreshBadges();
      if (goneAid) social?.dropThread(goneAid);
      if (state.activeTab === 'dm') void social?.refreshAll();
    },
    onBalanceChanged: () => void refreshBalances(),
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !state.account) return;
    if (sceneWaits) enterSceneAgain();
    const epoch = loginEpoch;
    void verifySession().then((ok) => {
      if (!ok || !inMyGarden(epoch) || screens?.isOpen || document.querySelector('dialog[open]')) return;
      const aid = state.account?.aid ?? '';
      const day = popupDayKey();
      if (aid && (aid !== popupCheckedAid || day !== popupCheckedDay)) {
        popupCheckedAid = aid;
        popupCheckedDay = day;
        void showPopups(screens!, () => inMyGarden(epoch)).catch(() => undefined);
      }
    });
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

/** Closes every live room, screen, and startup popup dialog. */
function leaveScenes(): void {
  closeLoginPopups();
  dressup?.reset();
  social?.reset();
  garden?.reset();
  roomCtrl?.reset();
  squareCtrl?.reset();
  profilePopup?.close();
  screens?.close();
}

function signedOut(message: string | null): void {
  loginEpoch++;
  balanceRefresher.cancel();
  syncShopSession('');
  clearShopCaches();
  popupCheckedDay = 0;
  popupCheckedAid = '';
  sessionWs?.disconnect();
  transition.cancel();
  leaveScenes();
  stage?.setAvatar(null);
  state.account = null;
  state.gems = 0;
  state.cash = 0;
  state.photo = null;
  state.badges = emptyBadges();
  state.questBadge = false;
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

/** Whether the active login is still standing in its own Garden (`NaGardenEventManager::CheckCurMainHomeScene` 0x1f4447c `[S]`). */
function inMyGarden(epoch: number): boolean {
  return (
    epoch === loginEpoch &&
    Boolean(state.account?.hasAvatar) &&
    state.activeTab === 'garden' &&
    document.body.dataset.gardenOwner !== 'other'
  );
}

/** The original opens startup event popups and the attendance calendar on the first visit of a day in My Garden. */
const INTRO_SEEN = 'strawberry.intro';

async function greet(epoch: number): Promise<void> {
  if (epoch !== loginEpoch || !state.account) return;
  if (!state.account.hasAvatar) {
    if (sessionStorage.getItem(INTRO_SEEN)) return;
    new CherryIntro(state.bootstrap?.cdnHost ?? '', () => sessionStorage.setItem(INTRO_SEEN, '1'));
    return;
  }
  await transition.done();
  if (!inMyGarden(epoch)) return;
  popupCheckedAid = state.account.aid;
  popupCheckedDay = popupDayKey();
  await showPopups(screens!, () => inMyGarden(epoch)).catch(() => undefined);
  if (!inMyGarden(epoch)) return;
  const canAttend = await attendToday().catch(() => false);
  if (canAttend && inMyGarden(epoch) && !screens?.isOpen) screens?.open(attendanceScreen);
}

/** After signing in: greetings first, then where a shared link leads. */
async function arrive(epoch: number): Promise<void> {
  await greet(epoch);
  if (epoch !== loginEpoch || !state.account) return;
  void refreshQuestBadge();
  await followLink();
}

/** Opens what a shared link names, as the player's profile would; a new player makes an avatar first. */
async function followLink(): Promise<void> {
  if (!sharedLink || !state.account?.hasAvatar || !screens) return;
  const { to, aid } = sharedLink;
  sharedLink = null;
  keepLink(null);
  window.history.replaceState({}, '', '/');
  if (to === 'diary') return visitDiary(screens, aid);
  await attempt(async () => {
    await diaryExists(aid, '0'); // whether there is such a player: neither the profile nor the room says so
    const refusal = profileRefusal('visit', await fetchProfile(aid), aid === state.account?.aid);
    if (refusal) return void (await tell(refusal));
    pendingRoomTarget = { aid };
    go('room');
  });
}

/** The original's question after a save (`NaProfileSaveAndDiarySharePopup`, `profile_avatar_background_popup.plist`). */
async function offerPicture(): Promise<void> {
  void refreshPhoto(); // without a photo the server draws the new outfit
  const next = await showSavedNextPopup();
  if (next === 'camera') screens?.open(pictureScreen(() => void refreshPhoto()));
  if (next === 'diary') shareLook();
}

/** Runs `run` after confirming unsaved Closet / Fashion Shop changes if currently leaving studio. */
function guardDressupLeave(run: () => void): void {
  if (state.activeTab === 'dressup' && dressup?.hasUnsavedChanges()) {
    void dressup.confirmLeave().then((ok) => {
      if (ok) run();
    });
    return;
  }
  run();
}

/** The Closet's screens, and the Face Shop, which stands over the scene it was opened from. */
function openStudio(mode: StudioMode | 'faceshop'): void {
  const enter = () => {
    if (mode !== 'faceshop') {
      dressup?.openAt(mode);
      return goNow('dressup');
    }
    if (!state.account) return;
    new FaceShop({
      aid: state.account.aid,
      cdnHost: state.bootstrap?.cdnHost ?? '',
      onMoney: () => void refreshBalances(),
      onClose: (saved, share) => {
        if (!saved) return;
        void refreshPhoto();
        render(); // the scene shows the new face
        if (share) shareLook();
      },
    });
  };
  if (state.activeTab === 'dressup' && dressup?.hasUnsavedChanges()) {
    guardDressupLeave(enter);
    return;
  }
  enter();
}

function shareLook(): void {
  screens?.open(picToDiary(() => state.account && screens?.open(diaryScreen(state.account.aid, state.account.name ?? ''))));
}

async function refreshPhoto(): Promise<void> {
  const aid = state.account?.aid;
  const epoch = loginEpoch;
  if (!aid || !state.account?.hasAvatar) return;
  try {
    const p = await fetchProfile(aid);
    if (epoch !== loginEpoch || state.account?.aid !== aid) return;
    if (p.gender) syncShopSession(aid, p.gender);
    state.photo = resolveProfilePhotoUrl(p.obsProfileImagePath, p.profileImageUrl);
    state.footprints = p.footprints;
    renderTopHud();
  } catch {
    // The original's default picture stays.
  }
}

const balanceRefresher = new RefreshCoalescer(fetchBalancesNow, 1000);

function refreshBalances(): void {
  if (!state.account?.hasAvatar) return;
  balanceRefresher.trigger();
}

async function fetchBalancesNow(): Promise<void> {
  const epoch = loginEpoch;
  if (!state.account?.hasAvatar) return;
  try {
    const [gems, cash] = await Promise.all([
      fetchCoinBalance('GEM').catch(() => state.gems),
      fetchCoinBalance('CASH').catch(() => state.cash),
    ]);
    if (epoch !== loginEpoch || !state.account?.hasAvatar) return;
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

async function refreshQuestBadge(): Promise<void> {
  if (!state.account?.hasAvatar || !garden || state.activeTab !== 'garden' || document.body.dataset.gardenOwner === 'other') return;
  try {
    const book = await loadQuests((m, b, r) => garden!.request(m, b, r));
    state.questBadge = [...book.tasks, ...book.requests, ...book.episodes].some((q) => q.status === 3);
    renderDockBadges();
  } catch {
    // Garden may not be open yet
  }
}

/** The original's banner: in, 2 seconds, out [S] `ShowPushMessage` 0x1c897b0, `PushAlarm.plist`. */
function showPushToast(text: string, opens: boolean, roomId?: string, senderAid?: string): void {
  state.toast = { text, opens, roomId, senderAid };
  renderToast();
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    state.toast = null;
    renderToast();
  }, 2400);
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
      <img src="/ui_assets/UIImage_hd/common_deco_notice_alarm2.png" alt="" onerror="this.style.display='none'" />
      <span>${esc(t.text)}</span>
    </button>
  `;
  host.querySelector('#sb-push-toast')?.addEventListener('click', () => {
    const clicked = state.toast;
    state.toast = null;
    renderToast();
    if (state.account?.hasAvatar && clicked?.opens) {
      profilePopup?.close();
      screens?.close();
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
  const maintenance = maintenanceOf(push);
  if (maintenance) {
    void showMaintenance(maintenance).then(() => location.reload());
    return;
  }
  const c = classifyPushNotification(push);
  if (push.content) soundEngine.playSfx('push');
  else if (c.kind === 'chat_dm') soundEngine.playSfx('chat');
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
  // Without words the original shows no banner; an announcement (`other`) opens nothing.
  if (push.content) showPushToast(push.content, c.kind !== 'other', c.roomId, c.senderAid);
}

async function answerInvite(aid: string, text: string, raid: boolean): Promise<void> {
  if (!(await ask(raid ? `${text}\nParticipate in Treasure Island Boss Raid?` : text, 'OK'))) return;
  joinSquare(aid);
}

function chatWith(aid: string): void {
  guardDressupLeave(() => {
    screens?.close();
    social?.showTab('talks');
    goNow('dm');
    void social?.openChatWith(aid);
  });
}

function joinSquare(aid: string): void {
  if (!state.account) return;
  guardDressupLeave(() => {
    profilePopup?.close();
    screens?.close();
    if (state.activeTab !== 'square') {
      state.activeTab = 'square';
      render();
    }
    squareCtrl?.acceptInvite(aid);
  });
}

function renderDockBadges(): void {
  garden?.updateBadges();
  roomCtrl?.updateBadges();
  squareCtrl?.updateBadges();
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
                 <span class="lp-prints" aria-label="Footprints ${state.footprints}">${footprintDigitsHtml(state.footprints)}</span>
               </button>`
            : ''
        }
        ${acc.hasAvatar && state.wsState === 'disconnected' ? '<span class="lp-hud-warn" role="status">The network is unstable.</span>' : ''}
      </div>
      <div class="sb-hud-cluster">
        ${
          acc.hasAvatar
            ? `<div class="lp-top lp-money" aria-label="Gems and Cash">
                 <span class="lp-money-part lp-money-gem"><img src="/ui_assets/UIImage_hd/home_380_icon_gem.png" alt="Gems" /><span>${state.gems.toLocaleString()}</span></span>
                 <i class="lp-money-sep" aria-hidden="true"></i>
                 <span class="lp-money-part lp-money-cash"><img src="/ui_assets/UIImage_hd/home_380_icon_cash.png" alt="Cash" /><span>${state.cash.toLocaleString()}</span></span>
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
    if (acc) void profilePopup?.open(acc.aid);
  });
  hud.querySelector('#hud-btn-logout')?.addEventListener('click', () => {
    void handleLogout();
  });
  requestAnimationFrame(syncMoneySpotWidth);
}

/** Changes the scene as the original does: leaves on a visit, clouds into or out of a room, else the ring. */
function go(tab: NavTab): void {
  if (tab !== 'dressup' && state.activeTab === 'dressup' && dressup?.hasUnsavedChanges()) {
    guardDressupLeave(() => goNow(tab));
    return;
  }
  goNow(tab);
}

function goNow(tab: NavTab): void {
  const other = Boolean(pendingGardenTarget && pendingGardenTarget.aid !== state.account?.aid);
  const change = () => {
    state.activeTab = tab;
    render();
  };
  if (tab === 'square' && state.activeTab === 'square') squareCtrl?.openList();
  else if (tab === state.activeTab && !pendingGardenTarget && !pendingRoomTarget) change();
  else {
    const move = resolveTabTransition(state.activeTab, tab, other, Boolean(squareCtrl?.returning));
    if (!move) change();
    else if (tab === 'garden') transition.run(move, change, () => garden?.ready ?? true);
    else if (tab === 'room') transition.run(move, change, () => roomCtrl?.ready ?? true);
    else transition.run(move, change, () => squareCtrl?.ready ?? true);
  }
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
    document.body.dataset.scene = '';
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
    document.body.dataset.scene = 'login';
    mainEl.className = 'sb-main sb-main-login';
    const mode = boot.authModes[0] ?? 'unknown';
    const isDevFake = mode === 'dev-fake';
    mainEl.innerHTML = `
      <section class="lp-login-screen">
        <div class="lp-login-hero">
          <h1 class="lp-login-brand">${esc(brandName())}</h1>
        </div>
        <div class="lp-login-card">
          ${errHtml || (sharedLink ? '' : '<p class="lp-login-sub">Dress up, hang out, make friends.</p>')}
          ${
            sharedLink
              ? `<p class="lp-login-sub lp-login-link">Log in to ${sharedLink.to === 'diary' ? 'see this Diary' : 'visit this room'}.<small>You can only be logged in on one device. If you are playing in the app, you will be logged out there.</small></p>`
              : ''
          }
          ${
            isDevFake
              ? `<label class="sb-field">Test account
                   <input id="dev-name-input" class="sb-input" type="text" maxlength="24" value="${esc(state.devName)}" />
                 </label>`
              : ''
          }
          <button id="btn-signin" class="lp-btn lp-btn-green lp-login-start" type="button" ${state.busy ? 'disabled' : ''}>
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
    roomCtrl?.mount(mainEl, acc.aid, name, target?.aid, target?.floor, Boolean(target?.edit));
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
      const id = btn.dataset.tab as NavTab | undefined;
      if (!id) return;
      if (id !== 'dressup' && state.activeTab === 'dressup' && dressup?.hasUnsavedChanges()) {
        guardDressupLeave(() => {
          screens?.close();
          goNow(id);
        });
        return;
      }
      screens?.close();
      go(id);
    });
  });
}

function enterAccount(account: AccountSummary, epoch: number): void {
  if (epoch !== loginEpoch) return;
  state.busy = false;
  state.account = account;
  state.activeTab = 'garden';
  syncShopSession(account.aid);
  render();
  sessionWs?.connect();
  void refreshBalances();
  void refreshBadges();
  void refreshPhoto();
  void arrive(epoch);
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
    sharedLink = linkIn(window.location.search) ?? keptLink();

    const boot = await fetchBootstrap();
    state.bootstrap = boot;
    document.title = brandName();
    stage?.setCdnHost(boot.cdnHost);
    soundEngine.setCdnHost(boot.cdnHost);
    await loadVersions();
    const inside = Boolean(boot.loggedIn && boot.account?.hasAvatar);
    const pictures = transition.preload(boot.cdnHost, 2500);
    if (inside && boot.account) {
      const epoch = ++loginEpoch;
      await pictures;
      if (epoch !== loginEpoch) return;
      transition.run('mygarden', () => enterAccount(boot.account!, epoch), () => garden?.ready ?? true);
    } else if (boot.loggedIn && boot.account) {
      enterAccount(boot.account, ++loginEpoch);
    } else {
      state.account = null;
      syncShopSession('');
      render();
    }
  } catch {
    state.error = 'Cannot connect to server. Please check your network.';
    render();
  }
}

async function handleSignIn(): Promise<void> {
  state.busy = true;
  state.error = null;
  if (sharedLink) keepLink(sharedLink);
  render();
  let account: AccountSummary | null = null;
  try {
    const res = await startAuth(state.devName.trim() || 'strawberry');
    if (res.authorizeUrl) {
      window.location.assign(res.authorizeUrl);
      return;
    }
    if (res.loggedIn && res.account) account = res.account;
  } catch (err) {
    state.error = errorText(err);
  }
  if (!account) {
    state.busy = false;
    render();
    return;
  }
  const epoch = ++loginEpoch;
  if (account.hasAvatar) {
    await transition.preload(state.bootstrap?.cdnHost ?? '', 2500);
    if (epoch !== loginEpoch) return;
    transition.run('mygarden', () => enterAccount(account!, epoch), () => garden?.ready ?? true);
  } else {
    enterAccount(account, epoch);
  }
}

async function handleLogout(): Promise<void> {
  await logout().catch(() => undefined);
  signedOut(null);
}

installVisualViewportTracking();
installPhoneTracking();
installGlobalHorizontalWheel();
soundEngine.installGlobalHooks();
initShell();
render();
void loadBootstrap();
