import { sendReport } from '../../net/safety';
import { reportAvatar } from '../report';
import { soundEngine } from '../../audio/soundEngine';
import { resolveAssetUrl } from '../../net/urls';
import type { PushNotification } from '../../net/sessionWs';
import { art, errorText, esc } from '../dom';
import { openProfiles, when } from './diary';
import { tabs, type Screen, type ScreenHost } from './host';

/** Theme chat on the session channel (Cherry `internal/lpn/themechat.go`): commands and the one refusal it names. */
const JOIN = 1001;
const LEAVE = 1002;
const ROOMS = 1003;
const CATEGORIES = 1101;
const MEMBERS = 2001;
const MESSAGES = 3001;
const SEND = 3002;
const REFUSED = 402;
const FULL = 502;

interface Room {
  roomId: number;
  roomName: string;
  onlineMemberCnt: number;
  limitMemberCnt: number;
}

interface Message {
  senderId: string;
  nickname: string;
  profileUrl: string;
  msgSn: number;
  msgTimeSec: number;
  msgType: number;
  msg: string;
}

const face = (path: string, host: ScreenHost): string =>
  `<span class="sb-ava-circle">${art(path ? resolveAssetUrl(`/${path}`, host.game.cdnHost()) : '/ui_assets/UIImage_hd/homenew_profile_thum.png', '', '/ui_assets/UIImage_hd/homenew_profile_thum.png')}</span>`;

async function call<T>(host: ScreenHost, command: number, payload: Record<string, unknown>): Promise<{ code: number; data: T }> {
  const reply = await host.game.chat(command, payload);
  return { code: reply.resultCode, data: (reply.payload ?? {}) as T };
}

export const loungeScreen: Screen = {
  title: 'LOUNGE',
  look: 'lp-theme-lounge',
  async draw(body, host) {
    const { data } = await call<{ catgList?: Array<{ catgId: number; catgName: string }> }>(host, CATEGORIES, {});
    body.innerHTML = '<div class="sb-subtabs"></div><div class="lp-list lp-grow"></div>';
    const [bar, list] = [...body.children] as HTMLElement[];
    const show = async (catgId: number) => {
      const rooms = (await call<{ roomList?: Room[] }>(host, ROOMS, { catgId })).data.roomList ?? [];
      list.innerHTML =
        rooms
          .map((r, i) => `<button class="lp-row" type="button" data-i="${i}"><span class="lp-lounge-art">${art('/ui_assets/UIImage_hd/chatting_deco_balloon.png')}</span><strong>${esc(r.roomName)}</strong><span class="sb-hint">${r.onlineMemberCnt}/${r.limitMemberCnt}</span></button>`)
          .join('') || '<div class="sb-empty">Empty</div>';
      list.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
        b.addEventListener('click', () => host.open(roomScreen(rooms[Number(b.dataset.i)]))),
      );
    };
    const pick = (id: string) =>
      void show(Number(id)).catch((err: unknown) => (list.innerHTML = `<div class="sb-empty">${esc(errorText(err))}</div>`));
    tabs(bar, [['0', 'HOT'], ...(data.catgList ?? []).map((c) => [String(c.catgId), c.catgName] as const)], pick);
  },
};

