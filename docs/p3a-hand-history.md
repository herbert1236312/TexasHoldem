# P3A 交付报告：手牌记录、持久化与回放

日期：2026-12-19
范围：只交付 P3A——完成 6-max AI 对战的手牌记录、浏览器本地持久化、确定性回放、列表与 JSON 导出/导入。逐决策求解复盘（P3B）、MTT 规则对齐、P2.5 翻前覆盖扩展、P4 3-way 后翻牌与 P5 AI 升级均不在本次范围内。

## 结论

**P3A 通过。** 应用新增第九个“牌局历史”页。AI 对战每完成一手牌，会把“发牌后的初始状态 + 完整动作序列”保存到浏览器 IndexedDB；历史页用同一套 `applyAction` 引擎重放这手牌，因此回放与当时局面一致。支持逐步查看牌面、底池与行动，查看摊牌时的对手底牌、牌局统计，以及全部手牌的 JSON 导出/导入。

这份记录是**回放与归档**，不是 GTO 复盘：当前没有逐决策频率或 EV 标注，历史数据本身也不受求解器影响。P3B 才会在此基础上接入能力范围内的求解结果。

## 交付内容

### 数据模型与重放

- `D:\TexasHoldem\src\history\types.ts`：`HandRecord` 保存 `version`、`id`、`sessionId`、`game: 'ai-battle'`、`startedAt`、`completedAt`、盲注/级别元数据、`initialState` 与 `RecordedHandAction[]`；历史导出格式标识为 `poker-gto-lab/hand-history`，版本 1。
- `D:\TexasHoldem\src\history\replay.ts`：`replayHandStates(initialState, actions)` 重新调用引擎的 `applyAction`，逐步产出每个节点对应的 `HandState`，并校验当前行动者；非法动作会带序号报错。`createHandRecord` 只接受已经结束且有结果的手牌；`summarizeHand` 生成英雄净变化、动作数、终局底池、是否摊牌、公共牌与赢家摘要。
- 关键口径：`result.totalPot` 是引擎结算并退回未跟注部分后的获胜底池。例如 10/20 盲注、英雄按钮位加注到 30、SB/BB 弃牌时，退回未跟注部分后底池为 25、英雄净收益为 +15。这不是记录丢失。

### 本地保存与交换

- `D:\TexasHoldem\src\history\storage.ts`：IndexedDB 数据库名 `poker-gto-lab-history`，对象仓 `hands`，主键 `id`。提供保存、按时间倒序列出、按 ID 读取、批量导入与关闭；导入按手牌 ID 去重，不覆盖已有记录。
- `D:\TexasHoldem\src\history\io.ts`：完整校验手牌结构、52 张牌是否唯一、英雄是否唯一、引擎重放是否合法；`parseHandHistory` 对无效手牌逐条报错并保留可导入的有效手牌，`serializeHandHistory` 导出带格式化换行的 JSON。
- 导出文件包含全部底牌与牌堆状态，**属于本机研究数据，不应随意分享**；导入时的坏记录不会让整个文件无条件崩溃，但会显示错误列表。

### AI 对战自动记录

- `D:\TexasHoldem\src\components\BattleTable.tsx`：每手开始后生成独立的手牌/会话 ID；AI 与英雄的每个动作写入会话动作数组；手牌结束后通过 `createHandRecord` 构建记录并调用 `saveHandRecord`。
- 手牌结束区显示“保存中 / 已保存 / 保存失败”，失败可点击“重试保存”。重复执行对同一 `handId` 是幂等的（同一 ID 覆盖保存）。未结束或中途离开的牌局不会保存。
- 当前对局依然只在内存中；切换功能页会重新开始对局，已经完成并保存的手牌不受影响，可在“牌局历史”找回。

### 历史页面

- `D:\TexasHoldem\src\components\HandHistory.tsx`：空态、读取失败重试、手牌列表、本地手牌/摊牌/动作数统计、选中手牌摘要、导入与导出、部分导入错误提示。
- `D:\TexasHoldem\src\components\HandReplay.tsx`：步进/自动播放/首尾跳转、时间线、行动步骤与当前行动者、公共牌、底池与每个座位状态；对手底牌只在真正摊牌时公开，弃牌结束不公开。
- `D:\TexasHoldem\src\App.tsx`：新增第九个“牌局历史”入口；`D:\TexasHoldem\src\styles.css`：历史与回放布局和响应式样式。
- 仍保留原有限制：错误校验与读取错误有独立提示；损坏记录不会参与摘要计算，但会保留在列表里，选择后由回放区显示错误。

