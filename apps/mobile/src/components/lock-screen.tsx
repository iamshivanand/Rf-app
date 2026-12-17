import { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { presentError, useNotifications } from "@/components/notifications";
import { useAuth } from "@/lib/auth";
import { BiometricCancelledError } from "@/lib/biometrics";
import { spacing, type ThemeColors, useThemedStyles } from "@/theme";
import { GhostButton, PrimaryButton } from "./ui";

export function LockScreen() {
  const { unlock, signOut, me } = useAuth();
  const notifications = useNotifications();
  const { colors, styles } = useThemedStyles(createStyles);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onUnlock() {
    setBusy(true);
    setError(null);
    try {
      await unlock();
    } catch (caught) {
      if (!(caught instanceof BiometricCancelledError)) {
        const classified = presentError(notifications, caught, {
          fallbackTitle: "Could not unlock",
        });
        setError(classified.message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.body}>
        <View style={styles.badge}>
          <Text style={styles.badgeGlyph}>◉</Text>
        </View>

        <View style={styles.copy}>
          <Text style={styles.title}>RFApp is locked</Text>
          <Text style={styles.subtitle}>
            {me?.employee?.fullName
              ? `Welcome back, ${me.employee.fullName}.`
              : "Confirm your fingerprint to continue."}
          </Text>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.actions}>
          {busy ? (
            <ActivityIndicator color={colors.accent} />
          ) : (
            <PrimaryButton label="Unlock with fingerprint" onPress={onUnlock} />
          )}
          <GhostButton label="Sign out instead" onPress={() => void signOut()} />
        </View>

        <Text style={styles.footnote}>
          Your session token is only released after the device biometric succeeds.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    body: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: spacing.xxl,
      gap: spacing.xl,
    },
    badge: {
      width: 72,
      height: 72,
      borderRadius: 24,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.accentSoft,
      borderWidth: 1,
      borderColor: colors.successBorder,
    },
    badgeGlyph: { color: colors.accent, fontSize: 30 },
    copy: { alignItems: "center", gap: spacing.sm },
    title: { color: colors.text, fontSize: 22, fontWeight: "700" },
    subtitle: { color: colors.muted, fontSize: 14, textAlign: "center" },
    error: { color: colors.danger, fontSize: 13, textAlign: "center" },
    actions: { width: "100%", maxWidth: 340, gap: spacing.md },
    footnote: { color: colors.faint, fontSize: 11, textAlign: "center", maxWidth: 300 },
  });
