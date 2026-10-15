const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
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

// 2. Essential Chromium flags for POS kiosk printing, stability, and offline cache
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('kiosk-printing');
// Enabled standard Chromium disk cache so POS billing functions 100% offline

let mainWindow = null;
let serverProcess = null;
let pollTimer = null;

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
  // 1. Check CLI arguments (e.g. Hotel-POS.exe --url=http://192.168.1.10:3000)
  for (const arg of process.argv) {
    if (arg && arg.startsWith('--url=')) {
      return formatAppUrl(arg.split('=')[1]);
    }
    if (arg && (arg.startsWith('http://') || arg.startsWith('https://'))) {
      return formatAppUrl(arg);
    }
  }

  // 2. Check local companion files alongside executable or working directory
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
    printerName: '',
    autoStartLocalServer: true,
    configured: false,
  };

  const detected = detectServerUrl();

  try {
    if (fs.existsSync(configFilePath)) {
      const data = fs.readFileSync(configFilePath, 'utf8');
      const parsed = JSON.parse(data);
      return {
        ...defaultConfig,
        ...parsed,
        url: formatAppUrl(detected || parsed.url || defaultConfig.url),
        configured: Boolean(detected || parsed.configured),
      };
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

// IPC handlers to exchange server configuration with loading.html and app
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
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(formatted).catch((err) => {
      console.warn('loadURL failed in connect-to-server:', err);
    });
  }
});

ipcMain.on('launch-offline-mode', () => {
  const targetUrl = formatAppUrl(appConfig.url || 'http://localhost:3000/admin/pos');
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(targetUrl).catch((err) => {
      console.warn('launch-offline-mode loadURL failed:', err);
    });
  }
});

// IPC handlers for SILENT THERMAL PRINTING (Zero Popups guaranteed)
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
});

