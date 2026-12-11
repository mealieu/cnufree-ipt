import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Share,
  Image,
  ActivityIndicator,
} from 'react-native';
import { FriendAvailability, BestWindow } from '../../types/dashboard';
import { COLORS } from '../../constants/colors';
import { FONTS } from '../../constants/typography';
import { UserAvatarSilhouette } from '../icons/NavIcons';
import {
  isFriendScheduleRestricted,
  sendAvailabilityPing,
} from '../../services/dashboardService';
import {
  formatStandardTime,
  normalizeEmbeddedTimes,
} from '../../utils/dashboardTime';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ================= FRIEND DETAIL MODAL =================
interface FriendDetailModalProps {
  friend: FriendAvailability | null;
  visible: boolean;
  onClose: () => void;
  onCompareTimetable?: (friend: FriendAvailability) => void;
}

export const FriendDetailModal: React.FC<FriendDetailModalProps> = ({
  friend,
  visible,
  onClose,
  onCompareTimetable,
}) => {
  const [pingSent, setPingSent] = useState(false);
  const [isSendingPing, setIsSendingPing] = useState(false);
  const [pingError, setPingError] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState(false);

  // [HS-13] Mounted, visibility, active-friend, and AbortController guards for in-flight ping requests
  const isMountedRef = useRef(true);
  const visibleRef = useRef(visible);
  const activeFriendIdRef = useRef<string | undefined>(friend?.id);
  const pingAbortRef = useRef<AbortController | null>(null);
  visibleRef.current = visible;
  activeFriendIdRef.current = friend?.id;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      pingAbortRef.current?.abort();
    };
  }, []);

  // Reset in-modal ping confirmation, error, and avatar fallback state whenever modal closes or friend changes
  useEffect(() => {
    pingAbortRef.current?.abort();
    setAvatarError(false);
    setIsSendingPing(false);
    setPingError(null);
    if (!visible) {
      setPingSent(false);
    }
  }, [visible, friend?.id]);

  if (!friend) return null;

  const isRestricted = isFriendScheduleRestricted(friend);
  const isLimitedAccess = !isRestricted && friend.isPrivate === true;
  const hasMissingSchedule =
    !isRestricted && (friend.hasSchedule === false || friend.hasMissingSchedule === true);
  const isUnknown =
    isRestricted ||
    hasMissingSchedule ||
    friend.status === 'unknown' ||
    (friend.status !== 'free' && friend.status !== 'busy');
  const isFree = !isUnknown && friend.status === 'free';
  const isBusy = !isUnknown && friend.status === 'busy';

  const formattedUntil =
    !isUnknown && friend.untilTime ? formatStandardTime(friend.untilTime).trim() : '';
  const formattedCurrent = friend.currentActivity
    ? normalizeEmbeddedTimes(friend.currentActivity)
    : '';
  const formattedNext = friend.nextActivity
    ? normalizeEmbeddedTimes(friend.nextActivity)
    : '';

  const displayGroups =
    friend.groupLabels && friend.groupLabels.length > 0
      ? friend.groupLabels
      : friend.groups.filter((g) => !UUID_REGEX.test(g)).map((g) => g.toUpperCase());

  const statusBadgeText = isRestricted
    ? '🔒 PRIVATE SCHEDULE'
    : hasMissingSchedule
      ? '○ NO SCHEDULE SHARED'
      : isUnknown
        ? '○ STATUS UNKNOWN'
        : isFree
          ? '● VACANT NOW'
          : '■ CURRENTLY OCCUPIED';

  const handleSendPing = async () => {
    if (isSendingPing) return;
    const targetId = friend.id;
    pingAbortRef.current?.abort();
    const controller = new AbortController();
    pingAbortRef.current = controller;

    setIsSendingPing(true);
    setPingError(null);
    try {
      await sendAvailabilityPing(targetId, undefined, controller.signal);
      if (
        !isMountedRef.current ||
        !visibleRef.current ||
        activeFriendIdRef.current !== targetId ||
        controller.signal.aborted
      ) {
        return;
      }
      setPingSent(true);
    } catch (err: any) {
      if (
        err?.name === 'AbortError' ||
        !isMountedRef.current ||
        !visibleRef.current ||
        activeFriendIdRef.current !== targetId
      ) {
        return;
      }
      setPingError(
        err?.message || 'Unable to send availability ping. Please try again.'
      );
    } finally {
      if (
        isMountedRef.current &&
        activeFriendIdRef.current === targetId &&
        !controller.signal.aborted
      ) {
        setIsSendingPing(false);
      }
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={modalStyles.overlay}>
        <View style={modalStyles.sheetContainer}>
          <View style={modalStyles.dragIndicator} />

          <View style={modalStyles.headerRow}>
            <View style={modalStyles.personHeaderLeft}>
              {friend.avatarUrl && !avatarError ? (
                <Image
                  source={{ uri: friend.avatarUrl }}
                  style={modalStyles.avatarImage}
                  onError={() => setAvatarError(true)}
                />
              ) : friend.initials ? (
                <View style={modalStyles.initialsAvatar}>
                  <Text style={modalStyles.initialsAvatarText}>
                    {friend.initials.slice(0, 2).toUpperCase()}
                  </Text>
                </View>
              ) : (
                <UserAvatarSilhouette size={48} color="#758A78" />
              )}
              <View style={modalStyles.personHeaderText}>
                <Text style={modalStyles.sheetTitle}>{friend.name}</Text>
                <Text style={modalStyles.sheetSubtitle}>
                  {displayGroups.length > 0
                    ? `Groups: ${displayGroups.join(' • ')}`
                    : friend.username
                      ? `@${friend.username.replace(/^@/, '')}`
                      : 'Connected Friend'}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={modalStyles.closeButton}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Close friend details"
            >
              <Text style={modalStyles.closeButtonText}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={modalStyles.detailCard}>
            <View style={modalStyles.statusRow}>
              <View
                style={[
                  modalStyles.statusBadgeMini,
                  isFree && modalStyles.badgeVacantMini,
                  isBusy && modalStyles.badgeBusyMini,
                  isUnknown && modalStyles.badgeUnknownMini,
                ]}
              >
                <Text
                  style={[
                    modalStyles.badgeTextMini,
                    isFree && modalStyles.textVacantMini,
                    isBusy && modalStyles.textBusyMini,
                    isUnknown && modalStyles.textUnknownMini,
                  ]}
                >
                  {statusBadgeText}
                </Text>
              </View>

              {formattedUntil.length > 0 && (
                <Text style={modalStyles.untilText}>Until {formattedUntil}</Text>
              )}
            </View>

            {isRestricted && (
              <View style={modalStyles.privacyInfoBox}>
                <Text style={modalStyles.privacyInfoText}>
                  {friend.privacyNotice ||
                    "This friend's schedule visibility is set to private, so individual class blocks cannot be viewed or compared."}
                </Text>
              </View>
            )}

            {isLimitedAccess && (
              <View style={modalStyles.privacyInfoBox}>
                <Text style={modalStyles.privacyInfoText}>
                  You can see busy and free times; class titles and rooms are hidden.
                </Text>
              </View>
            )}

            {hasMissingSchedule && (
              <View style={modalStyles.privacyInfoBox}>
                <Text style={modalStyles.privacyInfoText}>
                  {friend.name.split(' ')[0]} has not added any schedule entries yet.
                </Text>
              </View>
            )}

            {!isRestricted && formattedCurrent.length > 0 && (
              <View style={modalStyles.infoBlock}>
                <Text style={modalStyles.infoLabel}>Current Activity</Text>
                <Text style={modalStyles.infoValue}>{formattedCurrent}</Text>
              </View>
            )}

            {!isRestricted && formattedNext.length > 0 && (
              <View style={modalStyles.infoBlock}>
                <Text style={modalStyles.infoLabel}>Next Scheduled Slot</Text>
                <Text style={modalStyles.infoValue}>{formattedNext}</Text>
              </View>
            )}

            {!isRestricted && !isLimitedAccess && friend.scheduleNotes && (
              <View style={modalStyles.infoBlock}>
                <Text style={modalStyles.infoLabel}>Note</Text>
                <Text style={modalStyles.infoValue}>{friend.scheduleNotes}</Text>
              </View>
            )}
          </View>

          {pingError && (
            <View style={modalStyles.errorBanner}>
              <Text style={modalStyles.errorBannerText}>{pingError}</Text>
            </View>
          )}

          {pingSent && (
            <View style={modalStyles.feedbackBanner}>
              <Text style={modalStyles.feedbackBannerText}>
                ✓ Availability ping sent to {friend.name.split(' ')[0]}! They’ll receive a notification.
              </Text>
            </View>
          )}

          <View style={modalStyles.actionButtonsRow}>
            {!isRestricted && (
              <TouchableOpacity
                style={modalStyles.secondaryButton}
                onPress={() => {
                  onClose();
                  onCompareTimetable?.(friend);
                }}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={`Compare schedules with ${friend.name}`}
              >
                <Text style={modalStyles.secondaryButtonText}>Compare Schedules</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                modalStyles.primaryActionButton,
                pingSent && modalStyles.primaryActionButtonSent,
                isSendingPing && modalStyles.primaryActionButtonDisabled,
              ]}
              onPress={pingSent ? onClose : handleSendPing}
              disabled={isSendingPing}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={pingSent ? 'Done' : `Send availability ping to ${friend.name}`}
            >
              {isSendingPing ? (
                <ActivityIndicator size="small" color={COLORS.white} />
              ) : (
                <Text style={modalStyles.primaryActionButtonText}>
                  {pingSent ? 'Done' : 'Send Ping'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

// ================= BEST WINDOW MODAL =================
interface BestWindowModalProps {
  bestWindow: BestWindow | null;
  visible: boolean;
  onClose: () => void;
  onOpenSharedSchedule?: (window: BestWindow) => void;
}

export const BestWindowModal: React.FC<BestWindowModalProps> = ({
  bestWindow,
  visible,
  onClose,
  onOpenSharedSchedule,
}) => {
  const [proposalStatus, setProposalStatus] = useState<'idle' | 'copied' | 'shared'>('idle');
  const [proposalError, setProposalError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setProposalStatus('idle');
      setProposalError(null);
    }
  }, [visible, bestWindow?.timeRange]);

  if (!bestWindow) return null;

  const formattedRange = normalizeEmbeddedTimes(bestWindow.timeRange);

  const handlePropose = async () => {
    const summaryText = `Hey! Let's meet up during ${formattedRange} (${bestWindow.description}). Suggested plan: ${bestWindow.suggestedActivity}`;
    setProposalError(null);

    // [HS-14] Only mark copied/shared when clipboard write or Share.share actually succeeds
    if (Platform.OS === 'web') {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(summaryText);
          setProposalStatus('copied');
          return;
        }
      } catch {
        // Fall through to inline error message
      }
      setProposalError('Unable to copy to clipboard in this browser. You can open the Shared Tab instead.');
      return;
    }

    try {
      const result = await Share.share({ message: summaryText });
      if (result.action !== Share.dismissedAction) {
        setProposalStatus('shared');
      }
    } catch {
      setProposalError('Unable to open the share sheet right now. Please try again.');
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={modalStyles.overlay}>
        <View style={modalStyles.sheetContainer}>
          <View style={modalStyles.dragIndicator} />

          <View style={modalStyles.headerRow}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={modalStyles.sheetEyebrow}>RECOMMENDED WINDOW</Text>
              <Text style={modalStyles.sheetTitle}>{formattedRange}</Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={modalStyles.closeButton}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Close recommended window modal"
            >
              <Text style={modalStyles.closeButtonText}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={modalStyles.detailCard}>
            <Text style={modalStyles.windowHeadline}>
              {bestWindow.freeCount} people have zero conflicting classes:
            </Text>
            <Text style={modalStyles.windowDescription}>
              {bestWindow.description}
            </Text>

            <View style={modalStyles.suggestedBox}>
              <Text style={modalStyles.suggestedBoxLabel}>💡 Suggested Plan</Text>
              <Text style={modalStyles.suggestedBoxText}>
                {bestWindow.suggestedActivity}
              </Text>
            </View>
          </View>

          {proposalStatus !== 'idle' && (
            <View style={modalStyles.feedbackBanner}>
              <Text style={modalStyles.feedbackBannerText}>
                {proposalStatus === 'copied'
                  ? `✓ Proposal copied (${formattedRange})! Paste it in chat or open the Shared Calendar below.`
                  : `✓ Proposal ready for ${formattedRange}!`}
              </Text>
            </View>
          )}

          {proposalError && (
            <View
              style={[
                modalStyles.feedbackBanner,
                { backgroundColor: '#FDECEC', borderColor: '#C64848' },
              ]}
            >
              <Text style={[modalStyles.feedbackBannerText, { color: '#9E2424' }]}>
                {proposalError}
              </Text>
            </View>
          )}

          <View style={modalStyles.actionButtonsRow}>
            {onOpenSharedSchedule && (
              <TouchableOpacity
                style={modalStyles.secondaryButton}
                onPress={() => {
                  onClose();
                  onOpenSharedSchedule(bestWindow);
                }}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Open Shared Schedule calendar"
              >
                <Text style={modalStyles.secondaryButtonText}>Open Shared Tab</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={modalStyles.primaryActionButton}
              onPress={handlePropose}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Propose best window to friends"
            >
              <Text style={modalStyles.primaryActionButtonText}>
                {proposalStatus === 'idle'
                  ? 'Propose to Friends'
                  : proposalStatus === 'shared'
                    ? 'Share Proposal Again'
                    : 'Copy Proposal Again'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const modalStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: COLORS.cream,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 30,
    maxHeight: '84%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 10,
  },
  dragIndicator: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#BAC5B6',
    alignSelf: 'center',
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  personHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 10,
  },
  personHeaderText: {
    marginLeft: 12,
    flex: 1,
  },
  avatarImage: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: COLORS.avatarCircleBorder,
  },
  initialsAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.avatarCircleBg,
    borderWidth: 1.5,
    borderColor: COLORS.avatarCircleBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initialsAvatarText: {
    fontFamily: FONTS.bold,
    fontSize: 16,
    color: COLORS.darkGreen,
  },
  sheetEyebrow: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: '#344E3B',
    letterSpacing: 0.8,
  },
  sheetTitle: {
    fontFamily: FONTS.bold,
    fontSize: 20,
    color: '#121D15',
  },
  sheetSubtitle: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: '#4B6050',
    marginTop: 2,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#E2E8D8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonText: {
    fontFamily: FONTS.bold,
    fontSize: 14,
    color: '#26382C',
  },
  statusBadgeMini: {
    borderRadius: 8,
    paddingVertical: 3,
    paddingHorizontal: 9,
    alignSelf: 'flex-start',
  },
  badgeVacantMini: {
    backgroundColor: COLORS.vacantBadgeBg,
    borderWidth: 1,
    borderColor: COLORS.vacantBadgeBorder,
  },
  badgeBusyMini: {
    backgroundColor: COLORS.busyBadgeBg,
    borderWidth: 1,
    borderColor: COLORS.busyBadgeBorder,
  },
  badgeUnknownMini: {
    backgroundColor: '#E2E8DE',
    borderWidth: 1,
    borderColor: '#97A89B',
  },
  badgeTextMini: {
    fontFamily: FONTS.bold,
    fontSize: 10,
  },
  textVacantMini: {
    color: COLORS.vacantBadgeText,
  },
  textBusyMini: {
    color: COLORS.busyBadgeText,
  },
  textUnknownMini: {
    color: '#3B4E3E',
  },
  detailCard: {
    backgroundColor: COLORS.sageCardBg,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.sageCardBorder,
  },
  statusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  untilText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: '#131F16',
  },
  privacyInfoBox: {
    marginTop: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(35, 50, 38, 0.14)',
  },
  privacyInfoText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: '#243629',
    lineHeight: 18,
  },
  infoBlock: {
    marginTop: 10,
  },
  infoLabel: {
    fontFamily: FONTS.medium,
    fontSize: 11,
    color: '#283E2F',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  infoValue: {
    fontFamily: FONTS.bold,
    fontSize: 14,
    color: '#0E1711',
    marginTop: 2,
  },
  feedbackBanner: {
    backgroundColor: '#DFEFE3',
    borderWidth: 1,
    borderColor: '#5B9A6D',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  feedbackBannerText: {
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    color: '#173A22',
    lineHeight: 17,
  },
  errorBanner: {
    backgroundColor: '#F6E9E7',
    borderWidth: 1,
    borderColor: '#DDA8A3',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  errorBannerText: {
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    color: '#642420',
    lineHeight: 17,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryButton: {
    flex: 1,
    backgroundColor: '#E1E9D7',
    borderWidth: 1,
    borderColor: '#38533F',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: '#182C1E',
    textAlign: 'center',
  },
  primaryActionButton: {
    flex: 1,
    backgroundColor: COLORS.darkGreen,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionButtonSent: {
    backgroundColor: '#38533F',
  },
  primaryActionButtonDisabled: {
    opacity: 0.7,
  },
  primaryActionButtonText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.white,
    textAlign: 'center',
  },
  windowHeadline: {
    fontFamily: FONTS.bold,
    fontSize: 14.5,
    color: '#101B13',
    marginBottom: 4,
  },
  windowDescription: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: '#213024',
    marginBottom: 12,
  },
  suggestedBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.4)',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(35, 50, 38, 0.15)',
  },
  suggestedBoxLabel: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: '#162C1D',
    marginBottom: 3,
  },
  suggestedBoxText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: '#213326',
    lineHeight: 18,
  },
});
