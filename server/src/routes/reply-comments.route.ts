import { Router, Request, Response } from 'express';
import { chromium, Browser, BrowserContext } from 'playwright';
import { prisma } from '../lib/prisma';
import crypto from 'crypto';

const router = Router();

// ── 类型 ──────────────────────────────────────────────────
interface TaskLog { time: string; text: string; level: 'info' | 'success' | 'error' | 'warn'; }

export interface ConversationItem {
  id: string;
  name: string;
  avatar: string;
  lastMessage: string;
  userId: string;
}

interface ReplyTask {
  id: string;
  phase: 'fetching' | 'ready' | 'sending' | 'done' | 'stopped' | 'error';
  logs: TaskLog[];
  conversations: ConversationItem[];
  browser?: Browser;
  context?: BrowserContext;
  stopRequested: boolean;
  processed: number;
  total: number;
}

const tasks = new Map<string, ReplyTask>();

// ── 工具 ──────────────────────────────────────────────────
function nowStr() { return new Date().toLocaleTimeString('zh-CN', { hour12: false }); }

function addLog(task: ReplyTask, text: string, level: TaskLog['level'] = 'info') {
  task.logs.push({ time: nowStr(), text, level });
  console.log(`[ReplyComments][${level}] ${text}`);
}

async function injectCookies(context: BrowserContext, cookieStr: string) {
  const cookies = cookieStr.split(';').map(c => c.trim()).filter(Boolean).map(c => {
    const eq = c.indexOf('=');
    return { name: c.slice(0, eq).trim(), value: c.slice(eq + 1).trim(), domain: '.xiaohongshu.com', path: '/' };
  }).filter(c => c.name && c.value);
  if (cookies.length) await context.addCookies(cookies);
}

async function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

