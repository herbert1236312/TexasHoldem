# 交接：换到家里的 PC 继续开发

最后更新：2026-12-20。

旧的“全部做完再迁移 PC”约定已由用户 2026-12-19 的决定取代：这台办公笔记本不带回家，开发转到家里的 PC 继续。本文件就是新机器和新会话的入口。

## 仓库与当前进度

- 仓库：<https://github.com/herbert1236312/TexasHoldem>（公开仓库）
- 默认分支：`main`，应包含 P1、P2、P3A 以及本交接文档。
- 已完成：P0 GTOpen 可行性 → P1 本地研究服务 → P2 固定翻前 ICM 牌库 → P3A 手牌历史/回放。
- 关键提交（历史上）：
  - `132e9f5` 初始导入（P1）
  - `d99b32a` P2 翻前 ICM 训练
  - `8792b5e` P3A 手牌历史与回放
- 最近一次完整验证：TypeScript 通过；20 个测试文件共 73 个测试通过（前端 16 个文件 56 个，Study API 4 个文件 17 个）；构建通过。
- **尚未做真实浏览器截图/布局验证**。本机开发环境没有可用的真实浏览器窗口；IndexedDB 用 `fake-indexeddb` 验证。到家里的 PC 后，建议先用真实浏览器过一遍“牌局历史”和九个功能页。
- 本机忽略目录（不随仓库走）：`.gtopen/`、`.study-data/`、`node_modules/`、`dist/`、`.npm-cache/`、`.handoff-private/` 和 `TexasHoldem-private-handoff-*.zip`。
- 对话记录和更完整的交接状态在仓库外层的私有包中：`.handoff-private/`（同样内容也打成 `TexasHoldem-private-handoff-*.zip`）。它不随 Git 推送，必须单独复制到家里的 PC。

## 到家后的第一次启动

需要：Git、Node.js 22.12 或更高版本、npm。Windows 上建议使用 PowerShell。

```powershell
git clone https://github.com/herbert1236312/TexasHoldem.git
cd TexasHoldem
npm install
npm test
npm run typecheck
npm run build
npm run study
```

打开 <http://127.0.0.1:8787>。这是 Study API + `dist/` 静态前端，覆盖 AI 对战、牌局历史、P2 固定牌库等页面。

开发模式：

```powershell
# 终端 A：Study API（8787）
npm run study

# 终端 B：Vite 热更新（5173）
npm run dev
```

然后访问 <http://127.0.0.1:5173>；`npm run build` 后刷新 8787 也能看到最新构建。

只改前端、看 AI 对战或牌局历史时，不运行 Study API 也可以，但“研究求解”和“翻前 ICM”页需要它。P2 的固定牌库不需要 GTOpen 正在运行；只有 P1 的实时求解、重新生成牌库以及后续阶段才需要 GTOpen。

## 必须重新准备的 GTOpen

GTOpen 的源码、Rust 工具链和编译产物都在本机 `.gtopen/`，**不在仓库里，也不要直接复制过来**。家里的 PC 按自己的环境重新构建：

- 固定版本：`4331332d072e91cac4450fbd74e7f3c3901a1c40`（GTOpen 1.54.0，Apache-2.0）
- 上游仓库：<https://github.com/MatthewPDingle/GTOpen>
- 本机实际走过的 Windows 构建/网络绕行记录：`docs/p0-gtopen-feasibility.md`
- 本机（CPU-only）使用的可执行文件路径曾是 `target\p0\release\gto-server.exe`；换机构建后按自己的构建目录调整。README 里的 `D:\TexasHoldem\.gtopen\...` 只是这台笔记本的示例路径。

标准路线（家里的 PC 有 Visual Studio C++ Build Tools 时优先尝试）：

```powershell
git clone https://github.com/MatthewPDingle/GTOpen.git
cd GTOpen
git checkout 4331332d072e91cac4450fbd74e7f3c3901a1c40

# 需要 Rust 1.98+、C 编译器/Visual Studio C++ Build Tools
cargo build --release -p server --target-dir target\desktop-runtime
```

有 NVIDIA GPU 时，可按上游 README 尝试带 `--features gpu` 构建（并确认 CUDA 环境）；没有 GPU 就用上面的 CPU 构建。启动前设置：

```powershell
$env:GTOPEN_HOST = '127.0.0.1'
$env:PORT = '3737'
.\target\desktop-runtime\release\gto-server.exe
```

然后保持它运行，再启动 `npm run study` 或 `npm run dev`。Study API 默认连接 `http://127.0.0.1:3737`，可以在 Study API 环境变量里改 `GTOPEN_URL`。

如果家里 PC 也缺少 MSVC 工具链，`docs/p0-gtopen-feasibility.md` 记录了这台笔记本用便携 w64devkit + Rust GNU + 离线 vendored crates 的替代路线，可作为备选，不必照搬全部细节。

## 从这台笔记本带走的数据

