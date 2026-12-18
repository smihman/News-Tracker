// L'essentiel : les sujets du jour, présentés par période (éditions de 7 h, 12 h, 18 h, puis « En cours »).
// Chaque bloc d'une édition (rédigé par l'IA) est relié à son sujet du jour par les articles qu'ils
// partagent : le bloc affiche ensuite les nouveautés du sujet parues après l'édition. Aucun appel IA ici.
import { isMajor, type Story, type StoryUpdate } from '../../../shared/stories.ts';
import type { DigestPayload, DigestTopic, Edition } from './digest';
import { THEME_LABELS } from './hourly';

/** Heures (rapports horaires) couvertes par chaque édition : [début, fin[. */
export const EDITION_HOURS: Record<Edition, [number, number]> = { matin: [0, 7], midi: [7, 12], soir: [12, 18] };

/** Le sujet a une info parue sur la période [a, b[. */
export const inWindow = (s: Story, a: number, b: number) => s.updates.some((u) => u.hour >= a && u.hour < b);

export interface Block {
  index: number;
  topic: DigestTopic;
  /** sujet du jour correspondant (absent : affaire de la veille, ou sans article commun) */
  story: Story | null;
  /** infos du sujet parues après l'édition, la plus récente d'abord */
  after: StoryUpdate[];
}

/** Relie chaque bloc de l'édition au sujet du jour qui partage le plus d'articles avec lui. */
export function editionBlocks(p: DigestPayload, stories: Story[]): Block[] {
  const end = EDITION_HOURS[p.digest.edition][1];
  const used = new Set<string>();
  return p.digest.topics.map((topic, index) => {
    const ids = new Set(topic.articles);
    let story: Story | null = null;
    let best = 0;
    for (const s of stories) {
      if (used.has(s.id)) continue;
      const n = s.articles.reduce((c, a) => c + (ids.has(a) ? 1 : 0), 0);
      if (n > best) {
        best = n;
        story = s;
      }
    }
    if (story) used.add(story.id);
    return { index, topic, story, after: story ? story.updates.filter((u) => u.hour >= end) : [] };
  });
}

/** Rang d'importance : grand sujet, puis info importante, puis secondaire. */
const rank = (s: Story) => (isMajor(s) ? 0 : s.top ? 1 : 2);

export interface ThemeGroup {
  key: string;
  label: string;
  stories: Story[];
}

/** Sujets rangés par thème (ordre des thèmes de l'app), les plus importants en tête de chaque thème. */
export function groupByTheme(list: Story[]): ThemeGroup[] {
  return THEME_LABELS.map(([key, label]) => ({
    key,
    label,
    stories: list
      .filter((s) => (THEME_LABELS.some(([k]) => k === s.theme) ? s.theme : 'autre') === key)
      .sort((a, b) => rank(a) - rank(b) || b.sources - a.sources || b.lastAt - a.lastAt),
  })).filter((g) => g.stories.length > 0);
}
