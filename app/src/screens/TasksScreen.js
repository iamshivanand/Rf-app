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
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { taskAPI, userAPI, getErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { SPACING, ROUNDED, SHADOWS } from '../theme/Theme';
import { Ionicons } from '@expo/vector-icons';
import LottieView from 'lottie-react-native';
import SuccessOverlay from '../components/SuccessOverlay';
import SkeletonCard from '../components/SkeletonCard';

export default function TasksScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const [tasks, setTasks] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all'); // all, pending, in_progress, completed
  const [showSuccess, setShowSuccess] = useState(false);

  const [createModal, setCreateModal] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('medium');
  const [selectedWorker, setSelectedWorker] = useState(null);

  const [editModal, setEditModal] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const styles = createStyles(colors);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [])
  );

  const loadData = async () => {
    try {
      const canFetchUsers = user?.role === 'admin' || user?.role === 'task_assigner';
      const promises = [taskAPI.getAll({ limit: 200 })];
      if (canFetchUsers) promises.push(userAPI.getAll({ role: 'worker' }));

      const [taskRes, usersRes] = await Promise.all(promises);
      setTasks(taskRes.data.data || taskRes.data);
      if (usersRes) setWorkers(usersRes.data);
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to load tasks'));
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const handleCreate = async () => {
    if (!title || !selectedWorker) {
      Alert.alert('Error', 'Title and assigned worker are required');
      return;
    }
    try {
      await taskAPI.create({
        title,
        description,
        priority,
        assigned_to: selectedWorker._id || selectedWorker.id,
      });
      setCreateModal(false);
      setTitle('');
      setDescription('');
      setSelectedWorker(null);
      setShowSuccess(true);
      loadData();
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to create task'));
    }
  };

  const handleEdit = (task) => {
    setEditItem(task);
    setEditTitle(task.title);
    setEditDesc(task.description || '');
    setEditModal(true);
  };

  const handleSaveEdit = async () => {
    if (!editTitle) {
      Alert.alert('Error', 'Title is required');
      return;
    }
    try {
      await taskAPI.update(editItem._id || editItem.id, {
        title: editTitle,
        description: editDesc,
      });
      setEditModal(false);
      setShowSuccess(true);
      loadData();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.error || 'Failed to update task');
    }
  };

  const handleDelete = (task) => {
    Alert.alert('Delete Task', `Are you sure you want to delete "${task.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await taskAPI.delete(task._id || task.id);
            setShowSuccess(true);
            loadData();
          } catch (err) {
            Alert.alert('Error', getErrorMessage(err, 'Failed to delete task'));
          }
        },
      },
    ]);
  };

  const handleStatusUpdate = async (task, newStatus) => {
    try {
      await taskAPI.updateStatus(task._id || task.id, { status: newStatus });
      setShowSuccess(true);
      loadData();
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to update status'));
    }
  };

  const getStatusDetails = (status) => {
    switch (status) {
      case 'pending':
        return {
          color: colors.warningText,
          bg: colors.warningMuted,
          label: 'PENDING',
          dot: colors.warning,
        };
      case 'in_progress':
        return {
          color: colors.primaryLight,
          bg: colors.primaryMuted,
          label: 'IN PROGRESS',
          dot: colors.primary,
        };
      case 'completed':
        return {
          color: colors.successText,
          bg: colors.successMuted,
          label: 'COMPLETED',
          dot: colors.success,
        };
      default:
        return {
          color: colors.textMuted,
          bg: colors.surfaceSubtle,
          label: status.toUpperCase(),
          dot: colors.textDark,
        };
    }
  };

  const getPriorityColor = (p) => {
    switch (p?.toLowerCase()) {
      case 'high':
        return colors.danger;
      case 'medium':
        return colors.warning;
      case 'low':
        return colors.textDark;
      default:
        return colors.textDark;
    }
  };

  const canCreate = user?.role === 'admin' || user?.role === 'task_assigner';
  const isWorker = user?.role === 'worker';

  const filteredTasks = tasks.filter((t) => {
    const matchesSearch =
      t.title.toLowerCase().includes(search.toLowerCase()) ||
      (t.description && t.description.toLowerCase().includes(search.toLowerCase()));
    const matchesStatus =
      filterStatus === 'all' || t.status === filterStatus;
    return matchesSearch && matchesStatus;
  });

  return (
    <View style={styles.container}>
      {/* Search & Status Filter */}
      <View style={styles.searchSection}>
        <View style={styles.searchWrapper}>
          <Ionicons name="search-outline" size={18} color={colors.textDark} style={styles.searchIcon} />
          <TextInput
            style={styles.searchBar}
            placeholder="Search tasks..."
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

        {/* Filter Row */}
        <View style={styles.filterRow}>
          {[
            { label: 'All', value: 'all' },
            { label: 'Pending', value: 'pending' },
            { label: 'Active', value: 'in_progress' },
            { label: 'Done', value: 'completed' },
          ].map((tab) => {
            const active = filterStatus === tab.value;
            return (
              <TouchableOpacity
                key={tab.value}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilterStatus(tab.value)}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {canCreate && (
        <TouchableOpacity style={styles.addButton} onPress={() => setCreateModal(true)} activeOpacity={0.85}>
          <Ionicons name="add-circle" size={18} color={colors.white} style={{ marginRight: 6 }} />
          <Text style={styles.addButtonText}>Dispatch New Task</Text>
        </TouchableOpacity>
      )}

      {loading && !refreshing ? (
        <View style={{ paddingHorizontal: SPACING.lg, marginTop: SPACING.md }}>
          <SkeletonCard height={130} />
          <SkeletonCard height={130} />
          <SkeletonCard height={130} />
        </View>
      ) : (
        <FlatList
          data={filteredTasks}
          keyExtractor={(item) => (item._id || item.id || Math.random()).toString()}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const status = getStatusDetails(item.status);
            const isCompleted = item.status === 'completed';
            const isAssignedToMe = (item.assigned_to?._id || item.assigned_to?.id || item.assigned_to) === (user?._id || user?.id);

            return (
              <View style={[styles.card, { borderTopColor: status.dot }]}>
                {/* Header */}
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1, paddingRight: SPACING.sm }}>
                    <View style={styles.titleRow}>
                      <Text style={[styles.cardTitle, isCompleted && styles.completedTitle]}>
                        {item.title}
                      </Text>
                      {item.priority ? (
                        <View
                          style={[
                            styles.priorityBadge,
                            {
                              backgroundColor: `${getPriorityColor(item.priority)}18`,
                              borderColor: `${getPriorityColor(item.priority)}40`,
                            },
                          ]}
                        >
                          <Text style={[styles.priorityText, { color: getPriorityColor(item.priority) }]}>
                            {item.priority.toUpperCase()}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: status.bg }]}>
                    <View style={[styles.statusDot, { backgroundColor: status.dot }]} />
                    <Text style={[styles.statusText, { color: status.color }]}>{status.label}</Text>
                  </View>
                </View>

                {item.description ? (
                  <Text style={styles.desc} numberOfLines={2}>
                    {item.description}
                  </Text>
                ) : null}

                {/* Operator info */}
                <View style={styles.metaContainer}>
                  <View style={styles.metaLeft}>
                    <Ionicons name="person-circle-outline" size={16} color={colors.primaryLight} />
                    <Text style={styles.metaText}>
                      Operator:{' '}
                      <Text style={styles.metaHighlight}>
                        {item.assigned_to?.name || (isWorker ? 'You' : 'Unassigned')}
                      </Text>
                    </Text>
                  </View>
                  {item.due_date && (
                    <Text style={styles.dueDate}>
                      Due {new Date(item.due_date).toLocaleDateString()}
                    </Text>
                  )}
                </View>

                {/* Quick Interactive Actions */}
                <View style={styles.actions}>
                  {isWorker && isAssignedToMe && item.status === 'pending' && (
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.primaryActionBtn]}
                      onPress={() => handleStatusUpdate(item, 'in_progress')}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="play" size={14} color={colors.white} />
                      <Text style={[styles.actionText, { color: colors.white }]}>Start Job</Text>
                    </TouchableOpacity>
                  )}

                  {isWorker && isAssignedToMe && item.status === 'in_progress' && (
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.successActionBtn]}
                      onPress={() => handleStatusUpdate(item, 'completed')}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="checkmark" size={14} color={colors.white} />
                      <Text style={[styles.actionText, { color: colors.white }]}>Mark Complete</Text>
                    </TouchableOpacity>
                  )}

                  {canCreate && !isCompleted && (
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.editBtn]}
                      onPress={() => handleEdit(item)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="create-outline" size={14} color={colors.text} />
                      <Text style={styles.actionText}>Edit</Text>
                    </TouchableOpacity>
                  )}

                  {canCreate && (
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.deleteBtn]}
                      onPress={() => handleDelete(item)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="trash-outline" size={14} color={colors.dangerText} />
                    </TouchableOpacity>
                  )}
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
              <Text style={styles.empty}>No tasks found</Text>
            </View>
          }
        />
      )}

      {/* Create Task Modal */}
      <Modal visible={createModal} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Dispatch New Task</Text>
              <TouchableOpacity onPress={() => setCreateModal(false)}>
                <Ionicons name="close" size={24} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.input}
              placeholder="Task Title (e.g. Calibrate Spectrophotometer)"
              placeholderTextColor={colors.textDark}
              value={title}
              onChangeText={setTitle}
            />

            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Job instructions and notes..."
              placeholderTextColor={colors.textDark}
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
            />

            {/* Priority Selection */}
            <Text style={styles.inputLabel}>Priority Level</Text>
            <View style={styles.priorityRow}>
              {['low', 'medium', 'high'].map((p) => {
                const active = priority === p;
                return (
                  <TouchableOpacity
                    key={p}
                    style={[styles.priorityChip, active && { backgroundColor: colors.primary }]}
                    onPress={() => setPriority(p)}
                  >
                    <Text style={[styles.priorityChipText, active && { color: colors.white }]}>
                      {p.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Worker Selection */}
            <Text style={styles.inputLabel}>Assign to Worker</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.workerScroll}>
              {workers.map((w) => {
                const selected = (selectedWorker?._id || selectedWorker?.id) === (w._id || w.id);
                return (
                  <TouchableOpacity
                    key={(w._id || w.id).toString()}
                    style={[styles.workerChip, selected && styles.workerChipSelected]}
                    onPress={() => setSelectedWorker(w)}
                  >
                    <Ionicons
                      name="person"
                      size={14}
                      color={selected ? colors.white : colors.primaryLight}
                      style={{ marginRight: 6 }}
                    />
                    <Text style={[styles.workerChipText, selected && { color: colors.white }]}>
                      {w.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.cancelBtn]}
                onPress={() => setCreateModal(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.saveBtn]}
                onPress={handleCreate}
              >
                <Text style={styles.saveBtnText}>Dispatch Task</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Edit Task Modal */}
      <Modal visible={editModal} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Edit Task</Text>
              <TouchableOpacity onPress={() => setEditModal(false)}>
                <Ionicons name="close" size={24} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.input}
              placeholder="Task Title"
              placeholderTextColor={colors.textDark}
              value={editTitle}
              onChangeText={setEditTitle}
            />

            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Description"
              placeholderTextColor={colors.textDark}
              value={editDesc}
              onChangeText={setEditDesc}
              multiline
              numberOfLines={3}
            />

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
                <Text style={styles.saveBtnText}>Save Changes</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <SuccessOverlay
        visible={showSuccess}
        message="Task List Updated"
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
    addButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
      marginHorizontal: SPACING.lg,
      marginTop: SPACING.md,
      marginBottom: SPACING.xs,
      paddingVertical: 12,
      borderRadius: ROUNDED.md,
      ...SHADOWS.button,
    },
    addButtonText: {
      color: colors.white,
      fontWeight: '700',
      fontSize: 14,
    },
    listContent: {
      paddingHorizontal: SPACING.lg,
      paddingTop: SPACING.sm,
      paddingBottom: 110, // Clearance for Bottom Tab Bar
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
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
    },
    cardTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: -0.3,
    },
    completedTitle: {
      textDecorationLine: 'line-through',
      color: colors.textDark,
    },
    priorityBadge: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: ROUNDED.xs,
      borderWidth: 1,
    },
    priorityText: {
      fontSize: 9,
      fontWeight: '800',
      letterSpacing: 0.5,
    },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: ROUNDED.full,
    },
    statusDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      marginRight: 5,
    },
    statusText: {
      fontSize: 9,
      fontWeight: '800',
      letterSpacing: 0.5,
    },
    desc: {
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: SPACING.xs,
      lineHeight: 18,
    },
    metaContainer: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: colors.surfaceSubtle,
      borderRadius: ROUNDED.sm,
      paddingHorizontal: SPACING.sm,
      paddingVertical: 6,
      marginTop: SPACING.sm,
    },
    metaLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    metaText: {
      fontSize: 12,
      color: colors.textMuted,
    },
    metaHighlight: {
      fontWeight: '700',
      color: colors.text,
    },
    dueDate: {
      fontSize: 10,
      color: colors.textDark,
      fontWeight: '600',
    },
    actions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      alignItems: 'center',
      gap: SPACING.xs,
      marginTop: SPACING.md,
      paddingTop: SPACING.xs,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    actionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: ROUNDED.sm,
      gap: 4,
    },
    editBtn: {
      backgroundColor: colors.surfaceSubtle,
      borderWidth: 1,
      borderColor: colors.border,
    },
    primaryActionBtn: {
      backgroundColor: colors.primary,
    },
    successActionBtn: {
      backgroundColor: colors.success,
    },
    deleteBtn: {
      backgroundColor: colors.dangerMuted,
      paddingHorizontal: 8,
    },
    actionText: {
      fontSize: 12,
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
    textArea: {
      height: 75,
      textAlignVertical: 'top',
    },
    priorityRow: {
      flexDirection: 'row',
      gap: SPACING.sm,
      marginBottom: SPACING.md,
    },
    priorityChip: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: ROUNDED.sm,
      backgroundColor: colors.surfaceSubtle,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: colors.border,
    },
    priorityChipText: {
      fontSize: 11,
      fontWeight: '800',
      color: colors.textMuted,
    },
    workerScroll: {
      marginBottom: SPACING.md,
    },
    workerChip: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceSubtle,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: ROUNDED.full,
      marginRight: SPACING.xs,
      borderWidth: 1,
      borderColor: colors.border,
    },
    workerChipSelected: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    workerChipText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.text,
    },
    modalButtons: {
      flexDirection: 'row',
      gap: SPACING.sm,
      marginTop: SPACING.sm,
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
