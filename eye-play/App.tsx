import { createElement, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';

const trail = [0, 3, 6, 7, 4, 1, 2, 5, 8];
const targets = [4, 0, 8, 2, 6, 1, 7, 3, 5];
type Game = 'trail' | 'targets';

function Tile({ label, text, next, done, onPress }: {
  label: string; text: string; next: boolean; done: boolean; onPress: () => void;
}) {
  if (Platform.OS === 'web') {
    return createElement('button', {
      type: 'button', 'aria-label': label, disabled: done, onClick: onPress,
      style: {
        flex: '1 1 0', minWidth: 0, minHeight: 56, padding: 8, borderRadius: 14,
        border: '2px solid ' + (next ? '#594225' : 'transparent'),
        color: '#24264E', background: next ? '#FFD477' : done ? '#D6EEDB' : '#F0E5F4',
        fontFamily: 'inherit', fontSize: 26, fontWeight: 700, cursor: done ? 'default' : 'pointer',
        touchAction: 'manipulation',
      },
    }, text);
  }
  return (
    <Pressable style={[styles.cell, next && styles.active, done && styles.done]}
      accessibilityRole="button" accessibilityLabel={label} disabled={done} onPress={onPress}>
      <Text style={styles.mark}>{text}</Text>
    </Pressable>
  );
}

export default function App() {
  const [game, setGame] = useState<Game | null>(null);
  const [step, setStep] = useState(0);
  const [hint, setHint] = useState(false);
  const path = game === 'trail' ? trail : targets;

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />
      <Text style={styles.title}>Eye Play</Text>
      <Text style={styles.caption}>
        {game === null ? 'Pick a little game.' : game === 'trail' ? 'Tap 1, then 2, all the way to 9.' : 'Tap the highlighted star.'}
      </Text>
      {game === null ? (
        <View style={styles.menu}>
          {Platform.OS === 'web' && createElement('a', {
            href: './garden.html',
            style: { display: 'block', textAlign: 'center', minHeight: 48, padding: 12,
              borderRadius: 14, background: '#226350', color: '#fff',
              fontFamily: 'system-ui, sans-serif', fontWeight: 750, textDecoration: 'none' },
          }, 'Lantern Garden')}
          <Pressable style={styles.button} onPress={() => { setStep(0); setHint(false); setGame('trail'); }} accessibilityRole="button"><Text style={styles.label}>Star Trail</Text></Pressable>
          <Pressable style={styles.button} onPress={() => { setStep(0); setHint(false); setGame('targets'); }} accessibilityRole="button"><Text style={styles.label}>Find the Star</Text></Pressable>
        </View>
      ) : (
        <>
          {step === path.length ? (
            <Text style={styles.progress} accessibilityLiveRegion="polite">You found all the stars!</Text>
          ) : (
            <>
              <Text style={styles.progress} accessibilityLiveRegion="polite">{step} of {path.length}</Text>
              <Text style={styles.hint} accessibilityLiveRegion="polite">{game === 'trail' ? (hint ? 'Try ' : 'Next: ') + (step + 1) : hint ? 'Try the gold star.' : 'Find the gold star.'}</Text>
              <View style={styles.grid}>
                {[0, 1, 2].map((row) => (
                  <View key={row} style={styles.row}>
                    {[0, 1, 2].map((col) => {
                      const cell = row * 3 + col;
                      const order = path.indexOf(cell);
                      const next = step === order;
                      const done = step > order;
                      const label = done ? '✓' : game === 'trail' ? String(order + 1) : next ? '★' : '·';
                      return (
                        <Tile key={cell} text={label} next={next} done={done}
                          label={game === 'trail' ? 'Star ' + (order + 1) : next ? 'Highlighted star' : 'Other tile'}
                          onPress={() => {
                            if (!next) { setHint(true); return; }
                            setHint(false);
                            setStep((value) => value === order ? value + 1 : value);
                          }} />
                      );
                    })}
                  </View>
                ))}
              </View>
            </>
          )}
          <View style={styles.menu}>
            <Pressable style={styles.button} onPress={() => { setStep(0); setHint(false); }} accessibilityRole="button"><Text style={styles.label}>Start over</Text></Pressable>
            <Pressable style={styles.button} onPress={() => setGame(null)} accessibilityRole="button"><Text style={styles.label}>Back to games</Text></Pressable>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#FFF7E9', gap: 12 },
  title: { fontSize: 44, fontWeight: '800', color: '#24264E' },
  caption: { fontSize: 18, textAlign: 'center', color: '#454666' },
  progress: { fontSize: 20, fontWeight: '700', color: '#24264E' },
  hint: { minHeight: 20, fontSize: 16, color: '#454666' },
  grid: { width: '100%', maxWidth: 320, gap: 8, marginVertical: 8 },
  row: { flexDirection: 'row', gap: 8 },
  cell: { flex: 1, minHeight: 56, aspectRatio: 1.5, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#F0E5F4', borderWidth: 2, borderColor: 'transparent' },
  active: { backgroundColor: '#FFD477', borderColor: '#594225' },
  done: { backgroundColor: '#D6EEDB' },
  mark: { fontSize: 26, fontWeight: '700', color: '#24264E' },
  menu: { width: '100%', maxWidth: 320, gap: 8, marginTop: 8 },
  button: { minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: 8, borderRadius: 14, backgroundColor: '#343664' },
  label: { color: '#FFFFFF', fontWeight: '700', fontSize: 17 },
});
