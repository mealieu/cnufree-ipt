import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app';
import { AppError } from '../middleware/errorHandler';
import {
  blockUserSchema,
  friendIdParamsSchema,
  listFriendRequestsQuerySchema,
  requestIdParamsSchema,
  searchUsersQuerySchema,
  sendFriendRequestSchema,
  userIdParamsSchema,
} from '../schemas/friends.schema';
import {
  buildPostgrestIlikePattern,
  FriendsService,
  getCanonicalPair,
} from '../services/friends.service';

describe('[BE-06] Friend Discovery & Connection - Unit & Schema Tests', () => {
  describe('Canonical Pair Ordering', () => {
    it('should always order user_id_1 < user_id_2', () => {
      const uA = '11111111-1111-1111-1111-111111111111';
      const uB = '99999999-9999-9999-9999-999999999999';

      const pair1 = getCanonicalPair(uA, uB);
      assert.equal(pair1.user1, uA);
      assert.equal(pair1.user2, uB);

      const pair2 = getCanonicalPair(uB, uA);
      assert.equal(pair2.user1, uA);
      assert.equal(pair2.user2, uB);
    });
  });

  describe('buildPostgrestIlikePattern', () => {
    it('should wrap normal search terms in quoted ILIKE wildcards', () => {
      assert.equal(buildPostgrestIlikePattern('deborah'), '"%deborah%"');
    });

    it('should escape SQL LIKE wildcards (%, _, \\) for PostgREST quoted filters', () => {
      assert.equal(buildPostgrestIlikePattern('john_doe'), '"%john\\\\_doe%"');
      assert.equal(buildPostgrestIlikePattern('100%'), '"%100\\\\%%"');
      assert.equal(buildPostgrestIlikePattern('a\\b'), '"%a\\\\\\\\b%"');
    });

    it('should safely quote PostgREST filter delimiters (commas, parens, quotes)', () => {
      assert.equal(
        buildPostgrestIlikePattern('a,id.neq.0'),
        '"%a,id.neq.0%"'
      );
      assert.equal(
        buildPostgrestIlikePattern('foo)"bar('),
        '"%foo)\\"bar(%"'
      );
    });
  });

  describe('searchUsersQuerySchema Validation', () => {
    it('should parse valid search query params and defaults', () => {
      const parsedDefault = searchUsersQuerySchema.parse({});
      assert.equal(parsedDefault.q, '');
      assert.equal(parsedDefault.limit, 20);
      assert.equal(parsedDefault.offset, 0);

      const parsedCustom = searchUsersQuerySchema.parse({
        q: 'deborah',
        limit: '15',
        offset: '30',
      });
      assert.equal(parsedCustom.q, 'deborah');
      assert.equal(parsedCustom.limit, 15);
      assert.equal(parsedCustom.offset, 30);
    });

    it('should reject invalid limit or offset values', () => {
      assert.throws(
        () => searchUsersQuerySchema.parse({ limit: '0' }),
        /Limit must be an integer between 1 and 100/
      );
      assert.throws(
        () => searchUsersQuerySchema.parse({ limit: '150' }),
        /Limit must be an integer between 1 and 100/
      );
      assert.throws(
        () => searchUsersQuerySchema.parse({ offset: '-5' }),
        /Offset must be a non-negative integer/
      );
    });
  });

  describe('sendFriendRequestSchema Validation', () => {
    it('should accept valid receiverId UUID', () => {
      const validUuid = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      const parsed = sendFriendRequestSchema.parse({ receiverId: validUuid });
      assert.equal(parsed.receiverId, validUuid);
    });

    it('should accept valid username with or without leading @', () => {
      const parsed = sendFriendRequestSchema.parse({ username: 'kai_pagod' });
      assert.equal(parsed.username, 'kai_pagod');

      const parsedWithAt = sendFriendRequestSchema.parse({
        username: '  @kai_pagod  ',
      });
      assert.equal(parsedWithAt.username, 'kai_pagod');
    });

    it('should reject completely empty request payloads', () => {
      assert.throws(
        () => sendFriendRequestSchema.parse({}),
        /A receiverId, targetUserId, or username must be provided/
      );
    });

    it('should reject malformed UUIDs or invalid usernames', () => {
      assert.throws(
        () => sendFriendRequestSchema.parse({ receiverId: 'not-a-uuid' }),
        /receiverId must be a valid UUID/
      );
      assert.throws(
        () => sendFriendRequestSchema.parse({ username: 'ab' }),
        /Username must be 3-30 characters/
      );
      assert.throws(
        () => sendFriendRequestSchema.parse({ username: '@ab' }),
        /Username must be 3-30 characters/
      );
      assert.throws(
        () => sendFriendRequestSchema.parse({ username: '@@kai_pagod' }),
        /Username must be 3-30 characters/
      );
      assert.throws(
        () => sendFriendRequestSchema.parse({ username: '@' }),
        /Username must be 3-30 characters/
      );
    });
  });

  describe('UUID Parameter Schemas Validation', () => {
    it('requestIdParamsSchema should validate UUIDs', () => {
      const validUuid = 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a33';
      const parsed = requestIdParamsSchema.parse({ id: validUuid });
      assert.equal(parsed.id, validUuid);

      assert.throws(() => requestIdParamsSchema.parse({ id: 'invalid' }));
    });

    it('friendIdParamsSchema should validate UUIDs', () => {
      const validUuid = 'd0eebc99-9c0b-4ef8-bb6d-6bb9bd380a44';
      const parsed = friendIdParamsSchema.parse({ friendId: validUuid });
      assert.equal(parsed.friendId, validUuid);

      assert.throws(() => friendIdParamsSchema.parse({ friendId: 'bad' }));
    });

    it('userIdParamsSchema should validate UUIDs', () => {
      const validUuid = 'e0eebc99-9c0b-4ef8-bb6d-6bb9bd380a55';
      const parsed = userIdParamsSchema.parse({ userId: validUuid });
      assert.equal(parsed.userId, validUuid);

      assert.throws(() => userIdParamsSchema.parse({ userId: 'bad' }));
    });
  });

  describe('blockUserSchema Validation', () => {
    it('should accept userId or targetUserId', () => {
      const validUuid = 'f0eebc99-9c0b-4ef8-bb6d-6bb9bd380a66';
      const parsed = blockUserSchema.parse({ targetUserId: validUuid });
      assert.equal(parsed.targetUserId, validUuid);
    });

    it('should reject empty block payloads', () => {
      assert.throws(
        () => blockUserSchema.parse({}),
        /A userId or targetUserId must be provided/
      );
    });
  });

  describe('listFriendRequestsQuerySchema Validation', () => {
    it('should accept valid direction and status filters', () => {
      const parsed = listFriendRequestsQuerySchema.parse({
        direction: 'sent',
        status: 'pending',
      });
      assert.equal(parsed.direction, 'sent');
      assert.equal(parsed.status, 'pending');
    });

    it('should reject unknown directions or statuses', () => {
      assert.throws(() =>
        listFriendRequestsQuerySchema.parse({ direction: 'invalid' as any })
      );
      assert.throws(() =>
        listFriendRequestsQuerySchema.parse({ status: 'invalid' as any })
      );
    });
  });

  describe('FriendsService Mock Unit Tests', () => {
    const callerId = '11111111-1111-1111-1111-111111111111';
    const targetId = '22222222-2222-2222-2222-222222222222';

    it('sendFriendRequest should block sending request to self (CANNOT_FRIEND_SELF)', async () => {
      const mockSupabase: any = {};
      await assert.rejects(
        async () => {
          await FriendsService.sendFriendRequest(mockSupabase, callerId, {
            receiverId: callerId,
          });
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 400 &&
          err.code === 'CANNOT_FRIEND_SELF'
      );
    });

    it('sendFriendRequest should reject if target user does not exist (USER_NOT_FOUND)', async () => {
      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            };
          }
          return {};
        },
      };

      await assert.rejects(
        async () => {
          await FriendsService.sendFriendRequest(mockSupabase, callerId, {
            receiverId: targetId,
          });
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 404 &&
          err.code === 'USER_NOT_FOUND'
      );
    });

    it('sendFriendRequest should reject if blocked (USER_BLOCKED)', async () => {
      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: targetId,
                      username: 'target_user',
                      full_name: 'Target User',
                      first_name: 'Target',
                      last_name: 'User',
                      notify_friend_requests: true,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'blocked_users') {
            return {
              select: () => ({
                or: async () => ({
                  data: [{ blocker_id: targetId, blocked_id: callerId }],
                  error: null,
                }),
              }),
            };
          }
          return {};
        },
      };

      await assert.rejects(
        async () => {
          await FriendsService.sendFriendRequest(mockSupabase, callerId, {
            receiverId: targetId,
          });
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 403 &&
          err.code === 'USER_BLOCKED'
      );
    });

    it('sendFriendRequest should reject if already friends (ALREADY_FRIENDS)', async () => {
      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: targetId,
                      username: 'target_user',
                      full_name: 'Target User',
                      first_name: 'Target',
                      last_name: 'User',
                      notify_friend_requests: true,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'blocked_users') {
            return {
              select: () => ({
                or: async () => ({ data: [], error: null }),
              }),
            };
          }
          if (table === 'friendships') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: { id: 'f-1' },
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          }
          return {};
        },
      };

      await assert.rejects(
        async () => {
          await FriendsService.sendFriendRequest(mockSupabase, callerId, {
            receiverId: targetId,
          });
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 409 &&
          err.code === 'ALREADY_FRIENDS'
      );
    });

    it('sendFriendRequest should reject if pending request already sent (FRIEND_REQUEST_EXISTS)', async () => {
      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: targetId,
                      username: 'target_user',
                      full_name: 'Target User',
                      first_name: 'Target',
                      last_name: 'User',
                      notify_friend_requests: true,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'blocked_users') {
            return {
              select: () => ({
                or: async () => ({ data: [], error: null }),
              }),
            };
          }
          if (table === 'friendships') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
              }),
            };
          }
          if (table === 'friend_requests') {
            return {
              select: () => ({
                eq: (col1: string, val1: string) => ({
                  eq: (col2: string, val2: string) => ({
                    eq: () => ({
                      maybeSingle: async () => {
                        if (val1 === callerId && val2 === targetId) {
                          return { data: { id: 'existing-req-id' }, error: null };
                        }
                        return { data: null, error: null };
                      },
                    }),
                  }),
                }),
              }),
            };
          }
          return {};
        },
      };

      await assert.rejects(
        async () => {
          await FriendsService.sendFriendRequest(mockSupabase, callerId, {
            receiverId: targetId,
          });
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 409 &&
          err.code === 'FRIEND_REQUEST_EXISTS'
      );
    });

    it('acceptFriendRequest should reject if caller is not the receiver (FORBIDDEN)', async () => {
      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'friend_requests') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'req-1',
                      sender_id: 'other-user',
                      receiver_id: 'not-caller-id',
                      status: 'pending',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          return {};
        },
      };

      await assert.rejects(
        async () => {
          await FriendsService.acceptFriendRequest(
            mockSupabase,
            callerId,
            'req-1'
          );
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 403 &&
          err.code === 'FORBIDDEN'
      );
    });

    it('acceptFriendRequest should reject if request is already accepted (ALREADY_ACCEPTED)', async () => {
      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'friend_requests') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'req-1',
                      sender_id: 'other-user',
                      receiver_id: callerId,
                      status: 'accepted',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          return {};
        },
      };

      await assert.rejects(
        async () => {
          await FriendsService.acceptFriendRequest(
            mockSupabase,
            callerId,
            'req-1'
          );
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 409 &&
          err.code === 'ALREADY_ACCEPTED'
      );
    });

    it('removeFriend should reject if user is not currently a friend (FRIENDSHIP_NOT_FOUND)', async () => {
      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'friendships') {
            return {
              delete: () => ({
                eq: () => ({
                  eq: () => ({
                    select: async () => ({ data: [], error: null }),
                  }),
                }),
              }),
            };
          }
          return {};
        },
      };

      await assert.rejects(
        async () => {
          await FriendsService.removeFriend(mockSupabase, callerId, targetId);
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 404 &&
          err.code === 'FRIENDSHIP_NOT_FOUND'
      );
    });

    it('blockUser should reject blocking oneself (CANNOT_BLOCK_SELF)', async () => {
      const mockSupabase: any = {};
      await assert.rejects(
        async () => {
          await FriendsService.blockUser(mockSupabase, callerId, callerId);
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 400 &&
          err.code === 'CANNOT_BLOCK_SELF'
      );
    });

    it('searchUsers should escape filter injection / wildcards and exclude blocked users before pagination', async () => {
      const blockedId = '33333333-3333-3333-3333-333333333333';
      const calls: string[] = [];
      let capturedOrFilter = '';
      let capturedNotArgs: [string, string, string] | null = null;
      let capturedRange: [number, number] | null = null;

      const profilesChain: any = {
        neq: () => {
          calls.push('neq');
          return profilesChain;
        },
        not: (col: string, op: string, val: string) => {
          calls.push('not');
          capturedNotArgs = [col, op, val];
          return profilesChain;
        },
        or: (filter: string) => {
          calls.push('or');
          capturedOrFilter = filter;
          return profilesChain;
        },
        order: () => {
          calls.push('order');
          return profilesChain;
        },
        range: async (from: number, to: number) => {
          calls.push('range');
          capturedRange = [from, to];
          return { data: [], error: null };
        },
      };

      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'blocked_users') {
            return {
              select: () => ({
                or: async () => ({
                  data: [{ blocker_id: callerId, blocked_id: blockedId }],
                  error: null,
                }),
              }),
            };
          }
          if (table === 'friendships') {
            return {
              select: () => ({
                or: async () => ({ data: [], error: null }),
              }),
            };
          }
          if (table === 'profiles') {
            return {
              select: () => profilesChain,
            };
          }
          return {};
        },
      };

      const results = await FriendsService.searchUsers(mockSupabase, callerId, {
        q: '@john_doe,id.neq.0',
        limit: 10,
        offset: 5,
      });

      assert.deepEqual(results, []);
      assert.deepEqual(capturedNotArgs, [
        'id',
        'in',
        `(${callerId},${blockedId})`,
      ]);
      assert.ok(
        calls.indexOf('not') < calls.indexOf('range'),
        'Blocked users must be excluded before range pagination'
      );
      assert.deepEqual(capturedRange, [5, 14]);
      assert.equal(
        capturedOrFilter,
        'username.ilike."%john\\\\_doe,id.neq.0%",full_name.ilike."%john\\\\_doe,id.neq.0%",first_name.ilike."%john\\\\_doe,id.neq.0%",last_name.ilike."%john\\\\_doe,id.neq.0%"'
      );
    });

    it('sendFriendRequest should escape LIKE wildcards when resolving a user by username', async () => {
      let capturedIlikePattern = '';
      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                ilike: (_col: string, pattern: string) => {
                  capturedIlikePattern = pattern;
                  return {
                    maybeSingle: async () => ({ data: null, error: null }),
                  };
                },
              }),
            };
          }
          return {};
        },
      };

      await assert.rejects(
        async () => {
          await FriendsService.sendFriendRequest(mockSupabase, callerId, {
            username: '@kai_pagod',
          });
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 404 &&
          err.code === 'USER_NOT_FOUND'
      );

      assert.equal(capturedIlikePattern, 'kai\\_pagod');
    });

    it('listFriends should preserve created_at DESC order, compute mutual friends, and include groupIds', async () => {
      const friendNewer = '44444444-4444-4444-4444-444444444444';
      const friendOlder = '55555555-5555-5555-5555-555555555555';
      const groupId = '66666666-6666-6666-6666-666666666666';
      let friendshipsQueryCount = 0;

      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'friendships') {
            friendshipsQueryCount++;
            if (friendshipsQueryCount === 1) {
              return {
                select: () => ({
                  or: () => ({
                    order: async () => ({
                      data: [
                        {
                          id: 'fs-new',
                          user_id_1: callerId,
                          user_id_2: friendNewer,
                          created_at: '2026-12-06T09:00:00Z',
                        },
                        {
                          id: 'fs-old',
                          user_id_1: callerId,
                          user_id_2: friendOlder,
                          created_at: '2026-12-01T09:00:00Z',
                        },
                      ],
                      error: null,
                    }),
                  }),
                }),
              };
            }
            return {
              select: () => ({
                or: async () => ({
                  data: [
                    // friendNewer and friendOlder are also friends with each other (1 mutual each)
                    { user_id_1: friendNewer, user_id_2: friendOlder },
                    { user_id_1: callerId, user_id_2: friendNewer },
                    { user_id_1: callerId, user_id_2: friendOlder },
                  ],
                  error: null,
                }),
              }),
            };
          }
          if (table === 'profiles') {
            return {
              select: () => ({
                // Return profiles in REVERSE order to verify ordering preservation
                in: async () => ({
                  data: [
                    {
                      id: friendOlder,
                      full_name: 'Older Friend',
                      first_name: 'Older',
                      last_name: 'Friend',
                      username: 'older_friend',
                      avatar_url: null,
                      bio: '',
                    },
                    {
                      id: friendNewer,
                      full_name: 'Newer Friend',
                      first_name: 'Newer',
                      last_name: 'Friend',
                      username: 'newer_friend',
                      avatar_url: null,
                      bio: '',
                    },
                  ],
                  error: null,
                }),
              }),
            };
          }
          if (table === 'friend_groups') {
            return {
              select: () => ({
                eq: async () => ({ data: [{ id: groupId }], error: null }),
              }),
            };
          }
          if (table === 'friend_group_members') {
            return {
              select: () => ({
                in: () => ({
                  in: async () => ({
                    data: [{ group_id: groupId, member_id: friendNewer }],
                    error: null,
                  }),
                }),
              }),
            };
          }
          return {};
        },
      };

      const friends = await FriendsService.listFriends(mockSupabase, callerId);
      assert.equal(friends.length, 2);
      assert.equal(friends[0].id, friendNewer);
      assert.equal(friends[1].id, friendOlder);
      assert.equal(friends[0].mutualFriendsCount, 1);
      assert.equal(friends[1].mutualFriendsCount, 1);
      assert.deepEqual(friends[0].groupIds, [groupId]);
      assert.deepEqual(friends[1].groupIds, []);
    });

    it('listFriends should surface DATABASE_ERROR if mutual friendships query fails', async () => {
      let friendshipsQueryCount = 0;
      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'friendships') {
            friendshipsQueryCount++;
            if (friendshipsQueryCount === 1) {
              return {
                select: () => ({
                  or: () => ({
                    order: async () => ({
                      data: [
                        {
                          id: 'fs-1',
                          user_id_1: callerId,
                          user_id_2: targetId,
                          created_at: '2026-12-06T09:00:00Z',
                        },
                      ],
                      error: null,
                    }),
                  }),
                }),
              };
            }
            return {
              select: () => ({
                or: async () => ({
                  data: null,
                  error: { message: 'connection reset' },
                }),
              }),
            };
          }
          if (table === 'profiles') {
            return {
              select: () => ({
                in: async () => ({
                  data: [
                    {
                      id: targetId,
                      full_name: 'Target User',
                      first_name: 'Target',
                      last_name: 'User',
                      username: 'target_user',
                      avatar_url: null,
                      bio: '',
                    },
                  ],
                  error: null,
                }),
              }),
            };
          }
          return {};
        },
      };

      await assert.rejects(
        async () => {
          await FriendsService.listFriends(mockSupabase, callerId);
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 500 &&
          err.code === 'DATABASE_ERROR'
      );
    });

    it('listFriendRequests should compute real mutualFriendsCount', async () => {
      const sharedFriendId = '77777777-7777-7777-7777-777777777777';
      let friendshipsQueryCount = 0;

      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'friend_requests') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    order: () => ({
                      range: async () => ({
                        data: [
                          {
                            id: 'req-mutual',
                            sender_id: targetId,
                            receiver_id: callerId,
                            status: 'pending',
                            created_at: '2026-12-06T08:00:00Z',
                          },
                        ],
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
                in: async () => ({
                  data: [
                    {
                      id: callerId,
                      full_name: 'Caller User',
                      first_name: 'Caller',
                      last_name: 'User',
                      username: 'caller_user',
                      avatar_url: null,
                      bio: '',
                    },
                    {
                      id: targetId,
                      full_name: 'Requester User',
                      first_name: 'Requester',
                      last_name: 'User',
                      username: 'requester_user',
                      avatar_url: null,
                      bio: 'CS Junior',
                    },
                  ],
                  error: null,
                }),
              }),
            };
          }
          if (table === 'friendships') {
            friendshipsQueryCount++;
            if (friendshipsQueryCount === 1) {
              // Caller's friends
              return {
                select: () => ({
                  or: async () => ({
                    data: [{ user_id_1: callerId, user_id_2: sharedFriendId }],
                    error: null,
                  }),
                }),
              };
            }
            // Requester's friends
            return {
              select: () => ({
                or: async () => ({
                  data: [{ user_id_1: targetId, user_id_2: sharedFriendId }],
                  error: null,
                }),
              }),
            };
          }
          return {};
        },
      };

      const requests = await FriendsService.listFriendRequests(
        mockSupabase,
        callerId,
        { direction: 'received', status: 'pending', limit: 20, offset: 0 }
      );
      assert.equal(requests.length, 1);
      assert.equal(requests[0].mutualFriendsCount, 1);
    });

    it('listBlockedUsers should preserve created_at DESC order regardless of profile query order', async () => {
      const blockedNewer = '88888888-8888-8888-8888-888888888888';
      const blockedOlder = '99999999-9999-9999-9999-999999999999';

      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'blocked_users') {
            return {
              select: () => ({
                eq: () => ({
                  order: async () => ({
                    data: [
                      {
                        blocked_id: blockedNewer,
                        created_at: '2026-12-06T09:00:00Z',
                      },
                      {
                        blocked_id: blockedOlder,
                        created_at: '2026-12-01T09:00:00Z',
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'profiles') {
            return {
              select: () => ({
                in: async () => ({
                  data: [
                    {
                      id: blockedOlder,
                      full_name: 'Older Blocked',
                      first_name: 'Older',
                      last_name: 'Blocked',
                      username: 'older_blocked',
                      avatar_url: null,
                    },
                    {
                      id: blockedNewer,
                      full_name: 'Newer Blocked',
                      first_name: 'Newer',
                      last_name: 'Blocked',
                      username: 'newer_blocked',
                      avatar_url: null,
                    },
                  ],
                  error: null,
                }),
              }),
            };
          }
          return {};
        },
      };

      const blocked = await FriendsService.listBlockedUsers(
        mockSupabase,
        callerId
      );
      assert.equal(blocked.length, 2);
      assert.equal(blocked[0].id, blockedNewer);
      assert.equal(blocked[1].id, blockedOlder);
    });

    it('sendFriendRequest should insert a fresh pending request row instead of reviving stale rows', async () => {
      let insertedPayload: any = null;
      let updateCalled = false;

      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: (_col: string, val: string) => ({
                  maybeSingle: async () => ({
                    data:
                      val === targetId
                        ? {
                            id: targetId,
                            username: 'target_user',
                            full_name: 'Target User',
                            first_name: 'Target',
                            last_name: 'User',
                            avatar_url: null,
                            bio: '',
                            notify_friend_requests: false,
                          }
                        : {
                            id: callerId,
                            username: 'caller_user',
                            full_name: 'Caller User',
                            first_name: 'Caller',
                            last_name: 'User',
                            avatar_url: null,
                          },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'blocked_users') {
            return {
              select: () => ({
                or: async () => ({ data: [], error: null }),
              }),
            };
          }
          if (table === 'friendships') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
                or: async () => ({ data: [], error: null }),
              }),
            };
          }
          if (table === 'friend_requests') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      maybeSingle: async () => ({ data: null, error: null }),
                    }),
                  }),
                }),
              }),
              update: () => {
                updateCalled = true;
                throw new Error('Should not update prior friend_requests row');
              },
              insert: (payload: any) => {
                insertedPayload = payload;
                return {
                  select: () => ({
                    single: async () => ({
                      data: {
                        id: 'fresh-req-id',
                        sender_id: callerId,
                        receiver_id: targetId,
                        status: 'pending',
                        created_at: '2026-12-06T09:05:00Z',
                      },
                      error: null,
                    }),
                  }),
                };
              },
            };
          }
          return {};
        },
      };

      const res = await FriendsService.sendFriendRequest(
        mockSupabase,
        callerId,
        { receiverId: targetId }
      );

      assert.equal(updateCalled, false);
      assert.deepEqual(insertedPayload, {
        sender_id: callerId,
        receiver_id: targetId,
        status: 'pending',
      });
      assert.equal(res.id, 'fresh-req-id');
      assert.equal(res.requestedAt, '2026-12-06T09:05:00Z');
    });

    it('acceptFriendRequest should revert request status to pending if friendship insert fails', async () => {
      const updatedStatuses: string[] = [];

      const mockSupabase: any = {
        from: (table: string) => {
          if (table === 'friend_requests') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'req-rollback',
                      sender_id: targetId,
                      receiver_id: callerId,
                      status: 'pending',
                    },
                    error: null,
                  }),
                }),
              }),
              update: (payload: any) => {
                updatedStatuses.push(payload.status);
                return {
                  eq: () => ({
                    eq: () => ({
                      eq: () => ({
                        select: () => ({
                          maybeSingle: async () => ({
                            data: {
                              id: 'req-rollback',
                              sender_id: targetId,
                              receiver_id: callerId,
                              status: payload.status,
                            },
                            error: null,
                          }),
                        }),
                        then: (resolve: any) =>
                          resolve({ data: null, error: null }),
                      }),
                    }),
                  }),
                };
              },
            };
          }
          if (table === 'blocked_users') {
            return {
              select: () => ({
                or: async () => ({ data: [], error: null }),
              }),
            };
          }
          if (table === 'friendships') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
              }),
              insert: () => ({
                select: () => ({
                  single: async () => ({
                    data: null,
                    error: { code: '50000', message: 'disk full' },
                  }),
                }),
              }),
            };
          }
          return {};
        },
      };

      await assert.rejects(
        async () => {
          await FriendsService.acceptFriendRequest(
            mockSupabase,
            callerId,
            'req-rollback'
          );
        },
        (err: any) =>
          err instanceof AppError &&
          err.statusCode === 500 &&
          err.code === 'DATABASE_ERROR'
      );

      assert.deepEqual(updatedStatuses, ['accepted', 'pending']);
    });

    it('removeFriend should clean up both users friend groups and bidirectional schedule permissions', async () => {
      const callerGroupId = 'aaaa1111-1111-1111-1111-111111111111';
      const targetGroupId = 'bbbb2222-2222-2222-2222-222222222222';
      const groupDeletes: Array<{ groupIds: string[]; memberId: string }> = [];
      let schedulePermDeleteOr = '';

      const mockClient: any = {
        from: (table: string) => {
          if (table === 'friendships') {
            return {
              delete: () => ({
                eq: () => ({
                  eq: () => ({
                    select: async () => ({
                      data: [{ id: 'fs-deleted' }],
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === 'friend_requests') {
            return {
              delete: () => ({
                or: async () => ({ error: null }),
              }),
            };
          }
          if (table === 'friend_groups') {
            return {
              select: () => ({
                eq: async (_col: string, ownerId: string) => ({
                  data:
                    ownerId === callerId ? [{ id: callerGroupId }] : [],
                  error: null,
                }),
              }),
            };
          }
          if (table === 'friend_group_members') {
            return {
              delete: () => ({
                in: (_col: string, groupIds: string[]) => ({
                  eq: async (_col2: string, memberId: string) => {
                    groupDeletes.push({ groupIds, memberId });
                    return { error: null };
                  },
                }),
              }),
            };
          }
          return {};
        },
      };

      const mockAdminClient: any = {
        from: (table: string) => {
          if (table === 'friend_groups') {
            return {
              select: () => ({
                eq: async (_col: string, ownerId: string) => ({
                  data:
                    ownerId === targetId ? [{ id: targetGroupId }] : [],
                  error: null,
                }),
              }),
            };
          }
          if (table === 'friend_group_members') {
            return {
              delete: () => ({
                in: (_col: string, groupIds: string[]) => ({
                  eq: async (_col2: string, memberId: string) => {
                    groupDeletes.push({ groupIds, memberId });
                    return { error: null };
                  },
                }),
              }),
            };
          }
          if (table === 'schedule_permissions') {
            return {
              delete: () => ({
                or: async (filter: string) => {
                  schedulePermDeleteOr = filter;
                  return { error: null };
                },
              }),
            };
          }
          return {};
        },
      };

      await FriendsService.removeFriend(
        mockClient,
        callerId,
        targetId,
        mockAdminClient
      );

      assert.deepEqual(groupDeletes, [
        { groupIds: [callerGroupId], memberId: targetId },
        { groupIds: [targetGroupId], memberId: callerId },
      ]);
      assert.equal(
        schedulePermDeleteOr,
        `and(owner_id.eq.${callerId},target_user_id.eq.${targetId}),and(owner_id.eq.${targetId},target_user_id.eq.${callerId})`
      );
    });
  });
});

describe('[BE-06] HTTP Integration - Endpoint & Route Protection Tests', () => {
  let server: ReturnType<typeof createServer>;
  let baseUrl: string;

  before(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (typeof addr === 'object' && addr !== null) {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  it('GET /api/health should return 200 OK', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.status, 'ok');
  });

  it('GET /api/friends/search should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/friends/search?q=test`);
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('GET /api/friends/discover should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/friends/discover`);
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('GET /api/friends should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/friends`);
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('GET /api/friends/requests should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/friends/requests`);
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('POST /api/friends/requests should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/friends/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        receiverId: '00000000-0000-0000-0000-000000000001',
      }),
    });
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('POST /api/friends/requests/:id/accept should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(
      `${baseUrl}/api/friends/requests/00000000-0000-0000-0000-000000000001/accept`,
      { method: 'POST' }
    );
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('POST /api/friends/requests/:id/decline should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(
      `${baseUrl}/api/friends/requests/00000000-0000-0000-0000-000000000001/decline`,
      { method: 'POST' }
    );
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('DELETE /api/friends/:friendId should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(
      `${baseUrl}/api/friends/00000000-0000-0000-0000-000000000001`,
      { method: 'DELETE' }
    );
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('POST /api/friends/block should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/friends/block`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUserId: '00000000-0000-0000-0000-000000000001',
      }),
    });
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('DELETE /api/friends/block/:userId should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(
      `${baseUrl}/api/friends/block/00000000-0000-0000-0000-000000000001`,
      { method: 'DELETE' }
    );
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('GET /api/friends/blocked should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/friends/blocked`);
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });
});
