import { Router, Request, Response } from 'express';
import axios from 'axios';

const router = Router();

// Helper: get base URL from query param or default
const getMptBase = (req: Request): string => {
  return (req.query.base_url as string) || 'http://localhost:8080';
};

// Proxy helper
async function proxyRequest(req: Request, res: Response, method: string, path: string) {
  const baseUrl = getMptBase(req);
  const url = `${baseUrl}/api/v1${path}`;
  try {
    const response = await axios({
      method,
      url,
      data: ['POST', 'PUT', 'PATCH'].includes(method) ? req.body : undefined,
      timeout: 120000,
    });
    res.json(response.data);
  } catch (err: any) {
    const status = err.response?.status || 502;
    const data = err.response?.data || { message: err.message };
    res.status(status).json(data);
  }
}

// Generate video
router.post('/videos', async (req: Request, res: Response) => {
  await proxyRequest(req, res, 'POST', '/videos');
});

// Get task status
router.get('/tasks/:taskId', async (req: Request, res: Response) => {
  await proxyRequest(req, res, 'GET', `/tasks/${req.params.taskId}`);
});

// Delete task
router.delete('/tasks/:taskId', async (req: Request, res: Response) => {
  await proxyRequest(req, res, 'DELETE', `/tasks/${req.params.taskId}`);
});

// Generate script
router.post('/scripts', async (req: Request, res: Response) => {
  await proxyRequest(req, res, 'POST', '/scripts');
});

// Generate terms/keywords
router.post('/terms', async (req: Request, res: Response) => {
  await proxyRequest(req, res, 'POST', '/terms');
});

// Get BGM list
router.get('/musics', async (req: Request, res: Response) => {
  await proxyRequest(req, res, 'GET', '/musics');
});

// Get video materials
router.get('/video_materials', async (req: Request, res: Response) => {
  await proxyRequest(req, res, 'GET', '/video_materials');
});

export default router;
