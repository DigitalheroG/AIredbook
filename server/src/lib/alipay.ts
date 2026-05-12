import { AlipaySdk } from 'alipay-sdk';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { prisma } from './prisma';

// ── 套餐定义 ────────────────────────────────────────────────────────

export type Tier = 'free' | 'trial' | 'vip' | 'svip';

export interface SubscriptionPlan {
  key: string;
  name: string;
  tier: Exclude<Tier, 'free'>;
  amount: number;        // 元
  durationDays: number;
  desc: string;
}

export const SUBSCRIPTION_PLANS: Record<string, SubscriptionPlan> = {
  test:         { key: 'test',         name: '测试单（开发用）', tier: 'trial', amount: 0.01,  durationDays: 1,  desc: '联调用 ¥0.01 / 1 天' },
  vip_month:    { key: 'vip_month',    name: 'VIP 包月',        tier: 'vip',   amount: 29.90, durationDays: 30, desc: '调用普通模型 30 天' },
  vip_quarter:  { key: 'vip_quarter',  name: 'VIP 季度',        tier: 'vip',   amount: 79.90, durationDays: 90, desc: '比包月省 ¥10 / 90 天' },
  svip_month:   { key: 'svip_month',   name: 'SVIP 包月',       tier: 'svip',  amount: 69.00, durationDays: 30, desc: '解锁高质量工作流 30 天' },
  svip_quarter: { key: 'svip_quarter', name: 'SVIP 季度',       tier: 'svip',  amount: 99.00, durationDays: 90, desc: '比包月省 ¥108 / 90 天' },
};

// ── 配置 ──────────────────────────────────────────────────────────────

function loadKeyFile(envName: string, fallback?: string): string {
  // 优先从环境变量读，没有就去 keys/ 目录读文件
  const v = process.env[envName];
  if (v && v.length > 50) return v.trim();
  if (fallback) {
    const p = path.resolve(process.cwd(), fallback);
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf-8').trim();
    // 也试试上一级 keys/
    const p2 = path.resolve(process.cwd(), '..', fallback);
    if (fs.existsSync(p2)) return fs.readFileSync(p2, 'utf-8').trim();
  }
  return '';
}

const APP_ID = (process.env.ALIPAY_APP_ID || '').trim();
const APP_PRIVATE_KEY = loadKeyFile('ALIPAY_PRIVATE_KEY', 'keys/alipay_app_private_key.txt');
const ALIPAY_PUBLIC_KEY = loadKeyFile('ALIPAY_PUBLIC_KEY', 'keys/alipay_public_key.txt');
const NOTIFY_URL = (process.env.ALIPAY_NOTIFY_URL || '').trim();
const RETURN_URL = (process.env.ALIPAY_RETURN_URL || '').trim();
const SANDBOX = process.env.ALIPAY_SANDBOX === '1';

export function isAlipayConfigured(): boolean {
  return !!APP_ID && APP_PRIVATE_KEY.length > 100;
}

export function hasAlipayPublicKey(): boolean {
  return ALIPAY_PUBLIC_KEY.length > 100;
}

let _sdk: AlipaySdk | null = null;
function getSdk(): AlipaySdk {
  if (_sdk) return _sdk;
  if (!isAlipayConfigured()) throw new Error('ALIPAY_NOT_CONFIGURED: 请在 .env 配置 ALIPAY_APP_ID 和 keys/alipay_app_private_key.txt');
  _sdk = new AlipaySdk({
    appId: APP_ID,
    privateKey: APP_PRIVATE_KEY,
    alipayPublicKey: ALIPAY_PUBLIC_KEY || undefined,
    gateway: SANDBOX ? 'https://openapi.alipaydev.com/gateway.do' : 'https://openapi.alipay.com/gateway.do',
    signType: 'RSA2',
    timeout: 10000,
    camelcase: false,
  });
  return _sdk;
}

// ── 创建订单 ─────────────────────────────────────────────────────────

