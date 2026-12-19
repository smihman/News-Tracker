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

/** Colonne d'appoint à droite (très grand écran) et espace entre les colonnes. */
export const ASIDE = 400;
export const COL_GAP = 20;
/** Largeur utile sur très grand écran : colonne de lecture + colonne d'appoint (ou deux colonnes de cartes). */
export const CONTENT_XWIDE = CONTENT_MAX + COL_GAP + ASIDE;

/** Site sur très grand écran (≥ 1400 px : barre latérale + deux colonnes de lecture) : L'essentiel, Fil. */
export function useXWide(): boolean {
  const { width } = useWindowDimensions();
  return WEB && width >= 1400;
}
