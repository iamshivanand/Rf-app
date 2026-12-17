import {
  haversineMeters,
  ProtectedAction,
  type PunchRequest,
  type PunchResponse,
} from "@rfapp/shared";
import * as Crypto from "expo-crypto";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { presentError, useNotifications } from "@/components/notifications";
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
import { ApiError, type AttendanceEvent, api } from "@/lib/api";
import { hasSelfServiceAccess, useAuth } from "@/lib/auth";
import { DEMO_MODE } from "@/lib/config";
import { type PremisesProbeResult, probeLocationForBanner } from "@/lib/location";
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

function nextPunchType(events: AttendanceEvent[]): "IN" | "OUT" | "BREAK_END" {
  const latest = events[0];
  if (!latest) return "IN";
  if (latest.eventType === "BREAK_START") return "BREAK_END";
  return latest.eventType === "IN" || latest.eventType === "BREAK_END" ? "OUT" : "IN";
}

function punchLabel(type: PunchRequest["type"]): string {
  switch (type) {
    case "IN":
      return "Punch in";
    case "OUT":
      return "Punch out";
    case "BREAK_START":
      return "Start break";
    case "BREAK_END":
      return "End break";
  }
}

export default function PunchScreen() {
  const auth = useAuth();
  const notifications = useNotifications();
  const { colors, styles } = useThemedStyles(createStyles);
  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [stage, setStage] = useState<StepUpStage | null>(null);
  const stageRef = useRef<StepUpStage | null>(null);
  const [result, setResult] = useState<PunchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repairing, setRepairing] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [premisesProbe, setPremisesProbe] = useState<PremisesProbeResult | null>(null);
  const [checkingPremises, setCheckingPremises] = useState(false);

  const isEmployee = hasSelfServiceAccess(auth.me);

  const checkPremises = useCallback(
    async (requestPermission = false) => {
      if (!isEmployee || !auth.me?.site) return;
      setCheckingPremises(true);
      try {
        const next = await probeLocationForBanner({ requestPermission });
        setPremisesProbe(next);
      } finally {
        setCheckingPremises(false);
      }
    },
    [auth.me?.site, isEmployee],
  );

  const loadHistory = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!isEmployee) {
        setEvents([]);
        setLoading(false);
        return;
      }
      try {
        const token = await auth.getAccessToken();
        const list = await api.attendanceHistory(token, 10);
        setEvents(list);
      } catch (caught) {
        if (options?.silent) throw caught;
        const message = caught instanceof Error ? caught.message : "Could not load attendance.";
        setError(message);
        notifications.notify({
          tone: "error",
          title: "Could not load attendance",
          message: "Check your connection and pull to refresh.",
        });
      } finally {
        setLoading(false);
      }
    },
    [auth, isEmployee, notifications],
  );

  useFocusEffect(
    useCallback(() => {
      // Do not fire a competing history fetch when face-check modal closes mid-step-up.
      if (stageRef.current !== null) return;
      void loadHistory();
      void checkPremises(false);
    }, [checkPremises, loadHistory]),
  );

  const todayKey = new Date().toDateString();
  const todayEvents = events.filter(
    (event) => new Date(event.occurredAt).toDateString() === todayKey,
  );
  const punchType = nextPunchType(todayEvents);
  const latest = todayEvents[0];
  const lastEvent = events[0];

  async function onPunch(requestedType: PunchRequest["type"] = punchType) {
    setError(null);
    setResult(null);

    if (!auth.device) {
      const msg = "This phone is not registered yet. Repair the device binding below.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Device not registered", message: msg });
      return;
    }

    let currentStage = "challenge" as StepUpStage;
    stageRef.current = currentStage;
    setStage(currentStage);

    let activeToken = "";
    const body: PunchRequest = {
      type: requestedType,
      clientEventId: Crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
    };

    try {
      activeToken = await auth.getAccessToken();
      const response = await runStepUp({
        action: ProtectedAction.ATTENDANCE_PUNCH,
        body,
        accessToken: activeToken,
        deviceId: auth.device.deviceId,
        onStage: (next) => {
          currentStage = next;
          stageRef.current = next;
          setStage(next);
        },
        apply: (actionToken) => api.punch(activeToken, actionToken, body),
      });

      setResult(response);
      notifications.notify({
        tone: "success",
        title: `${punchLabel(requestedType)} recorded`,
        message: `Saved at ${formatTime(response.recordedAt)} · hash-chained.`,
      });

      try {
        await loadHistory({ silent: true });
      } catch {
        notifications.notify({
          tone: "warn",
          title: "Punch saved",
          message: "Could not refresh the latest list right now — reopen History to verify.",
        });
      }
    } catch (caught) {
      // If the connection dropped right as the server processed the punch,
      // reconcile against /attendance/me before telling the user it failed.
      if (
        (stageRef.current as StepUpStage | null) === "applying" &&
        caught instanceof ApiError &&
        caught.status === 0 &&
        activeToken
      ) {
        await new Promise<void>((resolve) => setTimeout(resolve, 800));
        try {
          const recent = await api.attendanceHistory(activeToken, 5);
          const targetMs = Date.parse(body.occurredAt);
          const matched = recent.find(
            (ev) =>
              ev.eventType === requestedType &&
              Math.abs(Date.parse(ev.occurredAt) - targetMs) <= 30_000,
          );
          if (matched) {
            setEvents(recent);
            setResult({
              eventId: matched.id,
              recordedAt: matched.recordedAt,
              hash: matched.hash,
              offlineVerified: matched.offlineVerified,
            });
            notifications.notify({
              tone: "success",
              title: `${punchLabel(requestedType)} recorded`,
              message: "Connection flickered, but we confirmed your punch was saved on the server.",
            });
            return;
          }
        } catch {
          // Fall through to standard error presentation if reconciliation cannot reach API.
        }
      }

      const classified = presentError(notifications, caught, {
        stage: currentStage,
        fallbackTitle: "Punch not recorded",
        onRecheckGps: () => void checkPremises(true),
        onRetry: () => void onPunch(requestedType),
        onEnrollFace: () => void onEnrollFace(),
      });
      setError(classified.message);
    } finally {
      stageRef.current = null;
      setStage(null);
    }
  }

  async function onEnrollFace() {
    setEnrolling(true);
    setError(null);
    try {
      await auth.enrollFace();
      await auth.refreshMe();
      notifications.notify({
        tone: "success",
        title: "Face enrolled",
        message: "You can now punch in/out and submit leave.",
      });
    } catch (caught) {
      const classified = presentError(notifications, caught, {
        fallbackTitle: "Face enrolment failed",
        onRetry: () => void onEnrollFace(),
      });
      setError(classified.message);
    } finally {
      setEnrolling(false);
    }
  }

  async function onRepair() {
    setRepairing(true);
    setError(null);
    try {
      await auth.reRegisterDevice();
      notifications.notify({
        tone: "success",
        title: "Device repaired",
        message: "This phone's signing key is now bound to your account.",
      });
    } catch (caught) {
      const classified = presentError(notifications, caught, {
        fallbackTitle: "Could not repair device",
        onRetry: () => void onRepair(),
      });
      setError(classified.message);
    } finally {
      setRepairing(false);
    }
  }

  const busy = stage !== null;
  const currentStageIndex = stage ? STAGE_ORDER.indexOf(stage) : -1;
  const assignedSite = auth.me?.site ?? null;
  const liveDistance =
    assignedSite && premisesProbe?.status === "ok"
      ? Math.round(
          haversineMeters(premisesProbe.lat, premisesProbe.lng, assignedSite.lat, assignedSite.lng),
        )
      : null;
  const liveInside =
    assignedSite && premisesProbe?.status === "ok" && liveDistance !== null
      ? liveDistance <= assignedSite.radiusMeters && premisesProbe.accuracyMeters <= 50
      : null;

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

      {!isEmployee ? (
        <Card>
          <SectionTitle hint="read only">Oversight account</SectionTitle>
          <Text style={styles.subtitle}>
            This role does not hold an employee profile or punch in and out. Use Leave to inspect
            team requests or Profile to check your session.
          </Text>
        </Card>
      ) : (
        <>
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
                Punching and applying for leave need an enrolled face (AAL2). Enrol once on this
                phone, then retry.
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

            {assignedSite ? (
              <View
                style={[
                  styles.premisesBox,
                  liveInside === true
                    ? styles.premisesInside
                    : liveInside === false || premisesProbe?.status === "services_off"
                      ? styles.premisesOutside
                      : styles.premisesNeutral,
                ]}
              >
                <View style={styles.premisesRow}>
                  <View style={styles.premisesCopy}>
                    <Text
                      style={[
                        styles.premisesTitle,
                        liveInside === true
                          ? { color: colors.accent }
                          : liveInside === false
                            ? { color: colors.danger }
                            : { color: colors.warn },
                      ]}
                    >
                      {checkingPremises
                        ? `Checking ${assignedSite.name} GPS…`
                        : premisesProbe?.status === "ok" && liveDistance !== null
                          ? premisesProbe.accuracyMeters > 50
                            ? `Weak GPS signal (±${Math.round(premisesProbe.accuracyMeters)} m)`
                            : liveDistance <= assignedSite.radiusMeters
                              ? `Inside ${assignedSite.name} premises`
                              : `Outside ${assignedSite.name} premises`
                          : premisesProbe?.status === "services_off"
                            ? "Location services turned off"
                            : premisesProbe?.status === "permission_needed"
                              ? "Location permission needed"
                              : `Checking ${assignedSite.name} location`}
                    </Text>
                    <Text style={styles.premisesBody}>
                      {premisesProbe?.status === "ok" && liveDistance !== null
                        ? premisesProbe.accuracyMeters > 50
                          ? `Accuracy must be ≤ 50 m. Move near a window or open area.`
                          : liveDistance <= assignedSite.radiusMeters
                            ? `~${liveDistance} m from office (allowed within ${assignedSite.radiusMeters} m).`
                            : `You are ~${liveDistance} m away — must be within ${assignedSite.radiusMeters} m to punch.`
                        : premisesProbe?.status === "services_off"
                          ? "Enable phone GPS / Location to punch in or out."
                          : premisesProbe?.status === "permission_needed"
                            ? "Tap Check GPS to allow location access."
                            : `Assigned site: ${assignedSite.name} (${assignedSite.radiusMeters} m radius).`}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => void checkPremises(true)}
                    disabled={checkingPremises || busy}
                    style={styles.recheckBtn}
                  >
                    <Text style={styles.recheckText}>{checkingPremises ? "…" : "Recheck GPS"}</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {loading ? (
              <ActivityIndicator color={colors.accent} />
            ) : (
              <View style={{ gap: 8 }}>
                <PrimaryButton
                  label={
                    busy ? (stage ? STEP_UP_LABELS[stage] : "Working…") : punchLabel(punchType)
                  }
                  onPress={() => void onPunch(punchType)}
                  busy={busy}
                  disabled={!auth.device}
                />
                {!busy && (latest?.eventType === "IN" || latest?.eventType === "BREAK_END") ? (
                  <GhostButton
                    label="Start break"
                    onPress={() => void onPunch("BREAK_START")}
                    disabled={!auth.device}
                  />
                ) : null}
                {!busy && latest?.eventType === "BREAK_START" ? (
                  <GhostButton
                    label="Punch out"
                    onPress={() => void onPunch("OUT")}
                    disabled={!auth.device}
                  />
                ) : null}
              </View>
            )}
          </Card>

          <Card>
            <SectionTitle>Quick access</SectionTitle>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <GhostButton label="Payslips & PDFs" onPress={() => router.push("/payslips")} />
              </View>
              <View style={{ flex: 1 }}>
                <GhostButton label="Shift swaps" onPress={() => router.push("/shift-swaps")} />
              </View>
            </View>
          </Card>
        </>
      )}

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
    premisesBox: {
      borderRadius: radius.md,
      borderWidth: 1.5,
      padding: spacing.md,
    },
    premisesInside: {
      borderColor: colors.successBorder,
      backgroundColor: colors.successSoft,
    },
    premisesOutside: {
      borderColor: colors.danger,
      backgroundColor: colors.dangerSoft,
    },
    premisesNeutral: {
      borderColor: colors.warnBorder,
      backgroundColor: colors.warnSoft,
    },
    premisesRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.sm,
    },
    premisesCopy: { flex: 1, gap: 2 },
    premisesTitle: { fontSize: 13, fontWeight: "700" },
    premisesBody: { color: colors.text, fontSize: 12, lineHeight: 16 },
    recheckBtn: {
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      borderRadius: radius.sm,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    recheckText: { color: colors.text, fontSize: 11, fontWeight: "700" },
  });
