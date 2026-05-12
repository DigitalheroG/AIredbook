#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
小红书本地登录助手（跨平台版 / Windows + Mac）
双击运行 → 读取同目录 config.json → 弹出 *本机的 Chrome* 浏览器登录 → 自动上传 Cookie

依赖：用户本机已装 Google Chrome（不打包浏览器，体积小）
"""

import asyncio
import json
import os
import platform
import sys
import threading
import tkinter as tk
import webbrowser
from tkinter import messagebox

import requests as req_lib


# ── 工具 ─────────────────────────────────────────────────────────────

def get_app_dir() -> str:
    """运行时同目录（exe 用 sys.executable，py 用 __file__）"""
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))


def _persistent_config_dir() -> str:
    """跨平台用户配置目录：mac=~/Library/Application Support/XhsLogin/，Windows=%APPDATA%\\XhsLogin\\"""
    sys_name = platform.system().lower()
    if sys_name == "darwin":
        base = os.path.expanduser("~/Library/Application Support/XhsLogin")
    elif sys_name == "windows":
        base = os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), "XhsLogin")
    else:
        base = os.path.expanduser("~/.config/XhsLogin")
    os.makedirs(base, exist_ok=True)
    return base


def _try_load_config(p: str) -> dict | None:
    if not os.path.exists(p):
        return None
    try:
        with open(p, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict) and all(k in data for k in ("server", "account_id", "token", "platform")):
            return data
    except Exception:
        pass
    return None


def load_config() -> dict:
    # 1) 同目录 config.json（zip 解压同文件夹的旧用法）
    cfg = _try_load_config(os.path.join(get_app_dir(), "config.json"))
    if cfg:
        return cfg
    # 2) 用户配置目录（.pkg 安装到 /Applications 时用这里）
    persistent = os.path.join(_persistent_config_dir(), "config.json")
    cfg = _try_load_config(persistent)
    if cfg:
        return cfg
    # 3) 弹文件选择器（一次性），选中后保存到持久化目录供下次启动
    try:
        # 延后 import 避免 tkinter 在某些环境提前出错
        import tkinter as _tk
        from tkinter import filedialog as _fd
        _r = _tk.Tk()
        _r.withdraw()
        path = _fd.askopenfilename(
            title="请选择从管理后台下载的 config.json",
            filetypes=[("Config JSON", "*.json"), ("All", "*.*")],
        )
        _r.destroy()
        if path:
            cfg = _try_load_config(path)
            if cfg:
                try:
                    import shutil as _sh
                    _sh.copyfile(path, persistent)
                except Exception:
                    pass
                return cfg
    except Exception:
        pass
    return {}


def detect_chrome() -> str | None:
    """返回本机 Chrome 可执行路径；找不到返回 None。"""
    sys_name = platform.system().lower()
    candidates: list[str] = []
    if sys_name == "windows":
        candidates += [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
        ]
    elif sys_name == "darwin":  # macOS
        candidates += [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Google Chrome Beta.app/Contents/MacOS/Google Chrome Beta",
            os.path.expanduser("~/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
        ]
    elif sys_name == "linux":
        candidates += ["/usr/bin/google-chrome", "/usr/bin/chromium-browser", "/usr/bin/chromium"]
    for c in candidates:
        if c and os.path.exists(c):
            return c
    return None


# ── 登录主逻辑 ───────────────────────────────────────────────────────

async def do_login(server, account_id, token, platform_kind, log_cb, done_cb):
    from playwright.async_api import async_playwright

    urls = {
        "creator": "https://www.xiaohongshu.com/explore",
        "main":    "https://creator.xiaohongshu.com/login",
    }

    chrome_path = detect_chrome()
    if not chrome_path:
        log_cb("✗ 未找到本机 Chrome 浏览器。请先安装 Google Chrome：")
        log_cb("  https://www.google.cn/chrome/")
        done_cb(False)
        return
    log_cb(f"使用本机 Chrome: {chrome_path}")

    log_cb("正在启动浏览器（首次启动可能需要 5-10 秒）...")
    async with async_playwright() as pw:
        try:
            # 优先用 channel='chrome'，失败回落到 executable_path 直接指定
            try:
                browser = await pw.chromium.launch(
                    channel="chrome",
                    headless=False,
                    args=["--start-maximized", "--disable-blink-features=AutomationControlled"],
                )
            except Exception:
                browser = await pw.chromium.launch(
                    executable_path=chrome_path,
                    headless=False,
                    args=["--start-maximized", "--disable-blink-features=AutomationControlled"],
                )
        except Exception as e:
            log_cb(f"✗ 浏览器启动失败: {e}")
            done_cb(False)
            return

        context = await browser.new_context(
            viewport=None,
            locale="zh-CN",
            user_agent=(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/120.0.0.0 Safari/537.36"
            ),
        )
        page = await context.new_page()
        target_url = urls.get(platform_kind, urls["creator"])
        await page.goto(target_url, wait_until="domcontentloaded", timeout=30000)
        log_cb("请在弹出的浏览器中完成小红书登录...")
        log_cb("登录成功后将自动关闭浏览器并保存 Cookie")
        log_cb("（小红书可能要求二次扫码确认，请耐心操作）")

        deadline = asyncio.get_event_loop().time() + 600
        saved = False

        while asyncio.get_event_loop().time() < deadline:
            await asyncio.sleep(2)
            try:
                cookies = await context.cookies()
                xhs = [c for c in cookies if "xiaohongshu.com" in c.get("domain", "")]
                if any(c["name"] in ("id_token", "customer-sso-sid") for c in xhs):
                    log_cb("✓ 检测到登录成功，正在提取 Cookie...")
                    cookie_map = {}

                    fut = asyncio.get_running_loop().create_future()
                    def on_req(r):
                        if "web/unread_count" in r.url:
                            h = r.headers.get("cookie", "")
                            if h and not fut.done():
                                try:
                                    fut.set_result(h)
                                except Exception:
                                    pass
                    page.on("request", on_req)
                    try:
                        await page.goto("https://www.xiaohongshu.com/explore",
                                        wait_until="domcontentloaded", timeout=15000)
                        header = await asyncio.wait_for(fut, timeout=10)
                        for part in header.split(";"):
                            idx = part.find("=")
                            if idx >= 0:
                                n, v = part[:idx].strip(), part[idx + 1:].strip()
                                if n:
                                    cookie_map[n] = v
                    except Exception:
                        pass
                    finally:
                        try:
                            page.remove_listener("request", on_req)
                        except Exception:
                            pass

                    all_cookies = await context.cookies()
                    for c in all_cookies:
                        if "xiaohongshu.com" not in c.get("domain", ""):
                            continue
                        n, v = c["name"], c["value"]
                        if n not in cookie_map or len(v) > len(cookie_map.get(n, "")):
                            cookie_map[n] = v

                    cookie_str = "; ".join(f"{n}={v}" for n, v in cookie_map.items())
                    if not cookie_str:
                        log_cb("✗ Cookie 为空，请重试")
                        done_cb(False)
                        break

                    log_cb(f"提取到 {len(cookie_map)} 个 Cookie，正在上传...")
                    body = {"cookies": cookie_str, "status": "active"} if platform_kind == "creator" \
                           else {"mainCookies": cookie_str, "status": "active"}
                    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
                    try:
                        r = req_lib.patch(
                            f"{server}/api/accounts/{account_id}",
                            json=body, headers=headers, timeout=15,
                            allow_redirects=True,
                        )
                        text = r.text.strip()
                        if not text:
                            log_cb(f"✗ 服务器返回空响应 (HTTP {r.status_code})，请检查 server 地址是否为 https")
                        else:
                            data = r.json()
                            if r.status_code == 200 and data.get("code") == 200:
                                log_cb("✓ Cookie 已成功保存到服务器！")
                                saved = True
                            else:
                                log_cb(f"✗ 保存失败: {data}")
                    except Exception as e:
                        log_cb(f"✗ 上传失败: {e}")
                    break
            except Exception as e:
                if "closed" in str(e).lower():
                    log_cb("浏览器已关闭")
                    break

        await browser.close()
        done_cb(saved)


# ── tkinter GUI ─────────────────────────────────────────────────────

class App(tk.Tk):
    def __init__(self):
        super().__init__()
        self.cfg = load_config()
        self.title("小红书本地登录助手")
        self.geometry("520x400")
        self.resizable(False, False)
        self.configure(bg="#f5f5f5")
        self._build_ui()
        if all(k in self.cfg for k in ("server", "account_id", "token", "platform")):
            self.after(400, self.start_login)
        else:
            self.log("⚠ 未找到 config.json，请从管理后台重新下载登录助手。")

    def _build_ui(self):
        header = tk.Frame(self, bg="#e74c3c", pady=14)
        header.pack(fill="x")
        tk.Label(header, text="小红书本地登录助手",
                 font=("Helvetica", 15, "bold"), bg="#e74c3c", fg="white").pack()
        name = self.cfg.get("account_name", "")
        tk.Label(header, text=f"账号: {name}" if name else "本地 Chrome 登录 · Cookie 自动上传",
                 font=("Helvetica", 9), bg="#e74c3c", fg="#ffcccc").pack()

        body = tk.Frame(self, bg="#f5f5f5", padx=16, pady=12)
        body.pack(fill="both", expand=True)

        self.log_text = tk.Text(body, height=14, font=("Menlo", 9),
                                bg="#1e1e1e", fg="#d4d4d4", relief="flat",
                                state="disabled", wrap="word", cursor="arrow")
        self.log_text.pack(fill="both", expand=True)

        btn_row = tk.Frame(body, bg="#f5f5f5")
        btn_row.pack(fill="x", pady=(10, 0))

        self.start_btn = tk.Button(
            btn_row, text="▶  开始登录",
            font=("Helvetica", 11, "bold"),
            bg="#e74c3c", fg="white", relief="flat",
            activebackground="#c0392b", activeforeground="white",
            padx=24, pady=7, cursor="hand2",
            command=self.start_login,
        )
        self.start_btn.pack(side="left")

        server = self.cfg.get("server", "")
        if server:
            tk.Button(btn_row, text="打开管理后台",
                      font=("Helvetica", 10), bg="#ecf0f1", relief="flat",
                      padx=12, pady=7, cursor="hand2",
                      command=lambda: webbrowser.open(server)).pack(side="right")

    def log(self, msg):
        def _do():
            self.log_text.config(state="normal")
            self.log_text.insert("end", msg + "\n")
            self.log_text.see("end")
            self.log_text.config(state="disabled")
        self.after(0, _do)

    def start_login(self):
        cfg = self.cfg
        if not all(k in cfg for k in ("server", "account_id", "token", "platform")):
            messagebox.showerror("配置缺失", "请从管理后台重新下载登录助手。")
            return
        self.start_btn.config(state="disabled", text="登录中...")
        self.log(f"服务器: {cfg['server']}")
        self.log(f"账号: {cfg.get('account_name', cfg['account_id'])}  平台: {cfg['platform']}")
        self.log("─" * 46)

        def run():
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            loop.run_until_complete(do_login(
                cfg["server"], cfg["account_id"], cfg["token"], cfg["platform"],
                self.log,
                lambda ok: self.after(0, self.on_done, ok),
            ))
            loop.close()

        threading.Thread(target=run, daemon=True).start()

    def on_done(self, success):
        self.start_btn.config(state="normal", text="▶  重新登录")
        self.log("─" * 46)
        if success:
            self.log("✓ 登录完成！可以关闭此窗口。")
            messagebox.showinfo("登录成功", "Cookie 已自动保存到服务器！\n可以关闭此窗口。")
        else:
            self.log("✗ 登录失败，请点击「重新登录」重试。")
            messagebox.showerror("登录失败", "请重试。")


if __name__ == "__main__":
    app = App()
    app.mainloop()
