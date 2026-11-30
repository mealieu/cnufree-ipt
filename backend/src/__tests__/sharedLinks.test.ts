import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app';
import {
  calculateExpirationDate,
  createSharedLinkSchema,
  sharedTokenParamSchema,
  specificHoursConfigSchema,
} from '../schemas/sharedLinks.schema';
import { SharedLinksService } from '../services/sharedLinks.service';

describe('[BE-12] Shareable Link APIs - Unit & Schema Tests', () => {
  describe('Schema Validation', () => {
    it('createSharedLinkSchema should accept default values', () => {
      const parsed = createSharedLinkSchema.parse({});
      assert.equal(parsed.permission, 'free_busy_only');
      assert.equal(parsed.expiration, '7_days');
    });

    it('createSharedLinkSchema should accept valid specific_hours config', () => {
      const parsed = createSharedLinkSchema.parse({
        permission: 'specific_hours',
        specificHours: {
          startHour: '08:00 AM',
          endHour: '05:00 PM',
          days: ['M', 'W', 'F'],
        },
      });
      assert.equal(parsed.permission, 'specific_hours');
      assert.equal(parsed.specificHours?.startHour, '08:00 AM');
    });

    it('createSharedLinkSchema should reject specific_hours permission without specificHours block', () => {
      assert.throws(() => {
        createSharedLinkSchema.parse({
          permission: 'specific_hours',
        });
      });
    });

    it('specificHoursConfigSchema should reject invalid hour ranges (end <= start)', () => {
      assert.throws(() => {
        specificHoursConfigSchema.parse({
          startHour: '05:00 PM',
          endHour: '08:00 AM',
        });
      });
    });

    it('createSharedLinkSchema should reject custom expiration without expiresAt ISO date', () => {
      assert.throws(() => {
        createSharedLinkSchema.parse({
          expiration: 'custom',
        });
      });
    });

    it('sharedTokenParamSchema should enforce minimum length', () => {
      assert.throws(() => {
        sharedTokenParamSchema.parse({ token: 'short' });
      });

      assert.doesNotThrow(() => {
        sharedTokenParamSchema.parse({
          token: 'cnu_abcdef1234567890abcdef1234567890',
        });
      });
    });
  });

  describe('Expiration Date Calculations', () => {
    it('calculateExpirationDate should produce accurate UTC offsets', () => {
      const beforeDate = Date.now();
      const exp1h = calculateExpirationDate('1_hour');
      const diff1h = exp1h.getTime() - beforeDate;
      // Approx 1 hour (3600000 ms +/- 2000 ms)
      assert.ok(diff1h >= 3590000 && diff1h <= 3610000);

      const exp24h = calculateExpirationDate('24_hours');
      const diff24h = exp24h.getTime() - beforeDate;
      // Approx 24 hours (86400000 ms)
      assert.ok(diff24h >= 86390000 && diff24h <= 86410000);

      const exp7d = calculateExpirationDate('7_days');
      const diff7d = exp7d.getTime() - beforeDate;
      assert.ok(diff7d >= 7 * 86400000 - 10000 && diff7d <= 7 * 86400000 + 10000);
    });

    it('calculateExpirationDate should support custom future date', () => {
      const future = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
      const expCustom = calculateExpirationDate('custom', future);
      assert.equal(expCustom.toISOString(), future);
    });
  });

  describe('Token Security & Cryptographic Hashing', () => {
    it('hashToken should produce deterministic 64-character hex SHA-256 hash', () => {
      const token = 'cnu_sample_secret_token_1234567890';
      const hash1 = SharedLinksService.hashToken(token);
      const hash2 = SharedLinksService.hashToken(token);

      assert.equal(hash1, hash2);
      assert.equal(hash1.length, 64);
      assert.notEqual(hash1, token, 'Raw token must never equal stored hash');
    });
  });

  describe('Link Status Classification', () => {
    it('formatLinkRow should mark expired links as expired', () => {
      const pastRow = {
        id: 'link-1',
        user_id: 'user-1',
        token: 'hash123',
        permission: 'free_busy_only',
        specific_hours: null,
        expires_at: new Date(Date.now() - 3600000).toISOString(),
        is_enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const formatted = SharedLinksService.formatLinkRow(pastRow as any);
      assert.equal(formatted.status, 'expired');
    });

    it('formatLinkRow should mark disabled links as revoked', () => {
      const revokedRow = {
        id: 'link-2',
        user_id: 'user-1',
        token: 'hash456',
        permission: 'full_schedule',
        specific_hours: null,
        expires_at: new Date(Date.now() + 86400000).toISOString(),
        is_enabled: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const formatted = SharedLinksService.formatLinkRow(revokedRow as any);
      assert.equal(formatted.status, 'revoked');
    });
  });
});

describe('[BE-12] HTTP Integration - Endpoint & Route Protection Tests', () => {
  let server: ReturnType<typeof createServer>;
  let baseUrl: string;

  before(async () => {
    const app = createApp();
    server = createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 4000;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  it('POST /api/share-links should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/share-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ permission: 'free_busy_only' }),
    });
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('GET /api/share-links should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/share-links`);
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('GET /api/share-links/:id should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(
      `${baseUrl}/api/share-links/11111111-1111-4111-8111-111111111111`
    );
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('PATCH /api/share-links/:id/revoke should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(
      `${baseUrl}/api/share-links/11111111-1111-4111-8111-111111111111/revoke`,
      { method: 'PATCH' }
    );
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('DELETE /api/share-links/:id should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(
      `${baseUrl}/api/share-links/11111111-1111-4111-8111-111111111111`,
      { method: 'DELETE' }
    );
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('GET /api/shared/:token should validate token parameter length', async () => {
    // Validates that public token route is reached without Bearer auth,
    // and returns 400 VALIDATION_ERROR on invalid token parameter
    const res = await fetch(`${baseUrl}/api/shared/invalid-short`);
    assert.equal(res.status, 400);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
  });
});
