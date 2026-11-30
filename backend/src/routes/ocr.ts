import { Router, Request, Response, NextFunction } from 'express';
import multer, { MulterError } from 'multer';
import { OcrController } from '../controllers/ocr.controller';
import { requireAuth } from '../middleware/auth';
import { asyncHandler, AppError } from '../middleware/errorHandler';
import { MAX_IMAGE_FILE_SIZE_BYTES } from '../schemas/ocr.schema';

const ocrRouter = Router();

// Configure in-memory upload storage
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_FILE_SIZE_BYTES,
    files: 1,
  },
});

/**
 * Middleware handling Multer errors and converting them into AppError format.
 */
function handleMulterUpload(req: Request, res: Response, next: NextFunction): void {
  upload.single('image')(req, res, (err: unknown) => {
    if (err) {
      if (err instanceof MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(
            new AppError(
              400,
              'FILE_TOO_LARGE',
              `File size exceeds the limit of ${MAX_IMAGE_FILE_SIZE_BYTES / (1024 * 1024)} MB.`
            )
          );
        }
        return next(new AppError(400, 'UPLOAD_ERROR', err.message));
      }
      return next(err);
    }
    next();
  });
}

/**
 * [BE-10] OCR Schedule Import API
 * POST /api/ocr/import
 * Requires Bearer JWT authentication and multipart/form-data with "image" field.
 */
ocrRouter.post(
  '/import',
  requireAuth,
  handleMulterUpload,
  asyncHandler(OcrController.importTimetable)
);

export { ocrRouter };
