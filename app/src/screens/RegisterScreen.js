import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { getErrorMessage } from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { SPACING, ROUNDED, SHADOWS } from '../theme/Theme';
import { Ionicons } from '@expo/vector-icons';

export default function RegisterScreen({ navigation }) {
  const { register } = useAuth();
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState('worker');
  const [loading, setLoading] = useState(false);

  const [focusName, setFocusName] = useState(false);
  const [focusEmail, setFocusEmail] = useState(false);
  const [focusPassword, setFocusPassword] = useState(false);
  const [focusConfirmPassword, setFocusConfirmPassword] = useState(false);

  const styles = createStyles(colors);

  const handleRegister = async () => {
    if (!name || !email || !password || !confirmPassword) {
      Alert.alert('Error', 'Please fill in all fields');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      Alert.alert('Error', 'Please enter a valid email address');
      return;
    }
    if (password.length < 6) {
      Alert.alert('Error', 'Password must be at least 6 characters');
      return;
    }
    if (password !== confirmPassword) {
      Alert.alert('Error', 'Passwords do not match');
      return;
    }
    setLoading(true);
    try {
      await register(name, email, password, role);
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Registration failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.header}>
            <View style={styles.logoContainer}>
              <Ionicons name="flask" size={42} color={colors.primary} />
            </View>
            <Text style={styles.title}>Create Account</Text>
            <Text style={styles.subtitle}>Join LabFlow management system</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardHeader}>Register</Text>
            
            <View style={styles.inputContainer}>
              <Text style={styles.label}>Full Name</Text>
              <View style={[styles.inputWrapper, focusName && styles.inputWrapperFocused]}>
                <Ionicons name="person-outline" size={20} color={focusName ? colors.primary : colors.textMuted} style={styles.inputIcon} />
                <TextInput 
                  style={styles.input} 
                  placeholder="John Doe" 
                  placeholderTextColor={colors.textDark}
                  value={name} 
                  onChangeText={setName} 
                  onFocus={() => setFocusName(true)}
                  onBlur={() => setFocusName(false)}
                />
              </View>
            </View>

            <View style={styles.inputContainer}>
              <Text style={styles.label}>Email Address</Text>
              <View style={[styles.inputWrapper, focusEmail && styles.inputWrapperFocused]}>
                <Ionicons name="mail-outline" size={20} color={focusEmail ? colors.primary : colors.textMuted} style={styles.inputIcon} />
                <TextInput 
                  style={styles.input} 
                  placeholder="name@example.com" 
                  placeholderTextColor={colors.textDark}
                  value={email} 
                  onChangeText={setEmail} 
                  keyboardType="email-address" 
                  autoCapitalize="none" 
                  onFocus={() => setFocusEmail(true)}
                  onBlur={() => setFocusEmail(false)}
                />
              </View>
            </View>

            <View style={styles.inputContainer}>
              <Text style={styles.label}>Password</Text>
              <View style={[styles.inputWrapper, focusPassword && styles.inputWrapperFocused]}>
                <Ionicons name="lock-closed-outline" size={20} color={focusPassword ? colors.primary : colors.textMuted} style={styles.inputIcon} />
                <TextInput 
                  style={styles.input} 
                  placeholder="Min 6 characters" 
                  placeholderTextColor={colors.textDark}
                  value={password} 
                  onChangeText={setPassword} 
                  secureTextEntry 
                  onFocus={() => setFocusPassword(true)}
                  onBlur={() => setFocusPassword(false)}
                />
              </View>
            </View>

            <View style={styles.inputContainer}>
              <Text style={styles.label}>Confirm Password</Text>
              <View style={[styles.inputWrapper, focusConfirmPassword && styles.inputWrapperFocused]}>
                <Ionicons name="lock-closed-outline" size={20} color={focusConfirmPassword ? colors.primary : colors.textMuted} style={styles.inputIcon} />
                <TextInput 
                  style={styles.input} 
                  placeholder="Repeat password" 
                  placeholderTextColor={colors.textDark}
                  value={confirmPassword} 
                  onChangeText={setConfirmPassword} 
                  secureTextEntry 
                  onFocus={() => setFocusConfirmPassword(true)}
                  onBlur={() => setFocusConfirmPassword(false)}
                />
              </View>
            </View>

            <Text style={styles.label}>Select Role</Text>
            <View style={styles.roleContainer}>
              <TouchableOpacity style={[styles.roleButton, role === 'worker' && styles.roleButtonActive]} onPress={() => setRole('worker')}>
                <Ionicons name="build-outline" size={18} color={role === 'worker' ? colors.white : colors.textMuted} style={{ marginRight: 6 }} />
                <Text style={[styles.roleText, role === 'worker' && styles.roleTextActive]}>Worker</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.roleButton, role === 'task_assigner' && styles.roleButtonActive]} onPress={() => setRole('task_assigner')}>
                <Ionicons name="people-outline" size={18} color={role === 'task_assigner' ? colors.white : colors.textMuted} style={{ marginRight: 6 }} />
                <Text style={[styles.roleText, role === 'task_assigner' && styles.roleTextActive]}>Assigner</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.button} onPress={handleRegister} disabled={loading}>
              {loading ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.buttonText}>Register</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity style={styles.loginLink} onPress={() => navigation.goBack()}>
              <Text style={styles.loginText}>Already have an account? <Text style={styles.loginLinkHighlight}>Log In</Text></Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContainer: { padding: SPACING.lg, paddingBottom: SPACING.xl },
  header: { alignItems: 'center', marginVertical: SPACING.lg },
  logoContainer: {
    width: 76,
    height: 76,
    borderRadius: ROUNDED.xl,
    backgroundColor: colors.primaryMuted,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: { fontSize: 32, fontWeight: 'bold', color: colors.text, letterSpacing: 0.5 },
  subtitle: { fontSize: 15, color: colors.textMuted, marginTop: SPACING.xs, textAlign: 'center' },
  
  card: {
    backgroundColor: colors.surface,
    borderRadius: ROUNDED.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: SPACING.lg,
    ...SHADOWS.card,
  },
  cardHeader: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
    marginBottom: SPACING.lg,
  },
  inputContainer: {
    marginBottom: SPACING.md,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textMuted,
    marginBottom: SPACING.sm,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: ROUNDED.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: SPACING.md,
  },
  inputWrapperFocused: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceElevated,
  },
  inputIcon: {
    marginRight: SPACING.sm,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    paddingVertical: Platform.OS === 'ios' ? 14 : 10,
  },
  roleContainer: {
    flexDirection: 'row',
    marginBottom: SPACING.lg,
    gap: SPACING.sm,
  },
  roleButton: {
    flex: 1,
    flexDirection: 'row',
    padding: 12,
    borderRadius: ROUNDED.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inputBg,
  },
  roleButtonActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  roleText: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  roleTextActive: { color: colors.white },
  button: {
    backgroundColor: colors.primary,
    borderRadius: ROUNDED.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: SPACING.sm,
    ...SHADOWS.button,
  },
  buttonText: { color: colors.white, fontSize: 16, fontWeight: '700' },
  loginLink: { marginTop: SPACING.lg, alignItems: 'center' },
  loginText: { color: colors.textMuted, fontSize: 14 },
  loginLinkHighlight: { color: colors.primaryLight, fontWeight: '600' },
});