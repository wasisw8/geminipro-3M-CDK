import { useEffect, useRef, useState } from 'react';
import {
  Activity,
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
  batchStatus,
  getBalance,
  listTasks,
  normalizeStatus,
  type ApiTask,
  type BalanceResponse,
  type BatchCheckResponse,
  type QueueSnapshot,
} from '../api/gemini3m';
import { copyText } from '../hooks/useToast';
import {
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
  onRegisterSessionCdk: (cdk: string, snapshot?: QueueSnapshot) => void;
  onNotify: (msg: string, tone?: 'info' | 'good' | 'bad') => void;
}

export function CheckCdkView({
  lang,
  onRegisterSessionCdk,
  onNotify,
}: CheckCdkViewProps) {
  const [mode, setMode] = useState<'single' | 'batch'>('single');

  // Single check state
  const [singleCdk, setSingleCdk] = useState('');
  const [singleLoading, setSingleLoading] = useState(false);
  const [singleError, setSingleError] = useState('');
  const [balance, setBalance] = useState<BalanceResponse | null>(null);
  const [tasks, setTasks] = useState<ApiTask[]>([]);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const singlePollRef = useRef<number | null>(null);

  // Batch check state
  const [batchCdksText, setBatchCdksText] = useState('');
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState('');
  const [batchResult, setBatchResult] = useState<BatchCheckResponse | null>(null);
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
      const [bal, list] = await Promise.all([getBalance(clean), listTasks(clean, 50)]);
      let nextTasks = list.tasks || [];

      // Refresh active tasks live using POST /batch/status if any pending/running exist
      const activeTasks = nextTasks.filter(
        (item) => item.status === 'pending' || item.status === 'running'
      );
      if (activeTasks.length > 0) {
        try {
          const live = await batchStatus(
            activeTasks.slice(0, 200).map((item) => ({ cdk: clean, task_id: item.task_id })),
            0
          );
          const byId = new Map(live.tasks.map((item) => [item.task_id, item]));
          nextTasks = nextTasks.map((item) => byId.get(item.task_id) || item);
        } catch {
          // keep cached listTasks state if live refresh hits rate limit
        }
      }

      setBalance(bal);
      setTasks(nextTasks);
      onRegisterSessionCdk(clean, bal.queue);

      if (nextTasks.some((item) => item.status === 'pending' || item.status === 'running')) {
        singlePollRef.current = window.setTimeout(() => {
          if (!document.hidden) void runSingleCheck(clean, true);
        }, 10000);
      }
    } catch (err) {
      if (!silent) {
        setBalance(null);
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

            {balance && (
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
                  <div className="kpi__sub mono">{balance.product}</div>
                </div>

                <div className="kpi kpi--slate">
                  <div className="kpi__top">
                    <span className="kpi__label">{t(lang, 'total_uses')}</span>
                    <span className="kpi__ico">
                      <Hash size={15} />
                    </span>
                  </div>
                  <div className="kpi__value">{balance.total_uses}</div>
                  <div className="kpi__sub">{t(lang, 'uses_unit')}</div>
                </div>

                <div className="kpi kpi--peach">
                  <div className="kpi__top">
                    <span className="kpi__label">{t(lang, 'used_uses')}</span>
                    <span className="kpi__ico">
                      <Activity size={15} />
                    </span>
                  </div>
                  <div className="kpi__value">{balance.used_uses}</div>
                  <div className="kpi__sub">{t(lang, 'uses_unit')}</div>
                </div>

                <div className="kpi kpi--moss">
                  <div className="kpi__top">
                    <span className="kpi__label">{t(lang, 'remaining_uses')}</span>
                    <span className="kpi__ico">
                      <CheckCircle2 size={15} />
                    </span>
                  </div>
                  <div className="kpi__value">{balance.remaining_uses}</div>
                  <div className="kpi__sub">{t(lang, 'uses_unit')}</div>
                </div>
              </div>
            )}

            {balance && (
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
                          {st === 'pending' && task.queue_position && task.queue_position > 0 && (
                            <div className="task-item__meta">
                              <span>
                                {t(lang, 'queue_pos_label')}: <strong>#{task.queue_position}</strong> /{' '}
                                {task.queue_total ?? 0}
                              </span>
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

            {batchResult && (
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

                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>CDK</th>
                        <th>Quota</th>
                        <th>Tasks</th>
                        <th>Latest Task</th>
                      </tr>
                    </thead>
                    <tbody>
                      {batchResult.results.map((item) => {
                        if (!item.ok) {
                          return (
                            <tr key={item.line}>
                              <td className="mono">{item.line}</td>
                              <td className="mono">—</td>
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
                        return (
                          <tr key={item.line}>
                            <td className="mono">{item.line}</td>
                            <td className="mono">{item.key_mask || '—'}</td>
                            <td className="mono">
                              <strong>{item.remaining ?? 0}</strong> / {item.total ?? 0} ({t(lang, 'used_uses')}{' '}
                              {item.used ?? 0})
                            </td>
                            <td className="mono">{item.task_count ?? 0}</td>
                            <td>
                              {latest && latestStatus ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <span className="mono">#{latest.task_id}</span>
                                  <span>{latest.email || '—'}</span>
                                  <span className={statusPillClass(latestStatus)}>
                                    {t(lang, `status_${latestStatus}`)}
                                  </span>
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
