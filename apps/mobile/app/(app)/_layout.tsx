import { Redirect, Tabs } from "expo-router";
import { StyleSheet, Text } from "react-native";
import { LockScreen } from "@/components/lock-screen";
import { Splash } from "@/components/splash";
import { useAuth } from "@/lib/auth";
import { type ThemeColors, useThemedStyles } from "@/theme";

type TabStyles = ReturnType<typeof createStyles>;

function TabGlyph({
  glyph,
  focused,
  styles,
}: {
  glyph: string;
  focused: boolean;
  styles: TabStyles;
}) {
  return <Text style={[styles.glyph, focused ? styles.glyphActive : null]}>{glyph}</Text>;
}

export default function AppLayout() {
  const { status } = useAuth();
  const { colors, styles } = useThemedStyles(createStyles);

  if (status === "loading") return <Splash />;
  if (status === "signed_out") return <Redirect href="/login" />;
  if (status === "locked") return <LockScreen />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.faint,
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: styles.tabLabel,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Punch",
          tabBarIcon: ({ focused }) => <TabGlyph glyph="◉" focused={focused} styles={styles} />,
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: "History",
          tabBarIcon: ({ focused }) => <TabGlyph glyph="▤" focused={focused} styles={styles} />,
        }}
      />
      <Tabs.Screen
        name="corrections"
        options={{
          title: "Corrections",
          tabBarIcon: ({ focused }) => <TabGlyph glyph="✎" focused={focused} styles={styles} />,
        }}
      />
      <Tabs.Screen
        name="leave"
        options={{
          title: "Leave",
          tabBarIcon: ({ focused }) => <TabGlyph glyph="✈" focused={focused} styles={styles} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ focused }) => <TabGlyph glyph="◍" focused={focused} styles={styles} />,
        }}
      />
    </Tabs>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    tabBar: {
      backgroundColor: colors.surface,
      borderTopColor: colors.border,
      borderTopWidth: 1,
      height: 64,
      paddingTop: 6,
      paddingBottom: 8,
    },
    tabLabel: { fontSize: 11, fontWeight: "600" },
    glyph: { color: colors.faint, fontSize: 17 },
    glyphActive: { color: colors.accent },
  });
