/**
 * 程式碼.gs —— 嘉友體育 穿線取拍系統（Google 試算表 + LINE 官方帳號）
 * 推到 main 就會自動上線：試算表的 Apps Script 貼的是 Loader.gs，它會自己下載這個檔案。
 * 合併前先跑 node apps-script/test.js。新增權限（例如 DriveApp）或 onStatusEdit 以外的觸發條件，要改 Loader.gs 並請店家重貼。
 */
// ----------------------------------------------------------------------------
const SHEET_CUSTOMERS = '客人';
const SHEET_RECORDS = '穿線紀錄';
const C_HEAD = ['手機', '末三碼', '姓名', '暱稱', 'LINE名稱', 'LINE userId', '綁定時間', '備註'];
const R_HEAD = ['編號', '建立時間', '收拍日期', '標籤名字', '手機', '線種', '主線', '橫線', '預拉', '磅數', '完成', '狀態', '通知時間', '備註'];
const ST = { DOING: '穿線中', READY: '球拍完成' };
const OLD_READY = ['待取拍', '已取拍']; // earlier versions
const isReady = (v) => v === ST.READY || OLD_READY.indexOf(v) >= 0;
const MENU = { RACKET: '我的球拍', HISTORY: '穿線紀錄', CHANGE: '修改手機', INFO: '店家資訊' };

const welcome = () =>
  `歡迎加入${CONFIG.SHOP_NAME} 🏸\n\n` +
  '要穿線的朋友，請輸入手機號碼，例如 0912345678。\n' +
  '球拍穿好，我會用 LINE 通知您。\n' +
  '號碼只用來通知取拍和查穿線紀錄。\n\n' +
  '只報名臨打的朋友，不用填。';
const ASK_PHONE = '請輸入您的手機號碼完成綁定（10 碼，09 開頭，例如 0912345678）。';

// 臨打報名（LINE 登入後選一次名字）
const SIGNUP_URL = 'https://liff.line.me/2012739737-pAAqKAQy';
const PLAYER_COL = '球友名字'; // 「客人」分頁的欄位，從報名系統帶過來

// ---------- entry points ----------
function doGet() {
  return ContentService.createTextOutput('OK');
}

function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { body = {}; }

  // LINE webhook
  if (Array.isArray(body.events)) {
    body.events.forEach((ev) => {
      try { handleLineEvent(ev); } catch (err) { console.error(err && err.stack || err); }
    });
    return ContentService.createTextOutput('OK');
  }

  // label app API
  let out;
  try {
    if (!CONFIG.API_KEY || body.key !== CONFIG.API_KEY) throw new Error('店家密碼不正確');
    out = Object.assign({ ok: true }, handleApi(body.action, body));
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** 第一次使用、或更新程式後執行一次 */
function setup() {
  table(SHEET_CUSTOMERS, C_HEAD);
  let t = table(SHEET_RECORDS, R_HEAD);
  const sh = t.sh;
  // older sheets: add the 完成 checkbox column in front of 狀態
  if (t.h.indexOf('完成') < 0) {
    const sc = t.h.indexOf('狀態') + 1;
    sh.insertColumnBefore(sc);
    sh.getRange(1, sc).setValue('完成').setFontWeight('bold');
    t = table(SHEET_RECORDS, R_HEAD);
  }
  const doneCol = t.h.indexOf('完成') + 1, stCol = t.h.indexOf('狀態') + 1;
  // replace the old dropdown (穿線中/待取拍/已取拍) first, or renaming statuses is rejected
  const stRange = sh.getRange(2, stCol, sh.getMaxRows() - 1, 1);
  stRange.clearDataValidations();
  // old statuses → 球拍完成
  t.rows.forEach((r) => { if (OLD_READY.indexOf(r['狀態']) >= 0) updateRow(t, r, { '狀態': ST.READY }); });
  // checkboxes for existing rows, ticked when already done
  if (t.rows.length) {
    const box = sh.getRange(2, doneCol, t.rows.length, 1);
    box.clearContent(); box.setNumberFormat('General'); box.insertCheckboxes();
    t.rows.forEach((r, i) => { if (isReady(r['狀態'])) box.getCell(i + 1, 1).check(); });
  }
  stRange.setDataValidation(statusRule());
  // 勾「完成」或改狀態時自動傳 LINE 通知
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const has = ScriptApp.getProjectTriggers().some((tr) => tr.getHandlerFunction() === 'onStatusEdit');
  if (!has) ScriptApp.newTrigger('onStatusEdit').forSpreadsheet(book).onEdit().create();
  book.toast('設定完成：勾選「完成」就會通知客人', '嘉友穿線系統', 8);
}

function statusRule() {
  return SpreadsheetApp.newDataValidation()
    .requireValueInList([ST.DOING, ST.READY], true).setAllowInvalid(false).build();
}

// ---------- spreadsheet menu (computer use) ----------
// null = separator. Loader.gs shows at most 12 entries.
const SHEET_MENU = [
  ['球拍完成，通知客人（選取的列）', menuReady],
  null,
  ['比對舊紀錄（找出可能是誰的）', suggestOldRecords],
  ['套用比對結果（寫入手機）', applySuggestions],
  null,
  ['帶出球友名字（從報名系統）', menuPlayers],
  ['刪除重複的穿線紀錄', removeDuplicates],
  ['重新設定（更新程式後執行）', setup],
];

function onOpen() {
  const menu = SpreadsheetApp.getUi().createMenu('🏸 穿線系統');
  SHEET_MENU.forEach((m) => (m ? menu.addItem(m[0], m[1].name) : menu.addSeparator()));
  menu.addToUi();
}

// what Loader.gs（自動更新版）uses
const APP_EXPORTS = { doPost, onStatusEdit, menu: SHEET_MENU };

function selectedRecordIds() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const sh = book.getActiveSheet();
  if (sh.getName() !== SHEET_RECORDS) throw new Error(`請先到「${SHEET_RECORDS}」分頁，選取要處理的列`);
  const idCol = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].indexOf('編號') + 1;
  const ids = [];
  sh.getActiveRangeList().getRanges().forEach((rg) => {
    for (let r = rg.getRow(); r < rg.getRow() + rg.getNumRows(); r++) {
      if (r < 2) continue;
      const id = sh.getRange(r, idCol).getDisplayValue();
      if (id && ids.indexOf(id) < 0) ids.push(id);
    }
  });
  if (!ids.length) throw new Error('請先點選要處理的那一列（可以一次選好幾列）');
  return ids;
}

