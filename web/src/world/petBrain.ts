/**
 * What a pet does on its own: the behaviour tree in the `behavior.xml` (JSON, whatever its name says) that lies beside
 * its art, run the way the original runs it [S] `BehaviorTree::*::Execute` 0x2b01eb0-0x2b0b3cc and
 * `SbBTFileStream_Json` 0x2b0b3e0-0x2b10bf4.
 */
export interface BrainNode {
  type: string;
  node?: BrainNode[];
  ratio?: number;
  property?: string;
  value?: string | number | boolean;
  /** How `value` compares with the property. */
  expr?: number;
  compare?: number;
  condition?: boolean;
  aniname?: string;
  repeat?: number;
  repeatmin?: number;
  speed?: number;
  distance?: number;
  distancemin?: number;
  sndindex?: number;
  sndname?: string;
}

/** The pet as its tree sees it. World px; `y` grows away from the viewer. */
export interface PetBody {
  readonly props: Record<string, string | number | boolean>;
  /** Starts a clip that ends after `loops` rounds. */
  stand(clip: string, loops: number): void;
  /** That clip has ended. */
  stood(): boolean;
  /** Sets off; false when there is no way. */
  go(clip: string, speed: number, by: { dx: number; dy: number } | 'owner'): boolean;
  moving(): boolean;
  /** Squared distance to the owner, or null without one. */
  ownerGap(): number | null;
  /** The owner has left the place the pet set off for. */
  ownerLeft(): boolean;
  ownerWears(code: string): boolean;
  sound(id: number): void;
  voice(name: string): void;
}

const DONE = 0;
const FAILED = 1;
const BUSY = 2;
type Status = typeof DONE | typeof FAILED | typeof BUSY;

interface Step {
  /** Forgets how far it got. */
  init: () => void;
  run: (dt: number) => Status;
}

/** `expr` as the binary's switch has it: the case names the comparison that fails. */
function holds(expr: number | undefined, value: number, prop: number): boolean {
  switch (expr) {
    case 0:
      return value > prop;
    case 1:
      return value < prop;
    case 2:
      return value >= prop;
    case 3:
      return value <= prop;
    case 4:
      return value === prop;
    case 5:
      return value !== prop;
    default:
      return false;
  }
}

const once = (run: () => boolean | void): Step => ({ init: () => undefined, run: () => (run() === false ? FAILED : DONE) });
const signed = (min: number, max: number): number => (Math.random() < 0.5 ? -1 : 1) * (min + Math.floor(Math.random() * (max - min + 1)));

