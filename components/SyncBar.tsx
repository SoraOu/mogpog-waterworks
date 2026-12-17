// Sync status and the Sync button, shown inside the Home progress card
// (on primaryContainer, so all text uses onPrimaryContainer; problems get an icon).
import React from 'react';
import { View, Text, Alert } from 'react-native';
import { RefreshCw, TriangleAlert, Hourglass } from 'lucide-react-native';
import { useSyncState, syncNow, SyncResult } from '../lib/sync';
import { useTheme, makeStyles } from '../constants/theme';
import { Button } from './ui';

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

/** "12 not sent · Synced 8:42 AM" with the Sync button, plus any problem lines. */
export default function SyncBar() {
  const C = useTheme();
  const styles = useStyles();
  const s = useSyncState();

  // main line
  let main: string;
  if (s.running) main = 'Syncing…';
  else if (!s.serverConnected) main = s.unsent ? `${s.unsent} saved on this phone` : 'Sending not set up yet';
  else if (s.unsent && s.notOnWebsite === s.unsent) main = `${s.unsent} not on the website yet`;
  else if (s.unsent) main = `${s.unsent} not sent`;
  else main = 'All sent';

  const sub = s.lastSuccessAt ? `Synced ${timeAgo(s.lastSuccessAt)}` : 'Not synced yet';

  // problems and notes, each with an icon so they are not shown by color alone
  const notes: { icon: typeof TriangleAlert; text: string }[] = [];
  if (!s.running) {
    if (s.downloadError) notes.push({ icon: TriangleAlert, text: `Website not updated: ${s.downloadError}` });
    if (s.lastError) notes.push({ icon: TriangleAlert, text: `Will retry: ${s.lastError}` });
    if (s.waitingDeletes > 0) notes.push({ icon: Hourglass, text: `${s.waitingDeletes} delete(s) waiting for the office` });
    if (s.notice) notes.push({ icon: TriangleAlert, text: s.notice });
  }

  async function onPress() {
    const r = await syncNow({ download: 'always' });
    Alert.alert('Sync', resultMessage(r));
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={styles.lines} accessibilityLiveRegion="polite">
          <Text style={styles.main}>{main}</Text>
          <Text style={styles.sub}>{sub}</Text>
        </View>
        <Button label={s.running ? 'Syncing' : 'Sync'} icon={RefreshCw} onPress={onPress} busy={s.running} />
      </View>
      {notes.map((n, i) => (
        <View key={i} style={styles.note}>
          <n.icon size={16} color={C.onPrimaryContainer} />
          <Text style={styles.noteText} numberOfLines={3}>
            {n.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((C) => ({
  wrap: { gap: 6, paddingTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  lines: { flex: 1 },
  main: { fontSize: 14, fontWeight: '500', color: C.onPrimaryContainer },
  sub: { fontSize: 14, color: C.onPrimaryContainer },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  noteText: { flex: 1, fontSize: 13, color: C.onPrimaryContainer },
}));
