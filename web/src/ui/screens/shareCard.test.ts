import { expect, it } from 'vitest';
import type { DiaryPost } from '../../net/gameApi';
import { asShared, shareCard, when } from './shareCard';

const post = { diaryNo: '8', avatarId: '12', nickname: 'Mint <3', content: 'hi', regDate: String(Date.now()), images: [] } as unknown as DiaryPost;

it('shows an entry on its card, and the first one when a share is shared', () => {
  const card = asShared(post, '/me.png');
  expect(card).toMatchObject({ diaryNo: '8', avatarId: '12', avatarName: 'Mint <3', status: 0, imageLocationType: 'none' });
  expect(shareCard(card)).toContain('Mint &lt;3');
  expect(asShared({ ...post, diaryScrap: { ...card, diaryNo: '1', avatarId: '9' } }, null)).toMatchObject({ diaryNo: '1', avatarId: '9' });
});

it('keeps nothing of an entry that is gone', () => {
  const html = shareCard({ ...asShared(post, null), status: 1 });
  expect(html).toContain('The original post cannot be shown');
  expect(html).not.toContain('Mint');
});

it('tells a time as the original does', () => {
  const ago = (seconds: number) => when(String(Date.now() - seconds * 1000));
  expect([0, 59, 60, 3599, 3600, 86_399].map(ago)).toEqual(['Just now', 'Just now', '1m', '59m', '1h', '23h']);
  expect(ago(3 * 86_400)).toMatch(/^[A-Z][a-z]+day$/);
  expect(ago(30 * 86_400)).toMatch(/^[A-Z][a-z]+ \d+$/);
  expect(ago(400 * 86_400)).toMatch(/^[A-Z][a-z]+ \d+, \d{4}$/);
});
