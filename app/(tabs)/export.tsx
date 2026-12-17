import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
  Modal,
  Pressable,
} from 'react-native';
import { Check, ChevronDown, ChevronRight, Lock, TriangleAlert, Upload } from 'lucide-react-native';
import { Button } from '../../components/ui';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useFocusEffect } from 'expo-router';
import {
  getAccountsForExport,
  getAllBarangaysForExport,
  getOverallProgress,
  getReadingYears,
  currentMonth,
} from '../../db/queries';
import { logActivity } from '../../db/activity';
import { buildOfficialWorkbook } from '../../excel/exportWorkbook';
import { bytesToBase64 } from '../../excel/base64';
import { encryptForAdmin, adminKeyFingerprint, AdminKeyError } from '../../lib/exportCrypto';
import { purgeOldExports } from '../../lib/exportCleanup';
import { ADMIN_PUBLIC_KEY } from '../../constants/adminKey';
import { Spacing, FontSize, Radius, useTheme, makeStyles } from '../../constants/theme';

type BarangayMeta = { id: number; name: string };

// The file is encrypted, so it is shared as opaque binary data rather than as a spreadsheet.
const ENC_MIME = 'application/octet-stream';
const KEY_FINGERPRINT = adminKeyFingerprint(ADMIN_PUBLIC_KEY);

function monthLabel(m: string): string {
  const [y, mo] = m.split('-');
  const d = new Date(Number(y), Number(mo) - 1, 1);
  return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'long' });
}

function yearOptions(): number[] {
  const now = new Date().getFullYear();
  const set = new Set<number>([now, now - 1, ...getReadingYears()]);
  return Array.from(set).sort((a, b) => b - a);
}

