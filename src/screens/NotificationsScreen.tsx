import React, {
  useState,
  useMemo,
  useCallback,
  useEffect,
  useRef,
} from 'react';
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
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Svg, { Path } from 'react-native-svg';
import { COLORS } from '../constants/colors';
import { FONTS } from '../constants/typography';
import {
  NotificationItem,
  NotificationFilterMode,
  NotificationScreenStatus,
  FeedbackToastConfig,
  ValidationErrorItem,
  NotificationsScreenProps,
} from '../types/notifications';
import { FriendAvailability } from '../types/dashboard';
import {
  getFilteredNotifications,
  groupNotificationsByTime,
  getUnreadNotificationCount,
  validateUserInteractionInput,
} from '../mock/notificationsData';
import { notificationsService } from '../services/notificationsService';
import { NotificationCard } from '../components/notifications/NotificationCard';
import { NotificationStateView } from '../components/notifications/NotificationStateView';
import { FeedbackToast } from '../components/notifications/FeedbackToast';
import { ValidationErrorBanner } from '../components/notifications/ValidationErrorBanner';
import { BottomNavBar } from '../components/navigation/BottomNavBar';
import { FriendScheduleScreen } from './FriendScheduleScreen';
import { ReceivedFriendRequestsScreen } from './ReceivedFriendRequestsScreen';
import { FriendSearchScreen } from './FriendSearchScreen';

