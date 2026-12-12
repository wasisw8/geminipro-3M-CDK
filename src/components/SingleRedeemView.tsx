import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Zap,
} from 'lucide-react';
import {
  ApiError,
  checkCdk,
  generateIdempotencyKey,
  getTask,
  submitTask,
  type ApiTask,
  type CheckCdkResponse,
  type MaintenanceInfo,
  type QueueSnapshot,
  type SubmitTaskPayload,
} from '../api/gemini3m';
import { copyText } from '../hooks/useToast';
import type { TrackedOrder } from '../hooks/useTrackedOrders';
import {
  formatEtaMinutes,
  localizeError,
  normalizedTaskErrorCode,
  publicSafeText,
  t,
  type LangCode,
} from '../i18n/translations';
import { isEightDigitCode, isValidEmail } from '../utils/batchParser';
import { GuideCard } from './GuideCard';
import { BUY_CDK_URL } from './AppShell';
import { statusPillClass, TrackedTasksPanel, type CancelOrderResult } from './TrackedTasksPanel';

interface SingleRedeemViewProps {
  lang: LangCode;
  orders: TrackedOrder[];
  isPolling: boolean;
  maintenance: MaintenanceInfo;
  onMaintenanceDetected: (reason?: string) => void;
  onRefreshTracked: () => void;
  onAddOrders: (orders: TrackedOrder[]) => void;
  onRemoveOrder: (taskId: number) => void;
  onCancelOrder: (order: TrackedOrder) => Promise<CancelOrderResult>;
  onClearDone: () => void;
  onRegisterSessionCdk: (
    cdk: string,
    snapshot?: QueueSnapshot,
    maintenance?: MaintenanceInfo
  ) => void;
  onJumpToGuideVideo: () => void;
  onNotify: (msg: string, tone?: 'info' | 'good' | 'bad') => void;
}

interface PendingRetryState {
  cdk: string;
  payload: SubmitTaskPayload;
  idempotencyKey: string;
}

