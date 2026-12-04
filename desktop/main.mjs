// oxlint-disable unicorn/consistent-function-scoping -- callbacks retain page/session/lifecycle scope or browser serialization context.
// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { app, BrowserWindow, shell, Tray, Menu, Notification, nativeImage, nativeTheme, ipcMain, safeStorage, autoUpdater } from 'electron';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync, linkSync, renameSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { isAllowedExternalUrl } from './url-policy.mjs';
import { getQueueAttentionChanges } from './queue-status.mjs';
import { getLinuxKeyringBackend } from './linux-keyring.mjs';
import { stopChildProcesses, waitForHttpServer } from './child-process-lifecycle.mjs';
import { normalizeDesktopTheme, recolorTrayPng } from './theme.mjs';
import { isLocalMaxerUrl, runMaxerCli } from '../scripts/maxer-cli-core.mjs';

const APP_SHELL_ROOT = app.isPackaged ? app.getAppPath() : resolve(import.meta.dirname, '..');
const APP_RUNTIME_ROOT = app.isPackaged ? join(process.resourcesPath, 'app.asar.unpacked') : APP_SHELL_ROOT;
const linuxKeyringBackend = getLinuxKeyringBackend();
if (linuxKeyringBackend) app.commandLine.appendSwitch('password-store', linuxKeyringBackend);
const DEV_URL = process.env.MAXER_DEV_SERVER_URL;
let serverProcess;
let workerProcess;
let mainWindow;
let appOrigin;
let quitting = false;

const desktopSmokeTest = process.env.MAXER_DESKTOP_SMOKE_TEST === '1';
if (desktopSmokeTest) {
  process.once('SIGINT', () => app.quit());
  process.once('SIGTERM', () => app.quit());
}
let tray;
let queueStatus = { pausedCount: 0, uncertainCount: 0, preparedCount: 0, submittedCount: 0 };
let queueStatusInitialized = false;
let databaseKey = null;
let desktopTheme = normalizeDesktopTheme();

function getDataDirectory() {
  if (process.env.MAXER_DATA_DIR?.trim()) return resolve(process.env.MAXER_DATA_DIR);
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA || app.getPath('appData'), 'Maxer');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Maxer');
  return join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'maxer');
}

function getCliConfiguredUrl() {
  const path = join(getDataDirectory(), 'cli-config.json');
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 16384) return null;
    const value = JSON.parse(readFileSync(path, 'utf8'))?.baseURL;
    if (typeof value !== 'string') return null;
    const url = new URL(value);
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname.toLowerCase()) &&
      ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

function readDatabaseHeader(path) {
  const fd = openSync(path, 'r');
  try {
    const header = Buffer.alloc(16);
    const count = readSync(fd, header, 0, header.length, 0);
    return count === 16 ? header : null;
  } finally {
    closeSync(fd);
  }
}

