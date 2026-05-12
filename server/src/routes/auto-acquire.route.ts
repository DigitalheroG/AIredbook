import { Router, Request, Response } from 'express';
import { chromium, Browser, BrowserContext } from 'playwright';
import { prisma } from '../lib/prisma';
import crypto from 'crypto';

const router = Router();

// ── 类型 ──────────────────────────────────────────────────
interface TaskLog { time: string; text: string; level: 'info' | 'success' | 'error' | 'warn'; }
interface CommentedNote { url: string; title: string; time: string; }

interface AcquireTask {
  id: string;
  status: 'running' | 'stopped' | 'done' | 'error';
  logs: TaskLog[];
  browser?: Browser;
  stopRequested: boolean;
  processed: number;
  total: number;
  commentedNotes: CommentedNote[];
}

const tasks = new Map<string, AcquireTask>();

// ── 工具函数 ───────────────────────────────────────────────
function nowStr() { return new Date().toLocaleTimeString('zh-CN', { hour12: false }); }

function addLog(task: AcquireTask, text: string, level: TaskLog['level'] = 'info') {
  task.logs.push({ time: nowStr(), text, level });
  console.log(`[AutoAcquire][${level}] ${text}`);
}

async function injectCookies(context: BrowserContext, cookieStr: string) {
  const cookies = cookieStr.split(';').map(c => c.trim()).filter(Boolean).map(c => {
    const eq = c.indexOf('=');
    return { name: c.slice(0, eq).trim(), value: c.slice(eq + 1).trim(), domain: '.xiaohongshu.com', path: '/' };
  }).filter(c => c.name && c.value);
  if (cookies.length) await context.addCookies(cookies);
}

async function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

