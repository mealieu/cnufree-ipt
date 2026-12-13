import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Platform,
  ActivityIndicator,
  Share,
} from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { styles } from '../../styles/ProfileModals.styles';
import {
  SharedLinkPermission,
  SharedLinkExpiration,
  SharedLinkConfig,
} from '../../types/profile';
import {
  buildProfileShareUrl,
  resolveProductionAppBaseUrl,
  resolvePublicAppBaseUrl,
} from '../../config/api';
import {
  profileService,
  SharedLinkRecord,
} from '../../services/profileService';

export type { SharedLinkPermission, SharedLinkExpiration, SharedLinkConfig };

export interface SharedLinksModalProps {
  visible: boolean;
  username: string;
  initialConfig?: Partial<SharedLinkConfig>;
  onClose: () => void;
  onSave?: (config: SharedLinkConfig, generatedUrl?: string) => void;
}

const EXPIRATION_OPTIONS: { id: SharedLinkExpiration; label: string; sub: string }[] = [
  { id: '1_hour', label: '1 hour', sub: 'Expires 1 hour after creation' },
  { id: '24_hours', label: '24 hours', sub: 'Expires in 1 day' },
  { id: '7_days', label: '7 days', sub: 'Expires in 1 week (Recommended)' },
  { id: '30_days', label: '30 days', sub: 'Expires in 1 month' },
  { id: 'never', label: 'Never / No auto-expiry', sub: 'Valid until revoked' },
];

const PRESET_HOURS = [
  { label: 'Campus Hours', start: '07:00 AM', end: '06:00 PM' },
  { label: 'Morning Only', start: '08:00 AM', end: '12:00 PM' },
  { label: 'Afternoon', start: '01:00 PM', end: '05:00 PM' },
];

const WEEK_DAYS = ['M', 'T', 'W', 'Th', 'F', 'Sa', 'Su'];

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      navigator.clipboard?.writeText
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback on web
  }

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }

  return false;
}

function formatPermissionLabel(perm: SharedLinkPermission): string {
  if (perm === 'full_schedule') return 'Full Schedule';
  if (perm === 'free_busy_only') return 'Free/Busy Only';
  return 'Specific Hours';
}

function formatExpiryShort(iso: string): string {
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return 'Active';
  if (dt.getFullYear() >= 2090) return 'No expiry';
  return `Expires ${dt.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })}`;
}

