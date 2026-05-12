#!/bin/bash
# 在 macOS 上把 PyInstaller 产出的 XhsLogin.app 打成 .pkg 安装包
# 假设当前目录有 dist/XhsLogin.app（PyInstaller 输出）
set -euo pipefail

APP_NAME="XhsLogin.app"
DIST_DIR="dist"
APP_PATH="$DIST_DIR/$APP_NAME"
PKG_OUT="$DIST_DIR/XhsLogin-Installer.pkg"
IDENTIFIER="com.redbook.xhslogin.installer"
VERSION="1.0.0"

if [ ! -d "$APP_PATH" ]; then
  echo "❌ 没找到 $APP_PATH，先跑 pyinstaller xhs_login_mac.spec"
  exit 1
fi

# 给 app 内的二进制设置 +x
chmod -R +x "$APP_PATH/Contents/MacOS" || true

# component pkg：会把 XhsLogin.app 安装到 /Applications/
pkgbuild \
  --root "$DIST_DIR" \
  --component-plist /dev/null \
  --identifier "$IDENTIFIER" \
  --version "$VERSION" \
  --install-location "/Applications" \
  --scripts "scripts" \
  "$PKG_OUT" 2>/dev/null || \
pkgbuild \
  --root "$DIST_DIR" \
  --identifier "$IDENTIFIER" \
  --version "$VERSION" \
  --install-location "/Applications" \
  "$PKG_OUT"

echo "✓ 打包成功：$PKG_OUT"
ls -lah "$PKG_OUT"
