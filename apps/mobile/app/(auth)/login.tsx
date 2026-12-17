import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNotifications } from "@/components/notifications";
import { ThemeToggle } from "@/components/theme-toggle";
import { Card, Field, GhostButton, PrimaryButton } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { API_HOST, DEMO_MODE } from "@/lib/config";
import { spacing, type ThemeColors, useThemedStyles } from "@/theme";

export default function LoginScreen() {
  const { signIn } = useAuth();
  const notifications = useNotifications();
  const { styles } = useThemedStyles(createStyles);

  const [email, setEmail] = useState(DEMO_MODE ? "admin@demo.local" : "");
  const [password, setPassword] = useState(DEMO_MODE ? "ChangeMe123!" : "");
  const [tenantSlug, setTenantSlug] = useState(DEMO_MODE ? "demo" : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit() {
    if (!email || !password) {
      const msg = "Enter your work email and password.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Missing credentials", message: msg });
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await signIn({ email, password, tenantSlug });
    } catch (caught) {
      const msg =
        caught instanceof ApiError && caught.status === 0
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : "Sign in failed.";
      setError(msg);
      notifications.notify({ tone: "error", title: "Sign in failed", message: msg });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <ThemeToggle />
      </View>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <View style={styles.body}>
          <View style={styles.brand}>
            <View style={styles.logo}>
              <Text style={styles.logoGlyph}>◎</Text>
            </View>
            <Text style={styles.title}>RFApp</Text>
            <Text style={styles.subtitle}>
              Attendance and HR, verified with your fingerprint, face and location.
            </Text>
          </View>

          <Card style={styles.card}>
            <Field
              label="Work email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              placeholder="you@company.com"
            />
            <Field
              label="Password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
              placeholder="••••••••"
            />
            <Field
              label="Organisation"
              value={tenantSlug}
              onChangeText={setTenantSlug}
              autoCapitalize="none"
              placeholder="demo"
              hint="Only needed when your email exists in more than one organisation."
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <PrimaryButton
              label={busy ? "Signing in…" : "Sign in"}
              onPress={onSubmit}
              busy={busy}
            />
            <GhostButton
              label="New here? Activate with your invite code"
              onPress={() => router.push("/activate")}
            />
            <GhostButton label="Forgot password?" onPress={() => router.push("/forgot-password")} />
          </Card>

          <View style={styles.footnote}>
            <Text style={styles.footnoteText}>
              Routine use is gated by your fingerprint. Punching and leave need a fresh selfie and
              location as well.
            </Text>
            <Text style={styles.host}>API · {API_HOST}</Text>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
    topBar: {
      alignItems: "flex-end",
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.md,
    },
    body: {
      flex: 1,
      justifyContent: "center",
      paddingHorizontal: spacing.xl,
      gap: spacing.xl,
      maxWidth: 480,
      width: "100%",
      alignSelf: "center",
    },
    brand: { alignItems: "center", gap: spacing.sm },
    logo: {
      width: 56,
      height: 56,
      borderRadius: 18,
      backgroundColor: colors.accentSoft,
      borderWidth: 1,
      borderColor: colors.successBorder,
      alignItems: "center",
      justifyContent: "center",
    },
    logoGlyph: { color: colors.accent, fontSize: 26 },
    title: { color: colors.text, fontSize: 26, fontWeight: "700", letterSpacing: -0.5 },
    subtitle: { color: colors.muted, fontSize: 14, textAlign: "center", lineHeight: 20 },
    card: { gap: spacing.md },
    error: { color: colors.danger, fontSize: 13 },
    footnote: { alignItems: "center", gap: spacing.xs },
    footnoteText: { color: colors.faint, fontSize: 11, textAlign: "center", lineHeight: 16 },
    host: { color: colors.faint, fontSize: 10, letterSpacing: 0.4 },
  });
