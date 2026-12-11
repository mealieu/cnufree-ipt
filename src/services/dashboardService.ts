import { API_BASE_URL } from '../config/api';
import { isUserFreeDuringWindow } from '../mock/dashboardData';
import {
  BestWindow,
  FriendAvailability,
  FriendGroupId,
  FriendGroupOption,
  FriendScheduleItem,
  ScheduleActivity,
} from '../types/dashboard';
import {
  formatBestWindowPeopleSummary,
  formatStandardTime,
  formatTimeRange,
  normalizeEmbeddedTimes,
  parseTimeToDecimalHour,
} from '../utils/dashboardTime';
import { authService } from './authService';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DAY_TIMELINE_START = 8.0;
const DAY_TIMELINE_END = 21.0;

interface BackendScheduleItem {
  id: string;
  title: string;
  isBusy: boolean;
  dayOfWeek: number | null;
  specificDate: string | null;
  startTime: string;
  endTime: string;
  startTime12h?: string;
  endTime12h?: string;
  room: string | null;
  notes: string | null;
}

interface BackendGroupItem {
  id: string;
  name: string;
  memberCount?: number;
}

interface BackendFormattedAvailabilityBlock {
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

interface BackendDashboardFriend {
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
  isUnavailable?: boolean;
  privacyNotice?: string | null;
  untilTime: string | null;
  currentActivity: string | null;
  nextActivity: string | null;
  groupIds: string[];
  freeSlots: Array<{ startHour: number; endHour: number }>;
  schedule: BackendFormattedAvailabilityBlock[];
}

interface BackendBestWindow {
  timeRange: string;
  description: string;
  initials: string[];
  freeCount: number;
  totalCount?: number;
  suggestedActivity: string;
  startHour: number;
  endHour: number;
}

interface BackendDashboardPayload {
  date?: string;
  dayOfWeek?: number;
  currentUser?: {
    id: string;
    name: string;
    initials?: string;
    hasSchedule?: boolean;
    schedule?: BackendFormattedAvailabilityBlock[];
  };
  bestWindow: BackendBestWindow | null;
  friends: BackendDashboardFriend[];
  groups?: Array<{ id: string; name: string }>;
}

export interface HomeDashboardDataResult {
  scheduleActivities: ScheduleActivity[];
  groups: FriendGroupOption[];
  friends: FriendAvailability[];
  bestWindow: BestWindow | null;
  unreadCount: number;
  userName?: string;
  errorMessage: string | null;
}

function getLocalTodayInfo(now: Date = new Date()): {
  dateKey: string;
  dayOfWeek: number;
} {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return {
    dateKey: `${year}-${month}-${day}`,
    dayOfWeek: now.getDay(),
  };
}

function resolveClientTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz || 'Asia/Manila';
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

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let response = await fetch(url, {
    method: 'GET',
    headers: buildAuthHeaders(),
    signal,
  });

  // [HS-11] Automatically refresh an expired JWT once and retry
  if (response.status === 401 && !signal?.aborted) {
    const refreshed = await authService.refreshSession();
    if (refreshed && !signal?.aborted) {
      response = await fetch(url, {
        method: 'GET',
        headers: buildAuthHeaders(),
        signal,
      });
    }
  }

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
    throw new Error(message);
  }

  return body.data as T;
}

/**
 * [HS-04] Converts today's raw schedule entries into proportional timeline segments across at least 8:00 AM – 9:00 PM
 * (expanding bounds if entries exist earlier/later). Uses minute-level interval sweeping so busy/class blocks
 * split or override overlapping open/free intervals instead of being dropped by a linear cursor.
 * Returns `[]` strictly when the user has zero scheduled activities today.
 */
