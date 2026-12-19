// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SolverTrainer } from './SolverTrainer';

class FakeWorker {
  static instance: FakeWorker;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();

  constructor(
    public url: string,
    public options?: WorkerOptions,
  ) {
    FakeWorker.instance = this;
  }

  emit(data: unknown) {
    this.onmessage?.({ data } as MessageEvent);
  }
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SolverTrainer', () => {
  it('renders a solved root strategy and answers a combo drill', () => {
    vi.stubGlobal('Worker', FakeWorker);
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.99);

    render(<SolverTrainer />);
    fireEvent.click(screen.getByRole('button', { name: '开始求解' }));

    const worker = FakeWorker.instance;
    expect(worker.url).toBe('/solver/worker.js');
    const request = worker.postMessage.mock.calls[0][0] as {
      id: number;
      kind: string;
      toml: string;
    };
    expect(request.kind).toBe('solve');
    expect(request.toml).toContain('board = "Qs Jh 2h 8c"');
    expect(screen.getAllByText('求解中').length).toBeGreaterThan(0);

    act(() => {
      worker.emit({
        id: request.id,
        kind: 'stats',
        stats: {
          boards: 1,
          root_combos: [2, 1],
          nodes: { decision: 2, chance: 0, fold: 0, showdown: 2, total: 4 },
          solver_storage_bytes: 1024,
          solution_strategy_bytes: 16,
          total_bytes: 2048,
        },
      });
    });
    expect(screen.getByText('4')).toBeTruthy();

    act(() => {
      worker.emit({
        id: request.id,
        kind: 'done',
        meta: {
          iterations: 120,
          wall_seconds: 0.012,
          exploitability_chips: 0.021,
          exploitability_pct_of_pot: 0.21,
          node_count: 4,
          root_combos: [2, 1],
          street: 'river',
          starting_pot: 10,
          effective_stack: 20,
        },
        root: {
          id: 0,
          kind: 'decision',
          player: 0,
          street: 'river',
          board: ['Ks', '7d', '2c', '8h', '3d'],
          pot: 10,
          stacks: [20, 20],
          actions: [
            {
              label: 'check',
              text: 'check',
              amount_to: null,
              percent_of_pot: null,
              child: 1,
            },
            {
              label: 'bet',
              text: 'bet to 10.00',
              amount_to: 10,
              percent_of_pot: 100,
              child: 2,
            },
          ],
        },
        oopCombos: [
          { cards: 'AsAh', index: 0, weight: 1 },
          { cards: 'KdKc', index: 1, weight: 1 },
        ],
        ipCombos: [{ cards: 'QdQc', index: 0, weight: 1 }],
        strategy: [1, 0.5, 0, 0.5],
        rootEvs: { zero_sum: [0, 0], pot_share: [0.55, 0.45] },
        wallMs: 12,
      });
    });

    expect(screen.getByRole('heading', { name: '120 次迭代后收敛' })).toBeTruthy();
    expect(screen.getByText(/用时 0.01s/)).toBeTruthy();
    expect(screen.getAllByText('2 / 1').length).toBeGreaterThan(0);
    expect(screen.getByText('AA')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '过牌' }));
    expect(screen.getByText('最高频率动作')).toBeTruthy();
    expect(screen.getByText(/你选了过牌/)).toBeTruthy();
    expect(screen.getByText('100.0%')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '下一手' }));
    expect(screen.getByRole('button', { name: '过牌' }).hasAttribute('disabled')).toBe(false);
  });
});
