import { api } from '../../net/gameApi';
import { resolveAssetUrl } from '../../net/urls';
import { art, ask, errorText, esc, face, tell } from '../dom';
import { circleRoom } from './circleRoom';
import { openProfiles } from './diary';
import { tabs, type Screen, type ScreenHost } from './host';

interface CircleInfo {
  circleId: string;
  circleName: string;
  circleIntroduce: string;
  logoImgPath: string;
  logoBgImgPath: string;
  memberCount: number;
  maxMemberCount: number;
}

interface Member {
  avatarId: string;
  avatarName: string;
  level: string;
  memberLevel: string;
  obsProfileImagePath?: string;
}

interface CircleDetail {
  circleMasterExt: CircleInfo;
  invitedYn: boolean;
  joinedCircleId: string;
  appliedJoinCircleId: string;
  circleMemberList: Member[];
}

interface Logo {
  logoId: number;
  logoImagePath: string;
}

const LEVELS: Record<string, string> = { MASTER: 'Leader', MANAGER: 'Vice-Leader' };

/** The original draws the symbol over its background picture. */
const emblem = (symbol: string, bg: string, host: ScreenHost): string => {
  const url = (p: string) => resolveAssetUrl(`/${p.replace(/^\//, '')}`, host.game.cdnHost());
  return `<span class="lp-emblem">${bg ? art(url(bg)) : ''}${symbol ? art(url(symbol)) : ''}</span>`;
};

/** Runs a button's requests and draws the screen again; a refusal shows the original's general message. */
const act = (host: ScreenHost, run: () => Promise<unknown>) => async (): Promise<void> => {
  try {
    if ((await run()) !== false) host.show();
  } catch (err) {
    await tell(errorText(err));
    host.show();
  }
};

const post = (path: string, body: unknown = {}): Promise<unknown> => api(`/v4/circle/${path}`, body);

const joinInfo = () =>
  api<{ circleMasterExt?: CircleInfo; invitedCount?: number; circleMemberBySelf?: { level: string } }>('/v4/circle/join/info');

/** The Circle this player may invite others to: leaders and vice-leaders only (`NaProfilePopup::SetCircleButton` 0x21de928). */
export async function circleToInviteTo(): Promise<string> {
  const mine = await joinInfo();
  return LEVELS[mine.circleMemberBySelf?.level ?? ''] ? (mine.circleMasterExt?.circleId ?? '') : '';
}

export const inviteToCircle = (circleId: string, aid: string) => post(`invite/${circleId}/${aid}`);

/** A member's own Circle, or the list of Circles for everyone else. */
export const circleScreen: Screen = {
  title: 'Circle',
  look: 'lp-theme-circle',
  async draw(body, host) {
    const mine = (await joinInfo()).circleMasterExt?.circleId;
    return mine ? drawCircle(body, host, mine) : circleList.draw(body, host);
  },
};

const circleList: Screen = {
  title: 'Circle',
  look: 'lp-theme-circle',
  async draw(body, host) {
    const mine = await joinInfo();
    body.innerHTML = `
      <form class="lp-search"><input class="sb-input" name="q" placeholder="Circle Name" aria-label="Circle Name" /></form>
      <div class="sb-subtabs"></div><div class="lp-list lp-grow"></div>
      <div class="sb-panel-footer"><button class="lp-btn lp-btn-coral" type="button">Create Circle</button></div>`;
    const list = body.querySelector<HTMLElement>('.lp-list')!;
    const show = async (load: () => Promise<CircleInfo[]>) => {
      try {
        const rows = await load();
        list.innerHTML =
          rows
            .map((c, i) => `<button class="lp-cell lp-cell-circle" type="button" data-i="${i}">${emblem(c.logoImgPath, c.logoBgImgPath, host)}<b>${esc(c.circleName)}</b><p>${esc(c.circleIntroduce)}</p><small>${c.memberCount}/${c.maxMemberCount}</small><i>Visit</i></button>`)
            .join('') || `<div class="sb-empty lp-art-empty">${art('/ui_assets/UIImage_hd/circle_search_noresult.png')}</div>`;
        list.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
          b.addEventListener('click', () => {
            const id = rows[Number(b.dataset.i)].circleId;
            host.open(circleInfo(id));
          }),
        );
      } catch (err) {
        list.innerHTML = `<div class="sb-empty">${esc(errorText(err))}</div>`;
      }
    };
    tabs(
      body.querySelector<HTMLElement>('.sb-subtabs')!,
      [
        ['recruit', 'Now Recruiting'],
        ['invited', `Invited${mine.invitedCount ? ` (${mine.invitedCount})` : ''}`],
      ],
      (id) =>
        void show(async () =>
          id === 'recruit'
            ? await api<CircleInfo[]>('/v4/circle/recruit/list')
            : (await api<{ inviteList: CircleInfo[] }>('/v4/circle/apply/invite/avatar')).inviteList ?? [],
        ),
    );
    body.querySelector('form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const circleName = String(new FormData(e.target as HTMLFormElement).get('q') ?? '').trim();
      if (circleName) {
        void show(async () => (await api<{ items: CircleInfo[] }>('/v4/circle/search', { circleName, circleCode: '', searchType: 'NAME', interestCodeList: [], page: 1, size: 50 })).items ?? []);
      }
    });
    body.querySelector('.sb-panel-footer button')?.addEventListener('click', () => host.open(createScreen));
  },
};

