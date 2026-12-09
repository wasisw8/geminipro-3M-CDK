import { useState } from 'react';
import { BookOpen, ExternalLink, PlayCircle } from 'lucide-react';
import type { LangCode } from '../../i18n/translations';

interface V2GuideViewProps {
  lang: LangCode;
  focusPayments?: boolean;
}

function l(lang: LangCode, ar: string, en: string, zh: string, id: string): string {
  if (lang === 'ar') return ar;
  if (lang === 'zh') return zh;
  if (lang === 'id') return id;
  return en;
}

export function V2GuideView({ lang, focusPayments = false }: V2GuideViewProps) {
  const [tab, setTab] = useState<'subscription' | 'upgrade'>('subscription');

  const videos = [
    {
      id: 'guide-1',
      title: l(lang, 'الفيديو الأول من الدليل', 'Guide video 1', '使用指南视频 1', 'Video Panduan 1'),
      url: 'https://get-gemini.lemonycoconut.chatgpt.site/videos/guide-1.mp4',
    },
    {
      id: 'guide-2',
      title: l(
        lang,
        'كيفية إغلاق ملف الدفعات',
        'How to close a payments profile',
        '如何关闭付款资料',
        'Cara menutup profil pembayaran'
      ),
      url: 'https://get-gemini.lemonycoconut.chatgpt.site/videos/guide-2.mp4',
    },
  ];

  const steps = [
    {
      title: l(
        lang,
        'تسجيل الدخول والتحقق بخطوتين',
        'Google sign-in and 2-Step Verification',
        'Google 登录与两步验证',
        'Login Google & Verifikasi 2 Langkah'
      ),
      body: l(
        lang,
        'سجّل الدخول في Google One أو Gemini وأكمل أي طلب تحقق لدى Google مباشرة.',
        'Sign in inside Google One or Gemini. Complete any verification prompt directly with Google.',
        '在 Google One 或 Gemini 中登录，并直接在 Google 完成验证。',
        'Login di Google One atau Gemini dan selesaikan verifikasi langsung di Google.'
      ),
    },
    {
      title: l(
        lang,
        'استخدام رمز الاسترداد',
        'Using a backup code',
        '使用备用码',
        'Menggunakan kode cadangan'
      ),
      body: l(
        lang,
        'استخدم رمز الاسترداد في شاشة تسجيل الدخول لدى Google إذا ظهر هذا الخيار، واحتفظ بالرموز الأخرى لنفسك.',
        'Use a backup code on Google’s sign-in screen if Google offers that option. Keep the remaining codes private.',
        '如登录时出现备用码选项可使用备用码，其余备用码请妥善保密。',
        'Gunakan kode cadangan di layar login Google jika opsi tersebut muncul, dan jaga kerahasiaannya.'
      ),
    },
    {
      title: l(lang, 'الدفع والتجديد', 'Payment and renewal', '付款与续订', 'Pembayaran & perpanjangan'),
      body: l(
        lang,
        'إذا طلب Google وسيلة دفع فأدخلها لديه، ثم راجع تاريخ التجديد في صفحة الاشتراكات.',
        'If Google requests a payment method, enter it on Google. Check the renewal date in your subscriptions. Close existing Google Payments profiles before redeeming.',
        '如果 Google 要求提供付款方式，请在 Google 中填写，并在订阅页面查看续订日期。兑换前请先关闭旧的付款资料。',
        'Tutup profil pembayaran Google Payments sebelum mengirim permintaan. Jika Google meminta metode pembayaran, periksa di halaman langganan.'
      ),
    },
    {
      title: l(
        lang,
        'الأخطاء الشائعة وحلولها',
        'Common errors and fixes',
        '常见错误与解决方案',
        'Error umum & solusinya'
      ),
      body: l(
        lang,
        'إذا لم يظهر العرض، تحقق من أهلية الحساب والجهاز وجرّب تطبيق Gemini أو Google One. لطلبات PX3، تحقّق من مفتاح PX3 وراجع النتيجة في السجل.',
        'If the offer is missing, confirm the device and account are eligible. For PX3 orders, verify the PX3 key and review the result in Task History.',
        '若未出现优惠，请确认账号及设备符合条件，并在历史记录中查看 PX3 任务结果。',
        'Jika promo tidak muncul, pastikan akun memenuhi syarat. Untuk order PX3, verifikasi key PX3 dan cek hasilnya di Riwayat Tugas.'
      ),
    },
  ];

  const commonErrors = [
    [
      l(lang, 'العرض لا يظهر', 'Offer does not appear', '优惠未显示', 'Promo tidak muncul'),
      l(
        lang,
        'راجع الطراز والبلد والموعد في الشروط. افتح Google One أو Gemini وتأكد من الحساب المستخدم.',
        'Check the model, country and deadline in the offer terms. Open Google One or Gemini and check the signed-in account.',
        '检查设备型号、地区和截止时间，并确认登录的账号。',
        'Periksa negara, batas waktu, dan akun Google yang sedang login.'
      ),
    ],
    [
      l(lang, 'الحساب غير مؤهل', 'Account is not eligible', '账号不符合条件', 'Akun tidak memenuhi syarat'),
      l(
        lang,
        'راجع شرط العمر والتفعيلات السابقة والاشتراكات القائمة.',
        'Check the offer’s age requirements, previous redemptions and existing plans.',
        '检查年龄要求、历史兑换记录以及现有订阅。',
        'Periksa syarat usia, riwayat klaim sebelumnya, dan langganan aktif.'
      ),
    ],
    [
      l(
        lang,
        'فشل تسجيل الدخول أو التحقق',
        'Sign-in or verification failed',
        '登录或验证失败',
        'Login atau verifikasi gagal'
      ),
      l(
        lang,
        'أكمل طلب الأمان في إعدادات حساب Google.',
        'Open Google Account settings and complete the security prompt there.',
        '打开 Google 账号设置并完成安全验证提示。',
        'Buka pengaturan Akun Google dan selesaikan prompt keamanan.'
      ),
    ],
    [
      l(lang, 'تعذّر قبول وسيلة الدفع', 'Payment declined', '付款被拒', 'Pembayaran ditolak'),
      l(
        lang,
        'راجع وسيلة الدفع وبلد الفوترة في Google Payments، ثم أغلق ملف الدفعات القديم.',
        'Review your payment method and billing country in Google Payments and close old profiles.',
        '检查 Google Payments 付款方式与账单国家，并关闭旧付款资料。',
        'Periksa profil penagihan di Google Payments dan tutup profil pembayaran lama.'
      ),
    ],
    [
      l(lang, 'الكود مرفوض أو مستبدل', 'Key rejected or replaced', '密钥无效或已替换', 'Key ditolak atau diganti'),
      l(
        lang,
        'راجع بادئة PX3 والمجموعات الثلاث. إذا استبدلت الكود، استخدم البديل للوصول إلى السجل.',
        'Check the PX3 prefix and the three groups. If you replaced your key, use the new one to see the same order history.',
        '检查 PX3 前缀及三组字符。若已替换，请使用新密钥查看记录。',
        'Periksa awalan PX3 dan 3 kelompok karakter. Jika sudah diganti, gunakan key baru.'
      ),
    ],
    [
      l(
        lang,
        'الطلب لا يزال قيد المعالجة',
        'Request still processing',
        '任务仍在处理中',
        'Permintaan masih diproses'
      ),
      l(
        lang,
        'تابع الطلب نفسه في الطابور المباشر؛ حركة الشريط تعني أن الطلب ما زال نشطًا.',
        'Keep the same order and check the live queue. The moving indicator means the request is still active.',
        '在实时队列中跟踪该任务，进度条动画代表仍在处理中。',
        'Pantau di Antrean Langsung; indikator bergerak menandakan tugas masih aktif.'
      ),
    ],
    [
      l(lang, 'فشل الطلب', 'Request failed', '请求失败', 'Permintaan gagal'),
      l(
        lang,
        'افتح السجل واقرأ سبب الفشل. تحقق من الحصة المتبقية قبل إرسال طلب آخر.',
        'Open Task History and read the result message. Check remaining quota before attempting another request.',
        '在历史记录中查看失败原因，确认剩余次数后再试。',
        'Buka Riwayat Tugas dan baca pesan kegagalan sebelum mencoba lagi.'
      ),
    ],
    [
      l(
        lang,
        'نجح التفعيل لكن المزايا لا تظهر',
        'Activation succeeded but benefits are missing',
        '激活成功但权益未显示',
        'Aktivasi berhasil tetapi manfaat belum muncul'
      ),
      l(
        lang,
        'راجع الاشتراك بالحساب نفسه في Google One أو Google Play، ثم اختر ذلك الحساب داخل Gemini.',
        'Check the subscription under the same Google account in Google One or Google Play. Switch to that account in Gemini.',
        '在 Google One 或 Google Play 检查同一账号的订阅，并在 Gemini 中切换该账号。',
        'Periksa langganan pada akun Google yang sama di Google One atau Google Play, lalu pilih akun tersebut di Gemini.'
      ),
    ],
  ];

  return (
    <div className="stack">
      <section className="card">
        <div className="chead">
          <div>
            <h2>
              <BookOpen size={18} />
              {l(lang, 'دليل اشتراك شاومي', 'Xiaomi Subscription Guide', '小米订阅指南', 'Panduan Langganan Xiaomi')}
            </h2>
            <p>Google AI Pro · 3 Months · Xiaomi (PX3)</p>
          </div>
          <div className="seg" role="tablist">
            <button
              type="button"
              role="tab"
              aria-pressed={tab === 'subscription'}
              onClick={() => setTab('subscription')}
            >
              {l(lang, 'الاشتراك', 'Subscription', '订阅流程', 'Langganan')}
            </button>
            <button
              type="button"
              role="tab"
              aria-pressed={tab === 'upgrade'}
              onClick={() => setTab('upgrade')}
            >
              {l(lang, 'رابط الترقية', 'Upgrade link', '升级链接', 'Link Upgrade')}
            </button>
          </div>
        </div>

        {tab === 'upgrade' ? (
          <div className="banner banner--info">
            <div className="banner__body">
              <strong>
                {l(
                  lang,
                  'افتح العرض من Google One أو Gemini على جهازك المؤهل.',
                  'Open the offer from Google One or Gemini on your eligible device.',
                  '在符合条件的设备上通过 Google One 或 Gemini 打开优惠。',
                  'Buka penawaran dari Google One atau Gemini pada perangkat yang memenuhi syarat.'
                )}
              </strong>
            </div>
            <div className="banner__actions">
              <a
                className="btn btn--primary btn--sm"
                href="https://one.google.com/offer/terms-and-conditions/xiaomi_3month_aip_trial"
                target="_blank"
                rel="noopener noreferrer"
              >
                {l(lang, 'شروط العرض الرسمية', 'Official offer terms', '官方活动条款', 'Syarat Promo Resmi')}
                <ExternalLink size={13} />
              </a>
            </div>
          </div>
        ) : (
          <div className="stack">
            {/* Guide Videos */}
            <div className="g2">
              {videos.map((v) => (
                <div key={v.id} className="card card--subtle" style={{ padding: 14 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontWeight: 700,
                      marginBottom: 10,
                      fontSize: 'var(--fs-sm)',
                    }}
                  >
                    <PlayCircle size={16} />
                    <span>{v.title}</span>
                  </div>
                  <video
                    className="video-player"
                    src={v.url}
                    controls
                    playsInline
                    preload="metadata"
                  />
                </div>
              ))}
            </div>

            {/* Collapsible Steps */}
            <div className="stack" style={{ gap: 10 }}>
              {steps.map((step, idx) => (
                <details
                  key={step.title}
                  className="v2-details"
                  open={focusPayments ? idx === 2 : idx === 0}
                >
                  <summary>
                    <span className="pill pill--accent pill--plain mono">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span>{step.title}</span>
                  </summary>
                  <div className="v2-details__body">
                    <p style={{ margin: '0 0 12px', color: 'var(--ink-2)' }}>{step.body}</p>

                    {idx === 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <img
                          src="https://1free.qzz.io/img/twosv_enable.png"
                          alt="Google 2-Step Verification settings"
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          style={{ width: '100%', maxWidth: 520, borderRadius: 12 }}
                        />
                        <div>
                          <a
                            className="btn btn--sm"
                            href="https://myaccount.google.com/signinoptions/twosv"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {l(
                              lang,
                              'افتح إعدادات التحقق بخطوتين لدى Google',
                              'Open Google 2-Step Verification settings',
                              '打开 Google 两步验证设置',
                              'Buka Pengaturan Verifikasi 2 Langkah Google'
                            )}
                            <ExternalLink size={13} />
                          </a>
                        </div>
                      </div>
                    )}

                    {idx === 1 && (
                      <div className="g2">
                        {[
                          ['twosv_skip_phone.png', 'Optional phone prompt'],
                          ['backup_guide_1.png', 'Backup-code settings'],
                          ['backup_guide_2.png', 'Example backup-code list'],
                        ].map(([file, alt]) => (
                          <img
                            key={file}
                            src={`https://1free.qzz.io/img/${file}`}
                            alt={alt}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            style={{ width: '100%', borderRadius: 12 }}
                          />
                        ))}
                      </div>
                    )}

                    {idx === 3 && (
                      <div className="stack" style={{ gap: 8 }}>
                        {commonErrors.map(([title, desc]) => (
                          <div key={title} className="task-item">
                            <strong style={{ color: 'var(--bad)', fontSize: 'var(--fs-sm)' }}>
                              {title}
                            </strong>
                            <span style={{ fontSize: 'var(--fs-sm)', color: 'var(--ink-2)' }}>
                              {desc}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
