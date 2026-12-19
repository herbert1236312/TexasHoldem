# Study Server（P1 / P2）

本机研究求解服务，把一个正在运行的 [GTOpen](https://github.com/MatthewPDingle/GTOpen) HTTP 服务包装成面向 Poker GTO Lab 的任务接口：提交、排队、取消、进度、缓存、版本标识和结果读取；同时为 P2 翻前 ICM 训练读取 `study-server/drills/` 中的固定牌库。服务端是 Node.js ESM 实现，没有额外 npm 运行依赖；求解仍在 GTOpen 进程中完成。

## 运行前提

- Node.js 22.12 或更高版本。
- 本地 GTOpen 已在默认地址 `http://127.0.0.1:3737` 运行；构建与启动方式见 [../docs/p0-gtopen-feasibility.md](../docs/p0-gtopen-feasibility.md)。提交 / 重新生成 P2 牌库需要 GTOpen；仅读取已有固定牌库练习时不需要。
- 如果要直接访问 8787 的前端页面，先执行 `npm run build` 生成 `dist/`。

```bash
npm run build
npm run study
```

`npm run study` 实际执行 `node study-server/index.mjs`。默认监听 `127.0.0.1:8787`，同时提供 `/api/*` 与 `dist/` 静态文件（带 SPA fallback）。

开发时也可以保持 Study API 运行，再启动 `npm run dev`（5173，Vite 将 `/api` 代理到 8787）。

### 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `STUDY_HOST` | `127.0.0.1` | 监听地址；非回环地址会打印安全警告 |
| `STUDY_PORT` | `8787` | HTTP 端口 |
| `GTOPEN_URL` | `http://127.0.0.1:3737` | GTOpen 地址 |
| `STUDY_POLL_MS` | `500` | 轮询 GTOpen 状态的间隔（毫秒） |
| `STUDY_DATA_DIR` | `.study-data` | 缓存数据目录（相对项目根） |
| `STUDY_DRILLS_DIR` | `study-server/drills` | P2 固定翻前牌库目录（相对项目根） |
| `STUDY_STATIC_DIR` | `dist` | 前端静态文件目录（相对项目根） |

服务没有鉴权。默认只绑定回环地址，不要把它暴露到公网或不可信网络。

## API

所有响应都是 JSON；错误响应统一为 `{ "error": { "code": "...", "message": "..." } }`。

| 方法与路径 | 说明 |
|---|---|
| `GET /api/health` | 服务、GTOpen 连接、队列、能力与缓存 schema 状态；即使 GTOpen 未连接也返回 200，此时 `ok` 为 `false` |
| `GET /api/presets` | 返回 `{ presets: [...] }`，即三个内置预设及其完整 `input`、默认 `options`、标题和边界提示 |
| `POST /api/jobs` | 创建任务，返回 201 与 `{ job }`；若命中缓存则直接返回 `done` 任务 |
| `GET /api/jobs?limit=20` | 最近任务摘要，最新在前；`limit` 限制在 1–100 |
| `GET /api/jobs/:id` | 单个任务，包含 `input`、`options` 和 `result` |
| `POST /api/jobs/:id/cancel` | 请求取消，返回 202 与 `{ job }`；排队任务立即取消，运行中任务进入 `cancelling` |
| `GET /api/drills` | P2 固定翻前 ICM 牌库摘要，返回 `{ drills: [...] }`；按文件名排序 |
| `GET /api/drills/:id` | 读取一个完整牌库，返回 `{ drill }`；非法 id 为 400，不存在为 404 |

### 翻前 ICM 固定牌库（P2）

P2 翻前练习不现场求解；Study API 只读取并校验 `study-server/drills/` 下的 JSON。当前内置三套牌库：

| id | 场景 | GTOpen 求解（目标 gap 0.05） |
|---|---|---|
| `mtt-final-10bb` | 10BB 终桌，标准奖池 | 60 次迭代，gap 0.049929 |
| `mtt-final-20bb` | 20BB 终桌，标准奖池 | 140 次迭代，gap 0.037253 |
| `mtt-satellite-20bb` | 20BB 卫星赛，前两名同奖 | 160 次迭代，gap 0.048085 |

每套牌库包含 14 个决策点，每个决策点 169 手牌类；详情与模型边界见 [../docs/p2-preflop-icm.md](../docs/p2-preflop-icm.md)。重新生成牌库需要 GTOpen 在位且空闲：

```bash
npm run build:drills
```

脚本默认执行 500 次迭代、目标 gap 0.05、每 20 次检查，可用 `--only <deck-id>` 重算单个场景，或用 `--iterations`、`--target-gap`、`--check-every`、`--out` 覆盖默认值。生成的牌库会先按 schema 校验再写入；Study API 每次请求重新读盘，所以重新生成后刷新页面即可，无需重启服务。只读取已有牌库时不需要启动 GTOpen。

### 创建任务

请求体字段（未知字段会以 `invalid_request` 拒绝）：

```json
{
  "kind": "postflop3",
  "input": { "board": "Qh 9d 4c 3s 2h", "ranges": ["...", "...", "..."], "starting_pot": 6, "stacks": [15, 15, 15], "sizes": [{ "bet": "50,100", "raise": "60" }] },
  "options": { "maxIterations": 100, "targetExploitPct": 0.3, "checkEvery": 10 },
  "label": "3-way river ICM",
  "presetId": "postflop-3way-river-icm"
}
```

- `kind`：`preflop` 或 `postflop3`。
- `input`：必填，完整交给对应 GTOpen 接口的局面配置；`postflop3` 的 `sizes` 即使从河牌开始也需要 3 行。
- `options`：可选，只接受该类型的选项，省略时用默认值。
- `label` / `presetId`：仅用于展示与追踪；**服务不会用 `presetId` 替客户端解析输入**。前端从 `/api/presets` 拿到 `input` 后一并提交。

默认选项：

| 类型 | 默认值 |
|---|---|
| `preflop` | `iterations: 200`, `targetGap: 0.05`, `checkEvery: 20` |
| `postflop3` | `maxIterations: 100`, `targetExploitPct: 0.3`, `checkEvery: 10` |

任务状态为 `queued`、`running`、`cancelling`、`done`、`failed`、`cancelled` 之一。队列一次只启动一个任务；GTOpen 本身也一次只能持有一个对应类型的求解会话。`GET /api/health` 的 `queue` 会给出运行中与等待中的数量。

### 结果与缓存

- 任务成功后，`result` 包括 `kind`、`solver` 版本、`options`、GTOpen 的 `tree` 与 `status`、根节点 `root` 以及规范化后的 `summary`。前端展示根节点行动频率、组合级策略和原始根节点数据。
- 服务调用 GTOpen 的 preflop 或 3-way 后翻牌接口，把其求解状态映射为前端进度；取消运行中任务时向 GTOpen 发送 stop。
- 结果写入 `.study-data/cache/<sha256>.json`。缓存键包含缓存 schema、Study adapter 版本、GTOpen 指纹（version / server_level / date / commit）、kind、input 和 options；不包含 `label` 与 `presetId`。
- 缓存命中会创建一个状态直接为 `done`、`phase: "cache_hit"`、`cacheHit: true` 的任务。GTOpen 升级或输入/选项变化会使缓存失效。
- 任务与队列保存在 Study API 进程内（最多保留 200 条终态任务）；重启 Study API 会清空任务历史，但磁盘缓存仍保留。

## 测试

```bash
npm run test:server
npm test
```

`test:server` 使用 Node 内置测试运行器，覆盖预设文件、固定牌库读取与校验、队列/取消/缓存/故障状态机、HTTP 路由与静态文件。当前为 4 个测试文件、17 个测试。Windows 沙箱下 Node 默认的 `--test` 子进程模式会收到 `spawn EPERM`，因此本仓库使用 `--test-isolation=none`；这不会影响测试内容。

P1 的真实 GTOpen 联调结果见 [../docs/p1-study-server.md](../docs/p1-study-server.md)；P2 的牌库生成、接口联调与模型边界见 [../docs/p2-preflop-icm.md](../docs/p2-preflop-icm.md)。
