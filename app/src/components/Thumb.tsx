import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { resized } from '../lib/images';
import { initials, sourceColor, SOURCES_BY_ID } from '../lib/sources';

interface Props {
  uri: string | null;
  sourceId: string;
  style: StyleProp<ViewStyle>;
  dimmed?: boolean;
  big?: boolean;
}

/**
 * Image de l'article, allégée (taille affichée, WebP) ; si l'allègement échoue, image d'origine ;
 * sinon, visuel aux couleurs du média.
 */
export function Thumb({ uri, sourceId, style, dimmed, big }: Props) {
  // 0 = image allégée, 1 = image d'origine, 2 = aucune image
  const [step, setStep] = useState<{ uri: string | null; n: number }>({ uri, n: 0 });
  const n = step.uri === uri ? step.n : 0;
  const src = SOURCES_BY_ID[sourceId];
  const color = sourceColor(src);
  const shown = uri && n < 2 ? (n === 0 ? resized(uri, !!big) : uri) : null;

  return (
    <View style={[styles.box, { backgroundColor: color }, style, dimmed && styles.dimmed]}>
      {shown ? (
        <Image
          source={{ uri: shown }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={180}
          recyclingKey={shown}
          cachePolicy="memory-disk"
          onError={() => setStep({ uri, n: n + 1 })}
        />
      ) : (
        <>
          <View style={[StyleSheet.absoluteFill, styles.sheen]} />
          <Text style={[styles.initials, big && styles.initialsBig]}>{initials(src?.name ?? sourceId)}</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  dimmed: { opacity: 0.55 },
  sheen: { backgroundColor: 'rgba(255,255,255,0.12)', transform: [{ rotate: '-18deg' }, { translateY: -40 }, { scaleX: 2 }] },
  initials: { color: 'rgba(255,255,255,0.95)', fontSize: 22, fontWeight: '800', letterSpacing: 1 },
  initialsBig: { fontSize: 44, letterSpacing: 2 },
});
