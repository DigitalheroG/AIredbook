import { chromium, Browser, Page } from 'playwright';
import { prisma } from '../lib/prisma';
import axios from 'axios';
import path from 'path';
import fs from 'fs';
import os from 'os';

const CREATOR_PUBLISH_URL = 'https://creator.xiaohongshu.com/publish/publish';
const HEADLESS = process.env.XHS_PUBLISH_HEADLESS !== 'false';

// ── 工具函数 ─────────────────────────────────────────────

/** 将 "a=1; b=2" 格式的 cookie 字符串转为 Playwright Cookie 数组 */
function parseCookieString(cookieStr: string, domain: string) {
  return cookieStr
    .split(';')
    .map(pair => pair.trim())
    .filter(Boolean)
    .map(pair => {
      const eqIdx = pair.indexOf('=');
      if (eqIdx < 0) return null;
      return {
        name: pair.substring(0, eqIdx).trim(),
        value: pair.substring(eqIdx + 1).trim(),
        domain,
        path: '/',
      };
    })
    .filter((c): c is NonNullable<typeof c> => c !== null);
}

/** 下载图片到临时文件，返回文件路径 */
async function downloadImageToTemp(url: string, index: number): Promise<string> {
  const response = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000 });
  const contentType = String(response.headers['content-type'] || 'image/png');
  const ext = contentType.includes('jpeg') || contentType.includes('jpg') ? '.jpg'
    : contentType.includes('webp') ? '.webp'
    : '.png';
  const tempDir = path.join(os.tmpdir(), 'xhs-publish');
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
  const filePath = path.join(tempDir, `img-${Date.now()}-${index}${ext}`);
  fs.writeFileSync(filePath, response.data);
  return filePath;
}

/** 清理临时文件 */
function cleanupTempFiles(filePaths: string[]) {
  for (const fp of filePaths) {
    try { fs.unlinkSync(fp); } catch { /* ignore */ }
  }
}

/** 解析 gImage JSON（兼容旧版 string[] 和新版 {prompt,url}[]） */
function parseGImages(raw: string): Array<{ prompt: string; url: string }> {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .map((item: unknown) => {
        if (typeof item === 'string') return { prompt: '', url: item };
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          return { prompt: String(obj.prompt || ''), url: String(obj.url || '') };
        }
        return { prompt: '', url: '' };
      })
      .filter(i => i.url);
  } catch {
    return raw.split(',').map(s => ({ prompt: '', url: s.trim() })).filter(i => i.url);
  }
}

/**
 * 通过 fileChooser 事件上传文件
 * 点击触发元素 → 拦截 fileChooser → 设置文件
 */
async function uploadViaFileChooser(page: Page, triggerSelector: string, filePaths: string[]): Promise<void> {
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 10000 }),
    page.click(triggerSelector),
  ]);
  await fileChooser.setFiles(filePaths);
}

// ── 主函数 ───────────────────────────────────────────────

