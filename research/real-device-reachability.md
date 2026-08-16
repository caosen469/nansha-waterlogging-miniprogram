# 真机预览/真机调试与本地后端可达性调研（无备案域名方案）

> 调研日期：2026-08-16
> 目的：南沙积水研判小程序为内部演示、运行于真实手机。有 AppID、无 ICP 备案 HTTPS 域名，后端为本地 FastAPI（当前 `localhost:8000`）。本文核实「不校验合法域名」在真机的生效范围、真机调试/预览两种交付方式的可达地址，以及 ngrok / cloudflared / 微信官方免备案路径的可行性。
> 所有论断均附一手来源（微信官方文档 developers.weixin.qq.com 与隧道工具官方文档）及原文引用。

---

## 1. 结论速览

| 运行方式 | 能否连本地 FastAPI 后端 | 前提条件 | 备注 |
|---|---|---|---|
| 开发者工具模拟器 | ✅ localhost / 局域网 IP / 任意 http(s) | 勾选「开发环境不校验请求域名、TLS 版本及 HTTPS 证书」 | 仅工具内生效 |
| 预览（扫码 → 真机开发版） | ⚠️ 局域网 IP 可、`localhost` 不可 | 手机端开启「调试模式」+ 基础库 ≥ 2.4.0 | 勾选不校验本身在真机无效，必须手机开调试 |
| 真机调试（远程调试） | ⚠️ 局域网 IP 可、`localhost` 不可 | 同上（真机调试天然运行在真机） | 与预览在后端可达性上无本质区别，多断点/Storage 调试能力 |
| 体验版 / 正式版 | ❌ 本地后端不可达 | 必须配置「已备案」的 HTTPS 合法域名 | 无备案 → 本 demo 不适用 |
| 内网穿透（ngrok / cloudflared） | ✅ 公网 HTTPS 域名 | 隧道进程保持运行 + 真机调试模式 | 域名境外、不可备案 → 仅限开发版调试场景 |
| 微信云托管 CallContainer | ✅ 官方免备案 | 需把 FastAPI 容器化部署到云端 | 官方文档明确「无需备案」，但本地后端需迁移 |

**演示推荐路径**：手机与开发机同一 Wi-Fi，FastAPI 绑定 `0.0.0.0`，小程序内用开发机局域网 IP（如 `http://192.168.x.x:8000`），开发者工具勾选「不校验合法域名」+ 真机/预览时手机端打开「调试模式」；若需手机不在同一局域网也能演示，则用 cloudflared quick tunnel（或 ngrok）暴露公网 HTTPS。

---

## 2. 「不校验合法域名」的作用范围（Q1）

### 2.1 官方规定：请求必须 HTTPS，域名需配置且备案

微信官方《基础能力 / 网络 / 使用说明》：

> 「小程序必须使用 HTTPS/WSS 发起网络请求。请求时系统会对服务器域名使用的 HTTPS 证书进行校验，如果校验失败，则请求不能成功发起。」（[network.html](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)）

> 「每个微信小程序需要事先设置通讯域名，小程序只可以跟指定的域名进行网络通信。」「域名只支持 https … 和 wss … 协议；域名不能使用 IP 地址（小程序的局域网 IP 除外）或 localhost；… 域名必须经过 ICP 备案；」（同上）

### 2.2 勾选「不校验」在真机上的生效条件：手机必须开「调试模式」

官方原文（关键）：

> 「在微信开发者工具中，可以临时开启『开发环境不校验请求域名、TLS 版本及 HTTPS 证书』选项，跳过服务器域名的校验。此时，**在微信开发者工具中及手机开启调试模式时**，不会进行服务器域名的校验。」（[network.html](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)）

> 「如果手机上出现『打开调试模式可以发出请求，关闭调试模式无法发出请求』的现象，请确认是否跳过了域名校验，并确认服务器域名和证书配置是否正确。」（同上）

即：**该选项本身只作用于开发者工具；在真实手机上生效的前提是手机端打开「调试模式」**（开发版小程序右上角菜单中的开发调试开关）。预览扫码后手机提示 `request:fail url not in domain list` 的常见原因正是真机未开调试模式——微信开放社区同名问题帖即为佐证：

