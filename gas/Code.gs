/* PTA会計帳簿 — Google Apps Script(スプレッドシートにバインド)。
 * アプリ本体(Index.html)を HtmlService で配信し、帳簿データは「このスプレッドシート自身」の非表示シート `_data` に JSON として保存する。
 * (ドライブ全体の権限を要求しないため。必要なスコープは spreadsheets.currentonly / userinfo.email / script.container.ui の 3 つ)
 * すべてアクセス者自身の権限で動く(executeAs: USER_ACCESSING)ので、スプレッドシートを共有されていない人は開けない。
 * build.py が /*==CALC==*\/ の位置に calc.js(純粋関数)を埋め込む。
 */
/*==CALC==*/

var DATA_SHEET = '_data';
var SNAP_PREFIX = '_snap_';
var CHUNK = 40000;              // 1 セルに入れる文字数(セル上限 50,000 文字の余裕をみる)
var CELL_PREFIX = '~';          // チャンクの先頭に付ける固定文字。= + - @ で始まるチャンクを Sheets が数式と解釈して壊すのを防ぐ
var MAX_JSON_CHARS = 40000000;  // saveLedger が受け付ける JSON の上限(約 40MB)
var MAX_SNAPSHOTS = 36;         // これを超えたら古い自動スナップショットから消す(手動ラベル付きは残す)
var MIRROR_SHEETS = ['予算', '伝票', '口座残高', '照合記録'];