function readyMessage(who, res) {
  if (res.needChoice) return `${who}：末三碼有好幾位客人，請先在「手機」欄填完整手機號碼，再試一次`;
  return res.notified ? `${who}：已傳 LINE 通知 ✅` : `${who}：已改成球拍完成（${res.reason}）`;
}

function menuReady() {
  const ui = SpreadsheetApp.getUi();
  try {
    const out = withLock(() => selectedRecordIds().map((id) => {
      const { r } = findRecord(id);
      return readyMessage(r['標籤名字'], markReady(id));
    }));
    ui.alert('球拍完成', out.join('\n'), ui.ButtonSet.OK);
  } catch (err) {
    ui.alert(String(err.message || err));
  }
}

/** 由 setup() 安裝的觸發條件：勾選「完成」或把狀態改成「球拍完成」時執行 */
function onStatusEdit(e) {
  const rg = e && e.range;
  if (!rg || rg.getSheet().getName() !== SHEET_RECORDS || rg.getRow() < 2 || rg.getNumRows() !== 1) return;
  const sh = rg.getSheet();
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
  const col = rg.getColumn();
  const isDone = col === head.indexOf('完成') + 1, isStatus = col === head.indexOf('狀態') + 1;
  if (!isDone && !isStatus) return;
  const id = sh.getRange(rg.getRow(), head.indexOf('編號') + 1).getDisplayValue();
  if (!id) return;
  const value = String(e.value || '').toUpperCase();
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const finish = (isDone && value === 'TRUE') || (isStatus && String(e.value) === ST.READY);
  const undo = (isDone && value === 'FALSE') || (isStatus && String(e.value) === ST.DOING);
  try {
    if (finish) {
      const { r } = findRecord(id);
      const res = withLock(() => markReady(id));
      if (res.needChoice) {
        withLock(() => markDoing(id));
        book.toast('末三碼有好幾位客人：請先在「手機」欄填完整手機號碼，再勾一次', '沒有傳通知', 10);
      } else {
        book.toast(readyMessage(r['標籤名字'], res), '球拍完成', 6);
      }
    } else if (undo) {
      withLock(() => markDoing(id));
    }
  } catch (err) {
    book.toast(String(err.message || err), '錯誤', 10);
  }
}

// ---------- sheet helpers ----------
function table(name, head) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sh = book.getSheetByName(name);
  if (!sh) sh = book.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat('@'); // keep leading zeros
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const values = sh.getDataRange().getDisplayValues();
  const h = values[0];
  const rows = values.slice(1).map((r, i) => {
    const o = { _row: i + 2 };
    h.forEach((k, j) => { o[k] = r[j]; });
    return o;
  });
  return { sh, h, rows };
}

function appendRow(t, obj) {
  const r = t.sh.getLastRow() + 1;
  const range = t.sh.getRange(r, 1, 1, t.h.length);
  range.setNumberFormat('@');
  range.setValues([t.h.map((k) => (obj[k] === undefined || obj[k] === null ? '' : String(obj[k])))]);
  const o = Object.assign({ _row: r }, obj);
  t.rows.push(o);
  return o;
}

