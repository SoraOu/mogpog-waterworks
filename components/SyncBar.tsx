import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { useSyncState, syncNow } from '../lib/sync';
import { Colors, Spacing, FontSize, Radius } from '../constants/theme';

function timeAgo(iso: string | null): string {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
}

/** "X not sent yet · last synced ..." with a Sync now button. */
export default function SyncBar() {
  const s = useSyncState();

  let line: string;
  let color: string = Colors.textSecondary;
  if (s.running) line = 'Sending…';
  else if (!s.serverConnected) {
    line = s.unsent ? `${s.unsent} change(s) saved on this phone · no server yet` : 'No server yet';
  } else if (s.lastError) {
    line = `${s.unsent} not sent yet · will retry (${s.lastError})`;
    color = Colors.orange;
  } else if (s.unsent) {
    line = `${s.unsent} not sent yet · last synced ${timeAgo(s.lastSuccessAt)}`;
    color = Colors.orange;
  } else {
    line = `All sent · last synced ${timeAgo(s.lastSuccessAt)}`;
    color = Colors.green;
  }

  async function onPress() {
    const r = await syncNow();
    if (!r.ok) {
      Alert.alert('Not sent', `Could not reach the server: ${r.error}\n\nYour readings are safe on this phone and will be sent later.`);
    } else if (!r.serverConnected) {
      Alert.alert(
        'No server yet',
        `The server is not connected yet. ${r.remaining} change(s) are saved on this phone and will be sent once it is.`
      );
    } else if (r.remaining) {
      Alert.alert('Partly sent', `${r.sent} sent. ${r.remaining} still waiting; they will be sent later.`);
    }
  }

  return (
    <View style={styles.bar}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[styles.text, { color }]} numberOfLines={2}>
        {line}
      </Text>
      <TouchableOpacity style={styles.btn} onPress={onPress} disabled={s.running} activeOpacity={0.85}>
        {s.running ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.btnText}>Sync now</Text>}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  dot: { width: 8, height: 8, borderRadius: Radius.full },
  text: { flex: 1, fontSize: FontSize.sm, fontWeight: '600' },
  btn: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm - 2,
    minWidth: 92,
    alignItems: 'center',
  },
  btnText: { color: '#fff', fontWeight: '700', fontSize: FontSize.sm },
});
