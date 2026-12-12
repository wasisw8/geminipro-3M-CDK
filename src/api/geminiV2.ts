import type { LangCode } from '../i18n/translations';

export const PX3_KEY_REGEX = /^PX3(?:-[A-Z0-9]{4}){3}$/;

export const DEMO_KEYS: Record<string, 'succeeded' | 'failed'> = {
  'PX3-DEMO-PASS-0001': 'succeeded',
  'PX3-DEMO-FAIL-0002': 'failed',
};

export type V2TaskStatus = 'queued' | 'processing' | 'submitting' | 'succeeded' | 'failed';

export interface V2StatusResponse {
  accepting: boolean;
  queued: number;
  processing: number;
  countsAvailable: boolean;
  workerReady: boolean;
  supplierReachable: boolean;
  lastSyncAt?: string;
}

export interface V2KeyResponse {
  quota: number;
  label: string;
  used?: boolean;
}

export interface V2Task {
  id: string;
  email: string;
  status: V2TaskStatus;
  stage?: string;
  progress?: number;
  queuePosition?: number | null;
  steps?: unknown[];
  note?: string | null;
  createdAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface V2TasksResponse {
  quota: number;
  tasks: V2Task[];
  syncWarning?: boolean;
  counts?: {
    queued: number;
    processing: number;
  };
}

export interface V2SubmitEntry {
  email: string;
  password: string;
  twofa: string;
  recovery?: string;
}

export interface V2SubmitResponse {
  ids?: string[];
  accepted?: number;
  acknowledged?: boolean;
  pending?: boolean;
  refunded?: boolean;
  code?: string;
  error?: string;
}

export interface V2SingleReplaceResponse {
  key: string;
}

export interface V2CancelResponse {
  cancelled?: boolean;
  quota?: number;
  code?: string;
  error?: string;
}

export interface V2BatchReplaceItem {
  status: 'invalid' | 'already_replaced' | 'conflict' | 'replaced';
  key?: string;
  quota?: number;
}

export interface V2BatchReplaceResponse {
  results: V2BatchReplaceItem[];
}

export class V2ApiError extends Error {
  httpStatus: number;
  code: string;