function roomScreen(room: Room): Screen {
  let stop: (() => void) | null = null;
  const id = room.roomId;
  return {
    title: room.roomName,
    look: 'lp-theme-lounge-room',
    async draw(body, host) {
      const me = host.game.aid();
      const log = new Map<number, Message>();
      let last = 0;
      const join = async () => {
        const { code, data } = await call<{ lastMsgSn: number; onlineMemberCnt: number; msgList: Message[] }>(host, JOIN, { roomId: id });
        if (code !== 0) throw new Error(code === FULL ? 'Now all rooms are full, please wait and try again.' : '');
        last = Math.max(last, data.lastMsgSn);
        data.msgList.forEach((m) => log.set(m.msgSn, m));
        return data.onlineMemberCnt;
      };
      const online = await join();
      body.innerHTML = `
        <div class="sb-chat-pane lp-lounge lp-grow">
          <button class="lp-bar" type="button" data-members><span>Members</span><span data-count>${online}/${room.limitMemberCnt}</span></button>
          <div class="sb-chat-messages" data-log aria-live="polite"></div>
          <form class="sb-chat-composer"><input class="sb-input" name="text" maxlength="500" autocomplete="off" placeholder="Write a message" aria-label="Write a message" /><button class="lp-chat-send lp-lounge-send" type="submit">Send</button></form>
        </div>`;
      const box = body.querySelector<HTMLElement>('[data-log]')!;
      const show = () => {
        const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
        box.innerHTML = [...log.values()]
          .sort((a, b) => a.msgSn - b.msgSn)
          .map((m) => {
            const mine = m.senderId === me;
            return `<div class="sb-msg-row" data-mine="${mine}">${mine ? '' : face(m.profileUrl, host)}<div>
              ${mine ? '' : `<button class="lp-link" type="button" data-aid="${esc(m.senderId)}">${esc(m.nickname)}</button>`}
              <div class="sb-msg-col"><div class="sb-msg-bubble">${m.msgType === 0 ? esc(m.msg) : 'Sticker'}</div><span class="sb-msg-meta">${esc(when(String(m.msgTimeSec * 1000)))}</span>${mine ? '' : `<button class="lp-link" type="button" data-report="${m.msgSn}">Report</button>`}</div></div></div>`;
          })
          .join('');
        openProfiles(box, host);
        box.querySelectorAll<HTMLElement>('[data-report]').forEach((b) =>
          b.addEventListener('click', () => {
            const m = log.get(Number(b.dataset.report))!;
            void reportAvatar(m.senderId, m.nickname, (c) => sendReport(m.senderId, { kind: 'tchat', ref: String(id), line: m.msgSn }, c));
          }),
        );
        if (atEnd || last === 0) box.scrollTop = box.scrollHeight;
      };
      show();
      box.scrollTop = box.scrollHeight;

      const fetchNew = async () => {
        const { data } = await call<{ msgList?: Message[] }>(host, MESSAGES, { roomId: id, startMsgSn: last + 1, endMsgSn: last + 50 });
        for (const m of data.msgList ?? []) {
          log.set(m.msgSn, m);
          last = Math.max(last, m.msgSn);
        }
        show();
      };
      stop?.();
      stop = host.game.onPush((push: PushNotification) => {
        const p = push.params?.payload;
        if (push.catg !== 'tchat' || Number(p?.roomId) !== id) return;
        body.querySelector('[data-count]')!.textContent = `${Number(p?.onlineMemberCnt)}/${room.limitMemberCnt}`;
        if (Number(p?.msgSn) <= last) return;
        soundEngine.playSfx('chat');
        void fetchNew().catch(() => undefined); // the next push asks for the same serials again
      });

      body.querySelector('[data-members]')?.addEventListener('click', () => host.open(memberScreen(room)));
      const form = body.querySelector('form')!;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = form.elements.namedItem('text') as HTMLInputElement;
        const msg = input.value.trim();
        if (!msg) return;
        input.value = '';
        const send = () => call<{ msgSn: number; msgTimeSec: number }>(host, SEND, { roomId: id, msgType: 0, msg });
        try {
          let sent = await send();
          if (sent.code === REFUSED) {
            await join(); // a lost session left the room; anything else is refused again
            sent = await send();
          }
          if (sent.code !== 0) throw new Error('');
          await fetchNew(); // the room shows the server's text, with banned words masked
          box.scrollTop = box.scrollHeight;
        } catch (err) {
          input.value ||= msg;
          box.insertAdjacentHTML('beforeend', `<div class="sb-chat-status">${esc(errorText(err, 'Failed to send the message.'))}</div>`);
          box.scrollTop = box.scrollHeight;
        }
      });
    },
    hide(gone, host) {
      stop?.();
      stop = null;
      if (gone) void call(host, LEAVE, { roomId: id }).catch(() => undefined);
    },
  };
}

const memberScreen = (room: Room): Screen => ({
  title: 'Members',
  look: 'lp-theme-lounge-room',
  async draw(body, host) {
    const { data } = await call<{ memberList?: Array<{ memberId: string; nickname: string; profileUrl: string }> }>(host, MEMBERS, { roomId: room.roomId });
    body.innerHTML = `<div class="lp-list">${(data.memberList ?? [])
      .map((m) => `<div class="lp-row">${face(m.profileUrl, host)}<button class="lp-link lp-grow" type="button" data-aid="${esc(m.memberId)}">${esc(m.nickname)}</button></div>`)
      .join('')}</div>`;
    openProfiles(body, host);
  },
});
