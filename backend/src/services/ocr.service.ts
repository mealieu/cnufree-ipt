import crypto from 'crypto';
import { GoogleGenAI, Type, Schema } from '@google/genai';
import { env } from '../config/env';
import { supabaseAdmin, TypedSupabaseClient } from '../config/supabase';
import { AppError } from '../middleware/errorHandler';
import {
  NormalizedOcrEntry,
  normalizeRawScheduleItem,
  RawGeminiOcrOutput,
  rawGeminiOcrOutputSchema,
  validateImageFile,
} from '../schemas/ocr.schema';

export interface OcrImportResult {
  isSchedule: boolean;
  confidence: number;
  semester?: string | null;
  detectedFeatures: string[];
  rejectionReason?: string | null;
  entries: NormalizedOcrEntry[];
  summary: {
    totalDetected: number;
    validCount: number;
    ambiguousCount: number;
    hasErrors: boolean;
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
      description: 'Whether the image contains an academic timetable or class schedule',
    },
    confidence: {
      type: Type.NUMBER,
      description: 'Overall detection confidence from 0.0 to 1.0',
    },
    semester: {
      type: Type.STRING,
      description: 'Academic term or semester if identified (e.g. 1st Semester 2026-2027), or null',
    },
    detectedFeatures: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'List of detected table columns or headers (e.g. Course, Time, Room, Day)',
    },
    rejectionReason: {
      type: Type.STRING,
      description: 'If isSchedule is false, the reason why this image is not a valid timetable',
    },
    entries: {
      type: Type.ARRAY,
      description: 'List of detected class or schedule blocks',
      items: {
        type: Type.OBJECT,
        properties: {
          subjectCode: {
            type: Type.STRING,
            description: 'Course or subject code (e.g. CMSC 142, MATH 54, PE 3), or null',
          },
          subjectName: {
            type: Type.STRING,
            description: 'Full course title if visible, or null',
          },
          title: {
            type: Type.STRING,
            description: 'Activity or course display name (fallback to subject code)',
          },
          days: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Days of the week (e.g. ["M", "Th"] or ["Mon", "Wed", "Fri"])',
          },
          rawDayString: {
            type: Type.STRING,
            description: 'Exact day string as written on the timetable (e.g. "M Th", "T F", "Wed")',
          },
          startTime: {
            type: Type.STRING,
            description: 'Start time in 12h or 24h format (e.g. "8:00 AM" or "08:00")',
          },
          endTime: {
            type: Type.STRING,
            description: 'End time in 12h or 24h format (e.g. "9:30 AM" or "09:30")',
          },
          room: {
            type: Type.STRING,
            description: 'Classroom or laboratory code (e.g. AL211A, RH102, GYM), or null if not visible',
          },
          section: {
            type: Type.STRING,
            description: 'Section code if visible, or null',
          },
          instructor: {
            type: Type.STRING,
            description: 'Faculty or instructor name if visible, or null',
          },
          confidence: {
            type: Type.NUMBER,
            description: 'Confidence in extracting this specific entry (0.0 to 1.0)',
          },
          notes: {
            type: Type.STRING,
            description: 'Additional notes such as Lecture or Laboratory, or null',
          },
        },
        required: ['title', 'startTime', 'endTime'],
      },
    },
  },
  required: ['isSchedule', 'confidence', 'entries'],
};

