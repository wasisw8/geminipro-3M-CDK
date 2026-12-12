import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Hash,
  KeyRound,
  Layers,
  RefreshCw,
  SearchCheck,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  ApiError,
  batchCheck,
  cancelTask,
  checkCdk,
  normalizeStatus,
  type ApiTask,
  type BatchCheckCategory,
  type BatchCheckItem,
  type BatchCheckResponse,
  type BatchCheckSummary,
  type CheckCdkResponse,
  type MaintenanceInfo,
  type QueueSnapshot,
} from '../api/gemini3m';
import { copyText } from '../hooks/useToast';
import {
  formatEtaMinutes,
  localizeError,
  normalizedTaskErrorCode,
  publicSafeText,
  t,
  type LangCode,
} from '../i18n/translations';
import { splitNonEmptyLines } from '../utils/batchParser';
import { statusPillClass } from './TrackedTasksPanel';

interface CheckCdkViewProps {
  lang: LangCode;
  maintenance: MaintenanceInfo;
  onMaintenanceDetected: (reason?: string) => void;
  onRegisterSessionCdk: (
    cdk: string,
    snapshot?: QueueSnapshot,
    maintenance?: MaintenanceInfo
  ) => void;
  onNotify: (msg: string, tone?: 'info' | 'good' | 'bad') => void;
}

function categoryPillClass(cat?: BatchCheckCategory): string {
  if (cat === 'available' || cat === 'refunded') return 'pill pill--good';
  if (cat === 'active') return 'pill pill--warn';
  if (cat === 'invalid') return 'pill pill--bad';
  return 'pill pill--plain';
}

function deriveCategory(item: BatchCheckItem): BatchCheckCategory {
  if (item.category) return item.category;
  if (!item.ok) return 'invalid';
  const latestStatus = item.latest_task ? normalizeStatus(item.latest_task.status) : null;
  if (latestStatus === 'pending' || latestStatus === 'running') return 'active';
  if ((item.remaining ?? 0) > 0) {
    return item.latest_task?.refunded ? 'refunded' : 'available';
  }
  return 'used';
}

