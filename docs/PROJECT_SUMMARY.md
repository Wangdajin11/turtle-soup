# 海龟汤AI推理游戏平台 - 项目总结

## 项目概述
一个完整的AI驱动海龟汤情境推理游戏Web平台，支持自动生成谜题、AI扮演DM主持游戏、玩家提问推理、答案相似度判定等功能。

## 技术栈
- **前端框架**: Next.js 15 (App Router) + React 19
- **样式**: Tailwind CSS
- **数据库**: better-sqlite3 (同步SQLite，适合Node.js环境)
- **AI服务**: Agnes 2.5 Flash API (OpenAI兼容接口)
- **认证**: 暂无（匿名访问模式）

## 核心功能

### 1. AI自动生成谜题
- 调用Agnes AI生成高质量的汤面（300-600字悬疑故事）和谜底（200-400字完整解释）
- 支持难度等级设置（1-3级）
- 支持标签分类

### 2. AI DM主持游戏
- AI扮演主持人，根据玩家提问给出提示
- 支持"是/否/无关"类问题判断
- 保持神秘氛围，逐步引导玩家推理

### 3. 答案相似度判定
- 使用Embedding API计算用户答案与谜底的语义相似度
- 相似度≥80%判定为挑战成功
- 相似度≥95%获得精准匹配勋章

### 4. 用户自建题库
- 用户可以发布自己的谜题
- 设置难度等级和标签
- 供其他玩家浏览和挑战

### 5. 并发支持
- 使用SQLite WAL模式提升并发性能
- 设计支持100+同时在线用户

## 项目结构
```
D:/MakeMoney/web/海龟汤/soups/
├── app/
│   ├── api/                    # API路由
│   │   ├── generate/route.ts   # 生成谜题
│   │   ├── library/route.ts    # 题库CRUD
│   │   ├── chat/route.ts       # AI对话
│   │   ├── submit/route.ts     # 答案提交
│   │   └── games/route.ts      # 游戏会话
│   ├── guess/[id]/page.tsx    # 游戏页面
│   ├── library/page.tsx        # 题库页面
│   ├── create/page.tsx         # 发布页面
│   ├── page.tsx                # 首页
│   └── layout.tsx              # 全局布局
├── lib/
│   ├── db.ts                   # 数据库层
│   ├── ai.ts                   # AI服务层
│   └── seed_data.js            # 种子数据
├── .env.local                  # 环境配置
└── package.json
```

## 已解决的问题

### 1. 数据库路径问题
- **问题**: Next.js服务器使用相对路径导致读取空数据库
- **解决**: 修改`lib/db.ts`使用绝对路径`D:\MakeMoney\web\海龟汤\soups\soups.db`

### 2. Chat API端点为空
- **问题**: `app/api/chat/route.ts`文件为空
- **解决**: 补充完整的AI对话逻辑，包括历史记录管理和响应生成

### 3. 端口冲突
- **问题**: 默认3000端口被占用
- **解决**: 配置使用3001端口

### 4. 汤面质量不足
- **问题**: 初始生成的汤面过短，不符合正规海龟汤风格
- **解决**: 改进AI提示词，要求生成300-600字的悬疑小故事

## 访问地址
- 首页: http://localhost:3001/
- 题库: http://localhost:3001/library
- 发布: http://localhost:3001/create

## 后续优化建议

1. **用户系统**: 当前用匿名 Cookie 会话区分玩家，可再叠加注册登录与跨设备积分
2. **缓存层**: 引入 Redis 缓存热点数据与限流计数，支持多实例部署
3. **部署**: 用 VPS（pm2）或 Docker，**不要用 Vercel**（better-sqlite3 需本地可写文件系统）
4. **数据库**: 流量上来后迁移 PostgreSQL，SQLite 单写者会成为瓶颈
5. **监控**: 添加错误日志聚合与 AI 调用成本监控

## 配置文件

### .env.local
```
OPENAI_API_KEY=<your-api-key-here>   # 真实密钥只放 .env.local，切勿写入文档或提交仓库
OPENAI_BASE_URL=https://api.agnes-ai.cn/v1
AI_MODEL=agnes-2.5-flash
# DB_PATH=/var/lib/turtle-soup/soups.db   # 可选：显式指定数据库路径
```

## 数据库表结构
- `soups`: 谜题主表（含 hints）
- `games`: 游戏会话表（服务端校验提问上限与状态）
- `messages`: 对话历史表
- `scores`: 得分记录表（`game_id` 唯一，一局一评）
- `medals`: 勋章奖励表
- `giveups`: 放弃记录（看过答案的题目不再计分）

---
生成时间: 2026-10-20
项目路径: D:/MakeMoney/web/海龟汤/soups
