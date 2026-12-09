import type { LangCode } from '../i18n/translations';

export const V3_API_BASE_URL = (
  import.meta.env.VITE_V3_API_BASE_URL || 'https://1free.qzz.io'
).replace(/\/+$/, '');

export type V3KeyType = 'subscribe_3m' | 'ultra_5x' | 'ultra_20x' | 'subscribe' | string;
export type V3KeyStatus = 'active' | 'disabled' | 'expired' | 'exhausted';
export type V3TwofaType = 'totp' | 'backup_code';
export type V3TaskStatus =
  | 'queued'
  | 'assigned'
  | 'running'
  | 'success'
  | 'failed'
  | 'cancelled'
  | 'timeout';

export interface V3VerifyKeyData {
  id: number;
  key: string;
  key_type: V3KeyType;
  label: string;
  total: number;
  used: number;
  remaining: number;
  status: V3KeyStatus;
}

export interface V3AccountInput {
  email: string;
  password: string;
  totp_secret?: string;
  twofa_type?: V3TwofaType;
  recovery?: string;
}

export interface V3SubmitTaskPayload extends V3AccountInput {
  key: string;
}

export interface V3SubmitTaskData {
  task: {
    id: string;
    email: string;
    status: V3TaskStatus;
  };
  remaining: number;
}

export interface V3BatchErrorItem {
  index: number;
  email: string;
  code: number;
  error: string;
}

export interface V3BatchSubmitData {
  submitted: number;
  failed: number;
  tasks: Array<{ id: string; email: string; status: V3TaskStatus }>;
  errors: V3BatchErrorItem[];
  remaining: number;
}

export interface V3Task {
  id: string;
  email: string;
  task_type: V3KeyType;
  status: V3TaskStatus;
  step_code?: string;
  progress?: number;
  fail_code?: string;
  result?: string;
  result_json?: Record<string, unknown>;
  twofa_type?: V3TwofaType;
  remark?: string;
  duration?: number;
  updated_at?: number;
  step_message?: string;
  step?: string;
  step_status?: string;
}

export interface V3TaskListData {
  tasks: V3Task[];
  stats: {
    queued: number;
    processing: number;
    success: number;
    failed: number;
  };
  total: number;
  page: number;
  limit: number;
}

export interface V3RemarkData {
  id: string;
  remark: string;
}

export interface V3ServiceStatusData {
  online: boolean;
  accept_new_tasks: boolean;
  require_totp: boolean;
  backup_code_supported: boolean;
  twofa_types: string[];
  capacity: Record<string, boolean>;
  workerCount: number;
  global_queued: number;
  global_processing: number;
  online_servers: number;
  announcement: string;
  service_status: 'running' | 'paused' | string;
}

export interface V3ReplaceKeyItem {
  key: string;
  ok: boolean;
  new_key?: string;
  key_type?: V3KeyType;
  label?: string;
  total?: number;
  used?: number;
  remaining?: number;
  status?: V3KeyStatus;
  expires_at?: string;
  code?: number;
  error?: string;
}

export interface V3ReplaceKeysData {
  replaced: number;
  failed: number;
  results: V3ReplaceKeyItem[];
}

export class V3ApiError extends Error {
  code: number;
  httpStatus: number;

