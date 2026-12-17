import {
  ProtectedAction,
  type RegularisationDecisionRequest,
  type RegularisationSubmitRequest,
  type RegularisationView,
} from "@rfapp/shared";
import * as Crypto from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from "react-native";
import { DatePickerField, TimePickerField } from "@/components/date-time-picker";
import { presentError, useNotifications } from "@/components/notifications";
import {
  Card,
  EmptyState,
  GhostButton,
  Pill,
  PrimaryButton,
  Screen,
  SectionTitle,
} from "@/components/ui";
import { api } from "@/lib/api";
import { hasSelfServiceAccess, useAuth } from "@/lib/auth";
import { runStepUp, STEP_UP_LABELS, type StepUpStage } from "@/lib/stepup";
import { radius, spacing, type ThemeColors, useThemedStyles } from "@/theme";

const APPROVER_ROLES = new Set(["manager", "hr_exec", "hr_admin", "super_admin"]);

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

function yesterday(): string {
  const date = new Date(Date.now() - 86_400_000);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function isClock(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

function statusTone(status: string): "accent" | "warn" | "danger" | "neutral" {
  if (status === "approved") return "accent";
  if (status === "pending") return "warn";
  if (status === "rejected") return "danger";
  return "neutral";
}

function formatWindow(request: RegularisationView): string {
  if (request.inTime && request.outTime) return `${request.inTime} – ${request.outTime}`;
  return request.inTime ? `IN from ${request.inTime}` : `OUT from ${request.outTime}`;
}

export default function CorrectionsScreen() {
  const auth = useAuth();
  const notifications = useNotifications();
  const { colors, styles } = useThemedStyles(createStyles);
  const roles = auth.me?.roles ?? [];
  const isEmployee = hasSelfServiceAccess(auth.me);
  const canApprove = roles.some((role) => APPROVER_ROLES.has(role));

  const [mine, setMine] = useState<RegularisationView[]>([]);
  const [pending, setPending] = useState<RegularisationView[]>([]);

  const [workDate, setWorkDate] = useState(yesterday());
  const [inTime, setInTime] = useState("09:00");
  const [outTime, setOutTime] = useState("18:00");
  const [reason, setReason] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [stage, setStage] = useState<StepUpStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const token = await auth.getAccessToken();
      const [nextMine, nextPending] = await Promise.all([
        isEmployee ? api.myRegularisations(token, 50) : Promise.resolve([]),
        canApprove ? api.pendingRegularisations(token) : Promise.resolve([]),
      ]);
      setMine(nextMine);
      setPending(nextPending);
      setError(null);
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "Could not load corrections.";
      setError(msg);
      notifications.notify({ tone: "error", title: "Could not load corrections", message: msg });
    } finally {
      setLoading(false);
    }
  }, [auth, canApprove, isEmployee, notifications]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function submit() {
    setError(null);
    setNotice(null);

    if (!isDate(workDate)) {
      const msg = "Enter the date as YYYY-MM-DD.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Invalid date", message: msg });
      return;
    }
    const hasIn = inTime.trim().length > 0;
    const hasOut = outTime.trim().length > 0;
    if (!hasIn && !hasOut) {
      const msg = "Give an in time, an out time, or both.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Time required", message: msg });
      return;
    }
    if (hasIn && !isClock(inTime)) {
      const msg = "The in time must be HH:MM (24-hour), e.g. 09:05.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Invalid in time", message: msg });
      return;
    }
    if (hasOut && !isClock(outTime)) {
      const msg = "The out time must be HH:MM (24-hour), e.g. 18:10.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Invalid out time", message: msg });
      return;
    }
    if (reason.trim().length < 5) {
      const msg = "Explain briefly what happened (at least 5 characters).";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Reason required", message: msg });
      return;
    }
    if (!auth.device) {
      const msg = "This phone is not registered yet. Repair the device binding on the Punch tab.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Device not registered", message: msg });
      return;
    }

    const body: RegularisationSubmitRequest = {
      workDate,
      inTime: hasIn ? inTime.trim() : null,
      outTime: hasOut ? outTime.trim() : null,
      reason: reason.trim(),
      clientRequestId: Crypto.randomUUID(),
    };

    setBusy("submit");
    try {
      const token = await auth.getAccessToken();
      const created = await runStepUp({
        action: ProtectedAction.REGULARISATION_SUBMIT,
        body,
        accessToken: token,
        deviceId: auth.device.deviceId,
        onStage: setStage,
        apply: (actionToken) => api.submitRegularisation(token, actionToken, body),
      });
      const msg = `Correction submitted for ${created.workDate}; waiting for approval.`;
      setNotice(msg);
      notifications.notify({ tone: "success", title: "Correction submitted", message: msg });
      setReason("");
      await load();
    } catch (caught) {
      const classified = presentError(notifications, caught, {
        fallbackTitle: "Correction not submitted",
        onRetry: () => void submit(),
      });
      setError(classified.message);
    } finally {
      setStage(null);
      setBusy(null);
    }
  }

  async function decide(request: RegularisationView, decision: "approve" | "reject") {
    if (!auth.device) return;
    setError(null);
    setNotice(null);
    setBusy(`decide:${request.id}`);
    try {
      const token = await auth.getAccessToken();
      const body: RegularisationDecisionRequest = { requestId: request.id, decision };
      await runStepUp({
        action: ProtectedAction.REGULARISATION_APPROVE,
        body,
        accessToken: token,
        deviceId: auth.device.deviceId,
        onStage: setStage,
        apply: (actionToken) => api.decideRegularisation(token, actionToken, body),
      });
      const msg = decision === "approve" ? "Correction approved." : "Correction rejected.";
      setNotice(msg);
      notifications.notify({
        tone: decision === "approve" ? "success" : "info",
        title: msg,
      });
      await load();
    } catch (caught) {
      const classified = presentError(notifications, caught, {
        fallbackTitle: "Decision not recorded",
      });
      setError(classified.message);
    } finally {
      setStage(null);
      setBusy(null);
    }
  }

  const working = busy !== null;

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={styles.title}>Corrections</Text>
        <Text style={styles.subtitle}>
          Missed a punch? Request a correction for a past day. Approval appends the fixed times to
          your attendance record — history is never edited.
        </Text>
      </View>

      {loading ? <ActivityIndicator color={colors.accent} /> : null}

      {isEmployee ? (
        <Card>
          <SectionTitle hint="AAL2">Request a correction</SectionTitle>

          <View style={styles.row}>
            <DatePickerField
              label="Date"
              value={workDate}
              onChange={setWorkDate}
              disabled={working}
            />
            <TimePickerField
              label="In time"
              value={inTime}
              onChange={setInTime}
              disabled={working}
            />
            <TimePickerField
              label="Out time"
              value={outTime}
              onChange={setOutTime}
              disabled={working}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>What happened</Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="e.g. Phone battery died mid-day"
              placeholderTextColor={colors.faint}
              style={[styles.input, styles.reasonInput]}
              multiline
              editable={!working}
            />
          </View>

          <PrimaryButton
            label={
              busy === "submit"
                ? stage
                  ? STEP_UP_LABELS[stage]
                  : "Submitting…"
                : "Submit correction"
            }
            onPress={submit}
            busy={busy === "submit"}
            disabled={working || !auth.device}
          />
          <Text style={styles.hint}>Leave a time field empty when only one punch is missing.</Text>
        </Card>
      ) : !canApprove ? (
        <Card>
          <EmptyState
            title="Oversight account"
            body="This role does not hold an employee profile or submit attendance corrections."
          />
        </Card>
      ) : null}

      {stage ? (
        <Card>
          <SectionTitle hint="AAL2">Verifying it is really you</SectionTitle>
          <View style={styles.stageRow}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={styles.stageText}>{STEP_UP_LABELS[stage]}</Text>
          </View>
        </Card>
      ) : null}

      {error ? (
        <Card style={styles.errorCard}>
          <Text style={styles.errorTitle}>Not submitted</Text>
          <Text style={styles.errorBody}>{error}</Text>
        </Card>
      ) : null}

      {notice ? <Text style={styles.notice}>{notice}</Text> : null}

      {isEmployee ? (
        <Card>
          <SectionTitle hint={`${mine.length}`}>My corrections</SectionTitle>
          {mine.length === 0 && !loading ? (
            <EmptyState
              title="No corrections yet"
              body="When a punch is missed, request a correction here and your manager or HR will review it."
            />
          ) : (
            mine.map((request) => (
              <View key={request.id} style={styles.requestRow}>
                <View style={styles.requestTop}>
                  <Text style={styles.requestDate}>{request.workDate}</Text>
                  <Pill label={request.status} tone={statusTone(request.status)} />
                </View>
                <Text style={styles.requestMeta}>{formatWindow(request)}</Text>
                <Text style={styles.requestReason}>{request.reason}</Text>
                {request.decisionNote ? (
                  <Text style={styles.requestReason}>Note: {request.decisionNote}</Text>
                ) : null}
              </View>
            ))
          )}
        </Card>
      ) : null}

      {canApprove ? (
        <Card>
          <SectionTitle hint="AAL2">Awaiting your decision</SectionTitle>
          {pending.length === 0 ? (
            <Text style={styles.muted}>Nothing is waiting for a decision.</Text>
          ) : (
            pending.map((request) => (
              <View key={request.id} style={styles.requestRow}>
                <View style={styles.requestTop}>
                  <Text style={styles.requestDate}>
                    {request.employeeName ?? "Employee"} · {request.workDate}
                  </Text>
                </View>
                <Text style={styles.requestMeta}>{formatWindow(request)}</Text>
                <Text style={styles.requestReason}>{request.reason}</Text>
                <View style={styles.decisionRow}>
                  <View style={styles.decisionButton}>
                    <PrimaryButton
                      label="Approve"
                      onPress={() => void decide(request, "approve")}
                      busy={busy === `decide:${request.id}`}
                      disabled={working}
                    />
                  </View>
                  <View style={styles.decisionButton}>
                    <GhostButton
                      label="Reject"
                      onPress={() => void decide(request, "reject")}
                      disabled={working}
                      danger
                    />
                  </View>
                </View>
              </View>
            ))
          )}
          <Text style={styles.hint}>
            Approving appends the corrected IN/OUT events to the tamper-evident attendance chain.
          </Text>
        </Card>
      ) : null}
    </Screen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    header: { gap: spacing.xs },
    title: { color: colors.text, fontSize: 24, fontWeight: "700", letterSpacing: -0.4 },
    subtitle: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    muted: { color: colors.faint, fontSize: 12, lineHeight: 17 },
    hint: { color: colors.faint, fontSize: 11, lineHeight: 16 },
    row: { flexDirection: "row", gap: spacing.sm },
    field: { flex: 1, gap: 6 },
    label: {
      color: colors.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 0.6,
      textTransform: "uppercase",
    },
    input: {
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      color: colors.text,
      fontSize: 15,
    },
    reasonInput: { minHeight: 72, textAlignVertical: "top" },
    stageRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    stageText: { color: colors.text, fontSize: 13, flex: 1 },
    errorCard: { borderColor: colors.errorBorder, backgroundColor: colors.dangerSoft },
    errorTitle: { color: colors.danger, fontSize: 14, fontWeight: "700" },
    errorBody: { color: colors.dangerText, fontSize: 13, lineHeight: 18 },
    notice: { color: colors.accent, fontSize: 13 },
    requestRow: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: spacing.md,
      gap: 6,
    },
    requestTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    requestDate: { color: colors.text, fontSize: 14, fontWeight: "600", flex: 1 },
    requestMeta: { color: colors.muted, fontSize: 12 },
    requestReason: { color: colors.faint, fontSize: 12, lineHeight: 17 },
    decisionRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
    decisionButton: { flex: 1 },
  });
