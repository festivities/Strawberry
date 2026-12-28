import { itemAssetBasePath } from '../avatar/itemcode';
import { soundEngine } from '../audio/soundEngine';
import { WALK_SPEED, dir4, type Dir4, type WorldPoint } from './iso';
import type { IsoActor } from './isoView';
import { PetBrain, type PetBody } from './petBrain';
import { petBox, type PetSprites } from './pets';

/** A pet as a scene is told of it. */
export interface PetLook {
  id: string;
  owner: string;
  code: string;
  riding?: boolean;
  /** The server lets its owner ride it. */
  rideable?: boolean;
  /** Where it is; else beside its owner. */
  at?: WorldPoint | null;
  /** It lives here, whether its owner is in or not. */
  home?: boolean;
  /** Its owner's game moves it and tells us, as in a Room Party. */
  led?: boolean;
}

interface Pet extends WorldPoint, PetLook {
  dir: Dir4;
  riding: boolean;
  route: WorldPoint[];
  /** World px a second. */
  speed: number;
  clip: string;
  start: number;
  /** Rounds the clip plays before the tree goes on. */
  loops: number;
  /** Where its owner stood when it set off after them. */
  aim: WorldPoint | null;
  props: PetBody['props'];
  brain: PetBrain | null;
}

/** What the pets need of their scene. */
export interface PetScene {
  /** `SbActor::SetSpeedRate`: 1.4 in Squares and Circle rooms, 1 elsewhere. */
  rate: number;
  actor: (aid: string) => IsoActor | undefined;
  isMe: (aid: string) => boolean;
  /** Straight segments from one place to another; none if there is no way. */
  way: (from: WorldPoint, to: WorldPoint) => WorldPoint[];
  freeSpot: () => WorldPoint;
  /** One of the player's own pets starts a segment or a clip. */
  went?: (pet: { id: string; dir: Dir4 } & WorldPoint, to: WorldPoint, speed: number, clip: number) => void;
  posed?: (pet: { id: string; dir: Dir4 }, clip: number) => void;
}

/** What an owner's clip is to a pet [S] `PtPet::MakeOwnerActionList` 0x2c675e4. */
const OWNER_DOES: Readonly<Record<string, string>> = {
  heart_get: 'happy', lie: 'sleep', lie_idle: 'sleep', work_water: 'waterflowers', highfive: 'highfive', shower: 'shower', shower_idle: 'shower',
};
export const ownerDoes = (clip: string): string =>
  OWNER_DOES[clip] ?? (/^(sit_(chair|field)|fish_|(event_)?attraction_0)/.test(clip) ? 'sit' : 'idle');
/** These it answers at once; the others it finds when it is done with what it does [S] 0x2b150b0. */
const AT_ONCE = new Set(['happy', 'highfive', 'waterflowers']);

/** Where a pet looks for its owner: one who sits, two tiles before the chair. `[I]` the spot [S] `_RefreshStatus` 0x2c64f84. */
function placeOf(owner: IsoActor): WorldPoint {
  if (!owner.seat) return owner;
  const right = owner.dir <= 1 ? 1 : -1;
  const back = owner.dir === 1 || owner.dir === 2 ? 1 : -1;
  return { px: owner.px + 80 * right, py: owner.py + 40 * back + 40 }; // it stops 40 px nearer than this
}

/** Two players' pets may have the same number. */
const keyOf = (owner: string, id: string): string => `${owner}/${id}`;

/** The pets of a scene: each runs the behaviour tree that comes with its art. */
export class PetPack {
  private readonly pets = new Map<string, Pet>();
  private readonly art: PetSprites;
  private readonly scene: PetScene;
  private readonly cdnFile: (url: string) => Promise<ArrayBuffer>;
  private now = 0;

  constructor(art: PetSprites, scene: PetScene, file: (url: string) => Promise<ArrayBuffer>) {
    this.art = art;
    this.scene = scene;
    this.cdnFile = file;
  }

  put(look: PetLook): void {
    const old = this.pets.get(keyOf(look.owner, look.id));
    if (old?.code === look.code) {
      this.ride(look.owner, look.id, look.riding ?? false);
      old.rideable = look.rideable;
      return;
    }
    const at = look.at ?? this.scene.actor(look.owner) ?? this.scene.freeSpot();
    this.pets.set(keyOf(look.owner, look.id), {
      ...look, px: at.px, py: at.py, riding: look.riding ?? false, dir: 0, route: [], speed: 0, clip: 'idle', start: this.now, loops: 1, aim: null, brain: null,
      // As the scenes set them after `PtPet::_AddBlackboard` 0x2c62298.
      props: { clone: false, strokeaid: 0, recvheart: false, Touch: false, sleep: false, enter: false, enterend: true, leave: false, lock: false, level: 1, ownerattraction: false, ownerinterioritem: '', owneraction: 'idle', timestamp04: 0, timestamp05: 0 },
    });
  }

