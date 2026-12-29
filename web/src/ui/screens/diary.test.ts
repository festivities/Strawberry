import { afterEach, expect, it, vi } from 'vitest';
import { eraseDiary } from '../../net/gameApi';
import { errorText } from '../dom';
import { commentMenu, reactions } from './diary';

afterEach(() => vi.unstubAllGlobals());

const by = (commentAvatarId: string) => ({ commentNo: '1', commentAvatarId, nickname: 'Mint', content: 'hi', obsProfileImagePath: '', blind: false, date: '0' });

it('counts stickers and comments in the original\'s words', () => {
  expect(reactions({ likeCount: 18, commentCount: 1 })).toBe('18 Likes   1 Comment');
  expect(reactions({ likeCount: 0, commentCount: 2 })).toBe('2 Comments');
  expect(reactions({ likeCount: 0, commentCount: 0 })).toBe('');
});

it('offers what the player may do with a comment', () => {
  expect(commentMenu(by('2'), '1', '2')).toEqual(['Copy Text', 'Delete Comment']);
  expect(commentMenu(by('2'), '1', '1')).toEqual(['Copy Text', 'Report Comment', 'Delete Comment', 'Comment']);
  expect(commentMenu(by('2'), '1', '3')).toEqual(['Copy Text', 'Report Comment', 'Comment']);
});

it('never shows a fault of the program to a player', () => {
  expect(errorText(new TypeError("Cannot read properties of undefined (reading 'replace')"))).toBe('An error has occurred. Please try again.');
  expect(errorText(new TypeError('Load failed'))).toBe('Network Error. Please try again later.');
});

it('names the entry to delete, not its writer', async () => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => (asked.push(url), new Response('{"result":true}')));
  await eraseDiary({ diaryNo: '7' });
  expect(asked).toEqual(['/v4/diary2/erase/7']);
});
