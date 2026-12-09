/*
PTA会計帳簿 (pta-kaikei)  https://pta-daredemo-kaikei.github.io/pta-kaikei/

MIT License

Copyright (c) 2026 PTA Kaikei Project

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
/* PTA会計帳簿 — Google Apps Script(スプレッドシートにバインド)。
 * アプリ本体(Index.html)を HtmlService で配信し、帳簿データは「このスプレッドシート自身」の非表示シート `_data` に JSON として保存する。
 * (ドライブ全体の権限を要求しないため。必要なスコープは spreadsheets.currentonly / userinfo.email / script.container.ui の 3 つ)
 * すべてアクセス者自身の権限で動く(executeAs: USER_ACCESSING)ので、スプレッドシートを共有されていない人は開けない。
 * build.py が /*==CALC==*\/ の位置に calc.js(純粋関数)を埋め込む。
 */
/*== calc.js (embedded by build.py) ==*/
/* calc.js — 純粋関数(集計・残高・予算・繰越)。ブラウザと Node の両方から使う。DOM に触らない。 */
var Calc = (function () {
  'use strict';

  const APP_VERSION = '1.4.0';
  const OFFICIAL_URL = 'https://pta-daredemo-kaikei.github.io/pta-kaikei/';   // 正規の配布元
  const AUTHOR_NAME = 'PTA Kaikei Project';   // build.py が AUTHOR_NAME 定数で置換する(表示名の一本化)
  const SCHEMA_VERSION = 2;   // 2: 伝票+明細行(lines)

  // ---------- 基本ユーティリティ ----------
  function uid(prefix) {
    const s = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    return (prefix || 'x') + '_' + s;
  }
  // 金額文字列の解釈: 全角→半角、カンマ・円・¥・空白を除去、△▲−-はマイナス、小数は切り捨て(truncated=true)。
  // 解釈できなければ value=NaN(呼び出し側でエラー表示する)。
  function parseAmount(v) {
    if (v === null || v === undefined) return { value: NaN, truncated: false, empty: true };
    if (typeof v === 'number') return { value: isFinite(v) ? Math.trunc(v) : NaN, truncated: isFinite(v) && v !== Math.trunc(v), empty: false };
    let s = String(v).replace(/[０-９．，－]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    s = s.trim().replace(/[,，、円¥￥]/g, '');   // 内部の空白は残す→「100 200」は不正扱い
    if (s === '') return { value: NaN, truncated: false, empty: true };
    let neg = false;
    if (/^[△▲−－\-]/.test(s)) { neg = true; s = s.slice(1); }
    if (!/^\d+(\.\d+)?$/.test(s)) return { value: NaN, truncated: false, empty: false };
    const num = Number(s);
    if (!isFinite(num) || num > Number.MAX_SAFE_INTEGER) return { value: NaN, truncated: false, empty: false };
    let n = Math.trunc(num);
    if (neg) n = -n;
    if (n === 0) n = 0;                       // 「-0」は 0 に正規化
    // 小数点を含んだ入力は、値が変わらなくても必ず通知する(「1.000」→1 円の取り違え防止)
    return { value: n, truncated: s.includes('.'), empty: false };
  }
  // 内部用: 解釈できない値は 0 として扱う(保存済みデータの集計に使う)
  function toInt(v) {
    const r = parseAmount(v);
    return isNaN(r.value) ? 0 : r.value;
  }
  function fmt(n, negStyle) {
    n = toInt(n);
    if (n < 0) {
      const s = Math.abs(n).toLocaleString('ja-JP');
      return (negStyle === '△' ? '△' : '-') + s;
    }
    return n.toLocaleString('ja-JP');
  }
  function sum(arr, f) {
    let t = 0;
    for (const x of arr) t += toInt(f ? f(x) : x);
    return t;
  }
  function byId(arr, id) {
    return (arr || []).find(x => x.id === id) || null;
  }
  function sortByOrder(arr) {
    return (arr || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  }
  function todayStr(d) {
    d = d || new Date();
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function addYears(dateStr, n) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return String(y + n) + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  // 和暦(令和のみ対応。2019-05-01 以降)
  function wareki(dateStr) {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    if (y > 2019 || (y === 2019 && m >= 5)) {
      const ry = y - 2018;
      return '令和' + (ry === 1 ? '元' : ry) + '年' + m + '月' + d + '日';
    }
    return y + '年' + m + '月' + d + '日';
  }
  function warekiFiscalYear(startDate) {
    if (!startDate) return '';
    const y = Number(startDate.slice(0, 4));
    if (y >= 2019) return '令和' + (y - 2018 === 1 ? '元' : y - 2018) + '年度';
    return y + '年度';
  }
  // 年度表示を開始日から再生成。以前の表示が和暦なら和暦、それ以外は西暦
  function fiscalYearLabelFor(startDate, prevLabel) {
    if (/令和|平成/.test(prevLabel || '')) return warekiFiscalYear(startDate);
    return startDate.slice(0, 4) + '年度';
  }
  function isAutoFiscalLabel(label) { return /^(\d{4}年度|令和(\d+|元)年度)$/.test(label || ''); }
  function fiscalLabel(org) {
    return (org.fiscalYearLabel || '') + (org.startDate ? '(' + warekiFiscalYear(org.startDate) + ')' : '');
  }
  function periodMonths(startDate, endDate) {
    const out = [];
    let [y, m] = startDate.split('-').map(Number);
    const [ey, em] = endDate.split('-').map(Number);
    let guard = 0;
    while ((y < ey || (y === ey && m <= em)) && guard++ < 24) {
      out.push({ key: y + '-' + String(m).padStart(2, '0'), label: m + '月', year: y, month: m });
      m++; if (m > 12) { m = 1; y++; }
    }
    return out;
  }
  function inPeriod(date, org) {
    return date >= org.startDate && date <= org.endDate;
  }

  // ---------- 初期データ ----------
  function defaultData() {
    const now = new Date().toISOString();
    return {
      schemaVersion: SCHEMA_VERSION,
      app: { name: 'pta-kaikei', version: APP_VERSION },
      org: {
        name: '', fiscalYearLabel: '2026年度', startDate: '2026-04-01', endDate: '2027-03-31',
        signers: { accountants: ['', ''], auditors: ['', ''], chair: '' },
        roleNames: { accountants: '会計', auditors: '会計監査', chair: '会長' }
      },
      funds: [{ id: 'general', name: '一般会計', type: 'general' }],
      categories: [],
      accountsChart: [],
      bankAccounts: [{ id: 'cash', name: '現金(手許金)', kind: 'cash', openingBalance: 0, memo: '' }],
      budget: {},
      entries: [],
      advances: { settlements: [] },
      reconciliations: [],
      advancePeople: [],                 // 立替者名簿 [{id, name, affiliation}]
      tombstones: [],                    // 削除したマスタの旧名 [{type, id, name, deletedAt}](不完全な伝票の理由表示に使う)
      prevYear: null,
      settings: { negStyle: '△', paper: 'A4', orient: 'portrait', reconWarnDays: 35 },
      meta: { createdAt: now, updatedAt: now }
    };
  }

  // 標準科目テンプレート(一般会計)
  function standardChart() {
    return {
      categories: [
        { side: 'income', name: '収入' },
        { side: 'expense', name: '活動費' },
        { side: 'expense', name: '運営費' },
        { side: 'expense', name: '児童福祉費' },
        { side: 'expense', name: 'その他' }
      ],
      accounts: [
        { side: 'income', cat: '収入', name: '前年度繰越金', isCarryover: true, defaultNote: '前年度残高' },
        { side: 'income', cat: '収入', name: '会費', defaultNote: '' },
        { side: 'income', cat: '収入', name: '補助金・助成金', defaultNote: '' },
        { side: 'income', cat: '収入', name: '雑収入', defaultNote: '' },
        { side: 'income', cat: '収入', name: '利息', defaultNote: '普通預金利子' },
        { side: 'expense', cat: '活動費', name: '行事費' },
        { side: 'expense', cat: '活動費', name: '広報費' },
        { side: 'expense', cat: '活動費', name: '渉外費' },
        { side: 'expense', cat: '活動費', name: '防犯費' },
        { side: 'expense', cat: '運営費', name: '会議費' },
        { side: 'expense', cat: '運営費', name: '消耗品費' },
        { side: 'expense', cat: '運営費', name: '通信費' },
        { side: 'expense', cat: '運営費', name: '慶弔費' },
        { side: 'expense', cat: '運営費', name: '保険料' },
        { side: 'expense', cat: '運営費', name: '備品費' },
        { side: 'expense', cat: '運営費', name: '雑費' },
        { side: 'expense', cat: '児童福祉費', name: '児童奨励費' },
        { side: 'expense', cat: 'その他', name: '積立金繰出', defaultNote: '特別会計〈収入〉へ' },
        { side: 'expense', cat: 'その他', name: '予備費', isBalancing: true, defaultNote: '突発事項に対応する経費' }
      ]
    };
  }

  function nextCode(data, side) {
    const base = side === 'income' ? 100 : 200;
    let max = base;
    for (const a of data.accountsChart) {
      if (a.side !== side) continue;
      const c = parseInt(a.code, 10);
      if (!isNaN(c) && c > max) max = c;
    }
    return String(max + 1);
  }
  function nextOrder(arr) {
    let max = 0;
    for (const a of arr) if ((a.order || 0) > max) max = a.order;
    return max + 1;
  }

  // 標準科目を fund に投入(既存名があれば重複追加しない)
  function applyStandardChart(data, fundId) {
    const tpl = standardChart();
    const catMap = {};
    for (const c of tpl.categories) {
      let ex = data.categories.find(x => x.side === c.side && x.name === c.name);
      if (!ex) {
        ex = { id: uid('c'), side: c.side, name: c.name, order: nextOrder(data.categories) };
        data.categories.push(ex);
      }
      catMap[c.side + ':' + c.name] = ex.id;
    }
    let added = 0;
    for (const a of tpl.accounts) {
      const ex = data.accountsChart.find(x => x.fundId === fundId && x.side === a.side && x.name === a.name);
      if (ex) continue;
      data.accountsChart.push({
        id: uid('a'), code: nextCode(data, a.side), side: a.side, fundId: fundId,
        categoryId: catMap[a.side + ':' + a.cat], name: a.name, defaultNote: a.defaultNote || '',
        active: true, isBalancing: !!a.isBalancing, isCarryover: !!a.isCarryover,
        order: nextOrder(data.accountsChart)
      });
      added++;
    }
    return added;
  }

  // ---------- 予算 ----------
  function ensureBudget(data, fundId) {
    if (!data.budget[fundId]) data.budget[fundId] = { income: [], expense: [] };
    if (!data.budget[fundId].income) data.budget[fundId].income = [];
    if (!data.budget[fundId].expense) data.budget[fundId].expense = [];
    return data.budget[fundId];
  }
  function detailAmount(d) {
    if (d.qty !== null && d.qty !== undefined && d.qty !== '' && d.unitPrice !== null && d.unitPrice !== undefined && d.unitPrice !== '') {
      const q = Number(d.qty), u = Number(d.unitPrice);
      if (!isFinite(q) || !isFinite(u)) return 0;
      return Math.trunc(q * u);
    }
    return toInt(d.amount);
  }
  // 内訳があれば内訳合計、なければ直接金額
  function lineAmount(line) {
    if (line.details && line.details.length) return sum(line.details, detailAmount);
    return toInt(line.amount);
  }
  // 予算表の表示用ビュー。差額調整科目(予備費)の金額を自動計算して返す
  function budgetView(data, fundId) {
    const b = ensureBudget(data, fundId);
    const mk = (side) => b[side].map(line => {
      const acc = byId(data.accountsChart, line.accountId);
      return {
        line, account: acc, category: acc ? byId(data.categories, acc.categoryId) : null,
        amount: lineAmount(line), isBalancing: !!(acc && acc.isBalancing), hasDetails: !!(line.details && line.details.length)
      };
    });
    const income = mk('income');
    const expense = mk('expense');
    const incomeTotal = sum(income, r => r.amount);
    const balRow = expense.find(r => r.isBalancing);
    let balancingNegative = false;
    if (balRow) {
      const others = sum(expense.filter(r => !r.isBalancing), r => r.amount);
      let v = incomeTotal - others;
      if (v < 0) { balancingNegative = true; }
      balRow.amount = v;
      balRow.auto = true;
    }
    const expenseTotal = sum(expense, r => r.amount);
    return {
      income, expense, incomeTotal, expenseTotal, diff: incomeTotal - expenseTotal,
      hasBalancing: !!balRow, balancingNegative
    };
  }
  function budgetAmountOf(data, fundId, accountId) {
    const v = budgetView(data, fundId);
    const r = v.income.concat(v.expense).find(x => x.line.accountId === accountId);
    return r ? r.amount : null;
  }

  // ---------- 伝票(Voucher)と明細行 ----------
  // 伝票 = 1 回の登録(通帳の 1 行)。収入・支出は明細行 lines(会計区分・科目・内訳・金額)を複数持てる。
  // 振替・立替精算の伝票は行を持たず、金額はヘッダ amount に持つ。
  // 旧形式(ヘッダに accountId/amount を直接持つ)もそのまま読めるよう linesOf で吸収する。
  function linesOf(e) {
    if (Array.isArray(e.lines)) return e.lines;
    if ((e.type === 'income' || e.type === 'expense') && e.accountId) {
      return [{ id: (e.id || 'e') + '_l1', fundId: e.fundId || 'general', accountId: e.accountId, detailId: e.detailId || null, amount: toInt(e.amount), desc: '' }];
    }
    return [];
  }
  // 伝票合計(口座残高・精算・振替はこの金額で動く)
  function voucherTotal(e) {
    if (e.type === 'income' || e.type === 'expense') {
      const ls = linesOf(e);
      if (ls.length) return sum(ls, l => l.amount);
    }
    return toInt(e.amount);
  }
  // 旧 Entry(単一科目)を伝票形式へ移行(データを直接変更)
  function migrateEntry(e) {
    if (!Array.isArray(e.lines)) {
      e.lines = linesOf(e).map(l => Object.assign({}, l, { id: uid('l') }));
      delete e.accountId; delete e.detailId; delete e.fundId;
    }
    for (const l of e.lines) { l.amount = toInt(l.amount); if (!l.id) l.id = uid('l'); if (!l.fundId) l.fundId = 'general'; if (l.detailId === undefined) l.detailId = null; if (l.desc === undefined) l.desc = ''; }
    e.amount = voucherTotal(e);
    return e;
  }
  // 年度内の伝票番号 "V-0001"
  function nextVoucherNo(data) {
    let max = 0;
    for (const e of data.entries) { const m = /^V-(\d+)$/.exec(e.no || ''); if (m) max = Math.max(max, Number(m[1])); }
    return 'V-' + String(max + 1).padStart(4, '0');
  }
  // 伝票の科目表示(「行事費 ほか2件」)
  function voucherAccountsLabel(data, e) {
    if (e.type === 'transfer') return bankName(data, e.bankAccountId) + ' → ' + bankName(data, e.toBankAccountId);
    if (e.type === 'settlement') return bankName(data, e.bankAccountId);
    const ls = linesOf(e);
    if (!ls.length) return '(科目なし)';
    const names = Array.from(new Set(ls.map(l => accountName(data, l.accountId))));
    return names[0] + (names.length > 1 ? ' ほか' + (names.length - 1) + '件' : '');
  }
  function detailName(data, detailId) {
    if (!detailId) return '';
    for (const fid in data.budget) for (const side of ['income', 'expense']) for (const l of (data.budget[fid][side] || [])) {
      const dd = (l.details || []).find(x => x.id === detailId); if (dd) return dd.name || '';
    }
    return '';
  }

  // ---------- 記録の集計 ----------
  // 実績(収入・支出)は明細行単位。繰越した未精算立替(carriedOver)は前年度に計上済なので除外。
  function actuals(data) {
    const byAccount = {}, byDetail = {}, byAccountMonth = {};
    for (const e of data.entries) {
      if (e.carriedOver) continue;
      if (e.type !== 'income' && e.type !== 'expense') continue;
      const mk = (e.date || '').slice(0, 7);
      for (const l of linesOf(e)) {
        const amt = toInt(l.amount);
        byAccount[l.accountId] = (byAccount[l.accountId] || 0) + amt;
        if (l.detailId) byDetail[l.detailId] = (byDetail[l.detailId] || 0) + amt;
        if (!byAccountMonth[l.accountId]) byAccountMonth[l.accountId] = {};
        byAccountMonth[l.accountId][mk] = (byAccountMonth[l.accountId][mk] || 0) + amt;
      }
    }
    return { byAccount, byDetail, byAccountMonth };
  }

  // 口座残高(通帳形式の明細つき)
  function bankBalances(data) {
    const out = {};
    for (const b of data.bankAccounts) {
      out[b.id] = { account: b, opening: toInt(b.openingBalance), inflow: 0, outflow: 0, balance: toInt(b.openingBalance), rows: [] };
    }
    const push = (id, e, inAmt, outAmt, desc) => {
      const o = out[id]; if (!o) return;
      o.rows.push({ date: e.date, desc: desc, inAmt, outAmt, entry: e });
    };
    for (const e of data.entries) {
      const amt = voucherTotal(e);
      if (e.type === 'income' && e.payment === 'bank' && e.bankAccountId) push(e.bankAccountId, e, amt, 0, e.desc || voucherAccountsLabel(data, e));
      else if (e.type === 'expense' && e.payment === 'bank' && e.bankAccountId) push(e.bankAccountId, e, 0, amt, e.desc || voucherAccountsLabel(data, e));
      else if (e.type === 'transfer') {
        if (e.bankAccountId) push(e.bankAccountId, e, 0, amt, e.desc || ('振替 → ' + bankName(data, e.toBankAccountId)));
        if (e.toBankAccountId) push(e.toBankAccountId, e, amt, 0, e.desc || ('振替 ← ' + bankName(data, e.bankAccountId)));
      } else if (e.type === 'settlement' && e.bankAccountId) push(e.bankAccountId, e, 0, amt, e.desc || '立替精算');
    }
    for (const id in out) {
      const o = out[id];
      o.rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      let bal = o.opening;
      for (const r of o.rows) { bal += r.inAmt - r.outAmt; r.balance = bal; o.inflow += r.inAmt; o.outflow += r.outAmt; }
      o.balance = bal;
    }
    return out;
  }
  function bankTotal(data) {
    const bb = bankBalances(data);
    let t = 0; for (const id in bb) t += bb[id].balance;
    return t;
  }
  function accountName(data, id) { const a = byId(data.accountsChart, id); return a ? a.name : '(科目なし)'; }
  function bankName(data, id) { const b = byId(data.bankAccounts, id); return b ? b.name : '(口座なし)'; }
  function fundName(data, id) { const f = byId(data.funds, id); return f ? f.name : ''; }

  // 未精算立替(人別)
  function unsettledAdvances(data) {
    const byPerson = {};
    let total = 0, count = 0;
    for (const e of data.entries) {
      if (e.type !== 'expense' || e.payment !== 'advance' || !e.advance) continue;
      if (e.advance.status === 'settled') continue;
      const p = e.advance.person || '(名前なし)';
      if (!byPerson[p]) byPerson[p] = { person: p, count: 0, total: 0, lastDate: '', entries: [] };
      byPerson[p].count++; byPerson[p].total += voucherTotal(e);
      if (e.date > byPerson[p].lastDate) byPerson[p].lastDate = e.date;
      byPerson[p].entries.push(e);
      total += voucherTotal(e); count++;
    }
    return { total, count, byPerson, people: Object.keys(byPerson).length };
  }
  function advancePeople(data) {
    const s = new Set();
    for (const e of data.entries) if (e.payment === 'advance' && e.advance && e.advance.person) s.add(e.advance.person);
    return Array.from(s).sort();
  }

  // ---------- 決算(予算実績対比) ----------
  function fundReport(data, fundId) {
    const bv = budgetView(data, fundId);
    const act = actuals(data);
    const mkRows = (side, rows) => {
      const res = [];
      const seen = new Set();
      let no = 0;
      for (const r of rows) {
        if (!r.account) continue;
        seen.add(r.account.id);
        const actual = act.byAccount[r.account.id] || 0;
        const budget = r.amount;
        const row = {
          no: ++no, account: r.account, category: r.category, budget, actual,
          diff: side === 'income' ? actual - budget : budget - actual,
          note: r.line.note || '', mark: r.line.mark || '', unbudgeted: false,
          details: (r.line.details || []).map(d => ({
            id: d.id, name: d.name, budget: detailAmount(d), actual: act.byDetail[d.id] || 0, note: d.note || ''
          }))
        };
        res.push(row);
      }
      // 予算にない科目で実績があるもの
      for (const a of sortByOrder(data.accountsChart)) {
        if (a.fundId !== fundId || a.side !== side || seen.has(a.id)) continue;
        const actual = act.byAccount[a.id] || 0;
        if (!actual) continue;
        res.push({
          no: ++no, account: a, category: byId(data.categories, a.categoryId), budget: 0, actual,
          diff: side === 'income' ? actual : -actual, note: '(予算外)', mark: '', unbudgeted: true, details: []
        });
      }
      return res;
    };
    const income = mkRows('income', bv.income);
    const expense = mkRows('expense', bv.expense);
    // 科目が削除された(不完全な)伝票の明細行は「未分類」として実績に含める(集計から消えないように)
    const uncl = { income: 0, expense: 0 };
    for (const e of data.entries) {
      if (e.carriedOver || (e.type !== 'income' && e.type !== 'expense')) continue;
      for (const l of linesOf(e)) {
        const fid = byId(data.funds, l.fundId) ? l.fundId : 'general';
        if (fid !== fundId) continue;
        const a = byId(data.accountsChart, l.accountId);
        if (!a || a.side !== e.type) uncl[e.type] += toInt(l.amount);
      }
    }
    for (const side of ['income', 'expense']) {
      if (!uncl[side]) continue;
      const rows = side === 'income' ? income : expense;
      rows.push({ no: rows.length + 1, account: { id: '__unclassified__', name: '未分類(科目が削除された伝票)', side }, category: null, budget: 0, actual: uncl[side], diff: side === 'income' ? uncl[side] : -uncl[side], note: '(要修正)', mark: '', unbudgeted: true, unclassified: true, details: [] });
    }
    const t = rows => ({ budget: sum(rows, r => r.budget), actual: sum(rows, r => r.actual) });
    const it = t(income), et = t(expense);
    return {
      fund: byId(data.funds, fundId), income, expense, incomeTotal: it, expenseTotal: et,
      carryover: it.actual - et.actual,
      overruns: expense.filter(r => r.actual > r.budget && !r.unclassified)
    };
  }

  // ---------- 不完全な伝票(マスタ削除・種別変更で参照が切れたもの) ----------
  function addTombstone(data, type, id, name) {
    data.tombstones = Array.isArray(data.tombstones) ? data.tombstones : [];
    data.tombstones.push({ type, id, name: String(name || ''), deletedAt: new Date().toISOString() });
  }
  function tombstoneName(data, type, id) {
    const t = (data.tombstones || []).find(x => x.type === type && x.id === id);
    return t && t.name ? '(旧名: ' + t.name + ')' : '';
  }
  function detailExists(data, detailId) {
    for (const fid in data.budget) for (const side of ['income', 'expense']) for (const l of (data.budget[fid][side] || [])) if ((l.details || []).some(x => x.id === detailId)) return true;
    return false;
  }
  // 参照が切れている伝票・予算行・精算書・照合記録を列挙する。各要素 {kind, id, date, no, desc, reasons[], reason}
  function incompleteItems(data) {
    const out = [];
    const bankMissing = (id) => !byId(data.bankAccounts, id);
    for (const e of data.entries) {
      const reasons = [];
      if (e.type === 'income' || e.type === 'expense') {
        const ls = linesOf(e);
        if (!ls.length) reasons.push('明細行がありません');
        ls.forEach((l, i) => {
          const p = (i + 1) + ' 行目: ';
          if (!byId(data.funds, l.fundId)) reasons.push(p + '会計区分が削除されました' + tombstoneName(data, 'fund', l.fundId));
          const a = byId(data.accountsChart, l.accountId);
          if (!a) reasons.push(p + (l.accountId ? '科目が削除されました' + tombstoneName(data, 'account', l.accountId) : '科目が未選択です'));
          else {
            if (a.side !== e.type) reasons.push(p + '科目「' + a.name + '」は' + (a.side === 'income' ? '収入' : '支出') + 'の科目です(伝票の種別と合いません)');
            if (a.fundId !== l.fundId) reasons.push(p + '科目「' + a.name + '」は別の会計区分の科目です');
          }
          if (l.detailId && !detailExists(data, l.detailId)) reasons.push(p + '予算の内訳項目が削除されました' + tombstoneName(data, 'detail', l.detailId));
        });
        if (e.payment === 'bank' && bankMissing(e.bankAccountId)) reasons.push('口座が削除されました' + tombstoneName(data, 'bank', e.bankAccountId));
        if (e.payment === 'advance' && e.advance && e.advance.personId && !byId(data.advancePeople || [], e.advance.personId)) reasons.push('立替者が名簿から削除されました' + tombstoneName(data, 'person', e.advance.personId));
      } else if (e.type === 'transfer') {
        if (bankMissing(e.bankAccountId)) reasons.push('出金する口座が削除されました' + tombstoneName(data, 'bank', e.bankAccountId));
        if (bankMissing(e.toBankAccountId)) reasons.push('入金する口座が削除されました' + tombstoneName(data, 'bank', e.toBankAccountId));
      } else if (e.type === 'settlement') {
        if (bankMissing(e.bankAccountId)) reasons.push('精算に使った口座が削除されました' + tombstoneName(data, 'bank', e.bankAccountId));
      }
      if (reasons.length) out.push({ kind: 'voucher', id: e.id, date: e.date, no: e.no || '', desc: e.desc || '', reasons, reason: reasons.join(' / ') });
    }
    for (const fid in data.budget) {
      const fundOk = !!byId(data.funds, fid);
      for (const side of ['income', 'expense']) for (const l of (data.budget[fid][side] || [])) {
        const reasons = [];
        if (!fundOk) reasons.push('会計区分が削除されました' + tombstoneName(data, 'fund', fid));
        const a = byId(data.accountsChart, l.accountId);
        if (!a) reasons.push('科目が削除されました' + tombstoneName(data, 'account', l.accountId));
        else if (a.side !== side) reasons.push('科目「' + a.name + '」の収支が予算の部と合いません');
        if (reasons.length) out.push({ kind: 'budgetLine', id: l.id, fundId: fid, side, date: '', no: '', desc: '予算行 ' + (a ? a.name : tombstoneName(data, 'account', l.accountId) || '(科目なし)'), reasons, reason: reasons.join(' / ') });
      }
    }
    for (const s of data.advances.settlements) {
      const reasons = [];
      const missing = s.entryIds.filter(id => !byId(data.entries, id));
      if (missing.length) reasons.push('含まれる伝票が ' + missing.length + ' 枚削除されました');
      if (s.settledDate && bankMissing(s.settledBankAccountId)) reasons.push('精算した口座が削除されました' + tombstoneName(data, 'bank', s.settledBankAccountId));
      if (reasons.length) out.push({ kind: 'settlement', id: s.id, date: s.createdAt || '', no: 'No.' + s.no, desc: '精算書 ' + s.person, reasons, reason: reasons.join(' / ') });
    }
    for (const r of data.reconciliations) {
      if (bankMissing(r.bankAccountId)) out.push({ kind: 'reconciliation', id: r.id, date: r.date, no: '', desc: '照合記録', reasons: ['口座が削除されました' + tombstoneName(data, 'bank', r.bankAccountId)], reason: '口座が削除されました' + tombstoneName(data, 'bank', r.bankAccountId) });
    }
    return out;
  }
  // 削除前に「何件が参照しているか」を数える(確認ダイアログ用)
  function referenceCount(data, type, id) {
    let n = 0;
    const E = data.entries;
    if (type === 'account') { n += E.filter(e => linesOf(e).some(l => l.accountId === id)).length; for (const fid in data.budget) for (const s of ['income', 'expense']) n += (data.budget[fid][s] || []).filter(l => l.accountId === id).length; }
    else if (type === 'category') n += data.accountsChart.filter(a => a.categoryId === id).length;
    else if (type === 'fund') { n += E.filter(e => linesOf(e).some(l => l.fundId === id)).length; n += data.accountsChart.filter(a => a.fundId === id).length; }
    else if (type === 'bank') { n += E.filter(e => e.bankAccountId === id || e.toBankAccountId === id).length; n += data.reconciliations.filter(r => r.bankAccountId === id).length; }
    else if (type === 'person') { const p = byId(data.advancePeople || [], id); n += E.filter(e => e.advance && (e.advance.personId === id || (p && e.advance.person === p.name))).length; }
    else if (type === 'detail') n += E.filter(e => linesOf(e).some(l => l.detailId === id)).length;
    return n;
  }
  function allCarryover(data) {
    let t = 0;
    for (const f of data.funds) t += fundReport(data, f.id).carryover;
    return t;
  }
  // 整合チェック: 口座残高合計 = 次年度繰越金合計 + 未精算立替
  function integrity(data) {
    const bank = bankTotal(data);
    const carry = allCarryover(data);
    const adv = unsettledAdvances(data).total;
    const diff = bank - (carry + adv);
    return { bankTotal: bank, carryoverTotal: carry, unsettled: adv, expected: carry + adv, diff, ok: diff === 0 };
  }

  // 月次推移(科目×月)
  function monthlyMatrix(data, fundId) {
    const months = periodMonths(data.org.startDate, data.org.endDate);
    const act = actuals(data);
    const rows = [];
    for (const side of ['income', 'expense']) {
      for (const a of sortByOrder(data.accountsChart)) {
        if (a.fundId !== fundId || a.side !== side) continue;
        const m = act.byAccountMonth[a.id] || {};
        const vals = months.map(mo => m[mo.key] || 0);
        const other = Object.keys(m).filter(k => !months.find(mo => mo.key === k)).reduce((s, k) => s + m[k], 0);
        const total = vals.reduce((s, v) => s + v, 0) + other;
        if (!total && !vals.some(v => v)) continue;
        rows.push({ side, account: a, vals, other, total });
      }
    }
    return { months, rows };
  }

  // ---------- 前年度繰越金伝票の自動生成(口座の期首残高と連動) ----------
  // 口座ごとの「繰越先の会計区分」(bankAccounts[].fundId、既定 general)で期首残高を合算し、
  // 会計区分ごとに「口座を動かさない」収入伝票(auto: 'carryover')を 1 枚だけ作る/更新する。
  // 手で入れた繰越金伝票がある会計区分には作らない(二重登録防止)。戻り値で画面に知らせる。
  function carryoverAccountOf(data, fundId) {
    return data.accountsChart.find(a => a.fundId === fundId && a.side === 'income' && a.isCarryover) || data.accountsChart.find(a => a.fundId === fundId && a.side === 'income' && a.name === '前年度繰越金') || null;
  }
  // 会計区分ごとの前年度繰越金の期待値 = その会計区分に紐づく口座の期首残高合計 − 前年度から引き継いだ未精算立替(carriedOver)の明細合計
  // (引き継いだ立替は前年度に支出計上済みで、精算時に口座から出ていくため、期首残高のうちその分は繰越金ではない)
  function carryoverExpected(data, fundId) {
    const opening = sum(data.bankAccounts.filter(b => (b.fundId || 'general') === fundId), b => b.openingBalance);
    let carried = 0;
    for (const e of data.entries) if (e.carriedOver && e.type === 'expense') for (const l of linesOf(e)) if ((byId(data.funds, l.fundId) ? l.fundId : 'general') === fundId) carried += toInt(l.amount);
    return opening - carried;
  }
  function manualCarryoverOf(data, fundId, exceptEntry) {
    return data.entries.find(e => e !== exceptEntry && e.auto !== 'carryover' && e.type === 'income' && e.payment === 'none' && !e.carriedOver && linesOf(e).some(l => { const a = byId(data.accountsChart, l.accountId); return a && a.fundId === fundId && (a.isCarryover || a.name === '前年度繰越金'); })) || null;
  }
  // 繰越金の照合モード: 口座の「繰越先」で会計区分ごとに説明できるなら 'perFund'。
  // 繰越金の伝票がある会計区分に 1 つも口座が紐づいていない(共有口座で管理・旧帳簿で繰越先未設定)なら 'shared' = 全会計の合計で照合する
  function carryoverMode(data) {
    const mapped = new Set(data.bankAccounts.map(b => b.fundId || 'general'));
    for (const f of data.funds) {
      const auto = data.entries.find(e => e.auto === 'carryover' && e.autoFundId === f.id);
      const manual = manualCarryoverOf(data, f.id, auto);
      if ((auto || manual) && !mapped.has(f.id)) return 'shared';
    }
    return 'perFund';
  }
  // 全会計の合計: Σ期首残高 − Σ引継ぎ未精算立替 と Σ繰越金伝票
  function carryoverAggregate(data) {
    const expected = sum(data.funds, f => carryoverExpected(data, f.id));
    const vouchers = data.entries.filter(e => e.type === 'income' && e.payment === 'none' && !e.carriedOver && linesOf(e).some(l => { const a = byId(data.accountsChart, l.accountId); return a && (a.isCarryover || a.name === '前年度繰越金'); }));
    const total = sum(vouchers, e => voucherTotal(e));
    return { expected, total, ok: expected === total, vouchers };
  }
  // 口座タブと smoke が同じ判定を使う: {kind: 'linked'|'mismatch'|'manual'|'manualMismatch'|'duplicate'|'missing'|'noAccount'|'negative'|'none'|'linkedShared'|'sharedMismatch', expected, auto, manual, mode}
  function carryoverStatus(data, fundId) {
    const acc = carryoverAccountOf(data, fundId);
    const mode = carryoverMode(data);
    const expected = carryoverExpected(data, fundId);
    const auto = data.entries.find(e => e.auto === 'carryover' && e.autoFundId === fundId) || null;
    const manual = manualCarryoverOf(data, fundId, auto);
    const opening = sum(data.bankAccounts.filter(b => (b.fundId || 'general') === fundId), b => b.openingBalance);
    const agg = mode === 'shared' ? carryoverAggregate(data) : null;
    let kind;
    if (auto && manual) kind = 'duplicate';
    else if (mode === 'shared') kind = (auto || manual) ? (agg.ok ? 'linkedShared' : 'sharedMismatch') : 'none';
    else if (expected < 0) kind = 'negative';
    else if (auto) kind = voucherTotal(auto) === expected ? 'linked' : 'mismatch';
    else if (manual) kind = voucherTotal(manual) === expected ? 'manual' : 'manualMismatch';
    else if (!opening && !expected) kind = 'none';
    else if (!acc) kind = 'noAccount';
    else kind = 'missing';
    return { kind, mode, expected, opening, auto, manual, acc, autoTotal: auto ? voucherTotal(auto) : null, manualTotal: manual ? voucherTotal(manual) : null, aggregate: agg };
  }
  function syncCarryoverVouchers(data) {
    const res = { created: [], updated: [], removed: [], manual: [], duplicate: [], noAccount: [], negative: [], shared: false };
    // 共有口座/繰越先未設定: 会計区分ごとの金額を口座から決められないので、自動伝票には触らない(合計で照合するだけ)
    if (carryoverMode(data) === 'shared') { res.shared = true; res.aggregate = carryoverAggregate(data); return res; }
    for (const f of data.funds) {
      const carryAcc = carryoverAccountOf(data, f.id);
      const total = carryoverExpected(data, f.id);
      const auto = data.entries.find(e => e.auto === 'carryover' && e.autoFundId === f.id);
      const manual = manualCarryoverOf(data, f.id, auto);
      // 手入力と自動が併存: 自動伝票は消さず・触らず、二重として知らせる(利用者がどちらかを消す)
      if (manual && auto) { res.duplicate.push({ fund: f, auto, manual, total }); continue; }
      if (manual) { res.manual.push({ fund: f, manualTotal: voucherTotal(manual), total, manual }); continue; }
      // 期待値がマイナス(引継ぎ立替が期首残高より大きい)なら作らない・更新しない → 期首残高を確認してもらう
      if (total < 0) { res.negative.push({ fund: f, total }); continue; }
      if (!carryAcc) { if (total) res.noAccount.push({ fund: f, total }); continue; }
      if (!total) { if (auto) { data.entries = data.entries.filter(e => e !== auto); res.removed.push(f); } continue; }
      if (auto) {
        const cur = voucherTotal(auto);
        auto.lines = [{ id: (auto.lines[0] && auto.lines[0].id) || uid('l'), fundId: f.id, accountId: carryAcc.id, detailId: null, amount: total, desc: '' }];
        auto.amount = total; auto.date = data.org.startDate;
        if (cur !== total) res.updated.push({ fund: f, from: cur, to: total });
      } else {
        data.entries.push({ id: uid('e'), no: nextVoucherNo(data), date: data.org.startDate, type: 'income', payment: 'none', bankAccountId: null, toBankAccountId: null, advance: null, receipt: false,
          desc: '前年度繰越金(期首残高と連動)', memo: '口座タブの期首残高から自動作成(引き継いだ未精算立替があればその分を差し引きます)。期首残高を変えると追随します', auto: 'carryover', autoFundId: f.id,
          lines: [{ id: uid('l'), fundId: f.id, accountId: carryAcc.id, detailId: null, amount: total, desc: '' }], amount: total });
        res.created.push({ fund: f, total });
      }
    }
    return res;
  }
  // 口座の照合状況(最終照合日・経過日数・警告対象か)。現金は対象外
  function reconStatus(data, b, today) {
    today = today || todayStr();
    const days = Number((data.settings || {}).reconWarnDays) || 35;
    const last = data.reconciliations.filter(r => r.bankAccountId === b.id).map(r => r.date).sort().pop() || null;
    const active = toInt(b.openingBalance) !== 0 || data.entries.some(e => e.bankAccountId === b.id || e.toBankAccountId === b.id);
    const ref = today < data.org.startDate ? data.org.startDate : today;
    const daysAgo = last ? Math.floor((new Date(ref) - new Date(last)) / 86400000) : Math.floor((new Date(ref) - new Date(data.org.startDate)) / 86400000);
    const stale = b.kind !== 'cash' && active && (!last || daysAgo > days);
    return { last, daysAgo, stale, days };
  }

  // ---------- 警告 ----------
  function warnings(data) {
    const w = [];
    for (const f of data.funds) {
      const bv = budgetView(data, f.id);
      if (bv.income.length + bv.expense.length === 0) continue;
      // 一般会計は収入合計=支出合計が原則。特別会計(積立金等)は残高が残るのが普通なので警告しない
      if (bv.diff !== 0 && f.type === 'general') w.push({ level: 'warn', tab: 'budget', msg: f.name + 'の予算: 収入合計と支出合計が ' + fmt(Math.abs(bv.diff)) + ' 円ずれています' });
      if (bv.balancingNegative) w.push({ level: 'error', tab: 'budget', msg: f.name + 'の予算: 差額調整科目(予備費)がマイナスです。支出が収入を超えています' });
    }
    const bb = bankBalances(data);
    for (const id in bb) if (bb[id].balance < 0) w.push({ level: 'error', tab: 'bank', msg: bb[id].account.name + 'の残高がマイナスです(' + fmt(bb[id].balance) + ' 円)' });
    const ua = unsettledAdvances(data);
    if (ua.count) w.push({ level: 'info', tab: 'advance', msg: '未精算の立替が ' + ua.count + ' 件(' + ua.people + ' 名・' + fmt(ua.total) + ' 円)あります' });
    for (const b of data.bankAccounts) {
      const rs = reconStatus(data, b);
      if (rs.stale) w.push({ level: 'warn', tab: 'bank', kind: 'recon', bankId: b.id, msg: rs.last ? b.name + ' は ' + rs.daysAgo + ' 日間照合していません(最終 ' + rs.last + ')' : b.name + ' はまだ一度も銀行残高と照合していません' });
    }
    for (const f of data.funds) {
      const rep = fundReport(data, f.id);
      for (const r of rep.overruns) w.push({ level: 'warn', tab: 'report', msg: f.name + '「' + r.account.name + '」が予算を ' + fmt(r.actual - r.budget) + ' 円超えています' });
    }
    const ig = integrity(data);
    if (data.entries.length && !ig.ok) w.push({ level: 'warn', tab: 'report', msg: '口座残高合計と次年度繰越金が ' + fmt(Math.abs(ig.diff)) + ' 円合いません(期首残高・前年度繰越金の記録・未記帳を確認)' });
    let outside = 0;
    for (const e of data.entries) if (!inPeriod(e.date, data.org) && !e.carriedOver) outside++;
    if (outside) w.push({ level: 'warn', tab: 'entries', msg: '会計期間外の日付の記録が ' + outside + ' 件あります' });
    const inc = incompleteItems(data);
    if (inc.length) w.push({ level: 'error', tab: 'entries', kind: 'incomplete', count: inc.length, msg: '直す必要がある伝票が ' + inc.length + ' 件あります(例: 消した科目を使っている・種別と科目が合わない)' });
    return w;
  }

  // ---------- 立替精算 ----------
  function nextSettlementNo(data) {
    const y = (data.org.startDate || '2026').slice(0, 4);
    let max = 0;
    for (const s of data.advances.settlements) {
      const m = /^(\d{4})-(\d{3})$/.exec(s.no || '');
      if (m && m[1] === y) max = Math.max(max, Number(m[2]));
    }
    return y + '-' + String(max + 1).padStart(3, '0');
  }
  function settlementTotal(data, s) {
    return sum(s.entryIds.map(id => byId(data.entries, id)).filter(Boolean), e => voucherTotal(e));
  }
  function settlementPeriod(data, s) {
    const es = s.entryIds.map(id => byId(data.entries, id)).filter(Boolean);
    const ds = es.map(e => e.date).sort();
    return { from: ds[0] || '', to: ds[ds.length - 1] || '' };
  }
  // 精算書に含められる立替か(未精算・他の精算書に未所属)。問題なければ null、あれば理由
  function settlementEligibility(data, e, settlementId) {
    if (!e) return '記録が見つかりません';
    if (e.type !== 'expense' || e.payment !== 'advance' || !e.advance) return '「' + (e.desc || e.id) + '」は立替の支出ではありません';
    if (e.advance.status === 'settled') return '「' + (e.desc || e.id) + '」はすでに精算済みです';
    if (e.advance.settlementId && e.advance.settlementId !== settlementId) {
      const other = byId(data.advances.settlements, e.advance.settlementId);
      if (other) return '「' + (e.desc || e.id) + '」は精算書 No.' + other.no + ' に含まれています';
    }
    return null;
  }
  function defaultApprovals(data) {
    const rn = data.org.roleNames || {};
    return [{ role: rn.accountants || '会計', checked: false, date: null }, { role: rn.chair || '会長', checked: false, date: null }];
  }
  // 伝票から見た精算書の扱い: 'none'(精算書なし) / 'single'(1伝票=1精算書。伝票フォームの精算ブロックで扱う) / 'multi'(まとめ精算書。立替タブで扱う)
  function voucherSettlementMode(data, e) {
    if (!e || !e.advance || !e.advance.settlementId) return 'none';
    const s = byId(data.advances.settlements, e.advance.settlementId);
    if (!s) return 'none';
    return (s.entryIds.length === 1 && s.entryIds[0] === e.id) ? 'single' : 'multi';
  }
  function payoutOf(data, s) {
    if (!s) return null;
    return data.entries.find(x => x.type === 'settlement' && (x.id === s.payoutEntryId || x.settlementId === s.id)) || null;
  }
  function removePayout_(data, s) {
    data.entries = data.entries.filter(x => !(x.type === 'settlement' && (x.id === s.payoutEntryId || x.settlementId === s.id)));
    s.settledDate = null; s.settledBankAccountId = null; s.payoutEntryId = null;
  }
  // 伝票フォームの精算ブロックを反映(1伝票=1精算書)。e は data.entries に入っている立替伝票。
  // block = {status:'unsettled'|'settled', settledDate, settledBankAccountId, formIssued, approvals:[{role,checked}]}
  // 精算済 → 精算書を自動作成/更新し、出金伝票(type=settlement)を作成/更新(金額=伝票合計・日付=精算日・口座=精算口座)。
  // 未精算に戻す → 出金伝票を削除し status を戻す(精算書は承認待ちとして残す)。まとめ精算書に属する伝票は扱えない(立替タブで)。
  function applyVoucherSettlement(data, e, block) {
    if (!e || e.type !== 'expense' || e.payment !== 'advance' || !e.advance) throw new Error('立替の支出ではありません');
    if (!byId(data.entries, e.id)) throw new Error('伝票が帳簿に入っていません');
    const mode = voucherSettlementMode(data, e);
    if (mode === 'multi') throw new Error('この立替はまとめ精算書に含まれています。精算は「立替」タブで扱います');
    block = block || {};
    const wantSettled = block.status === 'settled';
    const touched = wantSettled || !!block.formIssued || (block.approvals || []).some(a => a && a.checked);
    let s = mode === 'single' ? byId(data.advances.settlements, e.advance.settlementId) : null;
    if (!s && !touched) return null;
    if (wantSettled) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(block.settledDate || '')) throw new Error('精算日を入力してください');
      if (!byId(data.bankAccounts, block.settledBankAccountId)) throw new Error('精算口座を選んでください');
      if (voucherTotal(e) <= 0) throw new Error('精算金額が 0 円以下です');
    }
    if (!s) {
      const roster = (data.advancePeople || []).find(x => x.name === e.advance.person);
      s = { id: uid('s'), no: nextSettlementNo(data), person: e.advance.person, affiliation: roster ? (roster.affiliation || '') : '', requestDate: todayStr(), entryIds: [e.id], createdAt: todayStr(), period: null, approvals: defaultApprovals(data), settledDate: null, settledBankAccountId: null, payoutEntryId: null, formIssued: false };
      data.advances.settlements.push(s);
      e.advance.settlementId = s.id;
    }
    s.person = e.advance.person;
    { const roster = (data.advancePeople || []).find(x => x.name === e.advance.person || (e.advance.personId && x.id === e.advance.personId)); if (roster && roster.affiliation) s.affiliation = roster.affiliation; }
    s.formIssued = !!block.formIssued;
    if (Array.isArray(block.approvals)) {
      s.approvals = s.approvals.map((a, i) => {
        const b = block.approvals.find(x => x && x.role === a.role) || block.approvals[i];
        if (!b) return a;
        const ch = !!b.checked;
        return { role: a.role, checked: ch, date: ch ? (a.checked && a.date ? a.date : todayStr()) : null };
      });
    }
    s.period = settlementPeriod(data, s);
    if (wantSettled) {
      const p = payoutOf(data, s);
      if (s.settledDate && p) {
        // 精算済のまま編集: 出金伝票を伝票合計・精算日・口座に合わせる
        p.date = block.settledDate; p.bankAccountId = block.settledBankAccountId; p.amount = voucherTotal(e); p.desc = '立替精算 ' + s.person + '(No.' + s.no + ')';
        s.settledDate = block.settledDate; s.settledBankAccountId = block.settledBankAccountId;
        e.advance.status = 'settled'; e.advance.settledDate = block.settledDate; e.advance.settledBankAccountId = block.settledBankAccountId;
      } else {
        if (s.settledDate) removePayout_(data, s);   // 出金伝票が無いのに精算済(取り込み不備)→ 作り直す
        e.advance.status = 'unsettled';
        recordSettlement(data, s.id, block.settledBankAccountId, block.settledDate);
      }
    } else if (s.settledDate || e.advance.status === 'settled') {
      removePayout_(data, s);
      e.advance.status = 'unsettled'; e.advance.settledDate = null; e.advance.settledBankAccountId = null;
    }
    return s;
  }
  // 立替でなくなった/削除する伝票に付いていた 1伝票=1精算書 を片付ける(出金伝票と精算書を消す)。まとめ精算書なら何もしない(false)
  function detachVoucherSettlement(data, e) {
    if (voucherSettlementMode(data, e) !== 'single') return false;
    const s = byId(data.advances.settlements, e.advance.settlementId);
    removePayout_(data, s);
    data.advances.settlements = data.advances.settlements.filter(x => x !== s);
    e.advance.settlementId = null; e.advance.status = 'unsettled'; e.advance.settledDate = null; e.advance.settledBankAccountId = null;
    return true;
  }
  // 精算を記録: 口座から立替者への出金 1 件を生成し、該当行を精算済にする(データを直接変更)
  function recordSettlement(data, settlementId, bankAccountId, date) {
    const s = byId(data.advances.settlements, settlementId);
    if (!s) throw new Error('精算書が見つかりません');
    if (s.settledDate) throw new Error('この精算書はすでに精算済みです');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new Error('精算日を入力してください');
    if (!byId(data.bankAccounts, bankAccountId)) throw new Error('支払った口座を選んでください');
    if (!s.entryIds || !s.entryIds.length) throw new Error('精算書に明細がありません');
    for (const id of s.entryIds) {
      const msg = settlementEligibility(data, byId(data.entries, id), s.id);
      if (msg) throw new Error('精算できません: ' + msg);
    }
    const total = settlementTotal(data, s);
    if (total <= 0) throw new Error('精算金額が 0 円以下です');
    const entry = {
      id: uid('e'), no: nextVoucherNo(data), date: date, type: 'settlement', lines: [],
      amount: total, desc: '立替精算 ' + s.person + '(No.' + s.no + ')', payment: 'bank',
      bankAccountId: bankAccountId, toBankAccountId: null, advance: null, receipt: false, memo: '', settlementId: s.id
    };
    data.entries.push(entry);
    for (const id of s.entryIds) {
      const e = byId(data.entries, id);
      if (e && e.advance) { e.advance.status = 'settled'; e.advance.settledDate = date; e.advance.settledBankAccountId = bankAccountId; e.advance.settlementId = s.id; }
    }
    s.settledDate = date; s.settledBankAccountId = bankAccountId; s.payoutEntryId = entry.id;
    return entry;
  }

  // ---------- 年度繰越 ----------
  function rollover(data) {
    const nd = defaultData();
    const bb = bankBalances(data);
    const y = Number(data.org.startDate.slice(0, 4));
    nd.org = JSON.parse(JSON.stringify(data.org));
    nd.org.startDate = addYears(data.org.startDate, 1);
    nd.org.endDate = addYears(data.org.endDate, 1);
    nd.org.fiscalYearLabel = fiscalYearLabelFor(nd.org.startDate, data.org.fiscalYearLabel);
    nd.funds = JSON.parse(JSON.stringify(data.funds));
    nd.categories = JSON.parse(JSON.stringify(data.categories));
    nd.accountsChart = JSON.parse(JSON.stringify(data.accountsChart));
    nd.bankAccounts = data.bankAccounts.map(b => Object.assign({}, b, { openingBalance: bb[b.id] ? bb[b.id].balance : toInt(b.openingBalance) }));
    nd.settings = JSON.parse(JSON.stringify(data.settings || nd.settings));
    // 前年度参照(予算・決算額)
    const prevActuals = actuals(data).byAccount;
    nd.prevYear = { label: data.org.fiscalYearLabel, budget: {}, actuals: prevActuals };
    for (const f of data.funds) {
      const bv = budgetView(data, f.id);
      nd.prevYear.budget[f.id] = {};
      for (const r of bv.income.concat(bv.expense)) if (r.account) nd.prevYear.budget[f.id][r.account.id] = r.amount;
    }
    // 前年度繰越金: 収入予算に自動セット + 期首の記録(口座は動かさない)
    for (const f of data.funds) {
      const rep = fundReport(data, f.id);
      let carryAcc = nd.accountsChart.find(a => a.fundId === f.id && a.side === 'income' && (a.isCarryover || a.name === '前年度繰越金'));
      const b = ensureBudget(nd, f.id);
      if (!carryAcc && rep.carryover !== 0) {
        // 繰越金科目のない会計区分には自動で作る(整合を保つため)
        let cat = nd.categories.find(c => c.side === 'income');
        if (!cat) { cat = { id: uid('c'), side: 'income', name: '収入', order: nextOrder(nd.categories) }; nd.categories.push(cat); }
        carryAcc = { id: uid('a'), code: nextCode(nd, 'income'), side: 'income', fundId: f.id, categoryId: cat.id, name: '前年度繰越金', defaultNote: '前年度残高', active: true, isBalancing: false, isCarryover: true, order: nextOrder(nd.accountsChart) };
        nd.accountsChart.push(carryAcc);
      }
      if (carryAcc) {
        b.income.push({ id: uid('l'), accountId: carryAcc.id, amount: rep.carryover, note: '前年度残高', mark: '', details: [] });
        // 繰越の自動伝票は会計区分ごとの前年の次年度繰越金(収入合計 − 支出合計)。口座の繰越先に依らない(共有口座でも各会計区分に正しく乗る)
        if (rep.carryover !== 0) nd.entries.push({ id: uid('e'), no: nextVoucherNo(nd), date: nd.org.startDate, type: 'income', payment: 'none', bankAccountId: null, toBankAccountId: null, advance: null, receipt: false,
          desc: '前年度繰越金(期首残高と連動)', memo: '年度繰越で自動作成(前年度の次年度繰越金)。口座タブの期首残高と照合します', auto: 'carryover', autoFundId: f.id,
          lines: [{ id: uid('l'), fundId: f.id, accountId: carryAcc.id, detailId: null, amount: rep.carryover, desc: '' }], amount: rep.carryover });
      }
    }
    // 未精算立替を引き継ぐ(前年度に支出計上済 → 実績には含めない)
    for (const e of data.entries) {
      if (e.type === 'expense' && e.payment === 'advance' && e.advance && e.advance.status !== 'settled') {
        const c = migrateEntry(JSON.parse(JSON.stringify(e)));
        c.carriedOver = true;
        c.memo = (c.memo ? c.memo + ' / ' : '') + data.org.fiscalYearLabel + 'からの引継ぎ';
        nd.entries.push(c);
      }
    }
    // 未精算の精算書(作成済み・精算前)も引き継ぐ
    for (const s of data.advances.settlements) {
      if (s.settledDate) continue;
      if (!s.entryIds.every(id => nd.entries.some(e => e.id === id))) continue;
      nd.advances.settlements.push(JSON.parse(JSON.stringify(s)));
    }
    return nd;
  }
  // v1.2 以前の帳簿: 特別会計があるのに口座の繰越先が全部 general のままだと繰越金が合わない → 読込時の案内に使う
  function needsFundMapping(data) {
    if (data.funds.length < 2) return false;
    if (data.bankAccounts.some(b => (b.fundId || 'general') !== 'general')) return false;
    return data.funds.some(f => f.type === 'special' && (manualCarryoverOf(data, f.id, null) || data.entries.some(e => e.auto === 'carryover' && e.autoFundId === f.id) || carryoverAccountOf(data, f.id)));
  }

  // 前年度予算のコピー(prevYear or 他帳簿データから)
  function copyBudgetFrom(data, src) {
    // src: 帳簿データ(entries 等を含む)または prevYear 形式
    let added = 0;
    for (const f of data.funds) {
      const b = ensureBudget(data, f.id);
      if (src.budget && src.budget[f.id] && Array.isArray(src.budget[f.id].income)) {
        // 帳簿形式
        for (const side of ['income', 'expense']) {
          for (const line of src.budget[f.id][side]) {
            if (!byId(data.accountsChart, line.accountId)) continue;
            if (b[side].find(l => l.accountId === line.accountId)) continue;
            const c = JSON.parse(JSON.stringify(line)); c.id = uid('l');
            for (const d of (c.details || [])) d.id = uid('d');
            b[side].push(c); added++;
          }
        }
      } else if (src.budget && src.budget[f.id]) {
        // prevYear 形式 {accountId: amount}
        for (const accId in src.budget[f.id]) {
          const acc = byId(data.accountsChart, accId); if (!acc) continue;
          if (b[acc.side].find(l => l.accountId === accId)) continue;
          b[acc.side].push({ id: uid('l'), accountId: accId, amount: src.budget[f.id][accId], note: acc.defaultNote || '', mark: '', details: [] });
          added++;
        }
      }
    }
    return added;
  }

  // ---------- CSV ----------
  function csvEscape(v) {
    let s = v === null || v === undefined ? '' : String(v);
    // 表計算ソフトが数式と解釈する先頭文字(= + - @ タブ)は、数値でなければ ' を前置して無害化
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+$/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function entriesCSV(data, entries) {
    const typeLabel = { income: '収入', expense: '支出', transfer: '振替', settlement: '立替精算' };
    const payLabel = { bank: '口座', advance: '立替', none: '口座を動かさない' };
    // 1 行 = 伝票の明細行(振替・立替精算は伝票 1 行)。伝票合計は各行に併記
    const head = ['日付', '伝票No', '種別', '会計区分', '科目', '内訳', '金額', '行摘要', '伝票摘要', '伝票合計', '支払手段', '口座', '相手口座', '立替者', '精算状況', '精算日', '領収書', 'メモ'];
    const rows = [head.join(',')];
    for (const e of entries) {
      const common = (fund, acc, det, amt, ldesc) => [
        e.date, e.no || '', typeLabel[e.type] || e.type, fund, acc, det, amt, ldesc, e.desc || '', voucherTotal(e),
        payLabel[e.payment] || '', bankName(data, e.bankAccountId) === '(口座なし)' ? '' : bankName(data, e.bankAccountId),
        e.toBankAccountId ? bankName(data, e.toBankAccountId) : '', e.advance ? e.advance.person : '',
        e.advance ? (e.advance.status === 'settled' ? '精算済' : '未精算') : '', e.advance ? (e.advance.settledDate || '') : '',
        e.receipt ? '有' : '', e.memo || ''
      ].map(csvEscape).join(',');
      const ls = (e.type === 'income' || e.type === 'expense') ? linesOf(e) : [];
      if (ls.length) for (const l of ls) rows.push(common(fundName(data, l.fundId), accountName(data, l.accountId), detailName(data, l.detailId), toInt(l.amount), l.desc || ''));
      else rows.push(common('', '', '', voucherTotal(e), ''));
    }
    return '﻿' + rows.join('\r\n');
  }

  // ---------- 検証(読込時) ----------
  // 読込前の形式検査(この帳簿ソフトのファイルか・新しすぎる版でないか)
  function validateLedger(obj) {
    if (!obj || typeof obj !== 'object') return 'この帳簿ソフトのファイルではないようです';
    if (!obj.app || obj.app.name !== 'pta-kaikei') return 'この帳簿ソフトのファイルではないようです(app 情報がありません)';
    if (typeof obj.schemaVersion !== 'number') return '帳簿ファイルの形式情報(schemaVersion)がありません';
    if (obj.schemaVersion > SCHEMA_VERSION) return 'この帳簿ファイルは新しい版(形式 ' + obj.schemaVersion + ')で作られています。ソフトを最新にしてください';
    return null;
  }
  function isSafePhoto(p) { return typeof p === 'string' && /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(p); }
  // 読み込んだ JSON の信頼境界: プロトタイプ汚染につながるキーを再帰的に除去
  function stripDangerousKeys(v, depth) {
    depth = depth || 0;
    if (depth > 50 || v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = stripDangerousKeys(v[i], depth + 1); return v; }
    const out = {};
    for (const k of Object.keys(v)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = stripDangerousKeys(v[k], depth + 1);
    }
    return out;
  }
  const str = (v) => (v === null || v === undefined) ? '' : (typeof v === 'object' ? '' : String(v));
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  function normalize(data) {
    data = stripDangerousKeys(data && typeof data === 'object' && !Array.isArray(data) ? data : {});
    const d = Object.assign(defaultData(), data);
    d.org = Object.assign(defaultData().org, d.org || {});
    d.org.signers = Object.assign({ accountants: ['', ''], auditors: ['', ''], chair: '' }, d.org.signers || {});
    d.org.roleNames = Object.assign({ accountants: '会計', auditors: '会計監査', chair: '会長' }, d.org.roleNames || {});
    d.settings = Object.assign(defaultData().settings, d.settings || {});
    d.funds = Array.isArray(d.funds) && d.funds.length ? d.funds : defaultData().funds;
    d.categories = Array.isArray(d.categories) ? d.categories : [];
    d.accountsChart = Array.isArray(d.accountsChart) ? d.accountsChart : [];
    d.bankAccounts = Array.isArray(d.bankAccounts) && d.bankAccounts.length ? d.bankAccounts : defaultData().bankAccounts;
    d.budget = d.budget && typeof d.budget === 'object' ? d.budget : {};
    d.entries = Array.isArray(d.entries) ? d.entries : [];
    d.advances = d.advances && Array.isArray(d.advances.settlements) ? d.advances : { settlements: [] };
    d.reconciliations = Array.isArray(d.reconciliations) ? d.reconciliations : [];
    d.advancePeople = (Array.isArray(d.advancePeople) ? d.advancePeople : []).filter(x => x && typeof x === 'object').map(p => Object.assign(p, { id: str(p.id) || uid('p'), name: str(p.name), affiliation: str(p.affiliation) }));
    d.tombstones = (Array.isArray(d.tombstones) ? d.tombstones : []).filter(x => x && typeof x === 'object').map(t => ({ type: str(t.type), id: str(t.id), name: str(t.name), deletedAt: str(t.deletedAt) }));
    // 配列要素レベルの型正規化(文字列は文字列に、金額は整数に、オブジェクト以外は捨てる)
    d.funds = d.funds.filter(x => x && typeof x === 'object').map(f => Object.assign(f, { id: str(f.id), name: str(f.name), type: f.type === 'special' ? 'special' : 'general' }));
    if (!d.funds.length) d.funds = defaultData().funds;
    d.categories = d.categories.filter(x => x && typeof x === 'object').map(c => Object.assign(c, { id: str(c.id), name: str(c.name), side: c.side === 'income' ? 'income' : 'expense', order: Number(c.order) || 0 }));
    d.accountsChart = d.accountsChart.filter(x => x && typeof x === 'object').map(a => Object.assign(a, { id: str(a.id), code: str(a.code), name: str(a.name), side: a.side === 'income' ? 'income' : 'expense', fundId: str(a.fundId) || 'general', categoryId: a.categoryId ? str(a.categoryId) : null, defaultNote: str(a.defaultNote), active: a.active !== false, isBalancing: !!a.isBalancing, isCarryover: !!a.isCarryover, order: Number(a.order) || 0 }));
    d.bankAccounts = d.bankAccounts.filter(x => x && typeof x === 'object').map(b => Object.assign(b, { id: str(b.id), name: str(b.name), kind: ['ordinary', 'fixed', 'cash'].includes(b.kind) ? b.kind : 'ordinary', memo: str(b.memo), fundId: str(b.fundId) || 'general' }));
    if (!d.bankAccounts.length) d.bankAccounts = defaultData().bankAccounts;
    d.entries = d.entries.filter(x => x && typeof x === 'object').map(e => {
      Object.assign(e, { id: str(e.id), no: str(e.no), date: str(e.date), desc: str(e.desc), memo: str(e.memo), type: ['income', 'expense', 'transfer', 'settlement'].includes(e.type) ? e.type : 'expense', payment: ['bank', 'advance', 'none'].includes(e.payment) ? e.payment : 'bank', bankAccountId: e.bankAccountId ? str(e.bankAccountId) : null, toBankAccountId: e.toBankAccountId ? str(e.toBankAccountId) : null, receipt: e.receipt !== false, auto: e.auto ? str(e.auto) : undefined, autoFundId: e.autoFundId ? str(e.autoFundId) : undefined });
      if (e.advance && typeof e.advance === 'object') e.advance = Object.assign(obj(e.advance), { person: str(e.advance.person), status: e.advance.status === 'settled' ? 'settled' : 'unsettled', settledDate: e.advance.settledDate ? str(e.advance.settledDate) : null, settledBankAccountId: e.advance.settledBankAccountId ? str(e.advance.settledBankAccountId) : null, settlementId: e.advance.settlementId ? str(e.advance.settlementId) : null, personId: e.advance.personId ? str(e.advance.personId) : null });
      else e.advance = null;
      if (Array.isArray(e.lines)) e.lines = e.lines.filter(l => l && typeof l === 'object').map(l => Object.assign(l, { id: str(l.id), fundId: str(l.fundId) || 'general', accountId: str(l.accountId), detailId: l.detailId ? str(l.detailId) : null, desc: str(l.desc) }));
      return e;
    });
    d.advances.settlements = d.advances.settlements.filter(x => x && typeof x === 'object').map(s => Object.assign(s, { id: str(s.id), no: str(s.no), person: str(s.person), entryIds: Array.isArray(s.entryIds) ? s.entryIds.map(str) : [], approvals: Array.isArray(s.approvals) ? s.approvals.filter(a => a && typeof a === 'object').map(a => ({ role: str(a.role), checked: !!a.checked, date: a.date ? str(a.date) : null })) : [], settledDate: s.settledDate ? str(s.settledDate) : null, settledBankAccountId: s.settledBankAccountId ? str(s.settledBankAccountId) : null, payoutEntryId: s.payoutEntryId ? str(s.payoutEntryId) : null, formIssued: !!s.formIssued, requestDate: str(s.requestDate) || str(s.createdAt), affiliation: str(s.affiliation) }));
    d.reconciliations = d.reconciliations.filter(x => x && typeof x === 'object').map(r => Object.assign(r, { id: str(r.id), bankAccountId: str(r.bankAccountId), date: str(r.date), bankBalance: toInt(r.bankBalance), bookBalance: toInt(r.bookBalance), diff: toInt(r.diff), memo: str(r.memo) }));
    d.org.name = str(d.org.name); d.org.fiscalYearLabel = str(d.org.fiscalYearLabel); d.org.startDate = str(d.org.startDate) || '2026-04-01'; d.org.endDate = str(d.org.endDate) || '2027-03-31';
    d.meta = Object.assign({ createdAt: '', updatedAt: '' }, obj(d.meta));
    // v1(単一科目の記録)→ v2(伝票+明細行)へ移行。伝票番号がなければ日付順に採番
    for (const e of d.entries) migrateEntry(e);
    const noNo = d.entries.filter(e => !e.no).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    for (const e of noNo) e.no = nextVoucherNo(d);
    d.schemaVersion = SCHEMA_VERSION;
    for (const b of d.bankAccounts) b.openingBalance = toInt(b.openingBalance);
    // 存在しない精算書を指す settlementId(孤立)は外す(未精算のものだけ)
    for (const e of d.entries) {
      if (e.advance && e.advance.settlementId && e.advance.status !== 'settled' && !byId(d.advances.settlements, e.advance.settlementId)) e.advance.settlementId = null;
    }
    // 写真は data:image/ のみ受け付ける(外部 URL 等は通信を起こすので捨てる)
    for (const r of d.reconciliations) if (r.photo && !isSafePhoto(r.photo)) { r.photo = null; r.photoRejected = true; }
    if (!d.org.fiscalYearLabel) d.org.fiscalYearLabel = fiscalYearLabelFor(d.org.startDate, '');
    return d;
  }

  return {
    APP_VERSION, OFFICIAL_URL, AUTHOR_NAME, syncCarryoverVouchers, carryoverAccountOf, carryoverExpected, carryoverStatus, carryoverMode, carryoverAggregate, manualCarryoverOf, needsFundMapping, reconStatus, addTombstone, tombstoneName, detailExists, incompleteItems, referenceCount, uid, parseAmount, toInt, fmt, sum, byId, sortByOrder, todayStr, addYears, wareki, warekiFiscalYear, fiscalYearLabelFor, isAutoFiscalLabel, fiscalLabel,
    settlementEligibility, validateLedger, isSafePhoto,
    periodMonths, inPeriod, defaultData, standardChart, applyStandardChart, nextCode, nextOrder,
    ensureBudget, detailAmount, lineAmount, budgetView, budgetAmountOf,
    SCHEMA_VERSION, linesOf, voucherTotal, migrateEntry, nextVoucherNo, voucherAccountsLabel, detailName,
    actuals, bankBalances, bankTotal, accountName, bankName, fundName, unsettledAdvances, advancePeople,
    fundReport, allCarryover, integrity, monthlyMatrix, warnings,
    nextSettlementNo, settlementTotal, settlementPeriod, recordSettlement, defaultApprovals, voucherSettlementMode, payoutOf, applyVoucherSettlement, detachVoucherSettlement,
    rollover, copyBudgetFrom, entriesCSV, normalize
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Calc;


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
