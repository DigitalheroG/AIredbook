import { Router, Request, Response } from 'express';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { prisma } from '../lib/prisma';
import crypto from 'crypto';
import https from 'https';
import http from 'http';
import fs from 'fs';
import path from 'path';

const router = Router();

type Platform = 'creator' | 'main';

interface Session {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  accountId: number;
  platform: Platform;
  status: 'pending' | 'success' | 'expired';
  timer: ReturnType<typeof setTimeout>;
  initialCookieNames: Set<string>;
  initialCookieValues: Map<string, string>;
  capturedCookies: string;  // 从请求拦截中捕获的完整 cookie 字符串
  pollCount: number;        // 轮询次数，用于触发页面刷新
  crawlerMode?: boolean;    // 爬虫专用 QR 登录，不写 DB，登录成功后返回 cookie
  finalCookies?: string;    // crawlerMode 下，登录成功后捕获的 cookie
  verifyDetected?: boolean; // 检测到需要手机验证码
  qrScanned?: boolean;      // 已通过网络响应确认二维码被扫描
  reloadedAfterScan?: boolean; // 扫码后是否已触发过reload
  headed?: boolean;         // 浏览器是否可见（true = 用户在真实窗口里手动操作，禁止后端 reload/截屏 QR）
}

const sessions = new Map<string, Session>();

// ── 代理配置 ──────────────────────────────────────────────
const PROXY_CONFIG_FILE = path.join(process.cwd(), 'proxy-config.json');

interface ProxyConfig {
  enabled: boolean;
  server: string;    // e.g. "http://1.2.3.4:8080" or "socks5://1.2.3.4:1080"
  username?: string;
  password?: string;
}

function readProxyConfig(): ProxyConfig {
  try {
    if (fs.existsSync(PROXY_CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(PROXY_CONFIG_FILE, 'utf-8'));
    }
  } catch { /* ignore */ }
  return { enabled: false, server: '' };
}

// 解析代理 URL，支持 http://user:pass@host:port 格式
function parseProxyUrl(rawUrl: string): { server: string; username?: string; password?: string } {
  try {
    const u = new URL(rawUrl);
    const username = decodeURIComponent(u.username) || undefined;
    const password = decodeURIComponent(u.password) || undefined;
    u.username = '';
    u.password = '';
    const server = u.toString().replace(/\/$/, '');
    return { server, username, password };
  } catch {
    return { server: rawUrl };
  }
}

// 生成 Playwright newContext 的 proxy 选项
// 如果 server 是带查询参数的 API 地址（如四叶天代理），先请求它获取真实 ip:port
async function resolveProxyOptions(cfg: ProxyConfig): Promise<{ proxy?: { server: string; username?: string; password?: string } }> {
  if (!cfg.enabled || !cfg.server.trim()) return {};

  let serverUrl = cfg.server.trim();

  // 判断是否为代理 API 链接（含 ? 参数，且不是 socks5:// 协议）
  const isApiUrl = serverUrl.includes('?') && !serverUrl.startsWith('socks');
  if (isApiUrl) {
    try {
      console.log(`[Proxy] 检测到代理 API 链接，正在获取真实代理地址: ${serverUrl.slice(0, 80)}...`);
      const fetched = await new Promise<string>((resolve, reject) => {
        const mod = serverUrl.startsWith('https') ? https : http;
        const req = mod.get(serverUrl, { timeout: 8000 }, (res) => {
          let body = '';
          res.on('data', (chunk: Buffer) => { body += chunk.toString(); });
          res.on('end', () => resolve(body.trim()));
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('代理 API 请求超时')); });
      });
      // 取第一行，格式通常是 ip:port 或 ip:port\n...
      const firstLine = fetched.split(/[\r\n,;]/)[0].trim();
      if (!firstLine) throw new Error(`代理 API 返回内容为空: ${fetched}`);
      // 自动补 http:// 协议
      serverUrl = firstLine.startsWith('http') || firstLine.startsWith('socks')
        ? firstLine
        : `http://${firstLine}`;
      console.log(`[Proxy] 代理 API 返回真实地址: ${serverUrl}`);
    } catch (e) {
      console.error(`[Proxy] 获取代理地址失败: ${e}`);
      throw new Error(`获取代理地址失败: ${e instanceof Error ? e.message : e}`);
    }
  }

  const parsed = parseProxyUrl(serverUrl);
  const proxy: { server: string; username?: string; password?: string } = { server: parsed.server };
  const username = cfg.username?.trim() || parsed.username;
  const password = cfg.password?.trim() || parsed.password;
  if (username) proxy.username = username;
  if (password) proxy.password = password;
  console.log(`[Proxy] 使用代理: ${proxy.server}${username ? ' (需鉴权)' : ''}`);
  return { proxy };
}

// ── URL 常量 ──────────────────────────────────────────────
const CREATOR_LOGIN_URL = 'https://creator.xiaohongshu.com/login';
const MAIN_LOGIN_URL    = 'https://www.xiaohongshu.com/explore';

// ── 通用工具 ──────────────────────────────────────────────
function extractBase64FromDataUri(src: string): string {
  if (!src) return '';
  if (src.startsWith('data:image')) {
    const idx = src.indexOf(',');
    return idx >= 0 ? src.slice(idx + 1) : '';
  }
  return '';
}

async function fetchQrBase64(src: string): Promise<string> {
  if (!src) return '';
  if (src.startsWith('data:')) {
    const idx = src.indexOf(',');
    return idx >= 0 ? src.slice(idx + 1) : '';
  }
  if (!src.startsWith('http')) return src;
  return new Promise((resolve) => {
    const lib = src.startsWith('https') ? https : http;
    lib.get(src, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('base64')));
    }).on('error', () => resolve(''));
  });
}

// ── 主站 QR 提取 ──────────────────────────────────────────
// 主站 explore 页 → 点击"登录"按钮 → 弹出登录弹窗 → 提取二维码
async function triggerAndGetMainQr(page: Page): Promise<string> {
  // 1. 点击登录入口（尝试多种方式）
  try {
    // 尝试通过文本匹配点击"登录"
    const loginByText = page.getByText('登录', { exact: true }).first();
    await loginByText.click({ timeout: 5000 });
    await page.waitForTimeout(2000);
  } catch {
    try {
      // 备选：通过常见选择器
      const loginBtn = page.locator('.login-btn, [class*="login"] button, [class*="Login"] button, a[href*="login"]').first();
      await loginBtn.click({ timeout: 3000 });
      await page.waitForTimeout(2000);
    } catch {}
  }

  // 等待弹窗出现
  await page.waitForTimeout(1000);

  // 2. 优先按 class 名精确匹配二维码 img（小红书当前使用 class="qrcode-img"）
  try {
    const qrSelectors = [
      '[class*="qrcode-img"]',
      '[class*="qrcode"] img',
      '[class*="qr-code"] img',
      '[class*="QrCode"] img',
    ];
    for (const sel of qrSelectors) {
      try {
        const el = page.locator(sel).first();
        if (await el.isVisible({ timeout: 1500 })) {
          const src = await el.getAttribute('src') ?? '';
          if (src) {
            console.log(`[QR] class 精确匹配命中 ${sel}, src 前80:`, src.slice(0, 80));
            const b64 = extractBase64FromDataUri(src);
            if (b64) return b64;
            if (src.startsWith('http')) return fetchQrBase64(src);
          }
        }
      } catch {}
    }
  } catch (e) {
    console.log('[QR] class 精确匹配失败:', e);
  }

  // 3. 按 data: URI 匹配（二维码通常是 base64 内嵌图片，而非远程 URL）
  try {
    const qrSrc = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      for (const img of imgs) {
        const src = img.src || '';
        if (!src.startsWith('data:image')) continue;
        const cls = img.className.toLowerCase();
        if (cls.includes('avatar') || cls.includes('logo')) continue;
        // data: URI 的二维码通常体积较大（>5000 字符）
        if (src.length > 5000) return src;
      }
      return '';
    });
    if (qrSrc) {
      console.log('[QR] 通过 data:URI 匹配找到二维码 img');
      const b64 = extractBase64FromDataUri(qrSrc);
      if (b64) return b64;
    }
  } catch (e) {
    console.log('[QR] data:URI 匹配失败:', e);
  }

  // 4. 按尺寸兜底（naturalWidth 可能在 headless 下为 0，同时检查 clientWidth）
  try {
    const qrSrc = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      for (const img of imgs) {
        const w = img.naturalWidth || img.width || img.clientWidth;
        const h = img.naturalHeight || img.height || img.clientHeight;
        if (w >= 80 && h >= 80 && Math.abs(w - h) < 30) {
          const src = img.src;
          const cls = img.className.toLowerCase();
          if (cls.includes('avatar') || cls.includes('logo')) continue;
          if (src) return src;
        }
      }
      return '';
    });

    if (qrSrc) {
      console.log('[QR] 通过尺寸匹配找到二维码 img, src 前 80 字符:', qrSrc.slice(0, 80));
      const b64 = extractBase64FromDataUri(qrSrc);
      if (b64) return b64;
      if (qrSrc.startsWith('http')) return fetchQrBase64(qrSrc);
    }
  } catch (e) {
    console.log('[QR] 图片尺寸匹配失败:', e);
  }

  // 3. 尝试 canvas 元素（某些版本用 canvas 渲染二维码）
  try {
    const canvasSrc = await page.evaluate(() => {
      const canvases = Array.from(document.querySelectorAll('canvas'));
      for (const canvas of canvases) {
        const w = canvas.width;
        const h = canvas.height;
        if (w >= 100 && h >= 100 && Math.abs(w - h) < 20) {
          return canvas.toDataURL('image/png');
        }
      }
      return '';
    });
    if (canvasSrc) {
      console.log('[QR] 通过 canvas 找到二维码');
      return extractBase64FromDataUri(canvasSrc);
    }
  } catch {}

  // 4. 全页截图兜底（与服务平台一致）
  try {
    console.log('[QR] 所有方式均未找到二维码，尝试全页截图兜底...');
    const screenshot = await page.screenshot({ type: 'png' });
    return screenshot.toString('base64');
  } catch (e) {
    console.log('[QR] 截图兜底失败:', e);
  }

  console.log('[QR] 未找到二维码图片，返回空');
  return '';
}

