# MI12 PDR — 项目上下文（给 agent 的交接文档）

> 本文件是**仓库内**的项目上下文，任何新会话（桌面端、VS Code、headless）进到 `D:\mi12-pdr` 后先读这里，再动代码。
> 来源：`E:\有的没的\MI12_PDR_contexte_projet.md`（2026-11-13 整理）。原始笔记保留在原处，本文件在其基础上更新了仓库现状、待办状态与工作约定。
> 最后更新：2026-11-13。


> **⚠ 2026-11-26 更新（优先于下文）**
> - **最终需求**是 [`docs/Projet_Exigences_Mingrun_Li_et_Yu_Zhao.docx`](Projet_Exigences_Mingrun_Li_et_Yu_Zhao.docx)：REQ-FCT-01..13、REQ-EXT-01..02、REQ-DR-EXT-03..11。下文及 `.reqw` 中的旧编号（ACQ/INIT/STEP/POS/PERF/TIME、REQ-F-*、REQ-NF-*）**已作废**，仅作历史记录。
> - 代码已对齐新需求：步长自适应 `L = k·(A + B·f)` + 现场标定 k（FCT-06，`src/pdr/stepLength.js`）；加速度计实测频率（EXT-01）；距离估计（DR-EXT-03）；确认一步即刷新并实测延迟（DR-EXT-06）；θ0 到时即完成（iOS 航向是事件驱动的）；按峰值时刻取航向；用传感器时间戳；CSV 会话日志导出；去掉模板页面；单元测试 `npm test`。
> - 「Traitement max」才是真机上的执行时间参考，见 [`docs/wcet.md`](wcet.md) 末节；之前的「不是 WCET」说法有误。
> - 明天的真机测试按 [`tests/protocole-essais.md`](../tests/protocole-essais.md)。

---

## 1. 项目概况

- **课程/主题**：UTC，MI12 迷你项目 1「Localisation par Dead Reckoning」（基于步数检测的室内定位）。
- **测试场地**：Compiègne，centre Pierre Guillaumat 1（PG1）入口大厅。
- **原理**：加速度计 → 步数检测；罗盘（± 陀螺仪）→ 航向；位置递推
  `X_k = X_{k-1} + L·sin θ_k`，`Y_k = Y_{k-1} + L·cos θ_k`（θ 自北向东/顺时针）。
- **定位计算约束（REQ-NF-ENV-01）**：**不得**使用 GPS 或任何无线电定位；局域网仅用于部署代码（Expo Go + 热点）。
- **交付物**：Expo/React Native **源码**（不需要 `.apk`），在真机 iPhone 上用 Expo Go 演示。
- **平台**：iOS 方案（iPhone + Expo Go）已获教师口头同意。
- **待确认**：教师是否接受 iOS 首次启动时的「定位」权限弹窗（见 §5.3）。**需邮件确认**。
- **课程要求的流程**：ReqView 需求 → UML/时序图 → AADL → 时序（WCET）分析 → 增量开发 → 测试 → 报告 + 10 分钟答辩（Moodle 提交：报告、源码、可执行物、演示文稿）。第 3–4 次 TD 会检查需求。

## 2. 环境

| 项 | 值 |
|---|---|
| 工作站 | Windows，VS Code，Node.js |
| 项目 | `D:\mi12-pdr`，Expo Router，TypeScript（页面 `.tsx`，PDR 逻辑 `.js`） |
| 手机 | iPhone + Expo Go（已升级到 **SDK 58**） |
| 启动 | `npx expo start`（或 `--host lan`）后扫二维码；`-c` 清缓存 |
| 已装依赖（项目相关） | `expo-sensors`、`expo-location`、`react-native-svg`、`react-native-maps`（安装时若 `ERESOLVE` 加 `-- --legacy-peer-deps`） |
| VS Code 扩展 | `expo.vscode-expo-tools`、`msjsdiag.vscode-react-native`、`redhat.vscode-yaml`、中文语言包、`formulahendry.acp-client`（见 §9） |

