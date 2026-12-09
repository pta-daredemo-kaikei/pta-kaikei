// tests/smoke.mjs — 純粋関数のスモークテスト(jsdom 不要)。
// dist/pta-kaikei.html に埋め込まれた calc.js / crypto.js を取り出して検証する(src ではなく配布物を検証)。
// 実行: node tests/smoke.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, '..', 'dist', 'pta-kaikei.html'), 'utf8');

function extract(name) {
  const re = new RegExp(`/\\*== ${name} ==\\*/\\n([\\s\\S]*?)(?=\\n/\\*== |\\n</script>)`);
  const m = re.exec(html);
  if (!m) throw new Error('not found in dist: ' + name);
  return m[1];
}
function loadModule(name) {
  const code = extract(name);
  const module = { exports: {} };
  new Function('module', 'exports', code)(module, module.exports);
  return module.exports;
}
const Calc = loadModule('calc.js');
const PtaCrypto = loadModule('crypto.js');
// sample.js(ブラウザ用)を Node で評価: canvas は使えないので document を潰す(写真は null になる)
const Sample = new Function('Calc', 'document', extract('sample.js') + '\nreturn Sample;')(Calc, { createElement: () => { throw new Error('no canvas'); } });

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log("  FAIL " + name + "\n       " + (e && e.message) + (process.env.TRACE ? "\n" + e.stack : "")); }
}

