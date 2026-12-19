import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createStudyJob,
  getStudyDrill,
  getStudyDrills,
  getStudyHealth,
  StudyApiError,
} from './client';

function fakeResponse(body: unknown, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    text: async () => JSON.stringify(body),
  } as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('study HTTP client', () => {
  it('passes through the abort signal and returns the health payload', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const health = await getStudyHealth(controller.signal);

    expect(health.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith('/api/health', { signal: controller.signal });
  });

  it('POSTs the job request as JSON and unwraps the job', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({ job: { id: 'job-9' } }));
    vi.stubGlobal('fetch', fetchMock);

    const job = await createStudyJob({
      kind: 'preflop',
      input: { stack: 10 },
      options: { iterations: 5 },
      label: 'unit',
    });

    expect(job.id).toBe('job-9');
    expect(fetchMock).toHaveBeenCalledWith('/api/jobs', expect.objectContaining({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'preflop',
        input: { stack: 10 },
        options: { iterations: 5 },
        label: 'unit',
      }),
    }));
  });

  it('maps an API error payload to StudyApiError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => fakeResponse({
      error: { code: 'solver_busy', message: 'GTOpen 正在求解另一个局面。' },
    }, { ok: false, status: 409 })));

    await expect(getStudyHealth()).rejects.toMatchObject({
      name: 'StudyApiError',
      message: 'GTOpen 正在求解另一个局面。',
      status: 409,
      code: 'solver_busy',
    });
  });

  it('unwraps preflop drill summaries and sends the abort signal', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({
      drills: [{ id: 'mtt-final-20bb' }],
    }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const drills = await getStudyDrills(controller.signal);

    expect(drills).toEqual([{ id: 'mtt-final-20bb' }]);
    expect(fetchMock).toHaveBeenCalledWith('/api/drills', { signal: controller.signal });
  });

  it('loads one preflop deck by an encoded id', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({
      drill: { id: 'mtt final/20' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const drill = await getStudyDrill('mtt final/20');

    expect(drill.id).toBe('mtt final/20');
    expect(fetchMock).toHaveBeenCalledWith('/api/drills/mtt%20final%2F20', {});
  });

  it('maps a network failure to a helpful start-the-service message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed');
    }));

    await expect(getStudyHealth()).rejects.toMatchObject({
      name: 'StudyApiError',
      code: 'study_unreachable',
    });

    try {
      await getStudyHealth();
    } catch (error) {
      expect(error).toBeInstanceOf(StudyApiError);
      expect((error as Error).message).toContain('npm run study');
    }
  });
});
