// Mise en page selon l'écran : téléphone (app ou navigateur mobile) ou grand écran (site sur ordinateur).
import { useWindowDimensions } from 'react-native';

import { WEB } from './web';

/** Largeur de lecture : au-delà, les lignes deviennent trop longues à lire. */
export const CONTENT_MAX = 760;
/** Largeur de la barre latérale des onglets sur grand écran. */
export const SIDEBAR = 232;

/** Site sur grand écran (tablette en paysage, ordinateur) : onglets en barre latérale. */
export function useWide(): boolean {
  const { width } = useWindowDimensions();
  return WEB && width >= 900;
}
