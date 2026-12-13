/**
 * 輕量級純瀏覽器 Excel (.xlsx) 解析模組（零外部套件相依）
 * 直接利用瀏覽器內建 DecompressionStream('deflate-raw') 與 DOMParser
 * 讀取同網站／儲存庫內的 .xlsx 檔案（支援中文檔名、共享字串與空白儲存格對齊）。
 */
(function (global) {
  'use strict';

  const textDecoder = new TextDecoder('utf-8');

  /**
   * 解析 ZIP 中央目錄（支援含 Data Descriptor 的 Excel 壓縮檔）
   */
  function parseZipEntries(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);

    // 從檔尾搜尋 End of Central Directory (0x06054b50)
    const minEocdOffset = Math.max(0, bytes.length - 65557);
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= minEocdOffset; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error('檔案不是有效的 .xlsx（ZIP）格式。');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const centralDirOffset = view.getUint32(eocdOffset + 16, true);

    const entries = new Map();
    let offset = centralDirOffset;

    for (let i = 0; i < totalEntries; i++) {
      if (view.getUint32(offset, true) !== 0x02014b50) {
        throw new Error('ZIP 中央目錄結構損毀。');
      }
      const compressionMethod = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const fileNameLen = view.getUint16(offset + 28, true);
      const extraLen = view.getUint16(offset + 30, true);
      const commentLen = view.getUint16(offset + 32, true);
      const localHeaderOffset = view.getUint32(offset + 42, true);

      const fileName = textDecoder.decode(
        bytes.subarray(offset + 46, offset + 46 + fileNameLen)
      );

      entries.set(fileName, {
        compressionMethod,
        compressedSize,
        localHeaderOffset
      });

      offset += 46 + fileNameLen + extraLen + commentLen;
    }

    return { view, bytes, entries };
  }

  /**
   * 讀取 ZIP 內指定檔案並轉為 UTF-8 字串
   */
  async function readZipText(zip, fileName) {
    const entry = zip.entries.get(fileName);
    if (!entry) return null;

    const { view, bytes } = zip;
    const lh = entry.localHeaderOffset;
    if (view.getUint32(lh, true) !== 0x04034b50) {
      throw new Error(`無法讀取壓縮檔項目：${fileName}`);
    }

    const localNameLen = view.getUint16(lh + 26, true);
    const localExtraLen = view.getUint16(lh + 28, true);
    const dataStart = lh + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + entry.compressedSize);

    if (entry.compressionMethod === 0) {
      return textDecoder.decode(rawSlice);
    }

    if (entry.compressionMethod === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('此瀏覽器版本不支援內建 Excel 解壓縮（DecompressionStream）。');
      }
      const stream = new Blob([rawSlice])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      const decompressedBuffer = await new Response(stream).arrayBuffer();
      return textDecoder.decode(decompressedBuffer);
    }

    throw new Error(`不支援的 ZIP 壓縮格式（method=${entry.compressionMethod}）。`);
  }

  /**
   * 將 Excel 欄位座標（如 "C5"、"AA12"）轉為 0-based 欄索引
   */
  function colRefToIndex(cellRef) {
    if (!cellRef) return -1;
    const match = String(cellRef).match(/^([A-Z]+)/i);
    if (!match) return -1;
    const letters = match[1].toUpperCase();
    let idx = 0;
    for (let i = 0; i < letters.length; i++) {
      idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return idx - 1;
  }

  function parseXml(xmlString) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlString, 'application/xml');
    if (doc.querySelector('parsererror')) {
      throw new Error('Excel XML 解析失敗。');
    }
    return doc;
  }

  function getElementsByLocalName(parent, localName) {
    const result = [];
    const all = parent.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) {
      if (all[i].localName === localName) {
        result.push(all[i]);
      }
    }
    return result;
  }

  /**
   * 讀取 .xlsx 中指定分頁並轉為 { headers, records }
   */
  async function fetchXlsxSheet(url, targetSheetName) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }

    const buffer = await res.arrayBuffer();
    const zip = parseZipEntries(buffer);

    const workbookXml = await readZipText(zip, 'xl/workbook.xml');
    const relsXml = await readZipText(zip, 'xl/_rels/workbook.xml.rels');
    if (!workbookXml || !relsXml) {
      throw new Error('Excel 檔案缺少 workbook 結構資訊。');
    }

    const wbDoc = parseXml(workbookXml);
    const relsDoc = parseXml(relsXml);

    const relMap = new Map();
    getElementsByLocalName(relsDoc, 'Relationship').forEach((rel) => {
      const id = rel.getAttribute('Id');
      const target = rel.getAttribute('Target');
      if (id && target) {
        relMap.set(id, target.replace(/^\/+/, ''));
      }
    });

    const sheetNodes = getElementsByLocalName(wbDoc, 'sheet');
    if (sheetNodes.length === 0) {
      throw new Error('Excel 檔案中沒有任何工作表。');
    }

    const normalizedTarget = String(targetSheetName || '').trim().toLowerCase();
    let chosenSheet =
      sheetNodes.find(
        (s) => String(s.getAttribute('name') || '').trim().toLowerCase() === normalizedTarget
      ) || null;

    if (!chosenSheet) {
      const available = sheetNodes.map((s) => s.getAttribute('name')).filter(Boolean);
      throw new Error(
        `在 Excel 中找不到分頁「${targetSheetName}」（現有分頁：${available.join('、') || '無'}）。`
      );
    }

    // 取得 r:id 屬性
    let relId =
      chosenSheet.getAttribute('r:id') ||
      chosenSheet.getAttributeNS(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
        'id'
      );

    if (!relId) {
      for (const attr of chosenSheet.attributes) {
        if (attr.localName === 'id') {
          relId = attr.value;
          break;
        }
      }
    }

    const rawTarget = relMap.get(relId);
    if (!rawTarget) {
      throw new Error(`無法定位工作表「${targetSheetName}」的檔案路徑。`);
    }
    const sheetPath = rawTarget.startsWith('xl/') ? rawTarget : `xl/${rawTarget}`;

    // 讀取共享字串表
    const sharedStrings = [];
    const sstXml = await readZipText(zip, 'xl/sharedStrings.xml');
    if (sstXml) {
      const sstDoc = parseXml(sstXml);
      getElementsByLocalName(sstDoc, 'si').forEach((si) => {
        const parts = getElementsByLocalName(si, 't').map((t) => t.textContent || '');
        sharedStrings.push(parts.join(''));
      });
    }

    // 讀取工作表內容
    const sheetXml = await readZipText(zip, sheetPath);
    if (!sheetXml) {
      throw new Error(`找不到工作表檔案：${sheetPath}`);
    }
    const sheetDoc = parseXml(sheetXml);

    const rows = [];
    getElementsByLocalName(sheetDoc, 'row').forEach((rowEl) => {
      const cells = [];
      let nextFallbackIdx = 0;

      for (const child of rowEl.children) {
        if (child.localName !== 'c') continue;
        const ref = child.getAttribute('r');
        const colIdx = ref ? colRefToIndex(ref) : nextFallbackIdx;
        nextFallbackIdx = colIdx + 1;

        const type = child.getAttribute('t');
        let val = '';

        if (type === 'inlineStr') {
          val = getElementsByLocalName(child, 't')
            .map((t) => t.textContent || '')
            .join('');
        } else {
          const vEl = getElementsByLocalName(child, 'v')[0];
          const raw = vEl ? vEl.textContent || '' : '';
          if (type === 's') {
            const sstIdx = Number(raw);
            val = Number.isInteger(sstIdx) && sharedStrings[sstIdx] !== undefined ? sharedStrings[sstIdx] : '';
          } else {
            val = raw;
          }
        }

        cells[colIdx] = String(val).trim();
      }

      if (cells.some((v) => v && v.length > 0)) {
        rows.push(cells);
      }
    });

    if (rows.length === 0) {
      return { headers: [], records: [] };
    }

    const headers = rows[0].map((h) => String(h || '').trim());
    const records = rows.slice(1).map((row) => {
      const obj = {};
      headers.forEach((h, idx) => {
        if (h) obj[h] = row[idx] !== undefined ? row[idx] : '';
      });
      obj.__cells = row;
      return obj;
    });

    return { headers, records };
  }

  function getField(record, targetHeader) {
    if (!record || !targetHeader) return '';
    if (record[targetHeader] !== undefined) return String(record[targetHeader]).trim();

    const normalized = targetHeader.trim().toLowerCase();
    for (const key of Object.keys(record)) {
      if (key === '__cells') continue;
      if (key.trim().toLowerCase() === normalized) {
        return String(record[key] || '').trim();
      }
    }
    return '';
  }

  async function loadCourseListFromXlsx(filePath, config) {
    const sheetName = config.courseListSheetName || '工作表1';
    const nameCol = config.courseNameColumn || '課程名稱';
    const fileIdCol = config.fileIdColumn || 'File_id';

    const { headers, records } = await fetchXlsxSheet(filePath, sheetName);
    const hasExpectedHeader = headers.some(
      (h) => h.trim().toLowerCase() === nameCol.trim().toLowerCase()
    );

    const courses = [];
    for (const rec of records) {
      let name = getField(rec, nameCol);
      let fileId = getField(rec, fileIdCol);

      if (!hasExpectedHeader && rec.__cells) {
        name = String(rec.__cells[0] || '').trim();
        fileId = String(rec.__cells[1] || '').trim();
      }

      if (!name) continue;
      courses.push({
        name,
        fileId: (global.SheetsLoader ? global.SheetsLoader.extractSheetId(fileId) : '') || fileId,
        excelFile: `./${encodeURIComponent(name)}.xlsx`
      });
    }

    if (courses.length === 0) {
      throw new Error(`在 Excel 分頁「${sheetName}」中找不到任何課程資料。`);
    }

    return courses;
  }

  async function loadStudentListFromXlsx(filePath, config) {
    const sheetName = config.studentSheetName || 'id_pass';
    const nameCol = config.studentNameColumn || 'name';

    const { headers, records } = await fetchXlsxSheet(filePath, sheetName);
    const hasNameCol = headers.some(
      (h) => h.trim().toLowerCase() === nameCol.trim().toLowerCase()
    );

    if (!hasNameCol) {
      throw new Error(
        `Excel 分頁「${sheetName}」中找不到標題為「${nameCol}」的欄位（目前偵測到：${
          headers.filter(Boolean).join('、') || '無'
        }）。`
      );
    }

    const seen = new Set();
    const students = [];
    for (const rec of records) {
      const name = getField(rec, nameCol);
      if (!name) continue;
      if (!seen.has(name)) {
        seen.add(name);
        students.push(name);
      }
    }

    if (students.length === 0) {
      throw new Error(`Excel 分頁「${sheetName}」的「${nameCol}」欄位中沒有學生資料。`);
    }

    return students;
  }

  global.XlsxLoader = {
    fetchXlsxSheet,
    loadCourseListFromXlsx,
    loadStudentListFromXlsx
  };
})(window);