async function loadDatabaseEncryptionKey(options = {}) {
  const encryptionModePath = join(getDataDirectory(), 'database-encryption.json');
  if (options.force !== true) {
    try { if (JSON.parse(readFileSync(encryptionModePath, 'utf8')).enabled === false) return null; } catch {}
  }
  if (!await safeStorage.isAsyncEncryptionAvailable()) {
    throw new Error('Maxer cannot access an OS-backed key store. On Arch Linux with Hyprland, install gnome-keyring and libsecret, start the gnome-keyring-daemon user service, and restart Maxer.');
  }
  if (process.platform === 'linux') {
    const backend = safeStorage.getSelectedStorageBackend();
    if (!backend || backend === 'basic_text' || backend === 'unknown') {
      throw new Error('Maxer selected an unsupported Linux key store. Configure GNOME Keyring/Secret Service or KWallet; basic_text is deliberately rejected because it does not protect the database key.');
    }
  }

  const directory = getDataDirectory();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { chmodSync(directory, 0o700); } catch {}
  const keyPath = join(directory, 'database-key.enc');
  const envelopePath = options.envelopePath ? resolve(options.envelopePath) : keyPath;
  const databasePath = join(directory, 'maxer.sqlite');

  async function persistWrappedKey(key, targetPath = keyPath) {
    const temporary = targetPath + '.' + randomUUID() + '.tmp';
    const wrapped = (await safeStorage.encryptStringAsync(key)).toString('base64') + '\n';
    const fd = openSync(temporary, 'wx', 0o600);
    try {
      writeFileSync(fd, wrapped, 'utf8');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    try {
      if (existsSync(targetPath)) {
        renameSync(temporary, targetPath);
      } else {
        linkSync(temporary, targetPath);
        unlinkSync(temporary);
      }
      try { chmodSync(targetPath, 0o600); } catch {}
      try {
        const directoryFd = openSync(directory, 'r');
        try { fsyncSync(directoryFd); } finally { closeSync(directoryFd); }
      } catch {}
    } catch (error) {
      try { unlinkSync(temporary); } catch {}
      throw error;
    }
  }

  if (existsSync(envelopePath)) {
    const info = lstatSync(envelopePath);
    if (!info.isFile() || info.isSymbolicLink() || info.size < 1 || info.size > 8192) {
      throw new Error('The database key envelope must be a small regular file.');
    }
    try { chmodSync(envelopePath, 0o600); } catch {}
    const encoded = readFileSync(envelopePath, 'utf8').trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error('The stored database key envelope is malformed.');
    const encryptedEnvelope = Buffer.from(encoded, 'base64');
    let decrypted;
    try {
      decrypted = await safeStorage.decryptStringAsync(encryptedEnvelope);
    } catch { throw new Error('Maxer could not decrypt the database key using the OS keychain.'); }
    const key = decrypted.result;
    if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('The stored database key has an invalid format.');
    if (decrypted.shouldReEncrypt && envelopePath === keyPath) {
      await persistWrappedKey(key, keyPath);
    }
    return key.toLowerCase();
  }

  if (options.envelopePath) {
    throw new Error('The backup does not contain an OS-wrapped database key. Set MAXER_DATABASE_KEY from the deployment secret manager before restoring.');
  }

  if (existsSync(databasePath)) {
    const info = lstatSync(databasePath);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('The Maxer database must be a regular file.');
    const header = readDatabaseHeader(databasePath);
    const plaintext = header?.equals(Buffer.from('SQLite format 3\0', 'binary')) ?? false;
    if (!plaintext) {
      throw new Error('The encrypted database key is missing. Restore database-key.enc from the same OS account or restore a matching verified database/key backup.');
    }
  }

  const key = randomBytes(32).toString('hex');
  await persistWrappedKey(key);
  return key;
}

function databaseMaintenanceRequest() {
  const index = process.argv.findIndex((value) => value === '--db-backup' || value === '--db-restore');
  if (index < 0) return null;
  const command = process.argv[index] === '--db-backup' ? 'backup' : 'restore';
  const target = process.argv[index + 1];
  if (!target || target.startsWith('--') || process.argv[index + 2]) {
    throw new Error('Usage: Maxer --db-backup /absolute/path/backup.sqlite OR Maxer --db-restore /absolute/path/backup.sqlite');
  }
  return { command, target: resolve(target) };
}

function workspaceTransferRequest() {
  const flags = ['--workspace-export', '--workspace-import'];
  const indexes = flags.map((flag) => process.argv.findIndex((value) => value === flag)).filter((index) => index >= 0);
  if (indexes.length === 0) return null;
  if (indexes.length !== 1) throw new Error('Choose either --workspace-export or --workspace-import, not both.');
  const index = indexes[0];
  const flag = process.argv[index];
  const target = process.argv[index + 1];
  if (!target || target.startsWith('--') || process.argv[index + 2]) {
    throw new Error('Usage: Maxer --workspace-export /path/to/new-transfer-folder OR Maxer --workspace-import /path/to/transfer-folder');
  }
  return { kind: 'workspace-transfer', command: flag === '--workspace-export' ? 'export' : 'import', target: resolve(target) };
}

function getDatabaseNodePath(message) {
  const nodePath = app.isPackaged
    ? join(process.resourcesPath, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node')
    : process.env.MAXER_NODE_PATH;
  if (!nodePath) throw new Error(message);
  return nodePath;
}

function runDatabaseNodeScript(nodePath, scriptArgs, key, failureMessage) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(nodePath, scriptArgs, {
      cwd: APP_RUNTIME_ROOT,
      env: {
        ...process.env,
        MAXER_DATA_DIR: getDataDirectory(),
        ...(key ? { MAXER_DATABASE_KEY: key } : {}),
        NODE_ENV: 'production'
      },
      stdio: 'inherit',
      windowsHide: true
    });
    let settled = false;
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
    child.once('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      if (code === 0) resolvePromise();
      else reject(new Error(failureMessage(signal ?? 'exit code ' + code)));
    });
  });
}