**踩过的坑**

- 「Project is incompatible with this version of Expo Go」→ 升 SDK：`npx expo install expo@^58.0.0 --fix`。
- `ERESOLVE`（`expo-router`/`expo-symbols` 可选依赖冲突）→ `npx expo install --fix -- --legacy-peer-deps`，再 `npx expo-doctor@latest`、`npx expo start -c`。**不要** `npm audit fix --force`。
- VS Code 红色报错多是 TypeScript 类型问题（timer 的 `useRef`、JS 类的字段声明），不影响运行，但应逐步清掉。

## 3. 需求（ReqView）

文件：`MI12_PRJ_DEAD_RECKONING.reqw`（在 ReqView 中维护；1.1 采集 ACQ-01..03、1.2 初始化 INIT-01..02 已正确关联）。

**关键数值（需求 V2）**

| 需求 | 值 |
|---|---|
| ACQ-01 | 采样周期 Te = 20 ms（50 Hz），加速度单位 g |
| ACQ-02 | 航向 0–360°，≥ 10 Hz |
| ACQ-03 | 加速度范数 ‖a‖；1 g 基线用 50 点滑动平均（1 s），再 5 点平滑（100 ms） |
| INIT-02 | θ0 = 静止 1 s 的均值（标准差 < 0.05 g） |
| STEP-01 (V1) | 3 点局部峰，阈值 0.15 g |
| STEP-02 (V2) | 最小步间隔 320 ms |
| STEP-03 (V2) | 间隔 < 320 ms 的峰合并（保留最大振幅） |
| POS-01 | 步长 L ∈ [0.7, 0.9] m（默认 0.75） |
| POS-02 | 航向约定 + 递推公式 |
| UI-02 (P3, 可选) | 外部地图视图（Google Maps 或系统地图）；不可用不影响计算 |

**其他**：TIME-01（Te = 20 ms）、TIME-02（WCET < 20 ms）、TIME-03（循环有界）、PERF-01（50 m 内 ≥ 95% 步数正确）、PERF-02（闭合误差 ≤ 10% 行程）。

**环境类需求**

- `REQ-NF-ENV-01`：不用网络/卫星做位置计算。
- `REQ-NF-ENV-02`：交付 Expo/RN 源码，经 Expo Go 在 iPhone 上运行，用热点演示。
- `REQ-NF-ENV-03`（新增，P0）：目标平台 iOS，传感器访问受 iOS 授权约束。

**缺口**：~~每条需求的 `Verification_Method`~~ —— **决定不填**（2026-11-20）：课程讲义 `01_Intro_exigences.pdf`（p31–54）只要求「可验证」并「先想好怎么验」，没有定义 Test/Analysis/Demonstration/Inspection 这套方法学，因此不引入资料外的内容。验证思路写在报告与 `tests/` 里。

**归档副本的状态**：`docs/modeling/MI12_PRJ_DEAD_RECKONING_v2.reqw` 是 2026-11-20 按讲义规则重写的版本（23 条需求，含 §0 词典、ENV-03/ENV-04、ACQ-04、TIME-04，法文按现在时+主动语态重写）；`MI12_PRJ_DEAD_RECKONING.reqw` 保留为 2026-10-11 原始版。核对明细见 `docs/modeling/README.md`。

**需在报告中说明的偏差**：平台由 Android 改为 iOS（口头同意）；使用罗盘而课题只提加速度计 + 陀螺仪；ACQ-03 重新表述（范数无法单独分离重力）；STEP-01 基于范数而非竖直轴。

## 4. 建模

### 4.1 UML 时序图

- 源文件：`MI12_PDR_sequence.mmd`（Mermaid，可编辑，作为唯一源）。
- 参与者：用户、界面与 2D 地图、DR 计算器、计步模块、采集子系统、MEMS 传感器。
- 阶段 1（初始化）：输入起点与 L → 静止读航向 → θ0。
- 阶段 2（Te = 20 ms 循环）：读传感器 → 范数/基线/平滑 → 检测 → 有效步：取当前航向、投影 `(X_k, Y_k)`、刷新地图；否则丢弃样本。
- 待修正点：θk 数据流缺失、传感器只能经采集模块读取、样本丢弃应为自消息、WCET 范围限定为检测、参数与 V2 需求对齐。

