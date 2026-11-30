import { Request, Response } from 'express';
import { AppError } from '../middleware/errorHandler';
import { OcrService } from '../services/ocr.service';

export class OcrController {
  /**
   * POST /api/ocr/import
   * Accepts a timetable image from an authenticated user, uploads it to Supabase Storage,
   * runs Gemini timetable OCR, and returns normalized entries for user review.
   *
   * Note: Schedules are NOT saved to the database here.
   */
  static async importTimetable(req: Request, res: Response): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const file = req.file;
    if (!file) {
      throw new AppError(
        400,
        'FILE_MISSING',
        'Please upload a timetable image in the "image" multipart form field.'
      );
    }

    const result = await OcrService.importScheduleImage(client, userId, file);

    res.status(200).json({
      success: true,
      message: result.isSchedule
        ? 'Timetable image processed successfully. Please review extracted entries before confirming.'
        : 'The uploaded image could not be verified as a valid class schedule.',
      data: result,
    });
  }
}
