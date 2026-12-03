import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app';
import { TypedSupabaseClient } from '../config/supabase';
import { AppError } from '../middleware/errorHandler';
import {
  detectDuplicateAndConflictingEntries,
  hasValidImageMagicBytes,
  normalizeRawScheduleItem,
  parseUniversityDays,
  rawGeminiOcrOutputSchema,
  validateImageFile,
} from '../schemas/ocr.schema';
import { OcrService } from '../services/ocr.service';

// Valid minimal PNG header + padding (16 bytes)
const VALID_PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52,
]);

// Valid minimal JPEG header + padding (16 bytes)
const VALID_JPEG_BUFFER = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
  0x00, 0x00, 0x01,
]);

describe('[BE-10] OCR Schedule Import API - Unit & Schema Tests', () => {
  describe('File Validation & Magic Byte Enforcement', () => {
    it('should accept valid JPEG and PNG images with matching MIME, extension, and signature', () => {
      const validJpeg = {
        mimetype: 'image/jpeg',
        originalname: 'timetable.jpg',
        size: VALID_JPEG_BUFFER.length,
        buffer: VALID_JPEG_BUFFER,
      } as Express.Multer.File;

      const validPng = {
        mimetype: 'image/png',
        originalname: 'study-load.png',
        size: VALID_PNG_BUFFER.length,
        buffer: VALID_PNG_BUFFER,
      } as Express.Multer.File;

      assert.equal(validateImageFile(validJpeg).isValid, true);
      assert.equal(validateImageFile(validPng).isValid, true);
      assert.equal(hasValidImageMagicBytes(VALID_JPEG_BUFFER), true);
      assert.equal(hasValidImageMagicBytes(VALID_PNG_BUFFER), true);
    });

    it('should reject missing or empty files', () => {
      const missing = validateImageFile(undefined);
      assert.equal(missing.isValid, false);
      assert.equal(missing.errorCode, 'FILE_MISSING');

      const empty = validateImageFile({
        mimetype: 'image/png',
        originalname: 'empty.png',
        size: 0,
        buffer: Buffer.alloc(0),
      } as Express.Multer.File);
      assert.equal(empty.isValid, false);
      assert.equal(empty.errorCode, 'EMPTY_FILE');
    });

    it('should reject file exceeding 10 MB limit', () => {
      const tooLarge = {
        mimetype: 'image/png',
        originalname: 'large_schedule.png',
        size: 11 * 1024 * 1024,
        buffer: VALID_PNG_BUFFER,
      } as Express.Multer.File;

      const result = validateImageFile(tooLarge);
      assert.equal(result.isValid, false);
      assert.equal(result.errorCode, 'FILE_TOO_LARGE');
    });

    it('should reject mismatched MIME/extension and spoofed non-image payloads', () => {
      const pdf = {
        mimetype: 'application/pdf',
        originalname: 'schedule.pdf',
        size: 1024,
        buffer: Buffer.from('%PDF-1.7 sample document'),
      } as Express.Multer.File;
      assert.equal(validateImageFile(pdf).errorCode, 'INVALID_FILE_TYPE');

      // Spoofed extension with invalid MIME
      const spoofedMime = {
        mimetype: 'application/javascript',
        originalname: 'evil.jpg',
        size: 64,
        buffer: VALID_JPEG_BUFFER,
      } as Express.Multer.File;
      assert.equal(
        validateImageFile(spoofedMime).errorCode,
        'INVALID_FILE_TYPE'
      );

      // Spoofed valid MIME + extension but plain text body
      const spoofedBytes = {
        mimetype: 'image/jpeg',
        originalname: 'fake.jpg',
        size: 32,
        buffer: Buffer.from('not really a jpeg image payload!'),
      } as Express.Multer.File;
      assert.equal(
        validateImageFile(spoofedBytes).errorCode,
        'INVALID_FILE_SIGNATURE'
      );
    });
  });

  describe('University Day Parsing & Tokenization', () => {
    it('should parse standard CNU day abbreviations accurately', () => {
      assert.deepEqual(parseUniversityDays('M Th'), [1, 4]);
      assert.deepEqual(parseUniversityDays('MTh'), [1, 4]);
      assert.deepEqual(parseUniversityDays('T F'), [2, 5]);
      assert.deepEqual(parseUniversityDays('MWF'), [1, 3, 5]);
      assert.deepEqual(parseUniversityDays('M W F'), [1, 3, 5]);
      assert.deepEqual(parseUniversityDays('TTh'), [2, 4]);
      assert.deepEqual(parseUniversityDays('Wed'), [3]);
      assert.deepEqual(parseUniversityDays('Sat'), [6]);
      assert.deepEqual(parseUniversityDays('Sunday'), [0]);
    });

    it('should return empty array for unrecognized or empty day strings', () => {
      assert.deepEqual(parseUniversityDays(''), []);
      assert.deepEqual(parseUniversityDays(null), []);
      assert.deepEqual(parseUniversityDays('TBA'), []);
      assert.deepEqual(parseUniversityDays('Room 201'), []);
    });
  });

  describe('Gemini Output Schema Validation, Normalization & Conflict Detection', () => {
    it('should validate structured Gemini output schema', () => {
      const sampleGeminiOutput = {
        isSchedule: true,
        confidence: 0.95,
        semester: '1st Semester 2026-2027',
        detectedFeatures: ['Course Code', 'Days', 'Time', 'Room'],
        entries: [
          {
            subjectCode: 'CMSC 142',
            title: 'CMSC 142',
            days: ['M', 'Th'],
            rawDayString: 'M Th',
            startTime: '8:00 AM',
            endTime: '9:30 AM',
            room: 'AL211A',
            section: 'BSCS 2-A',
            confidence: 0.98,
          },
        ],
      };

      const parsed = rawGeminiOcrOutputSchema.parse(sampleGeminiOutput);
      assert.equal(parsed.isSchedule, true);
      assert.equal(parsed.entries?.length, 1);
    });

    it('normalizeRawScheduleItem should format entry and sanitize literal "null" strings', () => {
      const rawItem = {
        subjectCode: 'MATH 54',
        title: 'MATH 54',
        days: ['M', 'Th'],
        rawDayString: 'M Th',
        startTime: '10:00 AM',
        endTime: '11:30 AM',
        room: 'RH102',
        section: 'null',
        instructor: 'N/A',
        confidence: 0.95,
        notes: null,
      };

      const normalized = normalizeRawScheduleItem(rawItem, 0);
      assert.equal(normalized.activityName, 'MATH 54');
      assert.equal(normalized.date, 'M Th');
      assert.equal(normalized.time, '10:00 AM - 11:30 AM');
      assert.equal(normalized.room, 'RH102');
      assert.equal(normalized.section, null);
      assert.equal(normalized.instructor, null);
      assert.equal(normalized.isBusy, true);
      assert.equal(normalized.dayOfWeek, 1);
      assert.deepEqual(normalized.daysOfWeek, [1, 4]);
      assert.equal(normalized.isAmbiguous, false);
      assert.equal(normalized.validationErrors.length, 0);
    });

    it('normalizeRawScheduleItem should flag invalid or inverted times as ambiguous', () => {
      const invalidTime = normalizeRawScheduleItem(
        {
          subjectCode: 'HIST 1',
          title: 'HIST 1',
          days: ['T', 'F'],
          rawDayString: 'T F',
          startTime: 'invalid-time',
          endTime: '2:30 PM',
          room: 'AS305',
          confidence: 0.9,
        },
        0
      );
      assert.equal(invalidTime.isAmbiguous, true);
      assert.ok(invalidTime.validationErrors.length > 0);

      const inverted = normalizeRawScheduleItem(
        {
          subjectCode: 'ENG 10',
          title: 'ENG 10',
          days: ['T', 'F'],
          rawDayString: 'T F',
          startTime: '4:00 PM',
          endTime: '2:30 PM',
          room: 'AL304',
          confidence: 0.9,
        },
        1
      );
      assert.equal(inverted.isAmbiguous, true);
      assert.ok(
        inverted.validationErrors.some((err) =>
          err.includes('End time must be after start time')
        )
      );
    });

    it('detectDuplicateAndConflictingEntries should flag exact duplicates and overlapping classes', () => {
      const e1 = normalizeRawScheduleItem(
        {
          subjectCode: 'CMSC 142',
          title: 'CMSC 142',
          days: ['M', 'Th'],
          rawDayString: 'M Th',
          startTime: '8:00 AM',
          endTime: '9:30 AM',
          room: 'AL211A',
          confidence: 0.98,
        },
        0
      );
      const e2 = normalizeRawScheduleItem(
        {
          subjectCode: 'CMSC 142',
          title: 'CMSC 142',
          days: ['M'],
          rawDayString: 'M',
          startTime: '8:00 AM',
          endTime: '9:30 AM',
          room: 'AL211A',
          confidence: 0.98,
        },
        1
      );
      const e3 = normalizeRawScheduleItem(
        {
          subjectCode: 'MATH 54',
          title: 'MATH 54',
          days: ['Th'],
          rawDayString: 'Th',
          startTime: '9:00 AM',
          endTime: '10:30 AM',
          room: 'RH102',
          confidence: 0.95,
        },
        2
      );

      const conflicts = detectDuplicateAndConflictingEntries([e1, e2, e3]);
      assert.equal(
        conflicts.filter((c) => c.type === 'duplicate').length,
        1
      );
      assert.equal(
        conflicts.filter((c) => c.type === 'time_overlap').length,
        1
      );
      assert.equal(e1.isAmbiguous, true);
      assert.equal(e2.isAmbiguous, true);
      assert.equal(e3.isAmbiguous, true);
    });
  });

  describe('OcrService Pipeline Behavior (Storage Failure, Cleanup, Non-Persistence)', () => {
    const validFile = {
      mimetype: 'image/png',
      originalname: 'timetable.png',
      size: VALID_PNG_BUFFER.length,
      buffer: VALID_PNG_BUFFER,
    } as Express.Multer.File;

    it('should fail explicitly with 502 STORAGE_UPLOAD_FAILED when Supabase Storage fails (no silent success)', async () => {
      const failingStorageClient = {
        storage: {
          from: () => ({
            upload: async () => ({
              data: null,
              error: { message: 'Bucket not found' },
            }),
          }),
        },
      } as unknown as TypedSupabaseClient;

      await assert.rejects(
        () =>
          OcrService.importScheduleImage(
            failingStorageClient,
            'user-123',
            validFile
          ),
        (err: unknown) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.statusCode, 502);
          assert.equal(err.code, 'STORAGE_UPLOAD_FAILED');
          return true;
        }
      );
    });

    it('should upload to user-scoped path, return review data, and NEVER write to schedules table', async () => {
      let uploadedPath = '';
      let schedulesTableTouched = false;

      const stubClient = {
        from: (table: string) => {
          if (table === 'schedules') schedulesTableTouched = true;
          throw new Error(`Unexpected DB write to table ${table}`);
        },
        storage: {
          from: () => ({
            upload: async (path: string) => {
              uploadedPath = path;
              return { data: { path }, error: null };
            },
            remove: async () => ({ data: [], error: null }),
          }),
        },
      } as unknown as TypedSupabaseClient;

      const origProcess = OcrService.processImageWithGemini;
      OcrService.processImageWithGemini = async () => ({
        isSchedule: true,
        confidence: 0.96,
        semester: '1st Semester',
        detectedFeatures: ['Course', 'Day', 'Time', 'Room'],
        entries: [
          {
            subjectCode: 'CMSC 142',
            title: 'CMSC 142',
            days: ['M', 'Th'],
            rawDayString: 'M Th',
            startTime: '8:00 AM',
            endTime: '9:30 AM',
            room: 'AL211A',
            confidence: 0.97,
          },
        ],
        rejectionReason: null,
      });

      try {
        const result = await OcrService.importScheduleImage(
          stubClient,
          'user-abc',
          validFile
        );
        assert.equal(result.isSchedule, true);
        assert.equal(result.entries.length, 1);
        assert.equal(result.entries[0].activityName, 'CMSC 142');
        assert.ok(uploadedPath.startsWith('user-abc/'));
        assert.equal(result.storageInfo?.path, uploadedPath);
        assert.equal(
          schedulesTableTouched,
          false,
          'OCR import must never automatically write to schedules table'
        );
      } finally {
        OcrService.processImageWithGemini = origProcess;
      }
    });

    it('should clean up temporary Storage upload when Gemini API fails', async () => {
      let removedPaths: string[] = [];

      const stubClient = {
        storage: {
          from: () => ({
            upload: async (path: string) => ({ data: { path }, error: null }),
            remove: async (paths: string[]) => {
              removedPaths = paths;
              return { data: [], error: null };
            },
          }),
        },
      } as unknown as TypedSupabaseClient;

      const origProcess = OcrService.processImageWithGemini;
      OcrService.processImageWithGemini = async () => {
        throw new AppError(504, 'GEMINI_TIMEOUT', 'Timed out');
      };

      try {
        await assert.rejects(
          () => OcrService.importScheduleImage(stubClient, 'user-abc', validFile),
          (err: unknown) => {
            assert.ok(err instanceof AppError);
            assert.equal(err.statusCode, 504);
            assert.equal(err.code, 'GEMINI_TIMEOUT');
            return true;
          }
        );
        assert.equal(removedPaths.length, 1);
        assert.ok(removedPaths[0].startsWith('user-abc/'));
      } finally {
        OcrService.processImageWithGemini = origProcess;
      }
    });
  });
});

describe('[BE-10] HTTP Integration - Endpoint & Route Protection Tests', () => {
  let server: ReturnType<typeof createServer>;
  let baseUrl: string;

  before(async () => {
    const app = createApp();
    server = createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 4000;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  it('POST /api/ocr/import should return 401 UNAUTHORIZED without Bearer token', async () => {
    const res = await fetch(`${baseUrl}/api/ocr/import`, {
      method: 'POST',
    });
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });
});