> 「不效验域名方法在扫码预览的时候不管用」——「勾选不校验只在开发者工具中管用，**真机上打开调试模式**」（[微信开放社区](https://developers.weixin.qq.com/community/minihome/doc/0004a890674dd8986470f837f66c00)）

补充：即使调试模式下可发纯 HTTP（非 HTTPS）请求，这也只是调试期行为；iOS 证书另有 ATS 要求（官方 network.html「iOS 下证书必须满足苹果 App Transport Security (ATS) 的要求」），正式环境必须 HTTPS。

---

## 3. 真机调试 vs 预览：哪些后端地址可达（Q2）

### 3.1 两种方式都让代码跑在真机（开发版）

真机调试官方定义：

> 「真机远程调试功能可以实现直接利用开发者工具，通过网络连接，**对手机上运行的小程序**进行调试」；「工具会将本地代码进行处理打包并上传，就绪之后，使用手机客户端扫描二维码即可弹出调试窗口」（[remote-debug.html](https://developers.weixin.qq.com/miniprogram/dev/devtools/remote-debug.html)）

预览即扫码安装开发版（官方《启动类型介绍》：「二、开发版：运行起来相当于小程序的开发版模式」「三、开发版（远程调试）：运行起来相当于开发者工具『小程序模式』下的真机调试模式」）（[package.html](https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/miniapp/handbook/test/package.html)）。因此网络请求都从**手机**发出。

### 3.2 localhost 不可用；局域网 IP 可用

真机上 `localhost` 指向手机自身，而官方明确禁止访问本机 IP：

> 「从基础库 2.4.0 开始，网络接口允许与局域网 IP 通信，但要注意 **不允许与本机 IP 通信**。」（[network.html](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)）

> 「域名不能使用 IP 地址（**小程序的局域网 IP 除外**）或 localhost」（同上）

结论：真机上写 `http://localhost:8000` 必然失败（打到自己、且属「本机 IP」被禁）。正确做法是 FastAPI 监听 `0.0.0.0`，小程序请求开发机局域网 IP（如 `http://192.168.1.5:8000`），手机与开发机同 Wi-Fi 即可，配合真机调试模式绕过域名校验。

### 3.3 公网地址

- 公网 **IP**：不能配置为合法域名（官方：「域名不能使用 IP 地址…或 localhost」，局域网 IP 除外），仅调试模式下可绕过校验直连。
- 公网 **HTTPS 域名**（有有效证书）：调试模式下同样可绕过域名清单校验；生产（体验版/正式版）则必须在后台配置该域名且已备案。
- 两种交付方式在后端可达性上**没有本质区别**：都是真机直连，差别仅在真机调试多出断点/Sources/Storage 等调试能力（[remote-debug.html](https://developers.weixin.qq.com/miniprogram/dev/devtools/remote-debug.html)）。

| 交付方式 | 代码运行位置 | `localhost` | 局域网 IP | 公网 HTTPS 域名 | 额外能力 |
|---|---|---|---|---|---|
| 模拟器 | 开发机 | ✅ | ✅ | ✅（勾选不校验） | 工具内调试 |
| 预览（开发版） | 真机 | ❌（=手机自身且本机 IP 被禁） | ✅（同 Wi-Fi + 调试模式） | ✅（调试模式） | — |
| 真机调试 | 真机 | ❌ | ✅（同 Wi-Fi + 调试模式） | ✅（调试模式） | 断点、Storage、Console 等 |

---

## 4. 内网穿透工具（Q3）

### 4.1 ngrok

官方文档（[ngrok Docs](https://ngrok.com/docs/) / [Pricing](https://ngrok.com/pricing)）：

> 「The free plan includes one automatically assigned **dev domain** (for example, `your-assigned-name.ngrok-free.app`) tied to your account. You can point up to 3 online endpoints at it」（[Domain limits](https://ngrok.com/docs/domain-limits/)）

> 免费版：「Up to 3 online endpoints / Up to 1GB data transfer / Up to 20k HTTP/S requests / Assigned dev domain」（[Pricing](https://ngrok.com/pricing)）

- **HTTPS 自动提供**，域名随账号固定（免费版 dev domain 重启不变；付费才可自定义域名）。
- 免费版对浏览器流量有 ngrok 插页警告，但官方明确 API 调用不受影响：「ngrok shows an interstitial page in front of all HTML browser traffic on the free tier… **This does not impact users serving APIs or accessing ngrok endpoints programmatically.**」（[Interstitial](https://ngrok.com/docs/domain-limits/#removing-the-interstitial-page)）——小程序 `wx.request` 属程序化访问，无需处理插页。
- **备案**：ngrok 域名为境外服务商域名，无法 ICP 备案 → 不能配置为微信合法域名 → 仅开发版+调试模式/真机调试可用。
- 稳定性：免费额度 1GB / 2 万次请求足够演示；但 ngrok 边缘节点在境内网络的可达性可能不稳定（实践经验，非官方承诺）。

### 4.2 cloudflared（TryCloudflare 临时隧道）

官方文档（[Cloudflare Quick Tunnels](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/)）：

> 「TryCloudflare will launch a process that generates a **random subdomain on `trycloudflare.com`**. Requests to that subdomain will be proxied through the Cloudflare network to your web server running on localhost.」

> 「**Quick Tunnels are intended for testing and development only.** For production use, create a remotely-managed tunnel.」（页面顶部 Note）

> 「**We don't guarantee any SLA or uptime of TryCloudflare**… Free tunnels are meant to be used for testing and development, not for deploying a production website.」（FAQ 区）

- 无需账号，一条命令 `cloudflared tunnel --url http://localhost:8000` 即得 `https://<随机子域名>.trycloudflare.com`，HTTPS 自动。
- 每次重启随机子域名会变（不固定）；官方明确无 SLA、仅测试用途。
- 备案：同 ngrok，境外域名不可备案 → 仅调试模式可用。

### 4.3 微信官方免备案路径：云托管 CallContainer（非「内网穿透」但同目标）

微信官方《微信云托管开发常识》：

> 「小程序/公众号可使用 CallContainer，**无需域名，因此不需要在 mp 管理后台配置服务器域名，从而一开始就无需申请域名，也无需备案**。」（[know.html](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html)）

限制（同页）：

> 「CallContainer 超时时间不得超过 15 s」「CallContainer 请求大小限制 100K」「默认公网域名性能有限制，仅能支持接口测试使用，请勿用于正式生产环境。小程序后台也无法配置使用默认公网域名。」

注意：云托管不是穿透本地后端，而是把后端容器化部署到微信云端；本地 FastAPI 需迁移（Docker 化）。官方网络文档亦确认：「如使用微信云托管作为后端服务，则可无需配置通讯域名」（[network.html](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)）。

### 4.4 方案对比

| 方案 | HTTPS | 是否需备案 | URL 稳定性 | 境内可达性 | 适合场景 |
|---|---|---|---|---|---|
| 局域网 IP 直连 | ❌（调试期 http） | 否 | 稳定（IP 固定） | 优（同 Wi-Fi） | 手机与开发机同网演示（首选） |
| ngrok 免费版 | ✅ | 否（但不可备案→仅调试模式） | 域名固定 | 一般（境外边缘节点） | 手机异网/公网演示 |
| cloudflared quick tunnel | ✅ | 否（同左） | 每次重启随机 | 一般 | 临时公网演示 |
| 微信云托管 CallContainer | ✅（微信私有协议） | 否（官方免备案） | 稳定 | 优（微信内网） | 需云端后端，免备案正式化 |

---

## 5. 备案 HTTPS 域名路线的边界（Q4，仅记档）

官方《网络 / 服务器域名配置》：

> 「域名只支持 https (wx.request、wx.uploadFile、wx.downloadFile) 和 wss (wx.connectSocket) 协议；域名不能使用 IP 地址（小程序的局域网 IP 除外）或 localhost；… **域名必须经过 ICP 备案**；」（[network.html](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)）

证书要求（同页）：证书有效、被系统信任、域名与证书一致、信任链完整、TLS ≥ 1.2、iOS 满足 ATS、不支持自签名证书。体验版/正式版（含审核）都必须走「已备案 HTTPS 域名」这一正式路线；本 demo 无备案，故仅能在开发版 + 调试模式/真机调试范围内演示，正式发布需另行备案（本任务不展开）。

---

## 6. 参考资料

**微信官方文档（developers.weixin.qq.com）**
- 基础能力/网络/使用说明：<https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html>
- 小程序调试/真机调试（远程调试功能概述）：<https://developers.weixin.qq.com/miniprogram/dev/devtools/remote-debug.html>
- 真机调试 2.0：<https://developers.weixin.qq.com/miniprogram/dev/devtools/remote-debug-2.html>
- 启动类型介绍（开发版/开发版（远程调试））：<https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/miniapp/handbook/test/package.html>
- 微信云托管开发常识（CallContainer 免备案）：<https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/guide/debug/know.html>
- 微信开放社区（社区佐证）：「不效验域名方法在扫码预览的时候不管用」<https://developers.weixin.qq.com/community/minihome/doc/0004a890674dd8986470f837f66c00>

**隧道工具官方文档**
- ngrok Docs（Dev domains / 免费版限制 / 插页说明）：<https://ngrok.com/docs/>、<https://ngrok.com/docs/domain-limits/>
- ngrok Pricing（免费版额度）：<https://ngrok.com/pricing>
- Cloudflare Quick Tunnels：<https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/>

> 提示：第 4.1/4.2 中「境内网络可达性一般」为工程经验判断，非上述官方文档承诺；正式文档仅保证隧道本身能力与免费版限制。
