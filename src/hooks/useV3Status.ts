import { useCallback, useEffect, useRef, useState } from 'react';
import { getV3Status, type V3ServiceStatusData } from '../api/geminiV3';

export function useV3Status(enabled: boolean) {
  const [v3Status, setV3Status] = useState<V3ServiceStatusData | null>(null);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef<number | null>(null);

  const refreshV3Status = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const data = await getV3Status();
      setV3Status(data);
    } catch {
      // keep previous status snapshot on transient network hiccup
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void refreshV3Status();
    timerRef.current = window.setInterval(() => {
      if (!document.hidden) void refreshV3Status();
    }, 15000);

    const onVisibility = () => {
      if (!document.hidden) void refreshV3Status();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, refreshV3Status]);

  return { v3Status, loading, refreshV3Status };
}
