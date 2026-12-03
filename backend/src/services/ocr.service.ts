import crypto from 'crypto';
import { GoogleGenAI, Type, Schema } from '@google/genai';
import { env } from '../config/env';
import { TypedSupabaseClient } from '../config/supabase';
import { AppError } from '../middleware/errorHandler';
import {
  detectDuplicateAndConflictingEntries,
  NormalizedOcrEntry,
  normalizeRawScheduleItem,
  OcrConflictInfo,
  RawGeminiOcrOutput,
  rawGeminiOcrOutputSchema,
  sanitizeNullableString,
  validateImageFile,
} from '../schemas/ocr.schema';

export interface OcrImportResult {
  isSchedule: boolean;
  confidence: number;
  semester: string | null;
  detectedFeatures: string[];
  rejectionReason: string | null;
  entries: NormalizedOcrEntry[];
  summary: {
    totalDetected: number;
    validCount: number;
    ambiguousCount: number;
    duplicateCount: number;
    conflictCount: number;
    hasErrors: boolean;
    conflicts: OcrConflictInfo[];
  };
  storageInfo?: {
    bucket: string;
    path: string;
  };
}

const geminiOutputSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    isSchedule: {
      type: Type.BOOLEAN,
      description:
        'Whether the image contains an academic timetable or class schedule',
    },
    confidence: {
      type: Type.NUMBER,
      description: 'Overall detection confidence from 0.0 to 1.0',
    },
    semester: {
      type: Type.STRING,
      nullable: true,
      description:
        'Academic term or semester if clearly visible (e.g. 1st Semester 2026-2027), or null if not visible',
    },
    detectedFeatures: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'List of detected table columns or headers (e.g. Course, Time, Room, Day)',
    },
    rejectionReason: {
      type: Type.STRING,
      nullable: true,
      description:
        'If isSchedule is false, the reason why this image is not a valid timetable; otherwise null',
    },
    entries: {
      type: Type.ARRAY,
      description: 'List of detected class or schedule blocks',
      items: {
        type: Type.OBJECT,
        properties: {
          subjectCode: {
            type: Type.STRING,
            nullable: true,
            description:
              'Course or subject code (e.g. CMSC 142, MATH 54, PE 3), or null if not visible',
          },
          subjectName: {
            type: Type.STRING,
            nullable: true,
            description: 'Full course title if visible, or null',
          },
          title: {
            type: Type.STRING,
            nullable: true,
            description:
              'Activity or course display name (fallback to subject code), or null if unreadable',
          },
          days: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              'Days of the week (e.g. ["M", "Th"] or ["Mon", "Wed", "Fri"])',
          },
          rawDayString: {
            type: Type.STRING,
            nullable: true,
            description:
              'Exact day string as written on the timetable (e.g. "M Th", "T F", "Wed"), or null if missing',
          },
          startTime: {
            type: Type.STRING,
            nullable: true,
            description:
              'Start time in 12h or 24h format (e.g. "8:00 AM" or "08:00"), or null if unreadable',
          },
          endTime: {
            type: Type.STRING,
            nullable: true,
            description:
              'End time in 12h or 24h format (e.g. "9:30 AM" or "09:30"), or null if unreadable',
          },
          room: {
            type: Type.STRING,
            nullable: true,
            description:
              'Classroom or laboratory code (e.g. AL211A, RH102, GYM), or null if not visible',
          },
          section: {
            type: Type.STRING,
            nullable: true,
            description: 'Section code if visible, or null',
          },
          instructor: {
            type: Type.STRING,
            nullable: true,
            description: 'Faculty or instructor name if visible, or null',
          },
          confidence: {
            type: Type.NUMBER,
            description:
              'Confidence in extracting this specific entry (0.0 to 1.0)',
          },
          notes: {
            type: Type.STRING,
            nullable: true,
            description:
              'Additional notes such as Lecture or Laboratory, or null',
          },
        },
        required: ['days', 'confidence'],
      },
    },
  },
  required: ['isSchedule', 'confidence', 'entries'],
};

