# Xiaohongshu Automation System Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build an automated system to sync Feishu data, process images, and publish to Xiaohongshu using browser automation.

**Architecture:** Frontend-backend separation with Next.js handling user interactions and an independent Node.js service managing background tasks (Feishu sync, image processing, Playwright publishing). PostgreSQL stores all data with comprehensive state tracking.

**Tech Stack:** Next.js 14, React 18, TypeScript, Prisma, PostgreSQL, Playwright, Sharp, node-cron, Tailwind CSS

---

## Phase 1: Project Setup and Database

### Task 1: Initialize Project Structure

**Files:**
- Create: `nextjs-app/package.json`
- Create: `backend-service/package.json`
- Create: `.gitignore`

**Step 1: Create Next.js application**

```bash
npx create-next-app@latest nextjs-app --typescript --tailwind --app --no-src
cd nextjs-app
```

**Step 2: Create backend service directory**

```bash
cd ..
mkdir -p backend-service
cd backend-service
npm init -y
```

**Step 3: Create root .gitignore**

```
node_modules/
.env
.env.local
*.log
.DS_Store
dist/
build/
.next/
storage/
logs/
*.sqlite
```

**Step 4: Commit initial structure**

```bash
git add .
git commit -m "chore: initialize project structure with Next.js and backend service"
```

### Task 2: Setup Database Schema with Prisma

**Files:**
- Create: `prisma/schema.prisma`
- Create: `.env.local` (Next.js)
- Create: `backend-service/.env`

**Step 1: Install Prisma in Next.js app**

```bash
cd nextjs-app
npm install prisma @prisma/client
npx prisma init
```

**Step 2: Write Prisma schema**

Create `prisma/schema.prisma`:

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Post {
  id                     Int       @id @default(autoincrement())
  feishuRecordId         String    @unique @map("feishu_record_id")
  feishuToken            String    @map("feishu_token")
  title                  String
  content                String
  keywords               String?
  tags                   String[]
  sortType               Int       @default(0) @map("sort_type")
  originalImages         String[]  @map("original_images")
  processedImages        String[]  @map("processed_images")
  aiGeneratedImages      String[]  @map("ai_generated_images")
  status                 String    @default("pending")
  xiaohongshuPostId      String?   @map("xiaohongshu_post_id")
  xiaohongshuAccountId   Int?      @map("xiaohongshu_account_id")
  publishError           String?   @map("publish_error")
  createdAt              DateTime  @default(now()) @map("created_at")
  updatedAt              DateTime  @updatedAt @map("updated_at")
  publishedAt            DateTime? @map("published_at")

  account                XiaohongshuAccount? @relation(fields: [xiaohongshuAccountId], references: [id])
  images                 Image[]
  publishLogs            PublishLog[]

  @@index([feishuRecordId])
  @@index([status])
  @@index([createdAt])
  @@map("posts")
}

model Image {
  id            Int       @id @default(autoincrement())
  postId        Int       @map("post_id")
  originalUrl   String    @map("original_url")
  processedUrl  String?   @map("processed_url")
  storagePath   String?   @map("storage_path")
  imageType     String?   @map("image_type")
  status        String    @default("pending")
  processError  String?   @map("process_error")
  width         Int?
  height        Int?
  fileSize      Int?      @map("file_size")
  format        String?
  createdAt     DateTime  @default(now()) @map("created_at")
  updatedAt     DateTime  @updatedAt @map("updated_at")

  post          Post      @relation(fields: [postId], references: [id], onDelete: Cascade)

  @@index([postId])
  @@index([status])
  @@map("images")
}

model XiaohongshuAccount {
  id               Int       @id @default(autoincrement())
  accountName      String    @map("account_name")
  phone            String?
  email            String?
  cookies          Json
  cookieExpiresAt  DateTime? @map("cookie_expires_at")
  status           String    @default("active")
  lastLoginAt      DateTime? @map("last_login_at")
  lastPublishAt    DateTime? @map("last_publish_at")
  totalPublished   Int       @default(0) @map("total_published")
  dailyPublished   Int       @default(0) @map("daily_published")
  dailyLimit       Int       @default(10) @map("daily_limit")
  notes            String?
  createdAt        DateTime  @default(now()) @map("created_at")
  updatedAt        DateTime  @updatedAt @map("updated_at")

  posts            Post[]

  @@index([status])
  @@index([cookieExpiresAt])
  @@map("xiaohongshu_accounts")
}

model PublishLog {
  id              Int      @id @default(autoincrement())
  postId          Int      @map("post_id")
  action          String
  status          String
  requestPayload  Json?    @map("request_payload")
  responseData    Json?    @map("response_data")
  errorMessage    String?  @map("error_message")
  createdAt       DateTime @default(now()) @map("created_at")

  post            Post     @relation(fields: [postId], references: [id], onDelete: Cascade)

  @@index([postId])
  @@index([createdAt])
  @@map("publish_logs")
}

