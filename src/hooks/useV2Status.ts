import { useCallback, useEffect, useRef, useState } from 'react';
import { getV2Status } from '../api/geminiV2';

export interface V2StatusState {
  queued: number | null;
  processing: number | null;
  operational: boolean;
  accepting: boolean;
}

export function useV2Status(enabled: boolean) {
  const [status, setStatus] = useState<V2StatusState>({
    queued: null,
    processing: null,
    operational: true,
    accepting: true,
  });

  const timerRef = useRef<number | null>(null);

  const refreshStatus = useCallback(async () => {
    if (!enabled) return 15000;
    let nextDelay = 15000;
    try {
      const data = await getV2Status();
      const countsOk = data.countsAvailable !== false;
      setStatus({
        queued: countsOk && typeof data.queued === 'number' ? data.queued : null,
        processing: countsOk && typeof data.processing === 'number' ? data.processing : null,
        operational: data.supplierReachable !== false,
        accepting: data.accepting !== false,
      });
      if (
        data.supplierReachable !== false &&
        (data.queued || 0) + (data.processing || 0) > 0 &&
        document.visibilityState === 'visible'
      ) {
        nextDelay = 10000;
      }
    } catch {
      setStatus((prev) => ({
        ...prev,
        queued: null,
        processing: null,
      }));
    }
    return nextDelay;
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;

    async function tick() {
      const delay = await refreshStatus();
      if (active) {
        timerRef.current = window.setTimeout(tick, delay);
      }
    }

    void tick();
    return () => {
      active = false;
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [enabled, refreshStatus]);

  return {
    v2Status: status,
    refreshV2Status: refreshStatus,
  };
}
