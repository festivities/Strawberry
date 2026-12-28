/**
 * 1:1 LINE PLAY isometric tile projection and bounded A* pathfinder.
 * Verified [S] against Cherry internal/lpn/garden.go (gardenPx, N=60):
 *   px = 40 * (60 + tx - ty)
 *   py = 20 * (119 - tx - ty)
 * Tile diamond size = 80px wide × 40px tall; Cocos2d-x Y-up world pixels.
 */

export const GARDEN_GRID_N = 60;
export const TILE_HALF_W = 40;
export const TILE_HALF_H = 20;

/**
 * Native walk speed in world px/s, identical for every actor in Garden, Room and Square.
 * [S] `SbActor::SbActor` (0x2b1e614) stores step time 0.02f; `SbActor::GetSpeedFromNextPos` (0x2b1d4fc)
 * returns `dist / 5 * 0.02` seconds, so 5 px every 20 ms.
 */
export const WALK_SPEED = 250;

/** World avatars are drawn at full rig scale ([S] `NaGardenActorManager::InitHero` 0x1f478d4, `AddHeroToWorld_2_0` 0x18fe9cc). */
export const AVATAR_SCALE = 1;

/** Height of the standing avatar rig in world px, used to place bubbles and tap boxes. */
export const AVATAR_HEIGHT = 190;

/**
 * CSS px per world px at the native default camera zoom of 1.0. The original renders a 640-wide portrait design
 * resolution: fixed width up to aspect 0.67, else show-all 640x960 ([S] `AppDelegate::applicationDidFinishLaunching`).
 */
export function nativeScale(width: number, height: number): number {
  return width / height <= 0.67 ? width / 640 : Math.min(width / 640, height / 960);
}

/** Facing 0 right-front, 1 right-back, 2 left-back, 3 left-front ([S] `SbActor::CalcDir4WithTargetPos` 0x2b1ec10). */
export type Dir4 = 0 | 1 | 2 | 3;

export function dir4(dx: number, dy: number): Dir4 {
  if (dx > 0) return dy > 0 ? 1 : 0;
  return dy > 0 ? 2 : 3;
}

export interface WorldPoint {
  px: number;
  py: number;
}

export interface TileCoord {
  tx: number;
  ty: number;
}

export function gardenTileToPx(tx: number, ty: number): WorldPoint {
  return squareTileToPx(tx, ty, GARDEN_GRID_N);
}

export function gardenPxToTile(px: number, py: number): TileCoord {
  return squarePxToTile(px, py, GARDEN_GRID_N);
}

/**
 * General LINE PLAY Square / Garden isometric tile-to-pixel projection (Cocos2d Y-up).
 * Verified [S] against Cherry internal/lpn/squares.go (Square.spawnPx):
 *   px = 40 * (mapSize + tx - ty)
 *   py = 20 * (2 * mapSize - 1 - tx - ty)
 */
export function squareTileToPx(tx: number, ty: number, mapSize: number): WorldPoint {
  return {
    px: TILE_HALF_W * (mapSize + tx - ty),
    py: TILE_HALF_H * (mapSize * 2 - 1 - tx - ty),
  };
}

export function squarePxToTile(px: number, py: number, mapSize: number): TileCoord {
  const diff = px / TILE_HALF_W - mapSize; // tx - ty
  const sum = mapSize * 2 - 1 - py / TILE_HALF_H; // tx + ty
  return {
    tx: 0.5 * (sum + diff),
    ty: 0.5 * (sum - diff),
  };
}

export function tileKey(tx: number, ty: number): number {
  return tx * 256 + ty;
}

/**
 * Bounded 8-directional A* pathfinder on the Garden tile grid.
 * Returns a list of integer tiles from the next step after `start` to `goal` (inclusive).
 */
