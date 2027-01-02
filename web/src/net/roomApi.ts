/**
 * Typed Cherry REST client for Phase 4 My Room, Room Editing, and Room Presets.
 * Static-confirmed [S] against Cherry internal/room/roomdecor.go & internal/lpn/roomparty.go.
 */

import { codeToId, itemAssetBasePath, itemCategoryFromId } from '../avatar/itemcode';

export type RoomDir = 'FR' | 'BR' | 'BL' | 'FL';

export interface RoomSurfaceRef {
  seq: string;
  cd: string;
  type: 'floorTile' | 'wallTile' | string;
}

export interface RoomPlacedItem {
  seq: string;
  cd: string;
  direction: RoomDir;
  x: number;
  y: number;
  z?: number;
  layer: 'floor' | 'wall' | 'item';
  /** The thing it stands on (`superpose` of that row on the wire); `x` and `y` then count from the back tile of that one. */
  on?: string;
}

export interface RoomLayoutData {
  groundLevel: string;
  tileSize: number;
  floor: RoomSurfaceRef;
  wall: RoomSurfaceRef;
  floorItem: RoomPlacedItem[];
  wallItem: RoomPlacedItem[];
  item: RoomPlacedItem[];
}

export interface RoomEnterResponse {
  roomInfo: RoomLayoutData;
  ownMaxGroundLevel: string;
  availMaxGroundLevel: string;
  name: string;
  hostAvatarId?: string;
}

export interface InteriorInventoryItem {
  seq: string;
  cd: string;
  price: number;
  grade: string;
  categoryCode: string;
}

export interface RoomPresetSlot {
  presetSeq: number;
  representImagePath: string;
  tileSize: number;
  openable: boolean;
}

export interface RoomSavePayload {
  groundLevel: string;
  deleteItems: number[];
  modifiedItems: Array<{
    seq: number;
    cd: string;
    x: number;
    y: number;
    z: number;
    direction: RoomDir;
    superpose?: { seq: number[] };
  }>;
  additionItems: Array<{
    seq: number;
    cd: string;
    x?: number;
    y?: number;
    z?: number;
    direction?: RoomDir;
    superpose?: { seq: number[] };
  }>;
}

export function isWallSurface(cd: string): boolean {
  return cd.length >= 4 && cd.slice(2, 4) === 'WA';
}

export function isFloorSurface(cd: string): boolean {
  return cd.length >= 4 && cd.slice(2, 4) === 'TI';
}

export function itemRoomLayer(cd: string): 'floor' | 'wall' | 'item' {
  if (cd.length < 4) return 'item';
  const cat = cd.slice(2, 4);
  if (cat === 'TD') return 'floor';
  if (cat === 'WD' || cat === 'DO' || cat === 'WI' || cat === 'BW') return 'wall';
  return 'item';
}

