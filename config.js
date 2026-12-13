/**
 * 課堂隨機抽籤轉盤 — 系統設定
 *
 * 支援兩種資料來源（自動整合）：
 * 1. 專案內 Excel 檔案（免設定權限、開箱即用）：
 *    - 課程清單：./課堂抽籤課程清單.xlsx（分頁「工作表1」，欄位：課程名稱、File_id）
 *    - 學生名單：./<課程名稱>.xlsx（分頁「id_pass」，欄位：name）
 * 2. Google 試算表：
 *    - 將下方 courseListSheetId 改為你的課程清單 Google 試算表 ID，
 *      或在網頁右上角「資料來源」貼上試算表 ID／網址，
 *      並確認試算表權限設為「知道連結的任何人 → 檢視者」。
 */
window.WHEEL_CONFIG = {
  // 專案內課程清單 Excel 路徑
  localCourseListXlsx: './課堂抽籤課程清單.xlsx',

  // 請替換為你的課程清單 Google 試算表 ID（留空或維持佔位符時，系統會自動讀取專案內 Excel）
  courseListSheetId: '<課程清單試算表 ID>',

  // 課程清單分頁與欄位名稱
  courseListSheetName: '工作表1',
  courseNameColumn: '課程名稱',
  fileIdColumn: 'File_id',

  // 各課程學生名單分頁與欄位名稱
  studentSheetName: 'id_pass',
  studentNameColumn: 'name',

  // 每次抽籤轉動時間（毫秒），預設 5 秒
  spinDurationMs: 5000,

  // 若本地 Excel 與 Google 試算表皆無法取得時的備用課程清單
  fallbackCourses: [
    {
      name: 'AI資料分析與行銷決策(行銷三甲)',
      fileId: '1Ta09RGxvicYnc90AVRkMIx1WRyd0b4rT',
      excelFile: `./${encodeURIComponent('AI資料分析與行銷決策(行銷三甲)')}.xlsx`
    },
    {
      name: 'AI資料分析與行銷決策(行銷三乙)',
      fileId: '',
      excelFile: `./${encodeURIComponent('AI資料分析與行銷決策(行銷三乙)')}.xlsx`
    },
    {
      name: 'Python機器學習與數位行銷(行銷碩一)',
      fileId: '',
      excelFile: `./${encodeURIComponent('Python機器學習與數位行銷(行銷碩一)')}.xlsx`
    }
  ],

  // 範例學生名單（供尚未上傳班級 Excel 或尚未開放 Google 試算表的課程快速測試）
  demoStudentsByCourse: {
    'AI資料分析與行銷決策(行銷三甲)': [
      '林宥辰', '陳品妤', '黃柏睿', '張語晴', '李承翰',
      '王芷寧', '吳宇謙', '劉佳穎', '蔡宇軒', '楊宜蓁'
    ],
    'AI資料分析與行銷決策(行銷三乙)': [
      '葉俊宏', '曾郁婷', '彭宇翔', '呂芷涵', '蘇柏睿',
      '盧思穎', '江明哲', '沈心妍', '廖翊安', '戴佩珊',
      '賴彥廷', '莊雅雯', '蕭柏諺', '鍾孟潔', '何奕辰'
    ],
    'Python機器學習與數位行銷(行銷碩一)': [
      '邱柏霖', '范姜雨潔', '梁凱翔', '魏廷翰', '余佩蓉',
      '羅翊宸', '唐詩雅', '施韋廷', '康家瑄', '游承翰',
      '胡品萱', '嚴紹宇'
    ]
  }
};