async function readMainCurrentQr(page: Page): Promise<string> {
  // 1. 优先按 class 名精确匹配
  try {
    const qrSelectors = ['[class*="qrcode-img"]', '[class*="qrcode"] img', '[class*="qr-code"] img'];
    for (const sel of qrSelectors) {
      try {
        const el = page.locator(sel).first();
        if (await el.isVisible({ timeout: 800 })) {
          const src = await el.getAttribute('src') ?? '';
          if (src) {
            const b64 = extractBase64FromDataUri(src);
            if (b64) return b64;
            if (src.startsWith('http')) return fetchQrBase64(src);
          }
        }
      } catch {}
    }
  } catch {}

  // 2. data:URI 匹配
  try {
    const qrSrc = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      for (const img of imgs) {
        const src = img.src || '';
        if (!src.startsWith('data:image')) continue;
        const cls = img.className.toLowerCase();
        if (cls.includes('avatar') || cls.includes('logo')) continue;
        if (src.length > 5000) return src;
      }
      return '';
    });
    if (qrSrc) {
      const b64 = extractBase64FromDataUri(qrSrc);
      if (b64) return b64;
    }
  } catch {}

  // 3. 尺寸兜底
  try {
    const qrSrc = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      for (const img of imgs) {
        const w = img.naturalWidth || img.width || img.clientWidth;
        const h = img.naturalHeight || img.height || img.clientHeight;
        if (w >= 80 && h >= 80 && Math.abs(w - h) < 30) {
          const cls = img.className.toLowerCase();
          if (cls.includes('avatar') || cls.includes('logo')) continue;
          if (img.src) return img.src;
        }
      }
      return '';
    });
    if (qrSrc) {
      const b64 = extractBase64FromDataUri(qrSrc);
      if (b64) return b64;
      if (qrSrc.startsWith('http')) return fetchQrBase64(qrSrc);
    }
  } catch {}

  // canvas 兜底
  try {
    const canvasSrc = await page.evaluate(() => {
      const canvases = Array.from(document.querySelectorAll('canvas'));
      for (const canvas of canvases) {
        if (canvas.width >= 80 && canvas.height >= 80 && Math.abs(canvas.width - canvas.height) < 30) {
          return canvas.toDataURL('image/png');
        }
      }
      return '';
    });
    if (canvasSrc) return extractBase64FromDataUri(canvasSrc);
  } catch {}

  return '';
}

// ── 服务平台专用 QR 提取（切换后直接读取，不点击任何按钮）──────
async function readServicePlatformQr(page: Page): Promise<string> {
  // 1. 优先通过已知 class 精确定位二维码 img
  try {
    const knownClasses = ['.css-1lhmg90', '.css-wemwzq img', '[class*="qrcode"] img', '[class*="qr-code"] img'];
    for (const sel of knownClasses) {
      try {
        const el = page.locator(sel).first();
        if (await el.isVisible({ timeout: 1000 })) {
          const src = await el.getAttribute('src') || '';
          if (src) {
            console.log(`[ServiceQR] 精确 class 命中 ${sel}, src 前80:`, src.slice(0, 80));
            if (src.startsWith('data:')) {
              const idx = src.indexOf(',');
              return idx >= 0 ? src.slice(idx + 1) : '';
            }
            if (src.startsWith('http')) return fetchQrBase64(src);
          }
        }
      } catch {}
    }
  } catch (e) {
    console.log('[ServiceQR] 精确 class 提取失败:', e);
  }

  // 2. 兜底：找所有正方形 img（>=80px）
  try {
    const qrSrc = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      const candidates = imgs
        .map(img => ({
          el: img,
          src: img.src || img.getAttribute('src') || '',
          w: img.naturalWidth || img.width || img.clientWidth,
          h: img.naturalHeight || img.height || img.clientHeight,
        }))
        .filter(c => c.src && c.w >= 80 && c.h >= 80 && Math.abs(c.w - c.h) < 30)
        .sort((a, b) => b.w - a.w);

      for (const c of candidates) {
        const cls = (c.el.className || '').toLowerCase();
        const parentCls = ((c.el.parentElement?.className) || '').toLowerCase();
        if (cls.includes('avatar') || cls.includes('logo') || parentCls.includes('avatar')) continue;
        return c.src;
      }
      return '';
    });

    if (qrSrc) {
      console.log('[ServiceQR] 尺寸匹配找到 img 二维码, src 前80:', qrSrc.slice(0, 80));
      if (qrSrc.startsWith('data:')) {
        const idx = qrSrc.indexOf(',');
        return idx >= 0 ? qrSrc.slice(idx + 1) : '';
      }
      if (qrSrc.startsWith('http')) return fetchQrBase64(qrSrc);
    }
  } catch (e) {
    console.log('[ServiceQR] 尺寸匹配失败:', e);
  }

  // 3. canvas 兜底
  try {
    const canvasSrc = await page.evaluate(() => {
      const canvases = Array.from(document.querySelectorAll('canvas'));
      for (const c of canvases) {
        if (c.width >= 80 && c.height >= 80 && Math.abs(c.width - c.height) < 30) {
          return c.toDataURL('image/png');
        }
      }
      return '';
    });
    if (canvasSrc) {
      console.log('[ServiceQR] 找到 canvas 二维码');
      const idx = canvasSrc.indexOf(',');
      return idx >= 0 ? canvasSrc.slice(idx + 1) : '';
    }
  } catch (e) {
    console.log('[ServiceQR] canvas 提取失败:', e);
  }

  // 4. 全页截图兜底
  try {
    console.log('[ServiceQR] 尝试全页面截图兜底...');
    const screenshot = await page.screenshot({ type: 'png' });
    return screenshot.toString('base64');
  } catch (e) {
    console.log('[ServiceQR] 截图失败:', e);
  }

  return '';
}

