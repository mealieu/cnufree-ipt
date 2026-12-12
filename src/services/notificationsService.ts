import { API_BASE_URL } from '../config/api';
import {
  BackendNotificationCategory,
  NotificationCategory,
  NotificationFilterMode,
  NotificationItem,
  NotificationTimeGroup,
} from '../types/notifications';
import { authService } from './authService';

interface BackendActorPreview {
  id: string;
  fullName: string;
  username: string;
  avatarUrl: string | null;
  initials: string;
  bio?: string;
}

interface BackendFormattedNotification {
  id: string;
  userId: string;
  category: BackendNotificationCategory | string;
  title: string;
  detailText: string;
  isRead: boolean;
  createdAt: string;
  timeGroup: NotificationTimeGroup;
  timestampLabel: string;
  actionText: string;
  badgeLabel: string;
  targetScreen: 'friend_requests' | 'friend_schedule' | 'friends_list';
  actor: BackendActorPreview | null;
  metadata?: Record<string, unknown>;
  requestId?: string | null;
  requestStatus?: NotificationItem['requestStatus'];
  mutualFriendsCount?: number;
}

interface BackendListNotificationsData {
  notifications: BackendFormattedNotification[];
  total: number;
  unreadCount: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ListNotificationsResult {
  notifications: NotificationItem[];
  total: number;
  unreadCount: number;
  page: number;
  limit: number;
  totalPages: number;
}

function buildAuthHeaders(hasBody: boolean): Record<string, string> {
  const token = authService.getAccessToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function requestJson<T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    signal?: AbortSignal;
  }
): Promise<T> {
  const method = options?.method || 'GET';
  const hasBody = options?.body !== undefined;

  if (!authService.getAccessToken()) {
    throw new Error('Authentication required. Please sign in again.');
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: buildAuthHeaders(hasBody),
      body: hasBody ? JSON.stringify(options?.body) : undefined,
      signal: options?.signal,
    });

    // [N-16] Automatically refresh an expired JWT once and retry
    if (response.status === 401 && !options?.signal?.aborted) {
      const refreshed = await authService.refreshSession();
      if (refreshed && !options?.signal?.aborted) {
        response = await fetch(`${API_BASE_URL}${path}`, {
          method,
          headers: buildAuthHeaders(hasBody),
          body: hasBody ? JSON.stringify(options?.body) : undefined,
          signal: options?.signal,
        });
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    throw new Error(
      `Cannot connect to backend server at ${API_BASE_URL}. Please check your connection and try again.`
    );
  }

  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || !payload?.success) {
    const message =
      payload?.error?.message ||
      payload?.message ||
      `Request failed (${response.status})`;
    throw new Error(message);
  }

  return (payload.data ?? {}) as T;
}

function resolveClientTimezone(): string | undefined {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz.trim().length > 0 ? tz : undefined;
  } catch {
    return undefined;
  }
}

function computeLocalTimeGroup(
  createdAtIso: string | undefined,
  fallback: NotificationTimeGroup
): NotificationTimeGroup {
  if (!createdAtIso) return fallback;
  const created = new Date(createdAtIso);
  if (Number.isNaN(created.getTime())) return fallback;

  const now = new Date();
  const isSameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (isSameDay(created, now)) {
    return 'TODAY';
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameDay(created, yesterday)) {
    return 'YESTERDAY';
  }

  return 'EARLIER';
}

