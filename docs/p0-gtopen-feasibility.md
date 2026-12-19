# P0 可行性报告：GTOpen 本地求解

日期：2026-12-19
范围：只验证 GTOpen 原始求解器能否在本机构建、运行并完成 ICM 求解。P0 没有接入现有应用前端，也没有改服务层。

## 结论

**P0 通过，但有明确边界。**

- 6-max 翻前 ICM（20bb 终桌模型、BB ante、简化下注菜单）在本机 CPU 上收敛：180 次迭代、155.9 秒，best-response gap 0.0499 bb（目标 0.05）。进程峰值内存 147.4MB。
- 3-way 后翻牌 ICM 的 river 和 turn 都能求解：turn 树 42,388 个节点，120 次迭代、34.9 秒，exploitability 0.212%（目标 0.3%）。
- 3-way **flop** 全树在 CPU 上不实用：压力测试树 5,464,628 个节点、1.37 亿 entries，运行 153 秒只完成 7 次迭代，exploitability 仍为 15.69%，已手动停止。

因此可以进入 P1，但 3-way 后翻牌项目应先把 turn/river 作为可交互范围；3-way flop 需要 GPU 或作为离线预计算任务处理。不能承诺“任意 3-way flop 都能本地实时求解”。

以上 `gap` 和 `exploitability` 都是 GTOpen 在其建模博弈内的 best-response 指标；ICM 是一般和博弈，不能把它当成单人和 zero-sum 下的唯一 Nash 保证。

## 本机环境

| 项目 | 值 |
|---|---|
| 系统 | Windows 11 Home China，10.0.26300 |
| CPU | 13th Gen Intel Core i5-13500H，16 个逻辑处理器 |
| 内存 | 15.7GB；无可用 NVIDIA GPU / CUDA |
| GTOpen 版本 | 1.54.0，server level 28，commit `4331332d072e91cac4450fbd74e7f3c3901a1c40` |
| 许可证 | Apache-2.0 |
| 构建工具链 | Rust 1.100.1 GNU (`x86_64-pc-windows-gnu`) + w64devkit 2.12.1 / GCC 16.2.0 |
| 服务 | `gto-server.exe`，CPU-only build，8 个 solver threads，`127.0.0.1:3737` |

没有 NVIDIA 显卡，因此下面所有 solve 都是 CPU 结果。

## 构建与运行

GTOpen 当前没有可直接使用的官方 release 二进制，从源码构建。构建过程遇到并解决了三个环境问题：

1. Cargo 通过系统 TLS 访问 crates.io 失败（Schannel `SEC_E_NO_CREDENTIALS`）。下载 75 个 registry crate 到本地 vendor 目录，并用 `--offline --locked` 构建。
2. Rust GNU 工具链链接时报 `ld.exe: cannot find -lgcc_eh`。把 Rust 自带的 `self-contained/libgcc_eh.a` 放到 w64devkit 的 GCC 库目录后解决。
3. PowerShell 内嵌引号传 `--config` 的 TOML 参数会被剥掉引号，改用独立的 Cargo config 文件。

构建结果：

- 构建耗时：5 分 10 秒。
- 可执行文件：`.gtopen/src/GTOpen-4331332d072e91cac4450fbd74e7f3c3901a1c40/target/p0/release/gto-server.exe`（10,272,564 字节）。
- `/api/version` 返回 200；`/` 也返回 200，GTOpen 自带网页可用。
- 报告时服务仍在 `http://127.0.0.1:3737` 运行，并保留最近求解的 3-way turn 局面。

## 测试结果

| 测试 | 树规模 | 迭代与收敛 | 耗时 | 内存 / 备注 |
|---|---|---|---|---|
| 6-max 翻前 ICM，20bb | 11,597 节点；5,466 个行动节点 | 180 次；gap 0.0499 bb，目标 0.05 bb | 155.9 秒 | 进程峰值工作集 147.4MB；`realization_note` 为空，leafnet 生效 |
| 3-way river ICM | 220 节点；93 个行动节点 | 40 次；exploit 0.154%，目标 0.3% | solve 0.77 秒；总 1.03 秒 | tree arena 约 0.03MB |
| 3-way turn ICM | 42,388 节点；1,170,617 entries | 120 次；exploit 0.212%，目标 0.3% | solve 34.9 秒；总 35.8 秒 | 约 3.44 iter/s；tree arena 5.36MB |
| 3-way flop 压力测试 | 5,464,628 节点；137,048,786 entries | 7 次后手动停止；exploit 15.69% | 153.2 秒 solve 时间 | 约 0.046 iter/s；arena 635.6MB（f32 1,096.4MB）；进程峰值约 993MB |

### 6-max 翻前 ICM

配置：20bb、UTG/HJ/CO/BTN/SB/BB、BB ante 1bb、小盲 0.5bb、终桌 payout 100/60/40/25/15/10、单一 open size 2bb、3x 加注倍数、最多 3 次 raise、无 limp、开启 all-in、`leafnet` / net v4、rake 0。这是一个刻意缩小的 P0 场景，不是完整 6-max MTT 抽象。

