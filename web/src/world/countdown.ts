import { idToCode } from '../avatar/itemcode';
import {
  NEWYEAR_BILLBOARD_INTERIOR_ID,
  TELLUS_EVENT_NEWYEAR_COUNT,
  type SquareNpc,
} from '../net/fishing';
import {
  DEFAULT_NEWYEAR_SOUND,
  SQUARE_EVENT_COUNTDOWN,
  SQUARE_EVENT_FIREWORK_NEWYEAR,
} from '../net/squareWs';

/**
 * Clean-room 1:1 LINE City New Year Countdown state machine and billboard math.
 * Static-confirmed [S] against `libgame.so` arm64:
 * - `QuestEvent_HappyNewYearCount::{Init,UpdateInfo,Active}` (0x2263dec, 0x21c42e4, 0x21ca930)
 * - `NaWorldTimerDisplay::{NaWorldTimerDisplay,InitObject2,update}` (0x1df6c3c, 0x1e5244c, 0x1e52904)
 * - `NaWorldEventManager::AttachTimeSquareDisplay2` (0x1e52790)
 * - `NaCountDownLayer::{InitBgEffect,PlayCountDown}` (0x1df5c38, 0x1ed687c)
 * - `NaFireworkLayer::{PlayFireWorkAnimaion,StopFireWorkAnimaion}` (0x1df56ec, 0x1df53d0)
 * - `NaWorldSquareEventManager::IsEnableWorldSquareEvent` (0x18bf950)
 * - `UIResource/square_event_2016.plist`
 */

/** Hardcoded city timezone offsets in billboard row order [S] `NaWorldTimerDisplay` ctor 0x1df6c3c. */
export const COUNTDOWN_TZ_OFFSETS = [9, 8, 7, -5] as const;

/** Vertical dot row centers in plist points (`square_event_2016.plist` `IMG_DOT1..4`, `coordi=4`). */
export const BILLBOARD_DOT_POS_Y_PT = [142, 52, -37, -127] as const;

/** Billboard animation clips (`3rd_anniversary.aniproj`, `QuestEvent_HappyNewYearCount::Active` 0x21ca930 [S]). */
export const BILLBOARD_CLIP_BEFORE = '02_newyear_display_1';
export const BILLBOARD_CLIP_HAPPY = '03_newyear_display_2';

/** Full-screen countdown & firework clips (`firework_3rd_hny.aniproj` [S]). */
export const COUNTDOWN_BG_CLIP = '07_count_bg_ef';
export const FIREWORK_CLIP = '05_firework_2016';

export const countClipName = (n: number): string => `06_count_${String(n).padStart(2, '0')}`;
export const countSoundName = (n: number): string => `fx_count_${String(n).padStart(2, '0')}.ogg`;

export interface BillboardState {
  interiorId: number;
  interiorCode: string;
  /** 0 = "Get Ready!", 1 = live 4-city timers, 2 = flashing "HAPPY NEW YEAR!" */
  status: number;
  /** Server Unix seconds of New York midnight (or staff override). */
  targetTimeSec: number;
  /** `serverUnixMs - Date.now()` so background tab throttling never drifts the timer. */
  serverOffsetMs: number;
  /** `performance.now()` when `status` last changed (anchors status 0/2 `.aniproj` clip). */
  statusStartedAt: number;
}

export interface CountdownTickEffects {
  /** Fired when a new countdown second `10..1` begins (`06_count_XX` + `fx_count_XX.ogg`). */
  countNumber?: number;
  /** Fired when fireworks start (either locally at `T=0` or on deduplicated `BeginEvent(4)`). */
  startFireworksSound?: string;
  /** Fired when fireworks stop on `EndEvent(4)` (or teardown). */
  stopFireworks?: boolean;
}

/**
 * Remaining whole seconds for one city on the 4-city billboard (clamped at 0).
 * Uses `Math.ceil` so the billboard digits and 10..1 countdown overlay stay in exact lockstep (`NaWorldTimerDisplay::update` 0x1e52904 [S]).
 */
export function cityRemainingSec(targetTimeSec: number, syncedServerNowSec: number, tzOffsetHours: number): number {
  return Math.max(0, Math.ceil(targetTimeSec - syncedServerNowSec - 3600 * (tzOffsetHours + 5)));
}

