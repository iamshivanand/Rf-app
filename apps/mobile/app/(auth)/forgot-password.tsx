import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNotifications } from "@/components/notifications";
import { Card, Field, GhostButton, PrimaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import { DEMO_MODE } from "@/lib/config";
import { spacing, type ThemeColors, useThemedStyles } from "@/theme";

export default function ForgotPasswordScreen() {
  const notifications = useNotifications();
  const { styles } = useThemedStyles(createStyles);

  const [step, setStep] = useState<"request" | "reset">("request");
  const [email, setEmail] = useState("");
  const [tenantSlug, setTenantSlug] = useState(DEMO_MODE ? "demo" : "");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  async function onRequest() {
    if (!email.trim()) {
      notifications.notify({
        tone: "warn",
        title: "Email required",
        message: "Enter your work email.",
      });
      return;
    }
    setBusy(true);
    try {
      await api.forgotPassword({
        email: email.trim(),
        tenantSlug: tenantSlug.trim() || undefined,
      });
      notifications.notify({
        tone: "info",
        title: "Reset code sent",
        message:
          "If an active account matches that email, check your inbox for the 8-character code.",
      });
      setStep("reset");
    } catch (caught) {
      notifications.notify({
        tone: "error",
        title: "Request failed",
        message: caught instanceof Error ? caught.message : "Could not send reset code.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function onReset() {
    if (!code.trim() || newPassword.length < 8) {
      notifications.notify({
        tone: "warn",
        title: "Check fields",
        message: "Enter the reset code and a password of at least 8 characters.",
      });
      return;
    }
    if (newPassword !== confirm) {
      notifications.notify({
        tone: "warn",
        title: "Passwords do not match",
        message: "Re-enter the new password identically.",
      });
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword({
        email: email.trim(),
        code: code.trim(),
        newPassword,
        tenantSlug: tenantSlug.trim() || undefined,
      });
      notifications.notify({
        tone: "success",
        title: "Password updated",
        message: "Sign in with your new password.",
      });
      router.replace("/login");
    } catch (caught) {
      notifications.notify({
        tone: "error",
        title: "Reset failed",
        message: caught instanceof Error ? caught.message : "Invalid or expired reset code.",
      });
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
            <Text style={styles.title}>Reset password</Text>
            <Text style={styles.subtitle}>
              {step === "request"
                ? "Enter your work email to receive a one-time reset code."
                : "Enter the emailed code and choose a new password."}
            </Text>
          </View>

          <Card style={styles.card}>
            <Field
              label="Work email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="you@company.com"
            />
            <Field
              label="Company code"
              value={tenantSlug}
              onChangeText={setTenantSlug}
              autoCapitalize="none"
              placeholder="demo"
            />

            {step === "reset" ? (
              <>
                <Field
                  label="Reset code"
                  value={code}
                  onChangeText={setCode}
                  autoCapitalize="characters"
                  placeholder="ABCD-1234"
                />
                <Field
                  label="New password"
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  placeholder="At least 8 characters"
                />
                <Field
                  label="Confirm password"
                  value={confirm}
                  onChangeText={setConfirm}
                  secureTextEntry
                  autoCapitalize="none"
                  placeholder="Repeat new password"
                />
                <PrimaryButton
                  label={busy ? "Resetting…" : "Reset password"}
                  onPress={onReset}
                  busy={busy}
                />
                <GhostButton label="Request a new code" onPress={() => setStep("request")} />
              </>
            ) : (
              <>
                <PrimaryButton
                  label={busy ? "Sending…" : "Send reset code"}
                  onPress={onRequest}
                  busy={busy}
                />
                <GhostButton label="I already have a code" onPress={() => setStep("reset")} />
              </>
            )}

            <GhostButton label="Back to sign in" onPress={() => router.back()} />
          </Card>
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
    brand: { alignItems: "center", gap: spacing.xs },
    title: { color: colors.text, fontSize: 24, fontWeight: "700" },
    subtitle: { color: colors.muted, fontSize: 13, textAlign: "center", lineHeight: 18 },
    card: { gap: spacing.md },
  });
