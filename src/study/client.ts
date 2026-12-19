import type {
  CreateStudyJobRequest,
  DrillDeck,
  DrillSummary,
  StudyHealth,
  StudyJob,
  StudyJobSummary,
  StudyPreset,
} from './types';

export class StudyApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, { status = 0, code = 'study_api_error' }: { status?: number; code?: string } = {}) {
    super(message);
    this.name = 'StudyApiError';
    this.status = status;
    this.code = code;
  }
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
}

function errorFromPayload(payload: unknown): { code: string; message: string } | null {
  if (!payload || typeof payload !== 'object' || !('error' in payload)) return null;
  const error = payload.error;
  if (!error || typeof error !== 'object') return null;
  const code = 'code' in error && typeof error.code === 'string' ? error.code : 'http_error';
  const message = 'message' in error && typeof error.message === 'string'
    ? error.message
    : '';
  return message ? { code, message } : null;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new StudyApiError(
      '无法连接本地研究服务。请先在另一个终端运行 npm run study，然后重试。',
      { code: 'study_unreachable' },
    );
  }

  let text = '';
  try {
    text = await response.text();
  } catch {
    throw new StudyApiError('读取研究服务响应失败。', { code: 'study_read_failed' });
  }

  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const parsedError = errorFromPayload(payload);
    if (parsedError) {
      throw new StudyApiError(parsedError.message, {
        status: response.status,
        code: parsedError.code,
      });
    }
    throw new StudyApiError(`研究服务返回 HTTP ${response.status}。`, {
      status: response.status,
      code: 'http_error',
    });
  }

  return payload as T;
}

function postJson<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  if (signal) init.signal = signal;
  return apiFetch<T>(path, init);
}

export function getStudyHealth(signal?: AbortSignal): Promise<StudyHealth> {
  return apiFetch<StudyHealth>('/api/health', signal ? { signal } : {});
}

export async function getStudyPresets(signal?: AbortSignal): Promise<StudyPreset[]> {
  const response = await apiFetch<{ presets: StudyPreset[] }>(
    '/api/presets',
    signal ? { signal } : {},
  );
  return response.presets;
}

export async function createStudyJob(
  request: CreateStudyJobRequest,
  signal?: AbortSignal,
): Promise<StudyJob> {
  const response = await postJson<{ job: StudyJob }>('/api/jobs', request, signal);
  return response.job;
}

export async function getStudyDrills(signal?: AbortSignal): Promise<DrillSummary[]> {
  const response = await apiFetch<{ drills: DrillSummary[] }>(
    '/api/drills',
    signal ? { signal } : {},
  );
  return response.drills;
}

export async function getStudyDrill(id: string, signal?: AbortSignal): Promise<DrillDeck> {
  const response = await apiFetch<{ drill: DrillDeck }>(
    `/api/drills/${encodeURIComponent(id)}`,
    signal ? { signal } : {},
  );
  return response.drill;
}

export async function listStudyJobs(
  limit = 20,
  signal?: AbortSignal,
): Promise<StudyJobSummary[]> {
  const response = await apiFetch<{ jobs: StudyJobSummary[] }>(
    `/api/jobs?limit=${limit}`,
    signal ? { signal } : {},
  );
  return response.jobs;
}

export async function getStudyJob(id: string, signal?: AbortSignal): Promise<StudyJob> {
  const response = await apiFetch<{ job: StudyJob }>(
    `/api/jobs/${encodeURIComponent(id)}`,
    signal ? { signal } : {},
  );
  return response.job;
}

export async function cancelStudyJob(id: string, signal?: AbortSignal): Promise<StudyJob> {
  const response = await postJson<{ job: StudyJob }>(
    `/api/jobs/${encodeURIComponent(id)}/cancel`,
    undefined,
    signal,
  );
  return response.job;
}
