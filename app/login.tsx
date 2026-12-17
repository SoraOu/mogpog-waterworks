import React, { useState } from 'react';
import { View, Text, TextInput, Image, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { LogIn, TriangleAlert } from 'lucide-react-native';
import { Button, Card } from '../components/ui';
import { signIn } from '../lib/auth';
import { syncNow } from '../lib/sync';
import { Spacing, Radius, TOUCH, useTheme, makeStyles } from '../constants/theme';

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
        <View style={styles.brand}>
          <Image source={require('../assets/icon.png')} style={styles.logo} accessibilityIgnoresInvertColors />
          <Text style={styles.title} accessibilityRole="header">
            Mogpog Waterworks
          </Text>
          <Text style={styles.subtitle}>Sign in with your account from the admin website.</Text>
        </View>

        <Card style={styles.card}>
          <Text style={styles.label}>Email</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="name@example.com"
            placeholderTextColor={C.muted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="username"
            autoComplete="email"
            editable={!busy}
            accessibilityLabel="Email"
          />
          <Text style={styles.label}>Password</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            placeholderTextColor={C.muted}
            secureTextEntry
            textContentType="password"
            autoComplete="password"
            editable={!busy}
            onSubmitEditing={onSignIn}
            accessibilityLabel="Password"
          />
          {error && (
            <View style={styles.error} accessibilityLiveRegion="assertive">
              <TriangleAlert size={18} color={C.danger} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}
          <Button
            label={busy ? 'Signing in…' : 'Sign in'}
            icon={LogIn}
            height={56}
            onPress={onSignIn}
            busy={busy}
            style={{ marginTop: Spacing.sm }}
          />
        </Card>

        <Text style={styles.note}>
          Signing in needs internet once. After that you stay signed in, also offline, until you log out in Settings.
          No account? Ask the Admin to create one on the website.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((C) => ({
  container: { flex: 1, backgroundColor: C.surface },
  content: { flexGrow: 1, justifyContent: 'center', padding: Spacing.lg, gap: Spacing.lg },
  brand: { alignItems: 'center', gap: Spacing.sm },
  logo: { width: 72, height: 72, borderRadius: 18 },
  title: { fontSize: 28, color: C.onSurface, textAlign: 'center' },
  subtitle: { fontSize: 15, color: C.onSurfaceVariant, textAlign: 'center' },
  card: { gap: Spacing.sm, padding: 20 },
  label: { fontSize: 14, fontWeight: '500', color: C.onSurfaceVariant },
  input: {
    minHeight: 56,
    borderRadius: Radius.sm,
    borderWidth: C.sun ? 2 : 1,
    borderColor: C.outline,
    paddingHorizontal: Spacing.md,
    fontSize: 16,
    color: C.onSurface,
  },
  error: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: 12,
    borderRadius: Radius.sm,
    backgroundColor: C.dangerContainer,
  },
  errorText: { flex: 1, fontSize: 14, fontWeight: '500', color: C.danger },
  note: { fontSize: 14, color: C.onSurfaceVariant, textAlign: 'center', lineHeight: 20, minHeight: TOUCH },
}));
