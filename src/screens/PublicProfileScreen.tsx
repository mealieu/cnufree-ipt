import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  SafeAreaView,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Platform,
  Share,
  StatusBar as RNStatusBar,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { COLORS } from '../constants/colors';
import { FONTS } from '../constants/typography';
import {
  profileService,
  PublicProfileViewData,
  PublicSharedScheduleData,
} from '../services/profileService';
import { buildProfileShareUrl } from '../config/api';

export interface PublicProfileScreenProps {
  mode: 'profile' | 'shared';
  identifier: string;
  onGoHome: () => void;
}

const DAY_ORDER = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

function formatVisibilityBadge(visibility: string): string {
  switch (visibility) {
    case 'only_me':
    case 'private':
      return 'Private Schedule (Only Me)';
    case 'selected_friends':
      return 'Shared with Selected Friends';
    case 'friends_only':
    case 'friends':
      return 'Shared with Friends Only';
    case 'public':
      return 'Public Schedule';
    default:
      return 'Protected Schedule';
  }
}

function formatLinkPermission(permission: string): string {
  if (permission === 'full_schedule') return 'Full Schedule';
  if (permission === 'free_busy_only') return 'Free / Busy Only';
  if (permission === 'specific_hours') return 'Specific Hours Only';
  return 'Shared Schedule';
}

