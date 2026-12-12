export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'https://bullshit.services/api/v1/gemini-3m'
).replace(/\/+$/, '');

export type TaskStatus = 'pending' | 'running' | 'success' | 'failed' | 'cancelled';

export interface MaintenanceInfo {
  enabled: boolean;
  reason: string;
}

export interface QueueSnapshot {
  queued: number;
  subscribing: number;
  updated_at: number;
}

export interface ApiTask {
  task_id: number;
  email: string;
  status: TaskStatus;
  message?: string;
  status_text?: string;
  error_code?: string;
  result_url?: string;
  result?: string;
  offer_code?: string;
  refunded?: boolean;
  remaining_uses?: number;
  remaining?: number;
  queue_position?: number | null;
  queue_total?: number;
  eta_min_minutes?: number | null;
  eta_max_minutes?: number | null;
}

export interface BalanceResponse {
  success: true;
  product: string;
  total_uses: number;
  used_uses: number;
  remaining_uses: number;
  maintenance?: MaintenanceInfo;
  queue: QueueSnapshot;
}

export interface QueueResponse {
  success: true;
  maintenance?: MaintenanceInfo;
  queue: QueueSnapshot;
}

export interface MaintenanceResponse {
  success: true;
  maintenance: MaintenanceInfo;
  queue: QueueSnapshot;
}

export interface CheckCdkResponse {
  success: true;
  product: string;
  product_code?: string;
  total_uses: number;
  used_uses: number;
  remaining_uses: number;
  disabled?: boolean;
  redeemable?: boolean;
  refresh_complete?: boolean;
  maintenance?: MaintenanceInfo;
  queue?: QueueSnapshot;
  tasks: ApiTask[];
}

export interface CancelTaskResponse {
  success: true;
  cancelled: number;
  remaining_uses?: number;
  task: ApiTask;
}

export type SubmitTaskPayload =
  | {
      email: string;
      password: string;
      verification_method: 'authenticator';
      secret_key: string;
    }
  | {
      email: string;
      password: string;
      verification_method: 'backup_code';
      backup_code_1: string;
      backup_code_2: string;
    };

export interface SubmitTaskResponse {
  success: true;
  duplicate?: boolean;
  task: ApiTask;
}

export interface ListTasksResponse {
  success: true;
  remaining_uses: number;
  tasks: ApiTask[];
}

export interface GetTaskResponse {
  success: true;
  task: ApiTask;
}

export type BatchCheckCategory = 'available' | 'refunded' | 'active' | 'used' | 'invalid';

export interface BatchCheckSummary {
  total: number;
  available: number;
  refunded: number;
  active: number;
  used: number;
  invalid: number;
}

export interface BatchCheckItem {
  line: number;
  ok: boolean;
  category?: BatchCheckCategory;
  key_mask?: string;
  total?: number;
  used?: number;
  remaining?: number;
  task_count?: number;
  latest_task?: {
    task_id: number;
    status: string;
    email?: string;
    error_code?: string;
    status_text?: string;
    refunded?: boolean;
    result_url?: string;
    queue_position?: number | null;
    queue_total?: number;
    eta_min_minutes?: number | null;
    eta_max_minutes?: number | null;
  } | null;
  error_code?: string;
  message?: string;
}

export interface BatchCheckResponse {
  success: true;
  total: number;
  valid: number;
  invalid: number;
  has_active: boolean;
  next_cursor: number;
  summary?: BatchCheckSummary;
  results: BatchCheckItem[];
}

export type BatchTaskEntry =
  | {
      cdk: string;
      email: string;
      password: string;
      verification_method: 'authenticator';
      secret_key: string;
    }
  | {
      cdk: string;
      email: string;
      password: string;
      verification_method: 'backup_code';
      backup_code_1: string;
      backup_code_2: string;
    };

export interface BatchSubmittedTask {
  line: number;
  task_id: number;
  email: string;
  status: string;
  remaining: number;
}

