import { API_BASE_URL, buildSharedScheduleUrl } from '../config/api';
import { authService } from './authService';
import {
  getStoredProfile,
  INITIAL_USER_PROFILE,
  updateStoredProfile,
} from '../mock/profileData';
import {
  GroupAccessLevel,
  GroupPermissionEntity,
  NotificationPreferences,
  ScheduleVisibilityDetails,
  SharedLinkConfig,
  SharedLinkPermission,
  UpdateProfilePayload,
  UpdateProfileResult,
  UserProfileData,
  ProfileValidationErrors,
  VisibilityOption,
} from '../types/profile';

export interface BackendSchedulePermission {
  id: string;
  targetUserId: string | null;
  targetGroupId: string | null;
  targetName: string;
  targetHandle?: string;
  isGroup: boolean;
  accessLevel: GroupAccessLevel;
}

export interface FullProfileResponseData {
  profile: UserProfileData;
  visibility: VisibilityOption;
  selectedFriendIds: string[];
  selectedGroupIds: string[];
  notificationPreferences: NotificationPreferences;
  groupPermissions: GroupPermissionEntity[];
}

export interface PublicProfileViewData {
  username: string;
  fullName: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  initials: string;
  bio: string;
  scheduleVisibility: string;
}

export interface SharedLinkRecord {
  id: string;
  permission: SharedLinkPermission;
  specificHours: {
    startHour?: string;
    endHour?: string;
    days?: string[];
  } | null;
  expiresAt: string;
  isEnabled: boolean;
  status: 'active' | 'expired' | 'revoked';
  createdAt: string;
  updatedAt: string;
}

export interface CreateShareLinkResult {
  success: boolean;
  link?: SharedLinkRecord;
  token?: string;
  shareUrl?: string;
  message: string;
}

export interface PublicSharedScheduleData {
  owner: {
    fullName: string;
    username: string;
    avatarUrl: string | null;
    initials: string;
  };
  linkInfo: {
    permission: SharedLinkPermission;
    expiresAt: string;
  };
  schedules: Array<{
    title: string;
    isBusy: boolean;
    dayOfWeek: number | null;
    dayKey: string | null;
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
  }>;
}

export interface FriendOptionItem {
  id: string;
  name: string;
  username: string;
  initials: string;
}

export interface GroupOptionItem {
  id: string;
  name: string;
  memberCount: number;
}

export interface DeleteAccountResult {
  success: boolean;
  message: string;
  error?: string;
}

export function validateProfileInput(
  payload: UpdateProfilePayload
): ProfileValidationErrors {
  const errors: ProfileValidationErrors = {};

  const trimmedFirst = (payload.firstName || '').trim();
  const trimmedLast = (payload.lastName || '').trim();
  const trimmedUser = (payload.username || '').trim();

  if (!trimmedFirst) {
    errors.firstName = 'First name is required.';
  } else if (trimmedFirst.length < 2) {
    errors.firstName = 'First name must be at least 2 characters.';
  } else if (trimmedFirst.length > 50) {
    errors.firstName = 'First name cannot exceed 50 characters.';
  }

  if (!trimmedLast) {
    errors.lastName = 'Last name is required.';
  } else if (trimmedLast.length < 2) {
    errors.lastName = 'Last name must be at least 2 characters.';
  } else if (trimmedLast.length > 50) {
    errors.lastName = 'Last name cannot exceed 50 characters.';
  }

  if (!trimmedUser) {
    errors.username = 'Username is required.';
  } else if (trimmedUser.length < 3) {
    errors.username = 'Username must be at least 3 characters.';
  } else if (trimmedUser.length > 30) {
    errors.username = 'Username cannot exceed 30 characters.';
  } else if (!/^[a-zA-Z0-9_]+$/.test(trimmedUser)) {
    errors.username =
      'Username can only contain letters, numbers, and underscores.';
  }

  return errors;
}

