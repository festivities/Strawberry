/**
 * 1:1 clean-room parser for `1409_iteminfo.artsitem` front/back part records.
 * Static-confirmed against libgame.so (`SbItemTableLoader_Custom_V1` 0x2acf380,
 * `AvItem::AttachPartsAnimation` 0x29b6b10) and Cherry `internal/thumbs/{avatar,dpanim}.go`.
 */

import { itemArchiveKindFromId, itemCategoryFromId } from './itemcode';

export interface ArtsAniAttachment {
  symbol: string; // "IA_<n>"
  aniZ: number;
  angle: number; // degrees clockwise
  dx: number;
  dy: number;
}

export interface ArtsItemPart {
  anchor: number;
  z: number;
  x: number;
  y: number;
  filename: string;
  flip: number; // 2 = mirrored in front direction, 4 = hidden in front direction
  slot: number; // hair slot (0 = front, 1/2 = back behind body)
  anis: ArtsAniAttachment[];
}

export interface ParsedArtsItem {
  id: number;
  cat: number;
  kind: 'custom' | 'dress';
  slot: number; // dress slot type (SbDressItem+64)
  hairMask: number; // bitmask of visible hair slots under a hat (0 = no mask)
  dyed: boolean;
  fixedHairSlots: boolean;
  parts: ArtsItemPart[]; // front view
  backParts: ArtsItemPart[]; // back view (second list of `SbItemTableLoader_Custom_V1` 0x2acf380)
}

const MAX_PARTS = 128;
const MAX_ANI_PARTS = 64;

class SemicolonScanner {
  private readonly fields: string[];
  private idx = 0;

  constructor(text: string) {
    this.fields = text.split(';');
  }

  int(): number {
    if (this.idx >= this.fields.length) return 0;
    const raw = this.fields[this.idx++].trim();
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? n : 0;
  }

  float(): number {
    if (this.idx >= this.fields.length) return 0;
    const raw = this.fields[this.idx++].trim();
    const f = parseFloat(raw);
    return Number.isFinite(f) ? f : 0;
  }

  str(): string {
    if (this.idx >= this.fields.length) return '';
    return this.fields[this.idx++].trim();
  }
}

export function parseArtsItem(itemId: number, text: string): ParsedArtsItem | null {
  const cat = itemCategoryFromId(itemId);
  const kind = itemArchiveKindFromId(itemId) === 'custom' ? 'custom' : 'dress';
  const p = new SemicolonScanner(text);
  p.int(); // id
  p.int(); // hasAnim

  let slot = 0;
  let hairMask = 0;
  let dyed = false;
  let fixedHairSlots = false;
  let wide = 0;

  if (kind === 'dress') {
    slot = p.int();
    hairMask = p.int();
    const ver = p.int();
    switch (ver) {
      case 0:
      case 1:
        break;
      case 2:
        wide = 1;
        break;
      case 3:
        wide = 2;
        dyed = p.int() !== 0;
        p.int(); // default color 1
        p.int(); // default color 2
        break;
      default:
        return null;
    }
  } else {
    const ver = p.int();
    switch (ver) {
      case 0:
        break;
      case 1:
        wide = 2;
        fixedHairSlots = true;
        break;
      case 2:
        wide = 3;
        fixedHairSlots = p.int() !== 0;
        dyed = p.int() !== 0;
        p.int();
        p.int();
        break;
      default:
        return null;
    }
  }

  const readParts = (): ArtsItemPart[] | null => {
    const count = p.int();
    if (count < 0 || count > MAX_PARTS) return null;
    const list: ArtsItemPart[] = [];
    for (let i = 0; i < count; i++) {
      const anchor = p.int();
      const z = p.int();
      p.int();
      p.int();
      const x = p.float();
      const y = p.float();
      const filename = p.str();
      let flip = 0;
      let partSlot = 0;
      for (let w = 0; w < wide; w++) {
        const v = p.int();
        if (w === 0) flip = v;
        else if (w === 1) partSlot = v;
      }
      const aniCnt = p.int();
      if (aniCnt < 0 || aniCnt > MAX_ANI_PARTS) {
        return null;
      }
      const anis: ArtsAniAttachment[] = [];
      for (let a = 0; a < aniCnt; a++) {
        const symIdx = p.int();
        p.int(); // unused
        const aniZ = p.int();
        const angle = p.int();
        p.int(); // scale
        p.int(); // alpha
        const dx = p.int();
        const dy = p.int();
        anis.push({
          symbol: `IA_${symIdx}`,
          aniZ,
          angle,
          dx,
          dy,
        });
      }
      list.push({ anchor, z, x, y, filename, flip, slot: partSlot, anis });
    }
    return list;
  };
  const parts = readParts();
  if (!parts) return null;
  const backParts = readParts() ?? [];

  return {
    id: itemId,
    cat,
    kind,
    slot,
    hairMask,
    dyed,
    fixedHairSlots,
    parts,
    backParts,
  };
}
