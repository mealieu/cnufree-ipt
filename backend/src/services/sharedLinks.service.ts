import crypto from 'crypto';
import { env } from '../config/env';
import { supabaseAdmin, TypedSupabaseClient } from '../config/supabase';
import { AppError } from '../middleware/errorHandler';
import {
  calculateExpirationDate,
  CreateSharedLinkInput,
  SharedLinkPermissionType,
} from '../schemas/sharedLinks.schema';
import {
  formatScheduleRow,
  ScheduleItemResponse,
} from './schedule.service';
import { computeInitials } from './profile.service';
import { Database } from '../types/database.types';
import { parseTimeToMinutes } from '../schemas/schedule.schema';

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

export interface SharedSchedulePublicView {
  owner: {
    id: string;
    fullName: string;
    username: string;
    avatarUrl: string | null;
    initials: string;
  };
  linkInfo: {
    permission: SharedLinkPermissionType;
    expiresAt: string;
  };
  schedules: ScheduleItemResponse[];
}

export class SharedLinksService {
  /**
   * Hashes a raw share token with SHA-256 for secure database storage.
   */
  static hashToken(token: string): string {
    return crypto.createHash('sha256').update(token.trim()).digest('hex');
  }

  /**
   * Transforms a database row into a structured DTO.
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
   * Stores the SHA-256 hash in the database and returns the raw token only once.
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

    // 2. Compute exact expiration date
    const expiresAt = calculateExpirationDate(
      input.expiration,
      input.expiresAt
    );

    // 3. Insert record using authenticated user client (RLS enforced)
    const { data, error } = await client
      .from('shared_links')
      .insert({
        user_id: userId,
        token: tokenHash,
        permission: input.permission,
        specific_hours: (input.specificHours as unknown as Database['public']['Tables']['shared_links']['Insert']['specific_hours']) || null,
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

    const shareUrl = `${env.CLIENT_BASE_URL}/shared/${rawToken}`;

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
      .select()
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
   * Validates a public or tokenized share link, verifies expiration & BE-09 block rules,
   * and returns the owner's schedule masked according to the link's configured permission.
   */
  static async getSharedScheduleByToken(
    rawToken: string,
    viewerUserId?: string
  ): Promise<SharedSchedulePublicView> {
    const tokenHash = this.hashToken(rawToken);

    // 1. Look up link using admin client (bypasses RLS for token-holder access)
    // Matches either the secure SHA-256 hash or raw token (for backwards compatibility)
    const { data: link, error: linkErr } = await supabaseAdmin
      .from('shared_links')
      .select('*')
      .or(`token.eq.${tokenHash},token.eq.${rawToken}`)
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
    if (expirationDate.getTime() <= Date.now()) {
      throw new AppError(
        410,
        'LINK_EXPIRED',
        'This shareable schedule link has expired.'
      );
    }

    const ownerId = link.user_id;

    // 4. BE-09 Security & Block-list Enforcement:
    // If the viewer is authenticated, verify that neither user has blocked the other.
    if (viewerUserId && viewerUserId !== ownerId) {
      const { data: isBlocked } = await supabaseAdmin
        .from('blocked_users')
        .select('blocker_id')
        .or(
          `and(blocker_id.eq.${ownerId},blocked_id.eq.${viewerUserId}),and(blocker_id.eq.${viewerUserId},blocked_id.eq.${ownerId})`
        )
        .maybeSingle();

      if (isBlocked) {
        throw new AppError(
          403,
          'ACCESS_DENIED',
          'You do not have permission to view this schedule.'
        );
      }
    }

    // 5. Fetch owner profile details
    const { data: ownerProfile, error: profileErr } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, username, avatar_url, schedule_visibility')
      .eq('id', ownerId)
      .maybeSingle();

    if (profileErr || !ownerProfile) {
      throw new AppError(
        404,
        'USER_NOT_FOUND',
        'The owner of this shareable link could not be found.'
      );
    }

    // Check visibility setting: if set to 'only_me', access via public link is restricted
    if (ownerProfile.schedule_visibility === 'only_me' && viewerUserId !== ownerId) {
      throw new AppError(
        403,
        'VISIBILITY_RESTRICTED',
        'The owner of this link has set their schedule visibility to private.'
      );
    }

    // 6. Fetch owner schedules
    const { data: rawSchedules, error: schedErr } = await supabaseAdmin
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
    const formattedSchedules = (rawSchedules || []).map((s) => formatScheduleRow(s));
    let maskedSchedules: ScheduleItemResponse[] = [];

    const permission = link.permission as SharedLinkPermissionType;

    if (permission === 'free_busy_only') {
      // Mask all personal titles into generic "Busy", strip room and notes
      maskedSchedules = formattedSchedules.map((s) => ({
        ...s,
        title: 'Busy',
        room: null,
        notes: null,
      }));
    } else if (permission === 'specific_hours') {
      const cfg = link.specific_hours as {
        startHour?: string;
        endHour?: string;
        days?: string[];
      } | null;

      const filterStartMin = cfg?.startHour ? parseTimeToMinutes(cfg.startHour) : -1;
      const filterEndMin = cfg?.endHour ? parseTimeToMinutes(cfg.endHour) : -1;
      const allowedDays = new Set((cfg?.days || []).map((d) => d.toLowerCase()));

      maskedSchedules = formattedSchedules.filter((s) => {
        // Day filter
        if (allowedDays.size > 0 && s.dayKey && !allowedDays.has(s.dayKey.toLowerCase())) {
          return false;
        }

        // Time window filter
        if (filterStartMin >= 0 && filterEndMin >= 0) {
          const sMin = parseTimeToMinutes(s.startTime);
          const eMin = parseTimeToMinutes(s.endTime);
          // Only include if schedule overlaps the configured specific hours
          return sMin < filterEndMin && eMin > filterStartMin;
        }

        return true;
      });
    } else {
      // 'full_schedule' - return full items unmodified
      maskedSchedules = formattedSchedules;
    }

    return {
      owner: {
        id: ownerProfile.id,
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
      schedules: maskedSchedules,
    };
  }
}
