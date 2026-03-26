'use strict';

// ─── State ───────────────────────────────────────────────────────────────────
const state = {
  drives: [],
  selectedDrive: '',
  folders: [],
  selectedFolders: new Set(),
  extensions: ['txt', 'sql', 'csv', 'xlsx'],
  activeExtensions: new Set(['txt', 'sql', 'csv', 'xlsx']),
  maxSizeKB: 10240, // 10 MB in KB
  keyword: '',
  caseSensitive: false,
  useRegex: false,
  isSearching: false,
  results: [],
  sortedResults: [],
  sortKey: 'hits-desc',
  selectedResult: null,
  currentMatchIndex: 0,
  stats: { processed: 0, matched: 0 }
};

// ─── DOM refs ─────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const el = {
  driveList: $('drive-list'),
  folderList: $('folder-list'),
  extTags: $('ext-tags'),
  extInput: $('ext-input'),
  btnAddExt: $('btn-add-ext'),
  sizeSlider: $('size-slider'),
  sizeInput: $('size-input'),
  sizeUnit: $('size-unit'),
  sizeDisplay: $('size-display'),
  historyList: $('history-list'),
  keywordInput: $('keyword-input'),
  btnClearKeyword: $('btn-clear-keyword'),
  optCase: $('opt-case'),
  optRegex: $('opt-regex'),
  btnSearch: $('btn-search'),
  btnSearchText: $('btn-search-text'),
  statusText: $('status-text'),
  progressWrap: $('progress-wrap'),
  progressFill: $('progress-fill'),
  progressInfo: $('progress-info'),
  resultsList: $('results-list'),
  emptyState: $('empty-state'),
  btnExportCsv: $('btn-export-csv'),
  btnExportTxt: $('btn-export-txt'),
  sortControl: $('sort-control'),
  sortSelect: $('sort-select'),
  previewFilename: $('preview-filename'),
  previewContent: $('preview-content'),
  matchNav: $('match-nav'),
  matchCountText: $('match-count-text'),
  btnPrevMatch: $('btn-prev-match'),
  btnNextMatch: $('btn-next-match'),
  btnOpenFile: $('btn-open-file'),
  btnShowExplorer: $('btn-show-explorer'),
  contextMenu: $('context-menu'),
  presetDropdown: $('preset-dropdown'),
  presetList: $('preset-list'),
  modalPreset: $('modal-preset'),
  presetNameInput: $('preset-name-input'),
  selectAllFolders: $('btn-select-all-folders'),
  deselectAllFolders: $('btn-deselect-all-folders'),
  btnExtPreset: $('btn-ext-preset'),
};

// ─── Init ─────────────────────────────────────────────────────────────────────
async function init() {
  setupWindowControls();
  setupSearchBar();
  setupSizeControl();
  setupExtensions();
  setupFolderButtons();
  setupSortSelect();
  setupExportButtons();
  setupContextMenu();
  setupPresetModal();
  setupPreviewButtons();
  setupSearchListeners();
  await loadSettings();
  await loadDrives();
  await loadHistory();
  loadPresets();
  document.addEventListener('click', closeContextMenu);
  document.addEventListener('click', closePresetDropdown);
}

// ─── Window Controls ──────────────────────────────────────────────────────────
function setupWindowControls() {
  $('btn-minimize').onclick = () => window.api.win.minimize();
  $('btn-maximize').onclick = () => window.api.win.maximize();
  $('btn-close').onclick = () => window.api.win.close();
}

// ─── Drives ──────────────────────────────────────────────────────────────────
async function loadDrives() {
  state.drives = await window.api.getDrives();
  renderDrives();
  if (state.drives.length > 0) selectDrive(state.drives[0]);
}

function renderDrives() {
  el.driveList.innerHTML = '';
  state.drives.forEach(drive => {
    const chip = document.createElement('button');
    chip.className = 'drive-chip' + (drive === state.selectedDrive ? ' active' : '');
    chip.textContent = drive;
    chip.onclick = () => selectDrive(drive);
    el.driveList.appendChild(chip);
  });
}

