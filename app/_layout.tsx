import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { initDb } from '../db/schema';
import { useTheme, fontFor } from '../constants/theme';
import { loadDisplaySettings } from '../lib/display';
import { useAutoSync } from '../lib/sync';
import { useCurrentUser } from '../lib/auth';

// The database must be ready before the first render reads the stored login.
// initDb() is synchronous and safe to run more than once.
let dbReady = false;
function ensureDb() {
  if (!dbReady) {
    initDb();
    loadDisplaySettings();
    dbReady = true;
  }
}

export default function RootLayout() {
  ensureDb(); // before useTheme: sunlight mode is stored in the database
  const C = useTheme();
  const user = useCurrentUser();
  const signedIn = user !== null;
  useAutoSync(signedIn);

  return (
    <>
      <StatusBar style={C.dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          // Material 3 top app bar: the page color, dark text, no shadow
          headerStyle: { backgroundColor: C.background },
          headerTintColor: C.onSurface,
          headerTitleStyle: { fontFamily: fontFor(400), fontSize: 22 },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: C.background },
        }}
      >
        {/* Everything except the login screen needs a signed-in account. */}
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="barangay/[id]" options={{ title: 'Accounts' }} />
          <Stack.Screen name="account/[id]" options={{ title: 'Account' }} />
          <Stack.Screen name="reading/[id]" options={{ title: 'Read meter' }} />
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
