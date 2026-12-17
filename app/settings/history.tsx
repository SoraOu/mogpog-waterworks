// "My history": this login's own activity on this phone, newest first
// (db/activity.ts). Read from the phone's own table, so it works offline.
// The website Admin sees every reader's log; a reader sees only their own.
import React, { useCallback, useState } from 'react';
import { View, Text, FlatList } from 'react-native';
import {
  ArrowDownUp,
  Check,
  CloudOff,
  FileSpreadsheet,
  Gauge,
  LogIn,
  ReceiptText,
  Settings as SettingsIcon,
  TriangleAlert,
  UserPen,
  type LucideIcon,
} from 'lucide-react-native';
import { Chip, LeadIcon } from '../../components/ui';
import { useFocusEffect } from 'expo-router';
import { getHistory, LogRow } from '../../db/activity';
import { useCurrentUser } from '../../lib/auth';
import { Spacing, FontSize, Radius, useTheme, makeStyles, type Theme } from '../../constants/theme';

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
          <Chip
            key={f.label}
            label={f.label}
            selected={i === filter}
            icon={i === filter ? Check : undefined}
            onPress={() => setFilter(i)}
          />
        ))}
      </View>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.uuid}
        contentContainerStyle={styles.list}
        ListEmptyComponent={<Text style={styles.empty}>Nothing here yet.</Text>}
        renderItem={({ item }) => {
          const s = summary(item);
          const mark = markFor(item.action, C);
          return (
            <View style={styles.row}>
              <LeadIcon icon={mark.icon} fg={mark.fg} bg={mark.bg} label={item.action.split('.')[0]} />
              <View style={{ flex: 1, gap: 2 }}>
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
                {item.sent === 0 ? (
                  <View style={styles.unsentRow}>
                    <CloudOff size={14} color={C.onSurfaceVariant} />
                    <Text style={styles.unsent}>Not sent yet</Text>
                  </View>
                ) : null}
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}

/** The round mark for each kind of action; problems are marked with a warning. */
function markFor(action: string, C: Theme): { icon: LucideIcon; fg: string; bg: string } {
  const plain = { fg: C.onSurfaceVariant, bg: C.surfaceContainerHigh };
  if (action === 'sync.fail') return { icon: TriangleAlert, fg: C.warning, bg: C.warningContainer };
  switch (action.split('.')[0]) {
    case 'reading':
      return { icon: Gauge, fg: C.onPrimaryContainer, bg: C.primaryContainer };
    case 'receipt':
      return { icon: ReceiptText, ...plain };
    case 'account':
      return { icon: UserPen, ...plain };
    case 'sync':
      return { icon: ArrowDownUp, fg: C.success, bg: C.successContainer };
    case 'auth':
      return { icon: LogIn, ...plain };
    case 'import':
    case 'export':
      return { icon: FileSpreadsheet, ...plain };
    default:
      return { icon: SettingsIcon, ...plain };
  }
}

const useStyles = makeStyles((C) => ({
  container: { flex: 1, backgroundColor: C.surface },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  list: { paddingBottom: Spacing.lg },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
    paddingVertical: 12,
    paddingHorizontal: Spacing.md,
    borderBottomWidth: C.sun ? 1 : 0,
    borderBottomColor: C.onSurface,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.sm },
  action: { fontSize: 16, color: C.onSurface, flexShrink: 1 },
  time: { fontSize: 13, color: C.onSurfaceVariant, fontVariant: ['tabular-nums'] },
  name: { fontSize: 14, color: C.onSurface },
  detail: { fontSize: 14, color: C.onSurfaceVariant },
  unsentRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  unsent: { fontSize: 13, fontWeight: '500', color: C.onSurfaceVariant },
  empty: { textAlign: 'center', fontSize: 15, color: C.onSurfaceVariant, padding: Spacing.lg },
}));
