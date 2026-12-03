import { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError } from './errorHandler';

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  message?: string;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

/**
 * Lightweight, memory-safe in-process fixed-window rate limiter middleware.
 * Automatically cleans up expired buckets with an unref'd interval so it never leaks
 * resources or blocks graceful process shutdown.
 */
export function createRateLimiter(options: RateLimitOptions): RequestHandler & {
  resetStore: () => void;
} {
  const store = new Map<string, RateLimitBucket>();

  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of store.entries()) {
      if (bucket.resetAt <= now) {
        store.delete(key);
      }
    }
  }, Math.max(options.windowMs, 30_000));

  // Do not prevent Node.js from exiting cleanly when the server closes
  if (typeof cleanupInterval.unref === 'function') {
    cleanupInterval.unref();
  }

  const middleware = ((req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const clientId =
      req.auth?.userId ||
      req.ip ||
      req.socket?.remoteAddress ||
      'unknown';
    const key = `${options.keyPrefix}:${clientId}`;

    let bucket = store.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = {
        count: 0,
        resetAt: now + options.windowMs,
      };
      store.set(key, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, options.maxRequests - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > options.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      next(
        new AppError(
          429,
          'RATE_LIMIT_EXCEEDED',
          options.message || 'Too many requests. Please try again later.'
        )
      );
      return;
    }

    next();
  }) as RequestHandler & { resetStore: () => void };

  middleware.resetStore = () => {
    store.clear();
  };

  return middleware;
}
