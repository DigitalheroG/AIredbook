import { Router, Request, Response } from 'express';
import axios from 'axios';
import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';

const router = Router();

const RB_BASE    = 'http://127.0.0.1:9223';
const RB_TIMEOUT = 60000;
const RB_PID_FILE = path.join(process.cwd(), 'remote-browser.pid');

// ── 确保 Python 服务已启动 ────────────────────────────────────────
async function ensureServiceRunning(): Promise<boolean> {
  try {
    await axios.get(`${RB_BASE}/health`, { timeout: 2000 });
    return true;
  } catch {
    // 服务未运行，启动它
    return new Promise((resolve) => {
      const scriptPath = path.join(process.cwd(), 'remote_browser.py');
      if (!fs.existsSync(scriptPath)) {
        console.error('[RemoteBrowser] remote_browser.py 不存在:', scriptPath);
        resolve(false);
        return;
      }
      const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
      const child = spawn(pythonCmd, [scriptPath, '--host', '127.0.0.1', '--port', '9223'], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      if (child.pid) fs.writeFileSync(RB_PID_FILE, String(child.pid));

      // 等待服务就绪（最多 8 秒）
      let attempts = 0;
      const timer = setInterval(async () => {
        attempts++;
        try {
          await axios.get(`${RB_BASE}/health`, { timeout: 1000 });
          clearInterval(timer);
          resolve(true);
        } catch {
          if (attempts >= 8) { clearInterval(timer); resolve(false); }
        }
      }, 1000);
    });
  }
}

// ── 通用代理 ─────────────────────────────────────────────────────
async function proxy(
  method: 'get' | 'post' | 'delete',
  path: string,
  body?: unknown
): Promise<unknown> {
  const url = `${RB_BASE}${path}`;
  const r = await axios({ method, url, data: body, timeout: RB_TIMEOUT });
  return r.data;
}

// ── POST /api/remote-browser/start ──────────────────────────────
router.post('/start', async (req: Request, res: Response) => {
  try {
    const ok = await ensureServiceRunning();
    if (!ok) {
      res.json({ code: 503, message: '远程浏览器服务启动失败，请稍后重试', data: null });
      return;
    }
    // 把 Express JWT token 注入请求体，让 Python 服务调用 API 时使用
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const body  = { ...req.body, token };
    const data  = await proxy('post', '/start', body);
    res.json(data);
  } catch (e: unknown) {
    const err = e as Error;
    res.json({ code: 500, message: err.message, data: null });
  }
});

// ── GET /api/remote-browser/screenshot/:sessionId ────────────────
router.get('/screenshot/:sessionId', async (req: Request, res: Response) => {
  try {
    const data = await proxy('get', `/screenshot/${req.params.sessionId}`);
    res.json(data);
  } catch {
    res.json({ code: 404, message: 'session 不存在', data: null });
  }
});

// ── POST /api/remote-browser/click/:sessionId ───────────────────
router.post('/click/:sessionId', async (req: Request, res: Response) => {
  try {
    const data = await proxy('post', `/click/${req.params.sessionId}`, req.body);
    res.json(data);
  } catch (e: unknown) {
    res.json({ code: 500, message: (e as Error).message, data: null });
  }
});

// ── POST /api/remote-browser/type/:sessionId ────────────────────
router.post('/type/:sessionId', async (req: Request, res: Response) => {
  try {
    const data = await proxy('post', `/type/${req.params.sessionId}`, req.body);
    res.json(data);
  } catch (e: unknown) {
    res.json({ code: 500, message: (e as Error).message, data: null });
  }
});

// ── POST /api/remote-browser/key/:sessionId ─────────────────────
router.post('/key/:sessionId', async (req: Request, res: Response) => {
  try {
    const data = await proxy('post', `/key/${req.params.sessionId}`, req.body);
    res.json(data);
  } catch (e: unknown) {
    res.json({ code: 500, message: (e as Error).message, data: null });
  }
});

// ── POST /api/remote-browser/scroll/:sessionId ──────────────────
router.post('/scroll/:sessionId', async (req: Request, res: Response) => {
  try {
    const data = await proxy('post', `/scroll/${req.params.sessionId}`, req.body);
    res.json(data);
  } catch (e: unknown) {
    res.json({ code: 500, message: (e as Error).message, data: null });
  }
});

// ── POST /api/remote-browser/navigate/:sessionId ────────────────
router.post('/navigate/:sessionId', async (req: Request, res: Response) => {
  try {
    const data = await proxy('post', `/navigate/${req.params.sessionId}`, req.body);
    res.json(data);
  } catch (e: unknown) {
    res.json({ code: 500, message: (e as Error).message, data: null });
  }
});

// ── DELETE /api/remote-browser/session/:sessionId ────────────────
router.delete('/session/:sessionId', async (req: Request, res: Response) => {
  try {
    const data = await proxy('delete', `/session/${req.params.sessionId}`);
    res.json(data);
  } catch {
    res.json({ code: 200, message: '已关闭', data: null });
  }
});

export default router;