export function CheckCdkView({
  lang,
  maintenance,
  onMaintenanceDetected,
  onRegisterSessionCdk,
  onNotify,
}: CheckCdkViewProps) {
  const [mode, setMode] = useState<'single' | 'batch'>('single');

  // Single check state
  const [singleCdk, setSingleCdk] = useState('');
  const [checkedCdk, setCheckedCdk] = useState('');
  const [singleLoading, setSingleLoading] = useState(false);
  const [singleError, setSingleError] = useState('');
  const [checkData, setCheckData] = useState<CheckCdkResponse | null>(null);
  const [tasks, setTasks] = useState<ApiTask[]>([]);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const singlePollRef = useRef<number | null>(null);

  // Batch check state
  const [batchCdksText, setBatchCdksText] = useState('');
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState('');
  const [batchResult, setBatchResult] = useState<BatchCheckResponse | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'all' | BatchCheckCategory>('all');
  const batchCursorRef = useRef(0);
  const batchPollRef = useRef<number | null>(null);

  const batchLines = splitNonEmptyLines(batchCdksText);

  useEffect(() => {
    return () => {
      if (singlePollRef.current) window.clearTimeout(singlePollRef.current);
      if (batchPollRef.current) window.clearTimeout(batchPollRef.current);
    };
  }, []);

  const runSingleCheck = async (target: string, silent = false) => {
    if (singlePollRef.current) window.clearTimeout(singlePollRef.current);
    const clean = target.trim();
    if (!clean) {
      setSingleError(t(lang, 'err_enter_cdk'));
      return;
    }

    if (!silent) {
      setSingleLoading(true);
      setSingleError('');
    }

    try {
      const res = await checkCdk(clean, true);
      const nextTasks = res.tasks || [];

      setCheckedCdk(clean);
      setCheckData(res);
      setTasks(nextTasks);
      onRegisterSessionCdk(clean, res.queue, res.maintenance);

      if (
        res.refresh_complete === false ||
        nextTasks.some((item) => item.status === 'pending' || item.status === 'running')
      ) {
        singlePollRef.current = window.setTimeout(() => {
          if (!document.hidden) void runSingleCheck(clean, true);
        }, 10000);
      }
    } catch (err) {
      if (!silent) {
        setCheckData(null);
        setTasks([]);
      }
      if (err instanceof ApiError) {
        const msg = localizeError(lang, err.errorCode, err.message);
        setSingleError(err.retryAfter ? `${msg} (${err.retryAfter}s)` : msg);
      } else {
        setSingleError(localizeError(lang, 'network_error'));
      }
    } finally {
      if (!silent) setSingleLoading(false);
    }
  };

  const handleCancelSingleTask = async (task: ApiTask) => {
    const activeKey = checkedCdk || singleCdk.trim();
    if (!activeKey || maintenance.enabled || cancellingId === task.task_id) return;
    if (!window.confirm(t(lang, 'cancel_task_confirm'))) return;
    setCancellingId(task.task_id);
    try {
      const res = await cancelTask(activeKey, task.task_id);
      const updated = res.task;
      setTasks((prev) =>
        prev.map((item) =>
          item.task_id === task.task_id
            ? {
                ...item,
                ...updated,
                status: 'cancelled',
                refunded: Boolean(updated?.refunded ?? true),
                queue_position: null,
                queue_total: 0,
                eta_min_minutes: null,
                eta_max_minutes: null,
              }
            : item
        )
      );
      if (typeof res.remaining_uses === 'number') {
        setCheckData((prev) =>
          prev ? { ...prev, remaining_uses: res.remaining_uses as number } : prev
        );
      }
      onNotify(t(lang, 'task_cancelled_ok'), 'good');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.isMaintenance) {
          onMaintenanceDetected(err.reason);
        }
        if (err.httpStatus === 409) {
          void runSingleCheck(activeKey, true);
        }
        const msg = localizeError(lang, err.errorCode, err.message);
        onNotify(err.reason ? `${msg} (${err.reason})` : msg, 'bad');
      } else {
        onNotify(localizeError(lang, 'network_error'), 'bad');
      }
    } finally {
      setCancellingId((curr) => (curr === task.task_id ? null : curr));
    }
  };

  const runBatchCheck = async (silent = false) => {
    if (batchPollRef.current) window.clearTimeout(batchPollRef.current);
    const cdks = splitNonEmptyLines(batchCdksText);
    if (!cdks.length) {
      setBatchError(t(lang, 'err_enter_cdk'));
      return;
    }
    if (cdks.length > 200) {
      setBatchError(t(lang, 'err_batch_limit'));
      return;
    }

    if (!silent) {
      batchCursorRef.current = 0;
      setCategoryFilter('all');
      setBatchLoading(true);
      setBatchError('');
    }

    try {
      const res = await batchCheck(cdks, batchCursorRef.current);
      batchCursorRef.current = Number(res.next_cursor || 0);
      setBatchResult(res);

      if (res.has_active) {
        batchPollRef.current = window.setTimeout(() => {
          if (!document.hidden) void runBatchCheck(true);
        }, 10000);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        const msg = localizeError(lang, err.errorCode, err.message);
        setBatchError(err.retryAfter ? `${msg} (${err.retryAfter}s)` : msg);
      } else {
        setBatchError(localizeError(lang, 'network_error'));
      }
    } finally {
      if (!silent) setBatchLoading(false);
    }
  };

  const batchSummary = useMemo<BatchCheckSummary | null>(() => {
    if (!batchResult) return null;
    if (batchResult.summary) return batchResult.summary;
    const counts: BatchCheckSummary = {
      total: batchResult.total,
      available: 0,
      refunded: 0,
      active: 0,
      used: 0,
      invalid: 0,
    };
    for (const item of batchResult.results) {
      const cat = deriveCategory(item);
      counts[cat]++;
    }
    return counts;
  }, [batchResult]);

  const filteredBatchResults = useMemo(() => {
    if (!batchResult) return [];
    if (categoryFilter === 'all') return batchResult.results;
    return batchResult.results.filter((item) => deriveCategory(item) === categoryFilter);
  }, [batchResult, categoryFilter]);

  const handleCopyUrl = async (taskId: number, url: string) => {
    const ok = await copyText(url);
    if (ok) {
      setCopiedId(taskId);
      onNotify(t(lang, 'copied_link'), 'good');
      window.setTimeout(() => setCopiedId(null), 1500);
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="chead">
          <div>
            <h2>
              <SearchCheck size={18} />
              {t(lang, 'hero_check_title')}
            </h2>
            <p>{t(lang, 'hero_check_sub')}</p>
          </div>
          <div className="seg" role="tablist" aria-label="Check mode">
            <button
              type="button"
              role="tab"
              aria-pressed={mode === 'single'}
              onClick={() => setMode('single')}
            >
              <KeyRound size={14} />
              {t(lang, 'check_single_tab')}
            </button>
            <button
              type="button"
              role="tab"
              aria-pressed={mode === 'batch'}
              onClick={() => setMode('batch')}
            >
              <Layers size={14} />
              {t(lang, 'check_batch_tab')}
            </button>
          </div>
        </div>

        {mode === 'single' ? (
          <div className="form-stack">
            <div className="field">
              <label className="field__label" htmlFor="check-single-cdk">
                <span>{t(lang, 'cdk_label')}</span>
              </label>
              <div className="input-row">
                <input
                  id="check-single-cdk"
                  className="input mono"
                  type="text"
                  maxLength={128}
                  placeholder={t(lang, 'cdk_placeholder')}
                  value={singleCdk}
                  onChange={(e) => setSingleCdk(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void runSingleCheck(singleCdk);
                    }
                  }}
                  spellCheck={false}
                />
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => void runSingleCheck(singleCdk)}
                  disabled={singleLoading}
                >
                  {singleLoading ? <RefreshCw size={15} className="spin" /> : <SearchCheck size={15} />}
                  {t(lang, 'check_btn_large')}
                </button>
              </div>
            </div>

            {singleError && (
              <div className="banner banner--bad" role="alert">
                <span>{singleError}</span>
              </div>
            )}

            {checkData?.refresh_complete === false && (
              <div className="banner banner--warn" aria-live="polite">
                <span>{t(lang, 'refresh_incomplete_notice')}</span>
              </div>
            )}

            {checkData && (
              <div className="g4">
                <div className="kpi kpi--sky">
                  <div className="kpi__top">
                    <span className="kpi__label">{t(lang, 'valid_cdk')}</span>
                    <span className="kpi__ico">
                      <ShieldCheck size={15} />
                    </span>
                  </div>
                  <div className="kpi__value" style={{ fontSize: 'var(--fs-xl)' }}>
                    {t(lang, 'product_gemini_3m')}
                  </div>
                  <div className="kpi__sub mono" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span>{checkData.product_code || checkData.product}</span>
                    {checkData.disabled && (
                      <span className="pill pill--bad">{t(lang, 'cdk_disabled_badge')}</span>
                    )}
                    {!checkData.disabled && checkData.redeemable === false && (
                      <span className="pill pill--warn">{t(lang, 'cdk_not_redeemable_badge')}</span>
                    )}
                  </div>
                </div>

                <div className="kpi kpi--slate">
                  <div className="kpi__top">
                    <span className="kpi__label">{t(lang, 'total_uses')}</span>
                    <span className="kpi__ico">
                      <Hash size={15} />
                    </span>
                  </div>
                  <div className="kpi__value">{checkData.total_uses}</div>
                  <div className="kpi__sub">{t(lang, 'uses_unit')}</div>
                </div>

                <div className="kpi kpi--peach">
                  <div className="kpi__top">
                    <span className="kpi__label">{t(lang, 'used_uses')}</span>
                    <span className="kpi__ico">
                      <Activity size={15} />
                    </span>
                  </div>
                  <div className="kpi__value">{checkData.used_uses}</div>
                  <div className="kpi__sub">{t(lang, 'uses_unit')}</div>
                </div>

                <div className="kpi kpi--moss">
                  <div className="kpi__top">
                    <span className="kpi__label">{t(lang, 'remaining_uses')}</span>
                    <span className="kpi__ico">
                      <CheckCircle2 size={15} />
                    </span>
                  </div>
                  <div className="kpi__value">{checkData.remaining_uses}</div>
                  <div className="kpi__sub">{t(lang, 'uses_unit')}</div>
                </div>
              </div>
            )}

            {checkData && (
              <div className="stack" style={{ gap: 10 }}>
                <div className="chead" style={{ marginBottom: 4 }}>
                  <h3>
                    {t(lang, 'check_history_title')} ({tasks.length})
                  </h3>
                </div>

                {!tasks.length ? (
                  <div className="empty">
                    <span>{t(lang, 'check_no_tasks')}</span>
                  </div>
                ) : (
                  <div className="task-list">
                    {tasks.map((task) => {
                      const st = normalizeStatus(task.status);
                      const urlCandidate = task.result_url || task.result || '';
                      const hasUrl = /^https?:\/\//i.test(urlCandidate);
                      const etaText =
                        st === 'pending' || st === 'running'
                          ? formatEtaMinutes(lang, task.eta_min_minutes, task.eta_max_minutes)
                          : '';
                      const isCancelling = cancellingId === task.task_id;
                      const msg =
                        st === 'pending'
                          ? t(lang, 'msg_wait_device')
                          : st === 'running'
                          ? t(lang, 'msg_processing')
                          : st === 'success'
                          ? t(lang, 'msg_full_success')
                          : localizeError(
                              lang,
                              normalizedTaskErrorCode(task) || task.error_code,
                              publicSafeText(task.status_text || task.message)
                            );
                      return (
                        <article key={task.task_id} className="task-item">
                          <div className="task-item__head">
                            <div className="task-item__title">
                              <span className="mono">#{task.task_id}</span>
                              <span>·</span>
                              <span>{task.email || '—'}</span>
                            </div>
                            <span className={statusPillClass(st)}>{t(lang, `status_${st}`)}</span>
                          </div>
                          <div className="task-item__msg">{msg}</div>
                          {((st === 'pending' && task.queue_position && task.queue_position > 0) ||
                            etaText ||
                            st === 'pending') && (
                            <div className="task-item__meta">
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                                {st === 'pending' && task.queue_position && task.queue_position > 0 && (
                                  <span>
                                    {t(lang, 'queue_pos_label')}: <strong>#{task.queue_position}</strong> /{' '}
                                    {task.queue_total ?? 0}
                                  </span>
                                )}
                                {etaText && (
                                  <span className="pill pill--plain">
                                    {t(lang, 'eta_label')}: <strong>{etaText}</strong>
                                  </span>
                                )}
                              </div>
                              {st === 'pending' && (
                                <button
                                  type="button"
                                  className="btn btn--sm"
                                  onClick={() => void handleCancelSingleTask(task)}
                                  disabled={isCancelling || maintenance.enabled}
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
                          )}
                          {task.refunded && (
                            <div>
                              <span className="pill pill--accent pill--plain">
                                ↩ {t(lang, 'refunded_badge')}
                              </span>
                            </div>
                          )}
                          {hasUrl && (
                            <div className="url-box">
                              <code>{urlCandidate}</code>
                              <button
                                type="button"
                                className="btn btn--sm"
                                onClick={() => handleCopyUrl(task.task_id, urlCandidate)}
                              >
                                {copiedId === task.task_id ? <Check size={13} /> : <Copy size={13} />}
                                {copiedId === task.task_id ? t(lang, 'copied_link') : t(lang, 'copy_link')}
                              </button>
                              <a
                                className="btn btn--sm btn--primary"
                                href={urlCandidate}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <ExternalLink size={13} />
                                {t(lang, 'open_link')}
                              </a>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="form-stack">
            <div className="field">
              <label className="field__label" htmlFor="check-batch-input">
                <span>{t(lang, 'check_batch_label')}</span>
                <span className="mono">{batchLines.length}/200</span>
              </label>
              <textarea
                id="check-batch-input"
                className="textarea"
                placeholder={t(lang, 'check_batch_placeholder')}
                value={batchCdksText}
                onChange={(e) => setBatchCdksText(e.target.value)}
                spellCheck={false}
              />
            </div>

            {batchError && (
              <div className="banner banner--bad" role="alert">
                <span>{batchError}</span>
              </div>
            )}

            <button
              type="button"
              className="btn btn--primary btn--lg btn--block"
              onClick={() => void runBatchCheck(false)}
              disabled={batchLoading}
            >
              {batchLoading ? <RefreshCw size={17} className="spin" /> : <SearchCheck size={17} />}
              {t(lang, 'check_batch_btn')}
            </button>

            {batchResult && batchSummary && (
              <div className="stack">
                <div className="g4">
                  <div className="kpi kpi--sky">
                    <div className="kpi__top">
                      <span className="kpi__label">{t(lang, 'total_uses')}</span>
                      <span className="kpi__ico">
                        <Layers size={15} />
                      </span>
                    </div>
                    <div className="kpi__value">{batchResult.total}</div>
                  </div>
                  <div className="kpi kpi--moss">
                    <div className="kpi__top">
                      <span className="kpi__label">{t(lang, 'check_batch_valid')}</span>
                      <span className="kpi__ico">
                        <CheckCircle2 size={15} />
                      </span>
                    </div>
                    <div className="kpi__value">{batchResult.valid}</div>
                  </div>
                  <div className="kpi kpi--clay">
                    <div className="kpi__top">
                      <span className="kpi__label">{t(lang, 'check_batch_invalid')}</span>
                      <span className="kpi__ico">
                        <XCircle size={15} />
                      </span>
                    </div>
                    <div className="kpi__value">{batchResult.invalid}</div>
                  </div>
                  <div className="kpi kpi--sand">
                    <div className="kpi__top">
                      <span className="kpi__label">{t(lang, 'check_batch_active')}</span>
                      <span className="kpi__ico">
                        <Activity size={15} />
                      </span>
                    </div>
                    <div className="kpi__value">{batchResult.has_active ? 'YES' : 'NO'}</div>
                  </div>
                </div>

                {/* Category Summary & Filter Bar */}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Category filter">
                  {(
                    [
                      ['all', t(lang, 'cat_all'), batchSummary.total],
                      ['available', t(lang, 'cat_available'), batchSummary.available],
                      ['refunded', t(lang, 'cat_refunded'), batchSummary.refunded],
                      ['active', t(lang, 'cat_active'), batchSummary.active],
                      ['used', t(lang, 'cat_used'), batchSummary.used],
                      ['invalid', t(lang, 'cat_invalid'), batchSummary.invalid],
                    ] as const
                  ).map(([catKey, label, count]) => (
                    <button
                      key={catKey}
                      type="button"
                      className={`btn btn--sm ${categoryFilter === catKey ? 'btn--primary' : ''}`}
                      onClick={() => setCategoryFilter(catKey)}
                    >
                      <span>{label}</span>
                      <span className="mono">({count})</span>
                    </button>
                  ))}
                </div>

                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>CDK</th>
                        <th>{t(lang, 'col_category')}</th>
                        <th>Quota</th>
                        <th>Tasks</th>
                        <th>Latest Task</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredBatchResults.map((item) => {
                        const cat = deriveCategory(item);
                        if (!item.ok) {
                          return (
                            <tr key={item.line}>
                              <td className="mono">{item.line}</td>
                              <td className="mono">{item.key_mask || '—'}</td>
                              <td>
                                <span className={categoryPillClass(cat)}>
                                  {t(lang, `cat_${cat}`)}
                                </span>
                              </td>
                              <td>
                                <span className="pill pill--bad">{t(lang, 'check_batch_invalid')}</span>
                              </td>
                              <td>0</td>
                              <td>{localizeError(lang, item.error_code, item.message)}</td>
                            </tr>
                          );
                        }
                        const latest = item.latest_task;
                        const latestStatus = latest ? normalizeStatus(latest.status) : null;
                        const latestEta =
                          latest && (latestStatus === 'pending' || latestStatus === 'running')
                            ? formatEtaMinutes(lang, latest.eta_min_minutes, latest.eta_max_minutes)
                            : '';
                        return (
                          <tr key={item.line}>
                            <td className="mono">{item.line}</td>
                            <td className="mono">{item.key_mask || '—'}</td>
                            <td>
                              <span className={categoryPillClass(cat)}>
                                {t(lang, `cat_${cat}`)}
                              </span>
                            </td>
                            <td className="mono">
                              <strong>{item.remaining ?? 0}</strong> / {item.total ?? 0} ({t(lang, 'used_uses')}{' '}
                              {item.used ?? 0})
                            </td>
                            <td className="mono">{item.task_count ?? 0}</td>
                            <td>
                              {latest && latestStatus ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <span className="mono">#{latest.task_id}</span>
                                  <span>{latest.email || '—'}</span>
                                  <span className={statusPillClass(latestStatus)}>
                                    {t(lang, `status_${latestStatus}`)}
                                  </span>
                                  {latestStatus === 'pending' &&
                                    latest.queue_position &&
                                    latest.queue_position > 0 && (
                                      <span className="pill pill--plain mono">
                                        #{latest.queue_position}/{latest.queue_total ?? 0}
                                      </span>
                                    )}
                                  {latestEta && (
                                    <span className="pill pill--plain">{latestEta}</span>
                                  )}
                                </div>
                              ) : (
                                <span style={{ color: 'var(--muted)' }}>{t(lang, 'check_batch_no_task')}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
