import { Router } from 'express';
import { SharedLinksController } from '../controllers/sharedLinks.controller';
import { requireAuth, optionalAuth } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { validate } from '../middleware/validate';
import {
  createSharedLinkSchema,
  sharedLinkIdParamSchema,
  sharedTokenParamSchema,
} from '../schemas/sharedLinks.schema';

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
  optionalAuth,
  validate({ params: sharedTokenParamSchema }),
  asyncHandler(SharedLinksController.getSharedScheduleByToken)
);

export { shareLinksRouter, publicSharedRouter };