model SyncStatus {
  id            Int       @id @default(autoincrement())
  feishuToken   String    @unique @map("feishu_token")
  lastSyncAt    DateTime? @map("last_sync_at")
  lastRecordId  String?   @map("last_record_id")
  totalSynced   Int       @default(0) @map("total_synced")
  successCount  Int       @default(0) @map("success_count")
  failedCount   Int       @default(0) @map("failed_count")
  isActive      Boolean   @default(true) @map("is_active")
  createdAt     DateTime  @default(now()) @map("created_at")
  updatedAt     DateTime  @updatedAt @map("updated_at")

  @@map("sync_status")
}
```

**Step 3: Create environment files**

`.env.local`:
```
DATABASE_URL="postgresql://redbook:password@localhost:5432/redbook"
COZE_API_TOKEN="pat_5QVYvysuPdapZFVZISkibIgw34f0GXZjbJzFcAiVwps7VGQNRadMTSXPjnfmuG9W"
COZE_WORKFLOW_ID="7611013915132510227"
```

**Step 4: Run Prisma migration**

```bash
npx prisma migrate dev --name init
npx prisma generate
```

Expected: Migration created and applied successfully

**Step 5: Commit database schema**

```bash
git add prisma/ .env.local
git commit -m "feat: add database schema with Prisma"
```

### Task 3: Setup Prisma Client Library

**Files:**
- Create: `nextjs-app/src/lib/prisma.ts`

**Step 1: Create Prisma client singleton**

```typescript
import { PrismaClient } from '@prisma/client';

const globalForPrisma = global as unknown as { prisma: PrismaClient };

export const prisma = globalForPrisma.prisma || new PrismaClient({
  log: ['error'],
});

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
```

**Step 2: Commit Prisma client**

```bash
git add src/lib/prisma.ts
git commit -m "feat: add Prisma client singleton"
```

---

## Phase 2: Next.js Frontend - Trigger Workflow

### Task 4: Create Trigger Workflow Form Component

**Files:**
- Create: `nextjs-app/src/components/TriggerForm.tsx`
- Create: `nextjs-app/src/types/index.ts`

**Step 1: Create TypeScript types**

```typescript
// src/types/index.ts
export interface TriggerWorkflowParams {
  key_words: string;
  feishu_token: string;
  time: 0 | 1 | 2 | 3 | 4;
}

export interface Post {
  id: number;
  feishuRecordId: string;
  title: string;
  content: string;
  status: string;
  originalImages: string[];
  processedImages: string[];
  createdAt: Date;
  publishedAt?: Date;
}
```

**Step 2: Create TriggerForm component**

```typescript
// src/components/TriggerForm.tsx
'use client';

import { useState } from 'react';

