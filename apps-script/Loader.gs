/**
 * 程式碼.gs（自動更新版）—— 嘉友體育 穿線取拍系統
 * 只要貼這一次。真正的程式放在 GitHub，改好後約 10～15 分鐘會自動換成新版，不用重貼、不用重新部署。
 * Token、密碼、店家資料都在「設定.gs」，不會上傳，也不會被更新蓋掉。
 *
 * 第一次使用：貼上並儲存後，上方函式選「start」→ 執行 → 允許授權，再重新部署一次。
 */
const SOURCE = 'https://raw.githubusercontent.com/es8930309-dotcom/string-label/main/apps-script/Code.gs';
const CACHE_SECONDS = 600;
const MENU_NAME = '🏸 穿線系統';
let APP_ = null; // the program, compiled once per execution

// ---------- entry points (names are fixed: LINE, triggers and the sheet menu call them) ----------
function doGet() { return ContentService.createTextOutput('OK'); }
function doPost(e) { return app_().doPost(e); }
function onStatusEdit(e) { return app_().onStatusEdit(e); }

function onOpen() {
  const menu = SpreadsheetApp.getUi().createMenu(MENU_NAME);
  let labels = [];
  // opening the sheet may not fetch from the web, so the menu comes from the last loaded version
  try { labels = JSON.parse(PropertiesService.getScriptProperties().getProperty('APP_MENU') || '[]'); } catch (err) {}
  labels.slice(0, 12).forEach((label, i) => (label ? menu.addItem(label, 'menu' + i) : menu.addSeparator()));
  if (labels.length) menu.addSeparator();
  menu.addItem('立即更新程式', 'updateNow').addToUi();
}
function runMenu_(i) { const m = app_().menu[i]; if (m && m[1]) m[1](); }
function menu0() { runMenu_(0); }
function menu1() { runMenu_(1); }
function menu2() { runMenu_(2); }
function menu3() { runMenu_(3); }
function menu4() { runMenu_(4); }
function menu5() { runMenu_(5); }
function menu6() { runMenu_(6); }
function menu7() { runMenu_(7); }
function menu8() { runMenu_(8); }
function menu9() { runMenu_(9); }
function menu10() { runMenu_(10); }
function menu11() { runMenu_(11); }

/** 第一次使用時在編輯器執行一次：授權、檢查設定、下載程式 */
function start() {
  if (typeof CONFIG === 'undefined') throw new Error('找不到「設定.gs」。請先不要部署，截圖給 Claude。');
  if (!CONFIG.LINE_TOKEN || /在這裡/.test(CONFIG.LINE_TOKEN)) throw new Error('「設定.gs」的 LINE_TOKEN 還沒填');
  if (!CONFIG.API_KEY || /在這裡/.test(CONFIG.API_KEY)) throw new Error('「設定.gs」的 API_KEY 還沒填');
  const book = SpreadsheetApp.openById(SpreadsheetApp.getActiveSpreadsheet().getId());
  download_();
  if (!ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'onStatusEdit')) {
    ScriptApp.newTrigger('onStatusEdit').forSpreadsheet(book).onEdit().create();
  }
  console.log('成功 ✅ 接著請重新部署一次：部署 → 管理部署作業 → 編輯 → 新版本 → 部署');
}

function updateNow() {
  const ui = SpreadsheetApp.getUi();
  try {
    download_();
    ui.alert('已經是最新版 ✅\n選單如果有新項目，按 F5 就會出現。');
  } catch (err) {
    ui.alert('更新失敗，會繼續用原本的版本。\n' + (err.message || err));
  }
}

// ---------- loading ----------
function app_() {
  if (APP_) return APP_;
  const cache = CacheService.getScriptCache();
  const cached = cache.get('APP_CODE');
  if (cached) return (APP_ = compile_(cached));
  try {
    return download_();
  } catch (err) {
    // GitHub is down or the new version is broken: keep serving the last good one
    console.error('更新失敗，改用上一版：' + (err && err.message || err));
    const last = readLast_();
    if (!last) throw err;
    APP_ = compile_(last);
    cache.put('APP_CODE', last, 120);
    return APP_;
  }
}

function download_() {
  const res = UrlFetchApp.fetch(SOURCE + '?t=' + Date.now(), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('GitHub 回應 ' + res.getResponseCode());
  const code = res.getContentText('UTF-8');
  const app = compile_(code); // throws before anything is saved when the code is broken
  if (code !== readLast_()) saveLast_(code, app);
  CacheService.getScriptCache().put('APP_CODE', code, CACHE_SECONDS);
  return (APP_ = app);
}

function compile_(code) {
  const app = new Function('CONFIG', 'RICH_MENU', code + '\n;return APP_EXPORTS;')(
    CONFIG, typeof RICH_MENU === 'undefined' ? null : RICH_MENU);
  if (!app || typeof app.doPost !== 'function' || typeof app.onStatusEdit !== 'function' || !Array.isArray(app.menu)) {
    throw new Error('下載的程式不完整');
  }
  return app;
}

// a script property holds at most 9 KB, so the last good version is kept in pieces
function saveLast_(code, app) {
  const size = 2500, out = { APP_MENU: JSON.stringify(app.menu.map((m) => (m ? m[0] : ''))) };
  let n = 0;
  for (let i = 0; i < code.length; i += size) out['APP_' + n++] = code.slice(i, i + size);
  out.APP_PARTS = String(n);
  PropertiesService.getScriptProperties().setProperties(out);
}

function readLast_() {
  const all = PropertiesService.getScriptProperties().getProperties();
  const n = Number(all.APP_PARTS || 0);
  let code = '';
  for (let i = 0; i < n; i++) code += all['APP_' + i] || '';
  return code;
}
