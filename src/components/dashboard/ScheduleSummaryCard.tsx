import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { ScheduleActivity } from '../../types/dashboard';
import { COLORS } from '../../constants/colors';
import { FONTS } from '../../constants/typography';
import {
  DEFAULT_TIMELINE_MARKERS,
  formatStandardTime,
  parseTimeToDecimalHour,
} from '../../utils/dashboardTime';

interface ScheduleSummaryCardProps {
  activities: ScheduleActivity[];
  onViewFullDay: () => void;
  timeMarkers?: string[];
  windowStartHour?: number;
  windowEndHour?: number;
  isLoading?: boolean;
}

export const ScheduleSummaryCard: React.FC<ScheduleSummaryCardProps> = ({
  activities,
  onViewFullDay,
  timeMarkers,
  windowStartHour = 8.0,
  windowEndHour = 21.0,
  isLoading = false,
}) => {
  const [selectedActivity, setSelectedActivity] = useState<ScheduleActivity | null>(null);

  const baseStartHour = windowStartHour;
  const baseEndHour = windowEndHour > windowStartHour ? windowEndHour : 21.0;
  const isDefaultFullDay = baseStartHour === 8.0 && baseEndHour === 21.0;

  // [HS-04] Expand Full Day bounds if any scheduled activity falls before 8:00 AM or after 9:00 PM
  const { dayStartHour, dayEndHour } = useMemo(() => {
    if (!isDefaultFullDay || !Array.isArray(activities) || activities.length === 0) {
      return { dayStartHour: baseStartHour, dayEndHour: baseEndHour };
    }
    const minActivityStart = Math.min(...activities.map((a) => a.startHour));
    const maxActivityEnd = Math.max(...activities.map((a) => a.endHour));
    return {
      dayStartHour: Math.min(baseStartHour, minActivityStart),
      dayEndHour: Math.max(baseEndHour, maxActivityEnd),
    };
  }, [activities, baseStartHour, baseEndHour, isDefaultFullDay]);

  const totalHours = dayEndHour - dayStartHour;

  // Slice activities to the active timeline window so segments align with timeMarkers
  const visibleActivities = useMemo(() => {
    if (!Array.isArray(activities) || activities.length === 0) {
      return [];
    }
    return activities
      .filter((a) => a.endHour > dayStartHour && a.startHour < dayEndHour)
      .map((a) => {
        const clampedStart = Math.max(dayStartHour, a.startHour);
        const clampedEnd = Math.min(dayEndHour, a.endHour);
        return {
          ...a,
          startHour: clampedStart,
          endHour: clampedEnd,
          startTime: formatStandardTime(a.startTime),
          endTime: formatStandardTime(a.endTime),
        };
      });
  }, [activities, dayStartHour, dayEndHour]);

  // Count busy classes outside the currently selected sub-window (when filtered)
  const outOfWindowBusyCount = useMemo(() => {
    if (!Array.isArray(activities) || activities.length === 0) {
      return 0;
    }
    return activities.filter(
      (a) => a.isBusy && (a.endHour <= dayStartHour || a.startHour >= dayEndHour)
    ).length;
  }, [activities, dayStartHour, dayEndHour]);

  // Clear selected segment if it falls outside a newly selected timeline window
  useEffect(() => {
    if (
      selectedActivity &&
      !visibleActivities.some((item) => item.id === selectedActivity.id)
    ) {
      setSelectedActivity(null);
    }
  }, [selectedActivity, visibleActivities]);

  const hasActivities = visibleActivities.length > 0;

  // Render incoming timeMarkers prop, falling back to standardized defaults only when omitted
  const axisMarkers = useMemo(() => {
    const rawMarkers =
      Array.isArray(timeMarkers) && timeMarkers.length > 0
        ? timeMarkers
        : DEFAULT_TIMELINE_MARKERS;

    const count = rawMarkers.length;
    const rawPercents = rawMarkers.map((rawLabel, idx) => {
      const label = formatStandardTime(rawLabel) || rawLabel;
      const parsedHour = parseTimeToDecimalHour(label);

      let rawPercent: number;
      if (
        parsedHour !== null &&
        parsedHour >= dayStartHour &&
        parsedHour <= dayEndHour &&
        totalHours > 0
      ) {
        rawPercent = ((parsedHour - dayStartHour) / totalHours) * 100;
      } else {
        rawPercent = count > 1 ? (idx / (count - 1)) * 100 : 0;
      }

      return { label, percent: Math.max(0, Math.min(rawPercent, 100)) };
    });

    // [HS-14] Enforce minimum horizontal gap so adjacent markers (e.g. 1:00 PM / 3:00 PM) never collide on 320px screens
    const MIN_GAP_PERCENT = 24;
    for (let i = 1; i < rawPercents.length; i++) {
      if (rawPercents[i].percent - rawPercents[i - 1].percent < MIN_GAP_PERCENT) {
        rawPercents[i].percent = Math.min(100, rawPercents[i - 1].percent + MIN_GAP_PERCENT);
      }
    }

    return rawPercents.map(({ label, percent }) => {
      // [HS-08] Right-align markers near the end of the track so labels never wrap or clip on 320px–360px screens
      if (percent >= 76) {
        return {
          label,
          align: 'right' as const,
          offsetPercent: Math.max(0, Math.min(100 - percent, 22)),
        };
      }
      if (percent <= 15) {
        return {
          label,
          align: 'left' as const,
          offsetPercent: percent,
        };
      }
      return {
        label,
        align: 'center' as const,
        offsetPercent: percent,
      };
    });
  }, [timeMarkers, dayStartHour, dayEndHour, totalHours]);

  const handleSegmentPress = (activity: ScheduleActivity) => {
    setSelectedActivity((prev) => (prev?.id === activity.id ? null : activity));
  };

  return (
    <View style={styles.card}>
      {/* Top Header Row */}
      <View style={styles.headerRow}>
        <Text style={styles.title}>Today's Schedule</Text>
        <TouchableOpacity
          style={styles.viewAction}
          onPress={onViewFullDay}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="View full day schedule"
        >
          <Text style={styles.viewActionText}>View full day</Text>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>
      </View>

      {isLoading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="small" color={COLORS.scheduleGreenText} />
          <Text style={styles.loadingText}>Loading today's schedule...</Text>
        </View>
      ) : hasActivities ? (
        <View style={styles.timelineContainer}>
          {/* Segmented Timeline Bar */}
          <View style={styles.timelineBar}>
            {visibleActivities.map((activity, index) => {
              const duration = Math.max(0.25, activity.endHour - activity.startHour);
              const isSelected = selectedActivity?.id === activity.id;

              return (
                <TouchableOpacity
                  key={activity.id}
                  style={[
                    styles.segment,
                    { flex: duration },
                    activity.isBusy ? styles.segmentOccupied : styles.segmentFree,
                    isSelected && styles.segmentSelected,
                    index === 0 && styles.firstSegment,
                    index === visibleActivities.length - 1 && styles.lastSegment,
                  ]}
                  onPress={() => handleSegmentPress(activity)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`${activity.title}, ${activity.startTime} to ${activity.endTime}, ${activity.isBusy ? 'Occupied' : 'Free'}`}
                />
              );
            })}
          </View>

          {/* Time Labels Axis Alignment */}
          <View style={styles.timeMarkersRow}>
            {axisMarkers.map((marker, idx) => (
              <View
                key={`${marker.label}-${idx}`}
                style={[
                  styles.markerPositionWrapper,
                  marker.align === 'right'
                    ? { right: `${marker.offsetPercent}%`, alignItems: 'flex-end' }
                    : marker.align === 'center'
                      ? { left: `${marker.offsetPercent}%`, transform: [{ translateX: -24 }] }
                      : { left: `${marker.offsetPercent}%`, alignItems: 'flex-start' },
                ]}
              >
                <Text style={styles.markerText} numberOfLines={1}>
                  {marker.label}
                </Text>
              </View>
            ))}
          </View>

          {/* Interactive Inspection Tooltip Popover */}
          {selectedActivity && (
            <View style={styles.inspectionTooltip}>
              <View style={styles.tooltipTopRow}>
                <View
                  style={[
                    styles.tooltipBadge,
                    selectedActivity.isBusy ? styles.tooltipBadgeBusy : styles.tooltipBadgeFree,
                  ]}
                >
                  <Text
                    style={[
                      styles.tooltipBadgeText,
                      selectedActivity.isBusy ? styles.textBusy : styles.textFree,
                    ]}
                  >
                    {selectedActivity.isBusy ? 'OCCUPIED' : 'VACANT / FREE'}
                  </Text>
                </View>

                <Text style={styles.tooltipTime}>
                  🕒 {formatStandardTime(selectedActivity.startTime)} –{' '}
                  {formatStandardTime(selectedActivity.endTime)}
                </Text>

                <TouchableOpacity
                  onPress={() => setSelectedActivity(null)}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  style={styles.closeTooltip}
                >
                  <Text style={styles.closeTooltipText}>✕</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.tooltipTitle}>{selectedActivity.title}</Text>
              {selectedActivity.room && (
                <Text style={styles.tooltipRoom}>📍 Room: {selectedActivity.room}</Text>
              )}
            </View>
          )}

          {/* Segment Tap Helper */}
          <View style={styles.footerRow}>
            <Text style={styles.helperText}>
              💡 Tap any segment above to inspect activity & room
              {outOfWindowBusyCount > 0
                ? ` · ${outOfWindowBusyCount} ${outOfWindowBusyCount === 1 ? 'class' : 'classes'} outside this window`
                : ''}
            </Text>
          </View>
        </View>
      ) : (
        /* Empty State strictly when today's live schedule has zero activities */
        <View style={styles.emptyContainer}>
          <View style={styles.timelineBar}>
            <View style={[styles.segment, styles.segmentFree, { flex: 1 }]} />
          </View>

          <View style={styles.timeMarkersRow}>
            {axisMarkers.map((marker, idx) => (
              <View
                key={`${marker.label}-${idx}`}
                style={[
                  styles.markerPositionWrapper,
                  marker.align === 'right'
                    ? { right: `${marker.offsetPercent}%`, alignItems: 'flex-end' }
                    : marker.align === 'center'
                      ? { left: `${marker.offsetPercent}%`, transform: [{ translateX: -24 }] }
                      : { left: `${marker.offsetPercent}%`, alignItems: 'flex-start' },
                ]}
              >
                <Text style={styles.markerText} numberOfLines={1}>
                  {marker.label}
                </Text>
              </View>
            ))}
          </View>

          <View style={styles.emptyNoticeBox}>
            <Text style={styles.emptyText}>
              {outOfWindowBusyCount > 0
                ? `${outOfWindowBusyCount} ${outOfWindowBusyCount === 1 ? 'class' : 'classes'} scheduled outside this window.`
                : 'No classes or activities scheduled today.'}
            </Text>
            <Text style={styles.emptySubtext}>
              {outOfWindowBusyCount > 0
                ? 'Switch the slider back to Full Day or tap View full day to see all entries.'
                : 'You have completely open vacant time throughout the day!'}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.scheduleCardBg,
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    marginHorizontal: 18,
    marginVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.4)',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.22,
        shadowRadius: 8,
      },
      android: {
        elevation: 6,
      },
      web: {
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.22)',
      },
    }),
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 20,
    color: COLORS.scheduleGreenText,
    letterSpacing: -0.2,
  },
  viewAction: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingLeft: 8,
  },
  viewActionText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: COLORS.scheduleSubText,
    marginRight: 4,
  },
  chevron: {
    fontFamily: FONTS.bold,
    fontSize: 18,
    color: COLORS.scheduleSubText,
    lineHeight: 18,
  },
  loadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 18,
  },
  loadingText: {
    fontFamily: FONTS.medium,
    fontSize: 12.5,
    color: '#BDD2C3',
    marginLeft: 8,
  },
  timelineContainer: {
    width: '100%',
  },
  timelineBar: {
    height: 22,
    borderRadius: 11,
    flexDirection: 'row',
    overflow: 'hidden',
    backgroundColor: COLORS.scheduleBarTrack,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.25)',
  },
  segment: {
    height: '100%',
  },
  segmentOccupied: {
    backgroundColor: COLORS.scheduleBarBusy,
  },
  segmentFree: {
    backgroundColor: COLORS.scheduleBarFree,
  },
  segmentSelected: {
    borderWidth: 2,
    borderColor: '#FFFFFF',
    zIndex: 2,
  },
  firstSegment: {
    borderTopLeftRadius: 10,
    borderBottomLeftRadius: 10,
  },
  lastSegment: {
    borderTopRightRadius: 10,
    borderBottomRightRadius: 10,
  },
  timeMarkersRow: {
    position: 'relative',
    height: 22,
    marginTop: 8,
    width: '100%',
  },
  markerPositionWrapper: {
    position: 'absolute',
  },
  markerText: {
    fontFamily: FONTS.medium,
    fontSize: 11.5,
    color: 'rgba(255, 255, 255, 0.85)',
    letterSpacing: 0.2,
  },
  inspectionTooltip: {
    backgroundColor: '#26382B',
    borderRadius: 12,
    padding: 12,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#3D5443',
  },
  tooltipTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  tooltipBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  tooltipBadgeBusy: {
    backgroundColor: '#2ECC71',
  },
  tooltipBadgeFree: {
    backgroundColor: '#D6EFE0',
  },
  tooltipBadgeText: {
    fontFamily: FONTS.bold,
    fontSize: 10,
  },
  textBusy: {
    color: '#FFFFFF',
  },
  textFree: {
    color: '#1B7A43',
  },
  tooltipTime: {
    fontFamily: FONTS.medium,
    fontSize: 11,
    color: '#BDD2C3',
  },
  closeTooltip: {
    padding: 4,
  },
  closeTooltipText: {
    fontSize: 12,
    color: '#8EA991',
    fontWeight: 'bold',
  },
  tooltipTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13.5,
    color: '#FFFFFF',
    marginBottom: 2,
  },
  tooltipRoom: {
    fontFamily: FONTS.medium,
    fontSize: 11.5,
    color: '#34D399',
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  helperText: {
    fontFamily: FONTS.regular,
    fontSize: 10,
    color: '#8EA991',
    flex: 1,
  },
  emptyContainer: {
    width: '100%',
  },
  emptyNoticeBox: {
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: 'rgba(46, 204, 113, 0.08)',
    borderRadius: 10,
    marginTop: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(46, 204, 113, 0.25)',
  },
  emptyText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  emptySubtext: {
    fontFamily: FONTS.regular,
    fontSize: 11.5,
    color: '#BDD2C3',
    marginTop: 2,
    textAlign: 'center',
  },
});
