# 微信云托管（CloudBase Run / 云开发）能否承载 `/analyze` 后端：免备案 + 常驻调研

> 调研日期：2026-08-16
> 目的：判定「南沙积水研判」FastAPI 后端（`POST /analyze` 30~60+ 秒非流式 pipeline）能否迁移到微信云托管，实现**无需自有机器常驻 + 无 ICP 备案域名**的演示交付（分享小程序码给他人试用）。所有硬数字（15s / 100K / 备案边界 / 体验版资格）均已对微信官方文档逐条核对，**不依赖记忆**。
> 结论速览：**可行，但必须改架构**——免备案路径（CallContainer）有 15s / 100K 两条硬上限，当前「一张手机原图 + 一次阻塞请求 30~60s」的契约无法原样落地，必须改为「云存储传图 + 异步提交/轮询」，这会涟漪到小程序数据契约（另一个 ticket）。

---

## 0. 结论速览

| 维度 | 结论 |
|---|---|
| 免备案常驻 | ✅ CallContainer 官方明确「无需域名、无需备案」 |
| `/analyze` 30~60s 阻塞请求 | ❌ 必然超 CallContainer 15s 上限 |
| 手机原图 1~5MB 直传请求体 | ❌ 必然超 CallContainer 100K 上限 |
| 公网访问（wx.request）替代 | ⚠️ 无 15s 限制，但体验版/正式版**必须备案域名**，违背「免备案」目标 |
| 云函数承载重型 pipeline | ⚠️ 超时可到 60s（甚至更长），但内存/冷启动/依赖包体积是硬伤，不推荐作为主路径 |
| **推荐最短路径** | **CallContainer（免备案）＋ 云存储传图（fileID）＋ 异步提交/轮询** |

---

## 1. 两种访问模式与备案边界（Q1）

### 1.1 CallContainer（`wx.cloud.callContainer`）：免域名、免备案

官方《微信云托管开发常识》原文（[know.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html)）：

> 「小程序/公众号可使用 **CallContainer**，无需域名，因此 **不需要在 mp 管理后台配置服务器域名**，从而一开始就无需申请域名，也 **无需备案**。」

《自定义域名》指南同样明确（[domain](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/domain/)）：

> 「小程序/公众号前端调用云托管服务，**不需要使用域名**……**也不需要域名备案**。」

《微信小程序-访问云托管服务》列出的使用优势（[call/mini](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/mini.html)）：

> 「**无需在小程序后台配置「服务器域名」**；后端可直接获取用户信息，无需调接口即可以获取 openid 等。」

唯一技术前提是**基础库 ≥ 2.23.0**（[call/mini](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/mini.html) 与 [call/faq](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/faq.html) 的「基础库版本太低」排查项）。

### 1.2 公网访问 / 自定义域名 / 默认公网域名

| 访问方式 | 是否需备案 | 能否用于小程序（体验版/正式版） | 官方原文 | 来源 |
|---|---|---|---|---|
| **默认公网域名** | 不备案也无法正式使用 | ❌ 不能 | 「默认公网域名性能有限制，**仅能支持接口测试使用，请勿用于正式生产环境**。**小程序后台也无法配置使用默认公网域名**。」 | [know.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html) |
| **自定义域名**（wx.request） | ✅ **必须备案** | 能，但需备案域名 | 「域名一定需要完成**域名备案，否则无法访问**」「步骤二：域名备案——如域名不备案，则无法访问的。」 | [domain](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/domain/) |

补充一条关键限制（[domain](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/domain/)）：

> 「微信云托管主要面向小程序/公众号业务，一般情况下无需使用自定义域名，因此**暂未支持域名备案功能**。当前推荐另外购买服务器……」

即：即便项目愿意备案，云托管平台本身**不提供备案入口**，需要另购服务器/走腾讯云备案，再回来绑自定义域名。对本项目「无备案域名」的前提，这条路径基本走不通。

### 1.3 体验版资格：CallContainer 是官方文档的免备案例外

