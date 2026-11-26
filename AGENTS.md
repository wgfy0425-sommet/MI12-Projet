This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## 项目背景（动手前先读）

这是 UTC MI12 课程项目「Localisation par Dead Reckoning」：在 iPhone + Expo Go 上运行的行人航位推算原型（加速计测步、罗盘测向、`X_k = X_{k-1} + L·sin θ` 递推）。

- **最终需求**：[docs/Projet_Exigences_Mingrun_Li_et_Yu_Zhao.docx](docs/Projet_Exigences_Mingrun_Li_et_Yu_Zhao.docx)（REQ-FCT-01..13、REQ-EXT-01..02、REQ-DR-EXT-03..11）。`docs/modeling/*.reqw` 与 `docs/context.md` 里的旧编号（ACQ/INIT/STEP/POS/PERF/TIME、REQ-F-*/REQ-NF-*）**已作废**，只作历史记录。
- **先读 [docs/projet-overview.md](docs/projet-overview.md)**（项目总览：结构、算法、参数、测试、待办），历史细节在 [docs/context.md](docs/context.md)；真机测试规程在 [tests/protocole-essais.md](tests/protocole-essais.md)。
- **硬约束**：不使用 GPS 位置，初始化与跟踪都不用（REQ-DR-EXT-07），网络只用于部署代码；交付物是源码而非构建产物；目标平台 iOS（Expo Go）。
- **分层约定**：PDR 计算停留在 `src/pdr/` 的纯函数里（便于 Node 侧测 WCET 与单测，`npm test`）；UI/传感器/地图编排在 `src/app/index.tsx` 与 `src/map/`；文件读写/分享在 `src/log/`。
- 改动后跑 `npx tsc --noEmit`、`npx expo lint`、`npm test`；真机验证只能由项目作者完成，所以要写清楚「怎么在手机上验证」。

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