export const PublicProfileScreen: React.FC<PublicProfileScreenProps> = ({
  mode,
  identifier,
  onGoHome,
}) => {
  const [isLoading, setIsLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [publicProfile, setPublicProfile] =
    useState<PublicProfileViewData | null>(null);
  const [sharedSchedule, setSharedSchedule] =
    useState<PublicSharedScheduleData | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setErrorState(null);
    setPublicProfile(null);
    setSharedSchedule(null);

    if (mode === 'profile') {
      const res = await profileService.fetchPublicProfile(identifier);
      setIsLoading(false);
      if (res.success && res.profile) {
        setPublicProfile(res.profile);
      } else {
        setErrorState({
          title:
            res.statusCode === 404
              ? 'Profile Not Found'
              : 'Unable to Load Profile',
          message:
            res.errorMessage ||
            `We couldn't find a CNUFree profile matching "@${identifier}".`,
        });
      }
      return;
    }

    const res = await profileService.fetchSharedScheduleByToken(identifier);
    setIsLoading(false);
    if (res.success && res.data) {
      setSharedSchedule(res.data);
    } else {
      let title = 'Unable to Load Shared Schedule';
      if (res.statusCode === 410 || res.errorCode === 'LINK_EXPIRED') {
        title = 'Link Expired';
      } else if (res.errorCode === 'LINK_REVOKED') {
        title = 'Link Revoked';
      } else if (res.statusCode === 404) {
        title = 'Invalid Share Link';
      } else if (res.statusCode === 403) {
        title = 'Access Restricted';
      }
      setErrorState({
        title,
        message:
          res.errorMessage ||
          'This shared schedule link is invalid, expired, or has been revoked.',
      });
    }
  }, [mode, identifier]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const groupedSchedules = useMemo(() => {
    if (!sharedSchedule) return [];
    const groups = new Map<string, PublicSharedScheduleData['schedules']>();
    for (const item of sharedSchedule.schedules) {
      const key = item.dayName || item.specificDate || 'Scheduled';
      const arr = groups.get(key) || [];
      arr.push(item);
      groups.set(key, arr);
    }

    return Array.from(groups.entries()).sort(([dayA], [dayB]) => {
      const idxA = DAY_ORDER.indexOf(dayA);
      const idxB = DAY_ORDER.indexOf(dayB);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return dayA.localeCompare(dayB);
    });
  }, [sharedSchedule]);

  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'shared' | 'error'>('idle');

  const scheduleCopyStatusReset = () => {
    if (copiedTimerRef.current) {
      clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = setTimeout(() => {
      setCopied(false);
      setCopyStatus('idle');
    }, 2200);
  };

  const handleCopyCurrentLink = async () => {
    const url =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.location.href
        : publicProfile
          ? buildProfileShareUrl(publicProfile.username)
          : '';
    if (!url) {
      setCopyStatus('error');
      scheduleCopyStatusReset();
      return;
    }

    if (Platform.OS === 'web') {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setCopyStatus('copied');
          scheduleCopyStatusReset();
          return;
        }
      } catch {
        // Fall through to execCommand fallback for non-HTTPS web contexts
      }

      try {
        if (typeof document !== 'undefined') {
          const textarea = document.createElement('textarea');
          textarea.value = url;
          textarea.setAttribute('readonly', '');
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.select();
          const ok = document.execCommand('copy');
          document.body.removeChild(textarea);
          if (ok) {
            setCopied(true);
            setCopyStatus('copied');
            scheduleCopyStatusReset();
            return;
          }
        }
      } catch {
        // Fall through to error status
      }

      setCopied(false);
      setCopyStatus('error');
      scheduleCopyStatusReset();
      return;
    }

    try {
      const result = await Share.share({
        message: url,
        url,
      });
      if (result.action !== Share.dismissedAction) {
        setCopied(true);
        setCopyStatus('shared');
        scheduleCopyStatusReset();
      }
    } catch {
      setCopied(false);
      setCopyStatus('error');
      scheduleCopyStatusReset();
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.container}>
          {/* Top Brand Bar */}
          <View style={styles.topBar}>
            <TouchableOpacity
              style={styles.backBtn}
              onPress={onGoHome}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Back to CNUFree"
            >
              <Text style={styles.backBtnText}>← CNUFree</Text>
            </TouchableOpacity>
            <View style={styles.brandBadge}>
              <Text style={styles.brandBadgeText}>
                {mode === 'profile' ? 'PUBLIC PROFILE' : 'SHARED SCHEDULE'}
              </Text>
            </View>
          </View>

          {isLoading ? (
            <View style={styles.card}>
              <ActivityIndicator size="large" color={COLORS.darkGreen} />
              <Text style={styles.loadingText}>
                {mode === 'profile'
                  ? `Loading @${identifier}...`
                  : 'Loading shared schedule...'}
              </Text>
            </View>
          ) : errorState ? (
            <View style={styles.card}>
              <Text style={styles.errorTitle}>{errorState.title}</Text>
              <Text style={styles.errorMessage}>{errorState.message}</Text>
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={loadData}
                  activeOpacity={0.8}
                >
                  <Text style={styles.secondaryBtnText}>Try Again</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={onGoHome}
                  activeOpacity={0.85}
                >
                  <Text style={styles.primaryBtnText}>Open CNUFree</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : mode === 'profile' && publicProfile ? (
            <View style={styles.card}>
              <View style={styles.avatarRing}>
                <Text style={styles.avatarInitials}>
                  {publicProfile.initials}
                </Text>
              </View>
              <Text style={styles.fullName}>{publicProfile.fullName}</Text>
              <Text style={styles.username}>@{publicProfile.username}</Text>

              {publicProfile.bio ? (
                <Text style={styles.bioText}>{publicProfile.bio}</Text>
              ) : null}

              <View style={styles.privacyPill}>
                <Text style={styles.privacyPillText}>
                  {formatVisibilityBadge(publicProfile.scheduleVisibility)}
                </Text>
              </View>

              <Text style={styles.privacyNote}>
                Personal contact details and private schedule entries are hidden
                on public profile pages. Sign in to CNUFree or request a shared
                schedule link to view free times.
              </Text>

              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={handleCopyCurrentLink}
                  activeOpacity={0.8}
                >
                  <Text style={styles.secondaryBtnText}>
                    {copyStatus === 'copied'
                      ? 'Link Copied!'
                      : copyStatus === 'shared'
                        ? 'Link Shared!'
                        : copyStatus === 'error'
                          ? 'Unable to Copy'
                          : Platform.OS === 'web'
                            ? 'Copy Profile Link'
                            : 'Share Profile Link'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={onGoHome}
                  activeOpacity={0.85}
                >
                  <Text style={styles.primaryBtnText}>Open CNUFree</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : sharedSchedule ? (
            <View style={styles.card}>
              <View style={styles.avatarRing}>
                <Text style={styles.avatarInitials}>
                  {sharedSchedule.owner.initials}
                </Text>
              </View>
              <Text style={styles.fullName}>
                {sharedSchedule.owner.fullName}
              </Text>
              <Text style={styles.username}>
                @{sharedSchedule.owner.username}
              </Text>

              <View style={styles.privacyPill}>
                <Text style={styles.privacyPillText}>
                  {formatLinkPermission(sharedSchedule.linkInfo.permission)}
                </Text>
              </View>

              {groupedSchedules.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyTitle}>
                    No schedule blocks visible
                  </Text>
                  <Text style={styles.emptySub}>
                    This user has no visible schedule blocks under this link's
                    permissions.
                  </Text>
                </View>
              ) : (
                <View style={styles.scheduleList}>
                  {groupedSchedules.map(([dayLabel, entries]) => (
                    <View key={dayLabel} style={styles.dayGroup}>
                      <Text style={styles.dayHeader}>{dayLabel}</Text>
                      {entries.map((entry, idx) => (
                        <View
                          key={`${dayLabel}-${idx}-${entry.startTime}`}
                          style={styles.entryRow}
                        >
                          <View
                            style={[
                              styles.statusDot,
                              {
                                backgroundColor: entry.isBusy
                                  ? '#354837'
                                  : '#7BA874',
                              },
                            ]}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.entryTitle}>{entry.title}</Text>
                            <Text style={styles.entryTime}>
                              {entry.timeRange}
                              {entry.room ? ` · ${entry.room}` : ''}
                            </Text>
                          </View>
                          <View style={styles.statusTag}>
                            <Text style={styles.statusTagText}>
                              {entry.isBusy ? 'Busy' : 'Free'}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  ))}
                </View>
              )}

              <TouchableOpacity
                style={[styles.primaryBtn, { marginTop: 18, width: '100%' }]}
                onPress={onGoHome}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>Open CNUFree</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.cream,
    paddingTop: Platform.OS === 'android' ? RNStatusBar.currentHeight || 0 : 0,
  },
  scrollView: {
    flex: 1,
    backgroundColor: COLORS.cream,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingVertical: 20,
  },
  container: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  backBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#C5D3BE',
  },
  backBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: '#151F17',
  },
  brandBadge: {
    backgroundColor: '#5C7057',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  brandBadgeText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: '#FFFFFF',
    letterSpacing: 0.4,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#D6E2D0',
  },
  avatarRing: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 3.5,
    borderColor: '#151F17',
    backgroundColor: '#F3F7F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  avatarInitials: {
    fontFamily: FONTS.bold,
    fontSize: 28,
    color: '#151F17',
  },
  fullName: {
    fontFamily: FONTS.bold,
    fontSize: 21,
    color: '#151F17',
    textAlign: 'center',
  },
  username: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: '#526853',
    marginTop: 2,
    marginBottom: 12,
  },
  bioText: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: '#2B3A2D',
    textAlign: 'center',
    marginBottom: 12,
  },
  privacyPill: {
    backgroundColor: '#E8F0E4',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginBottom: 14,
  },
  privacyPillText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: '#2F422D',
  },
  privacyNote: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: '#526853',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 20,
  },
  loadingText: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: '#4A5D4D',
    marginTop: 12,
  },
  errorTitle: {
    fontFamily: FONTS.bold,
    fontSize: 19,
    color: '#9E2424',
    marginBottom: 8,
    textAlign: 'center',
  },
  errorMessage: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: '#4A5D4D',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    width: '100%',
  },
  primaryBtn: {
    flex: 1,
    minWidth: 120,
    backgroundColor: '#354837',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  secondaryBtn: {
    flex: 1,
    minWidth: 120,
    backgroundColor: '#EBF2E7',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: '#1E2A20',
    textAlign: 'center',
  },
  scheduleList: {
    width: '100%',
    marginTop: 4,
    gap: 14,
  },
  dayGroup: {
    width: '100%',
    backgroundColor: '#F5F9F3',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#DCE8D6',
  },
  dayHeader: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: '#2F422D',
    marginBottom: 8,
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 10,
    marginBottom: 6,
    gap: 10,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  entryTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: '#151F17',
  },
  entryTime: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: '#526853',
    marginTop: 2,
  },
  statusTag: {
    backgroundColor: '#E8F0E4',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusTagText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: '#2F422D',
  },
  emptyBox: {
    width: '100%',
    backgroundColor: '#F5F9F3',
    borderRadius: 16,
    padding: 18,
    alignItems: 'center',
  },
  emptyTitle: {
    fontFamily: FONTS.bold,
    fontSize: 14,
    color: '#151F17',
    marginBottom: 4,
  },
  emptySub: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: '#526853',
    textAlign: 'center',
  },
});
