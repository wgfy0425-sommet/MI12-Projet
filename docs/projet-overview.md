# MI12 PDR — 项目总览与代码说明

> 生成日期：2026-11-26 · 基于 `D:\mi12-pdr` 仓库的实际状态（不是计划稿）
> 相关文档：[`docs/context.md`](context.md)（完整上下文与需求细节）、[`docs/wcet.md`](wcet.md)（时序分析）、[`docs/modeling/README.md`](modeling/README.md)（建模文件说明）


> **⚠ 2026-11-26 更新（优先于下文）**
> - **最终需求**是 [`docs/Projet_Exigences_Mingrun_Li_et_Yu_Zhao.docx`](Projet_Exigences_Mingrun_Li_et_Yu_Zhao.docx)：REQ-FCT-01..13、REQ-EXT-01..02、REQ-DR-EXT-03..11。下文及 `.reqw` 中的旧编号（ACQ/INIT/STEP/POS/PERF/TIME、REQ-F-*、REQ-NF-*）**已作废**，仅作历史记录。
> - 代码已对齐新需求：步长自适应 `L = k·(A + B·f)` + 现场标定 k（FCT-06，`src/pdr/stepLength.js`）；加速度计实测频率（EXT-01）；距离估计（DR-EXT-03）；确认一步即刷新并实测延迟（DR-EXT-06）；θ0 到时即完成（iOS 航向是事件驱动的）；按峰值时刻取航向；用传感器时间戳；CSV 会话日志导出；去掉模板页面；单元测试 `npm test`。
> - 「Traitement max」才是真机上的执行时间参考，见 [`docs/wcet.md`](wcet.md) 末节；之前的「不是 WCET」说法有误。
> - 明天的真机测试按 [`tests/protocole-essais.md`](../tests/protocole-essais.md)。

---

## 1. 一句话

在 iPhone（Expo Go）上运行的**室内行人航位推算（PDR）**原型：加速度计检测步数，磁罗盘给出航向，用标定的常数步长逐步投影出二维位置，实时叠在地图或建筑平面图上，并现场显示闭合误差。**全程不使用 GPS 或任何无线电定位。**

## 2. 课程背景与硬约束

| 项 | 内容 |
|---|---|
| 课程 | UTC · MI12 mini-projet n°1 « Localisation par Dead Reckoning » |
| 场地 | Compiègne，centre Pierre Guillaumat 1（PG1）入口大厅 |
| 原理 | `X_k = X_{k-1} + L·sin θ_k`，`Y_k = Y_{k-1} + L·cos θ_k`；θ 自北顺时针，X 向东、Y 向北 |
| 定位约束 | **位置计算不得使用 GPS / 无线电定位**；局域网只用于部署（Expo Go + 热点） |
| 交付物 | Expo/React Native **源码**（不交 `.apk`），在 iPhone 上用 Expo Go 演示 |
| 平台 | iOS（已获教师口头同意；平台偏差需在报告 « écarts » 里写明） |
| 课程流程 | 需求（ReqView）→ UML 时序 → AADL → 时序分析（WCET）→ 增量开发 → 测试 → 报告 + 10 min 答辩 |

## 3. 环境与启动

| 项 | 值 |
|---|---|
| 工作站 | Windows · Node 24 · VS Code |
| 依赖版本 | `expo ^58.0.0` · `react-native 0.88.1`（Expo SDK 58） |
| 手机 | iPhone + Expo Go（手机与电脑同一热点/局域网） |
| 启动 | `npx expo start`（清缓存加 `-c`），扫码运行 |
| 类型检查 | `npx tsc --noEmit`（当前 **0 错误**） |
| Lint | `npx expo lint`（**未执行**：仓库未安装 eslint，执行会自动改 devDependencies） |

## 4. 代码结构