/** Formats remaining seconds into 2-digit `HH`, `MM`, `SS` strings (hours clamped to `00..99`). */
export function formatCountdownHMS(remainingSec: number): { hh: string; mm: string; ss: string } {
  const clamped = Math.max(0, Math.floor(remainingSec));
  const hours = Math.min(99, Math.floor(clamped / 3600));
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  return {
    hh: String(hours).padStart(2, '0'),
    mm: String(mins).padStart(2, '0'),
    ss: String(secs).padStart(2, '0'),
  };
}

/** Unix seconds of the 4 timezone midnights `[+9, +8, +7, -5]` derived from `targetTimeSec` (NY midnight). */
export function timezoneMidnightsSec(targetTimeSec: number): [number, number, number, number] {
  return [
    targetTimeSec - 3600 * (COUNTDOWN_TZ_OFFSETS[0] + 5),
    targetTimeSec - 3600 * (COUNTDOWN_TZ_OFFSETS[1] + 5),
    targetTimeSec - 3600 * (COUNTDOWN_TZ_OFFSETS[2] + 5),
    targetTimeSec - 3600 * (COUNTDOWN_TZ_OFFSETS[3] + 5),
  ];
}

/** Picks the upcoming timezone midnight closest to `syncedNowSec` (within 120s ahead), or null if none is pending. */
export function upcomingMidnightSec(targetTimeSec: number, syncedNowSec: number): number | null {
  let best: number | null = null;
  let bestDelta = Infinity;
  for (const mid of timezoneMidnightsSec(targetTimeSec)) {
    const delta = mid - syncedNowSec;
    if (delta > 0 && delta <= 120 && delta < bestDelta) {
      best = mid;
      bestDelta = delta;
    }
  }
  return best;
}

/** Max age past midnight at which a woken background tab may still auto-launch fireworks instead of just tearing down. */
const FIREWORK_AUTO_WINDOW_SEC = 12;

export class NewYearCountdownState {
  billboard: BillboardState | null = null;

  countdownActive = false;
  countdownStartedAt = 0;
  countdownSoundName = DEFAULT_NEWYEAR_SOUND;
  countdownTargetMidnightSec = 0;
  lastCountSecond = 11;
  countAnim: { num: number; startAt: number } | null = null;

  fireworksActive = false;
  fireworksStartedAt = 0;
  fireworksSoundName = DEFAULT_NEWYEAR_SOUND;

  /** Resets all billboard, countdown, and firework state (e.g. leaving/switching Square). */
  reset(): { hadFireworks: boolean } {
    const hadFireworks = this.fireworksActive;
    this.billboard = null;
    this.countdownActive = false;
    this.countdownStartedAt = 0;
    this.countdownSoundName = DEFAULT_NEWYEAR_SOUND;
    this.countdownTargetMidnightSec = 0;
    this.lastCountSecond = 11;
    this.countAnim = null;
    this.fireworksActive = false;
    this.fireworksStartedAt = 0;
    this.fireworksSoundName = DEFAULT_NEWYEAR_SOUND;
    return { hadFireworks };
  }

  /**
   * Processes NPC entries from `rc_room_enter_res` (field 2) or `rc_notify_npc_update` (msgid 44) in order.
   * Handles Cherry's back-to-back `[status=0, status=1]` resync quirk cleanly so the final state is `status=1`
   * with the fresh server clock offset.
   * The event may ride on any NPC (Cherry puts it on the race pole), so its own interior says nothing: the billboard
   * is always 122003358, as in the original [S] `QuestEvent_HappyNewYearCount::Init` 0x2263dec.
   */
  applyNpcs(npcs: readonly SquareNpc[], nowWallMs = Date.now(), nowPerfMs = performance.now()): boolean {
    let updated = false;
    for (const npc of npcs) {
      if (npc.tellusEventId !== TELLUS_EVENT_NEWYEAR_COUNT || npc.tellusEventValues.length < 4) continue;
      const [status, currentTimeSec, , targetTimeSec] = npc.tellusEventValues;
      const interiorId = NEWYEAR_BILLBOARD_INTERIOR_ID;
      const interiorCode = idToCode(interiorId);
      if (!interiorCode) continue;
      const prevStatus = this.billboard?.status;
      const statusStartedAt =
        this.billboard && prevStatus === status ? this.billboard.statusStartedAt : nowPerfMs;
      this.billboard = {
        interiorId,
        interiorCode,
        status,
        targetTimeSec,
        serverOffsetMs: currentTimeSec * 1000 - nowWallMs,
        statusStartedAt,
      };
      updated = true;
    }
    return updated;
  }

