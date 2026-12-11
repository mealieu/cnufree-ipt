import { API_BASE_URL } from '../config/api';
import {
  DayWeeklyAvailabilityRow,
  OverlappingFreeWindow,
  ScheduleColorVariant,
  ScheduleDataState,
  SharedCalendarFriend,
  SharedFriendGroup,
  SharedScheduleItem,
  SharedViewMode,
  TimelineBarSegment,
} from '../types/sharedSchedule';
import { formatStandardTime } from '../utils/dashboardTime';
import {
  formatDateKey,
  getLocalTodayDate,
  parseDateKeyToLocalDate,
} from '../utils/sharedScheduleUtils';
import { authService } from './authService';
import { fetchUnreadNotificationCount } from './dashboardService';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MEMBER_COLOR_VARIANTS: ScheduleColorVariant[] = [
  'forest',
  'teal',
  'olive',
  'mint',
];

export function isValidUuid(value?: string | null): boolean {
  if (!value) return false;
  return UUID_REGEX.test(value.trim());
}

function resolveClientTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Manila';
  } catch {
    return 'Asia/Manila';
  }
}

function buildAuthHeaders(): Record<string, string> {
  const token = authService.getAccessToken();
  return token
    ? {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      }
    : {
        Accept: 'application/json',
      };
}

class ApiRequestError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'GET',
    headers: buildAuthHeaders(),
    signal,
  });

  let body: any = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok || !body?.success) {
    const message =
      body?.error?.message ||
      body?.message ||
      `Request failed (${response.status})`;
    throw new ApiRequestError(response.status, message, body?.error?.code);
  }

  return body.data as T;
}

interface BackendAvailabilityBlock {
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
}

interface BackendOverlapWindow {
  id: string;
  startTime: string;
  endTime: string;
  timeRange: string;
  startHour: number;
  endHour: number;
  freeCount: number;
  totalCount: number;
  label: string;
  isAllFree: boolean;
}

interface BackendSharedMember {
  id: string;
  name: string;
  initials: string;
  username?: string;
  avatarUrl?: string | null;
  isMe?: boolean;
  hasSchedule?: boolean;
  scheduleState?: ScheduleDataState;
  canViewSchedule?: boolean;
  isPrivate?: boolean;
  hasMissingSchedule?: boolean;
  isUnavailable?: boolean;
  privacyNotice?: string | null;
  privacyNoticeSub?: string | null;
  scheduleByDate?: Record<string, BackendAvailabilityBlock[]>;
}

interface BackendGroupSummary {
  totalMembers: number;
  availableCount: number;
  restrictedCount: number;
  missingCount: number;
  unavailableCount: number;
  statusSummary: string;
}

interface BackendDayOverlapPayload {
  mode: 'day';
  date: string;
  selectedGroup: { id: string; name: string };
  groupSummary: BackendGroupSummary;
  members: BackendSharedMember[];
  allFreeWindows: BackendOverlapWindow[];
  partialWindows: BackendOverlapWindow[];
}

interface BackendWeekDayRow {
  day: {
    dateKey: string;
    dayOfWeek: number;
    dayShort: string;
    dayNumber: string;
    rowLabel: string;
    fullLabel: string;
    isWeekend: boolean;
    isToday?: boolean;
  };
  windowCount: number;
  windowLabel: string;
  hasOverlap: boolean;
  segments: TimelineBarSegment[];
  allFreeWindows: BackendOverlapWindow[];
  partialWindows: BackendOverlapWindow[];
}

interface BackendWeekOverlapPayload {
  mode: 'week';
  anchorDate: string;
  weekRange: { startDate: string; endDate: string };
  selectedGroup: { id: string; name: string };
  groupSummary: BackendGroupSummary;
  totalWeekWindows: number;
  members: BackendSharedMember[];
  days: BackendWeekDayRow[];
}

interface BackendGroupMember {
  id: string;
  name: string;
  fullName?: string;
  username?: string;
  initials?: string;
  avatarUrl?: string | null;
}

interface BackendFriendGroup {
  id: string;
  name: string;
  memberIds: string[];
  memberCount: number;
  members: BackendGroupMember[];
}

interface BackendConnectedFriend {
  id: string;
  name: string;
  fullName?: string;
  username?: string;
  initials?: string;
  avatarUrl?: string | null;
}

interface BackendFriendAvailabilityPayload {
  date: string;
  mode: 'day' | 'week';
  friend: BackendSharedMember & {
    fullName?: string;
    schedule?: BackendAvailabilityBlock[];
  };
  mutualFreeWindows: BackendOverlapWindow[];
}

function computeInitialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function mapAvailabilityBlocks(
  blocks: BackendAvailabilityBlock[] | undefined,
  colorVariant: ScheduleColorVariant,
  isFriendPrivate?: boolean
): SharedScheduleItem[] {
  if (!Array.isArray(blocks)) {
    return [];
  }

  return blocks.map((b) => {
    const startTime = formatStandardTime(b.startTime) || b.startTime;
    const endTime = formatStandardTime(b.endTime) || b.endTime;
    const isPrivate = Boolean(b.isPrivate || isFriendPrivate);

    return {
      id: b.id,
      title: isPrivate ? 'Busy' : b.title,
      startTime,
      endTime,
      timeRange: `${startTime} – ${endTime}`,
      startHour: b.startHour,
      endHour: b.endHour,
      room: isPrivate ? undefined : b.room || undefined,
      isBusy: b.isBusy,
      isPrivate,
      colorVariant: isPrivate ? 'busy' : colorVariant,
      notes: isPrivate ? undefined : b.notes || undefined,
    };
  });
}

function mapSharedMember(
  raw: BackendSharedMember,
  memberIndex: number
): SharedCalendarFriend {
  const colorVariant =
    MEMBER_COLOR_VARIANTS[memberIndex % MEMBER_COLOR_VARIANTS.length];
  const displayName = raw.name || 'Friend';
  const firstName = displayName.trim().split(/\s+/)[0] || displayName;
  const scheduleByDate: Record<string, SharedScheduleItem[]> = {};

  if (raw.scheduleByDate && typeof raw.scheduleByDate === 'object') {
    for (const [dateKey, blocks] of Object.entries(raw.scheduleByDate)) {
      scheduleByDate[dateKey] = mapAvailabilityBlocks(
        blocks,
        colorVariant,
        raw.isPrivate
      );
    }
  }

  return {
    id: raw.id,
    name: displayName,
    nickname: firstName,
    username: raw.username,
    initials: raw.initials || computeInitialsFromName(displayName),
    avatarUrl: raw.avatarUrl || undefined,
    canViewSchedule: raw.canViewSchedule,
    isPrivate: raw.isPrivate,
    hasMissingSchedule: raw.hasMissingSchedule,
    isUnavailable: raw.isUnavailable,
    scheduleState: raw.scheduleState,
    privacyNotice: raw.privacyNotice || undefined,
    privacyNoticeSub: raw.privacyNoticeSub || undefined,
    scheduleByDate,
  };
}

function mapOverlapWindow(w: BackendOverlapWindow): OverlappingFreeWindow {
  const startTime = formatStandardTime(w.startTime) || w.startTime;
  const endTime = formatStandardTime(w.endTime) || w.endTime;
  return {
    id: w.id,
    startTime,
    endTime,
    timeRange: `${startTime} – ${endTime}`,
    startHour: w.startHour,
    endHour: w.endHour,
    freeCount: w.freeCount,
    totalCount: w.totalCount,
    label: w.label,
    isAllFree: w.isAllFree,
  };
}

function mapBasicGroupMembers(
  rawMembers: BackendGroupMember[] | undefined
): SharedCalendarFriend[] {
  if (!Array.isArray(rawMembers)) return [];
  return rawMembers.map((m) => {
    const displayName = m.fullName || m.name || 'Friend';
    const firstName = displayName.trim().split(/\s+/)[0] || displayName;
    return {
      id: m.id,
      name: displayName,
      nickname: firstName,
      username: m.username,
      initials: m.initials || computeInitialsFromName(displayName),
      avatarUrl: m.avatarUrl || undefined,
      scheduleByDate: {},
    };
  });
}

export interface SharedScheduleFetchResult {
  resolvedGroupId: string;
  groups: SharedFriendGroup[];
  members: SharedCalendarFriend[];
  allFreeWindows: OverlappingFreeWindow[];
  partialWindows: OverlappingFreeWindow[];
  weeklyRows: DayWeeklyAvailabilityRow[];
  totalWeekWindows: number;
  weekRange: { startDate: string; endDate: string } | null;
  unreadCount: number;
  errorMessage: string | null;
}

