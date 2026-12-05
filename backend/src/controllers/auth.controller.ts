import { Request, Response } from 'express';
import { AppError } from '../middleware/errorHandler';
import {
  ForgotPasswordInput,
  LoginInput,
  RefreshTokenInput,
  ResetPasswordInput,
  SignupInput,
} from '../schemas/auth.schema';
import { AuthService } from '../services/auth.service';

/**
 * Controller handlers for Authentication APIs (/api/auth/*).
 */
export class AuthController {
  static async signup(
    req: Request<Record<string, string>, unknown, SignupInput>,
    res: Response
  ): Promise<void> {
    const result = await AuthService.signup(req.body);

    res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      data: result,
    });
  }

  static async login(
    req: Request<Record<string, string>, unknown, LoginInput>,
    res: Response
  ): Promise<void> {
    const result = await AuthService.login(req.body);

    res.status(200).json({
      success: true,
      message: 'Signed in successfully.',
      data: result,
    });
  }

  static async refresh(
    req: Request<Record<string, string>, unknown, RefreshTokenInput>,
    res: Response
  ): Promise<void> {
    const result = await AuthService.refreshSession(req.body.refreshToken);

    res.status(200).json({
      success: true,
      message: 'Session refreshed successfully.',
      data: result,
    });
  }

  static async logout(req: Request, res: Response): Promise<void> {
    const result = await AuthService.logout(req.auth?.accessToken);

    res.status(200).json({
      success: true,
      message: 'Signed out successfully.',
      data: result,
    });
  }

  static async forgotPassword(
    req: Request<Record<string, string>, unknown, ForgotPasswordInput>,
    res: Response
  ): Promise<void> {
    const result = await AuthService.forgotPassword(
      req.body.identifier,
      req.body.redirectTo
    );

    res.status(200).json({
      success: true,
      message: result.message,
      data: result,
    });
  }

  static async resetPassword(
    req: Request<Record<string, string>, unknown, ResetPasswordInput>,
    res: Response
  ): Promise<void> {
    const result = await AuthService.resetPassword(req.body);

    res.status(200).json({
      success: true,
      message: result.message,
      data: result,
    });
  }

  static async me(req: Request, res: Response): Promise<void> {
    const userId = req.auth?.userId;
    const client = req.supabase;

    if (!userId || !client) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const result = await AuthService.getMe(client, {
      userId,
      email: req.auth?.email,
      role: req.auth?.role,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  }
}
