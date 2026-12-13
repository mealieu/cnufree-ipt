import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  TouchableOpacity,
  Platform,
  StatusBar as RNStatusBar,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { COLORS } from '../constants/colors';
import { FONTS } from '../constants/typography';
import {
  FriendsScreenProps,
  ConnectedFriend,
  DiscoverableUser,
  FriendRequestItem,
  FriendRequestDirection,
  FriendGroupItem,
  FriendGroup,
} from '../types/friends';
import { FriendAvailability } from '../types/dashboard';
import {
  filterConnectedFriends,
  filterFriendGroups,
} from '../mock/friendsData';
import { friendsService } from '../services/friendsService';
import { FriendsSearchBar } from '../components/friends/FriendsSearchBar';
import { ConnectedFriendsSection } from '../components/friends/ConnectedFriendsSection';
import { ConnectedFriendsList } from '../components/friends/ConnectedFriendsList';
import { PendingRequestsSection } from '../components/friends/PendingRequestsSection';
import { FriendGroupsSection } from '../components/friends/FriendGroupsSection';
import { CreateFriendGroupScreen } from './CreateFriendGroupScreen';
import { BottomNavBar } from '../components/navigation/BottomNavBar';
import { FriendScheduleScreen } from './FriendScheduleScreen';
import { ReceivedFriendRequestsScreen } from './ReceivedFriendRequestsScreen';
import { FriendSearchScreen } from './FriendSearchScreen';
import { FriendGroupDetailsScreen } from './FriendGroupDetailsScreen';


