import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { signDesktopToken, verifyDesktopToken, DesktopJwtPayload } from './lib/jwt';
import { activateTrial, resolveActiveSubscription, extendSubscription } from './lib/subscription';
import { upsertDevice } from './lib/device';

const prisma = new PrismaClient();
const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

const TRIAL_DAYS = parseInt(process.env.TRIAL_DAYS || '7', 10);
const PORT = parseInt(process.env.PORT || '13000', 10);
const HOST = process.env.HOST || '0.0.0.0';

function ok<T>(data: T, message = 'ok') {
  return { code: 200, message, data };
}
function fail(code: number, message: string) {
  return { code, message, data: null };
}

// ── 中间件：解析 desktop_token（Bearer ...）──
function requireAuth(req: Request, res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return res.status(401).json(fail(4003, '缺少 token'));
  try {
    const payload = verifyDesktopToken(h.slice(7));
    (req as any).user = payload;
    next();
  } catch {
    res.status(401).json(fail(4003, 'token 无效或已过期'));
  }
}

// ── 健康检查 ──
app.get('/api/desktop/auth/health', (_req, res) => res.json(ok({ status: 'ok' })));

// ── 注册（自动 7 天 trial）──
app.post('/api/desktop/auth/register', async (req, res) => {
  try {
    const { username, password, email, machineId, deviceName } = req.body as {
      username?: string;
      password?: string;
      email?: string;
      machineId?: string;
      deviceName?: string;
    };
    const u = (username || '').trim();
    if (u.length < 3 || u.length > 32) return res.json(fail(4001, '用户名 3-32 位'));
    if (!/^[A-Za-z0-9_]+$/.test(u)) return res.json(fail(4001, '用户名只能含字母/数字/下划线'));
    if (!password || password.length < 6) return res.json(fail(4001, '密码至少 6 位'));
    if (!machineId) return res.json(fail(4001, '缺少 machineId'));

    const exists = await prisma.user.findUnique({ where: { username: u } });
    if (exists) return res.json(fail(4002, '用户名已存在'));

    const user = await prisma.user.create({
      data: { username: u, email: email || null, password: await bcrypt.hash(password, 10), role: 'user' },
    });
    await activateTrial(prisma, user.id, TRIAL_DAYS);
    await upsertDevice(prisma, { userId: user.id, machineId, deviceName });
    const sub = await resolveActiveSubscription(prisma, user.id);

    const token = signDesktopToken({
      user_id: user.id,
      user_name: user.username,
      user_email: user.email,
      tier: sub.tier,
      expires_at: sub.expiresAt.toISOString(),
      machine_id: machineId,
    });
    res.json(ok({
      access_token: token,
      tier: sub.tier,
      expires_at: sub.expiresAt.toISOString(),
      trial_days: TRIAL_DAYS,
    }, `注册成功，免费试用 ${TRIAL_DAYS} 天`));
  } catch (err) {
    res.status(500).json(fail(5000, err instanceof Error ? err.message : '注册失败'));
  }
});

// ── 登录 ──
app.post('/api/desktop/auth/login', async (req, res) => {
  try {
    const { username, password, machineId, deviceName } = req.body as {
      username?: string;
      password?: string;
      machineId?: string;
      deviceName?: string;
    };
    if (!username || !password) return res.json(fail(4001, '账号密码不能为空'));
    if (!machineId) return res.json(fail(4001, '缺少 machineId'));

    const user = await prisma.user.findUnique({ where: { username: username.trim() } });
    if (!user) return res.json(fail(4002, '账号或密码错误'));
    const okPw = await bcrypt.compare(password, user.password);
    if (!okPw) return res.json(fail(4002, '账号或密码错误'));

    const devResult = await upsertDevice(prisma, { userId: user.id, machineId, deviceName });
    const sub = await resolveActiveSubscription(prisma, user.id);

    const token = signDesktopToken({
      user_id: user.id,
      user_name: user.username,
      user_email: user.email,
      tier: sub.tier,
      expires_at: sub.expiresAt.toISOString(),
      machine_id: machineId,
    });
    res.json(ok({
      access_token: token,
      tier: sub.tier,
      expires_at: sub.expiresAt.toISOString(),
      kicked_device: devResult.kicked || null,
    }));
  } catch (err) {
    res.status(500).json(fail(5000, err instanceof Error ? err.message : '登录失败'));
  }
});

