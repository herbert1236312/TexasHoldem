# P2 交付报告：翻前 ICM 练习

日期：2026-12-19
范围：把 P1 的本地 GTOpen / Study API 链路用于 6-max MTT 翻前 ICM 练习：生成固定牌库、读取牌库、作答评分、频率/EV 反馈和范围矩阵。P2 不做 P3 的手牌复盘、P4 的 3-way 后翻牌训练，也不改动 P1 研究求解页。

## 结论

**P2 通过。** 应用新增第八个“翻前 ICM”页，内置三套用本机 GTOpen 1.54.0（CPU）真实求解并落盘的固定牌库。练习时直接读取 JSON，不现场调用求解器；因此页面响应不受求解速度影响。

牌库是特定模型下的结果：6 人桌、简化下注菜单、固定奖池结构与 `coupled_deck_v1` 等近似，不等同于完整 MTT 的唯一最优策略。详见“训练口径与边界”。

## 交付内容

### 数据与生成

- 新增 `scripts/build-preflop-drills.mjs`：检查 GTOpen 翻前会话是否空闲，逐场景建立树并求解，读取 14 个决策点的节点与 action EV，校验后写出牌库 JSON。
- 新增 `study-server/preflop-drills.mjs`：三套场景配置、14 个决策点定义、GTOpen 169 手牌类索引映射与牌库构建/校验。
- 新增 `study-server/drills.mjs`：读取、校验和摘要固定牌库；目录由 `STUDY_DRILLS_DIR` 配置，默认 `study-server/drills`。
- 生成牌库：`study-server/drills/mtt-final-10bb.json`、`mtt-final-20bb.json`、`mtt-satellite-20bb.json`。
- `study-server/gtopen-client.mjs` 新增 `preflopActionEvs(path)`，读取 GTOpen 的 `/api/preflop/action-evs`。
- `study-server/app.mjs` / `index.mjs`：新增 `GET /api/drills`、`GET /api/drills/:id`，并在启动时注入固定牌库读取器。

### 三套固定牌库

公共配置：6-max，位置 UTG / HJ / CO / BTN / SB / BB；BB ante 1BB；不开池 limp；开池加注 2BB；加注倍率 ×3；最多 3 次 raise；当加注超过 30% 筹码时直接全下；`leafnet` v4；ICM `stack_off = 0.4`；rake 为 0；目标 gap 0.05。

| id | 筹码 / 场景 | 奖池比例 | 求解结果 |
|---|---|---|---|
| `mtt-final-10bb` | 10BB 终桌 | 100/60/40/25/15/10 | 60 次迭代，gap 0.049929，约 19.7 秒 |
| `mtt-final-20bb` | 20BB 终桌 | 100/60/40/25/15/10 | 140 次迭代，gap 0.037253，约 43.8 秒 |
| `mtt-satellite-20bb` | 20BB 卫星赛 | 100/100/0/0/0/0 | 160 次迭代，gap 0.048085，约 54.7 秒 |

每套牌库包含 14 个决策点：`utg-rfi`、`hj-rfi`、`co-rfi`、`btn-rfi`、`sb-rfi`、`hj-vs-utg`、`co-vs-utg`、`btn-vs-utg`、`sb-vs-utg`、`bb-vs-utg`、`co-vs-hj`、`sb-vs-btn`、`bb-vs-btn`、`bb-vs-sb`；每个决策点 169 手牌类，共 2366 道题。

由于“超过 30% 筹码直接全下”的菜单，面对开池的节点只显示 `Fold` / `Call 2` / `All-in`，没有小型 3-bet 分支。这是本轮牌库的明确范围，不是完整 3-bet 树。

### 前端