```
mi12-pdr/
├── src/map/pg1Plan.ts           PG1 矢量平面图（按疏散平面图描绘，比例尺 27.1 m）
├── docs/                        上下文、WCET、建模文件
├── scripts/                     离线工具（仿真 / WCET / 需求生成）
├── tests/                       真机测试记录 + 截图证据
├── src/
│   ├── app/
│   │   ├── _layout.tsx          根布局（Tab 容器，来自 Expo 模板）
│   │   ├── index.tsx            主界面：传感器订阅、编排、全部读数（≈19 KB）
│   │   └── explore.tsx          ⚠️ Expo 模板遗留页面，与项目无关
│   ├── map/
│   │   ├── planConfig.ts        平面图参数：图像、像素尺寸、比例尺、默认起点
│   │   ├── startConfig.ts       世界地图起点锚定常量 START_GEO
│   │   ├── mapSources.ts        Pt / MapSource 类型、本地平面图数据源
│   │   ├── TrajectoryMap.tsx    平面图渲染（图像 + SVG 轨迹 + 点选起点）
│   │   └── NativeMap.tsx        Apple 地图（react-native-maps），轨迹换算经纬度
│   └── pdr/
│       ├── config.js            全部可调参数（见 §5.2）
│       ├── stepDetector.js      滑动平均 + 峰值检测 V1/V2
│       ├── heading.js           航向滤波、θ0 参考、陀螺融合（实验，已停用）
│       └── deadReckoning.js     位置投影与轨迹（上限 2000 点）
└── (components/ hooks/ constants/ ← Expo 模板遗留，除 Tab 外基本未用)
```

**分层原则**：`src/pdr/` 只放纯函数/纯类（不碰 React、不碰传感器），因此可以在 Node 里直接 import 做仿真和 WCET 测量；`src/app/index.tsx` 负责编排；`src/map/` 只管显示与坐标换算。

## 5. 算法与参数

### 5.1 数据流（每 20 ms 一次）

```
Accelerometer ──(x,y,z 单位 g)──► StepDetector
                                   │  ‖a‖
                                   │  baseline 1 g（50 点滑动平均 = 1 s）
                                   │  dyn = ‖a‖ − baseline，再 5 点平滑（100 ms）
                                   │  3 点局部峰 > 0,15 g  → V1 计一步
                                   │  再套 320 ms 窗（合并峰、取最大振幅）→ V2 计一步
                                   ▼
                            pas confirmé（事件）
                                   │
Compass (watchHeadingAsync) ─► HeadingFilter(α=0,2) ─► 航向 θk
                                   │                    │
                              HeadingReference 1 s → θ0│
                                   ▼                    ▼
                            DeadReckoning.step(θk, L) → (Xk, Yk) + 轨迹
                                   ▼
                            UI（10 Hz 刷新）+ 地图（平面图 / Apple 地图）
```

### 5.2 参数表（`src/pdr/config.js`）

| 参数 | 值 | 用途 |
|---|---|---|
| `SAMPLE_PERIOD_MS` | 20 | 采样周期 Te，50 Hz（更新的 20 ms 是向传感器请求的间隔） |
| `GRAVITY_WINDOW` | 50 | 1 g 基线窗口（1 s） |
| `SMOOTH_WINDOW` | 5 | 动态加速度平滑（100 ms） |
| `PEAK_THRESHOLD_G` | 0,15 | V1 峰值阈值 |
| `MIN_STEP_INTERVAL_MS` | 320 | V2 合并窗口 / 最小步间隔 |
| `STEP_LENGTH_M` | 0,75 | 默认步长（**实测标定 0,71**，测试时在界面调到 0,71） |
| `HEADING_INIT_MS` | 1000 | θ0 平均窗口 |
| `HEADING_SMOOTH_ALPHA` | 0,2 | 航向指数平滑系数 |
| `MAG_DECLINATION_DEG` | 1,5 | 磁偏角（估算值，尚未实测校准） |
| `ENABLE_GYRO_FUSION` | **false** | 陀螺融合总开关（见 §10.1） |
| `GYRO_TAU_S` / `GYRO_GUARD_DEG` | 10 / 20° | 融合参数（仅在开关打开时生效） |
| `HEADING_FALLBACK_DEG` | 15° | 融合偏离罗盘过多时位置回退到罗盘 |
| `TRAIL_MAX_POINTS` | 2000 | 轨迹点数上限（内存有界） |

## 6. 界面（2026-11-27 重新设计）