export default function TriggerForm() {
  const [formData, setFormData] = useState({
    key_words: '',
    feishu_token: '',
    time: 0 as 0 | 1 | 2 | 3 | 4
  });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setMessage('');

    try {
      const response = await fetch('/api/trigger-workflow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });

      const data = await response.json();

      if (data.success) {
        setMessage('工作流触发成功！');
        setFormData({ key_words: '', feishu_token: '', time: 0 });
      } else {
        setMessage(`错误: ${data.message}`);
      }
    } catch (error) {
      setMessage('触发失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-md mx-auto p-6 bg-white rounded-lg shadow">
      <h2 className="text-2xl font-bold mb-6">触发 Coze 工作流</h2>

      <div className="mb-4">
        <label className="block text-sm font-medium mb-2">关键词 *</label>
        <input
          type="text"
          required
          value={formData.key_words}
          onChange={(e) => setFormData({ ...formData, key_words: e.target.value })}
          className="w-full px-3 py-2 border rounded-md"
          placeholder="输入搜索关键词"
        />
      </div>

      <div className="mb-4">
        <label className="block text-sm font-medium mb-2">飞书表格 Token *</label>
        <input
          type="text"
          required
          value={formData.feishu_token}
          onChange={(e) => setFormData({ ...formData, feishu_token: e.target.value })}
          className="w-full px-3 py-2 border rounded-md"
          placeholder="输入飞书多维表格 token"
        />
      </div>

      <div className="mb-4">
        <label className="block text-sm font-medium mb-2">排序方式</label>
        <select
          value={formData.time}
          onChange={(e) => setFormData({ ...formData, time: parseInt(e.target.value) as 0 | 1 | 2 | 3 | 4 })}
          className="w-full px-3 py-2 border rounded-md"
        >
          <option value={0}>综合排序</option>
          <option value={1}>时间排序</option>
          <option value={2}>最多点赞</option>
          <option value={3}>最多评论</option>
          <option value={4}>最多收藏</option>
        </select>
      </div>

      <button
        type="submit"
        disabled={loading}
        className="w-full bg-blue-600 text-white py-2 rounded-md hover:bg-blue-700 disabled:bg-gray-400"
      >
        {loading ? '触发中...' : '触发工作流'}
      </button>

      {message && (
        <div className={`mt-4 p-3 rounded ${message.includes('成功') ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
          {message}
        </div>
      )}
    </form>
  );
}
```

**Step 3: Commit form component**

```bash
git add src/components/TriggerForm.tsx src/types/index.ts
git commit -m "feat: add trigger workflow form component"
```

### Task 5: Create Trigger Workflow API Route

**Files:**
- Create: `nextjs-app/src/app/api/trigger-workflow/route.ts`
- Create: `nextjs-app/src/lib/coze.ts`

**Step 1: Create Coze API client**

```typescript
// src/lib/coze.ts
import axios from 'axios';

export async function triggerCozeWorkflow(params: {
  key_words: string;
  feishu_token: string;
  time: 0 | 1 | 2 | 3 | 4;
}) {
  try {
    const response = await axios.post(
      'https://api.coze.cn/v1/workflow/stream_run',
      {
        workflow_id: process.env.COZE_WORKFLOW_ID,
        parameters: params
      },
      {
        headers: {
          'Authorization': `Bearer ${process.env.COZE_API_TOKEN}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return { success: true, data: response.data };
  } catch (error: any) {
    return {
      success: false,
      error: error.response?.data?.message || error.message
    };
  }
}
```

**Step 2: Create API route**

```typescript
// src/app/api/trigger-workflow/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { triggerCozeWorkflow } from '@/lib/coze';
import { z } from 'zod';

const schema = z.object({
  key_words: z.string().min(1).max(100),
  feishu_token: z.string().min(1),
  time: z.number().int().min(0).max(4)
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Validate input
    const validated = schema.parse(body);

    // Trigger Coze workflow
    const result = await triggerCozeWorkflow(validated);

    if (result.success) {
      return NextResponse.json({
        success: true,
        message: '工作流触发成功',
        workflow_run_id: result.data?.workflow_run_id
      });
    } else {
      return NextResponse.json({
        success: false,
        message: result.error
      }, { status: 500 });
    }
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({
        success: false,
        message: '输入参数验证失败',
        errors: error.errors
      }, { status: 400 });
    }

    return NextResponse.json({
      success: false,
      message: '服务器错误'
    }, { status: 500 });
  }
}
```

**Step 3: Install dependencies**

```bash
cd nextjs-app
npm install axios zod
```

**Step 4: Commit API route**

```bash
git add src/app/api/trigger-workflow/route.ts src/lib/coze.ts package.json
git commit -m "feat: add trigger workflow API route with Coze integration"
```

### Task 6: Create Home Page with Form

**Files:**
- Modify: `nextjs-app/src/app/page.tsx`

**Step 1: Update home page**

```typescript
// src/app/page.tsx
import TriggerForm from '@/components/TriggerForm';

export default function Home() {
  return (
    <main className="min-h-screen bg-gray-50 py-12">
      <div className="container mx-auto">
        <h1 className="text-4xl font-bold text-center mb-8">
          小红书自动化发布系统
        </h1>
        <TriggerForm />
      </div>
    </main>
  );
}
```

**Step 2: Test the form**

Run: `npm run dev`
Expected: Form displays at http://localhost:3000

**Step 3: Commit home page**

```bash
git add src/app/page.tsx
git commit -m "feat: add home page with trigger form"
```

---

## Phase 3: Backend Service Setup

### Task 7: Initialize Backend Service

**Files:**
- Create: `backend-service/package.json`
- Create: `backend-service/tsconfig.json`
- Create: `backend-service/.env`

**Step 1: Setup package.json**

```json
{
  "name": "backend-service",
  "version": "1.0.0",
  "main": "dist/index.js",
  "scripts": {
    "dev": "ts-node-dev --respawn src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js"
  },
  "dependencies": {
    "@prisma/client": "^5.0.0",
    "axios": "^1.6.0",
    "node-cron": "^3.0.3",
    "playwright": "^1.40.0",
    "sharp": "^0.33.0",
    "winston": "^3.11.0"
  },
  "devDependencies": {
    "@types/node": "^20.0.0",
    "@types/node-cron": "^3.0.11",
    "prisma": "^5.0.0",
    "ts-node-dev": "^2.0.0",
    "typescript": "^5.3.0"
  }
}
```

**Step 2: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "lib": ["ES2020"],
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules"]
}
```

**Step 3: Create .env file**

```
DATABASE_URL="postgresql://redbook:password@localhost:5432/redbook"
FEISHU_APP_ID="your_app_id"
FEISHU_APP_SECRET="your_app_secret"
BAILIAN_API_KEY="your_bailian_key"
STORAGE_TYPE="local"
STORAGE_PATH="./storage/images"
COOKIE_ENCRYPTION_KEY="your-32-char-encryption-key-here"
PLAYWRIGHT_HEADLESS="false"
LOG_LEVEL="info"
```

**Step 4: Install dependencies**

```bash
cd backend-service
npm install
```

**Step 5: Copy Prisma schema**

```bash
cp ../nextjs-app/prisma/schema.prisma ./prisma/
npx prisma generate
```

**Step 6: Commit backend setup**

```bash
git add package.json tsconfig.json .env prisma/
git commit -m "feat: initialize backend service with dependencies"
```

### Task 8: Create Configuration and Logger

**Files:**
- Create: `backend-service/src/config/index.ts`
- Create: `backend-service/src/lib/logger.ts`
- Create: `backend-service/src/lib/prisma.ts`

**Step 1: Create configuration module**

```typescript
// src/config/index.ts
export const config = {
  database: {
    url: process.env.DATABASE_URL!
  },
  feishu: {
    appId: process.env.FEISHU_APP_ID!,
    appSecret: process.env.FEISHU_APP_SECRET!
  },
  bailian: {
    apiKey: process.env.BAILIAN_API_KEY!,
    endpoint: process.env.BAILIAN_ENDPOINT || 'https://dashscope.aliyuncs.com/api/v1'
  },
  storage: {
    type: process.env.STORAGE_TYPE || 'local',
    localPath: process.env.STORAGE_PATH || './storage/images'
  },
  cron: {
    syncFeishu: process.env.CRON_SYNC_FEISHU || '*/5 * * * *',
    processImages: process.env.CRON_PROCESS_IMAGES || '*/10 * * * *',
    publish: process.env.CRON_PUBLISH || '*/15 * * * *',
    validateCookies: process.env.CRON_VALIDATE_COOKIES || '0 2 * * *'
  },
  playwright: {
    headless: process.env.PLAYWRIGHT_HEADLESS === 'true',
    timeout: parseInt(process.env.PLAYWRIGHT_TIMEOUT || '30000')
  }
};
```

**Step 2: Create logger**

```typescript
// src/lib/logger.ts
import winston from 'winston';

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.simple()
    }),
    new winston.transports.File({
      filename: 'logs/error.log',
      level: 'error'
    }),
    new winston.transports.File({
      filename: 'logs/combined.log'
    })
  ]
});
```

**Step 3: Create Prisma client**

```typescript
// src/lib/prisma.ts
import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient({
  log: ['error']
});
```

**Step 4: Create logs directory**

```bash
mkdir -p logs
```

**Step 5: Commit configuration**

```bash
git add src/config/ src/lib/
git commit -m "feat: add configuration and logger modules"
```

---

## Phase 4: Backend - Feishu Sync Service

### Task 9: Create Feishu Service

**Files:**
- Create: `backend-service/src/services/feishu.service.ts`

**Step 1: Write Feishu service**

```typescript
// src/services/feishu.service.ts
import axios from 'axios';
import { config } from '../config';
import { logger } from '../lib/logger';

export class FeishuService {
  private accessToken: string = '';
  private tokenExpiresAt: number = 0;

  async getAccessToken(): Promise<string> {
    // Return cached token if still valid
    if (this.accessToken && this.tokenExpiresAt > Date.now()) {
      return this.accessToken;
    }

    try {
      const response = await axios.post(
        'https://open.feishu.cn/open-api/auth/v3/tenant_access_token/internal',
        {
          app_id: config.feishu.appId,
          app_secret: config.feishu.appSecret
        }
      );

      this.accessToken = response.data.tenant_access_token;
      this.tokenExpiresAt = Date.now() + 2 * 60 * 60 * 1000; // 2 hours

      logger.info('Feishu access token refreshed');
      return this.accessToken;
    } catch (error: any) {
      logger.error('Failed to get Feishu access token', { error: error.message });
      throw error;
    }
  }

  async fetchTableRecords(appToken: string, tableId: string = 'tbl001') {
    const token = await this.getAccessToken();

    try {
      const response = await axios.get(
        `https://open.feishu.cn/open-api/bitable/v1/apps/${appToken}/tables/${tableId}/records`,
        {
          headers: {
            'Authorization': `Bearer ${token}`
          },
          params: {
            page_size: 100
          }
        }
      );

      return response.data.data.items || [];
    } catch (error: any) {
      logger.error('Failed to fetch Feishu table records', {
        appToken,
        error: error.message
      });
      throw error;
    }
  }
}

