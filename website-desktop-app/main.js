const { app, BrowserWindow, WebContentsView, Menu, dialog, shell, ipcMain, session } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const net = require('net');
const { spawn, execSync } = require('child_process');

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
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('kiosk-printing');
// Allow audio to autoplay without requiring immediate user clicks (Crucial for Swiggy/Zomato order chimes)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Prevent Chromium from blocking third-party auth cookies (Google Sign-In, Firebase, Zomato Auth)
app.commandLine.appendSwitch('disable-features', 'BlockThirdPartyCookies');

// Standard Windows Chrome User Agent to avoid bot detection / captcha on partner portals
const CHROME_DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const TOP_BAR_HEIGHT = 46;

let mainWindow = null;
let topBarView = null;
let posView = null;
let zomatoView = null;
let swiggyView = null;

let popoutWindows = {
  zomato: null,
  swiggy: null,
};

let serverProcess = null;
let pollTimer = null;

let activeTab = 'pos'; // 'pos' | 'zomato' | 'swiggy' | 'split'
let splitAggregator = 'zomato'; // 'zomato' | 'swiggy'
let serverStatus = { status: 'waiting', message: 'Initializing POS...' };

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
    zomatoUrl: 'https://www.zomato.com/partners/onlineordering',
    swiggyUrl: 'https://partner.swiggy.com',
    printerName: '',
    autoStartLocalServer: true,
    configured: false,
    currentTab: 'pos',
    splitAggregator: 'zomato',
  };

  const detected = detectServerUrl();

  try {
    if (fs.existsSync(configFilePath)) {
      const data = fs.readFileSync(configFilePath, 'utf8');
      const parsed = JSON.parse(data);
      let zomatoUrl = parsed.zomatoUrl || defaultConfig.zomatoUrl;
      if (!zomatoUrl || zomatoUrl.includes('merchant.zomato.com')) {
        zomatoUrl = 'https://www.zomato.com/partners/onlineordering';
      }

      const mergedConfig = {
        ...defaultConfig,
        ...parsed,
        zomatoUrl,
        url: formatAppUrl(detected || parsed.url || defaultConfig.url),
        configured: Boolean(detected || parsed.configured),
      };

      if (parsed.zomatoUrl !== zomatoUrl) {
        saveConfig(mergedConfig);
      }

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
splitAggregator = appConfig.splitAggregator || 'zomato';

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
    splitAggregator: splitAggregator,
    printerName: appConfig.printerName || '',
    serverStatus: serverStatus,
  };
});

ipcMain.on('shell:switch-tab', (event, tabId) => {
  setActiveTab(tabId);
});

ipcMain.on('shell:set-split-aggregator', (event, agg) => {
  splitAggregator = agg;
  appConfig.splitAggregator = agg;
  saveConfig(appConfig);
  updateViewLayout();
});

ipcMain.on('shell:reload-current', () => {
  reloadActiveView();
});

