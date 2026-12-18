import { Pressable, StyleSheet, Text, View } from 'react-native';

import { tap } from '../lib/actions';
import { useSettings } from '../lib/settings';
import { cycleRate, minutesOf, nextTrack, play, rateLabel, stopSpeech, useSpeech, type Track } from '../lib/speech';
import { hoverProps } from '../lib/web';
import { useTheme } from '../theme';
import { Icon } from './Icon';

/** Hauteur à laisser libre en bas des listes quand le lecteur est affiché. */
export const usePlayerInset = () => useSpeech((s) => (s.playing ? 76 : 0));

/** « Écouter · ≈ 4 min » : lit la liste à voix haute ; pendant la lecture, devient « Arrêter ». */
export function ListenButton({ title, tracks, style, onSoft }: { title: string; tracks: Track[]; style?: object; onSoft?: boolean }) {
  const t = useTheme();
  const rate = useSettings((s) => s.speechRate);
  const mine = useSpeech((s) => s.playing && s.title === title);
  if (!tracks.length) return null;
  return (
    <Pressable
      {...hoverProps}
      onPress={() => {
        tap();
        void (mine ? stopSpeech() : play(title, tracks));
      }}
      accessibilityRole="button"
      accessibilityLabel={mine ? 'Arrêter la lecture' : `Écouter : ${title}`}
      style={[styles.listen, { backgroundColor: mine ? t.accent : onSoft ? t.surface : t.accentSoft }, style]}
    >
      <Icon name={mine ? 'stop' : 'headphones'} size={18} color={mine ? t.onAccent : t.accent} />
      <Text style={[styles.listenText, { color: mine ? t.onAccent : t.accent }]}>
        {mine ? 'Arrêter la lecture' : `Écouter · ≈ ${minutesOf(tracks, rate)} min`}
      </Text>
    </Pressable>
  );
}

function PlayerButton({ icon, label, onPress, text }: { icon?: 'skip-next' | 'stop'; label: string; onPress: () => void; text?: string }) {
  const t = useTheme();
  return (
    <Pressable
      {...hoverProps}
      onPress={() => {
        tap();
        onPress();
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: t.border, borderless: true, radius: 22 }}
      style={[styles.btn, { backgroundColor: t.surfaceAlt }]}
    >
      {icon ? <Icon name={icon} size={22} color={t.text} /> : <Text style={[styles.rate, { color: t.text }]}>{text}</Text>}
    </Pressable>
  );
}

/** Lecteur flottant au-dessus des onglets : ce qui est lu, vitesse, sujet suivant, arrêt. */
export function MiniPlayer({ bottom, wide }: { bottom: number; wide: boolean }) {
  const t = useTheme();
  const s = useSpeech((x) => x);
  const rate = useSettings((x) => x.speechRate);
  if (!s.playing) return null;
  return (
    <View
      style={[
        styles.player,
        { bottom, backgroundColor: t.surface, borderColor: t.border },
        wide ? { right: 20, width: 420 } : { left: 10, right: 10 },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: t.accentSoft }]}>
        <Icon name="headphones" size={20} color={t.accent} />
      </View>
      <View style={styles.texts}>
        <Text style={[styles.title, { color: t.text }]} numberOfLines={1}>
          {s.title}
        </Text>
        <Text style={[styles.label, { color: t.textMuted }]} numberOfLines={1}>
          {`${s.index + 1}/${s.total} · ${s.label}`}
        </Text>
      </View>
      <PlayerButton label="Changer la vitesse" text={rateLabel(rate)} onPress={() => void cycleRate()} />
      {s.index + 1 < s.total ? <PlayerButton icon="skip-next" label="Sujet suivant" onPress={() => void nextTrack()} /> : null}
      <PlayerButton icon="stop" label="Arrêter" onPress={() => void stopSpeech()} />
    </View>
  );
}

const styles = StyleSheet.create({
  listen: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', height: 40, paddingHorizontal: 16, borderRadius: 20 },
  listenText: { fontSize: 14.5, fontWeight: '800' },
  player: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    paddingLeft: 10,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, minWidth: 0 },
  title: { fontSize: 14.5, fontWeight: '800' },
  label: { fontSize: 12.5, fontWeight: '600', marginTop: 1 },
  btn: { minWidth: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  rate: { fontSize: 13.5, fontWeight: '800' },
});
