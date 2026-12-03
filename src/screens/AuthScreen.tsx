import React, { useState } from 'react';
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

export interface AuthScreenProps {
  onLoginSuccess?: () => void;
  onBack?: () => void;
}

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
}) => {
  const [isLogin, setIsLogin] = useState(true);
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const clearFieldError = (field: keyof FormFieldErrors) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    if (errorMessage) {
      setErrorMessage(null);
    }
    if (infoMessage) {
      setInfoMessage(null);
    }
  };

  const handleModeToggle = (nextIsLogin: boolean) => {
    if (isSubmitting || isSendingReset) {
      return;
    }
    setIsLogin(nextIsLogin);
    setFieldErrors({});
    setErrorMessage(null);
    setInfoMessage(null);
    setPassword('');
    setConfirmPassword('');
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

  const handleForgotPassword = async () => {
    if (isSubmitting || isSendingReset) {
      return;
    }

    setErrorMessage(null);
    setInfoMessage(null);

    const trimmedIdentifier = loginIdentifier.trim();
    const isValidEmail =
      trimmedIdentifier.includes('@') && EMAIL_REGEX.test(trimmedIdentifier);
    const isValidUsername =
      !trimmedIdentifier.includes('@') && USERNAME_REGEX.test(trimmedIdentifier);

    if (!trimmedIdentifier || (!isValidEmail && !isValidUsername)) {
      setFieldErrors((prev) => ({
        ...prev,
        identifier:
          'Enter your email address or username above to reset your password.',
      }));
      return;
    }

    setIsSendingReset(true);
    try {
      const result = await authService.forgotPassword(trimmedIdentifier);
      if (result.success) {
        setInfoMessage(result.message);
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
            {onBack && (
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
            )}
            <Text style={styles.logoText}>CNUFREE</Text>
          </View>

          {/* Header */}
          <Text style={styles.heading}>
            {isLogin ? 'Welcome back' : 'Create Account'}
          </Text>
          <Text style={styles.subtitle}>
            {isLogin
              ? 'Sign in with your email or username.'
              : 'Join CNU Free and sync schedules with friends.'}
          </Text>

          {/* Custom Toggle */}
          <AuthToggle isLogin={isLogin} onToggle={handleModeToggle} />

          {/* Feedback Banners */}
          {!!errorMessage && (
            <View style={styles.errorBanner} accessibilityLiveRegion="polite">
              <Text style={styles.errorBannerText}>{errorMessage}</Text>
            </View>
          )}
          {!!infoMessage && (
            <View style={styles.infoBanner} accessibilityLiveRegion="polite">
              <Text style={styles.infoBannerText}>{infoMessage}</Text>
            </View>
          )}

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
              onPress={handleForgotPassword}
              disabled={isBusy}
              activeOpacity={0.7}
            >
              <Text style={styles.forgotPasswordText}>
                {isSendingReset ? 'Sending reset link...' : 'Forgot password?'}
              </Text>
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
    marginBottom: 12,
  },
  infoBannerText: {
    fontFamily: 'DMSans_500Medium',
    fontSize: 13,
    color: '#137937',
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
