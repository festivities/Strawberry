/**
 * 1:1 clean-room parser & live frame evaluator for NHNArts `.aniproj` XML item animations.
 * Static-confirmed against libgame.so (`ArtsAn::CAnAnimationData::startElementForLoad` 0x299a624,
 * `ArtsSb::GetInterpolationData` 0x2ae1a68) and Cherry `internal/thumbs/dpanim.go`.
 */

export interface AnProp {
  frame: number;
  sym: string;
  keep: number;
  blend: number;
  px: number;
  py: number;
  bx: number;
  by: number;
  rot: number;
  cr: number;
  cg: number;
  cb: number;
  ca: number;
  interp: number | null;
}

export interface AnProc {
  key: number;
  props: AnProp[];
}

export interface AnLayer {
  index: number;
  procs: AnProc[];
}

export interface AnSymbol {
  name: string;
  totalFrames: number;
  frameTimeMs: number;
  layers: AnLayer[];
}

export interface AnDrawCmd {
  imageName: string;
  /** 2D affine matrix [a, b, tx, c, d, ty] in y-down space */
  m: [number, number, number, number, number, number];
  alpha: number;
  additive: boolean;
}

const OLD_PROCESS_KEYS: Record<string, number> = {
  PROCESS_SYMBOL: 0,
  PROCESS_SCISSOR: 1,
  PROCESS_ANCHOR: 2,
  PROCESS_MOVE: 3,
  PROCESS_SCALE: 4,
  PROCESS_ROTATION: 5,
  PROCESS_SKEW: 6,
  PROCESS_COLOR: 7,
};

function parseLenientNum(raw: string | null): number {
  if (!raw) return 0;
  const m = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(raw.trim());
  if (!m) return 0;
  const v = Number(m[0]);
  return Number.isFinite(v) ? v : 0;
}

/** 1:1 port of ArtsSb::GetInterpolationData (0x2ae1a68). */
export function anInterp(kind: number, a: number, b: number, t: number): number {
  const d = b - a;
  switch (kind) {
    case 0:
      return a + d * t;
    case 1:
      return a + d * (1 - Math.cos((t * Math.PI) / 2));
    case 2:
      return a + d * Math.sin((t * Math.PI) / 2);
    case 3:
      return a + d * t * t;
    case 4:
      return b - d * (1 - t) * (1 - t);
    case 5:
      return a + d * t * t * t;
    case 6:
      return b - d * (1 - t) * (1 - t) * (1 - t);
    case 7:
      return a - d * 0.5 * (Math.cos(t * Math.PI) - 1);
    case 8: {
      const u = 2 * t;
      return u < 1 ? a + d * 0.5 * u * u : a - d * 0.5 * ((u - 3) * (u - 1) - 1);
    }
    case 9: {
      const u = 2 * t;
      return u < 1 ? a + d * 0.5 * u * u * u : a + d * 0.5 * ((u - 2) ** 3 + 2);
    }
    default:
      return a;
  }
}

