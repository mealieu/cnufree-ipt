import { z } from 'zod';

export const NOTIFICATION_CATEGORIES = [
  'friend_request_received',
  'friend_request_accepted',
  'friend_schedule_updated',
] as const;

export type NotificationCategoryType = (typeof NOTIFICATION_CATEGORIES)[number];

export const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  filter: z.enum(['all', 'unread']).default('all'),
  category: z.enum(NOTIFICATION_CATEGORIES).optional(),
});

export type ListNotificationsQueryInput = z.infer<
  typeof listNotificationsQuerySchema
>;

export const notificationIdParamSchema = z.object({
  id: z.string().uuid('Invalid notification ID. Expected UUID format.'),
});

export type NotificationIdParams = z.infer<typeof notificationIdParamSchema>;

export const sendPingSchema = z.object({
  targetUserId: z
    .string()
    .uuid('Target user ID must be a valid UUID.'),
  message: z
    .string()
    .trim()
    .max(200, 'Ping message cannot exceed 200 characters.')
    .optional(),
});

export type SendPingInput = z.infer<typeof sendPingSchema>;

export interface ActorPreview {
  id: string;
  fullName: string;
  username: string;
  avatarUrl: string | null;
  initials: string;
  bio?: string;
}

export type FriendRequestNotificationStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'cancelled';

export interface FormattedNotificationResponse {
  id: string;
  userId: string;
  category: NotificationCategoryType;
  title: string;
  detailText: string;
  isRead: boolean;
  createdAt: string;
  timeGroup: 'TODAY' | 'YESTERDAY' | 'EARLIER';
  timestampLabel: string;
  actionText: string;
  badgeLabel: string;
  targetScreen: 'friend_requests' | 'friend_schedule' | 'friends_list';
  actor: ActorPreview | null;
  metadata: Record<string, unknown>;
  requestId?: string | null;
  requestStatus?: FriendRequestNotificationStatus | null;
  mutualFriendsCount?: number;
}

/**
 * Computes time group ('TODAY' | 'YESTERDAY' | 'EARLIER') and human-friendly relative label ("5m ago").
 */
export function formatNotificationTimestamps(createdAtIso: string): {
  timeGroup: 'TODAY' | 'YESTERDAY' | 'EARLIER';
  timestampLabel: string;
} {
  const createdDate = new Date(createdAtIso);
  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - createdDate.getTime());
  const diffMinutes = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);

  // Label
  let timestampLabel: string;
  if (diffMinutes < 1) {
    timestampLabel = 'Just now';
  } else if (diffMinutes < 60) {
    timestampLabel = `${diffMinutes}m ago`;
  } else if (diffHours < 24) {
    timestampLabel = `${diffHours}h ago`;
  } else if (diffDays === 1) {
    timestampLabel = '1d ago';
  } else {
    timestampLabel = `${diffDays}d ago`;
  }

  // Time group
  const isToday =
    createdDate.getDate() === now.getDate() &&
    createdDate.getMonth() === now.getMonth() &&
    createdDate.getFullYear() === now.getFullYear();

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const isYesterday =
    createdDate.getDate() === yesterday.getDate() &&
    createdDate.getMonth() === yesterday.getMonth() &&
    createdDate.getFullYear() === yesterday.getFullYear();

  const timeGroup = isToday ? 'TODAY' : isYesterday ? 'YESTERDAY' : 'EARLIER';

  return { timeGroup, timestampLabel };
}
