# 小红书自动化发布系统 - 设计文档

**日期**: 2026-02-26
**版本**: 1.0

## 1. 项目概述

### 1.1 目标
构建一个自动化系统，通过飞书多维表格管理内容，自动处理图片，并发布到小红书平台。

### 1.2 核心功能
- 前端页面触发 Coze 工作流
- 定时同步飞书多维表格数据
- 自动处理和优化图片
- 集成阿里百炼 AI 生成图片
- 使用 Playwright 模拟登录发布到小红书
- 多账号管理和轮询发布

### 1.3 技术栈
- **前端**: Next.js 14+, React 18+, TypeScript, Tailwind CSS
- **后端**: Node.js 18+, TypeScript, Prisma ORM
- **数据库**: PostgreSQL 14+
- **浏览器自动化**: Playwright
- **图片处理**: Sharp
- **定时任务**: node-cron

## 2. 系统架构

### 2.1 整体架构

```
用户浏览器 (React 前端)
    ↓
Next.js 应用服务
    ├── 前端页面 (触发工作流、数据管理、发布监控)
    └── API Routes (触发、查询、更新、发布)
    ↓
PostgreSQL 数据库
    ├── posts (内容数据)
    ├── images (图片信息)
    ├── xiaohongshu_accounts (账号管理)
    ├── publish_logs (发布日志)
    └── sync_status (同步状态)
    ↑
独立后台服务 (Node.js)
    ├── 定时任务模块 (轮询飞书)
    ├── 图片处理模块 (下载、压缩、裁剪)
    ├── AI 生成模块 (阿里百炼)
    └── 小红书发布模块 (Playwright)
    ↓
外部服务
    ├── Coze API (工作流)
    ├── 飞书 API (多维表格)
    ├── 阿里百炼 API (AI 生成)
    └── 小红书 (模拟登录发布)
```

### 2.2 架构选择
**方案**: 前后端分离 + 独立后台服务

**优点**:
- 职责清晰，前端和后台任务互不影响
- 后台服务可以持续运行，定时任务更可靠
- 图片处理等耗时操作不会阻塞用户请求
- 可以独立部署和扩展

## 3. 数据库设计

### 3.1 posts 表（小红书内容数据）
```sql
CREATE TABLE posts (
  id SERIAL PRIMARY KEY,
  feishu_record_id VARCHAR(255) UNIQUE NOT NULL,
  feishu_token VARCHAR(255) NOT NULL,
  title VARCHAR(500) NOT NULL,
  content TEXT NOT NULL,
  keywords VARCHAR(255),
  tags TEXT[],
  sort_type INTEGER DEFAULT 0,
  original_images TEXT[],
  processed_images TEXT[],
  ai_generated_images TEXT[],
  status VARCHAR(50) DEFAULT 'pending',
  xiaohongshu_post_id VARCHAR(255),
  xiaohongshu_account_id INTEGER REFERENCES xiaohongshu_accounts(id),
  publish_error TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  published_at TIMESTAMP
);
```

