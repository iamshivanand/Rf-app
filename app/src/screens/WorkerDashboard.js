import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { dashboardAPI, getErrorMessage } from '../services/api';
import { SPACING, ROUNDED, SHADOWS } from '../theme/Theme';
import { Ionicons } from '@expo/vector-icons';
import SkeletonCard from '../components/SkeletonCard';

export default function WorkerDashboard({ navigation }) {
  const { user } = useAuth();
  const { colors } = useTheme();
  const [stats, setStats] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      loadStats();
    }, [])
  );

  const loadStats = async () => {
    try {
      const res = await dashboardAPI.getStats();
      setStats(res.data);
    } catch (err) {
      if (!stats) Alert.alert('Error', getErrorMessage(err, 'Failed to load stats'));
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadStats();
    setRefreshing(false);
  };

  const menuItems = [
    {
      title: 'My Assigned Equipment',
      screen: 'Equipment',
      icon: 'cube-outline',
      badge: stats ? `${stats.myEquipment} Tools` : null,
      color: colors.success,
      desc: 'Tools and balances currently checked out by you',
    },
    {
      title: 'My Task Queue',
      screen: 'Tasks',
      icon: 'list-circle-outline',
      badge: stats ? `${stats.pendingTasks} Open` : null,
      color: colors.primary,
      desc: 'Execute jobs, submit progress, and complete tasks',
    },
    {
      title: 'Profile & Settings',
      screen: 'Profile',
      icon: 'person-outline',
      color: colors.info,
      desc: 'Update password, toggle theme and account status',
    },
  ];

  const styles = createStyles(colors);

  const totalTasks = stats ? (stats.pendingTasks || 0) + (stats.inProgressTasks || 0) + (stats.completedTasks || 0) : 0;
  const completionRate = totalTasks > 0 ? Math.round(((stats.completedTasks || 0) / totalTasks) * 100) : 100;

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Sticky Top Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.welcome}>LAB WORKBENCH</Text>
          <Text style={styles.userName}>{user?.name || 'Lab Operator'}</Text>
          <View style={styles.roleContainer}>
            <View style={[styles.statusDot, { backgroundColor: colors.success }]} />
            <Text style={styles.roleText}>LAB WORKER</Text>
          </View>
        </View>
        <TouchableOpacity
          style={styles.profileBtn}
          onPress={() => navigation.navigate('Profile')}
          activeOpacity={0.8}
        >
          <Ionicons name="person-outline" size={20} color={colors.primaryLight} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        {/* Section Header */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>My Station Status</Text>
          <Text style={styles.sectionBadge}>{completionRate}% DONE</Text>
        </View>

        {loading && !stats ? (
          <View style={{ paddingHorizontal: SPACING.lg }}>
            <SkeletonCard height={90} />
            <SkeletonCard height={90} />
          </View>
        ) : stats ? (
          /* 2x2 Bento Metric Grid */
          <View style={styles.bentoGrid}>
            {/* Card 1: My Tools */}
            <TouchableOpacity
              style={[styles.bentoCard, { borderTopColor: colors.success }]}
              onPress={() => navigation.navigate('Equipment')}
              activeOpacity={0.85}
            >
              <View style={styles.bentoTop}>
                <Text style={styles.bentoLabel}>MY TOOLS</Text>
                <View style={[styles.miniIcon, { backgroundColor: colors.successMuted }]}>
                  <Ionicons name="hardware-chip" size={15} color={colors.successText} />
                </View>
              </View>
              <Text style={styles.bentoValue}>{stats.myEquipment}</Text>
              <Text style={styles.bentoSub}>Allocated to you</Text>
            </TouchableOpacity>

            {/* Card 2: Pending Tasks */}
            <TouchableOpacity
              style={[styles.bentoCard, { borderTopColor: colors.warning }]}
              onPress={() => navigation.navigate('Tasks')}
              activeOpacity={0.85}
            >
              <View style={styles.bentoTop}>
                <Text style={styles.bentoLabel}>QUEUE</Text>
                <View style={[styles.miniIcon, { backgroundColor: colors.warningMuted }]}>
                  <Ionicons name="hourglass" size={15} color={colors.warningText} />
                </View>
              </View>
              <Text style={styles.bentoValue}>{stats.pendingTasks}</Text>
              <Text style={styles.bentoSub}>Ready to start</Text>
            </TouchableOpacity>

            {/* Card 3: In Progress */}
            <TouchableOpacity
              style={[styles.bentoCard, { borderTopColor: colors.primary }]}
              onPress={() => navigation.navigate('Tasks')}
              activeOpacity={0.85}
            >
              <View style={styles.bentoTop}>
                <Text style={styles.bentoLabel}>IN PROGRESS</Text>
                <View style={[styles.miniIcon, { backgroundColor: colors.primaryMuted }]}>
                  <Ionicons name="play" size={15} color={colors.primaryLight} />
                </View>
              </View>
              <Text style={styles.bentoValue}>{stats.inProgressTasks}</Text>
              <Text style={styles.bentoSub}>Active now</Text>
            </TouchableOpacity>

            {/* Card 4: Done */}
            <TouchableOpacity
              style={[styles.bentoCard, { borderTopColor: colors.info }]}
              onPress={() => navigation.navigate('Tasks')}
              activeOpacity={0.85}
            >
              <View style={styles.bentoTop}>
                <Text style={styles.bentoLabel}>RESOLVED</Text>
                <View style={[styles.miniIcon, { backgroundColor: colors.infoMuted }]}>
                  <Ionicons name="checkmark-done" size={15} color={colors.infoText} />
                </View>
              </View>
              <Text style={styles.bentoValue}>{stats.completedTasks}</Text>
              <Text style={styles.bentoSub}>Completed jobs</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Action Operations */}
        <View style={[styles.sectionHeader, { marginTop: SPACING.lg }]}>
          <Text style={styles.sectionTitle}>Workbench Navigation</Text>
        </View>

        <View style={styles.actionList}>
          {menuItems.map((item) => (
            <TouchableOpacity
              key={item.screen}
              style={styles.actionCard}
              onPress={() => navigation.navigate(item.screen)}
              activeOpacity={0.8}
            >
              <View style={[styles.actionIconContainer, { backgroundColor: `${item.color}18`, borderColor: `${item.color}33` }]}>
                <Ionicons name={item.icon} size={22} color={item.color} />
              </View>
              <View style={styles.actionContent}>
                <View style={styles.actionTitleRow}>
                  <Text style={styles.actionTitle}>{item.title}</Text>
                  {item.badge && (
                    <View style={styles.actionBadge}>
                      <Text style={styles.actionBadgeText}>{item.badge}</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.actionDesc}>{item.desc}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textDark} />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    container: {
      flex: 1,
    },
    scrollContent: {
      paddingBottom: 90,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: SPACING.lg,
      paddingTop: SPACING.md,
      paddingBottom: SPACING.md,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderColor: colors.border,
    },
    headerLeft: {
      flex: 1,
    },
    welcome: {
      fontSize: 11,
      letterSpacing: 1.2,
      fontWeight: '700',
      color: colors.successText,
      marginBottom: 2,
    },
    userName: {
      fontSize: 22,
      fontWeight: '800',
      letterSpacing: -0.5,
      color: colors.text,
    },
    roleContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 4,
    },
    statusDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      marginRight: 6,
    },
    roleText: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 1,
      color: colors.textMuted,
    },
    profileBtn: {
      width: 42,
      height: 42,
      borderRadius: ROUNDED.md,
      backgroundColor: colors.surfaceElevated,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: colors.borderLight,
      marginRight: 50,
    },
    sectionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: SPACING.lg,
      marginTop: SPACING.lg,
      marginBottom: SPACING.sm,
    },
    sectionTitle: {
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 1.2,
      color: colors.textMuted,
      textTransform: 'uppercase',
    },
    sectionBadge: {
      fontSize: 9,
      fontWeight: '800',
      letterSpacing: 1,
      color: colors.successText,
      backgroundColor: colors.successMuted,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: ROUNDED.xs,
    },
    bentoGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      paddingHorizontal: SPACING.lg,
      rowGap: SPACING.sm,
    },
    bentoCard: {
      backgroundColor: colors.surface,
      width: '48%',
      padding: SPACING.md,
      borderRadius: ROUNDED.lg,
      borderWidth: 1,
      borderTopWidth: 2,
      borderColor: colors.border,
      ...SHADOWS.subtle,
    },
    bentoTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: SPACING.xs,
    },
    bentoLabel: {
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.8,
      color: colors.textDark,
    },
    miniIcon: {
      width: 26,
      height: 26,
      borderRadius: ROUNDED.xs,
      justifyContent: 'center',
      alignItems: 'center',
    },
    bentoValue: {
      fontSize: 26,
      fontWeight: '800',
      letterSpacing: -0.8,
      color: colors.text,
    },
    bentoSub: {
      fontSize: 11,
      fontWeight: '500',
      color: colors.textMuted,
      marginTop: 2,
    },
    actionList: {
      paddingHorizontal: SPACING.lg,
      gap: SPACING.sm,
      marginTop: SPACING.xs,
    },
    actionCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: ROUNDED.lg,
      borderWidth: 1,
      borderTopColor: colors.borderLight,
      borderColor: colors.border,
      padding: SPACING.md,
      ...SHADOWS.subtle,
    },
    actionIconContainer: {
      width: 46,
      height: 46,
      borderRadius: ROUNDED.md,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      marginRight: SPACING.md,
    },
    actionContent: {
      flex: 1,
    },
    actionTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingRight: SPACING.xs,
    },
    actionTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
      letterSpacing: -0.2,
    },
    actionBadge: {
      backgroundColor: colors.surfaceSubtle,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: ROUNDED.xs,
    },
    actionBadgeText: {
      fontSize: 10,
      fontWeight: '700',
      color: colors.textMuted,
    },
    actionDesc: {
      fontSize: 12,
      fontWeight: '400',
      color: colors.textMuted,
      marginTop: 2,
    },
  });