export const FriendsScreen: React.FC<FriendsScreenProps> = ({
  onNavigateTab,
  notificationBadgeCount = 0,
  onViewFriendSchedule,
  onOpenFindFriends,
  onOpenViewAllFriends,
  onOpenReceivedRequests,
  onOpenSentRequests,
  onOpenManageGroups,
  onOpenCreateGroup,
}) => {
  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<FriendGroup | null>(null);

  // Section Interactive States
  const [isViewingAllConnectedList, setIsViewingAllConnectedList] =
    useState<boolean>(false);
  const [isManagingGroups, setIsManagingGroups] = useState<boolean>(false);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  // Schedule Navigation State (when viewing a connected friend's schedule)
  const [selectedScheduleFriend, setSelectedScheduleFriend] =
    useState<FriendAvailability | null>(null);

  const [isViewingReceivedScreen, setIsViewingReceivedScreen] = useState<boolean>(false);
  const [requestsInitialTab, setRequestsInitialTab] = useState<'received' | 'sent'>('received');

  // Live collections fetched from backend APIs (/api/friends, /api/groups)
  const [connectedFriends, setConnectedFriends] = useState<ConnectedFriend[]>([]);
  const [receivedRequests, setReceivedRequests] = useState<FriendRequestItem[]>([]);

  // Friend Search Navigation State (FS-02)
  const [isFindFriendsOpen, setIsFindFriendsOpen] = useState<boolean>(false);

  const [sentRequests, setSentRequests] = useState<FriendRequestItem[]>([]);
  const [friendGroups, setFriendGroups] = useState<FriendGroupItem[]>([]);
  const [isCreateGroupModalVisible, setIsCreateGroupModalVisible] =
    useState<boolean>(false);

  // Lifecycle refs to prevent stale updates after unmount
  const isMountedRef = useRef<boolean>(true);
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadFriendsData = useCallback(
    async (options?: { isRefresh?: boolean }) => {
      const isRefresh = options?.isRefresh === true;

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      if (isRefresh) {
        setRefreshing(true);
      }
      setLoadError(null);

      try {
        const result = await friendsService.fetchFriendsOverview(controller.signal);

        if (!isMountedRef.current || controller.signal.aborted) {
          return;
        }

        setConnectedFriends(result.connectedFriends);
        setReceivedRequests(result.receivedRequests);
        setSentRequests(result.sentRequests);
        setFriendGroups(result.friendGroups);
        setLoadError(result.errorMessage);
      } catch (err: any) {
        if (err?.name === 'AbortError' || !isMountedRef.current) {
          return;
        }
        setLoadError(
          err?.message || 'Unable to load friends right now. Pull down to retry.'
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

  useEffect(() => {
    isMountedRef.current = true;
    loadFriendsData({ isRefresh: false });

    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, [loadFriendsData]);

  // Active source list of connected friends
  const baseConnectedFriends = useMemo(() => {
    return connectedFriends;
  }, [connectedFriends]);

  // Filtered connected friends based on search query & selected group
  const filteredFriends = useMemo(() => {
    return filterConnectedFriends(
      baseConnectedFriends,
      searchQuery,
      selectedGroupId
    );
  }, [baseConnectedFriends, searchQuery, selectedGroupId]);

  // Filtered friend groups based on search query
  const filteredGroups = useMemo(() => {
    return filterFriendGroups(friendGroups, searchQuery);
  }, [friendGroups, searchQuery]);

  // Pull-to-refresh handler
  const handleRefresh = useCallback(() => {
    loadFriendsData({ isRefresh: true });
  }, [loadFriendsData]);

  // Handlers
  const handlePressAddFriend = useCallback(() => {
    if (onOpenFindFriends) {
      onOpenFindFriends();
      return;
    }
    setIsFindFriendsOpen(true);
  }, [onOpenFindFriends]);

  const handleToggleViewAllFriends = useCallback(() => {
    if (onOpenViewAllFriends) {
      onOpenViewAllFriends();
      return;
    }
    setIsViewingAllConnectedList(true);
  }, [onOpenViewAllFriends]);

  const handlePressFriendSchedule = useCallback(
    (friend: ConnectedFriend) => {
      if (onViewFriendSchedule) {
        onViewFriendSchedule(friend.scheduleProfile);
        return;
      }
      setSelectedScheduleFriend(friend.scheduleProfile);
    },
    [onViewFriendSchedule]
  );

  const handlePressReceived = useCallback(() => {
    if (onOpenReceivedRequests) {
      onOpenReceivedRequests();
      return;
    }
    setRequestsInitialTab('received');
    setIsViewingReceivedScreen(true);
  }, [onOpenReceivedRequests]);

  const handlePressSent = useCallback(() => {
    if (onOpenSentRequests) {
      onOpenSentRequests();
      return;
    }
    setRequestsInitialTab('sent');
    setIsViewingReceivedScreen(true);
  }, [onOpenSentRequests]);

  const handleToggleManageGroups = useCallback(() => {
    if (onOpenManageGroups) {
      onOpenManageGroups();
      return;
    }
    setIsManagingGroups((prev) => !prev);
  }, [onOpenManageGroups]);

  const handleSelectGroup = useCallback(
    (group: FriendGroupItem) => {
      if (isManagingGroups) {
        if (onOpenManageGroups) {
          onOpenManageGroups(group);
          return;
        }

        const resolvedMembers =
          group.members && group.members.length > 0
            ? group.members
            : connectedFriends
                .filter((f) => group.memberIds.includes(f.id))
                .map((f) => ({
                  id: f.id,
                  fullName: f.name,
                  username: f.username,
                }));

        setSelectedGroup({
          id: group.id,
          name: group.name,
          members: resolvedMembers,
        });
        return;
      }

      setSelectedGroupId((prev) => (prev === group.id ? null : group.id));
    },
    [onOpenManageGroups, isManagingGroups, connectedFriends]
  );

  const handlePressCreateGroup = useCallback(() => {
    if (onOpenCreateGroup) {
      onOpenCreateGroup();
      return;
    }
    setIsCreateGroupModalVisible(true);
  }, [onOpenCreateGroup]);

  // Handler for group creation submission persisted via POST /api/groups
  const handleCreateGroup = useCallback(
    async (newGroup: { name: string; color?: string; memberIds: string[] }) => {
      const createdGroup = await friendsService.createFriendGroup({
        name: newGroup.name,
        memberIds: newGroup.memberIds,
      });

      if (!isMountedRef.current) return;

      setFriendGroups((prev) => [createdGroup, ...prev]);

      if (createdGroup.memberIds.length > 0) {
        setConnectedFriends((prev) =>
          prev.map((f) => {
            if (createdGroup.memberIds.includes(f.id)) {
              const existing = f.groupIds || [];
              return {
                ...f,
                groupIds: existing.includes(createdGroup.id)
                  ? existing
                  : [...existing, createdGroup.id],
              };
            }
            return f;
          })
        );
      }

      setFeedbackBanner(
        `Friend group "${createdGroup.name}" created successfully!`
      );
    },
    []
  );

  // Handler for updating a group after FriendGroupDetailsScreen persists to backend
  const handleGroupUpdated = useCallback((updatedGroup: FriendGroupItem) => {
    setFriendGroups((prev) =>
      prev.map((g) => (g.id === updatedGroup.id ? updatedGroup : g))
    );
    setConnectedFriends((prev) =>
      prev.map((f) => {
        const isMember = updatedGroup.memberIds.includes(f.id);
        const existing = f.groupIds || [];
        if (isMember && !existing.includes(updatedGroup.id)) {
          return { ...f, groupIds: [...existing, updatedGroup.id] };
        }
        if (!isMember && existing.includes(updatedGroup.id)) {
          return {
            ...f,
            groupIds: existing.filter((id) => id !== updatedGroup.id),
          };
        }
        return f;
      })
    );
    setSelectedGroup({
      id: updatedGroup.id,
      name: updatedGroup.name,
      members: updatedGroup.members || [],
    });
  }, []);

  // Handler for deleting a group after FriendGroupDetailsScreen persists to backend
  const handleGroupDeleted = useCallback((deletedGroupId: string, deletedName?: string) => {
    setFriendGroups((prev) => prev.filter((g) => g.id !== deletedGroupId));
    setConnectedFriends((prev) =>
      prev.map((f) => ({
        ...f,
        groupIds: (f.groupIds || []).filter((id) => id !== deletedGroupId),
      }))
    );
    setSelectedGroupId((prev) => (prev === deletedGroupId ? null : prev));
    setSelectedGroup(null);
    if (deletedName) {
      setFeedbackBanner(`Deleted friend group "${deletedName}".`);
    }
  }, []);

  // Handler for removing a friend via DELETE /api/friends/:friendId
  const handleRemoveFriend = useCallback(
    async (friend: ConnectedFriend | FriendAvailability) => {
      try {
        setLoadError(null);
        await friendsService.removeFriend(friend.id);
        if (!isMountedRef.current) return;
        setConnectedFriends((prev) => prev.filter((f) => f.id !== friend.id));
        setFriendGroups((prev) =>
          prev.map((g) => {
            if (!g.memberIds.includes(friend.id)) return g;
            const nextMemberIds = g.memberIds.filter((id) => id !== friend.id);
            const nextMembers = g.members?.filter((m) => m.id !== friend.id);
            return {
              ...g,
              memberIds: nextMemberIds,
              memberCount: nextMemberIds.length,
              members: nextMembers,
            };
          })
        );
        setSelectedScheduleFriend((prev) =>
          prev?.id === friend.id ? null : prev
        );
        setFeedbackBanner(`Removed ${friend.name} from your friends.`);
      } catch (err: any) {
        const message =
          err?.message || `Unable to remove ${friend.name}. Please try again.`;
        if (isMountedRef.current) {
          setLoadError(message);
        }
        throw new Error(message);
      }
    },
    []
  );

  // Handler for adding a friend from FriendSearchScreen (persisted via POST /api/friends/requests)
  const handleAddFriendFromSearch = useCallback(
    (user: DiscoverableUser, createdRequest?: FriendRequestItem) => {
      if (createdRequest) {
        setSentRequests((prev) => {
          if (prev.some((r) => r.id === createdRequest.id)) return prev;
          return [createdRequest, ...prev];
        });
      } else {
        loadFriendsData({ isRefresh: false });
      }
    },
    [loadFriendsData]
  );

  // Handler for cancelling an outgoing friend request (persisted via DELETE /api/friends/requests/:id)
  const handleCancelSentRequest = useCallback((requestId: string) => {
    setSentRequests((prev) => prev.filter((r) => r.id !== requestId));
  }, []);

  // Handlers for Acceptance and Decline optimistic state updates (persisted via /api/friends/requests/:id/*)
  const handleAcceptFriendRequest = useCallback(
    (requestId: string, newConnectedFriend?: ConnectedFriend) => {
      setReceivedRequests((prev) => prev.filter((r) => r.id !== requestId));
      if (newConnectedFriend) {
        setConnectedFriends((prev) => {
          if (prev.some((f) => f.id === newConnectedFriend.id)) return prev;
          return [newConnectedFriend, ...prev];
        });
        setFeedbackBanner(
          `Connected with ${newConnectedFriend.name}! They now appear in your Connected Friends.`
        );
      }
    },
    []
  );

  const handleDeclineFriendRequest = useCallback((requestId: string) => {
    setReceivedRequests((prev) => prev.filter((r) => r.id !== requestId));
  }, []);

  const handleRollbackFriendRequest = useCallback(
    (
      request: FriendRequestItem,
      originalIndex: number,
      optimisticFriend?: ConnectedFriend
    ) => {
      setReceivedRequests((prev) => {
        if (prev.some((r) => r.id === request.id)) return prev;
        const next = [...prev];
        const insertAt =
          originalIndex >= 0 && originalIndex <= next.length
            ? originalIndex
            : 0;
        next.splice(insertAt, 0, request);
        return next;
      });
      if (optimisticFriend) {
        setConnectedFriends((prev) =>
          prev.filter((f) => f.id !== optimisticFriend.id)
        );
      }
      setFeedbackBanner(null);
    },
    []
  );

  const handleUndoFriendRequest = useCallback(
    (requestId: string) => {
      const targetReq = receivedRequests.find((r) => r.id === requestId);
      setReceivedRequests((prev) =>
        prev.map((r) =>
          r.id === requestId ? { ...r, status: 'pending' as const } : r
        )
      );
      if (targetReq) {
        setConnectedFriends((prev) =>
          prev.filter(
            (f) =>
              f.username !== targetReq.username &&
              f.id !== targetReq.senderId &&
              f.id !== `cf-${targetReq.id}` &&
              f.name !== targetReq.name
          )
        );
        setFeedbackBanner(`Reverted friend request for ${targetReq.name}.`);
      }
    },
    [receivedRequests]
  );

  // If viewing an individual connected friend's schedule
  // Checked before isViewingAllConnectedList so opening a schedule from "View All" displays immediately
  // and pressing Back returns cleanly to the list.
  if (selectedScheduleFriend) {
    return (
      <FriendScheduleScreen
        friend={selectedScheduleFriend}
        onBack={() => setSelectedScheduleFriend(null)}
        onNavigateTab={(tab) => {
          setSelectedScheduleFriend(null);
          setIsViewingAllConnectedList(false);
          onNavigateTab?.(tab);
        }}
        sourceScreen="friends"
      />
    );
  }

  // If viewing all connected friends list (FS-06)
  if (isViewingAllConnectedList) {
    return (
      <ConnectedFriendsList
        friends={baseConnectedFriends}
        onSelectFriend={(scheduleProfile) => {
          if (onViewFriendSchedule) {
            onViewFriendSchedule(scheduleProfile);
          } else {
            setSelectedScheduleFriend(scheduleProfile);
          }
        }}
        onRemoveFriend={handleRemoveFriend}
        onBack={() => setIsViewingAllConnectedList(false)}
        onNavigateTab={(tab) => {
          setIsViewingAllConnectedList(false);
          onNavigateTab?.(tab);
        }}
        notificationBadgeCount={notificationBadgeCount}
        refreshing={refreshing}
        onRefresh={handleRefresh}
      />
    );
  }

  // If creating friend group (FS-07)
  if (isCreateGroupModalVisible) {
    return (
      <CreateFriendGroupScreen
        friends={connectedFriends}
        existingGroups={friendGroups}
        onBack={() => setIsCreateGroupModalVisible(false)}
        onNavigateTab={(tab) => {
          setIsCreateGroupModalVisible(false);
          onNavigateTab?.(tab);
        }}
        notificationBadgeCount={notificationBadgeCount}
        onCreateGroup={handleCreateGroup}
      />
    );
  }

  // If searching for friends to add (FS-02 / FS-03)
  if (isFindFriendsOpen) {
    return (
      <FriendSearchScreen
        initialQuery={searchQuery}
        sentRequests={sentRequests}
        sentCount={sentRequests.length}
        onAddFriend={handleAddFriendFromSearch}
        onCancelSentRequest={(requestId) => handleCancelSentRequest(requestId)}
        onBack={() => {
          setIsFindFriendsOpen(false);
          setSearchQuery('');
        }}
        onNavigateTab={(tab) => {
          setIsFindFriendsOpen(false);
          setSearchQuery('');
          onNavigateTab?.(tab);
        }}
        notificationBadgeCount={notificationBadgeCount}
        onViewSentRequests={() => {
          setIsFindFriendsOpen(false);
          if (onOpenSentRequests) {
            onOpenSentRequests();
          } else {
            setRequestsInitialTab('sent');
            setIsViewingReceivedScreen(true);
          }
        }}
      />
    );
  }

  // Friend Requests screen (Received & Sent tabs)
  if (isViewingReceivedScreen) {
    return (
      <ReceivedFriendRequestsScreen
        requests={receivedRequests}
        sentRequests={sentRequests}
        sentCount={sentRequests.length}
        initialTab={requestsInitialTab}
        connectedFriends={connectedFriends}
        onRefreshRequests={() => loadFriendsData({ isRefresh: true })}
        onBack={() => setIsViewingReceivedScreen(false)}
        onNavigateTab={(tab) => {
          setIsViewingReceivedScreen(false);
          onNavigateTab?.(tab);
        }}
        notificationBadgeCount={notificationBadgeCount}
        onAcceptRequest={handleAcceptFriendRequest}
        onDeclineRequest={handleDeclineFriendRequest}
        onRollbackRequest={handleRollbackFriendRequest}
        onCancelSentRequest={handleCancelSentRequest}
        onUndoRequest={handleUndoFriendRequest}
        onViewFriendSchedule={(friendSchedule) => {
          setIsViewingReceivedScreen(false);
          if (onViewFriendSchedule) {
            onViewFriendSchedule(friendSchedule);
          } else {
            setSelectedScheduleFriend(friendSchedule);
          }
        }}
      />
    );
  }

  if (selectedGroup) {
    return (
      <FriendGroupDetailsScreen
        group={selectedGroup}
        connectedFriends={connectedFriends.map((f) => ({
          id: f.id,
          fullName: f.name,
          username: f.username,
        }))}
        existingGroupNames={friendGroups.map((g) => g.name)}
        onGroupUpdated={handleGroupUpdated}
        onGroupDeleted={handleGroupDeleted}
        onNavigateTab={(tab) => {
          setSelectedGroup(null);
          onNavigateTab?.(tab);
        }}
        notificationBadgeCount={notificationBadgeCount}
        onBack={() => setSelectedGroup(null)}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={COLORS.darkGreen}
            colors={[COLORS.darkGreen]}
          />
        }
      >
        <View style={styles.contentContainer}>
          {/* 1. Header Section */}
          <View style={styles.headerSection}>
            <Text style={styles.headerTitle}>Friends</Text>
            <Text style={styles.headerSubtitle}>Your people and groups</Text>
          </View>
          <View style={styles.headerHairline} />

          {/* Non-crashing Error Banner with Retry */}
          {loadError && (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{loadError}</Text>
              <TouchableOpacity
                style={styles.retryPill}
                onPress={() => loadFriendsData({ isRefresh: false })}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Retry loading friends"
              >
                <Text style={styles.retryPillText}>Retry</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Optional Feedback Banner */}
          {feedbackBanner && (
            <TouchableOpacity
              style={styles.feedbackBanner}
              onPress={() => setFeedbackBanner(null)}
              activeOpacity={0.8}
            >
              <Text style={styles.feedbackBannerText}>{feedbackBanner}</Text>
              <Text style={styles.feedbackDismissText}>Dismiss</Text>
            </TouchableOpacity>
          )}

          {/* Initial Loading Indicator */}
          {isInitialLoading && (
            <View style={styles.loadingBanner}>
              <ActivityIndicator size="small" color={COLORS.darkGreen} />
              <Text style={styles.loadingBannerText}>Loading your friends...</Text>
            </View>
          )}

          {/* 2. Functional Search Bar & Add Friend Action Button (FS-01 / FS-02) */}
          <FriendsSearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            onClear={() => setSearchQuery('')}
            onPressAddButton={handlePressAddFriend}
            placeholder="Search friends or groups..."
          />

          {/* Find Friends Shortcut / Banner */}
          <TouchableOpacity
            style={styles.findFriendsBanner}
            onPress={handlePressAddFriend}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Find and add new friends"
          >
            <View style={styles.findFriendsBannerContent}>
              <Text style={styles.findFriendsBannerTitle}>Find Friends</Text>
              <Text style={styles.findFriendsBannerSub}>
                Search by name or username to connect and share schedules
              </Text>
            </View>
            <Text style={styles.findFriendsBannerAction}>Search →</Text>
          </TouchableOpacity>

          {/* 3. Connected Friends Section */}
          <ConnectedFriendsSection
            friends={filteredFriends}
            totalCount={
              searchQuery.trim() || selectedGroupId
                ? filteredFriends.length
                : baseConnectedFriends.length
            }
            showAll={false}
            onToggleViewAll={handleToggleViewAllFriends}
            onPressSchedule={handlePressFriendSchedule}
            searchQuery={searchQuery}
          />

          {/* 4. Pending Friend Requests Section */}
          <PendingRequestsSection
            receivedCount={receivedRequests.filter((r) => r.status === 'pending').length}
            sentCount={sentRequests.length}
            receivedRequests={receivedRequests.filter((r) => r.status === 'pending')}
            sentRequests={sentRequests}
            activePreviewType={null}
            onPressReceived={handlePressReceived}
            onPressSent={handlePressSent}
          />

          {/* 5. Friend Group Management Section */}
          <FriendGroupsSection
            groups={filteredGroups}
            totalCount={friendGroups.length}
            isManaging={isManagingGroups}
            selectedGroupId={selectedGroupId}
            onToggleManage={handleToggleManageGroups}
            onSelectGroup={handleSelectGroup}
            onPressCreateGroup={handlePressCreateGroup}
          />
        </View>
      </ScrollView>

      {/* 6. Bottom Navigation Bar */}
      <BottomNavBar
        activeTab="friends"
        onTabChange={(tab) => {
          onNavigateTab?.(tab);
        }}
        notificationBadgeCount={notificationBadgeCount}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.cream,
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight || 0) : 0,
  },
  scrollView: {
    flex: 1,
    backgroundColor: COLORS.cream,
  },
  scrollContent: {
    paddingBottom: 95,
  },
  contentContainer: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: 26,
    paddingTop: 18,
  },
  headerSection: {
    alignItems: 'center',
    marginBottom: 14,
  },
  headerHairline: {
    height: 1,
    backgroundColor: 'rgba(92, 112, 87, 0.22)',
    marginBottom: 22,
  },
  headerTitle: {
    fontFamily: FONTS.bold,
    fontSize: 28,
    color: COLORS.darkGreen,
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  headerSubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 15,
    color: '#0F1711',
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#D9DDE2',
    borderWidth: 1,
    borderColor: COLORS.friendsOliveText,
    borderRadius: 6,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 18,
  },
  feedbackBannerText: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: '#0F1711',
    marginRight: 10,
  },
  feedbackDismissText: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.darkGreen,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F6E9E7',
    borderWidth: 1,
    borderColor: '#DDA8A3',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 16,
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
  loadingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 12,
    marginBottom: 16,
    borderRadius: 10,
    backgroundColor: 'rgba(91, 105, 85, 0.08)',
  },
  loadingBannerText: {
    fontFamily: FONTS.medium,
    fontSize: 13.5,
    color: COLORS.darkGreen,
  },
  findFriendsBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(91, 105, 85, 0.1)',
    borderWidth: 1.2,
    borderColor: 'rgba(91, 105, 85, 0.25)',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 28,
  },
  findFriendsBannerContent: {
    flex: 1,
    marginRight: 12,
  },
  findFriendsBannerTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.darkGreen,
    marginBottom: 2,
  },
  findFriendsBannerSub: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: '#344738',
    lineHeight: 17,
  },
  findFriendsBannerAction: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.darkGreen,
  },
});
