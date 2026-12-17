import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Animated, Modal, Pressable, StyleSheet, Text, Vibration, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { classifyAppError } from "@/lib/error-copy";
import type { StepUpStage } from "@/lib/stepup";
import { radius, spacing, type ThemeColors, useThemedStyles } from "@/theme";

export type ToastTone = "success" | "info" | "warn" | "error";

export interface ToastInput {
  tone: ToastTone;
  title: string;
  message?: string;
  durationMs?: number;
  action?: {
    label: string;
    onPress: () => void;
  };
}

export interface CriticalAlertInput {
  tone: "danger" | "warn";
  badge: string;
  title: string;
  message: string;
  details?: Array<{ label: string; value: string }>;
  primaryAction?: {
    label: string;
    onPress?: () => void;
  };
  secondaryAction?: {
    label: string;
    onPress?: () => void;
  };
}

export interface NotificationApi {
  notify: (input: ToastInput) => void;
  alertCritical: (input: CriticalAlertInput) => void;
  dismissToast: () => void;
  dismissAlert: () => void;
}

const NotificationContext = createContext<NotificationApi | null>(null);

function pulseHaptic(pattern: number | number[]) {
  try {
    Vibration.vibrate(pattern);
  } catch {
    // Ignore on platforms where vibration is unavailable.
  }
}

