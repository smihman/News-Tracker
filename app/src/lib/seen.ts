// Vue « Sujets » : ce que l'utilisateur a déjà vu, sujet par sujet. Un sujet affiché à l'écran
// (au moins une seconde) est noté vu avec sa dernière mise à jour ; il redevient « nouveau »
// s'il évolue ensuite. Rien à faire de la part de l'utilisateur.
import { useMemo } from 'react';

import type { Story } from '../../../shared/stories.ts';
import { hourlyStore, isMajor, useStories } from './hourly';
import { Storage } from './kv';
import { useSettings } from './settings';
import { createStore, useStore } from './store';

const KEY = 'seen.stories.v1';

/** jour (AAAA-MM-JJ) → identifiant du sujet → instant de la dernière mise à jour vue */
type SeenMap = Record<string, Record<string, number>>;

function load(): SeenMap {
  try {
    const raw = Storage.getItemSync(KEY);
    return raw ? (JSON.parse(raw) as SeenMap) : {};
  } catch {
    return {};
  }
}

export const seenStore = createStore<{ map: SeenMap }>({ map: load() });

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function save() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    // On ne garde que les 3 derniers jours
    const map = seenStore.get().map;
    const keep = Object.keys(map).sort().slice(-3);
    Storage.setItemSync(KEY, JSON.stringify(Object.fromEntries(keep.map((d) => [d, map[d]]))));
  }, 800);
}

/** Note des sujets comme vus (jusqu'à leur dernière mise à jour). */
export function markSeen(day: string, stories: Pick<Story, 'id' | 'lastAt'>[]) {
  const cur = seenStore.get().map[day] ?? {};
  const changed = stories.filter((s) => (cur[s.id] ?? 0) < s.lastAt);
  if (!changed.length) return;
  const next = { ...cur };
  for (const s of changed) next[s.id] = s.lastAt;
  seenStore.set((st) => ({ map: { ...st.map, [day]: next } }));
  save();
}

/** Copie figée de ce qui était vu (l'affichage reste stable pendant la lecture). */
export const seenSnapshot = (day: string): Record<string, number> => ({ ...(seenStore.get().map[day] ?? {}) });

/** Aucune visite enregistrée ce jour-là. */
export const firstVisit = (day: string) => !Object.keys(seenStore.get().map[day] ?? {}).length;

/** Sujet nouveau ou mis à jour depuis qu'il a été vu. */
export const isFresh = (s: Pick<Story, 'id' | 'lastAt'>, seen: Record<string, number>) => s.lastAt > (seen[s.id] ?? 0);

/** Compteur de l'onglet L'essentiel : grands sujets nouveaux ou mis à jour depuis la dernière visite. */
export function useFreshCount(): number {
  const data = useStore(hourlyStore, (s) => s.today.data);
  const day = data?.today ? data.day : '';
  const seen = useStore(seenStore, (s) => s.map[day]);
  const hidden = useSettings((s) => s.hiddenThemes);
  const stories = useStories(data?.today ? data : null);
  return useMemo(
    () => stories.filter((s) => isMajor(s) && !hidden.includes(s.theme) && isFresh(s, seen ?? {})).length,
    [stories, seen, hidden],
  );
}

// ---------- Éditions de L'essentiel déjà ouvertes ----------

const ED_KEY = 'seen.editions.v1';
function loadEditions(): string[] {
  try {
    const raw = Storage.getItemSync(ED_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}
export const editionsStore = createStore<{ ids: string[] }>({ ids: loadEditions() });

/** Édition affichée : elle n'est plus signalée comme nouvelle. */
export function markEditionOpened(id: string) {
  const ids = editionsStore.get().ids;
  if (ids.includes(id)) return;
  const next = [...ids, id].slice(-20);
  editionsStore.set({ ids: next });
  Storage.setItemSync(ED_KEY, JSON.stringify(next));
}