function updateRow(t, row, patch) {
  Object.keys(patch).forEach((k) => {
    const j = t.h.indexOf(k);
    if (j < 0) return;
    const cell = t.sh.getRange(row._row, j + 1);
    cell.setNumberFormat('@');
    cell.setValue(String(patch[k]));
    row[k] = String(patch[k]);
  });
}

function withLock(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function now() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
}

function normPhone(text) {
  let d = String(text || '').replace(/[\s\-()]/g, '');
  if (/^\+?886/.test(d)) d = '0' + d.replace(/^\+?886/, '');
  return /^09\d{8}$/.test(d) ? d : '';
}

function maskPhone(p) {
  return p ? `${p.slice(0, 4)}-***-${p.slice(7)}` : '';
}

function customerName(c) {
  return (c && (c['姓名'] || c['LINE名稱'])) || '';
}

function recordLine(r) {
  return [r['線種'], r['磅數']].filter(Boolean).join(' ');
}

function shortDate(d) {
  const m = String(d || '').match(/\d{4}[-/](\d{2})[-/](\d{2})/);
  return m ? `${m[1]}/${m[2]}` : d;
}

// ---------- LINE ----------
function lineApi(path, payload, method) {
  const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/' + path, {
    method: method || 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + CONFIG.LINE_TOKEN },
    payload: payload ? JSON.stringify(payload) : undefined,
    muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  if (code >= 300) throw new Error(`LINE ${code}: ${res.getContentText()}`);
  const txt = res.getContentText();
  return txt ? JSON.parse(txt) : {};
}

function reply(token, text) {
  if (!token) return;
  lineApi('message/reply', { replyToken: token, messages: [{ type: 'text', text }] });
}

function push(userId, text) {
  lineApi('message/push', { to: userId, messages: [{ type: 'text', text }] });
}

function profileName(userId) {
  try { return lineApi('profile/' + userId, null, 'get').displayName || ''; } catch (err) { return ''; }
}

// the whole message is a number starting like a Taiwan mobile, whatever its length
function looksLikeMobile(text) {
  if (!/^[+\d\s()-]+$/.test(text)) return false;
  return /^(09|9|8869|88609)\d{6,}$/.test(text.replace(/\D/g, ''));
}

function handleLineEvent(ev) {
  const uid = ev.source && ev.source.userId;
  if (!uid || (ev.source.type && ev.source.type !== 'user')) return;
  const cache = CacheService.getScriptCache();
  const customers = table(SHEET_CUSTOMERS, C_HEAD);
  const cust = customers.rows.find((c) => c['LINE userId'] === uid);

  if (ev.type === 'follow') {
    reply(ev.replyToken, cust
      ? `歡迎回來 🏸 您已綁定手機 ${maskPhone(cust['手機'])}。`
      : welcome());
    return;
  }
  if (ev.type !== 'message' || !ev.message || ev.message.type !== 'text') return;

  const text = String(ev.message.text || '').trim();
  const phone = normPhone(text);
  const rebinding = cache.get('rebind:' + uid);

  if (phone && (!cust || rebinding)) {
    reply(ev.replyToken, bindPhone(uid, phone));
    cache.remove('rebind:' + uid);
    return;
  }
  if (phone && cust) {
    // a bound customer typing a number: only their own records, never someone else's
    reply(ev.replyToken, phone === cust['手機']
      ? myHistory(cust)
      : `您綁定的是 ${maskPhone(cust['手機'])}，只能查詢這支號碼的穿線紀錄。\n要改綁新號碼，請輸入：修改手機`);
    return;
  }

  if (CONFIG.REPLIES && Object.prototype.hasOwnProperty.call(CONFIG.REPLIES, text)) {
    reply(ev.replyToken, CONFIG.REPLIES[text]);
    return;
  }

  switch (text) {
    case MENU.INFO:
    case '店面在哪':
      reply(ev.replyToken, CONFIG.SHOP_INFO);
      return;
    case MENU.CHANGE:
      cache.put('rebind:' + uid, '1', 600);
      reply(ev.replyToken, '請輸入新的手機號碼（10 碼，09 開頭）。\n10 分鐘內有效。');
      return;
    case MENU.RACKET:
      reply(ev.replyToken, cust ? myRackets(cust) : ASK_PHONE);
      return;
    case MENU.HISTORY:
      reply(ev.replyToken, cust ? myHistory(cust) : ASK_PHONE);
      return;
  }

  // contains-match keywords, e.g. 「羽技非凡」
  const kw = Object.keys(CONFIG.KEYWORDS || {}).find((k) => text.indexOf(k) >= 0);
  if (kw) {
    reply(ev.replyToken, CONFIG.KEYWORDS[kw]);
    return;
  }
  // e.g. 「我想穿線」 → stringing history
  if ((CONFIG.HISTORY_WORDS || []).some((w) => text.indexOf(w) >= 0)) {
    reply(ev.replyToken, cust ? myHistory(cust) : ASK_PHONE);
    return;
  }

  // an unbound customer mistyped a mobile number: say so. Ordinary chat gets no reminder.
  if (!cust && looksLikeMobile(text)) {
    reply(ev.replyToken, '號碼格式不太對喔。' + ASK_PHONE);
    return;
  }
  // other messages: no auto reply, so the shop can chat by hand
}