export function parseAniprojXml(xmlText: string): Map<string, AnSymbol> {
  const out = new Map<string, AnSymbol>();
  if (typeof DOMParser === 'undefined') {
    return out;
  }
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const symEls = doc.getElementsByTagName('symbol');
  for (let i = 0; i < symEls.length; i++) {
    const el = symEls[i];
    const name = el.getAttribute('szName') ?? '';
    if (!name) continue;
    const totalFrames = Math.max(1, Math.floor(parseLenientNum(el.getAttribute('dwTotalFrame'))));
    const frameTimeMs = Math.max(16, parseLenientNum(el.getAttribute('dwFrameTime')) || 33);
    const layers: AnLayer[] = [];

    const layerEls = el.getElementsByTagName('layer');
    for (let li = 0; li < layerEls.length; li++) {
      const lyEl = layerEls[li];
      const index = Math.floor(parseLenientNum(lyEl.getAttribute('dwIndex')));
      const procMap = new Map<number, AnProp[]>();

      const addProp = (key: number, propEl: Element) => {
        const interpAttr = propEl.getAttribute('eInterpolate');
        const prop: AnProp = {
          frame: Math.floor(parseLenientNum(propEl.getAttribute('dwFrame'))),
          sym: propEl.getAttribute('szSymbolKey') ?? '',
          keep: Math.floor(parseLenientNum(propEl.getAttribute('dwKeepFrame'))),
          blend: Math.floor(parseLenientNum(propEl.getAttribute('dwBlendType'))),
          px: parseLenientNum(propEl.getAttribute('fPointX')),
          py: parseLenientNum(propEl.getAttribute('fPointY')),
          bx: parseLenientNum(propEl.getAttribute('fBezierX')),
          by: parseLenientNum(propEl.getAttribute('fBezierY')),
          rot: parseLenientNum(propEl.getAttribute('fRotation')),
          cr: Math.floor(parseLenientNum(propEl.getAttribute('byColorR') ?? '255')),
          cg: Math.floor(parseLenientNum(propEl.getAttribute('byColorG') ?? '255')),
          cb: Math.floor(parseLenientNum(propEl.getAttribute('byColorB') ?? '255')),
          ca: Math.floor(parseLenientNum(propEl.getAttribute('byColorA') ?? '255')),
          interp: interpAttr !== null ? Math.floor(parseLenientNum(interpAttr)) : null,
        };
        let arr = procMap.get(key);
        if (!arr) {
          arr = [];
          procMap.set(key, arr);
        }
        arr.push(prop);
      };

      for (let c = 0; c < lyEl.children.length; c++) {
        const child = lyEl.children[c];
        if (child.tagName === 'process') {
          const key = Math.floor(parseLenientNum(child.getAttribute('dwProcessKey')));
          for (let p = 0; p < child.children.length; p++) {
            if (child.children[p].tagName === 'property') {
              addProp(key, child.children[p]);
            }
          }
        } else if (child.tagName in OLD_PROCESS_KEYS) {
          addProp(OLD_PROCESS_KEYS[child.tagName], child);
        }
      }

      const procs: AnProc[] = Array.from(procMap.entries()).map(([key, props]) => ({ key, props }));
      layers.push({ index, procs });
    }
    layers.sort((a, b) => a.index - b.index);
    out.set(name, { name, totalFrames, frameTimeMs, layers });
  }
  return out;
}

function sampleTrack(
  props: AnProp[],
  t: number,
  get: (p: AnProp) => number[],
  bezier: boolean,
): number[] | null {
  if (props.length === 0) return null;
  let cur = -1;
  for (let i = 0; i < props.length; i++) {
    if (props[i].frame <= t) cur = i;
  }
  if (cur < 0) cur = 0;
  const p = props[cur];
  const v = get(p);
  if (cur + 1 >= props.length || p.interp === null || p.interp < 0 || p.frame > t) {
    return v;
  }
  const q = props[cur + 1];
  const span = q.frame - p.frame;
  if (span <= 0) return v;
  const frac = (t - p.frame) / span;
  const w = get(q);
  if (bezier && (p.bx !== 0 || p.by !== 0)) {
    const s = anInterp(p.interp, 0, 1, frac);
    const ctl = [p.bx, p.by];
    return v.map((vi, idx) => s * (2 * ctl[idx] * (1 - s)) + vi * (1 - s) * (1 - s) + s * s * w[idx]);
  }
  return v.map((vi, idx) => anInterp(p.interp!, vi, w[idx], frac));
}

function mulMat(
  a: [number, number, number, number, number, number],
  b: [number, number, number, number, number, number],
): [number, number, number, number, number, number] {
  return [
    a[0] * b[0] + a[1] * b[3],
    a[0] * b[1] + a[1] * b[4],
    a[0] * b[2] + a[1] * b[5] + a[2],
    a[3] * b[0] + a[4] * b[3],
    a[3] * b[1] + a[4] * b[4],
    a[3] * b[2] + a[4] * b[5] + a[5],
  ];
}

