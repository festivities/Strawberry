import { afterEach, describe, expect, it, vi } from 'vitest';
import { PetBrain, parseBrain, type BrainNode, type PetBody } from './petBrain';

afterEach(() => vi.restoreAllMocks());

/** A pet that writes down what it is told; `over` ends its clip or its way. */
function pet(props: PetBody['props'] = {}) {
  const log: string[] = [];
  const at = { over: false, gap: null as number | null, left: false };
  const body: PetBody = {
    props,
    stand: (clip, loops) => void log.push(`${clip}x${loops}`),
    stood: () => at.over,
    go: (clip, speed, by) => (log.push(`${clip}@${speed}${by === 'owner' ? '>owner' : `>${by.dx},${by.dy}`}`), true),
    moving: () => !at.over,
    ownerGap: () => at.gap,
    ownerLeft: () => at.left,
    ownerWears: (c) => c === 'HAT',
    sound: (id) => void log.push(`#${id}`),
    voice: (n) => void log.push(`"${n}"`),
  };
  return { body, log, at };
}
const stand = (aniname: string): BrainNode => ({ type: 'action_stand', aniname, repeat: 1 });

describe('pet behaviour tree', () => {
  it('reads the file with its byte order mark and refuses anything else', () => {
    expect(parseBrain('\ufeff{"version":1,"behaviourtree":{"type":"selector","node":[]}}')).toEqual({ type: 'selector', node: [] });
    expect(parseBrain('<xml/>')).toBeNull();
    expect(parseBrain('{}')).toBeNull();
  });

  it('is petted: locks, sounds, plays the clips in turn and unlocks', () => {
    const p = pet({ Touch: true, level: 1, lock: false });
    const brain = new PetBrain(
      {
        type: 'selector',
        node: [
          {
            type: 'sequence',
            node: [
              { type: 'condition_bool', property: 'Touch', value: true },
              { type: 'condition_int', property: 'level', value: 0, expr: 1 },
              { type: 'action_setprop', property: 'lock', value: true },
              { type: 'action_sound', sndindex: 215 },
              { type: 'action_sound', sndindex: -1 },
              stand('happy'),
              { type: 'action_setprop', property: 'lock', value: false },
              { type: 'action_setprop', property: 'Touch', value: false },
            ],
          },
          stand('idle'),
        ],
      },
      p.body,
    );
    brain.step(0.1);
    expect(p.log).toEqual(['#215', 'happyx1']);
    expect(p.body.props.lock).toBe(true);
    brain.wake(); // locked: nothing starts over
    expect(p.log).toHaveLength(2);
    p.at.over = true;
    brain.step(0.1);
    expect(p.body.props).toMatchObject({ lock: false, Touch: false });
    brain.step(0.1);
    expect(p.log.at(-1)).toBe('idlex1');
  });

  it('compares numbers as the binary does', () => {
    const passes = (expr: number, value: number, prop: number) => {
      const p = pet({ n: prop });
      new PetBrain({ type: 'sequence', node: [{ type: 'condition_int', property: 'n', value, expr }, stand('yes')] }, p.body).step(0);
      return p.log.length === 1;
    };
    expect([passes(0, 1, 0), passes(1, 0, 1), passes(1, 0, 0), passes(4, 0, 0), passes(5, 0, 0), passes(5, -1, 7)]).toEqual([true, true, false, true, false, true]);
  });

  it('follows from beyond the distance, looks again each second and stops when it is there', () => {
    const p = pet();
    const brain = new PetBrain({ type: 'selector', node: [{ type: 'action_follow', aniname: 'run', speed: 50, distance: 40 }, stand('idle')] }, p.body);
    p.at.gap = 2001; // 40 * 40 + 400
    brain.step(0.1);
    expect(p.log).toEqual(['run@50>owner']);
    p.at.left = true;
    brain.step(0.5);
    expect(p.log).toHaveLength(1);
    brain.step(0.6);
    expect(p.log).toHaveLength(2);
    Object.assign(p.at, { left: false, over: true, gap: 2000 });
    brain.step(1.1);
    brain.step(0.1);
    expect(p.log.at(-1)).toBe('idlex1');
  });

  it('strays between the least and the greatest distance, and never does the same twice running', () => {
    const p = pet();
    const brain = new PetBrain(
      { type: 'selector_cacherandom', node: [{ ...stand('a'), ratio: 100 }, { type: 'action_move', aniname: 'walk', speed: 50, distance: 70, distancemin: 40, ratio: 1 }] },
      p.body,
    );
    vi.spyOn(Math, 'random').mockReturnValue(0.3);
    brain.step(0.1);
    p.at.over = true;
    brain.step(0.1);
    brain.step(0.1);
    expect(p.log).toEqual(['ax1', 'walk@50>-49,-49']);
  });

  it('repeats until its condition fails, and knows what the owner wears', () => {
    const p = pet({ sleep: true });
    p.at.over = true;
    const brain = new PetBrain(
      {
        type: 'selector',
        node: [
          { type: 'repeatnode', repeat: 0, node: [{ type: 'sequence', node: [{ type: 'condition_bool', property: 'sleep', value: true }, stand('sleep')] }] },
          { type: 'sequence', node: [{ type: 'condition_findobject', property: 'owneritem', value: 'HAT', condition: true }, stand('proud')] },
        ],
      },
      p.body,
    );
    for (let i = 0; i < 4; i++) brain.step(0.1);
    expect(p.log).toEqual(['sleepx1', 'sleepx1']);
    p.body.props.sleep = false;
    brain.step(0.1);
    expect(p.log.at(-1)).toBe('proudx1');
  });
});