export const feishuService = new FeishuService();
```

**Step 2: Commit Feishu service**

```bash
git add src/services/feishu.service.ts
git commit -m "feat: add Feishu API service for table sync"
```

### Task 10: Create Feishu Sync Job

**Files:**
- Create: `backend-service/src/jobs/syncFeishu.ts`

**Step 1: Write sync job**

```typescript
// src/jobs/syncFeishu.ts
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { feishuService } from '../services/feishu.service';

export async function syncFeishuData() {
  logger.info('Starting Feishu sync job');

  try {
    // Get all active feishu tokens
    const syncStatuses = await prisma.syncStatus.findMany({
      where: { isActive: true }
    });

    for (const syncStatus of syncStatuses) {
      try {
        await syncFeishuTable(syncStatus.feishuToken);
      } catch (error: any) {
        logger.error('Failed to sync Feishu table', {
          feishuToken: syncStatus.feishuToken,
          error: error.message
        });
      }
    }

    logger.info('Feishu sync job completed');
  } catch (error: any) {
    logger.error('Feishu sync job failed', { error: error.message });
  }
}

async function syncFeishuTable(feishuToken: string) {
  logger.info('Syncing Feishu table', { feishuToken });

  // Fetch records from Feishu
  const records = await feishuService.fetchTableRecords(feishuToken);

  let successCount = 0;
  let failedCount = 0;

  for (const record of records) {
    try {
      // Check if record already exists
      const exists = await prisma.post.findUnique({
        where: { feishuRecordId: record.record_id }
      });

      if (!exists) {
        // Insert new record
        await prisma.post.create({
          data: {
            feishuRecordId: record.record_id,
            feishuToken: feishuToken,
            title: record.fields.title || '',
            content: record.fields.content || '',
            keywords: record.fields.keywords || '',
            tags: record.fields.tags || [],
            originalImages: record.fields.images || [],
            sortType: record.fields.sort_type || 0,
            status: 'pending'
          }
        });

        successCount++;
        logger.info('New post created from Feishu', { recordId: record.record_id });
      }
    } catch (error: any) {
      failedCount++;
      logger.error('Failed to sync Feishu record', {
        recordId: record.record_id,
        error: error.message
      });
    }
  }

  // Update sync status
  await prisma.syncStatus.upsert({
    where: { feishuToken },
    create: {
      feishuToken,
      lastSyncAt: new Date(),
      totalSynced: successCount,
      successCount,
      failedCount,
      isActive: true
    },
    update: {
      lastSyncAt: new Date(),
      totalSynced: { increment: successCount },
      successCount: { increment: successCount },
      failedCount: { increment: failedCount }
    }
  });

  logger.info('Feishu table sync completed', {
    feishuToken,
    successCount,
    failedCount
  });
}
```

**Step 2: Commit sync job**

```bash
git add src/jobs/syncFeishu.ts
git commit -m "feat: add Feishu sync job to poll and import data"
```

---

## Phase 5: Backend - Image Processing

### Task 11: Create Image Processing Service

**Files:**
- Create: `backend-service/src/services/image.service.ts`

**Step 1: Write image service**

```typescript
// src/services/image.service.ts
import axios from 'axios';
import sharp from 'sharp';
import fs from 'fs/promises';
import path from 'path';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { config } from '../config';

