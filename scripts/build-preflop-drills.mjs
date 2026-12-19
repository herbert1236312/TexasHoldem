#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createGtopenClient } from '../study-server/gtopen-client.mjs';
import { DRILL_SCENARIOS, SPOT_DEFINITIONS, buildDrillDeck } from '../study-server/preflop-drills.mjs';
import { validateDrillDeck } from '../study-server/drills.mjs';

const root = resolve(import.meta.dirname, '..');

function usage() {
  console.log(`用法: node scripts/build-preflop-drills.mjs [选项]

选项:
  --only <id[,id]>       只生成指定局面（可重复）
  --out <目录>           输出目录（默认 study-server/drills）
  --iterations <N>       最大迭代数（默认 500）
  --target-gap <G>       目标 gap（默认 0.05，越小越慢）
  --check-every <N>      每多少轮检查一次 gap（默认 20）
  -h, --help             显示本帮助

前提: 本机 GTOpen 服务已启动（默认 http://127.0.0.1:3737）。
脚本会为每个局面重新建立并求解一棵 6-max 翻前 ICM 树，然后导出固定练习牌库。`);
}

function parseArgs(argv) {
  const options = {
    only: [],
    out: resolve(root, 'study-server', 'drills'),
    iterations: 500,
    targetGap: 0.05,
    checkEvery: 20,
  };
  const positiveInt = (raw, flag) => {
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1) throw new Error(`${flag} 需要正整数，收到 ${raw}`);
    return value;
  };
  const positiveNumber = (raw, flag) => {
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${flag} 需要正数，收到 ${raw}`);
    return value;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '-h' || flag === '--help') {
      usage();
      process.exit(0);
    }
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${flag} 缺少参数`);
      i += 1;
      return argv[i];
    };
    switch (flag) {
      case '--only':
        options.only.push(...next().split(',').map((entry) => entry.trim()).filter(Boolean));
        break;
      case '--out':
        options.out = resolve(process.cwd(), next());
        break;
      case '--iterations':
        options.iterations = positiveInt(next(), flag);
        break;
      case '--target-gap':
        options.targetGap = positiveNumber(next(), flag);
        break;
      case '--check-every':
        options.checkEvery = positiveInt(next(), flag);
        break;
      default:
        throw new Error(`未知选项 ${flag}`);
    }
  }

  if (options.only.length > 0) {
    const known = new Set(DRILL_SCENARIOS.map((scenario) => scenario.id));
    for (const id of options.only) {
      if (!known.has(id)) throw new Error(`未知局面 ${id}`);
    }
  }
  return options;
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

function formatDuration(seconds) {
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m${Math.round(seconds % 60)}s`;
}

const options = parseArgs(process.argv.slice(2));
const baseUrl = (process.env.GTOPEN_URL || 'http://127.0.0.1:3737').replace(/\/+$/, '');
const client = createGtopenClient({ baseUrl });

const scenarios = DRILL_SCENARIOS.filter(
  (scenario) => options.only.length === 0 || options.only.includes(scenario.id),
);

const version = await client.getVersion();
console.log(`GTOpen ${version.version} (server_level ${version.server_level}) @ ${baseUrl}`);
console.log(`输出目录: ${options.out}`);
console.log(`目标: iterations=${options.iterations}, target_gap=${options.targetGap}, check_every=${options.checkEvery}`);
console.log(`局面: ${scenarios.map((scenario) => scenario.id).join(', ')}`);

await mkdir(options.out, { recursive: true });

for (const scenario of scenarios) {
  const startedAt = Date.now();
  console.log(`\n=== ${scenario.title} (${scenario.id}) ===`);

  const before = await client.preflopStatus();
  if (before.state === 'running') {
    throw new Error('GTOpen 当前正在求解翻前局面；请等待它结束或先 /api/preflop/stop，再运行本脚本。');
  }

  const arena = await client.preflopSpot(scenario.config);
  console.log(
    `树已建立: nodes=${arena.nodes}, action_nodes=${arena.action_nodes}, arena=${Number(arena.arena_mb).toFixed(2)}MB`
    + `, equity_model=${arena.multiway_equity_model ?? 'unknown'}`,
  );

  await client.preflopSolve({
    iterations: options.iterations,
    target_gap: options.targetGap,
    check_every: options.checkEvery,
  });

  let lastReport = 0;
  let finalStatus;
  for (;;) {
    await sleep(1200);
    const status = await client.preflopStatus();
    const now = Date.now();
    if (status.state === 'running') {
      if (now - lastReport >= 10_000) {
        lastReport = now;
        const gap = typeof status.gap_total === 'number' ? status.gap_total.toFixed(5) : '?';
        console.log(`  求解中: iteration=${status.iteration ?? '?'}, gap_total=${gap}`);
      }
      continue;
    }
    finalStatus = status;
    break;
  }

  if (finalStatus.state !== 'done') {
    throw new Error(`求解未完成: state=${finalStatus.state}, error=${finalStatus.error || '(none)'}`);
  }
  const gap = typeof finalStatus.gap_total === 'number' ? finalStatus.gap_total : Number.NaN;
  if (!Number.isFinite(gap)) throw new Error('求解完成但 gap_total 缺失。');
  if (gap > options.targetGap) {
    throw new Error(
      `gap_total=${gap.toFixed(6)} 仍高于目标 ${options.targetGap}，停止原因=${finalStatus.stop_reason || 'unknown'}；`
      + '请增加 --iterations 或放宽 --target-gap 后重试。',
    );
  }
  console.log(
    `已收敛: iteration=${finalStatus.iteration}, gap_total=${gap.toFixed(6)}, `
    + `stop_reason=${finalStatus.stop_reason ?? 'unknown'}, 用时=${formatDuration((Date.now() - startedAt) / 1000)}`,
  );

  const spots = [];
  const skipped = [];
  for (const definition of SPOT_DEFINITIONS) {
    try {
      const [node, actionEvs] = await Promise.all([
        client.preflopNode(definition.path),
        client.preflopActionEvs(definition.path),
      ]);
      if (node.kind !== 'action') {
        throw new Error(`节点类型是 ${node.kind}，不是 action`);
      }
      spots.push({ definition, node, actionEvs });
      console.log(`  spot ${definition.id}: ${node.actions?.length ?? 0} 个动作, path=[${definition.path.join(',')}]`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      skipped.push({ id: definition.id, label: definition.label, reason });
      console.warn(`  跳过 ${definition.id}: ${reason}`);
    }
  }
  if (spots.length === 0) throw new Error('没有可用的 spot。');

  const deck = buildDrillDeck({
    scenario,
    solver: version,
    finalStatus,
    spots,
  });
  if (skipped.length > 0) deck.skippedSpots = skipped;
  validateDrillDeck(deck);

  const filePath = resolve(options.out, `${scenario.id}.json`);
  await writeFile(filePath, `${JSON.stringify(deck, null, 2)}\n`, 'utf8');
  console.log(
    `已写入 ${filePath}: ${deck.spots.length} 个 spot, `
    + `${deck.spots.reduce((total, spot) => total + spot.hands.length, 0)} 个手牌问题`,
  );
}

console.log('\n全部完成。');