### 3.2 images 表（图片处理记录）
```sql
CREATE TABLE images (
  id SERIAL PRIMARY KEY,
  post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  original_url TEXT NOT NULL,
  processed_url TEXT,
  storage_path VARCHAR(500),
  image_type VARCHAR(50),
  status VARCHAR(50) DEFAULT 'pending',
  process_error TEXT,
  width INTEGER,
  height INTEGER,
  file_size INTEGER,
  format VARCHAR(20),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### 3.3 xiaohongshu_accounts 表（小红书账号管理）
```sql
CREATE TABLE xiaohongshu_accounts (
  id SERIAL PRIMARY KEY,
  account_name VARCHAR(255) NOT NULL,
  phone VARCHAR(50),
  email VARCHAR(255),
  cookies JSONB NOT NULL,
  cookie_expires_at TIMESTAMP,
  status VARCHAR(50) DEFAULT 'active',
  last_login_at TIMESTAMP,
  last_publish_at TIMESTAMP,
  total_published INTEGER DEFAULT 0,
  daily_published INTEGER DEFAULT 0,
  daily_limit INTEGER DEFAULT 10,
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### 3.4 publish_logs 表（发布日志）
```sql
CREATE TABLE publish_logs (
  id SERIAL PRIMARY KEY,
  post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  action VARCHAR(50) NOT NULL,
  status VARCHAR(50) NOT NULL,
  request_payload JSONB,
  response_data JSONB,
  error_message TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### 3.5 sync_status 表（同步状态记录）
```sql
CREATE TABLE sync_status (
  id SERIAL PRIMARY KEY,
  feishu_token VARCHAR(255) NOT NULL UNIQUE,
  last_sync_at TIMESTAMP,
  last_record_id VARCHAR(255),
  total_synced INTEGER DEFAULT 0,
  success_count INTEGER DEFAULT 0,
  failed_count INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### 3.6 数据状态流转
```
posts.status:
pending → processing → ready → published
   ↓          ↓          ↓
 failed ← failed ← failed
```

## 4. 前端设计（Next.js 应用）

### 4.1 项目结构
```
nextjs-app/
├── src/
│   ├── app/
│   │   ├── page.tsx                    # 触发工作流表单
│   │   ├── posts/
│   │   │   ├── page.tsx                # 数据列表页
│   │   │   └── [id]/page.tsx           # 数据详情页
│   │   ├── accounts/
│   │   │   └── page.tsx                # 账号管理页
│   │   └── api/
│   │       ├── trigger-workflow/route.ts
│   │       ├── posts/route.ts
│   │       ├── posts/[id]/route.ts
│   │       ├── publish/[id]/route.ts
│   │       └── accounts/route.ts
│   ├── components/
│   │   ├── TriggerForm.tsx
│   │   ├── PostList.tsx
│   │   ├── PostCard.tsx
│   │   ├── ImageGallery.tsx
│   │   └── AccountManager.tsx
│   ├── lib/
│   │   ├── prisma.ts
│   │   ├── coze.ts
│   │   └── xiaohongshu.ts
│   └── types/
│       └── index.ts
├── prisma/
│   └── schema.prisma
└── .env.local
```

### 4.2 核心页面

**首页 - 触发工作流表单**
- 输入: key_words（关键词，必填）
- 输入: feishu_token（飞书表格 token，必填）
- 下拉: time（排序方式：0综合/1时间/2点赞/3评论/4收藏）
- 提交按钮触发 Coze 工作流

**数据列表页**
- 展示所有同步的数据
- 筛选器：按状态筛选
- 搜索：按关键词搜索
- 操作：查看详情、编辑、发布、删除

**数据详情页**
- 完整内容展示
- 图片管理（原始/处理后/AI生成）
- 编辑功能
- 发布按钮
- 发布日志

**账号管理页**
- 账号列表展示
- 添加新账号（触发 Playwright 登录）
- 查看账号状态和统计
- 手动验证 Cookie
- 设置每日发布限制

### 4.3 API Routes

**POST /api/trigger-workflow**
```typescript
// 请求
{ key_words: string; feishu_token: string; time: 0|1|2|3|4 }
// 响应
{ success: boolean; message: string; workflow_run_id?: string }
```

**GET /api/posts**
```typescript
// 查询参数: ?status=pending&keyword=关键词&page=1&limit=20
// 响应
{ data: Post[]; total: number; page: number; limit: number }
```

**POST /api/publish/[id]**
```typescript
// 响应
{ success: boolean; message: string; xiaohongshu_post_id?: string }
```

## 5. 后台服务设计（独立 Node.js 服务）

### 5.1 项目结构
```
backend-service/
├── src/
│   ├── index.ts
│   ├── config/index.ts
│   ├── jobs/
│   │   ├── scheduler.ts
│   │   └── syncFeishu.ts
│   ├── services/
│   │   ├── feishu.service.ts
│   │   ├── image.service.ts
│   │   ├── ai.service.ts
│   │   └── xiaohongshu/
│   │       ├── browser.service.ts
│   │       ├── login.service.ts
│   │       ├── publish.service.ts
│   │       └── account.service.ts
│   ├── lib/
│   │   ├── prisma.ts
│   │   └── logger.ts
│   └── types/index.ts
├── prisma/schema.prisma
└── .env
```

### 5.2 定时任务调度
```typescript
// 每 5 分钟同步飞书
cron.schedule('*/5 * * * *', syncFeishuData);

// 每 10 分钟处理图片
cron.schedule('*/10 * * * *', processImages);

// 每 15 分钟发布内容
cron.schedule('*/15 * * * *', publishToXiaohongshu);

// 每天凌晨 2 点验证 Cookie
cron.schedule('0 2 * * *', validateCookies);
```

### 5.3 核心服务

**飞书同步服务**
- 根据 feishu_token 读取多维表格
- 通过 feishu_record_id 去重
- 插入新数据到 posts 表（status: pending）
- 更新 sync_status 表

**图片处理服务**
- 下载原始图片
- 使用 Sharp 压缩/裁剪（1080x1080, 85% 质量）
- 上传到存储（本地/OSS）
- 更新 images 表和 posts.processed_images
- 更新 status 为 ready

**AI 生成服务**
- 调用阿里百炼 API 生成图片
- 根据标题和内容生成配图
- 保存到 ai_generated_images

**小红书发布服务（Playwright）**
- 使用账号 Cookie 创建浏览器上下文
- 打开创作中心
- 上传图片、填写标题、内容、标签
- 点击发布按钮
- 获取笔记 ID 并更新数据库
- 记录发布日志

### 5.4 Playwright 发布流程

**登录服务**
```typescript
// 手动登录获取 Cookie（需要人工介入）
async manualLogin(accountName: string) {
  // 打开浏览器（headless: false）
  // 等待用户登录完成
  // 获取 cookies 并保存到数据库（加密存储）
}

// 验证 Cookie 是否有效
async validateCookies(accountId: number): Promise<boolean> {
  // 使用 Cookie 创建上下文
  // 检查是否登录
  // 更新账号状态
}
```

**发布服务**
```typescript
async publishPost(postId: number, accountId: number) {
  // 1. 检查每日发布限制
  // 2. 创建浏览器上下文（注入 Cookie）
  // 3. 打开创作中心
  // 4. 上传图片
  // 5. 填写标题、内容、标签
  // 6. 点击发布
  // 7. 获取笔记 ID
  // 8. 更新数据库
  // 9. 记录日志
}

// 多账号轮询发布
async publishWithRotation(postIds: number[]) {
  // 获取所有可用账号（按最久未使用排序）
  // 轮流使用账号发布
  // 发布间隔随机延迟 30-60 秒
}
```

## 6. 完整数据流程

```
1. 用户在前端输入参数 → 触发 Coze 工作流
   ↓
2. Coze 工作流执行 → 爬取小红书数据 → 写入飞书多维表格
   ↓
3. 后台服务定时轮询（每 5 分钟）→ 读取飞书表格 → 去重 → 入库（status: pending）
   ↓
4. 图片处理任务（每 10 分钟）→ 下载图片 → Sharp 处理 → 上传存储 → 更新（status: processing）
   ↓
5. AI 图片生成（可选）→ 调用阿里百炼 → 保存 AI 生成图片
   ↓
6. 准备发布 → 更新（status: ready）
   ↓
7. 小红书发布任务（每 15 分钟）→ 选择账号 → Playwright 自动化发布 → 更新（status: published）
```

## 7. 环境变量配置

### 7.1 Next.js (.env.local)
```bash
DATABASE_URL="postgresql://user:password@localhost:5432/redbook"
COZE_API_TOKEN="pat_5QVYvysuPdapZFVZISkibIgw34f0GXZjbJzFcAiVwps7VGQNRadMTSXPjnfmuG9W"
COZE_WORKFLOW_ID="7611013915132510227"
FEISHU_APP_ID="your_app_id"
FEISHU_APP_SECRET="your_app_secret"
BAILIAN_API_KEY="your_bailian_key"
BAILIAN_ENDPOINT="https://dashscope.aliyuncs.com/api/v1"
STORAGE_TYPE="local"
COOKIE_ENCRYPTION_KEY="your-32-char-encryption-key"
NEXT_PUBLIC_API_URL="http://localhost:3000"
```

### 7.2 后台服务 (.env)
```bash
DATABASE_URL="postgresql://user:password@localhost:5432/redbook"
FEISHU_APP_ID="your_app_id"
FEISHU_APP_SECRET="your_app_secret"
BAILIAN_API_KEY="your_bailian_key"
STORAGE_TYPE="local"
STORAGE_PATH="/app/storage/images"
COOKIE_ENCRYPTION_KEY="your-32-char-encryption-key"
PLAYWRIGHT_HEADLESS="true"
PLAYWRIGHT_TIMEOUT="30000"
CRON_SYNC_FEISHU="*/5 * * * *"
CRON_PROCESS_IMAGES="*/10 * * * *"
CRON_PUBLISH="*/15 * * * *"
CRON_VALIDATE_COOKIES="0 2 * * *"
LOG_LEVEL="info"
```

## 8. 部署方案

### 8.1 Docker Compose（推荐）
```yaml
version: '3.8'
services:
  postgres:
    image: postgres:14
    environment:
      POSTGRES_DB: redbook
      POSTGRES_USER: redbook
      POSTGRES_PASSWORD: your_password
    volumes:
      - postgres_data:/var/lib/postgresql/data
    ports:
      - "5432:5432"

  nextjs:
    build: ./nextjs-app
    ports:
      - "3000:3000"
    environment:
      DATABASE_URL: postgresql://redbook:your_password@postgres:5432/redbook
    depends_on:
      - postgres

  backend:
    build: ./backend-service
    environment:
      DATABASE_URL: postgresql://redbook:your_password@postgres:5432/redbook
      PLAYWRIGHT_HEADLESS: "true"
    depends_on:
      - postgres
    command: sh -c "npx playwright install --with-deps chromium && npm start"

volumes:
  postgres_data:
```

### 8.2 PM2 部署
```javascript
// ecosystem.config.js
module.exports = {
  apps: [
    {
      name: 'nextjs-app',
      cwd: './nextjs-app',
      script: 'npm',
      args: 'start',
      env: { NODE_ENV: 'production', PORT: 3000 }
    },
    {
      name: 'backend-service',
      cwd: './backend-service',
      script: 'npm',
      args: 'start',
      env: { NODE_ENV: 'production' },
      instances: 1,
      autorestart: true
    }
  ]
};
```

## 9. 安全和性能

### 9.1 安全措施
- Cookie 加密存储（AES-256-GCM）
- API 请求限流
- 输入验证（Zod schema）
- 定时验证 Cookie 有效性
- 发布限制（每账号每日限制）
- 随机延迟（30-60秒，避免检测）

### 9.2 性能优化
- 数据库连接池
- 图片处理队列（Bull + Redis）
- 缓存策略（飞书 access_token）
- 并行处理（多账号轮询）

### 9.3 错误处理
- 重试机制（指数退避）
- 详细日志记录
- 状态追踪
- 告警通知

## 10. 监控和日志

### 10.1 关键指标
- 飞书同步成功率和延迟
- 图片处理成功率和耗时
- 小红书发布成功率
- 账号 Cookie 有效性
- API 响应时间

### 10.2 告警规则
- 飞书同步连续失败 3 次
- 图片处理失败率超过 20%
- 小红书发布失败率超过 30%
- 所有账号 Cookie 都过期

### 10.3 健康检查
```typescript
GET /api/health
{
  status: 'healthy' | 'unhealthy',
  checks: {
    database: { status: 'ok' | 'error' },
    feishu: { status: 'ok' | 'error' },
    storage: { status: 'ok' | 'error' },
    accounts: { status: 'ok' | 'error' }
  }
}
```

## 11. 后续扩展

### 11.1 可选功能
- 定时发布（指定发布时间）
- 内容审核（敏感词过滤）
- 数据分析（发布效果统计）
- 批量导入（Excel/CSV）
- 多平台发布（抖音、快手等）

### 11.2 优化方向
- 使用消息队列（RabbitMQ/Kafka）
- 分布式部署
- CDN 加速图片访问
- 更智能的 AI 生成策略

---

**设计完成日期**: 2026-02-26
**设计者**: Claude Opus 4.6