/** One Circle's page, opened from the list or from a member's profile. */
export const circleInfo = (id: string): Screen => ({
  title: 'Circle',
  look: 'lp-theme-circle',
  draw: (body, host) => drawCircle(body, host, id),
});

/** Circle profile: emblem, members, and what this player may do. */
async function drawCircle(body: HTMLElement, host: ScreenHost, id: string): Promise<void> {
  const me = host.game.aid();
  const d = await api<CircleDetail>(`/v4/circle/visit/${id}`);
  const c = d.circleMasterExt;
  const own = d.joinedCircleId === id;
  const rank = (m?: Member) => m?.memberLevel || m?.level || '';
  const level = rank(d.circleMemberList.find((m) => m.avatarId === me));
  const applies = own && level === 'MASTER' ? (await api<{ applyJoinList: Member[] }>(`/v4/circle/apply/invite/${id}`)).applyJoinList : [];
  const row = (m: Member, extra: string) =>
    `<div class="lp-cell"><button type="button" data-aid="${esc(m.avatarId)}" aria-label="${esc(m.avatarName)}">${face(m.obsProfileImagePath)}</button><b>${esc(m.avatarName)}</b>${extra}</div>`;
  const button = own
    ? `<button class="lp-btn lp-btn-white" type="button" data-act="leave">Leave Circle</button><button class="lp-btn lp-btn-coral" type="button" data-act="room">Visit</button>`
    : d.invitedYn
      ? `<button class="lp-btn lp-btn-white" type="button" data-act="decline">Decline</button><button class="lp-btn lp-btn-coral" type="button" data-act="accept">Accept Invite</button>`
      : d.appliedJoinCircleId === id
        ? `<button class="lp-btn lp-btn-white" type="button" data-act="cancel">Cancel Request</button>`
        : d.joinedCircleId && d.joinedCircleId !== '0'
          ? ''
          : `<button class="lp-btn lp-btn-coral" type="button" data-act="join">Send Request</button>`;
  body.innerHTML = `
    <div class="lp-circle-top">${emblem(c.logoImgPath, c.logoBgImgPath, host)}<h3>${esc(c.circleName)}</h3><p>${esc(c.circleIntroduce)}</p>
      <span class="lp-circle-flags"><i>${art('/ui_assets/UIImage_hd/circle_deco_ico_member_flag.png')}${c.memberCount}/${c.maxMemberCount}</i></span></div>
    <div class="lp-list lp-grow">
      ${applies.length ? `<h3 class="sb-list-heading">Manage Applications</h3>${applies.map((m) => row(m, `<span class="lp-cell-end"><button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-refuse="${esc(m.avatarId)}">Decline</button><button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-approve="${esc(m.avatarId)}">Approve</button></span>`)).join('')}` : ''}
      <h3 class="sb-list-heading">Members ${c.memberCount}/${c.maxMemberCount}</h3>
      ${d.circleMemberList.map((m) => row(m, `<p>${LEVELS[rank(m)] ?? ''}</p>`)).join('')}
    </div>
    ${button ? `<div class="sb-panel-footer">${button}</div>` : ''}`;
  openProfiles(body, host);
  const on = (name: string, run: () => Promise<unknown>) =>
    body.querySelector(`[data-act="${name}"]`)?.addEventListener('click', act(host, run));
  body.querySelector('[data-act="room"]')?.addEventListener('click', () =>
    host.open(circleRoom({ id, name: c.circleName }, circleScreen, circleList)),
  );
  on('join', async () => {
    await post(`apply/join/${id}`);
    await tell(`Sent request to ${c.circleName}.`);
  });
  on('cancel', () => post(`apply/join/cancel/${id}`));
  on('accept', () => post(`invite/approval/${id}`));
  on('decline', () => post(`invite/refuse/${id}`));
  on('leave', async () => {
    // The last member's leaving removes the Circle (string 5317).
    const alone = d.circleMemberList.length === 1;
    if (level === 'MASTER' && !alone) return tell('The leader cannot leave the Circle.').then(() => false);
    if (!(await ask('If you leave a Circle, you must wait 24 hours before joining another one.\nAre you sure you want to leave the Circle?'))) return false;
    return alone && level === 'MASTER' ? post(`close/${id}`) : post(`leave/${id}`);
  });
  body.querySelectorAll<HTMLElement>('[data-approve]').forEach((b) =>
    b.addEventListener('click', act(host, () => post(`apply/join/approval/${id}/${b.dataset.approve}`))),
  );
  body.querySelectorAll<HTMLElement>('[data-refuse]').forEach((b) =>
    b.addEventListener('click', act(host, () => post(`apply/join/refuse/${id}/${b.dataset.refuse}`))),
  );
}