function toneGlyph(tone: ToastTone): string {
  if (tone === "success") return "✓";
  if (tone === "warn") return "!";
  if (tone === "error") return "✕";
  return "i";
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { colors, styles } = useThemedStyles(createStyles);

  const [toast, setToast] = useState<ToastInput | null>(null);
  const [critical, setCritical] = useState<CriticalAlertInput | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slideAnim = useRef(new Animated.Value(0)).current;

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    clearTimer();
    Animated.timing(slideAnim, {
      toValue: 0,
      duration: 160,
      useNativeDriver: true,
    }).start(() => {
      setToast(null);
    });
  }, [clearTimer, slideAnim]);

  const notify = useCallback(
    (input: ToastInput) => {
      clearTimer();
      setToast(input);
      slideAnim.setValue(0);
      Animated.spring(slideAnim, {
        toValue: 1,
        useNativeDriver: true,
        tension: 90,
        friction: 11,
      }).start();

      if (input.tone === "success") {
        pulseHaptic(35);
      } else if (input.tone === "warn" || input.tone === "error") {
        pulseHaptic(70);
      }

      const defaultDuration = input.tone === "success" || input.tone === "info" ? 4_000 : 7_000;
      const duration = input.durationMs ?? defaultDuration;
      if (duration > 0) {
        timerRef.current = setTimeout(() => {
          dismissToast();
        }, duration);
      }
    },
    [clearTimer, dismissToast, slideAnim],
  );

  const dismissAlert = useCallback(() => {
    setCritical(null);
  }, []);

  const alertCritical = useCallback(
    (input: CriticalAlertInput) => {
      clearTimer();
      setToast(null);
      setCritical(input);
      pulseHaptic([0, 70, 80, 70]);
    },
    [clearTimer],
  );

  useEffect(() => clearTimer, [clearTimer]);

  const value = useMemo<NotificationApi>(
    () => ({ notify, alertCritical, dismissToast, dismissAlert }),
    [notify, alertCritical, dismissToast, dismissAlert],
  );

  const toastPalette = toast
    ? toast.tone === "success"
      ? {
          bg: colors.successSoft,
          border: colors.accent,
          accent: colors.accent,
          text: colors.successText,
        }
      : toast.tone === "warn"
        ? { bg: colors.warnSoft, border: colors.warn, accent: colors.warn, text: colors.warnText }
        : toast.tone === "error"
          ? {
              bg: colors.dangerSoft,
              border: colors.danger,
              accent: colors.danger,
              text: colors.dangerText,
            }
          : { bg: colors.infoSoft, border: colors.info, accent: colors.info, text: colors.infoText }
    : null;

  const translateY = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-120, 0],
  });

  const criticalAccent = critical?.tone === "warn" ? colors.warn : colors.danger;
  const criticalSoft = critical?.tone === "warn" ? colors.warnSoft : colors.dangerSoft;
  const criticalBorder = critical?.tone === "warn" ? colors.warnBorder : colors.errorBorder;

  return (
    <NotificationContext.Provider value={value}>
      <View style={styles.root}>
        {children}

        {toast && toastPalette ? (
          <Animated.View
            pointerEvents="box-none"
            style={[
              styles.toastWrap,
              { top: insets.top + 8, opacity: slideAnim, transform: [{ translateY }] },
            ]}
          >
            <Pressable
              accessibilityRole="alert"
              onPress={dismissToast}
              style={[
                styles.toastCard,
                { backgroundColor: toastPalette.bg, borderColor: toastPalette.border },
              ]}
            >
              <View style={[styles.toastBar, { backgroundColor: toastPalette.accent }]} />
              <View style={[styles.toastBadge, { backgroundColor: toastPalette.accent }]}>
                <Text style={styles.toastBadgeText}>{toneGlyph(toast.tone)}</Text>
              </View>
              <View style={styles.toastCopy}>
                <Text style={styles.toastTitle}>{toast.title}</Text>
                {toast.message ? (
                  <Text
                    style={[styles.toastMessage, { color: toastPalette.text }]}
                    numberOfLines={3}
                  >
                    {toast.message}
                  </Text>
                ) : null}
              </View>
              {toast.action ? (
                <Pressable
                  onPress={() => {
                    const fn = toast.action?.onPress;
                    dismissToast();
                    fn?.();
                  }}
                  style={[styles.toastAction, { borderColor: toastPalette.border }]}
                >
                  <Text style={[styles.toastActionText, { color: toastPalette.accent }]}>
                    {toast.action.label}
                  </Text>
                </Pressable>
              ) : (
                <Text style={styles.toastClose}>✕</Text>
              )}
            </Pressable>
          </Animated.View>
        ) : null}

        <Modal
          visible={Boolean(critical)}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={dismissAlert}
        >
          <View style={styles.modalBackdrop}>
            {critical ? (
              <View style={[styles.modalCard, { borderColor: criticalAccent }]}>
                <View style={styles.modalHeader}>
                  <View
                    style={[
                      styles.modalIconCircle,
                      { backgroundColor: criticalSoft, borderColor: criticalBorder },
                    ]}
                  >
                    <Text style={[styles.modalIconText, { color: criticalAccent }]}>
                      {critical.tone === "warn" ? "!" : "✕"}
                    </Text>
                  </View>
                  <View style={[styles.modalBadgePill, { backgroundColor: criticalSoft }]}>
                    <Text style={[styles.modalBadgeText, { color: criticalAccent }]}>
                      {critical.badge}
                    </Text>
                  </View>
                </View>

                <Text style={styles.modalTitle}>{critical.title}</Text>
                <Text style={styles.modalMessage}>{critical.message}</Text>

                {critical.details && critical.details.length > 0 ? (
                  <View style={styles.detailsBox}>
                    {critical.details.map((row) => (
                      <View key={row.label} style={styles.detailRow}>
                        <Text style={styles.detailLabel}>{row.label}</Text>
                        <Text style={styles.detailValue}>{row.value}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                <View style={styles.modalActions}>
                  <Pressable
                    onPress={() => {
                      const fn = critical.primaryAction?.onPress;
                      dismissAlert();
                      fn?.();
                    }}
                    style={[styles.modalPrimaryBtn, { backgroundColor: criticalAccent }]}
                  >
                    <Text style={styles.modalPrimaryText}>
                      {critical.primaryAction?.label ?? "Got it"}
                    </Text>
                  </Pressable>

                  {critical.secondaryAction ? (
                    <Pressable
                      onPress={() => {
                        const fn = critical.secondaryAction?.onPress;
                        dismissAlert();
                        fn?.();
                      }}
                      style={styles.modalSecondaryBtn}
                    >
                      <Text style={styles.modalSecondaryText}>
                        {critical.secondaryAction.label}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}
          </View>
        </Modal>
      </View>
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationApi {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error("useNotifications must be used inside <NotificationProvider>.");
  return ctx;
}

export interface PresentErrorOptions {
  stage?: StepUpStage;
  fallbackTitle?: string;
  onRecheckGps?: () => void;
  onRetry?: () => void;
  onEnrollFace?: () => void;
}

/**
 * Route any caught error into either a loud critical modal (for geofence,
 * GPS, face, mock-location, or biometric blocks) or a floating top toast.
 */
export function presentError(api: NotificationApi, error: unknown, options?: PresentErrorOptions) {
  const classified = classifyAppError(error, {
    stage: options?.stage,
    fallbackTitle: options?.fallbackTitle,
  });

  if (classified.presentation === "critical") {
    const primaryAction =
      classified.actionKind === "recheck_gps" && options?.onRecheckGps
        ? { label: "Recheck GPS", onPress: options.onRecheckGps }
        : classified.actionKind === "enroll_face" && options?.onEnrollFace
          ? { label: "Enrol Face", onPress: options.onEnrollFace }
          : classified.actionKind === "retry" && options?.onRetry
            ? { label: "Try Again", onPress: options.onRetry }
            : { label: "Got it" };

    const secondaryAction = primaryAction.label !== "Got it" ? { label: "Dismiss" } : undefined;

    api.alertCritical({
      tone: classified.tone,
      badge: classified.badge,
      title: classified.title,
      message: classified.message,
      details: classified.details,
      primaryAction,
      secondaryAction,
    });
    return classified;
  }

  api.notify({
    tone: classified.tone === "warn" ? "warn" : "error",
    title: classified.title,
    message: classified.message,
    action:
      classified.actionKind === "retry" && options?.onRetry
        ? { label: "Retry", onPress: options.onRetry }
        : undefined,
  });
  return classified;
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: { flex: 1 },
    toastWrap: {
      position: "absolute",
      left: spacing.lg,
      right: spacing.lg,
      zIndex: 1000,
      elevation: 16,
    },
    toastCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1.5,
      paddingVertical: spacing.md,
      paddingRight: spacing.md,
      paddingLeft: 0,
      overflow: "hidden",
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.35,
      shadowRadius: 12,
      elevation: 12,
    },
    toastBar: {
      width: 5,
      alignSelf: "stretch",
    },
    toastBadge: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: "center",
      justifyContent: "center",
    },
    toastBadgeText: {
      color: "#ffffff",
      fontSize: 13,
      fontWeight: "800",
    },
    toastCopy: {
      flex: 1,
      gap: 2,
    },
    toastTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: "700",
    },
    toastMessage: {
      fontSize: 12,
      lineHeight: 16,
    },
    toastAction: {
      borderWidth: 1,
      borderRadius: radius.sm,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    toastActionText: {
      fontSize: 12,
      fontWeight: "700",
    },
    toastClose: {
      color: colors.muted,
      fontSize: 14,
      fontWeight: "700",
      paddingHorizontal: 4,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: "rgba(2, 6, 23, 0.78)",
      alignItems: "center",
      justifyContent: "center",
      padding: spacing.xl,
    },
    modalCard: {
      width: "100%",
      maxWidth: 400,
      backgroundColor: colors.card,
      borderRadius: radius.lg,
      borderWidth: 2,
      padding: spacing.xl,
      gap: spacing.md,
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.45,
      shadowRadius: 24,
      elevation: 20,
    },
    modalHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    modalIconCircle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      borderWidth: 1.5,
      alignItems: "center",
      justifyContent: "center",
    },
    modalIconText: {
      fontSize: 20,
      fontWeight: "800",
    },
    modalBadgePill: {
      borderRadius: radius.pill,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    modalBadgeText: {
      fontSize: 11,
      fontWeight: "800",
      letterSpacing: 0.6,
    },
    modalTitle: {
      color: colors.text,
      fontSize: 20,
      fontWeight: "800",
      letterSpacing: -0.3,
    },
    modalMessage: {
      color: colors.muted,
      fontSize: 14,
      lineHeight: 20,
    },
    detailsBox: {
      backgroundColor: colors.bg,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
      gap: 6,
    },
    detailRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    detailLabel: {
      color: colors.faint,
      fontSize: 12,
    },
    detailValue: {
      color: colors.text,
      fontSize: 13,
      fontWeight: "700",
    },
    modalActions: {
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    modalPrimaryBtn: {
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      paddingVertical: 14,
    },
    modalPrimaryText: {
      color: "#ffffff",
      fontSize: 15,
      fontWeight: "700",
    },
    modalSecondaryBtn: {
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 12,
    },
    modalSecondaryText: {
      color: colors.text,
      fontSize: 14,
      fontWeight: "600",
    },
  });
