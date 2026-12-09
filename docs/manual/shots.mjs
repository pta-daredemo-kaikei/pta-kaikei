// docs/manual/shots.mjs — 操作説明書用のスクリーンショットを撮る(v2: 日本語ロケール・2 倍解像度・トースト非表示・主要要素の座標を rects.json に残す)
// 使い方: NODE_PATH=~/projects/flicktask/node_modules node docs/manual/shots.mjs
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', '..', 'dist', 'pta-kaikei.html');
const out = join(here, 'img', 'src'); mkdirSync(out, { recursive: true });
const rects = {};
const SCALE = 2;
// フル版 Chromium は ja ロケールで system-ui を明朝にマップするので、アプリと同じゴシック系に固定して撮る(表示上の差だけ)
const HIDE = '.toast,.toast-wrap,#toasts{display:none!important} body{font-family:"Yu Gothic UI","Hiragino Sans",Meiryo,sans-serif}';

// 日付欄を「2026/12/09」の日本語表記で撮るには、--lang だけでなく OS ロケール(LANG)も日本語にする必要がある(ヘッドレス Chromium の仕様)
// channel:'chromium'(フル版。headless shell には日本語の言語パックが無く「Choose File」になる)+ --lang=ja + LANG で、日付欄・ファイル選択ボタンとも日本語表記になる
const browser = await chromium.launch({ channel: 'chromium', args: ['--lang=ja'], env: { ...process.env, LANG: 'ja_JP.UTF-8', LC_ALL: 'ja_JP.UTF-8', LANGUAGE: 'ja_JP:ja' } });
async function newPage(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', deviceScaleFactor: SCALE });
  const page = await ctx.newPage();
  await page.goto('file://' + dist);
  await page.addStyleTag({ content: HIDE });
  await page.waitForTimeout(200);
  return page;
}
const tab = async (p, t) => { await p.click(`#tabs .tab:has-text("${t}")`); await p.waitForTimeout(150); };
const cancelModal = async (p) => { if (await p.isVisible('.modal-back.show')) { await p.click('.modal-back.show .modal-foot .btn:has-text("やめる"), .modal-back.show .modal-foot .btn:has-text("閉じる"), .modal-back.show .modal-foot .btn:has-text("キャンセル")').catch(() => {}); await p.waitForTimeout(150); } };
async function shot(p, name, sel, opt = {}) {
  await p.addStyleTag({ content: HIDE }).catch(() => {});
  const r = {};
  const sy = opt.fullPage ? await p.evaluate(() => window.scrollY) : 0;
  for (const [k, s] of Object.entries(sel || {})) {
    try { const b = await p.locator(s).first().boundingBox({ timeout: 800 }); r[k] = b ? { x: Math.round(b.x), y: Math.round(b.y + sy), w: Math.round(b.width), h: Math.round(b.height) } : null; } catch (e) { r[k] = null; }
  }
  const size = await p.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight, vw: innerWidth, vh: innerHeight }));
  rects[name] = { rects: r, size, full: !!opt.fullPage, scale: SCALE };
  await p.screenshot({ path: join(out, name + '.png'), fullPage: !!opt.fullPage });
  const missing = Object.entries(r).filter(([k, v]) => !v).map(([k]) => k);
  console.log('shot', name, missing.length ? 'missing: ' + missing.join(',') : '');
}
async function loadSample(p) {
  await tab(p, '設定');
  await p.click('button:has-text("サンプルデータを入れる")'); await p.waitForTimeout(250);
  if (await p.isVisible('.modal-back.show')) { await p.click('.modal-back.show .modal-foot .btn.primary, .modal-back.show .modal-foot .btn.danger'); await p.waitForTimeout(250); }
}