const createScreen: Screen = {
  title: 'Create Circle',
  look: 'lp-theme-circle',
  async draw(body, host) {
    const [offer, symbols, backs] = await Promise.all([
      api<{ productCode: string; finalPrice: number; cpId: string }>('/v4/circle/create/default/item'),
      api<Logo[]>('/v4/circle/logo/sb/list'),
      api<Logo[]>('/v4/circle/logo/bg/list'),
    ]);
    let symbol = symbols[0];
    let back = backs[0];
    const choice = (list: Logo[], kind: string) =>
      `<div class="lp-logos">${list.map((l, i) => `<button type="button" data-kind="${kind}" data-i="${i}" aria-label="${kind} ${i + 1}">${emblem(l.logoImagePath, '', host)}</button>`).join('')}</div>`;
    body.innerHTML = `
      <form class="lp-form">
        <div class="lp-craft" data-preview></div>
        <label class="sb-field">Circle Name <input class="sb-input" name="name" maxlength="20" required /></label>
        <label class="sb-field">Introduction <input class="sb-input" name="intro" maxlength="60" /></label>
        <div class="sb-field">Icon ${choice(symbols, 'Icon')}</div>
        <div class="sb-field">Background ${choice(backs, 'Background')}</div>
        <label class="lp-check"><input type="checkbox" name="closed" /> Invite Restrictions</label>
        <p class="sb-hint">Once you have created a Circle, you cannot change its name.</p>
        <button class="lp-btn lp-btn-coral" type="submit">Create Circle</button>
      </form>`;
    const preview = body.querySelector<HTMLElement>('[data-preview]')!;
    const draw = () => (preview.innerHTML = emblem(symbol?.logoImagePath ?? '', back?.logoImagePath ?? '', host));
    draw();
    body.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.kind === 'Icon') symbol = symbols[Number(b.dataset.i)];
        else back = backs[Number(b.dataset.i)];
        draw();
      }),
    );
    body.querySelector('form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(e.target as HTMLFormElement);
      if (!(await ask(`It costs ${offer.finalPrice.toLocaleString()} Gems to create a Circle. Continue?`))) return;
      try {
        await post('create', {
          coinUnit: 0,
          deviceType: 'ANDROID',
          cpId: offer.cpId,
          productCode: offer.productCode,
          price: offer.finalPrice,
          circleName: String(data.get('name') ?? '').trim(),
          circleIntroduce: String(data.get('intro') ?? '').trim(),
          logoId: symbol?.logoId,
          logoBgId: back?.logoId,
          joinType: data.get('closed') ? 'INVITE' : 'OPEN',
          interestCodeList: [],
        });
      } catch (err) {
        await tell(errorText(err));
        return;
      }
      host.game.refreshBalances();
      host.back();
    });
  },
};
