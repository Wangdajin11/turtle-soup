# 更新日志

版本号遵循「大改架构 / 小改功能 / 修补」三段式；每个版本对应一次可回滚的提交。

---

## v0.3.0 — 2026-12-08　题库重做 + 结果可恢复 + UGC 审核

本轮针对《GAP_ANALYSIS.md》逐项修复，重点是**内容质量**和**成绩沉淀**。

### 题库（数据层）

- **整体重建**：旧库 36 题中 6 题答案含 AI 草稿痕迹与互斥多解（《半块面包》的答案甚至变成了「酒吧打嗝」，与汤面「面包店自杀」无关），8 题是 `template-1` 这类占位 id，1 题汤面与谜底事实矛盾（开门 vs 猫眼）。
- 用 25 道人工校对、单一真相、无草稿痕迹的谜题替换（`scripts/rebuild-library.py`），全部带 3–5 条提示与 3–4 条得分点，得分点关键词取自谜底原词。
- `scripts/check-data.js` 升级为语义级自检：草稿/多解痕迹、占位 id、标题混入英文、得分点缺失、重复标题一律**报错**，不再只查长度。当前 25 题 0 错误 0 警告。
- `scripts/export-seed.py` 同步导出 `key_points` 与 `dm_mode`，新环境首次启动即得到同一套干净题库。

### 成绩与对局

- **结果可恢复**：新增 `GET /api/games/latest?soup_id=`，刷新 / 重进页面会恢复最近一局（含还原度、命中明细、谜底、排行榜），不再「提交后刷新等于白玩」。
- `scores.detail` 保存评分明细（点评、命中项、分数来源），`GET /api/games/[id]` 与 `/latest` 统一由 `lib/game-view.ts` 构造返回。
- 新增 `games.created_at`，用时改为从开局时间计算，刷新后不再归零。
- `scores(soup_id, user_id)` 唯一索引：同一会话对同一题只记一次成绩（旧库重复数据在迁移时按最高分去重）。

### 线索

- 线索改为**按提问进度由服务端下发**：`/api/soups/[id]` 只返回 `hint_count`，具体线索由 `/api/games/[id]` 与 `/api/chat` 按解锁数返回。此前全量下发，F12 就能看完全部提示。

### 并发与正确性

- 提问次数改为原子占用（`UPDATE ... WHERE question_count < max_questions`），并发请求不再能问满 21 次。
- 首页「随机开局」改用 `GET /api/library?random=1`，题库超过 100 条后也能抽到老题。
- 修正两处恒真三元表达式（`hints.length > 0 ? 2 : 2`）。

### UGC 与合规

- `soups.status`（approved / pending / rejected）：题库、单题、开局、提问、提交全部只认 `approved`。
- 投稿初筛 `lib/moderation.ts`：草稿/多解直接拒绝；涉政、色情、赌博、毒品、自杀教学、暴恐等转 `pending` 等人工复核，复核通过前不进题库。
- 新增 `POST /api/soups/[id]/report` 举报入口（题目页底部），同一会话只计一次，累计 3 次自动下架为 `pending`。
- 新增 `/privacy` 隐私与内容说明页：匿名 Cookie 用途、AI 生成内容标识、年龄提示（建议 16+）、举报与删除途径；全站页脚加入口。

### 稳定性

- 新增 `app/error.tsx` / `app/not-found.tsx` / `app/loading.tsx`，异常与 404 不再白屏。
- 新增 `scripts/cleanup-db.js`（`npm run db:cleanup`）：清理未活跃对局、0 提问僵尸局、过期 DM 缓存与孤儿消息，建议 cron 每日执行。

### 工程

- `AI_PROVIDER` 指定的主端点改为优先读 `AI_<ID>_API_KEY`，再退回 `OPENAI_API_KEY`，避免「配了智谱 Key 却拿通用 Key 打上游」的静默 401。
- 移除冗余的 `GET /api/generate`（与 `/api/library` 重复且无调用方）。
- `types/better-sqlite3.d.ts` 的 `run()` 返回类型修正为 `{ changes, lastInsertRowid }`。
- **修复旧库迁移中断**：`CREATE INDEX idx_soups_status ON soups(status, created_at)` 原本写在建表语句里，
  旧库还没有 `status` 列时它会抛 `no such column`，把整个迁移块打断——`reports` 表建好了、
  `status` / `games.created_at` / `scores.detail` 却全都没加上，接口一律 500。已把建索引挪到 `ALTER` 之后。
- `scripts/check-data.js` 在没有可用 `.db` 时退回校验 `lib/seed-soups.json`，CI 无需先造库。
- 新增 `docs/ci.example.yml`（类型检查 / 单元测试 / 题库自检 / 生产构建四道闸，复制到 `.github/workflows/ci.yml` 即生效）
  与 `docs/VERSIONING.md`（版本、分支、发布与迁移约定）。
- 版本号 0.2.0 → 0.3.0。

---

## v0.2.0 — 2026-11-09　运行时加固

- AI 三级瀑布：问句解读 → DM 缓存 → AI 主持 → 本地规则代答，上游 429 / 超时不再裸 502。
- AI 服务商可插拔（`lib/ai-providers.json` + `lib/ai-provider.ts`），主备端点自动切换、独立冷却。
- 得分点评分体系（`lib/key-points.ts`）：按命中事实 × 权重算分，AI 不可用时本地按点比对。
- 并发治理（`lib/ai-concurrency.ts`）：singleflight + 有界信号量 + 排队超时。
- 全局总闸 `chat:global`，防止伪造 XFF 刷爆 AI 配额。
- 回归脚本：放弃→重挑、换 Cookie 限流、提问必有回应、评分明细。

## v0.1.0 — 2026-10-26　安全基线

- 谜底不再随列表 / 单题接口下发，新增 `GET /api/soups/[id]` 公开视图。
- DM 的题目与谜底改为服务端按 `game_id` 查库，杜绝客户端伪造。
- 全站 SQL 改参数绑定；`difficulty` 强制 1–3。
- 提问次数、提交、放弃改为服务端校验 + 按 IP 限流。
- 一局一评（`scores.game_id` 唯一索引）、放弃后不计分（`giveups`）。
- 消息排序改用 `rowid`，修复同秒消息乱序与「只保留最早 50 条」。
- 清洗坏数据并重建种子；删除 `nul`、`test_db.js`、`/preview` 等遗留物。
