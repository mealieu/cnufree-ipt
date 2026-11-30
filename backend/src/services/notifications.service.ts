import { TypedSupabaseClient } from '../config/supabase';
import { AppError } from '../middleware/errorHandler';
import {
  FormattedNotificationResponse,
  formatNotificationTimestamps,
  ListNotificationsQueryInput,
  NotificationCategoryType,
} from '../schemas/notifications.schema';
import { computeInitials } from './profile.service';
import { Database } from '../types/database.types';

type NotificationRow = Database['public']['Tables']['notifications']['Row'];

export class NotificationService {
  /**
   * Transforms a database notification row and its associated actor profile into a frontend model.
   */
  static formatNotification(
    row: NotificationRow,
    actorProfile?: {
      id: string;
      full_name: string;
      username: string;
      avatar_url: string | null;
    } | null
  ): FormattedNotificationResponse {
    const { timeGroup, timestampLabel } = formatNotificationTimestamps(
      row.created_at
    );

    const actorFullName = actorProfile?.full_name || actorProfile?.username || 'A user';
    const actorUsername = actorProfile?.username || '';
    const actorInitials = computeInitials(null, null, actorFullName);

    let actionText = '';
    let badgeLabel = 'Notification';
    let targetScreen: 'friend_requests' | 'friend_schedule' | 'friends_list' = 'friends_list';

    switch (row.category) {
      case 'friend_request_received':
        actionText = 'sent you a friend request';
        badgeLabel = 'Friend request';
        targetScreen = 'friend_requests';
        break;
      case 'friend_request_accepted':
        actionText = 'accepted your friend request';
        badgeLabel = 'Accepted';
        targetScreen = 'friends_list';
        break;
      case 'friend_schedule_updated':
        actionText = 'updated their schedule';
        badgeLabel = 'Schedule update';
        targetScreen = 'friend_schedule';
        break;
      default:
        actionText = row.title;
        badgeLabel = 'Update';
        targetScreen = 'friends_list';
    }

    return {
      id: row.id,
      userId: row.user_id,
      category: row.category as NotificationCategoryType,
      title: row.title,
      detailText: row.detail_text,
      isRead: row.is_read,
      createdAt: row.created_at,
      timeGroup,
      timestampLabel,
      actionText,
      badgeLabel,
      targetScreen,
      actor: actorProfile
        ? {
            id: actorProfile.id,
            fullName: actorFullName,
            username: actorUsername,
            avatarUrl: actorProfile.avatar_url,
            initials: actorInitials,
          }
        : null,
      metadata: (row.metadata as Record<string, unknown>) || {},
    };
  }

  /**
   * Retrieves a paginated list of notifications for the authenticated user.
   */
  static async listNotifications(
    client: TypedSupabaseClient,
    userId: string,
    query: ListNotificationsQueryInput
  ): Promise<{
    notifications: FormattedNotificationResponse[];
    total: number;
    unreadCount: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const offset = (page - 1) * limit;

    let queryBuilder = client
      .from('notifications')
      .select('*', { count: 'exact' })
      .eq('user_id', userId);

    if (query.filter === 'unread') {
      queryBuilder = queryBuilder.eq('is_read', false);
    }

    if (query.category) {
      queryBuilder = queryBuilder.eq('category', query.category);
    }

    queryBuilder = queryBuilder
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    const { data: rows, count: totalCount, error } = await queryBuilder;

    if (error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to retrieve notifications: ${error.message}`
      );
    }

    // Fetch unread count in parallel
    const { count: unreadCount, error: unreadErr } = await client
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false);

    if (unreadErr) {
      console.warn('[NotificationService] Failed to count unread notifications:', unreadErr.message);
    }

    // Batch fetch actor profiles if present
    const actorIds = Array.from(
      new Set(
        (rows || [])
          .map((r) => r.actor_id)
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
      )
    );

    const profileMap = new Map<
      string,
      { id: string; full_name: string; username: string; avatar_url: string | null }
    >();

    if (actorIds.length > 0) {
      const { data: profiles } = await client
        .from('profiles')
        .select('id, full_name, username, avatar_url')
        .in('id', actorIds);

      if (profiles) {
        for (const p of profiles) {
          profileMap.set(p.id, p);
        }
      }
    }

    const formatted = (rows || []).map((row) =>
      this.formatNotification(row, row.actor_id ? profileMap.get(row.actor_id) : null)
    );

    const total = totalCount || 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      notifications: formatted,
      total,
      unreadCount: unreadCount || 0,
      page,
      limit,
      totalPages,
    };
  }

  /**
   * Retrieves the count of unread notifications for the authenticated user.
   */
  static async getUnreadCount(
    client: TypedSupabaseClient,
    userId: string
  ): Promise<number> {
    const { count, error } = await client
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false);

    if (error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to get unread count: ${error.message}`
      );
    }