function bindPhone(uid, phone) {
  return withLock(() => {
    const t = table(SHEET_CUSTOMERS, C_HEAD);
    const owner = t.rows.find((c) => c['手機'] === phone);
    const mine = t.rows.find((c) => c['LINE userId'] === uid);
    if (owner && owner['LINE userId'] && owner['LINE userId'] !== uid) {
      return '這個號碼已經綁定其他 LINE 帳號了。如需更改，請洽店家。';
    }
    if (owner && owner !== mine) {
      // number was added by the shop without LINE: attach this LINE account
      updateRow(t, owner, { 'LINE userId': uid, 'LINE名稱': profileName(uid), '綁定時間': now() });
      if (mine) updateRow(t, mine, { 'LINE userId': '', '備註': '已改綁 ' + maskPhone(phone) });
    } else if (mine) {
      const old = mine['手機'];
      updateRow(t, mine, { '手機': phone, '末三碼': phone.slice(-3), '綁定時間': now() });
      // move this customer's records to the new number
      const rec = table(SHEET_RECORDS, R_HEAD);
      rec.rows.filter((r) => old && r['手機'] === old).forEach((r) => updateRow(rec, r, { '手機': phone }));
    } else {
      const name = profileName(uid);
      appendRow(t, {
        '手機': phone, '末三碼': phone.slice(-3), '姓名': name, 'LINE名稱': name,
        'LINE userId': uid, '綁定時間': now(),
      });
    }
    const done = `綁定完成 ✅\n手機：${maskPhone(phone)}\n\n球拍穿好時會用 LINE 通知您。\n以後輸入手機號碼，或按選單的「穿線紀錄」，都能查詢。`;
    const hist = myHistory({ '手機': phone });
    const out = hist.indexOf('📋') === 0 ? done + '\n\n' + hist : done;
    if (mine) return out; // only changed the number: no sign-up link again
    let player = '';
    try { player = syncPlayers()[uid] || ''; } catch (err) { console.error(err); } // never block the binding
    return out + (player
      ? '\n\n要報名臨打，點這裡：\n'
      : '\n\n要報名臨打，點這裡選一次名字就好：\n') + SIGNUP_URL;
  });
}

// ---------- player names from the sign-up system ----------
// Reads only LINE ID and 名字 from the sign-up spreadsheet, and never writes to it: phone numbers stay here.
function readPlayers() {
  const id = PropertiesService.getScriptProperties().getProperty('SIGNUP_SHEET_ID');
  if (!id) return null;
  const sh = SpreadsheetApp.openById(id).getSheetByName('LINE綁定');
  if (!sh) throw new Error('報名試算表裡找不到「LINE綁定」分頁');
  const v = sh.getDataRange().getDisplayValues();
  const u = v[0].indexOf('LINE ID'), n = v[0].indexOf('名字');
  if (u < 0 || n < 0) throw new Error('「LINE綁定」分頁找不到「LINE ID」或「名字」欄');
  const out = {};
  v.slice(1).forEach((r) => { if (r[u].trim()) out[r[u].trim()] = r[n].trim(); });
  return out;
}

/** 把報名系統選的名字寫進「客人」分頁的「球友名字」欄，回傳 { LINE ID: 名字 } */
function syncPlayers() {
  const players = readPlayers();
  if (!players) return {};
  let t = table(SHEET_CUSTOMERS, C_HEAD);
  if (t.h.indexOf(PLAYER_COL) < 0) {
    t.sh.getRange(1, t.h.length + 1).setValue(PLAYER_COL).setFontWeight('bold');
    t = table(SHEET_CUSTOMERS, C_HEAD);
  }
  t.rows.forEach((c) => {
    const name = players[c['LINE userId']] || '';
    if (name !== (c[PLAYER_COL] || '')) updateRow(t, c, { [PLAYER_COL]: name });
  });
  return players;
}

// customers often pick their name after binding: refresh when the shop looks someone up, at most every 10 minutes
function refreshPlayers() {
  const cache = CacheService.getScriptCache();
  if (cache.get('players')) return;
  cache.put('players', '1', 600);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try { syncPlayers(); } catch (err) { console.error(err); } finally { lock.releaseLock(); }
}

