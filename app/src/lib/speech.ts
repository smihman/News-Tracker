// « Écouter » : lecture à voix haute (synthèse vocale du téléphone ou du navigateur, gratuite, hors ligne).
// Toute la liste est confiée d'un coup au moteur vocal : la lecture continue écran éteint ou app en fond.
import * as Speech from 'expo-speech';

import { settingsStore, updateSettings } from './settings';
import { createStore, useStore } from './store';

export interface Track {
  /** libellé court affiché dans le lecteur */
  label: string;
  text: string;
}

interface SpeechState {
  playing: boolean;
  title: string;
  index: number;
  total: number;
  label: string;
}

const IDLE: SpeechState = { playing: false, title: '', index: 0, total: 0, label: '' };
export const speechStore = createStore<SpeechState>(IDLE);
export const useSpeech = <S>(sel: (s: SpeechState) => S) => useStore(speechStore, sel);

export const RATES = [1, 1.2, 1.4, 0.9];

let tracks: Track[] = [];
/** Chaque (re)lancement invalide les rappels des lectures précédentes. */
let session = 0;

/** Écrit pour l'oreille : « 15 h 30 » → « 15 heures 30 », abréviations courantes en toutes lettres. */
export function spoken(text: string): string {
  return text
    .replace(/\b(\d{1,2}) ?h ?(\d{2})\b/g, '$1 heures $2')
    .replace(/\b1 ?h\b/g, '1 heure')
    .replace(/\b(\d{1,2}) ?h\b/g, '$1 heures')
    .replace(/(\d) ?Md ?€/g, '$1 milliards d’euros')
    .replace(/(\d) ?M ?€/g, '$1 millions d’euros')
    .replace(/(\d) ?Md ?\$/g, '$1 milliards de dollars')
    .replace(/(\d) ?M ?\$/g, '$1 millions de dollars')
    .replace(/\s*[·•|]\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, Math.max(200, (Speech.maxSpeechInputLength || 4000) - 1));
}

/** Durée estimée (minutes) à la vitesse choisie. */
export function minutesOf(list: Track[], rate = settingsStore.get().speechRate): number {
  const words = list.reduce((n, tr) => n + tr.text.split(/\s+/).length, 0);
  return Math.max(1, Math.round(words / (165 * rate)));
}

function finish() {
  tracks = [];
  speechStore.set(IDLE);
}

function queue(from: number) {
  const id = ++session;
  const rate = settingsStore.get().speechRate;
  speechStore.set({ playing: true, index: from, total: tracks.length, label: tracks[from].label });
  tracks.slice(from).forEach((tr, k) => {
    const i = from + k;
    Speech.speak(spoken(tr.text), {
      language: 'fr-FR',
      rate,
      onStart: () => {
        if (id === session) speechStore.set({ index: i, label: tr.label });
      },
      onDone: () => {
        if (id === session && i === tracks.length - 1) finish();
      },
      onError: () => {
        if (id === session) finish();
      },
    });
  });
}

/** Lit une liste (remplace la lecture en cours). */
export async function play(title: string, list: Track[], from = 0): Promise<void> {
  session++;
  await Speech.stop().catch(() => {});
  tracks = list.filter((tr) => tr.text.trim());
  if (!tracks.length) return finish();
  speechStore.set({ title });
  queue(Math.min(from, tracks.length - 1));
}

export async function stopSpeech(): Promise<void> {
  session++;
  finish();
  await Speech.stop().catch(() => {});
}

/** Passe au sujet suivant (ou s'arrête après le dernier). */
export async function nextTrack(): Promise<void> {
  const { index, playing } = speechStore.get();
  if (!playing) return;
  if (index + 1 >= tracks.length) return stopSpeech();
  session++;
  await Speech.stop().catch(() => {});
  queue(index + 1);
}

/** Vitesse suivante (1× → 1,2× → 1,4× → 0,9×) ; reprend la piste en cours à la nouvelle vitesse. */
export async function cycleRate(): Promise<void> {
  const cur = settingsStore.get().speechRate;
  const rate = RATES[(RATES.indexOf(cur) + 1) % RATES.length] ?? 1;
  updateSettings({ speechRate: rate });
  const { index, playing } = speechStore.get();
  if (!playing) return;
  session++;
  await Speech.stop().catch(() => {});
  queue(index);
}

export const rateLabel = (r: number) => `${String(r).replace('.', ',')}×`;
