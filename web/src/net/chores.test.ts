import { describe, expect, it } from 'vitest';
import { interiorIcon, parseInteriorInfo } from '../world/interior';
import { NpcBrain, type NpcBody } from '../world/npcBrain';
import { CHORES, choreResult, choresToShow } from './chores';

const done = (gems: string, count: string) => ({ id: 103, params: { quest_name: 'CLEAN', gem_reward: gems, quest_total_count: '20', quest_count: count } });

describe('chores', () => {
  it('shows what the server names, and nothing else', () => {
    const show = (item: string) => ({ id: 101, params: { item } });
    expect(choresToShow([show('CLEAN'), show('HEART'), show('EAT'), { id: 102, params: { item: 'WATER' } }])).toEqual(['CLEAN', 'EAT']);
  });

  it('reads what a chore paid, the last one of the day, and a refusal', () => {
    expect(choreResult([done('250', '3')])).toEqual({ gems: 250, count: 3, goal: 20, complete: 0 });
    expect(choreResult([done('250', '20'), { id: 109, params: { quest_name: 'CLEAN', gem_reward: '250' } }])?.complete).toBe(250);
    expect(choreResult([{ id: 102, params: { item: 'CLEAN' } }])).toBeNull();
    expect(choreResult([])).toBeNull();
  });

  it('takes only furniture the server pays for', () => {
    expect(CHORES.CLEAN.kinds.test('RUTA001K4')).toBe(true);
    expect(CHORES.CLEAN.kinds.test('RUWD00001')).toBe(false);
    expect(CHORES.WASH.kinds.test('RUTB00001')).toBe(true);
  });

  it('puts the button where the file says, else over the tallest picture', () => {
    const f = Array<number>(45).fill(0);
    Object.assign(f, { 1: 1, 4: 2, 5: 1, 35: 1, 40: 2, 42: 0, 43: 1 });
    const text = [...f.slice(0, 44), 3, 0, 12, 34, 5, 0, 4].join(';');
    const info = parseInteriorInfo(text)!;
    expect([info.use, info.hides, info.plays]).toEqual([1, true, [{ dir: 3, depth: 0, x: 12, y: 34, symbol: 'IA_5', times: 4 }]]);
    // Two tiles by one at (400, 400): its corner is (350, 360).
    expect(interiorIcon(info, 3, [90, 140], 400, 400)).toEqual({ px: 420, py: 500 });
    expect(interiorIcon(info, 0, [90], 400, 400)).toEqual({ px: 380, py: 450 });
    expect(interiorIcon({ ...info, icon: [0, 1, 2, 3].map((d) => ({ x: d, y: 7 })) }, 3, [90], 400, 400)).toEqual({ px: 353, py: 367 });
  });

  it('lets the owner of the room come along and do the same', () => {
    const did: string[] = [];
    let walking = false;
    const body: NpcBody<object> = {
      walk: () => ((walking = true), did.push('walk'), true),
      walking: () => walking,
      play: (clip) => void did.push(clip),
      playing: () => false,
      find: () => null,
      use: () => false,
      somewhere: () => ({ tx: 0, ty: 0 }),
    };
    const brain = new NpcBrain('room', body);
    brain.notice('come', { tx: 3, ty: 3 });
    brain.step(0.1, 0);
    brain.notice('water');
    walking = false;
    brain.step(0.1, 100);
    brain.step(0.1, 200);
    brain.notice('glad');
    brain.step(0.1, 300);
    expect(did).toEqual(['walk', 'work_water', 'heart_get']);
  });
});
