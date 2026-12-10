import { API_BASE_URL } from '../config/api';
import {
  getStoredProfile,
  INITIAL_USER_PROFILE,
  updateStoredProfile,
} from '../mock/profileData';
import { UserProfileData } from '../types/profile';

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  expiresAt?: number;
  tokenType?: string;
}

export interface SignUpPayload {
  fullName: string;
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface AuthResult {
  success: boolean;
  user?: UserProfileData;
  session?: AuthSession;
  message: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

export interface ForgotPasswordResult {
  success: boolean;
  message: string;
  error?: string;
}

export interface ResetPasswordPayload {
  accessToken?: string;
  tokenHash?: string;
  password: string;
  confirmPassword: string;
}

export interface ResetPasswordResult {
  success: boolean;
  message: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

export interface SignOutResult {
  success: boolean;
  backendConfigured: boolean;
  message: string;
  error?: string;
}

export interface AuthService {
  getCurrentUser: () => UserProfileData | null;
  getAccessToken: () => string | null;
  isAuthenticated: () => boolean;
  isBackendConfigured: () => boolean;
  signIn: (identifier: string, password: string) => Promise<AuthResult>;
  signUp: (payload: SignUpPayload) => Promise<AuthResult>;
  forgotPassword: (
    identifier: string,
    redirectTo?: string
  ) => Promise<ForgotPasswordResult>;
  resetPassword: (payload: ResetPasswordPayload) => Promise<ResetPasswordResult>;
  restoreSession: () => Promise<boolean>;
  signOut: () => Promise<SignOutResult>;
  setSessionActive: (active: boolean) => void;
}

interface BackendProfilePayload {
  id: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  username?: string;
  email?: string;
  avatarUrl?: string | null;
  initials?: string;
  bio?: string;
  scheduleVisibility?: UserProfileData['scheduleVisibility'];
  selectedFriendIds?: string[];
  selectedGroupIds?: string[];
  notificationPreferences?: {
    newFriendRequests?: boolean;
    friendRequestAccepted?: boolean;
    friendsScheduleUpdates?: boolean;
    notifyFriendRequests?: boolean;
    notifyRequestAccepted?: boolean;
    notifyScheduleUpdates?: boolean;
  };
}

interface BackendAuthResponse {
  success: boolean;
  message?: string;
  data?: {
    user?: {
      id: string;
      email: string;
    };
    profile?: BackendProfilePayload | null;
    session?: AuthSession;
  };
  error?: {
    code?: string;
    message?: string;
    details?: Array<{ field?: string; message?: string }>;
  };
}

const SESSION_STORAGE_KEY = 'cnufree_auth_session_v1';

let isSessionActive = false;
let currentSession: AuthSession | null = null;
let memorySessionStore: string | null = null;

function readPersistedSession(): AuthSession | null {
  try {
    let raw: string | null = memorySessionStore;
    if (typeof window !== 'undefined' && window.localStorage) {
      raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    }
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as AuthSession;
    if (parsed && typeof parsed.accessToken === 'string' && parsed.accessToken) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writePersistedSession(session: AuthSession | null): void {
  currentSession = session;
  const serialized = session ? JSON.stringify(session) : null;
  memorySessionStore = serialized;

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (serialized) {
        window.localStorage.setItem(SESSION_STORAGE_KEY, serialized);
      } else {
        window.localStorage.removeItem(SESSION_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

function mapBackendProfile(
  profile: BackendProfilePayload | null | undefined,
  fallbackUser?: { id?: string; email?: string }
): UserProfileData {
  const firstName = (profile?.firstName || '').trim();
  const lastName = (profile?.lastName || '').trim();
  const fullName =
    (profile?.fullName || '').trim() ||
    `${firstName} ${lastName}`.trim() ||
    fallbackUser?.email?.split('@')[0] ||
    'CNU User';
  const email = (profile?.email || fallbackUser?.email || '').trim();
  const username =
    (profile?.username || '').trim() ||
    (email.split('@')[0] || 'user').replace(/[^a-zA-Z0-9_]/g, '_');

  const computedInitials =
    profile?.initials ||
    (firstName && lastName
      ? `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase()
      : fullName.slice(0, 2).toUpperCase());

  return {
    id: profile?.id || fallbackUser?.id || '',
    firstName: firstName || fullName.split(' ')[0] || '',
    lastName,
    fullName,
    username,
    email,
    avatarUrl: profile?.avatarUrl ?? undefined,
    initials: computedInitials || 'U',
    bio: profile?.bio || '',
    scheduleVisibility: profile?.scheduleVisibility || 'friends_only',
    selectedFriendIds: profile?.selectedFriendIds || [],
    selectedGroupIds: profile?.selectedGroupIds || [],
    notificationPreferences: profile?.notificationPreferences
      ? {
          newFriendRequests:
            profile.notificationPreferences.newFriendRequests ??
            profile.notificationPreferences.notifyFriendRequests ??
            true,
          friendRequestAccepted:
            profile.notificationPreferences.friendRequestAccepted ??
            profile.notificationPreferences.notifyRequestAccepted ??
            true,
          friendsScheduleUpdates:
            profile.notificationPreferences.friendsScheduleUpdates ??
            profile.notificationPreferences.notifyScheduleUpdates ??
            true,
        }
      : undefined,
  };
}

function extractFieldErrors(
  details?: Array<{ field?: string; message?: string }>
): Record<string, string> | undefined {
  if (!Array.isArray(details) || details.length === 0) {
    return undefined;
  }

  const mapped: Record<string, string> = {};
  for (const issue of details) {
    if (issue.field && issue.message && !mapped[issue.field]) {
      mapped[issue.field] = issue.message;
    }
  }
  return Object.keys(mapped).length > 0 ? mapped : undefined;
}

class AuthServiceImpl implements AuthService {
  getCurrentUser(): UserProfileData | null {
    if (!isSessionActive) {
      return null;
    }
    return getStoredProfile();
  }

  getAccessToken(): string | null {
    if (!isSessionActive || !currentSession?.accessToken) {
      return null;
    }
    return currentSession.accessToken;
  }

  isAuthenticated(): boolean {
    return isSessionActive;
  }

  isBackendConfigured(): boolean {
    return true;
  }

  setSessionActive(active: boolean): void {
    isSessionActive = active;
    if (!active) {
      writePersistedSession(null);
    }
  }

  private applyAuthenticatedSession(
    session: AuthSession,
    profilePayload: BackendProfilePayload | null | undefined,
    userFallback?: { id?: string; email?: string }
  ): UserProfileData {
    writePersistedSession(session);
    isSessionActive = true;
    const mappedProfile = mapBackendProfile(profilePayload, userFallback);
    return updateStoredProfile(mappedProfile);
  }

  async signIn(identifier: string, password: string): Promise<AuthResult> {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
      });

      const body = (await response.json()) as BackendAuthResponse;

      if (!response.ok || !body.success || !body.data?.session) {
        const fieldErrors = extractFieldErrors(body.error?.details);
        const message =
          body.error?.message ||
          body.message ||
          'Unable to sign in. Please check your credentials.';
        return {
          success: false,
          message,
          error: message,
          fieldErrors,
        };
      }

      const userProfile = this.applyAuthenticatedSession(
        body.data.session,
        body.data.profile,
        body.data.user
      );

      return {
        success: true,
        user: userProfile,
        session: body.data.session,
        message: body.message || 'Signed in successfully.',
      };
    } catch {
      const message = `Cannot connect to backend server at ${API_BASE_URL}. Please verify the backend is running.`;
      return {
        success: false,
        message,
        error: message,
      };
    }
  }

  async signUp(payload: SignUpPayload): Promise<AuthResult> {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: payload.fullName.trim(),
          username: payload.username.trim(),
          email: payload.email.trim().toLowerCase(),
          password: payload.password,
          confirmPassword: payload.confirmPassword,
        }),
      });

      const body = (await response.json()) as BackendAuthResponse;

      if (!response.ok || !body.success || !body.data?.session) {
        const fieldErrors = extractFieldErrors(body.error?.details) || {};
        const message =
          body.error?.message ||
          body.message ||
          'Unable to create account. Please review your details.';
        if (body.error?.code === 'USERNAME_TAKEN' && !fieldErrors.username) {
          fieldErrors.username = message;
        }
        if (body.error?.code === 'EMAIL_ALREADY_EXISTS' && !fieldErrors.email) {
          fieldErrors.email = message;
        }
        return {
          success: false,
          message,
          error: message,
          fieldErrors: Object.keys(fieldErrors).length > 0 ? fieldErrors : undefined,
        };
      }

      const userProfile = this.applyAuthenticatedSession(
        body.data.session,
        body.data.profile,
        body.data.user
      );

      return {
        success: true,
        user: userProfile,
        session: body.data.session,
        message: body.message || 'Account created successfully.',
      };
    } catch {
      const message = `Cannot connect to backend server at ${API_BASE_URL}. Please verify the backend is running.`;
      return {
        success: false,
        message,
        error: message,
      };
    }
  }

  async forgotPassword(
    identifier: string,
    redirectTo?: string
  ): Promise<ForgotPasswordResult> {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          identifier: identifier.trim(),
          ...(redirectTo ? { redirectTo } : {}),
        }),
      });

      const body = (await response.json()) as BackendAuthResponse;

      if (!response.ok || !body.success) {
        const message =
          body.error?.message ||
          body.message ||
          'Unable to send password reset email.';
        return {
          success: false,
          message,
          error: message,
        };
      }

      return {
        success: true,
        message:
          body.message ||
          'If an account exists for that email or username, a password reset link has been sent.',
      };
    } catch {
      const message = `Cannot connect to backend server at ${API_BASE_URL}.`;
      return {
        success: false,
        message,
        error: message,
      };
    }
  }

  async resetPassword(
    payload: ResetPasswordPayload
  ): Promise<ResetPasswordResult> {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/reset-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...(payload.accessToken ? { accessToken: payload.accessToken } : {}),
          ...(payload.tokenHash ? { tokenHash: payload.tokenHash } : {}),
          password: payload.password,
          confirmPassword: payload.confirmPassword,
        }),
      });

      const body = (await response.json()) as BackendAuthResponse;

      if (!response.ok || !body.success) {
        const fieldErrors = extractFieldErrors(body.error?.details);
        const message =
          body.error?.message ||
          body.message ||
          'Unable to reset your password. Please request a new reset link.';
        return {
          success: false,
          message,
          error: message,
          fieldErrors,
        };
      }

      return {
        success: true,
        message:
          body.message ||
          'Your password has been reset successfully. You can now sign in with your new password.',
      };
    } catch {
      const message = `Cannot connect to backend server at ${API_BASE_URL}.`;
      return {
        success: false,
        message,
        error: message,
      };
    }
  }

  async restoreSession(): Promise<boolean> {
    const saved = readPersistedSession();
    if (!saved) {
      isSessionActive = false;
      return false;
    }

    try {
      const meResponse = await fetch(`${API_BASE_URL}/auth/me`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${saved.accessToken}`,
        },
      });

      if (meResponse.ok) {
        const meBody = (await meResponse.json()) as {
          success: boolean;
          data?: {
            auth?: { userId?: string; email?: string };
            profile?: BackendProfilePayload | null;
          };
        };

        if (meBody.success && meBody.data?.auth?.userId) {
          this.applyAuthenticatedSession(saved, meBody.data.profile, {
            id: meBody.data.auth.userId,
            email: meBody.data.auth.email,
          });
          return true;
        }
      }

      if (saved.refreshToken) {
        const refreshResponse = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ refreshToken: saved.refreshToken }),
        });

        if (refreshResponse.ok) {
          const refreshBody = (await refreshResponse.json()) as BackendAuthResponse;
          if (refreshBody.success && refreshBody.data?.session) {
            this.applyAuthenticatedSession(
              refreshBody.data.session,
              refreshBody.data.profile,
              refreshBody.data.user
            );
            return true;
          }
        }
      }

      writePersistedSession(null);
      isSessionActive = false;
      return false;
    } catch {
      // Backend unreachable on startup; fall back to unauthenticated state cleanly
      isSessionActive = false;
      return false;
    }
  }

