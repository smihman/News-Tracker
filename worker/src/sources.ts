import data from '../../shared/sources.json' with { type: 'json' };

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
export const SOURCES_BY_ID = new Map(SOURCES.map((s) => [s.id, s]));
