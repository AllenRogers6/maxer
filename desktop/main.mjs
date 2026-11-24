import { app, BrowserWindow, shell, Tray, Menu, Notification, nativeImage, ipcMain } from 'electron';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { isAllowedExternalUrl } from './url-policy.mjs';

const APP_ROOT = app.isPackaged ? app.getAppPath() : resolve(import.meta.dirname, '..');
const DEV_URL = process.env.MAXER_DEV_SERVER_URL;
let serverProcess;
let mainWindow;
let appOrigin;
let quitting = false;
let tray;
let queueStatus = { pausedCount: 0, uncertainCount: 0, preparedCount: 0, submittedCount: 0 };

function getDataDirectory() {
  if (process.env.MAXER_DATA_DIR?.trim()) return resolve(process.env.MAXER_DATA_DIR);
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA || app.getPath('appData'), 'Maxer');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Maxer');
  return join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'maxer');
}

function reservePort(preferred = 4173) {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(preferred, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolvePort(port));
    });
  });
}

async function waitForServer(url, child) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (child?.exitCode !== null && child?.exitCode !== undefined) {
      throw new Error(`Maxer server exited with code ${child.exitCode}.`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1200) });
      if (response.status < 500) return;
    } catch {}
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error('Maxer server did not become ready within 30 seconds.');
}

async function startServer() {
  if (appOrigin) return appOrigin;
  if (DEV_URL) {
    await waitForServer(DEV_URL);
    appOrigin = DEV_URL;
    return appOrigin;
  }

  const port = await reservePort();
  const origin = `http://127.0.0.1:${port}`;
  const nodePath = app.isPackaged
    ? join(process.resourcesPath, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node')
    : process.env.MAXER_NODE_PATH;

  if (!nodePath) throw new Error('Set MAXER_NODE_PATH to a Node.js 26.13+ executable.');
  const env = {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    ORIGIN: origin,
    MAXER_DATA_DIR: getDataDirectory(),
    MAXER_BROWSER_DRIVER: 'playwright',
    PLAYWRIGHT_BROWSERS_PATH: join(process.resourcesPath, 'runtime', 'browsers'),
    BODY_SIZE_LIMIT: '110M',
    NODE_ENV: 'production'
  };

  serverProcess = spawn(nodePath, ['scripts/desktop.mjs'], {
    cwd: APP_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  serverProcess.stdout.on('data', (chunk) => process.stdout.write(chunk));
  serverProcess.stderr.on('data', (chunk) => process.stderr.write(chunk));
  serverProcess.once('error', (error) => console.error('Maxer server failed to start:', error));

  await waitForServer(origin, serverProcess);
  appOrigin = origin;
  return appOrigin;
}

function openExternal(rawUrl) {
  if (!isAllowedExternalUrl(rawUrl)) return;
  void shell.openExternal(rawUrl);
}

function createWindow(origin) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 960,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: join(APP_ROOT, 'desktop', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      allowRunningInsecureContent: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    try { if (new URL(url).origin === origin) return; } catch {}
    event.preventDefault();
    openExternal(url);
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
  mainWindow.on('closed', () => { mainWindow = undefined; });
  void mainWindow.loadURL(origin);
}


function openNeedsYou() {
  if (!appOrigin) return;
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow(appOrigin);
  }
  if (mainWindow?.isMinimized()) mainWindow.restore();
  mainWindow?.show();
  mainWindow?.focus();
  void mainWindow?.loadURL(new URL('/needs-you', appOrigin).toString());
}

function refreshTray() {
  if (!tray) return;
  const attention = queueStatus.pausedCount + queueStatus.uncertainCount;
  tray.setToolTip(`Maxer · ${attention} need attention`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `${queueStatus.pausedCount} paused · ${queueStatus.uncertainCount} uncertain`, enabled: false },
    { label: `${queueStatus.preparedCount} prepared · ${queueStatus.submittedCount} submitted`, enabled: false },
    { type: 'separator' },
    { label: 'Open Needs you', click: openNeedsYou },
    { label: 'Show Maxer', click: () => { if (mainWindow?.isMinimized()) mainWindow.restore(); mainWindow?.show(); mainWindow?.focus(); } },
    { type: 'separator' },
    { label: 'Quit Maxer', click: () => app.quit() }
  ]));
}

function createTray() {
  if (tray) return;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect x="2" y="2" width="28" height="28" rx="7" fill="#0d9488"/><path d="M8 23V9h3l5 7 5-7h3v14h-3V14l-5 7-5-7v9z" fill="#fff"/></svg>';
  const icon = nativeImage.createFromDataURL('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'));
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.on('click', openNeedsYou);
  refreshTray();
}

function isTrustedDesktopFrame(event) {
  try {
    return Boolean(appOrigin && event.senderFrame && new URL(event.senderFrame.url).origin === new URL(appOrigin).origin);
  } catch {
    return false;
  }
}

ipcMain.on('maxer:queue-status', (event, status) => {
  if (!isTrustedDesktopFrame(event) || !status || typeof status !== 'object') return;
  const keys = ['pausedCount', 'uncertainCount', 'preparedCount', 'submittedCount'];
  if (keys.some((key) => !Number.isInteger(status[key]) || status[key] < 0 || status[key] > 10000)) return;
  const previousStatus = queueStatus;
  queueStatus = Object.fromEntries(keys.map((key) => [key, status[key]]));
  refreshTray();
  const pausedIncrease = queueStatus.pausedCount - previousStatus.pausedCount;
  const uncertainIncrease = queueStatus.uncertainCount - previousStatus.uncertainCount;
  const attentionChanges = [];
  if (pausedIncrease > 0) attentionChanges.push(`${pausedIncrease} newly paused`);
  if (uncertainIncrease > 0) attentionChanges.push(`${uncertainIncrease} uncertain`);
  if (attentionChanges.length && Notification.isSupported()) {
    const notification = new Notification({
      title: 'Maxer needs your attention',
      body: attentionChanges.join(' · ') + ' application(s)'
    });
    notification.on('click', openNeedsYou);
    notification.show();
  }
});

ipcMain.on('maxer:open-needs-you', (event) => {
  if (isTrustedDesktopFrame(event)) openNeedsYou();
});

function stopServer() {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill('SIGTERM');
    const child = serverProcess;
    const forceStop = setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGKILL');
    }, 10000);
    forceStop.unref();
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.maxer.desktop');
    try {
      const origin = await startServer();
      createTray();
      createWindow(origin);
    } catch (error) {
      console.error(error);
      app.quit();
    }
  });
}

app.on('before-quit', () => {
  quitting = true;
  stopServer();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => {
  if (quitting) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    return;
  }
  if (appOrigin) { createTray(); createWindow(appOrigin); }
  else void startServer().then((origin) => { createTray(); createWindow(origin); }).catch((error) => {
    console.error(error);
    app.quit();
  });
});
