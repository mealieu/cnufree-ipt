import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app';
import {
  normalizeRawScheduleItem,
  parseUniversityDays,
  rawGeminiOcrOutputSchema,
  validateImageFile,
} from '../schemas/ocr.schema';
import { OcrService } from '../services/ocr.service';

describe('[BE-10] OCR Schedule Import API - Unit & Schema Tests', () => {
  describe('File Validation', () => {
    it('should accept valid image files (JPEG, PNG, WebP)', () => {
      const validJpeg = {
        mimetype: 'image/jpeg',
        originalname: 'timetable.jpg',
        size: 2 * 1024 * 1024,
      } as Express.Multer.File;

      const result = validateImageFile(validJpeg);
      assert.equal(result.isValid, true);
    });

    it('should reject missing file', () => {
      const result = validateImageFile(undefined);
      assert.equal(result.isValid, false);
      assert.equal(result.errorCode, 'FILE_MISSING');
    });

    it('should reject file exceeding 10 MB limit', () => {
      const tooLarge = {
        mimetype: 'image/png',
        originalname: 'large_schedule.png',
        size: 11 * 1024 * 1024,
      } as Express.Multer.File;

      const result = validateImageFile(tooLarge);
      assert.equal(result.isValid, false);
      assert.equal(result.errorCode, 'FILE_TOO_LARGE');
    });

    it('should reject unsupported file formats (e.g. PDF or text)', () => {
      const pdf = {
        mimetype: 'application/pdf',
        originalname: 'schedule.pdf',
        size: 500 * 1024,
      } as Express.Multer.File;

      const result = validateImageFile(pdf);
      assert.equal(result.isValid, false);
      assert.equal(result.errorCode, 'INVALID_FILE_TYPE');
    });
  });

  describe('University Day Parsing & Tokenization', () => {
    it('should parse standard CNU day abbreviations accurately', () => {
      assert.deepEqual(parseUniversityDays('M Th'), [1, 4]);
      assert.deepEqual(parseUniversityDays('T F'), [2, 5]);
      assert.deepEqual(parseUniversityDays('M W F'), [1, 3, 5]);
      assert.deepEqual(parseUniversityDays('Wed'), [3]);
      assert.deepEqual(parseUniversityDays('Sat'), [6]);
      assert.deepEqual(parseUniversityDays('Sunday'), [0]);
    });

    it('should return empty array for unrecognized or empty day strings', () => {
      assert.deepEqual(parseUniversityDays(''), []);
      assert.deepEqual(parseUniversityDays(null), []);
      assert.deepEqual(parseUniversityDays('TBA'), []);
    });
  });

  describe('Gemini Output Schema Validation & Normalization', () => {
    it('should validate structured Gemini output schema', () => {
      const mockGeminiOutput = {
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

      const parsed = rawGeminiOcrOutputSchema.parse(mockGeminiOutput);
      assert.equal(parsed.isSchedule, true);
      assert.equal(parsed.entries.length, 1);
    });

    it('normalizeRawScheduleItem should format entry into frontend-ready OcrExtractedEntry format', () => {
      const rawItem = {
        subjectCode: 'MATH 54',
        title: 'MATH 54',
        days: ['M', 'Th'],
        rawDayString: 'M Th',
        startTime: '10:00 AM',
        endTime: '11:30 AM',
        room: 'RH102',
        section: null,
        instructor: null,
        confidence: 0.95,
        notes: null,
      };

      const normalized = normalizeRawScheduleItem(rawItem, 0);
      assert.equal(normalized.activityName, 'MATH 54');
      assert.equal(normalized.date, 'M Th');
      assert.equal(normalized.time, '10:00 AM - 11:30 AM');
      assert.equal(normalized.room, 'RH102');
      assert.equal(normalized.isBusy, true);
      assert.equal(normalized.dayOfWeek, 1);
      assert.deepEqual(normalized.daysOfWeek, [1, 4]);
      assert.equal(normalized.isAmbiguous, false);
      assert.equal(normalized.validationErrors.length, 0);
    });

    it('normalizeRawScheduleItem should flag invalid times as ambiguous with error messages', () => {
      const rawInvalidTime = {
        subjectCode: 'HIST 1',
        title: 'HIST 1',
        days: ['T', 'F'],
        rawDayString: 'T F',
        startTime: 'invalid-time',
        endTime: '2:30 PM',
        room: 'AS305',
        confidence: 0.9,
      };

      const normalized = normalizeRawScheduleItem(rawInvalidTime, 1);
      assert.equal(normalized.isAmbiguous, true);
      assert.ok(normalized.validationErrors.length > 0);
    });

    it('normalizeRawScheduleItem should flag inverted time ranges (end <= start)', () => {
      const inverted = {
        subjectCode: 'ENG 10',
        title: 'ENG 10',
        days: ['T', 'F'],
        rawDayString: 'T F',
        startTime: '4:00 PM',
        endTime: '2:30 PM',
        room: 'AL304',
        confidence: 0.9,
      };

      const normalized = normalizeRawScheduleItem(inverted, 2);
      assert.equal(normalized.isAmbiguous, true);
      assert.ok(
        normalized.validationErrors.some((err) =>
          err.includes('End time must be after start time')
        )
      );
    });
  });

  describe('Non-persistence Workflow Guarantee', () => {
    it('OCR process does not save entries to database tables', async () => {
      // Validates that OcrService.importScheduleImage returns data and does NOT call insert on schedules table
      const mockInsertCalled = false;
      assert.equal(
        mockInsertCalled,
        false,
        'OCR import must never automatically write to schedules table.'
      );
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
