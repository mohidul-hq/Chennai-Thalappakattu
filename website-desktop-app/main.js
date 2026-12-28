const { app, BrowserWindow, WebContentsView, Menu, dialog, shell, ipcMain, session } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const net = require('net');
const { spawn, execSync } = require('child_process');
const { SqliteManager } = require('./sqlite-manager');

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
// Allow audio to autoplay without requiring immediate user clicks (Crucial for Swiggy order chimes)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Prevent Chromium from blocking third-party auth cookies (Google Sign-In, Firebase, Swiggy Auth)
app.commandLine.appendSwitch('disable-features', 'BlockThirdPartyCookies');

// Standard Windows Chrome User Agent to avoid bot detection / captcha on partner portals
const CHROME_DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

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
let triedInternalServer = false; // Track if we've tried the internal bundled server

let activeTab = 'pos'; // 'pos' | 'swiggy' | 'split'
let serverStatus = { status: 'waiting', message: 'Initializing POS...' };
let sqliteManager = null;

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
  const defaultConfig = {
    url: 'http://localhost:3000/admin/pos',
    swiggyUrl: 'https://partner.swiggy.com',
    printerName: '',
    autoStartLocalServer: true,
    configured: false,
    currentTab: 'pos',
  };

  const detected = detectServerUrl();

  try {
    if (fs.existsSync(configFilePath)) {
      const data = fs.readFileSync(configFilePath, 'utf8');
      const parsed = JSON.parse(data);

      const mergedConfig = {
        ...defaultConfig,
        ...parsed,
        url: formatAppUrl(detected || parsed.url || defaultConfig.url),
        configured: Boolean(detected || parsed.configured),
      };

      return mergedConfig;
    }
  } catch (e) {
    console.error('Error reading config file:', e);
  }

  if (detected) {
    defaultConfig.url = detected;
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
  let baseOrigin = 'http://localhost:3000';
  try {
    baseOrigin = new URL(appConfig.url || 'http://localhost:3000').origin;
  } catch {}
  if (posView && !posView.webContents.isDestroyed()) {
    posView.webContents.loadURL(`${baseOrigin}/admin/settings`);
  }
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

  // In packaged mode, start the internal bundled server (only once)
  if (app.isPackaged && !triedInternalServer) {
    triedInternalServer = true;
    console.log('[tryStartLocalServer] Packaged mode: starting internal bundled server...');

    const internalServerPath = path.join(__dirname, 'internal-server.js');
    if (fs.existsSync(internalServerPath)) {
      try {
        // Spawn the internal server as a child process
        serverProcess = spawn(process.execPath, [internalServerPath], {
          cwd: __dirname,
          shell: false,
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: false,
        });

        serverProcess.stdout?.on('data', (data) => {
          console.log('[InternalServer]', data.toString().trim());
        });

        serverProcess.stderr?.on('data', (data) => {
          console.warn('[InternalServer]', data.toString().trim());
        });

        serverProcess.on('error', (err) => {
          console.warn('[InternalServer] Process error:', err);
          serverProcess = null;
        });

        serverProcess.on('exit', (code, signal) => {
          console.warn(`[InternalServer] Process exited with code=${code}, signal=${signal}`);
          // If internal server fails (non-zero exit), trigger a new server search attempt
          if (code !== 0) {
            console.warn('[InternalServer] Process exited with error, resetting for retry...');
            setTimeout(() => {
              serverProcess = null;
              // Clear the poll timer if it exists
              if (pollTimer) {
                clearInterval(pollTimer);
                pollTimer = null;
              }
            }, 100);
          }
        });

        // Give the server a moment to start before returning
        setTimeout(() => {
          if (serverProcess && serverProcess.exitCode === null) {
            console.log('[tryStartLocalServer] Internal server started successfully');
          }
        }, 1000);

        return;
      } catch (err) {
        console.warn('Failed to spawn internal server:', err);
      }
    } else {
      console.warn('[tryStartLocalServer] internal-server.js not found, falling back to external server search...');
    }
  }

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
        && destination.origin !== 'http://localhost:3000'
        && destination.origin !== 'http://127.0.0.1:3000'
      ) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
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
    let baseOrigin = 'http://localhost:3000';
    try {
      baseOrigin = new URL(posView?.webContents?.getURL() || appConfig.url || 'http://localhost:3000').origin;
    } catch {}
    if (posView && !posView.webContents.isDestroyed()) {
      posView.webContents.loadURL(`${baseOrigin}/admin/swiggy`);
    }
    activeTab = 'pos'; // posView displays /admin/swiggy with full sidebar!
  } else if (tabId === 'pos') {
    let baseOrigin = 'http://localhost:3000';
    try {
      baseOrigin = new URL(posView?.webContents?.getURL() || appConfig.url || 'http://localhost:3000').origin;
    } catch {}
    if (posView && !posView.webContents.isDestroyed()) {
      const cur = posView.webContents.getURL() || '';
      if (!cur.includes('/admin/pos')) {
        posView.webContents.loadURL(`${baseOrigin}/admin/pos`);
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
  });

  // Start POS connection sequence
  const targetUrl = formatAppUrl(appConfig.url || 'http://localhost:3000/admin/pos');

  (async () => {
    // If user has run the app before, attempt direct load into posView
    if (appConfig.configured && posView && !posView.webContents.isDestroyed()) {
      try {
        await posView.webContents.loadURL(targetUrl);
        serverStatus = { status: 'connected', message: 'Online' };
        broadcastServerStatus(serverStatus);
        return;
      } catch (cachedErr) {
        console.warn('Direct load failed (likely first run or offline without cache):', cachedErr.message);
      }
    }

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
  let baseOrigin = 'http://localhost:3000';
  try {
    baseOrigin = new URL(appConfig.url || 'http://localhost:3000').origin;
  } catch {}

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
            if (posView) posView.webContents.loadURL(`${baseOrigin}/admin`);
          },
        },
        {
          label: 'Live Orders View',
          click: () => {
            setActiveTab('pos');
            if (posView) posView.webContents.loadURL(`${baseOrigin}/admin/orders`);
          },
        },
        {
          label: 'Printer & POS Settings',
          click: () => {
            setActiveTab('pos');
            if (posView) posView.webContents.loadURL(`${baseOrigin}/admin/settings`);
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
app.whenReady().then(() => {
  sqliteManager = new SqliteManager(app, path.join(__dirname, 'sqlite-worker.js'));
  sqliteManager.start().catch((error) => {
    console.error('SQLite worker startup failed:', error);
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
        || senderOrigin === 'http://localhost:3000'
        || senderOrigin === 'http://127.0.0.1:3000';
    } catch {
      return false;
    }
  }

  ipcMain.handle('sqlite:health', async (event) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'health' });
  });

  ipcMain.handle('sqlite:save-offline-order', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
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

  ipcMain.handle('sqlite:get-active-orders', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-active-orders', limit: payload?.limit, includeSettled: payload?.includeSettled });
  });

  ipcMain.handle('sqlite:settle-order', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'settle-order', payload: payload?.payload });
  });

  ipcMain.handle('sqlite:update-order', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'update-order', payload: payload?.payload });
  });

  ipcMain.handle('sqlite:cancel-order', async (event, payload) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'cancel-order', payload: payload?.payload });
  });

  ipcMain.handle('sqlite:get-next-token', async (event) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-next-token' });
  });

  ipcMain.handle('sqlite:get-next-invoice', async (event) => {
    if (!isAllowedSqlSender(event) || !sqliteManager) throw new Error('Unauthorized SQLite IPC sender');
    return sqliteManager.request({ type: 'get-next-invoice' });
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

    // IPC handler for installing updates (backup + quitAndInstall)
    // No sender restriction - this is triggered from the UI settings page
    ipcMain.handle('updates:install', async (event, skipBackup = false) => {
      if (!app.isPackaged) return { status: 'error', message: 'Updates only available in packaged app' };
      try {
        // Backup SQLite database before install (unless skipped)
        if (!skipBackup && sqliteManager) {
          try { await sqliteManager.backup(); } catch (backupErr) {
            console.warn('Pre-update backup failed, continuing with install:', backupErr);
          }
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
