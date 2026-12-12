import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  HelpCircle,
  Inbox,
  KeyRound,
  Pencil,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import {
  cancelV2Task,
  DEMO_KEYS,
  formatElapsed,
  formatV2Note,
  getV2StageLabel,
  getV2Tasks,
  localizeV2ApiError,
  submitV2Tasks,
  V2ApiError,
  validateV2Twofa,
  verifyV2Key,
  type V2Task,
} from '../../api/geminiV2';
import { copyText } from '../../hooks/useToast';
import type { LangCode } from '../../i18n/translations';

interface V2WorkspaceViewProps {
  lang: LangCode;
  accepting?: boolean;
  externalKeyUpdate: { oldKey: string; newKey: string; quota: number; nonce: number } | null;
  onActiveKeyChange: (key: string) => void;
  onOpenGuide: (focusPayments?: boolean) => void;
  onNotify: (msg: string, tone?: 'info' | 'good' | 'bad') => void;
}

const STORAGE_KEY = 'g3m_v2_access_key';
const HIDE_MODAL_KEY = 'g3m_v2_hide_activation';
const REMARK_PREFIX = 'g3m_v2_remark:';

function l(lang: LangCode, ar: string, en: string, zh: string, id: string): string {
  if (lang === 'ar') return ar;
  if (lang === 'zh') return zh;
  if (lang === 'id') return id;
  return en;
}

function maskEmail(email: string, masked: boolean): string {
  if (!masked) return email;
  return email.replace(/^(.{2}).*(@.*)$/, '$1•••$2');
}

function TaskRemark({
  id,
  lang,
}: {
  id: string;
  lang: LangCode;
}) {
  const storageKey = REMARK_PREFIX + id;
  const [saved, setSaved] = useState(() => {
    try {
      return localStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  });
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <form
        style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}
        onSubmit={(e) => {
          e.preventDefault();
          const val = draft.trim();
          try {
            if (val) localStorage.setItem(storageKey, val);
            else localStorage.removeItem(storageKey);
          } catch {
            // ignore
          }
          setSaved(val);
          setEditing(false);
        }}
      >
        <textarea
          className="textarea"
          style={{ minHeight: 58 }}
          maxLength={300}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="submit" className="btn btn--sm btn--primary">
            {l(lang, 'حفظ', 'Save', '保存', 'Simpan')}
          </button>
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => setEditing(false)}>
            {l(lang, 'إلغاء', 'Cancel', '取消', 'Batal')}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4, width: '100%' }}>
      {saved && (
        <p style={{ margin: 0, fontSize: 'var(--fs-xs)', color: 'var(--ink-2)', whiteSpace: 'pre-wrap' }}>
          {saved}
        </p>
      )}
      <div>
        <button
          type="button"
          className="btn btn--sm btn--ghost"
          style={{ height: 28, padding: '0 8px' }}
          onClick={() => {
            setDraft(saved);
            setEditing(true);
          }}
        >
          <Pencil size={12} />
          {saved
            ? l(lang, 'تعديل الملاحظة', 'Edit remark', '编辑备注', 'Ubah Catatan')
            : l(lang, 'إضافة ملاحظة', 'Add remark', '添加备注', 'Tambah Catatan')}
        </button>
      </div>
    </div>
  );
}

