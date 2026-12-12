import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Eye,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  Users,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  ApiError,
  generateIdempotencyKey,
  submitBatchTasks,
  type BatchTaskEntry,
  type MaintenanceInfo,
} from '../api/gemini3m';
import type { TrackedOrder } from '../hooks/useTrackedOrders';
import { formatEtaMinutes, localizeError, t, type LangCode } from '../i18n/translations';
import { validateBatchInputs } from '../utils/batchParser';
import { statusPillClass, type CancelOrderResult } from './TrackedTasksPanel';

interface BatchRedeemViewProps {
  lang: LangCode;
  orders: TrackedOrder[];
  isPolling: boolean;
  maintenance: MaintenanceInfo;
  onMaintenanceDetected: (reason?: string) => void;
  onRefreshTracked: () => void;
  onAddOrders: (orders: TrackedOrder[]) => void;
  onCancelOrder: (order: TrackedOrder) => Promise<CancelOrderResult>;
  onNotify: (msg: string, tone?: 'info' | 'good' | 'bad') => void;
}

export function BatchRedeemView({
  lang,
  orders,
  isPolling,
  maintenance,
  onMaintenanceDetected,
  onRefreshTracked,
  onAddOrders,
  onCancelOrder,
  onNotify,
}: BatchRedeemViewProps) {
  const [cdksText, setCdksText] = useState('');
  const [accountsText, setAccountsText] = useState('');
  const [showPreview, setShowPreview] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [submitBanner, setSubmitBanner] = useState<{
    tone: 'good' | 'bad';
    text: string;
  } | null>(null);

  const [pendingRetry, setPendingRetry] = useState<{
    entries: BatchTaskEntry[];
    idempotencyKey: string;
  } | null>(null);

  const validation = useMemo(
    () => validateBatchInputs(cdksText, accountsText),
    [cdksText, accountsText]
  );

  const batchOrders = useMemo(
    () => orders.filter((item) => item.source === 'batch'),
    [orders]
  );

  const batchSummary = useMemo(() => {
    let success = 0;
    let failed = 0;
    let active = 0;
    for (const o of batchOrders) {
      if (o.status === 'success') success++;
      else if (o.status === 'failed' || o.status === 'cancelled') failed++;
      else active++;
    }
    return {
      total: batchOrders.length,
      completed: success + failed,
      success,
      failed,
      active,
    };
  }, [batchOrders]);

  const executeBatch = async (entries: BatchTaskEntry[], idempotencyKey: string) => {
    setSubmitting(true);
    setSubmitBanner(null);
    let keepRetry = false;
    try {
      const res = await submitBatchTasks(entries, idempotencyKey);
      setPendingRetry(null);
      const text = t(lang, 'batch_success_msg', {
        accepted: res.accepted,
        total: entries.length,
        rejected: res.rejected,
      });
      setSubmitBanner({ tone: 'good', text });
      onNotify(text, 'good');

      const batchId = Date.now();
      const newTracked: TrackedOrder[] = (res.tasks || []).map((task) => {
        const entry = entries[task.line - 1];
        return {
          cdk: entry?.cdk || '',
          task_id: Number(task.task_id),
          email: task.email || entry?.email || '',
          status: 'pending',
          remaining: task.remaining ?? '—',
          refunded: false,
          message: t(lang, 'msg_submitted'),
          result_url: '',
          queue_position: null,
          queue_total: 0,
          source: 'batch',
          batch_id: batchId,
          line: task.line,
          created_at: batchId,
        };
      });
      if (newTracked.length) {
        onAddOrders(newTracked);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.isMaintenance) {
          onMaintenanceDetected(err.reason);
          setPendingRetry(null);
          const msg = localizeError(lang, 'maintenance', err.message);
          setSubmitBanner({
            tone: 'bad',
            text: err.reason ? `${msg} (${err.reason})` : msg,
          });
        } else {
          if (err.isOutcomeUnknown || (err.httpStatus >= 500 && err.httpStatus !== 501)) {
            keepRetry = true;
            setPendingRetry({ entries, idempotencyKey });
          } else {
            setPendingRetry(null);
          }
          const msg = localizeError(lang, err.errorCode, err.message);
          setSubmitBanner({
            tone: 'bad',
            text: err.retryAfter ? `${msg} (${err.retryAfter}s)` : msg,
          });
        }
      } else {
        setSubmitBanner({ tone: 'bad', text: localizeError(lang, 'network_error') });
      }
    } finally {
      setSubmitting(false);
      if (!keepRetry) {
        // Keep CDKs or clear? Clear accounts text only on success? Keep current form untouched on validation error, clear on success.
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!validation.cdks.length || !validation.accounts.length) {
      setSubmitBanner({ tone: 'bad', text: t(lang, 'err_batch_empty') });
      return;
    }
    if (validation.cdks.length > 200 || validation.accounts.length > 200) {
      setSubmitBanner({ tone: 'bad', text: t(lang, 'err_batch_limit') });
      return;
    }
    if (validation.cdks.length !== validation.accounts.length) {
      setSubmitBanner({
        tone: 'bad',
        text: t(lang, 'batch_pair_mismatch', {
          cdks: validation.cdks.length,
          accounts: validation.accounts.length,
        }),
      });
      return;
    }
    if (!validation.allValid) {
      setShowPreview(true);
      setSubmitBanner({ tone: 'bad', text: localizeError(lang, 'invalid_account_lines') });
      return;
    }

    const key = generateIdempotencyKey();
    await executeBatch(validation.entries, key);
  };

  const pairMatchState =
    !validation.cdks.length && !validation.accounts.length
      ? 'empty'
      : validation.isMatched
      ? 'matched'
      : 'mismatch';

  return (
    <div className="stack">
      {/* Pastel KPI Strip */}
      <div className="g4">
        <div className="kpi kpi--sky">
          <div className="kpi__top">
            <span className="kpi__label">{t(lang, 'kpi_cdks')}</span>
            <span className="kpi__ico">
              <KeyRound size={15} />
            </span>
          </div>
          <div className="kpi__value">{validation.cdks.length}</div>
          <div className="kpi__sub">/ 200</div>
        </div>

        <div className="kpi kpi--peach">
          <div className="kpi__top">
            <span className="kpi__label">{t(lang, 'kpi_accounts')}</span>
            <span className="kpi__ico">
              <Users size={15} />
            </span>
          </div>
          <div className="kpi__value">{validation.accounts.length}</div>
          <div className="kpi__sub">/ 200</div>
        </div>

        <div
          className={`kpi ${
            pairMatchState === 'matched'
              ? 'kpi--moss'
              : pairMatchState === 'mismatch'
              ? 'kpi--clay'
              : 'kpi--slate'
          }`}
        >
          <div className="kpi__top">
            <span className="kpi__label">{t(lang, 'kpi_pair_status')}</span>
            <span className="kpi__ico">
              {pairMatchState === 'matched' ? (
                <CheckCircle2 size={15} />
              ) : pairMatchState === 'mismatch' ? (
                <XCircle size={15} />
              ) : (
                <Layers size={15} />
              )}
            </span>
          </div>
          <div className="kpi__value">
            {pairMatchState === 'matched'
              ? t(lang, 'kpi_matched')
              : pairMatchState === 'mismatch'
              ? t(lang, 'kpi_mismatch')
              : '—'}
          </div>
          <div className="kpi__sub">
            {pairMatchState === 'matched'
              ? `${validation.matchedCount} pairs`
              : `${validation.cdks.length} ↔ ${validation.accounts.length}`}
          </div>
        </div>

        <div className="kpi kpi--sand">
          <div className="kpi__top">
            <span className="kpi__label">{t(lang, 'kpi_max_limit')}</span>
            <span className="kpi__ico">
              <Lock size={15} />
            </span>
          </div>
          <div className="kpi__value">200</div>
          <div className="kpi__sub">FULL · Atomic</div>
        </div>
      </div>

      {/* Dual-Pane Batch Form */}
      <section className="card">
        <div className="chead">
          <div>
            <h2>
              <Layers size={18} />
              {t(lang, 'hero_batch_title')}
            </h2>
            <p>{t(lang, 'hero_batch_sub')}</p>
          </div>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setShowPreview((v) => !v)}
          >
            <Eye size={14} />
            {t(lang, 'batch_preview_toggle')}
          </button>
        </div>

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="g2">
            <div className="field">
              <label className="field__label" htmlFor="batch-cdks">
                <span>{t(lang, 'batch_cdks_label')}</span>
                <span className="mono">{validation.cdks.length}/200</span>
              </label>
              <textarea
                id="batch-cdks"
                className="textarea"
                placeholder={t(lang, 'batch_cdks_placeholder')}
                value={cdksText}
                onChange={(e) => {
                  setCdksText(e.target.value);
                  setPendingRetry(null);
                }}
                spellCheck={false}
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="batch-accounts">
                <span>{t(lang, 'batch_accounts_label')}</span>
                <span className="mono">{validation.accounts.length}/200</span>
              </label>
              <textarea
                id="batch-accounts"
                className="textarea"
                placeholder={t(lang, 'batch_accounts_placeholder')}
                value={accountsText}
                onChange={(e) => {
                  setAccountsText(e.target.value);
                  setPendingRetry(null);
                }}
                spellCheck={false}
              />
            </div>
          </div>

          <div
            className={`banner ${
              pairMatchState === 'matched'
                ? 'banner--good'
                : pairMatchState === 'mismatch'
                ? 'banner--bad'
                : 'banner--info'
            }`}
          >
            <span>
              {pairMatchState === 'empty'
                ? t(lang, 'batch_pair_empty')
                : pairMatchState === 'matched'
                ? t(lang, 'batch_pair_match', { count: validation.cdks.length })
                : t(lang, 'batch_pair_mismatch', {
                    cdks: validation.cdks.length,
                    accounts: validation.accounts.length,
                  })}
            </span>
          </div>

          <div className="banner banner--warn">
            <Lock size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <div className="banner__body">
              <span>{t(lang, 'batch_locked_note')}</span>
            </div>
          </div>

          {showPreview && validation.accounts.length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>CDK</th>
                    <th>Email</th>
                    <th>{t(lang, 'verification_method_label')}</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {validation.accounts.map((acc) => (
                    <tr key={acc.line}>
                      <td className="mono">{acc.line}</td>
                      <td className="mono">{validation.cdks[acc.line - 1] || '—'}</td>
                      <td>{acc.email || '—'}</td>
                      <td>
                        {acc.verification_method === 'backup_code'
                          ? t(lang, 'verification_backup')
                          : acc.verification_method === 'authenticator'
                          ? t(lang, 'verification_auth')
                          : '—'}
                      </td>
                      <td>
                        {acc.valid ? (
                          <span className="pill pill--good">OK</span>
                        ) : (
                          <span className="pill pill--bad">
                            {acc.errorKey ? t(lang, acc.errorKey) : 'Invalid'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {submitBanner && (
            <div
              className={`banner ${submitBanner.tone === 'good' ? 'banner--good' : 'banner--bad'}`}
              role="alert"
            >
              <span>{submitBanner.text}</span>
            </div>
          )}

          {pendingRetry && (
            <div className="banner banner--warn" role="alert">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="banner__body">
                <strong>{t(lang, 'safe_retry_title')}</strong>
                <span>{t(lang, 'safe_retry_desc')}</span>
              </div>
              <div className="banner__actions">
                <button
                  type="button"
                  className="btn btn--sm btn--primary"
                  onClick={() => executeBatch(pendingRetry.entries, pendingRetry.idempotencyKey)}
                  disabled={submitting}
                >
                  {submitting && <RefreshCw size={13} className="spin" />}
                  {t(lang, 'safe_retry_btn')}
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => setPendingRetry(null)}
                >
                  {t(lang, 'dismiss')}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            className="btn btn--primary btn--lg btn--block"
            disabled={submitting || maintenance.enabled}
          >
            {submitting ? <RefreshCw size={18} className="spin" /> : <Zap size={18} />}
            {maintenance.enabled
              ? t(lang, 'maintenance_badge')
              : submitting
              ? t(lang, 'batch_sending')
              : t(lang, 'batch_submit_btn')}
          </button>
        </form>
      </section>

      {/* Batch Task Tracker */}
      {batchOrders.length > 0 && (
        <section id="batch-tracker" className="card" aria-live="polite">
          <div className="chead">
            <div>
              <h2>{t(lang, 'batch_tracker_title')}</h2>
              <p>{t(lang, 'batch_tracker_sub')}</p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="pill pill--plain mono">
                {batchSummary.completed}/{batchSummary.total} · ✅ {batchSummary.success} · ❌{' '}
                {batchSummary.failed} · ⏳ {batchSummary.active}
              </span>
              {batchSummary.active > 0 && (
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={onRefreshTracked}
                  disabled={isPolling}
                >
                  <RefreshCw size={13} className={isPolling ? 'spin' : ''} />
                  {t(lang, 'refresh_now')}
                </button>
              )}
            </div>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Task</th>
                  <th>Email</th>
                  <th>Status</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {batchOrders.map((order) => {
                  const etaText =
                    order.status === 'pending' || order.status === 'running'
                      ? formatEtaMinutes(lang, order.eta_min_minutes, order.eta_max_minutes)
                      : '';
                  const isCancelling = cancellingId === order.task_id;
                  return (
                    <tr key={order.task_id}>
                      <td className="mono">{order.line || '—'}</td>
                      <td className="mono">#{order.task_id}</td>
                      <td>{order.email || '—'}</td>
                      <td>
                        <span className={statusPillClass(order.status)}>
                          {t(lang, `status_${order.status}`)}
                        </span>
                      </td>
                      <td>
                        <div>{order.message}</div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                          {order.status === 'pending' && order.queue_position && order.queue_position > 0 && (
                            <span className="pill pill--plain mono">
                              {t(lang, 'queue_pos_label')}: #{order.queue_position} / {order.queue_total}
                            </span>
                          )}
                          {etaText && (
                            <span className="pill pill--plain">
                              {t(lang, 'eta_label')}: {etaText}
                            </span>
                          )}
                          {order.refunded && (
                            <span className="pill pill--accent pill--plain">
                              ↩ {t(lang, 'refunded_badge')}
                            </span>
                          )}
                          {order.status === 'pending' && (
                            <button
                              type="button"
                              className="btn btn--sm"
                              disabled={isCancelling || maintenance.enabled}
                              onClick={async () => {
                                if (maintenance.enabled || isCancelling) return;
                                if (!window.confirm(t(lang, 'cancel_task_confirm'))) return;
                                setCancellingId(order.task_id);
                                try {
                                  const res = await onCancelOrder(order);
                                  if (res.ok) {
                                    onNotify(t(lang, 'task_cancelled_ok'), 'good');
                                  } else {
                                    if (res.isMaintenance) onMaintenanceDetected(res.reason);
                                    onNotify(res.error || t(lang, 'task_not_cancelable'), 'bad');
                                  }
                                } finally {
                                  setCancellingId((curr) => (curr === order.task_id ? null : curr));
                                }
                              }}
                            >
                              {isCancelling ? (
                                <RefreshCw size={12} className="spin" />
                              ) : (
                                <Ban size={12} />
                              )}
                              {isCancelling ? t(lang, 'cancelling_task') : t(lang, 'cancel_task_btn')}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
