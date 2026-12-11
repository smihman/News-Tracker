import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { useTheme } from '../theme';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export function IconButton({ icon, onPress, label }: { icon: IconName; onPress: () => void; label: string }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={6}
      android_ripple={{ color: t.border, borderless: true, radius: 24 }}
      style={[styles.btn, { backgroundColor: t.surfaceAlt }]}
    >
      <MaterialCommunityIcons name={icon} size={22} color={t.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
});