async function selectDrive(drive) {
  state.selectedDrive = drive;
  state.selectedFolders.clear();
  renderDrives();
  el.folderList.innerHTML = '<div class="placeholder-text">불러오는 중...</div>';
  state.folders = await window.api.getFirstLevelFolders(drive);
  renderFolders();
}

// ─── Folders ─────────────────────────────────────────────────────────────────
function renderFolders() {
  el.folderList.innerHTML = '';
  if (state.folders.length === 0) {
    el.folderList.innerHTML = '<div class="placeholder-text">폴더가 없습니다.</div>';
    return;
  }
  state.folders.forEach(folder => {
    const item = document.createElement('label');
    item.className = 'folder-item' + (folder.isSystem ? ' is-system' : '');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = state.selectedFolders.has(folder.path);
    cb.onchange = () => {
      if (cb.checked) state.selectedFolders.add(folder.path);
      else state.selectedFolders.delete(folder.path);
    };
    const name = document.createElement('span');
    name.className = 'folder-name';
    name.textContent = folder.isSystem ? `🔒 ${folder.name}` : `📁 ${folder.name}`;
    name.title = folder.path;
    item.appendChild(cb);
    item.appendChild(name);
    el.folderList.appendChild(item);
  });
}

function setupFolderButtons() {
  el.selectAllFolders.onclick = () => {
    state.folders.forEach(f => state.selectedFolders.add(f.path));
    renderFolders();
  };
  el.deselectAllFolders.onclick = () => {
    state.selectedFolders.clear();
    renderFolders();
  };
  $('btn-select-normal-folders').onclick = () => {
    state.folders.filter(f => !f.isSystem).forEach(f => state.selectedFolders.add(f.path));
    renderFolders();
  };
  $('btn-deselect-normal-folders').onclick = () => {
    state.folders.filter(f => !f.isSystem).forEach(f => state.selectedFolders.delete(f.path));
    renderFolders();
  };
}

// ─── Extensions ──────────────────────────────────────────────────────────────
function setupExtensions() {
  el.btnAddExt.onclick = addExtension;
  el.extInput.addEventListener('keydown', e => { if (e.key === 'Enter') addExtension(); });
}

function addExtension() {
  const val = el.extInput.value.trim().toLowerCase().replace(/^\./, '');
  if (!val || state.extensions.includes(val)) { el.extInput.value = ''; return; }
  state.extensions.push(val);
  state.activeExtensions.add(val);
  el.extInput.value = '';
  renderExtTags();
  saveCurrentSettings();
}

function removeExtension(ext) {
  state.extensions = state.extensions.filter(e => e !== ext);
  state.activeExtensions.delete(ext);
  renderExtTags();
  saveCurrentSettings();
}

function toggleExtension(ext) {
  if (state.activeExtensions.has(ext)) state.activeExtensions.delete(ext);
  else state.activeExtensions.add(ext);
  renderExtTags();
  saveCurrentSettings();
}

function renderExtTags() {
  el.extTags.innerHTML = '';
  state.extensions.forEach(ext => {
    const active = state.activeExtensions.has(ext);
    const tag = document.createElement('div');
    tag.className = 'ext-tag' + (active ? ' active' : '');

    const toggle = document.createElement('span');
    toggle.className = 'ext-toggle';
    toggle.textContent = active ? '●' : '○';
    toggle.title = active ? '비활성화' : '활성화';
    toggle.onclick = (e) => { e.stopPropagation(); toggleExtension(ext); };

    const label = document.createElement('span');
    label.textContent = ext;
    label.style.cursor = 'pointer';
    label.onclick = () => toggleExtension(ext);

    const remove = document.createElement('span');
    remove.className = 'ext-remove';
    remove.textContent = '✕';
    remove.title = '제거';
    remove.onclick = (e) => { e.stopPropagation(); removeExtension(ext); };

    tag.appendChild(toggle);
    tag.appendChild(label);
    tag.appendChild(remove);
    el.extTags.appendChild(tag);
  });
}

