// The desktop app is a window around https://wickstorm.vercel.app/app/, so the trading part is always the newest version.
// The website gets no extra powers here: no Node, no preload script, and it can't leave its own address.
'use strict';
const { app, BrowserWindow, Menu, Notification, dialog, nativeTheme, net, screen, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const SITE = 'https://wickstorm.vercel.app';
const START = `${SITE}/app/`;
const MAC = process.platform === 'darwin';
const WINDOWS = process.platform === 'win32';

app.setAppUserModelId('app.wickstorm.desktop'); // the same id as the shortcuts, so a pinned icon stays Wickstorm's
nativeTheme.themeSource = 'dark';

// ---- What the app remembers: where the window was, and that you saw the first screen ----

const memoryFile = () => path.join(app.getPath('userData'), 'window.json');
let memory = {};
function remember(changes) {
  Object.assign(memory, changes);
  try {
    fs.writeFileSync(memoryFile(), JSON.stringify(memory));
  } catch { /* a full or locked disk: it just won't be remembered */ }
}
function recall() {
  try {
    memory = JSON.parse(fs.readFileSync(memoryFile(), 'utf8')) ?? {};
  } catch {
    memory = {};
  }
}
// The old place, unless that screen is gone or too little of the window would be on it.
function place() {
  const b = memory.bounds;
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return { width: 1440, height: 900 };
  const seen = screen.getAllDisplays().some(({ workArea: w }) =>
    Math.min(b.x + b.width, w.x + w.width) - Math.max(b.x, w.x) > 200 && b.y >= w.y - 10 && b.y < w.y + w.height - 100);
  return seen ? b : { width: b.width, height: b.height };
}

// ---- Safety ----

const parse = url => { try { return new URL(url); } catch { return null; } };
const isApp = url => {
  const u = parse(url);
  return !!u && u.origin === SITE && (u.pathname === '/app' || u.pathname.startsWith('/app/'));
};
const isLocal = url => parse(url)?.protocol === 'file:';
const outside = url => { if (parse(url)?.protocol === 'https:') shell.openExternal(url); };

app.on('web-contents-created', (_, contents) => {
  const guard = event => {
    if (isApp(event.url)) return;
    event.preventDefault();
    outside(event.url);
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  contents.setWindowOpenHandler(({ url }) => {
    outside(url);
    return { action: 'deny' };
  });
  contents.on('will-attach-webview', event => event.preventDefault());
});

// ---- The window ----

let win = null;
const local = name => win.loadFile(path.join(__dirname, 'pages', name));
const openApp = () => win.loadURL(START).catch(() => {}); // did-fail-load shows the offline screen

// The first start: the terms on Mac and Linux, where no installer showed them, and the taskbar tip on Windows.
function begin() {
  if (memory.begun) openApp();
  else local(WINDOWS ? 'tip.html' : 'terms.html');
}

function createWindow() {
  win = new BrowserWindow({
    ...place(), minWidth: 380, minHeight: 520, show: false, backgroundColor: '#000000', title: 'Wickstorm', autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, spellcheck: false },
  });
  if (memory.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', () => remember({ bounds: win.getNormalBounds(), maximized: win.isMaximized() }));
  win.on('closed', () => { win = null; });

  const { webContents: web } = win;
  web.on('page-title-updated', (event, title) => {
    event.preventDefault();
    win.setTitle(!title || title === 'Wickstorm' ? 'Wickstorm' : `${title} - Wickstorm`);
  });
  web.on('did-fail-load', (_, code, text, url, isMain) => {
    if (isMain && code !== -3 && isApp(url)) local('offline.html'); // -3: replaced by another page, not a problem
  });
  web.on('did-navigate', (_, url, status) => { if (isApp(url) && status >= 400) local('offline.html'); });
  // The app's own screens have no power either. Their buttons only change the part after #, and that's read here.
  web.on('did-navigate-in-page', (_, url, isMain) => {
    if (!isMain || !isLocal(url)) return;
    const wish = parse(url).hash;
    if (wish === '#start') {
      remember({ begun: true });
      openApp();
    }
    if (wish === '#retry') openApp();
    if (wish === '#quit') app.quit();
  });
  begin();
}

// ---- Updates ----

const HOURS = 60 * 60 * 1000;
function watchForUpdates() {
  if (!app.isPackaged) return;
  if (MAC) {
    macNews();
    setInterval(macNews, 24 * HOURS);
    return;
  }
  if (!fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.disableWebInstaller = true;
  autoUpdater.on('error', err => console.error('Update check failed:', err.message));
  const check = () => autoUpdater.checkForUpdatesAndNotify({ title: 'A new Wickstorm is ready', body: 'It installs by itself when you close the app.' }).catch(() => {});
  check();
  setInterval(check, 6 * HOURS);
}
// macOS only lets apps replace themselves when they're signed with a paid Apple certificate. So there the app tells you instead.
// The trading part comes from the website and updates by itself everywhere.
let told = '';
async function macNews() {
  try {
    const { version } = await (await net.fetch(`${SITE}/api/downloads`)).json();
    if (!version || version === told || !newer(version, app.getVersion())) return;
    told = version;
    const note = new Notification({ title: `Wickstorm ${version} is out`, body: 'Click to open the download page.' });
    note.on('click', () => shell.openExternal(`${SITE}/`));
    note.show();
  } catch { /* offline: it asks again tomorrow */ }
}
function newer(a, b) {
  const [x, y] = [a, b].map(v => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

function menu() {
  const view = { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] };
  const help = { role: 'help', submenu: [
    ...['Help', 'Terms', 'Privacy'].map(name => ({ label: name, click: () => shell.openExternal(`${SITE}/${name.toLowerCase()}/`) })),
    { type: 'separator' },
    { label: 'About Wickstorm', click: () => dialog.showMessageBox(win, { title: 'Wickstorm', message: `Wickstorm ${app.getVersion()}`, detail: 'A trading simulator with play money. Prices are made up.\nCharts by TradingView.' }) },
  ] };
  Menu.setApplicationMenu(Menu.buildFromTemplate([...(MAC ? [{ role: 'appMenu' }] : [{ role: 'fileMenu' }]), { role: 'editMenu' }, view, { role: 'windowMenu' }, help]));
}

// ---- Start: only one copy at a time ----

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!win) return createWindow();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  app.on('window-all-closed', () => { if (!MAC) app.quit(); });
  app.on('activate', () => { if (!win) createWindow(); });
  app.whenReady().then(() => {
    // The site may go full screen. Camera, microphone, location, notifications and the rest are always refused.
    const allowed = (permission, url) => permission === 'fullscreen' && isApp(url);
    session.defaultSession.setPermissionRequestHandler((_, permission, answer, details) => answer(allowed(permission, details.requestingUrl)));
    session.defaultSession.setPermissionCheckHandler((_, permission, origin) => permission === 'fullscreen' && parse(origin)?.origin === SITE);
    // The only file the site hands out is your account.
    session.defaultSession.on('will-download', (_, item) => item.setSaveDialogOptions({ title: 'Save your account', defaultPath: item.getFilename(), filters: [{ name: 'Wickstorm account', extensions: ['json'] }] }));
    recall();
    menu();
    createWindow();
    watchForUpdates();
  });
}
