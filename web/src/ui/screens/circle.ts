import { api } from '../../net/gameApi';
import { resolveAssetUrl } from '../../net/urls';
import { art, ask, badge, errorText, esc, face, tell } from '../dom';
import { circleRoom } from './circleRoom';
import { openProfiles } from './diary';
import { tabs, type Screen, type ScreenHost } from './host';

interface CircleInfo {
  circleId: string;
  circleName: string;
  circleIntroduce: string;
  logoImgPath: string;
  logoBgImgPath: string;
  logoId: number;
  logoBgId: number;
  joinType: string;
  memberCount: number;
  maxMemberCount: number;
  createDate?: string;
}

interface Member {
  avatarId: string;
  avatarName: string;
  level: string;
  memberLevel: string;
  obsProfileImagePath?: string;
  badgeIcon?: string;
}

interface CircleDetail {
  circleMasterExt: CircleInfo;
  circleInterestList: Array<{ interestNumberCode: number }>;
  roomskinDpImagePath?: string;
  previousSeasonRank?: number;
  invitedYn: boolean;
  joinedCircleId: string;
  appliedJoinCircleId: string;
  circleMemberList: Member[];
}

/**
 * 1:1 `NaCircleInfoTopCell::SetCreateDate` (0x24cad30 [S], string 5398 `"Circle formation date"` + `YYYY/MM/DD`).
 * Accepts epoch milliseconds (Cherry `circleInfoView`) or seconds; returns `''` when absent/invalid.
 */
export function formatCircleCreateDate(raw?: string | number): string {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return '';
  const ms = n < 1e12 ? n * 1000 : n;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `Circle formation date ${y}/${m}/${day}`;
}

interface Logo {
  logoId: number;
  logoImagePath: string;
}

const UI = '/ui_assets/UIImage_hd/';

/**
 * What a Circle is about [S] `NaCircleDataManager::InitData` 0x24e1228; its string numbers are one too high, as
 * `NaCircleInterest4TypeCell::InitUI` 0x2501f98 takes them. The first answer is the one set at first.
 */
export const INTERESTS: ReadonlyArray<{ title: string; one?: boolean; options: ReadonlyArray<readonly [number, string]> }> = [
  { title: 'Activeness', one: true, options: [[101, 'Occasionally'], [103, 'Pretty often'], [102, 'Every day']] },
  { title: 'Age', options: [[201, 'N/A'], [202, '10-19'], [203, '20-29'], [204, '30-39'], [205, '40+'], [206, "It's a secret!"]] },
  { title: 'Language', options: [[301, 'All'], [302, 'JPN'], [303, 'KOR'], [304, 'ENG'], [305, 'THA'], [306, 'CHI']] },
  { title: 'Purpose', options: [[401, 'Friends'], [402, 'Points'], [403, 'Ranking'], [404, 'Events']] },
];

const interestFields = (codes: readonly number[], some = false): string =>
  INTERESTS.map(
    (g, n) =>
      `<fieldset class="lp-interest"><legend>${g.title}</legend>${g.options
        .map(([code, name]) => `<label><input type="${g.one && !some ? 'radio' : 'checkbox'}" name="interest${n}" value="${code}" ${codes.includes(code) ? 'checked' : ''} />${esc(name)}</label>`)
        .join('')}</fieldset>`,
  ).join('');

const chosenInterests = (form: HTMLElement): number[] =>
  [...form.querySelectorAll<HTMLInputElement>('.lp-interest input:checked')].map((i) => Number(i.value));

