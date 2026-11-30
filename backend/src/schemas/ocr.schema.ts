import { z } from 'zod';
import {
  parseTimeToMinutes,
  resolveDayOfWeek,
  dayOfWeekToDayKey,
  dayOfWeekToName,
  formatTime12h,
  normalizeTimeToSql,
} from './schedule.schema';

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
] as const;

export const MAX_IMAGE_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Validates uploaded file metadata (MIME type, size, extension).
 */
export function validateImageFile(file?: Express.Multer.File): {
  isValid: boolean;
  errorCode?: string;
  errorMessage?: string;
} {
  if (!file) {
    return {
      isValid: false,
      errorCode: 'FILE_MISSING',
      errorMessage: 'Please upload a timetable image file (multipart field "image").',
    };
  }

  if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
    return {
      isValid: false,
      errorCode: 'FILE_TOO_LARGE',
      errorMessage: `File size (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the 10 MB limit.`,
    };
  }

  const mime = file.mimetype.toLowerCase();
  const allowed = ALLOWED_IMAGE_MIME_TYPES.includes(
    mime as (typeof ALLOWED_IMAGE_MIME_TYPES)[number]
  );

  const extMatch = file.originalname.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  const validExt = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'].includes(ext);

  if (!allowed && !validExt) {
    return {
      isValid: false,
      errorCode: 'INVALID_FILE_TYPE',
      errorMessage: `Unsupported file format "${file.mimetype}". Supported formats: JPEG, PNG, WebP, HEIC.`,
    };
  }

  return { isValid: true };
}

/**
 * Raw entry schema extracted directly from Gemini JSON response.
 */
export const rawGeminiScheduleItemSchema = z.object({
  subjectCode: z.string().nullable().optional(),
  subjectName: z.string().nullable().optional(),
  title: z.string().min(1, 'Course or activity title is required'),
  days: z.array(z.string()).default([]),
  rawDayString: z.string().nullable().optional(),
  startTime: z.string().min(1, 'Start time is required'),
  endTime: z.string().min(1, 'End time is required'),
  room: z.string().nullable().optional(),
  section: z.string().nullable().optional(),
  instructor: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).optional().default(1),
  notes: z.string().nullable().optional(),
});

export type RawGeminiScheduleItem = z.infer<typeof rawGeminiScheduleItemSchema>;

export const rawGeminiOcrOutputSchema = z.object({
  isSchedule: z.boolean().default(true),
  confidence: z.number().min(0).max(1).default(1),
  semester: z.string().nullable().optional(),
  detectedFeatures: z.array(z.string()).default([]),
  entries: z.array(rawGeminiScheduleItemSchema).default([]),
  rejectionReason: z.string().nullable().optional(),
});

export type RawGeminiOcrOutput = z.infer<typeof rawGeminiOcrOutputSchema>;

/**
 * Normalized schedule entry matching frontend OcrExtractedEntry and schedule review screens.
 */
export interface NormalizedOcrEntry {
  id: string;
  activityName: string;
  courseCode: string | null;
  section: string | null;
  date: string;
  time: string;
  room: string | null;
  instructor: string | null;
  isBusy: boolean;
  dayOfWeek: number | null;
  dayKey: string | null;
  dayName: string | null;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  startTime12h: string;
  endTime12h: string;
  startTime24: string;
  endTime24: string;
  confidence: number;
  isAmbiguous: boolean;
  validationErrors: string[];
}

/**
 * Parses university day tokens into canonical day-of-week integers (0=Sun, 1=Mon, ..., 6=Sat).
 * Special attention to CNU / Philippine university schedules:
 * "M Th" -> [1, 4]
 * "T F" -> [2, 5]
 * "M W F" -> [1, 3, 5]
 * "Sat" -> [6]
 */
