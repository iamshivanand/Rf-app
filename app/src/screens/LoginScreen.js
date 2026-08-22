import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { getErrorMessage } from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { SPACING, ROUNDED, SHADOWS } from '../theme/Theme';
import { Ionicons } from '@expo/vector-icons';

export default function LoginScreen({ navigation }) {
  const { login } = useAuth();
  const { colors } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [focusEmail, setFocusEmail] = useState(false);
  const [focusPassword, setFocusPassword] = useState(false);

  const styles = createStyles(colors);

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert('Error', 'Please fill in all fields');
      return;
    }
    setLoading(true);
    try {
      await login(email, password);
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Login failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={styles.innerContainer} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.header}>
          <View style={styles.logoContainer}>
            <Ionicons name="flask" size={42} color={colors.primary} />
          </View>
          <Text style={styles.title}>LabFlow</Text>
          <Text style={styles.subtitle}>Smart Lab Management System</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardHeader}>Sign In</Text>
          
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
                placeholder="Enter password" 
                placeholderTextColor={colors.textDark}
                value={password} 
                onChangeText={setPassword} 
                secureTextEntry 
                onFocus={() => setFocusPassword(true)}
                onBlur={() => setFocusPassword(false)}
              />
            </View>
          </View>

          <TouchableOpacity style={styles.button} onPress={handleLogin} disabled={loading}>
            {loading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.buttonText}>Log In</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={styles.registerLink} onPress={() => navigation.navigate('Register')}>
            <Text style={styles.registerText}>Don't have an account? <Text style={styles.registerLinkHighlight}>Create one</Text></Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  innerContainer: { flex: 1, justifyContent: 'center', padding: SPACING.lg },
  header: { alignItems: 'center', marginBottom: SPACING.xl },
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
  button: {
    backgroundColor: colors.primary,
    borderRadius: ROUNDED.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: SPACING.md,
    ...SHADOWS.button,
  },
  buttonText: { color: colors.white, fontSize: 16, fontWeight: '700' },
  registerLink: { marginTop: SPACING.lg, alignItems: 'center' },
  registerText: { color: colors.textMuted, fontSize: 14 },
  registerLinkHighlight: { color: colors.primaryLight, fontWeight: '600' },
});