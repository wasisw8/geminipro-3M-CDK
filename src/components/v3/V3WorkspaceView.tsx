import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Inbox,
  KeyRound,
  Pencil,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatDurationSeconds,
  formatKeyTypeLabel,
  listV3Tasks,
  localizeV3ErrorCode,
  localizeV3FailCode,
  localizeV3StepCode,
  normalizeBackupCode,
  normalizeTotpSecret,
  submitV3Batch,
  submitV3Task,
  updateV3Remark,
  V3ApiError,
  validateV3Twofa,
  verifyV3Key,
  type V3AccountInput,
  type V3BatchErrorItem,
  type V3ServiceStatusData,
  type V3Task,
  type V3TwofaType,
  type V3VerifyKeyData,
} from '../../api/geminiV3';
import { copyText } from '../../hooks/useToast';
import type { LangCode } from '../../i18n/translations';
import { isValidEmail } from '../../utils/batchParser';

interface V3WorkspaceViewProps {
  lang: LangCode;
  status: V3ServiceStatusData | null;
  externalKeyUpdate: { oldKey: string; newKey: string; nonce: number } | null;
  onActiveKeyChange: (key: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'good' | 'bad') => void;
}

const STORAGE_KEY = 'g3m_v3_access_key';
const PAGE_LIMIT = 50;

function l(lang: LangCode, id: string, en: string): string {
  return lang === 'id' ? id : en;
}

function maskEmail(email: string, masked: boolean): string {
  if (!masked) return email;
  return email.replace(/^(.{2}).*(@.*)$/, '$1•••$2');
}

function v3StatusPill(status: string): string {
  if (status === 'success') return 'pill pill--good';
  if (status === 'failed' || status === 'cancelled' || status === 'timeout') return 'pill pill--bad';
  if (status === 'running' || status === 'assigned') return 'pill pill--info';
  return 'pill pill--warn';
}

function V3ServerRemark({
  task,
  accessKey,
  lang,
  onUpdated,
  onNotify,
}: {
  task: V3Task;
  accessKey: string;
  lang: LangCode;
  onUpdated: (taskId: string, remark: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'good' | 'bad') => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.remark || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await updateV3Remark(task.id, accessKey, draft.trim());
      onUpdated(task.id, res.remark);
      setEditing(false);
      onNotify(l(lang, 'Catatan disimpan', 'Remark saved'), 'good');
    } catch (err) {
      const msg =
        err instanceof V3ApiError
          ? localizeV3ErrorCode(err.code, err.message, lang)
          : l(lang, 'Gagal menyimpan catatan.', 'Failed to save remark.');
      onNotify(msg, 'bad');
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
        <textarea
          className="textarea"
          style={{ minHeight: 58 }}
          maxLength={300}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="btn btn--sm btn--primary"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving && <RefreshCw size={12} className="spin" />}
            {l(lang, 'Simpan', 'Save')}
          </button>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            disabled={saving}
            onClick={() => {
              setDraft(task.remark || '');
              setEditing(false);
            }}
          >
            {l(lang, 'Batal', 'Cancel')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4, width: '100%' }}>
      {task.remark && (
        <p style={{ margin: 0, fontSize: 'var(--fs-xs)', color: 'var(--ink-2)', whiteSpace: 'pre-wrap' }}>
          {task.remark}
        </p>
      )}
      <div>
        <button
          type="button"
          className="btn btn--sm btn--ghost"
          style={{ height: 28, padding: '0 8px' }}
          onClick={() => {
            setDraft(task.remark || '');
            setEditing(true);
          }}
        >
          <Pencil size={12} />
          {task.remark
            ? l(lang, 'Ubah Catatan', 'Edit remark')
            : l(lang, 'Tambah Catatan', 'Add remark')}
        </button>
      </div>
    </div>
  );
}