### 4.2 AADL

- 文件：`docs/modeling/MI12_PDR.aadl`（package `MI12_PDR`），2026-11-13 重建，**尚未在 OSATE 中验证**（本机无 OSATE / AADL2 扩展）。
- 硬件：`ARM_Cpu`(RMS)、`Main_Memory`、`System_Bus`、加速度计/磁力计、触摸屏、显示器。
- 线程：`Acquisition_Thread`、`Step_Detection_Thread`（周期 20 ms，优先级 40/35）、`Dead_Reckoning_Thread`（偶发，Deadline 320 ms，优先级 20）、`UI_Thread`（100 ms，优先级 10）。
- 进程 `PDR_Process`，系统 `PDR_System.impl` 含处理器/内存绑定。
- `Compute_Execution_Time = 5 us .. 15 us`（实测 ×3 余量，见 `docs/wcet.md`）；CPU 占用约 0.002%。
- 校验：VS Code 扩展 `AADL2`（`ext install osate.aadl2`）或 OSATE；待确认点列在 `docs/modeling/README.md`。

### 4.3 时序（WCET）分析

- 方案：对纯函数（滤波、检测、投影）用 `performance.now()` 多轮迭代测量；JS/Hermes 非确定（GC、事件循环），只能经验测量并在报告中说明。
- **已完成（2026-11-13）**：`node scripts/wcet-bench.mjs` 按 1000 次一批测量，结果写入 [`docs/wcet.md`](wcet.md)：
  - `StepDetector.process` 均值 0.028 µs、max 0.30 µs；`HeadingFilter.push` 均值 0.044 µs；
  - 20 ms 周期内检测+航向 ≈ **0.5 µs（max）**，占周期 0.002 %；
  - `DeadReckoning.step` 轨迹满 2000 点时 max **4.08 µs**（`shift` 是模块里最贵的操作）；
  - AADL 建议填 `Compute_Execution_Time => 5 us .. 15 us`（×3 余量），远低于 `TIME-02` 的 20 ms。
- 应用界面显示的「Traitement max」（71–1097 µs）**不是 WCET**：它测的是 React Native 回调整体（桥接/调度/GC），比纯函数高 2–4 个数量级。
- 航向由 iOS 提供，**不在 WCET 范围内**。

## 5. 应用代码

### 5.1 结构

```
mi12-pdr/
├── assets/pg1_plan.png          # 测试场地平面图 20 m × 12 m（占位图，待换真 PG1 平面图）
└── src/
    ├── app/index.tsx            # 主界面（UI、传感器、编排）
    ├── map/planConfig.ts        # 图像、尺寸、比例尺、默认起点
    ├── map/mapSources.ts        # Pt / MapSource 类型与「本地平面图」源
    ├── map/TrajectoryMap.tsx    # 本地平面图（图像 + SVG 轨迹、点选起点）
    ├── map/NativeMap.tsx        # 世界地图（react-native-maps / Apple 地图）
    └── pdr/
        ├── config.js            # 参数
        ├── stepDetector.js      # 滤波 + V1/V2 检测
        ├── heading.js           # 航向滤波、θ0、罗盘+陀螺融合
        └── deadReckoning.js     # 位置投影与轨迹
```

### 5.2 参数（`src/pdr/config.js`）

`SAMPLE_PERIOD_MS=20`、`GRAVITY_WINDOW=50`、`SMOOTH_WINDOW=5`、`PEAK_THRESHOLD_G=0.15`、`MIN_STEP_INTERVAL_MS=320`、`STEP_LENGTH_M=0.75`、`HEADING_INIT_MS=1000`、`HEADING_SMOOTH_ALPHA=0.2`、`MAG_DECLINATION_DEG=1.5`（粗估）、`GYRO_TAU_S=120`、`TRAIL_MAX_POINTS=2000`。

