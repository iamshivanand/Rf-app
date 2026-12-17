import type { ShiftSwapView } from "@rfapp/shared";
import * as Crypto from "expo-crypto";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { DatePickerField } from "@/components/date-time-picker";
import { presentError, useNotifications } from "@/components/notifications";
import {
  Card,
  EmptyState,
  Field,
  GhostButton,
  KeyValue,
  Pill,
  PrimaryButton,
  Screen,
  SectionTitle,
} from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { radius, spacing, type ThemeColors, useThemedStyles } from "@/theme";

type Colleague = { id: string; fullName: string; employeeCode: string };

const MANAGER_ROLES = new Set([
  "SUPER_ADMIN",
  "HR_ADMIN",
  "PAYROLL_ADMIN",
  "MANAGER",
  "SUPERVISOR",
]);

function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function statusTone(status: string): "neutral" | "accent" | "warn" | "danger" | "info" {
  switch (status) {
    case "APPROVED":
      return "accent";
    case "REJECTED":
    case "DECLINED":
    case "CANCELLED":
      return "danger";
    case "PENDING_TARGET":
    case "PENDING_HR":
      return "warn";
    default:
      return "info";
  }
}

export default function ShiftSwapsScreen() {
  const { styles, colors } = useThemedStyles(createStyles);
  const auth = useAuth();
  const notifications = useNotifications();

  const [colleagues, setColleagues] = useState<Colleague[]>([]);
  const [mine, setMine] = useState<ShiftSwapView[]>([]);
  const [pending, setPending] = useState<ShiftSwapView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [targetEmployeeId, setTargetEmployeeId] = useState("");
  const [requesterDate, setRequesterDate] = useState(isoToday);
  const [targetDate, setTargetDate] = useState(isoToday);
  const [reason, setReason] = useState("");

  const canReview = (auth.me?.roles ?? []).some((role) => MANAGER_ROLES.has(role));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = await auth.getAccessToken();
      const [cols, myRows, pendingRows] = await Promise.all([
        api.shiftSwapColleagues(token),
        api.myShiftSwaps(token, 20),
        canReview ? api.pendingShiftSwaps(token) : Promise.resolve([]),
      ]);
      setColleagues(cols);
      setTargetEmployeeId((prev) => prev || cols[0]?.id || "");
      setMine(myRows);
      setPending(pendingRows);
    } catch (caught) {
      presentError(notifications, caught, { fallbackTitle: "Could not load shift swaps" });
    } finally {
      setLoading(false);
    }
  }, [auth, canReview, notifications]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function onSubmit() {
    if (!targetEmployeeId) {
      notifications.notify({
        tone: "warn",
        title: "Select a colleague",
        message: "Choose a colleague to swap shifts with first.",
      });
      return;
    }
    setSubmitting(true);
    try {
      const token = await auth.getAccessToken();
      await api.submitShiftSwapPortal(token, {
        targetEmployeeId,
        requesterDate,
        targetDate,
        reason: reason.trim() || "Shift swap request",
        clientRequestId: Crypto.randomUUID(),
      });
      setReason("");
      notifications.notify({
        tone: "success",
        title: "Shift swap requested",
        message: "Your colleague will be notified to accept or decline.",
      });
      await load();
    } catch (caught) {
      presentError(notifications, caught, { fallbackTitle: "Could not submit shift swap" });
    } finally {
      setSubmitting(false);
    }
  }

  async function onTargetDecision(requestId: string, decision: "accept" | "decline") {
    setBusyId(requestId);
    try {
      const token = await auth.getAccessToken();
      await api.decideShiftSwapTargetPortal(token, { requestId, decision, note: "" });
      notifications.notify({
        tone: "success",
        title: decision === "accept" ? "Swap accepted" : "Swap declined",
        message:
          decision === "accept"
            ? "Sent to manager / HR for final approval."
            : "The swap request was declined.",
      });
      await load();
    } catch (caught) {
      presentError(notifications, caught, { fallbackTitle: "Could not update swap" });
    } finally {
      setBusyId(null);
    }
  }

  async function onHrDecision(requestId: string, decision: "approve" | "reject") {
    setBusyId(requestId);
    try {
      const token = await auth.getAccessToken();
      await api.decideShiftSwapHrPortal(token, { requestId, decision, note: "" });
      notifications.notify({
        tone: "success",
        title: decision === "approve" ? "Swap approved" : "Swap rejected",
        message: `Shift swap request ${decision}d.`,
      });
      await load();
    } catch (caught) {
      presentError(notifications, caught, { fallbackTitle: "Could not decide swap" });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Screen>
      <View style={styles.headerRow}>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>Shift swaps</Text>
          <Text style={styles.subtitle}>Trade a shift date with a teammate.</Text>
        </View>
        <GhostButton label="Back" onPress={() => router.back()} />
      </View>

      <Card>
        <SectionTitle>Request a swap</SectionTitle>
        <Text style={styles.fieldLabel}>Colleague</Text>
        {colleagues.length === 0 ? (
          <Text style={styles.hint}>No eligible colleagues found.</Text>
        ) : (
          <View style={styles.chipsWrap}>
            {colleagues.map((col) => {
              const active = col.id === targetEmployeeId;
              return (
                <Pressable
                  key={col.id}
                  onPress={() => setTargetEmployeeId(col.id)}
                  style={[styles.chip, active ? styles.chipActive : null]}
                >
                  <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>
                    {col.fullName}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <DatePickerField
          label="Your shift date"
          value={requesterDate}
          onChange={setRequesterDate}
        />
        <DatePickerField
          label="Colleague's shift date"
          value={targetDate}
          onChange={setTargetDate}
        />
        <Field
          label="Reason (optional)"
          value={reason}
          onChangeText={setReason}
          placeholder="Personal commitment or commute"
        />
        <PrimaryButton
          label={submitting ? "Submitting…" : "Send swap request"}
          onPress={() => void onSubmit()}
          busy={submitting}
          disabled={!targetEmployeeId}
        />
      </Card>

      {loading ? (
        <Card>
          <ActivityIndicator color={colors.accent} />
        </Card>
      ) : (
        <>
          {pending.length > 0 ? (
            <Card>
              <SectionTitle hint={`${pending.length}`}>Team approvals</SectionTitle>
              {pending.map((item) => (
                <View key={item.id} style={styles.itemBox}>
                  <View style={styles.itemHeader}>
                    <Text style={styles.itemTitle}>
                      {item.requesterName} ↔ {item.targetName}
                    </Text>
                    <Pill label={item.status} tone={statusTone(item.status)} />
                  </View>
                  <KeyValue label="Dates" value={`${item.requesterDate} ↔ ${item.targetDate}`} />
                  {item.reason ? <Text style={styles.hint}>{item.reason}</Text> : null}
                  {item.canDecide ? (
                    <View style={styles.actionsRow}>
                      <View style={{ flex: 1 }}>
                        <PrimaryButton
                          label="Approve"
                          onPress={() => void onHrDecision(item.id, "approve")}
                          busy={busyId === item.id}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <GhostButton
                          label="Reject"
                          onPress={() => void onHrDecision(item.id, "reject")}
                          disabled={busyId === item.id}
                        />
                      </View>
                    </View>
                  ) : null}
                </View>
              ))}
            </Card>
          ) : null}

          <Card>
            <SectionTitle hint={`${mine.length}`}>Your swap history</SectionTitle>
            {mine.length === 0 ? (
              <EmptyState
                title="No swap requests"
                body="Requests you send or receive from teammates appear here."
              />
            ) : (
              mine.map((item) => (
                <View key={item.id} style={styles.itemBox}>
                  <View style={styles.itemHeader}>
                    <Text style={styles.itemTitle}>
                      {item.requesterName} ↔ {item.targetName}
                    </Text>
                    <Pill label={item.status} tone={statusTone(item.status)} />
                  </View>
                  <KeyValue label="Dates" value={`${item.requesterDate} ↔ ${item.targetDate}`} />
                  {item.reason ? <Text style={styles.hint}>{item.reason}</Text> : null}
                  {item.canAcceptDecline ? (
                    <View style={styles.actionsRow}>
                      <View style={{ flex: 1 }}>
                        <PrimaryButton
                          label="Accept"
                          onPress={() => void onTargetDecision(item.id, "accept")}
                          busy={busyId === item.id}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <GhostButton
                          label="Decline"
                          onPress={() => void onTargetDecision(item.id, "decline")}
                          disabled={busyId === item.id}
                        />
                      </View>
                    </View>
                  ) : null}
                </View>
              ))
            )}
          </Card>
        </>
      )}
    </Screen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    headerCopy: { flex: 1, gap: 2 },
    title: { color: colors.text, fontSize: 22, fontWeight: "700" },
    subtitle: { color: colors.muted, fontSize: 13 },
    fieldLabel: { color: colors.muted, fontSize: 12, fontWeight: "600" },
    hint: { color: colors.muted, fontSize: 12 },
    chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    chipActive: {
      borderColor: colors.accent,
      backgroundColor: colors.bg,
    },
    chipText: { color: colors.text, fontSize: 12, fontWeight: "600" },
    chipTextActive: { color: colors.accent },
    itemBox: {
      gap: 6,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    itemHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.sm,
    },
    itemTitle: { color: colors.text, fontSize: 14, fontWeight: "600", flex: 1 },
    actionsRow: { flexDirection: "row", gap: 8, marginTop: 4 },
  });
