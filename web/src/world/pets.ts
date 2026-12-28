/**
 * Pets: DragonBones 2.3 `skeleton.xml` / `texture.xml` / `texture.png`. Bone transforms in these exports are global
 * (armature space, y down); a slot is its bone's keyframe times its display's own transform. The back view is the
 * armature `<name>_b`. Cross-checked against Cherry `internal/thumbs/dppet.go`.
 */
import { itemAssetBasePath } from '../avatar/itemcode';
import type { AssetCache } from '../net/cache';
import { resolveAssetUrl } from '../net/urls';
import { decodePng } from './interior';
import { parseBrain, type BrainNode } from './petBrain';

type Attrs = Record<string, string>;
interface Tag {
  name: string;
  attrs: Attrs;
  kids: Tag[];
}

interface Frame {
  start: number;
  dur: number;
  z: number;
  display: number;
  ease: number;
  alpha: number;
  /** x, y, skX, skY, scX, scY */
  t: number[];
}

interface Display {
  name: string;
  child: boolean;
  t: number[];
  px: number;
  py: number;
}

interface Armature {
  slots: Array<{ name: string; displays: Display[] }>;
  anims: Map<string, { dur: number; lines: Map<string, Frame[]> }>;
}

export interface PetSkeleton {
  first: string;
  armatures: Map<string, Armature>;
}

