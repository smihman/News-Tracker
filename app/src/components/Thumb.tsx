import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { initials, spectreColor, SOURCES_BY_ID } from '../lib/sources';

interface Props {
  uri: string | null;
  sourceId: string;
  style: StyleProp<ViewStyle>;
  dimmed?: boolean;
  big?: boolean;
}

/** Image de l'article, ou visuel aux couleurs du média s'il n'y en a pas. */
export function Thumb({ uri, sourceId, style, dimmed, big }: Props) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = SOURCES_BY_ID[sourceId];
  const color = spectreColor(src?.spectre);
  const showImage = uri && failed !== uri;

  return (
    <View style={[styles.box, { backgroundColor: color }, style, dimmed && styles.dimmed]}>
      {showImage ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={180}
          recyclingKey={uri}
          cachePolicy="memory-disk"
          onError={() => setFailed(uri)}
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
