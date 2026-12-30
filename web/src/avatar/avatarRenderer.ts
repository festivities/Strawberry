/**
 * Live 60 FPS 1:1 clean-room Avatar Renderer (Cocos2d-x node tree + .avb skeletal playback).
 * Static-confirmed against libgame.so (`AvObject::CreateObject` 0x29b4478,
 * `AvSprite::AddChild` 0x29b2e7c, `AvActorManager::_OpenAVBFile` 0x299efdc)
 * and Cherry `internal/thumbs/avatar.go`.
 */

import { AssetCache } from '../net/cache';
import { resolveAssetUrl } from '../net/urls';
import { faceAt, parseAvcClip, type AvcClip } from './avc';
import { ANIMAL_CLIPS, EffectSet, paintPiece } from './effects';
import { parseAniprojXml, evaluateAniprojSymbol, type AnSymbol } from './aniproj';
import { parseArtsItem, type ArtsItemPart, type ParsedArtsItem } from './artsitem';
import { parseAvb, sampleAvbNode, type AvbFile } from './avb';
import {
  ACTION_CLIPS,
  applyTwoToneDyePixels,
  BASE_CLOTHES,
  dressSlotsTaken,
  getAnimalBodyColor,
  getHumanSkinColor,
  NODE_NAMES,
  NODE_Z,
  NODE_Z_BACK,
  TAG_EAR,
  TAG_HEAD,
  TAG_NONE_CHEST,
  TAG_NONE_HEAD,
  TAG_SPECIAL,
  type DyeTone,
  type RGB,
} from './colors';
import {
  CAT_ANIMAL_HEAD,
  CAT_BROW,
  CAT_EYE,
  CAT_HAIR,
  CAT_HEAD,
  CAT_MOUTH,
  CAT_NOSE,
  codeToId,
  itemAssetBasePath,
} from './itemcode';

export interface AvatarRenderItem {
  code: string;
  dyes?: DyeTone[];
}

export interface AvatarAppearance {
  animal: boolean;
  skin: number;
  items: AvatarRenderItem[];
  /** Defaults to true, the original's resting direction 0. */
  facingRight?: boolean;
  /** Seen from behind (walking away from the camera). */
  back?: boolean;
  /** Clip name (`idle`, `walk`, or any `ACTION_CLIPS` value). */
  animation?: string;
  /** Clock value at which a one-shot clip started. */
  animationStart?: number;
}

interface BodyRigAssets {
  base: AvbFile;
  idle: AvbFile;
  sprites: Map<number, HTMLImageElement>;
  shadow: HTMLImageElement | null;
}

interface LoadedItemBundle {
  code: string;
  id: number;
  parsed: ParsedArtsItem;
  partImages: Map<string, HTMLImageElement>;
  maskImages: Map<string, HTMLImageElement>;
  aniproj: Map<string, AnSymbol> | null;
  aniImages: Map<string, HTMLImageElement>;
}

interface AvMat {
  a: number;
  b: number;
  tx: number;
  c: number;
  d: number;
  ty: number;
}

interface AvTreeNode {
  img: CanvasImageSource | null;
  w: number;
  h: number;
  x: number;
  y: number;
  ax: number;
  ay: number;
  rot: number;
  sx: number;
  sy: number;
  flip: boolean;
  z: number;
  kids: Array<{ z: number; node: AvTreeNode }>;
  /** Draws an effect in place of a picture, y down from the node's origin. */
  paint?: (ctx: CanvasRenderingContext2D) => void;
}

function mulAvMat(m: AvMat, n: AvMat): AvMat {
  return {
    a: m.a * n.a + m.b * n.c,
    b: m.a * n.b + m.b * n.d,
    tx: m.a * n.tx + m.b * n.ty + m.tx,
    c: m.c * n.a + m.d * n.c,
    d: m.c * n.b + m.d * n.d,
    ty: m.c * n.tx + m.d * n.ty + m.ty,
  };
}

function nodeLocalMat(n: AvTreeNode): AvMat {
  const rad = (n.rot * Math.PI) / 180;
  const s = Math.sin(rad);
  const c = Math.cos(rad);
  const fx = (n.flip ? -1 : 1) * n.sx;
  const fy = n.sy;
  return mulAvMat(
    mulAvMat(
      mulAvMat({ a: 1, b: 0, tx: n.x, c: 0, d: 1, ty: n.y }, { a: c, b: s, tx: 0, c: -s, d: c, ty: 0 }),
      { a: fx, b: 0, tx: 0, c: 0, d: fy, ty: 0 },
    ),
    { a: 1, b: 0, tx: -n.ax * n.w, c: 0, d: 1, ty: -n.ay * n.h },
  );
}

function addChildAt(parent: AvTreeNode, child: AvTreeNode, z: number): void {
  parent.kids.push({ z, node: child });
}

// AvSprite::AddChild (0x29b2e7c)
function addChildAv(parent: AvTreeNode, child: AvTreeNode, z: number): void {
  const adj = parent.z >= z ? z - 255 : z;
  parent.kids.push({ z: adj, node: child });
}

/** States where custom item actions are suppressed (`AvAvatar::IsActionChangeAbleState` 0x29ac74c). */
const NON_ACTION_STATES = new Set([85, 239, 262, 376, 468, 432, 399]);

const CLIP_TO_STATE = new Map<string, number>([
  ['idle', 1],
  ['walk', 2],
  ['action_preview', 289],
  ...Object.entries(ACTION_CLIPS).map(([id, name]) => [name, Number(id)] as const),
]);

