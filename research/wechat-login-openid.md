# 微信小程序登录（wx.login / code2Session）与 OpenID 身份日志调研

> 调研日期：2026-08-16
> 目的：为「FastAPI + Vue Web Demo → 原生微信小程序」转换规格确定最简登录方案——只做"身份日志"（记录每条分析由哪个 openid 提交），不做历史/台账、不引入数据库。所有结论均来自微信官方文档（developers.weixin.qq.com）与仓库现有代码。

---

## 1. 登录全流程与安全规则

### 1.1 流程时序

官方登录流程时序（[小程序登录 · 微信开放文档](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html)）：

1. **小程序端调用 `wx.login()`** 获取临时登录凭证 `code`：
   > "调用 wx.login() 获取 **临时登录凭证code** ，并回传到开发者服务器。"
   （[小程序登录 · 登录流程时序](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html)）

2. **小程序把 `code` 回传开发者服务器**（`wx.request` 到自有后端）。

3. **后端调用 `code2Session` 接口**换取用户标识：
   > "调用 auth.code2Session 接口，换取 **用户唯一标识 OpenID**、用户在微信开放平台账号下的唯一标识 UnionID（若当前小程序已绑定到微信开放平台账号）和 **会话密钥 session_key**。"
   （[小程序登录 · 登录流程时序](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html)）

4. **后端生成自定义登录态**下发小程序：
   > "之后开发者服务器可以根据用户标识来生成**自定义登录态**，用于后续业务逻辑中前后端交互时识别用户身份。"
   （[小程序登录 · 登录流程时序](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html)）

`wx.login` 的官方定义与 `code` 属性（[wx.login(Object object)](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/login/wx.login.html)）：

> "调用接口获取登录凭证（code）。通过凭证进而换取用户登录态信息，包括用户在当前小程序的唯一标识（openid）、…及本次登录的会话密钥（session_key）等。"

> `res.code`："用户登录凭证（**有效期五分钟**）。开发者需要在**开发者服务器后台**调用 code2Session，使用 code 换取 openid、unionid、session_key 等信息"

官方示例代码即 `wx.login` 成功回调里 `wx.request` 把 `res.code` 发给后端 `/onLogin`（[wx.login · 示例代码](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/login/wx.login.html)）。

### 1.2 安全规则（逐条引用）

