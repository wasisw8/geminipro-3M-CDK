import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, batchStatus, cancelTask, normalizeStatus, type TaskStatus } from '../api/gemini3m';
import { localizeError, normalizedTaskErrorCode, publicSafeText, t, type LangCode } from '../i18n/translations';

export interface TrackedOrder {
  cdk: string;
  task_id: number;
  email: string;
  status: TaskStatus;
  remaining: number | string;
  refunded: boolean;
  message: string;
  error_code?: string;
  result_url: string;
  queue_position: number | null;
  queue_total: number;
  eta_min_minutes?: number | null;
  eta_max_minutes?: number | null;
  source: 'single' | 'batch';
  batch_id?: number;
  line?: number;
  created_at: number;
}

const STORAGE_KEY = 'g3m_tracked_orders_v1';
const MAX_ITEMS = 250;
const EXPIRY_MS = 24 * 60 * 60 * 1000;

function loadStoredOrders(): TrackedOrder[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    const now = Date.now();
    return raw
      .filter(
        (item) =>
          item &&
          typeof item.cdk === 'string' &&
          Number(item.task_id) > 0 &&
          now - Number(item.created_at || now) < EXPIRY_MS
      )
      .slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

export function useTrackedOrders(lang: LangCode) {
  const [orders, setOrders] = useState<TrackedOrder[]>(loadStoredOrders);
  const [isPolling, setIsPolling] = useState(false);

  const cursorRef = useRef(0);
  const backoffRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);
  const ordersRef = useRef(orders);
  ordersRef.current = orders;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(orders.slice(0, MAX_ITEMS)));
    } catch {
      // ignore storage errors
    }
  }, [orders]);

  const activeCount = useMemo(
    () => orders.filter((o) => o.status === 'pending' || o.status === 'running').length,
    [orders]
  );

  const formatTaskMessage = useCallback(
    (status: TaskStatus, task?: { error_code?: string; message?: string; status_text?: string; result?: string }) => {
      if (status === 'pending') return t(lang, 'msg_wait_device');
      if (status === 'running') return t(lang, 'msg_processing');
      if (status === 'success') return t(lang, 'msg_full_success');
      const code = normalizedTaskErrorCode(task);
      return localizeError(lang, code || task?.error_code, publicSafeText(task?.status_text || task?.message));
    },
    [lang]
  );

  const pollNow = useCallback(async () => {
    if (inFlightRef.current) return;
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const active = ordersRef.current.filter(
      (o) => o.status === 'pending' || o.status === 'running'
    );
    if (!active.length) return;

    if (document.hidden) {
      timerRef.current = window.setTimeout(pollNow, 25000);
      return;
    }

    inFlightRef.current = true;
    setIsPolling(true);
    try {
      const slice = active.slice(0, 200);
      const data = await batchStatus(
        slice.map((item) => ({ cdk: item.cdk, task_id: item.task_id })),
        cursorRef.current
      );
      cursorRef.current = Number(data.next_cursor || 0);
      backoffRef.current = 0;

      const byId = new Map(data.tasks.map((task) => [Number(task.task_id), task]));
      setOrders((prev) =>
        prev.map((order) => {
          const updated = byId.get(Number(order.task_id));
          if (!updated) return order;
          const nextStatus = normalizeStatus(updated.status);
          const urlCandidate = updated.result_url || updated.result || '';
          const resultUrl = /^https?:\/\//i.test(urlCandidate) ? urlCandidate : order.result_url;
          return {
            ...order,
            email: updated.email || order.email,
            status: nextStatus,
            remaining: updated.remaining ?? updated.remaining_uses ?? order.remaining,
            refunded: Boolean(updated.refunded),
            error_code: updated.error_code,
            result_url: resultUrl,
            queue_position: updated.queue_position ?? null,
            queue_total: Number(updated.queue_total ?? 0),
            eta_min_minutes: updated.eta_min_minutes ?? null,
            eta_max_minutes: updated.eta_max_minutes ?? null,
            message: formatTaskMessage(nextStatus, updated),
          };
        })
      );
    } catch (err) {
      if (err instanceof ApiError && err.retryAfter) {
        backoffRef.current = Math.min(60000, Math.max(10000, err.retryAfter * 1000));
      } else {
        backoffRef.current = Math.min(60000, Math.max(15000, (backoffRef.current || 10000) * 1.5));
      }
    } finally {
      inFlightRef.current = false;
      setIsPolling(false);
    }

    const stillActive = ordersRef.current.filter(
      (o) => o.status === 'pending' || o.status === 'running'
    );
    if (stillActive.length) {
      const hasRunning = stillActive.some((o) => o.status === 'running');
      const delay = backoffRef.current || (hasRunning ? 10000 : 14000);
      timerRef.current = window.setTimeout(pollNow, delay);
    }
  }, [formatTaskMessage]);

  useEffect(() => {
    if (activeCount > 0 && !timerRef.current && !inFlightRef.current) {
      timerRef.current = window.setTimeout(pollNow, 8000);
    }
  }, [activeCount, pollNow]);

  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden && ordersRef.current.some((o) => o.status === 'pending' || o.status === 'running')) {
        pollNow();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [pollNow]);

  const addOrders = useCallback((incoming: TrackedOrder[]) => {
    setOrders((prev) => {
      const incomingIds = new Set(incoming.map((item) => item.task_id));
      const filtered = prev.filter((item) => !incomingIds.has(item.task_id));
      return [...incoming, ...filtered].slice(0, MAX_ITEMS);
    });
  }, []);

  const removeOrder = useCallback((taskId: number) => {
    setOrders((prev) => prev.filter((item) => item.task_id !== taskId));
  }, []);

  const clearCompleted = useCallback(() => {
    setOrders((prev) =>
      prev.filter((item) => item.status === 'pending' || item.status === 'running')
    );
  }, []);

  const cancelTrackedOrder = useCallback(
    async (
      order: TrackedOrder
    ): Promise<{ ok: boolean; error?: string; isMaintenance?: boolean; reason?: string }> => {
      try {
        const res = await cancelTask(order.cdk, order.task_id);
        const cancelledTask = res.task;
        const remaining = res.remaining_uses ?? cancelledTask?.remaining_uses ?? order.remaining;
        setOrders((prev) =>
          prev.map((item) =>
            item.task_id === order.task_id
              ? {
                  ...item,
                  status: 'cancelled',
                  refunded: Boolean(cancelledTask?.refunded ?? true),
                  remaining,
                  queue_position: null,
                  queue_total: 0,
                  eta_min_minutes: null,
                  eta_max_minutes: null,
                  error_code: cancelledTask?.error_code || 'cancelled',
                  message: localizeError(lang, 'cancelled'),
                }
              : item
          )
        );
        return { ok: true };
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.httpStatus === 409) {
            void pollNow();
          }
          const msg = localizeError(lang, err.errorCode, err.message);
          return {
            ok: false,
            error: err.isMaintenance && err.reason ? `${msg} (${err.reason})` : msg,
            isMaintenance: err.isMaintenance,
            reason: err.reason,
          };
        }
        return { ok: false, error: localizeError(lang, 'network_error') };
      }
    },
    [lang, pollNow]
  );

  return {
    orders,
    activeCount,
    isPolling,
    addOrders,
    removeOrder,
    clearCompleted,
    cancelTrackedOrder,
    pollNow,
  };
}
