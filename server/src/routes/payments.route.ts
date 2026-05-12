import { Router, Request, Response } from 'express';
import { getUserId } from '../lib/auth-context';
import {
  SUBSCRIPTION_PLANS,
  createAlipayOrder,
  isAlipayConfigured,
  hasAlipayPublicKey,
  resolveActiveSubscription,
} from '../lib/alipay';

const router = Router();

// GET /api/payments/plans — 套餐列表
router.get('/plans', (_req, res) => {
  res.json({
    code: 200,
    message: 'ok',
    data: Object.values(SUBSCRIPTION_PLANS),
  });
});

// GET /api/payments/config — 当前支付配置状态（不暴露密钥）
router.get('/config', (_req, res) => {
  res.json({
    code: 200,
    message: 'ok',
    data: {
      configured: isAlipayConfigured(),
      hasAlipayPublicKey: hasAlipayPublicKey(),
      appId: (process.env.ALIPAY_APP_ID || '').slice(0, 8) + '...',
      sandbox: process.env.ALIPAY_SANDBOX === '1',
    },
  });
});

// GET /api/payments/me — 当前用户订阅状态
router.get('/me', async (req, res) => {
  try {
    const userId = getUserId(req);
    const sub = await resolveActiveSubscription(userId);
    const remainingDays = Math.max(0, Math.ceil((sub.expiresAt.getTime() - Date.now()) / 86400_000));
    res.json({
      code: 200,
      message: 'ok',
      data: {
        tier: sub.tier,
        expires_at: sub.expiresAt.toISOString(),
        remaining_days: remainingDays,
        is_expired: sub.tier === 'free',
      },
    });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '查询失败', data: null });
  }
});

// POST /api/payments/alipay/create — 创建支付宝订单
router.post('/alipay/create', async (req, res) => {
  try {
    const userId = getUserId(req);
    const { planKey, mode } = req.body as { planKey?: string; mode?: 'page' | 'wap' };
    if (!planKey) return res.json({ code: 4001, message: '请选择套餐', data: null });
    if (!isAlipayConfigured()) {
      return res.json({
        code: 5003,
        message: '支付宝未配置（缺少 APP_ID 或私钥）',
        data: null,
      });
    }
    const r = await createAlipayOrder({ planKey, userId, mode: mode || 'page' });
    res.json({
      code: 200,
      message: 'ok',
      data: {
        out_trade_no: r.outTradeNo,
        pay_html: r.payHtml,
        amount: r.amount,
        plan_name: r.planName,
      },
    });
  } catch (err) {
    console.error('[payments] alipay/create failed', err);
    res.json({ code: 5000, message: err instanceof Error ? err.message : '创建订单失败', data: null });
  }
});

// GET /api/payments/alipay/return — 用户付款后同步返回页（仅展示）
router.get('/alipay/return', async (req, res) => {
  // 同步回调不一定可信，最终状态以 /webhooks/payment 异步回调为准。
  // 这里只是 redirect 到前端订阅页，让前端轮询 /me 确认
  const target = `/subscription?paid=1&out_trade_no=${encodeURIComponent(String(req.query.out_trade_no || ''))}`;
  res.redirect(target);
});

export default router;
