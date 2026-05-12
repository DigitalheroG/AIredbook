import { Router, Request, Response } from 'express';
import axios from 'axios';
import { prisma } from '../lib/prisma';
import { getUserId } from '../lib/auth-context';

const router = Router();
const mcBase = () => `http://127.0.0.1:${process.env.MEDIACRAWLER_PORT || '8080'}`;
const MC_TIMEOUT = 15000;

// ── 通用代理函数 ──────────────────────────────────────────
async function mcGet(path: string, params?: Record<string, unknown>) {
  const res = await axios.get(`${mcBase()}${path}`, { params, timeout: MC_TIMEOUT });
  return res.data;
}

async function mcPost(path: string, body?: unknown) {
  const res = await axios.post(`${mcBase()}${path}`, body, { timeout: MC_TIMEOUT });
  return res.data;
}

function mcError(res: Response, err: unknown) {
  const e = err as NodeJS.ErrnoException;
  if (e.code === 'ECONNREFUSED' || e.code === 'ECONNRESET') {
    return res.json({ code: 503, message: 'MediaCrawler 未启动，请先在 MediaCrawler 目录运行: uv run python -m api.main', data: null });
  }
  const msg = e instanceof Error ? e.message : '请求失败';
  return res.status(500).json({ code: 500, message: msg, data: null });
}

// ── 爬虫控制 ─────────────────────────────────────────────

// GET /api/crawler/status
router.get('/status', async (_req: Request, res: Response) => {
  try {
    const data = await mcGet('/api/crawler/status');
    res.json({ code: 200, data });
  } catch (err) { mcError(res, err); }
});

// GET /api/crawler/logs
router.get('/logs', async (req: Request, res: Response) => {
  try {
    const limit = Number(req.query.limit) || 200;
    const raw = await mcGet('/api/crawler/logs', { limit });

    // 兼容 MediaCrawler 多种响应格式
    let logs: unknown[] = [];
    if (Array.isArray(raw))              logs = raw;
    else if (Array.isArray(raw?.logs))   logs = raw.logs;
    else if (Array.isArray(raw?.data))   logs = raw.data;
    else if (Array.isArray(raw?.items))  logs = raw.items;

    // 归一化每条日志的字段名
    const normalized = logs.map((e: unknown, idx: number) => {
      const entry = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>;
      return {
        id:        entry.id        ?? entry.log_id    ?? idx,
        timestamp: entry.timestamp ?? entry.time      ?? entry.created_at ?? '',
        level:     String(entry.level ?? entry.type ?? 'info').toLowerCase(),
        message:   entry.message   ?? entry.content   ?? entry.msg ?? entry.text ?? JSON.stringify(entry),
      };
    });

    res.json({ code: 200, data: normalized });
  } catch (err) { mcError(res, err); }
});

// POST /api/crawler/start
router.post('/start', async (req: Request, res: Response) => {
  try {
    const { platform, login_type, crawler_type, keywords, specified_ids, creator_ids,
            start_page, max_count, cookies, headless } = req.body;
    const payload: Record<string, unknown> = {
      platform:         platform || 'xhs',
      login_type:       login_type || 'cookie',
      crawler_type:     crawler_type || 'search',
      save_option:      'json',
      enable_comments:  false,
      enable_sub_comments: false,
      headless:         headless ?? false,
    };
    if (cookies)       payload.cookies       = cookies;
    if (keywords)      payload.keywords      = keywords;
    if (specified_ids) payload.specified_ids = specified_ids;
    if (creator_ids)   payload.creator_ids   = creator_ids;
    if (start_page)    payload.start_page    = start_page;
    if (max_count)     payload.max_count     = max_count;

    const data = await mcPost('/api/crawler/start', payload);
    res.json({ code: 200, data });
  } catch (err) { mcError(res, err); }
});

// POST /api/crawler/stop
router.post('/stop', async (_req: Request, res: Response) => {
  try {
    const data = await mcPost('/api/crawler/stop');
    res.json({ code: 200, data });
  } catch (err) { mcError(res, err); }
});

// ── 数据文件 ──────────────────────────────────────────────

// GET /api/crawler/files
router.get('/files', async (_req: Request, res: Response) => {
  try {
    const data = await mcGet('/api/data/files');
    res.json({ code: 200, data });
  } catch (err) { mcError(res, err); }
});

