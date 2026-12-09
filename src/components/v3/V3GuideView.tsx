import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Layers,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { formatKeyTypeLabel, type V3ServiceStatusData } from '../../api/geminiV3';
import type { LangCode } from '../../i18n/translations';

interface V3GuideViewProps {
  lang: LangCode;
  status: V3ServiceStatusData | null;
  loading: boolean;
  onRefreshStatus: () => void;
}

function l(lang: LangCode, id: string, en: string): string {
  return lang === 'id' ? id : en;
}

export function V3GuideView({ lang, status, loading, onRefreshStatus }: V3GuideViewProps) {
  const tips = [
    l(
      lang,
      'Aktifkan Verifikasi 2 Langkah (Google Authenticator) pada akun Google, matikan Passkey, dan pastikan verifikasi usia sudah selesai.',
      'Enable 2-Step Verification (Google Authenticator) on the Google account, turn off Passkeys, and ensure age verification is passed.'
    ),
    l(
      lang,
      'Kirimkan secret key Base32 (32 karakter) di kolom TOTP secret, bukan kode OTP 6 digit yang berubah setiap 30 detik.',
      'Send the Base32 secret key (usually 32 characters) in TOTP secret — not the 6-digit rotating code.'
    ),
    l(
      lang,
      'Tutup semua profil Google Payments yang ada dan keluar dari grup keluarga Google Family sebelum mengirim.',
      'Close all existing Google Payments profiles and leave any Google Family group before submitting.'
    ),
    l(
      lang,
      'Disarankan memakai akun Gmail lama yang stabil. Akun baru lebih rentan terkena pemeriksaan keamanan Google.',
      'Older, established Gmail accounts are strongly recommended — new accounts are more likely to be flagged by risk control.'
    ),
    l(
      lang,
      'Kata sandi yang mengandung karakter "|" tidak didukung oleh sistem V3. Ubah sandi terlebih dahulu jika ada karakter "|".',
      'Passwords containing the "|" character are not supported. Change the password before submitting.'
    ),
    l(
      lang,
      'Satu akun biasanya diproses sekitar 5 menit. Kuota untuk tugas gagal, dibatalkan, atau timeout dikembalikan secara otomatis.',
      'A single account usually takes about 5 minutes. Quota for failed, cancelled, or timed-out tasks is refunded automatically.'
    ),
  ];

  const resources = [
    {
      title: l(lang, '1. Google Security (Matikan Passkey)', '1. Google Security (Disable Passkey)'),
      host: 'myaccount.google.com/security',
      href: 'https://myaccount.google.com/security',
    },
    {
      title: l(lang, '2. Atur Authenticator (2FA)', '2. Setup Authenticator (2FA)'),
      host: 'myaccount.google.com/two-step-verification/authenticator',
      href: 'https://myaccount.google.com/two-step-verification/authenticator',
    },
    {
      title: l(lang, '3. Google Payments (Tutup Profil)', '3. Google Payments (Close Profile)'),
      host: 'pay.google.com/payments/home#settings',
      href: 'https://pay.google.com/payments/home#settings',
    },
    {
      title: l(lang, '4. Google Family (Keluar Grup)', '4. Google Family (Leave Group)'),
      host: 'myaccount.google.com/family/details',
      href: 'https://myaccount.google.com/family/details',
    },
  ];

  const capacityEntries = Object.entries(status?.capacity || {});

  return (
    <div className="stack">
      {/* Live Service Status & Capacity */}
      <section className="card stack">
        <div className="chead" style={{ marginBottom: 0 }}>
          <div>
            <h2>
              <Server size={18} />
              {l(lang, 'Status Layanan & Kapasitas V3', 'V3 Service Status & Capacity')}
            </h2>
            <p>
              {l(
                lang,
                'Status real-time dari server Gemini Subscribe V3.',
                'Real-time availability from the Gemini Subscribe V3 service.'
              )}
            </p>
          </div>
          <button type="button" className="btn btn--sm" onClick={onRefreshStatus} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {l(lang, 'Segarkan', 'Refresh')}
          </button>
        </div>

        <div className="g4">
          <div className={`kpi ${status?.accept_new_tasks ? 'kpi--moss' : 'kpi--clay'}`}>
            <div className="kpi__top">
              <span className="kpi__label">{l(lang, 'Status Layanan', 'Service')}</span>
              <span className="kpi__ico">
                <CheckCircle2 size={15} />
              </span>
            </div>
            <div className="kpi__value" style={{ fontSize: 'var(--fs-xl)' }}>
              {status
                ? status.accept_new_tasks
                  ? l(lang, 'Aktif', 'Accepting')
                  : l(lang, 'Dijeda', 'Paused')
                : '—'}
            </div>
            <div className="kpi__sub mono">{status?.service_status || '—'}</div>
          </div>

          <div className="kpi kpi--sand">
            <div className="kpi__top">
              <span className="kpi__label">{l(lang, 'Antrean Global', 'Global Queued')}</span>
              <span className="kpi__ico">
                <Layers size={15} />
              </span>
            </div>
            <div className="kpi__value">{status ? status.global_queued.toLocaleString() : '—'}</div>
            <div className="kpi__sub">queued</div>
          </div>

          <div className="kpi kpi--sky">
            <div className="kpi__top">
              <span className="kpi__label">{l(lang, 'Diproses Global', 'Global Processing')}</span>
              <span className="kpi__ico">
                <Activity size={15} />
              </span>
            </div>
            <div className="kpi__value">{status ? status.global_processing.toLocaleString() : '—'}</div>
            <div className="kpi__sub">processing</div>
          </div>

          <div className="kpi kpi--peach">
            <div className="kpi__top">
              <span className="kpi__label">{l(lang, 'Worker / Node', 'Workers / Nodes')}</span>
              <span className="kpi__ico">
                <Cpu size={15} />
              </span>
            </div>
            <div className="kpi__value">
              {status ? `${status.workerCount} / ${status.online_servers}` : '—'}
            </div>
            <div className="kpi__sub">
              2FA: {status?.twofa_types?.join(', ') || 'totp'}
            </div>
          </div>
        </div>

        {capacityEntries.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 700, color: 'var(--muted)' }}>
              {l(lang, 'Kapasitas Paket:', 'Plan Capacity:')}
            </span>
            {capacityEntries.map(([keyType, available]) => (
              <span key={keyType} className={available ? 'pill pill--good' : 'pill pill--warn'}>
                {formatKeyTypeLabel(keyType)}: {available ? 'Ready' : 'Queued Only'}
              </span>
            ))}
          </div>
        )}

        {status?.announcement && (
          <div className="banner banner--info">
            <span>{status.announcement}</span>
          </div>
        )}
      </section>

      {/* Account Prep Tips & Quick Links */}
      <section className="card stack">
        <div className="chead" style={{ marginBottom: 0 }}>
          <div>
            <h2>
              <BookOpen size={18} />
              {l(lang, 'Panduan & Persiapan Akun V3', 'V3 Account Preparation & Guide')}
            </h2>
            <p>
              {l(
                lang,
                'Ikuti persyaratan di bawah agar tingkat keberhasilan aktivasi maksimal.',
                'Follow every guideline below before submitting Google accounts.'
              )}
            </p>
          </div>
        </div>

        <div className="banner banner--warn">
          <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="banner__body">
            <strong>
              {l(
                lang,
                'Wajib aktifkan Authenticator 2FA & matikan Passkey sebelum redeem.',
                '2FA Authenticator ON & Passkeys OFF are required before submitting.'
              )}
            </strong>
          </div>
        </div>

        <ol className="guide-list">
          {tips.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ol>

        <nav className="resource-grid" style={{ marginBottom: 0 }} aria-label="Google account links">
          {resources.map((item) => (
            <a
              key={item.href}
              className="resource-link"
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              <strong style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span>{item.title}</span>
                <ExternalLink size={13} />
              </strong>
              <span>{item.host}</span>
            </a>
          ))}
        </nav>

        <div className="banner banner--bad">
          <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            {l(
              lang,
              'Kuota hanya dikembalikan otomatis untuk kegagalan sistem/pembatalan/timeout — pastikan akun sesuai syarat di atas.',
              'Quota refunds apply automatically on failed/cancelled/timeout tasks — ensure accounts meet all requirements.'
            )}
          </span>
        </div>
      </section>
    </div>
  );
}
