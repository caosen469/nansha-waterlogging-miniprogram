# miniprogram/ — 原生微信小程序工程（ticket #12 骨架）

南沙积水研判小程序的工程根目录（微信开发者工具直接打开本目录）。本层只做「地基」：

- **工程骨架**：`app.json` / `app.ts` / `app.wxss` + 空壳页 `pages/index/`，DevTools 可编译可预览。
- **契约镜像**：`lib/types.ts` / `lib/labels.ts` 是 `frontend/src/` 同名文件的**逐字节复制**（单一真值源在 Web 前端；后端 Pydantic 契约 → `frontend/src/types.ts` → 本镜像）。`AnalysisResult` 保留 unknown-by-value 降级语义（缺值用 null / 空列表 / 哨兵值，绝不用缺键）。
- **纯 TS 测试基建**：vitest + node 直跑（本规格唯一测试基建新增点），为后续 reveal 控制器 / `wgs2gcj` / 地图装配等纯 TS 接缝铺路。

## 目录结构

```
miniprogram/
├── project.config.json      # DevTools 工程配置（TS 编译插件、appid、打包忽略 tests/node_modules）
├── app.json / app.ts / app.wxss / sitemap.json
├── pages/index/             # 空壳页（展示契约镜像标签，证明 L() 在运行时可用）
├── lib/
│   ├── types.ts             # ← 镜像 frontend/src/types.ts（AnalysisResult 契约）
│   └── labels.ts            # ← 镜像 frontend/src/labels.ts（显示码本 + L()）
├── typings/index.d.ts       # 引用 miniprogram-api-typings（wx / App / Page 全局类型）
├── tsconfig.json            # DevTools / 小程序源码编译配置（CommonJS 输出）
├── tsconfig.test.json       # vitest 测试用配置（ESNext + node 类型）
├── vitest.config.mts
├── package.json             # devDeps: vitest / typescript / miniprogram-api-typings / @types/node
└── tests/
    ├── labels.test.ts           # L(group, code) 缺码回退原码 + 语义色档
    ├── contract-mirror.test.ts  # 契约镜像与 frontend/src 逐字节一致（防漂移）
    └── contract-degraded.test.ts# unknown-by-value 降级样例渲染
```

## 在微信开发者工具中打开

1. 打开微信开发者工具 → 导入项目 → 选择本 `miniprogram/` 目录。
2. `appid` 先用 `touristappid`（游客模式可预览），正式联调前在 `project.config.json` 换成真实 AppID。
3. 基础库 ≥ 2.23.0（云托管 CallContainer 前提；`libVersion` 为 3.17.0，DevTools 会自动按可用版本调整）。
4. 编译预览应看到空壳页「南沙积水研判 / 小程序骨架已就位」。

> `packOptions.ignore` 已排除 `tests/` 与 `node_modules/`，不会打进上传包；DevTools 对 TS 按需编译，未引用的测试文件不会参与编译。

## 运行测试（node 直跑纯 TS）

```bash
cd miniprogram
npm install        # 首次
npm test           # vitest run（9 个用例）
npm run typecheck  # tsc 双配置类型检查
```

## 契约镜像同步纪律

`lib/types.ts` / `lib/labels.ts` 是复制品，**不要直接改**。上游改了之后：

```bash
npm run sync:mirror   # 从 ../frontend/src 重新复制
npm test              # contract-mirror.test.ts 校验逐字节一致
```

改了一边没同步，`contract-mirror.test.ts` 会红，防止镜像漂移。

## 后续 ticket 落点

- #13 后端异步 submit/poll 契约（服务端，不在此目录）
- #15 输入页 + 云存储传图 + 提交/轮询 → 新增 `pages/input/`
- #16 三阶段渐进揭示 + 证据链 → `lib/reveal.ts`（纯 TS 接缝）
- #17 地图卡 marker + 偏移环 + wgs2gcj → `lib/wgs2gcj.ts` / `lib/mapOverlay.ts`（纯 TS 接缝）+ `pages/` 看/知/判
- #18 云托管 CallContainer 部署（服务端）
