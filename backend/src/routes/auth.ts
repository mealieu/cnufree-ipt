import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller';
import { optionalAuth, requireAuth } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { validate } from '../middleware/validate';
import {
  forgotPasswordSchema,
  loginSchema,
  refreshTokenSchema,
  resetPasswordSchema,
  signupSchema,
} from '../schemas/auth.schema';

const authRouter = Router();

authRouter.post(
  '/signup',
  validate({ body: signupSchema }),
  asyncHandler(AuthController.signup)
);

authRouter.post(
  '/login',
  validate({ body: loginSchema }),
  asyncHandler(AuthController.login)
);

authRouter.post(
  '/refresh',
  validate({ body: refreshTokenSchema }),
  asyncHandler(AuthController.refresh)
);

authRouter.post(
  '/logout',
  optionalAuth,
  asyncHandler(AuthController.logout)
);

authRouter.post(
  '/forgot-password',
  validate({ body: forgotPasswordSchema }),
  asyncHandler(AuthController.forgotPassword)
);

authRouter.post(
  '/reset-password',
  validate({ body: resetPasswordSchema }),
  asyncHandler(AuthController.resetPassword)
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(AuthController.me)
);

export { authRouter };
