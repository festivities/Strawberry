import { afterEach, expect, it, vi } from 'vitest';
import { modifyDiary, uploadDiaryPhoto, type DiaryPost } from '../../net/gameApi';
import { postChoices } from './diary';
import { limited, photo } from './photo';
import { parseProfileBgIndex, profilePictureFraming } from './profile';
import { shareCard } from './shareCard';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps a zoomed photo over the page and a small one in the middle', () => {
  const page = { w: 390, h: 844 };
  expect(limited({ scale: 1, x: 50, y: -70 }, { w: 390, h: 390 }, page)).toEqual({ scale: 1, x: 0, y: -0 });
  expect(limited({ scale: 3, x: 900, y: -900 }, { w: 390, h: 390 }, page)).toEqual({ scale: 3, x: 390, y: -163 });
});

it('offers what the player may do with an entry', () => {
  const p = { content: 'hi', blind: false, avatarId: '1' };
  expect(postChoices(p, '1')).toEqual(['Copy Text', 'Delete Entry', 'Edit Entry']);
  expect(postChoices({ ...p, blind: true }, '1')).toEqual(['Delete Entry']);
  expect(postChoices({ ...p, content: '' }, '2')).toEqual(['Report Entry', 'Block']);
});

it('keeps the picture when only the text changes, and sends every entry as public', async () => {
  let sent: Record<string, unknown> = {};
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => ((sent = JSON.parse(String(init.body))), new Response('{"result":{}}')));
  const p = { diaryNo: '7', avatarId: '1', openState: 'private', imageTypeKind: 'obs', images: [{ imageUrl: '/a' }] } as unknown as DiaryPost;
  await modifyDiary(p, { content: 'new', imageUrl: '/a', fresh: false });
  expect(sent).toMatchObject({ diaryNo: '7', avatarId: '1', content: 'new', openState: 'public', imageTypeKind: 'obs', images: [{ imageUrl: '/a' }] });
  await modifyDiary(p, { content: 'new', imageUrl: '', fresh: false });
  expect(sent).toMatchObject({ imageTypeKind: 'none', images: [] });
});

it('matches 1:1 profile_avatar_background.plist head & whole-body origins and bg index parsing', () => {
  expect(profilePictureFraming(false)).toEqual({
    headOriginX: 75,
    headOriginY: 218,
    wholeOriginX: 130,
    wholeOriginY: 240,
  });
  expect(profilePictureFraming(true)).toEqual({
    headOriginX: 82,
    headOriginY: 202,
    wholeOriginX: 130,
    wholeOriginY: 240,
  });
  expect(parseProfileBgIndex('profilebg/12.jpg')).toBe(1);
  expect(parseProfileBgIndex('profilebg/19.jpg')).toBe(8);
  expect(parseProfileBgIndex('profilebg/20.jpg')).toBe(9);
  expect(parseProfileBgIndex('profilebg/4.jpg')).toBe(4);
  expect(parseProfileBgIndex('')).toBe(1);
});

it('uploads diary photos with oid first and no leading slash, matching the native app', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(1760000000 * 1000);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 800, height: 600, close: vi.fn() }));
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: vi.fn() }),
      toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['jpg'], { type: 'image/jpeg' })),
    }),
  });
  let uploadUrl = '';
  let uploadParams = '';
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    uploadUrl = url;
    uploadParams = String((init?.body as FormData).get('params') ?? '');
    return new Response('ok', { status: 200 });
  });

  const stored = await uploadDiaryPhoto('42', new Blob(['raw'], { type: 'image/png' }));
  expect(uploadUrl).toBe('/lineplay/d/upload.nhn');
  expect(JSON.parse(uploadParams)).toEqual({
    ver: '1.0',
    type: 'image',
    name: '42_1760000000',
    userid: '42',
    oid: '42_1760000000',
    ctime: '1760000000',
  });
  expect(stored).toBe('lineplay/d/download.nhn?oid=42_1760000000&ctime=1760000000&userid=42');
  expect(stored.startsWith('/')).toBe(false);
  expect(photo(stored)).toBe('/lineplay/d/download.nhn?oid=42_1760000000&ctime=1760000000&userid=42');

  const cardHtml = shareCard({
    diaryNo: '10',
    avatarId: '42',
    avatarName: 'Mint',
    obsProfileImagePath: '/lineplay/pr/42_1760000000',
    diaryDate: String(Date.now()),
    content: 'caption',
    imageUrl: stored,
    imageLocationType: 'obs',
    status: 0,
  });
  expect(cardHtml).toContain('src="/lineplay/d/download.nhn?oid=42_1760000000&amp;ctime=1760000000&amp;userid=42"');

  let sent: Record<string, unknown> = {};
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => ((sent = JSON.parse(String(init.body))), new Response('{"result":{}}')));
  const existing = { diaryNo: '10', avatarId: '42', openState: 'public', imageTypeKind: 'obs', images: [{ imageUrl: stored }] } as unknown as DiaryPost;
  await modifyDiary(existing, { content: 'edited', imageUrl: stored, fresh: false });
  expect(sent).toMatchObject({ imageTypeKind: 'obs', images: [{ imageUrl: stored }] });
});
