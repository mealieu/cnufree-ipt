import { API_BASE_URL } from '../config/api';
import { FriendAvailability } from '../types/dashboard';
import {
  ConnectedFriend,
  DiscoverableUser,
  Friend,
  FriendGroupItem,
  FriendRequestDirection,
  FriendRequestItem,
  FriendRequestStatus,
} from '../types/friends';
import {
  formatStandardTime,
  normalizeEmbeddedTimes,
} from '../utils/dashboardTime';
import { authService } from './authService';

interface BackendConnectedFriend {
  id: string;
  name: string;
  fullName?: string;
  username: string;
  initials: string;
  avatarUrl: string | null;
  bio?: string;
  mutualFriendsCount?: number;
  connectedSince?: string;
}

interface BackendDiscoverableUser {
  id: string;
  name: string;
  fullName?: string;
  username: string;
  initials: string;
  avatarUrl: string | null;
  bio?: string;
  mutualFriendsCount: number;
  connectionStatus: 'none' | 'pending_sent' | 'pending_received' | 'connected';
}

interface BackendFriendRequest {
  id: string;
  senderId: string;
  receiverId: string;
  direction: FriendRequestDirection;
  status: string;
  requestedAt: string;
  name: string;
  username: string;
  initials: string;
  avatarUrl: string | null;
  bioNote?: string;
  mutualFriendsCount: number;
}

interface BackendGroupMember {
  id: string;
  name: string;
  fullName?: string;
  username: string;
  initials: string;
  avatarUrl: string | null;
  addedAt?: string;
}

interface BackendFriendGroup {
  id: string;
  name: string;
  ownerId: string;
  memberIds: string[];
  memberCount: number;
  members: BackendGroupMember[];
  createdAt?: string;
  updatedAt?: string;
}

interface BackendDashboardFriendAvailability {
  id: string;
  name: string;
  fullName?: string;
  username?: string;
  initials: string;
  avatarUrl: string | null;
  status: 'free' | 'busy' | 'unknown';
  hasSchedule: boolean;
  isPrivate: boolean;
  canViewSchedule: boolean;
  hasMissingSchedule: boolean;
  privacyNotice?: string | null;
  untilTime: string | null;
  currentActivity: string | null;
  nextActivity: string | null;
  groupIds: string[];
  freeSlots: Array<{ startHour: number; endHour: number }>;
  schedule: Array<{
    id: string;
    title: string;
    startTime: string;
    endTime: string;
    timeRange?: string;
    startHour: number;
    endHour: number;
    room: string | null;
    notes: string | null;
    isBusy: boolean;
    isPrivate?: boolean;
  }>;
}

export interface FriendsOverviewData {
  connectedFriends: ConnectedFriend[];
  receivedRequests: FriendRequestItem[];
  sentRequests: FriendRequestItem[];
  friendGroups: FriendGroupItem[];
  errorMessage: string | null;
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
  const serializedBody = hasBody ? JSON.stringify(options?.body) : undefined;

  let response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: buildAuthHeaders(hasBody),
    body: serializedBody,
    signal: options?.signal,
  });

  // Automatically refresh an expired JWT once and retry the request
  if (response.status === 401 && !options?.signal?.aborted) {
    const refreshed = await authService.refreshSession();
    if (refreshed && !options?.signal?.aborted) {
      response = await fetch(`${API_BASE_URL}${path}`, {
        method,
        headers: buildAuthHeaders(hasBody),
        body: serializedBody,
        signal: options?.signal,
      });
    }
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

function normalizeHandle(username?: string | null): string {
  if (!username) return '@unknown';
  return username.startsWith('@') ? username : `@${username}`;
}

export function formatRelativeTimestamp(isoDate?: string): string {
  if (!isoDate) return '';
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return isoDate;

  const diffMs = Math.max(0, Date.now() - parsed);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;

  const diffWeeks = Math.floor(diffDays / 7);
  return `${diffWeeks}w ago`;
}

function getLocalTodayKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function resolveClientTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Manila';
  } catch {
    return 'Asia/Manila';
  }
}

