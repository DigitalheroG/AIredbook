import { Router, Request, Response } from 'express';
import axios from 'axios';
import crypto from 'crypto';
import { prisma } from '../lib/prisma';

const router = Router();

const COZE_STREAM_URL = 'https://api.coze.cn/v1/workflow/stream_run';

interface WorkflowStep {
  seqId: string;
  nodeTitle: string;
  content: string;
  isFinish: boolean;
}

interface WorkflowRun {
  status: 'running' | 'done' | 'error';
  steps: WorkflowStep[];
  errorMsg: string;
  debugUrl: string;
  startedAt: Date;
  abortController: AbortController | null;
}

const runs = new Map<string, WorkflowRun>();

// ─────────────────────────────────────────────────────────────
// POST /api/workflow/run — 启动工作流（立即返回 runId，后台处理 SSE）
// ─────────────────────────────────────────────────────────────
router.post('/run', async (req: Request, res: Response) => {
  const COZE_API_TOKEN  = process.env.COZE_API_TOKEN  || '';
  const COZE_WORKFLOW_ID = process.env.COZE_WORKFLOW_ID || '';

  const { key_words, time, cookie } = req.body;

  if (!key_words || !key_words.trim()) {
    res.json({ code: 4000, message: '关键词不能为空', data: null });
    return;
  }
  if (!cookie || !cookie.trim()) {
    res.json({ code: 4000, message: 'Cookie不能为空', data: null });
    return;
  }
  if (key_words.length > 100) {
    res.json({ code: 4000, message: '关键词不能超过100个字符', data: null });
    return;
  }

  const sortType = time !== undefined ? Number(time) : 0;
  if (sortType < 0 || sortType > 4) {
    res.json({ code: 4000, message: '排序方式无效', data: null });
    return;
  }

  if (!COZE_API_TOKEN || !COZE_WORKFLOW_ID) {
    res.json({ code: 5000, message: 'Coze API未配置，请设置COZE_API_TOKEN和COZE_WORKFLOW_ID环境变量', data: null });
    return;
  }

  const runId = crypto.randomUUID();
  const run: WorkflowRun = { status: 'running', steps: [], errorMsg: '', debugUrl: '', startedAt: new Date(), abortController: null };
  runs.set(runId, run);

  // 30分钟后自动清理
  setTimeout(() => runs.delete(runId), 30 * 60 * 1000);

  // 立即返回 runId，后台处理 Coze SSE 流
  res.json({ code: 200, message: 'ok', data: { runId } });

  // 后台异步处理
  (async () => {
    try {
      const abortController = new AbortController();
      run.abortController = abortController;

      const cozeRes = await axios.post(
        COZE_STREAM_URL,
        {
          workflow_id: COZE_WORKFLOW_ID,
          parameters: { key_words: key_words.trim(), time: sortType, cookie: cookie.trim() },
        },
        {
          headers: {
            Authorization: `Bearer ${COZE_API_TOKEN}`,
            'Content-Type': 'application/json',
          },
          responseType: 'stream',
          timeout: 300000,
          validateStatus: () => true,
          signal: abortController.signal,
        }
      );

      if (cozeRes.status !== 200) {
        let body = '';
        cozeRes.data.on('data', (c: Buffer) => { body += c.toString(); });
        cozeRes.data.on('end', () => {
          try {
            const err = JSON.parse(body);
            run.status = 'error';
            run.errorMsg = err.msg || err.message || `Coze API请求失败: ${cozeRes.status}`;
          } catch {
            run.status = 'error';
            run.errorMsg = `Coze API请求失败: ${cozeRes.status}`;
          }
        });
        return;
      }

      let buffer = '';
      let currentEvent = '';

      cozeRes.data.on('data', (chunk: Buffer) => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trimEnd();
          if (trimmed.startsWith('event:')) {
            currentEvent = trimmed.slice(6).trim().toLowerCase();
          } else if (trimmed.startsWith('data:')) {
            const dataStr = trimmed.slice(5).trim();
            if (dataStr === '[DONE]') { run.status = 'done'; continue; }
            try {
              const data = JSON.parse(dataStr);
              if (currentEvent === 'message') {
                const seqId = String(data.node_seq_id ?? '');
                const idx = run.steps.findIndex(s => s.seqId === seqId);
                if (idx >= 0) {
                  run.steps[idx].content += data.content ?? '';
                  run.steps[idx].isFinish = !!data.node_is_finish;
                } else {
                  run.steps.push({
                    seqId,
                    nodeTitle: data.node_title ?? '执行中',
                    content: data.content ?? '',
                    isFinish: !!data.node_is_finish,
                  });
                }
              } else if (currentEvent === 'error') {
                run.status = 'error';
                run.errorMsg = data.error_message || data.message || '工作流执行出错';
              } else if (currentEvent === 'done') {
                run.status = 'done';
                if (data.debug_url) run.debugUrl = data.debug_url;
              }
            } catch { /* ignore */ }
          }
        }
      });

      cozeRes.data.on('end', () => {
        if (run.status === 'running') run.status = 'done';
      });

      cozeRes.data.on('error', (err: Error) => {
        run.status = 'error';
        run.errorMsg = err.message;
      });
    } catch (err: unknown) {
      run.status = 'error';
      run.errorMsg = err instanceof Error ? err.message : '工作流触发失败';
    }
  })();
});

// ─────────────────────────────────────────────────────────────
// GET /api/workflow/progress/:runId — 查询当前执行进度
// ─────────────────────────────────────────────────────────────
router.get('/progress/:runId', async (req: Request, res: Response) => {
  const { runId } = req.params;
  const run = runs.get(runId);
  if (!run) {
    res.json({ code: 200, message: 'ok', data: { status: 'expired' } });
    return;
  }

  // 查询工作流启动后新增的笔记数量
  let savedCount = 0;
  try {
    savedCount = await prisma.redBookNote.count({
      where: { createdAt: { gte: run.startedAt } },
    });
  } catch {}

  res.json({
    code: 200,
    message: 'ok',
    data: {
      status: run.status,
      steps: run.steps,
      errorMsg: run.errorMsg,
      debugUrl: run.debugUrl,
      savedCount,
    },
  });
});

// ─────────────────────────────────────────────────────────────
// POST /api/workflow/stop/:runId — 停止工作流
// ─────────────────────────────────────────────────────────────
router.post('/stop/:runId', (req: Request, res: Response) => {
  const { runId } = req.params;
  const run = runs.get(runId);
  if (!run) {
    res.json({ code: 200, message: '工作流不存在或已过期', data: null });
    return;
  }
  if (run.status !== 'running') {
    res.json({ code: 200, message: '工作流已结束', data: null });
    return;
  }

  // 中止 Coze API 流
  if (run.abortController) {
    run.abortController.abort();
  }
  run.status = 'done';
  run.errorMsg = '';

  res.json({ code: 200, message: '工作流已停止', data: null });
});

export default router;
