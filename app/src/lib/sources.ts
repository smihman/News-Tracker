import data from '../../../shared/sources.json';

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
export const SOURCES_BY_ID: Record<string, Source> = Object.fromEntries(SOURCES.map((s) => [s.id, s]));

/** Actualité générale (onglet Fil) */
export const GENERAL_SOURCES = SOURCES.filter((s) => s.group !== 'finance');
/** Onglet Finance : rubriques éco + Les Échos et Alternatives Économiques */
export const FINANCE_SOURCE_IDS = SOURCES.filter((s) => s.group === 'finance' || s.id === 'lesechos' || s.id === 'alternativeseco').map(
  (s) => s.id,
);

/** Couleur sur l'axe gauche (rouge) → droite (bleu) ; vert d'eau si non positionné. */
const SPECTRE_COLORS: Record<string, string> = {
  '-3': '#B3261E',
  '-2': '#E0524A',
  '-1': '#EE8A7E',
  '0': '#8B7BC8',
  '1': '#6C9BD8',
  '2': '#3A6BC0',
  '3': '#1E3A7B',
};
export const SPECTRE_STEPS = [-3, -2, -1, 0, 1, 2, 3];

export function spectreColor(s: number | null | undefined): string {
  return s === null || s === undefined ? '#3E9C8C' : (SPECTRE_COLORS[String(s)] ?? '#8B7BC8');
}

/** Couleur d'une source : son bord politique, ou doré pour les sources finance. */
export function sourceColor(src: Source | undefined): string {
  if (src?.group === 'finance') return '#C9922E';
  return spectreColor(src?.spectre);
}

export function initials(name: string): string {
  const words = name
    .replace(/^(L'|Le |La |Les )/i, '')
    .split(/[\s-]+/)
    .filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
}

export type FilterKey = 'tout' | 'gauche' | 'centre' | 'droite' | 'independants' | `source:${string}`;

export const BASE_FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'tout', label: 'Tout' },
  { key: 'gauche', label: 'Gauche' },
  { key: 'centre', label: 'Centre' },
  { key: 'droite', label: 'Droite' },
  { key: 'independants', label: 'Indépendants' },
];

/** Sources du Fil (hors finance) correspondant à un filtre. */
export function sourcesForFilter(filter: FilterKey, enabled: string[]): string[] {
  const list = GENERAL_SOURCES.filter((s) => enabled.includes(s.id));
  switch (filter) {
    case 'tout':
      return list.map((s) => s.id);
    case 'gauche':
      return list.filter((s) => s.spectre !== null && s.spectre < 0).map((s) => s.id);
    case 'centre':
      return list.filter((s) => s.spectre === 0).map((s) => s.id);
    case 'droite':
      return list.filter((s) => s.spectre !== null && s.spectre > 0).map((s) => s.id);
    case 'independants':
      return list.filter((s) => s.group === 'independant').map((s) => s.id);
    default:
      return [filter.slice('source:'.length)];
  }
}

/** Résumé lisible de la couverture d'un sujet sur l'axe gauche-droite. */
export function coverageLabel(sourceIds: string[]): string {
  const sp = sourceIds.map((id) => SOURCES_BY_ID[id]?.spectre).filter((s): s is number => s !== null && s !== undefined);
  const left = sp.filter((s) => s < 0).length;
  const center = sp.filter((s) => s === 0).length;
  const right = sp.filter((s) => s > 0).length;
  const sides = [left && 'gauche', center && 'centre', right && 'droite'].filter(Boolean) as string[];
  if (sides.length === 3) return 'Couvert par tous les bords';
  if (sides.length === 0) return 'Médias hors axe';
  if (sides.length === 1) return `Couvert surtout ${sides[0] === 'centre' ? 'au centre' : `à ${sides[0]}`}`;
  return `Couvert ${sides.map((s) => (s === 'centre' ? 'au centre' : `à ${s}`)).join(' et ')}`;
}