- 构建：11,597 节点，估计 arena 15.7MB。
- ICM 数据：18,936 个 outcomes；`multiway_equity_model` 为 `coupled_deck_v1`。
- 180/200 次迭代，`stop_reason: target_reached`。
- 根节点（UTG，底池 2.5bb）：Fold 76.90%，Raise 2bb 23.08%，All-in 20bb 0.024%。
- 手牌层样本：AA/KK/QQ 基本 100% raise；A5s 约 89.4% raise、10.1% fold；72o 100% fold。
- 状态中的 `realization_note` 为空，说明 leafnet 模型加载成功，没有回退到 static model。

### 3-way turn ICM

配置：board `Qs Jh 2h 8c`，底池 6bb，三家各 25bb，payout 50/30/20，rake 0；turn/river 的 bet 菜单 75%，raise 菜单 60%，最多 1 次 raise，开启 all-in。范围是偏窄的 CO/BTN/BB 强牌范围，用于 P0 验证，不是生产用范围。

- 根节点（OOP，底池 6bb）：Check、Bet 4.5bb（75%）、All-in 25bb。
- 单手牌示例（JdJc）：Check 98.13%，Bet 1.87%，All-in 约 0。这证明 `mw/node` 能返回按 combo 的策略。
- 这是目前最有参考意义的 3-way 后翻牌结果：CPU 上可用，但树需要控制在数万节点级别。

### 3-way river ICM

配置：board `Qh 9d 4c 3s 2h`，底池 6bb，三家各 15bb，payout 50/30/20，rake 0；river bet 菜单 50%/100%，raise 60%，最多 1 次 raise，开启 all-in。根节点有 Check、Bet 3bb、Bet 6bb、All-in 15bb。

### 3-way flop 压力测试

配置：board `Qs Jh 2h`，底池 6bb，三家各 30bb，payout 50/30/20，rake 0；flop bet 50%，turn/river bet 75%，raise 60%，最多 1 次 raise，开启 all-in。三家范围约为 28/27/34 个 hand class。

这是一个中型而非极端的 flop 树，但已经膨胀到 5.46M 节点、1.37 亿 entries。CPU 上仅有 0.05 iter/s 左右，收敛到可学习精度没有现实可行性。若后续需要 3-way flop，优先考虑 GPU，或只离线预计算少量局面。

## 模型与结果边界

- GTOpen 的翻前求解是一个**建模求解器**，不是把翻前到河牌全部展开。3 人或更多在翻牌圈的叶子用 `coupled_deck_v1` 近似；ICM 下不做 blocker correction。单看根节点频率不足以判断模型精度。
- 3-way postflop 是 beta，支持最多 3 人；**不支持 4 人及以上**后翻牌，也没有 guarantee of a Nash equilibrium。3-way ICM 下每次迭代比 chipEV 更慢。
- ICM 局面要求 rake 0；本次所有 ICM 测试均设 rake 0。
- 6-max 翻前测试使用的是窄菜单、20bb、无 limp 的配置。真实 MTT 需要更多 stack depth、open/limp/3bet/4bet 组合、不同 payout 和更广范围；成本和缓存需求会明显增加。
- P0 只验证 GTOpen 原始 solver 和 API 可用，不包含服务层、缓存、与 React 界面的对接，也不包含 4-way 能力。

## P0 判定与建议

**判定：通过，可以进入 P1。**

建议 P1 的范围：

- 先接 turn/river 的 3-way ICM，flop 只保留“离线预计算/后续 GPU”选项。
- 6-max 翻前 ICM 使用缓存，避免每次打开训练页都重新求解。
- 继续保持 localhost-only 架构；不要把 CPU solver 放到浏览器里，也不要把它包成公开在线服务。

P1 尚未开始，等待确认。

## 产物与复现入口

- 报告：`docs/p0-gtopen-feasibility.md`
- 6-max 翻前输入与脚本：`.gtopen/p0/preflop-6max.json`、`.gtopen/p0/run-preflop.mjs`
- 6-max 翻前结果与日志：`.gtopen/p0/preflop-6max-{spot,solve,root}.json`、`.gtopen/p0/preflop-6max-run.log`
- 3-way 输入：`.gtopen/p0/postflop-3way-{river,turn,flop}.json`
- 3-way 脚本与 turn 结果：`.gtopen/p0/run-mw.mjs`、`.gtopen/p0/postflop-3way-turn-{run.log,solve.json,root.json}`
- 3-way river / flop 日志：`.gtopen/p0/postflop-3way-{river,flop}-run.log`
- 构建日志：`.gtopen/build-p0.log`（UTF-16，读取时需要指定编码）
- 源码与编译产物：`.gtopen/src/GTOpen-4331332d072e91cac4450fbd74e7f3c3901a1c40/`

说明：3-way river 的 JSON 结果文件在后续 flop 压力测试时因输出前缀相同而被覆盖；river 的原始结果以 `postflop-3way-river-run.log` 为准。`.gtopen/` 已在项目根 `.gitignore` 中忽略。
