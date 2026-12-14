// Images allégées : les visuels des articles font souvent 1 200 px et plusieurs centaines de Ko.
// On les fait réduire à la taille affichée par wsrv.nl (service gratuit et open source de
// redimensionnement d'images), au format WebP : ~6 Ko par vignette au lieu de ~450 Ko.
// Si le service échoue (certains sites le refusent), Thumb retombe sur l'image d'origine.
import { Image } from 'expo-image';
import { Platform } from 'react-native';

import { Storage } from './kv';

const PROXY = 'https://wsrv.nl/?url=';

/** URL allégée : vignette carrée 300 px, ou grande image 1 000 px de large. */
export function resized(uri: string, big: boolean): string {
  const u = encodeURIComponent(uri);
  return big ? `${PROXY}${u}&w=1000&output=webp&q=72` : `${PROXY}${u}&w=300&h=300&fit=cover&output=webp&q=70`;
}

const CLEAN_KEY = 'images.lastClean';
const WEEK = 7 * 24 * 3_600_000;

/** Vide le cache d'images (disque + mémoire). */
export async function clearImageCache(): Promise<void> {
  await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]).catch(() => {});
  Storage.setItemSync(CLEAN_KEY, String(Date.now()));
}

/** Au démarrage : nettoyage hebdomadaire, pour que le cache d'images reste petit. */
export async function cleanImageCacheIfDue(): Promise<void> {
  if (Platform.OS === 'web') return; // le navigateur gère son cache
  const last = Number(Storage.getItemSync(CLEAN_KEY)) || 0;
  if (!last) {
    Storage.setItemSync(CLEAN_KEY, String(Date.now()));
    // Première fois avec les images allégées : on efface les grandes images déjà en cache
    await clearImageCache();
    return;
  }
  if (Date.now() - last > WEEK) await clearImageCache();
}
