import {
  AvailabilitySegmentStatus,
  ChronologicalScheduleSlot,
  DayWeeklyAvailabilityRow,
  OverlappingFreeWindow,
  SharedCalendarFriend,
  SharedScheduleItem,
  TimelineBarSegment,
  WeekDayInfo,
} from '../types/sharedSchedule';
import { formatStandardTime } from './dashboardTime';

const SHORT_DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const FULL_DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Returns today's local calendar date normalized to midnight (00:00:00).
 */
export function getLocalTodayDate(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * Formats a Date as local 'YYYY-MM-DD'.
 */
export function formatDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parses a 'YYYY-MM-DD' dateKey into a local Date at midnight.
 */
export function parseDateKeyToLocalDate(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) {
    return getLocalTodayDate();
  }
  return new Date(y, m - 1, d);
}

/**
 * Formats a 24-hour decimal hour (e.g. 13.5) to canonical '1:30 PM'.
 */
export function formatHourToTime(hour: number): string {
  return formatStandardTime(hour);
}

/**
 * Formats date navigation header labels relative to the actual local today date.
 */
export function formatNavigationDate(date: Date): { main: string; sub: string } {
  const today = getLocalTodayDate();
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  const dayName = SHORT_DAY_NAMES[target.getDay()];
  const monthName = SHORT_MONTH_NAMES[target.getMonth()];
  const dayNum = target.getDate();
  const year = target.getFullYear();

  const main = `${dayName}, ${monthName} ${dayNum}`;

  const diffDays = Math.round(
    (target.getTime() - today.getTime()) / (1000 * 3600 * 24)
  );

  let sub = `${monthName} ${dayNum} · ${year}`;
  if (diffDays === 0) {
    sub = `Today · ${year}`;
  } else if (diffDays === -1) {
    sub = `Yesterday · ${year}`;
  } else if (diffDays === 1) {
    sub = `Tomorrow · ${year}`;
  }

  return { main, sub };
}

/**
 * Returns the Monday-to-Sunday WeekDayInfo array for the week containing `anchorDate`.
 */
export function getWeekDaysForDate(anchorDate: Date): WeekDayInfo[] {
  const normalizedAnchor = new Date(
    anchorDate.getFullYear(),
    anchorDate.getMonth(),
    anchorDate.getDate()
  );
  const dayOfWeek = normalizedAnchor.getDay(); // 0 (Sun) to 6 (Sat)
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

  const monday = new Date(normalizedAnchor);
  monday.setDate(normalizedAnchor.getDate() + diffToMonday);

  const todayKey = formatDateKey(getLocalTodayDate());

  return Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + idx);
    const dow = d.getDay();
    const dateKey = formatDateKey(d);
    const dayShort = SHORT_DAY_NAMES[dow];
    const dayNumber = String(d.getDate());
    const monthShort = SHORT_MONTH_NAMES[d.getMonth()];

    return {
      date: d,
      dateKey,
      dayShort,
      dayNumber,
      rowLabel: `${dayShort} ${dayNumber}`,
      fullLabel: `${FULL_DAY_NAMES[dow]}, ${monthShort} ${dayNumber}`,
      isToday: dateKey === todayKey,
      isWeekend: dow === 0 || dow === 6,
    };
  });
}

/**
 * Formats the week header range ("Oct 19 – 25" / "2026") relative to the actual current week.
 */
export function formatWeekNavigationRange(anchorDate: Date): {
  main: string;
  sub: string;
  isCurrentWeek: boolean;
} {
  const weekDays = getWeekDaysForDate(anchorDate);
  const startDay = weekDays[0].date;
  const endDay = weekDays[6].date;

  const startMonth = SHORT_MONTH_NAMES[startDay.getMonth()];
  const endMonth = SHORT_MONTH_NAMES[endDay.getMonth()];
  const startNum = startDay.getDate();
  const endNum = endDay.getDate();
  const year = endDay.getFullYear();

  const main =
    startMonth === endMonth
      ? `${startMonth} ${startNum} – ${endNum}`
      : `${startMonth} ${startNum} – ${endMonth} ${endNum}`;

  const currentWeekDays = getWeekDaysForDate(getLocalTodayDate());
  const isCurrentWeek = weekDays[0].dateKey === currentWeekDays[0].dateKey;

  return {
    main,
    sub: `${year}`,
    isCurrentWeek,
  };
}

