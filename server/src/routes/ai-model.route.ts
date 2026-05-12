import { Router, Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import axios from 'axios';
import FormData from 'form-data';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import { getUserId } from '../lib/auth-context';
import { stripReasoning, joinOpenAIUrl } from '../lib/llm-text';
import { config } from '../config';

const router = Router();

// ── Capability catalog loader (cached) ─────────────────────────────
type ModelType = 'llm' | 'image' | 'video' | 'audio' | 'lipsync';
interface CatalogEntry {
  modelType: ModelType;
  provider: string;
  modelId: string;
  capabilities?: Record<string, unknown>;
}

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
      const raw = fs.readFileSync(p, 'utf8');
      catalogCache = JSON.parse(raw) as CatalogEntry[];
      return catalogCache;
    }
  }
  catalogCache = [];
  return catalogCache;
}

// ── Helpers ─────────────────────────────────────────────────────────
function parseJson<T>(s: string | undefined | null, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

function serializeModel(m: any) {
  return {
    ...m,
    capabilities: parseJson(m.capabilities, {}),
    extras: parseJson(m.extras, {}),
    config: parseJson(m.config, {}),
  };
}

function normalizeModelType(v: unknown): ModelType {
  const t = String(v ?? 'llm').toLowerCase();
  if (['llm', 'image', 'video', 'audio', 'lipsync'].includes(t)) return t as ModelType;
  return 'llm';
}

// ── Routes ──────────────────────────────────────────────────────────

// GET /api/ai-model — list, optional ?modelType=video
router.get('/', async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const filter: { userId: number; modelType?: string } = { userId };
  if (req.query.modelType) filter.modelType = String(req.query.modelType);
  const models = await prisma.aiModel.findMany({
    where: filter,
    orderBy: [{ modelType: 'asc' }, { provider: 'asc' }, { createdAt: 'desc' }],
  });
  res.json({ code: 200, message: 'ok', data: models.map(serializeModel) });
});

// GET /api/ai-model/catalog — return full capability catalog
router.get('/catalog', (_req: Request, res: Response) => {
  res.json({ code: 200, message: 'ok', data: loadCatalog() });
});

// GET /api/ai-model/catalog/lookup?modelType=video&provider=ark&modelId=doubao-...
router.get('/catalog/lookup', (req: Request, res: Response) => {
  const modelType = String(req.query.modelType || '');
  const provider = String(req.query.provider || '');
  const modelId = String(req.query.modelId || '');
  const found = loadCatalog().find(
    (e) => e.modelType === modelType && e.provider === provider && e.modelId === modelId,
  );
  res.json({ code: 200, message: 'ok', data: found || null });
});

// POST /api/ai-model/probe — verify API key via OpenAI-compatible /v1/models
router.post('/probe', async (req: Request, res: Response) => {
  const { endpoint, apiKey } = req.body as { endpoint?: string; apiKey?: string };
  if (!apiKey) {
    res.json({ code: 4001, message: '请填写 API Key', data: null });
    return;
  }
  const base = String(endpoint || '').replace(/\/+$/, '');
  if (!base) {
    res.json({ code: 4001, message: '请填写接口地址 (Endpoint)', data: null });
    return;
  }
  const url = joinOpenAIUrl(base, 'models');
  try {
    const r = await axios.get(url, {
      timeout: 15000,
      headers: { Authorization: `Bearer ${apiKey}` },
      validateStatus: () => true,
    });
    if (r.status >= 200 && r.status < 300) {
      const items = Array.isArray(r.data?.data) ? r.data.data : Array.isArray(r.data) ? r.data : [];
      const ids: string[] = items
        .map((it: any) => (typeof it === 'string' ? it : it?.id || it?.name))
        .filter(Boolean)
        .slice(0, 200);
      res.json({ code: 200, message: '探测成功', data: { url, status: r.status, modelIds: ids } });
      return;
    }
    res.json({
      code: 4002,
      message: `HTTP ${r.status}: ${typeof r.data === 'string' ? r.data.slice(0, 200) : JSON.stringify(r.data).slice(0, 200)}`,
      data: { url, status: r.status },
    });
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string };
    res.json({ code: 5000, message: `${e.code || ''} ${e.message || '请求失败'}`.trim(), data: { url } });
  }
});

