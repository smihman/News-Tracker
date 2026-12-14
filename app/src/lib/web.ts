// Particularités du site web (react-native-web) : vrais liens, survol. Sans effet dans l'app Android.
import { Platform } from 'react-native';

import { isWebUrl } from '../../../shared/feed/parser.ts';

export const WEB = Platform.OS === 'web';

/** Effet de survol à la souris (règle CSS « [data-hover] » de public/index.html). */
export const hoverProps: object = WEB ? { dataSet: { hover: '1' } } : {};

/**
 * Props d'un élément qui ouvre un article.
 * - App : toucher = onglet de navigateur intégré ; appui long = menu (partager, masquer le média).
 * - Site : un vrai lien, ouvert dans un nouvel onglet et isolé de la page (noopener) ; le navigateur
 *   garde ses gestes habituels (clic du milieu, copier l'adresse du lien…).
 */
export function articleLinkProps(url: string, open: () => void, menu?: () => void): object {
  if (!WEB) return { onPress: open, onLongPress: menu, delayLongPress: 350 };
  return isWebUrl(url)
    ? { href: url, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' }, dataSet: { hover: '1' } }
    : {};
}
