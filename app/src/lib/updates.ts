// Vérifie s'il existe un APK plus récent dans les Releases GitHub (dépôt public).
import Constants from 'expo-constants';
import { Storage } from './kv';
import { Linking, Platform } from 'react-native';

import { createStore, useStore } from './store';

const REPO = 'smihman/News-Tracker';
const CHECK_KEY = 'update.lastCheck';

export interface UpdateInfo {
  version: string;
  apkUrl: string;
  pageUrl: string;
}

export const updateStore = createStore<{ update: UpdateInfo | null; checking: boolean; checkedAt: number | null }>({
  update: null,
  checking: false,
  checkedAt: Number(Storage.getItemSync(CHECK_KEY)) || null,
});

export const currentVersion = () => Constants.expoConfig?.version ?? '0.0.0';

function newer(a: string, b: string): boolean {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

/** `force` ignore le délai de 6 h entre deux vérifications. Renvoie la mise à jour trouvée. */
export async function checkForUpdate(force = false): Promise<UpdateInfo | null> {
  if (Platform.OS === 'web') return null; // le site est toujours à jour
  const { checkedAt, update } = updateStore.get();
  if (!force && checkedAt && Date.now() - checkedAt < 6 * 3_600_000) return update;
  updateStore.set({ checking: true });
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;
    const rel = (await res.json()) as { tag_name: string; html_url: string; assets: { name: string; browser_download_url: string }[] };
    const version = rel.tag_name.replace(/^v/, '');
    const apk = rel.assets.find((a) => a.name.endsWith('.apk'));
    const found = apk && newer(version, currentVersion()) ? { version, apkUrl: apk.browser_download_url, pageUrl: rel.html_url } : null;
    const now = Date.now();
    Storage.setItemSync(CHECK_KEY, String(now));
    updateStore.set({ update: found, checkedAt: now });
    return found;
  } catch {
    return null;
  } finally {
    updateStore.set({ checking: false });
  }
}

/** Ouvre le téléchargement de l'APK : Android propose ensuite de l'installer. */
export function installUpdate(u: UpdateInfo) {
  void Linking.openURL(u.apkUrl);
}

export const useUpdate = () => useStore(updateStore, (s) => s.update);
export const useUpdateChecking = () => useStore(updateStore, (s) => s.checking);
