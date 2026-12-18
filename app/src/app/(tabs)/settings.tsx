import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { UpdateBanner } from '../../components/Banners';
import { Icon, type IconName } from '../../components/Icon';
import { ScreenHeader } from '../../components/ScreenHeader';
import { tap } from '../../lib/actions';
import { clearArticles, countArticles } from '../../lib/db';
import { clearImageCache } from '../../lib/images';
import { apiBase, updateSettings, useSettings, type CardStyle, type ThemePref } from '../../lib/settings';
import { useStore } from '../../lib/store';
import { syncNow, syncStore, testApi } from '../../lib/sync';
import { disableDigestNotifications, enableDigestNotifications } from '../../lib/notifications';
import { disableUrgentAlerts, enableUrgentAlerts, pushAvailable, setPointHours, type AlertsResult } from '../../lib/push';
import { SOURCES } from '../../lib/sources';
import { checkForUpdate, currentVersion, installUpdate, useUpdateChecking } from '../../lib/updates';
import { useTheme, type Theme } from '../../theme';


function Section({ title, children, t }: { title: string; children: ReactNode; t: Theme }) {
  return (
    <View style={styles.sectionWrap}>
      <Text style={[styles.sectionTitle, { color: t.textMuted }]}>{title.toUpperCase()}</Text>
      <View style={[styles.card, { backgroundColor: t.surface }]}>{children}</View>
    </View>
  );
}

