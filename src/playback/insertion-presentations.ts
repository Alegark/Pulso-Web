/** Presentation guards of queue insertions: dropped when the operation ends, never more than the cap. */
export const INSERTION_PRESENTATION_LIMIT = 64;
export function createInsertionPresentations(limit = INSERTION_PRESENTATION_LIMIT) {
  const entries = new Map<string, () => boolean>();
  return {
    get: (id: string) => entries.get(id),
    has: (id: string) => entries.has(id),
    set(id: string, current: () => boolean) {
      entries.delete(id);
      entries.set(id, current);
      while (entries.size > limit) entries.delete(entries.keys().next().value as string);
    },
    delete: (id: string) => entries.delete(id),
    get size() { return entries.size; },
  };
}

/**
 * Phases after which no further status can arrive for an intent. A `failed` status may still be followed by
 * `uncertain` when the cleanup of its resources fails, so it does not end the presentation; the cap bounds the rest.
 */
export function endsInsertionPresentation(phase: string): boolean {
  return phase === 'inserted' || phase === 'cancelled' || phase === 'uncertain';
}
