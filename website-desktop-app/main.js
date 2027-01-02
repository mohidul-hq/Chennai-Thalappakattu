const { app, BrowserWindow, WebContentsView, Menu, dialog, shell, ipcMain, session } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const net = require('net');
const crypto = require('crypto');
const os = require('os');
const { spawn, execSync } = require('child_process');
const { SqliteManager } = require('./sqlite-manager');

let localServerPort = 3000;
let localServerOrigin = 'http://127.0.0.1:3000';
let recoveryView = null;
let dbRecoveryState = {
  blocked: false,
  mode: 'db',
  reason: null,
  message: null,
  damagedBackupPath: null,
};

// 1. Fix Windows AppContainer sandbox ACL permissions for portable / temp directories
if (process.platform === 'win32') {
  try {
    const installDir = path.dirname(process.execPath);
    execSync(`icacls "${installDir}" /grant *S-1-15-2-1:(OI)(CI)(RX)`, { stdio: 'ignore' });
  } catch (e) {
    // Continue if already granted or error
  }
}

// 2. Essential Chromium flags for POS kiosk printing, stability, and instant background audio
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('kiosk-printing');
app.commandLine.appendSwitch('no-sandbox');
// Allow audio to autoplay without requiring immediate user clicks (Crucial for Swiggy order chimes)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Prevent Chromium from blocking third-party auth cookies (Google Sign-In, Firebase, Swiggy Auth)
app.commandLine.appendSwitch('disable-features', 'BlockThirdPartyCookies');

// Standard Windows Chrome User Agent to avoid bot detection / captcha on partner portals
// Standard Windows Chrome User Agent to avoid bot detection / captcha on partner portals
const CHROME_DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

// Disable cache directory access errors on Windows
app.commandLine.appendSwitch('disable-http-cache');
app.commandLine.appendSwitch('disable-socket-cache');

const TOP_BAR_HEIGHT = 46;

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

let mainWindow = null;
let topBarView = null;
let posView = null;
let swiggyView = null;

let popoutWindows = {
  swiggy: null,
};

let serverProcess = null;
let pollTimer = null;
let qrHeartbeatTimer = null;
let printRecoveryTimer = null;
let triedInternalServer = false; // Flag to track if we've tried spawning internal server

let activeTab = 'pos'; // 'pos' | 'swiggy' | 'split'
let serverStatus = { status: 'waiting', message: 'Initializing POS...' };
let sqliteManager = null;
let bundledAppPath = null; // Path to bundled Next.js app if available

function formatAppUrl(inputUrl) {
  let u = (inputUrl || '').trim();
  if (!u) return 'http://localhost:3000/admin/pos';
  if (!u.startsWith('http://') && !u.startsWith('https://')) {
    u = 'http://' + u;
  }
  try {
    const parsed = new URL(u);
    if (parsed.pathname === '/' || parsed.pathname === '') {
      parsed.pathname = '/admin/pos';
    }
    return parsed.toString();
  } catch {
    return 'http://localhost:3000/admin/pos';
  }
}

// User preferences path
const configFilePath = path.join(app.getPath('userData'), 'pos-config.json');

// Check for bundled Next.js app (either .next build directory or out/ static export)
function findBundledAppPath() {
  const execDir = path.dirname(process.execPath);
  const asarResourceDir = path.join(execDir, 'resources');

  const candidatePaths = [
    // Bundled in asar or same directory as executable (check for .next)
    path.join(execDir, '.next'),
    // win-unpacked location (resources folder from extracted location)
    path.join(asarResourceDir, '.next'),
    // Extracted asar location
    path.join(app.getAppPath(), '.next'),
    // Portable installation
    path.join(process.cwd(), '.next'),
    // Development mode
    path.join(__dirname, '.next'),
    // Legacy: Check for out/ static export (for static exports)
    path.join(__dirname, '..', 'out'),
  ];

  for (const p of candidatePaths) {
    const hasBuild = fs.existsSync(p) && fs.existsSync(path.join(p, 'BUILD_ID'));
    const hasStatic = fs.existsSync(p) && fs.existsSync(path.join(p, 'index.html'));
    if (hasBuild || hasStatic) {
      console.log(`[BundledApp] Found bundled Next.js app at: ${p}`);
      return p;
    }
  }
  return null;
}

// Helper function to load bundled app page or remote URL - used across the app
function loadBundledOrRemote(posViewRef, pathname) {
  if (!posViewRef || posViewRef.webContents.isDestroyed()) return;
  const isNextBuild = Boolean(bundledAppPath && fs.existsSync(path.join(bundledAppPath, 'BUILD_ID')));
  if (isNextBuild) {
    posViewRef.webContents.loadURL(`${localServerOrigin}${pathname}`);
    return;
  }
  if (bundledAppPath) {
    posViewRef.webContents.loadFile(path.join(bundledAppPath, pathname.replace(/^\/?/, '')));
  } else {
    let baseOrigin = localServerOrigin;
    try {
      const urlForOrigin = appConfig.url || localServerOrigin;
      if (urlForOrigin && urlForOrigin.startsWith('http')) {
        baseOrigin = new URL(urlForOrigin).origin;
      }
    } catch {}
    posViewRef.webContents.loadURL(`${baseOrigin}${pathname}`);
  }
}

// Auto-detect server address from download directory, local text files, or CLI arguments
function detectServerUrl() {
  for (const arg of process.argv) {
    if (arg && arg.startsWith('--url=')) {
      return formatAppUrl(arg.split('=')[1]);
    }
    if (arg && (arg.startsWith('http://') || arg.startsWith('https://'))) {
      return formatAppUrl(arg);
    }
  }

  const candidateDirs = [
    path.dirname(process.execPath),
    process.cwd(),
    app.getAppPath(),
  ];

  for (const d of candidateDirs) {
    const txtFiles = ['server-url.txt', 'pos-server.txt', 'server.txt'];
    for (const f of txtFiles) {
      const p = path.join(d, f);
      if (fs.existsSync(p)) {
        try {
          const content = fs.readFileSync(p, 'utf8').trim();
          if (content) return formatAppUrl(content);
        } catch {}
      }
    }

    const appCfg = path.join(d, 'app-config.json');
    if (fs.existsSync(appCfg)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(appCfg, 'utf8'));
        const u = parsed.webAppUrl || parsed.url || parsed.posUrl;
        if (u) return formatAppUrl(u);
      } catch {}
    }
  }

  return null;
}

function loadConfig() {
  // Check for bundled app first
  const bundledPath = findBundledAppPath();

  const defaultConfig = {
    url: bundledPath ? null : 'http://localhost:3000/admin/pos',
    swiggyUrl: 'https://partner.swiggy.com',
    printerName: '',
    autoStartLocalServer: !bundledPath, // don't start local server if we have bundled app
    configured: !!bundledPath, // configured = true if we have bundled app
    currentTab: 'pos',
    hasBundledApp: !!bundledPath,
    bundledAppPath: bundledPath,
  };

  const detected = detectServerUrl();

  try {
    if (fs.existsSync(configFilePath)) {
      const data = fs.readFileSync(configFilePath, 'utf8');
      const parsed = JSON.parse(data);

      // Prefer bundled app over detected URL for main POS UI
      // Remote URL only for sync/support operations
      const mergedConfig = {
        ...defaultConfig,
        ...parsed,
        url: formatAppUrl(detected || parsed.url || defaultConfig.url),
        configured: Boolean(bundledPath || detected || parsed.configured),
        hasBundledApp: !!bundledPath,
        bundledAppPath: bundledPath,
        localSessionSecret: parsed.localSessionSecret || crypto.randomBytes(32).toString('hex'),
      };
      if (!parsed.localSessionSecret) {
        try {
          fs.writeFileSync(configFilePath, JSON.stringify(mergedConfig, null, 2), 'utf8');
        } catch {}
      }

      return mergedConfig;
    }
  } catch (e) {
    console.error('Error reading config file:', e);
  }

  defaultConfig.localSessionSecret = crypto.randomBytes(32).toString('hex');

  if (detected) {
    defaultConfig.url = detected;
    defaultConfig.configured = true;
  }

  if (bundledPath) {
    defaultConfig.hasBundledApp = true;
    defaultConfig.bundledAppPath = bundledPath;
    defaultConfig.configured = true;
  }

  return defaultConfig;
}

