# P1 交付报告：本地研究求解服务

日期：2026-12-19
范围：把 P0 验证通过的 GTOpen 接入应用，交付本机 Study API、排队/缓存/取消与“研究求解”前端页面。P1 不包含翻前题库存取、手牌复盘、3-way flop 或 Git 打包；这些属于后续阶段。

## 结论

**P1 通过。** 现有应用保留此前的推弃、单挑、开局、河牌、浏览器 WASM 求解器与 AI 对战六个页面，并新增第七个“研究求解”页。该页面经 `StudyLab → Study API (8787) → GTOpen (3737)` 在本机 CPU 上完成了真实 6-max 翻前 ICM 与 3-way 转牌/河牌 ICM 的提交、排队、进度、结果读取与缓存命中。

边界仍然明确：本机没有 NVIDIA GPU；3-way flop 全树在 P0 已证明不可交互，因此 P1 只开放转牌与河牌；翻前和多人底池结果受 GTOpen 建模近似约束，不代表完整 MTT 的唯一最优策略。

## 交付内容

### Study API

- `study-server/index.mjs`：读取环境变量、连接 GTOpen、初始化磁盘缓存、监听 `127.0.0.1:8787`。
- `study-server/gtopen-client.mjs`：对 GTOpen 的版本、preflop、multiway 后翻牌与 stop 接口的 HTTP 适配。
- `study-server/job-service.mjs`：单并发队列、任务状态机、选项校验、取消、进度轮询、结果适配、GTOpen 故障映射。
- `study-server/store.mjs`：`.study-data/cache/<sha256>.json` 文件缓存，原子写入。
- `study-server/presets.mjs` 与 `study-server/presets/`：三个 P1 预设。
- `study-server/app.mjs`：`/api/health`、`/api/presets`、`/api/jobs`、`/api/jobs/:id`、`/api/jobs/:id/cancel`，以及 `dist/` 静态托管与 SPA fallback。

完整接口、环境变量与缓存规则写在 [study-server/README.md](../study-server/README.md)。

### 前端

- `src/study/types.ts` 与 `src/study/client.ts`：与 Study API 对齐的类型和 HTTP 客户端。
- `src/components/StudyLab.tsx`：预设选择、服务/GTOpen 状态、开始求解、取消、轮询进度、错误重试、根节点行动频率、组合级策略、牌面、最近任务、原始节点 JSON。
- `src/App.tsx`：新增第七个“研究求解”标签页。
- `src/styles.css`：研究求解布局与状态组件样式。
- `vite.config.ts`：`/api` 代理到 8787；忽略 `.gtopen/**` 与 `.study-data/**` 的监听。
- `vitest.config.ts`：前端测试继续排除参考目录与本地数据目录。
- `.gitignore`：忽略 `.gtopen/` 与 `.study-data/`。

### 三个预设

| 预设 | 内容 | 默认选项 |
|---|---|---|
| `preflop-6max-20bb` | 6-max 终桌、20bb、BB ante 1bb、payout 100/60/40/25/15/10、单一 open 2bb、3x 加注、最多 3 次 raise、`leafnet` v4 | `iterations: 200`, `targetGap: 0.05`, `checkEvery: 20` |
| `postflop-3way-turn-icm` | 转牌 `Qs Jh 2h 8c`、三家 25bb、payout 50/30/20、75% bet / 60% raise、最多 1 次 raise | `maxIterations: 120`, `targetExploitPct: 0.3`, `checkEvery: 20` |
| `postflop-3way-river-icm` | 河牌 `Qh 9d 4c 3s 2h`、三家 15bb、payout 50/30/20、50%/100% bet、60% raise | `maxIterations: 100`, `targetExploitPct: 0.3`, `checkEvery: 10` |

这些是用于验证服务链路的建模局面，不是完整 MTT 场景库。

## 验证结果

### 静态检查与测试

