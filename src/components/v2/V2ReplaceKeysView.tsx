import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  batchReplaceV2Keys,
  PX3_KEY_REGEX,
  V2ApiError,
  type V2BatchReplaceItem,
} from '../../api/geminiV2';
import { copyText } from '../../hooks/useToast';
import type { LangCode } from '../../i18n/translations';

interface V2ReplaceKeysViewProps {
  lang: LangCode;
  seedKey?: string;
  onReplacement: (oldKey: string, newKey: string, quota: number) => void;
  onNotify: (msg: string, tone?: 'info' | 'good' | 'bad') => void;
}

interface BatchState {
  keys: string[];
  nonce: string;
  position: number;
  items: Array<V2BatchReplaceItem & { old: string }>;
}

function l(lang: LangCode, ar: string, en: string, zh: string, id: string): string {
  if (lang === 'ar') return ar;
  if (lang === 'zh') return zh;
  if (lang === 'id') return id;
  return en;
}

function makeHexNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function V2ReplaceKeysView({
  lang,
  seedKey = '',
  onReplacement,
  onNotify,
}: V2ReplaceKeysViewProps) {
  const [password, setPassword] = useState('');
  const [keysInput, setKeysInput] = useState(() =>
    PX3_KEY_REGEX.test(seedKey.trim().toUpperCase()) ? seedKey.trim().toUpperCase() : ''
  );
  const [processing, setProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'bad' | 'good'; text: string } | null>(null);
  const [results, setResults] = useState<Array<V2BatchReplaceItem & { old: string }>>([]);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const batchRef = useRef<BatchState | null>(null);

  useEffect(() => {
    const clean = seedKey.trim().toUpperCase();
    if (!batchRef.current && PX3_KEY_REGEX.test(clean) && !keysInput.trim()) {
      setKeysInput(clean);
    }
  }, [seedKey, keysInput]);

  const parsed = useMemo(() => {
    const lines = keysInput.split(/\r?\n/).map((s) => s.trim().toUpperCase());
    const invalidLines = lines.flatMap((line, idx) =>
      line && !PX3_KEY_REGEX.test(line) ? [idx + 1] : []
    );
    const valid = lines.filter((line) => line && PX3_KEY_REGEX.test(line));
    const unique = [...new Set(valid)];
    return {
      invalidLines,
      duplicateCount: valid.length - unique.length,
      unique,
    };
  }, [keysInput]);

  const replacedItems = useMemo(
    () => results.filter((item) => item.status === 'replaced' && item.key),
    [results]
  );
  const failedCount = results.length - replacedItems.length;
  const hasRemaining = Boolean(
    batchRef.current && batchRef.current.position < batchRef.current.keys.length
  );

  const runBatch = async () => {
    if (processing || !password) return;
    if (!batchRef.current) {
      if (!parsed.unique.length || parsed.unique.length > 1000 || parsed.invalidLines.length > 0) {
        return;
      }
      batchRef.current = {
        keys: parsed.unique,
        nonce: makeHexNonce(),
        position: 0,
        items: [],
      };
    }

    const batch = batchRef.current;
    setProcessing(true);
    setFeedback(null);

    try {
      while (batch.position < batch.keys.length) {
        const chunk = batch.keys.slice(batch.position, batch.position + 12);
        const res = await batchReplaceV2Keys(password, chunk, batch.nonce);

        if (
          !res.results ||
          res.results.length !== chunk.length ||
          res.results.some(
            (r) =>
              !r ||
              !['invalid', 'already_replaced', 'conflict', 'replaced'].includes(r.status) ||
              (r.status === 'replaced' &&
                (!r.key || !PX3_KEY_REGEX.test(r.key) || !Number.isSafeInteger(r.quota)))
          )
        ) {
          throw new Error('Invalid batch response');
        }

        res.results.forEach((item, idx) => {
          const oldKey = chunk[idx];
          batch.items.push({ ...item, old: oldKey });
          if (item.status === 'replaced' && item.key && typeof item.quota === 'number') {
            onReplacement(oldKey, item.key, item.quota);
            setSavedNotice(false);
          }
        });

        batch.position += chunk.length;
        setResults(batch.items.slice());
      }
      setPassword('');
    } catch (err) {
      if (err instanceof V2ApiError && err.httpStatus === 403) {
        if (err.code === 'reseller_password_required') {
          if (batch.position === 0) batchRef.current = null;
          setPassword('');
          setFeedback({
            tone: 'bad',
            text: l(
              lang,
              'أدخل كلمة مرور الموزّع الصحيحة.',
              'The reseller password is missing or incorrect.',
              '请输入正确的经销商密码。',
              'Password reseller salah atau kosong.'
            ),
          });
          return;
        }
        setFeedback({
          tone: 'bad',
          text: l(
            lang,
            'تغيير المفاتيح يتطلب الوصول من الموقع الرسمي (Same-Origin): https://get-gemini.lemonycoconut.chatgpt.site/',
            'Key replacement requires same-origin access on https://get-gemini.lemonycoconut.chatgpt.site/',
            '更换密钥需要在官方页面同源访问：https://get-gemini.lemonycoconut.chatgpt.site/',
            'Penggantian key V2 dibatasi same-origin dan hanya diizinkan langsung di https://get-gemini.lemonycoconut.chatgpt.site/'
          ),
        });
        return;
      }
      setFeedback({
        tone: 'bad',
        text: l(
          lang,
          'تعذّر تأكيد هذا الجزء. اترك الصفحة مفتوحة وتابع الدفعة نفسها.',
          'Could not confirm this part. Keep this tab open and resume the same batch.',
          '无法确认此部分。请保持页面打开并继续本批次。',
          'Sebagian batch belum terkonfirmasi. Tetap buka tab ini dan klik Lanjutkan Batch.'
        ),
      });
    } finally {
      setProcessing(false);
    }
  };

  const resetForm = () => {
    if (processing) return;
    batchRef.current = null;
    setPassword('');
    setKeysInput('');
    setResults([]);
    setFeedback(null);
    setSavedNotice(false);
  };

  const handleCopyList = async (list: string[], markSaved = false, idx?: number) => {
    const ok = await copyText(list.join('\n'));
    if (ok) {
      if (markSaved) setSavedNotice(true);
      if (typeof idx === 'number') {
        setCopiedIdx(idx);
        window.setTimeout(() => setCopiedIdx(null), 1500);
      }
      onNotify(l(lang, 'تم النسخ', 'Copied', '已复制', 'Tersalin'), 'good');
    }
  };

  const handleDownloadTxt = () => {
    if (!replacedItems.length) return;
    const text = replacedItems.map((i) => i.key).join('\n') + '\n';
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'get-gemini-replacement-keys.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSavedNotice(true);
  };

  const statusLabel = (s: V2BatchReplaceItem['status']) => {
    if (s === 'already_replaced') {
      return l(
        lang,
        'تم استبدال هذا المفتاح. يرجى استخدام المفتاح الجديد.',
        'This key has been replaced. Please use the new key.',
        '此密钥已被替换。请使用新密钥。',
        'Key ini sudah pernah diganti. Gunakan key baru.'
      );
    }
    if (s === 'conflict') {
      return l(
        lang,
        'تغيّر المفتاح. تحقّق منه قبل إعادة المحاولة.',
        'The key changed. Verify it before trying again.',
        '密钥已发生变化。请验证后再试。',
        'Key berubah. Verifikasi ulang sebelum mencoba lagi.'
      );
    }
    return l(
      lang,
      'المفتاح غير صالح أو غير نشط.',
      'Invalid or inactive key.',
      '密钥无效或未启用。',
      'Key tidak valid atau tidak aktif.'
    );
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="chead">
          <div>
            <h2>
              <RefreshCw size={18} />
              {l(lang, 'استبدال المفاتيح', 'Replace PX3 Keys', '批量更换密钥', 'Ganti Key PX3 Massal')}
            </h2>
            <p>
              {l(
                lang,
                'استبدل حتى 1,000 مفتاح دفعة واحدة. تبقى الحصة المتبقية وسجل الطلبات مع المفاتيح الجديدة. تتوقف المفاتيح القديمة فورًا.',
                'Replace up to 1,000 PX3 keys at a time. Remaining quota and task history stay with the new keys. Old keys stop working immediately.',
                '一次最多更换 1,000 个密钥。剩余次数和任务记录会保留在新密钥中。旧密钥立即失效。',
                'Ganti hingga 1.000 key PX3 sekaligus. Sisa kuota dan riwayat tugas tetap terbawa ke key baru; key lama langsung nonaktif.'
              )}
            </p>
          </div>
        </div>

        <div className="form-stack">
          {(!batchRef.current || hasRemaining) && (
            <div className="field">
              <label className="field__label" htmlFor="v2-replace-pass">
                <span>
                  {l(lang, 'كلمة مرور الموزّع', 'Reseller password', '经销商密码', 'Password Reseller')}
                </span>
              </label>
              <input
                id="v2-replace-pass"
                className="input"
                type="password"
                maxLength={128}
                autoComplete="off"
                value={password}
                disabled={processing}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          )}

          {!batchRef.current && (
            <>
              <div className="field">
                <label className="field__label" htmlFor="v2-replace-keys">
                  <span>
                    {l(lang, 'المفاتيح المراد استبدالها', 'Keys to replace', '待更换的密钥', 'Daftar Key PX3')}
                  </span>
                  <span className="mono">{parsed.unique.length.toLocaleString()} / 1,000</span>
                </label>
                <textarea
                  id="v2-replace-keys"
                  className="textarea"
                  maxLength={26000}
                  placeholder="PX3-XXXX-XXXX-XXXX"
                  value={keysInput}
                  onChange={(e) => setKeysInput(e.target.value)}
                  spellCheck={false}
                />
                <small>
                  {l(
                    lang,
                    'مفتاح PX3 واحد في كل سطر',
                    'One PX3 key per line (up to 1,000 unique keys)',
                    '每行填写一个 PX3 密钥',
                    'Satu key PX3 per baris (maks 1.000 key unik)'
                  )}
                </small>
              </div>

              {parsed.duplicateCount > 0 && (
                <div className="banner banner--info">
                  <span>
                    {l(lang, 'تجاهلنا التكرارات:', 'Duplicate entries ignored:', '已忽略重复项：', 'Duplikat diabaikan:')}{' '}
                    {parsed.duplicateCount}
                  </span>
                </div>
              )}

              {parsed.invalidLines.length > 0 && (
                <div className="banner banner--bad">
                  <span>
                    {l(
                      lang,
                      'تحقق من صيغة المفاتيح في هذه الأسطر:',
                      'Check the format of the keys on these lines:',
                      '请检查以下行的密钥格式：',
                      'Periksa format PX3 pada baris:'
                    )}{' '}
                    {parsed.invalidLines.slice(0, 12).join(', ')}
                  </span>
                </div>
              )}

              {parsed.unique.length > 1000 && (
                <div className="banner banner--bad">
                  <span>
                    {l(
                      lang,
                      'أدخل حتى 1,000 مفتاح PX3 فريد.',
                      'Enter up to 1,000 unique PX3 keys.',
                      '最多输入 1,000 个不重复的 PX3 密钥。',
                      'Maksimal 1.000 key PX3 unik.'
                    )}
                  </span>
                </div>
              )}

              <button
                type="button"
                className="btn btn--primary btn--lg btn--block"
                disabled={
                  processing ||
                  !password ||
                  !parsed.unique.length ||
                  parsed.unique.length > 1000 ||
                  parsed.invalidLines.length > 0
                }
                onClick={() => void runBatch()}
              >
                <RefreshCw size={17} />
                {l(lang, 'استبدال المفاتيح', 'Replace keys', '更换密钥', 'Ganti Key')}
              </button>
            </>
          )}

          {processing && batchRef.current && (
            <div className="stack" style={{ gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>
                <span>{l(lang, 'جارٍ الاستبدال', 'Processing', '正在更换', 'Memproses')}</span>
                <span className="mono">
                  {results.length} / {batchRef.current.keys.length}
                </span>
              </div>
              <div className="pb__track">
                <div
                  className="pb__fill"
                  style={{
                    width: `${Math.round((results.length / Math.max(1, batchRef.current.keys.length)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          {feedback && (
            <div className={`banner ${feedback.tone === 'bad' ? 'banner--bad' : 'banner--good'}`}>
              <span>{feedback.text}</span>
            </div>
          )}

          {!processing && hasRemaining && (
            <button
              type="button"
              className="btn btn--primary btn--block"
              disabled={!password}
              onClick={() => void runBatch()}
            >
              {l(lang, 'متابعة الدفعة', 'Resume this batch', '继续本批次', 'Lanjutkan Batch')}
            </button>
          )}

          {!processing && batchRef.current && !hasRemaining && (
            <button type="button" className="btn btn--block" onClick={resetForm}>
              <RotateCcw size={15} />
              {l(lang, 'استبدال مفاتيح أخرى', 'Replace more keys', '继续更换其他密钥', 'Ganti Key Lainnya')}
            </button>
          )}
        </div>
      </section>

      {results.length > 0 && (
        <section className="card">
          <div className="chead">
            <div>
              <h2>
                {replacedItems.length}{' '}
                {l(lang, 'تم استبداله', 'replaced', '已更换', 'berhasil diganti')} · {failedCount}{' '}
                {l(lang, 'لم يُستبدل', 'failed', '未更换', 'gagal')}
              </h2>
            </div>
            {replacedItems.length > 0 && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={processing}
                  onClick={handleDownloadTxt}
                >
                  <Download size={14} />
                  {l(lang, 'تنزيل TXT', 'Download TXT', '下载 TXT', 'Unduh TXT')}
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--primary"
                  disabled={processing}
                  onClick={() =>
                    void handleCopyList(
                      replacedItems.map((i) => i.key!),
                      true
                    )
                  }
                >
                  <Copy size={14} />
                  {savedNotice
                    ? l(lang, 'تم النسخ', 'Copied', '已复制', 'Tersalin')
                    : l(lang, 'نسخ المفاتيح الجديدة', 'Copy new keys', '复制新密钥', 'Salin Semua Key Baru')}
                </button>
              </div>
            )}
          </div>

          {replacedItems.length > 0 && (
            <div className="banner banner--warn" style={{ marginBottom: 14 }}>
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                {l(
                  lang,
                  'تظهر المفاتيح الجديدة هنا فقط. انسخها أو نزّلها قبل إغلاق الصفحة.',
                  'New keys are shown here only. Copy or download them before leaving this page.',
                  '新密钥仅在此处显示。离开前请复制或下载。',
                  'Key baru hanya tampil di sini. Salin atau unduh sebelum menutup halaman.'
                )}
              </span>
            </div>
          )}

          <div className="key-output-list">
            {results.map((item, idx) => (
              <div key={`${item.old}-${idx}`} className="key-output-item">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="pill pill--plain">
                      {l(lang, 'القديم', 'Old', '旧密钥', 'Lama')}
                    </span>
                    <code
                      style={{
                        textDecoration: item.key ? 'line-through' : undefined,
                        color: 'var(--muted)',
                      }}
                    >
                      {item.old}
                    </code>
                  </div>
                  {item.status === 'replaced' && item.key ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="pill pill--good">
                        {l(lang, 'الجديد', 'New', '新密钥', 'Baru')}
                      </span>
                      <code>{item.key}</code>
                    </div>
                  ) : (
                    <span style={{ color: 'var(--bad)', fontSize: 'var(--fs-xs)', fontWeight: 600 }}>
                      {statusLabel(item.status)}
                    </span>
                  )}
                </div>

                {item.status === 'replaced' && item.key && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="pill pill--accent pill--plain">
                      {l(lang, 'الحصة المتبقية', 'Remaining', '剩余次数', 'Sisa')}: {item.quota}
                    </span>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => void handleCopyList([item.key!], false, idx)}
                    >
                      {copiedIdx === idx ? <Check size={13} /> : <Copy size={13} />}
                      {copiedIdx === idx
                        ? l(lang, 'تم النسخ', 'Copied', '已复制', 'Tersalin')
                        : l(lang, 'نسخ', 'Copy', '复制', 'Salin')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