  /** Lets go of every pet `keep` does not hold on to. */
  only(keep: (pet: PetLook) => boolean): void {
    for (const pet of [...this.pets.values()]) if (!keep(pet)) this.drop(pet);
  }

  private drop(pet: Pet): void {
    if (pet.riding) this.stepOff(pet);
    this.pets.delete(keyOf(pet.owner, pet.id));
  }

  mount(aid: string): PetLook | undefined {
    for (const pet of this.pets.values()) if (pet.riding && pet.owner === aid) return pet;
    return undefined;
  }

  ride(owner: string, id: string, on: boolean): void {
    const pet = this.pets.get(keyOf(owner, id));
    if (!pet || pet.riding === on) return;
    pet.riding = on;
    pet.route = [];
    if (!on) {
      this.stepOff(pet);
      pet.brain?.reset();
    }
  }

  private stepOff(pet: Pet): void {
    const owner = this.scene.actor(pet.owner);
    if (owner) owner.speed = undefined;
  }

  /** A tap on it: it shows what it thinks of that. Gives the pet if its owner can get on or off. */
  touch({ owner, id }: PetLook): PetLook | null {
    const pet = this.pets.get(keyOf(owner, id));
    if (!pet) return null;
    if (!pet.riding) {
      pet.props.Touch = true;
      pet.brain?.wake();
    }
    return this.scene.isMe(pet.owner) && pet.rideable ? pet : null;
  }

  /** Petted or given a heart: it rejoices at once [S] `SetPetStrokeAction` 0x2114208, `SetPetHeartAction` 0x21145d8. */
  please(owner: string, id: string, heart: boolean): void {
    const pet = this.pets.get(keyOf(owner, id));
    if (!pet) return;
    if (heart) pet.props.recvheart = true;
    else pet.props.strokeaid = -1;
    pet.brain?.reset();
  }

  /** Where a pet is, and how tall. */
  find(owner: string, id: string): (WorldPoint & { tall: number }) | null {
    const pet = this.pets.get(keyOf(owner, id));
    return pet ? { px: pet.px, py: pet.py, tall: this.tall(pet) } : null;
  }

  /** Word from the owner's game. Clips go by their place in the skeleton's own list [S] `SbActor::GetAniIndexFromName` 0x2b1dac0. */
  led(owner: string, id: string, clip: number, move?: { to: WorldPoint; speed: number }, dir?: number): void {
    const pet = this.pets.get(keyOf(owner, id));
    if (!pet?.led || pet.riding) return;
    if (move) Object.assign(pet, { route: [move.to], speed: move.speed });
    else if (dir !== undefined) pet.dir = (dir & 3) as Dir4;
    this.show(pet, this.art.about(pet.code)?.clips[clip] ?? 'idle', 0);
  }

  private show(pet: Pet, clip: string, loops: number): void {
    Object.assign(pet, { clip, loops, start: this.now });
  }

  /** What the tree wants to play, if this pet's art has it; 12 pets have no `heart`. */
  private clipOf(pet: Pet, clip: string): string {
    const has = this.art.about(pet.code)?.clips;
    return !has || has.includes(clip) ? clip : clip === 'heart' ? 'happy' : 'idle';
  }

  private tell(pet: Pet, to?: WorldPoint): void {
    if (pet.led || !this.scene.isMe(pet.owner)) return;
    const clip = Math.max(0, this.art.about(pet.code)?.clips.indexOf(pet.clip) ?? 0);
    if (to) this.scene.went?.(pet, to, pet.speed, clip);
    else this.scene.posed?.(pet, clip);
  }

