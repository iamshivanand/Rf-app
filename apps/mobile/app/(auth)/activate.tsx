import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNotifications } from "@/components/notifications";
import { Card, Field, GhostButton, PrimaryButton } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { spacing, type ThemeColors, useThemedStyles } from "@/theme";

/**
 * First run for a newly hired employee.
 *
 * HR created the record and gave them a one-time code. Here they prove they
 * hold that code and choose their own password — HR never sees it. After this
 * the punch screen prompts for the face template and the device key, both of
 * which are generated on this phone.
 */
export default function ActivateScreen() {
  const { activate } = useAuth();
  const notifications = useNotifications();
  const { styles } = useThemedStyles(createStyles);

  const [email, setEmail] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [tenantSlug, setTenantSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit() {
    if (!email || !inviteCode || !password) {
      const msg = "Enter your work email, invite code and a new password.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Missing details", message: msg });
      return;
    }
    if (password.length < 8) {
      const msg = "Use at least 8 characters for your password.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Password too short", message: msg });
      return;
    }
    if (password !== confirm) {
      const msg = "The two passwords do not match.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Passwords do not match", message: msg });
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await activate({ email, inviteCode, password, tenantSlug });
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "Activation failed.";
      setError(msg);
      notifications.notify({ tone: "error", title: "Activation failed", message: msg });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <View style={styles.body}>
          <View style={styles.brand}>
            <Text style={styles.title}>Activate your account</Text>
            <Text style={styles.subtitle}>
              HR has already created your employee record. Use the invite code they gave you and
              choose a password only you know.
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
              label="Invite code"
              value={inviteCode}
              onChangeText={setInviteCode}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="ABCD-EFGH"
              hint="The one-time code from HR. It expires after seven days."
            />
            <Field
              label="New password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              placeholder="At least 8 characters"
            />
            <Field
              label="Confirm password"
              value={confirm}
              onChangeText={setConfirm}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              placeholder="Repeat your password"
            />
            <Field
              label="Organisation"
              value={tenantSlug}
              onChangeText={setTenantSlug}
              autoCapitalize="none"
              placeholder="demo"
              hint="Only needed if your email exists in more than one organisation."
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <PrimaryButton
              label={busy ? "Activating…" : "Activate and sign in"}
              onPress={onSubmit}
              busy={busy}
            />
            <GhostButton label="Back to sign in" onPress={() => router.back()} />
          </Card>

          <Text style={styles.footnote}>
            Next you will enrol your face and this phone's key. Those never leave the device until
            they are sealed into a punch.
          </Text>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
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
    title: { color: colors.text, fontSize: 24, fontWeight: "700", letterSpacing: -0.4 },
    subtitle: { color: colors.muted, fontSize: 14, textAlign: "center", lineHeight: 20 },
    card: { gap: spacing.md },
    error: { color: colors.danger, fontSize: 13 },
    footnote: { color: colors.faint, fontSize: 11, textAlign: "center", lineHeight: 16 },
  });