/**
 * Returns a friend's schedule items for a given dateKey without mock fallbacks.
 */
export function getFriendScheduleForDateKey(
  friend: SharedCalendarFriend,
  dateKey: string
): SharedScheduleItem[] {
  return friend.scheduleByDate[dateKey] || [];
}

function isFriendComputable(friend: SharedCalendarFriend): boolean {
  return !(
    friend.hasMissingSchedule ||
    friend.isUnavailable ||
    friend.canViewSchedule === false ||
    friend.scheduleState === 'missing' ||
    friend.scheduleState === 'unavailable'
  );
}

/**
 * Fallback client-side overlapping window calculation (30-min grid from 8 AM to 6 PM).
 */
export function calculateOverlappingWindows(
  friends: SharedCalendarFriend[],
  dateKey: string
): {
  allFreeWindows: OverlappingFreeWindow[];
  partialWindows: OverlappingFreeWindow[];
} {
  const totalFriends = friends.length;
  if (totalFriends === 0) {
    return { allFreeWindows: [], partialWindows: [] };
  }

  const slots: Array<{ hour: number; freeCount: number }> = [];
  for (let h = 8.0; h < 18.0; h += 0.5) {
    let freeCount = 0;
    friends.forEach((friend) => {
      if (!isFriendComputable(friend)) {
        return;
      }
      const schedule = getFriendScheduleForDateKey(friend, dateKey);
      const isBusyInSlot = schedule.some(
        (item) => item.isBusy && item.startHour < h + 0.5 && item.endHour > h
      );
      if (!isBusyInSlot) {
        freeCount++;
      }
    });
    slots.push({ hour: h, freeCount });
  }

  const allFreeWindows: OverlappingFreeWindow[] = [];
  const partialWindows: OverlappingFreeWindow[] = [];

  let inAllFree = false;
  let allFreeStart = 8.0;

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const isAllFreeNow = slot.freeCount === totalFriends && totalFriends > 0;

    if (isAllFreeNow && !inAllFree) {
      inAllFree = true;
      allFreeStart = slot.hour;
    } else if (!isAllFreeNow && inAllFree) {
      inAllFree = false;
      const endHour = slot.hour;
      if (endHour - allFreeStart >= 0.5) {
        allFreeWindows.push({
          id: `calc-all-${dateKey}-${allFreeStart}`,
          startTime: formatHourToTime(allFreeStart),
          endTime: formatHourToTime(endHour),
          timeRange: `${formatHourToTime(allFreeStart)} – ${formatHourToTime(endHour)}`,
          startHour: allFreeStart,
          endHour,
          freeCount: totalFriends,
          totalCount: totalFriends,
          label: `All ${totalFriends} free`,
          isAllFree: true,
        });
      }
    }
  }

  if (inAllFree && 18.0 - allFreeStart >= 0.5) {
    allFreeWindows.push({
      id: `calc-all-${dateKey}-${allFreeStart}`,
      startTime: formatHourToTime(allFreeStart),
      endTime: '6:00 PM',
      timeRange: `${formatHourToTime(allFreeStart)} – 6:00 PM`,
      startHour: allFreeStart,
      endHour: 18.0,
      freeCount: totalFriends,
      totalCount: totalFriends,
      label: `All ${totalFriends} free`,
      isAllFree: true,
    });
  }

  if (totalFriends >= 3) {
    let inPartial = false;
    let partialStart = 8.0;
    let partialFreeCount = totalFriends - 1;

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const isPartialNow =
        slot.freeCount >= totalFriends - 1 && slot.freeCount < totalFriends;

      if (isPartialNow && !inPartial) {
        inPartial = true;
        partialStart = slot.hour;
        partialFreeCount = slot.freeCount;
      } else if (!isPartialNow && inPartial) {
        inPartial = false;
        const endHour = slot.hour;
        if (endHour - partialStart >= 0.5) {
          partialWindows.push({
            id: `calc-part-${dateKey}-${partialStart}`,
            startTime: formatHourToTime(partialStart),
            endTime: formatHourToTime(endHour),
            timeRange: `${formatHourToTime(partialStart)} – ${formatHourToTime(endHour)}`,
            startHour: partialStart,
            endHour,
            freeCount: partialFreeCount,
            totalCount: totalFriends,
            label: `${partialFreeCount} of ${totalFriends}`,
            isAllFree: false,
          });
        }
      }
    }

    if (inPartial && 18.0 - partialStart >= 0.5) {
      partialWindows.push({
        id: `calc-part-${dateKey}-${partialStart}`,
        startTime: formatHourToTime(partialStart),
        endTime: '6:00 PM',
        timeRange: `${formatHourToTime(partialStart)} – 6:00 PM`,
        startHour: partialStart,
        endHour: 18.0,
        freeCount: partialFreeCount,
        totalCount: totalFriends,
        label: `${partialFreeCount} of ${totalFriends}`,
        isAllFree: false,
      });
    }
  }

  return { allFreeWindows, partialWindows };
}