export function evaluateAniprojSymbol(
  symbols: Map<string, AnSymbol>,
  symbolName: string,
  timeMs: number,
): AnDrawCmd[] {
  const sym = symbols.get(symbolName);
  if (!sym) return [];
  const frame = (timeMs / sym.frameTimeMs) % sym.totalFrames;
  const draws: AnDrawCmd[] = [];
  collectDraws(symbols, sym, frame, [1, 0, 0, 0, 1, 0], 1, 0, draws);
  return draws;
}

function collectDraws(
  symbols: Map<string, AnSymbol>,
  sym: AnSymbol,
  t: number,
  m: [number, number, number, number, number, number],
  alpha: number,
  depth: number,
  out: AnDrawCmd[],
): void {
  if (depth > 6) return;
  for (const ly of sym.layers) {
    let symProc: AnProc | undefined;
    let anchorP: AnProc | undefined;
    let moveP: AnProc | undefined;
    let scaleP: AnProc | undefined;
    let rotP: AnProc | undefined;
    let skewP: AnProc | undefined;
    let colP: AnProc | undefined;
    for (const pr of ly.procs) {
      if (pr.key === 0) symProc = pr;
      else if (pr.key === 2) anchorP = pr;
      else if (pr.key === 3) moveP = pr;
      else if (pr.key === 4) scaleP = pr;
      else if (pr.key === 5) rotP = pr;
      else if (pr.key === 6) skewP = pr;
      else if (pr.key === 7) colP = pr;
    }
    if (!symProc) continue;
    let key: AnProp | null = null;
    for (const p of symProc.props) {
      if (p.frame > t) continue;
      const end = p.keep < 0 ? Number.MAX_SAFE_INTEGER : p.frame + p.keep;
      if (Math.floor(t) <= end) key = p; // a picture stays through its whole last frame
    }
    if (!key) continue;

    const aVec = anchorP ? sampleTrack(anchorP.props, t, (p) => [p.px, p.py], false) : null;
    const mVec = moveP ? sampleTrack(moveP.props, t, (p) => [p.px, p.py], true) : null;
    const sVec = scaleP ? sampleTrack(scaleP.props, t, (p) => [p.px, p.py], false) : null;
    const rVec = rotP ? sampleTrack(rotP.props, t, (p) => [p.rot], false) : null;
    const kVec = skewP ? sampleTrack(skewP.props, t, (p) => [p.px, p.py], false) : null;
    const cVec = colP ? sampleTrack(colP.props, t, (p) => [p.ca], false) : null;

    const ax = aVec ? aVec[0] : 0;
    const ay = aVec ? aVec[1] : 0;
    const px = mVec ? mVec[0] : 0;
    const py = mVec ? mVec[1] : 0;
    const sx = sVec ? sVec[0] : 1;
    const sy = sVec ? sVec[1] : 1;
    const rot = rVec ? rVec[0] : 0;
    const la = alpha * (cVec ? Math.max(0, Math.min(255, cVec[0])) / 255 : 1);
    if (la <= 0 || sx === 0 || sy === 0) continue;

    const rad = (rot * Math.PI) / 180;
    const cs = Math.cos(rad);
    const sn = Math.sin(rad);
    let lm = mulMat(m, [cs * sx, -sn * sy, px + ax, sn * sx, cs * sy, -py - ay]);
    if (kVec) {
      // `CAnProcessSkew::UpdateProcess` 0x298d2f0 sets the node's skew: degrees, applied before scale and rotation.
      const [kx, ky] = kVec.map((deg) => Math.tan((deg * Math.PI) / 180));
      lm = mulMat(lm, [1, -kx, 0, -ky, 1, 0]);
    }
    lm = mulMat(lm, [1, 0, -ax, 0, 1, ay]);

    if (key.sym.toLowerCase().endsWith('.png')) {
      const base = key.sym.replace(/\\/g, '/').split('/').pop() ?? key.sym;
      out.push({ imageName: base, m: lm, alpha: la, additive: key.blend === 1 });
    } else {
      const sub = symbols.get(key.sym);
      if (sub) {
        const local = (((t - key.frame) % sub.totalFrames) + sub.totalFrames) % sub.totalFrames;
        collectDraws(symbols, sub, local, lm, la, depth + 1, out);
      }
    }
  }
}