export class ImageService {
  async processPostImages(postId: number) {
    logger.info('Processing images for post', { postId });

    const post = await prisma.post.findUnique({
      where: { id: postId }
    });

    if (!post || !post.originalImages.length) {
      logger.warn('No images to process', { postId });
      return;
    }

    // Update status to processing
    await prisma.post.update({
      where: { id: postId },
      data: { status: 'processing' }
    });

    const processedUrls: string[] = [];

    for (const imageUrl of post.originalImages) {
      try {
        const processedUrl = await this.processImage(postId, imageUrl);
        processedUrls.push(processedUrl);
      } catch (error: any) {
        logger.error('Failed to process image', {
          postId,
          imageUrl,
          error: error.message
        });
      }
    }

    // Update post with processed images
    await prisma.post.update({
      where: { id: postId },
      data: {
        processedImages: processedUrls,
        status: processedUrls.length > 0 ? 'ready' : 'failed',
        publishError: processedUrls.length === 0 ? 'All images failed to process' : null
      }
    });

    logger.info('Image processing completed', {
      postId,
      processedCount: processedUrls.length
    });
  }

  private async processImage(postId: number, imageUrl: string): Promise<string> {
    // Download image
    const buffer = await this.downloadImage(imageUrl);

    // Process with Sharp
    const processed = await sharp(buffer)
      .resize(1080, 1080, { fit: 'cover' })
      .jpeg({ quality: 85 })
      .toBuffer();

    // Get metadata
    const metadata = await sharp(processed).metadata();

    // Save to storage
    const filename = `${Date.now()}-${Math.random().toString(36).substring(7)}.jpg`;
    const storagePath = path.join(config.storage.localPath, filename);

    // Ensure directory exists
    await fs.mkdir(config.storage.localPath, { recursive: true });

    // Write file
    await fs.writeFile(storagePath, processed);

    // Record in database
    await prisma.image.create({
      data: {
        postId,
        originalUrl: imageUrl,
        processedUrl: storagePath,
        storagePath,
        imageType: 'processed',
        status: 'completed',
        width: metadata.width,
        height: metadata.height,
        fileSize: processed.length,
        format: 'jpg'
      }
    });

    return storagePath;
  }

  private async downloadImage(url: string): Promise<Buffer> {
    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 30000
    });

    return Buffer.from(response.data);
  }
}

export const imageService = new ImageService();
```

**Step 2: Commit image service**

```bash
git add src/services/image.service.ts
git commit -m "feat: add image processing service with Sharp"
```

### Task 12: Create Image Processing Job

**Files:**
- Create: `backend-service/src/jobs/processImages.ts`

**Step 1: Write processing job**

```typescript
// src/jobs/processImages.ts
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { imageService } from '../services/image.service';

export async function processImages() {
  logger.info('Starting image processing job');

  try {
    // Find posts with pending status
    const posts = await prisma.post.findMany({
      where: { status: 'pending' },
      take: 10 // Process 10 at a time
    });

    for (const post of posts) {
      try {
        await imageService.processPostImages(post.id);
      } catch (error: any) {
        logger.error('Failed to process post images', {
          postId: post.id,
          error: error.message
        });

        // Mark as failed
        await prisma.post.update({
          where: { id: post.id },
          data: {
            status: 'failed',
            publishError: error.message
          }
        });
      }
    }

    logger.info('Image processing job completed', { processedCount: posts.length });
  } catch (error: any) {
    logger.error('Image processing job failed', { error: error.message });
  }
}
```

**Step 2: Commit processing job**

```bash
git add src/jobs/processImages.ts
git commit -m "feat: add image processing job"
```

---

## Phase 6: Backend - Playwright Publishing

### Task 13: Create Browser Service

**Files:**
- Create: `backend-service/src/services/xiaohongshu/browser.service.ts`

**Step 1: Write browser service**

```typescript
// src/services/xiaohongshu/browser.service.ts
import { chromium, Browser, BrowserContext } from 'playwright';
import { config } from '../../config';
import { logger } from '../../lib/logger';

export class BrowserService {
  private browser: Browser | null = null;

  async initBrowser() {
    if (this.browser) return;

    this.browser = await chromium.launch({
      headless: config.playwright.headless,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    logger.info('Browser initialized');
  }

  async createContext(cookies: any[]): Promise<BrowserContext> {
    if (!this.browser) {
      await this.initBrowser();
    }

    const context = await this.browser!.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 }
    });

    if (cookies && cookies.length > 0) {
      await context.addCookies(cookies);
    }

    return context;
  }

  async closeBrowser() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      logger.info('Browser closed');
    }
  }
}

export const browserService = new BrowserService();
```

**Step 2: Commit browser service**

```bash
git add src/services/xiaohongshu/browser.service.ts
git commit -m "feat: add Playwright browser service"
```

### Task 14: Create Login Service

**Files:**
- Create: `backend-service/src/services/xiaohongshu/login.service.ts`

**Step 1: Write login service**

```typescript
// src/services/xiaohongshu/login.service.ts
import { browserService } from './browser.service';
import { prisma } from '../../lib/prisma';
import { logger } from '../../lib/logger';

