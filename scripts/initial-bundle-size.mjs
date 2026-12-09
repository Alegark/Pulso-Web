import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {resolve} from 'node:path';
/** Gzip size of what index.html loads before the app can start (entry script, preloads, stylesheets). */
export function initialBundle(dist = 'dist') {
  const html = readFileSync(resolve(dist, 'index.html'), 'utf8');
  const urls = new Set();
  for (const tag of html.match(/<(script|link)\b[^>]*>/g) ?? []) {
    const href = /(?:src|href)="(\/assets\/[^"]+)"/.exec(tag)?.[1];
    if (href && (tag.startsWith('<script') || /rel="(modulepreload|stylesheet)"/.test(tag))) urls.add(href);
  }
  const files = [...urls].map(url => ({url, gzip: gzipSync(readFileSync(resolve(dist, url.slice(1)))).length}));
  const js = files.filter(f => f.url.endsWith('.js')).reduce((n, f) => n + f.gzip, 0);
  const css = files.filter(f => f.url.endsWith('.css')).reduce((n, f) => n + f.gzip, 0);
  return {files, js, css, total: js + css};
}
if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const result = initialBundle(process.argv[2]);
  console.log(JSON.stringify({js_kb: +(result.js / 1024).toFixed(1), css_kb: +(result.css / 1024).toFixed(1), total_kb: +(result.total / 1024).toFixed(1), files: result.files.length}));
}
