import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { useSyncState, syncNow, SyncResult } from '../lib/sync';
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

function resultMessage(r: SyncResult): string {
  const parts: string[] = [];
  if (r.download?.ok) {
    const d = r.download.result;
    parts.push(
      `Downloaded from the website: ${d.created} new and ${d.updated} updated subscriber(s), ${d.readingsAdded} past reading(s) added.` +
        (r.download.tariffUpdated ? ' The rates were updated and all amounts recalculated.' : '') +
        (d.removed ? ` ${d.removed} name(s) not on the website were removed from this phone.` : '')
    );
  } else if (r.download && !r.download.ok) {
    parts.push(`Could not download from the website: ${r.download.error}`);
  }
  if (!r.upload.ok) {
    parts.push(`Could not send: ${r.upload.error}\nYour readings are safe on this phone and will be sent later.`);
  } else if (!r.serverConnected) {
    parts.push(`Sending readings is not set up yet. ${r.remaining} change(s) are saved on this phone and will be sent once it is.`);
  } else if (r.remaining) {
    parts.push(`${r.upload.sent} sent. ${r.remaining} still waiting; they will be sent later.`);
    if (r.upload.refused.length) parts.push(r.upload.refused.join('\n'));
  } else {
    parts.push('All readings sent.');
  }
  if (r.upload.ok && r.upload.notices.length) parts.push(r.upload.notices.join('\n'));
  if (r.notOnWebsite) {
    parts.push(
      `${r.notOnWebsite} reading(s) are for subscribers that are not on the website. They cannot be sent.`
    );
  }
  return parts.join('\n\n');
}

/** Download / upload status with a Sync now button. */
export default function SyncBar() {
  const s = useSyncState();

  let down: string;
  let downColor: string = Colors.textSecondary;
  if (s.downloadError) {
    down = `Website: not updated (${s.downloadError})`;
    downColor = Colors.orange;
  } else {
    down = `Website: updated ${timeAgo(s.lastDownloadAt)}`;
    if (s.lastDownloadAt) downColor = Colors.green;
  }

  let up: string;
  let upColor: string = Colors.textSecondary;
  if (!s.serverConnected) {
    up = s.unsent ? `${s.unsent} change(s) saved on this phone · sending not set up yet` : 'Sending not set up yet';
  } else if (s.lastError) {
    up = `${s.unsent} not sent yet · will retry (${s.lastError})`;
    upColor = Colors.orange;
  } else if (s.unsent && s.notOnWebsite === s.unsent) {
    up = `${s.unsent} not on the website yet · last sent ${timeAgo(s.lastSuccessAt)}`;
    upColor = Colors.orange;
  } else if (s.unsent) {
    up = `${s.unsent} not sent yet · last sent ${timeAgo(s.lastSuccessAt)}`;
    upColor = Colors.orange;
  } else {
    up = `All sent · last sent ${timeAgo(s.lastSuccessAt)}`;
    upColor = Colors.green;
  }

  async function onPress() {
    const r = await syncNow({ download: 'always' });
    Alert.alert('Sync', resultMessage(r));
  }

  return (
    <View style={styles.bar}>
      <View style={styles.lines}>
        <Text style={[styles.text, { color: downColor }]} numberOfLines={2}>
          {s.running ? 'Syncing…' : down}
        </Text>
        {!s.running && (
          <Text style={[styles.text, { color: upColor }]} numberOfLines={2}>
            {up}
          </Text>
        )}
        {!s.running && s.waitingDeletes > 0 && (
          <Text style={[styles.text, { color: Colors.orange }]} numberOfLines={1}>
            {s.waitingDeletes} delete(s) waiting for the office
          </Text>
        )}
        {!s.running && !!s.notice && (
          <Text style={[styles.text, { color: Colors.textSecondary }]} numberOfLines={2}>
            {s.notice}
          </Text>
        )}
      </View>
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
  lines: { flex: 1, gap: 2 },
  text: { fontSize: FontSize.sm, fontWeight: '600' },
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