  /** Current server time in Unix seconds using the wall-clock offset (immune to `rAF` throttling). */
  syncedServerNowSec(nowWallMs = Date.now()): number {
    const offset = this.billboard?.serverOffsetMs ?? 0;
    return (nowWallMs + offset) / 1000;
  }

  /** Handles `rc_notify_begin_event` (37). Deduplicates `EventType = 4` if fireworks are already active. */
  beginEvent(
    eventType: number,
    soundName: string,
    nowWallMs = Date.now(),
    nowPerfMs = performance.now(),
  ): CountdownTickEffects {
    const sound = soundName || DEFAULT_NEWYEAR_SOUND;
    if (eventType === SQUARE_EVENT_COUNTDOWN) {
      if (!this.billboard) return {};
      const syncedNow = this.syncedServerNowSec(nowWallMs);
      const upcoming = upcomingMidnightSec(this.billboard.targetTimeSec, syncedNow);
      if (upcoming === null) {
        // Already at or past midnight — never enter a stuck countdown overlay.
        this.countdownActive = false;
        this.countAnim = null;
        return {};
      }
      if (!this.countdownActive || this.countdownTargetMidnightSec !== upcoming) {
        this.countdownActive = true;
        this.countdownStartedAt = nowPerfMs;
        this.countdownSoundName = sound;
        this.countdownTargetMidnightSec = upcoming;
        this.lastCountSecond = 11;
        this.countAnim = null;
      } else {
        this.countdownSoundName = sound;
      }
      return {};
    }

    if (eventType === SQUARE_EVENT_FIREWORK_NEWYEAR) {
      // Always tear down any countdown overlay when fireworks begin.
      this.countdownActive = false;
      this.countAnim = null;
      // Deduplicate: if local T=0 transition already started fireworks, do not restart them [S] 0x18bf950.
      if (this.fireworksActive) return {};
      this.fireworksActive = true;
      this.fireworksStartedAt = nowPerfMs;
      this.fireworksSoundName = sound;
      return { startFireworksSound: sound };
    }

    return {};
  }

  /** Handles `rc_notify_end_event` (38). Always clears matching overlays and signals BGM resume on fireworks end. */
  endEvent(eventType: number): CountdownTickEffects {
    if (eventType === SQUARE_EVENT_COUNTDOWN) {
      this.countdownActive = false;
      this.countAnim = null;
      return {};
    }
    if (eventType === SQUARE_EVENT_FIREWORK_NEWYEAR) {
      const wasActive = this.fireworksActive;
      this.fireworksActive = false;
      this.countdownActive = false;
      this.countAnim = null;
      return wasActive ? { stopFireworks: true } : {};
    }
    return {};
  }

  /**
   * Advances countdown timing using wall clock (`nowWallMs`) and monotonic animation clock (`nowPerfMs`).
   * Triggers `10..1` count ticks and locally transitions to fireworks at `T = 0` without ever leaving a stuck lock.
   */
  tick(nowWallMs = Date.now(), nowPerfMs = performance.now()): CountdownTickEffects {
    if (!this.countdownActive) return {};
    const syncedNow = this.syncedServerNowSec(nowWallMs);
    const deltaSec = this.countdownTargetMidnightSec - syncedNow;
    const remaining = Math.ceil(deltaSec);

    if (remaining <= 0) {
      // Reached (or passed) midnight: tear down countdown immediately.
      const sound = this.countdownSoundName || DEFAULT_NEWYEAR_SOUND;
      this.countdownActive = false;
      this.countAnim = null;
      // Only auto-start fireworks if we are within the active firework window and not already playing.
      if (!this.fireworksActive && -deltaSec < FIREWORK_AUTO_WINDOW_SEC) {
        this.fireworksActive = true;
        this.fireworksStartedAt = nowPerfMs;
        this.fireworksSoundName = sound;
        return { startFireworksSound: sound };
      }
      return {};
    }

    if (remaining <= 10 && remaining < this.lastCountSecond) {
      this.lastCountSecond = remaining;
      this.countAnim = { num: remaining, startAt: nowPerfMs };
      return { countNumber: remaining };
    }

    return {};
  }
}