function menuPlayers() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getScriptProperties();
  try {
    if (!props.getProperty('SIGNUP_SHEET_ID')) {
      const ans = ui.prompt('第一次使用', '請貼上臨打團報名試算表的網址：', ui.ButtonSet.OK_CANCEL);
      if (ans.getSelectedButton() !== ui.Button.OK) return;
      const m = ans.getResponseText().match(/\/d\/([\w-]{20,})/);
      if (!m) throw new Error('這不像試算表的網址，請重新複製一次');
      props.setProperty('SIGNUP_SHEET_ID', m[1]);
      try { readPlayers(); } catch (err) { props.deleteProperty('SIGNUP_SHEET_ID'); throw err; }
    }
    withLock(syncPlayers);
    const n = table(SHEET_CUSTOMERS, C_HEAD).rows.filter((c) => c[PLAYER_COL]).length;
    ui.alert(`完成：${n} 位客人有球友名字，寫在「${SHEET_CUSTOMERS}」分頁的「${PLAYER_COL}」欄。\n之後會自動更新。`);
  } catch (err) {
    ui.alert(String(err.message || err));
  }
}

function myRackets(cust) {
  // all rackets still being strung, plus the 3 most recently finished (no time limit)
  const mine = table(SHEET_RECORDS, R_HEAD).rows.filter((r) => r['手機'] === cust['手機']).reverse();
  const list = mine.filter((r) => r['狀態'] === ST.DOING)
    .concat(mine.filter((r) => isReady(r['狀態'])).slice(0, 3));
  if (!list.length) return '目前沒有寄放在店裡的球拍喔 🏸';
  return '🏸 您的球拍\n\n' + list.map((r) =>
    (isReady(r['狀態']) ? `✅ 球拍完成${r['通知時間'] ? '（' + shortDate(r['通知時間']) + '）' : ''}` : '⏳ 穿線中') +
    `\n${recordLine(r)}（${shortDate(r['收拍日期'])} 收拍）`).join('\n\n');
}

function myHistory(cust) {
  const list = table(SHEET_RECORDS, R_HEAD).rows.filter((r) => r['手機'] === cust['手機']).reverse().slice(0, 10);
  if (!list.length) return '還沒有穿線紀錄喔。';
  return '📋 最近的穿線紀錄\n\n' + list.map((r) =>
    `${shortDate(r['收拍日期'])}　${recordLine(r)}　${r['狀態'] === ST.DOING ? '⏳穿線中' : '✅完成'}`).join('\n');
}

// ---------- label app API ----------
function handleApi(action, b) {
  switch (action) {
    case 'ping': return { shop: CONFIG.SHOP_NAME };
    case 'lookup': refreshPlayers(); return { customers: lookup(b.q) };
    case 'create': return withLock(() => createRecord(b));
    case 'list': return { records: listOpen() };
    case 'ready': return withLock(() => markReady(b.id, b.phone));
    case 'meta': return { items: fetchMeta(b.urls) };
    default: throw new Error('未知的動作：' + action);
  }
}

