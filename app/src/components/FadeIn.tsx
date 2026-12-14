import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Platform, type StyleProp, type ViewStyle } from 'react-native';

/** Apparition en fondu, avec une légère descente (animation native de React Native). */
export function FadeIn({ children, style, pointerEvents }: { children: ReactNode; style?: StyleProp<ViewStyle>; pointerEvents?: 'box-none' }) {
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(progress, { toValue: 1, duration: 220, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [progress]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] });
  return (
    <Animated.View pointerEvents={pointerEvents} style={[style, { opacity: progress, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}
