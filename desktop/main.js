const { app, BrowserWindow, Menu, Notification, ipcMain, session, shell } = require('electron');
const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// SPARK_URL points a development run at another copy. An installed app always opens the live site.
const SITE = new URL((!app.isPackaged && process.env.SPARK_URL) || 'https://reach-wheat.vercel.app').origin;
const SCHEME = 'hackutd-spark';
const LOOK_EVERY = 45_000;

let win = null;
let verifier = null; // for the sign-in that is under way
let refreshOnFocus = false;
const live = new Set(); // a notification that is garbage collected stops reacting to clicks

/* What is remembered between runs: whether notifications are on, and the last one seen. */
const file = () => path.join(app.getPath('userData'), 'spark.json');
let saved = { alerts: true, after: null };
const load = () => {
  try {
    saved = { ...saved, ...JSON.parse(fs.readFileSync(file(), 'utf8')) };
  } catch {
    /* first run */
  }
};
const save = (next) => {
  saved = { ...saved, ...next };
  try {
    fs.writeFileSync(file(), JSON.stringify(saved));
  } catch {
    /* only remembered until quit */
  }
};

const parse = (url) => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};
const ours = (url) => parse(url)?.origin === SITE;

function show() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Google doesn't allow signing in inside an app, so that happens in the person's browser. */
function toBrowser(url) {
  const u = parse(url);
  if (!u) return;
  if (u.hostname === 'accounts.google.com' && u.pathname.includes('/oauth2/')) {
    if ((u.searchParams.get('scope') ?? '').includes('gmail.send')) {
      refreshOnFocus = true;
      return void shell.openExternal(`${SITE}/desktop/gmail`);
    }
    verifier = randomBytes(32).toString('base64url');
    return void shell.openExternal(`${SITE}/desktop/login?challenge=${createHash('sha256').update(verifier).digest('base64url')}`);
  }
  if (['https:', 'http:', 'mailto:'].includes(u.protocol)) void shell.openExternal(url);
}

/** The browser came back with a code. Swap it for a session, proving this is the app that asked. */
async function finishSignIn(link) {
  const u = parse(link);
  const code = u?.protocol === `${SCHEME}:` && u.hostname === 'auth' ? u.searchParams.get('code') : null;
  if (!code) return;
  show();
  if (!verifier) return;
  const mine = verifier;
  verifier = null;
  try {
    const res = await session.defaultSession.fetch(`${SITE}/api/desktop/session`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, verifier: mine }),
    });
    await win.loadURL(res.ok ? SITE : `${SITE}/?error=desktop`);
  } catch {
    offline();
  }
}

function open(url) {
  show();
  // Only ever a page of SPARK itself.
  if (typeof url === 'string' && ours(new URL(url, SITE).href)) win.webContents.send('open', url);
}

function notify(note) {
  const n = new Notification({ title: note.title, body: note.body });
  live.add(n);
  n.on('click', () => {
    live.delete(n);
    open(note.url);
  });
  n.on('close', () => live.delete(n));
  n.show();
}

async function look() {
  if (!saved.alerts) return;
  try {
    const res = await session.defaultSession.fetch(`${SITE}/api/push/recent${saved.after ? `?after=${encodeURIComponent(saved.after)}` : ''}`, { credentials: 'include' });
    if (!res.ok) return; // signed out
    const { data } = await res.json();
    if (data.next !== saved.after) save({ after: data.next });
    if (data.notes.length > 3) notify({ title: `${data.notes.length} new in SPARK`, body: data.notes.map((n) => n.title).slice(-3).join(', '), url: '/' });
    else data.notes.forEach(notify);
  } catch {
    /* offline: looked at again next time */
  }
}

const offline = () =>
  win?.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(`<title>SPARK</title><body style="font:16px system-ui;display:grid;place-items:center;height:90vh;text-align:center"><div><p>Can't reach SPARK. Check your internet.</p><p><a href="${SITE}">Try again</a></p></div>`)}`,
  );

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 500,
    title: 'SPARK',
    backgroundColor: '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const stay = (e) => {
    if (ours(e.url)) return;
    e.preventDefault();
    toBrowser(e.url);
  };
  win.webContents.on('will-navigate', stay);
  win.webContents.on('will-redirect', stay);
  win.webContents.setWindowOpenHandler(({ url }) => {
    toBrowser(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-fail-load', (_e, code, _d, url, main) => {
    if (main && code !== -3 && ours(url)) offline(); // -3: stopped on purpose
  });
  win.on('focus', () => {
    void look();
    if (refreshOnFocus) {
      refreshOnFocus = false;
      win.reload();
    }
  });
  // On a Mac, closing the window leaves the app running, so notifications keep coming until Quit.
  win.on('close', (e) => {
    if (process.platform !== 'darwin' || app.quitting) return;
    e.preventDefault();
    win.hide();
  });
  win.on('closed', () => (win = null));
  void win.loadURL(SITE).catch(() => {});
}

const trusted = (e) => ours(e.senderFrame?.url ?? '');
ipcMain.on('badge', (e, n) => trusted(e) && Number.isInteger(n) && n >= 0 && app.setBadgeCount(n));
ipcMain.handle('alerts', (e, on) => {
  if (trusted(e) && typeof on === 'boolean') {
    // Starting again from now, not from everything missed while they were off.
    save({ alerts: on, ...(on && !saved.alerts ? { after: null } : {}) });
    if (on) void look();
  }
  return saved.alerts;
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    const link = argv.find((a) => a.startsWith(`${SCHEME}:`));
    if (link) void finishSignIn(link);
    else show();
  });
  app.on('open-url', (e, url) => {
    e.preventDefault();
    void app.whenReady().then(() => finishSignIn(url));
  });
  app.on('before-quit', () => (app.quitting = true));
  app.on('activate', show);
  app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
  app.setAppUserModelId('co.acmutd.hackutd.spark');
  if (app.isPackaged) app.setAsDefaultProtocolClient(SCHEME);
  void app.whenReady().then(() => {
    load();
    // SPARK asks for nothing like the camera or location, so nothing is granted.
    session.defaultSession.setPermissionRequestHandler((_w, permission, done) => done(permission === 'clipboard-sanitized-write'));
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
        { role: 'editMenu' },
        { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
        { role: 'windowMenu' },
      ]),
    );
    createWindow();
    setInterval(look, LOOK_EVERY);
  });
}
