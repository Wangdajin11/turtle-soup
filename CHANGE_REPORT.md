---
AIGC:
    Label: "1"
    ContentProducer: 001191440300708461136T1XGW3
    ProduceID: 9e1a33a1ac5b7b90d6374c8294e78cb0_ad871736d6a911f1a216525400248c00
    ReservedCode1: XYDcZneCLVvrYKNy91cW2rINqRC88lLmxhU58YAvicgeRpJLsGUDxJcCfanUEytRKl/vnkGTnKx2Gs4ucqsDC3pXxTjwu9yGSvUWjkQMWuOl7/4kEB2gcxygs3P7SZbmY5xebWKmAyflJTmhJlkYP7Ngdily/fUIZpR4qeYGumC/BfTidtsOAi24SS4=
    ContentPropagator: 001191440300708461136T1XGW3
    PropagateID: 9e1a33a1ac5b7b90d6374c8294e78cb0_ad871736d6a911f1a216525400248c00
    ReservedCode2: XYDcZneCLVvrYKNy91cW2rINqRC88lLmxhU58YAvicgeRpJLsGUDxJcCfanUEytRKl/vnkGTnKx2Gs4ucqsDC3pXxTjwu9yGSvUWjkQMWuOl7/4kEB2gcxygs3P7SZbmY5xebWKmAyflJTmhJlkYP7Ngdily/fUIZpR4qeYGumC/BfTidtsOAi24SS4=
---

# 海龟汤「游戏化完善 + TapTap 上架准备」变更报告

日期：2026-11-02　|　项目：`D:\MakeMoney\web\海龟汤\soups`

## 一、代码审查结论

- 类型检查 `tsc --noEmit`：通过
- 生产构建 `next build`：通过（全部路由正常生成）
- 题库自检 `node scripts/check-data.js`：通过（修复 1 条坏数据后 0 错误）
- 运行时冒烟测试：`/api/library`、`/`、`/manifest.webmanifest` 均 200

发现并修复 1 个环境级问题：`node_modules/better-sqlite3` 原生模块与宿主内置 Node
（v22.12.0）ABI 不兼容，打开数据库即崩溃。已重装模块，并使用系统 Node
（v24.22.1，`D:\Program_file\nodejs\node.exe`）完成全部构建与运行验证。
**部署服务器时请使用 Node 22+（推荐 24），运行前执行 `npm rebuild better-sqlite3`。**

## 二、游戏化完善

| 模块 | 改动 |
|---|---|
| 游戏页 `app/guess/[id]/page.tsx` | 整体重写：会话恢复、线索渐进解锁、自定义放弃确认弹窗、音效开关、结果页（还原度动画/勋章/用时/本题挑战榜/复制战报/重新挑战）、移动端布局 |
| 开局 `app/api/games/route.ts` | 支持复用进行中会话（防刷新产生僵尸会话），新增 `force_new` 参数支持「重新挑战本题」 |
| 新增 `app/api/games/[id]/route.ts` | 会话恢复接口：历史问答 + 状态，仅归属者可读，谜底不下发 |
| 新增 `lib/sound.ts` | Web Audio 合成音效（提问/成功/失败/揭晓/解锁），无外部资源，可静音 |
| 新增 `lib/repo.ts#findActiveGame` | 查询进行中会话 |
| 首页 `app/page.tsx` | 「怎么玩」四步引导、随机开局按钮、热门谜题增强、SPA 跳转 |
| 样式 `app/globals.css` | 得分弹出动画、移动端聊天宽度适配 |

## 三、TapTap / PWA 准备

| 模块 | 改动 |
|---|---|
| 新增 `TAP_RELEASE_GUIDE.md` | 完整上架指南：开发者认证（个人主体）、公网 HTTPS 部署、创建 H5 即点即玩游戏、素材清单、提审注意、APK 备选方案 |
| 新增 `public/manifest.webmanifest` | PWA 清单（可添加到主屏幕） |
| 新增 `public/icon.svg` | 应用图标（汤碗 + 问号） |
| `app/layout.tsx` | 移动端 viewport / 主题色 / PWA metadata / 安全区适配 |
| `README.md` | 功能特性、API 表、目录结构同步更新 |

## 四、数据修复

- `soups.db`：《消失的硬币》汤面仅 19 字（自检错误），已扩写汤面与谜底，自检恢复 0 错误。

## 五、TapTap 上架要点（摘要）

1. H5 网页游戏走「即点即玩」上链接发布，**无需打包 APK**
2. 需要开发者认证：个人主体，认证姓名与身份证一致，厂商名先搜重名
3. 必须有公网 HTTPS 域名 + 常驻进程部署（**不能用 Vercel**，better-sqlite3 原生模块）
4. 上传宣传图 / 截图 / 视频后提审；版本号要大于线上
5. 游戏内注明「部分谜题由 AI 生成」，首页可加简短隐私说明（仅匿名 Cookie）

