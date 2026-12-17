import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { signIn } from '../lib/auth';
import { syncNow } from '../lib/sync';
import { Spacing, FontSize, Radius, useTheme, makeStyles } from '../constants/theme';

/**
 * Sign in with the admin website's account (same email and password as the
 * website's login page). Shown until someone is signed in; after that the
 * login stays on the phone until Log out (Settings).
 */
export default function LoginScreen() {
  const C = useTheme();
  const styles = useStyles();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSignIn() {
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      // First download right away; the screen switches as soon as the login is saved.
      syncNow({ download: 'always' });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Mogpog Waterworks</Text>
        <Text style={styles.subtitle}>Sign in with your account from the admin website.</Text>

        <View style={styles.card}>
          <Text style={styles.label}>Email</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="name@example.com"
            placeholderTextColor={C.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="username"
            editable={!busy}
          />
          <Text style={styles.label}>Password</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            placeholderTextColor={C.textMuted}
            secureTextEntry
            textContentType="password"
            editable={!busy}
            onSubmitEditing={onSignIn}
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <TouchableOpacity style={[styles.btn, busy && styles.btnBusy]} onPress={onSignIn} disabled={busy} activeOpacity={0.85}>
            {busy ? <ActivityIndicator color={C.onPrimary} /> : <Text style={styles.btnText}>Sign in</Text>}
          </TouchableOpacity>
        </View>

        <Text style={styles.note}>
          Signing in needs internet once. After that you stay signed in, also offline, until you log out in Settings.
          No account? Ask the Admin to create one on the website.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((C) => ({
  container: { flex: 1, backgroundColor: C.primary },
  content: { flexGrow: 1, justifyContent: 'center', padding: Spacing.lg, gap: Spacing.md },
  title: { fontSize: FontSize.xxl, fontWeight: '800', color: C.onPrimary, textAlign: 'center' },
  subtitle: { fontSize: FontSize.md, color: C.onPrimary, textAlign: 'center' },
  card: { backgroundColor: C.surface, borderRadius: Radius.lg, padding: Spacing.md, gap: Spacing.sm },
  label: { fontSize: FontSize.sm, fontWeight: '700', color: C.textSecondary },
  input: {
    backgroundColor: C.background,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    fontSize: FontSize.md,
    color: C.textPrimary,
  },
  error: { color: C.red, fontSize: FontSize.sm, fontWeight: '600' },
  btn: { backgroundColor: C.primary, borderRadius: Radius.lg, paddingVertical: Spacing.md, alignItems: 'center', marginTop: Spacing.sm },
  btnBusy: { opacity: 0.7 },
  btnText: { color: C.onPrimary, fontWeight: '800', fontSize: FontSize.md },
  note: { fontSize: FontSize.sm, color: C.onPrimary, textAlign: 'center', lineHeight: 20 },
}));
