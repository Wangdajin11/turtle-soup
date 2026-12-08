---
AIGC:
    Label: "1"
    ContentProducer: 001191440300708461136T1XGW3
    ProduceID: 9e1a33a1ac5b7b90d6374c8294e78cb0_a947ccc9d6a911f1a216525400248c00
    ReservedCode1: VxpIqn3+FvZyTNi0IbV6dogz6fUTEZrpEHE+3iZQQmkgZLVl9lBuFCMPBCkpACoBbvF8hpivnOzzHKCeFIM/oRPw/ko6LqAb3tGxWe28lI6w+wpHasR93Fs5RJRUXHLmK1VdOz834ZijVeEcG5ZBP4YVB1w1O1vc/t/3K9FxltJcCDyEwfAOcjfWn08=
    ContentPropagator: 001191440300708461136T1XGW3
    PropagateID: 9e1a33a1ac5b7b90d6374c8294e78cb0_a947ccc9d6a911f1a216525400248c00
    ReservedCode2: VxpIqn3+FvZyTNi0IbV6dogz6fUTEZrpEHE+3iZQQmkgZLVl9lBuFCMPBCkpACoBbvF8hpivnOzzHKCeFIM/oRPw/ko6LqAb3tGxWe28lI6w+wpHasR93Fs5RJRUXHLmK1VdOz834ZijVeEcG5ZBP4YVB1w1O1vc/t/3K9FxltJcCDyEwfAOcjfWn08=
---

# 海龟汤 - AI 推理游戏

AI 驱动的情境推理游戏平台：AI 出题、AI 当 DM、AI 评分。

## 功能特性

- **AI 生成谜题**：一次产出「汤面 + 谜底 + 专属提示」，并用审核模型校验逻辑自洽（最多重试 3 次）
- **AI 扮演 DM**：严格只回答「是 / 不是 / 是也不是」，谜底只在服务端参与判断，不下发前端
- **回应保障**：问句解读 → 问答缓存 → AI 主持 → 本地规则代答三级瀑布，AI 上游 429 / 超时 / 拒答时玩家仍能得到明确回应，不会「问了没反应」
- **按得分点评分**：命中哪些关键事实 × 权重算分，AI 不可用时本地按点比对，结果页展示逐条命中明细
- **线索渐进解锁**：每提问 2 次解锁 1 条新线索；线索由服务端按进度下发，未解锁的不会出现在响应里
- **会话恢复**：刷新页面不丢进度；已提交 / 已放弃的对局会恢复结果页、谜底与排行榜，不会重开一局
- **本题挑战榜**：提交答案后展示该题近期成绩排行，强化竞技感
- **游戏音效**：Web Audio 合成音效（提问 / 成功 / 失败 / 揭晓），无外部资源，可一键静音
- **PWA 就绪**：可添加到主屏幕，手机端全屏体验
- **勋章与成绩**：按匿名会话记录，一局一评，同一题只记一次成绩，放弃看答案的题目不计分
- **用户投稿 + 审核**：投稿先过关键词初筛，高风险内容转人工复核；题目页可举报，累计达阈值自动下架
- **题库检索**：服务端搜索 + 分页 + 随机抽题，只返回摘要，不含谜底
- **隐私与内容说明**：`/privacy` 说明匿名 Cookie、AI 生成标识、年龄提示与举报途径

## TapTap 发布

项目支持以 **H5 网页游戏（即点即玩）** 形式上架 TapTap，无需打包 APK。
完整流程（开发者认证、公网部署、素材、提审、APK 备选方案）见 [TAP_RELEASE_GUIDE.md](./TAP_RELEASE_GUIDE.md)。

## 技术栈

- **前端/后端**：Next.js 15（App Router）+ React 19 + Tailwind CSS
- **数据库**：SQLite（better-sqlite3，同步 API，WAL 模式）
- **AI**：OpenAI 兼容接口，服务商可插拔（预设见 `lib/ai-providers.json`），支持主/备自动切换
- **会话**：匿名 httpOnly Cookie（无需注册）