// 视觉能力检测：model id / name 里包含这些关键词 = 多模态
const VISION_HINTS = ['vision', 'vl-', '-vl', '-vl-', 'gpt-4o', 'gpt-4-turbo', 'gpt-4.1', 'gpt-5', 'gemini', 'claude-3', 'claude-opus', 'claude-sonnet', 'qwen-vl', 'qwen2-vl', 'qwen2.5-vl', 'glm-4v', 'doubao-vision', 'doubao-1-5-vision', 'doubao-1.5-vision', 'minimax-vl', 'abab6.5', 'abab7', 'banana-2', 'pixtral', 'llava'];

function looksLikeVisionModel(m: { modelId?: string; name?: string }): boolean {
  const id = ((m.modelId || '') + ' ' + (m.name || '')).toLowerCase();
  return VISION_HINTS.some((h) => id.includes(h.toLowerCase()));
}

// POST /api/ai-model/image-to-prompt — 用 LLM 反推图片提示词
router.post('/image-to-prompt', async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const { imageUrl, modelId, style } = req.body as {
    imageUrl?: string;
    modelId?: number;
    style?: string;
  };
  if (!imageUrl) {
    res.json({ code: 4001, message: '请提供 imageUrl', data: null });
    return;
  }

  // 选模型：指定 modelId 优先；否则按"视觉模型优先"策略挑
  let chosen: any = null;
  if (modelId) {
    const c = await prisma.aiModel.findUnique({ where: { id: modelId } });
    if (c && c.userId === userId) chosen = c;
  }
  if (!chosen) {
    const llms = await prisma.aiModel.findMany({
      where: { userId, modelType: 'llm', isEnabled: true },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
    // 优先视觉模型，再回落任一 LLM
    chosen = llms.find(looksLikeVisionModel) || llms[0] || null;
  }
  if (!chosen) {
    res.json({ code: 4040, message: '尚未配置可用的 LLM 模型，无法反推', data: null });
    return;
  }
  if (!looksLikeVisionModel(chosen)) {
    res.json({
      code: 4042,
      message:
        `当前选用的「${chosen.name}」是纯文本模型，看不到图片。请到「模型管理」添加一个多模态模型并设为默认，例如：` +
        ` gpt-4o-mini / gpt-4o / doubao-1-5-vision-pro-32k-250115 / MiniMax-VL-01 / qwen-vl-max / glm-4v`,
      data: { usedModel: { id: chosen.id, name: chosen.name, modelId: chosen.modelId } },
    });
    return;
  }

  // provider 凭据：优先 AiProvider 表，回落到 AiModel 行
  const prov = await prisma.aiProvider.findUnique({
    where: { userId_provider: { userId, provider: chosen.provider } },
  });
  const apiKey = prov?.apiKey || chosen.apiKey || '';
  const endpoint = (prov?.endpoint || chosen.endpoint || '').replace(/\/+$/, '');
  if (!apiKey) {
    res.json({ code: 4041, message: `${chosen.provider} 未配置 API Key`, data: null });
    return;
  }
  if (!endpoint) {
    res.json({ code: 4041, message: `${chosen.provider} 未配置接口地址`, data: null });
    return;
  }

  const url = joinOpenAIUrl(endpoint, 'chat/completions');
  const promptText =
    style === 'tag'
      ? '请用英文 Danbooru 风格的关键词标签描述这张图片，逗号分隔，按主体/视角/光照/风格/细节排列，不要写完整句子。'
      : '请把这张图片描述成可直接用于文生图模型的中文提示词：包含主体、场景、光线、色调、视角、风格、细节，输出一段流畅的描述（不要分点）。';

  try {
    const r = await axios.post(
      url,
      {
        model: chosen.modelId || chosen.name,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: promptText },
              { type: 'image_url', image_url: { url: imageUrl } },
            ],
          },
        ],
        temperature: 0.6,
        max_tokens: 4096,
      },
      {
        timeout: 90000,
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        validateStatus: () => true,
      },
    );
    if (r.status < 200 || r.status >= 300) {
      const body = typeof r.data === 'string' ? r.data.slice(0, 400) : JSON.stringify(r.data).slice(0, 400);
      res.json({ code: 4002, message: `HTTP ${r.status}: ${body}`, data: null });
      return;
    }
    const content = r.data?.choices?.[0]?.message?.content;
    let raw = '';
    if (typeof content === 'string') raw = content;
    else if (Array.isArray(content)) {
      raw = content.map((p: any) => (typeof p === 'string' ? p : p?.text || '')).join('');
    }
    const prompt = stripReasoning(raw);
    if (!prompt) {
      res.json({
        code: 4003,
        message: '模型只返回了思考过程，建议换非推理模型（如 gpt-4o-mini / doubao-vision / abab6.5s-chat）',
        data: null,
      });
      return;
    }
    res.json({
      code: 200,
      message: 'ok',
      data: {
        prompt: prompt.trim(),
        usedModel: { id: chosen.id, name: chosen.name, provider: chosen.provider, modelId: chosen.modelId },
      },
    });
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string };
    res.json({ code: 5000, message: `${e.code || ''} ${e.message || '请求失败'}`.trim(), data: null });
  }
});

