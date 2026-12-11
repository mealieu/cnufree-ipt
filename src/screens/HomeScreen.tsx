import React, {
  useState,
  useMemo,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  Platform,
  StatusBar as RNStatusBar,
  RefreshControl,
} from 'react-native';
import { COLORS } from '../constants/colors';
import { FONTS } from '../constants/typography';
import { HeaderGreeting } from '../components/dashboard/HeaderGreeting';
import { ScheduleSummaryCard } from '../components/dashboard/ScheduleSummaryCard';
import { FriendGroupFilter } from '../components/dashboard/FriendGroupFilter';
import { AvailabilityOverview } from '../components/dashboard/AvailabilityOverview';
import { AvailabilityTimelineSlider } from '../components/dashboard/AvailabilityTimelineSlider';
import { BestWindowCard } from '../components/dashboard/BestWindowCard';
import { FriendAvailabilitySection } from '../components/dashboard/FriendAvailabilitySection';
import {
  FriendDetailModal,
  BestWindowModal,
} from '../components/dashboard/DashboardModals';
import {
  filterFriendsByGroup,
  TIMELINE_PERIODS,
} from '../mock/dashboardData';
import {
  BestWindow,
  FriendAvailability,
  FriendGroupId,
  FriendGroupOption,
  ScheduleActivity,
} from '../types/dashboard';
import { BottomNavBar } from '../components/navigation/BottomNavBar';
import { FriendScheduleScreen } from './FriendScheduleScreen';
import { PersonalScheduleScreen } from './PersonalScheduleScreen';
import { FriendsScreen } from './FriendsScreen';
import { SharedScheduleScreen } from './SharedScheduleScreen';
import { NotificationsScreen } from './NotificationsScreen';
import { ProfileScreen } from './ProfileScreen';
import { TabId } from '../types/navigation';
import { getStoredProfile, subscribeToProfile } from '../mock/profileData';
import { authService } from '../services/authService';
import {
  fetchGroupAvailability,
  fetchHomeDashboardData,
  isFriendScheduleRestricted,
} from '../services/dashboardService';

export interface HomeScreenProps {
  onLogout?: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({ onLogout }) => {
  // Navigation & Profile State
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [currentUserProfile, setCurrentUserProfile] = useState(() =>
    authService.getCurrentUser() || getStoredProfile()
  );
  const [liveUserName, setLiveUserName] = useState<string | undefined>(undefined);

  // Live Dashboard State
  const [selectedGroup, setSelectedGroup] = useState<FriendGroupId>('all');
  const [friendGroups, setFriendGroups] = useState<FriendGroupOption[]>([
    { id: 'all', label: 'All Friends' },
  ]);
  const [scheduleActivities, setScheduleActivities] = useState<ScheduleActivity[]>([]);
  const [friendsList, setFriendsList] = useState<FriendAvailability[]>([]);
  const [bestWindow, setBestWindow] = useState<BestWindow | null>(null);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState<number>(0);
  const [activeTimelineIndex, setActiveTimelineIndex] = useState<number>(0);
  const activeTimelinePeriod =
    TIMELINE_PERIODS[activeTimelineIndex] || TIMELINE_PERIODS[0];

  // Request Status State
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [isGroupFiltering, setIsGroupFiltering] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Modals & Detail Navigation
  const [selectedFriend, setSelectedFriend] = useState<FriendAvailability | null>(null);
  const [viewingSchedulePerson, setViewingSchedulePerson] =
    useState<FriendAvailability | 'me' | null>(null);
  const [isBestWindowModalVisible, setIsBestWindowModalVisible] = useState(false);

  // "View all" section expansion toggles
  const [showAllFree, setShowAllFree] = useState(false);
  const [showAllBusy, setShowAllBusy] = useState(false);
  const [showAllUnknown, setShowAllUnknown] = useState(false);

  // Mounted & AbortController refs to prevent stale updates on unmounted screen
  const isMountedRef = useRef<boolean>(true);
  const hasLoadedOnceRef = useRef<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const selectedGroupRef = useRef<FriendGroupId>(selectedGroup);
  selectedGroupRef.current = selectedGroup;

  useEffect(() => {
    isMountedRef.current = true;
    const unsubscribe = subscribeToProfile((updated) => {
      if (isMountedRef.current) {
        setCurrentUserProfile(updated);
      }
    });

    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
      unsubscribe();
    };
  }, []);

