import { supabaseAdmin, TypedSupabaseClient } from '../config/supabase';
import { AppError } from '../middleware/errorHandler';
import {
  FormattedNotificationResponse,
  formatNotificationTimestamps,
  FriendRequestNotificationStatus,
  ListNotificationsQueryInput,
  NotificationCategoryType,
} from '../schemas/notifications.schema';
import { computeInitials } from './profile.service';
import { Database, Json } from '../types/database.types';

type NotificationRow = Database['public']['Tables']['notifications']['Row'];

const SCHEDULE_DEDUP_WINDOW_MS = 60_000; // 60 seconds

export class NotificationService {
  /**
   * Transforms a database notification row and its associated actor profile into a frontend model.
   */
  static formatNotification(
    row: NotificationRow,
    actorProfile?: {
      id: string;
      full_name: string;
      first_name?: string;
      last_name?: string;
      username: string;
      avatar_url: string | null;
      bio?: string;
    } | null,
    extra?: {
      requestId?: string | null;
      requestStatus?: FriendRequestNotificationStatus | null;
      mutualFriendsCount?: number;
      timezone?: string;
    }
  ): FormattedNotificationResponse {
    const { timeGroup, timestampLabel } = formatNotificationTimestamps(
      row.created_at,
      extra?.timezone
    );

    const actorFullName =
      actorProfile?.full_name ||
      `${actorProfile?.first_name || ''} ${actorProfile?.last_name || ''}`.trim() ||
      actorProfile?.username ||
      'A user';
    const rawUsername = (actorProfile?.username || '').trim();
    const actorUsername = rawUsername
      ? rawUsername.startsWith('@')
        ? rawUsername
        : `@${rawUsername}`
      : '';
    const actorInitials = computeInitials(
      actorProfile?.first_name ?? null,
      actorProfile?.last_name ?? null,
      actorFullName
    );

    let actionText = '';
    let badgeLabel = 'Notification';
    let detailText = row.detail_text;
    let targetScreen: 'friend_requests' | 'friend_schedule' | 'friends_list' =
      'friends_list';

    const metadata = (row.metadata as Record<string, unknown>) || {};
    const metaRequestId =
      typeof metadata.requestId === 'string' && metadata.requestId.length > 0
        ? metadata.requestId
        : null;
    const rawMetaStatus = metadata.requestStatus;
    const metaRequestStatus: FriendRequestNotificationStatus | null =
      rawMetaStatus === 'pending' ||
      rawMetaStatus === 'accepted' ||
      rawMetaStatus === 'declined' ||
      rawMetaStatus === 'cancelled'
        ? rawMetaStatus
        : null;

    const resolvedRequestId = extra?.requestId ?? metaRequestId;
    const resolvedRequestStatus: FriendRequestNotificationStatus | null =
      row.category === 'friend_request_received'
        ? (extra?.requestStatus ?? metaRequestStatus ?? 'pending')
        : null;

    const mutualCount = extra?.mutualFriendsCount;
    const mutualLabel =
      typeof mutualCount === 'number' && mutualCount > 0
        ? `${mutualCount} ${mutualCount === 1 ? 'mutual friend' : 'mutual friends'}`
        : null;

    switch (row.category) {
      case 'friend_request_received':
        actionText = 'sent you a friend request';
        if (resolvedRequestStatus === 'accepted') {
          badgeLabel = 'Accepted';
          targetScreen = 'friends_list';
          if (detailText.toLowerCase().includes('sent you a friend request')) {
            detailText = actorUsername
              ? `${actorUsername} · You accepted · Now in your Friends`
              : 'You accepted this friend request · Now in your Friends';
          }
        } else if (resolvedRequestStatus === 'declined') {
          badgeLabel = 'Declined';
          targetScreen = 'friend_requests';
          if (detailText.toLowerCase().includes('sent you a friend request')) {
            detailText = actorUsername
              ? `${actorUsername} · You declined this request`
              : 'You declined this friend request.';
          }
        } else if (resolvedRequestStatus === 'cancelled') {
          badgeLabel = 'Cancelled';
          targetScreen = 'friend_requests';
          if (detailText.toLowerCase().includes('sent you a friend request')) {
            detailText = actorUsername
              ? `${actorUsername} · Request cancelled`
              : 'This friend request was cancelled.';
          }
        } else {
          badgeLabel = 'Friend request';
          targetScreen = 'friend_requests';
          if (detailText.toLowerCase().includes('sent you a friend request')) {
            if (actorUsername && mutualLabel) {
              detailText = `${actorUsername} · ${mutualLabel}`;
            } else if (actorUsername) {
              detailText = actorUsername;
            } else if (mutualLabel) {
              detailText = mutualLabel;
            }
          }
        }
        break;
      case 'friend_request_accepted':
        actionText = 'accepted your friend request';
        badgeLabel = 'Accepted';
        targetScreen = 'friends_list';
        if (detailText.toLowerCase().includes('accepted your friend request')) {
          detailText = actorUsername
            ? `${actorUsername} · Now in your Friends`
            : 'Now in your Friends';
        }
        break;
      case 'friend_schedule_updated':
        if (metadata.type === 'availability_ping') {
          actionText = 'pinged you to catch up';
          badgeLabel = 'Ping';
          targetScreen = 'friend_schedule';
        } else {
          actionText = 'updated their schedule';
          badgeLabel = 'Schedule update';
          targetScreen = 'friend_schedule';
          if (detailText.toLowerCase().includes('updated their schedule')) {
            detailText = actorUsername
              ? `${actorUsername} · Tap to view schedule`
              : 'Tap to view updated schedule';
          }
        }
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
      detailText,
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
            bio: actorProfile.bio || '',
          }
        : null,
      metadata,
      ...(resolvedRequestId ? { requestId: resolvedRequestId } : {}),
      ...(resolvedRequestStatus ? { requestStatus: resolvedRequestStatus } : {}),
      ...(typeof mutualCount === 'number'
        ? { mutualFriendsCount: mutualCount }
        : {}),
    };
  }

  /**
   * Retrieves a paginated list of notifications for the authenticated user.
   * Uses the user-scoped RLS Supabase client and surfaces all database errors explicitly.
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

    const unreadQuery = client
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false);

    // Execute list and unread-count queries concurrently
    const [listResult, unreadResult] = await Promise.all([
      queryBuilder,
      unreadQuery,
    ]);

    if (listResult.error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to retrieve notifications: ${listResult.error.message}`
      );
    }

    if (unreadResult.error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to count unread notifications: ${unreadResult.error.message}`
      );
    }

    const rows = listResult.data || [];
    const totalCount = listResult.count ?? 0;
    const unreadCount = unreadResult.count ?? 0;

    // Batch fetch actor profiles if present
    const actorIds = Array.from(
      new Set(
        rows
          .map((r) => r.actor_id)
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
      )
    );

    const profileMap = new Map<
      string,
      {
        id: string;
        full_name: string;
        first_name?: string;
        last_name?: string;
        username: string;
        avatar_url: string | null;
        bio?: string;
      }
    >();

    if (actorIds.length > 0) {
      const { data: profiles, error: profileErr } = await client
        .from('profiles')
        .select('id, full_name, first_name, last_name, username, avatar_url, bio')
        .in('id', actorIds);

      if (profileErr) {
        throw new AppError(
          500,
          'DATABASE_ERROR',
          `Failed to load notification actor profiles: ${profileErr.message}`
        );
      }

      if (profiles) {
        for (const p of profiles) {
          profileMap.set(p.id, p);
        }
      }
    }

    // Batch-compute mutual friends counts for notification actors
    const mutualCountByActor = new Map<string, number>();
    if (actorIds.length > 0) {
      const [{ data: myFriendships }, { data: actorFriendships }] =
        await Promise.all([
          client
            .from('friendships')
            .select('user_id_1, user_id_2')
            .or(`user_id_1.eq.${userId},user_id_2.eq.${userId}`),
          client
            .from('friendships')
            .select('user_id_1, user_id_2')
            .or(
              `user_id_1.in.(${actorIds.join(',')}),user_id_2.in.(${actorIds.join(',')})`
            ),
        ]);

      const myFriendsSet = new Set<string>();
      for (const f of myFriendships || []) {
        myFriendsSet.add(f.user_id_1 === userId ? f.user_id_2 : f.user_id_1);
      }

      const actorFriendsMap = new Map<string, Set<string>>();
      for (const aId of actorIds) {
        actorFriendsMap.set(aId, new Set());
      }
      for (const f of actorFriendships || []) {
        if (actorFriendsMap.has(f.user_id_1)) {
          actorFriendsMap.get(f.user_id_1)!.add(f.user_id_2);
        }
        if (actorFriendsMap.has(f.user_id_2)) {
          actorFriendsMap.get(f.user_id_2)!.add(f.user_id_1);
        }
      }

      for (const aId of actorIds) {
        let count = 0;
        const theirFriends = actorFriendsMap.get(aId) || new Set();
        for (const fId of theirFriends) {
          if (fId !== userId && myFriendsSet.has(fId)) {
            count += 1;
          }
        }
        mutualCountByActor.set(aId, count);
      }
    }

    // Batch-resolve authoritative friend_requests status for incoming friend request notifications
    const friendRequestRows = rows.filter(
      (r) => r.category === 'friend_request_received'
    );
    const requestById = new Map<
      string,
      { id: string; sender_id: string; status: FriendRequestNotificationStatus }
    >();
    const latestRequestBySender = new Map<
      string,
      { id: string; sender_id: string; status: FriendRequestNotificationStatus }
    >();

    if (friendRequestRows.length > 0) {
      const senderIds = Array.from(
        new Set(
          friendRequestRows
            .map((r) => r.actor_id)
            .filter((id): id is string => typeof id === 'string' && id.length > 0)
        )
      );

      if (senderIds.length > 0) {
        const { data: requests } = await client
          .from('friend_requests')
          .select('id, sender_id, status, created_at')
          .eq('receiver_id', userId)
          .in('sender_id', senderIds)
          .order('created_at', { ascending: false });

        for (const req of requests || []) {
          const validStatus: FriendRequestNotificationStatus =
            req.status === 'pending' ||
            req.status === 'accepted' ||
            req.status === 'declined' ||
            req.status === 'cancelled'
              ? req.status
              : 'pending';
          const entry = {
            id: req.id,
            sender_id: req.sender_id,
            status: validStatus,
          };
          requestById.set(req.id, entry);
          if (!latestRequestBySender.has(req.sender_id)) {
            latestRequestBySender.set(req.sender_id, entry);
          }
        }
      }
    }

    const formatted = rows.map((row) => {
      const metadata = (row.metadata as Record<string, unknown>) || {};
      const metaReqId =
        typeof metadata.requestId === 'string' ? metadata.requestId : null;
      const matchedRequest =
        (metaReqId ? requestById.get(metaReqId) : undefined) ||
        (row.actor_id ? latestRequestBySender.get(row.actor_id) : undefined);

      return this.formatNotification(
        row,
        row.actor_id ? profileMap.get(row.actor_id) : null,
        {
          ...(row.category === 'friend_request_received'
            ? {
                requestId: matchedRequest?.id ?? metaReqId,
                requestStatus: matchedRequest?.status ?? undefined,
              }
            : {}),
          mutualFriendsCount: row.actor_id
            ? mutualCountByActor.get(row.actor_id)
            : undefined,
          timezone: query.timezone,
        }
      );
    });

    const totalPages = Math.max(1, Math.ceil(totalCount / limit));

    return {
      notifications: formatted,
      total: totalCount,
      unreadCount,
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

    return count ?? 0;
  }

  /**
   * Helper to load a single actor profile preview when formatting a single notification.
   */
  private static async fetchActorProfile(
    client: TypedSupabaseClient,
    actorId: string | null
  ): Promise<{
    id: string;
    full_name: string;
    first_name?: string;
    last_name?: string;
    username: string;
    avatar_url: string | null;
    bio?: string;
  } | null> {
    if (!actorId) return null;

    const { data, error } = await client
      .from('profiles')
      .select('id, full_name, first_name, last_name, username, avatar_url, bio')
      .eq('id', actorId)
      .maybeSingle();

    if (error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to load actor profile: ${error.message}`
      );
    }

    return data;
  }

  /**
   * Sets a single notification's read status (read or unread),
   * enforcing recipient ownership via RLS and explicit user_id filter.
   */
  static async setReadStatus(
    client: TypedSupabaseClient,
    userId: string,
    notificationId: string,
    isRead: boolean
  ): Promise<FormattedNotificationResponse> {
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

    if (existing.is_read === isRead) {
      const actor = await this.fetchActorProfile(client, existing.actor_id);
      return this.formatNotification(existing, actor);
    }

    const { data: updated, error: updateErr } = await client
      .from('notifications')
      .update({ is_read: isRead })
      .eq('id', notificationId)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (updateErr) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to update notification read status: ${updateErr.message}`
      );
    }

    const actor = await this.fetchActorProfile(client, updated.actor_id);
    return this.formatNotification(updated, actor);
  }

  /**
   * Marks a single notification as read, enforcing recipient ownership via RLS and explicit user_id filter.
   */
  static async markAsRead(
    client: TypedSupabaseClient,
    userId: string,
    notificationId: string
  ): Promise<FormattedNotificationResponse> {
    return this.setReadStatus(client, userId, notificationId, true);
  }

  /**
   * Marks a single notification as unread, enforcing recipient ownership via RLS and explicit user_id filter.
   */
  static async markAsUnread(
    client: TypedSupabaseClient,
    userId: string,
    notificationId: string
  ): Promise<FormattedNotificationResponse> {
    return this.setReadStatus(client, userId, notificationId, false);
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

    return { updatedCount: data?.length ?? 0 };
  }

  /**
   * Synchronizes the recipient's incoming `friend_request_received` notification(s)
   * when a friend request is accepted, declined, or cancelled so it no longer appears pending/unread
   * and does not suppress re-sent request notifications.
   */
  static async syncFriendRequestNotificationStatus(
    client: TypedSupabaseClient,
    params: {
      recipientUserId: string;
      senderUserId: string;
      requestId: string;
      status: 'accepted' | 'declined' | 'cancelled';
      senderName?: string;
    }
  ): Promise<void> {
    try {
      // Recipient updates their own notification via RLS client;
      // sender-initiated cancellation uses supabaseAdmin strictly scoped to this recipient/actor pair.
      const dbClient =
        params.status === 'cancelled' ? supabaseAdmin : client;

      const { data: candidates, error: fetchErr } = await dbClient
        .from('notifications')
        .select('id, metadata')
        .eq('user_id', params.recipientUserId)
        .eq('actor_id', params.senderUserId)
        .eq('category', 'friend_request_received')
        .order('created_at', { ascending: false })
        .limit(10);

      if (fetchErr || !candidates || candidates.length === 0) {
        return;
      }

      const exactMatches = candidates.filter((row) => {
        const meta = (row.metadata as Record<string, unknown>) || {};
        return meta.requestId === params.requestId;
      });
      const targetRows = exactMatches.length > 0 ? exactMatches : [candidates[0]];

      const actorDisplay = params.senderName || 'this user';
      const detailText =
        params.status === 'accepted'
          ? `You accepted ${actorDisplay}'s friend request · Now in your Friends`
          : params.status === 'declined'
            ? `You declined ${actorDisplay}'s friend request.`
            : `${actorDisplay} cancelled their friend request.`;

      const respondedAt = new Date().toISOString();

      await Promise.all(
        targetRows.map((row) => {
          const existingMeta = (row.metadata as Record<string, unknown>) || {};
          return dbClient
            .from('notifications')
            .update({
              is_read: true,
              detail_text: detailText,
              metadata: {
                ...existingMeta,
                requestId: params.requestId,
                requestStatus: params.status,
                respondedAt,
              } as Json,
            })
            .eq('id', row.id)
            .eq('user_id', params.recipientUserId);
        })
      );
    } catch (err: unknown) {
      console.warn(
        '[NotificationService] Non-critical error syncing friend request notification status:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  /**
   * Creates a single deduplicated event notification using the authenticated actor's RLS client.
   * Deduplicates against existing unread notifications with the same (recipient, actor, category, requestId).
   */
  static async createEventNotification(
    client: TypedSupabaseClient,
    params: {
      recipientUserId: string;
      actorUserId: string;
      category: NotificationCategoryType;
      title: string;
      detailText: string;
      metadata: Record<string, unknown>;
      dedupKey?: { field: string; value: string };
    }
  ): Promise<{ inserted: boolean }> {
    if (params.recipientUserId === params.actorUserId) {
      return { inserted: false };
    }

    // Internal deduplication check (does not expose recipient notifications to caller)
    if (params.dedupKey) {
      try {
        const { data: existingDup } = await supabaseAdmin
          .from('notifications')
          .select('id')
          .eq('user_id', params.recipientUserId)
          .eq('actor_id', params.actorUserId)
          .eq('category', params.category)
          .eq('is_read', false)
          .contains('metadata', {
            [params.dedupKey.field]: params.dedupKey.value,
          })
          .limit(1);

        if (existingDup && existingDup.length > 0) {
          return { inserted: false };
        }
      } catch (err: unknown) {
        console.warn(
          '[NotificationService] Deduplication check warning:',
          err instanceof Error ? err.message : String(err)
        );
      }
    }

    // Insert using user-scoped client so BE-09 RLS policies (including block checks) apply
    const { error } = await client.from('notifications').insert({
      user_id: params.recipientUserId,
      actor_id: params.actorUserId,
      category: params.category,
      title: params.title,
      detail_text: params.detailText,
      is_read: false,
      metadata: params.metadata as Json,
    });

    if (error) {
      console.warn(
        `[NotificationService] Failed to persist ${params.category} notification: ${error.message}`
      );
      return { inserted: false };
    }

    return { inserted: true };
  }

  /**
   * Event Integration: Notifies eligible connected friends when a user creates, updates,
   * or deletes a schedule block.
   *
   * Security & Privacy Rules Enforced:
   * - Respects caller's `schedule_visibility` (`only_me` -> no notifications; `selected_friends` -> permitted friends only).
   * - Excludes bidirectionally blocked users.
   * - Respects each recipient's `notify_schedule_updates` preference.
   * - NEVER leaks private schedule titles, rooms, or notes in notification text or metadata.
   * - Deduplicates rapid repeat notifications within a 60-second window.
   */
  static async notifyFriendsOfScheduleChange(
    client: TypedSupabaseClient,
    userId: string,
    action: 'created' | 'updated' | 'deleted',
    scheduleId?: string
  ): Promise<{ notifiedCount: number }> {
    try {
      // 1. Fetch caller profile & visibility setting
      const { data: userProfile, error: profileErr } = await client
        .from('profiles')
        .select('id, full_name, username, schedule_visibility')
        .eq('id', userId)
        .maybeSingle();

      if (profileErr || !userProfile) {
        if (profileErr) {
          console.warn(
            `[NotificationService] Failed to load caller profile for schedule notification: ${profileErr.message}`
          );
        }
        return { notifiedCount: 0 };
      }

      // Respect BE-09 private visibility setting
      if (userProfile.schedule_visibility === 'only_me') {
        return { notifiedCount: 0 };
      }

      const userName =
        userProfile.full_name || userProfile.username || 'A friend';

      // 2. Fetch all friendships
      const { data: friendships, error: friendErr } = await client
        .from('friendships')
        .select('user_id_1, user_id_2')
        .or(`user_id_1.eq.${userId},user_id_2.eq.${userId}`);

      if (friendErr || !friendships || friendships.length === 0) {
        if (friendErr) {
          console.warn(
            `[NotificationService] Failed to query friendships for notification: ${friendErr.message}`
          );
        }
        return { notifiedCount: 0 };
      }

      const friendUserIds = friendships.map((f) =>
        f.user_id_1 === userId ? f.user_id_2 : f.user_id_1
      );

      // 3. Exclude bidirectionally blocked users
      const { data: blockedList } = await client
        .from('blocked_users')
        .select('blocker_id, blocked_id')
        .or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`);

      const blockedSet = new Set<string>();
      if (blockedList) {
        for (const b of blockedList) {
          if (b.blocker_id === userId) blockedSet.add(b.blocked_id);
          if (b.blocked_id === userId) blockedSet.add(b.blocker_id);
        }
      }

      let eligibleFriends = friendUserIds.filter((id) => !blockedSet.has(id));
      if (eligibleFriends.length === 0) return { notifiedCount: 0 };

      // 4. If visibility is 'selected_friends', restrict to explicitly permitted friends/groups
      if (userProfile.schedule_visibility === 'selected_friends') {
        const { data: perms, error: permErr } = await client
          .from('schedule_permissions')
          .select('target_user_id, target_group_id')
          .eq('owner_id', userId);

        if (permErr || !perms || perms.length === 0) {
          return { notifiedCount: 0 };
        }

        const permittedIds = new Set<string>();
        const permittedGroupIds: string[] = [];

        for (const p of perms) {
          if (p.target_user_id) permittedIds.add(p.target_user_id);
          if (p.target_group_id) permittedGroupIds.push(p.target_group_id);
        }

        if (permittedGroupIds.length > 0) {
          const { data: groupMembers } = await client
            .from('friend_group_members')
            .select('member_id')
            .in('group_id', permittedGroupIds);

          if (groupMembers) {
            for (const gm of groupMembers) {
              permittedIds.add(gm.member_id);
            }
          }
        }

        eligibleFriends = eligibleFriends.filter((id) => permittedIds.has(id));
        if (eligibleFriends.length === 0) return { notifiedCount: 0 };
      }

      // 5. Filter by friends who have enabled `notify_schedule_updates`
      const { data: friendProfiles, error: fpErr } = await client
        .from('profiles')
        .select('id, notify_schedule_updates')
        .in('id', eligibleFriends)
        .eq('notify_schedule_updates', true);

      if (fpErr || !friendProfiles || friendProfiles.length === 0) {
        return { notifiedCount: 0 };
      }

      let recipientIds = friendProfiles.map((fp) => fp.id);

      // 6. Deduplicate recent unread schedule-update notifications within 60 seconds
      try {
        const windowStart = new Date(
          Date.now() - SCHEDULE_DEDUP_WINDOW_MS
        ).toISOString();

        const { data: recentExisting } = await supabaseAdmin
          .from('notifications')
          .select('user_id')
          .in('user_id', recipientIds)
          .eq('actor_id', userId)
          .eq('category', 'friend_schedule_updated')
          .eq('is_read', false)
          .gte('created_at', windowStart);

        if (recentExisting && recentExisting.length > 0) {
          const recentlyNotified = new Set(
            recentExisting.map((r) => r.user_id)
          );
          recipientIds = recipientIds.filter((id) => !recentlyNotified.has(id));
        }
      } catch (dedupErr: unknown) {
        console.warn(
          '[NotificationService] Schedule notification deduplication check warning:',
          dedupErr instanceof Error ? dedupErr.message : String(dedupErr)
        );
      }

      if (recipientIds.length === 0) return { notifiedCount: 0 };

      // Privacy-preserving message (NEVER expose private class titles, rooms, or notes)
      const actionMessages: Record<'created' | 'updated' | 'deleted', string> =
        {
          created: `${userName} added a new entry to their schedule.`,
          updated: `${userName} updated their schedule.`,
          deleted: `${userName} removed an entry from their schedule.`,
        };

      const detailText = actionMessages[action];

      // 7. Insert notifications using authenticated user client (enforces BE-09 RLS)
      const notificationRows = recipientIds.map((recipientId) => ({
        user_id: recipientId,
        actor_id: userId,
        category: 'friend_schedule_updated',
        title: 'Friend Schedule Updated',
        detail_text: detailText,
        is_read: false,
        metadata: {
          action,
          ...(scheduleId ? { scheduleId } : {}),
          actorUsername: userProfile.username,
        } as Json,
      }));

      const { error: insertErr } = await client
        .from('notifications')
        .insert(notificationRows);

      if (insertErr) {
        console.warn(
          `[NotificationService] Failed to insert schedule update notifications: ${insertErr.message}`
        );
        return { notifiedCount: 0 };
      }

      return { notifiedCount: notificationRows.length };
    } catch (err: unknown) {
      console.warn(
        '[NotificationService] Non-critical error dispatching schedule notifications:',
        err instanceof Error ? err.message : String(err)
      );
      return { notifiedCount: 0 };
    }
  }

  /**
   * [HS-07] Sends and persists an availability ping notification to a connected friend.
   * Validates self-ping, block-list status, and active friendship before inserting.
   */
  static async sendAvailabilityPing(
    client: TypedSupabaseClient,
    senderId: string,
    targetUserId: string,
    customMessage?: string
  ): Promise<{ notification: FormattedNotificationResponse }> {
    if (senderId === targetUserId) {
      throw new AppError(
        400,
        'CANNOT_PING_SELF',
        'You cannot send an availability ping to yourself.'
      );
    }

    const [userId1, userId2] =
      senderId < targetUserId
        ? [senderId, targetUserId]
        : [targetUserId, senderId];

    const [blockedRes, friendshipRes, senderProfileRes] = await Promise.all([
      client
        .from('blocked_users')
        .select('id')
        .or(
          `and(blocker_id.eq.${senderId},blocked_id.eq.${targetUserId}),and(blocker_id.eq.${targetUserId},blocked_id.eq.${senderId})`
        )
        .limit(1),
      client
        .from('friendships')
        .select('id')
        .eq('user_id_1', userId1)
        .eq('user_id_2', userId2)
        .maybeSingle(),
      client
        .from('profiles')
        .select('id, full_name, first_name, last_name, username, avatar_url')
        .eq('id', senderId)
        .maybeSingle(),
    ]);

    if (blockedRes.error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to verify block status: ${blockedRes.error.message}`
      );
    }

    if (blockedRes.data && blockedRes.data.length > 0) {
      throw new AppError(
        403,
        'USER_BLOCKED',
        'Cannot send an availability ping to this user.'
      );
    }

    if (friendshipRes.error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to verify friendship: ${friendshipRes.error.message}`
      );
    }

    if (!friendshipRes.data) {
      throw new AppError(
        403,
        'NOT_FRIENDS',
        'You can only ping users who are in your friends list.'
      );
    }

    const senderProfile = senderProfileRes.data;
    const senderName =
      senderProfile?.full_name ||
      `${senderProfile?.first_name || ''} ${senderProfile?.last_name || ''}`.trim() ||
      senderProfile?.username ||
      'A friend';

    const detailText = customMessage
      ? `${senderName}: ${customMessage}`
      : `${senderName} pinged you to check if you're free to catch up!`;

    const { data: inserted, error: insertErr } = await client
      .from('notifications')
      .insert({
        user_id: targetUserId,
        actor_id: senderId,
        category: 'friend_schedule_updated',
        title: 'Availability Ping',
        detail_text: detailText,
        is_read: false,
        metadata: {
          type: 'availability_ping',
          action: 'ping',
          actorUsername: senderProfile?.username || '',
        } as Json,
      })
      .select('*')
      .single();

    if (insertErr || !inserted) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to send availability ping: ${insertErr?.message || 'Insert failed'}`
      );
    }

    return {
      notification: this.formatNotification(
        inserted,
        senderProfile
          ? {
              id: senderProfile.id,
              full_name: senderName,
              username: senderProfile.username,
              avatar_url: senderProfile.avatar_url,
            }
          : null
      ),
    };
  }
}