export const NotificationsScreen: React.FC<NotificationsScreenProps> = ({
  onBack,
  onNavigateTab,
  onUnreadCountChange,
  onOpenFriendRequests,
  onOpenFindFriends,
  onOpenFriendSchedule,
}) => {
  // 1. Notifications Collection State (live from backend /api/notifications)
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // 2. Filter Mode ('all' | 'unread') (NS-01)
  const [filterMode, setFilterMode] = useState<NotificationFilterMode>('all');

  // 3. Screen Status ('loaded' | 'loading' | 'empty' | 'error') (NS-02)
  const [screenStatus, setScreenStatus] =
    useState<NotificationScreenStatus>('loading');

  // 4. Pull-to-refresh & Action Submitting State
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [isMarkingAllRead, setIsMarkingAllRead] = useState<boolean>(false);

  // 5. Navigation Target Sub-Screens (NS-01 navigation to relevant screens)
  const [viewingFriendSchedule, setViewingFriendSchedule] =
    useState<FriendAvailability | null>(null);
  const [isViewingFriendRequests, setIsViewingFriendRequests] =
    useState<boolean>(false);
  const [isViewingFindFriends, setIsViewingFindFriends] =
    useState<boolean>(false);

  // 6. Reusable Feedback Toast State (NS-03 / UI-57)
  const [activeToast, setActiveToast] = useState<FeedbackToastConfig | null>(
    null
  );

  // 7. Reusable Validation Error State (NS-03)
  const [validationErrors, setValidationErrors] = useState<
    ValidationErrorItem[]
  >([]);

  // Timers and request refs for clean resource management
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const fetchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      fetchAbortRef.current?.abort();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Show reusable toast helper (NS-03)
  const showToast = useCallback(
    (
      config: Omit<FeedbackToastConfig, 'id'>,
      autoDismissMs: number = 4200
    ) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setActiveToast({
        ...config,
        id: `toast-${Date.now()}`,
      });
      if (autoDismissMs > 0) {
        toastTimerRef.current = setTimeout(() => {
          if (isMountedRef.current) {
            setActiveToast(null);
          }
        }, autoDismissMs);
      }
    },
    []
  );

  // Fetch live notifications from GET /api/notifications
  const loadNotifications = useCallback(
    async (options?: {
      isRefresh?: boolean;
      silent?: boolean;
      showSuccessToast?: boolean;
    }) => {
      const isRefresh = options?.isRefresh === true;
      const silent = options?.silent === true;
      const showSuccessToast = options?.showSuccessToast === true;

      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      if (isRefresh) {
        setRefreshing(true);
      } else if (!silent) {
        setScreenStatus('loading');
      }

      try {
        const result = await notificationsService.listNotifications({
          filter: 'all',
          page: 1,
          limit: 50,
          signal: controller.signal,
        });

        if (!isMountedRef.current || controller.signal.aborted) {
          return;
        }

        setNotifications(result.notifications);
        setValidationErrors([]);
        setScreenStatus(result.notifications.length === 0 ? 'empty' : 'loaded');

        if (showSuccessToast) {
          showToast({
            variant: 'success',
            title: 'Notifications reloaded',
            message: 'Your latest requests and schedule updates are up to date.',
          });
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || !isMountedRef.current) {
          return;
        }

        const errorMessage =
          err?.message ||
          "Couldn't load notifications. Check your connection and try again.";

        if (isRefresh || silent) {
          if (isRefresh) {
            showToast({
              variant: 'error',
              title: 'Could not refresh notifications',
              message: errorMessage,
            });
          }
        } else {
          setScreenStatus('error');
          setValidationErrors([
            {
              id: `notif-load-error-${Date.now()}`,
              message: errorMessage,
            },
          ]);
        }
      } finally {
        if (isMountedRef.current && !controller.signal.aborted) {
          setRefreshing(false);
        }
      }
    },
    [showToast]
  );

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  // Unread notifications count (syncs with BottomNavBar badge)
  const unreadCount = useMemo(() => {
    if (screenStatus === 'empty') {
      return 0;
    }
    return getUnreadNotificationCount(notifications);
  }, [notifications, screenStatus]);

  useEffect(() => {
    onUnreadCountChange?.(unreadCount);
  }, [unreadCount, onUnreadCountChange]);

  // Filtered notifications according to 'all' vs 'unread'
  const filteredNotifications = useMemo(() => {
    return getFilteredNotifications(notifications, filterMode);
  }, [notifications, filterMode]);

  // Chronologically grouped notifications ('TODAY', 'YESTERDAY', 'EARLIER')
  const groupedNotifications = useMemo(() => {
    return groupNotificationsByTime(filteredNotifications);
  }, [filteredNotifications]);

  // Whether "Mark all read" is disabled
  const isMarkAllDisabled =
    isMarkingAllRead ||
    screenStatus !== 'loaded' ||
    unreadCount === 0 ||
    filteredNotifications.length === 0;

  // Persist single notification as read via PATCH /api/notifications/:id/read
  const persistMarkAsRead = useCallback(
    async (target: NotificationItem) => {
      if (target.isRead) {
        return;
      }

      setNotifications((prev) =>
        prev.map((item) =>
          item.id === target.id ? { ...item, isRead: true } : item
        )
      );

      try {
        await notificationsService.markAsRead(target.id);
      } catch (err: any) {
        if (!isMountedRef.current) return;
        setNotifications((prev) =>
          prev.map((item) =>
            item.id === target.id ? { ...item, isRead: false } : item
          )
        );
        showToast({
          variant: 'error',
          title: 'Could not mark as read',
          message: err?.message || 'Please try again.',
        });
      }
    },
    [showToast]
  );

  // Persist single notification as unread via PATCH /api/notifications/:id/unread
  const persistMarkAsUnread = useCallback(
    async (target: NotificationItem) => {
      if (!target.isRead) {
        return;
      }

      setNotifications((prev) =>
        prev.map((item) =>
          item.id === target.id ? { ...item, isRead: false } : item
        )
      );

      try {
        await notificationsService.markAsUnread(target.id);
      } catch (err: any) {
        if (!isMountedRef.current) return;
        setNotifications((prev) =>
          prev.map((item) =>
            item.id === target.id ? { ...item, isRead: true } : item
          )
        );
        showToast({
          variant: 'error',
          title: 'Could not mark as unread',
          message: err?.message || 'Please try again.',
        });
      }
    },
    [showToast]
  );

  // Toggle single notification read/unread status (persists both directions to backend)
  const handleToggleRead = useCallback(
    (target: NotificationItem) => {
      if (!target.isRead) {
        void persistMarkAsRead(target);
        return;
      }
      void persistMarkAsUnread(target);
    },
    [persistMarkAsRead, persistMarkAsUnread]
  );

  // Mark all notifications as read via PATCH /api/notifications/read-all
  const handleMarkAllRead = useCallback(async () => {
    if (isMarkAllDisabled) {
      return;
    }

    setValidationErrors([]);
    setIsMarkingAllRead(true);

    try {
      await notificationsService.markAllAsRead();
      if (!isMountedRef.current) return;

      setNotifications((prev) =>
        prev.map((item) => ({ ...item, isRead: true }))
      );
      showToast({
        variant: 'success',
        title: 'All notifications marked as read',
        message: 'Your notification inbox is completely up to date.',
      });
    } catch (err: any) {
      if (!isMountedRef.current) return;
      showToast({
        variant: 'error',
        title: 'Failed to mark all as read',
        message: err?.message || 'Please try again.',
      });
    } finally {
      if (isMountedRef.current) {
        setIsMarkingAllRead(false);
      }
    }
  }, [isMarkAllDisabled, showToast]);

  // Resolve a FriendAvailability navigation target from either linkedFriendProfile or live actorId
  const resolveFriendScheduleTarget = useCallback(
    (item: NotificationItem): FriendAvailability | null => {
      if (item.linkedFriendProfile) {
        return item.linkedFriendProfile;
      }
      if (!item.actorId) {
        return null;
      }
      return {
        id: item.actorId,
        name: item.actorName,
        nickname: item.actorName.split(/\s+/)[0] || item.actorName,
        username: item.actorUsername || undefined,
        initials: item.actorInitials,
        status: 'unknown',
        isPrivate: item.category === 'no_access',
        canViewSchedule: item.category !== 'no_access',
        groups: [],
      };
    },
    []
  );

  // Handle pressing a notification card: marks as read & navigates to relevant screen (NS-01)
  const handlePressNotification = useCallback(
    (item: NotificationItem) => {
      setValidationErrors([]);

      // Persist read state on tap
      if (!item.isRead) {
        void persistMarkAsRead(item);
      }

      // 1. Incoming friend request -> open Friend Requests screen
      if (item.category === 'friend_request_received') {
        if (onOpenFriendRequests) {
          onOpenFriendRequests();
          return;
        }
        setIsViewingFriendRequests(true);
        return;
      }

      const friendTarget = resolveFriendScheduleTarget(item);

      // 2. Accepted friend request -> open friend's live schedule or fall back to Friends tab
      if (item.category === 'friend_request_accepted') {
        if (friendTarget) {
          if (onOpenFriendSchedule) {
            onOpenFriendSchedule(friendTarget);
            return;
          }
          setViewingFriendSchedule(friendTarget);
          return;
        }
        onNavigateTab?.('friends');
        return;
      }

      // 3. Private / No-access schedule update -> validate permission & navigate to restricted schedule view
      if (item.category === 'no_access') {
        const errors = validateUserInteractionInput({
          actionType: 'schedule_access',
          notification: item,
        });
        setValidationErrors(errors);

        if (friendTarget) {
          if (onOpenFriendSchedule) {
            onOpenFriendSchedule(friendTarget);
            return;
          }
          setViewingFriendSchedule(friendTarget);
        }
        return;
      }

      // 4. Permitted friend schedule update -> navigate directly to FriendScheduleScreen
      if (friendTarget) {
        if (onOpenFriendSchedule) {
          onOpenFriendSchedule(friendTarget);
          return;
        }
        setViewingFriendSchedule(friendTarget);
      }
    },
    [
      onNavigateTab,
      onOpenFriendRequests,
      onOpenFriendSchedule,
      persistMarkAsRead,
      resolveFriendScheduleTarget,
    ]
  );

  // Retry handler from Error state (re-fetches live notifications from API)
  const handleRetryLoading = useCallback(() => {
    void loadNotifications({ showSuccessToast: true });
  }, [loadNotifications]);

  // Find Friends handler from Empty state (NS-02 / UI-54)
  const handleFindFriends = useCallback(() => {
    if (onOpenFindFriends) {
      onOpenFindFriends();
      return;
    }
    setIsViewingFindFriends(true);
  }, [onOpenFindFriends]);

  // Pull-to-refresh handler (re-fetches live notifications from API)
  const handleRefresh = useCallback(() => {
    void loadNotifications({ isRefresh: true });
  }, [loadNotifications]);

  // Sub-screen navigation: Individual Friend Schedule (UI-30 / UI-31)
  if (viewingFriendSchedule) {
    return (
      <FriendScheduleScreen
        friend={viewingFriendSchedule}
        friendId={viewingFriendSchedule.id}
        onBack={() => setViewingFriendSchedule(null)}
        onNavigateTab={(tab) => {
          setViewingFriendSchedule(null);
          onNavigateTab?.(tab);
        }}
        sourceScreen="friends"
      />
    );
  }

  // Sub-screen navigation: Received Friend Requests (FS-04 / FS-05)
  if (isViewingFriendRequests) {
    return (
      <ReceivedFriendRequestsScreen
        onBack={() => {
          setIsViewingFriendRequests(false);
          void loadNotifications({ silent: true });
        }}
        onNavigateTab={(tab) => {
          setIsViewingFriendRequests(false);
          onNavigateTab?.(tab);
        }}
        onAcceptRequest={(requestId, newFriend) => {
          const matchedNotification = notifications.find(
            (n) =>
              n.requestId === requestId ||
              n.linkedFriendRequest?.id === requestId
          );

          if (matchedNotification && !matchedNotification.isRead) {
            void persistMarkAsRead(matchedNotification);
          }

          setNotifications((prev) =>
            prev.map((n) =>
              n.requestId === requestId ||
              n.linkedFriendRequest?.id === requestId
                ? {
                    ...n,
                    isRead: true,
                    requestStatus: 'accepted',
                    actionText: 'sent you a friend request',
                    detailText: n.actorUsername
                      ? `${n.actorUsername} · You accepted · Now in your Friends`
                      : 'You accepted · Now in your Friends',
                    badgeLabel: 'Accepted',
                  }
                : n
            )
          );
          showToast({
            variant: 'success',
            title: 'Friend request accepted',
            message: `${newFriend?.name || matchedNotification?.actorName || 'Your friend'} is now in your Friends.`,
          });
        }}
        onDeclineRequest={(requestId) => {
          const matchedNotification = notifications.find(
            (n) =>
              n.requestId === requestId ||
              n.linkedFriendRequest?.id === requestId
          );

          if (matchedNotification && !matchedNotification.isRead) {
            void persistMarkAsRead(matchedNotification);
          }

          setNotifications((prev) =>
            prev.map((n) =>
              n.requestId === requestId ||
              n.linkedFriendRequest?.id === requestId
                ? {
                    ...n,
                    isRead: true,
                    requestStatus: 'declined',
                    actionText: 'sent you a friend request',
                    detailText: n.actorUsername
                      ? `${n.actorUsername} · You declined this request`
                      : 'You declined this request',
                    badgeLabel: 'Declined',
                  }
                : n
            )
          );
          showToast({
            variant: 'info',
            title: 'Friend request declined',
            message: matchedNotification
              ? `Declined friend request from ${matchedNotification.actorName}.`
              : 'Friend request declined.',
          });
        }}
      />
    );
  }

  // Sub-screen navigation: Find Friends (FS-02)
  if (isViewingFindFriends) {
    return (
      <FriendSearchScreen
        onBack={() => setIsViewingFindFriends(false)}
        onNavigateTab={(tab) => {
          setIsViewingFindFriends(false);
          onNavigateTab?.(tab);
        }}
      />
    );
  }

  const shouldShowEmptyView =
    screenStatus === 'empty' ||
    (screenStatus === 'loaded' && filteredNotifications.length === 0);

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />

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
        {/* ================= 1. TOP HEADER (UI-49 to 54) ================= */}
        <View style={styles.headerContainer}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => {
              if (onBack) {
                onBack();
              } else {
                onNavigateTab?.('home');
              }
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
              <Path
                d="M15 19L8 12L15 5"
                stroke="#4F6352"
                strokeWidth={2.3}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </TouchableOpacity>

          <View style={styles.headerTitleCol}>
            <Text style={styles.headerTitle}>Notifications</Text>
            <Text style={styles.headerSubtitle}>
              Requests and schedule updates
            </Text>
          </View>

          <View style={styles.headerRightSpacer} />
        </View>

        {/* Full-Width Horizontal Divider Line */}
        <View style={styles.headerDivider} />

        <View style={styles.contentContainer}>
          {/* ================= 2. FILTER TOGGLE & MARK ALL READ ROW ================= */}
          <View style={styles.controlsRow}>
            {/* All | Unread Segmented Pill Toggle */}
            <View style={styles.filterToggleTrack}>
              <TouchableOpacity
                style={[
                  styles.filterOption,
                  filterMode === 'all' && styles.filterOptionActive,
                ]}
                onPress={() => setFilterMode('all')}
                activeOpacity={0.85}
                accessibilityRole="tab"
                accessibilityState={{ selected: filterMode === 'all' }}
                accessibilityLabel="All notifications"
              >
                <Text
                  style={[
                    styles.filterOptionText,
                    filterMode === 'all'
                      ? styles.filterOptionTextActive
                      : styles.filterOptionTextInactive,
                  ]}
                >
                  All
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.filterOption,
                  filterMode === 'unread' && styles.filterOptionActive,
                ]}
                onPress={() => setFilterMode('unread')}
                activeOpacity={0.85}
                accessibilityRole="tab"
                accessibilityState={{ selected: filterMode === 'unread' }}
                accessibilityLabel="Unread notifications"
              >
                <Text
                  style={[
                    styles.filterOptionText,
                    filterMode === 'unread'
                      ? styles.filterOptionTextActive
                      : styles.filterOptionTextInactive,
                  ]}
                >
                  Unread
                </Text>
              </TouchableOpacity>
            </View>

            {/* Mark all read Button */}
            <TouchableOpacity
              style={[
                styles.markAllReadButton,
                isMarkAllDisabled && styles.markAllReadButtonDisabled,
              ]}
              onPress={handleMarkAllRead}
              disabled={isMarkAllDisabled}
              activeOpacity={isMarkAllDisabled ? 1 : 0.78}
              accessibilityRole="button"
              accessibilityLabel="Mark all notifications as read"
              accessibilityState={{ disabled: isMarkAllDisabled }}
            >
              <Text
                style={[
                  styles.markAllReadText,
                  isMarkAllDisabled && styles.markAllReadTextDisabled,
                ]}
              >
                Mark all read
              </Text>
            </TouchableOpacity>
          </View>

          {/* Reusable Validation Error Banner (NS-03) */}
          <ValidationErrorBanner
            errors={validationErrors}
            onDismiss={() => setValidationErrors([])}
          />

          {/* ================= 3. MAIN NOTIFICATIONS BOARD CONTAINER ================= */}
          <View style={styles.boardContainer}>
            {screenStatus === 'loading' ? (
              <NotificationStateView
                status="loading"
                filterMode={filterMode}
                onRetry={handleRetryLoading}
                onFindFriends={handleFindFriends}
              />
            ) : screenStatus === 'error' ? (
              <NotificationStateView
                status="error"
                filterMode={filterMode}
                onRetry={handleRetryLoading}
                onFindFriends={handleFindFriends}
              />
            ) : shouldShowEmptyView ? (
              <NotificationStateView
                status="empty"
                filterMode={filterMode}
                onRetry={handleRetryLoading}
                onFindFriends={handleFindFriends}
                onShowAllNotifications={() => setFilterMode('all')}
              />
            ) : (
              <View>
                {/* TODAY Section */}
                {groupedNotifications.TODAY.length > 0 && (
                  <View style={styles.timeGroupSection}>
                    <Text style={styles.timeGroupHeader}>TODAY</Text>
                    {groupedNotifications.TODAY.map((item) => (
                      <NotificationCard
                        key={item.id}
                        notification={item}
                        onPress={handlePressNotification}
                        onToggleRead={handleToggleRead}
                      />
                    ))}
                  </View>
                )}

                {/* YESTERDAY Section */}
                {groupedNotifications.YESTERDAY.length > 0 && (
                  <View style={styles.timeGroupSection}>
                    <Text style={styles.timeGroupHeader}>YESTERDAY</Text>
                    {groupedNotifications.YESTERDAY.map((item) => (
                      <NotificationCard
                        key={item.id}
                        notification={item}
                        onPress={handlePressNotification}
                        onToggleRead={handleToggleRead}
                      />
                    ))}
                  </View>
                )}

                {/* EARLIER Section */}
                {groupedNotifications.EARLIER.length > 0 && (
                  <View style={styles.earlierSection}>
                    <Text style={styles.timeGroupHeader}>EARLIER</Text>
                    {groupedNotifications.EARLIER.map((item) => (
                      <NotificationCard
                        key={item.id}
                        notification={item}
                        onPress={handlePressNotification}
                        onToggleRead={handleToggleRead}
                      />
                    ))}
                  </View>
                )}
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {/* ================= 5. REUSABLE FLOATING SUCCESS / FEEDBACK TOAST (NS-03 / UI-57) ================= */}
      <FeedbackToast
        toast={activeToast}
        onDismiss={() => setActiveToast(null)}
      />

      {/* ================= 7. BOTTOM NAVIGATION BAR ================= */}
      <BottomNavBar
        activeTab="notifications"
        onTabChange={(tab) => {
          onNavigateTab?.(tab);
        }}
        notificationBadgeCount={unreadCount}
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
    paddingBottom: 110,
  },

  /* 1. Header Section (UI-49 to 54) */
  headerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 12,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  backButton: {
    width: 34,
    height: 34,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  headerTitleCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: FONTS.bold,
    fontSize: 25,
    color: COLORS.notifHeaderGreen,
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: '#1E2A21',
    marginTop: 2,
  },
  headerRightSpacer: {
    width: 34,
  },
  headerDivider: {
    height: 1.2,
    backgroundColor: COLORS.notifDividerLine,
    width: '100%',
  },

  contentContainer: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },

  /* 2. Controls Row (All | Unread & Mark all read) */
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 12,
  },
  filterToggleTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.notifToggleTrackBg,
    borderRadius: 24,
    padding: 3,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.16,
        shadowRadius: 3,
      },
      android: {
        elevation: 2,
      },
      web: {
        boxShadow: '0 2px 4px rgba(0,0,0,0.16)',
      },
    }),
  },
  filterOption: {
    paddingVertical: 6,
    paddingHorizontal: 18,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterOptionActive: {
    backgroundColor: COLORS.notifToggleActiveBg,
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
  },
  filterOptionText: {
    fontSize: 13.5,
  },
  filterOptionTextActive: {
    fontFamily: FONTS.bold,
    color: '#FFFFFF',
  },
  filterOptionTextInactive: {
    fontFamily: FONTS.medium,
    color: '#E9EFEA',
  },

  markAllReadButton: {
    backgroundColor: '#CFEAD6',
    borderWidth: 1.2,
    borderColor: '#748C78',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markAllReadButtonDisabled: {
    backgroundColor: '#DEE6DC',
    borderColor: '#9FB0A1',
    opacity: 0.65,
  },
  markAllReadText: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: '#121F15',
  },
  markAllReadTextDisabled: {
    color: '#6C7D6F',
  },

  /* 3. Main Notifications Board Container */
  boardContainer: {
    backgroundColor: COLORS.notifBoardBg,
    borderWidth: 1.4,
    borderColor: COLORS.notifBoardBorder,
    borderRadius: 10,
    marginHorizontal: 18,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 10,
    minHeight: 485,
  },
  timeGroupSection: {
    marginBottom: 6,
  },
  earlierSection: {
    marginTop: 2,
  },
  timeGroupHeader: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.notifSectionHeader,
    letterSpacing: 0.6,
    marginBottom: 8,
    marginLeft: 4,
  },
});
