import { DRILL_SCHEMA_VERSION } from './drills.mjs';

export const HAND_COUNT = 169;

const RANKS = '23456789TJQKA';
const STANDARD_PAYOUTS = [100, 60, 40, 25, 15, 10];
const SATELLITE_PAYOUTS = [100, 100, 0, 0, 0, 0];

function mttConfig({ stack, payouts }) {
  return {
    positions: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
    stack,
    posts: [0, 0, 0, 0, 0.5, 1],
    bb_ante: 1,
    limp: false,
    open_raises: [2],
    raise_mults: [3],
    max_raises: 3,
    add_allin: true,
    allin_threshold: 0.3,
    rake_pct: 0,
    realization: 'leafnet',
    leaf_net: 'v4',
    icm: {
      payouts,
      stack_off: 0.4,
    },
  };
}

const TREE_NOTE = 'GTOpen 简化翻前树：单注开池 2BB，后续加注按 ×3，最多 3 次加注；加注超过筹码 30% 时改为全下。';

export const DRILL_SCENARIOS = Object.freeze([
  {
    id: 'mtt-final-10bb',
    order: 10,
    title: '6-max MTT 终桌 · 10BB',
    subtitle: '标准终桌 · 短码 ICM',
    description: '6-max MTT 终桌短码。标准奖池：100 / 60 / 40 / 25 / 15 / 10。BB 额外支付 1BB 前注。',
    stackBB: 10,
    anteBB: 1,
    payouts: STANDARD_PAYOUTS,
    treeNote: TREE_NOTE,
    config: mttConfig({ stack: 10, payouts: STANDARD_PAYOUTS }),
  },
  {
    id: 'mtt-final-20bb',
    order: 20,
    title: '6-max MTT 终桌 · 20BB',
    subtitle: '标准终桌 · 中等短码',
    description: '6-max MTT 终桌中等短码。标准奖池：100 / 60 / 40 / 25 / 15 / 10。BB 额外支付 1BB 前注。',
    stackBB: 20,
    anteBB: 1,
    payouts: STANDARD_PAYOUTS,
    treeNote: TREE_NOTE,
    config: mttConfig({ stack: 20, payouts: STANDARD_PAYOUTS }),
  },
  {
    id: 'mtt-satellite-20bb',
    order: 30,
    title: '6-max MTT 卫星赛 · 20BB',
    subtitle: '前两名同奖 · 泡沫压力',
    description: '6-max MTT 卫星赛，前两名获得同等席位（奖池 100 / 100），其余名次为 0。BB 额外支付 1BB 前注。',
    stackBB: 20,
    anteBB: 1,
    payouts: SATELLITE_PAYOUTS,
    treeNote: TREE_NOTE,
    config: mttConfig({ stack: 20, payouts: SATELLITE_PAYOUTS }),
  },
]);

/**
 * Fixed drill spots derived from decision nodes of one solved 6-max tree.
 * Paths are action indexes consumed by GTOpen `/api/preflop/node`.
 */
export const SPOT_DEFINITIONS = Object.freeze([
  { id: 'utg-rfi', label: 'UTG 开池', group: 'rfi', path: [] },
  { id: 'hj-rfi', label: 'HJ 开池', group: 'rfi', path: [0] },
  { id: 'co-rfi', label: 'CO 开池', group: 'rfi', path: [0, 0] },
  { id: 'btn-rfi', label: 'BTN 开池', group: 'rfi', path: [0, 0, 0] },
  { id: 'sb-rfi', label: 'SB 开池', group: 'rfi', path: [0, 0, 0, 0] },
  { id: 'hj-vs-utg', label: 'HJ 对 UTG 开池', group: 'vs-open', path: [1] },
  { id: 'co-vs-utg', label: 'CO 对 UTG 开池', group: 'vs-open', path: [1, 0] },
  { id: 'btn-vs-utg', label: 'BTN 对 UTG 开池', group: 'vs-open', path: [1, 0, 0] },
  { id: 'sb-vs-utg', label: 'SB 对 UTG 开池', group: 'vs-open', path: [1, 0, 0, 0] },
  { id: 'bb-vs-utg', label: 'BB 对 UTG 开池', group: 'vs-open', path: [1, 0, 0, 0, 0] },
  { id: 'co-vs-hj', label: 'CO 对 HJ 开池', group: 'vs-open', path: [0, 1] },
  { id: 'sb-vs-btn', label: 'SB 对 BTN 开池', group: 'vs-open', path: [0, 0, 0, 1] },
  { id: 'bb-vs-btn', label: 'BB 对 BTN 开池', group: 'vs-open', path: [0, 0, 0, 1, 0] },
  { id: 'bb-vs-sb', label: 'BB 对 SB 开池', group: 'vs-open', path: [0, 0, 0, 0, 1] },
]);

function errorFor(scenarioId, spotId, message) {
  return new Error(`${scenarioId}/${spotId}: ${message}`);
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function handInfoForIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= HAND_COUNT) {
    throw new RangeError(`hand class index out of range: ${index}`);
  }
  const row = Math.floor(index / 13);
  const column = index % 13;
  let high;
  let low;
  let suited;
  if (row === column) {
    high = row;
    low = column;
    suited = false;
  } else if (row > column) {
    high = row;
    low = column;
    suited = true;
  } else {
    high = column;
    low = row;
    suited = false;
  }
  const label = high === low
    ? `${RANKS[high]}${RANKS[low]}`
    : `${RANKS[high]}${RANKS[low]}${suited ? 's' : 'o'}`;
  return {
    hand: label,
    combos: high === low ? 6 : suited ? 4 : 12,
  };
}

