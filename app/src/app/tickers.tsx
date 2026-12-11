import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { tap } from '../lib/actions';
import { setTickerAlertsTask } from '../lib/background';
import { ensureNotificationPermission } from '../lib/notifications';
import { updateSettings, useSettings } from '../lib/settings';
import { cleanSymbol, SUGGESTIONS } from '../lib/tickers';
import { useTheme } from '../theme';

const MAX = 12;

export default function TickersScreen() {
  const t = useTheme();
  const tickers = useSettings((s) => s.tickers);
  const alerts = useSettings((s) => s.tickerAlerts);
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');

  const add = (sym: string, nm: string) => {
    const s = cleanSymbol(sym);
    if (!s) return Alert.alert('Ticker invalide', 'Exemples : NVDA, AAPL, MC.PA, BTC-USD');
    if (tickers.some((x) => x.symbol === s)) return Alert.alert('Déjà suivi', `${s} est déjà dans vos actions.`);
    if (tickers.length >= MAX) return Alert.alert('Limite atteinte', `Vous pouvez suivre ${MAX} actions au maximum.`);
    tap();
    updateSettings({ tickers: [...tickers, { symbol: s, name: nm.replace(/[,:]/g, ' ').trim().slice(0, 40) }] });
    setSymbol('');
    setName('');
  };

  const remove = (s: string) => {
    tap();
    updateSettings({ tickers: tickers.filter((x) => x.symbol !== s) });
  };

  const toggleAlerts = async (v: boolean) => {
    tap();
    if (v && !(await ensureNotificationPermission())) {
      Alert.alert('Notifications bloquées', 'Autorisez les notifications de Kiosque dans les paramètres Android.');
      return;
    }
    updateSettings({ tickerAlerts: v });
    await setTickerAlertsTask(v).catch(() => {});
  };

  const suggestions = SUGGESTIONS.filter((x) => !tickers.some((y) => y.symbol === x.symbol));

  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={[styles.intro, { color: t.textMuted }]}>
        Pour chaque action, l'IA résume l'actualité des 36 dernières heures (nos sources, Yahoo Finance) et estime son importance.
        L'analyse apparaît en haut de l'onglet Finance.
      </Text>

      <View style={[styles.card, { backgroundColor: t.surface }]}>
        <Text style={[styles.label, { color: t.text }]}>Ajouter une action</Text>
        <View style={styles.form}>
          <TextInput
            value={symbol}
            onChangeText={(v) => setSymbol(v.toUpperCase())}
            placeholder="Ticker (NVDA)"
            placeholderTextColor={t.textFaint}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={12}
            selectionColor={t.accent}
            style={[styles.input, styles.inputSymbol, { backgroundColor: t.surfaceAlt, color: t.text }]}
          />
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Nom (Nvidia)"
            placeholderTextColor={t.textFaint}
            autoCorrect={false}
            maxLength={40}
            selectionColor={t.accent}
            onSubmitEditing={() => add(symbol, name)}
            style={[styles.input, styles.flex, { backgroundColor: t.surfaceAlt, color: t.text }]}
          />
        </View>
        <Text style={[styles.hint, { color: t.textMuted }]}>
          Le nom sert à trouver les articles qui parlent de l'entreprise : indiquez-le tel qu'il apparaît dans la presse.
        </Text>
        <Pressable onPress={() => add(symbol, name)} style={[styles.addBtn, { backgroundColor: t.accent }]}>
          <MaterialCommunityIcons name="plus" size={20} color={t.onAccent} />
          <Text style={[styles.addText, { color: t.onAccent }]}>Ajouter</Text>
        </Pressable>
        {suggestions.length ? (
          <View style={styles.chips}>
            {suggestions.map((s) => (
              <Pressable key={s.symbol} onPress={() => add(s.symbol, s.name)} style={[styles.chip, { backgroundColor: t.surfaceAlt }]}>
                <Text style={[styles.chipSym, { color: t.text }]}>{s.symbol}</Text>
                <Text style={[styles.chipName, { color: t.textMuted }]}>{s.name}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>

      <Text style={[styles.section, { color: t.textMuted }]}>
        MES ACTIONS ({tickers.length}/{MAX})
      </Text>
      <View style={[styles.card, styles.list, { backgroundColor: t.surface }]}>
        {tickers.length === 0 ? (
          <Text style={[styles.empty, { color: t.textMuted }]}>Aucune action suivie pour l'instant.</Text>
        ) : (
          tickers.map((x, i) => (
            <View key={x.symbol} style={[styles.row, i < tickers.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.border }]}>
              <View style={[styles.symbol, { backgroundColor: t.accentSoft }]}>
                <Text style={[styles.symbolText, { color: t.accent }]}>{x.symbol}</Text>
              </View>
              <Text style={[styles.name, { color: t.text }]} numberOfLines={1}>
                {x.name || '—'}
              </Text>
              <Pressable onPress={() => remove(x.symbol)} hitSlop={10} accessibilityLabel={`Retirer ${x.symbol}`}>
                <MaterialCommunityIcons name="close-circle-outline" size={22} color={t.textFaint} />
              </Pressable>
            </View>
          ))
        )}
      </View>

      <View style={[styles.card, styles.alertRow, { backgroundColor: t.surface }]}>
        <MaterialCommunityIcons name="bell-ring-outline" size={22} color={t.accent} />
        <View style={styles.flex}>
          <Text style={[styles.label, { color: t.text, marginBottom: 2 }]}>Alerte si actu importante</Text>
          <Text style={[styles.hint, { color: t.textMuted, marginTop: 0 }]}>
            Vérifié en arrière-plan environ toutes les heures (Android choisit le moment exact) : résultats, rachat, enquête, forte
            variation…
          </Text>
        </View>
        <Switch
          value={alerts}
          onValueChange={toggleAlerts}
          trackColor={{ true: t.accent, false: t.surfaceAlt }}
          thumbColor={alerts ? t.onAccent : t.textFaint}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingBottom: 40, paddingTop: 4 },
  intro: { marginHorizontal: 20, marginBottom: 12, fontSize: 13.5, lineHeight: 19 },
  card: { marginHorizontal: 12, marginBottom: 12, borderRadius: 20, padding: 16 },
  label: { fontSize: 15.5, fontWeight: '700', marginBottom: 10 },
  form: { flexDirection: 'row', gap: 8 },
  input: { height: 46, borderRadius: 14, paddingHorizontal: 14, fontSize: 15 },
  inputSymbol: { width: 130, fontWeight: '800', letterSpacing: 0.5 },
  hint: { fontSize: 12.5, lineHeight: 17, marginTop: 8 },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderRadius: 22, marginTop: 12 },
  addText: { fontWeight: '700', fontSize: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 17 },
  chipSym: { fontWeight: '800', fontSize: 13 },
  chipName: { fontSize: 12.5, fontWeight: '600' },
  section: { fontSize: 13, fontWeight: '700', letterSpacing: 0.8, marginHorizontal: 24, marginTop: 4, marginBottom: 8 },
  list: { paddingVertical: 4 },
  empty: { paddingVertical: 12, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  symbol: { paddingHorizontal: 10, height: 28, borderRadius: 10, justifyContent: 'center', minWidth: 64, alignItems: 'center' },
  symbolText: { fontWeight: '900', fontSize: 13.5, letterSpacing: 0.5 },
  name: { flex: 1, fontSize: 15, fontWeight: '600' },
  alertRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