// ── 通用：提取并保存 cookie ──────────────────────────────
async function extractAndSaveCookies(session: Session) {
  console.log(`[Cookie] 开始提取 ${session.platform} cookie...`);

  if (session.platform === 'creator') {
    // 合并策略：拦截的请求头 cookie + context.cookies() 取并集
    // 请求头中的 cookie 来自浏览器实际发送，通常最全；
    // 但 id_token 等字段有时在 unread_count 请求触发后才被写入 cookie store，
    // 所以还需要 context.cookies() 补充缺失字段。
    const cookieMap = new Map<string, string>();

    // ① 先把拦截到的请求头 cookie 解析进 map（作为基准）
    if (session.capturedCookies && session.capturedCookies.length > 0) {
      const raw = session.capturedCookies.startsWith('web/unread_count|')
        ? session.capturedCookies.slice('web/unread_count|'.length)
        : session.capturedCookies;
      for (const part of raw.split(';')) {
        const idx = part.indexOf('=');
        if (idx < 0) continue;
        const name = part.slice(0, idx).trim();
        const value = part.slice(idx + 1).trim();
        if (name) cookieMap.set(name, value);
      }
      console.log(`[Cookie] 从拦截请求头解析 ${cookieMap.size} 个 cookie`);
    }

    /** 从 context.cookies() 把 xhs 域 cookie 合并进 cookieMap */
    const mergeFromContext = async (label: string) => {
      try {
        const all = await session.context.cookies();
        for (const c of all.filter(c => c.domain.includes('xiaohongshu.com'))) {
          if (!cookieMap.has(c.name) || c.value.length > (cookieMap.get(c.name) || '').length) {
            cookieMap.set(c.name, c.value);
          }
        }
        console.log(`[Cookie] ${label}: cookieMap 现有 ${cookieMap.size} 个`);
      } catch (e) { console.log(`[Cookie] ${label} context.cookies() 异常:`, e); }
    };

    /** 立即把当前 cookieMap 写入数据库（哪怕后续步骤失败，也能保住这批数据） */
    const saveToDb = async (label: string) => {
      if (cookieMap.size === 0) return;
      try {
        const cs = Array.from(cookieMap.entries()).map(([n, v]) => `${n}=${v}`).join('; ');
        await prisma.socialAccount.update({
          where: { id: session.accountId },
          data: { cookies: cs, status: 'active' },
        });
        console.log(`[Cookie] ${label} 已保存 ${cookieMap.size} 个 cookie，长度 ${cs.length}`);
      } catch (e) { console.log(`[Cookie] ${label} 数据库写入失败:`, e); }
    };

    // ① 等当前页加载完毕，读一次（创作平台 cookie）
    try { await session.page.waitForLoadState('load', { timeout: 10000 }); } catch {}
    try { await session.page.waitForTimeout(3000); } catch {}
    await mergeFromContext('创作平台初读');

    // ★ 立即保存到数据库——后续步骤失败时也至少保住这批 cookie
    await saveToDb('创作平台初读');

    // ② 尝试访问主站同步更多 cookie（可失败，不影响上面已保存的数据）
    try {
      await session.page.goto('https://www.xiaohongshu.com/explore', {
        waitUntil: 'domcontentloaded', timeout: 15000,
      });
      try { await session.page.waitForTimeout(4000); } catch {}
      await mergeFromContext('主站');
      await saveToDb('主站合并');
    } catch (e) { console.log('[Cookie] 访问主站失败 (不影响已保存数据):', e); }

    const finalStr = Array.from(cookieMap.entries()).map(([n, v]) => `${n}=${v}`).join('; ');
    console.log(`[Cookie] 创作平台最终: ${cookieMap.size} 个，长度 ${finalStr.length}`);
    console.log(`[Cookie] 名称列表: ${[...cookieMap.keys()].join(', ')}`);
  } else {
    // 创作平台（creator.xiaohongshu.com）：保存到 mainCookies 字段
    // 合并策略：拦截的请求头 cookie + context.cookies() 取并集，始终以 context.cookies() 为权威来源补充
    const cookieMap = new Map<string, string>();

    // ① 先把拦截到的请求头 cookie 解析进 map（作为基准）
    if (session.capturedCookies && session.capturedCookies.length > 0) {
      const raw = session.capturedCookies;
      for (const part of raw.split(';')) {
        const idx = part.indexOf('=');
        if (idx < 0) continue;
        const name = part.slice(0, idx).trim();
        const value = part.slice(idx + 1).trim();
        if (name) cookieMap.set(name, value);
      }
      console.log(`[Cookie] 创作平台: 从拦截请求头解析 ${cookieMap.size} 个 cookie`);
    }

    // ② 从 context.cookies() 补充缺失字段（始终执行，确保获取登录后最新 cookie）
    try {
      const all = await session.context.cookies();
      for (const c of all.filter(c => c.domain.includes('xiaohongshu.com'))) {
        if (!cookieMap.has(c.name) || c.value.length > (cookieMap.get(c.name) || '').length) {
          cookieMap.set(c.name, c.value);
        }
      }
      console.log(`[Cookie] 创作平台: 合并 context.cookies() 后共 ${cookieMap.size} 个`);
    } catch (e) { console.log('[Cookie] 创作平台 context.cookies() 异常:', e); }

    const cookieString = Array.from(cookieMap.entries()).map(([n, v]) => `${n}=${v}`).join('; ');

    if (cookieString) {
      await prisma.socialAccount.update({
        where: { id: session.accountId },
        data: { mainCookies: cookieString },
      });
      console.log(`[Cookie] 创作平台 cookie 已保存到数据库，共 ${cookieMap.size} 个，长度 ${cookieString.length}`);
      console.log(`[Cookie] 创作平台 cookie 名称: ${[...cookieMap.keys()].join(', ')}`);
    } else {
      console.log('[Cookie] 创作平台: 未能获取到任何 cookie，跳过保存');
    }
  }
}

// ── 登录检测 ──────────────────────────────────────────────
async function checkCreatorLogin(session: Session): Promise<boolean> {
  console.log('[Login] 检查登录状态...');
  console.log('[Login] 已捕获 cookie 长度:', session.capturedCookies?.length || 0);

  // 策略1：检查是否捕获到 web/unread_count 请求的 cookie（最可靠）
  if (session.capturedCookies && session.capturedCookies.includes('web/unread_count')) {
    console.log('[Login] 创作平台：已捕获到 web/unread_count cookie，登录成功');
    return true;
  }

  // 策略2：检查 cookie 是否有显著变化（兜底方案）
  try {
    const currentCookies = await session.context.cookies();
    const xhsCurrent = currentCookies.filter(c => c.domain.includes('xiaohongshu.com'));

    // 检查是否有新增的重要 cookie
    const importantCookies = ['a1', 'web_session', 'id_token', 'access-token-creator'];
    let hasNewImportantCookie = false;

    for (const cookie of xhsCurrent) {
      if (importantCookies.includes(cookie.name) && !session.initialCookieNames.has(cookie.name)) {
        console.log(`[Login] 检测到新增重要 cookie: ${cookie.name}`);
        hasNewImportantCookie = true;
        break;
      }
      if (importantCookies.includes(cookie.name)) {
        const initialValue = session.initialCookieValues.get(cookie.name);
        if (initialValue && initialValue !== cookie.value) {
          console.log(`[Login] 检测到重要 cookie 值变化: ${cookie.name}`);
          hasNewImportantCookie = true;
          break;
        }
      }
    }

    if (hasNewImportantCookie) {
      console.log('[Login] 创作平台：检测到 cookie 变化，登录成功');
      return true;
    }
  } catch (e) {
    console.log('[Login] 检查 cookie 变化时出错:', e);
  }

  console.log('[Login] 暂未检测到登录成功');
  return false;
}

async function checkMainLogin(session: Session): Promise<boolean> {
  // 注意：pollCount 由外部 status 路由统一自增，这里不再重复 ++

  // 策略1（最优）：检查请求拦截是否已捕获到含 creator 凭证的 cookie
  if (session.capturedCookies) {
    const hasCreatorToken = session.capturedCookies.includes('customer-sso-sid') ||
                            session.capturedCookies.includes('access-token-creator');
    if (hasCreatorToken) {
      console.log('[Login] 服务平台：检测到 creator 凭证 cookie，登录成功，长度:', session.capturedCookies.length);
      return true;
    }
  }

  // 策略2：检查页面 URL 是否已离开登录页
  // 注意：扫码后可能跳转到 creator.xiaohongshu.com 主页，也可能跳转到 www.xiaohongshu.com
  try {
    const currentUrl = session.page.url();
    console.log(`[Login] 创作平台 poll=${session.pollCount} URL: ${currentUrl}`);
    const leftCreatorLogin = currentUrl.includes('creator.xiaohongshu.com') && !currentUrl.includes('/login');
    const redirectedToMain  = currentUrl.includes('www.xiaohongshu.com') && !currentUrl.includes('/login');
    if (leftCreatorLogin || redirectedToMain) {
      console.log('[Login] 创作平台：页面已离开登录页，跳转到:', currentUrl);
      return true;
    }
  } catch (e) {
    console.log('[Login] 检查 URL 异常:', e);
  }

  // 策略3：以下情况触发 reload：
  //   a) poll=3（首次，约7.5s，确认初始状态）
  //   b) 每隔4次轮询（poll=7,11,15,... 即每10s一次）
  //   c) 扫码已确认（qrScanned=true）且尚未做过扫码后的 reload
  // ⚠️ 有可见浏览器窗口时，禁止后台 reload —— 否则会把用户正在等待的「二次扫码确认」弹窗一起刷掉
  const regularReload = !session.headed && (session.pollCount === 3 || (session.pollCount > 3 && session.pollCount % 4 === 0));
  const scanReload = !session.headed && session.qrScanned === true && !session.reloadedAfterScan;
  if (regularReload || scanReload) {
    if (scanReload) session.reloadedAfterScan = true;
    console.log(`[Login] poll=${session.pollCount} 刷新页面 (scanReload=${scanReload})...`);
    try {
      await session.page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
      // 等待 4 秒（而非 2 秒），给 JavaScript 重定向足够时间完成
      await session.page.waitForTimeout(4000);
      const urlAfter = session.page.url();
      console.log(`[Login] 刷新后 URL: ${urlAfter}`);
      const reloadLeftCreator = urlAfter.includes('creator.xiaohongshu.com') && !urlAfter.includes('/login');
      const reloadOnMain      = urlAfter.includes('www.xiaohongshu.com') && !urlAfter.includes('/login');
      if (reloadLeftCreator || reloadOnMain) {
        console.log('[Login] 刷新后页面跳转，登录成功:', urlAfter);
        return true;
      }
      if (session.capturedCookies &&
         (session.capturedCookies.includes('customer-sso-sid') ||
          session.capturedCookies.includes('access-token-creator') ||
          session.capturedCookies.includes('creator-sso-sid'))) {
        return true;
      }
    } catch (e) {
      console.log('[Login] 刷新异常:', e);
    }
  }

  // 策略4：检查 context.cookies() 中是否存在 creator 凭证 cookie
  try {
    const cookies = await session.context.cookies();
    const xhsCookies = cookies.filter(c => c.domain.includes('xiaohongshu.com'));
    console.log(`[Login] context.cookies 共 ${xhsCookies.length} 个: ${xhsCookies.map(c => c.name).join(', ')}`);

    // 4a. 严格匹配已知 creator 凭证 cookie
    const AUTH_COOKIES = new Set(['customer-sso-sid', 'access-token-creator', 'web_session', 'creator-sso-sid', 'access-token']);
    for (const c of xhsCookies) {
      if (AUTH_COOKIES.has(c.name)) {
        const initial = session.initialCookieValues.get(c.name);
        if (!initial || initial !== c.value) {
          console.log('[Login] 服务平台 context.cookies 检测到 creator 凭证:', c.name);
          session.capturedCookies = xhsCookies.map(c => `${c.name}=${c.value}`).join('; ');
          return true;
        }
      }
    }

    // 4b. 扫码已确认时，检测任何新出现的有效 cookie（值长度 > 10）
    if (session.qrScanned) {
      const newCookies = xhsCookies.filter(c =>
        !session.initialCookieNames.has(c.name) && c.value.length > 10
      );
      if (newCookies.length > 0) {
        console.log('[Login] 服务平台：扫码后检测到新 cookie:', newCookies.map(c => c.name).join(', '));
        session.capturedCookies = xhsCookies.map(c => `${c.name}=${c.value}`).join('; ');
        return true;
      }
      // 4c. 检测任何 cookie 值变化（不只是新增）
      const changedCookies = xhsCookies.filter(c => {
        const initial = session.initialCookieValues.get(c.name);
        return initial !== undefined && initial !== c.value && c.value.length > 10;
      });
      if (changedCookies.length > 0) {
        console.log('[Login] 服务平台：扫码后检测到 cookie 值变化:', changedCookies.map(c => c.name).join(', '));
        session.capturedCookies = xhsCookies.map(c => `${c.name}=${c.value}`).join('; ');
        return true;
      }
    }

    // 4d. 超过一定轮询次数后，不再依赖 qrScanned，直接检测任何新增的有效业务 cookie
    // 避免因 qrScanned 未被设置而导致扫码成功但登录未被检测到
    if (session.pollCount >= 6) {
      const analyticsPrefix = ['_ga', '_gid', 'Hm_', 'CNZZDATA', 'locale', '__'];
      const newSignificantCookies = xhsCookies.filter(c =>
        !session.initialCookieNames.has(c.name) &&
        c.value.length > 10 &&
        !analyticsPrefix.some(prefix => c.name.startsWith(prefix))
      );
      if (newSignificantCookies.length > 0) {
        console.log('[Login] 创作平台：超过6次轮询检测到新业务 cookie:', newSignificantCookies.map(c => c.name).join(', '));
        session.capturedCookies = xhsCookies.map(c => `${c.name}=${c.value}`).join('; ');
        return true;
      }
    }
  } catch (e) {
    console.log('[Login] 检测异常:', e);
  }

  return false;
}

