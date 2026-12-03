import { useEffect, useState } from 'react';
import { ASSIGNMENTS_UPDATED_EVENT, getUnseenAssignments } from '@/services/assignmentService';
import { getSessionUser, SESSION_CHANGED_EVENT } from '@/services/authService';
import { PREFS_UPDATED_EVENT } from '@/services/prefsService';
import { STAFF_UPDATED_EVENT } from '@/services/staffService';

const EVENTS = [ASSIGNMENTS_UPDATED_EVENT, PREFS_UPDATED_EVENT, SESSION_CHANGED_EVENT, STAFF_UPDATED_EVENT];

function readAlerts() {
  return getUnseenAssignments(getSessionUser().staffId);
}

// Phân công mới chưa xem
export function useAssignmentAlerts() {
  const [alerts, setAlerts] = useState(readAlerts);

  useEffect(() => {
    const refresh = () => setAlerts(readAlerts());
    EVENTS.forEach((name) => window.addEventListener(name, refresh));
    return () => EVENTS.forEach((name) => window.removeEventListener(name, refresh));
  }, []);

  return alerts;
}
