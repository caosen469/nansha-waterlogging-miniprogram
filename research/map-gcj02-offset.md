# 微信小程序 `<map>` 组件调研：渲染能力、GCJ-02 坐标系与腾讯位置服务 Key/权限配置

> 调研日期：2026-08-16
> 目的：为南沙积水研判小程序（FastAPI + Vue Web demo → 原生微信小程序）确定 `<map>` 组件的渲染能力与 Key 依赖、WGS84→GCJ-02 坐标偏移量级与转换方案、以及权限/隐私/Key 配置清单。仅使用官方一手资料。

---

## 0. TL;DR 结论

- `<map>` 组件原生支持 **markers（标记点）、polyline（路线）、circles（圆）、polygons（多边形）** 等点线面叠加，基础渲染**不要求** Key；Key（`subkey`）用于**个性化地图**，**地图服务 API（搜索/逆地址解析/路线规划）与小程序插件**则必须使用腾讯位置服务 Key。
- 微信官方明确：**`<map>` 组件与 `wx.getLocation` 使用火星坐标系（GCJ-02）**，而本项目后端 Grounding 阶段产出自 OSM 的 **WGS84** 坐标。中国大陆范围内两坐标系偏移 **100–700 米**（Wikipedia GCJ-02 条），远超偏移圈半径（数十米量级）——**必须转换后才能渲染 grounding 点标记与偏移圈**。
- `wx` **没有**内置 WGS84→GCJ-02 转换 API；可行方案：① 前端自实现开源 `wgs2gcj` 算法（精度约 1–2 米，推荐）；② 调用腾讯坐标转换 WebService API（`/ws/coord/v1/translate`，`type=1` GPS 坐标，需 Key + 域名白名单）。注意腾讯**不提供** GCJ-02→WGS84 接口。
- 权限/配置：`app.json` 需声明 `permission.scope.userLocation.desc` 与 `requiredPrivateInfos`（`getLocation` 等，2022-07-14 后发布的小程序强制）；需在「小程序管理后台」配置《小程序用户隐私保护指引》（2023-10-17 起强制启用，未声明则接口直接禁用）；Key 在腾讯位置服务控制台创建并绑定小程序 AppID。

---

## 1. `<map>` 组件渲染能力与 Key 依赖

### 1.1 原生支持的点/线/面叠加（属性表，均无需 Key）