export function buildTodayTimelineActivities(
  rawEntries: Array<{
    id: string;
    title: string;
    startHour: number;
    endHour: number;
    room?: string | null;
    isBusy: boolean;
  }>
): ScheduleActivity[] {
  if (rawEntries.length === 0) {
    return [];
  }

  const normalized = rawEntries
    .map((entry, idx) => {
      const startMin = Math.round(entry.startHour * 60);
      const endMin = Math.round(entry.endHour * 60);
      return {
        ...entry,
        startMin,
        endMin,
        order: idx,
      };
    })
    .filter((entry) => entry.endMin > entry.startMin);

  if (normalized.length === 0) {
    return [];
  }

  const defaultStartMin = Math.round(DAY_TIMELINE_START * 60);
  const defaultEndMin = Math.round(DAY_TIMELINE_END * 60);
  const minBoundMin = Math.min(
    defaultStartMin,
    ...normalized.map((e) => e.startMin)
  );
  const maxBoundMin = Math.max(
    defaultEndMin,
    ...normalized.map((e) => e.endMin)
  );

  const boundarySet = new Set<number>([minBoundMin, maxBoundMin]);
  for (const entry of normalized) {
    boundarySet.add(entry.startMin);
    boundarySet.add(entry.endMin);
  }
  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);

  interface RawSlice {
    sourceKey: string;
    entryId: string;
    title: string;
    room?: string;
    isBusy: boolean;
    startMin: number;
    endMin: number;
  }

  const slices: RawSlice[] = [];

  for (let i = 0; i < boundaries.length - 1; i++) {
    const sMin = boundaries[i];
    const eMin = boundaries[i + 1];
    if (eMin <= sMin) continue;

    const covering = normalized.filter(
      (entry) => entry.startMin <= sMin && entry.endMin >= eMin
    );

    let winner: RawSlice;
    if (covering.length === 0) {
      winner = {
        sourceKey: 'free-gap',
        entryId: `free-gap-${sMin}`,
        title: 'Free / Open Time',
        isBusy: false,
        startMin: sMin,
        endMin: eMin,
      };
    } else {
      // Priority: busy blocks override free blocks, then narrower/nested entries, then later entries
      covering.sort((a, b) => {
        if (a.isBusy !== b.isBusy) return a.isBusy ? -1 : 1;
        const durDiff = a.endMin - a.startMin - (b.endMin - b.startMin);
        if (durDiff !== 0) return durDiff;
        return b.order - a.order;
      });
      const top = covering[0];
      winner = {
        sourceKey: top.id,
        entryId: top.id,
        title: top.title,
        room: top.room || undefined,
        isBusy: top.isBusy,
        startMin: sMin,
        endMin: eMin,
      };
    }

    const prev = slices[slices.length - 1];
    if (prev && prev.sourceKey === winner.sourceKey && prev.endMin === winner.startMin) {
      prev.endMin = winner.endMin;
    } else {
      slices.push(winner);
    }
  }

  const seenIds = new Map<string, number>();

  return slices.map((slice) => {
    const count = seenIds.get(slice.entryId) ?? 0;
    seenIds.set(slice.entryId, count + 1);
    const uniqueId = count === 0 ? slice.entryId : `${slice.entryId}-part-${count}`;
    const startHour = Math.round((slice.startMin / 60) * 100) / 100;
    const endHour = Math.round((slice.endMin / 60) * 100) / 100;

    return {
      id: uniqueId,
      title: slice.title,
      startTime: formatStandardTime(startHour),
      endTime: formatStandardTime(endHour),
      startHour,
      endHour,
      room: slice.room,
      isBusy: slice.isBusy,
    };
  });
}

/**
 * [HS-01] Returns true ONLY when the viewer cannot view the friend's schedule at all
 * (`canViewSchedule === false`, or legacy mock items where `canViewSchedule` is omitted and `isPrivate === true`).
 * Friends with `free_only` or `busy_only` permissions have `canViewSchedule: true` and `isPrivate: true`,
 * so they remain computable with masked titles/rooms.
 */
export function isFriendScheduleRestricted(friend: {
  canViewSchedule?: boolean;
  isPrivate?: boolean;
}): boolean {
  return (
    friend.canViewSchedule === false ||
    (friend.canViewSchedule === undefined && friend.isPrivate === true)
  );
}

/**
 * Computes a conflict-free Best Window across remaining hours today (clamped to current local time, up to 9:00 PM)
 * verifying BOTH the signed-in user AND overlapping computable friends are free.
 */
