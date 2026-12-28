/** Names of shop items. Most shop rows come without one; the bridge looks them up and remembers them for all players. */

const names = new Map<string, string>();

export const itemName = (row: { itemCode: string; name?: string }): string => row.name || names.get(row.itemCode) || '';

/** Learns the names of these items; one that cannot be loaded stays unnamed. */
export async function loadItemNames(codes: string[]): Promise<void> {
  const missing = codes.filter((c) => !names.has(c));
  if (missing.length === 0) return;
  const resp = await fetch('/api/item-names', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(missing),
  });
  if (!resp.ok) return;
  for (const [code, name] of Object.entries((await resp.json()) as Record<string, string>)) names.set(code, name);
}

/** The rows whose name has every word of `query`, each item once. */
export function searchRows<T extends { itemCode: string; name?: string }>(rows: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  return rows.filter((r) => {
    if (seen.has(r.itemCode)) return false;
    seen.add(r.itemCode);
    const name = itemName(r).toLowerCase();
    return words.every((w) => name.includes(w));
  });
}

/** Shows an item's name while the mouse or the keyboard focus is on its tile: fills `data-name` of the whole grid at once. */
export function nameTiles(e: Event): void {
  if (e instanceof PointerEvent && e.pointerType !== 'mouse') return;
  const tile = (e.target as Element).closest?.('[data-item]');
  if (!tile || tile.hasAttribute('data-name')) return;
  const tiles = [...tile.parentElement!.querySelectorAll<HTMLElement>('[data-item]:not([data-name])')];
  void loadItemNames(tiles.map((t) => t.dataset.item!)).then(() => {
    for (const t of tiles) {
      const name = names.get(t.dataset.item!);
      if (name) t.dataset.name = name;
    }
  });
}
