import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { styles } from '../../styles/ProfileComponents.styles';

export interface DeleteAccountConfirmModalProps {
  visible: boolean;
  username?: string;
  isSubmitting?: boolean;
  errorMessage?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Cross-platform (Web, iOS, Android) permanent account deletion confirmation dialog.
 * Replaces Alert.alert (which is a no-op on React Native Web).
 */
export const DeleteAccountConfirmModal: React.FC<DeleteAccountConfirmModalProps> = ({
  visible,
  username,
  isSubmitting = false,
  errorMessage = null,
  onConfirm,
  onCancel,
}) => {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={isSubmitting ? undefined : onCancel}
    >
      <View style={styles.modalOverlay}>
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={isSubmitting ? undefined : onCancel}
          accessibilityLabel="Dismiss delete account confirmation"
        />

        <View style={styles.dialogCard}>
          <Text style={[styles.dialogTitle, { color: '#7F1D1D' }]}>
            Delete Account
          </Text>
          <Text style={styles.dialogDescription}>
            Are you sure you want to permanently delete your CNU Free account
            {username ? ` (@${username})` : ''}? All of your schedules,
            friendships, groups, notifications, and shared links will be
            permanently erased. This action cannot be undone.
          </Text>

          {errorMessage && (
            <View
              style={[
                styles.dialogNoticeBox,
                { backgroundColor: '#FDE8E8', borderColor: '#E5989B' },
              ]}
            >
              <Text style={[styles.dialogNoticeText, { color: '#7F1D1D' }]}>
                {errorMessage}
              </Text>
            </View>
          )}

          <View style={styles.dialogButtonRow}>
            <TouchableOpacity
              style={styles.dialogCancelBtn}
              onPress={onCancel}
              disabled={isSubmitting}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Cancel account deletion"
            >
              <Text style={styles.dialogCancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.dialogConfirmBtn,
                { backgroundColor: '#991B1B' },
              ]}
              onPress={onConfirm}
              disabled={isSubmitting}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Confirm permanent account deletion"
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.dialogConfirmBtnText}>Delete Account</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};
