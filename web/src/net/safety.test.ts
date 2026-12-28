import { afterEach, describe, expect, it, vi } from 'vitest';
import { pbFirstNumber, pbFirstString } from './proto';
import { roomReport, sendReport, type Subject } from './safety';

afterEach(() => vi.unstubAllGlobals());

describe('reports', () => {
  it('names the reported thing the way the server reads it', async () => {
    const sent: Array<[string, Record<string, string>]> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push([url, JSON.parse(String(init.body))]);
      return new Response('{"result":true}');
    });
    const c = { reason: 'R3', text: 'rude' };
    const subjects: Subject[] = [
      { kind: 'chat', line: 7 },
      { kind: 'diary/comment', ref: '5', post: '4' },
      { kind: 'guestbookreply', ref: '9', host: '11', parent: '8' },
    ];
    for (const s of subjects) await sendReport('10', s, c);
    const base = { targetAvatarId: '10', reportType: 'R3', reportMsg: 'rude' };
    expect(sent).toEqual([
      ['/v4/report', { ...base, refId: '', categoryId: 'chat', refDtl: '7' }],
      ['/v4/report/diary/comment', { ...base, refId: '5', refDtl: '4' }],
      ['/v4/report/guestbookreply', { ...base, refId: '9', hostAvatarId: '11', parentHistNo: '8' }],
    ]);
  });

  it('packs a report from a live room', () => {
    const b = roomReport('10', 'Berry', { reason: 'R1', text: 'x' });
    expect([pbFirstNumber(b, 1), pbFirstString(b, 2), pbFirstString(b, 5), pbFirstString(b, 7)]).toEqual([10, 'Berry', 'x', 'R1']);
  });
});
