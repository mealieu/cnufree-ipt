/**
 * Pure schedule overlap detection utilities for Personal Schedule (PF-QA-05).
 *
 * Rules:
 * - Overlapping schedules are ALLOWED to be saved; these helpers power non-blocking warnings.
 * - Conflicts are detected on the same day when time ranges strictly overlap:
 *     startA < endB && endA > startB
 * - Adjacent schedules (e.g., 8:00–9:00 and 9:00–10:00) are NOT conflicts.
 * - Schedules on different days are NOT conflicts.
 * - When editing an existing schedule, its own ID is excluded from conflict checks.
 */

export interface ScheduleOverlapCandidate {
  id?: string;
  dayKey?: string | null;
  dayOfWeek?: number | null;
  date?: string | null;
  specificDate?: string | null;
  startTime: string;
  endTime: string;
}

export interface ScheduleOverlapSource {
  id: string;
  title: string;
  dayKey: string | null;
  dayOfWeek: number | null;
  specificDate: string | null;
  startTime: string;
  endTime: string;
  startTime12h?: string;
  endTime12h?: string;
  timeRange?: string;
}

export interface OverlappingScheduleConflict {
  id: string;
  title: string;
  timeRange: string;
  dayKey: string | null;
  specificDate: string | null;
  startMinutes: number;
  endMinutes: number;
}

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

const DAY_KEY_ALIASES: Record<string, string> = {
  sun: 'sun',
  sunday: 'sun',
  mon: 'mon',
  monday: 'mon',
  tue: 'tue',
  tues: 'tue',
  tuesday: 'tue',
  wed: 'wed',
  wednesday: 'wed',
  thu: 'thu',
  thur: 'thu',
  thurs: 'thu',
  thursday: 'thu',
  fri: 'fri',
  friday: 'fri',
  sat: 'sat',
  saturday: 'sat',
};

/**
 * Parses 12-hour ("8:00 AM", "12:30PM") or 24-hour ("08:00", "14:30:00") time strings
 * into minutes since midnight. Returns -1 for invalid inputs.
 */
export function parseScheduleTimeToMinutes(timeStr?: string | null): number {
  if (!timeStr || typeof timeStr !== 'string') return -1;
  const raw = timeStr.trim().toUpperCase();

  const m12 = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const min = parseInt(m12[2], 10);
    if (h < 1 || h > 12 || min < 0 || min > 59) return -1;
    if (m12[4] === 'AM' && h === 12) h = 0;
    if (m12[4] === 'PM' && h < 12) h += 12;
    return h * 60 + min;
  }

  const m24 = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m24) {
    const h = parseInt(m24[1], 10);
    const min = parseInt(m24[2], 10);
    if (h < 0 || h > 23 || min < 0 || min > 59) return -1;
    return h * 60 + min;
  }

  return -1;
}

/**
 * Formats minutes since midnight into a clean 12-hour string (e.g. "8:00 AM", "1:30 PM").
 */
