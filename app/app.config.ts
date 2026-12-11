import type { ConfigContext, ExpoConfig } from 'expo/config';

// Numéro de build fourni par GitHub Actions (github.run_number) : il doit augmenter
// à chaque APK pour qu'Android accepte la mise à jour par-dessus la version installée.
const build = Number(process.env.BUILD_NUMBER ?? '1');

export default ({ config }: ConfigContext): ExpoConfig =>
  ({
    ...config,
    version: `1.0.${build}`,
    android: { ...config.android, versionCode: build },
  }) as ExpoConfig;