// ─── Size Control ─────────────────────────────────────────────────────────────
function setupSizeControl() {
  el.sizeSlider.oninput = () => {
    const val = parseInt(el.sizeSlider.value);
    el.sizeInput.value = val;
    updateSizeKB();
  };
  el.sizeInput.oninput = () => {
    let val = parseInt(el.sizeInput.value) || 1;
    val = Math.max(1, Math.min(9999, val));
    el.sizeSlider.value = Math.min(200, val);
    updateSizeKB();
  };
  el.sizeUnit.onchange = updateSizeKB;
}

function updateSizeKB() {
  const num = parseFloat(el.sizeInput.value) || 10;
  const unit = parseInt(el.sizeUnit.value);
  state.maxSizeKB = num * unit;
  const display = unit === 1024
    ? `최대 ${num} MB (${(num * 1024).toLocaleString()} KB)`
    : `최대 ${num} KB`;
  el.sizeDisplay.textContent = display;
  saveCurrentSettings();
}

// ─── Search Bar ───────────────────────────────────────────────────────────────
function setupSearchBar() {
  el.keywordInput.addEventListener('input', () => {
    state.keyword = el.keywordInput.value;
    el.btnClearKeyword.classList.toggle('hidden', !state.keyword);
  });
  el.keywordInput.addEventListener('keydown', e => { if (e.key === 'Enter') toggleSearch(); });
  el.btnClearKeyword.onclick = () => { el.keywordInput.value = ''; state.keyword = ''; el.btnClearKeyword.classList.add('hidden'); };

  el.optCase.onclick = () => {
    state.caseSensitive = !state.caseSensitive;
    el.optCase.classList.toggle('active', state.caseSensitive);
  };
  el.optRegex.onclick = () => {
    state.useRegex = !state.useRegex;
    el.optRegex.classList.toggle('active', state.useRegex);
  };

  el.btnSearch.onclick = toggleSearch;
}

function toggleSearch() {
  if (state.isSearching) stopSearch();
  else startSearch();
}

function startSearch() {
  const keyword = el.keywordInput.value.trim();
  if (!keyword) { setStatus('검색어를 입력하세요.'); return; }
  if (state.selectedFolders.size === 0) { setStatus('검색할 폴더를 선택하세요.'); return; }
  const activeExts = [...state.activeExtensions];
  if (activeExts.length === 0) { setStatus('검색할 확장자를 선택하세요.'); return; }

  state.keyword = keyword;
  state.isSearching = true;
  state.results = [];
  state.sortedResults = [];
  state.selectedResult = null;
  state.stats = { processed: 0, matched: 0 };

  el.btnSearch.classList.add('searching');
  el.btnSearchText.textContent = '중지';
  el.progressWrap.classList.remove('hidden');
  el.progressFill.style.width = '0%';
  el.progressInfo.textContent = '검색 시작 중...';
  el.btnExportCsv.classList.add('hidden');
  el.btnExportTxt.classList.add('hidden');
  el.sortControl.classList.add('hidden');
  renderResults([]);
  clearPreview();

  window.api.startSearch({
    targetPaths: [...state.selectedFolders],
    extensions: activeExts,
    maxSizeKB: state.maxSizeKB,
    keyword,
    caseSensitive: state.caseSensitive,
    useRegex: state.useRegex
  });
}

async function stopSearch() {
  await window.api.stopSearch();
  finishSearch('중지됨');
}

function setupSearchListeners() {
  window.api.onSearchProgress(msg => {
    switch (msg.type) {
      case 'started':
        setStatus('검색 중...');
        break;
      case 'progress':
        state.stats.processed = msg.processed;
        el.progressInfo.textContent = `${msg.processed.toLocaleString()}개 파일 처리 중 | ${msg.matched}개 발견 | ${msg.currentFile}`;
        // Animate progress bar (indeterminate style)
        el.progressFill.style.width = `${Math.min(95, (msg.processed % 200) / 2 + 5)}%`;
        break;
      case 'result':
        state.stats.processed = msg.processed;
        state.stats.matched = msg.matched;
        state.results.push(msg.result);
        updateResultsLive();
        break;
      case 'done':
        state.stats.processed = msg.processed;
        state.stats.matched = msg.matched;
        finishSearch('완료');
        window.api.updateHistoryCount({ keyword: state.keyword, count: state.results.length });
        break;
    }
  });

  window.api.onSearchError(msg => {
    setStatus(`오류: ${msg}`);
    finishSearch('오류');
  });
}

