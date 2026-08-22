import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { ROUNDED, SPACING } from '../theme/Theme';

export default function SkeletonCard({ lines = 3, height = 110, style }) {
  const { colors } = useTheme();
  const animatedValue = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(animatedValue, {
          toValue: 0.8,
          duration: 900,
          useNativeDriver: true,
        }),
        Animated.timing(animatedValue, {
          toValue: 0.3,
          duration: 900,
          useNativeDriver: true,
        }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [animatedValue]);

  return (
    <Animated.View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          height,
          opacity: animatedValue,
        },
        style,
      ]}
    >
      <View style={[styles.shimmerLine, { backgroundColor: colors.surfaceSubtle, width: '55%', height: 16 }]} />
      <View style={[styles.shimmerLine, { backgroundColor: colors.surfaceElevated, width: '85%', height: 12 }]} />
      {lines > 2 && (
        <View style={[styles.shimmerLine, { backgroundColor: colors.surfaceElevated, width: '40%', height: 12 }]} />
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: ROUNDED.lg,
    borderWidth: 1,
    padding: SPACING.md,
    marginBottom: SPACING.md,
    justifyContent: 'space-around',
  },
  shimmerLine: {
    borderRadius: ROUNDED.sm,
  },
});
