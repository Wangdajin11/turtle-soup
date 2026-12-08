# 版本与迭代约定

这份文档说明本项目**怎么改、怎么发、怎么留痕**。目的是让每次迭代都能被追溯、被回滚，
而不是「谁记得当时改了啥」。

---

## 1. 版本号

采用 `MAJOR.MINOR.PATCH`：

| 位 | 什么时候加 | 例子 |
| --- | --- | --- |
| MAJOR | 数据结构或对外接口不兼容（要迁库、要改前端契约） | 题库表拆表、`/api/chat` 响应结构重写 |
| MINOR | 新增功能，向后兼容 | 新增举报接口、新增 `/privacy`、新增要点计分 |
| PATCH | 只修 bug、只调文案与样式 | 修迁移顺序 bug、修提示解锁条数 |

版本号写在 `package.json` 的 `version`，每次发版必须同步：

1. 改 `package.json` 的 `version`
2. 在 `CHANGELOG.md` 顶部加一节（`## [x.y.z] - YYYY-MM-DD`）
3. 打 tag：`git tag vX.Y.Z && git push origin vX.Y.Z`

---

## 2. 分支

```
main            始终可部署；只接受通过 CI 的合并
feat/<简述>     新功能
fix/<简述>      修 bug
data/<简述>     只动题库数据的改动（rebuild-library.py / seed json）
```

小改动（错别字、单行样式）可以直接在 `main` 上提交，其它一律走分支 + PR。
PR 描述里写清三件事：**改了什么 / 为什么改 / 怎么验证的**。

---

## 3. 提交信息

```
<type>: <一句话说明>

<可选：细节、动机、踩过的坑>
```

`type` 取值：`feat` `fix` `data` `docs` `refactor` `perf` `test` `chore`。
示例：

```
fix: 建索引语句挪到 ALTER 之后，修旧库迁移中断

旧库没有 soups.status 列时，建表语句里的
CREATE INDEX idx_soups_status ON soups(status, created_at) 会抛
"no such column"，把整个迁移块打断，后面的 ALTER 全部没执行。
```

---

## 4. 发布前必过的四道闸

```bash
npm run typecheck     # TypeScript 全量类型检查
npm run test:units    # 单元测试（提示解锁、评分、本地判定等纯函数）
npm run data:check    # 题库语义自检（草稿痕迹 / 占位 id / 缺得分点）
npm run build         # 生产构建（含路由与静态页生成）
```

四条全绿才算可发布。CI 定义在 `docs/ci.example.yml`，复制到 `.github/workflows/ci.yml`
后由 GitHub Actions 自动跑这四条；`main` 上的红叉意味着**不要部署**。

有服务在跑时，再补一条接口冒烟：

```bash
npm run test:smoke -- http://127.0.0.1:3001
```

它会验证会话 cookie、开局、提问、提交、放弃、举报、限流等链路；
加 `--with-ai` 才会真正打到上游模型（会产生费用）。

---

## 5. 题库数据怎么改

题库是**代码资产**，不是线上随手编辑的数据。流程固定为：

```bash
# 1. 改脚本里的题目定义（唯一事实来源）
vim scripts/rebuild-library.py

# 2. 重建本地库（会自动备份成 soups.db.bak-before-rebuild）
python scripts/rebuild-library.py

# 3. 语义自检，必须 0 错误 0 警告
npm run data:check

# 4. 导出种子，让新部署 / CI 拿到同一份题库
npm run seed:export        # 生成 lib/seed-soups.json

# 5. 提交脚本 + 种子，两者必须同一次提交
git add scripts/rebuild-library.py lib/seed-soups.json
```

**为什么必须成对提交**：`lib/seed-soups.json` 是新环境首次启动时唯一的题库来源。
只提交脚本、不提交种子，线上就会跑旧题；只提交种子、不提交脚本，
下次有人重建库就把改动冲掉了。

---

## 6. 数据库迁移约定

迁移代码在 `lib/db.ts`，启动时执行，必须**幂等**且**可重复执行**。三条硬规则：

1. **只用 `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` / `ALTER TABLE ADD COLUMN`**，
   不要写「先 DROP 再建」。
2. **`ALTER TABLE` 不能带 `CURRENT_TIMESTAMP` 默认值**（SQLite 限制）。
   加时间列要「先加空列 → 再 `UPDATE` 回填」。
3. **引用新列的索引必须写在 `ALTER` 之后**。
   这是真实踩过的坑：把 `CREATE INDEX ... ON soups(status, created_at)` 写在
   建表语句里，旧库上会直接抛 `no such column: status`，
   整个迁移块中断——`reports` 表建好了、`status` 列却没加上，
   接口全挂，而构建阶段完全看不出来。

所以每次动迁移，除了跑四道闸，还要**拿一份旧库实测**：

```bash
cp soups.db.bak-before-rebuild /tmp/old.db
DB_PATH=/tmp/old.db npm run test:smoke -- http://127.0.0.1:3001
```

---

## 7. 回滚

- 代码回滚：`git revert <commit>`（不要 `reset --hard` 后强推 `main`）。
- 数据回滚：重建脚本每次都会先备份成 `soups.db.bak-before-rebuild`，
  停服务 → 覆盖回去 → 重启即可。
- 结构回滚：SQLite 不支持 `DROP COLUMN`（老版本），
  多余列留着不影响运行，宁可留着也不要重建表。

---

## 8. 迭代记录放哪

| 内容 | 位置 |
| --- | --- |
| 每个版本改了什么 | `CHANGELOG.md`（面向使用者，按版本倒序） |
| 为什么这么改 / 发现了什么问题 | `docs/` 下的分析报告（`GAP_ANALYSIS.md`、`REVIEW_REPORT.md` 等） |
| 怎么部署 | `docs/DEPLOY_ROADMAP.md` |
| 怎么改代码 / 发版 | 本文件 |

`CHANGELOG.md` 是**唯一**的版本事实来源；`docs/` 里的报告是过程档案，不再回改。
