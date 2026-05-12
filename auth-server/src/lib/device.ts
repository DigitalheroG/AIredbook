import { PrismaClient } from '@prisma/client';

const MAX_DEVICES = parseInt(process.env.MAX_DEVICES_PER_USER || '2', 10);

/**
 * 注册/更新当前设备；如超过 MAX_DEVICES 把最久未活跃的踢掉。
 */
export async function upsertDevice(
  prisma: PrismaClient,
  args: { userId: number; machineId: string; deviceName?: string },
): Promise<{ kicked?: string }> {
  const now = new Date();

  // 已存在 → 更新 lastSeenAt
  const existing = await prisma.device.findUnique({
    where: { userId_machineId: { userId: args.userId, machineId: args.machineId } },
  });
  if (existing) {
    await prisma.device.update({
      where: { id: existing.id },
      data: { lastSeenAt: now, ...(args.deviceName ? { deviceName: args.deviceName } : {}) },
    });
    return {};
  }

  // 新设备：先看是否超额
  const list = await prisma.device.findMany({ where: { userId: args.userId } });
  let kickedName: string | undefined;
  if (list.length >= MAX_DEVICES) {
    const oldest = list.reduce((a, b) => (a.lastSeenAt <= b.lastSeenAt ? a : b));
    kickedName = oldest.deviceName || `device#${oldest.id}`;
    await prisma.device.delete({ where: { id: oldest.id } });
  }
  await prisma.device.create({
    data: {
      userId: args.userId,
      machineId: args.machineId,
      deviceName: args.deviceName,
      lastSeenAt: now,
    },
  });
  return kickedName ? { kicked: kickedName } : {};
}