let liveUpdateTimer = null;
function updateResultsLive() {
  if (liveUpdateTimer) return;
  liveUpdateTimer = setTimeout(() => {
    liveUpdateTimer = null;
    const sorted = sortResults(state.results, state.sortKey);
    state.sortedResults = sorted;
    renderResults(sorted);
    setStatus(`검색 중... ${state.stats.processed.toLocaleString()}개 파일 처리 | ${state.results.length}개 파일 발견`);
  }, 150);
}

function finishSearch(reason) {
  state.isSearching = false;
  el.btnSearch.classList.remove('searching');
  el.btnSearchText.textContent = '검색';
  el.progressFill.style.width = '100%';
  setTimeout(() => el.progressWrap.classList.add('hidden'), 800);

  const sorted = sortResults(state.results, state.sortKey);
  state.sortedResults = sorted;
  renderResults(sorted);

  const total = state.results.length;
  setStatus(`${reason} — ${state.stats.processed.toLocaleString()}개 파일 검사 | ${total}개 파일에서 발견`);

  if (total > 0) {
    el.btnExportCsv.classList.remove('hidden');
    el.btnExportTxt.classList.remove('hidden');
    el.sortControl.classList.remove('hidden');
  }
  loadHistory();
}

// ─── Results ─────────────────────────────────────────────────────────────────
function sortResults(results, key) {
  const arr = [...results];
  switch (key) {
    case 'hits-desc': return arr.sort((a, b) => b.hits - a.hits);
    case 'hits-asc': return arr.sort((a, b) => a.hits - b.hits);
    case 'size-desc': return arr.sort((a, b) => b.size - a.size);
    case 'size-asc': return arr.sort((a, b) => a.size - b.size);
    case 'name-asc': return arr.sort((a, b) => a.name.localeCompare(b.name));
    case 'modified-desc': return arr.sort((a, b) => new Date(b.modified) - new Date(a.modified));
    default: return arr;
  }
}

function setupSortSelect() {
  el.sortSelect.onchange = () => {
    state.sortKey = el.sortSelect.value;
    state.sortedResults = sortResults(state.results, state.sortKey);
    renderResults(state.sortedResults);
  };
}

function renderResults(results) {
  if (results.length === 0) {
    el.resultsList.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = state.isSearching
      ? '<div class="empty-icon">⏳</div><div class="empty-title">검색 중...</div>'
      : '<div class="empty-icon">🔍</div><div class="empty-title">결과 없음</div><div class="empty-desc">검색어를 바꾸거나 대상 폴더를 확인하세요.</div>';
    el.resultsList.appendChild(empty);
    return;
  }
  el.resultsList.innerHTML = '';
  results.forEach((r, idx) => {
    const item = document.createElement('div');
    item.className = 'result-item' + (state.selectedResult && state.selectedResult.path === r.path ? ' selected' : '');
    item.dataset.idx = idx;

    const extClass = `ext-${['txt','sql','csv','log','xlsx','xlsm','xls'].includes(r.ext) ? r.ext : 'other'}`;
    const sizeStr = r.size < 1024 ? `${r.size}B` : r.size < 1048576 ? `${(r.size/1024).toFixed(1)}K` : `${(r.size/1048576).toFixed(1)}M`;
    const dateStr = new Date(r.modified).toLocaleDateString('ko-KR', { month: '2-digit', day: '2-digit', year: '2-digit' });

    item.innerHTML = `
      <div class="ri-name-wrap">
        <div class="ri-name"><span class="ext-badge ${extClass}">${r.ext}</span>${escHtml(r.name)}</div>
        <div class="ri-path">${escHtml(r.dir)}</div>
      </div>
      <div class="ri-hits">${r.hits}</div>
      <div class="ri-size">${sizeStr}</div>
      <div class="ri-date">${dateStr}</div>
    `;

    item.onclick = () => selectResult(r, item);
    item.oncontextmenu = (e) => { e.preventDefault(); selectResult(r, item); showContextMenu(e, r); };
    el.resultsList.appendChild(item);
  });
}

