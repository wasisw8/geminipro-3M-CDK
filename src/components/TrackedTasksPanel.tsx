import { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  ListChecks,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { TrackedOrder } from '../hooks/useTrackedOrders';
import { copyText } from '../hooks/useToast';
import { t, type LangCode } from '../i18n/translations';

interface TrackedTasksPanelProps {
  lang: LangCode;
  orders: TrackedOrder[];
  isPolling: boolean;
  onRefresh: () => void;
  onRemove: (taskId: number) => void;
  onClearDone: () => void;
  onRedeemAnother: () => void;
  onNotify: (msg: string, tone?: 'info' | 'good' | 'bad') => void;
}

export function compactCdk(value: string): string {
  const s = value.trim();
  return s.length > 20 ? `${s.slice(0, 9)}…${s.slice(-7)}` : s;
}

export function statusPillClass(status: string): string {
  if (status === 'success') return 'pill pill--good';
  if (status === 'failed' || status === 'cancelled') return 'pill pill--bad';
  if (status === 'running') return 'pill pill--info';
  return 'pill pill--warn';
}

export function TrackedTasksPanel({
  lang,
  orders,
  isPolling,
  onRefresh,
  onRemove,
  onClearDone,
  onRedeemAnother,
  onNotify,
}: TrackedTasksPanelProps) {
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const hasCompleted = orders.some((o) =>
    ['success', 'failed', 'cancelled'].includes(o.status)
  );
  const hasActive = orders.some((o) =>
    ['pending', 'running'].includes(o.status)
  );

  const handleCopyUrl = async (taskId: number, url: string) => {
    const ok = await copyText(url);
    if (ok) {
      setCopiedId(taskId);
      onNotify(t(lang, 'copied_link'), 'good');
      window.setTimeout(() => setCopiedId(null), 1500);
    }
  };

  return (
    <section id="task-queue-card" className="card">
      <div className="chead">
        <div>
          <h2>
            <ListChecks size={18} />
            {t(lang, 'tracked_title')}
          </h2>
          <p>{t(lang, 'tracked_sub')}</p>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {hasActive && (
            <button
              type="button"
              className="btn btn--sm"
              onClick={onRefresh}
              disabled={isPolling}
            >
              <RefreshCw size={14} className={isPolling ? 'spin' : ''} />
              {t(lang, 'refresh_now')}
            </button>
          )}
          {hasCompleted && (
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              onClick={onClearDone}
            >
              {t(lang, 'clear_done')}
            </button>
          )}
          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={onRedeemAnother}
          >
            <Plus size={14} />
            {t(lang, 'redeem_another_btn').replace(/^\+\s*/, '')}
          </button>
        </div>
      </div>

      {!orders.length ? (
        <div className="empty">
          <div className="empty__icon">
            <ListChecks size={22} />
          </div>
          <span>{t(lang, 'tracked_empty')}</span>
        </div>
      ) : (
        <div className="task-list">
          {orders.map((order) => (
            <article key={order.task_id} className="task-item">
              <div className="task-item__head">
                <div className="task-item__title">
                  <span className="mono">#{order.task_id}</span>
                  <span>·</span>
                  <span>{order.email || '—'}</span>
                </div>
                <span className={statusPillClass(order.status)}>
                  {t(lang, `status_${order.status}`)}
                </span>
              </div>

              <div className="task-item__msg">{order.message}</div>

              {order.status === 'pending' && order.queue_position && order.queue_position > 0 && (
                <div className="task-item__meta">
                  <span>
                    {t(lang, 'queue_pos_label')}: <strong>#{order.queue_position}</strong> / {order.queue_total}
                  </span>
                </div>
              )}

              {order.refunded && (
                <div>
                  <span className="pill pill--accent pill--plain">
                    ↩ {t(lang, 'refunded_badge')}
                  </span>
                </div>
              )}

              {order.result_url && /^https?:\/\//i.test(order.result_url) && (
                <div className="url-box">
                  <code>{order.result_url}</code>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => handleCopyUrl(order.task_id, order.result_url)}
                  >
                    {copiedId === order.task_id ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId === order.task_id ? t(lang, 'copied_link') : t(lang, 'copy_link')}
                  </button>
                  <a
                    className="btn btn--sm btn--primary"
                    href={order.result_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={13} />
                    {t(lang, 'open_link')}
                  </a>
                </div>
              )}

              <div className="task-item__meta">
                <code title={order.cdk}>{compactCdk(order.cdk)}</code>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span>
                    {t(lang, 'remaining_uses')}: <strong>{order.remaining}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    onClick={() => onRemove(order.task_id)}
                    title={t(lang, 'remove')}
                    aria-label={t(lang, 'remove')}
                  >
                    <Trash2 size={13} />
                    {t(lang, 'remove')}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
