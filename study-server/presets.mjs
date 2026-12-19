import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

const PRESET_META = [
  {
    id: 'preflop-6max-20bb',
    file: 'preflop-6max-20bb.json',
    kind: 'preflop',
    kindLabel: 'PREFLOP MTT',
    title: '6-max 翻前 ICM · 20bb 终桌',
    description: '6 人终桌、20bb、BB 前注 1bb、奖金 100/60/40/25/15/10。用来验证 P1 的翻前 ICM 封装与排队。',
    notes: [
      'GTOpen 翻前模型：3 人以上仍在牌局的叶子使用 coupled_deck_v1 近似，不是精确多人底池求解。',
      '启用 ICM 时 GTOpen 不使用 blockers；结果应按模型解读，不应当成完整锦标赛策略表。',
      '20bb 终桌是 P0 实测过的场景，约需 2-3 分钟（8 线程 CPU）。',
    ],
    options: { iterations: 200, targetGap: 0.05, checkEvery: 20 },
  },
  {
    id: 'postflop-3way-turn-icm',
    file: 'postflop-3way-turn-icm.json',
    kind: 'postflop3',
    kindLabel: '3-WAY TURN',
    title: '3-way 转牌 ICM · 75% 树',
    description: '三人转牌、ICM 奖金 50/30/20、中等规模树。P0 实测约 35 秒，适合观察进度与取消。',
    notes: [
      '3-way 后翻牌是 GTOpen beta；当前练习范围先限制在转牌/河牌。',
      '不提供 4 人以上后翻牌求解；也不要把 3-way 结果外推到多人底池。',
    ],
    options: { maxIterations: 120, targetExploitPct: 0.3, checkEvery: 20 },
  },
  {
    id: 'postflop-3way-river-icm',
    file: 'postflop-3way-river-icm.json',
    kind: 'postflop3',
    kindLabel: '3-WAY RIVER',
    title: '3-way 河牌 ICM · 快速验证',
    description: '很小的河牌树，本地 CPU 通常 1 秒级完成；用来检查提交、缓存命中、取消与结果读取。',
    notes: [
      '小范围、河牌局面仅用于验证适配器，不代表完整 MTT 策略覆盖。',
      '相同局面与参数第二次提交应直接命中缓存。',
    ],
    options: { maxIterations: 100, targetExploitPct: 0.3, checkEvery: 10 },
  },
];

export const PRESETS = PRESET_META.map(({ file, ...meta }) => ({
  ...meta,
  input: JSON.parse(readFileSync(join(HERE, 'presets', file), 'utf8')),
}));
