import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getQueue, type QueueSnapshot } from '../api/gemini3m';

const SESSION_CDK_KEY = 'g3m_session_cdk';

export interface QueueState {
  queued: number | null;
  subscribing: number | null;
  updatedAt: number | null;
  status: 'idle' | 'live' | 'offline';
  hasSessionCdk: boolean;
}

export function useQueueSummary() {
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
  });

  const timerRef = useRef<number | null>(null);

  const registerSessionCdk = useCallback((cdk: string, snapshot?: QueueSnapshot) => {
    const clean = cdk.trim();
    if (clean) {
      setSessionCdk(clean);
      try {
        sessionStorage.setItem(SESSION_CDK_KEY, clean);
      } catch {
        // ignore
      }
    }
    if (snapshot) {
      setQueue({
        queued: snapshot.queued,
        subscribing: snapshot.subscribing,
        updatedAt: snapshot.updated_at,
        status: 'live',
        hasSessionCdk: Boolean(clean || sessionCdk),
      });
    }
  }, [sessionCdk]);

  const clearSessionCdk = useCallback(() => {
    setSessionCdk('');
    try {
      sessionStorage.removeItem(SESSION_CDK_KEY);
    } catch {
      // ignore
    }
    setQueue((prev) => ({
      ...prev,
      status: prev.queued !== null ? 'offline' : 'idle',
      hasSessionCdk: false,
    }));
  }, []);

  const refreshQueue = useCallback(async () => {
    if (!sessionCdk) return;
    if (document.hidden) return;
    try {
      const res = await getQueue(sessionCdk);
      setQueue({
        queued: res.queue.queued,
        subscribing: res.queue.subscribing,
        updatedAt: res.queue.updated_at,
        status: 'live',
        hasSessionCdk: true,
      });
    } catch (err) {
      if (err instanceof ApiError && (err.httpStatus === 401 || err.httpStatus === 403)) {
        clearSessionCdk();
        return;
      }
      setQueue((prev) => ({
        ...prev,
        status: 'offline',
        hasSessionCdk: Boolean(sessionCdk),
      }));
    }
  }, [sessionCdk, clearSessionCdk]);

  useEffect(() => {
    if (!sessionCdk) return;
    refreshQueue();
    timerRef.current = window.setInterval(refreshQueue, 15000);

    const onVisibility = () => {
      if (!document.hidden) refreshQueue();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [sessionCdk, refreshQueue]);

  return {
    queue,
    registerSessionCdk,
    clearSessionCdk,
    refreshQueue,
  };
}