## 六、遗留建议（非阻塞）

- 42 条「汤面/谜底偏短」警告：多为 AI 生成题，不影响运行，可在后台逐步补全
- 用户投稿内容审核目前为人工处理，建议后续加举报/下架机制
- 若日后要 APK 形态：Capacitor 包装需把后端 API 拆成远程服务（详见指南第五节）
*（内容由AI生成，仅供参考）*

---

## 七、2026-11-09 三项回归加固

依据「P1 锁死 / P2 限流 / P3 DM 归一化」测试方案逐项核对当前代码并补齐缺口。

### 核对结论

| 项 | 方案期望 | 核对前状态 | 本轮处理 |
|---|---|---|---|
| P1 锁死 | 放弃 → 重挑后新局可提问、可提交、可放弃，顶部提示「不计入成绩，可正常游玩」 | 前端已有不锁死逻辑与重挑按钮；但 `submit` 对 `hasGivenUp` 直接返回 409，且重挑后提示被清空、原提示被当成红色错误条 | 提交改为「照常评分但跳过计分」；提示独立为中性常驻条，重挑后仍显示 |
| P2 换 cookie 绕过 | 同一 IP 伪造多个 `hsid` 连打 41 次 `/api/chat`，第 41 次返回 429 | `chat` / `submit` / `giveup` 限流键含 `sid`，换 cookie 即重置计数 | 三处统一改为纯 IP 计数 |
| P2 桶清理 | 伪造大量 key 时内存不增长、旧桶逐出 | 已有 `sweep` 与上限逐出，但每次请求都 O(n) 全量遍历，5000 桶时退化 | 清理加 1s 节流、新桶插入后即时逐出，新增 `rateLimitStats()` 便于观测 |
| P3 归一化 | 「他死得不完全对吧？」输出「是也不是。」，常规「是。/不是。」不受影响 | 归一化只看模型输出，部分性问法易被简化为「不是。」 | 抽出纯函数 `normalizeDMAnswer(raw, question)`，加保守兜底并强化 DM prompt |

### 具体改动

- `app/api/submit/route.ts`：`hasGivenUp` 不再 409；新增 `counted` 标志，为 false 时不写 `scores`/`medals`、不发勋章，但照常返回评分与谜底并结束本局。
- `app/guess/[id]/page.tsx`：把「不计分」从 `error` 拆为独立 `notice`（靛蓝中性条）；统一在开局与重挑后读取 `/api/games/[id]` 的 `given_up` 决定提示，不再依赖「是否有历史消息」。
- `app/api/chat/route.ts`：限流键改纯 IP；上游 AI 返回 429（RPM 限制）时给出准确文案，两种情况均不写消息、不消耗提问次数。
- `lib/rate-limit.ts`：节流清理 + 上限即时逐出 + 状态导出；注释明确「计数键不得包含可伪造的 sid」。
- `lib/ai.ts`：新增导出纯函数 `normalizeDMAnswer`，供免费单测覆盖。
- 新增 `scripts/regression-giveup.js`、`scripts/regression-rate-limit.js`；`package.json` 增加 `test:regression`；`README.md` 补测试章节。

### 验证结果

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `tsc --noEmit` | 通过（退出码 0） |
| 纯函数单测 | `npm run test:units` | 15 项全部通过 |
| 题库自检 | `npm run data:check` | 通过，仅 42 条「汤面/谜底偏短」警告 |
| P1 端到端 | `node scripts/regression-giveup.js` | 12 项断言全通过，0 警告；新局 chat 200 返回「不是。」，提交返回 `counted=false` |
| P2 端到端 | `node scripts/regression-rate-limit.js` | 前 40 次未限流，第 41 次 429，通过 |
| P3 真实 DM | 线上单题提问 | 「他死得不完全对吧？」→「是也不是。」；常规问法在 P1 脚本中已验证为「不是。」 |

### 已知约束

- **AI 上游配额**：Agnes 返回 `429 请登录 platform 进行实名认证以获取更高 rpm`，实测 P3 后两条请求转为 502。属外部额度限制，非代码缺陷；服务端在此时不消耗提问次数。
- **纯 IP 限流的 trade-off**：同一 NAT／出口 IP 下的多个真实玩家共享 40 次/分钟配额。若部署在共享网络出口，需调高阈值或改用 Redis + 更细粒度标识。
- **启动环境**：宿主注入的 `NODE_OPTIONS=--require node-language-shim.cjs` 会让 `next dev` 清理 `.next` 时触发 safe-delete 超时而退出。本地启动需先 `rm -rf .next`，并以 `NODE_OPTIONS= ./node_modules/.bin/next dev -p 3001` 启动。部署到自有服务器不受此影响。