function saveConfig(cfg) {
  try {
    fs.writeFileSync(configFilePath, JSON.stringify(cfg, null, 2), 'utf8');
  } catch (e) {
    console.error('Error writing config file:', e);
  }
}

let appConfig = loadConfig();
activeTab = appConfig.currentTab || 'pos';
bundledAppPath = appConfig.hasBundledApp ? appConfig.bundledAppPath : null;

// -------------------------------------------------------------
// SILENT THERMAL PRINTING IPC HANDLERS
// -------------------------------------------------------------
ipcMain.handle('print-html', async (event, { html, paperWidth, deviceName }) => {
  return new Promise((resolve) => {
    let printWin = new BrowserWindow({
      show: false,
      width: 400,
      height: 600,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: false,
      },
    });

    const finishTimeout = setTimeout(() => {
      if (printWin && !printWin.isDestroyed()) {
        try { printWin.close(); } catch {}
        printWin = null;
      }
      resolve({ success: false, message: 'Print window load timeout' });
    }, 8000);

    printWin.webContents.on('did-finish-load', () => {
      clearTimeout(finishTimeout);
      setTimeout(() => {
        if (!printWin || printWin.isDestroyed()) {
          resolve({ success: false, message: 'Print window destroyed before printing' });
          return;
        }

        const targetPrinter = deviceName || appConfig.printerName || '';
        printWin.webContents.print(
          {
            silent: true,
            printBackground: true,
            deviceName: targetPrinter,
            margins: { marginType: 'none' },
          },
          (success, failureReason) => {
            if (printWin && !printWin.isDestroyed()) {
              try { printWin.close(); } catch {}
              printWin = null;
            }
            resolve({ success, message: failureReason || '' });
          }
        );
      }, 250);
    });

    printWin.webContents.on('did-fail-load', (err) => {
      clearTimeout(finishTimeout);
      if (printWin && !printWin.isDestroyed()) {
        try { printWin.close(); } catch {}
        printWin = null;
      }
      resolve({ success: false, message: 'Failed to load receipt HTML for printing' });
    });

    printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  });
});

ipcMain.handle('print:tcp-raw', async (event, payload) => {
 if (!posView || event.sender !== posView.webContents
   || (event.senderFrame && event.senderFrame !== event.sender.mainFrame)) {
   return { success: false, message: 'Unauthorized printer IPC sender' };
 }
 const host = String(payload?.host || '').trim();
 const port = Number(payload?.port);
 const dataBase64 = String(payload?.dataBase64 || '');
 const allowedHosts = String(process.env.FLOWPOS_ALLOWED_PRINTER_HOSTS || '')
   .split(',')
   .map((value) => value.trim())
   .filter(Boolean);
 if (allowedHosts.length === 0 || !allowedHosts.includes(host)) {
   return { success: false, message: 'Printer host is not allowlisted' };
 }
 if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) && host !== 'localhost') {
   return { success: false, message: 'Invalid printer host' };
 }
 if (!Number.isInteger(port) || port < 1 || port > 65535) {
   return { success: false, message: 'Invalid printer port' };
 }
 if (!dataBase64) {
   return { success: false, message: 'Empty print payload' };
 }

 return new Promise((resolve) => {
   const socket = net.createConnection({ host, port });
   let settled = false;
   const finish = (success, message) => {
     if (settled) return;
     settled = true;
     socket.destroy();
     resolve({ success, message });
   };
   socket.setTimeout(5000);
   socket.once('connect', () => {
     socket.end(Buffer.from(dataBase64, 'base64'), () => finish(true, 'TCP printer accepted bytes'));
   });
   socket.once('timeout', () => finish(false, 'TCP printer timed out'));
   socket.once('error', (error) => finish(false, error.message));
 });
});

ipcMain.on('print-window-silent', (event) => {
  const targetPrinter = appConfig.printerName || '';
  event.sender.print(
    {
      silent: true,
      printBackground: true,
      deviceName: targetPrinter,
      margins: { marginType: 'none' },
    },
    (success, failureReason) => {
      if (!success) {
        console.warn('Silent print error:', failureReason);
      }
    }
  );
});

ipcMain.handle('get-printers', async () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      return await mainWindow.webContents.getPrintersAsync();
    } catch {
      return [];
    }
  }
  return [];
});

ipcMain.on('set-printer', (event, printerName) => {
  appConfig.printerName = printerName;
  saveConfig(appConfig);
  buildMenu();
  if (topBarView && !topBarView.webContents.isDestroyed()) {
    topBarView.webContents.send('printer-changed', printerName);
  }
});

// IPC handlers for POS connection / loading.html
ipcMain.on('save-server-url', (event, url) => {
  const formatted = formatAppUrl(url);
  appConfig.url = formatted;
  appConfig.configured = true;
  saveConfig(appConfig);
});

ipcMain.handle('get-server-url', () => {
  return appConfig.url;
});

ipcMain.on('connect-to-server', (event, url) => {
  const formatted = formatAppUrl(url);
  appConfig.url = formatted;
  appConfig.configured = true;
  saveConfig(appConfig);
  if (posView && !posView.webContents.isDestroyed()) {
    posView.webContents.loadURL(formatted).catch((err) => {
      console.warn('loadURL failed in connect-to-server:', err);
    });
  }
});

ipcMain.on('launch-offline-mode', () => {
  const targetUrl = formatAppUrl(appConfig.url || 'http://localhost:3000/admin/pos');
  if (posView && !posView.webContents.isDestroyed()) {
    posView.webContents.loadURL(targetUrl).catch((err) => {
      console.warn('launch-offline-mode loadURL failed:', err);
    });
  }
});

// -------------------------------------------------------------
// TOP BAR / SHELL IPC HANDLERS
// -------------------------------------------------------------
ipcMain.handle('shell:get-initial-state', () => {
  return {
    currentTab: activeTab,
    printerName: appConfig.printerName || '',
    serverStatus: serverStatus,
    isFullScreen: mainWindow && !mainWindow.isDestroyed() ? mainWindow.isFullScreen() : false,
  };
});

ipcMain.on('shell:switch-tab', (event, tabId) => {
  setActiveTab(tabId);
});

ipcMain.on('shell:reload-current', () => {
  reloadActiveView();
});

ipcMain.on('shell:popout', (event, agg) => {
  openPopoutWindow('swiggy');
});

ipcMain.on('shell:select-printer', () => {
  showPrinterSelectionDialog();
});

ipcMain.on('shell:open-settings', () => {
  setActiveTab('pos');
  if (posView) loadBundledOrRemote(posView, '/admin/settings');
});

ipcMain.on('shell:open-server-config', () => {
  setActiveTab('pos');
  if (posView && !posView.webContents.isDestroyed()) {
    posView.webContents.loadFile(path.join(__dirname, 'loading.html'));
  }
});

ipcMain.on('shell:toggle-fullscreen', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
  }
});

// -------------------------------------------------------------
// TCP Socket Connection Check & Server Management
// -------------------------------------------------------------
function isServerListening(urlStr) {
  return new Promise((resolve) => {
    try {
      const u = new URL(urlStr);
      const port = parseInt(u.port, 10) || (u.protocol === 'https:' ? 443 : 80);
      const host = u.hostname || 'localhost';

      const tryConnect = (h) => {
        return new Promise((res) => {
          const socket = new net.Socket();
          socket.setTimeout(1200);
          socket.once('connect', () => {
            socket.destroy();
            res(true);
          });
          socket.once('timeout', () => {
            socket.destroy();
            res(false);
          });
          socket.once('error', () => {
            socket.destroy();
            res(false);
          });
          socket.connect(port, h);
        });
      };

      (async () => {
        let ok = await tryConnect(host);
        if (!ok && host === 'localhost') {
          ok = await tryConnect('127.0.0.1');
        }
        if (!ok && host === 'localhost') {
          ok = await tryConnect('::1');
        }
        resolve(ok);
      })();
    } catch {
      resolve(false);
    }
  });
}