  constructor(message: string, httpStatus: number, code = '') {
    super(message);
    this.name = 'V2ApiError';
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

type V2ApiPath = '/status' | '/key' | '/tasks' | '/key/replace' | '/key/batch-replace';
type TransportMode = 'rewrite' | 'php' | 'custom';
let cachedMode: TransportMode | null = null;

function buildUrl(path: V2ApiPath, mode: TransportMode, query = ''): string {
  const custom = (import.meta.env.VITE_V2_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (mode === 'custom' && custom) {
    return `${custom}${path}${query}`;
  }
  if (mode === 'php') {
    const cleanQuery = query.startsWith('?') ? `&${query.slice(1)}` : query;
    return `./api-v2.php?path=${encodeURIComponent(path)}${cleanQuery}`;
  }
  return `./api-v2${path}${query}`;
}

async function fetchWithMode(
  path: V2ApiPath,
  mode: TransportMode,
  init: RequestInit,
  query = ''
): Promise<{ response: Response; data: Record<string, unknown> }> {
  const response = await fetch(buildUrl(path, mode, query), {
    ...init,
    cache: 'no-store',
    signal: init.signal ?? AbortSignal.timeout(30000),
  });

  const text = await response.text();
  const trimmed = text.trim();

  if (trimmed.startsWith('<?php')) {
    throw new V2ApiError(
      'Server hosting tidak mengeksekusi PHP (api-v2.php dikembalikan sebagai teks). Gunakan hosting PHP atau platform proxy seperti Cloudflare Pages / Vercel / Netlify.',
      response.status,
      'non_json_proxy'
    );
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { response, data: parsed as Record<string, unknown> };
    }
  } catch {
    // handled below
  }

  const isHtml = /^<(?:!doctype|html)/i.test(trimmed);
  const hint =
    mode === 'php'
      ? `PHP proxy (api-v2.php) mengembalikan HTTP ${response.status} non-JSON.`
      : isHtml
      ? `Proxy /api-v2 belum aktif di server ini (HTTP ${response.status} HTML).`
      : `Proxy (${mode}) mengembalikan respons non-JSON (HTTP ${response.status}).`;

  throw new V2ApiError(hint, response.status, 'non_json_proxy');
}

function throwApiError(response: Response, data: Record<string, unknown>): never {
  throw new V2ApiError(
    String(data.error || data.message || `Request failed (HTTP ${response.status})`),
    response.status,
    String(data.code || '')
  );
}

async function requestV2<T>(
  path: V2ApiPath,
  init: RequestInit = {},
  query = ''
): Promise<T> {
  const custom = (import.meta.env.VITE_V2_API_BASE_URL || '').trim();
  if (custom) {
    const { response, data } = await fetchWithMode(path, 'custom', init, query);
    if (!response.ok) throwApiError(response, data);
    return data as T;
  }

  if (import.meta.env.DEV) {
    const { response, data } = await fetchWithMode(path, 'rewrite', init, query);
    if (!response.ok) throwApiError(response, data);
    return data as T;
  }

  const order: TransportMode[] =
    cachedMode === 'php' ? ['php', 'rewrite'] : ['rewrite', 'php'];

  let lastProxyErr: V2ApiError | null = null;
  for (const mode of order) {
    try {
      const { response, data } = await fetchWithMode(path, mode, init, query);
      cachedMode = mode;
      if (!response.ok) throwApiError(response, data);
      return data as T;
    } catch (err) {
      if (err instanceof V2ApiError && err.code === 'non_json_proxy') {
        lastProxyErr = err;
        cachedMode = null;
        continue;
      }
      throw err;
    }
  }

  throw (
    lastProxyErr ??
    new V2ApiError('Proxy V2 tidak tersedia di server ini.', 502, 'non_json_proxy')
  );
}

export async function getV2Status(): Promise<V2StatusResponse> {
  return requestV2<V2StatusResponse>('/status', {
    method: 'GET',
    signal: AbortSignal.timeout(10000),
  });
}

export async function verifyV2Key(accessKey: string): Promise<V2KeyResponse> {
  return requestV2<V2KeyResponse>('/key', {
    method: 'GET',
    headers: { 'X-Access-Key': accessKey.trim().toUpperCase() },
  });
}

export async function getV2Tasks(accessKey: string, view?: 'stored'): Promise<V2TasksResponse> {
  return requestV2<V2TasksResponse>(
    '/tasks',
    {
      method: 'GET',
      headers: { 'X-Access-Key': accessKey.trim().toUpperCase() },
    },
    view === 'stored' ? '?view=stored' : ''
  );
}

export async function submitV2Tasks(
  accessKey: string,
  entries: V2SubmitEntry[],
  consent: boolean,
  idempotencyKey: string
): Promise<V2SubmitResponse> {
  return requestV2<V2SubmitResponse>('/tasks', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Access-Key': accessKey.trim().toUpperCase(),
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ entries, consent }),
  });
}

export async function cancelV2Task(accessKey: string, taskId: string): Promise<V2CancelResponse> {
  return requestV2<V2CancelResponse>('/tasks', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Access-Key': accessKey.trim().toUpperCase(),
    },
    body: JSON.stringify({ action: 'cancel', taskId }),
  });
}

export async function replaceSingleV2Key(
  accessKey: string,
  password: string
): Promise<V2SingleReplaceResponse> {
  return requestV2<V2SingleReplaceResponse>('/key/replace', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Access-Key': accessKey.trim().toUpperCase(),
      'X-Replacement-Password': password,
    },
    body: JSON.stringify({}),
  });
}

export async function batchReplaceV2Keys(
  password: string,
  keys: string[],
  nonce: string
): Promise<V2BatchReplaceResponse> {
  return requestV2<V2BatchReplaceResponse>('/key/batch-replace', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Replacement-Password': password,
    },
    body: JSON.stringify({ keys, nonce }),
  });
}

