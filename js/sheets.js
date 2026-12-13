/**
 * Google Sheets 公開資料讀取模組（使用 Google Visualization JSONP）
 * 無須後端伺服器，可直接於 GitHub Pages 讀取設為「知道連結的任何人皆可檢視」的試算表。
 */
(function (global) {
  'use strict';

  let callbackSeq = 0;

  /**
   * 從完整網址或純 ID 擷取 Google 試算表 ID
   */
  function extractSheetId(input) {
    if (!input) return '';
    const trimmed = String(input).trim();
    if (!trimmed || trimmed.includes('<課程清單試算表')) return '';

    const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (urlMatch) return urlMatch[1];

    const driveMatch = trimmed.match(/[?&]id=([a-zA-Z0-9-_]+)/);
    if (driveMatch) return driveMatch[1];

    const fileMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9-_]+)/);
    if (fileMatch) return fileMatch[1];

    if (/^[a-zA-Z0-9-_]{15,}$/.test(trimmed)) {
      return trimmed;
    }
    return '';
  }

  /**
   * 透過 Google Visualization JSONP 讀取指定試算表與分頁
   */
  function fetchSheetTable(sheetId, sheetName, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const cleanId = extractSheetId(sheetId);
      if (!cleanId) {
        reject(new Error('試算表 ID 格式無效或尚未設定。'));
        return;
      }

      const cbName = `__gvizSheetCb_${Date.now()}_${++callbackSeq}`;
      let settled = false;
      let scriptEl = null;

      const cleanup = () => {
        if (timerId) clearTimeout(timerId);
        if (scriptEl && scriptEl.parentNode) {
          scriptEl.parentNode.removeChild(scriptEl);
        }
        try {
          delete global[cbName];
        } catch (_) {
          global[cbName] = undefined;
        }
      };

      const timerId = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(
          new Error(
            '讀取 Google 試算表逾時，請確認網路連線，並檢查該試算表是否已設為「知道連結的任何人皆可檢視」。'
          )
        );
      }, timeoutMs);

      global[cbName] = function (response) {
        if (settled) return;
        settled = true;
        cleanup();

        if (!response || response.status === 'error') {
          const detail =
            response && response.errors && response.errors[0]
              ? response.errors[0].detailed_message || response.errors[0].message
              : '無法解析試算表資料';
          reject(new Error(`Google 試算表回傳錯誤：${detail}`));
          return;
        }

        if (!response.table) {
          reject(new Error('試算表中沒有可讀取的表格資料。'));
          return;
        }

        resolve(parseGvizTable(response.table));
      };

      const params = new URLSearchParams({
        sheet: sheetName,
        headers: '1',
        tqx: `out:json;responseHandler:${cbName}`
      });

      const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
        cleanId
      )}/gviz/tq?${params.toString()}`;

      scriptEl = document.createElement('script');
      scriptEl.src = url;
      scriptEl.async = true;
      scriptEl.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(
          new Error(
            '無法連線至該 Google 試算表（可能未開啟「知道連結的任何人皆可檢視」權限，或 ID 不正確）。'
          )
        );
      };

      document.head.appendChild(scriptEl);
    });
  }

  /**
   * 將 gviz response.table 轉成物件陣列（自動處理首列是否被識別為 header 的情況）
   */
  function parseGvizTable(table) {
    const rawCols = (table.cols || []).map((c) => (c && c.label ? String(c.label).trim() : ''));
    const rawRows = (table.rows || []).map((row) =>
      (row && row.c ? row.c : []).map((cell) => {
        if (!cell) return '';
        if (cell.v === null || cell.v === undefined) return '';
        return String(cell.f !== undefined && cell.f !== null ? cell.f : cell.v).trim();
      })
    );

    const hasLabels = rawCols.some((label) => label.length > 0);
    let headers = rawCols;
    let dataRows = rawRows;

    if (!hasLabels && rawRows.length > 0) {
      headers = rawRows[0].map((h) => String(h || '').trim());
      dataRows = rawRows.slice(1);
    }

    const records = dataRows
      .filter((row) => row.some((val) => val !== ''))
      .map((row) => {
        const obj = {};
        headers.forEach((header, idx) => {
          if (header) {
            obj[header] = row[idx] !== undefined ? row[idx] : '';
          }
        });
        obj.__cells = row;
        return obj;
      });

    return { headers, records };
  }

  /**
   * 依欄位名稱（忽略大小寫與前後空白）取得欄位值
   */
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

  /**
   * 讀取課程清單（分頁：工作表1；欄位：課程名稱、File_id）
   */
  async function loadCourseList(sheetId, config) {
    const sheetName = config.courseListSheetName || '工作表1';
    const nameCol = config.courseNameColumn || '課程名稱';
    const fileIdCol = config.fileIdColumn || 'File_id';

    const { headers, records } = await fetchSheetTable(sheetId, sheetName);

    const hasExpectedHeader = headers.some(
      (h) => h.trim().toLowerCase() === nameCol.trim().toLowerCase()
    );

    const courses = [];
    for (const rec of records) {
      let name = getField(rec, nameCol);
      let fileId = getField(rec, fileIdCol);

      // 若欄位標題略有差異，退回第一、二欄
      if (!hasExpectedHeader && rec.__cells) {
        name = String(rec.__cells[0] || '').trim();
        fileId = String(rec.__cells[1] || '').trim();
      }

      if (!name) continue;
      courses.push({
        name,
        fileId: extractSheetId(fileId) || fileId
      });
    }

    if (courses.length === 0) {
      throw new Error(`在分頁「${sheetName}」中找不到任何課程資料，請確認欄位標題為「${nameCol}」與「${fileIdCol}」。`);
    }

    return courses;
  }

  /**
   * 讀取單一課程的學生名單（分頁：id_pass；欄位：name）
   */
  async function loadStudentList(fileId, config) {
    const sheetName = config.studentSheetName || 'id_pass';
    const nameCol = config.studentNameColumn || 'name';

    const { headers, records } = await fetchSheetTable(fileId, sheetName);

    const hasNameCol = headers.some(
      (h) => h.trim().toLowerCase() === nameCol.trim().toLowerCase()
    );

    if (!hasNameCol) {
      throw new Error(
        `分頁「${sheetName}」中找不到標題為「${nameCol}」的欄位（目前偵測到欄位：${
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
      throw new Error(`分頁「${sheetName}」的「${nameCol}」欄位中沒有學生資料。`);
    }

    return students;
  }

  global.SheetsLoader = {
    extractSheetId,
    loadCourseList,
    loadStudentList
  };
})(window);
