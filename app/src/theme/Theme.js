import { StyleSheet, Platform } from 'react-native';

export const DARK_COLORS = {
  // Brand & Accent
  primary: '#6366F1',         // Electric Indigo
  primaryLight: '#818CF8',
  primaryDark: '#4F46E5',
  primaryMuted: 'rgba(99, 102, 241, 0.16)',
  accentGlow: 'rgba(99, 102, 241, 0.25)',
  
  // Backgrounds & Obsidian Glass
  background: '#080B11',      // Obsidian canvas
  surface: '#111726',         // Frosted deep card surface
  surfaceElevated: '#172033', // Raised surface for inputs/modals
  surfaceSubtle: '#1C273E',   // Nested chip / inner pill
  
  // Refraction Borders
  border: 'rgba(255, 255, 255, 0.08)',
  borderLight: 'rgba(255, 255, 255, 0.14)',
  borderFocus: '#6366F1',
  glassHighlight: 'rgba(255, 255, 255, 0.04)',
  
  // Status Colors (Calibrated Soft Tones)
  success: '#10B981',         // Emerald Green
  successMuted: 'rgba(16, 185, 129, 0.15)',
  successText: '#34D399',
  
  warning: '#F59E0B',         // Amber
  warningMuted: 'rgba(245, 158, 11, 0.15)',
  warningText: '#FBBF24',
  
  danger: '#EF4444',          // Coral Rose
  dangerMuted: 'rgba(239, 68, 68, 0.15)',
  dangerText: '#F87171',
  
  info: '#38BDF8',            // Sky Blue
  infoMuted: 'rgba(56, 189, 248, 0.15)',
  infoText: '#7DD3FC',

  // Typography & Neutrals
  white: '#FFFFFF',
  text: '#F8FAFC',            // Pure off-white
  textSecondary: '#CBD5E1',   // Slate 300
  textMuted: '#94A3B8',       // Slate 400
  textDark: '#64748B',        // Slate 500
  inputBg: 'rgba(255, 255, 255, 0.05)',
  tabBarBg: '#0D1322',
  tabBarBorder: 'rgba(255, 255, 255, 0.07)',
};

export const LIGHT_COLORS = {
  // Brand & Accent
  primary: '#4F46E5',         // Royal Indigo
  primaryLight: '#6366F1',
  primaryDark: '#4338CA',
  primaryMuted: 'rgba(79, 70, 229, 0.12)',
  accentGlow: 'rgba(79, 70, 229, 0.18)',
  
  // Backgrounds & Clean Light
  background: '#F8FAFC',      // Slate 50 canvas
  surface: '#FFFFFF',         // Crisp white card
  surfaceElevated: '#F1F5F9', // Slate 100
  surfaceSubtle: '#E2E8F0',   // Slate 200
  
  // Borders
  border: '#E2E8F0',
  borderLight: '#CBD5E1',
  borderFocus: '#4F46E5',
  glassHighlight: 'rgba(0, 0, 0, 0.02)',
  
  // Status Colors
  success: '#059669',
  successMuted: 'rgba(5, 150, 105, 0.12)',
  successText: '#047857',
  
  warning: '#D97706',
  warningMuted: 'rgba(217, 119, 6, 0.12)',
  warningText: '#B45309',
  
  danger: '#DC2626',
  dangerMuted: 'rgba(220, 38, 38, 0.12)',
  dangerText: '#B91C1C',
  
  info: '#0284C7',
  infoMuted: 'rgba(2, 132, 199, 0.12)',
  infoText: '#0369A1',

  // Typography & Neutrals
  white: '#FFFFFF',
  text: '#0F172A',            // Deep Slate 900
  textSecondary: '#334155',   // Slate 700
  textMuted: '#64748B',       // Slate 500
  textDark: '#94A3B8',        // Slate 400
  inputBg: '#F1F5F9',
  tabBarBg: '#FFFFFF',
  tabBarBorder: '#E2E8F0',
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 40,
};

export const ROUNDED = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  full: 9999,
};

export const SHADOWS = {
  card: Platform.select({
    ios: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.25,
      shadowRadius: 16,
    },
    android: {
      elevation: 6,
    },
  }),
  subtle: Platform.select({
    ios: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.15,
      shadowRadius: 8,
    },
    android: {
      elevation: 3,
    },
  }),
  button: Platform.select({
    ios: {
      shadowColor: '#6366F1',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.35,
      shadowRadius: 10,
    },
    android: {
      elevation: 4,
    },
  }),
};