export class LoginService {
  async manualLogin(accountName: string) {
    logger.info('Starting manual login', { accountName });

    const context = await browserService.createContext([]);
    const page = await context.newPage();

    try {
      await page.goto('https://www.xiaohongshu.com/');

      console.log('\n===========================================');
      console.log('请在浏览器中完成登录...');
      console.log('登录完成后，页面会自动继续');
      console.log('===========================================\n');

      // Wait for login (check for user avatar)
      await page.waitForSelector('.user-avatar, .avatar', { timeout: 300000 });

      // Get cookies
      const cookies = await context.cookies();

      // Save to database
      await prisma.xiaohongshuAccount.create({
        data: {
          accountName,
          cookies: cookies as any,
          cookieExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          status: 'active',
          lastLoginAt: new Date()
        }
      });

      logger.info('Login successful, cookies saved', { accountName });

      return cookies;
    } finally {
      await context.close();
    }
  }

  async validateCookies(accountId: number): Promise<boolean> {
    const account = await prisma.xiaohongshuAccount.findUnique({
      where: { id: accountId }
    });

    if (!account) return false;

    const context = await browserService.createContext(account.cookies as any);
    const page = await context.newPage();

    try {
      await page.goto('https://www.xiaohongshu.com/');
      await page.waitForLoadState('networkidle');

      const isLoggedIn = await page.locator('.user-avatar, .avatar').isVisible();

      if (!isLoggedIn) {
        await prisma.xiaohongshuAccount.update({
          where: { id: accountId },
          data: { status: 'expired' }
        });
      }

      return isLoggedIn;
    } catch (error) {
      return false;
    } finally {
      await context.close();
    }
  }
}

export const loginService = new LoginService();
```

**Step 2: Commit login service**

```bash
git add src/services/xiaohongshu/login.service.ts
git commit -m "feat: add Xiaohongshu login service with cookie management"
```

### Task 15: Create Publish Service

**Files:**
- Create: `backend-service/src/services/xiaohongshu/publish.service.ts`

**Step 1: Write publish service**

```typescript
// src/services/xiaohongshu/publish.service.ts
import { browserService } from './browser.service';
import { prisma } from '../../lib/prisma';
import { logger } from '../../lib/logger';

export class PublishService {
  async publishPost(postId: number, accountId: number) {
    logger.info('Publishing post', { postId, accountId });

    const account = await prisma.xiaohongshuAccount.findUnique({
      where: { id: accountId }
    });

    if (!account) {
      throw new Error('Account not found');
    }

    if (account.status !== 'active') {
      throw new Error('Account is not active');
    }

    if (account.dailyPublished >= account.dailyLimit) {
      throw new Error('Daily publish limit reached');
    }

    const post = await prisma.post.findUnique({
      where: { id: postId }
    });

    if (!post) {
      throw new Error('Post not found');
    }

    const context = await browserService.createContext(account.cookies as any);
    const page = await context.newPage();

    try {
      // Navigate to creator center
      await page.goto('https://creator.xiaohongshu.com/publish/publish');
      await page.waitForLoadState('networkidle');

      // Upload images
      const fileInput = await page.locator('input[type="file"]').first();
      for (const imagePath of post.processedImages) {
        await fileInput.setInputFiles(imagePath);
        await page.waitForTimeout(2000);
      }

      // Fill title
      await page.locator('.title-input, [placeholder*="标题"]').fill(post.title);

      // Fill content
      await page.locator('.content-input, [placeholder*="正文"]').fill(post.content);

      // Add tags
      if (post.tags && post.tags.length > 0) {
        for (const tag of post.tags) {
          await page.locator('.tag-input, [placeholder*="话题"]').fill(`#${tag}`);
          await page.keyboard.press('Enter');
          await page.waitForTimeout(500);
        }
      }

      // Click publish button
      await page.locator('button:has-text("发布"), .publish-button').click();

      // Wait for success
      await page.waitForSelector('.success-message, [class*="success"]', { timeout: 30000 });

      // Get note ID from URL
      const noteUrl = page.url();
      const noteId = this.extractNoteId(noteUrl);

      // Update database
      await prisma.post.update({
        where: { id: postId },
        data: {
          status: 'published',
          xiaohongshuPostId: noteId,
          xiaohongshuAccountId: accountId,
          publishedAt: new Date()
        }
      });

      await prisma.xiaohongshuAccount.update({
        where: { id: accountId },
        data: {
          totalPublished: { increment: 1 },
          dailyPublished: { increment: 1 },
          lastPublishAt: new Date()
        }
      });

      await prisma.publishLog.create({
        data: {
          postId,
          action: 'publish',
          status: 'success',
          responseData: { noteId, noteUrl }
        }
      });

      logger.info('Post published successfully', { postId, noteId });

      return { success: true, noteId, noteUrl };
    } catch (error: any) {
      logger.error('Failed to publish post', { postId, error: error.message });

      await prisma.post.update({
        where: { id: postId },
        data: {
          status: 'failed',
          publishError: error.message
        }
      });

      await prisma.publishLog.create({
        data: {
          postId,
          action: 'publish',
          status: 'failed',
          errorMessage: error.message
        }
      });

      throw error;
    } finally {
      await context.close();
    }
  }

  private extractNoteId(url: string): string {
    const match = url.match(/\/([a-f0-9]{24})/);
    return match ? match[1] : url;
  }

  async publishWithRotation(postIds: number[]) {
    const accounts = await prisma.xiaohongshuAccount.findMany({
      where: {
        status: 'active',
        dailyPublished: { lt: prisma.xiaohongshuAccount.fields.dailyLimit }
      },
      orderBy: { lastPublishAt: 'asc' }
    });

    if (accounts.length === 0) {
      throw new Error('No available accounts');
    }

    let accountIndex = 0;

    for (const postId of postIds) {
      const account = accounts[accountIndex];

      try {
        await this.publishPost(postId, account.id);
        await this.randomDelay(30000, 60000);
      } catch (error: any) {
        logger.error('Failed to publish with rotation', { postId, accountId: account.id });
      }

      accountIndex = (accountIndex + 1) % accounts.length;
    }
  }

