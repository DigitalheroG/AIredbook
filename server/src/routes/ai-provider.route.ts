import { Router, Request, Response } from 'express';
import axios from 'axios';
import { prisma } from '../lib/prisma';
import { getUserId } from '../lib/auth-context';
import { joinOpenAIUrl } from '../lib/llm-text';

const router = Router();

function parseJson<T>(s: string | undefined | null, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

function serializeProvider(p: any) {
  return {
    ...p,
    extras: parseJson(p.extras, {}),
  };
}

// GET /api/ai-provider — list this user's providers
router.get('/', async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const list = await prisma.aiProvider.findMany({
    where: { userId },
    orderBy: { provider: 'asc' },
  });
  res.json({ code: 200, message: 'ok', data: list.map(serializeProvider) });
});

// PUT /api/ai-provider/:provider — upsert
router.put('/:provider', async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const provider = req.params.provider;
  const body = req.body as Record<string, unknown>;
  const data = {
    name: (body.name as string) ?? undefined,
    apiKey: (body.apiKey as string) ?? undefined,
    apiSecret: (body.apiSecret as string) ?? undefined,
    endpoint: (body.endpoint as string) ?? undefined,
    extras: body.extras !== undefined ? JSON.stringify(body.extras) : undefined,
    isHidden: body.isHidden !== undefined ? !!body.isHidden : undefined,
  };
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) if (v !== undefined) cleaned[k] = v;

  const result = await prisma.aiProvider.upsert({
    where: { userId_provider: { userId, provider } },
    update: cleaned,
    create: {
      userId,
      provider,
      name: (body.name as string) || provider,
      apiKey: (body.apiKey as string) || '',
      apiSecret: (body.apiSecret as string) || '',
      endpoint: (body.endpoint as string) || '',
      extras: body.extras ? JSON.stringify(body.extras) : '{}',
      isHidden: !!body.isHidden,
    },
  });

  // 同步把同用户、同 provider 下所有 AiModel 行的凭据更新（向后兼容）
  if (cleaned.apiKey !== undefined || cleaned.apiSecret !== undefined || cleaned.endpoint !== undefined) {
    await prisma.aiModel.updateMany({
      where: { userId, provider },
      data: {
        ...(cleaned.apiKey !== undefined ? { apiKey: cleaned.apiKey as string } : {}),
        ...(cleaned.apiSecret !== undefined ? { apiSecret: cleaned.apiSecret as string } : {}),
        ...(cleaned.endpoint !== undefined ? { endpoint: cleaned.endpoint as string } : {}),
      },
    });
  }

  res.json({ code: 200, message: 'ok', data: serializeProvider(result) });
});

// DELETE /api/ai-provider/:provider
router.delete('/:provider', async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const provider = req.params.provider;
  await prisma.aiProvider
    .delete({ where: { userId_provider: { userId, provider } } })
    .catch(() => null);
  res.json({ code: 200, message: 'ok', data: null });
});

// POST /api/ai-provider/:provider/test — 测试连接
router.post('/:provider/test', async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const provider = req.params.provider;
  const rec = await prisma.aiProvider.findUnique({
    where: { userId_provider: { userId, provider } },
  });
  const endpoint = (req.body?.endpoint as string) || rec?.endpoint || '';
  const apiKey = (req.body?.apiKey as string) || rec?.apiKey || '';

  if (!apiKey) {
    res.json({ code: 4001, message: '该厂商未配置 API Key', data: null });
    return;
  }
  if (!endpoint) {
    res.json({ code: 4001, message: '该厂商未配置接口地址', data: null });
    return;
  }
  const base = endpoint.replace(/\/+$/, '');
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
      res.json({ code: 200, message: '测试成功', data: { url, status: r.status, modelIds: ids } });
      return;
    }
    res.json({
      code: 4002,
      message: `HTTP ${r.status}`,
      data: {
        url,
        status: r.status,
        body: typeof r.data === 'string' ? r.data.slice(0, 300) : JSON.stringify(r.data).slice(0, 300),
      },
    });
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string };
    res.json({ code: 5000, message: `${e.code || ''} ${e.message || '请求失败'}`.trim(), data: { url } });
  }
});

export default router;
