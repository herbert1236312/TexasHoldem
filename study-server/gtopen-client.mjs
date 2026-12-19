const DEFAULT_VERSION_TIMEOUT_MS = 2_500;
const DEFAULT_STATUS_TIMEOUT_MS = 15_000;
const DEFAULT_SOLVE_START_TIMEOUT_MS = 60_000;
const DEFAULT_NODE_TIMEOUT_MS = 30_000;
const DEFAULT_ACTION_EVS_TIMEOUT_MS = 180_000;
const DEFAULT_STOP_TIMEOUT_MS = 600_000;

export class GtopenError extends Error {
  constructor(message, { code = 'gtopen_error', status = 0, path = '', details = null } = {}) {
    super(message);
    this.name = 'GtopenError';
    this.code = code;
    this.status = status;
    this.path = path;
    this.details = details;
  }
}

function truncate(value, max = 700) {
  const text = String(value);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function extractMessage(payload) {
  if (typeof payload === 'string' && payload.trim()) return truncate(payload.trim());
  if (payload && typeof payload === 'object') {
    for (const key of ['error', 'message', 'detail']) {
      const value = payload[key];
      if (typeof value === 'string' && value.trim()) return truncate(value.trim());
      if (value && typeof value === 'object') return truncate(JSON.stringify(value));
    }
  }
  return '';
}

/**
 * Thin HTTP client for the local GTOpen solver server (default port 3737).
 */
export function createGtopenClient({
  baseUrl = 'http://127.0.0.1:3737',
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('createGtopenClient 需要一个 fetch 实现。');
  }

  const base = String(baseUrl).replace(/\/+$/, '');

  async function request(pathname, {
    method = 'GET',
    body,
    timeoutMs,
    headers = {},
  } = {}) {
    const url = `${base}${pathname}`;
    const requestHeaders = { ...headers };
    const init = { method, headers: requestHeaders };

    if (body !== undefined) {
      requestHeaders['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    if (typeof timeoutMs === 'number' && timeoutMs > 0) {
      init.signal = AbortSignal.timeout(timeoutMs);
    }

    let response;
    try {
      response = await fetchImpl(url, init);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (error?.name === 'TimeoutError') {
        throw new GtopenError(`GTOpen 请求超时：${method} ${pathname}`, {
          code: 'gtopen_timeout',
          path: pathname,
        });
      }
      throw new GtopenError(`无法连接 GTOpen（${base}）：${reason}`, {
        code: 'gtopen_unreachable',
        path: pathname,
      });
    }

    let text = '';
    try {
      text = await response.text();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new GtopenError(`读取 GTOpen 响应失败：${reason}`, {
        code: 'gtopen_read_failed',
        path: pathname,
      });
    }

    let payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }

    if (!response.ok) {
      const detail = extractMessage(payload) || truncate(text.trim()) || `HTTP ${response.status}`;
      throw new GtopenError(`GTOpen ${method} ${pathname} 返回 ${response.status}：${detail}`, {
        code: 'gtopen_http_error',
        status: response.status,
        path: pathname,
        details: payload,
      });
    }

    if (payload !== null) return payload;
    if (text) return text;
    return null;
  }

  const post = (pathname, body, options = {}) => request(pathname, {
    method: 'POST',
    body,
    ...options,
  });

  return {
    baseUrl: base,
    getVersion: () => request('/api/version', { timeoutMs: DEFAULT_VERSION_TIMEOUT_MS }),

    preflopSpot: (config) => post('/api/preflop/spot', config),
    preflopSolve: (body) => post('/api/preflop/solve', body, {
      timeoutMs: DEFAULT_SOLVE_START_TIMEOUT_MS,
    }),
    preflopStatus: () => request('/api/preflop/status', {
      timeoutMs: DEFAULT_STATUS_TIMEOUT_MS,
    }),
    preflopStop: () => post('/api/preflop/stop', {}, {
      timeoutMs: DEFAULT_STOP_TIMEOUT_MS,
    }),
    preflopNode: (path = []) => post('/api/preflop/node', { path }, {
      timeoutMs: DEFAULT_NODE_TIMEOUT_MS,
    }),
    preflopActionEvs: (path = []) => post('/api/preflop/action-evs', { path }, {
      timeoutMs: DEFAULT_ACTION_EVS_TIMEOUT_MS,
    }),

    mwSpot: (config) => post('/api/mw/spot', config),
    mwSolve: (body) => post('/api/mw/solve', body, {
      timeoutMs: DEFAULT_SOLVE_START_TIMEOUT_MS,
    }),
    mwStatus: () => request('/api/mw/status', {
      timeoutMs: DEFAULT_STATUS_TIMEOUT_MS,
    }),
    mwStop: () => post('/api/mw/stop', {}, {
      timeoutMs: DEFAULT_STOP_TIMEOUT_MS,
    }),
    mwNode: (path = []) => post('/api/mw/node', { path }, {
      timeoutMs: DEFAULT_NODE_TIMEOUT_MS,
    }),
  };
}