// ================= PC =================
const p = await newPage(1360, 900);
// 空の帳簿(はじめてガイド)
await shot(p, 'pc-empty', { tabs: '#tabs', open: '#btn-open, header button:has-text("帳簿を開く")', save: '#btn-save', savestate: '#savestate', guide: '.guide', guideFirst: '.guide-list li:first-child button', cards: '.cards' }, { fullPage: true });
await tab(p, '設定');
await shot(p, 'pc-settings-empty', { orgName: 'label:has-text("団体名") input', sample: 'button:has-text("サンプルデータを入れる")' }, { fullPage: true });
await loadSample(p);
await tab(p, '設定');
await p.click('summary:has-text("帳簿データ(JSON)を貼り付けて取り込む")').catch(() => {}); await p.waitForTimeout(150);
await shot(p, 'pc-settings', { orgName: 'label:has-text("団体名") input', yearLabel: 'label:has-text("年度の表示") input', start: 'label:has-text("会計期間 開始日") input', end: 'label:has-text("会計期間 終了日") input', signers: 'h2:has-text("署名欄")', roleAcc: 'label:has-text("役職名: 会計") input', accNames: 'label:has-text("会計(複数可)")', audNames: 'label:has-text("会計監査(複数可)")', chair: 'label:has-text("会長") input', pwHead: 'h2:has-text("帳簿パスワード")', pwNote: '.note.error', pwBtn: 'button:has-text("パスワードを設定")', newYearHead: 'h2:has-text("年度繰越")', newYear: 'button:has-text("新年度の帳簿を作る")', dataHead: 'h2:has-text("データ")', save: '#main button:has-text("帳簿を保存")', saveAs: 'button:has-text("名前を付けて保存")', openBtn: '#main button:has-text("帳簿を開く")', csv: 'button:has-text("CSV書き出し")', sample: 'button:has-text("サンプルデータを入れる")', pasteSummary: 'summary:has-text("帳簿データ(JSON)を貼り付けて取り込む")', pasteArea: '#paste-json', pasteBtn: '#paste-import', dangerHead: 'h2:has-text("危険な操作")', clear: '.danger-zone button:has-text("全消去")', dataNote: '.danger-zone p' }, { fullPage: true });
await p.click('.danger-zone button:has-text("全消去")'); await p.waitForTimeout(200);
await shot(p, 'pc-reset-modal', { modal: '.modal-back.show .modal', input: '.modal-back.show input[type=text]', ok: '.modal-back.show .modal-foot .btn.danger', cancel: '.modal-back.show .modal-foot .btn:has-text("やめる")' });
await cancelModal(p);
// 下書きの復元ダイアログ
await p.reload(); await p.waitForTimeout(400);
await shot(p, 'pc-restore-dialog', { modal: '.modal-back.show .modal', ok: '.modal-back.show .modal-foot .btn.primary', cancel: '.modal-back.show .modal-foot .btn:not(.primary)' });
await p.click('.modal-back.show .modal-foot .btn.primary'); await p.waitForTimeout(400);
await p.addStyleTag({ content: HIDE });
await tab(p, 'ホーム');
await shot(p, 'pc-home', { tabs: '#tabs', open: '#btn-open, header button:has-text("帳簿を開く")', save: '#btn-save', savestate: '#savestate', cards: '.cards', card1: '.cards .card:nth-child(1)', card4: '.cards .card:nth-child(4)', warnHead: 'h3:has-text("警告一覧")', warnList: '.warn-list', warnRecon: '.warn-list li:has-text("照合")', warnReconBtn: '.warn-list li:has-text("照合") button', recentHead: 'h3:has-text("直近の記録")', recentBtn: 'button:has-text("記録を見る・入力する")' }, { fullPage: true });
// 科目マスター
await tab(p, '科目マスター');
await shot(p, 'pc-master', { fundHead: 'h2:has-text("会計区分")', load: 'button:has-text("標準科目を読み込む")', sideIn: '.btn-group button:has-text("収入")', sideOut: '.btn-group button:has-text("支出")', addAcc: 'button:has-text("科目を追加")', addCat: 'button:has-text("区分")', thActive: 'th:has-text("有効")', thAdj: 'th:has-text("差額を自動調整")', rowReserve: 'tr:has(input[value="予備費"])', reserveAdj: 'tr:has(input[value="予備費"]) td:nth-last-child(2) input', firstDelete: 'tr:has(input[value="行事費"]) button:has-text("削除")', firstActive: 'tr:has(input[value="行事費"]) td:nth-last-child(3) input', personsHead: 'h2:has-text("立替者名簿")', addPerson: 'button:has-text("立替者を追加")' }, { fullPage: true });
await p.locator('tr:has(input[value="防犯費"]) button:has-text("削除")').click(); await p.waitForTimeout(200);
await shot(p, 'pc-delete-modal', { modal: '.modal-back.show .modal', disable: '.modal-back.show button:has-text("無効にする(推奨)")', del: '.modal-back.show button:has-text("削除する")', cancel: '.modal-back.show button:has-text("やめる")' });
await cancelModal(p);
// 口座
await tab(p, '口座');
await shot(p, 'pc-bank', { head: 'h2:has-text("口座")', addAcct: 'button:has-text("口座を追加")', table: 'table.tbl', thOpen: 'th:has-text("期首残高")', thFund: 'th:has-text("繰越先")', thBal: 'th:has-text("残高")', thLast: 'th:has-text("最終照合")', row1: 'table.tbl tbody tr:nth-child(1)', opening1: 'table.tbl tbody tr:nth-child(1) input.amount', fund1: 'table.tbl tbody tr:nth-child(1) td:nth-child(4) select', recon1: 'table.tbl tbody tr:nth-child(1) .recon-btn', last1: 'table.tbl tbody tr:nth-child(1) td:nth-child(8)', totalRow: 'table.tbl tfoot tr, table.tbl tbody tr:last-child', carryNote: '.note.plain', carryBtn: '.note.plain button', detailHead: 'h3:has-text("の明細")', reconBtn: 'button:has-text("銀行残高と照合する")' }, { fullPage: true });
await p.click('button:has-text("口座を追加")'); await p.waitForTimeout(200);
await shot(p, 'pc-bank-add-modal', { modal: '.modal-back.show .modal', name: '.modal-back.show label:has-text("口座名") input', kind: '.modal-back.show label:has-text("種別") select', opening: '.modal-back.show label:has-text("期首残高") input', fund: '.modal-back.show label:has-text("繰越先") select', ok: '.modal-back.show .modal-foot .btn.primary' });
await cancelModal(p);
await p.locator('table.tbl tbody tr .recon-btn').first().click(); await p.waitForTimeout(250);
if (await p.locator('.side-layout input[type=file]').evaluate(e => getComputedStyle(e).display) && (await p.evaluate(() => navigator.language)) !== 'ja-JP') console.log('WARN: locale is not ja-JP');
await shot(p, 'pc-bank-reconcile', { recon1: 'table.tbl tbody tr:nth-child(1) .recon-btn', panel: '.side-layout > :last-child', panelHead: 'h3:has-text("残高照合")', date: '.side-layout input[type=date]', amount: '.side-layout input.amount', book: '.side-layout :text("帳簿残高")', diff: '.side-layout :text("差額")', photo: '.side-layout input[type=file]', memo: '.side-layout textarea', saveRec: 'button:has-text("照合結果を保存")', histHead: 'h3:has-text("照合履歴")', closeBtn: 'button:has-text("照合パネルを閉じる")' }, { fullPage: true });
// 予算
await tab(p, '予算');
await shot(p, 'pc-budget', { fundGen: '#main button:has-text("一般会計")', fundSp: '#main button:has-text("周年行事積立金")', totals: '.budget-totals', okBadge: '.budget-totals .ok', copyPrev: 'button:has-text("前年度の予算をコピー")', readPrev: 'button:has-text("前年度の帳簿ファイルを読む")', chartList: '.chart-list', chartIn: '.chart-list .btn-group button:has-text("収入")', chartOut: '.chart-list .btn-group button:has-text("支出")', chartFirst: '.chart-list .chart-item, .chart-list li', addSel: '.budget-layout select', table: '.budget-table', row2amt: '.budget-table tbody tr:nth-child(2) input.amount', row2note: '.budget-table tbody tr:nth-child(2) input:not(.amount)', row2detail: '.budget-table tbody tr:nth-child(2) button:has-text("内訳")', drop: '.drop-zone, :text("ここに科目をドロップ")', total: '.budget-table tfoot, .budget-table tr.total', footnote: ':text("脚注")' }, { fullPage: true });
await p.click('.budget-table tbody tr:first-child button:has-text("内訳")'); await p.waitForTimeout(200);
await shot(p, 'pc-budget-detail', { row1: '.budget-table tbody tr:first-child', qty: '.budget-table input[placeholder="数量"]', unit: '.budget-table input[placeholder="単価"]', detailAmt: '.budget-table tr.detail input.amount, .budget-table .detail-row input.amount', addDetail: 'button:has-text("内訳行")', addQty: 'button:has-text("数量×単価の行")', closeDetail: 'button:has-text("内訳を閉じる")', sumRow: ':text("内訳合計")' }, { fullPage: true });
// 日々の記録
await tab(p, '日々の記録');
await p.click('.seg-type button[data-value="expense"]').catch(() => {}); await p.waitForTimeout(100);
const E = { formHead: 'h2:has-text("伝票を登録")', date: '#main input[type=date]', segType: '.seg-type', segIncome: '.seg-type button[data-value="income"]', segExpense: '.seg-type button[data-value="expense"]', segTransfer: '.seg-type button[data-value="transfer"]', payLabel: 'label.field:has-text("どこから払った")', segPay: '.seg-pay', payBank: '.seg-pay button[data-value="bank"]', payAdv: '.seg-pay button[data-value="advance"]', acct: 'label.field:has-text("支払った口座") select', desc: 'label.field:has-text("摘要") input', receipt: 'label.check:has-text("あり")', memo: 'label.field:has-text("メモ") input', linesHead: ':text("明細行")', lineFund: '.line-fund', lineAcc: '.line-account', lineDetail: '.line-detail', lineAmt: '.line-amount', lineDesc: '.line-desc', sumRow: 'tfoot :text("合計"), :text("合計")', addLine: 'button:has-text("行を追加")', submit: 'button:has-text("登録する")', listHead: ':text("伝票一覧")', sortHint: ':text("列の見出しをクリックで並び替え")', csv: 'button:has-text("CSV書き出し(行単位)")', thead: 'table.tbl thead tr', thDate: 'th[data-key="date"]', thType: 'th[data-key="type"]', thAccount: 'th[data-key="account"]', thAmount: 'th[data-key="amount"]', thAccountLabel: 'th[data-key="account"] .sf-label', thAccountFilter: 'th[data-key="account"] .sf-filter', thAmountLabel: 'th[data-key="amount"] .sf-label', dateDir: 'th[data-key="date"] .sf-dir', row1: 'tr.voucher-row', edit1: 'tr.voucher-row button:has-text("編集")', filterType: '.filter-type', settledRow: 'tr.voucher-row:has(.badge:has-text("精算済"))', subRow: 'tr.detail.sub' };
await shot(p, 'pc-entries', E, { fullPage: true });
// 並び替え(合計 ▲)
await p.click('th[data-key="amount"] .sf-label'); await p.waitForTimeout(150);
await shot(p, 'pc-entries-sort', { thead: 'table.tbl thead tr', thAmount: 'th[data-key="amount"]', dir: 'th[data-key="amount"] .sf-dir', thDate: 'th[data-key="date"]' }, { fullPage: true });
await p.click('th[data-key="amount"] .sf-label'); await p.waitForTimeout(100); await p.click('th[data-key="amount"] .sf-label'); await p.waitForTimeout(100);
// 絞り込み(科目 ▼ → ポップオーバー)
await p.click('th[data-key="account"] .sf-filter'); await p.waitForTimeout(150);
await shot(p, 'pc-entries-popover', { thAccountFilter: 'th[data-key="account"] .sf-filter', popover: '.popover', clearBtn: '.popover button:has-text("解除")', applyBtn: '.popover button:has-text("適用")', chk: '.popover input[value="行事費"]', search: '.popover input[type=text]' }, { fullPage: true });
await p.click('.popover button:has-text("解除")'); await p.check('.popover input[value="行事費"]'); await p.click('.popover button:has-text("適用")'); await p.waitForTimeout(200);
await shot(p, 'pc-entries-chips', { chips: '.sf-chips', chip: '.sf-chips .chip', chipX: '.sf-chips .chip .chip-x', clearAll: '.sf-chips button:has-text("すべて解除")', thActive: 'th[data-key="account"].sf-active', csvShown: 'button:has-text("CSV(表示中")', csvAll: 'button:has-text("CSV(全件)")', total: '.row.muted:has-text("表示中の収入")' }, { fullPage: true });
await p.click('.sf-chips button:has-text("すべて解除")'); await p.waitForTimeout(150);
await p.click('.seg-pay button[data-value="advance"]'); await p.waitForTimeout(150);
await shot(p, 'pc-entries-advance', { segPay: '.seg-pay', payAdv: '.seg-pay button[data-value="advance"]', person: 'label.field:has-text("立替者") input', segSettle: '.seg-settle', unsettled: '.seg-settle button[data-value="unsettled"]', settled: '.seg-settle button[data-value="settled"]', checks: 'label.field:has-text("精算書・承認")', formChk: '.settle-form', approveChk: '.settle-approve', hint: 'label.field:has-text("精算書・承認") .hint, label.field:has-text("精算書・承認") small', submit: 'button:has-text("登録する")', desc: 'label.field:has-text("摘要") input' }, { fullPage: true });
await p.click('.seg-settle button[data-value="settled"]'); await p.waitForTimeout(150);
await shot(p, 'pc-entries-settled', { settled: '.seg-settle button[data-value="settled"]', date: '.settle-date', bank: '.settle-bank', formChk: '.settle-form', approveChk: '.settle-approve', reason: '.inline-reason', checks: 'label.field:has-text("精算書・承認")', submit: 'button:has-text("登録する")' }, { fullPage: true });
await p.click('.seg-settle button[data-value="unsettled"]'); await p.waitForTimeout(100);
await p.click('.seg-type button[data-value="transfer"]'); await p.waitForTimeout(150);
await shot(p, 'pc-entries-transfer', { segTransfer: '.seg-type button[data-value="transfer"]', from: 'label.field:has-text("出金する口座") select', to: 'label.field:has-text("入金する口座") select', amount: 'label.field:has-text("金額") input', desc: 'label.field:has-text("摘要") input', submit: 'button:has-text("登録する")' }, { fullPage: true });
await p.click('.seg-type button[data-value="income"]'); await p.waitForTimeout(150);
await shot(p, 'pc-entries-income', { segIncome: '.seg-type button[data-value="income"]', payLabel: 'label.field:has-text("どこに入った")', payBank: '.seg-pay button[data-value="bank"]', acct: 'label.field:has-text("口座") select', submit: 'button:has-text("登録する")' }, { fullPage: true });
await p.click('.seg-type button[data-value="expense"]'); await p.waitForTimeout(100);
await p.locator('tr.voucher-row button:has-text("編集")').first().click(); await p.waitForTimeout(250);
await shot(p, 'pc-entries-edit', { head: 'h2:has-text("伝票の編集")', save: '#main .btn.primary:has-text("保存")', cancel: 'button:has-text("編集をやめる")', lineAmt: '.line-amount', desc: 'label.field:has-text("摘要") input' }, { fullPage: true });
await p.click('button:has-text("編集をやめる")'); await p.waitForTimeout(150);
// サンプルの繰越金は手入力なので、e2e と同じ手順で自動作成(期首残高と連動)に切り替える
await p.evaluate(() => { Store.data.entries = Store.data.entries.filter(e => !(e.type === 'income' && e.payment === 'none')); Store.commit(); });
await tab(p, '口座');
{ const row = p.locator('table.tbl tbody tr').first(); const v = await row.locator('input.amount').inputValue(); await row.locator('input.amount').fill(v); await row.locator('input.amount').press('Tab'); await p.waitForTimeout(300); }
await shot(p, 'pc-bank-carry', { carryNote: '.note.plain', badge: '.note.plain .badge', opening1: 'table.tbl tbody tr:nth-child(1) input.amount' }, { fullPage: true });
await tab(p, '日々の記録');
await p.click('tr.voucher-row:has-text("期首残高と連動") button:has-text("編集")'); await p.waitForTimeout(250);
await shot(p, 'pc-entries-carry', { head: 'h2:has-text("伝票の編集")', segIncome: '.seg-type button[data-value="income"]', payNone: '.seg-pay button[data-value="none"]', note: '.note:has-text("口座を動かさない")', badge: '.badge:has-text("期首残高と連動")', lineAcc: '.line-account', lineAmt: '.line-amount', cancel: 'button:has-text("編集をやめる")' }, { fullPage: true });
await p.click('button:has-text("編集をやめる")'); await p.waitForTimeout(150);
// 立替
await tab(p, '立替');
await shot(p, 'pc-advance', { thPerson: 'table.tbl thead th[data-key]', head: 'h2:has-text("未精算の立替")', total: '.panel-head :text("合計")', recordLink: 'button:has-text("立替を記録する")', row1: 'table.tbl tbody tr:nth-child(1)', make1: 'table.tbl tbody tr:nth-child(1) button:has-text("精算書を作る")', listHead: 'h2:has-text("立替精算書")', hint: '.panel-head .muted:has-text("承認欄")', pendingRow: 'tr:has(.inline-reason)', pendingApproval: 'tr:has(.inline-reason) .approval.pending', checkedApproval: 'tr:has(.inline-reason) .approval:not(.pending)', reason: '.inline-reason', record: 'tr:has(.inline-reason) button:has-text("精算を記録")', printBtn: 'tr:has(.inline-reason) button:has-text("印刷")', del: 'tr:has(.inline-reason) button:has-text("削除")', status: 'tr:has(.inline-reason) .badge', hint2: '.panel-head .muted:has-text("精算ブロック")', settledRow: 'tr:has(button:has-text("精算を取り消す"))', undo: 'button:has-text("精算を取り消す")' }, { fullPage: true });
await p.locator('table.tbl tbody tr button:has-text("精算書を作る")').first().click(); await p.waitForTimeout(250);
await shot(p, 'pc-advance-make-modal', { modal: '.modal-back.show .modal', title: '.modal-back.show .modal-head, .modal-back.show h3', checks: '.modal-back.show tbody input[type=checkbox]', ok: '.modal-back.show .modal-foot .btn.primary', cancel: '.modal-back.show .modal-foot .btn:has-text("やめる")' });
await cancelModal(p);
// 承認をすべてチェックして「精算を記録」モーダル
await p.evaluate(() => { const s = Store.data.advances.settlements.find(x => !x.settledDate); s.approvals.forEach(a => { a.checked = true; a.date = Calc.todayStr(); }); Store.commit(); UI.App.refresh(); }); await p.waitForTimeout(250);
await p.locator('button:has-text("精算を記録"):not([disabled])').first().click(); await p.waitForTimeout(250);
await shot(p, 'pc-advance-record-modal', { modal: '.modal-back.show .modal', date: '.modal-back.show input[type=date]', bank: '.modal-back.show select', ok: '.modal-back.show .modal-foot .btn.primary', cancel: '.modal-back.show .modal-foot .btn:has-text("やめる")' });
await cancelModal(p);
// 決算
await tab(p, '予算実績対比(決算)');
await shot(p, 'pc-report', { head: 'h2:has-text("予算実績対比")', printBtn: 'button:has-text("決算報告書を印刷")', cards: '.cards', carry: '.cards .card:nth-child(3)', integrityHead: 'h3:has-text("整合チェック")', integrityPanel: '.panel:has(h3:has-text("整合チェック"))', ok: '.badge.ok:has-text("一致")', incomeHead: 'h3:has-text("収入の部")', expenseHead: 'h3:has-text("支出の部")', monthlyHead: 'h3:has-text("月次推移")' }, { fullPage: true });
// 帳票印刷
await tab(p, '帳票印刷');
await shot(p, 'pc-print', { head: 'h2:has-text("帳票印刷")', docSel: 'label.field:has-text("帳票") select', paper: 'label.field:has-text("用紙") .btn-group', orient: 'label.field:has-text("向き") .btn-group', font: 'label.field:has-text("書体") .btn-group', neg: 'label.field:has-text("マイナス") .btn-group', header: 'label.check:has-text("ヘッダー")', sign: 'label.check:has-text("署名欄")', detail: 'label.check:has-text("内訳行")', printBtn: 'button:has-text("印刷 / PDF保存")', note: '.muted:has-text("PDFに保存")', sheet: '#main .sheet' }, { fullPage: false });
await p.evaluate(() => { localStorage.removeItem('pta-kaikei:hint:print'); window.print = () => {}; });
await p.click('button:has-text("印刷 / PDF保存")'); await p.waitForTimeout(250);
await shot(p, 'pc-print-modal', { modal: '.modal-back.show .modal', chk: '.modal-back.show input[type=checkbox]', ok: '.modal-back.show .modal-foot .btn.primary', cancel: '.modal-back.show .modal-foot .btn:has-text("やめる")' });
await cancelModal(p);
// 直す必要がある伝票(科目を削除して発生させる)
await tab(p, '科目マスター');
await p.locator('tr:has(input[value="防犯費"]) button:has-text("削除")').click(); await p.waitForTimeout(200);
await p.click('.modal-back.show .modal-foot .btn.danger'); await p.waitForTimeout(300);
await tab(p, 'ホーム');
await shot(p, 'pc-incomplete', { badge: '#incomplete-badge', warn: '.warn-list li:has-text("直す必要がある伝票")', warnBtn: '.warn-list li:has-text("直す必要がある伝票") button', save: '#btn-save' }, { fullPage: true });
await p.click('#incomplete-badge'); await p.waitForTimeout(250);
await shot(p, 'pc-incomplete-modal', { modal: '.modal-back.show .modal', row: '.modal-back.show tr.incomplete-row', close: '.modal-back.show .modal-foot .btn' });
await p.locator('.modal-back.show tr.incomplete-row:has-text("伝票")').first().click(); await p.waitForTimeout(300);
await shot(p, 'pc-incomplete-fix', { note: '.note.error', invalid: 'select.line-account.invalid', save: '#main .btn.primary:has-text("保存")' }, { fullPage: true });
// ================= スマホ =================
const m = await newPage(390, 844);
await loadSample(m);
await tab(m, 'ホーム');
await shot(m, 'm-home', { header: 'header', tabs: '#tabs', save: '#btn-save', open: '#btn-open, header button:has-text("帳簿を開く")', cards: '.cards' }, { fullPage: true });
await tab(m, '日々の記録');
await m.click('.seg-type button[data-value="expense"]').catch(() => {}); await m.waitForTimeout(100);
await shot(m, 'm-entries', { segType: '.seg-type', segPay: '.seg-pay', submit: 'button:has-text("登録する")', lineAmt: '.line-amount' }, { fullPage: true });

writeFileSync(join(here, 'img', 'rects.json'), JSON.stringify(rects, null, 1));
await browser.close();
console.log('done');
