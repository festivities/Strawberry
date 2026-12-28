import { expect, it } from 'vitest';
import { pbBytes, pbConcat, pbString, pbVarint } from './proto';
import { decodeQuestBook } from './quests';

it('reads a quest list with its progress, rewards and invite state', () => {
  const info = pbConcat(
    pbVarint(1, 7),
    pbString(2, 'Send Hearts'),
    pbBytes(3, pbConcat(pbString(1, 'Visit 3 Gardens'), pbVarint(2, 1), pbVarint(3, 3))),
    pbBytes(5, pbConcat(pbVarint(1, 1), pbBytes(2, pbConcat(pbString(2, 'cherry/a.png'), pbString(6, 'Hearts'))), pbVarint(3, 2), pbVarint(4, 5))),
    pbBytes(6, pbConcat(pbVarint(1, 4), pbVarint(3, 30))),
    pbBytes(6, pbConcat(pbVarint(1, 3), pbVarint(3, 2))),
    pbVarint(7, 1),
    pbString(12, 'Give them.'),
  );
  const book = decodeQuestBook(pbConcat(pbVarint(1, 0), pbBytes(2, info), pbVarint(5, 1), pbVarint(8, 10), pbVarint(9, 99), pbVarint(11, 20)));
  expect(book.requests).toEqual([]);
  expect(book).toMatchObject({ freeCalls: 1, callGems: 10, canInvite: true, done: 0, max: 20 });
  expect(book.tasks).toEqual([
    {
      id: 7,
      name: 'Send Hearts',
      desc: 'Give them.',
      npc: '',
      before: { title: 'Visit 3 Gardens', icon: '', current: 1, goal: 3 },
      step: { title: 'Hearts', icon: 'cherry/a.png', current: 2, goal: 5 },
      rewards: [
        { coin: 'GEM', count: 30 },
        { coin: 'CASH', count: 2 },
      ],
      status: 1,
    },
  ]);
});