---

## 八、2026-11-09（第二次）：提问无回应根治 + 代码上下文审查 + AI 服务商可插拔

### 问题定位

用户反馈「男子杀人了吗？」「有人死了吗？」「尸体」等提问有时毫无回应。实测复现：第一条返回 200「不是。」，随后 4 条全部 502；服务端日志为 Agnes 上游 `429 请登录 platform 进行实名认证以获取更高 rpm`。**与敏感词无关**，是免费额度 RPM 限制 + 旧实现「上游失败即裸 502、错误只放在页面顶部小条」共同造成的体验断裂。

### 回应保障（三级瀑布）

- 新增 `lib/dm-local.ts`：纯函数本地判定器，基于谜底概念组（自杀 / 他杀 / 意外 / 鬼魂 / 报警 / 多人 / 凶器 / 死亡）与实词比对输出三值答案；只有谜底明确命中才给高置信「是。」，无法判断一律保守「是也不是。」并标注置信度，绝不瞎猜。
- 新增 `interpretQuestion` / `normalizeQuestion`：开放式问句（「谜底是什么」）给改问引导且**不计次**；「尸体」这类关键词自动补全成「这件事和「尸体」有关吗？」。
- `lib/db.ts` / `lib/repo.ts`：新增 `dm_cache` 表，按「谜题 + 解读后问句」跨局缓存 AI 判定，降低免费额度消耗；只缓存 AI 正式答案，不固化低置信度本地结论。
- `app/api/chat/route.ts`：缓存 → AI → 本地代答三级瀑布；上游故障不再 502，返回 200 并带 `degraded` / `note` / `reason` / `interpreted` / `source`。**所有 200 分支统一落库 + 计次**，前端进度与刷新历史一致。
- `lib/ai.ts`：引导语不再被归一化误判为「是也不是。」；拒答 / 空输出 / 夹带解释一律视为无效输出并触发降级；DM 热路径独立短超时（15s）且关闭 SDK 自动重试；systemPrompt 明确「杀 / 死 / 尸体」是正常是非提问，严禁拒答。
- `app/guess/[id]/page.tsx`：失败 / 引导 / 降级说明在聊天区以独立系统气泡呈现（DM 气泡仍严格只有三种答案）；30s 前端超时保护；失败回滚用户气泡并恢复输入框；新增「重试上一次提问」；`inFlightRef` 同步锁防连击重复计次。
- `app/globals.css`：新增 `.chat-system` 中性提示样式。

### 代码上下文审查结论

- 修：开放式问句前端保留气泡但服务端不落库 → 刷新后消失，改为前端一并回滚。
- 修：缓存键改用「解读后问句」，让「尸体」与其完整问法共享判定。
- 修：缓存写入推迟到消息落库之后，避免 DB 写失败时留下孤儿缓存。
- 修：React `loading` 异步导致快速连击可重复计次，加同步锁。
- 确认无冲突：`smoke-test.js` 的「同一局放弃后提交 409」断言仍成立（`status=given_up` 直接挡下），与「重挑新局可提交但 `counted=false`」是两个不同状态，注释已澄清。

### AI 服务商可插拔

- 新增 `lib/ai-providers.json`（预设单一数据源）、`lib/ai-provider.ts`（配置解析 + 主/备端点）、`scripts/check-ai-provider.js`（对比表 + 延迟 / JSON 兼容性 / 敏感词拒答体检）、重写 `.env.example`。
- `lib/ai.ts` 所有调用统一走 `chatWithFallback`：按主→备顺序尝试、按端点独立冷却、`response_format=json_object` 只在端点声明支持时下发（不支持时由 `parseJsonObject` 容错）。
- 选型结论：**国内免费且更快推荐 `zhipu`（GLM-4-Flash 永久免费、约 0.7s、国内直连、OpenAI 兼容）**；**完全零费用 / 无内容审核用本地 `ollama`**；`groq` 最快但大陆直连不可用；当前 `agnes` 免费 RPM 过低是 429 根源。切换只需改 `.env.local` 两行，业务代码零改动。免费额度以各平台官方最新说明为准。

### 新增/更新的验证

- `npm run test:units`：21 项（新增本地判定器、问句解读、无效输出识别等 6 项）。
- `npm run test:regression`：新增 `regression-chat-answer.js`，断言三个实际问题在 AI 上游 429 时仍返回 200 且为合法三值回应。
- `npm run ai:check`：默认零请求列出全部预设；`--test <id>` 实测连通性、延迟与敏感词兼容性。

### 本轮实测结果

