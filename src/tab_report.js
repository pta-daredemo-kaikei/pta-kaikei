/* tab_report.js — 予算実績対比(決算)・整合チェック・月次推移 */
var TabReport = (function () {
  'use strict';
  const { el, fmt, yen, App } = UI;
  let fundId = 'general';
  const openRows = new Set();

  function render(main) {
    const d = Store.data;
    if (!d.funds.find(f => f.id === fundId)) fundId = d.funds[0].id;
    const rep = Calc.fundReport(d, fundId);
    const ig = Calc.integrity(d);

    main.appendChild(el('div.panel', [
      el('div.panel-head', [
        el('div.row', [el('h2', '予算実績対比(決算)'), el('div.subtabs', { style: { margin: 0 } }, d.funds.map(f => el('button.btn.small' + (f.id === fundId ? '.on' : ''), { type: 'button', onClick: () => { fundId = f.id; App.refresh(); } }, f.name)))]),
        el('button.btn.small', { type: 'button', onClick: () => App.show('print', { doc: 'report' }) }, '決算報告書を印刷')
      ]),
      el('div.cards', [
        el('div.card', [el('div.label', '収入合計(予算 / 実績)'), el('div.value', [yen(rep.incomeTotal.actual), el('small', '円')]), el('div.sub', '予算 ' + fmt(rep.incomeTotal.budget) + ' 円')]),
        el('div.card', [el('div.label', '支出合計(予算 / 実績)'), el('div.value', [yen(rep.expenseTotal.actual), el('small', '円')]), el('div.sub', '予算 ' + fmt(rep.expenseTotal.budget) + ' 円 ・ 執行率 ' + (rep.expenseTotal.budget ? Math.round(rep.expenseTotal.actual / rep.expenseTotal.budget * 1000) / 10 + '%' : '—'))]),
        el('div.card.accent', [el('div.label', rep.fund.name + ' 次年度繰越金(収入合計 − 支出合計)'), el('div.value', [yen(rep.carryover), el('small', '円')])])
      ])
    ]));

    // 整合チェック
    main.appendChild(el('div.panel', [
      el('div.panel-head', [el('h3', '整合チェック(全会計)'), UI.badge(ig.ok ? '一致' : '不一致', ig.ok ? 'ok' : 'error')]),
      el('div.tbl-wrap', el('table.tbl.compact', { style: { maxWidth: '640px' } }, [
        el('tbody', [
          el('tr', [el('td', '口座残高合計(現金を含む)'), el('td.num', fmt(ig.bankTotal))]),
          el('tr', [el('td', '次年度繰越金の合計(全会計の 収入合計 − 支出合計)'), el('td.num', fmt(ig.carryoverTotal))]),
          el('tr', [el('td', '＋ 未精算の立替(支出に計上済みだが、まだ口座から出ていないお金)'), el('td.num', fmt(ig.unsettled))]),
          el('tr.total', [el('td', '差額(口座残高 − 繰越金 − 未精算立替)'), el('td.num' + (ig.diff ? '.neg' : ''), fmt(ig.diff))])
        ])
      ])),
      ig.ok ? el('p.muted', { style: { marginTop: '8px' } }, '口座の残高と帳簿上の繰越金が一致しています。') : el('div.note.warn', { style: { marginTop: '8px' } }, ['差額があります。次を確認してください: ', el('ul', { style: { margin: '4px 0 0 16px' } }, [el('li', '口座の期首残高と「前年度繰越金」の記録(口座を動かさない収入)が同じ金額か'), el('li', '通帳にあるのに記帳していない取引(利息・引落し)がないか'), el('li', '立替の精算を記録し忘れていないか'), el('li', '振替(口座間の移動)を収入・支出として二重に入れていないか')])])
    ]));

    // 対比表
    const mkTable = (side, rows, totals) => {
      const isInc = side === 'income';
      const tb = el('tbody');
      for (const r of rows) {
        const open = openRows.has(r.account.id);
        tb.appendChild(el('tr' + (r.unbudgeted ? '.unbudgeted' : ''), { style: r.details.length ? { cursor: 'pointer' } : null, onClick: r.details.length ? () => { if (open) openRows.delete(r.account.id); else openRows.add(r.account.id); App.refresh(); } : null }, [
          el('td.muted', r.category ? r.category.name : ''), el('td.num.muted', String(r.no)),
          el('td', [r.details.length ? el('span', { style: { marginRight: '4px', color: 'var(--ink-3)' } }, open ? '▾' : '▸') : null, r.account.name, r.mark ? el('span.mark', ' ' + r.mark) : null, r.unbudgeted ? [' ', UI.badge('予算外', 'warn')] : null]),
          el('td.num', fmt(r.budget)), el('td.num', fmt(r.actual)),
          el('td.num' + (r.diff < 0 ? '.neg' : ''), fmt(r.diff)), el('td.muted', r.note)
        ]));
        if (open) for (const dt of r.details) tb.appendChild(el('tr.detail', [el('td'), el('td'), el('td.name', dt.name), el('td.num', fmt(dt.budget)), el('td.num', fmt(dt.actual)), el('td.num' + ((isInc ? dt.actual - dt.budget : dt.budget - dt.actual) < 0 ? '.neg' : ''), fmt(isInc ? dt.actual - dt.budget : dt.budget - dt.actual)), el('td.muted', dt.note)]));
      }
      const diff = isInc ? totals.actual - totals.budget : totals.budget - totals.actual;
      tb.appendChild(el('tr.total', [el('td', { colspan: 3 }, '合計'), el('td.num', fmt(totals.budget)), el('td.num', fmt(totals.actual)), el('td.num' + (diff < 0 ? '.neg' : ''), fmt(diff)), el('td')]));
      return el('div.tbl-wrap', el('table.tbl.compact', [el('thead', el('tr', [el('th', '区分'), el('th.num', 'No'), el('th', '項目'), el('th.num', '予算額'), el('th.num', isInc ? '収入額' : '支出額'), el('th.num', isInc ? '差額' : '差引残高'), el('th', '備考')])), tb]));
    };
    main.appendChild(el('div.panel', [el('div.panel-head', el('h3', rep.fund.name + ' − 収入の部 −')), rep.income.length ? mkTable('income', rep.income, rep.incomeTotal) : el('div.empty', '収入の予算・実績がありません')]));
    main.appendChild(el('div.panel', [el('div.panel-head', [el('h3', rep.fund.name + ' − 支出の部 −'), el('span.muted', '内訳のある科目は行をクリックすると展開します')]), rep.expense.length ? mkTable('expense', rep.expense, rep.expenseTotal) : el('div.empty', '支出の予算・実績がありません')]));

    // 月次推移
    const mm = Calc.monthlyMatrix(d, fundId);
    if (mm.rows.length) {
      const tb = el('tbody');
      let lastSide = null;
      const colTotals = mm.months.map(() => ({ income: 0, expense: 0 }));
      for (const r of mm.rows) {
        if (r.side !== lastSide) { tb.appendChild(el('tr.group', el('td', { colspan: mm.months.length + 3 }, r.side === 'income' ? '収入' : '支出'))); lastSide = r.side; }
        r.vals.forEach((v, i) => colTotals[i][r.side] += v);
        tb.appendChild(el('tr', [el('td', r.account.name), ...r.vals.map(v => el('td.num', v ? fmt(v) : el('span.muted', '·'))), el('td.num.muted', r.other ? fmt(r.other) : ''), el('td.num', el('b', fmt(r.total)))]));
      }
      tb.appendChild(el('tr.total', [el('td', '月別 収入−支出'), ...colTotals.map(t => el('td.num' + (t.income - t.expense < 0 ? '.neg' : ''), fmt(t.income - t.expense))), el('td'), el('td.num', fmt(colTotals.reduce((s, t) => s + t.income - t.expense, 0)))]));
      main.appendChild(el('div.panel', [el('div.panel-head', el('h3', '月次推移(科目 × 月)')), el('div.tbl-wrap', el('table.tbl.compact', [el('thead', el('tr', [el('th', '科目'), ...mm.months.map(m => el('th.num', m.label)), el('th.num', '期間外'), el('th.num', '合計')])), tb]))]));
    }
  }

  return { id: 'report', title: '予算実績対比(決算)', render };
})();
