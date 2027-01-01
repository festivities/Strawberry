import type { TileCoord } from './iso';

/**
 * What someone does who is there without a player [S] `SbAINpc`, `SbAINpcEventBuffer` (0x2b11454-0x2b18fac):
 * the owner of a visited room or Garden, and the chief butler in one's own.
 */
export type NpcKind = 'room' | 'garden' | 'butler';

/** The parts of the scene they know how to use: which category of thing, and what they do there if it is no seat. */
interface Use {
  category: number;
  clip?: string;
}

type Idea = { do: 'stand'; clip: string; timed?: boolean } | { do: 'stroll' } | { do: 'use'; what: Use };

const STANDING: Idea[] = [
  { do: 'stand', clip: 'idle', timed: true },
  { do: 'stand', clip: 'away_sleep', timed: true },
  ...['away_stretching', 'away_joy', 'away_sneeze', 'away_dance_01', 'away_dance_02', 'away_dance_03', 'away_dance_04', 'away_dance_05'].map((clip) => ({ do: 'stand', clip }) as const),
  { do: 'stroll' },
  { do: 'stand', clip: 'away_situp' },
];
const use = (category: number, clip?: string): Idea => ({ do: 'use', what: { category, clip } });

/** What comes to their mind, all alike [S] 0x2b125b0; the butler's own actions are not sent by Cherry (`AddButler` 0x1fc465c). */
const IDEAS: Readonly<Record<NpcKind, readonly Idea[]>> = {
  room: [...STANDING, use(4), use(22, 'work_eat'), use(9), use(7)], // chair, food, bath, bed
  garden: [...STANDING, use(94, 'ai_absorb'), use(95, 'ai_mining'), use(85)], // tree, crystal, bench
  butler: [STANDING[0], { do: 'stroll' }, use(85)],
};

/** What the player does that they notice [S] `SbAINpc::GenerateEnvironmentalChageEvent` 0x2b18928, actions 0x3014978. */
export type Notice = 'arrive' | 'elsewhere' | 'come' | 'glad' | 'pet' | 'watch' | 'fish' | 'essence' | 'ore' | 'won' | 'lost' | 'clean' | 'water' | 'eat';

const REACTIONS: Readonly<Partial<Record<Notice, { clip: string; now?: boolean; cheer?: boolean }>>> = {
  glad: { clip: 'heart_get', now: true },
  pet: { clip: 'pet_pat' },
  watch: { clip: 'idle', cheer: true },
  essence: { clip: 'ai_fighting_1', cheer: true },
  ore: { clip: 'ai_fighting_2', cheer: true },
  fish: { clip: 'ai_fighting_3', cheer: true },
  won: { clip: 'congratu', now: true },
  lost: { clip: 'idle', now: true },
  clean: { clip: 'work_cleaning' },
  water: { clip: 'work_water' },
  eat: { clip: 'work_eat' },
};

/** Their body in the scene. */
export interface NpcBody<Thing> {
  /** Stands up and sets off; false when there is no way. */
  walk(to: TileCoord): boolean;
  walking(): boolean;
  /** Stands up, stops and plays a clip, again and again if `loop`; `idle` is just standing. `at` is what to look at. */
  play(clip: string, loop: boolean, at?: TileCoord): void;
  playing(): boolean;
  /** A thing of that category that is free, or null. */
  find(category: number): Thing | null;
  /** Walks to a thing and uses it on arrival; false when there is no way. */
  use(thing: Thing, clip?: string): boolean;
  /** Some place where they can stand. */
  somewhere(): TileCoord;
}

type Step<Thing> = { started?: boolean } & (
  | { do: 'walk'; to: TileCoord }
  | { do: 'use'; thing: Thing; clip?: string }
  | { do: 'stand'; clip: string; seconds: number; at?: TileCoord; loop?: boolean }
);

/** Milliseconds between two ideas [S] 0x1f47b6c, 0x2227384. */
const PAUSE = 3500;

export class NpcBrain<Thing> {
  private steps: Step<Thing>[] = [];
  /** The last three; none of them comes again at once [S] `InitializeHistoryLimit` 0x2b11724. */
  private past: Step<Thing>[] = [];
  /** Gone along with the player: no ideas of their own until the player walks off. */
  private along = false;
  private spent = 0;
  private doneAt = -Infinity;
  private readonly kind: NpcKind;
  private readonly body: NpcBody<Thing>;
  private readonly random: () => number;

  constructor(kind: NpcKind, body: NpcBody<Thing>, random: () => number = Math.random) {
    this.kind = kind;
    this.body = body;
    this.random = random;
  }

  step(dt: number, now: number): void {
    if (this.steps.length === 0) {
      if (now - this.doneAt <= PAUSE || this.along) return;
      this.think();
    }
    const [step] = this.steps;
    if (!step) return;
    if (!step.started) {
      step.started = true;
      this.begin(step);
    }
    this.spent += dt;
    if (!this.done(step)) return;
    this.steps.shift();
    if (IDEAS[this.kind].length >= 5) this.past = [...this.past.slice(-2), step];
    if (this.steps.length > 0) return;
    this.spent = 0;
    this.doneAt = now;
  }

  notice(what: Notice, at?: TileCoord): void {
    if (what === 'arrive') return this.push({ do: 'stand', clip: this.kind === 'room' ? 'welcome' : 'hello', seconds: 0 }, true);
    if (what === 'come' && at) {
      this.along = true;
      return this.push({ do: 'walk', to: at }, true);
    }
    if (what === 'elsewhere') {
      if (this.along) this.push({ do: 'stand', clip: 'idle', seconds: 0 }, true);
      this.along = false;
      return;
    }
    const r = REACTIONS[what];
    if (!r) return;
    if (what === 'glad') this.along = false;
    this.push({ do: 'stand', clip: r.clip, seconds: 0, at: r.cheer ? at : undefined, loop: r.cheer }, r.now);
  }

  private push(step: Step<Thing>, now = false): void {
    if (now) this.steps = [];
    this.steps.push(step);
  }

  private think(): void {
    const ideas = IDEAS[this.kind];
    const idea = ideas[Math.floor(this.random() * ideas.length)];
    let step: Step<Thing> = { do: 'stand', clip: 'idle', seconds: 0 };
    if (idea.do === 'stand') step = { do: 'stand', clip: idea.clip, seconds: idea.timed ? 1 + Math.floor(this.random() * 45) * 0.1 : 0 };
    else if (idea.do === 'stroll') step = { do: 'walk', to: this.body.somewhere() };
    else {
      const thing = this.body.find(idea.what.category);
      if (thing) step = { do: 'use', thing, clip: idea.what.clip };
    }
    const same = (a: Step<Thing>) => a.do === step.do && (a.do === 'walk' || (a.do === 'stand' ? a.clip === (step as typeof a).clip : a.thing === (step as typeof a).thing));
    if (this.past.some(same)) return; // another idea with the next frame
    this.push(step);
    if (step.do === 'walk') this.push({ do: 'stand', clip: 'idle', seconds: 0 });
  }

  private begin(step: Step<Thing>): void {
    if (step.do === 'walk') this.body.walk(step.to);
    else if (step.do === 'stand') this.body.play(step.clip, step.loop === true && step.clip !== 'idle', step.at);
    else if (!this.body.use(step.thing, step.clip)) this.body.play('idle', false);
  }

  private done(step: Step<Thing>): boolean {
    if (step.do !== 'stand') return !this.body.walking();
    return step.seconds > 0 ? this.spent > step.seconds : !this.body.playing();
  }
}