// ---------- ウェブアプリ ----------
function doGet(e) {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('PTA会計帳簿')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ---------- スプレッドシートのメニュー ----------
function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu('PTA会計帳簿')
      .addItem('アプリを開く(このシート内)', 'showAppDialog_')
      .addItem('アプリを開く(新しいタブ)', 'showAppLink_')
      .addItem('はじめに(セットアップ手順)', 'showSetup_')
      .addToUi();
  } catch (err) { /* 権限なしで開かれた場合など */ }
}
// シート内ダイアログ経路(デプロイ不要)。個人 Gmail ではウェブアプリの承認が「ブロック」されることがあるため、その保険。
// Index.html に PTA_DIALOG フラグを差し込み、アプリ側で印刷の方式(新しいタブで帳票を開く)と案内を切り替える。
function showAppDialog_() {
  var html = HtmlService.createHtmlOutputFromFile('Index').getContent();
  html = html.replace('<head>', '<head><script>window.PTA_DIALOG=true;</script>');
  var out = HtmlService.createHtmlOutput(html).setWidth(1280).setHeight(820);
  SpreadsheetApp.getUi().showModalDialog(out, 'PTA会計帳簿');
}
function showAppLink_() {
  var url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (err) { url = ''; }
  var html;
  if (url) {
    html = '<div style="font:14px system-ui;padding:8px;line-height:1.6">' +
      '<p>下のリンクを開くと PTA会計帳簿のアプリが新しいタブで開きます。スマホはこの URL をホーム画面に追加すると便利です。</p>' +
      '<p><a href="' + esc_(url) + '" target="_blank" rel="noopener" style="font-size:16px">' + esc_(url) + '</a></p>' +
      '<p style="color:#555">このアプリを使えるのは、このスプレッドシートを共有されている Google アカウントだけです。</p>' +
      blockedNote_() + '</div>';
  } else {
    html = '<div style="font:14px system-ui;padding:8px;line-height:1.6">' +
      '<p><b>まだウェブアプリとして公開(デプロイ)されていません。</b></p>' +
      '<ol><li>メニュー「拡張機能」→「Apps Script」を開く</li><li>右上「デプロイ」→「新しいデプロイ」</li>' +
      '<li>種類「ウェブアプリ」/ 実行ユーザー「<b>ウェブアプリにアクセスしているユーザー</b>」/ アクセスできるユーザー「<b>Google アカウントを持つ全員</b>」</li>' +
      '<li>「デプロイ」→ 表示された URL を控える(このメニューにも表示されるようになります)</li></ol>' +
      '<p>詳しくはシート「はじめに」をご覧ください。</p>' + blockedNote_() + '</div>';
  }
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(560).setHeight(320), 'PTA会計帳簿 — アプリを開く');
}
function blockedNote_() {
  return '<p style="color:#555;border-top:1px solid #ddd;padding-top:8px;margin-top:8px"><b>開くときに Google から「このアプリはブロックされます」と表示された場合:</b> ' +
    '個人の Gmail アカウントでは、ウェブアプリの承認が止められることがあります(帳簿そのものは安全です)。' +
    'その場合は、このメニューの「<b>アプリを開く(このシート内)</b>」をお使いください(デプロイ不要・PC 向け)。' +
    'スマホや全画面で使いたいときは、配布元の手順書(GAS_SETUP)の付録「Google Cloud プロジェクトを紐付ける」をご覧ください。</p>';
}
function showSetup_() {
  var html = '<div style="font:14px system-ui;padding:8px;line-height:1.7">' +
    '<h3 style="margin:0 0 8px">PTA会計帳簿 セットアップ手順</h3>' +
    '<ol>' +
    '<li>このスプレッドシートは「コピー」して自分の(PTAの)ドライブに置いたものを使います。</li>' +
    '<li>「拡張機能」→「Apps Script」→「デプロイ」→「新しいデプロイ」→ ウェブアプリ。実行ユーザー=<b>アクセスしているユーザー</b>、アクセス=<b>Google アカウントを持つ全員</b>。</li>' +
    '<li>表示された URL を開き、初回の承認画面で「詳細」→「(プロジェクト名)に移動」→「許可」。</li>' +
    '<li>帳簿データは、このスプレッドシートの非表示シート「' + DATA_SHEET + '」に保存されます(手で編集しないでください)。スナップショットは「' + SNAP_PREFIX + '…」シート。</li>' +
    '<li>会計担当者を増やすときは、このスプレッドシートを「共有」(編集者)。引き継ぎはオーナー権限の譲渡。</li>' +
    '</ol><p>詳細な手順書(GAS_SETUP.md)は配布元をご覧ください。</p></div>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(600).setHeight(420), 'はじめに');
}
function esc_(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

// ---------- 共通 ----------
function email_() { try { return Session.getActiveUser().getEmail() || ''; } catch (e) { return ''; } }
function emailLabel_() { return email_() || '(メール不明)'; }
function errorResult_(err) {
  var msg = String(err && err.message || err || '');
  var noAccess = /permission|access|権限|not have|does not exist|見つかりません|unavailable/i.test(msg);
  // 内部メッセージは利用者に返さず(範囲・行番号などが出るため)、ログにだけ残す
  try { console.error('pta-kaikei: ' + msg); } catch (e) { /* noop */ }
  var code = 'E' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'HHmmss');
  var text = noAccess ? 'このPTAの帳簿へのアクセス権がありません(スプレッドシートが共有されているか確認してください)' : ('処理に失敗しました(コード ' + code + ')。もう一度お試しください。続くときは、このコードと操作手順を(帳簿の内容・人名は含めずに)Issue でお知らせください');
  return { ok: false, error: text, noAccess: noAccess, code: code };
}
function whoAmI() {
  try {
    var ss = SpreadsheetApp.getActive();
    return { ok: true, email: email_(), emailLabel: emailLabel_(), ssUrl: ss.getUrl(), ssName: ss.getName() };
  } catch (err) { return errorResult_(err); }
}

// ---------- JSON をシートへ(A1 = ヘッダ JSON、A2.. = 40,000 文字ずつのチャンク) ----------
function readSheetJson_(sheet) {
  if (!sheet) return null;
  var last = sheet.getLastRow();
  if (last < 1) return null;
  var head;
  try { head = JSON.parse(String(sheet.getRange(1, 1).getValue() || '')); } catch (e) { head = null; }
  if (!head || typeof head !== 'object') return null;
  var chunks = Number(head.chunks) || 0;
  var text = '';
  if (chunks > 0) {
    var vals = sheet.getRange(2, 1, chunks, 1).getValues();
    for (var i = 0; i < vals.length; i++) text += unprefix_(vals[i][0]);
  }
  return { head: head, text: text };
}
// チャンクの先頭文字を外す。旧形式(プレフィックスなし。JSON 本体は { か " で始まる)もそのまま読む
function unprefix_(v) {
  var s = String(v == null ? '' : v);
  if (s.charAt(0) === CELL_PREFIX) return s.slice(1);
  return s;
}
// 1 回の setValues で書く(clearContents → 書式を文字列に → setValues)。各チャンクに CELL_PREFIX を前置して数式解釈を防ぐ
function writeSheetJson_(sheet, text, head) {
  var rows = [];
  for (var i = 0; i < text.length; i += CHUNK) rows.push([CELL_PREFIX + text.slice(i, i + CHUNK)]);
  head.chunks = rows.length; head.bytes = text.length; head.prefix = CELL_PREFIX;
  rows.unshift([JSON.stringify(head)]);
  sheet.clearContents();
  var range = sheet.getRange(1, 1, rows.length, 1);
  try { range.setNumberFormat('@'); } catch (e) { /* 書式設定に失敗しても前置文字で守られる */ }
  range.setValues(rows);
  return head;
}
function getDataSheet_(create) {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(DATA_SHEET);
  if (!sh && create) { sh = ss.insertSheet(DATA_SHEET); try { sh.hideSheet(); } catch (e) { /* noop */ } }
  return sh;
}
function readData_() {
  var sh = getDataSheet_(false);
  var r = readSheetJson_(sh);
  if (!r || !r.text) return { exists: false, head: { version: 0, updatedBy: '', updatedAt: '' }, text: '' };
  return { exists: true, head: r.head, text: r.text };
}

