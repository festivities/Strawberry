import { describe, expect, it, vi } from 'vitest';
import {
  NEWYEAR_BILLBOARD_INTERIOR_ID,
  NPC_RIDE,
  TELLUS_EVENT_NEWYEAR_COUNT,
  decodeSquareNpcs,
} from '../net/fishing';
import { pbBytes, pbConcat, pbString, pbVarint } from '../net/proto';
import {
  DEFAULT_NEWYEAR_SOUND,
  SQUARE_ENTER_OK,
  SQUARE_EVENT_COUNTDOWN,
  SQUARE_EVENT_FIREWORK_NEWYEAR,
  SquareClient,
  buildSquareDataFrame,
  decodeSquareEnter,
  decodeSquareEventNotify,
  decodeThemeList,
} from '../net/squareWs';
import {
  COUNTDOWN_TZ_OFFSETS,
  NewYearCountdownState,
  cityRemainingSec,
  countClipName,
  countSoundName,
  formatCountdownHMS,
  timezoneMidnightsSec,
} from './countdown';
import { parseInteriorInfo } from './interior';
import { parseSectorObjects } from './mworldpack';

const RACE_POLE_INTERIOR_ID = 122003296;

/** The race pole's NPC with the countdown on it, as Cherry sends it (`squareCountdownNpc`). */
function encodeCountdownNpc(status: number, currentTime: number, targetTime: number): Uint8Array {
  const npc = pbConcat(
    pbVarint(1, 4),
    pbBytes(2, pbConcat(pbBytes(1, pbVarint(1, NPC_RIDE)), pbVarint(5, RACE_POLE_INTERIOR_ID))),
    pbVarint(10, 6840),
    pbVarint(11, 3080),
    pbVarint(25, TELLUS_EVENT_NEWYEAR_COUNT),
    pbVarint(26, status),
    pbVarint(26, currentTime),
    pbVarint(26, 0),
    pbVarint(26, targetTime),
  );
  return pbBytes(1, pbBytes(2, npc));
}

