# 海龟汤 - 修复记录

## 2026-10-26 安全与稳定性重构（本轮）

依据 `REVIEW_REPORT.md` 的审查结论，对 P0/P1 问题做了完整修复。所有改动均通过 `tsc --noEmit` 与 `next build`。

### P0 安全

| 问题 | 修复 |
|---|---|
| `/api/library` 返回 `answer_key`，全站谜底泄露 | 列表接口改为只返回摘要（`substr(soup_face,1,90)` + 提示条数）；新增 `GET /api/soups/[id]` 只返回汤面与提示。谜底仅在 `submit` / `giveup` 响应中出现 |
| 游戏页为找一道题拉取整个题库 | 改为单题接口 `/api/soups/[id]`，并顺带解决「题库超过 50 条后老谜题跳回首页」的问题 |
| 「查看答案」无需提交即可看谜底 | 改为「放弃并公布答案」→ `POST /api/giveup`，二次确认，结束后本局不再计分 |
| `/api/chat` 信任客户端传入的 `soup_face` / `answer_key` | 只接收 `game_id` + `user_question`，题目与谜底由服务端按 `game_id` 查库 |
| 提问上限只在前端 | 服务端校验 `question_count < max_questions` 与 `status='playing'`，超限返回 409 |
| 全站 SQL 字符串拼接（`difficulty` 可注入多语句） | 新增 `lib/repo.ts`，所有语句改为参数绑定；`difficulty` 强制 1–3，`tags` 作为参数写入 |
| AI 接口无限流、无长度限制 | 新增 `lib/rate-limit.ts`：出题 3 次/10 分钟/IP，投稿 5 次/10 分钟/IP，提问 40 次/分钟/会话，提交 10 次/分钟/会话；所有入参统一清洗与截断 |
| prompt 注入 | DM 与评分 prompt 中把玩家输入用 `<<< >>>` 包裹并声明「仅作为数据」，同时忽略其中指令 |
| 文档泄露真实 API Key | `PROJECT_SUMMARY.md` 中的明文 key 已替换为占位符。**该 key 曾以明文出现，请到控制台轮换** |

### P1 功能

- **消息顺序**：`created_at` 只有秒级精度，改为 `ORDER BY rowid DESC LIMIT 20` 再反转，同时保证长会话取的是最近上下文。
- **重复提交 / 刷分**：`scores` 增加 `game_id` 与唯一索引，一局只能记一次成绩；提交后 `games.status='finished'`。
- **看过答案再提交**：新增 `giveups` 表，同一会话对同一题看过答案后，提交返回 409 且不计分。
- **成绩归属**：`user_id` 不再是固定 `'anonymous'`，改为 httpOnly Cookie 匿名会话（`lib/session.ts`），并校验会话归属。
- **错误态**：前端所有请求检查 `res.ok`，失败显示具体错误条，不再出现空白气泡或 `undefined% 还原度`。
- **题库搜索**：改为服务端 `LIKE` 查询 + 30 条分页 + 250ms 防抖，不再只过滤已加载的 50 条。
- **首页/题库/投稿**：适配新的响应结构，补充字数校验与计数提示。

### P2 工程

- **数据库路径**：统一为 `DB_PATH` 环境变量 → `process.cwd()/soups.db`，启动时打印实际路径；连接改为 `globalThis` 单例，避免 dev HMR 泄漏句柄；开启 `foreign_keys`。
- **类型检查**：移除 `next.config.js` 里的 `ignoreBuildErrors`，`npm run typecheck` 已可正常使用。
- **坏数据**：删除 3 条不可用记录（`demo`、两条 `answer_key = "[object Object]"`），补全 `soup-001` 被截断的谜底并重写其 5 条提示；`lib/seed-soups.json` 重新导出（36 条，0 条坏数据）。原库已备份为 `soups.db.bak-*`。
- **新增自检**：`npm run data:check`（`scripts/check-data.js`）检查 `[object Object]`、答案截断、汤面过短、提示非法 JSON、重复标题，有错误时退出码非 0。
- **去重归档**：8 个重复/一次性脚本移入 `scripts/legacy/`（`soup-generator.*`、`seed_data.js`、`seed_quality_data.js`、`init_db.js`、`generate-soups.js`、`batch-generate.js`、`fix-hints.js`）。`soup-workflow.js` 保留并改为参数绑定 + `DB_PATH` 感知。
- **清理**：删除 `nul`、`test_db.js`、空的 `server.log`；移除导航栏的「界面预览」入口。
- **文档**：README 重写（技术栈纠正、接口表、安全约定、VPS/Docker 部署方案，明确不能用 Vercel）。

---

## 2026-10-20 历史记录（问题：点开始游戏无反应）

- 数据库路径问题：Next.js 运行时 cwd 与预期不一致，创建了空库 → 当时改为硬编码绝对路径（本轮已改为 `DB_PATH` 环境变量方案）。
- `app/api/chat/route.ts` 为空 → 补齐 DM 对话逻辑。
- 端口冲突 → 改用 3001。
- 汤面过短 → 改进 prompt，要求 200-380 字。

> 上述历史修复中的「硬编码绝对路径」已被本轮方案取代。
