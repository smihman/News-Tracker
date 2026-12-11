import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRef, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import ReanimatedSwipeable, { SwipeDirection, type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import { bump } from '../lib/actions';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export interface SwipeAction {
  label: string;
  icon: IconName;
  color: string;
  textColor: string;
  onTrigger: () => void;
}

interface Props {
  children: ReactNode;
  /** balayage vers la droite (panneau de gauche) */
  right: SwipeAction;
  /** balayage vers la gauche (panneau de droite) */
  left: SwipeAction;
}

function Panel({ action, align }: { action: SwipeAction; align: 'flex-start' | 'flex-end' }) {
  return (
    <View style={[styles.panel, { backgroundColor: action.color, alignItems: align }]}>
      <View style={styles.panelInner}>
        <MaterialCommunityIcons name={action.icon} size={24} color={action.textColor} />
        <Text style={[styles.panelText, { color: action.textColor }]}>{action.label}</Text>
      </View>
    </View>
  );
}

/** Ligne balayable : l'action se déclenche au relâchement puis la ligne se referme. */
export function SwipeableRow({ children, right, left }: Props) {
  const ref = useRef<SwipeableMethods>(null);
  return (
    <View style={styles.wrap}>
      <ReanimatedSwipeable
        ref={ref}
        // Le geste ne démarre qu'après 32 px de glissement horizontal franc : un défilement
        // vertical légèrement en biais ne déclenche plus le balayage.
        dragOffsetFromLeft={32}
        dragOffsetFromRight={-32}
        friction={1.6}
        leftThreshold={80}
        rightThreshold={80}
        overshootLeft={false}
        overshootRight={false}
        containerStyle={styles.container}
        renderLeftActions={() => <Panel action={right} align="flex-start" />}
        renderRightActions={() => <Panel action={left} align="flex-end" />}
        onSwipeableOpen={(direction) => {
          bump();
          if (direction === SwipeDirection.RIGHT) right.onTrigger();
          else left.onTrigger();
          ref.current?.close();
        }}
      >
        {children}
      </ReanimatedSwipeable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 10 },
  container: { overflow: 'visible' },
  panel: { width: 140, marginHorizontal: 12, borderRadius: 20, justifyContent: 'center' },
  panelInner: { alignItems: 'center', paddingHorizontal: 22, gap: 4 },
  panelText: { fontSize: 12.5, fontWeight: '700' },
});