describe('LINE City New Year Countdown protocol & map stacking', () => {
  it('renders filtered rc_themelist_res dynamically (e.g., LINE City only)', () => {
    const city = pbConcat(
      pbVarint(1, 1),
      pbVarint(2, 1),
      pbString(7, 'animation/world_icon/square_thum_city.png'),
      pbVarint(8, 0),
      pbString(9, 'LINE City'),
      pbVarint(11, 1),
      pbVarint(14, 1),
      pbVarint(16, 18),
      pbString(17, 'LINE City'),
    );
    const themes = decodeThemeList(pbConcat(pbBytes(1, city), pbVarint(3, 0)));
    expect(themes).toHaveLength(1);
    expect(themes[0]).toMatchObject({ themeId: 1, listName: 'LINE City', visible: true, userCount: 18 });
  });

  it('decodes rc_room_enter_res (6) for map 1912269000 with the countdown on the race pole (fields 25/26)', () => {
    const nyMidnight = Math.floor(Date.UTC(2027, 0, 1, 5, 0, 0) / 1000);
    const nowSec = nyMidnight - 14 * 3600 - 30; // 30s before Tokyo midnight
    const enterBody = pbConcat(
      pbVarint(1, SQUARE_ENTER_OK),
      pbBytes(2, encodeCountdownNpc(1, nowSec, nyMidnight)),
      pbVarint(4, 1),
      pbVarint(5, 1),
      pbString(6, '1912269000'),
    );
    const info = decodeSquareEnter(enterBody);
    expect(info.result).toBe(SQUARE_ENTER_OK);
    expect(info.themeId).toBe(1);
    expect(info.mapFile).toBe('1912269000');
    expect(info.npcs).toHaveLength(1);
    expect(info.npcs[0]).toEqual({
      serial: 4,
      kind: NPC_RIDE,
      interiorId: RACE_POLE_INTERIOR_ID,
      px: 6840,
      py: 3080,
      event: 0,
      tellusEventId: TELLUS_EVENT_NEWYEAR_COUNT,
      tellusEventValues: [1, nowSec, 0, nyMidnight],
    });
  });

  it('decodes rc_notify_npc_update (44) back-to-back resync and rc_notify_{begin,end}_event (37/38) in SquareClient', () => {
    const nyMidnight = Math.floor(Date.UTC(2027, 0, 1, 5, 0, 0) / 1000);
    const nowSec = nyMidnight - 14 * 3600 - 15;
    const resyncBody = pbConcat(
      encodeCountdownNpc(0, nowSec, nyMidnight),
      encodeCountdownNpc(1, nowSec, nyMidnight),
    );
    const npcs = decodeSquareNpcs(resyncBody);
    expect(npcs).toHaveLength(2);
    expect(npcs[0].tellusEventValues[0]).toBe(0);
    expect(npcs[1].tellusEventValues[0]).toBe(1);

    expect(decodeSquareEventNotify(pbConcat(pbVarint(1, 9), pbString(2, 'fx_happynewyear.ogg')))).toEqual({
      eventType: 9,
      soundName: 'fx_happynewyear.ogg',
    });
    expect(decodeSquareEventNotify(pbVarint(1, 4))).toEqual({
      eventType: 4,
      soundName: DEFAULT_NEWYEAR_SOUND,
    });

    const onNpcUpdate = vi.fn();
    const onBeginEvent = vi.fn();
    const onEndEvent = vi.fn();
    const client = new SquareClient({
      onStatus: () => undefined,
      onThemeList: () => undefined,
      onEnterResult: () => undefined,
      onRelayRoster: () => undefined,
      onPlayerAdd: () => undefined,
      onPlayerRemove: () => undefined,
      onPlayerMove: () => undefined,
      onPlayerAction: () => undefined,
      onChat: () => undefined,
      onWhisper: () => undefined,
      onHighFiveTargets: () => undefined,
      onHighFiveAchieved: () => undefined,
      onPlayerList: () => undefined,
      onNpcUpdate,
      onBeginEvent,
      onEndEvent,
    });
    const sid = new Uint8Array(8);
    const dispatch = (msgid: number, body: Uint8Array) =>
      (client as unknown as { handleFrame(f: Uint8Array): void }).handleFrame(buildSquareDataFrame(sid, msgid, body));

    dispatch(44, resyncBody);
    dispatch(37, pbConcat(pbVarint(1, 9), pbString(2, 'fx_happynewyear.ogg')));
    dispatch(38, pbConcat(pbVarint(1, 4), pbString(2, 'fx_happynewyear.ogg')));

    expect(onNpcUpdate).toHaveBeenCalledTimes(1);
    expect(onNpcUpdate.mock.calls[0][0]).toHaveLength(2);
    expect(onBeginEvent).toHaveBeenCalledWith({ eventType: 9, soundName: 'fx_happynewyear.ogg' });
    expect(onEndEvent).toHaveBeenCalledWith({ eventType: 4, soundName: 'fx_happynewyear.ogg' });
  });

  it('parses stacked child objects (parentIdx) from .mworldpack sectors and supports height index 8 (700 px)', () => {
    // 417-byte sector header + 2 x 40-byte records: parent building (idx 439) and billboard child (idx 384)
    const buf = new Uint8Array(417 + 80);
    const view = new DataView(buf.buffer);
    view.setUint32(413, 2, true);
    const writeRec = (slot: number, idx: number, id: number, code: string, pid: number, pidx: number, tx: number, ty: number, dir: number) => {
      const o = 417 + slot * 40;
      view.setUint32(o, idx, true);
      view.setUint32(o + 4, id, true);
      view.setUint32(o + 8, code.length + 1, true);
      for (let i = 0; i < code.length; i++) buf[o + 12 + i] = code.charCodeAt(i);
      view.setUint32(o + 22, pid, true);
      view.setUint32(o + 26, pidx, true);
      view.setFloat32(o + 30, tx, true);
      view.setFloat32(o + 34, ty, true);
      buf[o + 38] = dir;
      buf[o + 39] = 1;
    };
    writeRec(0, 439, 120302020, 'RUTA001K4', 0, 0, 70, 91, 3);
    writeRec(1, 384, 122003358, 'RUGO002LA', 120302020, 439, 0, 1, 3);

    const objs = parseSectorObjects(buf);
    expect(objs).toEqual([
      { idx: 439, code: 'RUTA001K4', tx: 70, ty: 91, dir: 3 },
      { idx: 384, code: 'RUGO002LA', tx: 0, ty: 1, dir: 3, parentIdx: 439 },
    ]);

    // Hip-Hop building RUGO003XD (122005089) has tall=8, top=8 -> 700 world px [S] st_fHeight 0x3007840
    const hiphop = parseInteriorInfo('0;0;0;0;5;10;8;8;0;0;0;1;0;0;0;0;0;0;64;0;0;0;6;0;0;0;11;0;0;0;0;0;0;0;0;1;0;0;0;0;0;0;0;0;');
    expect(hiphop?.height).toBe(700);
    expect(hiphop?.top).toBe(700);
  });
});