async function selectResult(result, itemEl) {
  // Update selected state visually
  document.querySelectorAll('.result-item.selected').forEach(el => el.classList.remove('selected'));
  if (itemEl) itemEl.classList.add('selected');

  state.selectedResult = result;
  state.currentMatchIndex = 0;
  el.btnOpenFile.classList.remove('hidden');
  el.btnShowExplorer.classList.remove('hidden');
  el.previewFilename.textContent = result.path;
  renderPreviewMatches(result);
}

function renderPreviewMatches(result) {
  const matches = result.matchedLines;
  if (!matches || matches.length === 0) {
    el.previewContent.innerHTML = '<div class="empty-state"><div class="empty-icon">📭</div><div class="empty-title">매칭 정보 없음</div></div>';
    el.matchNav.classList.add('hidden');
    return;
  }

  el.matchNav.classList.remove('hidden');
  el.matchCountText.textContent = `${matches.length}개 위치 | 총 ${result.hits}회 히트`;
  el.previewContent.innerHTML = '';

  if (result.fileType === 'excel') {
    renderExcelPreview(matches, result);
  } else {
    renderTextPreview(matches, result);
  }

  scrollToMatch(0);
}

function renderTextPreview(matches, result) {
  matches.forEach((m, i) => {
    const block = document.createElement('div');
    block.className = 'match-block';
    block.dataset.matchIdx = i;
    let html = '';
    if (m.before) html += `<div class="line-ctx"><span class="line-num">${m.lineNum - 1}</span>${escHtml(m.before)}</div>`;
    html += `<div class="line-hit"><span class="line-num">${m.lineNum}</span>${highlightKeyword(m.line, state.keyword, state.caseSensitive, state.useRegex)}</div>`;
    if (m.after) html += `<div class="line-ctx"><span class="line-num">${m.lineNum + 1}</span>${escHtml(m.after)}</div>`;
    block.innerHTML = html;
    el.previewContent.appendChild(block);
  });
}

function renderExcelPreview(matches, result) {
  // 시트별로 그룹핑
  const bySheet = {};
  matches.forEach(m => {
    if (!bySheet[m.sheetName]) bySheet[m.sheetName] = [];
    bySheet[m.sheetName].push(m);
  });

  let globalIdx = 0;
  for (const [sheetName, cells] of Object.entries(bySheet)) {
    // 시트 헤더
    const header = document.createElement('div');
    header.className = 'excel-sheet-header';
    header.innerHTML = `<span class="excel-sheet-icon">🗂</span> ${escHtml(sheetName)}`;
    el.previewContent.appendChild(header);

    cells.forEach(m => {
      const block = document.createElement('div');
      block.className = 'match-block excel-cell-block';
      block.dataset.matchIdx = globalIdx++;
      block.innerHTML = `
        <div class="excel-cell-row">
          <span class="excel-cell-ref">${escHtml(m.cellRef)}</span>
          <span class="excel-cell-val">${highlightKeyword(m.cellVal, state.keyword, state.caseSensitive, state.useRegex)}</span>
        </div>`;
      el.previewContent.appendChild(block);
    });
  }
}

function setupPreviewButtons() {
  el.btnOpenFile.onclick = () => { if (state.selectedResult) window.api.openFile(state.selectedResult.path); };
  el.btnShowExplorer.onclick = () => { if (state.selectedResult) window.api.showInExplorer(state.selectedResult.path); };
  el.btnPrevMatch.onclick = () => scrollToMatch(state.currentMatchIndex - 1);
  el.btnNextMatch.onclick = () => scrollToMatch(state.currentMatchIndex + 1);
}

