import React from 'react';
import { PersonalScheduleScreenProps } from '../types/personalSchedule';
import { PersonalScheduleModal } from '../components/personalSchedule/PersonalScheduleModal';
import { getTodayDayKey } from '../services/scheduleService';

/**
 * PersonalScheduleScreen (PS-03 / PS-04)
 * Renders the personal schedule sheet modal when routed from HomeScreen or Profile.
 */
export const PersonalScheduleScreen: React.FC<PersonalScheduleScreenProps> = ({
  onBack,
  onNavigateTab,
  initialDateKey,
  initialViewMode = 'daily',
}) => {
  return (
    <PersonalScheduleModal
      visible={true}
      onClose={onBack}
      onNavigateTab={onNavigateTab}
      initialDateKey={initialDateKey || getTodayDayKey()}
      initialViewMode={initialViewMode}
    />
  );
};
