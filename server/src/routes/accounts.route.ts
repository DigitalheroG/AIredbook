import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { getUserId } from '../lib/auth-context';
import fs from 'fs';
import path from 'path';
import archiver from 'archiver';
import crypto from 'crypto';

const router = Router();

// 内存存储一次性下载 token（5 分钟有效）
const downloadTokens = new Map<string, {
  accountId: number; platform: string; jwtToken: string; expiresAt: number;
  os: 'windows' | 'mac';
}>();

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of downloadTokens.entries()) {
    if (v.expiresAt < now) downloadTokens.delete(k);
  }
}, 60_000);

// GET /api/accounts
router.get('/', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const accounts = await prisma.socialAccount.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ code: 200, message: '操作成功', data: accounts });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '查询失败', data: null });
  }
});

// POST /api/accounts
router.post('/', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const { name, platform = 'xiaohongshu', avatar = '', remark = '' } = req.body;
    if (!name?.trim()) { res.json({ code: 4001, message: '账号名称不能为空', data: null }); return; }
    const account = await prisma.socialAccount.create({
      data: { userId, name: name.trim(), platform, avatar, remark },
    });
    res.json({ code: 200, message: '创建成功', data: account });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '创建失败', data: null });
  }
});

// PUT /api/accounts/:id
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const id = parseInt(req.params.id, 10);
    const { name, platform, avatar, status, remark } = req.body;
    const account = await prisma.socialAccount.findUnique({ where: { id } });
    if (!account || account.userId !== userId) {
      res.json({ code: 4004, message: '账号不存在', data: null });
      return;
    }
    const updated = await prisma.socialAccount.update({
      where: { id },
      data: {
        ...(name     !== undefined && { name }),
        ...(platform !== undefined && { platform }),
        ...(avatar   !== undefined && { avatar }),
        ...(status   !== undefined && { status }),
        ...(remark   !== undefined && { remark }),
      },
    });
    res.json({ code: 200, message: '更新成功', data: updated });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '更新失败', data: null });
  }
});

// PATCH /api/accounts/:id
router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const id = parseInt(req.params.id, 10);
    const { cookies, mainCookies, status } = req.body;
    const account = await prisma.socialAccount.findUnique({ where: { id } });
    if (!account || account.userId !== userId) {
      res.json({ code: 4004, message: '账号不存在', data: null });
      return;
    }
    const updated = await prisma.socialAccount.update({
      where: { id },
      data: {
        ...(cookies     !== undefined && { cookies }),
        ...(mainCookies !== undefined && { mainCookies }),
        ...(status      !== undefined && { status }),
      },
    });
    res.json({ code: 200, message: '更新成功', data: updated });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '更新失败', data: null });
  }
});

// DELETE /api/accounts/:id
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const id = parseInt(req.params.id, 10);
    const account = await prisma.socialAccount.findUnique({ where: { id } });
    if (!account || account.userId !== userId) {
      res.json({ code: 4004, message: '账号不存在', data: null });
      return;
    }
    await prisma.socialAccount.delete({ where: { id } });
    res.json({ code: 200, message: '删除成功', data: null });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '删除失败', data: null });
  }
});

// POST /api/accounts/:id/prepare-download — 生成一次性下载 token（需要 JWT 认证）
router.post('/:id/prepare-download', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const id = parseInt(req.params.id, 10);
    const platform = (req.body.platform as string) || 'creator';
    const osRaw = String(req.body.os || 'windows').toLowerCase();
    const os: 'windows' | 'mac' = osRaw === 'mac' || osRaw === 'darwin' ? 'mac' : 'windows';
    const jwtToken = req.headers.authorization?.replace('Bearer ', '') || '';
    const account = await prisma.socialAccount.findUnique({ where: { id } });
    if (!account || account.userId !== userId) {
      res.json({ code: 4004, message: '账号不存在', data: null });
      return;
    }
    // 验证对应平台资源存在
    if (os === 'windows') {
      const exePath = path.join(process.cwd(), 'xhs_login.exe');
      if (!fs.existsSync(exePath)) {
        res.json({ code: 404, message: 'xhs_login.exe 未部署，请联系管理员', data: null });
        return;
      }
    } else {
      // mac 包目录或 zip 文件二选一
      const macDir = path.join(process.cwd(), 'xhs_login_mac');
      const macZip = path.join(process.cwd(), 'xhs_login_mac.zip');
      if (!fs.existsSync(macDir) && !fs.existsSync(macZip)) {
        res.json({ code: 404, message: 'xhs_login_mac 未部署，请联系管理员', data: null });
        return;
      }
    }
    const dlToken = crypto.randomBytes(24).toString('hex');
    downloadTokens.set(dlToken, {
      accountId: id, platform, jwtToken, os,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    res.json({ code: 200, message: 'ok', data: { dlToken, os } });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '失败', data: null });
  }
});

export default router;

// ── 公开下载路由（单独导出，在 index.ts 注册，不经过 authMiddleware）─────────
export const downloadRouter = Router();

downloadRouter.get('/', async (req: Request, res: Response) => {
  const dlToken = req.query.dlToken as string;
  const entry = downloadTokens.get(dlToken);

  if (!entry || entry.expiresAt < Date.now()) {
    res.status(403).json({ code: 4003, message: '下载链接已失效，请重新点击下载' });
    return;
  }
  downloadTokens.delete(dlToken);

  try {
    const { accountId, platform, jwtToken, os } = entry;
    const account = await prisma.socialAccount.findUnique({ where: { id: accountId } });
    if (!account) { res.status(404).json({ code: 4004, message: '账号不存在' }); return; }

    // 优先用 X-Forwarded-Proto（Nginx 反代后真实协议），fallback 到 req.protocol
    const proto = req.get('x-forwarded-proto') || req.protocol;
    const cfg = {
      server: `${proto}://${req.get('host')}`,
      account_id: accountId,
      account_name: account.name,
      platform,
      token: jwtToken,
    };

    const safeName = encodeURIComponent(`xhs_login_${account.name}_${os}.zip`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${safeName}`);

    const archive = archiver('zip', { zlib: { level: 1 } });
    archive.pipe(res);
    if (os === 'mac') {
      // Mac 包：把 xhs_login_mac/ 整个目录打进 zip
      const macDir = path.join(process.cwd(), 'xhs_login_mac');
      const macZip = path.join(process.cwd(), 'xhs_login_mac.zip');
      if (fs.existsSync(macDir)) {
        archive.directory(macDir, false); // false = 不带顶级目录
      } else if (fs.existsSync(macZip)) {
        // 服务器上是预打好的 zip，直接转发更省事；用 archiver 嵌套不优雅，这里改成原样返回
        res.setHeader('Content-Type', 'application/zip');
        fs.createReadStream(macZip).pipe(res);
        return;
      }
    } else {
      // Windows：xhs_login.exe + config.json
      const exePath = path.join(process.cwd(), 'xhs_login.exe');
      archive.file(exePath, { name: 'xhs_login.exe' });
    }
    archive.append(JSON.stringify(cfg, null, 2), { name: 'config.json' });
    await archive.finalize();
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ code: 5000, message: err instanceof Error ? err.message : '生成失败' });
    }
  }
});