| 规则 | 官方原文 | 来源 |
|---|---|---|
| **session_key 不得下发小程序/对外提供** | "会话密钥 session_key 是对用户数据进行加密签名的密钥。为了应用自身的数据安全，开发者服务器**不应该把会话密钥下发到小程序，也不应该对外提供这个密钥**。" | [小程序登录 · 注意事项](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html) |
| **code 一次性** | "临时登录凭证 **code 只能使用一次**" | [小程序登录 · 注意事项](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html) |
| **code2Session 只能服务端调用** | "接口应在服务器端调用，**不可在前端（小程序、网页、APP等）直接调用**" | [小程序登录凭证校验](https://developers.weixin.qq.com/miniprogram/dev/server/API/user-login/api_code2session.html) |
| **api.weixin.qq.com 无法从小程序直连** | "出于安全考虑，**api.weixin.qq.com 不能被配置为服务器域名，相关 API 也不能在小程序内调用**。开发者应将 AppSecret 保存到后台服务器中…" | [网络 · 服务器域名配置](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html) |
| **AppSecret 属敏感信息** | "敏感信息是指一旦泄露可能会对开发者的业务、合作伙伴和用户带来利益损害的数据，包括但不限于**账号 AppSecret**、特权账号信息、后台加密密钥…" | [安全指引 · 信息泄露](https://developers.weixin.qq.com/miniprogram/dev/framework/security.html) |

**关于 openid 的精确表述**：官方明文禁令针对的是 **session_key**；对 openid，官方流程是把 openid 留在服务端作为身份依据、仅向客户端下发"自定义登录态"（见 1.1 第 4 步）。[安全指引 · 接口鉴权](https://developers.weixin.qq.com/miniprogram/dev/framework/security.html) 还把 openid 列为后台应校验的调用者身份信息之一：

> "后台在收到请求时应当校验调用者的身份信息（如 openid、ip 地址、开发者自定义的登录态信息等）…"

结论：**"openid 不下发前端"是官方流程设计（服务端持有 openid、客户端持自定义登录态），与 session_key 的明文禁令层级不同**，但转换规格应按官方流程落地。

---

## 2. 现有零鉴权 FastAPI 的最小改动：新增 `/login`

### 2.1 现状速览（引用现有代码）

- 配置：`src/config.py` 用 `pydantic-settings` 的 `BaseSettings` 读环境变量与可选 `.env`——`model_config` 声明 `env_file=".env"`、`extra="ignore"`、`case_sensitive=False`（`src/config.py:29-34`）；字段与上划线环境变量一一对应，如 `dashscope_api_key: str = ""` 对应 `DASHSCOPE_API_KEY`（`src/config.py:25,37`）。
- 密钥的另一读法：`src/vlm/client.py:33-36` 直接用 `os.environ.get("DASHSCOPE_API_KEY", "请在这里填写你的阿里云百炼API_KEY")`。
- 路由：`POST /analyze` 与 `POST /analyze/stream`，multipart/form-data 入参（`image_url`/`image`/`lat`/`lon`/`road_name`/`raw_text`），每次生成 `request_id = uuid4().hex`（`src/api/routes.py:110-119,124`）；`request_id` 已在设计上贯穿日志（`src/api/models.py:33-35` 注释："threads the same identity through logs…"）。
- 鉴权现状：**零鉴权**——`create_app` 只挂 CORS 中间件 + 路由（`src/api/app.py:104-111`），无任何用户身份概念。
- HTTP 客户端：`requirements.txt:8` 已有 `httpx>=0.27`，服务端调 `jscode2session` **无需新增依赖**。

### 2.2 appid/secret 读取：仿 `DASHSCOPE_API_KEY` 模式

在 `src/config.py` 的 `Settings` 中新增两个字段（与 `dashscope_api_key: str = ""` 同款写法，`src/config.py:37`），即自动获得 `WECHAT_APPID` / `WECHAT_APPSECRET` 环境变量与 `.env` 支持：

```python
# --- 微信小程序登录（身份日志）------------------------------------- #
wechat_appid: str = ""       # 小程序 appId（mp.weixin.qq.com 后台可见）
wechat_appsecret: str = ""   # 小程序 appSecret（敏感，仅存服务端）
```

要点：
- 沿用字段名 ↔ 大写环境变量 1:1 约定（`src/config.py:25`）、`.env` 加载（`src/config.py:29-34`），与 `DASHSCOPE_API_KEY` 完全同构，`src/vlm/client.py:33-36` 的 `os.environ.get` 读法亦可作为备选。
- `appid`/`appsecret` 是 `jscode2session` 的必填参数（见 2.3 参数表）；AppSecret 属官方点名的敏感信息，**只能存服务端**（[安全指引 · 信息泄露](https://developers.weixin.qq.com/miniprogram/dev/framework/security.html)）。

### 2.3 `/login` 端点与 `jscode2session` 调用

`code2Session` 官方接口定义（[小程序登录凭证校验](https://developers.weixin.qq.com/miniprogram/dev/server/API/user-login/api_code2session.html)）：

> `GET https://api.weixin.qq.com/sns/jscode2session?appid=APPID&secret=SECRET&js_code=JS_CODE&grant_type=GRANT_TYPE`

| 参数 | 必填 | 官方说明 |
|---|---|---|
| `appid` | 是 | 小程序 appId |
| `secret` | 是 | 小程序 appSecret |
| `js_code` | 是 | 登录时获取的 code，可通过 wx.login 获取 |
| `grant_type` | 是 | 授权类型，此处只需填写 `authorization_code` |

返回参数：`openid`（用户唯一标识）、`session_key`（会话密钥）、`unionid`（可选）、`errcode`/`errmsg`（失败时返回）。

最小端点骨架（新增到 `src/api/routes.py`，`httpx` 已有依赖）：

```python
@router.post("/login")
async def login(code: str = Form(...)):
    resp = httpx.get(
        "https://api.weixin.qq.com/sns/jscode2session",
        params={
            "appid": settings.wechat_appid,
            "secret": settings.wechat_appsecret,
            "js_code": code,
            "grant_type": "authorization_code",
        },
        timeout=10.0,
    ).json()
    if resp.get("errcode"):
        raise HTTPException(status_code=_map_err(resp["errcode"]), detail=resp)
    openid = resp["openid"]          # 留在服务端，不下发
    session_key = resp["session_key"]  # 用不到则直接丢弃，绝不返回
    token = issue_token(openid)      # 见 §3 方案 B
    return {"token": token}
```

错误码映射（官方错误码表，[小程序登录凭证校验 · 错误码](https://developers.weixin.qq.com/miniprogram/dev/server/API/user-login/api_code2session.html)）：

| errcode | 官方描述 | 建议映射 |
|---|---|---|
| `-1` | system error（系统繁忙，稍候再试） | 502 |
| `40029` | code 无效（js_code 无效） | 400 |
| `40226` | code blocked（高风险等级用户，小程序登录拦截） | 403 |
| `45011` | api minute-quota reach limit（API 调用太频繁） | 429 |

---

## 3. 「仅身份日志、无 DB」方案选项与权衡

前提：`POST /analyze` 现为 multipart/form-data（`src/api/routes.py:110-119`），在其上叠加"身份"有三种做法。

### 方案 A：openid 直传 + 结构化日志（改动最小）

- 小程序把 openid 放请求里（`/analyze` 的 `Form` 字段或 `X-Openid` 头）；后端直接 `log.info(...)` 记录。
- 优点：约 3 行代码，零状态，零新依赖。
- 缺点：openid 是**稳定且与小程序强绑定的用户标识**，前端可见即意味着可被任意伪造 → 日志身份可被污染/冒认；偏离官方"openid 留服务端、客户端持自定义登录态"的流程设计（§1.2）。仅当"身份日志是 demo 级遥测、不参与鉴权、不做统计口径"时可接受。
- 注意：即便直传 openid，**session_key 仍绝不可传**（§1.2 明文禁令）。

### 方案 B：无状态自签 token（HMAC，推荐 demo）

- `/login` 用服务端密钥对 `openid + 过期时间` 做 HMAC-SHA256 签名（stdlib `hmac`/`hashlib` 即可，无新依赖），返回 token；`/analyze` 收 `Authorization: Bearer <token>`，验签通过后取 openid 记日志。
- 优点：**无 DB、无内存状态、多进程/多 worker 可用**；与官方"自定义登录态"模式一致（§1.1 第 4 步）；token 过期可失效（配合 5 分钟 code 的有效期，token 设数小时即可）。
- 缺点：无撤销能力（过期前可重放）；需新增一个服务端签名密钥 env（如 `LOGIN_SIGNING_SECRET`，同样走 `src/config.py` 的 Settings 模式）；多约 20 行代码。

### 方案 C：内存 token 表（有状态、无 DB）

- `/login` 生成随机 token，存 `{token: (openid, expires_at)}` 于进程内 dict；`/analyze` 查表取 openid。
- 优点：实现最直白，可主动失效。
- 缺点：重启即全部失效；`uvicorn` 多 worker 时各进程表不一致；进程内状态在无 DB 约束下是"隐式状态"，与"无状态后端"目标相悖。

### 对比与建议

| | A：openid 直传 | B：自签 token（推荐） | C：内存表 |
|---|---|---|---|
| 代码量 | ~3 行 | ~20 行 | ~15 行 |
| 状态 | 无 | 无（验签即取 openid） | 进程内 dict |
| 多 worker 兼容 | ✔ | ✔ | ✘ |
| 身份可伪造（日志污染） | ✔ 可 | 需持有签名密钥 | 需拿到 token |
| 符合官方流程 | 偏离 | ✔ | 部分 |
| 撤销能力 | — | 无（靠过期） | ✔ |

**建议**：demo 用**方案 B**——成本低、符合官方登录流程、天然支撑结构化日志；方案 A 仅作"最省事"备选并明确其伪造风险。

### 结构化日志落地（与现有日志衔接）

- 现有代码已用 stdlib `logging`（`src/api/app.py:44,47,58` 的 `log.error/log.exception`），且 `request_id` 已设计为贯穿日志的标识（`src/api/models.py:33-35`）。最小做法是在 `/analyze` 里把 openid 与 request_id 一起写入：
  ```python
  log.info("analysis_submitted", extra={"request_id": request_id, "openid": openid})
  ```
  （`extra=` 为 stdlib `logging` 标准用法；需自定义 Formatter 才会输出这些字段。）
- 若要"结构化"更强，可选 `python-json-logger`/`structlog` 输出 JSON 行（便于 grep/ELK），代价是新增依赖；`requirements.txt:8` 的 `httpx` 已足够支撑 /login，日志层可先用 stdlib 起跑。
- openid 属用户身份信息，落日志前注意脱敏/权限约束（[安全指引 · 信息泄露](https://developers.weixin.qq.com/miniprogram/dev/framework/security.html) 要求敏感信息不可明文入小程序文件；服务端日志虽不受该条约束，但应纳入最小权限访问）。

---

## 4. Demo 是否需要自签 token？

**结论：建议要（方案 B），但"直接传 openid"在纯 demo 下也能跑通**，取舍如下：

- **要 token 的理由**：① 官方流程即"服务端据用户标识生成自定义登录态"（§1.1 第 4 步），token 是官方形态；② `code` 一次性且仅 5 分钟有效（§1.2），不可能每次请求现取现换——必须登录一次、长期复用；③ openid 直传会把稳定用户标识暴露到前端并被伪造，污染身份日志。
- **可不用的理由**：本 API 全程零鉴权（`src/api/app.py:104-111` 无鉴权中间件），身份日志不参与任何授权决策，伪造 openid 只影响日志准确性、无越权后果；省掉 token 即省掉签名密钥与验签代码。
- 折中：demo 若嫌 token 麻烦，可在**方案 A 之上加一道最薄的防呆**——例如 `/login` 成功即表示"能拿出 code 的必然是微信端"，仅用于日志口径时可信度已够；生产化时再升级到方案 B/JWT。

---

## 5. 附注：小程序侧网络约束（影响后端部署形态）

- **服务器域名白名单**：小程序只能与后台配置的域名通信，覆盖 `wx.request`/`wx.uploadFile`/`wx.downloadFile`/`wx.connectSocket`；**域名只支持 https、不能用 IP 或 localhost、必须 ICP 备案**（[网络 · 服务器域名配置](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)）。→ 本地开发可用开发者工具"不校验合法域名"开关，正式环境 FastAPI 需挂在已备案的 HTTPS 域名下。
- **api.weixin.qq.com 不可配置为服务器域名**（§1.2），因此 `jscode2session` **必然由自建后端代理**，这本身就强制了"secret 只在服务端"。
- 小程序请求不受浏览器 CORS 约束（其网络访问由上述域名白名单约束），现有 CORS 中间件（`src/api/app.py:104-110`）对小程序请求不生效，仅保留给 Vue Web demo 使用。

---

## 参考文献（均为 PRIMARY 来源）

1. 小程序登录（流程时序 + 注意事项）：https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html
2. wx.login(Object object) API：https://developers.weixin.qq.com/miniprogram/dev/api/open-api/login/wx.login.html
3. 小程序登录凭证校验（code2Session，服务端接口 + 参数 + 错误码）：https://developers.weixin.qq.com/miniprogram/dev/server/API/user-login/api_code2session.html
4. 网络 · 服务器域名配置（白名单 / https / ICP / api.weixin.qq.com 不可配）：https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html
5. 安全指引（接口鉴权 / 信息泄露 / AppSecret 敏感信息）：https://developers.weixin.qq.com/miniprogram/dev/framework/security.html

现有代码引用（均为本次实际读取的行）：
- `src/config.py:25,29-34,37`（Settings 环境变量映射 / .env / `dashscope_api_key`）
- `src/vlm/client.py:33-36`（`os.environ.get("DASHSCOPE_API_KEY", …)`）
- `src/api/routes.py:110-119,124`（/analyze multipart 入参、`request_id = uuid4().hex`）
- `src/api/models.py:33-35`（request_id 贯穿日志的设计注释）
- `src/api/app.py:44-58,104-111`（stdlib logging、CORS、零鉴权）
- `requirements.txt:8`（`httpx>=0.27` 已有）