  private async randomDelay(min: number, max: number) {
    const delay = Math.floor(Math.random() * (max - min + 1)) + min;
    await new Promise(resolve => setTimeout(resolve, delay));
  }
}

export const publishService = new PublishService();
```

**Step 2: Install Playwright browsers**

```bash
npx playwright install chromium
```

**Step 3: Commit publish service**

```bash
git add src/services/xiaohongshu/publish.service.ts
git commit -m "feat: add Xiaohongshu publish service with Playwright automation"
```

### Task 16: Create Publish Job

**Files:**
- Create: `backend-service/src/jobs/publishPosts.ts`

**Step 1: Write publish job**

```typescript
// src/jobs/publishPosts.ts
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { publishService } from '../services/xiaohongshu/publish.service';

export async function publishPosts() {
  logger.info('Starting publish job');

  try {
    // Find posts ready to publish
    const posts = await prisma.post.findMany({
      where: { status: 'ready' },
      take: 5 // Publish 5 at a time
    });

    if (posts.length === 0) {
      logger.info('No posts ready to publish');
      return;
    }

    // Use rotation strategy
    await publishService.publishWithRotation(posts.map(p => p.id));

    logger.info('Publish job completed', { publishedCount: posts.length });
  } catch (error: any) {
    logger.error('Publish job failed', { error: error.message });
  }
}
```

**Step 2: Commit publish job**

```bash
git add src/jobs/publishPosts.ts
git commit -m "feat: add publish job with account rotation"
```

---

## Phase 7: Backend - Scheduler Setup

### Task 17: Create Job Scheduler

**Files:**
- Create: `backend-service/src/jobs/scheduler.ts`
- Create: `backend-service/src/index.ts`

**Step 1: Write scheduler**

```typescript
// src/jobs/scheduler.ts
import cron from 'node-cron';
import { config } from '../config';
import { logger } from '../lib/logger';
import { syncFeishuData } from './syncFeishu';
import { processImages } from './processImages';
import { publishPosts } from './publishPosts';

export function startScheduler() {
  logger.info('Starting job scheduler');

  // Sync Feishu every 5 minutes
  cron.schedule(config.cron.syncFeishu, async () => {
    logger.info('Running Feishu sync job');
    await syncFeishuData();
  });

  // Process images every 10 minutes
  cron.schedule(config.cron.processImages, async () => {
    logger.info('Running image processing job');
    await processImages();
  });

  // Publish posts every 15 minutes
  cron.schedule(config.cron.publish, async () => {
    logger.info('Running publish job');
    await publishPosts();
  });

  // Validate cookies daily at 2 AM
  cron.schedule(config.cron.validateCookies, async () => {
    logger.info('Running cookie validation job');
    await validateAllCookies();
  });

  logger.info('Job scheduler started');
}

async function validateAllCookies() {
  const { loginService } = await import('../services/xiaohongshu/login.service');
  const accounts = await prisma.xiaohongshuAccount.findMany({
    where: { status: 'active' }
  });

  for (const account of accounts) {
    try {
      await loginService.validateCookies(account.id);
    } catch (error: any) {
      logger.error('Cookie validation failed', { accountId: account.id });
    }
  }
}
```

**Step 2: Write main entry point**

```typescript
// src/index.ts
import { startScheduler } from './jobs/scheduler';
import { browserService } from './services/xiaohongshu/browser.service';
import { logger } from './lib/logger';

async function main() {
  logger.info('Starting backend service');

  // Initialize browser
  await browserService.initBrowser();

  // Start scheduler
  startScheduler();

  logger.info('Backend service started successfully');
}

// Handle shutdown
process.on('SIGINT', async () => {
  logger.info('Shutting down backend service');
  await browserService.closeBrowser();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  logger.info('Shutting down backend service');
  await browserService.closeBrowser();
  process.exit(0);
});

main().catch((error) => {
  logger.error('Failed to start backend service', { error: error.message });
  process.exit(1);
});
```

**Step 3: Commit scheduler**

```bash
git add src/jobs/scheduler.ts src/index.ts
git commit -m "feat: add job scheduler with cron tasks"
```

---

## Phase 8: Frontend - Posts Management

### Task 18: Create Posts List Page

**Files:**
- Create: `nextjs-app/src/app/posts/page.tsx`
- Create: `nextjs-app/src/app/api/posts/route.ts`

**Step 1: Create posts API route**

```typescript
// src/app/api/posts/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const status = searchParams.get('status');
  const keyword = searchParams.get('keyword');
  const page = parseInt(searchParams.get('page') || '1');
  const limit = parseInt(searchParams.get('limit') || '20');

  try {
    const where: any = {};

    if (status) {
      where.status = status;
    }

    if (keyword) {
      where.OR = [
        { title: { contains: keyword } },
        { content: { contains: keyword } },
        { keywords: { contains: keyword } }
      ];
    }

    const [posts, total] = await Promise.all([
      prisma.post.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' }
      }),
      prisma.post.count({ where })
    ]);

    return NextResponse.json({
      data: posts,
      total,
      page,
      limit
    });
  } catch (error: any) {
    return NextResponse.json({
      error: 'Failed to fetch posts'
    }, { status: 500 });
  }
}
```

**Step 2: Create posts list page**

```typescript
// src/app/posts/page.tsx
'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';

