import { Router } from 'express';
import { NotificationController } from '../controllers/notifications.controller';
import { requireAuth } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { validate } from '../middleware/validate';
import {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
  sendPingSchema,
} from '../schemas/notifications.schema';

const notificationsRouter = Router();

// All notification endpoints require user authentication
notificationsRouter.use(requireAuth);

/**
 * [BE-11] Notifications Service Endpoints
 *
 * GET   /api/notifications               - List user notifications (paginated, unread filter)
 * GET   /api/notifications/unread-count  - Get unread notification badge count
 * PATCH /api/notifications/:id/read      - Mark a single notification as read
 * PATCH /api/notifications/:id/unread    - Mark a single notification as unread
 * PATCH /api/notifications/read-all      - Mark all unread notifications as read
 */
notificationsRouter.get(
  '/',
  validate({ query: listNotificationsQuerySchema }),
  asyncHandler(NotificationController.listNotifications)
);

notificationsRouter.get(
  '/unread-count',
  asyncHandler(NotificationController.getUnreadCount)
);

notificationsRouter.patch(
  '/:id/read',
  validate({ params: notificationIdParamSchema }),
  asyncHandler(NotificationController.markAsRead)
);

notificationsRouter.patch(
  '/:id/unread',
  validate({ params: notificationIdParamSchema }),
  asyncHandler(NotificationController.markAsUnread)
);

notificationsRouter.patch(
  '/read-all',
  asyncHandler(NotificationController.markAllAsRead)
);

notificationsRouter.post(
  '/ping',
  validate({ body: sendPingSchema }),
  asyncHandler(NotificationController.sendPing)
);

export { notificationsRouter };