1. **对话记录与私有交接包**：`.handoff-private/` 中有当前 DSH 对话的完整 Markdown 转录（`conversation.md`）、原始会话事件（`conversation-raw.jsonl`）、`CURRENT-STATE.md`、`NEXT-DSH-PROMPT.md` 和本文件的副本。这个目录以及 `TexasHoldem-private-handoff-*.zip` 被 `.gitignore` 忽略，**不在仓库里，也不会随 git clone/pull 过去**；请把目录或 zip 单独复制到家里的 PC。对话导出由当前 DSH 的官方格式器生成，但它不是当前 DSH 可以直接导入恢复的会话文件；更适合作为历史记录和上下文参考，不要整篇一次性读入。
2. **牌局历史**：保存在当前浏览器的 IndexedDB，不在仓库里，也不会自动同步。如果这台电脑的浏览器里已有想保留的手牌：在离开前打开 8787 → “牌局历史” → “导出全部”，把 JSON 存到云盘/U 盘；到家里的电脑后再导入。请在关机或离开前完成。
3. **不需要带走**：`.gtopen/`、`.study-data/`、`node_modules/`、`dist/`。它们可以重建；`.study-data` 只是求解缓存。
4. **P2 固定牌库**已经在仓库的 `study-server/drills/` 中，无需重新生成。
5. 如果这台浏览器里还有未推送的本地资料，先自行同步；代码仓库本身已经推送。

## GitHub 登录与提交

克隆公开仓库不需要登录。**在家里 push 代码需要 GitHub 登录**；这台笔记本上的凭据不会复制过去。可以使用 Git Credential Manager 登录 `herbert1236312`，或按 GitHub 的方式配置个人访问令牌。

如果 home 的 Git 没有全局身份，可以设置：

```powershell
git config user.name "herbert1236312"
git config user.email "370948050+herbert1236312@users.noreply.github.com"
```

建议每个阶段验证完就本地提交并推送，避免再一次需要从快照迁移。

## 下一步的路线（用户当前目标）

用户要把**不需要商用方案的部分全部做完**。不要只停在 P3A，也不要改用商业 solver/付费牌库。按以下顺序继续，每完成一个阶段先跑验证、提交，然后暂停向用户汇报，不要自动进入下一阶段：

1. **MTT 规则对齐**（下一步，尚未开始）：让 AI 对战具备真实的 ante、盲注结构、奖池/ICM，同口径记录手牌，保证旧版手牌记录仍可回放或明确标注不兼容。当前 AI 对战是 6-max、1500 筹码、每 8 手升盲、无 ante/无奖池；P3A 记录依赖当前引擎。
2. **P2.5 翻前覆盖扩展**：更多筹码深度、奖池、位置路径、真实的小尺寸 3-bet/4-bet；控制求解成本，先验证小场景。
3. **P3B 逐决策复盘**：基于本地 GTOpen/Study API 给牌局历史中的决策点做能力范围内的求解标注和频率/EV 复盘；覆盖不到的局面留空并标明原因，不能伪造覆盖。
4. **P4 3-way 后翻牌**：先做转牌/河牌，家里有 GPU 时再评估 3-way flop 或离线预计算。
5. **P5 AI 升级**：用真实翻前范围、ante/ICM 规则改进 AI；继续明确标注其为启发式，不冒充 GTO。

范围边界：

- 只走免费路线；不采用商业 solver、付费数据和商业 ICM 服务。
- 不支持 4 人及以上后翻牌；3-way flop 受算力限制，不是当前必须完成项。
- 每阶段输出需要验证和汇报；用户要求“完成一个部分之后暂停一下告诉我成果”。

## 给新的 AI 会话的开场

聊天记录**不会随 Git 自动过去**；它被单独放在 `.handoff-private/` 中，需要把这个目录或同名的私有 zip 和仓库一起带到家里的 PC。到家后新开会话，输入：

> 先读项目根目录的 `HANDOFF.md`。然后读 `.handoff-private/README.md` 和 `.handoff-private/CURRENT-STATE.md`；需要历史时用搜索查看 `.handoff-private/conversation.md`，不要一次把整篇读入上下文。当前目标是把不需要商用方案的部分全部做完；下一步从 MTT 规则对齐开始，然后 P2.5 → P3B → P4 → P5。每完成一个阶段先验证并暂停汇报。先从 git status 和 npm test 确认环境，再开始。

## 参考文档

- `README.md`：功能、运行命令、训练口径、已知边界
- `docs/p0-gtopen-feasibility.md`：GTOpen 构建、性能与模型边界
- `docs/p1-study-server.md`：Study API（8787）与真实求解记录
- `docs/p2-preflop-icm.md`：P2 牌库、场景和验证
- `docs/p3a-hand-history.md`：P3A 手牌记录/回放与验证
- `study-server/README.md`：Study API 环境变量、接口、缓存和测试
- `.handoff-private/README.md`：私有交接包说明（不在 Git 中，需单独复制）
- `.handoff-private/CURRENT-STATE.md`：当前状态与接手提示（不在 Git 中）
- `.handoff-private/conversation.md`：当前 DSH 对话的完整 Markdown 转录（不在 Git 中；很大，按需搜索）
