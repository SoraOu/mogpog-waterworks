// A subscriber in a list: status mark, name, "Residential · prev 2,107 m³", status chip.
// Status is an icon and a word as well as a color.
import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { Check, Gauge, Hourglass, TriangleAlert } from 'lucide-react-native';
import { Account } from '../types';
import { useTheme, makeStyles } from '../constants/theme';
import { formatCuM } from '../lib/billing';
import { Chip, LeadIcon } from './ui';

interface Props {
  account: Account;
  onPress: () => void;
  onLongPress?: () => void;
  /** show the barangay in the second line (search across barangays) */
  showBarangay?: boolean;
}

export default function AccountRow({ account: a, onPress, onLongPress, showBarangay }: Props) {
  const C = useTheme();
  const styles = useStyles();
  const issue = a.currentMonthStatus === 'orange' || a.currentMonthStatus === 'red';
  const read = a.currentMonthStatus === 'green';

  const lead = a.deleteRequestedAt ? (
    <LeadIcon icon={Hourglass} fg={C.onSurfaceVariant} bg={C.surfaceContainerHigh} label="Delete waiting" />
  ) : read ? (
    <LeadIcon icon={Check} fg={C.success} bg={C.successContainer} label="Read" />
  ) : issue ? (
    <LeadIcon icon={TriangleAlert} fg={C.warning} bg={C.warningContainer} label="Issue" />
  ) : (
    <LeadIcon icon={Gauge} fg={C.onSurfaceVariant} bg={C.surfaceContainerHigh} label="Not read" />
  );

  const trail = a.deleteRequestedAt ? (
    <Chip label="Delete waiting" fg={C.onSurfaceVariant} bg={C.surfaceContainerHigh} />
  ) : read ? (
    <Chip label="Read" fg={C.success} bg={C.successContainer} />
  ) : issue ? (
    <Chip label={shortRemark(a.currentMonthRemark)} fg={C.warning} bg={C.warningContainer} />
  ) : null;

  const sub = [
    showBarangay ? a.barangayName : a.type,
    a.previousReading != null ? `prev ${formatCuM(a.previousReading)} m³` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityHint={onLongPress ? 'Long press to mark No reading' : undefined}
      style={({ pressed }) => [styles.row, pressed ? { backgroundColor: C.surfaceContainer } : null]}
    >
      {lead}
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>
          {a.subscriberName}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {sub}
        </Text>
      </View>
      {trail}
    </Pressable>
  );
}

function shortRemark(r: Account['currentMonthRemark']): string {
  switch (r) {
    case 'Blurred meter':
      return 'Blurred';
    case 'No occupant':
      return 'No occupant';
    case 'No reading':
      return 'No reading';
    case 'High consumption':
      return 'High use';
    default:
      return 'Issue';
  }
}

const useStyles = makeStyles((C) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    minHeight: 72,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderBottomWidth: C.sun ? 1 : 0,
    borderBottomColor: C.onSurface,
  },
  text: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 16, color: C.onSurface },
  sub: { fontSize: 14, color: C.onSurfaceVariant, fontVariant: ['tabular-nums'] },
}));