## 环境配置

复制 `.env.example` 为 `.env.local`：

```bash
cp .env.example .env.local
```

```ini
# 方式 A：内置预设（推荐）——换服务商只改 AI_PROVIDER 与 Key
AI_PROVIDER=agnes
OPENAI_API_KEY=your_api_key_here

# 方式 B：完全自定义（注释掉 AI_PROVIDER 后生效）
# OPENAI_BASE_URL=https://api.agnes-ai.cn/v1
# AI_MODEL=agnes-2.5-flash

# 可选：主端点 429 时自动切换的备用端点（不同厂商 Key 不通用）
# AI_FALLBACK_PROVIDER=ollama
# AI_FALLBACK_API_KEY=ollama
# 可选：显式指定数据库位置（推荐部署时设置绝对路径）
# DB_PATH=/var/lib/turtle-soup/soups.db
```

> `.env.local` 已被 `.gitignore` 忽略。**不要把真实 Key 写进任何 Markdown 文档。**

## AI 服务商选择（免费 / 速度 / 可达性）

预设数据统一放在 `lib/ai-providers.json`，运行时由 `lib/ai-provider.ts` 解析，测速脚本与文档共用同一份，不会漂移。

| 预设 | 免费额度 | 国内直连 | 速度 | 适合场景 |
|---|---|---|---|---|
| `zhipu` **推荐** | GLM-4-Flash 永久免费，约 30 并发 | 是 | 约 0.7s | 长期免费、中文推理，替代当前 Agnes 的首选 |
| `ollama` | 完全免费、无 RPM 限制 | 本机 | 取决于 CPU/GPU | 零费用、无内容审核、离线；需装 Ollama + 约 4-5GB 模型 |
| `siliconflow` | 9B 以下模型免费，约 1000 RPM | 是 | 小模型较快 | 高频调用，需注册 |
| `modelscope` | 约 2000 次/天 | 是 | 视排队 | 备用额度 |
| `groq` | 约 30 RPM / 14400 次每天 | 否（需代理） | 亚秒级，最快 | 仅海外部署；中文推理弱 |
| `agnes`（当前） | 免费匿名 RPM 很低，需实名提额 | 是 | 1-3s | 现有配置，是本项目 429 的来源 |

切换到智谱只需两步（其余代码零改动）：

```bash
# 1. 在 https://open.bigmodel.cn 注册并创建 API Key
# 2. 修改 .env.local
AI_PROVIDER=zhipu
OPENAI_API_KEY=<智谱的 Key>
```

体检与实测（默认只打印对比表，**零请求零费用**）：

```bash
node scripts/check-ai-provider.js                 # 列出全部预设
node scripts/check-ai-provider.js --test zhipu    # 实测延迟 / JSON 兼容性 / 敏感词是否拒答
```

`--test` 会额外验证「男子杀人了吗？」「现场有尸体吗？」这类海龟汤正常问句是否被服务商内容审核拒答——这正是本项目的关键兼容点。备用端点通过 `AI_FALLBACK_PROVIDER` + `AI_FALLBACK_API_KEY` 配置，主端点失败时自动尝试，仍失败才由本地规则代答。

> 免费额度、速率与模型名以各平台官方最新说明为准；预设里的数值来自 2026-11 的公开资料，仅作选型参考。

## 安装与运行

```bash
npm install          # 安装依赖（better-sqlite3 会本地编译，需要 python3 + C++ 工具链）
npm run dev          # 开发：http://localhost:3001
npm run typecheck    # 类型检查
npm run test:units   # 纯函数单测（免费，不依赖 DB / 网络）
npm run data:check   # 题库自检（草稿痕迹 / 占位 id / 缺得分点都会让它退出码非 0）
npm run db:cleanup   # 清理僵尸对局与过期缓存（建议 cron 每日执行，支持 --dry-run）
node scripts/check-ai-provider.js   # 列出可选 AI 服务商（零请求）
npm run bench        # 并发容量体检（默认 40 并发，输出 P50/P95 与回答来源）
npm run build        # 生产构建（已实测通过，约 45s）
npm start            # 生产启动；对外提供服务请务必用这个，不要用 next dev
```