export function computeVerifiedBestWindow(
  friends: FriendAvailability[],
  userActivities: ScheduleActivity[],
  now: Date = new Date()
): BestWindow | null {
  const computableFriends = friends.filter(
    (f) =>
      !isFriendScheduleRestricted(f) &&
      f.hasSchedule !== false &&
      f.hasMissingSchedule !== true &&
      f.status !== 'unknown'
  );

  if (computableFriends.length === 0) {
    return null;
  }

  // [HS-02] Clamp start bound to current local time so past windows earlier today are never recommended
  const dayStartMin = Math.round(DAY_TIMELINE_START * 60);
  const dayEndMin = Math.round(DAY_TIMELINE_END * 60);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const effectiveStartMin = Math.max(dayStartMin, currentMinutes);

  if (effectiveStartMin >= dayEndMin) {
    return null;
  }

  // Collect exact minute boundaries across [effectiveStartMin, dayEndMin]
  const boundarySet = new Set<number>([effectiveStartMin, dayEndMin]);

  for (const act of userActivities) {
    if (!act.isBusy) continue;
    const sMin = Math.round(act.startHour * 60);
    const eMin = Math.round(act.endHour * 60);
    if (sMin > effectiveStartMin && sMin < dayEndMin) boundarySet.add(sMin);
    if (eMin > effectiveStartMin && eMin < dayEndMin) boundarySet.add(eMin);
  }

  for (const friend of computableFriends) {
    if (friend.schedule && friend.schedule.length > 0) {
      for (const item of friend.schedule) {
        if (!item.isBusy) continue;
        const sMin = Math.round(item.startHour * 60);
        const eMin = Math.round(item.endHour * 60);
        if (sMin > effectiveStartMin && sMin < dayEndMin) boundarySet.add(sMin);
        if (eMin > effectiveStartMin && eMin < dayEndMin) boundarySet.add(eMin);
      }
    } else if (friend.freeSlots && friend.freeSlots.length > 0) {
      for (const fs of friend.freeSlots) {
        const sMin = Math.round(fs.startHour * 60);
        const eMin = Math.round(fs.endHour * 60);
        if (sMin > effectiveStartMin && sMin < dayEndMin) boundarySet.add(sMin);
        if (eMin > effectiveStartMin && eMin < dayEndMin) boundarySet.add(eMin);
      }
    }
  }

  const sortedBounds = Array.from(boundarySet).sort((a, b) => a - b);

  interface RawSlice {
    startMin: number;
    endMin: number;
    freeFriends: FriendAvailability[];
  }

  const mergedSlices: RawSlice[] = [];

  for (let i = 0; i < sortedBounds.length - 1; i++) {
    const sliceStartMin = sortedBounds[i];
    const sliceEndMin = sortedBounds[i + 1];
    if (sliceEndMin <= sliceStartMin) continue;

    const slotStart = sliceStartMin / 60;
    const slotEnd = sliceEndMin / 60;

    if (!isUserFreeDuringWindow(userActivities, slotStart, slotEnd)) {
      continue;
    }

    const freeHere = computableFriends.filter((friend) => {
      if (friend.schedule && friend.schedule.length > 0) {
        return !friend.schedule.some(
          (item) => item.isBusy && item.startHour < slotEnd && item.endHour > slotStart
        );
      }
      return (friend.freeSlots || []).some(
        (fs) => fs.startHour <= slotStart && fs.endHour >= slotEnd
      );
    });

    if (freeHere.length === 0) {
      continue;
    }

    const idsKey = freeHere.map((f) => f.id).sort().join(',');
    const prev = mergedSlices[mergedSlices.length - 1];
    const prevIdsKey = prev
      ? prev.freeFriends.map((f) => f.id).sort().join(',')
      : '';

    if (prev && prev.endMin === sliceStartMin && prevIdsKey === idsKey) {
      prev.endMin = sliceEndMin;
    } else {
      mergedSlices.push({
        startMin: sliceStartMin,
        endMin: sliceEndMin,
        freeFriends: freeHere,
      });
    }
  }

  interface CandidateWindow {
    startHour: number;
    endHour: number;
    friends: FriendAvailability[];
    score: number;
  }

  const candidates: CandidateWindow[] = [];

  for (const slice of mergedSlices) {
    const durationMins = slice.endMin - slice.startMin;
    if (durationMins < 30) {
      continue;
    }

    const startHour = Math.round((slice.startMin / 60) * 100) / 100;
    const endHour = Math.round((slice.endMin / 60) * 100) / 100;
    const durationHours = durationMins / 60;

    const overlapsLunch = startHour < 13.5 && endHour > 11.5 ? 0.35 : 0;
    const overlapsDismissal = startHour < 18.5 && endHour > 16.0 ? 0.25 : 0;
    const score =
      slice.freeFriends.length * 10 +
      Math.min(durationHours, 3) +
      overlapsLunch +
      overlapsDismissal;

    candidates.push({
      startHour,
      endHour,
      friends: slice.freeFriends,
      score,
    });
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.score - a.score || a.startHour - b.startHour);
  const top = candidates[0];
  const firstFriendName = top.friends[0]?.name || 'a friend';
  const totalCount = top.friends.length + 1;

  let suggestedActivity = 'Campus coffee break, quick catch-up, or group study';
  if (top.startHour < 13.5 && top.endHour > 11.5) {
    suggestedActivity = 'Lunch together at Student Commons or nearby cafe';
  } else if (top.startHour >= 16.0) {
    suggestedActivity = 'After-class hangout, dinner, or court side session';
  }

  return {
    timeRange: formatTimeRange(top.startHour, top.endHour, 'today'),
    description: formatBestWindowPeopleSummary(firstFriendName, top.friends.length),
    initials: top.friends
      .slice(0, 4)
      .map((f) => (f.initials || f.name).charAt(0).toUpperCase()),
    freeCount: totalCount,
    suggestedActivity,
    startHour: top.startHour,
    endHour: top.endHour,
  };
}

