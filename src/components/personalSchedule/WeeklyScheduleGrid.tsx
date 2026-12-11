import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { FONTS } from '../../constants/typography';
import { WeeklyScheduleDay, WeeklyScheduleSlot } from '../../types/personalSchedule';

export interface WeeklyScheduleGridProps {
  days: WeeklyScheduleDay[];
  onSelectDay: (day: WeeklyScheduleDay) => void;
  onSelectSlot: (day: WeeklyScheduleDay, slot: WeeklyScheduleSlot) => void;
}

const CHRONOLOGICAL_DAY_ORDER = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
] as const;

export const WeeklyScheduleGrid: React.FC<WeeklyScheduleGridProps> = ({
  days,
  onSelectDay,
  onSelectSlot,
}) => {
  const orderedDays = [...days].sort((a, b) => {
    const aIndex = CHRONOLOGICAL_DAY_ORDER.indexOf(
      a.dayKey as (typeof CHRONOLOGICAL_DAY_ORDER)[number]
    );
    const bIndex = CHRONOLOGICAL_DAY_ORDER.indexOf(
      b.dayKey as (typeof CHRONOLOGICAL_DAY_ORDER)[number]
    );
    return (aIndex === -1 ? 99 : aIndex) - (bIndex === -1 ? 99 : bIndex);
  });

  // Pair days chronologically left-to-right, top-to-bottom:
  // Row 1: MONDAY | TUESDAY, Row 2: WEDNESDAY | THURSDAY,
  // Row 3: FRIDAY | SATURDAY, Row 4: SUNDAY
  const dayRows: Array<[WeeklyScheduleDay, WeeklyScheduleDay | null]> = [];
  for (let i = 0; i < orderedDays.length; i += 2) {
    dayRows.push([orderedDays[i], orderedDays[i + 1] ?? null]);
  }

  const renderDayCard = (day: WeeklyScheduleDay) => {
    return (
      <View key={day.dayKey} style={styles.dayCard}>
        {/* Day Name Header Pill (Tappable to view day details) */}
        <TouchableOpacity
          style={styles.dayBadgePill}
          onPress={() => onSelectDay(day)}
          activeOpacity={0.78}
          accessibilityRole="button"
          accessibilityLabel={`View full schedule for ${day.dayName}`}
        >
          <Text style={styles.dayBadgeText}>{day.dayName}</Text>
        </TouchableOpacity>

        {/* 8 Uniform Time Slot Pills */}
        <View style={styles.slotsContainer}>
          {day.slots.map((slot, index) => {
            return (
              <TouchableOpacity
                key={`${day.dayKey}-${slot.time}-${index}`}
                style={styles.slotPill}
                onPress={() => onSelectSlot(day, slot)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={`${day.dayName} ${slot.time}: ${slot.status}`}
              >
                <Text style={styles.slotTimeText} numberOfLines={1}>
                  {slot.time}
                </Text>
                <Text style={styles.slotStatusText} numberOfLines={1}>
                  {slot.status}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.gridContainer}>
      {dayRows.map(([leftDay, rightDay]) => (
        <View
          key={`${leftDay.dayKey}-${rightDay?.dayKey ?? 'empty'}`}
          style={styles.gridRow}
        >
          <View style={styles.gridColumn}>{renderDayCard(leftDay)}</View>
          <View style={styles.gridColumn}>
            {rightDay ? renderDayCard(rightDay) : null}
          </View>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  gridContainer: {
    gap: 12,
    marginBottom: 16,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  gridColumn: {
    flex: 1,
  },
  dayCard: {
    backgroundColor: '#5C7057',
    borderRadius: 24,
    padding: 10,
  },
  dayBadgePill: {
    backgroundColor: '#ACC5A6',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 3.5,
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  dayBadgeText: {
    fontFamily: FONTS.bold,
    fontSize: 11,
    color: '#18251B',
    letterSpacing: 0.3,
  },
  slotsContainer: {
    gap: 4.5,
  },
  slotPill: {
    height: 26,
    backgroundColor: '#F4F1D8',
    borderRadius: 6,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  slotTimeText: {
    fontFamily: FONTS.bold,
    fontSize: 10,
    color: '#1A251D',
  },
  slotStatusText: {
    fontFamily: FONTS.bold,
    fontSize: 10,
    color: '#1A251D',
  },
});
