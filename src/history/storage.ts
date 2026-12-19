import type { HandRecord } from './types';

export const HAND_HISTORY_DB_NAME = 'poker-gto-lab-history';
export const HAND_HISTORY_STORE_NAME = 'hands';

export interface HandHistoryStoreOptions {
  factory?: IDBFactory;
  databaseName?: string;
}

export interface HandHistoryImportResult {
  imported: number;
  skipped: number;
}

export interface HandHistoryStore {
  save(record: HandRecord): Promise<void>;
  list(): Promise<HandRecord[]>;
  get(id: string): Promise<HandRecord | undefined>;
  importRecords(records: readonly HandRecord[]): Promise<HandHistoryImportResult>;
  close(): void;
}

function compareByNewest(a: HandRecord, b: HandRecord): number {
  const completedDiff = Date.parse(b.completedAt) - Date.parse(a.completedAt);
  if (completedDiff !== 0) return completedDiff;
  return Date.parse(b.startedAt) - Date.parse(a.startedAt);
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('本地手牌数据库请求失败'));
  });
}

function transactionToPromise(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('本地手牌数据库事务失败'));
    transaction.onabort = () => reject(transaction.error ?? new Error('本地手牌数据库事务被中止'));
  });
}

export function createHandHistoryStore(options: HandHistoryStoreOptions = {}): HandHistoryStore {
  const databaseName = options.databaseName ?? HAND_HISTORY_DB_NAME;
  let resolvedFactory: IDBFactory | null = options.factory ?? null;
  let dbPromise: Promise<IDBDatabase> | null = null;

  function getFactory(): IDBFactory {
    if (!resolvedFactory) {
      if (typeof indexedDB === 'undefined') {
        throw new Error('当前环境不支持本地手牌存储（IndexedDB 不可用）');
      }
      resolvedFactory = indexedDB;
    }
    return resolvedFactory;
  }

  function openDatabase(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise;

    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = getFactory().open(databaseName, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(HAND_HISTORY_STORE_NAME)) {
          database.createObjectStore(HAND_HISTORY_STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('无法打开本地手牌数据库'));
      request.onblocked = () => reject(new Error('本地手牌数据库被其他页面占用，请关闭后重试'));
    }).catch((error: unknown) => {
      dbPromise = null;
      throw error;
    });

    dbPromise = opening;
    return opening;
  }

  async function save(record: HandRecord): Promise<void> {
    const database = await openDatabase();
    const transaction = database.transaction(HAND_HISTORY_STORE_NAME, 'readwrite');
    const transactionDone = transactionToPromise(transaction);
    const requestDone = requestToPromise(transaction.objectStore(HAND_HISTORY_STORE_NAME).put(record));
    await Promise.all([requestDone, transactionDone]);
  }

  async function list(): Promise<HandRecord[]> {
    const database = await openDatabase();
    const transaction = database.transaction(HAND_HISTORY_STORE_NAME, 'readonly');
    const transactionDone = transactionToPromise(transaction);
    const request = transaction.objectStore(HAND_HISTORY_STORE_NAME).getAll();
    const records = (await requestToPromise(request)) as HandRecord[];
    await transactionDone;
    return records.sort(compareByNewest);
  }

  async function get(id: string): Promise<HandRecord | undefined> {
    const database = await openDatabase();
    const transaction = database.transaction(HAND_HISTORY_STORE_NAME, 'readonly');
    const transactionDone = transactionToPromise(transaction);
    const request = transaction.objectStore(HAND_HISTORY_STORE_NAME).get(id);
    const record = (await requestToPromise(request)) as HandRecord | undefined;
    await transactionDone;
    return record;
  }

  async function importRecords(records: readonly HandRecord[]): Promise<HandHistoryImportResult> {
    const existing = new Set((await list()).map((record) => record.id));
    let imported = 0;
    let skipped = 0;

    for (const record of records) {
      if (existing.has(record.id)) {
        skipped += 1;
        continue;
      }
      await save(record);
      existing.add(record.id);
      imported += 1;
    }

    return { imported, skipped };
  }

  function close(): void {
    if (dbPromise) {
      void dbPromise.then((database) => database.close()).catch(() => undefined);
      dbPromise = null;
    }
  }

  return { save, list, get, importRecords, close };
}

const defaultStore = createHandHistoryStore();

export function saveHandRecord(record: HandRecord): Promise<void> {
  return defaultStore.save(record);
}

export function listHandRecords(): Promise<HandRecord[]> {
  return defaultStore.list();
}

export function getHandRecord(id: string): Promise<HandRecord | undefined> {
  return defaultStore.get(id);
}

export function importHandRecords(records: readonly HandRecord[]): Promise<HandHistoryImportResult> {
  return defaultStore.importRecords(records);
}
