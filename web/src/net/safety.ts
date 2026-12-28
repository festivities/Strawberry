/** Reports and blocking (Cherry `internal/web/report.go`, `social.go`). */
import { api } from './gameApi';
import { pbConcat, pbString, pbVarint } from './proto';

/** Reasons R1 to R8 in the original's words (strings 5035 to 5042). */
export const REASONS = [
  'Dating/Meeting purposes',
  'Harvesting personal info',
  'Nuisance/Harassment',
  'Illicit activities',
  'Obscenity',
  'Spamming/Advertising',
  'Third-party rights violations',
  'Other violations',
];

export interface Complaint {
  /** `R1` to `R8`. */
  reason: string;
  text: string;
}

/** What is reported: a chat, or an entry of a Diary or guestbook. The server adds its own record of it. */
export type Subject =
  | { kind: 'chat' | 'tchat'; ref?: string; line?: number }
  | { kind: 'diary'; ref: string }
  | { kind: 'diary/comment'; ref: string; post: string }
  | { kind: 'guestbook'; ref: string; host: string }
  | { kind: 'guestbookreply'; ref: string; host: string; parent: string };

export function sendReport(target: string, s: Subject, c: Complaint): Promise<unknown> {
  const body: Record<string, string> = { targetAvatarId: target, reportType: c.reason, reportMsg: c.text, refId: s.ref ?? '' };
  if (s.kind === 'chat' || s.kind === 'tchat') {
    body.categoryId = s.kind;
    body.refDtl = s.line ? String(s.line) : '';
    return api('/v4/report', body);
  }
  if (s.kind === 'diary/comment') body.refDtl = s.post;
  if (s.kind === 'guestbook' || s.kind === 'guestbookreply') body.hostAvatarId = s.host;
  if (s.kind === 'guestbookreply') body.parentHistNo = s.parent;
  return api(`/v4/report/${s.kind}`, body);
}

/** `cr_report_chat` of the live rooms: message 12 in a Square, 13 in a Room Party, 14 in a Circle. No reply. */
export const roomReport = (target: string, name: string, c: Complaint): Uint8Array =>
  pbConcat(pbVarint(1, BigInt(target)), pbString(2, name), pbString(5, c.text), pbString(7, c.reason));

export const blockAvatar = (aid: string): Promise<unknown> => api(`/v4/chat/block/${aid}`);
export const unblockAvatar = (aid: string): Promise<unknown> => api(`/v4/chat/block/remove/${aid}`, null);