// 检测页面上是否出现了扫码后的二次验证码输入框
async function checkNeedVerification(page: Page): Promise<boolean> {
  try {
    // 记录页面上所有 input 元素，便于调试
    const allInputs = page.locator('input');
    const inputCount = await allInputs.count().catch(() => 0);
    console.log(`[Verify] 页面共有 ${inputCount} 个 input 元素`);
    for (let i = 0; i < Math.min(inputCount, 10); i++) {
      const el = allInputs.nth(i);
      const [placeholder, maxlength, type, name, visible] = await Promise.all([
        el.getAttribute('placeholder').catch(() => ''),
        el.getAttribute('maxlength').catch(() => ''),
        el.getAttribute('type').catch(() => ''),
        el.getAttribute('name').catch(() => ''),
        el.isVisible().catch(() => false),
      ]);
      console.log(`[Verify] input[${i}]: type=${type} name=${name} maxlength=${maxlength} placeholder=${placeholder} visible=${visible}`);
    }

    // 小红书扫码后二次验证的特征：name="xhs-pc-web-phone" 的手机号输入框
    // 验证码输入框在用户点击"发送验证码"后才显示，因此只需检测手机号输入框可见即可
    const hasPhoneForm = await page.locator('input[name="xhs-pc-web-phone"]').isVisible({ timeout: 500 }).catch(() => false);
    const hasCodeInput = await page.locator('input[placeholder*="验证码"]').isVisible({ timeout: 500 }).catch(() => false);

    if (hasPhoneForm) {
      console.log(`[Verify] ✅ 检测到手机号输入框，触发二次验证流程 (codeVisible=${hasCodeInput})`);
      return true;
    }

    // 兜底：OTP 分格输入（4+ 个 maxlength="1" 的独立 input）
    const singleInputCount = await page.locator('input[maxlength="1"]').count().catch(() => 0);
    if (singleInputCount >= 4) {
      console.log(`[Verify] ✅ 检测到 OTP 分格输入，共 ${singleInputCount} 个`);
      return true;
    }

    console.log('[Verify] 未检测到验证表单');
  } catch (e) {
    console.log('[Verify] 检测异常:', e);
  }
  return false;
}

function scheduleExpiry(sessionId: string) {
  const s = sessions.get(sessionId);
  if (!s) return;
  clearTimeout(s.timer);
  // 延长到 15 分钟，给 xhs 二次扫码确认 + 验证码 留充足时间
  s.timer = setTimeout(async () => {
    const sess = sessions.get(sessionId);
    if (sess) {
      sess.status = 'expired';
      await sess.browser.close().catch(() => {});
      sessions.delete(sessionId);
    }
  }, 15 * 60 * 1000);
}

// ─────────────────────────────────────────────────────────────
// GET  /api/playwright/proxy-config  — 读取代理配置
// POST /api/playwright/proxy-config  — 保存代理配置
// ─────────────────────────────────────────────────────────────
router.get('/proxy-config', (_req: Request, res: Response) => {
  res.json({ code: 200, data: readProxyConfig() });
});

router.post('/proxy-config', (req: Request, res: Response) => {
  const { enabled, server, username, password } = req.body as {
    enabled?: boolean; server?: string; username?: string; password?: string;
  };
  const cfg: ProxyConfig = {
    enabled: Boolean(enabled),
    server: (server || '').trim(),
    username: (username || '').trim() || undefined,
    password: (password || '').trim() || undefined,
  };
  fs.writeFileSync(PROXY_CONFIG_FILE, JSON.stringify(cfg, null, 2));
  console.log(`[Proxy] 配置已更新: enabled=${cfg.enabled} server=${cfg.server}`);
  res.json({ code: 200, message: '代理设置已保存', data: cfg });
});

// ─────────────────────────────────────────────────────────────
// POST /api/playwright/start-phone/:accountId?platform=creator|main
// 手机号登录：打开登录页，切换到手机号模式，等待用户通过前端输入手机号和验证码
// ─────────────────────────────────────────────────────────────
router.post('/start-phone/:accountId', async (req: Request, res: Response) => {
  const accountId = parseInt(req.params.accountId, 10);
  const platform = (req.query.platform as Platform) || 'creator';

  if (platform !== 'creator' && platform !== 'main') {
    res.json({ code: 4000, message: 'platform 参数无效', data: null });
    return;
  }

  const account = await prisma.socialAccount.findUnique({ where: { id: accountId } });
  if (!account) { res.json({ code: 4004, message: '账号不存在', data: null }); return; }

  // 关闭同账号同平台的旧 session
  for (const [sid, s] of sessions.entries()) {
    if (s.accountId === accountId && s.platform === platform) {
      clearTimeout(s.timer);
      await s.browser.close().catch(() => {});
      sessions.delete(sid);
    }
  }

  // 清空旧 cookie
  const clearData = platform === 'creator' ? { cookies: '', status: 'inactive' } : { mainCookies: '' };
  await prisma.socialAccount.update({ where: { id: accountId }, data: clearData });

  try {
    const wantHeadless = process.env.PLAYWRIGHT_HEADLESS === '1';
    let browser: Browser;
    try {
      browser = await chromium.launch({
        channel: 'chrome',
        headless: wantHeadless,
        args: ['--no-sandbox', '--disable-blink-features=AutomationControlled', '--start-maximized'],
      });
    } catch {
      browser = await chromium.launch({
        headless: wantHeadless,
        args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
      });
    }

    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      locale: 'zh-CN',
      ...await resolveProxyOptions(readProxyConfig()),
    });

    const page = await context.newPage();

    if (platform === 'creator') {
      // 主站（www.xiaohongshu.com）：打开登录弹窗，切换到手机号登录 Tab
      console.log('[PhoneLogin] 访问主站...');
      await page.goto('https://www.xiaohongshu.com/explore', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000);

      // 点击登录按钮打开弹窗
      try {
        await page.getByText('登录', { exact: true }).first().click({ timeout: 5000 });
        await page.waitForTimeout(1500);
      } catch {}

      // 主站登录弹窗右侧已直接显示手机号登录，无需切换 Tab
      // 等待弹窗加载完成即可
      console.log('[PhoneLogin] 等待手机号登录表单加载...');
    } else {
      // 服务平台（creator.xiaohongshu.com/login）：默认就是手机号登录，无需切换
      console.log('[PhoneLogin] 访问创作服务平台登录页...');
      await page.goto(CREATOR_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000);
    }

    // 验证手机号输入框是否存在（兼容主站和服务平台两种 placeholder）
    const hasPhoneInput = await page.locator(
      'input[placeholder="输入手机号"], input[name="xhs-pc-web-phone"], input[placeholder*="手机号"]'
    ).isVisible({ timeout: 5000 }).catch(() => false);
    if (!hasPhoneInput) {
      await browser.close();
      res.json({ code: 5001, message: '未能找到手机号输入框，请稍后重试', data: null });
      return;
    }
    console.log('[PhoneLogin] 手机号输入框已就绪');

    const sessionId = crypto.randomUUID();
    const timer = setTimeout(async () => {
      const s = sessions.get(sessionId);
      if (s) { s.status = 'expired'; await s.browser.close().catch(() => {}); sessions.delete(sessionId); }
    }, 5 * 60 * 1000);

    const initialCookies = await context.cookies();
    const xhsInitial = initialCookies.filter(c => c.domain.includes('xiaohongshu.com'));
    const initialCookieNames = new Set(xhsInitial.map(c => c.name));
    const initialCookieValues = new Map(xhsInitial.map(c => [c.name, c.value]));

    sessions.set(sessionId, {
      browser, context, page, accountId, platform,
      status: 'pending', timer,
      initialCookieNames, initialCookieValues,
      capturedCookies: '', pollCount: 0,
    });

    // 拦截请求捕获 cookie
    page.on('request', (req) => {
      const url = req.url();
      const cookieHeader = req.headers()['cookie'] || '';
      const sess = sessions.get(sessionId);
      if (url.includes('web/unread_count')) {
        if (sess && cookieHeader.length > 0) {
          sess.capturedCookies = 'web/unread_count|' + cookieHeader;
        }
        return;
      }
      if (url.includes('xiaohongshu.com')) {
        const currentLength = sess?.capturedCookies.length ?? 0;
        if (!sess?.capturedCookies?.includes('web/unread_count|') &&
            cookieHeader.length > currentLength &&
            (cookieHeader.includes('a1=') || cookieHeader.includes('id_token') || cookieHeader.includes('customer-sso-sid'))) {
          if (sess) sess.capturedCookies = cookieHeader;
        }
      }
    });

    res.json({ code: 200, message: '手机号登录已就绪，请输入手机号并获取验证码', data: { sessionId } });
  } catch (err) {
    res.json({ code: 5000, message: `启动失败: ${err instanceof Error ? err.message : '未知错误'}`, data: null });
  }
});