async function runDatabaseMaintenance(request) {
  let encryptionDisabled = false;
  try { encryptionDisabled = JSON.parse(readFileSync(join(getDataDirectory(), 'database-encryption.json'), 'utf8')).enabled === false; } catch {}
  let key = null;
  if (request.command === 'restore') {
    const backupEnvelope = request.target + '.key.enc';
    if (process.env.MAXER_DATABASE_KEY?.trim()) {
      key = process.env.MAXER_DATABASE_KEY.trim();
    } else if (existsSync(backupEnvelope)) {
      key = await loadDatabaseEncryptionKey({ envelopePath: backupEnvelope, force: true });
    } else if (existsSync(join(getDataDirectory(), 'database-key.enc'))) {
      key = await loadDatabaseEncryptionKey({ force: true });
    }
    if (!key) throw new Error('The encrypted backup key is unavailable. Restore its .key.enc sidecar from the same OS keychain or provide the matching deployment secret.');
  } else {
    key = encryptionDisabled ? null : process.env.MAXER_DATABASE_KEY?.trim() || await loadDatabaseEncryptionKey();
  }
  delete process.env.MAXER_DATABASE_KEY;
  const nodePath = getDatabaseNodePath('Set MAXER_NODE_PATH to a Node.js 26.13+ executable for database maintenance.');
  const script = join(APP_RUNTIME_ROOT, 'scripts', request.command + '.mjs');
  const scriptArgs = [script, request.target, ...(request.replace ? ['--replace'] : [])];
  await runDatabaseNodeScript(nodePath, scriptArgs, key,
    (status) => 'Database ' + request.command + ' failed (' + status + ').');
}

function writeDatabaseEncryptionMode(enabled) {
  const path = join(getDataDirectory(), 'database-encryption.json');
  const temporary = path + '.' + randomUUID() + '.tmp';
  const descriptor = openSync(temporary, 'wx', 0o600);
  try {
    writeFileSync(descriptor, JSON.stringify({ enabled, updatedAt: new Date().toISOString() }) + '\n', 'utf8');
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  try {
    renameSync(temporary, path);
  } catch (error) {
    if (!existsSync(path)) throw error;
    unlinkSync(path);
    renameSync(temporary, path);
  }
  try { chmodSync(path, 0o600); } catch {}
}

async function runWorkspaceTransfer(request) {
  if (DEV_URL) throw new Error('Portable workspace migration requires the desktop-managed local runtime. Stop the external development server and run Maxer desktop:dev or use the packaged app.');
  let key;
  if (request.command === 'export') {
    let encryptionDisabled = false;
    try { encryptionDisabled = JSON.parse(readFileSync(join(getDataDirectory(), 'database-encryption.json'), 'utf8')).enabled === false; } catch {}
    key = encryptionDisabled ? null : process.env.MAXER_DATABASE_KEY?.trim() || await loadDatabaseEncryptionKey();
  } else {
    key = process.env.MAXER_DATABASE_KEY?.trim() || await loadDatabaseEncryptionKey({ force: true });
    if (!key) throw new Error('A new destination database key could not be created. Configure OS-backed encryption before importing.');
  }
  delete process.env.MAXER_DATABASE_KEY;
  await stopServerAndWorker();
  const nodePath = getDatabaseNodePath('Set MAXER_NODE_PATH to a Node.js 26.13+ executable for workspace migration.');
  const script = join(APP_RUNTIME_ROOT, 'scripts', 'workspace-transfer.mjs');
  await runDatabaseNodeScript(nodePath, [script, request.command, request.target], key,
    (status) => 'Workspace ' + request.command + ' failed (' + status + ').');
  if (request.command === 'import') writeDatabaseEncryptionMode(true);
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

async function findExistingServer(additionalUrl = null) {
  const candidates = additionalUrl
    ? [additionalUrl]
    : [...new Set([getCliConfiguredUrl(), DEV_URL, 'http://127.0.0.1:4173', 'http://127.0.0.1:5173'].filter(Boolean))];
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname.toLowerCase())) continue;
      const response = await fetch(new URL('/desktop-ready.txt', url.origin), {
        signal: AbortSignal.timeout(1200),
        redirect: 'error'
      });
      if (response.ok) return url.origin;
    } catch {}
  }
  return null;
}

