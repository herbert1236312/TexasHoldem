// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showdownRecord } from '../history/__tests__/fixtures';
import { serializeHandHistory } from '../history/io';
import { importHandRecords, listHandRecords } from '../history/storage';
import { HandHistory } from './HandHistory';

vi.mock('../history/storage', () => ({
  listHandRecords: vi.fn(),
  importHandRecords: vi.fn(),
  saveHandRecord: vi.fn(),
  getHandRecord: vi.fn(),
}));

const createObjectURL = vi.fn((_blob: Blob) => 'blob:history-export');
const revokeObjectURL = vi.fn();

Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });

const mockedList = vi.mocked(listHandRecords);
const mockedImport = vi.mocked(importHandRecords);

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(cleanup);

describe('HandHistory', () => {
  it('shows an empty state and disables export before any hands exist', async () => {
    mockedList.mockResolvedValue([]);
    render(<HandHistory />);

    expect(await screen.findByText('还没有保存的手牌')).toBeTruthy();
    expect((screen.getByRole('button', { name: '导出全部' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('本地手牌')).toBeTruthy();
  });

  it('lists saved hands and steps through the selected replay', async () => {
    mockedList.mockResolvedValue([showdownRecord(), showdownRecord({ id: 'hand-second' })]);
    render(<HandHistory />);

    expect(await screen.findByRole('heading', { name: '手牌回放' })).toBeTruthy();
    expect(screen.getByText('步骤 0 / 8')).toBeTruthy();
    expect(screen.getByText(/共 8 个行动/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '下一步 →' }));
    expect(screen.getByText('步骤 1 / 8')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '最后' }));
    expect(screen.getByText('步骤 8 / 8')).toBeTruthy();
    expect(screen.getByText('你本手')).toBeTruthy();
  });

  it('imports valid hands from a JSON file and reports skipped records', async () => {
    const record = showdownRecord();
    const payload = JSON.parse(serializeHandHistory([record])) as { hands: unknown[] };
    payload.hands.push({ id: 'invalid-hand' });
    const file = new File([JSON.stringify(payload)], 'history.json', { type: 'application/json' });

    mockedList.mockResolvedValueOnce([]).mockResolvedValueOnce([record]);
    mockedImport.mockResolvedValue({ imported: 1, skipped: 0 });
    render(<HandHistory />);

    await screen.findByText('还没有保存的手牌');
    fireEvent.change(screen.getByLabelText('选择牌局历史 JSON 文件'), { target: { files: [file] } });

    expect(await screen.findByText(/已导入 1 手，跳过重复 0 手/)).toBeTruthy();
    expect(mockedImport).toHaveBeenCalledWith([record]);
    expect(screen.getByText('部分手牌未导入')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '手牌回放' })).toBeTruthy();
  });

  it('reports a storage failure and retries when asked', async () => {
    mockedList.mockRejectedValueOnce(new Error('数据库被占用')).mockResolvedValueOnce([]);
    render(<HandHistory />);

    expect(await screen.findByText('无法读取本地手牌')).toBeTruthy();
    expect(screen.getByText('数据库被占用')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '重试读取' }));
    expect(await screen.findByText('还没有保存的手牌')).toBeTruthy();
    expect(mockedList).toHaveBeenCalledTimes(2);
  });

  it('exports the stored hands as a downloadable JSON payload', async () => {
    const record = showdownRecord();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    mockedList.mockResolvedValue([record]);
    render(<HandHistory />);

    await screen.findByRole('heading', { name: '手牌回放' });
    fireEvent.click(screen.getByRole('button', { name: '导出全部' }));

    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob).toBeInstanceOf(Blob);
    const exported = JSON.parse(await blob!.text()) as { format: string; hands: { id: string }[] };
    expect(exported.format).toBe('poker-gto-lab/hand-history');
    expect(exported.hands.map((hand) => hand.id)).toEqual(['hand-showdown']);
    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.getByText('已导出 1 手牌。')).toBeTruthy();
    click.mockRestore();
  });
});