> **公网部署必读**：`x-forwarded-for` 可被任意伪造，应用层「按 IP 限流」不能当唯一防线。`/api/chat` 已加固定 key 的全局总闸（`AI_GLOBAL_RPM`，默认 600/分钟），部署在可信反代后请设置 `TRUST_PROXY_HOPS=1`，并在网关层按真实连接 IP 再限一次流。多实例部署时该总闸是「每实例」计数，需换成 Redis 或边缘限流。
>
> 上线路径、平台规则与合规清单见根目录 `../DEPLOY_ROADMAP.md`。

**回归测试**（需先启动服务，另开终端执行）：

```bash
npm run test:regression   # P1 放弃→重挑 + P2 限流 + P3 提问必有回应
# 也可单独运行
node scripts/regression-giveup.js
node scripts/regression-rate-limit.js
node scripts/regression-chat-answer.js
```

- `regression-giveup.js`：开局 → 放弃公布答案 → `force_new` 重挑 → 验证新局可提问 / 可提交 / 可放弃，且提交返回 `counted=false`。
- `regression-rate-limit.js`：同一 IP 伪造 41 个不同 `hsid` 连打 `/api/chat`，断言第 41 次返回 429。使用无效 `game_id`，请求在查库阶段被挡下，**不调用 AI，完全免费**。
- `regression-chat-answer.js`：针对「男子杀人了吗？」「有人死了吗？」「尸体」等实际问法，断言每个都返回 200 且是合法三值回应；同时验证关键词补全、开放式问句不计次、服务端历史与计数一致。**AI 上游不可用时由本地判定器代答，仍然通过**。
- 桶数量上限（伪造大量 IP 不撑爆内存）由 `npm run test:units` 中的对应用例覆盖。

首次启动时若数据库为空，会自动从 `lib/seed-soups.json` 灌入题库，无需手动初始化。