// ─────────────────────────────────────────────────────────────
// POST /api/playwright/start/:accountId?platform=creator|main
// ─────────────────────────────────────────────────────────────
router.post('/start/:accountId', async (req: Request, res: Response) => {
  const accountId = parseInt(req.params.accountId, 10);
  const platform = (req.query.platform as Platform) || 'creator';

  if (platform !== 'creator' && platform !== 'main') {
    res.json({ code: 4000, message: 'platform 参数无效，只支持 creator 或 main', data: null });
    return;
  }

  const account = await prisma.socialAccount.findUnique({ where: { id: accountId } });
  if (!account) { res.json({ code: 4004, message: '账号不存在', data: null }); return; }

  // 关闭同账号同平台的旧 session
  for (const [sid, s] of sessions.entries()) {
    if (s.accountId === accountId && s.platform === platform) {
      clearTimeout(s.timer);
      await s.browser.close().catch(() => {});
      sessions.delete(sid);
    }
  }

  // 开始新的扫码登录前，清空该平台旧的 cookie
  const clearData = platform === 'creator'
    ? { cookies: '', status: 'inactive' }
    : { mainCookies: '' };
  await prisma.socialAccount.update({
    where: { id: accountId },
    data: clearData,
  });
  console.log(`[Start] 已清空账号 ${accountId} 的 ${platform} 旧 cookie`);

  try {
    // 桌面版：直接弹出真实 Chrome 窗口，让用户在窗口里扫码/登录
    // （之前的 headless 截屏方案因 xhs 反自动化检测越来越严，容易扫码后无反应）
    const isCreator = platform === 'creator';
    const wantHeadless = process.env.PLAYWRIGHT_HEADLESS === '1';

    let browser: Browser;
    try {
      browser = await chromium.launch({
        channel: 'chrome',
        headless: wantHeadless,
        args: [
          '--no-sandbox',
          '--disable-blink-features=AutomationControlled',
          '--start-maximized',
        ],
      });
      console.log(`[Browser] 使用系统 Chrome 启动 headless=${wantHeadless}`);
    } catch {
      console.log('[Browser] 系统 Chrome 不可用，改用内置 Chromium');
      browser = await chromium.launch({
        headless: wantHeadless,
        args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
      });
    }

    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      locale: 'zh-CN',
      // 确保完全干净的上下文，不使用任何缓存
      storageState: undefined,
      permissions: [],
      extraHTTPHeaders: {},
      ...await resolveProxyOptions(readProxyConfig()),
    });

    const page = await context.newPage();

    // creator 平台：访问主站触发登录弹窗；main（服务平台）：直接访问创作者登录页
    const targetUrl = isCreator ? 'https://www.xiaohongshu.com/explore' : CREATOR_LOGIN_URL;
    console.log(`[${isCreator ? 'Creator' : 'Service'}] 访问页面: ${targetUrl}`);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2000);

    // 服务平台默认是短信登录，需点击二维码图标切换（creator 平台的登录按钮由 triggerAndGetMainQr 统一处理）
    if (!isCreator) {
      // 服务平台：默认显示短信登录，需点击右侧二维码图标切换到扫码登录
      console.log('[Service] 尝试切换到二维码登录...');
      try {
        // 尝试多种可能的选择器（精确 class 优先），每个只等 500ms
        const qrSwitchSelectors = [
          '.css-wemwzq',           // 当前已知的二维码切换按钮 class
          '[class*="qrcode"]:not(img)',
          '[class*="qr-code"]:not(img)',
          '[class*="QrCode"]:not(img)',
          '[class*="scan"]:not(img)',
          '[class*="Scan"]:not(img)',
          '[class*="switch"]',
          '[class*="Switch"]',
        ];

        let switched = false;
        for (const selector of qrSwitchSelectors) {
          try {
            const el = page.locator(selector).first();
            if (await el.isVisible({ timeout: 500 })) {
              await el.click();
              await page.waitForTimeout(1000);
              console.log(`[Service] 点击二维码切换按钮成功，selector: ${selector}`);
              switched = true;
              break;
            }
          } catch {}
        }

        // 兜底：通过截图找到 canvas/img 二维码图标（右侧那个小图标），用坐标点击
        if (!switched) {
          console.log('[Service] 选择器未命中，尝试通过页面评估找到二维码切换区域...');
          const clicked = await page.evaluate(() => {
            // 找页面上所有可点击元素，筛选 class 中含有 qr/scan/code 关键词的
            const keywords = ['qr', 'scan', 'code', 'switch', 'change', 'toggle', 'login-way', 'loginway'];
            const all = Array.from(document.querySelectorAll('div, span, button, a, img'));
            for (const el of all) {
              const cls = (el.className || '').toLowerCase();
              const id  = (el.id || '').toLowerCase();
              if (keywords.some(k => cls.includes(k) || id.includes(k))) {
                const rect = el.getBoundingClientRect();
                // 排除太大的容器（>200px），只取小图标
                if (rect.width > 0 && rect.width <= 200 && rect.height <= 200) {
                  (el as HTMLElement).click();
                  return `clicked: ${el.tagName} class=${el.className}`;
                }
              }
            }
            return '';
          });
          if (clicked) {
            console.log('[Service] 页面评估点击结果:', clicked);
            await page.waitForTimeout(1000);
          } else {
            console.log('[Service] 未找到二维码切换元素，继续尝试提取现有二维码');
          }
        }
      } catch (e) {
        console.log('[Service] 切换二维码登录失败:', e);
      }
    }

    // 先创建 sessionId，这样在前面的代码中就可以使用了
    const sessionId = crypto.randomUUID();
    const timer = setTimeout(async () => {
      const s = sessions.get(sessionId);
      if (s) { s.status = 'expired'; await s.browser.close().catch(() => {}); sessions.delete(sessionId); }
    }, 5 * 60 * 1000);

    // 提取二维码：
    // - creator 平台：需先触发登录弹窗再提取（triggerAndGetMainQr 会尝试点击"登录"按钮）
    // - 服务平台：已切换到二维码模式，直接读取当前页面，不再点击任何按钮
    let qrBase64 = '';
    if (isCreator) {
      qrBase64 = await triggerAndGetMainQr(page);
    } else {
      // 等待二维码图片渲染（切换后需要短暂加载）
      await page.waitForTimeout(1500);
      qrBase64 = await readServicePlatformQr(page);
    }

    if (!qrBase64) {
      await browser.close();
      res.json({ code: 5001, message: '未能找到登录二维码，请稍后重试', data: null });
      return;
    }

    // 记录登录前已有的 cookie（名称 + 值），用于判断登录后的变化（MediaCrawler 同款检测逻辑）
    const initialCookies = await context.cookies();
    const xhsInitial = initialCookies.filter(c => c.domain.includes('xiaohongshu.com'));
    const initialCookieNames = new Set(xhsInitial.map(c => c.name));
    const initialCookieValues = new Map(xhsInitial.map(c => [c.name, c.value]));
    console.log('[Cookie] 初始 cookie:', [...initialCookieNames]);

    sessions.set(sessionId, { browser, context, page, accountId, platform, status: 'pending', timer, initialCookieNames, initialCookieValues, capturedCookies: '', pollCount: 0, headed: !wantHeadless });

    // 拦截请求，优先捕获 web/unread_count 请求的 cookie
    page.on('request', (req) => {
      const url = req.url();
      const cookieHeader = req.headers()['cookie'] || '';
      const sess = sessions.get(sessionId);

      // 优先捕获 web/unread_count 请求的 cookie（这是最完整的）
      if (url.includes('web/unread_count')) {
        if (sess && cookieHeader.length > 0) {
          sess.capturedCookies = 'web/unread_count|' + cookieHeader;
          console.log(`[Intercept] 从 web/unread_count 捕获到完整 cookie, 长度:`, cookieHeader.length);
          console.log(`[Intercept] Cookie 包含关键字段: a1=${cookieHeader.includes('a1=')}, id_token=${cookieHeader.includes('id_token')}, customer-sso-sid=${cookieHeader.includes('customer-sso-sid')}`);
        }
        return;
      }

      // 对其他包含 xiaohongshu.com 的请求也进行检查（兜底）
      if (url.includes('xiaohongshu.com')) {
        const hasA1 = cookieHeader.includes('a1=');
        const hasIdToken = cookieHeader.includes('id_token');
        const hasCustomerSsoSid = cookieHeader.includes('customer-sso-sid');

        const currentLength = sess?.capturedCookies.length ?? 0;
        // 只有当还没有捕获到 web/unread_count 的 cookie 时，才用其他请求的 cookie
        if (
          !sess?.capturedCookies?.includes('web/unread_count|') &&
          cookieHeader.length > currentLength &&
          (hasA1 || hasIdToken || hasCustomerSsoSid)
        ) {
          if (sess) {
            sess.capturedCookies = cookieHeader;
            console.log(`[Intercept] 从 ${new URL(url).hostname} 捕获到 cookie, 长度:`, cookieHeader.length);
          }
        }
      }
    });

    // 服务平台：额外拦截 creator.xiaohongshu.com 的请求，捕获 creator 凭证 cookie
    if (!isCreator) {
      page.on('request', (req) => {
        const url = req.url();
        if (!url.includes('xiaohongshu.com')) return;
        const cookieHeader = req.headers()['cookie'] || '';
        const hasSso = cookieHeader.includes('customer-sso-sid') || cookieHeader.includes('access-token-creator');
        const sess = sessions.get(sessionId);
        if (hasSso && cookieHeader.length > (sess?.capturedCookies.length ?? 0)) {
          if (sess) {
            sess.capturedCookies = cookieHeader;
            console.log('[Intercept] 服务平台: 捕获到含 creator 凭证的 cookie, 长度:', cookieHeader.length);
          }
        }
      });
    }

    // 监听 XHS API 响应，通过 QR 码状态接口检测用户扫码动作
    // 扫码后 code_status 会从 0 变为 2（已扫）或直接触发手机验证页面
    page.on('response', async (response) => {
      try {
        const url = response.url();
        const sess = sessions.get(sessionId);
        if (!sess) return;

        // 记录所有 passport 登录相关响应，便于分析 XHS API 格式
        if (url.includes('passport') && (url.includes('login') || url.includes('qrcode') || url.includes('qr'))) {
          const body = await response.json().catch(() => null);
          if (body) {
            console.log(`[QR-Response] ${url.slice(-100)} → ${JSON.stringify(body).slice(0, 300)}`);
            // 尝试多种 XHS API 格式检测扫码确认状态
            const codeStatus = body?.data?.code_status ?? body?.code_status;
            const loginStatus = body?.data?.login_status ?? body?.login_status;
            const qrStatus    = body?.data?.qr_status    ?? body?.qr_status;
            const statusVal   = codeStatus ?? loginStatus ?? qrStatus;
            // XHS code_status: 0=待扫 1=过期 2=已扫待确认 3=已确认登录
            if (statusVal === 2 || statusVal === 3 || statusVal === '2' || statusVal === '3') {
              if (!sess.qrScanned) {
                sess.qrScanned = true;
                console.log(`[QR] ✅ 检测到二维码已扫描 (status=${statusVal})，开启手机验证检测`);
              }
            }
          }
        }
      } catch { /* ignore */ }
    });

    const label = isCreator ? '小红书' : '创作服务平台';
    const msg = `${label}二维码获取成功，请用小红书 App 扫码`;
    res.json({ code: 200, message: msg, data: { sessionId, qrcode: qrBase64 } });
  } catch (err) {
    res.json({ code: 5000, message: `启动失败: ${err instanceof Error ? err.message : '未知错误'}`, data: null });
  }
});