/**
 * Fallback client-side weekly availability rows computation (without mock presets).
 */
export function calculateWeeklyAvailabilityRows(
  friends: SharedCalendarFriend[],
  weekDays: WeekDayInfo[]
): {
  rows: DayWeeklyAvailabilityRow[];
  totalWeekWindows: number;
} {
  let totalWeekWindows = 0;
  const totalFriends = friends.length;

  const rows: DayWeeklyAvailabilityRow[] = weekDays.map((day) => {
    if (totalFriends === 0) {
      return {
        day,
        windowCount: 0,
        windowLabel: 'No overlap',
        hasOverlap: false,
        segments: [
          {
            id: `${day.dateKey}-empty`,
            startHour: 8.0,
            endHour: 18.0,
            durationRatio: 10.0,
            status: 'busy',
            freeCount: 0,
            totalCount: 0,
          },
        ],
        allFreeWindows: [],
        partialWindows: [],
      };
    }

    const { allFreeWindows, partialWindows } = calculateOverlappingWindows(
      friends,
      day.dateKey
    );

    const rawSlots: Array<{
      hour: number;
      status: AvailabilitySegmentStatus;
      freeCount: number;
    }> = [];

    for (let h = 8.0; h < 18.0; h += 0.5) {
      let freeCount = 0;
      friends.forEach((friend) => {
        if (!isFriendComputable(friend)) {
          return;
        }
        const schedule = getFriendScheduleForDateKey(friend, day.dateKey);
        const isBusy = schedule.some(
          (item) => item.isBusy && item.startHour < h + 0.5 && item.endHour > h
        );
        if (!isBusy) {
          freeCount++;
        }
      });

      let status: AvailabilitySegmentStatus = 'busy';
      if (freeCount === totalFriends && totalFriends > 0) {
        status = 'all-free';
      } else if (freeCount > 0) {
        status = 'some-free';
      }

      rawSlots.push({ hour: h, status, freeCount });
    }

    const segments: TimelineBarSegment[] = [];
    for (let i = 0; i < rawSlots.length; i++) {
      const slot = rawSlots[i];
      const prev = segments[segments.length - 1];
      if (prev && prev.status === slot.status) {
        prev.endHour = slot.hour + 0.5;
        prev.durationRatio += 0.5;
      } else {
        segments.push({
          id: `${day.dateKey}-seg-${i}`,
          startHour: slot.hour,
          endHour: slot.hour + 0.5,
          durationRatio: 0.5,
          status: slot.status,
          freeCount: slot.freeCount,
          totalCount: totalFriends,
        });
      }
    }

    const windowCount = allFreeWindows.length;
    totalWeekWindows += windowCount;
    const windowLabel =
      windowCount === 0
        ? 'No overlap'
        : windowCount === 1
          ? '1 window'
          : `${windowCount} windows`;

    return {
      day,
      windowCount,
      windowLabel,
      hasOverlap: windowCount > 0,
      segments,
      allFreeWindows,
      partialWindows,
    };
  });

  return {
    rows,
    totalWeekWindows,
  };
}