export default function ExportScreen() {
  const C = useTheme();
  const styles = useStyles();
  const [barangays, setBarangays] = useState<BarangayMeta[]>([]);
  const [progress, setProgress] = useState({ total: 0, done: 0 });
  const [loading, setLoading] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [showYearPicker, setShowYearPicker] = useState(false);
  const [years, setYears] = useState<number[]>([]);
  const month = currentMonth();

  const load = useCallback(() => {
    setBarangays(getAllBarangaysForExport());
    setProgress(getOverallProgress(currentMonth()));
    setYears(yearOptions());
  }, []);

  useFocusEffect(useCallback(() => { load(); purgeOldExports(); }, [load]));

  // barangay omitted => every subscriber, in one file
  async function doExport(key: string, barangay?: BarangayMeta) {
    setLoading(key);
    try {
      // let the spinner render before the heavy synchronous work
      await new Promise((r) => setTimeout(r, 50));

      if (!KEY_FINGERPRINT) {
        Alert.alert(
          'Export is locked',
          'The admin key is not set up in this build, so files cannot be encrypted. Ask the admin to provide the key and rebuild the app.'
        );
        return;
      }

      await purgeOldExports();
      const accounts = getAccountsForExport(selectedYear, barangay?.id);
      if (accounts.length === 0) {
        Alert.alert('Nothing to export', 'There are no subscribers to export yet.');
        return;
      }

      const bytes = buildOfficialWorkbook(accounts, selectedYear);
      // Only the encrypted bytes are ever written to storage or shared.
      const b64 = bytesToBase64(encryptForAdmin(bytes, ADMIN_PUBLIC_KEY));

      const safeBarangay = barangay ? '_' + barangay.name.replace(/[^A-Za-z0-9]+/g, '_') : '';
      const filename = `WATER_READING_SYSTEM${safeBarangay}_${selectedYear}.xlsx.enc`;
      const path = FileSystem.cacheDirectory + filename;
      await FileSystem.writeAsStringAsync(path, b64, { encoding: FileSystem.EncodingType.Base64 });
      await Sharing.shareAsync(path, {
        mimeType: ENC_MIME,
        dialogTitle: barangay ? `Export – ${barangay.name}` : 'Export – All Barangays',
      });
      logActivity('export.run', {
        details: { year: selectedYear, barangay: barangay?.name ?? 'All', accounts: accounts.length },
      });
    } catch (e) {
      console.error(e);
      if (e instanceof AdminKeyError) Alert.alert('Export is locked', e.message);
      else Alert.alert('Export failed', String(e));
    } finally {
      setLoading(null);
    }
  }

  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Year picker */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Export year</Text>
        <Text style={styles.hint}>
          The file is the official WATER READING SYSTEM workbook: all 12 months of the year, with the
          workbook's own formulas for CU.M USED and AMOUNT.
        </Text>
        <View style={styles.keyRow}>
          {KEY_FINGERPRINT ? (
            <Lock size={18} color={C.onSurfaceVariant} />
          ) : (
            <TriangleAlert size={18} color={C.warning} />
          )}
          <Text style={[styles.hint, { flex: 1 }]}>
            {KEY_FINGERPRINT
              ? `Encrypted for the admin (key ${KEY_FINGERPRINT}). Only the admin can open the file.`
              : 'Admin key not set: export is disabled until the app is built with the admin key.'}
          </Text>
        </View>
        <TouchableOpacity style={styles.monthBtn} onPress={() => setShowYearPicker(true)}>
          <Text style={styles.monthBtnText}>{selectedYear}</Text>
          <ChevronDown size={20} color={C.onSurfaceVariant} />
        </TouchableOpacity>
      </View>

      {/* Overall progress (current month) */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Progress, {monthLabel(month)}</Text>
        <View style={styles.progressRow}>
          <Text style={styles.progressLabel}>{progress.done} / {progress.total} accounts read</Text>
          <Text style={styles.pct}>{pct}%</Text>
        </View>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${pct}%` as any }]} />
        </View>
      </View>

      {/* Export all */}
      <Button
        label={loading === 'all' ? 'Exporting…' : 'Export all barangays (1 file)'}
        icon={Upload}
        height={56}
        onPress={() => doExport('all')}
        disabled={barangays.length === 0}
        busy={!!loading}
      />

      {/* Per-barangay */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Export by barangay</Text>
        {barangays.length === 0 && (
          <Text style={styles.emptyHint}>No barangays imported yet.</Text>
        )}
        {barangays.map((b) => (
          <TouchableOpacity
            key={b.id}
            style={[styles.barangayRow, loading === b.name && styles.btnDisabled]}
            onPress={() => doExport(b.name, b)}
            disabled={!!loading}
            activeOpacity={0.7}
          >
            <Text style={styles.barangayName}>{b.name}</Text>
            {loading === b.name
              ? <ActivityIndicator size="small" color={C.primary} />
              : (
                <View style={styles.exportChipRow}>
                  <Text style={styles.exportChip}>Export</Text>
                  <ChevronRight size={18} color={C.primary} />
                </View>
              )
            }
          </TouchableOpacity>
        ))}
      </View>

      {/* Year picker modal */}
      <Modal
        visible={showYearPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowYearPicker(false)}
      >
        <Pressable style={styles.overlay} onPress={() => setShowYearPicker(false)} />
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>Year</Text>
          <ScrollView>
            {years.map((y) => (
              <TouchableOpacity
                key={y}
                style={[styles.monthOption, y === selectedYear && styles.monthOptionActive]}
                onPress={() => { setSelectedYear(y); setShowYearPicker(false); }}
              >
                <Text style={[styles.monthOptionText, y === selectedYear && styles.monthOptionTextActive]}>
                  {y}
                </Text>
                {y === selectedYear && <Check size={20} color={C.onPrimaryContainer} />}
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </ScrollView>
  );
}

const useStyles = makeStyles((C) => ({
  keyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  exportChipRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  container: { flex: 1, backgroundColor: C.background },
  content: { padding: Spacing.md, gap: Spacing.md },
  card: {
    backgroundColor: C.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.sm,
    borderWidth: 1,
    borderColor: C.border,
  },
  cardTitle: { fontSize: FontSize.lg, fontWeight: '700', color: C.textPrimary },
  hint: { fontSize: FontSize.sm, color: C.textSecondary, lineHeight: 20 },
  monthBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: C.background,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: C.border,
  },
  monthBtnText: { fontSize: FontSize.md, fontWeight: '600', color: C.primary },
  monthBtnChevron: { fontSize: FontSize.lg, color: C.textMuted },
  progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  progressLabel: { fontSize: FontSize.sm, color: C.textSecondary },
  pct: { fontSize: FontSize.lg, fontWeight: '800', color: C.primary },
  track: { height: 8, backgroundColor: C.border, borderRadius: Radius.full, overflow: 'hidden' },
  fill: { height: 8, backgroundColor: C.green, borderRadius: Radius.full },
  exportAllBtn: {
    backgroundColor: C.primary,
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md + 4,
    alignItems: 'center',
  },
  exportAllText: { color: C.onPrimary, fontWeight: '700', fontSize: FontSize.md },
  btnDisabled: { opacity: 0.5 },
  emptyHint: { fontSize: FontSize.sm, color: C.textMuted },
  barangayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.sm + 2,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  barangayName: { fontSize: FontSize.md, color: C.textPrimary, fontWeight: '500' },
  exportChip: { fontSize: FontSize.sm, color: C.primaryLight, fontWeight: '600' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.sm,
    maxHeight: '60%',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    backgroundColor: C.border,
    borderRadius: Radius.full,
    alignSelf: 'center',
    marginBottom: Spacing.sm,
  },
  sheetTitle: { fontSize: FontSize.lg, fontWeight: '700', color: C.textPrimary, marginBottom: Spacing.sm },
  monthOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  monthOptionActive: { backgroundColor: C.surfaceAlt },
  monthOptionText: { fontSize: FontSize.md, color: C.textPrimary },
  monthOptionTextActive: { fontWeight: '700', color: C.primary },
  checkmark: { color: C.green, fontWeight: '700', fontSize: FontSize.md },
}));