// ─────────────────────────────────────────────────────────────
// GET /api/playwright/status/:sessionId
// ─────────────────────────────────────────────────────────────
router.get('/status/:sessionId', async (req: Request, res: Response) => {
  // 禁止缓存，确保每次轮询都能拿到最新状态
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');

  const { sessionId } = req.params;
  const session = sessions.get(sessionId);

  if (!session) { res.json({ code: 200, message: 'ok', data: { status: 'expired' } }); return; }
  if (session.status === 'success') { res.json({ code: 200, message: '登录成功', data: { status: 'success' } }); return; }

  try {
    console.log(`[Poll] 检查 ${session.platform} 登录状态...`);
    const isLoggedIn = session.platform === 'creator'
      ? await checkCreatorLogin(session)
      : await checkMainLogin(session);

    if (isLoggedIn) {
      // 立即标记成功并响应，避免阻塞前端轮询
      session.status = 'success';
      const label = session.platform === 'creator' ? '创作平台' : '服务平台';

      if (session.crawlerMode) {
        // 爬虫模式：异步提取 cookie 后存入 session.finalCookies，不写 DB
        (async () => {
          try {
            console.log('[CrawlerQR] 登录成功，等待 2 秒后刷新以捕获 cookie...');
            await session.page.waitForTimeout(2000);

            // 精确等待刷新后 unread_count 请求的 Cookie 头
            let resolveUnread!: (v: string) => void;
            const unreadPromise = new Promise<string>(r => { resolveUnread = r; });
            const unreadHandler = (req: any) => {
              if (req.url().includes('web/unread_count')) {
                const c = req.headers()['cookie'] || '';
                if (c) resolveUnread(c);
              }
            };
            session.page.on('request', unreadHandler);

            await session.page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});

            const captured = await Promise.race([
              unreadPromise,
              new Promise<string>(r => setTimeout(() => r(''), 12000)),
            ]);
            (session.page as any).off('request', unreadHandler);

            if (captured) {
              session.capturedCookies = 'web/unread_count|' + captured;
              console.log(`[CrawlerQR] ✅ unread_count Cookie 已捕获，长度 ${captured.length}`);
            } else {
              console.log('[CrawlerQR] ⚠️ unread_count 等待超时，使用已有捕获');
            }
          } catch (e) {
            console.log('[CrawlerQR] 刷新捕获 cookie 异常:', e);
          }

          // 优先用 unread_count 拦截到的 cookie
          let cookieStr = '';
          if (session.capturedCookies) {
            cookieStr = session.capturedCookies.startsWith('web/unread_count|')
              ? session.capturedCookies.slice('web/unread_count|'.length)
              : session.capturedCookies;
          }
          // 兜底：context.cookies()
          if (!cookieStr) {
            try {
              const all = await session.context.cookies();
              cookieStr = all
                .filter(c => c.domain.includes('xiaohongshu.com'))
                .map(c => `${c.name}=${c.value}`)
                .join('; ');
            } catch {}
          }
          session.finalCookies = cookieStr;
          console.log(`[CrawlerQR] cookie 已捕获，长度 ${cookieStr.length}`);

          setTimeout(async () => {
            await session.browser.close().catch(() => {});
            sessions.delete(sessionId);
          }, 30000); // 保留 30 秒供前端轮询取 cookie
        })();

        res.json({ code: 200, message: '登录成功', data: { status: 'success' } });
        return;
      }

      res.json({ code: 200, message: `${label}登录成功，Cookie 已保存`, data: { status: 'success' } });

      // 异步处理：登录成功后 2 秒刷新页面，精确等待 unread_count 请求的 Cookie 头
      (async () => {
        try {
          if (session.platform === 'creator') {
            console.log('[Login] 登录成功，等待 2 秒后刷新页面...');
            await session.page.waitForTimeout(2000);

            // 用 Promise 精确等待刷新后第一次 unread_count 请求的 Cookie 头
            let resolveUnread!: (v: string) => void;
            const unreadPromise = new Promise<string>(r => { resolveUnread = r; });
            const unreadHandler = (req: any) => {
              if (req.url().includes('web/unread_count')) {
                const c = req.headers()['cookie'] || '';
                if (c) resolveUnread(c);
              }
            };
            session.page.on('request', unreadHandler);

            console.log('[Login] 刷新页面，等待 unread_count 请求捕获 Cookie...');
            await session.page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});

            // 等待 unread_count 被捕获，最多 12 秒
            const captured = await Promise.race([
              unreadPromise,
              new Promise<string>(r => setTimeout(() => r(''), 12000)),
            ]);
            (session.page as any).off('request', unreadHandler);

            if (captured) {
              session.capturedCookies = 'web/unread_count|' + captured;
              const names = captured.split(';').map(c => c.trim().split('=')[0]).filter(Boolean);
              console.log(`[Login] ✅ unread_count Cookie 已捕获，长度 ${captured.length}`);
              console.log(`[Login] Cookie 字段: ${names.join(', ')}`);
            } else {
              console.log('[Login] ⚠️ unread_count 等待超时，使用已有捕获');
            }
          } else {
            // 创作平台（main）：扫码后跳转到创作者中心，等待页面稳定后捕获 cookie
            console.log('[Login] 创作平台登录成功，等待 3 秒让页面稳定...');
            await session.page.waitForTimeout(3000);

            // ① 立即从 context.cookies() 先捕获一次（无论后续 reload 是否成功，至少保住这批）
            try {
              const preReloadCookies = await session.context.cookies();
              const xhsPre = preReloadCookies.filter(c => c.domain.includes('xiaohongshu.com'));
              if (xhsPre.length > 0) {
                session.capturedCookies = xhsPre.map(c => `${c.name}=${c.value}`).join('; ');
                console.log(`[Login] 创作平台 reload 前预捕获 ${xhsPre.length} 个 cookie: ${xhsPre.map(c => c.name).join(', ')}`);
              }
            } catch (e) { console.log('[Login] 创作平台预捕获 cookie 异常:', e); }

            // ② 拦截含 creator 凭证的请求（兼容多种 token 名称）
            let resolveMain!: (v: string) => void;
            const mainPromise = new Promise<string>(r => { resolveMain = r; });
            const mainHandler = (req: any) => {
              const c = req.headers()['cookie'] || '';
              if (c.includes('customer-sso-sid') || c.includes('access-token-creator') ||
                  c.includes('creator-sso-sid') || c.includes('access-token')) {
                if (c.length > 20) resolveMain(c);
              }
            };
            session.page.on('request', mainHandler);

            // ③ 确保页面在 creator.xiaohongshu.com，再触发携带凭证的请求
            // （扫码后可能跳转到 www.xiaohongshu.com，需要回到创作平台才能捕获 creator 凭证 cookie）
            const currentUrl = session.page.url();
            if (currentUrl.includes('www.xiaohongshu.com') || !currentUrl.includes('xiaohongshu.com')) {
              console.log('[Login] 当前页面不在创作平台，导航回 creator.xiaohongshu.com 捕获凭证...');
              await session.page.goto('https://creator.xiaohongshu.com', {
                waitUntil: 'domcontentloaded', timeout: 15000,
              }).catch(() => {});
              await session.page.waitForTimeout(3000);
            } else {
              await session.page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
            }

            const capturedMain = await Promise.race([
              mainPromise,
              new Promise<string>(r => setTimeout(() => r(''), 10000)),
            ]);
            (session.page as any).off('request', mainHandler);

            if (capturedMain) {
              session.capturedCookies = capturedMain;
              console.log(`[Login] ✅ 服务平台 Cookie 已捕获，长度 ${capturedMain.length}`);
            } else {
              // 兜底：直接从 context.cookies() 读取
              console.log('[Login] 服务平台：请求拦截未捕获，使用 context.cookies() 兜底');
              try {
                const all = await session.context.cookies();
                const xhs = all.filter(c => c.domain.includes('xiaohongshu.com'));
                session.capturedCookies = xhs.map(c => `${c.name}=${c.value}`).join('; ');
                console.log(`[Login] 服务平台兜底 cookie 字段: ${xhs.map(c => c.name).join(', ')}`);
              } catch (e) {
                console.log('[Login] 服务平台兜底异常:', e);
              }
            }
          }

          // 提取并保存 cookie（合并 context.cookies() 补充缺失字段）
          await extractAndSaveCookies(session);
        } catch (err) {
          console.error('[Login] 刷新页面或保存 cookie 失败:', err);
          try {
            await extractAndSaveCookies(session);
          } catch (e) {
            console.error('[Login] 兜底提取 cookie 也失败:', e);
          }
        } finally {
          setTimeout(async () => {
            await session.browser.close().catch(() => {});
            sessions.delete(sessionId);
          }, 5000);
        }
      })();
      return;
    }

    // 截图调试：每次轮询保存截图和 HTML（最多20次），非阻塞，不影响轮询速度
    session.pollCount = (session.pollCount || 0) + 1;
    if (session.pollCount <= 20) {
      const dir = '/root/express-backend/temp/xhs-publish';
      fs.mkdirSync(dir, { recursive: true });
      const prefix = `${dir}/poll-${session.pollCount.toString().padStart(2, '0')}-${Date.now()}`;
      session.page.screenshot({ path: `${prefix}.png`, fullPage: false, timeout: 5000 })
        .then(() => {
          session.page.content().catch(() => '').then(html => {
            fs.writeFileSync(`${prefix}.html`, html);
            console.log(`[Debug] Saved poll-${session.pollCount} screenshot + HTML`);
          });
        })
        .catch((e: Error) => console.log('[Debug] Screenshot error:', e.message));
    }

    // 检测是否需要手机验证码（美国服务器常见）
    // 条件：已通过 API 响应确认二维码被扫描，OR 轮询次数 >= 6（15 秒后），防止页面初始加载时的误触发
    const canCheckVerify = session.qrScanned === true || session.pollCount >= 6;
    const needVerify = canCheckVerify && await checkNeedVerification(session.page);
    if (needVerify) {
      session.verifyDetected = true;
      scheduleExpiry(sessionId);
      res.json({ code: 200, message: 'ok', data: { status: 'need_verify', hint: '小红书需要手机验证码，请输入收到的短信验证码' } });
      return;
    }

    // 头模式：跳过截屏，避免反复读取页面 DOM 影响用户在窗口里的二次确认操作
    let qrBase64 = '';
    if (!session.headed) {
      qrBase64 = session.platform === 'creator'
        ? await readMainCurrentQr(session.page)
        : await readServicePlatformQr(session.page);
    }

    scheduleExpiry(sessionId);
    res.json({
      code: 200,
      message: 'ok',
      data: { status: 'pending', qrcode: qrBase64, headed: !!session.headed },
    });
  } catch (err) {
    res.json({ code: 200, message: 'ok', data: { status: 'pending' } });
  }
});