// 配布物の自己検査: 外部参照ゼロ
await test('dist: 外部リソース参照(http/https の src/href, @import, fetch)がない', () => {
  assert.equal(/(src|href)\s*=\s*["'](https?:)?\/\//.test(html), false);
  assert.equal(/@import\s+url\(\s*["']?https?:/.test(html), false);
  assert.equal(/\bfetch\(|XMLHttpRequest|navigator\.sendBeacon|new\s+WebSocket/.test(html), false);
  assert.equal(/type\s*=\s*["']module["']/.test(html), false);
  assert.ok(/http-equiv="Content-Security-Policy" content="default-src 'none';[^"]*img-src data: blob:/.test(html), 'CSP メタタグ');
});
await test('dist: 画面文言に借方/貸方を出さない', () => {
  assert.equal(/借方|貸方/.test(html), false);
});
await test('dist: 実在しそうな固有名が入っていない(サンプルは○○・A/B/C)', () => {
  assert.ok(/○○小学校PTA/.test(html));
  assert.ok(/立替者A/.test(html));
});

// --- テストデータ ---
function fixture() {
  const d = Calc.defaultData();
  d.org.startDate = '2026-04-01'; d.org.endDate = '2027-03-31';
  Calc.applyStandardChart(d, 'general');
  const acc = (side, name) => d.accountsChart.find(a => a.fundId === 'general' && a.side === side && a.name === name);
  d.bankAccounts = [
    { id: 'b1', name: '普通', kind: 'ordinary', openingBalance: 100000, memo: '' },
    { id: 'cash', name: '現金', kind: 'cash', openingBalance: 5000, memo: '' }
  ];
  const b = Calc.ensureBudget(d, 'general');
  b.income.push({ id: 'l1', accountId: acc('income', '前年度繰越金').id, amount: 105000, note: '', mark: '', details: [] });
  b.income.push({ id: 'l2', accountId: acc('income', '会費').id, amount: 0, note: '', mark: '', details: [
    { id: 'd1', name: '会費', amount: 0, note: '', qty: 100, unitPrice: 3600 }
  ] });
  b.expense.push({ id: 'l3', accountId: acc('expense', '行事費').id, amount: 0, note: '', mark: '※', details: [
    { id: 'd2', name: '運動会', amount: 120000, note: '', qty: null, unitPrice: null },
    { id: 'd3', name: '夏祭り', amount: 60000, note: '', qty: null, unitPrice: null }
  ] });
  b.expense.push({ id: 'l4', accountId: acc('expense', '広報費').id, amount: 80000, note: '', mark: '', details: [] });
  b.expense.push({ id: 'l5', accountId: acc('expense', '予備費').id, amount: 0, note: '', mark: '', details: [] });
  d.entries.push({ id: 'e0', date: '2026-04-01', type: 'income', fundId: 'general', accountId: acc('income', '前年度繰越金').id, detailId: null, amount: 105000, desc: '', payment: 'none', bankAccountId: null, toBankAccountId: null, advance: null, receipt: false, memo: '' });
  d.entries.push({ id: 'e1', date: '2026-04-20', type: 'income', fundId: 'general', accountId: acc('income', '会費').id, detailId: 'd1', amount: 360000, desc: '', payment: 'bank', bankAccountId: 'b1', toBankAccountId: null, advance: null, receipt: true, memo: '' });
  d.entries.push({ id: 'e2', date: '2026-06-12', type: 'expense', fundId: 'general', accountId: acc('expense', '行事費').id, detailId: 'd2', amount: 58900, desc: '', payment: 'advance', bankAccountId: null, toBankAccountId: null, advance: { person: 'A', status: 'unsettled', settledDate: null, settledBankAccountId: null, settlementId: null }, receipt: true, memo: '' });
  d.entries.push({ id: 'e3', date: '2026-07-05', type: 'expense', fundId: 'general', accountId: acc('expense', '広報費').id, detailId: null, amount: 27500, desc: '', payment: 'bank', bankAccountId: 'b1', toBankAccountId: null, advance: null, receipt: true, memo: '' });
  d.entries.push({ id: 'e4', date: '2026-08-20', type: 'transfer', fundId: null, accountId: null, detailId: null, amount: 30000, desc: '', payment: 'bank', bankAccountId: 'b1', toBankAccountId: 'cash', advance: null, receipt: false, memo: '' });
  d.entries.push({ id: 'e5', date: '2026-09-10', type: 'expense', fundId: 'general', accountId: acc('expense', '消耗品費').id, detailId: null, amount: 6380, desc: '', payment: 'bank', bankAccountId: 'cash', toBankAccountId: null, advance: null, receipt: true, memo: '' });
  return { d, acc };
}

await test('fmt: 3桁区切り・整数・マイナス表示(△/-)', () => {
  assert.equal(Calc.fmt(1234567), '1,234,567');
  assert.equal(Calc.fmt(-1500, '△'), '△1,500');
  assert.equal(Calc.fmt(-1500, '-'), '-1,500');
  assert.equal(Calc.toInt('1,234'), 1234);
  assert.equal(Calc.toInt(12.9), 12);
});
await test('wareki: 和暦変換', () => {
  assert.equal(Calc.warekiFiscalYear('2026-04-01'), '令和8年度');
  assert.equal(Calc.wareki('2019-05-01'), '令和元年5月1日');
  assert.equal(Calc.periodMonths('2026-04-01', '2027-03-31').length, 12);
});
await test('parseAmount: 全角・カンマ・円・△・小数・不正値の境界', () => {
  const P = Calc.parseAmount;
  assert.equal(P('1,000.00').value, 1000);  assert.equal(P('1,000.00').truncated, true);   // 小数点を含めば必ず通知
  assert.equal(P('1.000').value, 1);        assert.equal(P('1.000').truncated, true);
  assert.ok(isNaN(P('100 200').value));                                                     // 内部空白は不正
  assert.ok(isNaN(P('9007199254740993').value));                                            // MAX_SAFE_INTEGER 超
  assert.equal(P('9007199254740991').value, 9007199254740991);
  assert.ok(Object.is(P('-0').value, 0));  assert.ok(Object.is(P('△0').value, 0));           // -0 は 0
  assert.equal(P('1000.5').value, 1000);    assert.equal(P('1000.5').truncated, true);
  assert.equal(P('１，０００').value, 1000);
  assert.equal(P('１０００').value, 1000);
  assert.equal(P('△500').value, -500);
  assert.equal(P('▲500').value, -500);
  assert.equal(P('−500').value, -500);
  assert.equal(P('-500').value, -500);
  assert.equal(P('1,234円').value, 1234);
  assert.equal(P('¥1,234').value, 1234);
  assert.equal(P(' 12 ').value, 12);
  assert.ok(isNaN(P('1e3').value));
  assert.ok(isNaN(P('1-2').value));
  assert.ok(isNaN(P('abc').value));
  assert.ok(isNaN(P('1,2,3.4.5').value));
  assert.ok(isNaN(P(NaN).value));
  assert.equal(P('').empty, true);
  assert.equal(P(null).empty, true);
  assert.equal(P(12.9).value, 12);
  assert.equal(Calc.toInt('abc'), 0);
  assert.equal(Calc.toInt('1e3'), 0);
  assert.equal(Calc.detailAmount({ qty: 'abc', unitPrice: 100 }), 0);
  assert.equal(Calc.lineAmount({ details: [{ qty: 'abc', unitPrice: 100 }, { amount: 5 }] }), 5);
});
await test('標準科目: 予備費が差額調整・前年度繰越金が繰越フラグ、重複投入しない', () => {
  const { d } = fixture();
  const n = d.accountsChart.length;
  assert.equal(Calc.applyStandardChart(d, 'general'), 0);
  assert.equal(d.accountsChart.length, n);
  assert.ok(d.accountsChart.find(a => a.name === '予備費').isBalancing);
  assert.ok(d.accountsChart.find(a => a.name === '前年度繰越金').isCarryover);
});
await test('予算: 内訳合計 = 親科目額、数量×単価、予備費で収入合計 = 支出合計', () => {
  const { d } = fixture();
  const v = Calc.budgetView(d, 'general');
  const kaihi = v.income.find(r => r.account.name === '会費');
  assert.equal(kaihi.amount, 360000);              // 100 × 3,600
  const gyoji = v.expense.find(r => r.account.name === '行事費');
  assert.equal(gyoji.amount, 180000);              // 120,000 + 60,000
  assert.equal(v.incomeTotal, 465000);
  const yobi = v.expense.find(r => r.isBalancing);
  assert.equal(yobi.amount, 465000 - 180000 - 80000);
  assert.equal(v.expenseTotal, v.incomeTotal);
  assert.equal(v.diff, 0);
  assert.equal(v.balancingNegative, false);
});
await test('予算: 支出超過時は予備費マイナスを警告', () => {
  const { d } = fixture();
  d.budget.general.expense[1].amount = 999999;
  const v = Calc.budgetView(d, 'general');
  assert.ok(v.balancingNegative);
  assert.ok(Calc.warnings(d).some(w => /予備費.*マイナス/.test(w.msg)));
});
await test('口座残高: 期首 + 入金 − 出金、振替は両口座、立替は口座を動かさない', () => {
  const { d } = fixture();
  const bb = Calc.bankBalances(d);
  assert.equal(bb.b1.balance, 100000 + 360000 - 27500 - 30000);
  assert.equal(bb.cash.balance, 5000 + 30000 - 6380);
  assert.equal(bb.b1.rows.at(-1).balance, bb.b1.balance);
  assert.equal(Calc.bankTotal(d), bb.b1.balance + bb.cash.balance);
});
await test('実績: 収入/支出の集計・内訳実績・予算外科目・差額', () => {
  const { d } = fixture();
  const r = Calc.fundReport(d, 'general');
  assert.equal(r.incomeTotal.actual, 105000 + 360000);
  assert.equal(r.expenseTotal.actual, 58900 + 27500 + 6380);
  const gyoji = r.expense.find(x => x.account.name === '行事費');
  assert.equal(gyoji.details.find(x => x.name === '運動会').actual, 58900);
  assert.equal(gyoji.diff, 180000 - 58900);
  const shomo = r.expense.find(x => x.account.name === '消耗品費');
  assert.ok(shomo.unbudgeted);
  assert.equal(r.carryover, r.incomeTotal.actual - r.expenseTotal.actual);
});
await test('整合チェック: 口座残高合計 = 次年度繰越金 + 未精算立替', () => {
  const { d } = fixture();
  const ig = Calc.integrity(d);
  assert.equal(ig.unsettled, 58900);
  assert.equal(ig.ok, true, 'diff=' + ig.diff);
  d.bankAccounts[0].openingBalance += 1;  // 期首残高がずれると不一致
  assert.equal(Calc.integrity(d).ok, false);
});
await test('立替精算: 精算書 → 出金 1 件生成・精算済・整合は維持', () => {
  const { d } = fixture();
  const s = { id: 's1', no: Calc.nextSettlementNo(d), person: 'A', entryIds: ['e2'], createdAt: '2026-06-20', approvals: [{ role: '会計', checked: true, date: '2026-06-21' }], settledDate: null, settledBankAccountId: null };
  assert.equal(s.no, '2026-001');
  d.advances.settlements.push(s);
  assert.equal(Calc.settlementTotal(d, s), 58900);
  const before = Calc.bankBalances(d).b1.balance;
  const pay = Calc.recordSettlement(d, 's1', 'b1', '2026-06-25');
  assert.equal(pay.type, 'settlement');
  assert.equal(Calc.bankBalances(d).b1.balance, before - 58900);
  assert.equal(d.entries.find(e => e.id === 'e2').advance.status, 'settled');
  assert.equal(Calc.unsettledAdvances(d).total, 0);
  // 支出実績は変わらない(二重計上しない)
  assert.equal(Calc.fundReport(d, 'general').expenseTotal.actual, 58900 + 27500 + 6380);
  assert.equal(Calc.integrity(d).ok, true);
  assert.throws(() => Calc.recordSettlement(d, 's1', 'b1', '2026-06-26'));
  assert.equal(Calc.nextSettlementNo(d), '2026-002');
});
await test('立替精算: 二重精算・精算日空欄・口座なし・支払手段変更後は拒否(出金は増えない)', () => {
  const { d } = fixture();
  d.advances.settlements.push({ id: 's1', no: '2026-001', person: 'A', entryIds: ['e2'], approvals: [] }, { id: 's2', no: '2026-002', person: 'A', entryIds: ['e2'], approvals: [] });
  assert.throws(() => Calc.recordSettlement(d, 's1', 'b1', ''), /精算日/);
  assert.throws(() => Calc.recordSettlement(d, 's1', 'nope', '2026-06-01'), /口座/);
  assert.equal(d.entries.filter(e => e.type === 'settlement').length, 0);
  Calc.recordSettlement(d, 's1', 'b1', '2026-06-01');
  assert.throws(() => Calc.recordSettlement(d, 's2', 'b1', '2026-06-02'), /精算済み/);
  assert.equal(d.entries.filter(e => e.type === 'settlement').length, 1);
  assert.equal(Calc.integrity(d).ok, true);
  // 別の精算書に所属している立替は選べない
  const { d: d2 } = fixture();
  d2.entries.find(e => e.id === 'e2').advance.settlementId = 'sX';
  d2.advances.settlements.push({ id: 'sX', no: '2026-001', person: 'A', entryIds: ['e2'], approvals: [] }, { id: 'sY', no: '2026-002', person: 'A', entryIds: ['e2'], approvals: [] });
  assert.match(Calc.settlementEligibility(d2, d2.entries.find(e => e.id === 'e2'), 'sY'), /No.2026-001/);
  assert.throws(() => Calc.recordSettlement(d2, 'sY', 'b1', '2026-06-02'), /No.2026-001/);
  // 支払手段を口座に変えてしまった立替は精算できない
  const { d: d3 } = fixture();
  d3.advances.settlements.push({ id: 's1', no: '2026-001', person: 'A', entryIds: ['e2'], approvals: [] });
  Object.assign(d3.entries.find(e => e.id === 'e2'), { payment: 'bank', bankAccountId: 'cash', advance: null });
  assert.throws(() => Calc.recordSettlement(d3, 's1', 'b1', '2026-06-01'), /立替の支出ではありません/);
  assert.equal(Calc.integrity(d3).ok, true);
});
await test('伝票内で精算(1伝票=1精算書): 精算済 → 精算書自動作成・出金 1 件・整合一致、再保存で出金が伝票合計・精算日・口座に追随', () => {
  const { d } = fixture();
  const e2 = d.entries.find(e => e.id === 'e2');
  assert.equal(Calc.voucherSettlementMode(d, e2), 'none');
  // 未精算のまま何もチェックしなければ精算書は作らない
  assert.equal(Calc.applyVoucherSettlement(d, e2, { status: 'unsettled', formIssued: false, approvals: Calc.defaultApprovals(d) }), null);
  assert.equal(d.advances.settlements.length, 0);
  const before = Calc.bankBalances(d).b1.balance; const cashBefore = Calc.bankBalances(d).cash.balance;
  const appr = Calc.defaultApprovals(d).map(a => ({ role: a.role, checked: true }));
  const s = Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '2026-06-25', settledBankAccountId: 'b1', formIssued: true, approvals: appr });
  assert.equal(d.advances.settlements.length, 1); assert.deepEqual(s.entryIds, ['e2']); assert.equal(s.no, '2026-001'); assert.equal(s.formIssued, true);
  assert.ok(s.approvals.every(a => a.checked && a.date));
  assert.equal(Calc.voucherSettlementMode(d, e2), 'single');
  assert.equal(e2.advance.status, 'settled'); assert.equal(e2.advance.settlementId, s.id);
  const payouts = () => d.entries.filter(e => e.type === 'settlement');
  assert.equal(payouts().length, 1); assert.equal(payouts()[0].amount, 58900); assert.equal(payouts()[0].id, s.payoutEntryId);
  assert.equal(Calc.bankBalances(d).b1.balance, before - 58900);
  assert.equal(Calc.unsettledAdvances(d).total, 0);
  assert.equal(Calc.integrity(d).ok, true);
  // 精算済のまま金額・精算日・口座を変えて再保存 → 出金伝票が追随(増えない)
  e2.amount = 60000;   // fixture は v1 形式(ヘッダに金額)
  Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '2026-06-30', settledBankAccountId: 'cash', formIssued: true, approvals: appr });
  assert.equal(payouts().length, 1); assert.equal(payouts()[0].amount, 60000); assert.equal(payouts()[0].date, '2026-06-30'); assert.equal(payouts()[0].bankAccountId, 'cash');
  assert.equal(s.settledDate, '2026-06-30'); assert.equal(e2.advance.settledBankAccountId, 'cash');
  assert.equal(Calc.bankBalances(d).b1.balance, before); assert.equal(Calc.bankBalances(d).cash.balance, cashBefore - 60000);
  assert.equal(Calc.integrity(d).ok, true);
  assert.equal(d.advances.settlements.length, 1, '精算書は増えない');
  // normalize を通しても formIssued / payoutEntryId が残る
  const n = Calc.normalize(JSON.parse(JSON.stringify(d)));
  assert.equal(n.advances.settlements[0].formIssued, true); assert.equal(n.advances.settlements[0].payoutEntryId, s.payoutEntryId);
});
await test('伝票内で精算: 精算口座が削除済みの精算済伝票 — 口座なしは拒否・別口座を選べば出金伝票が追随、所属は名簿から引き直す', () => {
  const { d } = fixture();
  const e2 = d.entries.find(e => e.id === 'e2');
  d.advancePeople = [{ id: 'pA', name: 'A', affiliation: '体育委員会' }];
  const b1Before = Calc.bankBalances(d).b1.balance;
  const s = Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '2026-06-25', settledBankAccountId: 'cash' });
  assert.equal(s.affiliation, '体育委員会');
  d.advancePeople[0].affiliation = '広報委員会';
  Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '2026-06-25', settledBankAccountId: 'cash' });
  assert.equal(s.affiliation, '広報委員会', '保存のたびに名簿から引き直す');
  // 精算口座(現金)を削除 → 画面側は '' にする想定。'' / 削除済 id のままの保存は拒否(データ不変)
  d.bankAccounts = d.bankAccounts.filter(b => b.id !== 'cash');
  assert.throws(() => Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '2026-06-25', settledBankAccountId: '' }), /口座/);
  assert.throws(() => Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '2026-06-25', settledBankAccountId: 'cash' }), /口座/);
  assert.equal(e2.advance.settledBankAccountId, 'cash'); assert.equal(d.entries.filter(e => e.type === 'settlement').length, 1);
  assert.ok(Calc.incompleteItems(d).some(x => x.kind === 'voucher'), '削除済口座の出金伝票は「直す必要がある伝票」に出る');
  // 別の口座を選んで保存 → 出金伝票が追随し、整合一致
  Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '2026-06-26', settledBankAccountId: 'b1' });
  const p = d.entries.filter(e => e.type === 'settlement');
  assert.equal(p.length, 1); assert.equal(p[0].bankAccountId, 'b1'); assert.equal(e2.advance.settledBankAccountId, 'b1'); assert.equal(s.settledBankAccountId, 'b1');
  assert.equal(Calc.incompleteItems(d).filter(x => x.kind === 'voucher' && x.id === p[0].id).length, 0);
  // (口座を期首残高ごと削除しているので整合チェック自体は口座分ずれる。ここでは出金が b1 に移ったことを残高で確かめる)
  assert.equal(Calc.bankBalances(d).b1.balance, b1Before - 58900);
  // 未精算に戻すことも可能
  Calc.applyVoucherSettlement(d, e2, { status: 'unsettled' });
  assert.equal(d.entries.filter(e => e.type === 'settlement').length, 0); assert.equal(Calc.bankBalances(d).b1.balance, b1Before); assert.equal(Calc.unsettledAdvances(d).total, 58900);
});
await test('伝票内で精算: 未精算に戻す → 出金伝票が消え status が戻る(精算書は承認待ちで残る)、立替でなくなったら精算書ごと片付く', () => {
  const { d } = fixture();
  const e2 = d.entries.find(e => e.id === 'e2');
  const before = Calc.bankBalances(d).b1.balance;
  const s = Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '2026-06-25', settledBankAccountId: 'b1', formIssued: true, approvals: [] });
  assert.equal(d.entries.filter(e => e.type === 'settlement').length, 1);
  Calc.applyVoucherSettlement(d, e2, { status: 'unsettled', settledDate: '2026-06-25', settledBankAccountId: 'b1', formIssued: true, approvals: [] });
  assert.equal(d.entries.filter(e => e.type === 'settlement').length, 0);
  assert.equal(e2.advance.status, 'unsettled'); assert.equal(e2.advance.settledDate, null); assert.equal(e2.advance.settlementId, s.id);
  assert.equal(s.settledDate, null); assert.equal(s.payoutEntryId, null);
  assert.equal(d.advances.settlements.length, 1, '精算書は承認待ちとして残る');
  assert.equal(Calc.bankBalances(d).b1.balance, before);
  assert.equal(Calc.unsettledAdvances(d).total, 58900);
  assert.equal(Calc.integrity(d).ok, true);
  // 精算日空欄 / 口座なしは拒否(データは変わらない)
  assert.throws(() => Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '', settledBankAccountId: 'b1' }), /精算日/);
  assert.throws(() => Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '2026-07-01', settledBankAccountId: 'nope' }), /口座/);
  assert.equal(d.entries.filter(e => e.type === 'settlement').length, 0);
  // もう一度精算済 → 同じ精算書で出金 1 件
  Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '2026-07-01', settledBankAccountId: 'b1' });
  assert.equal(d.entries.filter(e => e.type === 'settlement').length, 1); assert.equal(d.advances.settlements.length, 1);
  // 支払手段を口座に変える(立替でなくなる)前に detach → 出金伝票・精算書とも消える
  assert.equal(Calc.detachVoucherSettlement(d, e2), true);
  assert.equal(d.entries.filter(e => e.type === 'settlement').length, 0); assert.equal(d.advances.settlements.length, 0); assert.equal(e2.advance.settlementId, null);
  Object.assign(e2, { payment: 'bank', bankAccountId: 'b1', advance: null });
  assert.equal(Calc.integrity(d).ok, true);
});
await test('伝票内の精算と立替タブのまとめ精算の併存: まとめ精算書に属する伝票は伝票側から扱えない(multi)、両方の出金で整合一致', () => {
  const { d } = fixture();
  const e2 = d.entries.find(e => e.id === 'e2');
  const mk = (id, amt) => { const x = JSON.parse(JSON.stringify(e2)); x.id = id; x.no = 'V-00' + id.slice(1); x.date = '2026-07-0' + id.slice(-1); x.lines = undefined; x.amount = amt; x.advance = { person: 'A', status: 'unsettled', settledDate: null, settledBankAccountId: null, settlementId: null }; return x; };
  d.entries.push(mk('x5', 1000), mk('x6', 2000));
  // 立替タブ: e5+e6 をまとめて 1 精算書 → 精算を記録
  const sm = { id: 'sm', no: Calc.nextSettlementNo(d), person: 'A', entryIds: ['x5', 'x6'], createdAt: '2026-07-10', approvals: Calc.defaultApprovals(d).map(a => Object.assign(a, { checked: true, date: '2026-07-10' })), settledDate: null, settledBankAccountId: null };
  d.advances.settlements.push(sm);
  d.entries.find(e => e.id === 'x5').advance.settlementId = 'sm'; d.entries.find(e => e.id === 'x6').advance.settlementId = 'sm';
  Calc.recordSettlement(d, 'sm', 'b1', '2026-07-11');
  const e5 = d.entries.find(e => e.id === 'x5');
  assert.equal(Calc.voucherSettlementMode(d, e5), 'multi');
  assert.throws(() => Calc.applyVoucherSettlement(d, e5, { status: 'unsettled' }), /まとめ精算書/);
  assert.equal(Calc.detachVoucherSettlement(d, e5), false, 'まとめ精算書は detach しない');
  // 伝票側: e2 を単独で精算
  const s1 = Calc.applyVoucherSettlement(d, e2, { status: 'settled', settledDate: '2026-07-12', settledBankAccountId: 'b1' });
  assert.equal(s1.no, '2026-002');
  assert.equal(d.entries.filter(e => e.type === 'settlement').length, 2);
  assert.equal(Calc.unsettledAdvances(d).total, 0);
  assert.equal(Calc.integrity(d).ok, true);
  // まとめ精算を取り消しても単独精算は無事
  d.entries = d.entries.filter(e => e.id !== sm.payoutEntryId);
  for (const id of sm.entryIds) { const e = d.entries.find(x => x.id === id); e.advance.status = 'unsettled'; e.advance.settledDate = null; e.advance.settledBankAccountId = null; }
  sm.settledDate = null; sm.payoutEntryId = null;
  assert.equal(Calc.voucherSettlementMode(d, e2), 'single'); assert.equal(e2.advance.status, 'settled');
  assert.equal(Calc.unsettledAdvances(d).total, 3000);
  assert.equal(Calc.integrity(d).ok, true);
  // 二重精算の防止: 単独精算済の e2 を別の精算書に入れようとすると拒否
  assert.match(Calc.settlementEligibility(d, e2, 'other'), /精算済み/);
});
await test('年度繰越: 年度表示の再生成(西暦/和暦)・繰越金科目のない特別会計・未精算の精算書の引継ぎ', () => {
  const { d } = fixture();
  d.org.fiscalYearLabel = '令和8年度';
  d.funds.push({ id: 'f2', name: '新積立', type: 'special' });
  d.accountsChart.push({ id: 'x1', code: '199', side: 'income', fundId: 'f2', categoryId: null, name: '寄付', active: true, order: 999 });
  d.bankAccounts.push({ id: 'b3', name: '別口', kind: 'ordinary', openingBalance: 0 });
  d.entries.push({ id: 'z1', date: '2026-05-01', type: 'income', fundId: 'f2', accountId: 'x1', amount: 50000, payment: 'bank', bankAccountId: 'b3' });
  d.advances.settlements.push({ id: 'sP', no: '2026-001', person: 'A', entryIds: ['e2'], approvals: [], settledDate: null });
  d.entries.find(e => e.id === 'e2').advance.settlementId = 'sP';
  assert.equal(Calc.integrity(d).ok, true);
  const nd = Calc.rollover(d);
  assert.equal(nd.org.fiscalYearLabel, '令和9年度');
  assert.equal(Calc.integrity(nd).ok, true, 'diff=' + Calc.integrity(nd).diff);
  assert.ok(nd.accountsChart.some(a => a.fundId === 'f2' && a.isCarryover), '繰越金科目が自動で作られる');
  assert.equal(nd.advances.settlements.length, 1);
  assert.equal(nd.advances.settlements[0].no, '2026-001');
  const nd2 = Calc.rollover(nd);
  assert.equal(Calc.integrity(nd2).ok, true);
  assert.equal(Calc.fiscalYearLabelFor('2027-04-01', '2026年度'), '2027年度');
  assert.equal(Calc.isAutoFiscalLabel('令和8年度'), true);
  assert.equal(Calc.isAutoFiscalLabel('第5期'), false);
});
await test('validateLedger / 写真欄の検査', () => {
  assert.match(Calc.validateLedger({ org: {}, entries: [] }), /app 情報/);
  assert.match(Calc.validateLedger({ app: { name: 'pta-kaikei' }, schemaVersion: 3 }), /新しい版/);
  assert.equal(Calc.validateLedger(Calc.defaultData()), null);
  assert.equal(Calc.isSafePhoto('https://example.invalid/x.png'), false);
  assert.equal(Calc.isSafePhoto('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(Calc.isSafePhoto('data:image/jpeg;base64,/9j/4AAQ'), true);
  const d = Calc.normalize({ app: { name: 'pta-kaikei' }, schemaVersion: 1, reconciliations: [{ id: 'r', photo: 'https://example.invalid/t.png' }] });
  assert.equal(d.reconciliations[0].photo, null);
  assert.equal(d.reconciliations[0].photoRejected, true);
});
await test('年度繰越: 期首残高 = 期末残高、前年度繰越金が予算・記録にセット、未精算立替を引継ぎ、整合維持', () => {
  const { d } = fixture();
  const bbOld = Calc.bankBalances(d);
  const carry = Calc.fundReport(d, 'general').carryover;
  const nd = Calc.rollover(d);
  assert.equal(nd.org.startDate, '2027-04-01');
  assert.equal(nd.org.endDate, '2028-03-31');
  assert.equal(nd.org.fiscalYearLabel, '2027年度');
  assert.equal(nd.bankAccounts.find(b => b.id === 'b1').openingBalance, bbOld.b1.balance);
  const carryLine = nd.budget.general.income.find(l => l.accountId === d.accountsChart.find(a => a.isCarryover).id);
  assert.equal(carryLine.amount, carry);
  const carryEntry = nd.entries.find(e => e.type === 'income' && e.payment === 'none');
  assert.equal(carryEntry.amount, carry);
  const carried = nd.entries.filter(e => e.carriedOver);
  assert.equal(carried.length, 1);
  assert.equal(Calc.unsettledAdvances(nd).total, 58900);
  assert.equal(Calc.fundReport(nd, 'general').expenseTotal.actual, 0);  // 引継ぎ分は実績に含めない
  assert.equal(Calc.integrity(nd).ok, true, 'diff=' + Calc.integrity(nd).diff);
  assert.equal(nd.prevYear.label, '2026年度');
  assert.equal(Calc.copyBudgetFrom(nd, nd.prevYear) > 0, true);
});
await test('警告: 残高マイナス・予算超過・期間外', () => {
  const { d, acc } = fixture();
  d.entries.push({ id: 'e9', date: '2027-05-01', type: 'expense', fundId: 'general', accountId: acc('expense', '広報費').id, amount: 500000, payment: 'bank', bankAccountId: 'b1', advance: null });
  const w = Calc.warnings(d);
  assert.ok(w.some(x => /残高がマイナス/.test(x.msg)));
  assert.ok(w.some(x => /予算を.*超えて/.test(x.msg)));
  assert.ok(w.some(x => /期間外/.test(x.msg)));
});
await test('CSV: ヘッダー + 行数、カンマ/引用符のエスケープ', () => {
  const { d } = fixture();
  d.entries[1].desc = 'a,b "c"';
  const csv = Calc.entriesCSV(d, d.entries);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, d.entries.length + 1);
  assert.ok(lines[2].includes('"a,b ""c"""'));
  // 数式インジェクション: 先頭 = + - @ は ' を前置(負の数値はそのまま)
  d.entries[2].desc = '=HYPERLINK("x")'; d.entries[3].memo = '+1+1'; d.entries[4].desc = '@cmd'; d.entries[5].desc = '-abc';
  const csv2 = Calc.entriesCSV(d, d.entries);
  assert.ok(csv2.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(csv2.includes("'+1+1"));
  assert.ok(csv2.includes("'@cmd"));
  assert.ok(csv2.includes("'-abc"));
  assert.equal(/,'-?\d+,/.test(csv2), false);
});
await test('伝票化: v1 Entry は normalize で lines 1 本の伝票に移行し、schemaVersion 2 になる', () => {
  const { d } = fixture();
  assert.equal(d.schemaVersion, 2);
  const raw = JSON.parse(JSON.stringify(d)); raw.schemaVersion = 1;
  const nd = Calc.normalize(raw);
  assert.equal(nd.schemaVersion, 2);
  const e1 = nd.entries.find(e => e.id === 'e1');
  assert.equal(e1.lines.length, 1); assert.equal(e1.lines[0].amount, 360000); assert.equal(e1.lines[0].detailId, 'd1'); assert.equal(e1.lines[0].fundId, 'general');
  assert.equal(e1.accountId, undefined); assert.equal(e1.fundId, undefined);
  assert.match(e1.no, /^V-\d{4}$/);
  assert.equal(new Set(nd.entries.map(e => e.no)).size, nd.entries.length, '伝票No は一意');
  const tr = nd.entries.find(e => e.id === 'e4'); assert.deepEqual(tr.lines, []); assert.equal(Calc.voucherTotal(tr), 30000);
  // 移行前後で集計が変わらない
  assert.deepEqual(Calc.actuals(nd).byAccount, Calc.actuals(d).byAccount);
  assert.equal(Calc.integrity(nd).ok, true);
  // 旧形式のまま(lines なし)でも linesOf で読める
  assert.equal(Calc.linesOf({ id: 'x', type: 'expense', fundId: 'general', accountId: 'a', amount: '1,000' })[0].amount, 1000);
});
await test('伝票化: 複数行の伝票 — 口座は伝票合計、実績は行単位、会計区分の混在、CSV は行単位', () => {
  const { d, acc } = fixture();
  d.funds.push({ id: 'f1', name: '積立', type: 'special' });
  const cat = d.categories.find(c => c.side === 'expense').id;
  d.accountsChart.push({ id: 'f1x', code: '901', side: 'expense', fundId: 'f1', categoryId: cat, name: '記念品費', active: true, order: 900 });
  const gyoji = acc('expense', '行事費').id, shomo = acc('expense', '消耗品費').id;
  const v = { id: 'v1', no: 'V-0099', date: '2026-10-01', type: 'expense', payment: 'bank', bankAccountId: 'b1', desc: '○○ストア', receipt: true, memo: '',
    lines: [{ id: 'l1', fundId: 'general', accountId: gyoji, detailId: 'd2', amount: 3000, desc: '景品' }, { id: 'l2', fundId: 'general', accountId: shomo, detailId: null, amount: 1200, desc: 'テープ' }, { id: 'l3', fundId: 'f1', accountId: 'f1x', detailId: null, amount: 800, desc: '' }] };
  const bankBefore = Calc.bankBalances(d).b1.balance;
  d.entries.push(v);
  assert.equal(Calc.voucherTotal(v), 5000);
  assert.equal(Calc.bankBalances(d).b1.balance, bankBefore - 5000);
  assert.equal(Calc.bankBalances(d).b1.rows.filter(r => r.entry === v).length, 1, '通帳は伝票 1 行');
  const act = Calc.actuals(d);
  assert.equal(act.byAccount[gyoji], 58900 + 3000); assert.equal(act.byAccount[shomo], 6380 + 1200); assert.equal(act.byAccount.f1x, 800);
  assert.equal(act.byDetail.d2, 58900 + 3000);
  assert.equal(Calc.fundReport(d, 'f1').expenseTotal.actual, 800);
  assert.equal(Calc.integrity(d).ok, true);
  assert.equal(Calc.voucherAccountsLabel(d, v), '行事費 ほか2件');
  const csv = Calc.entriesCSV(d, [v]).split('\r\n');
  assert.equal(csv.length, 4, 'ヘッダ + 行 3');
  assert.ok(csv[1].includes('V-0099') && csv[1].includes('景品') && csv[1].includes(',5000,'));
  // 立替の複数行伝票を精算 → 出金は伝票合計
  const a = { id: 'v2', no: 'V-0100', date: '2026-10-02', type: 'expense', payment: 'advance', advance: { person: 'B', status: 'unsettled', settlementId: null }, desc: 'x', lines: [{ id: 'm1', fundId: 'general', accountId: gyoji, amount: 700 }, { id: 'm2', fundId: 'general', accountId: shomo, amount: 300 }] };
  d.entries.push(a);
  d.advances.settlements.push({ id: 'sv', no: '2026-009', person: 'B', entryIds: ['v2'], approvals: [] });
  const pay = Calc.recordSettlement(d, 'sv', 'b1', '2026-10-05');
  assert.equal(pay.amount, 1000); assert.deepEqual(pay.lines, []); assert.match(pay.no, /^V-/);
  assert.equal(Calc.integrity(d).ok, true);
  // 年度繰越: 複数行の未精算立替は行ごと引き継ぎ、実績には含めない
  const nd = Calc.rollover(d);
  assert.equal(Calc.integrity(nd).ok, true);
});
await test('normalize: __proto__/constructor/prototype キーを除去し、配列要素の型を正規化する', () => {
  const raw = JSON.parse('{"app":{"name":"pta-kaikei"},"schemaVersion":2,"__proto__":{"polluted":true},"org":{"name":123,"constructor":{"x":1}},"entries":[{"id":7,"date":20260501,"type":"expense","payment":"bank","bankAccountId":"cash","desc":{"a":1},"amount":"1,000","lines":[{"fundId":"general","accountId":"a1","amount":"500","desc":null}]},null,"junk"],"bankAccounts":[{"id":"cash","name":"現金","kind":"weird","openingBalance":"10"}],"reconciliations":[{"id":"r","bankAccountId":"cash","date":"2026-05-31","bankBalance":"5","bookBalance":5,"diff":"0","memo":9,"photo":"javascript:alert(1)"}]}');
  const d = Calc.normalize(raw);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(Object.getPrototypeOf(d), Object.prototype);
  assert.equal(d.org.name, '123'); assert.equal(d.org.constructor, Object);
  assert.equal(d.entries.length, 1); assert.equal(d.entries[0].date, '20260501'); assert.equal(d.entries[0].desc, ''); assert.equal(d.entries[0].id, '7');
  assert.equal(d.entries[0].lines[0].amount, 500); assert.equal(d.entries[0].lines[0].desc, '');
  assert.equal(d.bankAccounts[0].kind, 'ordinary'); assert.equal(d.bankAccounts[0].openingBalance, 10);
  assert.equal(d.reconciliations[0].bankBalance, 5); assert.equal(d.reconciliations[0].memo, '9'); assert.equal(d.reconciliations[0].photo, null);
});
await test('不完全な伝票: 科目/口座/会計区分/内訳の削除・種別不一致を理由つきで検出し、旧名を tombstone から引く', () => {
  const { d, acc } = fixture();
  assert.deepEqual(Calc.incompleteItems(d), []);
  const gyoji = acc('expense', '行事費');
  assert.equal(Calc.referenceCount(d, 'account', gyoji.id), 2, '伝票 1 + 予算行 1');
  Calc.addTombstone(d, 'account', gyoji.id, gyoji.name);
  d.accountsChart = d.accountsChart.filter(a => a !== gyoji);
  let inc = Calc.incompleteItems(d);
  const v = inc.find(x => x.kind === 'voucher' && x.id === 'e2'); assert.ok(v); assert.match(v.reason, /科目が削除されました\(旧名: 行事費\)/);
  const bl = inc.find(x => x.kind === 'budgetLine' && x.id === 'l3'); assert.ok(bl); assert.match(bl.reason, /旧名: 行事費/);
  // 未分類として実績に残る(集計から消えない)
  const rep = Calc.fundReport(d, 'general');
  const u = rep.expense.find(r => r.unclassified); assert.ok(u); assert.equal(u.actual, 58900);
  assert.equal(rep.expenseTotal.actual, 58900 + 27500 + 6380);
  assert.equal(Calc.integrity(d).ok, true, '整合は保たれる');
  assert.ok(Calc.warnings(d).some(w => w.kind === 'incomplete' && w.count === 2));
  // 口座削除
  Calc.addTombstone(d, 'bank', 'cash', '現金'); d.bankAccounts = d.bankAccounts.filter(b => b.id !== 'cash');
  inc = Calc.incompleteItems(d);
  assert.match(inc.find(x => x.id === 'e4').reason, /入金する口座が削除されました\(旧名: 現金\)/);
  assert.match(inc.find(x => x.id === 'e5').reason, /口座が削除されました/);
  // 種別変更で科目が合わない
  const { d: d2, acc: acc2 } = fixture();
  d2.entries.find(e => e.id === 'e3').type = 'income';
  const m = Calc.incompleteItems(d2).find(x => x.id === 'e3'); assert.ok(m); assert.match(m.reason, /支出の科目です\(伝票の種別と合いません\)/);
  // 内訳削除・会計区分削除
  const { d: d3 } = fixture();
  d3.budget.general.expense[0].details = []; Calc.addTombstone(d3, 'detail', 'd2', '運動会');
  assert.match(Calc.incompleteItems(d3).find(x => x.id === 'e2').reason, /内訳項目が削除されました\(旧名: 運動会\)/);
  d3.funds = d3.funds.filter(f => f.id !== 'general'); d3.funds.push({ id: 'x', name: 'X', type: 'general' });
  assert.ok(Calc.incompleteItems(d3).filter(x => /会計区分が削除/.test(x.reason)).length >= 4);
  // 修正すると消える
  const { d: d4, acc: acc4 } = fixture();
  const g4 = acc4('expense', '行事費'); d4.accountsChart = d4.accountsChart.filter(a => a !== g4);
  assert.ok(Calc.incompleteItems(d4).length);
  const e2v = Calc.migrateEntry(d4.entries.find(e => e.id === 'e2')); e2v.lines[0].accountId = acc4('expense', '広報費').id; e2v.lines[0].detailId = null;   // 内訳も予算行ごと外れるので外す
  d4.budget.general.expense = d4.budget.general.expense.filter(l => l.id !== 'l3');
  assert.deepEqual(Calc.incompleteItems(d4), []);
});
await test('名称変更の伝播: 科目名を変えると伝票一覧・決算・CSV の表示が新名称になる(id 参照)', () => {
  const { d, acc } = fixture();
  const a = acc('expense', '広報費'); a.name = '広報・印刷費';
  const e3 = d.entries.find(e => e.id === 'e3');
  assert.equal(Calc.voucherAccountsLabel(d, e3), '広報・印刷費');
  assert.ok(Calc.fundReport(d, 'general').expense.some(r => r.account.name === '広報・印刷費'));
  assert.ok(Calc.entriesCSV(d, [e3]).includes('広報・印刷費')); assert.equal(Calc.entriesCSV(d, [e3]).includes(',広報費,'), false);
  d.bankAccounts[0].name = 'メイン口座';
  assert.ok(Calc.bankBalances(d)['b1'].account.name === 'メイン口座');
  assert.equal(Calc.incompleteItems(d).length, 0);
});
await test('前年度繰越金の自動生成: 期首残高から会計区分ごとに 1 枚、変更に追随、手入力があれば作らない、0 なら消す', () => {
  const d = Calc.defaultData(); Calc.applyStandardChart(d, 'general');
  d.funds.push({ id: 'f1', name: '積立', type: 'special' });
  const cat = d.categories.find(c => c.side === 'income').id;
  d.accountsChart.push({ id: 'f1c', code: '150', side: 'income', fundId: 'f1', categoryId: cat, name: '前年度繰越金', active: true, isCarryover: true, order: 50 });
  d.bankAccounts = [{ id: 'b1', name: '普通', kind: 'ordinary', openingBalance: 100000, fundId: 'general' }, { id: 'cash', name: '現金', kind: 'cash', openingBalance: 5000, fundId: 'general' }, { id: 'b2', name: '定期', kind: 'fixed', openingBalance: 800000, fundId: 'f1' }];
  let r = Calc.syncCarryoverVouchers(d);
  assert.equal(r.created.length, 2); assert.equal(d.entries.length, 2);
  const g = d.entries.find(e => e.autoFundId === 'general'), s = d.entries.find(e => e.autoFundId === 'f1');
  assert.equal(Calc.voucherTotal(g), 105000); assert.equal(Calc.voucherTotal(s), 800000); assert.equal(g.payment, 'none'); assert.equal(g.auto, 'carryover'); assert.match(g.no, /^V-/);
  assert.equal(Calc.integrity(d).ok, true, '整合が取れる');
  // 2 回目は増えない、期首残高の変更に追随
  d.bankAccounts[0].openingBalance = 120000;
  r = Calc.syncCarryoverVouchers(d);
  assert.equal(d.entries.length, 2); assert.equal(r.updated.length, 1); assert.equal(Calc.voucherTotal(g), 125000); assert.equal(Calc.integrity(d).ok, true);
  // 0 になったら消える
  d.bankAccounts[2].openingBalance = 0; r = Calc.syncCarryoverVouchers(d);
  assert.equal(r.removed.length, 1); assert.equal(d.entries.filter(e => e.autoFundId === 'f1').length, 0);
  // 手入力の繰越金伝票がある会計区分には作らず、差があれば知らせる
  const d2 = Calc.defaultData(); Calc.applyStandardChart(d2, 'general');
  d2.bankAccounts[0].openingBalance = 50000;
  const carry = d2.accountsChart.find(a => a.isCarryover);
  d2.entries.push({ id: 'm1', date: '2026-04-01', type: 'income', payment: 'none', lines: [{ id: 'l', fundId: 'general', accountId: carry.id, amount: 40000 }] });
  r = Calc.syncCarryoverVouchers(d2);
  assert.equal(r.created.length, 0); assert.equal(r.manual.length, 1); assert.equal(r.manual[0].manualTotal, 40000); assert.equal(r.manual[0].total, 50000); assert.equal(d2.entries.length, 1);
  // 繰越金科目が無い会計区分
  const d3 = Calc.defaultData(); d3.bankAccounts[0].openingBalance = 10;
  r = Calc.syncCarryoverVouchers(d3); assert.equal(r.noAccount.length, 1); assert.equal(d3.entries.length, 0);
  // normalize で auto/autoFundId が保たれる
  const nd = Calc.normalize(JSON.parse(JSON.stringify(d))); assert.equal(nd.entries.find(e => e.auto === 'carryover').autoFundId, 'general');
});
await test('H1 繰越金の二重計上: 自動と手入力が併存したら自動を消さず duplicate として報告、口座タブ判定も「二重」', () => {
  const d = Calc.defaultData(); Calc.applyStandardChart(d, 'general');
  d.bankAccounts[0].openingBalance = 100000;
  Calc.syncCarryoverVouchers(d);
  const acc = Calc.carryoverAccountOf(d, 'general');
  d.entries.push({ id: 'm1', no: 'V-9', date: d.org.startDate, type: 'income', payment: 'none', receipt: false, desc: '前年度繰越金', lines: [{ id: 'l', fundId: 'general', accountId: acc.id, detailId: null, amount: 100000, desc: '' }], amount: 100000 });
  const r = Calc.syncCarryoverVouchers(d);
  assert.equal(r.duplicate.length, 1); assert.equal(r.manual.length, 0);
  assert.equal(d.entries.filter(e => e.auto === 'carryover').length, 1, '自動伝票は消さない');
  const st = Calc.carryoverStatus(d, 'general');
  assert.equal(st.kind, 'duplicate'); assert.ok(st.auto && st.manual);
  assert.equal(Calc.integrity(d).ok, false, '二重なので整合は崩れる(= 利用者に直してもらう)');
  // 手入力だけ → manual、金額が期待値と違えば manualMismatch
  d.entries = d.entries.filter(e => e.auto !== 'carryover');
  assert.equal(Calc.carryoverStatus(d, 'general').kind, 'manual');
  d.bankAccounts[0].openingBalance = 120000;
  assert.equal(Calc.carryoverStatus(d, 'general').kind, 'manualMismatch');
  // 自動だけで額がずれていれば mismatch(「連動」にはならない)
  d.entries = []; Calc.syncCarryoverVouchers(d); d.entries[0].lines[0].amount = 1;
  assert.equal(Calc.carryoverStatus(d, 'general').kind, 'mismatch');
  Calc.syncCarryoverVouchers(d); assert.equal(Calc.carryoverStatus(d, 'general').kind, 'linked');
});
await test('H2 年度繰越後: 期待値 = 期首残高 − 引継ぎ未精算立替。サンプルを繰越しても「不一致」が出ず、整合も一致', () => {
  const d = Calc.normalize(JSON.parse(JSON.stringify(Sample.build())));
  assert.equal(Calc.integrity(d).ok, true);
  for (const f of d.funds) assert.equal(Calc.carryoverStatus(d, f.id).kind, 'linked', f.name);
  const nd = Calc.rollover(d);
  assert.equal(Calc.integrity(nd).ok, true, 'diff=' + Calc.integrity(nd).diff);
  const carried = nd.entries.filter(e => e.carriedOver);
  assert.ok(carried.length >= 1, '引継ぎ立替がある');
  for (const f of nd.funds) {
    const st = Calc.carryoverStatus(nd, f.id);
    assert.equal(st.kind, 'linked', f.name + ': ' + st.kind);
    assert.equal(st.expected, Calc.carryoverExpected(nd, f.id));
    assert.equal(st.autoTotal, Calc.fundReport(d, f.id).carryover, '自動伝票額 = 前年度の次年度繰越金');
  }
  const gen = Calc.carryoverStatus(nd, 'general');
  assert.ok(gen.opening - gen.expected > 0, '一般会計は引継ぎ立替の分だけ期首残高より小さい');
  // 繰越直後に sync しても何も変わらない(不一致が出ない)
  const r = Calc.syncCarryoverVouchers(nd);
  assert.equal(r.created.length + r.updated.length + r.removed.length + r.manual.length + r.duplicate.length, 0, JSON.stringify(Object.keys(r).map(k => [k, r[k].length])));
  assert.equal(Calc.integrity(nd).ok, true);
  // 引継ぎ立替を精算しても整合は保たれる
  const s = { id: 'sX', no: '2027-001', person: carried[0].advance.person, entryIds: [carried[0].id], approvals: [] };
  nd.advances.settlements.push(s); Calc.recordSettlement(nd, 'sX', 'b1', nd.org.startDate);
  assert.equal(Calc.integrity(nd).ok, true);
  // 2 回繰越しても同様
  const nd2 = Calc.rollover(nd); assert.equal(Calc.integrity(nd2).ok, true); for (const f of nd2.funds) assert.equal(Calc.carryoverStatus(nd2, f.id).kind, 'linked');
});
await test('M1/M2: v1.2 帳簿(口座の繰越先なし+特別会計)は案内対象、口座削除後の sync で連動を保つ', () => {
  const v2 = { app: { name: 'pta-kaikei', version: '1.2.0' }, schemaVersion: 2, org: { startDate: '2026-04-01', endDate: '2027-03-31' },
    funds: [{ id: 'general', name: '一般会計', type: 'general' }, { id: 'f1', name: '積立金', type: 'special' }],
    accountsChart: [{ id: 'a1', side: 'income', name: '前年度繰越金', fundId: 'general', isCarryover: true }, { id: 'a2', side: 'income', name: '前年度繰越金', fundId: 'f1', isCarryover: true }],
    bankAccounts: [{ id: 'b1', name: '普通', kind: 'ordinary', openingBalance: 1200000 }, { id: 'b2', name: '定期', kind: 'fixed', openingBalance: 800000 }],
    entries: [{ id: 'e1', no: 'V-0001', date: '2026-04-01', type: 'income', payment: 'none', lines: [{ id: 'l1', fundId: 'general', accountId: 'a1', amount: 1200000 }], amount: 1200000 },
      { id: 'e2', no: 'V-0002', date: '2026-04-01', type: 'income', payment: 'none', lines: [{ id: 'l2', fundId: 'f1', accountId: 'a2', amount: 800000 }], amount: 800000 }] };
  const d = Calc.normalize(JSON.parse(JSON.stringify(v2)));
  assert.equal(Calc.needsFundMapping(d), true);
  assert.equal(Calc.integrity(d).ok, true, '整合自体は取れている');
  d.bankAccounts[1].fundId = 'f1';
  assert.equal(Calc.needsFundMapping(d), false);
  assert.equal(Calc.carryoverStatus(d, 'general').kind, 'manual'); assert.equal(Calc.carryoverStatus(d, 'f1').kind, 'manual');
  // 口座削除 → sync で自動伝票が追随
  const d3 = Calc.defaultData(); Calc.applyStandardChart(d3, 'general');
  d3.bankAccounts.push({ id: 'b2', name: 'x', kind: 'fixed', openingBalance: 50000, memo: '', fundId: 'general' }); d3.bankAccounts[0].openingBalance = 100000;
  Calc.syncCarryoverVouchers(d3);
  d3.bankAccounts = d3.bankAccounts.filter(b => b.id !== 'b2');
  assert.equal(Calc.carryoverStatus(d3, 'general').kind, 'mismatch', '削除直後(sync 前)は不一致と判定される');
  Calc.syncCarryoverVouchers(d3);
  assert.equal(Calc.carryoverStatus(d3, 'general').kind, 'linked'); assert.equal(Calc.integrity(d3).ok, true);
});
await test('R2-H1 共有口座(特別会計も同じ普通口座): 繰越の自動伝票は会計区分ごとの前年の次年度繰越金、照合は全会計の合計(連動(合計))', () => {
  const d = Calc.defaultData(); Calc.applyStandardChart(d, 'general');
  d.funds.push({ id: 'f1', name: '積立金', type: 'special' });
  d.accountsChart.push({ id: 'cf1', code: 'z1', side: 'income', fundId: 'f1', categoryId: null, name: '前年度繰越金', active: true, isCarryover: true, order: 900 });
  d.accountsChart.push({ id: 'tf1', code: 'z2', side: 'income', fundId: 'f1', categoryId: null, name: '積立金', active: true, order: 901 });
  d.bankAccounts[0].openingBalance = 0; d.bankAccounts.push({ id: 'b1', name: '普通', kind: 'ordinary', openingBalance: 2000000, memo: '', fundId: 'general' });
  Calc.syncCarryoverVouchers(d);
  const auto = d.entries.find(e => e.auto === 'carryover'); auto.lines[0].amount = 1200000; auto.amount = 1200000;
  d.entries.push({ id: 'm', no: 'V-99', date: '2026-04-01', type: 'income', payment: 'none', receipt: false, desc: '', lines: [{ id: 'l', fundId: 'f1', accountId: 'cf1', detailId: null, amount: 800000, desc: '' }], amount: 800000 });
  assert.equal(Calc.carryoverMode(d), 'shared');
  assert.equal(Calc.carryoverStatus(d, 'general').kind, 'linkedShared'); assert.equal(Calc.carryoverStatus(d, 'f1').kind, 'linkedShared');
  const r = Calc.syncCarryoverVouchers(d); assert.equal(r.shared, true); assert.equal(Calc.voucherTotal(auto), 1200000, '共有モードでは自動伝票を上書きしない');
  d.entries.push({ id: 't', no: 'V-98', date: '2026-06-01', type: 'income', payment: 'bank', bankAccountId: 'b1', receipt: false, desc: '', lines: [{ id: 'l2', fundId: 'f1', accountId: 'tf1', detailId: null, amount: 100000, desc: '' }], amount: 100000 });
  assert.equal(Calc.fundReport(d, 'general').carryover, 1200000); assert.equal(Calc.fundReport(d, 'f1').carryover, 900000); assert.equal(Calc.integrity(d).ok, true);
  const nd = Calc.rollover(d);
  const autoG = nd.entries.find(e => e.auto === 'carryover' && e.autoFundId === 'general'), autoF = nd.entries.find(e => e.auto === 'carryover' && e.autoFundId === 'f1');
  assert.equal(Calc.voucherTotal(autoG), 1200000); assert.equal(Calc.voucherTotal(autoF), 900000, '特別会計の繰越金が 0 にならず会計区分ごとに正しい');
  assert.equal(Calc.integrity(nd).ok, true);
  for (const f of nd.funds) assert.equal(Calc.carryoverStatus(nd, f.id).kind, 'linkedShared', f.name);
  assert.equal(Calc.carryoverAggregate(nd).ok, true);
  // 口座タブと同じ判定: 合計がずれれば不一致(合計)
  nd.bankAccounts.find(b => b.id === 'b1').openingBalance += 5;
  assert.equal(Calc.carryoverStatus(nd, 'f1').kind, 'sharedMismatch');
});
await test('R2-H1 旧帳簿(繰越先未設定・特別会計あり): 繰越後も会計区分ごとの額が前年の rep.carryover と一致', () => {
  const v2 = { app: { name: 'pta-kaikei' }, schemaVersion: 2, org: { startDate: '2026-04-01', endDate: '2027-03-31' }, funds: [{ id: 'general', name: '一般', type: 'general' }, { id: 'f1', name: '積立', type: 'special' }],
    accountsChart: [{ id: 'a1', side: 'income', name: '前年度繰越金', fundId: 'general', isCarryover: true }, { id: 'a2', side: 'income', name: '前年度繰越金', fundId: 'f1', isCarryover: true }, { id: 'a3', side: 'expense', name: '事務費', fundId: 'general' }],
    bankAccounts: [{ id: 'b1', name: '普通', kind: 'ordinary', openingBalance: 1200000 }, { id: 'b2', name: '定期', kind: 'fixed', openingBalance: 800000 }],
    entries: [{ id: 'e1', no: 'V-0001', date: '2026-04-01', type: 'income', payment: 'none', lines: [{ id: 'l1', fundId: 'general', accountId: 'a1', amount: 1200000 }] }, { id: 'e2', no: 'V-0002', date: '2026-04-01', type: 'income', payment: 'none', lines: [{ id: 'l2', fundId: 'f1', accountId: 'a2', amount: 800000 }] }, { id: 'e3', no: 'V-0003', date: '2026-05-01', type: 'expense', payment: 'bank', bankAccountId: 'b1', lines: [{ id: 'l3', fundId: 'general', accountId: 'a3', amount: 1000 }] }] };
  const d = Calc.normalize(JSON.parse(JSON.stringify(v2)));
  assert.equal(Calc.carryoverMode(d), 'shared'); assert.equal(Calc.carryoverStatus(d, 'f1').kind, 'linkedShared');
  const nd = Calc.rollover(d);
  const byFund = Object.fromEntries(nd.funds.map(f => [f.id, Calc.voucherTotal(nd.entries.find(e => e.auto === 'carryover' && e.autoFundId === f.id))]));
  assert.deepEqual(byFund, { general: 1199000, f1: 800000 });
  assert.equal(Calc.budgetView(nd, 'f1').income[0].amount, 800000);
  assert.equal(Calc.integrity(nd).ok, true);
});
await test('R2-L1 期待値がマイナス(引継ぎ立替 > 期首残高): 自動伝票を作らず negative で警告', () => {
  const d = Calc.normalize(JSON.parse(JSON.stringify(Sample.build())));
  for (const b of d.bankAccounts) b.openingBalance = 0;
  d.entries = d.entries.filter(e => e.auto !== 'carryover');
  d.entries.forEach(e => { if (e.payment === 'advance') e.carriedOver = true; });
  const r = Calc.syncCarryoverVouchers(d);
  assert.equal(r.created.length, 0); assert.ok(r.negative.length >= 1);
  assert.equal(Calc.carryoverStatus(d, 'general').kind, 'negative');
  assert.equal(d.entries.some(e => e.auto === 'carryover'), false);
});
await test('照合の鮮度: 未照合・35 日超で警告、現金は対象外、照合直後は出ない', () => {
  const { d } = fixture();
  const w0 = Calc.warnings(d).filter(w => w.kind === 'recon');
  assert.equal(w0.length, 1, '普通口座のみ(現金は除外)'); assert.match(w0[0].msg, /一度も/);
  d.reconciliations.push({ id: 'r1', bankAccountId: 'b1', date: '2026-09-30', bankBalance: 0, bookBalance: 0, diff: 0 });
  assert.equal(Calc.reconStatus(d, d.bankAccounts[0], '2026-10-10').stale, false);
  assert.equal(Calc.reconStatus(d, d.bankAccounts[0], '2026-11-20').stale, true);
  assert.equal(Calc.reconStatus(d, d.bankAccounts[0], '2026-11-20').daysAgo, 51);
  d.settings.reconWarnDays = 90;
  assert.equal(Calc.reconStatus(d, d.bankAccounts[0], '2026-11-20').stale, false);
  assert.equal(Calc.reconStatus(d, d.bankAccounts[1], '2027-03-01').stale, false, '現金は対象外');
});
await test('normalize: 欠けたフィールドを既定値で補う', () => {
  const d = Calc.normalize({ org: { name: 'x' }, entries: [{ id: 'a', amount: '1,000' }] });
  assert.equal(d.entries[0].amount, 1000);
  assert.equal(d.funds[0].id, 'general');
  assert.ok(Array.isArray(d.advances.settlements));
});
await test('暗号化: PBKDF2(600,000回) + AES-GCM ラウンドトリップ・誤パスワードは失敗・旧 310,000 回のファイルも開ける', async () => {
  assert.equal(PtaCrypto.ITER, 600000);
  const { d } = fixture();
  const legacy = await PtaCrypto.encrypt({ a: 'old' }, 'pw', { iter: 310000 });
  assert.equal(legacy.kdf.iter, 310000);
  const lr = await PtaCrypto.decrypt(legacy, 'pw');
  assert.deepEqual(lr.obj, { a: 'old' }); assert.equal(lr.iter, 310000);
  const relegacy = await PtaCrypto.encryptWithKey(lr.key, lr.salt, { a: 'old2' }, lr.iter);
  assert.equal(relegacy.kdf.iter, 310000);
  assert.deepEqual((await PtaCrypto.decrypt(relegacy, 'pw')).obj, { a: 'old2' });
  await assert.rejects(() => PtaCrypto.decrypt({ encrypted: true, data: 'x', iv: 'x', kdf: { name: 'PBKDF2', salt: 'AAAA', iter: 1 } }, 'pw'), /反復回数/);
  const enc = await PtaCrypto.encrypt(d, 'correct horse');
  assert.equal(enc.encrypted, true);
  assert.equal(enc.kdf.iter, 600000);
  assert.ok(PtaCrypto.isEncrypted(enc));
  assert.equal(JSON.stringify(enc).includes('会費'), false);
  const r = await PtaCrypto.decrypt(enc, 'correct horse');
  assert.deepEqual(r.obj, JSON.parse(JSON.stringify(d)));
  await assert.rejects(() => PtaCrypto.decrypt(enc, 'wrong'), /パスワードが違います/);
  // 導出済み鍵での再暗号化(自動保存経路)
  const enc2 = await PtaCrypto.encryptWithKey(r.key, r.salt, { a: 1 });
  assert.notEqual(enc2.iv, enc.iv);
  assert.deepEqual((await PtaCrypto.decrypt(enc2, 'correct horse')).obj, { a: 1 });
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