- **V1**：凡局部峰 > 阈值即一步。**V2**：以首个峰为锚的 320 ms 窗口，窗口内峰合并取最大振幅，窗口关闭时确认该步（延迟 ≤ 320 ms）。V1/V2 **并行**跑同一批样本，界面按钮决定哪个驱动位置。
- 合成信号结果（Node）：1.8 Hz 行走 34/34；双峰 68(V1)/34(V2)；5 Hz 抖动 95/48。**已知局限**：V2 无法区分规律性摆动与行走，只是限制步频并抑制双峰。
- 航向：`expo-location` 的 `watchHeadingAsync`（`magHeading`，iOS 已做倾角补偿），在圆上平滑。

### 5.3 iOS 定位授权（敏感点）

- iOS 把罗盘绑在「定位」授权上 → 首次启动会弹权限框。
- 代码**不调用任何定位函数**（无 `getCurrentPositionAsync`、无 `watchPositionAsync`），地图 `showsUserLocation = false`。
- 报告中要写清楚；**需教师确认**。若被拒，备选是用 `expo-sensors` 的磁力计 + 加速度计自行做倾角补偿（未实现）。

### 5.4 地图

- **本地平面图**（迭代 3）：底图 + 触摸设起点；航向换算到图面坐标系 `θ_plan = cap − θ0 + 初始朝向`；±15° 按钮调整「图面初始朝向」。
- **世界地图**：`react-native-maps`（Expo Go 内为 Apple 地图，免费无 key）；触摸选起点；以米为单位绕起点计算；`θ_nord = 磁航向 + 磁偏角`。
- Google Maps Static API 已放弃（key + 计费）。切换地图会重置起点与轨迹。
- **起点锚定（2026-11-20）**：世界地图模式的默认起点是常量 `START_GEO`（49.40020289, 2.80016792，PG1 大厅），定义在 `src/map/startConfig.ts`；切到地图模式即用它，地图初始视图也对准它，并有「recentrer」按钮。**不调用任何 GPS / 定位 API**，所以 REQ-NF-ENV-01 不受影响；手点地图仍可临时改起点。
- **航向频率显示**：卡片新增 `Fréquence du cap = x,x Hz (REQ-NF-TIME-04 : ≥ 10 Hz)`，按最近 20 个航向样本的滑动窗口计算，用来验证 TIME-04。

### 5.5 罗盘 + 陀螺融合（**已评估并放弃**，代码保留为实验开关）

- **结论（2026-11-13）**：融合在两次真机对比中都劣于纯罗盘（闭合 6.5% vs 3.0%，且纯罗盘那趟里融合航向自偏 58°）。T0（静止零偏）与 T1（原地 90°）在新参数下通过，但行走中仍不足以支撑位置计算。**决定：位置只用罗盘**。
- 开关：`CONFIG.ENABLE_GYRO_FUSION = false`（`src/pdr/config.js`）。置 `true` 会重新订阅陀螺仪并显示「Cap : boussole / fusion gyro」按钮与诊断行；默认关闭时陀螺仪**根本不订阅**，界面也不显示相关控件。
- 保留的价值：报告里写「已实现、已评估、因器件精度不采用」比删掉更有说服力，也回应课题里「加速度计 + 陀螺仪」的表述。
- 算法要点（若重新启用）：互补滤波，积分绕垂直轴角速度（投影到重力方向）；罗盘按 `GYRO_TAU_S` 校正；零偏在初始 1 s 标定且在静止时持续重估；重力方向用 3 s 低通；轴向门控丢弃纯俯仰；融合与罗盘差 > 20° 持续 1 s 时重锚，差 > 15° 时位置回退到罗盘。
- 离线核对脚本：`node scripts/sim-gyro.mjs`（改前/改后对比 + 轴向阈值扫描）。
- **当初的 Node 仿真（5.1 m vs 3.0 m）没有建模零偏漂移**，所以它对 τ=120 s 的乐观结论不成立 —— 这是本项目「仿真不能替代真机」的直接教训，报告里值得写一句。

