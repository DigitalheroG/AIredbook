import { PrismaClient } from '@prisma/client';

export type Tier = 'free' | 'trial' | 'vip' | 'svip';

export interface ActiveSubscription {
  tier: Tier;
  expiresAt: Date; // 对 free 用户返回当前时间
}

/**
 * 查当前用户的有效订阅。
 *   - 有未过期记录 → tier + 最远 expiresAt
 *   - 否则 → free / 当前时间
 */
export async function resolveActiveSubscription(
  prisma: PrismaClient,
  userId: number,
): Promise<ActiveSubscription> {
  const now = new Date();
  const subs = await prisma.subscription.findMany({
    where: { userId, isActive: true, expiresAt: { gt: now } },
    orderBy: { expiresAt: 'desc' },
  });
  if (subs.length === 0) {
    return { tier: 'free', expiresAt: now };
  }
  // tier 优先级 svip > vip > trial
  const order = { svip: 3, vip: 2, trial: 1, free: 0 } as Record<Tier, number>;
  let best = subs[0];
  for (const s of subs.slice(1)) {
    if (order[s.tier as Tier] > order[best.tier as Tier]) best = s;
    else if (order[s.tier as Tier] === order[best.tier as Tier] && s.expiresAt > best.expiresAt) best = s;
  }
  return { tier: best.tier as Tier, expiresAt: best.expiresAt };
}

/**
 * 给新注册用户激活 N 天 trial。
 */
export async function activateTrial(
  prisma: PrismaClient,
  userId: number,
  days: number,
): Promise<void> {
  const expiresAt = new Date(Date.now() + days * 86400 * 1000);
  await prisma.subscription.create({
    data: {
      userId,
      tier: 'trial',
      expiresAt,
      isActive: true,
      source: 'trial',
    },
  });
}

/**
 * 在已有有效订阅基础上续期；没有则从当前时间起算。
 */
export async function extendSubscription(
  prisma: PrismaClient,
  args: { userId: number; tier: Exclude<Tier, 'free'>; durationDays: number; paymentRef?: string; source?: string },
): Promise<void> {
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
      source: args.source || 'manual',
    },
  });
}
