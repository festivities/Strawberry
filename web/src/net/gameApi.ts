/** Cherry REST calls behind the MENU: shops, gacha, mailbox, news, diary, guestbook and settings. */

import type { StyleSlot } from './avatarApi';
import { clearShopCaches, clearTileShopCaches } from './shopCache';

/** The original's wording by Cherry error code (strings 2023, 2024, 8164). */
const MESSAGES: Record<string, string> = {
  '60001': 'Not enough gems.',
  '71001': 'Not enough gems.',
  '61001': 'Incorrect purchase information.\nPlease try again.',
  '61003': 'The shop has been updated.\nPlease visit the shop again.',
  '61009': 'Item already purchased.',
  // Recycle, strings 1028 and 1052
  '50001': 'There has been a change \nto the refund price of the items \nyou wish to recycle. \nPlease try again! ',
  '50024': 'This item cannot be recycled \nas it is in use. ',
  // Diary, strings 3057, 4048, 3066
  '10001': 'This is a diary of a deleted avatar.',
  '200002': 'This diary cannot be displayed.',
  '210001': 'This diary cannot be displayed.',
  '200003': 'This diary has been deleted.',
  // Circle, strings 5241 to 5273
  '190002': 'This avatar cannot be invited.',
  '190201': 'This application is no longer valid.',
  '190202': 'This avatar currently belongs to another Circle.',
  '190208': 'This avatar has already been invited.',
  '190215': 'When you leave a Circle, you will not be able to apply to or start a new one for 24 hours. Please wait a while and try again.',
  '19500': 'You cannot write \nin this diary’s guestbook.',
  '190212': 'Avatar rights have changed. Double-check that you have permission to do this and try again.',
};

/** `message` is empty when the original has no wording for the code: `errorText` then shows its general one. */
export class ApiError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(MESSAGES[code] ?? '');
    this.code = code;
  }
}

/** GET without `body`, POST with one (`null` is sent as the JSON null the original sends). */
export async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const resp = await fetch(path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    credentials: 'same-origin',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  let parsed: { result?: T & { errorCode?: string }; errorCode?: string } | null = null;
  try {
    parsed = await resp.json();
  } catch {
    // Not Cherry's JSON: a proxy error page.
  }
  if (!resp.ok || !parsed) {
    const code = parsed?.errorCode ?? `http ${resp.status}`;
    if (code === '61003') clearShopCaches();
    throw new ApiError(code);
  }
  const code = parsed.result && typeof parsed.result === 'object' ? parsed.result.errorCode : undefined;
  if (code) {
    if (code === '61003') clearShopCaches();
    throw new ApiError(code); // gift/send reports refusals inside a 200
  }
  return parsed.result as T;
}

export interface ShopRow {
  itemCode: string;
  name: string;
  price: number;
  discountedPrice: number;
  paymentType: 'GEM' | 'CASH';
  sellingIconType: string;
  specialEffects?: string;
  sellingEnd?: string;
  soldout: boolean;
  selling: boolean;
  existInven?: boolean;
  inUseYn?: boolean;
  invenSeq?: string;
  roomSize?: number;
  petSkinCode?: string;
  description?: string;
  elementItemCodes?: string[];
}

const items = async (path: string): Promise<ShopRow[]> => (await api<{ items: ShopRow[] }>(path)).items ?? [];

export const fashionItems = (tab: string) => items(`/v4/shop/fashion/itemlist/${tab}?isFull=false&paymentType=ALL`);
export const interiorItems = (tab: string) => items(`/v4/shop/interior/itemlist/${tab}`);
export const petItems = (tab: string) => items(`/v4/shop/interior/petitemlist/${tab}`);
export const dyeBaseShopItems = () => items('/v4/shop/dye/baseitem/list/DRESS/ALL');
export const giftItems = (kind: 'DRESS' | 'ROOM') => items(`/v4/shop/gift/list/${kind}/ALL`);
export const remodelItems = (kind: string) => items(`/v4/shop/interior/remodelingroomlist/${kind}?isFull=false`);
/** `[S]` `NaDispatcherRoom::ReqRoomGroundLevelStatus` 0x1b95490 (`GET /v4/room/groundlevel/status/<aid>`). */
export const roomGroundLevelStatus = (aid: string) =>
  api<{ ownMaxGroundLevel: string }>(`/v4/room/groundlevel/status/${encodeURIComponent(aid)}`);
/** `[S]` `NaDispatcherRoom::ReqApplyRemodeling` 0x1b952f0 (`GET /v4/room/inventory/change/<invenSeq>`). */
export const applyRemodel = async (invenSeq: string): Promise<boolean> => {
  const res = await api<boolean>(`/v4/room/inventory/change/${encodeURIComponent(invenSeq)}`);
  if (res === true) clearTileShopCaches();
  return res === true;
};
/** The shop answers 404 when no set is on sale. */
export const roomSets = () =>
  items('/v4/shop/interior/setitems/list?isFull=true').catch((err) => {
    if (err instanceof ApiError && (err.code === '404' || err.code === 'http 404')) return [] as ShopRow[];
    throw err;
  });

export interface WornRow extends ShopRow {
  selling: boolean;
}