export function formatMinutesTo12h(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.floor(totalMinutes)));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const displayHour = hours % 12 === 0 ? 12 : hours % 12;
  return `${displayHour}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

/**
 * Normalizes "DD / MM / YYYY", "DD/MM/YYYY", or "YYYY-MM-DD" into ISO "YYYY-MM-DD".
 * Validates real calendar dates (e.g. rejects "31 / 02 / 2026").
 */
export function normalizeScheduleDateToIso(dateStr?: string | null): string | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const raw = dateStr.trim();
  if (!raw) return null;

  let year: number;
  let month: number;
  let day: number;

  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const slashMatch = raw.match(/^(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})$/);

  if (isoMatch) {
    year = parseInt(isoMatch[1], 10);
    month = parseInt(isoMatch[2], 10);
    day = parseInt(isoMatch[3], 10);
  } else if (slashMatch) {
    day = parseInt(slashMatch[1], 10);
    month = parseInt(slashMatch[2], 10);
    year = parseInt(slashMatch[3], 10);
  } else {
    return null;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Resolves a canonical 3-letter weekday key ('sun'..'sat') from specificDate, date, dayOfWeek, or dayKey.
 */
export function resolveCanonicalDayKey(input: {
  dayKey?: string | null;
  dayOfWeek?: number | null;
  date?: string | null;
  specificDate?: string | null;
}): string | null {
  const iso = normalizeScheduleDateToIso(input.specificDate ?? input.date);
  if (iso) {
    const dt = new Date(`${iso}T00:00:00Z`);
    if (!isNaN(dt.getTime())) {
      return DAY_KEYS[dt.getUTCDay()] || null;
    }
  }

  if (
    typeof input.dayOfWeek === 'number' &&
    input.dayOfWeek >= 0 &&
    input.dayOfWeek <= 6
  ) {
    return DAY_KEYS[Math.floor(input.dayOfWeek)] || null;
  }

  if (input.dayKey && typeof input.dayKey === 'string') {
    const normalized = DAY_KEY_ALIASES[input.dayKey.trim().toLowerCase()];
    if (normalized) return normalized;
  }

  return null;
}

/**
 * Determines whether two schedule entries occur on the same day.
 * - If both specify a calendar date, those exact dates must match.
 * - If at least one is recurring (no specificDate), their canonical weekdays must match.
 */
export function areSameScheduleDay(
  candidate: Pick<ScheduleOverlapCandidate, 'dayKey' | 'dayOfWeek' | 'date' | 'specificDate'>,
  existing: Pick<ScheduleOverlapSource, 'dayKey' | 'dayOfWeek' | 'specificDate'>
): boolean {
  const candidateIso = normalizeScheduleDateToIso(
    candidate.specificDate ?? candidate.date
  );
  const existingIso = normalizeScheduleDateToIso(existing.specificDate);

  if (candidateIso && existingIso) {
    return candidateIso === existingIso;
  }

  const candidateDayKey = resolveCanonicalDayKey(candidate);
  const existingDayKey = resolveCanonicalDayKey(existing);

  return Boolean(candidateDayKey && existingDayKey && candidateDayKey === existingDayKey);
}

/**
 * Strict half-open interval overlap check: [startA, endA) ∩ [startB, endB) ≠ ∅.
 * Adjacent intervals (endA === startB or startA === endB) do NOT overlap.
 */
export function doTimeRangesOverlap(
  startA: number,
  endA: number,
  startB: number,
  endB: number
): boolean {
  if (startA < 0 || endA <= startA || startB < 0 || endB <= startB) {
    return false;
  }
  return startA < endB && endA > startB;
}

/**
 * Finds all existing schedules that overlap with the candidate entry on the same day.
 * Automatically excludes `excludeScheduleId` (or `candidate.id`) so editing a schedule
 * never conflicts with itself.
 */
export function findOverlappingSchedules(
  candidate: ScheduleOverlapCandidate,
  existingSchedules: ScheduleOverlapSource[],
  excludeScheduleId?: string
): OverlappingScheduleConflict[] {
  const candStart = parseScheduleTimeToMinutes(candidate.startTime);
  const candEnd = parseScheduleTimeToMinutes(candidate.endTime);

  if (candStart < 0 || candEnd <= candStart) {
    return [];
  }

  const excludedId = excludeScheduleId ?? candidate.id;
  const conflicts: OverlappingScheduleConflict[] = [];

  for (const existing of existingSchedules) {
    if (excludedId && existing.id === excludedId) {
      continue;
    }

    if (!areSameScheduleDay(candidate, existing)) {
      continue;
    }

    const existStart = parseScheduleTimeToMinutes(
      existing.startTime || existing.startTime12h
    );
    const existEnd = parseScheduleTimeToMinutes(
      existing.endTime || existing.endTime12h
    );

    if (!doTimeRangesOverlap(candStart, candEnd, existStart, existEnd)) {
      continue;
    }

    const displayStart =
      existing.startTime12h?.trim() || formatMinutesTo12h(existStart);
    const displayEnd =
      existing.endTime12h?.trim() || formatMinutesTo12h(existEnd);

    conflicts.push({
      id: existing.id,
      title: existing.title || 'Untitled Schedule',
      timeRange: `${displayStart}–${displayEnd}`,
      dayKey: resolveCanonicalDayKey(existing),
      specificDate: normalizeScheduleDateToIso(existing.specificDate),
      startMinutes: existStart,
      endMinutes: existEnd,
    });
  }

  return conflicts.sort((a, b) => {
    if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
    if (a.endMinutes !== b.endMinutes) return a.endMinutes - b.endMinutes;
    return a.title.localeCompare(b.title);
  });
}

/**
 * Formats a concise, human-readable warning message listing conflicting schedules
 * with their subject titles and time ranges.
 */
export function formatOverlapWarningMessage(
  conflicts: OverlappingScheduleConflict[],
  savedTitle?: string
): string {
  if (conflicts.length === 0) return '';

  const formattedItems = conflicts.map(
    (c) => `${c.title} (${c.timeRange})`
  );

  let conflictList: string;
  if (formattedItems.length === 1) {
    conflictList = formattedItems[0];
  } else if (formattedItems.length === 2) {
    conflictList = `${formattedItems[0]} and ${formattedItems[1]}`;
  } else {
    conflictList = `${formattedItems.slice(0, -1).join(', ')}, and ${
      formattedItems[formattedItems.length - 1]
    }`;
  }

  const prefix = savedTitle ? `"${savedTitle}" was saved, but overlaps` : 'Overlaps';

  if (conflicts.length === 1) {
    return `${prefix} with ${conflictList}.`;
  }
  return `${prefix} with ${conflicts.length} schedules: ${conflictList}.`;
}