export function V3WorkspaceView({
  lang,
  status,
  externalKeyUpdate,
  onActiveKeyChange,
  onNotify,
}: V3WorkspaceViewProps) {
  const [keyInput, setKeyInput] = useState('');
  const [rememberKey, setRememberKey] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [keyInfo, setKeyInfo] = useState<V3VerifyKeyData | null>(null);
  const [keyError, setKeyError] = useState('');

  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [twofaType, setTwofaType] = useState<V3TwofaType>('totp');
  const [totpSecret, setTotpSecret] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [recovery, setRecovery] = useState('');

  const [batchDefaultTwofa, setBatchDefaultTwofa] = useState<'auto' | V3TwofaType>('auto');
  const [batchInput, setBatchInput] = useState('');
  const [showBatchPreview, setShowBatchPreview] = useState(false);
  const [batchErrors, setBatchErrors] = useState<V3BatchErrorItem[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState<{ tone: 'good' | 'bad'; text: string } | null>(
    null
  );

  const [tasks, setTasks] = useState<V3Task[]>([]);
  const [totalTasks, setTotalTasks] = useState(0);
  const [page, setPage] = useState(1);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'success' | 'failed' | 'other'>('all');
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [maskEmails, setMaskEmails] = useState(false);
  const [csvModal, setCsvModal] = useState('');
  const [csvCopied, setCsvCopied] = useState(false);

  const activeKeyRef = useRef('');
  activeKeyRef.current = keyInfo?.key || '';
  const backoffRef = useRef(0);
  const keyInputRef = useRef<HTMLInputElement | null>(null);

  const requireTotp = status?.require_totp !== false;
  const backupSupported = status?.backup_code_supported !== false;
  const acceptingTasks = status?.accept_new_tasks !== false;

  useEffect(() => {
    if (!backupSupported && twofaType === 'backup_code') {
      setTwofaType('totp');
    }
  }, [backupSupported, twofaType]);

  // Load saved V3 key
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        setKeyInput(saved);
        setRememberKey(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchTasks = useCallback(
    async (targetKey = activeKeyRef.current, targetPage = page) => {
      if (!targetKey) return;
      setLoadingTasks(true);
      try {
        const res = await listV3Tasks({
          key: targetKey,
          page: targetPage,
          limit: PAGE_LIMIT,
        });
        if (activeKeyRef.current !== targetKey) return;
        backoffRef.current = 0;
        setTasks(res.tasks || []);
        setTotalTasks(res.total || 0);
      } catch (err) {
        if (err instanceof V3ApiError && err.code === 42900) {
          backoffRef.current = 30000;
        }
      } finally {
        setLoadingTasks(false);
      }
    },
    [page]
  );

  // Sync key replacement from V3ReplaceKeysView
  useEffect(() => {
    if (!externalKeyUpdate) return;
    const { oldKey, newKey } = externalKeyUpdate;
    if (activeKeyRef.current === oldKey) {
      setKeyInput(newKey);
      try {
        if (rememberKey) localStorage.setItem(STORAGE_KEY, newKey);
      } catch {
        // ignore
      }
      void (async () => {
        try {
          const verified = await verifyV3Key(newKey);
          setKeyInfo(verified);
          onActiveKeyChange(verified.key);
          await fetchTasks(verified.key, 1);
        } catch {
          // ignore
        }
      })();
    }
  }, [externalKeyUpdate, rememberKey, onActiveKeyChange, fetchTasks]);

  // Poll tasks every 12 seconds while key verified & visible
  useEffect(() => {
    const k = keyInfo?.key;
    if (!k) return;
    let active = true;
    let timer: number | undefined;

    async function loop() {
      if (document.visibilityState === 'visible') {
        await fetchTasks(k, page);
      }
      if (active) {
        const delay = backoffRef.current || 12000;
        timer = window.setTimeout(loop, delay);
      }
    }

    timer = window.setTimeout(loop, 12000);
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [keyInfo?.key, page, fetchTasks]);

  const handleVerifyKey = async () => {
    const clean = keyInput.trim();
    setKeyError('');
    setSubmitFeedback(null);
    setBatchErrors([]);
    if (!clean) {
      setKeyError(l(lang, 'Masukkan Access Key terlebih dahulu.', 'Enter an access key first.'));
      return;
    }
    setVerifying(true);
    try {
      const data = await verifyV3Key(clean);
      setKeyInfo(data);
      onActiveKeyChange(data.key);
      setPage(1);
      try {
        if (rememberKey) localStorage.setItem(STORAGE_KEY, data.key);
        else localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
      await fetchTasks(data.key, 1);
    } catch (err) {
      setKeyInfo(null);
      setTasks([]);
      onActiveKeyChange('');
      if (err instanceof V3ApiError) {
        setKeyError(localizeV3ErrorCode(err.code, err.message, lang));
      } else {
        setKeyError(l(lang, 'Gagal memverifikasi key.', 'Failed to verify key.'));
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleResetKey = () => {
    setKeyInfo(null);
    setKeyInput('');
    setKeyError('');
    setTasks([]);
    setTotalTasks(0);
    setSubmitFeedback(null);
    setBatchErrors([]);
    onActiveKeyChange('');
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    keyInputRef.current?.focus();
  };

  const handleSingleSubmit = async () => {
    if (!keyInfo || submitting) return;
    setSubmitFeedback(null);

    const cleanEmail = email.trim();
    if (!isValidEmail(cleanEmail)) {
      setSubmitFeedback({
        tone: 'bad',
        text: l(lang, 'Format email tidak valid.', 'Invalid email address.'),
      });
      return;
    }
    if (!password) {
      setSubmitFeedback({
        tone: 'bad',
        text: localizeV3ErrorCode(10001, 'Missing required fields.', lang),
      });
      return;
    }
    if (password.includes('|')) {
      setSubmitFeedback({
        tone: 'bad',
        text: localizeV3ErrorCode(10007, 'Passwords containing "|" are not supported.', lang),
      });
      return;
    }
    if (twofaType === 'backup_code' && !backupSupported) {
      setSubmitFeedback({
        tone: 'bad',
        text: localizeV3ErrorCode(10005, 'Backup codes are not supported right now.', lang),
      });
      return;
    }

    const twofaCheck = validateV3Twofa(totpSecret, twofaType, requireTotp);
    if (!twofaCheck.ok) {
      setSubmitFeedback({
        tone: 'bad',
        text: localizeV3ErrorCode(twofaCheck.code, 'Invalid 2FA.', lang),
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitV3Task({
        key: keyInfo.key,
        email: cleanEmail,
        password,
        twofa_type: twofaType,
        ...(twofaCheck.normalized ? { totp_secret: twofaCheck.normalized } : {}),
        ...(recovery.trim() ? { recovery: recovery.trim() } : {}),
      });

      setKeyInfo((prev) =>
        prev
          ? {
              ...prev,
              remaining: res.remaining,
              used: Math.max(0, prev.total - res.remaining),
              status: res.remaining <= 0 ? 'exhausted' : prev.status,
            }
          : prev
      );
      setEmail('');
      setPassword('');
      setTotpSecret('');
      setRecovery('');

      const msg = l(
        lang,
        `Tugas diterima (${res.task.email}) · Sisa kuota: ${res.remaining}`,
        `Task queued (${res.task.email}) · Remaining quota: ${res.remaining}`
      );
      setSubmitFeedback({ tone: 'good', text: msg });
      onNotify(msg, 'good');
      await fetchTasks(keyInfo.key, 1);
    } catch (err) {
      const msg =
        err instanceof V3ApiError
          ? localizeV3ErrorCode(err.code, err.message, lang)
          : l(lang, 'Gagal mengirim tugas.', 'Failed to submit task.');
      setSubmitFeedback({ tone: 'bad', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  const parsedBatchLines = useMemo(() => {
    return batchInput
      .split(/\r?\n/)
      .map((raw) => raw.trim())
      .filter(Boolean)
      .map((raw, idx) => {
        const parts = raw.includes('----')
          ? raw.split('----').map((s) => s.trim())
          : raw.split(/\s+/).map((s) => s.trim());

        const lineEmail = parts[0] || '';
        const linePass = parts[1] || '';
        const hasRecovery = parts.length >= 4;
        const lineRecovery = hasRecovery ? parts[2] || '' : '';
        const lineSecretRaw = hasRecovery ? parts[3] || '' : parts[2] || '';

        const chosenType: V3TwofaType =
          batchDefaultTwofa !== 'auto'
            ? batchDefaultTwofa
            : /^\d{8}$/.test(normalizeBackupCode(lineSecretRaw))
            ? 'backup_code'
            : 'totp';

        const twofaNormalized =
          chosenType === 'backup_code'
            ? normalizeBackupCode(lineSecretRaw)
            : normalizeTotpSecret(lineSecretRaw);

        const valid =
          isValidEmail(lineEmail) &&
          Boolean(linePass) &&
          !linePass.includes('|') &&
          (requireTotp ? Boolean(twofaNormalized) : true);

        const account: V3AccountInput = {
          email: lineEmail,
          password: linePass,
          twofa_type: chosenType,
          ...(twofaNormalized ? { totp_secret: twofaNormalized } : {}),
          ...(lineRecovery ? { recovery: lineRecovery } : {}),
        };

        return { index: idx + 1, valid, account };
      });
  }, [batchInput, batchDefaultTwofa, requireTotp]);

  const handleBatchSubmit = async () => {
    if (!keyInfo || submitting || !parsedBatchLines.length) return;
    setSubmitting(true);
    setSubmitFeedback(null);
    setBatchErrors([]);

    try {
      const res = await submitV3Batch(
        keyInfo.key,
        parsedBatchLines.map((item) => item.account)
      );

      setKeyInfo((prev) =>
        prev
          ? {
              ...prev,
              remaining: res.remaining,
              used: Math.max(0, prev.total - res.remaining),
              status: res.remaining <= 0 ? 'exhausted' : prev.status,
            }
          : prev
      );
      setBatchErrors(res.errors || []);
      if (res.submitted > 0 && (res.failed || 0) === 0) {
        setBatchInput('');
      }

      const msg = l(
        lang,
        `Batch diproses: ${res.submitted} masuk antrean, ${res.failed} dilewati · Sisa kuota: ${res.remaining}`,
        `Batch processed: ${res.submitted} queued, ${res.failed} skipped · Remaining: ${res.remaining}`
      );
      setSubmitFeedback({ tone: res.submitted > 0 ? 'good' : 'bad', text: msg });
      onNotify(msg, res.submitted > 0 ? 'good' : 'bad');
      await fetchTasks(keyInfo.key, 1);
    } catch (err) {
      const msg =
        err instanceof V3ApiError
          ? localizeV3ErrorCode(err.code, err.message, lang)
          : l(lang, 'Gagal mengirim batch.', 'Failed to submit batch.');
      setSubmitFeedback({ tone: 'bad', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  const activeTasks = useMemo(
    () =>
      tasks.filter(
        (item) => item.status === 'queued' || item.status === 'assigned' || item.status === 'running'
      ),
    [tasks]
  );

  const historyTasks = useMemo(
    () =>
      tasks.filter((item) => {
        if (['queued', 'assigned', 'running'].includes(item.status)) return false;
        if (historyFilter === 'all') return true;
        if (historyFilter === 'other') return item.status === 'cancelled' || item.status === 'timeout';
        return item.status === historyFilter;
      }),
    [tasks, historyFilter]
  );

  const totalPages = Math.max(1, Math.ceil(totalTasks / PAGE_LIMIT));

  const handleExportCsv = () => {
    const rows = [
      ['id', 'email', 'task_type', 'status', 'fail_code', 'result', 'duration_s', 'remark'],
      ...historyTasks.map((item) => [
        item.id,
        maskEmail(item.email, maskEmails),
        item.task_type,
        item.status,
        item.fail_code || '',
        item.result || '',
        String(item.duration ?? 0),
        item.remark || '',
      ]),
    ];
    const csv = rows
      .map((row) =>
        row
          .map((cell) => {
            const safe = /^[\s=+@-]/.test(cell) ? `'${cell}` : cell;
            return `"${safe.replaceAll('"', '""')}"`;
          })
          .join(',')
      )
      .join('\r\n');
    setCsvCopied(false);
    setCsvModal(csv);
  };

  const planCapAvailable = keyInfo ? status?.capacity?.[keyInfo.key_type] : undefined;

  return (
    <div className="stack">
      {/* Announcement & Maintenance Banners */}
      {status?.announcement && (
        <div className="banner banner--info">
          <div className="banner__body">
            <span>{status.announcement}</span>
          </div>
        </div>
      )}

      {!acceptingTasks && (
        <div className="banner banner--warn">
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="banner__body">
            <strong>
              {l(
                lang,
                'Pengiriman tugas baru V3 sedang dijeda (Maintenance / 50001).',
                'New V3 task submissions are currently paused (Maintenance / 50001).'
              )}
            </strong>
          </div>
        </div>
      )}

      {/* 3-Column Container-Query Responsive Grid */}
      <div className="v2-columns-wrap">
        <div className="v2-columns">
          {/* Column 1: Verify Key & Submit Accounts */}
          <section className="card stack v2-work-card">
            <div className="field">
              <label className="field__label" htmlFor="v3-access-key">
                <span>{l(lang, 'ACCESS KEY V3', 'V3 ACCESS KEY')}</span>
              </label>
              <div className="input-row">
                <input
                  ref={keyInputRef}
                  id="v3-access-key"
                  className="input mono"
                  type="text"
                  placeholder="PX3-ABCD-EFGH-IJKL"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleVerifyKey();
                    }
                  }}
                  spellCheck={false}
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => void handleVerifyKey()}
                  disabled={verifying}
                >
                  {verifying && <RefreshCw size={14} className="spin" />}
                  {l(lang, 'Verifikasi', 'Verify')}
                </button>
              </div>

              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 'var(--fs-xs)',
                  color: 'var(--muted)',
                  marginTop: 4,
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={rememberKey}
                  onChange={(e) => setRememberKey(e.target.checked)}
                />
                <span>{l(lang, 'Ingat key di perangkat ini', 'Remember key on this device')}</span>
              </label>
            </div>

            {keyError && (
              <div className="banner banner--bad" role="alert">
                <span>{keyError}</span>
              </div>
            )}

            {keyInfo && (
              <div className="card card--subtle" style={{ padding: 14 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                    marginBottom: 8,
                  }}
                >
                  <strong style={{ fontSize: 'var(--fs-sm)' }}>{keyInfo.label || 'Access Key'}</strong>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    style={{ height: 26, padding: '0 8px' }}
                    onClick={handleResetKey}
                  >
                    {l(lang, 'Ganti Key Lain', 'Use another key')}
                  </button>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                    marginBottom: 10,
                  }}
                >
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span className="pill pill--accent pill--plain">
                      {formatKeyTypeLabel(keyInfo.key_type)}
                    </span>
                    <span className={keyInfo.status === 'active' ? 'pill pill--good' : 'pill pill--bad'}>
                      {keyInfo.status}
                    </span>
                    {planCapAvailable === false && (
                      <span className="pill pill--warn">
                        {l(lang, 'Antre (Slot Penuh)', 'Queued Only')}
                      </span>
                    )}
                  </div>
                  <span className="mono" style={{ fontSize: 'var(--fs-sm)', fontWeight: 700 }}>
                    {keyInfo.remaining}/{keyInfo.total} {l(lang, 'tersisa', 'left')}
                  </span>
                </div>

                <div className="pb__track">
                  <div
                    className="pb__fill"
                    style={{
                      width: `${Math.min(100, Math.round((keyInfo.remaining / Math.max(1, keyInfo.total)) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Submit Header + Single/Batch Switch */}
            <div className="chead" style={{ marginBottom: 0 }}>
              <div>
                <h3>{l(lang, 'Kirim Akun', 'Submit Accounts')}</h3>
                <p>
                  {l(
                    lang,
                    '1 akun = 1 kuota, otomatis dikembalikan jika gagal/batal/timeout.',
                    '1 account = 1 quota, refunded automatically on fail/cancel/timeout.'
                  )}
                </p>
              </div>
              <div className="seg" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-pressed={mode === 'single'}
                  onClick={() => setMode('single')}
                >
                  {l(lang, 'Satuan', 'Single')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-pressed={mode === 'batch'}
                  onClick={() => setMode('batch')}
                >
                  {l(lang, 'Massal', 'Batch')}
                </button>
              </div>
            </div>

            {mode === 'single' ? (
              <div className="form-stack">
                <div className="g2">
                  <div className="field">
                    <label className="field__label" htmlFor="v3-email">
                      <span>{l(lang, 'AKUN GOOGLE', 'GOOGLE ACCOUNT')} *</span>
                    </label>
                    <input
                      id="v3-email"
                      className="input"
                      type="email"
                      placeholder="user@gmail.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label className="field__label" htmlFor="v3-password">
                      <span>{l(lang, 'KATA SANDI', 'PASSWORD')} *</span>
                    </label>
                    <div className="input-wrap">
                      <input
                        id="v3-password"
                        className="input input--has-action"
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Account password"
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="input-reveal"
                        onClick={() => setShowPassword((v) => !v)}
                      >
                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                </div>

                {password.includes('|') && (
                  <div className="banner banner--bad">
                    <span>{localizeV3ErrorCode(10007, 'Password cannot contain "|"', lang)}</span>
                  </div>
                )}

                <div className="field">
                  <span className="field__label">{l(lang, 'METODE 2FA', '2FA METHOD')}</span>
                  <div className="seg seg--block">
                    <button
                      type="button"
                      aria-pressed={twofaType === 'totp'}
                      onClick={() => setTwofaType('totp')}
                    >
                      TOTP Secret
                    </button>
                    <button
                      type="button"
                      disabled={!backupSupported}
                      aria-pressed={twofaType === 'backup_code'}
                      onClick={() => setTwofaType('backup_code')}
                    >
                      {l(lang, 'Kode Cadangan 8 Digit', '8-Digit Backup Code')}
                    </button>
                  </div>
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="v3-twofa">
                    <span>
                      {twofaType === 'totp'
                        ? l(lang, 'TOTP SECRET (BASE32)', 'TOTP SECRET (BASE32)')
                        : l(lang, 'KODE CADANGAN 8 DIGIT', '8-DIGIT BACKUP CODE')}{' '}
                      {requireTotp ? '*' : ''}
                    </span>
                  </label>
                  <input
                    id="v3-twofa"
                    className="input mono"
                    type="password"
                    placeholder={
                      twofaType === 'totp' ? 'SHLC6W7LPXM43X25DOSP2F4HVXHP3FLB' : '12345678'
                    }
                    value={totpSecret}
                    onChange={(e) => setTotpSecret(e.target.value)}
                  />
                  <small>
                    {twofaType === 'totp'
                      ? l(
                          lang,
                          'Masukkan secret key 32 karakter (A-Z, 2-7), bukan kode OTP 6 digit.',
                          'Enter the Base32 secret key (usually 32 chars), not the 6-digit code.'
                        )
                      : l(
                          lang,
                          'Masukkan 8 digit kode cadangan Google.',
                          'Enter an 8-digit Google backup code.'
                        )}
                  </small>
                </div>

                <div>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    onClick={() => setShowMore((v) => !v)}
                  >
                    {showMore ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    {l(lang, 'Opsi Tambahan', 'More options')}
                  </button>
                  {showMore && (
                    <div className="field" style={{ marginTop: 8 }}>
                      <label className="field__label" htmlFor="v3-recovery">
                        <span>{l(lang, 'Email Pemulihan (Opsional)', 'Recovery Email (Optional)')}</span>
                      </label>
                      <input
                        id="v3-recovery"
                        className="input"
                        type="email"
                        placeholder="recovery@example.com"
                        value={recovery}
                        onChange={(e) => setRecovery(e.target.value)}
                      />
                    </div>
                  )}
                </div>

                {submitFeedback && (
                  <div
                    className={`banner ${submitFeedback.tone === 'good' ? 'banner--good' : 'banner--bad'}`}
                    role="alert"
                  >
                    <span>{submitFeedback.text}</span>
                  </div>
                )}

                <button
                  type="button"
                  className="btn btn--primary btn--lg btn--block"
                  disabled={!keyInfo || submitting || keyInfo.remaining <= 0 || !acceptingTasks}
                  onClick={() => void handleSingleSubmit()}
                >
                  {submitting && <RefreshCw size={16} className="spin" />}
                  {submitting
                    ? l(lang, 'Mengirim…', 'Submitting…')
                    : l(lang, 'Kirim Tugas · 1 Kuota', 'Submit Task · 1 Quota')}
                </button>
              </div>
            ) : (
              <div className="form-stack">
                <div className="field">
                  <span className="field__label">{l(lang, 'TIPE 2FA BATCH', 'BATCH 2FA TYPE')}</span>
                  <div className="seg seg--block">
                    <button
                      type="button"
                      aria-pressed={batchDefaultTwofa === 'auto'}
                      onClick={() => setBatchDefaultTwofa('auto')}
                    >
                      Auto
                    </button>
                    <button
                      type="button"
                      aria-pressed={batchDefaultTwofa === 'totp'}
                      onClick={() => setBatchDefaultTwofa('totp')}
                    >
                      TOTP
                    </button>
                    <button
                      type="button"
                      disabled={!backupSupported}
                      aria-pressed={batchDefaultTwofa === 'backup_code'}
                      onClick={() => setBatchDefaultTwofa('backup_code')}
                    >
                      Backup Code
                    </button>
                  </div>
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="v3-batch-area">
                    <span>{l(lang, 'DAFTAR AKUN (SATU PER BARIS)', 'ACCOUNTS (ONE PER LINE)')}</span>
                    <span className="mono">{parsedBatchLines.length}</span>
                  </label>
                  <textarea
                    id="v3-batch-area"
                    className="textarea"
                    placeholder={'acc1@gmail.com----pwd1----SHLC6W7LPXM43X25DOSP2F4HVXHP3FLB\nacc2@gmail.com----pwd2----12345678'}
                    value={batchInput}
                    onChange={(e) => setBatchInput(e.target.value)}
                    spellCheck={false}
                  />
                  <small className="mono">
                    email----password----2FA / email----password----recovery----2FA
                  </small>
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setShowBatchPreview((v) => !v)}
                  >
                    {l(lang, 'Pratinjau', 'Preview')}
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    onClick={() => {
                      setBatchInput('');
                      setShowBatchPreview(false);
                      setBatchErrors([]);
                    }}
                  >
                    {l(lang, 'Bersihkan', 'Clear')}
                  </button>
                </div>

                {showBatchPreview && parsedBatchLines.length > 0 && (
                  <div className="card card--subtle" style={{ padding: 10 }}>
                    {parsedBatchLines.map((item) => (
                      <div key={item.index} style={{ fontSize: 'var(--fs-xs)', padding: '2px 0' }}>
                        <span className="mono">{item.index}.</span> {item.account.email || '—'} ·{' '}
                        <span className="mono">{item.account.twofa_type}</span> ·{' '}
                        <strong>{item.valid ? '✓' : '!'}</strong>
                      </div>
                    ))}
                  </div>
                )}

                {submitFeedback && (
                  <div
                    className={`banner ${submitFeedback.tone === 'good' ? 'banner--good' : 'banner--bad'}`}
                    role="alert"
                  >
                    <span>{submitFeedback.text}</span>
                  </div>
                )}

                {batchErrors.length > 0 && (
                  <div className="card card--subtle" style={{ padding: 10 }}>
                    <strong style={{ fontSize: 'var(--fs-xs)', color: 'var(--bad)' }}>
                      {l(lang, 'Baris Dilewati:', 'Skipped Accounts:')}
                    </strong>
                    {batchErrors.map((err) => (
                      <div key={`${err.index}-${err.email}`} style={{ fontSize: 'var(--fs-xs)', marginTop: 4 }}>
                        <span className="mono">#{err.index + 1}</span> {err.email}:{' '}
                        <span style={{ color: 'var(--bad)' }}>
                          {localizeV3ErrorCode(err.code, err.error, lang)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  className="btn btn--primary btn--lg btn--block"
                  disabled={
                    !keyInfo ||
                    submitting ||
                    !parsedBatchLines.length ||
                    keyInfo.remaining < parsedBatchLines.length ||
                    !acceptingTasks
                  }
                  onClick={() => void handleBatchSubmit()}
                >
                  {submitting && <RefreshCw size={16} className="spin" />}
                  {submitting
                    ? l(lang, 'Mengirim Batch…', 'Submitting Batch…')
                    : l(
                        lang,
                        `Kirim ${parsedBatchLines.length} Akun`,
                        `Submit ${parsedBatchLines.length} Accounts`
                      )}
                </button>
              </div>
            )}
          </section>

          {/* Column 2: Active Queue */}
          <section className="card stack">
            <div className="chead" style={{ marginBottom: 0 }}>
              <div>
                <h2>{l(lang, 'Antrean Aktif', 'Active Queue')}</h2>
                <p>{l(lang, 'Diperbarui otomatis setiap 12 detik', 'Refreshes automatically every 12s')}</p>
              </div>
              {keyInfo && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className="pill pill--warn">
                    {l(lang, 'Antre', 'Queued')}: {tasks.filter((x) => x.status === 'queued').length}
                  </span>
                  <span className="pill pill--info">
                    {l(lang, 'Proses', 'Running')}:{' '}
                    {tasks.filter((x) => x.status === 'assigned' || x.status === 'running').length}
                  </span>
                </div>
              )}
            </div>

            {keyInfo && activeTasks.length > 0 ? (
              <div className="task-list">
                {activeTasks.map((task) => {
                  const pct = Math.max(0, Math.min(100, Number(task.progress ?? 0)));
                  return (
                    <article key={task.id} className="task-item">
                      <div className="task-item__head">
                        <span className="task-item__title">{maskEmail(task.email, maskEmails)}</span>
                        <span className={v3StatusPill(task.status)}>{task.status}</span>
                      </div>

                      <div className="task-item__meta">
                        <span className="pill pill--accent pill--plain">
                          {formatKeyTypeLabel(task.task_type)}
                        </span>
                        <span className="mono">{pct}%</span>
                      </div>

                      <div className="pb__track">
                        <div className="pb__fill" style={{ width: `${Math.max(8, pct)}%` }} />
                      </div>

                      <div className="task-item__msg">
                        {localizeV3StepCode(task.step_code, lang)}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty">
                <div className="empty__icon">
                  <Inbox size={22} />
                </div>
                <span>
                  {keyInfo
                    ? l(lang, 'Tidak ada tugas aktif', 'No active tasks')
                    : l(lang, 'Verifikasi key untuk melihat antrean', 'Verify your key to view tasks')}
                </span>
              </div>
            )}
          </section>

          {/* Column 3: Task History */}
          <section className="card stack">
            <div className="chead" style={{ marginBottom: 0 }}>
              <div>
                <h2>{l(lang, 'Riwayat Tugas', 'Task History')}</h2>
                <p>{l(lang, 'Hasil & catatan tugas', 'Results & server remarks')}</p>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => setMaskEmails((v) => !v)}
                  title="Mask email"
                >
                  {maskEmails ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={!historyTasks.length}
                  onClick={handleExportCsv}
                >
                  <Download size={14} />
                  {l(lang, 'Ekspor', 'Export')}
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  disabled={!keyInfo || loadingTasks}
                  onClick={() => void fetchTasks(keyInfo?.key, page)}
                >
                  <RefreshCw size={15} className={loadingTasks ? 'spin' : ''} />
                </button>
              </div>
            </div>

            <div className="seg seg--block">
              {(['all', 'success', 'failed', 'other'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={historyFilter === f}
                  onClick={() => setHistoryFilter(f)}
                >
                  {f === 'all'
                    ? l(lang, 'Semua', 'All')
                    : f === 'success'
                    ? l(lang, 'Sukses', 'Success')
                    : f === 'failed'
                    ? l(lang, 'Gagal', 'Failed')
                    : l(lang, 'Lainnya', 'Other')}
                </button>
              ))}
            </div>

            {keyInfo && historyTasks.length > 0 ? (
              <div className="stack" style={{ gap: 10 }}>
                <div className="task-list">
                  {historyTasks.map((task) => (
                    <article key={task.id} className="task-item">
                      <div className="task-item__head">
                        <span className="task-item__title">{maskEmail(task.email, maskEmails)}</span>
                        <span className={v3StatusPill(task.status)}>{task.status}</span>
                      </div>

                      {task.status === 'success' && (
                        <div className="banner banner--good" style={{ padding: '8px 10px' }}>
                          <CheckCircle2 size={15} />
                          <span>
                            {l(lang, 'Langganan berhasil diaktifkan', 'Subscription activated')}
                          </span>
                        </div>
                      )}

                      {task.status === 'failed' && (
                        <div className="banner banner--bad" style={{ padding: '8px 10px' }}>
                          <XCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                          <div className="banner__body">
                            <span>{localizeV3FailCode(task.fail_code, task.result, lang)}</span>
                            {task.fail_code && (
                              <small className="mono" style={{ opacity: 0.8 }}>
                                {task.fail_code}
                              </small>
                            )}
                          </div>
                        </div>
                      )}

                      {(task.status === 'cancelled' || task.status === 'timeout') && task.result && (
                        <div className="task-item__msg">{task.result}</div>
                      )}

                      <div className="task-item__meta">
                        <span className="mono">{formatKeyTypeLabel(task.task_type)}</span>
                        <span>
                          {task.updated_at
                            ? new Date(task.updated_at).toLocaleString(lang === 'id' ? 'id-ID' : 'en-US')
                            : '—'}
                          {task.duration ? ` · ${formatDurationSeconds(task.duration)}` : ''}
                        </span>
                      </div>

                      <V3ServerRemark
                        task={task}
                        accessKey={keyInfo.key}
                        lang={lang}
                        onUpdated={(id, nextRemark) => {
                          setTasks((prev) =>
                            prev.map((item) => (item.id === id ? { ...item, remark: nextRemark } : item))
                          );
                        }}
                        onNotify={onNotify}
                      />
                    </article>
                  ))}
                </div>

                {totalPages > 1 && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 'var(--fs-xs)',
                      color: 'var(--muted)',
                    }}
                  >
                    <span>
                      {totalTasks} {l(lang, 'tugas', 'tasks')}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn--sm"
                        disabled={page <= 1}
                        onClick={() => {
                          const next = Math.max(1, page - 1);
                          setPage(next);
                          void fetchTasks(keyInfo.key, next);
                        }}
                      >
                        ‹
                      </button>
                      <span className="mono">
                        {page} / {totalPages}
                      </span>
                      <button
                        type="button"
                        className="btn btn--sm"
                        disabled={page >= totalPages}
                        onClick={() => {
                          const next = Math.min(totalPages, page + 1);
                          setPage(next);
                          void fetchTasks(keyInfo.key, next);
                        }}
                      >
                        ›
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="empty">
                <div className="empty__icon">
                  <KeyRound size={22} />
                </div>
                <span>
                  {keyInfo
                    ? l(lang, 'Belum ada riwayat tugas', 'No finished tasks yet')
                    : l(lang, 'Verifikasi key untuk melihat riwayat', 'Verify your key to view history')}
                </span>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Export CSV Modal */}
      {csvModal && (
        <div className="v2-modal-overlay" onClick={() => setCsvModal('')}>
          <div className="v2-modal card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="chead">
              <h3>{l(lang, 'Ekspor CSV', 'Export CSV')}</h3>
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => setCsvModal('')}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <a
                className="btn btn--sm btn--primary"
                download="v3-tasks.csv"
                href={`data:text/csv;charset=utf-8,${encodeURIComponent('\uFEFF' + csvModal)}`}
              >
                <Download size={14} />
                {l(lang, 'Unduh CSV', 'Download CSV')}
              </a>
              <button
                type="button"
                className="btn btn--sm"
                onClick={async () => {
                  const ok = await copyText(csvModal);
                  if (ok) setCsvCopied(true);
                }}
              >
                <Copy size={14} />
                {csvCopied ? l(lang, 'Tersalin', 'Copied') : l(lang, 'Salin CSV', 'Copy CSV')}
              </button>
            </div>
            <textarea
              className="textarea"
              dir="ltr"
              readOnly
              rows={8}
              value={csvModal}
              onFocus={(e) => e.target.select()}
            />
          </div>
        </div>
      )}
    </div>
  );
}
