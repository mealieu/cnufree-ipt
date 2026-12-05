import { z } from 'zod';
import { usernameRegex } from './profile.schema';

export const signupSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters.')
      .max(100, 'Full name cannot exceed 100 characters.'),
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters.')
      .max(30, 'Username cannot exceed 30 characters.')
      .regex(
        usernameRegex,
        'Username can only contain letters, numbers, and underscores.'
      ),
    email: z
      .string()
      .trim()
      .email('Please enter a valid email address.')
      .transform((value) => value.toLowerCase()),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password cannot exceed 128 characters.'),
    confirmPassword: z.string().optional(),
  })
  .refine(
    (data) =>
      data.confirmPassword === undefined || data.password === data.confirmPassword,
    {
      message: 'Passwords do not match.',
      path: ['confirmPassword'],
    }
  );

export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z
  .object({
    identifier: z.string().trim().optional(),
    email: z.string().trim().optional(),
    password: z.string().min(1, 'Password is required.'),
  })
  .superRefine((data, ctx) => {
    const raw = (data.identifier ?? data.email ?? '').trim();
    if (!raw) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['identifier'],
        message: 'Email or username is required.',
      });
      return;
    }

    if (raw.includes('@')) {
      const emailCheck = z.string().email().safeParse(raw);
      if (!emailCheck.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['identifier'],
          message: 'Please enter a valid email address.',
        });
      }
    } else if (!usernameRegex.test(raw)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['identifier'],
        message: 'Username must be 3–30 characters (letters, numbers, underscores).',
      });
    }
  })
  .transform((data) => ({
    identifier: (data.identifier ?? data.email ?? '').trim(),
    password: data.password,
  }));

export type LoginInput = z.infer<typeof loginSchema>;

export const refreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(1, 'Refresh token is required.'),
});

export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;

export const forgotPasswordSchema = z
  .object({
    identifier: z.string().trim().optional(),
    email: z.string().trim().optional(),
    redirectTo: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    const raw = (data.identifier ?? data.email ?? '').trim();
    if (!raw) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['identifier'],
        message: 'Please enter your email address or username.',
      });
      return;
    }
    if (raw.includes('@')) {
      const emailCheck = z.string().email().safeParse(raw);
      if (!emailCheck.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['identifier'],
          message: 'Please enter a valid email address.',
        });
      }
    } else if (!usernameRegex.test(raw)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['identifier'],
        message: 'Please enter a valid email address or username.',
      });
    }
  })
  .transform((data) => ({
    identifier: (data.identifier ?? data.email ?? '').trim(),
    redirectTo: data.redirectTo?.trim() || undefined,
  }));

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    accessToken: z.string().trim().min(1).optional(),
    tokenHash: z.string().trim().min(1).optional(),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password cannot exceed 128 characters.'),
    confirmPassword: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.accessToken && !data.tokenHash) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['accessToken'],
        message: 'A valid password reset token is required.',
      });
    }
    if (
      data.confirmPassword !== undefined &&
      data.password !== data.confirmPassword
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'Passwords do not match.',
      });
    }
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