官方组件文档称：*"map组件提供了地图展示、交互、叠加点线面及文字等功能，同时支持个性化地图样式，可结合地图服务 API 实现更丰富功能。"* —— [微信官方 `<map>` 组件文档](https://developers.weixin.qq.com/miniprogram/dev/component/map.html)

| 属性 | 类型 | 说明（官方原文） | 最低版本 |
|---|---|---|---|
| `markers` | Array.\<marker\> | 标记点 | 1.0.0 |
| `polyline` | Array.\<polyline\> | 路线 | 1.0.0 |
| `circles` | Array.\<circle\> | 圆 | 1.0.0 |
| `polygons` | Array.\<polygon\> | 多边形 | 2.3.0 |
| `include-points` | Array.\<point\> | 缩放视野以包含所有给定的坐标点 | 1.0.0 |
| `show-location` | boolean | 显示带有方向的当前定位点，3.10.0 起需要用户位置授权 | 1.0.0 |

（同上来源，属性表原文：markers"标记点"、polyline"路线"、circles"圆"、polygons"多边形"。）

**marker 结构**（本项目 grounding 点）：`latitude`（纬度，必填）、`longitude`（经度，必填）、`iconPath`（显示的图标，必填）等 —— [微信官方 `<map>` 组件文档 · marker](https://developers.weixin.qq.com/miniprogram/dev/component/map.html)

**circle 结构**（本项目偏移圈）：`latitude`（必填）、`longitude`（必填）、`radius`（半径，必填，number；腾讯地图惯例单位米）、`color`/`fillColor`（描边/填充色，十六进制）等 —— [微信官方 `<map>` 组件文档 · circle](https://developers.weixin.qq.com/miniprogram/dev/component/map.html)

### 1.2 什么需要 Key、什么不需要

- **基础地图底图 + markers/polyline/circles/polygons 叠加：不需要 Key。** 上述属性表中没有任何 Key 相关要求。
- **`subkey` 属性（个性化地图）：需要 Key。** 官方文档：*"为了更好的提供地图服务，请在调用 map 组件之前，先前往腾讯位置服务官网注册一个专属 KEY，在地图开发过程中，可以将这个专属 KEY 通过 subkey 参数传入"*；属性表注明 `subkey` 为 *"地图能力【个性化地图】使用的key，不支持动态修改"*（2.3.0）—— [微信官方 `<map>` 组件文档](https://developers.weixin.qq.com/miniprogram/dev/component/map.html)
- **地图服务 API（地点搜索、关键词输入提示、正/逆地址解析、路线规划）：需要 Key。** 组件文档：*"地图服务API 与map组件基于同一套数据体系，无缝贴合……提供：地点搜索、关键词输入提示、正/逆地址解析（经纬度与地址互转）驾车与步行路线规划等功能"* —— [微信官方 `<map>` 组件文档](https://developers.weixin.qq.com/miniprogram/dev/component/map.html)；在小程序中通过 `wx.request` 调用，且须配置 **request 合法域名**：*"修改【request合法域名】为腾讯地图服务api域名"* —— [腾讯位置服务 · 微信小程序中使用服务API](https://lbs.qq.com/service/webService/webServiceGuide/miniprogram)
- **小程序插件（地图选点、路线规划、城市选择器等）：需要 Key。** 腾讯位置服务插件指南：*"Key 用于识别开发者身份、验证权限……不使用 Key 会导致您无法使用微信小程序插件"* —— [腾讯位置服务 · 微信小程序插件开发指南](https://lbs.qq.com/miniProgram/plugin/pluginGuide/pluginStart)
- **多端应用框架（非普通小程序）**：官方《位置服务使用指南》说明多端应用中 `Map 组件`、`wx.openLocation` 等基于腾讯位置服务实现，需在开发者工具中配置 LBS SDK Key（`qmapAPIKey`）—— [微信官方 · 位置服务使用指南](https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/miniapp/handbook/devtools/lbs.html)（适用范围：多端应用；普通小程序以 `<map>` 组件文档为准）

### 1.3 Key 的创建与绑定位置

腾讯位置服务控制台（lbs.qq.com）流程（官方原文）：*"Key创建成功后：控制台 ->应用管理-> 我的应用 -> 设置（使用该功能的key）-> 勾选「微信小程序」 -> 填写「授权 APP ID」 ->勾选「WebServiceAPI」 ->保存。需要注意的是如果填写了域名白名单，需要把「servicewechat.com」域名添加进域名白名单中，否则小程序下将无法正常使WebServiceAPI服务"* —— [腾讯位置服务 · 微信小程序插件开发指南](https://lbs.qq.com/miniProgram/plugin/pluginGuide/pluginStart)

---

## 2. 坐标系：WGS84（OSM 产出） vs GCJ-02（火星坐标，腾讯/微信使用）

### 2.1 官方确认：`<map>` 与微信定位均为 GCJ-02

微信官方 `<map>` 组件文档 Bug & Tip 原文：*"map 组件使用的经纬度是火星坐标系，调用 wx.getLocation 接口需要指定 type 为 gcj02"* —— [微信官方 `<map>` 组件文档](https://developers.weixin.qq.com/miniprogram/dev/component/map.html)

`wx.getLocation` 文档：`type` 参数默认 `wgs84`，*"wgs84 返回 gps 坐标，gcj02 返回可用于 wx.openLocation 的坐标"*；接口说明亦注明 *"地图相关使用的坐标格式应为 gcj02"* —— [微信官方 · wx.getLocation](https://developers.weixin.qq.com/miniprogram/dev/api/location/wx.getLocation.html)

腾讯位置服务 FAQ 确认全系 API 采用 GCJ-02：*"腾讯位置服务API使用的坐标体系，为国测局规定的GCJ-02坐标系，是国内的标准坐标体系"*；并注明 *"在中国大陆、香港、澳门都是返回腾讯位置服务坐标；在台湾地区，返回的是WGS84坐标"* —— [腾讯位置服务 · 坐标系 FAQ](https://mapapi.qq.com/web/lbs/wechatOfficialAccount/wxArticles/newFaq/latlng_faq.html)

### 2.2 偏移量级（中国大陆）

GCJ-02 坐标（如腾讯/微信地图）相对 WGS84（如 OSM/GPS 原始定位）整体平移，Wikipedia GCJ-02 条目原文：*"the offsets can result in a 100–700 meter error from the actual location if a WGS-84 marker (such as a GPS location) is placed on a GCJ-02 map, or vice versa"*（即：把 WGS84 标记放到 GCJ-02 地图上，或反之，会产生 **100–700 米**的位置误差）—— [Wikipedia · GCJ-02](https://en.wikipedia.org/wiki/GCJ-02)

广州/南沙属中国大陆范围，偏移量落在上述量级（通常数百米），**远大于偏移圈半径（典型数十米）**，因此 WGS84 坐标**不能**直接喂给 `<map>`，否则 grounding 点标记与偏移圈会整体偏离真实落点数百米。

### 2.3 转换途径（wx 无内置转换 API）

`wx` 侧**不存在**独立的 WGS84→GCJ-02 坐标转换接口：`wx.getLocation` 的 `type`（wgs84/gcj02）仅在获取定位时生效（见 2.1），没有把任意输入坐标转换的 API。可行方案：

**方案 A：前端自实现 `wgs2gcj`（推荐）**
GCJ-02 变换是公开算法，社区有成熟实现；Wikipedia GCJ-02 条目注：*"The rough method is reported to give some 1~2 meter accuracy for wgs2gcj"*（粗略法精度约 1–2 米，足够本场景）—— [Wikipedia · GCJ-02](https://en.wikipedia.org/wiki/GCJ-02)。把后端返回的单个 grounding 点即时转换后 `setData` 到 `markers`/`circles` 即可，零网络依赖、无配额消耗。

**方案 B：腾讯坐标转换 WebService API**
官方「坐标转换」接口：*"实现从其它地图供应商坐标系或标准GPS坐标系，批量转换到腾讯地图坐标系"*，请求 `https://apis.map.qq.com/ws/coord/v1/translate`，参数 `type` 可选值含 *"1 GPS坐标"*（即 WGS84 → 腾讯/GCJ-02），需 `key` —— [腾讯位置服务 · 坐标转换 WebService API](https://lbs.qq.com/service/webService/webServiceGuide/webServiceTranslate)。可在后端批量预转换（结合 1.3 的 AppID 绑定），或在小程序端 `wx.request` 调用（需配 request 合法域名，见 1.2）。

**注意（单向性）**：腾讯明确 *"腾讯位置服务不提供任何坐标系转换为GPS坐标的接口"* —— [腾讯位置服务 · 坐标系 FAQ](https://mapapi.qq.com/web/lbs/wechatOfficialAccount/wxArticles/newFaq/latlng_faq.html)。若后续需要「点击地图取点 → 上报 WGS84 给后端」的逆向流程，GCJ-02→WGS84 需自实现（迭代近似），或与后端约定统一改用 GCJ-02。

---

## 3. 权限与配置清单

| 项 | 位置 | 要求（官方原文要点） |
|---|---|---|
| `permission.scope.userLocation` | app.json | *"位置相关权限声明"*，`desc` 必填、*"小程序获取权限时展示的接口用途说明。最长 30 个字符"* —— [微信官方 · 小程序全局配置 app.json](https://developers.weixin.qq.com/miniprogram/dev/reference/configuration/app.html) |
| `requiredPrivateInfos` | app.json | *"自 2022 年 7 月 14 日后发布的小程序，使用以下8个地理位置相关接口时，需要声明该字段，否则将无法正常使用"*；列表含 `getLocation`、`onLocationChange`、`startLocationUpdate`、`chooseLocation`、`choosePoi`、`chooseAddress` 等 —— [微信官方 · 小程序全局配置 app.json](https://developers.weixin.qq.com/miniprogram/dev/reference/configuration/app.html) |
| 《小程序用户隐私保护指引》 | 小程序管理后台（mp.weixin.qq.com） | *"开发者需在「小程序管理后台」配置《小程序用户隐私保护指引》……仅有在指引中声明所处理的用户信息，才可以调用平台提供的对应接口或组件。若未声明，对应接口或组件将直接禁用"*；隐私功能 *"在 2023年10月17日之后，不论 app.json 中是否有配置 __usePrivacyCheck__，隐私相关功能都会启用"* —— [微信官方 · 小程序隐私协议开发指南](https://developers.weixin.qq.com/miniprogram/dev/framework/user-privacy/PrivacyAuthorize.html) |
| 地理位置接口准入 | 平台侧审核 | *"平台于 2022 年 4 月 18 日开始对地理位置相关接口调用实行准入开通……如果小程序在代码中使用了地理位置相关接口，但未申请对应权限或未按照开发文档在 requiredPrivateInfos 中声明，都将无法提交代码审核"* —— [微信官方 · 小程序地理位置接口申请与使用指引](https://developers.weixin.qq.com/doc/oplatform/Third-party_Platforms/2.0/product/apply_privacy_api.html)（页面面向第三方平台，普通小程序的落地形式为后台申请 + `requiredPrivateInfos` + 隐私保护指引） |
| 腾讯位置服务 Key | lbs.qq.com 控制台 | 创建应用/Key，勾选「微信小程序」+ 填写授权 AppID + 勾选 WebServiceAPI（见 1.3）；用作 `map.subkey`（个性化地图）或 WebService API / 插件调用 |
| request 合法域名 | 小程序后台「开发设置-服务器域名」 | 在小程序端直连 WebService API 时，*"修改【request合法域名】为腾讯地图服务api域名"*（`https://apis.map.qq.com`）—— [腾讯位置服务 · 微信小程序中使用服务API](https://lbs.qq.com/service/webService/webServiceGuide/miniprogram) |

补充：`<map>` 组件的 `show-location`（显示带方向的当前定位点）*"3.10.0 起需要用户位置授权"* —— [微信官方 `<map>` 组件文档](https://developers.weixin.qq.com/miniprogram/dev/component/map.html)

---

## 4. 对本项目的具体影响（grounding 点标记 + 偏移圈）

1. **渲染管线**：后端 Grounding 产出 WGS84 落点 → 前端做 WGS84→GCJ-02 转换 → 写入 `markers`（grounding 点）与 `circles`（偏移圈）→ `<map>` 渲染。只转换**圆心**即可；`circle.radius` 为米制半径数值，无需转换（其语义基于 GCJ-02 地图投影）。
2. **不转换的后果**：marker 与偏移圈整体偏移 100–700 米（见 2.2），在真机/线上与真实点位、道路完全错位，失去研判参考价值。
3. **转换实现建议**：方案 A（前端自实现 `wgs2gcj`，~1–2 米精度）为首选，单点即时转换、无网络/配额成本；如后端希望统一治理坐标，可改用方案 B 批量调用腾讯 `translate` API（`type=1`），需在 lbs 控制台把 Key 绑定小程序 AppID 并配置合法域名（见 1.3、2.3）。
4. **坐标系约定**：与后端约定"对外接口一律传 WGS84，前端渲染前转 GCJ-02"最稳妥（与 OSM 数据源一致）；腾讯不支持 GCJ-02→WGS84，避免反向依赖。
5. **权限联动**：本项目如需 `wx.getLocation`（type=gcj02）定位用户当前位置，必须同时满足 app.json `permission` + `requiredPrivateInfos` + 后台《小程序用户隐私保护指引》声明（见第 3 节），缺一不可，否则接口直接 fail。
6. **Key 使用边界**：仅叠加 markers/circles（+polyline）展示后端结果时**不消耗也不要求** Key；只有用到个性化地图、地图服务 API（搜索/逆地址解析）或插件时才需要 Key 配额。

---

## 5. 主要参考来源（一手资料）

- 微信官方 · `<map>` 组件文档：https://developers.weixin.qq.com/miniprogram/dev/component/map.html
- 微信官方 · `wx.getLocation`：https://developers.weixin.qq.com/miniprogram/dev/api/location/wx.getLocation.html
- 微信官方 · 小程序全局配置 app.json（permission / requiredPrivateInfos）：https://developers.weixin.qq.com/miniprogram/dev/reference/configuration/app.html
- 微信官方 · 小程序隐私协议开发指南：https://developers.weixin.qq.com/miniprogram/dev/framework/user-privacy/PrivacyAuthorize.html
- 微信官方 · 小程序地理位置接口申请与使用指引：https://developers.weixin.qq.com/doc/oplatform/Third-party_Platforms/2.0/product/apply_privacy_api.html
- 微信官方 · 位置服务使用指南（多端应用）：https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/miniapp/handbook/devtools/lbs.html
- 腾讯位置服务 · 微信小程序插件开发指南（Key 创建/绑定）：https://lbs.qq.com/miniProgram/plugin/pluginGuide/pluginStart
- 腾讯位置服务 · 微信小程序中使用服务API：https://lbs.qq.com/service/webService/webServiceGuide/miniprogram
- 腾讯位置服务 · 坐标转换 WebService API：https://lbs.qq.com/service/webService/webServiceGuide/webServiceTranslate
- 腾讯位置服务 · 坐标系 FAQ：https://mapapi.qq.com/web/lbs/wechatOfficialAccount/wxArticles/newFaq/latlng_faq.html
- Wikipedia · GCJ-02（偏移量级 100–700 m、wgs2gcj 精度）：https://en.wikipedia.org/wiki/GCJ-02
