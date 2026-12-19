import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { StudyError } from './job-service.mjs';

const JSON_BODY_LIMIT = 2 * 1024 * 1024;
const UNAVAILABLE_PAGE = '前端产物尚未构建。请先运行 npm run build，再重新加载本页。';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function sendText(res, status, text, contentType = 'text/plain; charset=utf-8') {
  if (res.writableEnded) return;
  res.writeHead(status, {
    'content-type': contentType,
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  });
  res.end(text);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  try {
    for await (const chunk of req) {
      total += chunk.length;
      if (total > JSON_BODY_LIMIT) {
        throw new StudyError(413, 'payload_too_large', `请求体超过 ${JSON_BODY_LIMIT} 字节。`);
      }
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof StudyError) throw error;
    throw new StudyError(400, 'request_aborted', '读取请求体失败。');
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) throw new StudyError(400, 'invalid_json', '请求体不能为空。');
  try {
    return JSON.parse(text);
  } catch {
    throw new StudyError(400, 'invalid_json', '请求体不是有效的 JSON。');
  }
}

async function sendFile(req, res, filePath, cacheControl) {
  let body;
  try {
    body = await readFile(filePath);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'EISDIR' || error?.code === 'ENOTDIR') return false;
    throw error;
  }
  const headers = {
    'content-type': MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    'content-length': body.length,
    'cache-control': cacheControl,
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') res.end();
  else res.end(body);
  return true;
}

async function serveStatic(req, res, pathname, staticDir) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed');
    return;
  }

  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendText(res, 400, 'Bad Request');
    return;
  }

  const relative = decoded.replace(/^\/+/, '');
  const target = resolve(staticDir, relative);
  const rootWithSep = staticDir.endsWith(sep) ? staticDir : `${staticDir}${sep}`;
  if (target !== staticDir && !target.startsWith(rootWithSep)) {
    sendText(res, 404, 'Not found');
    return;
  }

  let info = null;
  try {
    info = await stat(target);
  } catch (error) {
    if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') throw error;
  }

  if (info?.isFile()) {
    const cacheControl = decoded.startsWith('/assets/')
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';
    if (await sendFile(req, res, target, cacheControl)) return;
  }

  const looksLikeAsset = decoded !== '/' && extname(decoded) !== '';
  if (!looksLikeAsset) {
    const indexPath = resolve(staticDir, 'index.html');
    const cacheControl = 'no-cache';
    if (await sendFile(req, res, indexPath, cacheControl)) return;
    sendText(res, 503, UNAVAILABLE_PAGE);
    return;
  }

  sendText(res, 404, 'Not found');
}

/**
 * Build the HTTP app (API routes + production static files) around a study service.
 */
export function createStudyServer({
  service,
  presets,
  drills = { list: async () => [], get: async () => null },
  staticDir = 'dist',
  logger = console,
} = {}) {
  if (!service) throw new TypeError('createStudyServer 需要 service。');
  if (!Array.isArray(presets)) throw new TypeError('createStudyServer 需要 presets 数组。');
  if (!drills || typeof drills.list !== 'function' || typeof drills.get !== 'function') {
    throw new TypeError('createStudyServer 需要带 list/get 的 drills。');
  }

  const resolvedStaticDir = resolve(staticDir);

  async function handleApi(req, res, pathname, url) {
    if (pathname === '/api/health') {
      if (req.method !== 'GET') throw new StudyError(405, 'method_not_allowed', '只支持 GET。');
      sendJson(res, 200, await service.health());
      return;
    }

    if (pathname === '/api/presets') {
      if (req.method !== 'GET') throw new StudyError(405, 'method_not_allowed', '只支持 GET。');
      sendJson(res, 200, { presets });
      return;
    }

    if (pathname === '/api/drills') {
      if (req.method !== 'GET') throw new StudyError(405, 'method_not_allowed', '只支持 GET。');
      sendJson(res, 200, { drills: await drills.list() });
      return;
    }

    const drillMatch = /^\/api\/drills\/([^/]+)$/.exec(pathname);
    if (drillMatch) {
      if (req.method !== 'GET') throw new StudyError(405, 'method_not_allowed', '只支持 GET。');
      const drill = await drills.get(decodeURIComponent(drillMatch[1]));
      if (!drill) throw new StudyError(404, 'drill_not_found', '找不到该翻前牌库。');
      sendJson(res, 200, { drill });
      return;
    }

    if (pathname === '/api/jobs') {
      if (req.method === 'GET') {
        const rawLimit = url.searchParams.get('limit');
        const limit = rawLimit === null ? 20 : Number(rawLimit);
        sendJson(res, 200, { jobs: service.listJobs(limit) });
        return;
      }
      if (req.method === 'POST') {
        const job = await service.submit(await readJsonBody(req));
        sendJson(res, 201, { job });
        return;
      }
      throw new StudyError(405, 'method_not_allowed', '只支持 GET 或 POST。');
    }

    const cancelMatch = /^\/api\/jobs\/([^/]+)\/cancel$/.exec(pathname);
    if (cancelMatch) {
      if (req.method !== 'POST') throw new StudyError(405, 'method_not_allowed', '只支持 POST。');
      const job = service.cancel(decodeURIComponent(cancelMatch[1]));
      sendJson(res, 202, { job });
      return;
    }

    const jobMatch = /^\/api\/jobs\/([^/]+)$/.exec(pathname);
    if (jobMatch) {
      if (req.method !== 'GET') throw new StudyError(405, 'method_not_allowed', '只支持 GET。');
      const job = service.getJob(decodeURIComponent(jobMatch[1]));
      sendJson(res, 200, { job });
      return;
    }

    throw new StudyError(404, 'not_found', '接口不存在。');
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const { pathname } = url;

      if (pathname === '/api' || pathname.startsWith('/api/')) {
        await handleApi(req, res, pathname, url);
        return;
      }
      await serveStatic(req, res, pathname, resolvedStaticDir);
    } catch (error) {
      if (error instanceof StudyError) {
        if (res.headersSent) {
          res.end();
          return;
        }
        sendJson(res, error.status, {
          error: { code: error.code, message: error.message },
        });
        return;
      }
      logger?.error?.(error);
      if (res.headersSent) {
        res.end();
        return;
      }
      sendJson(res, 500, {
        error: { code: 'internal_error', message: '服务器内部错误。' },
      });
    }
  });
}
