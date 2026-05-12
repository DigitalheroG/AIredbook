@echo off
chcp 65001 >nul
echo ====================================
echo  小红书登录助手 - 打包脚本
echo ====================================

set PYTHON=C:\Users\Administrator\AppData\Local\Programs\Python\Python312\python.exe

echo [1/2] 安装依赖...
%PYTHON% -m pip install pyinstaller playwright requests -i https://pypi.tuna.tsinghua.edu.cn/simple -q

echo [2/2] 打包 exe...
%PYTHON% -m PyInstaller ^
    --onefile ^
    --windowed ^
    --name "小红书登录助手" ^
    --icon NONE ^
    --hidden-import playwright ^
    --hidden-import playwright.async_api ^
    --hidden-import playwright._impl._api_types ^
    --hidden-import requests ^
    --hidden-import asyncio ^
    --collect-all playwright ^
    xhs_login_main.py

echo.
if exist "dist\小红书登录助手.exe" (
    echo ✓ 打包成功！文件位置: dist\小红书登录助手.exe
) else (
    echo ✗ 打包失败，请查看上方错误信息
)
pause
