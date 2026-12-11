import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { Alert, Linking, Share } from 'react-native';

import type { Article } from './db';
import { setRead } from './library';
import { settingsStore, updateSettings } from './settings';
import { SOURCES_BY_ID } from './sources';

export async function openArticle(a: Article, toolbarColor: string) {
  setRead(a.url, true);
  try {
    await WebBrowser.openBrowserAsync(a.url, {
      toolbarColor,
      showTitle: true,
      enableBarCollapsing: true,
      enableDefaultShareMenuItem: true,
      createTask: false,
    });
  } catch {
    await Linking.openURL(a.url);
  }
}

export function shareArticle(a: Article) {
  const src = SOURCES_BY_ID[a.source]?.name;
  void Share.share({ message: `${a.title}${src ? ` — ${src}` : ''}\n${a.url}` });
}

export function hideSource(id: string) {
  const cur = settingsStore.get().disabledSources;
  if (!cur.includes(id)) updateSettings({ disabledSources: [...cur, id] });
}

/** Menu de l'appui long sur un article. */
export function articleMenu(a: Article) {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  const src = SOURCES_BY_ID[a.source];
  Alert.alert(a.title, undefined, [
    { text: 'Partager', onPress: () => shareArticle(a) },
    ...(src ? [{ text: `Masquer ${src.name}`, onPress: () => hideSource(src.id) }] : []),
    { text: 'Annuler', style: 'cancel' as const },
  ]);
}

export const tap = () => void Haptics.selectionAsync();
export const bump = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
