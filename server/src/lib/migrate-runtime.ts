import { prisma } from './prisma';

interface ColumnInfo {
  name: string;
}

async function listColumns(table: string): Promise<Set<string>> {
  try {
    const rows = (await prisma.$queryRawUnsafe(`PRAGMA table_info(${table})`)) as ColumnInfo[];
    return new Set(rows.map((r) => r.name));
  } catch {
    return new Set();
  }
}

async function ensureColumn(table: string, column: string, ddl: string): Promise<void> {
  const cols = await listColumns(table);
  if (cols.size === 0) return; // table doesn't exist yet
  if (cols.has(column)) return;
  await prisma.$executeRawUnsafe(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  console.log(`[migrate] added ${table}.${column}`);
}

async function ensureProviderTable(): Promise<void> {
  // 老版本（1.0.6/1.0.7/1.0.8）建过的 ai_providers 没有 user_id 字段、PK 是 provider 单列
  // 这里需要：1) 不存在则按新结构建；2) 存在且缺 user_id 则重建
  const cols = await listColumns('ai_providers');
  if (cols.size === 0) {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE "ai_providers" (
        "user_id" INTEGER NOT NULL,
        "provider" TEXT NOT NULL,
        "name" TEXT NOT NULL DEFAULT '',
        "api_key" TEXT NOT NULL DEFAULT '',
        "api_secret" TEXT NOT NULL DEFAULT '',
        "endpoint" TEXT NOT NULL DEFAULT '',
        "extras" TEXT NOT NULL DEFAULT '{}',
        "is_hidden" INTEGER NOT NULL DEFAULT 0,
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("user_id", "provider")
      )
    `);
    await prisma.$executeRawUnsafe(`CREATE INDEX "ai_providers_user_id_idx" ON "ai_providers"("user_id")`);
    return;
  }
  if (!cols.has('user_id')) {
    console.log('[migrate] rebuilding ai_providers to add composite PK');
    await prisma.$executeRawUnsafe(`PRAGMA foreign_keys=OFF`);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE "new_ai_providers" (
        "user_id" INTEGER NOT NULL,
        "provider" TEXT NOT NULL,
        "name" TEXT NOT NULL DEFAULT '',
        "api_key" TEXT NOT NULL DEFAULT '',
        "api_secret" TEXT NOT NULL DEFAULT '',
        "endpoint" TEXT NOT NULL DEFAULT '',
        "extras" TEXT NOT NULL DEFAULT '{}',
        "is_hidden" INTEGER NOT NULL DEFAULT 0,
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("user_id", "provider")
      )
    `);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "new_ai_providers" (user_id, provider, name, api_key, api_secret, endpoint, extras, is_hidden, created_at, updated_at)
      SELECT 1, provider, name, api_key, api_secret, endpoint, extras, is_hidden, created_at, updated_at FROM "ai_providers"
    `);
    await prisma.$executeRawUnsafe(`DROP TABLE "ai_providers"`);
    await prisma.$executeRawUnsafe(`ALTER TABLE "new_ai_providers" RENAME TO "ai_providers"`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ai_providers_user_id_idx" ON "ai_providers"("user_id")`);
    await prisma.$executeRawUnsafe(`PRAGMA foreign_keys=ON`);
  }
}

async function backfillProviders(): Promise<void> {
  // 把 ai_models 里出现过的 provider 凭据汇聚成 ai_providers 行（user_id=1）
  const models = await prisma.aiModel.findMany({
    select: { userId: true, provider: true, apiKey: true, apiSecret: true, endpoint: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
  });
  const seen = new Set<string>();
  for (const m of models) {
    const key = `${m.userId}::${m.provider}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const existing = await prisma.aiProvider
      .findUnique({ where: { userId_provider: { userId: m.userId, provider: m.provider } } })
      .catch(() => null);
    if (existing && existing.apiKey) continue;
    await prisma.aiProvider.upsert({
      where: { userId_provider: { userId: m.userId, provider: m.provider } },
      update: {
        ...(m.apiKey && !existing?.apiKey ? { apiKey: m.apiKey } : {}),
        ...(m.apiSecret && !existing?.apiSecret ? { apiSecret: m.apiSecret } : {}),
        ...(m.endpoint && !existing?.endpoint ? { endpoint: m.endpoint } : {}),
      },
      create: {
        userId: m.userId,
        provider: m.provider,
        apiKey: m.apiKey || '',
        apiSecret: m.apiSecret || '',
        endpoint: m.endpoint || '',
      },
    });
  }
}

export async function runRuntimeMigrations(): Promise<void> {
  try {
    // 1.0.4 引入的列
    await ensureColumn('ai_models', 'model_type', `model_type TEXT NOT NULL DEFAULT 'llm'`);
    await ensureColumn('ai_models', 'capabilities', `capabilities TEXT NOT NULL DEFAULT '{}'`);
    await ensureColumn('ai_models', 'extras', `extras TEXT NOT NULL DEFAULT '{}'`);

    // 1.0.9 用户隔离：补 user_id 列（默认 1 = admin）
    await ensureColumn('redbook_notes', 'user_id', `user_id INTEGER NOT NULL DEFAULT 1`);
    await ensureColumn('social_accounts', 'user_id', `user_id INTEGER NOT NULL DEFAULT 1`);
    await ensureColumn('ai_models', 'user_id', `user_id INTEGER NOT NULL DEFAULT 1`);
    await ensureColumn('note_publish_logs', 'user_id', `user_id INTEGER NOT NULL DEFAULT 1`);

    // ai_providers 重建（如缺 user_id）
    await ensureProviderTable();

    // 汇聚 provider 凭据
    await backfillProviders();
  } catch (e) {
    console.error('[migrate] failed', e);
  }
}
