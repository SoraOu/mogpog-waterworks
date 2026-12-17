import React, { useState, useCallback } from 'react';
import { View, Text, TextInput, Alert, ScrollView, Switch } from 'react-native';
import { Check, History, Info, LogOut, Sun } from 'lucide-react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { getSetting, setSetting } from '../../db/queries';
import { Spacing, Radius, TOUCH, useTheme, useSunlight, makeStyles } from '../../constants/theme';
import { Button, Card } from '../../components/ui';
import { setSunlight } from '../../lib/display';
import { ROLE_LABEL, signOut, useCurrentUser } from '../../lib/auth';
import { countUnsent } from '../../db/sync';
import { logActivity } from '../../db/activity';

export default function SettingsScreen() {
  const C = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const [readerName, setReaderName] = useState('');
  const [saved, setSaved] = useState(false);
  const user = useCurrentUser();
  const sun = useSunlight();

  function handleLogout() {
    const unsent = countUnsent().total;
    Alert.alert(
      'Log out?',
      (unsent
        ? `${unsent} change(s) on this phone have not been sent yet. They stay on this phone and are sent after the next sign-in.\n\n`
        : '') + 'Signing in again needs internet.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Log out', style: 'destructive', onPress: signOut },
      ]
    );
  }

  useFocusEffect(
    useCallback(() => {
      const name = getSetting('reader_name');
      setReaderName(name ?? '');
    }, [])
  );

  function handleSave() {
    if (!readerName.trim()) {
      Alert.alert('Name required', 'Please enter the reader name.');
      return;
    }
    const before = getSetting('reader_name') ?? '';
    setSetting('reader_name', readerName.trim());
    if (before !== readerName.trim()) {
      logActivity('settings.change', { details: { field: 'reader_name', from: before, to: readerName.trim() } });
    }
    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      router.back();
    }, 800);
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {user && (
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Signed in</Text>
          <Text style={styles.cardBody}>
            {user.name} ({user.email}){'\n'}
            {ROLE_LABEL[user.role]}
            {user.role === 'reader'
              ? ` · ${user.brgys.length ? user.brgys.join(', ') : 'no barangays assigned yet - ask the Admin'}`
              : ' · all barangays'}
          </Text>
          <Button label="My history" kind="tonal" icon={History} onPress={() => router.push('/settings/history')} />
          <Button label="Log out" kind="text" icon={LogOut} onPress={handleLogout} />
        </Card>
      )}

      <Card style={styles.card}>
        <View style={styles.switchRow}>
          <Sun size={24} color={C.onSurfaceVariant} />
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Sunlight mode</Text>
            <Text style={styles.cardBody}>Black on white with thick lines, easier to read outdoors. Also on the Read meter screen.</Text>
          </View>
          <Switch
            value={sun}
            onValueChange={setSunlight}
            accessibilityLabel="Sunlight mode"
            trackColor={{ false: C.outlineVariant, true: C.primary }}
            thumbColor={sun ? C.onPrimary : C.outline}
          />
        </View>
        <Text style={styles.cardBody}>Dark mode follows the phone's own setting.</Text>
      </Card>

      <Card style={styles.card}>
        <Text style={styles.cardTitle}>Reader name</Text>
        <Text style={styles.cardBody}>
          Shown at the top of Home and on readings and receipts, and used in exported file names.
        </Text>
        <TextInput
          style={styles.textInput}
          value={readerName}
          onChangeText={(t) => { setReaderName(t); setSaved(false); }}
          placeholder="e.g. Juan dela Cruz"
          placeholderTextColor={C.muted}
          autoCapitalize="words"
          accessibilityLabel="Reader name"
        />
        <Button label={saved ? 'Saved' : 'Save'} icon={saved ? Check : undefined} onPress={handleSave} />
      </Card>

      <View style={styles.info}>
        <Info size={20} color={C.onSurfaceVariant} />
        <Text style={styles.infoText}>
          Exported files are named <Text style={styles.code}>ReaderName_Barangay_Month.xlsx</Text>. The reading form
          fills in the Meter reader field with this name.
        </Text>
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((C) => ({
  container: { flex: 1, backgroundColor: C.background },
  content: { padding: Spacing.md, paddingTop: 4, gap: Spacing.md },
  card: { gap: 12 },
  cardTitle: { fontSize: 16, fontWeight: '500', color: C.onSurface },
  cardBody: { fontSize: 14, color: C.onSurfaceVariant, lineHeight: 20 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: TOUCH },
  textInput: {
    minHeight: TOUCH,
    borderRadius: Radius.sm,
    borderWidth: C.sun ? 2 : 1,
    borderColor: C.outline,
    paddingHorizontal: 12,
    fontSize: 16,
    color: C.onSurface,
  },
  info: { flexDirection: 'row', gap: 12, paddingHorizontal: 4 },
  infoText: { flex: 1, fontSize: 14, color: C.onSurfaceVariant, lineHeight: 20 },
  code: { fontSize: 13, fontFamily: 'monospace', color: C.onSurface },
}));