const SYSTEM_PROMPT =
  'You are an expert academic schedule extraction engine specialized in university timetables, ' +
  'study loads, and student enrollment schedules (e.g. Cebu Normal University / Philippine universities).\n' +
  'Extract every course or class block accurately into the requested JSON schema.\n' +
  'Strict rules:\n' +
  '1. NEVER invent, hallucinate, or guess missing information. If a room, course code, day, or time is not clearly visible, set it to null and lower the entry confidence below 0.7.\n' +
  '2. Pay close attention to standard university day abbreviations: "M" = Monday, "T" = Tuesday, "W" = Wednesday, "Th" = Thursday, "F" = Friday, "Sa" or "S" = Saturday, "Su" = Sunday. Combinations like "M Th", "T F", "M W F" represent recurring days.\n' +
  '3. Clearly identify start and end times in 12h (e.g. "8:00 AM", "1:30 PM") or 24h format.\n' +
  '4. If the image is not a timetable or class schedule (e.g. landscape photo, selfie, unrelated document), set isSchedule: false, entries: [], and provide a clear rejectionReason.';

export class OcrService {
  /**
   * Uploads the timetable image to a private Supabase Storage bucket under a user-scoped path.
   * Uses the authenticated user's Supabase client so Storage RLS policies are enforced.
   * Path convention: `${userId}/${timestamp}-${uuid}.${ext}`
   *
   * Throws AppError(502, 'STORAGE_UPLOAD_FAILED') if upload fails — never silently succeeds.
   */
  static async uploadImageToStorage(
    client: TypedSupabaseClient,
    userId: string,
    file: Express.Multer.File
  ): Promise<{ bucket: string; path: string }> {
    const bucket = env.SUPABASE_STORAGE_BUCKET_TIMETABLES;
    const extMatch = (file.originalname || '').match(/\.([a-zA-Z0-9]+)$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
    const uniqueId = crypto.randomUUID();
    const filePath = `${userId}/${Date.now()}-${uniqueId}.${ext}`;

    const { error } = await client.storage
      .from(bucket)
      .upload(filePath, file.buffer, {
        contentType: file.mimetype,
        upsert: false,
      });

    if (error) {
      throw new AppError(
        502,
        'STORAGE_UPLOAD_FAILED',
        `Failed to upload timetable image to private Supabase Storage bucket "${bucket}": ${error.message}`
      );
    }

    return { bucket, path: filePath };
  }

  /**
   * Cleans up a temporary uploaded timetable image from private Supabase Storage
   * (e.g., when OCR fails or the uploaded image is rejected as not a schedule).
   */
  static async deleteStoredImage(
    client: TypedSupabaseClient,
    bucket: string,
    filePath: string
  ): Promise<void> {
    try {
      const { error } = await client.storage.from(bucket).remove([filePath]);
      if (error) {
        console.warn(
          `[OcrService] Temporary storage cleanup failed for ${bucket}/${filePath}: ${error.message}`
        );
      }
    } catch (err: unknown) {
      console.warn(
        `[OcrService] Unexpected storage cleanup error for ${bucket}/${filePath}:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  /**
   * Processes the timetable image using the official Google GenAI SDK with structured JSON output
   * and an enforced server-side timeout.
   */
  static async processImageWithGemini(
    imageBuffer: Buffer,
    mimeType: string
  ): Promise<RawGeminiOcrOutput> {
    if (!env.GEMINI_API_KEY) {
      throw new AppError(
        503,
        'GEMINI_NOT_CONFIGURED',
        'Gemini API key is not configured on the server. Set GEMINI_API_KEY in backend/.env.'
      );
    }

    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    const timeoutMs = env.GEMINI_TIMEOUT_MS;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      const apiPromise = ai.models.generateContent({
        model: env.GEMINI_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: 'Extract the schedule data from this university timetable image into structured JSON format.',
              },
              {
                inlineData: {
                  data: imageBuffer.toString('base64'),
                  mimeType,
                },
              },
            ],
          },
        ],
        config: {
          systemInstruction: SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: geminiOutputSchema,
          temperature: 0.1,
        },
      });

      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(
            new AppError(
              504,
              'GEMINI_TIMEOUT',
              `Timed out after ${timeoutMs}ms waiting for Gemini timetable OCR. Please try again.`
            )
          );
        }, timeoutMs);
      });

      const response = await Promise.race([apiPromise, timeoutPromise]);

      const text = response.text?.trim();
      if (!text) {
        throw new AppError(
          502,
          'GEMINI_EMPTY_RESPONSE',
          'Gemini API returned an empty response. Please try with a clearer photo.'
        );
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new AppError(
          502,
          'GEMINI_PARSE_ERROR',
          'Failed to parse structured JSON from Gemini response.'
        );
      }

      const validated = rawGeminiOcrOutputSchema.safeParse(parsed);
      if (!validated.success) {
        throw new AppError(
          502,
          'GEMINI_SCHEMA_ERROR',
          'Gemini output did not conform to the expected timetable schema.',
          validated.error.issues
        );
      }

      return validated.data;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const message = err instanceof Error ? err.message : String(err);
      const lower = message.toLowerCase();

      if (lower.includes('timeout') || lower.includes('deadline')) {
        throw new AppError(
          504,
          'GEMINI_TIMEOUT',
          'Timed out waiting for Gemini timetable OCR. Please try again.'
        );
      }
      if (lower.includes('429') || lower.includes('quota') || lower.includes('rate')) {
        throw new AppError(
          503,
          'GEMINI_RATE_LIMITED',
          'Gemini OCR service is temporarily rate-limited. Please try again shortly.'
        );
      }
      throw new AppError(
        502,
        'GEMINI_API_ERROR',
        'Gemini API request failed while processing the timetable image.'
      );
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
    }
  }

  /**
   * Main import pipeline:
   * 1. Validates image file (MIME type, extension, size, magic bytes).
   * 2. Uploads to private user-scoped Supabase Storage (fails request if upload fails).
   * 3. Calls Gemini API for structured OCR extraction (cleans up Storage file on failure).
   * 4. Normalizes, validates, and checks duplicates/time conflicts.
   *
   * IMPORTANT: The OCR API NEVER automatically persists schedules into `public.schedules`.
   * It returns normalized data for user review and confirmation via [BE-05] CRUD APIs.
   */
  static async importScheduleImage(
    supabase: TypedSupabaseClient,
    userId: string,
    file?: Express.Multer.File
  ): Promise<OcrImportResult> {
    // 1. File validation
    const validation = validateImageFile(file);
    if (!validation.isValid || !file) {
      throw new AppError(
        400,
        validation.errorCode || 'INVALID_FILE',
        validation.errorMessage || 'Invalid image file.'
      );
    }

    // 2. Upload to private Supabase Storage (throws 502 on failure)
    const storageInfo = await this.uploadImageToStorage(supabase, userId, file);

    // 3. Process image with Gemini (clean up temporary upload if Gemini fails)
    let rawOcr: RawGeminiOcrOutput;
    try {
      rawOcr = await this.processImageWithGemini(file.buffer, file.mimetype);
    } catch (err) {
      await this.deleteStoredImage(supabase, storageInfo.bucket, storageInfo.path);
      throw err;
    }

    if (!rawOcr.isSchedule) {
      // Remove non-schedule upload from private storage to avoid accumulating rejected files
      await this.deleteStoredImage(supabase, storageInfo.bucket, storageInfo.path);

      return {
        isSchedule: false,
        confidence: rawOcr.confidence,
        semester: sanitizeNullableString(rawOcr.semester),
        detectedFeatures: rawOcr.detectedFeatures || [],
        rejectionReason:
          sanitizeNullableString(rawOcr.rejectionReason) ||
          'The uploaded image does not appear to be a class schedule or timetable.',
        entries: [],
        summary: {
          totalDetected: 0,
          validCount: 0,
          ambiguousCount: 0,
          duplicateCount: 0,
          conflictCount: 0,
          hasErrors: true,
          conflicts: [],
        },
      };
    }

    // 4. Normalize, validate, and check duplicates/conflicts
    const rawEntries = rawOcr.entries || [];
    const normalizedEntries = rawEntries.map((item, idx) =>
      normalizeRawScheduleItem(item, idx)
    );
    const conflicts = detectDuplicateAndConflictingEntries(normalizedEntries);

    const duplicateCount = conflicts.filter((c) => c.type === 'duplicate').length;
    const conflictCount = conflicts.filter((c) => c.type === 'time_overlap').length;
    const validCount = normalizedEntries.filter(
      (e) => !e.isAmbiguous && e.validationErrors.length === 0
    ).length;
    const ambiguousCount = normalizedEntries.length - validCount;

    return {
      isSchedule: true,
      confidence: rawOcr.confidence,
      semester: sanitizeNullableString(rawOcr.semester),
      detectedFeatures: rawOcr.detectedFeatures || [],
      rejectionReason: null,
      entries: normalizedEntries,
      summary: {
        totalDetected: normalizedEntries.length,
        validCount,
        ambiguousCount,
        duplicateCount,
        conflictCount,
        hasErrors: ambiguousCount > 0 || conflicts.length > 0,
        conflicts,
      },
      storageInfo,
    };
  }
}