// 暱稱：店家幫熟客取的名字（例如標籤上印的「皮卡中」），可以有好幾個，用「、」分開
function aliasesOf(c) {
  return String(c['暱稱'] || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
}

/** exact = 這個名字以前就確認過是這位客人（暱稱、姓名或完整手機一模一樣），可以自動帶入 */
function isExact(c, q) {
  return !/^\d{1,9}$/.test(q) &&
    (aliasesOf(c).indexOf(q) >= 0 || customerName(c) === q || c['LINE名稱'] === q || c['手機'] === normPhone(q));
}

function custOut(c, q) {
  const player = c[PLAYER_COL], name = customerName(c);
  return { phone: c['手機'], name: player && player !== name ? `${name}（${player}）` : name, bound: !!c['LINE userId'], exact: isExact(c, q || '') };
}

function lookup(q) {
  q = String(q || '').trim();
  if (!q) return [];
  const rows = table(SHEET_CUSTOMERS, C_HEAD).rows.filter((c) => c['手機']);
  const hit = /^\d{3}$/.test(q)
    ? rows.filter((c) => c['末三碼'] === q)
    : rows.filter((c) => isExact(c, q) || aliasesOf(c).some((a) => a.indexOf(q) >= 0) ||
        customerName(c).indexOf(q) >= 0 || String(c['LINE名稱']).indexOf(q) >= 0 ||
        String(c[PLAYER_COL] || '').indexOf(q) >= 0);
  hit.sort((a, b) => isExact(b, q) - isExact(a, q));
  return hit.slice(0, 10).map((c) => custOut(c, q));
}

/** 店家點選過「皮卡中 = 這位客人」，記成暱稱，下次輸入「皮卡中」就會自動帶入 */
function addAlias(phone, name) {
  if (!phone || !name || /^\d+$/.test(name)) return;
  let t = table(SHEET_CUSTOMERS, C_HEAD);
  const c = t.rows.find((x) => x['手機'] === phone);
  if (!c || isExact(c, name)) return;
  if (t.h.indexOf('暱稱') < 0) { // older sheet: add the column at the end
    t.sh.getRange(1, t.h.length + 1).setValue('暱稱').setFontWeight('bold');
    t = table(SHEET_CUSTOMERS, C_HEAD);
  }
  const row = t.rows.find((x) => x['手機'] === phone);
  updateRow(t, row, { '暱稱': aliasesOf(row).concat(name).join('、') });
}

function createRecord(b) {
  const name = String(b.name || '').trim();
  if (!name) throw new Error('缺少末三碼或名字');
  let phone = normPhone(b.phone);
  if (phone) {
    addAlias(phone, name);
  } else {
    // only link on its own when the name was confirmed before; 末三碼 always needs a tap
    const hit = lookup(name).filter((c) => c.exact);
    if (hit.length === 1) phone = hit[0].phone;
  }
  const t = table(SHEET_RECORDS, R_HEAD);
  const id = String(b.id || '') ||
    'R' + Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyMMddHHmmss') + Utilities.getUuid().slice(0, 4).toUpperCase();
  const dup = t.rows.find((r) => r['編號'] === id);
  if (dup) return { id, phone: dup['手機'] }; // retry of a record already saved
  appendRow(t, {
    '編號': id, '建立時間': now(), '收拍日期': b.date || '', '標籤名字': name, '手機': phone,
    '線種': b.string || '', '主線': b.main || '', '橫線': b.cross || '', '預拉': b.pre ? b.pre + '%' : '',
    '磅數': b.tension || '', '狀態': ST.DOING,
  });
  const last = t.sh.getLastRow();
  t.sh.getRange(last, t.h.indexOf('狀態') + 1).setDataValidation(statusRule());
  if (t.h.indexOf('完成') >= 0) { // column is added by setup()
    const box = t.sh.getRange(last, t.h.indexOf('完成') + 1);
    box.clearContent(); box.setNumberFormat('General'); box.insertCheckboxes();
  }
  return { id, phone };
}

function listOpen() {
  const cust = {};
  table(SHEET_CUSTOMERS, C_HEAD).rows.forEach((c) => { if (c['手機']) cust[c['手機']] = c; });
  return table(SHEET_RECORDS, R_HEAD).rows
    .filter((r) => r['狀態'] === ST.DOING)
    .reverse().slice(0, 100)
    .map((r) => {
      const c = cust[r['手機']];
      return {
        id: r['編號'], date: r['收拍日期'], name: r['標籤名字'], phone: r['手機'],
        customer: c ? customerName(c) : '', bound: !!(c && c['LINE userId']),
        string: r['線種'], tension: r['磅數'], status: r['狀態'], notified: r['通知時間'],
      };
    });
}

function findRecord(id) {
  const t = table(SHEET_RECORDS, R_HEAD);
  const r = t.rows.find((x) => x['編號'] === id);
  if (!r) throw new Error('找不到這筆紀錄：' + id);
  return { t, r };
}

function markReady(id, phoneIn) {
  const { t, r } = findRecord(id);
  let phone = normPhone(phoneIn) || r['手機'];
  if (!phone) {
    const hit = lookup(r['標籤名字']);
    const exact = hit.filter((c) => c.exact);
    if (exact.length === 1) phone = exact[0].phone;
    else if (hit.length) return { needChoice: true, candidates: hit }; // even one: let the shop confirm
  }
  if (phone && phone !== r['手機']) updateRow(t, r, { '手機': phone });

  const c = phone && table(SHEET_CUSTOMERS, C_HEAD).rows.find((x) => x['手機'] === phone);
  let notified = false, reason = '';
  if (!c || !c['LINE userId']) {
    reason = '客人還沒綁定 LINE，沒有傳通知';
  } else {
    try {
      push(c['LINE userId'],
        `${customerName(c) ? customerName(c) + ' 您好，' : ''}您的球拍穿好了 🏸\n\n` +
        `線種：${r['線種'] || '-'}\n磅數：${r['磅數'] || '-'}\n\n歡迎來${CONFIG.SHOP_NAME}取拍！`);
      notified = true;
    } catch (err) {
      reason = '通知失敗：' + (err.message || err);
    }
  }
  updateRow(t, r, Object.assign({ '狀態': ST.READY }, notified ? { '通知時間': now() } : {}));
  setDone(t, r, true);
  return { notified, reason };
}

function markDoing(id) {
  const { t, r } = findRecord(id);
  updateRow(t, r, { '狀態': ST.DOING });
  setDone(t, r, false);
}

function setDone(t, r, on) {
  const j = t.h.indexOf('完成');
  if (j < 0) return;
  const cell = t.sh.getRange(r._row, j + 1);
  if (on) cell.check(); else cell.uncheck();
}

// ---------- 社群收藏整理：幫連結抓標題（links/ 頁面用） ----------
// 一次最多 20 個網址；YouTube 走官方 oEmbed，其他抓網頁的 og:title / og:description / <title>。
// FB、小紅書、有防爬驗證的網站通常只回登入頁，會被當成沒抓到。
const META_GENERIC = /^(instagram|threads|facebook|小红书|小紅書|rednote|youtube|x|log in.*|登入.*|login.*|error.*|.*security check.*)$/i;

function fetchMeta(urls) {
  urls = (Array.isArray(urls) ? urls : []).filter((u) => /^https?:\/\//i.test(String(u))).slice(0, 20);
  if (!urls.length) return [];
  const reqs = urls.map((u) => {
    const yt = /(^|\.)(youtube\.com|youtu\.be)$/i.test(hostOf(u));
    return {
      url: yt ? 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(u) : u,
      muteHttpExceptions: true, followRedirects: true, validateHttpsCertificates: true,
      headers: { 'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.6' },
    };
  });
  let res = [];
  try { res = UrlFetchApp.fetchAll(reqs); } catch (err) { res = []; }
  return urls.map((u, i) => {
    const r = res[i];
    const out = { url: u, title: '', desc: '' };
    if (!r || r.getResponseCode() >= 400) return out;
    let text = '';
    try { text = r.getContentText(); } catch (err) { return out; }
    if (reqs[i].url !== u) {                                  // YouTube oEmbed
      try { const j = JSON.parse(text); out.title = j.title || ''; out.desc = j.author_name || ''; } catch (err) {}
      return out;
    }
    const head = text.slice(0, 300000);
    const meta = (name) => {
      const re1 = new RegExp('<meta[^>]+(?:property|name)=["\']' + name + '["\'][^>]*content=["\']([^"\']*)', 'i');
      const re2 = new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name)=["\']' + name + '["\']', 'i');
      const m = head.match(re1) || head.match(re2);
      return m ? decodeEntities(m[1]).trim() : '';
    };
    const t = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    let title = meta('og:title') || meta('twitter:title') || (t ? decodeEntities(t[1]).trim() : '');
    let desc = meta('og:description') || meta('description') || meta('twitter:description');
    if (META_GENERIC.test(title)) title = '';
    if (META_GENERIC.test(desc) || /log in|登入|sign up/i.test(desc) && !title) desc = '';
    out.title = title.replace(/\s+/g, ' ').slice(0, 200);
    out.desc = desc.replace(/\s+/g, ' ').slice(0, 300);
    return out;
  });
}

function hostOf(u) {
  const m = String(u).match(/^https?:\/\/([^\/?#:]+)/i);
  return m ? m[1].toLowerCase() : '';
}

function decodeEntities(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

// ---------- rich menu ----------
/** 建立圖文選單並設成所有好友的預設選單（執行一次就好；換圖片或按鈕後再執行一次） */
function setupRichMenu() {
  const old = (lineApi('richmenu/list', null, 'get').richmenus || []).map((m) => m.richMenuId);
  const id = lineApi('richmenu', {
    size: { width: 2500, height: 1686 },
    selected: true,
    name: CONFIG.SHOP_NAME + ' 選單',
    chatBarText: '選單',
    areas: RICH_MENU.areas.map(([x, y, width, height, text]) => ({
      bounds: { x, y, width, height },
      action: { type: 'message', label: text, text },
    })),
  }).richMenuId;

  const img = UrlFetchApp.fetch(RICH_MENU.image, { muteHttpExceptions: true });
  if (img.getResponseCode() !== 200) throw new Error('下載選單圖片失敗：' + img.getResponseCode());
  const up = UrlFetchApp.fetch('https://api-data.line.me/v2/bot/richmenu/' + id + '/content', {
    method: 'post',
    contentType: 'image/jpeg',
    headers: { Authorization: 'Bearer ' + CONFIG.LINE_TOKEN },
    payload: img.getBlob().getBytes(),
    muteHttpExceptions: true,
  });
  if (up.getResponseCode() >= 300) throw new Error('上傳選單圖片失敗：' + up.getContentText());

  lineApi('user/all/richmenu/' + id, null, 'post');
  old.forEach((o) => { try { lineApi('richmenu/' + o, null, 'delete'); } catch (err) {} });
  console.log('圖文選單設定完成：' + id);
}

// ---------- clean-up ----------
/** 刪除內容完全一樣、還在「穿線中」的重複紀錄（保留最早的那一筆） */
function removeDuplicates() {
  const ui = SpreadsheetApp.getUi();
  const t = table(SHEET_RECORDS, R_HEAD);
  const keyOf = (r) => ['收拍日期', '標籤名字', '手機', '線種', '主線', '橫線', '預拉', '磅數'].map((k) => r[k]).join('|');
  const seen = {}, extra = [];
  t.rows.forEach((r) => {
    const k = keyOf(r);
    if (seen[k] && r['狀態'] === ST.DOING) extra.push(r); else if (!seen[k]) seen[k] = true;
  });
  if (!extra.length) { ui.alert('沒有重複的紀錄。'); return; }
  const list = extra.slice(0, 15).map((r) => `${r['收拍日期']} ${r['標籤名字']} ${r['線種']} ${r['磅數']}`).join('\n');
  const ok = ui.alert('刪除重複紀錄',
    `找到 ${extra.length} 筆重複（內容和前面某一筆完全一樣，保留最早那筆）：\n\n${list}${extra.length > 15 ? '\n…' : ''}\n\n` +
    '注意：同一位客人同一天穿兩支一模一樣的線和磅數，也會被當成重複。\n確定要刪除嗎？',
    ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  withLock(() => extra.map((r) => r._row).sort((a, b) => b - a).forEach((row) => t.sh.deleteRow(row)));
  ui.alert(`已刪除 ${extra.length} 筆重複紀錄。`);
}

// ---------- old records without a phone number ----------
/**
 * 舊的穿線紀錄只有末三碼或名字、沒有手機時，找出「可能是哪位已綁定的客人」，寫在「建議手機」欄。
 * 只有剛好一位客人符合才寫手機；好幾位符合就寫「多位：…」讓店家自己判斷。不會直接改「手機」欄。
 * onlyPhone：只比對這位客人；不給就比對全部（從選單執行）。
 */
function suggestOldRecords(onlyPhone) {
  onlyPhone = typeof onlyPhone === 'string' ? onlyPhone : '';
  let t = table(SHEET_RECORDS, R_HEAD);
  if (t.h.indexOf('建議手機') < 0) {
    t.sh.getRange(1, t.h.length + 1).setValue('建議手機').setFontWeight('bold');
    t = table(SHEET_RECORDS, R_HEAD);
  }
  const custs = table(SHEET_CUSTOMERS, C_HEAD).rows.filter((c) => c['手機']);
  let one = 0, many = 0, none = 0;
  t.rows.forEach((r) => {
    if (r['手機']) return;
    const name = String(r['標籤名字'] || '').trim();
    if (!name) return;
    const hit = /^\d{3}$/.test(name) ? custs.filter((c) => c['末三碼'] === name) : custs.filter((c) => isExact(c, name));
    if (onlyPhone && !hit.some((c) => c['手機'] === onlyPhone)) return;
    let v = '';
    if (hit.length === 1) { v = hit[0]['手機']; one++; }
    else if (hit.length > 1) { v = '多位：' + hit.map((c) => `${customerName(c)} ${c['手機']}`).join('、'); many++; }
    else none++;
    if (v !== (r['建議手機'] || '')) updateRow(t, r, { '建議手機': v });
  });
  if (!onlyPhone) {
    SpreadsheetApp.getUi().alert('比對完成',
      `可以直接對上：${one} 筆（「建議手機」欄已填好）\n` +
      `好幾位客人都符合：${many} 筆（請自己判斷，把正確的手機填進「建議手機」）\n` +
      `還找不到：${none} 筆（客人還沒綁定 LINE，之後綁定會自動再比對）\n\n` +
      '確認「建議手機」都沒問題後，按選單的「套用比對結果」。不對的那格先刪掉再套用。',
      SpreadsheetApp.getUi().ButtonSet.OK);
  }
}

/** 把「建議手機」欄是完整手機號碼的，寫進「手機」欄；名字的紀錄順便記成暱稱，之後列印會自動帶入 */
function applySuggestions() {
  const ui = SpreadsheetApp.getUi();
  const n = withLock(() => {
    const t = table(SHEET_RECORDS, R_HEAD);
    if (t.h.indexOf('建議手機') < 0) return -1;
    let count = 0;
    t.rows.forEach((r) => {
      const phone = normPhone(r['建議手機']);
      if (!phone || r['手機']) return;
      updateRow(t, r, { '手機': phone, '建議手機': '' });
      if (!/^\d+$/.test(r['標籤名字'])) addAlias(phone, String(r['標籤名字']).trim());
      count++;
    });
    return count;
  });
  ui.alert(n < 0 ? '還沒比對過，請先按「比對舊紀錄」。' : `已套用 ${n} 筆。客人在 LINE 按「穿線紀錄」就看得到了。`);
}
