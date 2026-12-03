import { useCallback } from 'react';
import { useSoftphoneContext } from '@/context/softphone';
import { withOutboundPrefix } from '@/services/callService';
import { loadDialerPrefs } from '@/services/settingsService';
import { isOwnNumber } from '@/utils/currentUser';
import { hasPermission } from '@/services/authService';

const BUSY = ['calling', 'incall', 'ringing'];

// Gọi nhanh qua softphone
export function useQuickCall() {
  const { ready, status, call } = useSoftphoneContext();
  const online = ready && status !== 'offline';
  const available = hasPermission('calls.click_to_call') && online;

  const onCall = useCallback(
    (e, number, name = '') => {
      e.preventDefault();
      if (!hasPermission('calls.click_to_call') || !online) return;
      if (BUSY.includes(status)) return;
      const target = String(number ?? '').replace(/[^\d*#+]/g, '');
      if (isOwnNumber(target)) return;
      if (target) call(withOutboundPrefix(target, loadDialerPrefs().prefix), name);
    },
    [online, status, call]
  );

  return { available, onCall };
}