export function SingleRedeemView({
  lang,
  orders,
  isPolling,
  maintenance,
  onMaintenanceDetected,
  onRefreshTracked,
  onAddOrders,
  onRemoveOrder,
  onCancelOrder,
  onClearDone,
  onRegisterSessionCdk,
  onJumpToGuideVideo,
  onNotify,
}: SingleRedeemViewProps) {
  const [cdk, setCdk] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [method, setMethod] = useState<'authenticator' | 'backup_code'>('authenticator');
  const [secretKey, setSecretKey] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [backup1, setBackup1] = useState('');
  const [backup2, setBackup2] = useState('');

  const [checkingCdk, setCheckingCdk] = useState(false);
  const [cdkInfo, setCdkInfo] = useState<CheckCdkResponse | null>(null);
  const [cdkTasks, setCdkTasks] = useState<ApiTask[]>([]);
  const [cdkError, setCdkError] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [duplicateNotice, setDuplicateNotice] = useState(false);
  const [pendingRetry, setPendingRetry] = useState<PendingRetryState | null>(null);

  const [activeOrder, setActiveOrder] = useState<{
    cdk: string;
    task: ApiTask;
  } | null>(null);
  const [cancellingActive, setCancellingActive] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [guideHighlight, setGuideHighlight] = useState(false);

  const cdkInputRef = useRef<HTMLInputElement | null>(null);
  const activePollTimerRef = useRef<number | null>(null);

  const latestActiveTracked = activeOrder
    ? orders.find((o) => o.task_id === activeOrder.task.task_id)
    : undefined;

  const effectiveActiveStatus = latestActiveTracked?.status || activeOrder?.task.status;
  const effectiveRemaining =
    latestActiveTracked?.remaining ??
    activeOrder?.task.remaining_uses ??
    activeOrder?.task.remaining ??
    '—';
  const effectiveResultUrl =
    latestActiveTracked?.result_url ||
    activeOrder?.task.result_url ||
    (activeOrder?.task.result && /^https?:\/\//i.test(activeOrder.task.result)
      ? activeOrder.task.result
      : '');
  const effectiveQueuePos =
    latestActiveTracked?.queue_position ?? activeOrder?.task.queue_position ?? null;
  const effectiveQueueTotal =
    latestActiveTracked?.queue_total ?? activeOrder?.task.queue_total ?? 0;
  const effectiveEtaMin =
    latestActiveTracked?.eta_min_minutes ?? activeOrder?.task.eta_min_minutes ?? null;
  const effectiveEtaMax =
    latestActiveTracked?.eta_max_minutes ?? activeOrder?.task.eta_max_minutes ?? null;
  const effectiveEtaText =
    effectiveActiveStatus === 'pending' || effectiveActiveStatus === 'running'
      ? formatEtaMinutes(lang, effectiveEtaMin, effectiveEtaMax)
      : '';

  useEffect(() => {
    return () => {
      if (activePollTimerRef.current) window.clearTimeout(activePollTimerRef.current);
    };
  }, []);

  // Poll the single active card directly via GET /tasks/{id} as well (every 10s) for immediate live queue_position
  useEffect(() => {
    if (!activeOrder) return;
    const status = effectiveActiveStatus;
    if (status !== 'pending' && status !== 'running') return;

    const timer = window.setTimeout(async () => {
      if (document.hidden) return;
      try {
        const res = await getTask(activeOrder.cdk, activeOrder.task.task_id);
        setActiveOrder({ cdk: activeOrder.cdk, task: res.task });
      } catch {
        // tracked orders poller handles fallback
      }
    }, 10000);
    activePollTimerRef.current = timer;
    return () => window.clearTimeout(timer);
  }, [activeOrder, effectiveActiveStatus]);

  const runCheckCdk = async (targetCdk: string) => {
    const clean = targetCdk.trim();
    if (!clean) {
      setCdkError(t(lang, 'err_enter_cdk'));
      setCdkInfo(null);
      setCdkTasks([]);
      return;
    }
    setCheckingCdk(true);
    setCdkError('');
    try {
      const res = await checkCdk(clean, true);
      setCdkInfo(res);
      setCdkTasks(res.tasks || []);
      onRegisterSessionCdk(clean, res.queue, res.maintenance);
    } catch (err) {
      setCdkInfo(null);
      setCdkTasks([]);
      if (err instanceof ApiError) {
        setCdkError(localizeError(lang, err.errorCode, err.message));
      } else {
        setCdkError(localizeError(lang, 'network_error'));
      }
    } finally {
      setCheckingCdk(false);
    }
  };

  const executeSubmission = async (
    submitCdk: string,
    payload: SubmitTaskPayload,
    idempotencyKey: string
  ) => {
    setSubmitting(true);
    setSubmitError('');
    setDuplicateNotice(false);
    let keepForRetry = false;

    try {
      const res = await submitTask(submitCdk, payload, idempotencyKey);
      setPendingRetry(null);
      setDuplicateNotice(Boolean(res.duplicate));

      const task = res.task;
      const urlCandidate = task.result_url || task.result || '';
      const resultUrl = /^https?:\/\//i.test(urlCandidate) ? urlCandidate : '';
      const msg =
        task.status === 'pending'
          ? t(lang, 'msg_wait_device')
          : task.status === 'running'
          ? t(lang, 'msg_processing')
          : task.status === 'success'
          ? t(lang, 'msg_full_success')
          : localizeError(
              lang,
              normalizedTaskErrorCode(task) || task.error_code,
              publicSafeText(task.status_text || task.message)
            );

      setActiveOrder({ cdk: submitCdk, task });
      onRegisterSessionCdk(submitCdk);
      onAddOrders([
        {
          cdk: submitCdk,
          task_id: task.task_id,
          email: task.email || payload.email,
          status: task.status,
          remaining: task.remaining_uses ?? task.remaining ?? '—',
          refunded: Boolean(task.refunded),
          message: msg,
          error_code: task.error_code,
          result_url: resultUrl,
          queue_position: task.queue_position ?? null,
          queue_total: Number(task.queue_total ?? 0),
          eta_min_minutes: task.eta_min_minutes ?? null,
          eta_max_minutes: task.eta_max_minutes ?? null,
          source: 'single',
          created_at: Date.now(),
        },
      ]);

      onNotify(
        res.duplicate ? t(lang, 'duplicate_task_notice') : `${t(lang, 'status_received')} #${task.task_id}`,
        'good'
      );
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.isMaintenance) {
          onMaintenanceDetected(err.reason);
          setPendingRetry(null);
          const msg = localizeError(lang, 'maintenance', err.message);
          setSubmitError(err.reason ? `${msg} (${err.reason})` : msg);
        } else {
          if (err.isOutcomeUnknown || (err.httpStatus >= 500 && err.httpStatus !== 501)) {
            keepForRetry = true;
            setPendingRetry({ cdk: submitCdk, payload, idempotencyKey });
          } else {
            setPendingRetry(null);
          }
          const msg = localizeError(lang, err.errorCode, err.message);
          setSubmitError(err.retryAfter ? `${msg} (${err.retryAfter}s)` : msg);
          if (err.errorCode === 'quota_exhausted' || err.errorCode === 'cdk_disabled') {
            void runCheckCdk(submitCdk);
          }
        }
      } else {
        setSubmitError(localizeError(lang, 'network_error'));
      }
    } finally {
      setSubmitting(false);
      if (!keepForRetry) {
        setPassword('');
        setSecretKey('');
        setBackup1('');
        setBackup2('');
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanCdk = cdk.trim();
    const cleanEmail = email.trim();

    if (!cleanCdk) {
      setSubmitError(t(lang, 'err_enter_cdk'));
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setSubmitError(t(lang, 'err_invalid_email'));
      return;
    }
    if (!password) {
      setSubmitError(t(lang, 'err_invalid_password'));
      return;
    }

    let payload: SubmitTaskPayload;
    if (method === 'backup_code') {
      const c1 = backup1.trim();
      const c2 = backup2.trim();
      if (!isEightDigitCode(c1) || !isEightDigitCode(c2) || c1 === c2) {
        setSubmitError(t(lang, 'err_need_2_distinct_backup'));
        return;
      }
      payload = {
        email: cleanEmail,
        password,
        verification_method: 'backup_code',
        backup_code_1: c1,
        backup_code_2: c2,
      };
    } else {
      const cleanSecret = secretKey.replace(/\s+/g, '');
      if (cleanSecret.length < 8) {
        setSubmitError(t(lang, 'err_invalid_2fa_format'));
        return;
      }
      payload = {
        email: cleanEmail,
        password,
        verification_method: 'authenticator',
        secret_key: cleanSecret,
      };
    }

    const idempotencyKey = generateIdempotencyKey();
    await executeSubmission(cleanCdk, payload, idempotencyKey);
  };

  const handleSafeRetry = async () => {
    if (!pendingRetry) return;
    await executeSubmission(pendingRetry.cdk, pendingRetry.payload, pendingRetry.idempotencyKey);
  };

  const handleRedeemAnother = () => {
    setActiveOrder(null);
    setCdk('');
    setEmail('');
    setPassword('');
    setSecretKey('');
    setBackup1('');
    setBackup2('');
    setCdkInfo(null);
    setCdkTasks([]);
    setCdkError('');
    setSubmitError('');
    setDuplicateNotice(false);
    setPendingRetry(null);
    window.setTimeout(() => cdkInputRef.current?.focus(), 100);
  };

  const handleCancelActive = async () => {
    if (!activeOrder || maintenance.enabled || cancellingActive) return;
    if (!window.confirm(t(lang, 'cancel_task_confirm'))) return;
    const orderTarget: TrackedOrder = latestActiveTracked || {
      cdk: activeOrder.cdk,
      task_id: activeOrder.task.task_id,
      email: activeOrder.task.email,
      status: effectiveActiveStatus || 'pending',
      remaining: effectiveRemaining,
      refunded: Boolean(activeOrder.task.refunded),
      message: '',
      result_url: effectiveResultUrl,
      queue_position: effectiveQueuePos,
      queue_total: effectiveQueueTotal,
      source: 'single',
      created_at: Date.now(),
    };
    setCancellingActive(true);
    try {
      const res = await onCancelOrder(orderTarget);
      if (res.ok) {
        setActiveOrder((prev) =>
          prev
            ? {
                ...prev,
                task: {
                  ...prev.task,
                  status: 'cancelled',
                  refunded: true,
                  queue_position: null,
                  queue_total: 0,
                  eta_min_minutes: null,
                  eta_max_minutes: null,
                },
              }
            : prev
        );
        onNotify(t(lang, 'task_cancelled_ok'), 'good');
      } else {
        if (res.isMaintenance) {
          onMaintenanceDetected(res.reason);
        }
        onNotify(res.error || t(lang, 'task_not_cancelable'), 'bad');
      }
    } finally {
      setCancellingActive(false);
    }
  };

  const handleCopyActiveUrl = async () => {
    if (!effectiveResultUrl) return;
    const ok = await copyText(effectiveResultUrl);
    if (ok) {
      setCopiedUrl(true);
      onNotify(t(lang, 'copied_link'), 'good');
      window.setTimeout(() => setCopiedUrl(false), 1500);
    }
  };

  const jumpToGuide = () => {
    const el = document.getElementById('pixel-guide-card');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setGuideHighlight(true);
    window.setTimeout(() => setGuideHighlight(false), 1800);
  };

  const stepState = {
    step1Done: Boolean(cdkInfo || activeOrder),
    step2Done: effectiveActiveStatus === 'success',
    step2Now: effectiveActiveStatus === 'pending' || effectiveActiveStatus === 'running',
    step3Done: effectiveActiveStatus === 'success',
  };

  const progressWidth =
    effectiveActiveStatus === 'pending'
      ? '28%'
      : effectiveActiveStatus === 'running'
      ? '66%'
      : '100%';

  return (
    <div className="grid-main">
      {/* Left Stack: Single Redeem Form + Active Task Progress */}
      <div className="stack">
        <section className="card">
          {/* Foundra 3-Step Stepper */}
          <ol className="steps" aria-label="Redeem progress">
            <li className={stepState.step1Done ? 'is-done' : 'is-now'}>
              <span className="steps__dot">{stepState.step1Done ? '✓' : '1'}</span>
              <span className="steps__bar">
                <span className="steps__fill" />
              </span>
              <small>{t(lang, 'step_verify')}</small>
            </li>
            <li
              className={
                stepState.step2Done ? 'is-done' : stepState.step2Now ? 'is-now' : ''
              }
            >
              <span className="steps__dot">{stepState.step2Done ? '✓' : '2'}</span>
              <span className="steps__bar">
                <span className="steps__fill" />
              </span>
              <small>{t(lang, 'step_processing')}</small>
            </li>
            <li className={stepState.step3Done ? 'is-done' : ''}>
              <span className="steps__dot">{stepState.step3Done ? '✓' : '3'}</span>
              <small>{t(lang, 'step_done')}</small>
            </li>
          </ol>

          <div className="chead">
            <div>
              <h2>
                <KeyRound size={18} />
                {t(lang, 'single_card_title')}
              </h2>
            </div>
            <span className="pill pill--accent pill--plain">
              <Lock size={12} />
              {t(lang, 'locked_type_label')}
            </span>
          </div>

          <form className="form-stack" onSubmit={handleSubmit} autoComplete="off" noValidate>
            {/* CDK + Check Button */}
            <div className="field">
              <div className="field__label">
                <label htmlFor="single-cdk">{t(lang, 'cdk_label')}</label>
                <a
                  href={BUY_CDK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn--sm"
                  style={{ height: 26, padding: '0 10px', fontSize: 'var(--fs-2xs)', textTransform: 'none', letterSpacing: 0 }}
                >
                  <ShoppingBag size={12} />
                  {t(lang, 'buy_cdk')}
                  <ExternalLink size={11} />
                </a>
              </div>
              <div className="input-row">
                <input
                  ref={cdkInputRef}
                  id="single-cdk"
                  className="input mono"
                  type="text"
                  maxLength={128}
                  placeholder={t(lang, 'cdk_placeholder')}
                  value={cdk}
                  onChange={(e) => {
                    setCdk(e.target.value);
                    setCdkError('');
                    setPendingRetry(null);
                  }}
                  spellCheck={false}
                  required
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() => runCheckCdk(cdk)}
                  disabled={checkingCdk}
                >
                  {checkingCdk && <RefreshCw size={15} className="spin" />}
                  {t(lang, 'check_btn')}
                </button>
              </div>
            </div>

            {cdkError && (
              <div className="banner banner--bad" role="alert">
                <span>{cdkError}</span>
              </div>
            )}

            {cdkInfo && (
              <div
                className={`banner ${cdkInfo.disabled || cdkInfo.redeemable === false ? 'banner--warn' : 'banner--good'}`}
                aria-live="polite"
              >
                <div className="banner__body">
                  <strong style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span>
                      {t(lang, 'valid_cdk')} · {t(lang, 'product_gemini_3m')}
                      {cdkInfo.product_code ? ` (${cdkInfo.product_code})` : ''}
                    </span>
                    {cdkInfo.disabled && (
                      <span className="pill pill--bad">{t(lang, 'cdk_disabled_badge')}</span>
                    )}
                    {!cdkInfo.disabled && cdkInfo.redeemable === false && (
                      <span className="pill pill--warn">{t(lang, 'cdk_not_redeemable_badge')}</span>
                    )}
                  </strong>
                  <span>
                    {t(lang, 'remaining_uses')}:{' '}
                    <strong>
                      {cdkInfo.remaining_uses}/{cdkInfo.total_uses}
                    </strong>{' '}
                    {t(lang, 'uses_unit')} ({t(lang, 'used_uses')}: {cdkInfo.used_uses})
                  </span>
                  {cdkInfo.refresh_complete === false && (
                    <span style={{ fontSize: 'var(--fs-xs)', opacity: 0.9 }}>
                      {t(lang, 'refresh_incomplete_notice')}
                    </span>
                  )}
                </div>
              </div>
            )}

            {cdkTasks.length > 0 && (
              <div className="card card--subtle" style={{ padding: 12 }}>
                <div
                  style={{
                    fontSize: 'var(--fs-xs)',
                    fontWeight: 700,
                    marginBottom: 8,
                    color: 'var(--muted)',
                    textTransform: 'uppercase',
                  }}
                >
                  {t(lang, 'check_history_title')} ({cdkTasks.length})
                </div>
                <div className="task-list" style={{ maxHeight: 210 }}>
                  {cdkTasks.slice(0, 8).map((task) => {
                    const code = normalizedTaskErrorCode(task);
                    const msg =
                      task.status === 'success'
                        ? t(lang, 'msg_full_success')
                        : task.status === 'pending'
                        ? t(lang, 'msg_wait_device')
                        : task.status === 'running'
                        ? t(lang, 'msg_processing')
                        : localizeError(lang, code || task.error_code, publicSafeText(task.status_text || task.message));
                    const taskEta =
                      task.status === 'pending' || task.status === 'running'
                        ? formatEtaMinutes(lang, task.eta_min_minutes, task.eta_max_minutes)
                        : '';
                    return (
                      <div key={task.task_id} className="task-item" style={{ padding: 10 }}>
                        <div className="task-item__head">
                          <span className="task-item__title">
                            <span className="mono">#{task.task_id}</span> · {task.email}
                          </span>
                          <span className={statusPillClass(task.status)}>
                            {t(lang, `status_${task.status}`)}
                          </span>
                        </div>
                        <div className="task-item__msg">{msg}</div>
                        {((task.status === 'pending' && task.queue_position && task.queue_position > 0) || taskEta) && (
                          <div className="task-item__meta">
                            {task.status === 'pending' && task.queue_position && task.queue_position > 0 && (
                              <span>
                                {t(lang, 'queue_pos_label')}: <strong>#{task.queue_position}</strong> /{' '}
                                {task.queue_total ?? 0}
                              </span>
                            )}
                            {taskEta && (
                              <span>
                                {t(lang, 'eta_label')}: <strong>{taskEta}</strong>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Google Account Email & Password */}
            <div className="g2">
              <div className="field">
                <label className="field__label" htmlFor="single-email">
                  <span>{t(lang, 'email_label')}</span>
                </label>
                <input
                  id="single-email"
                  className="input"
                  type="email"
                  maxLength={254}
                  placeholder={t(lang, 'email_placeholder')}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setPendingRetry(null);
                  }}
                  required
                />
              </div>

              <div className="field">
                <label className="field__label" htmlFor="single-password">
                  <span>{t(lang, 'password_label')}</span>
                </label>
                <div className="input-wrap">
                  <input
                    id="single-password"
                    className="input input--has-action"
                    type={showPassword ? 'text' : 'password'}
                    maxLength={512}
                    placeholder={t(lang, 'password_placeholder')}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setPendingRetry(null);
                    }}
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="input-reveal"
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? t(lang, 'hide') : t(lang, 'show')}
                  </button>
                </div>
              </div>
            </div>

            {/* Verification Method (Full-Width Segmented Control) */}
            <div className="field">
              <span className="field__label">{t(lang, 'verification_method_label')}</span>
              <div className="seg seg--block" role="group" aria-label={t(lang, 'verification_method_label')}>
                <button
                  type="button"
                  aria-pressed={method === 'authenticator'}
                  onClick={() => {
                    setMethod('authenticator');
                    setPendingRetry(null);
                  }}
                >
                  {t(lang, 'verification_auth')}
                </button>
                <button
                  type="button"
                  aria-pressed={method === 'backup_code'}
                  onClick={() => {
                    setMethod('backup_code');
                    setPendingRetry(null);
                  }}
                >
                  {t(lang, 'verification_backup')}
                </button>
              </div>
            </div>

            {method === 'authenticator' ? (
              <div className="field">
                <label className="field__label" htmlFor="single-2fa">
                  <span>{t(lang, 'twofa_label')}</span>
                </label>
                <div className="input-wrap">
                  <input
                    id="single-2fa"
                    className="input input--has-action mono"
                    type={showSecret ? 'text' : 'password'}
                    maxLength={128}
                    placeholder={t(lang, 'twofa_placeholder')}
                    value={secretKey}
                    onChange={(e) => {
                      setSecretKey(e.target.value);
                      setPendingRetry(null);
                    }}
                    required
                  />
                  <button
                    type="button"
                    className="input-reveal"
                    onClick={() => setShowSecret((v) => !v)}
                  >
                    {showSecret ? t(lang, 'hide') : t(lang, 'show')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="field">
                <span className="field__label">{t(lang, 'backup_label')}</span>
                <div className="g2">
                  <input
                    className="input mono"
                    inputMode="numeric"
                    maxLength={8}
                    placeholder={t(lang, 'backup_1_placeholder')}
                    value={backup1}
                    onChange={(e) => {
                      setBackup1(e.target.value.replace(/\D+/g, '').slice(0, 8));
                      setPendingRetry(null);
                    }}
                    required
                  />
                  <input
                    className="input mono"
                    inputMode="numeric"
                    maxLength={8}
                    placeholder={t(lang, 'backup_2_placeholder')}
                    value={backup2}
                    onChange={(e) => {
                      setBackup2(e.target.value.replace(/\D+/g, '').slice(0, 8));
                      setPendingRetry(null);
                    }}
                    required
                  />
                </div>
              </div>
            )}

            {/* Credential Warning + Quick Jump Buttons */}
            <div className="banner banner--warn">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="banner__body">
                <strong>{t(lang, 'credential_note_title')}</strong>
                <span>{t(lang, 'credential_note_backup')}</span>
              </div>
              <div className="banner__actions">
                <button type="button" className="btn btn--sm" onClick={jumpToGuide}>
                  <BookOpen size={14} />
                  {t(lang, 'guide_req_btn')}
                </button>
                <button type="button" className="btn btn--sm" onClick={onJumpToGuideVideo}>
                  <PlayCircle size={14} />
                  {t(lang, 'guide_video_btn')}
                </button>
              </div>
            </div>

            {submitError && (
              <div className="banner banner--bad" role="alert">
                <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div className="banner__body">
                  <span>{submitError}</span>
                </div>
              </div>
            )}

            {pendingRetry && (
              <div className="banner banner--warn" role="alert">
                <div className="banner__body">
                  <strong>{t(lang, 'safe_retry_title')}</strong>
                  <span>{t(lang, 'safe_retry_desc')}</span>
                </div>
                <div className="banner__actions">
                  <button
                    type="button"
                    className="btn btn--sm btn--primary"
                    onClick={handleSafeRetry}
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
                ? t(lang, 'busy_sending')
                : t(lang, 'start_redeem_btn')}
            </button>

            <div className="banner banner--info">
              <span>{t(lang, 'post_upgrade_warn')}</span>
            </div>
          </form>
        </section>

        {/* Active Order Live Progress Card */}
        {activeOrder && (
          <section className="card" aria-live="polite">
            <div className="chead">
              <div>
                <h2>
                  {effectiveActiveStatus === 'success'
                    ? t(lang, 'status_success_title')
                    : effectiveActiveStatus === 'failed' || effectiveActiveStatus === 'cancelled'
                    ? t(lang, 'status_failed_title')
                    : effectiveActiveStatus === 'running'
                    ? t(lang, 'status_running_title')
                    : t(lang, 'status_received')}
                </h2>
                <p>{activeOrder.task.email}</p>
              </div>
              <span className={statusPillClass(effectiveActiveStatus || 'pending')}>
                {t(lang, `status_${effectiveActiveStatus || 'pending'}`)}
              </span>
            </div>

            {duplicateNotice && (
              <div className="banner banner--info" style={{ marginBottom: 12 }}>
                <span>{t(lang, 'duplicate_task_notice')}</span>
              </div>
            )}

            <div className="pb__track" style={{ marginBottom: 12 }}>
              <div
                className={`pb__fill ${
                  effectiveActiveStatus === 'success'
                    ? 'is-good'
                    : effectiveActiveStatus === 'failed' || effectiveActiveStatus === 'cancelled'
                    ? 'is-bad'
                    : ''
                }`}
                style={{ width: progressWidth }}
              />
            </div>

            <div className="g2" style={{ marginBottom: 12 }}>
              <div className="kpi kpi--sky">
                <div className="kpi__label">{t(lang, 'task_id_label')}</div>
                <div className="kpi__value mono">#{activeOrder.task.task_id}</div>
                {(effectiveActiveStatus === 'pending' && effectiveQueuePos) || effectiveEtaText ? (
                  <div className="kpi__sub">
                    {effectiveActiveStatus === 'pending' && effectiveQueuePos ? (
                      <>
                        {t(lang, 'queue_pos_label')}: #{effectiveQueuePos} / {effectiveQueueTotal}
                      </>
                    ) : null}
                    {effectiveActiveStatus === 'pending' && effectiveQueuePos && effectiveEtaText ? ' · ' : ''}
                    {effectiveEtaText ? `${t(lang, 'eta_label')}: ${effectiveEtaText}` : null}
                  </div>
                ) : null}
              </div>
              <div className="kpi kpi--moss">
                <div className="kpi__label">{t(lang, 'remaining_uses')}</div>
                <div className="kpi__value">{effectiveRemaining}</div>
                <div className="kpi__sub">{t(lang, 'uses_unit')}</div>
              </div>
            </div>

            <p style={{ margin: '0 0 12px', fontWeight: 600 }}>
              {latestActiveTracked?.message ||
                (effectiveActiveStatus === 'pending'
                  ? t(lang, 'msg_wait_device')
                  : effectiveActiveStatus === 'running'
                  ? t(lang, 'msg_processing')
                  : effectiveActiveStatus === 'success'
                  ? t(lang, 'msg_full_success')
                  : localizeError(
                      lang,
                      normalizedTaskErrorCode(activeOrder.task) || activeOrder.task.error_code,
                      publicSafeText(activeOrder.task.message)
                    ))}
            </p>

            {effectiveResultUrl && (
              <div className="url-box" style={{ marginBottom: 12 }}>
                <code>{effectiveResultUrl}</code>
                <button type="button" className="btn btn--sm" onClick={handleCopyActiveUrl}>
                  {copiedUrl ? <Check size={13} /> : <Copy size={13} />}
                  {copiedUrl ? t(lang, 'copied_link') : t(lang, 'copy_link')}
                </button>
                <a
                  className="btn btn--sm btn--primary"
                  href={effectiveResultUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={13} />
                  {t(lang, 'open_link')}
                </a>
              </div>
            )}

            {effectiveActiveStatus === 'pending' && (
              <button
                type="button"
                className="btn btn--block"
                style={{ marginBottom: 8 }}
                onClick={() => void handleCancelActive()}
                disabled={cancellingActive || maintenance.enabled}
              >
                {cancellingActive ? (
                  <RefreshCw size={15} className="spin" />
                ) : (
                  <Ban size={15} />
                )}
                {cancellingActive ? t(lang, 'cancelling_task') : t(lang, 'cancel_task_btn')}
              </button>
            )}

            {['success', 'failed', 'cancelled'].includes(effectiveActiveStatus || '') && (
              <button
                type="button"
                className="btn btn--block"
                onClick={handleRedeemAnother}
              >
                {t(lang, 'redeem_another_btn')}
              </button>
            )}
          </section>
        )}
      </div>

      {/* Right Stack: Tracked Tasks + Always-Visible Account Guide */}
      <div className="stack">
        <TrackedTasksPanel
          lang={lang}
          orders={orders}
          isPolling={isPolling}
          maintenance={maintenance}
          onRefresh={onRefreshTracked}
          onRemove={onRemoveOrder}
          onCancelOrder={onCancelOrder}
          onMaintenanceDetected={onMaintenanceDetected}
          onClearDone={onClearDone}
          onRedeemAnother={handleRedeemAnother}
          onNotify={onNotify}
        />
        <GuideCard lang={lang} highlighted={guideHighlight} />
      </div>
    </div>
  );
}
