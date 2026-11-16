'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store } = require('./store');
const { createHandlers } = require('./handlers');

const DEV = process.env.VITE_DEV === '1';
let win = null;
let store = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

const host = {
  encrypt: (s) => (safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(s).toString('base64') : 'plain:' + s),
  decrypt: (s) => (s.startsWith('enc:') ? safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')) : s.replace(/^plain:/, '')),
  saveFile: async (name, text) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: name, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, text);
    return r.filePath;
  },
  openPath: (p) => shell.openPath(p),
  get version() { return app.getVersion(); },
};

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#F3F5F8',
    title: 'Recaptcha Solver · Antidetect Browser',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#EEF1F6', symbolColor: '#111827', height: 38 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);

  // The UI is local; never navigate away or open new windows from it.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (!(DEV && url.startsWith('http://localhost:5173'))) e.preventDefault();
  });

  if (DEV) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  store = new Store(app.getPath('userData'));
  const handlers = createHandlers({ store, host });

  ipcMain.handle('invoke', async (_e, channel, payload) => {
    const fn = typeof channel === 'string' ? handlers[channel] : null;
    if (!fn) return { ok: false, error: 'Unknown action' };
    try {
      return { ok: true, data: await fn(payload || {}) };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});
app.on('before-quit', () => { if (store) store.flush(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
