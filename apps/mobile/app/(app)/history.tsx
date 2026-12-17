import { useCallback, useEffect, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNotifications } from "@/components/notifications";
import { EmptyState, Pill } from "@/components/ui";
import { type AttendanceEvent, api } from "@/lib/api";
import { hasSelfServiceAccess, useAuth } from "@/lib/auth";
import { radius, spacing, type ThemeColors, useThemedStyles } from "@/theme";

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString([], {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toneFor(type: string): "accent" | "info" | "warn" | "neutral" {
  if (type === "IN") return "accent";
  if (type === "OUT") return "info";
  if (type.startsWith("BREAK")) return "warn";
  return "neutral";
}

export default function HistoryScreen() {
  const auth = useAuth();
  const notifications = useNotifications();
  const { colors, styles } = useThemedStyles(createStyles);
  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEmployee = hasSelfServiceAccess(auth.me);

  const load = useCallback(async () => {
    if (!isEmployee) {
      setEvents([]);
      setError(null);
      return;
    }
    try {
      const token = await auth.getAccessToken();
      setEvents(await api.attendanceHistory(token, 100));
      setError(null);
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "Could not load history.";
      setError(msg);
      notifications.notify({ tone: "error", title: "Could not load history", message: msg });
    }
  }, [auth, isEmployee, notifications]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <FlatList
        data={events}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.title}>My attendance</Text>
            <Text style={styles.subtitle}>
              Append-only events. Each one commits to the one before it, so edits are detectable.
            </Text>
            {error ? <Text style={styles.error}>{error}</Text> : null}
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            title={isEmployee ? "No events yet" : "Oversight account"}
            body={
              isEmployee
                ? "Punch in from the Punch tab and your history will build up here."
                : "This role has no personal attendance log."
            }
          />
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View style={styles.rowTop}>
              <Pill label={item.eventType.replace("_", " ")} tone={toneFor(item.eventType)} />
              <Text style={styles.time}>{formatDateTime(item.occurredAt)}</Text>
            </View>
            <View style={styles.rowBottom}>
              <Text style={styles.meta}>
                {item.source === "hr_manual"
                  ? `Manual · ${item.recordedByName ?? "HR"}`
                  : item.inGeofence
                    ? "Inside geofence"
                    : "Outside geofence"}
                {item.offlineVerified ? " · offline verified" : ""}
              </Text>
              <Text style={styles.hash}>{item.hash.slice(0, 12)}</Text>
            </View>
            {item.source === "hr_manual" && item.manualReason ? (
              <Text style={styles.manualReason}>Why: {item.manualReason}</Text>
            ) : null}
          </View>
        )}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    content: { padding: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.sm },
    header: { gap: spacing.sm, marginBottom: spacing.md },
    title: { color: colors.text, fontSize: 24, fontWeight: "700", letterSpacing: -0.4 },
    subtitle: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    error: { color: colors.danger, fontSize: 12 },
    row: {
      backgroundColor: colors.card,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
      gap: spacing.sm,
    },
    rowTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    rowBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    time: { color: colors.text, fontSize: 13, fontWeight: "600" },
    meta: { color: colors.faint, fontSize: 11 },
    manualReason: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    hash: { color: colors.faint, fontSize: 10, fontFamily: "monospace" },
    separator: { height: spacing.sm },
  });
