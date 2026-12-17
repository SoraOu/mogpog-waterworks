import { useCallback, useState } from 'react';
import { Tabs, useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Download, House, Settings, Upload, type LucideIcon } from 'lucide-react-native';
import { useTheme, fontFor } from '../../constants/theme';
import { getSetting } from '../../db/queries';
import { useCurrentUser } from '../../lib/auth';

/** Material 3 navigation bar item: the active one sits in a tinted pill. */
function TabIcon({ icon: Icon, focused }: { icon: LucideIcon; focused: boolean }) {
  const C = useTheme();
  return (
    <View
      style={{
        width: 64,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: focused ? C.primaryContainer : 'transparent',
      }}
    >
      <Icon size={24} color={focused ? C.onPrimaryContainer : C.onSurfaceVariant} />
    </View>
  );
}

export default function TabLayout() {
  const C = useTheme();
  const router = useRouter();
  const [readerName, setReaderName] = useState('Mogpog Waterworks');
  // Only the Admin may import (as on the website)
  const isAdmin = useCurrentUser()?.role === 'admin';

  useFocusEffect(
    useCallback(() => {
      const name = getSetting('reader_name');
      setReaderName(name && name.trim() ? name.trim() : 'Mogpog Waterworks');
    }, [])
  );

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: C.onSurface,
        tabBarInactiveTintColor: C.onSurfaceVariant,
        tabBarStyle: {
          backgroundColor: C.surfaceContainer,
          borderTopWidth: 0,
          height: 72,
          paddingTop: 8,
          paddingBottom: 10,
        },
        tabBarLabelStyle: { fontSize: 12, fontFamily: fontFor(500), marginTop: 4 },
        headerStyle: { backgroundColor: C.background },
        headerTintColor: C.onSurface,
        headerTitleStyle: { fontFamily: fontFor(400), fontSize: 22 },
        headerShadowVisible: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Barangays',
          tabBarLabel: 'Home',
          tabBarIcon: ({ focused }) => <TabIcon icon={House} focused={focused} />,
          headerTitle: readerName,
          headerRight: () => (
            <Pressable
              onPress={() => router.push('/settings')}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginRight: 4 }}
            >
              <Settings size={24} color={C.onSurfaceVariant} />
            </Pressable>
          ),
        }}
      />
      <Tabs.Screen
        name="export"
        options={{
          title: 'Export',
          tabBarIcon: ({ focused }) => <TabIcon icon={Upload} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="import"
        options={{
          title: 'Import',
          href: isAdmin ? undefined : null,
          tabBarIcon: ({ focused }) => <TabIcon icon={Download} focused={focused} />,
        }}
      />
    </Tabs>
  );
}