**主界面**（简洁，用于演示）：
- 全屏地图：默认 Apple 地图（标准样式），可在「Réglages」切到 PG1 平面图。绿点 = 起点，蓝线 = 轨迹，蓝点 = 当前估计位置。
- 顶部：状态胶囊（灰 = 就绪/提示，橙 = 初始化中请静止，绿 = 跟踪中）+ 右上角「Réglages et essais」按钮。
- 底部浮动卡片：**步数 / 距离 / 航向（含方位字母）**，以及三个按钮：清零（REQ-FCT-13）、开始/停止（REQ-FCT-09）、回到当前位置（仅地图模式）。
- iOS 26 上浮层使用 Liquid Glass（expo-glass-effect），旧系统退化为半透明白底；支持深色模式。

**「Réglages et essais」页**（iOS 原生 page sheet，下拉即可关闭；运行中设置项锁定）：
- Carte：Apple Plans / Plan PG1 / **Vierge**（空白画布：米制方格、起点在中心、随轨迹自动缩放，「上」= 初始化时面朝的方向 θ0，用于任意地点的简单测试）、地图样式、恢复锚定起点。
- Longueur de pas：自动 / 固定、k、真实距离、Calibrer、k = 1。
- Détection：V1 / V2。
- Mesures de la session：V1/V2 计数、距离、闭合误差、位置、起点、步频、步长、罗盘与 θ0、加速度计与航向频率、步→显示延迟（REQ-DR-EXT-06）、峰值起延迟、动态加速度、Traitement max。每行注明对应需求编号。
- Journal：导出 CSV。
- 底部显示最近一条状态消息（标定结果、导出文件名等）。

代码：`src/ui/`（`theme.ts` 颜色、`kit.tsx` 分组列表/分段控件/玻璃面板、`SettingsSheet.tsx`），主界面仍在 `src/app/index.tsx`。

## 7. 地图与起点

- **本地平面图**：底图 + 触摸设起点；航向换算到图面坐标系 `θ_plan = cap − θ0 + refDir`；`planConfig.ts` 里 `widthPx/heightPx/metersPerPixel`（当前 1000×600、0,02 m/px，对应占位的 20×12 m）。
- **世界地图**（Apple 地图，Expo Go 内免费无 key）：轨迹按「米 → 经纬度」局部换算；`θ_nord = cap + déclinaison`。
- **起点锚定**：默认起点是常量 `START_GEO = 49.40020289, 2.80016792`（`src/map/startConfig.ts`）。切到地图模式即用它，地图初始视图对准它，另有「recentrer」按钮。**不调用任何定位 API**（REQ-NF-ENV-01）；手点地图仍可临时改起点。

## 8. 建模与文档产物

| 文件 | 内容 | 状态 |
|---|---|---|
| `docs/modeling/MI12_PRJ_DEAD_RECKONING.reqw` | 需求原始版（2026-10-11，19 条） | 保留作对照 |
| `docs/modeling/MI12_PRJ_DEAD_RECKONING_v2.reqw` | 需求 V2（23 条 + §0 词典），由 `scripts/build-reqw-v2.mjs` 生成 | 待 ReqView 核对 |
| `docs/modeling/MI12_PDR_sequence.mmd` | UML 时序图（Mermaid 源） | 待 mermaid.live 预览 |
| `docs/modeling/MI12_PDR.aadl` | AADL 模型：4 线程、进程、系统、绑定，`Compute_Execution_Time = 50 us .. 1400 us`（iPhone 实测，11-27）；12-11 补充诊断传感器 device 与地图模式端口 | 已用 OSATE 2.20 校验（12-11）：0 错误，延迟 140 ms / 82.8 ms ≤ 250 ms |
| `docs/wcet.md` | WCET 测量方法、结果表、局限 | 完成 |
| `docs/context.md` | 项目完整上下文（需求、算法、决策、待办） | 持续维护 |

> 需求内容以团队最终版本为准，本文档不展开。

## 9. 实测结果（真机，2026-11-13 / 11-20）