export function maxFloorNumber(levelStr?: string): number {
  const n = Number.parseInt(String(levelStr ?? '').replace(/^LEVEL_/, ''), 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(3, n) : 2;
}

function normalizePlaced(
  raw: Array<Record<string, unknown>> | undefined,
  layer: 'floor' | 'wall' | 'item',
): RoomPlacedItem[] {
  if (!Array.isArray(raw)) return [];
  const out: RoomPlacedItem[] = [];
  for (const r of raw) {
    const seq = String(r.seq ?? '');
    const cd = String(r.cd ?? '');
    if (!seq || !cd) continue;
    const rawDir = String(r.direction ?? 'FR').toUpperCase();
    const direction: RoomDir =
      rawDir === 'FR' || rawDir === 'BR' || rawDir === 'BL' || rawDir === 'FL' ? rawDir : 'FR';
    out.push({
      seq,
      cd,
      direction,
      x: Number(r.x ?? 0),
      y: Number(r.y ?? 0),
      z: layer === 'wall' ? Number(r.z ?? 3) : Number(r.z ?? 0),
      layer,
    });
  }
  return out;
}

/** Reads from the rows what stands on what [S] `NaRoutineLoadMyRoomJson::_MakeItem` 0x22889a8. */
function stack(items: RoomPlacedItem[], raw: unknown): RoomPlacedItem[] {
  const bySeq = new Map(items.map((p) => [p.seq, p]));
  for (const row of Array.isArray(raw) ? (raw as Array<{ seq?: unknown; superpose?: { seq?: unknown[] } }>) : []) {
    const base = bySeq.get(String(row.seq));
    for (const seq of base && Array.isArray(row.superpose?.seq) ? row.superpose.seq : []) {
      const child = bySeq.get(String(seq));
      let up: RoomPlacedItem | undefined = base;
      while (up && up !== child) up = up.on ? bySeq.get(up.on) : undefined;
      if (child && !child.on && !up) child.on = base!.seq; // never on itself, however long the way round
    }
  }
  return items;
}

function normalizeRoomInfo(raw: Record<string, unknown>, fallbackLevel: string): RoomLayoutData {
  const floorRaw = (raw.floor ?? {}) as Record<string, unknown>;
  const wallRaw = (raw.wall ?? {}) as Record<string, unknown>;
  return {
    groundLevel: String(raw.groundLevel ?? fallbackLevel),
    tileSize: Math.max(8, Math.min(54, Number(raw.tileSize ?? 12) || 12)),
    floor: {
      seq: String(floorRaw.seq ?? '0'),
      cd: String(floorRaw.cd ?? 'RUTI000EW'),
      type: 'floorTile',
    },
    wall: {
      seq: String(wallRaw.seq ?? '0'),
      cd: String(wallRaw.cd ?? 'RUWA000HR'),
      type: 'wallTile',
    },
    floorItem: normalizePlaced(raw.floorItem as Array<Record<string, unknown>>, 'floor'),
    wallItem: normalizePlaced(raw.wallItem as Array<Record<string, unknown>>, 'wall'),
    item: stack(normalizePlaced(raw.item as Array<Record<string, unknown>>, 'item'), raw.item),
  };
}

export function allPlacedItems(layout: RoomLayoutData): RoomPlacedItem[] {
  return [...layout.floorItem, ...layout.wallItem, ...layout.item];
}

/** Room Music Player items (`RUMP*`, attr 1 cat 34) [S] `NaMyRoomBaseScene::PlayInteriorBGM` 0x2283208. */
export function isRoomMusicItem(cd: string): boolean {
  const id = codeToId(cd);
  return id !== null && Math.floor(id / 100_000_000) === 1 && itemCategoryFromId(id) === 34;
}

/** Room Voice items (`RUVO*`, attr 1 cat 35) [S] `ArtsIn::CInObject::StartInteractionSound` 0x29f78ec. */
export function isRoomVoiceItem(cd: string): boolean {
  const id = codeToId(cd);
  return id !== null && Math.floor(id / 100_000_000) === 1 && itemCategoryFromId(id) === 35;
}

/**
 * Resolves the custom room BGM path (`<itemFolder>/BGM.ogg`) for placed category-34 items
 * (`NaMyRoomBaseScene::PlayInteriorBGM` 0x2283208 [S]). Keeps `currentPath` when it is still placed
 * so editing unrelated furniture does not restart the music.
 */
export function pickRoomMusicPath(
  layout: RoomLayoutData | null,
  currentPath = '',
  rng: () => number = Math.random,
): string {
  if (!layout) return '';
  const paths: string[] = [];
  for (const p of allPlacedItems(layout)) {
    if (!isRoomMusicItem(p.cd)) continue;
    const base = itemAssetBasePath(p.cd);
    if (base) paths.push(`${base}/BGM.ogg`);
  }
  if (paths.length === 0) return '';
  if (currentPath && paths.includes(currentPath)) return currentPath;
  const idx = Math.max(0, Math.min(paths.length - 1, Math.floor(rng() * paths.length)));
  return paths[idx];
}

/** One row as the original sends it [S] `AddJsonItemFromMapInObject` 0x1aeb30c. Without `superpose` the server would forget what stands on it. */
function saveRow(p: RoomPlacedItem, layout: RoomLayoutData): RoomSavePayload['modifiedItems'][number] {
  const seq = layout.item.filter((i) => i.on === p.seq).map((i) => Number(i.seq));
  return {
    seq: Number(p.seq),
    cd: p.cd,
    x: p.x,
    y: p.y,
    z: p.layer === 'wall' ? p.z ?? 3 : p.z ?? 0,
    direction: p.direction,
    ...(seq.length ? { superpose: { seq } } : {}),
  };
}

/**
 * Computes the exact Cherry `POST /v4/room/save/new` delta between an original saved layout
 * and the user's edited draft layout.
 */
export function buildRoomSavePayload(
  original: RoomLayoutData,
  draft: RoomLayoutData,
): RoomSavePayload {
  const origMap = new Map<string, RoomPlacedItem>();
  for (const p of allPlacedItems(original)) {
    origMap.set(p.seq, p);
  }
  const draftMap = new Map<string, RoomPlacedItem>();
  for (const p of allPlacedItems(draft)) {
    draftMap.set(p.seq, p);
  }

  const deleteItems: number[] = [];
  const modifiedItems: RoomSavePayload['modifiedItems'] = [];
  const additionItems: RoomSavePayload['additionItems'] = [];

  // Floor & wall tile swaps go in additionItems as bare {seq, cd} rows (roomdecor.go:395).
  if (draft.floor.seq !== original.floor.seq || draft.floor.cd !== original.floor.cd) {
    additionItems.push({ seq: Number(draft.floor.seq) || 0, cd: draft.floor.cd });
  }
  if (draft.wall.seq !== original.wall.seq || draft.wall.cd !== original.wall.cd) {
    additionItems.push({ seq: Number(draft.wall.seq) || 0, cd: draft.wall.cd });
  }

  for (const [seq, prev] of origMap) {
    const cur = draftMap.get(seq);
    if (!cur) {
      deleteItems.push(Number(seq));
    } else {
      const row = saveRow(cur, draft);
      if (JSON.stringify(row) !== JSON.stringify(saveRow(prev, original))) modifiedItems.push(row);
    }
  }

  for (const [seq, cur] of draftMap) {
    if (!origMap.has(seq)) additionItems.push(saveRow(cur, draft));
  }

  return {
    groundLevel: draft.groundLevel,
    deleteItems,
    modifiedItems,
    additionItems,
  };
}

async function roomJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'include', ...init });
  const text = await res.text();
  let parsed: { result?: T; errorMessage?: string; errorCode?: string } = {};
  try {
    parsed = JSON.parse(text) as { result?: T; errorMessage?: string; errorCode?: string };
  } catch {
    throw new Error(`HTTP ${res.status}`);
  }
  if (!res.ok) {
    throw new Error(parsed.errorMessage || parsed.errorCode || `HTTP ${res.status}`);
  }
  return parsed.result as T;
}

