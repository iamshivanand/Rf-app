import { Pressable, StyleSheet, Text, type ViewStyle } from "react-native";
import { radius, spacing, type ThemeColors, useTheme, useThemedStyles } from "@/theme";

/**
 * Compact appearance switch for screens that are not the profile (for
 * example, the sign-in screen, where a user has not authenticated yet).
 */
export function ThemeToggle({ style }: { style?: ViewStyle }) {
  const { mode, toggle } = useTheme();
  const { styles } = useThemedStyles(createStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Switch to ${mode === "dark" ? "light" : "dark"} theme`}
      onPress={toggle}
      hitSlop={8}
      style={[styles.button, style]}
    >
      <Text style={styles.text}>{mode === "dark" ? "☀ Light" : "☾ Dark"}</Text>
    </Pressable>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    button: {
      alignSelf: "flex-end",
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: 7,
      backgroundColor: colors.surface,
    },
    text: { color: colors.muted, fontSize: 12, fontWeight: "600" },
  });
