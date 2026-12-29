import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LoginPopup } from '../../net/gameApi';
import type { ScreenHost } from './host';
import { filterUnseenPopups, popupDayKey, recordPopupShown, showPopups } from './menu';

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

const samplePopup = (overrides: Partial<LoginPopup> = {}): LoginPopup => ({
  popupNo: 9350,
  cookieTime: 1,
  linkType: 'openWithBrowser',
  linkData: 'https://discord.example.org/invite',
  linkColorCode: 1,
  imageUrl: 'cherry/popup/9350-a1b2c3d4.png',
  mainTitle: 'Join the Discord!',
  mainTitleColorCode: '#ffffff',
  subTitle: 'Help us improve the game!',
  caution: '',
  backgroundColorCode: '#ff5298',
  startYmdt: '0',
  endYmdt: '0',
  ...overrides,
});

describe('startup event popups (Event_Popup)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rolls popupDayKey over at 06:00 JST (21:00 UTC) matching Cherry AttendDayKey', () => {
    const before = Date.UTC(2026, 11, 29, 20, 59, 59);
    const after = Date.UTC(2026, 11, 29, 21, 0, 0);
    expect(popupDayKey(after)).toBe(popupDayKey(before) + 1);
  });

  it('gates popups per aid using native cookieTime hours and prunes inactive entries', () => {
    const store = memoryStorage();
    const t0 = Date.UTC(2026, 11, 29, 0, 0, 0);
    const row = samplePopup({ popupNo: 9350, cookieTime: 1 });

    // Logged out or pre-avatar accounts never get popups.
    expect(filterUnseenPopups([row], '', t0, store)).toEqual([]);
    expect(filterUnseenPopups([row], '0', t0, store)).toEqual([]);

    // First showing for aid 10 passes; after recording, suppressed for 1 hour.
    expect(filterUnseenPopups([row], '10', t0, store)).toHaveLength(1);
    recordPopupShown('10', 9350, [9350], t0, store);
    expect(filterUnseenPopups([row], '10', t0 + 30 * 60_000, store)).toEqual([]);

    // Another account on the same device still sees it.
    expect(filterUnseenPopups([row], '11', t0 + 30 * 60_000, store)).toHaveLength(1);

    // After cookieTime elapses, it becomes eligible again (Cherry's PopupDay still gates per game day).
    expect(filterUnseenPopups([row], '10', t0 + 3_600_001, store)).toHaveLength(1);

    // Inactive popupNos are pruned (CompareToDeleteVisibleData).
    recordPopupShown('10', 9351, [9350, 9351], t0, store);
    filterUnseenPopups([row], '10', t0 + 1000, store);
    expect(store.getItem('strawberry.popupSeen:10')).not.toContain('9351');

    // cookieTime 0 is not suppressed by the hour window.
    const zeroRow = samplePopup({ popupNo: 9352, cookieTime: 0 });
    recordPopupShown('10', 9352, [9352], t0, store);
    expect(filterUnseenPopups([zeroRow], '10', t0 + 1000, store)).toHaveLength(1);
  });

  it('never fetches or opens popups when logged out, pre-avatar, or disallowed mid-flight', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const hostOf = (aid: string) =>
      ({
        game: { aid: () => aid, brandName: () => 'LINE REPLAY', cdnHost: () => '' },
      }) as unknown as ScreenHost;

    // Logged out / pre-avatar / disallowed upfront: zero network requests.
    await showPopups(hostOf(''), () => true);
    await showPopups(hostOf('0'), () => true);
    await showPopups(hostOf('10'), () => false);
    expect(fetchMock).not.toHaveBeenCalled();

    // Disallowed mid-flight (e.g., kicked / signed out while /v4/popup/isExists was in flight):
    // must abort cleanly before touching document / opening a dialog.
    let allowed = true;
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/v4/popup/isExists') {
        return { ok: true, status: 200, json: async () => ({ result: true }) };
      }
      allowed = false; // signed out while /v4/popup/list was in flight
      return { ok: true, status: 200, json: async () => ({ result: [samplePopup()] }) };
    });

    await showPopups(hostOf('10'), () => allowed);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