export const wornItems = async (aid: string): Promise<WornRow[]> => (await api<WornRow[] | null>(`/v4/avatar/wearitem/${aid}/en`)) ?? [];

export interface StyleMagazine {
  /** The viewer's own. */
  editableYn: boolean;
  wearItemViewableYn: boolean;
  magazineAvatarGender: string;
  magazineAvatarSkin: string;
  basicFaceList: Array<{ itemCode: string }>;
  styleSlotResponses: StyleSlot[];
}

export const styleMagazine = (aid: string): Promise<StyleMagazine> => api(`/v4/style/magazine/list/${aid}`);
export const styleMagazineItems = async (aid: string, slot: number): Promise<WornRow[]> =>
  (await api<WornRow[] | null>(`/v4/style/magazine/wearitem/${aid}/${slot}`)) ?? [];
/** Replaces the whole choice. */
export const saveMagazine = (slots: number[]) => api('/v4/style/magazine/save', slots);

/** What a row costs now: a daily deal charges its discounted price. */
export const priceOf = (r: ShopRow): number => (r.discountedPrice > 0 && r.discountedPrice < r.price ? r.discountedPrice : r.price);

/** Buys rows of one shop. Cherry takes one currency per purchase, so Gems and Cash go separately. */
export async function buyRows(shop: 'dress' | 'interior', rows: ShopRow[]): Promise<void> {
  let bought = false;
  try {
    for (const coinUnit of ['GEM', 'CASH'] as const) {
      const part = rows.filter((r) => (r.paymentType === 'CASH' ? 'CASH' : 'GEM') === coinUnit);
      if (part.length === 0) continue;
      try {
        await api(`/v4/purchase/${shop}/buy`, {
          coinUnit,
          items: part.map((r) => ({ itemCode: r.itemCode, price: priceOf(r) })),
        });
        bought = true;
      } catch (err) {
        if (coinUnit === 'CASH' && err instanceof ApiError && err.code === '60001') throw new Error('Not enough Cash.');
        throw err;
      }
    }
  } finally {
    if (bought) clearTileShopCaches();
  }
}

export const buySet = async (r: ShopRow) => {
  const res = await api('/v4/purchase/set/buy', {
    itemType: 'ROOM',
    setitemCode: r.itemCode,
    price: r.price,
    coinUnit: 'GEM',
    items: (r.elementItemCodes ?? []).map((itemCode) => ({ itemCode })),
  });
  clearTileShopCaches();
  return res;
};

export const sendGift = async (aid: string, r: ShopRow, giftMessage: string) => {
  const res = await api('/v4/gift/send', {
    receiveUser: { aid },
    coinUnit: 'GEM',
    giftMessage,
    items: [{ itemCode: r.itemCode, price: priceOf(r) }],
  });
  clearTileShopCaches();
  return res;
};

export interface GachaRow {
  gachaId: number;
  gachaName: string;
  gachaDesc: string;
  itemCode: string;
  gachaMainBannerImageUrl: string;
  price: number;
  discountedPrice: number;
  bundleGachaQuantity: number;
  bundlePrice: number;
  bundleDiscountedPrice: number;
}

/** What one play or a bundle costs now; an Avatar Birthday lowers both for a week. */
export const gachaCost = (g: GachaRow, bundle: boolean): { price: number; was: number } => {
  const [was, low] = bundle ? [g.bundlePrice, g.bundleDiscountedPrice] : [g.price, g.discountedPrice];
  return { price: low > 0 && low < was ? low : was, was };
};

export interface GachaReward {
  itemCode: string;
  itemName: string;
  /** False for an item already owned, which pays `rewardedCoin` Gems back. */
  rewarded: boolean;
  rewardedCoin: string;
  grade: string;
}

export const gachaList = async (): Promise<GachaRow[]> =>
  (await api<{ items: GachaRow[] }>('/v4/shop/gachaList2/top/all')).items ?? [];

export interface GachaItem {
  itemCode: string;
  grade: string;
  /** Owned already. */
  gather: boolean;
}

/** What a machine holds, in the order of its Item List. */
export const gachaItems = async (id: number): Promise<GachaItem[]> =>
  (await api<{ items: Array<{ collection?: { collectionItems?: GachaItem[] } }> }>(`/v4/shop/gacha/detail/target/${id}`)).items[0]?.collection?.collectionItems ?? [];

export async function playGacha(g: GachaRow, bundle: boolean): Promise<GachaReward[]> {
  if (!bundle) {
    const one = await api<GachaReward>('/v4/purchase/gacha/coin', { gachaId: g.gachaId, price: gachaCost(g, false).price });
    clearTileShopCaches();
    return [one];
  }
  const reply = await api<{ gachaRewardLogs: GachaReward[] }>('/v4/purchase/gacha/multi', {
    gachaId: g.gachaId,
    price: gachaCost(g, true).price,
  });
  clearTileShopCaches();
  return reply.gachaRewardLogs;
}

export interface MailRow {
  postSeq: string;
  postType: 'gem' | 'cash' | 'voucher' | 'item';
  productData: string;
  productDataDetail: string;
  title: string;
  content: string;
  sent: string;
  /** Epoch milliseconds; the server drops the gift then. */
  expireDate: string;
  senderAvatar: { name: string };
}