## 6. 真机测试结果（世界地图）

| 试验 | 步数 | V1 | V2 | 闭合误差 | 估计行程（步×0.75） | 比率 |
|---|---|---|---|---|---|---|
| 1 | 94 | 101 | 94 | ≈5.0 m（ΔX −3.14，ΔY −3.88） | ≈70 m | ≈7% |
| 2 | 134 | 144 | 134 | ≈5.1 m（ΔX −4.55，ΔY −2.31） | ≈100 m | ≈5% |

- 两次都已满足 PERF-02（≤10%）；报告中应使用**实测行程长度**而非「步数×L」。
- 诊断：起点放错只会整体平移，不产生闭合误差；误差来自 PDR 漂移。截图上误差主要**垂直于去程** → 更像去程/回程航向不一致（约 8°），而不是步长错误。
- 用 GPS 定起点：已否决（违反约束，也不解决漂移）。
- **2026-11-13 追加两次（陀螺对比）**：纯罗盘 65 步 → 闭合 1.49 m / 48.75 m ≈ 3.0%；融合 74 步 → 3.60 m / 55.5 m ≈ 6.5%。但两趟步数差 14%，不是受控对比；更关键的是纯罗盘那趟里融合航向自偏 58.1°（Boussole 243.9° vs Fusion 185.8°，recalages 仅 1 次）。明细与判别实验见 `tests/2026-11-13-gyro-fusion.md`。
- **2026-11-13 闭环两次（放弃融合后）**：11:32 环线 67 步 → 闭合 0.95 m / 46.9 m = 2.0%；11:43 往返式 123 步、实测 88 m → 闭合 0.165 m = **0.19%**。后者是往返路线，恒定航向偏差会抵消，**只证明步数/步长对称，不证明航向精度**。步长标定 88/123 = **0.715 m/步**。明细见 `tests/2026-11-13-perf-01-02.md`。
- **2026-11-13 PERF-01**：14 m 走廊 5 趟、人工计 100 步，V2 检测 98 步 → **98%**，满足 ≥95%。V1 系统性多算 24% 以上。
- **2026-11-20 环线复测（15.2 m，3 次）**：步数 22 / 21 / 24，闭合 0.46 / 2.02 / 1.99 m，占实测周长 3.0 % / **13.3 %** / **13.1 %**。两次超出 10 %，原因是大尺度不足：一步 0.75 m 即环线的 4.7 %；且真实步长本身在 0.63–0.72 m 间波动。结论：PERF-02 应在 ≥50 m 行程上判（88 m 得 0.19 %，47 m 得 2.0 %）。明细见 `tests/2026-11-20-boucle-15m.md`。
- **2026-11-20 四圈连续（≈60.8 m，L=0.71）**：步数 93 / 83 / 90，闭合 0.18 / 1.74 / 1.03 m → **0.3 % / 2.9 % / 1.6 %，三次全部满足 PERF-02**。步数波动 ±12 %，反推步长 0.654–0.733 m，说明真实步长随步速变化、固定 L 是尺度误差（不影响闭合率）。
- **2026-11-13 单向绕圈 ×3**：同一条环线步数 50 / 46 / 44（±7%），说明**转弯处的步数检测是当前最大误差源**，超过航向。这三次是平面图模式，截图无起点坐标，闭合率算不出来；界面已加「Départ / Fermeture」行解决。

## 7. 待办（按优先级）

