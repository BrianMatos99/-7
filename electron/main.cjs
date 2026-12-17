const { app, BrowserWindow, ipcMain, Menu, net, session, shell } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');

const PREFERRED_PORT = 43123;
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const AUTH_PARTITION = 'persist:ideal-auth';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};

if (process.env.PORTABLE_EXECUTABLE_DIR) {
  try {
    const portableDataDir = path.join(
      process.env.PORTABLE_EXECUTABLE_DIR,
      'IdealOtica-Dados'
    );
    fs.mkdirSync(portableDataDir, { recursive: true });
    app.setPath('userData', portableDataDir);
  } catch {
    // Fallback to default userData when launched from a read-only folder
  }
}

let mainWindow = null;
let staticServer = null;
let authProtocolRegistered = false;

function loadAuthDomain() {
  try {
    const raw = fs.readFileSync(
      path.resolve(__dirname, '..', 'firebase-applet-config.json'),
      'utf8'
    );
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.authDomain === 'string' && parsed.authDomain.trim()) {
      return parsed.authDomain.trim();
    }
  } catch {
    // ignore
  }
  return '';
}

function resolveDistFile(pathname) {
  let decodedPath = '/';
  try {
    decodedPath = decodeURIComponent(pathname || '/');
  } catch {
    decodedPath = '/';
  }

  const safeRelative = decodedPath.replace(/^\/+/, '');
  let filePath = path.resolve(DIST_DIR, safeRelative || 'index.html');

  if (filePath !== DIST_DIR && !filePath.startsWith(DIST_DIR + path.sep)) {
    return null;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  return filePath;
}

function isAllowedAuthPopup(targetUrl) {
  if (!targetUrl || targetUrl === 'about:blank') return true;
  try {
    const parsed = new URL(targetUrl);
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return true;
    }
    if (parsed.protocol !== 'https:') return false;
    return (
      parsed.hostname === 'accounts.google.com' ||
      parsed.hostname.endsWith('.google.com') ||
      parsed.hostname.endsWith('.firebaseapp.com') ||
      parsed.hostname.endsWith('.web.app') ||
      parsed.hostname.endsWith('.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

function ensureAuthBridgeProtocol(authSession, authDomain) {
  if (authProtocolRegistered || !authDomain) return;
  authProtocolRegistered = true;

  authSession.protocol.handle('https', async (request) => {
    try {
      const parsed = new URL(request.url);
      if (parsed.hostname === authDomain && !parsed.pathname.startsWith('/__/')) {
        const filePath = resolveDistFile(parsed.pathname);
        if (!filePath) {
          return new Response('Forbidden', { status: 403 });
        }
        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        const data = fs.readFileSync(filePath);
        return new Response(data, {
          status: 200,
          headers: { 'content-type': contentType },
        });
      }
    } catch {
      // fall through to network fetch
    }

    if (typeof authSession.fetch === 'function') {
      return authSession.fetch(request, { bypassCustomProtocolHandlers: true });
    }
    return net.fetch(request, { bypassCustomProtocolHandlers: true });
  });
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const requestPath = (req.url || '/').split('?')[0];
      const filePath = resolveDistFile(requestPath);

      if (!filePath) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      fs.readFile(filePath, (err, content) => {
        if (err) {
          res.writeHead(500);
          res.end('Erro ao carregar arquivo do sistema.');
          return;
        }
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(content);
      });
    });

    const listenOnPort = (port) => {
      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && port !== 0) {
          listenOnPort(0);
          return;
        }
        reject(err);
      });

      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        staticServer = server;
        resolve(`http://localhost:${addr.port}`);
      });
    };

    listenOnPort(PREFERRED_PORT);
  });
}

ipcMain.handle('ideal:google-signin', () => {
  const authDomain = loadAuthDomain();
  if (!authDomain) {
    return { error: 'Configuração authDomain do Firebase não encontrada.' };
  }

  const authSession = session.fromPartition(AUTH_PARTITION);
  ensureAuthBridgeProtocol(authSession, authDomain);

  return new Promise((resolve) => {
    let settled = false;
    const authWindow = new BrowserWindow({
      width: 520,
      height: 680,
      parent: mainWindow || undefined,
      modal: Boolean(mainWindow),
      title: 'Entrar com Google — IDEAL ÓTICA',
      backgroundColor: '#0A0B0D',
      autoHideMenuBar: true,
      webPreferences: {
        partition: AUTH_PARTITION,
        preload: path.join(__dirname, 'auth-bridge-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    const cleanup = () => {
      ipcMain.removeListener('ideal:google-auth-complete', onComplete);
      ipcMain.removeListener('ideal:google-auth-fail', onFail);
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!authWindow.isDestroyed()) {
        authWindow.close();
      }
      resolve(result);
    };

    const onComplete = (_event, payload) => {
      finish({
        idToken: payload && typeof payload.idToken === 'string' ? payload.idToken : '',
        accessToken:
          payload && typeof payload.accessToken === 'string' ? payload.accessToken : '',
      });
    };

    const onFail = (_event, message) => {
      finish({
        error: typeof message === 'string' && message ? message : 'Falha ao autenticar com Google.',
      });
    };

    ipcMain.on('ideal:google-auth-complete', onComplete);
    ipcMain.on('ideal:google-auth-fail', onFail);

    authWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowedAuthPopup(url)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 680,
            autoHideMenuBar: true,
            backgroundColor: '#0A0B0D',
            webPreferences: {
              partition: AUTH_PARTITION,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          },
        };
      }
      return { action: 'deny' };
    });

    authWindow.on('closed', () => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve({ cancelled: true });
      }
    });

    authWindow
      .loadURL(`https://${authDomain}/?ideal_auth_bridge=1`)
      .catch((err) => {
        finish({ error: err instanceof Error ? err.message : String(err) });
      });
  });
});

async function createMainWindow() {
  const baseUrl = await startStaticServer();
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    title: 'IDEAL ÓTICA — Gestão Óptica',
    backgroundColor: '#0A0B0D',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedAuthPopup(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          backgroundColor: '#0A0B0D',
        },
      };
    }

    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(baseUrl);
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

  app.whenReady().then(() => {
    createMainWindow().catch((err) => {
      console.error('Falha ao iniciar IDEAL ÓTICA Desktop:', err);
      app.quit();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('will-quit', () => {
    if (staticServer) {
      staticServer.close();
      staticServer = null;
    }
  });
}