export const mailList = async (): Promise<MailRow[]> => (await api<{ items: MailRow[] }>('/v4/postbox/list')).items ?? [];
export const receiveMail = async (seq: string) => {
  const res = await api(`/v4/postbox/receive/${seq}`, null);
  clearTileShopCaches();
  return res;
};

/** What a News entry tells, all optional: each type fills its own (Cherry `internal/web/news.go`). */
export interface NewsData {
  avatarId?: string;
  name?: string;
  /** Empty for a player without a photo. */
  obsProfileImagePath?: string;
  badgeIcon?: string;
  /** Number of the Diary entry or guestbook message it is about. */
  giftBoxId?: string;
  message?: string;
  imageUrl?: string;
  imageLocationType?: string;
  imageTypeKind?: string;
  petName?: string;
  circleId?: string;
  circleName?: string;
  scrapAvatarName?: string;
  scrapAvatarProfileImageUrl?: string;
  scrapAvatarObsProfileImageUrl?: string;
  scrapAvatarDiaryDate?: string;
  scrapAvatarContent?: string;
  scrapAvatarImageUrl?: string;
  scrapAvatarImageLocationType?: string;
  scrapAvatarStatus?: string;
  // banners and hot posts
  linkType?: string;
  link?: string;
  flag?: string;
  image?: string;
  bannerId?: number;
  description?: string;
  categoryTypeNm?: string;
  icnImage?: string;
  showEndingNotiYn?: string;
  eventPeriodStartYmdt?: number;
  eventPeriodEndYmdt?: number;
}
export interface NewsEntry {
  type: string;
  regDate: string;
  refId: string;
  heartReceivable: boolean;
  data: NewsData;
}

/** The feed, the notifications behind the bell, and how many of those (the first ones) are new. */
export async function loadNews(): Promise<{ feed: NewsEntry[]; alerts: NewsEntry[]; fresh: number }> {
  type Raw = Omit<NewsEntry, 'data'> & { data: string };
  const r = await api<{ newsList?: Raw[]; alertList?: Raw[]; newAlertCount?: number }>('/v4/noti/lists?timestamp=0&deviceType=Android');
  const read = (list: Raw[] = []): NewsEntry[] =>
    list.map((n) => {
      let data: NewsData = {};
      try {
        data = (JSON.parse(n.data) as NewsData | null) ?? {};
      } catch {
        // A row without data still shows its text.
      }
      return { ...n, data };
    });
  return { feed: read(r.newsList), alerts: read(r.alertList), fresh: r.newAlertCount ?? 0 };
}
/** Put out the red dots [S] `ReloadNewsList` 0x228f13c and `ResetAlerCount` 0x21e2434. */
export const newsRead = () => api('/v4/r/badge/reset/NEWS', null);
export const alertsRead = () => api('/v4/r/badge/reset/ALERT', null);
export const bannerSeen = (id: number) => api(`/v4/noti/banner/view/${id}`);

/** A pack of Face Shop tickets (Cherry `handleVoucherProductList`). */
export interface TicketPack {
  productCode: string;
  productName: string;
  voucherGiveCount: number;
  baseDiscountPercentage: number;
  standardPrice: number;
  finalPrice: number;
  paymentType: 'GEM' | 'CASH';
  cpId: string;
}
export const faceTickets = async (): Promise<number> => (await api<{ voucherCount: number }>('/v4/voucher/own/count/faceshop')).voucherCount ?? 0;
export const ticketPacks = async (): Promise<TicketPack[]> => (await api<TicketPack[] | null>('/v4/voucher/product/list/faceshop')) ?? [];
export const buyTickets = (p: TicketPack) =>
  api('/v4/voucher/purchase', { language: 'en', deviceType: 'Android', coinUnit: p.paymentType, productCode: p.productCode, price: p.finalPrice, cpId: p.cpId });

export interface HeartSender {
  avatarId: string;
  name: string;
  obsProfileImagePath: string;
  /** A Heart can go back now. */
  heartReceivable: boolean;
}
export const heartSenders = (aid: string): Promise<HeartSender[]> => api<HeartSender[]>(`/v4/noti/heart/receive/list/${aid}`);

/** One row of the Event list (`ResEventMenuList` 0x1c14310). `linkType` is a MENU link such as `goSomewhere(gachaShop)`. */
export interface EventRow {
  title: string;
  description: string;
  image: string;
  eventPeriodTxt: string;
  linkType: string;
}

/** Tips have the shape of events. */
export const tipList = async (): Promise<EventRow[]> =>
  (await api<EventRow[] | null>('/v4/cherrytip/list/1/Android')) ?? [];
export const eventList = async (): Promise<EventRow[]> =>
  (await api<EventRow[] | null>('/v4/noti/event/en/10.1.0.0/Android.nhn')) ?? [];

