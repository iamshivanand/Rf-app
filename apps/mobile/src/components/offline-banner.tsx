import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useIsOffline } from "@/lib/network";
import { spacing, type ThemeColors, useThemedStyles } from "@/theme";

/**
 * Persistent, non-dismissible signal that the app cannot work offline.
 *
 * Rendered above the navigator so it is visible on every screen, including
 * login and the face-check modal. It disappears by itself when connectivity
 * returns.
 */
export function OfflineBanner() {
  const offline = useIsOffline();
  const { styles } = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  if (!offline) return null;

  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { paddingTop: insets.top + spacing.sm }]}
    >
      <Text style={styles.title}>No internet connection</Text>
      <Text style={styles.body}>
        Connect to Wi-Fi or mobile data to punch, apply for leave or refresh.
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    banner: {
      backgroundColor: colors.warnSoft,
      borderBottomColor: colors.warn,
      borderBottomWidth: 1,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
      gap: 2,
    },
    title: {
      color: colors.warn,
      fontSize: 13,
      fontWeight: "700",
    },
    body: {
      color: colors.warnText,
      fontSize: 12,
      lineHeight: 16,
    },
  });
