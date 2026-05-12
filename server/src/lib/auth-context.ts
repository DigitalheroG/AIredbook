import type { Request } from 'express';

/** 从中间件已注入的 req.user 上拿当前用户 id；缺则抛错（路由都已挂载 authMiddleware）*/
export function getUserId(req: Request): number {
  const u = (req as any).user as { id?: number } | undefined;
  if (!u || typeof u.id !== 'number') {
    throw new Error('UNAUTHENTICATED');
  }
  return u.id;
}

export function tryGetUserId(req: Request): number | null {
  const u = (req as any).user as { id?: number } | undefined;
  return u && typeof u.id === 'number' ? u.id : null;
}
