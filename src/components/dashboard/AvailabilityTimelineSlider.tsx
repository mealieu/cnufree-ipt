import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { COLORS } from '../../constants/colors';
import { FONTS } from '../../constants/typography';
import { TIMELINE_PERIODS, TimeSlotTimeline } from '../../mock/dashboardData';
import { isFriendScheduleRestricted } from '../../services/dashboardService';
import { FriendAvailability } from '../../types/dashboard';
import { formatTimeRange } from '../../utils/dashboardTime';

interface AvailabilityTimelineSliderProps {
  friends?: FriendAvailability[];
  activePeriodIndex?: number;
  onPeriodChange?: (period: TimeSlotTimeline, index: number) => void;
}

interface DensitySegment {
  id: string;
  duration: number;
  freeCount: number;
  totalComputable: number;
  color: string;
}

function getDensityColor(freeCount: number, totalComputable: number): string {
  if (totalComputable === 0) {
    return '#D5DFD0';
  }
  const ratio = freeCount / totalComputable;
  if (ratio <= 0) {
    return '#E6B8B8'; // 0% free (all occupied)
  }
  if (ratio < 0.5) {
    return '#C8EFD3'; // <50% free
  }
  if (ratio < 1) {
    return '#84DAA0'; // 50%–99% free
  }
  return '#4BBF73'; // 100% free
}

function isFriendFreeInSlice(
  friend: FriendAvailability,
  sliceStart: number,
  sliceEnd: number
): boolean {
  if (friend.schedule && friend.schedule.length > 0) {
    return !friend.schedule.some(
      (item) => item.isBusy && item.startHour < sliceEnd && item.endHour > sliceStart
    );
  }
  if (friend.freeSlots && friend.freeSlots.length > 0) {
    return friend.freeSlots.some(
      (slot) => slot.startHour <= sliceStart && slot.endHour >= sliceEnd
    );
  }
  return friend.status === 'free';
}