// ─────────────────────────────────────────────────────────────
// POST /api/playwright/start-crawler-qr
// 爬虫专用 QR 登录：无需 accountId，登录成功后 cookie 存入 session.finalCookies
// ─────────────────────────────────────────────────────────────
router.post('/start-crawler-qr', async (_req: Request, res: Response) => {
  try {
    const wantHeadless = process.env.PLAYWRIGHT_HEADLESS === '1';
    let browser: Browser;
    try {
      browser = await chromium.launch({
        channel: 'chrome',
        headless: wantHeadless,
        args: ['--no-sandbox', '--disable-blink-features=AutomationControlled', '--start-maximized'],
      });
    } catch {
      browser = await chromium.launch({
        headless: wantHeadless,
        args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
      });
    }

    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      locale: 'zh-CN',
      ...await resolveProxyOptions(readProxyConfig()),
    });

    const page = await context.newPage();
    await page.goto('https://www.xiaohongshu.com/explore', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3000);

    // 触发登录弹窗
    try {
      const loginButton = page.locator('text=登录').first();
      if (await loginButton.isVisible({ timeout: 3000 })) {
        await loginButton.click();
        await page.waitForTimeout(2000);
      }
    } catch {}

    // 提取二维码
    const qrBase64 = await triggerAndGetMainQr(page);
    if (!qrBase64) {
      await browser.close();
      res.json({ code: 5001, message: '未能找到登录二维码，请稍后重试', data: null });
      return;
    }

    const sessionId = crypto.randomUUID();
    const timer = setTimeout(async () => {
      const s = sessions.get(sessionId);
      if (s) { s.status = 'expired'; await s.browser.close().catch(() => {}); sessions.delete(sessionId); }
    }, 5 * 60 * 1000);

    const initialCookies = await context.cookies();
    const xhsInitial = initialCookies.filter(c => c.domain.includes('xiaohongshu.com'));
    const initialCookieNames = new Set(xhsInitial.map(c => c.name));
    const initialCookieValues = new Map(xhsInitial.map(c => [c.name, c.value]));

    sessions.set(sessionId, {
      browser, context, page,
      accountId: 0,
      platform: 'creator',
      status: 'pending',
      timer,
      initialCookieNames,
      initialCookieValues,
      capturedCookies: '',
      pollCount: 0,
      crawlerMode: true,
    });

    // 拦截请求捕获 cookie
    page.on('request', (req) => {
      const url = req.url();
      const cookieHeader = req.headers()['cookie'] || '';
      const sess = sessions.get(sessionId);
      if (url.includes('web/unread_count')) {
        if (sess && cookieHeader.length > 0) {
          sess.capturedCookies = 'web/unread_count|' + cookieHeader;
          console.log(`[CrawlerQR] web/unread_count cookie 长度: ${cookieHeader.length}`);
        }
        return;
      }
      if (url.includes('xiaohongshu.com')) {
        const currentLength = sess?.capturedCookies.length ?? 0;
        if (
          !sess?.capturedCookies?.includes('web/unread_count|') &&
          cookieHeader.length > currentLength &&
          (cookieHeader.includes('a1=') || cookieHeader.includes('id_token'))
        ) {
          if (sess) sess.capturedCookies = cookieHeader;
        }
      }
    });

    res.json({ code: 200, message: '二维码获取成功，请用小红书 App 扫码', data: { sessionId, qrcode: qrBase64 } });
  } catch (err) {
    res.json({ code: 5000, message: `启动失败: ${err instanceof Error ? err.message : '未知错误'}`, data: null });
  }
});

