import React, { useMemo, useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
} from 'react-native';
import Svg, { Path, Circle, Rect, Line, Defs, Pattern } from 'react-native-svg';
import { FONTS } from '../../constants/typography';
import {
  DailyCalendarProps,
  ScheduleColorVariant,
} from '../../types/sharedSchedule';
import {
  buildTimelineHours,
  formatDateKey,
  getLocalTodayDate,
} from '../../utils/sharedScheduleUtils';

const HOUR_HEIGHT = 58;
const DEFAULT_START_HOUR = 8.0;
const DEFAULT_END_HOUR = 21.0;

// Color palette styles for schedule tiles in the green color palette
const GREEN_TILE_PALETTES: Record<
  ScheduleColorVariant,
  { bg: string; border: string; title: string; time: string }
> = {
  forest: {
    bg: '#DDEADE',
    border: '#1A5A31',
    title: '#13301B',
    time: '#35543D',
  },
  teal: {
    bg: '#D8ECE4',
    border: '#1C675C',
    title: '#10352C',
    time: '#33574E',
  },
  olive: {
    bg: '#E2E9DC',
    border: '#46643F',
    title: '#22351E',
    time: '#445A41',
  },
  mint: {
    bg: '#D4EFE3',
    border: '#27AE60',
    title: '#0E4426',
    time: '#2B5E3F',
  },
  busy: {
    bg: '#DFE7E0',
    border: '#536657',
    title: '#1C2920',
    time: '#415546',
  },
};

const HatchedLinesBackground: React.FC<{
  patternId: string;
  stroke: string;
}> = ({ patternId, stroke }) => (
  <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
    <Defs>
      <Pattern
        id={patternId}
        width="16"
        height="16"
        patternUnits="userSpaceOnUse"
      >
        <Line x1="8" y1="0" x2="8" y2="16" stroke={stroke} strokeWidth="1.2" />
      </Pattern>
    </Defs>
    <Rect width="100%" height="100%" fill={`url(#${patternId})`} />
  </Svg>
);

function findWidestFreeColumnRun(
  friends: DailyCalendarProps['friends'],
  dateKey: string,
  windowStart: number,
  windowEnd: number
): { startIdx: number; count: number } {
  if (friends.length === 0) {
    return { startIdx: 0, count: 1 };
  }

  let bestStart = 0;
  let bestCount = 0;
  let currentStart = 0;
  let currentCount = 0;

  friends.forEach((friend, idx) => {
    const isMissing =
      friend.hasMissingSchedule || friend.scheduleState === 'missing';
    const isUnavailable =
      friend.isUnavailable || friend.scheduleState === 'unavailable';
    const isPrivateBlocked =
      friend.canViewSchedule === false && !isMissing && !isUnavailable;
    const schedule = friend.scheduleByDate[dateKey] || [];
    const hasOverlap = schedule.some(
      (item) =>
        item.isBusy &&
        item.startHour < windowEnd - 0.01 &&
        item.endHour > windowStart + 0.01
    );

    const isFree =
      !isMissing && !isUnavailable && !isPrivateBlocked && !hasOverlap;

    if (isFree) {
      if (currentCount === 0) {
        currentStart = idx;
      }
      currentCount++;
      if (currentCount > bestCount) {
        bestStart = currentStart;
        bestCount = currentCount;
      }
    } else {
      currentCount = 0;
    }
  });

  if (bestCount === 0) {
    return { startIdx: 0, count: friends.length };
  }

  return { startIdx: bestStart, count: bestCount };
}