export function validateV2Twofa(raw: string): { ok: true; normalized: string } | { ok: false } {
  const clean = raw.replace(/\s+/g, '').toUpperCase();
  if (/^\d{6}$/.test(clean) || !/^[A-Z2-7]{16,64}$/.test(clean)) {
    return { ok: false };
  }
  return { ok: true, normalized: clean };
}

export function localizeV2ApiError(err: V2ApiError, lang: LangCode): string {
  const code = err.code;
  if (code === 'key_replaced') {
    return pickLang(
      lang,
      'تم استبدال هذا المفتاح. يرجى استخدام المفتاح الجديد.',
      'This key has been replaced. Please use the new key.',
      '此访问密钥已被替换。请使用新密钥。',
      'Key ini sudah diganti. Gunakan key baru.'
    );
  }
  if (code === 'account_active') {
    return pickLang(
      lang,
      'هذا الحساب لديه طلب نشط حاليًا.',
      'This account already has an active task.',
      '此账号已有活跃任务。',
      'Akun Google ini sudah memiliki tugas aktif yang sedang diproses.'
    );
  }
  if (code === 'reservation_unavailable') {
    return pickLang(
      lang,
      'الحصة غير متوفرة أو تم استهلاكها.',
      'Quota reservation unavailable.',
      '额度不足或已被占用。',
      'Kuota tidak mencukupi atau sedang digunakan.'
    );
  }
  if (err.httpStatus === 403) {
    return pickLang(
      lang,
      'العملية تتطلب الإرسال من الموقع الرسمي (Same-Origin).',
      'This operation requires same-origin access on the official V2 portal.',
      '此操作需要在官方页面同源访问。',
      'Operasi ini ditolak karena pembatasan same-origin / otorisasi dari server V2.'
    );
  }
  if (
    code === 'submission_storage_unavailable' ||
    code === 'submission_temporarily_unavailable' ||
    code === 'key_lookup_unavailable' ||
    code === 'queue_summary_unavailable' ||
    err.httpStatus === 502 ||
    err.httpStatus === 503
  ) {
    return pickLang(
      lang,
      'تعذّر إكمال الطلب مؤقتًا؛ حدّث السجل قبل إعادة المحاولة.',
      'Temporary service/storage disruption. Refresh history before retrying.',
      '服务或存储暂时不可用，请先刷新记录后再试。',
      'Gangguan sementara pada layanan/penyimpanan V2. Periksa riwayat sebelum mencoba lagi.'
    );
  }
  return err.message;
}

function pickLang(
  lang: LangCode,
  ar: string,
  en: string,
  zh: string,
  id?: string
): string {
  if (lang === 'ar') return ar;
  if (lang === 'zh') return zh;
  if (lang === 'id' && id) return id;
  return en;
}

