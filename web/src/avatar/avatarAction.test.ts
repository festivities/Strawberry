import { describe, expect, it } from 'vitest';
import { ClipClock, actionStateForClip, findActionItem, resolveActionFile } from './avatarRenderer';

describe('custom avatar item action resolution', () => {
  it('maps idle, walk, and action_preview to actor state IDs and ignores ride paths', () => {
    expect(actionStateForClip('idle')).toBe(1);
    expect(actionStateForClip('walk')).toBe(2);
    expect(actionStateForClip('action_preview')).toBe(289);
    expect(actionStateForClip('/arts_pet_1/{rig}_ride_idle.avb')).toBe(0);
    expect(actionStateForClip('unknown_clip')).toBe(0);
  });

  it('picks the most recently equipped item matching the requested state (reverse history)', () => {
    const first = { id: 100, parsed: { actions: [1, 2, 289] } };
    const plain = { id: 200, parsed: { actions: [] } };
    const second = { id: 300, parsed: { actions: [1, 289] } };

    // Last equipped item with state 1 wins for idle & action_preview.
    expect(findActionItem([first, plain, second], 1)?.id).toBe(300);
    expect(findActionItem([first, plain, second], 289)?.id).toBe(300);
    // Earlier equipped item still wins for walk when the newer item has no walk override.
    expect(findActionItem([first, plain, second], 2)?.id).toBe(100);
    // Suppressed attraction/furniture states never resolve an action item.
    expect(findActionItem([{ id: 400, parsed: { actions: [85] } }], 85)).toBeNull();
  });

  it('resolves actionFiles case-insensitively and returns null for absent optional files', () => {
    const files = ['h_f_idle_action.avb', '225304416_392_3_Magicbox59.aniproj'];
    expect(resolveActionFile(files, 'h_f_idle_action.avb')).toBe('h_f_idle_action.avb');
    expect(resolveActionFile(files, '225304416_392_3_magicbox59.aniproj')).toBe('225304416_392_3_Magicbox59.aniproj');
    expect(resolveActionFile(files, 'h_f_idle_action.avc')).toBeNull();
    expect(resolveActionFile([], 'h_f_idle_action.avb')).toBe('h_f_idle_action.avb');
  });
});

describe('ClipClock', () => {
  it('restarts at now on clip transitions, async custom-action loads, and explicit triggers', () => {
    const clock = new ClipClock();
    // Explicit trigger while custom action assets are still loading
    expect(clock.sync('true|false|base:h_f_idle', 1000, 1000)).toBe(1000);
    expect(clock.sync('true|false|base:h_f_idle', 1150, 1000)).toBe(1000);
    // Custom action finishes loading asynchronously while explicitStart is unchanged => restarts from t = 0 at 1300
    expect(clock.sync('true|false|item:225303923:h_f_action_preview', 1300, 1000)).toBe(1300);
    expect(clock.sync('true|false|item:225303923:h_f_action_preview', 1900, 1000)).toBe(1300);
    // User taps the same action item again (new explicitStart) => restarts from t = 0
    expect(clock.sync('true|false|item:225303923:h_f_action_preview', 2500, 2500)).toBe(2500);
    // Reset clears prior key
    clock.reset();
    expect(clock.sync('true|false|item:225303923:h_f_action_preview', 4000)).toBe(4000);
  });
});