/**
 * Fixes any pluralization bug (`"4 other"` -> `"4 others"`), clamps against current local time (`HS-02`),
 * includes limited-access friends (`HS-01`), and verifies the signed-in user has no busy conflict (`HS-03`).
 */
function reconcileBestWindow(
  backendWindow: BackendBestWindow | null,
  friends: FriendAvailability[],
  userActivities: ScheduleActivity[],
  now: Date = new Date()
): BestWindow | null {
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const currentHour = Math.round((currentMinutes / 60) * 100) / 100;

  if (backendWindow && backendWindow.freeCount >= 2) {
    const clampedStartHour = Math.max(backendWindow.startHour, currentHour);
    const remainingMinutes = Math.round(
      (backendWindow.endHour - clampedStartHour) * 60
    );

    if (
      backendWindow.endHour > clampedStartHour &&
      remainingMinutes >= 30 &&
      isUserFreeDuringWindow(
        userActivities,
        clampedStartHour,
        backendWindow.endHour
      )
    ) {
      // [HS-01] Include computable friends (canViewSchedule !== false), even when isPrivate=true (free_only/busy_only)
      const overlappingFriends = friends.filter((f) => {
        if (
          isFriendScheduleRestricted(f) ||
          f.hasSchedule === false ||
          f.hasMissingSchedule === true ||
          f.status === 'unknown'
        ) {
          return false;
        }
        if (f.schedule && f.schedule.length > 0) {
          return !f.schedule.some(
            (item) =>
              item.isBusy &&
              item.startHour < backendWindow.endHour &&
              item.endHour > clampedStartHour
          );
        }
        return (f.freeSlots || []).some(
          (fs) =>
            fs.startHour <= clampedStartHour &&
            fs.endHour >= backendWindow.endHour
        );
      });

      if (overlappingFriends.length > 0) {
        const friendCount = overlappingFriends.length;
        const firstFriendName = overlappingFriends[0]?.name || 'a friend';

        return {
          timeRange: formatTimeRange(
            clampedStartHour,
            backendWindow.endHour,
            'today'
          ),
          description: formatBestWindowPeopleSummary(firstFriendName, friendCount),
          initials: overlappingFriends
            .slice(0, 4)
            .map((f) => (f.initials || f.name).charAt(0).toUpperCase()),
          freeCount: friendCount + 1,
          suggestedActivity: backendWindow.suggestedActivity,
          startHour: clampedStartHour,
          endHour: backendWindow.endHour,
        };
      }
    }
  }

  // Fallback / recompute when backendWindow is past, conflicts with user schedule, or missing
  return computeVerifiedBestWindow(friends, userActivities, now);
}

