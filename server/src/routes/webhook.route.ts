import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import fs from 'fs';
import { verifyNotify, activateSubscription } from '../lib/alipay';

function logToFile(data: unknown) {
  const line = new Date().toISOString() + ' ' + JSON.stringify(data) + '\n';
  fs.appendFileSync('./webhook-debug.log', line);
}

const router = Router();

// appid + appkey 鉴权中间件
// 优先读 header，fallback 读 query 参数（兼容 Coze 等不支持自定义 header 的平台）
function webhookAuth(req: Request, res: Response, next: () => void) {
  const appid  = (req.headers['appid']  as string) || (req.query.appid  as string) || '';
  const appkey = (req.headers['appkey'] as string) || (req.query.appkey as string) || '';

  const expectedId  = process.env.WEBHOOK_APP_ID  || '';
  const expectedKey = process.env.WEBHOOK_APP_KEY || '';

  if (!expectedId || !expectedKey) {
    res.json({ code: 5000, message: 'Webhook鉴权未配置，请设置WEBHOOK_APP_ID和WEBHOOK_APP_KEY', data: null });
    return;
  }
  if (appid !== expectedId || appkey !== expectedKey) {
    res.status(401).json({ code: 4003, message: 'appid或appkey无效', data: null });
    return;
  }
  next();
}

/**
 * POST /api/webhook/redbook
 * 接收 Coze 工作流推送的小红书笔记数据，写入数据库
 * 支持单条对象或数组批量写入
 *
 * Headers:
 *   appid: <WEBHOOK_APP_ID>
 *   appkey: <WEBHOOK_APP_KEY>
 *
 * Body 字段（单条或数组）：
 *   noteUrl        笔记链接 (唯一键，重复则更新)
 *   title          标题
 *   nickname       博主昵称
 *   imageUrl       封面图片URL
 *   desc           原文案
 *   likedCount     点赞数
 *   collectedCount 收藏数
 *   commentCount   评论数
 *   shareCount     转发数
 *   gImage         二创图片
 *   gxWenan        文案改写
 *   fxWenan        文案分析
 *   createTime     创建时间
 */
router.post('/redbook', webhookAuth, async (req: Request, res: Response) => {
  try {
    const rawBody = req.body;
    console.log('[webhook] raw body:', JSON.stringify(rawBody, null, 2));
    logToFile({ step: 'raw', body: rawBody });

    // Coze APIPostUtil 把真实数据放在 body 字段（JSON字符串），每项有 fields 包裹
    // 格式: { body: "[{\"fields\":{...}}]", headers: "...", url: "..." }
    let items: Record<string, unknown>[];
    if (rawBody.body && typeof rawBody.body === 'string') {
      console.log('step1 rawBody.body:', typeof rawBody.body);
      console.log('step1 value length:', rawBody.body.length);
      console.log('step1 first 200 chars:', JSON.stringify(rawBody.body.slice(0, 200), null, 2));

      let parsed: unknown;
      try { parsed = JSON.parse(rawBody.body); } catch { parsed = []; }
      const arr = Array.isArray(parsed) ? parsed : [parsed];

      console.log('step2 parsed body:', JSON.stringify(arr, null, 2));

      items = arr.map((i: unknown) => {
        const obj = i as Record<string, unknown>;
        console.log('step3 item:', JSON.stringify(obj, null, 2));
        return (obj.fields && typeof obj.fields === 'object')
          ? obj.fields as Record<string, unknown>
          : obj;
      });

      console.log('step4 final fields:', JSON.stringify(items, null, 2));
      logToFile({ step: 'items', items });
    } else {
      // 直接发的数组或对象，但每项可能还有 fields 包裹
      const arr = Array.isArray(rawBody) ? rawBody : [rawBody];
      items = arr.map((i: unknown) => {
        const obj = i as Record<string, unknown>;
        return (obj.fields && typeof obj.fields === 'object')
          ? obj.fields as Record<string, unknown>
          : obj;
      });
      logToFile({ step: 'fallback', items });
    }

    if (items.length === 0) {
      res.json({ code: 4001, message: '数据不能为空', data: null });
      return;
    }
    if (items.length > 200) {
      res.json({ code: 4001, message: '单次最多写入200条', data: null });
      return;
    }

    const results = { created: 0, updated: 0, failed: 0, errors: [] as string[] };

    for (const item of items) {
      const noteUrl = String(item.noteUrl || item.note_url || '').trim();
      if (!noteUrl) {
        results.failed++;
        results.errors.push('缺少 noteUrl 字段');
        continue;
      }

      const data = {
        title:          String(item.title          ?? ''),
        nickname:       String(item.nickname        ?? ''),
        imageUrl:       (() => {
          const raw = item.imageUrl ?? item.image_url ?? '';
          if (Array.isArray(raw)) {
            const urls = (raw as Record<string, unknown>[])
              .map(img => String(img.urlDefault || img.url || ''))
              .filter(Boolean);
            return JSON.stringify(urls);
          }
          return String(raw);
        })(),
        desc:           String(item.desc            ?? ''),
        likedCount:     Number(item.likedCount      ?? item.liked_count     ?? 0),
        collectedCount: Number(item.collectedCount  ?? item.collected_count ?? 0),
        commentCount:   Number(item.commentCount    ?? item.comment_count   ?? 0),
        shareCount:     Number(item.shareCount      ?? item.share_count     ?? 0),
        gImage:         (() => {
          const g = item.gImage ?? item.g_image ?? '';
          if (Array.isArray(g)) return JSON.stringify(g.map((i: unknown) => typeof i === 'string' ? i : ((i as Record<string,unknown>)?.url || '')).filter(Boolean));
          return String(g);
        })(),
        gxWenan:        String(item.gxWenan         ?? item.gx_wenan ?? ''),
        fxWenan:        String(item.fxWenan         ?? item.fx_wenan ?? ''),
        prompt:         String(item.prompt          ?? ''),
        createTime:     String(item.createTime      ?? item.create_time ?? ''),
      };

      try {
        // Webhook 写入归到 admin（user_id=1），后续由 admin 在 UI 编辑/分发
        const userId = 1;
        const existing = await prisma.redBookNote.findUnique({
          where: { userId_noteUrl: { userId, noteUrl } },
        });
        if (existing) {
          await prisma.redBookNote.update({
            where: { userId_noteUrl: { userId, noteUrl } },
            data,
          });
          results.updated++;
        } else {
          await prisma.redBookNote.create({ data: { userId, noteUrl, ...data } });
          results.created++;
        }
      } catch (err) {
        results.failed++;
        results.errors.push(`${noteUrl}: ${err instanceof Error ? err.message : '写入失败'}`);
      }
    }

    res.json({
      code: 200,
      message: `写入完成：新增${results.created}条，更新${results.updated}条，失败${results.failed}条`,
      data: results,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '服务器内部错误';
    console.error('Webhook error:', msg);
    res.status(500).json({ code: 5000, message: msg, data: null });
  }
});

/**
 * GET /api/webhook/redbook
 * 查询已写入的笔记（分页）
 *
 * Query: page, size, nickname, keyword
 */
router.get('/redbook', webhookAuth, async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const size = Math.min(100, Math.max(1, parseInt(String(req.query.size || '20'), 10)));
    const nickname = req.query.nickname ? String(req.query.nickname) : undefined;
    const keyword  = req.query.keyword  ? String(req.query.keyword)  : undefined;

    // 老 webhook 路由读所有 admin 名下的笔记（webhook 写入也归 admin）
    const where: Record<string, unknown> = { userId: 1 };
    if (nickname) where.nickname = { contains: nickname };
    if (keyword) {
      where.OR = [
        { title:    { contains: keyword } },
        { desc:     { contains: keyword } },
        { nickname: { contains: keyword } },
      ];
    }

    const [records, total] = await Promise.all([
      prisma.redBookNote.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * size,
        take: size,
      }),
      prisma.redBookNote.count({ where }),
    ]);

    res.json({
      code: 200,
      message: '操作成功',
      data: { records, total, size, current: page, pages: Math.ceil(total / size) },
    });
  } catch (err) {
    res.status(500).json({ code: 5000, message: err instanceof Error ? err.message : '查询失败', data: null });
  }
});

