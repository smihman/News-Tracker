import { useMemo } from 'react';
import { useColorScheme } from 'react-native';

import { useSettings } from '../lib/settings';

export interface Palette {
  dark: boolean;
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  textFaint: string;
  border: string;
  accent: string;
  accentSoft: string;
  onAccent: string;
  success: string;
  successSoft: string;
  warning: string;
}

const LIGHT: Palette = {
  dark: false,
  bg: '#F6F6F8',
  surface: '#FFFFFF',
  surfaceAlt: '#ECECF1',
  text: '#15151A',
  textMuted: '#5D5D6B',
  textFaint: '#8C8C98',
  border: '#E4E4EA',
  accent: '#4F46E5',
  accentSoft: '#E8E7FD',
  onAccent: '#FFFFFF',
  success: '#1B8A5A',
  successSoft: '#DDF3E8',
  warning: '#B26A00',
};

const DARK: Palette = {
  dark: true,
  bg: '#0D0D10',
  surface: '#18181D',
  surfaceAlt: '#25252C',
  text: '#F3F3F6',
  textMuted: '#A9A9B5',
  textFaint: '#76767F',
  border: '#2A2A31',
  accent: '#A5B4FC',
  accentSoft: '#2A2D52',
  onAccent: '#14143A',
  success: '#5BD39A',
  successSoft: '#173A2A',
  warning: '#F0B35A',
};

export interface Theme extends Palette {
  scale: number;
  /** taille de police ajustée au réglage « taille du texte » */
  fs: (size: number) => number;
}

export function useTheme(): Theme {
  const pref = useSettings((s) => s.theme);
  const scale = useSettings((s) => s.textScale);
  const system = useColorScheme();
  const dark = pref === 'sombre' || (pref === 'auto' && system === 'dark');
  return useMemo(() => ({ ...(dark ? DARK : LIGHT), scale, fs: (n: number) => Math.round(n * scale * 10) / 10 }), [dark, scale]);
}