export const DailySharedCalendar: React.FC<DailyCalendarProps> = ({
  date,
  dateKey,
  friends,
  overlappingWindows = [],
  onFriendPress,
  onScheduleItemPress,
  onFreeWindowPress,
  showCurrentTimeIndicator = true,
  highlightFreeWindows = true,
  selectedWindowId,
}) => {
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setNowTick(new Date());
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  const isTodaySelected = useMemo(
    () => dateKey === formatDateKey(getLocalTodayDate()),
    [dateKey]
  );

  const currentTimeHour = useMemo(() => {
    return nowTick.getHours() + nowTick.getMinutes() / 60;
  }, [nowTick]);

  const { startHour, endHour, totalHours, timelineHours } = useMemo(() => {
    let minStart = DEFAULT_START_HOUR;
    let maxEnd = DEFAULT_END_HOUR;

    friends.forEach((friend) => {
      const schedule = friend.scheduleByDate[dateKey] || [];
      schedule.forEach((item) => {
        if (!item.isBusy) return;
        if (Number.isFinite(item.startHour)) {
          minStart = Math.min(minStart, Math.floor(item.startHour));
        }
        if (Number.isFinite(item.endHour)) {
          maxEnd = Math.max(maxEnd, Math.ceil(item.endHour));
        }
      });
    });

    overlappingWindows.forEach((win) => {
      if (Number.isFinite(win.startHour)) {
        minStart = Math.min(minStart, Math.floor(win.startHour));
      }
      if (Number.isFinite(win.endHour)) {
        maxEnd = Math.max(maxEnd, Math.ceil(win.endHour));
      }
    });

    const resolvedStart = Math.max(0, minStart);
    const resolvedEnd = Math.min(24, maxEnd);
    return {
      startHour: resolvedStart,
      endHour: resolvedEnd,
      totalHours: resolvedEnd - resolvedStart,
      timelineHours: buildTimelineHours(resolvedStart, resolvedEnd),
    };
  }, [friends, dateKey, overlappingWindows]);

  const shouldShowCurrentTimeLine =
    showCurrentTimeIndicator &&
    isTodaySelected &&
    currentTimeHour >= startHour &&
    currentTimeHour <= endHour;

  const currentTimeTop = (currentTimeHour - startHour) * HOUR_HEIGHT;

  // Separate all-free windows vs partial free windows
  const allFreeWindows = useMemo(
    () => overlappingWindows.filter((w) => w.isAllFree),
    [overlappingWindows]
  );
  const partialWindows = useMemo(
    () => overlappingWindows.filter((w) => !w.isAllFree),
    [overlappingWindows]
  );

  // Check if all members have computable schedules and zero classes today (Empty State)
  const allMembersComputable = useMemo(() => {
    return friends.every(
      (f) =>
        !f.hasMissingSchedule &&
        !f.isUnavailable &&
        f.canViewSchedule !== false &&
        f.scheduleState !== 'missing' &&
        f.scheduleState !== 'unavailable'
    );
  }, [friends]);

  const totalClassesToday = useMemo(() => {
    return friends.reduce((acc, friend) => {
      const schedule = friend.scheduleByDate[dateKey] || [];
      return (
        acc +
        schedule.filter(
          (s) => s.isBusy && s.endHour > startHour && s.startHour < endHour
        ).length
      );
    }, 0);
  }, [friends, dateKey, startHour, endHour]);

  const needsHorizontalScroll = friends.length > 3;
  const scrollableContentMinWidth = needsHorizontalScroll
    ? friends.length * 108
    : undefined;

  return (
    <View style={styles.calendarContainer}>
      {friends.length === 0 ? (
        <View style={styles.emptyStateContainer}>
          <View style={styles.emptyIconCircle}>
            <Svg width={32} height={32} viewBox="0 0 24 24" fill="none">
              <Circle cx="9" cy="8" r="3.5" stroke="#2B5E38" strokeWidth={1.8} />
              <Path
                d="M2.5 19C2.5 15.5 5.5 13.5 9 13.5C12.5 13.5 15.5 15.5 15.5 19"
                stroke="#2B5E38"
                strokeWidth={1.8}
                strokeLinecap="round"
              />
              <Path
                d="M17 11V17M14 14H20"
                stroke="#2B5E38"
                strokeWidth={1.8}
                strokeLinecap="round"
              />
            </Svg>
          </View>
          <Text style={styles.emptyStateTitle}>Empty Friend Group</Text>
          <Text style={styles.emptyStateSub}>
            No friends have been added to this group yet. Select another group to view shared schedules.
          </Text>
        </View>
      ) : totalClassesToday === 0 && allMembersComputable ? (
        <View style={styles.emptyStateContainer}>
          <View style={styles.emptyIconCircle}>
            <Svg width={32} height={32} viewBox="0 0 24 24" fill="none">
              <Path
                d="M8 2V5M16 2V5M3.5 9.09H20.5M21 8.5V17C21 20 19.5 22 16 22H8C4.5 22 3 20 3 17V8.5C3 5.5 4.5 3.5 8 3.5H16C19.5 3.5 21 5.5 21 8.5Z"
                stroke="#2B5E38"
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <Path
                d="M15.5 14L10 17.5V10.5L15.5 14Z"
                fill="#2B5E38"
                opacity={0.7}
              />
            </Svg>
          </View>
          <Text style={styles.emptyStateTitle}>No Classes Scheduled</Text>
          <Text style={styles.emptyStateSub}>
            All {friends.length} members are completely free on this day!
          </Text>
        </View>
      ) : (
        /* ================= 3. TIMELINE & CALENDAR GRID ================= */
        <View style={styles.timelineGridWrapper}>
          {/* Left Column: Spacer for Friend Headers + Vertical Time Axis */}
          <View style={styles.timeAxisColumn}>
            <View style={{ height: 60 }} />
            <View style={{ position: 'relative', height: totalHours * HOUR_HEIGHT }}>
              {timelineHours.map((item, index) => (
                <View
                  key={item.hour}
                  style={[
                    styles.timeAxisItem,
                    { top: index * HOUR_HEIGHT - 7 },
                  ]}
                >
                  <Text style={styles.timeAxisLabel}>{item.label}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Right Area: Scrollable Friend Headers + Grid Lines, Friend Columns, Free Bands, and Blocks */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={needsHorizontalScroll}
            style={{ flex: 1 }}
            contentContainerStyle={{
              flexGrow: 1,
              minWidth: scrollableContentMinWidth,
            }}
          >
            <View style={{ flex: 1 }}>
              {/* Friend Column Headers */}
              <View style={[styles.friendHeadersContainer, { height: 60 }]}>
                {friends.map((friend) => (
                  <TouchableOpacity
                    key={friend.id}
                    style={[
                      styles.friendHeaderCol,
                      needsHorizontalScroll ? { minWidth: 108 } : null,
                    ]}
                    onPress={() => onFriendPress?.(friend)}
                    activeOpacity={onFriendPress ? 0.7 : 1}
                    accessibilityLabel={`View schedule for ${friend.name}`}
                  >
                    <View style={styles.avatarCircle}>
                      <Text style={styles.avatarText}>{friend.initials}</Text>
                    </View>
                    <View style={styles.nameRow}>
                      <Text style={styles.friendNameText} numberOfLines={1}>
                        {friend.nickname || friend.name}
                      </Text>
                      {(friend.isPrivate || friend.scheduleState === 'privacy-restricted') && (
                        <Svg
                          width={11}
                          height={11}
                          viewBox="0 0 24 24"
                          fill="none"
                          style={styles.lockIcon}
                        >
                          <Rect
                            x="3"
                            y="11"
                            width="18"
                            height="11"
                            rx="2"
                            ry="2"
                            stroke="#485B4C"
                            strokeWidth="2.4"
                          />
                          <Path
                            d="M7 11V7a5 5 0 0 1 10 0v4"
                            stroke="#485B4C"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                          />
                        </Svg>
                      )}
                      {(friend.hasMissingSchedule || friend.scheduleState === 'missing') && (
                        <Svg
                          width={11}
                          height={11}
                          viewBox="0 0 24 24"
                          fill="none"
                          style={styles.lockIcon}
                        >
                          <Circle cx="12" cy="12" r="10" stroke="#7E6822" strokeWidth={2} />
                          <Path
                            d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"
                            stroke="#7E6822"
                            strokeWidth={2}
                            strokeLinecap="round"
                          />
                        </Svg>
                      )}
                      {(friend.isUnavailable || friend.scheduleState === 'unavailable') && (
                        <Svg
                          width={11}
                          height={11}
                          viewBox="0 0 24 24"
                          fill="none"
                          style={styles.lockIcon}
                        >
                          <Circle cx="12" cy="12" r="10" stroke="#7E6822" strokeWidth={2} />
                          <Path
                            d="M12 16v-4M12 8h.01"
                            stroke="#7E6822"
                            strokeWidth={2.2}
                            strokeLinecap="round"
                          />
                        </Svg>
                      )}
                    </View>
                  </TouchableOpacity>
                ))}
              </View>

              <View
                style={[
                  styles.gridContentArea,
                  { height: totalHours * HOUR_HEIGHT },
                ]}
              >
            {/* Horizontal Hour Grid Lines */}
            {timelineHours.map((item, index) => (
              <View
                key={`grid-${item.hour}`}
                style={[styles.gridLine, { top: index * HOUR_HEIGHT }]}
              />
            ))}

            {/* Overlapping All-Free Bands (SS-04 Visual Indicators) */}
            {highlightFreeWindows &&
              allFreeWindows.map((fw) => {
                const clampedStart = Math.max(startHour, fw.startHour);
                const clampedEnd = Math.min(endHour, fw.endHour);
                if (clampedEnd <= clampedStart) return null;
                const top = (clampedStart - startHour) * HOUR_HEIGHT;
                const height = (clampedEnd - clampedStart) * HOUR_HEIGHT;
                const isCompact = height < 46;
                const isSelected = selectedWindowId === fw.id;

                return (
                  <TouchableOpacity
                    key={fw.id}
                    style={[
                      styles.freeWindowBand,
                      {
                        top,
                        height,
                      },
                      isCompact && styles.freeWindowBandCompact,
                      isSelected && styles.freeWindowBandSelected,
                    ]}
                    onPress={() => onFreeWindowPress?.(fw)}
                    activeOpacity={0.8}
                    accessibilityLabel={`Common free time: ${fw.timeRange}, ${fw.label}`}
                    accessibilityRole="button"
                  >
                    <View
                      style={[
                        styles.freeBandContent,
                        isCompact && styles.freeBandContentCompact,
                      ]}
                    >
                      <View style={styles.allFreePill}>
                        <Svg
                          width={11}
                          height={11}
                          viewBox="0 0 24 24"
                          fill="none"
                          style={{ marginRight: 4 }}
                        >
                          <Path
                            d="M20 6L9 17L4 12"
                            stroke="#FFFFFF"
                            strokeWidth={3}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </Svg>
                        <Text style={styles.allFreePillText}>{fw.label}</Text>
                      </View>
                      <Text
                        style={[
                          styles.freeBandTimeText,
                          isCompact && styles.freeBandTimeTextCompact,
                        ]}
                        numberOfLines={1}
                      >
                        {fw.timeRange}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}

            {/* Partial Free Bands (e.g. "2 of 3") (SS-04 Visual Indicators) */}
            {highlightFreeWindows &&
              partialWindows.map((pfw) => {
                const clampedStart = Math.max(startHour, pfw.startHour);
                const clampedEnd = Math.min(endHour, pfw.endHour);
                if (clampedEnd <= clampedStart) {
                  return null;
                }
                const top = (clampedStart - startHour) * HOUR_HEIGHT;
                const height = (clampedEnd - clampedStart) * HOUR_HEIGHT;
                const isCompact = height < 46;
                const isSelected = selectedWindowId === pfw.id;
                const { startIdx, count } = findWidestFreeColumnRun(
                  friends,
                  dateKey,
                  clampedStart,
                  clampedEnd
                );
                const totalCols = Math.max(1, friends.length);

                return (
                  <TouchableOpacity
                    key={pfw.id}
                    style={[
                      styles.partialWindowBand,
                      {
                        top,
                        height,
                      },
                      isCompact && styles.partialWindowBandCompact,
                      isSelected && styles.partialWindowBandSelected,
                    ]}
                    onPress={() => onFreeWindowPress?.(pfw)}
                    activeOpacity={0.8}
                    accessibilityLabel={`Partial free period: ${pfw.timeRange}, ${pfw.label}`}
                    accessibilityRole="button"
                  >
                    <View
                      style={[
                        styles.partialBandContent,
                        isCompact && styles.partialBandContentCompact,
                        {
                          marginLeft: `${(startIdx / totalCols) * 100}%`,
                          width: `${(count / totalCols) * 100}%`,
                        },
                      ]}
                    >
                      <View style={styles.partialFreePill}>
                        <Text style={styles.partialFreePillText}>
                          {pfw.label}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.partialBandTimeText,
                          isCompact && styles.partialBandTimeTextCompact,
                        ]}
                        numberOfLines={1}
                      >
                        {pfw.timeRange}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}

            {/* Friend Columns with Schedule Tiles (pointerEvents="box-none" allows clicks to pass to freeWindowBand) */}
            <View style={styles.columnsContainer} pointerEvents="box-none">
              {friends.map((friend) => {
                const schedule = friend.scheduleByDate[dateKey] || [];
                const isMissing =
                  friend.hasMissingSchedule || friend.scheduleState === 'missing';
                const isUnavailable =
                  friend.isUnavailable || friend.scheduleState === 'unavailable';
                const isPrivateBlocked =
                  friend.canViewSchedule === false && !isMissing && !isUnavailable;

                return (
                  <View
                    key={`col-${friend.id}`}
                    style={styles.friendColumn}
                    pointerEvents="box-none"
                  >
                    {isMissing ? (
                      <TouchableOpacity
                        style={styles.hatchedColumnContainer}
                        onPress={() => onFriendPress?.(friend)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={`No schedule shared for ${friend.name}. Tap to view.`}
                      >
                        <HatchedLinesBackground
                          patternId={`missing-lines-${friend.id}`}
                          stroke="#DDD5BD"
                        />
                        <View style={styles.hatchedBadge}>
                          <Svg width={11} height={11} viewBox="0 0 24 24" fill="none">
                            <Circle cx="12" cy="12" r="10" stroke="#5C4A15" strokeWidth={2} />
                            <Path
                              d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"
                              stroke="#5C4A15"
                              strokeWidth={2}
                              strokeLinecap="round"
                            />
                          </Svg>
                          <Text style={styles.hatchedBadgeText}>Not shared</Text>
                        </View>
                      </TouchableOpacity>
                    ) : isUnavailable ? (
                      <TouchableOpacity
                        style={[styles.hatchedColumnContainer, styles.unavailableColumnContainer]}
                        onPress={() => onFriendPress?.(friend)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={`Schedule unavailable for ${friend.name}. Tap to retry.`}
                      >
                        <HatchedLinesBackground
                          patternId={`unavailable-lines-${friend.id}`}
                          stroke="#D4DDD6"
                        />
                        <View style={styles.hatchedBadge}>
                          <Svg width={11} height={11} viewBox="0 0 24 24" fill="none">
                            <Circle cx="12" cy="12" r="10" stroke="#5C4A15" strokeWidth={2} />
                            <Path
                              d="M12 16v-4M12 8h.01"
                              stroke="#5C4A15"
                              strokeWidth={2.2}
                              strokeLinecap="round"
                            />
                          </Svg>
                          <Text style={styles.hatchedBadgeText}>Unavailable</Text>
                        </View>
                      </TouchableOpacity>
                    ) : isPrivateBlocked ? (
                      <TouchableOpacity
                        style={[styles.hatchedColumnContainer, styles.unavailableColumnContainer]}
                        onPress={() => onFriendPress?.(friend)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={`Schedule is private for ${friend.name}. Tap to view details.`}
                      >
                        <View style={styles.hatchedBadge}>
                          <Svg width={11} height={11} viewBox="0 0 24 24" fill="none">
                            <Rect
                              x="3"
                              y="11"
                              width="18"
                              height="11"
                              rx="2"
                              stroke="#364A3B"
                              strokeWidth={2.2}
                            />
                            <Path
                              d="M7 11V7a5 5 0 0 1 10 0v4"
                              stroke="#364A3B"
                              strokeWidth={2.2}
                              strokeLinecap="round"
                            />
                          </Svg>
                          <Text style={styles.hatchedBadgeText}>Private</Text>
                        </View>
                      </TouchableOpacity>
                    ) : (
                      schedule.map((item) => {
                        if (!item.isBusy) return null;
                        if (item.endHour <= startHour || item.startHour >= endHour) {
                          return null;
                        }

                        const clampedStart = Math.max(startHour, item.startHour);
                        const clampedEnd = Math.min(endHour, item.endHour);
                        const duration = Math.max(0.5, clampedEnd - clampedStart);

                        const blockTop =
                          (clampedStart - startHour) * HOUR_HEIGHT + 2;
                        const blockHeight = duration * HOUR_HEIGHT - 4;

                        const isItemPrivate =
                          item.isPrivate ||
                          friend.isPrivate ||
                          friend.scheduleState === 'privacy-restricted';
                        const displayTitle = isItemPrivate ? 'Busy' : item.title;

                        const palette = isItemPrivate
                          ? GREEN_TILE_PALETTES.busy
                          : GREEN_TILE_PALETTES[item.colorVariant || 'forest'];

                        return (
                          <TouchableOpacity
                            key={item.id}
                            style={[
                              styles.scheduleTile,
                              {
                                top: blockTop,
                                height: blockHeight,
                                backgroundColor: palette.bg,
                                borderLeftColor: palette.border,
                              },
                            ]}
                            onPress={() =>
                              onScheduleItemPress?.(item, friend)
                            }
                            activeOpacity={0.8}
                            accessibilityLabel={`${displayTitle}, ${
                              item.timeRange || `${item.startTime} to ${item.endTime}`
                            }`}
                          >
                            {/* Tile Title Row with Optional Lock */}
                            <View style={styles.tileTitleRow}>
                              {isItemPrivate && (
                                <Svg
                                  width={10}
                                  height={10}
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  style={{ marginRight: 3 }}
                                >
                                  <Rect
                                    x="3"
                                    y="11"
                                    width="18"
                                    height="11"
                                    rx="2"
                                    stroke="#364A3B"
                                    strokeWidth={2.2}
                                  />
                                  <Path
                                    d="M7 11V7a5 5 0 0 1 10 0v4"
                                    stroke="#364A3B"
                                    strokeWidth={2.2}
                                    strokeLinecap="round"
                                  />
                                </Svg>
                              )}
                              <Text
                                style={[
                                  styles.tileTitle,
                                  { color: palette.title },
                                ]}
                                numberOfLines={1}
                              >
                                {displayTitle}
                              </Text>
                            </View>

                            {/* Tile Time Range */}
                            <Text
                              style={[
                                styles.tileTimeRange,
                                { color: palette.time },
                              ]}
                              numberOfLines={1}
                            >
                              {item.timeRange ||
                                `${item.startTime.split(' ')[0]}–${item.endTime.split(' ')[0]}`}
                            </Text>
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </View>
                );
              })}
            </View>

            {/* Current Time Horizontal Line Indicator */}
            {shouldShowCurrentTimeLine && (
              <View
                style={[
                  styles.currentTimeLineContainer,
                  { top: currentTimeTop },
                ]}
                pointerEvents="none"
              >
                <View style={styles.currentTimeKnob} />
                <View style={styles.currentTimeLine} />
              </View>
            )}
              </View>
            </View>
          </ScrollView>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  calendarContainer: {
    paddingHorizontal: 12,
    paddingBottom: 24,
  },

  /* 1. Friend Column Headers */
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  timeAxisSpacer: {
    width: 44, // Matches timeAxisColumn width
  },
  friendHeadersContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  friendHeaderCol: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  avatarCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#617466',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  avatarText: {
    fontFamily: FONTS.bold,
    fontSize: 10.5,
    color: '#FFFFFF',
    letterSpacing: -0.2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '100%',
  },
  friendNameText: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    color: '#213326',
    flexShrink: 1,
  },
  lockIcon: {
    marginLeft: 2,
  },

  /* 2. Timeline Grid */
  timelineGridWrapper: {
    flexDirection: 'row',
    marginTop: 4,
  },
  timeAxisColumn: {
    width: 44,
    position: 'relative',
  },
  timeAxisItem: {
    position: 'absolute',
    left: 0,
    width: 40,
    alignItems: 'flex-start',
  },
  timeAxisLabel: {
    fontFamily: FONTS.medium,
    fontSize: 10,
    color: '#718274',
    letterSpacing: 0.1,
  },
  gridContentArea: {
    position: 'relative',
  },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderBottomWidth: 1,
    borderBottomColor: '#DFE5DD',
  },

  /* 3. Free Period Bands & Indicators (SS-04) */
  freeWindowBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: 'rgba(215, 239, 222, 0.62)',
    borderLeftWidth: 3.5,
    borderLeftColor: '#354839',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    justifyContent: 'center',
    overflow: 'hidden',
    zIndex: 1,
  },
  freeWindowBandCompact: {
    paddingVertical: 2,
  },
  freeWindowBandSelected: {
    backgroundColor: 'rgba(195, 233, 206, 0.85)',
    borderLeftColor: '#1A5A31',
    borderLeftWidth: 5,
  },
  freeBandContent: {
    alignItems: 'flex-start',
    gap: 3,
  },
  freeBandContentCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  allFreePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#4C5D50',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 12,
  },
  allFreePillText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: '#FFFFFF',
  },
  freeBandTimeText: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: '#1A291E',
  },
  freeBandTimeTextCompact: {
    fontSize: 11.5,
  },
  partialWindowBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: 'rgba(215, 239, 222, 0.36)',
    borderLeftWidth: 3,
    borderLeftColor: '#7A9680',
    borderRadius: 6,
    paddingVertical: 4,
    justifyContent: 'center',
    overflow: 'hidden',
    zIndex: 1,
  },
  partialWindowBandCompact: {
    paddingVertical: 2,
  },
  partialWindowBandSelected: {
    backgroundColor: 'rgba(195, 233, 206, 0.65)',
    borderLeftColor: '#354839',
    borderLeftWidth: 4,
  },
  partialBandContent: {
    alignItems: 'flex-start',
    paddingHorizontal: 6,
    gap: 3,
    overflow: 'hidden',
  },
  partialBandContentCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  partialBandTimeText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: '#2A3F2E',
    flexShrink: 1,
  },
  partialBandTimeTextCompact: {
    fontSize: 11,
  },
  partialFreePill: {
    backgroundColor: '#E4ECE2',
    borderWidth: 1,
    borderColor: '#C6D6C4',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  partialFreePillText: {
    fontFamily: FONTS.bold,
    fontSize: 10,
    color: '#344737',
  },

  /* 4. Multi-Friend Columns & Green Schedule Tiles */
  columnsContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    zIndex: 2,
  },
  friendColumn: {
    flex: 1,
    position: 'relative',
    marginHorizontal: 2,
  },
  scheduleTile: {
    position: 'absolute',
    left: 1,
    right: 1,
    borderRadius: 9,
    borderLeftWidth: 4,
    paddingHorizontal: 6,
    paddingVertical: 6,
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#172B1B',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.08,
        shadowRadius: 2,
      },
      android: {
        elevation: 1,
      },
      web: {
        boxShadow: '0 1px 3px rgba(23,43,27,0.08)',
      },
    }),
  },
  tileTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tileTitle: {
    fontFamily: FONTS.bold,
    fontSize: 11.5,
    letterSpacing: -0.1,
  },
  tileTimeRange: {
    fontFamily: FONTS.medium,
    fontSize: 10,
    marginTop: 2,
  },

  /* 5. Current Time Indicator */
  currentTimeLineContainer: {
    position: 'absolute',
    left: -6,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 4,
  },
  currentTimeKnob: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#354839',
  },
  currentTimeLine: {
    flex: 1,
    height: 1.8,
    backgroundColor: '#354839',
  },

  /* 6. Empty State */
  emptyStateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 50,
    paddingHorizontal: 24,
    backgroundColor: '#EFF3EC',
    borderRadius: 18,
    marginHorizontal: 8,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#DFE7DD',
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#DBE7DA',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyStateTitle: {
    fontFamily: FONTS.bold,
    fontSize: 17,
    color: '#152419',
    marginBottom: 4,
  },
  emptyStateSub: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: '#55695A',
    textAlign: 'center',
    lineHeight: 18,
  },

  /* 7. SS-06 Hatched Column Indicators */
  hatchedColumnContainer: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    left: 1,
    right: 1,
    borderRadius: 8,
    backgroundColor: '#F5EFCB',
    borderWidth: 1,
    borderColor: '#E6DDB5',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unavailableColumnContainer: {
    backgroundColor: '#EAEFE9',
    borderColor: '#D4DDD5',
  },
  hatchedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingHorizontal: 6,
    paddingVertical: 3.5,
    borderRadius: 10,
    gap: 4,
    borderWidth: 0.8,
    borderColor: '#D8CFB0',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.08,
        shadowRadius: 2,
      },
      android: {
        elevation: 1,
      },
      web: {
        boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
      },
    }),
  },
  hatchedBadgeText: {
    fontFamily: FONTS.bold,
    fontSize: 10,
    color: '#5C4A15',
  },
});