// ---------- 読込 / 保存 ----------
function loadLedger() {
  try {
    var ss = SpreadsheetApp.getActive();
    var d = readData_();
    var sh = getDataSheet_(false);
    var sheetUrl = ss.getUrl() + (sh ? '#gid=' + sh.getSheetId() : '');
    if (!d.exists) return { ok: true, exists: false, json: null, version: 0, dataSheetUrl: sheetUrl, snapshots: listSnapshots_() };
    var head = d.head;
    // ヘッダが壊れていても本文の meta から版を拾う
    var v = Number(head.version);
    if (!(v >= 0)) { try { v = Number(JSON.parse(d.text).meta.version) || 0; } catch (e) { v = 0; } }
    return { ok: true, exists: true, json: d.text, version: v, updatedBy: head.updatedBy || '', updatedAt: head.updatedAt || '', dataSheetUrl: sheetUrl, snapshots: listSnapshots_() };
  } catch (err) {
    return errorResult_(err);
  }
}
// 楽観ロック: expectedVersion が現在の版と一致するときだけ上書きし、版を +1 する
function saveLedger(jsonString, expectedVersion) {
  var lock = LockService.getDocumentLock();
  try { lock.waitLock(20000); }
  catch (e0) { return { ok: false, error: '他の担当者が保存中です。少し待ってからもう一度お試しください' }; }
  try {
    if (typeof jsonString !== 'string') return { ok: false, error: '帳簿データの形式が不正です' };
    if (jsonString.length > MAX_JSON_CHARS) return { ok: false, error: '帳簿データが大きすぎます(' + Math.round(jsonString.length / 1048576) + 'MB)。写真を減らすか、古い照合写真を削除してください' };
    var obj;
    try { obj = JSON.parse(jsonString); } catch (e1) { return { ok: false, error: '帳簿データが壊れています(JSON として読めません)' }; }
    var bad = Calc.validateLedger(obj);
    if (bad) return { ok: false, error: bad };
    var cur = readData_();
    var curV = Number(cur.head.version) || 0;
    var expected = (expectedVersion === null || expectedVersion === undefined || expectedVersion === '') ? null : Number(expectedVersion);
    if (expected !== null && curV !== expected) {
      return { ok: false, conflict: true, current: { version: curV, updatedBy: cur.head.updatedBy || '', updatedAt: cur.head.updatedAt || '' } };
    }
    var email = email_();
    obj.meta = obj.meta || {};
    obj.meta.version = curV + 1;
    obj.meta.updatedBy = email || '(メール不明)';
    obj.meta.updatedAt = new Date().toISOString();
    var sh = getDataSheet_(true);
    var head = writeSheetJson_(sh, JSON.stringify(obj), { version: obj.meta.version, updatedBy: email, updatedAt: obj.meta.updatedAt });
    var mirrorError = null, mirrorNote = null;
    try { mirrorNote = mirrorToSheets_(obj); } catch (e4) { mirrorError = 'シートへの転記に失敗しました'; try { console.error('mirror: ' + (e4 && e4.message)); } catch (e6) { /* noop */ } }
    return { ok: true, version: obj.meta.version, updatedBy: obj.meta.updatedBy, updatedAt: obj.meta.updatedAt, bytes: head.bytes, chunks: head.chunks, mirrorError: mirrorError, mirrorNote: mirrorNote };
  } catch (err) {
    return errorResult_(err);
  } finally {
    try { lock.releaseLock(); } catch (e5) { /* noop */ }
  }
}

