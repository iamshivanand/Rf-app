import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  Card,
  GhostButton,
  KeyValue,
  Pill,
  PrimaryButton,
  Screen,
  SectionTitle,
} from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { API_HOST } from "@/lib/config";
import { radius, spacing, type ThemeColors, useTheme, useThemedStyles } from "@/theme";

export default function ProfileScreen() {
  const auth = useAuth();
  const { mode, setMode } = useTheme();
  const { styles } = useThemedStyles(createStyles);
  const [busy, setBusy] = useState<null | "repair" | "enrol">(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: "repair" | "enrol") {
    setBusy(kind);
    setNotice(null);
    setError(null);
    try {
      if (kind === "repair") {
        await auth.reRegisterDevice();
        setNotice("Device key re-registered.");
      } else {
        await auth.enrollFace();
        setNotice("Face template enrolled.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not work.");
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

      <Card>
        <SectionTitle>Session</SectionTitle>
        <PrimaryButton label="Lock now" onPress={auth.lock} tone="neutral" />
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