function build(n: BrainNode, pet: PetBody): Step {
  const kids = (n.node ?? []).map((k) => build(k, pet));
  const initKids = () => kids.forEach((k) => k.init());
  const name = n.property ?? '';
  const clip = n.aniname && n.aniname !== 'none' ? n.aniname : 'idle';

  /** Children in turn until one answers something else than `goOn`. */
  const inTurn = (goOn: Status): Step => {
    let at = -1;
    return {
      init: () => {
        at = -1;
        initKids();
      },
      run: (dt) => {
        if (at < 0) {
          initKids();
          at = 0;
        }
        for (; at < kids.length; at++) {
          const r = kids[at].run(dt);
          if (r === goOn) continue;
          if (r !== BUSY) at = -1;
          return r;
        }
        at = -1;
        return goOn;
      },
    };
  };

  switch (n.type) {
    case 'sequence':
      return inTurn(DONE);
    case 'selector':
      return inTurn(FAILED);
    case 'selector_random':
    case 'selector_cacherandom': {
      const weights = (n.node ?? []).map((k) => k.ratio ?? 1);
      let at = -1;
      let last = -1;
      return {
        init: () => {
          at = -1;
          initKids();
        },
        run: (dt) => {
          let now = at;
          if (now < 0) {
            let roll = Math.random() * weights.reduce((a, b) => a + b, 0);
            now = weights.findIndex((w) => (roll -= w) <= 0);
            if (now < 0) return FAILED;
            // Not the same twice running: the next one takes its place.
            if (now === last) now = (now + 1) % kids.length;
          }
          const r = kids[now].run(dt);
          if (r === DONE) last = at;
          at = r === BUSY ? now : -1;
          return r;
        },
      };
    }
    case 'repeatnode': {
      let rounds = 0;
      const init = () => {
        rounds = 0;
        initKids();
      };
      return {
        init,
        run: (dt) => {
          const r = kids[0]?.run(dt) ?? DONE;
          if (!kids[0] || r !== DONE) return r;
          if (n.repeat && ++rounds < n.repeat) return BUSY;
          init();
          return n.repeat ? DONE : BUSY;
        },
      };
    }
    case 'successor':
      return once(() => undefined);
    case 'condition_bool':
      return once(() => name in pet.props && Boolean(pet.props[name]) === Boolean(n.value));
    case 'condition_int':
    case 'condition_int64':
      return once(() => name in pet.props && holds(n.expr, Number(n.value), Number(pet.props[name])));
    case 'condition_string':
      return once(() => name in pet.props && (n.expr === 4) === (pet.props[name] === n.value));
    case 'condition_findobject':
      return once(() => (name === 'ownerinterioritem' ? pet.props[name] === n.value : name === 'owneritem' && pet.ownerWears(String(n.value))) === (n.condition ?? true));
    case 'condition_timestamp':
      return once(() => holds(n.compare, Number(n.value), Date.now() / 1000 - Number(pet.props[name] ?? 0)));
    case 'action_timestamp':
      return once(() => void (pet.props[name] = Date.now() / 1000));
    case 'action_setprop':
      return once(() => void (pet.props[name] = n.value ?? false));
    case 'action_sound':
      return once(() => void ((n.sndindex ?? -1) >= 0 && pet.sound(n.sndindex!)));
    case 'action_sound_str':
      return once(() => void (n.sndname && pet.voice(n.sndname)));
    case 'action_stand': {
      let going = false;
      return {
        init: () => void (going = false),
        run: () => {
          if (going) {
            if (!pet.stood()) return BUSY;
            going = false;
            return DONE;
          }
          const [most, least] = [n.repeat ?? 1, n.repeatmin ?? 0];
          pet.stand(clip, most > least && least > 0 ? least + Math.floor(Math.random() * (most - least + 1)) : most);
          going = true;
          return BUSY;
        },
      };
    }
    case 'action_move': {
      let going = false;
      return {
        init: () => void (going = false),
        run: () => {
          if (!going) {
            const by = () => signed(n.distancemin ?? 0, n.distance ?? 0);
            going = pet.go(clip, n.speed ?? 0, { dx: by(), dy: by() });
          } else if (!pet.moving()) going = false;
          return going ? BUSY : DONE;
        },
      };
    }
    case 'action_follow': {
      const far = (n.distance ?? 0) ** 2 + 400;
      let going = false;
      let look = 0;
      return {
        init: () => void (going = false),
        run: (dt) => {
          if (!going) {
            const gap = pet.ownerGap();
            if (gap === null || gap <= far) return FAILED;
            // Without a way there the original's pet would stand there for good.
            if (!pet.go(clip, n.speed ?? 0, 'owner')) return FAILED;
            going = true;
            look = 1;
            return BUSY;
          }
          // Once a second it looks where the owner is now.
          look -= dt;
          if (look > 0) return BUSY;
          look = 1;
          if (pet.ownerLeft()) pet.go(clip, n.speed ?? 0, 'owner');
          else if (!pet.moving()) going = false;
          return going ? BUSY : DONE;
        },
      };
    }
    default:
      return once(() => false);
  }
}

/** For a pet whose art brings no tree: goes after its owner, else rests. */
const PLAIN: BrainNode = {
  type: 'selector',
  node: [
    { type: 'action_follow', aniname: 'run', speed: 50, distance: 40 },
    { type: 'action_stand', aniname: 'idle', repeat: 1 },
  ],
};

export function parseBrain(text: string): BrainNode | null {
  try {
    const root = (JSON.parse(text.replace(/^\ufeff/, '')) as { behaviourtree?: BrainNode }).behaviourtree;
    return typeof root?.type === 'string' ? root : null;
  } catch {
    return null;
  }
}

export class PetBrain {
  private readonly root: Step;
  private readonly pet: PetBody;

  constructor(tree: BrainNode | null, pet: PetBody) {
    this.pet = pet;
    this.root = build(tree ?? PLAIN, pet);
  }

  step(dt: number): void {
    this.root.run(dt);
  }

  /** Something happened that it answers at once, unless it is `lock`ed [S] `GenerateEnvironmentalChageEvent` 0x2b150b0. */
  wake(): void {
    if (this.pet.props.lock) return;
    this.reset();
  }

  reset(): void {
    this.root.init();
    this.root.run(0);
  }
}