function mapFriendScheduleBlocks(
  blocks: BackendFormattedAvailabilityBlock[] | undefined
): FriendScheduleItem[] {
  if (!Array.isArray(blocks)) {
    return [];
  }
  return blocks.map((b) => ({
    id: b.id,
    title: b.title,
    startTime: formatStandardTime(b.startTime),
    endTime: formatStandardTime(b.endTime),
    timeRange: `${formatStandardTime(b.startTime)} – ${formatStandardTime(b.endTime)}`,
    startHour: b.startHour,
    endHour: b.endHour,
    room: b.room || undefined,
    description: b.notes || undefined,
    isBusy: b.isBusy,
  }));
}

export async function fetchUnreadNotificationCount(
  signal?: AbortSignal
): Promise<number> {
  const data = await fetchJson<{ unreadCount: number }>(
    `${API_BASE_URL}/notifications/unread-count`,
    signal
  );
  return typeof data?.unreadCount === 'number' && data.unreadCount >= 0
    ? data.unreadCount
    : 0;
}

export async function fetchHomeDashboardData(options: {
  groupId: FriendGroupId;
  signal?: AbortSignal;
}): Promise<HomeDashboardDataResult> {
  const { groupId, signal } = options;
  const today = getLocalTodayInfo();
  const timezone = resolveClientTimezone();

  const queryGroupId =
    groupId === 'all' || UUID_REGEX.test(groupId) ? groupId : 'all';

  const availabilityUrl = `${API_BASE_URL}/availability/dashboard?groupId=${encodeURIComponent(
    queryGroupId
  )}&date=${encodeURIComponent(today.dateKey)}&timezone=${encodeURIComponent(
    timezone
  )}&includeOwnSchedule=true`;

  const [schedulesSettled, groupsSettled, availabilitySettled, unreadSettled] =
    await Promise.allSettled([
      fetchJson<{ schedules: BackendScheduleItem[] }>(
        `${API_BASE_URL}/schedules`,
        signal
      ),
      fetchJson<{ groups: BackendGroupItem[] }>(
        `${API_BASE_URL}/groups`,
        signal
      ),
      fetchJson<BackendDashboardPayload>(availabilityUrl, signal),
      fetchUnreadNotificationCount(signal),
    ]);

  // Propagate AbortError cleanly without treating it as a UI error
  for (const res of [
    schedulesSettled,
    groupsSettled,
    availabilitySettled,
    unreadSettled,
  ]) {
    if (res.status === 'rejected' && res.reason?.name === 'AbortError') {
      throw res.reason;
    }
  }

  const errors: string[] = [];

  // 1. Groups (`GET /api/groups`, with fallback to groups summary inside availability)
  const groupNameMap = new Map<string, string>();
  let groups: FriendGroupOption[] = [{ id: 'all', label: 'All Friends' }];

  if (groupsSettled.status === 'fulfilled') {
    const rawGroups = groupsSettled.value?.groups || [];
    for (const g of rawGroups) {
      groupNameMap.set(g.id, g.name);
    }
    groups = [
      { id: 'all', label: 'All Friends' },
      ...rawGroups.map((g) => ({ id: g.id, label: g.name })),
    ];
  } else {
    errors.push(groupsSettled.reason?.message || 'Unable to load friend groups.');
    if (
      availabilitySettled.status === 'fulfilled' &&
      Array.isArray(availabilitySettled.value?.groups)
    ) {
      for (const g of availabilitySettled.value.groups) {
        groupNameMap.set(g.id, g.name);
      }
      groups = [
        { id: 'all', label: 'All Friends' },
        ...availabilitySettled.value.groups.map((g) => ({
          id: g.id,
          label: g.name,
        })),
      ];
    }
  }

  // 2. Today's Personal Schedule (`GET /api/schedules`)
  let scheduleActivities: ScheduleActivity[] = [];
  if (schedulesSettled.status === 'fulfilled') {
    const allSchedules = schedulesSettled.value?.schedules || [];
    const todaysRaw = allSchedules
      .filter((item) => {
        if (item.specificDate) {
          return item.specificDate === today.dateKey;
        }
        return item.dayOfWeek === today.dayOfWeek;
      })
      .map((item) => {
        const startHour =
          parseTimeToDecimalHour(item.startTime12h || item.startTime) ?? 8.0;
        const endHour =
          parseTimeToDecimalHour(item.endTime12h || item.endTime) ?? startHour;
        return {
          id: item.id,
          title: item.title,
          startHour,
          endHour,
          room: item.room,
          isBusy: item.isBusy,
        };
      });

    scheduleActivities = buildTodayTimelineActivities(todaysRaw);
  } else {
    errors.push(
      schedulesSettled.reason?.message || "Unable to load today's schedule."
    );
    // Secondary fallback to own schedule embedded in `/api/availability/dashboard` if available
    if (
      availabilitySettled.status === 'fulfilled' &&
      Array.isArray(availabilitySettled.value?.currentUser?.schedule)
    ) {
      scheduleActivities = buildTodayTimelineActivities(
        availabilitySettled.value.currentUser.schedule.map((b) => ({
          id: b.id,
          title: b.title,
          startHour: b.startHour,
          endHour: b.endHour,
          room: b.room,
          isBusy: b.isBusy,
        }))
      );
    }
  }

  // 3. Real-Time Friend Availability & Best Window (`GET /api/availability/dashboard`)
  let friends: FriendAvailability[] = [];
  let bestWindow: BestWindow | null = null;
  let userName: string | undefined;

  if (availabilitySettled.status === 'fulfilled') {
    const payload = availabilitySettled.value;
    if (payload?.currentUser?.name) {
      userName = payload.currentUser.name.trim().split(/\s+/)[0] || payload.currentUser.name;
    }

    const rawFriends = payload?.friends || [];
    friends = rawFriends.map((f) => {
      const friendGroupIds = Array.isArray(f.groupIds) ? f.groupIds : [];
      const resolvedLabels = friendGroupIds
        .map((gid) => groupNameMap.get(gid))
        .filter((lbl): lbl is string => Boolean(lbl));

      const formattedUntil = f.untilTime ? formatStandardTime(f.untilTime) : undefined;
      const formattedNext = f.nextActivity
        ? normalizeEmbeddedTimes(f.nextActivity)
        : undefined;
      const formattedCurrent = f.currentActivity
        ? normalizeEmbeddedTimes(f.currentActivity)
        : undefined;

      return {
        id: f.id,
        name: f.fullName || f.name,
        username: f.username,
        initials: f.initials || (f.name || 'U').slice(0, 2).toUpperCase(),
        avatarUrl: f.avatarUrl || undefined,
        status: f.status,
        isPrivate: f.isPrivate,
        hasSchedule: f.hasSchedule,
        canViewSchedule: f.canViewSchedule,
        hasMissingSchedule: f.hasMissingSchedule,
        privacyNotice: f.privacyNotice || undefined,
        untilTime: formattedUntil || undefined,
        currentActivity: formattedCurrent || undefined,
        nextActivity: formattedNext || undefined,
        groups: friendGroupIds,
        groupLabels: resolvedLabels,
        freeSlots: Array.isArray(f.freeSlots) ? f.freeSlots : [],
        schedule: mapFriendScheduleBlocks(f.schedule),
      };
    });

    bestWindow = reconcileBestWindow(
      payload?.bestWindow ?? null,
      friends,
      scheduleActivities
    );
  } else {
    errors.push(
      availabilitySettled.reason?.message ||
        'Unable to load friend availability.'
    );
  }

  // 4. Unread Notification Badge Count (`GET /api/notifications/unread-count`)
  const unreadCount =
    unreadSettled.status === 'fulfilled' ? unreadSettled.value : 0;

  // Surface an error banner when primary dashboard data calls fail
  const primaryFailed =
    schedulesSettled.status === 'rejected' &&
    availabilitySettled.status === 'rejected';
  const errorMessage = primaryFailed
    ? errors[0] || 'Unable to connect to the CNU Free server.'
    : errors.length > 0
      ? errors[0]
      : null;

  return {
    scheduleActivities,
    groups,
    friends,
    bestWindow,
    unreadCount,
    userName,
    errorMessage,
  };
}