| 检查 | 结果 |
|---|---|
| `npm run typecheck` | 通过 |
| `npm run test:unit` | 10 个文件、32 个测试通过 |
| `npm run test:server` | 3 个文件、13 个测试通过 |
| `npm test` | 前后端测试串行通过（45 个测试） |
| `npm run build` | 通过；`dist/assets/index-BKntySDs.css` 36.98kB、`dist/assets/index-BeBQdYWP.js` 491.69kB |

新增测试覆盖：`StudyLab` 的加载/提交/结果、断线重试与 GTOpen 不可用禁用；前端客户端对 AbortSignal、POST JSON、错误映射与网络失败的处理；Study API 预设结构、排队/取消/缓存、GTOpen busy 与健康检查、HTTP 路由与静态页回退。

### 真实 GTOpen 联调（CPU-only）

GTOpen 版本 `1.54.0`，server level 28；Study API 版本 `0.1.0`。

- **3-way 河牌 ICM**：以 40 次迭代完成，可剥削性 0.1537145%（目标 0.3%），求解用时 1.04 秒；根节点为 Check / Bet 3（50%）/ Bet 6（100%）/ All-in 15；结果写入缓存，再次提交直接 `done + cache_hit`。
- **6-max 翻前 ICM**：为了快速验证链路，联调时将 options 改为 `iterations: 20, targetGap: 1, checkEvery: 20`；20 次迭代、16.37 秒完成，gap 0.4966bb（目标 1bb）。根节点 UTG 的策略为 Fold 88.22%、Raise 2 至 2bb 9.63%、All-in 20bb 2.15%；结果写入缓存，重复请求命中缓存。默认预设仍为 200 次 / 0.05bb；P0 已以 180 次、155.9 秒达到 0.0499bb。
- **缓存与队列**：两次相同请求第二次均命中缓存；任务完成后队列计数恢复为空闲。
- **生产前端**：`http://127.0.0.1:8787/` 返回最新构建；`http://127.0.0.1:5173/` 经 Vite 代理访问 `/api/health` 返回 200。

联调结果存于 `.gtopen/p1-smoke-result.json`（`.gtopen/` 为本地忽略目录）。

### 集成阶段修复的问题

- 旧 Vite dev server 监听了大型 `.gtopen/**` 目录并持续报 watch `EBUSY`、触发全量 page reload，配置变更重启后无响应。已在 `vite.config.ts` 中为 `.gtopen/**` 与 `.study-data/**` 设置 `server.watch.ignored`，停止旧进程并重启；新实例的 `/` 与 `/api/health` 代理均已验证。
- Node 测试运行器默认会为测试文件 spawn 子进程；本机沙箱下报 `spawn EPERM`。`test:server` 改用 `--test-isolation=none` 后在进程内运行，13 个服务测试全部通过。

## 当前运行入口

按 [README](../README.md) 的“启动真实 MTT 研究服务”启动两者后：

- 应用/Study API：<http://127.0.0.1:8787>
- GTOpen 原始页面：<http://127.0.0.1:3737>
- 开发地址（需同时启动 Study API）：<http://127.0.0.1:5173>

服务均绑定回环地址、无鉴权；不要暴露公网。

## 已知限制

- P1 只有三个验证型预设；没有完整的 MTT 题库、学习记录或评分系统。
- 3-way 只有转牌/河牌；4 人以上后翻牌不支持，3-way flop 在 CPU 上不可交互。
- 任务列表和队列在内存中，重启 Study API 会清空；缓存落盘，缓存键包含 GTOpen 指纹与 Study adapter 版本。
- GTOpen 不随仓库分发，必须在本机单独构建并启动。`.gtopen/` 被忽略。
- 本机验证不包含截图级真实浏览器视觉回归；布局与响应式还需要在浏览器中快速过一遍。
- Git 未初始化；按用户要求等 P1 完成后统一打包。

## 下一步

P1 已停在这里，等待确认后再进入 P2：

1. 把 preflop ICM 从“查看根节点策略”升级为翻前题库、作答、频率/EV 反馈与学习记录。
2. 再考虑手牌复盘与 3-way 转牌/河牌后翻牌训练。
