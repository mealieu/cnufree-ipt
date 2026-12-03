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
    throw new Error(message);
  }

  return body.data as T;
}

/**
 * Converts today's raw schedule entries into proportional timeline segments across 8:00 AM – 9:00 PM.
 * Returns `[]` strictly when the user has zero scheduled activities today so `ScheduleSummaryCard`
 * renders its empty state cleanly.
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

  const valid = rawEntries
    .filter((entry) => entry.endHour > entry.startHour)
    .sort((a, b) => a.startHour - b.startHour || a.endHour - b.endHour);

  if (valid.length === 0) {
    return [];
  }

  const minBound = Math.min(DAY_TIMELINE_START, valid[0].startHour);
  const maxBound = Math.max(
    DAY_TIMELINE_END,
    valid[valid.length - 1].endHour
  );

  const segments: ScheduleActivity[] = [];
  let cursor = minBound;

  valid.forEach((entry, index) => {
    const segStart = Math.max(cursor, entry.startHour);
    const segEnd = entry.endHour;

    if (segStart > cursor + 0.01) {
      segments.push({
        id: `free-gap-${index}-${cursor}`,
        title: 'Free / Open Time',
        startTime: formatStandardTime(cursor),
        endTime: formatStandardTime(segStart),
        startHour: cursor,
        endHour: segStart,
        isBusy: false,
      });
    }

    if (segEnd > segStart) {
      segments.push({
        id: entry.id,
        title: entry.title,
        startTime: formatStandardTime(segStart),
        endTime: formatStandardTime(segEnd),
        startHour: segStart,
        endHour: segEnd,
        room: entry.room || undefined,
        isBusy: entry.isBusy,
      });
      cursor = Math.max(cursor, segEnd);
    }
  });

  if (cursor < maxBound - 0.01) {
    segments.push({
      id: `free-gap-end-${cursor}`,
      title: 'Free / Open Time',
      startTime: formatStandardTime(cursor),
      endTime: formatStandardTime(maxBound),
      startHour: cursor,
      endHour: maxBound,
      isBusy: false,
    });
  }

  return segments;
}

/**
 * Computes a conflict-free Best Window (30-min resolution across 8:00 AM – 9:00 PM)
 * verifying BOTH the signed-in user AND overlapping computable friends are free.
 */
export function computeVerifiedBestWindow(
  friends: FriendAvailability[],
  userActivities: ScheduleActivity[]
): BestWindow | null {
  const computableFriends = friends.filter(
    (f) =>
      !f.isPrivate &&
      f.canViewSchedule !== false &&
      f.hasSchedule !== false &&
      f.status !== 'unknown'
  );

  if (computableFriends.length === 0) {
    return null;
  }

  const step = 0.5; // 30-minute intervals
  const slots: Array<{ start: number; end: number; freeFriends: FriendAvailability[] }> = [];

  for (let h = DAY_TIMELINE_START; h < DAY_TIMELINE_END; h += step) {
    const slotStart = h;
    const slotEnd = h + step;

    if (!isUserFreeDuringWindow(userActivities, slotStart, slotEnd)) {
      slots.push({ start: slotStart, end: slotEnd, freeFriends: [] });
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

    slots.push({ start: slotStart, end: slotEnd, freeFriends: freeHere });
  }

  // Group contiguous 30-min slots that share the same non-empty set of free friends
  interface CandidateWindow {
    startHour: number;
    endHour: number;
    friends: FriendAvailability[];
    score: number;
  }

  const candidates: CandidateWindow[] = [];
  let i = 0;
  while (i < slots.length) {
    if (slots[i].freeFriends.length === 0) {
      i += 1;
      continue;
    }

    const baseIds = slots[i].freeFriends.map((f) => f.id).sort().join(',');
    const windowFriends = slots[i].freeFriends;
    const startHour = slots[i].start;
    let endHour = slots[i].end;
    let j = i + 1;

    while (j < slots.length) {
      const nextIds = slots[j].freeFriends.map((f) => f.id).sort().join(',');
      if (nextIds !== baseIds) {
        break;
      }
      endHour = slots[j].end;
      j += 1;
    }

    const durationHours = endHour - startHour;
    if (durationHours >= 0.5) {
      // Prioritize high friend count first, then Lunch (11:30-13:30) / Dismissal (16:00-18:30), then duration
      const overlapsLunch = startHour < 13.5 && endHour > 11.5 ? 0.35 : 0;
      const overlapsDismissal = startHour < 18.5 && endHour > 16.0 ? 0.25 : 0;
      const score =
        windowFriends.length * 10 +
        Math.min(durationHours, 3) +
        overlapsLunch +
        overlapsDismissal;

      candidates.push({
        startHour,
        endHour,
        friends: windowFriends,
        score,
      });
    }

    i = j;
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
 * Fixes any pluralization bug (`"4 other"` -> `"4 others"`) and normalizes time tokens
 * on a backend-returned BestWindow, while verifying the signed-in user has no busy conflict.
 */
function reconcileBestWindow(
  backendWindow: BackendBestWindow | null,
  friends: FriendAvailability[],
  userActivities: ScheduleActivity[]
): BestWindow | null {
  if (
    backendWindow &&
    backendWindow.freeCount >= 2 &&
    isUserFreeDuringWindow(
      userActivities,
      backendWindow.startHour,
      backendWindow.endHour
    )
  ) {
    // Re-verify overlapping friends in this window so pluralization and initials are exact
    const overlappingFriends = friends.filter((f) => {
      if (f.isPrivate || f.canViewSchedule === false || f.hasSchedule === false || f.status === 'unknown') {
        return false;
      }
      if (f.schedule && f.schedule.length > 0) {
        return !f.schedule.some(
          (item) =>
            item.isBusy &&
            item.startHour < backendWindow.endHour &&
            item.endHour > backendWindow.startHour
        );
      }
      return (f.freeSlots || []).some(
        (fs) =>
          fs.startHour <= backendWindow.startHour &&
          fs.endHour >= backendWindow.endHour
      );
    });

    const friendCount =
      overlappingFriends.length > 0
        ? overlappingFriends.length
        : Math.max(1, backendWindow.freeCount - 1);

    const firstFriendName =
      overlappingFriends[0]?.name ||
      backendWindow.description.match(/^You(?:,\s*|\s+and\s+)([^,]+?)(?:,|\s+are\b)/i)?.[1] ||
      'a friend';

    const sanitizedDescription = formatBestWindowPeopleSummary(
      firstFriendName,
      friendCount
    );

    const timeRange = formatTimeRange(
      backendWindow.startHour,
      backendWindow.endHour,
      'today'
    );

    return {
      timeRange,
      description: sanitizedDescription,
      initials:
        overlappingFriends.length > 0
          ? overlappingFriends
              .slice(0, 4)
              .map((f) => (f.initials || f.name).charAt(0).toUpperCase())
          : backendWindow.initials.slice(0, 4),
      freeCount: friendCount + 1,
      suggestedActivity: backendWindow.suggestedActivity,
      startHour: backendWindow.startHour,
      endHour: backendWindow.endHour,
    };
  }

  // Fallback / recompute when user has a busy conflict in backendWindow or when recomputing locally
  return computeVerifiedBestWindow(friends, userActivities);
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
