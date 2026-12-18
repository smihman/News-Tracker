// Vue « Sujets » de l'onglet Aujourd'hui, commune au Worker et à l'app : les brèves des rapports
// horaires portent l'identifiant de leur sujet (« s »). Un sujet regroupe toutes les brèves de la
// journée sur la même affaire, de la plus récente à la plus ancienne.

export interface StoryBreve {
  text: string;
  articles: string[];
  top?: boolean;
  /** identifiant du sujet du jour (absent tant que l'heure n'a pas été rangée par sujet) */
  s?: string;
}

export interface StoryReport {
  day: string;
  hour: number;
  /** rapport de nuit : fin de la période (6 pour 1 h → 6 h) */
  endHour?: number;
  generatedAt: number;
  themes: { key: string; breves?: StoryBreve[] }[];
}

export interface StoryMeta {
  title: string;
  theme: string;
}

export interface StoryUpdate {
  hour: number;
  /** rapport de nuit : fin de la période */
  endHour?: number;
  /** moment où l'info est parue dans l'app (génération du rapport de l'heure) */
  at: number;
  text: string;
  articles: string[];
  top: boolean;
}

export interface Story {
  id: string;
  title: string;
  theme: string;
  /** au moins une info importante */
  top: boolean;
  /** tous les articles du sujet */
  articles: string[];
  /** nombre de médias différents (si connu) */
  sources: number;
  /** de la plus récente à la plus ancienne */
  updates: StoryUpdate[];
  lastAt: number;
}

/** Repère horaire d'une info : « 15 h », ou « Nuit » pour le rapport 1 h → 6 h. */
export const hourLabel = (u: { hour: number; endHour?: number }) => (u.endHour && u.endHour - u.hour > 1 ? 'Nuit' : `${u.hour} h`);

/**
 * Grand sujet : important et repris par plusieurs médias (ou suivi sur plusieurs heures). Les autres
 * infos importantes sont présentées en bref.
 */
export const isMajor = (s: Story) => s.top && (s.sources >= 2 || s.updates.length >= 2);

/**
 * Regroupe les brèves rangées par sujet. Tri : sujets importants d'abord, puis les plus repris
 * (nombre de médias), puis les plus récents. `sourceOf` donne le média d'un article.
 */
export function buildStories(
  reports: StoryReport[],
  meta: Record<string, StoryMeta>,
  sourceOf: (articleId: string) => string | undefined = () => undefined,
): Story[] {
  const byId = new Map<string, Story>();
  for (const r of reports) {
    for (const th of r.themes) {
      for (const b of th.breves ?? []) {
        if (!b.s) continue;
        let st = byId.get(b.s);
        if (!st) {
          const m = meta[b.s];
          st = { id: b.s, title: m?.title ?? b.text, theme: m?.theme ?? th.key, top: false, articles: [], sources: 0, updates: [], lastAt: 0 };
          byId.set(b.s, st);
        }
        st.updates.push({ hour: r.hour, ...(r.endHour ? { endHour: r.endHour } : {}), at: r.generatedAt, text: b.text, articles: b.articles, top: !!b.top });
        st.articles.push(...b.articles);
        st.top = st.top || !!b.top;
        st.lastAt = Math.max(st.lastAt, r.generatedAt);
      }
    }
  }
  const stories = [...byId.values()];
  for (const st of stories) {
    st.updates.sort((a, b) => b.hour - a.hour || Number(b.top) - Number(a.top));
    st.articles = [...new Set(st.articles)];
    const srcs = new Set(st.articles.map(sourceOf).filter((x): x is string => !!x));
    st.sources = srcs.size || st.articles.length;
  }
  return stories.sort((a, b) => Number(b.top) - Number(a.top) || b.sources - a.sources || b.lastAt - a.lastAt);
}