describe('NewYearCountdownState lifecycle, clock sync, deduplication, and late join', () => {
  const nyMidnight = Math.floor(Date.UTC(2027, 0, 1, 5, 0, 0) / 1000);
  const [tokyoMid, taipeiMid, bangkokMid, nyMid] = timezoneMidnightsSec(nyMidnight);

  it('computes 4-city remaining seconds and 2-digit HH:MM:SS clamped at 00:00:00 and 99h', () => {
    expect(tokyoMid).toBe(Math.floor(Date.UTC(2026, 11, 31, 15, 0, 0) / 1000));
    expect(taipeiMid).toBe(Math.floor(Date.UTC(2026, 11, 31, 16, 0, 0) / 1000));
    expect(bangkokMid).toBe(Math.floor(Date.UTC(2026, 11, 31, 17, 0, 0) / 1000));
    expect(nyMid).toBe(nyMidnight);

    // 10 seconds after Tokyo midnight (+9 has passed -> 00:00:00; +8 is 59:50; +7 is 1:59:50; -5 is 13:59:50)
    const nowSec = tokyoMid + 10;
    const rows = COUNTDOWN_TZ_OFFSETS.map((tz) => formatCountdownHMS(cityRemainingSec(nyMidnight, nowSec, tz)));
    expect(rows).toEqual([
      { hh: '00', mm: '00', ss: '00' },
      { hh: '00', mm: '59', ss: '50' },
      { hh: '01', mm: '59', ss: '50' },
      { hh: '13', mm: '59', ss: '50' },
    ]);
    expect(formatCountdownHMS(150 * 3600 + 65)).toEqual({ hh: '99', mm: '01', ss: '05' });
    expect(countClipName(10)).toBe('06_count_10');
    expect(countClipName(1)).toBe('06_count_01');
    expect(countSoundName(10)).toBe('fx_count_10.ogg');
    expect(countSoundName(1)).toBe('fx_count_01.ogg');
  });

  it('puts the timers on billboard 122003358 though the event rides on the race pole', () => {
    const state = new NewYearCountdownState();
    const npcs = decodeSquareNpcs(encodeCountdownNpc(1, tokyoMid - 60, nyMidnight));
    expect(npcs[0].interiorId).toBe(RACE_POLE_INTERIOR_ID);
    expect(state.applyNpcs(npcs, (tokyoMid - 60) * 1000, 0)).toBe(true);
    expect(state.billboard).toMatchObject({ interiorId: NEWYEAR_BILLBOARD_INTERIOR_ID, interiorCode: 'RUGO002LA', status: 1 });

    // The same pole without the event (any other LINE City map) is no countdown.
    const plain = new NewYearCountdownState();
    expect(plain.applyNpcs([{ ...npcs[0], tellusEventId: 0, tellusEventValues: [] }])).toBe(false);
    expect(plain.billboard).toBeNull();
  });

  it('runs full T-15s -> 10..1 -> T=0 fireworks -> deduplicated BeginEvent(4) -> EndEvent -> status=2', () => {
    const state = new NewYearCountdownState();
    // Simulate local wall clock 2.5s ahead of server clock
    const localBiasMs = 2500;
    const wallAt = (serverSec: number) => serverSec * 1000 + localBiasMs;

    // Resync [status=0, status=1] at T-15s before Tokyo midnight
    const tMinus15 = tokyoMid - 15;
    const resyncNpcs = decodeSquareNpcs(
      pbConcat(encodeCountdownNpc(0, tMinus15, nyMidnight), encodeCountdownNpc(1, tMinus15, nyMidnight)),
    );
    expect(state.applyNpcs(resyncNpcs, wallAt(tMinus15), 1000)).toBe(true);
    expect(state.billboard?.status).toBe(1);
    expect(state.billboard?.interiorCode).toBe('RUGO002LA');
    expect(state.billboard?.serverOffsetMs).toBe(-localBiasMs);

    // BeginEvent(9) at T-15s
    expect(state.beginEvent(SQUARE_EVENT_COUNTDOWN, 'fx_happynewyear.ogg', wallAt(tMinus15), 1000)).toEqual({});
    expect(state.countdownActive).toBe(true);
    expect(state.countdownTargetMidnightSec).toBe(tokyoMid);

    // At T-12s: background overlay loops, no digit yet
    expect(state.tick(wallAt(tokyoMid - 12), 4000)).toEqual({});
    expect(state.countAnim).toBeNull();

    // T-10..T-1: each number fires exactly once
    const fired: number[] = [];
    for (let s = 10; s >= 1; s--) {
      const fx1 = state.tick(wallAt(tokyoMid - s + 0.1), 10_000 + (10 - s) * 1000);
      if (fx1.countNumber !== undefined) fired.push(fx1.countNumber);
      // Repeated frames within same second do not re-fire
      const fx2 = state.tick(wallAt(tokyoMid - s + 0.6), 10_500 + (10 - s) * 1000);
      expect(fx2).toEqual({});
    }
    expect(fired).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);

    // At T=0: locally transitions to fireworks and hides countdown
    const atZero = state.tick(wallAt(tokyoMid), 20_000);
    expect(atZero).toEqual({ startFireworksSound: 'fx_happynewyear.ogg' });
    expect(state.countdownActive).toBe(false);
    expect(state.fireworksActive).toBe(true);
    expect(state.fireworksStartedAt).toBe(20_000);

    // Duplicate server BeginEvent(4) arriving 100ms later is deduplicated (does NOT restart!)
    const dup = state.beginEvent(SQUARE_EVENT_FIREWORK_NEWYEAR, 'fx_happynewyear.ogg', wallAt(tokyoMid + 0.1), 20_100);
    expect(dup).toEqual({});
    expect(state.fireworksStartedAt).toBe(20_000);

    // T+12s: EndEvent(9) and EndEvent(4) tear down cleanly and signal BGM resume
    expect(state.endEvent(SQUARE_EVENT_COUNTDOWN)).toEqual({});
    expect(state.endEvent(SQUARE_EVENT_FIREWORK_NEWYEAR)).toEqual({ stopFireworks: true });
    expect(state.fireworksActive).toBe(false);
    // Repeated EndEvent(4) is a no-op
    expect(state.endEvent(SQUARE_EVENT_FIREWORK_NEWYEAR)).toEqual({});

    // After New York midnight + 12s: status=2 ("HAPPY NEW YEAR!")
    const postNy = decodeSquareNpcs(encodeCountdownNpc(2, nyMidnight + 12, nyMidnight));
    state.applyNpcs(postNy, wallAt(nyMidnight + 12), 50_000);
    expect(state.billboard?.status).toBe(2);
  });

  it('handles late-join mid-countdown (T-6.2s) without replaying skipped numbers', () => {
    const state = new NewYearCountdownState();
    const joinSec = taipeiMid - 6.2;
    state.applyNpcs(decodeSquareNpcs(encodeCountdownNpc(1, Math.floor(joinSec), nyMidnight)), joinSec * 1000, 500);
    state.beginEvent(SQUARE_EVENT_COUNTDOWN, 'fx_happynewyear.ogg', joinSec * 1000, 500);
    expect(state.countdownActive).toBe(true);
    expect(state.countdownTargetMidnightSec).toBe(taipeiMid);

    // First frame ticks straight to 7 (never replays 10, 9, 8)
    const first = state.tick(joinSec * 1000, 516);
    expect(first).toEqual({ countNumber: 7 });
    expect(state.countAnim).toEqual({ num: 7, startAt: 516 });
  });

  it('handles late-join mid-fireworks (T+3s) immediately on BeginEvent(4)', () => {
    const state = new NewYearCountdownState();
    const joinSec = bangkokMid + 3;
    state.applyNpcs(decodeSquareNpcs(encodeCountdownNpc(1, joinSec, nyMidnight)), joinSec * 1000, 100);

    const fx = state.beginEvent(SQUARE_EVENT_FIREWORK_NEWYEAR, 'fx_happynewyear.ogg', joinSec * 1000, 100);
    expect(fx).toEqual({ startFireworksSound: 'fx_happynewyear.ogg' });
    expect(state.countdownActive).toBe(false);
    expect(state.fireworksActive).toBe(true);

    expect(state.endEvent(SQUARE_EVENT_FIREWORK_NEWYEAR)).toEqual({ stopFireworks: true });
    expect(state.fireworksActive).toBe(false);
  });

  it('never drifts on background-tab throttle and never leaves a stuck countdown if midnight was missed', () => {
    const state = new NewYearCountdownState();
    const startSec = tokyoMid - 15;
    state.applyNpcs(decodeSquareNpcs(encodeCountdownNpc(1, startSec, nyMidnight)), startSec * 1000, 0);
    state.beginEvent(SQUARE_EVENT_COUNTDOWN, 'fx_happynewyear.ogg', startSec * 1000, 0);

    // Tab sleeps from T-15s to T-3.4s (zero rAF frames during sleep): wakes accurately at 4!
    expect(state.tick((tokyoMid - 3.4) * 1000, 11_600)).toEqual({ countNumber: 4 });
    expect(state.countdownActive).toBe(true);

    // Now tab sleeps past the entire firework window (wakes at T+20s): tears down cleanly with NO stuck overlay or stale fireworks!
    expect(state.tick((tokyoMid + 20) * 1000, 35_000)).toEqual({});
    expect(state.countdownActive).toBe(false);
    expect(state.fireworksActive).toBe(false);

    // BeginEvent(9) arriving after midnight never locks countdown either
    expect(state.beginEvent(SQUARE_EVENT_COUNTDOWN, 'fx_happynewyear.ogg', (tokyoMid + 1) * 1000, 36_000)).toEqual({});
    expect(state.countdownActive).toBe(false);
  });
});
