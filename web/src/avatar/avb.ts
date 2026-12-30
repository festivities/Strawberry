/**
 * 1:1 clean-room binary parser and live animation evaluator for LINE PLAY `.avb` skeletons.
 * Static-confirmed against libgame.so:
 *   - AvActorManager::_OpenAVBFile (0x299efdc)
 *   - AvActorManager::MakeRotateIntervalSequence (0x29cfd9c)
 *   - AvActorManager::MakeTranslateIntervalSequence (0x29cfee8)
 *   - AvActorManager::MakeScaleIntervalSequence (0x29d0054)
 *   - AvActorManager::MakeFlipingIntervalSequence (0x29d0178)
 */

export interface AvbRotKey {
  duration: number; // seconds
  value: number; // key 0 = absolute deg (CCRotateTo), key 1+ = delta deg (CCRotateBy)
}

export interface AvbVecKey {
  duration: number; // seconds
  x: number;
  y: number;
}

export interface AvbFlipKey {
  delay: number; // seconds
  value: number; // < -0.001 => FlipNode, else ReturnFlipNode
}

export interface AvbNode {
  name: string;
  parent: string;
  px: number;
  py: number;
  ax: number;
  ay: number;
  rotKeys: AvbRotKey[];
  transKeys: AvbVecKey[];
  scaleKeys: AvbVecKey[];
  flipKeys: AvbFlipKey[];
}

export interface AvbFile {
  isBase: boolean;
  hasScale: boolean;
  hasTranslate: boolean;
  hasFlip: boolean;
  hasExtra: boolean;
  nodes: Map<string, AvbNode>;
  duration: number;
}

export interface SampledNodePose {
  rot: number;
  dx: number;
  dy: number;
  sx: number;
  sy: number;
  flipped: boolean;
  hasTranslate: boolean;
}

