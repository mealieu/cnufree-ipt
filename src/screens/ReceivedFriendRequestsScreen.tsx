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
import Svg, { Path, Circle } from 'react-native-svg';
import { COLORS } from '../constants/colors';
import { FONTS } from '../constants/typography';
import {
  FriendRequestItem,
  ReceivedFriendRequestsScreenProps,
  FriendRequestStatus,
  ConnectedFriend,
} from '../types/friends';
import { friendsService } from '../services/friendsService';
import { ReceivedRequestCard } from '../components/friends/ReceivedRequestCard';
import { RequesterDetailModal } from '../components/friends/RequesterDetailModal';
import { FriendRequestConfirmModal } from '../components/friends/FriendRequestConfirmModal';
import { BottomNavBar } from '../components/navigation/BottomNavBar';
import { TabId } from '../types/navigation';

function buildConnectedFriendFromAcceptedRequest(
  request: FriendRequestItem
): ConnectedFriend {
  const friendId = request.senderId || request.id;
  const initials =
    request.initials || (request.name || 'U').slice(0, 2).toUpperCase();

  return {
    id: friendId,
    name: request.name,
    username: request.username,
    initials,
    avatarUrl: request.avatarUrl,
    mutualFriendsCount: request.mutualFriendsCount,
    groupIds: [],
    availabilitySummary: 'Availability unavailable',
    scheduleProfile: {
      id: friendId,
      name: request.name,
      username: request.username,
      initials,
      avatarUrl: request.avatarUrl,
      status: 'unknown',
      isPrivate: false,
      hasSchedule: false,
      canViewSchedule: true,
      hasMissingSchedule: true,
      groups: [],
      freeSlots: [],
      schedule: [],
    },
  };
}

