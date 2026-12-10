/** Structural equality for plain records read from IndexedDB; anything exotic compares by identity. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const other = b as unknown[];
    return a.length === other.length && a.every((value, i) => deepEqual(value, other[i]));
  }
  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map && b instanceof Map) || a.size !== b.size) return false;
    for (const [key, value] of a) if (!b.has(key) || !deepEqual(value, b.get(key))) return false;
    return true;
  }
  const pa = Object.getPrototypeOf(a), pb = Object.getPrototypeOf(b);
  if ((pa !== Object.prototype && pa !== null) || (pb !== Object.prototype && pb !== null)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(key => Object.hasOwn(b, key) && deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

/** Keeps the previous row objects that did not change; returns `previous` itself when nothing changed. */
export function reuseRows<T extends { id: string }>(previous: readonly T[], next: readonly T[]): readonly T[] {
  const before = new Map(previous.map(row => [row.id, row]));
  let changed = previous.length !== next.length;
  const rows = next.map((row, i) => {
    const old = before.get(row.id);
    const kept = old !== undefined && deepEqual(old, row) ? old : row;
    if (kept !== previous[i]) changed = true;
    return kept;
  });
  return changed ? rows : previous;
}

/** Same Map contents (values by deep equality): keep the old Map so memo dependencies stay stable. */
export function reuseMap<K, V>(previous: ReadonlyMap<K, V>, next: Map<K, V>): ReadonlyMap<K, V> {
  if (previous.size !== next.size) return next;
  for (const [key, value] of next) if (!previous.has(key) || !deepEqual(previous.get(key), value)) return next;
  return previous;
}

export function reuseSet<T>(previous: ReadonlySet<T>, next: ReadonlySet<T>): ReadonlySet<T> {
  if (previous.size !== next.size) return next;
  for (const value of next) if (!previous.has(value)) return next;
  return previous;
}

/** True when two rows differ at most in fields that grouping, covers and artwork never read. */
export function sameForGrouping<T extends object>(a: T, b: T): boolean {
  if (a === b) return true;
  const { favorite: _fa, revision: _ra, ...ra } = a as Record<string, unknown>;
  const { favorite: _fb, revision: _rb, ...rb } = b as Record<string, unknown>;
  return deepEqual(ra, rb);
}

/** Returns `previous` while every row is equivalent under `same`, so downstream memos keep their inputs. */
export function stableList<T>(previous: readonly T[], next: readonly T[], same: (a: T, b: T) => boolean): readonly T[] {
  if (previous === next) return previous;
  return previous.length === next.length && next.every((row, i) => same(previous[i], row)) ? previous : next;
}

/** Keeps the previous value when the next one is structurally equal. */
export function reuseValue<T>(previous: T, next: T): T {
  return deepEqual(previous, next) ? previous : next;
}
