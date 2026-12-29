import { expect, it } from 'vitest';
import { profileButtons } from './diaryProfile';
import { answerMenu, guestMenu } from './guestbook';

it('offers what the player may do with a guestbook message', () => {
  expect(guestMenu('2', '1', '2')).toEqual(['Copy Text', 'Delete Message']);
  expect(guestMenu('2', '1', '1')).toEqual(['Copy Text', 'Report Message', 'Delete Message', 'Write Back']);
  expect(guestMenu('2', '1', '3')).toEqual(['Copy Text', 'Report Message', 'Write Back']);
  expect(answerMenu('1', '1')).toEqual(['Copy Text', 'Delete Message']);
  expect(answerMenu('1', '2')).toEqual(['Copy Text', 'Report Message']);
});

it('puts Chat before a friend, a pin before anyone else', () => {
  expect(profileButtons(true, false, false)).toEqual(['edit', 'heartsender']);
  expect(profileButtons(false, true, true)).toEqual(['chat', 'guestbook']);
  expect(profileButtons(false, false, false)).toEqual(['pin', 'guestbook']);
  expect(profileButtons(false, false, true)).toEqual(['pinned', 'guestbook']);
});