// ---------- スナップショット(非表示シート `_snap_YYYYMMDD_HHMMSS`) ----------
function snapshotSheets_() {
  var out = [];
  SpreadsheetApp.getActive().getSheets().forEach(function (sh) { if (sh.getName().indexOf(SNAP_PREFIX) === 0) out.push(sh); });
  return out.sort(function (a, b) { return a.getName() < b.getName() ? -1 : a.getName() > b.getName() ? 1 : 0; });
}
function snapshotInfo_(sh) {
  var head = null;
  try { head = JSON.parse(String(sh.getRange(1, 1).getValue() || '')); } catch (e) { head = null; }
  head = head || {};
  return { name: sh.getName(), label: head.label || '', auto: !!head.auto, createdAt: head.createdAt || '', createdBy: head.createdBy || '', version: Number(head.version) || 0, bytes: Number(head.bytes) || 0 };
}
function listSnapshots_() { return snapshotSheets_().map(snapshotInfo_).reverse(); }
function listSnapshots() {
  try { return { ok: true, snapshots: listSnapshots_() }; } catch (err) { return errorResult_(err); }
}
// label: 表示名。auto: 自動(照合・繰越など。上限超過時に古いものから消える)/ false: 手動(消さない)
function createSnapshot(label, auto) {
  var lock = LockService.getDocumentLock();
  try { lock.waitLock(20000); }
  catch (e0) { return { ok: false, error: '他の担当者が保存中です。少し待ってからもう一度お試しください' }; }
  try {
    var cur = readData_();
    if (!cur.exists) return { ok: false, error: 'まだ帳簿データがありません' };
    var ss = SpreadsheetApp.getActive();
    var base = SNAP_PREFIX + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss');
    var name = base, n = 2;
    while (ss.getSheetByName(name)) name = base + '_' + (n++);
    var sh = ss.insertSheet(name);
    try { sh.hideSheet(); } catch (e) { /* noop */ }
    var head = writeSheetJson_(sh, cur.text, {
      label: String(label || '').slice(0, 60), auto: !!auto, createdAt: new Date().toISOString(), createdBy: email_(),
      version: Number(cur.head.version) || 0, updatedBy: cur.head.updatedBy || '', updatedAt: cur.head.updatedAt || ''
    });
    var removed = pruneSnapshots_();
    return { ok: true, name: name, label: head.label, bytes: head.bytes, removed: removed, snapshots: listSnapshots_() };
  } catch (err) {
    return errorResult_(err);
  } finally {
    try { lock.releaseLock(); } catch (e9) { /* noop */ }
  }
}
// 上限を超えたら古い「自動」スナップショットから削除(手動は残す)
function pruneSnapshots_() {
  var ss = SpreadsheetApp.getActive();
  var all = snapshotSheets_();
  var removed = [];
  var i = 0;
  while (all.length - removed.length > MAX_SNAPSHOTS && i < all.length) {
    var info = snapshotInfo_(all[i]);
    if (info.auto) { removed.push(info.name); ss.deleteSheet(all[i]); }
    i++;
  }
  return removed;
}
// 復元: 戻す前に現在を自動スナップショットに残し、スナップショットの内容を `_data` に書く(版は +1 して他端末に競合を知らせる)
function restoreSnapshot(name) {
  var lock = LockService.getDocumentLock();
  try { lock.waitLock(20000); }
  catch (e0) { return { ok: false, error: '他の担当者が保存中です。少し待ってからもう一度お試しください' }; }
  try {
    var ss = SpreadsheetApp.getActive();
    var sh = ss.getSheetByName(String(name || ''));
    if (!sh || sh.getName().indexOf(SNAP_PREFIX) !== 0) return { ok: false, error: 'スナップショットが見つかりません' };
    var snap = readSheetJson_(sh);
    if (!snap || !snap.text) return { ok: false, error: 'スナップショットが空です' };
    var obj;
    try { obj = JSON.parse(snap.text); } catch (e1) { return { ok: false, error: 'スナップショットが壊れています' }; }
    var cur = readData_();
    if (cur.exists) {
      var bname = SNAP_PREFIX + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss') + '_r';
      var bsh = ss.insertSheet(bname); try { bsh.hideSheet(); } catch (e2) { /* noop */ }
      writeSheetJson_(bsh, cur.text, { label: '復元前(' + sh.getName() + ' に戻す前)', auto: true, createdAt: new Date().toISOString(), createdBy: email_(), version: Number(cur.head.version) || 0 });
    }
    var email = email_();
    obj.meta = obj.meta || {};
    obj.meta.version = (Number(cur.head.version) || 0) + 1;
    obj.meta.updatedBy = email;
    obj.meta.updatedAt = new Date().toISOString();
    obj.meta.restoredFrom = sh.getName();
    var dsh = getDataSheet_(true);
    writeSheetJson_(dsh, JSON.stringify(obj), { version: obj.meta.version, updatedBy: email, updatedAt: obj.meta.updatedAt });
    try { mirrorToSheets_(obj); } catch (e3) { /* 転記失敗は復元を妨げない */ }
    pruneSnapshots_();
    return { ok: true, version: obj.meta.version, json: JSON.stringify(obj), snapshots: listSnapshots_() };
  } catch (err) {
    return errorResult_(err);
  } finally {
    try { lock.releaseLock(); } catch (e5) { /* noop */ }
  }
}

