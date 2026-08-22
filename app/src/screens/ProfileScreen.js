import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Switch,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { userAPI, getErrorMessage } from '../services/api';
import { SPACING, ROUNDED, SHADOWS } from '../theme/Theme';
import { Ionicons } from '@expo/vector-icons';
import SuccessOverlay from '../components/SuccessOverlay';

export default function ProfileScreen() {
  const { user, logout } = useAuth();
  const { colors, themeMode, toggleTheme } = useTheme();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);

  const [focusCurrent, setFocusCurrent] = useState(false);
  const [focusNew, setFocusNew] = useState(false);
  const [focusConfirm, setFocusConfirm] = useState(false);

  const styles = createStyles(colors);

  const handleChangePassword = async () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      Alert.alert('Error', 'Please fill in all password fields');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Error', 'New passwords do not match');
      return;
    }
    if (newPassword.length < 6) {
      Alert.alert('Error', 'Password must be at least 6 characters');
      return;
    }
    setSaving(true);
    try {
      const userId = user?._id || user?.id;
      await userAPI.updatePassword(userId, { currentPassword, newPassword });
      setShowSuccess(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to change password'));
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out of your session?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: logout },
    ]);
  };

  const getInitials = (name) => {
    if (!name) return 'U';
    return name
      .split(' ')
      .map((n) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();
  };

  const getRoleDetails = (role) => {
    switch (role) {
      case 'admin':
        return { color: colors.primaryLight, bg: colors.primaryMuted, label: 'ADMINISTRATOR' };
      case 'task_assigner':
        return { color: colors.warningText, bg: colors.warningMuted, label: 'TASK ASSIGNER' };
      case 'worker':
        return { color: colors.successText, bg: colors.successMuted, label: 'LAB OPERATOR' };
      default:
        return { color: colors.textMuted, bg: colors.surfaceSubtle, label: role?.toUpperCase() };
    }
  };

  const role = getRoleDetails(user?.role);

  return (
    <View style={styles.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView
          style={styles.container}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Avatar and Profile Header */}
          <View style={styles.avatarHeader}>
            <View style={styles.avatarContainer}>
              <Text style={styles.avatarText}>{getInitials(user?.name)}</Text>
            </View>
            <Text style={styles.profileName}>{user?.name}</Text>
            <Text style={styles.profileEmail}>{user?.email}</Text>
            <View style={[styles.roleBadge, { backgroundColor: role.bg }]}>
              <View style={[styles.statusDot, { backgroundColor: role.color }]} />
              <Text style={[styles.roleText, { color: role.color }]}>{role.label}</Text>
            </View>
          </View>

          {/* Preferences Card */}
          <View style={styles.card}>
            <Text style={styles.cardHeader}>Preferences</Text>
            <TouchableOpacity 
              style={[styles.infoRow, { borderBottomWidth: 0, paddingVertical: 4 }]}
              onPress={toggleTheme}
              activeOpacity={0.8}
            >
              <View style={styles.infoLeft}>
                <Ionicons name="moon-outline" size={18} color={colors.primaryLight} />
                <Text style={styles.label}>Dark Theme Display</Text>
              </View>
              <Switch
                value={themeMode === 'dark'}
                onValueChange={toggleTheme}
                trackColor={{ false: colors.surfaceSubtle, true: colors.primary }}
                thumbColor={colors.white}
                pointerEvents="none"
              />
            </TouchableOpacity>
          </View>

          {/* Security & Password Card */}
          <View style={styles.card}>
            <Text style={styles.cardHeader}>Security Credentials</Text>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Current Password</Text>
              <View style={[styles.inputWrapper, focusCurrent && styles.inputWrapperFocused]}>
                <Ionicons name="lock-closed-outline" size={16} color={focusCurrent ? colors.primary : colors.textDark} />
                <TextInput
                  style={styles.input}
                  placeholder="Enter current password"
                  placeholderTextColor={colors.textDark}
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  secureTextEntry
                  onFocus={() => setFocusCurrent(true)}
                  onBlur={() => setFocusCurrent(false)}
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>New Password</Text>
              <View style={[styles.inputWrapper, focusNew && styles.inputWrapperFocused]}>
                <Ionicons name="key-outline" size={16} color={focusNew ? colors.primary : colors.textDark} />
                <TextInput
                  style={styles.input}
                  placeholder="At least 6 characters"
                  placeholderTextColor={colors.textDark}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry
                  onFocus={() => setFocusNew(true)}
                  onBlur={() => setFocusNew(false)}
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Confirm New Password</Text>
              <View style={[styles.inputWrapper, focusConfirm && styles.inputWrapperFocused]}>
                <Ionicons name="shield-checkmark-outline" size={16} color={focusConfirm ? colors.primary : colors.textDark} />
                <TextInput
                  style={styles.input}
                  placeholder="Repeat new password"
                  placeholderTextColor={colors.textDark}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                  onFocus={() => setFocusConfirm(true)}
                  onBlur={() => setFocusConfirm(false)}
                />
              </View>
            </View>

            <TouchableOpacity
              style={styles.updateBtn}
              onPress={handleChangePassword}
              disabled={saving}
              activeOpacity={0.85}
            >
              {saving ? (
                <ActivityIndicator color={colors.white} size="small" />
              ) : (
                <>
                  <Ionicons name="lock-closed" size={16} color={colors.white} style={{ marginRight: 6 }} />
                  <Text style={styles.updateBtnText}>Update Password</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {/* Session Sign Out */}
          <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.85}>
            <Ionicons name="log-out-outline" size={18} color={colors.dangerText} style={{ marginRight: 8 }} />
            <Text style={styles.logoutText}>Sign Out Session</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      <SuccessOverlay
        visible={showSuccess}
        message="Password Updated"
        onFinish={() => setShowSuccess(false)}
      />
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scrollContent: {
      paddingHorizontal: SPACING.lg,
      paddingTop: SPACING.lg,
      paddingBottom: 110, // Clearance for bottom tabs
    },
    avatarHeader: {
      alignItems: 'center',
      marginBottom: SPACING.lg,
    },
    avatarContainer: {
      width: 76,
      height: 76,
      borderRadius: ROUNDED.lg,
      backgroundColor: colors.primary,
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: SPACING.sm,
      ...SHADOWS.button,
    },
    avatarText: {
      fontSize: 26,
      fontWeight: '800',
      color: colors.white,
      letterSpacing: 1,
    },
    profileName: {
      fontSize: 20,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: -0.4,
    },
    profileEmail: {
      fontSize: 13,
      color: colors.textMuted,
      marginTop: 2,
    },
    roleBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: ROUNDED.full,
      marginTop: SPACING.xs,
    },
    statusDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      marginRight: 6,
    },
    roleText: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.8,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: ROUNDED.lg,
      padding: SPACING.md,
      marginBottom: SPACING.md,
      borderWidth: 1,
      borderTopWidth: 2,
      borderTopColor: colors.borderLight,
      borderColor: colors.border,
      ...SHADOWS.subtle,
    },
    cardHeader: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.textMuted,
      marginBottom: SPACING.md,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
    },
    infoRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    infoLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: SPACING.sm,
    },
    label: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
    },
    inputGroup: {
      marginBottom: SPACING.sm,
    },
    inputLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textMuted,
      marginBottom: 4,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    inputWrapper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBg,
      borderRadius: ROUNDED.md,
      paddingHorizontal: SPACING.md,
      borderWidth: 1,
      borderColor: colors.border,
      height: 46,
      gap: SPACING.sm,
    },
    inputWrapperFocused: {
      borderColor: colors.primary,
      backgroundColor: colors.surfaceElevated,
    },
    input: {
      flex: 1,
      fontSize: 14,
      color: colors.text,
      fontWeight: '500',
    },
    updateBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
      borderRadius: ROUNDED.md,
      paddingVertical: 12,
      marginTop: SPACING.sm,
      ...SHADOWS.button,
    },
    updateBtnText: {
      color: colors.white,
      fontSize: 14,
      fontWeight: '700',
    },
    logoutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.dangerMuted,
      borderRadius: ROUNDED.md,
      borderWidth: 1,
      borderColor: 'rgba(239, 68, 68, 0.25)',
      paddingVertical: 13,
      marginTop: SPACING.xs,
    },
    logoutText: {
      color: colors.dangerText,
      fontSize: 14,
      fontWeight: '700',
    },
  });