import Storage from 'expo-sqlite/kv-store';

import { SOURCES } from './sources';
import { createStore, useStore } from './store';

export type CardStyle = 'mixte' | 'grandes' | 'compactes';
export type ThemePref = 'auto' | 'clair' | 'sombre';

export interface Settings {
  disabledSources: string[];
  /** URL du Worker Cloudflare ; vide = lecture directe des flux depuis le téléphone */
  apiUrl: string;
  cardStyle: CardStyle;
  textScale: number;
  theme: ThemePref;
  hideRead: boolean;
}

const KEY = 'settings.v1';

const DEFAULTS: Settings = {
  disabledSources: [],
  apiUrl: (process.env.EXPO_PUBLIC_API_URL ?? '').trim(),
  cardStyle: 'mixte',
  textScale: 1,
  theme: 'auto',
  hideRead: false,
};

function load(): Settings {
  try {
    const raw = Storage.getItemSync(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export const settingsStore = createStore<Settings>(load());

export function updateSettings(patch: Partial<Settings>) {
  settingsStore.set(patch);
  Storage.setItemSync(KEY, JSON.stringify(settingsStore.get()));
}

export function useSettings<S>(selector: (s: Settings) => S): S {
  return useStore(settingsStore, selector);
}

export function enabledSourceIds(s: Settings = settingsStore.get()): string[] {
  return SOURCES.filter((src) => !s.disabledSources.includes(src.id)).map((src) => src.id);
}

export function apiBase(s: Settings = settingsStore.get()): string | null {
  const u = s.apiUrl.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(u) ? u : null;
}
