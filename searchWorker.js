const { workerData, parentPort } = require('worker_threads');
const fs = require('fs');
const path = require('path');

const { targetPaths, extensions, maxSizeKB, keyword, caseSensitive, useRegex } = workerData;

const EXCEL_EXTS = ['xlsx', 'xlsm', 'xls'];
const TEXT_EXTS   = ['txt', 'sql', 'csv', 'log', 'json', 'xml', 'md', 'ini', 'conf', 'yaml', 'yml', 'toml'];

let processedFiles = 0;
let matchedFiles = 0;

function isTargetFile(filename) {
  const ext = path.extname(filename).toLowerCase().replace('.', '');
  return extensions.includes(ext);
}

function isExcelFile(filename) {
  const ext = path.extname(filename).toLowerCase().replace('.', '');
  return EXCEL_EXTS.includes(ext);
}

// ── 텍스트 파일 검색 ────────────────────────────────────────────────
function decodeBuffer(buffer) {
  try {
    const chardet = require('chardet');
    const iconv = require('iconv-lite');
    const detected = chardet.detect(buffer);
    if (detected) {
      const enc = detected.toLowerCase();
      if (enc.includes('euc') || enc.includes('949') || enc.includes('ks_c')) return iconv.decode(buffer, 'CP949');
      if (enc.includes('utf-16') || enc.includes('utf16')) return iconv.decode(buffer, 'utf-16');
    }
  } catch {}
  return buffer.toString('utf8');
}

function countOccurrences(text, needle, caseSens) {
  const h = caseSens ? text : text.toLowerCase();
  const n = caseSens ? needle : needle.toLowerCase();
  let count = 0, pos = 0;
  while ((pos = h.indexOf(n, pos)) !== -1) { count++; pos += n.length; }
  return count;
}

function matchesKeyword(text, kw, caseSens, useReg) {
  if (useReg) {
    try { return new RegExp(kw, caseSens ? 'g' : 'gi').test(text); } catch { return false; }
  }
  return caseSens ? text.includes(kw) : text.toLowerCase().includes(kw.toLowerCase());
}

function countMatches(text, kw, caseSens, useReg) {
  if (useReg) {
    try { const m = text.match(new RegExp(kw, caseSens ? 'g' : 'gi')); return m ? m.length : 0; } catch { return 0; }
  }
  return countOccurrences(text, kw, caseSens);
}

function searchTextFile(filePath, stat) {
  const buffer = fs.readFileSync(filePath);
  const content = decodeBuffer(buffer);
  const lines = content.split(/\r?\n/);
  const matchedLines = [];
  let hitCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineHits = countMatches(line, keyword, caseSensitive, useRegex);
    if (lineHits > 0) {
      hitCount += lineHits;
      if (matchedLines.length < 30) {
        matchedLines.push({
          type: 'text',
          lineNum: i + 1,
          line: line.substring(0, 500),
          before: i > 0 ? lines[i - 1].substring(0, 200) : '',
          after: i < lines.length - 1 ? lines[i + 1].substring(0, 200) : ''
        });
      }
    }
  }
  if (hitCount === 0) return null;
  return buildResult(filePath, stat, hitCount, matchedLines, 'text');
}

// ── 엑셀 파일 검색 ────────────────────────────────────────────────
function searchExcelFile(filePath, stat) {
  const XLSX = require('xlsx');
  // cellDates:false 로 숫자 그대로, sheets 파싱
  const workbook = XLSX.readFile(filePath, { type: 'file', cellDates: false, cellNF: false, cellStyles: false });

  const matchedLines = [];
  let hitCount = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    // 시트의 사용 범위
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1:A1');

    for (let R = range.s.r; R <= range.e.r; R++) {
      for (let C = range.s.c; C <= range.e.c; C++) {
        const cellAddr = XLSX.utils.encode_cell({ r: R, c: C });
        const cell = sheet[cellAddr];
        if (!cell) continue;

        // 셀 값을 문자열로
        const cellVal = cell.w !== undefined ? String(cell.w) : (cell.v !== undefined ? String(cell.v) : '');
        if (!cellVal) continue;

        const cellHits = countMatches(cellVal, keyword, caseSensitive, useRegex);
        if (cellHits > 0) {
          hitCount += cellHits;
          if (matchedLines.length < 50) {
            matchedLines.push({
              type: 'excel',
              sheetName,
              cellRef: cellAddr,          // 예: B3
              cellVal: cellVal.substring(0, 300),
              row: R + 1,
              col: C + 1
            });
          }
        }
      }
    }
  }

  if (hitCount === 0) return null;
  return buildResult(filePath, stat, hitCount, matchedLines, 'excel');
}

// ── 공통 결과 객체 ─────────────────────────────────────────────────
function buildResult(filePath, stat, hitCount, matchedLines, fileType) {
  return {
    name: path.basename(filePath),
    path: filePath,
    dir: path.dirname(filePath),
    ext: path.extname(filePath).replace('.', '').toLowerCase(),
    size: stat.size,
    modified: stat.mtime.toISOString(),
    hits: hitCount,
    matchedLines,
    fileType   // 'text' | 'excel'
  };
}

// ── 파일 검색 진입점 ───────────────────────────────────────────────
function searchInFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size / 1024 > maxSizeKB) return null;
    if (stat.size === 0) return null;

    if (isExcelFile(filePath)) {
      return searchExcelFile(filePath, stat);
    } else {
      return searchTextFile(filePath, stat);
    }
  } catch { return null; }
}

// ── 디렉토리 탐색 ─────────────────────────────────────────────────
function walkDir(dirPath) {
  let entries;
  try { entries = fs.readdirSync(dirPath, { withFileTypes: true }); }
  catch { return; }

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkDir(fullPath);
    } else if (entry.isFile() && isTargetFile(entry.name)) {
      processedFiles++;
      const result = searchInFile(fullPath);
      if (result) {
        matchedFiles++;
        parentPort.postMessage({ type: 'result', result, processed: processedFiles, matched: matchedFiles });
      }
      if (processedFiles % 30 === 0) {
        parentPort.postMessage({ type: 'progress', processed: processedFiles, matched: matchedFiles, currentFile: entry.name });
      }
    }
  }
}

parentPort.postMessage({ type: 'started' });
for (const targetPath of targetPaths) { walkDir(targetPath); }
parentPort.postMessage({ type: 'done', processed: processedFiles, matched: matchedFiles });
