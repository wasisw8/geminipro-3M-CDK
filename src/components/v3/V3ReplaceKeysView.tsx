import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  RefreshCw,
} from 'lucide-react';
import {
  formatKeyTypeLabel,
  localizeV3ErrorCode,
  replaceV3Keys,
  V3ApiError,
  type V3ReplaceKeysData,
} from '../../api/geminiV3';
import { copyText } from '../../hooks/useToast';
import type { LangCode } from '../../i18n/translations';
import { splitNonEmptyLines } from '../../utils/batchParser';

interface V3ReplaceKeysViewProps {
  lang: LangCode;
  seedKey?: string;
  onReplacement: (oldKey: string, newKey: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'good' | 'bad') => void;
}

function l(lang: LangCode, id: string, en: string): string {
  return lang === 'id' ? id : en;
}

export function V3ReplaceKeysView({
  lang,
  seedKey = '',
  onReplacement,
  onNotify,
}: V3ReplaceKeysViewProps) {
  const [keysText, setKeysText] = useState(() => seedKey.trim());
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<V3ReplaceKeysData | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);

  useEffect(() => {
    const clean = seedKey.trim();
    if (clean && !keysText.trim() && !result) {
      setKeysText(clean);
    }
  }, [seedKey, keysText, result]);

  const parsed = useMemo(() => {
    const raw = splitNonEmptyLines(keysText);
    const seen = new Set<string>();
    const unique: string[] = [];
    for (const item of raw) {
      if (!seen.has(item)) {
        seen.add(item);
        unique.push(item);
      }
    }
    return {
      unique,
      duplicates: raw.length - unique.length,
    };
  }, [keysText]);

  const replacedKeys = useMemo(
    () => (result?.results || []).filter((item) => item.ok && item.new_key),
    [result]
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!parsed.unique.length) {
      setErrorMsg(l(lang, 'Masukkan minimal 1 key untuk diganti.', 'Enter at least 1 key to replace.'));
      return;
    }
    if (parsed.unique.length > 50) {
      setErrorMsg(localizeV3ErrorCode(10006, 'You can replace up to 50 keys at a time.', lang));
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setResult(null);

    try {
      const data = await replaceV3Keys(parsed.unique);
      setResult(data);
      for (const item of data.results || []) {
        if (item.ok && item.new_key) {
          onReplacement(item.key, item.new_key);
        }
      }
      onNotify(
        l(
          lang,
          `${data.replaced} key berhasil diganti`,
          `${data.replaced} key(s) replaced`
        ),
        data.replaced > 0 ? 'good' : 'info'
      );
    } catch (err) {
      if (err instanceof V3ApiError) {
        setErrorMsg(localizeV3ErrorCode(err.code, err.message, lang));
      } else {
        setErrorMsg(l(lang, 'Gagal menghubungi server V3.', 'Failed to connect to V3 server.'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCopyOne = async (idx: number, val: string) => {
    const ok = await copyText(val);
    if (ok) {
      setCopiedIdx(idx);
      onNotify(l(lang, 'Tersalin', 'Copied'), 'good');
      window.setTimeout(() => setCopiedIdx(null), 1500);
    }
  };

  const handleCopyAll = async () => {
    if (!replacedKeys.length) return;
    const text = replacedKeys.map((item) => item.new_key!).join('\n');
    const ok = await copyText(text);
    if (ok) {
      setCopiedAll(true);
      onNotify(l(lang, 'Semua key baru disalin', 'All new keys copied'), 'good');
      window.setTimeout(() => setCopiedAll(false), 1500);
    }
  };

  const handleDownloadTxt = () => {
    if (!replacedKeys.length) return;
    const text = replacedKeys.map((item) => item.new_key!).join('\n') + '\n';
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `v3-replacement-keys-${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="chead">
          <div>
            <h2>
              <RefreshCw size={18} />
              {l(lang, 'Ganti Key V3 (Maks 50 Key)', 'Replace V3 Keys (Up to 50)')}
            </h2>
            <p>
              {l(
                lang,
                'Menukar 1 hingga 50 key sekaligus menjadi key baru. Tipe paket, sisa kuota, masa berlaku, dan riwayat tugas tetap terbawa.',
                'Swap 1–50 keys for new ones. Each new key retains its original key type, quota, expiry, and task history.'
              )}
            </p>
          </div>
        </div>

        <div className="banner banner--bad" style={{ marginBottom: 14 }}>
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="banner__body">
            <span>
              {l(
                lang,
                'Key lama langsung dinonaktifkan permanen dan tidak dapat dipakai untuk mencari key baru. Simpan hasil key baru sebelum menutup halaman.',
                'Old keys are disabled immediately and cannot look up the new key. Store the generated keys safely before leaving.'
              )}
            </span>
          </div>
        </div>

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="v3-replace-keys">
              <span>{l(lang, 'DAFTAR KEY (SATU PER BARIS)', 'KEYS TO REPLACE (ONE PER LINE)')}</span>
              <span className="mono">{parsed.unique.length} / 50</span>
            </label>
            <textarea
              id="v3-replace-keys"
              className="textarea"
              placeholder={'PX3-ABCD-EFGH-IJKL\nPX3-MNPQ-RSTU-VWXY'}
              value={keysText}
              onChange={(e) => setKeysText(e.target.value)}
              spellCheck={false}
            />
          </div>

          {parsed.duplicates > 0 && (
            <div className="banner banner--info">
              <span>
                {l(lang, 'Duplikat diabaikan:', 'Duplicate entries ignored:')} {parsed.duplicates}
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="banner banner--bad" role="alert">
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            className="btn btn--primary btn--lg btn--block"
            disabled={loading || !parsed.unique.length || parsed.unique.length > 50}
          >
            {loading ? <RefreshCw size={17} className="spin" /> : <RefreshCw size={17} />}
            {l(lang, 'Ganti Key Sekarang', 'Replace Keys')}
          </button>
        </form>
      </section>

      {result && (
        <section className="card" aria-live="polite">
          <div className="chead">
            <div>
              <h2>
                {result.replaced} {l(lang, 'berhasil diganti', 'replaced')} · {result.failed}{' '}
                {l(lang, 'gagal', 'failed')}
              </h2>
            </div>
            {replacedKeys.length > 0 && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn--sm" onClick={handleDownloadTxt}>
                  <Download size={14} />
                  {l(lang, 'Unduh .txt', 'Download .txt')}
                </button>
                <button type="button" className="btn btn--sm btn--primary" onClick={handleCopyAll}>
                  {copiedAll ? <Check size={14} /> : <Copy size={14} />}
                  {copiedAll
                    ? l(lang, 'Tersalin', 'Copied')
                    : l(lang, 'Salin Semua Key Baru', 'Copy All New Keys')}
                </button>
              </div>
            )}
          </div>

          <div className="key-output-list">
            {result.results.map((item, idx) => (
              <div key={`${item.key}-${idx}`} className="key-output-item">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="pill pill--plain">{l(lang, 'Lama', 'Old')}</span>
                    <code
                      style={{
                        textDecoration: item.ok ? 'line-through' : undefined,
                        color: 'var(--muted)',
                      }}
                    >
                      {item.key}
                    </code>
                  </div>

                  {item.ok && item.new_key ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="pill pill--good">{l(lang, 'Baru', 'New')}</span>
                      <code>{item.new_key}</code>
                      {item.key_type && (
                        <span className="pill pill--accent pill--plain">
                          {formatKeyTypeLabel(item.key_type)}
                        </span>
                      )}
                    </div>
                  ) : (
                    <span style={{ color: 'var(--bad)', fontSize: 'var(--fs-xs)', fontWeight: 600 }}>
                      {localizeV3ErrorCode(item.code || 0, item.error || 'Failed', lang)}
                    </span>
                  )}
                </div>

                {item.ok && item.new_key && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="pill pill--plain mono">
                      {item.remaining ?? 0}/{item.total ?? 0}
                    </span>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => void handleCopyOne(idx, item.new_key!)}
                    >
                      {copiedIdx === idx ? <Check size={13} /> : <Copy size={13} />}
                      {copiedIdx === idx ? l(lang, 'Tersalin', 'Copied') : l(lang, 'Salin', 'Copy')}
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
