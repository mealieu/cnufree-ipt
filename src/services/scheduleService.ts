import { API_BASE_URL } from '../config/api';
import { authService } from './authService';
import {
  PersonalScheduleDay,
  PersonalSchedulePeriod,
  ScheduleEntryFormData,
  WeeklyScheduleDay,
  WeeklyScheduleSlot,
  WeeklyScheduleWeek,
} from '../types/personalSchedule';
import { OcrExtractedEntry } from '../types/ocrImport';

export interface BackendScheduleRecord {
  id: string;
  userId: string;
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
  source: string;
}

export interface PickedImageFile {
  name: string;
  size?: number;
  type?: string;
  webFile?: File;
  uri?: string;
}

export interface OcrImportApiResult {
  success: boolean;
  isSchedule: boolean;
  confidence?: number;
  semester?: string | null;
  entries: OcrExtractedEntry[];
  errorMessage?: string;
  hasAmbiguousEntries?: boolean;
}

const ORDERED_WEEK_DAYS: Array<{
  dayOfWeek: number;
  dayKey: string;
  dayShort: string;
  dayLabel: string;
  fullDayName: string;
}> = [
  { dayOfWeek: 1, dayKey: 'mon', dayShort: 'Mon', dayLabel: 'Monday', fullDayName: 'Monday' },
  { dayOfWeek: 2, dayKey: 'tue', dayShort: 'Tue', dayLabel: 'Tuesday', fullDayName: 'Tuesday' },
  { dayOfWeek: 3, dayKey: 'wed', dayShort: 'Wed', dayLabel: 'Wednesday', fullDayName: 'Wednesday' },
  { dayOfWeek: 4, dayKey: 'thu', dayShort: 'Thurs', dayLabel: 'Thursday', fullDayName: 'Thursday' },
  { dayOfWeek: 5, dayKey: 'fri', dayShort: 'Fri', dayLabel: 'Friday', fullDayName: 'Friday' },
  { dayOfWeek: 6, dayKey: 'sat', dayShort: 'Sat', dayLabel: 'Saturday', fullDayName: 'Saturday' },
  { dayOfWeek: 0, dayKey: 'sun', dayShort: 'Sun', dayLabel: 'Sunday', fullDayName: 'Sunday' },
];

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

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
];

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

export function getTodayDayKey(): string {
  const dow = new Date().getDay();
  const found = ORDERED_WEEK_DAYS.find((d) => d.dayOfWeek === dow);
  return found ? found.dayKey : 'mon';
}