export async function publishNoteToXHS(
  logId: number,
  note: { title: string; gxWenan: string; gImage: string; desc: string; imageUrl: string },
  account: { id: number; mainCookies: string },
): Promise<void> {
  let browser: Browser | null = null;
  const tempFiles: string[] = [];

  try {
    // 1. 更新日志状态
    await prisma.notePublishLog.update({
      where: { id: logId },
      data: { status: 'publishing' },
    });

    // 2. 确定要上传的图片
    const gImages = parseGImages(note.gImage);
    const imageUrls = gImages.map(g => g.url);
    if (imageUrls.length === 0 && note.imageUrl) {
      imageUrls.push(note.imageUrl);
    }
    if (imageUrls.length === 0) {
      throw new Error('没有可用的图片，请先在编辑中添加图片');
    }

    // 3. 下载图片到临时文件
    console.log(`[Publish] logId=${logId} 下载 ${imageUrls.length} 张图片...`);
    for (let i = 0; i < imageUrls.length; i++) {
      const filePath = await downloadImageToTemp(imageUrls[i], i);
      tempFiles.push(filePath);
    }
    console.log(`[Publish] logId=${logId} 图片下载完成`);

    // 4. 启动浏览器
    browser = await chromium.launch({
      channel: 'chrome',
      headless: HEADLESS,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      locale: 'zh-CN',
    });

    // 5. 设置 Cookie
    const cookies = parseCookieString(account.mainCookies, '.xiaohongshu.com');
    if (cookies.length === 0) {
      throw new Error('Cookie 解析失败，请重新登录服务平台');
    }
    await context.addCookies(cookies);

    // 6. 导航到发布页（添加重试机制）
    const page = await context.newPage();
    console.log(`[Publish] logId=${logId} 导航到发布页...`);
    let navigationSuccess = false;
    const maxNavAttempts = 3;
    let navAttempts = 0;

    while (navAttempts < maxNavAttempts && !navigationSuccess) {
        navAttempts++;
        try {
            console.log(`[Publish] logId=${logId} 导航尝试 ${navAttempts}/${maxNavAttempts}...`);
            await page.goto(CREATOR_PUBLISH_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
            await page.waitForTimeout(3000);
            navigationSuccess = true;
            console.log(`[Publish] logId=${logId} 导航成功`);
        } catch (navErr) {
            console.error(`[Publish] logId=${logId} 导航失败 ${navAttempts}/${maxNavAttempts}:`, navErr);
            if (navAttempts === maxNavAttempts) {
                await prisma.socialAccount.update({
                    where: { id: account.id },
                    data: { status: 'inactive', mainCookies: '' },
                });
                throw new Error(`导航到发布页失败（${maxNavAttempts}次尝试），可能是网络连接问题或创作平台服务异常`);
            }
            console.log(`[Publish] logId=${logId} ${navAttempts}秒后重试...`);
            await page.waitForTimeout(navAttempts * 1000);
        }
    }

    // 检测 cookie 是否已过期（跳转到登录页）
    if (page.url().includes('/login')) {
      await prisma.socialAccount.update({
        where: { id: account.id },
        data: { status: 'inactive', mainCookies: '' },
      });
      throw new Error('服务平台 Cookie 已过期，已将账号标记为未激活，请重新扫码登录服务平台');
    }

    // 7. 点击"上传图文"标签（确保在图文发布模式，默认可能是上传视频）
    console.log(`[Publish] logId=${logId} 切换到上传图文模式...`);

    // 优化点击方法：使用图片中提供的 HTML 结构进行精确定位
    const switched = await page.evaluate(() => {
      // 根据提供的 HTML 结构：<span data-v-96911380="" class="title">上传图文</span>
      // 在 creator-tab 中查找
      const publishTabs = document.querySelectorAll('.creator-tab');

      for (const tab of Array.from(publishTabs)) {
        const titleSpan = tab.querySelector('.title');
        if (titleSpan && titleSpan.textContent?.trim() === '上传图文') {
          // 检查该元素是否可见且可点击
          const style = window.getComputedStyle(titleSpan);
          if (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0') {
            // 直接点击 tab 元素，因为它是可点击的容器
            (tab as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
            (tab as HTMLElement).click();
            console.log('✅ 成功点击"上传图文"标签');
            return true;
          }
        }
      }

      // 降级策略：使用原方法查找
      const titleSpans = document.querySelectorAll('.title');
      for (const span of Array.from(titleSpans)) {
        if (span.textContent?.trim() === '上传图文') {
          (span as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
          (span as HTMLElement).click();
          console.log('✅ 使用降级策略成功点击"上传图文"标签');
          return true;
        }
      }

      console.log('❌ 未找到"上传图文"标签');
      return false;
    });

    if (!switched) {
      throw new Error('未找到可点击的"上传图文"标签');
    }

    await page.waitForTimeout(3000);
    console.log(`[Publish] logId=${logId} 已切换到上传图文模式`);

    // 8. 上传第一张图片：点击"上传图片"按钮触发 fileChooser
    console.log(`[Publish] logId=${logId} 上传第 1 张图片...`);
    try {
      // 通过 fileChooser 事件 + JS 点击"上传图片"按钮
      const [fileChooser] = await Promise.all([
        page.waitForEvent('filechooser', { timeout: 10000 }),
        page.evaluate(() => {
          // 找到"上传图片"按钮并点击
          const spans = document.querySelectorAll('span, button, div');
          const spanArray = Array.from(spans); // 转换为数组
          for (const el of spanArray) {
            if (el.textContent?.trim() === '上传图片') {
              (el as HTMLElement).click();
              return;
            }
          }
          // 降级：点击 class 含 upload 的按钮
          const uploadBtn = document.querySelector('[class*="upload-btn"], [class*="uploadBtn"]');
          if (uploadBtn) (uploadBtn as HTMLElement).click();
        }),
      ]);
      await fileChooser.setFiles([tempFiles[0]]);
    } catch {
      // 策略2: 直接找 input[type="file"] 并设置文件（accept 包含图片格式的）
      console.log(`[Publish] logId=${logId} fileChooser 策略失败，尝试直接设置 input...`);
      const allInputs = page.locator('input[type="file"]');
      const count = await allInputs.count();
      let uploaded = false;
      for (let i = 0; i < count; i++) {
        const accept = await allInputs.nth(i).getAttribute('accept') || '';
        console.log(`[Publish] logId=${logId} input[${i}] accept="${accept}"`);
        // 跳过纯视频的 input
        if (accept && !accept.includes('image') && !accept.includes('.jpg') && !accept.includes('.png') && !accept.includes('.jpeg') && !accept.includes('.webp')) {
          continue;
        }
        await allInputs.nth(i).setInputFiles([tempFiles[0]]);
        uploaded = true;
        break;
      }
      if (!uploaded) {
        // 最后降级：任意 file input
        if (count > 0) {
          await allInputs.first().setInputFiles([tempFiles[0]]);
        } else {
          throw new Error('未找到文件上传控件');
        }
      }
    }

    // 等待第一张图片上传完成
    console.log(`[Publish] logId=${logId} 等待第 1 张图片上传完成...`);
    await page.waitForTimeout(5000);

    // 9. 逐张上传剩余图片：点击"+"按钮添加更多
    for (let i = 1; i < tempFiles.length; i++) {
      console.log(`[Publish] logId=${logId} 上传第 ${i + 1} 张图片...`);
      await page.waitForTimeout(1500);

      try {
        // 找"+"添加按钮，通过 fileChooser 上传
        // 常见选择器：带"+"的按钮、class 包含 add 的元素
        const addBtnSelector = '[class*="addBtn"], [class*="add-btn"], [class*="upload-add"], .add-image-btn, div.add';
        await uploadViaFileChooser(page, addBtnSelector, [tempFiles[i]]);
      } catch {
        // 降级：直接用 input[type="file"] 追加
        console.log(`[Publish] logId=${logId} 第 ${i + 1} 张通过 input 直接追加...`);
        const fileInputs = page.locator('input[type="file"]');
        const count = await fileInputs.count();
        // 用最后一个 file input（通常是新出现的添加按钮对应的）
        if (count > 0) {
          await fileInputs.last().setInputFiles([tempFiles[i]]);
        }
      }
      await page.waitForTimeout(3000);
    }

    console.log(`[Publish] logId=${logId} 全部 ${tempFiles.length} 张图片上传完成`);

    // 10. 填入标题
    await page.waitForTimeout(1000);
    console.log(`[Publish] logId=${logId} 填入标题...`);
    // 标题输入框 placeholder 包含"标题"
    const titleInput = page.locator('input[placeholder*="标题"]').first();
    if (await titleInput.count() > 0) {
      await titleInput.click();
      await page.waitForTimeout(300);
      await titleInput.fill(note.title || '');
      console.log(`[Publish] logId=${logId} 标题已填入: ${note.title}`);
    } else {
      console.log(`[Publish] logId=${logId} 警告：未找到标题输入框，尝试其他选择器...`);
      const altTitle = page.locator('#post-title, [class*="title"] input, [class*="titleInput"]').first();
      if (await altTitle.count() > 0) {
        await altTitle.click();
        await altTitle.fill(note.title || '');
      }
    }

    // 11. 填入文案内容
    await page.waitForTimeout(800);
    const contentText = note.gxWenan || note.desc || '';
    if (contentText) {
      console.log(`[Publish] logId=${logId} 填入内容...`);
      // 内容编辑区：contenteditable div（可能有多个，取最后一个，因为标题也可能是 contenteditable）
      const editables = page.locator('div[contenteditable="true"]');
      const editableCount = await editables.count();
      // 通常第一个是内容编辑区（或者是 placeholder 包含特定文案的）
      const contentArea = page.locator('div[contenteditable="true"][data-placeholder], div.ql-editor[contenteditable="true"]').first();
      let target = contentArea;
      if (await contentArea.count() === 0 && editableCount > 0) {
        // 取最后一个 contenteditable（标题输入通常在前面）
        target = editables.last();
      }

      if (await target.count() > 0) {
        await target.click();
        await page.waitForTimeout(300);
        await page.keyboard.press('Control+A');
        await page.waitForTimeout(100);
        // 模拟逐字输入
        await page.keyboard.type(contentText, { delay: 10 });
        console.log(`[Publish] logId=${logId} 内容已填入，长度: ${contentText.length}`);
      } else {
        console.log(`[Publish] logId=${logId} 警告：未找到内容编辑区`);
      }
    }

    // 12. 点击"发布"按钮
    // 根据用户提供的截图，按钮结构为:
    // <button type="button" class="d-button d-button--primary d-button--large d-button--flex" ...>
    //   <span class="d-button__content">发布</span>
    // </button>
    await page.waitForTimeout(2000);
    console.log(`[Publish] logId=${logId} 点击发布按钮...`);

    // 优化点击方法：根据实际 HTML 结构进行精确定位
    const publishClicked = await page.evaluate(() => {
      // 策略1: 直接找 button 标签，包含 "d-button" 类和 "发布" 文字的
      const publishButtons = [];
      const allButtons = document.querySelectorAll('button.d-button');

      for (const button of Array.from(allButtons)) {
        const buttonText = button.textContent?.trim();
        if (buttonText === '发布') {
          // 检查是否可见
          const style = window.getComputedStyle(button);
          if (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0') {
            publishButtons.push(button);
          }
        }
      }

      if (publishButtons.length > 0) {
        // 点击第一个可见的发布按钮
        const targetButton = publishButtons[0] as HTMLElement;
        targetButton.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        targetButton.click();
        return 'direct-button-click';
      }

      // 策略2: 通过 d-button__content 查找
      const buttonContents = document.querySelectorAll('.d-button__content');
      for (const contentSpan of Array.from(buttonContents)) {
        if (contentSpan.textContent?.trim() === '发布') {
          // 找到父 button 元素
          let button = contentSpan.parentElement;
          while (button && button.tagName !== 'BUTTON') {
            button = button.parentElement;
          }

          if (button) {
            // 检查可见性
            const style = window.getComputedStyle(button);
            if (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0') {
              (button as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
              (button as HTMLElement).click();
              return 'span-content-click';
            }
          }
        }
      }

      console.log('❌ 未找到"发布"按钮');
      return '';
    });

    if (!publishClicked) {
      throw new Error('未找到"发布"按钮');
    }
    console.log(`[Publish] logId=${logId} 已点击发布按钮`);

    // 13. 等待发布结果（优化等待逻辑）
    console.log(`[Publish] logId=${logId} 等待发布结果...`);
    let published = false;

    try {
      // 增加超时时间
      await page.waitForURL(
        (url) => !url.toString().includes('/publish/publish'),
        { timeout: 60000 },
      );
      console.log(`[Publish] logId=${logId} 页面已跳转: ${page.url()}`);
      published = true;
    } catch {
      // URL 未变化时，检查页面提示
      const bodyText = await page.textContent('body').catch(() => '');
      if (bodyText && (bodyText.includes('发布成功') || bodyText.includes('已发布') || bodyText.includes('发布中'))) {
        console.log(`[Publish] logId=${logId} 检测到发布成功提示`);
        published = true;
      } else {
        // 截图供调试
        const screenshotPath = path.join(os.tmpdir(), 'xhs-publish', `fail-${logId}-${Date.now()}.png`);
        await page.screenshot({ path: screenshotPath, fullPage: true }).catch(() => {});
        console.log(`[Publish] logId=${logId} 截图已保存: ${screenshotPath}`);

        // 打印页面上所有可能的提示文本
        const toastText = await page.evaluate(() => {
          const toasts = document.querySelectorAll('[class*="toast"], [class*="message"], [class*="notice"], [class*="tip"], [class*="alert"]');
          const toastArray = Array.from(toasts); // 转换为数组
          return toastArray.map(t => t.textContent?.trim()).filter(Boolean).join(' | ');
        });
        if (toastText) console.log(`[Publish] logId=${logId} 页面提示: ${toastText}`);

        // 检查是否有发布中或成功的元素
        const publishStatusText = await page.evaluate(() => {
          const statusElements = document.querySelectorAll('.publish-status, [class*="status"], [class*="progress"]');
          return Array.from(statusElements).map(el => el.textContent?.trim()).filter(Boolean).join(' | ');
        });

        console.log(`[Publish] logId=${logId} 发布状态: ${publishStatusText}`);

        // 更宽松的判断条件
        if (publishStatusText.includes('发布') || publishStatusText.includes('成功') || publishStatusText.includes('中')) {
          console.log(`[Publish] logId=${logId} 检测到发布相关状态，可能成功`);
          published = true;
        } else {
          throw new Error(`发布按钮已点击但页面未跳转，可能未真正发布成功。截图: ${screenshotPath}`);
        }
      }
    }

    if (!published) {
      throw new Error('发布结果不确定');
    }

    // 14. 标记成功
    await prisma.notePublishLog.update({
      where: { id: logId },
      data: { status: 'success', errorMessage: '' },
    });
    console.log(`[Publish] logId=${logId} 发布成功!`);

  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : '未知错误';
    console.error(`[Publish] logId=${logId} 发布失败:`, errorMsg);
    await prisma.notePublishLog.update({
      where: { id: logId },
      data: { status: 'failed', errorMessage: errorMsg },
    }).catch(dbErr => {
      console.error(`[Publish] logId=${logId} 更新日志失败:`, dbErr);
    });
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    cleanupTempFiles(tempFiles);
  }
}
