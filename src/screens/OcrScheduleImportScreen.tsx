import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  Platform,
  StatusBar as RNStatusBar,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { COLORS } from '../constants/colors';
import { FONTS } from '../constants/typography';
import { QuickActionIcons } from '../components/ocr/OcrIcons';
import { OcrUploadSection } from '../components/ocr/OcrUploadSection';
import { OcrReviewTable } from '../components/ocr/OcrReviewTable';
import { OcrResultScreen } from '../components/ocr/OcrResultScreen';
import { OcrConfirmationModal } from '../components/ocr/OcrConfirmationModal';
import {
  OcrExtractedEntry,
  OcrImportStep,
  OcrConfirmationType,
  OcrScheduleImportScreenProps,
} from '../types/ocrImport';
import {
  PickedImageFile,
  scheduleService,
} from '../services/scheduleService';
import { getStoredProfile, subscribeToProfile } from '../mock/profileData';

export const OcrScheduleImportScreen: React.FC<OcrScheduleImportScreenProps> = ({
  onClose,
  onViewMySchedule,
  onBackToHome,
  onImportSuccess,
}) => {
  const [userProfile, setUserProfile] = useState(() => getStoredProfile());

  useEffect(() => {
    return subscribeToProfile(setUserProfile);
  }, []);

  // Step state: 'upload' | 'processing' | 'review' | 'success' | 'error' (PS-08)
  const [currentStep, setCurrentStep] = useState<OcrImportStep>('upload');
  const [selectedFile, setSelectedFile] = useState<PickedImageFile | null>(null);
  const [extractedEntries, setExtractedEntries] = useState<OcrExtractedEntry[]>([]);
  const [savedCount, setSavedCount] = useState<number>(0);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Confirmation modal state (PS-08)
  const [confirmationType, setConfirmationType] = useState<OcrConfirmationType>(null);

  // Error message for error state (PS-08)
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // When a real file is chosen from the user's device
  const handleFilePicked = (file: PickedImageFile) => {
    setSelectedFile(file);
    setErrorMessage(null);
    setCurrentStep('processing');
  };

  // Call real backend POST /api/ocr/import (Supabase Storage + Gemini OCR)
  useEffect(() => {
    if (currentStep !== 'processing' || !selectedFile) return;

    let isMounted = true;

    (async () => {
      try {
        const result = await scheduleService.importTimetableImage(selectedFile);

        if (!isMounted) return;

        if (!result.success || !result.isSchedule) {
          setErrorMessage(
            result.errorMessage ||
              'The uploaded picture could not be verified as a class schedule. Please upload a clear photo of your Certificate of Registration (COR) or timetable.'
          );
          setCurrentStep('error');
          return;
        }

        if (result.entries.length === 0) {
          setErrorMessage(
            'No class blocks could be detected in this timetable image. Please try a clearer, higher-resolution photo.'
          );
          setCurrentStep('error');
          return;
        }

        setExtractedEntries(result.entries);
        setCurrentStep('review');
      } catch {
        if (!isMounted) return;
        setErrorMessage(
          'An unexpected error occurred while uploading your timetable. Please try again.'
        );
        setCurrentStep('error');
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [currentStep, selectedFile]);

  // Review table actions (PS-07 -> PS-08 confirmation)
  const handleConfirmAndSavePress = () => {
    if (extractedEntries.length === 0) {
      setErrorMessage('Add at least one schedule entry before saving.');
      return;
    }
    setConfirmationType('save');
  };

  const handleDiscardImportPress = () => {
    setConfirmationType('discard');
  };

  // Confirmation modal callbacks (PS-08) — persists confirmed entries to POST /api/schedules
  const handleModalConfirm = async () => {
    if (confirmationType === 'save') {
      setConfirmationType(null);
      setIsSaving(true);

      const saveResult = await scheduleService.saveConfirmedOcrEntries(
        extractedEntries
      );

      setIsSaving(false);

      if (saveResult.savedCount === 0) {
        setErrorMessage(
          saveResult.errors[0] ||
            'Failed to save extracted schedule entries. Please verify each entry has a valid day and time range.'
        );
        setCurrentStep('error');
        return;
      }

      setSavedCount(saveResult.savedCount);
      if (onImportSuccess) {
        onImportSuccess(extractedEntries);
      }
      setCurrentStep('success');
    } else if (confirmationType === 'discard') {
      setConfirmationType(null);
      setCurrentStep('upload');
      setSelectedFile(null);
      setExtractedEntries([]);
      setErrorMessage(null);
    }
  };

  const handleModalCancel = () => {
    setConfirmationType(null);
  };

  // Error recovery (PS-08)
  const handleTryAgain = () => {
    setErrorMessage(null);
    setSelectedFile(null);
    setExtractedEntries([]);
    setCurrentStep('upload');
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* ================= BACKGROUND: PROFILE HEADER (FIGMA PS-06 / PS-07 / PS-08) ================= */}
        <View style={styles.profileBackgroundHeader}>
          {/* Avatar Circle */}
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarInitialsText}>
              {userProfile.initials || 'U'}
            </Text>
          </View>

          {/* Profile Name */}
          <Text style={styles.profileNameText}>
            {userProfile.fullName || userProfile.username || 'My Profile'}
          </Text>

          {/* 4 Decorative Quick Action Indicators (background context only) */}
          <View
            style={[styles.quickActionsRow, { opacity: 0.45 }]}
            pointerEvents="none"
            accessible={false}
          >
            {/* 1. Edit Profile */}
            <View style={styles.quickActionItem}>
              <View style={styles.quickActionCircle}>
                <QuickActionIcons.EditProfile size={18} color="#121A14" />
              </View>
              <Text style={styles.quickActionLabel}>Edit Profile</Text>
            </View>

            {/* 2. My Schedule */}
            <View style={styles.quickActionItem}>
              <View style={styles.quickActionCircle}>
                <QuickActionIcons.MySchedule size={18} color="#121A14" />
              </View>
              <Text style={styles.quickActionLabel}>My Schedule</Text>
            </View>

            {/* 3. Import Schedule (Active) */}
            <View style={styles.quickActionItem}>
              <View
                style={[
                  styles.quickActionCircle,
                  styles.quickActionCircleActive,
                ]}
              >
                <QuickActionIcons.ImportSchedule size={18} color="#121A14" />
              </View>
              <Text
                style={[
                  styles.quickActionLabel,
                  styles.quickActionLabelActive,
                ]}
              >
                Import Schedule
              </Text>
            </View>

            {/* 4. Share Link */}
            <View style={styles.quickActionItem}>
              <View style={styles.quickActionCircle}>
                <QuickActionIcons.ShareLink size={18} color="#121A14" />
              </View>
              <Text style={styles.quickActionLabel}>Share Link</Text>
            </View>
          </View>
        </View>

        {/* ================= FOREGROUND: SAGE GREEN BOTTOM SHEET (PS-06, PS-07, PS-08) ================= */}
        <View style={styles.bottomSheetCard}>
          {/* Top Center White Handle */}
          <View style={styles.sheetHandleContainer}>
            <View style={styles.sheetHandleBar} />
          </View>

          <ScrollView
            style={styles.sheetScrollView}
            contentContainerStyle={styles.sheetScrollContent}
            showsVerticalScrollIndicator={false}
          >
            {isSaving ? (
              <View style={styles.savingOverlay}>
                <ActivityIndicator size="large" color="#121A14" />
                <Text style={styles.savingText}>
                  Saving confirmed schedule blocks to your account...
                </Text>
              </View>
            ) : (
              <>
                {/* Step 1 & 2: Upload or Processing State (PS-06) */}
                {(currentStep === 'upload' || currentStep === 'processing') && (
                  <OcrUploadSection
                    isProcessing={currentStep === 'processing'}
                    uploadedFileName={selectedFile?.name || null}
                    onFilePicked={handleFilePicked}
                    onCancel={onClose}
                  />
                )}

                {/* Step 3: Review Extracted Schedule Entries (PS-07) */}
                {currentStep === 'review' && (
                  <>
                    {errorMessage && (
                      <View
                        style={{
                          backgroundColor: '#FDECEC',
                          borderColor: '#C64848',
                          borderWidth: 1,
                          borderRadius: 10,
                          paddingVertical: 10,
                          paddingHorizontal: 12,
                          marginBottom: 12,
                        }}
                      >
                        <Text
                          style={{
                            color: '#9E2424',
                            fontSize: 13,
                            fontWeight: '600',
                            textAlign: 'center',
                          }}
                        >
                          {errorMessage}
                        </Text>
                      </View>
                    )}
                    <OcrReviewTable
                      entries={extractedEntries}
                      onUpdateEntries={(nextEntries) => {
                        setExtractedEntries(nextEntries);
                        if (nextEntries.length > 0 && errorMessage) {
                          setErrorMessage(null);
                        }
                      }}
                      onConfirmAndSave={handleConfirmAndSavePress}
                      onDiscardImport={handleDiscardImportPress}
                    />
                  </>
                )}

                {/* Step 4: Success State (PS-08) */}
                {currentStep === 'success' && (
                  <OcrResultScreen
                    isSuccess={true}
                    importedCount={savedCount || extractedEntries.length}
                    onViewMySchedule={onViewMySchedule}
                    onBackToHome={() => {
                      if (onBackToHome) {
                        onBackToHome();
                      } else {
                        onClose();
                      }
                    }}
                    onTryAgain={handleTryAgain}
                    onCancel={onClose}
                  />
                )}

                {/* Step 5: Error State (PS-08) */}
                {currentStep === 'error' && (
                  <OcrResultScreen
                    isSuccess={false}
                    errorMessage={errorMessage || undefined}
                    onViewMySchedule={onViewMySchedule}
                    onBackToHome={onClose}
                    onTryAgain={handleTryAgain}
                    onCancel={onClose}
                  />
                )}
              </>
            )}
          </ScrollView>
        </View>

        {/* ================= CONFIRMATION DIALOG MODAL (PS-08) ================= */}
        <OcrConfirmationModal
          type={confirmationType}
          entriesCount={extractedEntries.length}
          onConfirm={handleModalConfirm}
          onCancel={handleModalCancel}
        />
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.cream,
    paddingTop: Platform.OS === 'android' ? RNStatusBar.currentHeight || 0 : 0,
  },
  container: {
    flex: 1,
    backgroundColor: COLORS.cream,
    justifyContent: 'space-between',
  },
  profileBackgroundHeader: {
    alignItems: 'center',
    paddingTop: 16,
    paddingHorizontal: 20,
  },
  avatarCircle: {
    width: 82,
    height: 82,
    borderRadius: 41,
    borderWidth: 3.5,
    borderColor: '#121A14',
    backgroundColor: COLORS.white,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  avatarInitialsText: {
    fontFamily: FONTS.bold,
    fontSize: 28,
    color: '#121A14',
  },
  profileNameText: {
    fontFamily: FONTS.bold,
    fontSize: 16,
    color: '#121A14',
    marginBottom: 16,
    textAlign: 'center',
  },
  quickActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '100%',
    maxWidth: 360,
    marginBottom: 10,
  },
  quickActionItem: {
    alignItems: 'center',
    width: 72,
  },
  quickActionCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#829C83',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  quickActionCircleActive: {
    backgroundColor: '#6C876D',
    borderWidth: 1.5,
    borderColor: '#344936',
  },
  quickActionLabel: {
    fontFamily: FONTS.bold,
    fontSize: 9,
    color: '#121A14',
    textAlign: 'center',
  },
  quickActionLabelActive: {
    color: '#1A5A31',
  },
  bottomSheetCard: {
    flex: 1,
    backgroundColor: '#829C83',
    borderTopLeftRadius: 36,
    borderTopRightRadius: 36,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
    marginTop: 8,
    overflow: 'hidden',
  },
  sheetHandleContainer: {
    width: '100%',
    alignItems: 'center',
    paddingTop: 12,
    paddingBottom: 8,
  },
  sheetHandleBar: {
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: COLORS.white,
  },
  sheetScrollView: {
    flexShrink: 1,
  },
  sheetScrollContent: {
    flexGrow: 1,
    paddingBottom: 24,
  },
  savingOverlay: {
    flex: 1,
    minHeight: 300,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 14,
  },
  savingText: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: '#121A14',
    textAlign: 'center',
  },
});