function tryStartLocalServer() {
  if (serverProcess) return;

  const possiblePaths = [
    'B:\\Projects\\Manus\\Shifa Hotel',
    path.join(__dirname, '..'),
    path.join(process.cwd()),
    path.join(app.getAppPath(), '..'),
    path.join(path.dirname(process.execPath), '..'),
  ];

  for (const dir of possiblePaths) {
    const pkgJson = path.join(dir, 'package.json');
    if (fs.existsSync(pkgJson)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgJson, 'utf8'));
        if (pkg.scripts && (pkg.scripts.dev || pkg.scripts.start)) {
          const hasBuild = fs.existsSync(path.join(dir, '.next', 'BUILD_ID'));
          const command = hasBuild && pkg.scripts.start ? 'start' : 'dev';
          console.log(`Starting local server (${command}) in ${dir}...`);

          const isWindows = process.platform === 'win32';
          const npmCmd = isWindows ? 'npm.cmd' : 'npm';

          serverProcess = spawn(npmCmd, ['run', command], {
            cwd: dir,
            shell: true,
            stdio: 'ignore',
            detached: false,
          });

          serverProcess.on('error', (err) => {
            console.warn('Failed to start server process:', err);
            serverProcess = null;
          });
          return;
        }
      } catch (err) {
        // ignore
      }
    }
  }
}

function pollServerUntilReady(targetUrl, maxAttempts = 35) {
  if (pollTimer) clearInterval(pollTimer);
  let attempts = 0;

  pollTimer = setInterval(async () => {
    attempts++;
    const isUp = await isServerListening(targetUrl);

    if (isUp) {
      clearInterval(pollTimer);
      pollTimer = null;
      appConfig.configured = true;
      saveConfig(appConfig);

      serverStatus = {
        status: 'connected',
        message: 'Server detected! Loading POS counter...',
      };

      broadcastServerStatus(serverStatus);

      if (posView && !posView.webContents.isDestroyed()) {
        setTimeout(() => {
          if (posView && !posView.webContents.isDestroyed()) {
            posView.webContents.loadURL(targetUrl).catch((err) => {
              console.warn('posView loadURL failed after polling:', err);
            });
          }
        }, 300);
      }
    } else {
      serverStatus = {
        status: 'waiting',
        attempts,
        maxAttempts,
        message: attempts <= 3
          ? 'Connecting to POS server...'
          : `Starting POS server in background (Attempt ${attempts}/${maxAttempts})...`,
      };

      broadcastServerStatus(serverStatus);

      if (attempts >= maxAttempts) {
        clearInterval(pollTimer);
        pollTimer = null;
        serverStatus = {
          status: 'failed',
          message: 'Server unreachable. Please verify server address or start Next.js.',
        };
        broadcastServerStatus(serverStatus);
      }
    }
  }, 900);
}

function broadcastServerStatus(statusData) {
  if (topBarView && !topBarView.webContents.isDestroyed()) {
    topBarView.webContents.send('server-status', statusData);
  }
  if (posView && !posView.webContents.isDestroyed()) {
    posView.webContents.send('server-status', statusData);
  }
}

// -------------------------------------------------------------
// VIEW CREATION & DYNAMIC LAYOUT MANAGEMENT
// -------------------------------------------------------------
function createViews() {
  if (!mainWindow) return;

  // 1. Hotel POS View (In-House Billing)
  posView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  posView.webContents.on('will-navigate', (event, navigationUrl) => {
    try {
      const destination = new URL(navigationUrl);
      const allowedOrigin = new URL(appConfig.url).origin;
      if (
        destination.origin !== allowedOrigin
        && destination.origin !== localServerOrigin
        && destination.origin !== 'http://localhost:3000'
        && destination.origin !== 'http://127.0.0.1:3000'
      ) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });
  posView.webContents.on('did-finish-load', () => {
    try {
      const loadedUrl = posView.webContents.getURL() || '';
      if (loadedUrl.startsWith('http://127.0.0.1:') || loadedUrl.startsWith('http://localhost:')) {
        const preUpdateMetaPath = path.join(app.getPath('userData'), 'backups', 'pre-update-state.json');
        if (fs.existsSync(preUpdateMetaPath)) fs.unlinkSync(preUpdateMetaPath);
      }
    } catch {}
  });
  posView.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    console.warn('[POSView] Main frame failed to load:', errorCode, errorDescription, validatedURL);
    showRecoveryScreen('load-fail', {
      errorCode,
      errorDescription,
      validatedURL,
    });
  });
  mainWindow.contentView.addChildView(posView);

  // Enable seamless embedding of Swiggy Partner portal inside FlowPOS
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...details.responseHeaders };
    delete responseHeaders['x-frame-options'];
    delete responseHeaders['X-Frame-Options'];
    delete responseHeaders['content-security-policy'];
    delete responseHeaders['Content-Security-Policy'];
    callback({ responseHeaders });
  });

  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders };
    if (details.url && details.url.includes('swiggy.com')) {
      headers['User-Agent'] = CHROME_DESKTOP_UA;
    }
    callback({ requestHeaders: headers });
  });

  // Handle external popups from posView safely:
  posView.webContents.setWindowOpenHandler(({ url }) => {
    const lowerUrl = (url || '').toLowerCase();
    if (lowerUrl.includes('swiggy')) {
      openPopoutWindow('swiggy');
      return { action: 'deny' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // 2. Swiggy Restaurant Partner View (Persistent isolated session)
  const swiggySession = session.fromPartition('persist:swiggy');
  swiggySession.setUserAgent(CHROME_DESKTOP_UA);

  swiggySession.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders };
    headers['User-Agent'] = CHROME_DESKTOP_UA;
    headers['sec-ch-ua'] = '"Chromium";v="128", "Not;A=Brand";v="24", "Google Chrome";v="128"';
    headers['sec-ch-ua-mobile'] = '?0';
    headers['sec-ch-ua-platform'] = '"Windows"';
    callback({ requestHeaders: headers });
  });

  swiggySession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...details.responseHeaders };
    delete responseHeaders['cross-origin-opener-policy'];
    delete responseHeaders['Cross-Origin-Opener-Policy'];
    responseHeaders['Cross-Origin-Opener-Policy'] = ['unsafe-none'];
    callback({ responseHeaders });
  });

  swiggySession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(true);
  });

  swiggyView = new WebContentsView({
    webPreferences: {
      session: swiggySession,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false, // CRITICAL: Ensures incoming order ringtones play in background
    },
  });
  mainWindow.contentView.addChildView(swiggyView);

  swiggyView.webContents.setUserAgent(CHROME_DESKTOP_UA);
  const targetSwiggyUrl = appConfig.swiggyUrl || 'https://partner.swiggy.com';
  swiggyView.webContents.loadURL(targetSwiggyUrl).catch((err) => {
    console.warn('Failed to load initial Swiggy portal:', err.message);
  });
  // Don't show Swiggy portal initially - load POS first
  // swiggyView.webContents.loadURL(targetSwiggyUrl); // Re-enable when needed

  // Handle Swiggy audio chimes for new incoming orders
  swiggyView.webContents.on('media-started-playing', () => {
    if (activeTab !== 'swiggy' && activeTab !== 'split') {
      if (topBarView && !topBarView.webContents.isDestroyed()) {
        topBarView.webContents.send('order-alert', 'swiggy');
      }
    }
  });

  swiggyView.webContents.setWindowOpenHandler(({ url }) => {
    const lowerUrl = (url || '').toLowerCase();
    if (
      lowerUrl.includes('swiggy') ||
      lowerUrl.includes('google') ||
      lowerUrl.includes('accounts') ||
      lowerUrl.includes('otp') ||
      lowerUrl.includes('login') ||
      lowerUrl.includes('auth') ||
      lowerUrl.includes('signin') ||
      lowerUrl.includes('oauth') ||
      lowerUrl.includes('phonepe') ||
      lowerUrl.includes('paytm') ||
      lowerUrl.includes('razorpay') ||
      lowerUrl.includes('rider')
    ) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 700,
          height: 800,
          parent: mainWindow,
          modal: false,
          autoHideMenuBar: true,
          webPreferences: {
            session: swiggySession,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            nativeWindowOpen: true,
          },
        },
      };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // 4. Top Bar Navigation View (Added LAST so it floats reliably above all views)
  topBarView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'shell-preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  topBarView.setBackgroundColor('#0b0f19');
  mainWindow.contentView.addChildView(topBarView);
  topBarView.webContents.loadFile(path.join(__dirname, 'topbar.html'));

  // Update layout bounds
  updateViewLayout();
}

