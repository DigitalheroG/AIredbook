import path from 'path';
import fs from 'fs';
import { prisma } from './prisma';

type ModelType = 'llm' | 'image' | 'video' | 'audio' | 'lipsync';

interface CatalogEntry {
  modelType: ModelType;
  provider: string;
  modelId: string;
  capabilities?: Record<string, unknown>;
}

// Provider 默认 endpoint / 显示名（与前端 PROVIDER_INFO 保持一致）
const PROVIDER_DEFAULTS: Record<string, { name: string; endpoint?: string }> = {
  ark:         { name: '火山方舟（豆包）',   endpoint: 'https://ark.cn-beijing.volces.com/api/v3' },
  bailian:     { name: '阿里云百炼',          endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  fal:         { name: 'fal.ai',              endpoint: 'https://fal.run' },
  google:      { name: 'Google AI Studio',    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  minimax:     { name: 'MiniMax 海螺',         endpoint: 'https://api.minimaxi.com/v1' },
  vidu:        { name: 'Vidu',                endpoint: 'https://api.vidu.cn/ent/v2' },
  openai:      { name: 'OpenAI',              endpoint: 'https://api.openai.com/v1' },
  zhipu:       { name: '智谱 AI',             endpoint: 'https://open.bigmodel.cn/api/paas/v4' },
  deepseek:    { name: 'DeepSeek',            endpoint: 'https://api.deepseek.com/v1' },
  moonshot:    { name: '月之暗面 Kimi',        endpoint: 'https://api.moonshot.cn/v1' },
  volcengine:  { name: '火山引擎视觉' },
  siliconflow: { name: '硅基流动',            endpoint: 'https://api.siliconflow.cn/v1' },
  xiangong:    { name: '现工 ComfyUI',         endpoint: 'https://api.xiangong.ai/v1' },
  custom:      { name: '自定义' },
};

let catalogCache: CatalogEntry[] | null = null;
function loadCatalog(): CatalogEntry[] {
  if (catalogCache) return catalogCache;
  const candidates = [
    path.resolve(__dirname, '../../data/capabilities.json'),
    path.resolve(__dirname, '../data/capabilities.json'),
    path.resolve(process.cwd(), 'src/data/capabilities.json'),
    path.resolve(process.cwd(), 'data/capabilities.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      catalogCache = JSON.parse(fs.readFileSync(p, 'utf8')) as CatalogEntry[];
      return catalogCache;
    }
  }
  catalogCache = [];
  return catalogCache;
}

// 给 catalog 里每个 modelId 自动生成显示名："doubao-seed-1-8-251228" → "Doubao Seed 1-8-251228"
function prettifyName(modelId: string): string {
  const last = modelId.split('/').pop() || modelId;
  return last
    .replace(/\.(safetensors|gguf|bin)$/i, '')
    .split(/[-_]/)
    .map((w) => (w.length === 0 ? '' : w[0].toUpperCase() + w.slice(1)))
    .join(' ')
    .trim() || modelId;
}

/**
 * 给指定 userId 把 catalog 里所有 (provider, modelType, modelId) 都批量写成 AiModel 行，
 * 默认 isEnabled=false。已存在的不动。
 * 同时给每个 provider upsert 一行 AiProvider（空 Key，让 UI 显示完整厂商列表）。
 */
export async function seedCatalogForUser(userId: number): Promise<{ providersAdded: number; modelsAdded: number; modelsSkipped: number }> {
  const catalog = loadCatalog();
  if (catalog.length === 0) return { providersAdded: 0, modelsAdded: 0, modelsSkipped: 0 };

  // 1. providers
  const providerKeys = Array.from(new Set(catalog.map((e) => e.provider)));
  let providersAdded = 0;
  for (const provider of providerKeys) {
    const info = PROVIDER_DEFAULTS[provider] || { name: provider };
    const existing = await prisma.aiProvider.findUnique({
      where: { userId_provider: { userId, provider } },
    });
    if (!existing) {
      await prisma.aiProvider.create({
        data: {
          userId,
          provider,
          name: info.name,
          endpoint: info.endpoint || '',
          apiKey: '',
        },
      });
      providersAdded++;
    }
  }

  // 2. models — 用单次 findMany 拉出该 user 已有的 model（性能优于循环 findFirst）
  const existing = await prisma.aiModel.findMany({
    where: { userId },
    select: { provider: true, modelType: true, modelId: true },
  });
  const existsKey = new Set(existing.map((m) => `${m.provider}::${m.modelType}::${m.modelId}`));

  let modelsAdded = 0;
  let modelsSkipped = 0;
  for (const e of catalog) {
    const k = `${e.provider}::${e.modelType}::${e.modelId}`;
    if (existsKey.has(k)) {
      modelsSkipped++;
      continue;
    }
    await prisma.aiModel.create({
      data: {
        userId,
        provider: e.provider,
        modelType: e.modelType,
        modelId: e.modelId,
        name: prettifyName(e.modelId),
        capabilities: JSON.stringify(e.capabilities || {}),
        isDefault: false,
        isEnabled: false,
      },
    });
    modelsAdded++;
  }

  return { providersAdded, modelsAdded, modelsSkipped };
}

/**
 * 启动时给所有用户补 catalog 模型（idempotent，已存在的跳过）
 */
export async function seedCatalogForAllUsers(): Promise<void> {
  const users = await prisma.user.findMany({ select: { id: true, username: true } });
  for (const u of users) {
    try {
      const r = await seedCatalogForUser(u.id);
      if (r.modelsAdded > 0 || r.providersAdded > 0) {
        console.log(
          `[seed-catalog] user=${u.username} +${r.providersAdded} providers, +${r.modelsAdded} models (${r.modelsSkipped} skipped)`,
        );
      }
    } catch (e) {
      console.error(`[seed-catalog] user=${u.username} failed:`, e);
    }
  }
}
