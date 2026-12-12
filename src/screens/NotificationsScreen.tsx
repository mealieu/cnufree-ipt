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
  ActivityIndicator,
  AppState,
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
  validateUserInteractionInput,
} from '../mock/notificationsData';
import { notificationsService } from '../services/notificationsService';
import { NotificationCard } from '../components/notifications/NotificationCard';
import { NotificationStateView } from '../components/notifications/NotificationStateView';
import { ConfirmDialogModal } from '../components/notifications/ConfirmDialogModal';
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
  const [serverUnreadCount, setServerUnreadCount] = useState<number>(0);

  // 2. Filter Mode ('all' | 'unread') (NS-01)
  const [filterMode, setFilterMode] = useState<NotificationFilterMode>('all');

  // 3. Screen Status & Pagination ('loaded' | 'loading' | 'empty' | 'error') (NS-02 / N-17)
  const [screenStatus, setScreenStatus] =
    useState<NotificationScreenStatus>('loading');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);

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

  // 8. Block User Confirmation Dialog State
  const [blockDialogState, setBlockDialogState] = useState<{
    visible: boolean;
    targetNotification: NotificationItem | null;
    isSubmitting: boolean;
    errorMessage: string | null;
  }>({
    visible: false,
    targetNotification: null,
    isSubmitting: false,
    errorMessage: null,
  });

  // Timers and request refs for clean resource management
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const filterModeRef = useRef<NotificationFilterMode>(filterMode);
  const currentPageRef = useRef<number>(currentPage);

  useEffect(() => {
    filterModeRef.current = filterMode;
  }, [filterMode]);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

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

  // Fetch live notifications from GET /api/notifications (supports server filter & pagination)
  const loadNotifications = useCallback(
    async (options?: {
      isRefresh?: boolean;
      silent?: boolean;
      showSuccessToast?: boolean;
      filterOverride?: NotificationFilterMode;
      page?: number;
      append?: boolean;
    }) => {
      const isRefresh = options?.isRefresh === true;
      const silent = options?.silent === true;
      const showSuccessToast = options?.showSuccessToast === true;
      const append = options?.append === true;
      const targetFilter = options?.filterOverride ?? filterModeRef.current;
      const targetPage = options?.page ?? 1;

      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      if (append) {
        setIsLoadingMore(true);
      } else if (isRefresh) {
        setRefreshing(true);
      } else if (!silent) {
        setScreenStatus('loading');
      }

      try {
        const result = await notificationsService.listNotifications({
          filter: targetFilter,
          page: targetPage,
          limit: 50,
          signal: controller.signal,
        });

        if (!isMountedRef.current || controller.signal.aborted) {
          return;
        }

        let nextLength = result.notifications.length;
        if (append) {
          setNotifications((prev) => {
            const seen = new Set(prev.map((n) => n.id));
            const merged = [
              ...prev,
              ...result.notifications.filter((n) => !seen.has(n.id)),
            ];
            nextLength = merged.length;
            return merged;
          });
        } else {
          setNotifications(result.notifications);
        }

        setServerUnreadCount(result.unreadCount);
        setCurrentPage(result.page);
        setTotalPages(result.totalPages);
        setValidationErrors([]);
        setScreenStatus(nextLength === 0 ? 'empty' : 'loaded');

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

        if (append) {
          showToast({
            variant: 'error',
            title: 'Could not load more notifications',
            message: errorMessage,
          });
        } else if (isRefresh || silent) {
          if (isRefresh) {
            showToast({
              variant: 'error',
              title: 'Could not refresh notifications',
              message: errorMessage,
            });
          }
        } else {
          setScreenStatus('error');
          setValidationErrors([]);
        }
      } finally {
        if (isMountedRef.current && !controller.signal.aborted) {
          setRefreshing(false);
          setIsLoadingMore(false);
        }
      }
    },
    [showToast]
  );

  // Load notifications on mount and whenever filterMode ('all' | 'unread') changes
  useEffect(() => {
    void loadNotifications({ filterOverride: filterMode, page: 1 });
  }, [filterMode, loadNotifications]);

  // [N-18] Live synchronization: poll silently every 15s & refresh on AppState foreground
  useEffect(() => {
    if (
      viewingFriendSchedule ||
      isViewingFriendRequests ||
      isViewingFindFriends
    ) {
      return;
    }

    const POLL_INTERVAL_MS = 15_000;
    const syncNotifications = () => {
      if (currentPageRef.current > 1) {
        void notificationsService
          .getUnreadCount()
          .then((count) => {
            if (isMountedRef.current) {
              setServerUnreadCount(count);
            }
          })
          .catch(() => {
            // Ignore transient background poll errors
          });
        return;
      }

      void loadNotifications({
        silent: true,
        filterOverride: filterModeRef.current,
        page: 1,
      });
    };

    const intervalId = setInterval(() => {
      if (AppState.currentState === 'active') {
        syncNotifications();
      }
    }, POLL_INTERVAL_MS);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncNotifications();
      }
    });

    return () => {
      clearInterval(intervalId);
      appStateSub.remove();
    };
  }, [
    viewingFriendSchedule,
    isViewingFriendRequests,
    isViewingFindFriends,
    loadNotifications,
  ]);

  // Authoritative unread notifications count from backend (syncs with BottomNavBar badge)
  const unreadCount = serverUnreadCount;

  useEffect(() => {
    if (screenStatus === 'loaded' || screenStatus === 'empty') {
      onUnreadCountChange?.(unreadCount);
    }
  }, [unreadCount, screenStatus, onUnreadCountChange]);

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
    unreadCount === 0;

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
      setServerUnreadCount((prev) => Math.max(0, prev - 1));

      try {
        await notificationsService.markAsRead(target.id);
      } catch (err: any) {
        if (!isMountedRef.current) return;
        setNotifications((prev) =>
          prev.map((item) =>
            item.id === target.id ? { ...item, isRead: false } : item
          )
        );
        setServerUnreadCount((prev) => prev + 1);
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
      setServerUnreadCount((prev) => prev + 1);

      try {
        await notificationsService.markAsUnread(target.id);
      } catch (err: any) {
        if (!isMountedRef.current) return;
        setNotifications((prev) =>
          prev.map((item) =>
            item.id === target.id ? { ...item, isRead: true } : item
          )
        );
        setServerUnreadCount((prev) => Math.max(0, prev - 1));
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
      setServerUnreadCount(0);
      if (filterModeRef.current === 'unread') {
        setScreenStatus('empty');
      }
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

      // 3. Private / No-access schedule update -> show inline validation banner in place
      if (item.category === 'no_access') {
        const errors = validateUserInteractionInput({
          actionType: 'schedule_access',
          notification: item,
        });
        setValidationErrors(errors);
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

  // Open "Block this user?" confirmation modal directly when tapping the three-dots button
  const handleOpenBlockDialog = useCallback((target: NotificationItem) => {
    setBlockDialogState({
      visible: true,
      targetNotification: target,
      isSubmitting: false,
      errorMessage: null,
    });
  }, []);

  // Confirm blocking the sender via POST /api/friends/block/:userId
  const handleConfirmBlockUser = useCallback(async () => {
    const target = blockDialogState.targetNotification;
    if (!target?.actorId || blockDialogState.isSubmitting) {
      return;
    }

    setBlockDialogState((prev) => ({
      ...prev,
      isSubmitting: true,
      errorMessage: null,
    }));

    try {
      await notificationsService.blockUser(target.actorId);
      if (!isMountedRef.current) return;

      setNotifications((prev) => {
        const next = prev.filter((n) => n.actorId !== target.actorId);
        if (next.length === 0) {
          setScreenStatus('empty');
        }
        return next;
      });
      setBlockDialogState({
        visible: false,
        targetNotification: null,
        isSubmitting: false,
        errorMessage: null,
      });

      void loadNotifications({
        silent: true,
        filterOverride: filterModeRef.current,
        page: 1,
      });

      showToast({
        variant: 'success',
        title: 'User blocked',
        message: `${target.actorName} can no longer view your schedule or send requests.`,
      });
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setBlockDialogState((prev) => ({
        ...prev,
        isSubmitting: false,
        errorMessage: err?.message || 'Failed to block user. Please try again.',
      }));
    }
  }, [blockDialogState, loadNotifications, showToast]);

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
        sourceScreen="notifications"
      />
    );
  }

  // Sub-screen navigation: Received Friend Requests (FS-04 / FS-05)
  if (isViewingFriendRequests) {
    return (
      <ReceivedFriendRequestsScreen
        notificationBadgeCount={unreadCount}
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
        notificationBadgeCount={unreadCount}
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
                        onBlockUser={handleOpenBlockDialog}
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
                        onBlockUser={handleOpenBlockDialog}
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
                        onBlockUser={handleOpenBlockDialog}
                      />
                    ))}
                  </View>
                )}

                {/* Pagination: Load More older notifications */}
                {currentPage < totalPages && (
                  <TouchableOpacity
                    style={[
                      styles.loadMoreButton,
                      isLoadingMore && styles.loadMoreButtonDisabled,
                    ]}
                    onPress={() => {
                      if (!isLoadingMore) {
                        void loadNotifications({
                          page: currentPage + 1,
                          append: true,
                        });
                      }
                    }}
                    disabled={isLoadingMore}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Load more notifications"
                  >
                    {isLoadingMore ? (
                      <ActivityIndicator size="small" color="#1E3F29" />
                    ) : (
                      <Text style={styles.loadMoreButtonText}>
                        Load older notifications
                      </Text>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {/* ================= 5. BLOCK USER CONFIRMATION DIALOG (UI-57) ================= */}
      <ConfirmDialogModal
        visible={blockDialogState.visible}
        title="Block this user?"
        description="They won't be able to see your schedule or send you friend requests."
        confirmLabel="Block"
        cancelLabel="Cancel"
        userPreview={
          blockDialogState.targetNotification
            ? {
                name: blockDialogState.targetNotification.actorName,
                username: blockDialogState.targetNotification.actorUsername,
                mutualFriendsCount:
                  blockDialogState.targetNotification.mutualFriendsCount,
                initials: blockDialogState.targetNotification.actorInitials,
                avatarUrl: blockDialogState.targetNotification.actorAvatarUrl,
              }
            : undefined
        }
        isSubmitting={blockDialogState.isSubmitting}
        errorMessage={blockDialogState.errorMessage}
        onConfirm={handleConfirmBlockUser}
        onCancel={() => {
          if (!blockDialogState.isSubmitting) {
            setBlockDialogState({
              visible: false,
              targetNotification: null,
              isSubmitting: false,
              errorMessage: null,
            });
          }
        }}
      />

      {/* ================= 6. REUSABLE FLOATING SUCCESS / FEEDBACK TOAST (NS-03 / UI-57) ================= */}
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
  loadMoreButton: {
    marginTop: 8,
    marginBottom: 4,
    backgroundColor: '#CFEAD6',
    borderWidth: 1,
    borderColor: '#748C78',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadMoreButtonDisabled: {
    opacity: 0.65,
  },
  loadMoreButtonText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: '#1E3F29',
  },
});