// ---------- 人が読める形でシートに転記(読み取り専用ミラー。監査・引き継ぎ用) ----------
function mirrorToSheets_(ledger) {
  var ss = SpreadsheetApp.getActive();
  var d = Calc.normalize(ledger);
  var sheets = {};
  var renamed = [];
  MIRROR_SHEETS.forEach(function (name) {
    var sh = ss.getSheetByName(name);
    // 利用者が自分で作った同名シート(A1 が「最終転記:」で始まらない・中身あり)は消さず「<名前>_利用者」へ退避する
    if (sh && sh.getLastRow() > 0) {
      var a1 = String(sh.getRange(1, 1).getValue() || '');
      if (a1.indexOf('最終転記:') !== 0) {
        var alt = name + '_利用者', k = 2;
        while (ss.getSheetByName(alt)) alt = name + '_利用者' + (k++);
        sh.setName(alt); renamed.push(name + ' → ' + alt);
        sh = null;
      }
    }
    if (!sh) sh = ss.insertSheet(name);
    sh.clearContents();
    sheets[name] = sh;
  });
  var F = function (n) { return Number(n) || 0; };
  var stamp = '最終転記: ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm') + ' / ' + (d.org.name || '') + ' ' + (d.org.fiscalYearLabel || '') + ' / このシートはアプリが保存のたびに書き直します(手で編集しないでください)';

  // 予算: 会計区分 / 収支 / 区分 / 科目 / 予算額 / 摘要 / 記号 / 内訳 / 内訳金額 / 内訳摘要
  var rows = [[stamp], ['会計区分', '収支', '区分', '科目', '予算額', '摘要', '記号', '内訳', '内訳金額', '内訳摘要']];
  d.funds.forEach(function (f) {
    var v = Calc.budgetView(d, f.id);
    ['income', 'expense'].forEach(function (side) {
      v[side].forEach(function (r) {
        if (!r.account) return;
        rows.push([f.name, side === 'income' ? '収入' : '支出', r.category ? r.category.name : '', r.account.name, F(r.amount), r.line.note || '', r.line.mark || '', '', '', '']);
        (r.line.details || []).forEach(function (dt) { rows.push([f.name, side === 'income' ? '収入' : '支出', '', '', '', '', '', dt.name || '', F(Calc.detailAmount(dt)), dt.note || '']); });
      });
      rows.push([f.name, side === 'income' ? '収入' : '支出', '', '合計', side === 'income' ? F(v.incomeTotal) : F(v.expenseTotal), '', '', '', '', '']);
    });
  });
  writeRows_(sheets['予算'], rows);

  // 伝票: 1 行 = 明細行(振替・立替精算は伝票 1 行)
  var typeLabel = { income: '収入', expense: '支出', transfer: '振替', settlement: '立替精算' };
  var payLabel = { bank: '口座', advance: '立替', none: '口座を動かさない' };
  rows = [[stamp], ['日付', '伝票No', '種別', '会計区分', '科目', '内訳項目', '金額', '行摘要', '伝票摘要', '伝票合計', '支払手段', '口座', '相手口座', '立替者', '精算状況', '領収書', 'メモ']];
  d.entries.slice().sort(function (a, b) { return (a.date + (a.no || '')).localeCompare(b.date + (b.no || '')); }).forEach(function (e) {
    var common = function (fund, acc, det, amt, ldesc) {
      return [e.date, e.no || '', typeLabel[e.type] || e.type, fund, acc, det, amt, ldesc, e.desc || '', F(Calc.voucherTotal(e)), payLabel[e.payment] || '',
        e.bankAccountId ? Calc.bankName(d, e.bankAccountId) : '', e.toBankAccountId ? Calc.bankName(d, e.toBankAccountId) : '', e.advance ? e.advance.person : '',
        e.advance ? (e.advance.status === 'settled' ? '精算済 ' + (e.advance.settledDate || '') : '未精算') : '', e.receipt ? '有' : '', e.memo || ''];
    };
    var ls = (e.type === 'income' || e.type === 'expense') ? Calc.linesOf(e) : [];
    if (ls.length) ls.forEach(function (l) { rows.push(common(Calc.fundName(d, l.fundId), Calc.accountName(d, l.accountId), Calc.detailName(d, l.detailId), F(l.amount), l.desc || '')); });
    else rows.push(common('', '', '', F(Calc.voucherTotal(e)), ''));
  });
  writeRows_(sheets['伝票'], rows);

  // 口座残高: 口座 / 種別 / 期首 / 入金計 / 出金計 / 残高 + 整合チェック + 通帳形式の明細
  var bb = Calc.bankBalances(d);
  rows = [[stamp], ['口座', '種別', '期首残高', '入金計', '出金計', '残高']];
  d.bankAccounts.forEach(function (b) { var o = bb[b.id]; rows.push([b.name, { ordinary: '普通', fixed: '定期', cash: '現金' }[b.kind] || b.kind, F(o.opening), F(o.inflow), F(o.outflow), F(o.balance)]); });
  rows.push(['合計', '', F(Calc.sum(d.bankAccounts, function (b) { return b.openingBalance; })), '', '', F(Calc.bankTotal(d))]);
  var ig = Calc.integrity(d);
  rows.push([]); rows.push(['整合チェック', ig.ok ? '一致' : '不一致(差額 ' + ig.diff + ')', '口座残高合計', F(ig.bankTotal), '繰越金+未精算立替', F(ig.expected)]);
  rows.push([]); rows.push(['口座', '日付', '摘要', '入金', '出金', '残高']);
  d.bankAccounts.forEach(function (b) { bb[b.id].rows.forEach(function (r) { rows.push([b.name, r.date, r.desc, r.inAmt ? F(r.inAmt) : '', r.outAmt ? F(r.outAmt) : '', F(r.balance)]); }); });
  writeRows_(sheets['口座残高'], rows);

  // 照合記録(写真は含めない。JSON にのみ保存)
  rows = [[stamp], ['照合日', '口座', '帳簿残高', '通帳・アプリ残高', '差額', '結果', '写真', 'メモ']];
  d.reconciliations.slice().sort(function (a, b) { return a.date.localeCompare(b.date); }).forEach(function (r) {
    rows.push([r.date, Calc.bankName(d, r.bankAccountId), F(r.bookBalance), F(r.bankBalance), F(r.diff), r.diff === 0 ? '一致' : '不一致', r.photo ? 'あり(帳簿データ内)' : '', r.memo || '']);
  });
  writeRows_(sheets['照合記録'], rows);
  return renamed.length ? '利用者が作ったシートを退避しました: ' + renamed.join('、') : null;
}
// 文字列セルが数式として解釈されないようにする(= + - @ タブ 改行 で始まる文字列に ' を前置)。数値は数値型のまま
function safeCell_(v) {
  if (typeof v !== 'string') return v;
  return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}
function writeRows_(sheet, rows) {
  if (!rows.length) return;
  var width = 0;
  rows.forEach(function (r) { if (r.length > width) width = r.length; });
  var padded = rows.map(function (r) { var c = r.map(safeCell_); while (c.length < width) c.push(''); return c; });
  sheet.getRange(1, 1, padded.length, width).setValues(padded);
  try { sheet.getRange(1, 1, 1, 1).setFontColor('#6B7280'); sheet.getRange(2, 1, 1, width).setFontWeight('bold'); } catch (e) { /* noop */ }
}