function getAuthHeaders(includeJson = true): Record<string, string> {
  const token = authService.getAccessToken();
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function computeInitialsFromName(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return 'U';
}

function mapBackendProfile(raw: any): FullProfileResponseData {
  const firstName = raw.firstName || '';
  const lastName = raw.lastName || '';
  const fullName =
    raw.fullName || `${firstName} ${lastName}`.trim() || raw.username || 'User';
  const username = raw.username || '';
  const email = raw.email || '';
  const initials =
    raw.initials ||
    computeInitialsFromName(fullName || username);

  const notificationPreferences: NotificationPreferences = {
    newFriendRequests:
      raw.notificationPreferences?.newFriendRequests ??
      raw.notificationPreferences?.notifyFriendRequests ??
      true,
    friendRequestAccepted:
      raw.notificationPreferences?.friendRequestAccepted ??
      raw.notificationPreferences?.notifyRequestAccepted ??
      true,
    friendsScheduleUpdates:
      raw.notificationPreferences?.friendsScheduleUpdates ??
      raw.notificationPreferences?.notifyScheduleUpdates ??
      true,
  };

  const visibility: VisibilityOption =
    raw.scheduleVisibility || 'friends_only';

  const selectedFriendIds: string[] = Array.isArray(raw.selectedFriendIds)
    ? raw.selectedFriendIds
    : [];
  const selectedGroupIds: string[] = Array.isArray(raw.selectedGroupIds)
    ? raw.selectedGroupIds
    : [];

  const rawPerms: BackendSchedulePermission[] = Array.isArray(
    raw.schedulePermissions
  )
    ? raw.schedulePermissions
    : [];

  const groupPermissions: GroupPermissionEntity[] = rawPerms
    .map((p) => {
      const targetId = p.isGroup ? p.targetGroupId : p.targetUserId;
      if (!targetId) return null;
      return {
        id: targetId,
        name: p.targetName || (p.isGroup ? 'Friend Group' : 'Friend'),
        handle: p.isGroup ? undefined : p.targetHandle,
        isGroup: p.isGroup,
        accessLevel: p.accessLevel || 'free_only',
        avatarInitials: computeInitialsFromName(p.targetName || 'U'),
      } as GroupPermissionEntity;
    })
    .filter((item): item is GroupPermissionEntity => item !== null);

  const profile: UserProfileData = {
    id: raw.id,
    firstName,
    lastName,
    fullName,
    username,
    email,
    avatarUrl: raw.avatarUrl || undefined,
    initials,
    bio: raw.bio || '',
    scheduleVisibility: visibility,
    selectedFriendIds,
    selectedGroupIds,
    notificationPreferences,
    groupPermissionsConfig: { entities: groupPermissions },
  };

  return {
    profile,
    visibility,
    selectedFriendIds,
    selectedGroupIds,
    notificationPreferences,
    groupPermissions,
  };
}

class ProfileServiceImpl {
  getProfile(): UserProfileData {
    return getStoredProfile();
  }

  isBackendConfigured(): boolean {
    return Boolean(API_BASE_URL && authService.getAccessToken());
  }

  validateProfile(payload: UpdateProfilePayload): ProfileValidationErrors {
    return validateProfileInput(payload);
  }

  async fetchMyProfile(): Promise<{
    success: boolean;
    data?: FullProfileResponseData;
    error?: string;
  }> {
    const token = authService.getAccessToken();
    if (!token) {
      return {
        success: false,
        error: 'You must be signed in to load your profile.',
      };
    }

    try {
      const response = await fetch(`${API_BASE_URL}/profile`, {
        method: 'GET',
        headers: getAuthHeaders(false),
      });

      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success || !body.data?.profile) {
        return {
          success: false,
          error:
            body.error?.message ||
            'Failed to load your profile from the server.',
        };
      }

      const mapped = mapBackendProfile(body.data.profile);
      updateStoredProfile(mapped.profile);
      return { success: true, data: mapped };
    } catch {
      return {
        success: false,
        error: 'Unable to reach the server. Please check your connection.',
      };
    }
  }

  async updateProfile(
    payload: UpdateProfilePayload
  ): Promise<UpdateProfileResult> {
    const errors = this.validateProfile(payload);
    if (Object.keys(errors).length > 0) {
      return {
        success: false,
        errors,
        backendConfigured: this.isBackendConfigured(),
        message: 'Please resolve the highlighted validation errors.',
      };
    }

    const token = authService.getAccessToken();
    if (!token) {
      return {
        success: false,
        errors: { general: 'Your session has expired. Please sign in again.' },
        backendConfigured: false,
        message: 'Authentication required to update profile.',
      };
    }

    try {
      const response = await fetch(`${API_BASE_URL}/profile`, {
        method: 'PATCH',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          firstName: payload.firstName.trim(),
          lastName: payload.lastName.trim(),
          username: payload.username.trim(),
        }),
      });

      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success || !body.data?.profile) {
        const fieldErrors: ProfileValidationErrors = {};
        if (body.error?.code === 'USERNAME_TAKEN') {
          fieldErrors.username =
            body.error?.message || 'That username is already taken.';
        } else if (Array.isArray(body.error?.details)) {
          for (const d of body.error.details) {
            if (d.field === 'firstName') fieldErrors.firstName = d.message;
            if (d.field === 'lastName') fieldErrors.lastName = d.message;
            if (d.field === 'username') fieldErrors.username = d.message;
          }
        }
        return {
          success: false,
          errors:
            Object.keys(fieldErrors).length > 0
              ? fieldErrors
              : {
                  general:
                    body.error?.message || 'Failed to save profile changes.',
                },
          backendConfigured: true,
          message: body.error?.message || 'Failed to save profile changes.',
        };
      }

      const mapped = mapBackendProfile(body.data.profile);
      updateStoredProfile(mapped.profile);

      return {
        success: true,
        profile: mapped.profile,
        backendConfigured: true,
        message: body.message || 'Profile updated successfully!',
      };
    } catch {
      return {
        success: false,
        errors: {
          general:
            'Could not reach the server. Please verify the backend is running.',
        },
        backendConfigured: true,
        message: 'Network error while saving profile changes.',
      };
    }
  }

  async updateNotificationPreferences(
    prefs: NotificationPreferences
  ): Promise<{ success: boolean; message: string }> {
    const token = authService.getAccessToken();
    if (!token) {
      return { success: false, message: 'Please sign in again.' };
    }

    try {
      const response = await fetch(`${API_BASE_URL}/profile/notifications`, {
        method: 'PATCH',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          newFriendRequests: prefs.newFriendRequests,
          friendRequestAccepted: prefs.friendRequestAccepted,
          friendsScheduleUpdates: prefs.friendsScheduleUpdates,
        }),
      });

      const body = (await response.json().catch(() => ({}))) as any;
      if (!response.ok || !body.success) {
        return {
          success: false,
          message:
            body.error?.message || 'Failed to save notification preferences.',
        };
      }

      updateStoredProfile({ notificationPreferences: prefs });
      return {
        success: true,
        message:
          body.message || 'Notification preferences updated successfully!',
      };
    } catch {
      return {
        success: false,
        message: 'Unable to reach the server to save notification preferences.',
      };
    }
  }

  async updateScheduleVisibility(
    scheduleVisibility: VisibilityOption,
    details?: ScheduleVisibilityDetails,
    permissions?: GroupPermissionEntity[]
  ): Promise<{ success: boolean; message: string }> {
    const token = authService.getAccessToken();
    if (!token) {
      return { success: false, message: 'Please sign in again.' };
    }

    const payload: Record<string, unknown> = {
      scheduleVisibility,
    };

    if (permissions) {
      payload.permissions = permissions.map((ent) => ({
        ...(ent.isGroup
          ? { targetGroupId: ent.id }
          : { targetUserId: ent.id }),
        accessLevel: ent.accessLevel,
      }));
    } else if (details) {
      payload.selectedFriendIds = details.selectedFriendIds;
      payload.selectedGroupIds = details.selectedGroupIds;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/profile/visibility`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify(payload),
      });

      const body = (await response.json().catch(() => ({}))) as any;
      if (!response.ok || !body.success) {
        return {
          success: false,
          message:
            body.error?.message || 'Failed to update schedule visibility.',
        };
      }

      updateStoredProfile({
        scheduleVisibility,
        ...(details
          ? {
              selectedFriendIds: details.selectedFriendIds,
              selectedGroupIds: details.selectedGroupIds,
            }
          : {}),
        ...(permissions
          ? { groupPermissionsConfig: { entities: permissions } }
          : {}),
      });

      return {
        success: true,
        message: body.message || 'Schedule visibility updated successfully!',
      };
    } catch {
      return {
        success: false,
        message: 'Unable to reach the server to update schedule visibility.',
      };
    }
  }

  async fetchFriendsAndGroups(): Promise<{
    friends: FriendOptionItem[];
    groups: GroupOptionItem[];
  }> {
    const token = authService.getAccessToken();
    if (!token) {
      return { friends: [], groups: [] };
    }

    try {
      const [friendsRes, groupsRes] = await Promise.all([
        fetch(`${API_BASE_URL}/friends`, {
          method: 'GET',
          headers: getAuthHeaders(false),
        }),
        fetch(`${API_BASE_URL}/groups`, {
          method: 'GET',
          headers: getAuthHeaders(false),
        }),
      ]);

      const friendsBody = (await friendsRes.json().catch(() => ({}))) as any;
      const groupsBody = (await groupsRes.json().catch(() => ({}))) as any;

      const rawFriends: any[] =
        friendsRes.ok && friendsBody.success
          ? friendsBody.data?.friends || []
          : [];
      const rawGroups: any[] =
        groupsRes.ok && groupsBody.success
          ? groupsBody.data?.groups || []
          : [];

      const friends: FriendOptionItem[] = rawFriends.map((f) => ({
        id: f.id,
        name: f.fullName || f.name || f.username || 'Friend',
        username: f.username
          ? f.username.startsWith('@')
            ? f.username
            : `@${f.username}`
          : '',
        initials:
          f.initials ||
          computeInitialsFromName(f.fullName || f.name || f.username || 'F'),
      }));

      const groups: GroupOptionItem[] = rawGroups.map((g) => ({
        id: g.id,
        name: g.name || 'Group',
        memberCount:
          typeof g.memberCount === 'number'
            ? g.memberCount
            : Array.isArray(g.members)
              ? g.members.length
              : 0,
      }));

      return { friends, groups };
    } catch {
      return { friends: [], groups: [] };
    }
  }

  async deleteAccount(): Promise<DeleteAccountResult> {
    const token = authService.getAccessToken();
    if (!token) {
      return {
        success: false,
        message: 'You must be signed in to delete your account.',
        error: 'Authentication required.',
      };
    }

    try {
      const response = await fetch(`${API_BASE_URL}/profile`, {
        method: 'DELETE',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ confirm: true, confirmation: 'DELETE' }),
      });

      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success) {
        const msg =
          body.error?.message ||
          'Unable to delete your account. Please try again.';
        return {
          success: false,
          message: msg,
          error: msg,
        };
      }

      // Clear local auth session cleanly without calling /auth/logout on the deleted account
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.removeItem('cnufree_auth_session_v1');
        }
      } catch {
        // Ignore storage errors
      }
      authService.setSessionActive(false);
      updateStoredProfile({ ...INITIAL_USER_PROFILE });

      return {
        success: true,
        message:
          body.message ||
          'Your account and associated data have been permanently deleted.',
      };
    } catch {
      return {
        success: false,
        message: 'Could not reach the server to delete your account.',
        error: 'Network error during account deletion.',
      };
    }
  }

  async listShareLinks(): Promise<{
    success: boolean;
    links: SharedLinkRecord[];
    error?: string;
  }> {
    const token = authService.getAccessToken();
    if (!token) {
      return { success: false, links: [], error: 'Authentication required.' };
    }

    try {
      const response = await fetch(`${API_BASE_URL}/share-links`, {
        method: 'GET',
        headers: getAuthHeaders(false),
      });
      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success) {
        return {
          success: false,
          links: [],
          error: body.error?.message || 'Failed to load shared links.',
        };
      }

      return {
        success: true,
        links: Array.isArray(body.data?.links) ? body.data.links : [],
      };
    } catch {
      return {
        success: false,
        links: [],
        error: 'Unable to reach the server to load shared links.',
      };
    }
  }

  async createShareLink(
    config: SharedLinkConfig
  ): Promise<CreateShareLinkResult> {
    const token = authService.getAccessToken();
    if (!token) {
      return {
        success: false,
        message: 'Authentication required to create a shareable link.',
      };
    }

    try {
      const response = await fetch(`${API_BASE_URL}/share-links`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          permission: config.permission,
          expiration: config.expiration,
          ...(config.expiration === 'custom' && config.expirationDate
            ? { expiresAt: config.expirationDate }
            : {}),
          ...(config.permission === 'specific_hours' && config.specificHours
            ? { specificHours: config.specificHours }
            : {}),
        }),
      });

      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success || !body.data?.token) {
        return {
          success: false,
          message:
            body.error?.message || 'Failed to create shareable schedule link.',
        };
      }

      const rawToken: string = body.data.token;
      const shareUrl = buildSharedScheduleUrl(rawToken);

      return {
        success: true,
        link: body.data.link,
        token: rawToken,
        shareUrl,
        message: body.message || 'Shareable schedule link created!',
      };
    } catch {
      return {
        success: false,
        message: 'Unable to reach the server to create shareable link.',
      };
    }
  }

  async revokeShareLink(
    linkId: string
  ): Promise<{ success: boolean; message: string }> {
    const token = authService.getAccessToken();
    if (!token) {
      return { success: false, message: 'Authentication required.' };
    }

    try {
      const response = await fetch(
        `${API_BASE_URL}/share-links/${encodeURIComponent(linkId)}/revoke`,
        {
          method: 'PATCH',
          headers: getAuthHeaders(false),
        }
      );

      const body = (await response.json().catch(() => ({}))) as any;
      if (!response.ok || !body.success) {
        return {
          success: false,
          message: body.error?.message || 'Failed to revoke shareable link.',
        };
      }

      return {
        success: true,
        message: body.message || 'Shareable link revoked.',
      };
    } catch {
      return {
        success: false,
        message: 'Unable to reach the server to revoke shareable link.',
      };
    }
  }

  async fetchPublicProfile(identifier: string): Promise<{
    success: boolean;
    statusCode: number;
    profile?: PublicProfileViewData;
    errorCode?: string;
    errorMessage?: string;
  }> {
    try {
      const response = await fetch(
        `${API_BASE_URL}/profile/${encodeURIComponent(identifier.trim())}`,
        {
          method: 'GET',
          headers: getAuthHeaders(false),
        }
      );
      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success || !body.data?.profile) {
        return {
          success: false,
          statusCode: response.status,
          errorCode: body.error?.code,
          errorMessage:
            body.error?.message || `Profile "@${identifier}" was not found.`,
        };
      }

      const p = body.data.profile;
      return {
        success: true,
        statusCode: response.status,
        profile: {
          username: p.username,
          fullName: p.fullName || p.username,
          firstName: p.firstName || '',
          lastName: p.lastName || '',
          avatarUrl: p.avatarUrl || null,
          initials: p.initials || computeInitialsFromName(p.fullName || p.username),
          bio: p.bio || '',
          scheduleVisibility: p.scheduleVisibility || 'friends_only',
        },
      };
    } catch {
      return {
        success: false,
        statusCode: 0,
        errorMessage: 'Unable to reach the server to load this profile.',
      };
    }
  }

  async fetchSharedScheduleByToken(token: string): Promise<{
    success: boolean;
    statusCode: number;
    data?: PublicSharedScheduleData;
    errorCode?: string;
    errorMessage?: string;
  }> {
    try {
      const response = await fetch(
        `${API_BASE_URL}/shared/${encodeURIComponent(token.trim())}`,
        {
          method: 'GET',
          headers: getAuthHeaders(false),
        }
      );
      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success || !body.data) {
        return {
          success: false,
          statusCode: response.status,
          errorCode: body.error?.code,
          errorMessage:
            body.error?.message || 'Unable to load shared schedule.',
        };
      }

      return {
        success: true,
        statusCode: response.status,
        data: body.data as PublicSharedScheduleData,
      };
    } catch {
      return {
        success: false,
        statusCode: 0,
        errorMessage: 'Unable to reach the server to load this shared schedule.',
      };
    }
  }
}

export const profileService = new ProfileServiceImpl();
