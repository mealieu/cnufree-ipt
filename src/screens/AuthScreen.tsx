import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  StatusBar as RNStatusBar,
} from 'react-native';
import { AuthToggle } from '../components/auth/AuthToggle';
import { AuthInput } from '../components/auth/AuthInput';
import { authService } from '../services/authService';
import { buildResetRedirectUrl } from '../utils/passwordRecoveryUrl';

export type AuthScreenMode = 'login' | 'signup' | 'forgot';

export interface AuthScreenProps {
  onLoginSuccess?: () => void;
  onBack?: () => void;
  initialMode?: AuthScreenMode;
  initialInfoMessage?: string | null;
}

const RESEND_COOLDOWN_SECONDS = 30;

interface FormFieldErrors {
  identifier?: string;
  fullName?: string;
  username?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,30}$/;

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onLoginSuccess,
  onBack,
  initialMode = 'login',
  initialInfoMessage = null,
}) => {
  const [mode, setMode] = useState<AuthScreenMode>(initialMode);
  const isLogin = mode === 'login';
  const isForgotPassword = mode === 'forgot';
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(
    initialInfoMessage
  );

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialInfoMessage) {
      setInfoMessage(initialInfoMessage);
    }
  }, [initialInfoMessage]);

  useEffect(() => {
    if (resendCooldown <= 0) {
      return;
    }

    const timer = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const clearFieldError = (field: keyof FormFieldErrors) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    if (errorMessage) {
      setErrorMessage(null);
    }
    if (infoMessage && !resetEmailSent) {
      setInfoMessage(null);
    }
  };

  const handleModeToggle = (nextIsLogin: boolean) => {
    if (isSubmitting || isSendingReset) {
      return;
    }
    setMode(nextIsLogin ? 'login' : 'signup');
    setFieldErrors({});
    setErrorMessage(null);
    setInfoMessage(null);
    setResetEmailSent(false);
    setPassword('');
    setConfirmPassword('');
  };

  const handleOpenForgotPassword = () => {
    if (isSubmitting || isSendingReset) {
      return;
    }
    setResetIdentifier(loginIdentifier.trim());
    setMode('forgot');
    setFieldErrors({});
    setErrorMessage(null);
    setInfoMessage(null);
    setResetEmailSent(false);
  };

  const handleReturnToLogin = () => {
    if (isSubmitting || isSendingReset) {
      return;
    }
    if (resetIdentifier.trim() && !loginIdentifier.trim()) {
      setLoginIdentifier(resetIdentifier.trim());
    }
    setMode('login');
    setFieldErrors({});
    setErrorMessage(null);
    setInfoMessage(null);
    setResetEmailSent(false);
  };

  const validateForm = (): boolean => {
    const errors: FormFieldErrors = {};

    if (isLogin) {
      const trimmedIdentifier = loginIdentifier.trim();
      if (!trimmedIdentifier) {
        errors.identifier = 'Email or username is required.';
      } else if (trimmedIdentifier.includes('@')) {
        if (!EMAIL_REGEX.test(trimmedIdentifier)) {
          errors.identifier = 'Please enter a valid email address.';
        }
      } else if (!USERNAME_REGEX.test(trimmedIdentifier)) {
        errors.identifier =
          'Username must be 3–30 characters (letters, numbers, underscores).';
      }
    } else {
      const trimmedName = fullName.trim();
      const trimmedUsername = username.trim();
      const trimmedEmail = email.trim();

      if (!trimmedName) {
        errors.fullName = 'Full name is required.';
      } else if (trimmedName.length < 2) {
        errors.fullName = 'Full name must be at least 2 characters.';
      }

      if (!trimmedUsername) {
        errors.username = 'Username is required.';
      } else if (trimmedUsername.length < 3) {
        errors.username = 'Username must be at least 3 characters.';
      } else if (trimmedUsername.length > 30) {
        errors.username = 'Username cannot exceed 30 characters.';
      } else if (!USERNAME_REGEX.test(trimmedUsername)) {
        errors.username =
          'Username can only contain letters, numbers, and underscores.';
      }

      if (!trimmedEmail) {
        errors.email = 'Email address is required.';
      } else if (!EMAIL_REGEX.test(trimmedEmail)) {
        errors.email = 'Please enter a valid email address.';
      }
    }

    if (!password) {
      errors.password = 'Password is required.';
    } else if (!isLogin && password.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    }

    if (!isLogin) {
      if (!confirmPassword) {
        errors.confirmPassword = 'Please confirm your password.';
      } else if (confirmPassword !== password) {
        errors.confirmPassword = 'Passwords do not match.';
      }
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async () => {
    if (isSubmitting || isSendingReset) {
      return;
    }

    setErrorMessage(null);
    setInfoMessage(null);

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);
    try {
      const result = isLogin
        ? await authService.signIn(loginIdentifier, password)
        : await authService.signUp({
            fullName,
            username,
            email,
            password,
            confirmPassword,
          });

      if (!result.success) {
        if (result.fieldErrors) {
          setFieldErrors((prev) => ({
            ...prev,
            identifier: result.fieldErrors?.identifier ?? result.fieldErrors?.email,
            fullName: result.fieldErrors?.fullName,
            username: result.fieldErrors?.username,
            email: result.fieldErrors?.email,
            password: result.fieldErrors?.password,
            confirmPassword: result.fieldErrors?.confirmPassword,
          }));
        }
        setErrorMessage(result.error || result.message);
        return;
      }

      onLoginSuccess?.();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPasswordSubmit = async () => {
    if (isSubmitting || isSendingReset || resendCooldown > 0) {
      return;
    }

    setErrorMessage(null);
    setInfoMessage(null);

    const trimmedIdentifier = resetIdentifier.trim();
    const isValidEmail =
      trimmedIdentifier.includes('@') && EMAIL_REGEX.test(trimmedIdentifier);
    const isValidUsername =
      !trimmedIdentifier.includes('@') && USERNAME_REGEX.test(trimmedIdentifier);

    if (!trimmedIdentifier) {
      setFieldErrors({
        identifier: 'Please enter your email address or username.',
      });
      return;
    }

    if (!isValidEmail && !isValidUsername) {
      setFieldErrors({
        identifier: trimmedIdentifier.includes('@')
          ? 'Please enter a valid email address.'
          : 'Username must be 3–30 characters (letters, numbers, underscores).',
      });
      return;
    }

    setFieldErrors({});
    setIsSendingReset(true);
    try {
      const result = await authService.forgotPassword(
        trimmedIdentifier,
        buildResetRedirectUrl()
      );
      if (result.success) {
        setResetEmailSent(true);
        setInfoMessage(result.message);
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
      } else {
        setErrorMessage(result.error || result.message);
      }
    } finally {
      setIsSendingReset(false);
    }
  };

  const isBusy = isSubmitting || isSendingReset;

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.container}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Top Bar with Back Button & Logo */}
          <View style={styles.topBar}>
            {isForgotPassword ? (
              <TouchableOpacity
                style={styles.backButton}
                onPress={handleReturnToLogin}
                disabled={isBusy}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Back to sign in"
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Text style={styles.backButtonText}>‹ Sign in</Text>
              </TouchableOpacity>
            ) : (
              onBack && (
                <TouchableOpacity
                  style={styles.backButton}
                  onPress={onBack}
                  disabled={isBusy}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Back to landing page"
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.backButtonText}>‹ Back</Text>
                </TouchableOpacity>
              )
            )}
            <Text style={styles.logoText}>CNUFREE</Text>
          </View>

          {/* Header */}
          <Text style={styles.heading}>
            {isForgotPassword
              ? 'Forgot Password'
              : isLogin
                ? 'Welcome back'
                : 'Create Account'}
          </Text>
          <Text style={styles.subtitle}>
            {isForgotPassword
              ? "Enter your email address or username and we'll send you a reset link."
              : isLogin
                ? 'Sign in with your email or username.'
                : 'Join CNU Free and sync schedules with friends.'}
          </Text>

          {/* Custom Toggle (hidden in Forgot Password flow) */}
          {!isForgotPassword && (
            <AuthToggle isLogin={isLogin} onToggle={handleModeToggle} />
          )}

          {/* Feedback Banners */}
          {!!errorMessage && (
            <View style={styles.errorBanner} accessibilityLiveRegion="polite">
              <Text style={styles.errorBannerText}>{errorMessage}</Text>
            </View>
          )}
          {!!infoMessage && (
            <View style={styles.infoBanner} accessibilityLiveRegion="polite">
              <Text style={styles.infoBannerText}>{infoMessage}</Text>
              {isForgotPassword && resetEmailSent && (
                <Text style={styles.infoBannerHint}>
                  Check your inbox and spam folder, then open the reset link to choose a new password.
                </Text>
              )}
            </View>
          )}

          {isForgotPassword ? (
            <>
              <View style={styles.formContainer}>
                <AuthInput
                  label="Email or Username"
                  placeholder="Name@gmail.com or username"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="username"
                  value={resetIdentifier}
                  onChangeText={(text) => {
                    setResetIdentifier(text);
                    clearFieldError('identifier');
                  }}
                  editable={!isBusy}
                  error={fieldErrors.identifier}
                  onSubmitEditing={handleForgotPasswordSubmit}
                />
              </View>

              <View style={styles.submitContainer}>
                <TouchableOpacity
                  style={[
                    styles.submitButton,
                    styles.forgotSubmitButton,
                    (isBusy || resendCooldown > 0) && styles.submitButtonDisabled,
                  ]}
                  activeOpacity={0.8}
                  onPress={handleForgotPasswordSubmit}
                  disabled={isBusy || resendCooldown > 0}
                  accessibilityRole="button"
                  accessibilityLabel="Send reset link"
                >
                  {isSendingReset ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.submitButtonText}>
                      {resendCooldown > 0
                        ? `Resend link (${resendCooldown}s)`
                        : resetEmailSent
                          ? 'Resend Reset Link'
                          : 'Send Reset Link'}
                    </Text>
                  )}
                </TouchableOpacity>

                <View style={styles.bottomLinkContainer}>
                  <Text style={styles.bottomText}>Remembered your password? </Text>
                  <TouchableOpacity
                    onPress={handleReturnToLogin}
                    disabled={isBusy}
                  >
                    <Text style={styles.bottomLinkText}>Sign in</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </>
          ) : (
            <>
              {/* Dynamic Form Fields */}
              <View style={styles.formContainer}>
                {isLogin ? (
                  <AuthInput
                    label="Email or Username"
                    placeholder="Name@gmail.com or username"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="username"
                    value={loginIdentifier}
                    onChangeText={(text) => {
                      setLoginIdentifier(text);
                      clearFieldError('identifier');
                    }}
                    editable={!isBusy}
                    error={fieldErrors.identifier}
                  />
                ) : (
                  <>
                    <AuthInput
                      label="Full Name"
                      placeholder="E.g John Doe"
                      autoCapitalize="words"
                      autoComplete="name"
                      value={fullName}
                      onChangeText={(text) => {
                        setFullName(text);
                        clearFieldError('fullName');
                      }}
                      editable={!isBusy}
                      error={fieldErrors.fullName}
                    />

                    <AuthInput
                      label="Username"
                      placeholder="E.g john_doe"
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="username"
                      value={username}
                      onChangeText={(text) => {
                        setUsername(text);
                        clearFieldError('username');
                      }}
                      editable={!isBusy}
                      error={fieldErrors.username}
                    />

                    <AuthInput
                      label="Email Address"
                      placeholder="Name@gmail.com"
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="email"
                      value={email}
                      onChangeText={(text) => {
                        setEmail(text);
                        clearFieldError('email');
                      }}
                      editable={!isBusy}
                      error={fieldErrors.email}
                    />
                  </>
                )}

                <AuthInput
                  label="Password"
                  placeholder="Min. 8 characters"
                  enablePasswordToggle
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={password}
                  onChangeText={(text) => {
                    setPassword(text);
                    clearFieldError('password');
                  }}
                  editable={!isBusy}
                  error={fieldErrors.password}
                  onSubmitEditing={isLogin ? handleSubmit : undefined}
                />

                {!isLogin && (
                  <AuthInput
                    label="Confirm password"
                    placeholder="Re-enter password"
                    enablePasswordToggle
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={confirmPassword}
                    onChangeText={(text) => {
                      setConfirmPassword(text);
                      clearFieldError('confirmPassword');
                    }}
                    editable={!isBusy}
                    error={fieldErrors.confirmPassword}
                    onSubmitEditing={handleSubmit}
                  />
                )}
              </View>

              {/* Auxiliary Links */}
              {isLogin ? (
                <TouchableOpacity
                  style={styles.forgotPasswordContainer}
                  onPress={handleOpenForgotPassword}
                  disabled={isBusy}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Forgot password"
                >
                  <Text style={styles.forgotPasswordText}>Forgot password?</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.createAccountSpacer} />
              )}

              {/* Submit Button */}
              <View style={styles.submitContainer}>
                <TouchableOpacity
                  style={[styles.submitButton, isBusy && styles.submitButtonDisabled]}
                  activeOpacity={0.8}
                  onPress={handleSubmit}
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityLabel={isLogin ? 'Login' : 'Create account'}
                >
                  {isSubmitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.submitButtonText}>
                      {isLogin ? 'Login' : 'Create account'}
                    </Text>
                  )}
                </TouchableOpacity>

                {/* Bottom Switch Link */}
                <View style={styles.bottomLinkContainer}>
                  <Text style={styles.bottomText}>
                    {isLogin ? "Don't have an account? " : 'Already have an account? '}
                  </Text>
                  <TouchableOpacity
                    onPress={() => handleModeToggle(!isLogin)}
                    disabled={isBusy}
                  >
                    <Text style={styles.bottomLinkText}>
                      {isLogin ? 'Create an account' : 'Sign in'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F4F1D8',
    paddingTop: Platform.OS === 'android' ? RNStatusBar.currentHeight || 0 : 0,
  },
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 40,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    minHeight: 36,
    marginBottom: 32,
  },
  backButton: {
    position: 'absolute',
    left: 0,
    zIndex: 10,
    paddingVertical: 6,
    paddingRight: 10,
  },
  backButtonText: {
    fontFamily: 'DMSans_500Medium',
    fontSize: 16,
    color: '#121A14',
  },
  logoText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 20,
    textAlign: 'center',
    color: '#000000',
  },
  heading: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 32,
    color: '#000000',
    marginBottom: 4,
  },
  subtitle: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 14,
    color: '#000000',
  },
  errorBanner: {
    backgroundColor: '#FADBD8',
    borderWidth: 1,
    borderColor: '#C0392B',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 14,
    marginBottom: 12,
  },
  errorBannerText: {
    fontFamily: 'DMSans_500Medium',
    fontSize: 13,
    color: '#9B2C2C',
  },
  infoBanner: {
    backgroundColor: '#D8F7E4',
    borderWidth: 1,
    borderColor: '#38C172',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 14,
    marginBottom: 12,
  },
  infoBannerText: {
    fontFamily: 'DMSans_500Medium',
    fontSize: 13,
    color: '#137937',
  },
  infoBannerHint: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 12,
    color: '#1B5E37',
    marginTop: 4,
    lineHeight: 18,
  },
  formContainer: {
    width: '100%',
    marginTop: 16,
  },
  forgotPasswordContainer: {
    alignItems: 'flex-end',
    width: '100%',
    marginBottom: 40,
    marginTop: -4,
  },
  forgotPasswordText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 13,
    color: '#14891A',
  },
  createAccountSpacer: {
    height: 20,
  },
  submitContainer: {
    alignItems: 'center',
  },
  submitButton: {
    backgroundColor: '#5C7057',
    width: 200,
    minHeight: 52,
    paddingVertical: 16,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  forgotSubmitButton: {
    width: 230,
    marginTop: 12,
  },
  submitButtonDisabled: {
    opacity: 0.75,
  },
  submitButtonText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 16,
    color: '#FFFFFF',
  },
  bottomLinkContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  bottomText: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 13,
    color: '#000000',
  },
  bottomLinkText: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 13,
    color: '#22C55E',
  },
});
