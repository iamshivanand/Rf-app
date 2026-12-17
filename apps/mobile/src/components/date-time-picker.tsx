import { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { radius, spacing, type ThemeColors, useThemedStyles } from "@/theme";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function formatDateLabel(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "Select date";
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function DatePickerField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (nextIso: string) => void;
  disabled?: boolean;
}) {
  const { styles } = useThemedStyles(createStyles);
  const [open, setOpen] = useState(false);

  const initialParts = useMemo(() => {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) {
      return { year: Number(match[1]), month: Number(match[2]) - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [value]);

  const [cursorYear, setCursorYear] = useState(initialParts.year);
  const [cursorMonth, setCursorMonth] = useState(initialParts.month);

  function openPicker() {
    if (disabled) return;
    setCursorYear(initialParts.year);
    setCursorMonth(initialParts.month);
    setOpen(true);
  }

  function shiftMonth(delta: number) {
    const d = new Date(Date.UTC(cursorYear, cursorMonth + delta, 1));
    setCursorYear(d.getUTCFullYear());
    setCursorMonth(d.getUTCMonth());
  }

  const cells = useMemo(() => {
    const firstDay = new Date(Date.UTC(cursorYear, cursorMonth, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(cursorYear, cursorMonth + 1, 0)).getUTCDate();
    const items: Array<{ key: string; day: number | null; iso: string | null }> = [];
    for (let i = 0; i < firstDay; i += 1) {
      items.push({ key: `pad-${cursorYear}-${cursorMonth}-${i}`, day: null, iso: null });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = `${cursorYear}-${pad(cursorMonth + 1)}-${pad(day)}`;
      items.push({ key: iso, day, iso });
    }
    return items;
  }, [cursorMonth, cursorYear]);

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        onPress={openPicker}
        disabled={disabled}
        style={[styles.trigger, disabled ? styles.disabled : null]}
      >
        <Text style={styles.triggerText}>{formatDateLabel(value)}</Text>
        <Text style={styles.triggerIcon}>▾</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.calHeader}>
              <Pressable onPress={() => shiftMonth(-1)} style={styles.navBtn}>
                <Text style={styles.navBtnText}>‹</Text>
              </Pressable>
              <Text style={styles.calTitle}>
                {MONTHS[cursorMonth]} {cursorYear}
              </Text>
              <Pressable onPress={() => shiftMonth(1)} style={styles.navBtn}>
                <Text style={styles.navBtnText}>›</Text>
              </Pressable>
            </View>

            <View style={styles.weekRow}>
              {WEEKDAYS.map((w) => (
                <Text key={w} style={styles.weekLabel}>
                  {w}
                </Text>
              ))}
            </View>

            <View style={styles.grid}>
              {cells.map((cell) => {
                if (!cell.day || !cell.iso) {
                  return <View key={cell.key} style={styles.dayCell} />;
                }
                const selected = cell.iso === value;
                const isToday = cell.iso === todayIso;
                return (
                  <Pressable
                    key={cell.iso}
                    onPress={() => {
                      onChange(cell.iso!);
                      setOpen(false);
                    }}
                    style={[
                      styles.dayCell,
                      selected ? styles.daySelected : isToday ? styles.dayToday : null,
                    ]}
                  >
                    <Text style={[styles.dayText, selected ? styles.dayTextSelected : null]}>
                      {cell.day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable onPress={() => setOpen(false)} style={styles.closeBtn}>
              <Text style={styles.closeBtnText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const HOURS = Array.from({ length: 24 }, (_, i) => pad(i));
const MINUTES = ["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"];

export function TimePickerField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (nextTime: string) => void;
  disabled?: boolean;
}) {
  const { styles } = useThemedStyles(createStyles);
  const [open, setOpen] = useState(false);

  const [hour, setHour] = useState(() => (value.includes(":") ? value.split(":")[0]! : "09"));
  const [minute, setMinute] = useState(() => (value.includes(":") ? value.split(":")[1]! : "00"));

  function openPicker() {
    if (disabled) return;
    if (/^\d{2}:\d{2}$/.test(value)) {
      const [h, m] = value.split(":");
      setHour(h!);
      setMinute(m!);
    }
    setOpen(true);
  }

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        onPress={openPicker}
        disabled={disabled}
        style={[styles.trigger, disabled ? styles.disabled : null]}
      >
        <Text style={[styles.triggerText, !value ? styles.placeholder : null]}>
          {value || "Optional"}
        </Text>
        <Text style={styles.triggerIcon}>▾</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.calTitle}>{label}</Text>
            <View style={styles.timeCols}>
              <View style={styles.timeCol}>
                <Text style={styles.weekLabel}>Hour</Text>
                <ScrollView style={styles.timeScroll} showsVerticalScrollIndicator={false}>
                  {HOURS.map((h) => (
                    <Pressable
                      key={h}
                      onPress={() => setHour(h)}
                      style={[styles.timeOption, hour === h ? styles.daySelected : null]}
                    >
                      <Text style={[styles.dayText, hour === h ? styles.dayTextSelected : null]}>
                        {h}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
              <View style={styles.timeCol}>
                <Text style={styles.weekLabel}>Min</Text>
                <ScrollView style={styles.timeScroll} showsVerticalScrollIndicator={false}>
                  {MINUTES.map((m) => (
                    <Pressable
                      key={m}
                      onPress={() => setMinute(m)}
                      style={[styles.timeOption, minute === m ? styles.daySelected : null]}
                    >
                      <Text style={[styles.dayText, minute === m ? styles.dayTextSelected : null]}>
                        {m}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            </View>

            <View style={styles.timeActions}>
              <Pressable
                onPress={() => {
                  onChange("");
                  setOpen(false);
                }}
                style={[styles.closeBtn, { flex: 1 }]}
              >
                <Text style={styles.closeBtnText}>Clear</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  onChange(`${hour}:${minute}`);
                  setOpen(false);
                }}
                style={[styles.confirmBtn, { flex: 1 }]}
              >
                <Text style={styles.confirmBtnText}>
                  Set {hour}:{minute}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    field: { flex: 1, gap: 6 },
    label: {
      color: colors.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 0.6,
      textTransform: "uppercase",
    },
    trigger: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
    },
    disabled: { opacity: 0.55 },
    triggerText: { color: colors.text, fontSize: 14, fontWeight: "600" },
    placeholder: { color: colors.faint, fontWeight: "400" },
    triggerIcon: { color: colors.faint, fontSize: 12 },
    backdrop: {
      flex: 1,
      backgroundColor: "rgba(2, 6, 23, 0.78)",
      alignItems: "center",
      justifyContent: "center",
      padding: spacing.xl,
    },
    sheet: {
      width: "100%",
      maxWidth: 360,
      backgroundColor: colors.card,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      gap: spacing.md,
    },
    calHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    calTitle: { color: colors.text, fontSize: 16, fontWeight: "700", textAlign: "center" },
    navBtn: {
      width: 36,
      height: 36,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    navBtnText: { color: colors.text, fontSize: 20, fontWeight: "600" },
    weekRow: { flexDirection: "row" },
    weekLabel: {
      flex: 1,
      textAlign: "center",
      color: colors.faint,
      fontSize: 11,
      fontWeight: "700",
    },
    grid: { flexDirection: "row", flexWrap: "wrap" },
    dayCell: {
      width: "14.28%",
      aspectRatio: 1,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.sm,
    },
    dayToday: { borderWidth: 1, borderColor: colors.accent },
    daySelected: { backgroundColor: colors.accent },
    dayText: { color: colors.text, fontSize: 13, fontWeight: "600" },
    dayTextSelected: { color: colors.accentText, fontWeight: "800" },
    closeBtn: {
      alignItems: "center",
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      paddingVertical: 11,
    },
    closeBtnText: { color: colors.muted, fontSize: 14, fontWeight: "600" },
    timeCols: { flexDirection: "row", gap: spacing.md },
    timeCol: { flex: 1, gap: spacing.xs },
    timeScroll: { maxHeight: 200 },
    timeOption: {
      alignItems: "center",
      paddingVertical: 9,
      borderRadius: radius.sm,
    },
    timeActions: { flexDirection: "row", gap: spacing.sm },
    confirmBtn: {
      alignItems: "center",
      backgroundColor: colors.accent,
      borderRadius: radius.md,
      paddingVertical: 11,
    },
    confirmBtnText: { color: colors.accentText, fontSize: 14, fontWeight: "700" },
  });
