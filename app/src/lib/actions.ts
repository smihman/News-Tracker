import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { Alert, Linking, Platform, Share } from 'react-native';

import { isWebUrl } from '../../../shared/feed/parser.ts';
import type { Article } from './db';
import { settingsStore, updateSettings } from './settings';
import { SOURCES_BY_ID } from './sources';

export function openArticle(a: Article, toolbarColor: string) {
  return openLink(a.url, toolbarColor);
}

/** Ouvre une page dans l'onglet de navigateur intégré (Custom Tab), sinon dans le navigateur. */
export async function openLink(url: string, toolbarColor: string) {
  if (!isWebUrl(url)) return;
  if (Platform.OS === 'web') {
    // Nouvel onglet isolé de la page (la page ouverte ne peut pas rediriger le site)
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  try {
    await WebBrowser.openBrowserAsync(url, {
      toolbarColor,
      showTitle: true,
      enableBarCollapsing: true,
      enableDefaultShareMenuItem: true,
      createTask: false,
    });
  } catch {
    await Linking.openURL(url);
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