// ── 获取收件箱 ─────────────────────────────────────────────
async function fetchInboxTask(task: ReplyTask, cookieStr: string) {
  let browser: Browser | undefined;
  try {
    addLog(task, '启动浏览器，正在读取私信列表...');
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
    task.context = context;
    await injectCookies(context, cookieStr);

    const page = await context.newPage();
    addLog(task, '正在打开小红书...');
    await page.goto('https://www.xiaohongshu.com/explore', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(2500);

    // 验证登录
    if (page.url().includes('login')) {
      addLog(task, 'Cookie 已过期，请重新登录账号', 'error');
      task.phase = 'error';
      return;
    }
    addLog(task, '登录验证成功', 'success');

    // 尝试直接访问私信页面
    addLog(task, '正在打开私信中心...');
    await page.goto('https://www.xiaohongshu.com/user/im', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await sleep(3000);

    // 如果重定向到其他页，尝试找消息图标
    const curUrl = page.url();
    if (!curUrl.includes('/user/im')) {
      addLog(task, '尝试通过页面导航打开消息...', 'warn');
      // 找到并点击消息/通知图标
      const msgSelectors = [
        '[class*="message"][class*="icon"]',
        '[href*="/user/im"]',
        '[class*="im-icon"]',
        '[class*="chat"]',
        'a[href*="message"]',
      ];
      let clicked = false;
      for (const sel of msgSelectors) {
        try {
          const el = page.locator(sel).first();
          if (await el.isVisible({ timeout: 1000 })) {
            await el.click();
            await sleep(2000);
            clicked = true;
            addLog(task, `通过导航打开消息 (${sel})`);
            break;
          }
        } catch { /* skip */ }
      }
      if (!clicked) {
        addLog(task, '无法定位到私信入口，尝试通知中心...', 'warn');
        await page.goto('https://www.xiaohongshu.com/user/im/chat/list', { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
        await sleep(3000);
      }
    }

    // 提取会话列表
    addLog(task, '正在读取私信会话...');
    const conversations = await page.evaluate((): ConversationItem[] => {
      const items: ConversationItem[] = [];

      // 多种选择器尝试
      const selectors = [
        '[class*="conversation-item"]',
        '[class*="chat-item"]',
        '[class*="im-item"]',
        '[class*="session-item"]',
        '[class*="msg-item"]',
      ];

      for (const sel of selectors) {
        const els = Array.from(document.querySelectorAll(sel));
        if (els.length === 0) continue;

        for (let i = 0; i < Math.min(els.length, 30); i++) {
          const el = els[i] as HTMLElement;
          // 提取用户名
          const nameEl = el.querySelector('[class*="name"], [class*="title"], [class*="nickname"]');
          const name = nameEl?.textContent?.trim() || `用户${i + 1}`;
          // 提取最后消息
          const msgEl = el.querySelector('[class*="last-msg"], [class*="content"], [class*="message"]');
          const lastMessage = msgEl?.textContent?.trim() || '';
          // 提取头像
          const avatarEl = el.querySelector('img');
          const avatar = (avatarEl as HTMLImageElement)?.src || '';
          // 生成ID
          const userId = el.getAttribute('data-user-id') || el.getAttribute('data-id') || String(i);

          items.push({ id: String(i), name, avatar, lastMessage, userId });
        }
        if (items.length > 0) break;
      }

      return items;
    }) as ConversationItem[];

    if (conversations.length === 0) {
      addLog(task, '⚠️ 未找到私信会话（可能页面结构不同或暂无私信）', 'warn');
    } else {
      addLog(task, `✅ 找到 ${conversations.length} 个私信会话`, 'success');
    }

    task.conversations = conversations;
    task.phase = 'ready';

    // 保持浏览器打开供后续发送使用（不关闭）
  } catch (e) {
    task.phase = 'error';
    addLog(task, `❌ 获取私信列表失败: ${e instanceof Error ? e.message : String(e)}`, 'error');
    if (browser) await browser.close().catch(() => {});
    task.browser = undefined;
    task.context = undefined;
  }
}

// ── 发送私信 ───────────────────────────────────────────────
async function sendMessagesTask(task: ReplyTask, message: string, selectedIds: string[]) {
  if (!task.context || !task.browser) {
    addLog(task, '浏览器已关闭，请重新获取会话列表', 'error');
    task.phase = 'error';
    return;
  }

  const targetConvs = selectedIds.length > 0
    ? task.conversations.filter(c => selectedIds.includes(c.id))
    : task.conversations;

  task.phase = 'sending';
  task.total = targetConvs.length;
  task.processed = 0;

  addLog(task, `开始向 ${targetConvs.length} 个客户发送私信...`);

  const pages = task.context.pages();
  const page = pages.length > 0 ? pages[0] : await task.context.newPage();

  for (const conv of targetConvs) {
    if (task.stopRequested) break;

    try {
      addLog(task, `📨 向「${conv.name}」发送消息...`);

      // 在会话列表中找到对应会话并点击
      const convSelectors = [
        `[class*="conversation-item"]:nth-child(${Number(conv.id) + 1})`,
        `[class*="chat-item"]:nth-child(${Number(conv.id) + 1})`,
        `[class*="session-item"]:nth-child(${Number(conv.id) + 1})`,
        `[data-user-id="${conv.userId}"]`,
        `[data-id="${conv.userId}"]`,
      ];

      let clickedConv = false;
      for (const sel of convSelectors) {
        try {
          const el = page.locator(sel).first();
          if (await el.isVisible({ timeout: 1000 })) {
            await el.click();
            await sleep(2000);
            clickedConv = true;
            break;
          }
        } catch { /* skip */ }
      }

      if (!clickedConv) {
        addLog(task, `⚠️ 未能点击「${conv.name}」的会话`, 'warn');
        continue;
      }

      // 找到输入框并输入
      const inputSelectors = [
        '[class*="input-area"] div[contenteditable]',
        '[class*="message-input"] div[contenteditable]',
        '[class*="send-input"] div[contenteditable]',
        'div[contenteditable="true"][class*="input"]',
        '[class*="chat-input"] input',
        '[class*="msg-input"] div[contenteditable]',
      ];

      let sent = false;
      for (const sel of inputSelectors) {
        try {
          const el = page.locator(sel).first();
          if (await el.isVisible({ timeout: 2000 })) {
            await el.click();
            await sleep(300);
            await el.fill('');
            await el.type(message, { delay: 40 });
            await sleep(500);

            // 发送按钮
            const sendBtnSelectors = [
              'button:has-text("发送")',
              '[class*="send-btn"]',
              '[class*="sendBtn"]',
              'button[type="submit"]',
            ];
            for (const btnSel of sendBtnSelectors) {
              try {
                const btn = page.locator(btnSel).first();
                if (await btn.isVisible({ timeout: 1000 })) {
                  await btn.click();
                  await sleep(1500);
                  task.processed++;
                  addLog(task, `✅ 已发送给「${conv.name}」(${task.processed}/${task.total})`, 'success');
                  sent = true;
                  break;
                }
              } catch { /* skip */ }
            }
            // 也尝试 Enter 键发送
            if (!sent) {
              await el.press('Enter');
              await sleep(1500);
              task.processed++;
              addLog(task, `✅ 已发送给「${conv.name}」(Enter 发送)`, 'success');
              sent = true;
            }
            if (sent) break;
          }
        } catch { /* try next */ }
      }

      if (!sent) {
        addLog(task, `⚠️ 未能向「${conv.name}」发送消息`, 'warn');
      }

      // 返回会话列表
      await page.goBack({ timeout: 10000 }).catch(() => {});
      await sleep(1500);

    } catch (e) {
      addLog(task, `⚠️ 发送给「${conv.name}」时出错: ${e instanceof Error ? e.message : String(e)}`, 'warn');
    }
  }

  task.phase = task.stopRequested ? 'stopped' : 'done';
  addLog(
    task,
    task.stopRequested ? '任务已手动停止' : `🎉 发送完成！共发送 ${task.processed}/${task.total} 条私信`,
    task.stopRequested ? 'warn' : 'success',
  );

  // 完成后关闭浏览器
  if (task.browser) {
    await task.browser.close().catch(() => {});
    task.browser = undefined;
    task.context = undefined;
  }
}

// ─────────────────────────────────────────────────────────────
// POST /api/reply-comments/fetch  — 获取私信列表
// ─────────────────────────────────────────────────────────────
router.post('/fetch', async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  const { accountId } = req.body as { accountId: number };
  if (!accountId) { res.json({ code: 4001, message: '请选择账号', data: null }); return; }

  const account = await prisma.socialAccount.findUnique({ where: { id: Number(accountId) } });
  if (!account || account.userId !== userId) { res.json({ code: 4004, message: '账号不存在', data: null }); return; }
  if (!account.cookies) { res.json({ code: 4002, message: '该账号尚未登录，请先完成 Cookie 登录', data: null }); return; }

  const taskId = crypto.randomUUID();
  const task: ReplyTask = {
    id: taskId, phase: 'fetching', logs: [],
    conversations: [], stopRequested: false, processed: 0, total: 0,
  };
  tasks.set(taskId, task);
  res.json({ code: 200, message: '开始获取私信列表', data: { taskId } });

  fetchInboxTask(task, account.cookies);
});

// ─────────────────────────────────────────────────────────────
// POST /api/reply-comments/send  — 发送私信
// ─────────────────────────────────────────────────────────────
router.post('/send', async (req: Request, res: Response) => {
  const { taskId, message, selectedIds = [] } = req.body as {
    taskId: string; message: string; selectedIds?: string[];
  };

  if (!taskId || !message?.trim()) {
    res.json({ code: 4001, message: '缺少 taskId 或消息内容', data: null }); return;
  }

  const task = tasks.get(taskId);
  if (!task) { res.json({ code: 4004, message: '任务不存在或已过期', data: null }); return; }
  if (task.phase !== 'ready') {
    res.json({ code: 4003, message: `当前状态 (${task.phase}) 不可发送，请先获取会话列表`, data: null }); return;
  }

  res.json({ code: 200, message: '开始发送私信', data: null });
  sendMessagesTask(task, message, selectedIds);
});

// ─────────────────────────────────────────────────────────────
// GET /api/reply-comments/status/:taskId
// ─────────────────────────────────────────────────────────────
router.get('/status/:taskId', (req: Request, res: Response) => {
  const task = tasks.get(req.params.taskId);
  if (!task) {
    res.json({ code: 200, message: 'ok', data: { phase: 'expired', logs: [], conversations: [], processed: 0, total: 0 } }); return;
  }
  res.json({
    code: 200, message: 'ok',
    data: { phase: task.phase, logs: task.logs, conversations: task.conversations, processed: task.processed, total: task.total },
  });
});

// ─────────────────────────────────────────────────────────────
// POST /api/reply-comments/stop/:taskId
// ─────────────────────────────────────────────────────────────
router.post('/stop/:taskId', async (req: Request, res: Response) => {
  const task = tasks.get(req.params.taskId);
  if (!task) { res.json({ code: 4004, message: '任务不存在', data: null }); return; }
  task.stopRequested = true;
  if (task.browser) await task.browser.close().catch(() => {});
  task.phase = 'stopped';
  addLog(task, '任务已手动停止', 'warn');
  res.json({ code: 200, message: '已停止', data: null });
});

export default router;
