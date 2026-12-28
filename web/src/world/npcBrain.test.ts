import { describe, expect, it } from 'vitest';
import { NpcBrain, type NpcBody } from './npcBrain';

function someone(kind: 'room' | 'garden' | 'butler', rolls: number[]) {
  const did: string[] = [];
  let walking = false;
  let playing = false;
  const body: NpcBody<string> = {
    walk: (to) => (did.push(`walk ${to.tx},${to.ty}`), (walking = true)),
    walking: () => walking,
    play: (clip, loop) => (did.push(loop ? `${clip}...` : clip), (playing = clip !== 'idle')),
    playing: () => playing,
    find: (category) => (category === 4 ? 'chair' : null),
    use: (thing) => (did.push(`use ${thing}`), (walking = true)),
    somewhere: () => ({ tx: 3, ty: 9 }),
  };
  const brain = new NpcBrain(kind, body, () => rolls.shift() ?? 0);
  let now = 0;
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 10; i++) brain.step(0.1, (now += 100));
  };
  return { brain, did, run, rest: () => (walking = playing = false) };
}

describe('NpcBrain', () => {
  it('has an idea, ends it, and waits 3.5 s for the next one', () => {
    const { did, run, rest } = someone('room', [2.5 / 16, 10.5 / 16, 12.5 / 16]);
    run(1);
    expect(did).toEqual(['away_stretching']);
    rest();
    run(3);
    expect(did).toHaveLength(1);
    run(1);
    expect(did[1]).toBe('walk 3,9');
    rest();
    run(4);
    expect(did.slice(2)).toEqual(['idle', 'use chair']);
  });

  it('comes along, cheers, and is glad when the player wins', () => {
    const { brain, did, run, rest } = someone('garden', [2.5 / 15]);
    brain.notice('arrive');
    run(1);
    brain.notice('come', { tx: 5, ty: 5 });
    run(1);
    brain.notice('watch', { tx: 1, ty: 1 });
    brain.notice('ore', { tx: 1, ty: 1 });
    expect(did).toEqual(['hello', 'walk 5,5']); // walks first
    rest();
    run(20);
    expect(did.slice(2)).toEqual(['idle', 'ai_fighting_2...']); // for as long as it takes
    brain.notice('won');
    run(1);
    rest();
    run(20);
    expect(did.slice(4)).toEqual(['congratu']); // still with the player
    brain.notice('elsewhere');
    run(4);
    expect(did.slice(5)).toEqual(['idle', 'away_stretching']);
  });
});
