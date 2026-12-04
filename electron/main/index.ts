import { app, BrowserWindow, dialog, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { AppContext } from './appContext';
import { resolveLogoDataUri } from './printService';
import { registerAllIpcHandlers } from '../ipc/registerHandlers';

app.setName('OnClick');

let mainWindow: BrowserWindow | null = null;
let splashWindow: BrowserWindow | null = null;
let appContext: AppContext | null = null;

function resolveAppRoot(): string {
  // In compiled dist-electron/electron/main/index.js -> ../../../ is project root
  const candidate = path.resolve(__dirname, '..', '..', '..');
  if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
  return app.getAppPath();
}

function resolveIconPath(appRoot: string): string {
  const ico = path.join(appRoot, 'assets', 'icons', 'onClick-billing-app.ico');
  const png = path.join(appRoot, 'assets', 'icons', 'onClick-billing-app.png');
  if (process.platform === 'win32' && fs.existsSync(ico)) return ico;
  if (fs.existsSync(png)) return png;
  return '';
}

function createSplashWindow(appRoot: string): BrowserWindow {
  const logoUri = resolveLogoDataUri(appRoot);
  const win = new BrowserWindow({
    width: 420,
    height: 300,
    frame: false,
    resizable: false,
    center: true,
    backgroundColor: '#FFFFFF',
    show: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    },
  });

  const html = `<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <style>
        body {
          margin: 0; height: 100vh; display: flex; flex-direction: column;
          align-items: center; justify-content: center; background: #FFFFFF;
          color: #111111; font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
          border: 1px solid #E5E7EB; box-sizing: border-box;
        }
        img { width: 140px; height: 140px; object-fit: contain; display: block; margin-bottom: 12px; }
        h1 { margin: 0; font-size: 16px; font-weight: 700; letter-spacing: 0.04em; }
        p { margin: 6px 0 0; font-size: 12px; color: #6B7280; }
      </style>
    </head>
    <body>
      ${logoUri ? `<img src="${logoUri}" alt="OnClick" />` : ''}
      <h1>ONCLICK</h1>
      <p>Initializing offline database &amp; data safety checks...</p>
    </body>
  </html>`;

  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {});
  return win;
}

function createMainWindow(appRoot: string, isDev: boolean): BrowserWindow {
  const iconPath = resolveIconPath(appRoot);
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: '#FFFFFF',
    title: 'OnClick — Billing & Business Management',
    icon: iconPath || undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Strict security: prevent external navigation or popup windows
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (isDev && targetUrl.startsWith('http://localhost:5173')) return;
    if (!isDev && targetUrl.startsWith('file://')) return;
    event.preventDefault();
  });

  if (isDev) {
    const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
    win.loadURL(devUrl);
  } else {
    const indexPath = path.join(appRoot, 'dist-renderer', 'index.html');
    win.loadFile(indexPath);
  }

  return win;
}

function installSecurityHeaders(isDev: boolean): void {
  const csp = isDev
    ? [
        "default-src 'self' http://localhost:5173 ws://localhost:5173",
        "script-src 'self' 'unsafe-inline' http://localhost:5173",
        "style-src 'self' 'unsafe-inline' http://localhost:5173",
        "img-src 'self' data: blob: file: http://localhost:5173",
        "font-src 'self' data:",
        "connect-src 'self' http://localhost:5173 ws://localhost:5173",
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
      ].join('; ')
    : [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: file:",
        "font-src 'self' data:",
        "connect-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "form-action 'self'",
      ].join('; ');

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
        'X-Content-Type-Options': ['nosniff'],
        'X-Frame-Options': ['DENY'],
      },
    });
  });
}

function configureChromiumCache(): void {
  const cacheDir = path.join(app.getPath('userData'), 'ChromiumCache-v2');
  fs.mkdirSync(cacheDir, { recursive: true });
  app.setPath('cache', cacheDir);
}

app.commandLine.appendSwitch('disable-http-cache');
configureChromiumCache();

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const isDev = Boolean(process.env.VITE_DEV_SERVER_URL) && !app.isPackaged;
    const appRoot = resolveAppRoot();

    installSecurityHeaders(isDev);

    if (!process.env.CFP_HEADLESS_TEST) {
      splashWindow = createSplashWindow(appRoot);
    }

    try {
      const preferredUserDataDir = app.getPath('userData');
      const legacyUserDataDir = path.join(app.getPath('appData'), 'code-fusion-projects');
      const legacyDatabaseExists = fs.existsSync(path.join(legacyUserDataDir, 'data', 'code-fusion-projects.sqlite'));
      const userDataOverride = process.env.CFP_USER_DATA_DIR
        || (legacyDatabaseExists ? legacyUserDataDir : preferredUserDataDir);
      appContext = new AppContext({
        userDataDir: userDataOverride,
        appRootDir: appRoot,
      });
      await appContext.initialize();

      registerAllIpcHandlers(appContext, () => mainWindow);
      mainWindow = createMainWindow(appRoot, isDev);

      mainWindow.once('ready-to-show', () => {
        if (splashWindow && !splashWindow.isDestroyed()) {
          splashWindow.close();
          splashWindow = null;
        }
        mainWindow?.show();
        if (!process.env.CFP_HEADLESS_TEST) {
          mainWindow?.maximize();
        }
      });

      mainWindow.on('closed', () => {
        mainWindow = null;
      });
    } catch (err) {
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.close();
        splashWindow = null;
      }
      dialog.showErrorBox(
        'OnClick — Startup Error',
        err instanceof Error ? err.message : 'Unable to start database.'
      );
      app.quit();
    }
  });

  app.on('before-quit', () => {
    appContext?.shutdown();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
