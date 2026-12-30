import { describe, expect, it } from 'vitest';
import {
  buildNotificationPayload,
  buildPrivacyPayload,
  formatAvatarBirthdayGmt9,
  formatDndTime,
  isEnterToSendEnabled,
  normalizeDndTime,
  setEnterToSendEnabled,
  syncNotiSwitchGroup,
} from './settings';

describe('1:1 Settings helpers', () => {
  it('formats avatar birthday in GMT+9 matching TimeByCountryYearMonthDateGMT9', () => {
    // 2026-11-20 15:30:00 UTC is 2026-11-21 00:30:00 GMT+9.
    const ms = Date.UTC(2026, 10, 20, 15, 30, 0);
    expect(formatAvatarBirthdayGmt9(ms)).toBe('Nov 21 2026(GMT+9)');
    expect(formatAvatarBirthdayGmt9(0)).toBe('-');
    expect(formatAvatarBirthdayGmt9(Number.NaN)).toBe('-');
  });

  it('formats and normalizes Do Not Disturb times', () => {
    expect(formatDndTime('2305')).toBe('23 : 05');
    expect(formatDndTime('09:30')).toBe('09 : 30');
    expect(normalizeDndTime('25:99')).toBe('2359');
    expect(normalizeDndTime('')).toBe('0000');
  });

  it('couples parent and child switches for App-off and App-on notifications', () => {
    const base: Record<string, boolean | string> = {
      pushNotiYn: true,
      messageNotiYn: true,
      newsNotiYn: false,
      onlineNotiYn: true,
      onlineMessageNotiYn: true,
    };

    // Turning master OFF turns every child OFF.
    const offAll = syncNotiSwitchGroup(base, 'pushNotiYn', false);
    expect(offAll.pushNotiYn).toBe(false);
    expect(offAll.messageNotiYn).toBe(false);
    expect(offAll.footstepNotiYn).toBe(false);

    // Turning master ON turns all children ON.
    const onAll = syncNotiSwitchGroup(offAll, 'pushNotiYn', true);
    expect(onAll.pushNotiYn).toBe(true);
    expect(onAll.messageNotiYn).toBe(true);
    expect(onAll.footstepNotiYn).toBe(true);

    // Turning the last enabled child OFF turns the master OFF automatically.
    const lastOff = syncNotiSwitchGroup(
      { pushNotiYn: true, messageNotiYn: true },
      'messageNotiYn',
      false,
    );
    expect(lastOff.pushNotiYn).toBe(false);

    // Same for App-on group.
    const onChild = syncNotiSwitchGroup({ onlineNotiYn: false }, 'onlineCircleNotiYn', true);
    expect(onChild.onlineNotiYn).toBe(true);
    expect(onChild.onlineCircleNotiYn).toBe(true);
  });

  it('builds complete native PUT payloads for notification and privacy settings', () => {
    const noti = buildNotificationPayload(
      { pushNotiYn: true, doNotDisturbYn: true, doNotDisturbStart: '22:00', doNotDisturbEnd: '07:30' },
      '10',
    );
    expect(noti.avatarId).toBe('10');
    expect(noti.pushNotiYn).toBe(true);
    expect(noti.onlineNotiYn).toBe(false);
    expect(noti.doNotDisturbYn).toBe(true);
    expect(noti.doNotDisturbStart).toBe('2200');
    expect(noti.doNotDisturbEnd).toBe('0730');
    expect(Object.keys(noti).length).toBe(25);

    const privacy = buildPrivacyPayload({ searchYn: true, myDiaryScrapYn: true });
    expect(privacy.searchYn).toBe(true);
    expect(privacy.myDiaryScrapYn).toBe(true);
    expect(privacy.friendApplyYn).toBe(false);
    expect(Object.keys(privacy).length).toBe(15);
  });

  it('persists Keyboard Select Done to send preference', () => {
    const map = new Map<string, string>();
    const store = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
    expect(isEnterToSendEnabled(store)).toBe(true);
    setEnterToSendEnabled(false, store);
    expect(isEnterToSendEnabled(store)).toBe(false);
    setEnterToSendEnabled(true, store);
    expect(isEnterToSendEnabled(store)).toBe(true);
  });
});
