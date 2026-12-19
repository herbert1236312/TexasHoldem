import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseHandHistory, serializeHandHistory } from '../history/io';
import { summarizeHand } from '../history/replay';
import { importHandRecords, listHandRecords } from '../history/storage';
import type { HandRecord, HandSummary } from '../history/types';
import { HandReplay } from './HandReplay';
import { StatStrip } from './StatStrip';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '未知错误';
}

function formatDelta(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('无法读取文件'));
    reader.readAsText(file);
  });
}

export function HandHistory() {
  const [records, setRecords] = useState<HandRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshRecords = useCallback(async (preferredId?: string) => {
    setLoading(true);
    try {
      const next = await listHandRecords();
      setRecords(next);
      setLoadError(null);
      setSelectedId((current) => {
        const candidate = preferredId ?? current;
        if (candidate && next.some((record) => record.id === candidate)) return candidate;
        return next[0]?.id ?? null;
      });
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshRecords();
  }, [refreshRecords]);

  const summaries = useMemo(() => {
    const result = new Map<string, HandSummary>();
    for (const record of records) {
      try {
        result.set(record.id, summarizeHand(record));
      } catch {
        // A corrupted record is still surfaced in the list; its replay will show an error.
      }
    }
    return result;
  }, [records]);

  const stats = useMemo(() => {
    const values = [...summaries.values()];
    return {
      showdowns: values.filter((summary) => summary.showdown).length,
      actions: values.reduce((total, summary) => total + summary.actionCount, 0),
    };
  }, [summaries]);

  const selectedRecord = useMemo(
    () => records.find((record) => record.id === selectedId) ?? null,
    [records, selectedId],
  );
  const selectedSummary = selectedRecord ? summaries.get(selectedRecord.id) ?? null : null;

  const headerItems = useMemo(
    () => [
      { label: '本地手牌', value: `${records.length} 手` },
      { label: '摊牌局', value: `${stats.showdowns} 手` },
      { label: '已存动作', value: `${stats.actions} 步` },
    ],
    [records.length, stats],
  );

  async function handleImportFile(file: File) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    setImportErrors([]);
    try {
      const text = await readFileText(file);
      const parsed = parseHandHistory(text);
      setImportErrors(parsed.errors);
      if (parsed.hands.length === 0) {
        setNotice(parsed.errors.length > 0 ? '文件里没有可导入的手牌。' : '文件里没有手牌。');
        return;
      }

      const result = await importHandRecords(parsed.hands);
      await refreshRecords(parsed.hands[0].id);
      setNotice(
        `已导入 ${result.imported} 手，跳过重复 ${result.skipped} 手。` +
          (parsed.errors.length > 0 ? `另有 ${parsed.errors.length} 条无效手牌未导入。` : ''),
      );
    } catch (error) {
      setNotice(`导入失败：${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  function handleExport() {
    if (records.length === 0) return;
    const blob = new Blob([serializeHandHistory(records)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `poker-history-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setNotice(`已导出 ${records.length} 手牌。`);
  }

  return (
    <section className="panel practice history" aria-labelledby="history-title">
      <div className="practice-header">
        <div>
          <div className="eyebrow">HAND HISTORY · 本地手牌</div>
          <h2 id="history-title">把每一手牌保存下来，逐步复盘</h2>
          <p className="muted">
            AI 对战完成的手牌会保存在这台设备的浏览器里。可以逐步回放行动、查看底池与公共牌，也可以导出 JSON 做本地归档。
          </p>
        </div>
        <StatStrip items={headerItems} />
      </div>

      <div className="history-toolbar">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy || loading}
        >
          导入 JSON
        </button>
        <button
          type="button"
          className="btn"
          onClick={handleExport}
          disabled={busy || loading || records.length === 0}
        >
          导出全部
        </button>
        <button type="button" className="btn" onClick={() => void refreshRecords()} disabled={busy || loading}>
          刷新
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="history-file-input"
          aria-label="选择牌局历史 JSON 文件"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void handleImportFile(file);
          }}
        />
        <span className="fine-print history-toolbar-note">
          只记录已完成的 AI 对战手牌。导出文件包含全部底牌，请只作为本地研究数据保存。
        </span>
      </div>

      {notice && (
        <div className="history-notice" role="status">
          {notice}
        </div>
      )}
      {importErrors.length > 0 && (
        <div className="history-import-errors" role="alert">
          <strong>部分手牌未导入</strong>
          <ul>
            {importErrors.slice(0, 8).map((error, index) => (
              <li key={`${index}-${error}`}>{error}</li>
            ))}
            {importErrors.length > 8 && <li>另有 {importErrors.length - 8} 条错误未显示。</li>}
          </ul>
        </div>
      )}

      {loading && (
        <div className="panel-inset history-empty" role="status">
          <h3>正在读取本地手牌…</h3>
          <p className="muted">数据保存在当前浏览器的 IndexedDB 中。</p>
        </div>
      )}

      {!loading && loadError && (
        <div className="panel-inset history-error" role="alert">
          <h3>无法读取本地手牌</h3>
          <p className="muted">{loadError}</p>
          <button type="button" className="btn btn-primary" onClick={() => void refreshRecords()} disabled={busy}>
            重试读取
          </button>
        </div>
      )}

      {!loading && !loadError && records.length === 0 && (
        <div className="panel-inset history-empty">
          <h3>还没有保存的手牌</h3>
          <p className="muted">
            在“AI 对战”里打完一手 6-max 锦标赛，手牌结束后会自动保存到这里。你也可以从其他设备导入之前导出的 JSON。
          </p>
        </div>
      )}

      {!loading && !loadError && records.length > 0 && (
        <div className="history-layout">
          <aside className="history-sidebar" aria-label="手牌列表">
            <div className="history-sidebar-head">
              <h3>最近手牌</h3>
              <span className="fine-print">{records.length} 手</span>
            </div>
            <div className="history-list">
              {records.map((record) => {
                const summary = summaries.get(record.id);
                const selected = record.id === selectedId;
                return (
                  <button
                    key={record.id}
                    type="button"
                    className={`history-card${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => setSelectedId(record.id)}
                  >
                    <span className="history-card-top">
                      <strong>第 {record.initialState.handNumber} 手</strong>
                      <span
                        className={`history-card-delta${
                          summary && summary.heroDelta > 0
                            ? ' is-positive'
                            : summary && summary.heroDelta < 0
                              ? ' is-negative'
                              : ''
                        }`}
                      >
                        {summary ? formatDelta(summary.heroDelta) : '—'}
                      </span>
                    </span>
                    <span className="history-card-meta">
                      {formatDate(record.completedAt)}
                      <span>级别 {record.meta.levelIndex + 1} / {record.meta.levelCount}</span>
                    </span>
                    <span className="history-card-bottom">
                      {summary
                        ? `${summary.showdown ? '摊牌' : '弃牌结束'} · ${summary.actionCount} 步 · 底池 ${summary.totalPot}`
                        : '记录无法解析'}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          <div className="history-detail">
            {selectedRecord && selectedSummary ? (
              <HandReplay key={selectedRecord.id} record={selectedRecord} summary={selectedSummary} />
            ) : (
              <div className="panel-inset history-empty">
                <h3>选择一手牌开始回放</h3>
                <p className="muted">从左侧列表选择已保存的手牌。</p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