- 官方文档对 CallContainer **未区分开发版/体验版/正式版**，唯一版本约束是基础库 ≥ 2.23.0（见 1.1）。
- **工程判断**（基于官方机制，非文档原句）：`wx.cloud.callContainer` 走 `wx.cloud` SDK 的微信云通道，**不经过 `wx.request` 的「服务器域名 + 备案」校验**。因此那条「体验版/正式版用 `wx.request` 必须配置已备案 HTTPS 域名」的规则（见 [network.html](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)，本仓库既有调研 [real-device-reachability.md](real-device-reachability.md) 已核实）**不作用于 CallContainer**。CallContainer 在开发版/体验版/正式版**均可用且均免备案**——这正是本项目的交付答案。
- 前提动作：需先在微信云托管控制台**开通云环境并关联该 AppID**（首次进入控制台会引导新建环境，见 [Python 自定义部署](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/quickstart/custom/python.html) 第一步）。开通后 CallContainer 即全版本可用。

---

## 2. 硬限制 vs 当前 pipeline（Q2）

### 2.1 两个硬数字（官方原文确认）

| 限制 | 值 | 官方原文 | 来源 |
|---|---|---|---|
| CallContainer 超时 | **≤ 15 秒** | 「小程序/公众号中 **CallContainer 超时时间不得超过 15 s**」「callContainer 方法设置的 timeout 超时参数**最大值不得大于 15 秒**，否则无效。」 | [know.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html) · [call/faq.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/faq.html)（errCode 102002） |
| CallContainer 请求体 | **≤ 100K** | 「CallContainer **请求大小限制 100K**，请求中不建议包含图片，可通过对象存储处理。」「errCode -606001｜**请求包大小超过 100KB**：请勿在请求体中加入图片/视频/文件。」 | [know.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html) · [call/faq.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/faq.html) |
| CallContainer 响应体 | **≤ 1MB** | 「errCode -606002｜**响应包大小超过 1MB**」 | [call/faq.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/faq.html) |