| 指标 | 结果 | 判据 |
|---|---|---|
| **PERF-01** 步数正确率 | 14 m × 5 趟，人工 100 步 / V2 检测 98 步 = **98 %** | ≥ 95 % ✅ |
| **PERF-02** 闭合误差（88 m 往返） | **0,19 %**（0,165 m） | ≤ 10 % ✅（往返抵消航向偏差，仅证明步数/步长一致性） |
| PERF-02（60,8 m，4 圈 ×3 次） | **0,3 % / 2,9 % / 1,6 %** | ✅ 三次均达标 |
| PERF-02（47 m 环线） | **2,0 %** | ✅ |
| PERF-02（15,2 m 单圈 ×3） | 3,0 % / 13,3 % / 13,1 % | ✗ 尺度不足（一步 = 环线 4,7 %），作为误差敏感性分析 |
| 陀螺融合对比 | 融合 6,5 % vs 纯罗盘 3,0 %；融合自身航向偏 58° | 结论：不采用 |
| 步长标定 | 88 m / 123 步 = **0,715 m/步** | — |

WCET（Node/V8 实测，×3 余量后写入 AADL）：

| 函数 | 均值 | p99 | max |
|---|---|---|---|
| `StepDetector.process()` | 0,028 µs | 0,084 | 0,30 |
| `HeadingFilter.push()` | 0,044 µs | 0,056 | 0,19 |
| `DeadReckoning.step()`（轨迹满 2000 点） | 0,092 µs | 0,149 | **4,08** |

20 ms 周期内「检测 + 航向」≈ 0,5 µs，占周期 0,002 %。

测试记录：[tests/2026-11-13-gyro-fusion.md](../tests/2026-11-13-gyro-fusion.md)、[tests/2026-11-13-perf-01-02.md](../tests/2026-11-13-perf-01-02.md)、[tests/2026-11-20-boucle-15m.md](../tests/2026-11-20-boucle-15m.md)，截图在 `tests/evidence/`。

## 10. 关键工程决策（附理由）

1. **陀螺融合放弃**（`ENABLE_GYRO_FUSION = false`）：两次真机对比均劣于纯罗盘，且航向自偏 58°；代码与离线仿真保留，报告写「已实现、已评估、不采用」。
2. **步长用常数 L**（需求 POS-01）：实测步长随步速在 0,63–0,73 间变化，常数 L 是尺度误差，但**不改变闭环的闭合率**（整条轨迹等比缩放）。测试时用标定值 0,71。
3. **起点用常量锚点，不用 GPS**：室内 GPS 不可用；常量保证测试可复现；且完全符合 REQ-NF-ENV-01。
4. **默认算法 V2**：V1 系统性多算 24–30%（双峰/抖动），V2 的 320 ms 窗能抑制。
5. **闭合率现场显示**：`Fermeture = d m (p %)` 让每次测试自带判据，不依赖事后计算。
6. **需求 V2 按讲义规则重写**：一句一事、现在时、功能与性能不混写、给出词典；未引入讲义之外的验证方法属性。

## 11. 尚未完成（按优先级）

### A. 交付必需

| # | 事项 | 说明 |
|---|---|---|
| A1 | **git 提交** | 仓库只有 `Initial commit`，`src/pdr/`、`src/map/`、`docs/`、`tests/`、`scripts/` 全未提交——当前最大风险 |
| A2 | **报告** | 章节：需求 V1→V2、UML、AADL、WCET、测试结果、écarts（iOS、罗盘替代陀螺、L 常数）、局限 |
| A3 | **10 min 答辩 PPT** | 与报告同结构，重点演示现场闭合率 |
| A4 | **AADL 在 OSATE 校验** | 需确认 `Data_Size`/`Compute_Execution_Time`/`Deadline` 与绑定是否只报警告 |
| A5 | ~~真 PG1 平面图 + 比例尺~~ | 已完成（2026-11-27）：`src/map/pg1Plan.ts`，导出 `npm run plan:svg` → `docs/pg1-plan.svg` |
| A6 | **ReqView 打开 v2 核对并冻结** | 供 TD 检查 |
| A7 | **给教师发邮件** | 确认 iOS 定位授权问题 |

### B. 建议完成（加分/省事）