/** Maps a clip name (`idle`, `walk`, `action_preview`, or `ACTION_CLIPS`) to its actor state ID, or 0. */
export function actionStateForClip(clipName: string): number {
  const state = CLIP_TO_STATE.get(clipName) ?? 0;
  return state > 0 && !NON_ACTION_STATES.has(state) ? state : 0;
}

/**
 * Picks the active custom-action item for `stateId` using reverse equip-history precedence:
 * the most recently equipped item supporting `stateId` wins (`AvEquipItem::GetStateMatchItemcode` 0x29b8cdc).
 */
export function findActionItem<T extends { parsed: Pick<ParsedArtsItem, 'actions'> }>(
  resolved: readonly T[],
  stateId: number,
): T | null {
  if (stateId <= 0 || NON_ACTION_STATES.has(stateId)) return null;
  for (let i = resolved.length - 1; i >= 0; i--) {
    if (resolved[i].parsed.actions.includes(stateId)) {
      return resolved[i];
    }
  }
  return null;
}

/** Finds an exact filename in `actionFiles` (case-insensitive); returns `expected` if `actionFiles` is empty. */
export function resolveActionFile(actionFiles: readonly string[], expected: string): string | null {
  if (actionFiles.length === 0) return expected;
  const want = expected.toLowerCase();
  return actionFiles.find((f) => f.toLowerCase() === want) ?? null;
}

const EMPTY_AVC: AvcClip = { frames: [], duration: 0 };

/**
 * Tracks a single avatar's active animation start timestamp (`animationStart`) so state changes,
 * rotations, and async custom-action asset loads all begin cleanly from `t = 0`
 * (`AvActorManager::ChangeAction` 0x29d055c).
 */
export class ClipClock {
  private key = '';
  private start = 0;
  private explicit: number | undefined;

  sync(key: string, now: number, explicitStart?: number, forceRestart = false, initialOffset = 0): number {
    if (explicitStart !== undefined && explicitStart !== this.explicit) {
      this.explicit = explicitStart;
      this.key = key;
      this.start = explicitStart;
      return this.start;
    }
    if (explicitStart === undefined) this.explicit = undefined;
    if (!this.key) {
      this.key = key;
      this.start = initialOffset ? now - initialOffset : now;
    } else if (forceRestart || this.key !== key) {
      this.key = key;
      this.start = now;
    }
    return this.start;
  }

  reset(): void {
    this.key = '';
    this.start = 0;
    this.explicit = undefined;
  }
}

export class AvatarEngine {
  private readonly cache = new AssetCache(256);
  private cdnHost = '';
  private readonly extras = new Map<string, AvcClip | null>();
  private readonly attachments = new Map<string, EffectSet>();
  private readonly bodyPromises = new Map<string, Promise<BodyRigAssets | null>>();
  private readonly bodyLoaded = new Map<string, BodyRigAssets>();
  private readonly itemPromises = new Map<string, Promise<LoadedItemBundle | null>>();
  private readonly itemLoaded = new Map<string, LoadedItemBundle | null>();
  private readonly tintCache = new Map<string, HTMLCanvasElement>();
  private readonly dyeCache = new Map<string, HTMLCanvasElement>();

  private readonly clips = new Map<string, AvbFile | null>();
  private readonly clipSettled = new Set<string>();
  private readonly requested = new WeakSet<object>();

  private appearance: AvatarAppearance | null = null;

  setCdnHost(cdnHost: string): void {
    this.cdnHost = cdnHost;
  }

  setAppearance(next: AvatarAppearance | null): void {
    this.appearance = next;
    if (!next) {
      return;
    }
    if (this.requested.has(next.items)) return; // same outfit as an earlier frame
    this.requested.add(next.items);
    const set = next.animal ? 'a' : 'h';
    void this.ensureBody(set, 'f');
    for (const code of BASE_CLOTHES[set]) {
      void this.ensureItem(code);
    }
    for (const it of next.items) {
      void this.ensureItem(it.code);
    }
  }

