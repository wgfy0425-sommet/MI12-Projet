# docs/modeling — 建模文件归档

本目录放课程要求的过程产物（ReqView 需求、UML/时序、AADL）。原始文件可能来自其他机器或在线工具，**归档副本以本目录为准**。

| 文件 | 来源 | 状态 |
|---|---|---|
| `MI12_PRJ_DEAD_RECKONING.reqw` | 用户提供（2026-11-13），原路径 `F:\学习资料\法国\MI12\` | 2026-10-11 原始版，**保留不动**（19 条需求） |
| `MI12_PRJ_DEAD_RECKONING_v2.reqw` | 2026-11-20 由 `scripts/build-reqw-v2.mjs` 生成 | ✅ V2：23 条需求 + §0 词典，按讲义 `01_Intro_exigences.pdf` 规则重写 |
| `MI12_PDR_sequence.mmd` | 2026-11-13 按 `docs/context.md` §4.1 重建 | ✅ 待你在 mermaid.live 里预览确认 |
| `MI12_PDR.aadl` | 2026-11-13 按 §4.2 重建，`Compute_Execution_Time` 用实测值 | ⚠️ **未经 OSATE 校验**，见下 |

## V2 相对原始版改了什么

依据：课程讲义 `01_Intro_exigences.pdf` p41（质量五条）、p42（一句一事、现在时）、p43（功能与性能不得混写）、p44（不用情态动词、主动语态、给全词典）、p46（不得冗余或矛盾）、p51（唯一标识、按类分组）。

| 类别 | 内容 |
|---|---|
| 新增 | `REQ-F-ACQ-04`（100 ms 平滑）、`REQ-NF-TIME-04`（航向 ≥10 Hz）、`REQ-NF-ENV-03`（iOS 目标）、`REQ-NF-ENV-04`（拒绝授权时的行为） |
| 拆分 | ACQ-03 原来把「范数 + 基线 + 平滑」混在一条 → ACQ-03（范数 + 1 g 基线）+ ACQ-04（平滑）；ACQ-02 的「≥10 Hz」移到 TIME-04 |
| 改写 | 12 条法文文本按现在时 + 主动语态重写；ACQ-01 去掉与其他条目重复的周期；TIME-02 首次出现时展开 `WCET` |
| 新增章节 | `0. DÉFINITIONS ET LEXIQUE`（g、Te、θ0、L、‖a‖、X/Y、PDR、MEMS、WCET、V1/V2） |
| 元数据 | 项目 `description`：`plateforme Android` → `plateforme iOS (iPhone + Expo Go)` |
| **未做** | 没有 `Verification_Method` 属性：讲义没有定义这套方法学（Test/Analysis/Demonstration/Inspection），不引入资料外内容 |

> 计数说明：原始版实际是 **19** 条需求（此前记录里写的 20 是数错了），19 + 4 = **23**。

生成脚本：`node scripts/build-reqw-v2.mjs`（幂等：每次从原始版重新生成，原文件只读）。

### 在 ReqView 里核对这几点

1. 打开 `MI12_PRJ_DEAD_RECKONING_v2.reqw`，确认树形：§0 词典 → 1 功能（5 小节 / 13 条）→ 2 非功能（3 小节 / 10 条）。
2. 法文重音与上下标（a<sub>x</sub>、θ<sub>0</sub>、‖a‖）显示是否正常。
3. 每条的 `priority` 是否保留（P0/P1/P2/P3）；新加的四条为 P1/P1/P0/P0。
4. 历史记录里应能看到「Create」与「attributesChanged」条目。
5. 若 ReqView 提示格式问题，用原始版另存一次对照（`metadata.format` 仍是 2.22）。

## 关于原始版 `.reqw` 的核对结果

ReqView 项目文件是 JSON（`documents[0].data` 为树）。原始副本共 29 个节点 = 10 个章节 + **19 条需求**，`lastChangedOn = 2026-10-11T13:37:48Z`。下表是它相对 V2 的缺口（V2 里已全部补上）：

- **`REQ-NF-ENV-03` 不存在**（笔记说已新增 P0 的 iOS 目标要求）。
- **没有任何数值**：ACQ-01 无 20 ms/50 Hz/g，ACQ-02 无 ≥10 Hz 与 0–360°，ACQ-03 无 50/5 点窗口，INIT-02 无 1 s 与 σ<0.05 g，STEP-01 无 3 点峰与 0.15 g，STEP-02 无 320 ms，STEP-03 无「保留最大振幅」的合并定义，POS-01 无 0.7–0.9 m 与默认 0.75 m，POS-02 无航向约定与公式。
- **`Verification_Method` 属性完全没有**（每条只有 `text`、`priority`）。
- `REQ-NF-ENV-01` 仍是 V1 措辞（“不依赖任何网络/卫星基础设施”），不是 V2 的「计算不用网络、局域网仅用于部署」。
- `REQ-NF-ENV-02` 仍是“交付 Android/IOS 可执行包”，而确认后的口径是「交付 Expo 源码、经 Expo Go 演示」。
- `REQ-F-UI-02` 仍写 Google Maps API（已改为 Apple 地图）。
- `REQ-F-STEP-01` 仍写“垂直加速度峰”，而实现与 ACQ-03 的修订都用加速度**范数**。
- 项目 `description` 仍写 `plateforme Android`。

结论：原始版**不是**需求 V2。V2 已由 `scripts/build-reqw-v2.mjs` 生成到 `MI12_PRJ_DEAD_RECKONING_v2.reqw`，原始版保留作对照。

## 待办

1. ~~重建 V2 版~~ → 已生成 `MI12_PRJ_DEAD_RECKONING_v2.reqw`，待你在 ReqView 里打开核对。
2. ~~补 `Verification_Method`~~ → 不做（讲义未定义该方法学）。
3. `.mmd` 与 `.aadl` 已归档；AADL 仍待 OSATE 校验。

---

## `MI12_PDR.aadl` — 需要在校验器里确认的点

文件按 AADL 2.0 标准写，但**本机没有 OSATE，也没装 VS Code 的 AADL2 扩展**，所以没被任何解析器加载过。校验时重点看：

1. `Data_Size` / `Memory_Size` 单位是否被接受（`12 Bytes`、`512 MByte`）；
2. `Compute_Execution_Time => 5 us .. 15 us;`（取自 `docs/wcet.md` 实测值 ×3 余量）是否是合法的 `Time_Range`；
3. `Dead_Reckoning_Thread` 用 `Dispatch_Protocol => Sporadic` + `Deadline => 320 ms`；**AADL 没有标准的「最小到达间隔」属性**，320 ms 只体现在注释与 Deadline 里。若你的 OSATE 版本有性质可加，再加；
4. 系统实现里的 `Actual_Processor_Binding` / `Actual_Memory_Binding` 是否只是警告；
5. 线程优先级按 RMS 设定（20 ms 周期 40/35，偶发 20，UI 100 ms 为 10），占 CPU 估计 ≈ 0.002 %（按实测 0.5 µs / 20 ms）。

线程与需求的对应关系：

| 线程 | 周期 / 触发 | 需求 |
|---|---|---|
| `Acquisition_Thread` | 周期 20 ms | ACQ-01 / ACQ-02 / TIME-01 |
| `Step_Detection_Thread` | 周期 20 ms | STEP-01/02/03，TIME-02（WCET 范围） |
| `Dead_Reckoning_Thread` | 偶发（间隔 ≥ 320 ms） | POS-01 / POS-02 |
| `UI_Thread` | 周期 100 ms | UI-01 |
