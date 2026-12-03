import crypto from 'crypto';
import { env } from '../config/env';
import { supabaseAdmin, TypedSupabaseClient } from '../config/supabase';
import { AppError } from '../middleware/errorHandler';
import {
  calculateExpirationDate,
  CreateSharedLinkInput,
  resolveAllowedDaysSet,
  SharedLinkPermissionType,
} from '../schemas/sharedLinks.schema';
import { formatScheduleRow } from './schedule.service';
import { computeInitials } from './profile.service';
import { Database } from '../types/database.types';
import { DayKey, parseTimeToMinutes } from '../schemas/schedule.schema';

type SharedLinkRow = Database['public']['Tables']['shared_links']['Row'];

export interface FormattedSharedLinkItem {
  id: string;
  userId: string;
  permission: SharedLinkPermissionType;
  specificHours: Record<string, unknown> | null;
  expiresAt: string;
  isEnabled: boolean;
  status: 'active' | 'expired' | 'revoked';
  createdAt: string;
  updatedAt: string;
}

export interface PublicSharedScheduleItem {
  title: string;
  isBusy: boolean;
  dayOfWeek: number | null;
  dayKey: DayKey | null;
  dayName: string | null;
  specificDate: string | null;
  isRecurring: boolean;
  startTime: string;
  endTime: string;
  startTime12h: string;
  endTime12h: string;
  timeRange: string;
  room: string | null;
  notes: string | null;
}

export interface SharedSchedulePublicView {
  owner: {
    fullName: string;
    username: string;
    avatarUrl: string | null;
    initials: string;
  };
  linkInfo: {
    permission: SharedLinkPermissionType;
    expiresAt: string;
  };
  schedules: PublicSharedScheduleItem[];
}

export class SharedLinksService {
  /**
   * Hashes a raw share token with SHA-256 for secure database storage.
   */
  static hashToken(token: string): string {
    return crypto.createHash('sha256').update(token.trim()).digest('hex');
  }

  /**
   * Transforms a database row into a structured DTO (never exposes token hash).
   */
  static formatLinkRow(row: SharedLinkRow): FormattedSharedLinkItem {
    const isExpired = new Date(row.expires_at).getTime() <= Date.now();
    let status: 'active' | 'expired' | 'revoked' = 'active';

    if (!row.is_enabled) {
      status = 'revoked';
    } else if (isExpired) {
      status = 'expired';
    }

    return {
      id: row.id,
      userId: row.user_id,
      permission: row.permission as SharedLinkPermissionType,
      specificHours: (row.specific_hours as Record<string, unknown>) || null,
      expiresAt: row.expires_at,
      isEnabled: row.is_enabled,
      status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /**
   * POST /api/share-links
   * Generates a cryptographically secure shareable link for the authenticated user.
   * Stores ONLY the SHA-256 hash in the database and returns the raw token only once.
   */
  static async createSharedLink(
    client: TypedSupabaseClient,
    userId: string,
    input: CreateSharedLinkInput
  ): Promise<{
    link: FormattedSharedLinkItem;
    token: string;
    shareUrl: string;
  }> {
    // 1. Generate cryptographically secure random token (32 bytes = 256 bits entropy)
    const rawToken = `cnu_${crypto.randomBytes(32).toString('base64url')}`;
    const tokenHash = this.hashToken(rawToken);

    // 2. Compute exact UTC expiration date
    let expiresAt: Date;
    try {
      expiresAt = calculateExpirationDate(input.expiration, input.expiresAt);
    } catch (err: unknown) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        err instanceof Error ? err.message : 'Invalid expiration configuration.'
      );
    }

    // 3. Insert record using authenticated user client (BE-09 RLS enforced)
    const { data, error } = await client
      .from('shared_links')
      .insert({
        user_id: userId,
        token: tokenHash,
        permission: input.permission,
        specific_hours:
          (input.specificHours as unknown as Database['public']['Tables']['shared_links']['Insert']['specific_hours']) ||
          null,
        expires_at: expiresAt.toISOString(),
        is_enabled: true,
      })
      .select('*')
      .single();

    if (error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to create shareable link: ${error.message}`
      );
    }

    const baseUrl = env.CLIENT_BASE_URL.replace(/\/+$/, '');
    const shareUrl = `${baseUrl}/shared/${rawToken}`;

    return {
      link: this.formatLinkRow(data),
      token: rawToken,
      shareUrl,
    };
  }

  /**
   * GET /api/share-links
   * Retrieves all shareable links created by the authenticated user.
   */
  static async listSharedLinks(
    client: TypedSupabaseClient,
    userId: string
  ): Promise<FormattedSharedLinkItem[]> {
    const { data, error } = await client
      .from('shared_links')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to retrieve shareable links: ${error.message}`
      );
    }