  private async loadImage(url: string): Promise<HTMLImageElement | null> {
    try {
      const buf = await this.cache.fetchBuffer(url);
      const blob = new Blob([buf], { type: 'image/png' });
      const objUrl = URL.createObjectURL(blob);
      try {
        const img = new Image();
        img.decoding = 'async';
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error(`img decode failed: ${url}`));
          img.src = objUrl;
        });
        return img;
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    } catch {
      return null;
    }
  }

  /** Clip for a view, or null while it loads or when the archive has none. */
  private clip(set: 'h' | 'a', view: 'f' | 'b', name: string): AvbFile | null {
    const key = `${set}_${view}_${name}`;
    const hit = this.clips.get(key);
    if (hit !== undefined) return hit;
    this.clips.set(key, null);
    // Ride pets bring their own rider clips: a path with `{rig}` where the rig prefix goes.
    const url = name.includes('{rig}')
      ? resolveAssetUrl(name.replace('{rig}', `${set}_${view}`), this.cdnHost)
      : `/avatar_data/ani/${key}.avb`;
    void this.cache.fetchBuffer(url).then(
      (buf) => {
        this.clips.set(key, parseAvb(buf));
        this.clipSettled.add(key);
      },
      () => {
        this.clipSettled.add(key);
      },
    );
    return null;
  }

  /** True once the body rig, all equipped/base items, and any requested stock clip/extras have settled. */
  isReady(): boolean {
    if (!this.appearance) return false;
    const set = this.appearance.animal ? 'a' : 'h';
    const view: 'f' | 'b' = this.appearance.back === true ? 'b' : 'f';
    if (!this.bodyLoaded.has(`${set}_${view}`)) return false;
    for (const code of BASE_CLOTHES[set]) {
      if (!this.itemLoaded.has(code)) return false;
    }
    for (const it of this.appearance.items) {
      if (!this.itemLoaded.has(it.code)) return false;
    }
    const asked = this.appearance.animation ?? 'idle';
    const clipName = this.appearance.animal ? (ANIMAL_CLIPS[asked] ?? asked) : asked;
    if (clipName !== 'idle' && clipName !== 'action_preview') {
      const clipKey = `${set}_${view}_${clipName}`;
      if (!this.clipSettled.has(clipKey)) {
        this.clip(set, view, clipName);
        return false;
      }
      if (this.extras.get(clipKey) === null) return false;
    }
    return true;
  }

  /** Seconds one pass of a clip takes; null until it has loaded. */
  clipDuration(animal: boolean, name: string, back = false): number | null {
    if (name === 'action_preview') return null;
    const key = animal ? (ANIMAL_CLIPS[name] ?? name) : name;
    this.extra(animal ? 'a' : 'h', back ? 'b' : 'f', key);
    return this.clip(animal ? 'a' : 'h', back ? 'b' : 'f', key)?.duration ?? null;
  }

  /** Custom item action `.avb` clip (`AvActorManager::GetActionItemcodePath` 0x299e1d4). */
  private itemClip(set: 'h' | 'a', view: 'f' | 'b', name: string, bundle: LoadedItemBundle): AvbFile | null {
    const file = resolveActionFile(bundle.parsed.actionFiles, `${set}_${view}_${name}_action.avb`);
    const basePath = file ? itemAssetBasePath(bundle.code) : null;
    if (!file || !basePath) return null;
    const key = `item:${bundle.id}:${file}`;
    const hit = this.clips.get(key);
    if (hit !== undefined) return hit;
    this.clips.set(key, null);
    const url = resolveAssetUrl(`${basePath}/${file}`, this.cdnHost);
    void this.cache.fetchBuffer(url).then(
      (buf) => this.clips.set(key, parseAvb(buf)),
      () => undefined,
    );
    return null;
  }

  /** Custom item action `.avc` extra track (`OpenAVCFile` `a5 != 0`, 0x29a3084); null while still loading. */
  private itemExtra(set: 'h' | 'a', view: 'f' | 'b', name: string, bundle: LoadedItemBundle): AvcClip | null {
    const file = resolveActionFile(bundle.parsed.actionFiles, `${set}_${view}_${name}_action.avc`);
    const basePath = file ? itemAssetBasePath(bundle.code) : null;
    if (!file || !basePath) return EMPTY_AVC;
    const key = `item:${bundle.id}:${file}`;
    const hit = this.extras.get(key);
    if (hit !== undefined) return hit;
    this.extras.set(key, null);
    const url = resolveAssetUrl(`${basePath}/${file}`, this.cdnHost);
    void this.cache.fetchBuffer(url).then(
      (buf) => {
        const clip = parseAvcClip(buf, true);
        this.extras.set(key, clip);
        this.warmAttachments(clip, bundle);
      },
      () => this.extras.set(key, EMPTY_AVC),
    );
    return null;
  }

  private warmAttachments(clip: AvcClip, bundle: LoadedItemBundle | null): boolean {
    let ok = true;
    for (const f of clip.frames) {
      for (const a of f.attached) {
        const cut = a.symbol.indexOf('/');
        if (cut <= 0) continue;
        const stem = a.symbol.slice(0, cut);
        const symbol = a.symbol.slice(cut + 1);
        const art = a.itemResource && bundle ? this.itemAttachment(bundle, stem) : this.attachment(stem);
        if (art && !art.settled([symbol])) ok = false;
      }
    }
    return ok;
  }

  /** Item-owned `.aniproj` effect set (`SetAnimationInfo` `eResourceType=1` 0x29a2be0, `GetAniFilePathName` 0x299e548). */
  private itemAttachment(bundle: LoadedItemBundle, stem: string): EffectSet | null {
    const basePath = itemAssetBasePath(bundle.code);
    if (!basePath) return null;
    const file =
      resolveActionFile(bundle.parsed.actionFiles, `${bundle.id}_${stem}.aniproj`) ??
      resolveActionFile(bundle.parsed.actionFiles, `${stem}.aniproj`) ??
      `${bundle.id}_${stem}.aniproj`;
    const key = `item:${bundle.id}:${file}`;
    let set = this.attachments.get(key);
    if (!set) {
      set = new EffectSet(this.cache, () => this.cdnHost, file, '', (p) => `${basePath}/${p}`);
      this.attachments.set(key, set);
    }
    return set;
  }

  /** Faces, sounds and attachments of a clip; empty until loaded or when it has none. */
  private extra(set: 'h' | 'a', view: 'f' | 'b', name: string): AvcClip {
    const key = `${set}_${view}_${name}`;
    const hit = this.extras.get(key);
    if (hit !== undefined) return hit ?? EMPTY_AVC;
    if (name.includes('/') || (view === 'b' && (name === 'idle' || name === 'away_look'))) {
      this.extras.set(key, EMPTY_AVC);
      return EMPTY_AVC;
    }
    this.extras.set(key, null);
    void this.cache.fetchBuffer(`/avatar_data/ani/${key}.avc`).then(
      (buf) => this.extras.set(key, parseAvcClip(buf)),
      () => this.extras.set(key, EMPTY_AVC), // some clips have none
    );
    return EMPTY_AVC;
  }

  /** The numbers of the sounds a clip makes after `from` up to `to`, in seconds since it began. */
  clipSounds(animal: boolean, name: string, from: number, to: number): number[] {
    const clip = this.extra(animal ? 'a' : 'h', 'f', animal ? (ANIMAL_CLIPS[name] ?? name) : name);
    const pass = clip.duration || this.clipDuration(animal, name);
    if (!pass) return [];
    return clip.frames.flatMap((f) => (Math.floor((to - f.at) / pass) > Math.floor((from - f.at) / pass) && to >= f.at ? f.sounds : []));
  }

  /** The end of the fishing pole in the last drawing, in pixels of the canvas. */
  poleEnd: { x: number; y: number } | null = null;

  /** Shows what was caught in the hand [S] `AvActor::SetToolNodeChangeImg`. */
  showCatch(path: string): void {
    this.attachment('ncraft_avatar_effect').replace('item110000.png', path);
  }

  private attachment(file: string): EffectSet {
    let set = this.attachments.get(file);
    if (!set) this.attachments.set(file, (set = new EffectSet(this.cache, () => this.cdnHost, `avatar_effect/${file}.aniproj`, 'avatar_effect/')));
    return set;
  }

  private ensureBody(set: 'h' | 'a', view: 'f' | 'b'): Promise<BodyRigAssets | null> {
    const key = `${set}_${view}`;
    let task = this.bodyPromises.get(key);
    if (!task) {
      task = this.loadBody(set, view, key);
      this.bodyPromises.set(key, task);
    }
    return task;
  }

  private async loadBody(set: 'h' | 'a', view: 'f' | 'b', key: string): Promise<BodyRigAssets | null> {
    try {
      const [baseBuf, idleBuf] = await Promise.all([
        this.cache.fetchBuffer(`/avatar_data/ani/${key}_base.avb`),
        this.cache.fetchBuffer(`/avatar_data/ani/${key}_idle.avb`),
      ]);
      this.clip(set, view, 'walk');
      const sprites = new Map<number, HTMLImageElement>();
      await Promise.all(
        NODE_NAMES.map(async (name, tag) => {
          if (name.startsWith('none_') || (tag === TAG_EAR && (set === 'a' || view === 'b'))) return;
          const img = await this.loadImage(`/avatar_data/body/${set}/${view === 'b' ? 'b' : ''}${name}.png`);
          if (img) sprites.set(tag, img);
        }),
      );
      const shadow = await this.loadImage('/avatar_data/body/shadow.png');
      const rig: BodyRigAssets = { base: parseAvb(baseBuf), idle: parseAvb(idleBuf), sprites, shadow };
      this.bodyLoaded.set(key, rig);
      return rig;
    } catch {
      return null;
    }
  }

  /** Resolves once an item can be drawn; false when the server has no art for it. */
  async load(code: string): Promise<boolean> {
    const item = await this.ensureItem(code);
    return item !== null && item.partImages.size + item.aniImages.size > 0; // some survive as a thumbnail only
  }

  private async ensureItem(code: string): Promise<LoadedItemBundle | null> {
    if (this.itemLoaded.has(code)) {
      return this.itemLoaded.get(code) ?? null;
    }
    const inflight = this.itemPromises.get(code);
    if (inflight) return inflight;

    const id = codeToId(code);
    const basePath = itemAssetBasePath(code);
    if (id === null || !basePath) {
      this.itemLoaded.set(code, null);
      return null;
    }

    const task = (async (): Promise<LoadedItemBundle | null> => {
      try {
        const infoUrl = resolveAssetUrl(`${basePath}/1409_iteminfo.artsitem`, this.cdnHost);
        const rawBuf = await this.cache.fetchBuffer(infoUrl);
        const text = new TextDecoder('utf-8').decode(rawBuf);
        const parsed = parseArtsItem(id, text);
        if (!parsed) {
          this.itemLoaded.set(code, null);
          return null;
        }

        const partImages = new Map<string, HTMLImageElement>();
        const maskImages = new Map<string, HTMLImageElement>();
        const aniImages = new Map<string, HTMLImageElement>();
        let aniproj: Map<string, AnSymbol> | null = null;

        const allParts = [...parsed.parts, ...parsed.backParts];
        const hasAni = allParts.some((p) => p.anis.length > 0);
        if (hasAni) {
          try {
            const xmlUrl = resolveAssetUrl(`${basePath}/${id}.aniproj`, this.cdnHost);
            const xmlBuf = await this.cache.fetchBuffer(xmlUrl);
            aniproj = parseAniprojXml(new TextDecoder('utf-8').decode(xmlBuf));
          } catch {
            // Item has no matching .aniproj
          }
        }

        await Promise.all(
          allParts.map(async (pt) => {
            if (!pt.filename || pt.flip === 4 || pt.filename.includes('/') || pt.filename.includes('\\')) {
              return;
            }
            const imgUrl = resolveAssetUrl(`${basePath}/${pt.filename}`, this.cdnHost);
            const img = await this.loadImage(imgUrl);
            if (img) {
              partImages.set(pt.filename, img);
            }
            if (parsed.dyed && pt.filename.toLowerCase().endsWith('.png')) {
              const maskName = pt.filename.slice(0, -4) + '_mask.png';
              const maskUrl = resolveAssetUrl(`${basePath}/${maskName}`, this.cdnHost);
              const maskImg = await this.loadImage(maskUrl);
              if (maskImg) {
                maskImages.set(pt.filename, maskImg);
              }
            }
          }),
        );

        if (aniproj) {
          const neededPngs = new Set<string>();
          for (const sym of aniproj.values()) {
            for (const ly of sym.layers) {
              for (const pr of ly.procs) {
                if (pr.key !== 0) continue;
                for (const prop of pr.props) {
                  if (prop.sym.toLowerCase().endsWith('.png')) {
                    const base = prop.sym.replace(/\\/g, '/').split('/').pop();
                    if (base) neededPngs.add(base);
                  }
                }
              }
            }
          }
          await Promise.all(
            Array.from(neededPngs).map(async (pngName) => {
              const img = await this.loadImage(resolveAssetUrl(`${basePath}/${pngName}`, this.cdnHost));
              if (img) aniImages.set(pngName, img);
            }),
          );
        }

        const bundle: LoadedItemBundle = {
          code,
          id,
          parsed,
          partImages,
          maskImages,
          aniproj,
          aniImages,
        };
        this.itemLoaded.set(code, bundle);
        return bundle;
      } catch {
        this.itemLoaded.set(code, null);
        return null;
      }
    })();

    this.itemPromises.set(code, task);
    return task;
  }

  private getTinted(key: string, img: HTMLImageElement, rgb: RGB): HTMLCanvasElement {
    const cacheKey = `${key}:${rgb[0]},${rgb[1]},${rgb[2]}`;
    const hit = this.tintCache.get(cacheKey);
    if (hit) return hit;

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (ctx && canvas.width > 0 && canvas.height > 0) {
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const pix = data.data;
      const [r, g, b] = rgb;
      for (let i = 0; i < pix.length; i += 4) {
        pix[i] = (pix[i] * r + 127) >> 8;
        pix[i + 1] = (pix[i + 1] * g + 127) >> 8;
        pix[i + 2] = (pix[i + 2] * b + 127) >> 8;
      }
      ctx.putImageData(data, 0, 0);
    }
    if (this.tintCache.size > 160) {
      const oldest = this.tintCache.keys().next().value;
      if (oldest !== undefined) this.tintCache.delete(oldest);
    }
    this.tintCache.set(cacheKey, canvas);
    return canvas;
  }

  private getDyed(
    key: string,
    img: HTMLImageElement,
    mask: HTMLImageElement,
    dyes: readonly DyeTone[],
  ): HTMLCanvasElement {
    const dyeSig = dyes.map((d) => `${d.colorCode}@${d.transparency}`).join('|');
    const cacheKey = `${key}:${dyeSig}`;
    const hit = this.dyeCache.get(cacheKey);
    if (hit) return hit;

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const mw = mask.naturalWidth || mask.width;
    const mh = mask.naturalHeight || mask.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    if (ctx && w > 0 && h > 0 && mw > 0 && mh > 0) {
      ctx.drawImage(img, 0, 0);
      const srcData = ctx.getImageData(0, 0, w, h);

      const mCanvas = document.createElement('canvas');
      mCanvas.width = mw;
      mCanvas.height = mh;
      const mCtx = mCanvas.getContext('2d');
      if (mCtx) {
        mCtx.drawImage(mask, 0, 0);
        const maskData = mCtx.getImageData(0, 0, mw, mh);
        const outPix = applyTwoToneDyePixels(srcData.data, maskData.data, w, h, mw, mh, dyes);
        srcData.data.set(outPix);
        ctx.putImageData(srcData, 0, 0);
      }
    }
    if (this.dyeCache.size > 120) {
      const oldest = this.dyeCache.keys().next().value;
      if (oldest !== undefined) this.dyeCache.delete(oldest);
    }
    this.dyeCache.set(cacheKey, canvas);
    return canvas;
  }

  /** Resolves the custom item action (`.avb` + `.avc` + item `.aniproj`s) for `clipName`, returning null while still loading. */
  private resolveItemAction(
    set: 'h' | 'a',
    view: 'f' | 'b',
    clipName: string,
    bundles: readonly LoadedItemBundle[],
  ): { bundle: LoadedItemBundle; clipName: string; anim: AvbFile; extra: AvcClip } | null {
    const actionState = actionStateForClip(clipName);
    if (actionState <= 0) return null;
    const hit = findActionItem(bundles, actionState);
    if (!hit) return null;

    const tryLoad = (name: string) => {
      const anim = this.itemClip(set, view, name, hit);
      const extra = this.itemExtra(set, view, name, hit);
      if (!anim || !extra) return null;
      if (!this.warmAttachments(extra, hit)) return null;
      return { bundle: hit, clipName: name, anim, extra };
    };

    const hasPreviewFile =
      clipName !== 'action_preview' ||
      resolveActionFile(hit.parsed.actionFiles, `${set}_${view}_action_preview_action.avb`) !== null;
    if (hasPreviewFile) return tryLoad(clipName);
    if (hit.parsed.actions.includes(1)) return tryLoad('idle');
    return null;
  }

  /**
   * Canonical key of the clip currently ready to draw for `appearance`.
   * Callers pair this with `ClipClock` so custom action items start at `t = 0` once ready
   * instead of jumping halfway into playback after async downloads.
   */
  activeClipKey(appearance: AvatarAppearance): string {
    const set: 'h' | 'a' = appearance.animal ? 'a' : 'h';
    const back = appearance.back === true && this.bodyLoaded.has(`${set}_b`);
    const view: 'f' | 'b' = back ? 'b' : 'f';
    const asked = appearance.animation ?? 'idle';
    const clipName = appearance.animal ? (ANIMAL_CLIPS[asked] ?? asked) : asked;
    const bundles: LoadedItemBundle[] = [];
    for (const entry of appearance.items) {
      const bundle = this.itemLoaded.get(entry.code);
      if (bundle) bundles.push(bundle);
    }
    const itemAction = this.resolveItemAction(set, view, clipName, bundles);
    if (itemAction) return `item:${itemAction.bundle.id}:${set}_${view}_${itemAction.clipName}`;
    if (clipName !== 'idle' && clipName !== 'action_preview' && this.clip(set, view, clipName)) {
      return `clip:${set}_${view}_${clipName}`;
    }
    return `base:${set}_${view}_idle`;
  }

  /**
   * Draws the currently configured avatar centered at `(originX, originY)` (feet position, y-down screen px).
   * Returns true if the body rig rendered, false if assets are still loading.
   */
  draw(
    ctx: CanvasRenderingContext2D,
    timeMs: number,
    originX: number,
    originY: number,
    scale: number,
  ): boolean {
    if (!this.appearance) {
      return false;
    }
    const set = this.appearance.animal ? 'a' : 'h';
    let back = this.appearance.back === true;
    let rig = this.bodyLoaded.get(`${set}_${back ? 'b' : 'f'}`);
    if (!rig) {
      void this.ensureBody(set, back ? 'b' : 'f');
      back = false;
      rig = this.bodyLoaded.get(`${set}_f`); // front view until the back rig has loaded
    }
    if (!rig) return false;

    // Resolve worn items, base clothes fallback, hat hairMask, and body tint.
    let tint: RGB = this.appearance.animal ? getAnimalBodyColor(0) : getHumanSkinColor(this.appearance.skin);
    const taken: [boolean, boolean, boolean] = [false, false, false];
    let hairMask = 0;

    const resolvedItems: Array<{ bundle: LoadedItemBundle; dyes: DyeTone[] }> = [];
    for (const entry of this.appearance.items) {
      const bundle = this.itemLoaded.get(entry.code);
      if (!bundle) continue;
      resolvedItems.push({ bundle, dyes: entry.dyes ?? [] });
      if (bundle.parsed.kind === 'dress') {
        const s = dressSlotsTaken(bundle.parsed.slot);
        taken[0] = taken[0] || s[0];
        taken[1] = taken[1] || s[1];
        taken[2] = taken[2] || s[2];
        if (bundle.parsed.hairMask !== 0 && !this.appearance.animal) {
          hairMask = bundle.parsed.hairMask;
        }
      }
      if (bundle.parsed.cat === CAT_ANIMAL_HEAD) {
        tint = getAnimalBodyColor(bundle.id);
      }
    }

    for (let i = 0; i < 3; i++) {
      if (!taken[i]) {
        const baseBundle = this.itemLoaded.get(BASE_CLOTHES[set][i]);
        if (baseBundle) {
          resolvedItems.push({ bundle: baseBundle, dyes: [] });
        }
      }
    }

    const view: 'f' | 'b' = back ? 'b' : 'f';
    // Clamp negative skew when `animationStart = performance.now()` slightly leads `rAF`'s vsync timestamp.
    const timeSec = Math.max(0, (timeMs - (this.appearance.animationStart ?? 0)) * 0.001);
    const asked = this.appearance.animation ?? 'idle';
    const clipName = this.appearance.animal ? (ANIMAL_CLIPS[asked] ?? asked) : asked;

    // Resolve custom item action override (`AvAvatar::GetAvatarActionItemCode` 0x29ac79c).
    const itemAction = this.resolveItemAction(
      set,
      view,
      clipName,
      resolvedItems.map((r) => r.bundle),
    );
    const actionBundle = itemAction?.bundle ?? null;
    const live =
      itemAction?.anim ??
      (clipName === 'idle' || clipName === 'action_preview' ? null : this.clip(set, view, clipName));
    const animFile = live || rig.idle;
    const extra = itemAction ? itemAction.extra : this.extra(set, view, live ? clipName : 'idle');
    const extraPass = extra.duration > 0 ? extra.duration : animFile.duration || 1;
    const inPass = timeSec % extraPass;
    const face = faceAt(extra.frames, inPass);

    // Build 15-node Cocos2d parent-relative tree from base.avb + live animation clip.
    const nodes: Array<AvTreeNode | null> = new Array(NODE_NAMES.length).fill(null);
    const byName = new Map<string, AvTreeNode>();

    for (let tag = 0; tag < NODE_NAMES.length; tag++) {
      const name = NODE_NAMES[tag];
      const baseNd = rig.base.nodes.get(name);
      if (!baseNd) continue;
      const animNd = animFile.nodes.get(name);
      const pose = sampleAvbNode(animNd, timeSec, false);

      const rawImg = rig.sprites.get(tag) ?? null;
      const img = rawImg ? this.getTinted(`body:${set}:${back}:${tag}`, rawImg, tint) : null;
      const w = img ? img.width : 1;
      const h = img ? img.height : 1;

      const node: AvTreeNode = {
        img,
        w,
        h,
        // Key 0 of MakeTranslateIntervalSequence is CCMoveTo (absolute), replacing base position.
        x: pose.hasTranslate ? pose.dx : baseNd.px,
        y: pose.hasTranslate ? pose.dy : baseNd.py,
        ax: baseNd.ax,
        ay: baseNd.ay,
        rot: pose.rot,
        sx: pose.sx,
        sy: pose.sy,
        flip: pose.flipped,
        z: tag === 0 ? 255 : (back ? NODE_Z_BACK : NODE_Z)[set][tag - 1],
        kids: [],
      };
      nodes[tag] = node;
      byName.set(name, node);
    }

    const root = nodes[0];
    const headNode = nodes[TAG_HEAD];
    if (!root || !headNode) {
      return false;
    }

    for (let tag = 1; tag < NODE_NAMES.length; tag++) {
      const nd = nodes[tag];
      if (!nd) continue;
      const baseNd = rig.base.nodes.get(NODE_NAMES[tag]);
      if (!baseNd) continue;
      const parent = byName.get(baseNd.parent);
      if (parent) {
        addChildAv(parent, nd, nd.z);
      }
    }

    // Anchor 17 (hats): copies of none_chest -> none_head in front of the whole body. `CloneNode::update` 0x29b2b8c
    // follows position, rotation and scale each frame; the back view leaves the inner copy unlinked.
    const clone = (n: AvTreeNode | null): AvTreeNode => ({
      img: null,
      w: 1,
      h: 1,
      x: n?.x ?? 0,
      y: n?.y ?? 0,
      ax: 0,
      ay: 0,
      rot: n?.rot ?? 0,
      sx: n?.sx ?? 1,
      sy: n?.sy ?? 1,
      flip: false,
      z: 255,
      kids: [],
    });
    const specialNode = clone(back ? null : nodes[TAG_NONE_HEAD]);
    const chestClone = clone(nodes[TAG_NONE_CHEST]);
    const node18 = clone(null);
    const node19 = clone(null);
    addChildAt(chestClone, specialNode, 255);
    addChildAt(root, chestClone, 255);
    // `AvObject::CreateObject` 0x29b4478: nodes 18 (-300) and 19 (+300) live on `root` (flipped with body).
    addChildAt(root, node18, -300);
    addChildAt(root, node19, 300);

    // Attach worn item parts to body nodes.
    const makePartNode = (bundle: LoadedItemBundle, pt: ArtsItemPart, dyes: DyeTone[]): AvTreeNode | null => {
      if (pt.flip === 4) return null;
      const rawImg = bundle.partImages.get(pt.filename);
      if (!rawImg) return null;

      let img: CanvasImageSource = rawImg;
      if (bundle.parsed.dyed && dyes.length > 0) {
        const mask = bundle.maskImages.get(pt.filename);
        if (mask) {
          img = this.getDyed(`${bundle.code}:${pt.filename}`, rawImg, mask, dyes);
        }
      }
      const w = rawImg.naturalWidth || rawImg.width;
      const h = rawImg.naturalHeight || rawImg.height;
      const partNode: AvTreeNode = {
        img,
        w,
        h,
        x: pt.x,
        y: pt.y,
        ax: 0.5,
        ay: 0.5,
        rot: 0,
        sx: 1,
        sy: 1,
        flip: pt.flip === 2,
        z: pt.z,
        kids: [],
      };

      // Attach live .aniproj item animations if present.
      if (bundle.aniproj && pt.anis.length > 0) {
        const { aniproj, aniImages } = bundle;
        for (const ap of pt.anis) {
          // The animation hangs in the part as one node, turned but not scaled [S] `AvItem::AttachPartsAnimation` 0x29b6b10.
          const node: AvTreeNode = { ...clone(null), x: ap.dx, y: ap.dy, rot: ap.angle, z: ap.aniZ, paint: (c) => {
            for (const d of evaluateAniprojSymbol(aniproj, ap.symbol, timeMs)) paintPiece(c, d, aniImages.get(d.imageName));
          } };
          addChildAt(partNode, node, ap.aniZ);
        }
      }
      return partNode;
    };

    for (const { bundle, dyes } of resolvedItems) {
      const { cat, fixedHairSlots } = bundle.parsed;
      const parts = back ? bundle.parsed.backParts : bundle.parsed.parts;
      if (cat === CAT_HEAD) {
        if (parts.length > 0) {
          const rawImg = bundle.partImages.get(parts[0].filename);
          if (rawImg) {
            headNode.img = this.getTinted(`head:${bundle.code}:${back}`, rawImg, tint);
            headNode.w = rawImg.naturalWidth || rawImg.width;
            headNode.h = rawImg.naturalHeight || rawImg.height;
          }
        }
      } else if (cat === CAT_BROW || cat === CAT_EYE || cat === CAT_MOUTH) {
        if (parts.length > 0) {
          const part = parts[cat === CAT_EYE ? face.eye : cat === CAT_BROW ? face.brow : face.mouth] ?? parts[0];
          const pn = makePartNode(bundle, part, dyes);
          if (pn) addChildAv(headNode, pn, part.z);
        }
      } else if (cat === CAT_NOSE || cat === CAT_ANIMAL_HEAD) {
        for (const pt of parts) {
          const pn = makePartNode(bundle, pt, dyes);
          if (pn) addChildAv(headNode, pn, pt.z);
        }
      } else if (cat === CAT_HAIR) {
        for (let i = 0; i < parts.length; i++) {
          const pt = parts[i];
          const slot = Math.max(0, Math.min(2, fixedHairSlots ? pt.slot : i));
          if (hairMask !== 0 && ((hairMask >> slot) & 1) === 0) {
            continue;
          }
          const parent = (back ? nodes[pt.anchor] : slot > 0 ? nodes[TAG_NONE_HEAD] : null) ?? headNode;
          const pn = makePartNode(bundle, pt, dyes);
          if (pn) addChildAv(parent, pn, pt.z);
        }
      } else {
        for (const pt of parts) {
          const pn = makePartNode(bundle, pt, dyes);
          if (!pn) continue;
          if (pt.anchor === TAG_SPECIAL) {
            addChildAt(specialNode, pn, pt.z);
          } else if (pt.anchor >= 0 && pt.anchor < nodes.length && nodes[pt.anchor]) {
            addChildAv(nodes[pt.anchor]!, pn, pt.z);
          }
        }
      }
    }

    const facingFlip = (this.appearance.facingRight ?? true) !== back ? -1 : 1;
    // Exact `AvObject::CreateObject` (0x29b4478) + `AvAvatar::UpdateEquipSprites` (0x29ac300) outer actor container:
    //   node 20 (z = 0, flipped with reverse)   -> behind avatar body (e.g. ground magic circles / backdrops)
    //   root    (z = 255, flipped with reverse) -> body limbs, clothes, nodes 16..19
    //   node 21 (z = 999, flipped with reverse) -> in front of avatar body (e.g. foreground props/sparkles)
    //   node 0 / 15                             -> attached directly to `actorRoot` at `a.z` (unflipped)
    const node20: AvTreeNode = { ...clone(null), flip: facingFlip < 0 };
    const node21: AvTreeNode = { ...clone(null), flip: facingFlip < 0 };
    const flipRoot: AvTreeNode = { ...clone(null), flip: facingFlip < 0, z: 255, kids: [{ z: 0, node: root }] };
    const actorRoot = clone(null);
    addChildAt(actorRoot, node20, 0);
    addChildAt(actorRoot, flipRoot, 255);
    addChildAt(actorRoot, node21, 999);

    const attachmentParent = (nodeTag: number): AvTreeNode => {
      if (nodeTag === 0 || nodeTag === 15) return actorRoot;
      if (nodeTag >= 1 && nodeTag <= 14 && nodes[nodeTag]) return nodes[nodeTag]!;
      if (nodeTag === 16) return chestClone;
      if (nodeTag === 17) return specialNode;
      if (nodeTag === 18) return node18;
      if (nodeTag === 19) return node19;
      if (nodeTag === 20) return node20;
      if (nodeTag === 21) return node21;
      return actorRoot;
    };

    // Tools in the hand, balloons over the head, and custom item action effects (`AvActor::CustomizeAction` 0x29dabf0).
    this.poleEnd = null;
    for (const f of extra.frames) {
      for (const a of f.attached) {
        const cut = a.symbol.indexOf('/');
        if (cut <= 0) continue;
        const stem = a.symbol.slice(0, cut);
        const symbol = a.symbol.slice(cut + 1);
        const art = a.itemResource && actionBundle ? this.itemAttachment(actionBundle, stem) : this.attachment(stem);
        if (!art) continue;
        let since = inPass - f.at;
        if (since < 0 && timeSec >= extraPass) since += extraPass; // still there from the pass before
        const dur = art.duration(symbol);
        if (!dur || since < 0 || (a.times > 0 && since * 1000 >= dur * a.times)) continue;
        addChildAt(
          attachmentParent(a.node),
          {
            ...clone(null),
            x: a.x,
            y: a.y,
            z: a.z,
            paint: (c) => {
              art.tip = null;
              art.draw(c, symbol, since * 1000);
              this.poleEnd ??= art.tip;
            },
          },
          a.z,
        );
      }
    }

    // Draw ground shadow first.
    if (rig.shadow) {
      const sw = (rig.shadow.naturalWidth || rig.shadow.width) * scale;
      const sh = (rig.shadow.naturalHeight || rig.shadow.height) * scale;
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.drawImage(rig.shadow, originX - sw / 2, originY - 7.5 * scale - sh / 2, sw, sh);
      ctx.restore();
    }

    // Draw actor container recursively in Cocos2d z-order.
    // Front art looks left and back art looks right; the other two directions are mirrored on `flipRoot`
    // (`AvActor::UpdateCurReverse` 0x29d7954: reverse is set for dir 0 and dir 2).
    const identityMat: AvMat = { a: 1, b: 0, tx: 0, c: 0, d: 1, ty: 0 };
    this.drawNode(ctx, actorRoot, identityMat, originX, originY, scale);
    return true;
  }

  private drawNode(
    ctx: CanvasRenderingContext2D,
    node: AvTreeNode,
    parentMat: AvMat,
    originX: number,
    originY: number,
    scale: number,
  ): void {
    const m = mulAvMat(parentMat, nodeLocalMat(node));
    node.kids.sort((a, b) => a.z - b.z);

    let i = 0;
    for (; i < node.kids.length && node.kids[i].z < 0; i++) {
      this.drawNode(ctx, node.kids[i].node, m, originX, originY, scale);
    }

    if (node.img && node.w > 0 && node.h > 0) {
      // Exact Cocos2d y-up -> Canvas2D y-down affine conversion:
      // SX(u, v) = (scale*m.a)*u + (-scale*m.b)*v + (originX + scale*(m.b*h + m.tx))
      // SY(u, v) = (-scale*m.c)*u + (scale*m.d)*v + (originY - scale*(m.d*h + m.ty))
      ctx.save();
      ctx.transform(
        scale * m.a,
        -scale * m.c,
        -scale * m.b,
        scale * m.d,
        originX + scale * (m.b * node.h + m.tx),
        originY - scale * (m.d * node.h + m.ty),
      );
      ctx.drawImage(node.img, 0, 0, node.w, node.h);
      ctx.restore();
    }

    if (node.paint) {
      ctx.save();
      ctx.transform(scale * m.a, -scale * m.c, -scale * m.b, scale * m.d, originX + scale * m.tx, originY - scale * m.ty);
      node.paint(ctx);
      ctx.restore();
    }

    for (; i < node.kids.length; i++) {
      this.drawNode(ctx, node.kids[i].node, m, originX, originY, scale);
    }
  }
}
