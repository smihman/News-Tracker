import data from '../../shared/sources.json' with { type: 'json' };

export type Group = 'generaliste' | 'independant' | 'finance';
export type Acces = 'gratuit' | 'partiel' | 'payant';

export interface Source {
  id: string;
  name: string;
  site: string;
  feed: string;
  group: Group;
  positionnement: string;
  specialite: string;
  spectre: number | null;
  acces: Acces;
  lang?: string;
  stripTitleSuffix?: string;
  stripTitlePattern?: string;
  noSummary?: boolean;
}

export const SOURCES: Source[] = data.sources as Source[];
export const SOURCES_BY_ID = new Map(SOURCES.map((s) => [s.id, s]));

/** Sources de l'actualité générale (onglets L'essentiel et Fil). */
export const GENERAL_IDS = SOURCES.filter((s) => s.group !== 'finance').map((s) => s.id);
/** Sources du digest finance : rubriques éco + Les Échos et Alternatives Économiques. */
export const FINANCE_IDS = SOURCES.filter((s) => s.group === 'finance' || s.id === 'lesechos' || s.id === 'alternativeseco').map(
  (s) => s.id,
);

const SPECTRE_LABEL: Record<string, string> = {
  '-3': 'gauche radicale',
  '-2': 'gauche',
  '-1': 'centre-gauche',
  '0': 'centre',
  '1': 'centre-droit',
  '2': 'droite',
  '3': 'droite identitaire',
};
export function spectreLabel(s: number | null): string {
  return s === null ? 'hors axe' : (SPECTRE_LABEL[String(s)] ?? 'centre');
}
