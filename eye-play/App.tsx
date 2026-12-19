import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';

const trail = [0, 3, 6, 7, 4, 1, 2, 5, 8];
const targets = [4, 0, 8, 2, 6, 1, 7, 3, 5];
type Game = 'trail' | 'targets';

export default function App() {
  const [game, setGame] = useState<Game | null>(null);
  const [step, setStep] = useState(0);
  const path = game === 'trail' ? trail : targets;

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />
      <Text style={styles.title}>Eye Play</Text>
      <Text style={styles.caption}>
        {game === null ? 'Pick a little game.' : game === 'trail' ? 'Tap the stars in number order.' : 'Tap the highlighted star.'}
      </Text>
      {game === null ? (
        <View style={styles.menu}>
          <Pressable style={styles.button} onPress={() => { setStep(0); setGame('trail'); }} accessibilityRole="button"><Text style={styles.label}>Star Trail</Text></Pressable>
          <Pressable style={styles.button} onPress={() => { setStep(0); setGame('targets'); }} accessibilityRole="button"><Text style={styles.label}>Find the Star</Text></Pressable>
        </View>
      ) : (
        <>
          {step === path.length ? (
            <Text style={styles.progress} accessibilityLiveRegion="polite">You found all the stars!</Text>
          ) : (
            <>
              <Text style={styles.progress} accessibilityLiveRegion="polite">{step} of {path.length}</Text>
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
                        <Pressable key={cell} style={[styles.cell, next && styles.active, done && styles.done]}
                          accessibilityRole="button" disabled={!next}
                          accessibilityLabel={game === 'trail' ? 'Star ' + (order + 1) : next ? 'Highlighted star' : 'Inactive tile'}
                          onPress={() => setStep((value) => value === order ? value + 1 : value)}>
                          <Text style={styles.mark}>{label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
            </>
          )}
          <View style={styles.menu}>
            <Pressable style={styles.button} onPress={() => setStep(0)} accessibilityRole="button"><Text style={styles.label}>Start over</Text></Pressable>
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
  grid: { width: '100%', maxWidth: 320, gap: 8, marginVertical: 8 },
  row: { flexDirection: 'row', gap: 8 },
  cell: { flex: 1, aspectRatio: 1.5, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#F0E5F4', borderWidth: 2, borderColor: 'transparent' },
  active: { backgroundColor: '#FFD477', borderColor: '#594225' },
  done: { backgroundColor: '#D6EEDB' },
  mark: { fontSize: 26, fontWeight: '700', color: '#24264E' },
  menu: { width: '100%', maxWidth: 320, gap: 8, marginTop: 8 },
  button: { minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: 8, borderRadius: 14, backgroundColor: '#343664' },
  label: { color: '#FFFFFF', fontWeight: '700', fontSize: 17 },
});
