#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
小红书本地登录助手
用法:
  python local_login.py --server https://redbookai.cn --account_id 1 --token YOUR_JWT --platform creator
  python local_login.py --server https://redbookai.cn --account_id 1 --token YOUR_JWT --platform main

依赖安装:
  pip install playwright requests
  playwright install chromium
"""

import argparse
import asyncio
import sys
import requests
from playwright.async_api import async_playwright

DEFAULT_URLS = {
    "creator": "https://www.xiaohongshu.com/explore",
    "main":    "https://creator.xiaohongshu.com/login",
}


def save_cookies(server: str, account_id: int, token: str, cookie_str: str, platform: str) -> bool:
    body = {"cookies": cookie_str, "status": "active"} if platform == "creator" \
           else {"mainCookies": cookie_str, "status": "active"}
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    try:
        r = requests.patch(f"{server}/api/accounts/{account_id}", json=body, headers=headers, timeout=15)
        data = r.json()
        if r.status_code == 200 and data.get("code") == 200:
            print("[✓] Cookie 已成功保存到服务器！")
            return True
        else:
            print(f"[✗] 保存失败: {data}")
            return False
    except Exception as e:
        print(f"[✗] 网络错误: {e}")
        return False


async def check_login(context) -> bool:
    """检测是否真正登录（有 id_token 或 customer-sso-sid）"""
    cookies = await context.cookies()
    xhs = [c for c in cookies if "xiaohongshu.com" in c.get("domain", "")]
    return any(c["name"] in ("id_token", "customer-sso-sid") for c in xhs)


async def extract_cookies(context, page) -> str:
    """提取完整 Cookie 字符串"""
    cookie_map: dict = {}

    # 先访问主站触发 unread_count 请求（包含 id_token）
    try:
        unread_future: asyncio.Future = asyncio.get_running_loop().create_future()

        def on_request(req):
            if "web/unread_count" in req.url:
                cookie_header = req.headers.get("cookie", "")
                if cookie_header and not unread_future.done():
                    try:
                        unread_future.set_result(cookie_header)
                    except Exception:
                        pass

        page.on("request", on_request)
        await page.goto("https://www.xiaohongshu.com/explore", wait_until="domcontentloaded", timeout=15000)

        try:
            cookie_header = await asyncio.wait_for(unread_future, timeout=10)
            for part in cookie_header.split(";"):
                idx = part.find("=")
                if idx >= 0:
                    name, value = part[:idx].strip(), part[idx+1:].strip()
                    if name:
                        cookie_map[name] = value
        except asyncio.TimeoutError:
            pass
        finally:
            page.remove_listener("request", on_request)

        await page.wait_for_timeout(1500)
    except Exception:
        pass

    # 合并 context.cookies()
    try:
        all_cookies = await context.cookies()
        for c in all_cookies:
            if "xiaohongshu.com" not in c.get("domain", ""):
                continue
            name, value = c["name"], c["value"]
            if name not in cookie_map or len(value) > len(cookie_map.get(name, "")):
                cookie_map[name] = value
    except Exception:
        pass

    return "; ".join(f"{n}={v}" for n, v in cookie_map.items())


async def main(args):
    target_url = DEFAULT_URLS.get(args.platform, DEFAULT_URLS["creator"])
    print(f"""
╔══════════════════════════════════════════════════════╗
║          小红书本地登录助手                          ║
╠══════════════════════════════════════════════════════╣
║  账号 ID : {args.account_id:<42}║
║  平台    : {args.platform:<42}║
║  服务器  : {args.server:<42}║
╚══════════════════════════════════════════════════════╝

浏览器即将打开，请在浏览器中完成登录...
""")

    async with async_playwright() as pw:
        try:
            browser = await pw.chromium.launch(
                channel="chrome",
                headless=False,
                args=["--start-maximized"],
            )
        except Exception:
            # 没有安装 Chrome 则用 Chromium
            browser = await pw.chromium.launch(
                headless=False,
                args=["--start-maximized"],
            )

        context = await browser.new_context(
            viewport=None,
            locale="zh-CN",
        )
        page = await context.new_page()
        await page.goto(target_url, wait_until="domcontentloaded", timeout=30000)

        print("等待登录中（最多 10 分钟）...")
        print("登录成功后将自动关闭浏览器并上传 Cookie。\n")

        deadline = asyncio.get_event_loop().time() + 600  # 10 分钟
        saved = False

        while asyncio.get_event_loop().time() < deadline:
            await asyncio.sleep(2)
            try:
                logged_in = await check_login(context)
                if logged_in:
                    print("[✓] 检测到登录成功，正在提取 Cookie...")
                    cookie_str = await extract_cookies(context, page)
                    if cookie_str:
                        saved = save_cookies(args.server, args.account_id, args.token, cookie_str, args.platform)
                    else:
                        print("[!] Cookie 提取为空，请重试")
                    break
            except Exception as e:
                if "Target page, context or browser has been closed" in str(e):
                    print("[!] 浏览器被手动关闭")
                    break

        await browser.close()

        if not saved:
            print("\n[✗] 登录超时或失败，Cookie 未保存。请重新运行脚本。")
            sys.exit(1)
        else:
            print("\n登录完成！可以关闭此窗口。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="小红书本地登录助手")
    parser.add_argument("--server",     required=True,  help="服务器地址，如 https://redbookai.cn")
    parser.add_argument("--account_id", required=True,  type=int, help="账号 ID")
    parser.add_argument("--token",      required=True,  help="JWT Token（从浏览器 localStorage 获取）")
    parser.add_argument("--platform",   default="creator", choices=["creator", "main"], help="平台类型")
    args = parser.parse_args()
    asyncio.run(main(args))