async function startServer() {
  if (appOrigin) return appOrigin;
  if (DEV_URL) {
    let encryptionDisabled = false;
    try { encryptionDisabled = JSON.parse(readFileSync(join(getDataDirectory(), 'database-encryption.json'), 'utf8')).enabled === false; } catch {}
    if (!process.env.MAXER_DATABASE_KEY?.trim() && !encryptionDisabled) {
      throw new Error('An external encrypted development server must use the matching MAXER_DATABASE_KEY. Run npm run desktop:dev to load the key from the OS keychain.');
    }
    await waitForHttpServer(DEV_URL, undefined, { shouldStop: () => quitting });
    appOrigin = DEV_URL;
    return appOrigin;
  }

  const port = await reservePort(app.isPackaged ? 4173 : 5173);
  const origin = `http://127.0.0.1:${port}`;
  const nodePath = app.isPackaged
    ? join(process.resourcesPath, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node')
    : process.env.MAXER_NODE_PATH;

  if (!nodePath) throw new Error('Set MAXER_NODE_PATH to a Node.js 26.13+ executable.');
  let encryptionDisabled = false;
  try { encryptionDisabled = JSON.parse(readFileSync(join(getDataDirectory(), 'database-encryption.json'), 'utf8')).enabled === false; } catch {}
  databaseKey = encryptionDisabled ? null : process.env.MAXER_DATABASE_KEY?.trim() || await loadDatabaseEncryptionKey();
  if (databaseKey && !/^[a-f0-9]{64}$/i.test(databaseKey)) {
    throw new Error('The Maxer database encryption key must be exactly 64 hexadecimal characters.');
  }
  delete process.env.MAXER_DATABASE_KEY;
  if (quitting) throw new Error('Maxer is shutting down.');
  const env = {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    ORIGIN: origin,
    MAXER_DATA_DIR: getDataDirectory(),
    ...(databaseKey ? { MAXER_DATABASE_KEY: databaseKey } : {}),
    MAXER_BROWSER_DRIVER: 'playwright',
    BODY_SIZE_LIMIT: '110M',
    NODE_ENV: app.isPackaged ? 'production' : 'development',
    ...(app.isPackaged
      ? { PLAYWRIGHT_BROWSERS_PATH: join(process.resourcesPath, 'runtime', 'browsers') }
      : {})
  };
  const serverArgs = app.isPackaged
    ? ['scripts/desktop.mjs']
    : [
        '--env-file-if-exists=.env',
        resolve(APP_RUNTIME_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
        'dev',
        '--host', '127.0.0.1',
        '--port', String(port),
        '--strictPort'
      ];

  serverProcess = spawn(nodePath, serverArgs, {
    cwd: APP_RUNTIME_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  serverProcess.stdout.on('data', (chunk) => process.stdout.write(chunk));
  serverProcess.stderr.on('data', (chunk) => process.stderr.write(chunk));
  serverProcess.once('error', (error) => console.error('Maxer server failed to start:', error));

  // Initialize and migrate the local database before the first app route loads.
  // The background worker is held back until this warm-up and the first UI load finish.
  const readinessUrl = new URL('/api/auth/status', origin).toString();
  await waitForHttpServer(readinessUrl, serverProcess, { timeoutMs: 60_000, requestTimeoutMs: 1_500, shouldStop: () => quitting });

  if (quitting) throw new Error('Maxer is shutting down.');
  if (!app.isPackaged) {
    workerProcess = spawn(nodePath, [
      '--env-file-if-exists=.env',
      resolve(APP_RUNTIME_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      resolve(APP_RUNTIME_ROOT, 'src', 'lib', 'server', 'worker.ts')
    ], {
      cwd: APP_RUNTIME_ROOT,
      env,
      stdio: 'inherit',
      windowsHide: true
    });
    workerProcess.once('error', (error) => console.error('Maxer scheduler failed to start:', error));
    workerProcess.once('exit', (code) => {
      if (code && !quitting) console.error(`Maxer scheduler exited with code ${code}.`);
    });
  }

  appOrigin = origin;
  return appOrigin;
}

function configureAutomaticUpdates() {
  if (process.platform === 'linux') return;
  const feed = process.env.MAXER_UPDATE_FEED_URL?.trim();
  if (!feed) return;
  let settings = {};
  try { settings = JSON.parse(readFileSync(join(getDataDirectory(), 'desktop-settings.json'), 'utf8')); } catch {}
  if (settings?.autoUpdatesEnabled !== true) return;
  try {
    const url = new URL(feed);
    if (url.protocol !== 'https:') throw new Error('The update feed must use HTTPS.');
    autoUpdater.setFeedURL({ url: url.toString() });
    autoUpdater.on('error', (error) => console.error('[Maxer updater]', error.message));
    autoUpdater.on('update-downloaded', () => console.info('[Maxer updater] Update downloaded and ready to install.'));
    const check = () => {
      try { Promise.resolve(autoUpdater.checkForUpdatesAndNotify()).catch((error) => console.error('[Maxer updater]', error)); }
      catch (error) { console.error('[Maxer updater]', error); }
    };
    check();
    const interval = setInterval(check, 6 * 60 * 60 * 1000);
    interval.unref();
  } catch (error) {
    console.error('[Maxer updater] Automatic updates could not be configured:', error);
  }
}

function openExternal(rawUrl) {
  if (!isAllowedExternalUrl(rawUrl)) return;
  void shell.openExternal(rawUrl);
}

function createWindow(origin = null, route = '/') {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 960,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: desktopTheme.background,
    webPreferences: {
      preload: join(APP_SHELL_ROOT, 'desktop', 'preload.cjs'),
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
    try { if (appOrigin && new URL(url).origin === appOrigin) return; } catch {}
    event.preventDefault();
    openExternal(url);
  });

  mainWindow.once('ready-to-show', () => {
    if (!desktopSmokeTest) createTray();
    mainWindow?.show();
  });
  mainWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
  mainWindow.on('closed', () => { mainWindow = undefined; });
  if (origin) void mainWindow.loadURL(new URL(route, origin).toString());
  else void mainWindow.loadFile(join(APP_SHELL_ROOT, 'desktop', 'splash.html'));
}


function openNeedsYou() {
  if (!appOrigin) return;
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow(appOrigin, '/needs-you');
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  void mainWindow.loadURL(new URL('/needs-you', appOrigin).toString());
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

function createTrayImage() {
  const fallback = () => nativeImage.createFromPath(join(APP_SHELL_ROOT, 'desktop', 'maxer-tray.png'));
  try {
    const template = readFileSync(join(APP_SHELL_ROOT, 'desktop', 'maxer-tray.png'));
    const themed = nativeImage.createFromBuffer(recolorTrayPng(template, desktopTheme.accent));
    return themed.isEmpty() ? fallback() : themed;
  } catch {
    return fallback();
  }
}

function applyDesktopTheme(theme) {
  desktopTheme = normalizeDesktopTheme(theme, desktopTheme);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setBackgroundColor(desktopTheme.background);
  if (tray) tray.setImage(createTrayImage());
}

function createTray() {
  if (tray) return;
  const icon = createTrayImage();
  if (process.platform === 'darwin') icon.setTemplateImage(false);
  tray = new Tray(icon);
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

ipcMain.on('maxer:theme', (event, theme) => {
  if (!isTrustedDesktopFrame(event)) return;
  applyDesktopTheme(theme);
});

ipcMain.on('maxer:queue-status', (event, status) => {
  if (!isTrustedDesktopFrame(event) || !status || typeof status !== 'object') return;
  const keys = ['pausedCount', 'uncertainCount', 'preparedCount', 'submittedCount'];
  if (keys.some((key) => !Number.isInteger(status[key]) || status[key] < 0 || status[key] > 10000)) return;
  const previousStatus = queueStatus;
  queueStatus = Object.fromEntries(keys.map((key) => [key, status[key]]));
  refreshTray();
  const attentionChanges = getQueueAttentionChanges(previousStatus, queueStatus, queueStatusInitialized);
  queueStatusInitialized = true;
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

ipcMain.handle('maxer:configure-database-encryption', async (event, enabled) => {
  if (!isTrustedDesktopFrame(event) || typeof enabled !== 'boolean') throw new Error('Invalid desktop encryption request.');
  if (DEV_URL) throw new Error('Database encryption changes are disabled while using an externally managed development server. Use the packaged desktop app or Maxer desktop:dev.');
  if (enabled && !databaseKey) {
    databaseKey = await loadDatabaseEncryptionKey({ force: true });
  }
  const nodePath = getDatabaseNodePath('A supported Node.js runtime is required to change database encryption.');
  await stopServerAndWorker();
  const script = join(APP_RUNTIME_ROOT, 'scripts', 'set-database-encryption.mjs');
  await runDatabaseNodeScript(nodePath, [script, enabled ? 'enable' : 'disable'], databaseKey,
    (status) => 'Database encryption change failed (' + status + '). The previous database state was retained.');
  app.relaunch();
  setTimeout(() => app.exit(0), 500).unref();
  return { restartScheduled: true };
});

let shutdownPromise;
function stopServerAndWorker() {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = stopChildProcesses([serverProcess, workerProcess]).finally(() => {
    serverProcess = undefined;
    workerProcess = undefined;
  });
  return shutdownPromise;
}

const cliFlagIndex = process.argv.indexOf('--maxer-cli');
const cliMode = cliFlagIndex >= 0;
const cliArgs = cliMode ? process.argv.slice(cliFlagIndex + 1) : [];
const databaseRequest = databaseMaintenanceRequest();
const workspaceRequest = workspaceTransferRequest();
if (databaseRequest && workspaceRequest) {
  throw new Error('Choose one database or workspace maintenance command at a time.');
}
const maintenanceRequest = databaseRequest ?? workspaceRequest;
if (maintenanceRequest && cliMode) {
  throw new Error('Database and workspace maintenance commands must run outside CLI mode.');
}
const gotLock = cliMode ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  if (maintenanceRequest) {
    process.stderr.write('Close the running Maxer window before starting a database or workspace transfer.\n');
  }
  app.quit();
} else {
  if (!cliMode) {
    app.on('second-instance', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
  }

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.maxer.desktop');
    desktopTheme = normalizeDesktopTheme({
      background: nativeTheme.shouldUseDarkColors ? '#13191E' : '#F3F6F4'
    }, desktopTheme);
    try {
      if (maintenanceRequest) {
        if (maintenanceRequest.kind === 'workspace-transfer') await runWorkspaceTransfer(maintenanceRequest);
        else await runDatabaseMaintenance(maintenanceRequest);
        app.quit();
        return;
      }
      if (cliMode) {
        const commandArgs = [];
        const valueOptions = new Set(['--url', '--data', '--file', '--field', '--file-field', '--header', '--output', '--timeout']);
        for (let index = 0; index < cliArgs.length; index++) {
          const value = cliArgs[index];
          if (valueOptions.has(value)) { index++; continue; }
          if (value.startsWith('--') || value === '-y') continue;
          commandArgs.push(value);
        }
        const desktopCliCommand = commandArgs[0];
        const action = commandArgs[1];
        const serverRequired = !['help', 'version', 'completion', 'routes', 'resources', 'install-shell', 'backup', 'config', 'status', 'server', 'database'].includes(desktopCliCommand) &&
          !(desktopCliCommand === 'api' && action === 'routes');
        let explicitUrl = null;
        for (let index = 0; index < cliArgs.length; index++) {
          if (cliArgs[index] === '--url') explicitUrl = cliArgs[index + 1] ?? null;
          else if (cliArgs[index]?.startsWith('--url=')) explicitUrl = cliArgs[index].slice(6);
        }
        if (explicitUrl && !isLocalMaxerUrl(explicitUrl)) {
          throw new Error('Maxer CLI URL overrides must use HTTP(S) on localhost, 127.0.0.1, or ::1.');
        }
        const configuredOrigin = explicitUrl ? new URL(explicitUrl).origin : getCliConfiguredUrl();
        const existingOrigin = await findExistingServer(configuredOrigin);
        const runtimeActiveOrigin = existingOrigin ?? await findExistingServer();
        const origin = existingOrigin ?? configuredOrigin ?? (serverRequired ? await startServer() :
          (DEV_URL || `http://127.0.0.1:${app.isPackaged ? 4173 : 5173}`));
        const restoreBlocked = desktopCliCommand === 'backup' && action === 'restore' && Boolean(runtimeActiveOrigin);
        const exitCode = await runMaxerCli(cliArgs, {
          appRoot: APP_RUNTIME_ROOT,
          dataDirectory: getDataDirectory(),
          electronExecutable: process.platform === 'linux' && process.env.APPIMAGE ? process.env.APPIMAGE : process.execPath,
          nodeExecutable: process.env.MAXER_NODE_PATH,
          packaged: app.isPackaged,
          fetchImpl: fetch,
          input: process.stdin,
          output: process.stdout,
          error: process.stderr,
          origin,
          safeStorage,
          restoreBlocked,
          runtimeActive: Boolean(runtimeActiveOrigin),
          version: app.getVersion(),
          configureDatabaseEncryption: async (enabled) => {
            if (runtimeActiveOrigin) throw new Error('Close the Maxer desktop app and stop its server before changing database encryption.');
            const databasePath = join(getDataDirectory(), 'maxer.sqlite');
            const sqliteHeader = Buffer.from('SQLite format 3\0', 'binary');
            const databaseHeader = existsSync(databasePath) ? readDatabaseHeader(databasePath) : null;
            const needsKey = enabled || (databaseHeader !== null && !databaseHeader.equals(sqliteHeader));
            const key = needsKey
              ? process.env.MAXER_DATABASE_KEY?.trim() || await loadDatabaseEncryptionKey({ force: true })
              : null;
            delete process.env.MAXER_DATABASE_KEY;
            const nodePath = getDatabaseNodePath('A supported Node.js runtime is required to change database encryption.');
            await stopServerAndWorker();
            const script = join(APP_RUNTIME_ROOT, 'scripts', 'set-database-encryption.mjs');
            await runDatabaseNodeScript(nodePath, [script, enabled ? 'enable' : 'disable'], key,
              (status) => 'Database encryption change failed (' + status + ').');
          },
          startServer: async () => {
            if (existingOrigin) return existingOrigin;
            if (configuredOrigin) throw new Error('Configured Maxer server is not running at ' + configuredOrigin + '.');
            return startServer();
          },
          waitForShutdown: () => new Promise((resolveShutdown) => {
            const finish = () => {
              process.removeListener('SIGINT', finish);
              process.removeListener('SIGTERM', finish);
              resolveShutdown();
            };
            process.once('SIGINT', finish);
            process.once('SIGTERM', finish);
          }),
          runMaintenance: async (command, target) => runDatabaseMaintenance({ command, target, replace: command === 'restore' })
        });
        process.exitCode = exitCode;
        app.quit();
        return;
      }
      configureAutomaticUpdates();
      const startupStartedAt = performance.now();
      createWindow();
      const origin = await startServer();
      if (quitting) return;
      appOrigin = origin;
      if (mainWindow && !mainWindow.isDestroyed()) {
        await mainWindow.loadURL(new URL('/', origin).toString());
      }
      console.info('[Maxer startup] Local services ready in ' + Math.round(performance.now() - startupStartedAt) + ' ms.');
    } catch (error) {
      if (!quitting) console.error(error);
      await stopServerAndWorker();
      if (!quitting) app.exit(1);
    }
    return undefined;
  });
}

let quitAfterShutdown = false;
app.on('before-quit', (event) => {
  if (quitAfterShutdown) return;
  event.preventDefault();
  quitting = true;
  void stopServerAndWorker().finally(() => {
    quitAfterShutdown = true;
    app.quit();
  });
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
  createWindow(appOrigin);
});