// ── POST /api/webhook/payment — 支付宝异步回调（生产 URL 配在 alipay 商户后台）─────
// 支付宝以 application/x-www-form-urlencoded 推送，必须返回纯文本 "success" 否则会一直重试
router.post('/payment', async (req: Request, res: Response) => {
  // express 默认 urlencoded 不一定开。这里兜底从 raw body 解一遍。
  let params: Record<string, string> = (req.body && typeof req.body === 'object' && !Array.isArray(req.body))
    ? (req.body as Record<string, string>) : {};

  // 兼容 query / body 混合
  for (const [k, v] of Object.entries(req.query)) {
    if (!params[k] && typeof v === 'string') params[k] = v;
  }

  logToFile({ type: 'alipay-webhook', params });

  // 验签
  const okSign = verifyNotify(params);
  if (!okSign) {
    console.error('[webhook/payment] sign verify FAILED', params);
    return res.status(400).send('fail');
  }

  // 只处理交易成功
  const tradeStatus = params.trade_status;
  if (tradeStatus !== 'TRADE_SUCCESS' && tradeStatus !== 'TRADE_FINISHED') {
    console.log('[webhook/payment] ignore trade_status:', tradeStatus);
    return res.status(200).send('success');
  }

  try {
    const raw = decodeURIComponent(params.passback_params || '');
    const pb = raw ? JSON.parse(raw) as { user_id: number; tier: 'vip' | 'svip' | 'trial'; duration_days: number } : null;
    if (!pb || !pb.user_id || !pb.tier || !pb.duration_days) {
      console.error('[webhook/payment] bad passback_params', params.passback_params);
      return res.status(200).send('success'); // 必须返回 success 避免重试
    }
    const amount = parseFloat(params.total_amount || '0');
    const result = await activateSubscription({
      userId: pb.user_id,
      tier: pb.tier,
      durationDays: pb.duration_days,
      paymentRef: params.out_trade_no,
      amount,
      source: 'alipay',
    });
    console.log(`[webhook/payment] ${result.created ? 'activated' : 'duplicate-skip'} user=${pb.user_id} tier=${pb.tier} expires=${result.expiresAt.toISOString()}`);
    res.status(200).send('success');
  } catch (err) {
    console.error('[webhook/payment] activate failed', err);
    res.status(200).send('success'); // 仍要返回 success，否则支付宝一直重试；通过 log 排查
  }
});

export default router;
