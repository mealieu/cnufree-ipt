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
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine(
      (tz) => {
        try {
          Intl.DateTimeFormat(undefined, { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      },
      { message: 'Invalid IANA timezone identifier.' }
    )
    .optional(),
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

function formatCalendarDateKey(date: Date, timezone?: string): string {
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(date);
      const year = parts.find((p) => p.type === 'year')?.value;
      const month = parts.find((p) => p.type === 'month')?.value;
      const day = parts.find((p) => p.type === 'day')?.value;
      if (year && month && day) {
        return `${year}-${month}-${day}`;
      }
    } catch {
      // Fall back to local date formatting below
    }
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Computes time group ('TODAY' | 'YESTERDAY' | 'EARLIER') and human-friendly relative label ("5m ago").
 * Uses the caller's IANA timezone when provided so day boundaries match the user's local calendar date.
 */
export function formatNotificationTimestamps(
  createdAtIso: string,
  timezone?: string
): {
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

  // Time group in client timezone (or local timezone fallback)
  const createdKey = formatCalendarDateKey(createdDate, timezone);
  const todayKey = formatCalendarDateKey(now, timezone);
  const yesterdayDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayKey = formatCalendarDateKey(yesterdayDate, timezone);

  const timeGroup =
    createdKey === todayKey
      ? 'TODAY'
      : createdKey === yesterdayKey
        ? 'YESTERDAY'
        : 'EARLIER';

  return { timeGroup, timestampLabel };
}
