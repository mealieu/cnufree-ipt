import { Router } from 'express';
import { SharedLinksController } from '../controllers/sharedLinks.controller';
import { requireAuth, optionalAuth } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { createRateLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import {
  createSharedLinkSchema,
  sharedLinkIdParamSchema,
  sharedTokenParamSchema,
} from '../schemas/sharedLinks.schema';

// Rate limiters to prevent link-creation abuse and token brute-forcing
export const createLinkRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 20,
  keyPrefix: 'share-link-create',
  message:
    'Too many shareable links created recently. Please wait before creating another link.',
});

export const publicTokenRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000, // 5 minutes
  maxRequests: 60,
  keyPrefix: 'share-token-lookup',
  message:
    'Too many shared schedule lookups. Please wait a few minutes and try again.',
});

const shareLinksRouter = Router();

// User management endpoints for share links (requires authentication)
shareLinksRouter.use(requireAuth);

/**
 * [BE-12] Shareable Link APIs - Management Endpoints
 *
 * POST   /api/share-links            - Create a new shareable schedule link
 * GET    /api/share-links            - List user's active/created links
 * GET    /api/share-links/:id        - Get specific link details
 * PATCH  /api/share-links/:id/revoke - Revoke/disable a link
 * DELETE /api/share-links/:id        - Delete a link
 */
shareLinksRouter.post(
  '/',
  createLinkRateLimiter,
  validate({ body: createSharedLinkSchema }),
  asyncHandler(SharedLinksController.createSharedLink)
);

shareLinksRouter.get(
  '/',
  asyncHandler(SharedLinksController.listSharedLinks)
);

shareLinksRouter.get(
  '/:id',
  validate({ params: sharedLinkIdParamSchema }),
  asyncHandler(SharedLinksController.getSharedLinkById)
);

shareLinksRouter.patch(
  '/:id/revoke',
  validate({ params: sharedLinkIdParamSchema }),
  asyncHandler(SharedLinksController.revokeSharedLink)
);

shareLinksRouter.delete(
  '/:id',
  validate({ params: sharedLinkIdParamSchema }),
  asyncHandler(SharedLinksController.deleteSharedLink)
);

// Public / tokenized schedule viewing router
const publicSharedRouter = Router();

/**
 * [BE-12] Public Schedule Access Endpoint
 * GET /api/shared/:token
 * Accesses a schedule via shareable token (supports optionalAuth for block checks).
 */
publicSharedRouter.get(
  '/:token',
  publicTokenRateLimiter,
  optionalAuth,
  validate({ params: sharedTokenParamSchema }),
  asyncHandler(SharedLinksController.getSharedScheduleByToken)
);

export { shareLinksRouter, publicSharedRouter };
