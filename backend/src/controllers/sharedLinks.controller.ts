import { Request, Response } from 'express';
import { AppError } from '../middleware/errorHandler';
import {
  CreateSharedLinkInput,
  SharedLinkIdParams,
  SharedTokenParams,
} from '../schemas/sharedLinks.schema';
import { SharedLinksService } from '../services/sharedLinks.service';

export class SharedLinksController {
  /**
   * POST /api/share-links
   * Creates a new shareable schedule link.
   */
  static async createSharedLink(
    req: Request<Record<string, string>, unknown, CreateSharedLinkInput>,
    res: Response
  ): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const result = await SharedLinksService.createSharedLink(
      client,
      userId,
      req.body
    );

    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({
      success: true,
      message: 'Shareable schedule link created successfully.',
      data: result,
    });
  }

  /**
   * GET /api/share-links
   * Lists all shareable links created by the authenticated user.
   */
  static async listSharedLinks(req: Request, res: Response): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const links = await SharedLinksService.listSharedLinks(client, userId);

    res.status(200).json({
      success: true,
      count: links.length,
      data: { links },
    });
  }

  /**
   * GET /api/share-links/:id
   * Retrieves details of a specific link owned by the user.
   */
  static async getSharedLinkById(
    req: Request<SharedLinkIdParams>,
    res: Response
  ): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const link = await SharedLinksService.getSharedLinkById(
      client,
      userId,
      req.params.id
    );

    res.status(200).json({
      success: true,
      data: { link },
    });
  }

  /**
   * PATCH /api/share-links/:id/revoke
   * Revokes an active link.
   */
  static async revokeSharedLink(
    req: Request<SharedLinkIdParams>,
    res: Response
  ): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const link = await SharedLinksService.revokeSharedLink(
      client,
      userId,
      req.params.id
    );

    res.status(200).json({
      success: true,
      message: 'Shareable link revoked successfully.',
      data: { link },
    });
  }

  /**
   * DELETE /api/share-links/:id
   * Deletes a share link.
   */
  static async deleteSharedLink(
    req: Request<SharedLinkIdParams>,
    res: Response
  ): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const result = await SharedLinksService.deleteSharedLink(
      client,
      userId,
      req.params.id
    );

    res.status(200).json({
      success: true,
      message: 'Shareable link deleted successfully.',
      data: result,
    });
  }

  /**
   * GET /api/shared/:token
   * Public or token-authorized access to a shared schedule.
   * Enforces server expiration, permission masking, no-cache headers, and BE-09 block-list checking.
   */
  static async getSharedScheduleByToken(
    req: Request<SharedTokenParams>,
    res: Response
  ): Promise<void> {
    // Prevent revoked or expired links from being served via intermediate/browser caches
    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, private'
    );
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const token = req.params.token;
    const viewerUserId = req.auth?.userId;

    const result = await SharedLinksService.getSharedScheduleByToken(
      token,
      viewerUserId
    );

    res.status(200).json({
      success: true,
      data: result,
    });
  }
}
