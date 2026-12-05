import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app';
import { AppError } from '../middleware/errorHandler';
import {
  forgotPasswordSchema,
  loginSchema,
  refreshTokenSchema,
  resetPasswordSchema,
  signupSchema,
} from '../schemas/auth.schema';
import {
  AuthClients,
  AuthService,
  escapeLikePattern,
  splitFullName,
} from '../services/auth.service';

describe('[AUTH] Backend Authentication - Unit & Schema Tests', () => {
  describe('splitFullName helper', () => {
    it('should split standard first and last names cleanly', () => {
      assert.deepEqual(splitFullName('  Andrei   Manrique  '), {
        firstName: 'Andrei',
        lastName: 'Manrique',
        fullName: 'Andrei Manrique',
      });
    });

    it('should handle single-word names and multi-word last names', () => {
      assert.deepEqual(splitFullName('Madonna'), {
        firstName: 'Madonna',
        lastName: '',
        fullName: 'Madonna',
      });
      assert.deepEqual(splitFullName('Maria Clara Santos'), {
        firstName: 'Maria',
        lastName: 'Clara Santos',
        fullName: 'Maria Clara Santos',
      });
    });
  });

  describe('escapeLikePattern helper', () => {
    it('should escape SQL LIKE wildcards (%, _, \\)', () => {
      assert.equal(escapeLikePattern('john_doe'), 'john\\_doe');
      assert.equal(escapeLikePattern('100%_test\\u'), '100\\%\\_test\\\\u');
    });
  });

  describe('Auth Zod Schemas', () => {
    it('signupSchema should normalize email, require username, and validate matching passwords', () => {
      const parsed = signupSchema.parse({
        fullName: 'John Doe',
        username: 'john_doe',
        email: '  John.Doe@Example.COM ',
        password: 'Password123!',
        confirmPassword: 'Password123!',
      });
      assert.equal(parsed.email, 'john.doe@example.com');
      assert.equal(parsed.username, 'john_doe');
      assert.equal(parsed.fullName, 'John Doe');
    });

    it('signupSchema should reject invalid username, mismatched confirmPassword, and short password', () => {
      assert.throws(
        () =>
          signupSchema.parse({
            fullName: 'John Doe',
            username: 'ab',
            email: 'john@example.com',
            password: 'Password123!',
          }),
        /Username must be at least 3 characters/
      );

      assert.throws(
        () =>
          signupSchema.parse({
            fullName: 'John Doe',
            username: 'john-doe!',
            email: 'john@example.com',
            password: 'Password123!',
          }),
        /Username can only contain letters, numbers, and underscores/
      );

      assert.throws(
        () =>
          signupSchema.parse({
            fullName: 'John Doe',
            username: 'john_doe',
            email: 'john@example.com',
            password: 'Password123!',
            confirmPassword: 'DifferentPassword123!',
          }),
        /Passwords do not match/
      );

      assert.throws(
        () =>
          signupSchema.parse({
            fullName: 'John Doe',
            username: 'john_doe',
            email: 'john@example.com',
            password: 'short',
          }),
        /Password must be at least 8 characters/
      );
    });

    it('loginSchema should accept either email or username and require password', () => {
      const byEmail = loginSchema.parse({
        identifier: 'User@CNU.EDU.PH',
        password: 'secret',
      });
      assert.equal(byEmail.identifier, 'User@CNU.EDU.PH');

      const byUsername = loginSchema.parse({
        identifier: 'john_doe',
        password: 'secret',
      });
      assert.equal(byUsername.identifier, 'john_doe');

      const legacyEmailField = loginSchema.parse({
        email: 'user@example.com',
        password: 'secret',
      });
      assert.equal(legacyEmailField.identifier, 'user@example.com');

      assert.throws(
        () => loginSchema.parse({ identifier: 'bad@email', password: 'secret' }),
        /valid email address/
      );
      assert.throws(
        () => loginSchema.parse({ identifier: 'user@example.com', password: '' }),
        /Password is required/
      );
    });

    it('refreshTokenSchema, forgotPasswordSchema, and resetPasswordSchema should validate inputs', () => {
      assert.equal(
        refreshTokenSchema.parse({ refreshToken: 'abc' }).refreshToken,
        'abc'
      );
      assert.equal(
        forgotPasswordSchema.parse({ email: 'TEST@CNU.EDU.PH' }).identifier,
        'TEST@CNU.EDU.PH'
      );
      assert.equal(
        forgotPasswordSchema.parse({
          identifier: 'john_doe',
          redirectTo: 'http://localhost:8081/reset-password',
        }).redirectTo,
        'http://localhost:8081/reset-password'
      );

      const parsedReset = resetPasswordSchema.parse({
        accessToken: 'recovery-jwt',
        password: 'NewPassword123!',
        confirmPassword: 'NewPassword123!',
      });
      assert.equal(parsedReset.accessToken, 'recovery-jwt');

      assert.throws(
        () =>
          resetPasswordSchema.parse({
            password: 'NewPassword123!',
            confirmPassword: 'NewPassword123!',
          }),
        /valid password reset token is required/
      );
      assert.throws(
        () =>
          resetPasswordSchema.parse({
            accessToken: 'recovery-jwt',
            password: 'short',
          }),
        /Password must be at least 8 characters/
      );
      assert.throws(
        () =>
          resetPasswordSchema.parse({
            accessToken: 'recovery-jwt',
            password: 'NewPassword123!',
            confirmPassword: 'MismatchPassword123!',
          }),
        /Passwords do not match/
      );
    });
  });

  describe('AuthService Mock Unit Tests', () => {
    it('signup should reject duplicate email with 409 EMAIL_ALREADY_EXISTS', async () => {
      const mockClients: AuthClients = {
        anon: { auth: {} as any },
        admin: {
          auth: { admin: {} as any },
          from: () =>
            ({
              select: () => ({
                ilike: (col: string) => ({
                  maybeSingle: async () => ({
                    data: col === 'email' ? { id: 'existing-id' } : null,
                    error: null,
                  }),
                }),
              }),
            }) as any,
        },
        createUserClient: () => ({}) as any,
      };

      await assert.rejects(
        () =>
          AuthService.signup(
            {
              fullName: 'Existing User',
              username: 'existing_user',
              email: 'existing@example.com',
              password: 'Password123!',
            },
            mockClients
          ),
        (err: unknown) =>
          err instanceof AppError &&
          err.statusCode === 409 &&
          err.code === 'EMAIL_ALREADY_EXISTS'
      );
    });

    it('signup should reject taken username with 409 USERNAME_TAKEN', async () => {
      const mockClients: AuthClients = {
        anon: { auth: {} as any },
        admin: {
          auth: { admin: {} as any },
          from: () =>
            ({
              select: () => ({
                ilike: (col: string) => ({
                  maybeSingle: async () => ({
                    data: col === 'username' ? { id: 'taken-user-id' } : null,
                    error: null,
                  }),
                }),
              }),
            }) as any,
        },
        createUserClient: () => ({}) as any,
      };

      await assert.rejects(
        () =>
          AuthService.signup(
            {
              fullName: 'New User',
              username: 'taken_name',
              email: 'new@example.com',
              password: 'Password123!',
            },
            mockClients
          ),
        (err: unknown) =>
          err instanceof AppError &&
          err.statusCode === 409 &&
          err.code === 'USERNAME_TAKEN'
      );
    });

    it('signup should reject when both email and username are already taken', async () => {
      const mockClients: AuthClients = {
        anon: { auth: {} as any },
        admin: {
          auth: { admin: {} as any },
          from: () =>
            ({
              select: () => ({
                ilike: () => ({
                  maybeSingle: async () => ({
                    data: { id: 'existing-id' },
                    error: null,
                  }),
                }),
              }),
            }) as any,
        },
        createUserClient: () => ({}) as any,
      };

      await assert.rejects(
        () =>
          AuthService.signup(
            {
              fullName: 'Existing User',
              username: 'taken_name',
              email: 'existing@example.com',
              password: 'Password123!',
            },
            mockClients
          ),
        (err: unknown) =>
          err instanceof AppError &&
          err.statusCode === 409 &&
          err.code === 'EMAIL_AND_USERNAME_TAKEN'
      );
    });

    it('signup should create user, establish session, and return profile with username', async () => {
      const mockUserId = '11111111-1111-1111-1111-111111111111';
      const mockProfileRow = {
        id: mockUserId,
        first_name: 'Jane',
        last_name: 'Doe',
        full_name: 'Jane Doe',
        username: 'jane_doe',
        email: 'jane@example.com',
        avatar_url: null,
        bio: '',
        schedule_visibility: 'friends_only',
        notify_friend_requests: true,
        notify_request_accepted: true,
        notify_schedule_updates: true,
        created_at: '2026-12-03T00:00:00.000Z',
        updated_at: '2026-12-03T00:00:00.000Z',
      };

      const mockClients: AuthClients = {
        anon: {
          auth: {
            signInWithPassword: async () => ({
              data: {
                user: {
                  id: mockUserId,
                  email: 'jane@example.com',
                  created_at: '2026-12-03T00:00:00.000Z',
                },
                session: {
                  access_token: 'jwt-access-token',
                  refresh_token: 'jwt-refresh-token',
                  expires_in: 3600,
                  expires_at: 1800000000,
                  token_type: 'bearer',
                },
              },
              error: null,
            }),
          } as any,
        },
        admin: {
          auth: {
            admin: {
              createUser: async () => ({
                data: {
                  user: {
                    id: mockUserId,
                    email: 'jane@example.com',
                  },
                },
                error: null,
              }),
            } as any,
          },
          from: () =>
            ({
              select: () => ({
                ilike: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }) as any,
        },
        createUserClient: () =>
          ({
            from: (table: string) => {
              if (table === 'profiles') {
                return {
                  select: () => ({
                    eq: () => ({
                      maybeSingle: async () => ({
                        data: mockProfileRow,
                        error: null,
                      }),
                    }),
                  }),
                };
              }
              return {
                select: () => ({
                  eq: async () => ({ data: [], error: null }),
                }),
              };
            },
          }) as any,
      };

      const result = await AuthService.signup(
        {
          fullName: 'Jane Doe',
          username: 'jane_doe',
          email: 'jane@example.com',
          password: 'Password123!',
          confirmPassword: 'Password123!',
        },
        mockClients
      );

      assert.equal(result.user.id, mockUserId);
      assert.equal(result.profile.fullName, 'Jane Doe');
      assert.equal(result.profile.username, 'jane_doe');
      assert.equal(result.profile.initials, 'JD');
      assert.equal(result.session.accessToken, 'jwt-access-token');
    });

    it('login should support username lookup and sign in via resolved email', async () => {
      const mockUserId = '22222222-2222-2222-2222-222222222222';
      let capturedEmail = '';
      const mockProfileRow = {
        id: mockUserId,
        first_name: 'Jane',
        last_name: 'Doe',
        full_name: 'Jane Doe',
        username: 'jane_doe',
        email: 'jane@example.com',
        avatar_url: null,
        bio: '',
        schedule_visibility: 'friends_only',
        notify_friend_requests: true,
        notify_request_accepted: true,
        notify_schedule_updates: true,
        created_at: '2026-12-03T00:00:00.000Z',
        updated_at: '2026-12-03T00:00:00.000Z',
      };

      const mockClients: AuthClients = {
        anon: {
          auth: {
            signInWithPassword: async ({ email }: { email: string }) => {
              capturedEmail = email;
              return {
                data: {
                  user: { id: mockUserId, email },
                  session: {
                    access_token: 'jwt-access-token',
                    refresh_token: 'jwt-refresh-token',
                    expires_in: 3600,
                    token_type: 'bearer',
                  },
                },
                error: null,
              };
            },
          } as any,
        },
        admin: {
          auth: { admin: {} as any },
          from: () =>
            ({
              select: () => ({
                ilike: () => ({
                  maybeSingle: async () => ({
                    data: { email: 'jane@example.com' },
                    error: null,
                  }),
                }),
              }),
            }) as any,
        },
        createUserClient: () =>
          ({
            from: (table: string) => {
              if (table === 'profiles') {
                return {
                  select: () => ({
                    eq: () => ({
                      maybeSingle: async () => ({
                        data: mockProfileRow,
                        error: null,
                      }),
                    }),
                  }),
                };
              }
              return {
                select: () => ({
                  eq: async () => ({ data: [], error: null }),
                }),
              };
            },
          }) as any,
      };

      const result = await AuthService.login(
        { identifier: 'jane_doe', password: 'Password123!' },
        mockClients
      );

      assert.equal(capturedEmail, 'jane@example.com');
      assert.equal(result.profile.username, 'jane_doe');
      assert.equal(result.session.accessToken, 'jwt-access-token');
    });

    it('login should throw 401 INVALID_CREDENTIALS for unknown username or bad password', async () => {
      const mockClientsUnknownUser: AuthClients = {
        anon: { auth: {} as any },
        admin: {
          auth: { admin: {} as any },
          from: () =>
            ({
              select: () => ({
                ilike: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }) as any,
        },
        createUserClient: () => ({}) as any,
      };

      await assert.rejects(
        () =>
          AuthService.login(
            { identifier: 'missing_user', password: 'Password123!' },
            mockClientsUnknownUser
          ),
        (err: unknown) =>
          err instanceof AppError &&
          err.statusCode === 401 &&
          err.code === 'INVALID_CREDENTIALS'
      );

      const mockClientsBadPassword: AuthClients = {
        anon: {
          auth: {
            signInWithPassword: async () => ({
              data: { user: null, session: null },
              error: { message: 'Invalid login credentials' },
            }),
          } as any,
        },
        admin: { auth: { admin: {} as any }, from: (() => ({})) as any },
        createUserClient: () => ({}) as any,
      };

      await assert.rejects(
        () =>
          AuthService.login(
            { identifier: 'bad@example.com', password: 'wrong' },
            mockClientsBadPassword
          ),
        (err: unknown) =>
          err instanceof AppError &&
          err.statusCode === 401 &&
          err.code === 'INVALID_CREDENTIALS'
      );
    });

    it('forgotPassword should resolve username, validate redirectTo, and invoke resetPasswordForEmail', async () => {
      let capturedEmail = '';
      let capturedRedirectTo = '';

      const mockClients: AuthClients = {
        anon: {
          auth: {
            resetPasswordForEmail: async (
              email: string,
              options?: { redirectTo?: string }
            ) => {
              capturedEmail = email;
              capturedRedirectTo = options?.redirectTo || '';
              return { data: {}, error: null };
            },
          } as any,
        },
        admin: {
          auth: { admin: {} as any },
          from: () =>
            ({
              select: () => ({
                ilike: () => ({
                  maybeSingle: async () => ({
                    data: { email: 'jane@example.com' },
                    error: null,
                  }),
                }),
              }),
            }) as any,
        },
        createUserClient: () => ({}) as any,
      };

      const result = await AuthService.forgotPassword(
        'jane_doe',
        'cnufree://reset-password',
        mockClients
      );

      assert.equal(result.sent, true);
      assert.equal(capturedEmail, 'jane@example.com');
      assert.equal(capturedRedirectTo, 'cnufree://reset-password');

      // Disallowed external redirectTo should fall back to CLIENT_BASE_URL/reset-password
      await AuthService.forgotPassword(
        'jane@example.com',
        'https://evil.example.com/reset-password',
        mockClients
      );
      assert.equal(capturedRedirectTo.endsWith('/reset-password'), true);
      assert.equal(capturedRedirectTo.includes('evil.example.com'), false);
    });

    it('resetPassword should verify accessToken or tokenHash and update password', async () => {
      const updatedPasswords: Array<{ userId: string; password: string }> = [];
      let signedOutToken = '';

      const mockClients: AuthClients = {
        anon: {
          auth: {
            getUser: async (token: string) =>
              token === 'valid-recovery-jwt'
                ? { data: { user: { id: 'user-123' } }, error: null }
                : { data: { user: null }, error: { message: 'Token expired' } },
            verifyOtp: async ({ token_hash }: { token_hash: string }) =>
              token_hash === 'valid-token-hash'
                ? {
                    data: {
                      user: { id: 'user-456' },
                      session: { access_token: 'otp-session-token' },
                    },
                    error: null,
                  }
                : { data: { user: null, session: null }, error: { message: 'Invalid OTP' } },
          } as any,
        },
        admin: {
          auth: {
            admin: {
              updateUserById: async (userId: string, attrs: { password: string }) => {
                updatedPasswords.push({ userId, password: attrs.password });
                return { data: { user: { id: userId } }, error: null };
              },
              signOut: async (token: string) => {
                signedOutToken = token;
                return { error: null };
              },
            } as any,
          },
          from: (() => ({})) as any,
        },
        createUserClient: () => ({}) as any,
      };

      const byAccessToken = await AuthService.resetPassword(
        {
          accessToken: 'valid-recovery-jwt',
          password: 'NewPassword123!',
          confirmPassword: 'NewPassword123!',
        },
        mockClients
      );
      assert.equal(byAccessToken.reset, true);
      assert.deepEqual(updatedPasswords[0], {
        userId: 'user-123',
        password: 'NewPassword123!',
      });
      assert.equal(signedOutToken, 'valid-recovery-jwt');

      const byTokenHash = await AuthService.resetPassword(
        {
          tokenHash: 'valid-token-hash',
          password: 'AnotherPassword123!',
        },
        mockClients
      );
      assert.equal(byTokenHash.reset, true);
      assert.deepEqual(updatedPasswords[1], {
        userId: 'user-456',
        password: 'AnotherPassword123!',
      });

      await assert.rejects(
        () =>
          AuthService.resetPassword(
            {
              accessToken: 'expired-jwt',
              password: 'NewPassword123!',
            },
            mockClients
          ),
        (err: unknown) =>
          err instanceof AppError &&
          err.statusCode === 400 &&
          err.code === 'INVALID_RESET_TOKEN'
      );
    });
  });
});

describe('[AUTH] HTTP Integration - Endpoint Validation & Protection Tests', () => {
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

  it('POST /api/auth/signup should reject invalid payloads with 400 VALIDATION_ERROR', async () => {
    const res = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'A',
        username: 'x',
        email: 'bad-email',
        password: '123',
      }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
  });

  it('POST /api/auth/login should reject empty password with 400 VALIDATION_ERROR', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'user@example.com',
        password: '',
      }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
  });

  it('GET /api/auth/me should return 401 UNAUTHORIZED without token', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('POST /api/auth/logout should return 200 OK', async () => {
    const res = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.loggedOut, true);
  });

  it('POST /api/auth/forgot-password should reject invalid identifier with 400 VALIDATION_ERROR', async () => {
    const res = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'bad@email' }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
  });

  it('POST /api/auth/reset-password should reject missing token or weak password with 400 VALIDATION_ERROR', async () => {
    const res = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: '123' }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
  });
});
