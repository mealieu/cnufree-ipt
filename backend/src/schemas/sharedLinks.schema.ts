import { z } from 'zod';
import { parseTimeToMinutes } from './schedule.schema';
import { parseUniversityDays } from './ocr.schema';

export const SHARED_LINK_PERMISSIONS = [
  'full_schedule',
  'free_busy_only',
  'specific_hours',
] as const;

export type SharedLinkPermissionType = (typeof SHARED_LINK_PERMISSIONS)[number];

export const SHARED_LINK_EXPIRATIONS = [
  '1_hour',
  '24_hours',
  '7_days',
  '30_days',
  'never',
  'custom',
] as const;

export type SharedLinkExpirationType = (typeof SHARED_LINK_EXPIRATIONS)[number];

export const specificHoursConfigSchema = z
  .object({
    startHour: z.string().min(1, 'Start hour is required (e.g. "08:00 AM")'),
    endHour: z.string().min(1, 'End hour is required (e.g. "05:00 PM")'),
    days: z
      .array(z.string().min(1))
      .optional()
      .default(['M', 'T', 'W', 'Th', 'F']),
  })
  .refine(
    (val) => {
      const s = parseTimeToMinutes(val.startHour);
      const e = parseTimeToMinutes(val.endHour);
      if (s < 0 || e < 0) return false;
      return e > s;
    },
    {
      message:
        'End hour must be after start hour in specificHours configuration.',
      path: ['endHour'],
    }
  )
  .refine(
    (val) => {
      if (!val.days || val.days.length === 0) return true;
      return val.days.every((d) => parseUniversityDays(d).length > 0);
    },
    {
      message:
        'All entries in specificHours.days must be valid day identifiers (e.g. "M", "Th", "mon", "Monday").',
      path: ['days'],
    }
  );

export const createSharedLinkSchema = z
  .object({
    permission: z.enum(SHARED_LINK_PERMISSIONS).default('free_busy_only'),
    expiration: z.enum(SHARED_LINK_EXPIRATIONS).default('7_days'),
    expiresAt: z.string().datetime().optional(),
    specificHours: specificHoursConfigSchema.optional(),
  })
  .refine(
    (data) => {
      if (data.permission === 'specific_hours' && !data.specificHours) {
        return false;
      }
      return true;
    },
    {
      message:
        'specificHours configuration is required when permission is "specific_hours".',
      path: ['specificHours'],
    }
  )
  .refine(
    (data) => {
      if (data.expiration === 'custom' && !data.expiresAt) {
        return false;
      }
      return true;
    },
    {
      message:
        'expiresAt ISO date-time string is required when expiration is "custom".',
      path: ['expiresAt'],
    }
  )
  .refine(
    (data) => {
      if (data.expiration === 'custom' && data.expiresAt) {
        const parsed = new Date(data.expiresAt);
        return !isNaN(parsed.getTime()) && parsed.getTime() > Date.now();
      }
      return true;
    },
    {
      message: 'Custom expiresAt timestamp must be in the future (UTC).',
      path: ['expiresAt'],
    }
  );

export type CreateSharedLinkInput = z.infer<typeof createSharedLinkSchema>;

export const sharedLinkIdParamSchema = z.object({
  id: z.string().uuid('Invalid share link ID format. Expected UUID.'),
});

export type SharedLinkIdParams = z.infer<typeof sharedLinkIdParamSchema>;

export const sharedTokenParamSchema = z.object({
  token: z
    .string()
    .regex(
      /^[A-Za-z0-9_-]{16,128}$/,
      'Invalid share token format. Expected a valid alphanumeric/base64url token.'
    ),
});

export type SharedTokenParams = z.infer<typeof sharedTokenParamSchema>;

/**
 * Computes the exact UTC expiration timestamp given the expiration option.
 * Throws on invalid or past custom dates rather than silently falling back.
 */
export function calculateExpirationDate(
  expiration: SharedLinkExpirationType,
  customExpiresAt?: string
): Date {
  const now = new Date();

  switch (expiration) {
    case '1_hour':
      return new Date(now.getTime() + 60 * 60 * 1000);
    case '24_hours':
      return new Date(now.getTime() + 24 * 60 * 60 * 1000);
    case '7_days':
      return new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    case '30_days':
      return new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    case 'never':
      // 10 years into the future (stored in NOT NULL TIMESTAMPTZ column)
      return new Date(now.getTime() + 10 * 365 * 24 * 60 * 60 * 1000);
    case 'custom': {
      if (!customExpiresAt) {
        throw new Error(
          'Custom expiration requires a valid ISO 8601 expiresAt timestamp.'
        );
      }
      const customDate = new Date(customExpiresAt);
      if (isNaN(customDate.getTime()) || customDate.getTime() <= now.getTime()) {
        throw new Error('Custom expiresAt timestamp must be in the future.');
      }
      return customDate;
    }
    default:
      throw new Error(`Unsupported expiration option: ${String(expiration)}`);
  }
}

/**
 * Resolves a list of day strings (e.g. ["M", "T", "W", "Th", "F"] or ["mon", "thu"])
 * into canonical day-of-week integers (0=Sun..6=Sat).
 */
export function resolveAllowedDaysSet(days?: string[] | null): Set<number> {
  const allowed = new Set<number>();
  if (!days || days.length === 0) return allowed;

  for (const d of days) {
    for (const dow of parseUniversityDays(d)) {
      allowed.add(dow);
    }
  }

  return allowed;
}