export const ReceivedFriendRequestsScreen: React.FC<ReceivedFriendRequestsScreenProps> = ({
  requests,
  sentRequests,
  sentCount,
  initialTab = 'received',
  onBack,
  onNavigateTab,
  notificationBadgeCount = 0,
  onAcceptRequest,
  onDeclineRequest,
  onRollbackRequest,
  onUndoRequest,
  onCancelSentRequest,
  onSwitchToSent,
  onViewFriendSchedule,
  onRefreshRequests,
}) => {
  // Live state for received & sent requests
  const [requestsList, setRequestsList] = useState<FriendRequestItem[]>(
    requests ?? []
  );
  const [sentRequestsList, setSentRequestsList] = useState<FriendRequestItem[]>(
    sentRequests ?? []
  );
  const [hasLoadedSentList, setHasLoadedSentList] = useState<boolean>(
    sentRequests !== undefined
  );
  const [isLoading, setIsLoading] = useState<boolean>(requests === undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cancellingRequestId, setCancellingRequestId] = useState<string | null>(null);

  // Segmented Tab ('received' vs 'sent')
  const [activeSegmentTab, setActiveSegmentTab] = useState<'received' | 'sent'>(
    initialTab
  );

  // Selected requester for detail bottom sheet
  const [selectedRequester, setSelectedRequester] = useState<FriendRequestItem | null>(null);

  // Confirmation Modal state for FS-05 (Acceptance & Decline confirmation)
  const [confirmModalConfig, setConfirmModalConfig] = useState<{
    visible: boolean;
    type: 'accept' | 'decline';
    request: FriendRequestItem | null;
  }>({
    visible: false,
    type: 'accept',
    request: null,
  });

  // Action submission state
  const [isSubmittingAction, setIsSubmittingAction] = useState<boolean>(false);

  // Submission Feedback Banner state
  const [submissionFeedback, setSubmissionFeedback] = useState<{
    message: string;
    type: 'success' | 'info';
    requestId?: string;
    newFriend?: ConnectedFriend;
  } | null>(null);

  // Pull-to-refresh
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const isMountedRef = useRef<boolean>(true);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRequestIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (requests !== undefined) {
      setRequestsList(requests);
      setIsLoading(false);
    }
  }, [requests]);

  useEffect(() => {
    setActiveSegmentTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (sentRequests !== undefined) {
      setSentRequestsList(sentRequests);
      setHasLoadedSentList(true);
    }
  }, [sentRequests]);

  const fetchLiveRequests = useCallback(async (isRefresh: boolean) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (isRefresh) {
      setRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setLoadError(null);

    try {
      const [received, sent] = await Promise.all([
        friendsService.listFriendRequests('received', 'pending', controller.signal),
        friendsService.listFriendRequests('sent', 'pending', controller.signal),
      ]);

      if (!isMountedRef.current || controller.signal.aborted) {
        return;
      }

      setRequestsList(received);
      setSentRequestsList(sent);
      setHasLoadedSentList(true);
    } catch (err: any) {
      if (err?.name === 'AbortError' || !isMountedRef.current) {
        return;
      }
      setLoadError(
        err?.message || 'Unable to load friend requests. Pull down to retry.'
      );
    } finally {
      if (isMountedRef.current && !controller.signal.aborted) {
        setIsLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    if (requests === undefined || sentRequests === undefined) {
      fetchLiveRequests(false);
    }

    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, [requests, sentRequests, fetchLiveRequests]);

  // Calculate pending received & sent counts dynamically
  const pendingReceivedCount = useMemo(() => {
    return requestsList.filter((req) => req.status === 'pending').length;
  }, [requestsList]);

  const effectiveSentCount =
    sentRequests !== undefined
      ? sentRequests.length
      : hasLoadedSentList
        ? sentRequestsList.length
        : sentCount ?? 0;

  // Pull-to-refresh handler
  const handleRefresh = useCallback(async () => {
    if (onRefreshRequests) {
      setRefreshing(true);
      try {
        await Promise.resolve(onRefreshRequests());
      } finally {
        if (isMountedRef.current) {
          setRefreshing(false);
        }
      }
      return;
    }
    await fetchLiveRequests(true);
  }, [onRefreshRequests, fetchLiveRequests]);

  // 1. Trigger Acceptance Confirmation Modal (FS-05)
  const handlePromptAccept = useCallback((targetRequest: FriendRequestItem) => {
    if (inFlightRequestIdsRef.current.has(targetRequest.id)) return;
    setConfirmModalConfig({
      visible: true,
      type: 'accept',
      request: targetRequest,
    });
  }, []);

  // 2. Trigger Decline Confirmation Modal (FS-05)
  const handlePromptDecline = useCallback((targetRequest: FriendRequestItem) => {
    if (inFlightRequestIdsRef.current.has(targetRequest.id)) return;
    setConfirmModalConfig({
      visible: true,
      type: 'decline',
      request: targetRequest,
    });
  }, []);

  // 3. Confirm Submission Handler — optimistic instant removal with rollback on API failure
  const handleConfirmAction = useCallback(
    async (targetRequest: FriendRequestItem) => {
      if (inFlightRequestIdsRef.current.has(targetRequest.id)) return;
      const isAccept = confirmModalConfig.type === 'accept';

      // Snapshot original position & item for rollback on failure
      const originalIndex = requestsList.findIndex(
        (r) => r.id === targetRequest.id
      );
      const snapshotRequest =
        originalIndex >= 0 ? requestsList[originalIndex] : targetRequest;
      const optimisticFriend = isAccept
        ? buildConnectedFriendFromAcceptedRequest(targetRequest)
        : undefined;

      inFlightRequestIdsRef.current.add(targetRequest.id);
      setLoadError(null);

      // Close modal & update UI instantaneously (no blocking spinner)
      setConfirmModalConfig({
        visible: false,
        type: 'accept',
        request: null,
      });
      setRequestsList((prev) => prev.filter((r) => r.id !== targetRequest.id));

      if (isAccept) {
        setSubmissionFeedback({
          message: `${targetRequest.name} is now your connected friend! You can both view each other's schedules.`,
          type: 'success',
          requestId: targetRequest.id,
          newFriend: optimisticFriend,
        });
        onAcceptRequest?.(targetRequest.id, optimisticFriend);
      } else {
        setSubmissionFeedback({
          message: `Declined friend request from ${targetRequest.name}.`,
          type: 'info',
          requestId: targetRequest.id,
        });
        onDeclineRequest?.(targetRequest.id);
      }

      try {
        if (isAccept) {
          await friendsService.acceptFriendRequest(targetRequest.id);
        } else {
          await friendsService.declineFriendRequest(targetRequest.id);
        }
      } catch (err: any) {
        if (!isMountedRef.current) return;

        // Rollback optimistic removal to original position
        setRequestsList((prev) => {
          if (prev.some((r) => r.id === snapshotRequest.id)) return prev;
          const next = [...prev];
          const insertAt =
            originalIndex >= 0 && originalIndex <= next.length
              ? originalIndex
              : 0;
          next.splice(insertAt, 0, snapshotRequest);
          return next;
        });
        setSubmissionFeedback((prev) =>
          prev?.requestId === targetRequest.id ? null : prev
        );
        onRollbackRequest?.(
          snapshotRequest,
          originalIndex >= 0 ? originalIndex : 0,
          optimisticFriend
        );
        setLoadError(
          err?.message ||
            `Failed to ${isAccept ? 'accept' : 'decline'} friend request. Please try again.`
        );
      } finally {
        inFlightRequestIdsRef.current.delete(targetRequest.id);
      }
    },
    [
      confirmModalConfig.type,
      onAcceptRequest,
      onDeclineRequest,
      onRollbackRequest,
      requestsList,
    ]
  );

  // 4. Cancel confirmation modal
  const handleCancelModal = useCallback(() => {
    setConfirmModalConfig({
      visible: false,
      type: 'accept',
      request: null,
    });
  }, []);

  // 5. Cancel Outgoing Sent Request Handler (DELETE /api/friends/requests/:id)
  const handleCancelSent = useCallback(
    async (sentRequest: FriendRequestItem) => {
      if (cancellingRequestId) return;

      setCancellingRequestId(sentRequest.id);
      setLoadError(null);

      try {
        await friendsService.cancelFriendRequest(sentRequest.id);
        if (!isMountedRef.current) return;

        setSentRequestsList((prev) =>
          prev.filter((item) => item.id !== sentRequest.id)
        );
        setSubmissionFeedback({
          message: `Cancelled friend request to ${sentRequest.name}.`,
          type: 'info',
        });
        await Promise.resolve(onCancelSentRequest?.(sentRequest.id));
      } catch (err: any) {
        if (!isMountedRef.current) return;
        setLoadError(
          err?.message ||
            `Failed to cancel friend request to ${sentRequest.name}.`
        );
      } finally {
        if (isMountedRef.current) {
          setCancellingRequestId(null);
        }
      }
    },
    [cancellingRequestId, onCancelSentRequest]
  );

  // 6. Sent Tab Handler
  const handlePressSentTab = useCallback(() => {
    if (onSwitchToSent) {
      onSwitchToSent();
      return;
    }
    setActiveSegmentTab('sent');
  }, [onSwitchToSent]);

  // Bottom Navigation tab change
  const handleBottomTabChange = useCallback(
    (tab: TabId) => {
      onNavigateTab?.(tab);
    },
    [onNavigateTab]
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />

      {/* ================= 1. TOP HEADER NAVIGATION ================= */}
      <View style={styles.topHeader}>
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

        <Text style={styles.topHeaderTitle}>Friends</Text>

        {/* Balance layout spacer */}
        <View style={styles.headerSpacer} />
      </View>
      <View style={styles.headerHairline} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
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
          {/* ================= 2. FRIEND REQUESTS PILL CHIP ================= */}
          <View style={styles.pillChipRow}>
            <View style={styles.pillChipBadge}>
              <Text style={styles.pillChipText}>Friend Requests</Text>
            </View>
          </View>

          {/* ================= 3. SEGMENTED TABS: RECEIVED / SENT ================= */}
          <View style={styles.segmentedTabsContainer}>
            {/* Received Tab (Active Mint) */}
            <TouchableOpacity
              style={[
                styles.segmentTab,
                activeSegmentTab === 'received'
                  ? styles.segmentTabActiveReceived
                  : styles.segmentTabInactive,
              ]}
              onPress={() => setActiveSegmentTab('received')}
              activeOpacity={0.8}
              accessibilityRole="tab"
              accessibilityLabel={`Received friend requests, ${pendingReceivedCount} pending`}
              accessibilityState={{ selected: activeSegmentTab === 'received' }}
            >
              <Text
                style={[
                  styles.segmentTabText,
                  activeSegmentTab === 'received'
                    ? styles.segmentTabTextActive
                    : styles.segmentTabTextInactive,
                ]}
              >
                Received ({pendingReceivedCount})
              </Text>
            </TouchableOpacity>

            {/* Sent Tab */}
            <TouchableOpacity
              style={[
                styles.segmentTab,
                activeSegmentTab === 'sent'
                  ? styles.segmentTabActiveSent
                  : styles.segmentTabInactive,
              ]}
              onPress={handlePressSentTab}
              activeOpacity={0.8}
              accessibilityRole="tab"
              accessibilityLabel={`Sent friend requests, ${effectiveSentCount} sent`}
              accessibilityState={{ selected: activeSegmentTab === 'sent' }}
            >
              <Text
                style={[
                  styles.segmentTabText,
                  activeSegmentTab === 'sent'
                    ? styles.segmentTabTextActive
                    : styles.segmentTabTextInactive,
                ]}
              >
                Sent ({effectiveSentCount})
              </Text>
            </TouchableOpacity>
          </View>

          {/* Error Banner with Retry */}
          {loadError && (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{loadError}</Text>
              <TouchableOpacity
                style={styles.retryPill}
                onPress={() => fetchLiveRequests(false)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Retry loading friend requests"
              >
                <Text style={styles.retryPillText}>Retry</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ================= 4. SUBMISSION FEEDBACK BANNER (FS-05) ================= */}
          {submissionFeedback && (
            <View
              style={[
                styles.submissionToast,
                submissionFeedback.type === 'success'
                  ? styles.submissionToastSuccess
                  : styles.submissionToastInfo,
              ]}
            >
              <View style={styles.toastMainRow}>
                <View style={styles.toastIconWrap}>
                  {submissionFeedback.type === 'success' ? (
                    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
                      <Circle cx="12" cy="12" r="10" fill="#145A2E" />
                      <Path
                        d="M8 12L11 15L16 9"
                        stroke="#FFFFFF"
                        strokeWidth={2.4}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </Svg>
                  ) : (
                    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
                      <Circle cx="12" cy="12" r="10" fill="#5C7057" />
                      <Path
                        d="M12 8V12M12 16H12.01"
                        stroke="#FFFFFF"
                        strokeWidth={2.4}
                        strokeLinecap="round"
                      />
                    </Svg>
                  )}
                </View>

                <View style={styles.toastTextCol}>
                  <Text style={styles.toastTitleText}>
                    {submissionFeedback.type === 'success'
                      ? 'Connection State Updated'
                      : 'Friend Request Updated'}
                  </Text>
                  <Text style={styles.toastMessageText}>
                    {submissionFeedback.message}
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => setSubmissionFeedback(null)}
                  style={styles.toastDismissBtn}
                  activeOpacity={0.7}
                  accessibilityLabel="Dismiss message"
                >
                  <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
                    <Path
                      d="M18 6L6 18M6 6L18 18"
                      stroke="#425547"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </Svg>
                </TouchableOpacity>
              </View>

              {/* Toast Action Buttons Row */}
              {submissionFeedback.newFriend && onViewFriendSchedule && (
                <View style={styles.toastActionsRow}>
                  <TouchableOpacity
                    style={styles.toastScheduleBtn}
                    onPress={() => {
                      if (submissionFeedback.newFriend?.scheduleProfile) {
                        onViewFriendSchedule(
                          submissionFeedback.newFriend.scheduleProfile
                        );
                      }
                    }}
                    activeOpacity={0.75}
                  >
                    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
                      <Path
                        d="M8 7V3M16 7V3M3 11H21M5 21H19C20.1046 21 21 20.1046 21 19V7C21 5.89543 20.1046 5 19 5H5C3.89543 5 3 5.89543 3 7V19C3 20.1046 3.89543 21 5 21Z"
                        stroke="#145A2E"
                        strokeWidth={2}
                        strokeLinecap="round"
                      />
                    </Svg>
                    <Text style={styles.toastScheduleBtnText}>View Schedule</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {/* ================= 5. REQUESTS LIST OR LOADING / EMPTY STATE ================= */}
          {isLoading ? (
            <View style={styles.loadingStateBox}>
              <ActivityIndicator size="small" color={COLORS.darkGreen} />
              <Text style={styles.loadingStateText}>Loading friend requests...</Text>
            </View>
          ) : activeSegmentTab === 'received' ? (
            <View style={styles.listSection}>
              {requestsList.length === 0 ? (
                /* Empty state when no received requests exist */
                <View style={styles.emptyStateContainer}>
                  <View style={styles.emptyIconCircle}>
                    <Svg width={36} height={36} viewBox="0 0 24 24" fill="none">
                      <Circle cx="12" cy="12" r="10" stroke="#7A917A" strokeWidth={2} />
                      <Path
                        d="M8 12L11 15L16 9"
                        stroke="#1A5A31"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </Svg>
                  </View>
                  <Text style={styles.emptyTitle}>All Caught Up!</Text>
                  <Text style={styles.emptySubtitle}>
                    You have responded to all received friend requests.
                  </Text>
                </View>
              ) : (
                /* List of Received Request Cards */
                requestsList.map((request) => (
                  <ReceivedRequestCard
                    key={request.id}
                    request={request}
                    onAccept={handlePromptAccept}
                    onDecline={handlePromptDecline}
                    onUndo={
                      onUndoRequest
                        ? (req) => onUndoRequest(req.id)
                        : undefined
                    }
                    onViewDetails={(req) => setSelectedRequester(req)}
                  />
                ))
              )}
            </View>
          ) : (
            /* Sent Tab Live Outgoing Requests */
            <View style={styles.sentPreviewBox}>
              <View style={styles.sentPreviewHeader}>
                <Text style={styles.sentPreviewTitle}>
                  Outgoing Requests ({effectiveSentCount})
                </Text>
                <Text style={styles.sentPreviewSubtitle}>
                  Requests you sent waiting for acceptance.
                </Text>
              </View>

              {sentRequestsList.length === 0 ? (
                <Text style={styles.emptySubtitle}>
                  You have no pending outgoing friend requests.
                </Text>
              ) : (
                sentRequestsList.map((sent) => {
                  const isCancelling = cancellingRequestId === sent.id;
                  return (
                    <View key={sent.id} style={styles.sentItemCard}>
                      <View style={styles.sentAvatarCircle}>
                        <Text style={styles.sentAvatarText}>{sent.initials}</Text>
                      </View>
                      <View style={styles.sentInfoCol}>
                        <Text style={styles.sentName}>{sent.name}</Text>
                        <Text style={styles.sentSub}>
                          {sent.username}
                          {sent.requestedAt ? ` • ${sent.requestedAt}` : ''}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[
                          styles.sentCancelBtn,
                          Boolean(cancellingRequestId) && styles.sentCancelBtnDisabled,
                        ]}
                        onPress={() => handleCancelSent(sent)}
                        disabled={Boolean(cancellingRequestId)}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel={`Cancel friend request to ${sent.name}`}
                      >
                        {isCancelling ? (
                          <ActivityIndicator size="small" color="#7A2E29" />
                        ) : (
                          <Text style={styles.sentCancelBtnText}>Cancel</Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  );
                })
              )}

              <TouchableOpacity
                style={styles.backToReceivedBtn}
                onPress={() => setActiveSegmentTab('received')}
                activeOpacity={0.8}
              >
                <Text style={styles.backToReceivedBtnText}>
                  Back to Received Requests ({pendingReceivedCount})
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>

      {/* ================= 6. REQUESTER DETAIL BOTTOM SHEET ================= */}
      <RequesterDetailModal
        request={selectedRequester}
        visible={!!selectedRequester}
        onClose={() => setSelectedRequester(null)}
        onAccept={handlePromptAccept}
        onDecline={handlePromptDecline}
      />

      {/* ================= 7. CONFIRMATION MODAL FOR ACCEPT / DECLINE (FS-05) ================= */}
      <FriendRequestConfirmModal
        visible={confirmModalConfig.visible}
        type={confirmModalConfig.type}
        request={confirmModalConfig.request}
        isSubmitting={isSubmittingAction}
        onConfirm={handleConfirmAction}
        onCancel={handleCancelModal}
      />

      {/* ================= 8. BOTTOM NAVIGATION BAR ================= */}
      <BottomNavBar
        activeTab="friends"
        onTabChange={handleBottomTabChange}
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
  topHeader: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    backgroundColor: COLORS.cream,
  },
  backButton: {
    padding: 6,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  topHeaderTitle: {
    fontFamily: FONTS.bold,
    fontSize: 24,
    color: COLORS.darkGreen,
    letterSpacing: -0.3,
  },
  headerSpacer: {
    width: 36,
  },
  headerHairline: {
    height: 1,
    backgroundColor: 'rgba(92, 112, 87, 0.22)',
  },
  scrollView: {
    flex: 1,
    backgroundColor: COLORS.cream,
  },
  scrollContent: {
    paddingBottom: 90,
  },
  contentContainer: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: 22,
    paddingTop: 18,
  },
  pillChipRow: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  pillChipBadge: {
    alignSelf: 'center',
    backgroundColor: COLORS.requestPillDarkBg,
    paddingVertical: 9,
    paddingHorizontal: 28,
    borderRadius: 22,
    ...Platform.select({
      ios: {
        shadowColor: '#1A5A31',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.14,
        shadowRadius: 4,
      },
      android: {
        elevation: 2,
      },
      default: {},
    }),
  },
  pillChipText: {
    fontFamily: FONTS.bold,
    fontSize: 16.5,
    color: '#FAF8EF',
    letterSpacing: 0.2,
  },
  segmentedTabsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 14,
    marginBottom: 20,
  },
  segmentTab: {
    paddingVertical: 10,
    paddingHorizontal: 22,
    borderRadius: 10,
    minWidth: 130,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentTabActiveReceived: {
    backgroundColor: COLORS.requestPillActiveMint,
    borderWidth: 1.4,
    borderColor: '#748C78',
    ...Platform.select({
      ios: {
        shadowColor: '#1A5A31',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
      },
      android: {
        elevation: 1.5,
      },
      default: {},
    }),
  },
  segmentTabActiveSent: {
    backgroundColor: COLORS.requestPillActiveMint,
    borderWidth: 1.4,
    borderColor: '#748C78',
  },
  segmentTabInactive: {
    backgroundColor: COLORS.requestPillInactiveSage,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segmentTabText: {
    fontSize: 14,
    letterSpacing: 0.1,
  },
  segmentTabTextActive: {
    fontFamily: FONTS.bold,
    color: COLORS.darkGreen,
  },
  segmentTabTextInactive: {
    fontFamily: FONTS.medium,
    color: '#283B2C',
  },
  submissionToast: {
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 18,
    borderWidth: 1.2,
    ...Platform.select({
      ios: {
        shadowColor: '#1A5A31',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.12,
        shadowRadius: 6,
      },
      android: {
        elevation: 3,
      },
      default: {},
    }),
  },
  submissionToastSuccess: {
    backgroundColor: '#EDF8F1',
    borderColor: '#80D09B',
  },
  submissionToastInfo: {
    backgroundColor: '#EEF4ED',
    borderColor: '#B3CEB6',
  },
  toastMainRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  toastIconWrap: {
    marginRight: 10,
    marginTop: 2,
  },
  toastTextCol: {
    flex: 1,
  },
  toastTitleText: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.darkGreen,
    marginBottom: 2,
  },
  toastMessageText: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: '#203926',
    lineHeight: 18,
  },
  toastDismissBtn: {
    padding: 4,
    marginLeft: 6,
  },
  toastActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(26, 90, 49, 0.12)',
  },
  toastScheduleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#D7EFE0',
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#97CDA6',
  },
  toastScheduleBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.darkGreen,
  },
  toastUndoBtn: {
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BDCEBC',
  },
  toastUndoBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: '#344737',
  },
  listSection: {
    marginTop: 2,
  },
  emptyStateContainer: {
    backgroundColor: COLORS.requestCardBg,
    borderRadius: 18,
    borderWidth: 1.2,
    borderColor: COLORS.requestCardBorder,
    paddingVertical: 36,
    paddingHorizontal: 24,
    alignItems: 'center',
    marginTop: 8,
  },
  emptyIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#EBF4EA',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontFamily: FONTS.bold,
    fontSize: 18,
    color: COLORS.darkGreen,
    marginBottom: 6,
  },
  emptySubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: '#4B6250',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
    maxWidth: 280,
  },
  resetButton: {
    backgroundColor: COLORS.darkGreen,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 8,
  },
  resetButtonText: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: '#FFFFFF',
  },
  resetHelperRow: {
    alignItems: 'center',
    paddingVertical: 14,
  },
  resetLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  resetLinkText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: '#4B6250',
    textDecorationLine: 'underline',
  },
  sentPreviewBox: {
    backgroundColor: COLORS.requestCardBg,
    borderRadius: 16,
    borderWidth: 1.2,
    borderColor: COLORS.requestCardBorder,
    padding: 18,
    marginTop: 6,
  },
  sentPreviewHeader: {
    marginBottom: 14,
  },
  sentPreviewTitle: {
    fontFamily: FONTS.bold,
    fontSize: 16,
    color: COLORS.darkGreen,
    marginBottom: 4,
  },
  sentPreviewSubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: '#526956',
  },
  sentItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F8F4',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#DFE7DC',
  },
  sentAvatarCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#E1EBE0',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: '#9BB49B',
  },
  sentAvatarText: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.darkGreen,
  },
  sentInfoCol: {
    flex: 1,
  },
  sentName: {
    fontFamily: FONTS.bold,
    fontSize: 14.5,
    color: '#162419',
  },
  sentSub: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: '#556D59',
  },
  sentPendingBadge: {
    backgroundColor: '#E8F2E7',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#B0D3B0',
  },
  sentPendingText: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    color: '#1C675C',
  },
  sentCancelBtn: {
    backgroundColor: '#F6E9E7',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#DDA8A3',
    minWidth: 68,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sentCancelBtnDisabled: {
    opacity: 0.65,
  },
  sentCancelBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: '#7A2E29',
  },
  backToReceivedBtn: {
    marginTop: 12,
    alignItems: 'center',
    paddingVertical: 10,
    backgroundColor: '#E6EFE6',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#B8CBB8',
  },
  backToReceivedBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: COLORS.darkGreen,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F6E9E7',
    borderWidth: 1,
    borderColor: '#DDA8A3',
    borderRadius: 12,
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
  loadingStateBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 28,
    marginTop: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(91, 105, 85, 0.08)',
  },
  loadingStateText: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: COLORS.darkGreen,
  },
});