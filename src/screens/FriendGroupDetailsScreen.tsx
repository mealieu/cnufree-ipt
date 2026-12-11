import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  ActivityIndicator,
  Platform,
  StatusBar as RNStatusBar,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Svg, { Path } from 'react-native-svg';
import { COLORS } from '../constants/colors';
import { FONTS } from '../constants/typography';
import { BottomNavBar } from '../components/navigation/BottomNavBar';
import { FriendGroup, FriendGroupItem, Friend } from '../types/friends';
import { TabId } from '../types/navigation';
import { friendsService } from '../services/friendsService';

interface FriendGroupDetailsScreenProps {
  group: FriendGroup;
  connectedFriends?: Friend[];
  existingGroupNames?: string[];
  onGroupUpdated?: (updatedGroup: FriendGroupItem) => void;
  onGroupDeleted?: (deletedGroupId: string, deletedName?: string) => void;
  onNavigateTab?: (tab: TabId) => void;
  notificationBadgeCount?: number;
  onBack: () => void;
}

export const FriendGroupDetailsScreen: React.FC<FriendGroupDetailsScreenProps> = ({ 
  group, 
  connectedFriends = [],
  existingGroupNames = [],
  onGroupUpdated,
  onGroupDeleted,
  onNavigateTab,
  notificationBadgeCount = 0,
  onBack 
}) => {
  const [groupName, setGroupName] = useState(group.name);
  const [members, setMembers] = useState<Friend[]>(group.members);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Modal States
  const [isRenameModalVisible, setRenameModalVisible] = useState(false);
  const [renameInput, setRenameInput] = useState(groupName);
  const [renameError, setRenameError] = useState<string | null>(null);
  
  const [memberToRemove, setMemberToRemove] = useState<Friend | null>(null);
  const [isAddModalVisible, setAddModalVisible] = useState(false);
  const [isDeleteModalVisible, setDeleteModalVisible] = useState(false);

  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setGroupName(group.name);
    setMembers(group.members);
  }, [group]);

  const availableFriendsToAdd = connectedFriends.filter(
    (friend) => !members.find((m) => m.id === friend.id)
  );

  const handleConfirmRename = async () => {
    if (isSubmitting) return;
    const trimmed = renameInput.trim();

    if (!trimmed) {
      setRenameError('Group name cannot be empty.');
      return;
    }
    if (trimmed.length < 2) {
      setRenameError('Group name must be at least 2 characters.');
      return;
    }
    if (trimmed.length > 30) {
      setRenameError('Group name must not exceed 30 characters.');
      return;
    }

    const isDuplicate = existingGroupNames.some(
      (name) =>
        name.trim().toLowerCase() === trimmed.toLowerCase() &&
        name.trim().toLowerCase() !== groupName.trim().toLowerCase()
    );
    if (isDuplicate) {
      setRenameError('A friend group with this name already exists.');
      return;
    }

    setIsSubmitting(true);
    setRenameError(null);
    setActionError(null);
    try {
      const updated = await friendsService.updateFriendGroup(group.id, {
        name: trimmed,
      });
      if (!isMountedRef.current) return;
      setGroupName(updated.name);
      if (updated.members) {
        setMembers(updated.members);
      }
      onGroupUpdated?.(updated);
      setRenameModalVisible(false);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setRenameError(err?.message || 'Failed to rename group. Please try again.');
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleConfirmDeleteGroup = async () => {
    if (isSubmitting) return;

    setIsSubmitting(true);
    setActionError(null);
    try {
      await friendsService.deleteFriendGroup(group.id);
      if (!isMountedRef.current) return;
      setDeleteModalVisible(false);
      onGroupDeleted?.(group.id, groupName);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setDeleteModalVisible(false);
      setActionError(err?.message || 'Failed to delete group. Please try again.');
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleConfirmRemove = async () => {
    if (!memberToRemove || isSubmitting) {
      setMemberToRemove(null);
      return;
    }

    setIsSubmitting(true);
    setActionError(null);
    try {
      await friendsService.removeFriendGroupMember(group.id, memberToRemove.id);
      if (!isMountedRef.current) return;
      const nextMembers = members.filter((m) => m.id !== memberToRemove.id);
      setMembers(nextMembers);
      onGroupUpdated?.({
        id: group.id,
        name: groupName,
        memberIds: nextMembers.map((m) => m.id),
        memberCount: nextMembers.length,
        members: nextMembers,
      });
      setMemberToRemove(null);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setActionError(err?.message || 'Failed to remove member. Please try again.');
      setMemberToRemove(null);
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleConfirmAdd = async (friendToAdd: Friend) => {
    if (isSubmitting) return;

    setIsSubmitting(true);
    setActionError(null);
    try {
      const updated = await friendsService.addFriendGroupMembers(group.id, [
        friendToAdd.id,
      ]);
      if (!isMountedRef.current) return;
      const nextMembers = updated.members ?? [...members, friendToAdd];
      setMembers(nextMembers);
      onGroupUpdated?.({
        ...updated,
        members: nextMembers,
      });
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setActionError(err?.message || 'Failed to add member. Please try again.');
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const getFirstName = (fullName: string) => fullName.split(' ')[0];
  const getInitials = (fullName: string) => {
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return (fullName.trim().slice(0, 2) || 'U').toUpperCase();
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.contentContainer}>
          
          {/* HEADER */}
          <View style={styles.header}>
            <TouchableOpacity
              onPress={onBack}
              style={styles.backButton}
              activeOpacity={0.7}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Back to Friends"
            >
              <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
                <Path
                  d="M15 19L8 12L15 5"
                  stroke="#132016"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Friends</Text>
          </View>
          <View style={styles.divider} />

          {/* GROUP INFO */}
          <View style={styles.groupInfoContainer}>
            <Text style={styles.groupName}>{groupName}</Text>
            <Text style={styles.memberCount}>
              {members.length} {members.length === 1 ? 'member' : 'members'}
            </Text>
          </View>
          <View style={styles.divider} />

          {/* API ERROR BANNER */}
          {actionError && (
            <TouchableOpacity
              style={styles.errorBanner}
              onPress={() => setActionError(null)}
              activeOpacity={0.8}
            >
              <Text style={styles.errorBannerText}>{actionError}</Text>
              <Text style={styles.errorDismissText}>Dismiss</Text>
            </TouchableOpacity>
          )}

          {/* ACTION BUTTONS */}
          <View style={styles.actionButtonsContainer}>
            <TouchableOpacity style={styles.renameButton} onPress={() => {
              setRenameInput(groupName);
              setRenameError(null);
              setRenameModalVisible(true);
            }}>
              <Text style={styles.renameButtonText}>Rename Group</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.addMembersButton} onPress={() => setAddModalVisible(true)}>
              <Text style={styles.addMembersButtonText}>+ Add members</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.deleteGroupButton}
              onPress={() => setDeleteModalVisible(true)}
              accessibilityRole="button"
              accessibilityLabel={`Delete group ${groupName}`}
            >
              <Text style={styles.deleteGroupButtonText}>Delete</Text>
            </TouchableOpacity>
          </View>

          {/* MEMBERS SECTION HEADER */}
          <View style={styles.membersSectionHeader}>
            <Text style={styles.membersLabel}>Members</Text>
            <View style={styles.dotIndicator} />
            <Text style={styles.membersCountColored}>{members.length}</Text>
          </View>

          {/* MEMBERS LIST */}
          <View style={styles.membersList}>
            {members.length === 0 ? (
              <Text style={[styles.memberCount, { textAlign: 'center', paddingVertical: 16 }]}>
                No members yet. Tap "+ Add members" to add friends to this group.
              </Text>
            ) : (
              members.map(member => (
              <View key={member.id} style={styles.memberRow}>
                <View style={styles.profilePicPlaceholder}>
                  <Text style={styles.avatarInitials}>
                    {getInitials(member.fullName)}
                  </Text>
                </View>
                
                <View style={styles.memberInfo}>
                  <Text style={styles.memberFullName}>{member.fullName}</Text>
                  <Text style={styles.memberUsername}>{member.username}</Text>
                </View>
                
                <TouchableOpacity 
                  style={styles.removeButton} 
                  onPress={() => setMemberToRemove(member)} 
                >
                  <Text style={styles.removeButtonText}>Remove</Text>
                </TouchableOpacity>
              </View>
              ))
            )}
          </View>

        </View>
      </ScrollView>

      {/* BOTTOM NAV */}
      <BottomNavBar
        activeTab="friends"
        onTabChange={(tab) => {
          if (tab === 'friends') {
            onBack();
          } else {
            onNavigateTab?.(tab);
          }
        }}
        notificationBadgeCount={notificationBadgeCount}
      />

      {/* --- MODALS --- */}

      {/* 1. REMOVE MEMBER MODAL */}
      <Modal
        visible={!!memberToRemove}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSubmitting) setMemberToRemove(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>
              Remove {memberToRemove ? getFirstName(memberToRemove.fullName) : ''} from group?
            </Text>
            <Text style={styles.modalBody}>
              {memberToRemove ? getFirstName(memberToRemove.fullName) : ''} will be removed from {groupName}. You will still remain connected as friends and can add them back to the group later.
            </Text>
            
            <TouchableOpacity
              style={styles.modalPrimaryBtn}
              onPress={handleConfirmRemove}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.modalPrimaryBtnText}>Remove member</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalSecondaryBtn}
              onPress={() => setMemberToRemove(null)}
              disabled={isSubmitting}
            >
              <Text style={styles.modalSecondaryBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 2. RENAME GROUP MODAL */}
      <Modal
        visible={isRenameModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSubmitting) {
            setRenameError(null);
            setRenameModalVisible(false);
          }
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Rename Group</Text>
            <TextInput 
              style={[
                styles.modalInput,
                renameError ? styles.modalInputError : undefined,
              ]}
              value={renameInput}
              onChangeText={(text) => {
                setRenameInput(text);
                if (renameError) setRenameError(null);
              }}
              editable={!isSubmitting}
              autoFocus
              maxLength={30}
            />
            {renameError && (
              <Text style={styles.modalErrorText}>{renameError}</Text>
            )}
            
            <TouchableOpacity
              style={styles.modalPrimaryBtn}
              onPress={handleConfirmRename}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.modalPrimaryBtnText}>Save Changes</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalSecondaryBtn}
              onPress={() => {
                setRenameError(null);
                setRenameModalVisible(false);
              }}
              disabled={isSubmitting}
            >
              <Text style={styles.modalSecondaryBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 4. DELETE GROUP CONFIRMATION MODAL */}
      <Modal
        visible={isDeleteModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSubmitting) setDeleteModalVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Delete {groupName}?</Text>
            <Text style={styles.modalBody}>
              This will permanently delete the group "{groupName}". You will remain connected as friends with all its members.
            </Text>

            <TouchableOpacity
              style={styles.modalDangerBtn}
              onPress={handleConfirmDeleteGroup}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.modalPrimaryBtnText}>Delete Group</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalSecondaryBtn}
              onPress={() => setDeleteModalVisible(false)}
              disabled={isSubmitting}
            >
              <Text style={styles.modalSecondaryBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 3. ADD MEMBERS MODAL */}
      <Modal
        visible={isAddModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSubmitting) setAddModalVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Add Members</Text>
            
            {availableFriendsToAdd.length > 0 ? (
              <ScrollView style={styles.addMembersList}>
                {availableFriendsToAdd.map(friend => (
                  <View key={friend.id} style={styles.modalMemberRow}>
                    <View style={styles.modalProfilePic}>
                      <Text style={styles.modalAvatarInitials}>
                        {getInitials(friend.fullName)}
                      </Text>
                    </View>
                    <View style={styles.memberInfo}>
                      <Text style={styles.modalMemberFullName}>{friend.fullName}</Text>
                      <Text style={styles.modalMemberUsername}>{friend.username}</Text>
                    </View>
                    <TouchableOpacity 
                      style={styles.modalAddBtn} 
                      onPress={() => handleConfirmAdd(friend)}
                      disabled={isSubmitting}
                    >
                      <Text style={styles.modalAddBtnText}>Add</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            ) : (
              <Text style={styles.modalBody}>All your connected friends are already in this group!</Text>
            )}

            <TouchableOpacity
              style={styles.modalSecondaryBtn}
              onPress={() => setAddModalVisible(false)}
              disabled={isSubmitting}
            >
              <Text style={styles.modalSecondaryBtnText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.cream,
    paddingTop: Platform.OS === 'android' ? RNStatusBar.currentHeight || 0 : 0,
  },
  scrollContent: { flexGrow: 1, paddingBottom: 100 },
  contentContainer: { width: '100%', maxWidth: 480, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 14, position: 'relative', width: '100%' },
  backButton: { position: 'absolute', left: 20, zIndex: 10, padding: 6 },
  headerTitle: { fontFamily: FONTS.bold, fontSize: 24, color: COLORS.darkGreen, letterSpacing: -0.3 },
  divider: { height: 1, backgroundColor: '#89A482', width: '100%', opacity: 0.3 },
  groupInfoContainer: { alignItems: 'center', paddingVertical: 16 },
  groupName: { fontFamily: FONTS.bold, fontSize: 16, color: COLORS.textDark },
  memberCount: { fontFamily: FONTS.regular, fontSize: 12.5, color: COLORS.textMuted, marginTop: 4 },
  actionButtonsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
    gap: 10,
  },
  renameButton: { backgroundColor: COLORS.mutedGreen, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8 },
  renameButtonText: { fontFamily: FONTS.bold, fontSize: 12, color: COLORS.white },
  addMembersButton: { backgroundColor: COLORS.friendsMintBtnBg, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor: COLORS.mutedGreen },
  addMembersButtonText: { fontFamily: FONTS.bold, fontSize: 12, color: COLORS.textDark },
  membersSectionHeader: { flexDirection: 'row', alignItems: 'center', width: '100%', paddingHorizontal: 24, marginBottom: 16 },
  membersLabel: { fontFamily: FONTS.bold, fontSize: 13, color: COLORS.mutedGreen },
  dotIndicator: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.mutedGreen, marginHorizontal: 8 },
  membersCountColored: { fontFamily: FONTS.bold, fontSize: 13, color: COLORS.friendsCountGreen },
  membersList: { width: '100%', paddingHorizontal: 24 },
  memberRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, width: '100%' },
  profilePicPlaceholder: { width: 48, height: 48, borderRadius: 24, backgroundColor: COLORS.friendsAvatarBg, borderWidth: 1.5, borderColor: COLORS.friendsAvatarBorder, alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { fontFamily: FONTS.bold, fontSize: 16, color: COLORS.darkGreen },
  memberInfo: { flex: 1, marginLeft: 12 },
  memberFullName: { fontFamily: FONTS.bold, fontSize: 14, color: COLORS.textDark },
  memberUsername: { fontFamily: FONTS.regular, fontSize: 12.5, color: COLORS.textMuted, marginTop: 2 },
  removeButton: { backgroundColor: COLORS.white, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 4, borderWidth: 1, borderColor: '#55A9A0' },
  removeButtonText: { fontFamily: FONTS.medium, fontSize: 12, color: '#287A74' },

  // --- MODAL STYLES ---
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    backgroundColor: '#9CB495', 
    borderRadius: 16,
    padding: 24,
    width: '100%',
    maxWidth: 380,
  },
  modalTitle: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 20,
    color: '#000000',
    marginBottom: 12,
  },
  modalBody: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 14,
    color: '#1C1F1B',
    lineHeight: 20,
    marginBottom: 24,
  },
  modalInput: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 12,
    fontFamily: 'DMSans_400Regular',
    fontSize: 15,
    color: '#000000',
    marginBottom: 24,
  },
  modalPrimaryBtn: {
    backgroundColor: '#43543D',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 12,
  },
  modalPrimaryBtnText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 15,
    color: '#FFFFFF',
  },
  modalSecondaryBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
  },
  modalSecondaryBtnText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 15,
    color: '#000000',
  },

  addMembersList: {
    maxHeight: 200, 
    marginBottom: 24,
  },
  modalMemberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  modalProfilePic: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.friendsAvatarBg,
    borderWidth: 1,
    borderColor: COLORS.mutedGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalAvatarInitials: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.darkGreen,
  },
  modalMemberFullName: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 12,
    color: '#000000',
  },
  modalMemberUsername: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 11,
    color: '#1C1F1B',
  },
  modalAddBtn: {
    backgroundColor: '#43543D',
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderRadius: 6,
  },
  modalAddBtnText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11,
    color: '#FFFFFF',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F6E9E7',
    borderWidth: 1,
    borderColor: '#DDA8A3',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginHorizontal: 24,
    marginTop: 14,
    gap: 10,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: 'DMSans_500Medium',
    fontSize: 12.5,
    color: '#642420',
  },
  errorDismissText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 12,
    color: '#7A2E29',
  },
  deleteGroupButton: {
    backgroundColor: '#F6E9E7',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#DDA8A3',
  },
  deleteGroupButtonText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11,
    color: '#7A2E29',
  },
  modalInputError: {
    borderWidth: 1.5,
    borderColor: '#9B2C2C',
    marginBottom: 8,
  },
  modalErrorText: {
    fontFamily: 'DMSans_500Medium',
    fontSize: 12.5,
    color: '#642420',
    marginBottom: 16,
  },
  modalDangerBtn: {
    backgroundColor: '#7A2E29',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 12,
  },
});