| # | 事项 | 状态 |
|---|---|---|
| 1 | 验证陀螺融合方向；同一往返上比较「纯罗盘」与「融合」的闭合误差 | **已结案：融合放弃**（`ENABLE_GYRO_FUSION=false`，位置只用罗盘；代码留作实验开关，见 §5.5） |
| 2 | 可选：位置重锚（点地图已知点）、闭环校正（蓝色修正轨迹，作为后处理） | 未开始 |
| 3 | 迭代 0（可选）：原始数据 CSV 记录，便于离线复测 | 未开始 |
| 4 | WCET 测量（纯函数多轮迭代）→ 把最大值写回 AADL | **测量完成**（`scripts/wcet-bench.mjs` → `docs/wcet.md`）；待 AADL 文件重建后回填 |
| 5 | 校验 AADL（VS Code AADL2 扩展或 OSATE）并出视图 | 文件已重建（`docs/modeling/MI12_PDR.aadl`，含实测 WCET），**待你在 OSATE 里加载校验** |
| 6 | 用真 PG1 平面图替换占位图，标定 `widthPx`/`heightPx`/`metersPerPixel`；做 PERF-01/PERF-02 测试 | **PERF-01 通过（98%）**；PERF-02 在 ≥50 m 上全部通过（88 m 0.19 %、60.8 m 0.3–2.9 %、47 m 2.0 %），15 m 环线 3–13 % 属尺度不足（见 `tests/2026-11-20-boucle-15m.md`）；平面图仍是占位图待换 |
| 7 | 在 ReqView 补 `Verification_Method`；冻结 V2 需求供 TD 检查 | `Verification_Method` **不做**（课程未定义该属性）；V2 文件已生成（`docs/modeling/MI12_PRJ_DEAD_RECKONING_v2.reqw`，23 条），待你在 ReqView 里打开核对并冻结 |
| 8 | 写测试规程（单元：检测器、投影；集成；可靠性边界） | 未开始 |
| 9 | 发邮件确认 iOS 定位授权问题 | 未开始 |
| 10 | 报告 + 10 分钟答辩（需求 V1/V2、UML、AADL、时序、测试、偏差与局限） | 未开始 |

## 8. 约定

- 航向 θ：度，自北顺时针；地图坐标系 x = 东（右），y = 北（上）；本地平面图原点 = 左下角。
- 加速度单位 g；时间单位 ms；位置单位 m。
- PDR 计算逻辑放在 `src/pdr/`，保持**纯函数**（不碰 React、不碰传感器），以便 Node 侧直接跑 WCET 与单元测试。
- UI/传感器/地图编排留在 `src/app/index.tsx` 与 `src/map/`。

## 9. 工作方式（agent 须知）

- 在 VS Code 里通过 ACP 扩展（`formulahendry.acp-client`）连接同一个 harness：`dsh --profile acp`，配置见 `.vscode/settings.json`。会话存储共享（`C:\Users\86134\.dsh\sessions`），桌面端与 VS Code **同一会话同时只能有一个写入者**。
- 一次性的终端任务：`dsh --profile headless "…"`（可用 `--session-id` 续接）。
- 代码改了要跑：`npx tsc --noEmit`、`npx expo lint`；改 Expo/RN API 前先查 `https://docs.expo.dev/versions/v58.0.0/`（见 `AGENTS.md`）。
- 真机测试只能由项目作者完成：改动要说明「怎么在手机上验证」。

## 10. 仓库现状快照（2026-11-13）

- git 只有 `Initial commit`；当前未提交改动：`app.json`、`package.json`、`package-lock.json`、`src/app/index.tsx`，新增 `assets/pg1_plan.png`、`src/map/`、`src/pdr/`、`docs/`、`tests/`。
- `src/` 里仍留着 Expo 模板的示例页面与组件（`explore.tsx`、`components/*`、`hooks/*`、`constants/*`）；`src/app/index.tsx` 是实际主界面。
- 建模文件：`docs/modeling/MI12_PRJ_DEAD_RECKONING.reqw` 已归档（**旧版，见 §3**）；`.mmd` 与 `.aadl` 仍缺失。
- 真机证据：`tests/evidence/*.jpg`（2026-11-13 两张），记录在 `tests/2026-11-13-gyro-fusion.md`。
- `.dsh-acl-recovery/`（沙箱权限修复记录）已加入 `.gitignore`，不属于项目内容。
- 尚未提交的改动建议尽早 commit，便于回溯。