export function formatV2Note(note: string | null | undefined, lang: LangCode): string {
  if (!note) return '';

  if (note.startsWith('Task Cancelled · activation_incomplete')) {
    return pickLang(
      lang,
      'تعذّر إكمال التفعيل. أُعيدت حصتك.',
      'Activation could not be completed. Your quota has been restored.',
      '未能完成激活。您的次数已退回。',
      'Aktivasi tidak dapat diselesaikan. Kuota Anda telah dikembalikan.'
    );
  }

  if (note.startsWith('provider_error:')) {
    try {
      const parsed = JSON.parse(note.slice(15)) as {
        reason?: string;
        message?: string;
        refunded?: boolean;
      };
      const map: Record<string, [string, string, string, string]> = {
        google_login_error: [
          'أعاد Google خطأ أثناء تسجيل الدخول: حدث خطأ، حاول مجددًا لاحقًا.',
          'Google returned a sign-in error: something went wrong. Try again later.',
          parsed.message || 'Google 登录错误',
          'Google mengembalikan error login. Coba lagi nanti.',
        ],
        cancelled: [
          'أُلغي الطلب',
          'Task Cancelled',
          parsed.message || '任务已取消',
          'Tugas Dibatalkan',
        ],
        account_ineligible: [
          'تعذّر إكمال الاشتراك لهذا الحساب. جرّب حسابًا آخر؛ العرض غير متاح لهذا الحساب.',
          'The subscription could not be completed for this account. Try another email address; the offer is unavailable for this account.',
          parsed.message || '账号不符合条件',
          'Langganan tidak dapat diselesaikan untuk akun ini. Coba email lain; promo tidak tersedia.',
        ],
        subscription_submit_failed: [
          'فشل إرسال طلب الاشتراك. يُرجى إعادة المحاولة.',
          'Subscription submission failed. Please retry.',
          parsed.message || '订阅提交失败',
          'Pengiriman langganan gagal. Silakan coba lagi.',
        ],
        payment_failed: [
          'فشلت إضافة وسيلة الدفع. أغلق ملف الدفعات كما هو موضح في الدليل، ثم أعد المحاولة.',
          'Adding the payment method failed. Close the payments profile as shown in the guide, then retry.',
          parsed.message || '付款设置失败',
          'Gagal menambahkan metode pembayaran. Tutup profil pembayaran sesuai panduan, lalu coba lagi.',
        ],
        password_failed: [
          'تعذّر تسجيل الدخول بسبب كلمة المرور. تحقق منها ثم أعد المحاولة.',
          'Sign-in failed because of the password. Check it and retry.',
          parsed.message || '密码错误',
          'Login gagal karena kata sandi salah. Periksa dan coba lagi.',
        ],
      };
      const entry = parsed.reason ? map[parsed.reason] : undefined;
      const base =
        (entry ? pickLang(lang, entry[0], entry[1], entry[2], entry[3]) : parsed.message) ||
        pickLang(
          lang,
          'لم تُرجع الخدمة تفاصيل سبب الفشل.',
          'The service did not provide failure details.',
          '服务未提供失败详情。',
          'Layanan tidak memberikan detail kegagalan.'
        );
      const refundSuffix = parsed.refunded
        ? pickLang(lang, ' أُعيدت الحصة.', ' Quota restored.', ' 次数已退回。', ' Kuota dikembalikan.')
        : '';
      return base + refundSuffix;
    } catch {
      return pickLang(
        lang,
        'تعذر قراءة تفاصيل الخطأ.',
        'Could not read failure details.',
        '无法读取错误详情。',
        'Tidak dapat membaca detail kegagalan.'
      );
    }
  }

  if (note.startsWith('submission:')) {
    const code = note.slice(11);
    const map: Record<string, [string, string, string, string]> = {
      account_busy: [
        'العرض غير متاح لهذا الحساب حاليًا لوجود طلب سابق قيد المعالجة. جرّب حسابًا آخر، أو انتظر اكتمال الطلب السابق.',
        'The offer is currently unavailable for this account because it already has a request in progress. Try another account, or wait for the previous request to finish.',
        '此账号已有任务正在处理中，暂时无法使用此优惠。请尝试其他账号，或等待之前的任务完成。',
        'Promo sedang tidak tersedia untuk akun ini karena masih ada permintaan yang diproses. Coba akun lain atau tunggu selesai.',
      ],
      account_invalid: [
        'رُفضت بيانات الحساب؛ تحقق منها ثم أعد المحاولة.',
        'Account details were rejected. Check them before retrying.',
        '账号信息被拒绝，请检查后重试。',
        'Detail akun ditolak. Periksa kembali sebelum mencoba lagi.',
      ],
      twofa_invalid: [
        'مفتاح المصادقة غير مقبول؛ أدخل المفتاح السري الصحيح.',
        'Authenticator secret was rejected. Enter the correct secret key.',
        '验证器密钥被拒绝，请输入正确密钥。',
        'Secret Authenticator ditolak. Masukkan kunci rahasia yang benar.',
      ],
      quota_unavailable: [
        'لا توجد حصة تفعيل متاحة لهذا المفتاح.',
        'No activation quota is available for this key.',
        '此密钥没有可用的激活次数。',
        'Tidak ada kuota aktivasi tersisa pada key ini.',
      ],
      service_paused: [
        'الإرسال متوقف مؤقتًا؛ حاول لاحقًا.',
        'Submissions are temporarily paused. Try again later.',
        '提交暂时暂停，请稍后重试。',
        'Pengiriman dijeda sementara. Coba lagi nanti.',
      ],
      service_busy: [
        'الخدمة مزدحمة؛ انتظر قليلًا ثم أعد المحاولة.',
        'The service is busy. Wait briefly before retrying.',
        '服务繁忙，请稍后重试。',
        'Layanan sedang sibuk. Tunggu sebentar lalu coba lagi.',
      ],
      request_invalid: [
        'رفضت خدمة التفعيل صيغة الإرسال قبل بدء المعالجة.',
        'The activation service rejected the request format before processing.',
        '请求被拒绝，请检查信息后重试。',
        'Layanan aktivasi menolak format permintaan sebelum diproses.',
      ],
    };
    const chosen = map[code] || map.request_invalid;
    return (
      pickLang(lang, chosen[0], chosen[1], chosen[2], chosen[3]) +
      pickLang(lang, ' أُعيدت الحصة.', ' Quota restored.', ' 次数已退回。', ' Kuota dikembalikan.')
    );
  }

  let msg: string;
  if (note.startsWith('google_login_error')) {
    msg = pickLang(
      lang,
      'أعاد Google خطأ أثناء تسجيل الدخول: حدث خطأ، حاول مجددًا لاحقًا.',
      'Google returned a sign-in error: something went wrong. Try again later.',
      'Google 登录时出错，请稍后重试。',
      'Google mengembalikan error login. Coba lagi nanti.'
    );
  } else if (/Task Cancelled|Request not received/i.test(note)) {
    msg = pickLang(lang, 'أُلغي الطلب', 'Task Cancelled', '任务已取消', 'Tugas Dibatalkan');
  } else if (/Confirming|Submitting|تأكيد الإرسال/i.test(note)) {
    return pickLang(
      lang,
      'جارٍ تأكيد استلام الطلب؛ لا تكرر الإرسال.',
      'Confirming receipt. Please do not resubmit.',
      '正在确认接收，请勿重复提交。',
      'Mengonfirmasi penerimaan. Jangan kirim ulang.'
    );
  } else if (/payment|دفع/i.test(note)) {
    msg = pickLang(
      lang,
      'تعذر إعداد الدفع؛ راجع دليل الدفعات.',
      'Payment setup failed. Check the payments guide.',
      '付款设置失败，请查看付款指南。',
      'Pengaturan pembayaran gagal. Periksa panduan pembayaran.'
    );
  } else if (/sign-in|تسجيل الدخول/i.test(note)) {
    msg = pickLang(
      lang,
      'تعذر تسجيل الدخول؛ تحقق من بيانات الحساب.',
      'Sign-in failed. Check your account details.',
      '登录失败，请检查账号信息。',
      'Gagal login. Periksa detail akun Anda.'
    );
  } else {
    msg = pickLang(
      lang,
      'تعذر التفعيل؛ راجع إعدادات الحساب قبل المحاولة.',
      'Activation failed. Review your account settings before retrying.',
      '激活失败，请检查账号设置后重试。',
      'Aktivasi gagal. Periksa pengaturan akun sebelum mencoba lagi.'
    );
  }

  if (/refunded|restored|أُعيدت الحصة/i.test(note)) {
    msg += pickLang(lang, ' أُعيدت الحصة.', ' Quota restored.', ' 次数已退回。', ' Kuota dikembalikan.');
  }
  return msg;
}