**改代码 / 发版请先读 [`docs/VERSIONING.md`](docs/VERSIONING.md)**：版本号规则、分支模型、提交信息格式、
发布前必过的四道闸（`typecheck` → `test:units` → `data:check` → `build`）、题库改动流程与数据库迁移三条硬规则都在那里。
每次改动记入 [`CHANGELOG.md`](CHANGELOG.md)。CI 见 `.github/workflows/ci.yml`。

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/library?q=&limit=&offset=` | 题库列表（摘要，**无谜底**，只含已过审题目） |
| GET | `/api/library?random=1` | 随机抽一题，返回 `{ id }` |
| POST | `/api/library` | 发布谜题（限流 5 次 / 10 分钟 / IP，先过内容初筛） |
| GET | `/api/soups/[id]` | 单题公开信息（汤面 + 线索数量，**无谜底、无线索正文**） |
| POST | `/api/soups/[id]/report` | 举报题目，累计 3 次自动下架待复核 |
| POST | `/api/games` | 创建/复用进行中的会话 `{ soup_id, force_new? }` |
| GET | `/api/games/[id]` | 会话详情：历史问答 + 已解锁线索 + 状态 + 成绩明细 |
| GET | `/api/games/latest?soup_id=` | 该题最近一局（任何状态），用于刷新后恢复结果页 |
| POST | `/api/chat` | 向 DM 提问 `{ game_id, user_question }`，返回新增的已解锁线索 |
| POST | `/api/submit` | 提交答案评分 `{ game_id, user_answer }` |
| POST | `/api/giveup` | 放弃并公布答案 `{ game_id }`（该题此后不计分） |
| POST | `/api/key-points` | 投稿前的 AI 分析（只分析不落库，失败回退本地启发式） |
| POST | `/api/generate` | AI 出题（限流 3 次 / 10 分钟 / IP） |
| GET | `/api/scores?soup_id=` | 单题成绩榜 |

### 安全约定

- 谜底 `answer_key` 只在 `submit` / `giveup` 的响应里出现；`/api/games/[id]` 只在**本局已结束**时下发。
- 线索按提问进度逐条下发，未解锁的线索不会出现在任何响应里。
- DM 的题目与谜底**由服务端按 `game_id` 查库获得**，不接受客户端传入的题目内容。
- 提问次数（默认 20）在服务端原子校验，绕过前端也无法超额提问。
- 所有 SQL 使用参数绑定；所有外部输入做长度与类型清洗。
- 所有 AI 接口按 IP / 会话限流；题库与游戏页只展示 `status='approved'` 的题目。

## 部署

### 为什么不能用 Vercel

本项目使用 better-sqlite3（原生模块）+ 本地文件写入，Serverless 环境是只读文件系统且实例无常驻内存，**部署到 Vercel 会直接失败**。请用常驻进程的 VPS 或容器。

### VPS + pm2

```bash
# 服务器需先装 Node 22 与编译工具链
sudo apt install -y python3 make g++
npm ci
npm run build
DB_PATH=/var/lib/turtle-soup/soups.db npm start
```

用 pm2 守护：

```bash
pm2 start "npm start" --name turtle-soup
pm2 save
```

### Docker

```dockerfile
FROM node:22-bookworm AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
ENV DB_PATH=/data/soups.db
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/lib/seed-soups.json ./lib/seed-soups.json
VOLUME /data
EXPOSE 3000
CMD ["npm", "start"]
```

```bash
docker build -t turtle-soup .
docker run -d -p 3000:3000 -v turtlesoup:/data --env-file .env.local turtle-soup
```

> 注意挂载 `/data` 卷，否则容器重建后题库丢失。

## 承载能力

- 静态页面可承接较高并发；瓶颈在 AI 接口的速率与费用
- SQLite 单写者模型适合中小流量；需要多实例时请迁移到 PostgreSQL 并把限流换成 Redis
- 单机单进程即可支撑百级同时在线

## 目录结构

```
soups/
├── app/
│   ├── api/
│   │   ├── library/       # 题库列表 / 投稿
│   │   ├── soups/[id]/    # 单题公开信息
│   │   ├── games/         # 开局（复用/强制新局）
│   │   ├── games/[id]/    # 会话恢复
│   │   ├── chat/          # DM 对答
│   │   ├── submit/        # 提交评分
│   │   ├── giveup/        # 放弃公布答案
│   │   ├── generate/      # AI 出题
│   │   └── scores/        # 成绩榜
│   ├── guess/[id]/        # 游戏页
│   ├── library/           # 题库页
│   ├── create/            # 投稿页
│   ├── components/        # 宠物组件等
│   └── layout.tsx / page.tsx / globals.css
├── lib/
│   ├── db.ts              # 连接单例 + 建表 + 种子
│   ├── repo.ts            # 参数化数据访问（公开视图 / 含谜底视图分离）
│   ├── ai.ts              # 出题、校验、DM、评分
│   ├── http.ts            # 入参清洗与错误响应
│   ├── rate-limit.ts      # 进程内限流
│   └── session.ts         # 匿名会话 Cookie
├── scripts/
│   ├── check-data.js      # 题库自检
│   ├── soup-workflow.js   # 批量出题 / 补提示
│   ├── export-seed.js     # 导出种子
│   └── legacy/            # 历史一次性脚本（已归档，不再维护）
└── soups.db               # SQLite 数据文件（DB_PATH 可覆盖）
```
*（内容由AI生成，仅供参考）*
