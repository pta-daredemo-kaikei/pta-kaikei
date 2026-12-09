/* tab_print.js — 帳票印刷(予算書・決算報告書・口座残高表・立替精算書・記録一覧) */
var TabPrint = (function () {
  'use strict';
  const { el, select, field, App } = UI;
  const DOCS = { budget: '予算書(案)', report: '決算報告書', bank: '口座残高表・照合記録', settlement: '立替金請求書・受領書', entries: '記録一覧(出納帳)' };
  let opt = { doc: 'report', paper: 'A4', orient: 'portrait', header: true, sign: true, details: true, settlementId: null, font: 'mincho' };

  const F = (n) => Calc.fmt(n, Store.data.settings.negStyle);
  const slash = (s) => (s || '').replace(/-/g, '.');

  function render(main, param) {
    const d = Store.data;
    if (param && param.doc) opt.doc = param.doc;
    if (param && param.settlementId) opt.settlementId = param.settlementId;
    opt.paper = d.settings.paper || opt.paper; opt.orient = d.settings.orient || opt.orient;
    const settlements = d.advances.settlements.slice().sort((a, b) => (b.no || '').localeCompare(a.no || ''));
    if (opt.doc === 'settlement' && (!opt.settlementId || !Calc.byId(settlements, opt.settlementId))) opt.settlementId = settlements[0] ? settlements[0].id : null;

    const upd = (k, v) => { opt[k] = v; if (k === 'paper' || k === 'orient') { d.settings[k] = v; Store.commit({ silent: true }); } App.refresh(); };
    const controls = el('div.panel', [
      el('div.panel-head', [el('h2', '帳票印刷'), Store.inDialog()
        ? el('button.btn.primary', { type: 'button', onClick: openPrintTab, title: 'シート内のダイアログからは直接印刷できないため、帳票だけを新しいタブで開きます' }, '新しいタブで帳票を開く')
        : el('button.btn.primary', { type: 'button', onClick: doPrint }, '印刷 / PDF保存')]),
      el('div.form-grid', [
        field('帳票', select(Object.keys(DOCS).map(k => ({ value: k, label: DOCS[k] })), opt.doc, { onChange: e => upd('doc', e.target.value) })),
        opt.doc === 'report' && Calc.incompleteItems(d).length ? el('div.note.error', { style: { gridColumn: '1 / -1' } }, '不完全な伝票が ' + Calc.incompleteItems(d).length + ' 件あります。決算報告書には「未分類」として含まれます(印刷はできます)。ホームの警告一覧から修正してください。') : null,
        opt.doc === 'settlement' ? field('精算書', select(settlements.length ? settlements.map(s => ({ value: s.id, label: 'No.' + s.no + ' ' + s.person })) : [{ value: '', label: '(精算書がありません)' }], opt.settlementId || '', { onChange: e => upd('settlementId', e.target.value) })) : null,
        field('用紙', el('div.btn-group', ['A4', 'B4'].map(p => el('button.btn.small' + (opt.paper === p ? '.on' : ''), { type: 'button', onClick: () => upd('paper', p) }, p)))),
        field('向き', el('div.btn-group', [['portrait', '縦'], ['landscape', '横']].map(([v, l]) => el('button.btn.small' + (opt.orient === v ? '.on' : ''), { type: 'button', onClick: () => upd('orient', v) }, l)))),
        field('書体', el('div.btn-group', [['mincho', '明朝'], ['sans', 'ゴシック']].map(([v, l]) => el('button.btn.small' + (opt.font === v ? '.on' : ''), { type: 'button', onClick: () => upd('font', v) }, l)))),
        field('マイナスの表示', el('div.btn-group', [['△', '△'], ['-', '-']].map(([v, l]) => el('button.btn.small' + (d.settings.negStyle === v ? '.on' : ''), { type: 'button', onClick: () => { d.settings.negStyle = v; Store.commit({ silent: true }); App.refresh(); } }, l)))),
        el('div.row', { style: { gap: '14px' } }, [
          el('label.check', [el('input', { type: 'checkbox', checked: opt.header, onChange: e => upd('header', e.target.checked) }), 'ヘッダー(団体名・年度・期間)']),
          el('label.check', [el('input', { type: 'checkbox', checked: opt.sign, onChange: e => upd('sign', e.target.checked) }), '署名欄']),
          el('label.check', [el('input', { type: 'checkbox', checked: opt.details, onChange: e => upd('details', e.target.checked) }), '内訳行を表示'])
        ])
      ]),
      el('p.muted', { style: { marginTop: '8px', fontSize: '12.5px' } }, Store.inDialog()
        ? '帳票が新しいタブで開きます。そのタブで Ctrl+P(Mac は ⌘P)または右上の「印刷 / PDF保存」を押し、「PDFに保存」を選ぶと PDF になります。'
        : '印刷ダイアログで「PDFに保存」を選ぶと PDF になります。用紙サイズは印刷ダイアログ側でも同じものを選んでください。')
    ]);
    main.appendChild(controls);

    // プレビュー
    // 実体は body 直下の #print-root(印刷時だけ表示)。画面には複製をプレビューとして出す
    const root = document.getElementById('print-root');
    UI.clear(root);
    const sheet = el('div.sheet.' + opt.paper + '.' + opt.orient, el('div.doc' + (opt.font === 'sans' ? '.sans' : ''), buildDoc(d)));
    root.appendChild(el('div.print-preview-wrap', sheet));
    main.appendChild(root.firstChild.cloneNode(true));
    setPageSize();
  }
  function setPageSize() {
    const st = document.getElementById('pagesize');
    st.textContent = '@page { size: ' + opt.paper + ' ' + opt.orient + '; margin: 14mm 14mm 16mm 14mm; }';
  }
  // 初回だけ「PDF にするには印刷画面で『PDF に保存』」を案内する(「次回から表示しない」付き)
  function doPrint() {
    setPageSize();
    let seen = false; try { seen = localStorage.getItem('pta-kaikei:hint:print') === '1'; } catch (e) { seen = false; }
    if (seen) { window.print(); return; }
    const chk = el('input', { type: 'checkbox' });
    UI.modal({
      title: '印刷 / PDF 保存のしかた',
      body: el('div', [
        el('p', 'このあとブラウザの印刷画面が開きます。'),
        el('ul', { style: { margin: '6px 0 10px 18px', lineHeight: '1.8' } }, [el('li', ['ファイルにしたいときは、送信先(プリンター)で ', el('b', '「PDF に保存」'), ' を選びます。']), el('li', ['用紙サイズは印刷画面でも同じもの(', el('b', opt.paper + ' ' + (opt.orient === 'portrait' ? '縦' : '横')), ')を選んでください。'])]),
        el('label.check', [chk, '次回から表示しない'])
      ]),
      buttons: [{ label: 'やめる' }, { label: '印刷画面を開く', primary: true, onClick: () => { if (chk.checked) { try { localStorage.setItem('pta-kaikei:hint:print', '1'); } catch (e) { /* noop */ } } setTimeout(() => window.print(), 150); } }]
    });
  }

  // シート内ダイアログ: window.print() はダイアログ(小さな iframe)を印刷してしまうため、帳票だけの HTML を Blob にして新しいタブで開く
  function buildStandaloneHtml() {
    setPageSize();
    const root = document.getElementById('print-root');
    const css = Array.from(document.querySelectorAll('style')).map(s => s.textContent).join('\n');
    const esc = (s) => String(s).replace(/<\/(script|style)/gi, '&lt;/$1');
    return '<!DOCTYPE html>\n<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">' +
      '<title>' + esc(DOCS[opt.doc] || '帳票') + ' — PTA会計帳簿</title><style>' + css + '</style>' +
      '<style>body{margin:0;background:#E5E7EB}.print-root{display:block}.print-root .print-preview-wrap{border-radius:0}' +
      '.ptab{position:sticky;top:0;display:flex;gap:10px;align-items:center;padding:8px 16px;background:#fff;border-bottom:1px solid #ddd;font:13.5px system-ui,sans-serif}' +
      '.ptab button{font:inherit;padding:6px 14px;border:1px solid #1E40AF;border-radius:6px;background:#1E40AF;color:#fff;cursor:pointer}' +
      '@media print{.ptab{display:none}}</style></head><body>' +
      '<div class="ptab"><button type="button" onclick="window.print()">印刷 / PDF保存</button><span>印刷画面で送信先に「PDF に保存」を選ぶと PDF になります。用紙は ' + esc(opt.paper) + ' ' + (opt.orient === 'portrait' ? '縦' : '横') + '</span></div>' +
      '<div class="print-root">' + root.innerHTML + '</div></body></html>';
  }
  function openPrintTab() {
    const html = buildStandaloneHtml();
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    const w = window.open(url, '_blank', 'noopener');
    if (!w) {
      UI.modal({
        title: '帳票を新しいタブで開く',
        body: el('div', [el('p', 'ブラウザがポップアップを止めたようです。下のリンクを押すと帳票が新しいタブで開きます。'), el('p', el('a', { href: url, target: '_blank', rel: 'noopener', style: { fontSize: '16px' } }, DOCS[opt.doc] + ' を開く'))]),
        buttons: [{ label: '閉じる', primary: true }]
      });
    }
  }

  // ---------- 共通 ----------
  function header(d, title, sub) {
    if (!opt.header) return el('h1', title);
    return el('div', [
      el('h1', Calc.warekiFiscalYear(d.org.startDate) + '　' + (d.org.name ? d.org.name + '　' : '') + title),
      el('div.doc-sub', sub || ('会計期間 ' + slash(d.org.startDate) + ' 〜 ' + slash(d.org.endDate) + '　(' + d.org.fiscalYearLabel + ')')),
      el('div.unit', '単位: 円')
    ]);
  }
  function numTd(n, cls) { const t = el('td.num' + (cls || ''), F(n)); if (Calc.toInt(n) < 0) t.classList.add('neg'); return t; }
  function nameCell(r) { return el('td', [r.account.name, r.mark ? el('span.mark', r.mark) : null]); }
  // 区分の結合セル付きで行を生成(支出用)。rows: {category, ...}
  function groupedRows(rows, buildCells, withCat) {
    const out = [];
    let i = 0;
    while (i < rows.length) {
      const catId = rows[i].category ? rows[i].category.id : null;
      let j = i; while (j < rows.length && (rows[j].category ? rows[j].category.id : null) === catId) j++;
      const groupRows = rows.slice(i, j);
      let span = 0;
      const trs = groupRows.map(r => { const cells = buildCells(r); span += cells.length; return cells; });
      trs.forEach((cells, k) => {
        cells.forEach((tr, m) => {
          if (withCat && k === 0 && m === 0) tr.insertBefore(el('td.cat', { rowspan: span }, rows[i].category ? rows[i].category.name : ''), tr.firstChild);
          out.push(tr);
        });
      });
      i = j;
    }
    return out;
  }
  function footnotes(b) {
    const fn = (b && b.footnotes) || {};
    const keys = Object.keys(fn).filter(k => fn[k]);
    if (!keys.length) return null;
    return el('div.footnote', keys.map(k => el('div', k + ' ' + fn[k])));
  }
  function signBlock(d, kind) {
    if (!opt.sign) return null;
    const s = d.org.signers, rn = d.org.roleNames;
    const seal = (role, name) => el('div.seal', [el('div.role', role), el('div.with-box', [el('div.line', name || ''), el('span.box')])]);
    const accs = (s.accountants || []).filter((x, i) => x || i < 2);
    const auds = (s.auditors || []).filter((x, i) => x || i < 2);
    const rows = [];
    if (kind === 'report') {
      rows.push(el('div.sign-row', [el('div.date', '令和　　年　　月　　日'), el('div.stmt.sign-text', '上記の通り報告いたします。'), el('div', { style: { display: 'flex', flexWrap: 'wrap' } }, accs.map(n => seal(rn.accountants, n)))]));
      rows.push(el('div.sign-row', [el('div.date', '令和　　年　　月　　日'), el('div.stmt.sign-text', '監査の結果、上記の通り相違ないことを認めます。'), el('div', { style: { display: 'flex', flexWrap: 'wrap' } }, auds.map(n => seal(rn.auditors, n)))]));
    } else {
      rows.push(el('div.sign-row', [el('div.date', '令和　　年　　月　　日'), el('div.stmt.sign-text', '上記の通り提案いたします。'), el('div', { style: { display: 'flex', flexWrap: 'wrap' } }, [seal(rn.chair, s.chair)].concat(accs.map(n => seal(rn.accountants, n))))]));
    }
    return el('div.sign', rows);
  }

  // ---------- 予算書(案) ----------
  function budgetDoc(d) {
    const out = [header(d, '予算案')];
    for (const f of d.funds) {
      const v = Calc.budgetView(d, f.id);
      if (!v.income.length && !v.expense.length) continue;
      const b = d.budget[f.id];
      const label = f.type === 'general' ? f.name : '特別会計: ' + f.name;
      const detailRows = (r) => opt.details && r.line.details && r.line.details.length ? r.line.details.map(dt => el('tr.detail', [el('td'), el('td.name', dt.name), numTd(Calc.detailAmount(dt)), el('td.rem', dt.note || '')])) : [];
      // 収入
      let no = 0;
      const incBody = [];
      for (const r of v.income) { if (!r.account) continue; incBody.push(el('tr', [el('td.no', String(++no)), nameCell({ account: r.account, mark: r.line.mark }), numTd(r.amount), el('td.rem', r.line.note || '')])); detailRows(r).forEach(x => incBody.push(x)); }
      incBody.push(el('tr.total', [el('td'), el('td', '合計'), numTd(v.incomeTotal), el('td')]));
      out.push(el('h2', [label, el('span.part', '− 収入の部 −')]));
      out.push(el('table.zebra', [el('thead', el('tr', [el('th', 'No'), el('th', '項目'), el('th.num', '予算額'), el('th', '備考')])), el('tbody', incBody)]));
      // 支出
      no = 0;
      const expRows = v.expense.filter(r => r.account).map(r => ({ account: r.account, category: r.category, amount: r.amount, line: r.line, mark: r.line.mark }));
      const expBody = groupedRows(expRows, (r) => [el('tr', [el('td.no', String(++no)), nameCell(r), numTd(r.amount), el('td.rem', r.line.note || '')])].concat(detailRows(r)), true);
      expBody.push(el('tr.total', [el('td', { colspan: 2 }), el('td', '合計'), numTd(v.expenseTotal), el('td')]));
      out.push(el('h2', [label, el('span.part', '− 支出の部 −')]));
      out.push(el('table.zebra', [el('thead', el('tr', [el('th', '区分'), el('th', 'No'), el('th', '項目'), el('th.num', '予算額'), el('th', '備考')])), el('tbody', expBody)]));
      const fn = footnotes(b); if (fn) out.push(fn);
      if (v.diff !== 0) out.push(f.type === 'general' ? el('div.footnote', '※ 収入合計と支出合計の差額 ' + F(v.diff) + ' 円') : el('div.footnote', '＊ ' + f.name + 'の次年度繰越見込 ' + F(v.diff) + ' 円(収入合計 − 支出合計)'));
    }
    out.push(signBlock(d, 'budget'));
    return out;
  }

  // ---------- 決算報告書 ----------
  function reportDoc(d) {
    const out = [header(d, '決算報告書', slash(d.org.startDate) + ' 〜 ' + slash(d.org.endDate) + '　(' + d.org.fiscalYearLabel + ')')];
    for (const f of d.funds) {
      const rep = Calc.fundReport(d, f.id);
      if (!rep.income.length && !rep.expense.length) continue;
      const label = f.type === 'general' ? f.name : '特別会計: ' + f.name;
      const detailRows = (r, isInc, lead) => opt.details && r.details.length ? r.details.map(dt => el('tr.detail', [...lead(), el('td.name', dt.name), numTd(dt.budget), numTd(dt.actual), numTd(isInc ? dt.actual - dt.budget : dt.budget - dt.actual), el('td.rem', dt.note || '')])) : [];
      // 収入
      const incBody = [];
      for (const r of rep.income) { incBody.push(el('tr', [el('td.no', String(r.no)), nameCell(r), numTd(r.budget), numTd(r.actual), numTd(r.diff), el('td.rem', r.note)])); detailRows(r, true, () => [el('td')]).forEach(x => incBody.push(x)); }
      incBody.push(el('tr.total', [el('td'), el('td', '合計'), numTd(rep.incomeTotal.budget), numTd(rep.incomeTotal.actual), numTd(rep.incomeTotal.actual - rep.incomeTotal.budget), el('td')]));
      out.push(el('h2', [label, el('span.part', '− 収入の部 −')]));
      out.push(el('table.zebra', [el('thead', el('tr', [el('th', 'No'), el('th', '項目'), el('th.num', '予算額'), el('th.num', '収入額'), el('th.num', '差額'), el('th', '備考')])), el('tbody', incBody)]));
      // 支出
      const expBody = groupedRows(rep.expense, (r) => [el('tr', [el('td.no', String(r.no)), nameCell(r), numTd(r.budget), numTd(r.actual), numTd(r.diff), el('td.rem', r.note)])].concat(detailRows(r, false, () => [el('td')])), true);
      expBody.push(el('tr.total', [el('td', { colspan: 2 }), el('td', '合計'), numTd(rep.expenseTotal.budget), numTd(rep.expenseTotal.actual), numTd(rep.expenseTotal.budget - rep.expenseTotal.actual), el('td')]));
      out.push(el('h2', [label, el('span.part', '− 支出の部 −')]));
      out.push(el('table.zebra', [el('thead', el('tr', [el('th', '区分'), el('th', 'No'), el('th', '項目'), el('th.num', '予算額'), el('th.num', '支出額'), el('th.num', '差引残高'), el('th', '備考')])), el('tbody', expBody)]));
      out.push(el('div.carry', [el('span', '＊ ' + (f.type === 'general' ? '次年度繰越金' : f.name + 'の次年度繰越金')), el('span', [el('b', '¥ ' + F(rep.carryover)), el('small', '　(収入合計 ¥' + F(rep.incomeTotal.actual) + ' − 支出合計 ¥' + F(rep.expenseTotal.actual) + ')')])]));
      const fn = footnotes(d.budget[f.id]); if (fn) out.push(fn);
    }
    const incN = Calc.incompleteItems(d).length;
    if (incN) out.push(el('div.footnote', { style: { color: '#B91C1C', marginTop: '3mm' } }, '※ 不完全な伝票が ' + incN + ' 件あります(科目などが削除されたもの)。「未分類」の金額を含みます。修正してから確定してください。'));
    const ig = Calc.integrity(d);
    out.push(el('div.footnote', '口座残高合計(現金を含む) ¥' + F(ig.bankTotal) + (ig.unsettled ? '　うち未精算の立替 ¥' + F(ig.unsettled) : '') + (ig.ok ? '　— 帳簿と一致' : '　— 帳簿との差額 ¥' + F(ig.diff))));
    out.push(signBlock(d, 'report'));
    return out;
  }

  // ---------- 口座残高表・照合記録 ----------
  function bankDoc(d) {
    const bb = Calc.bankBalances(d);
    const out = [header(d, '口座残高表')];
    const body = [];
    let t = { o: 0, i: 0, x: 0, b: 0 };
    for (const b of d.bankAccounts) {
      const o = bb[b.id];
      const last = d.reconciliations.filter(r => r.bankAccountId === b.id).sort((a, c) => c.date.localeCompare(a.date))[0];
      t.o += o.opening; t.i += o.inflow; t.x += o.outflow; t.b += o.balance;
      body.push(el('tr', [el('td', b.name), el('td', { ordinary: '普通', fixed: '定期', cash: '現金' }[b.kind] || ''), numTd(o.opening), numTd(o.inflow), numTd(o.outflow), numTd(o.balance), el('td', last ? slash(last.date) : '—'), el('td', last ? (last.diff === 0 ? '一致' : '差額 ' + F(last.diff)) : '—')]));
    }
    body.push(el('tr.total', [el('td', { colspan: 2 }, '合計'), numTd(t.o), numTd(t.i), numTd(t.x), numTd(t.b), el('td', { colspan: 2 })]));
    out.push(el('table.zebra', [el('thead', el('tr', [el('th', '口座'), el('th', '種別'), el('th.num', '期首残高'), el('th.num', '入金計'), el('th.num', '出金計'), el('th.num', '期末残高'), el('th', '最終照合日'), el('th', '照合結果')])), el('tbody', body)]));
    const recs = d.reconciliations.slice().sort((a, b) => a.date.localeCompare(b.date) || a.bankAccountId.localeCompare(b.bankAccountId));
    if (recs.length) {
      out.push(el('h2', '照合記録'));
      out.push(el('table.zebra', [el('thead', el('tr', [el('th', '照合日'), el('th', '口座'), el('th.num', '帳簿残高'), el('th.num', '通帳・アプリ残高'), el('th.num', '差額'), el('th', '写真'), el('th', 'メモ')])),
        el('tbody', recs.map(r => el('tr', [el('td', slash(r.date)), el('td', Calc.bankName(d, r.bankAccountId)), numTd(r.bookBalance), numTd(r.bankBalance), el('td.num', r.diff === 0 ? '一致' : F(r.diff)), el('td', Calc.isSafePhoto(r.photo) ? el('img.recon-thumb', { src: r.photo, alt: '' }) : (r.photoOmitted ? '(帳簿ファイルに保存)' : '—')), el('td.rem', r.memo || '')])))]));
    }
    out.push(signBlock(d, 'report'));
    return out;
  }

  // ---------- 立替金請求書 + 立替金受領書(実物の様式: 1 枚に上下 2 段 + 会計担当者使用欄) ----------
  const REQ_NOTES = [
    '＊レシート等で内訳が確認できる場合は、内訳の詳細記入は不要です。',
    '＊この請求書にレシートや領収書等をクリップ止めで添付してください。',
    '＊支払いにお時間がかかりますことをご了承ください。多額や急ぎの場合は会計係までご連絡をお願いします。'
  ];
  const REQ_RECEIPT_INTRO = [
    '以下の「立替金受領書」の部分は、会計係から立替金を受け取る際に記載いただく部分です。',
    '※受領時に「立替金受領書」が手元にない場合、用紙書式は問いませんので、①日付、②氏名、③受け取った金額 3点を手書きで記載して、会計係に渡すようにしてください(互いの確認のため)。'
  ];
  function jpDate(iso) {
    // 「　　　　年　　月　　日」形式。日付があれば数字を埋める
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '　　　　年　　月　　日';
    const [y, m, dd] = iso.split('-').map(Number);
    return y + ' 年 ' + m + ' 月 ' + dd + ' 日';
  }
  function settlementDoc(d) {
    const s = Calc.byId(d.advances.settlements, opt.settlementId);
    if (!s) return [el('h1', '立替金請求書'), el('p', { style: { textAlign: 'center' } }, '精算書がありません。「立替」タブで作成してください。')];
    const es = s.entryIds.map(id => Calc.byId(d.entries, id)).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
    const total = Calc.settlementTotal(d, s);
    const orgName = d.org.name || '';
    const who = (s.person || '') + (s.affiliation ? '／' + s.affiliation : '');
    // 明細: 1 伝票の各明細行 = 1 行(項目 = 行摘要または科目名、備考 = 伝票摘要 + メモ)
    const rows = [];
    for (const e of es) {
      const ls = Calc.linesOf(e);
      const note = [e.desc || '', e.memo || ''].filter(Boolean).join(' / ');
      if (!ls.length) rows.push({ date: e.date, item: e.desc || '', amount: Calc.voucherTotal(e), note: e.memo || '' });
      for (const l of ls) rows.push({ date: e.date, item: l.desc || Calc.accountName(d, l.accountId), amount: l.amount, note });
    }
    while (rows.length < 8) rows.push({ date: '', item: '', amount: null, note: '' });
    const accNames = Array.from(new Set(es.flatMap(e => Calc.linesOf(e).map(l => Calc.accountName(d, l.accountId)))));
    const accLabel = accNames.length ? accNames[0] + (accNames.length > 1 ? ' ほか' : '') : '';
    const noNum = (s.no || '').split('-').pop() || '';
    const addressee = (name) => el('div.req-addr', [el('span.req-org', name ? name + ' 殿' : el('span.req-blank', '　　　　　　　　殿')), el('span.req-who', ['氏名／所属 ', el('span.req-line', who || '　')])]);
    return [
      el('div.req-date', jpDate(s.requestDate || s.createdAt)),
      el('h1.req-title', '立 替 金 請 求 書'),
      addressee(orgName),
      el('p.req-lead', '下記のとおり、請求いたします。'),
      el('table.req-table', [
        el('thead', el('tr', [el('th.req-c1', '立替日'), el('th.req-c2', '項　目'), el('th.req-c3', '金額(円)'), el('th.req-c4', '備　考(用途等を記入)')])),
        el('tbody', rows.map(r => el('tr', [el('td', r.date ? slash(r.date) : ' '), el('td', r.item || ' '), el('td.num', r.amount === null ? ' ' : F(r.amount)), el('td', r.note || ' ')]))),
        el('tfoot', el('tr.req-total', [el('td', { colspan: 2 }, '合　計'), el('td.num', '¥ ' + F(total)), el('td', ' ')]))
      ]),
      el('div.req-notes', REQ_NOTES.map(t => el('div', t))),
      el('hr.req-sep'),
      el('div.req-intro', REQ_RECEIPT_INTRO.map(t => el('div', t))),
      el('h1.req-title.req-title2', '立 替 金 受 領 書'),
      addressee(orgName),
      el('p.req-lead', '下記の金額を受領しました。'),
      el('div.req-receipt', [
        el('div.req-rdate', jpDate(s.settledDate)),
        el('div.req-ramount', ['金額 ', el('span.req-line.req-line-amount', s.settledDate ? '¥ ' + F(total) : '　')])
      ]),
      el('div.req-usebox', [
        el('div.req-usebox-title', '会計担当者使用欄'),
        el('div.req-usebox-row', [el('span', 'No.'), el('span.req-cell', noNum), el('span', '費目'), el('span.req-cell.req-cell-wide', accLabel)])
      ])
    ];
  }

  // ---------- 記録一覧(出納帳) ----------
  function entriesDoc(d) {
    const TYPE = { income: '収入', expense: '支出', transfer: '振替', settlement: '立替精算' };
    const list = d.entries.slice().sort((a, b) => a.date.localeCompare(b.date) || (a.id || '').localeCompare(b.id || ''));
    let bal = Calc.sum(d.bankAccounts, b => b.openingBalance);
    const rows = [el('tr', [el('td', slash(d.org.startDate)), el('td', '—'), el('td', { colspan: 2 }, '期首残高(全口座合計)'), el('td'), el('td'), numTd(bal), el('td')])];
    let ti = 0, tx = 0;
    for (const e of list) {
      let inc = 0, exp = 0, how = '';
      const total = Calc.voucherTotal(e);
      if (e.type === 'income' && e.payment === 'bank') { inc = total; how = Calc.bankName(d, e.bankAccountId); }
      else if (e.type === 'expense' && e.payment === 'bank') { exp = total; how = Calc.bankName(d, e.bankAccountId); }
      else if (e.type === 'settlement') { exp = total; how = Calc.bankName(d, e.bankAccountId); }
      else if (e.type === 'expense' && e.payment === 'advance') { how = '立替: ' + (e.advance ? e.advance.person : '') + (e.advance && e.advance.status === 'settled' ? '(精算済)' : '(未精算)'); }
      else if (e.type === 'transfer') { how = Calc.bankName(d, e.bankAccountId) + ' → ' + Calc.bankName(d, e.toBankAccountId); }
      else if (e.payment === 'none') { how = '口座を動かさない'; }
      bal += inc - exp; ti += inc; tx += exp;
      const ls = (e.type === 'income' || e.type === 'expense') ? Calc.linesOf(e) : [];
      // 伝票 1 行(通帳の 1 行に対応)。複数行の伝票は行内訳をインデントして続ける
      rows.push(el('tr', [el('td', slash(e.date)), el('td', TYPE[e.type] || ''), el('td', ls.length === 1 ? Calc.accountName(d, ls[0].accountId) : (ls.length ? Calc.voucherAccountsLabel(d, e) : '')), el('td', [e.desc || '', e.no ? el('span.muted', { style: { fontSize: '8pt' } }, ' ' + e.no) : null]), inc ? numTd(inc) : el('td'), exp ? numTd(exp) : el('td'), numTd(bal), el('td.rem', how)]));
      if (ls.length > 1) for (const l of ls) rows.push(el('tr.detail', [el('td'), el('td'), el('td.name', Calc.accountName(d, l.accountId) + (l.detailId ? '(' + Calc.detailName(d, l.detailId) + ')' : '')), el('td', l.desc || ''), e.type === 'income' ? numTd(l.amount) : el('td'), e.type === 'expense' ? numTd(l.amount) : el('td'), el('td'), el('td.rem', Calc.fundName(d, l.fundId))]));
    }
    rows.push(el('tr.total', [el('td', { colspan: 4 }, '合計(口座の入金・出金)'), numTd(ti), numTd(tx), numTd(bal), el('td')]));
    return [header(d, '記録一覧(出納帳)'), el('table.zebra', [el('thead', el('tr', [el('th', '日付'), el('th', '種別'), el('th', '科目'), el('th', '摘要'), el('th.num', '入金'), el('th.num', '出金'), el('th.num', '口座残高計'), el('th', '支払手段・口座')])), el('tbody', rows)]), signBlock(d, 'report')];
  }

  function buildDoc(d) {
    switch (opt.doc) {
      case 'budget': return budgetDoc(d);
      case 'report': return reportDoc(d);
      case 'bank': return bankDoc(d);
      case 'settlement': return settlementDoc(d);
      case 'entries': return entriesDoc(d);
    }
    return [];
  }

  return { id: 'print', title: '帳票印刷', render, buildDoc, opt, buildStandaloneHtml };
})();
