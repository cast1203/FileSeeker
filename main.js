const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { Worker } = require('worker_threads');

let mainWindow;
let searchWorker = null;
let db = null;
let dbPath = null;
let SQL = null;

async function initDB() {
  try {
    const initSqlJs = require('sql.js');
    SQL = await initSqlJs();
    dbPath = path.join(app.getPath('userData'), 'fileseeker.db');
    if (fs.existsSync(dbPath)) {
      db = new SQL.Database(fs.readFileSync(dbPath));
    } else {
      db = new SQL.Database();
    }
    db.run(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
    db.run(`CREATE TABLE IF NOT EXISTS extension_presets (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, extensions TEXT)`);
    db.run(`CREATE TABLE IF NOT EXISTS search_history (id INTEGER PRIMARY KEY AUTOINCREMENT, keyword TEXT, paths TEXT, result_count INTEGER, searched_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    db.run(`CREATE TABLE IF NOT EXISTS excluded_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, folder_name TEXT UNIQUE)`);
    const defaults = [
      'Windows','Program Files','Program Files (x86)','$Recycle.Bin',
      'System Volume Information','ProgramData','Recovery','Config.Msi',
      'MSOCache','$WinREAgent','Boot','Documents and Settings','msys64','cygwin64'
    ];
    for (const f of defaults) db.run(`INSERT OR IGNORE INTO excluded_folders (folder_name) VALUES (?)`, [f]);
    saveDB();
  } catch (err) {
    console.error('DB init error:', err);
  }
}

function saveDB() {
  if (db && dbPath) {
    try { fs.writeFileSync(dbPath, Buffer.from(db.export())); } catch {}
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280, height: 820,
    minWidth: 960, minHeight: 640,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    frame: false,
    backgroundColor: '#0d1117',
    show: false,
    icon: path.join(__dirname, 'assets', 'icon.ico')
  });
  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('close', saveDB);
}

app.whenReady().then(async () => { await initDB(); createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// Window controls
ipcMain.handle('win-minimize', () => mainWindow.minimize());
ipcMain.handle('win-maximize', () => mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize());
ipcMain.handle('win-close', () => mainWindow.close());

// Get drives (Windows) — PowerShell 사용 (wmic은 Win11에서 deprecated + 인코딩 문제)
ipcMain.handle('get-drives', async () => {
  if (process.platform === 'win32') {
    try {
      const { execSync } = require('child_process');
      // PowerShell로 드라이브 목록 취득 (UTF-8 출력 보장)
      const out = execSync(
        'powershell -NoProfile -Command "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Get-PSDrive -PSProvider FileSystem | Select-Object -ExpandProperty Root"',
        { encoding: 'utf8', windowsHide: true }
      );
      return out.split('\n')
        .map(d => d.trim())
        .filter(d => /^[A-Z]:\\$/.test(d));
    } catch {
      // PowerShell 실패 시 C: ~ Z: 직접 존재 확인으로 폴백
      try {
        const drivePaths = [];
        for (let c = 67; c <= 90; c++) {
          const p = String.fromCharCode(c) + ':\\';
          try { fs.accessSync(p); drivePaths.push(p); } catch {}
        }
        return drivePaths.length > 0 ? drivePaths : ['C:\\'];
      } catch { return ['C:\\']; }
    }
  }
  return ['/'];
});

// Get first-level folders
ipcMain.handle('get-first-level-folders', async (_, drivePath) => {
  try {
    let excluded = [];
    if (db) {
      const res = db.exec(`SELECT folder_name FROM excluded_folders`);
      if (res.length) excluded = res[0].values.map(v => v[0].toLowerCase());
    }
    const entries = fs.readdirSync(drivePath, { withFileTypes: true });
    return entries
      .filter(e => e.isDirectory() && !e.name.startsWith('$') || (e.isDirectory() && excluded.includes(e.name.toLowerCase())))
      .map(e => ({
        name: e.name,
        path: path.join(drivePath, e.name),
        isSystem: excluded.includes(e.name.toLowerCase())
      }))
      .sort((a, b) => { if (a.isSystem !== b.isSystem) return a.isSystem ? 1 : -1; return a.name.localeCompare(b.name); });
  } catch { return []; }
});

// Start search
ipcMain.handle('start-search', async (_, options) => {
  if (searchWorker) { searchWorker.terminate(); searchWorker = null; }
  searchWorker = new Worker(path.join(__dirname, 'searchWorker.js'), { workerData: options });
  searchWorker.on('message', msg => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('search-progress', msg); });
  searchWorker.on('error', err => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('search-error', err.message); });
  searchWorker.on('exit', () => { searchWorker = null; });
  if (db) {
    db.run(`INSERT INTO search_history (keyword, paths, result_count) VALUES (?, ?, 0)`, [options.keyword, JSON.stringify(options.targetPaths)]);
    saveDB();
  }
  return { started: true };
});

// Stop search
ipcMain.handle('stop-search', async () => {
  if (searchWorker) { searchWorker.terminate(); searchWorker = null; }
  return { stopped: true };
});

// Update history result count
ipcMain.handle('update-history-count', async (_, { keyword, count }) => {
  if (!db) return;
  db.run(`UPDATE search_history SET result_count = ? WHERE keyword = ? AND id = (SELECT MAX(id) FROM search_history WHERE keyword = ?)`, [count, keyword, keyword]);
  saveDB();
});

// Read file for preview
ipcMain.handle('read-file', async (_, filePath) => {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size > 5 * 1024 * 1024) return { error: '파일이 5MB를 초과하여 미리보기가 제한됩니다.' };
    const buffer = fs.readFileSync(filePath);
    let content;
    try {
      const chardet = require('chardet');
      const iconv = require('iconv-lite');
      const detected = chardet.detect(buffer);
      const enc = detected ? detected.toLowerCase() : 'utf-8';
      if (enc.includes('euc') || enc.includes('949') || enc.includes('ks_c') || enc.includes('windows-1252')) {
        content = iconv.decode(buffer, 'CP949');
      } else if (enc.includes('utf-16')) {
        content = iconv.decode(buffer, 'utf-16');
      } else {
        content = buffer.toString('utf8');
      }
    } catch { content = buffer.toString('utf8'); }
    return { content };
  } catch (err) { return { error: err.message }; }
});

// Open / show file
ipcMain.handle('open-file', async (_, filePath) => shell.openPath(filePath));
ipcMain.handle('show-in-explorer', async (_, filePath) => shell.showItemInFolder(filePath));

// Export results
ipcMain.handle('export-results', async (_, { results, format }) => {
  const { filePath: savePath } = await dialog.showSaveDialog(mainWindow, {
    filters: format === 'csv' ? [{ name: 'CSV', extensions: ['csv'] }] : [{ name: 'Text', extensions: ['txt'] }],
    defaultPath: `fileseeker_${new Date().toISOString().slice(0, 10)}.${format}`
  });
  if (!savePath) return { cancelled: true };
  let content;
  if (format === 'csv') {
    content = '\uFEFF파일명,경로,크기(KB),히트수,수정일\n' +
      results.map(r => `"${r.name}","${r.path}","${(r.size / 1024).toFixed(1)}","${r.hits}","${new Date(r.modified).toLocaleString('ko-KR')}"`).join('\n');
  } else {
    content = `FileSeeker 검색 결과  |  ${new Date().toLocaleString('ko-KR')}  |  총 ${results.length}개\n${'─'.repeat(80)}\n\n` +
      results.map((r, i) => `[${i + 1}] ${r.name}\n    경로: ${r.path}\n    크기: ${(r.size / 1024).toFixed(1)}KB  히트: ${r.hits}회  수정: ${new Date(r.modified).toLocaleString('ko-KR')}`).join('\n\n');
  }
  fs.writeFileSync(savePath, content, 'utf8');
  return { saved: true, filePath: savePath };
});

// DB APIs
ipcMain.handle('db-get-settings', async () => {
  if (!db) return {};
  try { const r = db.exec(`SELECT key, value FROM settings`); return r.length ? Object.fromEntries(r[0].values.map(([k, v]) => [k, JSON.parse(v)])) : {}; }
  catch { return {}; }
});
ipcMain.handle('db-save-setting', async (_, { key, value }) => { if (!db) return; db.run(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, [key, JSON.stringify(value)]); saveDB(); });
ipcMain.handle('db-get-history', async () => {
  if (!db) return [];
  try { const r = db.exec(`SELECT keyword, result_count, searched_at FROM search_history ORDER BY searched_at DESC LIMIT 20`); return r.length ? r[0].values.map(([k, c, d]) => ({ keyword: k, result_count: c, searched_at: d })) : []; }
  catch { return []; }
});
ipcMain.handle('db-get-excluded', async () => {
  if (!db) return [];
  try { const r = db.exec(`SELECT id, folder_name FROM excluded_folders ORDER BY folder_name`); return r.length ? r[0].values.map(([id, n]) => ({ id, folder_name: n })) : []; }
  catch { return []; }
});
ipcMain.handle('db-add-excluded', async (_, name) => { if (!db) return; db.run(`INSERT OR IGNORE INTO excluded_folders (folder_name) VALUES (?)`, [name]); saveDB(); });
ipcMain.handle('db-remove-excluded', async (_, id) => { if (!db) return; db.run(`DELETE FROM excluded_folders WHERE id = ?`, [id]); saveDB(); });
ipcMain.handle('db-get-presets', async () => {
  if (!db) return [];
  try { const r = db.exec(`SELECT id, name, extensions FROM extension_presets ORDER BY name`); return r.length ? r[0].values.map(([id, n, e]) => ({ id, name: n, extensions: JSON.parse(e) })) : []; }
  catch { return []; }
});
ipcMain.handle('db-save-preset', async (_, { name, extensions }) => { if (!db) return; db.run(`INSERT OR REPLACE INTO extension_presets (name, extensions) VALUES (?, ?)`, [name, JSON.stringify(extensions)]); saveDB(); });
ipcMain.handle('db-delete-preset', async (_, id) => { if (!db) return; db.run(`DELETE FROM extension_presets WHERE id = ?`, [id]); saveDB(); });
