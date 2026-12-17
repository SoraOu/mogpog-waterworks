// "My history": this login's own activity on this phone, newest first
// (db/activity.ts). Read from the phone's own table, so it works offline.
// The website Admin sees every reader's log; a reader sees only their own.
import React, { useCallback, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { getHistory, LogRow } from '../../db/activity';
import { useCurrentUser } from '../../lib/auth';
import { Spacing, FontSize, Radius, useTheme, makeStyles } from '../../constants/theme';

const FILTERS: { label: string; areas: string[] | null }[] = [
  { label: 'All', areas: null },
  { label: 'Readings', areas: ['reading', 'receipt'] },
  { label: 'Accounts', areas: ['account'] },
  { label: 'Sync', areas: ['sync'] },
  { label: 'Other', areas: ['auth', 'import', 'export', 'settings'] },
];

const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'sync.ok': 'Synced',
  'sync.fail': 'Sync failed',
  'reading.save': 'Reading saved',
  'reading.edit': 'Reading changed',
  'reading.delete': 'Reading deleted',
  'reading.no_reading': 'Marked "No reading"',
  'receipt.share': 'Receipt shared',
  'account.edit': 'Details changed',
  'account.delete': 'Name deleted (phone only)',
  'account.delete_request': 'Asked to delete name',
  'account.delete_cancel': 'Delete request cancelled',
  'import.run': 'Excel imported',
  'export.run': 'Excel exported',
  'settings.change': 'Setting changed',
};

const FIELD: Record<string, string> = {
  name: 'Name',
  line: 'Line',
  meter: 'Meter',
  remarks: 'Remarks',
  opening: 'Opening reading',
};

function when(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** One short line from the details, in words. */
function summary(r: LogRow): string | null {
  let d: Record<string, unknown> = {};
  try {
    d = JSON.parse(r.details) ?? {};
  } catch {
    return null;
  }
  const v = (x: unknown) => (x === null || x === undefined || x === '' ? '—' : String(x));
  switch (r.action) {
    case 'reading.save':
    case 'reading.edit':
    case 'reading.no_reading':
      return [d.month && `${d.month}`, d.present != null && `present ${v(d.present)} m³`, d.remark && `${d.remark}`]
        .filter(Boolean)
        .join(' · ');
    case 'reading.delete':
      return `${v(d.month)} · present ${v(d.present)} m³`;
    case 'receipt.share':
      return `${v(d.month)}`;
    case 'account.edit': {
      const c = (d.changes ?? {}) as Record<string, { from?: unknown; to?: unknown }>;
      return Object.entries(c)
        .map(([k, x]) => `${FIELD[k] ?? k}: ${v(x?.from)} to ${v(x?.to)}`)
        .join(' · ');
    }
    case 'sync.ok':
      return `${v(d.sent)} sent`;
    case 'sync.fail':
      return v(d.error);
    case 'import.run':
      return `${v(d.filename)} · ${v(d.accounts)} names`;
    case 'export.run':
      return `${v(d.barangay)} · ${v(d.year)}`;
    case 'settings.change':
      return d.field === 'sunlight_mode' ? `Sunlight mode ${d.to ? 'on' : 'off'}` : `Reader name: ${v(d.from)} to ${v(d.to)}`;
    default:
      return null;
  }
}

export default function HistoryScreen() {
  const C = useTheme();
  const styles = useStyles();
  const user = useCurrentUser();
  const [filter, setFilter] = useState(0);
  const [rows, setRows] = useState<LogRow[]>([]);

  const load = useCallback(() => {
    setRows(getHistory(user?.id ?? null, FILTERS[filter].areas));
  }, [user?.id, filter]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <View style={styles.container}>
      <View style={styles.filters}>
        {FILTERS.map((f, i) => (
          <TouchableOpacity
            key={f.label}
            style={[styles.chip, i === filter && styles.chipOn]}
            onPress={() => setFilter(i)}
            accessibilityRole="button"
            accessibilityState={{ selected: i === filter }}
          >
            <Text style={[styles.chipText, i === filter && styles.chipTextOn]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.uuid}
        contentContainerStyle={styles.list}
        ListEmptyComponent={<Text style={styles.empty}>Nothing here yet.</Text>}
        renderItem={({ item }) => {
          const s = summary(item);
          return (
            <View style={styles.row}>
              <View style={styles.rowTop}>
                <Text style={styles.action}>{ACTION_LABEL[item.action] ?? item.action}</Text>
                <Text style={styles.time}>{when(item.occurredAt)}</Text>
              </View>
              {item.subscriberName ? (
                <Text style={styles.name}>
                  {item.subscriberName}
                  {item.barangay ? ` · ${item.barangay}` : ''}
                </Text>
              ) : null}
              {s ? <Text style={styles.detail}>{s}</Text> : null}
              {item.sent === 0 ? <Text style={styles.unsent}>Not sent yet</Text> : null}
            </View>
          );
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((C) => ({
  container: { flex: 1, backgroundColor: C.background },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    padding: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  chip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surface,
  },
  chipOn: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: FontSize.sm, fontWeight: '600', color: C.textPrimary },
  chipTextOn: { color: C.onPrimary },
  list: { padding: Spacing.md, paddingTop: 0, gap: Spacing.sm },
  row: {
    backgroundColor: C.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: C.border,
    padding: Spacing.md,
    gap: 4,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.sm },
  action: { fontSize: FontSize.md, fontWeight: '700', color: C.textPrimary, flexShrink: 1 },
  time: { fontSize: FontSize.sm, color: C.textSecondary },
  name: { fontSize: FontSize.sm, color: C.textPrimary },
  detail: { fontSize: FontSize.sm, color: C.textSecondary },
  unsent: { fontSize: FontSize.xs, fontWeight: '700', color: C.primary },
  empty: { textAlign: 'center', color: C.textSecondary, padding: Spacing.lg },
}));
