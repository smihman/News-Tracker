// Outils communs : texte et heure de Paris (changements d'heure compris).

/** Coupe proprement à `n` caractères (fin de mot) avec « … ». */
export const clip = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…');

/** Minuscules, sans accents ni ponctuation, espaces simples : pour comparer des titres ou des noms. */
export const normText = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// ---------- Heure de Paris ----------

const FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function parisFields(ms: number) {
  const p = Object.fromEntries(FMT.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Jour de Paris « AAAA-MM-JJ ». */
export function parisDay(ms: number): string {
  const f = parisFields(ms);
  return `${f.y}-${pad(f.mo)}-${pad(f.d)}`;
}

/** Heure de Paris « HH:MM ». */
export function parisHHMM(ms: number): string {
  const f = parisFields(ms);
  return `${pad(f.h)}:${pad(f.mi)}`;
}

export const parisHour = (ms: number): number => parisFields(ms).h;

/** Décalage Paris − UTC (ms) à l'instant donné. */
function offset(ms: number): number {
  const f = parisFields(ms);
  return Date.UTC(f.y, f.mo - 1, f.d, f.h, f.mi, f.s) - Math.floor(ms / 1000) * 1000;
}

/** Instant UTC du début de l'heure `hour` du jour `day` (heure de Paris). */
export function hourStart(day: string, hour: number): number {
  const [y, mo, d] = day.split('-').map(Number);
  const naive = Date.UTC(y, mo - 1, d, hour);
  const t = naive - offset(naive);
  return naive - offset(t);
}

export function previousDay(day: string): string {
  return parisDay(hourStart(day, 12) - 24 * 3_600_000);
}
