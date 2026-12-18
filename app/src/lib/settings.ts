import { Storage } from './kv';

import { SOURCES } from './sources';
import { createStore, useStore } from './store';

export type CardStyle = 'mixte' | 'grandes' | 'compactes';
export type ThemePref = 'auto' | 'clair' | 'sombre';
export type FinanceView = 'marches' | 'portefeuille';
export type TodayView = 'sujets' | 'heures';

export interface Settings {
  disabledSources: string[];
  /** URL du Worker Cloudflare ; vide = lecture directe des flux depuis le téléphone */
  apiUrl: string;
  cardStyle: CardStyle;
  textScale: number;
  theme: ThemePref;
  /** notifications « digest prêt » matin / midi / soir */
  digestNotifications: boolean;
  /** l'utilisateur a déjà répondu à la proposition d'activer les notifications */
  notificationsAsked: boolean;
  /** « Mes actions » : tickers suivis (analyse IA dans l'onglet Finance) */
  tickers: { symbol: string; name: string }[];
  /** notification quand une action a une actualité importante */
  tickerAlerts: boolean;
  /** encart « En bref » replié en haut du Fil */
  briefCollapsed: boolean;
  /** alertes info urgentes (push Firebase) */
  urgentAlerts: boolean;
  /** l'utilisateur a déjà répondu à la proposition d'activer les alertes */
  alertsAsked: boolean;
  /** dernier jeton Firebase inscrit auprès du serveur */
  pushToken: string;
  /** onglet Finance : dernière sous-page ouverte */
  financeView: FinanceView;
  /** onglet Aujourd'hui : vue par sujets ou heure par heure */
  todayView: TodayView;
  /** thèmes masqués (Aujourd'hui, « Le point ») */
  hiddenThemes: string[];
  /** n'afficher que les infos importantes (Aujourd'hui) */
  importantOnly: boolean;
  /** « Le point » : heures de la notification (0-23), vide = désactivé */
  pointHours: number[];
  /** « Le point » déjà proposé une fois (activation automatique à 12 h et 19 h si les alertes sont actives) */
  pointAsked: boolean;
  /** vitesse de la lecture à voix haute */
  speechRate: number;
}

/** Serveur par défaut : celui du dépôt (surchargeable par la variable GitHub API_URL). */
export const DEFAULT_API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').trim() || 'https://news-worker.smihman.workers.dev';

const KEY = 'settings.v2';
const OLD_KEY = 'settings.v1';

const DEFAULTS: Settings = {
  disabledSources: [],
  apiUrl: DEFAULT_API_URL,
  cardStyle: 'mixte',
  textScale: 1,
  theme: 'auto',
  digestNotifications: false,
  notificationsAsked: false,
  tickers: [],
  tickerAlerts: false,
  briefCollapsed: false,
  urgentAlerts: false,
  alertsAsked: false,
  pushToken: '',
  financeView: 'marches',
  todayView: 'sujets',
  hiddenThemes: [],
  importantOnly: false,
  pointHours: [],
  pointAsked: false,
  speechRate: 1,
};

function load(): Settings {
  try {
    const raw = Storage.getItemSync(KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
    // Migration depuis la v1 : on garde les préférences, mais une URL vide prend le serveur par défaut
    const old = Storage.getItemSync(OLD_KEY);
    if (old) {
      const v1 = JSON.parse(old) as Partial<Settings>;
      return { ...DEFAULTS, ...v1, apiUrl: v1.apiUrl?.trim() || DEFAULT_API_URL };
    }
  } catch {
    /* réglages illisibles : valeurs par défaut */
  }
  return DEFAULTS;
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
