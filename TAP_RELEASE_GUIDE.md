---
AIGC:
    Label: "1"
    ContentProducer: 001191440300708461136T1XGW3
    ProduceID: 9e1a33a1ac5b7b90d6374c8294e78cb0_a21db1bcd6a911f1b2d8525400393706
    ReservedCode1: 40LmHGuRfp69hHpeG5DOGbQapYBwFdKu8Grkge2sxCmfR1RulYsX0LyyW0AhlSVUug2P/47dEoPy/T8jinll0249pqyJLSPfrJW+kyKqHzxJhW6yKhNcz2ZOXoXhp7fql3yCfGsYFucFc8ti3JP28rOdoVzMjYJdHhz0mPwSerUUtz0w4RX8B/XrdQQ=
    ContentPropagator: 001191440300708461136T1XGW3
    PropagateID: 9e1a33a1ac5b7b90d6374c8294e78cb0_a21db1bcd6a911f1b2d8525400393706
    ReservedCode2: 40LmHGuRfp69hHpeG5DOGbQapYBwFdKu8Grkge2sxCmfR1RulYsX0LyyW0AhlSVUug2P/47dEoPy/T8jinll0249pqyJLSPfrJW+kyKqHzxJhW6yKhNcz2ZOXoXhp7fql3yCfGsYFucFc8ti3JP28rOdoVzMjYJdHhz0mPwSerUUtz0w4RX8B/XrdQQ=
---

# TapTap 发布指南（H5 网页游戏 · 即点即玩）

本指南基于 TapTap 开发者平台对 H5 / WEB 网页游戏的支持整理（2026-11 核实）。
海龟汤是 Next.js 全栈应用（含服务端 SQLite 与 AI 调用），**以 H5 网页链接形式上传**，
无需打包 APK。若日后想上架为原生安卓应用，见文末「可选：打包 APK」。

---

## 一、总体路径

```
注册开发者 → 开发者认证（个人主体） → 部署公网 HTTPS 站点 → 创建游戏 → 填 H5 链接与素材 → 提审 → 即点即玩
```

## 二、准备工作（项目侧）

### 1. 部署到公网（必须，HTTPS）

TapTap 的 H5 即点即玩要求一个**公网可访问、HTTPS 的链接**。项目含 `better-sqlite3`
原生模块 + 本地文件写入，**不能部署到 Vercel Serverless**，需常驻进程服务器：

- 推荐：VPS（国内节点）+ 域名 + Nginx + HTTPS 证书（Let's Encrypt），再配 pm2 / Docker 启动
- 部署步骤与 Dockerfile 见 `README.md` 的「部署」章节
- 上线前把 `OPENAI_API_KEY` 等写入服务器 `.env.local`，并设置 `DB_PATH` 绝对路径

### 2. 快速自检

```bash
npm run typecheck   # 类型检查
npm run data:check  # 题库数据自检
npm run build       # 生产构建
```

构建产物在 `.next/`，用 `npm start` 启动（端口默认 3000，可用 pm2 守护）。

### 3. 可选：域名与备案

- 服务器在国内需 ICP 备案；H5 游戏在 TapTap 提审时平台可能要求补充资质信息
- 若暂时无法备案，可先用海外节点 / 免备案平台试运营，再迁移

## 三、TapTap 后台操作

### 1. 注册并认证开发者

1. 打开 https://developer.taptap.cn/ ，用 TapTap 账号登录
2. 进入「开发者认证」：
   - 主体类型：选「个人主体」
   - 认证姓名：必须与身份证一致（别用昵称/艺名，否则驳回）
   - 厂商名称：提交前先在站内搜索，避免与其他开发者重名（改名需走工单）
   - 联系地址：精确到门牌号
3. 等待站内信审核结果

### 2. 创建游戏（H5 / 网页游戏）

1. 左侧菜单「游戏 → 添加游戏」
2. 选择「网页游戏 H5 / WEB 即点即玩」类别（开发者平台已支持该包体形态）
3. 按页面提示填写游戏名称、简介、开发者的话（**不要写联系方式、外链、兑换码**）
4. 填写 H5 游戏地址：你的公网 HTTPS 链接，如 `https://turtle-soup.example.com`
5. 版本设置：填写比线上大的版本号（示例 `1.0.0`）
6. 防沉迷能力：选择「未接入」（审核通过后平台会自动应用 TapTap 通用防沉迷系统）

### 3. 上传宣传物料（影响分发效果）

后台「游戏素材」点「查看全部」，对照「查看物料要求」上传：

- **宣传图**：商店页头图（注意尺寸与留白规范）
- **游戏截图**：建议 3-5 张，覆盖首页、游戏对局、线索解锁、结果页等真实界面
- **宣传视频 / 实机演示**（活动评选常有要求）

截图建议：

| 场景 | 截图内容 |
|---|---|
| 首页 | 随机开局 + 怎么玩四步引导 |
| 对局 | 汤面 + 提问进度 + 线索卡 |
| 结果 | 还原度分数 + 勋章 + 本题挑战榜 |

### 4. 提审与运营

1. 提交后关注站内信，审核通过即「即点即玩」上线
2. 上线后可在后台查看数据看板、评分与评价、用户运营
3. H5 游戏如需长期留存，可引导玩家「添加到桌面」（项目已内置 PWA，支持离线启动）

## 四、审核常见注意事项

- 游戏内不要出现未授权的第三方素材 / 商标
- 隐私声明：H5 版建议在首页底部加简单隐私说明（仅匿名 Cookie 记录会话，用于防作弊与成绩归属）
- 内容合规：用户投稿题目需可举报 / 下架机制（当前版本为人工后台处理，见项目 TODO）
- 涉及 AI 生成内容：在游戏说明中注明「部分谜题由 AI 生成，如有不当内容请反馈」

## 五、可选：打包 APK（原生安卓）

如果之后想以原生 APK 形态上架（下载安装、TapTap 安卓分发），可用 Capacitor 把
Next.js 站点包装成 WebView 应用：

```bash
npm i -D @capacitor/core @capacitor/cli @capacitor/android
npx cap init "海龟汤" com.turtlesoup.game --web-dir=out
```

> 注意：`better-sqlite3` 无法在纯静态导出（`next export`）下运行，APK 方案需要
> 把后端 API 单独部署成远程服务，前端静态导出后指向该 API 地址。架构改动较大，
> 现阶段 H5 即点即玩是成本最低的验证方案。

---

相关文档：`README.md`（运行与部署）、`FIX_REPORT.md`（历史安全修复）。
*（内容由AI生成，仅供参考）*
