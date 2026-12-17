import {
  countWorkingDays,
  type LeaveApplyRequest,
  type LeaveBalanceView,
  type LeaveRequestView,
  type LeaveType,
  type LeaveTypeView,
  ProtectedAction,
} from "@rfapp/shared";
import * as Crypto from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { DatePickerField } from "@/components/date-time-picker";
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
const TEAM_READER_ROLES = new Set([
  "manager",
  "hr_exec",
  "hr_admin",
  "regional_director",
  "super_admin",
  "auditor",
]);

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function statusTone(status: string): "accent" | "info" | "warn" | "danger" | "neutral" {
  if (status === "approved") return "accent";
  if (status === "pending") return "warn";
  if (status === "rejected") return "danger";
  if (status === "cancelled") return "neutral";
  return "info";
}

function formatRange(request: LeaveRequestView): string {
  if (request.fromDate === request.toDate) {
    return `${request.fromDate}${request.halfDay ? " · half day" : ""}`;
  }
  return `${request.fromDate} → ${request.toDate}`;
}

export default function LeaveScreen() {
  const auth = useAuth();
  const notifications = useNotifications();
  const { colors, styles } = useThemedStyles(createStyles);
  const roles = auth.me?.roles ?? [];
  const isEmployee = hasSelfServiceAccess(auth.me);
  const canApprove = roles.some((role) => APPROVER_ROLES.has(role));
  const canSeeTeam = roles.some((role) => TEAM_READER_ROLES.has(role));

  const [types, setTypes] = useState<LeaveTypeView[]>([]);
  const [balances, setBalances] = useState<LeaveBalanceView[]>([]);
  const [mine, setMine] = useState<LeaveRequestView[]>([]);
  const [pending, setPending] = useState<LeaveRequestView[]>([]);

  const [typeCode, setTypeCode] = useState<LeaveType>("casual");
  const [fromDate, setFromDate] = useState(today());
  const [toDate, setToDate] = useState(today());
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [stage, setStage] = useState<StepUpStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const token = await auth.getAccessToken();
      if (isEmployee) {
        const [nextTypes, nextBalances, nextMine] = await Promise.all([
          api.leaveTypes(token),
          api.leaveBalances(token),
          api.myLeave(token),
        ]);
        setTypes(nextTypes);
        setBalances(nextBalances);
        setMine(nextMine);
      } else {
        setTypes([]);
        setBalances([]);
        setMine([]);
      }
      if (canSeeTeam) {
        const nextPending = await api.pendingLeave(token).catch(() => [] as LeaveRequestView[]);
        setPending(nextPending);
      } else {
        setPending([]);
      }
      setError(null);
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "Could not load leave data.";
      setError(msg);
      notifications.notify({ tone: "error", title: "Could not load leave", message: msg });
    } finally {
      setLoading(false);
    }
  }, [auth, canSeeTeam, isEmployee, notifications]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Preview only: the server charges working days minus the tenant holiday
  // calendar, so the final count can be lower than this estimate.
  const days = countWorkingDays(fromDate, toDate, {}, halfDay);

  async function apply() {
    setError(null);
    setNotice(null);

    if (!isDate(fromDate) || !isDate(toDate)) {
      const msg = "Enter dates as YYYY-MM-DD.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Invalid dates", message: msg });
      return;
    }
    if (toDate < fromDate) {
      const msg = "The end date cannot be before the start date.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Invalid date range", message: msg });
      return;
    }
    if (halfDay && fromDate !== toDate) {
      const msg = "A half day must start and end on the same date.";
      setError(msg);
      notifications.notify({ tone: "warn", title: "Half-day mismatch", message: msg });
      return;
    }
    if (reason.trim().length < 3) {
      const msg = "Add a short reason (at least 3 characters).";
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

    const body: LeaveApplyRequest = {
      type: typeCode,
      fromDate,
      toDate,
      halfDay,
      reason: reason.trim(),
      clientRequestId: Crypto.randomUUID(),
    };

    setBusy("apply");
    try {
      const token = await auth.getAccessToken();
      const created = await runStepUp({
        action: ProtectedAction.LEAVE_APPLY,
        body,
        accessToken: token,
        deviceId: auth.device.deviceId,
        onStage: setStage,
        apply: (actionToken) => api.applyLeave(token, actionToken, body),
      });
      const msg =
        created.status === "approved"
          ? `Leave booked for ${created.days} day(s).`
          : `Request submitted for ${created.days} day(s); waiting for approval.`;
      setNotice(msg);
      notifications.notify({ tone: "success", title: "Leave submitted", message: msg });
      setReason("");
      await load();
    } catch (caught) {
      const classified = presentError(notifications, caught, {
        fallbackTitle: "Leave not saved",
        onRetry: () => void apply(),
      });
      setError(classified.message);
    } finally {
      setStage(null);
      setBusy(null);
    }
  }

  async function cancel(request: LeaveRequestView) {
    if (!auth.device) return;
    setError(null);
    setNotice(null);
    setBusy(`cancel:${request.id}`);
    try {
      const token = await auth.getAccessToken();
      const body = { requestId: request.id, reason: "Cancelled from the app" };
      await runStepUp({
        action: ProtectedAction.LEAVE_CANCEL,
        body,
        accessToken: token,
        deviceId: auth.device.deviceId,
        onStage: setStage,
        apply: (actionToken) => api.cancelLeave(token, actionToken, body),
      });
      setNotice("Request cancelled.");
      notifications.notify({
        tone: "info",
        title: "Leave cancelled",
        message: "Your leave request was cancelled.",
      });
      await load();
    } catch (caught) {
      const classified = presentError(notifications, caught, {
        fallbackTitle: "Could not cancel leave",
      });
      setError(classified.message);
    } finally {
      setStage(null);
      setBusy(null);
    }
  }

  async function decide(request: LeaveRequestView, decision: "approve" | "reject") {
    if (!auth.device) return;
    setError(null);
    setNotice(null);
    setBusy(`decide:${request.id}`);
    try {
      const token = await auth.getAccessToken();
      const body = { requestId: request.id, decision };
      await runStepUp({
        action: ProtectedAction.LEAVE_APPROVE,
        body,
        accessToken: token,
        deviceId: auth.device.deviceId,
        onStage: setStage,
        apply: (actionToken) => api.decideLeave(token, actionToken, body),
      });
      const msg = decision === "approve" ? "Request approved." : "Request rejected.";
      setNotice(msg);
      notifications.notify({
        tone: decision === "approve" ? "success" : "info",
        title: decision === "approve" ? "Leave approved" : "Leave rejected",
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
        <Text style={styles.title}>Leave</Text>
        <Text style={styles.subtitle}>
          Applying is protected by fingerprint, selfie and location — the same three factors as
          punching.
        </Text>
      </View>

      {loading ? <ActivityIndicator color={colors.accent} /> : null}

      {isEmployee ? (
        <Card>
          <SectionTitle hint="this year">Balances</SectionTitle>
          {balances.length === 0 && !loading ? (
            <Text style={styles.muted}>No leave types are configured for your organisation.</Text>
          ) : (
            balances.map((balance) => (
              <View key={balance.leaveTypeId} style={styles.balanceRow}>
                <Text style={styles.balanceName}>{balance.name}</Text>
                <Text style={styles.balanceValue}>
                  {balance.availableDays} / {balance.entitledDays}
                </Text>
              </View>
            ))
          )}
        </Card>
      ) : null}

      {isEmployee ? (
        <Card>
          <SectionTitle hint="AAL2">Apply for leave</SectionTitle>

          <View style={styles.chips}>
            {types.map((type) => {
              const selected = type.code === typeCode;
              return (
                <Pressable
                  key={type.id}
                  onPress={() => setTypeCode(type.code)}
                  disabled={working}
                  style={[styles.chip, selected ? styles.chipSelected : null]}
                >
                  <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>
                    {type.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.dateRow}>
            <DatePickerField
              label="From"
              value={fromDate}
              onChange={(next) => {
                setFromDate(next);
                if (halfDay || toDate < next) setToDate(next);
              }}
              disabled={working}
            />
            <DatePickerField
              label="To"
              value={toDate}
              onChange={setToDate}
              disabled={working || halfDay}
            />
          </View>

          <Pressable
            onPress={() => {
              if (!halfDay) setToDate(fromDate);
              setHalfDay((current) => !current);
            }}
            disabled={working}
            style={styles.checkRow}
          >
            <Text style={styles.checkBox}>{halfDay ? "◼" : "◻"}</Text>
            <Text style={styles.checkLabel}>Half day</Text>
          </Pressable>

          <View style={styles.dateField}>
            <Text style={styles.label}>Reason</Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="e.g. Family event"
              placeholderTextColor={colors.faint}
              style={[styles.input, styles.reasonInput]}
              multiline
              editable={!working}
            />
          </View>

          <View style={styles.summaryRow}>
            <Text style={styles.muted}>Working days (estimate)</Text>
            <Text style={styles.days}>{days} day(s)</Text>
          </View>

          <PrimaryButton
            label={
              busy === "apply" ? (stage ? STEP_UP_LABELS[stage] : "Submitting…") : "Submit request"
            }
            onPress={apply}
            busy={busy === "apply"}
            disabled={working || !auth.device}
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
          <Text style={styles.errorTitle}>Leave not saved</Text>
          <Text style={styles.errorBody}>{error}</Text>
        </Card>
      ) : null}

      {notice ? <Text style={styles.notice}>{notice}</Text> : null}

      {isEmployee ? (
        <Card>
          <SectionTitle hint={`${mine.length}`}>My requests</SectionTitle>
          {mine.length === 0 && !loading ? (
            <EmptyState
              title="No leave requests yet"
              body="Submit a request above and it will appear here with its approval status."
            />
          ) : (
            mine.map((request) => (
              <View key={request.id} style={styles.requestRow}>
                <View style={styles.requestTop}>
                  <Text style={styles.requestType}>{request.typeName}</Text>
                  <Pill label={request.status} tone={statusTone(request.status)} />
                </View>
                <Text style={styles.requestMeta}>
                  {formatRange(request)} · {request.days} day(s)
                </Text>
                <Text style={styles.requestReason}>{request.reason}</Text>
                {request.canCancel ? (
                  <GhostButton
                    label={busy === `cancel:${request.id}` ? "Cancelling…" : "Cancel request"}
                    onPress={() => void cancel(request)}
                    disabled={working}
                    danger
                  />
                ) : null}
              </View>
            ))
          )}
        </Card>
      ) : null}

      {canSeeTeam ? (
        <Card>
          <SectionTitle hint={canApprove ? "actionable" : "read only"}>
            Awaiting decision
          </SectionTitle>
          {pending.length === 0 ? (
            <Text style={styles.muted}>Nothing is waiting for a decision.</Text>
          ) : (
            pending.map((request) => (
              <View key={request.id} style={styles.requestRow}>
                <View style={styles.requestTop}>
                  <Text style={styles.requestType}>
                    {request.employeeName ?? "Employee"} · {request.typeName}
                  </Text>
                  <Pill label={`${request.days}d`} tone="info" />
                </View>
                <Text style={styles.requestMeta}>{formatRange(request)}</Text>
                <Text style={styles.requestReason}>{request.reason}</Text>
                {canApprove && request.canDecide !== false ? (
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
                ) : (
                  <Text style={styles.muted}>
                    Oversight roles can view requests; decisions need the manager or HR role.
                  </Text>
                )}
              </View>
            ))
          )}
          {canApprove ? (
            <Text style={styles.hint}>
              Approving is an AAL2 action: fingerprint, a live selfie and a location record.
            </Text>
          ) : null}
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
    balanceRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 4,
    },
    balanceName: { color: colors.muted, fontSize: 13 },
    balanceValue: { color: colors.text, fontSize: 13, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    chip: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.pill,
      paddingHorizontal: 12,
      paddingVertical: 7,
      backgroundColor: colors.bg,
    },
    chipSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    chipText: { color: colors.muted, fontSize: 12, fontWeight: "600" },
    chipTextSelected: { color: colors.accent },
    dateRow: { flexDirection: "row", gap: spacing.md },
    dateField: { flex: 1, gap: 6 },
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
    checkRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    checkBox: { color: colors.accent, fontSize: 16 },
    checkLabel: { color: colors.muted, fontSize: 13 },
    summaryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    days: { color: colors.text, fontSize: 14, fontWeight: "700" },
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
    requestType: { color: colors.text, fontSize: 14, fontWeight: "600", flex: 1 },
    requestMeta: { color: colors.muted, fontSize: 12 },
    requestReason: { color: colors.faint, fontSize: 12, lineHeight: 17 },
    decisionRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
    decisionButton: { flex: 1 },
  });