| 检查 | 结果 |
|---|---|
| `tsc --noEmit` | 通过（退出码 0） |
| `npm run test:units` | 21 项全部通过 |
| `npm run test:regression` | P1 12 项、P2 3 项、P3 全部断言通过，退出码 0 |
| P3 三个用户实际问题 | 「男子杀人了吗？」→`不是。`、`有人死了吗？`→`是。`、`尸体`→`是。`（补全为「这件事和「尸体」有关吗？」），**全部 http=200**，来源为 `local` / `cache` |
| `npm run test:smoke` | 10 项通过；`npm run data:check` 通过（仅 4 条内容偏短警告） |
| 页面状态 | `/`、`/library`、`/create`、`/guess/[id]` 均 200 |
| `node scripts/check-ai-provider.js --test agnes` | 常规 / 敏感词 / JSON 模式连续 3 次 `http=429`（95-223ms 快速失败）。**确认为免费 RPM 配额耗尽，与「杀 / 死 / 尸体」内容审核无关**；此时站点由本地判定器代答，提问仍全部 200 |

补充审查发现：本地已不存在 `/preview` 路由与 `preview.html`（早前重构时移除），导航中也没有指向它的链接，因此该路径返回 404 属预期，**不是悬空链接**。如需恢复可分享预览子页面，需另起任务重建。

> 免费额度、速率与模型名以各平台官方最新说明为准；本轮检索时间为 2026-11-09。

---

## 九、上线路径调研与并发加固（2026-11-09 第三轮）

用户提出最终目标是在 GitHub / TapTap 上线，并担心「调用 API 不保险、高并发卡顿」。本轮以实测数据 + 平台官方规则给出路线，完整文档见根目录 `../DEPLOY_ROADMAP.md`。

### 实测结论（`npm run bench`）

| 场景 | `next dev` | `next start`（生产） |
|---|---|---|
| 首页 | 1.28 s | 0.30 s |
| `/api/library` 100 并发 P50 | 702 ms | 201 ms |
| `/api/chat` 40 并发 P50 / P95 | 1364 / 1382 ms | 383 / 471 ms |
| 40 次提问中 AI 成功次数 | 0（27 本地代答 + 13 缓存） | 1（26 本地代答 + 13 缓存） |

纯本地判定 20000 次仅 33 ms（约 1.65 µs/次）→ **瓶颈在 I/O 与 AI 上游，不在算法**。
`NODE_OPTIONS= npm run build` 实测通过（45 s，13 路由，6 静态页 / 11 动态路由），**此前的 SIGSEGV 是部署沙箱问题，不是代码问题**；服务已切到生产模式。

### 平台规则核对（2026-11-09）

- **GitHub Pages 只能静态**，不支持 Node / API Routes / SSR；本项目有 11 个动态路由，当前形态无法直接上 Pages。GitHub 的正确角色是代码仓库 + Actions CI + 静态演示页。
- **TapTap 支持 H5/WEB 网页游戏「链接与版本快速发布」，个人开发者可发布**，无需 APK / Unity / 60 MB WebGL 包。
- **最大非技术风险是内容规范**：禁止尸体、残肢、骷髅、暴力恐怖核心题材与封建迷信。题库 36 题中 28 题含相关字、共 343 处命中 → 提审前必须做分级清洗、克制改写、UGC 收紧（先审后发）。
- 其它门槛：小游戏前置备案（约 20 工作日，需软著/内容说明/身份核验）、实名防沉迷（纯小游戏平台默认开启）、版号（无版号只能测试/试玩且禁内购）、AI 合规（大模型登记 + 算法备案 + AI 生成内容显式/隐式标识，《标识办法》2025-09-01 施行）。
- **核心架构建议**：把 AI 从运行时热路径移到离线生产线（每题预生成问答表 JSON + 本地规则兜底），运行时 0 次 AI 调用 → 可整体静态导出，GitHub Pages 与 TapTap H5 都能直接上，同时消除 429、费用、备案与并发问题。代价是自由提问开放性下降。

### 本轮代码改动

- 新增 `scripts/bench-concurrency.js`（并发体检，输出 P50/P95/P99、HTTP 分布、回答来源、降级比例）+ `npm run bench`。
- `lib/session.ts`：`getClientIp` 支持 `TRUST_PROXY_HOPS`（可信反代取 XFF 末尾真实 IP），注释明确应用层 IP 不可信。
- `app/api/chat/route.ts`：新增**全局总闸** `chat:global`（固定 key，`AI_GLOBAL_RPM` 默认 600/分钟）。原实现直接信任 XFF 第一个值，客户端可任意伪造 IP 绕过 per-IP 限流，公网部署会直接刷爆 AI 配额。
- `.env.example` / `README.md` 补公网部署配置与上线文档索引。

### 验证

`tsc --noEmit` 退出码 0；`test:units` 21 项全通过；`npm run test:regression` 三组全通过（12 项断言 0 失败）。生产服务 `/` 与 `/guess/[id]` 均 200。

