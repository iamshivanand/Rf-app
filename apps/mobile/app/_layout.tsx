import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { NotificationProvider } from "@/components/notifications";
import { OfflineBanner } from "@/components/offline-banner";
import { AuthProvider } from "@/lib/auth";
import { ThemeProvider, useTheme } from "@/theme";

function ThemedShell() {
  const { mode, colors } = useTheme();

  return (
    <>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <OfflineBanner />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bg },
          }}
        >
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(app)" />
          <Stack.Screen name="payslips" />
          <Stack.Screen name="shift-swaps" />
          <Stack.Screen
            name="face-check"
            options={{ presentation: "fullScreenModal", animation: "fade" }}
          />
        </Stack>
      </View>
    </>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <SafeAreaProvider>
        <NotificationProvider>
          <AuthProvider>
            <ThemedShell />
          </AuthProvider>
        </NotificationProvider>
      </SafeAreaProvider>
    </ThemeProvider>
  );
}
