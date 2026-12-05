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
import { AuthInput } from '../components/auth/AuthInput';
import { authService } from '../services/authService';
import { PasswordRecoveryLinkParams } from '../utils/passwordRecoveryUrl';

export interface ResetPasswordScreenProps {
  recoveryParams: PasswordRecoveryLinkParams;
  onResetSuccess: (message: string) => void;
  onRequestNewLink: () => void;
  onBackToSignIn: () => void;
}

interface ResetFieldErrors {
  password?: string;
  confirmPassword?: string;
}

export const ResetPasswordScreen: React.FC<ResetPasswordScreenProps> = ({
  recoveryParams,
  onResetSuccess,
  onRequestNewLink,
  onBackToSignIn,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<ResetFieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const hasValidToken = Boolean(
    recoveryParams.accessToken || recoveryParams.tokenHash
  );
  const linkErrorMessage = recoveryParams.error
    ? recoveryParams.errorDescription ||
      'Your password reset link is invalid or has expired. Please request a new one.'
    : !hasValidToken
      ? 'This password reset link is missing a valid token or has expired. Please request a new one.'
      : null;

  const clearFieldError = (field: keyof ResetFieldErrors) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    if (errorMessage) {
      setErrorMessage(null);
    }
  };

  const validate = (): boolean => {
    const errors: ResetFieldErrors = {};

    if (!password) {
      errors.password = 'New password is required.';
    } else if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    } else if (password.length > 128) {
      errors.password = 'Password cannot exceed 128 characters.';
    }

    if (!confirmPassword) {
      errors.confirmPassword = 'Please confirm your new password.';
    } else if (confirmPassword !== password) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async () => {
    if (isSubmitting || linkErrorMessage) {
      return;
    }

    setErrorMessage(null);
    if (!validate()) {
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await authService.resetPassword({
        accessToken: recoveryParams.accessToken,
        tokenHash: recoveryParams.tokenHash,
        password,
        confirmPassword,
      });

      if (!result.success) {
        if (result.fieldErrors) {
          setFieldErrors((prev) => ({
            ...prev,
            password: result.fieldErrors?.password,
            confirmPassword: result.fieldErrors?.confirmPassword,
          }));
        }
        setErrorMessage(result.error || result.message);
        return;
      }

      onResetSuccess(result.message);
    } finally {
      setIsSubmitting(false);
    }
  };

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
          {/* Top Bar */}
          <View style={styles.topBar}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={onBackToSignIn}
              disabled={isSubmitting}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Back to sign in"
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={styles.backButtonText}>‹ Sign in</Text>
            </TouchableOpacity>
            <Text style={styles.logoText}>CNUFREE</Text>
          </View>

          {/* Header */}
          <Text style={styles.heading}>Set New Password</Text>
          <Text style={styles.subtitle}>
            {linkErrorMessage
              ? 'We could not verify this password reset link.'
              : 'Choose a strong new password for your CNU Free account.'}
          </Text>

          {linkErrorMessage ? (
            <View style={styles.invalidLinkSection}>
              <View style={styles.errorBanner} accessibilityLiveRegion="polite">
                <Text style={styles.errorBannerText}>{linkErrorMessage}</Text>
              </View>

              <View style={styles.submitContainer}>
                <TouchableOpacity
                  style={styles.submitButton}
                  activeOpacity={0.8}
                  onPress={onRequestNewLink}
                  accessibilityRole="button"
                  accessibilityLabel="Request new reset link"
                >
                  <Text style={styles.submitButtonText}>Request New Link</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={onBackToSignIn}
                  style={styles.secondaryLinkButton}
                >
                  <Text style={styles.secondaryLinkText}>Back to Sign in</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <>
              {!!errorMessage && (
                <View style={styles.errorBanner} accessibilityLiveRegion="polite">
                  <Text style={styles.errorBannerText}>{errorMessage}</Text>
                </View>
              )}

              <View style={styles.formContainer}>
                <AuthInput
                  label="New Password"
                  placeholder="Min. 8 characters"
                  enablePasswordToggle
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="new-password"
                  value={password}
                  onChangeText={(text) => {
                    setPassword(text);
                    clearFieldError('password');
                  }}
                  editable={!isSubmitting}
                  error={fieldErrors.password}
                />

                <AuthInput
                  label="Confirm New Password"
                  placeholder="Re-enter new password"
                  enablePasswordToggle
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChangeText={(text) => {
                    setConfirmPassword(text);
                    clearFieldError('confirmPassword');
                  }}
                  editable={!isSubmitting}
                  error={fieldErrors.confirmPassword}
                  onSubmitEditing={handleSubmit}
                />
              </View>

              <View style={styles.submitContainer}>
                <TouchableOpacity
                  style={[
                    styles.submitButton,
                    isSubmitting && styles.submitButtonDisabled,
                  ]}
                  activeOpacity={0.8}
                  onPress={handleSubmit}
                  disabled={isSubmitting}
                  accessibilityRole="button"
                  accessibilityLabel="Update password"
                >
                  {isSubmitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.submitButtonText}>Update Password</Text>
                  )}
                </TouchableOpacity>

                {!!errorMessage && (
                  <TouchableOpacity
                    onPress={onRequestNewLink}
                    disabled={isSubmitting}
                    style={styles.secondaryLinkButton}
                  >
                    <Text style={styles.secondaryLinkText}>
                      Need a fresh link? Request a new reset link
                    </Text>
                  </TouchableOpacity>
                )}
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
    marginBottom: 6,
  },
  subtitle: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 14,
    color: '#000000',
    marginBottom: 20,
    lineHeight: 20,
  },
  invalidLinkSection: {
    marginTop: 8,
  },
  errorBanner: {
    backgroundColor: '#FADBD8',
    borderWidth: 1,
    borderColor: '#C0392B',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
  },
  errorBannerText: {
    fontFamily: 'DMSans_500Medium',
    fontSize: 13,
    color: '#9B2C2C',
    lineHeight: 19,
  },
  formContainer: {
    width: '100%',
    marginTop: 8,
    marginBottom: 24,
  },
  submitContainer: {
    alignItems: 'center',
    marginTop: 8,
  },
  submitButton: {
    backgroundColor: '#5C7057',
    width: 220,
    minHeight: 52,
    paddingVertical: 16,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  submitButtonDisabled: {
    opacity: 0.75,
  },
  submitButtonText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 16,
    color: '#FFFFFF',
  },
  secondaryLinkButton: {
    paddingVertical: 6,
  },
  secondaryLinkText: {
    fontFamily: 'DMSans_500Medium',
    fontSize: 13,
    color: '#14891A',
    textAlign: 'center',
  },
});
