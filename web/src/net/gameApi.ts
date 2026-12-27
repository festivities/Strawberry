/** Cherry REST calls behind the MENU: shops, gacha, mailbox, news, diary, guestbook and settings. */

/** The original's wording by Cherry error code (strings 2023, 2024, 8164). */
const MESSAGES: Record<string, string> = {
  '60001': 'Not enough gems.',
  '71001': 'Not enough gems.',
  '61003': 'The shop has been updated.\nPlease visit the shop again.',
  '61009': 'Item already purchased.',
  '19500': 'You cannot write \nin this diary’s guestbook.',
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
  if (!resp.ok || !parsed) throw new ApiError(parsed?.errorCode ?? `http ${resp.status}`);
  const code = parsed.result && typeof parsed.result === 'object' ? parsed.result.errorCode : undefined;
  if (code) throw new ApiError(code); // gift/send reports refusals inside a 200
  return parsed.result as T;
}

export interface ShopRow {
  itemCode: string;
  name: string;
  price: number;
  discountedPrice: number;
  paymentType: 'GEM' | 'CASH';
  sellingIconType: string;
  soldout: boolean;
  selling: boolean;
  existInven?: boolean;
  inUseYn?: boolean;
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
export const remodelItems = (kind: string) => items(`/v4/shop/interior/remodelingroomlist/${kind}`);
/** The shop answers 404 when no set is on sale. */
export const roomSets = () => items('/v4/shop/interior/setitems/list?isFull=true').catch(() => [] as ShopRow[]);

/** What a row costs now: a daily deal charges its discounted price. */
export const priceOf = (r: ShopRow): number => (r.discountedPrice > 0 && r.discountedPrice < r.price ? r.discountedPrice : r.price);

/** Buys rows of one shop. Cherry takes one currency per purchase, so Gems and Cash go separately. */
export async function buyRows(shop: 'dress' | 'interior', rows: ShopRow[]): Promise<void> {
  for (const coinUnit of ['GEM', 'CASH'] as const) {
    const part = rows.filter((r) => (r.paymentType === 'CASH' ? 'CASH' : 'GEM') === coinUnit);
    if (part.length === 0) continue;
    try {
      await api(`/v4/purchase/${shop}/buy`, {
        coinUnit,
        items: part.map((r) => ({ itemCode: r.itemCode, price: priceOf(r) })),
      });
    } catch (err) {
      if (coinUnit === 'CASH' && err instanceof ApiError && err.code === '60001') throw new Error('Not enough Cash.');
      throw err;
    }
  }
}

export const buySet = (r: ShopRow) =>
  api('/v4/purchase/set/buy', {
    itemType: 'ROOM',
    setitemCode: r.itemCode,
    price: r.price,
    coinUnit: 'GEM',
    items: (r.elementItemCodes ?? []).map((itemCode) => ({ itemCode })),
  });

export const sendGift = (aid: string, r: ShopRow, giftMessage: string) =>
  api('/v4/gift/send', {
    receiveUser: { aid },
    coinUnit: 'GEM',
    giftMessage,
    items: [{ itemCode: r.itemCode, price: priceOf(r) }],
  });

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
}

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

export async function playGacha(g: GachaRow, bundle: boolean): Promise<GachaReward[]> {
  if (!bundle) return [await api<GachaReward>('/v4/purchase/gacha/coin', { gachaId: g.gachaId, price: g.price })];
  const reply = await api<{ gachaRewardLogs: GachaReward[] }>('/v4/purchase/gacha/multi', {
    gachaId: g.gachaId,
    price: g.bundlePrice,
  });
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
  senderAvatar: { name: string };
}

export const mailList = async (): Promise<MailRow[]> => (await api<{ items: MailRow[] }>('/v4/postbox/list')).items ?? [];
export const receiveMail = (seq: string) => api(`/v4/postbox/receive/${seq}`, null);

export interface NewsRow {
  type: string;
  regDate: string;
  avatarId: string;
  name: string;
}

