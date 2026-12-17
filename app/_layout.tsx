import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { initDb } from '../db/schema';
import { Colors } from '../constants/theme';
import { useAutoSync } from '../lib/sync';
import { useCurrentUser } from '../lib/auth';

// The database must be ready before the first render reads the stored login.
// initDb() is synchronous and safe to run more than once.
let dbReady = false;
function ensureDb() {
  if (!dbReady) {
    initDb();
    dbReady = true;
  }
}

export default function RootLayout() {
  ensureDb();
  const user = useCurrentUser();
  const signedIn = user !== null;
  useAutoSync(signedIn);

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: Colors.primary },
          headerTintColor: '#fff',
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: Colors.background },
        }}
      >
        {/* Everything except the login screen needs a signed-in account. */}
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="barangay/[id]" options={{ title: 'Accounts' }} />
          <Stack.Screen name="account/[id]" options={{ title: 'Account Detail' }} />
          <Stack.Screen name="reading/[id]" options={{ title: 'Add Reading' }} />
          <Stack.Screen name="receipt/[id]" options={{ title: 'Receipt' }} />
          <Stack.Screen name="settings/index" options={{ title: 'Settings' }} />
          <Stack.Screen name="settings/history" options={{ title: 'My history' }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}