export class OcrService {
  /**
   * Uploads the timetable image to a private Supabase Storage bucket under a user-scoped path.
   * Path convention: `${userId}/${timestamp}-${uuid}.${ext}`
   */
  static async uploadImageToStorage(
    _client: TypedSupabaseClient,
    userId: string,
    file: Express.Multer.File
  ): Promise<{ bucket: string; path: string } | null> {
    const bucket = env.SUPABASE_STORAGE_BUCKET_TIMETABLES;
    const extMatch = file.originalname.match(/\.([a-zA-Z0-9]+)$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
    const uniqueId = crypto.randomUUID();
    const filePath = `${userId}/${Date.now()}-${uniqueId}.${ext}`;

    try {
      // Use service-role client for private storage bucket upload
      const { error } = await supabaseAdmin.storage
        .from(bucket)
        .upload(filePath, file.buffer, {
          contentType: file.mimetype,
          upsert: false,
        });

      if (error) {
        // Log storage upload warning without breaking user OCR flow
        console.warn(
          `[OcrService] Supabase Storage upload warning (${bucket}): ${error.message}. ` +
            'Ensure the private bucket exists in Supabase Storage.'
        );
        return null;
      }

      return { bucket, path: filePath };
    } catch (err: unknown) {
      console.warn('[OcrService] Non-critical storage upload exception:', err);
      return null;
    }
  }

  /**
   * Processes the timetable image using the Google GenAI SDK (Gemini 2.5 Flash / 1.5 Flash).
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

    const systemPrompt =
      'You are an expert academic schedule extraction engine specialized in university timetables, ' +
      'study loads, and student enrollment schedules (e.g. Cebu Normal University / Philippine universities).\n' +
      'Extract every course or class block accurately into the requested JSON schema.\n' +
      'Strict rules:\n' +
      '1. NEVER invent, hallucinate, or guess missing information. If a room, course code, or time is not clearly visible, leave it null.\n' +
      '2. Pay close attention to standard university day abbreviations: "M" = Monday, "T" = Tuesday, "W" = Wednesday, "Th" = Thursday, "F" = Friday, "Sa" or "S" = Saturday, "Su" = Sunday. Combinations like "M Th", "T F", "M W F" represent recurring days.\n' +
      '3. Clearly identify start and end times in 12h (e.g. "8:00 AM", "1:30 PM") or 24h format.\n' +
      '4. If the image is not a timetable or class schedule (e.g. landscape photo, selfie, document of text only), set isSchedule: false, entries: [], and provide a clear rejectionReason.';

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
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
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          responseSchema: geminiOutputSchema,
          temperature: 0.1,
        },
      });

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
      } catch (parseError) {
        throw new AppError(
          502,
          'GEMINI_PARSE_ERROR',
          'Failed to parse structured JSON from Gemini response.',
          text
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
      if (message.toLowerCase().includes('timeout')) {
        throw new AppError(
          504,
          'GEMINI_TIMEOUT',
          'Timed out waiting for Gemini timetable OCR. Please try again.'
        );
      }
      throw new AppError(
        502,
        'GEMINI_API_ERROR',
        `Gemini API request failed: ${message}`
      );
    }
  }

  /**
   * Main import pipeline:
   * 1. Validates image file.
   * 2. Uploads to private Supabase Storage.
   * 3. Calls Gemini for structured OCR extraction.
   * 4. Normalizes and validates extracted items.
   *
   * IMPORTANT: The OCR API NEVER automatically persists schedules into the database.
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

    // 2. Storage upload (fire-and-preserve path)
    const storageInfo = await this.uploadImageToStorage(supabase, userId, file);

    // 3. Process image with Gemini
    const rawOcr = await this.processImageWithGemini(file.buffer, file.mimetype);

    if (!rawOcr.isSchedule) {
      return {
        isSchedule: false,
        confidence: rawOcr.confidence,
        semester: rawOcr.semester || null,
        detectedFeatures: rawOcr.detectedFeatures || [],
        rejectionReason:
          rawOcr.rejectionReason ||
          'The uploaded image does not appear to be a class schedule or timetable.',
        entries: [],
        summary: {
          totalDetected: 0,
          validCount: 0,
          ambiguousCount: 0,
          hasErrors: true,
        },
        storageInfo: storageInfo || undefined,
      };
    }

    // 4. Normalize and validate entries
    const normalizedEntries = rawOcr.entries.map((item, idx) =>
      normalizeRawScheduleItem(item, idx)
    );

    const validCount = normalizedEntries.filter(
      (e) => !e.isAmbiguous && e.validationErrors.length === 0
    ).length;
    const ambiguousCount = normalizedEntries.length - validCount;

    return {
      isSchedule: true,
      confidence: rawOcr.confidence,
      semester: rawOcr.semester || null,
      detectedFeatures: rawOcr.detectedFeatures,
      rejectionReason: null,
      entries: normalizedEntries,
      summary: {
        totalDetected: normalizedEntries.length,
        validCount,
        ambiguousCount,
        hasErrors: ambiguousCount > 0,
      },
      storageInfo: storageInfo || undefined,
    };
  }
}