/** Every group has an answer (string 5452). */
function keepOneChosen(form: HTMLElement): void {
  form.querySelectorAll<HTMLElement>('.lp-interest').forEach((group) =>
    group.addEventListener('change', (e) => {
      if (group.querySelector(':checked')) return;
      (e.target as HTMLInputElement).checked = true;
      void tell('Please choose at least one.');
    }),
  );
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
      <form class="lp-search"><input class="sb-input" name="q" placeholder="Circle Name" aria-label="Circle Name" /><button class="lp-btn lp-btn-white" type="button" data-type aria-expanded="false">Type</button></form>
      <form class="lp-circle-type" hidden>${interestFields([], true)}<button class="lp-btn lp-btn-coral" type="submit">Search</button></form>
      <div class="sb-subtabs"></div><div class="lp-list lp-grow"></div>
      <div class="sb-panel-footer"><button class="lp-btn lp-btn-coral" type="button">Create Circle</button></div>`;
    const list = body.querySelector<HTMLElement>('.lp-list')!;
    const show = async (load: () => Promise<CircleInfo[]>) => {
      try {
        const rows = await load();
        list.innerHTML =
          rows
            .map((c, i) => {
              const noIntro = !c.circleIntroduce.trim();
              return `<button class="lp-cell lp-cell-circle${noIntro ? ' is-no-intro' : ''}" type="button" data-i="${i}">${emblem(c.logoImgPath, c.logoBgImgPath, host)}<b>${esc(c.circleName)}</b>${noIntro ? '' : `<p>${esc(c.circleIntroduce)}</p>`}<small>${c.memberCount} / ${c.maxMemberCount}</small><i>Visit</i></button>`;
            })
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
    const types = body.querySelector<HTMLFormElement>('.lp-circle-type')!;
    const typeButton = body.querySelector<HTMLButtonElement>('[data-type]')!;
    const unfold = (on: boolean) => {
      types.hidden = !on;
      typeButton.setAttribute('aria-expanded', String(on));
    };
    typeButton.addEventListener('click', () => unfold(types.hidden));
    types.addEventListener('submit', (e) => {
      e.preventDefault();
      const interestCodeList = chosenInterests(types);
      if (interestCodeList.length === 0) return void tell('Please choose at least one.');
      unfold(false);
      void show(async () => (await api<{ items: CircleInfo[] }>('/v4/circle/search/interest', { interestCodeList, page: 1, size: 50 })).items ?? []);
    });
    body.querySelector('form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const circleName = String(new FormData(e.target as HTMLFormElement).get('q') ?? '').trim();
      if (circleName) {
        void show(async () => (await api<{ items: CircleInfo[] }>('/v4/circle/search', { circleName, circleCode: '', searchType: 'NAME', interestCodeList: [], page: 1, size: 50 })).items ?? []);
      }
    });
    body.querySelector('.sb-panel-footer button')?.addEventListener('click', () => host.open(circleForm()));
  },
};

/** One Circle's page, opened from the list or from a member's profile. */
export const circleInfo = (id: string): Screen => ({
  title: 'Circle',
  look: 'lp-theme-circle',
  draw: (body, host) => drawCircle(body, host, id),
});

/** Circle profile (`Circle_Info.plist` + `Circle_Info_Top_Cell.plist` + `Circle_Info_interest_Cell.plist` + `Circle_Info_Subtitle_Cell.plist` [S]). */
async function drawCircle(body: HTMLElement, host: ScreenHost, id: string): Promise<void> {
  const me = host.game.aid();
  const d = await api<CircleDetail>(`/v4/circle/visit/${id}`);
  const c = d.circleMasterExt;
  const own = d.joinedCircleId === id;
  const codes = (d.circleInterestList ?? []).map((i) => i.interestNumberCode);
  const rank = (m?: Member) => m?.memberLevel || m?.level || '';
  const level = rank(d.circleMemberList.find((m) => m.avatarId === me));
  const applies = own && level === 'MASTER' ? (await api<{ applyJoinList: Member[] }>(`/v4/circle/apply/invite/${id}`)).applyJoinList : [];
  const headTitle = body.closest('.lp-sheet')?.querySelector<HTMLElement>('.lp-sheet-head h2');
  if (headTitle && c.circleName) headTitle.textContent = c.circleName;
  const skinRaw = d.roomskinDpImagePath || '';
  const skinUrl = skinRaw ? resolveAssetUrl(`/${skinRaw.replace(/^\//, '')}`, host.game.cdnHost()) : '';
  const createdText = formatCircleCreateDate(c.createDate);
  const seasonRank = d.previousSeasonRank && d.previousSeasonRank >= 1 && d.previousSeasonRank <= 3 ? d.previousSeasonRank : 0;
  const row = (m: Member, extra: string) =>
    `<div class="lp-cell"><button type="button" data-aid="${esc(m.avatarId)}" aria-label="${esc(m.avatarName)}">${face(m.obsProfileImagePath)}</button><b>${badge(m.badgeIcon)}${esc(m.avatarName)}</b>${extra}</div>`;
  const button = own
    ? `<button class="lp-btn lp-btn-white" type="button" data-act="leave">Leave Circle</button><button class="lp-btn lp-btn-coral" type="button" data-act="room">Visit</button>`
    : d.invitedYn
      ? `<button class="lp-btn lp-btn-white" type="button" data-act="decline">Decline</button><button class="lp-btn lp-btn-coral" type="button" data-act="accept">Accept Invite</button>`
      : d.appliedJoinCircleId === id
        ? `<button class="lp-btn lp-btn-white" type="button" data-act="cancel">Cancel Request</button>`
        : d.joinedCircleId && d.joinedCircleId !== '0'
          ? ''
          : `<button class="lp-btn lp-btn-coral" type="button" data-act="join">Send Request</button>`;
  // [S] `NaCircleInfoTopCell::InitUI` (0x24f7b5c): `L_FLAG` places member count (`#12`) LEFT + 6pt gap + Invite Restrictions (`#10`) RIGHT (hidden when OPEN).
  const isRestricted = c.joinType !== 'OPEN';
  body.innerHTML = `
    <div class="lp-circle-top">
      <div class="lp-circle-top-bg" aria-hidden="true">${skinUrl ? art(skinUrl, 'lp-circle-skin-img') : ''}<span class="lp-circle-top-dim"></span></div>
      ${own && level === 'MASTER' ? '<button class="lp-circle-edit" type="button" data-edit>Circle Profile</button>' : ''}
      <div class="lp-circle-top-inner">
        <div class="lp-circle-badge-wrap">
          ${emblem(c.logoImgPath, c.logoBgImgPath, host)}
          ${seasonRank ? art(`${UI}circle_ranking_${seasonRank}st_icon_big.png`, 'lp-circle-rank-emblem') : ''}
        </div>
        <h3>${esc(c.circleName)}</h3>
        ${c.circleIntroduce ? `<p class="lp-circle-intro">${esc(c.circleIntroduce)}</p>` : ''}
        ${createdText ? `<small class="lp-circle-date">${esc(createdText)}</small>` : ''}
        <div class="lp-circle-flags">
          <span class="lp-circle-flag lp-circle-flag-member">${art(`${UI}circle_deco_ico_member_flag.png`)}<span>${c.memberCount} / ${c.maxMemberCount}</span></span>
          ${isRestricted ? '<span class="lp-circle-flag lp-circle-flag-info">Invite Restrictions</span>' : ''}
        </div>
      </div>
    </div>
    <div class="lp-list lp-grow">
      ${
        codes.length
          ? `<dl class="lp-circle-about">${INTERESTS.map((g) => [g.title, g.options.filter(([code]) => codes.includes(code)).map(([, name]) => name).join(', ')])
              .filter(([, names]) => names)
              .map(([title, names]) => `<dt>${title}</dt><dd>${esc(names)}</dd>`)
              .join('')}</dl>`
          : ''
      }
      ${applies.length ? `<h3 class="lp-circle-subhead">Manage Applications <span>${applies.length}</span></h3>${applies.map((m) => row(m, `<span class="lp-cell-end"><button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-refuse="${esc(m.avatarId)}">Decline</button><button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-approve="${esc(m.avatarId)}">Approve</button></span>`)).join('')}` : ''}
      <h3 class="lp-circle-subhead">Members <span>${c.memberCount}/${c.maxMemberCount}</span></h3>
      ${d.circleMemberList
        .map((m) => {
          const role = LEVELS[rank(m)] ?? '';
          return row(m, role ? `<p>${role}</p>` : '');
        })
        .join('')}
    </div>
    ${button ? `<div class="sb-panel-footer lp-circle-footer">${button}</div>` : ''}`;
  openProfiles(body, host);
  const on = (name: string, run: () => Promise<unknown>) =>
    body.querySelector(`[data-act="${name}"]`)?.addEventListener('click', act(host, run));
  body.querySelector('[data-edit]')?.addEventListener('click', () => host.open(circleForm(c, codes.length ? codes : undefined)));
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

/** Creates a Circle, or with `c` changes one; its name stays as it is. */
const circleForm = (c?: CircleInfo, codes: readonly number[] = INTERESTS.map((g) => g.options[0][0])): Screen => ({
  title: c ? 'Circle Profile' : 'Create Circle',
  look: 'lp-theme-circle',
  async draw(body, host) {
    const [offer, symbols, backs] = await Promise.all([
      c ? null : api<{ productCode: string; finalPrice: number; cpId: string }>('/v4/circle/create/default/item'),
      api<Logo[]>('/v4/circle/logo/sb/list'),
      api<Logo[]>('/v4/circle/logo/bg/list'),
    ]);
    let symbol = symbols.find((l) => l.logoId === c?.logoId) ?? symbols[0];
    let back = backs.find((l) => l.logoId === c?.logoBgId) ?? backs[0];
    body.innerHTML = `
      <form class="lp-form">
        <div class="lp-craft" data-preview></div>
        <div class="sb-subtabs"></div>
        <div class="lp-logos"></div>
        ${c ? `<h3>${esc(c.circleName)}</h3>` : '<label class="sb-field">Circle Name <input class="sb-input" name="name" maxlength="20" required /></label>'}
        <label class="sb-field">Introduction <input class="sb-input" name="intro" maxlength="60" value="${esc(c?.circleIntroduce ?? '')}" /></label>
        <div data-interests>${interestFields(codes)}</div>
        <label class="lp-check"><input type="checkbox" name="closed" ${c?.joinType === 'INVITE' ? 'checked' : ''} /> Invite Restrictions</label>
        ${c ? '' : '<p class="sb-hint">Once you have created a Circle, you cannot change its name.</p>'}
        <button class="lp-btn lp-btn-coral" type="submit">${c ? 'SAVE' : 'Create Circle'}</button>
      </form>`;
    const form = body.querySelector('form')!;
    const grid = body.querySelector<HTMLElement>('.lp-logos')!;
    // `Circle_MakeSymbol.plist`: the emblem over two tabs of choices.
    const draw = (kind: string) => {
      const list = kind === 'Icon' ? symbols : backs;
      const chosen = kind === 'Icon' ? symbol : back;
      body.querySelector('[data-preview]')!.innerHTML = emblem(symbol?.logoImagePath ?? '', back?.logoImagePath ?? '', host);
      grid.innerHTML = list
        .map((l, i) => `<button type="button" data-i="${i}" aria-pressed="${l === chosen}" aria-label="${kind} ${i + 1}">${emblem(l.logoImagePath, '', host)}${art(`${UI}circle_deco_check_${l === chosen ? 'on' : 'off'}.png`)}</button>`)
        .join('');
      grid.querySelectorAll<HTMLElement>('[data-i]').forEach((b) =>
        b.addEventListener('click', () => {
          const at = grid.scrollTop;
          if (kind === 'Icon') symbol = list[Number(b.dataset.i)];
          else back = list[Number(b.dataset.i)];
          draw(kind);
          grid.scrollTop = at;
        }),
      );
    };
    tabs(body.querySelector<HTMLElement>('.sb-subtabs')!, [['Icon', 'Icon'], ['Background', 'Background']], draw);
    keepOneChosen(form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const settings = {
        circleName: c?.circleName ?? String(data.get('name') ?? '').trim(),
        circleIntroduce: String(data.get('intro') ?? '').trim(),
        logoId: symbol?.logoId,
        logoBgId: back?.logoId,
        joinType: data.get('closed') ? 'INVITE' : 'OPEN',
        interestCodeList: chosenInterests(form),
      };
      if (offer && !(await ask(`It costs ${offer.finalPrice.toLocaleString()} Gems to create a Circle. Continue?`))) return;
      try {
        if (c) await post('modify/withint', { circleId: c.circleId, ...settings });
        else await post('create', { coinUnit: 0, deviceType: 'ANDROID', cpId: offer!.cpId, productCode: offer!.productCode, price: offer!.finalPrice, ...settings });
      } catch (err) {
        await tell(errorText(err));
        return;
      }
      host.game.refreshBalances();
      host.back();
    });
  },
});
