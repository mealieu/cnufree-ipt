import { Session, User } from '@supabase/supabase-js';
import { env } from '../config/env';
import {
  createUserSupabaseClient,
  supabaseAdmin,
  supabaseAnon,
  TypedSupabaseClient,
} from '../config/supabase';
import { AppError } from '../middleware/errorHandler';
import {
  LoginInput,
  ResetPasswordInput,
  SignupInput,
} from '../schemas/auth.schema';
import {
  computeInitials,
  ProfileService,
  UserProfileResponse,
} from './profile.service';

export interface AuthSessionPayload {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  expiresAt?: number;
  tokenType: string;
}

export interface AuthResponsePayload {
  user: {
    id: string;
    email: string;
    createdAt?: string;
  };
  profile: UserProfileResponse;
  session: AuthSessionPayload;
}

export function splitFullName(rawFullName: string): {
  firstName: string;
  lastName: string;
  fullName: string;
} {
  const normalized = rawFullName.trim().replace(/\s+/g, ' ');
  const parts = normalized.split(' ').filter(Boolean);
  const firstName = parts[0] || '';
  const lastName = parts.slice(1).join(' ');

  return {
    firstName,
    lastName,
    fullName: normalized,
  };
}

function formatSession(session: Session): AuthSessionPayload {
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresIn: session.expires_in,
    expiresAt: session.expires_at,
    tokenType: session.token_type || 'bearer',
  };
}

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function buildFallbackUsername(userId: string, email: string): string {
  const localPart = email.split('@')[0] || 'user';
  const sanitized = localPart
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = sanitized.length >= 3 ? sanitized.slice(0, 22) : 'user';
  const suffix = userId.replace(/-/g, '').slice(0, 6);
  return `${base}_${suffix}`;
}

export interface AuthClients {
  anon: Pick<TypedSupabaseClient, 'auth'>;
  admin: {
    auth: Pick<TypedSupabaseClient['auth'], 'admin'>;
    from: TypedSupabaseClient['from'];
  };
  createUserClient: (accessToken: string) => TypedSupabaseClient;
}

const defaultClients: AuthClients = {
  anon: supabaseAnon,
  admin: supabaseAdmin,
  createUserClient: createUserSupabaseClient,
};

export class AuthService {
  private static async loadOrEnsureProfile(
    userClient: TypedSupabaseClient,
    user: User,
    clients: AuthClients,
    nameHints?: { firstName?: string; lastName?: string; fullName?: string; username?: string }
  ): Promise<UserProfileResponse> {
    try {
      return await ProfileService.getProfileByUserId(userClient, user.id);
    } catch (err) {
      if (!(err instanceof AppError) || err.code !== 'PROFILE_NOT_FOUND') {
        throw err;
      }

      // Backfill profile if an auth.users record existed prior to trigger setup
      const meta = (user.user_metadata || {}) as Record<string, unknown>;
      const rawFull =
        nameHints?.fullName ||
        (typeof meta.full_name === 'string' ? meta.full_name : '') ||
        (typeof meta.name === 'string' ? meta.name : '') ||
        user.email?.split('@')[0] ||
        'CNU User';
      const parsed = splitFullName(rawFull);
      const firstName =
        nameHints?.firstName ||
        (typeof meta.first_name === 'string' ? meta.first_name : '') ||
        parsed.firstName;
      const lastName =
        nameHints?.lastName ||
        (typeof meta.last_name === 'string' ? meta.last_name : '') ||
        parsed.lastName;
      const email = user.email || `${user.id}@users.cnufree.local`;
      const username =
        nameHints?.username ||
        (typeof meta.username === 'string' && meta.username.trim().length >= 3
          ? meta.username.trim()
          : buildFallbackUsername(user.id, email));

      const { error: insertErr } = await clients.admin.from('profiles').insert({
        id: user.id,
        first_name: firstName,
        last_name: lastName,
        full_name: parsed.fullName,
        username,
        email,
      });

      if (insertErr && insertErr.code !== '23505') {
        throw new AppError(
          500,
          'DATABASE_ERROR',
          'Failed to initialize user profile.',
          insertErr.message
        );
      }

      return await ProfileService.getProfileByUserId(userClient, user.id);
    }
  }

