import type { RoomDir, RoomLayoutData, RoomPlacedItem } from '../net/roomApi';
import { INTERIOR_DIRS, interiorFootprint, type InteriorInfo } from './interior';
import { TILE_HALF_H, TILE_HALF_W, squarePxToTile, squareTileToPx, type WorldPoint } from './iso';

/**
 * Room Deco: where things may stand and where a dragged one goes. [S] `ArtsIn::CInObjectSelectLayer` (`TouchMoved`
 * 0x29fd34c, `DoRevertWithLocate` 0x29fc534), `CInObjectRootLayer::GetMagnetInfo` 0x29fcf18, `CInObject::UpdateMask`
 * 0x29f51f8 and `CInObjectWallHandling::UpdateMask` 0x29ee444.
 */

/** World px per wall row; a wall has seven. */
export const WALL_ROW = 45;
export const WALL_ROWS = 7;

export type InfoOf = (p: RoomPlacedItem) => InteriorInfo | null;

export const dirIndex = (d: RoomDir): number => INTERIOR_DIRS.indexOf(d.toLowerCase() as (typeof INTERIOR_DIRS)[number]);
const DIRS: readonly RoomDir[] = ['FR', 'BR', 'BL', 'FL'];

const all = (l: RoomLayoutData): RoomPlacedItem[] => [...l.floorItem, ...l.wallItem, ...l.item];
export const placed = (l: RoomLayoutData, seq: string | undefined): RoomPlacedItem | undefined => (seq ? all(l).find((p) => p.seq === seq) : undefined);
export const standingOn = (l: RoomLayoutData, seq: string): RoomPlacedItem[] => l.item.filter((p) => p.on === seq);
/** A thing and everything on it. */
export const pile = (l: RoomLayoutData, seq: string): string[] => [seq, ...standingOn(l, seq).flatMap((p) => pile(l, p.seq))];

/** A thing's back tile in the room, and how far it is lifted by what it stands on. */
export function spot(l: RoomLayoutData, p: RoomPlacedItem, infoOf: InfoOf): { x: number; y: number; lift: number } {
  const base = placed(l, p.on);
  if (!base) return { x: p.x, y: p.y, lift: 0 };
  const under = spot(l, base, infoOf);
  return { x: under.x + p.x, y: under.y + p.y, lift: under.lift + (infoOf(base)?.top ?? 0) };
}

const size = (p: RoomPlacedItem, infoOf: InfoOf): { w: number; h: number } => {
  const info = infoOf(p);
  return info ? interiorFootprint(info, dirIndex(p.direction)) : { w: 1, h: 1 };
};

/** On the right wall, which runs along x; else on the left one. */
export const onRight = (p: RoomPlacedItem): boolean => dirIndex(p.direction) % 2 === 1;

export interface Cell {
  /** Tile, or place along the wall and row above the floor. */
  x: number;
  y: number;
  ok: boolean;
}

/** The cells a thing covers and whether each is free. `outside` = off the room or the wall. */
export interface Fit {
  cells: Cell[];
  ok: boolean;
  outside: boolean;
}

function cellsOf(p: RoomPlacedItem, infoOf: InfoOf): Array<{ x: number; y: number }> {
  let [x, y] = [p.x, p.y];
  let { w, h } = size(p, infoOf);
  if (p.layer === 'wall') {
    const info = infoOf(p);
    [w, h] = [info?.sizeX ?? 1, info?.sizeY ?? 1];
    [x, y] = [onRight(p) ? p.x : p.y, (p.z ?? 3) - h + 1];
  }
  return Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));
}

export function fit(l: RoomLayoutData, p: RoomPlacedItem, infoOf: InfoOf): Fit {
  const base = placed(l, p.on);
  const area = base ? size(base, infoOf) : { w: l.tileSize, h: p.layer === 'wall' ? WALL_ROWS : l.tileSize };
  // Rugs lie under furniture: each of the two kinds only looks at its own.
  const rivals = p.layer === 'wall' ? l.wallItem.filter((o) => onRight(o) === onRight(p)) : p.layer === 'floor' ? l.floorItem : l.item.filter((o) => o.on === p.on);
  const taken = new Set(rivals.filter((o) => o.seq !== p.seq).flatMap((o) => cellsOf(o, infoOf).map((c) => `${c.x},${c.y}`)));
  let outside = false;
  const cells = cellsOf(p, infoOf).map((c) => {
    const inside = c.x >= 0 && c.y >= 0 && c.x < area.w && c.y < area.h;
    if (!inside && !base) outside = true;
    return { ...c, ok: inside && !taken.has(`${c.x},${c.y}`) };
  });
  return { cells, ok: cells.every((c) => c.ok), outside };
}

/** The room's back corner on the floor. */
export const roomCorner = (tiles: number): WorldPoint => ({ px: TILE_HALF_W * tiles, py: TILE_HALF_W * tiles });

/** World-px middle of a wall cell. */
export function wallCell(tiles: number, right: boolean, at: number, row: number): WorldPoint {
  const c = roomCorner(tiles);
  return { px: c.px + (right ? 1 : -1) * TILE_HALF_W * (at + 0.5), py: c.py - TILE_HALF_H * (at + 0.5) + WALL_ROW * (row + 0.5) };
}