export function findTilePath(
  start: TileCoord,
  goal: TileCoord,
  blocked: ReadonlySet<number>,
  bounds: { minX: number; maxX: number; minY: number; maxY: number } = {
    minX: 16,
    maxX: 48,
    minY: 20,
    maxY: 50,
  },
  maxExpansions = 600,
): TileCoord[] {
  const sx = Math.max(bounds.minX, Math.min(bounds.maxX, Math.round(start.tx)));
  const sy = Math.max(bounds.minY, Math.min(bounds.maxY, Math.round(start.ty)));
  let gx = Math.max(bounds.minX, Math.min(bounds.maxX, Math.round(goal.tx)));
  let gy = Math.max(bounds.minY, Math.min(bounds.maxY, Math.round(goal.ty)));

  if (sx === gx && sy === gy) return [];

  // If clicked tile is blocked, pick the nearest unblocked neighbor so tapping an NPC walks right next to it.
  if (blocked.has(tileKey(gx, gy))) {
    let best: TileCoord | null = null;
    let bestDist = Infinity;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const nx = gx + dx;
        const ny = gy + dy;
        if (nx < bounds.minX || nx > bounds.maxX || ny < bounds.minY || ny > bounds.maxY) continue;
        if (blocked.has(tileKey(nx, ny))) continue;
        const d = Math.hypot(nx - sx, ny - sy) + Math.hypot(dx, dy) * 0.2;
        if (d < bestDist) {
          bestDist = d;
          best = { tx: nx, ty: ny };
        }
      }
    }
    // Deep inside a building there is no free neighbour: the search below then ends at the closest tile it reaches.
    if (best) {
      gx = best.tx;
      gy = best.ty;
      if (sx === gx && sy === gy) return [];
    }
  }

  const startKey = tileKey(sx, sy);
  const goalKey = tileKey(gx, gy);

  const gScore = new Map<number, number>([[startKey, 0]]);
  const cameFrom = new Map<number, number>();
  const closed = new Set<number>();
  const open: Array<{ key: number; tx: number; ty: number; f: number }> = [
    { key: startKey, tx: sx, ty: sy, f: Math.hypot(gx - sx, gy - sy) },
  ];

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [1, -1, 1.414],
    [-1, 1, 1.414],
    [-1, -1, 1.414],
  ] as const;

  let expansions = 0;
  let closestKey = startKey;
  let closestDist = Math.hypot(gx - sx, gy - sy);

  while (open.length > 0 && expansions < maxExpansions) {
    expansions++;
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const cur = open.splice(bestIdx, 1)[0];
    if (cur.key === goalKey) {
      closestKey = cur.key;
      break;
    }
    if (closed.has(cur.key)) continue;
    closed.add(cur.key);

    const distToGoal = Math.hypot(gx - cur.tx, gy - cur.ty);
    if (distToGoal < closestDist) {
      closestDist = distToGoal;
      closestKey = cur.key;
    }

    const curG = gScore.get(cur.key) ?? 0;
    for (const [dx, dy, cost] of dirs) {
      const nx = cur.tx + dx;
      const ny = cur.ty + dy;
      if (nx < bounds.minX || nx > bounds.maxX || ny < bounds.minY || ny > bounds.maxY) continue;
      const nKey = tileKey(nx, ny);
      if (closed.has(nKey) || blocked.has(nKey)) continue;
      // Avoid diagonal corner cutting through blocked tiles
      if (dx !== 0 && dy !== 0) {
        if (blocked.has(tileKey(cur.tx + dx, cur.ty)) || blocked.has(tileKey(cur.tx, cur.ty + dy))) {
          continue;
        }
      }
      const nextG = curG + cost;
      if (nextG < (gScore.get(nKey) ?? Infinity)) {
        gScore.set(nKey, nextG);
        cameFrom.set(nKey, cur.key);
        open.push({ key: nKey, tx: nx, ty: ny, f: nextG + Math.hypot(gx - nx, gy - ny) });
      }
    }
  }

  if (closestKey === startKey) return [];
  const path: TileCoord[] = [];
  let trace: number | undefined = closestKey;
  while (trace !== undefined && trace !== startKey) {
    const tx = Math.floor(trace / 256);
    const ty = trace % 256;
    path.push({ tx, ty });
    trace = cameFrom.get(trace);
  }
  path.reverse();
  return path;
}

/** True when the straight tile segment a-b crosses no blocked tile. */
export function lineClear(a: TileCoord, b: TileCoord, blocked: ReadonlySet<number>): boolean {
  const steps = Math.ceil(Math.max(Math.abs(b.tx - a.tx), Math.abs(b.ty - a.ty)) * 4);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const key = tileKey(Math.round(a.tx + (b.tx - a.tx) * t), Math.round(a.ty + (b.ty - a.ty) * t));
    if (blocked.has(key)) return false;
  }
  return true;
}

/**
 * Collapses a tile path into the fewest straight walkable segments, as the original does before walking
 * ([S] `MpPathManager::ToSimplifyPathFind_LineCollision` 0x2ba9fbc).
 */
export function simplifyPath(start: TileCoord, path: TileCoord[], blocked: ReadonlySet<number>): TileCoord[] {
  const out: TileCoord[] = [];
  let from = start;
  for (let i = 0; i < path.length; ) {
    let far = i;
    for (let j = path.length - 1; j > i; j--) {
      if (lineClear(from, path[j], blocked)) {
        far = j;
        break;
      }
    }
    out.push(path[far]);
    from = path[far];
    i = far + 1;
  }
  return out;
}

/** Tiles an object stands on: its back corner and its front corner. */
export interface TileBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Objects from back to front [S] `MpObjManager::DepthSort` 0x2bd50f0, `SortInteriorObj` 0x2bd3860: put in one by one, first
 * by their back corners, then each before the first one that stands in front of it (`MpIObj::IsBackMpIObj` 0x2ba587c and
 * 0x2ba58d8). By the tile's number alone a long thing beside a big one would cover it.
 */
export function depthSort<T>(items: readonly T[], box: (item: T) => TileBox): T[] {
  type Entry = { item: T; b: TileBox };
  const put = (list: Entry[], e: Entry, inFront: (o: TileBox) => boolean) => {
    const at = list.findIndex((o) => inFront(o.b));
    list.splice(at < 0 ? list.length : at, 0, e);
  };
  const byCorner: Entry[] = [];
  for (const item of items) {
    const b = box(item);
    put(byCorner, { item, b }, (o) => o.x0 + o.y0 >= b.x0 + b.y0);
  }
  const sorted: Entry[] = [];
  for (const e of byCorner) {
    const { b } = e;
    put(sorted, e, (o) => o.x0 + o.y0 > b.x1 + b.y1 || (o.x1 + o.y1 >= b.x0 + b.y0 && o.x1 >= b.x0 && o.y1 >= b.y0));
  }
  return sorted.map((e) => e.item);
}
