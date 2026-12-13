import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  SafeAreaView,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { styles } from '../styles/ProfileScreen.styles';
import { TabId } from '../types/navigation';
import { UserProfileData, SettingItemConfig } from '../types/profile';
import { ScheduleEntryFormData } from '../types/personalSchedule';
import { getStoredProfile, subscribeToProfile } from '../mock/profileData';
import { authService } from '../services/authService';
import {
  FriendOptionItem,
  GroupOptionItem,
  profileService,
} from '../services/profileService';
import {
  BackendScheduleRecord,
  scheduleService,
} from '../services/scheduleService';
import {
  findOverlappingSchedules,
  formatOverlapWarningMessage,
} from '../utils/scheduleOverlap';
import { API_BASE_URL } from '../config/api';
import { ProfileQuickActions } from '../components/profile/ProfileQuickActions';
import { ProfileSettingsSection } from '../components/profile/ProfileSettingsSection';
import { EditProfileModal } from '../components/profile/EditProfileModal';
import {
  ScheduleVisibilityModal,
  VisibilityOption,
  ScheduleVisibilityDetails,
} from '../components/profile/ScheduleVisibilityModal';
import {
  SharedLinksModal,
  SharedLinkConfig,
} from '../components/profile/SharedLinksModal';
import { AddScheduleModal } from '../components/profile/AddScheduleModal';
import { ImportScheduleModal } from '../components/profile/ImportScheduleModal';
import {
  NotificationSettingsModal,
  NotificationPreferences,
} from '../components/profile/NotificationSettingsModal';
import {
  GroupPermissionsModal,
  GroupPermissionEntity,
} from '../components/profile/GroupPermissionsModal';
import { LogoutConfirmModal } from '../components/profile/LogoutConfirmModal';
import { DeleteAccountConfirmModal } from '../components/profile/DeleteAccountConfirmModal';
import { PersonalScheduleModal } from '../components/personalSchedule/PersonalScheduleModal';
import { BottomNavBar } from '../components/navigation/BottomNavBar';

export interface ProfileScreenProps {
  onNavigateTab?: (tab: TabId) => void;
  onLogout?: () => void;
  onEditProfile?: () => void;
}

const SCHEDULE_MANAGEMENT_ITEMS: SettingItemConfig[] = [
  { id: 'view_my_schedule', title: 'View My Schedule', iconName: 'eye' },
  { id: 'add_schedule', title: 'Add Schedule', iconName: 'pencil' },
  { id: 'import_schedule', title: 'Import Schedule', iconName: 'cloud' },
];

const SETTINGS_ITEMS: SettingItemConfig[] = [
  { id: 'schedule_visibility', title: 'Schedule Visibility', iconName: 'eye' },
  { id: 'shared_links', title: 'Shared Links', iconName: 'link' },
  { id: 'friend_groups_settings', title: 'Friend Groups Settings', iconName: 'users' },
  { id: 'notifications_settings', title: 'Notifications Settings', iconName: 'bell' },
];