// ─────────────────────────────────────────────────────────────
// POST /api/playwright/request-verify-code/:sessionId
// 第一步：填入手机号并点击"发送验证码"按钮（触发短信）
// ─────────────────────────────────────────────────────────────
router.post('/request-verify-code/:sessionId', async (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const { phone } = req.body as { phone?: string };

  if (!phone?.trim()) {
    res.json({ code: 4001, message: '手机号不能为空', data: null });
    return;
  }

  const session = sessions.get(sessionId);
  if (!session) {
    res.json({ code: 4004, message: 'Session 不存在或已过期', data: null });
    return;
  }

  try {
    const page = session.page;

    // 手机号输入框（兼容两种 placeholder）
    const phoneInput = page.locator(
      'input[placeholder="输入手机号"], input[name="xhs-pc-web-phone"], input[placeholder*="手机号"]'
    ).first();
    const phoneVisible = await phoneInput.isVisible({ timeout: 3000 }).catch(() => false);
    if (!phoneVisible) {
      res.json({ code: 4002, message: '未找到手机号输入框，请确认页面状态', data: null });
      return;
    }

    // 先勾选用户协议 checkbox（不勾选无法发送验证码）
    try {
      const agreeSelectors = [
        '[class*="agreements"] input[type="checkbox"]',
        '[class*="agree"] input[type="checkbox"]',
        'input[type="checkbox"]',
        '[class*="agreements"] [class*="check"]',
      ];
      for (const sel of agreeSelectors) {
        const cb = page.locator(sel).first();
        if (await cb.isVisible({ timeout: 500 }).catch(() => false)) {
          const checked = await cb.isChecked().catch(() => false);
          if (!checked) {
            await cb.click();
            console.log(`[Verify] 已勾选协议 checkbox，selector: ${sel}`);
          }
          break;
        }
      }
      // 兜底：点击协议文字区域（有些是自定义 checkbox）
      const agreeDiv = page.locator('[class*="agreements"], [class*="agree-wrap"]').first();
      if (await agreeDiv.isVisible({ timeout: 500 }).catch(() => false)) {
        await agreeDiv.click().catch(() => {});
        console.log('[Verify] 点击协议区域');
      }
    } catch (e) {
      console.log('[Verify] 勾选协议失败（忽略）:', e);
    }

    await phoneInput.click();
    await phoneInput.fill(phone.trim());
    console.log(`[Verify] 已填入手机号: ${phone.trim()}`);

    // 获取验证码按钮：XHS 用 <span class="code-button">，兼容 <button>
    const sendSelectors = [
      '[class*="code-button"]',
      'span:has-text("获取验证码")',
      'span:has-text("发送验证码")',
      'button:has-text("获取验证码")',
      'button:has-text("发送验证码")',
    ];
    let sent = false;
    for (const sel of sendSelectors) {
      const el = page.locator(sel).first();
      if (await el.isVisible({ timeout: 800 }).catch(() => false)) {
        await el.click();
        console.log(`[Verify] 已点击发送验证码，selector: ${sel}`);
        sent = true;
        break;
      }
    }
    if (!sent) {
      res.json({ code: 4003, message: '未找到"获取验证码"按钮', data: null });
      return;
    }

    await page.waitForTimeout(1500);
    res.json({ code: 200, message: '验证码已发送，请查收短信', data: null });
  } catch (err) {
    res.json({ code: 5000, message: `操作失败: ${err instanceof Error ? err.message : '未知错误'}`, data: null });
  }
});

// ─────────────────────────────────────────────────────────────
// POST /api/playwright/submit-verify/:sessionId
// 第二步：填入收到的短信验证码并提交
// ─────────────────────────────────────────────────────────────
router.post('/submit-verify/:sessionId', async (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const { code } = req.body as { code?: string };

  if (!code?.trim()) {
    res.json({ code: 4001, message: '验证码不能为空', data: null });
    return;
  }

  const session = sessions.get(sessionId);
  if (!session) {
    res.json({ code: 4004, message: 'Session 不存在或已过期', data: null });
    return;
  }

  try {
    const page = session.page;

    // 找到验证码输入框并填入（支持单框和 OTP 分格两种模式）
    let filled = false;

    // OTP 分格模式
    const otpInputs = page.locator('input[maxlength="1"]');
    const otpCount = await otpInputs.count().catch(() => 0);
    if (otpCount >= 4) {
      const digits = code.trim().split('');
      for (let i = 0; i < Math.min(digits.length, otpCount); i++) {
        const el = otpInputs.nth(i);
        if (await el.isVisible({ timeout: 800 }).catch(() => false)) {
          await el.click();
          await el.fill(digits[i]);
        }
      }
      filled = true;
      console.log(`[Verify] 已填入 OTP 分格验证码，共 ${otpCount} 个格子`);
    }

    // 普通单框模式
    if (!filled) {
      const verifySelectors = [
        'input[placeholder*="验证码"]',
        'input[type="number"][placeholder*="验证码"]',
        'input[maxlength="6"]',
        'input[maxlength="4"]',
      ];
      for (const selector of verifySelectors) {
        const el = page.locator(selector).first();
        if (await el.isVisible({ timeout: 800 }).catch(() => false)) {
          await el.click();
          await el.fill(code.trim());
          filled = true;
          console.log(`[Verify] 已填入验证码到 ${selector}`);
          break;
        }
      }
    }

    if (!filled) {
      res.json({ code: 4002, message: '未找到验证码输入框，请确认页面是否需要验证', data: null });
      return;
    }

    await page.waitForTimeout(500);

    // 点击确认/提交按钮（XHS 手机号登录用 class="submit"）
    const confirmSelectors = [
      'button[class*="submit"]',
      'button:has-text("登录")',
      'button:has-text("确定")',
      'button:has-text("提交")',
      'button:has-text("验证")',
      'button:has-text("确认")',
      'button[type="submit"]',
    ];

    for (const selector of confirmSelectors) {
      const btn = page.locator(selector).first();
      const visible = await btn.isVisible({ timeout: 800 }).catch(() => false);
      if (visible) {
        await btn.click();
        console.log(`[Verify] 已点击确认按钮 ${selector}`);
        break;
      }
    }

    session.verifyDetected = false; // 已提交，清除标记，恢复正常轮询
    res.json({ code: 200, message: '验证码已提交，等待验证结果', data: null });
  } catch (err) {
    res.json({ code: 5000, message: `提交失败: ${err instanceof Error ? err.message : '未知错误'}`, data: null });
  }
});

// ─────────────────────────────────────────────────────────────
// GET /api/playwright/crawler-cookies/:sessionId
// 获取爬虫 QR 登录成功后的 cookie
// ─────────────────────────────────────────────────────────────
router.get('/crawler-cookies/:sessionId', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const session = sessions.get(sessionId);

  if (!session || !session.crawlerMode) {
    res.json({ code: 4004, message: 'session 不存在或非爬虫模式', data: null });
    return;
  }
  if (session.status !== 'success') {
    res.json({ code: 200, message: '等待登录完成', data: { ready: false, cookies: '' } });
    return;
  }
  if (session.finalCookies !== undefined) {
    res.json({ code: 200, message: '获取成功', data: { ready: true, cookies: session.finalCookies } });
  } else {
    res.json({ code: 200, message: '正在提取 cookie，请稍候', data: { ready: false, cookies: '' } });
  }
});

// ─────────────────────────────────────────────────────────────
// DELETE /api/playwright/session/:sessionId
// ─────────────────────────────────────────────────────────────
router.delete('/session/:sessionId', async (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const session = sessions.get(sessionId);
  if (session) {
    // 如果登录已成功，不要关闭浏览器（后端正在异步提取 cookie）
    if (session.status === 'success') {
      res.json({ code: 200, message: 'session 正在保存 cookie，稍后自动关闭', data: null });
      return;
    }
    clearTimeout(session.timer);
    await session.browser.close().catch(() => {});
    sessions.delete(sessionId);
  }
  res.json({ code: 200, message: 'session 已关闭', data: null });
});

// ─────────────────────────────────────────────────────────────
// GET /api/playwright/debug?platform=creator|main
// 截图 + DOM 探针，排查二维码选择器
// ─────────────────────────────────────────────────────────────
router.get('/debug', async (req: Request, res: Response) => {
  const platform = (req.query.platform as string) || 'creator';
  const targetUrl = platform === 'main' ? MAIN_LOGIN_URL : CREATOR_LOGIN_URL;
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox'] });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      locale: 'zh-CN',
    });
    const page = await context.newPage();
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3000);

    // 主站需要点击登录按钮
    if (platform === 'main') {
      try {
        const loginBtn = page.locator('.login-btn, [class*="LoginBtn"], [class*="login-btn"]').first();
        await loginBtn.click({ timeout: 5000 });
        await page.waitForTimeout(2000);
      } catch {}
    }

    const screenshot = (await page.screenshot({ type: 'png', fullPage: false })).toString('base64');

    const imgs = await page.$$eval('img', (els) =>
      els.map((el) => ({
        tag: 'img',
        class: el.className,
        src: (el as HTMLImageElement).src.slice(0, 200),
        width: el.width,
        height: el.height,
      }))
    );
    const canvases = await page.$$eval('canvas', (els) =>
      els.map((el) => ({ tag: 'canvas', class: el.className, width: el.width, height: el.height }))
    );
    const modals = await page.$$eval('[class*="modal"], [class*="Modal"], [class*="dialog"], [class*="login"]', (els) =>
      els.map((el) => ({ tag: el.tagName, class: el.className, id: el.id }))
    );

    await browser.close();
    res.json({ code: 200, message: 'ok', data: { platform, screenshot, elements: [...imgs, ...canvases], modals } });
  } catch (err) {
    await browser?.close().catch(() => {});
    res.json({ code: 5000, message: String(err), data: null });
  }
});

export default router;
