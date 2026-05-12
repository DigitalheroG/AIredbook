import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma';
import { config } from '../config';
import { LoginResponse } from '../types';
import { seedCatalogForUser } from '../lib/seed-catalog';
import { grantTrial, resolveActiveSubscription } from '../lib/alipay';

function issueToken(user: { id: number; username: string; role: string }): string {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    config.jwtSecret,
    { expiresIn: 60 * 60 * 24 * 7 }
  );
}

export async function login(username: string, password: string): Promise<LoginResponse & { tier?: string; expires_at?: string }> {
  const user = await prisma.user.findUnique({ where: { username } });

  if (!user) {
    throw new Error('用户名或密码错误');
  }

  const isValid = await bcrypt.compare(password, user.password);
  if (!isValid) {
    throw new Error('用户名或密码错误');
  }

  // 查订阅一并返回，方便前端首屏显示
  const sub = await resolveActiveSubscription(user.id);
  return {
    token: issueToken(user),
    userId: user.id,
    username: user.username,
    tier: sub.tier,
    expires_at: sub.expiresAt.toISOString(),
  };
}

export async function register(username: string, password: string): Promise<LoginResponse> {
  const trimmedName = username.trim();
  if (trimmedName.length < 3 || trimmedName.length > 32) {
    throw new Error('用户名长度需为 3-32 位');
  }
  if (!/^[A-Za-z0-9_]+$/.test(trimmedName)) {
    throw new Error('用户名只能包含字母、数字、下划线');
  }
  if (password.length < 6 || password.length > 64) {
    throw new Error('密码长度需为 6-64 位');
  }

  const existing = await prisma.user.findUnique({ where: { username: trimmedName } });
  if (existing) {
    throw new Error('用户名已存在');
  }

  const hashed = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: { username: trimmedName, password: hashed, role: 'user' },
  });

  // 7 天免费试用
  const trialDays = parseInt(process.env.TRIAL_DAYS || '7', 10);
  const expiresAt = await grantTrial(user.id, trialDays);

  // 给新用户预填一份完整 catalog（全关闭状态），方便他直接切开关
  seedCatalogForUser(user.id).catch((e) =>
    console.error('[register] seed catalog failed for', user.username, e),
  );

  return {
    token: issueToken(user),
    userId: user.id,
    username: user.username,
    tier: 'trial',
    expires_at: expiresAt.toISOString(),
  } as LoginResponse & { tier: string; expires_at: string };
}
