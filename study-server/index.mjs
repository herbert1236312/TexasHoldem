import { resolve } from 'node:path';
import { createStudyServer } from './app.mjs';
import { createDrillLibrary } from './drills.mjs';
import { createGtopenClient } from './gtopen-client.mjs';
import { createStudyService } from './job-service.mjs';
import { PRESETS } from './presets.mjs';
import { CacheStore } from './store.mjs';

const root = resolve(import.meta.dirname, '..');

function envNumber(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    console.error(`[study] ${name} 必须是数字。`);
    process.exit(1);
  }
  return value;
}

const host = process.env.STUDY_HOST || '127.0.0.1';
const port = envNumber('STUDY_PORT', 8787);
const pollIntervalMs = envNumber('STUDY_POLL_MS', 500);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('[study] STUDY_PORT 必须是 1-65535 的整数。');
  process.exit(1);
}
if (!Number.isFinite(pollIntervalMs) || pollIntervalMs <= 0) {
  console.error('[study] STUDY_POLL_MS 必须是正数。');
  process.exit(1);
}

const gtopenUrl = (process.env.GTOPEN_URL || 'http://127.0.0.1:3737').replace(/\/+$/, '');
const dataDir = resolve(root, process.env.STUDY_DATA_DIR || '.study-data');
const drillsDir = resolve(root, process.env.STUDY_DRILLS_DIR || 'study-server/drills');
const staticDir = resolve(root, process.env.STUDY_STATIC_DIR || 'dist');
const isLoopback = ['127.0.0.1', 'localhost', '::1'].includes(host);

const client = createGtopenClient({ baseUrl: gtopenUrl });
const cache = new CacheStore({ dataDir });
await cache.init();

const service = createStudyService({ client, cache, pollIntervalMs });
const drills = createDrillLibrary(drillsDir);
const server = createStudyServer({ service, presets: PRESETS, drills, staticDir });

await new Promise((resolveListen, reject) => {
  server.once('error', reject);
  server.listen(port, host, resolveListen);
});

console.log(`[study] API: http://${host}:${port}/api/health`);
console.log(`[study] 前端: http://${host}:${port}/`);
console.log(`[study] 静态目录: ${staticDir}`);
console.log(`[study] 缓存目录: ${dataDir}`);
console.log(`[study] 翻前牌库目录: ${drillsDir}`);
console.log(`[study] GTOpen: ${gtopenUrl}`);
if (!isLoopback) {
  console.warn('[study] 警告：服务没有鉴权，且绑定在非回环地址；只应在可信网络中这样运行。');
}

try {
  const version = await client.getVersion();
  console.log(`[study] GTOpen ${version.version} (server_level ${version.server_level}) 已连接`);
} catch (error) {
  console.warn(`[study] 暂时无法连接 GTOpen：${error instanceof Error ? error.message : String(error)}`);
  console.warn('[study] 可以先启动 GTOpen；/api/health 会如实显示连接状态。');
}

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[study] ${signal}，正在关闭服务…`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