export function parseUniversityDays(dayString?: string | null): number[] {
  if (!dayString || typeof dayString !== 'string') return [];
  const clean = dayString.trim();
  if (/^(TBA|N\/A|NONE|UNKNOWN)$/i.test(clean)) return [];

  const daysFound = new Set<number>();

  // Check for whole day names first
  const words = clean.split(/[\s,/-]+/);
  for (const word of words) {
    const dow = resolveDayOfWeek(word);
    if (dow !== null) {
      daysFound.add(dow);
    }
  }

  if (daysFound.size > 0) {
    return Array.from(daysFound).sort();
  }

  // Tokenize CNU abbreviations with word boundaries: M, Th, T, W, F, Sa, Su
  const tokens = clean.match(/\b(Th|Sa|Su|M|T|W|F|S)\b/gi) || [];
  for (const token of tokens) {
    const t = token.toUpperCase();
    if (t === 'M') daysFound.add(1);
    else if (t === 'T') daysFound.add(2);
    else if (t === 'W') daysFound.add(3);
    else if (t === 'TH') daysFound.add(4);
    else if (t === 'F') daysFound.add(5);
    else if (t === 'SA' || t === 'S') daysFound.add(6);
    else if (t === 'SU') daysFound.add(0);
  }

  return Array.from(daysFound).sort();
}

/**
 * Normalizes and validates a single extracted raw item.
 */
export function normalizeRawScheduleItem(
  raw: RawGeminiScheduleItem,
  index: number
): NormalizedOcrEntry {
  const errors: string[] = [];
  let isAmbiguous = false;

  // Title / Activity Name
  const activityName = (raw.subjectCode || raw.title || 'Untitled Class').trim();

  // Day resolution
  const dayStr = raw.rawDayString || raw.days.join(' ') || '';
  const parsedDays = parseUniversityDays(dayStr);
  const primaryDow = parsedDays.length > 0 ? parsedDays[0] : null;

  if (parsedDays.length === 0) {
    errors.push('Day of week could not be determined with confidence.');
    isAmbiguous = true;
  }

  // Time parsing
  const startMin = parseTimeToMinutes(raw.startTime);
  const endMin = parseTimeToMinutes(raw.endTime);

  let startTime24 = '';
  let endTime24 = '';
  let startTime12h = raw.startTime;
  let endTime12h = raw.endTime;

  if (startMin < 0) {
    errors.push(`Invalid start time: "${raw.startTime}".`);
    isAmbiguous = true;
  } else {
    startTime24 = normalizeTimeToSql(raw.startTime);
    startTime12h = formatTime12h(startTime24);
  }

  if (endMin < 0) {
    errors.push(`Invalid end time: "${raw.endTime}".`);
    isAmbiguous = true;
  } else {
    endTime24 = normalizeTimeToSql(raw.endTime);
    endTime12h = formatTime12h(endTime24);
  }

  if (startMin >= 0 && endMin >= 0 && endMin <= startMin) {
    errors.push('End time must be after start time.');
    isAmbiguous = true;
  }

  const confidence = raw.confidence !== undefined ? raw.confidence : 1.0;
  if (confidence < 0.75) {
    isAmbiguous = true;
  }

  const timeFormatted =
    startTime12h && endTime12h
      ? `${startTime12h} - ${endTime12h}`
      : raw.startTime && raw.endTime
        ? `${raw.startTime} - ${raw.endTime}`
        : 'Time not specified';

  return {
    id: `ocr-${Date.now()}-${index + 1}`,
    activityName,
    courseCode: raw.subjectCode || null,
    section: raw.section || null,
    date: dayStr || (primaryDow !== null ? dayOfWeekToName(primaryDow) || '' : 'TBA'),
    time: timeFormatted,
    room: raw.room ? raw.room.trim() : null,
    instructor: raw.instructor ? raw.instructor.trim() : null,
    isBusy: true,
    dayOfWeek: primaryDow,
    dayKey: dayOfWeekToDayKey(primaryDow),
    dayName: dayOfWeekToName(primaryDow),
    daysOfWeek: parsedDays,
    startTime: startTime12h,
    endTime: endTime12h,
    startTime12h,
    endTime12h,
    startTime24,
    endTime24,
    confidence,
    isAmbiguous,
    validationErrors: errors,
  };
}
