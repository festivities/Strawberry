import { afterEach, expect, it, vi } from 'vitest';
import { saveDiaryIntro } from './gameApi';

afterEach(() => vi.unstubAllGlobals());

it('sends the other intro fields back with a new title, because the save replaces them all', async () => {
  const now = { diaryName: 'Old', introduce: '', bloodType: 'Type A', bloodTypeSecret: true, skinId: '3' };
  const fetch = vi.fn(async (_path: string, _init?: RequestInit) => new Response(JSON.stringify({ result: now })));
  vi.stubGlobal('fetch', fetch);
  await saveDiaryIntro('10', { diaryName: 'New', introduce: 'Hi\nthere' });
  expect(fetch.mock.calls[1][0]).toBe('/v4/diary2/intro');
  expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({ ...now, diaryName: 'New', introduce: 'Hi\nthere' });
});
