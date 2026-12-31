// node apps-script/test.js — runs Loader.gs + Code.gs against a fake Google Apps Script
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const URL_ = 'https://liff.line.me/2012739737-pAAqKAQy';

function sheet(name, v) {
  const range = (r, c, h = 1, w = 1) => {
    const o = {};
    ['setNumberFormat', 'setFontWeight', 'insertCheckboxes', 'setDataValidation', 'clearDataValidations', 'check', 'uncheck']
      .forEach((k) => { o[k] = () => o; });
    o.setValue = (x) => { (v[r - 1] = v[r - 1] || [])[c - 1] = x; return o; };
    o.setValues = (a) => { a.forEach((q, i) => q.forEach((x, j) => { (v[r - 1 + i] = v[r - 1 + i] || [])[c - 1 + j] = x; })); return o; };
    o.getDisplayValue = () => (v[r - 1] || [])[c - 1] || '';
    o.getDisplayValues = () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (v[r - 1 + i] || [])[c - 1 + j] ?? ''));
    Object.assign(o, { getRow: () => r, getColumn: () => c, getNumRows: () => h, getSheet: () => sh });
    return o;
  };
  const width = () => Math.max(0, ...v.map((r) => r.length));
  const sh = {
    v, getName: () => name, getLastRow: () => v.length, getLastColumn: width, getMaxRows: () => 100, setFrozenRows() {},
    getRange: range, getDataRange: () => range(1, 1, v.length, width()),
  };
  return sh;
}
const book = (tabs) => ({ tabs, getId: () => 'STRING', toast() {}, getSheetByName: (n) => tabs[n] || null, insertSheet: (n) => (tabs[n] = sheet(n, [])) });

function world(opt = {}) {
  const w = { props: {}, cache: {}, sent: [], alerts: [], triggers: [], menu: [], github: read('Code.gs'), status: 200, prompt: '' };
  w.book = book({
    客人: sheet('客人', [['手機', '末三碼', '姓名', 'LINE名稱', 'LINE userId', '綁定時間', '備註'], ['0912345678', '678', '葉大明', '葉大明', 'U1', '', '']]),
    穿線紀錄: sheet('穿線紀錄', [
      ['編號', '建立時間', '收拍日期', '標籤名字', '手機', '線種', '主線', '橫線', '預拉', '磅數', '完成', '狀態', '通知時間', '取拍時間', '備註'],
      ['R1', '', '2026-12-26', '678', '0912345678', 'BG80', '26', '', '', '26p', 'FALSE', '穿線中', '', '', '']]),
  });
  w.signup = book({ LINE綁定: sheet('LINE綁定', [['LINE ID', 'LINE 名稱', '名字'], ['U1', '葉', '7號'], ['U3', '小', '小卷']]) });
  const res = (code, text) => ({ getResponseCode: () => code, getContentText: () => text });
  const ctx = {
    console: { log() {}, error() {} },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => w.cache[k] ?? null, remove: (k) => delete w.cache[k],
      put: (k, v) => { assert(Buffer.byteLength(v) <= 100 * 1024, 'cache value over 100 KB'); w.cache[k] = v; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => w.props[k] ?? null, getProperties: () => ({ ...w.props }), deleteProperty: (k) => delete w.props[k],
      setProperty: (k, v) => { w.props[k] = v; },
      setProperties: (o) => { Object.values(o).forEach((v) => assert(Buffer.byteLength(v) <= 9 * 1024, 'property over 9 KB')); Object.assign(w.props, o); } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    ScriptApp: { getProjectTriggers: () => w.triggers.map((n) => ({ getHandlerFunction: () => n })),
      newTrigger: (n) => ({ forSpreadsheet: () => ({ onEdit: () => ({ create: () => w.triggers.push(n) }) }) }) },
    Utilities: { formatDate: () => '2026/12/27 10:00', getUuid: () => 'abcd-1234' },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => w.book, openById: (id) => (id === 'STRING' ? w.book : w.signup),
      getUi: () => ({ Button: { OK: 1 }, ButtonSet: {}, alert: (...a) => w.alerts.push(a.join(' ')), prompt: () => ({ getSelectedButton: () => 1, getResponseText: () => w.prompt }),
        createMenu: () => { const m = { addItem: (l, f) => { w.menu.push([l, f]); return m; }, addSeparator: () => m, addToUi() {} }; w.menu = []; return m; } }),
    },
    UrlFetchApp: { fetch: (url, o) => {
      if (url.startsWith('https://raw.githubusercontent.com/')) return res(w.status, w.github);
      if (url.includes('/profile/')) return res(200, '{"displayName":"新客"}');
      w.sent.push(JSON.parse(o.payload)); return res(200, '{}');
    } },
  };
  // each call is a new Apps Script execution: globals start over, properties and cache stay
  w.run = (fn, ...args) => {
    const c = vm.createContext({ ...ctx });
    const config = read('Config.gs').replace(/在這裡貼上[^']*/, 'TOKEN').replace(/在這裡設定[^']*/, 'KEY');
    vm.runInContext((opt.noConfig ? '' : config) + '\n' + read('Loader.gs') + `\n;globalThis.F = { ${fn} };`, c);
    return c.F[fn](...args);
  };
  w.line = (type, text, uid = 'NEW') => {
    w.sent = [];
    w.run('doPost', { postData: { contents: JSON.stringify({ events: [{ type, replyToken: 'r', source: { type: 'user', userId: uid }, message: { type: 'text', text } }] }) } });
    return w.sent.length ? w.sent[0].messages[0].text : null;
  };
  w.api = (body) => JSON.parse(w.run('doPost', { postData: { contents: JSON.stringify({ key: 'KEY', ...body }) } }).t);
  return w;
}

