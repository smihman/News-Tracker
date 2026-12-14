import { Pressable, StyleSheet } from 'react-native';

import { hoverProps } from '../lib/web';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';


export function IconButton({ icon, onPress, label }: { icon: IconName; onPress: () => void; label: string }) {
  const t = useTheme();
  return (
    <Pressable {...hoverProps}
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={6}
      android_ripple={{ color: t.border, borderless: true, radius: 24 }}
      style={[styles.btn, { backgroundColor: t.surfaceAlt }]}
    >
      <Icon name={icon} size={22} color={t.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
});
