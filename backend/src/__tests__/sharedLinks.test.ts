import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app';
import { TypedSupabaseClient } from '../config/supabase';
import { AppError } from '../middleware/errorHandler';
import {
  calculateExpirationDate,
  createSharedLinkSchema,
  resolveAllowedDaysSet,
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

    it('specificHoursConfigSchema should reject invalid hour ranges (end <= start) and invalid day codes', () => {
      assert.throws(() => {
        specificHoursConfigSchema.parse({
          startHour: '05:00 PM',
          endHour: '08:00 AM',
        });
      });

      assert.throws(() => {
        specificHoursConfigSchema.parse({
          startHour: '08:00 AM',
          endHour: '05:00 PM',
          days: ['InvalidDay'],
        });
      });
    });

    it('createSharedLinkSchema should reject custom expiration without future expiresAt ISO date', () => {
      assert.throws(() => {
        createSharedLinkSchema.parse({
          expiration: 'custom',
        });
      });

      const pastDate = new Date(Date.now() - 60_000).toISOString();
      assert.throws(() => {
        createSharedLinkSchema.parse({
          expiration: 'custom',
          expiresAt: pastDate,
        });
      });
    });

    it('sharedTokenParamSchema should enforce strict alphanumeric/base64url token format', () => {
      assert.throws(() => {
        sharedTokenParamSchema.parse({ token: 'short' });
      });

      // Rejects PostgREST filter injection attempts
      assert.throws(() => {
        sharedTokenParamSchema.parse({
          token: 'cnu_validlength,id.neq.00000000',
        });
      });

      assert.doesNotThrow(() => {
        sharedTokenParamSchema.parse({
          token: 'cnu_abcdef1234567890abcdef1234567890',
        });
      });
    });

    it('resolveAllowedDaysSet should normalize M/T/W/Th/F and mon/thu/Monday uniformly', () => {
      const set = resolveAllowedDaysSet(['M', 'Th', 'fri', 'Saturday']);
      assert.deepEqual(Array.from(set).sort(), [1, 4, 5, 6]);
    });
  });

  describe('Expiration Date Calculations', () => {
    it('calculateExpirationDate should produce accurate UTC offsets', () => {
      const beforeDate = Date.now();
      const exp1h = calculateExpirationDate('1_hour');
      const diff1h = exp1h.getTime() - beforeDate;
      assert.ok(diff1h >= 3590000 && diff1h <= 3610000);

      const exp24h = calculateExpirationDate('24_hours');
      const diff24h = exp24h.getTime() - beforeDate;
      assert.ok(diff24h >= 86390000 && diff24h <= 86410000);

      const exp7d = calculateExpirationDate('7_days');
      const diff7d = exp7d.getTime() - beforeDate;
      assert.ok(
        diff7d >= 7 * 86400000 - 10000 && diff7d <= 7 * 86400000 + 10000
      );
    });

    it('calculateExpirationDate should reject past custom dates instead of falling back', () => {
      const past = new Date(Date.now() - 3600_000).toISOString();
      assert.throws(() => calculateExpirationDate('custom', past));

      const future = new Date(
        Date.now() + 14 * 24 * 60 * 60 * 1000
      ).toISOString();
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

    it('createSharedLink should store ONLY the SHA-256 hash in database and return raw token once', async () => {
      let insertedToken = '';

      const stubClient = {
        from: () => ({
          insert: (payload: any) => {
            insertedToken = payload.token;
            return {
              select: () => ({
                single: async () => ({
                  data: {
                    id: 'link-uuid-1',
                    user_id: payload.user_id,
                    token: payload.token,
                    permission: payload.permission,
                    specific_hours: payload.specific_hours,
                    expires_at: payload.expires_at,
                    is_enabled: true,
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                  },
                  error: null,
                }),
              }),
            };
          },
        }),
      } as unknown as TypedSupabaseClient;

      const created = await SharedLinksService.createSharedLink(
        stubClient,
        'owner-1',
        { permission: 'free_busy_only', expiration: '7_days' }
      );

      assert.ok(created.token.startsWith('cnu_'));
      assert.equal(insertedToken, SharedLinksService.hashToken(created.token));
      assert.notEqual(insertedToken, created.token);
      assert.ok(created.shareUrl.endsWith(`/shared/${created.token}`));
      assert.equal((created.link as any).token, undefined);
    });
  });

  describe('Public Token Resolution: Expiration, Revocation, Masking, Specific Hours & BE-09 Rules', () => {
    const rawToken = 'cnu_securetoken1234567890abcdef';
    const tokenHash = SharedLinksService.hashToken(rawToken);
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();

    function makeAdminStub(options: {
      link: any;
      isBlocked?: boolean;
      ownerProfile?: any;
      schedules?: any[];
    }): TypedSupabaseClient {
      return {
        from: (table: string) => {
          if (table === 'shared_links') {
            return {
              select: () => ({
                eq: (col: string, val: string) => {
                  assert.equal(col, 'token');
                  assert.equal(val, tokenHash);
                  return {
                    maybeSingle: async () => ({
                      data: options.link,
                      error: null,
                    }),
                  };
                },
              }),
            };
          }
          if (table === 'blocked_users') {
            return {
              select: () => ({
                or: () => ({
                  maybeSingle: async () => ({
                    data: options.isBlocked ? { blocker_id: 'owner-1' } : null,
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: options.ownerProfile ?? {
                      id: 'owner-1',
                      full_name: 'Alice Cruz',
                      username: 'alicecruz',
                      avatar_url: null,
                      schedule_visibility: 'friends_only',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'schedules') {
            return {
              select: () => ({
                eq: () => ({
                  order: () => ({
                    order: async () => ({
                      data: options.schedules ?? [],
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          }
          throw new Error(`Unexpected table ${table}`);
        },
      } as unknown as TypedSupabaseClient;
    }

    it('should enforce 410 LINK_EXPIRED on expired links', async () => {
      const stub = makeAdminStub({
        link: {
          id: 'l-1',
          user_id: 'owner-1',
          token: tokenHash,
          permission: 'full_schedule',
          specific_hours: null,
          expires_at: new Date(Date.now() - 1000).toISOString(),
          is_enabled: true,
        },
      });

      await assert.rejects(
        () => SharedLinksService.getSharedScheduleByToken(rawToken, undefined, stub),
        (err: unknown) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.statusCode, 410);
          assert.equal(err.code, 'LINK_EXPIRED');
          return true;
        }
      );
    });

    it('should enforce 404 LINK_REVOKED on revoked links', async () => {
      const stub = makeAdminStub({
        link: {
          id: 'l-1',
          user_id: 'owner-1',
          token: tokenHash,
          permission: 'full_schedule',
          specific_hours: null,
          expires_at: futureIso,
          is_enabled: false,
        },
      });

      await assert.rejects(
        () => SharedLinksService.getSharedScheduleByToken(rawToken, undefined, stub),
        (err: unknown) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.statusCode, 404);
          assert.equal(err.code, 'LINK_REVOKED');
          return true;
        }
      );
    });

    it('should enforce 403 ACCESS_DENIED when viewer is blocked (BE-09)', async () => {
      const stub = makeAdminStub({
        link: {
          id: 'l-1',
          user_id: 'owner-1',
          token: tokenHash,
          permission: 'full_schedule',
          specific_hours: null,
          expires_at: futureIso,
          is_enabled: true,
        },
        isBlocked: true,
      });

      await assert.rejects(
        () => SharedLinksService.getSharedScheduleByToken(rawToken, 'viewer-2', stub),
        (err: unknown) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.statusCode, 403);
          assert.equal(err.code, 'ACCESS_DENIED');
          return true;
        }
      );
    });

    it('should mask titles, rooms, and notes for free_busy_only links and strip internal UUIDs', async () => {
      const stub = makeAdminStub({
        link: {
          id: 'l-1',
          user_id: 'owner-1',
          token: tokenHash,
          permission: 'free_busy_only',
          specific_hours: null,
          expires_at: futureIso,
          is_enabled: true,
        },
        schedules: [
          {
            id: 'sched-uuid-secret',
            user_id: 'owner-1',
            title: 'Private Counseling',
            day_of_week: 1,
            specific_date: null,
            start_time: '08:00:00',
            end_time: '09:30:00',
            room: 'Room 302',
            notes: 'Personal note',
            is_busy: true,
            source: 'manual',
            created_at: futureIso,
            updated_at: futureIso,
          },
        ],
      });

      const view = await SharedLinksService.getSharedScheduleByToken(
        rawToken,
        undefined,
        stub
      );
      assert.equal(view.owner.username, 'alicecruz');
      assert.equal((view.owner as any).id, undefined);
      assert.equal(view.schedules.length, 1);
      assert.equal(view.schedules[0].title, 'Busy');
      assert.equal(view.schedules[0].room, null);
      assert.equal(view.schedules[0].notes, null);
      assert.equal((view.schedules[0] as any).id, undefined);
      assert.equal((view.schedules[0] as any).userId, undefined);
    });

    it('should filter specific_hours accurately using university day abbreviations like ["M", "Th"]', async () => {
      const stub = makeAdminStub({
        link: {
          id: 'l-2',
          user_id: 'owner-1',
          token: tokenHash,
          permission: 'specific_hours',
          specific_hours: {
            startHour: '08:00 AM',
            endHour: '12:00 PM',
            days: ['M', 'Th'],
          },
          expires_at: futureIso,
          is_enabled: true,
        },
        schedules: [
          {
            id: 's-1',
            user_id: 'owner-1',
            title: 'CMSC 142',
            day_of_week: 1, // Monday (matches 'M')
            specific_date: null,
            start_time: '08:30:00',
            end_time: '10:00:00',
            room: 'AL211A',
            notes: null,
            is_busy: true,
            source: 'manual',
            created_at: futureIso,
            updated_at: futureIso,
          },
          {
            id: 's-2',
            user_id: 'owner-1',
            title: 'Evening Lab',
            day_of_week: 4, // Thursday (matches 'Th'), but outside 08:00-12:00
            specific_date: null,
            start_time: '14:00:00',
            end_time: '16:00:00',
            room: 'LAB 2',
            notes: null,
            is_busy: true,
            source: 'manual',
            created_at: futureIso,
            updated_at: futureIso,
          },
          {
            id: 's-3',
            user_id: 'owner-1',
            title: 'PE 3',
            day_of_week: 3, // Wednesday (NOT in ['M', 'Th'])
            specific_date: null,
            start_time: '09:00:00',
            end_time: '11:00:00',
            room: 'GYM',
            notes: null,
            is_busy: true,
            source: 'manual',
            created_at: futureIso,
            updated_at: futureIso,
          },
        ],
      });

      const view = await SharedLinksService.getSharedScheduleByToken(
        rawToken,
        undefined,
        stub
      );
      assert.equal(view.schedules.length, 1);
      assert.equal(view.schedules[0].title, 'CMSC 142');
      assert.equal(view.schedules[0].dayKey, 'mon');
    });
  });

  describe('Link Status Classification', () => {
    it('formatLinkRow should mark expired links as expired and disabled links as revoked', () => {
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
      assert.equal(SharedLinksService.formatLinkRow(pastRow as any).status, 'expired');

      const revokedRow = {
        ...pastRow,
        id: 'link-2',
        expires_at: new Date(Date.now() + 86400000).toISOString(),
        is_enabled: false,
      };
      assert.equal(SharedLinksService.formatLinkRow(revokedRow as any).status, 'revoked');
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

  it('GET /api/shared/:token should validate token format and set rate-limit headers', async () => {
    const res = await fetch(`${baseUrl}/api/shared/invalid-short`);
    assert.equal(res.status, 400);
    assert.ok(res.headers.get('x-ratelimit-limit'));
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
  });
});