export interface BatchSubmitResponse {
  success: true;
  accepted: number;
  rejected: number;
  total: number;
  tasks: BatchSubmittedTask[];
}

export interface BatchStatusResponse {
  success: true;
  next_cursor: number;
  tasks: ApiTask[];
}

export interface CdkManagementKey {
  cdk: string;
  remaining: number;
}

export interface CdkManagementResponse {
  success: true;
  action: 'replace' | 'merge' | 'split';
  input_count?: number;
  distribution?: 'equal' | 'custom';
  output_count: number;
  total_remaining: number;
  keys: CdkManagementKey[];
}

export class ApiError extends Error {
  httpStatus: number;
  errorCode: string;
  reason?: string;
  retryAfter?: number;
  isOutcomeUnknown: boolean;
  isMaintenance: boolean;
  isRetryable: boolean;
  replayed: boolean;

  constructor(params: {
    message: string;
    httpStatus: number;
    errorCode: string;
    reason?: string;
    retryAfter?: number;
    isOutcomeUnknown?: boolean;
    isMaintenance?: boolean;
    isRetryable?: boolean;
    replayed?: boolean;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.httpStatus = params.httpStatus;
    this.errorCode = params.errorCode;
    this.reason = params.reason;
    this.retryAfter = params.retryAfter;
    this.isOutcomeUnknown = Boolean(params.isOutcomeUnknown);
    this.isMaintenance = Boolean(params.isMaintenance);
    this.isRetryable = Boolean(params.isRetryable);
    this.replayed = Boolean(params.replayed);
  }
}

export function normalizeStatus(status?: string): TaskStatus {
  const s = String(status || 'pending').toLowerCase();
  if (s === 'canceled' || s === 'cancelled') return 'cancelled';
  if (s === 'pending' || s === 'running' || s === 'success' || s === 'failed') {
    return s;
  }
  return 'running';
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `g3m-${Date.now().toString(36)}-${rand}`;
}

function normalizeTask(raw: ApiTask): ApiTask {
  return {
    ...raw,
    status: normalizeStatus(raw.status),
  };
}

async function requestJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    cdk?: string;
    idempotencyKey?: string;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.cdk) {
    headers.Authorization = `Bearer ${options.cdk.trim()}`;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method || 'GET',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    const isTimeout = err instanceof DOMException && err.name === 'TimeoutError';
    throw new ApiError({
      message: isTimeout ? 'Request timed out.' : 'Network error connecting to API.',
      httpStatus: 0,
      errorCode: 'network_error',
      isRetryable: true,
    });
  }

  const replayed = response.headers.get('Idempotency-Replayed') === 'true';
  const retryHeader = Number(response.headers.get('Retry-After') || 0) || undefined;

  let data: Record<string, unknown>;
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    throw new ApiError({
      message: 'Invalid server response.',
      httpStatus: response.status,
      errorCode: 'invalid_response',
      retryAfter: retryHeader,
      isRetryable: response.status >= 500 || response.status === 202,
      replayed,
    });
  }

  const errorCode = String(data.error_code || '');
  const reason = typeof data.reason === 'string' && data.reason.trim() ? data.reason.trim() : undefined;
  const retryAfter = Number(data.retry_after || retryHeader || 0) || undefined;
  const isMaintenance = response.status === 503 || errorCode === 'maintenance';

  if (response.status === 202 || errorCode === 'submission_outcome_unknown') {
    throw new ApiError({
      message: String(data.message || 'Submission outcome unknown. Please retry safely.'),
      httpStatus: response.status,
      errorCode: errorCode || 'submission_outcome_unknown',
      retryAfter,
      isOutcomeUnknown: true,
      isMaintenance: false,
      isRetryable: true,
      replayed,
    });
  }

  if (!response.ok || data.success === false) {
    throw new ApiError({
      message: String(data.message || 'Request failed.'),
      httpStatus: response.status,
      errorCode: errorCode || (isMaintenance ? 'maintenance' : response.status >= 500 ? 'upstream_unavailable' : 'request_failed'),
      reason,
      retryAfter,
      isMaintenance,
      isRetryable: response.status >= 500 || response.status === 429,
      replayed,
    });
  }

  return data as T;
}