/** Garden event buttons, set by the operator and the season. `home_icon` sits on the right (`L_BTN_POS_R01..R04`), birthday on the left (`L_BTN_POS_01..05`). */
// The first two only [S] `ShowEventAniButton` 0x1f862ec: the operator's own come first, the season's gives way.
export async function gardenButtons(): Promise<Array<{ icon: string; label: string; linkType: string; detail: string; side: 'left' | 'right' }>> {

  type Row = { iconId: string; iconName: string; linkTypeCode: string; linkDetail: string };
  const info = await api<{ home_icon?: Row[]; birthday_home?: { displayYn: boolean } }>('/v4/home/integrated/info');
  const rows: Array<{ icon: string; label: string; linkType: string; detail: string; side: 'left' | 'right' }> = (info.home_icon ?? []).slice(0, 2).map((r) => ({
    icon: r.iconId,
    label: r.iconName,
    linkType: r.linkTypeCode,
    detail: r.linkDetail,
    side: 'right',
  }));
  // The server names this one only while a birthday gift waits; its picture is the original's own (left column, posType=0).
  if (info.birthday_home) rows.push({ icon: '80_home_l_birthday', label: 'Avatar Birthday', linkType: 'avatarBirthday', detail: '', side: 'left' });
  return rows;
}

/** A login popup (`NaImageEventPopupDataManager::EventData::SetData` 0x217e940 `[S]`). */
export interface LoginPopup {
  popupNo: number;
  cookieTime?: number;
  linkType: string;
  linkData: string;
  /** Button picture, counted from 1; 0 for no button. */
  linkColorCode: number;
  linkBackgroundColorCode?: string;
  imageUrl: string;
  mainTitle: string;
  mainTitleColorCode: string;
  mainTitleBackgroundColorCode?: string;
  subTitle: string;
  subTitleColorCode?: string;
  subTitleBackgroundColorCode?: string;
  caution: string;
  cautionColorCode?: string;
  cautionBackgroundColorCode?: string;
  backgroundColorCode: string;
  startYmdt: string;
  endYmdt: string;
  ymdtColorCode?: string;
  ymdtBackgroundColorCode?: string;
}

/** Today's popups, once a day: the server keeps count. */
export const loginPopups = async (): Promise<LoginPopup[]> =>
  (await api<boolean>('/v4/popup/isExists')) ? ((await api<LoginPopup[] | null>('/v4/popup/list')) ?? []) : [];

export const fashionContests = async (): Promise<unknown[]> => (await api<unknown[] | null>('/v4/contest/fashionista/info/en')) ?? [];

/** One cell of the MENU or SHOP board. */
export interface MenuRow {
  name: string;
  image: string;
  linkType: string;
}

export const menuRows = async (): Promise<MenuRow[]> =>
  (await api<{ homeIconList?: MenuRow[] }>('/v4/home/list/ext/10.1.0.0/Android.nhn')).homeIconList ?? [];
export const shopRows = async (): Promise<MenuRow[]> =>
  (await api<MenuRow[] | null>('/v4/home/sublist/shop/10.1.0.0/Android.nhn')) ?? [];

export interface DiaryPost {
  diaryNo: string;
  avatarId: string;
  nickname: string;
  regDate: string;
  content: string;
  openState: string;
  commentCount: number;
  likeCount: number;
  myLikeType: number;
  blind: boolean;
  images: Array<{ imageUrl: string }>;
  title?: string;
  feelingState?: number;
  /** `obs`, `none`, `scrp_post`, ... */
  imageTypeKind?: string;
  /** Set on an entry the game wrote about a prize or a level. */
  achieveType?: string;
  scrapCount?: number;
  /** The entry this one shares; `status` is not 0 once it cannot be shown any more. */
  diaryScrap?: {
    diaryNo: string;
    avatarId: string;
    avatarName: string;
    obsProfileImagePath: string;
    profileImageUrl?: string;
    diaryDate: string;
    content: string;
    imageUrl: string;
    imageLocationType: string;
    status: number;
  };
}

/** Cherry `internal/web/diarysocial.go` `commentRow` and `likeRow`: the names differ from those of an entry. */
export interface DiaryComment {
  commentNo: string;
  commentAvatarId: string;
  nickname: string;
  content: string;
  obsProfileImagePath: string;
  blind: boolean;
  date: string;
}
export interface DiaryLike {
  likeNo: string;
  likeAvatarId: string;
  nickname: string;
  /** Sticker 1 to 6. */
  likeType: number;
  obsProfileImagePath: string;
}
/** One entry with its newest comments and stickers, newest first. */
export interface DiaryDetail extends DiaryPost {
  comments: Page<DiaryComment>;
  likes: Page<DiaryLike>;
}

type Page<T> = { items: T[]; lastData: boolean };

export const diaryPosts = (aid: string, before = '-1') =>
  api<Page<DiaryPost>>(`/v4/diary2/ext/unfold/${aid}?lastSeq=${before}&size=20`);
/** The entries with a photo, newest first. */
export const diaryAlbum = (aid: string, before = '-1') =>
  api<Page<DiaryPost>>(`/v4/diary2/ext/unfold/photo/${aid}?lastSeq=${before}&size=21`);

/** The Diary's header. The server counts the visit when it is asked for. */
export interface DiaryIntro {
  diaryName: string;
  introduce: string;
  diaryCount: number;
  totalVisitor: number;
  todayVisitor: number;
  obsProfileImagePath: string;
  skinId?: string;
}

