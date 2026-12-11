import data from '../../../shared/sources.json';

export type Group = 'generaliste' | 'independant';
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
}

export const SOURCES: Source[] = data.sources as Source[];
export const SOURCES_BY_ID: Record<string, Source> = Object.fromEntries(SOURCES.map((s) => [s.id, s]));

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
export function spectreColor(s: number | null | undefined): string {
  return s === null || s === undefined ? '#3E9C8C' : (SPECTRE_COLORS[String(s)] ?? '#8B7BC8');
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

export function sourcesForFilter(filter: FilterKey, enabled: string[]): string[] {
  const list = SOURCES.filter((s) => enabled.includes(s.id));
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
