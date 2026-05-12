# GitHub Actions

## Mac DMG 构建（云端，免费）

### 一次性准备

1. 把这个项目推到一个 **GitHub 仓库**（**强烈建议设私有**，因为代码里有 JWT_SECRET 默认值等）。

   ```powershell
   cd F:\BaiduNetdiskDownload\redbook
   git init
   git add .
   git commit -m "initial commit"
   # 去 https://github.com/new 建一个 private 仓库（名字随意，例如 redbook）
   git remote add origin https://github.com/<你的用户名>/<仓库名>.git
   git branch -M main
   git push -u origin main
   ```

2. 验证 workflow 文件被识别：
   - 浏览器打开 `https://github.com/<你>/<仓库>/actions`
   - 应该能看到「Build Mac DMG」

### 触发构建

**方式 A：手动触发（推荐）**

1. 进 Actions Tab → 点 「Build Mac DMG」
2. 右上 「Run workflow」→ 选 branch `main` → Run
3. 5-10 分钟后跑完
4. 下方 Artifacts 区下载 `redbook-mac-arm64.zip` (M 芯片) 或 `redbook-mac-x64.zip` (Intel)
5. 解压拿到 `.dmg`

**方式 B：打 git tag 自动触发**

```powershell
git tag v1.0.18
git push origin v1.0.18
```

### Mac 用户使用

下载 `.dmg` 后双击挂载 → 把 Redbook.app 拖到 Applications。

⚠️ **未签名警告**：首次打开会被 Gatekeeper 拦下「无法打开... 来自身份不明开发者」。
- 解决：右键 Redbook.app → 「打开」→ 弹窗里点「打开」
- 或：系统设置 → 隐私与安全性 → 找到 Redbook → 点「仍要打开」

### Mac 版的限制

为了让 CI 能跑通，Mac 版**没**打包以下大件：

| 没打包 | 影响 |
|---|---|
| MediaCrawler (Python) | 「爬虫直取」功能不可用，需用户自己装 |
| Python 3.11 解释器 | 同上 |
| Playwright 浏览器 | 「服务平台登录」等浏览器自动化功能需要本机装 Chrome |

如果 Mac 用户需要全套功能：
1. 装 [Homebrew](https://brew.sh/)
2. `brew install python@3.11 uv ffmpeg`
3. `brew install --cask google-chrome`（如果还没装）
4. `git clone https://github.com/NanmiCoder/MediaCrawler ~/MediaCrawler`
5. `cd ~/MediaCrawler && uv sync`
6. 在 Redbook 设置里指向本机 MC 地址（这块还没做 UI，暂时改环境变量）

### 后续优化（要做但还没做）

- [ ] 加 macOS 代码签名（需 Apple Developer 账号 $99/年）
- [ ] 公证（Notarization）—— 用户不用右键打开
- [ ] Mac 版界面里加「连接本机 MediaCrawler」配置项
- [ ] 区分 Intel / M 芯片下载页
