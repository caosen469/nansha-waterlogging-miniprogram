# 小程序网络能力调研：wx.uploadFile / wx.request 流式（SSE）/ 合法域名

> 调研日期：2026-08-16
> 目的：为「FastAPI + Vue 网页 demo → 原生微信小程序」改造确定拍照上传与「分析进度展示」的网络实现方案（`POST /analyze` 全量 JSON 与 `POST /analyze/stream` SSE 两条后端路径）
> 范围：仅采信微信官方一手来源（developers.weixin.qq.com 开发者文档；微信开放社区官方置顶帖仅作已知问题佐证）

---

## 1. wx.uploadFile：响应形状、超时/大小限制、是否支持流式

**结论先行**：`res.data` 是 **string**，需自行 `JSON.parse`；官方文档**未给出上传文件大小硬性上限**；`UploadTask` 只有进度/取消能力，**不支持流式响应**；该接口**不支持 Promise 风格调用**。

### 1.1 响应形状：res.data 是字符串

- [wx.uploadFile 官方文档](https://developers.weixin.qq.com/miniprogram/dev/api/network/upload/wx.uploadFile.html) 的 `object.success` 参数表：
  - > `data string 开发者服务器返回的数据`
  - > `statusCode number 开发者服务器返回的 HTTP 状态码`
  - 即：**返回的是原始字符串**，后端返回 JSON 时必须手动 `JSON.parse(res.data)`（官方示例代码亦如此：`const data = res.data`）。
- [网络使用说明](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)：
  - > `建议服务器返回值使用 UTF-8 编码`
  - > `只要成功接收到服务器返回，无论 statusCode 是多少，都会进入 success 回调。请开发者根据业务逻辑对返回值进行判断。`
  - 即：HTTP 4xx/5xx 也走 `success`，必须自行判断 `statusCode`；返回值建议 UTF-8，非 UTF-8 有转换失败可能。

### 1.2 超时与大小限制

- 上传请求本身是普通 HTTPS POST，默认超时与并发同 `wx.request`，见 [网络使用说明](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)：
  - > `默认超时时间是 60s`
  - > `wx.request、wx.uploadFile、wx.downloadFile 的最大并发限制是 10 个`
  - > `小程序进入后台运行后，如果 5s 内网络请求没有结束，会回调错误信息 fail interrupted`
- `wx.uploadFile` 支持单次 `timeout` 参数覆盖默认 60s（[官方文档](https://developers.weixin.qq.com/miniprogram/dev/api/network/upload/wx.uploadFile.html)：> `timeout number 否 超时时间，单位为毫秒 2.10.0`）。
- **文件大小**：在 [wx.uploadFile 文档](https://developers.weixin.qq.com/miniprogram/dev/api/network/upload/wx.uploadFile.html) 与 [网络使用说明](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html) 中**均未规定上传文件大小上限**（仅代码包体积、并发数、超时时间有明文限制）。拍照原图建议压缩后再传，属工程实践而非官方硬性限制。

### 1.3 不支持流式响应

- [wx.uploadFile 官方文档](https://developers.weixin.qq.com/miniprogram/dev/api/network/upload/wx.uploadFile.html)：
  - > `以 Promise 风格 调用：不支持`（只能用 success/fail/complete 回调）
  - 返回的 `UploadTask`：> `一个可以监听上传进度进度变化的事件和取消上传的对象`。
  - `UploadTask` 的全部方法仅 `abort / offHeadersReceived / offProgressUpdate / onHeadersReceived / onProgressUpdate`（文档页面方法列表），**没有 onChunkReceived 之类逐块接收响应的能力**，也没有 `responseType` 参数 → **wx.uploadFile 无法增量消费 SSE 响应，只能等整个响应完成**。

---

## 2. wx.request 的 enableChunked / onChunkReceived：SSE 增量消费可行性

**结论先行**：可行但有前提——基础库 ≥ 2.20.2、服务端必须走 HTTP/1.1 `Transfer-Encoding: chunked`、SSE 帧需自行解析；且存在官方社区报告的「真机分块异常/截断」问题，必须真机验证。

### 2.1 参数与语义

- [wx.request 官方文档](https://developers.weixin.qq.com/miniprogram/dev/api/network/request/wx.request.html)：
  - > `enableChunked boolean false 否 开启 transfer-encoding chunked。 2.20.2`
  - > `data string/Object/Arraybuffer 开发者服务器返回的数据`
  - > `dataType string json 否 返回的数据格式。值为 json 时，返回的数据为 JSON，返回后会对返回的数据进行一次 JSON.parse`
  - > `timeout number 否 超时时间，单位为毫秒。默认值为 60000 2.10.0`
- [RequestTask 官方文档](https://developers.weixin.qq.com/miniprogram/dev/api/network/request/RequestTask.html)：
  - > `RequestTask.onChunkReceived(function listener) 监听 Transfer-Encoding Chunk Received 事件。当接收到新的chunk时触发。`
  - > `RequestTask.offChunkReceived(function listener) 移除 Transfer-Encoding Chunk Received 事件的监听函数`

**推论（均以上述引文为据）**：
- 消费 SSE 时 `enableChunked: true`，用 `requestTask.onChunkReceived(cb)` 逐块拿数据，**不要设 `dataType:'json'`**（json 会整体 JSON.parse，流式过程中必然失败；默认 `text` 即可）。
- chunk 边界 ≠ SSE 事件边界：一个事件可能被拆成多块、多事件可能合在一块，**必须自行缓冲拼接，按 `\n\n` 分帧、按 `data:` 行提取、解析 `event:` 区分 thinking/stage/done/error**。
- 官方文档未在当前页列出 chunk 回调参数明细（返回原始字节，需自行解码拼接），落地前建议先用一个最小 SSE 后端在真机打点验证。

### 2.2 协议层面的硬约束

- [wx.request 官方文档「useHighPerformanceMode 高性能模式说明」](https://developers.weixin.qq.com/miniprogram/dev/api/network/request/wx.request.html)：
  - > `除声明了 enableChunked 后会走 HTTP1 以外，均会自动开启 HTTP2/HTTP3 等优化能力`
  - 即开启 `enableChunked` 后**强制走 HTTP/1.1**，服务端必须真正按 chunked 输出（FastAPI/Starlette 的 SSE 即为此实现，可满足）。
- 整个请求仍受 [网络使用说明](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html) 的约束：默认超时 60s、`wx.request` 并发上限 10、**进后台 5s 未结束会 `fail interrupted`** → 长时间 SSE 需评估超时参数与前后台切换场景，且长连接会占用并发额度。

### 2.3 开发者工具 vs 真机差异 / 已知问题

- 官方文档**未**声明工具与真机行为差异；但微信开放社区有两篇官方**置顶**帖反映真机问题（论坛一手来源，标题即现象）：
  - [置顶 RequestTask.onChunkReceived 分段接收数据，小程序内返回数据异常？](https://fuwu.weixin.qq.com/community/develop/doc/000642826905f8b82751cd4516b800)
  - [置顶 RequestTask.onChunkReceived 接收数据截断问题？](https://fuwu.weixin.qq.com/community/develop/doc/00026418bd48b06553d1bae1c61800)
  - 经验：开发者工具按块即时回调，真机上块可能被合并/缓冲/截断 → **必须以真机（含 iOS/Android 双端）为准做验收**，并做好「最终 `success` 时 `res.data` 为完整响应体」的兜底（SSE 结束后仍可用完整数据解析最终结果）。

---

## 3. 默认方案验证 + 若要做「真流式」所需的后端改动

### 3.1 默认方案（验证通过，推荐首版）

> 拍照 → `wx.uploadFile`（multipart）→ `POST /analyze`（非流式）→ `JSON.parse(res.data)` → 客户端模拟 3 阶段渐进展示

- 与官方文档完全兼容，**可行**：
  - `wx.uploadFile` 天然以 multipart/form-data 上传（[文档](https://developers.weixin.qq.com/miniprogram/dev/api/network/upload/wx.uploadFile.html)：> `客户端发起一个 HTTPS POST 请求，其中 content-type 为 multipart/form-data`），与现有 FastAPI `POST /analyze` 上传式接口匹配；
  - `res.data` 为 string，`JSON.parse` 后得到完整 `AnalysisResult`；
  - 上传期间可用 `UploadTask.onProgressUpdate` 展示上传进度，避免白屏；
  - 「3 阶段渐进展示」为**纯前端模拟**（按时序播报 stage 文案），不依赖网络流，最稳。
- 注意点（引文见 §1/§4）：必须判 `statusCode`；后端域名需配置合法域名（https、ICP 备案、非 IP/localhost）；建议返回 UTF-8。

### 3.2 若要做「真流式」（SSE）所需的后端改动

`wx.uploadFile` 不能流式收响应（§1.3）、`wx.request` 不能发 multipart 文件体（无文件参数），两者互不覆盖 → **必须拆成两段请求**：

1. **上传暂存**：新增后端端点（如 `POST /analyze/upload`）接收 `wx.uploadFile` 的 multipart，将图片**暂存**（对象存储/临时目录，建议 TTL，如 10 分钟），返回 `task_id`（JSON）。
2. **流式消费**：小程序用 `wx.request({ url: '/analyze/stream', method:'POST', enableChunked: true, ... })` 携带 `task_id`（query 或 body）发起请求，服务端按现有 SSE 事件（thinking → stage×4 → done|error，`text/event-stream`）输出；小程序在 `onChunkReceived` 中缓冲拼接、按 `\n\n` 分帧解析事件，实时渲染各阶段。
3. 后端需满足：输出走 **HTTP/1.1 chunked**（`enableChunked` 强制 HTTP1，见 §2.2 引文）；**默认 60s 超时**需按推理时长评估（[网络使用说明](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)引文见 §1.2），必要时在 `wx.request` 上调大 `timeout`；长连接占用并发额度（上限 10）。

---

## 4. 「不校验合法域名」开关（开发环境跳过域名校验）

- [网络使用说明](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)：
  - > `在微信开发者工具中，可以临时开启「开发环境不校验请求域名、TLS 版本及 HTTPS 证书」选项，跳过服务器域名的校验。此时，在微信开发者工具中及手机开启调试模式时，不会进行服务器域名的校验。`
  - > `如果手机上出现「打开调试模式可以发出请求，关闭调试模式无法发出请求」的现象，请确认是否跳过了域名校验，并确认服务器域名和证书配置是否正确。`
- **解读**：该开关同时作用于 `wx.request` 与 `wx.uploadFile`（两者同属 [网络使用说明](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html) 管辖的「服务器域名配置」：> `包括普通 HTTPS 请求（wx.request）、上传文件（wx.uploadFile）、下载文件（wx.downloadFile）和 WebSocket 通信（wx.connectSocket）`）。
- **生效范围**：开发者工具内**始终生效**；真机**仅在「打开调试模式」时生效**——普通用户真机（关闭调试）仍强制校验域名与 HTTPS 证书。因此**该开关只够本地联调，不能作为生产绕过手段**。
- 生产必须走合法域名配置，同一页面约束：
  - > `域名只支持 https（wx.request、wx.uploadFile、wx.downloadFile）和 wss（wx.connectSocket）协议`
  - > `域名不能使用 IP 地址（小程序的局域网 IP 除外）或 localhost`
  - > `域名必须经过 ICP 备案`
  - > `不支持配置父域名，使用子域名`
  - 另：`api.weixin.qq.com` 不可配置为服务器域名（引文同页：> `出于安全考虑，api.weixin.qq.com 不能被配置为服务器域名`）；HTTPS 证书需有效、受系统信任、域名一致、TLS 1.2+（同页「HTTPS 证书」小节）。

---

## 5. 结论与落地建议

1. **首版直接用默认方案**：`wx.uploadFile` → 非流式 `POST /analyze` → `JSON.parse(res.data)` → 前端模拟阶段展示。零后端改动、与官方文档完全一致、最稳。
2. 若产品要求「真·打字机/阶段实时流」，再上**两段式**：新增 `POST /analyze/upload`（暂存图片、返回 task_id）+ `wx.request({ enableChunked:true })` 消费 `/analyze/stream` SSE，自行按 `\n\n`/`data:` 解析；后端保持 HTTP/1.1 chunked 输出。
3. 真流式必须**真机双端验收**：官方社区有置顶帖报告 chunk 分段异常/截断（§2.3），且 `enableChunked` 强制 HTTP1、默认超时 60s、占用并发额度、进后台 5s 中断。
4. 上传后**必须校验 `statusCode`** 并手动 `JSON.parse(res.data)`；`wx.uploadFile` 不支持 Promise 风格，用回调（或自行封装）。
5. 「不校验合法域名」只在开发者工具与「真机+调试模式」下生效，生产必须配置 https 合法域名（ICP 备案、不可 IP/localhost、不可 api.weixin.qq.com）。

---

## 关键一手来源

- wx.uploadFile：[https://developers.weixin.qq.com/miniprogram/dev/api/network/upload/wx.uploadFile.html](https://developers.weixin.qq.com/miniprogram/dev/api/network/upload/wx.uploadFile.html)
- wx.request（含 enableChunked）：[https://developers.weixin.qq.com/miniprogram/dev/api/network/request/wx.request.html](https://developers.weixin.qq.com/miniprogram/dev/api/network/request/wx.request.html)
- RequestTask（含 onChunkReceived）：[https://developers.weixin.qq.com/miniprogram/dev/api/network/request/RequestTask.html](https://developers.weixin.qq.com/miniprogram/dev/api/network/request/RequestTask.html)
- 网络使用说明（合法域名/超时/并发/跳过域名校验）：[https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)
- 微信开放社区（官方置顶帖，真机 chunk 问题佐证）：
  - [RequestTask.onChunkReceived 分段接收数据，小程序内返回数据异常？](https://fuwu.weixin.qq.com/community/develop/doc/000642826905f8b82751cd4516b800)
  - [RequestTask.onChunkReceived 接收数据截断问题？](https://fuwu.weixin.qq.com/community/develop/doc/00026418bd48b06553d1bae1c61800)
