/**
 * Typed Cherry REST client for Phase 1 Dress Up features:
 * Avatar Creation, Closet, Styling Slots, Face Shop, and Colorant Dye.
 */

import type { DyeTone } from '../avatar/colors';
import { api } from './gameApi';

export interface CreationSetItem {
  cd: string;
  name: string;
  imgPath: string;
  elementCodes: string[];
}

export interface CreationSexCatalog {
  [key: string]: unknown;
  DRESS?: Array<{ cd: string }>;
  SET?: { items: CreationSetItem[] };
}

export interface CreationCatalogResponse {
  M: CreationSexCatalog;
  F: CreationSexCatalog;
  A: CreationSexCatalog;
}

export interface AvatarItemRow {
  cd: string;
  invenSeq?: string | number;
  dyeType?: number;
  colorAndTransparencies?: DyeTone[];
}

export interface AvatarInfo {
  avatarId: string;
  name: string;
  gender: 'MALE' | 'FEMALE' | 'ANIMAL' | string;
  skin: string;
  country?: string;
  avatarCode?: string;
  items: AvatarItemRow[];
}

export interface ClosetInventoryItem {
  itemCode: string;
  invenSeq: string;
  count: number;
  price: number;
  grade: string;
  dyeType: number;
  colorAndTransparencies?: DyeTone[];
}

export interface ClosetResponse {
  basicFaceList: Array<{ itemCode: string }>;
  inventoryList: ClosetInventoryItem[];
}

export interface StyleSlotItem {
  itemCode: string;
  inventorySeq: string;
  dyeType: number;
  colorAndTransparencies?: DyeTone[];
}

export interface StyleSlot {
  slotId: number;
  bookmarkYn: boolean;
  styleName: string;
  styleSlotItems: StyleSlotItem[];
  itemDeleteYn: boolean;
}

export interface StyleSlotListResponse {
  totalSlotCount: number;
  usedSlotCount: number;
  maxSlotCount: number;
  price: number;
  coinUnit: string;
  styleSlotResponses: StyleSlot[];
}

export interface FaceShopData {
  avatarType: string;
  [key: string]: unknown;
}

export interface DyeShopItem {
  itemNo: number;
  itemName: string;
  coinUnit: string;
  price: number;
  count: number;
  image1Path: string;
  bleach: boolean;
  dyeItemType: 'SINGLE' | 'RANDOM' | 'CUSTOM';
  dyeItemColorList: Array<{ colorCode: string; prob: number }>;
}

export interface DyeBaseItem {
  invenSeq: string;
  itemCode: string;
  categoryCode: string;
  dyeType: number;
  colorAndTransparencies?: DyeTone[];
}

async function cherryJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const text = await resp.text();
  let parsed: { result?: T; errorCode?: string; errorMessage?: string } = {};
  try {
    parsed = JSON.parse(text) as { result?: T; errorCode?: string; errorMessage?: string };
  } catch {
    throw new Error(`HTTP ${resp.status} from ${url}`);
  }
  if (!resp.ok) {
    throw new Error(parsed.errorMessage || parsed.errorCode || `HTTP ${resp.status}`);
  }
  return parsed.result as T;
}

export async function fetchCreationCatalog(): Promise<CreationCatalogResponse> {
  return cherryJson<CreationCatalogResponse>('/v4/create/all/items', { method: 'GET' });
}