export function formatElapsed(createdAt: string, nowMs: number): string {
  const secs = Math.max(0, Math.floor((nowMs - Date.parse(createdAt)) / 1000)) || 0;
  return [Math.floor(secs / 3600), Math.floor(secs / 60) % 60, secs % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function getV2StageLabel(
  stage: string | undefined,
  status: V2TaskStatus,
  queuePosition: number | null | undefined,
  lang: LangCode
): string {
  const pos = typeof queuePosition === 'number' ? queuePosition : null;
  const ahead = pos !== null && pos > 0 ? pos - 1 : null;
  const isProcessing = status === 'processing';

  if (stage !== 'confirming' && !isProcessing) {
    if (ahead !== null) {
      return pickLang(
        lang,
        `طلبك في الطابور · ما زال أمامك ${ahead} طلبًا`,
        `Your request is queued · ${ahead} requests ahead of you`,
        `排队中，前面还有 ${ahead} 个任务`,
        `Permintaan di antrean · ${ahead} tugas di depan Anda`
      );
    }
    if (pos === 0) {
      return pickLang(
        lang,
        'طلبك ينتظر توفر مكان للتنفيذ',
        'Waiting for an activation slot',
        '等待执行设备就绪',
        'Menunggu slot aktivasi tersedia'
      );
    }
  }

  const stageKey = stage || (status === 'queued' ? 'queued' : 'processing');
  const map: Record<string, [string, string, string, string]> = {
    confirming: [
      'جارٍ تأكيد استلام الطلب',
      'Confirming receipt of your request',
      '正在确认任务接收',
      'Mengonfirmasi penerimaan permintaan',
    ],
    queued: ['طلبك في الانتظار', 'Your request is queued', '任务排队中', 'Permintaan dalam antrean'],
    dispatched: [
      'تم توجيه طلبك للتنفيذ',
      'Your request has been dispatched',
      '任务已派发',
      'Permintaan telah dikirim ke perangkat',
    ],
    proxy_setup: [
      'نجهّز اتصال التفعيل',
      'Preparing the activation connection',
      '正在准备连接',
      'Menyiapkan koneksi aktivasi',
    ],
    login: [
      'جارٍ تسجيل الدخول لحسابك',
      'Signing in to your account',
      '正在登录账号',
      'Masuk ke akun Google Anda',
    ],
    verify_2fa: [
      'جارٍ التحقق بخطوتين',
      'Completing two-step verification',
      '正在进行两步验证',
      'Menyelesaikan verifikasi 2 langkah',
    ],
    verification_required: [
      'طلبك يحتاج تحققًا إضافيًا',
      'Additional verification is required',
      '需要额外验证',
      'Diperlukan verifikasi tambahan',
    ],
    post_login: [
      'جارٍ تجهيز حسابك للتفعيل',
      'Preparing your account for activation',
      '正在准备账号',
      'Menyiapkan akun untuk aktivasi',
    ],
    checking_eligibility: [
      'نتحقق من أهلية حسابك للعرض',
      'Checking your account eligibility',
      '正在检查资格',
      'Memeriksa kelayakan akun',
    ],
    extracting_link: [
      'جارٍ تجهيز عرض الاشتراك',
      'Preparing the subscription offer',
      '正在准备订阅优惠',
      'Menyiapkan penawaran langganan',
    ],
    binding_card: [
      'جارٍ ربط وسيلة الدفع',
      'Linking the payment method',
      '正在准备付款步骤',
      'Menautkan metode pembayaran',
    ],
    subscribing: [
      'جارٍ إتمام تفعيل اشتراكك',
      'Completing your subscription activation',
      '正在完成订阅',
      'Menyelesaikan aktivasi langganan',
    ],
    completed: [
      'اكتمل التنفيذ؛ نتحقق من النتيجة',
      'Checking the final result',
      '正在确认最终结果',
      'Memeriksa hasil akhir',
    ],
    processing: [
      'طلبك قيد التنفيذ',
      'Your request is processing',
      '任务处理中',
      'Permintaan sedang diproses',
    ],
  };

  const entry = map[stageKey];
  if (!entry) {
    return pickLang(
      lang,
      'جارٍ تأكيد حالة طلبك',
      'Confirming request status',
      '正在确认任务状态',
      'Mengonfirmasi status permintaan'
    );
  }
  return pickLang(lang, entry[0], entry[1], entry[2], entry[3]);
}
