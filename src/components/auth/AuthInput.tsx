import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TextInputProps,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';

interface AuthInputProps extends TextInputProps {
  label: string;
  error?: string;
  enablePasswordToggle?: boolean;
}

export const AuthInput: React.FC<AuthInputProps> = ({
  label,
  error,
  enablePasswordToggle = false,
  secureTextEntry,
  value,
  style,
  ...props
}) => {
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  const isSecure = enablePasswordToggle
    ? !isPasswordVisible
    : Boolean(secureTextEntry);

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputWrapper, error ? styles.inputWrapperError : null]}>
        <TextInput
          style={[
            styles.input,
            value ? styles.inputFilled : styles.inputPlaceholder,
            enablePasswordToggle ? styles.inputWithToggle : null,
            style,
          ]}
          placeholderTextColor="#4A5549"
          value={value}
          secureTextEntry={isSecure}
          {...props}
        />
        {enablePasswordToggle && (
          <TouchableOpacity
            style={styles.toggleButton}
            onPress={() => setIsPasswordVisible((prev) => !prev)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={isPasswordVisible ? `Hide ${label}` : `Show ${label}`}
          >
            <Text style={styles.toggleText}>
              {isPasswordVisible ? 'Hide' : 'Show'}
            </Text>
          </TouchableOpacity>
        )}
      </View>
      {!!error && <Text style={styles.errorText}>{error}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
    width: '100%',
  },
  label: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 13,
    color: '#000000',
    marginBottom: 8,
    marginLeft: 4,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(34, 197, 94, 0.25)',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  inputWrapperError: {
    borderColor: '#C0392B',
  },
  input: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontFamily: 'DMSans_400Regular',
    fontSize: 13,
    color: '#000000',
  },
  inputPlaceholder: {
    fontFamily: 'DMSans_400Regular_Italic',
  },
  inputFilled: {
    fontFamily: 'DMSans_400Regular',
  },
  inputWithToggle: {
    paddingRight: 8,
  },
  toggleButton: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  toggleText: {
    fontFamily: 'DMSans_500Medium',
    fontSize: 12,
    color: '#1C1F1B',
  },
  errorText: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 12,
    color: '#C0392B',
    marginTop: 5,
    marginLeft: 4,
  },
});