function normalizeHandle(username?: string | null): string {
  const trimmed = (username || '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

function computeFallbackInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function normalizeNotificationCategory(
  category: string,
  metadata?: Record<string, unknown>
): NotificationCategory {
  switch (category) {
    case 'friend_request_received':
    case 'friend_request':
      return 'friend_request_received';
    case 'friend_request_accepted':
    case 'request_accepted':
      return 'friend_request_accepted';
    case 'no_access':
      return 'no_access';
    case 'friend_schedule_updated':
    case 'schedule_update':
    default:
      if (metadata?.hasAccess === false || metadata?.isPrivate === true) {
        return 'no_access';
      }
      return 'friend_schedule_updated';
  }
}

function mapBackendNotification(
  row: BackendFormattedNotification
): NotificationItem {
  const metadata = row.metadata || {};
  const actorName =
    row.actor?.fullName?.trim() ||
    row.actor?.username?.trim() ||
    (typeof metadata.senderUsername === 'string' && metadata.senderUsername) ||
    'CNU Free User';

  const rawUsername =
    row.actor?.username ||
    (typeof metadata.senderUsername === 'string'
      ? metadata.senderUsername
      : typeof metadata.actorUsername === 'string'
      ? metadata.actorUsername
      : '');

  const actorUsername = normalizeHandle(rawUsername);
  const actorInitials =
    row.actor?.initials || computeFallbackInitials(actorName);

  const createdMs = Date.parse(row.createdAt);
  const createdAtOrder = Number.isNaN(createdMs) ? 0 : -createdMs;
  const category = normalizeNotificationCategory(row.category, metadata);

  const requestId =
    row.requestId ??
    (typeof metadata.requestId === 'string' && metadata.requestId.length > 0
      ? metadata.requestId
      : null);

  const rawRequestStatus = row.requestStatus ?? metadata.requestStatus;
  const requestStatus: NotificationItem['requestStatus'] =
    rawRequestStatus === 'pending' ||
    rawRequestStatus === 'accepted' ||
    rawRequestStatus === 'declined' ||
    rawRequestStatus === 'cancelled'
      ? rawRequestStatus
      : category === 'friend_request_received'
      ? 'pending'
      : null;

  let badgeLabel = row.badgeLabel || 'Notification';
  if (category === 'friend_request_received') {
    if (requestStatus === 'accepted') {
      badgeLabel = 'Accepted';
    } else if (requestStatus === 'declined') {
      badgeLabel = 'Declined';
    } else if (requestStatus === 'cancelled') {
      badgeLabel = 'Cancelled';
    }
  }

  const actorId =
    row.actor?.id ||
    (typeof metadata.friendId === 'string' && metadata.friendId.length > 0
      ? metadata.friendId
      : null);

  return {
    id: row.id,
    actorId,
    actorName,
    actorUsername,
    actorInitials,
    actorAvatarUrl: row.actor?.avatarUrl ?? null,
    actorBio: row.actor?.bio || '',
    actionText: row.actionText || row.title || 'sent you an update',
    detailText: row.detailText || actorUsername,
    badgeLabel,
    category,
    timestampLabel: row.timestampLabel || 'Just now',
    createdAtOrder,
    timeGroup: computeLocalTimeGroup(row.createdAt, row.timeGroup || 'TODAY'),
    isRead: Boolean(row.isRead),
    mutualFriendsCount: row.mutualFriendsCount,
    requestId,
    requestStatus,
    targetScreen: row.targetScreen || 'friends_list',
    linkedFriendProfile:
      actorId &&
      (category === 'friend_request_accepted' ||
        category === 'friend_schedule_updated' ||
        category === 'no_access')
        ? {
            id: actorId,
            name: actorName,
            nickname: actorName.split(/\s+/)[0] || actorName,
            username: actorUsername || undefined,
            initials: actorInitials,
            avatarUrl: row.actor?.avatarUrl ?? undefined,
            status: 'unknown',
            isPrivate: category === 'no_access',
            canViewSchedule: category !== 'no_access',
            groups: [],
          }
        : undefined,
  };
}

export const notificationsService = {
  /**
   * GET /api/notifications
   */
  async listNotifications(options?: {
    filter?: NotificationFilterMode;
    category?: BackendNotificationCategory;
    page?: number;
    limit?: number;
    signal?: AbortSignal;
  }): Promise<ListNotificationsResult> {
    const params = new URLSearchParams();
    params.set('filter', options?.filter || 'all');
    if (options?.category) {
      params.set('category', options.category);
    }
    params.set('page', String(options?.page || 1));
    params.set('limit', String(options?.limit || 50));
    const timezone = resolveClientTimezone();
    if (timezone) {
      params.set('timezone', timezone);
    }

    const data = await requestJson<BackendListNotificationsData>(
      `/notifications?${params.toString()}`,
      { method: 'GET', signal: options?.signal }
    );

    const rows = Array.isArray(data.notifications) ? data.notifications : [];
    const notifications = rows.map(mapBackendNotification);

    return {
      notifications,
      total: data.total ?? notifications.length,
      unreadCount:
        data.unreadCount ?? notifications.filter((n) => !n.isRead).length,
      page: data.page ?? 1,
      limit: data.limit ?? 50,
      totalPages: data.totalPages ?? 1,
    };
  },

  /**
   * GET /api/notifications/unread-count
   */
  async getUnreadCount(signal?: AbortSignal): Promise<number> {
    const data = await requestJson<{ unreadCount?: number }>(
      '/notifications/unread-count',
      { method: 'GET', signal }
    );
    return data.unreadCount ?? 0;
  },

  /**
   * PATCH /api/notifications/:id/read
   */
  async markAsRead(notificationId: string): Promise<NotificationItem | null> {
    const data = await requestJson<{
      notification?: BackendFormattedNotification;
    }>(`/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
    });
    return data.notification ? mapBackendNotification(data.notification) : null;
  },

  /**
   * PATCH /api/notifications/:id/unread
   */
  async markAsUnread(notificationId: string): Promise<NotificationItem | null> {
    const data = await requestJson<{
      notification?: BackendFormattedNotification;
    }>(`/notifications/${encodeURIComponent(notificationId)}/unread`, {
      method: 'PATCH',
    });
    return data.notification ? mapBackendNotification(data.notification) : null;
  },

  /**
   * PATCH /api/notifications/read-all
   */
  async markAllAsRead(): Promise<{ updatedCount: number }> {
    const data = await requestJson<{ updatedCount?: number }>(
      '/notifications/read-all',
      { method: 'PATCH' }
    );
    return { updatedCount: data.updatedCount ?? 0 };
  },

  /**
   * POST /api/friends/block/:userId
   */
  async blockUser(userId: string): Promise<void> {
    await requestJson(`/friends/block/${encodeURIComponent(userId)}`, {
      method: 'POST',
    });
  },
};