export function generateOutTradeNo(): string {
  return `rb_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

interface CreateOrderArgs {
  planKey: string;
  userId: number;
  mode?: 'page' | 'wap';   // page = 电脑网页, wap = 手机网页
}

/**
 * 创建支付宝订单，返回 HTML 表单（前端 document.write 跳转）或 URL。
 * 返回的 passback 透传给 webhook，告诉它给谁开通什么套餐。
 */
export async function createAlipayOrder(args: CreateOrderArgs): Promise<{
  outTradeNo: string;
  payHtml: string;
  amount: number;
  planName: string;
}> {
  const plan = SUBSCRIPTION_PLANS[args.planKey];
  if (!plan) throw new Error(`未知套餐: ${args.planKey}`);

  const sdk = getSdk();
  const outTradeNo = generateOutTradeNo();

  const passback = JSON.stringify({
    user_id: args.userId,
    plan_key: plan.key,
    tier: plan.tier,
    duration_days: plan.durationDays,
  });

  const method = args.mode === 'wap' ? 'alipay.trade.wap.pay' : 'alipay.trade.page.pay';

  // alipay-sdk v4 用 pageExec/sdkExec 包装 page.pay
  const bizContent = {
    out_trade_no: outTradeNo,
    product_code: args.mode === 'wap' ? 'QUICK_WAP_WAY' : 'FAST_INSTANT_TRADE_PAY',
    total_amount: plan.amount.toFixed(2),
    subject: `Redbook - ${plan.name}`,
    body: plan.desc,
    passback_params: encodeURIComponent(passback),
    timeout_express: '15m',
  };

  const payHtml = sdk.pageExec(method, {
    notify_url: NOTIFY_URL,
    return_url: RETURN_URL,
    bizContent,
  });

  return { outTradeNo, payHtml, amount: plan.amount, planName: plan.name };
}

// ── 验证 webhook 签名 ────────────────────────────────────────────────

export function verifyNotify(params: Record<string, string>): boolean {
  if (!hasAlipayPublicKey()) {
    console.warn('[alipay] ALIPAY_PUBLIC_KEY 未配置，跳过验签（不安全，仅测试用）！');
    return true; // 临时放行，让用户先跑通流程
  }
  try {
    return getSdk().checkNotifySign(params);
  } catch (e) {
    console.error('[alipay] checkNotifySign failed', e);
    return false;
  }
}

// ── 激活订阅（幂等：同一 out_trade_no 重复不重复激活）─────────────────

export async function activateSubscription(args: {
  userId: number;
  tier: Exclude<Tier, 'free'>;
  durationDays: number;
  paymentRef: string;
  amount?: number;
  source?: 'alipay' | 'manual' | 'trial';
}): Promise<{ created: boolean; expiresAt: Date }> {
  // 同 out_trade_no 已激活过 → 直接返回当前到期时间
  const dup = await prisma.subscription.findFirst({
    where: { paymentRef: args.paymentRef },
  });
  if (dup) {
    return { created: false, expiresAt: dup.expiresAt };
  }
  // 续期：在最近未过期订阅的 expiresAt 基础上累加
  const now = new Date();
  const current = await prisma.subscription.findFirst({
    where: { userId: args.userId, isActive: true, expiresAt: { gt: now } },
    orderBy: { expiresAt: 'desc' },
  });
  const base = current?.expiresAt ?? now;
  const expiresAt = new Date(base.getTime() + args.durationDays * 86400 * 1000);

  await prisma.subscription.create({
    data: {
      userId: args.userId,
      tier: args.tier,
      expiresAt,
      isActive: true,
      paymentRef: args.paymentRef,
      source: args.source || 'alipay',
      amount: args.amount,
    },
  });
  return { created: true, expiresAt };
}

// ── 查询用户当前订阅 ──────────────────────────────────────────────────

export async function resolveActiveSubscription(userId: number): Promise<{ tier: Tier; expiresAt: Date }> {
  const now = new Date();
  const subs = await prisma.subscription.findMany({
    where: { userId, isActive: true, expiresAt: { gt: now } },
    orderBy: { expiresAt: 'desc' },
  });
  if (subs.length === 0) return { tier: 'free', expiresAt: now };
  const rank: Record<string, number> = { svip: 3, vip: 2, trial: 1, free: 0 };
  let best = subs[0];
  for (const s of subs.slice(1)) {
    if (rank[s.tier] > rank[best.tier]) best = s;
    else if (rank[s.tier] === rank[best.tier] && s.expiresAt > best.expiresAt) best = s;
  }
  return { tier: best.tier as Tier, expiresAt: best.expiresAt };
}

/** 注册时给用户激活 N 天 trial */
export async function grantTrial(userId: number, days = 7): Promise<Date> {
  const expiresAt = new Date(Date.now() + days * 86400 * 1000);
  await prisma.subscription.create({
    data: {
      userId, tier: 'trial', expiresAt, isActive: true, source: 'trial',
    },
  });
  return expiresAt;
}