| # | 事项 | 预估 |
|---|---|---|
| B1 | 单元测试 + 测试规程（`stepDetector`、`deadReckoning`、`heading`，10 个用例 + `tests/README`） | 1–2 h |
| B2 | 清理 Expo 模板残留：`explore.tsx`、底部 Explore 标签、未用组件 | 10 min |
| B3 | 原始数据 CSV 记录（待办 #3）：样本级 `t / ‖a‖ / dyn / V1 / V2 / cap`，用于分析「步频 ↔ 步长」 | 1 h |
| B4 | TIME-04 的实测记录（界面已显示频率，尚未写进测试文档） | 10 min |
| B5 | INIT-02 的 σ < 0,05 g 校验（当前只做 1 s 平均；需求 V2 已去掉该条件，属可选） | 30 min |

### C. 可选（写进「展望」即可）

- 闭环后处理校正（把终点拉回起点，作为后处理轨迹）。
- 位置重锚（点地图已知点重置位置）。
- 自适应步长 `L = a + b·步频`（超出 POS-01 的「常数 L」）。

## 12. 已知局限

1. **常数步长**：真实步长随步速 0,63–0,73 变化，常数 L 造成 ≤±10 % 的尺度误差（不改变闭合率）。
2. **磁偏角 1,5°** 是估算值，未实测校准；闭环时小角度偏差会整体旋转轨迹。
3. **平面图是占位图**，本地平面图模式的轨迹不能与真实建筑对齐。
4. **`Traitement max` 不是 WCET**：它测的是 React Native 回调整体（70–2900 µs 波动），比算法本身高 2–4 个数量级；WCET 以 `docs/wcet.md` 的离线基准为准。
5. **Node/V8 ≠ Hermes**：离线测量偏乐观，AADL 里已按 ×3 余量填写。
6. **短行程指标敏感**：15 m 环线上一步就是 4,7 %，PERF-02 必须用 ≥ 50 m 行程判。
7. **静止无假步**没有专门测（静止 60 s 的 T0 部分覆盖）。

## 13. 命令与脚本

```bash
# 运行
npx expo start            # 启动开发服务器（-c 清缓存）
npx tsc --noEmit          # 类型检查（应 0 错误）

# 离线分析（不需要手机）
node scripts/sim-gyro.mjs        # 陀螺融合滤波器仿真（改前/改后对比）
node scripts/wcet-bench.mjs      # 纯函数 WCET 测量 → docs/wcet.md
node scripts/build-reqw-v2.mjs   # 从原始 reqw 重新生成 V2（幂等）
python scripts/dump_docx.py <docx> <out.txt>  # 提取 Word 文本（调试用）
```

## 14. 文件索引（要做某件事该看哪）

| 想做的事 | 看这里 |
|---|---|
| 调阈值 / 周期 / 步长 | `src/pdr/config.js` |
| 改检测逻辑 | `src/pdr/stepDetector.js` |
| 改航向或启用陀螺融合 | `src/pdr/heading.js` + `ENABLE_GYRO_FUSION` |
| 改界面读数 | `src/app/index.tsx` |
| 换平面图 / 改比例尺 / 方向 | `src/map/pg1Plan.ts`（几何、SCALE_REF_M）+ `src/map/planConfig.ts`（upBearingMagDeg） |
| 改起点锚点 | `src/map/startConfig.ts` |
| 需求 | `docs/modeling/*.reqw`、`docs/context.md` §3 |
| 建模 | `docs/modeling/MI12_PDR_sequence.mmd`、`MI12_PDR.aadl` |
| 测试数据 | `tests/*.md` + `tests/evidence/` |
| 完整上下文 | `docs/context.md` |

## 15. 建议的下一步（三条）

1. **先提交 git**（按模块拆 3–4 个 commit），把所有工作固化下来。
2. **写报告骨架**：按 §11 A2 的章节列标题，把现有数据（§9 的表）直接填进去。
3. **AADL 校验 + 真平面图**这两件是「一次性投入、直接提升答辩说服力」的工作。

---

*本文档由会话上下文与仓库实际状态整理，若与 `docs/context.md` 冲突，以 `context.md`（更细）为准。*