/** Colours of a Diary skin by the number of the part they are for (`skin_info.json`). */
export async function diarySkin(id = 'default'): Promise<Record<number, string>> {
  const s = await api<{ resourceNumber: number; version: number }>(`/v4/diary2/skinInfo/Android?diary_skin_id=${encodeURIComponent(id)}`);
  const five = (n: number) => String(n).padStart(5, '0');
  const { result } = (await (await fetch(`/arts_diaryskin_en_${five(s.version)}/${five(s.resourceNumber)}/UIImage_hd/skin_info.json`)).json()) as { result: Array<{ id: number; color?: string; textColor?: string }> };
  return Object.fromEntries(result.map((r) => [r.id, r.color ?? r.textColor ?? '']));
}
export const diaryIntro = (aid: string) => api<DiaryIntro>(`/v4/diary2/intro/${aid}`);
/** The save replaces every field of the intro, so the others go back as they came. */
export const saveDiaryIntro = async (aid: string, change: Partial<Pick<DiaryIntro, 'diaryName' | 'introduce' | 'skinId'>>) =>
  api('/v4/diary2/intro', { ...(await diaryIntro(aid)), ...change });

/** The Diary's designs, in the server's order. */
export const diarySkins = async (): Promise<string[]> => (await api<[Array<{ skinId: string; sort: number }>, unknown]>('/v4/diary2/skinListWithVersionOS/Android/10.1.0'))[0].sort((a, b) => a.sort - b.sort).map((s) => s.skinId);

/** The ten comments before `before`, newest first. */
export const diaryComments = (p: DiaryPost, before: string) =>
  api<Page<DiaryComment>>(`/v4/diary2/comment/search/${p.avatarId}/${p.diaryNo}?lastSeq=${before}&size=10`);
export const diaryLikes = (p: DiaryPost, before = '-1') =>
  api<Page<DiaryLike>>(`/v4/diary2/like/search/${p.avatarId}/${p.diaryNo}?lastSeq=${before}&size=20`);
/** Every entry is `public`, as the original sends it [S] `ReqDiaryWriteURL` 0x1bd28dc. */
export const writeDiary = (aid: string, content: string, imageUrl: string) =>
  api('/v4/diary2/ext/write', {
    avatarId: aid,
    title: '',
    content,
    openState: 'public',
    feelingState: -1,
    imageTypeKind: imageUrl ? 'obs' : 'none',
    images: imageUrl ? [{ imageUrl }] : [],
  });

/** Changes an own entry [S] `ReqDiaryModifyURL` 0x1bd3938; a private one from before becomes public. */
export const modifyDiary = (p: DiaryPost, to: { content: string; imageUrl: string; fresh: boolean }) =>
  api<DiaryDetail>('/v4/diary2/ext/modify', {
    diaryNo: p.diaryNo,
    avatarId: p.avatarId,
    title: p.title ?? '',
    content: to.content,
    feelingState: p.feelingState ?? -1,
    openState: 'public',
    imageTypeKind: p.diaryScrap ? p.imageTypeKind : to.fresh ? 'obs' : to.imageUrl ? (p.imageTypeKind ?? 'obs') : 'none',
    images: to.imageUrl ? [{ imageUrl: to.imageUrl }] : [],
  });

/** Sceneries and poses of the Avatar Pic (Cherry `internal/economy/photozone.go`). */
export async function loadComicShop(): Promise<{ frames: Array<{ path: string }>; poses: number[] }> {
  const shop = await api<{ frameList: Array<{ displayImagePath: string }>; actionList: Array<{ actionId: number }> }>('/v4/photozone/shop/info/comic_shop/en');
  return {
    frames: shop.frameList.map((f) => ({ path: f.displayImagePath.replace(/^\/+/, '') })),
    poses: shop.actionList.map((a) => a.actionId),
  };
}

/** Shrinks a photo to a phone-sized JPEG, uploads it as the original does and returns its diary image URL. */
export async function uploadDiaryPhoto(aid: string, file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * k);
  canvas.height = Math.round(bmp.height * k);
  canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
  if (!jpeg) throw new Error('');
  const ctime = String(Math.floor(Date.now() / 1000));
  const oid = `${aid}_${ctime}`;
  const form = new FormData();
  form.set('params', JSON.stringify({ ver: '1.0', type: 'image', name: oid, userid: aid, oid, ctime }));
  form.set('filedata', jpeg, 'sample.jpg');
  const resp = await fetch('/lineplay/d/upload.nhn', { method: 'POST', credentials: 'same-origin', body: form });
  if (!resp.ok) throw new ApiError(`http ${resp.status}`);
  // [S] NaDiaryDataMgr::ConvertDownloadPathToOID (0x1d5bf38) extracts the cache filename between "oid=" and the next "&";
  // keep oid first and no leading slash so the native app downloads and caches web-posted diary photos.
  return `lineplay/d/download.nhn?oid=${oid}&ctime=${ctime}&userid=${aid}`;
}
export interface DiaryShare {
  scrapHistoryNo: string;
  avatarId: string;
  avatarName: string;
  obsProfileImagePath: string;
}
export const diaryShares = (p: DiaryPost, before = '-1') =>
  api<Page<DiaryShare>>(`/v4/diary/scrap/list/${p.avatarId}/${p.diaryNo}?lastSeq=${before}&size=20`);