function mapFriendRequest(raw: BackendFriendRequest): FriendRequestItem {
  const validStatus: FriendRequestStatus =
    raw.status === 'accepted' || raw.status === 'declined'
      ? raw.status
      : 'pending';

  return {
    id: raw.id,
    senderId: raw.senderId,
    receiverId: raw.receiverId,
    name: raw.name || 'CNU User',
    username: normalizeHandle(raw.username),
    initials: raw.initials || (raw.name || 'U').slice(0, 2).toUpperCase(),
    avatarUrl: raw.avatarUrl || undefined,
    mutualFriendsCount: raw.mutualFriendsCount ?? 0,
    direction: raw.direction,
    status: validStatus,
    requestedAt: formatRelativeTimestamp(raw.requestedAt),
    bioNote: raw.bioNote || undefined,
  };
}

function mapDiscoverableUser(raw: BackendDiscoverableUser): DiscoverableUser {
  const displayName = raw.fullName || raw.name || 'CNU User';
  return {
    id: raw.id,
    name: displayName,
    username: normalizeHandle(raw.username),
    initials: raw.initials || displayName.slice(0, 2).toUpperCase(),
    avatarUrl: raw.avatarUrl || undefined,
    mutualFriendsCount: raw.mutualFriendsCount ?? 0,
    connectionStatus: raw.connectionStatus || 'none',
  };
}

function mapGroup(raw: BackendFriendGroup): FriendGroupItem {
  const members: Friend[] = (raw.members || []).map((m) => ({
    id: m.id,
    fullName: m.fullName || m.name || 'CNU User',
    username: normalizeHandle(m.username),
  }));

  const memberIds =
    Array.isArray(raw.memberIds) && raw.memberIds.length > 0
      ? raw.memberIds
      : members.map((m) => m.id);

  return {
    id: raw.id,
    name: raw.name,
    memberIds,
    memberCount: raw.memberCount ?? memberIds.length,
    members,
  };
}

function buildAvailabilitySummary(
  avail?: BackendDashboardFriendAvailability
): string | undefined {
  if (!avail) return undefined;
  if (avail.isPrivate || !avail.hasSchedule || avail.status === 'unknown') {
    return 'Availability unavailable';
  }
  const formattedUntil = avail.untilTime
    ? formatStandardTime(avail.untilTime)
    : undefined;
  if (avail.status === 'free') {
    return formattedUntil ? `Free until ${formattedUntil}` : 'Free now';
  }
  if (avail.status === 'busy') {
    return formattedUntil ? `Occupied until ${formattedUntil}` : 'Occupied now';
  }
  return undefined;
}

function mapConnectedFriend(
  raw: BackendConnectedFriend,
  groupIds: string[],
  groupNameMap: Map<string, string>,
  avail?: BackendDashboardFriendAvailability
): ConnectedFriend {
  const displayName = raw.fullName || raw.name || 'CNU User';
  const username = normalizeHandle(raw.username);
  const initials = raw.initials || displayName.slice(0, 2).toUpperCase();
  const groupLabels = groupIds
    .map((gid) => groupNameMap.get(gid))
    .filter((label): label is string => Boolean(label));

  const formattedUntil = avail?.untilTime
    ? formatStandardTime(avail.untilTime)
    : undefined;
  const formattedCurrent = avail?.currentActivity
    ? normalizeEmbeddedTimes(avail.currentActivity)
    : undefined;
  const formattedNext = avail?.nextActivity
    ? normalizeEmbeddedTimes(avail.nextActivity)
    : undefined;

  const scheduleProfile: FriendAvailability = {
    id: raw.id,
    name: displayName,
    username,
    initials,
    avatarUrl: raw.avatarUrl || undefined,
    status: avail?.status || 'unknown',
    isPrivate: avail?.isPrivate ?? false,
    hasSchedule: avail?.hasSchedule ?? false,
    canViewSchedule: avail?.canViewSchedule ?? true,
    hasMissingSchedule: avail?.hasMissingSchedule ?? !avail?.hasSchedule,
    privacyNotice: avail?.privacyNotice || undefined,
    untilTime: formattedUntil || undefined,
    currentActivity: formattedCurrent || undefined,
    nextActivity: formattedNext || undefined,
    groups: groupIds,
    groupLabels,
    freeSlots: Array.isArray(avail?.freeSlots) ? avail.freeSlots : [],
    schedule: Array.isArray(avail?.schedule)
      ? avail.schedule.map((item) => ({
          id: item.id,
          title: item.title,
          startTime: formatStandardTime(item.startTime) || item.startTime,
          endTime: formatStandardTime(item.endTime) || item.endTime,
          timeRange: item.timeRange,
          startHour: item.startHour,
          endHour: item.endHour,
          room: item.room || undefined,
          notes: item.notes || undefined,
          isBusy: item.isBusy,
        }))
      : [],
  };

  return {
    id: raw.id,
    name: displayName,
    username,
    initials,
    avatarUrl: raw.avatarUrl || undefined,
    mutualFriendsCount: raw.mutualFriendsCount ?? 0,
    groupIds,
    availabilitySummary: buildAvailabilitySummary(avail),
    scheduleProfile,
  };
}

