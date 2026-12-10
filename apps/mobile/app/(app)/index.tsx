import { ProtectedAction, type PunchRequest, type PunchResponse } from "@rfapp/shared";
import * as Crypto from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import {
  Card,
  EmptyState,
  GhostButton,
  KeyValue,
  Pill,
  PrimaryButton,
  Screen,
  SectionTitle,
} from "@/components/ui";
import { type AttendanceEvent, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { DEMO_MODE } from "@/lib/config";
import { runStepUp, STEP_UP_LABELS, type StepUpStage } from "@/lib/stepup";
import { radius, spacing, type ThemeColors, useThemedStyles } from "@/theme";

const STAGE_ORDER: StepUpStage[] = [
  "challenge",
  "location",
  "face",
  "signing",
  "verifying",
  "applying",
];

function formatTime(value: string): string {
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function nextPunchType(events: AttendanceEvent[]): "IN" | "OUT" {
  const latest = events[0];
  if (!latest) return "IN";
  return latest.eventType === "IN" || latest.eventType === "BREAK_END" ? "OUT" : "IN";
}

export default function PunchScreen() {
  const auth = useAuth();
  const { colors, styles } = useThemedStyles(createStyles);
  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [stage, setStage] = useState<StepUpStage | null>(null);
  const [result, setResult] = useState<PunchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repairing, setRepairing] = useState(false);
  const [enrolling, setEnrolling] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const token = await auth.getAccessToken();
      const list = await api.attendanceHistory(token, 10);
      setEvents(list);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load attendance.");
    } finally {
      setLoading(false);
    }
  }, [auth]);

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
    }, [loadHistory]),
  );

  const todayKey = new Date().toDateString();
  const todayEvents = events.filter(
    (event) => new Date(event.occurredAt).toDateString() === todayKey,
  );
  const punchType = nextPunchType(todayEvents);
  const latest = todayEvents[0];
  const lastEvent = events[0];

  async function onPunch() {
    setError(null);
    setResult(null);

    if (!auth.device) {
      setError("This phone is not registered yet. Repair the device binding below.");
      return;
    }

    let currentStage: StepUpStage = "challenge";
    setStage(currentStage);
    try {
      const token = await auth.getAccessToken();
      const body: PunchRequest = {
        type: punchType,
        clientEventId: Crypto.randomUUID(),
        occurredAt: new Date().toISOString(),
      };

      const response = await runStepUp({
        action: ProtectedAction.ATTENDANCE_PUNCH,
        body,
        accessToken: token,
        deviceId: auth.device.deviceId,
        onStage: (next) => {
          currentStage = next;
          setStage(next);
        },
        apply: (actionToken) => api.punch(token, actionToken, body),
      });

      setResult(response);
      await loadHistory();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Punch failed.";
      setError(`${message} (while: ${STEP_UP_LABELS[currentStage]})`);
    } finally {
      setStage(null);
    }
  }

  async function onEnrollFace() {
    setEnrolling(true);
    setError(null);
    try {
      await auth.enrollFace();
      await auth.refreshMe();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not enrol the face.");
    } finally {
      setEnrolling(false);
    }
  }

  async function onRepair() {
    setRepairing(true);
    setError(null);
    try {
      await auth.reRegisterDevice();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not repair the device.");
    } finally {
      setRepairing(false);
    }
  }

  const busy = stage !== null;
  const currentStageIndex = stage ? STAGE_ORDER.indexOf(stage) : -1;

  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.greeting}>{greeting()}</Text>
          <Text style={styles.name}>
            {auth.me?.employee?.fullName ?? auth.me?.user.email ?? "—"}
          </Text>
          <Text style={styles.subtitle}>
            {auth.me?.employee?.employeeCode ?? "—"} · {new Date().toDateString()}
          </Text>
        </View>
        <Pill
          label={auth.signer === "hardware" ? "Hardware key" : "Demo key"}
          tone={auth.signer === "hardware" ? "accent" : "warn"}
        />
      </View>

      {auth.deviceError ? (
        <Card style={styles.warnCard}>
          <Text style={styles.warnTitle}>Device binding needs attention</Text>
          <Text style={styles.warnBody}>{auth.deviceError}</Text>
          <GhostButton
            label={repairing ? "Repairing…" : "Repair device"}
            onPress={onRepair}
            disabled={repairing}
          />
        </Card>
      ) : null}

      {auth.me && !auth.me.faceEnrolled ? (
        <Card style={styles.warnCard}>
          <Text style={styles.warnTitle}>Face not enrolled</Text>
          <Text style={styles.warnBody}>
            Punching and applying for leave need an enrolled face (AAL2). Enrol once on this phone,
            then retry.
          </Text>
          <GhostButton
            label={enrolling ? "Enrolling…" : "Enrol face now"}
            onPress={onEnrollFace}
            disabled={enrolling}
          />
        </Card>
      ) : null}

      <Card style={styles.statusCard}>
        <View style={styles.statusHeader}>
          <Text style={styles.statusLabel}>Today</Text>
          {latest ? (
            <Pill
              label={latest.eventType.replace("_", " ")}
              tone={latest.eventType === "IN" ? "accent" : "info"}
            />
          ) : (
            <Pill label="Not punched" />
          )}
        </View>

        <Text style={styles.statusValue}>{latest ? formatTime(latest.occurredAt) : "—"}</Text>
        <Text style={styles.statusHint}>
          {latest
            ? latest.inGeofence
              ? "Recorded inside a registered site."
              : "Recorded outside the geofence — review required."
            : lastEvent
              ? `No punch today. Last event: ${lastEvent.eventType.replace("_", " ").toLowerCase()} on ${new Date(lastEvent.occurredAt).toLocaleDateString()}.`
              : "Punch in from here. You must be at a registered site."}
        </Text>

        {loading ? (
          <ActivityIndicator color={colors.accent} />
        ) : (
          <PrimaryButton
            label={
              busy
                ? stage
                  ? STEP_UP_LABELS[stage]
                  : "Working…"
                : `Punch ${punchType.toLowerCase()}`
            }
            onPress={onPunch}
            busy={busy}
            disabled={!auth.device}
          />
        )}
      </Card>

      {busy ? (
        <Card>
          <SectionTitle hint="AAL2">Verifying it is really you</SectionTitle>
          {STAGE_ORDER.map((item, index) => {
            const done = index < currentStageIndex;
            const active = index === currentStageIndex;
            return (
              <View key={item} style={styles.stageRow}>
                <Text
                  style={[
                    styles.stageDot,
                    done ? styles.stageDone : active ? styles.stageActive : null,
                  ]}
                >
                  {done ? "✓" : active ? "●" : "○"}
                </Text>
                <Text
                  style={[
                    styles.stageText,
                    done ? styles.stageTextDone : active ? styles.stageTextActive : null,
                  ]}
                >
                  {STEP_UP_LABELS[item]}
                </Text>
                {active ? <ActivityIndicator size="small" color={colors.accent} /> : null}
              </View>
            );
          })}
        </Card>
      ) : null}

      {error ? (
        <Card style={styles.errorCard}>
          <Text style={styles.errorTitle}>Punch not recorded</Text>
          <Text style={styles.errorBody}>{error}</Text>
        </Card>
      ) : null}

      {result ? (
        <Card style={styles.successCard}>
          <View style={styles.successHeader}>
            <Text style={styles.successTitle}>Punch recorded</Text>
            <Pill label="hash-chained" tone="accent" />
          </View>
          <KeyValue label="Event" value={result.eventId.slice(0, 18)} />
          <KeyValue label="Recorded" value={formatTime(result.recordedAt)} />
          <KeyValue label="Hash" value={result.hash.slice(0, 24)} />
          <Text style={styles.successHint}>
            The event is append-only. Corrections are added as new events, never edits.
          </Text>
        </Card>
      ) : null}

      {DEMO_MODE && auth.signer === "software" ? (
        <Card style={styles.demoCard}>
          <Text style={styles.demoTitle}>Demo signing key</Text>
          <Text style={styles.demoBody}>
            This build signs with a software key so it runs in Expo Go. A production build uses the
            Android Keystore, where the private key never leaves secure hardware and every signature
            needs a fresh fingerprint.
          </Text>
        </Card>
      ) : null}

      <Card>
        <SectionTitle>How a punch is verified</SectionTitle>
        <Text style={styles.explain}>
          1. Your fingerprint unlocks a hardware-backed key on this phone.
        </Text>
        <Text style={styles.explain}>
          2. A live selfie is matched 1:1 against your enrolled face.
        </Text>
        <Text style={styles.explain}>3. Your location is checked against the site geofence.</Text>
        <Text style={styles.explain}>
          4. The server mints a single-use token bound to this exact request, then the event is
          appended to the attendance chain.
        </Text>
      </Card>

      {events.length === 0 && !loading ? (
        <EmptyState
          title="No events yet"
          body="Your first punch will appear here and in the HR portal."
        />
      ) : null}
    </Screen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    header: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    headerCopy: { flex: 1, gap: 2 },
    greeting: { color: colors.muted, fontSize: 13, fontWeight: "600" },
    name: { color: colors.text, fontSize: 24, fontWeight: "700", letterSpacing: -0.4 },
    subtitle: { color: colors.faint, fontSize: 12 },
    statusCard: { gap: spacing.md },
    statusHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    statusLabel: {
      color: colors.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 0.8,
      textTransform: "uppercase",
    },
    statusValue: { color: colors.text, fontSize: 34, fontWeight: "700", letterSpacing: -1 },
    statusHint: { color: colors.faint, fontSize: 12, lineHeight: 17 },
    stageRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    stageDot: { color: colors.faint, fontSize: 13, width: 16, textAlign: "center" },
    stageDone: { color: colors.accent },
    stageActive: { color: colors.accent },
    stageText: { color: colors.faint, fontSize: 13, flex: 1 },
    stageTextDone: { color: colors.muted },
    stageTextActive: { color: colors.text, fontWeight: "600" },
    errorCard: { borderColor: colors.errorBorder, backgroundColor: colors.dangerSoft },
    errorTitle: { color: colors.danger, fontSize: 14, fontWeight: "700" },
    errorBody: { color: colors.dangerText, fontSize: 13, lineHeight: 18 },
    successCard: { borderColor: colors.successBorder, backgroundColor: colors.successSoft },
    successHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    successTitle: { color: colors.accent, fontSize: 15, fontWeight: "700" },
    successHint: { color: colors.successText, fontSize: 11, lineHeight: 16 },
    warnCard: { borderColor: colors.warnBorder, backgroundColor: colors.warnSoft },
    warnTitle: { color: colors.warn, fontSize: 14, fontWeight: "700" },
    warnBody: { color: colors.warnText, fontSize: 12, lineHeight: 17 },
    demoCard: { borderColor: colors.warnBorder, backgroundColor: colors.warnSoft },
    demoTitle: { color: colors.warn, fontSize: 13, fontWeight: "700" },
    demoBody: { color: colors.warnText, fontSize: 11, lineHeight: 16 },
    explain: { color: colors.muted, fontSize: 12, lineHeight: 18 },
    badge: { borderRadius: radius.sm },
  });