### 测试

新增/扩展：

- `src/history/io.test.ts`（4）
- `src/history/replay.test.ts`（6）
- `src/history/storage.test.ts`（3，使用 `fake-indexeddb`）
- `src/components/HandHistory.test.tsx`（5）
- `src/components/BattleTable.test.tsx`（1；mock 启发式 AI 为固定弃牌，走 UI 完成并验证自动保存）
- `src/App.test.tsx` 扩展了历史存储 mock 与第九个页面的切换断言

P3A 新增 19 个前端测试；前端总数由 37 增至 56。

## 验证结果

| 检查 | 结果 |
|---|---|
| `npm run typecheck` | 通过 |
| `npm run test:unit` | 16 个文件、56 个测试通过 |
| `npm run test:server` | 4 个文件、17 个测试通过（P3A 未改 Study API） |
| `npm test` | 20 个测试文件、73 个测试通过 |
| `npm run build` | 通过；`dist/assets/index-XYLLpcli.css` 48.05kB、`dist/assets/index-CM3I4fKJ.js` 526.89kB（Vite 提示 chunk 超过 500kB，非失败） |
| 生产构建 | `http://127.0.0.1:8787/` 返回本次构建，入口引用 `index-CM3I4fKJ.js` |
| 真实浏览器 | 当前环境没有可用浏览器窗口；未做截图级视觉回归，也未在真实浏览器 IndexedDB 中手工持久化一次 |

测试覆盖包括：行动序列重放与非法动作拒绝、未结束手牌拒绝创建记录、JSON 导入导出往返与坏文件校验、IndexedDB 存取/重复导入（`fake-indexeddb`）、历史页空态/列表/回放步进/导入错误/导出、AI 与英雄动作记录、结束时自动保存、第 9 个页面的 DOM 切换。

## 边界

- 只记录已完成 6-max AI 对战；其他训练模块、P1/P2 求解过程与未完成牌局不进入手牌历史。
- 手牌历史是浏览器本地数据，不跨设备同步；清除站点数据会删除它，迁移时用“导出全部 / 导入 JSON”。
- 只保存“初始状态 + 动作序列”而不是每一步快照，重放依赖当前引擎版本与规则；如果未来规则发生不兼容调整，旧手牌需要迁移或标记为旧规则。当前尚未引入规则版本号。
- 没有逐决策 GTO 评价、EV、频率、失误分或 solver 标注。**P3B 才做这项能力**。
- 当前 AI 对战仍使用简化的 MTT 规则：没有真实 ante、奖池分配与 ICM。规则对齐是下一步，完成后才能把手牌作为真实 MTT 复盘口径。
- 当前没有真实浏览器视觉/持久化回归；生产构建、jsdom 交互与 IndexedDB 测试通过不等于视觉布局已经人工确认。

## 当前入口

- 应用 / Study API：<http://127.0.0.1:8787>
- 开发地址（需 Study API 运行）：<http://127.0.0.1:5173>
- GTOpen 原始页面：<http://127.0.0.1:3737>

AI 对战结束后打开“牌局历史”即可看到自动保存的手牌；无需额外启动 GTOpen 或 Study API。

## 下一步

P3A 停在这里，等待阶段汇报确认后继续：

1. **MTT 规则对齐**：让 AI 对战具备真实 ante、奖池与 ICM 规则，并让手牌记录/重放的规则版本与之一致。
2. P2.5：扩充翻前 ICM 牌库（更多筹码深度、奖池、位置路径与加注菜单，探索小型 3-bet/4-bet 场景）。
3. P3B：基于本机 GTOpen/Study API，对手牌历史中的决策点做能力范围内的求解标注与逐决策复盘；覆盖不到的局面必须明确留空。
4. P4：3-way 转牌/河牌后翻牌训练；3-way flop 等 GPU 或离线预计算方案。
5. P5：AI 对战参考真实翻前范围与规则口径，并明确标注启发式并非 GTO。