export async function getMaintenance(): Promise<MaintenanceResponse> {
  return requestJson<MaintenanceResponse>('/maintenance', { method: 'GET' });
}

export async function getBalance(cdk: string): Promise<BalanceResponse> {
  return requestJson<BalanceResponse>('/balance', { method: 'GET', cdk });
}

export async function getQueue(cdk: string): Promise<QueueResponse> {
  return requestJson<QueueResponse>('/queue', { method: 'GET', cdk });
}

export async function checkCdk(cdk: string, refresh = true): Promise<CheckCdkResponse> {
  const res = await requestJson<CheckCdkResponse>('/check', {
    method: 'POST',
    cdk,
    body: { refresh },
  });
  return { ...res, tasks: (res.tasks || []).map(normalizeTask) };
}

export async function cancelTask(cdk: string, taskId: number): Promise<CancelTaskResponse> {
  const res = await requestJson<CancelTaskResponse>(`/tasks/${taskId}/cancel`, {
    method: 'POST',
    cdk,
    body: {},
  });
  return { ...res, task: normalizeTask(res.task) };
}

export async function submitTask(
  cdk: string,
  payload: SubmitTaskPayload,
  idempotencyKey: string
): Promise<SubmitTaskResponse> {
  const res = await requestJson<SubmitTaskResponse>('/tasks', {
    method: 'POST',
    cdk,
    idempotencyKey,
    body: payload,
  });
  return { ...res, task: normalizeTask(res.task) };
}

export async function listTasks(cdk: string, limit = 50): Promise<ListTasksResponse> {
  const res = await requestJson<ListTasksResponse>(`/tasks?limit=${limit}`, {
    method: 'GET',
    cdk,
  });
  return { ...res, tasks: (res.tasks || []).map(normalizeTask) };
}

export async function getTask(cdk: string, taskId: number): Promise<GetTaskResponse> {
  const res = await requestJson<GetTaskResponse>(`/tasks/${taskId}`, {
    method: 'GET',
    cdk,
  });
  return { ...res, task: normalizeTask(res.task) };
}

export async function batchCheck(cdks: string[], cursor = 0): Promise<BatchCheckResponse> {
  return requestJson<BatchCheckResponse>('/batch/check', {
    method: 'POST',
    body: { cdks, cursor },
  });
}

export async function submitBatchTasks(
  entries: BatchTaskEntry[],
  idempotencyKey: string
): Promise<BatchSubmitResponse> {
  return requestJson<BatchSubmitResponse>('/batch/tasks', {
    method: 'POST',
    idempotencyKey,
    body: { entries },
  });
}

export async function batchStatus(
  tasks: Array<{ cdk: string; task_id: number }>,
  cursor = 0
): Promise<BatchStatusResponse> {
  const res = await requestJson<BatchStatusResponse>('/batch/status', {
    method: 'POST',
    body: { tasks, cursor },
  });
  return { ...res, tasks: (res.tasks || []).map(normalizeTask) };
}

export async function replaceCdk(cdk: string): Promise<CdkManagementResponse> {
  return requestJson<CdkManagementResponse>('/cdk/replace', {
    method: 'POST',
    cdk,
    body: {},
  });
}

export async function mergeCdks(
  firstCdk: string,
  otherCdks: string[]
): Promise<CdkManagementResponse> {
  return requestJson<CdkManagementResponse>('/cdk/merge', {
    method: 'POST',
    cdk: firstCdk,
    body: { cdks: otherCdks },
  });
}

export async function splitCdk(
  cdk: string,
  payload: { quantity: number } | { parts: number[] }
): Promise<CdkManagementResponse> {
  return requestJson<CdkManagementResponse>('/cdk/split', {
    method: 'POST',
    cdk,
    body: payload,
  });
}
