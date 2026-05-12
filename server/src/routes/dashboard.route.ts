import { Router, Request, Response } from 'express';
import { getDashboardStats } from '../services/post.service';

const router = Router();

router.get('/stats', async (req: Request, res: Response) => {
  try {
    const stats = await getDashboardStats((req as any).user!.id);
    res.json({ code: 200, message: '操作成功', data: stats });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '查询失败';
    res.json({ code: 5000, message, data: null });
  }
});

export default router;
