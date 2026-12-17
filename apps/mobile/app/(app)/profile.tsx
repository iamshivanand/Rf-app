import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { presentError, useNotifications } from "@/components/notifications";
import {
  Card,
  Field,
  GhostButton,
  KeyValue,
  Pill,
  PrimaryButton,
  Screen,
  SectionTitle,
} from "@/components/ui";
import { api } from "@/lib/api";
import { hasSelfServiceAccess, useAuth } from "@/lib/auth";
import { API_HOST } from "@/lib/config";
import { radius, spacing, type ThemeColors, useTheme, useThemedStyles } from "@/theme";

export default function ProfileScreen() {
  const auth = useAuth();
  const notifications = useNotifications();
  const { mode, setMode } = useTheme();
  const { styles } = useThemedStyles(createStyles);
  const [busy, setBusy] = useState<null | "repair" | "enrol" | "password">(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const isEmployee = hasSelfServiceAccess(auth.me);

  async function run(kind: "repair" | "enrol") {
    setBusy(kind);
    setNotice(null);
    setError(null);
    try {
      if (kind === "repair") {
        await auth.reRegisterDevice();
        setNotice("Device key re-registered.");
        notifications.notify({
          tone: "success",
          title: "Device re-registered",
          message: "Your new device signing key is bound to this account.",
        });
      } else {
        await auth.enrollFace();
        await auth.refreshMe();
        setNotice("Face template enrolled.");
        notifications.notify({
          tone: "success",
          title: "Face enrolled",
          message: "Your face template is ready for AAL2 punches and leave.",
        });
      }
    } catch (caught) {
      const classified = presentError(notifications, caught, {
        fallbackTitle: kind === "repair" ? "Device repair failed" : "Face enrolment failed",
      });
      setError(classified.message);
    } finally {
      setBusy(null);
    }
  }

  async function onChangePassword() {
    if (!currentPassword || newPassword.length < 8) {
      notifications.notify({
        tone: "warn",
        title: "Check password",
        message: "Enter your current password and a new password of at least 8 characters.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      notifications.notify({
        tone: "warn",
        title: "Passwords do not match",
        message: "Re-enter the new password identically.",
      });
      return;
    }
    setBusy("password");
    setError(null);
    setNotice(null);
    try {
      const token = await auth.getAccessToken();
      await api.changePassword(token, { currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice("Password updated.");
      notifications.notify({
        tone: "success",
        title: "Password updated",
        message: "Your new password is active for both mobile and web.",
      });
    } catch (caught) {
      const classified = presentError(notifications, caught, {
        fallbackTitle: "Password update failed",
      });
      setError(classified.message);
    } finally {
      setBusy(null);
    }
  }

  const roles = auth.me?.roles ?? [];

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={styles.title}>Profile</Text>
        <Text style={styles.subtitle}>Your identity, devices and assurance.</Text>
      </View>

      <Card>
        <SectionTitle>Identity</SectionTitle>
        <KeyValue label="Name" value={auth.me?.employee?.fullName ?? "—"} />
        <KeyValue label="Employee code" value={auth.me?.employee?.employeeCode ?? "—"} />
        <KeyValue label="Email" value={auth.me?.user.email ?? "—"} />
        <View style={styles.roles}>
          {roles.length > 0 ? (
            roles.map((role) => <Pill key={role} label={role.replace("_", " ")} tone="info" />)
          ) : (
            <Pill label="no roles" tone="warn" />
          )}
        </View>
      </Card>

      <Card>
        <SectionTitle hint={mode === "dark" ? "dark" : "light"}>Appearance</SectionTitle>
        <Text style={styles.body}>
          Choose how RFApp looks on this phone. The choice is remembered next time you open the app.
        </Text>
        <View style={styles.themeRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: mode === "dark" }}
            onPress={() => setMode("dark")}
            style={[styles.themeOption, mode === "dark" ? styles.themeOptionActive : null]}
          >
            <Text style={[styles.themeLabel, mode === "dark" ? styles.themeLabelActive : null]}>
              Dark
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: mode === "light" }}
            onPress={() => setMode("light")}
            style={[styles.themeOption, mode === "light" ? styles.themeOptionActive : null]}
          >
            <Text style={[styles.themeLabel, mode === "light" ? styles.themeLabelActive : null]}>
              Light
            </Text>
          </Pressable>
        </View>
      </Card>

      <Card>
        <SectionTitle hint="server-enforced">Assurance</SectionTitle>
        <Text style={styles.body}>
          Routine browsing is AAL1: a fingerprint-gated session on a bound device. Punching and
          leave are AAL2: fingerprint, a live selfie match and a location proof, verified on the
          server and bound to the exact request.
        </Text>
        <KeyValue
          label="Signing key"
          value={auth.signer === "hardware" ? "Android Keystore (hardware)" : "Software (demo)"}
        />
        <KeyValue
          label="Device biometrics"
          value={
            auth.biometrics.available
              ? "enrolled"
              : auth.biometrics.hardware
                ? "not enrolled"
                : "unavailable"
          }
        />
        <KeyValue
          label="Device id"
          value={auth.device?.deviceId.slice(0, 18) ?? "not registered"}
        />
        <KeyValue label="API" value={API_HOST} />
      </Card>

      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Card>
        <SectionTitle>Device</SectionTitle>
        <Text style={styles.body}>
          Re-registering creates a new keypair and binds it to this account. Use it if Android
          invalidated the old key after a biometric change.
        </Text>
        <GhostButton
          label={busy === "repair" ? "Re-registering…" : "Re-register this device"}
          onPress={() => void run("repair")}
          disabled={busy !== null}
        />
        <GhostButton
          label={busy === "enrol" ? "Enrolling…" : "Enrol / replace face template"}
          onPress={() => void run("enrol")}
          disabled={busy !== null}
        />
      </Card>

      {isEmployee ? (
        <Card>
          <SectionTitle>Self-service shortcuts</SectionTitle>
          <GhostButton label="My Payslips &amp; PDFs" onPress={() => router.push("/payslips")} />
          <GhostButton label="Shift Swaps" onPress={() => router.push("/shift-swaps")} />
        </Card>
      ) : null}

      <Card>
        <SectionTitle>Change password</SectionTitle>
        <Field
          label="Current password"
          value={currentPassword}
          onChangeText={setCurrentPassword}
          secureTextEntry
          autoCapitalize="none"
          placeholder="••••••••"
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
          label="Confirm new password"
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secureTextEntry
          autoCapitalize="none"
          placeholder="Repeat new password"
        />
        <PrimaryButton
          label={busy === "password" ? "Updating…" : "Update password"}
          onPress={() => void onChangePassword()}
          busy={busy === "password"}
          disabled={busy !== null}
        />
      </Card>

      <Card>
        <SectionTitle>Session</SectionTitle>
        <PrimaryButton
          label={auth.biometrics.available ? "Lock now" : "Lock now (no biometrics enrolled)"}
          onPress={auth.lock}
          tone="neutral"
          disabled={!auth.biometrics.available}
        />
        <GhostButton label="Sign out" onPress={() => void auth.signOut()} danger />
      </Card>

      <Text style={styles.footnote}>
        RFApp · AAL1 fingerprint session · AAL2 fingerprint + selfie + location
      </Text>
    </Screen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    header: { gap: spacing.xs },
    title: { color: colors.text, fontSize: 24, fontWeight: "700", letterSpacing: -0.4 },
    subtitle: { color: colors.muted, fontSize: 12 },
    body: { color: colors.muted, fontSize: 12, lineHeight: 18 },
    themeRow: { flexDirection: "row", gap: spacing.sm },
    themeOption: {
      flex: 1,
      alignItems: "center",
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.bg,
      paddingVertical: 10,
    },
    themeOptionActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    themeLabel: { color: colors.muted, fontSize: 13, fontWeight: "600" },
    themeLabelActive: { color: colors.accent },
    roles: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    notice: { color: colors.accent, fontSize: 12 },
    error: { color: colors.danger, fontSize: 12 },
    footnote: { color: colors.faint, fontSize: 10, textAlign: "center" },
  });