export async function fetchMyRoom(floor = 1): Promise<RoomEnterResponse> {
  const level = `LEVEL_${floor}`;
  const res = await roomJson<Record<string, unknown>>(`/v4/room/myroom/${level}`);
  return {
    roomInfo: normalizeRoomInfo((res.roomInfo ?? {}) as Record<string, unknown>, level),
    ownMaxGroundLevel: String(res.ownMaxGroundLevel ?? 'LEVEL_2'),
    availMaxGroundLevel: String(res.availMaxGroundLevel ?? 'LEVEL_2'),
    name: String(res.name ?? 'My Room'),
  };
}

export async function fetchFriendRoom(aid: string, floor = 1): Promise<RoomEnterResponse> {
  const level = `LEVEL_${floor}`;
  const res = await roomJson<Record<string, unknown>>(
    `/v4/room/enter/${encodeURIComponent(aid)}/${level}`,
  );
  return {
    roomInfo: normalizeRoomInfo((res.roomInfo ?? {}) as Record<string, unknown>, level),
    ownMaxGroundLevel: String(res.ownMaxGroundLevel ?? 'LEVEL_2'),
    availMaxGroundLevel: String(res.availMaxGroundLevel ?? 'LEVEL_2'),
    name: String(res.name ?? 'Avatar'),
    hostAvatarId: aid,
  };
}

export async function fetchRandomRoom(): Promise<RoomEnterResponse> {
  const res = await roomJson<Record<string, unknown>>('/v4/room/random');
  const hostAid = String(res.hostAvatarId ?? '');
  return {
    roomInfo: normalizeRoomInfo((res.room ?? {}) as Record<string, unknown>, 'LEVEL_1'),
    ownMaxGroundLevel: String(res.ownMaxGroundLevel ?? 'LEVEL_2'),
    availMaxGroundLevel: String(res.availMaxGroundLevel ?? 'LEVEL_2'),
    name: 'Avatar',
    hostAvatarId: hostAid,
  };
}

export async function fetchInteriorInventory(): Promise<InteriorInventoryItem[]> {
  const rows = await roomJson<InteriorInventoryItem[]>('/v4/inven/interior/items/all');
  return Array.isArray(rows) ? rows : [];
}

export async function fetchUsedByFloor(): Promise<string[][]> {
  const res = await roomJson<string[][]>('/v4/inven/use/list/interior/dividefloor');
  return Array.isArray(res) ? res : [];
}

export async function saveRoomLayout(payload: RoomSavePayload): Promise<boolean> {
  const res = await roomJson<boolean>('/v4/room/save/new', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return Boolean(res);
}

export async function fetchRoomPresets(): Promise<{
  availableSlotCount: number;
  slots: RoomPresetSlot[];
}> {
  const res = await roomJson<{ availableSlotCount?: number; slots?: RoomPresetSlot[] }>(
    '/v4/room/preset/list',
  );
  return {
    availableSlotCount: res?.availableSlotCount ?? 9,
    slots: Array.isArray(res?.slots) ? res.slots : [],
  };
}

export async function saveRoomPreset(slot: number, layout: RoomLayoutData, thumbnailBase64?: string | null): Promise<boolean> {
  const additionItems: RoomSavePayload['additionItems'] = [];
  if (Number(layout.floor.seq) > 0) {
    additionItems.push({ seq: Number(layout.floor.seq), cd: layout.floor.cd });
  }
  if (Number(layout.wall.seq) > 0) {
    additionItems.push({ seq: Number(layout.wall.seq), cd: layout.wall.cd });
  }
  for (const p of allPlacedItems(layout)) additionItems.push(saveRow(p, layout));
  const payload = {
    groundLevel: layout.groundLevel,
    tileSize: layout.tileSize,
    representImagePath: '',
    deleteItems: [],
    modifiedItems: [],
    additionItems,
  };
  const res = await roomJson<boolean>(`/api/room/preset/save/${slot}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload, thumbnail: thumbnailBase64 || '' }),
  });
  return Boolean(res);
}

export async function loadRoomPreset(slot: number, groundLevel: string): Promise<RoomLayoutData> {
  const res = await roomJson<Record<string, unknown>>(`/v4/room/preset/find/${slot}`);
  return normalizeRoomInfo(res ?? {}, groundLevel);
}

export async function removeRoomPreset(slot: number): Promise<void> {
  await roomJson(`/v4/room/preset/remove/${slot}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'null' });
}
