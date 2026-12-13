/**
 * 課堂隨機抽籤轉盤 — 主程式控制器
 * 負責課程下拉選單、Google 試算表串接、本週獨立紀錄儲存、轉盤抽籤與互動流程。
 */
(function () {
  'use strict';

  const CONFIG = window.WHEEL_CONFIG || {};
  const STORAGE_PREFIX = 'classroom_wheel_v1';
  const SHEET_ID_STORAGE_KEY = `${STORAGE_PREFIX}::course_sheet_id`;
  const LAST_COURSE_STORAGE_KEY = `${STORAGE_PREFIX}::last_course_key`;

  // DOM 節點
  const els = {
    weekBadge: document.getElementById('week-badge'),
    courseSelect: document.getElementById('course-select'),
    reloadBtn: document.getElementById('reload-btn'),
    muteBtn: document.getElementById('mute-btn'),
    muteIcon: document.getElementById('mute-icon'),
    muteLabel: document.getElementById('mute-label'),
    settingsBtn: document.getElementById('settings-btn'),

    statusBanner: document.getElementById('status-banner'),
    statusBannerCard: document.getElementById('status-banner-card'),
    statusBannerText: document.getElementById('status-banner-text'),
    statusBannerActions: document.getElementById('status-banner-actions'),

    activeCourseTitle: document.getElementById('active-course-title'),
    remainingCounter: document.getElementById('remaining-counter'),
    wheelCanvas: document.getElementById('wheel-canvas'),
    wheelPointer: document.getElementById('wheel-pointer'),
    hubSpinBtn: document.getElementById('hub-spin-btn'),
    spinBtn: document.getElementById('spin-btn'),
    stageLoading: document.getElementById('stage-loading'),
    stageLoadingText: document.getElementById('stage-loading-text'),

    recordsCourseMeta: document.getElementById('records-course-meta'),
    statTotal: document.getElementById('stat-total'),
    statRemaining: document.getElementById('stat-remaining'),
    statDrawn: document.getElementById('stat-drawn'),
    tabDrawn: document.getElementById('tab-drawn'),
    tabRemaining: document.getElementById('tab-remaining'),
    panelDrawn: document.getElementById('panel-drawn'),
    panelRemaining: document.getElementById('panel-remaining'),
    drawnList: document.getElementById('drawn-list'),
    drawnEmpty: document.getElementById('drawn-empty'),
    remainingChips: document.getElementById('remaining-chips'),
    remainingEmpty: document.getElementById('remaining-empty'),
    resetWeekBtn: document.getElementById('reset-week-btn'),

    confettiCanvas: document.getElementById('confetti-canvas'),

    winnerModal: document.getElementById('winner-modal'),
    winnerOrderLabel: document.getElementById('winner-order-label'),
    winnerName: document.getElementById('winner-name'),
    winnerCourse: document.getElementById('winner-course'),
    winnerConfirmBtn: document.getElementById('winner-confirm-btn'),

    settingsModal: document.getElementById('settings-modal'),
    settingsCloseBtn: document.getElementById('settings-close-btn'),
    settingsForm: document.getElementById('settings-form'),
    sheetIdInput: document.getElementById('sheet-id-input'),
    useDemoBtn: document.getElementById('use-demo-btn')
  };

  // 應用程式狀態
  const state = {
    weekInfo: getCurrentWeekInfo(),
    courseSheetId: resolveInitialSheetId(),
    courses: [],
    activeCourse: null,
    allStudents: [],
    drawnRecords: [], // [{ name, drawnAt }]
    usingDemoForCourse: false,
    pendingRemovalAfterModal: false
  };

  // 初始化子模組
  const sound = new window.SoundEngine();
  const confetti = new window.ConfettiEngine(els.confettiCanvas);
  let pointerResetTimer = null;

  const wheel = new window.LuckyWheel(els.wheelCanvas, {
    durationMs: CONFIG.spinDurationMs || 5000,
    onTick: (speedRatio) => {
      sound.playTick(speedRatio);
    },
    onPointerKick: (speedRatio) => {
      const kickDeg = -(12 + speedRatio * 18);
      els.wheelPointer.style.transform = `translateX(-50%) rotate(${kickDeg.toFixed(1)}deg)`;
      clearTimeout(pointerResetTimer);
      pointerResetTimer = setTimeout(() => {
        els.wheelPointer.style.transform = 'translateX(-50%) rotate(0deg)';
      }, 65);
    }
  });

  // -------------------------
  // 週次計算（週一至週日為本週，跨週自動重啟）
  // -------------------------
  function getCurrentWeekInfo(date = new Date()) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = d.getDay(); // 0=Sun, 1=Mon, ...
    const diffToMon = day === 0 ? -6 : 1 - day;
    const monday = new Date(d);
    monday.setDate(d.getDate() + diffToMon);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    // ISO 週次計算
    const thursday = new Date(monday);
    thursday.setDate(monday.getDate() + 3);
    const isoYear = thursday.getFullYear();
    const jan4 = new Date(isoYear, 0, 4);
    const jan4Day = jan4.getDay() || 7;
    const week1Mon = new Date(jan4);
    week1Mon.setDate(jan4.getDate() - (jan4Day - 1));
    const weekNo = Math.floor((monday - week1Mon) / (7 * 86400000)) + 1;

    const pad = (n) => String(n).padStart(2, '0');
    const weekKey = `${isoYear}-W${pad(weekNo)}`;
    const rangeText = `${pad(monday.getMonth() + 1)}/${pad(monday.getDate())}–${pad(
      sunday.getMonth() + 1
    )}/${pad(sunday.getDate())}`;

    return {
      weekKey,
      label: `${isoYear} 第 ${weekNo} 週 (${rangeText})`
    };
  }

  // -------------------------
  // 課程獨立儲存（courseKey + weekKey）
  // -------------------------
  function getCourseKey(course) {
    if (!course) return 'none';
    return course.fileId ? `id_${course.fileId}` : `name_${course.name}`;
  }

  function getDrawnStorageKey(course) {
    return `${STORAGE_PREFIX}::drawn::${state.weekInfo.weekKey}::${getCourseKey(course)}`;
  }

  function loadDrawnRecords(course) {
    if (!course) return [];
    try {
      const raw = localStorage.getItem(getDrawnStorageKey(course));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveDrawnRecords(course, records) {
    if (!course) return;
    try {
      localStorage.setItem(getDrawnStorageKey(course), JSON.stringify(records));
    } catch (_) {
      // 忽略瀏覽器隱私模式儲存限制
    }
  }

  function getRemainingStudents() {
    const drawnSet = new Set(state.drawnRecords.map((r) => r.name));
    return state.allStudents.filter((name) => !drawnSet.has(name));
  }

  // -------------------------
  // 試算表 ID 解析
  // -------------------------
  function resolveInitialSheetId() {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = window.SheetsLoader.extractSheetId(params.get('sheetId') || params.get('sheet'));
    if (fromUrl) {
      localStorage.setItem(SHEET_ID_STORAGE_KEY, fromUrl);
      return fromUrl;
    }

    const fromStorage = window.SheetsLoader.extractSheetId(localStorage.getItem(SHEET_ID_STORAGE_KEY));
    if (fromStorage) return fromStorage;

    return window.SheetsLoader.extractSheetId(CONFIG.courseListSheetId);
  }

  // -------------------------
  // UI 狀態提示
  // -------------------------
  function showBanner(type, message, actions = []) {
    els.statusBannerCard.className = `banner-card is-${type}`;
    els.statusBannerText.innerHTML = message;
    els.statusBannerActions.innerHTML = '';

    actions.forEach((act) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn btn-sm ${act.primary ? 'btn-primary' : 'btn-secondary'}`;
      btn.textContent = act.label;
      btn.addEventListener('click', act.onClick);
      els.statusBannerActions.appendChild(btn);
    });

    els.statusBanner.hidden = false;
  }

  function hideBanner() {
    els.statusBanner.hidden = true;
  }

  function setLoading(isLoading, message = '正在從 Google 試算表載入名單…') {
    els.stageLoadingText.textContent = message;
    els.stageLoading.hidden = !isLoading;
  }

  function updateMuteUI() {
    const muted = sound.isMuted();
    els.muteBtn.classList.toggle('is-muted', muted);
    els.muteBtn.setAttribute('aria-pressed', String(muted));
    els.muteIcon.textContent = muted ? '🔇' : '🔊';
    els.muteLabel.textContent = muted ? '已靜音' : '音效開';
  }

  // -------------------------
  // 載入課程清單與學生名單（優先讀取專案 Excel，亦支援 Google 試算表）
  // -------------------------
  async function loadCourses({ preferDemo = false } = {}) {
    hideBanner();
    setLoading(true, '正在載入課程清單…');

    let courses = [];
    let courseSourceBanner = false;

    if (!preferDemo && state.courseSheetId) {
      try {
        const sheetCourses = await window.SheetsLoader.loadCourseList(state.courseSheetId, CONFIG);
        courses = sheetCourses.map((c) => ({
          ...c,
          excelFile: `./${encodeURIComponent(c.name)}.xlsx`
        }));
      } catch (sheetErr) {
        // Google 試算表失敗時，嘗試退回專案內 Excel
        try {
          courses = await window.XlsxLoader.loadCourseListFromXlsx(
            CONFIG.localCourseListXlsx || './課堂抽籤課程清單.xlsx',
            CONFIG
          );
          courseSourceBanner = true;
          showBanner(
            'warning',
            `無法讀取課程清單 Google 試算表（${escapeHtml(
              sheetErr.message
            )}），已自動改讀專案內的 <code>課堂抽籤課程清單.xlsx</code>。`,
            [
              { label: '設定試算表 ID', onClick: openSettingsModal },
              { label: '重試連線', onClick: () => loadCourses() }
            ]
          );
        } catch (_) {
          courses = CONFIG.fallbackCourses || [];
          courseSourceBanner = true;
          showBanner(
            'warning',
            `無法讀取課程清單試算表（${escapeHtml(sheetErr.message)}），目前已改用內建課程清單。`,
            [
              { label: '設定試算表 ID', onClick: openSettingsModal },
              { label: '重試連線', onClick: () => loadCourses() }
            ]
          );
        }
      }
    } else {
      // 未指定 Google 試算表 ID 時，自動讀取專案內 課堂抽籤課程清單.xlsx
      try {
        courses = await window.XlsxLoader.loadCourseListFromXlsx(
          CONFIG.localCourseListXlsx || './課堂抽籤課程清單.xlsx',
          CONFIG
        );
      } catch (_) {
        courses = CONFIG.fallbackCourses || [];
      }
    }

    state.courses = courses;
    renderCourseDropdown();

    // 還原上次選擇的課程
    const savedCourseKey = localStorage.getItem(LAST_COURSE_STORAGE_KEY);
    let initialIndex = 0;
    if (savedCourseKey) {
      const idx = courses.findIndex((c) => getCourseKey(c) === savedCourseKey);
      if (idx >= 0) initialIndex = idx;
    }

    if (courses.length > 0) {
      els.courseSelect.value = String(initialIndex);
      await selectCourse(courses[initialIndex], {
        forceDemo: preferDemo,
        preserveBanner: courseSourceBanner
      });
    } else {
      setLoading(false);
      state.activeCourse = null;
      state.allStudents = [];
      state.drawnRecords = [];
      renderAll();
    }
  }

  function renderCourseDropdown() {
    els.courseSelect.innerHTML = '';
    if (state.courses.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '無可用課程';
      els.courseSelect.appendChild(opt);
      return;
    }

    state.courses.forEach((course, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = course.name;
      els.courseSelect.appendChild(opt);
    });
  }

  function applyLoadedStudents(course, students, sourceLabel) {
    state.allStudents = students;
    const validSet = new Set(students);
    state.drawnRecords = state.drawnRecords.filter((r) => validSet.has(r.name));
    saveDrawnRecords(course, state.drawnRecords);

    els.recordsCourseMeta.textContent = `目前課程：${course.name}（來源：${sourceLabel}）`;
    setLoading(false);
    renderAll();
  }

  async function selectCourse(course, { forceDemo = false, preserveBanner = false } = {}) {
    if (!course) return;
    if (wheel.isSpinning) return;

    state.activeCourse = course;
    state.usingDemoForCourse = false;
    localStorage.setItem(LAST_COURSE_STORAGE_KEY, getCourseKey(course));

    // 重新校對是否已跨入新的一週
    state.weekInfo = getCurrentWeekInfo();
    els.weekBadge.textContent = state.weekInfo.label;

    state.drawnRecords = loadDrawnRecords(course);
    els.activeCourseTitle.textContent = course.name;
    els.recordsCourseMeta.textContent = `目前課程：${course.name}（與其他課程獨立記錄）`;

    if (!preserveBanner) {
      hideBanner();
    }

    // 範例測試模式
    if (forceDemo) {
      loadDemoStudentsForCourse(course);
      return;
    }

    setLoading(true, `正在載入「${course.name}」學生名單…`);

    const excelPath = course.excelFile || `./${encodeURIComponent(course.name)}.xlsx`;

    // 1. 優先嘗試讀取專案內的班級 Excel（<課程名稱>.xlsx，分頁 id_pass，欄位 name）
    if (window.XlsxLoader) {
      try {
        const students = await window.XlsxLoader.loadStudentListFromXlsx(excelPath, CONFIG);
        applyLoadedStudents(course, students, `${course.name}.xlsx`);
        return;
      } catch (xlsxErr) {
        // 若檔案不存在 (404) 則靜默繼續嘗試 Google 試算表；若是格式錯誤則記錄原因
        if (xlsxErr && xlsxErr.status !== 404) {
          console.warn('讀取專案 Excel 失敗，改嘗試 Google 試算表：', xlsxErr);
        }
      }
    }

    // 2. 嘗試依 File_id 讀取 Google 試算表（分頁 id_pass，欄位 name）
    if (course.fileId) {
      try {
        const students = await window.SheetsLoader.loadStudentList(course.fileId, CONFIG);
        applyLoadedStudents(course, students, 'Google 試算表');
        return;
      } catch (sheetErr) {
        setLoading(false);
        state.allStudents = [];
        renderAll();
        showBanner(
          'error',
          `找不到專案內 <code>${escapeHtml(course.name)}.xlsx</code>，且無法載入 Google 試算表（File_id: <code>${escapeHtml(
            course.fileId
          )}</code>）：${escapeHtml(sheetErr.message)}`,
          [
            {
              label: '改用範例名單測試',
              onClick: () => loadDemoStudentsForCourse(course)
            },
            {
              label: '重試載入',
              onClick: () => selectCourse(course)
            }
          ]
        );
        return;
      }
    }

    // 3. 專案內無同名 Excel 且課程清單未填 File_id
    setLoading(false);
    state.allStudents = [];
    renderAll();
    showBanner(
      'warning',
      `課程「<strong>${escapeHtml(course.name)}</strong>」尚未上傳 <code>${escapeHtml(
        course.name
      )}.xlsx</code>，且尚未填寫 <code>File_id</code>。`,
      [
        {
          label: '使用範例名單體驗轉盤',
          onClick: () => loadDemoStudentsForCourse(course)
        },
        { label: '設定資料來源', onClick: openSettingsModal }
      ]
    );
  }

  function loadDemoStudentsForCourse(course) {
    const map = CONFIG.demoStudentsByCourse || {};
    const fallbackPool =
      map[course.name] || [
        '王小明', '林雅婷', '陳志豪', '張家寧', '李承翰',
        '黃冠霖', '吳宜樺', '劉柏宇', '蔡心瑜', '楊宗緯',
        '許佳穎', '鄭宇軒'
      ];

    state.allStudents = [...fallbackPool];
    state.usingDemoForCourse = true;
    const validSet = new Set(state.allStudents);
    state.drawnRecords = state.drawnRecords.filter((r) => validSet.has(r.name));
    saveDrawnRecords(course, state.drawnRecords);

    els.recordsCourseMeta.textContent = `目前課程：${course.name}（範例測試名單）`;
    setLoading(false);
    showBanner(
      'demo',
      `目前以「<strong>範例學生名單</strong>」展示課程「${escapeHtml(
        course.name
      )}」的轉盤功能（本週紀錄仍會依課程獨立保存）。若已上傳 <code>${escapeHtml(
        course.name
      )}.xlsx</code> 或開放 Google 試算表權限，點擊「重整名單」即可讀取真實名單。`,
      [
        { label: '設定試算表 ID', onClick: openSettingsModal },
        { label: '重整真實名單', onClick: () => selectCourse(course) }
      ]
    );
    renderAll();
  }

  // -------------------------
  // 畫面渲染
  // -------------------------
  function renderAll({ updateWheel = true } = {}) {
    const total = state.allStudents.length;
    const remaining = getRemainingStudents();
    const drawn = state.drawnRecords;

    els.remainingCounter.textContent = `${remaining.length} / ${total}`;
    els.statTotal.textContent = String(total);
    els.statRemaining.textContent = String(remaining.length);
    els.statDrawn.textContent = String(drawn.length);

    if (updateWheel) {
      wheel.setItems(remaining);
    }

    const canSpin = !wheel.isSpinning && remaining.length > 0;
    els.spinBtn.disabled = !canSpin;
    els.hubSpinBtn.disabled = !canSpin;
    els.hubSpinBtn.hidden = remaining.length === 0 && !wheel.isSpinning;
    els.resetWeekBtn.disabled = wheel.isSpinning || drawn.length === 0;

    if (wheel.isSpinning) {
      els.spinBtn.textContent = '轉盤抽籤中…';
    } else if (total > 0 && remaining.length === 0) {
      els.spinBtn.textContent = '本週全員皆已抽過';
    } else {
      els.spinBtn.textContent = '開始抽籤（5 秒）';
    }

    renderDrawnList(drawn);
    renderRemainingChips(remaining);
  }

  function renderDrawnList(drawn) {
    els.drawnList.innerHTML = '';
    els.drawnEmpty.hidden = drawn.length > 0;

    // 最新抽中的排在最上方，同時顯示本週第幾位序號
    for (let i = drawn.length - 1; i >= 0; i--) {
      const rec = drawn[i];
      const orderNum = i + 1;

      const li = document.createElement('li');
      li.className = 'student-list-item';

      const left = document.createElement('div');
      left.className = 'student-item-left';

      const badge = document.createElement('span');
      badge.className = 'order-badge';
      badge.textContent = `#${orderNum}`;

      const nameEl = document.createElement('span');
      nameEl.className = 'student-name';
      nameEl.textContent = rec.name;

      left.appendChild(badge);
      left.appendChild(nameEl);

      const right = document.createElement('div');
      right.style.display = 'flex';
      right.style.alignItems = 'center';
      right.style.gap = '6px';

      const timeEl = document.createElement('span');
      timeEl.className = 'student-time';
      timeEl.textContent = rec.drawnAt || '';

      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'restore-btn';
      restoreBtn.textContent = '放回';
      restoreBtn.title = `將 ${rec.name} 放回本週待抽轉盤`;
      restoreBtn.addEventListener('click', () => restoreSingleStudent(rec.name));

      right.appendChild(timeEl);
      right.appendChild(restoreBtn);

      li.appendChild(left);
      li.appendChild(right);
      els.drawnList.appendChild(li);
    }
  }

  function renderRemainingChips(remaining) {
    els.remainingChips.innerHTML = '';
    els.remainingEmpty.hidden = remaining.length > 0 || state.allStudents.length === 0;

    if (state.allStudents.length === 0) {
      els.remainingEmpty.hidden = false;
      els.remainingEmpty.textContent = '尚未載入學生名單';
      return;
    }

    els.remainingEmpty.textContent = '本週所有同學都已抽過！';
    remaining.forEach((name) => {
      const chip = document.createElement('span');
      chip.className = 'remaining-chip';
      chip.textContent = name;
      els.remainingChips.appendChild(chip);
    });
  }

  // -------------------------
  // 抽籤流程與名單管理
  // -------------------------
  async function handleSpin() {
    if (wheel.isSpinning || !state.activeCourse) return;

    // 若使用者直接再按一次，先同步移出前一位
    if (state.pendingRemovalAfterModal) {
      closeWinnerModal();
    }

    const remaining = getRemainingStudents();
    if (remaining.length === 0) return;

    // 確保在點擊事件當下解鎖瀏覽器音效環境
    sound.ensureContext();
    wheel.setItems(remaining);

    // 禁用按鈕與下拉選單避免抽籤中途切換
    els.courseSelect.disabled = true;
    els.reloadBtn.disabled = true;
    els.spinBtn.disabled = true;
    els.hubSpinBtn.disabled = true;
    els.resetWeekBtn.disabled = true;
    els.spinBtn.textContent = '轉盤抽籤中…';

    const result = await wheel.spin();

    els.courseSelect.disabled = false;
    els.reloadBtn.disabled = false;

    if (!result || !result.name) {
      renderAll();
      return;
    }

    // 立即寫入本週已抽名單（即使重新整理頁面也不會重複抽到）
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(
      2,
      '0'
    )}`;
    state.drawnRecords.push({
      name: result.name,
      drawnAt: timeStr
    });
    saveDrawnRecords(state.activeCourse, state.drawnRecords);

    // 播放中獎音效與全螢幕彩帶特效
    sound.playWinner();
    confetti.burst();

    // 暫時保留轉盤停在中獎者的畫面，待確認彈窗關閉後立即從轉盤移除該名同學
    state.pendingRemovalAfterModal = true;
    renderAll({ updateWheel: false });
    openWinnerModal(result.name, state.drawnRecords.length);
  }

  function openWinnerModal(name, orderNumber) {
    els.winnerOrderLabel.textContent = `本週第 ${orderNumber} 位中獎同學`;
    els.winnerName.textContent = name;
    els.winnerCourse.textContent = state.activeCourse ? state.activeCourse.name : '';
    els.winnerModal.hidden = false;
    els.winnerConfirmBtn.focus();
  }

  function closeWinnerModal() {
    els.winnerModal.hidden = true;
    if (state.pendingRemovalAfterModal) {
      state.pendingRemovalAfterModal = false;
      renderAll({ updateWheel: true });
    }
  }

  function restoreSingleStudent(studentName) {
    if (wheel.isSpinning || !state.activeCourse) return;
    state.drawnRecords = state.drawnRecords.filter((r) => r.name !== studentName);
    saveDrawnRecords(state.activeCourse, state.drawnRecords);
    sound.playReset();
    renderAll();
  }

  function handleResetWeek() {
    if (wheel.isSpinning || !state.activeCourse || state.drawnRecords.length === 0) return;

    const ok = window.confirm(
      `確定要重置「${state.activeCourse.name}」本週已抽名單（共 ${state.drawnRecords.length} 位）嗎？\n\n此操作只會影響目前課程，其他課程的紀錄不受影響。`
    );
    if (!ok) return;

    state.drawnRecords = [];
    saveDrawnRecords(state.activeCourse, []);
    sound.playReset();
    renderAll();
  }

  // -------------------------
  // 設定視窗
  // -------------------------
  function openSettingsModal() {
    els.sheetIdInput.value = state.courseSheetId || '';
    els.settingsModal.hidden = false;
    els.sheetIdInput.focus();
  }

  function closeSettingsModal() {
    els.settingsModal.hidden = true;
  }

  function handleSettingsSubmit(e) {
    e.preventDefault();
    const raw = els.sheetIdInput.value.trim();
    if (!raw) {
      localStorage.removeItem(SHEET_ID_STORAGE_KEY);
      state.courseSheetId = window.SheetsLoader.extractSheetId(CONFIG.courseListSheetId);
      closeSettingsModal();
      loadCourses();
      return;
    }

    const extracted = window.SheetsLoader.extractSheetId(raw);
    if (!extracted) {
      window.alert('無法辨識有效的 Google 試算表 ID，請確認貼上的網址或 ID 是否正確。');
      return;
    }

    state.courseSheetId = extracted;
    localStorage.setItem(SHEET_ID_STORAGE_KEY, extracted);
    closeSettingsModal();
    loadCourses();
  }

  // -------------------------
  // 分頁切換
  // -------------------------
  function switchTab(tab) {
    const isDrawn = tab === 'drawn';
    els.tabDrawn.classList.toggle('is-active', isDrawn);
    els.tabRemaining.classList.toggle('is-active', !isDrawn);
    els.tabDrawn.setAttribute('aria-selected', String(isDrawn));
    els.tabRemaining.setAttribute('aria-selected', String(!isDrawn));
    els.panelDrawn.hidden = !isDrawn;
    els.panelRemaining.hidden = isDrawn;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // -------------------------
  // 事件綁定與啟動
  // -------------------------
  function bindEvents() {
    els.courseSelect.addEventListener('change', (e) => {
      const idx = Number(e.target.value);
      if (!Number.isNaN(idx) && state.courses[idx]) {
        selectCourse(state.courses[idx]);
      }
    });

    els.reloadBtn.addEventListener('click', () => {
      if (wheel.isSpinning) return;
      loadCourses();
    });

    els.muteBtn.addEventListener('click', () => {
      sound.setMuted(!sound.isMuted());
      updateMuteUI();
      if (!sound.isMuted()) {
        sound.playTick(0.6);
      }
    });

    els.spinBtn.addEventListener('click', handleSpin);
    els.hubSpinBtn.addEventListener('click', handleSpin);
    els.resetWeekBtn.addEventListener('click', handleResetWeek);

    els.tabDrawn.addEventListener('click', () => switchTab('drawn'));
    els.tabRemaining.addEventListener('click', () => switchTab('remaining'));

    els.winnerConfirmBtn.addEventListener('click', closeWinnerModal);
    els.winnerModal.addEventListener('click', (e) => {
      if (e.target === els.winnerModal) closeWinnerModal();
    });

    els.settingsBtn.addEventListener('click', openSettingsModal);
    els.settingsCloseBtn.addEventListener('click', closeSettingsModal);
    els.settingsModal.addEventListener('click', (e) => {
      if (e.target === els.settingsModal) closeSettingsModal();
    });
    els.settingsForm.addEventListener('submit', handleSettingsSubmit);
    els.useDemoBtn.addEventListener('click', () => {
      closeSettingsModal();
      if (state.activeCourse) {
        loadDemoStudentsForCourse(state.activeCourse);
      } else {
        loadCourses({ preferDemo: true });
      }
    });

    // 鍵盤快捷鍵
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (!els.winnerModal.hidden) {
        if (e.key === 'Escape' || e.key === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          closeWinnerModal();
        }
        return;
      }

      if (!els.settingsModal.hidden) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeSettingsModal();
        }
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        handleSpin();
      }
    });
  }

  function init() {
    els.weekBadge.textContent = state.weekInfo.label;
    updateMuteUI();
    bindEvents();
    loadCourses();
  }

  init();
})();