> 补充：`wx.cloud.callContainer` API 文档中 `timeout` 参数写成「取值需要小于 1500 毫秒」（[Cloud.callContainer](https://developers.weixin.qq.com/miniprogram/dev/wxcloud/reference-sdk-api/container/Cloud.callContainer.html)），与开发常识/FAQ 的「15 秒」矛盾，属官方文档笔误（应为 15000ms）。本报告以「**15 秒**」为准（两处独立官方页面一致）。

### 2.2 逐条评估

| 约束 | 现状 | 是否必然触发 | 说明 |
|---|---|---|---|
| 超时 15s | `/analyze` 全量 30~60+ s（Stage1 VLM 10~40s ＋ Stage3 LLM 5~20s，见 [architecture.md](../docs/architecture.md)） | **是（典型场景必然）** | 仅 Stage1 就常超 15s；全量 30~60s 远超标。`/analyze/stream`（SSE）同样被 15s 截断，SSE 不能绕过 CallContainer 超时。 |
| 请求体 100K | 手机照片 1~5MB | **是（必然）** | 官方明确「请求中不建议包含图片」。 |
| 响应体 1MB | `AnalysisResult` JSON | 一般不会（但需留意） | 结构化的 Observation/Context/Knowledge JSON 通常 < 1MB；若未来内嵌 base64 图或超长 explanation 需注意。 |

**结论**：当前契约（multipart 原图 + 一次阻塞 30~60s）在 CallContainer 下**两条硬限制全中**，无法原样迁移。

---

## 3. 工作区方案逐条评估（含官方出处）

### 3.1 (a) 云存储传图 → fileID → 后端读图（解决 100K）✅ 官方推荐

官方 FAQ 对超 100K 的**明文解法**就是这条（[call/faq.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/faq.html)，errCode -606001）：

> 「请勿在请求体中加入图片/视频/文件。上述类型**请先上传到「对象存储」后，仅将 fileID 通过请求体传给后端的云托管服务**。」

小程序端 `wx.cloud.uploadFile({cloudPath, filePath})` 成功回调返回 `res.fileID`（文件 ID）（[wx.cloud.uploadFile](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloud/reference-sdk-api/storage/uploadFile/client.uploadFile.html)）。后端（云托管）再凭 fileID 从对象存储下载图片（云托管侧经「对象存储 / 服务端和其他客户端」能力，见 [know.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html) 侧边栏「对象存储」章节）。

- **结论**：100K 问题**彻底解决**，且是官方指定的标准做法。但**不解决 15s 超时**。

### 3.2 (b) 异步提交/轮询（解决 15s）⚠️ 官方建议但云托管上有坑

官方 FAQ 对「普通请求耗时过长」的**明文建议**（[call/faq.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/faq.html)，errCode 102002）：

> 「普通请求耗时过长（非冷启动）时，**建议采用异步方式**，将请求耗时压缩到所设 timeout 之内。」

但云托管的**异步实现有硬约束**。《异步任务场景使用指南》开头引用服务常识（[async.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/scene/noun/async.html)）：

> 「**代码中请不要在请求处理程序范围之外启动后台线程或例程**，并确保在传送响应之前完成所有异步操作。」

并解释原因（同上）：

> 「当你的服务最小实例为 0（低成本模式）……**半小时就直接缩容到 0 了**……你的异步任务如果刚好在缩容的那个容器中，就会**夭折**。」

- **结论（工程判断）**：在云托管实例上「submit 立即返回 → 后台线程继续跑 30~60s → 客户端轮询」的模式**不可靠**——最小副本=0 时半小时缩容会杀掉后台任务；最小副本=1 可保命但持续计费，且扩缩容波动时仍可能丢失。**正确的异步姿势**是把重活放到一个能独立长跑的执行体（云函数，见 3.4），云托管只做「接单 + 轮询结果」的短请求。

### 3.3 (c) 公网访问是否没有 15s 超时？✅ 没有（但需备案域名）

- 官方文档**只对 CallContainer 声明了 15s**（[know.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html) 明确限定「CallContainer 超时时间」）；对**公网访问**未找到 15s 或其它明文网关超时。
- 公网访问的实际天花板是客户端 `wx.request` 的 `timeout`（默认 **60000ms = 60s**，可调大，[wx.request](https://developers.weixin.qq.com/miniprogram/dev/api/network/request/wx.request.html)）。
- **结论**：30~60s 的阻塞 `/analyze` 在**公网访问**下技术上可跑（<60s 或调大 wx.request timeout）。**但**：体验版/正式版走 `wx.request` 必须配置**已备案**自定义域名（默认公网域名小程序后台配不了、且仅测试用，见 1.2）。**这与「免备案」目标直接冲突。**

### 3.4 (d) 云函数能否承载重型 pipeline？⚠️ 超时够、内存/冷启动/包体积是硬伤

| 项 | 值 | 来源 |
|---|---|---|
| 内存 | 默认 **256MB**，可选 **64MB–3072MB** | [CloudBase 云函数·基础配置](https://docs.cloudbase.net/cloud-function/function-configuration/config) |
| 超时（默认） | **3 秒** | 同上 |
| 超时（上限） | 普通云函数（事件触发）**1–900 秒**；HTTP 云函数 **1–7200 秒** | 同上 |
| 超时（旧口径） | CloudBase FAQ 仍写「调整为需要的超时时间（**上限为 60s**）」 | [CloudBase 云函数·FAQ](https://docs.cloudbase.net/cloud-function/faq) |
| 临时磁盘 | 每实例 `/tmp` **512MB**，执行完可能销毁 | [微信云函数·运行机制](https://developers.weixin.qq.com/miniprogram/dev/wxcloud/guide/functions/mechanism.html) |

- 云函数官方给的「长任务」标准姿势（[CloudBase 云函数·FAQ](https://docs.cloudbase.net/cloud-function/faq)）：
  > 「在云函数内使用 callback() 返回成功，**客户端不等待执行结果**。云函数会在超时时间内继续执行直到完毕或超时，将执行结果写入数据库等存储服务，再在客户端获取该结果。」
- **关于「提高超时是否需付费」**：未在官方文档找到「提高超时需付费解锁」的明文说明（工程判断：超时是免费可调的配置；真正的成本来自**内存档位**按 GB·秒计费，以及常驻/预置并发）。
- **工程判断（能否跑重型 pipeline）**：30~60s 的超时是够的（60s 上限，甚至 900s），但**不推荐**用云函数承载本 pipeline：它需要 numpy / opencv / osmnx(geopandas+shapely+networkx) / rasterio / FastAPI 全家桶，冷启动要装依赖、内存需拉到 512MB~1GB、部署包体积受云函数代码包限制，`/tmp` 只有 512MB 且不持久——作为「偶发的异步重活执行体」尚可，作为常驻 API 的替代是劣化方案。

---

## 4. 容器化与运维（Q3）

### 4.1 Dockerfile 要求

- 服务根目录放 `Dockerfile`，云托管构建时**自动查找并使用**（可指定自定义文件名）（[CloudBase·从 Dockerfile 构建](https://docs.cloudbase.net/run/develop/builds/dockerfile)）。
- 应用必须监听云托管注入的 **`$PORT`** 环境变量（官方 Python 示例 `port = int(os.environ.get('PORT', 80))`）（[Python 自定义部署](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/quickstart/custom/python.html)）。对应到本项目：`uvicorn api.app:app --host 0.0.0.0 --port ${PORT}`。
- 一个服务**只能开一个端口**、**不支持 Docker Compose**、只支持 http 协议（[know.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html)）。

### 4.2 数据文件（OSM `.gpkg` + SRTM `.tif`）放哪

| 方案 | 可行性 | 依据 |
|---|---|---|
| 打进镜像 | ✅ 可 | 构建时 COPY 进镜像；缺点是镜像变大、换数据要重新构建 |
| 对象存储挂载/下载 | ✅ 推荐 | 「容器**不支持持久化存储**……请使用「对象存储」管理文件」（[know.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html)）；可启动时从对象存储拉到 `/tmp` 再加载 |
| 云托管持久化盘 | ❌ 不存在 | 官方明确容器无持久化存储（同上） |

> 本项目 `app.py` 的 lifespan 在**启动时一次性加载** `.gpkg` + `.tif`（见 [app.py](../src/api/app.py)），正适合「镜像内置或启动时下载到 `/tmp`」。注意 `/tmp` 在扩缩容/重启后会还原，且冷启动要重跑这份加载，见 4.3。

### 4.3 冷启动行为

- 最小副本=0 时，**半小时无请求缩容到 0**；再次请求触发**冷启动（0→1）**，耗时由服务启动速度决定（含上述数据加载 + 依赖初始化）（[know.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html)）。
- 想避免冷启动 → 「服务设置」里把「实例副本数」最小值设为 1（常驻，持续计费）（同上）。
- 冷启动会**叠加**到 CallContainer 的 15s 预算里（errCode 102002 明确把「冷启动耗时超过 timeout」列为超时原因之一，[call/faq.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/faq.html)）——对本项目是双重打击：数据加载冷启动本身就可能吃掉十几秒。

### 4.4 密钥注入

- 官方示例即用环境变量读取运行参数（`os.environ.get('PORT', 80)`）（[Python 自定义部署](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/quickstart/custom/python.html)）；`DASHSCOPE_API_KEY` / `WECHAT_APPSECRET` / `LOGIN_SIGNING_SECRET` 在「服务设置」中以环境变量注入（本项目 `config.py` 的 pydantic-settings 已按大写环境变量读取，见 [config.py](../src/config.py)，天然兼容）。
- **工程判断**：密钥**绝不打进镜像或前端**，放服务设置环境变量；AppSecret 属官方点名的敏感信息只能存服务端（见本仓库 [wechat-login-openid.md](wechat-login-openid.md) 与 [安全指引](https://developers.weixin.qq.com/miniprogram/dev/framework/security.html)）。

---

## 5. 结论与最短路径（Q4）

### 5.1 判定：**可行，但必须改架构（feasible-with-changes）**

- **免备案常驻**：✅ 只有 CallContainer 一条路（默认公网域名小程序不可用、自定义域名必须备案）。
- **当前契约不可原样落地**：CallContainer 的 **15s** 与 **100K** 两条硬上限，分别命中 `/analyze` 的「30~60s」与「手机原图 1~5MB」。这不是调参能绕过的，是**结构性冲突**。
- 公网访问虽无 15s，但需要备案域名，**违背本项目前提**。

### 5.2 推荐最短路径

1. **CallContainer（免备案）+ 关闭公网访问**：后端只被小程序调用，按官方建议关公网访问，天然免疫 DDoS（[call/mini](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/mini.html)）。
2. **云存储传图**：小程序 `wx.cloud.uploadFile` 拿 `fileID` → 请求体只传 `fileID`（+ 可选 location）→ 后端凭 fileID 从对象存储读图。**解决 100K。**
3. **异步提交/轮询**：`/analyze` 拆成「提交任务（短请求，<15s，返回 `job_id`）」＋「轮询结果（短请求）」＋「重活在独立执行体完成、结果落云数据库/云存储」。**解决 15s。**
   - 重活执行体优先选**云函数**（超时可到 60s/更长，结果写存储，客户端不等待——官方 FAQ 明文姿势），而不是在云托管实例上开后台线程（会随缩容夭折）。
   - 云托管服务本体建议最小副本=1 常驻（避免冷启动吃满 15s 预算），这是为演示稳定性付的必要费用。

### 5.3 涟漪到小程序数据契约（必须交给决策 ticket）

- **图片路径**：从「multipart 原图」改为「`wx.cloud.uploadFile` → `fileID` 入参」。
- **请求模型**：从「一次阻塞 `POST /analyze` → `AnalysisResult`」改为「**submit → job_id → poll → result**」三段契约（或等价的事件通知）；`/analyze/stream`（SSE）在 CallContainer 下同样受 15s 限制，不能作为绕过手段。
- **错误语义**：新增「任务进行中 / 失败 / 超时」等中间态，与现有 `AnalysisResult` 的降级语义并存。
- **登录/身份日志**：CallContainer 可直接从 header 取 openid（[call/mini](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/mini.html)），可简化既有 `/login` 方案（本仓库 [wechat-login-openid.md](wechat-login-openid.md)）。

---

## 6. 一手来源清单

| 主题 | 来源 URL |
|---|---|
| 云托管开发常识（15s/100K/免备案/冷启动/无持久化） | https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html |
| 调用服务常见问题（errCode 102002/-606001/-606002、异步建议、基础库 2.23.0） | https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/faq.html |
| 微信小程序-访问云托管服务（CallContainer 用法/优势/基础库） | https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/mini.html |
| 自定义域名（备案边界、默认公网域名仅测试用） | https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/domain/ |
| 异步任务场景使用指南（后台线程/缩容夭折） | https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/scene/noun/async.html |
| Python 自定义部署（Dockerfile/`$PORT`/默认域名） | https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/quickstart/custom/python.html |
| `wx.cloud.uploadFile`（fileID） | https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloud/reference-sdk-api/storage/uploadFile/client.uploadFile.html |
| `Cloud.callContainer` API | https://developers.weixin.qq.com/miniprogram/dev/wxcloud/reference-sdk-api/container/Cloud.callContainer.html |
| `wx.request`（默认 timeout 60000ms） | https://developers.weixin.qq.com/miniprogram/dev/api/network/request/wx.request.html |
| 微信云函数·运行机制（`/tmp` 512MB） | https://developers.weixin.qq.com/miniprogram/dev/wxcloud/guide/functions/mechanism.html |
| CloudBase 云函数·FAQ（超时上限 60s / 长任务写法） | https://docs.cloudbase.net/cloud-function/faq |
| CloudBase 云函数·基础配置（内存 256MB/64–3072MB，超时 3s/1–900s/1–7200s） | https://docs.cloudbase.net/cloud-function/function-configuration/config |
| CloudBase·从 Dockerfile 构建 | https://docs.cloudbase.net/run/develop/builds/dockerfile |
