import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Alert,
  TextInput,
  Modal,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { userAPI, getErrorMessage } from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { SPACING, ROUNDED, SHADOWS } from '../theme/Theme';
import { Ionicons } from '@expo/vector-icons';
import LottieView from 'lottie-react-native';
import SuccessOverlay from '../components/SuccessOverlay';
import SkeletonCard from '../components/SkeletonCard';

export default function UsersScreen() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [filterRole, setFilterRole] = useState('all'); // all, admin, task_assigner, worker
  const [showSuccess, setShowSuccess] = useState(false);

  const [editModal, setEditModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState('');

  const { colors } = useTheme();
  const styles = createStyles(colors);

  useFocusEffect(
    useCallback(() => {
      loadUsers();
    }, [])
  );

  const loadUsers = async () => {
    try {
      const response = await userAPI.getAll();
      setUsers(response.data);
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to load users'));
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadUsers();
    setRefreshing(false);
  };

  const handleEdit = (user) => {
    setSelectedUser(user);
    setEditName(user.name);
    setEditEmail(user.email);
    setEditRole(user.role);
    setEditModal(true);
  };

  const handleSaveEdit = async () => {
    if (!editName || !editEmail) {
      Alert.alert('Error', 'Name and email are required');
      return;
    }
    try {
      const userId = selectedUser?._id || selectedUser?.id;
      await userAPI.update(userId, { name: editName, email: editEmail, role: editRole });
      setEditModal(false);
      setShowSuccess(true);
      loadUsers();
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to update user'));
    }
  };

  const handleToggleActive = async (user) => {
    try {
      const userId = user._id || user.id;
      await userAPI.update(userId, { is_active: !user.is_active });
      setShowSuccess(true);
      loadUsers();
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to toggle user status'));
    }
  };

  const handleDelete = (id, name) => {
    Alert.alert('Delete User', `Are you sure you want to delete ${name}? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await userAPI.delete(id);
            setShowSuccess(true);
            loadUsers();
          } catch (err) {
            Alert.alert('Error', getErrorMessage(err, 'Failed to delete user'));
          }
        },
      },
    ]);
  };

  const getRoleDetails = (role) => {
    switch (role) {
      case 'admin':
        return { color: colors.primaryLight, bg: colors.primaryMuted, label: 'ADMIN' };
      case 'task_assigner':
        return { color: colors.warningText, bg: colors.warningMuted, label: 'ASSIGNER' };
      case 'worker':
        return { color: colors.successText, bg: colors.successMuted, label: 'WORKER' };
      default:
        return { color: colors.textMuted, bg: colors.surfaceSubtle, label: role.toUpperCase() };
    }
  };

  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase());
    const matchesRole =
      filterRole === 'all' || u.role === filterRole;
    return matchesSearch && matchesRole;
  });

  return (
    <View style={styles.container}>
      {/* Search & Filter Header */}
      <View style={styles.searchSection}>
        <View style={styles.searchWrapper}>
          <Ionicons name="search-outline" size={18} color={colors.textDark} style={styles.searchIcon} />
          <TextInput
            style={styles.searchBar}
            placeholder="Search users by name or email..."
            placeholderTextColor={colors.textDark}
            value={search}
            onChangeText={setSearch}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={18} color={colors.textDark} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Filter Chips */}
        <View style={styles.filterRow}>
          {[
            { label: 'All Users', value: 'all' },
            { label: 'Admins', value: 'admin' },
            { label: 'Assigners', value: 'task_assigner' },
            { label: 'Workers', value: 'worker' },
          ].map((tab) => {
            const active = filterRole === tab.value;
            return (
              <TouchableOpacity
                key={tab.value}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilterRole(tab.value)}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {loading && !refreshing ? (
        <View style={{ paddingHorizontal: SPACING.lg, marginTop: SPACING.md }}>
          <SkeletonCard height={110} />
          <SkeletonCard height={110} />
          <SkeletonCard height={110} />
        </View>
      ) : (
        <FlatList
          data={filteredUsers}
          keyExtractor={(item) => (item._id || item.id || Math.random()).toString()}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const role = getRoleDetails(item.role);
            return (
              <View style={[styles.card, { borderTopColor: role.color }]}>
                <View style={styles.cardHeader}>
                  <View style={styles.avatar}>
                    <Ionicons name="person" size={20} color={role.color} />
                  </View>
                  <View style={styles.userInfo}>
                    <Text style={styles.userName}>{item.name}</Text>
                    <Text style={styles.userEmail}>{item.email}</Text>
                  </View>
                  <View style={[styles.roleBadge, { backgroundColor: role.bg }]}>
                    <Text style={[styles.roleText, { color: role.color }]}>{role.label}</Text>
                  </View>
                </View>

                {/* Status & Actions */}
                <View style={styles.actions}>
                  <View style={styles.statusIndicator}>
                    <View
                      style={[
                        styles.activeDot,
                        { backgroundColor: item.is_active ? colors.success : colors.danger },
                      ]}
                    />
                    <Text style={styles.activeText}>
                      {item.is_active ? 'Active Account' : 'Disabled'}
                    </Text>
                  </View>

                  <View style={styles.buttonGroup}>
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.editBtn]}
                      onPress={() => handleEdit(item)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="create-outline" size={14} color={colors.text} />
                      <Text style={styles.actionBtnText}>Edit</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.actionBtn,
                        item.is_active ? styles.disableBtn : styles.enableBtn,
                      ]}
                      onPress={() => handleToggleActive(item)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.actionBtnText,
                          { color: item.is_active ? colors.warningText : colors.successText },
                        ]}
                      >
                        {item.is_active ? 'Disable' : 'Enable'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.actionBtn, styles.deleteBtn]}
                      onPress={() => handleDelete(item._id || item.id, item.name)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="trash-outline" size={14} color={colors.dangerText} />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <LottieView
                source={require('../../assets/animations/empty_state.json')}
                style={{ width: 130, height: 130 }}
                autoPlay
                loop
              />
              <Text style={styles.empty}>No users found</Text>
            </View>
          }
        />
      )}

      {/* Edit Modal */}
      <Modal visible={editModal} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Edit User Profile</Text>
              <TouchableOpacity onPress={() => setEditModal(false)}>
                <Ionicons name="close" size={24} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.input}
              placeholder="Full Name"
              placeholderTextColor={colors.textDark}
              value={editName}
              onChangeText={setEditName}
            />

            <TextInput
              style={styles.input}
              placeholder="Email Address"
              placeholderTextColor={colors.textDark}
              value={editEmail}
              onChangeText={setEditEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />

            <Text style={styles.inputLabel}>Role Designation</Text>
            <View style={styles.roleSelection}>
              {['worker', 'task_assigner', 'admin'].map((r) => {
                const active = editRole === r;
                return (
                  <TouchableOpacity
                    key={r}
                    style={[styles.roleSelectChip, active && styles.roleSelectChipActive]}
                    onPress={() => setEditRole(r)}
                  >
                    <Text style={[styles.roleSelectText, active && styles.roleSelectTextActive]}>
                      {r.replace('_', ' ').toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.cancelBtn]}
                onPress={() => setEditModal(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.saveBtn]}
                onPress={handleSaveEdit}
              >
                <Text style={styles.saveBtnText}>Save User</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <SuccessOverlay
        visible={showSuccess}
        message="User Updated"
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
    searchSection: {
      paddingHorizontal: SPACING.lg,
      paddingTop: SPACING.md,
      paddingBottom: SPACING.xs,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderColor: colors.border,
    },
    searchWrapper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBg,
      borderRadius: ROUNDED.md,
      paddingHorizontal: SPACING.md,
      borderWidth: 1,
      borderColor: colors.border,
      height: 44,
    },
    searchIcon: {
      marginRight: SPACING.sm,
    },
    searchBar: {
      flex: 1,
      fontSize: 14,
      color: colors.text,
      fontWeight: '500',
    },
    filterRow: {
      flexDirection: 'row',
      gap: SPACING.xs,
      marginVertical: SPACING.sm,
    },
    filterChip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: ROUNDED.full,
      backgroundColor: colors.surfaceSubtle,
    },
    filterChipActive: {
      backgroundColor: colors.primary,
    },
    filterChipText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textMuted,
    },
    filterChipTextActive: {
      color: colors.white,
    },
    listContent: {
      paddingHorizontal: SPACING.lg,
      paddingTop: SPACING.md,
      paddingBottom: 110, // Avoid bottom tab overlap
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: ROUNDED.lg,
      padding: SPACING.md,
      marginBottom: SPACING.sm,
      borderWidth: 1,
      borderTopWidth: 2,
      borderColor: colors.border,
      ...SHADOWS.subtle,
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    avatar: {
      width: 42,
      height: 42,
      borderRadius: ROUNDED.md,
      backgroundColor: colors.surfaceSubtle,
      justifyContent: 'center',
      alignItems: 'center',
      marginRight: SPACING.md,
    },
    userInfo: {
      flex: 1,
    },
    userName: {
      fontSize: 15,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: -0.2,
    },
    userEmail: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
    },
    roleBadge: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: ROUNDED.full,
    },
    roleText: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.5,
    },
    actions: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: SPACING.md,
      paddingTop: SPACING.xs,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    statusIndicator: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    activeDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      marginRight: 6,
    },
    activeText: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textDark,
    },
    buttonGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: SPACING.xs,
    },
    actionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: ROUNDED.sm,
      gap: 4,
    },
    editBtn: {
      backgroundColor: colors.surfaceSubtle,
      borderWidth: 1,
      borderColor: colors.border,
    },
    disableBtn: {
      backgroundColor: colors.warningMuted,
    },
    enableBtn: {
      backgroundColor: colors.successMuted,
    },
    deleteBtn: {
      backgroundColor: colors.dangerMuted,
      paddingHorizontal: 8,
    },
    actionBtnText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.text,
    },
    emptyContainer: {
      alignItems: 'center',
      marginTop: SPACING.xl,
    },
    empty: {
      textAlign: 'center',
      color: colors.textMuted,
      fontSize: 13,
      marginTop: SPACING.sm,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.7)',
      justifyContent: 'flex-end',
    },
    modalContent: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: ROUNDED.xl,
      borderTopRightRadius: ROUNDED.xl,
      padding: SPACING.lg,
      borderWidth: 1,
      borderTopColor: colors.borderLight,
      borderColor: colors.border,
      paddingBottom: Platform.OS === 'ios' ? 40 : SPACING.lg,
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: SPACING.md,
    },
    modalTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: -0.3,
    },
    inputLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textMuted,
      marginTop: SPACING.xs,
      marginBottom: SPACING.xs,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    input: {
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: ROUNDED.md,
      padding: SPACING.md,
      color: colors.text,
      fontSize: 14,
      marginBottom: SPACING.sm,
    },
    roleSelection: {
      flexDirection: 'row',
      gap: SPACING.xs,
      marginBottom: SPACING.md,
    },
    roleSelectChip: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: ROUNDED.md,
      backgroundColor: colors.surfaceSubtle,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: colors.border,
    },
    roleSelectChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    roleSelectText: {
      fontSize: 10,
      fontWeight: '800',
      color: colors.textMuted,
    },
    roleSelectTextActive: {
      color: colors.white,
    },
    modalButtons: {
      flexDirection: 'row',
      gap: SPACING.sm,
      marginTop: SPACING.xs,
    },
    modalBtn: {
      flex: 1,
      paddingVertical: 12,
      borderRadius: ROUNDED.md,
      alignItems: 'center',
    },
    cancelBtn: {
      backgroundColor: colors.surfaceSubtle,
    },
    cancelBtnText: {
      color: colors.textMuted,
      fontWeight: '700',
      fontSize: 13,
    },
    saveBtn: {
      backgroundColor: colors.primary,
    },
    saveBtnText: {
      color: colors.white,
      fontWeight: '700',
      fontSize: 13,
    },
  });