const ACCOUNT_MANAGEMENT_ITEMS: SettingItemConfig[] = [
  { id: 'delete_account', title: 'Delete Account', iconName: 'trash', isDestructive: true },
  { id: 'sign_out', title: 'Sign Out', iconName: 'sign_out' },
];

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  onNavigateTab,
  onLogout,
  onEditProfile,
}) => {
  const [userProfile, setUserProfile] = useState<UserProfileData>(getStoredProfile());
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [feedbackVariant, setFeedbackVariant] = useState<'info' | 'warning' | 'error'>('info');
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [userSchedules, setUserSchedules] = useState<BackendScheduleRecord[]>([]);

  // Live friends & groups for Visibility & Group Permissions modals
  const [connectedFriends, setConnectedFriends] = useState<FriendOptionItem[]>([]);
  const [friendGroups, setFriendGroups] = useState<GroupOptionItem[]>([]);

  // Modal display states for all clickables
  const [isMyScheduleVisible, setIsMyScheduleVisible] = useState(false);
  const [isEditProfileVisible, setIsEditProfileVisible] = useState(false);
  const [isVisibilityModalVisible, setIsVisibilityModalVisible] = useState(false);
  const [currentVisibility, setCurrentVisibility] = useState<VisibilityOption>('friends_only');
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [isSharedLinksVisible, setIsSharedLinksVisible] = useState(false);
  const [sharedLinkConfig, setSharedLinkConfig] = useState<SharedLinkConfig>({
    permission: 'full_schedule',
    expiration: '7_days',
  });
  const [isAddScheduleVisible, setIsAddScheduleVisible] = useState(false);
  const [isImportScheduleVisible, setIsImportScheduleVisible] = useState(false);
  const [isLogoutModalVisible, setIsLogoutModalVisible] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isDeleteAccountModalVisible, setIsDeleteAccountModalVisible] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [isNotificationSettingsVisible, setIsNotificationSettingsVisible] = useState(false);
  const [notificationPreferences, setNotificationPreferences] =
    useState<NotificationPreferences>({
      newFriendRequests: true,
      friendRequestAccepted: true,
      friendsScheduleUpdates: true,
    });
  const [isGroupPermissionsVisible, setIsGroupPermissionsVisible] = useState(false);
  const [groupPermissions, setGroupPermissions] = useState<GroupPermissionEntity[]>([]);

  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showFeedback = useCallback(
    (msg: string, variant: 'info' | 'warning' | 'error' = 'info') => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
      setFeedbackVariant(variant);
      setFeedbackMessage(msg);
      const durationMs = variant === 'warning' ? 5500 : 3600;
      feedbackTimerRef.current = setTimeout(() => {
        setFeedbackMessage(null);
      }, durationMs);
    },
    []
  );

  // Clean up transient feedback timer on unmount
  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const refreshUserSchedules = useCallback(async () => {
    const schedRes = await scheduleService.fetchMySchedules();
    if (schedRes.success) {
      setUserSchedules(schedRes.schedules);
    }
    return schedRes;
  }, []);

  // Hydrate live profile, settings, friends/groups, schedules, and notification badge from backend
  const hydrateProfileData = useCallback(async () => {
    setIsLoadingProfile(true);
    setProfileLoadError(null);

    const [profileRes, connections, schedRes] = await Promise.all([
      profileService.fetchMyProfile(),
      profileService.fetchFriendsAndGroups(),
      scheduleService.fetchMySchedules(),
    ]);

    setIsLoadingProfile(false);
    setConnectedFriends(connections.friends);
    setFriendGroups(connections.groups);
    if (schedRes.success) {
      setUserSchedules(schedRes.schedules);
    }

    if (profileRes.success && profileRes.data) {
      setUserProfile(profileRes.data.profile);
      setCurrentVisibility(profileRes.data.visibility);
      setSelectedFriendIds(profileRes.data.selectedFriendIds);
      setSelectedGroupIds(profileRes.data.selectedGroupIds);
      setNotificationPreferences(profileRes.data.notificationPreferences);
      setGroupPermissions(profileRes.data.groupPermissions);
    } else if (profileRes.error) {
      setProfileLoadError(profileRes.error);
    }

    // Fetch live unread notification count cleanly
    const token = authService.getAccessToken();
    if (token) {
      try {
        const res = await fetch(`${API_BASE_URL}/notifications/unread-count`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
        });
        const body = (await res.json().catch(() => ({}))) as any;
        if (res.ok && body.success && typeof body.data?.unreadCount === 'number') {
          setUnreadNotificationCount(body.data.unreadCount);
        }
      } catch {
        // Non-fatal badge fetch failure
      }
    }
  }, []);

  useEffect(() => {
    hydrateProfileData();
  }, [hydrateProfileData]);

  // Subscribe to live profile updates from other modals
  useEffect(() => {
    const unsubscribe = subscribeToProfile((updated) => {
      setUserProfile(updated);
    });
    return unsubscribe;
  }, []);

  const handleQuickAction = (actionId: string) => {
    switch (actionId) {
      case 'edit_profile':
        setIsEditProfileVisible(true);
        onEditProfile?.();
        break;
      case 'my_schedule':
        setIsMyScheduleVisible(true);
        break;
      case 'import_schedule':
        setIsImportScheduleVisible(true);
        break;
      case 'share_link':
        setIsSharedLinksVisible(true);
        break;
      default:
        break;
    }
  };

  const handleSettingItemPress = (item: SettingItemConfig) => {
    switch (item.id) {
      case 'view_my_schedule':
        setIsMyScheduleVisible(true);
        break;
      case 'add_schedule':
        refreshUserSchedules();
        setIsAddScheduleVisible(true);
        break;
      case 'import_schedule':
        setIsImportScheduleVisible(true);
        break;
      case 'schedule_visibility':
        setIsVisibilityModalVisible(true);
        break;
      case 'shared_links':
        setIsSharedLinksVisible(true);
        break;
      case 'friend_groups_settings':
        setIsGroupPermissionsVisible(true);
        break;
      case 'notifications_settings':
        setIsNotificationSettingsVisible(true);
        break;
      case 'delete_account':
        setDeleteAccountError(null);
        setIsDeleteAccountModalVisible(true);
        break;
      case 'sign_out':
        setIsLogoutModalVisible(true);
        break;
      default:
        break;
    }
  };

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      const result = await authService.signOut();
      setIsLoggingOut(false);
      setIsLogoutModalVisible(false);

      if (result.success) {
        onLogout?.();
      } else {
        showFeedback(result.error || 'Failed to sign out. Please try again.', 'error');
      }
    } catch {
      setIsLoggingOut(false);
      setIsLogoutModalVisible(false);
      showFeedback('An unexpected error occurred while signing out.', 'error');
    }
  };

  const handleConfirmDeleteAccount = async () => {
    setIsDeletingAccount(true);
    setDeleteAccountError(null);
    const result = await profileService.deleteAccount();
    setIsDeletingAccount(false);

    if (result.success) {
      setIsDeleteAccountModalVisible(false);
      onLogout?.();
    } else {
      setDeleteAccountError(
        result.error || result.message || 'Could not delete your account.'
      );
    }
  };

  const handleSaveVisibility = async (
    newVisibility: VisibilityOption,
    details?: ScheduleVisibilityDetails
  ) => {
    const prevVisibility = currentVisibility;
    const prevFriends = selectedFriendIds;
    const prevGroups = selectedGroupIds;

    setCurrentVisibility(newVisibility);
    if (details) {
      setSelectedFriendIds(details.selectedFriendIds);
      setSelectedGroupIds(details.selectedGroupIds);
    }

    const res = await profileService.updateScheduleVisibility(
      newVisibility,
      details
    );

    if (!res.success) {
      setCurrentVisibility(prevVisibility);
      setSelectedFriendIds(prevFriends);
      setSelectedGroupIds(prevGroups);
      showFeedback(res.message || 'Failed to save schedule visibility.', 'error');
      return;
    }

    let feedback = 'Only Me (Private)';
    if (newVisibility === 'friends_only' || newVisibility === 'friends') {
      feedback = 'Friends Only';
    } else if (newVisibility === 'selected_friends' || newVisibility === 'public') {
      const fCount = details?.selectedFriendIds.length ?? selectedFriendIds.length;
      const gCount = details?.selectedGroupIds.length ?? selectedGroupIds.length;
      feedback = `Selected Friends (${fCount} friend${fCount === 1 ? '' : 's'}, ${gCount} group${gCount === 1 ? '' : 's'})`;
    }
    showFeedback(`Schedule visibility saved: ${feedback}`);
  };

  const handleSaveNotifications = async (
    updatedPrefs: NotificationPreferences
  ) => {
    const prevPrefs = notificationPreferences;
    setNotificationPreferences(updatedPrefs);

    const res = await profileService.updateNotificationPreferences(updatedPrefs);
    if (!res.success) {
      setNotificationPreferences(prevPrefs);
      showFeedback(
        res.message || 'Failed to save notification preferences.',
        'error'
      );
      return;
    }
    showFeedback('Notification preferences updated successfully!');
  };

  const handleSaveGroupPermissions = async (
    updatedEntities: GroupPermissionEntity[]
  ) => {
    const prevEntities = groupPermissions;
    setGroupPermissions(updatedEntities);

    const res = await profileService.updateScheduleVisibility(
      currentVisibility,
      undefined,
      updatedEntities
    );

    if (!res.success) {
      setGroupPermissions(prevEntities);
      showFeedback(res.message || 'Failed to save group permissions.', 'error');
      return;
    }

    const peopleCount = updatedEntities.filter((e) => !e.isGroup).length;
    const groupCount = updatedEntities.filter((e) => e.isGroup).length;
    const parts: string[] = [];
    if (peopleCount > 0) {
      parts.push(`${peopleCount} ${peopleCount === 1 ? 'person' : 'people'}`);
    }
    if (groupCount > 0) {
      parts.push(`${groupCount} ${groupCount === 1 ? 'group' : 'groups'}`);
    }
    showFeedback(
      parts.length > 0
        ? `Group permissions saved for ${parts.join(' & ')}!`
        : 'Group permissions cleared!'
    );
  };

  const handleAddScheduleSave = async (entry: ScheduleEntryFormData) => {
    const conflicts = findOverlappingSchedules(
      {
        dayKey: entry.dayKey,
        date: entry.date,
        startTime: entry.startTime,
        endTime: entry.endTime,
      },
      userSchedules
    );

    const res = await scheduleService.createScheduleEntry({
      ...entry,
      source: 'manual',
    });

    if (res.success && res.schedule) {
      setUserSchedules((prev) => [...prev, res.schedule!]);
      if (conflicts.length > 0) {
        showFeedback(
          `Schedule Overlap Warning: ${formatOverlapWarningMessage(conflicts, entry.title)}`,
          'warning'
        );
      } else {
        showFeedback(
          `Saved "${entry.title}" (${entry.startTime} – ${entry.endTime}) to your schedule!`
        );
      }
    } else {
      showFeedback(
        res.error || 'Could not save schedule entry to your schedule.',
        'error'
      );
    }
  };

  const displayHandle = userProfile.username
    ? `@${userProfile.username}${userProfile.email ? ` · ${userProfile.email}` : ''}`
    : userProfile.email || '';

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.contentContainer}>
          {/* Circular Avatar Ring & Identity */}
          <View style={styles.profileHeader}>
            <View style={styles.avatarRing}>
              {isLoadingProfile && !userProfile.fullName ? (
                <ActivityIndicator size="small" color="#151F17" />
              ) : (
                <Text style={styles.avatarInitials}>
                  {userProfile.initials || 'U'}
                </Text>
              )}
            </View>
            <Text style={styles.profileName}>
              {userProfile.fullName || 'Loading profile...'}
            </Text>
            {displayHandle ? (
              <Text style={styles.profileHandle}>{displayHandle}</Text>
            ) : null}
          </View>

          {/* Profile Load Error Banner with Retry */}
          {profileLoadError && (
            <View
              style={[
                styles.toastContainer,
                {
                  backgroundColor: '#FDECEC',
                  borderWidth: 1,
                  borderColor: '#C64848',
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                },
              ]}
            >
              <Text
                style={[
                  styles.toastText,
                  { color: '#9E2424', flex: 1, textAlign: 'left', marginRight: 8 },
                ]}
              >
                {profileLoadError}
              </Text>
              <TouchableOpacity
                onPress={hydrateProfileData}
                style={{
                  backgroundColor: '#9E2424',
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                  Retry
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Quick Actions (4-circle row matching Figma PS-01) */}
          <ProfileQuickActions
            onEditProfile={() => handleQuickAction('edit_profile')}
            onMySchedule={() => handleQuickAction('my_schedule')}
            onImportSchedule={() => handleQuickAction('import_schedule')}
            onShareLink={() => handleQuickAction('share_link')}
          />

          {/* Feedback Toast */}
          {feedbackMessage && (
            <View
              style={[
                styles.toastContainer,
                feedbackVariant === 'error' && {
                  backgroundColor: '#9E2424',
                },
                feedbackVariant === 'warning' && {
                  backgroundColor: '#FEF3C7',
                  borderWidth: 1.2,
                  borderColor: '#D97706',
                },
              ]}
              accessibilityRole="alert"
            >
              <Text
                style={[
                  styles.toastText,
                  feedbackVariant === 'warning' && { color: '#78350F' },
                ]}
              >
                {feedbackMessage}
              </Text>
            </View>
          )}

          {/* Schedule Management */}
          <ProfileSettingsSection
            title="Schedule Management"
            items={SCHEDULE_MANAGEMENT_ITEMS}
            onItemPress={handleSettingItemPress}
          />

          {/* Settings */}
          <ProfileSettingsSection
            title="Settings"
            items={SETTINGS_ITEMS}
            onItemPress={handleSettingItemPress}
          />

          {/* Account Management */}
          <ProfileSettingsSection
            title="Account Management"
            items={ACCOUNT_MANAGEMENT_ITEMS}
            onItemPress={handleSettingItemPress}
          />
        </View>
      </ScrollView>

      {/* 1. Edit Profile Modal (Figma PS-02) */}
      <EditProfileModal
        visible={isEditProfileVisible}
        currentProfile={userProfile}
        onClose={() => setIsEditProfileVisible(false)}
        onSaved={(updated: UserProfileData) => {
          setUserProfile(updated);
          showFeedback('Profile updated successfully!');
        }}
      />

      {/* 2. Schedule Visibility / Privacy Settings Modal (Figma PS-09) */}
      <ScheduleVisibilityModal
        visible={isVisibilityModalVisible}
        currentVisibility={currentVisibility}
        initialSelectedFriendIds={selectedFriendIds}
        initialSelectedGroupIds={selectedGroupIds}
        friends={connectedFriends}
        groups={friendGroups}
        onClose={() => setIsVisibilityModalVisible(false)}
        onSave={handleSaveVisibility}
      />

      {/* 3. Shared Links Modal (Figma UI-43 / PS-10) */}
      <SharedLinksModal
        visible={isSharedLinksVisible}
        username={userProfile.username}
        initialConfig={sharedLinkConfig}
        onClose={() => setIsSharedLinksVisible(false)}
        onSave={(config: SharedLinkConfig) => {
          setSharedLinkConfig(config);
          showFeedback('Shareable schedule link created and copied!');
        }}
      />

      {/* 4. Add Schedule Block Modal (PS-05) */}
      <AddScheduleModal
        visible={isAddScheduleVisible}
        existingSchedules={userSchedules}
        onClose={() => setIsAddScheduleVisible(false)}
        onSave={handleAddScheduleSave}
      />

      {/* 5. Import Schedule Modal */}
      <ImportScheduleModal
        visible={isImportScheduleVisible}
        onClose={() => setIsImportScheduleVisible(false)}
        onImported={(entries) => {
          refreshUserSchedules();
          const count = entries?.length ?? 0;
          showFeedback(
            count > 0
              ? `Imported ${count} schedule item${count === 1 ? '' : 's'} into your schedule!`
              : 'Schedule imported and synced successfully!'
          );
        }}
        onViewMySchedule={() => setIsMyScheduleVisible(true)}
        onNavigateHome={() => onNavigateTab?.('home')}
      />

      {/* 6. Notifications Settings Modal (Figma UI-44 / PS-11) */}
      <NotificationSettingsModal
        visible={isNotificationSettingsVisible}
        initialPreferences={notificationPreferences}
        onClose={() => setIsNotificationSettingsVisible(false)}
        onSave={handleSaveNotifications}
      />

      {/* 7. Friend Group Permissions Modal (Figma UI-45 / PS-12) */}
      <GroupPermissionsModal
        visible={isGroupPermissionsVisible}
        initialEntities={groupPermissions}
        friends={connectedFriends}
        groups={friendGroups}
        onClose={() => setIsGroupPermissionsVisible(false)}
        onSave={handleSaveGroupPermissions}
      />

      {/* 8. Delete Account Confirmation Modal (Cross-platform Web + Native) */}
      <DeleteAccountConfirmModal
        visible={isDeleteAccountModalVisible}
        username={userProfile.username}
        isSubmitting={isDeletingAccount}
        errorMessage={deleteAccountError}
        onCancel={() => {
          if (!isDeletingAccount) {
            setDeleteAccountError(null);
            setIsDeleteAccountModalVisible(false);
          }
        }}
        onConfirm={handleConfirmDeleteAccount}
      />

      {/* 9. Logout Confirmation Modal */}
      <LogoutConfirmModal
        visible={isLogoutModalVisible}
        isSubmitting={isLoggingOut}
        backendConfigured={authService.isBackendConfigured()}
        onCancel={() => setIsLogoutModalVisible(false)}
        onConfirm={handleConfirmLogout}
      />

      {/* 10. Personal Daily & Weekly Schedule Modal (PS-03 / PS-04) */}
      <PersonalScheduleModal
        visible={isMyScheduleVisible}
        onClose={() => {
          setIsMyScheduleVisible(false);
          refreshUserSchedules();
        }}
        onNavigateTab={onNavigateTab}
      />

      {/* Bottom Nav Bar */}
      <BottomNavBar
        activeTab="profile"
        onTabChange={(tab) => {
          onNavigateTab?.(tab);
        }}
        notificationBadgeCount={unreadNotificationCount}
      />
    </SafeAreaView>
  );
};
