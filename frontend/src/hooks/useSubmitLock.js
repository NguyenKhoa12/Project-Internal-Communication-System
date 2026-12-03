import { useCallback, useRef, useState } from 'react';

// Chặn bấm lặp khi đang gửi
export function useSubmitLock() {
  const lockRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (task) => {
    if (lockRef.current) return undefined;
    lockRef.current = true;
    setBusy(true);
    try {
      return await task();
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  }, []);

  return [busy, run];
}
