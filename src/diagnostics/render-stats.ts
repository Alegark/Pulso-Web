/**
 * Test-only render counters. They exist only when a test environment installs
 * `globalThis.__PULSO_RENDER_STATS__` before the app loads; production never does.
 */
type Stats = Record<string, number>;
export function countRender(name: string): void {
  const stats = (globalThis as { __PULSO_RENDER_STATS__?: Stats }).__PULSO_RENDER_STATS__;
  if (stats) stats[name] = (stats[name] ?? 0) + 1;
}