export const friendsService = {
  /**
   * Fetches all live data needed for the Friends screen in parallel:
   * connected friends, received requests, sent requests, friend groups,
   * and optional real-time availability summaries.
   */
  async fetchFriendsOverview(
    signal?: AbortSignal
  ): Promise<FriendsOverviewData> {
    const todayKey = getLocalTodayKey();
    const timezone = resolveClientTimezone();
    const availabilityPath = `/availability/dashboard?groupId=all&date=${encodeURIComponent(
      todayKey
    )}&timezone=${encodeURIComponent(timezone)}&includeOwnSchedule=false`;

    const [
      friendsSettled,
      receivedSettled,
      sentSettled,
      groupsSettled,
      availabilitySettled,
    ] = await Promise.allSettled([
      requestJson<{ friends: BackendConnectedFriend[] }>('/friends', {
        signal,
      }),
      requestJson<{ requests: BackendFriendRequest[] }>(
        '/friends/requests?direction=received&status=pending&limit=100',
        { signal }
      ),
      requestJson<{ requests: BackendFriendRequest[] }>(
        '/friends/requests?direction=sent&status=pending&limit=100',
        { signal }
      ),
      requestJson<{ groups: BackendFriendGroup[] }>('/groups', { signal }),
      requestJson<{ friends?: BackendDashboardFriendAvailability[] }>(
        availabilityPath,
        { signal }
      ),
    ]);

    for (const settled of [
      friendsSettled,
      receivedSettled,
      sentSettled,
      groupsSettled,
      availabilitySettled,
    ]) {
      if (
        settled.status === 'rejected' &&
        settled.reason?.name === 'AbortError'
      ) {
        throw settled.reason;
      }
    }

    const errors: string[] = [];

    const friendGroups: FriendGroupItem[] =
      groupsSettled.status === 'fulfilled'
        ? (groupsSettled.value.groups || []).map(mapGroup)
        : [];
    if (groupsSettled.status === 'rejected') {
      errors.push(
        groupsSettled.reason?.message || 'Unable to load friend groups.'
      );
    }

    const groupNameMap = new Map<string, string>();
    const memberToGroupIds = new Map<string, string[]>();
    for (const group of friendGroups) {
      groupNameMap.set(group.id, group.name);
      for (const mId of group.memberIds) {
        const list = memberToGroupIds.get(mId) || [];
        list.push(group.id);
        memberToGroupIds.set(mId, list);
      }
    }

    const availabilityByFriendId = new Map<
      string,
      BackendDashboardFriendAvailability
    >();
    if (availabilitySettled.status === 'fulfilled') {
      for (const item of availabilitySettled.value.friends || []) {
        availabilityByFriendId.set(item.id, item);
      }
    }

    let connectedFriends: ConnectedFriend[] = [];
    if (friendsSettled.status === 'fulfilled') {
      connectedFriends = (friendsSettled.value.friends || []).map((raw) => {
        const avail = availabilityByFriendId.get(raw.id);
        const derivedGroupIds = memberToGroupIds.get(raw.id) || [];
        const groupIds =
          derivedGroupIds.length > 0
            ? derivedGroupIds
            : avail?.groupIds || [];
        return mapConnectedFriend(raw, groupIds, groupNameMap, avail);
      });
    } else {
      errors.push(
        friendsSettled.reason?.message || 'Unable to load connected friends.'
      );
    }

    const receivedRequests: FriendRequestItem[] =
      receivedSettled.status === 'fulfilled'
        ? (receivedSettled.value.requests || []).map(mapFriendRequest)
        : [];
    if (receivedSettled.status === 'rejected') {
      errors.push(
        receivedSettled.reason?.message ||
          'Unable to load received friend requests.'
      );
    }

    const sentRequests: FriendRequestItem[] =
      sentSettled.status === 'fulfilled'
        ? (sentSettled.value.requests || []).map(mapFriendRequest)
        : [];
    if (sentSettled.status === 'rejected') {
      errors.push(
        sentSettled.reason?.message || 'Unable to load sent friend requests.'
      );
    }

    return {
      connectedFriends,
      receivedRequests,
      sentRequests,
      friendGroups,
      errorMessage: errors.length > 0 ? errors[0] : null,
    };
  },

  async searchUsers(
    query: string,
    signal?: AbortSignal
  ): Promise<DiscoverableUser[]> {
    const trimmed = query.trim();
    const path = `/friends/search?q=${encodeURIComponent(trimmed)}&limit=50`;
    const data = await requestJson<{ users: BackendDiscoverableUser[] }>(path, {
      signal,
    });
    return (data.users || []).map(mapDiscoverableUser);
  },

  async listFriendRequests(
    direction: 'received' | 'sent' | 'all' = 'received',
    status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'all' = 'pending',
    signal?: AbortSignal
  ): Promise<FriendRequestItem[]> {
    const path = `/friends/requests?direction=${encodeURIComponent(
      direction
    )}&status=${encodeURIComponent(status)}&limit=100`;
    const data = await requestJson<{ requests: BackendFriendRequest[] }>(path, {
      signal,
    });
    return (data.requests || []).map(mapFriendRequest);
  },

  async sendFriendRequest(receiverId: string): Promise<FriendRequestItem> {
    const data = await requestJson<{ request: BackendFriendRequest }>(
      '/friends/requests',
      {
        method: 'POST',
        body: { receiverId },
      }
    );
    return mapFriendRequest(data.request);
  },

  async acceptFriendRequest(requestId: string): Promise<void> {
    await requestJson(`/friends/requests/${encodeURIComponent(requestId)}/accept`, {
      method: 'POST',
    });
  },

  async declineFriendRequest(requestId: string): Promise<void> {
    await requestJson(
      `/friends/requests/${encodeURIComponent(requestId)}/decline`,
      {
        method: 'POST',
      }
    );
  },

  async cancelFriendRequest(requestId: string): Promise<void> {
    await requestJson(`/friends/requests/${encodeURIComponent(requestId)}`, {
      method: 'DELETE',
    });
  },

  async removeFriend(friendId: string): Promise<void> {
    await requestJson(`/friends/${encodeURIComponent(friendId)}`, {
      method: 'DELETE',
    });
  },

  async createFriendGroup(payload: {
    name: string;
    memberIds: string[];
  }): Promise<FriendGroupItem> {
    const data = await requestJson<{ group: BackendFriendGroup }>('/groups', {
      method: 'POST',
      body: {
        name: payload.name.trim(),
        memberIds: payload.memberIds,
      },
    });
    return mapGroup(data.group);
  },

  async updateFriendGroup(
    groupId: string,
    payload: { name?: string; memberIds?: string[] }
  ): Promise<FriendGroupItem> {
    const data = await requestJson<{ group: BackendFriendGroup }>(
      `/groups/${encodeURIComponent(groupId)}`,
      {
        method: 'PATCH',
        body: payload,
      }
    );
    return mapGroup(data.group);
  },

  async addFriendGroupMembers(
    groupId: string,
    memberIds: string[]
  ): Promise<FriendGroupItem> {
    const data = await requestJson<{ group: BackendFriendGroup }>(
      `/groups/${encodeURIComponent(groupId)}/members`,
      {
        method: 'POST',
        body: { memberIds },
      }
    );
    return mapGroup(data.group);
  },

  async removeFriendGroupMember(
    groupId: string,
    memberId: string
  ): Promise<void> {
    await requestJson(
      `/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(
        memberId
      )}`,
      {
        method: 'DELETE',
      }
    );
  },

  async deleteFriendGroup(groupId: string): Promise<void> {
    await requestJson(`/groups/${encodeURIComponent(groupId)}`, {
      method: 'DELETE',
    });
  },
};
