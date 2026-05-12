# -*- mode: python ; coding: utf-8 -*-
"""
PyInstaller spec for building a macOS .app bundle of the login helper.
不打包 Chromium（用本机 Chrome），仅打 Python 解释器 + playwright + requests + tkinter。
"""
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
    'tkinter',
    'tkinter.filedialog',
    'tkinter.messagebox',
]
tmp_ret = collect_all('playwright')
datas += tmp_ret[0]
binaries += tmp_ret[1]
hiddenimports += tmp_ret[2]

a = Analysis(
    ['xhs_login.py'],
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
    [],
    exclude_binaries=True,
    name='XhsLogin',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=True,         # 让 Mac 双击文件后传到 sys.argv（虽然我们用 filedialog 不依赖这个）
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name='XhsLogin',
)

app = BUNDLE(
    coll,
    name='XhsLogin.app',
    icon=None,
    bundle_identifier='com.redbook.xhslogin',
    version='1.0.0',
    info_plist={
        'CFBundleName': 'XhsLogin',
        'CFBundleDisplayName': '小红书登录助手',
        'CFBundleShortVersionString': '1.0.0',
        'CFBundleVersion': '1.0.0',
        'NSHighResolutionCapable': True,
        'LSMinimumSystemVersion': '10.15.0',
        'NSRequiresAquaSystemAppearance': False,
    },
)
