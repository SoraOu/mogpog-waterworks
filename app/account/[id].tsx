// One subscriber (mockup "M3 · Account"): status chips, previous reading with the
// Read meter button, balance and last payment, and the readings.
import React, { useCallback, useLayoutEffect, useState } from 'react';
import { View, Text, ScrollView, Pressable, Modal, TextInput, Alert } from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect, useNavigation } from 'expo-router';
import {
  Check,
  ChevronRight,
  Clock,
  Gauge,
  Hourglass,
  Pencil,
  ReceiptText,
  Trash2,
  TriangleAlert,
  Undo2,
} from 'lucide-react-native';
import {
  getAccount,
  getReadingsForAccount,
  updateAccountDetails,
  deleteAccount,
  deleteReading,
  requestAccountDelete,
  cancelAccountDelete,
  currentMonth,
} from '../../db/queries';
import { logActivity } from '../../db/activity';
import { EditField, waitingEditFields } from '../../db/accountEdits';
import { refreshSyncState, syncNow } from '../../lib/sync';
import { Account, Reading, LineStatus, MeterStatus } from '../../types';
import { billingStatus, formatCuM, formatPeso } from '../../lib/billing';
import { Button, Card, Chip, IconButton, SectionHeader } from '../../components/ui';
import { Spacing, Radius, TOUCH, useTheme, makeStyles } from '../../constants/theme';

function monthLabel(m: string) {
  const [y, mo] = m.split('-');
  const d = new Date(Number(y), Number(mo) - 1, 1);
  return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'long' });
}

function shortMonth(m: string) {
  const [y, mo] = m.split('-');
  return new Date(Number(y), Number(mo) - 1, 1).toLocaleDateString('en-PH', { month: 'short' });
}

const LINE_STATUSES: LineStatus[] = [
  'Operational',
  'Disconnected',
  'No Occupant',
  'Temporary Closed',
  'Pending Verification',
  'High Consumption',
];
const METER_STATUSES: MeterStatus[] = ['In-service', 'Blurred'];

