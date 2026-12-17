// One barangay's names (mockup "M3 · Barangay"): search, filter chips, rows with a
// status mark. Long press a name to mark it "No reading" for this month.
import React, { useCallback, useState } from 'react';
import { View, FlatList, Text, ScrollView, Alert } from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect, useNavigation } from 'expo-router';
import { ArrowDownAZ, ArrowUpAZ, Check } from 'lucide-react-native';
import {
  getAccountsByBarangay,
  markNoReading,
  currentMonth,
  getSetting,
  SortField,
  SortDir,
} from '../../db/queries';
import { Account } from '../../types';
import AccountRow from '../../components/AccountRow';
import { Chip, SearchBar } from '../../components/ui';
import { Spacing, useTheme, makeStyles } from '../../constants/theme';

type Filter = 'all' | 'todo' | 'read' | 'issues';

export default function BarangayScreen() {
  const C = useTheme();
  const styles = useStyles();
  const { id, name } = useLocalSearchParams<{ id: string; name: string }>();
  const router = useRouter();
  const navigation = useNavigation();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const load = useCallback(() => {
    navigation.setOptions({ title: decodeURIComponent(name ?? 'Accounts') });
    setAccounts(getAccountsByBarangay(Number(id), sortField, sortDir));
  }, [id, name, sortField, sortDir]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  function nextSort() {
    // A-Z, Z-A, by status
    if (sortField === 'name' && sortDir === 'asc') setSortDir('desc');
    else if (sortField === 'name') {
      setSortField('status');
      setSortDir('asc');
    } else {
      setSortField('name');
      setSortDir('asc');
    }
  }

  function handleMarkNoReading(account: Account) {
    const month = currentMonth();
    const readerName = getSetting('reader_name');
    Alert.alert('Mark as No reading', `Mark "${account.subscriberName}" as No reading for ${month}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Mark',
        onPress: () => {
          markNoReading(account.id, month, readerName);
          load();
        },
      },
    ]);
  }

  const isIssue = (a: Account) => a.currentMonthStatus === 'orange' || a.currentMonthStatus === 'red';
  const counts = {
    all: accounts.length,
    todo: accounts.filter((a) => a.currentMonthStatus === 'gray').length,
    read: accounts.filter((a) => a.currentMonthStatus === 'green').length,
    issues: accounts.filter(isIssue).length,
  };

  const q = query.trim().toLowerCase();
  const shown = accounts.filter(
    (a) =>
      a.subscriberName.toLowerCase().includes(q) &&
      (filter === 'all' ||
        (filter === 'todo' && a.currentMonthStatus === 'gray') ||
        (filter === 'read' && a.currentMonthStatus === 'green') ||
        (filter === 'issues' && isIssue(a)))
  );

  const FILTERS: [Filter, string][] = [
    ['all', `All · ${counts.all}`],
    ['todo', `To read · ${counts.todo}`],
    ['read', `Read · ${counts.read}`],
    ['issues', `Issues · ${counts.issues}`],
  ];
  const sortLabel = sortField === 'status' ? 'By status' : sortDir === 'asc' ? 'A to Z' : 'Z to A';

  return (
    <View style={styles.container}>
      <View style={styles.head}>
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search name" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {FILTERS.map(([f, label]) => (
            <Chip
              key={f}
              label={label}
              selected={filter === f}
              icon={filter === f ? Check : undefined}
              onPress={() => setFilter(f)}
            />
          ))}
          <Chip
            label={sortLabel}
            icon={sortField === 'name' && sortDir === 'desc' ? ArrowUpAZ : ArrowDownAZ}
            onPress={nextSort}
          />
        </ScrollView>
      </View>

      <FlatList
        data={shown}
        keyExtractor={(a) => String(a.id)}
        renderItem={({ item }) => (
          <AccountRow
            account={item}
            onPress={() => router.push(`/account/${item.id}`)}
            onLongPress={() => handleMarkNoReading(item)}
          />
        )}
        ListEmptyComponent={
          <Text style={styles.empty}>{accounts.length ? 'No names match.' : 'No names in this barangay yet.'}</Text>
        }
        contentContainerStyle={styles.list}
      />
    </View>
  );
}

const useStyles = makeStyles((C) => ({
  container: { flex: 1, backgroundColor: C.background },
  head: { gap: 12, paddingHorizontal: Spacing.md, paddingBottom: Spacing.sm },
  chips: { gap: Spacing.sm, paddingRight: Spacing.md },
  list: { paddingBottom: Spacing.lg },
  empty: { fontSize: 15, color: C.onSurfaceVariant, textAlign: 'center', padding: Spacing.lg },
}));
