// Home: this month's progress with Sync, then the barangays (mockup "M3 · Home").
// The search finds barangays and, from 2 letters, names in every barangay.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, FlatList, Text, RefreshControl } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { getAllBarangays, searchAllAccounts, currentMonth } from '../../db/queries';
import { Barangay, Account } from '../../types';
import BarangayRow from '../../components/BarangayRow';
import AccountRow from '../../components/AccountRow';
import SyncBar from '../../components/SyncBar';
import { ProgressBar, SearchBar, SectionHeader } from '../../components/ui';
import { refreshSyncState, useSyncState } from '../../lib/sync';
import { Spacing, useTheme, makeStyles } from '../../constants/theme';

function monthName(m: string): string {
  const [y, mo] = m.split('-');
  return new Date(Number(y), Number(mo) - 1, 1).toLocaleDateString('en-PH', { year: 'numeric', month: 'long' });
}

type Row = { kind: 'barangay'; b: Barangay } | { kind: 'header'; title: string; note?: string } | { kind: 'account'; a: Account };

export default function HomeScreen() {
  const C = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const [barangays, setBarangays] = useState<Barangay[]>([]);
  const [names, setNames] = useState<Account[]>([]);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(() => {
    setBarangays(getAllBarangays());
    refreshSyncState();
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // reload after a download from the website
  const { lastDownloadAt } = useSyncState();
  useEffect(() => { load(); }, [lastDownloadAt, load]);

  function onQuery(text: string) {
    setQuery(text);
    setNames(text.trim().length >= 2 ? searchAllAccounts(text.trim()) : []);
  }

  const total = barangays.reduce((s, b) => s + b.totalAccounts, 0);
  const done = barangays.reduce((s, b) => s + b.doneCount, 0);
  const pct = total ? Math.round((done / total) * 100) : 0;

  const rows: Row[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = barangays.filter((b) => b.name.toLowerCase().includes(q));
    const out: Row[] = [
      { kind: 'header', title: 'Barangays', note: q ? `${list.length} found` : `${barangays.length} assigned` },
      ...list.map((b) => ({ kind: 'barangay' as const, b })),
    ];
    if (q.length >= 2) {
      out.push({ kind: 'header', title: 'Names', note: `${names.length} found` });
      out.push(...names.map((a) => ({ kind: 'account' as const, a })));
    }
    return out;
  }, [barangays, names, query]);

  const progress = (
    <View style={styles.progressCard}>
      <View style={styles.progressTop}>
        <Text style={styles.progressLabel}>{monthName(currentMonth())}</Text>
        <Text style={styles.progressLabel}>
          {done} of {total} read
        </Text>
      </View>
      <Text style={styles.pct} accessibilityLabel={`${pct} percent read`}>
        {pct}%
      </Text>
      <ProgressBar
        value={total ? done / total : 0}
        height={8}
        color={C.primary}
        track={C.sun ? '#FFFFFF' : C.dark ? '#33658A' : '#A9CDE6'}
      />
      <SyncBar />
    </View>
  );

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={rows}
      keyExtractor={(r, i) => (r.kind === 'barangay' ? `b${r.b.id}` : r.kind === 'account' ? `a${r.a.id}` : `h${i}`)}
      ListHeaderComponent={
        <View style={styles.head}>
          {progress}
          <SearchBar value={query} onChangeText={onQuery} placeholder="Search barangay or name" />
        </View>
      }
      renderItem={({ item }) => {
        if (item.kind === 'header') return <SectionHeader title={item.title} note={item.note} />;
        if (item.kind === 'barangay') {
          return (
            <BarangayRow
              barangay={item.b}
              onPress={() => router.push(`/barangay/${item.b.id}?name=${encodeURIComponent(item.b.name)}`)}
            />
          );
        }
        return (
          <View style={styles.nameRow}>
            <AccountRow account={item.a} showBarangay onPress={() => router.push(`/account/${item.a.id}`)} />
          </View>
        );
      }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            load();
            setRefreshing(false);
          }}
        />
      }
      ListEmptyComponent={null}
      ListFooterComponent={
        barangays.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No barangays yet</Text>
            <Text style={styles.emptyBody}>Tap Sync to download the subscriber list from the website.</Text>
          </View>
        ) : query.trim().length === 1 ? (
          <Text style={styles.hint}>Type 2 letters or more to search names too.</Text>
        ) : null
      }
    />
  );
}

const useStyles = makeStyles((C) => ({
  container: { flex: 1, backgroundColor: C.background },
  content: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.md, gap: 12 },
  head: { gap: 12, paddingTop: 4 },
  progressCard: {
    backgroundColor: C.primaryContainer,
    borderRadius: 16,
    padding: 20,
    gap: 12,
    borderWidth: C.line,
    borderColor: C.onSurface,
  },
  progressTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  progressLabel: { fontSize: 14, fontWeight: '500', color: C.onPrimaryContainer, fontVariant: ['tabular-nums'] },
  pct: { fontSize: 45, lineHeight: 52, color: C.onPrimaryContainer, fontVariant: ['tabular-nums'] },
  nameRow: {
    backgroundColor: C.surfaceContainerLow,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: C.line,
    borderColor: C.onSurface,
  },
  empty: { padding: Spacing.lg, alignItems: 'center', gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: '500', color: C.onSurface },
  emptyBody: { fontSize: 14, color: C.onSurfaceVariant, textAlign: 'center' },
  hint: { fontSize: 14, color: C.onSurfaceVariant, textAlign: 'center', padding: Spacing.sm },
}));
