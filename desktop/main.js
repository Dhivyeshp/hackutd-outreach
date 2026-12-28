const { app, BrowserWindow, Menu, Notification, clipboard, dialog, ipcMain, session, shell } = require('electron');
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

/* What is remembered between runs: whether notifications are on and make a sound, and the last one seen. */
const file = () => path.join(app.getPath('userData'), 'spark.json');
let saved = { alerts: true, sound: true, after: null };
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
// A blob: address carries SPARK's origin too, but it is a file and not a page.
const isBlob = (url) => /^blob:/i.test(url);
const ours = (url) => !isBlob(url) && parse(url)?.origin === SITE;
/** A picture attached to an email. Only the app is let in to see it, so it can't open in the browser. */
const isPicture = (url) => ours(url) && /^\/api\/(mail|shared|contacts)\/[\w-]+\/picture$/.test(parse(url).pathname);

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

const SOUND = 'spark-notify.wav';
/**
 * Plays our own sound and says whether that worked. Only for Windows, which can't play an app's own file with a notification.
 * A Mac finds the file inside the app and plays it itself, so Focus and its volume count.
 */
async function play() {
  try {
    const wav = `data:audio/wav;base64,${fs.readFileSync(path.join(__dirname, SOUND)).toString('base64')}`;
    const played = win.webContents.executeJavaScript(`new Audio(${JSON.stringify(wav)}).play().then(() => true)`, true);
    return await Promise.race([played, new Promise((done) => setTimeout(done, 2_000, false))]);
  } catch {
    return false;
  }
}

/** One sound, however many arrive together. */
async function notify(note, quiet = false) {
  const mac = process.platform === 'darwin';
  // If ours can't be played, the computer's own sound still is.
  const silent = quiet || !saved.sound || (!mac && (await play()));
  const n = new Notification({ title: note.title, body: note.body, silent, ...(mac && !silent ? { sound: SOUND } : {}) });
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
    if (data.notes.length > 3) void notify({ title: `${data.notes.length} new in SPARK`, body: data.notes.map((n) => n.title).slice(-3).join(', '), url: '/' });
    else data.notes.forEach((n, i) => void notify(n, i > 0));
  } catch {
    /* offline: looked at again next time */
  }
}

const offline = () =>
  win?.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(`<title>SPARK</title><body style="font:16px system-ui;display:grid;place-items:center;height:90vh;text-align:center"><div><p>Can't reach SPARK. Check your internet.</p><p><a href="${SITE}">Try again</a></p></div>`)}`,
  );

/** What a right-click offers. Also inside the frame an email is shown in, which can't run a menu of its own. */
function rightClick(contents, p) {
  const { canCut, canCopy, canPaste, canSelectAll } = p.editFlags;
  const link = parse(p.linkURL);
  const picture = p.mediaType === 'image' && p.srcURL;
  const groups = [
    p.misspelledWord && [
      ...p.dictionarySuggestions.map((word) => ({ label: word.replace(/&/g, '&&'), click: () => contents.replaceMisspelling(word) })),
      ...(p.dictionarySuggestions.length ? [] : [{ label: 'No suggestions', enabled: false }]),
      { label: 'Add to dictionary', click: () => contents.session.addWordToSpellCheckerDictionary(p.misspelledWord) },
    ],
    link && ['https:', 'http:'].includes(link.protocol) && [{ label: 'Copy link address', click: () => void clipboard.writeText(p.linkURL) }],
    link?.protocol === 'mailto:' && [{ label: 'Copy email address', click: () => void clipboard.writeText(decodeURIComponent(link.pathname)) }],
    picture && [
      { label: 'Copy picture', enabled: p.hasImageContents, click: () => contents.copyImageAt(p.x, p.y) },
      { label: 'Save picture…', click: () => contents.downloadURL(p.srcURL) },
    ],
    p.isEditable
      ? [
          { label: 'Cut', role: 'cut', enabled: canCut },
          { label: 'Copy', role: 'copy', enabled: canCopy },
          { label: 'Paste', role: 'paste', enabled: canPaste },
          { label: 'Select all', role: 'selectAll', enabled: canSelectAll },
        ]
      : [
          ...(p.selectionText.trim() ? [{ label: 'Copy', role: 'copy' }] : []),
          // In an email this picks that email. Anywhere else it would pick every button and menu too.
          ...(p.frame?.parent ? [{ label: 'Select all', role: 'selectAll' }] : []),
        ],
  ].filter((g) => g && g.length);
  if (!groups.length) return;
  Menu.buildFromTemplate(groups.flatMap((g, i) => (i ? [{ type: 'separator' }, ...g] : g))).popup({ window: BrowserWindow.fromWebContents(contents) ?? undefined, frame: p.frame ?? undefined });
}

/** An open conversation prints itself, without the menus around it. Anything else prints as it looks. */
async function print() {
  const from = BrowserWindow.getFocusedWindow() ?? win;
  if (!from) return;
  const ask = "!window.dispatchEvent(new Event('spark:print', { cancelable: true }))"; // PrintButton.tsx in reach/
  const taken = from === win && ours(from.webContents.getURL()) && (await from.webContents.executeJavaScript(ask).catch(() => false));
  if (!taken && !from.isDestroyed()) from.webContents.print({}, () => {});
}

/** Files ask where to save, which Electron does by itself. All that's left is to say so when one doesn't arrive. */
function onDownload(_e, item) {
  item.once('done', (_done, state) => {
    if (state === 'interrupted') void dialog.showMessageBox({ type: 'error', message: `Couldn't download ${item.getFilename()}`, detail: 'Check your internet and try again.' });
  });
}

/** Rules for every window: only SPARK's own pages open inside it, files get saved, the rest goes to the browser. */
function guard(contents) {
  const elsewhere = (url) => (isBlob(url) ? contents.downloadURL(url) : toBrowser(url));
  const stay = (e) => {
    if (ours(e.url)) return;
    e.preventDefault();
    elsewhere(e.url);
  };
  contents.on('will-navigate', stay);
  contents.on('will-redirect', stay);
  contents.setWindowOpenHandler(({ url }) => {
    if (isPicture(url)) return { action: 'allow', overrideBrowserWindowOptions: { width: 900, height: 700, title: 'Picture', autoHideMenuBar: true, webPreferences: { preload: undefined } } };
    elsewhere(url);
    return { action: 'deny' };
  });
  contents.on('did-create-window', (child) => guard(child.webContents));
  contents.on('context-menu', (_e, params) => rightClick(contents, params));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 500,
    title: 'SPARK',
    backgroundColor: '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  guard(win.webContents);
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
    session.defaultSession.on('will-download', onDownload);
    // Emails here are in English, whatever language the computer is in. A Mac works the language out by itself.
    const languages = session.defaultSession.getSpellCheckerLanguages();
    if (process.platform !== 'darwin' && !languages.some((l) => l.startsWith('en'))) session.defaultSession.setSpellCheckerLanguages([...languages, 'en-US']);
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
        { label: 'File', submenu: [{ label: 'Print…', accelerator: 'CmdOrCtrl+P', click: () => void print() }, { type: 'separator' }, { role: process.platform === 'darwin' ? 'close' : 'quit' }] },
        { role: 'editMenu' },
        { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { label: 'Notification sound', type: 'checkbox', checked: saved.sound, click: (item) => { save({ sound: item.checked }); if (item.checked) void play(); } }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
        { role: 'windowMenu' },
      ]),
    );
    createWindow();
    setInterval(look, LOOK_EVERY);
  });
}