    return (data || []).map((row) => this.formatLinkRow(row));
  }

  /**
   * GET /api/share-links/:id
   * Retrieves a single shareable link owned by the user.
   */
  static async getSharedLinkById(
    client: TypedSupabaseClient,
    userId: string,
    linkId: string
  ): Promise<FormattedSharedLinkItem> {
    const { data, error } = await client
      .from('shared_links')
      .select('*')
      .eq('id', linkId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to fetch share link: ${error.message}`
      );
    }

    if (!data) {
      throw new AppError(
        404,
        'LINK_NOT_FOUND',
        'Shareable link not found or does not belong to you.'
      );
    }

    return this.formatLinkRow(data);
  }

  /**
   * PATCH /api/share-links/:id/revoke
   * Revokes an active share link so it can no longer be accessed.
   */
  static async revokeSharedLink(
    client: TypedSupabaseClient,
    userId: string,
    linkId: string
  ): Promise<FormattedSharedLinkItem> {
    const { data: existing, error: fetchErr } = await client
      .from('shared_links')
      .select('*')
      .eq('id', linkId)
      .eq('user_id', userId)
      .maybeSingle();

    if (fetchErr) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to check share link: ${fetchErr.message}`
      );
    }

    if (!existing) {
      throw new AppError(
        404,
        'LINK_NOT_FOUND',
        'Shareable link not found or does not belong to you.'
      );
    }

    const { data: updated, error: updateErr } = await client
      .from('shared_links')
      .update({ is_enabled: false })
      .eq('id', linkId)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (updateErr) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to revoke share link: ${updateErr.message}`
      );
    }

    return this.formatLinkRow(updated);
  }

  /**
   * DELETE /api/share-links/:id
   * Permanently deletes a share link created by the authenticated user.
   */
  static async deleteSharedLink(
    client: TypedSupabaseClient,
    userId: string,
    linkId: string
  ): Promise<{ id: string }> {
    const { data, error } = await client
      .from('shared_links')
      .delete()
      .eq('id', linkId)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle();

    if (error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to delete share link: ${error.message}`
      );
    }

    if (!data) {
      throw new AppError(
        404,
        'LINK_NOT_FOUND',
        'Shareable link not found or does not belong to you.'
      );
    }

    return { id: linkId };
  }

  /**
   * GET /api/shared/:token
   * Validates a tokenized share link strictly by SHA-256 hash, enforces server-side UTC expiration,
   * revocation, BE-09 block lists, and owner visibility, and returns permission-masked schedule data
   * without exposing unnecessary internal database IDs.
   */
  static async getSharedScheduleByToken(
    rawToken: string,
    viewerUserId?: string,
    adminClient: TypedSupabaseClient = supabaseAdmin
  ): Promise<SharedSchedulePublicView> {
    const tokenHash = this.hashToken(rawToken);

    // 1. Look up link strictly by SHA-256 hex digest (safe against PostgREST filter injection)
    const { data: link, error: linkErr } = await adminClient
      .from('shared_links')
      .select('*')
      .eq('token', tokenHash)
      .maybeSingle();

    if (linkErr) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to lookup shared link: ${linkErr.message}`
      );
    }

    if (!link) {
      throw new AppError(
        404,
        'LINK_NOT_FOUND',
        'Shareable schedule link was not found or has been removed.'
      );
    }

    // 2. Verify enabled status
    if (!link.is_enabled) {
      throw new AppError(
        404,
        'LINK_REVOKED',
        'This shareable schedule link has been revoked by the owner.'
      );
    }

    // 3. Verify server-side expiration (strict UTC check)
    const expirationDate = new Date(link.expires_at);
    if (isNaN(expirationDate.getTime()) || expirationDate.getTime() <= Date.now()) {
      throw new AppError(
        410,
        'LINK_EXPIRED',
        'This shareable schedule link has expired.'
      );
    }

    const ownerId = link.user_id;

    // 4. BE-09 Security & Bidirectional Block-list Enforcement:
    if (viewerUserId && viewerUserId !== ownerId) {
      const { data: isBlocked, error: blockErr } = await adminClient
        .from('blocked_users')
        .select('blocker_id')
        .or(
          `and(blocker_id.eq.${ownerId},blocked_id.eq.${viewerUserId}),and(blocker_id.eq.${viewerUserId},blocked_id.eq.${ownerId})`
        )
        .maybeSingle();

      if (blockErr) {
        throw new AppError(
          500,
          'DATABASE_ERROR',
          `Failed to verify access permissions: ${blockErr.message}`
        );
      }

      if (isBlocked) {
        throw new AppError(
          403,
          'ACCESS_DENIED',
          'You do not have permission to view this schedule.'
        );
      }
    }

    // 5. Fetch owner profile details & visibility rule
    const { data: ownerProfile, error: profileErr } = await adminClient
      .from('profiles')
      .select('id, full_name, username, avatar_url, schedule_visibility')
      .eq('id', ownerId)
      .maybeSingle();

    if (profileErr) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to load schedule owner profile: ${profileErr.message}`
      );
    }

    if (!ownerProfile) {
      throw new AppError(
        404,
        'USER_NOT_FOUND',
        'The owner of this shareable link could not be found.'
      );
    }

    // Respect BE-09 private visibility setting
    if (
      ownerProfile.schedule_visibility === 'only_me' &&
      viewerUserId !== ownerId
    ) {
      throw new AppError(
        403,
        'VISIBILITY_RESTRICTED',
        'The owner of this link has set their schedule visibility to private.'
      );
    }

    // 6. Fetch owner schedules
    const { data: rawSchedules, error: schedErr } = await adminClient
      .from('schedules')
      .select('*')
      .eq('user_id', ownerId)
      .order('day_of_week', { ascending: true })
      .order('start_time', { ascending: true });

    if (schedErr) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to retrieve schedules: ${schedErr.message}`
      );
    }

    // 7. Apply permission-based schedule masking & filtering
    const formattedSchedules = (rawSchedules || []).map((s) =>
      formatScheduleRow(s)
    );
    const permission = link.permission as SharedLinkPermissionType;

    let filtered = formattedSchedules;

    if (permission === 'specific_hours') {
      const cfg = link.specific_hours as {
        startHour?: string;
        endHour?: string;
        days?: string[];
      } | null;

      const filterStartMin = cfg?.startHour
        ? parseTimeToMinutes(cfg.startHour)
        : -1;
      const filterEndMin = cfg?.endHour ? parseTimeToMinutes(cfg.endHour) : -1;
      const allowedDays = resolveAllowedDaysSet(cfg?.days);

      filtered = formattedSchedules.filter((s) => {
        // Resolve canonical 0..6 day-of-week matching ('M', 'Th', 'mon', 'Monday', etc.)
        if (allowedDays.size > 0) {
          if (s.dayOfWeek === null || !allowedDays.has(s.dayOfWeek)) {
            return false;
          }
        }

        // Time window overlap filter
        if (filterStartMin >= 0 && filterEndMin >= 0) {
          const sMin = parseTimeToMinutes(s.startTime);
          const eMin = parseTimeToMinutes(s.endTime);
          return sMin < filterEndMin && eMin > filterStartMin;
        }

        return true;
      });
    }

    // Map to PublicSharedScheduleItem (strips internal DB UUIDs & masks details for free_busy_only)
    const publicSchedules: PublicSharedScheduleItem[] = filtered.map((s) => {
      const isMasked = permission === 'free_busy_only';
      return {
        title: isMasked ? 'Busy' : s.title,
        isBusy: s.isBusy,
        dayOfWeek: s.dayOfWeek,
        dayKey: s.dayKey,
        dayName: s.dayName,
        specificDate: s.specificDate,
        isRecurring: s.isRecurring,
        startTime: s.startTime,
        endTime: s.endTime,
        startTime12h: s.startTime12h,
        endTime12h: s.endTime12h,
        timeRange: s.timeRange,
        room: isMasked ? null : s.room,
        notes: isMasked ? null : s.notes,
      };
    });

    return {
      owner: {
        fullName: ownerProfile.full_name || ownerProfile.username,
        username: ownerProfile.username,
        avatarUrl: ownerProfile.avatar_url,
        initials: computeInitials(
          null,
          null,
          ownerProfile.full_name || ownerProfile.username
        ),
      },
      linkInfo: {
        permission,
        expiresAt: link.expires_at,
      },
      schedules: publicSchedules,
    };
  }
}