function Row({ icon, label, hint, right, onPress, t, last }: {
  icon: IconName;
  label: string;
  hint?: string;
  right?: ReactNode;
  onPress?: () => void;
  t: Theme;
  last?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      android_ripple={onPress ? { color: t.border } : undefined}
      style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.border }]}
    >
      <View style={[styles.rowIcon, { backgroundColor: t.accentSoft }]}>
        <Icon name={icon} size={19} color={t.accent} />
      </View>
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, { color: t.text, fontSize: t.fs(15.5) }]}>{label}</Text>
        {hint ? <Text style={[styles.rowHint, { color: t.textMuted, fontSize: t.fs(13) }]}>{hint}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

/** Heures proposées pour « Le point » (4 au plus). */
const POINT_HOURS = [8, 10, 12, 14, 17, 19, 21, 22];

const hoursText = (h: number[]) => h.map((x) => `${x} h`).join(', ').replace(/, ([^,]*)$/, ' et $1');

function pushError(r: AlertsResult) {
  if (r === 'denied')
    Alert.alert(
      'Notifications bloquées',
      'Autorisez les notifications de Kiosque dans les paramètres Android (Applications → Kiosque → Notifications).',
    );
  else if (r === 'error') Alert.alert('Inscription impossible', 'Le serveur ne répond pas. Réessayez dans un moment.');
}

function Segmented<T extends string | number>({ options, value, onChange, t }: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  t: Theme;
}) {
  return (
    <View style={[styles.segment, { backgroundColor: t.surfaceAlt }]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            style={[styles.segItem, active && { backgroundColor: t.surface, elevation: 2 }]}
          >
            <Text style={[styles.segText, { color: active ? t.text : t.textMuted }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function SettingsScreen() {
  const t = useTheme();
  const s = useSettings((x) => x);
  const syncing = useStore(syncStore, (x) => x.syncing);
  const [apiDraft, setApiDraft] = useState(s.apiUrl);
  const [testing, setTesting] = useState(false);
  const [cached, setCached] = useState<number | null>(null);
  const syncId = useStore(syncStore, (x) => x.syncId);
  const checking = useUpdateChecking();

  const toggleNotifications = async (v: boolean) => {
    tap();
    if (!v) return disableDigestNotifications();
    const ok = await enableDigestNotifications();
    if (!ok)
      Alert.alert(
        'Notifications bloquées',
        'Autorisez les notifications de Kiosque dans les paramètres Android (Applications → Kiosque → Notifications).',
      );
  };

  const toggleAlerts = async (v: boolean) => {
    tap();
    if (!v) return disableUrgentAlerts();
    pushError(await enableUrgentAlerts());
  };

  const togglePointHour = async (h: number) => {
    tap();
    const on = s.pointHours.includes(h);
    if (!on && s.pointHours.length >= 4) {
      Alert.alert('4 heures au plus', 'Retirez d’abord une heure pour en choisir une autre.');
      return;
    }
    pushError(await setPointHours(on ? s.pointHours.filter((x) => x !== h) : [...s.pointHours, h]));
  };

  const checkUpdate = async () => {
    tap();
    const u = await checkForUpdate(true);
    if (u)
      Alert.alert(`Version ${u.version} disponible`, 'Télécharger et installer maintenant ?', [
        { text: 'Plus tard', style: 'cancel' },
        { text: 'Mettre à jour', onPress: () => installUpdate(u) },
      ]);
    else Alert.alert('Kiosque est à jour', `Vous avez la dernière version (${currentVersion()}).`);
  };

  useEffect(() => {
    void countArticles().then(setCached);
  }, [syncId]);

  const saveApi = async () => {
    const url = apiDraft.trim().replace(/\/+$/, '');
    if (url === s.apiUrl) return;
    if (url && !/^https?:\/\//i.test(url)) {
      Alert.alert('Adresse invalide', 'Elle doit commencer par https://');
      return;
    }
    updateSettings({ apiUrl: url });
    if (url) {
      setTesting(true);
      try {
        Alert.alert('Serveur connecté', await testApi(url));
        void syncNow();
      } catch (e) {
        Alert.alert('Serveur injoignable', `${e instanceof Error ? e.message : e}\n\nL'app continue en lecture directe tant que le serveur ne répond pas.`);
      } finally {
        setTesting(false);
      }
    } else {
      void syncNow();
    }
  };

  const mode = apiBase(s) ? 'Serveur Cloudflare' : 'Lecture directe des flux';

  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <ScreenHeader title="Réglages" />
      <UpdateBanner />

      <Section title="Mon kiosque" t={t}>
        <Row
          t={t}
          icon="playlist-check"
          label="Médias suivis"
          hint={`${SOURCES.length - s.disabledSources.length} sur ${SOURCES.length} · presse, indépendants et finance`}
          onPress={() => {
            tap();
            router.push('/sources');
          }}
          right={<Icon name="chevron-right" size={22} color={t.textFaint} />}
        />
        <Row
          t={t}
          icon="chart-line"
          label="Mes actions"
          hint={
            s.tickers.length
              ? `${s.tickers.map((x) => x.symbol).join(', ')}${s.tickerAlerts ? ' · alertes activées' : ''}`
              : 'Analyse IA et alertes sur vos valeurs (NVDA, AAPL…)'
          }
          onPress={() => {
            tap();
            router.push('/tickers');
          }}
          right={<Icon name="chevron-right" size={22} color={t.textFaint} />}
        />
        <Row
          t={t}
          icon="bell-ring-outline"
          label="Notification du digest"
          hint="À 7 h 10, 12 h 10 et 18 h 10, quand le résumé est prêt"
          right={
            <Switch
              value={s.digestNotifications}
              onValueChange={toggleNotifications}
              trackColor={{ true: t.accent, false: t.surfaceAlt }}
              thumbColor={s.digestNotifications ? t.onAccent : t.textFaint}
            />
          }
        />
        <Row
          t={t}
          icon="alarm-light-outline"
          label="Alertes info urgentes"
          hint={
            pushAvailable
              ? "Attentat, catastrophe, grande annonce… quelques-unes par jour au plus ; la nuit, seulement l'essentiel"
              : 'Disponibles dans une prochaine version de l’app'
          }
          right={
            <Switch
              value={s.urgentAlerts}
              disabled={!pushAvailable}
              onValueChange={toggleAlerts}
              trackColor={{ true: t.accent, false: t.surfaceAlt }}
              thumbColor={s.urgentAlerts ? t.onAccent : t.textFaint}
            />
          }
        />
        <Row
          t={t}
          last={!pushAvailable}
          icon="format-list-bulleted"
          label="Le point de la journée"
          hint={
            !pushAvailable
              ? 'Disponible dans une prochaine version de l’app'
              : s.pointHours.length
                ? `À ${hoursText(s.pointHours)} : les sujets du moment, lisibles dans la notification`
                : 'Les sujets du moment en une notification, aux heures choisies ci-dessous'
          }
        />
        {pushAvailable ? (
          <View style={styles.hours}>
            {POINT_HOURS.map((h) => {
              const on = s.pointHours.includes(h);
              return (
                <Pressable
                  key={h}
                  onPress={() => void togglePointHour(h)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={[styles.hour, { backgroundColor: on ? t.accent : t.surfaceAlt }]}
                >
                  <Text style={[styles.hourText, { color: on ? t.onAccent : t.textMuted }]}>{h} h</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </Section>

      <Section title="Affichage" t={t}>
        <View style={styles.block}>
          <Text style={[styles.blockLabel, { color: t.text }]}>Cartes</Text>
          <Segmented<CardStyle>
            t={t}
            value={s.cardStyle}
            onChange={(v) => updateSettings({ cardStyle: v })}
            options={[
              { value: 'mixte', label: 'Mixte' },
              { value: 'grandes', label: 'Grandes' },
              { value: 'compactes', label: 'Compactes' },
            ]}
          />
        </View>
        <View style={styles.block}>
          <Text style={[styles.blockLabel, { color: t.text }]}>Taille du texte</Text>
          <Segmented<number>
            t={t}
            value={s.textScale}
            onChange={(v) => updateSettings({ textScale: v })}
            options={[
              { value: 0.9, label: 'Petit' },
              { value: 1, label: 'Normal' },
              { value: 1.12, label: 'Grand' },
              { value: 1.25, label: 'Très grand' },
            ]}
          />
        </View>
        <View style={styles.block}>
          <Text style={[styles.blockLabel, { color: t.text }]}>Thème</Text>
          <Segmented<ThemePref>
            t={t}
            value={s.theme}
            onChange={(v) => updateSettings({ theme: v })}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'clair', label: 'Clair' },
              { value: 'sombre', label: 'Sombre' },
            ]}
          />
        </View>
      </Section>

      <Section title="Actualisation" t={t}>
        <Row
          t={t}
          icon="refresh"
          label="Actualiser maintenant"
          hint={`Mode : ${mode}`}
          onPress={() => {
            tap();
            void syncNow();
          }}
          right={syncing ? <ActivityIndicator color={t.accent} /> : null}
        />
        <View style={styles.block}>
          <View style={styles.apiHead}>
            <Icon name="server-network" size={18} color={t.accent} />
            <Text style={[styles.blockLabel, styles.apiTitle, { color: t.text }]}>Serveur (facultatif)</Text>
            {testing ? <ActivityIndicator color={t.accent} /> : null}
          </View>
          <TextInput
            value={apiDraft}
            onChangeText={setApiDraft}
            onEndEditing={saveApi}
            placeholder="https://news-worker.xxx.workers.dev"
            placeholderTextColor={t.textFaint}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            selectionColor={t.accent}
            style={[styles.input, { backgroundColor: t.surfaceAlt, color: t.text }]}
          />
          <Text style={[styles.rowHint, { color: t.textMuted, marginTop: 6 }]}>
            Avec le serveur Cloudflare : chargement instantané, historique et images complétées. Laissez vide pour lire les flux
            directement depuis le téléphone.
          </Text>
        </View>
      </Section>

      <Section title="Données" t={t}>
        <Row
          t={t}
          last
          icon="delete-outline"
          label="Vider le cache"
          hint={cached !== null ? `${cached} articles enregistrés sur le téléphone` : undefined}
          onPress={() =>
            Alert.alert('Vider le cache ?', 'Les articles et les images enregistrés sur le téléphone seront rechargés depuis le serveur.', [
              { text: 'Annuler', style: 'cancel' },
              {
                text: 'Vider',
                style: 'destructive',
                onPress: async () => {
                  await Promise.all([clearArticles(), clearImageCache()]);
                  setCached(0);
                  void syncNow();
                },
              },
            ])
          }
        />
      </Section>

      <Section title="Application" t={t}>
        <Row
          t={t}
          last
          icon="update"
          label={`Kiosque ${currentVersion()}`}
          hint="Vérifier s'il existe une nouvelle version"
          right={checking ? <ActivityIndicator color={t.accent} /> : null}
          onPress={checkUpdate}
        />
      </Section>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 40 },
  sectionWrap: { marginTop: 14 },
  sectionTitle: { fontSize: 13, fontWeight: '700', letterSpacing: 0.8, marginHorizontal: 24, marginBottom: 8 },
  card: { marginHorizontal: 12, borderRadius: 20, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, gap: 14 },
  rowIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontWeight: '600' },
  rowHint: { lineHeight: 18, fontSize: 13 },
  block: { paddingHorizontal: 16, paddingVertical: 12 },
  blockLabel: { fontSize: 15, fontWeight: '600', marginBottom: 10 },
  segment: { flexDirection: 'row', borderRadius: 14, padding: 4 },
  segItem: { flex: 1, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 13.5, fontWeight: '700' },
  apiHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  apiTitle: { flex: 1, marginBottom: 0 },
  hours: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 16, paddingLeft: 66, marginTop: -4 },
  hour: { minWidth: 56, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  hourText: { fontSize: 14, fontWeight: '800' },
  input: { height: 46, borderRadius: 14, paddingHorizontal: 14, fontSize: 15, marginTop: 10 },
});
