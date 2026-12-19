import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const CACHE_SCHEMA_VERSION = 1;

const CACHE_KEY_PATTERN = /^[a-f0-9]{64}$/;

/**
 * File-backed solution cache. One JSON file per cache key under
 * `<dataDir>/cache/`. Jobs themselves stay in memory in P1.
 */
export class CacheStore {
  constructor({ dataDir }) {
    if (!dataDir) throw new TypeError('CacheStore 需要 dataDir。');
    this.dataDir = dataDir;
    this.cacheDir = join(dataDir, 'cache');
  }

  async init() {
    await mkdir(this.cacheDir, { recursive: true });
  }

  fileFor(key) {
    if (!CACHE_KEY_PATTERN.test(key)) {
      throw new Error('无效的缓存 key。');
    }
    return join(this.cacheDir, `${key}.json`);
  }

  async get(key) {
    let raw;
    try {
      raw = await readFile(this.fileFor(key), 'utf8');
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    }

    let entry;
    try {
      entry = JSON.parse(raw);
    } catch {
      return null;
    }

    if (
      !entry
      || entry.schemaVersion !== CACHE_SCHEMA_VERSION
      || entry.cacheKey !== key
      || !entry.result
      || typeof entry.result !== 'object'
    ) {
      return null;
    }
    return entry;
  }

  async set(key, entry) {
    const file = this.fileFor(key);
    const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    const body = JSON.stringify(entry, null, 2);
    try {
      await writeFile(temp, body, 'utf8');
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }
}