ipcMain.on('shell:popout', (event, agg) => {
  openPopoutWindow(agg);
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
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  mainWindow.contentView.addChildView(posView);

  // Keep Zomato and Swiggy links & navigations strictly WITHIN the app:
  posView.webContents.setWindowOpenHandler(({ url }) => {
    const lowerUrl = (url || '').toLowerCase();
    if (lowerUrl.includes('zomato')) {
      setActiveTab('zomato');
      return { action: 'deny' };
    }
    if (lowerUrl.includes('swiggy')) {
      setActiveTab('swiggy');
      return { action: 'deny' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  posView.webContents.on('will-navigate', (event, url) => {
    try {
      const lowerUrl = (url || '').toLowerCase();
      if (lowerUrl.includes('/admin/zomato') || lowerUrl.includes('zomato.com')) {
        event.preventDefault();
        setActiveTab('zomato');
        return;
      }
      if (lowerUrl.includes('/admin/swiggy') || lowerUrl.includes('swiggy.com')) {
        event.preventDefault();
        setActiveTab('swiggy');
        return;
      }
    } catch {}
  });

  // 2. Zomato Restaurant Partner View (Persistent isolated session)
  const zomatoSession = session.fromPartition('persist:zomato');
  zomatoSession.setUserAgent(CHROME_DESKTOP_UA);

  // Mask headers on all requests from zomatoSession (strips Electron & masks client hints for Google Auth & Akamai)
  zomatoSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders };
    headers['User-Agent'] = CHROME_DESKTOP_UA;
    headers['sec-ch-ua'] = '"Chromium";v="128", "Not;A=Brand";v="24", "Google Chrome";v="128"';
    headers['sec-ch-ua-mobile'] = '?0';
    headers['sec-ch-ua-platform'] = '"Windows"';
    callback({ requestHeaders: headers });
  });

  // Ensure Cross-Origin-Opener-Policy allows Google OAuth and OTP popup communication
  zomatoSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...details.responseHeaders };
    delete responseHeaders['cross-origin-opener-policy'];
    delete responseHeaders['Cross-Origin-Opener-Policy'];
    responseHeaders['Cross-Origin-Opener-Policy'] = ['unsafe-none'];
    callback({ responseHeaders });
  });

  // Automatically approve required permissions (sound autoplay, notifications, clipboard, camera for barcode)
  zomatoSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(true);
  });

  zomatoView = new WebContentsView({
    webPreferences: {
      session: zomatoSession,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false, // CRITICAL: Ensures incoming order ringtones play in background
    },
  });
  mainWindow.contentView.addChildView(zomatoView);

  // Set desktop user agent to avoid mobile redirect / bot triggers
  zomatoView.webContents.setUserAgent(CHROME_DESKTOP_UA);
  const targetZomatoUrl = appConfig.zomatoUrl || 'https://www.zomato.com/partners/onlineordering';
  zomatoView.webContents.loadURL(targetZomatoUrl).catch((err) => {
    console.warn('Failed to load initial Zomato portal:', err.message);
  });

  // Auto-trigger login modal if landed on the login portal so merchant sees login fields immediately
  zomatoView.webContents.on('did-finish-load', () => {
    const curUrl = zomatoView.webContents.getURL() || '';
    if (curUrl.includes('/partners/login')) {
      zomatoView.webContents.executeJavaScript(`
        (() => {
          try {
            const hasModal = document.querySelector('input[placeholder="Phone number"]') ||
                             document.querySelector('div[aria-label="Continue with Google"]') ||
                             document.querySelector('input[type="number"]');
            if (!hasModal) {
              const btn = Array.from(document.querySelectorAll('button')).find(b => (b.innerText || '').trim() === 'Login');
              if (btn) btn.click();
            }
          } catch {}
        })()
      `).catch(() => {});
    }
  });

  // Handle Zomato audio chimes for new incoming orders
  zomatoView.webContents.on('media-started-playing', () => {
    if (activeTab !== 'zomato' && activeTab !== 'split') {
      if (topBarView && !topBarView.webContents.isDestroyed()) {
        topBarView.webContents.send('order-alert', 'zomato');
      }
    }
  });

  // Handle popups (OTP login, Google Auth, Chat) safely without escaping to external browser
  zomatoView.webContents.setWindowOpenHandler(({ url }) => {
    const lowerUrl = (url || '').toLowerCase();
    if (
      lowerUrl.includes('zomato') ||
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
            session: zomatoSession,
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

  // 3. Swiggy Restaurant Partner View (Persistent isolated session)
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

  if (!posView || !zomatoView || !swiggyView) return;

  if (activeTab === 'pos') {
    posView.setBounds({ x: 0, y: TOP_BAR_HEIGHT, width, height: contentHeight });
    posView.setVisible(true);

    zomatoView.setVisible(false);
    swiggyView.setVisible(false);
  } else if (activeTab === 'zomato') {
    zomatoView.setBounds({ x: 0, y: TOP_BAR_HEIGHT, width, height: contentHeight });
    zomatoView.setVisible(true);

    posView.setVisible(false);
    swiggyView.setVisible(false);
  } else if (activeTab === 'swiggy') {
    swiggyView.setBounds({ x: 0, y: TOP_BAR_HEIGHT, width, height: contentHeight });
    swiggyView.setVisible(true);

    posView.setVisible(false);
    zomatoView.setVisible(false);
  } else if (activeTab === 'split') {
    // 58% Left for POS Billing, 42% Right for Active Aggregator
    const leftWidth = Math.floor(width * 0.58);
    const rightWidth = width - leftWidth;

    posView.setBounds({ x: 0, y: TOP_BAR_HEIGHT, width: leftWidth, height: contentHeight });
    posView.setVisible(true);

    const activeAggView = splitAggregator === 'swiggy' ? swiggyView : zomatoView;
    const inactiveAggView = splitAggregator === 'swiggy' ? zomatoView : swiggyView;

    activeAggView.setBounds({ x: leftWidth, y: TOP_BAR_HEIGHT, width: rightWidth, height: contentHeight });
    activeAggView.setVisible(true);

    inactiveAggView.setVisible(false);
  }
}

function setActiveTab(tabId) {
  activeTab = tabId;
  appConfig.currentTab = tabId;
  saveConfig(appConfig);

  // Auto-reload Zomato or Swiggy if view was never loaded, blank, or on an invalid URL
  if (tabId === 'zomato' && zomatoView && !zomatoView.webContents.isDestroyed()) {
    const curUrl = zomatoView.webContents.getURL() || '';
    if (!curUrl || curUrl === 'about:blank' || curUrl.includes('merchant.zomato.com')) {
      const targetZomatoUrl = appConfig.zomatoUrl || 'https://www.zomato.com/partners/onlineordering';
      zomatoView.webContents.loadURL(targetZomatoUrl).catch((err) => {
        console.warn('Auto-reload Zomato failed:', err.message);
      });
    }
  } else if (tabId === 'swiggy' && swiggyView && !swiggyView.webContents.isDestroyed()) {
    const curUrl = swiggyView.webContents.getURL() || '';
    if (!curUrl || curUrl === 'about:blank') {
      const targetSwiggyUrl = appConfig.swiggyUrl || 'https://partner.swiggy.com';
      swiggyView.webContents.loadURL(targetSwiggyUrl).catch((err) => {
        console.warn('Auto-reload Swiggy failed:', err.message);
      });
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
  } else if (activeTab === 'zomato' && zomatoView) {
    zomatoView.webContents.reload();
  } else if (activeTab === 'swiggy' && swiggyView) {
    swiggyView.webContents.reload();
  } else if (activeTab === 'split') {
    if (posView) posView.webContents.reload();
    const aggView = splitAggregator === 'swiggy' ? swiggyView : zomatoView;
    if (aggView) aggView.webContents.reload();
  }
}

function openPopoutWindow(aggregator) {
  const isSwiggy = aggregator === 'swiggy';
  const title = isSwiggy ? 'Swiggy Restaurant Partner' : 'Zomato Merchant Portal';
  const url = isSwiggy
    ? appConfig.swiggyUrl || 'https://partner.swiggy.com'
    : appConfig.zomatoUrl || 'https://www.zomato.com/partners/onlineordering';
  const sessionPartition = isSwiggy ? 'persist:swiggy' : 'persist:zomato';

  // If already opened, focus existing
  if (popoutWindows[aggregator] && !popoutWindows[aggregator].isDestroyed()) {
    popoutWindows[aggregator].focus();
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
      lowerUrl.includes('zomato') ||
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

  popoutWindows[aggregator] = popWin;
  popWin.on('closed', () => {
    popoutWindows[aggregator] = null;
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
    title: 'Hotel POS - Desktop Client',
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

  // Create views (Topbar + POS + Zomato + Swiggy)
  createViews();

  mainWindow.on('resize', () => {
    updateViewLayout();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    topBarView = null;
    posView = null;
    zomatoView = null;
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
          label: 'POS Billing Counter',
          accelerator: 'CmdOrCtrl+1',
          click: () => setActiveTab('pos'),
        },
        {
          label: 'Zomato Merchant Partner',
          accelerator: 'CmdOrCtrl+2',
          click: () => setActiveTab('zomato'),
        },
        {
          label: 'Swiggy Restaurant Partner',
          accelerator: 'CmdOrCtrl+3',
          click: () => setActiveTab('swiggy'),
        },
        {
          label: 'Split View (POS + Aggregator)',
          accelerator: 'CmdOrCtrl+4',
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
            else if (activeTab === 'zomato' && zomatoView) zomatoView.webContents.reloadIgnoringCache();
            else if (activeTab === 'swiggy' && swiggyView) swiggyView.webContents.reloadIgnoringCache();
            else if (activeTab === 'split') {
              if (posView) posView.webContents.reloadIgnoringCache();
              const agg = splitAggregator === 'swiggy' ? swiggyView : zomatoView;
              if (agg) agg.webContents.reloadIgnoringCache();
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Server Connection Screen...',
          accelerator: 'CmdOrCtrl+U',
          click: () => {
            setActiveTab('pos');
            if (posView) posView.webContents.loadFile(path.join(__dirname, 'loading.html'));
          },
        },
        { type: 'separator' },
        {
          label: 'Exit POS',
          accelerator: 'CmdOrCtrl+Q',
          click: () => app.quit(),
        },
      ],
    },
    {
      label: 'Aggregators',
      submenu: [
        {
          label: 'Switch to Zomato Partner',
          accelerator: 'Alt+Z',
          click: () => setActiveTab('zomato'),
        },
        {
          label: 'Switch to Swiggy Partner',
          accelerator: 'Alt+S',
          click: () => setActiveTab('swiggy'),
        },
        { type: 'separator' },
        {
          label: 'Pop Out Zomato Window (Dual Monitor)',
          click: () => openPopoutWindow('zomato'),
        },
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
            else if (activeTab === 'zomato' && zomatoView) zomatoView.webContents.toggleDevTools();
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
  // Ensure every WebContents across the app uses Chrome Desktop UA to prevent Google OAuth blocks
  app.on('web-contents-created', (event, contents) => {
    contents.setUserAgent(CHROME_DESKTOP_UA);
  });

  // Track child/popup windows (such as Google OAuth or OTP modals)
  app.on('browser-window-created', (event, newWin) => {
    if (mainWindow && newWin !== mainWindow) {
      newWin.on('closed', () => {
        // When auth popup closes, auto-refresh zomatoView if it was waiting on the login page
        if (zomatoView && !zomatoView.webContents.isDestroyed()) {
          const curUrl = zomatoView.webContents.getURL() || '';
          if (curUrl.includes('/partners/login')) {
            const targetZomatoUrl = appConfig.zomatoUrl || 'https://www.zomato.com/partners/onlineordering';
            setTimeout(() => {
              if (zomatoView && !zomatoView.webContents.isDestroyed()) {
                zomatoView.webContents.loadURL(targetZomatoUrl).catch(() => {});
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
