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
import { equipmentAPI, userAPI, getErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { SPACING, ROUNDED, SHADOWS } from '../theme/Theme';
import { Ionicons } from '@expo/vector-icons';
import LottieView from 'lottie-react-native';
import SuccessOverlay from '../components/SuccessOverlay';
import SkeletonCard from '../components/SkeletonCard';

export default function EquipmentScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const [equipment, setEquipment] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all'); // all, available, assigned
  const [showSuccess, setShowSuccess] = useState(false);

  const [addModal, setAddModal] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [serialNo, setSerialNo] = useState('');

  const [assignModal, setAssignModal] = useState(false);
  const [selectedEquipment, setSelectedEquipment] = useState(null);

  const [editModal, setEditModal] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editSerial, setEditSerial] = useState('');

  const styles = createStyles(colors);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [])
  );

  const loadData = async () => {
    try {
      const canFetchUsers = user.role === 'admin' || user.role === 'task_assigner';
      const promises = [equipmentAPI.getAll({ limit: 200 })];
      if (canFetchUsers) promises.push(userAPI.getAll({ role: 'worker' }));

      const [equipRes, usersRes] = await Promise.all(promises);
      setEquipment(equipRes.data.data || equipRes.data);
      if (usersRes) setWorkers(usersRes.data);
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to load data'));
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const handleAdd = async () => {
    if (!name || !serialNo) {
      Alert.alert('Error', 'Name and serial number required');
      return;
    }
    try {
      await equipmentAPI.create({ name, description, serial_no: serialNo });
      setAddModal(false);
      setName('');
      setDescription('');
      setSerialNo('');
      setShowSuccess(true);
      loadData();
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to add equipment'));
    }
  };

  const handleAssign = async (workerId) => {
    if (!selectedEquipment) return;
    try {
      await equipmentAPI.assign(selectedEquipment._id, { assigned_to: workerId });
      setAssignModal(false);
      setSelectedEquipment(null);
      setShowSuccess(true);
      loadData();
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to assign'));
    }
  };

  const handleReturn = async (id) => {
    try {
      await equipmentAPI.return(id);
      setShowSuccess(true);
      loadData();
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to return'));
    }
  };

  const handleEdit = (item) => {
    setEditItem(item);
    setEditName(item.name);
    setEditDesc(item.description || '');
    setEditSerial(item.serial_no);
    setEditModal(true);
  };

  const handleSaveEdit = async () => {
    if (!editName || !editSerial) {
      Alert.alert('Error', 'Name and serial number required');
      return;
    }
    try {
      await equipmentAPI.update(editItem._id, {
        name: editName,
        description: editDesc,
        serial_no: editSerial,
      });
      setEditModal(false);
      setEditItem(null);
      setShowSuccess(true);
      loadData();
    } catch (err) {
      Alert.alert('Error', getErrorMessage(err, 'Failed to update equipment'));
    }
  };

  const handleDelete = (id) => {
    Alert.alert('Retire Equipment', 'Are you sure you want to retire this tool?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Retire',
        style: 'destructive',
        onPress: async () => {
          try {
            await equipmentAPI.delete(id);
            setShowSuccess(true);
            loadData();
          } catch (err) {
            Alert.alert('Error', getErrorMessage(err, 'Failed to retire equipment'));
          }
        },
      },
    ]);
  };

  const canAddAssign = user?.role === 'admin' || user?.role === 'task_assigner';

  const filteredEquipment = equipment.filter((e) => {
    const matchesSearch =
      e.name.toLowerCase().includes(search.toLowerCase()) ||
      e.serial_no.toLowerCase().includes(search.toLowerCase());
    const matchesStatus =
      filterStatus === 'all' || e.status === filterStatus;
    return matchesSearch && matchesStatus;
  });

  return (
    <View style={styles.container}>
      {/* Search & Filter Header */}
      <View style={styles.searchSection}>
        <View style={styles.searchWrapper}>
          <Ionicons name="search-outline" size={18} color={colors.textDark} style={styles.searchIcon} />
          <TextInput
            style={styles.searchBar}
            placeholder="Search tool by name or serial..."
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
            { label: 'All Tools', value: 'all' },
            { label: 'Available', value: 'available' },
            { label: 'In Use', value: 'assigned' },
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

      {canAddAssign && (
        <TouchableOpacity style={styles.addButton} onPress={() => setAddModal(true)} activeOpacity={0.85}>
          <Ionicons name="add-circle" size={18} color={colors.white} style={{ marginRight: 6 }} />
          <Text style={styles.addButtonText}>Register New Tool</Text>
        </TouchableOpacity>
      )}

      {loading && !refreshing ? (
        <View style={{ paddingHorizontal: SPACING.lg, marginTop: SPACING.md }}>
          <SkeletonCard height={120} />
          <SkeletonCard height={120} />
          <SkeletonCard height={120} />
        </View>
      ) : (
        <FlatList
          data={filteredEquipment}
          keyExtractor={(item) => (item._id || item.id || Math.random()).toString()}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const isAvailable = item.status === 'available';
            return (
              <View style={[styles.card, { borderTopColor: isAvailable ? colors.success : colors.warning }]}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1, paddingRight: SPACING.sm }}>
                    <Text style={styles.cardTitle}>{item.name}</Text>
                    <View style={styles.metaRow}>
                      <Ionicons name="barcode-outline" size={13} color={colors.textDark} />
                      <Text style={styles.serial}>SN: {item.serial_no}</Text>
                    </View>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      {
                        backgroundColor: isAvailable ? colors.successMuted : colors.warningMuted,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.statusDot,
                        { backgroundColor: isAvailable ? colors.successText : colors.warningText },
                      ]}
                    />
                    <Text
                      style={[
                        styles.statusText,
                        { color: isAvailable ? colors.successText : colors.warningText },
                      ]}
                    >
                      {item.status.toUpperCase()}
                    </Text>
                  </View>
                </View>

                {item.description ? (
                  <Text style={styles.desc} numberOfLines={2}>
                    {item.description}
                  </Text>
                ) : null}

                {item.assigned_to?.name ? (
                  <View style={styles.assignedContainer}>
                    <View style={styles.assignedLeft}>
                      <Ionicons name="person-outline" size={14} color={colors.primaryLight} />
                      <Text style={styles.assignedText}>
                        Assigned: <Text style={styles.assignedName}>{item.assigned_to.name}</Text>
                      </Text>
                    </View>
                    {item.assigned_date && (
                      <Text style={styles.date}>
                        {new Date(item.assigned_date).toLocaleDateString()}
                      </Text>
                    )}
                  </View>
                ) : null}

                {/* Actions */}
                <View style={styles.actions}>
                  {canAddAssign && (
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.editBtn]}
                      onPress={() => handleEdit(item)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="create-outline" size={15} color={colors.text} />
                      <Text style={styles.actionText}>Edit</Text>
                    </TouchableOpacity>
                  )}
                  {canAddAssign && isAvailable && (
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.primaryActionBtn]}
                      onPress={() => {
                        setSelectedEquipment(item);
                        setAssignModal(true);
                      }}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="person-add-outline" size={15} color={colors.white} />
                      <Text style={[styles.actionText, { color: colors.white }]}>Assign</Text>
                    </TouchableOpacity>
                  )}
                  {canAddAssign && !isAvailable && (
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.warningActionBtn]}
                      onPress={() => handleReturn(item._id || item.id)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="enter-outline" size={15} color={colors.white} />
                      <Text style={[styles.actionText, { color: colors.white }]}>Return</Text>
                    </TouchableOpacity>
                  )}
                  {user.role === 'admin' && (
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.deleteBtn]}
                      onPress={() => handleDelete(item._id || item.id)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="trash-outline" size={15} color={colors.dangerText} />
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
              <Text style={styles.empty}>No tools found matching criteria</Text>
            </View>
          }
        />
      )}

      {/* Add Modal */}
      <Modal visible={addModal} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Register New Tool</Text>
              <TouchableOpacity onPress={() => setAddModal(false)}>
                <Ionicons name="close" size={24} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.input}
              placeholder="Equipment Name (e.g. Centrifuge 5424 R)"
              placeholderTextColor={colors.textDark}
              value={name}
              onChangeText={setName}
            />
            <TextInput
              style={styles.input}
              placeholder="Serial Number (e.g. CF-2026-X1)"
              placeholderTextColor={colors.textDark}
              value={serialNo}
              onChangeText={setSerialNo}
            />
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Technical specifications or notes..."
              placeholderTextColor={colors.textDark}
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
            />

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.cancelBtn]}
                onPress={() => setAddModal(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.saveBtn]}
                onPress={handleAdd}
              >
                <Text style={styles.saveBtnText}>Save Tool</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Edit Modal */}
      <Modal visible={editModal} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Edit Tool</Text>
              <TouchableOpacity onPress={() => setEditModal(false)}>
                <Ionicons name="close" size={24} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.input}
              placeholder="Equipment Name"
              placeholderTextColor={colors.textDark}
              value={editName}
              onChangeText={setEditName}
            />
            <TextInput
              style={styles.input}
              placeholder="Serial Number"
              placeholderTextColor={colors.textDark}
              value={editSerial}
              onChangeText={setEditSerial}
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

      {/* Assign Modal */}
      <Modal visible={assignModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Assign to Operator</Text>
              <TouchableOpacity onPress={() => setAssignModal(false)}>
                <Ionicons name="close" size={24} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={styles.assignSubtitle}>
              Tool: <Text style={{ fontWeight: '700', color: colors.text }}>{selectedEquipment?.name}</Text>
            </Text>

            <FlatList
              data={workers}
              keyExtractor={(item) => (item._id || item.id).toString()}
              style={{ maxHeight: 280, marginVertical: SPACING.md }}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.workerItem}
                  onPress={() => handleAssign(item._id || item.id)}
                  activeOpacity={0.8}
                >
                  <View style={styles.workerAvatar}>
                    <Ionicons name="person" size={18} color={colors.primaryLight} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.workerName}>{item.name}</Text>
                    <Text style={styles.workerEmail}>{item.email}</Text>
                  </View>
                  <Ionicons name="arrow-forward" size={18} color={colors.primaryLight} />
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <Text style={styles.empty}>No active lab workers found</Text>
              }
            />

            <TouchableOpacity
              style={[styles.modalBtn, styles.cancelBtn, { marginTop: SPACING.xs }]}
              onPress={() => setAssignModal(false)}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <SuccessOverlay
        visible={showSuccess}
        message="Inventory Updated"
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
      paddingBottom: 110, // Avoid bottom tab overlay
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
    cardTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: -0.3,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 3,
      gap: 4,
    },
    serial: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textDark,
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
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.5,
    },
    desc: {
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: SPACING.xs,
      lineHeight: 18,
    },
    assignedContainer: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: colors.surfaceSubtle,
      borderRadius: ROUNDED.sm,
      paddingHorizontal: SPACING.sm,
      paddingVertical: 6,
      marginTop: SPACING.sm,
    },
    assignedLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    assignedText: {
      fontSize: 12,
      color: colors.textMuted,
    },
    assignedName: {
      fontWeight: '700',
      color: colors.text,
    },
    date: {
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
    warningActionBtn: {
      backgroundColor: colors.warning,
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
    assignSubtitle: {
      fontSize: 13,
      color: colors.textMuted,
      marginBottom: SPACING.sm,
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
    workerItem: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceSubtle,
      padding: SPACING.md,
      borderRadius: ROUNDED.md,
      marginBottom: SPACING.xs,
    },
    workerAvatar: {
      width: 36,
      height: 36,
      borderRadius: ROUNDED.sm,
      backgroundColor: colors.primaryMuted,
      justifyContent: 'center',
      alignItems: 'center',
      marginRight: SPACING.md,
    },
    workerName: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
    },
    workerEmail: {
      fontSize: 12,
      color: colors.textMuted,
    },
  });
