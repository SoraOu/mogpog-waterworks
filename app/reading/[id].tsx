import React, { useState, useCallback, useLayoutEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  TextInput,
  Alert,
  Modal,
} from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect, useNavigation } from 'expo-router';
import {
  Calendar,
  Sun,
  Check,
  ChevronDown,
  CircleCheck,
  Clock,
  Delete,
  Receipt as ReceiptIcon,
  TriangleAlert,
} from 'lucide-react-native';
import {
  getAccount,
  getPreviousReading,
  getReadingsForAccount,
  saveReading,
  currentMonth,
  getSetting,
} from '../../db/queries';
import { Account, Reading, ReadingRemark } from '../../types';
import { billingStatus, formatCuM, formatPeso } from '../../lib/billing';
import { Spacing, Radius, TOUCH, useTheme, makeStyles, useSunlight } from '../../constants/theme';
import { Button, Card, Chip, IconButton, NumKey } from '../../components/ui';
import { toggleSunlight } from '../../lib/display';

const REMARKS: ReadingRemark[] = [
  'No issue',
  'Blurred meter',
  'No occupant',
  'High consumption',
  'No reading',
];

function generateMonthOptions(): string[] {
  const months: string[] = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return months;
}

function monthLabel(m: string): string {
  const [y, mo] = m.split('-');
  const d = new Date(Number(y), Number(mo) - 1, 1);
  return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'long' });
}