    return count || 0;
  }

  /**
   * Marks a single notification as read, enforcing recipient ownership.
   */
  static async markAsRead(
    client: TypedSupabaseClient,
    userId: string,
    notificationId: string
  ): Promise<FormattedNotificationResponse> {
    // Check if notification exists and belongs to current user
    const { data: existing, error: fetchErr } = await client
      .from('notifications')
      .select('*')
      .eq('id', notificationId)
      .eq('user_id', userId)
      .maybeSingle();

    if (fetchErr) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to check notification: ${fetchErr.message}`
      );
    }

    if (!existing) {
      throw new AppError(
        404,
        'NOTIFICATION_NOT_FOUND',
        'Notification not found or does not belong to you.'
      );
    }

    if (existing.is_read) {
      return this.formatNotification(existing);
    }

    const { data: updated, error: updateErr } = await client
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .eq('user_id', userId)
      .select()
      .single();

    if (updateErr) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to mark notification as read: ${updateErr.message}`
      );
    }

    return this.formatNotification(updated);
  }

  /**
   * Marks all unread notifications as read for the authenticated user.
   */
  static async markAllAsRead(
    client: TypedSupabaseClient,
    userId: string
  ): Promise<{ updatedCount: number }> {
    const { data, error } = await client
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false)
      .select('id');

    if (error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to mark all notifications as read: ${error.message}`
      );
    }

    return { updatedCount: data?.length || 0 };
  }

  /**
   * Event Integration: Notifies connected friends when a user creates, updates, or deletes a schedule block.
   * Checks friend notification preferences and blocked list.
   */
  static async notifyFriendsOfScheduleChange(
    client: TypedSupabaseClient,
    userId: string,
    action: 'created' | 'updated' | 'deleted',
    scheduleTitle: string
  ): Promise<void> {
    try {
      // 1. Fetch user's profile to obtain display name
      const { data: userProfile } = await client
        .from('profiles')
        .select('id, full_name, username')
        .eq('id', userId)
        .maybeSingle();

      const userName = userProfile?.full_name || userProfile?.username || 'A friend';

      // 2. Fetch all friendships
      const { data: friendships, error: friendErr } = await client
        .from('friendships')
        .select('user_id_1, user_id_2')
        .or(`user_id_1.eq.${userId},user_id_2.eq.${userId}`);

      if (friendErr || !friendships || friendships.length === 0) {
        return;
      }

      const friendUserIds = friendships.map((f) =>
        f.user_id_1 === userId ? f.user_id_2 : f.user_id_1
      );

      // 3. Check blocked users
      const { data: blockedList } = await client
        .from('blocked_users')
        .select('blocker_id, blocked_id')
        .or(
          `blocker_id.eq.${userId},blocked_id.eq.${userId}`
        );

      const blockedSet = new Set<string>();
      if (blockedList) {
        for (const b of blockedList) {
          if (b.blocker_id === userId) blockedSet.add(b.blocked_id);
          if (b.blocked_id === userId) blockedSet.add(b.blocker_id);
        }
      }

      const eligibleFriends = friendUserIds.filter((id) => !blockedSet.has(id));
      if (eligibleFriends.length === 0) return;

      // 4. Filter by friends who have enabled notify_schedule_updates
      const { data: friendProfiles } = await client
        .from('profiles')
        .select('id, notify_schedule_updates')
        .in('id', eligibleFriends)
        .eq('notify_schedule_updates', true);

      if (!friendProfiles || friendProfiles.length === 0) return;

      const actionVerbs: Record<string, string> = {
        created: 'added a new class to their schedule',
        updated: 'updated their schedule',
        deleted: 'removed a class from their schedule',
      };

      const verb = actionVerbs[action] || 'updated their schedule';

      // 5. Insert notifications in batch
      const notificationRows = friendProfiles.map((fp) => ({
        user_id: fp.id,
        actor_id: userId,
        category: 'friend_schedule_updated',
        title: 'Friend Schedule Updated',
        detail_text: `${userName} ${verb}: "${scheduleTitle}".`,
        is_read: false,
        metadata: {
          action,
          scheduleTitle,
          actorUsername: userProfile?.username,
        },
      }));

      await client.from('notifications').insert(notificationRows);
    } catch (err: unknown) {
      console.warn('[NotificationService] Non-critical error dispatching schedule notifications:', err);
    }
  }
}
