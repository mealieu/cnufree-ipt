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

export const ALLOWED_IMAGE_EXTENSIONS = [
  'jpg',
  'jpeg',
  'png',
  'webp',
  'heic',
  'heif',
] as const;

export const MAX_IMAGE_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Verifies image file magic bytes to prevent MIME/extension spoofing.
 */
export function hasValidImageMagicBytes(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 12) return false;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return true;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return true;
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }

  // HEIC / HEIF ISO BMFF container: ....ftyp
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      return true;
    }
  }

  return false;
}

/**
 * Validates uploaded file metadata (non-empty size, MIME type, file extension, and magic bytes).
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
      errorMessage:
        'Please upload a timetable image file (multipart field "image").',
    };
  }

  if (file.size <= 0 || (file.buffer && file.buffer.length === 0)) {
    return {
      isValid: false,
      errorCode: 'EMPTY_FILE',
      errorMessage: 'The uploaded image file is empty.',
    };
  }

  if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
    return {
      isValid: false,
      errorCode: 'FILE_TOO_LARGE',
      errorMessage: `File size (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the 10 MB limit.`,
    };
  }

  const mime = (file.mimetype || '').toLowerCase().trim();
  const allowedMime = ALLOWED_IMAGE_MIME_TYPES.includes(
    mime as (typeof ALLOWED_IMAGE_MIME_TYPES)[number]
  );

  const extMatch = (file.originalname || '').match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  const validExt = ALLOWED_IMAGE_EXTENSIONS.includes(
    ext as (typeof ALLOWED_IMAGE_EXTENSIONS)[number]
  );

  // Require BOTH an allowed MIME type AND an allowed extension
  if (!allowedMime || !validExt) {
    return {
      isValid: false,
      errorCode: 'INVALID_FILE_TYPE',
      errorMessage: `Unsupported file format (MIME: "${file.mimetype}", extension: ".${ext || 'none'}"). Supported formats: JPEG, PNG, WebP, HEIC.`,
    };
  }

  // Verify actual binary header when buffer is present
  if (file.buffer && !hasValidImageMagicBytes(file.buffer)) {
    return {
      isValid: false,
      errorCode: 'INVALID_FILE_SIGNATURE',
      errorMessage:
        'File contents do not match a valid JPEG, PNG, WebP, or HEIC image.',
    };
  }

  return { isValid: true };
}

/**
 * Sanitizes nullable strings returned by LLM output (converts literal "null"/"undefined"/"" to null).
 */
