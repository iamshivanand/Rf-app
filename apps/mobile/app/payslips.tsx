import type { MyPayslipSummary } from "@rfapp/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Linking, StyleSheet, Text, View } from "react-native";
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
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { API_BASE } from "@/lib/config";
import { spacing, type ThemeColors, useThemedStyles } from "@/theme";

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

export default function PayslipsScreen() {
  const { styles, colors } = useThemedStyles(createStyles);
  const auth = useAuth();
  const notifications = useNotifications();
  const [payslips, setPayslips] = useState<MyPayslipSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = await auth.getAccessToken();
      const rows = await api.myPayslips(token);
      setPayslips(rows);
    } catch (caught) {
      presentError(notifications, caught, { fallbackTitle: "Could not load payslips" });
    } finally {
      setLoading(false);
    }
  }, [auth, notifications]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function onDownload(periodId: string) {
    setDownloadingId(periodId);
    try {
      const token = await auth.getAccessToken();
      const res = await api.payslipDownloadLink(token, periodId);
      const url = `${API_BASE}/payroll/payslip-download/${res.token}`;
      await Linking.openURL(url);
    } catch (caught) {
      presentError(notifications, caught, { fallbackTitle: "Could not open payslip PDF" });
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <Screen>
      <View style={styles.headerRow}>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>Payslips & PDFs</Text>
          <Text style={styles.subtitle}>Locked payroll periods with downloadable PDFs.</Text>
        </View>
        <GhostButton label="Back" onPress={() => router.back()} />
      </View>

      {loading ? (
        <Card>
          <ActivityIndicator color={colors.accent} />
        </Card>
      ) : payslips.length === 0 ? (
        <EmptyState
          title="No payslips yet"
          body="Payslips appear here once HR locks a payroll period."
        />
      ) : (
        payslips.map((item) => (
          <Card key={item.periodId}>
            <View style={styles.cardHeader}>
              <SectionTitle>{item.month}</SectionTitle>
              <Pill label={formatInr(item.netPay)} tone="accent" />
            </View>
            <KeyValue label="Period" value={`${item.periodStart} → ${item.periodEnd}`} />
            <KeyValue
              label="Payable / LOP days"
              value={`${item.payableDays} paid · ${item.lopDays} LOP`}
            />
            <KeyValue label="Gross earnings" value={formatInr(item.grossEarnings)} />
            {item.overtimePay > 0 ? (
              <KeyValue
                label="Overtime pay"
                value={`${formatInr(item.overtimePay)} (${item.overtimeMinutes}m)`}
              />
            ) : null}
            <KeyValue label="Total deductions" value={formatInr(item.totalDeductions)} />
            <KeyValue label="Net pay" value={formatInr(item.netPay)} />
            <PrimaryButton
              label={downloadingId === item.periodId ? "Preparing PDF…" : "Download PDF"}
              onPress={() => void onDownload(item.periodId)}
              busy={downloadingId === item.periodId}
            />
          </Card>
        ))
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
    cardHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.sm,
    },
  });