export default function AccountDetailScreen() {
  const C = useTheme();
  const styles = useStyles();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [selectedReading, setSelectedReading] = useState<Reading | null>(null);
  // fields edited here that the website has not applied yet (db/accountEdits.ts)
  const [waitingFields, setWaitingFields] = useState<EditField[]>([]);

  // Edit account modal
  const [showEdit, setShowEdit] = useState(false);
  const [editName, setEditName] = useState('');
  const [editLine, setEditLine] = useState<LineStatus>('Operational');
  const [editMeter, setEditMeter] = useState<MeterStatus>('In-service');
  const [editPrevReading, setEditPrevReading] = useState('');
  const [editRemarks, setEditRemarks] = useState('');

  const load = useCallback(() => {
    const a = getAccount(Number(id));
    setAccount(a);
    setReadings(getReadingsForAccount(Number(id)));
    setWaitingFields(waitingEditFields(Number(id)));
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));



  function openEdit() {
    setEditName(account!.subscriberName);
    setEditLine(account!.lineStatus);
    setEditMeter(account!.meterStatus);
    setEditPrevReading(account!.openingReading != null ? String(account!.openingReading) : '');
    setEditRemarks(account!.remarks ?? '');
    setShowEdit(true);
  }

  function saveEdit() {
    if (!editName.trim()) {
      Alert.alert('Name required', 'Subscriber name cannot be empty.');
      return;
    }
    updateAccountDetails(Number(id), {
      subscriberName: editName.trim(),
      lineStatus: editLine,
      meterStatus: editMeter,
      previousReading: editPrevReading !== '' && !isNaN(parseFloat(editPrevReading)) ? parseFloat(editPrevReading) : null,
      remarks: editRemarks.trim() !== '' ? editRemarks.trim() : null,
    });
    setShowEdit(false);
    load();
  }

  // A name on the website is never deleted here directly: the website Admin
  // must approve (supabase/002_account_requests.sql). A name only on this
  // phone (not downloaded yet) is deleted at once.
  function handleDeleteAccount() {
    if (!account!.webId) {
      Alert.alert(
        'Delete Account',
        `Delete "${account!.subscriberName}" and all its readings? This cannot be undone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              logActivity('account.delete', { accountId: Number(id) }); // before, so the name is kept
              deleteAccount(Number(id));
              refreshSyncState();
              router.back();
            },
          },
        ]
      );
      return;
    }
    Alert.alert(
      'Ask the office to delete?',
      `"${account!.subscriberName}" stays on this phone, marked "Delete waiting", until the website Admin approves. Then it is removed from the website and this phone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Ask to delete',
          style: 'destructive',
          onPress: () => {
            requestAccountDelete(Number(id));
            refreshSyncState();
            load();
            syncNow({ download: 'never' }).catch(() => {});
          },
        },
      ]
    );
  }

  function handleCancelDelete() {
    cancelAccountDelete(Number(id));
    refreshSyncState();
    load();
    syncNow({ download: 'never' }).catch(() => {});
  }

  function handleDeleteReading(r: Reading) {
    Alert.alert(
      'Delete Reading',
      `Delete the reading for ${monthLabel(r.month)}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteReading(Number(id), r.month);
            setSelectedReading(null);
            load();
          },
        },
      ]
    );
  }

  // Always opens reading form — month picker inside lets them choose
  function handleAddReading() {
    router.push(`/reading/${id}`);
  }

  // Directly edit a specific month's reading
  function handleEditReading(r: Reading) {
    setSelectedReading(null);
    router.push(`/reading/${id}?month=${r.month}`);
  }

  // top bar: name, Edit and Delete
  useLayoutEffect(() => {
    if (!account) return;
    navigation.setOptions({
      title: account.subscriberName,
      headerRight: () => (
        <View style={{ flexDirection: 'row' }}>
          <IconButton icon={Pencil} label="Edit details" onPress={openEdit} />
          {!account.deleteRequestedAt && (
            <IconButton
              icon={Trash2}
              label={account.webId ? 'Ask the office to delete' : 'Delete'}
              onPress={handleDeleteAccount}
            />
          )}
        </View>
      ),
    });
  });

  if (!account) return null;

  const month = currentMonth();
  const thisMonth = readings.find((r) => r.month === month) ?? null;
  const lineOk = account.lineStatus === 'Operational';
  const meterOk = account.meterStatus !== 'Blurred';

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        {/* status chips */}
        <View style={styles.chips}>
          <Chip label={account.barangayName} fg={C.onSurfaceVariant} bg={C.surfaceContainerHigh} />
          <Chip label={account.type} fg={C.onPrimaryContainer} bg={C.primaryContainer} />
          <Chip
            label={account.lineStatus}
            icon={lineOk ? Check : TriangleAlert}
            fg={lineOk ? C.success : C.warning}
            bg={lineOk ? C.successContainer : C.warningContainer}
          />
          <Chip
            label={meterOk ? 'Meter in service' : 'Meter blurred'}
            icon={meterOk ? Check : TriangleAlert}
            fg={meterOk ? C.success : C.warning}
            bg={meterOk ? C.successContainer : C.warningContainer}
          />
        </View>

        {/* previous reading and Read meter */}
        <Card style={styles.readCard}>
          <View style={styles.readTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Previous reading</Text>
              <Text style={styles.prev}>
                {account.previousReading != null ? formatCuM(account.previousReading) : '—'}
                <Text style={styles.unit}> m³</Text>
              </Text>
            </View>
            {thisMonth ? (
              <Chip label={`Read for ${shortMonth(month)}`} icon={Check} fg={C.success} bg={C.successContainer} />
            ) : (
              <Chip label={`Not read for ${shortMonth(month)}`} icon={Clock} fg={C.warning} bg={C.warningContainer} />
            )}
          </View>
          <Button
            label={thisMonth ? 'Change this month' : 'Read meter'}
            icon={Gauge}
            height={56}
            onPress={() => router.push(`/reading/${id}${thisMonth ? `?month=${month}` : ''}`)}
          />
        </Card>

        {waitingFields.length ? (
          <View style={styles.notice}>
            <Clock size={20} color={C.warning} />
            <Text style={styles.noticeText}>
              Changed here, not on the website yet: {waitingFields.map((f) => FIELD_LABEL[f]).join(', ')}. It is sent on
              the next Sync and the website applies it.
            </Text>
          </View>
        ) : null}

        {account.deleteRequestedAt ? (
          <View style={styles.notice}>
            <Hourglass size={20} color={C.warning} />
            <Text style={styles.noticeText}>Delete waiting for the office.</Text>
            <Button label="Cancel delete" kind="text" icon={Undo2} onPress={handleCancelDelete} />
          </View>
        ) : null}

        {/* balance and last payment */}
        <View style={styles.grid}>
          <View style={styles.tile}>
            <Text style={styles.label}>Balance</Text>
            <Text style={styles.tileValue}>
              {account.remainingBalance != null ? formatPeso(account.remainingBalance) : '—'}
            </Text>
          </View>
          <View style={styles.tile}>
            <Text style={styles.label}>Last payment</Text>
            <Text style={styles.tileValue}>
              {account.yearLastPayment ? `${account.monthLastPayment ?? ''} ${account.yearLastPayment}`.trim() : '—'}
            </Text>
          </View>
        </View>

        {account.remarks ? (
          <View style={styles.tile}>
            <Text style={styles.label}>Remarks</Text>
            <Text style={styles.remarks}>{account.remarks}</Text>
          </View>
        ) : null}

        {/* readings */}
        <SectionHeader title="Readings" note={readings.length ? `${readings.length}` : undefined} />
        <View style={styles.listCard}>
          {readings.length === 0 && <Text style={styles.empty}>No readings recorded yet.</Text>}
          {readings.map((r, i) => {
            const bill = billingStatus(account.type, r.consumption, r.presentReading, r.remark);
            const issue = r.presentReading === null || (r.remark && r.remark !== 'No issue');
            const line =
              r.presentReading != null
                ? `${r.previousReading != null ? `${formatCuM(r.previousReading)} to ` : ''}${formatCuM(r.presentReading)}${
                    r.consumption != null ? ` · ${formatCuM(r.consumption)} m³` : ''
                  }`
                : r.remark ?? 'No reading';
            return (
              <Pressable
                key={r.id}
                onPress={() => setSelectedReading(r)}
                accessibilityRole="button"
                accessibilityHint="Opens the reading"
                style={({ pressed }) => [
                  styles.readingRow,
                  i > 0 ? styles.readingDivider : null,
                  pressed ? { backgroundColor: C.surfaceContainer } : null,
                ]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.readingMonth}>{monthLabel(r.month)}</Text>
                  <Text style={styles.readingMeta} numberOfLines={1}>
                    {line}
                  </Text>
                </View>
                <View style={styles.readingRight}>
                  <Text style={styles.readingAmount}>
                    {r.amount != null ? formatPeso(r.amount) : bill.kind === 'check' ? 'Check' : '—'}
                  </Text>
                  {issue ? (
                    <View style={styles.inline}>
                      <TriangleAlert size={14} color={C.warning} />
                      <Text style={[styles.readingTag, { color: C.warning }]}>{r.remark ?? 'No reading'}</Text>
                    </View>
                  ) : null}
                </View>
                <ChevronRight size={20} color={C.onSurfaceVariant} />
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      {/* Reading sheet: details, receipt, change, delete */}
      {selectedReading && (
        <Modal visible transparent animationType="slide" onRequestClose={() => setSelectedReading(null)}>
          <Pressable style={styles.overlay} onPress={() => setSelectedReading(null)} accessibilityLabel="Close" />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{monthLabel(selectedReading.month)}</Text>
            <View style={styles.details}>
              <DetailItem label="Previous" value={selectedReading.previousReading != null ? `${formatCuM(selectedReading.previousReading)} m³` : '—'} />
              <DetailItem label="Present" value={selectedReading.presentReading != null ? `${formatCuM(selectedReading.presentReading)} m³` : '—'} />
              <DetailItem label="Used" value={selectedReading.consumption != null ? `${formatCuM(selectedReading.consumption)} m³` : '—'} />
              {selectedReading.remark && <DetailItem label="Remark" value={selectedReading.remark} />}
              {(() => {
                const bill = billingStatus(account.type, selectedReading.consumption, selectedReading.presentReading, selectedReading.remark);
                if (bill.kind === 'check') return <DetailItem label="Amount" value="Check reading" />;
                const shown = selectedReading.amount ?? (bill.kind === 'amount' ? bill.amount : null);
                return shown != null ? (
                  <DetailItem
                    label="Amount"
                    value={bill.kind === 'amount' && bill.flat ? `${formatPeso(shown)} (flat rate)` : formatPeso(shown)}
                    strong
                  />
                ) : null;
              })()}
              {selectedReading.notes && <DetailItem label="Remarks" value={selectedReading.notes} />}
              {selectedReading.recordedBy && <DetailItem label="Recorded by" value={selectedReading.recordedBy} />}
              {selectedReading.dateRecorded && (
                <DetailItem label="Date" value={new Date(selectedReading.dateRecorded).toLocaleString('en-PH')} />
              )}
            </View>
            {billingStatus(account.type, selectedReading.consumption, selectedReading.presentReading, selectedReading.remark).kind === 'amount' && (
              <Button
                label="Make receipt"
                icon={ReceiptText}
                onPress={() => {
                  const rid = selectedReading.id;
                  setSelectedReading(null);
                  router.push(`/receipt/${rid}`);
                }}
              />
            )}
            <Button label="Change reading" kind="tonal" icon={Pencil} onPress={() => handleEditReading(selectedReading)} />
            <Button label="Delete reading" kind="text" icon={Trash2} onPress={() => handleDeleteReading(selectedReading)} />
          </View>
        </Modal>
      )}

      {/* Edit details sheet */}
      <Modal visible={showEdit} transparent animationType="slide" onRequestClose={() => setShowEdit(false)}>
        <Pressable style={styles.overlay} onPress={() => setShowEdit(false)} accessibilityLabel="Close" />
        <ScrollView style={styles.editSheet} contentContainerStyle={styles.editContent} keyboardShouldPersistTaps="handled">
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>Edit details</Text>

          <Text style={styles.fieldLabel}>Subscriber name</Text>
          <TextInput
            style={styles.input}
            value={editName}
            onChangeText={setEditName}
            placeholder="Subscriber name"
            placeholderTextColor={C.muted}
          />

          <Text style={styles.fieldLabel}>Line status</Text>
          <View style={styles.chips}>
            {LINE_STATUSES.map((s) => (
              <Chip key={s} label={s} selected={editLine === s} icon={editLine === s ? Check : undefined} onPress={() => setEditLine(s)} />
            ))}
          </View>

          <Text style={styles.fieldLabel}>Meter status</Text>
          <View style={styles.chips}>
            {METER_STATUSES.map((s) => (
              <Chip key={s} label={s} selected={editMeter === s} icon={editMeter === s ? Check : undefined} onPress={() => setEditMeter(s)} />
            ))}
          </View>

          <Text style={styles.fieldLabel}>Opening reading (m³), used only when there is no earlier reading</Text>
          <TextInput
            style={styles.input}
            value={editPrevReading}
            onChangeText={setEditPrevReading}
            placeholder="e.g. 123.5"
            placeholderTextColor={C.muted}
            keyboardType="numeric"
          />

          <Text style={styles.fieldLabel}>Remarks</Text>
          <TextInput
            style={styles.input}
            value={editRemarks}
            onChangeText={setEditRemarks}
            placeholder="Optional"
            placeholderTextColor={C.muted}
          />

          <Button label="Save changes" icon={Check} height={56} onPress={saveEdit} style={{ marginTop: Spacing.sm }} />
          <Button label="Cancel" kind="text" onPress={() => setShowEdit(false)} />
        </ScrollView>
      </Modal>
    </View>
  );
}

const FIELD_LABEL: Record<EditField, string> = {
  name: 'name',
  line: 'line status',
  meter: 'meter status',
  remarks: 'remarks',
  opening: 'opening reading',
};

function DetailItem({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, strong ? styles.detailStrong : null]}>{value}</Text>
    </View>
  );
}

const useStyles = makeStyles((C) => ({
  container: { flex: 1, backgroundColor: C.background },
  content: { padding: Spacing.md, paddingTop: 0, gap: Spacing.md, paddingBottom: Spacing.xl },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  readCard: { padding: 20, gap: Spacing.md },
  readTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  label: { fontSize: 14, color: C.onSurfaceVariant },
  prev: { fontSize: 36, lineHeight: 44, color: C.onSurface, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 16, color: C.onSurfaceVariant },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    padding: 12,
    borderRadius: Radius.md,
    backgroundColor: C.warningContainer,
    borderWidth: C.line,
    borderColor: C.onSurface,
  },
  noticeText: { flex: 1, minWidth: 180, fontSize: 14, color: C.onSurface, lineHeight: 20 },
  grid: { flexDirection: 'row', gap: 12 },
  tile: {
    flex: 1,
    padding: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: C.surfaceContainerLow,
    borderWidth: C.line,
    borderColor: C.onSurface,
    gap: 4,
  },
  tileValue: { fontSize: 22, color: C.onSurface, fontVariant: ['tabular-nums'] },
  remarks: { fontSize: 16, color: C.onSurface },
  listCard: {
    borderRadius: Radius.lg,
    backgroundColor: C.surfaceContainerLow,
    overflow: 'hidden',
    borderWidth: C.line,
    borderColor: C.onSurface,
  },
  empty: { padding: Spacing.lg, fontSize: 15, color: C.onSurfaceVariant, textAlign: 'center' },
  readingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    minHeight: 64,
    paddingVertical: Spacing.sm,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.sm,
  },
  readingDivider: { borderTopWidth: C.sun ? 1 : 1, borderTopColor: C.sun ? C.onSurface : C.outlineVariant },
  readingMonth: { fontSize: 16, color: C.onSurface },
  readingMeta: { fontSize: 14, color: C.onSurfaceVariant, fontVariant: ['tabular-nums'] },
  readingRight: { alignItems: 'flex-end', gap: 2 },
  readingAmount: { fontSize: 16, fontWeight: '500', color: C.onSurface, fontVariant: ['tabular-nums'] },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  readingTag: { fontSize: 13 },

  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    backgroundColor: C.surfaceContainerLow,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.sm,
    borderWidth: C.line,
    borderColor: C.onSurface,
  },
  editSheet: {
    maxHeight: '88%',
    backgroundColor: C.surfaceContainerLow,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: C.line,
    borderColor: C.onSurface,
  },
  editContent: { padding: Spacing.md, paddingBottom: Spacing.xl, gap: Spacing.sm },
  sheetHandle: {
    width: 32,
    height: 4,
    backgroundColor: C.outline,
    borderRadius: Radius.full,
    alignSelf: 'center',
    marginBottom: Spacing.sm,
  },
  sheetTitle: { fontSize: 22, color: C.onSurface, marginBottom: Spacing.xs },
  details: { gap: 2, marginBottom: Spacing.sm },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.md, minHeight: 32, alignItems: 'center' },
  detailLabel: { fontSize: 15, color: C.onSurfaceVariant },
  detailValue: { flexShrink: 1, fontSize: 15, color: C.onSurface, textAlign: 'right', fontVariant: ['tabular-nums'] },
  detailStrong: { fontSize: 18, fontWeight: '700' },
  fieldLabel: { fontSize: 14, fontWeight: '500', color: C.onSurfaceVariant, marginTop: Spacing.sm },
  input: {
    minHeight: TOUCH,
    borderRadius: Radius.sm,
    borderWidth: C.sun ? 2 : 1,
    borderColor: C.outline,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: C.onSurface,
  },
}));