export async function fetchSharedScheduleData(options: {
  groupId: string;
  date: Date;
  mode: SharedViewMode;
  signal?: AbortSignal;
}): Promise<SharedScheduleFetchResult> {
  const { groupId, date, mode, signal } = options;
  const dateKey = formatDateKey(date);
  const timezone = resolveClientTimezone();

  const initialQueryGroupId =
    groupId === 'all' || isValidUuid(groupId) ? groupId : 'all';

  const buildOverlapUrl = (targetGroupId: string) =>
    `${API_BASE_URL}/availability/overlap?mode=${encodeURIComponent(
      mode
    )}&date=${encodeURIComponent(dateKey)}&groupId=${encodeURIComponent(
      targetGroupId
    )}&includeMe=false&startHour=8&endHour=21&timezone=${encodeURIComponent(
      timezone
    )}`;

  const [groupsSettled, overlapSettled, friendsSettled, unreadSettled] =
    await Promise.allSettled([
      fetchJson<{ groups: BackendFriendGroup[] }>(
        `${API_BASE_URL}/groups`,
        signal
      ),
      fetchJson<BackendDayOverlapPayload | BackendWeekOverlapPayload>(
        buildOverlapUrl(initialQueryGroupId),
        signal
      ),
      initialQueryGroupId !== 'all'
        ? fetchJson<{ friends: BackendConnectedFriend[] }>(
            `${API_BASE_URL}/friends`,
            signal
          )
        : Promise.resolve({ friends: [] as BackendConnectedFriend[] }),
      fetchUnreadNotificationCount(signal),
    ]);

  for (const res of [
    groupsSettled,
    overlapSettled,
    friendsSettled,
    unreadSettled,
  ]) {
    if (res.status === 'rejected' && res.reason?.name === 'AbortError') {
      throw res.reason;
    }
  }

  let resolvedGroupId = initialQueryGroupId;
  let finalOverlapSettled = overlapSettled;

  // If a previously selected group was deleted or no longer found, gracefully fall back to 'all'
  if (
    finalOverlapSettled.status === 'rejected' &&
    initialQueryGroupId !== 'all' &&
    finalOverlapSettled.reason instanceof ApiRequestError &&
    finalOverlapSettled.reason.status === 404
  ) {
    resolvedGroupId = 'all';
    try {
      const fallbackData = await fetchJson<
        BackendDayOverlapPayload | BackendWeekOverlapPayload
      >(buildOverlapUrl('all'), signal);
      finalOverlapSettled = { status: 'fulfilled', value: fallbackData };
    } catch (fallbackErr: any) {
      if (fallbackErr?.name === 'AbortError') {
        throw fallbackErr;
      }
      finalOverlapSettled = { status: 'rejected', reason: fallbackErr };
    }
  }

  const errors: string[] = [];

  let members: SharedCalendarFriend[] = [];
  let allFreeWindows: OverlappingFreeWindow[] = [];
  let partialWindows: OverlappingFreeWindow[] = [];
  let weeklyRows: DayWeeklyAvailabilityRow[] = [];
  let totalWeekWindows = 0;
  let weekRange: { startDate: string; endDate: string } | null = null;
  let activeGroupSummary: BackendGroupSummary | null = null;

  const todayKey = formatDateKey(getLocalTodayDate());

  if (finalOverlapSettled.status === 'fulfilled') {
    const payload = finalOverlapSettled.value;
    activeGroupSummary = payload.groupSummary || null;
    members = (payload.members || []).map((m, idx) => mapSharedMember(m, idx));

    if (payload.mode === 'day') {
      allFreeWindows = (payload.allFreeWindows || []).map(mapOverlapWindow);
      partialWindows = (payload.partialWindows || []).map(mapOverlapWindow);
    } else {
      totalWeekWindows = payload.totalWeekWindows ?? 0;
      weekRange = payload.weekRange || null;
      weeklyRows = (payload.days || []).map((row) => ({
        day: {
          date: parseDateKeyToLocalDate(row.day.dateKey),
          dateKey: row.day.dateKey,
          dayShort: row.day.dayShort,
          dayNumber: row.day.dayNumber,
          rowLabel: row.day.rowLabel,
          fullLabel: row.day.fullLabel,
          isToday: row.day.dateKey === todayKey,
          isWeekend: row.day.isWeekend,
        },
        windowCount: row.windowCount,
        windowLabel: row.windowLabel,
        hasOverlap: row.hasOverlap,
        segments: row.segments || [],
        allFreeWindows: (row.allFreeWindows || []).map(mapOverlapWindow),
        partialWindows: (row.partialWindows || []).map(mapOverlapWindow),
      }));
    }
  } else {
    errors.push(
      finalOverlapSettled.reason?.message ||
        'Unable to load shared schedules right now.'
    );
  }

  const rawGroups =
    groupsSettled.status === 'fulfilled'
      ? groupsSettled.value?.groups || []
      : [];

  if (groupsSettled.status === 'rejected') {
    errors.push(
      groupsSettled.reason?.message || 'Unable to load friend groups.'
    );
  }

  const allFriendsMembers: SharedCalendarFriend[] =
    resolvedGroupId === 'all'
      ? members
      : friendsSettled.status === 'fulfilled'
        ? (friendsSettled.value.friends || []).map((f) => {
            const displayName = f.fullName || f.name || 'Friend';
            const firstName = displayName.trim().split(/\s+/)[0] || displayName;
            return {
              id: f.id,
              name: displayName,
              nickname: firstName,
              username: f.username,
              initials: f.initials || computeInitialsFromName(displayName),
              avatarUrl: f.avatarUrl || undefined,
              scheduleByDate: {},
            };
          })
        : [];

  const allFriendsGroup: SharedFriendGroup = {
    id: 'all',
    name: 'All Friends',
    memberCount: allFriendsMembers.length,
    members: allFriendsMembers,
    statusSummary:
      resolvedGroupId === 'all' && activeGroupSummary
        ? activeGroupSummary.statusSummary
        : allFriendsMembers.length === 0
          ? '0 people · No connected friends'
          : `${allFriendsMembers.length} ${
              allFriendsMembers.length === 1 ? 'person' : 'people'
            }`,
    missingCount:
      resolvedGroupId === 'all' ? activeGroupSummary?.missingCount : undefined,
    unavailableCount:
      resolvedGroupId === 'all'
        ? activeGroupSummary?.unavailableCount
        : undefined,
    isEmpty: allFriendsMembers.length === 0,
  };

  const mappedGroups: SharedFriendGroup[] = rawGroups.map((g) => {
    const isActive = g.id === resolvedGroupId;
    const groupMembers = isActive ? members : mapBasicGroupMembers(g.members);
    const memberCount = isActive ? members.length : g.memberCount ?? groupMembers.length;

    return {
      id: g.id,
      name: g.name,
      memberCount,
      members: groupMembers,
      statusSummary:
        isActive && activeGroupSummary
          ? activeGroupSummary.statusSummary
          : memberCount === 0
            ? '0 people · Empty group'
            : `${memberCount} ${memberCount === 1 ? 'person' : 'people'}`,
      missingCount: isActive ? activeGroupSummary?.missingCount : undefined,
      unavailableCount: isActive
        ? activeGroupSummary?.unavailableCount
        : undefined,
      isEmpty: memberCount === 0,
      isCustom: true,
    };
  });

  const groups: SharedFriendGroup[] = [allFriendsGroup, ...mappedGroups];
  const unreadCount =
    unreadSettled.status === 'fulfilled' ? unreadSettled.value : 0;

  return {
    resolvedGroupId,
    groups,
    members,
    allFreeWindows,
    partialWindows,
    weeklyRows,
    totalWeekWindows,
    weekRange,
    unreadCount,
    errorMessage: errors.length > 0 ? errors[0] : null,
  };
}