export function buildDrillDeck({
  scenario,
  solver,
  finalStatus,
  spots,
  solvedAt = new Date().toISOString(),
}) {
  if (!scenario) throw new Error('buildDrillDeck 需要 scenario。');
  if (!Array.isArray(spots)) throw new Error('buildDrillDeck 需要 spots 数组。');
  if (!finalStatus || finalStatus.state !== 'done') throw new Error('finalStatus 必须是完成的求解状态。');

  const deck = {
    schemaVersion: DRILL_SCHEMA_VERSION,
    id: scenario.id,
    order: scenario.order,
    title: scenario.title,
    subtitle: scenario.subtitle,
    description: scenario.description,
    stackBB: scenario.stackBB,
    anteBB: scenario.anteBB,
    payouts: scenario.payouts,
    positions: scenario.config.positions,
    treeNote: scenario.treeNote,
    icmNote: 'BB 支付 1BB 前注；奖池单位只用于比较名次权益，不代表真实奖金金额。',
    modelNote: 'GTOpen 翻前 ICM 模型：3 人以上未摊牌叶节点使用 coupled-deck 近似；ICM 对后续筹码采用底池权益近似。这不是完整 MTT 的精确 GTO。',
    configuration: scenario.config,
    solvedAt,
    solver: {
      name: 'GTOpen',
      version: solver.version,
      serverLevel: solver.server_level ?? null,
      commit: solver.commit ?? null,
      iterations: finalStatus.iteration ?? null,
      targetGap: finalStatus.target_gap ?? null,
      gapTotal: finalStatus.gap_total ?? null,
      stopReason: finalStatus.stop_reason ?? null,
    },
    spots: [],
  };

  for (const spotInput of spots) {
    const definition = spotInput.definition;
    const node = spotInput.node;
    const evsPayload = spotInput.actionEvs;
    if (!definition) throw new Error('spot 缺少 definition。');
    if (!node || node.kind !== 'action') {
      throw errorFor(scenario.id, definition.id, `not an action node (kind=${String(node?.kind)})`);
    }
    if (node.strategy_note) {
      throw errorFor(scenario.id, definition.id, `strategy unavailable: ${node.strategy_note}`);
    }
    if (node.low_reach === true) {
      throw errorFor(scenario.id, definition.id, 'node is marked low_reach');
    }
    const actions = Array.isArray(node.actions) ? node.actions : [];
    if (!Array.isArray(node.strategy) || actions.length === 0) {
      throw errorFor(scenario.id, definition.id, 'missing actions or strategy');
    }
    const expectedLength = actions.length * HAND_COUNT;
    const evValues = Array.isArray(evsPayload?.evs) ? evsPayload.evs : null;
    if (node.strategy.length !== expectedLength) {
      throw errorFor(scenario.id, definition.id, `strategy length ${node.strategy.length} != ${expectedLength}`);
    }
    if (!evValues || evValues.length !== expectedLength) {
      throw errorFor(scenario.id, definition.id, 'missing or mismatched action EVs');
    }

    const hands = [];
    for (let handIndex = 0; handIndex < HAND_COUNT; handIndex += 1) {
      const handInfo = handInfoForIndex(handIndex);
      const frequencies = [];
      const evs = [];
      for (let actionIndex = 0; actionIndex < actions.length; actionIndex += 1) {
        const flatIndex = actionIndex * HAND_COUNT + handIndex;
        const frequency = node.strategy[flatIndex];
        const ev = evValues[flatIndex];
        if (typeof frequency !== 'number' || !Number.isFinite(frequency)) {
          throw errorFor(scenario.id, definition.id, `${handInfo.hand}: non-finite frequency`);
        }
        if (ev !== null && (typeof ev !== 'number' || !Number.isFinite(ev))) {
          throw errorFor(scenario.id, definition.id, `${handInfo.hand}: non-finite EV`);
        }
        frequencies.push(round(Math.min(1, Math.max(0, frequency)), 5));
        evs.push(ev === null ? null : round(ev, 4));
      }
      hands.push({ ...handInfo, frequencies, evs });
    }

    deck.spots.push({
      id: definition.id,
      label: definition.label,
      group: definition.group,
      path: definition.path,
      position: typeof node.actor_pos === 'string' ? node.actor_pos : (node.positions?.[node.actor] ?? ''),
      potBB: typeof node.pot === 'number' ? node.pot : null,
      branchProbability: typeof node.branch_probability === 'number'
        ? round(node.branch_probability, 5)
        : null,
      actions: actions.map((action) => ({
        kind: action.kind,
        label: action.label,
        to: typeof action.to === 'number' ? action.to : null,
        rangeFrequency: typeof action.freq === 'number'
          ? round(Math.min(1, Math.max(0, action.freq)), 5)
          : null,
      })),
      hands,
    });
  }

  return deck;
}
