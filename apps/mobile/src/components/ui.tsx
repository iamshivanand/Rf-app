import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { radius, spacing, type ThemeColors, useThemedStyles } from "@/theme";

export function Screen({
  children,
  scroll = true,
  contentStyle,
}: {
  children: ReactNode;
  scroll?: boolean;
  contentStyle?: ViewStyle;
}) {
  const { styles } = useThemedStyles(createStyles);
  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[styles.content, contentStyle]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, styles.flex, contentStyle]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle | ViewStyle[];
}) {
  const { styles } = useThemedStyles(createStyles);
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  const { styles } = useThemedStyles(createStyles);
  return (
    <View style={styles.sectionTitleRow}>
      <Text style={styles.sectionTitle}>{children}</Text>
      {hint ? <Text style={styles.sectionHint}>{hint}</Text> : null}
    </View>
  );
}

export function Pill({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "accent" | "warn" | "danger" | "info";
}) {
  const { styles } = useThemedStyles(createStyles);
  const toneStyle =
    tone === "accent"
      ? styles.pillAccent
      : tone === "warn"
        ? styles.pillWarn
        : tone === "danger"
          ? styles.pillDanger
          : tone === "info"
            ? styles.pillInfo
            : styles.pillNeutral;
  const textStyle =
    tone === "accent"
      ? styles.pillAccentText
      : tone === "warn"
        ? styles.pillWarnText
        : tone === "danger"
          ? styles.pillDangerText
          : tone === "info"
            ? styles.pillInfoText
            : styles.pillNeutralText;

  return (
    <View style={[styles.pill, toneStyle]}>
      <Text style={[styles.pillText, textStyle]}>{label}</Text>
    </View>
  );
}

export function PrimaryButton({
  label,
  onPress,
  busy = false,
  disabled = false,
  tone = "accent",
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  tone?: "accent" | "danger" | "neutral";
}) {
  const { colors, styles } = useThemedStyles(createStyles);
  const inactive = busy || disabled;
  const background =
    tone === "danger" ? colors.danger : tone === "neutral" ? colors.cardAlt : colors.accent;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: background, opacity: inactive ? 0.55 : pressed ? 0.85 : 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={tone === "accent" ? colors.accentText : colors.text} />
      ) : null}
      <Text
        style={[styles.buttonText, { color: tone === "accent" ? colors.accentText : colors.text }]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function GhostButton({
  label,
  onPress,
  disabled = false,
  danger = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const { styles } = useThemedStyles(createStyles);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.ghost,
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
        danger ? styles.ghostDanger : null,
      ]}
    >
      <Text style={[styles.ghostText, danger ? styles.ghostDangerText : null]}>{label}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  ...inputProps
}: TextInputProps & { label: string; hint?: string }) {
  const { colors, styles } = useThemedStyles(createStyles);
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.faint}
        {...inputProps}
        style={[styles.input, inputProps.style]}
      />
      {hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
    </View>
  );
}

export function KeyValue({ label, value }: { label: string; value: string }) {
  const { styles } = useThemedStyles(createStyles);
  return (
    <View style={styles.kvRow}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={styles.kvValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  const { styles } = useThemedStyles(createStyles);
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
    content: { padding: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.lg },
    card: {
      backgroundColor: colors.card,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      gap: spacing.md,
    },
    sectionTitleRow: {
      flexDirection: "row",
      alignItems: "baseline",
      justifyContent: "space-between",
    },
    sectionTitle: { color: colors.text, fontSize: 16, fontWeight: "600" },
    sectionHint: { color: colors.faint, fontSize: 12 },
    pill: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radius.pill,
      alignSelf: "flex-start",
    },
    pillText: { fontSize: 11, fontWeight: "700", letterSpacing: 0.4, textTransform: "uppercase" },
    pillNeutral: { backgroundColor: colors.cardAlt },
    pillNeutralText: { color: colors.muted },
    pillAccent: { backgroundColor: colors.accentSoft },
    pillAccentText: { color: colors.accent },
    pillWarn: { backgroundColor: colors.warnSoft },
    pillWarnText: { color: colors.warn },
    pillDanger: { backgroundColor: colors.dangerSoft },
    pillDangerText: { color: colors.danger },
    pillInfo: { backgroundColor: colors.infoSoft },
    pillInfoText: { color: colors.infoText },
    button: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.sm,
      borderRadius: radius.md,
      paddingVertical: 14,
      paddingHorizontal: spacing.lg,
    },
    buttonText: { fontSize: 15, fontWeight: "700" },
    ghost: {
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 12,
      paddingHorizontal: spacing.lg,
    },
    ghostDanger: { borderColor: colors.ghostDangerBorder },
    ghostText: { color: colors.text, fontSize: 14, fontWeight: "600" },
    ghostDangerText: { color: colors.danger },
    field: { gap: 6 },
    fieldLabel: {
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
    fieldHint: { color: colors.faint, fontSize: 12 },
    kvRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
      paddingVertical: 6,
    },
    kvLabel: { color: colors.muted, fontSize: 13 },
    kvValue: { color: colors.text, fontSize: 13, flexShrink: 1, textAlign: "right" },
    empty: { alignItems: "center", paddingVertical: spacing.xl, gap: 6 },
    emptyTitle: { color: colors.text, fontSize: 15, fontWeight: "600" },
    emptyBody: { color: colors.faint, fontSize: 13, textAlign: "center", maxWidth: 320 },
  });