function readCString(bytes: Uint8Array, start: number, len: number): string {
  let end = start;
  const max = Math.min(bytes.length, start + len);
  while (end < max && bytes[end] !== 0) {
    end++;
  }
  let out = '';
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

export function parseAvb(buffer: ArrayBuffer): AvbFile {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const nodes = new Map<string, AvbNode>();
  if (bytes.length < 12) {
    return {
      isBase: false,
      hasScale: false,
      hasTranslate: false,
      hasFlip: false,
      hasExtra: false,
      nodes,
      duration: 0,
    };
  }

  const nodeCount = view.getUint16(0, true);
  const isBase = bytes[2] !== 0;
  const hasScale = bytes[3] !== 0;
  const hasTranslate = bytes[4] !== 0;
  const hasFlip = bytes[5] !== 0;
  const hasExtra = bytes[6] !== 0;

  let o = 12;
  let maxDuration = 0;

  const trackDur = (keys: Array<{ duration?: number; delay?: number }>): number => {
    let sum = 0;
    for (const k of keys) {
      sum += Math.max(0, k.duration ?? k.delay ?? 0);
    }
    return sum;
  };

  for (let i = 0; i < nodeCount; i++) {
    if (o + 33 + 20 > bytes.length) {
      break;
    }
    const name = readCString(bytes, o, 16);
    const parent = readCString(bytes, o + 16, 16);
    o += 33;

    const px = view.getFloat32(o, true);
    const py = view.getFloat32(o + 4, true);
    // o + 8 is unused/z float
    const ax = view.getFloat32(o + 12, true);
    const ay = view.getFloat32(o + 16, true);
    o += 20;

    // 1. Rotation keys: uint16 count + count * (float32 dur, float32 angle)
    const rotKeys: AvbRotKey[] = [];
    if (o + 2 > bytes.length) break;
    const rotCount = view.getUint16(o, true);
    o += 2;
    if (o + rotCount * 8 > bytes.length) break;
    for (let k = 0; k < rotCount; k++) {
      rotKeys.push({
        duration: view.getFloat32(o, true),
        value: view.getFloat32(o + 4, true),
      });
      o += 8;
    }

    // 2. Translate keys (always present for none_body, or when hasTranslate is set)
    const transKeys: AvbVecKey[] = [];
    if (name === 'none_body' || hasTranslate) {
      if (o + 2 > bytes.length) break;
      const cnt = view.getUint16(o, true);
      o += 2;
      if (o + cnt * 12 > bytes.length) break;
      for (let k = 0; k < cnt; k++) {
        transKeys.push({
          duration: view.getFloat32(o, true),
          x: view.getFloat32(o + 4, true),
          y: view.getFloat32(o + 8, true),
        });
        o += 12;
      }
    }

    // 3. Extra tracks (hasExtra: two lists of 8-byte entries)
    if (hasExtra) {
      for (let listIdx = 0; listIdx < 2; listIdx++) {
        if (o + 2 > bytes.length) {
          o = bytes.length + 1;
          break;
        }
        const cnt = view.getUint16(o, true);
        o += 2 + cnt * 8;
      }
      if (o > bytes.length) break;
    }

    // 4. Flip keys (hasFlip: uint16 count + count * (float32 delay, float32 value))
    const flipKeys: AvbFlipKey[] = [];
    if (hasFlip) {
      if (o + 2 > bytes.length) break;
      const cnt = view.getUint16(o, true);
      o += 2;
      if (o + cnt * 8 > bytes.length) break;
      for (let k = 0; k < cnt; k++) {
        flipKeys.push({
          delay: view.getFloat32(o, true),
          value: view.getFloat32(o + 4, true),
        });
        o += 8;
      }
    }

    // 5. Scale keys (hasScale: uint16 count + count * (float32 dur, float32 sx, float32 sy))
    const scaleKeys: AvbVecKey[] = [];
    if (hasScale) {
      if (o + 2 > bytes.length) break;
      const cnt = view.getUint16(o, true);
      o += 2;
      if (o + cnt * 12 > bytes.length) break;
      for (let k = 0; k < cnt; k++) {
        scaleKeys.push({
          duration: view.getFloat32(o, true),
          x: view.getFloat32(o + 4, true),
          y: view.getFloat32(o + 8, true),
        });
        o += 12;
      }
    }

    maxDuration = Math.max(
      maxDuration,
      trackDur(rotKeys),
      trackDur(transKeys),
      trackDur(flipKeys),
      trackDur(scaleKeys),
    );

    nodes.set(name, {
      name,
      parent,
      px,
      py,
      ax,
      ay,
      rotKeys,
      transKeys,
      scaleKeys,
      flipKeys,
    });
  }

  // Trailing 8-byte footer (`AvActorManager::_OpenAVBFile` 0x299efdc: frameTime + totalDuration,
  // stored at `sAvActorData+8` and returned by `AvActorManager::ChangeAction` 0x29d055c).
  let duration = maxDuration;
  if (o + 8 <= bytes.length) {
    const footerDuration = view.getFloat32(o + 4, true);
    if (Number.isFinite(footerDuration) && footerDuration > 0) {
      duration = footerDuration;
    }
  }

  // `_OpenAVBFile` ends by copying two tracks: clips never key the hidden nodes that carry back hair and the far arm.
  if (!isBase) {
    for (const [from, to] of [['chest', 'none_chest'], ['head', 'none_head']]) {
      const src = nodes.get(from);
      if (src) nodes.set(to, { ...src, name: to });
    }
  }

  return {
    isBase,
    hasScale,
    hasTranslate,
    hasFlip,
    hasExtra,
    nodes,
    duration,
  };
}

/**
 * Samples a single node's animated pose at time `timeSec` (looping) matching Cocos2d's
 * MakeRotateIntervalSequence / MakeTranslateIntervalSequence / MakeScaleIntervalSequence:
 *   - Rotation key 0 is CCRotateTo (absolute), keys 1+ are CCRotateBy (relative deltas).
 *   - Translate key 0 is CCMoveTo (absolute), keys 1+ are CCMoveBy (relative deltas).
 *   - Scale keys are all CCScaleTo (absolute).
 */
export function sampleAvbNode(
  node: AvbNode | undefined,
  timeSec: number,
  reverse = false,
): SampledNodePose {
  const out: SampledNodePose = {
    rot: 0,
    dx: 0,
    dy: 0,
    sx: 1,
    sy: 1,
    flipped: false,
    hasTranslate: false,
  };
  if (!node) {
    return out;
  }
  const sign = reverse ? -1 : 1;

  // Rotation track
  if (node.rotKeys.length > 0) {
    const total = node.rotKeys.reduce((acc, k) => acc + Math.max(0, k.duration), 0);
    let t = total > 0 ? ((timeSec % total) + total) % total : 0;
    let cur = node.rotKeys[0].value * sign;
    for (let i = 0; i < node.rotKeys.length; i++) {
      const k = node.rotKeys[i];
      const dur = Math.max(0, k.duration);
      const target = i === 0 ? k.value * sign : cur + k.value * sign;
      if (dur <= 0 || t >= dur) {
        cur = target;
        t -= dur;
      } else {
        const frac = t / dur;
        cur = cur + (target - cur) * frac;
        break;
      }
    }
    out.rot = cur;
  }

  // Translate track
  if (node.transKeys.length > 0) {
    out.hasTranslate = true;
    const total = node.transKeys.reduce((acc, k) => acc + Math.max(0, k.duration), 0);
    let t = total > 0 ? ((timeSec % total) + total) % total : 0;
    let curX = node.transKeys[0].x * sign;
    let curY = node.transKeys[0].y;
    for (let i = 0; i < node.transKeys.length; i++) {
      const k = node.transKeys[i];
      const dur = Math.max(0, k.duration);
      const targetX = i === 0 ? k.x * sign : curX + k.x * sign;
      const targetY = i === 0 ? k.y : curY + k.y;
      if (dur <= 0 || t >= dur) {
        curX = targetX;
        curY = targetY;
        t -= dur;
      } else {
        const frac = t / dur;
        curX = curX + (targetX - curX) * frac;
        curY = curY + (targetY - curY) * frac;
        break;
      }
    }
    out.dx = curX;
    out.dy = curY;
  }

  // Scale track (absolute CCScaleTo)
  if (node.scaleKeys.length > 0) {
    const total = node.scaleKeys.reduce((acc, k) => acc + Math.max(0, k.duration), 0);
    let t = total > 0 ? ((timeSec % total) + total) % total : 0;
    let curX = 1;
    let curY = 1;
    for (let i = 0; i < node.scaleKeys.length; i++) {
      const k = node.scaleKeys[i];
      const dur = Math.max(0, k.duration);
      if (dur <= 0 || t >= dur) {
        curX = k.x;
        curY = k.y;
        t -= dur;
      } else {
        const frac = t / dur;
        curX = curX + (k.x - curX) * frac;
        curY = curY + (k.y - curY) * frac;
        break;
      }
    }
    out.sx = curX;
    out.sy = curY;
  }

  // Flip track
  if (node.flipKeys.length > 0) {
    const total = node.flipKeys.reduce((acc, k) => acc + Math.max(0, k.delay), 0);
    let t = total > 0 ? ((timeSec % total) + total) % total : 0;
    let flipped = false;
    for (const k of node.flipKeys) {
      const delay = Math.max(0, k.delay);
      if (t >= delay) {
        flipped = k.value < -0.001;
        t -= delay;
      } else {
        break;
      }
    }
    out.flipped = flipped;
  }

  return out;
}
