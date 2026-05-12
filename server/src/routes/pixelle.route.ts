import { Router, Request, Response } from 'express';
import axios from 'axios';

const router = Router();

function getBase(req: Request): string {
  return (
    (req.query.base_url as string) ||
    process.env.PIXELLE_BASE_URL ||
    'http://localhost:8000'
  ).replace(/\/+$/, '');
}

async function pass(
  res: Response,
  base: string,
  method: 'get' | 'post' | 'delete',
  path: string,
  body?: unknown,
) {
  try {
    const r = await axios.request({
      method,
      url: `${base}${path}`,
      data: body,
      timeout: 60000,
      validateStatus: () => true,
    });
    res.status(r.status).json(r.data);
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string };
    if (e.code === 'ECONNREFUSED') {
      res
        .status(503)
        .json({
          code: 503,
          message: `Pixelle 服务未启动（${base}），请先部署。文档: https://aidc-ai.github.io/Pixelle-Video/zh`,
          data: null,
        });
      return;
    }
    res.status(500).json({ code: 500, message: `${e.code || ''} ${e.message || '请求失败'}`.trim(), data: null });
  }
}

// 同步生成（短视频专用）
router.post('/generate/sync', async (req, res) => pass(res, getBase(req), 'post', '/api/video/generate/sync', req.body));

// 异步提交
router.post('/generate/async', async (req, res) => pass(res, getBase(req), 'post', '/api/video/generate/async', req.body));

// 查任务状态
router.get('/tasks/:taskId', async (req, res) =>
  pass(res, getBase(req), 'get', `/api/tasks/${encodeURIComponent(req.params.taskId)}`),
);

// 取消任务
router.delete('/tasks/:taskId', async (req, res) =>
  pass(res, getBase(req), 'delete', `/api/tasks/${encodeURIComponent(req.params.taskId)}`),
);

// 健康
router.get('/health', async (req, res) => pass(res, getBase(req), 'get', '/api/health'));

export default router;