/** Enough XML for these machine-written files; `DOMParser` is missing in the unit tests. */
function parseXml(text: string): Tag {
  const root: Tag = { name: '', attrs: {}, kids: [] };
  const stack = [root];
  for (const m of text.matchAll(/<(\/?)([A-Za-z]+)([^<>]*?)(\/?)>/g)) {
    if (m[1]) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const attrs: Attrs = {};
    for (const a of m[3].matchAll(/([A-Za-z]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const tag = { name: m[2], attrs, kids: [] };
    stack[stack.length - 1].kids.push(tag);
    if (!m[4]) stack.push(tag);
  }
  return root;
}

const num = (s: string | undefined, def: number): number => {
  const n = Number.parseFloat(s ?? '');
  return Number.isFinite(n) ? n : def;
};
const kids = (t: Tag | undefined, name: string): Tag[] => t?.kids.filter((k) => k.name === name) ?? [];
const transform = (t: Tag | undefined): number[] => {
  const a = t?.attrs ?? {};
  return [num(a.x, 0), num(a.y, 0), num(a.skX, 0), num(a.skY, 0), num(a.scX, 1), num(a.scY, 1)];
};

export function parsePetSkeleton(text: string): PetSkeleton {
  const armatures = new Map<string, Armature>();
  let first = '';
  for (const arm of kids(parseXml(text).kids[0], 'armature')) {
    const name = arm.attrs.name ?? '';
    first ||= name;
    const slots = kids(kids(arm, 'skin')[0], 'slot').map((s) => ({
      name: s.attrs.name ?? '',
      displays: kids(s, 'display').map((d) => {
        const t = kids(d, 'transform')[0];
        return {
          name: d.attrs.name ?? '',
          child: d.attrs.type === 'armature',
          t: transform(t),
          px: num(t?.attrs.pX, 0),
          py: num(t?.attrs.pY, 0),
        };
      }),
    }));
    const anims: Armature['anims'] = new Map();
    for (const an of kids(arm, 'animation')) {
      const lines = new Map<string, Frame[]>();
      for (const line of kids(an, 'timeline')) {
        let start = 0;
        lines.set(
          line.attrs.name ?? '',
          kids(line, 'frame').map((f) => {
            const dur = num(f.attrs.duration, 1);
            start += dur;
            return {
              start: start - dur,
              dur,
              z: num(f.attrs.z, 0),
              display: num(f.attrs.displayIndex, 0),
              ease: num(f.attrs.tweenEasing, Number.NaN),
              alpha: Math.max(0, Math.min(1, num(kids(f, 'colorTransform')[0]?.attrs.aM, 100) / 100)),
              t: transform(kids(f, 'transform')[0]),
            };
          }),
        );
      }
      anims.set(an.attrs.name ?? '', { dur: Math.max(1, num(an.attrs.duration, 1)), lines });
    }
    armatures.set(name, { slots, anims });
  }
  return { first, armatures };
}

/** DragonBones 2.3 `getEaseValue`: positive eases out, negative eases in. */
function eased(v: number, ease: number): number {
  if (ease === 0) return v;
  const curve = ease > 0 ? 1 - (1 - v) ** 2 : v * v;
  return v + (curve - v) * Math.min(1, Math.abs(ease));
}

/** One slot's keyframes at `frame`; no tween easing means hold. */
export function samplePetLine(line: Frame[], frame: number): Frame | null {
  let i = line.length - 1;
  while (i > 0 && line[i].start > frame) i--;
  const a = line[i];
  const b = line[i + 1];
  if (!a || !b || Number.isNaN(a.ease)) return a ?? null;
  const v = eased(Math.min(1, (frame - a.start) / a.dur), a.ease);
  const t = a.t.map((from, k) => {
    let d = b.t[k] - from;
    if (k === 2 || k === 3) d = ((((d + 180) % 360) + 360) % 360) - 180; // the short way round
    return from + d * v;
  });
  return { ...a, t, alpha: a.alpha + (b.alpha - a.alpha) * v };
}

function apply(ctx: CanvasRenderingContext2D, [x, y, skX, skY, scX, scY]: number[]): void {
  const kx = (skX * Math.PI) / 180;
  const ky = (skY * Math.PI) / 180;
  ctx.transform(scX * Math.cos(ky), scX * Math.sin(ky), -scY * Math.sin(kx), scY * Math.cos(kx), x, y);
}

interface PetBundle {
  skeleton: PetSkeleton | null;
  rects: Map<string, [number, number, number, number]>;
  img: HTMLImageElement;
  brain: BrainNode | null;
  /** How much faster its rider gets on. */
  pace: number;
  /** Its box in world px. */
  wide: number;
  tall: number;
}

const FPS = 24;

/**
 * A pet's art stands at half its size [S] `PtPetAnimation::PtPetAnimation` 0x2c5fb94 (`setScale` 0.5). The rider hangs
 * in it at double size (`AvActor::RideOnPet` 0x29dc028), so keeps their own; only the seat is nearer.
 */
const PET_SCALE = 0.5;

/** `iteminfo`: left, right, top and bottom from the sixth value on [S] `PtPet::_OnItemDownComplete`. */
export function petBox(stats: string): { wide: number; tall: number } {
  const v = stats.split(';');
  return { wide: (num(v[6], 130) - num(v[5], -130)) * PET_SCALE, tall: (num(v[7], 130) - num(v[8], -25)) * PET_SCALE };
}

/** The number after the tree's file name and its flag; ordinary pets have none [S] `AvActor::ApplyRideOnSpeed` 0x29db400. */
export const ridePace = (stats: string): number => num(stats.split('behavior.xml;')[1]?.split(';')[1], 1) || 1;

export class PetSprites {
  private readonly bundles = new Map<string, PetBundle | null>();
  private readonly cache: AssetCache;
  private readonly cdnHost: () => string;

  constructor(cache: AssetCache, cdnHost: () => string) {
    this.cache = cache;
    this.cdnHost = cdnHost;
  }

  /**
   * Draws a pet standing at the canvas origin of `ctx` (already scaled; y down). `rider` is drawn in the `ride_pos`
   * slot, between the pet's far and near side.
   */
  draw(
    ctx: CanvasRenderingContext2D,
    code: string,
    anim: string,
    back: boolean,
    mirror: boolean,
    seconds: number,
    rider?: (x: number, y: number) => void,
  ): void {
    const bundle = this.get(code);
    if (!bundle) {
      rider?.(0, 0);
      return;
    }
    ctx.save();
    ctx.scale(mirror ? -PET_SCALE : PET_SCALE, PET_SCALE);
    const sk = bundle.skeleton;
    if (!sk) {
      ctx.drawImage(bundle.img, -138, -151); // only the shop picture exists: its own ground point
      ctx.restore();
      rider?.(0, 0);
      return;
    }
    const name = back && sk.armatures.has(`${sk.first}_b`) ? `${sk.first}_b` : sk.first;
    let seat = rider;
    this.drawArmature(ctx, bundle, name, anim, seconds, 0, (x, y) => {
      seat?.((mirror ? -x : x) * PET_SCALE, y * PET_SCALE);
      seat = undefined;
    });
    ctx.restore();
    seat?.(0, 0);
  }

  /** What is known of a pet once its art is here. */
  about(code: string): { clips: readonly string[]; brain: BrainNode | null; pace: number; wide: number; tall: number } | null {
    const b = this.get(code);
    return b && { clips: [...(b.skeleton?.armatures.get(b.skeleton.first)?.anims.keys() ?? [])], brain: b.brain, pace: b.pace, wide: b.wide, tall: b.tall };
  }

  /** Seconds one round of a clip takes. */
  seconds(code: string, clip: string): number {
    const sk = this.bundles.get(code)?.skeleton;
    return (sk?.armatures.get(sk.first)?.anims.get(clip)?.dur ?? FPS) / FPS;
  }

  private drawArmature(
    ctx: CanvasRenderingContext2D,
    bundle: PetBundle,
    name: string,
    animName: string,
    seconds: number,
    depth: number,
    seat: (x: number, y: number) => void,
  ): void {
    const arm = bundle.skeleton?.armatures.get(name);
    const anim = arm?.anims.get(animName) ?? arm?.anims.get('idle') ?? arm?.anims.values().next().value;
    if (!arm || !anim || depth > 8) return;
    const frame = (seconds * FPS) % anim.dur;
    const parts = arm.slots
      .map((slot) => ({ slot, f: samplePetLine(anim.lines.get(slot.name) ?? [], frame) }))
      .filter((p): p is { slot: (typeof arm.slots)[number]; f: Frame } => p.f !== null && p.f.alpha > 0)
      .sort((a, b) => a.f.z - b.f.z);
    for (const { slot, f } of parts) {
      if (slot.name === 'ride_pos') {
        const undo = ctx.getTransform();
        seat(f.t[0], f.t[1]);
        ctx.setTransform(undo);
        continue;
      }
      const d = slot.displays[f.display];
      if (!d || slot.name === 'ride_support') continue;
      ctx.save();
      ctx.globalAlpha *= f.alpha;
      apply(ctx, f.t);
      apply(ctx, d.t);
      const r = bundle.rects.get(d.name);
      if (d.child) this.drawArmature(ctx, bundle, d.name, animName, seconds, depth + 1, () => undefined);
      else if (r) ctx.drawImage(bundle.img, r[0], r[1], r[2], r[3], -d.px, -d.py, r[2], r[3]);
      ctx.restore();
    }
  }

  private get(code: string): PetBundle | null {
    const hit = this.bundles.get(code);
    if (hit !== undefined) return hit;
    this.bundles.set(code, null);
    void this.load(code).then((b) => this.bundles.set(code, b));
    return null;
  }

  private async load(code: string): Promise<PetBundle | null> {
    const base = itemAssetBasePath(code);
    if (!base) return null;
    const file = (name: string) => this.cache.fetchBuffer(resolveAssetUrl(`${base}/${name}`, this.cdnHost()));
    const xml = async (name: string) => new TextDecoder().decode(await file(name));
    try {
      const [skeleton, atlas, png, brain, stats] = await Promise.all([
        xml('skeleton.xml'),
        xml('texture.xml'),
        file('texture.png'),
        xml('behavior.xml').catch(() => ''),
        xml('1409_iteminfo.artsitem').catch(() => ''),
      ]);
      const rects: PetBundle['rects'] = new Map();
      for (const s of kids(parseXml(atlas).kids[0], 'SubTexture')) {
        const a = s.attrs;
        rects.set(a.name, [num(a.x, 0), num(a.y, 0), num(a.width, 0), num(a.height, 0)]);
      }
      return {
        skeleton: parsePetSkeleton(skeleton),
        rects,
        img: await decodePng(png),
        brain: parseBrain(brain),
        pace: ridePace(stats),
        ...petBox(stats),
      };
    } catch {
      try {
        return { skeleton: null, rects: new Map(), img: await decodePng(await file('dp.png')), brain: null, pace: 1, ...petBox('') };
      } catch {
        return null;
      }
    }
  }
}
