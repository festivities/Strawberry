/** Names of shop items. Most shop rows come without one; the bridge looks them up and remembers them for all players. */

const names = new Map<string, string>();

/** Maximum item codes sent in a single `POST /api/item-names` request (well under bridge `nameMaxAsk = 20000`). */
export const ITEM_NAME_CHUNK = 5000;

export const itemName = (row: { itemCode: string; name?: string }): string => row.name || names.get(row.itemCode) || '';

/** Learns the names of these items in bounded deduplicated chunks; one that cannot be loaded stays unnamed. */
export async function loadItemNames(codes: string[]): Promise<void> {
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const c of codes) {
    if (!c || names.has(c) || seen.has(c)) continue;
    seen.add(c);
    missing.push(c);
  }
  if (missing.length === 0) return;
  for (let i = 0; i < missing.length; i += ITEM_NAME_CHUNK) {
    const chunk = missing.slice(i, i + ITEM_NAME_CHUNK).filter((c) => !names.has(c));
    if (chunk.length === 0) continue;
    const resp = await fetch('/api/item-names', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(chunk),
    });
    if (!resp.ok) break;
    for (const [code, name] of Object.entries((await resp.json()) as Record<string, string>)) {
      names.set(code, name);
    }
  }
}

/** The rows whose name has every word of `query` (or exact 9-char `itemCode` match), each item once. */
export function searchRows<T extends { itemCode: string; name?: string }>(rows: readonly T[], query: string): T[] {
  const trimmed = query.trim().toLowerCase();
  const words = trimmed.split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  return rows.filter((r) => {
    if (seen.has(r.itemCode)) return false;
    seen.add(r.itemCode);
    if (trimmed.length === 9 && r.itemCode.toLowerCase() === trimmed) return true;
    const name = itemName(r).toLowerCase();
    return words.every((w) => name.includes(w));
  });
}

function applyTileName(t: HTMLElement, name: string): void {
  t.dataset.name = name;
  const label = t.querySelector<HTMLElement>('.lp-tile-name');
  if (label && !label.textContent) label.textContent = name;
  const aria = t.getAttribute('aria-label');
  if (aria && aria.startsWith('Item,')) {
    t.setAttribute('aria-label', aria.replace(/^Item,/, `${name},`));
  }
}

/** Loads and fills names for all unnamed `[data-item]` tiles inside `container` (works on touch/mobile too). */
export function fillVisibleTileNames(container: ParentNode): void {
  if (typeof fetch !== 'function') return;
  const tiles = [...container.querySelectorAll<HTMLElement>('[data-item]:not([data-name])')];
  if (tiles.length === 0) return;
  const need: string[] = [];
  for (const t of tiles) {
    const code = t.dataset.item;
    if (!code) continue;
    const known = names.get(code);
    if (known) applyTileName(t, known);
    else if (!names.has(code)) need.push(code);
  }
  if (need.length === 0) return;
  void loadItemNames(need)
    .then(() => {
      for (const t of tiles) {
        const code = t.dataset.item;
        if (!code || t.hasAttribute('data-name')) continue;
        const name = names.get(code);
        if (name) applyTileName(t, name);
      }
    })
    .catch(() => undefined);
}

/** Shows an item's name while the mouse or keyboard focus is on its tile: fills `data-name` of the whole grid at once. */
export function nameTiles(e: Event): void {
  if (e instanceof PointerEvent && e.pointerType !== 'mouse') return;
  const tile = (e.target as Element).closest?.('[data-item]');
  if (!tile || tile.hasAttribute('data-name')) return;
  const parent = tile.parentElement;
  if (parent) fillVisibleTileNames(parent);
}