  private inFlightRefresh: Promise<boolean> | null = null;

  /**
   * Refreshes an expired access token using the stored refresh token.
   * Deduplicates concurrent refresh calls so parallel API requests share one refresh.
   */
  async refreshSession(): Promise<boolean> {
    if (this.inFlightRefresh) {
      return this.inFlightRefresh;
    }

    this.inFlightRefresh = (async () => {
      const saved = currentSession || readPersistedSession();
      if (!saved?.refreshToken) {
        return false;
      }

      try {
        const refreshResponse = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ refreshToken: saved.refreshToken }),
        });

        if (!refreshResponse.ok) {
          return false;
        }

        const refreshBody = (await refreshResponse.json()) as BackendAuthResponse;
        if (refreshBody.success && refreshBody.data?.session) {
          this.applyAuthenticatedSession(
            refreshBody.data.session,
            refreshBody.data.profile,
            refreshBody.data.user
          );
          return true;
        }

        return false;
      } catch {
        return false;
      } finally {
        this.inFlightRefresh = null;
      }
    })();

    return this.inFlightRefresh;
  }

  async signOut(): Promise<SignOutResult> {
    const token = currentSession?.accessToken;

    try {
      if (token) {
        await fetch(`${API_BASE_URL}/auth/logout`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }).catch(() => undefined);
      }

      writePersistedSession(null);
      isSessionActive = false;
      updateStoredProfile({ ...INITIAL_USER_PROFILE });

      return {
        success: true,
        backendConfigured: true,
        message: 'Successfully signed out.',
      };
    } catch (err: any) {
      writePersistedSession(null);
      isSessionActive = false;
      return {
        success: false,
        backendConfigured: true,
        message: 'Sign out failed due to an unexpected error.',
        error: err?.message || 'Unknown error during sign-out',
      };
    }
  }
}

export const authService = new AuthServiceImpl();
