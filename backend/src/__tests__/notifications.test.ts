import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app';
import { TypedSupabaseClient } from '../config/supabase';
import { AppError } from '../middleware/errorHandler';
import {
  formatNotificationTimestamps,
  listNotificationsQuerySchema,
  notificationIdParamSchema,
} from '../schemas/notifications.schema';
import { NotificationService } from '../services/notifications.service';

describe('[BE-11] Notifications Service - Unit & Schema Tests', () => {
  describe('Query & Param Validation', () => {
    it('listNotificationsQuerySchema should apply default page and limit', () => {
      const parsed = listNotificationsQuerySchema.parse({});
      assert.equal(parsed.page, 1);
      assert.equal(parsed.limit, 20);
      assert.equal(parsed.filter, 'all');
    });

    it('listNotificationsQuerySchema should accept unread filter and category', () => {
      const parsed = listNotificationsQuerySchema.parse({
        page: '2',
        limit: '15',
        filter: 'unread',
        category: 'friend_request_received',
      });
      assert.equal(parsed.page, 2);
      assert.equal(parsed.limit, 15);
      assert.equal(parsed.filter, 'unread');
      assert.equal(parsed.category, 'friend_request_received');
    });

    it('notificationIdParamSchema should require valid UUID', () => {
      assert.doesNotThrow(() => {
        notificationIdParamSchema.parse({
          id: '11111111-1111-4111-8111-111111111111',
        });
      });

      assert.throws(() => {
        notificationIdParamSchema.parse({ id: 'not-a-uuid' });
      });
    });
  });

  describe('Timestamp & TimeGroup Formatting', () => {
    it('should classify current timestamps into TODAY and "Just now" or "Xm ago"', () => {
      const nowIso = new Date().toISOString();
      const res = formatNotificationTimestamps(nowIso);
      assert.equal(res.timeGroup, 'TODAY');
      assert.ok(
        res.timestampLabel.includes('now') ||
          res.timestampLabel.includes('m ago')
      );
    });

    it('should classify older timestamps into EARLIER and "Xd ago"', () => {
      const fiveDaysAgo = new Date(
        Date.now() - 5 * 24 * 60 * 60 * 1000
      ).toISOString();
      const res = formatNotificationTimestamps(fiveDaysAgo);
      assert.equal(res.timeGroup, 'EARLIER');
      assert.equal(res.timestampLabel, '5d ago');
    });
  });

  describe('Notification Model Formatting', () => {
    it('formatNotification should construct friendly actionText and badgeLabel', () => {
      const mockRow = {
        id: 'notif-1',
        user_id: 'user-1',
        actor_id: 'actor-1',
        category: 'friend_request_received',
        title: 'New Friend Request',
        detail_text: 'Jane Doe sent you a friend request.',
        is_read: false,
        metadata: {},
        created_at: new Date().toISOString(),
      };

      const mockActor = {
        id: 'actor-1',
        full_name: 'Jane Doe',
        username: 'janedoe',
        avatar_url: null,
      };

      const formatted = NotificationService.formatNotification(
        mockRow,
        mockActor
      );
      assert.equal(formatted.id, 'notif-1');
      assert.equal(formatted.actionText, 'sent you a friend request');
      assert.equal(formatted.badgeLabel, 'Friend request');
      assert.equal(formatted.targetScreen, 'friend_requests');
      assert.equal(formatted.actor?.fullName, 'Jane Doe');
      assert.equal(formatted.actor?.initials, 'JD');
    });

    it('formatNotification should handle schedule update category without leaking titles', () => {
      const mockRow = {
        id: 'notif-2',
        user_id: 'user-1',
        actor_id: 'actor-2',
        category: 'friend_schedule_updated',
        title: 'Friend Schedule Updated',
        detail_text: 'Bob updated their schedule.',
        is_read: true,
        metadata: { action: 'updated', actorUsername: 'bob' },
        created_at: new Date().toISOString(),
      };

      const formatted = NotificationService.formatNotification(mockRow, null);
      assert.equal(formatted.category, 'friend_schedule_updated');
      assert.equal(formatted.badgeLabel, 'Schedule update');
      assert.equal(formatted.targetScreen, 'friend_schedule');
      assert.equal(formatted.isRead, true);
    });
  });

  describe('NotificationService Error Propagation, Ownership & Privacy', () => {
    it('listNotifications should propagate unread-count DB errors instead of silently returning 0', async () => {
      let notificationsCall = 0;
      const stubClient = {
        from: () => ({
          select: () => {
            notificationsCall += 1;
            if (notificationsCall === 1) {
              return {
                eq: () => ({
                  order: () => ({
                    range: async () => ({ data: [], count: 0, error: null }),
                  }),
                }),
              };
            }
            return {
              eq: () => ({
                eq: async () => ({
                  count: null,
                  error: { message: 'connection lost' },
                }),
              }),
            };
          },
        }),
      } as unknown as TypedSupabaseClient;

      await assert.rejects(
        () =>
          NotificationService.listNotifications(stubClient, 'user-1', {
            page: 1,
            limit: 20,
            filter: 'all',
          }),
        (err: unknown) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.statusCode, 500);
          assert.equal(err.code, 'DATABASE_ERROR');
          return true;
        }
      );
    });

    it('markAsRead should throw 404 NOTIFICATION_NOT_FOUND if notification does not belong to user', async () => {
      const mockClient = {
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      } as unknown as TypedSupabaseClient;

      await assert.rejects(
        async () => {
          await NotificationService.markAsRead(
            mockClient,
            'user-1',
            '11111111-1111-4111-8111-111111111111'
          );
        },
        (err: any) => {
          assert.equal(err.statusCode, 404);
          assert.equal(err.code, 'NOTIFICATION_NOT_FOUND');
          return true;
        }
      );
    });

    it('markAsRead should return populated actor profile when updating unread notification', async () => {
      const now = new Date().toISOString();
      const row = {
        id: '11111111-1111-4111-8111-111111111111',
        user_id: 'user-1',
        actor_id: 'actor-1',
        category: 'friend_request_accepted',
        title: 'Friend Request Accepted',
        detail_text: 'Jane Doe accepted your friend request.',
        is_read: false,
        metadata: {},
        created_at: now,
      };

      const stubClient = {
        from: (table: string) => {
          if (table === 'notifications') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: row, error: null }),
                  }),
                }),
              }),
              update: () => ({
                eq: () => ({
                  eq: () => ({
                    select: () => ({
                      single: async () => ({
                        data: { ...row, is_read: true },
                        error: null,
                      }),
                    }),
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
                    data: {
                      id: 'actor-1',
                      full_name: 'Jane Doe',
                      username: 'janedoe',
                      avatar_url: null,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          throw new Error(`Unexpected table ${table}`);
        },
      } as unknown as TypedSupabaseClient;

      const updated = await NotificationService.markAsRead(
        stubClient,
        'user-1',
        row.id
      );
      assert.equal(updated.isRead, true);
      assert.equal(updated.actor?.fullName, 'Jane Doe');
      assert.equal(updated.actor?.initials, 'JD');
    });

    it('notifyFriendsOfScheduleChange should NOT notify anyone when caller schedule_visibility is only_me', async () => {
      let insertCalled = false;
      const stubClient = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'user-1',
                      full_name: 'Private User',
                      username: 'privateuser',
                      schedule_visibility: 'only_me',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'notifications') {
            insertCalled = true;
          }
          throw new Error(`Unexpected table query ${table}`);
        },
      } as unknown as TypedSupabaseClient;

      const res = await NotificationService.notifyFriendsOfScheduleChange(
        stubClient,
        'user-1',
        'updated',
        'sched-1'
      );
      assert.equal(res.notifiedCount, 0);
      assert.equal(insertCalled, false);
    });
  });
});

describe('[BE-11] HTTP Integration - Endpoint & Route Protection Tests', () => {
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

  it('GET /api/notifications should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/notifications`);
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('GET /api/notifications/unread-count should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/notifications/unread-count`);
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('PATCH /api/notifications/:id/read should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(
      `${baseUrl}/api/notifications/11111111-1111-4111-8111-111111111111/read`,
      { method: 'PATCH' }
    );
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('PATCH /api/notifications/read-all should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/notifications/read-all`, {
      method: 'PATCH',
    });
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('POST /api/notifications/ping should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/notifications/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUserId: '11111111-1111-4111-8111-111111111111',
      }),
    });
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });
});