// ── 核心自动化 ─────────────────────────────────────────────
async function runAcquireTask(
  task: AcquireTask,
  cookieStr: string,
  keywords: string,
  replyText: string,
  maxPosts: number,
  intervalSec: number,
) {
  let browser: Browser | undefined;
  try {
    addLog(task, '启动浏览器...');
    try {
      browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    } catch {
      browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    }
    task.browser = browser;

    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      locale: 'zh-CN',
    });
    await injectCookies(context, cookieStr);

    const page = await context.newPage();
    addLog(task, '正在打开小红书...');
    await page.goto('https://www.xiaohongshu.com/explore', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(2500);

    // 验证登录状态
    const loginUrl = page.url();
    if (loginUrl.includes('login') || loginUrl.includes('signin')) {
      addLog(task, 'Cookie 已过期，请重新登录账号', 'error');
      task.status = 'error';
      return;
    }
    addLog(task, '登录状态验证成功', 'success');

    const kwList = keywords.split(',').map((k: string) => k.trim()).filter(Boolean);

    for (const kw of kwList) {
      if (task.stopRequested || task.processed >= maxPosts) break;

      addLog(task, `🔍 搜索关键词: "${kw}"`);
      const searchUrl = `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(kw)}&source=web_note_feed_search&type=51`;
      await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await sleep(3000);

      // 滚动页面触发懒加载
      await page.evaluate(() => window.scrollBy(0, 600)).catch(() => {});
      await sleep(1500);

      // 尝试找笔记卡片（XHS 搜索结果页）
      const noteCardSelectors = [
        'section[class*="note"]',
        '[class*="note-item"]',
        '[class*="noteCard"]',
        '[class*="search-item"]',
        'a[href*="/explore/"]',
      ];

      let cardSelector = '';
      let noteCount = 0;
      for (const sel of noteCardSelectors) {
        try {
          const count = await page.locator(sel).count();
          if (count > 0) { noteCount = count; cardSelector = sel; break; }
        } catch { /* skip */ }
      }

      addLog(task, `找到 ${noteCount} 个笔记卡片 (${cardSelector || '无匹配'})`);
      if (noteCount === 0) {
        addLog(task, '未找到笔记卡片，请检查关键词或账号状态', 'warn');
        continue;
      }

      // 逐个点击笔记卡片
      for (let i = 0; i < noteCount && !task.stopRequested && task.processed < maxPosts; i++) {
        try {
          // 每次重新定位卡片（防止 DOM 更新导致引用失效）
          const card = page.locator(cardSelector).nth(i);
          if (!await card.isVisible({ timeout: 2000 }).catch(() => false)) continue;

          addLog(task, `💬 打开第 ${i + 1} 篇笔记...`);
          await card.click();
          await sleep(3000);
          // 等待右侧详情面板 或 跳转到详情页
          await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
          await sleep(1500);

          // 滚动到页面底部，确保评论框可见
          await page.evaluate(() => {
            // 尝试滚动侧边栏内容
            const scrollables = [
              document.querySelector('[class*="note-detail"]'),
              document.querySelector('[class*="detail-body"]'),
              document.querySelector('[class*="comments"]'),
              document.documentElement,
            ];
            for (const el of scrollables) {
              if (el) el.scrollTop = el.scrollHeight;
            }
          }).catch(() => {});
          await sleep(1000);

          // 调试：记录页面中所有 contenteditable 元素
          const debugInfo = await page.evaluate(() => {
            const editables = Array.from(document.querySelectorAll('[contenteditable]'));
            const inputBoxes = Array.from(document.querySelectorAll('[class*="input-box"]'));
            const contentEdits = Array.from(document.querySelectorAll('[class*="content-edit"]'));
            return {
              editableCount: editables.length,
              editableClasses: editables.map(e => e.className).slice(0, 3),
              inputBoxCount: inputBoxes.length,
              contentEditCount: contentEdits.length,
              currentUrl: location.href.slice(0, 80),
            };
          }).catch(() => null);
          if (debugInfo) {
            addLog(task, `可编辑元素: ${debugInfo.editableCount}个, input-box: ${debugInfo.inputBoxCount}个, content-edit: ${debugInfo.contentEditCount}个`);
            if (debugInfo.editableClasses.length) addLog(task, `class样本: ${debugInfo.editableClasses[0]}`);
          }

          // 先尝试点击 chat-wrapper / 说点什么 区域展开输入框
          const triggerSelectors = [
            '[class*="chat-wrapper"]',
            'span[class*="chat"]',
            'div[class*="interact-container"]',
          ];
          for (const sel of triggerSelectors) {
            try {
              const trigger = page.locator(sel).first();
              if (await trigger.isVisible({ timeout: 1500 })) {
                await trigger.click();
                await sleep(1000);
                break;
              }
            } catch { /* skip */ }
          }

          // 评论输入框选择器（基于 XHS 实际 DOM: div.input-box > div.content-edit）
          const commentSelectors = [
            '[class*="input-box"] [class*="content-edit"]',
            '[class*="content-edit"]',           // 直接匹配 content-edit 类
            '[contenteditable]',                  // 任意 contenteditable（兜底）
            'div[contenteditable="true"]',
            '[class*="comment-input"] [contenteditable]',
            '[class*="input-box"] [contenteditable]',
          ];

          let commented = false;
          for (const sel of commentSelectors) {
            try {
              const el = page.locator(sel).first();
              if (await el.isVisible({ timeout: 2000 })) {
                await el.click();
                await sleep(600);
                await el.fill('');
                await page.keyboard.type(replyText, { delay: 60 });
                await sleep(800);

                let submitted = false;
                const submitSelectors = [
                  'button:has-text("发布")',
                  '[class*="submit-btn"]',
                  '[class*="submitBtn"]',
                  'button[class*="publish"]',
                  '[class*="comment-submit"]',
                  'button:has-text("确定")',
                  '[class*="engage-bar"] button',
                ];
                for (const btnSel of submitSelectors) {
                  try {
                    const btn = page.locator(btnSel).first();
                    if (await btn.isVisible({ timeout: 1000 })) {
                      await btn.click();
                      submitted = true;
                      break;
                    }
                  } catch { /* skip */ }
                }
                if (!submitted) {
                  await page.keyboard.press('Enter');
                  submitted = true;
                }
                if (submitted) {
                  await sleep(2000);
                  // 记录已评论的笔记信息
                  const noteInfo = await page.evaluate(() => ({
                    url: location.href,
                    title: document.title || document.querySelector('h1')?.textContent || '',
                  })).catch(() => ({ url: page.url(), title: '' }));
                  task.commentedNotes.push({ url: noteInfo.url, title: noteInfo.title.slice(0, 60), time: nowStr() });
                  task.processed++;
                  addLog(task, `✅ 已评论 (${task.processed}/${maxPosts}): ${noteInfo.title.slice(0, 30) || noteInfo.url.slice(-30)}`, 'success');
                  commented = true;
                }
                if (commented) break;
              }
            } catch { /* try next selector */ }
          }

          if (!commented) {
            addLog(task, '⚠️ 未找到评论框，跳过此笔记', 'warn');
          }

          // 返回搜索结果页（关闭详情面板或后退）
          await page.goBack({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(async () => {
            await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
          });
          await sleep(2000);

          if (!task.stopRequested && task.processed < maxPosts) {
            addLog(task, `⏳ 等待 ${intervalSec}s 后继续...`);
            await sleep(intervalSec * 1000);
          }
        } catch (e) {
          addLog(task, `⚠️ 处理笔记出错: ${e instanceof Error ? e.message : String(e)}`, 'warn');
          // 出错后尝试返回搜索页
          await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
          await sleep(2000);
        }
      }
    }

    task.status = task.stopRequested ? 'stopped' : 'done';
    addLog(
      task,
      task.stopRequested ? '任务已手动停止' : `🎉 任务完成！共评论 ${task.processed} 篇笔记`,
      task.stopRequested ? 'warn' : 'success',
    );
  } catch (e) {
    task.status = 'error';
    addLog(task, `❌ 任务失败: ${e instanceof Error ? e.message : String(e)}`, 'error');
  } finally {
    if (browser) await browser.close().catch(() => {});
    task.browser = undefined;
  }
}

// ─────────────────────────────────────────────────────────────
// POST /api/auto-acquire/start
// ─────────────────────────────────────────────────────────────
router.post('/start', async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  const { accountId, keywords, replyText, maxPosts = 10, intervalSec = 20 } = req.body as {
    accountId: number; keywords: string; replyText: string; maxPosts?: number; intervalSec?: number;
  };

  if (!accountId || !keywords?.trim() || !replyText?.trim()) {
    res.json({ code: 4001, message: '请填写账号、关键词和回复内容', data: null }); return;
  }

  const account = await prisma.socialAccount.findUnique({ where: { id: Number(accountId) } });
  if (!account || account.userId !== userId) { res.json({ code: 4004, message: '账号不存在', data: null }); return; }
  if (!account.cookies) { res.json({ code: 4002, message: '该账号尚未登录，请先完成 Cookie 登录', data: null }); return; }

  const taskId = crypto.randomUUID();
  const task: AcquireTask = {
    id: taskId, status: 'running', logs: [],
    stopRequested: false, processed: 0, total: Number(maxPosts),
    commentedNotes: [],
  };
  tasks.set(taskId, task);
  res.json({ code: 200, message: '任务已启动', data: { taskId } });

  // 异步运行
  runAcquireTask(task, account.cookies, keywords, replyText, Number(maxPosts), Number(intervalSec));
});

// ─────────────────────────────────────────────────────────────
// GET /api/auto-acquire/status/:taskId
// ─────────────────────────────────────────────────────────────
router.get('/status/:taskId', (req: Request, res: Response) => {
  const task = tasks.get(req.params.taskId);
  if (!task) {
    res.json({ code: 200, message: 'ok', data: { status: 'expired', logs: [], processed: 0, total: 0 } }); return;
  }
  res.json({ code: 200, message: 'ok', data: { status: task.status, logs: task.logs, processed: task.processed, total: task.total, commentedNotes: task.commentedNotes } });
});

// ─────────────────────────────────────────────────────────────
// POST /api/auto-acquire/stop/:taskId
// ─────────────────────────────────────────────────────────────
router.post('/stop/:taskId', async (req: Request, res: Response) => {
  const task = tasks.get(req.params.taskId);
  if (!task) { res.json({ code: 4004, message: '任务不存在', data: null }); return; }
  task.stopRequested = true;
  if (task.browser) await task.browser.close().catch(() => {});
  task.status = 'stopped';
  addLog(task, '任务已手动停止', 'warn');
  res.json({ code: 200, message: '已停止', data: null });
});

export default router;
