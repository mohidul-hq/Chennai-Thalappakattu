const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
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

// 2. Essential Chromium flags for POS kiosk printing and stability
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('kiosk-printing');
app.commandLine.appendSwitch('disable-http-cache');

let mainWindow = null;
let serverProcess = null;

function formatAppUrl(inputUrl) {
  let u = (inputUrl || '').trim();
  if (!u) return 'http://localhost:3000/admin';
  if (!u.startsWith('http://') && !u.startsWith('https://')) {
    u = 'http://' + u;
  }
  try {
    const parsed = new URL(u);
    if (parsed.pathname === '/' || parsed.pathname === '') {
      parsed.pathname = '/admin';
    }
    return parsed.toString();
  } catch {
    return 'http://localhost:3000/admin';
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
    url: 'http://localhost:3000/admin',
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
    mainWindow.loadURL(formatted);
  }
});

function isServerListening(urlStr) {
  return new Promise((resolve) => {
    try {
      const u = new URL(urlStr);
      const req = http.request(
        {
          hostname: u.hostname,
          port: u.port || (u.protocol === 'https:' ? 443 : 80),
          path: '/',
          method: 'HEAD',
          timeout: 1500,
        },
        (res) => {
          resolve(true);
        }
      );
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.end();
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

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 1024,
    minHeight: 700,
    title: 'Hotel POS - Desktop Client',
    backgroundColor: '#090d16',
    show: true, // Always show immediately so the user sees the window right away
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

  const targetUrl = formatAppUrl(appConfig.url || 'http://localhost:3000/admin');

  // If already configured and saved from previous session, load directly without showing connection screen!
  if (appConfig.configured) {
    mainWindow.loadURL(targetUrl).catch((err) => {
      console.warn('Configured server URL unreachable, falling back to connection screen:', err.message);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadFile(path.join(__dirname, 'loading.html'));
      }
    });
  } else {
    // First time launch: test if detected/default server is active, else show connection screen
    (async () => {
      const online = await isServerListening(targetUrl);
      if (online) {
        appConfig.configured = true;
        saveConfig(appConfig);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(targetUrl);
        }
      } else {
        if (appConfig.autoStartLocalServer && (targetUrl.includes('localhost') || targetUrl.includes('127.0.0.1'))) {
          tryStartLocalServer();
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadFile(path.join(__dirname, 'loading.html'));
        }
      }
    })();
  }

  // Persist visited server address so it connects directly on subsequent launches
  mainWindow.webContents.on('did-navigate', (event, newUrl) => {
    if (newUrl && (newUrl.startsWith('http://') || newUrl.startsWith('https://')) && !newUrl.includes('loading.html')) {
      appConfig.url = newUrl;
      appConfig.configured = true;
      saveConfig(appConfig);
    }
  });

  // Handle navigation errors safely without infinite recursion
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    // Ignore aborted navigation requests (code -3)
    if (errorCode === -3) return;
    if (validatedURL && validatedURL.includes('loading.html')) return;

    console.warn(`Navigation error on ${validatedURL} (${errorCode}): ${errorDescription}`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadFile(path.join(__dirname, 'loading.html'));
    }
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

function buildMenu() {
  let baseOrigin = 'http://localhost:3000';
  try {
    baseOrigin = new URL(appConfig.url || 'http://localhost:3000').origin;
  } catch {}

  const template = [
    {
      label: 'Navigation',
      submenu: [
        {
          label: 'Admin Dashboard',
          accelerator: 'CmdOrCtrl+1',
          click: () => loadAppUrl(`${baseOrigin}/admin`),
        },
        {
          label: 'POS Billing Counter',
          accelerator: 'CmdOrCtrl+2',
          click: () => loadAppUrl(`${baseOrigin}/admin/pos`),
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
          label: 'Thermal Printer Status',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Thermal Printer Status',
              message: 'Silent Kiosk Printing: ACTIVE',
              detail: 'All receipt and KOT print commands will be dispatched instantly to your default Windows thermal printer with zero popup dialogs.',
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