export function V2WorkspaceView({
  lang,
  accepting = true,
  externalKeyUpdate,
  onActiveKeyChange,
  onOpenGuide,
  onNotify,
}: V2WorkspaceViewProps) {
  const [keyInput, setKeyInput] = useState('');
  const [verifiedKey, setVerifiedKey] = useState('');
  const [rememberKey, setRememberKey] = useState(false);
  const [keyInvalid, setKeyInvalid] = useState(false);
  const [keyMessage, setKeyMessage] = useState('');
  const [keyLabel, setKeyLabel] = useState('');
  const [quota, setQuota] = useState<number | null>(null);
  const [tasks, setTasks] = useState<V2Task[]>([]);
  const [verifying, setVerifying] = useState(false);

  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [twofa, setTwofa] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [batchInput, setBatchInput] = useState('');
  const [showBatchPreview, setShowBatchPreview] = useState(false);
  const [consent, setConsent] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitState, setSubmitState] = useState<'idle' | 'ok' | 'err'>('idle');
  const [pausedToast, setPausedToast] = useState(false);
  const [syncWarning, setSyncWarning] = useState(false);
  const [batchProgressText, setBatchProgressText] = useState('');
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const [maskEmails, setMaskEmails] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'succeeded' | 'failed'>('all');
  const [page, setPage] = useState(1);
  const [csvModal, setCsvModal] = useState('');
  const [csvCopied, setCsvCopied] = useState(false);
  const [successModalTask, setSuccessModalTask] = useState<V2Task | null>(null);

  const [demoRun, setDemoRun] = useState<{ task: V2Task; outcome: 'succeeded' | 'failed' } | null>(
    null
  );
  const [nowMs, setNowMs] = useState(Date.now);

  const verifiedKeyRef = useRef(verifiedKey);
  verifiedKeyRef.current = verifiedKey;
  const idempotencyRef = useRef<string | null>(null);
  const prevTasksRef = useRef<{ key: string; tasks: V2Task[] } | null>(null);
  const hasActiveRef = useRef(false);
  const keyInputRef = useRef<HTMLInputElement | null>(null);

  const isDemo = Boolean(verifiedKey && DEMO_KEYS[verifiedKey]);

  // Live 1s clock for active tasks elapsed timer
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Load remembered key once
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

  // Sync key replacement from V2ReplaceKeysView
  useEffect(() => {
    if (!externalKeyUpdate) return;
    const { oldKey, newKey, quota: nextQuota } = externalKeyUpdate;
    if (verifiedKeyRef.current === oldKey) {
      verifiedKeyRef.current = newKey;
      setKeyInput(newKey);
      setVerifiedKey(newKey);
      onActiveKeyChange(newKey);
      setQuota(nextQuota);
      setKeyInvalid(false);
      setSubmitState('ok');
      setKeyMessage(
        l(
          lang,
          'تستخدم هذه الصفحة المفتاح الجديد الآن.',
          'This page now uses the new key.',
          '当前密钥已更换。',
          'Halaman ini sekarang menggunakan key baru.'
        )
      );
      try {
        if (rememberKey) localStorage.setItem(STORAGE_KEY, newKey);
        else localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    }
  }, [externalKeyUpdate, lang, rememberKey, onActiveKeyChange]);

  const fetchTasksForKey = useCallback(async (key = verifiedKeyRef.current) => {
    if (!key || DEMO_KEYS[key]) return;
    try {
      let res;
      try {
        res = await getV2Tasks(key);
      } catch (err) {
        if (err instanceof V2ApiError && (err.httpStatus === 502 || err.httpStatus === 503)) {
          res = await getV2Tasks(key, 'stored');
        } else {
          throw err;
        }
      }
      if (verifiedKeyRef.current !== key) return;
      const nextTasks = res.tasks || [];
      setSyncWarning(Boolean(res.syncWarning));

      const prev = prevTasksRef.current;
      let hidePopup = false;
      try {
        hidePopup = localStorage.getItem(HIDE_MODAL_KEY) === '1';
      } catch {
        // ignore
      }
      if (prev && prev.key === key && !hidePopup) {
        const newlyDone = nextTasks.find(
          (item) =>
            item.status === 'succeeded' &&
            prev.tasks.some(
              (old) =>
                old.id === item.id &&
                (old.status === 'queued' || old.status === 'processing' || old.status === 'submitting')
            )
        );
        if (newlyDone) setSuccessModalTask(newlyDone);
      }

      prevTasksRef.current = { key, tasks: nextTasks };
      hasActiveRef.current = nextTasks.some(
        (item) => item.status === 'queued' || item.status === 'processing' || item.status === 'submitting'
      );
      setTasks(nextTasks);
      setQuota(res.quota);
    } catch {
      // silent polling fallback
    }
  }, []);

  // Poll tasks while key is verified (10s when active, 15s when idle per official spec)
  useEffect(() => {
    if (!verifiedKey || DEMO_KEYS[verifiedKey]) return;
    let active = true;
    let timer: number | undefined;

    async function loop() {
      await fetchTasksForKey(verifiedKey);
      if (active) {
        const delay = document.visibilityState === 'visible' && hasActiveRef.current ? 10000 : 15000;
        timer = window.setTimeout(loop, delay);
      }
    }

    timer = window.setTimeout(loop, 1000);
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [verifiedKey, fetchTasksForKey]);

  // Demo simulation timer
  useEffect(() => {
    if (!demoRun) return;
    const t1 = window.setTimeout(() => {
      setTasks([{ ...demoRun.task, status: 'processing', startedAt: new Date().toISOString() }]);
    }, 3000);
    const t2 = window.setTimeout(() => {
      const done: V2Task = {
        ...demoRun.task,
        status: demoRun.outcome,
        completedAt: new Date().toISOString(),
        note:
          demoRun.outcome === 'failed'
            ? l(
                lang,
                'فشل تجريبي · أُعيدت الحصة',
                'Simulated failure · quota refunded',
                '模拟失败 · 已退回次数',
                'Simulasi gagal · kuota dikembalikan'
              )
            : null,
      };
      setTasks([done]);
      if (demoRun.outcome === 'failed') {
        setQuota(1);
      } else {
        let hidePopup = false;
        try {
          hidePopup = localStorage.getItem(HIDE_MODAL_KEY) === '1';
        } catch {
          // ignore
        }
        if (!hidePopup) setSuccessModalTask(done);
      }
      setDemoRun(null);
    }, 12000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [demoRun, lang]);

  useEffect(() => {
    setPage(1);
  }, [verifiedKey, historyFilter]);

  const handleVerifyKey = async () => {
    const clean = keyInput.trim().toUpperCase();
    if (clean !== verifiedKeyRef.current) idempotencyRef.current = null;
    setKeyInvalid(false);
    setSubmitState('idle');
    setKeyMessage('');
    setDemoRun(null);
    setSuccessModalTask(null);

    if (!clean) {
      setKeyInvalid(true);
      setKeyMessage(
        l(lang, 'أدخل مفتاح الوصول أولًا.', 'Enter an access key first.', '请先输入访问密钥。', 'Masukkan access key terlebih dahulu.')
      );
      return;
    }

    if (DEMO_KEYS[clean]) {
      setVerifiedKey(clean);
      onActiveKeyChange(clean);
      setTasks([]);
      setQuota(1);
      setKeyLabel('Demo key');
      setMode('single');
      setEmail('demo@example.test');
      setPassword('');
      setTwofa('');
      setRecoveryEmail('');
      setConsent(false);
      setHistoryFilter('all');
      setKeyMessage(
        l(lang, 'مفتاح تجريبي · محاولة واحدة', 'Demo key · 1 test run', '测试密钥 · 1 次', 'Key Demo · 1 kali uji coba')
      );
      return;
    }

    setVerifying(true);
    try {
      const res = await verifyV2Key(clean);
      verifiedKeyRef.current = clean;
      setVerifiedKey(clean);
      onActiveKeyChange(clean);
      setQuota(res.quota);
      setKeyLabel(res.label || 'Access key');
      try {
        if (rememberKey) localStorage.setItem(STORAGE_KEY, clean);
        else localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
      setKeyMessage(
        res.used
          ? l(
              lang,
              'تم استخدام هذا المفتاح · الحصة المتبقية 0',
              'This key has already been used · 0 remaining',
              '此密钥已使用 · 剩余 0 次',
              'Key ini sudah terpakai · sisa 0'
            )
          : `${res.label} · ${l(lang, 'الرصيد المتاح', 'Available quota', '剩余次数', 'Kuota tersedia')}: ${res.quota}`
      );
      await fetchTasksForKey(clean);
    } catch (err) {
      setKeyInvalid(true);
      if (err instanceof V2ApiError && err.code === 'key_replaced') {
        setKeyMessage(
          l(
            lang,
            'تم استبدال هذا المفتاح. يرجى استخدام المفتاح الجديد.',
            'This key has been replaced. Please use the new key.',
            '此访问密钥已被替换。请使用新密钥。',
            'Key ini sudah diganti. Gunakan key baru.'
          )
        );
      } else {
        setKeyMessage(err instanceof Error ? err.message : 'Error');
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleResetKey = () => {
    setVerifiedKey('');
    onActiveKeyChange('');
    setKeyInput('');
    setQuota(null);
    setTasks([]);
    setKeyMessage('');
    setKeyInvalid(false);
    setDemoRun(null);
    setSuccessModalTask(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    keyInputRef.current?.focus();
  };

  const handleCancelTask = async (task: V2Task) => {
    if (!verifiedKey || cancellingId || isDemo || task.status !== 'queued') return;
    const confirmed = window.confirm(
      l(
        lang,
        'إلغاء هذا الطلب المنتظر؟ ستُعاد المحاولة بعد تأكيد الإلغاء.',
        'Cancel this queued request? Your attempt will be restored once cancellation is confirmed.',
        '取消此排队任务？取消确认后将退回次数。',
        'Batalkan permintaan yang masih antre ini? Kuota akan dikembalikan setelah pembatalan dikonfirmasi.'
      )
    );
    if (!confirmed) return;

    setCancellingId(task.id);
    try {
      const res = await cancelV2Task(verifiedKey, task.id);
      if (verifiedKeyRef.current !== verifiedKey) return;
      await fetchTasksForKey(verifiedKey);
      if (res.cancelled) {
        if (typeof res.quota === 'number') setQuota(res.quota);
        const okText = l(
          lang,
          'أُلغي الطلب وأُعيدت المحاولة.',
          'Request cancelled. Your attempt was restored.',
          '任务已取消，次数已退回。',
          'Permintaan dibatalkan. Kuota Anda dikembalikan.'
        );
        setKeyMessage(okText);
        onNotify(okText, 'good');
      } else {
        setKeyMessage(
          res.code === 'not_queued'
            ? l(
                lang,
                'يمكن إلغاء الطلبات التي ما زالت في الطابور فقط.',
                'Only requests still in the queue can be cancelled.',
                '仅可取消仍在排队的任务。',
                'Hanya permintaan yang masih di antrean yang dapat dibatalkan.'
              )
            : l(
                lang,
                'تعذّر تأكيد الإلغاء. تحقّق من الحالة قبل المحاولة مجددًا.',
                'Cancellation could not be confirmed. Check the updated status before trying again.',
                '未确认取消，请刷新状态。',
                'Pembatalan belum terkonfirmasi. Periksa status terbaru sebelum mencoba lagi.'
              )
        );
      }
    } catch (err) {
      if (err instanceof V2ApiError && err.httpStatus === 403) {
        setSubmitState('err');
        setKeyMessage(
          l(
            lang,
            'يتطلب الإلغاء التنفيذ من الموقع الرسمي (Same-Origin).',
            'Cancellation requires same-origin access on get-gemini.lemonycoconut.chatgpt.site.',
            '取消操作需在官方页面同源执行。',
            'Pembatalan antrean V2 dibatasi same-origin dan hanya bisa dilakukan langsung di situs resmi get-gemini.lemonycoconut.chatgpt.site.'
          )
        );
      } else {
        setKeyMessage(
          l(
            lang,
            'تعذّر تأكيد الإلغاء. تحقّق من الحالة.',
            'Cancellation could not be confirmed. Check the updated status.',
            '未确认取消，请刷新状态。',
            'Pembatalan belum terkonfirmasi. Periksa status terbaru.'
          )
        );
      }
    } finally {
      setCancellingId(null);
    }
  };

  const handleSubmit = async () => {
    if (isDemo) {
      const outcome = DEMO_KEYS[verifiedKey];
      if (!outcome || demoRun || quota !== 1 || !/^[^\s@]+@example\.test$/i.test(email.trim())) return;
      const task: V2Task = {
        id: crypto.randomUUID(),
        email: email.trim(),
        status: 'queued',
        note: null,
        createdAt: new Date().toISOString(),
      };
      setDemoRun({ task, outcome });
      setTasks([task]);
      setQuota(0);
      setPassword('');
      setTwofa('');
      return;
    }

    if (submitting || !verifiedKey || !consent) return;

    setSubmitting(true);
    setSubmitState('idle');
    setKeyInvalid(false);
    setKeyMessage('');
    setBatchProgressText('');

    try {
      if (mode === 'single') {
        const twofaCheck = validateV2Twofa(twofa);
        if (!twofaCheck.ok) {
          setSubmitState('err');
          setKeyMessage(
            l(
              lang,
              'مفتاح 2FA يجب أن يكون بصيغة Base32 من 16–64 حرفًا وليس رمزًا من 6 أرقام.',
              '2FA secret must be 16–64 Base32 characters (A–Z, 2–7), not the 6-digit code.',
              '2FA 密钥必须为 16–64 位 Base32 字符，不能填写 6 位验证码。',
              'Secret 2FA harus 16–64 karakter Base32 (A–Z, 2–7), bukan kode OTP 6 digit.'
            )
          );
          return;
        }

        const entry = {
          email: email.trim(),
          password,
          twofa: twofaCheck.normalized,
          recovery: recoveryEmail.trim() || undefined,
        };

        if (!idempotencyRef.current) {
          idempotencyRef.current = crypto.randomUUID();
        }

        const res = await submitV2Tasks(verifiedKey, [entry], consent, idempotencyRef.current);
        if (res.code === 'submission_paused') {
          setPausedToast(true);
          return;
        }

        idempotencyRef.current = null;
        setPassword('');
        setTwofa('');
        setRecoveryEmail('');
        setConsent(false);
        setSubmitState('ok');

        const okMsg = res.refunded
          ? formatV2Note(`submission:${res.code || ''}`, lang)
          : res.pending || !res.acknowledged
          ? l(
              lang,
              'تم حفظ الطلب وبانتظار التأكيد؛ راجع السجل قبل إرسال طلب جديد.',
              'Request saved and pending confirmation (202). Check history before submitting again.',
              '请求已保存等待确认，请先检查历史记录后再提交新请求。',
              'Permintaan disimpan & menunggu konfirmasi (202). Periksa riwayat sebelum mengirim ulang.'
            )
          : l(
              lang,
              'استُلم الطلب؛ تابع حالته في طابور المعالجة.',
              'Request received. Follow its status in the live queue.',
              '任务已接收，请在队列中跟踪。',
              'Permintaan diterima. Pantau statusnya di antrean langsung.'
            );

        setKeyMessage(okMsg);
        onNotify(okMsg, 'good');
        await fetchTasksForKey(verifiedKey);
      } else {
        // Section 3: API accepts only 1 account per POST /api/tasks; submit sequentially with unique UUIDs
        const rawLines = batchInput
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);

        let sentOk = 0;
        let sentFail = 0;
        let firstFailMsg = '';
        const remainingLines: string[] = [];

        for (let i = 0; i < rawLines.length; i++) {
          const line = rawLines[i];
          const parts = line.split('----').map((s) => s.trim());
          const rowEmail = parts[0] || '';
          const rowPass = parts[1] || '';
          const rowRec = parts.length >= 4 ? parts[2] : undefined;
          const rowTwofaRaw = parts.length >= 4 ? parts[3] || '' : parts[2] || '';
          const rowTwofa = validateV2Twofa(rowTwofaRaw);

          if (!rowEmail || !rowPass || !rowTwofa.ok) {
            sentFail++;
            if (!firstFailMsg) {
              firstFailMsg = l(
                lang,
                `صيغة غير صالحة في السطر ${i + 1}`,
                `Invalid account/2FA format at line ${i + 1}`,
                `第 ${i + 1} 行格式无效`,
                `Format akun/2FA tidak valid pada baris ${i + 1}`
              );
            }
            remainingLines.push(line);
            continue;
          }

          setBatchProgressText(`${i + 1} / ${rawLines.length}`);
          try {
            const res = await submitV2Tasks(
              verifiedKey,
              [
                {
                  email: rowEmail,
                  password: rowPass,
                  twofa: rowTwofa.normalized,
                  ...(rowRec ? { recovery: rowRec } : {}),
                },
              ],
              consent,
              crypto.randomUUID()
            );
            if (res.code === 'submission_paused') {
              setPausedToast(true);
              remainingLines.push(...rawLines.slice(i));
              break;
            }
            sentOk++;
          } catch (rowErr) {
            sentFail++;
            remainingLines.push(line);
            if (rowErr instanceof V2ApiError) {
              if (rowErr.code === 'submission_paused' || rowErr.httpStatus === 429) {
                setPausedToast(true);
                remainingLines.push(...rawLines.slice(i + 1));
                break;
              }
              if (!firstFailMsg) firstFailMsg = localizeV2ApiError(rowErr, lang);
              if (rowErr.code === 'reservation_unavailable' || rowErr.httpStatus === 401) {
                remainingLines.push(...rawLines.slice(i + 1));
                break;
              }
            }
          }
        }

        setBatchProgressText('');
        setBatchInput(remainingLines.join('\n'));
        if (sentOk > 0 && remainingLines.length === 0) {
          setConsent(false);
        }
        setSubmitState(sentFail > 0 && sentOk === 0 ? 'err' : 'ok');
        const summary = l(
          lang,
          `تم إرسال ${sentOk} · فشل ${sentFail}${firstFailMsg ? ` (${firstFailMsg})` : ''}`,
          `Submitted ${sentOk} · Failed ${sentFail}${firstFailMsg ? ` (${firstFailMsg})` : ''}`,
          `已提交 ${sentOk} · 失败 ${sentFail}${firstFailMsg ? ` (${firstFailMsg})` : ''}`,
          `Terkirim ${sentOk} · Gagal ${sentFail}${firstFailMsg ? ` (${firstFailMsg})` : ''}`
        );
        setKeyMessage(summary);
        onNotify(summary, sentOk > 0 ? 'good' : 'bad');
        await fetchTasksForKey(verifiedKey);
      }
    } catch (err) {
      setSubmitState('err');
      if (err instanceof V2ApiError) {
        if (err.code === 'submission_paused' || err.httpStatus === 429) {
          setPausedToast(true);
          return;
        }
        if (err.httpStatus === 401) setKeyInvalid(true);
        if (err.httpStatus > 0 && err.httpStatus < 500) idempotencyRef.current = null;
        setKeyMessage(localizeV2ApiError(err, lang));
      } else {
        setKeyMessage(
          l(
            lang,
            'انقطع الاتصال؛ حدّث السجل قبل المحاولة مجددًا.',
            'Connection interrupted. Refresh history before retrying.',
            '连接中断，请先刷新记录。',
            'Koneksi terputus. Segarkan riwayat sebelum mencoba lagi.'
          )
        );
      }
    } finally {
      setSubmitting(false);
      setBatchProgressText('');
    }
  };

  const activeTasks = useMemo(
    () =>
      tasks.filter(
        (item) =>
          item.status === 'queued' || item.status === 'processing' || item.status === 'submitting'
      ),
    [tasks]
  );

  const historyTasks = useMemo(
    () =>
      tasks.filter(
        (item) =>
          !['queued', 'processing', 'submitting'].includes(item.status) &&
          (historyFilter === 'all' || item.status === historyFilter)
      ),
    [tasks, historyFilter]
  );

  const totalPages = Math.max(1, Math.ceil(historyTasks.length / 8));
  const safePage = Math.min(page, totalPages);
  const pagedHistory = historyTasks.slice((safePage - 1) * 8, safePage * 8);

  const buildCsv = () => {
    const rows = [
      ['id', 'email', 'status', 'created_at', 'note'],
      ...historyTasks.map((item) => [
        item.id,
        maskEmail(item.email, maskEmails),
        item.status,
        item.createdAt,
        item.note || '',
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

  const batchPreviewLines = useMemo(
    () => batchInput.split(/\r?\n/).filter((line) => line.trim()),
    [batchInput]
  );

  const canSubmit = isDemo
    ? mode === 'single' &&
      !demoRun &&
      quota === 1 &&
      email.trim().toLowerCase().endsWith('@example.test')
    : Boolean(
        verifiedKey &&
          !submitting &&
          consent &&
          quota &&
          quota > 0 &&
          (mode === 'batch' ? batchPreviewLines.length > 0 : email.trim() && password && twofa.trim())
      );

  return (
    <div className="stack">
      {/* Alert strip matching get-gemini */}
      <div className="banner banner--info">
        <div className="banner__body">
          <strong>
            {l(
              lang,
              'يجب تفعيل تطبيق المصادقة والتحقق بخطوتين وإغلاق ملف الدفعات قبل الإرسال.',
              'Accounts must have an authenticator, 2-Step Verification enabled, and payment profiles closed.',
              '提交前请确保账号已启用验证器、两步验证并已关闭付款资料。',
              'Akun wajib mengaktifkan Authenticator, Verifikasi 2 Langkah, dan menutup profil pembayaran.'
            )}
          </strong>
          <span>
            {l(
              lang,
              'تحقق من مفتاحك لبدء إرسال الطلبات.',
              'Verify your access key to start submitting tasks.',
              '验证您的访问密钥即可开始提交任务。',
              'Verifikasi Access Key (PX3) Anda untuk mulai mengirim permintaan.'
            )}
          </span>
        </div>
      </div>

      {!accepting && (
        <div className="banner banner--warn" role="status">
          <Activity size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="banner__body">
            <strong>
              {l(
                lang,
                'استقبال الطلبات متوقف حاليًا (accepting: false). يرجى الانتظار قليلًا.',
                'Service is temporarily not accepting new submissions (accepting: false). Please wait briefly.',
                '当前暂不接收新任务（accepting: false），请稍等。',
                'Layanan V2 sedang tidak menerima pengiriman baru (accepting: false). Harap tunggu sebentar.'
              )}
            </strong>
          </div>
        </div>
      )}

      {syncWarning && (
        <div className="banner banner--info" role="status">
          <span>
            {l(
              lang,
              'السجل المحفوظ معروض حاليًا؛ لم تكتمل المزامنة الأخيرة بعد.',
              'Showing stored task history; latest live sync is still updating.',
              '当前显示已保存记录，最新状态仍在同步中。',
              'Menampilkan riwayat tersimpan (view=stored); sinkronisasi terbaru belum selesai.'
            )}
          </span>
        </div>
      )}

      {pausedToast && (
        <div className="banner banner--warn" role="status">
          <Activity size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="banner__body">
            <strong>
              {l(
                lang,
                'نخفف الطابور لأجلك',
                'Clearing the queue',
                '正在处理队列',
                'Antrean sedang dipadatkan'
              )}
            </strong>
            <span>
              {l(
                lang,
                'علّقنا استقبال الطلبات مؤقتًا لتصفية الطابور وتسريع تفعيلك. طلباتك الحالية مستمرة.',
                'New requests are temporarily paused to clear the queue and speed up activation. Existing requests continue.',
                '新请求暂时暂停，以清理队列并加快激活。现有请求仍在处理。',
                'Pengiriman baru dijeda sementara untuk mempercepat aktivasi antrean. Permintaan yang sudah masuk tetap berjalan.'
              )}
            </span>
          </div>
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => setPausedToast(false)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* 3-Column V2 Workspace */}
      <div className="v2-columns-wrap">
      <div className="v2-columns">
        {/* Column 1: Verify Key & Submit Accounts */}
        <section className="card stack v2-work-card">
          <div className="field">
            <label className="field__label" htmlFor="v2-access-key">
              <span>
                {l(lang, 'مفتاح الوصول', 'Access key', '访问密钥', 'Access Key (PX3)')}
              </span>
            </label>
            <div className="input-row">
              <input
                ref={keyInputRef}
                id="v2-access-key"
                className="input mono"
                type="text"
                aria-invalid={keyInvalid}
                placeholder="PX3-XXXX-XXXX-XXXX"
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
                {l(lang, 'تحقق من المفتاح', 'Verify key', '验证', 'Verifikasi')}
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
              <span>
                {l(
                  lang,
                  'تذكر المفتاح على هذا الجهاز',
                  'Remember key on this device',
                  '在此设备记住密钥',
                  'Ingat key di perangkat ini'
                )}
              </span>
            </label>
          </div>

          {quota !== null && (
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
                <strong style={{ fontSize: 'var(--fs-sm)' }}>{keyLabel || 'Access key'}</strong>
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  style={{ height: 26, padding: '0 8px' }}
                  onClick={handleResetKey}
                >
                  {l(lang, 'استخدم مفتاحًا آخر', 'Use a different key', '使用其他密钥', 'Ganti Key Lain')}
                </button>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className="pill pill--accent pill--plain">
                    {l(lang, 'اشتراك 3 أشهر', '3-month subscription', '三个月订阅', 'Langganan 3 Bulan')}
                  </span>
                  <span className={quota > 0 ? 'pill pill--good' : 'pill pill--bad'}>
                    {quota > 0
                      ? l(lang, 'نشط', 'Active', '有效', 'Aktif')
                      : l(lang, 'نفدت الحصة', 'Quota used up', '次数已用完', 'Kuota Habis')}
                  </span>
                </div>
                <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 700 }}>
                  {quota}{' '}
                  {isDemo
                    ? l(lang, 'من 1 متبقية', 'of 1 remaining', '/ 1 剩余', 'dari 1 tersisa')
                    : l(lang, 'متبقية', 'remaining', '剩余', 'tersisa')}
                </span>
              </div>
            </div>
          )}

          {keyMessage && (keyInvalid || submitState === 'err' || quota === 0 || submitState === 'ok') && (
            <div
              className={`banner ${keyInvalid || submitState === 'err' ? 'banner--bad' : 'banner--info'}`}
              role={keyInvalid || submitState === 'err' ? 'alert' : 'status'}
            >
              <span>{keyMessage}</span>
            </div>
          )}

          <div className="chead" style={{ marginBottom: 0 }}>
            <div>
              <h3>{l(lang, 'إرسال الحسابات', 'Submit accounts', '提交账号', 'Kirim Akun')}</h3>
              <p>
                {l(
                  lang,
                  'يستهلك كل طلب حصة واحدة، وتُعاد عند الفشل',
                  'Each account uses 1 quota, refunded if the task fails',
                  '每个账号消耗一次额度，失败时退回。',
                  'Setiap akun memakai 1 kuota, dikembalikan jika tugas gagal.'
                )}
              </p>
            </div>
            {!isDemo && (
              <div className="seg" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-pressed={mode === 'single'}
                  onClick={() => setMode('single')}
                >
                  {l(lang, 'طلب فردي', 'Single', '单个', 'Satuan')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-pressed={mode === 'batch'}
                  onClick={() => setMode('batch')}
                >
                  {l(lang, 'طلبات جماعية', 'Batch', '批量', 'Massal')}
                </button>
              </div>
            )}
          </div>

          {isDemo ? (
            <div className="field">
              <label className="field__label" htmlFor="v2-demo-email">
                <span>{l(lang, 'البريد التجريبي', 'Test email', '测试邮箱', 'Email Uji Coba')}</span>
              </label>
              <input
                id="v2-demo-email"
                className="input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          ) : mode === 'single' ? (
            <div className="form-stack">
              <div className="g2">
                <div className="field">
                  <label className="field__label" htmlFor="v2-email">
                    <span>{l(lang, 'حساب Google', 'Google account', 'Google 账号', 'Akun Google')} *</span>
                  </label>
                  <input
                    id="v2-email"
                    className="input"
                    type="email"
                    placeholder="name@gmail.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="v2-password">
                    <span>{l(lang, 'كلمة المرور', 'Password', '密码', 'Kata Sandi')} *</span>
                  </label>
                  <div className="input-wrap">
                    <input
                      id="v2-password"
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

              <div className="card card--subtle" style={{ padding: 14 }}>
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
                  <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 700 }}>
                    {l(lang, 'طريقة التحقق', '2FA method', '两步验证方式', 'Metode 2FA')}
                  </span>
                  <div className="seg">
                    <button type="button" aria-pressed="true">
                      TOTP secret
                    </button>
                    <button type="button" disabled title="Not supported in V2">
                      {l(lang, 'رمز احتياطي', 'Backup code', '备用码', 'Kode Cadangan')}
                    </button>
                  </div>
                </div>

                <div className="field">
                  <div className="field__label">
                    <label htmlFor="v2-twofa">
                      {l(lang, 'مفتاح المصادقة (TOTP)', '2FA secret key (TOTP secret)', '两步验证密钥', 'Kunci Rahasia 2FA (TOTP)')} *
                    </label>
                    <button
                      type="button"
                      className="btn btn--sm btn--ghost"
                      style={{ height: 24, padding: '0 6px', fontSize: 'var(--fs-2xs)', textTransform: 'none' }}
                      onClick={() => onOpenGuide(false)}
                    >
                      <HelpCircle size={12} />
                      {l(lang, 'أين أجده؟', 'Where do I find it?', '在哪里查找？', 'Di mana menemukannya?')}
                    </button>
                  </div>
                  <input
                    id="v2-twofa"
                    className="input mono"
                    type="password"
                    placeholder="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
                    value={twofa}
                    onChange={(e) => setTwofa(e.target.value)}
                  />
                  <small>
                    {l(
                      lang,
                      'المفتاح السري من 32 خانة، وليس الرمز المؤقت من 6 أرقام',
                      'The 32-character secret key — not the 6-digit code',
                      '请输入 32 位密钥，而不是 6 位动态验证码',
                      'Masukkan secret key 32 karakter — bukan kode OTP 6 digit'
                    )}
                  </small>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => setShowMore((v) => !v)}
                >
                  {showMore ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  {l(lang, 'خيارات إضافية', 'More options', '更多选项', 'Opsi Tambahan')}
                </button>
                {showMore && (
                  <div className="field" style={{ marginTop: 8 }}>
                    <label className="field__label" htmlFor="v2-recovery">
                      <span>
                        {l(
                          lang,
                          'بريد الاسترداد (اختياري)',
                          'Recovery email (optional)',
                          '辅助邮箱（可选）',
                          'Email pemulihan (opsional)'
                        )}
                      </span>
                    </label>
                    <input
                      id="v2-recovery"
                      className="input"
                      type="email"
                      placeholder="recovery@example.com"
                      value={recoveryEmail}
                      onChange={(e) => setRecoveryEmail(e.target.value)}
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="form-stack">
              <div className="field">
                <label className="field__label" htmlFor="v2-batch-area">
                  <span>
                    {l(
                      lang,
                      'الصق الحسابات (حساب لكل سطر)',
                      'Paste accounts (one per line)',
                      '粘贴账号（每行一个）',
                      'Tempel Daftar Akun (Satu per Baris)'
                    )}
                  </span>
                  <span className="mono">{batchPreviewLines.length}</span>
                </label>
                <textarea
                  id="v2-batch-area"
                  className="textarea"
                  placeholder="email----password----2FA"
                  value={batchInput}
                  onChange={(e) => setBatchInput(e.target.value)}
                  spellCheck={false}
                />
                <small className="mono">
                  {l(
                    lang,
                    'حساب واحد في كل سطر: email----password----2FA',
                    'One account per line: email----password----2FA (or email----password----recovery----2FA)',
                    '每行一个账号：email----password----2FA',
                    'Format per baris: email----password----2FA (atau email----password----recovery----2FA)'
                  )}
                </small>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => setShowBatchPreview((v) => !v)}
                >
                  {l(lang, 'معاينة', 'Preview', '预览', 'Pratinjau')}
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => {
                    setBatchInput('');
                    setShowBatchPreview(false);
                  }}
                >
                  {l(lang, 'مسح', 'Clear', '清空', 'Bersihkan')}
                </button>
              </div>

              {showBatchPreview && batchPreviewLines.length > 0 && (
                <div className="card card--subtle" style={{ padding: 10 }}>
                  {batchPreviewLines.map((line, i) => {
                    const parts = line.split('----');
                    return (
                      <div key={i} style={{ fontSize: 'var(--fs-xs)', padding: '2px 0' }}>
                        <span className="mono">{i + 1}.</span> {parts[0]} ·{' '}
                        <strong>{parts.length >= 3 ? '✓' : '!'}</strong>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {!isDemo && (
            <div className="card card--subtle" style={{ padding: 14, fontSize: 'var(--fs-xs)' }}>
              <strong>
                {l(lang, 'شروط المفتاح الحالي:', 'Current key terms:', '当前密钥条款：', 'Ketentuan Key Saat Ini:')}
              </strong>
              <p style={{ color: 'var(--bad)', fontWeight: 700, margin: '6px 0' }}>
                {l(
                  lang,
                  'هذا المنتج مخصص لاشتراك 3 أشهر، وفق شروط الأهلية والتوفر.',
                  'This product activates a 3-month subscription. Availability and duration depend on eligibility.',
                  '本产品用于激活 3 个月订阅，具体以账号资格为准。',
                  'Produk ini mengaktifkan langganan 3 bulan sesuai kelayakan dan ketersediaan akun.'
                )}
              </p>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', marginTop: 8 }}>
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                <span>
                  {l(
                    lang,
                    'أؤكد امتلاكي إذن صاحب الحساب لتقديم بيانات هذا الطلب.',
                    'I have permission from the account owner to submit these details.',
                    '我确认已获得账号持有者授权。',
                    'Saya memiliki izin pemilik akun untuk mengirimkan data ini.'
                  )}
                </span>
              </label>
            </div>
          )}

          <button
            type="button"
            className="btn btn--primary btn--lg btn--block"
            disabled={!canSubmit || (!isDemo && !accepting)}
            onClick={() => void handleSubmit()}
          >
            {submitting && <RefreshCw size={16} className="spin" />}
            {submitting
              ? `${l(lang, 'جارٍ الإرسال…', 'Submitting…', '提交中…', 'Mengirim…')}${batchProgressText ? ` (${batchProgressText})` : ''}`
              : isDemo
              ? l(lang, 'ابدأ التجربة', 'Run test', '开始测试', 'Jalankan Uji Coba')
              : l(lang, 'إرسال الطلب', 'Submit task', '提交任务', 'Kirim Permintaan')}{' '}
            · 1 {l(lang, 'حصة', 'quota', '次', 'kuota')}
          </button>
        </section>

        {/* Column 2: Live Queue */}
        <section className="card stack">
          <div className="chead" style={{ marginBottom: 0 }}>
            <div>
              <h2>{l(lang, 'طابور المعالجة', 'Live queue', '实时队列', 'Antrean Langsung')}</h2>
              <p>
                {l(
                  lang,
                  'تتحدث الطلبات النشطة تلقائيًا كل بضع ثوانٍ',
                  'Active tasks refresh automatically every few seconds',
                  '任务列表会自动更新',
                  'Tugas aktif diperbarui otomatis setiap beberapa detik'
                )}
              </p>
            </div>
            {verifiedKey && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="pill pill--warn">
                  {l(lang, 'في الانتظار', 'Queued', '排队中', 'Antre')}:{' '}
                  {tasks.filter((x) => x.status === 'queued').length}
                </span>
                <span className="pill pill--info">
                  {l(lang, 'قيد المعالجة', 'Processing', '处理中', 'Proses')}:{' '}
                  {tasks.filter((x) => x.status === 'processing').length}
                </span>
              </div>
            )}
          </div>

          {verifiedKey && activeTasks.length > 0 ? (
            <div className="task-list">
              {activeTasks.map((task) => {
                const isProcessing = task.status === 'processing';
                const stageText = getV2StageLabel(task.stage, task.status, task.queuePosition, lang);
                return (
                  <article key={task.id} className="task-item">
                    <div className="task-item__head">
                      <span className="task-item__title">{maskEmail(task.email, maskEmails)}</span>
                      <span className="pill pill--accent pill--plain">
                        {l(lang, 'اشتراك 3 أشهر', '3-month subscription', '三个月订阅', 'Langganan 3 Bulan')}
                      </span>
                    </div>

                    <div className="task-item__meta">
                      <span>
                        {task.stage === 'confirming'
                          ? l(lang, 'جارٍ الإرسال', 'Submitting', '提交中', 'Mengirim')
                          : isProcessing
                          ? l(lang, 'قيد المعالجة', 'Processing', '处理中', 'Diproses')
                          : l(lang, 'في الانتظار', 'Queued', '排队中', 'Antre')}
                      </span>
                      <span className="mono">
                        {!isProcessing && task.queuePosition ? `#${task.queuePosition} · ` : ''}
                        {formatElapsed(task.createdAt, nowMs)}
                      </span>
                    </div>

                    {task.stage !== 'confirming' &&
                      (typeof task.progress === 'number' && task.progress > 0 ? (
                        <div className="pb__track">
                          <div
                            className="pb__fill"
                            style={{ width: `${Math.min(100, Math.max(4, task.progress))}%` }}
                          />
                        </div>
                      ) : (
                        <div className={`v2-progress ${isProcessing ? 'is-active' : 'is-queued'}`}>
                          <span />
                        </div>
                      ))}

                    <div className="task-item__msg">{stageText}</div>

                    {!isDemo && task.status === 'queued' && (
                      <div>
                        <button
                          type="button"
                          className="btn btn--sm btn--danger"
                          disabled={cancellingId !== null}
                          onClick={() => void handleCancelTask(task)}
                        >
                          {cancellingId === task.id
                            ? l(lang, 'جارٍ الإلغاء…', 'Cancelling…', '正在取消…', 'Membatalkan…')
                            : l(lang, 'إلغاء', 'Cancel', '取消', 'Batalkan')}
                        </button>
                      </div>
                    )}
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
                {verifiedKey
                  ? l(lang, 'لا توجد طلبات نشطة', 'No active tasks', '暂无进行中的任务', 'Tidak ada tugas aktif')
                  : l(
                      lang,
                      'تحقق من مفتاحك لعرض الطلبات',
                      'Verify your key to view your tasks',
                      '验证密钥后查看任务',
                      'Verifikasi key untuk melihat tugas'
                    )}
              </span>
            </div>
          )}
        </section>

        {/* Column 3: Task History */}
        <section className="card stack">
          <div className="chead" style={{ marginBottom: 0 }}>
            <div>
              <h2>{l(lang, 'سجل الطلبات', 'Task history', '历史记录', 'Riwayat Tugas')}</h2>
              <p>
                {l(lang, 'نتائج الطلبات المكتملة', 'Results of finished tasks', '已完成任务的结果', 'Hasil tugas selesai')}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn--sm btn--ghost"
                aria-label="Mask email"
                onClick={() => setMaskEmails((v) => !v)}
                title={maskEmails ? 'Unmask emails' : 'Mask emails'}
              >
                {maskEmails ? <Eye size={15} /> : <EyeOff size={15} />}
              </button>
              <button
                type="button"
                className="btn btn--sm"
                disabled={!historyTasks.length}
                onClick={buildCsv}
              >
                <Download size={14} />
                {l(lang, 'تصدير', 'Export', '导出', 'Ekspor')}
              </button>
              <button
                type="button"
                className="btn btn--sm btn--ghost"
                aria-label="Refresh"
                onClick={() => void fetchTasksForKey()}
              >
                <RefreshCw size={15} />
              </button>
            </div>
          </div>

          <div className="seg seg--block">
            {(['all', 'succeeded', 'failed'] as const).map((filterVal) => (
              <button
                key={filterVal}
                type="button"
                aria-pressed={historyFilter === filterVal}
                onClick={() => setHistoryFilter(filterVal)}
              >
                {filterVal === 'all'
                  ? l(lang, 'الكل', 'All', '全部', 'Semua')
                  : filterVal === 'succeeded'
                  ? l(lang, 'ناجحة', 'Succeeded', '成功', 'Berhasil')
                  : l(lang, 'فاشلة', 'Failed', '失败', 'Gagal')}
              </button>
            ))}
          </div>

          {pagedHistory.length > 0 ? (
            <div className="stack" style={{ gap: 10 }}>
              <div className="task-list">
                {pagedHistory.map((item) => {
                  const noteText = formatV2Note(item.note, lang);
                  const isCancelled = Boolean(item.note?.startsWith('Task Cancelled'));
                  const isPaymentNote = Boolean(item.note && /payment|دفعات|دفع/i.test(item.note));
                  return (
                    <article key={item.id} className="task-item">
                      <div className="task-item__head">
                        <span className="task-item__title">{maskEmail(item.email, maskEmails)}</span>
                        <span className={item.status === 'failed' ? 'pill pill--bad' : 'pill pill--good'}>
                          {isCancelled
                            ? l(lang, 'ملغي', 'Cancelled', '已取消', 'Dibatalkan')
                            : item.status === 'failed'
                            ? l(lang, 'فشل', 'Failed', '失败', 'Gagal')
                            : l(lang, 'ناجح', 'Succeeded', '成功', 'Berhasil')}
                        </span>
                      </div>

                      {item.status === 'succeeded' && (
                        <div className="banner banner--good" style={{ padding: '8px 10px' }}>
                          <CheckCircle2 size={15} />
                          <span>
                            {l(
                              lang,
                              'تم تفعيل الاشتراك',
                              'Subscription activated',
                              '订阅已激活',
                              'Langganan berhasil diaktifkan'
                            )}
                          </span>
                        </div>
                      )}

                      {item.note && (
                        <div
                          className={item.status === 'failed' ? 'banner banner--bad' : 'task-item__msg'}
                          style={item.status === 'failed' ? { padding: '8px 10px' } : undefined}
                        >
                          {item.status === 'failed' && <XCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />}
                          <div className="banner__body">
                            <span>{noteText}</span>
                          </div>
                          {item.status === 'failed' && isPaymentNote && (
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() => onOpenGuide(true)}
                            >
                              <BookOpen size={13} />
                              {l(lang, 'دليل الدفعات', 'Payments guide', '付款指南', 'Panduan Pembayaran')}
                            </button>
                          )}
                        </div>
                      )}

                      <div className="task-item__meta">
                        <span>
                          {new Date(item.completedAt || item.createdAt).toLocaleString(
                            lang === 'ar' ? 'ar-EG' : lang === 'id' ? 'id-ID' : 'en-US'
                          )}
                        </span>
                        {item.completedAt && (
                          <span className="mono">
                            {formatElapsed(item.createdAt, Date.parse(item.completedAt))}
                          </span>
                        )}
                      </div>

                      <TaskRemark id={item.id} lang={lang} />
                    </article>
                  );
                })}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 'var(--fs-xs)', color: 'var(--muted)' }}>
                <span>
                  {historyTasks.length} {l(lang, 'نتيجة', 'records', '条记录', 'riwayat')}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn--sm"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    ‹
                  </button>
                  <span className="mono">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn--sm"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    ›
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="empty">
              <div className="empty__icon">
                <KeyRound size={22} />
              </div>
              <span>
                {verifiedKey
                  ? l(lang, 'لا توجد طلبات مكتملة', 'No completed tasks', '暂无已完成任务', 'Belum ada tugas selesai')
                  : l(
                      lang,
                      'تحقق من مفتاحك لعرض الطلبات',
                      'Verify your key to view your tasks',
                      '验证密钥后查看任务',
                      'Verifikasi key untuk melihat tugas'
                    )}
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
              <h3>{l(lang, 'تصدير CSV', 'Export CSV', '导出 CSV', 'Ekspor CSV')}</h3>
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => setCsvModal('')}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <a
                className="btn btn--sm btn--primary"
                download="get-gemini-tasks.csv"
                href={`data:text/csv;charset=utf-8,${encodeURIComponent('\uFEFF' + csvModal)}`}
              >
                <Download size={14} />
                {l(lang, 'تنزيل CSV', 'Download CSV', '下载 CSV', 'Unduh CSV')}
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
                {csvCopied
                  ? l(lang, 'تم النسخ', 'Copied', '已复制', 'Tersalin')
                  : l(lang, 'نسخ CSV', 'Copy CSV', '复制 CSV', 'Salin CSV')}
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

      {/* Activation Success Modal */}
      {successModalTask && (
        <div className="v2-modal-overlay" onClick={() => setSuccessModalTask(null)}>
          <div
            className="v2-modal card"
            style={{ textAlign: 'center', maxWidth: 420 }}
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'grid', placeItems: 'center', marginBottom: 12 }}>
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: '50%',
                  background: 'var(--good-soft)',
                  color: 'var(--good)',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <CheckCircle2 size={30} />
              </div>
            </div>
            <h2 style={{ margin: '0 0 8px' }}>
              {l(lang, 'تم تفعيل الاشتراك', 'Subscription activated', '订阅已激活', 'Langganan Berhasil Diaktifkan')}
            </h2>
            <p style={{ color: 'var(--muted)', margin: '0 0 16px' }}>
              {maskEmail(successModalTask.email, maskEmails)}
            </p>
            <button
              type="button"
              className="btn btn--primary btn--block"
              style={{ marginBottom: 12 }}
              onClick={() => setSuccessModalTask(null)}
            >
              {l(lang, 'إغلاق', 'Close', '关闭', 'Tutup')}
            </button>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 'var(--fs-xs)',
                color: 'var(--muted)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                onChange={(e) => {
                  try {
                    if (e.target.checked) localStorage.setItem(HIDE_MODAL_KEY, '1');
                    else localStorage.removeItem(HIDE_MODAL_KEY);
                  } catch {
                    // ignore
                  }
                }}
              />
              <span>
                {l(
                  lang,
                  'لا تعرض هذا مرة أخرى',
                  'Don’t show this again',
                  '不再显示',
                  'Jangan tampilkan lagi'
                )}
              </span>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