  constructor(message: string, code: number, httpStatus: number) {
    super(message);
    this.name = 'V3ApiError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

interface V3Envelope<T> {
  code: number;
  msg: string;
  data: T;
  ok?: boolean;
  error?: string;
}

async function requestV3<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH';
    body?: unknown;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(`${V3_API_BASE_URL}${path}`, {
      method: options.method || 'GET',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(options.timeoutMs ?? 30000),
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    const isTimeout = err instanceof DOMException && err.name === 'TimeoutError';
    throw new V3ApiError(
      isTimeout ? 'Request timed out.' : 'Network error connecting to V3 API.',
      0,
      0
    );
  }

  let json: V3Envelope<T>;
  try {
    json = (await response.json()) as V3Envelope<T>;
  } catch {
    throw new V3ApiError(`Invalid JSON response (HTTP ${response.status})`, response.status, response.status);
  }

  if (!response.ok || json.code !== 0) {
    const code = Number(json.code || (response.status === 429 ? 42900 : response.status === 503 ? 50001 : 50000));
    const msg = String(json.msg || json.error || `Request failed (HTTP ${response.status})`);
    throw new V3ApiError(msg, code, response.status);
  }

  return json.data;
}

export async function verifyV3Key(key: string): Promise<V3VerifyKeyData> {
  return requestV3<V3VerifyKeyData>('/api/pixel-keys/verify', {
    method: 'POST',
    body: { key: key.trim() },
  });
}

export async function submitV3Task(payload: V3SubmitTaskPayload): Promise<V3SubmitTaskData> {
  return requestV3<V3SubmitTaskData>('/api/pixel-bridge/submit-task', {
    method: 'POST',
    body: payload,
  });
}

export async function submitV3Batch(
  key: string,
  accounts: V3AccountInput[]
): Promise<V3BatchSubmitData> {
  return requestV3<V3BatchSubmitData>('/api/pixel-bridge/submit-task/batch', {
    method: 'POST',
    body: { key: key.trim(), accounts },
  });
}

export async function listV3Tasks(params: {
  key: string;
  page?: number;
  limit?: number;
  status?: string;
}): Promise<V3TaskListData> {
  const qs = new URLSearchParams({
    key: params.key.trim(),
    page: String(params.page ?? 1),
    limit: String(params.limit ?? 50),
  });
  if (params.status) qs.set('status', params.status);
  return requestV3<V3TaskListData>(`/api/pixel-bridge/tasks?${qs.toString()}`, {
    method: 'GET',
  });
}

export async function updateV3Remark(
  id: string,
  key: string,
  remark: string
): Promise<V3RemarkData> {
  return requestV3<V3RemarkData>(`/api/pixel-bridge/remark/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { key: key.trim(), remark },
  });
}

export async function getV3Status(): Promise<V3ServiceStatusData> {
  return requestV3<V3ServiceStatusData>('/api/pixel-bridge/status', {
    method: 'GET',
    timeoutMs: 10000,
  });
}

export async function replaceV3Keys(keys: string[]): Promise<V3ReplaceKeysData> {
  return requestV3<V3ReplaceKeysData>('/api/pixel-keys/replace', {
    method: 'POST',
    body: keys.length === 1 ? { key: keys[0] } : { keys },
  });
}

export function normalizeTotpSecret(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

export function normalizeBackupCode(raw: string): string {
  return raw.replace(/[\s-]+/g, '');
}

export function validateV3Twofa(
  value: string,
  twofaType: V3TwofaType,
  required: boolean
): { ok: true; normalized: string } | { ok: false; code: number } {
  const trimmed = value.trim();
  if (!trimmed) {
    return required ? { ok: false, code: 10002 } : { ok: true, normalized: '' };
  }
  if (twofaType === 'backup_code') {
    const clean = normalizeBackupCode(trimmed);
    if (!/^\d{8}$/.test(clean)) return { ok: false, code: 10004 };
    return { ok: true, normalized: clean };
  }
  const clean = normalizeTotpSecret(trimmed);
  if (/^\d{6}$/.test(clean) || !/^[A-Z2-7]+=*$/.test(clean) || clean.length < 16) {
    return { ok: false, code: 10003 };
  }
  return { ok: true, normalized: clean };
}

export function formatKeyTypeLabel(keyType: string): string {
  switch (keyType) {
    case 'subscribe_3m':
      return 'Subscribe 3M';
    case 'ultra_5x':
      return 'Ultra 5x';
    case 'ultra_20x':
      return 'Ultra 20x';
    case 'subscribe':
      return 'Subscribe (Legacy)';
    default:
      return keyType || 'Subscribe';
  }
}

export function formatDurationSeconds(seconds?: number): string {
  if (!seconds || seconds <= 0) return '—';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

const ERROR_MESSAGES_EN: Record<number, string> = {
  10000: 'Malformed request — send JSON.',
  10001: 'Missing required fields.',
  10002: '2FA secret is required.',
  10003: 'Invalid 2FA secret — enter the Base32 secret key (usually 32 characters), not the 6-digit code.',
  10004: 'Backup code must be 8 digits.',
  10005: 'Backup codes are not supported at the moment — use the TOTP secret.',
  10006: 'You can replace up to 50 keys at a time.',
  10007: 'Passwords containing the "|" character are not supported — change the password and try again.',
  10008: 'The 2FA secret must be 32 characters — copy the full key again.',
  20001: 'Key not found or invalid.',
  20002: 'Key disabled.',
  20003: 'Key expired.',
  20004: 'This key has been replaced — use the new key.',
  30001: 'Insufficient quota.',
  40001: 'Task not found.',
  40002: 'Task not found or access denied.',
  40003: 'A task for this account is already being processed — wait for it to finish.',
  40004: 'The task has already started and cannot be cancelled.',
  40005: 'The task is being submitted — try again in a moment.',
  40400: 'Endpoint not found.',
  42900: 'Too many requests — try again shortly.',
  50000: 'Internal server error — try again later.',
  50001: 'Under maintenance — new tasks are paused.',
};

const ERROR_MESSAGES_ID: Record<number, string> = {
  10000: 'Format permintaan salah — kirim JSON yang valid.',
  10001: 'Kolom wajib masih kosong.',
  10002: 'Secret 2FA wajib diisi.',
  10003: 'Secret 2FA tidak valid — masukkan secret key Base32 (biasanya 32 karakter), bukan kode OTP 6 digit.',
  10004: 'Kode cadangan harus 8 digit angka.',
  10005: 'Kode cadangan sedang tidak didukung saat ini — gunakan TOTP secret.',
  10006: 'Maksimal mengganti 50 key per permintaan.',
  10007: 'Kata sandi yang mengandung karakter "|" tidak didukung — ubah kata sandi lalu coba lagi.',
  10008: 'Secret 2FA harus 32 karakter — salin ulang key secara lengkap.',
  20001: 'Key tidak ditemukan atau tidak valid.',
  20002: 'Key dinonaktifkan.',
  20003: 'Key sudah kedaluwarsa.',
  20004: 'Key ini sudah pernah diganti — gunakan key baru.',
  30001: 'Kuota tidak mencukupi.',
  40001: 'Tugas tidak ditemukan.',
  40002: 'Tugas tidak ditemukan atau akses ditolak.',
  40003: 'Tugas untuk akun ini sedang diproses — tunggu hingga selesai.',
  40004: 'Tugas sudah mulai diproses dan tidak bisa dibatalkan.',
  40005: 'Tugas sedang dikirim — coba lagi sebentar.',
  40400: 'Endpoint tidak ditemukan.',
  42900: 'Terlalu banyak permintaan — tunggu sebentar sebelum mencoba lagi.',
  50000: 'Kesalahan server internal — coba lagi nanti.',
  50001: 'Sedang pemeliharaan — pengiriman tugas baru dijeda sementara.',
};

export function localizeV3ErrorCode(code: number, fallbackMsg: string, lang: LangCode): string {
  const map = lang === 'id' ? ERROR_MESSAGES_ID : ERROR_MESSAGES_EN;
  return map[code] || ERROR_MESSAGES_EN[code] || fallbackMsg || 'Request failed.';
}

const STEP_LABELS_EN: Record<string, string> = {
  Q_PENDING: 'Queued',
  Q_DISPATCHED: 'Dispatched',
  S_INIT: 'Initializing',
  S_CLEAN: 'Preparing environment',
  S_PROXY: 'Configuring network',
  S_WASH: 'Resetting device',
  S_LOGIN: 'Signing in',
  S_CLAIM: 'Activating subscription',
  S_POST: 'Finalizing',
  S_RUNNING: 'Processing',
  S_DONE: 'Completed',
};

const STEP_LABELS_ID: Record<string, string> = {
  Q_PENDING: 'Dalam Antrean',
  Q_DISPATCHED: 'Dikirim ke Perangkat',
  S_INIT: 'Inisialisasi',
  S_CLEAN: 'Menyiapkan Lingkungan',
  S_PROXY: 'Mengatur Jaringan',
  S_WASH: 'Mereset Perangkat',
  S_LOGIN: 'Login Akun Google',
  S_CLAIM: 'Mengaktifkan Langganan',
  S_POST: 'Finalisasi',
  S_RUNNING: 'Sedang Diproses',
  S_DONE: 'Selesai',
};

export function localizeV3StepCode(stepCode: string | undefined, lang: LangCode): string {
  if (!stepCode) return lang === 'id' ? 'Menunggu' : 'Waiting';
  const map = lang === 'id' ? STEP_LABELS_ID : STEP_LABELS_EN;
  return map[stepCode] || STEP_LABELS_EN[stepCode] || stepCode;
}

const FAIL_LABELS_EN: Record<string, string> = {
  E_AUTH_PASSWORD: 'Incorrect email or password.',
  E_AUTH_TOTP: 'Invalid 2FA secret.',
  E_AUTH_TOTP_NOT_ENABLED: '2FA is not enabled on the account.',
  E_AUTH_PASSKEY: 'Passkey verification required — disable Passkey and retry.',
  E_AUTH_HUMAN_CHECK: 'Human verification triggered.',
  E_AUTH_DEVICE_LIMIT: 'Device sign-in limit reached.',
  E_AUTH_DISABLED: 'Google account suspended.',
  E_AUTH_NEED_LOGIN: 'Session expired.',
  E_AUTH_ACCOUNT_INPUT: 'Invalid account details.',
  E_AUTH_FAILED: 'Sign-in failed.',
  E_ELIGIBLE_NOT_QUALIFIED: 'Account not eligible.',
  E_ELIGIBLE_OLD_MEMBERSHIP: 'Account already has an existing membership.',
  E_ELIGIBLE_FAMILY_GROUP: 'Account is in a family group — leave the group and retry.',
  E_ELIGIBLE_ACCOUNT_BLOCKED: 'Account restricted.',
  E_ELIGIBLE_REGION_BLOCKED: 'Region not supported.',
  E_PAYMENT_NEED_CLOSE: 'Close the payment profile and retry.',
  E_PAYMENT_CANNOT_CLOSE: 'Unable to close payment profile.',
  E_PAYMENT_GOOGLE_RISK_BLOCKED: 'Blocked by payment risk control.',
  E_PAYMENT_ERROR: 'Payment step failed.',
  E_CLAIM_FAILED: 'Activation failed.',
  E_CLAIM_RETRY_EXHAUSTED: 'Activation retries exhausted.',
  E_NETWORK_ERROR: 'Network error.',
  E_DEVICE_OFFLINE: 'Device offline.',
  E_DEVICE_NETWORK_ERROR: 'Device network error.',
  E_DEVICE_ENV: 'Execution environment error.',
  E_TASK_IN_PROGRESS: 'A task for this account is already being processed.',
  E_SUBMIT_LIMIT: 'This account has reached its submission limit.',
  E_TASK_REJECTED: 'Task rejected — check the account details and try again.',
  E_TASK_LOST: 'Task record lost.',
  E_PARAM: 'Invalid parameters.',
  E_CANCELLED: 'Task cancelled.',
  E_TIMEOUT: 'Timed out.',
  E_SYSTEM_FATAL: 'System error.',
  E_SYSTEM_UNKNOWN: 'Unknown error.',
};

const FAIL_LABELS_ID: Record<string, string> = {
  E_AUTH_PASSWORD: 'Email atau kata sandi salah.',
  E_AUTH_TOTP: 'Secret 2FA tidak valid.',
  E_AUTH_TOTP_NOT_ENABLED: '2FA belum diaktifkan pada akun Google ini.',
  E_AUTH_PASSKEY: 'Verifikasi Passkey aktif — nonaktifkan Passkey lalu coba lagi.',
  E_AUTH_HUMAN_CHECK: 'Google memicu verifikasi keamanan manusia.',
  E_AUTH_DEVICE_LIMIT: 'Batas login perangkat tercapai.',
  E_AUTH_DISABLED: 'Akun Google dinonaktifkan/ditangguhkan.',
  E_AUTH_NEED_LOGIN: 'Sesi login kedaluwarsa.',
  E_AUTH_ACCOUNT_INPUT: 'Detail akun tidak valid.',
  E_AUTH_FAILED: 'Gagal masuk ke akun Google.',
  E_ELIGIBLE_NOT_QUALIFIED: 'Akun tidak memenuhi syarat promo.',
  E_ELIGIBLE_OLD_MEMBERSHIP: 'Akun sudah memiliki keanggotaan aktif sebelumnya.',
  E_ELIGIBLE_FAMILY_GROUP: 'Akun tergabung di grup keluarga — keluar dari Google Family lalu coba lagi.',
  E_ELIGIBLE_ACCOUNT_BLOCKED: 'Akun dibatasi oleh Google.',
  E_ELIGIBLE_REGION_BLOCKED: 'Wilayah akun tidak didukung.',
  E_PAYMENT_NEED_CLOSE: 'Tutup profil Google Payments lalu coba lagi.',
  E_PAYMENT_CANNOT_CLOSE: 'Profil pembayaran tidak dapat ditutup.',
  E_PAYMENT_GOOGLE_RISK_BLOCKED: 'Diblokir oleh kontrol risiko pembayaran Google.',
  E_PAYMENT_ERROR: 'Tahap pembayaran gagal.',
  E_CLAIM_FAILED: 'Aktivasi gagal.',
  E_CLAIM_RETRY_EXHAUSTED: 'Percobaan ulang aktivasi habis.',
  E_NETWORK_ERROR: 'Kesalahan jaringan.',
  E_DEVICE_OFFLINE: 'Perangkat pemroses sedang offline.',
  E_DEVICE_NETWORK_ERROR: 'Kesalahan jaringan perangkat.',
  E_DEVICE_ENV: 'Kesalahan lingkungan eksekusi.',
  E_TASK_IN_PROGRESS: 'Tugas untuk akun ini sudah sedang diproses.',
  E_SUBMIT_LIMIT: 'Akun ini telah mencapai batas pengiriman.',
  E_TASK_REJECTED: 'Tugas ditolak — periksa detail akun dan coba lagi.',
  E_TASK_LOST: 'Catatan tugas hilang.',
  E_PARAM: 'Parameter tidak valid.',
  E_CANCELLED: 'Tugas dibatalkan.',
  E_TIMEOUT: 'Waktu pemrosesan habis (timeout).',
  E_SYSTEM_FATAL: 'Kesalahan sistem fatal.',
  E_SYSTEM_UNKNOWN: 'Kesalahan tidak diketahui.',
};

export function localizeV3FailCode(
  failCode: string | undefined,
  fallbackResult: string | undefined,
  lang: LangCode
): string {
  const code = String(failCode || '').trim();
  const map = lang === 'id' ? FAIL_LABELS_ID : FAIL_LABELS_EN;
  if (code && map[code]) return map[code];
  if (code && FAIL_LABELS_EN[code]) return FAIL_LABELS_EN[code];
  return fallbackResult || (lang === 'id' ? 'Tugas gagal diproses.' : 'Task failed.');
}