export const SharedLinksModal: React.FC<SharedLinksModalProps> = ({
  visible,
  username,
  initialConfig,
  onClose,
  onSave,
}) => {
  const [copiedTarget, setCopiedTarget] = useState<'profile' | 'schedule' | null>(null);
  const [permission, setPermission] = useState<SharedLinkPermission>(
    initialConfig?.permission || 'full_schedule'
  );
  const [expiration, setExpiration] = useState<SharedLinkExpiration>(
    initialConfig?.expiration || '7_days'
  );
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // Specific hours configuration state
  const [startHour, setStartHour] = useState(
    initialConfig?.specificHours?.startHour || '08:00 AM'
  );
  const [endHour, setEndHour] = useState(
    initialConfig?.specificHours?.endHour || '05:00 PM'
  );
  const [selectedDays, setSelectedDays] = useState<string[]>(
    initialConfig?.specificHours?.days || ['M', 'T', 'W', 'Th', 'F']
  );

  // Backend share links state
  const [existingLinks, setExistingLinks] = useState<SharedLinkRecord[]>([]);
  const [isLoadingLinks, setIsLoadingLinks] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [generatedScheduleUrl, setGeneratedScheduleUrl] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadExistingLinks = useCallback(async () => {
    setIsLoadingLinks(true);
    const res = await profileService.listShareLinks();
    setIsLoadingLinks(false);
    if (res.success) {
      setExistingLinks(res.links.filter((l) => l.status === 'active'));
    } else if (res.error) {
      setStatusMessage({ type: 'error', text: res.error });
    }
  }, []);

  // Synchronize state when modal opens
  useEffect(() => {
    if (visible) {
      setCopiedTarget(null);
      setIsDropdownOpen(false);
      setStatusMessage(null);
      setGeneratedScheduleUrl(null);
      if (initialConfig?.permission) setPermission(initialConfig.permission);
      if (initialConfig?.expiration) setExpiration(initialConfig.expiration);
      if (initialConfig?.specificHours?.startHour) {
        setStartHour(initialConfig.specificHours.startHour);
      }
      if (initialConfig?.specificHours?.endHour) {
        setEndHour(initialConfig.specificHours.endHour);
      }
      if (initialConfig?.specificHours?.days) {
        setSelectedDays(initialConfig.specificHours.days);
      }
      loadExistingLinks();
    }
  }, [visible, initialConfig, loadExistingLinks]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const cleanUsername = (username || '').trim().replace(/^@+/, '');
  const hasValidUsername = cleanUsername.length > 0;
  const profileShareUrl = hasValidUsername
    ? buildProfileShareUrl(cleanUsername, false)
    : '';
  const productionProfileUrl = hasValidUsername
    ? buildProfileShareUrl(cleanUsername, true)
    : '';
  const isLocalHostOrigin =
    resolvePublicAppBaseUrl() !== resolveProductionAppBaseUrl();

  const triggerCopiedIndicator = (target: 'profile' | 'schedule') => {
    setCopiedTarget(target);
    if (copiedTimerRef.current) {
      clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = setTimeout(() => {
      setCopiedTarget(null);
    }, 2400);
  };

  const handleCopyUrl = async (url: string, target: 'profile' | 'schedule') => {
    if (!url) {
      setStatusMessage({
        type: 'error',
        text: 'Set a username in Edit Profile to generate your public profile link.',
      });
      return;
    }
    const ok = await copyTextToClipboard(url);
    triggerCopiedIndicator(target);
    setStatusMessage({
      type: 'success',
      text: ok
        ? 'Link copied to clipboard!'
        : 'Link ready — copy it from the box above.',
    });
  };

  const handleShareUrl = async (url: string, title: string) => {
    if (!url) return;
    try {
      if (
        Platform.OS === 'web' &&
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function'
      ) {
        await navigator.share({
          title,
          text: `View my CNUFree schedule: ${url}`,
          url,
        });
        return;
      }
      if (Platform.OS !== 'web') {
        await Share.share({
          title,
          message: `View my CNUFree schedule: ${url}`,
          url,
        });
        return;
      }
    } catch {
      // User dismissed share sheet or share API blocked; fall back to copy
    }
    await handleCopyUrl(url, url === profileShareUrl ? 'profile' : 'schedule');
  };

  const handleToggleDay = (day: string) => {
    setSelectedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleApplyPreset = (preset: { start: string; end: string }) => {
    setStartHour(preset.start);
    setEndHour(preset.end);
  };

  const handleGenerateScheduleLink = async () => {
    if (permission === 'specific_hours') {
      if (!startHour.trim() || !endHour.trim()) {
        setStatusMessage({
          type: 'error',
          text: 'Please provide both a start hour and end hour.',
        });
        return;
      }
      if (selectedDays.length === 0) {
        setStatusMessage({
          type: 'error',
          text: 'Please select at least one day for Specific Hours.',
        });
        return;
      }
    }

    const config: SharedLinkConfig = {
      permission,
      expiration,
      isEnabled: true,
      specificHours:
        permission === 'specific_hours'
          ? {
              startHour: startHour.trim(),
              endHour: endHour.trim(),
              days: selectedDays,
            }
          : undefined,
    };

    setIsGenerating(true);
    setStatusMessage(null);
    const result = await profileService.createShareLink(config);
    setIsGenerating(false);

    if (!result.success || !result.shareUrl) {
      setStatusMessage({
        type: 'error',
        text: result.message || 'Failed to generate shareable schedule link.',
      });
      return;
    }

    setGeneratedScheduleUrl(result.shareUrl);
    const copied = await copyTextToClipboard(result.shareUrl);
    if (copied) {
      triggerCopiedIndicator('schedule');
      setStatusMessage({
        type: 'success',
        text: 'Shareable schedule link created and copied to clipboard!',
      });
    } else {
      setStatusMessage({
        type: 'success',
        text: 'Shareable schedule link created! Copy the link above to share it.',
      });
    }

    if (result.link) {
      setExistingLinks((prev) => [result.link!, ...prev]);
    } else {
      loadExistingLinks();
    }

    onSave?.(config, result.shareUrl);
  };

  const handleRevokeLink = async (linkId: string) => {
    setRevokingId(linkId);
    setStatusMessage(null);
    const result = await profileService.revokeShareLink(linkId);
    setRevokingId(null);

    if (result.success) {
      setExistingLinks((prev) => prev.filter((l) => l.id !== linkId));
      setStatusMessage({
        type: 'success',
        text: 'Shareable link revoked. It can no longer be accessed.',
      });
    } else {
      setStatusMessage({
        type: 'error',
        text: result.message || 'Could not revoke link.',
      });
    }
  };

  const selectedExpirationObj =
    EXPIRATION_OPTIONS.find((opt) => opt.id === expiration) || EXPIRATION_OPTIONS[2];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={onClose}
        />

        <View style={styles.sheetContainer}>
          {/* Top Drag Handle Bar */}
          <View style={styles.dragHandleBar} />

          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.shareScheduleTitle}>Share your schedule</Text>
            <Text style={styles.shareScheduleSubtitle}>
              Share your public profile or create a permission-controlled schedule link.
            </Text>

            {/* Feedback Banner */}
            {statusMessage && (
              <View
                style={{
                  backgroundColor:
                    statusMessage.type === 'success' ? '#E4F0E0' : '#FDECEC',
                  borderColor:
                    statusMessage.type === 'success' ? '#436A43' : '#C64848',
                  borderWidth: 1,
                  borderRadius: 12,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  marginBottom: 14,
                }}
              >
                <Text
                  style={{
                    color:
                      statusMessage.type === 'success' ? '#1A5A31' : '#9E2424',
                    fontSize: 13,
                    textAlign: 'center',
                  }}
                >
                  {statusMessage.text}
                </Text>
              </View>
            )}

            {/* Public Profile URL Pill with Copy & Share */}
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: '#1E2A20',
                marginBottom: 6,
                marginLeft: 4,
              }}
            >
              Public Profile Link
            </Text>
            <View style={styles.shareUrlPill}>
              <Text
                style={styles.shareUrlText}
                numberOfLines={1}
                selectable
              >
                {hasValidUsername
                  ? profileShareUrl
                  : 'Set a username in Edit Profile first'}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <TouchableOpacity
                  style={styles.shareUrlCopyBtn}
                  onPress={() => handleCopyUrl(profileShareUrl, 'profile')}
                  disabled={!hasValidUsername}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Copy public profile link"
                >
                  {copiedTarget === 'profile' ? (
                    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                      <Path
                        d="M20 6L9 17L4 12"
                        stroke="#1A5A31"
                        strokeWidth={2.8}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </Svg>
                  ) : (
                    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                      <Rect
                        x="9"
                        y="9"
                        width="12"
                        height="12"
                        rx="2.5"
                        stroke="#151F17"
                        strokeWidth={2}
                      />
                      <Path
                        d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"
                        stroke="#151F17"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </Svg>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.shareUrlCopyBtn}
                  onPress={() =>
                    handleShareUrl(profileShareUrl, 'My CNUFree Profile')
                  }
                  disabled={!hasValidUsername}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Share public profile link"
                >
                  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                    <Path
                      d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13"
                      stroke="#151F17"
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </Svg>
                </TouchableOpacity>
              </View>
            </View>

            {isLocalHostOrigin && hasValidUsername && (
              <Text
                style={{
                  fontSize: 11,
                  color: '#2B3A2D',
                  marginTop: -12,
                  marginBottom: 14,
                  marginHorizontal: 6,
                }}
              >
                Local testing URL active. Production URL (set via EXPO_PUBLIC_APP_URL):{' '}
                {productionProfileUrl}
              </Text>
            )}

            {/* Newly Generated Tokenized Schedule Share Link */}
            {generatedScheduleUrl && (
              <View style={{ marginBottom: 14 }}>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: '#1A5A31',
                    marginBottom: 6,
                    marginLeft: 4,
                  }}
                >
                  Generated Schedule Share Link (save or copy now)
                </Text>
                <View
                  style={[
                    styles.shareUrlPill,
                    { borderWidth: 1.5, borderColor: '#1A5A31', marginBottom: 4 },
                  ]}
                >
                  <Text style={styles.shareUrlText} numberOfLines={1} selectable>
                    {generatedScheduleUrl}
                  </Text>
                  <TouchableOpacity
                    style={styles.shareUrlCopyBtn}
                    onPress={() =>
                      handleCopyUrl(generatedScheduleUrl, 'schedule')
                    }
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel="Copy generated schedule link"
                  >
                    {copiedTarget === 'schedule' ? (
                      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                        <Path
                          d="M20 6L9 17L4 12"
                          stroke="#1A5A31"
                          strokeWidth={2.8}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </Svg>
                    ) : (
                      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                        <Rect
                          x="9"
                          y="9"
                          width="12"
                          height="12"
                          rx="2.5"
                          stroke="#151F17"
                          strokeWidth={2}
                        />
                        <Path
                          d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"
                          stroke="#151F17"
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </Svg>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Card 1: What can people see? (Access Permissions) */}
            <View style={styles.shareCard}>
              <Text style={styles.shareCardTitle}>What can people see?</Text>

              <View style={styles.shareOptionsStack}>
                {/* 1. Full Schedule */}
                <TouchableOpacity
                  style={styles.shareOptionRow}
                  activeOpacity={0.8}
                  onPress={() => setPermission('full_schedule')}
                >
                  <View style={styles.shareBadge}>
                    <Text style={styles.shareBadgeText}>Full Schedule</Text>
                  </View>
                  <View
                    style={[
                      styles.shareRadioCircle,
                      permission === 'full_schedule' &&
                        styles.shareRadioCircleSelected,
                    ]}
                  />
                </TouchableOpacity>

                {/* 2. Free/Busy Only */}
                <TouchableOpacity
                  style={styles.shareOptionRow}
                  activeOpacity={0.8}
                  onPress={() => setPermission('free_busy_only')}
                >
                  <View style={styles.shareBadge}>
                    <Text style={styles.shareBadgeText}>Free/Busy Only</Text>
                  </View>
                  <View
                    style={[
                      styles.shareRadioCircle,
                      permission === 'free_busy_only' &&
                        styles.shareRadioCircleSelected,
                    ]}
                  />
                </TouchableOpacity>

                {/* 3. Specific Hours */}
                <TouchableOpacity
                  style={styles.shareOptionRow}
                  activeOpacity={0.8}
                  onPress={() => setPermission('specific_hours')}
                >
                  <View style={styles.shareBadge}>
                    <Text style={styles.shareBadgeText}>Specific Hours</Text>
                  </View>
                  <View
                    style={[
                      styles.shareRadioCircle,
                      permission === 'specific_hours' &&
                        styles.shareRadioCircleSelected,
                    ]}
                  />
                </TouchableOpacity>
              </View>

              {/* Specific Hours Interactive Configuration Panel */}
              {permission === 'specific_hours' && (
                <View style={styles.specificHoursSubCard}>
                  <Text style={styles.specificHoursHeader}>
                    Visible Hours & Days
                  </Text>

                  {/* Quick Hour Presets */}
                  <View
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      gap: 6,
                      marginBottom: 10,
                    }}
                  >
                    {PRESET_HOURS.map((preset) => {
                      const isActive =
                        startHour === preset.start && endHour === preset.end;
                      return (
                        <TouchableOpacity
                          key={preset.label}
                          onPress={() => handleApplyPreset(preset)}
                          activeOpacity={0.75}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 12,
                            backgroundColor: isActive ? '#1A5A31' : '#EBF2E7',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '600',
                              color: isActive ? '#FFFFFF' : '#1E2A20',
                            }}
                          >
                            {preset.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <View style={styles.specificHoursRow}>
                    <View style={styles.specificHoursInputBox}>
                      <TextInput
                        style={styles.specificHoursInputText}
                        value={startHour}
                        onChangeText={setStartHour}
                        placeholder="08:00 AM"
                        placeholderTextColor="#7D8D7E"
                        accessibilityLabel="Visible start hour"
                      />
                    </View>
                    <Text style={styles.specificHoursToText}>to</Text>
                    <View style={styles.specificHoursInputBox}>
                      <TextInput
                        style={styles.specificHoursInputText}
                        value={endHour}
                        onChangeText={setEndHour}
                        placeholder="05:00 PM"
                        placeholderTextColor="#7D8D7E"
                        accessibilityLabel="Visible end hour"
                      />
                    </View>
                  </View>

                  {/* Day Selection */}
                  <View style={styles.specificHoursDayRow}>
                    {WEEK_DAYS.map((day) => {
                      const isActive = selectedDays.includes(day);
                      return (
                        <TouchableOpacity
                          key={day}
                          style={[
                            styles.specificHoursDayChip,
                            isActive && styles.specificHoursDayChipActive,
                          ]}
                          onPress={() => handleToggleDay(day)}
                          activeOpacity={0.7}
                        >
                          <Text
                            style={[
                              styles.specificHoursDayText,
                              isActive && styles.specificHoursDayTextActive,
                            ]}
                          >
                            {day}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>

            {/* Card 2: Link expiration */}
            <View style={styles.shareCard}>
              <Text style={styles.shareCardTitle}>Link expiration</Text>

              <TouchableOpacity
                style={styles.dropdownTrigger}
                activeOpacity={0.85}
                onPress={() => setIsDropdownOpen(!isDropdownOpen)}
              >
                <Text style={styles.dropdownTriggerText}>
                  {selectedExpirationObj.label}
                </Text>
                <Svg width={12} height={8} viewBox="0 0 12 8" fill="none">
                  <Path
                    d={
                      isDropdownOpen
                        ? 'M1 6.5L6 1.5L11 6.5'
                        : 'M1 1.5L6 6.5L11 1.5'
                    }
                    stroke="#151F17"
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              </TouchableOpacity>

              {isDropdownOpen && (
                <View style={styles.dropdownMenu}>
                  {EXPIRATION_OPTIONS.map((opt) => {
                    const isSelected = expiration === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={styles.dropdownItem}
                        onPress={() => {
                          setExpiration(opt.id);
                          setIsDropdownOpen(false);
                        }}
                        activeOpacity={0.75}
                      >
                        <View>
                          <Text
                            style={[
                              styles.dropdownItemText,
                              isSelected && styles.dropdownItemTextSelected,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </View>
                        {isSelected && (
                          <Svg
                            width={14}
                            height={14}
                            viewBox="0 0 24 24"
                            fill="none"
                          >
                            <Path
                              d="M20 6L9 17L4 12"
                              stroke="#1A5A31"
                              strokeWidth={3}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </Svg>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Active Schedule Links Management */}
            <View style={styles.shareCard}>
              <Text style={styles.shareCardTitle}>
                Active Schedule Links ({existingLinks.length})
              </Text>
              {isLoadingLinks ? (
                <ActivityIndicator
                  size="small"
                  color="#FFFFFF"
                  style={{ marginVertical: 10 }}
                />
              ) : existingLinks.length === 0 ? (
                <Text style={{ color: '#EEF4EC', fontSize: 12 }}>
                  No active schedule links yet. Click "Create Link" below to generate one.
                </Text>
              ) : (
                existingLinks.map((link) => (
                  <View
                    key={link.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: 'rgba(255,255,255,0.92)',
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      marginBottom: 8,
                    }}
                  >
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '700',
                          color: '#151F17',
                        }}
                      >
                        {formatPermissionLabel(link.permission)}
                      </Text>
                      <Text style={{ fontSize: 11, color: '#4A5D4D' }}>
                        {formatExpiryShort(link.expiresAt)}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => handleRevokeLink(link.id)}
                      disabled={revokingId === link.id}
                      style={{
                        backgroundColor: '#FDECEC',
                        borderColor: '#C64848',
                        borderWidth: 1,
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 10,
                      }}
                    >
                      <Text
                        style={{
                          color: '#9E2424',
                          fontSize: 12,
                          fontWeight: '700',
                        }}
                      >
                        {revokingId === link.id ? 'Revoking...' : 'Revoke'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </View>

            {/* Bottom Action Buttons */}
            <View style={styles.shareButtonGroup}>
              <TouchableOpacity
                style={styles.shareCancelBtn}
                onPress={onClose}
                disabled={isGenerating}
                activeOpacity={0.8}
              >
                <Text style={styles.shareCancelBtnText}>Close</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.shareSaveBtn}
                onPress={handleGenerateScheduleLink}
                disabled={isGenerating}
                activeOpacity={0.85}
              >
                {isGenerating ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.shareSaveBtnText}>Create Link</Text>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};