/** The point a drag moves: the middle of the thing's first cell. */
export function anchor(l: RoomLayoutData, p: RoomPlacedItem, infoOf: InfoOf): WorldPoint {
  if (p.layer === 'wall') {
    const c = cellsOf(p, infoOf)[0];
    return wallCell(l.tileSize, onRight(p), c.x, c.y);
  }
  const at = spot(l, p, infoOf);
  const c = squareTileToPx(at.x, at.y, l.tileSize);
  return { px: c.px, py: c.py + at.lift };
}

/** Puts a thing where its anchor is dragged to: a wall and its row, the top of other furniture, or the floor. */
export function moveTo(l: RoomLayoutData, p: RoomPlacedItem, to: WorldPoint, infoOf: InfoOf): void {
  const n = l.tileSize;
  if (p.layer === 'wall') {
    const corner = roomCorner(n);
    const right = to.px >= corner.px;
    const far = Math.abs(to.px - corner.px);
    const at = Math.floor(far / TILE_HALF_W);
    const row = Math.floor((to.py - (corner.py - far / 2)) / WALL_ROW);
    Object.assign(p, { x: right ? at : 0, y: right ? 0 : at, z: row + (infoOf(p)?.sizeY ?? 1) - 1, direction: right ? 'FL' : 'FR' });
    return;
  }
  if (p.layer === 'item' && infoOf(p)?.small) {
    const own = new Set(pile(l, p.seq));
    const bases = l.item
      .filter((o) => !own.has(o.seq) && (infoOf(o)?.top ?? 0) > 0)
      .map((o) => ({ o, at: spot(l, o, infoOf) }))
      .sort((a, b) => b.at.lift - a.at.lift || b.at.x + b.at.y - a.at.x - a.at.y); // what is seen in front first
    for (const { o, at } of bases) {
      const info = infoOf(o)!;
      const { w, h } = size(o, infoOf);
      for (let x = 0; x < w; x++) {
        for (let y = 0; y < h; y++) {
          const c = squareTileToPx(at.x + x, at.y + y, n);
          if (Math.abs(to.px - c.px) / TILE_HALF_W + Math.abs(to.py - c.py - at.lift - info.top) / TILE_HALF_H > 1) continue;
          Object.assign(p, { x, y, z: info.tall, on: o.seq });
          return;
        }
      }
    }
  }
  const t = squarePxToTile(to.px, to.py, n);
  Object.assign(p, { x: Math.round(t.tx), y: Math.round(t.ty), z: 0, on: undefined });
}

/** The tile under a point, inside the room. */
export function squareTileAt(at: WorldPoint, tiles: number): { x: number; y: number } {
  const t = squarePxToTile(at.px, at.py, tiles);
  const inside = (v: number) => Math.max(0, Math.min(tiles - 1, Math.round(v)));
  return { x: inside(t.tx), y: inside(t.ty) };
}

/** Turns a thing to its next direction; what stands on it keeps its place there and turns along [S] `RotateForChild` 0x29f0b50. */
export function turn(l: RoomLayoutData, p: RoomPlacedItem, infoOf: InfoOf): void {
  const was = dirIndex(p.direction);
  const turns = infoOf(p)?.turns;
  p.direction = turns === 4 ? DIRS[(was + 1) % 4] : turns === 2 && was === 3 ? 'FR' : 'FL';
  const across = ((was ^ dirIndex(p.direction)) & 1) === 1;
  for (const child of standingOn(l, p.seq)) {
    if (across) [child.x, child.y] = [child.y, child.x];
    turn(l, child, infoOf);
  }
}

/** Whether the ring's turn button works [S] `NaMyRoomEditLayer::ModifyInteriorObj` 0x20e7028. */
export const canTurn = (p: RoomPlacedItem, infoOf: InfoOf): boolean => p.layer !== 'wall' && [2, 4].includes(infoOf(p)?.turns ?? 0);

/** What keeps a room from being saved, in the original's words (1007 to 1009, 1019, 1311) [S] `CheckValidSaveRoom` 0x20e5490. */
export function saveProblem(l: RoomLayoutData, infoOf: InfoOf): string {
  const has = (kind: string) => all(l).some((p) => p.cd.slice(2, 4) === kind);
  const [door, diary] = [has('DO'), has('AB')];
  const taken = new Set(l.item.filter((p) => !p.on).flatMap((p) => cellsOf(p, infoOf).map((c) => `${c.x},${c.y}`)));
  if (l.tileSize ** 2 - taken.size <= 1) return 'Cannot place any more items. \nYou need at least 2 free squares.';
  if (l.groundLevel !== 'LEVEL_1') return door || diary ? 'You can place your diary, door items only on the first floor!' : '';
  if (door && diary) return '';
  return `Please place at least \n${door ? '1 diary' : diary ? '1 door' : '1 door and 1 diary'} in the room.`;
}

/** Radius of the ring around the selected thing, in points: 100, 79.5 or 65.5 [S] `CInObject::GetEditControlSize` 0x29eed70. */
export function ringSize(p: RoomPlacedItem, info: InteriorInfo | null): { name: 'big' | 'mid' | 'small'; r: number } {
  const [sx, sy] = [info?.sizeX ?? 1, info?.sizeY ?? 1];
  const area = p.layer === 'wall' ? (sx * 40 + 20) * (sx * 20 + sy * WALL_ROW + 10) : ((sx + sy) * 40 + 20) * ((info?.height ?? 0) + (sx + sy) * 20 + 10);
  return area > 39999 ? { name: 'big', r: 100 } : area > 19999 ? { name: 'mid', r: 79.5 } : { name: 'small', r: 65.5 };
}