const tests = {
  '歡迎訊息說明誰要填手機'() {
    const t = world().line('follow');
    assert(!t.includes('通知'));
    ['想查穿線紀錄的朋友', '號碼只用來查穿線紀錄', '只報名臨打的朋友，不用填'].forEach((x) => assert(t.includes(x), x));
  },
  '沒綁定的人平常聊天不回覆，號碼打錯才提示'() {
    const w = world();
    ['你好', '週二還有位置嗎 2位', '12345', '20261226'].forEach((x) => assert.equal(w.line('message', x), null, x));
    ['091234567', '0912 345 6789'].forEach((x) => assert(w.line('message', x).includes('格式不太對'), x));
    assert(w.line('message', '我的球拍').includes('請輸入您的手機號碼'));
  },
  '第一次綁定附報名連結，改號碼不附'() {
    const w = world();
    assert(w.line('message', '0933-333-333').endsWith('選一次名字就好：\n' + URL_));
    w.line('message', '修改手機');
    assert(!w.line('message', '0944444444').includes(URL_));
  },
  '帶出球友名字，不寫報名試算表'() {
    const w = world(), before = JSON.stringify(w.signup.tabs.LINE綁定.v);
    w.run('start');
    w.prompt = 'https://docs.google.com/spreadsheets/d/1abcdefghijklmnopqrstuvwxyz/edit';
    w.run('menu5');
    assert(w.alerts.pop().includes('1 位客人'));
    assert.equal(w.api({ action: 'lookup', q: '7號' }).customers[0].name, '葉大明（7號）');
    assert(w.line('message', '0955555555', 'U3').endsWith('要報名臨打，點這裡：\n' + URL_));
    assert.equal(JSON.stringify(w.signup.tabs.LINE綁定.v), before);
  },
  '勾完成只記錄，不傳 LINE（試算表、選單、標籤 App）'() {
    const w = world(), sh = w.book.tabs.穿線紀錄;
    sh.v.push(['R2', '', '2026-12-26', '678', '', 'BG65', '24', '', '', '24p', 'FALSE', '穿線中', '', '', '']); // no phone: must not block
    w.run('onStatusEdit', { range: sh.getRange(2, 11), value: 'TRUE' });
    assert.equal(w.api({ action: 'ready', id: 'R2' }).ok, true);
    assert.deepEqual([sh.v[1][11], sh.v[2][11]], ['球拍完成', '球拍完成']);
    assert.deepEqual(w.sent, []);
    w.run('onStatusEdit', { range: sh.getRange(2, 11), value: 'FALSE' });
    assert.equal(sh.v[1][11], '穿線中');
  },
  '標籤 App 要密碼'() {
    const w = world();
    assert.equal(w.api({ action: 'ping' }).shop, '嘉友體育');
    assert.equal(w.api({ action: 'ping', key: 'x' }).ok, false);
  },
  '新版自動生效；壞掉或 GitHub 連不上時沿用上一版'() {
    const w = world();
    w.run('start');
    w.github = w.github.replace('歡迎加入', '新版歡迎');
    assert(w.line('follow').startsWith('歡迎加入'), 'cached');
    w.cache = {};
    assert(w.line('follow').startsWith('新版歡迎'));
    w.cache = {}; w.github = 'const x = {';
    assert(w.line('follow').startsWith('新版歡迎'));
    w.cache = {}; w.github = '404: Not Found'; w.status = 404;
    assert(w.line('follow').startsWith('新版歡迎'));
    w.run('updateNow');
    assert(w.alerts.pop().startsWith('更新失敗'));
  },
  'start 檢查設定並只裝一次觸發條件'() {
    assert.throws(() => world({ noConfig: true }).run('start'), /找不到「設定.gs」/);
    const w = world();
    w.run('start'); w.run('start');
    assert.deepEqual(w.triggers, ['onStatusEdit']);
  },
  '試算表選單對得到功能'() {
    const w = world();
    w.run('onOpen');
    assert.deepEqual(w.menu.map((m) => m[0]), ['立即更新程式']);
    w.run('start'); w.run('onOpen');
    assert.deepEqual(w.menu[0], ['球拍完成（選取的列）', 'menu0']);
    assert(w.menu.length <= 13);
  },
};
let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log('ok   ' + name); } catch (err) { failed++; console.log('FAIL ' + name + '\n' + err.stack); }
}
process.exitCode = failed ? 1 : 0;