/** The entry's number alone: the server answers yes to an unknown one, too. */
export const eraseDiary = (p: Pick<DiaryPost, 'diaryNo'>) => api(`/v4/diary2/erase/${p.diaryNo}`, null);
export const likeDiary = (p: DiaryPost, me: string, likeType: number) => likeEntry(p.avatarId, p.diaryNo, me, likeType);
/** `likeType`: a sticker from 1 to 6, or 0 to take it back. */
export const likeEntry = (aid: string, no: string, me: string, likeType: number) =>
  api(`/v4/diary2/like/save/${aid}`, { diaryNo: Number(no), likeAvatarId: me, likeType });
export const diaryEntry = (aid: string, no: string) => api<DiaryDetail>(`/v4/diary2/ext/look/${aid}/${no}`);
/** The address of a shared link; the server makes one for the player's own Diary and room only, and none where its operator has not set one up. */
export const shareAddress = (to: 'diary' | 'room', aid: string) => api<string>(`/v4/avatar/generatelink/${to === 'diary' ? 'PROFILE' : 'ROOM'}/${aid}`);
/** Fails with the reason when an entry cannot be shown; `no` 0 asks for the Diary itself. */
export const diaryExists = (aid: string, no: string) => api(`/v4/diary2/ext/checkExist/${aid}/${no}/`);
/** Whether a guestbook message, or an answer to one, has been deleted. */
export const guestbookGone = (owner: string, no: string, answer: boolean) => api<boolean>(`/v4/${answer ? 'guestbookreply' : 'guestbook'}/isErased/${owner}/${no}`);
export const commentDiary = (p: DiaryPost, me: string, content: string) =>
  api<{ blocked?: boolean }>(`/v4/diary2/comment/write/${p.avatarId}`, { diaryNo: Number(p.diaryNo), avatarID: me, content });

export const eraseComment = (p: DiaryPost, commentNo: string) =>
  api(`/v4/diary2/comment/erase/${p.avatarId}/${p.diaryNo}/${commentNo}`, null);
/** Whether an entry may be shared, or opened from the card of one that shares it. */
export const canShare = (p: Pick<DiaryPost, 'avatarId' | 'diaryNo'>) =>
  api<boolean>('/v4/diary/scrap/check', { diaryAvatarId: '', diaryScrapNo: '', scrapDiaryAvatarId: p.avatarId, scrapDiaryNo: p.diaryNo });
export const shareDiary = (p: DiaryPost, me: string, content: string) =>
  api('/v4/diary/scrap/post', {
    avatarId: me,
    title: '',
    content,
    feelingState: -1,
    openState: 'public',
    imageTypeKind: 'scrp_post',
    images: [{ '': '' }],
    diaryScrap: { diaryNo: p.diaryNo, avatarId: p.avatarId },
  });

export interface GuestbookReply {
  replyHistNo: string;
  replyAvtNo: string;
  replyNickname: string;
  content: string;
  regYmdt: string;
}

export interface GuestbookRow {
  reply?: GuestbookReply[];
  guestHistNo: string;
  guestAvtNo: string;
  guestNickname: string;
  obsProfileImagePath: string;
  /** What the writer wore, drawn by the server. */
  guestWholeProfile?: string;
  content: string;
  regYmdt: string;
  secret: boolean;
}

export const guestbook = (aid: string, before = '-1') => api<Page<GuestbookRow>>(`/v4/guestbook3/list/${aid}?lastSeq=${before}&size=20`);
/** Messages the owner has not seen yet; the second one says that they have. */
export const guestbookUnread = async (aid: string): Promise<number> => (await api<{ count: number }>(`/v4/guestbook3/count/${aid}`)).count;
export const guestbookRead = (aid: string) => api(`/v4/guestbookcount/clear/${aid}`);
export const writeGuestbook = (host: string, me: string, content: string, secret: boolean) =>
  api('/v4/guestbook/write', { hostAvtNo: host, guestAvtNo: me, content, secret });

export const eraseGuestbook = (host: string, no: string) => api(`/v4/guestbook/erase/${host}/${no}`, null);
export const replyGuestbook = (host: string, me: string, parent: string, content: string) =>
  api('/v4/guestbookreply/write', { hostAvtNo: host, replyAvtNo: me, parentHistNo: parent, content });
export const eraseReply = (host: string, no: string) => api(`/v4/guestbookreply/erase/${host}/${no}`);

export interface Pin {
  avatarNo: string;
  avatarName: string;
  obsProfileImageUrl: string;
  badgeIcon?: string;
}

export interface Official {
  avatarId: string;
  avatarName: string;
  obsProfileImagePath: string;
  homepageUrl: string;
}

export const officialAccounts = async (): Promise<Official[]> => (await api<Official[] | null>('/v4/brand/list')) ?? [];

export interface PetSpecies {
  raceId: number;
  raceNm: string;
  petName: string;
  skinCode: string;
  petId: string;
  interiorOwnYn: boolean;
  level: number;
  /** The Main Pet. */
  representYn: boolean;
  /** Hearts and what makes it one's own. */
  exp: number;
  maxExp: number;
  catgCd: string;
  /** The furniture that calls it. */
  itemCode: string;
  petMemo: string;
  /** Milliseconds since 1970 as text; "0" before its first visit. */
  firstVisited: string;
  receiveHeart: number;
  finalLevelYn: boolean;
  petSleepingYn: boolean;
  /** In a room now, and its furniture stands in one. */
  exposureYn: boolean;
  arrangedYn: boolean;
  giftItemCode: string;
  defaultCallYn: boolean;
  /** Milliseconds until it can be called for nothing. */
  defaultCallRemainTimestamp: string;
  callPrice: number;
  paidCallCount: number;
  maxPaidCallCount: number;
}