export function sanitizeNullableString(val?: string | null): string | null {
  if (val === undefined || val === null) return null;
  const trimmed = val.trim();
  if (!trimmed || /^(null|undefined|none|n\/a)$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Raw entry schema extracted directly from Gemini JSON response.
 */
export const rawGeminiScheduleItemSchema = z.object({
  subjectCode: z.string().nullable().optional(),
  subjectName: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  days: z.array(z.string()).nullable().optional().default([]),
  rawDayString: z.string().nullable().optional(),
  startTime: z.string().nullable().optional(),
  endTime: z.string().nullable().optional(),
  room: z.string().nullable().optional(),
  section: z.string().nullable().optional(),
  instructor: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  notes: z.string().nullable().optional(),
});

export type RawGeminiScheduleItem = z.infer<typeof rawGeminiScheduleItemSchema>;

export const rawGeminiOcrOutputSchema = z.object({
  isSchedule: z.boolean(),
  confidence: z.number().min(0).max(1).default(0),
  semester: z.string().nullable().optional(),
  detectedFeatures: z.array(z.string()).nullable().optional().default([]),
  entries: z.array(rawGeminiScheduleItemSchema).nullable().optional().default([]),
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
  subjectName: string | null;
  section: string | null;
  date: string;
  time: string;
  room: string | null;
  instructor: string | null;
  notes: string | null;
  isBusy: boolean;
  dayOfWeek: number | null;
  dayKey: string | null;
  dayName: string | null;
  daysOfWeek: number[];
  startTime: string | null;
  endTime: string | null;
  startTime12h: string | null;
  endTime12h: string | null;
  startTime24: string | null;
  endTime24: string | null;
  confidence: number;
  isAmbiguous: boolean;
  validationErrors: string[];
}

export interface OcrConflictInfo {
  type: 'duplicate' | 'time_overlap';
  dayOfWeek: number;
  dayName: string;
  entryIds: [string, string];
  message: string;
}

/**
 * Parses university day tokens into canonical day-of-week integers (0=Sun, 1=Mon, ..., 6=Sat).
 * Special attention to CNU / Philippine university schedules:
 * "M Th" / "MTh" -> [1, 4]
 * "T F" / "TF" -> [2, 5]
 * "M W F" / "MWF" -> [1, 3, 5]
 * "TTh" -> [2, 4]
 * "Sat" -> [6]
 */
export function parseUniversityDays(dayString?: string | null): number[] {
  if (!dayString || typeof dayString !== 'string') return [];
  const clean = dayString.trim();
  if (!clean || /^(TBA|N\/A|NONE|UNKNOWN|NULL)$/i.test(clean)) return [];

  const daysFound = new Set<number>();

  // 1. Check whole day names / standard 3-letter abbreviations first
  const words = clean.split(/[\s,/-]+/).filter(Boolean);
  let matchedWordCount = 0;
  for (const word of words) {
    const dow = resolveDayOfWeek(word);
    if (dow !== null) {
      daysFound.add(dow);
      matchedWordCount += 1;
    }
  }

  if (matchedWordCount === words.length && daysFound.size > 0) {
    return Array.from(daysFound).sort((a, b) => a - b);
  }

  // 2. Parse each word as either a full day name or compact Philippine university day code (e.g. "MWF", "TTh", "MTh", "TF", "Sat")
  daysFound.clear();
  for (const word of words) {
    const dow = resolveDayOfWeek(word);
    if (dow !== null) {
      daysFound.add(dow);
      continue;
    }

    // Validate that the entire token consists solely of valid day codes (so words like "TBA" or "Room" don't match 'T' or 'M')
    if (/^(Th|Sa|Su|M|T|W|F|S)+$/i.test(word)) {
      const tokens = word.match(/Th|Sa|Su|M|T|W|F|S/gi) || [];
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
    }
  }

  return Array.from(daysFound).sort((a, b) => a - b);
}

/**
 * Normalizes and validates a single extracted raw item without inventing missing fields.
 */
export function normalizeRawScheduleItem(
  raw: RawGeminiScheduleItem,
  index: number
): NormalizedOcrEntry {
  const errors: string[] = [];
  let isAmbiguous = false;

  const courseCode = sanitizeNullableString(raw.subjectCode);
  const subjectName = sanitizeNullableString(raw.subjectName);
  const rawTitle = sanitizeNullableString(raw.title);
  const section = sanitizeNullableString(raw.section);
  const room = sanitizeNullableString(raw.room);
  const instructor = sanitizeNullableString(raw.instructor);
  const notes = sanitizeNullableString(raw.notes);

  const activityName = courseCode || rawTitle || subjectName || '';
  if (!activityName) {
    errors.push('Course code or activity title could not be extracted.');
    isAmbiguous = true;
  }

  // Day resolution
  const rawDayClean = sanitizeNullableString(raw.rawDayString);
  const daysArray = Array.isArray(raw.days)
    ? raw.days.map((d) => d.trim()).filter(Boolean)
    : [];
  const dayStr = rawDayClean || daysArray.join(' ');
  const parsedDays = parseUniversityDays(dayStr);
  const primaryDow = parsedDays.length > 0 ? parsedDays[0] : null;

  if (parsedDays.length === 0) {
    errors.push('Day of week could not be determined with confidence.');
    isAmbiguous = true;
  }

  // Time parsing
  const rawStart = sanitizeNullableString(raw.startTime);
  const rawEnd = sanitizeNullableString(raw.endTime);
  const startMin = rawStart ? parseTimeToMinutes(rawStart) : -1;
  const endMin = rawEnd ? parseTimeToMinutes(rawEnd) : -1;

  let startTime24: string | null = null;
  let endTime24: string | null = null;
  let startTime12h: string | null = null;
  let endTime12h: string | null = null;

  if (!rawStart || startMin < 0) {
    errors.push(
      rawStart
        ? `Invalid start time: "${rawStart}".`
        : 'Start time could not be extracted.'
    );
    isAmbiguous = true;
  } else {
    startTime24 = normalizeTimeToSql(rawStart);
    startTime12h = formatTime12h(startTime24);
  }

  if (!rawEnd || endMin < 0) {
    errors.push(
      rawEnd
        ? `Invalid end time: "${rawEnd}".`
        : 'End time could not be extracted.'
    );
    isAmbiguous = true;
  } else {
    endTime24 = normalizeTimeToSql(rawEnd);
    endTime12h = formatTime12h(endTime24);
  }

  if (startMin >= 0 && endMin >= 0 && endMin <= startMin) {
    errors.push('End time must be after start time.');
    isAmbiguous = true;
  }

  const confidence =
    typeof raw.confidence === 'number' && !isNaN(raw.confidence)
      ? raw.confidence
      : 0.5;
  if (confidence < 0.75) {
    isAmbiguous = true;
  }

  const timeFormatted =
    startTime12h && endTime12h
      ? `${startTime12h} - ${endTime12h}`
      : rawStart && rawEnd
        ? `${rawStart} - ${rawEnd}`
        : '';

  return {
    id: `ocr-${Date.now()}-${index + 1}`,
    activityName: activityName || 'Unknown Subject',
    courseCode,
    subjectName,
    section,
    date:
      dayStr ||
      (primaryDow !== null ? dayOfWeekToName(primaryDow) || '' : 'Unknown'),
    time: timeFormatted,
    room,
    instructor,
    notes,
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

/**
 * Detects duplicate and overlapping extracted entries across all resolved days and time ranges.
 * Mutates affected entries' validationErrors and isAmbiguous flags for user review.
 */
export function detectDuplicateAndConflictingEntries(
  entries: NormalizedOcrEntry[]
): OcrConflictInfo[] {
  const conflicts: OcrConflictInfo[] = [];

  for (let i = 0; i < entries.length; i++) {
    const a = entries[i];
    if (!a.startTime24 || !a.endTime24 || a.daysOfWeek.length === 0) continue;
    const aStart = parseTimeToMinutes(a.startTime24);
    const aEnd = parseTimeToMinutes(a.endTime24);
    if (aStart < 0 || aEnd <= aStart) continue;

    for (let j = i + 1; j < entries.length; j++) {
      const b = entries[j];
      if (!b.startTime24 || !b.endTime24 || b.daysOfWeek.length === 0) continue;
      const bStart = parseTimeToMinutes(b.startTime24);
      const bEnd = parseTimeToMinutes(b.endTime24);
      if (bStart < 0 || bEnd <= bStart) continue;

      const sharedDays = a.daysOfWeek.filter((d) => b.daysOfWeek.includes(d));
      if (sharedDays.length === 0) continue;

      const overlaps = aStart < bEnd && bStart < aEnd;
      if (!overlaps) continue;

      const sameTitle =
        a.activityName.toLowerCase().trim() ===
        b.activityName.toLowerCase().trim();
      const sameTimes = aStart === bStart && aEnd === bEnd;
      const isDuplicate = sameTitle && sameTimes;

      for (const day of sharedDays) {
        const dayName = dayOfWeekToName(day) || `Day ${day}`;
        const message = isDuplicate
          ? `Duplicate entry detected for "${a.activityName}" on ${dayName} (${a.time}).`
          : `Schedule time conflict on ${dayName}: "${a.activityName}" (${a.time}) overlaps with "${b.activityName}" (${b.time}).`;

        conflicts.push({
          type: isDuplicate ? 'duplicate' : 'time_overlap',
          dayOfWeek: day,
          dayName,
          entryIds: [a.id, b.id],
          message,
        });

        if (!a.validationErrors.includes(message)) {
          a.validationErrors.push(message);
        }
        if (!b.validationErrors.includes(message)) {
          b.validationErrors.push(message);
        }
        a.isAmbiguous = true;
        b.isAmbiguous = true;
      }
    }
  }

  return conflicts;
}