// GET /api/crawler/file?path=xhs/json/xxx.json
router.get('/file', async (req: Request, res: Response) => {
  try {
    const filePath = String(req.query.path || '');
    if (!filePath) return res.json({ code: 400, message: '缺少 path 参数', data: null });
    const data = await mcGet(`/api/data/files/${filePath}`, { preview: true, limit: 300 });
    return res.json({ code: 200, data });
  } catch (err) { return mcError(res, err); }
});

// ── 保存到笔记数据 ────────────────────────────────────────

/** 解析点赞/收藏数（兼容 "1万"、"9909" 等格式） */
function parseCount(v: unknown): number {
  const s = String(v || '0').replace(/,/g, '').trim();
  if (s.endsWith('万')) return Math.round(parseFloat(s) * 10000);
  if (s.endsWith('w') || s.endsWith('W')) return Math.round(parseFloat(s) * 10000);
  return parseInt(s, 10) || 0;
}

/** 时间戳（ms）转日期字符串 */
function tsToDate(v: unknown): string {
  const n = Number(v);
  if (!n) return '';
  return new Date(n > 1e12 ? n : n * 1000).toISOString().slice(0, 10);
}

/** 逗号分隔 URL 列表 → JSON 数组字符串 */
function imageListToJson(v: unknown): string {
  const s = String(v || '').trim();
  if (!s) return '';
  const arr = s.split(',').map(u => u.trim()).filter(Boolean);
  if (arr.length <= 1) return arr[0] || '';
  return JSON.stringify(arr);
}

/** 通用字段映射（兼容多平台） */
function mapToNote(item: Record<string, unknown>) {
  // URL / 唯一键
  const noteUrl = String(
    item.note_url || item.aweme_id || item.video_id ||
    item.bili_id  || item.weibo_id || item.tieba_id || item.content_id || ''
  ).trim();

  // 封面图：image_list (xhs/weibo), video_cover_url (dy/ks), pic (bili)
  const rawImage = item.image_list || item.video_cover_url || item.pic || '';
  const imageUrl = imageListToJson(rawImage);

  // 时间：time (xhs ms), create_time (dy/ks ms), pubdate (bili s)
  const createTime = tsToDate(item.time || item.create_time || item.pubdate || item.publish_time);

  return {
    noteUrl,
    title:          String(item.title          || item.aweme_desc      || ''),
    nickname:       String(item.nickname        || item.author_name     || item.uploader || ''),
    imageUrl,
    desc:           String(item.desc            || item.aweme_desc      || item.abstract || ''),
    likedCount:     parseCount(item.liked_count  || item.digg_count     || item.like_count || 0),
    collectedCount: parseCount(item.collected_count || item.collect_count || 0),
    commentCount:   parseCount(item.comment_count || 0),
    shareCount:     parseCount(item.share_count  || item.repost_count   || 0),
    gImage:         imageUrl,
    gxWenan:        String(item.desc || item.aweme_desc || item.abstract || ''),
    fxWenan:        '',
    prompt:         '',
    createTime,
  };
}

// POST /api/crawler/save
// body: { items: Record<string, unknown>[] }
router.post('/save', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const items: Record<string, unknown>[] = req.body.items || [];
    if (!items.length) return res.json({ code: 400, message: '没有选中任何数据', data: null });
    if (items.length > 500) return res.json({ code: 400, message: '单次最多保存 500 条', data: null });

    const results = { created: 0, updated: 0, failed: 0, errors: [] as string[] };

    for (const item of items) {
      const mapped = mapToNote(item);
      if (!mapped.noteUrl) {
        results.failed++;
        results.errors.push(`无法识别唯一键: ${JSON.stringify(item).slice(0, 80)}`);
        continue;
      }
      try {
        const existing = await prisma.redBookNote.findUnique({
          where: { userId_noteUrl: { userId, noteUrl: mapped.noteUrl } },
        });
        if (existing) {
          await prisma.redBookNote.update({
            where: { userId_noteUrl: { userId, noteUrl: mapped.noteUrl } },
            data: mapped,
          });
          results.updated++;
        } else {
          await prisma.redBookNote.create({ data: { ...mapped, userId } });
          results.created++;
        }
      } catch (e) {
        results.failed++;
        results.errors.push(`${mapped.noteUrl}: ${e instanceof Error ? e.message : '写入失败'}`);
      }
    }

    return res.json({
      code: 200,
      message: `保存完成：新增 ${results.created} 条，更新 ${results.updated} 条，失败 ${results.failed} 条`,
      data: results,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '保存失败';
    return res.status(500).json({ code: 500, message: msg, data: null });
  }
});

export default router;