function scrollToMatch(idx) {
  if (!state.selectedResult) return;
  const matches = state.selectedResult.matchedLines;
  if (!matches || matches.length === 0) return;
  state.currentMatchIndex = ((idx % matches.length) + matches.length) % matches.length;
  const blocks = el.previewContent.querySelectorAll('.match-block');
  blocks.forEach((b, i) => b.style.opacity = i === state.currentMatchIndex ? '1' : '0.5');
  if (blocks[state.currentMatchIndex]) {
    blocks[state.currentMatchIndex].scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  el.matchCountText.textContent = `${state.currentMatchIndex + 1} / ${matches.length}개 위치 | 총 ${state.selectedResult.hits}회`;
}

function clearPreview() {
  el.previewFilename.textContent = '파일 미리보기';
  el.previewContent.innerHTML = '<div class="empty-state"><div class="empty-icon">📄</div><div class="empty-title">파일을 선택하면</div><div class="empty-desc">내용이 여기에 표시됩니다.</div></div>';
  el.matchNav.classList.add('hidden');
  el.btnOpenFile.classList.add('hidden');
  el.btnShowExplorer.classList.add('hidden');
}

// ─── Highlight ────────────────────────────────────────────────────────────────
function highlightKeyword(text, keyword, caseSensitive, useRegex) {
  if (!keyword) return escHtml(text);
  try {
    const flags = caseSensitive ? 'g' : 'gi';
    const pattern = useRegex ? keyword : escapeRegex(keyword);
    const re = new RegExp(`(${pattern})`, flags);
    return escHtml(text).replace(re.source ? new RegExp(`(${escapeRegex(escHtml(keyword))})`, flags) : re,
      (_, m) => `<mark class="hit">${m}</mark>`
    );
  } catch {
    return escHtml(text);
  }
}

// Safe highlight that works on pre-escaped HTML
function highlightInHtml(escaped, keyword, caseSensitive, useRegex) {
  if (!keyword) return escaped;
  try {
    const flags = caseSensitive ? 'g' : 'gi';
    const pattern = useRegex ? keyword : escapeRegex(keyword);
    const re = new RegExp(`(${pattern})`, flags);
    return escaped.replace(re, (_, m) => `<mark class="hit">${m}</mark>`);
  } catch { return escaped; }
}

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function escapeRegex(str) { return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// ─── Export ──────────────────────────────────────────────────────────────────
function setupExportButtons() {
  el.btnExportCsv.onclick = () => window.api.exportResults({ results: state.sortedResults, format: 'csv' });
  el.btnExportTxt.onclick = () => window.api.exportResults({ results: state.sortedResults, format: 'txt' });
}

// ─── Context Menu ─────────────────────────────────────────────────────────────
function showContextMenu(e, result) {
  el.contextMenu.style.left = `${e.clientX}px`;
  el.contextMenu.style.top = `${e.clientY}px`;
  el.contextMenu.classList.remove('hidden');

  $('ctx-open').onclick = () => { window.api.openFile(result.path); closeContextMenu(); };
  $('ctx-explorer').onclick = () => { window.api.showInExplorer(result.path); closeContextMenu(); };
  $('ctx-copy-path').onclick = () => { navigator.clipboard.writeText(result.path); closeContextMenu(); };
  $('ctx-copy-name').onclick = () => { navigator.clipboard.writeText(result.name); closeContextMenu(); };

  // Keep menu inside viewport
  const rect = el.contextMenu.getBoundingClientRect();
  if (rect.right > window.innerWidth) el.contextMenu.style.left = `${e.clientX - rect.width}px`;
  if (rect.bottom > window.innerHeight) el.contextMenu.style.top = `${e.clientY - rect.height}px`;
}

function closeContextMenu() { el.contextMenu.classList.add('hidden'); }
function setupContextMenu() { el.contextMenu.addEventListener('click', e => e.stopPropagation()); }

// ─── Presets ──────────────────────────────────────────────────────────────────
let presetsData = [];

function setupPresetModal() {
  el.btnExtPreset.onclick = (e) => {
    e.stopPropagation();
    el.presetDropdown.classList.toggle('hidden');
  };
  $('btn-save-preset').onclick = (e) => {
    e.stopPropagation();
    el.modalPreset.classList.remove('hidden');
    el.presetNameInput.value = '';
    el.presetDropdown.classList.add('hidden');
    setTimeout(() => el.presetNameInput.focus(), 50);
  };
  $('btn-preset-cancel').onclick = () => el.modalPreset.classList.add('hidden');
  $('btn-preset-save').onclick = async () => {
    const name = el.presetNameInput.value.trim();
    if (!name) return;
    await window.api.db.savePreset(name, [...state.activeExtensions]);
    el.modalPreset.classList.add('hidden');
    loadPresets();
  };
  el.presetNameInput.addEventListener('keydown', e => { if (e.key === 'Enter') $('btn-preset-save').click(); if (e.key === 'Escape') $('btn-preset-cancel').click(); });
  el.modalPreset.onclick = (e) => { if (e.target === el.modalPreset) el.modalPreset.classList.add('hidden'); };
}

async function loadPresets() {
  presetsData = await window.api.db.getPresets();
  renderPresetList();
}

function renderPresetList() {
  el.presetList.innerHTML = '';
  if (presetsData.length === 0) {
    el.presetList.innerHTML = '<div class="placeholder-text" style="padding:8px 10px;">저장된 프리셋 없음</div>';
    return;
  }
  presetsData.forEach(p => {
    const item = document.createElement('div');
    item.className = 'dropdown-item';
    const name = document.createElement('span');
    name.className = 'di-name';
    name.textContent = `${p.name} (${p.extensions.join(', ')})`;
    const del = document.createElement('span');
    del.className = 'di-del';
    del.textContent = '✕';
    del.onclick = async (e) => {
      e.stopPropagation();
      await window.api.db.deletePreset(p.id);
      loadPresets();
    };
    item.appendChild(name);
    item.appendChild(del);
    item.onclick = () => {
      state.extensions = [...p.extensions];
      state.activeExtensions = new Set(p.extensions);
      renderExtTags();
      el.presetDropdown.classList.add('hidden');
      saveCurrentSettings();
    };
    el.presetList.appendChild(item);
  });
}

function closePresetDropdown(e) {
  if (!el.presetDropdown.contains(e.target) && e.target !== el.btnExtPreset) {
    el.presetDropdown.classList.add('hidden');
  }
}

// ─── History ─────────────────────────────────────────────────────────────────
async function loadHistory() {
  const history = await window.api.db.getHistory();
  el.historyList.innerHTML = '';
  if (history.length === 0) {
    el.historyList.innerHTML = '<div class="placeholder-text">없음</div>';
    return;
  }
  history.forEach(h => {
    const item = document.createElement('div');
    item.className = 'history-item';
    item.innerHTML = `<span class="h-kw" title="${escHtml(h.keyword)}">${escHtml(h.keyword)}</span><span class="h-cnt">${h.result_count > 0 ? h.result_count+'건' : ''}</span>`;
    item.onclick = () => {
      el.keywordInput.value = h.keyword;
      state.keyword = h.keyword;
      el.btnClearKeyword.classList.remove('hidden');
    };
    el.historyList.appendChild(item);
  });
}

// ─── Settings (persistence) ──────────────────────────────────────────────────
async function loadSettings() {
  const s = await window.api.db.getSettings();
  if (s.extensions) state.extensions = s.extensions;
  if (s.activeExtensions) state.activeExtensions = new Set(s.activeExtensions);
  if (s.maxSizeKB) {
    state.maxSizeKB = s.maxSizeKB;
    const mb = s.maxSizeKB / 1024;
    el.sizeInput.value = mb;
    el.sizeSlider.value = Math.min(200, mb);
    el.sizeUnit.value = '1024';
    el.sizeDisplay.textContent = `최대 ${mb} MB`;
  }
  renderExtTags();
}

let settingsTimer = null;
function saveCurrentSettings() {
  if (settingsTimer) clearTimeout(settingsTimer);
  settingsTimer = setTimeout(async () => {
    await window.api.db.saveSetting('extensions', state.extensions);
    await window.api.db.saveSetting('activeExtensions', [...state.activeExtensions]);
    await window.api.db.saveSetting('maxSizeKB', state.maxSizeKB);
  }, 500);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function setStatus(msg) { el.statusText.textContent = msg; }

// ─── Boot ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);
