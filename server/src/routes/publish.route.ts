import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { getUserId } from '../lib/auth-context';
import { publishNoteToXHS } from '../services/xhs-publish.service';

const router = Router();

// GET /api/publish/logs  分页查询发布日志
router.get('/logs', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const page   = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const size   = Math.min(100, Math.max(1, parseInt(String(req.query.size || '20'), 10)));
    const status = req.query.status ? String(req.query.status) : undefined;
    const keyword = req.query.keyword ? String(req.query.keyword) : undefined;

    const where: Record<string, unknown> = { userId };
    if (status && status !== 'all') where.status = status;
    if (keyword) {
      where.OR = [
        { noteTitle: { contains: keyword } },
        { accountName: { contains: keyword } },
        { errorMessage: { contains: keyword } },
      ];
    }

    const [records, total] = await Promise.all([
      prisma.notePublishLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * size,
        take: size,
      }),
      prisma.notePublishLog.count({ where }),
    ]);

    res.json({
      code: 200,
      message: '操作成功',
      data: { records, total, size, current: page, pages: Math.ceil(total / size) },
    });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '查询失败', data: null });
  }
});

// GET /api/publish/stats  统计概览
router.get('/stats', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const [totalCount, pendingCount, successCount, failedCount] = await Promise.all([
      prisma.notePublishLog.count({ where: { userId } }),
      prisma.notePublishLog.count({ where: { userId, status: 'pending' } }),
      prisma.notePublishLog.count({ where: { userId, status: 'success' } }),
      prisma.notePublishLog.count({ where: { userId, status: 'failed' } }),
    ]);

    res.json({
      code: 200,
      message: '操作成功',
      data: { totalCount, pendingCount, successCount, failedCount },
    });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '查询失败', data: null });
  }
});

// DELETE /api/publish/logs/:id  删除日志
router.delete('/logs/:id', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const id = parseInt(req.params.id, 10);
    const log = await prisma.notePublishLog.findUnique({ where: { id } });
    if (!log || log.userId !== userId) {
      res.json({ code: 4004, message: '日志不存在', data: null });
      return;
    }
    await prisma.notePublishLog.delete({ where: { id } });
    res.json({ code: 200, message: '删除成功', data: null });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '删除失败', data: null });
  }
});

// POST /api/publish/logs/:id/retry  重试发布
router.post('/logs/:id/retry', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const id = parseInt(req.params.id, 10);
    const log = await prisma.notePublishLog.findUnique({ where: { id } });
    if (!log || log.userId !== userId) {
      res.json({ code: 4004, message: '日志不存在', data: null });
      return;
    }

    // 检查笔记和账号是否仍存在 且属于当前用户
    const [note, account] = await Promise.all([
      prisma.redBookNote.findUnique({ where: { id: log.noteId } }),
      prisma.socialAccount.findUnique({ where: { id: log.accountId } }),
    ]);

    if (!note || note.userId !== userId) {
      res.json({ code: 4004, message: '原始笔记已被删除', data: null });
      return;
    }
    if (!account || account.userId !== userId) {
      res.json({ code: 4004, message: '发送账号已被删除', data: null });
      return;
    }
    if (account.status !== 'active') {
      res.json({ code: 4001, message: '该账号未激活', data: null });
      return;
    }
    if (!account.mainCookies) {
      res.json({ code: 4001, message: '该账号未登录服务平台，请先完成服务平台扫码登录', data: null });
      return;
    }

    // 创建新的发布日志
    const newLog = await prisma.notePublishLog.create({
      data: {
        userId,
        noteId: log.noteId,
        accountId: log.accountId,
        accountName: account.name,
        noteTitle: note.title || '（无标题）',
        status: 'pending',
      },
    });

    res.json({
      code: 200,
      message: '已重新提交发布任务',
      data: { logId: newLog.id },
    });

    // 异步执行发布（fire-and-forget）
    publishNoteToXHS(newLog.id, note, account).catch(err => {
      console.error(`[Route] 重试发布异常 logId=${newLog.id}:`, err);
    });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '重试失败', data: null });
  }
});

// DELETE /api/publish/logs  批量清空日志
router.delete('/logs', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const status = req.query.status ? String(req.query.status) : undefined;
    const where: Record<string, unknown> = { userId };
    if (status && status !== 'all') where.status = status;

    const { count } = await prisma.notePublishLog.deleteMany({ where });
    res.json({ code: 200, message: `已清除 ${count} 条日志`, data: { count } });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '清除失败', data: null });
  }
});

export default router;
