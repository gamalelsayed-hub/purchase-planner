'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { readWorkbook, writeWorkbook } = require('./xlsxio');
const { readPdfTable } = require('./pdftable');

let win;
const machine = os.hostname();
// مجلد ثابت لبيانات البرنامج على الجهاز: %APPDATA%\\PurchasePlanner
app.setName('PurchasePlanner');
app.setPath('userData', path.join(app.getPath('appData'), 'PurchasePlanner'));
if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

// ---------- الإعدادات المحلية للجهاز (مكان البيانات ومجلد التحديثات) ----------
const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
const defaultDataDir = () => path.join(app.getPath('userData'), 'data');
function readCfg() {
  try { return JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch (e) { return {}; }
}
function writeCfg(c) { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(cfgFile(), JSON.stringify(c, null, 2)); }
const dataDir = () => readCfg().dataDir || defaultDataDir();
const dataFile = () => path.join(dataDir(), 'data.json');
const lockFile = () => path.join(dataDir(), 'data.lock');
// النسخ الاحتياطية محلية على الجهاز (لا تُزحم الدرايف)
const backupDir = () => path.join(app.getPath('userData'), 'backups');

function ensureDirs() {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.mkdirSync(backupDir(), { recursive: true });
}
function mtime(f) { try { return fs.statSync(f).mtimeMs; } catch (e) { return 0; } }

function dailyBackup() {
  try {
    if (!fs.existsSync(dataFile())) return;
    const day = new Date().toISOString().slice(0, 10);
    const target = path.join(backupDir(), `data-${day}.json`);
    if (!fs.existsSync(target)) fs.copyFileSync(dataFile(), target);
    const files = fs.readdirSync(backupDir()).filter(f => /^data-\d{4}-\d{2}-\d{2}.*\.json$/.test(f)).sort();
    while (files.length > 60) fs.unlinkSync(path.join(backupDir(), files.shift()));
  } catch (e) { console.error('backup failed', e); }
}

// ---------- قفل التعديل ----------
const LOCK_STALE_MS = 5 * 60 * 1000;
let lockHeld = null; // { user, name }
let heartbeat = null;
let lastMtime = 0;

function readLock() {
  try { return JSON.parse(fs.readFileSync(lockFile(), 'utf8')); } catch (e) { return null; }
}
function lockIsMine(l) { return l && lockHeld && l.machine === machine && l.user === lockHeld.user && l.pid === process.pid; }
function writeLock() {
  const l = { user: lockHeld.user, name: lockHeld.name, machine, pid: process.pid, since: lockHeld.since, at: new Date().toISOString() };
  fs.writeFileSync(lockFile(), JSON.stringify(l));
}
function releaseLock() {
  clearInterval(heartbeat); heartbeat = null;
  try { const l = readLock(); if (lockIsMine(l)) fs.unlinkSync(lockFile()); } catch (e) { /* */ }
  lockHeld = null;
}

let quittingForUpdate = false;
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700,
    title: 'نظام تخطيط المشتريات',
    backgroundColor: '#f5f6f8',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  const menu = Menu.buildFromTemplate([
    { label: 'ملف', submenu: [{ role: 'reload', label: 'إعادة تحميل' }, { type: 'separator' }, { role: 'quit', label: 'خروج' }] },
    { label: 'عرض', submenu: [{ role: 'zoomIn', label: 'تكبير' }, { role: 'zoomOut', label: 'تصغير' }, { role: 'resetZoom', label: 'الحجم الافتراضي' }, { role: 'togglefullscreen', label: 'ملء الشاشة' }, { type: 'separator' }, { role: 'toggleDevTools', label: 'أدوات المطور' }] }
  ]);
  Menu.setApplicationMenu(menu);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // قبل الإغلاق: نطلب من الواجهة تحفظ آخر تعديل (الحفظ مؤجَّل ثانية عشان ما يكتب الملف مع كل ضغطة)
  let allowClose = false;
  win.on('close', e => {
    if (allowClose || quittingForUpdate || win.webContents.isCrashed()) return;
    e.preventDefault();
    const done = () => { if (allowClose) return; allowClose = true; if (!win.isDestroyed()) win.close(); };
    ipcMain.once('app:flushed', done);
    setTimeout(done, 4000);
    win.webContents.send('app:flush');
  });
}

