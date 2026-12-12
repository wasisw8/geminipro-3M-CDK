import { useCallback, useEffect, useRef, useState } from 'react';
import { getMaintenance, type MaintenanceInfo, type QueueSnapshot } from '../api/gemini3m';

const SESSION_CDK_KEY = 'g3m_session_cdk';

export interface QueueState {
  queued: number | null;
  subscribing: number | null;
  updatedAt: number | null;
  status: 'idle' | 'live' | 'offline';
  hasSessionCdk: boolean;
  maintenance: MaintenanceInfo;
}

const DEFAULT_MAINTENANCE: MaintenanceInfo = { enabled: false, reason: '' };

export function useQueueSummary(enabled = true) {
  const [sessionCdk, setSessionCdk] = useState<string>(() => {
    try {
      return sessionStorage.getItem(SESSION_CDK_KEY) || '';
    } catch {
      return '';
    }
  });

  const [queue, setQueue] = useState<QueueState>({
    queued: null,
    subscribing: null,
    updatedAt: null,
    status: 'idle',
    hasSessionCdk: Boolean(sessionCdk),
    maintenance: DEFAULT_MAINTENANCE,
  });

  const timerRef = useRef<number | null>(null);

  const registerSessionCdk = useCallback(
    (cdk: string, snapshot?: QueueSnapshot, maintenance?: MaintenanceInfo) => {
      const clean = cdk.trim();
      if (clean) {
        setSessionCdk(clean);
        try {
          sessionStorage.setItem(SESSION_CDK_KEY, clean);
        } catch {
          // ignore
        }
      }
      if (snapshot || maintenance) {
        setQueue((prev) => ({
          queued: snapshot ? snapshot.queued : prev.queued,
          subscribing: snapshot ? snapshot.subscribing : prev.subscribing,
          updatedAt: snapshot ? snapshot.updated_at : prev.updatedAt,
          status: snapshot ? 'live' : prev.status,
          hasSessionCdk: Boolean(clean || prev.hasSessionCdk),
          maintenance: maintenance
            ? { enabled: Boolean(maintenance.enabled), reason: String(maintenance.reason || '') }
            : prev.maintenance,
        }));
      }
    },
    []
  );

  const clearSessionCdk = useCallback(() => {
    setSessionCdk('');
    try {
      sessionStorage.removeItem(SESSION_CDK_KEY);
    } catch {
      // ignore
    }
    setQueue((prev) => ({
      ...prev,
      hasSessionCdk: false,
    }));
  }, []);

  const reportMaintenance = useCallback((reason?: string) => {
    setQueue((prev) => ({
      ...prev,
      maintenance: {
        enabled: true,
        reason: reason !== undefined ? reason : prev.maintenance.reason,
      },
    }));
  }, []);

  const refreshQueue = useCallback(async () => {
    if (document.hidden) return;
    try {
      const res = await getMaintenance();
      setQueue((prev) => ({
        queued: res.queue?.queued ?? prev.queued,
        subscribing: res.queue?.subscribing ?? prev.subscribing,
        updatedAt: res.queue?.updated_at ?? prev.updatedAt,
        status: 'live',
        hasSessionCdk: Boolean(sessionCdk || prev.hasSessionCdk),
        maintenance: {
          enabled: Boolean(res.maintenance?.enabled),
          reason: String(res.maintenance?.reason || ''),
        },
      }));
    } catch {
      setQueue((prev) => ({
        ...prev,
        status: 'offline',
        hasSessionCdk: Boolean(sessionCdk || prev.hasSessionCdk),
      }));
    }
  }, [sessionCdk]);

  useEffect(() => {
    if (!enabled) return;
    void refreshQueue();
    timerRef.current = window.setInterval(() => {
      void refreshQueue();
    }, 15000);

    const onVisibility = () => {
      if (!document.hidden) void refreshQueue();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, refreshQueue]);

  return {
    queue,
    maintenance: queue.maintenance,
    registerSessionCdk,
    clearSessionCdk,
    refreshQueue,
    reportMaintenance,
  };
}