export function buildTimelineHours(
  startHour: number,
  endHour: number
): Array<{ hour: number; label: string }> {
  const safeStart = Math.max(0, Math.floor(startHour));
  const safeEnd = Math.min(24, Math.ceil(endHour));
  const hours: Array<{ hour: number; label: string }> = [];

  for (let h = safeStart; h <= safeEnd; h++) {
    const normalized = h % 24;
    const suffix = normalized >= 12 ? 'PM' : 'AM';
    const hour12 = normalized % 12 === 0 ? 12 : normalized % 12;
    hours.push({ hour: h, label: `${hour12} ${suffix}` });
  }

  return hours;
}

/**
 * Returns an 8 AM - 9 PM (or custom bound) chronological breakdown of busy classes and free intervals.
 * Returns [] when schedule data is missing, unavailable, or non-viewable.
 */
export function getChronologicalScheduleForDay(
  friend: SharedCalendarFriend,
  dateKey: string,
  startBound = 8.0,
  endBound = 21.0
): ChronologicalScheduleSlot[] {
  if (!isFriendComputable(friend)) {
    return [];
  }

  const busyItems = (getFriendScheduleForDateKey(friend, dateKey) || [])
    .filter(
      (i) =>
        i.isBusy && i.endHour > startBound && i.startHour < endBound
    )
    .sort((a, b) => a.startHour - b.startHour || a.endHour - b.endHour);

  if (busyItems.length === 0) {
    const sTime = formatHourToTime(startBound);
    const eTime = formatHourToTime(endBound);
    return [
      {
        id: `free-${friend.id}-${startBound}-${endBound}`,
        title: `Free · ${sTime} – ${eTime}`,
        startTime: sTime,
        endTime: eTime,
        timeRange: `${sTime} – ${eTime}`,
        startHour: startBound,
        endHour: endBound,
        isBusy: false,
      },
    ];
  }

  const result: ChronologicalScheduleSlot[] = [];
  let currentHour = startBound;

  for (const item of busyItems) {
    const itemStart = Math.max(startBound, item.startHour);
    const itemEnd = Math.min(endBound, item.endHour);

    if (itemEnd <= itemStart) {
      continue;
    }

    if (itemStart > currentHour + 0.08) {
      const sTime = formatHourToTime(currentHour);
      const eTime = formatHourToTime(itemStart);
      result.push({
        id: `free-${friend.id}-${currentHour}-${itemStart}`,
        title: `Free · ${sTime} – ${eTime}`,
        startTime: sTime,
        endTime: eTime,
        timeRange: `${sTime} – ${eTime}`,
        startHour: currentHour,
        endHour: itemStart,
        isBusy: false,
      });
    }

    result.push({
      id: item.id,
      title: item.title,
      startTime: item.startTime,
      endTime: item.endTime,
      timeRange: item.timeRange || `${item.startTime} – ${item.endTime}`,
      startHour: itemStart,
      endHour: itemEnd,
      room: item.room,
      isBusy: true,
      isPrivate: item.isPrivate,
    });

    currentHour = Math.max(currentHour, itemEnd);
  }

  if (currentHour < endBound - 0.08) {
    const sTime = formatHourToTime(currentHour);
    const eTime = formatHourToTime(endBound);
    result.push({
      id: `free-${friend.id}-${currentHour}-${endBound}`,
      title: `Free · ${sTime} – ${eTime}`,
      startTime: sTime,
      endTime: eTime,
      timeRange: `${sTime} – ${eTime}`,
      startHour: currentHour,
      endHour: endBound,
      isBusy: false,
    });
  }

  return result;
}
