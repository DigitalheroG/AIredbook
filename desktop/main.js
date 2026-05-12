const { app, BrowserWindow, shell, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const net = require('net');
const { spawn } = require('child_process');
const { autoUpdater } = require('electron-updater');

const HOST = '127.0.0.1';

let SERVER_PORT = parseInt(process.env.REDBOOK_PORT || '0', 10);
let MC_PORT = parseInt(process.env.MEDIACRAWLER_PORT || '0', 10);
let APP_URL = '';

let serverProcess = null;
let crawlerProcess = null;
let mainWindow = null;

function pickFreePort(preferred) {
  // 先试 preferred 端口，占用就用 0（随机空闲）
  function tryListen(p) {
    return new Promise((resolve) => {
      const srv = net.createServer();
      srv.unref();
      srv.on('error', () => resolve(null));
      srv.listen(p, HOST, () => {
        const got = srv.address().port;
        srv.close(() => resolve(got));
      });
    });
  }
  return (async () => {
    if (preferred) {
      const ok = await tryListen(preferred);
      if (ok) return ok;
      console.log(`[port] ${preferred} 被占用，改用随机端口`);
    }
    return tryListen(0);
  })();
}

function getPaths() {
  const isPackaged = app.isPackaged;
  const root = isPackaged
    ? process.resourcesPath
    : path.resolve(__dirname, '..');
  return {
    serverDir: path.join(root, 'server'),
    webDistDir: path.join(root, 'web', 'dist'),
  };
}

function ensureUserDb(userDataDir, serverDir) {
  const dbPath = path.join(userDataDir, 'local.db');
  if (!fs.existsSync(dbPath)) {
    const seed = path.join(serverDir, 'prisma', 'dev.db');
    if (fs.existsSync(seed)) {
      fs.copyFileSync(seed, dbPath);
    }
  }
  return dbPath;
}

async function startServer() {
  SERVER_PORT = await pickFreePort(13001);
  APP_URL = `http://${HOST}:${SERVER_PORT}`;
  console.log(`[server] listening port: ${SERVER_PORT}`);
  const { serverDir, webDistDir } = getPaths();
  const userDataDir = app.getPath('userData');
  fs.mkdirSync(userDataDir, { recursive: true });
  const uploadDir = path.join(userDataDir, 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });

  const dbPath = ensureUserDb(userDataDir, serverDir);
  const entry = path.join(serverDir, 'dist', 'src', 'index.js');

  if (!fs.existsSync(entry)) {
    throw new Error(`Server entry not found: ${entry}`);
  }

  const env = {
    ...process.env,
    PORT: String(SERVER_PORT),
    HOST,
    NODE_ENV: 'production',
    DATABASE_URL: `file:${dbPath.replace(/\\/g, '/')}`,
    UPLOAD_DIR: uploadDir,
    WEB_DIST_DIR: webDistDir,
    JWT_SECRET: process.env.JWT_SECRET || 'redbook-desktop-default-secret',
    MEDIACRAWLER_PORT: String(MC_PORT || ''),
    MEDIACRAWLER_HOST: HOST,
    ELECTRON_RUN_AS_NODE: '1',
  };

  serverProcess = spawn(process.execPath, [entry], {
    cwd: serverDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProcess.stdout.on('data', (d) =>
    process.stdout.write(`[server] ${d}`)
  );
  serverProcess.stderr.on('data', (d) =>
    process.stderr.write(`[server] ${d}`)
  );
  serverProcess.on('exit', (code, sig) => {
    console.log(`[server] exited code=${code} sig=${sig}`);
    serverProcess = null;
  });
}

function ensureVenvHome(venvCfgPath, pythonHome) {
  if (!fs.existsSync(venvCfgPath)) return;
  let content;
  try {
    content = fs.readFileSync(venvCfgPath, 'utf8');
  } catch (e) {
    console.error('[crawler] read pyvenv.cfg failed', e);
    return;
  }
  const wanted = `home = ${pythonHome}`;
  if (content.split(/\r?\n/).some((line) => line.trim() === wanted)) return;
  const rewritten = content.replace(/^home\s*=.*$/m, wanted);
  try {
    fs.writeFileSync(venvCfgPath, rewritten);
    console.log('[crawler] pyvenv.cfg home rewritten →', pythonHome);
  } catch (e) {
    console.error('[crawler] write pyvenv.cfg failed', e);
  }
}

async function startMediaCrawler() {
  if (!app.isPackaged) {
    console.log('[crawler] dev mode, skip auto-start');
    return;
  }
  const resources = process.resourcesPath;
  const mcDir = path.join(resources, 'MediaCrawler');
  const pythonHome = path.join(resources, 'python311');
  const venvPython = path.join(mcDir, '.venv', 'Scripts', 'python.exe');

  if (!fs.existsSync(venvPython)) {
    console.error('[crawler] venv python not found:', venvPython);
    return;
  }
  if (!fs.existsSync(path.join(mcDir, 'api', 'main.py'))) {
    console.error('[crawler] MediaCrawler/api/main.py not found');
    return;
  }

  ensureVenvHome(path.join(mcDir, '.venv', 'pyvenv.cfg'), pythonHome);

  if (!MC_PORT) MC_PORT = await pickFreePort(8080);
  console.log(`[crawler] listening port: ${MC_PORT}`);

  const env = {
    ...process.env,
    PYTHONIOENCODING: 'utf-8',
    MEDIACRAWLER_PORT: String(MC_PORT),
    MEDIACRAWLER_HOST: HOST,
  };

  try {
    crawlerProcess = spawn(venvPython, ['-m', 'api.main'], {
      cwd: mcDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    crawlerProcess.stdout.on('data', (d) =>
      process.stdout.write(`[crawler] ${d}`)
    );
    crawlerProcess.stderr.on('data', (d) =>
      process.stderr.write(`[crawler] ${d}`)
    );
    crawlerProcess.on('exit', (code, sig) => {
      console.log(`[crawler] exited code=${code} sig=${sig}`);
      crawlerProcess = null;
    });
  } catch (e) {
    console.error('[crawler] spawn failed', e);
  }
}

function waitForServer(timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get(APP_URL, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() > deadline) {
          reject(new Error(`Server did not start within ${timeoutMs}ms`));
        } else {
          setTimeout(tick, 400);
        }
      });
    };
    tick();
  });
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    title: 'Redbook',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  mainWindow.setMenu(null);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadFile(path.join(__dirname, 'loading.html'));

  try {
    await waitForServer();
    await mainWindow.loadURL(APP_URL);
  } catch (err) {
    const html =
      '<h1 style="font-family:sans-serif;color:#c00">服务启动失败</h1>' +
      `<pre>${String(err && err.message)}</pre>`;
    await mainWindow.loadURL(
      'data:text/html;charset=utf-8,' + encodeURIComponent(html)
    );
  }
}

function sendUpdaterEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater-event', payload);
  }
}

let updateReadyVersion = null;

function setupAutoUpdater() {
  // Always register IPC, even in dev (returns version etc.)
  ipcMain.handle('get-app-version', () => ({
    version: app.getVersion(),
    isPackaged: app.isPackaged,
  }));

  if (!app.isPackaged) {
    ipcMain.handle('check-for-updates', () => ({ ok: false, message: '开发模式不检查更新' }));
    ipcMain.handle('install-update-now', () => ({ ok: false }));
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on('error', (err) => {
    console.error('[updater]', err && err.message);
    sendUpdaterEvent({ type: 'error', message: err && err.message });
  });
  autoUpdater.on('checking-for-update', () => sendUpdaterEvent({ type: 'checking' }));
  autoUpdater.on('update-available', (info) => sendUpdaterEvent({ type: 'available', version: info && info.version }));
  autoUpdater.on('update-not-available', (info) => sendUpdaterEvent({ type: 'not-available', version: info && info.version }));
  autoUpdater.on('download-progress', (p) =>
    sendUpdaterEvent({
      type: 'progress',
      percent: p.percent,
      bytesPerSecond: p.bytesPerSecond,
      transferred: p.transferred,
      total: p.total,
    }),
  );
  autoUpdater.on('update-downloaded', async (info) => {
    updateReadyVersion = info && info.version;
    sendUpdaterEvent({ type: 'downloaded', version: updateReadyVersion });
  });

  ipcMain.handle('check-for-updates', async () => {
    try {
      const r = await autoUpdater.checkForUpdates();
      return {
        ok: true,
        currentVersion: app.getVersion(),
        latestVersion: r && r.updateInfo && r.updateInfo.version,
        hasUpdate: r && r.updateInfo && r.updateInfo.version !== app.getVersion(),
      };
    } catch (e) {
      return { ok: false, message: e && e.message };
    }
  });

  ipcMain.handle('install-update-now', () => {
    if (!updateReadyVersion) return { ok: false, message: '没有可安装的更新' };
    setImmediate(() => autoUpdater.quitAndInstall(false, true));
    return { ok: true };
  });

  autoUpdater.checkForUpdates().catch((e) =>
    console.error('[updater] check failed', e && e.message),
  );
}

function killChildren() {
  for (const p of [serverProcess, crawlerProcess]) {
    if (!p) continue;
    try {
      p.kill();
    } catch (_) {}
  }
}

app.whenReady().then(async () => {
  // 先确定 MC 端口（即使没启动也得占位给 server 用 env 传过去）
  try {
    MC_PORT = await pickFreePort(8080);
  } catch (e) { console.error('[port] pick mc port failed', e); MC_PORT = 8080; }

  try {
    await startServer();
  } catch (e) {
    console.error(e);
  }
  try {
    startMediaCrawler();
  } catch (e) {
    console.error(e);
  }
  await createWindow();
  setTimeout(() => setupAutoUpdater(), 3000);
});

app.on('window-all-closed', () => {
  killChildren();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  killChildren();
});
