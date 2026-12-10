/** Continuous lists render a bounded prefix and grow as the reader nears the end. */
export const PROGRESSIVE_ROW_STEP = 60;
/** Rows committed per frame while a step fills in, so no single task grows long. */
export const PROGRESSIVE_ROW_CHUNK = 15;

export function progressiveLimit(total: number, requested: number, step = PROGRESSIVE_ROW_STEP) {
 const wanted = Math.max(step, Number.isFinite(requested) ? requested : step);
 return Math.max(0, Math.min(total, wanted));
}