  private body(pet: Pet): PetBody {
    const { scene } = this;
    const gap = (a: WorldPoint, b: WorldPoint) => (a.px - b.px) ** 2 + (a.py - b.py) ** 2;
    return {
      props: pet.props,
      stand: (clip, loops) => {
        pet.route = [];
        this.show(pet, this.clipOf(pet, clip), loops);
        this.tell(pet);
      },
      stood: () => this.now - pet.start >= pet.loops * this.art.seconds(pet.code, pet.clip) * 1000,
      go: (clip, speed, by) => {
        let to: WorldPoint;
        if (by === 'owner') {
          const owner = scene.actor(pet.owner);
          if (!owner) return false;
          const { px, py } = placeOf(owner);
          pet.aim = { px, py };
          to = { px, py: py - 40 }; // it stops in front of them, nearer to the viewer
        } else to = { px: pet.px + by.dx, py: pet.py + by.dy };
        const route = scene.way(pet, to);
        if (route.length === 0) return false;
        pet.route = route;
        pet.speed = speed * scene.rate;
        const next = this.clipOf(pet, clip);
        if (next !== pet.clip) this.show(pet, next, 0);
        this.segment(pet);
        return true;
      },
      moving: () => pet.route.length > 0,
      ownerGap: () => {
        const owner = scene.actor(pet.owner);
        return owner ? gap(placeOf(owner), pet) : null;
      },
      ownerLeft: () => {
        const owner = scene.actor(pet.owner);
        return Boolean(owner && pet.aim && gap(placeOf(owner), pet.aim) > 25);
      },
      ownerWears: (code) => Boolean(scene.actor(pet.owner)?.appearance.items.some((i) => i.code === code)),
      sound: (id) => soundEngine.playClipSound(id),
      voice: (name) => void this.cdnFile(`${itemAssetBasePath(pet.code)}/${name}.ogg`).then((ogg) => soundEngine.playOgg(ogg), () => undefined),
    };
  }

  private segment(pet: Pet): void {
    const next = pet.route[0];
    pet.dir = dir4(next.px - pet.px, next.py - pet.py);
    this.tell(pet, next);
  }

  step(dt: number, now: number): void {
    this.now = now;
    for (const pet of this.pets.values()) {
      const owner = this.scene.actor(pet.owner);
      if (!owner && !pet.home) {
        this.pets.delete(keyOf(pet.owner, pet.id));
        continue;
      }
      const art = this.art.about(pet.code);
      if (!art) continue;
      if (pet.riding && owner) {
        Object.assign(pet, { px: owner.px, py: owner.py, dir: owner.dir });
        owner.speed ??= WALK_SPEED * art.pace;
        const does = ownerDoes(owner.action?.clip ?? '');
        const clip = this.clipOf(pet, owner.route.length > 0 ? 'walk' : AT_ONCE.has(does) ? 'happy_ride' : 'idle');
        if (clip !== pet.clip) this.show(pet, clip, 0);
        continue;
      }
      this.move(pet, dt);
      if (pet.led) continue;
      const brain = (pet.brain ??= new PetBrain(art.brain, this.body(pet)));
      if (owner) {
        const clip = owner.pose?.clip ?? owner.action?.clip ?? '';
        const does = owner.route.length > 0 ? 'walk' : ownerDoes(clip);
        const news = does !== pet.props.owneraction;
        Object.assign(pet.props, { owneraction: does, ownerattraction: /^attraction_/.test(clip), ownerinterioritem: owner.seat?.on.code ?? '' });
        if (news && AT_ONCE.has(does)) brain.wake();
      }
      brain.step(dt);
    }
  }

  private move(pet: Pet, dt: number): void {
    let left = pet.speed * dt;
    while (pet.route.length > 0) {
      const next = pet.route[0];
      const [dx, dy] = [next.px - pet.px, next.py - pet.py];
      const far = Math.hypot(dx, dy);
      if (far > left) {
        pet.dir = dir4(dx, dy);
        pet.px += (dx / far) * left;
        pet.py += (dy / far) * left;
        return;
      }
      left -= far;
      Object.assign(pet, next);
      pet.route.shift();
      // At the end it keeps its clip until the tree looks again, or its owner's game says more [S] `MoveStop` 0x2c60f00.
      if (pet.route.length > 0) this.segment(pet);
    }
  }

  /** Those that go on their own feet. */
  *loose(): Generator<Pet> {
    for (const pet of this.pets.values()) if (!pet.riding) yield pet;
  }

  tall(look: PetLook): number {
    return this.box(look).tall;
  }

  box(look: PetLook): { wide: number; tall: number } {
    return this.art.about(look.code) ?? petBox('');
  }

  /** At the canvas origin, scaled to world px. */
  draw(ctx: CanvasRenderingContext2D, look: PetLook, rider?: (x: number, y: number) => void): void {
    const pet = this.pets.get(keyOf(look.owner, look.id));
    if (!pet) return;
    // Its art looks left, from the front and from behind [S] `PtPetAnimation::SetDir4` 0x2c5fc68.
    this.art.draw(ctx, pet.code, pet.clip, pet.dir === 1 || pet.dir === 2, pet.dir <= 1, Math.max(0, this.now - pet.start) / 1000, rider);
  }
}
