// Site web : même interface que expo-sqlite/kv-store, sur le localStorage du navigateur.
// Les erreurs (navigation privée, quota dépassé) sont ignorées : l'app fonctionne sans cache.
export const Storage = {
  getItemSync(key: string): string | null {
    try {
      return globalThis.localStorage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  setItemSync(key: string, value: string): void {
    try {
      globalThis.localStorage?.setItem(key, value);
    } catch {
      /* quota ou stockage indisponible */
    }
  },
  removeItemSync(key: string): void {
    try {
      globalThis.localStorage?.removeItem(key);
    } catch {
      /* stockage indisponible */
    }
  },
};