- 新增 `src/components/PreflopIcmTrainer.tsx`：牌库选择、决策点分组、按组合权重随机抽题、作答后给出最优行动（按最高频行动）与频率/EV 反馈、13×13 范围矩阵、行动切换、会话内最高频命中统计、错误重试。
- `src/components/RangeMatrix.tsx`：新增可选 `onSelect`，支持点击与键盘选择手牌类。
- `src/App.tsx`：第八个“翻前 ICM”页；`src/styles.css`：新页面样式。
- `src/study/types.ts` / `src/study/client.ts`：`DrillSummary` / `DrillDeck` 类型与 `/api/drills` 客户端方法。
- `package.json`：新增 `npm run build:drills`。
- 新增测试：`PreflopIcmTrainer.test.tsx`、`study-server/test/drills.node.mjs`；扩展 App、客户端与 HTTP 路由测试。

## 验证结果

| 检查 | 结果 |
|---|---|
| `npm run typecheck` | 通过 |
| `npm run test:unit` | 11 个文件、37 个测试通过 |
| `npm run test:server` | 4 个文件、17 个测试通过 |
| `npm test` | 前后端串行执行，15 个文件、54 个测试通过 |
| `npm run build` | 通过；`dist/assets/index-Bimb2gsA.css` 41.51kB、`dist/assets/index-ji984Qjy.js` 506.92kB（Vite 提示 chunk 超过 500kB，非失败） |
| 真实牌库 | 3 套均已生成并通过校验；每套 14 个决策点 × 169 手牌类 |
| 真实 Study API | `GET /api/health` 的 GTOpen 连接为 true（版本 1.54.0）；8787 与 Vite 5173 代理上的 `/api/drills` 均返回三套牌库；`/api/drills/mtt-final-20bb` 返回 14 个决策点 × 169 手牌类 |

求解结果写入 `study-server/drills/`，由 `schemaVersion: 1` 的校验器检查；重新生成时必须通过目标 gap，否则不写入。牌库摘要包含 GTOpen 版本、迭代次数、目标 gap、实际 gap 和停止原因。

验证中修复了一处测试断言：UI 把 `70%` 渲染为 `70.0%` 且拆成多个文本节点，测试改为检查状态区域的完整文本。最终通过。

## 训练口径与边界

- **EV 单位**：GTOpen 的翻前 action EV 在 ICM 模式下以 BB 等价表示，按奖池权益变化 × 锦标赛总筹码 / 总奖池换算；页面使用“BB 等价”标签，不把它当成普通 chipEV。
- **奖池**：只使用相对比例，缩放不改变策略。终桌与卫星赛奖池是 P2 的固定学习场景，不代表完整 MTT 奖池结构。
- **固定牌库**：只有三套 10BB / 20BB / 20BB 场景、14 个决策点。没有跟注开池、limp、独立 3-bet 菜单、更多深度/奖池或翻前其他节点；需要扩大时使用 `npm run build:drills` 重新生成，不能在线任意求解。
- **近似**：`coupled_deck_v1` 处理 3+ 人牌局 leaf；ICM 下不做 blocker correction；`leafnet` 是 GTOpen 的翻前叶节点模型。靶心是建模对局，不是完整锦标赛真实解。
- **学习记录**：标准答案命中统计只在页面会话内；切换功能页会重置，没有持久化。 
- **运行依赖**：练习只读固定牌库，不需要 GTOpen 在线；重新生成牌库需要 GTOpen 已启动且空闲。GTOpen 二进制不随仓库分发。 
- **前端验证**：本机没有可用的真实浏览器窗口；P2 页面通过 jsdom DOM 测试和真实接口验证，没有截图级视觉回归。

## 当前入口

- 应用 / Study API：<http://127.0.0.1:8787>
- GTOpen 原始页面：<http://127.0.0.1:3737>
- 开发地址（需 Study API 运行）：<http://127.0.0.1:5173>

按 README 的“生成翻前 ICM 牌库”（如需重算）和“启动真实 MTT 研究服务”操作。运行产物与 `.gtopen` 相关目录均为本地数据，不进入 npm 前端包。

## 下一步

P2 停在这里，等待确认后再进入 P3：

1. 扩充翻前 ICM 牌库：更多筹码深度、奖池、位置路径与加注菜单，并加入持久化学习统计。
2. P3：手牌记录、回放与逐决策复盘；只对能力范围内的局面标注求解结果。
3. P4：3-way 转牌/河牌后翻牌训练；3-way flop 等 GPU 或离线预计算方案。
