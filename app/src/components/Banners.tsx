import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { tap } from '../lib/actions';
import { enableDigestNotifications } from '../lib/notifications';
import { enableUrgentAlerts, pushAvailable } from '../lib/push';
import { updateSettings, useSettings } from '../lib/settings';
import { installUpdate, useUpdate } from '../lib/updates';
import { useTheme } from '../theme';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

function Banner({ icon, title, text, primary, secondary }: {
  icon: IconName;
  title: string;
  text: string;
  primary: { label: string; onPress: () => void };
  secondary?: { label: string; onPress: () => void };
}) {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.accentSoft }]}>
      <View style={styles.row}>
        <MaterialCommunityIcons name={icon} size={22} color={t.accent} />
        <Text style={[styles.title, { color: t.text }]}>{title}</Text>
      </View>
      <Text style={[styles.text, { color: t.textMuted }]}>{text}</Text>
      <View style={styles.actions}>
        {secondary ? (
          <Pressable onPress={secondary.onPress} style={styles.btnGhost} hitSlop={6}>
            <Text style={[styles.btnGhostText, { color: t.textMuted }]}>{secondary.label}</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={primary.onPress} style={[styles.btn, { backgroundColor: t.accent }]}>
          <Text style={[styles.btnText, { color: t.onAccent }]}>{primary.label}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Nouvelle version disponible sur GitHub. */
export function UpdateBanner() {
  const update = useUpdate();
  if (!update) return null;
  return (
    <Banner
      icon="download"
      title={`Kiosque ${update.version} est disponible`}
      text="Téléchargez la nouvelle version puis ouvrez le fichier pour l'installer. Vos articles et réglages sont conservés."
      primary={{
        label: 'Mettre à jour',
        onPress: () => {
          tap();
          installUpdate(update);
        },
      }}
    />
  );
}

/** Proposition (une seule fois) d'activer les notifications du digest. */
export function NotificationPrompt() {
  const asked = useSettings((s) => s.notificationsAsked);
  if (asked || Platform.OS === 'web') return null;
  return (
    <Banner
      icon="bell-ring-outline"
      title="Être prévenu quand le digest est prêt ?"
      text="Une notification à 7 h, 12 h et 18 h. Vous pourrez la couper dans les réglages."
      primary={{
        label: 'Activer',
        onPress: () => {
          tap();
          void enableDigestNotifications();
        },
      }}
      secondary={{ label: 'Plus tard', onPress: () => updateSettings({ notificationsAsked: true }) }}
    />
  );
}

/** Proposition (une seule fois, après celle du digest) d'activer les alertes info urgentes. */
export function AlertsPrompt() {
  const notificationsAsked = useSettings((s) => s.notificationsAsked);
  const asked = useSettings((s) => s.alertsAsked);
  if (!pushAvailable || asked || !notificationsAsked) return null;
  return (
    <Banner
      icon="alarm-light-outline"
      title="Être alerté des infos urgentes ?"
      text="Attentat, catastrophe, chute du gouvernement, grande annonce… Quelques alertes par jour au plus ; la nuit, seulement l'essentiel."
      primary={{
        label: 'Activer',
        onPress: () => {
          tap();
          void enableUrgentAlerts();
        },
      }}
      secondary={{ label: 'Non merci', onPress: () => updateSettings({ alertsAsked: true }) }}
    />
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 12, marginBottom: 12, borderRadius: 22, padding: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, fontSize: 16, fontWeight: '800' },
  text: { fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 12, marginTop: 4 },
  btn: { paddingHorizontal: 18, height: 40, borderRadius: 20, justifyContent: 'center' },
  btnText: { fontWeight: '700', fontSize: 14.5 },
  btnGhost: { paddingHorizontal: 8, height: 40, justifyContent: 'center' },
  btnGhostText: { fontWeight: '700', fontSize: 14.5 },
});
