#!/bin/bash
# 小红书本地登录助手 - Mac 启动器
# 第一次双击会被 Mac 拦下「无法打开 来自身份不明开发者」
# 请右键此文件 → 打开 → 弹窗再点「打开」即可。之后双击就能直接跑

cd "$(dirname "$0")"
clear
echo "═══════════════════════════════════════════════"
echo "  小红书本地登录助手 - Mac 版"
echo "═══════════════════════════════════════════════"
echo ""

wait_for_close() {
  echo ""
  echo "─────────────────────────────────────────"
  echo "按回车关闭此窗口..."
  read
  exit ${1:-0}
}

# 1. 检查 python3
if ! command -v python3 >/dev/null 2>&1; then
  echo "❌ 没找到 python3"
  echo ""
  echo "请按以下步骤安装："
  echo "  1) 装 Homebrew（如还没装），打开终端贴这一行："
  echo "     /bin/bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\""
  echo "  2) 装 Python："
  echo "     brew install python@3.11"
  echo "  3) 重新双击 run.command"
  wait_for_close 1
fi
echo "✓ Python: $(python3 --version)"

# 2. 检查 Chrome
if [ ! -d "/Applications/Google Chrome.app" ] && [ ! -d "$HOME/Applications/Google Chrome.app" ]; then
  echo "❌ 没找到 Google Chrome"
  echo ""
  echo "请安装 Chrome:"
  echo "  下载地址: https://www.google.cn/chrome/"
  echo "  装好后再次双击 run.command"
  wait_for_close 1
fi
echo "✓ Google Chrome 已安装"

# 3. 准备虚拟环境
VENV=".venv"
if [ ! -d "$VENV" ]; then
  echo ""
  echo "📦 首次启动，正在准备运行环境（约 30-60 秒，请耐心等）..."
  if ! python3 -m venv "$VENV" 2>&1; then
    echo "❌ 创建虚拟环境失败，请运行：brew install python@3.11"
    wait_for_close 1
  fi
fi

# shellcheck disable=SC1091
source "$VENV/bin/activate"

# 4. 装依赖（首次约 30 秒；之后直接跳过）
echo "📦 检查 Python 依赖..."
if ! pip install --quiet --disable-pip-version-check -r requirements.txt 2>&1; then
  echo "⚠ 国内网络可能慢，重试用清华镜像..."
  pip install --quiet --disable-pip-version-check \
    -i https://pypi.tuna.tsinghua.edu.cn/simple \
    -r requirements.txt || {
      echo "❌ 安装依赖失败，请检查网络"
      wait_for_close 1
    }
fi
echo "✓ 依赖就绪"

# 5. 检查 config.json
if [ ! -f "config.json" ]; then
  echo "❌ 没找到 config.json"
  echo ""
  echo "请去管理后台 https://redbookai.cn"
  echo "  账号管理 → 服务平台登录 → 下载 Mac 版"
  echo "  重新下载 zip，里面会含 config.json"
  wait_for_close 1
fi

# 6. 跑！
echo ""
echo "🚀 启动登录助手，Chrome 浏览器会弹出，请扫码登录..."
echo ""
python3 xhs_login.py

# 7. 关
wait_for_close 0
