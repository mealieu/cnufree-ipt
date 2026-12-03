/**
 * Shared Home Dashboard Time Parsing & Formatting Utilities
 * Enforces a single canonical 12-hour format ("8:00 AM", "1:00 PM", "3:00 PM")
 * across timeline markers, schedule cards, best-window copy, and friend subtitles.
 */

export const DEFAULT_TIMELINE_MARKERS: string[] = ['8:00 AM', '1:00 PM', '3:00 PM'];

/**
 * Parses a decimal hour (e.g. 13.5), 24-hour SQL time ("13:30:00", "08:00"),
 * or 12-hour string ("8:00AM", "3:00pm", "10:30 AM", "8am") into minutes since midnight (0..1440).
 * Returns -1 when input cannot be parsed.
 */
export function parseTimeToMinutes(raw?: string | number | null): number {
  if (raw === undefined || raw === null) {
    return -1;
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0 || raw > 24) {
      return -1;
    }
    return Math.round(raw * 60);
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return -1;
  }

  // 12-hour format: "8:00 AM", "8:00AM", "3:00pm", "8am", "12:30 PM"
  const match12 = trimmed.match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)$/i);
  if (match12) {
    const rawHours = Number(match12[1]);
    const mins = match12[2] !== undefined ? Number(match12[2]) : 0;
    const meridiem = match12[3].toUpperCase();
    if (rawHours < 1 || rawHours > 12 || mins < 0 || mins > 59) {
      return -1;
    }
    let hours24 = rawHours % 12;
    if (meridiem === 'PM') {
      hours24 += 12;
    }
    return hours24 * 60 + mins;
  }

  // 24-hour format: "08:00:00", "13:30", "8:00"
  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (match24) {
    const hours24 = Number(match24[1]);
    const mins = Number(match24[2]);
    if (hours24 === 24 && mins === 0) {
      return 1440;
    }
    if (hours24 < 0 || hours24 > 23 || mins < 0 || mins > 59) {
      return -1;
    }
    return hours24 * 60 + mins;
  }

  return -1;
}

/**
 * Converts a time string or number into a 24-hour decimal value (e.g. "1:30 PM" -> 13.5).
 */
export function parseTimeToDecimalHour(raw?: string | number | null): number | null {
  const minutes = parseTimeToMinutes(raw);
  if (minutes < 0) {
    return null;
  }
  return Math.round((minutes / 60) * 100) / 100;
}

/**
 * Formats any time value (decimal hour, 24h SQL string, or inconsistent 12h string)
 * into canonical `"H:MM AM"` / `"H:MM PM"` (always uppercase AM/PM preceded by one space).
 */
export function formatStandardTime(raw?: string | number | null): string {
  if (raw === undefined || raw === null) {
    return '';
  }

  const totalMinutes = parseTimeToMinutes(raw);
  if (totalMinutes < 0) {
    return typeof raw === 'string' ? normalizeEmbeddedTimes(raw.trim()) : '';
  }

  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hours24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const paddedMins = mins < 10 ? `0${mins}` : `${mins}`;

  return `${hours12}:${paddedMins} ${period}`;
}

/**
 * Normalizes embedded time tokens inside free-form strings
 * (e.g. `"3:00pm AL212"` -> `"3:00 PM AL212"`, `"8am - 10:30am"` -> `"8:00 AM - 10:30 AM"`).
 */
export function normalizeEmbeddedTimes(text?: string | null): string {
  if (!text) {
    return '';
  }

  // First handle compact ranges missing the first meridiem like "7:30 – 9:00 PM" -> "7:30 PM – 9:00 PM"
  const expandedRanges = text.replace(
    /\b(\d{1,2}:\d{2})\s*([–—-])\s*(\d{1,2}(?::\d{2})?)\s*(am|pm)\b/gi,
    (_full, startPart: string, dash: string, endPart: string, endMeridiem: string) => {
      const startHour = Number(startPart.split(':')[0]);
      const endHour = Number(endPart.split(':')[0]);
      const upperEnd = endMeridiem.toUpperCase();
      // Infer start meridiem cleanly (e.g., 11:30 - 1:00 PM -> AM to PM; 7:30 - 9:00 PM -> PM to PM)
      let startMeridiem = upperEnd;
      if (upperEnd === 'PM' && startHour < 12 && endHour < 12 && startHour > endHour) {
        startMeridiem = 'AM';
      } else if (upperEnd === 'PM' && startHour === 11 && endHour === 12) {
        startMeridiem = 'AM';
      }
      const formattedStart = formatStandardTime(`${startPart} ${startMeridiem}`);
      const formattedEnd = formatStandardTime(`${endPart} ${upperEnd}`);
      return `${formattedStart} ${dash} ${formattedEnd}`;
    }
  );

  // Normalize standalone time tokens like "10:30AM", "3:00pm", "8am"
  return expandedRanges.replace(
    /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi,
    (_match, hStr: string, mStr: string | undefined, mer: string) => {
      const minsPart = mStr !== undefined ? mStr : '00';
      return formatStandardTime(`${hStr}:${minsPart} ${mer}`);
    }
  );
}

/**
 * Formats a start/end decimal hour pair into `"8:00 AM – 10:30 AM"` (with optional trailing suffix).
 */
export function formatTimeRange(
  startHour: number,
  endHour: number,
  suffix?: string
): string {
  const range = `${formatStandardTime(startHour)} – ${formatStandardTime(endHour)}`;
  return suffix ? `${range} ${suffix}` : range;
}

/**
 * Formats Best Window people summary with strict singular/plural grammar
 * (`"1 other"` vs `"N others"`).
 */
export function formatBestWindowPeopleSummary(
  firstFriendName: string,
  friendCount: number
): string {
  const cleanFirst = firstFriendName.trim().split(/\s+/)[0] || 'a friend';
  const totalCount = friendCount + 1; // signed-in user + overlapping friends
  const otherCount = friendCount - 1;

  if (friendCount <= 0) {
    return 'You have open free time during this window';
  }
  if (friendCount === 1) {
    return `You and ${cleanFirst} are both free`;
  }
  if (otherCount === 1) {
    return `You, ${cleanFirst}, and 1 other are all free (${totalCount} people)`;
  }
  return `You, ${cleanFirst}, and ${otherCount} others are all free (${totalCount} people)`;
}
