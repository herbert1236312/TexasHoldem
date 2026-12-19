export type SolverStreet = 'turn' | 'river';
export type SolverPlayer = 'oop' | 'ip';

export interface StreetSizing {
  betPercents?: number[];
  betAllin?: boolean;
  raisePercents?: number[];
  raiseAllin?: boolean;
}

export interface SolverSpot {
  id: string;
  badge: string;
  name: string;
  description: string;
  source: string;
  board: string;
  oopRange: string;
  ipRange: string;
  pot: number;
  stack: number;
  street: SolverStreet;
  raiseCap?: number;
  maxIterations: number;
  targetPct: number;
  reportEvery: number;
  sizings: Record<SolverPlayer, Partial<Record<SolverStreet, StreetSizing>>>;
}

const STREETS: SolverStreet[] = ['turn', 'river'];
const PLAYERS: SolverPlayer[] = ['oop', 'ip'];

function sizingTable(percents: number[], allin = false): string {
  const values = percents.map((value) => value.toFixed(2)).join(', ');
  return `{ percents = [${values}]${allin ? ', allin = true' : ''} }`;
}

/** Builds the TOML consumed by ucsandman/postflop's `solve_spot`. */
export function buildSpotToml(spot: SolverSpot): string {
  const lines = [
    `board = ${JSON.stringify(spot.board)}`,
    `oop_range = ${JSON.stringify(spot.oopRange)}`,
    `ip_range = ${JSON.stringify(spot.ipRange)}`,
    `effective_stack = ${spot.stack.toFixed(1)}`,
    `starting_pot = ${spot.pot.toFixed(1)}`,
  ];

  if (spot.raiseCap !== undefined) lines.push(`raise_cap = ${spot.raiseCap}`);
  lines.push(
    `max_iterations = ${spot.maxIterations}`,
    `target_exploitability = ${spot.targetPct}`,
  );

  for (const player of PLAYERS) {
    for (const street of STREETS) {
      const sizing = spot.sizings[player][street];
      if (!sizing) continue;

      const table: string[] = [];
      if (sizing.betPercents?.length) {
        table.push(`bet = ${sizingTable(sizing.betPercents, sizing.betAllin)}`);
      }
      if (sizing.raisePercents?.length) {
        table.push(`raise = ${sizingTable(sizing.raisePercents, sizing.raiseAllin)}`);
      }
      if (table.length === 0) continue;

      lines.push('', `[sizings.${player}.${street}]`, ...table);
    }
  }

  return `${lines.join('\n')}\n`;
}

export const SOLVER_SPOTS: SolverSpot[] = [
  {
    id: 'turn-cbet',
    badge: '转牌 · 旗舰场景',
    name: '转牌 · BTN vs BB 单加注底池',
    description:
      'BTN 2.5BB 开局、BB 跟注；翻牌 Qs Jh 2h 双方过牌后，从转牌 8c 开始求解。100BB 单加注底池，OOP 近似 top 33%，IP 近似 top 45%。',
    source: 'ucsandman/postflop 示例（学习用近似范围）',
    board: 'Qs Jh 2h 8c',
    oopRange:
      '22+,A2s+,K4s+,Q5s+,J6s+,T6s+,96s+,86s+,75s+,65s,54s,A8o+,K9o+,QTo+,J9o+',
    ipRange:
      '22+,A2s+,K2s+,Q2s+,J2s+,T3s+,95s+,85s+,74s+,64s+,53s+,43s,A5o+,K8o+,Q9o+,J9o+,T9o,98o',
    pot: 5.5,
    stack: 97.5,
    street: 'turn',
    maxIterations: 600,
    targetPct: 0.2,
    reportEvery: 25,
    sizings: {
      oop: {
        turn: { betPercents: [75], betAllin: false },
        river: { betPercents: [75], betAllin: true },
      },
      ip: {
        turn: { betPercents: [75], raisePercents: [60] },
        river: { betPercents: [75], betAllin: true, raisePercents: [60] },
      },
    },
  },
  {
    id: 'river-mix',
    badge: '河牌 · 混合策略',
    name: '河牌 · 小范围混合策略',
    description:
      '极小范围与 100% 底池下注树，适合观察 A4s/A5s 的过牌/下注混合，以及 KK 的价值下注。',
    source: '自定义学习场景',
    board: 'Ks 7d 2c 8h 3d',
    oopRange: 'KK,A4s,A5s',
    ipRange: 'TT,JJ',
    pot: 10,
    stack: 20,
    street: 'river',
    raiseCap: 1,
    maxIterations: 300,
    targetPct: 0.5,
    reportEvery: 25,
    sizings: {
      oop: { river: { betPercents: [100] } },
      ip: { river: { betPercents: [100], raisePercents: [100] } },
    },
  },
  {
    id: 'river-top-pair',
    badge: '河牌 · 顶对',
    name: '河牌 · 顶对价值与抓诈',
    description:
      'OOP 有 QQ/JJ/77，IP 有 TT–66 与一堆高牌；50%/100% 底池下注，IP 可加注 60%。',
    source: '自定义学习场景',
    board: 'Qs Jh 7c 4d 2h',
    oopRange: 'QQ,JJ,77,AQs-A2s,KQs,QJs,JTs,T9s,98s,87s,AQo,KQo',
    ipRange: 'TT,99,88,66,AQo-AJo,KQo,QJo,JTo,T9o',
    pot: 30,
    stack: 100,
    street: 'river',
    raiseCap: 2,
    maxIterations: 400,
    targetPct: 0.5,
    reportEvery: 25,
    sizings: {
      oop: { river: { betPercents: [50, 100] } },
      ip: { river: { betPercents: [50, 100], raisePercents: [60] } },
    },
  },
  {
    id: 'river-ace-high',
    badge: '河牌 · A 高牌面',
    name: '河牌 · A 高牌面压力',
    description:
      'A 高牌面上的范围对抗：OOP 带 AA/KK/QQ 和强 Ax，IP 带 JJ–99 与 QJs/T9s；33%/75%/125% 下注。',
    source: '自定义学习场景',
    board: 'As Ks Qd 7c 2h',
    oopRange: 'AA,KK,QQ,AKs,AQs,KQs,AJs,ATs',
    ipRange: 'JJ,TT,99,AQo,AJs,KQs,QJs,JTs,T9s',
    pot: 40,
    stack: 120,
    street: 'river',
    raiseCap: 2,
    maxIterations: 400,
    targetPct: 0.5,
    reportEvery: 25,
    sizings: {
      oop: { river: { betPercents: [33, 75, 125] } },
      ip: { river: { betPercents: [33, 75, 125], raisePercents: [60] } },
    },
  },
];
