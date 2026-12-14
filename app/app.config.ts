import type { ConfigContext, ExpoConfig } from 'expo/config';

// Module Node lu au build (pas de types Node dans ce projet React Native)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { existsSync } = require('fs') as { existsSync: (path: string) => boolean };

// Numéro de build fourni par GitHub Actions (github.run_number) : il doit augmenter
// à chaque APK pour qu'Android accepte la mise à jour par-dessus la version installée.
const build = Number(process.env.BUILD_NUMBER ?? '1');

export default ({ config, projectRoot }: ConfigContext): ExpoConfig => {
  // Alertes push : google-services.json (projet Firebase) est écrit par la CI depuis un secret GitHub.
  // Absent, l'app fonctionne normalement, sans alertes push.
  const push = existsSync(`${projectRoot}/google-services.json`);
  return {
    ...config,
    version: `1.0.${build}`,
    android: { ...config.android, versionCode: build, ...(push ? { googleServicesFile: './google-services.json' } : {}) },
    extra: { ...config.extra, push },
  } as ExpoConfig;
};
