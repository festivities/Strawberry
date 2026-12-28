import { describe, expect, it } from 'vitest';
import {
  classifyPushNotification,
  maintenanceOf,
  mergeMessages,
  resolveProfilePhotoUrl,
  type DirectMessage,
} from './socialApi';
import { SessionSocket } from './sessionWs';

describe('socialApi helpers', () => {
  it('merges and deduplicates messages in ascending msgSn order', () => {
    const a: DirectMessage[] = [
      { senderId: '10', msgSn: 2, msgTimeSec: 102, visible: true, unreadCnt: 1, msgType: 1, msg: 'second' },
      { senderId: '11', msgSn: 1, msgTimeSec: 101, visible: true, unreadCnt: 0, msgType: 1, msg: 'first' },
    ];
    const b: DirectMessage[] = [
      { senderId: '10', msgSn: 2, msgTimeSec: 102, visible: true, unreadCnt: 0, msgType: 1, msg: 'second' },
      { senderId: '11', msgSn: 3, msgTimeSec: 103, visible: true, unreadCnt: 1, msgType: 1, msg: 'third' },
    ];
    const merged = mergeMessages(a, b);
    expect(merged.map((m) => m.msgSn)).toEqual([1, 2, 3]);
    expect(merged[1].unreadCnt).toBe(0);
  });

  it('classifies Cherry 13001 DM push and extracts roomId from msgid', () => {
    const c = classifyPushNotification({
      catg: 'chat',
      msgid: 'room_10_11-42',
      content: 'Peach: Hello!',
      params: {
        command: 13001,
        userId: '10',
        payload: { msgSn: 42, sndr: '11' },
      },
    });
    expect(c.kind).toBe('chat_dm');
    expect(c.roomId).toBe('room_10_11');
    expect(c.msgSn).toBe(42);
    expect(c.senderAid).toBe('11');
  });

  it('classifies friend request, friend accept, and heart pushes', () => {
    expect(
      classifyPushNotification({ catg: 'friend', sender: '12', params: { pType: 'FRR' } }).kind,
    ).toBe('friend_request');
    expect(
      classifyPushNotification({ catg: 'friend', sender: '12', params: { pType: 'FRA' } }).kind,
    ).toBe('friend_accept');
    expect(
      classifyPushNotification({ catg: 'heart', sender: '12', params: { pType: 'HTR' } }).kind,
    ).toBe('heart');
  });

  it('reads the maintenance popup of the staff', () => {
    const at = (h: number, m: number) => String(new Date(2026, 11, 29, h, m).getTime());
    const params = { displayType: 'POPUP', start: at(0, 5), end: at(12, 30), message: { en: 'New items' } };
    expect(maintenanceOf({ catg: 'maint', params })).toEqual({ reason: 'New items', duration: '26. 12. 29. 0:05 AM ~\n26. 12. 29. 12:30 PM' });
    expect(maintenanceOf({ catg: 'postbox', content: 'Hi', params: { pType: 'PBO' } })).toBeNull();
  });

  it('resolves safe relative photo URLs', () => {
    expect(resolveProfilePhotoUrl('/lineplay/pr/10.jpg')).toBe('/lineplay/pr/10.jpg');
    expect(resolveProfilePhotoUrl(undefined, 'https://cherry.example.org/lineplay/pr/10.jpg')).toBe(
      '/lineplay/pr/10.jpg',
    );
  });

  it('dispatches push listeners on incoming 0x1B push frames', () => {
    const received: string[] = [];
    const sock = new SessionSocket({
      onState: () => {},
      onFrame: () => {},
      onKick: () => {},
    });
    const off = sock.onPush((p) => received.push(p.catg ?? ''));
    sock.handleIncoming({
      type: 'push',
      body: { catg: 'chat', msgid: 'r1-1', params: { command: 13001 } },
    });
    off();
    sock.handleIncoming({
      type: 'push',
      body: { catg: 'friend', params: { pType: 'FRR' } },
    });
    expect(received).toEqual(['chat']);
  });
});
