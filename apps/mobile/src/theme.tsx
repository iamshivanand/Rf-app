import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { themeStore } from "@/lib/session";

export type ThemeMode = "dark" | "light";

/**
 * Every colour the app paints with. The two palettes below must expose the
 * same keys; components read them through `useTheme()` so switching themes
 * re-renders with the new values without a reload.
 */
export interface ThemeColors {
  bg: string;
  surface: string;
  card: string;
  cardAlt: string;
  border: string;
  text: string;
  muted: string;
  faint: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  danger: string;
  dangerSoft: string;
  dangerText: string;
  warn: string;
  warnSoft: string;
  warnText: string;
  info: string;
  infoSoft: string;
  infoText: string;
  successSoft: string;
  successBorder: string;
  successText: string;
  errorBorder: string;
  warnBorder: string;
  ghostDangerBorder: string;
}

export const darkColors: ThemeColors = {
  bg: "#020617",
  surface: "#0b1220",
  card: "#0f172a",
  cardAlt: "#111c33",
  border: "#1e293b",
  text: "#e2e8f0",
  muted: "#94a3b8",
  faint: "#64748b",
  accent: "#10b981",
  accentSoft: "#052e24",
  accentText: "#022c22",
  danger: "#f43f5e",
  dangerSoft: "#3b0a18",
  dangerText: "#fda4af",
  warn: "#f59e0b",
  warnSoft: "#3a2503",
  warnText: "#fcd34d",
  info: "#38bdf8",
  infoSoft: "#082f49",
  infoText: "#7dd3fc",
  successSoft: "#052e24",
  successBorder: "#0f4a3a",
  successText: "#6ee7b7",
  errorBorder: "#4c1d2b",
  warnBorder: "#4a3410",
  ghostDangerBorder: "#4c1d2b",
};

/**
 * Light palette.
 *
 * The accent is a slightly deeper emerald so white button text keeps its
 * contrast, and every tinted panel is a very pale wash with dark text drawn
 * from the same hue family.
 */
export const lightColors: ThemeColors = {
  bg: "#f8fafc",
  surface: "#ffffff",
  card: "#ffffff",
  cardAlt: "#f1f5f9",
  border: "#e2e8f0",
  text: "#0f172a",
  muted: "#475569",
  faint: "#64748b",
  accent: "#059669",
  accentSoft: "#ecfdf5",
  accentText: "#ffffff",
  danger: "#e11d48",
  dangerSoft: "#fff1f2",
  dangerText: "#be123c",
  warn: "#b45309",
  warnSoft: "#fffbeb",
  warnText: "#92400e",
  info: "#0369a1",
  infoSoft: "#f0f9ff",
  infoText: "#0c4a6e",
  successSoft: "#ecfdf5",
  successBorder: "#a7f3d0",
  successText: "#047857",
  errorBorder: "#fecdd3",
  warnBorder: "#fde68a",
  ghostDangerBorder: "#fecdd3",
};

interface ThemeContextValue {
  mode: ThemeMode;
  colors: ThemeColors;
  setMode: (mode: ThemeMode) => void;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Dark stays the default; the saved preference is applied as soon as the
  // secure store answers.
  const [mode, setModeState] = useState<ThemeMode>("dark");

  useEffect(() => {
    let active = true;
    void themeStore.read().then((stored) => {
      if (active && stored) setModeState(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void themeStore.write(next).catch(() => {
      // A failed preference write must never block the UI.
    });
  }, []);

  const toggle = useCallback(() => {
    setModeState((current) => {
      const next: ThemeMode = current === "dark" ? "light" : "dark";
      void themeStore.write(next).catch(() => {});
      return next;
    });
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      colors: mode === "light" ? lightColors : darkColors,
      setMode,
      toggle,
    }),
    [mode, setMode, toggle],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider");
  return value;
}

/**
 * Create a stylesheet once per palette and expose it alongside the colours so
 * a screen can use both without repeating the hook logic.
 */
export function useThemedStyles<T>(factory: (colors: ThemeColors) => T) {
  const theme = useTheme();
  const styles = useMemo(() => factory(theme.colors), [factory, theme.colors]);
  return { mode: theme.mode, colors: theme.colors, styles };
}

export const radius = {
  sm: 8,
  md: 12,
  lg: 18,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;
