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
    if (!best) return [];
    gx = best.tx;
    gy = best.ty;
    if (sx === gx && sy === gy) return [];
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