export async function newsList(): Promise<NewsRow[]> {
  const { alertList } = await api<{ alertList: Array<{ type: string; regDate: string; data: string }> }>('/v4/noti/lists');
  return (alertList ?? []).map((a) => {
    let data: Partial<NewsRow> = {};
    try {
      data = JSON.parse(a.data) as Partial<NewsRow>;
    } catch {
      // A row without data still shows its text.
    }
    return { type: a.type, regDate: a.regDate, avatarId: data.avatarId ?? '', name: data.name ?? '' };
  });
}

/** One row of the Event list (`ResEventMenuList` 0x1c14310). `linkType` is a MENU link such as `goSomewhere(gachaShop)`. */
export interface EventRow {
  title: string;
  description: string;
  image: string;
  eventPeriodTxt: string;
  linkType: string;
}

export const eventList = async (): Promise<EventRow[]> =>
  (await api<EventRow[] | null>('/v4/noti/event/en/10.1.0.0/Android.nhn')) ?? [];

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
}

export interface DiaryComment {
  commentNo: string;
  avatarId: string;
  nickname: string;
  content: string;
  regDate: string;
}

type Page<T> = { items: T[]; lastData: boolean };

export const diaryPosts = (aid: string, before = '-1') =>
  api<Page<DiaryPost>>(`/v4/diary2/ext/unfold/${aid}?lastSeq=${before}&size=20`);
export const diaryComments = (p: DiaryPost) =>
  api<Page<DiaryComment>>(`/v4/diary2/comment/search/${p.avatarId}/${p.diaryNo}?lastSeq=-1&size=50`);
export const writeDiary = (aid: string, content: string, openState: string, imageUrl: string) =>
  api('/v4/diary2/ext/write', {
    avatarId: aid,
    title: '',
    content,
    openState,
    feelingState: -1,
    imageTypeKind: imageUrl ? 'obs' : 'none',
    images: imageUrl ? [{ imageUrl }] : [],
  });

/** Shrinks a photo to a phone-sized JPEG, uploads it as the original does and returns its diary image URL. */
export async function uploadDiaryPhoto(aid: string, file: File): Promise<string> {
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
  return `/lineplay/d/download.nhn?userid=${aid}&ctime=${ctime}&oid=${oid}`;
}
export const eraseDiary = (p: DiaryPost) => api(`/v4/diary2/erase/${p.avatarId}/${p.diaryNo}`, null);
export const likeDiary = (p: DiaryPost, me: string, likeType: number) =>
  api(`/v4/diary2/like/save/${p.avatarId}`, { diaryNo: Number(p.diaryNo), likeAvatarId: me, likeType });
export const commentDiary = (p: DiaryPost, me: string, content: string) =>
  api(`/v4/diary2/comment/write/${p.avatarId}`, { diaryNo: Number(p.diaryNo), avatarID: me, content });

export interface GuestbookRow {
  guestHistNo: string;
  guestAvtNo: string;
  guestNickname: string;
  obsProfileImagePath: string;
  content: string;
  regYmdt: string;
  secret: boolean;
}

export const guestbook = (aid: string) => api<Page<GuestbookRow>>(`/v4/guestbook3/list/${aid}?lastSeq=-1&size=50`);
export const writeGuestbook = (host: string, me: string, content: string, secret: boolean) =>
  api('/v4/guestbook/write', { hostAvtNo: host, guestAvtNo: me, content, secret });

export interface BestPost {
  image: string;
  description: string;
  postAvatarId: string;
  postAvatarName: string;
}

export const bestPosts = async (): Promise<BestPost[]> =>
  (await api<{ items: BestPost[] }>('/v4/rcmdpost/list?lastSeq=-1&size=50')).items ?? [];

export interface Settings {
  notiConfig: Record<string, boolean | string>;
  privacyConfig: Record<string, boolean>;
}

export const loadSettings = () => api<Settings>('/v4/setting/all');
export const saveSetting = (kind: 'notification' | 'privacy', values: Record<string, boolean>) =>
  api(`/v4/setting/${kind}`, values, 'PUT');
