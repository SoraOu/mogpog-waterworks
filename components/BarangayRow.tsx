// A barangay on Home: name, status chip, progress bar, "71 of 72 read", issues.
import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { Check, TriangleAlert } from 'lucide-react-native';
import { Barangay } from '../types';
import { useTheme, makeStyles } from '../constants/theme';
import { Chip, ProgressBar } from './ui';

interface Props {
  barangay: Barangay;
  onPress: () => void;
}

export default function BarangayRow({ barangay: b, onPress }: Props) {
  const C = useTheme();
  const styles = useStyles();
  const done = b.totalAccounts > 0 && b.doneCount >= b.totalAccounts;
  const left = b.totalAccounts - b.doneCount;

  const chip = done ? (
    <Chip label="Done" icon={Check} fg={C.success} bg={C.successContainer} />
  ) : b.doneCount === 0 ? (
    <Chip label="Not started" fg={C.onSurfaceVariant} bg={C.surfaceContainerHigh} />
  ) : (
    <Chip label={`${left} left`} fg={C.onPrimaryContainer} bg={C.primaryContainer} />
  );

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${b.name}, ${b.doneCount} of ${b.totalAccounts} read${b.issueCount ? `, ${b.issueCount} issues` : ''}`}
      style={({ pressed }) => [styles.card, pressed ? { opacity: 0.85 } : null]}
    >
      <View style={styles.top}>
        <Text style={styles.name} numberOfLines={1}>
          {b.name}
        </Text>
        {chip}
      </View>
      <ProgressBar
        value={b.totalAccounts ? b.doneCount / b.totalAccounts : 0}
        color={done ? C.success : C.primary}
      />
      <View style={styles.bottom}>
        <Text style={styles.count}>
          {b.doneCount} of {b.totalAccounts} read
        </Text>
        {b.issueCount ? (
          <View style={styles.issue}>
            <TriangleAlert size={16} color={C.warning} />
            <Text style={styles.issueText}>{b.issueCount}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((C) => ({
  card: {
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: C.surfaceContainerLow,
    borderWidth: C.line,
    borderColor: C.onSurface,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28 },
  name: { flex: 1, fontSize: 16, fontWeight: '500', color: C.onSurface },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  count: { flex: 1, fontSize: 14, color: C.onSurfaceVariant, fontVariant: ['tabular-nums'] },
  issue: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  issueText: { fontSize: 14, fontWeight: '500', color: C.warning },
}));