export const petDetail = (petId: string): Promise<PetSpecies> => api<PetSpecies>(`/v4/pet/book/race/detail?petId=${encodeURIComponent(petId)}`);
/** Calls a pet to its furniture for nothing, once its time has come. */
export const callPet = (petId: string): Promise<unknown> => api(`/v4/pet/room/call/${encodeURIComponent(petId)}`);
export const callPetForGems = (petId: string): Promise<unknown> => api('/v4/pet/book/prch/call', { coinUnit: 'GEM', petId });
export const savePetMemo = (petId: string, petMemo: string): Promise<unknown> => api('/v4/pet/book/change/memo', { petId, petMemo });

/** A place in the Gift Collection: the present of one kind of pet. */
export interface PetGift {
  gatherYn: boolean;
  giftItemCode: string;
  itemGradeCode: string;
  itemName: string;
  petName: string;
  petSkinItemCode: string;
}
export const petGifts = (kind: string): Promise<PetGift[]> => api<PetGift[]>(`/v4/pet/gift/list/${kind}`);

/** What the server says to a petting or a heart; null when it does not count. */
export type PetAnswer = Partial<Record<'exp' | 'maxExp' | 'gainedExp' | 'levelUp' | 'giftItemCode' | 'giftItemName' | 'petSkinCode' | 'petName' | 'pet_heart_recv_count', string>>;

/** Pets a pet that visits the player's own room, or gives somebody's own pet a heart. */
export async function touchPet(petId: string, heart: boolean): Promise<PetAnswer | null> {
  const res = await fetch('/api/social/pet', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ petId, heart }),
  });
  if (!res.ok) throw new ApiError(`http ${res.status}`);
  return ((await res.json()) as { answer: PetAnswer | null }).answer;
}

export interface PetRow {
  petId: string;
  skinCode: string;
}

/** Somebody's Main Pet, which goes where they go [Cherry `room/pets.go`]. */
export const mainPet = async (aid: string): Promise<PetRow | null> =>
  (await api<PetRow[]>(`/v4/pet/inven/represent?avatarId=${encodeURIComponent(aid)}`))[0] ?? null;

/** Cherry keeps one Main Pet; null leaves none. */
export const setMainPet = (petId: string | null): Promise<unknown> =>
  petId === null ? api('/v4/pet/inven/remove/represent', []) : api('/v4/pet/inven/change/represent', [Number(petId)]);

/** A pet whose furniture stands on a floor: it is there, or can be called. */
export interface RoomPet extends PetRow {
  itemCode: string;
  petName: string;
  exposureYn: boolean;
  /** It is on a visit and nobody has petted it yet. */
  petTouchableYn: boolean;
  finalLevelYn: boolean;
  defaultCallYn: boolean;
  defaultCallRemainTimestamp: string;
}

export const roomPets = async (aid: string, floor: number): Promise<RoomPet[]> =>
  (await api<{ list: RoomPet[] }>(`/v4/pet/room/arrange/list/${encodeURIComponent(aid)}/LEVEL_${floor}`)).list.filter((p) => p.skinCode);

export const petBook = async (kind: string): Promise<PetSpecies[]> => (await api<{ list: PetSpecies[] }>(`/v4/pet/book/race/list/${kind}`)).list;

export interface Birthday {
  avatarTurn: number;
  /** Per cent off the Gem gacha after the claim. */
  gachaDiscount: number;
  expireDate: string;
  status: 'UNQUALIFIED' | 'RECEIVABLE' | 'RECEIVED' | string;
}

export const birthday = () => api<Birthday>('/v4/birthday/info/year');
export const claimBirthday = (turn: number) => api<boolean>(`/v4/birthday/reward/year/${turn}`);

export const pinList = async (): Promise<Pin[]> => (await api<{ pinList: Pin[] }>('/v4/pin/list')).pinList;
export const setPin = (aid: string, on: boolean) => (on ? api(`/v4/pin/add/${aid}`) : api('/v4/pin/delete', [Number(aid)]));

export interface Wish {
  itemCode: string;
  selling: boolean;
}

export const wishList = async (aid: string): Promise<Wish[]> => (await api<Wish[] | null>(`/v4/diary/wish/list/${aid}`)) ?? [];
/** Replaces the whole list. */
export const saveWishes = (codes: string[]) => api('/v4/diary/wish/save', codes);

/** The Diary profile; `secret` fields reach only their owner. */
export interface About {
  location: string;
  locationSecret: boolean;
  sex: string;
  sexSecret: boolean;
  birthDay: string;
  birthDaySecret: boolean;
  bloodType: string;
  bloodTypeSecret: boolean;
  job: string;
  jobSecret: boolean;
}