// Fast and resilient TCP socket connection check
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

  // Check possible root folders for Next.js app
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
        // ignore and continue checking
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

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('server-status', {
          status: 'connected',
          message: 'Server detected! Loading POS counter...',
        });

        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(targetUrl).catch((err) => {
              console.warn('loadURL failed after polling:', err);
            });
          }
        }, 300);
      }
    } else {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('server-status', {
          status: 'waiting',
          attempts,
          maxAttempts,
          message: attempts <= 3
            ? 'Connecting to POS server...'
            : `Starting POS server in background (Attempt ${attempts}/${maxAttempts})...`,
        });
      }

      if (attempts >= maxAttempts) {
        clearInterval(pollTimer);
        pollTimer = null;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('server-status', {
            status: 'failed',
            message: 'Server unreachable. Please verify server address or start Next.js.',
          });
        }
      }
    }
  }, 900);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 868,
    minWidth: 1024,
    minHeight: 700,
    title: 'Hotel POS - Desktop Client',
    backgroundColor: '#090d16',
    show: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      sandbox: false,
      spellcheck: false,
    },
  });

  mainWindow.maximize();
  buildMenu();

  const targetUrl = formatAppUrl(appConfig.url || 'http://localhost:3000/admin/pos');

  // Check if server is already running, or attempt offline cached load
  (async () => {
    // If user has run the app before, attempt direct load so offline cache can serve it immediately
    if (appConfig.configured && mainWindow && !mainWindow.isDestroyed()) {
      try {
        await mainWindow.loadURL(targetUrl);
        return;
      } catch (cachedErr) {
        console.warn('Direct load failed (likely first run or offline without cache):', cachedErr.message);
      }
    }

    const isUp = await isServerListening(targetUrl);
    if (isUp) {
      appConfig.configured = true;
      saveConfig(appConfig);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(targetUrl).catch((err) => {
          console.warn('Initial loadURL failed, showing loading splash:', err.message);
          mainWindow.loadFile(path.join(__dirname, 'loading.html')).then(() => {
            pollServerUntilReady(targetUrl);
          });
        });
      }
    } else {
      // Auto-start local server if on localhost / 127.0.0.1
      if (appConfig.autoStartLocalServer && (targetUrl.includes('localhost') || targetUrl.includes('127.0.0.1'))) {
        tryStartLocalServer();
      }

      // Load loading splash screen and poll until server is ready
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadFile(path.join(__dirname, 'loading.html')).then(() => {
          pollServerUntilReady(targetUrl);
        });
      }
    }
  })();

  // Persist visited server address so it connects directly on subsequent launches
  mainWindow.webContents.on('did-navigate', (event, newUrl) => {
    if (newUrl && (newUrl.startsWith('http://') || newUrl.startsWith('https://')) && !newUrl.includes('loading.html')) {
      appConfig.url = newUrl;
      appConfig.configured = true;
      saveConfig(appConfig);
    }
  });

  // Handle navigation errors safely with retry
  let failLoadCount = 0;
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    // Ignore aborted navigation requests (code -3)
    if (errorCode === -3) return;
    if (validatedURL && validatedURL.includes('loading.html')) return;

    failLoadCount++;
    console.warn(`Navigation error on ${validatedURL} (${errorCode}): ${errorDescription} [Attempt: ${failLoadCount}]`);

    // Retry 3 times with a short pause before giving up to loading.html
    if (failLoadCount <= 3) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(validatedURL).catch(() => {});
        }
      }, 1200);
    } else {
      failLoadCount = 0;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadFile(path.join(__dirname, 'loading.html')).then(() => {
          pollServerUntilReady(validatedURL || targetUrl);
        });
      }
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    failLoadCount = 0;
  });

  // External link handling
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://localhost') || url.startsWith('http://127.0.0.1') || url.includes('/menu') || url.includes('/admin')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function loadAppUrl(url) {
  if (!mainWindow) return;
  mainWindow.loadURL(url).catch((err) => {
    console.warn('URL load error:', err.message);
    mainWindow.loadFile(path.join(__dirname, 'loading.html'));
  });
}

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
          click: () => loadAppUrl(`${baseOrigin}/admin/pos`),
        },
        {
          label: 'Admin Dashboard',
          accelerator: 'CmdOrCtrl+2',
          click: () => loadAppUrl(`${baseOrigin}/admin`),
        },
        {
          label: 'Live Orders View',
          accelerator: 'CmdOrCtrl+3',
          click: () => loadAppUrl(`${baseOrigin}/admin/orders`),
        },
        {
          label: 'Printer & POS Settings',
          accelerator: 'CmdOrCtrl+4',
          click: () => loadAppUrl(`${baseOrigin}/admin/settings`),
        },
        { type: 'separator' },
        {
          label: 'Reload Page',
          accelerator: 'F5',
          click: () => mainWindow && mainWindow.webContents.reload(),
        },
        {
          label: 'Hard Reload',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => mainWindow && mainWindow.webContents.reloadIgnoringCache(),
        },
        { type: 'separator' },
        {
          label: 'Server Connection Screen...',
          accelerator: 'CmdOrCtrl+U',
          click: () => {
            if (mainWindow) {
              mainWindow.loadFile(path.join(__dirname, 'loading.html'));
            }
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
          click: () => mainWindow && mainWindow.webContents.toggleDevTools(),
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
          click: async () => {
            if (!mainWindow) return;
            try {
              const printers = await mainWindow.webContents.getPrintersAsync();
              const names = printers.map((p) => p.name);
              if (names.length === 0) {
                dialog.showMessageBox(mainWindow, {
                  type: 'warning',
                  title: 'Printers',
                  message: 'No installed printers detected on this computer.',
                });
                return;
              }

              const options = ['(Default Windows Printer)', ...names];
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
                dialog.showMessageBox(mainWindow, {
                  type: 'info',
                  title: 'Printer Saved',
                  message: `Active thermal printer set to: ${selected || 'System Default'}`,
                });
              }
            } catch (err) {
              console.warn('Error selecting printer:', err);
            }
          },
        },
        {
          label: 'Reset to System Default Printer',
          click: () => {
            appConfig.printerName = '';
            saveConfig(appConfig);
            buildMenu();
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

app.whenReady().then(() => {
  createWindow();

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