export function getTodayFormattedDate(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd} / ${mm} / ${yyyy}`;
}

function parseTimeToDecimalHour(timeStr: string): number {
  const raw = (timeStr || '').trim().toUpperCase();
  const m12 = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const min = parseInt(m12[2], 10);
    if (m12[3] === 'AM' && h === 12) h = 0;
    if (m12[3] === 'PM' && h < 12) h += 12;
    return h + min / 60;
  }
  const m24 = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (m24) {
    return parseInt(m24[1], 10) + parseInt(m24[2], 10) / 60;
  }
  return 8.0;
}

function getMondayOfWeek(weekOffset: number): Date {
  const now = new Date();
  const day = now.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday + weekOffset * 7);
  return monday;
}

function formatIsoLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Builds real calendar Daily & Weekly views for a given weekOffset (0 = current week)
 * strictly from the user's persisted backend schedules (no hardcoded mock classes).
 */
export function buildWeekSchedulesFromRecords(
  records: BackendScheduleRecord[],
  weekOffset = 0
): {
  dailyDays: PersonalScheduleDay[];
  weeklyWeek: WeeklyScheduleWeek;
} {
  const monday = getMondayOfWeek(weekOffset);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);

  const sameMonth = monday.getMonth() === sunday.getMonth();
  const weekRangeLabel = sameMonth
    ? `${SHORT_MONTH_NAMES[monday.getMonth()]} ${monday.getDate()} – ${sunday.getDate()}, ${sunday.getFullYear()}`
    : `${SHORT_MONTH_NAMES[monday.getMonth()]} ${monday.getDate()} – ${SHORT_MONTH_NAMES[sunday.getMonth()]} ${sunday.getDate()}, ${sunday.getFullYear()}`;

  const dailyDays: PersonalScheduleDay[] = [];
  const weeklyDays: WeeklyScheduleDay[] = [];

  ORDERED_WEEK_DAYS.forEach((meta, idx) => {
    const dateObj = new Date(
      monday.getFullYear(),
      monday.getMonth(),
      monday.getDate() + idx
    );
    const isoDate = formatIsoLocalDate(dateObj);
    const fullDateString = `${meta.fullDayName}, ${MONTH_NAMES[dateObj.getMonth()]} ${dateObj.getDate()}, ${dateObj.getFullYear()}`;

    // Match recurring entries for this dayOfWeek OR date-specific entries for this exact calendar date
    const matching = records
      .filter((r) => {
        if (r.specificDate) {
          return r.specificDate === isoDate;
        }
        return r.dayOfWeek === meta.dayOfWeek || r.dayKey === meta.dayKey;
      })
      .sort(
        (a, b) =>
          parseTimeToDecimalHour(a.startTime) -
          parseTimeToDecimalHour(b.startTime)
      );

    const periods: PersonalSchedulePeriod[] = matching.map((r) => ({
      id: r.id,
      title: r.title,
      isBusy: r.isBusy,
      startTime: r.startTime12h || r.startTime,
      endTime: r.endTime12h || r.endTime,
      timeRange: r.timeRange || `${r.startTime12h} – ${r.endTime12h}`,
      timeMarker: r.startTime12h || r.startTime,
      startHour: parseTimeToDecimalHour(r.startTime),
      endHour: parseTimeToDecimalHour(r.endTime),
      room: r.room || undefined,
      notes: r.notes || undefined,
      dayKey: meta.dayKey,
    }));

    dailyDays.push({
      dayKey: meta.dayKey,
      dayShort: meta.dayShort,
      dayDate: String(dateObj.getDate()),
      fullDateString,
      periods,
    });

    const slots: WeeklyScheduleSlot[] = matching.map((r) => ({
      time: r.startTime12h || r.startTime,
      status: r.isBusy ? 'ACTIVITY' : 'FREE',
      activityTitle: r.title,
      room: r.room || undefined,
      notes: r.notes || undefined,
    }));

    weeklyDays.push({
      dayKey: meta.dayKey,
      dayName: meta.fullDayName.toUpperCase(),
      dateNumber: String(dateObj.getDate()),
      fullDateString,
      slots,
    });
  });

  return {
    dailyDays,
    weeklyWeek: {
      weekId: `week-${weekOffset}`,
      weekRangeLabel,
      days: weeklyDays,
    },
  };
}

/**
 * Parses university day abbreviations (e.g., "M Th", "T F", "MWF", "Wed", "Mon")
 * into canonical day-of-week integers (0=Sun..6=Sat) for saving OCR entries to BE-05.
 */
export function parseOcrDaysToNumbers(dayString: string): number[] {
  const clean = (dayString || '').trim();
  if (!clean) return [];

  const fullMap: Record<string, number> = {
    sun: 0,
    sunday: 0,
    mon: 1,
    monday: 1,
    tue: 2,
    tuesday: 2,
    wed: 3,
    wednesday: 3,
    thu: 4,
    thurs: 4,
    thursday: 4,
    fri: 5,
    friday: 5,
    sat: 6,
    saturday: 6,
  };

  const found = new Set<number>();
  const words = clean.split(/[\s,/-]+/).filter(Boolean);

  for (const w of words) {
    const low = w.toLowerCase();
    if (fullMap[low] !== undefined) {
      found.add(fullMap[low]);
      continue;
    }
    if (/^(Th|Sa|Su|M|T|W|F|S)+$/i.test(w)) {
      const tokens = w.match(/Th|Sa|Su|M|T|W|F|S/gi) || [];
      for (const tok of tokens) {
        const up = tok.toUpperCase();
        if (up === 'M') found.add(1);
        else if (up === 'T') found.add(2);
        else if (up === 'W') found.add(3);
        else if (up === 'TH') found.add(4);
        else if (up === 'F') found.add(5);
        else if (up === 'SA' || up === 'S') found.add(6);
        else if (up === 'SU') found.add(0);
      }
    }
  }

  return Array.from(found).sort((a, b) => a - b);
}

class ScheduleServiceImpl {
  async fetchMySchedules(): Promise<{
    success: boolean;
    schedules: BackendScheduleRecord[];
    error?: string;
  }> {
    const token = authService.getAccessToken();
    if (!token) {
      return {
        success: false,
        schedules: [],
        error: 'Please sign in to view your schedule.',
      };
    }

    try {
      const response = await fetch(`${API_BASE_URL}/schedules`, {
        method: 'GET',
        headers: getAuthHeaders(false),
      });
      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success) {
        return {
          success: false,
          schedules: [],
          error: body.error?.message || 'Failed to load your schedule.',
        };
      }

      return {
        success: true,
        schedules: Array.isArray(body.data?.schedules)
          ? body.data.schedules
          : [],
      };
    } catch {
      return {
        success: false,
        schedules: [],
        error: 'Unable to reach the server to load your schedule.',
      };
    }
  }

  async createScheduleEntry(
    formData: ScheduleEntryFormData & { source?: 'manual' | 'ocr'; dayOfWeek?: number }
  ): Promise<{
    success: boolean;
    schedule?: BackendScheduleRecord;
    error?: string;
  }> {
    const token = authService.getAccessToken();
    if (!token) {
      return { success: false, error: 'Authentication required.' };
    }

    try {
      const payload: Record<string, unknown> = {
        title: formData.title.trim(),
        startTime: formData.startTime.trim(),
        endTime: formData.endTime.trim(),
        isBusy: formData.isBusy,
        room: formData.room?.trim() || null,
        notes: formData.notes?.trim() || null,
        source: formData.source || 'manual',
      };

      if (typeof formData.dayOfWeek === 'number') {
        payload.dayOfWeek = formData.dayOfWeek;
      } else if (formData.dayKey) {
        payload.dayKey = formData.dayKey;
      }

      if (formData.date && formData.date.trim()) {
        // Keep recurring if dayOfWeek explicitly provided; otherwise pass specificDate when user supplied a calendar date
        if (typeof formData.dayOfWeek !== 'number') {
          payload.specificDate = formData.date.trim();
        }
      }

      const response = await fetch(`${API_BASE_URL}/schedules`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify(payload),
      });
      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success || !body.data?.schedule) {
        return {
          success: false,
          error:
            body.error?.message ||
            (Array.isArray(body.error?.details) && body.error.details[0]?.message) ||
            'Failed to save schedule entry.',
        };
      }

      return { success: true, schedule: body.data.schedule };
    } catch {
      return {
        success: false,
        error: 'Unable to reach the server to save schedule entry.',
      };
    }
  }

  async updateScheduleEntry(
    scheduleId: string,
    updates: Partial<{
      title: string;
      startTime: string;
      endTime: string;
      dayKey: string;
      specificDate: string | null;
      isBusy: boolean;
      room: string | null;
      notes: string | null;
    }>
  ): Promise<{
    success: boolean;
    schedule?: BackendScheduleRecord;
    error?: string;
  }> {
    const token = authService.getAccessToken();
    if (!token) {
      return { success: false, error: 'Authentication required.' };
    }

    try {
      const response = await fetch(
        `${API_BASE_URL}/schedules/${encodeURIComponent(scheduleId)}`,
        {
          method: 'PATCH',
          headers: getAuthHeaders(true),
          body: JSON.stringify(updates),
        }
      );
      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success || !body.data?.schedule) {
        return {
          success: false,
          error: body.error?.message || 'Failed to update schedule entry.',
        };
      }

      return { success: true, schedule: body.data.schedule };
    } catch {
      return {
        success: false,
        error: 'Unable to reach the server to update schedule entry.',
      };
    }
  }

  async deleteScheduleEntry(
    scheduleId: string
  ): Promise<{ success: boolean; error?: string }> {
    const token = authService.getAccessToken();
    if (!token) {
      return { success: false, error: 'Authentication required.' };
    }

    try {
      const response = await fetch(
        `${API_BASE_URL}/schedules/${encodeURIComponent(scheduleId)}`,
        {
          method: 'DELETE',
          headers: getAuthHeaders(false),
        }
      );
      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success) {
        return {
          success: false,
          error: body.error?.message || 'Failed to delete schedule entry.',
        };
      }

      return { success: true };
    } catch {
      return {
        success: false,
        error: 'Unable to reach the server to delete schedule entry.',
      };
    }
  }

  /**
   * Uploads the user's real timetable image to POST /api/ocr/import (Supabase Storage + Gemini OCR).
   * Does NOT save schedules automatically; returns normalized entries for user review.
   */
  async importTimetableImage(
    picked: PickedImageFile
  ): Promise<OcrImportApiResult> {
    const token = authService.getAccessToken();
    if (!token) {
      return {
        success: false,
        isSchedule: false,
        entries: [],
        errorMessage: 'Please sign in before importing a schedule.',
      };
    }

    try {
      const formData = new FormData();
      if (picked.webFile) {
        formData.append('image', picked.webFile, picked.name);
      } else if (picked.uri) {
        formData.append('image', {
          uri: picked.uri,
          name: picked.name,
          type: picked.type || 'image/jpeg',
        } as unknown as Blob);
      } else {
        return {
          success: false,
          isSchedule: false,
          entries: [],
          errorMessage:
            'No image file data was received from the file picker. Please select an image again.',
        };
      }

      const response = await fetch(`${API_BASE_URL}/ocr/import`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });

      const body = (await response.json().catch(() => ({}))) as any;

      if (!response.ok || !body.success) {
        return {
          success: false,
          isSchedule: false,
          entries: [],
          errorMessage:
            body.error?.message ||
            `Upload failed (HTTP ${response.status}). Please upload a clear JPEG, PNG, WebP, or HEIC timetable image under 10 MB.`,
        };
      }

      const data = body.data;
      if (!data?.isSchedule) {
        return {
          success: true,
          isSchedule: false,
          confidence: data?.confidence,
          entries: [],
          errorMessage:
            data?.rejectionReason ||
            'The uploaded image could not be verified as a class schedule. Please upload a clear timetable or Certificate of Registration.',
        };
      }

      const rawEntries: any[] = Array.isArray(data.entries) ? data.entries : [];
      const mappedEntries: OcrExtractedEntry[] = rawEntries.map((item, idx) => ({
        id: item.id || `ocr-entry-${Date.now()}-${idx + 1}`,
        activityName: item.activityName || item.courseCode || 'Untitled Class',
        date: item.date || 'TBA',
        time:
          item.time ||
          (item.startTime && item.endTime
            ? `${item.startTime} - ${item.endTime}`
            : ''),
        room: item.room || undefined,
        isBusy: item.isBusy !== undefined ? Boolean(item.isBusy) : true,
      }));

      return {
        success: true,
        isSchedule: true,
        confidence: data.confidence,
        semester: data.semester || null,
        entries: mappedEntries,
        hasAmbiguousEntries: Boolean(data.summary?.hasErrors),
      };
    } catch {
      return {
        success: false,
        isSchedule: false,
        entries: [],
        errorMessage:
          'Unable to reach the OCR server. Please verify the backend is running and try again.',
      };
    }
  }

  /**
   * Persists user-confirmed OCR review entries into PostgreSQL via POST /api/schedules (BE-05).
   * Expands multi-day strings (e.g., "M Th") into individual recurring day entries.
   */
  async saveConfirmedOcrEntries(entries: OcrExtractedEntry[]): Promise<{
    savedCount: number;
    failedCount: number;
    errors: string[];
  }> {
    let savedCount = 0;
    let failedCount = 0;
    const errors: string[] = [];

    for (const entry of entries) {
      const days = parseOcrDaysToNumbers(entry.date);
      const timeParts = (entry.time || '').split(/\s*[-–—]\s*/);
      const startTime = (timeParts[0] || '').trim();
      const endTime = (timeParts[1] || '').trim();

      if (days.length === 0 || !startTime || !endTime) {
        failedCount += 1;
        errors.push(
          `"${entry.activityName}" has incomplete day ("${entry.date}") or time ("${entry.time}").`
        );
        continue;
      }

      for (const dow of days) {
        const res = await this.createScheduleEntry({
          title: entry.activityName,
          dayKey:
            ORDERED_WEEK_DAYS.find((d) => d.dayOfWeek === dow)?.dayKey || 'mon',
          dayOfWeek: dow,
          startTime,
          endTime,
          room: entry.room,
          isBusy: entry.isBusy !== undefined ? entry.isBusy : true,
          source: 'ocr',
        });

        if (res.success) {
          savedCount += 1;
        } else {
          failedCount += 1;
          errors.push(
            `"${entry.activityName}": ${res.error || 'Failed to save.'}`
          );
        }
      }
    }

    return { savedCount, failedCount, errors };
  }
}

export const scheduleService = new ScheduleServiceImpl();