export async function fetchFriendScheduleData(options: {
  friendId: string;
  date: Date;
  mode: SharedViewMode;
  signal?: AbortSignal;
}): Promise<{
  friend: SharedCalendarFriend;
  mutualFreeWindows: OverlappingFreeWindow[];
}> {
  const { friendId, date, mode, signal } = options;
  const dateKey = formatDateKey(date);
  const timezone = resolveClientTimezone();

  const url = `${API_BASE_URL}/availability/friends/${encodeURIComponent(
    friendId
  )}?date=${encodeURIComponent(dateKey)}&mode=${encodeURIComponent(
    mode
  )}&timezone=${encodeURIComponent(timezone)}`;

  const payload = await fetchJson<BackendFriendAvailabilityPayload>(url, signal);
  const raw = payload.friend;

  const scheduleByDate: Record<string, SharedScheduleItem[]> = {};
  if (raw.scheduleByDate && typeof raw.scheduleByDate === 'object') {
    for (const [k, blocks] of Object.entries(raw.scheduleByDate)) {
      scheduleByDate[k] = mapAvailabilityBlocks(blocks, 'forest', raw.isPrivate);
    }
  } else if (Array.isArray(raw.schedule)) {
    scheduleByDate[payload.date || dateKey] = mapAvailabilityBlocks(
      raw.schedule,
      'forest',
      raw.isPrivate
    );
  }

  const displayName = raw.fullName || raw.name || 'Friend';
  const firstName = displayName.trim().split(/\s+/)[0] || displayName;

  const friend: SharedCalendarFriend = {
    id: raw.id,
    name: displayName,
    nickname: firstName,
    username: raw.username,
    initials: raw.initials || computeInitialsFromName(displayName),
    avatarUrl: raw.avatarUrl || undefined,
    canViewSchedule: raw.canViewSchedule,
    isPrivate: raw.isPrivate,
    hasMissingSchedule: raw.hasMissingSchedule,
    isUnavailable: raw.isUnavailable,
    scheduleState: raw.scheduleState,
    privacyNotice: raw.privacyNotice || undefined,
    privacyNoticeSub: raw.privacyNoticeSub || undefined,
    scheduleByDate,
  };

  return {
    friend,
    mutualFreeWindows: (payload.mutualFreeWindows || []).map(mapOverlapWindow),
  };
}
