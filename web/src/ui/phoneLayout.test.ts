import { afterEach, describe, expect, it, vi } from 'vitest';
import { gachaCost, gardenButtons, type GachaRow } from '../net/gameApi';
import { REL_BLOCKED, REL_FRIENDS, REL_RECEIVED, REL_SENT } from '../net/socialApi';
import { PHONE_QUERY, backButton } from './dom';
import { itemArtFallback } from './screens/shop';
import { ROTATIONS, formatBirthdayGmt9, formatProfileCount, planetIconName, profileBottomTabs, profileRefusal } from './profilePopup';

describe('1:1 phone layout helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses a single 600px phone breakpoint that leaves tablets untouched', () => {
    expect(PHONE_QUERY).toBe('(max-width: 600px)');
  });

  it('builds the original home_380_btn_back.png back button', () => {
    const html = backButton('test-back', 'Back', 'lp-phone-only');
    expect(html).toContain('id="test-back"');
    expect(html).toContain('home_380_btn_back.png');
    expect(html).toContain('lp-phone-only');
  });

  it('places home_icon buttons in right slots and avatarBirthday in left slots', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          result: {
            home_icon: [
              { iconSeq: 1, iconId: 'ev_1', iconName: 'Event', linkTypeCode: 'goSomewhere(subMoreEvent)', linkDetail: '' },
              { iconSeq: 2, iconId: 'ev_2', iconName: 'Two', linkTypeCode: 'x', linkDetail: '' },
              { iconSeq: 3, iconId: 'ev_3', iconName: 'One too many', linkTypeCode: 'x', linkDetail: '' },
            ],
            birthday_home: { displayYn: true },
          },
        }),
      }),
    );
    const buttons = await gardenButtons();
    expect(buttons).toHaveLength(3);
    expect(buttons[0]).toMatchObject({ icon: 'ev_1', side: 'right' });
    expect(buttons[1]).toMatchObject({ icon: 'ev_2', side: 'right' });
    expect(buttons[2]).toMatchObject({ icon: '80_home_l_birthday', linkType: 'avatarBirthday', side: 'left' });
  });

  it('formats Profile_popup_main birthday in GMT+9, capped counts, and planet element icons', () => {
    // 2019-09-01T15:00:00Z == 2019-09-02 00:00:00 GMT+9
    expect(formatBirthdayGmt9(Date.UTC(2019, 8, 1, 15, 0, 0))).toBe('2019.9.2');
    expect(formatBirthdayGmt9(0)).toBe('');
    expect(formatProfileCount(1234, 999999)).toBe('1,234');
    expect(formatProfileCount(1500000, 999999)).toBe('999,999+');
    expect(planetIconName(0)).toBe('profile_popup_ico_element_common_s');
    expect(planetIconName(1)).toBe('profile_popup_ico_element_blue_s');
    expect(planetIconName(2)).toBe('profile_popup_ico_element_yellow_s');
    expect(planetIconName(3)).toBe('profile_popup_ico_element_red_s');
  });

  it('builds 1:1 NaProfilePopup bottom tabs for own and other avatars', () => {
    const ownInGarden = profileBottomTabs({ friendStatus: -1, isBirthday: false }, { own: true, inTargetGarden: true });
    expect(ownInGarden.map((t) => t.label)).toEqual(['MY GARDEN', 'FRIENDS', 'DIARY', 'Style\nMagazine', 'SETTING']);
    expect(ownInGarden[0].disabled).toBe(true);
    expect(ownInGarden[0].icon).toBe('profile_popup_deco_visit_s_off');
    expect(ownInGarden.map((t) => t.icon).slice(1)).toEqual(['friends_s_on', 'diary_s', 'style_s_on', 'setting_s_on'].map((n) => `profile_popup_deco_${n}`));

    const ownAway = profileBottomTabs({ friendStatus: -1, isBirthday: false }, { own: true, inTargetGarden: false });
    expect(ownAway[0].disabled).toBe(false);

    const friendBday = profileBottomTabs({ friendStatus: REL_FRIENDS, isBirthday: true }, { own: false, inTargetGarden: false });
    expect(friendBday.map((t) => t.label)).toEqual(['VISIT', 'CHAT', 'DIARY', 'Style\nMagazine', 'GIFT']);
    expect(friendBday[4].icon).toBe('profile_popup_deco_gift_birthday_s');

    const received = profileBottomTabs({ friendStatus: REL_RECEIVED, isBirthday: false }, { own: false, inTargetGarden: false });
    expect(received.map((t) => t.label)).toEqual(['VISIT', 'ACCEPT', 'DIARY', 'Style\nMagazine', 'GIFT']);

    const sent = profileBottomTabs({ friendStatus: REL_SENT, isBirthday: false }, { own: false, inTargetGarden: false });
    expect(sent[1]).toMatchObject({ label: 'ADD', disabled: true, icon: 'profile_popup_deco_add_s_off' });

    const blocked = profileBottomTabs({ friendStatus: REL_BLOCKED, isBirthday: false }, { own: false, inTargetGarden: false });
    expect(blocked.map((t) => t.label)).toEqual(['VISIT', 'DIARY', 'Style\nMagazine']);
    expect(blocked[1].icon).toBe('profile_popup_deco_diary');
  });

  it('turns the avatar as AvActor::RotateAction does: right-front, right-back, left-back, left-front', () => {
    expect(ROTATIONS.map((r) => `${r.facingRight ? 'right' : 'left'}-${r.back ? 'back' : 'front'}`)).toEqual([
      'right-front',
      'right-back',
      'left-back',
      'left-front',
    ]);
  });

  it('charges the lowered gacha price while there is one', () => {
    const g = { price: 100, discountedPrice: 70, bundlePrice: 900, bundleDiscountedPrice: 900 } as GachaRow;
    expect(gachaCost(g, false)).toEqual({ price: 70, was: 100 });
    expect(gachaCost(g, true)).toEqual({ price: 900, was: 900 });
    expect(gachaCost({ ...g, discountedPrice: 0 }, false).price).toBe(100);
  });

  it('stops strangers at a friends-only profile, and requests where they are off', () => {
    const p = { name: 'Peach', friendStatus: -1, friendOnlyVisit: true, friendApplyYn: false };
    expect(profileRefusal('visit', p, false)).toContain('Peach only allows friends');
    expect(profileRefusal('diary', p, false)).toBe('This diary cannot be displayed.');
    expect(profileRefusal('add', p, false)).toContain('not accepting');
    expect(profileRefusal('gift', p, false)).toBe('');
    expect(profileRefusal('visit', { ...p, friendStatus: REL_FRIENDS }, false)).toBe('');
    expect(profileRefusal('diary', p, true)).toBe('');
  });

  it('chooses the right fallback sprite filename when dp.png is absent', () => {
    expect(itemArtFallback('RUWA00067')).toBe('wall_l_1.png');
    expect(itemArtFallback('RUTI000EW')).toBe('tile_1.png');
    expect(itemArtFallback('GUBP00001')).toBe('pattern_1.png');
    expect(itemArtFallback('RUCH0011X')).toBe('fl_l0_a00.png');
    expect(itemArtFallback('CUHA0003L')).toBe('0_0.png');
  });
});