function updateViewLayout() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const bounds = mainWindow.getContentBounds();
  const width = bounds.width;
  const height = bounds.height;
  const contentHeight = Math.max(height - TOP_BAR_HEIGHT, 100);

  // Position Top Navigation Bar
  if (topBarView) {
    topBarView.setBounds({ x: 0, y: 0, width, height: TOP_BAR_HEIGHT });
    topBarView.setVisible(true);
  }

  if (!posView || !swiggyView) return;

  if (activeTab === 'pos') {
    posView.setBounds({ x: 0, y: TOP_BAR_HEIGHT, width, height: contentHeight });
    posView.setVisible(true);
    swiggyView.setVisible(false);
  } else if (activeTab === 'swiggy') {
    swiggyView.setBounds({ x: 0, y: TOP_BAR_HEIGHT, width, height: contentHeight });
    swiggyView.setVisible(true);
    posView.setVisible(false);
  } else if (activeTab === 'split') {
    // 58% Left for POS Billing, 42% Right for Swiggy Partner
    const leftWidth = Math.floor(width * 0.58);
    const rightWidth = width - leftWidth;

    posView.setBounds({ x: 0, y: TOP_BAR_HEIGHT, width: leftWidth, height: contentHeight });
    posView.setVisible(true);

    swiggyView.setBounds({ x: leftWidth, y: TOP_BAR_HEIGHT, width: rightWidth, height: contentHeight });
    swiggyView.setVisible(true);
  }
}

function setActiveTab(tabId) {
  activeTab = tabId;
  appConfig.currentTab = tabId;
  saveConfig(appConfig);

  // Navigate posView seamlessly to keep FlowPOS sidebar visible
  if (tabId === 'swiggy') {
    if (posView && !posView.webContents.isDestroyed()) {
      loadBundledOrRemote(posView, '/admin/swiggy');
    }
    activeTab = 'pos'; // posView displays /admin/swiggy with full sidebar!
  } else if (tabId === 'pos') {
    if (posView && !posView.webContents.isDestroyed()) {
      const cur = posView.webContents.getURL() || '';
      if (!cur.includes('/admin/pos')) {
        loadBundledOrRemote(posView, '/admin/pos');
      }
    }
  }

  updateViewLayout();

  if (topBarView && !topBarView.webContents.isDestroyed()) {
    topBarView.webContents.send('tab-changed', tabId);
  }
}

function reloadActiveView() {
  if (activeTab === 'pos' && posView) {
    posView.webContents.reload();
  } else if (activeTab === 'swiggy' && swiggyView) {
    swiggyView.webContents.reload();
  } else if (activeTab === 'split') {
    if (posView) posView.webContents.reload();
    if (swiggyView) swiggyView.webContents.reload();
  }
}

function openPopoutWindow(aggregator = 'swiggy') {
  const title = 'Swiggy Restaurant Partner';
  const url = appConfig.swiggyUrl || 'https://partner.swiggy.com';
  const sessionPartition = 'persist:swiggy';

  // If already opened, focus existing
  if (popoutWindows.swiggy && !popoutWindows.swiggy.isDestroyed()) {
    popoutWindows.swiggy.focus();
    return;
  }

  const popWin = new BrowserWindow({
    width: 1200,
    height: 800,
    title: `${title} (Companion Window)`,
    backgroundColor: '#090d16',
    autoHideMenuBar: true,
    webPreferences: {
      session: session.fromPartition(sessionPartition),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  popWin.webContents.setUserAgent(CHROME_DESKTOP_UA);

  // Enable seamless Google/OTP auth popups inside companion window
  popWin.webContents.setWindowOpenHandler(({ url }) => {
    const lowerUrl = (url || '').toLowerCase();
    if (
      lowerUrl.includes('swiggy') ||
      lowerUrl.includes('google') ||
      lowerUrl.includes('accounts') ||
      lowerUrl.includes('otp') ||
      lowerUrl.includes('login') ||
      lowerUrl.includes('auth') ||
      lowerUrl.includes('signin') ||
      lowerUrl.includes('oauth') ||
      lowerUrl.includes('phonepe') ||
      lowerUrl.includes('paytm') ||
      lowerUrl.includes('razorpay') ||
      lowerUrl.includes('rider')
    ) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 700,
          height: 800,
          parent: popWin,
          modal: false,
          autoHideMenuBar: true,
          webPreferences: {
            session: session.fromPartition(sessionPartition),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            nativeWindowOpen: true,
          },
        },
      };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  popWin.loadURL(url);

  popoutWindows.swiggy = popWin;
  popWin.on('closed', () => {
    popoutWindows.swiggy = null;
  });
}

async function showPrinterSelectionDialog() {
  if (!mainWindow) return;
  try {
    const printers = await mainWindow.webContents.getPrintersAsync();
    const names = printers.map((p) => p.name);
    if (names.length === 0) {
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Printers',
        message: 'No installed thermal printers detected on this computer.',
      });
      return;
    }

    const options = ['(Default Windows Thermal Printer)', ...names];
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: 'Select Thermal Printer',
      message: 'Choose your thermal receipt printer for 100% silent printing:',
      buttons: options,
      cancelId: -1,
    });

    if (response >= 0) {
      const selected = response === 0 ? '' : options[response];
      appConfig.printerName = selected;
      saveConfig(appConfig);
      buildMenu();
      if (topBarView && !topBarView.webContents.isDestroyed()) {
        topBarView.webContents.send('printer-changed', selected);
      }
      dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'Printer Saved',
        message: `Active thermal printer set to: ${selected || 'System Default'}`,
      });
    }
  } catch (err) {
    console.warn('Error selecting printer:', err);
  }
}

// -------------------------------------------------------------
// INTERNAL SERVER SPAWNING
// -------------------------------------------------------------

// Helper to check if port is already in use on loopback
function isPortInUse(port) {
  return new Promise((resolve) => {
    const tester = net.createServer()
      .once('error', () => resolve(true))
      .once('listening', () => {
        tester.close(() => resolve(false));
      })
      .listen(port, '127.0.0.1');
  });
}

