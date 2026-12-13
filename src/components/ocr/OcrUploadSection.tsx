import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { COLORS } from '../../constants/colors';
import { FONTS } from '../../constants/typography';
import { UploadCloudIcon, FileUpIcon, RadialSpokeSpinner } from './OcrIcons';
import { PickedImageFile } from '../../services/scheduleService';

const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
];

const ALLOWED_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'];
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

interface OcrUploadSectionProps {
  isProcessing: boolean;
  uploadedFileName?: string | null;
  onFilePicked: (file: PickedImageFile) => void;
  onCancel: () => void;
}

export const OcrUploadSection: React.FC<OcrUploadSectionProps> = ({
  isProcessing,
  uploadedFileName,
  onFilePicked,
  onCancel,
}) => {
  const [validationError, setValidationError] = useState<string | null>(null);

  const validateSelectedFile = (
    file: Pick<File, 'name' | 'type' | 'size'>
  ): string | null => {
    if (file.size <= 0) {
      return 'The selected file is empty. Please choose a valid timetable image.';
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      return `File is too large (${sizeMb} MB). Maximum supported image size is 10 MB.`;
    }
    const extMatch = file.name.match(/\.([a-zA-Z0-9]+)$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : '';
    const mime = (file.type || '').toLowerCase();

    if (
      !ALLOWED_IMAGE_EXTENSIONS.includes(ext) ||
      (mime && !ALLOWED_IMAGE_MIME_TYPES.includes(mime))
    ) {
      return `Unsupported file format ("${file.name}"). Please upload a JPEG, PNG, WebP, or HEIC timetable image.`;
    }
    return null;
  };

  // Trigger file selection from user's device
  const handleUploadPress = async () => {
    if (isProcessing) return;
    setValidationError(null);

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept =
        'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';
      fileInput.style.display = 'none';

      const cleanupInput = () => {
        if (document.body.contains(fileInput)) {
          document.body.removeChild(fileInput);
        }
      };

      fileInput.onchange = (event: Event) => {
        const target = event.target as HTMLInputElement;
        const file = target?.files?.[0];
        cleanupInput();

        if (!file) return;

        const err = validateSelectedFile(file);
        if (err) {
          setValidationError(err);
          return;
        }

        onFilePicked({
          name: file.name,
          size: file.size,
          type: file.type || 'image/png',
          webFile: file,
        });
      };

      fileInput.oncancel = cleanupInput;

      document.body.appendChild(fileInput);
      fileInput.click();
      return;
    }

    // Native iOS / Android: use expo-image-picker if available in this build
    try {
      const dynamicRequire = (globalThis as any)?.require;
      const imagePicker =
        typeof dynamicRequire === 'function'
          ? dynamicRequire('expo-image-picker')
          : null;

      if (imagePicker?.launchImageLibraryAsync) {
        const permission =
          await imagePicker.requestMediaLibraryPermissionsAsync?.();
        if (permission && permission.granted === false) {
          setValidationError(
            'Photo library permission is required to upload a timetable image.'
          );
          return;
        }

        const result = await imagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 1,
        });

        if (result.canceled || !result.assets?.[0]) {
          return;
        }

        const asset = result.assets[0];
        const fileName =
          asset.fileName ||
          asset.uri?.split('/').pop() ||
          'timetable-upload.jpg';
        const mimeType = asset.mimeType || 'image/jpeg';
        const size = asset.fileSize ?? 1;

        const err = validateSelectedFile({
          name: fileName,
          type: mimeType,
          size,
        });
        if (err) {
          setValidationError(err);
          return;
        }

        onFilePicked({
          name: fileName,
          size,
          type: mimeType,
          uri: asset.uri,
        });
        return;
      }
    } catch {
      // Fall through to helpful native guidance when module is not bundled
    }

    setValidationError(
      'Native photo library picking requires expo-image-picker in a development build. Please upload via Expo Web or add schedule blocks manually.'
    );
  };

  return (
    <View style={styles.container}>
      {/* ================= CENTER: FILE UPLOAD ICON (IDLE) / SPINNER (UPLOADING) ================= */}
      <View style={styles.centerSpinnerArea}>
        {isProcessing ? (
          <>
            <RadialSpokeSpinner size={78} color="#121A14" isProcessing={true} />
            <Text style={styles.processingText}>
              {uploadedFileName
                ? `Uploading & extracting ${uploadedFileName} with Gemini OCR...`
                : 'Uploading & extracting schedule with Gemini OCR...'}
            </Text>
          </>
        ) : (
          <>
            <FileUpIcon size={72} color="#121A14" />
            <Text style={styles.helperText}>
              Upload a clear photo or screenshot of your timetable (JPEG, PNG, WebP, or HEIC, up to 10 MB).
            </Text>
          </>
        )}

        {validationError && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{validationError}</Text>
          </View>
        )}
      </View>

      {/* ================= BOTTOM BUTTONS (MATCH FIGMA PS-06) ================= */}
      <View style={styles.actionsContainer}>
        {/* 1. Upload your Schedule Button */}
        <TouchableOpacity
          style={[
            styles.uploadButton,
            isProcessing && styles.uploadButtonDisabled,
          ]}
          onPress={handleUploadPress}
          activeOpacity={0.85}
          disabled={isProcessing}
          accessibilityRole="button"
          accessibilityLabel={
            isProcessing
              ? 'Uploading and extracting schedule'
              : 'Upload your Schedule from device'
          }
        >
          <View style={styles.uploadButtonContent}>
            {isProcessing ? (
              <ActivityIndicator size="small" color={COLORS.white} />
            ) : (
              <UploadCloudIcon size={22} color={COLORS.white} />
            )}
            <Text style={styles.uploadButtonText}>
              {isProcessing ? 'Extracting Schedule...' : 'Upload your Schedule'}
            </Text>
          </View>
        </TouchableOpacity>

        {/* 2. Cancel Button */}
        <TouchableOpacity
          style={styles.cancelButton}
          onPress={onCancel}
          activeOpacity={0.8}
          disabled={isProcessing}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
        >
          <Text style={styles.cancelButtonText}>Cancel</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 28,
    justifyContent: 'space-between',
    minHeight: 400,
  },
  centerSpinnerArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
  },
  processingText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: '#213223',
    marginTop: 18,
    textAlign: 'center',
  },
  helperText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: '#1F3021',
    marginTop: 16,
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 10,
  },
  errorBanner: {
    marginTop: 14,
    backgroundColor: '#FDE8E8',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5989B',
    paddingHorizontal: 14,
    paddingVertical: 10,
    width: '100%',
  },
  errorBannerText: {
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    color: '#7F1D1D',
    textAlign: 'center',
    lineHeight: 17,
  },
  actionsContainer: {
    width: '100%',
    gap: 12,
  },
  uploadButton: {
    width: '100%',
    height: 50,
    backgroundColor: '#566A57',
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 2,
  },
  uploadButtonDisabled: {
    opacity: 0.8,
  },
  uploadButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  uploadButtonText: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.white,
    letterSpacing: 0.2,
  },
  cancelButton: {
    width: '100%',
    height: 50,
    backgroundColor: COLORS.white,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.08)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  cancelButtonText: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: '#121A14',
  },
});
