import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  GitMerge,
  RefreshCw,
  Scissors,
  Wrench,
} from 'lucide-react';
import {
  ApiError,
  mergeCdks,
  replaceCdk,
  splitCdk,
  type CdkManagementResponse,
  type MaintenanceInfo,
} from '../api/gemini3m';
import { copyText } from '../hooks/useToast';
import { localizeError, t, type LangCode } from '../i18n/translations';
import { splitNonEmptyLines } from '../utils/batchParser';

interface KeyToolsViewProps {
  lang: LangCode;
  maintenance: MaintenanceInfo;
  onMaintenanceDetected: (reason?: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'good' | 'bad') => void;
}

export function KeyToolsView({
  lang,
  maintenance,
  onMaintenanceDetected,
  onNotify,
}: KeyToolsViewProps) {
  const [toolMode, setToolMode] = useState<'replace' | 'merge' | 'split'>('replace');

  // Replace state
  const [replaceKey, setReplaceKey] = useState('');
  const [replaceConfirm, setReplaceConfirm] = useState(false);

  // Merge state
  const [mergeText, setMergeText] = useState('');

  // Split state
  const [splitKey, setSplitKey] = useState('');
  const [splitMode, setSplitMode] = useState<'equal' | 'custom'>('equal');
  const [splitQty, setSplitQty] = useState(2);
  const [splitPartsText, setSplitPartsText] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<CdkManagementResponse | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);

  const uniqueMergeKeys = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const key of splitNonEmptyLines(mergeText)) {
      if (!seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    }
    return out;
  }, [mergeText]);

  const parsedCustomParts = useMemo(() => {
    return splitPartsText
      .split(/[\s,;|]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => Number(s));
  }, [splitPartsText]);

  const customPartsValid =
    parsedCustomParts.length >= 2 &&
    parsedCustomParts.length <= 100 &&
    parsedCustomParts.every((n) => Number.isInteger(n) && n > 0);

  const customPartsSum = parsedCustomParts.reduce((acc, n) => acc + (Number.isFinite(n) ? n : 0), 0);

  const switchMode = (next: 'replace' | 'merge' | 'split') => {
    setToolMode(next);
    setErrorMsg('');
    setResult(null);
  };

  const handleReplace = async (e: FormEvent) => {
    e.preventDefault();
    const clean = replaceKey.trim();
    if (!clean) {
      setErrorMsg(t(lang, 'err_enter_cdk'));
      return;
    }
    if (!replaceConfirm) {
      setErrorMsg(t(lang, 'err_need_replace_confirm'));
      return;
    }
    setLoading(true);
    setErrorMsg('');
    setResult(null);
    try {
      const res = await replaceCdk(clean);
      setResult(res);
      onNotify(t(lang, 'tools_result_title'), 'good');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.isMaintenance) {
          onMaintenanceDetected(err.reason);
        }
        const msg = localizeError(lang, err.errorCode, err.message);
        setErrorMsg(err.reason ? `${msg} (${err.reason})` : msg);
      } else {
        setErrorMsg(localizeError(lang, 'network_error'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleMerge = async (e: FormEvent) => {
    e.preventDefault();
    if (uniqueMergeKeys.length < 2 || uniqueMergeKeys.length > 100) {
      setErrorMsg(t(lang, 'err_merge_count'));
      return;
    }
    setLoading(true);
    setErrorMsg('');
    setResult(null);
    try {
      const [first, ...rest] = uniqueMergeKeys;
      const res = await mergeCdks(first, rest);
      setResult(res);
      onNotify(t(lang, 'tools_result_title'), 'good');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.isMaintenance) {
          onMaintenanceDetected(err.reason);
        }
        const msg = localizeError(lang, err.errorCode, err.message);
        setErrorMsg(err.reason ? `${msg} (${err.reason})` : msg);
      } else {
        setErrorMsg(localizeError(lang, 'network_error'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSplit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = splitKey.trim();
    if (!clean) {
      setErrorMsg(t(lang, 'err_enter_cdk'));
      return;
    }
    if (splitMode === 'custom' && !customPartsValid) {
      setErrorMsg(t(lang, 'err_split_parts_invalid'));
      return;
    }
    if (splitMode === 'equal' && (!Number.isInteger(splitQty) || splitQty < 2 || splitQty > 100)) {
      setErrorMsg(localizeError(lang, 'invalid_split'));
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setResult(null);
    try {
      const res = await splitCdk(
        clean,
        splitMode === 'custom' ? { parts: parsedCustomParts } : { quantity: splitQty }
      );
      setResult(res);
      onNotify(t(lang, 'tools_result_title'), 'good');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.isMaintenance) {
          onMaintenanceDetected(err.reason);
        }
        const msg = localizeError(lang, err.errorCode, err.message);
        setErrorMsg(err.reason ? `${msg} (${err.reason})` : msg);
      } else {
        setErrorMsg(localizeError(lang, 'network_error'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCopyOne = async (idx: number, keyVal: string) => {
    const ok = await copyText(keyVal);
    if (ok) {
      setCopiedIndex(idx);
      onNotify(t(lang, 'copied_link'), 'good');
      window.setTimeout(() => setCopiedIndex(null), 1500);
    }
  };

  const handleCopyAll = async () => {
    if (!result?.keys.length) return;
    const text = result.keys.map((k) => k.cdk).join('\n');
    const ok = await copyText(text);
    if (ok) {
      setCopiedAll(true);
      onNotify(t(lang, 'copied_link'), 'good');
      window.setTimeout(() => setCopiedAll(false), 1500);
    }
  };

  const handleDownloadTxt = () => {
    if (!result?.keys.length) return;
    const lines = result.keys.map((k) => `${k.cdk} (${k.remaining} ${t(lang, 'uses_unit')})`).join('\n');
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `g3m-${result.action}-${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="chead">
          <div>
            <h2>
              <Wrench size={18} />
              {t(lang, 'hero_tools_title')}
            </h2>
            <p>{t(lang, 'hero_tools_sub')}</p>
          </div>
          <div className="seg" role="tablist" aria-label="CDK tool mode">
            <button
              type="button"
              role="tab"
              aria-pressed={toolMode === 'replace'}
              onClick={() => switchMode('replace')}
            >
              <RefreshCw size={14} />
              {t(lang, 'tools_replace_tab')}
            </button>
            <button
              type="button"
              role="tab"
              aria-pressed={toolMode === 'merge'}
              onClick={() => switchMode('merge')}
            >
              <GitMerge size={14} />
              {t(lang, 'tools_merge_tab')}
            </button>
            <button
              type="button"
              role="tab"
              aria-pressed={toolMode === 'split'}
              onClick={() => switchMode('split')}
            >
              <Scissors size={14} />
              {t(lang, 'tools_split_tab')}
            </button>
          </div>
        </div>

        <div className="banner banner--bad" style={{ marginBottom: 16 }}>
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="banner__body">
            <span>{t(lang, 'tools_warning')}</span>
          </div>
        </div>

        {toolMode === 'replace' && (
          <form className="form-stack" onSubmit={handleReplace} noValidate>
            <div className="field">
              <label className="field__label" htmlFor="tool-replace-cdk">
                <span>{t(lang, 'tools_replace_label')}</span>
              </label>
              <input
                id="tool-replace-cdk"
                className="input mono"
                type="text"
                maxLength={128}
                placeholder={t(lang, 'cdk_placeholder')}
                value={replaceKey}
                onChange={(e) => setReplaceKey(e.target.value)}
                spellCheck={false}
              />
              <small>{t(lang, 'tools_replace_note')}</small>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 'var(--fs-sm)',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={replaceConfirm}
                onChange={(e) => setReplaceConfirm(e.target.checked)}
                style={{ width: 17, height: 17 }}
              />
              <span>{t(lang, 'tools_replace_confirm')}</span>
            </label>

            <button
              type="submit"
              className="btn btn--primary btn--lg btn--block"
              disabled={loading || maintenance.enabled}
            >
              {loading ? <RefreshCw size={17} className="spin" /> : <RefreshCw size={17} />}
              {maintenance.enabled ? t(lang, 'maintenance_badge') : t(lang, 'tools_replace_btn')}
            </button>
          </form>
        )}

        {toolMode === 'merge' && (
          <form className="form-stack" onSubmit={handleMerge} noValidate>
            <div className="field">
              <label className="field__label" htmlFor="tool-merge-cdks">
                <span>{t(lang, 'tools_merge_label')}</span>
                <span className="mono">{uniqueMergeKeys.length}/100</span>
              </label>
              <textarea
                id="tool-merge-cdks"
                className="textarea"
                placeholder={t(lang, 'batch_cdks_placeholder')}
                value={mergeText}
                onChange={(e) => setMergeText(e.target.value)}
                spellCheck={false}
              />
              <small>{t(lang, 'tools_merge_note')}</small>
            </div>

            <button
              type="submit"
              className="btn btn--primary btn--lg btn--block"
              disabled={loading || maintenance.enabled}
            >
              {loading ? <RefreshCw size={17} className="spin" /> : <GitMerge size={17} />}
              {maintenance.enabled ? t(lang, 'maintenance_badge') : t(lang, 'tools_merge_btn')}
            </button>
          </form>
        )}

        {toolMode === 'split' && (
          <form className="form-stack" onSubmit={handleSplit} noValidate>
            <div className="field">
              <label className="field__label" htmlFor="tool-split-cdk">
                <span>{t(lang, 'tools_split_label')}</span>
              </label>
              <input
                id="tool-split-cdk"
                className="input mono"
                type="text"
                maxLength={128}
                placeholder={t(lang, 'cdk_placeholder')}
                value={splitKey}
                onChange={(e) => setSplitKey(e.target.value)}
                spellCheck={false}
              />
            </div>

            <div className="field">
              <span className="field__label">{t(lang, 'tools_split_mode')}</span>
              <div className="seg seg--block">
                <button
                  type="button"
                  aria-pressed={splitMode === 'equal'}
                  onClick={() => setSplitMode('equal')}
                >
                  {t(lang, 'tools_split_equal')}
                </button>
                <button
                  type="button"
                  aria-pressed={splitMode === 'custom'}
                  onClick={() => setSplitMode('custom')}
                >
                  {t(lang, 'tools_split_custom')}
                </button>
              </div>
            </div>

            {splitMode === 'equal' ? (
              <div className="field">
                <label className="field__label" htmlFor="tool-split-qty">
                  <span>{t(lang, 'tools_split_qty')}</span>
                </label>
                <input
                  id="tool-split-qty"
                  className="input mono"
                  type="number"
                  min={2}
                  max={100}
                  value={splitQty}
                  onChange={(e) => setSplitQty(Number(e.target.value))}
                />
                <small>{t(lang, 'tools_split_equal_note')}</small>
              </div>
            ) : (
              <div className="field">
                <label className="field__label" htmlFor="tool-split-parts">
                  <span>{t(lang, 'tools_split_parts')}</span>
                  <span className="mono">
                    {parsedCustomParts.length} keys · sum {Number.isFinite(customPartsSum) ? customPartsSum : 0}
                  </span>
                </label>
                <textarea
                  id="tool-split-parts"
                  className="textarea"
                  style={{ minHeight: 96 }}
                  placeholder={t(lang, 'tools_split_parts_placeholder')}
                  value={splitPartsText}
                  onChange={(e) => setSplitPartsText(e.target.value)}
                />
                <small>{t(lang, 'tools_split_custom_note')}</small>
              </div>
            )}

            <button
              type="submit"
              className="btn btn--primary btn--lg btn--block"
              disabled={loading || maintenance.enabled}
            >
              {loading ? <RefreshCw size={17} className="spin" /> : <Scissors size={17} />}
              {maintenance.enabled ? t(lang, 'maintenance_badge') : t(lang, 'tools_split_btn')}
            </button>
          </form>
        )}

        {errorMsg && (
          <div className="banner banner--bad" style={{ marginTop: 14 }} role="alert">
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {result && (
        <section className="card" aria-live="polite">
          <div className="chead">
            <div>
              <h2>
                <CheckCircle2 size={18} style={{ color: 'var(--good)' }} />
                {t(lang, 'tools_result_title')}
              </h2>
              <p>
                {t(lang, 'total_uses')}: <strong>{result.total_remaining}</strong> {t(lang, 'uses_unit')} ·{' '}
                {result.output_count} key
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn--sm btn--primary" onClick={handleCopyAll}>
                {copiedAll ? <Check size={14} /> : <Copy size={14} />}
                {copiedAll ? t(lang, 'copied_link') : t(lang, 'tools_copy_all')}
              </button>
              <button type="button" className="btn btn--sm" onClick={handleDownloadTxt}>
                <Download size={14} />
                {t(lang, 'tools_download_txt')}
              </button>
            </div>
          </div>

          <div className="key-output-list">
            {result.keys.map((item, idx) => (
              <div key={item.cdk} className="key-output-item">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span className="pill pill--plain mono">#{idx + 1}</span>
                  <code>{item.cdk}</code>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="pill pill--good">
                    {t(lang, 'remaining_uses')}: {item.remaining}
                  </span>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => handleCopyOne(idx, item.cdk)}
                  >
                    {copiedIndex === idx ? <Check size={13} /> : <Copy size={13} />}
                    {copiedIndex === idx ? t(lang, 'copied_link') : t(lang, 'copy_link')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
