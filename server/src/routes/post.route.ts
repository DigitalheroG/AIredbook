import { Router, Request, Response } from 'express';
import * as postService from '../services/post.service';

const router = Router();

// GET /api/post/page - must be before /:id
router.get('/page', async (req: Request, res: Response) => {
  try {
    const { status, page, size } = req.query;
    const userId = (req as any).user!.id;

    const data = await postService.getPostPage(
      userId,
      status !== undefined && status !== '' ? parseInt(status as string, 10) : undefined,
      page ? parseInt(page as string, 10) : 1,
      size ? parseInt(size as string, 10) : 10,
    );

    res.json({ code: 200, message: '操作成功', data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '查询失败';
    res.json({ code: 5000, message, data: null });
  }
});

// POST /api/post - create draft
router.post('/', async (req: Request, res: Response) => {
  try {
    const { title, content, contentType, mediaUrls, coverUrl } = req.body;
    if (!title) {
      res.json({ code: 4001, message: '标题不能为空', data: null });
      return;
    }

    const post = await postService.createPost((req as any).user!.id, {
      title, content, contentType, mediaUrls, coverUrl,
    });

    res.json({ code: 200, message: '操作成功', data: post });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '创建失败';
    res.json({ code: 5000, message, data: null });
  }
});

// GET /api/post/:id - get draft detail
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const post = await postService.getPostById(id);
    res.json({ code: 200, message: '操作成功', data: { post, publishLogs: post.publishLogs } });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '查询失败';
    res.json({ code: 4001, message, data: null });
  }
});

// PUT /api/post/:id - update draft
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { title, content, contentType, mediaUrls, coverUrl } = req.body;

    const post = await postService.updatePost(id, (req as any).user!.id, {
      title, content, contentType, mediaUrls, coverUrl,
    });

    res.json({ code: 200, message: '操作成功', data: post });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '更新失败';
    res.json({ code: 4001, message, data: null });
  }
});

// DELETE /api/post/:id - delete draft
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    await postService.deletePost(id, (req as any).user!.id);
    res.json({ code: 200, message: '删除成功', data: null });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '删除失败';
    res.json({ code: 4001, message, data: null });
  }
});

// POST /api/post/:id/publish - publish draft
router.post('/:id/publish', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const post = await postService.publishPost(id, (req as any).user!.id);
    res.json({ code: 200, message: '发布成功', data: post });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '发布失败';
    res.json({ code: 4001, message, data: null });
  }
});

export default router;
