/** The entry another one shares, on its card: in the Diary, on the entry's page and while writing. */
import type { DiaryPost } from '../../net/gameApi';
import { resolveProfilePhotoUrl } from '../../net/socialApi';
import { art, esc, face } from '../dom';
import { photo } from './photo';

/** How the News, Diaries, comments and guestbooks tell a time [S] `GetDetailTimeString` 0x2b2ee7c. */
export function when(ms: string): string {
  const at = new Date(Number(ms));
  const s = Math.floor((Date.now() - at.getTime()) / 1000);
  if (Number.isNaN(s)) return '';
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 604_800) return at.toLocaleDateString('en', { weekday: 'long' });
  return at.toLocaleDateString('en', { month: 'long', day: 'numeric', year: s < 31_536_000 ? undefined : 'numeric' });
}

/** A text that was cut goes on under "See more...". */
export const markCut = (page: HTMLElement): void =>
  page.querySelectorAll<HTMLElement>('.lp-post-text').forEach((p) => p.scrollHeight > p.clientHeight + 2 && !p.nextElementSibling?.matches('.lp-post-rest') && p.insertAdjacentHTML('afterend', '<p class="lp-post-rest">See more...</p>'));

export type Shared = NonNullable<DiaryPost['diaryScrap']>;

/** What sharing `p` shows: a share of a share leads to the first entry [S] `NaDiaryPostScrapEdit::SetScrapInfo` 0x1e65e50. */
export const asShared = (p: DiaryPost, picture: string | null): Shared =>
  p.diaryScrap ?? {
    diaryNo: p.diaryNo,
    avatarId: p.avatarId,
    avatarName: p.nickname,
    obsProfileImagePath: picture ?? '',
    diaryDate: p.regDate,
    content: p.content,
    imageUrl: p.images[0]?.imageUrl ?? '',
    imageLocationType: p.images.length ? 'obs' : 'none',
    status: 0,
  };

/**
 * `Diary2WritePost_share_post_cell.plist`, `Diary2Main_cell5_share_post.plist`, `Diary2Detail_cell7_share_post.plist`: writer
 * and time, the picture, the text cut after 5 lines under a picture and 15 without one.
 */
export function shareCard(s: Shared): string {
  if (s.status !== 0) {
    return `<div class="lp-share is-gone">${art('/ui_assets/UIImage_hd/diary2_share_no_post_icon.png')}<p>The original post cannot be shown because it was either deleted or its sharing settings changed.</p></div>`;
  }
  const picture = s.imageLocationType !== 'none' && s.imageUrl;
  return `
    <div class="lp-share">
      <button class="lp-share-who" type="button" data-act="owner" aria-label="${esc(s.avatarName)}">${face(resolveProfilePhotoUrl(s.obsProfileImagePath, s.profileImageUrl))}<b>${esc(s.avatarName)}</b><time>${esc(when(s.diaryDate))}</time></button>
      <div data-act="original">${picture ? art(photo(picture), 'lp-share-photo', '/ui_assets/UIImage_hd/diary_photo_default.png') : ''}${s.content ? `<p class="lp-post-text${picture ? '' : ' is-long'}">${esc(s.content)}</p>` : ''}</div>
    </div>`;
}
