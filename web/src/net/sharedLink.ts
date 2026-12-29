/** Links the server makes for Share Diary and Share Your Room: `/?diary=<aid>` and `/?room=<aid>`. */
export interface SharedLink {
  to: 'diary' | 'room';
  aid: string;
}

/** The link in a query string. The number goes into request addresses, so nothing but digits passes. */
export function linkIn(query: string): SharedLink | null {
  const params = new URLSearchParams(query);
  for (const to of ['diary', 'room'] as const) {
    const aid = params.get(to) ?? '';
    if (/^[1-9]\d{0,18}$/.test(aid)) return { to, aid };
  }
  return null;
}

const KEPT = 'strawberry.link';
/** As long as a sign-in may take (`internal/bridge/auth.go`). */
const KEPT_FOR = 10 * 60_000;

/** Keeps a link while the player is at Discord, which may come back in another tab; `null` forgets it. */
export function keepLink(link: SharedLink | null): void {
  try {
    if (link) localStorage.setItem(KEPT, `${link.to}=${link.aid}&at=${Date.now()}`);
    else localStorage.removeItem(KEPT);
  } catch {
    // No storage in this browser: the player signs in without the link.
  }
}

export function keptLink(): SharedLink | null {
  try {
    const kept = localStorage.getItem(KEPT) ?? '';
    return Date.now() - Number(new URLSearchParams(kept).get('at')) < KEPT_FOR ? linkIn(kept) : null;
  } catch {
    return null;
  }
}
