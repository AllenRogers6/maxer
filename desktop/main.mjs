import { app, BrowserWindow, shell } from 'electron';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isAllowedExternalUrl } from './url-policy.mjs';

const APP_ROOT = app.isPackaged ? app.getAppPath() : resolve(import.meta.dirname, '..');
const DEV_URL = process.env.MAXER_DEV_SERVER_URL;
let serverProcess;
let mainWindow;
let appOrigin;
let quitting = false;

function getDataDirectory() {
  if (process.env.MAXER_DATA_DIR?.trim()) return resolve(process.env.MAXER_DATA_DIR);
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA || app.getPath('appData'), 'Maxer');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Maxer');
  return join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'maxer');
}

function reservePort(preferred = 4173) {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', (error) => {
      if (preferred !== 0) return reservePort(0).then(resolvePort, reject);
      reject(error);
    });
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
    if (url === origin || url.startsWith(`${origin}/`)) return;
    event.preventDefault();
    openExternal(url);
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = undefined; });
  void mainWindow.loadURL(origin);
}

function stopServer() {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill('SIGTERM');
    const child = serverProcess;
    const forceStop = setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGKILL');
    }, 5000);
    forceStop.unref();
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.maxer.desktop');
    try {
      const origin = await startServer();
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
  if (!mainWindow && !quitting) {
    if (appOrigin) createWindow(appOrigin);
    else void startServer().then(createWindow).catch((error) => {
      console.error(error);
      app.quit();
    });
  }
});