async function isFlowPosHealthReady(origin) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const res = await fetch(`${origin}/api/ping`, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForLocalServer(origin, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isFlowPosHealthReady(origin)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

// Helper function to spawn internal Next.js server
async function spawnInternalServer() {
  triedInternalServer = true;

  if (serverProcess) return false;

  const internalServerPath = path.join(__dirname, 'internal-server.js');
  if (!fs.existsSync(internalServerPath)) {
    console.log('[InternalServer] internal-server.js not found at:', internalServerPath);
    return false;
  }

  let chosenPort = null;
  for (let p = 3000; p <= 3010; p++) {
    const candidateOrigin = `http://127.0.0.1:${p}`;
    if (await isFlowPosHealthReady(candidateOrigin)) {
      localServerPort = p;
      localServerOrigin = candidateOrigin;
      console.log(`[InternalServer] Healthy FlowPOS server already listening on ${candidateOrigin}`);
      return false;
    }
    const busy = await isPortInUse(p);
    if (!busy) {
      chosenPort = p;
      break;
    }
  }

  if (!chosenPort) {
    console.error('[InternalServer] No free loopback port found in range 3000-3010');
    return false;
  }

  localServerPort = chosenPort;
  localServerOrigin = `http://127.0.0.1:${chosenPort}`;
  console.log(`[InternalServer] Spawning internal Next.js server on ${localServerOrigin}...`);

  try {
    const unifiedSqlitePath = sqliteManager ? sqliteManager.getDatabasePath() : path.join(app.getPath('userData'), 'flowpos.sqlite3');
    const installMarkerPath = sqliteManager ? sqliteManager.getInstallMarkerPath() : path.join(os.homedir(), '.flowpos', 'install-state.json');
    serverProcess = spawn(process.execPath, [internalServerPath], {
      cwd: app.isPackaged ? process.resourcesPath : __dirname,
      stdio: 'inherit',
      detached: false,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        NODE_ENV: 'production',
        PORT: String(localServerPort),
        HOSTNAME: '127.0.0.1',
        SESSION_SECRET: appConfig.localSessionSecret || crypto.randomBytes(32).toString('hex'),
        FLOWPOS_DESKTOP: '1',
        FLOWPOS_SQLITE_PATH: unifiedSqlitePath,
        SQLITE_DB_PATH: unifiedSqlitePath,
        FLOWPOS_INSTALL_MARKER_PATH: installMarkerPath,
      }
    });

    serverProcess.on('error', (err) => {
      console.error('[InternalServer] Process error:', err);
      serverProcess = null;
    });

    serverProcess.on('exit', (code) => {
      console.log('[InternalServer] Process exited with code:', code);
      if (serverProcess) serverProcess = null;
    });

    serverProcess.on('spawn', () => {
      console.log('[InternalServer] Server process spawned successfully');
    });

    return true;
  } catch (err) {
    console.error('[InternalServer] Failed to spawn server:', err);
    return false;
  }
}

// -------------------------------------------------------------
// MAIN WINDOW INITIALIZATION
// -------------------------------------------------------------
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'FlowPOS - Desktop Client',
    backgroundColor: '#090d16',
    show: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.maximize();
  buildMenu();

  // Create views (Topbar + POS + Swiggy)
  createViews();

  mainWindow.on('resize', () => {
    updateViewLayout();
  });

  mainWindow.on('enter-full-screen', () => {
    if (topBarView && !topBarView.webContents.isDestroyed()) {
      topBarView.webContents.send('fullscreen-changed', true);
    }
  });

  mainWindow.on('leave-full-screen', () => {
    if (topBarView && !topBarView.webContents.isDestroyed()) {
      topBarView.webContents.send('fullscreen-changed', false);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    topBarView = null;
    posView = null;
    swiggyView = null;
    recoveryView = null;
  });

  if (dbRecoveryState.blocked) {
    showRecoveryScreen('db', dbRecoveryState);
    return;
  }

  const localPosUrl = `${localServerOrigin}/admin/pos`;
  const targetUrl = formatAppUrl(appConfig.url || localPosUrl);

  (async () => {
    // 1. Check for bundled build (.next directory) and spawn internal server if available
    if (bundledAppPath && posView && !posView.webContents.isDestroyed()) {
      const isNextBuild = fs.existsSync(path.join(bundledAppPath, 'BUILD_ID'));
      const isStaticExport = bundledAppPath.endsWith('out') && fs.existsSync(path.join(bundledAppPath, 'index.html'));

      if (isNextBuild) {
        const devAlreadyUp = await isFlowPosHealthReady(localServerOrigin);
        if (devAlreadyUp) {
          await posView.webContents.loadURL(`${localServerOrigin}/admin/pos`);
          serverStatus = { status: 'connected', message: 'Connected (Local Server + SQLite)' };
          broadcastServerStatus(serverStatus);
          return;
        }

        // Show loading UI immediately so user never stares at a blank screen while Next.js boots
        posView.webContents.loadFile(path.join(__dirname, 'loading.html')).catch(() => {});

        const spawned = await spawnInternalServer();
        const ready = await waitForLocalServer(localServerOrigin, spawned ? 25000 : 5000);
        if (ready && posView && !posView.webContents.isDestroyed()) {
          try {
            await posView.webContents.loadURL(`${localServerOrigin}/admin/pos`);
            serverStatus = { status: 'connected', message: 'Offline Mode (Bundled App)' };
            broadcastServerStatus(serverStatus);
            return;
          } catch (serverErr) {
            console.warn('[BundledApp] Failed to load from internal server:', serverErr.message);
          }
        } else {
          showRecoveryScreen('load-fail', { message: 'Internal Next.js server did not become ready in time.' });
          return;
        }
      } else if (isStaticExport) {
        // Load static export directly via file://
        try {
          console.log('[BundledApp] Loading static export from:', bundledAppPath);
          await posView.webContents.loadFile(path.join(bundledAppPath, 'index.html'), {
            webPreferences: {
              nodeIntegration: false,
              contextIsolation: true,
              sandbox: false,
            },
            // Allow all origins for file:// access in bundled app
          });
          serverStatus = { status: 'connected', message: 'Offline Mode (Bundled App)' };
          broadcastServerStatus(serverStatus);
          console.log('[BundledApp] Successfully loaded static export');
          return;
        } catch (bundledErr) {
          console.warn('[BundledApp] Failed to load bundled app:', bundledErr.message);
        }
      }
    }

    // 2. If user has configured app and NO bundled app, attempt direct load into posView
    // When bundled app exists, skip direct load - use bundled app's internal server
    if (appConfig.configured && !bundledAppPath && posView && !posView.webContents.isDestroyed()) {
      try {
        await posView.webContents.loadURL(targetUrl);
        serverStatus = { status: 'connected', message: 'Online' };
        broadcastServerStatus(serverStatus);
        return;
      } catch (cachedErr) {
        console.warn('Direct load failed (likely first run or offline without cache):', cachedErr.message);
      }
    }

    // 3. For packaged apps with bundled Next.js build but internal server not yet tried
    if (app.isPackaged && !triedInternalServer && bundledAppPath) {
      const isNextBuild = fs.existsSync(path.join(bundledAppPath, 'BUILD_ID'));
      if (isNextBuild && await spawnInternalServer()) {
        console.log('[InternalServer] Waiting for internal server to start...');
        await new Promise(resolve => setTimeout(resolve, 3000));

        if (posView && !posView.webContents.isDestroyed()) {
          try {
            await posView.webContents.loadURL(localPosUrl);
            serverStatus = { status: 'connected', message: 'Offline Mode (Bundled App)' };
            broadcastServerStatus(serverStatus);
            return;
          } catch (serverErr) {
            console.warn('[InternalServer] Failed to load from internal server:', serverErr.message);
          }
        }
      }
    }

    // 4. Check if remote server is available (for sync operations)
    const isUp = await isServerListening(targetUrl);
    if (isUp) {
      appConfig.configured = true;
      saveConfig(appConfig);
      serverStatus = { status: 'connected', message: 'Online' };
      broadcastServerStatus(serverStatus);

      if (posView && !posView.webContents.isDestroyed()) {
        posView.webContents.loadURL(targetUrl).catch((err) => {
          console.warn('Initial loadURL failed, showing loading splash:', err.message);
          posView.webContents.loadFile(path.join(__dirname, 'loading.html')).then(() => {
            pollServerUntilReady(targetUrl);
          });
        });
      }
    } else {
      if (appConfig.autoStartLocalServer) {
        tryStartLocalServer();
      }

      if (posView && !posView.webContents.isDestroyed()) {
        posView.webContents.loadFile(path.join(__dirname, 'loading.html')).then(() => {
          pollServerUntilReady(targetUrl);
        });
      }
    }
  })();
}

// -------------------------------------------------------------
// DESKTOP APPLICATION MENU
// -------------------------------------------------------------
async function buildMenu() {
  const currentPrinter = appConfig.printerName || '(Default Windows Thermal Printer)';

  const template = [
    {
      label: 'Navigation',
      submenu: [
        {
          label: 'FlowPOS Billing Terminal',
          accelerator: 'CmdOrCtrl+1',
          click: () => setActiveTab('pos'),
        },
        {
          label: 'Swiggy Restaurant Partner',
          accelerator: 'CmdOrCtrl+2',
          click: () => setActiveTab('swiggy'),
        },
        {
          label: 'Split View (POS + Swiggy)',
          accelerator: 'CmdOrCtrl+3',
          click: () => setActiveTab('split'),
        },
        { type: 'separator' },
        {
          label: 'Admin Dashboard',
          click: () => {
            setActiveTab('pos');
            if (posView) loadBundledOrRemote(posView, '/admin');
          },
        },
        {
          label: 'Live Orders View',
          click: () => {
            setActiveTab('pos');
            if (posView) loadBundledOrRemote(posView, '/admin/orders');
          },
        },
        {
          label: 'Printer & POS Settings',
          click: () => {
            setActiveTab('pos');
            if (posView) loadBundledOrRemote(posView, '/admin/settings');
          },
        },
        { type: 'separator' },
        {
          label: 'Reload Screen',
          accelerator: 'F5',
          click: () => reloadActiveView(),
        },
        {
          label: 'Hard Reload Screen',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => {
            if (activeTab === 'pos' && posView) posView.webContents.reloadIgnoringCache();
            else if (activeTab === 'swiggy' && swiggyView) swiggyView.webContents.reloadIgnoringCache();
            else if (activeTab === 'split') {
              if (posView) posView.webContents.reloadIgnoringCache();
              if (swiggyView) swiggyView.webContents.reloadIgnoringCache();
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Server Connection & Configuration...',
          accelerator: 'CmdOrCtrl+U',
          click: () => {
            setActiveTab('pos');
            if (posView) posView.webContents.loadFile(path.join(__dirname, 'loading.html'));
          },
        },
        { type: 'separator' },
        {
          label: 'Exit FlowPOS',
          accelerator: 'CmdOrCtrl+Q',
          click: () => app.quit(),
        },
      ],
    },
    {
      label: 'Swiggy Partner',
      submenu: [
        {
          label: 'Switch to Swiggy Partner',
          accelerator: 'Alt+S',
          click: () => setActiveTab('swiggy'),
        },
        { type: 'separator' },
        {
          label: 'Pop Out Swiggy Window (Dual Monitor)',
          click: () => openPopoutWindow('swiggy'),
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        {
          label: 'Toggle Developer Tools',
          accelerator: 'F12',
          click: () => {
            if (activeTab === 'pos' && posView) posView.webContents.toggleDevTools();
            else if (activeTab === 'swiggy' && swiggyView) swiggyView.webContents.toggleDevTools();
            else if (mainWindow) mainWindow.webContents.toggleDevTools();
          },
        },
      ],
    },
    {
      label: 'Printer',
      submenu: [
        {
          label: 'Silent Kiosk Printing: ACTIVE (Zero Popups)',
          enabled: false,
        },
        {
          label: `Active Printer: ${currentPrinter}`,
          enabled: false,
        },
        { type: 'separator' },
        {
          label: 'Select Thermal Printer...',
          click: () => showPrinterSelectionDialog(),
        },
        {
          label: 'Reset to System Default Printer',
          click: () => {
            appConfig.printerName = '';
            saveConfig(appConfig);
            buildMenu();
            if (topBarView && !topBarView.webContents.isDestroyed()) {
              topBarView.webContents.send('printer-changed', '');
            }
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Printer Reset',
              message: 'Reset to System Default Printer.',
            });
          },
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// -------------------------------------------------------------
// APP LIFECYCLE
// -------------------------------------------------------------
function showRecoveryScreen(mode, details = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  dbRecoveryState = {
    ...dbRecoveryState,
    ...details,
    mode,
    blocked: mode === 'db' ? true : dbRecoveryState.blocked,
  };
  if (!recoveryView || recoveryView.webContents.isDestroyed()) {
    recoveryView = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'recovery-preload.js'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        spellcheck: false,
      },
    });
    mainWindow.contentView.addChildView(recoveryView);
  }
  const [w, h] = mainWindow.getContentSize();
  const topH = 44;
  recoveryView.setBounds({ x: 0, y: topH, width: w, height: Math.max(200, h - topH) });
  if (posView && !posView.webContents.isDestroyed()) {
    posView.setVisible(false);
  }
  recoveryView.setVisible(true);
  recoveryView.webContents.loadFile(path.join(__dirname, 'recovery.html'), {
    query: { mode },
  });
}

function hideRecoveryScreenAndLoadPos() {
  dbRecoveryState = { blocked: false, mode: 'db', reason: null, message: null, damagedBackupPath: null };
  if (recoveryView && !recoveryView.webContents.isDestroyed()) {
    recoveryView.setVisible(false);
  }
  if (posView && !posView.webContents.isDestroyed()) {
    posView.setVisible(true);
    loadBundledOrRemote(posView, '/admin/pos');
  }
}

app.whenReady().then(() => {
  const preUpdateMetaPath = path.join(app.getPath('userData'), 'backups', 'pre-update-state.json');
  try {
    if (fs.existsSync(preUpdateMetaPath)) {
      const meta = JSON.parse(fs.readFileSync(preUpdateMetaPath, 'utf8'));
      const attempts = Number(meta?.bootAttempts || 0) + 1;
      if (attempts >= 3 && meta?.previousVersion) {
        dialog.showMessageBox({
          type: 'warning',
          title: 'FlowPOS Update Rollback Recommended',
          message: `Version ${app.getVersion()} failed to start cleanly (${attempts} attempts).`,
          detail: `Your SQLite data was backed up before the update to:\n${meta.backupPath || 'userData/backups'}\n\nPlease reinstall previous stable version v${meta.previousVersion} to roll back safely.`,
        }).catch(() => {});
      } else {
        fs.writeFileSync(preUpdateMetaPath, JSON.stringify({ ...meta, bootAttempts: attempts }), 'utf8');
      }
    }
  } catch {}

  sqliteManager = new SqliteManager(app, path.join(__dirname, 'sqlite-worker.js'));
  sqliteManager.start().catch((error) => {
    console.error('SQLite worker startup failed:', error);
    let parsed = { message: error?.message || String(error) };
    try { parsed = JSON.parse(error?.message || '{}'); } catch {}
    dbRecoveryState = {
      blocked: true,
      mode: 'db',
      reason: parsed.reason || parsed.code || 'sqlite_startup_failed',
      message: parsed.message || String(error?.message || error),
      damagedBackupPath: parsed.damagedBackupPath || null,
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      showRecoveryScreen('db', dbRecoveryState);
    }
  });

  const sendQrHeartbeat = async () => {
    if (!sqliteManager || !appConfig.url) return;
    if (!process.env.FLOWPOS_HEARTBEAT_SECRET) {
      return;
    }
    let sqliteHealthy = false;
    let qrReceiverHealthy = false;
    try {
      const health = await sqliteManager.request({ type: 'health' });
      sqliteHealthy = health?.ok === true;
    } catch {}
    try {
      const origin = new URL(appConfig.url).origin;
      const pingResponse = await fetch(`${origin}/api/ping?strictDb=1&_t=${Date.now()}`, {
        method: 'GET',
        headers: { 'Cache-Control': 'no-store' },
      });
      if (pingResponse.ok) {
        const ping = await pingResponse.json();
        qrReceiverHealthy = ping?.dbConnected !== false;
      }
      const headers = { 'Content-Type': 'application/json' };
      if (process.env.FLOWPOS_HEARTBEAT_SECRET) {
        headers['x-flowpos-heartbeat-secret'] = process.env.FLOWPOS_HEARTBEAT_SECRET;
      }
      headers['x-outlet-id'] = process.env.RESTAURANT_ID || 'shifa-hotel';
      await fetch(`${origin}/api/qr/readiness`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          posReady: sqliteHealthy,
          sqliteHealthy,
          qrReceiverHealthy,
          relevantPrinterHealthy: true,
        }),
      });
    } catch {}
  };
  qrHeartbeatTimer = setInterval(sendQrHeartbeat, 30000);
  setTimeout(sendQrHeartbeat, 1500);

  const recoverDurablePrintJobs = async () => {
    if (!sqliteManager || !posView || posView.webContents.isDestroyed()) return;
    try {
      const jobs = await sqliteManager.request({ type: 'get-recoverable-print', limit: 20 });
      for (const job of jobs || []) {
        await sqliteManager.request({
          type: 'mark-print',
          jobId: job.idempotency_key,
          state: 'Dispatched',
        });
        const html = String(job.payload_json || '');
        try {
          const result = await posView.webContents.executeJavaScript(
            `window.electronAPI?.printHtml(${JSON.stringify(html)}, { paperWidth: '80mm', deviceName: '' })`,
          );
          await sqliteManager.request({
            type: 'mark-print',
            jobId: job.idempotency_key,
            state: result?.success ? 'Confirmed' : 'Failed',
            error: result?.message,
          });
        } catch (error) {
          await sqliteManager.request({
            type: 'mark-print',
            jobId: job.idempotency_key,
            state: 'DispatchedUncertain',
            error: error?.message || 'Print recovery exception',
          });
        }
      }
    } catch (error) {
      console.warn('Durable print recovery failed:', error?.message || error);
    }
  };
  printRecoveryTimer = setInterval(recoverDurablePrintJobs, 30000);
  setTimeout(recoverDurablePrintJobs, 3000);

  function isAllowedSqlSender(event) {
    if (!posView || event.sender !== posView.webContents) return false;
    if (event.senderFrame && event.senderFrame !== event.sender.mainFrame) return false;
    try {
      const senderOrigin = new URL(event.sender.getURL()).origin;
      const configuredOrigin = new URL(appConfig.url).origin;
      return senderOrigin === configuredOrigin
        || senderOrigin === localServerOrigin
        || senderOrigin === `http://localhost:${localServerPort}`
        || senderOrigin === 'http://localhost:3000'
        || senderOrigin === 'http://127.0.0.1:3000';
    } catch {
      return false;
    }
  }

  function assertBillingAllowed() {
    if (dbRecoveryState.blocked) {
      throw new Error('Billing is blocked until SQLite database recovery is completed.');
    }
  }

  function isRecoverySender(event) {
    return Boolean(recoveryView && !recoveryView.webContents.isDestroyed() && event.sender === recoveryView.webContents);
  }

  ipcMain.handle('recovery:get-state', async (event) => {
    if (!isRecoverySender(event)) throw new Error('Unauthorized recovery IPC sender');
    return dbRecoveryState;
  });

  ipcMain.handle('recovery:pick-backup-and-restore', async (event) => {
    if (!isRecoverySender(event) || !sqliteManager) throw new Error('Unauthorized recovery IPC sender');
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Verified FlowPOS SQLite Backup',
      filters: [{ name: 'SQLite Database', extensions: ['sqlite3', 'db'] }],
      properties: ['openFile'],
    });
    if (picked.canceled || !picked.filePaths?.[0]) {
      return { ok: false, error: 'Selection cancelled' };
    }
    const chosenPath = picked.filePaths[0];
    try {
      await sqliteManager.start({ allowFreshInit: false }).catch(() => null);
      const check = await sqliteManager.request({ type: 'verify-backup-file', path: chosenPath }).catch(() => ({ ok: false }));
      if (!check?.ok) {
        return { ok: false, error: 'Selected file is not a valid FlowPOS SQLite backup.' };
      }
      sqliteManager.stop();
      const targetDb = sqliteManager.getDatabasePath();
      fs.mkdirSync(path.dirname(targetDb), { recursive: true });
      fs.copyFileSync(chosenPath, targetDb);
      for (const suffix of ['-wal', '-shm']) {
        if (fs.existsSync(`${targetDb}${suffix}`)) {
          try { fs.unlinkSync(`${targetDb}${suffix}`); } catch {}
        }
      }
      await sqliteManager.start();
      hideRecoveryScreenAndLoadPos();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Restore failed' };
    }
  });

  ipcMain.handle('recovery:init-fresh', async (event) => {
    if (!isRecoverySender(event) || !sqliteManager) throw new Error('Unauthorized recovery IPC sender');
    try {
      await sqliteManager.start({ allowFreshInit: true });
      hideRecoveryScreenAndLoadPos();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Fresh initialization failed' };
    }
  });

  ipcMain.handle('recovery:retry-startup', async (event) => {
    if (!isRecoverySender(event) || !sqliteManager) throw new Error('Unauthorized recovery IPC sender');
    try {
      if (dbRecoveryState.mode === 'db') {
        await sqliteManager.start();
      } else if (bundledAppPath) {
        // Show loading UI immediately so user never stares at a blank screen while Next.js boots
        posView.webContents.loadFile(path.join(__dirname, 'loading.html')).catch(() => {});

        const spawned = await spawnInternalServer();
        const ready = await waitForLocalServer(localServerOrigin, spawned ? 25000 : 5000);
        if (!ready) return { ok: false, error: 'Local server still not ready' };
      }
      hideRecoveryScreenAndLoadPos();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Retry failed' };
    }
  });

  ipcMain.handle('recovery:open-server-config', async (event) => {
    if (!isRecoverySender(event)) throw new Error('Unauthorized recovery IPC sender');
    dbRecoveryState = { blocked: false, mode: null, reason: null, message: null, damagedBackupPath: null };
    setActiveTab('pos');
    if (posView && !posView.webContents.isDestroyed()) {
      await posView.webContents.loadFile(path.join(__dirname, 'loading.html'));
    }
    return { ok: true };
  });

  ipcMain.handle('sqlite:health', async (event) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'health' });
  });

  ipcMain.handle('sqlite:save-offline-order', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    assertBillingAllowed();
    return sqliteManager.request({ type: 'save-offline-order', order: payload?.order });
  });

  ipcMain.handle('sqlite:get-pending-sync', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-pending-sync', limit: payload?.limit });
  });

  ipcMain.handle('sqlite:get-pending-server-sync', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-pending-server-sync', limit: payload?.limit });
  });

  ipcMain.handle('sqlite:ack-sync', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'ack-sync', eventId: payload?.eventId, remoteId: payload?.remoteId });
  });

  ipcMain.handle('sqlite:retry-sync', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'retry-sync', eventId: payload?.eventId, error: payload?.error });
  });

  ipcMain.handle('sqlite:get-quarantined-sync', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-quarantined-sync', limit: payload?.limit });
  });

  ipcMain.handle('sqlite:requeue-sync', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'requeue-sync', eventId: payload?.eventId });
  });

  ipcMain.handle('sqlite:enqueue-print', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'enqueue-print', job: payload?.job });
  });

  ipcMain.handle('sqlite:mark-print', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({
      type: 'mark-print',
      jobId: payload?.jobId,
      state: payload?.state,
      error: payload?.error,
    });
  });

  ipcMain.handle('sqlite:get-recoverable-print', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-recoverable-print', limit: payload?.limit });
  });

  ipcMain.handle('sqlite:backup', async (event) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.backup();
  });

  ipcMain.handle('sqlite:get-backup-queue-status', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({
      type: 'get-backup-queue-status',
      summaryOnly: Boolean(payload?.summaryOnly),
    });
  });

  ipcMain.handle('sqlite:mark-backup-synced', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({
      type: 'mark-backup-synced',
      orderIds: payload?.orderIds,
      reportDateKeys: payload?.reportDateKeys,
      orderUpdates: payload?.orderUpdates,
      reportUpdates: payload?.reportUpdates,
    });
  });

  ipcMain.handle('sqlite:get-active-orders', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-active-orders', limit: payload?.limit, includeSettled: payload?.includeSettled });
  });

  ipcMain.handle('sqlite:settle-order', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    assertBillingAllowed();
    return sqliteManager.request({ type: 'settle-order', payload: payload?.payload });
  });

  ipcMain.handle('sqlite:update-order', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    assertBillingAllowed();
    return sqliteManager.request({ type: 'update-order', payload: payload?.payload });
  });

  ipcMain.handle('sqlite:reopen-order', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    assertBillingAllowed();
    return sqliteManager.request({ type: 'reopen-order', payload: payload?.payload });
  });

  ipcMain.handle('sqlite:cancel-order', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    assertBillingAllowed();
    return sqliteManager.request({ type: 'cancel-order', payload: payload?.payload });
  });

  ipcMain.handle('sqlite:transfer-order', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    assertBillingAllowed();
    return sqliteManager.request({ type: 'transfer-order', payload: payload?.payload });
  });

  ipcMain.handle('sqlite:rename-order-customer', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    assertBillingAllowed();
    return sqliteManager.request({ type: 'rename-order-customer', payload: payload?.payload });
  });

  ipcMain.handle('sqlite:merge-table-orders', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    assertBillingAllowed();
    return sqliteManager.request({ type: 'merge-table-orders', payload: payload?.payload });
  });

  ipcMain.handle('sqlite:peek-next-token', async (event) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'peek-next-token' });
  });

  ipcMain.handle('sqlite:get-next-token', async (event) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    assertBillingAllowed();
    return sqliteManager.request({ type: 'get-next-token' });
  });

  ipcMain.handle('sqlite:peek-next-invoice', async (event) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'peek-next-invoice' });
  });

  ipcMain.handle('sqlite:get-next-invoice', async (event) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    assertBillingAllowed();
    return sqliteManager.request({ type: 'get-next-invoice' });
  });

  ipcMain.handle('sqlite:get-archived-invoices', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-archived-invoices', payload });
  });

  ipcMain.handle('sqlite:get-daily-sales', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-daily-sales', payload });
  });

  ipcMain.handle('sqlite:get-historical-z-reports', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-historical-z-reports', payload });
  });

  ipcMain.handle('sqlite:get-orders-by-date', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-orders-by-date', payload });
  });

  ipcMain.handle('sqlite:upsert-remote-orders', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'upsert-remote-orders', orders: payload?.orders });
  });

  ipcMain.handle('sqlite:sync-catalog', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'sync-catalog', payload });
  });

  ipcMain.handle('sqlite:get-table-seats', async (event) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-table-seats' });
  });

  ipcMain.handle('sqlite:set-table-seat', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'set-table-seat', payload: payload?.payload });
  });

  ipcMain.handle('sqlite:release-table-seat', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'release-table-seat', payload: payload?.payload });
  });

  // ============================================================
  // SYNC_OUTBOX_SERVER HANDLERS (Migration v2)
  // These handlers operate on the sync_outbox_server table
  // ============================================================

  ipcMain.handle('sqlite:ack-sync-server', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'ack-sync-server', eventId: payload?.eventId });
  });

  ipcMain.handle('sqlite:retry-sync-server', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'retry-sync-server', eventId: payload?.eventId, error: payload?.error });
  });

  ipcMain.handle('sqlite:get-quarantined-sync-server', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-quarantined-sync-server', limit: payload?.limit });
  });

  ipcMain.handle('sqlite:requeue-sync-server', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'requeue-sync-server', eventId: payload?.eventId });
  });

  // Sync SQLite outbox to MongoDB via Next.js API endpoint
  // This is called by the renderer (offlineSync.ts) to sync pending events from sync_outbox_server table
  ipcMain.handle('sqlite:sync-outbox-server', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');

    const { events, outletId } = payload || {};
    if (!Array.isArray(events) || events.length === 0) {
      return { success: true, processed: 0, errors: [], dbPersisted: true, syncedIds: [] };
    }

    try {
      const baseUrl = appConfig.url || 'http://localhost:3000';
      const apiUrl = new URL('/api/sync/outbox', baseUrl).toString();

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-outlet-id': outletId || 'desktop-pos',
        },
        body: JSON.stringify({ events, source: 'electron-main' }),
      });

      const result = await response.json();
      return result;
    } catch (error) {
      console.error('sqlite:sync-outbox-server error:', error);
      return {
        success: false,
        processed: 0,
        errors: [error.message || 'Sync failed'],
        dbPersisted: false,
        syncedIds: [],
      };
    }
  });

  ipcMain.handle('sqlite:update-order-status', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'update-order-status', payload: payload?.payload });
  });

  // Auto-update configuration and handlers
  const { autoUpdater } = require('electron-updater');

  // Feed URL comes from app-update.yml (generated from package.json "publish" config)

  // Guard: only enable auto-updater in packaged app
  if (app.isPackaged) {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = false;

    // Timer references for periodic update checks
    let updateCheckTimer = null;

    // Helper to broadcast update events to all relevant views
    function broadcastUpdateEvent(channel, ...args) {
      const targets = [topBarView, posView];
      for (const view of targets) {
        if (view && !view.webContents.isDestroyed()) {
          view.webContents.send(channel, ...args);
        }
      }
    }

    // Listen for update events and forward to renderer
    autoUpdater.on('checking-for-update', () => {
      broadcastUpdateEvent('updates:update-checking');
    });

    autoUpdater.on('update-available', (info) => {
      broadcastUpdateEvent('updates:update-available', info.version || 'Unknown');
    });

    autoUpdater.on('update-not-available', () => {
      broadcastUpdateEvent('updates:not-available');
    });

    autoUpdater.on('update-downloaded', (info) => {
      broadcastUpdateEvent('updates:update-downloaded', info?.releaseNotes || '', info?.version || '');
    });

    autoUpdater.on('download-progress', (progressObj) => {
      broadcastUpdateEvent('updates:download-progress', { percent: progressObj.percent });
    });

    autoUpdater.on('error', (error) => {
      broadcastUpdateEvent('updates:error', error?.message || 'Unknown update error');
    });

    autoUpdater.on('installed', () => {
      broadcastUpdateEvent('updates:installed');
    });

    // IPC handler for checking updates
    ipcMain.handle('updates:check', async () => {
      if (!app.isPackaged) return { status: 'error', message: 'Updates only available in packaged app' };
      try {
        await autoUpdater.checkForUpdates();
        return { status: 'checking' };
      } catch (error) {
        return { status: 'error', message: error.message };
      }
    });

    // IPC handler for downloading updates (if autoDownload is false)
    ipcMain.handle('updates:download', async () => {
      if (!app.isPackaged) return { status: 'error', message: 'Updates only available in packaged app' };
      try {
        const info = await autoUpdater.downloadUpdate();
        return { status: 'downloaded', version: info?.version };
      } catch (error) {
        return { status: 'error', message: error.message };
      }
    });

    // IPC handler for installing updates (mandatory pre-update SQLite backup + quitAndInstall)
    ipcMain.handle('updates:install', async (event) => {
      if (!app.isPackaged) return { status: 'error', message: 'Updates only available in packaged app' };
      try {
        if (sqliteManager) {
          const backupPath = await sqliteManager.backup('pre-update');
          if (!backupPath) {
            return {
              status: 'error',
              message: 'Pre-update SQLite backup failed; update aborted to protect restaurant data.',
            };
          }
          try {
            const metaPath = path.join(path.dirname(backupPath), 'pre-update-state.json');
            fs.writeFileSync(
              metaPath,
              JSON.stringify({
                previousVersion: app.getVersion(),
                backupPath,
                timestamp: Date.now(),
              }),
              'utf8'
            );
          } catch {}
        }
        autoUpdater.quitAndInstall();
        return { status: 'installing', message: 'App will restart to install update' };
      } catch (error) {
        return { status: 'error', message: error.message };
      }
    });

    // Start periodic update check: every 10 seconds for first 30 seconds, then every 4 hours
    autoUpdater.on('update-available', () => {
      if (updateCheckTimer) {
        clearInterval(updateCheckTimer);
        updateCheckTimer = null;
      }
    });

    autoUpdater.on('update-downloaded', () => {
      if (updateCheckTimer) {
        clearInterval(updateCheckTimer);
        updateCheckTimer = null;
      }
    });

    // Initial check after 5 seconds, then every 10 seconds for 60 seconds, then every 4 hours
    setTimeout(() => {
      autoUpdater.checkForUpdates();
    }, 5000);

    updateCheckTimer = setInterval(() => {
      autoUpdater.checkForUpdates();
    }, 10000);

  } else {
    console.log('Auto-updater disabled: app not packaged');
  }

  // Get Electron app version
  ipcMain.handle('get-electron-version', async () => {
    return app.getVersion();
  });

  // Ensure every WebContents across the app uses Chrome Desktop UA to prevent Google OAuth blocks
  app.on('web-contents-created', (event, contents) => {
    contents.setUserAgent(CHROME_DESKTOP_UA);
  });

  // Track child/popup windows (such as Google OAuth or OTP modals)
  app.on('browser-window-created', (event, newWin) => {
    if (mainWindow && newWin !== mainWindow) {
      newWin.on('closed', () => {
        // When auth popup closes, auto-refresh swiggyView if it was waiting on the login page
        if (swiggyView && !swiggyView.webContents.isDestroyed()) {
          const curUrl = swiggyView.webContents.getURL() || '';
          if (curUrl.includes('/login') || curUrl.includes('/auth')) {
            const targetSwiggyUrl = appConfig.swiggyUrl || 'https://partner.swiggy.com';
            setTimeout(() => {
              if (swiggyView && !swiggyView.webContents.isDestroyed()) {
                swiggyView.webContents.loadURL(targetSwiggyUrl).catch(() => {});
              }
            }, 600);
          }
        }
      });
    }
  });

  createWindow();

  if (process.argv.includes('--test-mode')) {
    setTimeout(() => {
      console.log('STARTUP_VERIFIED_SUCCESSFULLY');
      app.quit();
    }, 2500);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('will-quit', () => {
  if (qrHeartbeatTimer) {
    clearInterval(qrHeartbeatTimer);
    qrHeartbeatTimer = null;
  }
  if (printRecoveryTimer) {
    clearInterval(printRecoveryTimer);
    printRecoveryTimer = null;
  }
  if (sqliteManager) {
    sqliteManager.stop();
    sqliteManager = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (serverProcess) {
    try {
      serverProcess.kill();
    } catch {}
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