export default function PostsPage() {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');

  useEffect(() => {
    fetchPosts();
  }, [status]);

  const fetchPosts = async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (status) params.append('status', status);

    const response = await fetch(`/api/posts?${params}`);
    const data = await response.json();
    setPosts(data.data || []);
    setLoading(false);
  };

  return (
    <div className="container mx-auto p-6">
      <h1 className="text-3xl font-bold mb-6">内容管理</h1>

      <div className="mb-4">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-4 py-2 border rounded"
        >
          <option value="">全部状态</option>
          <option value="pending">待处理</option>
          <option value="processing">处理中</option>
          <option value="ready">待发布</option>
          <option value="published">已发布</option>
          <option value="failed">失败</option>
        </select>
      </div>

      {loading ? (
        <div>加载中...</div>
      ) : (
        <div className="grid gap-4">
          {posts.map((post: any) => (
            <div key={post.id} className="bg-white p-4 rounded-lg shadow">
              <h3 className="text-xl font-semibold mb-2">{post.title}</h3>
              <p className="text-gray-600 mb-2">{post.content.substring(0, 100)}...</p>
              <div className="flex items-center justify-between">
                <span className={`px-2 py-1 rounded text-sm ${
                  post.status === 'published' ? 'bg-green-100 text-green-800' :
                  post.status === 'failed' ? 'bg-red-100 text-red-800' :
                  'bg-yellow-100 text-yellow-800'
                }`}>
                  {post.status}
                </span>
                <Link href={`/posts/${post.id}`} className="text-blue-600 hover:underline">
                  查看详情
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

**Step 3: Commit posts list**

```bash
git add src/app/posts/page.tsx src/app/api/posts/route.ts
git commit -m "feat: add posts list page with filtering"
```

---

## Phase 9: Testing and Deployment

### Task 19: Create Docker Compose Setup

**Files:**
- Create: `docker-compose.yml`
- Create: `nextjs-app/Dockerfile`
- Create: `backend-service/Dockerfile`

**Step 1: Create docker-compose.yml**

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
      COZE_API_TOKEN: ${COZE_API_TOKEN}
      COZE_WORKFLOW_ID: ${COZE_WORKFLOW_ID}
    depends_on:
      - postgres
    volumes:
      - ./storage:/app/storage

  backend:
    build: ./backend-service
    environment:
      DATABASE_URL: postgresql://redbook:your_password@postgres:5432/redbook
      PLAYWRIGHT_HEADLESS: "true"
    depends_on:
      - postgres
    volumes:
      - ./storage:/app/storage
      - ./logs:/app/logs

volumes:
  postgres_data:
```

**Step 2: Create Next.js Dockerfile**

```dockerfile
# nextjs-app/Dockerfile
FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY . .
RUN npx prisma generate
RUN npm run build

EXPOSE 3000

CMD ["npm", "start"]
```

**Step 3: Create backend Dockerfile**

```dockerfile
# backend-service/Dockerfile
FROM node:18

WORKDIR /app

RUN apt-get update && apt-get install -y \
    libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 \
    libcups2 libdrm2 libxkbcommon0 libxcomposite1 \
    libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2

COPY package*.json ./
RUN npm ci --only=production

COPY . .
RUN npx prisma generate
RUN npx playwright install chromium

CMD ["npm", "start"]
```

**Step 4: Commit Docker setup**

```bash
git add docker-compose.yml nextjs-app/Dockerfile backend-service/Dockerfile
git commit -m "feat: add Docker Compose deployment configuration"
```

### Task 20: Create README

**Files:**
- Create: `README.md`

**Step 1: Write README**

```markdown
# 小红书自动化发布系统

自动化系统，通过飞书多维表格管理内容，自动处理图片，并发布到小红书平台。

## 功能特性

- 前端页面触发 Coze 工作流
- 定时同步飞书多维表格数据
- 自动处理和优化图片
- 使用 Playwright 模拟登录发布到小红书
- 多账号管理和轮询发布

## 技术栈

- Frontend: Next.js 14, React 18, TypeScript, Tailwind CSS
- Backend: Node.js 18, TypeScript, Prisma ORM
- Database: PostgreSQL 14
- Browser Automation: Playwright
- Image Processing: Sharp

## 快速开始

### 开发环境

1. 安装依赖
```bash
cd nextjs-app && npm install
cd ../backend-service && npm install
```

2. 配置环境变量
```bash
cp nextjs-app/.env.example nextjs-app/.env.local
cp backend-service/.env.example backend-service/.env
```

3. 初始化数据库
```bash
cd nextjs-app
npx prisma migrate dev
npx prisma generate
```

4. 启动服务
```bash
# 终端 1: Next.js
cd nextjs-app && npm run dev

# 终端 2: Backend
cd backend-service && npm run dev
```

### 生产环境（Docker）

```bash
docker-compose up -d
```

## 使用说明

1. 访问 http://localhost:3000
2. 输入关键词和飞书 token 触发工作流
3. 系统自动同步、处理图片、发布到小红书

## 账号管理

首次使用需要添加小红书账号：

```bash
cd backend-service
npm run add-account
```

按提示在浏览器中登录小红书，系统会自动保存 Cookie。

## License

MIT
```

**Step 2: Commit README**

```bash
git add README.md
git commit -m "docs: add comprehensive README"
```

---

## Execution Complete

Plan complete and saved to `docs/plans/2026-02-26-xiaohongshu-automation-implementation.md`.

**Two execution options:**

**1. Subagent-Driven (this session)** - I dispatch fresh subagent per task, review between tasks, fast iteration

**2. Parallel Session (separate)** - Open new session with executing-plans, batch execution with checkpoints

**Which approach would you prefer?**

