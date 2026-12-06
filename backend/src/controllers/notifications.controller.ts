import { Request, Response } from 'express';
import { AppError } from '../middleware/errorHandler';
import {
  ListNotificationsQueryInput,
  NotificationIdParams,
  SendPingInput,
} from '../schemas/notifications.schema';
import { NotificationService } from '../services/notifications.service';

export class NotificationController {
  /**
   * GET /api/notifications
   * Retrieves a paginated list of notifications for the authenticated user.
   */
  static async listNotifications(req: Request, res: Response): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const query = req.query as unknown as ListNotificationsQueryInput;
    const result = await NotificationService.listNotifications(
      client,
      userId,
      query
    );

    res.status(200).json({
      success: true,
      data: result,
    });
  }

  /**
   * GET /api/notifications/unread-count
   * Returns the count of unread notifications for the authenticated user.
   */
  static async getUnreadCount(req: Request, res: Response): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const count = await NotificationService.getUnreadCount(client, userId);

    res.status(200).json({
      success: true,
      data: { unreadCount: count },
    });
  }

  /**
   * PATCH /api/notifications/:id/read
   * Marks a specific notification as read.
   */
  static async markAsRead(
    req: Request<NotificationIdParams>,
    res: Response
  ): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const notification = await NotificationService.markAsRead(
      client,
      userId,
      req.params.id
    );

    res.status(200).json({
      success: true,
      message: 'Notification marked as read.',
      data: { notification },
    });
  }

  /**
   * PATCH /api/notifications/:id/unread
   * Marks a specific notification as unread.
   */
  static async markAsUnread(
    req: Request<NotificationIdParams>,
    res: Response
  ): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const notification = await NotificationService.markAsUnread(
      client,
      userId,
      req.params.id
    );

    res.status(200).json({
      success: true,
      message: 'Notification marked as unread.',
      data: { notification },
    });
  }

  /**
   * PATCH /api/notifications/read-all
   * Marks all unread notifications for the authenticated user as read.
   */
  static async markAllAsRead(req: Request, res: Response): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const { updatedCount } = await NotificationService.markAllAsRead(
      client,
      userId
    );

    res.status(200).json({
      success: true,
      message: `Successfully marked ${updatedCount} notifications as read.`,
      data: { updatedCount },
    });
  }

  /**
   * POST /api/notifications/ping
   * Sends a persistent availability ping notification to a connected friend.
   */
  static async sendPing(
    req: Request<Record<string, string>, unknown, SendPingInput>,
    res: Response
  ): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const result = await NotificationService.sendAvailabilityPing(
      client,
      userId,
      req.body.targetUserId,
      req.body.message
    );

    res.status(201).json({
      success: true,
      message: 'Availability ping sent.',
      data: result,
    });
  }
}