// ── token 续期 ──
app.post('/api/desktop/auth/refresh', requireAuth, async (req, res) => {
  try {
    const old = (req as any).user as DesktopJwtPayload;
    const user = await prisma.user.findUnique({ where: { id: old.user_id } });
    if (!user) return res.json(fail(4004, '用户已删除'));
    const sub = await resolveActiveSubscription(prisma, user.id);
    const token = signDesktopToken({
      user_id: user.id,
      user_name: user.username,
      user_email: user.email,
      tier: sub.tier,
      expires_at: sub.expiresAt.toISOString(),
      machine_id: old.machine_id,
    });
    res.json(ok({ access_token: token, tier: sub.tier, expires_at: sub.expiresAt.toISOString() }));
  } catch (err) {
    res.status(500).json(fail(5000, err instanceof Error ? err.message : '续期失败'));
  }
});

// ── 当前用户信息 ──
app.get('/api/desktop/auth/me', requireAuth, async (req, res) => {
  const p = (req as any).user as DesktopJwtPayload;
  const user = await prisma.user.findUnique({ where: { id: p.user_id } });
  if (!user) return res.json(fail(4004, '用户不存在'));
  const sub = await resolveActiveSubscription(prisma, user.id);
  const devices = await prisma.device.findMany({
    where: { userId: user.id },
    orderBy: { lastSeenAt: 'desc' },
  });
  res.json(ok({
    user_id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    tier: sub.tier,
    expires_at: sub.expiresAt.toISOString(),
    devices: devices.map((d) => ({
      machine_id: d.machineId,
      device_name: d.deviceName,
      last_seen_at: d.lastSeenAt.toISOString(),
      is_current: d.machineId === p.machine_id,
    })),
  }));
});

// ── ADMIN: 列出所有用户 + 订阅（简易版，需要 X-Admin-Key 头）──
const ADMIN_KEY = (process.env.ADMIN_API_KEY || '').trim();
function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!ADMIN_KEY) return res.status(503).json(fail(5003, '未配置 ADMIN_API_KEY'));
  if (req.headers['x-admin-key'] !== ADMIN_KEY) return res.status(403).json(fail(4003, '管理员密钥错误'));
  next();
}

app.get('/api/desktop/admin/users', requireAdmin, async (_req, res) => {
  const users = await prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      subscriptions: { where: { isActive: true }, orderBy: { expiresAt: 'desc' }, take: 1 },
      _count: { select: { devices: true } },
    },
  });
  res.json(ok(users.map((u) => ({
    id: u.id,
    username: u.username,
    email: u.email,
    role: u.role,
    createdAt: u.createdAt,
    deviceCount: u._count.devices,
    activeTier: u.subscriptions[0]?.tier || 'free',
    expiresAt: u.subscriptions[0]?.expiresAt || null,
  }))));
});

// 手动给某用户续订（管理员后台用）
app.post('/api/desktop/admin/extend', requireAdmin, async (req, res) => {
  const { userId, tier, durationDays, paymentRef } = req.body as {
    userId?: number; tier?: 'vip' | 'svip' | 'trial'; durationDays?: number; paymentRef?: string;
  };
  if (!userId || !tier || !durationDays) return res.json(fail(4001, '参数缺失'));
  await extendSubscription(prisma, { userId, tier, durationDays, paymentRef, source: 'manual' });
  const sub = await resolveActiveSubscription(prisma, userId);
  res.json(ok({ tier: sub.tier, expires_at: sub.expiresAt.toISOString() }));
});

app.listen(PORT, HOST, () => {
  console.log(`[auth] listening on http://${HOST}:${PORT}`);
});
