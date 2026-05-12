小红书本地登录助手 - Mac 版
============================

【使用步骤】

1. 解压本 zip 到任意位置（例如桌面）

2. 双击 run.command 启动
   - 首次启动会弹出「无法打开 - 来自身份不明开发者」
   - 解决：右键 run.command → 「打开」→ 弹窗里点「打开」
   - 之后双击就能直接跑了

3. 首次启动需要 30-60 秒（创建虚拟环境 + 装 playwright/requests）
   后续启动几秒内就跑起来

4. 程序会自动弹出 Chrome 让你扫码登录小红书
   登录成功后 cookie 自动上传，窗口自动关闭


【系统要求】

- macOS 10.15+ (Catalina 及以上)
- Python 3.10+
  没装的话先装 Homebrew：https://brew.sh/
  然后 `brew install python@3.11`
- Google Chrome
  https://www.google.cn/chrome/


【文件清单】

- run.command       双击启动（Mac 专用，bash 脚本）
- xhs_login.py      主程序
- requirements.txt  Python 依赖列表
- config.json       账号配置（由管理后台生成，包含一次性 token）
- README.txt        本说明


【常见问题】

Q: 启动时报"无法打开来自身份不明开发者"
A: 右键 run.command → 打开 → 仍然打开

Q: pip install 卡住
A: 国内网络慢，换源：
   pip install -i https://pypi.tuna.tsinghua.edu.cn/simple -r requirements.txt

Q: 提示找不到 Chrome
A: 装 Chrome 到 /Applications/ 即可

Q: 登录卡在「等待扫码」
A: 小红书会要求二次扫码确认，注意 Chrome 窗口里的二次扫码弹窗
