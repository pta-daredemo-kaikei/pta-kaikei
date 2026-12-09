// tests/e2e.mjs — 実ブラウザ(Chromium headless)で file:// の dist を開き、受け入れ条件を一通り操作する。
// 依存: playwright(このリポジトリには同梱しない)。例: NODE_PATH=/path/to/node_modules node tests/e2e.mjs
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch (e) { console.error('playwright が見つかりません。NODE_PATH を指定してください。'); process.exit(2); }

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist', 'pta-kaikei.html');
const outDir = join(here, 'out'); mkdirSync(outDir, { recursive: true });
const url = 'file://' + dist;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'ja-JP' });
const page = await ctx.newPage();
const consoleErrors = [], requests = [];
page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', e => consoleErrors.push('pageerror: ' + e.message));
page.on('request', r => requests.push(r.url()));

let passed = 0, failed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); try { console.log('       toasts: ' + JSON.stringify(await page.locator('.toast').allTextContents())); } catch (_) {} await page.screenshot({ path: join(outDir, 'fail-' + passed + '-' + failed + '.png') }).catch(() => {}); }
}
const tab = async (title) => { await page.click(`#tabs .tab:has-text("${title}")`); await page.waitForTimeout(80); };
const modalPrimary = async () => { await page.click('.modal-back.show .modal-foot .btn.primary, .modal-back.show .modal-foot .btn.danger'); await page.waitForTimeout(120); };
const state = (fn, arg) => page.evaluate(fn, arg);
const snapshot = () => state(() => { const d = Store.draftObject(); delete d.meta; return JSON.stringify(d); });  // 写真は下書きに含めない仕様なので除いて比較
const pdfPages = (buf) => (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;

await page.goto(url);
await page.waitForTimeout(300);

await step('起動: file:// で開ける・JSエラーなし', async () => {
  assert.ok(await page.isVisible('#tabs'));
  assert.deepEqual(consoleErrors, []);
});
await step('サンプルデータ投入', async () => {
  await tab('設定');
  await page.click('button:has-text("サンプルデータを入れる")');
  await page.waitForTimeout(200);
  if (await page.isVisible('.modal-back.show')) await modalPrimary();
  await page.waitForTimeout(200);
  const n = await state(() => Store.data.entries.length);
  assert.ok(n > 20, 'entries=' + n);
  assert.equal(await state(() => Store.data.org.name), '○○小学校PTA');
  await page.screenshot({ path: join(outDir, '01-home.png'), fullPage: true });
});
await step('予算: 内訳つき・予備費自動調整で収入合計=支出合計', async () => {
  await tab('予算');
  const v = await state(() => Calc.budgetView(Store.data, 'general'));
  assert.equal(v.diff, 0); assert.ok(v.hasBalancing);
  assert.ok(await page.isVisible('.budget-totals .ok'));
  // プルダウンから科目追加 → 行が増える
  const before = await state(() => Store.data.budget.general.expense.length);
  await tab('予算');
  const sel = page.locator('.budget-layout select').first();
  const opts = await sel.locator('option').allTextContents();
  if (opts.length > 1) {
    await sel.selectOption({ index: 1 });
    await page.waitForTimeout(150);
    assert.equal(await state(() => Store.data.budget.general.expense.length), before + 1);
  } else console.log('       (サンプルでは支出科目がすべて予算表にあるためプルダウン追加は省略)');
  // 内訳を開いて行追加 → 内訳合計が親の額
  await page.click('.budget-table tbody tr:first-child button:has-text("内訳")');
  await page.waitForTimeout(100);
  await page.screenshot({ path: join(outDir, '02-budget.png'), fullPage: true });
  const first = await state(() => { const v = Calc.budgetView(Store.data, 'general'); const r = v.expense[0]; return { amount: r.amount, sum: Calc.sum(r.line.details, Calc.detailAmount), n: r.line.details.length }; });
  assert.ok(first.n > 0); assert.equal(first.amount, first.sum);
});
await step('予算: ドラッグ&ドロップで科目を予算表へ', async () => {
  await tab('予算');
  await page.click('.chart-list .btn-group button:has-text("収入")');
  await page.waitForTimeout(100);
  const item = page.locator('.chart-item:not(.used)').first();
  if (await item.count() === 0) { console.log('       (追加できる収入科目が残っていないため省略)'); return; }
  const name = (await item.locator('span').nth(1).textContent()).trim();
  const before = await state(() => Store.data.budget.general.income.length);
  await item.dragTo(page.locator('.dropzone'));
  await page.waitForTimeout(200);
  const after = await state(() => Store.data.budget.general.income.length);
  assert.equal(after, before + 1, 'DnD で行が増えない(' + name + ')');
});
await step('日々の記録: 口座支出と立替支出をフォームから追加', async () => {
  await tab('日々の記録');
  const n0 = await state(() => Store.data.entries.length);
  console.log('       (記録数 ' + n0 + ' 件から開始)');
  await page.fill('.panel input[type=date]', '2026-12-10');
  await page.click('.seg-type button[data-value="expense"]').catch(() => {});
  await page.waitForTimeout(80);
  await page.locator('.line-account').first().selectOption({ index: 1 });
  await page.waitForTimeout(80);
  await page.fill('.line-amount', '1234');
  await page.fill('label.field:has-text("摘要") input', 'E2E 口座支出');
  await page.click('button:has-text("登録する")');
  await page.waitForTimeout(150);
  assert.equal(await state(() => Store.data.entries.length), n0 + 1);
  // 立替
  await page.click('.seg-type button[data-value="expense"]').catch(() => {});
  await page.waitForTimeout(80);
  await page.locator('.line-account').first().selectOption({ index: 2 });
  await page.waitForTimeout(80);
  await page.fill('.line-amount', '2500');
  await page.fill('label.field:has-text("摘要") input', 'E2E 立替支出');
  await page.click('.seg-pay button[data-value="advance"]');
  await page.waitForTimeout(80);
  await page.fill('label.field:has-text("立替者") input', '立替者Z');
  await page.click('button:has-text("登録する")');
  await page.waitForTimeout(150);
  assert.equal(await state(() => Store.data.entries.length), n0 + 2);
  const z = await state(() => Calc.unsettledAdvances(Store.data).byPerson['立替者Z']);
  assert.equal(z.total, 2500);
  await page.screenshot({ path: join(outDir, '03-entries.png'), fullPage: true });
});
await step('伝票: 明細行 3 本(内訳項目つき・会計区分混在)を 1 枚で登録 → 口座は合計 1 行、実績は行単位', async () => {
  await tab('日々の記録');
  const before = await state(() => ({ n: Store.data.entries.length, b1: Calc.bankBalances(Store.data).b1.balance, act: Calc.actuals(Store.data).byAccount }));
  await page.fill('.panel input[type=date]', '2026-12-11');
  await page.click('.seg-type button[data-value="expense"]').catch(() => {}); await page.waitForTimeout(80);
  await page.fill('label.field:has-text("摘要") input', 'E2E ○○ストア まとめ買い');
  // 1 行目: 行事費 + 内訳
  const gyoji = await state(() => Store.data.accountsChart.find(a => a.name === '行事費' && a.fundId === 'general').id);
  await page.locator('.line-account').nth(0).selectOption(gyoji); await page.waitForTimeout(100);
  assert.equal(await page.locator('.line-detail').nth(0).isDisabled(), false, '行事費には内訳がある');
  await page.locator('.line-detail').nth(0).selectOption({ index: 1 });
  await page.fill('.line-amount >> nth=0', '3000');
  // Enter で行追加
  await page.locator('.line-desc').nth(0).fill('景品'); await page.locator('.line-desc').nth(0).press('Enter'); await page.waitForTimeout(100);
  assert.equal(await page.locator('.voucher-lines tbody tr').count(), 2);
  const shomo = await state(() => Store.data.accountsChart.find(a => a.name === '消耗品費' && a.fundId === 'general').id);
  await page.locator('.line-account').nth(1).selectOption(shomo); await page.waitForTimeout(100);
  assert.equal(await page.locator('.line-detail').nth(1).isDisabled(), true, '消耗品費には内訳がない');
  await page.fill('.line-amount >> nth=1', '1,200');
  // ＋行を追加 → 特別会計の行
  await page.click('button:has-text("＋ 行を追加")'); await page.waitForTimeout(100);
  await page.locator('.line-fund').nth(2).selectOption('f1'); await page.waitForTimeout(100);
  const kinen = await state(() => Store.data.accountsChart.find(a => a.name === '記念品費').id);
  await page.locator('.line-account').nth(2).selectOption(kinen); await page.waitForTimeout(100);
  await page.fill('.line-amount >> nth=2', '800');
  assert.equal((await page.locator('.voucher-lines tfoot b.num').textContent()).replace(/\s/g, ''), '5,000円');
  await page.click('button:has-text("登録する")'); await page.waitForTimeout(200);
  const after = await state(() => { const e = Store.data.entries.find(x => x.desc === 'E2E ○○ストア まとめ買い'); return { n: Store.data.entries.length, b1: Calc.bankBalances(Store.data).b1.balance, act: Calc.actuals(Store.data).byAccount, lines: e && e.lines.length, total: e && Calc.voucherTotal(e), no: e && e.no, funds: e && e.lines.map(l => l.fundId) }; });
  assert.equal(after.n, before.n + 1); assert.equal(after.lines, 3); assert.equal(after.total, 5000); assert.match(after.no, /^V-\d{4}$/);
  assert.equal(after.b1, before.b1 - 5000, '口座は伝票合計で 1 回');
  assert.equal(after.act[gyoji], (before.act[gyoji] || 0) + 3000); assert.equal(after.act[shomo], (before.act[shomo] || 0) + 1200); assert.equal(after.act[kinen], (before.act[kinen] || 0) + 800);
  assert.deepEqual(after.funds, ['general', 'general', 'f1']);
  assert.ok(await page.isVisible('td:has-text("行事費 ほか2件")'));
  await page.click('tr.voucher-row:has-text("まとめ買い")'); await page.waitForTimeout(150);
  assert.equal(await page.locator('tr.detail table tbody tr').count(), 3, '展開で明細行 3');
  await page.screenshot({ path: join(outDir, '03b-voucher.png'), fullPage: true });
});
await step('伝票内で精算: 立替支出を「精算済」で登録 → 精算書(1伝票=1精算書)+出金 1 件・整合一致・従属行 → フィルタ「立替(未精算のみ)」→ 未精算に戻すと出金が消える', async () => {
  await tab('日々の記録');
  const n0 = await state(() => Store.data.entries.length);
  const s0 = await state(() => Store.data.advances.settlements.length);
  const b0 = await state(() => Calc.bankBalances(Store.data).b1.balance);
  await page.fill('.panel input[type=date]', '2026-12-10');
  await page.click('.seg-type button[data-value="expense"]').catch(() => {});
  await page.waitForTimeout(80);
  await page.locator('.line-account').first().selectOption({ index: 2 });
  await page.waitForTimeout(80);
  await page.fill('.line-amount', '4800');
  await page.fill('label.field:has-text("摘要") input', 'E2E 伝票内精算');
  await page.click('.seg-pay button[data-value="advance"]'); await page.waitForTimeout(80);
  await page.fill('label.field:has-text("立替者") input', '立替者Y');
  assert.equal(await page.locator('.settle-date').count(), 0, '未精算のときは精算日を出さない');
  await page.click('.seg-settle button[data-value="settled"]'); await page.waitForTimeout(80);
  assert.ok(await page.isVisible('.inline-reason:has-text("承認が未チェック")'));
  await page.fill('.settle-date', '2026-12-11');
  await page.selectOption('.settle-bank', 'b1');
  await page.check('.settle-form');
  const ap = page.locator('.settle-approve'); const na = await ap.count(); assert.ok(na >= 2);
  for (let i = 0; i < na; i++) await ap.nth(i).check();
  await page.click('button:has-text("登録する")'); await page.waitForTimeout(250);
  const r = await state((args) => {
    const d = Store.data; const e = d.entries.find(x => x.desc === 'E2E 伝票内精算'); const s = d.advances.settlements.find(x => x.entryIds.length === 1 && x.entryIds[0] === e.id);
    const p = d.entries.filter(x => x.type === 'settlement' && x.settlementId === (s && s.id));
    return { n: d.entries.length, sN: d.advances.settlements.length, s: s && { no: s.no, settled: s.settledDate, bank: s.settledBankAccountId, formIssued: s.formIssued, appr: s.approvals.every(a => a.checked && a.date) }, p: p.map(x => ({ amount: x.amount, date: x.date, bank: x.bankAccountId })), status: e.advance.status, mode: Calc.voucherSettlementMode(d, e), bank: Calc.bankBalances(d).b1.balance, ok: Calc.integrity(d).ok };
  });
  assert.equal(r.n, n0 + 2, '立替伝票 + 出金伝票'); assert.equal(r.sN, s0 + 1);
  assert.ok(r.s && r.s.settled === '2026-12-11' && r.s.bank === 'b1' && r.s.formIssued && r.s.appr, JSON.stringify(r.s));
  assert.deepEqual(r.p, [{ amount: 4800, date: '2026-12-11', bank: 'b1' }]);
  assert.equal(r.status, 'settled'); assert.equal(r.mode, 'single'); assert.equal(r.bank, b0 - 4800); assert.equal(r.ok, true);
  // 一覧: 出金は独立行ではなく従属行
  assert.equal(await page.locator('tr.voucher-row:has-text("立替精算 立替者Y")').count(), 0, '出金伝票を独立行にしない');
  assert.ok(await page.isVisible('tr.detail.sub:has-text("↳ 精算 2026-12-11")'), '従属行');
  await state(() => TabEntries.sf.setFilter('type', ['立替精算'])); await page.waitForTimeout(150);
  assert.equal(await page.locator('tr.voucher-row:has-text("立替精算 立替者Y")').count(), 1, '種別「立替精算」では独立行で見える');
  await state(() => { TabEntries.sf.setFilter('type', null); TabEntries.sf.setFilter('advance', ['未精算']); }); await page.waitForTimeout(150);
  assert.ok(await page.isVisible('tr.voucher-row:has-text("立替者Z")')); assert.equal(await page.locator('tr.voucher-row:has-text("立替者Y")').count(), 0);
  await state(() => TabEntries.sf.clear()); await page.waitForTimeout(150);
  // 編集 → 未精算に戻す
  await page.locator('tr.voucher-row:has-text("E2E 伝票内精算") button:has-text("編集")').click(); await page.waitForTimeout(150);
  assert.ok(await page.isVisible('.seg-settle button.on[data-value="settled"]'));
  assert.equal(await page.locator('.line-amount[readonly]').count(), 0, '1伝票=1精算書 はロックしない');
  await page.click('.seg-settle button[data-value="unsettled"]'); await page.waitForTimeout(80);
  await page.click('#main button.btn.primary:has-text("保存")'); await page.waitForTimeout(250);
  const r2 = await state(() => { const d = Store.data; const e = d.entries.find(x => x.desc === 'E2E 伝票内精算'); return { n: d.entries.length, payouts: d.entries.filter(x => x.type === 'settlement' && x.settlementId === e.advance.settlementId).length, status: e.advance.status, sN: d.advances.settlements.length, bank: Calc.bankBalances(d).b1.balance, ok: Calc.integrity(d).ok, unsettledY: Calc.unsettledAdvances(d).byPerson['立替者Y'].total }; });
  assert.equal(r2.n, n0 + 1); assert.equal(r2.payouts, 0); assert.equal(r2.status, 'unsettled'); assert.equal(r2.sN, s0 + 1, '精算書は承認待ちで残る'); assert.equal(r2.bank, b0); assert.equal(r2.ok, true); assert.equal(r2.unsettledY, 4800);
  // 立替タブ側にも同じデータが見える(承認待ち)
  await tab('立替');
  assert.ok(await page.isVisible('tr.person-row:has-text("立替者Y")'));
  assert.ok(await page.isVisible('tr:has-text("立替者Y") .badge:has-text("承認済・精算待ち")'));
});
await step('スクロール: 一覧最下部の伝票行をクリックしても先頭に飛ばない(展開は行の DOM だけ差し替え、refresh は位置を保つ)', async () => {
  await tab('日々の記録');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(120);
  const y0 = await state(() => window.scrollY);
  assert.ok(y0 > 300, 'スクロールできる長さがある: ' + y0);
  const rows = page.locator('tr.voucher-row'); const n = await rows.count(); assert.ok(n >= 20, '一覧 ' + n + ' 件');
  const linesBefore = await page.locator('tr.detail.lines').count();
  await rows.last().click(); await page.waitForTimeout(400);
  assert.equal(await state(() => window.scrollY), y0, '展開後も scrollY が変わらない');
  assert.equal(await page.locator('tr.detail.lines').count(), linesBefore + 1, '明細行が展開される');
  await rows.last().click(); await page.waitForTimeout(400);
  assert.equal(await page.locator('tr.detail.lines').count(), linesBefore, '折りたたみ');
  assert.equal(await state(() => window.scrollY), y0);
  // 全体再描画(フィルタ変更)でも位置を保つ
  await page.evaluate(() => window.scrollTo(0, 400)); await page.waitForTimeout(80);
  await state(() => TabEntries.sf.setFilter('type', ['支出'])); await page.waitForTimeout(200);
  assert.equal(await state(() => window.scrollY), 400, 'refresh でも scrollY を保つ');
  await state(() => TabEntries.sf.clear()); await page.waitForTimeout(150);
  // 立替タブの人別行(refresh 経由)も先頭に飛ばない
  await tab('立替');
  await page.evaluate(() => window.scrollTo(0, 150)); await page.waitForTimeout(80);
  const yB = await state(() => window.scrollY);
  await page.locator('tr.person-row').first().click(); await page.waitForTimeout(200);
  const yA = await state(() => window.scrollY);
  assert.ok(yA === yB || yA === await state(() => Math.max(0, document.documentElement.scrollHeight - window.innerHeight)), '立替タブ: ' + yB + ' -> ' + yA);
  await page.locator('tr.person-row').first().click(); await page.waitForTimeout(100);
  await page.evaluate(() => window.scrollTo(0, 0));
});
await step('展開アニメーション: height が段階的に増え、完了後 auto・行の top は前後一致(±1px)・閉じると逆再生で消える・reduced-motion は即時', async () => {
  await tab('日々の記録');
  const r = await page.evaluate(async () => {
    const raf = () => new Promise(res => requestAnimationFrame(res));
    const row = Array.from(document.querySelectorAll('tr.voucher-row')).filter(x => !x.nextElementSibling || !x.nextElementSibling.classList.contains('expand'))[6];
    row.scrollIntoView({ block: 'center' }); await raf(); await raf();
    const top0 = row.getBoundingClientRect().top, y0 = window.scrollY;
    row.click();
    const hs = [];
    for (let i = 0; i < 8; i++) { await raf(); const w = row.nextElementSibling.querySelector('.expand-body'); hs.push(Math.round(w.getBoundingClientRect().height)); }
    await new Promise(res => setTimeout(res, 450));
    const w = row.nextElementSibling.querySelector('.expand-body');
    const out = { hs, finalStyle: w.style.height, finalH: w.getBoundingClientRect().height, top0, top1: row.getBoundingClientRect().top, y0, y1: window.scrollY, cls: row.nextElementSibling.className };
    // 閉じる: 逆再生 → 行が消える
    row.click();
    const hc = [];
    for (let i = 0; i < 6; i++) { await raf(); const n = row.nextElementSibling; const ww = n && n.querySelector('.expand-body'); hc.push(ww ? Math.round(ww.getBoundingClientRect().height) : -1); }
    await new Promise(res => setTimeout(res, 450));
    out.hc = hc; out.closed = !(row.nextElementSibling && row.nextElementSibling.classList.contains('expand')); out.top2 = row.getBoundingClientRect().top;
    return out;
  });
  assert.ok(new Set(r.hs).size >= 2, '2 フレーム以上で異なる高さ: ' + r.hs);
  assert.ok(r.hs.every((h, i) => i === 0 || h >= r.hs[i - 1]), '単調に増える: ' + r.hs);
  assert.equal(r.finalStyle, 'auto', '完了後は height:auto'); assert.ok(r.finalH > 30, '展開後の高さ ' + r.finalH);
  assert.ok(Math.abs(r.top1 - r.top0) <= 1, '行の top が前後一致: ' + r.top0 + ' → ' + r.top1);
  assert.ok(/\blines\b/.test(r.cls) && /\bexpand\b/.test(r.cls));
  assert.ok(r.hc.some((h, i) => i > 0 && h >= 0 && h < r.hc[0]), '閉じるとき高さが減る: ' + r.hc);
  assert.ok(r.closed, '閉じ終わると展開行が消える'); assert.ok(Math.abs(r.top2 - r.top0) <= 1, '閉じた後も行の top が一致: ' + r.top2);
  // reduced-motion: 即時に height:auto
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const q = await page.evaluate(() => { const row = Array.from(document.querySelectorAll('tr.voucher-row')).filter(x => !x.nextElementSibling || !x.nextElementSibling.classList.contains('expand'))[8]; row.click(); const w = row.nextElementSibling.querySelector('.expand-body'); const o = { style: w.style.height, h: w.getBoundingClientRect().height }; row.click(); o.closed = !(row.nextElementSibling && row.nextElementSibling.classList.contains('expand')); return o; });
  assert.equal(q.style, 'auto'); assert.ok(q.h > 30); assert.ok(q.closed, 'reduced-motion では即時に閉じる');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // 立替タブも同じ部品
  await tab('立替');
  const a = await page.evaluate(async () => { const raf = () => new Promise(res => requestAnimationFrame(res)); const row = document.querySelector('tr.person-row'); row.click(); const hs = []; for (let i = 0; i < 6; i++) { await raf(); hs.push(Math.round(row.nextElementSibling.querySelector('.expand-body').getBoundingClientRect().height)); } await new Promise(res => setTimeout(res, 450)); return { hs, cls: row.nextElementSibling.className, auto: row.nextElementSibling.querySelector('.expand-body').style.height }; });
  assert.ok(new Set(a.hs).size >= 2 && /expand/.test(a.cls) && a.auto === 'auto', JSON.stringify(a));
  await page.evaluate(() => document.querySelector('tr.person-row').click()); await page.waitForTimeout(450);
});
await step('一覧の列ヘッダー: 合計の降順/昇順/解除、科目チェックで絞込(件数・合計が変わる・チップ)、期間、すべて解除、従属行の追随、立替タブの並び替え', async () => {
  await tab('日々の記録');
  const amounts = async () => page.locator('tr.voucher-row td:nth-child(6)').allInnerTexts().then(a => a.map(s => Number(s.replace(/[^\d-]/g, ''))));
  const n0 = (await amounts()).length;
  // 並び替え: 合計 ▲ → ▼ → 解除
  await page.click('th[data-key="amount"] .sf-label'); await page.waitForTimeout(150);
  let a = await amounts(); assert.ok(a.every((v, i) => i === 0 || a[i - 1] <= v), '昇順: ' + a.slice(0, 5)); assert.ok(await page.isVisible('th[data-key="amount"] .sf-dir:has-text("▲")'));
  await page.click('th[data-key="amount"] .sf-label'); await page.waitForTimeout(150);
  a = await amounts(); assert.ok(a.every((v, i) => i === 0 || a[i - 1] >= v), '降順: ' + a.slice(0, 5)); assert.ok(await page.isVisible('th[data-key="amount"] .sf-dir:has-text("▼")'));
  // 従属行「↳ 精算」は並び替え後も元の立替伝票の直下
  const sub = await state(() => Array.from(document.querySelectorAll('tr.detail.sub')).map(tr => { const prev = tr.previousElementSibling; const row = prev.classList.contains('lines') ? prev.previousElementSibling : prev; return row.classList.contains('voucher-row') && /精算済/.test(row.textContent); }));
  assert.ok(sub.length >= 1 && sub.every(Boolean), '従属行が元伝票の直下: ' + JSON.stringify(sub));
  await page.click('th[data-key="amount"] .sf-label'); await page.waitForTimeout(150);
  assert.equal(await page.locator('th[data-key="amount"] .sf-dir').count(), 0, '3 回目で解除'); assert.ok(await page.isVisible('th[data-key="date"] .sf-dir:has-text("▼")'), '既定(日付降順)に戻る');
  const dates = await page.locator('tr.voucher-row td:nth-child(1)').allInnerTexts();
  assert.ok(dates.every((v, i) => i === 0 || dates[i - 1].trim().slice(-10) >= v.trim().slice(-10)), '既定の日付降順に戻る');
  // 科目フィルタ: 行事費だけ
  const totalBefore = await page.locator('.row.muted:has-text("表示中の収入")').innerText();
  await page.click('th[data-key="account"] .sf-filter'); await page.waitForTimeout(120);
  assert.ok(await page.isVisible('.popover'));
  await page.click('.popover button:has-text("解除")'); await page.check('.popover input[value="行事費"]');
  await page.click('.popover button:has-text("適用")'); await page.waitForTimeout(200);
  const n1 = (await amounts()).length; assert.ok(n1 > 0 && n1 < n0, '絞込で件数が減る ' + n0 + ' → ' + n1);
  assert.ok(await page.isVisible('.sf-chips .chip:has-text("科目=行事費")'));
  assert.ok(await page.isVisible('th[data-key="account"].sf-active'));
  assert.notEqual(await page.locator('.row.muted:has-text("表示中の収入")').innerText(), totalBefore, '表示中の合計が追随');
  assert.ok(await page.isVisible('button:has-text("CSV(表示中 ' + n1 + ' 枚)")'));
  const rowsAcc = await page.locator('tr.voucher-row td:nth-child(5)').allInnerTexts(); assert.ok(rowsAcc.every(t => /行事費/.test(t)), rowsAcc.slice(0, 3).join('|'));
  // 期間フィルタを重ねる
  await page.click('th[data-key="date"] .sf-filter'); await page.waitForTimeout(120);
  await page.fill('.popover input[type=date] >> nth=0', '2026-10-01'); await page.fill('.popover input[type=date] >> nth=1', '2026-12-31');
  await page.click('.popover button:has-text("適用")'); await page.waitForTimeout(200);
  const n2 = (await amounts()).length; assert.ok(n2 <= n1);
  const ds = await page.locator('tr.voucher-row td:nth-child(1)').allInnerTexts(); assert.ok(ds.every(t => { const x = t.trim().slice(-10); return x >= '2026-10-01' && x <= '2026-12-31'; }), ds.join('|'));
  assert.equal(await page.locator('.sf-chips .chip').count(), 2);
  // チップ × で期間だけ解除 → すべて解除
  await page.click('.sf-chips .chip:has-text("期間") .chip-x'); await page.waitForTimeout(150);
  assert.equal((await amounts()).length, n1);
  await page.click('.sf-chips button:has-text("すべて解除")'); await page.waitForTimeout(150);
  assert.equal((await amounts()).length, n0); assert.equal(await page.locator('.sf-chips').count(), 0);
  // 立替タブ: 人別一覧を未精算金額で並び替え
  await tab('立替');
  await page.click('th[data-key="total"] .sf-label'); await page.waitForTimeout(120); await page.click('th[data-key="total"] .sf-label'); await page.waitForTimeout(120);
  const pt = await page.locator('tr.person-row td:nth-child(3)').allInnerTexts().then(a => a.map(s => Number(s.replace(/[^\d]/g, ''))));
  assert.ok(pt.length >= 2 && pt.every((v, i) => i === 0 || pt[i - 1] >= v), '立替タブ 金額降順: ' + pt);
  await page.click('th[data-key="total"] .sf-label'); await page.waitForTimeout(120);
});
await step('立替: 精算書作成 → 承認 → 精算を記録(出金が1件生成・精算済)', async () => {
  await tab('立替');
  const row = page.locator('tr.person-row:has-text("立替者Z")');
  await row.locator('button:has-text("精算書を作る")').click();
  await page.waitForTimeout(150);
  await modalPrimary();
  const s = await state(() => Store.data.advances.settlements.find(s => s.person === '立替者Z'));
  assert.ok(s && s.entryIds.length === 1);
  const srow = page.locator('tr:has-text("No.' + s.no + '")');
  const boxes = srow.locator('input[type=checkbox]');
  const n = await boxes.count();
  for (let i = 0; i < n; i++) { await srow.locator('input[type=checkbox]').nth(i).check(); await page.waitForTimeout(80); }
  await page.locator('tr:has-text("No.' + s.no + '") button:has-text("精算を記録")').click();
  await page.waitForTimeout(150);
  const bankBefore = await state(() => Calc.bankBalances(Store.data).b1.balance);
  await modalPrimary();
  const r = await state((id) => { const s = Store.data.advances.settlements.find(x => x.id === id); return { settled: !!s.settledDate, payout: Store.data.entries.filter(e => e.type === 'settlement' && e.settlementId === id).length, bank: Calc.bankBalances(Store.data).b1.balance, unsettledZ: Calc.unsettledAdvances(Store.data).byPerson['立替者Z'] }; }, s.id);
  assert.ok(r.settled); assert.equal(r.payout, 1); assert.equal(r.bank, bankBefore - 2500); assert.equal(r.unsettledZ, undefined);
  await page.screenshot({ path: join(outDir, '04-advance.png'), fullPage: true });
});
await step('口座: 残高照合(写真つき)を保存 → 一致・履歴にサムネイル', async () => {
  await tab('口座');
  await page.click('button:has-text("銀行残高と照合する")');
  await page.waitForTimeout(150);
  const book = await state(() => { const o = Calc.bankBalances(Store.data)[Store.data.bankAccounts[0].id]; let bal = o.opening; for (const r of o.rows) if (r.date <= Calc.todayStr()) bal += r.inAmt - r.outAmt; return bal; });
  await page.fill('.side-layout input.amount', String(book));
  // 1x1 PNG を写真として添付
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('input[type=file]', { name: 'tsucho.png', mimeType: 'image/png', buffer: png });
  await page.waitForTimeout(300);
  await page.click('button:has-text("照合結果を保存")');
  await page.waitForTimeout(200);
  const rec = await state(() => Store.data.reconciliations.at(-1));
  assert.equal(rec.diff, 0);
  assert.ok(rec.photo && rec.photo.startsWith('data:image/jpeg'));
  assert.ok(await page.isVisible('img.thumb'));
  await page.screenshot({ path: join(outDir, '05-bank.png'), fullPage: true });
});
await step('決算: 整合チェックが一致', async () => {
  await tab('予算実績対比(決算)');
  const ig = await state(() => Calc.integrity(Store.data));
  assert.equal(ig.ok, true, JSON.stringify(ig));
  assert.ok(await page.isVisible('.badge.ok:has-text("一致")'));
  await page.screenshot({ path: join(outDir, '06-report.png'), fullPage: true });
});
await step('帳票: 決算報告書プレビュー → A4縦 PDF が1〜2ページ・B4 で拡大', async () => {
  await tab('帳票印刷');
  await page.selectOption('label.field:has-text("帳票") select', 'report');
  await page.waitForTimeout(150);
  assert.ok(await page.isVisible('#main .doc h1'));
  assert.equal(await state(() => document.getElementById('pagesize').textContent.includes('A4 portrait')), true);
  await page.screenshot({ path: join(outDir, '07-print-report.png'), fullPage: true });
  await page.emulateMedia({ media: 'print' });
  const a4 = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
  writeFileSync(join(outDir, 'report-A4.pdf'), a4);
  const pA4 = pdfPages(a4);
  assert.ok(pA4 >= 1 && pA4 <= 2, 'A4 pages=' + pA4);
  await page.emulateMedia({ media: 'screen' });
  await page.click('.form-grid .btn-group button:has-text("B4")');
  await page.waitForTimeout(100);
  assert.equal(await state(() => document.getElementById('pagesize').textContent.includes('B4 portrait')), true);
  const b4w = await page.evaluate(() => document.querySelector('#main .sheet').getBoundingClientRect().width);
  const a4w = 210 * 96 / 25.4;
  assert.ok(b4w > a4w + 100, 'B4 sheet width=' + b4w);
  await page.emulateMedia({ media: 'print' });
  const b4 = await page.pdf({ width: '257mm', height: '364mm', printBackground: true, preferCSSPageSize: true });
  writeFileSync(join(outDir, 'report-B4.pdf'), b4);
  await page.emulateMedia({ media: 'screen' });
  await page.click('.form-grid .btn-group button:has-text("A4")');
  // 予算書も
  await page.selectOption('label.field:has-text("帳票") select', 'budget');
  await page.waitForTimeout(150);
  await page.emulateMedia({ media: 'print' });
  const bud = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
  writeFileSync(join(outDir, 'budget-A4.pdf'), bud);
  await page.emulateMedia({ media: 'screen' });
  const pB = pdfPages(bud);
  assert.ok(pB >= 1 && pB <= 2, '予算書 A4 pages=' + pB);
  await page.screenshot({ path: join(outDir, '08-print-budget.png'), fullPage: true });
  // 立替金請求書・受領書: A4 縦 1 枚に収まる
  await page.selectOption('label.field:has-text("帳票") select', 'settlement');
  await page.waitForTimeout(150);
  assert.ok(await page.isVisible('#main .doc h1.req-title:has-text("立 替 金 請 求 書")'));
  assert.ok(await page.isVisible('#main .doc h1.req-title2:has-text("立 替 金 受 領 書")'));
  assert.ok(await page.locator('#main .doc .req-table tbody tr').count() >= 8, '明細行は最低 8 行');
  assert.ok(await page.isVisible('#main .doc .req-usebox-title:has-text("会計担当者使用欄")'));
  assert.ok(await page.isVisible('#main .doc .req-org:has-text("○○小学校PTA 殿")'));
  await page.emulateMedia({ media: 'print' });
  const sp = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
  writeFileSync(join(outDir, 'settlement-A4.pdf'), sp);
  await page.emulateMedia({ media: 'screen' });
  assert.equal(pdfPages(sp), 1, '請求書+受領書は A4 1 枚');
  for (const doc of ['bank', 'settlement', 'entries']) {
    await page.selectOption('label.field:has-text("帳票") select', doc);
    await page.waitForTimeout(120);
    assert.ok(await page.isVisible('#main .doc'), doc);
    await page.screenshot({ path: join(outDir, '09-print-' + doc + '.png'), fullPage: true });
  }
});
await step('帳簿ファイル(JSON)の書き出し → 読み込みで完全復元', async () => {
  const text = await state(() => Store.serialize());
  const before = await state(() => { const d = JSON.parse(JSON.stringify(Store.data)); delete d.meta; return JSON.stringify(d); });
  assert.ok(text.includes('data:image/jpeg'), '帳簿ファイルには写真が含まれる');
  writeFileSync(join(outDir, 'ledger.json'), text);
  await state(async (t) => { await Store.loadFromText(t); }, text);
  assert.equal(await state(() => { const d = JSON.parse(JSON.stringify(Store.data)); delete d.meta; return JSON.stringify(d); }), before);
});
await step('設定「データ」: 帳簿データ(JSON)を貼り付けて取り込む(置き換え) → 確認 → 復元', async () => {
  const text = await state(() => Store.serialize());
  const before = await state(() => { const d = JSON.parse(JSON.stringify(Store.data)); delete d.meta; return JSON.stringify(d); });
  const altered = JSON.stringify(Object.assign(JSON.parse(text), { org: Object.assign(JSON.parse(text).org, { name: '貼付テストPTA' }) }));
  await tab('設定');
  await page.click('summary:has-text("帳簿データ(JSON)を貼り付けて取り込む")');
  await page.click('#paste-import'); await page.waitForTimeout(150);
  assert.equal(await page.locator('.modal-back.show').count(), 0, '空欄では確認を出さずトースト');
  await page.fill('#paste-json', '{ これはJSONではない'); await page.click('#paste-import'); await page.waitForTimeout(150);
  assert.ok(await page.isVisible('.toast:has-text("JSON として読めませんでした")'));
  await page.fill('#paste-json', altered); await page.click('#paste-import'); await page.waitForTimeout(150);
  assert.ok(await page.isVisible('.modal-back.show:has-text("置き換え"), .modal-back.show:has-text("閉じて")'), '置き換えの確認ダイアログ');
  await page.click('.modal-back.show .modal-foot .btn.primary'); await page.waitForTimeout(400);
  assert.equal(await state(() => Store.data.org.name), '貼付テストPTA');
  assert.ok(await state(() => Store.data.entries.length > 0), '伝票も取り込まれる');
  // 元に戻す(同じ経路)
  await tab('設定'); await page.click('summary:has-text("帳簿データ(JSON)を貼り付けて取り込む")');
  assert.equal(await state(() => document.getElementById('paste-json').value), '', '取り込み成功後は欄を空にする');
  await page.fill('#paste-json', text); await page.click('#paste-import'); await page.waitForTimeout(150);
  await page.click('.modal-back.show .modal-foot .btn.primary'); await page.waitForTimeout(400);
  assert.equal(await state(() => { const d = JSON.parse(JSON.stringify(Store.data)); delete d.meta; return JSON.stringify(d); }), before);
});
await step('保存→再読込→復元: localStorage の下書きで完全復元', async () => {
  await page.waitForTimeout(600); // 自動保存待ち
  const before = await snapshot();
  await page.reload();
  await page.waitForTimeout(300);
  assert.ok(await page.isVisible('.modal-back.show'), '復元ダイアログ');
  await modalPrimary();
  await page.waitForTimeout(200);
  const after = await snapshot();
  assert.equal(after, before);
});
await step('パスワード: 設定 → 暗号化保存 → 再読込で誤パスワードは拒否・正しいパスワードで復元', async () => {
  await tab('設定');
  await page.click('button:has-text("パスワードを設定")');
  await page.waitForTimeout(150);
  await page.fill('.modal-back.show input', 'himitsu-1234'); await modalPrimary();
  await page.waitForTimeout(150);
  await page.fill('.modal-back.show input', 'himitsu-1234'); await modalPrimary();
  await page.waitForTimeout(800);
  const raw = await state(() => localStorage.getItem('pta-kaikei:v1'));
  const obj = JSON.parse(raw);
  assert.equal(obj.encrypted, true); assert.equal(obj.kdf.iter, 600000);
  assert.equal(raw.includes('○○小学校'), false);
  const ser = await state(() => Store.serialize({ allowMissingPhotos: true }));
  assert.equal(JSON.parse(ser).encrypted, true);
  writeFileSync(join(outDir, 'ledger-encrypted.json'), ser);
  const before = await snapshot();
  await page.reload(); await page.waitForTimeout(300);
  await page.fill('.modal-back.show input', 'wrong-pass'); await modalPrimary();
  await page.waitForTimeout(600);
  assert.ok(await page.isVisible('.modal-back.show'), '誤パスワード後も再入力を求める');
  assert.equal(await state(() => Store.data.entries.length), 0);
  await page.fill('.modal-back.show input', 'himitsu-1234'); await modalPrimary();
  await page.waitForTimeout(800);
  assert.equal(await snapshot(), before);
  assert.equal(await state(() => Store.hasPassword()), true);
});
await step('年度繰越: 新年度の帳簿が整合を保つ', async () => {
  const r = await state(() => { const nd = Calc.rollover(Store.data); return { ok: Calc.integrity(nd).ok, label: nd.org.fiscalYearLabel, carried: nd.entries.filter(e => e.carriedOver).length }; });
  assert.ok(r.ok); assert.equal(r.label, '2027年度'); assert.ok(r.carried >= 1);
});
await step('マスタ削除 → 不完全な伝票: 件数つき確認 → ヘッダのバッジ → 一覧モーダル → 伝票を開くと赤枠 → 直すと消える', async () => {
  await tab('科目マスター');
  const target = await state(() => { const d = Store.data; const a = d.accountsChart.find(x => x.side === 'expense' && x.name === '防犯費'); return { id: a.id, n: Calc.referenceCount(d, 'account', a.id) }; });
  assert.ok(target.n >= 1);
  const row = page.locator('tr:has(input[value="防犯費"])');
  await row.locator('button:has-text("削除")').click(); await page.waitForTimeout(150);
  const msg = await page.locator('.modal-back.show .modal-body').textContent();
  assert.ok(msg.includes('この科目を使っている伝票・予算行が ' + target.n + ' 件あります'), msg);
  assert.ok(await page.isVisible('.modal-back.show button:has-text("無効にする(推奨)")'), '無効化の選択肢');
  await page.click('.modal-back.show .modal-foot .btn.danger'); await page.waitForTimeout(300);
  const inc = await state(() => Calc.incompleteItems(Store.data));
  assert.ok(inc.length >= 1); assert.ok(inc.some(x => /旧名: 防犯費/.test(x.reason)));
  assert.ok(await page.isVisible('#incomplete-badge'));
  assert.match(await page.locator('#incomplete-badge').textContent(), /直す必要がある伝票 \d+ 件/);
  await tab('ホーム');
  assert.ok(await page.isVisible('.warn-list li:has-text("直す必要がある伝票")'));
  await page.click('#incomplete-badge'); await page.waitForTimeout(150);
  assert.ok(await page.isVisible('.modal-back.show tr.incomplete-row'));
  const voucherRow = page.locator('.modal-back.show tr.incomplete-row:has-text("伝票")').first();
  await voucherRow.click(); await page.waitForTimeout(250);
  assert.equal(await state(() => UI.App.current), 'entries');
  assert.ok(await page.isVisible('.note.error:has-text("この伝票は直す必要があります")'));
  assert.ok(await page.locator('select.line-account.invalid').count() >= 1, '削除された科目の選択肢が赤枠');
  // 直す: 別の科目を選んで保存
  const alt = await state(() => Store.data.accountsChart.find(x => x.side === 'expense' && x.name === '雑費').id);
  await page.locator('select.line-account.invalid').first().selectOption(alt); await page.waitForTimeout(100);
  await page.click('#main button.btn.primary:has-text("保存")'); await page.waitForTimeout(250);   // ヘッダの「帳簿を保存」と区別
  const after = await state(() => Calc.incompleteItems(Store.data));
  assert.equal(after.filter(x => x.kind === 'voucher').length, inc.filter(x => x.kind === 'voucher').length - 1, '修正した伝票は一覧から消える');
  // 予算行側も外す
  const bl = after.find(x => x.kind === 'budgetLine');
  if (bl) { await state(id => { const b = Store.data.budget.general; b.expense = b.expense.filter(l => l.id !== id); Store.commit(); }, bl.id); }
  const rest = await state(() => Calc.incompleteItems(Store.data));
  assert.equal(rest.length, 0, JSON.stringify(rest));
  assert.equal(await page.locator('#incomplete-badge').isVisible(), false);
});
await step('UI/UX ①: 口座の期首残高を入れると前年度繰越金の伝票が自動で作られ、変更に追随する', async () => {
  const before = await state(() => { Store.data.entries = Store.data.entries.filter(e => !(e.type === 'income' && e.payment === 'none')); Store.commit(); return Store.data.entries.length; });
  await tab('口座');
  assert.ok(await page.isVisible('.note.plain:has-text("前年度繰越金の伝票がまだありません")'));
  const row = page.locator('table.tbl tbody tr').first();
  await row.locator('input.amount').fill('1,000,000'); await row.locator('input.amount').press('Tab'); await page.waitForTimeout(300);
  const r1 = await state(() => { const e = Store.data.entries.filter(x => x.auto === 'carryover'); return { n: e.length, total: e.map(x => Calc.voucherTotal(x)), ok: Calc.integrity(Store.data).ok, len: Store.data.entries.length }; });
  assert.ok(r1.n >= 1, '自動作成'); assert.equal(r1.ok, true, '整合一致'); assert.equal(r1.len, before + r1.n);
  assert.ok(await page.isVisible('.note.plain:has-text("期首残高と連動")'));
  await row.locator('input.amount').fill('900,000'); await row.locator('input.amount').press('Tab'); await page.waitForTimeout(300);
  const r2 = await state(() => ({ ok: Calc.integrity(Store.data).ok, n: Store.data.entries.filter(x => x.auto === 'carryover').length }));
  assert.equal(r2.ok, true); assert.equal(r2.n, r1.n, '2 回目は増えない');
  await tab('日々の記録');
  await page.click('tr.voucher-row:has-text("期首残高と連動") button:has-text("編集")'); await page.waitForTimeout(150);
  assert.ok(await page.isVisible('.seg-pay button[data-value="none"]'), '繰越金のときだけ「口座を動かさない」が現れる');
  assert.ok(await page.isVisible('.badge:has-text("期首残高と連動")'));
  await page.click('button:has-text("編集をやめる")');
});
await step('H1: 自動作成済みの会計区分に前年度繰越金を手入力しようとすると登録を止めて案内', async () => {
  await tab('日々の記録');
  const n0 = await state(() => Store.data.entries.length);
  await page.click('.seg-type button[data-value="income"]'); await page.waitForTimeout(100);
  const carryId = await state(() => Calc.carryoverAccountOf(Store.data, 'general').id);
  await page.locator('.line-account').first().selectOption(carryId); await page.waitForTimeout(150);
  await page.fill('.line-amount', '1000');
  await page.click('button:has-text("登録する")'); await page.waitForTimeout(200);
  assert.equal(await state(() => Store.data.entries.length), n0, '登録されない');
  assert.ok((await page.locator('.toast').allTextContents()).some(t => /期首残高から自動作成済み/.test(t)));
  await page.evaluate(() => UI.App.show('entries')); await page.waitForTimeout(150);   // フォームを初期化(下書きは暗号化済みなので reload しない)
});
await step('UI/UX ②: 下書き表記と未保存バッジ(保存後に消える)', async () => {
  await state(() => { Store.data.org.name = Store.data.org.name + ''; Store.commit(); });
  await page.waitForTimeout(600);
  assert.match(await page.locator('#savestate').textContent(), /下書き \d\d:\d\d\(このブラウザ内のみ\)/);
  assert.ok(await page.locator('#btn-save.unsaved').isVisible(), '未保存バッジ');
  assert.match(await page.locator('#btn-save').textContent(), /● 帳簿を保存/);
  await state(() => { window.showSaveFilePicker = undefined; });   // ヘッドレスでは保存ダイアログを出せない(= キャンセル扱いになる)ので、ダウンロード保存の経路で確かめる
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click('#btn-save')]);
  await page.waitForTimeout(400);
  if (await page.isVisible('.modal-back.show')) { await page.click('.modal-back.show .modal-foot .btn.danger'); await page.waitForTimeout(500); }  // 写真欠落の確認が出た場合は「写真なしで保存」
  assert.equal(await page.locator('#btn-save.unsaved').count(), 0, '保存後はバッジが消える');
  assert.equal(await state(() => Store.S.fileDirty), false);
});
await step('UI/UX ③: 種別・支払手段のセグメント(振替では支払手段を隠す)', async () => {
  await tab('日々の記録');
  assert.equal(await page.locator('.seg-type button').count(), 3);
  assert.equal(await page.locator('.seg-pay button').count(), 2, '支出: 通帳・現金から / 会員の立替');
  assert.equal(await page.locator('.seg-pay button[data-value="none"]').count(), 0, '「口座を動かさない」は通常出ない');
  await page.click('.seg-type button[data-value="income"]'); await page.waitForTimeout(100);
  assert.equal(await page.locator('.seg-pay button').count(), 1, '収入: 入金のみ');
  await page.click('.seg-type button[data-value="transfer"]'); await page.waitForTimeout(100);
  assert.equal(await page.locator('.seg-pay').count(), 0, '振替では支払手段を隠す');
  assert.ok(await page.isVisible('label.field:has-text("出金する口座")'));
  await page.click('.seg-type button[data-value="expense"]'); await page.waitForTimeout(100);
  await page.click('.seg-pay button[data-value="advance"]'); await page.waitForTimeout(100);
  assert.ok(await page.isVisible('label.field:has-text("立替者")'));
});
await step('UI/UX ④: 口座一覧の各行に「照合」ボタン、未照合は警告一覧へ', async () => {
  await tab('口座');
  assert.ok(await page.locator('table.tbl tbody tr .recon-btn').count() >= 1);
  const staleBefore = await state(() => Calc.warnings(Store.data).filter(w => w.kind === 'recon').length);
  await tab('ホーム');
  if (staleBefore) { assert.ok(await page.isVisible('.warn-list li:has-text("照合")')); await page.click('.warn-list li:has-text("照合") button:has-text("照合する")'); await page.waitForTimeout(200); assert.equal(await state(() => UI.App.current), 'bank'); assert.ok(await page.isVisible('h3:has-text("残高照合")'), '警告から照合パネルが開く'); }
  await tab('口座');
  await page.locator('table.tbl tbody tr .recon-btn').first().click(); await page.waitForTimeout(150);
  assert.ok(await page.isVisible('h3:has-text("残高照合")'));
});
await step('UI/UX ⑤: 「精算を記録」が灰色のときは理由をインライン表示、未承認は琥珀色', async () => {
  await tab('立替');
  const pending = page.locator('tr:has(.inline-reason)').first();
  assert.ok(await pending.count() >= 1, '承認待ちの精算書がある');
  assert.match(await pending.locator('.inline-reason').textContent(), /「.+」の承認が未チェックです/);
  assert.ok(await pending.locator('.approval.pending').count() >= 1);
});
await step('UI/UX ⑥⑦⑧⑩: はじめてガイド / 全消去は「消去」入力+元に戻す / 調整列の名前 / 印刷の初回案内', async () => {
  await tab('科目マスター');
  assert.ok(await page.isVisible('th:has-text("差額を自動調整")'));
  await tab('帳票印刷');
  await state(() => localStorage.removeItem('pta-kaikei:hint:print'));
  await page.evaluate(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
  await page.click('button:has-text("印刷 / PDF保存")'); await page.waitForTimeout(150);
  assert.ok(await page.isVisible('.modal-back.show:has-text("PDF に保存")'));
  await page.check('.modal-back.show input[type=checkbox]');
  await page.click('.modal-back.show .modal-foot .btn.primary'); await page.waitForTimeout(300);
  assert.equal(await state(() => window.__printed), 1);
  await page.click('button:has-text("印刷 / PDF保存")'); await page.waitForTimeout(300);
  assert.equal(await page.locator('.modal-back.show').count(), 0, '次回から表示しない');
  assert.equal(await state(() => window.__printed), 2);
  // シート内ダイアログ(PTA_DIALOG)では印刷ボタンが「新しいタブで帳票を開く」になり、Blob URL を window.open する
  await state(() => { window.PTA_DIALOG = true; window.__opened = []; window.__blobs = []; window.open = (u) => { window.__opened.push(u); return {}; }; const orig = URL.createObjectURL.bind(URL); URL.createObjectURL = (bl) => { window.__blobs.push(bl); return orig(bl); }; });
  await tab('ホーム'); await tab('帳票印刷');
  assert.equal(await page.locator('button:has-text("印刷 / PDF保存")').count(), 0, 'ダイアログ内では直接印刷ボタンを出さない');
  await page.click('button:has-text("新しいタブで帳票を開く")'); await page.waitForTimeout(300);
  const opened = await state(() => window.__opened);
  assert.equal(opened.length, 1); assert.ok(/^blob:/.test(opened[0]), 'Blob URL: ' + opened[0]);
  assert.equal(await state(() => window.__printed), 2, 'window.print は呼ばない');
  const standalone = await state(() => window.__blobs[0].text());   // fetch(blob:) は CSP connect-src 'none' で塞がれるので Blob から直接読む
  assert.ok(/<!DOCTYPE html>/.test(standalone) && /決算報告書/.test(standalone) && /class="print-root"/.test(standalone) && /@page \{ size: A4 portrait/.test(standalone), '帳票だけの HTML(@page 付き)');
  assert.ok(!/id="app"/.test(standalone), 'アプリ本体は含めない');
  await state(() => { window.PTA_DIALOG = false; });
  await tab('ホーム'); await tab('帳票印刷');
  assert.equal(await page.locator('button:has-text("印刷 / PDF保存")').count(), 1);
  // 全消去
  await tab('設定');
  assert.ok(await page.isVisible('.danger-zone button:has-text("全消去")'));
  await page.click('.danger-zone button:has-text("全消去")'); await page.waitForTimeout(150);
  await page.click('.modal-back.show .modal-foot .btn.danger'); await page.waitForTimeout(150);
  assert.ok(await page.isVisible('.modal-back.show'), '「消去」未入力では消えない');
  const orgBefore = await state(() => Store.data.org.name);
  await page.fill('.modal-back.show input[type=text]', '消去');
  await page.click('.modal-back.show .modal-foot .btn.danger'); await page.waitForTimeout(400);
  assert.equal(await state(() => Store.data.entries.length), 0);
  assert.ok(await page.isVisible('.guide'), '空の帳簿でははじめてガイドが出る');
  await page.click('.banner button:has-text("元に戻す")'); await page.waitForTimeout(300);
  assert.equal(await state(() => Store.data.org.name), orgBefore);
  assert.ok(await state(() => Store.data.entries.length > 0));
  assert.equal(await page.locator('.guide').count(), 0, '設定が揃っているとガイドは消える');
});
await step('レビュー回帰 H3: 全角・カンマ・円の金額を受理し、読めない金額は拒否', async () => {
  await tab('日々の記録');
  const n0 = await state(() => Store.data.entries.length);
  await page.click('.seg-type button[data-value="expense"]').catch(() => {}); await page.waitForTimeout(80);
  await page.locator('.line-account').first().selectOption({ index: 1 }); await page.waitForTimeout(80);
  await page.fill('.line-amount', '１，２３４円'); await page.fill('label.field:has-text("摘要") input', 'H3 全角');
  await page.click('button:has-text("登録する")'); await page.waitForTimeout(150);
  const last = await state(() => { const e = Store.data.entries.find(x => x.desc === 'H3 全角'); return e && { amount: Calc.voucherTotal(e) }; });
  assert.equal(last && last.amount, 1234);
  await page.click('.seg-type button[data-value="expense"]').catch(() => {}); await page.waitForTimeout(80);
  await page.locator('.line-account').first().selectOption({ index: 1 }); await page.waitForTimeout(80);
  await page.fill('.line-amount', '1e3'); await page.fill('label.field:has-text("摘要") input', 'H3 不正');
  await page.click('button:has-text("登録する")'); await page.waitForTimeout(150);
  assert.equal(await state(() => Store.data.entries.length), n0 + 1);
  assert.ok((await page.locator('.toast').allTextContents()).some(t => /読めません/.test(t)));
});
await step('レビュー回帰 H2/M5: まとめ精算書に含めた立替は別の精算書に入れられず、記録側でも金額を変えられない(1伝票=1精算書 はロックせず精算ブロックで扱う)', async () => {
  const r = await state(() => {
    const d = Store.data;
    // まとめ精算書(2 伝票)を作る
    const base = d.entries.find(x => x.type === 'expense' && x.payment === 'advance');
    const mk = (id) => { const x = JSON.parse(JSON.stringify(base)); x.id = id; x.no = 'V-9' + id.slice(-2); x.desc = 'まとめ精算テスト ' + id; x.advance = { person: '立替者M', personId: null, status: 'unsettled', settledDate: null, settledBankAccountId: null, settlementId: 'multi' }; return x; };
    d.entries.push(mk('m01'), mk('m02'));
    d.advances.settlements.push({ id: 'multi', no: '9999-000', person: '立替者M', entryIds: ['m01', 'm02'], approvals: [], settledDate: null, createdAt: '2026-12-01', requestDate: '2026-12-01', affiliation: '', payoutEntryId: null, formIssued: false });
    const other = { id: 'dup', no: '9999-001', person: '立替者M', entryIds: ['m01'], approvals: [], settledDate: null };
    d.advances.settlements.push(other);
    let threw = null; try { Calc.recordSettlement(d, 'dup', d.bankAccounts[0].id, '2026-12-20'); } catch (err) { threw = err.message; }
    d.advances.settlements = d.advances.settlements.filter(x => x.id !== 'dup');
    const single = d.entries.find(x => x.desc === 'E2E 伝票内精算');
    return { threw, id: 'm01', mode: Calc.voucherSettlementMode(d, d.entries.find(x => x.id === 'm01')), singleId: single.id, singleMode: Calc.voucherSettlementMode(d, single) };
  });
  assert.match(r.threw, /精算書 No\./);
  assert.equal(r.mode, 'multi'); assert.equal(r.singleMode, 'single');
  await page.evaluate(id => UI.App.show('entries', { edit: id }), r.id); await page.waitForTimeout(150);
  assert.equal(await page.locator('.line-amount').first().evaluate(i => i.readOnly), true);
  assert.equal(await page.locator('.line-account').first().evaluate(i => i.disabled), true);
  assert.ok(await page.isVisible('.note.warn:has-text("まとめ精算書 No.")'));
  assert.equal(await page.locator('.seg-settle').count(), 0, 'まとめ精算では精算セグメントを出さない');
  assert.ok(await page.isVisible('button:has-text("立替タブで扱う")'));
  assert.equal(await page.locator('#main button.btn.danger:has-text("削除")').evaluate(b => b.disabled), true);
  // 1伝票=1精算書 の伝票はロックされず、精算ブロックが使える
  await page.evaluate(id => UI.App.show('entries', { edit: id }), r.singleId); await page.waitForTimeout(150);
  assert.equal(await page.locator('.line-amount').first().evaluate(i => i.readOnly), false);
  assert.equal(await page.locator('.seg-settle').count(), 1);
  await page.evaluate(() => { const d = Store.data; d.entries = d.entries.filter(x => x.id !== 'm01' && x.id !== 'm02'); d.advances.settlements = d.advances.settlements.filter(x => x.id !== 'multi'); Store.commit(); UI.App.show('entries'); }); await page.waitForTimeout(100);
});
await step('レビュー回帰 H4: 写真は localStorage の下書きに含めない', async () => {
  await state(async () => {
    await Store.setPassword('');   // 下書きを平文にして中身を確かめる
    const c = document.createElement('canvas'); c.width = 8; c.height = 8; c.getContext('2d').fillRect(0, 0, 8, 8);
    Store.data.reconciliations.push({ id: 'h4', bankAccountId: Store.data.bankAccounts[0].id, date: '2026-12-01', bankBalance: 0, bookBalance: 0, diff: 0, photo: c.toDataURL('image/jpeg', 0.8), memo: 'H4' });
    Store.commit(); await Store.autosave();
  });
  const raw = await state(() => localStorage.getItem('pta-kaikei:v1'));
  assert.equal(raw.includes('data:image'), false);
  assert.ok(raw.includes('"photoOmitted":true'));
  assert.ok(await state(() => Store.data.reconciliations.some(r => r.photo && r.photo.startsWith('data:image/jpeg'))), 'メモリ上には写真がある');
  assert.ok((await state(() => Store.serialize({ allowMissingPhotos: true }))).includes('data:image/jpeg'), '帳簿ファイルには写真が入る');
  // 復元で写真が欠けたままの保存は止まる → 元ファイルから写真を戻せる
  const guard = await state(async () => { try { await Store.serialize(); return 'saved'; } catch (e) { return e.code; } });
  assert.equal(guard, 'MISSING_PHOTOS');
  const r0 = await state(() => { const o = Store.omittedPhotos()[0]; return { id: o.id }; });
  const n = await state(id => Store.restorePhotosFrom({ reconciliations: [{ id, photo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==' }] }), r0.id);
  assert.equal(n, 1);
  assert.ok(await state(() => Store.omittedPhotos().length < Store.data.reconciliations.length));
});
await step('レビュー回帰 M10: 帳簿ファイルの写真欄に外部 URL が入っていても通信せず捨てる', async () => {
  const before = requests.length;
  await state(async () => {
    const d = JSON.parse(JSON.stringify(Store.data));
    d.reconciliations[0].photo = 'https://example.invalid/track.png';
    d.org.name = '<img src=https://example.invalid/x.png onerror="window.__xss=1">';
    await Store.loadFromObject(d);
  });
  for (const t of ['bank', 'print', 'home']) { await page.evaluate(t => UI.App.show(t), t); await page.waitForTimeout(150); }
  assert.equal(await state(() => Store.data.reconciliations[0].photo), null);
  assert.equal(await state(() => Store.data.reconciliations[0].photoRejected), true);
  assert.equal(await state(() => window.__xss || 0), 0);
  assert.deepEqual(requests.slice(before).filter(u => !/^(file|data|blob):/.test(u)), []);
  await state(() => { Store.data.org.name = '○○小学校PTA'; Store.commit(); });
});
await step('レビュー回帰 H1: パスワード付き下書きは、未入力・取消・再読込でも上書きされない', async () => {
  await state(async () => { await Store.setPassword('keep-me-1'); });
  await page.waitForTimeout(300);
  const raw1 = await state(() => localStorage.getItem('pta-kaikei:v1'));
  assert.equal(JSON.parse(raw1).encrypted, true);
  await page.reload(); await page.waitForTimeout(300);                       // プロンプトを開いたまま再読込
  await page.reload(); await page.waitForTimeout(300);
  assert.equal(JSON.parse(await state(() => localStorage.getItem('pta-kaikei:v1'))).encrypted, true);
  await page.click('.modal-back.show .modal-foot .btn:not(.primary)'); await page.waitForTimeout(200);  // やめる
  assert.ok(await page.isVisible('.modal-back.show'), '空の帳簿で始める/このまま の確認');
  await page.click('.modal-back.show .modal-foot .btn:not(.primary)'); await page.waitForTimeout(200);  // このまま
  await state(() => { Store.data.org.name = 'should-not-persist'; Store.commit(); });
  await page.waitForTimeout(700);
  assert.equal(JSON.parse(await state(() => localStorage.getItem('pta-kaikei:v1'))).encrypted, true, 'ready=false の間は書かない');
  assert.ok(await page.isVisible('.banner'), '自動保存停止のバナー');
  await page.reload(); await page.waitForTimeout(300);
  await page.click('.modal-back.show .modal-foot .btn:not(.primary)'); await page.waitForTimeout(200);
  await modalPrimary(); await page.waitForTimeout(500);                       // 空の帳簿で始める → 退避してから上書き
  const keys = await state(() => Object.keys(localStorage).filter(k => k.startsWith('pta-kaikei:v1:backup-')).sort());
  assert.ok(keys.length >= 1, '退避キー');
  // ふつうの「復元する」を 4 回繰り返しても退避は増えず、暗号化された退避は消えない
  const encCount = () => state(() => Object.keys(localStorage).filter(k => k.startsWith('pta-kaikei:v1:backup-')).filter(k => JSON.parse(localStorage.getItem(k)).encrypted === true).length);
  const enc0 = await encCount(); assert.ok(enc0 >= 1);
  for (let i = 0; i < 4; i++) { await page.reload(); await page.waitForTimeout(300); await modalPrimary(); await page.waitForTimeout(300); }
  assert.equal(await encCount(), enc0, '暗号化退避が残る');
  assert.equal((await state(() => Object.keys(localStorage).filter(k => k.startsWith('pta-kaikei:v1:backup-')).length)), keys.length, '復元では退避が増えない');
  assert.equal(JSON.parse(await state(k => localStorage.getItem(k), keys[keys.length - 1])).encrypted, true);
  // 正しいパスワードで戻せる
  const probe = await state(async ks => { const out = []; for (const k of ks) { const o = JSON.parse(localStorage.getItem(k)); let r = 'plain'; if (o.encrypted) { try { await PtaCrypto.decrypt(o, 'keep-me-1'); r = 'keep-me-1'; } catch (e) { try { await PtaCrypto.decrypt(o, 'himitsu-1234'); r = 'himitsu-1234'; } catch (e2) { r = 'none'; } } } out.push([k, r]); } return out; }, keys);
  console.log('       backups: ' + JSON.stringify(probe));
  await state(async k => { await Store.loadFromObject(JSON.parse(localStorage.getItem(k)), 'keep-me-1'); }, keys[keys.length - 1]);
  assert.equal(await state(() => Store.data.org.name), '○○小学校PTA');
});
await step('レビュー回帰 M3: 別タブの保存を検知してバナーを出し、自動保存を止める', async () => {
  await state(async () => { await Store.setPassword(''); });
  await page.waitForTimeout(300);
  const t2 = await ctx.newPage(); await t2.goto(url); await t2.waitForTimeout(400);
  await t2.click('.modal-back.show .modal-foot .btn.primary'); await t2.waitForTimeout(300);
  await t2.evaluate(() => { Store.data.org.name = 'TAB2'; Store.commit(); }); await t2.waitForTimeout(700);
  await page.waitForTimeout(300);
  assert.ok(await page.isVisible('.banner:has-text("別のタブ")'));
  await state(() => { Store.data.org.name = 'TAB1'; Store.commit(); }); await page.waitForTimeout(700);
  assert.equal(JSON.parse(await state(() => localStorage.getItem('pta-kaikei:v1'))).org.name, 'TAB2', 'TAB1 は上書きしない');
  await page.click('.banner button:has-text("最新を読み込む")'); await page.waitForTimeout(300);
  assert.equal(await state(() => Store.data.org.name), 'TAB2');
  await t2.close();
  await state(() => { Store.data.org.name = '○○小学校PTA'; Store.commit(); }); await page.waitForTimeout(600);
});

// ---------- クラウド版(google.script.run をモック注入) ----------
const gasMockScript = (opts) => `
  (function(){
    const st = window.__gasStore = { json: ${opts.json ? JSON.stringify(opts.json) : 'null'}, version: ${opts.version || 0}, updatedBy: ${JSON.stringify(opts.updatedBy || '')}, updatedAt: '', calls: [], snapshots: [], noAccess: ${opts.noAccess ? 'true' : 'false'}, failNext: 0 };
    const impl = {
      whoAmI: () => st.noAccess ? { ok: false, noAccess: true, error: 'このPTAの帳簿へのアクセス権がありません(テスト)' } : { ok: true, email: 'kaikei-a@example.invalid', ssUrl: 'https://docs.invalid/ss', ssName: 'テストPTA 会計帳簿' },
      loadLedger: () => st.json ? { ok: true, exists: true, json: st.json, version: st.version, updatedBy: st.updatedBy, updatedAt: st.updatedAt, dataSheetUrl: 'https://docs.invalid/ss#gid=9', snapshots: st.snapshots.slice().reverse() } : { ok: true, exists: false, json: null, version: 0, dataSheetUrl: null, snapshots: [] },
      saveLedger: (json, expected) => { if (st.failNext > 0) { st.failNext--; throw new Error('NetworkError (test)'); } if (expected !== null && expected !== st.version) return { ok: false, conflict: true, current: { version: st.version, updatedBy: st.updatedBy, updatedAt: st.updatedAt } }; st.json = json; st.version++; st.updatedBy = 'kaikei-a@example.invalid'; st.updatedAt = new Date().toISOString(); return { ok: true, version: st.version, updatedBy: st.updatedBy, updatedAt: st.updatedAt, bytes: json.length, chunks: Math.ceil(json.length / 40000) }; },
      createSnapshot: (label, auto) => { const name = '_snap_20261208_12000' + st.snapshots.length; st.snapshots.push({ name, label, auto: !!auto, createdAt: new Date().toISOString(), createdBy: 'kaikei-a@example.invalid', version: st.version, bytes: (st.json || '').length, json: st.json }); return { ok: true, name, label, snapshots: st.snapshots.slice().reverse() }; },
      listSnapshots: () => ({ ok: true, snapshots: st.snapshots.slice().reverse() }),
      restoreSnapshot: (name) => { const sn = st.snapshots.find(x => x.name === name); if (!sn) return { ok: false, error: 'スナップショットが見つかりません' }; st.snapshots.push({ name: '_snap_pre' + st.snapshots.length, label: '復元前', auto: true, createdAt: new Date().toISOString(), version: st.version, bytes: (st.json || '').length, json: st.json }); const obj = JSON.parse(sn.json); st.version++; obj.meta.version = st.version; st.json = JSON.stringify(obj); return { ok: true, version: st.version, json: st.json, snapshots: st.snapshots.slice().reverse() }; }
    };
    const mkRunner = () => { let ok = () => {}, ng = () => {}; const r = { withSuccessHandler(f) { ok = f; return r; }, withFailureHandler(f) { ng = f; return r; } }; for (const k of Object.keys(impl)) r[k] = (...a) => { st.calls.push(k); setTimeout(() => { try { ok(impl[k](...a)); } catch (e) { ng(e); } }, 30); }; return r; };
    window.google = { script: { run: mkRunner() } };
  })();`;
await step('クラウド版: 起動(新しい帳簿)→ サンプル投入 → 2 秒後に自動保存 → version 1・保存済み表示・端末に下書きを残さない', async () => {
  const gctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'ja-JP', acceptDownloads: true });
  const gp = await gctx.newPage();
  gp.on('pageerror', e => consoleErrors.push('gas pageerror: ' + e.message));
  await gp.addInitScript(gasMockScript({}));
  await gp.goto(url); await gp.waitForTimeout(500);
  assert.equal(await gp.evaluate(() => Store.isGas()), true);
  assert.equal(await gp.locator('#btn-open').isVisible(), false);
  assert.ok(await gp.isVisible('#btn-download')); assert.ok(await gp.isVisible('#btn-snapshot'));
  assert.match(await gp.locator('#savestate').textContent(), /新しい帳簿/);
  await gp.click('#tabs .tab:has-text("設定")'); await gp.waitForTimeout(100);
  assert.ok(await gp.isVisible('text=kaikei-a@example.invalid'), 'ログイン中メール');
  assert.equal(await gp.locator('h2:has-text("帳簿パスワード")').count(), 0, 'パスワード欄は非表示');
  await gp.click('button:has-text("サンプルデータを入れる")'); await gp.waitForTimeout(200);
  if (await gp.isVisible('.modal-back.show')) { await gp.click('.modal-back.show .modal-foot .btn.primary, .modal-back.show .modal-foot .btn.danger'); }
  await gp.waitForTimeout(2800);
  const st = await gp.evaluate(() => ({ version: window.__gasStore.version, saved: !!window.__gasStore.json, calls: window.__gasStore.calls.slice(), ls: localStorage.getItem('pta-kaikei:v1'), v: Store.S.gas.version, dirty: Store.S.gas.dirty }));
  assert.equal(st.version, 1, 'saveLedger が 1 回'); assert.ok(st.saved); assert.equal(st.v, 1); assert.equal(st.dirty, false);
  assert.equal(st.ls, null, 'localStorage に下書きを残さない');
  assert.match(await gp.locator('#savestate').textContent(), /保存済み/);
  assert.equal(JSON.parse(await gp.evaluate(() => window.__gasStore.json)).org.name, '○○小学校PTA');
  // 控えをダウンロード
  const [dl] = await Promise.all([gp.waitForEvent('download', { timeout: 5000 }), gp.click('#btn-download')]);
  assert.match(dl.suggestedFilename(), /帳簿\.json$/);
  // スナップショット(手動)
  await gp.click('#btn-snapshot'); await gp.waitForTimeout(150);
  await gp.fill('.modal-back.show input', '決算確定'); await gp.click('.modal-back.show .modal-foot .btn.primary'); await gp.waitForTimeout(400);
  assert.deepEqual(await gp.evaluate(() => window.__gasStore.snapshots.map(x => [x.label, x.auto])), [['決算確定', false]]);
  // 照合の保存でもスナップショット
  await gp.click('#tabs .tab:has-text("口座")'); await gp.waitForTimeout(100);
  await gp.click('button:has-text("銀行残高と照合する")'); await gp.waitForTimeout(150);
  const book = await gp.evaluate(() => Calc.bankBalances(Store.data)[Store.data.bankAccounts[0].id].balance);
  await gp.fill('.side-layout input.amount', String(book)); await gp.click('button:has-text("照合結果を保存")'); await gp.waitForTimeout(2800);
  assert.equal(await gp.evaluate(() => window.__gasStore.snapshots.length), 2, '照合保存でスナップショット');
  assert.equal(await gp.evaluate(() => window.__gasStore.snapshots[1].auto), true, '照合分は自動');
  // 設定: スナップショット一覧 → この時点に戻す(決算確定の時点 = 団体名が元のまま)
  await gp.evaluate(() => { Store.data.org.name = '戻す前の名前'; Store.commit(); }); await gp.waitForTimeout(2600);
  await gp.click('#tabs .tab:has-text("設定")'); await gp.waitForTimeout(150);
  assert.equal(await gp.locator('h3:has-text("スナップショット(")').count(), 1);
  assert.ok(await gp.isVisible('td:has-text("決算確定")'));
  await gp.locator('tr:has-text("決算確定") button:has-text("この時点に戻す")').click(); await gp.waitForTimeout(150);
  await gp.click('.modal-back.show .modal-foot .btn.danger'); await gp.waitForTimeout(500);
  assert.equal(await gp.evaluate(() => Store.data.org.name), '○○小学校PTA', '復元された');
  assert.ok(await gp.evaluate(() => window.__gasStore.snapshots.some(x => x.label === '復元前')), '復元前が自動退避');
  assert.equal(await gp.evaluate(() => Store.S.gas.version === window.__gasStore.version), true);
  // 競合: 別の担当者が先に保存した状態にして、こちらが保存
  await gp.evaluate(() => { window.__gasStore.version = 9; window.__gasStore.updatedBy = 'kaikei-b@example.invalid'; window.__gasStore.updatedAt = new Date().toISOString(); });
  await gp.evaluate(() => { Store.data.org.name = 'TAB-A の変更'; Store.commit(); }); await gp.waitForTimeout(2600);
  assert.ok(await gp.isVisible('.banner:has-text("kaikei-b@example.invalid")'), '競合バナー');
  assert.match(await gp.locator('#savestate').textContent(), /競合/);
  assert.equal(await gp.evaluate(() => Store.S.gas.conflict !== null), true);
  await gp.evaluate(() => { Store.data.org.name = 'さらに変更'; Store.commit(); }); await gp.waitForTimeout(2600);
  assert.equal(await gp.evaluate(() => window.__gasStore.version), 9, '競合中は保存しない');
  await gp.click('.banner button:has-text("最新を読み込む")'); await gp.waitForTimeout(500);
  assert.equal(await gp.evaluate(() => Store.S.gas.version), 9); assert.equal(await gp.evaluate(() => Store.data.org.name), '○○小学校PTA');
  assert.equal(await gp.locator('.banner').count(), 0);
  // 通信失敗 → 再試行で回復
  await gp.evaluate(() => { window.__gasStore.failNext = 1; Store.data.org.name = '再試行テスト'; Store.commit(); }); await gp.waitForTimeout(2600);
  assert.ok(await gp.isVisible('.banner:has-text("保存できませんでした")'));
  await gp.waitForTimeout(3500);
  assert.equal(await gp.locator('.banner').count(), 0, '再試行で回復しバナーが消える');
  assert.equal(JSON.parse(await gp.evaluate(() => window.__gasStore.json)).org.name, '再試行テスト');
  await gp.screenshot({ path: join(outDir, '10-gas-settings.png'), fullPage: false });
  await gctx.close();
});
await step('クラウド版: 共有されていない人はアクセス権なし画面(タブ・データを出さない)', async () => {
  const gctx = await browser.newContext({ locale: 'ja-JP' });
  const gp = await gctx.newPage();
  await gp.addInitScript(gasMockScript({ noAccess: true }));
  await gp.goto(url); await gp.waitForTimeout(500);
  assert.ok(await gp.isVisible('h2:has-text("アクセス権がありません")'));
  assert.equal(await gp.locator('#tabs .tab').count(), 0);
  assert.equal(await gp.evaluate(() => Store.S.ready), false);
  await gp.screenshot({ path: join(outDir, '11-gas-denied.png') });
  await gctx.close();
});
await step('クラウド版: 既存の帳簿(version 3)を読み込み、続きから保存すると version 4', async () => {
  const sampleJson = await state(() => JSON.stringify(Object.assign(Sample.build(), { meta: { createdAt: '', updatedAt: '', version: 3, updatedBy: 'prev@example.invalid' } })));
  const gctx = await browser.newContext({ locale: 'ja-JP' });
  const gp = await gctx.newPage();
  await gp.addInitScript(gasMockScript({ json: sampleJson, version: 3, updatedBy: 'prev@example.invalid' }));
  await gp.goto(url); await gp.waitForTimeout(500);
  assert.equal(await gp.evaluate(() => Store.S.gas.version), 3);
  assert.equal(await gp.evaluate(() => Store.data.org.name), '○○小学校PTA');
  await gp.evaluate(() => { Store.data.org.name = '続き'; Store.commit(); }); await gp.waitForTimeout(2600);
  assert.equal(await gp.evaluate(() => window.__gasStore.version), 4);
  await gctx.close();
});
await step('スマホ(iPhone 13 相当 390×844): 主要 5 画面が横にはみ出さない・スクリーンショット', async () => {
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ja-JP' });
  const mp = await mctx.newPage();
  mp.on('pageerror', e => consoleErrors.push('mobile pageerror: ' + e.message));
  await mp.goto(url); await mp.waitForTimeout(400);
  await mp.evaluate(() => { Store.replaceData(Sample.build()); });
  const shots = [['home', 'ホーム'], ['entries', '日々の記録'], ['budget', '予算'], ['bank', '口座'], ['report', '予算実績対比(決算)']];
  for (const [id, title] of shots) {
    await mp.evaluate(id => UI.App.show(id), id); await mp.waitForTimeout(200);
    const w = await mp.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(w <= 392, title + ' が横にはみ出す: ' + w);
    await mp.screenshot({ path: join(outDir, 'm-' + id + '.png'), fullPage: true });
  }
  // ボタン・入力の高さ(44px)
  await mp.evaluate(() => UI.App.show('entries')); await mp.waitForTimeout(150);
  const h = await mp.evaluate(() => ({ btn: document.querySelector('button.btn.primary').getBoundingClientRect().height, inp: document.querySelector('.form-grid select').getBoundingClientRect().height }));
  assert.ok(h.btn >= 44 && h.inp >= 44, JSON.stringify(h));
  await mctx.close();
});
await step('外部通信ゼロ・画面文言に借方/貸方なし・JSエラーなし', async () => {
  const ext = requests.filter(u => !u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('blob:'));
  assert.deepEqual(ext, []);
  const body = await page.evaluate(() => document.body.innerText);
  assert.equal(/借方|貸方/.test(body), false);
  assert.deepEqual(consoleErrors, [], consoleErrors.join('\n'));
});

await browser.close();
console.log(`\n${passed} passed, ${failed} failed  (screenshots/PDF: tests/out/)`);
process.exit(failed ? 1 : 0);
