import { ActivityIndicator, StyleSheet, View } from "react-native";
import { type ThemeColors, useThemedStyles } from "@/theme";

export function Splash() {
  const { colors, styles } = useThemedStyles(createStyles);
  return (
    <View style={styles.container}>
      <ActivityIndicator color={colors.accent} size="large" />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.bg,
    },
  });