/**
 * [HS-09] Fetches ONLY group-filtered friend availability and Best Window (`GET /api/availability/dashboard?groupId=...`)
 * without redundantly re-fetching `/api/schedules`, `/api/groups`, or `/api/notifications/unread-count`.
 */
export async function fetchGroupAvailability(options: {
  groupId: FriendGroupId;
  userActivities: ScheduleActivity[];
  groups?: FriendGroupOption[];
  signal?: AbortSignal;
}): Promise<{
  friends: FriendAvailability[];
  bestWindow: BestWindow | null;
  errorMessage: string | null;
}> {
  const { groupId, userActivities, groups = [], signal } = options;
  const today = getLocalTodayInfo();
  const timezone = resolveClientTimezone();

  const queryGroupId =
    groupId === 'all' || UUID_REGEX.test(groupId) ? groupId : 'all';

  const availabilityUrl = `${API_BASE_URL}/availability/dashboard?groupId=${encodeURIComponent(
    queryGroupId
  )}&date=${encodeURIComponent(today.dateKey)}&timezone=${encodeURIComponent(
    timezone
  )}&includeOwnSchedule=false`;

  const groupNameMap = new Map<string, string>();
  for (const g of groups) {
    if (g.id !== 'all') {
      groupNameMap.set(g.id, g.label);
    }
  }

  const payload = await fetchJson<BackendDashboardPayload>(
    availabilityUrl,
    signal
  );

  if (Array.isArray(payload?.groups)) {
    for (const g of payload.groups) {
      if (!groupNameMap.has(g.id)) {
        groupNameMap.set(g.id, g.name);
      }
    }
  }

  const friends: FriendAvailability[] = (payload?.friends || []).map((f) => {
    const friendGroupIds = Array.isArray(f.groupIds) ? f.groupIds : [];
    const resolvedLabels = friendGroupIds
      .map((gid) => groupNameMap.get(gid))
      .filter((lbl): lbl is string => Boolean(lbl));

    const formattedUntil = f.untilTime ? formatStandardTime(f.untilTime) : undefined;
    const formattedNext = f.nextActivity
      ? normalizeEmbeddedTimes(f.nextActivity)
      : undefined;
    const formattedCurrent = f.currentActivity
      ? normalizeEmbeddedTimes(f.currentActivity)
      : undefined;

    return {
      id: f.id,
      name: f.fullName || f.name,
      username: f.username,
      initials: f.initials || (f.name || 'U').slice(0, 2).toUpperCase(),
      avatarUrl: f.avatarUrl || undefined,
      status: f.status,
      isPrivate: f.isPrivate,
      hasSchedule: f.hasSchedule,
      canViewSchedule: f.canViewSchedule,
      hasMissingSchedule: f.hasMissingSchedule,
      privacyNotice: f.privacyNotice || undefined,
      untilTime: formattedUntil || undefined,
      currentActivity: formattedCurrent || undefined,
      nextActivity: formattedNext || undefined,
      groups: friendGroupIds,
      groupLabels: resolvedLabels,
      freeSlots: Array.isArray(f.freeSlots) ? f.freeSlots : [],
      schedule: mapFriendScheduleBlocks(f.schedule),
    };
  });

  const bestWindow = reconcileBestWindow(
    payload?.bestWindow ?? null,
    friends,
    userActivities
  );

  return {
    friends,
    bestWindow,
    errorMessage: null,
  };
}

/**
 * [HS-07] Sends a persistent availability ping notification to a friend (`POST /api/notifications/ping`).
 */
export async function sendAvailabilityPing(
  targetUserId: string,
  message?: string,
  signal?: AbortSignal
): Promise<void> {
  const buildPingInit = (): RequestInit => {
    const token = authService.getAccessToken();
    return {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        targetUserId,
        ...(message ? { message } : {}),
      }),
      signal,
    };
  };

  let response = await fetch(`${API_BASE_URL}/notifications/ping`, buildPingInit());

  // [HS-11] Automatically refresh an expired JWT once and retry
  if (response.status === 401 && !signal?.aborted) {
    const refreshed = await authService.refreshSession();
    if (refreshed && !signal?.aborted) {
      response = await fetch(`${API_BASE_URL}/notifications/ping`, buildPingInit());
    }
  }

  let body: any = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok || !body?.success) {
    throw new Error(
      body?.error?.message ||
        body?.message ||
        `Unable to send ping (${response.status}).`
    );
  }
}