export const loadAbout = (aid: string) => api<About>(`/v4/diary/profile/${aid}`);
/** The pictures on the Profile tab, put there with the app. */
export interface ProfileShot {
  imageUrl: string;
  mainImage: boolean;
  blind: boolean;
}
/** The square the server cuts from it: 640 large, 150 small [S] `ReqObsProfileAsyncImageDownload`. */
export const shotUrl = (s: ProfileShot, side: 640 | 150): string => `${s.imageUrl}&tid=f${side}x${side}`;
export const profileShots = async (aid: string): Promise<ProfileShot[]> => (await api<{ imageList: ProfileShot[] }>(`/v4/diary/profile/image/${aid}`)).imageList ?? [];
export const saveAbout = (a: About) => api('/v4/profile/intro/', a);

export const PICTURE_BACKGROUNDS = 9;
/** Legacy bridge preview URL (kept for compatibility; `pictureScreen` renders 1:1 client-side). */
export const picturePreview = (background: number): string => `/api/profile/picture?background=${background}`;
/**
 * Saves a 1:1 profile picture (`NaSettingProfileBgEditPopupLayer::CButtonHandler` 0x1972d20):
 * uploads the client-rendered 150×150 head and 260×260 whole-body PNGs through the bridge,
 * which validates dimensions, applies opaque background / white cover framing, encodes `clientPNG`,
 * and saves via `/lineplay/pr/upload.nhn` + `/v4/avatar/profile/image`.
 */
export async function takePicture(background: number, capture?: { head: string; whole: string }): Promise<void> {
  const resp = await fetch('/api/profile/picture', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(capture ? { background, head: capture.head, whole: capture.whole } : { background }),
  });
  if (!resp.ok) throw new ApiError(`http ${resp.status}`);
}

export interface Badge {
  inventorySeq: string;
  itemName: string;
  itemImagePath: string;
  nowSetYn: boolean;
}

/** The code by which others find this player. */
export const avatarCode = async (): Promise<string> => (await api<{ recommendCode?: string }>('/v4/recommend/code')).recommendCode ?? '';

export const badgeList = async (): Promise<Badge[]> => (await api<{ items: Badge[] }>('/v4/mileage/inven/items')).items;
/** `badge` is the badge's `inventorySeq`, or `-1` for none. */
export const saveProfile = (aid: string, name: string, intro: string, badge: string) =>
  api(`/v4/avatar/${aid}/profile`, { name, intro, bg: '', badgeIconNo: badge });

/** Avatar removal takes two steps: the server names a code, and the player types it back. */
export const removeCode = (aid: string) => api<{ key: string; code: number }>(`/v4/avatar/${aid}/removeCode`);
export const removeAvatar = (aid: string, key: string, code: string) => api<boolean>(`/v4/r/avatar/${aid}/${key}/${code}`, null);

export interface BestPost {
  image: string;
  description: string;
  /** The poster's photo, without the leading slash. */
  icnImage: string;
  postAvatarId: string;
  postAvatarName: string;
  postId: string;
  orderSeq: string;
}

/** Fifty at a time, after the place `after`. */
export const bestPosts = async (after = '-1'): Promise<BestPost[]> =>
  (await api<{ items: BestPost[] }>(`/v4/rcmdpost/list?lastSeq=${after}&size=50`)).items ?? [];

export interface Settings {
  notiFlag?: boolean;
  changeCountry?: boolean;
  countryName?: string;
  soundConfig?: boolean;
  notiConfig: Record<string, boolean | string>;
  privacyConfig: Record<string, boolean>;
  roomSize?: { max: number; cur: number };
}

export const loadSettings = () => api<Settings>('/v4/setting/all');
export const saveSetting = (kind: 'notification' | 'privacy', values: Record<string, boolean | string>) =>
  api(`/v4/setting/${kind}`, values, 'PUT');

export interface CoinBalanceDetail {
  totalCoinBalance: number;
  freeCoinBalance: number;
  payedCoinBalance: number;
}

export const coinBalanceDetail = (coinUnit: 'GEM' | 'CASH') =>
  api<CoinBalanceDetail>(`/v4/coin/balance?deviceType=Android&coinUnit=${coinUnit}`);

export interface ExtraHeartBalance {
  totalCount: number;
  freeTotalCount: number;
  paidCount: number;
}

export const extraHeartBalance = () => api<ExtraHeartBalance>('/v4/heart/extra/balance/detail');

export interface FairyDustCount {
  magicPowderCount: number;
  stampCount: number;
}

export const fairyDustCount = () => api<FairyDustCount>('/v4/timemagic/count');

export interface VipBalance {
  balance: number;
  balanceTotal: number;
  balanceTotalRevised: number;
  grade: string;
}

export const vipBalance = () => api<VipBalance>('/v4/vip/balance');

export interface InventoryCounts {
  fashionCount?: number;
  interiorCount?: number;
  totalCount?: number;
  maxCount?: number;
}

export const inventoryCounts = () => api<InventoryCounts>('/v4/inven/counts');

export interface FaceTicketEntry {
  voucherName?: string;
  expireDate?: string;
  voucherType?: string;
}

export const faceTicketList = async (): Promise<FaceTicketEntry[]> =>
  (await api<FaceTicketEntry[] | null>('/v4/voucher/own/list/faceshop')) ?? [];