  const loadDashboard = useCallback(
    async (options?: { isRefresh?: boolean; groupOverride?: FriendGroupId }) => {
      const isRefresh = options?.isRefresh === true;
      const targetGroup = options?.groupOverride ?? selectedGroupRef.current;

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      if (isRefresh) {
        setRefreshing(true);
      } else if (!hasLoadedOnceRef.current) {
        setIsInitialLoading(true);
      }
      setLoadError(null);

      try {
        const result = await fetchHomeDashboardData({
          groupId: targetGroup,
          signal: controller.signal,
        });

        if (!isMountedRef.current || controller.signal.aborted) {
          return;
        }

        hasLoadedOnceRef.current = true;
        setScheduleActivities(result.scheduleActivities);
        setFriendGroups(result.groups);
        setFriendsList(result.friends);
        setBestWindow(result.bestWindow);
        setUnreadNotificationCount(result.unreadCount);
        if (result.userName) {
          setLiveUserName(result.userName);
        }
        setLoadError(result.errorMessage);

        // [HS-12] Reset group selection and immediately re-fetch 'all' availability if active group was deleted
        if (
          targetGroup !== 'all' &&
          !result.groups.some((g) => g.id === targetGroup)
        ) {
          selectedGroupRef.current = 'all';
          setSelectedGroup('all');
          const fallback = await fetchGroupAvailability({
            groupId: 'all',
            userActivities: result.scheduleActivities,
            groups: result.groups,
            signal: controller.signal,
          });
          if (isMountedRef.current && !controller.signal.aborted) {
            setFriendsList(fallback.friends);
            setBestWindow(fallback.bestWindow);
            setLoadError(fallback.errorMessage);
          }
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || !isMountedRef.current) {
          return;
        }
        setLoadError(
          err?.message || 'Unable to load dashboard updates. Pull down to retry.'
        );
      } finally {
        if (isMountedRef.current && !controller.signal.aborted) {
          setIsInitialLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  // [HS-09] Fetch ONLY group-filtered availability when switching Friend Group pills
  const loadGroupAvailability = useCallback(
    async (groupId: FriendGroupId) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsGroupFiltering(true);
      setLoadError(null);

      try {
        const result = await fetchGroupAvailability({
          groupId,
          userActivities: scheduleActivities,
          groups: friendGroups,
          signal: controller.signal,
        });

        if (!isMountedRef.current || controller.signal.aborted) {
          return;
        }

        setFriendsList(result.friends);
        setBestWindow(result.bestWindow);
        setLoadError(result.errorMessage);
      } catch (err: any) {
        if (err?.name === 'AbortError' || !isMountedRef.current) {
          return;
        }
        setLoadError(
          err?.message || 'Unable to load group availability. Pull down to retry.'
        );
      } finally {
        if (isMountedRef.current && !controller.signal.aborted) {
          setIsGroupFiltering(false);
        }
      }
    },
    [scheduleActivities, friendGroups]
  );

  // Fetch live data on mount or when returning to Home; abort in-flight requests when leaving Home ([HS-13])
  useEffect(() => {
    if (activeTab === 'home' && viewingSchedulePerson === null) {
      loadDashboard({ isRefresh: false, groupOverride: selectedGroupRef.current });
    } else {
      abortControllerRef.current?.abort();
    }
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [activeTab, viewingSchedulePerson, loadDashboard]);

  const onRefresh = useCallback(() => {
    loadDashboard({ isRefresh: true });
  }, [loadDashboard]);

  const handleSelectGroup = useCallback(
    (groupId: FriendGroupId) => {
      setSelectedGroup(groupId);
      setShowAllFree(false);
      setShowAllBusy(false);
      setShowAllUnknown(false);
      loadGroupAvailability(groupId);
    },
    [loadGroupAvailability]
  );

  // Filtered friends for active group
  const filteredFriends = useMemo(() => {
    return filterFriendsByGroup(friendsList, selectedGroup);
  }, [friendsList, selectedGroup]);

  // [HS-01] Split into Free Now, Busy, and Unknown / Restricted using canViewSchedule !== false
  const freeFriends = useMemo(() => {
    return filteredFriends.filter(
      (f) =>
        !isFriendScheduleRestricted(f) &&
        f.hasSchedule !== false &&
        !f.hasMissingSchedule &&
        f.status === 'free'
    );
  }, [filteredFriends]);

  const busyFriends = useMemo(() => {
    return filteredFriends.filter(
      (f) =>
        !isFriendScheduleRestricted(f) &&
        f.hasSchedule !== false &&
        !f.hasMissingSchedule &&
        f.status === 'busy'
    );
  }, [filteredFriends]);

  const unknownFriends = useMemo(() => {
    return filteredFriends.filter(
      (f) =>
        isFriendScheduleRestricted(f) ||
        f.hasSchedule === false ||
        f.hasMissingSchedule === true ||
        f.status === 'unknown' ||
        (f.status !== 'free' && f.status !== 'busy')
    );
  }, [filteredFriends]);

  const resolvedGreetingName = useMemo(() => {
    if (liveUserName) {
      return liveUserName;
    }
    const authUser = authService.getCurrentUser();
    if (authUser?.firstName) {
      return authUser.firstName;
    }
    if (authUser?.fullName) {
      return authUser.fullName.split(/\s+/)[0];
    }
    if (currentUserProfile?.firstName && authService.isAuthenticated()) {
      return currentUserProfile.firstName;
    }
    return 'there';
  }, [liveUserName, currentUserProfile]);

  // Sub-tab screens
  if (activeTab === 'friends') {
    return (
      <FriendsScreen
        onNavigateTab={(tab) => setActiveTab(tab)}
        notificationBadgeCount={unreadNotificationCount}
      />
    );
  }

  if (activeTab === 'shared') {
    return (
      <SharedScheduleScreen
        onNavigateTab={(tab) => setActiveTab(tab)}
        initialGroupId={selectedGroup !== 'all' ? selectedGroup : undefined}
      />
    );
  }

  if (activeTab === 'notifications') {
    return (
      <NotificationsScreen
        onBack={() => setActiveTab('home')}
        onNavigateTab={(tab) => setActiveTab(tab)}
        onUnreadCountChange={(count) => setUnreadNotificationCount(count)}
      />
    );
  }

  if (viewingSchedulePerson === 'me') {
    const dayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
    const todayDayKey = dayKeys[new Date().getDay()] || 'mon';
    return (
      <PersonalScheduleScreen
        onBack={() => setViewingSchedulePerson(null)}
        onNavigateTab={(tab) => {
          setViewingSchedulePerson(null);
          setActiveTab(tab);
        }}
        initialDateKey={todayDayKey}
      />
    );
  }

  if (viewingSchedulePerson) {
    return (
      <FriendScheduleScreen
        friend={viewingSchedulePerson}
        initialDate={new Date()}
        onBack={() => setViewingSchedulePerson(null)}
        onNavigateTab={(tab) => {
          setViewingSchedulePerson(null);
          setActiveTab(tab);
        }}
        sourceScreen="home"
      />
    );
  }

  if (activeTab === 'profile') {
    return (
      <ProfileScreen
        onNavigateTab={(tab) => setActiveTab(tab)}
        onLogout={onLogout}
        onViewMySchedule={() => setViewingSchedulePerson('me')}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.darkGreen}
            colors={[COLORS.darkGreen]}
          />
        }
      >
        <View style={styles.contentContainer}>
          {/* 1. Personalized Greeting and Date */}
          <HeaderGreeting userName={resolvedGreetingName} />

          {/* Non-crashing Error Banner with Retry */}
          {loadError && (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{loadError}</Text>
              <TouchableOpacity
                style={styles.retryPill}
                onPress={() => loadDashboard({ isRefresh: false })}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Retry loading Home dashboard"
              >
                <Text style={styles.retryPillText}>Retry</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* 2. Today's Schedule Card */}
          <ScheduleSummaryCard
            activities={scheduleActivities}
            onViewFullDay={() => setViewingSchedulePerson('me')}
            timeMarkers={activeTimelinePeriod.timeMarkers}
            windowStartHour={activeTimelinePeriod.startHour}
            windowEndHour={activeTimelinePeriod.endHour}
            isLoading={isInitialLoading}
          />

          {/* 3. Friend Group Filter Tabs */}
          <FriendGroupFilter
            groups={friendGroups}
            selectedGroup={selectedGroup}
            onSelectGroup={handleSelectGroup}
          />

          {/* 4. Friends' Availability Overview */}
          <AvailabilityOverview
            friends={filteredFriends}
            isLoading={isInitialLoading || refreshing || isGroupFiltering}
          />

          {/* 5. Friends' Availability Timeline Slider */}
          <AvailabilityTimelineSlider
            friends={filteredFriends}
            activePeriodIndex={activeTimelineIndex}
            onPeriodChange={(_period, index) => setActiveTimelineIndex(index)}
          />

          {/* 6. Best Window Today Recommendation Card */}
          <BestWindowCard
            bestWindow={bestWindow}
            isLoading={isInitialLoading}
            onPressSuggested={() => setIsBestWindowModalVisible(true)}
          />

          {/* 7. Friends' Availability Lists (or Empty Onboarding CTA when 0 friends exist) */}
          {!isInitialLoading &&
          friendsList.length === 0 &&
          selectedGroup === 'all' &&
          !loadError ? (
            <View style={styles.emptyFriendsCard}>
              <Text style={styles.emptyFriendsTitle}>No connected friends yet</Text>
              <Text style={styles.emptyFriendsSubtext}>
                Connect with classmates to see who is free right now and find common study or lunch windows.
              </Text>
              <TouchableOpacity
                style={styles.findFriendsButton}
                onPress={() => setActiveTab('friends')}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Find friends"
              >
                <Text style={styles.findFriendsButtonText}>Find Friends ›</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <FriendAvailabilitySection
              freeFriends={freeFriends}
              busyFriends={busyFriends}
              unknownFriends={unknownFriends}
              isLoading={isInitialLoading}
              onSelectFriend={(friend) => {
                if (
                  isFriendScheduleRestricted(friend) ||
                  friend.hasSchedule === false ||
                  friend.hasMissingSchedule === true ||
                  friend.status === 'unknown'
                ) {
                  setSelectedFriend(friend);
                } else {
                  setViewingSchedulePerson(friend);
                }
              }}
              onViewAllFree={() => setShowAllFree(!showAllFree)}
              onViewAllBusy={() => setShowAllBusy(!showAllBusy)}
              onViewAllUnknown={() => setShowAllUnknown(!showAllUnknown)}
              showAllFree={showAllFree}
              showAllBusy={showAllBusy}
              showAllUnknown={showAllUnknown}
            />
          )}
        </View>
      </ScrollView>

      {/* ================= INTERACTIVE MODALS ================= */}
      <FriendDetailModal
        friend={selectedFriend}
        visible={!!selectedFriend}
        onClose={() => setSelectedFriend(null)}
        onCompareTimetable={(f) => {
          if (!isFriendScheduleRestricted(f)) {
            setViewingSchedulePerson(f);
          }
        }}
      />

      <BestWindowModal
        bestWindow={bestWindow}
        visible={isBestWindowModalVisible}
        onClose={() => setIsBestWindowModalVisible(false)}
        onOpenSharedSchedule={() => setActiveTab('shared')}
      />

      {/* Bottom Navigation Bar with synced live unread notification count */}
      <BottomNavBar
        activeTab={activeTab}
        onTabChange={(tab) => setActiveTab(tab)}
        notificationBadgeCount={unreadNotificationCount}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.cream,
    paddingTop: Platform.OS === 'android' ? RNStatusBar.currentHeight || 0 : 0,
  },
  scrollView: {
    flex: 1,
    backgroundColor: COLORS.cream,
  },
  scrollContent: {
    paddingBottom: 85,
  },
  contentContainer: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F6E9E7',
    borderWidth: 1,
    borderColor: '#DDA8A3',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginHorizontal: 18,
    marginBottom: 8,
    gap: 10,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    color: '#642420',
    lineHeight: 17,
  },
  retryPill: {
    backgroundColor: '#7A2E29',
    borderRadius: 14,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  retryPillText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.white,
  },
  emptyFriendsCard: {
    backgroundColor: COLORS.sageCardBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.sageCardBorder,
    marginHorizontal: 18,
    marginVertical: 8,
    paddingVertical: 18,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  emptyFriendsTitle: {
    fontFamily: FONTS.bold,
    fontSize: 16,
    color: COLORS.textDark,
    marginBottom: 6,
    textAlign: 'center',
  },
  emptyFriendsSubtext: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: '#243629',
    lineHeight: 18,
    textAlign: 'center',
    marginBottom: 14,
  },
  findFriendsButton: {
    backgroundColor: COLORS.darkGreen,
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 18,
  },
  findFriendsButtonText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.white,
  },
});
