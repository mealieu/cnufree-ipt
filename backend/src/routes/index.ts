import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { profileRouter } from './profile';
import { schedulesRouter } from './schedules';
import { friendsRouter } from './friends';
import { groupsRouter } from './groups';
import { availabilityRouter } from './availability';
import { ocrRouter } from './ocr';
import { notificationsRouter } from './notifications';
import { shareLinksRouter, publicSharedRouter } from './sharedLinks';

const apiRouter = Router();

/**
 * [BE-01] Health check endpoint
 * GET /api/health
 */
apiRouter.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

/**
 * [BE-03] Protected JWT verification endpoint
 * GET /api/auth/me
 */
apiRouter.get(
  '/auth/me',
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    res.status(200).json({
      success: true,
      data: {
        auth: {
          userId: req.auth?.userId,
          email: req.auth?.email,
          role: req.auth?.role,
        },
      },
    });
  })
);

// ----------------------------------------------------------------------------
// Feature Router Mount Points for Upcoming Backend Tickets ([BE-04]–[BE-12])
// ----------------------------------------------------------------------------
// [BE-04] User Profile & Settings APIs
apiRouter.use('/profile', profileRouter);
// [BE-05] Personal Schedule CRUD APIs
apiRouter.use('/schedules', schedulesRouter);
// [BE-06] Friend Discovery & Connection APIs
apiRouter.use('/friends', friendsRouter);
// [BE-07] Friend Group management APIs
apiRouter.use('/groups', groupsRouter);
// [BE-08] & [BE-09] Availability, Overlap Engine & Schedule Permissions APIs
apiRouter.use('/availability', availabilityRouter);
// [BE-10] OCR Schedule Import API
apiRouter.use('/ocr', ocrRouter);
// [BE-11] Notifications Service APIs
apiRouter.use('/notifications', notificationsRouter);
// [BE-12] Shareable Link APIs (User Management & Public Access)
apiRouter.use('/share-links', shareLinksRouter);
apiRouter.use('/shared', publicSharedRouter);

export { apiRouter };