export const AvailabilityTimelineSlider: React.FC<AvailabilityTimelineSliderProps> = ({
  friends = [],
  activePeriodIndex,
  onPeriodChange,
}) => {
  const [internalIndex, setInternalIndex] = useState(0);
  const currentIndex =
    activePeriodIndex !== undefined
      ? Math.max(0, Math.min(activePeriodIndex, TIMELINE_PERIODS.length - 1))
      : internalIndex;
  const currentPeriod = TIMELINE_PERIODS[currentIndex] || TIMELINE_PERIODS[0];

  const computableFriends = useMemo(
    () =>
      friends.filter(
        (f) =>
          !isFriendScheduleRestricted(f) &&
          f.hasSchedule !== false &&
          f.hasMissingSchedule !== true &&
          f.status !== 'unknown'
      ),
    [friends]
  );

  // Dynamically compute availability density segments across [startHour, endHour]
  const { densitySegments, peakFreeCount } = useMemo(() => {
    const start = currentPeriod.startHour;
    const end = currentPeriod.endHour;
    const step = 0.5; // 30-minute resolution
    const totalComputable = computableFriends.length;

    if (end <= start) {
      return {
        densitySegments: [
          {
            id: 'empty',
            duration: 1,
            freeCount: 0,
            totalComputable: 0,
            color: '#D5DFD0',
          },
        ],
        peakFreeCount: 0,
      };
    }

    const rawSlices: Array<{ duration: number; freeCount: number }> = [];
    let peak = 0;

    for (let h = start; h < end; h += step) {
      const sliceEnd = Math.min(end, h + step);
      const freeCount =
        totalComputable === 0
          ? 0
          : computableFriends.filter((f) => isFriendFreeInSlice(f, h, sliceEnd)).length;

      if (freeCount > peak) {
        peak = freeCount;
      }
      rawSlices.push({ duration: sliceEnd - h, freeCount });
    }

    // Merge contiguous slices with identical freeCount for smooth proportional bars
    const merged: DensitySegment[] = [];
    rawSlices.forEach((slice, idx) => {
      const last = merged[merged.length - 1];
      if (last && last.freeCount === slice.freeCount) {
        last.duration += slice.duration;
      } else {
        merged.push({
          id: `${currentPeriod.periodLabel}-${idx}`,
          duration: slice.duration,
          freeCount: slice.freeCount,
          totalComputable,
          color: getDensityColor(slice.freeCount, totalComputable),
        });
      }
    });

    return { densitySegments: merged, peakFreeCount: peak };
  }, [computableFriends, currentPeriod]);

  const handlePrev = () => {
    const nextIdx = currentIndex === 0 ? TIMELINE_PERIODS.length - 1 : currentIndex - 1;
    if (activePeriodIndex === undefined) {
      setInternalIndex(nextIdx);
    }
    onPeriodChange?.(TIMELINE_PERIODS[nextIdx], nextIdx);
  };

  const handleNext = () => {
    const nextIdx = (currentIndex + 1) % TIMELINE_PERIODS.length;
    if (activePeriodIndex === undefined) {
      setInternalIndex(nextIdx);
    }
    onPeriodChange?.(TIMELINE_PERIODS[nextIdx], nextIdx);
  };

  const rangeLabel = formatTimeRange(currentPeriod.startHour, currentPeriod.endHour);
  const summaryLabel =
    computableFriends.length === 0
      ? 'No shared schedules'
      : `Peak: ${peakFreeCount}/${computableFriends.length} free`;

  return (
    <View style={styles.wrapper}>
      {/* Active Window Label & Density Summary */}
      <View style={styles.metaRow}>
        <Text style={styles.periodTitle} numberOfLines={1}>
          {currentPeriod.periodLabel} · {rangeLabel}
        </Text>
        <Text style={styles.densityMeta} numberOfLines={1}>
          {summaryLabel}
        </Text>
      </View>

      <View style={styles.container}>
        {/* Left Arrow Button */}
        <TouchableOpacity
          style={styles.arrowButton}
          onPress={handlePrev}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Previous time period"
        >
          <Text style={styles.arrowText}>‹</Text>
        </TouchableOpacity>

        {/* Dynamic Availability Density Track */}
        <View style={styles.track}>
          <View style={styles.trackFillContainer}>
            {densitySegments.map((seg, idx) => (
              <View
                key={seg.id}
                style={[
                  styles.densitySegment,
                  {
                    flex: seg.duration,
                    backgroundColor: seg.color,
                  },
                  idx > 0 && styles.segmentDivider,
                ]}
              />
            ))}
          </View>
        </View>

        {/* Right Arrow Button */}
        <TouchableOpacity
          style={styles.arrowButton}
          onPress={handleNext}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Next time period"
        >
          <Text style={styles.arrowText}>›</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 18,
    marginVertical: 4,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 6,
    marginBottom: 5,
  },
  periodTitle: {
    flexShrink: 1,
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: COLORS.textDark,
    letterSpacing: 0.1,
  },
  densityMeta: {
    flexShrink: 0,
    fontFamily: FONTS.medium,
    fontSize: 11,
    color: COLORS.textSubtle,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(235, 240, 226, 0.7)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(35, 50, 38, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  arrowButton: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowText: {
    fontFamily: FONTS.bold,
    fontSize: 20,
    color: COLORS.sliderArrow,
    lineHeight: 22,
  },
  track: {
    flex: 1,
    height: 12,
    backgroundColor: COLORS.sliderTrackBg,
    borderRadius: 6,
    marginHorizontal: 8,
    overflow: 'hidden',
    borderWidth: 0.5,
    borderColor: 'rgba(35, 50, 38, 0.15)',
  },
  trackFillContainer: {
    flex: 1,
    flexDirection: 'row',
    height: '100%',
  },
  densitySegment: {
    height: '100%',
  },
  segmentDivider: {
    borderLeftWidth: 0.5,
    borderLeftColor: 'rgba(35, 50, 38, 0.12)',
  },
});
