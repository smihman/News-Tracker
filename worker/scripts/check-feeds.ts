// Vérifie les 20 flux depuis la machine locale avec le même code que le Worker.
// Usage : npm run check-feeds [-- <id> ...]

import { fetchFeed } from '../../shared/feed/feed.ts';
import { SOURCES } from '../src/sources.ts';

const only = process.argv.slice(2);
const list = only.length ? SOURCES.filter((s) => only.includes(s.id)) : SOURCES;

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : '-');
const fmt = (ms: number | null) => (ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '?');

const rows = await Promise.all(
  list.map(async (s) => {
    const t0 = Date.now();
    try {
      const r = await fetchFeed(s.feed, { timeoutMs: 20000 });
      const n = r.items.length;
      const dates = r.items.map((i) => i.publishedAt).filter((x): x is number => x !== null);
      return {
        source: s.id,
        ok: n > 0 ? 'OK' : 'VIDE',
        http: r.status,
        items: n,
        image: pct(r.items.filter((i) => i.image).length, n),
        resume: pct(r.items.filter((i) => i.summary).length, n),
        date: pct(dates.length, n),
        recent: fmt(dates.length ? Math.max(...dates) : null),
        ko: Math.round(r.bytes / 1024),
        ms: Date.now() - t0,
        exemple: r.items[0]?.title.slice(0, 60) ?? '',
      };
    } catch (e) {
      return { source: s.id, ok: 'ERREUR', http: (e as { status?: number }).status ?? 0, exemple: (e as Error).message };
    }
  }),
);

console.table(rows);
const bad = rows.filter((r) => r.ok !== 'OK');
console.log(`\n${rows.length - bad.length}/${rows.length} flux OK${bad.length ? ` — à revoir : ${bad.map((b) => b.source).join(', ')}` : ''}`);