// ── Voice cloning (MiniMax) ─────────────────────────────────────────

interface ClonedVoice {
  voiceId: string;
  name: string;
  provider: string;
  createdAt: string;
}

interface ProviderExtras {
  clonedVoices?: ClonedVoice[];
}

const voiceUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(config.uploadDir, 'voice-samples');
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || '.mp3';
      cb(null, `sample-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
    },
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
});

// GET /api/ai-model/voices — 返回该用户保存的克隆音色（按 provider 分组）
router.get('/voices', async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const provider = req.query.provider ? String(req.query.provider) : undefined;
  const list = await prisma.aiProvider.findMany({
    where: { userId, ...(provider ? { provider } : {}) },
  });
  const voices: ClonedVoice[] = [];
  for (const p of list) {
    const ex = parseJson<ProviderExtras>(p.extras, {});
    if (Array.isArray(ex.clonedVoices)) {
      voices.push(...ex.clonedVoices.map((v) => ({ ...v, provider: p.provider })));
    }
  }
  res.json({ code: 200, message: 'ok', data: voices });
});

// DELETE /api/ai-model/voices/:provider/:voiceId — 删除一个保存的克隆音色
router.delete('/voices/:provider/:voiceId', async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const { provider, voiceId } = req.params;
  const rec = await prisma.aiProvider.findUnique({
    where: { userId_provider: { userId, provider } },
  });
  if (!rec) {
    res.json({ code: 200, message: 'ok', data: null });
    return;
  }
  const ex = parseJson<ProviderExtras>(rec.extras, {});
  ex.clonedVoices = (ex.clonedVoices || []).filter((v) => v.voiceId !== voiceId);
  await prisma.aiProvider.update({
    where: { userId_provider: { userId, provider } },
    data: { extras: JSON.stringify(ex) },
  });
  res.json({ code: 200, message: '已删除', data: null });
});

// POST /api/ai-model/voice-clone — 上传音频并克隆音色（目前只支持 minimax）
router.post('/voice-clone', voiceUpload.single('file'), async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const { provider = 'minimax', voiceName, voiceId: customVoiceId } = req.body as Record<string, string>;

    if (provider !== 'minimax') {
      res.json({ code: 4001, message: '目前只支持 MiniMax 音色克隆', data: null });
      return;
    }
    if (!req.file) {
      res.json({ code: 4001, message: '请上传音频文件（10秒-5分钟，mp3/m4a/wav）', data: null });
      return;
    }

    const prov = await prisma.aiProvider.findUnique({
      where: { userId_provider: { userId, provider } },
    });
    const apiKey = prov?.apiKey;
    if (!apiKey) {
      res.json({ code: 4002, message: 'MiniMax 未配置 API Key，请到 模型管理 → MiniMax → 连接 先填写', data: null });
      return;
    }
    const baseHost = (prov?.endpoint || 'https://api.minimaxi.com/v1').replace(/\/v1\/?$/, '').replace(/\/+$/, '');

    // 1) 上传音频到 MiniMax
    const fileBuf = fs.readFileSync(req.file.path);
    const fd = new FormData();
    fd.append('purpose', 'voice_clone');
    fd.append('file', fileBuf, { filename: path.basename(req.file.originalname || req.file.filename) });
    const upRes = await axios.post(`${baseHost}/v1/files/upload`, fd, {
      headers: { Authorization: `Bearer ${apiKey}`, ...fd.getHeaders() },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      timeout: 60000,
      validateStatus: () => true,
    });
    if (upRes.status < 200 || upRes.status >= 300) {
      res.json({
        code: 4002,
        message: `MiniMax 上传失败 HTTP ${upRes.status}: ${JSON.stringify(upRes.data).slice(0, 300)}`,
        data: null,
      });
      return;
    }
    const fileId: number | string | undefined = upRes.data?.file?.file_id;
    if (!fileId) {
      res.json({ code: 4002, message: 'MiniMax 未返回 file_id: ' + JSON.stringify(upRes.data).slice(0, 300), data: null });
      return;
    }

    // 2) 调用 voice_clone
    const finalVoiceId = (customVoiceId && customVoiceId.trim()) || `usr_${userId}_${Date.now()}`;
    if (!/^[a-zA-Z0-9_]+$/.test(finalVoiceId)) {
      res.json({ code: 4001, message: 'voiceId 只能包含字母/数字/下划线', data: null });
      return;
    }
    const cloneRes = await axios.post(
      `${baseHost}/v1/voice_clone`,
      {
        file_id: fileId,
        voice_id: finalVoiceId,
        text: '你好，这是我的声音克隆测试。',
        model: 'speech-02-hd',
      },
      {
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        timeout: 60000,
        validateStatus: () => true,
      },
    );
    if (cloneRes.status < 200 || cloneRes.status >= 300) {
      res.json({
        code: 4002,
        message: `MiniMax 克隆失败 HTTP ${cloneRes.status}: ${JSON.stringify(cloneRes.data).slice(0, 300)}`,
        data: null,
      });
      return;
    }
    const baseResp = cloneRes.data?.base_resp;
    if (baseResp && baseResp.status_code !== 0) {
      res.json({
        code: 4002,
        message: `MiniMax 克隆业务错误 ${baseResp.status_code}: ${baseResp.status_msg}`,
        data: null,
      });
      return;
    }

    // 3) 保存到 AiProvider.extras.clonedVoices
    const ex: ProviderExtras = prov ? parseJson(prov.extras, {}) : {};
    ex.clonedVoices = ex.clonedVoices || [];
    ex.clonedVoices.push({
      voiceId: finalVoiceId,
      name: voiceName?.trim() || `我的声音 ${ex.clonedVoices.length + 1}`,
      provider,
      createdAt: new Date().toISOString(),
    });
    await prisma.aiProvider.upsert({
      where: { userId_provider: { userId, provider } },
      update: { extras: JSON.stringify(ex) },
      create: {
        userId,
        provider,
        apiKey: '',
        extras: JSON.stringify(ex),
      },
    });

    // 清掉本地缓存文件（已传到 MiniMax）
    try { fs.unlinkSync(req.file.path); } catch {}

    res.json({
      code: 200,
      message: '克隆成功',
      data: {
        voiceId: finalVoiceId,
        name: ex.clonedVoices[ex.clonedVoices.length - 1].name,
        provider,
        demoUrl: cloneRes.data?.demo_audio || cloneRes.data?.demo_url,
      },
    });
  } catch (err) {
    const e = err as { message?: string };
    res.json({ code: 5000, message: e.message || '克隆失败', data: null });
  }
});

// POST /api/ai-model — create
router.post('/', async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const body = req.body as Record<string, unknown>;
  const name = body.name as string | undefined;
  if (!name) {
    res.json({ code: 4001, message: '名称不能为空', data: null });
    return;
  }
  const modelType = normalizeModelType(body.modelType);
  if (body.isDefault) {
    await prisma.aiModel.updateMany({ where: { userId, modelType }, data: { isDefault: false } });
  }
  const model = await prisma.aiModel.create({
    data: {
      userId,
      name,
      modelType,
      provider: (body.provider as string) || 'openai',
      modelId: (body.modelId as string) || '',
      apiKey: (body.apiKey as string) || '',
      apiSecret: (body.apiSecret as string) || '',
      endpoint: (body.endpoint as string) || '',
      capabilities: body.capabilities ? JSON.stringify(body.capabilities) : '{}',
      extras: body.extras ? JSON.stringify(body.extras) : '{}',
      isDefault: !!body.isDefault,
      isEnabled: body.isEnabled !== false,
      config: body.config ? JSON.stringify(body.config) : '{}',
    },
  });
  res.json({ code: 200, message: '创建成功', data: serializeModel(model) });
});

// PUT /api/ai-model/:id — update
router.put('/:id', async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const id = parseInt(req.params.id, 10);
  const body = req.body as Record<string, unknown>;
  const existing = await prisma.aiModel.findUnique({ where: { id } });
  if (!existing || existing.userId !== userId) {
    res.json({ code: 4004, message: '模型不存在', data: null });
    return;
  }
  const nextType =
    body.modelType !== undefined ? normalizeModelType(body.modelType) : (existing.modelType as ModelType);
  if (body.isDefault) {
    await prisma.aiModel.updateMany({
      where: { userId, id: { not: id }, modelType: nextType },
      data: { isDefault: false },
    });
  }
  const data: Record<string, unknown> = {};
  if (body.name !== undefined) data.name = body.name;
  if (body.modelType !== undefined) data.modelType = nextType;
  if (body.provider !== undefined) data.provider = body.provider;
  if (body.modelId !== undefined) data.modelId = body.modelId;
  if (body.apiKey !== undefined) data.apiKey = body.apiKey;
  if (body.apiSecret !== undefined) data.apiSecret = body.apiSecret;
  if (body.endpoint !== undefined) data.endpoint = body.endpoint;
  if (body.capabilities !== undefined) data.capabilities = JSON.stringify(body.capabilities);
  if (body.extras !== undefined) data.extras = JSON.stringify(body.extras);
  if (body.isDefault !== undefined) data.isDefault = !!body.isDefault;
  if (body.isEnabled !== undefined) data.isEnabled = body.isEnabled !== false;
  if (body.config !== undefined) data.config = JSON.stringify(body.config);

  const model = await prisma.aiModel.update({ where: { id }, data });
  res.json({ code: 200, message: '更新成功', data: serializeModel(model) });
});

// DELETE /api/ai-model/:id
router.delete('/:id', async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const id = parseInt(req.params.id, 10);
  const existing = await prisma.aiModel.findUnique({ where: { id } });
  if (!existing || existing.userId !== userId) {
    res.json({ code: 4004, message: '模型不存在', data: null });
    return;
  }
  await prisma.aiModel.delete({ where: { id } });
  res.json({ code: 200, message: '删除成功', data: null });
});

export default router;