  static async signup(
    input: SignupInput,
    clients: AuthClients = defaultClients
  ): Promise<AuthResponsePayload> {
    const { firstName, lastName, fullName } = splitFullName(input.fullName);

    const normalizedEmail = input.email.trim().toLowerCase();
    const trimmedUsername = input.username.trim();

    const [{ data: existingProfile, error: existingErr }, { data: existingUsername, error: usernameErr }] =
      await Promise.all([
        clients.admin
          .from('profiles')
          .select('id')
          .ilike('email', escapeLikePattern(normalizedEmail))
          .maybeSingle(),
        clients.admin
          .from('profiles')
          .select('id')
          .ilike('username', escapeLikePattern(trimmedUsername))
          .maybeSingle(),
      ]);

    if (existingErr) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        'Failed to verify email availability.',
        existingErr.message
      );
    }

    if (usernameErr) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        'Failed to verify username availability.',
        usernameErr.message
      );
    }

    if (existingProfile && existingUsername) {
      throw new AppError(
        409,
        'EMAIL_AND_USERNAME_TAKEN',
        'Both this email and username are already in use.',
        [
          { field: 'email', message: 'An account with this email already exists.' },
          {
            field: 'username',
            message: `The username "${trimmedUsername}" is already taken.`,
          },
        ]
      );
    }

    if (existingProfile) {
      throw new AppError(
        409,
        'EMAIL_ALREADY_EXISTS',
        'An account with this email already exists.',
        [{ field: 'email', message: 'An account with this email already exists.' }]
      );
    }

    if (existingUsername) {
      throw new AppError(
        409,
        'USERNAME_TAKEN',
        `The username "${trimmedUsername}" is already taken.`,
        [
          {
            field: 'username',
            message: `The username "${trimmedUsername}" is already taken.`,
          },
        ]
      );
    }

    const { data: createdData, error: createError } =
      await clients.admin.auth.admin.createUser({
        email: normalizedEmail,
        password: input.password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          first_name: firstName,
          last_name: lastName,
          username: trimmedUsername,
        },
      });

    if (createError) {
      const msg = createError.message.toLowerCase();
      if (
        msg.includes('already') ||
        msg.includes('registered') ||
        msg.includes('exists')
      ) {
        throw new AppError(
          409,
          'EMAIL_ALREADY_EXISTS',
          'An account with this email already exists.',
          [{ field: 'email', message: 'An account with this email already exists.' }]
        );
      }
      if (msg.includes('password')) {
        throw new AppError(400, 'WEAK_PASSWORD', createError.message);
      }
      throw new AppError(
        400,
        'SIGNUP_FAILED',
        createError.message || 'Unable to create account.'
      );
    }

    if (!createdData.user) {
      throw new AppError(
        500,
        'SIGNUP_FAILED',
        'Account creation did not return a user record.'
      );
    }

    const { data: signInData, error: signInError } =
      await clients.anon.auth.signInWithPassword({
        email: normalizedEmail,
        password: input.password,
      });

    if (signInError || !signInData.session || !signInData.user) {
      throw new AppError(
        500,
        'SESSION_CREATION_FAILED',
        signInError?.message ||
          'Account was created, but failed to establish a session. Please try logging in.'
      );
    }

    const userClient = clients.createUserClient(signInData.session.access_token);
    const profile = await this.loadOrEnsureProfile(
      userClient,
      signInData.user,
      clients,
      {
        firstName,
        lastName,
        fullName,
        username: trimmedUsername,
      }
    );

    // Guard against concurrent signup collision where the DB trigger appended a suffix
    if (profile.username.toLowerCase() !== trimmedUsername.toLowerCase()) {
      await clients.admin.auth.admin
        .deleteUser(createdData.user.id)
        .catch(() => undefined);
      throw new AppError(
        409,
        'USERNAME_TAKEN',
        `The username "${trimmedUsername}" is already taken.`,
        [
          {
            field: 'username',
            message: `The username "${trimmedUsername}" is already taken.`,
          },
        ]
      );
    }

    return {
      user: {
        id: signInData.user.id,
        email: signInData.user.email || normalizedEmail,
        createdAt: signInData.user.created_at,
      },
      profile,
      session: formatSession(signInData.session),
    };
  }

  static async login(
    input: LoginInput,
    clients: AuthClients = defaultClients
  ): Promise<AuthResponsePayload> {
    const rawIdentifier = input.identifier.trim();
    let loginEmail = rawIdentifier.toLowerCase();

    if (!rawIdentifier.includes('@')) {
      const { data: profileByUsername, error: lookupErr } = await clients.admin
        .from('profiles')
        .select('email')
        .ilike('username', escapeLikePattern(rawIdentifier))
        .maybeSingle();

      if (lookupErr) {
        throw new AppError(
          500,
          'DATABASE_ERROR',
          'Failed to look up account.',
          lookupErr.message
        );
      }

      if (!profileByUsername?.email) {
        throw new AppError(
          401,
          'INVALID_CREDENTIALS',
          'Invalid email/username or password.'
        );
      }

      loginEmail = profileByUsername.email.toLowerCase();
    }

    const { data, error } = await clients.anon.auth.signInWithPassword({
      email: loginEmail,
      password: input.password,
    });

    if (error || !data.session || !data.user) {
      const msg = (error?.message || '').toLowerCase();
      if (msg.includes('not confirmed')) {
        throw new AppError(
          403,
          'EMAIL_NOT_CONFIRMED',
          'Please verify your email address before signing in.'
        );
      }
      throw new AppError(
        401,
        'INVALID_CREDENTIALS',
        'Invalid email/username or password.'
      );
    }

    const userClient = clients.createUserClient(data.session.access_token);
    const profile = await this.loadOrEnsureProfile(userClient, data.user, clients);

    return {
      user: {
        id: data.user.id,
        email: data.user.email || loginEmail,
        createdAt: data.user.created_at,
      },
      profile,
      session: formatSession(data.session),
    };
  }

  static async refreshSession(
    refreshToken: string,
    clients: AuthClients = defaultClients
  ): Promise<AuthResponsePayload> {
    const { data, error } = await clients.anon.auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (error || !data.session || !data.user) {
      throw new AppError(
        401,
        'INVALID_REFRESH_TOKEN',
        'Your session has expired. Please sign in again.'
      );
    }

    const userClient = clients.createUserClient(data.session.access_token);
    const profile = await this.loadOrEnsureProfile(userClient, data.user, clients);

    return {
      user: {
        id: data.user.id,
        email: data.user.email || '',
        createdAt: data.user.created_at,
      },
      profile,
      session: formatSession(data.session),
    };
  }

  static async logout(
    accessToken?: string,
    clients: AuthClients = defaultClients
  ): Promise<{ loggedOut: boolean }> {
    if (accessToken) {
      try {
        await clients.admin.auth.admin.signOut(accessToken, 'local');
      } catch {
        // Non-fatal: client still discards local tokens cleanly
      }
    }

    return { loggedOut: true };
  }

  static resolveResetRedirectUrl(requestedRedirectTo?: string): string {
    const defaultRedirect = `${env.CLIENT_BASE_URL.replace(/\/+$/, '')}/reset-password`;
    const candidate = requestedRedirectTo?.trim();
    if (!candidate) {
      return defaultRedirect;
    }

    if (candidate === 'cnufree://reset-password') {
      return candidate;
    }

    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return defaultRedirect;
      }

      const allowedOrigins = new Set<string>([
        new URL(env.CLIENT_BASE_URL).origin,
        ...env.corsOriginsList
          .map((origin) => {
            try {
              return new URL(origin).origin;
            } catch {
              return '';
            }
          })
          .filter(Boolean),
      ]);

      if (
        allowedOrigins.has(parsed.origin) &&
        (parsed.pathname === '/reset-password' || parsed.pathname === '/')
      ) {
        return `${parsed.origin}${parsed.pathname}`;
      }
    } catch {
      // Fall back to default redirect URL
    }

    return defaultRedirect;
  }

  static async forgotPassword(
    identifier: string,
    redirectTo?: string,
    clients: AuthClients = defaultClients
  ): Promise<{ sent: boolean; message: string }> {
    const raw = identifier.trim();
    let targetEmail: string | null = raw.includes('@') ? raw.toLowerCase() : null;

    if (!targetEmail) {
      const { data: profileByUsername } = await clients.admin
        .from('profiles')
        .select('email')
        .ilike('username', escapeLikePattern(raw))
        .maybeSingle();

      targetEmail = profileByUsername?.email?.toLowerCase() || null;
    }

    if (targetEmail) {
      const resolvedRedirectTo = this.resolveResetRedirectUrl(redirectTo);
      const { error } = await clients.anon.auth.resetPasswordForEmail(
        targetEmail,
        {
          redirectTo: resolvedRedirectTo,
        }
      );

      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('rate limit') || msg.includes('too many')) {
          throw new AppError(
            429,
            'RATE_LIMITED',
            'Too many reset requests. Please wait a moment before trying again.'
          );
        }
        if (env.NODE_ENV !== 'test') {
          console.warn(
            `[AuthService.forgotPassword] Password reset email warning: ${error.message}`
          );
        }
      }
    }

    return {
      sent: true,
      message:
        'If an account exists for that email or username, a password reset link has been sent.',
    };
  }

  static async resetPassword(
    input: ResetPasswordInput,
    clients: AuthClients = defaultClients
  ): Promise<{ reset: boolean; message: string }> {
    let userId: string | null = null;
    let recoveryAccessToken: string | undefined = input.accessToken?.trim();

    if (recoveryAccessToken) {
      const { data, error } = await clients.anon.auth.getUser(
        recoveryAccessToken
      );
      if (error || !data?.user?.id) {
        throw new AppError(
          400,
          'INVALID_RESET_TOKEN',
          'Your password reset link is invalid or has expired. Please request a new one.'
        );
      }
      userId = data.user.id;
    } else if (input.tokenHash) {
      const { data, error } = await clients.anon.auth.verifyOtp({
        token_hash: input.tokenHash.trim(),
        type: 'recovery',
      });
      if (error || !data?.user?.id) {
        throw new AppError(
          400,
          'INVALID_RESET_TOKEN',
          'Your password reset link is invalid or has expired. Please request a new one.'
        );
      }
      userId = data.user.id;
      recoveryAccessToken = data.session?.access_token;
    }

    if (!userId) {
      throw new AppError(
        400,
        'INVALID_RESET_TOKEN',
        'Your password reset link is invalid or has expired. Please request a new one.'
      );
    }

    const { error: updateError } = await clients.admin.auth.admin.updateUserById(
      userId,
      {
        password: input.password,
      }
    );

    if (updateError) {
      throw new AppError(
        400,
        'PASSWORD_RESET_FAILED',
        updateError.message || 'Unable to update password. Please try again.'
      );
    }

    if (recoveryAccessToken) {
      try {
        await clients.admin.auth.admin.signOut(recoveryAccessToken, 'local');
      } catch {
        // Non-fatal: password was already updated
      }
    }

    return {
      reset: true,
      message:
        'Your password has been reset successfully. You can now sign in with your new password.',
    };
  }

  static async getMe(
    userClient: TypedSupabaseClient,
    auth: { userId: string; email?: string; role?: string }
  ): Promise<{
    auth: { userId: string; email?: string; role?: string };
    profile: UserProfileResponse | null;
  }> {
    let profile: UserProfileResponse | null = null;
    try {
      profile = await ProfileService.getProfileByUserId(userClient, auth.userId);
    } catch (err) {
      if (!(err instanceof AppError) || err.code !== 'PROFILE_NOT_FOUND') {
        throw err;
      }
    }

    return {
      auth,
      profile,
    };
  }
}

export { computeInitials };
