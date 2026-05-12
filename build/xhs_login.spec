# -*- mode: python ; coding: utf-8 -*-
# 精简版：不打包 Chromium（使用本机 Chrome），体积从 ~300MB 降到 ~40MB
from PyInstaller.utils.hooks import collect_all

datas = []
binaries = []
hiddenimports = [
    'playwright',
    'playwright.async_api',
    'playwright._impl._browser',
    'playwright._impl._browser_context',
    'playwright._impl._page',
    'requests',
]
tmp_ret = collect_all('playwright')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]


a = Analysis(
    ['xhs_login_main.py'],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='xhs_login',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