function formatDateLabel(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function ReadingEntryScreen() {
  const C = useTheme();
  const styles = useStyles();
  const { id, month: monthParam } = useLocalSearchParams<{ id: string; month?: string }>();
  const router = useRouter();
  const navigation = useNavigation();
  const sun = useSunlight();

  const [account, setAccount] = useState<Account | null>(null);
  const [presentValue, setPresentValue] = useState('');
  const [remark, setRemark] = useState<ReadingRemark>('No issue');
  const [notes, setNotes] = useState('');
  const [readerName, setReaderName] = useState('');
  const [saved, setSaved] = useState(false);
  const [savedReading, setSavedReading] = useState<Reading | null>(null);

  // Month selection
  const monthOptions = generateMonthOptions();
  const [selectedMonth, setSelectedMonth] = useState(monthParam ?? currentMonth());
  const [showMonthPicker, setShowMonthPicker] = useState(false);

  // Date selection
  const [recordedDate, setRecordedDate] = useState(new Date().toISOString());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [tempDay, setTempDay] = useState(String(new Date().getDate()));
  const [tempMonth, setTempMonth] = useState(String(new Date().getMonth() + 1));
  const [tempYear, setTempYear] = useState(String(new Date().getFullYear()));

  const load = useCallback(() => {
    const a = getAccount(Number(id));
    setAccount(a);

    // Auto-fill reader name from settings
    const savedReader = getSetting('reader_name');
    if (savedReader) setReaderName(savedReader);

    // Pre-fill if existing reading for selected month
    const readings = getReadingsForAccount(Number(id));
    const existing = readings.find((r) => r.month === selectedMonth);
    if (existing) {
      setPresentValue(existing.presentReading != null ? String(existing.presentReading) : '');
      setRemark(existing.remark ?? 'No issue');
      setNotes(existing.notes ?? '');
      if (existing.recordedBy) setReaderName(existing.recordedBy);
      if (existing.dateRecorded) setRecordedDate(existing.dateRecorded);
    }
  }, [id, selectedMonth]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // top bar: the name, "Barangay · Type" under it, and the sunlight-mode button
  useLayoutEffect(() => {
    if (!account) return;
    navigation.setOptions({
      headerTitle: () => (
        <View style={{ maxWidth: 240 }}>
          <Text style={styles.barTitle} numberOfLines={1}>
            {account.subscriberName}
          </Text>
          <Text style={styles.barSub} numberOfLines={1}>
            {account.barangayName}
            {account.type ? ` · ${account.type}` : ''}
          </Text>
        </View>
      ),
      headerRight: () => (
        <IconButton
          icon={Sun}
          label={sun ? 'Sunlight mode on. Turn off' : 'Sunlight mode off. Turn on'}
          active={sun}
          onPress={toggleSunlight}
        />
      ),
    });
  });

  if (!account) return null;

  // Previous follows the selected month: the latest earlier present reading,
  // or the account's opening reading when there is none.
  const prev = getPreviousReading(Number(id), selectedMonth);
  const present = parseFloat(presentValue);
  const consumption = !isNaN(present) && prev !== null ? present - prev : null;

  function numpadPress(key: string) {
    if (key === '⌫') {
      setPresentValue((v) => v.slice(0, -1));
    } else if (key === '.') {
      if (!presentValue.includes('.')) setPresentValue((v) => v + '.');
    } else {
      setPresentValue((v) => (v.length < 8 ? v + key : v));
    }
  }

  function applyDatePicker() {
    const d = new Date(Number(tempYear), Number(tempMonth) - 1, Number(tempDay));
    if (isNaN(d.getTime())) {
      Alert.alert('Invalid date', 'Please enter a valid date.');
      return;
    }
    setRecordedDate(d.toISOString());
    setShowDatePicker(false);
  }

  function handleSave() {
    if (
      remark !== 'No reading' &&
      remark !== 'No occupant' &&
      remark !== 'Blurred meter' &&
      presentValue === ''
    ) {
      Alert.alert('Missing reading', 'Enter the meter reading or choose a remark like "No reading".');
      return;
    }

    // a blurred meter cannot be read: bill the flat rate and save no reading
    const presentNum = remark !== 'Blurred meter' && presentValue !== '' ? parseFloat(presentValue) : null;
    if (presentNum !== null && prev !== null && presentNum < prev) {
      Alert.alert(
        'Reading is lower than previous',
        `Previous: ${prev} m³. Present: ${presentNum} m³.\nThis may indicate a meter reset. Continue?`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save anyway', onPress: () => doSave(presentNum) },
        ]
      );
      return;
    }

    doSave(presentNum);
  }

  function doSave(presentNum: number | null) {
    const cons = presentNum !== null && prev !== null ? presentNum - prev : null;

    saveReading({
      accountId: Number(id),
      month: selectedMonth,
      previousReading: prev,
      presentReading: presentNum,
      consumption: cons,
      remark: remark,
      notes: notes.trim() || null,
      recordedBy: readerName.trim() || null,
      dateRecorded: recordedDate,
    });

    const row = getReadingsForAccount(Number(id)).find((r) => r.month === selectedMonth) ?? null;
    setSavedReading(row);
    setSaved(true);
  }

  // Live bill while typing (nothing is billed for "No reading" or a lower-than-previous reading)
  const typed = presentValue !== '' && !isNaN(present);
  const liveBill =
    remark === 'Blurred meter'
      ? billingStatus(account.type, null, null, remark)
      : typed && remark !== 'No reading'
      ? billingStatus(account.type, consumption, present, remark)
      : null;

  if (saved && savedReading) {
    const bill = billingStatus(account.type, savedReading.consumption, savedReading.presentReading, savedReading.remark);
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <View style={styles.who}>
          <Text style={styles.whoName}>{account.subscriberName}</Text>
          <Text style={styles.whoSub}>
            {account.barangayName} · {monthLabel(savedReading.month)}
          </Text>
        </View>

        <Card style={styles.resultCard}>
          <View style={styles.resultTitleRow}>
            <CircleCheck size={24} color={C.success} />
            <Text style={styles.resultTitle}>Reading saved</Text>
          </View>
          {savedReading.presentReading != null && (
            <Text style={styles.resultLine}>
              {savedReading.previousReading != null ? `${formatCuM(savedReading.previousReading)} to ` : ''}
              {formatCuM(savedReading.presentReading)} m³
              {savedReading.consumption != null ? `  ·  used ${formatCuM(savedReading.consumption)} m³` : ''}
            </Text>
          )}
          {bill.kind === 'amount' && (
            <>
              <Text style={styles.label}>{bill.flat ? 'Amount due, flat rate' : 'Amount due'}</Text>
              <Text style={styles.resultAmount}>{formatPeso(bill.amount)}</Text>
            </>
          )}
          {bill.kind === 'check' && (
            <View style={styles.warnRow}>
              <TriangleAlert size={20} color={C.warning} />
              <Text style={styles.warnText}>
                Check reading: the present reading is lower than the previous one, so no amount is billed.
              </Text>
            </View>
          )}
          {bill.kind === 'none' && (
            <Text style={styles.resultMuted}>
              {savedReading.remark === 'No reading' || savedReading.presentReading == null
                ? 'No reading recorded, so there is nothing to bill.'
                : 'No amount: there is no previous reading to compare with. Set the opening reading on the account page.'}
            </Text>
          )}
        </Card>

        {bill.kind === 'amount' && (
          <Button
            label="Make receipt"
            icon={ReceiptIcon}
            height={56}
            onPress={() => router.push(`/receipt/${savedReading.id}`)}
          />
        )}
        <Button label="Edit this reading" kind="tonal" onPress={() => setSaved(false)} />
        <Button label="Done" kind="text" onPress={() => router.back()} />
      </ScrollView>
    );
  }

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0'];

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Month and date */}
        <View style={styles.selectRow}>
          <Pressable
            style={styles.select}
            onPress={() => setShowMonthPicker(true)}
            accessibilityRole="button"
            accessibilityLabel={`Reading month, ${monthLabel(selectedMonth)}. Change`}
          >
            <Calendar size={20} color={C.onSurfaceVariant} />
            <Text style={styles.selectText} numberOfLines={1}>{monthLabel(selectedMonth)}</Text>
            <ChevronDown size={18} color={C.onSurfaceVariant} />
          </Pressable>
          <Pressable
            style={styles.select}
            onPress={() => {
              const d = new Date(recordedDate);
              setTempDay(String(d.getDate()));
              setTempMonth(String(d.getMonth() + 1));
              setTempYear(String(d.getFullYear()));
              setShowDatePicker(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Reading date, ${formatDateLabel(recordedDate)}. Change`}
          >
            <Clock size={20} color={C.onSurfaceVariant} />
            <Text style={styles.selectText} numberOfLines={1}>{formatDateLabel(recordedDate)}</Text>
          </Pressable>
        </View>

        {/* Previous, present, use and amount */}
        <Card style={styles.readingCard}>
          <View style={styles.readingGrid}>
            <View style={styles.cell}>
              <Text style={styles.label}>Previous</Text>
              <Text style={styles.prevValue}>{prev != null ? formatCuM(prev) : '—'}</Text>
            </View>
            <View style={styles.cell}>
              <Text style={[styles.label, styles.labelPresent]}>Present</Text>
              <Text style={styles.presentValue} accessibilityLiveRegion="polite">
                {remark === 'Blurred meter' ? '—' : presentValue || '—'}
              </Text>
            </View>
          </View>

          {liveBill && liveBill.kind === 'amount' && (
            <View style={styles.readingGrid}>
              <View style={[styles.cell, styles.cellEnd]}>
                <Text style={styles.useText}>
                  {liveBill.flat ? 'Flat rate, blurred meter' : consumption !== null ? `${formatCuM(consumption)} m³ used` : ''}
                </Text>
              </View>
              <View style={styles.cell}>
                <Text style={styles.amount}>{formatPeso(liveBill.amount)}</Text>
              </View>
            </View>
          )}
          {liveBill && liveBill.kind === 'amount' && liveBill.flat && (
            <Text style={styles.note}>Billed at the minimum. No reading is saved for a blurred meter.</Text>
          )}
          {liveBill && liveBill.kind === 'check' && (
            <View style={styles.warnRow}>
              <TriangleAlert size={20} color={C.warning} />
              <Text style={styles.warnText}>Lower than the previous reading. No amount will be billed.</Text>
            </View>
          )}
          {liveBill && liveBill.kind === 'none' && prev === null && (
            <Text style={styles.note}>
              No amount yet: there is no previous reading. Set the opening reading on the account page.
            </Text>
          )}
        </Card>

        {/* Remark */}
        <View style={styles.chips}>
          {REMARKS.map((r) => (
            <Chip
              key={r}
              label={r}
              selected={remark === r}
              icon={remark === r ? Check : undefined}
              onPress={() => setRemark(r)}
            />
          ))}
        </View>

        {/* Number pad */}
        <View style={styles.pad}>
          {keys.map((k) => (
            <NumKey key={k} label={k} accessibilityLabel={k === '.' ? 'Decimal point' : k} onPress={() => numpadPress(k)} />
          ))}
          <NumKey
            icon={Delete}
            accessibilityLabel="Delete digit. Long press to clear"
            onPress={() => numpadPress('⌫')}
            onLongPress={() => setPresentValue('')}
          />
        </View>

        <Text style={styles.fieldLabel}>Meter reader</Text>
        <TextInput
          style={styles.input}
          placeholder="Name of reader"
          placeholderTextColor={C.muted}
          value={readerName}
          onChangeText={setReaderName}
        />

        <Text style={styles.fieldLabel}>Remarks (optional, also in the Excel file)</Text>
        <TextInput
          style={[styles.input, styles.notes]}
          placeholder="Remarks for this month"
          placeholderTextColor={C.muted}
          value={notes}
          onChangeText={setNotes}
          multiline
          numberOfLines={3}
          textAlignVertical="top"
        />
      </ScrollView>

      {/* Save stays in reach at the bottom */}
      <View style={styles.footer}>
        <Button label="Save reading" icon={Check} height={56} onPress={handleSave} />
      </View>

      {/* Month picker */}
      <Modal visible={showMonthPicker} transparent animationType="slide" onRequestClose={() => setShowMonthPicker(false)}>
        <Pressable style={styles.overlay} onPress={() => setShowMonthPicker(false)} accessibilityLabel="Close" />
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>Reading month</Text>
          {monthOptions.map((m) => (
            <Pressable
              key={m}
              style={[styles.monthOption, m === selectedMonth && styles.monthOptionActive]}
              onPress={() => { setSelectedMonth(m); setShowMonthPicker(false); }}
              accessibilityRole="button"
              accessibilityState={{ selected: m === selectedMonth }}
            >
              <Text style={[styles.monthOptionText, m === selectedMonth && styles.monthOptionTextActive]}>
                {monthLabel(m)}
              </Text>
              {m === selectedMonth && <Check size={20} color={C.onPrimaryContainer} />}
            </Pressable>
          ))}
        </View>
      </Modal>

      {/* Date picker */}
      <Modal visible={showDatePicker} transparent animationType="slide" onRequestClose={() => setShowDatePicker(false)}>
        <Pressable style={styles.overlay} onPress={() => setShowDatePicker(false)} accessibilityLabel="Close" />
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>Reading date</Text>
          <View style={styles.dateRow}>
            {(
              [
                ['Month', tempMonth, setTempMonth, 2, 'MM'],
                ['Day', tempDay, setTempDay, 2, 'DD'],
                ['Year', tempYear, setTempYear, 4, 'YYYY'],
              ] as const
            ).map(([label, value, set, max, ph]) => (
              <View key={label} style={styles.dateField}>
                <Text style={styles.dateFieldLabel}>{label}</Text>
                <TextInput
                  style={styles.dateInput}
                  value={value}
                  onChangeText={set}
                  keyboardType="numeric"
                  maxLength={max}
                  placeholder={ph}
                  placeholderTextColor={C.muted}
                  accessibilityLabel={label}
                />
              </View>
            ))}
          </View>
          <Button label="Set date" onPress={applyDatePicker} />
        </View>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles((C) => ({
  container: { flex: 1, backgroundColor: C.background },
  content: { padding: Spacing.md, paddingTop: 0, gap: 12, paddingBottom: Spacing.lg },

  barTitle: { fontSize: 20, color: C.onSurface, fontWeight: C.sun ? '700' : '400' },
  barSub: { fontSize: 13, color: C.onSurfaceVariant },
  who: { gap: 2, paddingTop: Spacing.xs },
  whoName: { fontSize: 22, fontWeight: '500', color: C.onSurface },
  whoSub: { fontSize: 14, color: C.onSurfaceVariant },

  selectRow: { flexDirection: 'row', gap: Spacing.sm },
  select: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: TOUCH,
    paddingHorizontal: 12,
    borderRadius: Radius.sm,
    borderWidth: C.sun ? 2 : 1,
    borderColor: C.sun ? C.onSurface : C.outlineVariant,
  },
  selectText: { flex: 1, fontSize: 15, fontWeight: '500', color: C.onSurface },

  readingCard: { gap: 12 },
  readingGrid: { flexDirection: 'row', gap: 12 },
  cell: { flex: 1 },
  cellEnd: { justifyContent: 'flex-end' },
  label: { fontSize: 14, color: C.onSurfaceVariant },
  labelPresent: { color: C.primary, fontWeight: '600' },
  prevValue: { fontSize: 28, lineHeight: 36, color: C.onSurfaceVariant, fontVariant: ['tabular-nums'] },
  presentValue: {
    fontSize: 36,
    lineHeight: 44,
    fontWeight: '500',
    color: C.onSurface,
    borderBottomWidth: 3,
    borderBottomColor: C.primary,
    fontVariant: ['tabular-nums'],
  },
  useText: { fontSize: 15, color: C.onSurfaceVariant },
  amount: { fontSize: 28, lineHeight: 36, fontWeight: '700', color: C.success, fontVariant: ['tabular-nums'] },
  note: { fontSize: 14, color: C.onSurfaceVariant },
  warnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: C.warningContainer,
    borderRadius: Radius.sm,
    padding: 12,
  },
  warnText: { flex: 1, fontSize: 14, fontWeight: '600', color: C.warning },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  pad: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },

  fieldLabel: { fontSize: 14, fontWeight: '600', color: C.onSurfaceVariant, marginTop: Spacing.xs },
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
  notes: { minHeight: 88 },

  footer: { padding: Spacing.md, paddingBottom: 20, backgroundColor: C.surfaceContainer },

  resultCard: { alignItems: 'center', gap: Spacing.sm, padding: Spacing.lg },
  resultTitleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  resultTitle: { fontSize: 20, fontWeight: '600', color: C.success },
  resultLine: { fontSize: 15, color: C.onSurfaceVariant, fontVariant: ['tabular-nums'] },
  resultAmount: { fontSize: 36, fontWeight: '700', color: C.onSurface, fontVariant: ['tabular-nums'] },
  resultMuted: { fontSize: 15, color: C.onSurfaceVariant, textAlign: 'center' },

  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    backgroundColor: C.surfaceContainerLow,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.xs,
  },
  sheetHandle: {
    width: 32,
    height: 4,
    backgroundColor: C.outline,
    borderRadius: Radius.full,
    alignSelf: 'center',
    marginBottom: Spacing.sm,
  },
  sheetTitle: { fontSize: 20, fontWeight: '500', color: C.onSurface, marginBottom: Spacing.sm },
  monthOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: TOUCH,
    paddingHorizontal: 12,
    borderRadius: Radius.sm,
  },
  monthOptionActive: { backgroundColor: C.primaryContainer },
  monthOptionText: { fontSize: 16, color: C.onSurface },
  monthOptionTextActive: { fontWeight: '600', color: C.onPrimaryContainer },

  dateRow: { flexDirection: 'row', gap: 12, marginBottom: Spacing.md },
  dateField: { flex: 1, gap: Spacing.xs },
  dateFieldLabel: { fontSize: 13, fontWeight: '600', color: C.onSurfaceVariant, textAlign: 'center' },
  dateInput: {
    minHeight: TOUCH,
    borderRadius: Radius.sm,
    borderWidth: C.sun ? 2 : 1,
    borderColor: C.outline,
    fontSize: 18,
    fontWeight: '600',
    color: C.onSurface,
    textAlign: 'center',
  },
}));