app.whenReady().then(() => {
  try { ensureDirs(); } catch (e) { /* المجلد المشترك غير متاح — الواجهة تعرض الخطأ */ }
  dailyBackup();
  createWindow();
});
app.on('before-quit', releaseLock);
app.on('window-all-closed', () => { releaseLock(); app.quit(); });

// ---------- الإعدادات ----------
ipcMain.handle('cfg:get', async () => {
  const dir = dataDir();
  let reachable = true;
  try { fs.mkdirSync(dir, { recursive: true }); fs.accessSync(dir, fs.constants.W_OK); } catch (e) { reachable = false; }
  return { dataDir: dir, defaultDataDir: defaultDataDir(), isDefault: !readCfg().dataDir, machine, version: app.getVersion(), reachable, backupDir: backupDir() };
});
ipcMain.handle('cfg:chooseDir', async (_e, title) => {
  const r = await dialog.showOpenDialog(win, { title, properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const dir = r.filePaths[0];
  return { dir, hasData: fs.existsSync(path.join(dir, 'data.json')) };
});
// mode: 'use' = استخدام بيانات المجلد كما هي ، 'copy' = نسخ البيانات الحالية للمجلد ، 'default' = الرجوع للمجلد المحلي
ipcMain.handle('cfg:setDataDir', async (_e, dir, mode) => {
  const old = dataFile();
  releaseLock();
  const c = readCfg();
  if (mode === 'default') delete c.dataDir; else c.dataDir = dir;
  writeCfg(c);
  ensureDirs();
  if (mode === 'copy' && fs.existsSync(old) && old !== dataFile()) {
    if (fs.existsSync(dataFile())) fs.copyFileSync(dataFile(), path.join(backupDir(), `data-replaced-${Date.now()}.json`));
    fs.copyFileSync(old, dataFile());
  }
  return true;
});

// ---------- قاعدة البيانات ----------
ipcMain.handle('db:load', async () => {
  ensureDirs();
  if (!fs.existsSync(dataFile())) { lastMtime = 0; return { json: null, mtime: 0 }; }
  const json = fs.readFileSync(dataFile(), 'utf8');
  lastMtime = mtime(dataFile());
  return { json, mtime: lastMtime };
});
ipcMain.handle('db:stat', async () => ({ mtime: mtime(dataFile()), lock: readLock() }));
ipcMain.handle('db:save', async (_e, json, opts = {}) => {
  ensureDirs();
  if (!opts.force) {
    if (!lockHeld) return { ok: false, reason: 'readonly' };
    const l = readLock();
    if (l && !lockIsMine(l)) return { ok: false, reason: 'lockLost', lock: l };
    const m = mtime(dataFile());
    if (lastMtime && m && Math.abs(m - lastMtime) > 1) return { ok: false, reason: 'changed' };
  }
  const tmp = dataFile() + '.tmp';
  await fs.promises.writeFile(tmp, json, 'utf8');
  await fs.promises.rename(tmp, dataFile());
  lastMtime = mtime(dataFile());
  return { ok: true, mtime: lastMtime };
});
ipcMain.handle('db:snapshot', async (_e, label) => {
  ensureDirs();
  if (!fs.existsSync(dataFile())) return false;
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  fs.copyFileSync(dataFile(), path.join(backupDir(), `data-${ts.slice(0, 10)}-${ts.slice(11)}-${(label || 'snap').replace(/[^\w-]/g, '')}.json`));
  return true;
});

// ---------- القفل ----------
ipcMain.handle('lock:acquire', async (_e, user, name) => {
  ensureDirs();
  const l = readLock();
  const stale = !l || (Date.now() - new Date(l.at).getTime() > LOCK_STALE_MS);
  const sameSession = l && l.machine === machine && l.pid === process.pid;
  if (!l || stale || sameSession) {
    lockHeld = { user, name, since: new Date().toISOString() };
    writeLock();
    clearInterval(heartbeat);
    heartbeat = setInterval(() => {
      try {
        const cur = readLock();
        if (cur && !lockIsMine(cur)) { clearInterval(heartbeat); lockHeld = null; if (win) win.webContents.send('lock:lost', cur); return; }
        writeLock();
      } catch (e) { /* الدرايف غير متاح مؤقتًا */ }
    }, 60 * 1000);
    lastMtime = mtime(dataFile());
    return { ok: true };
  }
  return { ok: false, holder: l };
});
ipcMain.handle('lock:release', async () => { releaseLock(); return true; });

// ---------- التحديثات ----------
// التحديثات من GitHub: كل رفع على main يبني ملف التثبيت (GitHub Actions) وينشره كإصدار build-N.
// نفحص مستودع الكود (إذا كان عامًا) ومستودع التنزيلات (إذا وُجد) ونأخذ الأحدث — نفس طريقة برنامج المطابقة.
const REPO = 'gamalelsayed-hub/purchase-planner';
const RELEASES_REPO = 'gamalelsayed-hub/purchase-planner-releases';
const BUILD = (() => { const m = String(app.getVersion()).match(/(\d+)$/); return m ? +m[1] : 0; })();
let latestRelease = null;
const buildOf = d => { const m = String((d && d.tag_name) || '').match(/(\d+)$/); return m ? +m[1] : 0; };
async function fetchRepo(repo) {
  const r = await net.fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PurchasePlanner' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('GitHub ' + r.status);
  return r.json();
}
// طريقة بديلة بدون حد طلبات: صفحة releases/latest تحوّل لرابط آخر إصدار (build-N)
async function fetchLatestByRedirect(repo) {
  const r = await net.fetch(`https://github.com/${repo}/releases/latest`, { redirect: 'manual', headers: { 'User-Agent': 'PurchasePlanner' } });
  const loc = r.headers.get('location') || '';
  const m = loc.match(/\/releases\/tag\/([^/?#]+)/);
  if (!m) return null;
  return { tag_name: decodeURIComponent(m[1]), name: decodeURIComponent(m[1]), body: '', html_url: loc,
    assets: [{ name: 'PurchasePlanner-Setup.exe', browser_download_url: `https://github.com/${repo}/releases/latest/download/PurchasePlanner-Setup.exe`, size: 0 }] };
}
async function fetchLatest() {
  // المستودع العام أولًا (طلب واحد)، ومستودع التنزيلات فقط إذا ما فيه إصدارات
  for (const repo of [REPO, RELEASES_REPO]) {
    try {
      const d = await fetchRepo(repo);
      if (d && buildOf(d)) return d;
    } catch (e) {
      // 403/429 = تجاوز حد الطلبات أو مستودع خاص ← الطريقة البديلة
      try { const d = await fetchLatestByRedirect(repo); if (d && buildOf(d)) return d; } catch (e2) { /* */ }
      if (repo === RELEASES_REPO) throw e;
    }
  }
  return null;
}
ipcMain.handle('update:check', async () => {
  const current = app.getVersion();
  let data;
  try { data = await fetchLatest(); } catch (e) { return { ok: false, reason: 'network', error: e.message, current, page: `https://github.com/${REPO}/releases` }; }
  if (!data) return { ok: false, reason: 'noRelease', current, page: `https://github.com/${REPO}/releases` };
  const m = String(data.tag_name || '').match(/(\d+)$/);
  const latestBuild = m ? +m[1] : 0;
  const asset = (data.assets || []).find(a => /\.exe$/i.test(a.name || ''));
  latestRelease = { build: latestBuild, url: asset ? asset.browser_download_url : null, name: asset ? asset.name : '', size: asset ? asset.size : 0 };
  return {
    ok: true, current, build: BUILD, latest: latestBuild, title: data.name || data.tag_name, notes: (data.body || '').split(/\r?\n/).filter(l => !/^(Co-Authored-By|Claude-Session):/i.test(l.trim())).join('\n').trim(), date: (data.published_at || '').slice(0, 10),
    newer: BUILD > 0 && latestBuild > BUILD, dev: BUILD === 0, installerExists: !!latestRelease.url, page: data.html_url
  };
});
ipcMain.handle('update:install', async () => {
  if (!latestRelease || !latestRelease.url) return { ok: false, error: 'لا يوجد ملف تثبيت' };
  const local = path.join(app.getPath('temp'), latestRelease.name || 'PurchasePlanner-Setup.exe');
  const r = await net.fetch(latestRelease.url);
  if (!r.ok) return { ok: false, error: 'تعذر التنزيل ' + r.status };
  const total = +r.headers.get('content-length') || latestRelease.size || 0;
  const reader = r.body.getReader();
  const out = fs.createWriteStream(local);
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    out.write(Buffer.from(value));
    if (win && total) win.webContents.send('update:progress', Math.round(got / total * 100));
  }
  await new Promise(res => out.end(res));
  releaseLock();
  // الواجهة حفظت قبل ما تطلب التحديث. نقفل البرنامج بالكامل أول، وبعد 3 ثواني يشتغل المثبّت (عشان ما يلقى البرنامج شغال ويقول «لم يتمكن من إغلاق PurchasePlanner»)
  if (process.platform === 'win32') {
    try {
      const { spawn } = require('child_process');
      spawn('cmd.exe', ['/d', '/s', '/c', `"ping 127.0.0.1 -n 4 >nul & start "" "${local}""`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
      quittingForUpdate = true;
      setTimeout(() => app.exit(0), 300);
      return { ok: true };
    } catch (e) { /* نرجع للطريقة العادية */ }
  }
  const err = await shell.openPath(local);
  if (err) return { ok: false, error: err };
  quittingForUpdate = true;
  setTimeout(() => app.quit(), 1500);
  return { ok: true };
});
ipcMain.handle('app:openUrl', async (_e, url) => { if (/^https:\/\/github\.com\//.test(url)) shell.openExternal(url); });
// صفحات تتبع الشحنات: مواقع الخطوط الملاحية المعروفة فقط
ipcMain.handle('app:openTrack', async (_e, url) => {
  // روابط الخطوط تقدر تضيفها من الإعدادات ← أي رابط https يفتح في المتصفح
  try { const u = new URL(url); if (u.protocol === 'https:') { shell.openExternal(u.toString()); return true; } } catch (e) { /* */ }
  return false;
});

// ---------- مرفقات أوامر الشراء ----------
// تنحفظ في مجلد البيانات (attachments/<رقم الأمر>/) — إذا كان المجلد على الدرايف يشوفها كل المستخدمين
const safeName = x => String(x).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 120);
const attachDir = no => path.join(dataDir(), 'attachments', safeName(no));
ipcMain.handle('attach:add', async (_e, no) => {
  const r = await dialog.showOpenDialog(win, { title: 'إرفاق ملفات لأمر الشراء ' + no, properties: ['openFile', 'multiSelections'], filters: [{ name: 'كل الملفات', extensions: ['*'] }, { name: 'PDF / صور', extensions: ['pdf', 'jpg', 'jpeg', 'png'] }] });
  if (r.canceled || !r.filePaths.length) return [];
  const dir = attachDir(no);
  fs.mkdirSync(dir, { recursive: true });
  const out = [];
  for (const f of r.filePaths) {
    const st = fs.statSync(f);
    const stored = Date.now() + '-' + safeName(path.basename(f));
    fs.copyFileSync(f, path.join(dir, stored));
    out.push({ name: path.basename(f), file: stored, size: st.size });
  }
  return out;
});
ipcMain.handle('attach:open', async (_e, no, file) => {
  const p = path.join(attachDir(no), safeName(file));
  if (!fs.existsSync(p)) return 'الملف غير موجود (ربما الدرايف لسه ما زامن): ' + p;
  return shell.openPath(p);
});
ipcMain.handle('attach:remove', async (_e, no, file) => {
  const p = path.join(attachDir(no), safeName(file));
  try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (e) { return false; }
  return true;
});
ipcMain.handle('attach:folder', async (_e, no) => { const d = attachDir(no); fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });

// ---------- ملفات ----------
ipcMain.handle('file:openExcel', async (_e, opts = {}) => {
  const r = await dialog.showOpenDialog(win, {
    title: opts.title || 'اختر ملف Excel',
    properties: ['openFile'],
    filters: [{ name: 'Excel / PDF', extensions: ['xlsx', 'xls', 'xlsm', 'csv', 'pdf'] }, { name: 'Excel', extensions: ['xlsx', 'xls', 'xlsm', 'csv'] }, { name: 'PDF', extensions: ['pdf'] }]
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const file = r.filePaths[0];
  // PDF نصّي (تقرير من النظام): نقرأ الجدول من مواضع الكلمات
  const wb = /\.pdf$/i.test(file) ? await readPdfTable(fs.readFileSync(file)) : await readWorkbook(file, opts);
  if (/\.pdf$/i.test(file) && !wb.sheets[0].rows.length) throw new Error('ما قدرت أقرأ جدول من ملف PDF — تأكد أنه تقرير نصّي وليس صورة ممسوحة');
  return { file, name: path.basename(file), sheets: wb.sheets };
});
// اختيار أكثر من ملف مرة وحدة (التحديث الشامل) — كل ملف يُقرأ لحاله، والخطأ في ملف ما يوقف الباقي
ipcMain.handle('file:openMany', async (_e, opts = {}) => {
  const r = await dialog.showOpenDialog(win, {
    title: opts.title || 'اختر الملفات',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Excel / PDF', extensions: ['xlsx', 'xls', 'xlsm', 'csv', 'pdf'] }]
  });
  if (r.canceled || !r.filePaths.length) return null;
  const out = [];
  for (const file of r.filePaths) {
    try {
      const wb = /\.pdf$/i.test(file) ? await readPdfTable(fs.readFileSync(file)) : await readWorkbook(file, opts);
      out.push({ file, name: path.basename(file), sheets: wb.sheets });
    } catch (e) { out.push({ file, name: path.basename(file), sheets: [], error: e.message }); }
  }
  return out;
});
ipcMain.handle('file:saveExcel', async (_e, spec, defaultName) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'حفظ ملف Excel',
    defaultPath: path.join(app.getPath('documents'), (defaultName || 'export') + '.xlsx'),
    filters: [{ name: 'Excel', extensions: ['xlsx'] }]
  });
  if (r.canceled || !r.filePath) return null;
  await writeWorkbook(r.filePath, spec);
  return r.filePath;
});
ipcMain.handle('file:savePdf', async (_e, defaultName, landscape = true) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'حفظ PDF',
    defaultPath: path.join(app.getPath('documents'), (defaultName || 'report') + '.pdf'),
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  if (r.canceled || !r.filePath) return null;
  const pdf = await win.webContents.printToPDF({ landscape, printBackground: true, pageSize: 'A4', margins: { marginType: 'custom', top: 0.4, bottom: 0.4, left: 0.3, right: 0.3 } });
  fs.writeFileSync(r.filePath, pdf);
  shell.openPath(r.filePath);
  return r.filePath;
});
ipcMain.handle('file:print', async () => new Promise(resolve => win.webContents.print({ landscape: true, printBackground: true }, ok => resolve(ok))));

ipcMain.handle('backup:export', async (_e, json) => {
  const day = new Date().toISOString().slice(0, 10);
  const r = await dialog.showSaveDialog(win, {
    title: 'تصدير نسخة احتياطية',
    defaultPath: path.join(app.getPath('documents'), `purchase-planner-backup-${day}.json`),
    filters: [{ name: 'Backup', extensions: ['json'] }]
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, json, 'utf8');
  return r.filePath;
});
ipcMain.handle('backup:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'استرجاع نسخة احتياطية', properties: ['openFile'], defaultPath: backupDir(), filters: [{ name: 'Backup', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return fs.readFileSync(r.filePaths[0], 'utf8');
});
ipcMain.handle('app:openFolder', async (_e, which) => {
  const p = which === 'backups' ? backupDir() : dataDir();
  fs.mkdirSync(p, { recursive: true });
  return shell.openPath(p);
});
