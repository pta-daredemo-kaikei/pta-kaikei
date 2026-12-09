/* tab_budget.js — 予算(ドラッグ&ドロップ・内訳・差額調整) */
var TabBudget = (function () {
  'use strict';
  const { el, select, field, fmt, toast, confirm, App } = UI;
  let fundId = 'general', side = 'expense';
  const openDetails = new Set();

  let highlightLineId = null;
  function render(main, param) {
    const d = Store.data;
    if (param && param.fundId) fundId = param.fundId;
    if (param && param.highlightLine) { highlightLineId = param.highlightLine; param.highlightLine = null; const found = ['income', 'expense'].find(s => (Calc.ensureBudget(d, fundId)[s] || []).some(l => l.id === highlightLineId)); if (found) side = found; }
    if (!d.funds.find(f => f.id === fundId)) fundId = d.funds[0].id;
    const b = Calc.ensureBudget(d, fundId);
    const view = Calc.budgetView(d, fundId);
    const lines = b[side];
    const rows = side === 'income' ? view.income : view.expense;
    const usedIds = new Set(lines.map(l => l.accountId));
    const prev = d.prevYear;

    // ヘッダー(合計)
    const okBal = view.diff === 0;
    main.appendChild(el('div.panel', [
      el('div.panel-head', [
        el('div.row', [el('h2', '予算'), el('div.subtabs', { style: { margin: 0 } }, d.funds.map(f => el('button.btn.small' + (f.id === fundId ? '.on' : ''), { type: 'button', onClick: () => { fundId = f.id; App.refresh(); } }, f.name)))]),
        el('div.row', [
          el('button.btn.small', { type: 'button', onClick: copyPrev }, '前年度の予算をコピー'),
          el('button.btn.small', { type: 'button', onClick: loadPrevFile }, prev ? '前年度ファイルを差し替え' : '前年度の帳簿ファイルを読む(参考列)')
        ])
      ]),
      el('div.budget-totals', [
        el('span.t', ['収入合計', el('b', fmt(view.incomeTotal))]), el('span.t', ['支出合計', el('b', fmt(view.expenseTotal))]),
        el('span.t' + (okBal ? '.ok' : '.bad'), ['差額', el('b', fmt(view.diff))]),
        view.hasBalancing ? UI.badge(view.balancingNegative ? '予備費がマイナス(支出超過)' : '予備費で自動調整中', view.balancingNegative ? 'error' : 'ok') : el('span.muted', '差額調整科目(予備費)は科目マスターの「調整」で指定できます'),
        prev ? UI.badge('参考: ' + prev.label, 'info') : null
      ])
    ]));

    // 左: 科目リスト / 右: 予算表
    const layout = el('div.budget-layout');
    const chartList = el('div.panel.chart-list', [
      el('div.panel-head', [el('h3', '科目'), el('div.btn-group', [
        el('button.btn.small' + (side === 'income' ? '.on' : ''), { type: 'button', onClick: () => { side = 'income'; App.refresh(); } }, '収入'),
        el('button.btn.small' + (side === 'expense' ? '.on' : ''), { type: 'button', onClick: () => { side = 'expense'; App.refresh(); } }, '支出')
      ])]),
      el('p.muted', { style: { fontSize: '12px' } }, '科目を右の予算表へドラッグ、または「＋」で追加')
    ]);
    const accs = Calc.sortByOrder(d.accountsChart.filter(a => a.fundId === fundId && a.side === side && a.active !== false));
    const cats = Calc.sortByOrder(d.categories.filter(c => c.side === side));
    const groups = cats.map(c => ({ cat: c, accs: accs.filter(a => a.categoryId === c.id) })).concat([{ cat: null, accs: accs.filter(a => !cats.find(c => c.id === a.categoryId)) }]);
    if (!accs.length) chartList.appendChild(el('div.empty', ['科目がありません。', el('br'), el('button.btn.small', { type: 'button', onClick: () => App.show('master') }, '科目マスターへ')]));
    for (const g of groups) {
      if (!g.accs.length) continue;
      chartList.appendChild(el('div.cat', g.cat ? g.cat.name : '(区分なし)'));
      for (const a of g.accs) {
        const used = usedIds.has(a.id);
        const item = el('div.chart-item' + (used ? '.used' : ''), { draggable: !used, title: used ? '予算表に入っています' : 'ドラッグして予算表へ' }, [
          el('span.grip', '⋮⋮'), el('span', a.name),
          used ? el('span.pill.add', '追加済') : el('button.btn.small.ghost.add', { type: 'button', onClick: () => addLine(a.id) }, '＋')
        ]);
        item.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', 'acc:' + a.id); e.dataTransfer.effectAllowed = 'copy'; });
        chartList.appendChild(item);
      }
    }
    layout.appendChild(chartList);

    // 予算表
    const tbody = el('tbody');
    const showCat = side === 'expense';
    const colCount = 7 + (showCat ? 1 : 0) + (prev ? 1 : 0);
    rows.forEach((r, idx) => {
      const line = r.line;
      const acc = r.account;
      const open = openDetails.has(line.id);
      const amountCell = r.hasDetails
        ? el('span.num', { title: '内訳合計(自動)' }, [fmt(r.amount), ' ', UI.badge('内訳計', 'accent')])
        : r.isBalancing ? el('span.num', { title: '差額調整(自動)' }, [fmt(r.amount), ' ', UI.badge('自動', 'ok')])
          : (() => { const i = UI.amountInput(line.amount, { style: { width: '120px' } }); i.addEventListener('change', () => { const v = UI.readAmount(i, '予算額'); if (v === null) return; line.amount = v; Store.commit(); App.refresh(); }); return i; })();
      const tr = el('tr' + (!acc || line.id === highlightLineId ? '.invalid-row' : ''), { dataset: { idx } }, [
        el('td.grip', '⋮⋮'),
        showCat ? el('td.muted', r.category ? r.category.name : '') : null,
        el('td.num.muted', String(idx + 1)),
        el('td', acc ? acc.name : el('span.neg', '(削除された科目' + Calc.tombstoneName(d, 'account', line.accountId) + ')　→ この行を外して科目を選び直してください')),
        prev ? (() => {
          // 前年度列: 決算額を優先、予算額は括弧で添える
          const pa = prev.actuals && acc && prev.actuals[acc.id] !== undefined ? prev.actuals[acc.id] : null;
          const pb = prev.budget && prev.budget[fundId] && acc && prev.budget[fundId][acc.id] !== undefined ? prev.budget[fundId][acc.id] : null;
          if (pa === null && pb === null) return el('td.num.muted', '');
          return el('td.num.muted', { title: '前年度 決算額(予算額)' }, [pa !== null ? fmt(pa) : '—', pb !== null ? el('small', ' (' + fmt(pb) + ')') : null]);
        })() : null,
        el('td.num', amountCell),
        el('td', el('input.inline', { type: 'text', value: line.note || '', placeholder: '摘要(どういうことに使うか)', onChange: e => { line.note = e.target.value; Store.commit(); } })),
        el('td', el('input.inline', { type: 'text', value: line.mark || '', placeholder: '', title: '備考記号(※★☆など)', style: { width: '44px' }, maxlength: 3, onChange: e => { line.mark = e.target.value.trim(); Store.commit(); } })),
        el('td.actions', [
          r.isBalancing ? null : el('button.btn.small' + (open ? '.on' : ''), { type: 'button', onClick: () => { if (open) openDetails.delete(line.id); else openDetails.add(line.id); App.refresh(); } }, open ? '内訳を閉じる' : (r.hasDetails ? '内訳(' + line.details.length + ')' : '＋内訳')),
          ' ',
          el('button.btn.small.ghost.danger', { type: 'button', title: '予算表から外す', onClick: async () => { if (r.hasDetails && !(await confirm('内訳も一緒に消えます。「' + (acc ? acc.name : '') + '」を予算表から外しますか?'))) return; b[side] = b[side].filter(l => l !== line); Store.commit(); App.refresh(); } }, '✕')
        ])
      ]);
      tbody.appendChild(tr);
      if (open) tbody.appendChild(el('tr.detail', el('td', { colspan: colCount }, renderDetails(line))));
    });
    tbody.appendChild(el('tr.total', [el('td', { colspan: 3 + (showCat ? 1 : 0) }, '合計'), prev ? el('td') : null, el('td.num', fmt(side === 'income' ? view.incomeTotal : view.expenseTotal)), el('td', { colspan: 3 })]));
    UI.enableRowDrag(tbody, (from, to) => { UI.moveItem(b[side], from, to); Store.commit(); App.refresh(); });

    const table = el('table.tbl.budget-table', [
      el('thead', el('tr', [el('th', ''), showCat ? el('th', '区分') : null, el('th.num', 'No'), el('th', '科目'), prev ? el('th.num', { title: '前年度の決算額(括弧内は予算額)' }, '前年度 決算(予算)') : null, el('th.num', '予算額'), el('th', '摘要'), el('th', '記号'), el('th', '')])),
      tbody
    ]);
    // 科目のドロップ受け入れ(表全体 + 下のドロップ領域)
    const acceptDrop = (node) => {
      node.addEventListener('dragover', e => { if (Array.from(e.dataTransfer.types).includes('text/plain')) { e.preventDefault(); node.classList.add('over'); } });
      node.addEventListener('dragleave', () => node.classList.remove('over'));
      node.addEventListener('drop', e => {
        node.classList.remove('over');
        const t = e.dataTransfer.getData('text/plain');
        if (t && t.startsWith('acc:')) { e.preventDefault(); addLine(t.slice(4)); }
      });
    };
    const dz = el('div.dropzone', 'ここに科目をドロップして予算行を追加');
    acceptDrop(table); acceptDrop(dz);
    const addSel = select([{ value: '', label: '＋ 科目を追加…' }].concat(accs.filter(a => !usedIds.has(a.id)).map(a => ({ value: a.id, label: a.name }))), '', { onChange: e => { if (e.target.value) addLine(e.target.value); } });

    layout.appendChild(el('div.panel', [
      el('div.panel-head', [el('h3', Calc.fundName(d, fundId) + ' — ' + (side === 'income' ? '収入の部' : '支出の部')), el('div.row', [addSel])]),
      rows.length ? el('div.tbl-wrap', table) : el('div.empty', '予算行がありません。左の科目をドラッグするか、「＋ 科目を追加…」から選んでください。'),
      dz,
      el('p.muted', { style: { marginTop: '10px', fontSize: '12.5px' } }, '内訳が1件以上ある科目の予算額は内訳合計で自動計算されます(直接入力できません)。内訳は「数量×単価」でも入力できます。'),
      renderFootnotes(b)
    ]));
    main.appendChild(layout);
  }

  // 記号(※★☆)と脚注の対応
  function renderFootnotes(b) {
    b.footnotes = b.footnotes || {};
    const marks = Array.from(new Set(['income', 'expense'].flatMap(s => b[s].map(l => (l.mark || '').trim()).filter(Boolean)).concat(Object.keys(b.footnotes).filter(k => b.footnotes[k]))));
    if (!marks.length) return null;
    return el('div', { style: { marginTop: '14px' } }, [
      el('h3', { style: { marginBottom: '6px' } }, '脚注(記号の説明)'),
      el('div.grid', { style: { gap: '6px' } }, marks.map(m => el('div.row', [el('b', { style: { width: '28px' } }, m), el('input', { type: 'text', value: b.footnotes[m] || '', placeholder: '記号 ' + m + ' の説明(帳票の脚注に出ます)', style: { flex: 1 }, onChange: e => { b.footnotes[m] = e.target.value; Store.commit(); } })])))
    ]);
  }

  function renderDetails(line) {
    const d = Store.data;
    line.details = line.details || [];
    const tb = el('tbody');
    line.details.forEach((dt, i) => {
      const useQty = dt.qty !== null && dt.qty !== undefined && dt.qty !== '';
      const amt = UI.amountInput(Calc.detailAmount(dt), { style: { width: '110px' }, readOnly: useQty, title: useQty ? '数量×単価で自動計算' : '' });
      amt.addEventListener('change', () => { const v = UI.readAmount(amt, '内訳の金額'); if (v === null) return; dt.amount = v; Store.commit(); App.refresh(); });
      const qty = el('input', { type: 'number', value: useQty ? dt.qty : '', placeholder: '数量', style: { width: '70px' }, step: 'any', onChange: e => { dt.qty = e.target.value === '' ? null : Number(e.target.value); if (dt.qty !== null && (dt.unitPrice === null || dt.unitPrice === undefined)) dt.unitPrice = 0; if (dt.qty === null) dt.unitPrice = null; if (dt.qty !== null) { dt.amount = Calc.detailAmount(dt); if (!dt.note) dt.note = ''; } Store.commit(); App.refresh(); } });
      const price = el('input', { type: 'number', value: useQty && dt.unitPrice !== null ? dt.unitPrice : '', placeholder: '単価', style: { width: '90px' }, disabled: !useQty, onChange: e => { dt.unitPrice = e.target.value === '' ? 0 : Number(e.target.value); dt.amount = Calc.detailAmount(dt); Store.commit(); App.refresh(); } });
      tb.appendChild(el('tr', [
        el('td', el('input.inline', { type: 'text', value: dt.name, placeholder: '内訳の名称', onChange: e => { dt.name = e.target.value; Store.commit(); } })),
        el('td.num', qty), el('td.num', '×'), el('td.num', price), el('td.num', '＝'),
        el('td.num', amt),
        el('td', el('input.inline', { type: 'text', value: dt.note || '', placeholder: useQty ? '摘要(例: 300円×12か月×180会員)' : '摘要', onChange: e => { dt.note = e.target.value; Store.commit(); } })),
        el('td.actions', el('button.btn.small.ghost.danger', { type: 'button', onClick: () => {
          // 内訳を全部消したら、直前の内訳合計を科目の金額として残す(内訳前の古い金額に戻さない)
          const before = Calc.lineAmount(line);
          if (Calc.referenceCount(d, 'detail', dt.id)) Calc.addTombstone(d, 'detail', dt.id, dt.name);
          line.details.splice(i, 1);
          if (!line.details.length) line.amount = before;
          Store.commit(); App.refresh();
        } }, '✕'))
      ]));
    });
    const total = Calc.lineAmount(line);
    return el('div', [
      el('table.tbl.compact', [el('thead', el('tr', [el('th', '内訳'), el('th.num', '数量'), el('th'), el('th.num', '単価'), el('th'), el('th.num', '金額'), el('th', '摘要'), el('th', '')])), tb,
        el('tfoot', el('tr.total', [el('td', { colspan: 5 }, '内訳合計 → 科目の予算額'), el('td.num', fmt(line.details.length ? total : 0)), el('td', { colspan: 2 })]))]),
      el('div.row', { style: { marginTop: '6px' } }, [
        el('button.btn.small', { type: 'button', onClick: () => { line.details.push({ id: Calc.uid('d'), name: '', amount: line.details.length ? 0 : Calc.toInt(line.amount), note: '', qty: null, unitPrice: null }); Store.commit(); App.refresh(); } }, '＋ 内訳行'),
        el('button.btn.small', { type: 'button', onClick: () => { line.details.push({ id: Calc.uid('d'), name: '', amount: 0, note: '', qty: 1, unitPrice: 0 }); Store.commit(); App.refresh(); } }, '＋ 数量×単価の行'),
        el('span.muted', { style: { fontSize: '12px' } }, '数量×単価の行は、摘要に計算式を書いておくと帳票の備考に残せます')
      ])
    ]);
  }

  function addLine(accId) {
    const d = Store.data;
    const acc = Calc.byId(d.accountsChart, accId); if (!acc) return;
    const b = Calc.ensureBudget(d, fundId);
    if (b[acc.side].find(l => l.accountId === accId)) { toast('「' + acc.name + '」はすでに予算表にあります'); return; }
    b[acc.side].push({ id: Calc.uid('l'), accountId: accId, amount: 0, note: acc.defaultNote || '', mark: '', details: [] });
    side = acc.side;
    Store.commit(); App.refresh();
  }

  async function copyPrev() {
    const d = Store.data;
    if (!d.prevYear) {
      const ok = await confirm('前年度の情報がまだ読み込まれていません。前年度の帳簿ファイル(.json)を選んで、その予算をコピーしますか?', { okLabel: 'ファイルを選ぶ' });
      if (!ok) return;
      const r = await Store.openFilePicker(); if (!r) return;
      try {
        let obj = JSON.parse(r.text);
        if (PtaCrypto.isEncrypted(obj)) {
          const pw = await UI.prompt('前年度の帳簿ファイルのパスワード', { type: 'password' }); if (pw === null) return;
          obj = (await PtaCrypto.decrypt(obj, pw)).obj;
        }
        const n = Calc.copyBudgetFrom(d, Calc.normalize(obj));
        setPrevFrom(d, Calc.normalize(obj));
        Store.commit(); toast(n + ' 行をコピーしました(すでにある科目は飛ばしました)'); App.refresh();
      } catch (e) { toast(e.message, 'error'); }
      return;
    }
    const n = Calc.copyBudgetFrom(d, d.prevYear);
    Store.commit(); toast(n + ' 行をコピーしました(すでにある科目は飛ばしました)'); App.refresh();
  }
  function setPrevFrom(d, src) {
    const act = Calc.actuals(src).byAccount;
    const pv = { label: src.org.fiscalYearLabel, budget: {}, actuals: act };
    for (const f of src.funds) { const bv = Calc.budgetView(src, f.id); pv.budget[f.id] = {}; for (const r of bv.income.concat(bv.expense)) if (r.account) pv.budget[f.id][r.account.id] = r.amount; }
    d.prevYear = pv;
  }
  async function loadPrevFile() {
    const d = Store.data;
    const r = await Store.openFilePicker(); if (!r) return;
    try {
      let obj = JSON.parse(r.text);
      if (PtaCrypto.isEncrypted(obj)) { const pw = await UI.prompt('前年度の帳簿ファイルのパスワード', { type: 'password' }); if (pw === null) return; obj = (await PtaCrypto.decrypt(obj, pw)).obj; }
      setPrevFrom(d, Calc.normalize(obj)); Store.commit(); toast('前年度の予算・決算額を参考列として表示します'); App.refresh();
    } catch (e) { toast(e.message, 'error'); }
  }

  return { id: 'budget', title: '予算', render };
})();
