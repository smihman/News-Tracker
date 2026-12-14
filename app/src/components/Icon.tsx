// Icônes de l'app : police réduite aux icônes utilisées (voir scripts/icons.mjs).
// On n'importe jamais le paquet « @expo/vector-icons » entier : il embarquerait ~5 Mo de polices.
import createIconSet from '@expo/vector-icons/createIconSet';

import { GLYPHS } from './iconGlyphs';

export const Icon = createIconSet(GLYPHS, 'kiosque-icons', require('../../assets/fonts/kiosque-icons.ttf'));

export type IconName = keyof typeof GLYPHS;