export async function createAvatar(req: {
  name: string;
  avatarType: 'F' | 'M' | 'A';
  nationCode: string;
  skinColor: string;
  itemCodes: string[];
}): Promise<AvatarInfo> {
  return cherryJson<AvatarInfo>('/v4/create/avatar', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export async function completeAvatarCreation(): Promise<{ status: boolean; rewardCoin: number }> {
  return cherryJson<{ status: boolean; rewardCoin: number }>('/v4/create/complete', {
    method: 'POST',
    body: '{}',
  });
}

export async function fetchAvatarInfo(aid: string): Promise<AvatarInfo> {
  return cherryJson<AvatarInfo>(`/v4/avatar/${encodeURIComponent(aid)}`, { method: 'GET' });
}

export async function fetchCoinBalance(coinUnit: 'GEM' | 'CASH' = 'GEM'): Promise<number> {
  const res = await cherryJson<{ totalCoinBalance?: number }>(
    `/v4/coin/balance?coinUnit=${coinUnit}`,
    { method: 'GET' },
  );
  return res?.totalCoinBalance ?? 0;
}

export async function fetchClosetItems(): Promise<ClosetResponse> {
  return cherryJson<ClosetResponse>('/v4/inven/closet/items/all', {
    method: 'POST',
    body: '{}',
  });
}

export async function saveAvatarOutfit(
  items: Array<{ itemCode: string; invenSeq?: number }>,
): Promise<AvatarInfo> {
  return cherryJson<AvatarInfo>('/v4/avatar/save/v2', {
    method: 'PUT',
    body: JSON.stringify(items),
  });
}

export async function fetchStyleSlots(): Promise<StyleSlotListResponse> {
  return cherryJson<StyleSlotListResponse>('/v4/style/slot/list', { method: 'GET' });
}

export async function saveStyleSlot(
  styleName: string,
  items: Array<{ itemCode: string; inventorySeq: number }>,
): Promise<StyleSlotListResponse> {
  return cherryJson<StyleSlotListResponse>('/v4/style/slot/save', {
    method: 'POST',
    body: JSON.stringify({ styleName, items }),
  });
}

export async function modifyStyleSlot(
  slotId: number,
  styleName: string,
  items: Array<{ itemCode: string; inventorySeq: number }>,
): Promise<StyleSlotListResponse> {
  return cherryJson<StyleSlotListResponse>('/v4/style/slot/modify', {
    method: 'POST',
    body: JSON.stringify({ slotId, styleName, items }),
  });
}

export async function purchaseStyleSlot(
  coinUnit: string,
  price: number,
): Promise<StyleSlotListResponse & { balance?: number; balanceUnit?: string }> {
  return cherryJson<StyleSlotListResponse & { balance?: number; balanceUnit?: string }>('/v4/style/slot/purchase', {
    method: 'POST',
    body: JSON.stringify({ coinUnit, price }),
  });
}

export async function deleteStyleSlot(slotId: number): Promise<void> {
  await cherryJson(`/v4/style/slot/delete/${slotId}`, {
    method: 'POST',
    body: 'null',
  });
}

export async function bookmarkStyleSlot(slotId: number): Promise<void> {
  await cherryJson(`/v4/style/slot/bookmark/${slotId}`, {
    method: 'POST',
    body: 'null',
  });
}

export async function fetchFaceShop(): Promise<FaceShopData> {
  return cherryJson<FaceShopData>('/v4/faceshop/v2/shop/1?shopLocation=HOME', { method: 'GET' });
}

export async function purchaseFaceShop(
  saveItemList: Array<{ itemCode: string; invenSeq?: number }>,
  invenItemList: string[] = [],
): Promise<AvatarInfo> {
  return api<AvatarInfo>('/v4/faceshop/saveAndPurchase/v2', { saveItemList, invenItemList });
}

export async function fetchDyeShop(): Promise<{ list: Record<string, DyeShopItem[]> }> {
  return cherryJson('/v4/shop/dye/item/list', { method: 'GET' });
}

export async function fetchDyeInventory(): Promise<Record<string, DyeShopItem[]>> {
  return cherryJson('/v4/inven/dye/item/list', { method: 'GET' });
}

export async function fetchDyePalette(): Promise<string[]> {
  return cherryJson('/v4/shop/dye/preview', { method: 'GET' });
}

export async function fetchDyeBaseItems(): Promise<Record<string, DyeBaseItem[]>> {
  return cherryJson('/v4/inven/closet/baseitem', { method: 'GET' });
}

export async function buyDyeItem(itemNo: number, price: number): Promise<{ balance: number }> {
  return cherryJson('/v4/purchase/dye/item', {
    method: 'POST',
    body: JSON.stringify({ coinUnit: 'GEM', itemNo, itemCount: 1, price }),
  });
}

export async function applyDyeItem(req: {
  itemNo: number;
  invenSeq: number;
  selectedLayer: boolean[];
  transparency: number;
  custom: boolean;
  colorCode: string;
}): Promise<{ count: number; colorCode: string[] }> {
  return cherryJson('/v4/inven/dye/item/use/custom', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}
