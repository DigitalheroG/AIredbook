import { Router, Request, Response } from 'express';
import { login, register } from '../services/user.service';

const router = Router();

router.post('/login', async (req: Request, res: Response) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      res.json({ code: 4001, message: '用户名和密码不能为空', data: null });
      return;
    }

    const data = await login(username, password);
    res.json({ code: 200, message: '登录成功', data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '登录失败';
    res.json({ code: 4001, message, data: null });
  }
});

router.post('/register', async (req: Request, res: Response) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      res.json({ code: 4001, message: '用户名和密码不能为空', data: null });
      return;
    }

    const data = await register(username, password);
    res.json({ code: 200, message: '注册成功', data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '注册失败';
    res.json({ code: 4001, message, data: null });
  }
});

export default router;
