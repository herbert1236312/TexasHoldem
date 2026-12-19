# Poker GTO Lab

面向 MTT 锦标赛训练的本机德州扑克学习应用。翻前范围、赔率、单挑后翻牌与 6-max AI 对战默认在浏览器中运行；P1 的“研究求解”页通过本机 Study API 调用 GTOpen，支持 6-max 翻前 ICM 与 3-way 后翻牌 ICM；P2 新增“翻前 ICM”页，用本地预计算的 GTOpen 牌库练习 6-max MTT 翻前的行动频率与 EV。应用不依赖云端账户或公共在线服务。

## 功能

- **推弃练习**：按 6-max / 9-max 牌桌、位置和 1–25BB 筹码深度，判断全下还是弃牌；作答后展示 Nash 混合频率和 13×13 范围矩阵。
- **单挑推弃**：0.5/1 盲注的单挑 Nash SB 全下 / BB 跟注练习，同样给出频率与范围。
- **开局范围**：6-max 100BB 的 UTG / HJ / CO / BTN / SB 开局加注或弃牌边界练习。
- **河牌赔率**：随机生成河牌局面，练习用精确对随机手牌胜率比较底池赔率；显示组合数、门槛与跟注 EV。
- **求解器练习**：在浏览器 Web Worker 里运行真实的 [ucsandman/postflop](https://github.com/ucsandman/postflop) WASM 求解器，提供 4 个单挑后翻牌场景。求解完成后展示根节点范围策略、单手牌混合频率练习与策略命中统计。
- **研究求解（P1，本地服务）**：新增第七个页面，调用本机 [GTOpen](https://github.com/MatthewPDingle/GTOpen) HTTP 服务；内置 6-max 翻前 ICM 20BB 终桌、3-way 转牌 ICM、3-way 河牌 ICM 三个预设。支持任务排队、进度、取消、硬件/模型提示、根节点行动频率、组合级策略、原始节点数据、版本标识与结果缓存；前端只通过本机 Study API 连接 GTOpen。
- **翻前 ICM 训练（P2，固定牌库）**：第八个页面。内置 10BB 终桌、20BB 终桌、20BB 卫星赛三套 MTT 翻前 ICM 牌库，每套 14 个决策点（开池与面对开池）、169 手牌类；随机抽手牌作答，反馈行动频率 / EV 与最高频命中统计，可点击 13×13 范围矩阵并切换行动。牌库由本机 GTOpen 预计算，练习时直接读取 JSON，不现场求解。
- **AI 对战**：6 人单桌 MTT，起始 1500 筹码，每 8 手升级盲注；支持弃牌、过牌、跟注、加注/下注的滑块与底池比例快捷按钮，直到淘汰对手或自己出局。
- 响应式桌面 / 移动端布局。

## 本地运行

需要 Node.js 22.12 或更高版本。

```bash
npm install
npm run dev
```

开发地址默认是 <http://127.0.0.1:5173>。

```bash
npm run build      # TypeScript 检查 + 生产构建
npm run preview    # 预览 dist 产物
```

“求解器练习”需要浏览器支持 Web Worker 与 WebAssembly，请通过本地服务器或 HTTPS 访问，不要直接双击打开 `index.html`。Vite 开发服务器已忽略 `.gtopen/` 与 `.study-data/` 目录的监听，避免大型本地求解器目录拖慢热更新。

### 启动真实 MTT 研究服务

“研究求解”页需要同时运行 GTOpen 与 Study API。GTOpen 不在 npm 依赖内，本项目的本机 P0 构建方式与验证见 [docs/p0-gtopen-feasibility.md](docs/p0-gtopen-feasibility.md)。

```powershell
# 终端 A：启动本地 GTOpen（路径来自当前 P0 构建）
cd D:\TexasHoldem\.gtopen\src\GTOpen-4331332d072e91cac4450fbd74e7f3c3901a1c40
$env:GTOPEN_HOST = '127.0.0.1'
$env:PORT = '3737'
.\target\p0\release\gto-server.exe
```

```powershell
# 终端 B：构建前端并启动 Study API（API + 静态前端）
cd D:\TexasHoldem
npm run build
npm run study
```

然后打开 <http://127.0.0.1:8787>。`npm run study` 默认在 `127.0.0.1:8787` 提供 API，同时托管 `dist/` 静态文件；GTOpen 默认地址是 `http://127.0.0.1:3737`。如果使用开发模式，保持 Study API 运行，另开终端执行 `npm run dev`，通过 <http://127.0.0.1:5173> 访问，Vite 会把 `/api` 代理到 8787。

两个服务都只绑定回环地址且没有鉴权，不要把端口暴露到公网。`.gtopen/` 与 `.study-data/` 已在 `.gitignore` 中忽略；换机器或重新克隆后需要重新构建并启动 GTOpen。Study API 的环境变量、接口与缓存规则见 [study-server/README.md](study-server/README.md)。

### 生成翻前 ICM 牌库

“翻前 ICM”页只读取 `study-server/drills/` 中的固定牌库，练习时不需要 GTOpen；只有在重新生成牌库时才需要 GTOpen 已启动且空闲。

```powershell
# 终端 A/C：确保 GTOpen 与 Study API 已启动
npm run build:drills
```

脚本会依次求解 3 个场景（默认 500 次迭代、目标 gap 0.05、每 20 次检查）并写出 3 个 JSON，CPU 上约两分钟。可用 `--only mtt-final-20bb` 只重算一个场景，也可用 `--iterations`、`--target-gap`、`--check-every` 调整；`--out` 可改输出目录。Study API 每次请求都重新读取牌库目录，重新生成后刷新页面即可。

## 验证

```bash
npm run typecheck
npm test           # 前端 Vitest + Study API Node 测试
npm run build
```

当前基线：**11 个前端测试文件共 37 个测试，加上 4 个 Study API 测试文件共 17 个测试；合计 15 个文件、54 个测试通过。** 覆盖牌力比较、翻前数据、河牌精确胜率、引擎下注/边池/短码全下不重开加注、多手 AI 全自动对局、TOML 配置生成、求解器面板交互、研究求解页面状态与重试、翻前牌库生成器的路径/手牌映射与固定牌库校验、Study API 预设/排队/取消/缓存/GTOpen 故障与 HTTP 路由（含 `/api/drills`）、翻前 ICM 页面加载/作答/范围选择/错误重试，以及八个功能页面的 DOM 切换。

浏览器内求解器还做了真实 WASM 验证：在 Node 中直接加载 `public/solver` 的 web 绑定，完成小范围河牌混合策略场景（11/12 个组合、100 次迭代、策略长度 22）；通过模拟浏览器 Worker 协议再次跑通同一场景；旗舰转牌场景（2604 个树节点）在 Node 中以 300 次迭代达到 0.181% 底池可剥削性。`npm run build` 后会确认 `dist/` 包含 solver 的 JS 胶水、Worker 与 901KB WASM 文件。

P1 研究链路已在本机用真实 GTOpen 1.54.0（CPU）联调：3-way 河牌以 40 次迭代达到 0.154% 可剥削性，用时约 1.04 秒；6-max 翻前 ICM 以放松的测试参数在 20 次迭代、16.4 秒完成，gap 0.497bb；两次相同请求均第二次命中缓存。默认 6-max 预设的目标是 200 次迭代 / 0.05bb，P0 实测 180 次迭代、155.9 秒达到 0.0499bb。`npm run build` 产物已确认由 8787 的静态服务正常返回，5173 的 `/api/health` 代理也已验证。详细记录见 [docs/p1-study-server.md](docs/p1-study-server.md)。

P2 翻前 ICM 牌库已在本机用真实 GTOpen 1.54.0（CPU）生成并落盘：3 套牌库、每套 14 个决策点与 169 手牌类（每套 2366 道题）。10BB 终桌用 60 次迭代、gap 0.049929 达到目标，耗时 19.7 秒；20BB 终桌 140 次迭代、gap 0.037253、43.8 秒；20BB 卫星赛 160 次迭代、gap 0.048085、54.7 秒（目标 gap 均为 0.05）。`/api/drills` 与 `/api/drills/mtt-final-20bb` 已通过 Study API 8787 与 Vite 5173 代理验证，8787 提供的是含 P2 的新构建；真实页面只做了 DOM 测试，**没有截图级视觉回归**。P2 的求解场景、模型边界与联调记录见 [docs/p2-preflop-icm.md](docs/p2-preflop-icm.md)。

说明：本次交付环境没有可用的真实浏览器窗口，因此隐藏的布局/视觉问题建议在本机浏览器里快速过一遍；上述验证覆盖了逻辑、数据、构建与求解器调用链，但不构成截图级视觉回归。

## 训练口径与数据

- **RangeMyHand 推弃数据**：chipEV Nash，无 ante、无 ICM，1–25BB，6-max / 9-max；仅作翻前推弃训练。6-max 数据没有 HJ 席位，练习界面按数据实际存在的席位展示。数据许可 CC BY 4.0，署名见页脚与 `src/data/push-fold-ranges.json`。
- **单挑 Nash 与 6-max RFI**：来自 `cpunk7385-sys/preflop-ranges`（CC0）。单挑为 0.5/1 盲注的 SB jam / BB call；RFI 是 6-max 100BB 的简化单次 raise/fold 范围，不包含跟注、3bet、MTT ante 或 ICM。文件头与页脚均标注了真实来源。
- **浏览器求解器练习**：单挑后翻牌、chipEV、DCFR。学习场景的翻前范围是近似范围，不是翻前求解结果；不支持翻前、多人底池或 ICM。策略展示按具体花色组合计算，范围整体策略按 OOP 全部组合平均。旗舰转牌场景在当前设备上可能需要数秒。
- **MTT 研究求解（GTOpen）**：6-max 翻前 3 人以上仍在牌局的叶子使用 `coupled_deck_v1` 近似；ICM 下不做 blocker correction，也不能把结果当作完整锦标赛策略表。3-way 后翻牌是 GTOpen beta，仅支持转牌/河牌；不支持 4 人及以上后翻牌。ICM 要求 rake 为 0。所有频率都是特定范围、下注菜单、筹码/奖金结构与收敛阈值下的建模结果。本机 CPU 上 3-way flop 全树不可交互（P0 压力测试约 0.046 iter/s），因此 P1 不提供该预设。
- **翻前 ICM 固定牌库（P2）**：6-max，位置 UTG/HJ/CO/BTN/SB/BB；10BB / 20BB 终桌与 20BB 卫星赛，BB ante 1BB，开池 2BB、加注 ×3、最多 3 次加注、超过 30% 筹码直接全下，`leafnet` v4，ICM `stack_off` 0.4。终桌奖池比例为 100/60/40/25/15/10，卫星赛为 100/100/0/0/0/0（按比例缩放不影响策略）。每个脚本决策点取 GTOpen 根节点或路径节点，频率为混合策略；EV 是 GTOpen 的 BB 等价（ICM 下按 prize-equity 变化 × 总筹码 / 总奖池换算）。受 30% 规则影响，面对开池的节点只有 Fold / Call 2BB / All-in 20BB 三种行动，不是完整 3-bet 树。牌库是特定模型下的结果，不是完整锦标赛唯一解。
- **AI 对战**：阶段一的启发式 AI，不是实时 GTO 求解器。翻前使用上述范围表并按人数插值/映射；面对加注和翻后用 Chen 分数、对随机手牌的 Monte Carlo 胜率与底池赔率决定行动。不要把它当作标准答案，AI 对战的每一步也没有调用求解器。
- **河牌赔率**：对手手牌按均匀随机的未公开牌枚举，不等于 solver 的范围策略；这是一个底池赔率与胜率的专项训练。

## 项目结构

```
study-server/      本地 Study API（Node ESM）
  presets/         preflop / 3-way turn / 3-way river 三个 GTOpen 输入
  drills/          三套 P2 翻前 ICM 固定牌库 JSON
  test/            Node 测试（预设、牌库读取、服务状态机、HTTP 路由）
  app.mjs          /api 路由与 dist 静态托管
  job-service.mjs  排队、取消、状态轮询、缓存与结果适配
  gtopen-client.mjs  GTOpen HTTP 适配器
  drills.mjs       固定翻前牌库读取与校验
  preflop-drills.mjs 翻前 ICM 场景定义、路径与牌库构建
  store.mjs        文件缓存
  index.mjs        环境变量、监听与优雅关闭
scripts/
  build-preflop-drills.mjs 用本机 GTOpen 预计算 P2 固定牌库
src/
  study/           Study API 类型与客户端
  components/      PlayingCard、RangeMatrix、各练习模块、SolverTrainer、StudyLab、PreflopIcmTrainer、BattleTable
  game/            types、engine（发牌/下注/边池/结算）、ai
  lib/             cards、evaluator（牌力）、equity、preflop、chen
  solver/          SolverSpot 定义与 solver TOML 生成
  data/            开源翻前范围 JSON
  App.tsx          八个功能入口
  styles.css       界面与响应式布局
public/solver/     ucsandman/postflop 构建产物、Worker 与 MIT 许可
docs/              P0 可行性报告、P1 研究服务报告、P2 翻前 ICM 报告
```

浏览器内的引擎、范围数据与 TOML 生成逻辑是纯函数，可独立测试；浏览器求解器 WASM 在 `public/solver/` 中随构建原样复制，由 `SolverTrainer` 懒加载并按需启动 Worker。真实 MTT 求解跨进程运行：`StudyLab` → Study API（8787 端口）→ GTOpen（3737 端口），避免把 CPU 求解器塞进浏览器。

## 求解器许可与来源

### 浏览器求解器

求解器来自 [ucsandman/postflop](https://github.com/ucsandman/postflop)，WASM 构建自 main 分支的 `5fc7ee3d92b823b6c58e4f58cbee7d50d5e9e6de`（2026-09-02），许可信息见 `public/solver/LICENSE`（MIT）。本项目的练习场景配置位于 `src/solver/spots.ts`，WASM 加载与消息协议位于 `public/solver/worker.js`。

### GTOpen

本地研究服务调用 GTOpen 1.54.0，固定提交为 `4331332d072e91cac4450fbd74e7f3c3901a1c40`，来源为 [MatthewPDingle/GTOpen](https://github.com/MatthewPDingle/GTOpen)，许可为 Apache-2.0。GTOpen 源码、工具链与编译产物位于 `.gtopen/`，该目录不进入本项目仓库或前端构建产物，需要在本机单独构建并启动。P1 输入 JSON 位于 `study-server/presets/`；P2 固定牌库由同一版本生成，位于 `study-server/drills/`。接入代码与调用边界见 `study-server/README.md`。若后续把 GTOpen 一起打包分发，需要同时遵守 Apache-2.0 的许可证与 NOTICE 要求。

## 已知边界

- 当前切换功能页会卸载对应组件；浏览器求解器练习、AI 锦标赛等会重新开始。研究求解的本地任务在服务端继续，切回后可从“最近任务”重新打开；任务列表与排队状态只保存在 Study API 进程内，重启 Study API 会清空，落盘缓存仍保留。
- Study API 一次只运行一个求解任务，其余任务排队；没有鉴权，只应在本机回环地址运行。研究求解（P1）只提供三个验证型预设，不是完整 MTT 场景库。翻前 ICM（P2）只提供三套固定牌库（10BB / 20BB 终桌与 20BB 卫星赛，每套 14 个决策点 × 169 手牌类），不含跟注开池、limp、独立的 3-bet 菜单、任意筹码深度 / 奖池或持久化学习记录；页面内的作答统计切换功能页会重置。
- P1 不支持 4 人以上后翻牌；3-way 只先开放转牌/河牌。翻前结果依赖 `coupled_deck_v1` 等模型近似，不保证是完整锦标赛的唯一最优策略。
- 河牌训练是对随机手牌的精确枚举，不是 solver 的范围策略；AI 翻后也是启发式，不是 GTO 解。
- 推弃、单挑与 RFI 分别有各自的数据口径，详见上节；不要把它们直接当作 MTT ICM 的最终答案。
- 浏览器内的 ucsandman 求解器仍是单挑 chipEV，不支持翻前、多人底池或 ICM；它现在的角色是轻量、即时的单挑后翻牌练习。真实 MTT 研究需要 GTOpen。
- 本机验证没有真实浏览器窗口；布局、可拖拽滑块与移动端细节仍需在真实浏览器里做视觉回归。

## 后续方向

- 扩充翻前 ICM 牌库：更多筹码深度、奖池、位置路径与加注菜单，并加入持久化学习统计。
- P3：手牌记录、回放与逐决策复盘；只对能力范围内的局面标注求解结果。
- P4：3-way 转牌/河牌后翻牌训练；3-way flop 等 GPU 或离线预计算方案。
- 让 AI 对战参考真实翻前范围与 ante/ICM，并明确标注启发式并非 GTO。

P1 与 P2 已完成并验证；后续部分需等待确认后再开始。
