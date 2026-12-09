/* tab_entries.js — 日々の記録(伝票形式: ヘッダ + 明細行) */
var TabEntries = (function () {
  'use strict';
  const { el, select, field, fmt, toast, confirm, App } = UI;
  const TYPE = { income: '収入', expense: '支出', transfer: '振替', settlement: '立替精算' };
  const PAY = { bank: '口座', advance: '立替', none: '口座を動かさない' };
  let editingId = null;
  const expanded = new Set();
  // 列ヘッダーの並び替え・フィルタ(状態はメモリ内のみ)。既定は日付の降順(同日は No の降順)
  const payLabel = (d, e) => e.type === 'transfer' ? '(振替)' : e.payment === 'advance' ? '立替' : e.payment === 'none' ? PAY.none : Calc.bankName(d, e.bankAccountId);
  const advVals = (e) => e.payment === 'advance' && e.advance ? [e.advance.person || '(名前なし)', e.advance.status === 'settled' ? '精算済' : '未精算'] : ['—'];
  const receiptLabel = (e) => e.type === 'transfer' || e.type === 'settlement' ? '—' : (e.receipt !== false ? 'あり' : 'なし');
  const COLS = [
    { key: 'date', label: '日付', type: 'date', rangeLabel: '期間', get: e => e.date },
    { key: 'no', label: 'No', type: 'text', get: e => e.no || '', sortKey: e => Number(String(e.no || '').replace(/\D/g, '')) || 0 },
    { key: 'type', label: '種別', type: 'enum', get: e => TYPE[e.type] || e.type },
    { key: 'desc', label: '摘要', type: 'text', get: e => e.desc || '' },
    { key: 'account', label: '科目', type: 'enum', get: e => { const ls = Calc.linesOf(e); return ls.length ? ls.map(l => Calc.accountName(Store.data, l.accountId)) : ['—']; }, sortKey: e => Calc.voucherAccountsLabel(Store.data, e) },
    { key: 'amount', label: '合計', type: 'number', num: true, get: e => Calc.voucherTotal(e) },
    { key: 'pay', label: '支払手段・口座', type: 'enum', get: e => payLabel(Store.data, e) },
    { key: 'advance', label: '立替者・精算状態', type: 'enum', get: e => advVals(e) },
    { key: 'receipt', label: '領収書', type: 'enum', get: e => receiptLabel(e) },
    { key: 'act', label: '', type: null }
  ];
  const sf = UI.tableSortFilter(COLS, { defaultSort: { key: 'date', dir: 'desc' }, tiebreak: (a, b) => (b.no || '').localeCompare(a.no || ''), onChange: () => App.refresh() });

  // 科目プルダウン(区分で optgroup。区分内はよく使う順)
  function accountSelect(d, fundId, side, value, attrs) {
    const cnt = {};
    for (const e of d.entries) for (const l of Calc.linesOf(e)) cnt[l.accountId] = (cnt[l.accountId] || 0) + 1;
    const accs = d.accountsChart.filter(a => a.fundId === fundId && a.side === side && (a.active !== false || a.id === value))
      .sort((a, b) => (cnt[b.id] || 0) - (cnt[a.id] || 0) || (a.order || 0) - (b.order || 0));
    const cats = Calc.sortByOrder(d.categories.filter(c => c.side === side));
    const s = el('select.line-account', attrs);
    s.appendChild(el('option', { value: '' }, '科目を選ぶ'));
    const groups = cats.map(c => ({ name: c.name, accs: accs.filter(a => a.categoryId === c.id) })).concat([{ name: '(区分なし)', accs: accs.filter(a => !cats.find(c => c.id === a.categoryId)) }]);
    for (const g of groups) {
      if (!g.accs.length) continue;
      const og = el('optgroup', { label: g.name });
      for (const a of g.accs) og.appendChild(el('option', { value: a.id, selected: a.id === value }, a.name + (a.active === false ? '(無効)' : '')));
      s.appendChild(og);
    }
    return s;
  }
  function detailOptions(d, fundId, accId) {
    const b = d.budget[fundId]; if (!b) return [];
    for (const s of ['income', 'expense']) for (const l of (b[s] || [])) if (l.accountId === accId && l.details && l.details.length) return l.details.map(x => ({ value: x.id, label: x.name || '(名称なし)' }));
    return [];
  }
  const newLine = (d, fundId) => ({ id: Calc.uid('l'), fundId: fundId || d.funds[0].id, accountId: '', detailId: null, amount: 0, desc: '' });

  function render(main, param) {
    const d = Store.data;
    if (param && param.edit) { editingId = param.edit; expanded.add(param.edit); param.edit = null; }
    main.appendChild(renderForm(d));
    main.appendChild(renderList(d));
  }

  // ---------- 伝票フォーム ----------
  function renderForm(d) {
    const editing = editingId ? Calc.byId(d.entries, editingId) : null;
    const e = editing ? JSON.parse(JSON.stringify(editing)) : {
      date: Calc.todayStr(), type: 'expense', lines: [newLine(d)], amount: 0, desc: '',
      payment: 'bank', bankAccountId: (d.bankAccounts.find(b => b.kind !== 'cash') || d.bankAccounts[0] || {}).id, toBankAccountId: null,
      advance: null, receipt: true, memo: ''
    };
    if (!Array.isArray(e.lines)) e.lines = Calc.linesOf(e).map(l => Object.assign({}, l));
    if ((e.type === 'income' || e.type === 'expense') && !e.lines.length) e.lines = [newLine(d)];
    if (!Calc.inPeriod(e.date, d.org) && !editing) e.date = d.org.startDate <= Calc.todayStr() && Calc.todayStr() <= d.org.endDate ? Calc.todayStr() : d.org.startDate;
    const settled = editing && editing.advance && editing.advance.status === 'settled';
    const inSettlement = editing && editing.advance && editing.advance.settlementId ? Calc.byId(d.advances.settlements, editing.advance.settlementId) : null;
    if (editing && editing.advance && editing.advance.settlementId && !inSettlement && !settled) { editing.advance.settlementId = null; e.advance.settlementId = null; Store.commit({ silent: true }); }  // 孤立した精算書 id を掃除
    // まとめ精算書(複数伝票を 1 精算書)に含まれている立替は伝票単位でロック(日付・金額・支払手段・明細行の追加削除も不可)。
    // 1伝票=1精算書(伝票フォームで精算したもの)はロックせず、保存時に出金伝票を伝票合計に追随させる
    const stlMode = editing ? Calc.voucherSettlementMode(d, editing) : 'none';
    const blockRO = stlMode === 'multi' || (settled && stlMode === 'none');
    const locked = blockRO;
    const single = stlMode === 'single' ? inSettlement : null;
    const defaultBank = (d.bankAccounts.find(b => b.kind !== 'cash') || d.bankAccounts[0] || {}).id;
    const stl = {
      status: settled ? 'settled' : 'unsettled',
      settledDate: (editing && editing.advance && editing.advance.settledDate) || Calc.todayStr(),
      // 精算口座が削除済みなら '' にして「(選んでください)」を出す(そのままでは保存できないことを明示)
      settledBankAccountId: (editing && editing.advance && editing.advance.settledBankAccountId) ? (Calc.byId(d.bankAccounts, editing.advance.settledBankAccountId) ? editing.advance.settledBankAccountId : '') : defaultBank,
      formIssued: single ? !!single.formIssued : false,
      approvals: (single ? single.approvals : Calc.defaultApprovals(d)).map(a => ({ role: a.role, checked: !!a.checked, date: a.date || null }))
    };
    const isSettlement = editing && editing.type === 'settlement';
    if (e.type === 'expense' && e.payment === 'none') { e.payment = 'bank'; e.bankAccountId = e.bankAccountId || (d.bankAccounts[0] || {}).id; }
    const box = el('div.panel');
    let totalOut = null, linesWrap = null;
    const lineTotal = () => Calc.sum(e.lines, l => l.amount);
    const updTotal = () => { if (totalOut) totalOut.textContent = fmt(lineTotal()) + ' 円'; };
    const renumber = (tbody) => { Array.from(tbody.children).forEach((tr, k) => { tr.dataset.idx = k; tr.querySelector('.line-no').textContent = String(k + 1); }); };

    // 明細行 1 本
    const buildRow = (i, tbody) => {
      const l = e.lines[i];
      const replaceRow = (focusSel) => { const tr = buildRow(i, tbody); tbody.replaceChild(tr, tbody.children[i]); const f = tr.querySelector(focusSel); if (f) f.focus(); };
      const fundSel = select(d.funds.map(f => ({ value: f.id, label: f.name })), l.fundId, { class: 'line-fund', disabled: locked, onChange: ev => { l.fundId = ev.target.value; l.accountId = ''; l.detailId = null; replaceRow('.line-account'); } });
      const accSel = accountSelect(d, l.fundId, e.type, l.accountId, { disabled: locked, onChange: ev => {
        l.accountId = ev.target.value; l.detailId = null;
        const a = Calc.byId(d.accountsChart, l.accountId);
        // 前年度繰越金は期首残高に含まれているので、既定で「口座を動かさない」にする
        if (a && a.isCarryover && e.type === 'income' && !locked && i === 0) { e.payment = 'none'; e.advance = null; if (!e.desc) e.desc = '前年度繰越金'; draw(); return; }
        replaceRow(detailOptions(d, l.fundId, l.accountId).length ? '.line-detail' : '.line-amount');
      } });
      const dopts = detailOptions(d, l.fundId, l.accountId);
      const detSel = select([{ value: '', label: dopts.length ? '(内訳を選ぶ)' : '—' }].concat(dopts), l.detailId || '', { class: 'line-detail', disabled: locked || !dopts.length, title: dopts.length ? '予算の内訳項目' : 'この科目には予算の内訳がありません', onChange: ev => l.detailId = ev.target.value || null });
      const amt = UI.amountInput(l.amount || '', { class: 'amount line-amount', readOnly: locked, style: { width: '110px' } });
      const syncAmt = () => { const r = Calc.parseAmount(amt.value); if (!isNaN(r.value)) l.amount = r.value; else if (r.empty) l.amount = 0; updTotal(); };
      amt.addEventListener('input', syncAmt); amt.addEventListener('change', syncAmt);
      const ldesc = el('input.inline.line-desc', { type: 'text', value: l.desc || '', placeholder: '行摘要(品名など)', disabled: locked, onChange: ev => l.desc = ev.target.value });
      // Enter で次の項目へ、最終行の行摘要で Enter / Tab すると行を追加
      amt.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); ldesc.focus(); } });
      ldesc.addEventListener('keydown', ev => {
        if (locked) return;
        if (ev.key === 'Enter' || (ev.key === 'Tab' && !ev.shiftKey && i === e.lines.length - 1)) {
          ev.preventDefault(); l.desc = ldesc.value;
          if (i === e.lines.length - 1) { e.lines.push(newLine(d, l.fundId)); drawLines(); }
          const nt = linesWrap.querySelectorAll('tbody tr')[i + 1]; if (nt) nt.querySelector('.line-account').focus();
        }
      });
      return el('tr', { dataset: { idx: i } }, [
        el('td.num.muted.line-no', String(i + 1)),
        el('td', fundSel), el('td', accSel), el('td', detSel), el('td.num', amt), el('td', ldesc),
        el('td.actions', el('button.btn.small.ghost.danger', { type: 'button', title: '行を削除', disabled: locked || e.lines.length <= 1, onClick: () => { e.lines.splice(i, 1); drawLines(); } }, '✕'))
      ]);
    };
    const drawLines = () => {
      const tbody = el('tbody');
      e.lines.forEach((_, i) => tbody.appendChild(buildRow(i, tbody)));
      totalOut = el('b.num', fmt(lineTotal()) + ' 円');
      const table = el('table.tbl.compact.voucher-lines', [
        el('thead', el('tr', [el('th', '#'), el('th', '会計区分'), el('th', '科目'), el('th', '内訳項目'), el('th.num', '金額'), el('th', '行摘要'), el('th', '')])),
        tbody,
        el('tfoot', el('tr.total', [el('td', { colspan: 4 }, '合計'), el('td.num', totalOut), el('td', { colspan: 2 }, el('span.muted', { style: { fontSize: '12px', fontWeight: 400 } }, '行摘要で Enter / Tab → 次の行'))]))
      ]);
      const wrap = el('div', [el('div.tbl-wrap', table), locked ? null : el('button.btn.small', { type: 'button', style: { marginTop: '6px' }, onClick: () => { e.lines.push(newLine(d, e.lines[e.lines.length - 1].fundId)); drawLines(); const trs = linesWrap.querySelectorAll('tbody tr'); trs[trs.length - 1].querySelector('.line-account').focus(); } }, '＋ 行を追加')]);
      if (linesWrap) linesWrap.replaceWith(wrap);
      linesWrap = wrap;
      return wrap;
    };

    const draw = () => {
      UI.clear(box); linesWrap = null;
      const grid = el('div.form-grid');
      const bankOpts = d.bankAccounts.map(b => ({ value: b.id, label: b.name }));
      grid.appendChild(field('日付', el('input', { type: 'date', value: e.date, disabled: locked || isSettlement, title: isSettlement ? '精算日は元の立替伝票の精算ブロック(またはまとめ精算)で変えてください' : '', onChange: ev => e.date = ev.target.value })));
      if (isSettlement) {
        box.appendChild(el('div.panel-head', [el('h2', '伝票の編集(立替精算 ' + (e.no || '') + ')'), el('button.btn.small', { type: 'button', onClick: () => { editingId = null; App.refresh(); } }, '編集をやめる')]));
        box.appendChild(el('div.note', '立替精算で自動作成された出金です。金額・口座・精算日は、元の立替伝票の「精算」ブロック(1 伝票の精算)または「立替」タブ(まとめ精算)で変えてください。ここではメモだけ変更できます。'));
        grid.appendChild(field('メモ', el('input', { type: 'text', value: e.memo || '', onChange: ev => e.memo = ev.target.value }), { wide: true }));
        box.appendChild(grid);
        box.appendChild(el('div.row', { style: { marginTop: '12px', justifyContent: 'flex-end' } }, el('button.btn.primary', { type: 'button', onClick: () => { editing.memo = e.memo; Store.commit(); editingId = null; App.refresh(); } }, '保存')));
        return;
      }
      if (blockRO && inSettlement) box.appendChild(el('div.note.warn', 'まとめ精算書 No.' + inSettlement.no + ' に含まれています。日付・金額・支払手段・明細行・精算の変更は「立替」タブで行ってください(精算書の削除または精算の取り消し)。'));
      // 種別(お金の向き)はセグメントで
      const setType = (t) => {
        e.type = t;
        if (e.type === 'transfer') { e.payment = 'bank'; e.advance = null; e.lines = []; }
        else { e.lines = e.lines.length ? e.lines.map(l => Object.assign(l, { accountId: '', detailId: null })) : [newLine(d)]; }
        if (e.type === 'income' && e.payment === 'advance') { e.payment = 'bank'; e.advance = null; }
        if (e.type !== 'income' && e.payment === 'none') { e.payment = 'bank'; e.bankAccountId = e.bankAccountId || (d.bankAccounts[0] || {}).id; }
        draw();
      };
      const seg = (cls, items, cur, onPick) => el('div.btn-group.' + cls, items.map(it => el('button.btn.small' + (it.value === cur ? '.on' : ''), { type: 'button', disabled: locked, dataset: { value: it.value }, title: it.hint || '', onClick: () => { if (it.value !== cur) onPick(it.value); } }, it.label)));
      grid.appendChild(field('種別(お金の向き)', seg('seg-type', [{ value: 'income', label: '収入', hint: 'お金が入ってきた' }, { value: 'expense', label: '支出', hint: 'お金を払った' }, { value: 'transfer', label: '振替', hint: '口座と口座(現金)の間でお金を動かした' }], e.type, setType)));
      if (e.type === 'transfer') {
        const amt = UI.amountInput(e.amount || '', { readOnly: locked });
        amt.addEventListener('change', () => { const r = Calc.parseAmount(amt.value); if (!isNaN(r.value)) e.amount = r.value; });
        grid.appendChild(field('金額(円)', amt));
        const okFrom = !!Calc.byId(d.bankAccounts, e.bankAccountId), okTo = !!Calc.byId(d.bankAccounts, e.toBankAccountId);
        if (editing && !okFrom) e.bankAccountId = ''; if (editing && !okTo) e.toBankAccountId = '';
        grid.appendChild(field('出金する口座', select((okFrom ? [] : [{ value: '', label: '口座を選ぶ' }]).concat(bankOpts), okFrom ? e.bankAccountId : '', { class: 'voucher-bank' + (editing && !okFrom ? ' invalid' : ''), onChange: ev => e.bankAccountId = ev.target.value })));
        grid.appendChild(field('入金する口座', select((okTo ? [] : [{ value: '', label: '口座を選ぶ' }]).concat(bankOpts), okTo ? e.toBankAccountId : (editing ? '' : (bankOpts[1] || bankOpts[0] || {}).value), { class: 'voucher-bank' + (editing && !okTo ? ' invalid' : ''), onChange: ev => e.toBankAccountId = ev.target.value })));
        if (!editing && !e.toBankAccountId) e.toBankAccountId = (bankOpts[1] || bankOpts[0] || {}).value;
        if (!editing && !okFrom) e.bankAccountId = (bankOpts[0] || {}).value;
        grid.appendChild(field('摘要', el('input', { type: 'text', value: e.desc || '', placeholder: '例: 小口現金の補充', onChange: ev => e.desc = ev.target.value }), { wide: true }));
        box._amt = amt;
      } else {
        // 「どこから払った?/どこに入った?」セグメント。「口座を動かさない」は前年度繰越金のときだけ現れる
        const payItems = e.type === 'expense'
          ? [{ value: 'bank', label: '通帳・現金から', hint: 'PTA の口座(現金を含む)から払った' }, { value: 'advance', label: '会員の立替', hint: 'いったん個人が払い、あとで精算する' }]
          : [{ value: 'bank', label: '通帳・現金に入金', hint: 'PTA の口座(現金を含む)に入った' }];
        if (e.payment === 'none') payItems.push({ value: 'none', label: '口座を動かさない(前年度繰越金)', hint: '期首残高にすでに含まれているので口座残高は増やさない' });
        grid.appendChild(field(e.type === 'expense' ? 'どこから払った?' : 'どこに入った?', seg('seg-pay', payItems, e.payment, (v) => { e.payment = v; if (v === 'advance') { e.advance = e.advance || { person: '', status: 'unsettled', settledDate: null, settledBankAccountId: null, settlementId: null }; } else e.advance = null; draw(); }), { wide: e.payment === 'none' }));
        if (e.payment === 'bank') {
          const bankOk = !!Calc.byId(d.bankAccounts, e.bankAccountId);
          if (!bankOk && editing) e.bankAccountId = '';
          grid.appendChild(field(e.type === 'expense' ? '支払った口座' : '入金された口座', select((bankOk || !editing ? [] : [{ value: '', label: '口座を選ぶ(元の口座' + Calc.tombstoneName(d, 'bank', editing.bankAccountId) + 'は削除されました)' }]).concat(bankOpts), bankOk ? e.bankAccountId : (editing ? '' : (bankOpts[0] || {}).value), { class: 'voucher-bank' + (!bankOk && editing ? ' invalid' : ''), onChange: ev => e.bankAccountId = ev.target.value })));
          if (!bankOk && !editing) e.bankAccountId = (bankOpts[0] || {}).value;
        }
        if (e.payment === 'advance') {
          const roster = d.advancePeople || [];
          const people = Array.from(new Set(roster.map(p => p.name).concat(Calc.advancePeople(d))));
          const inp = el('input', { type: 'text', value: e.advance.person || '', placeholder: roster.length ? '名簿から選ぶか入力' : '例: 立替者A(科目マスターの名簿にも登録できます)', list: 'advance-people', onChange: ev => { e.advance.person = ev.target.value.trim(); const m = roster.find(p => p.name === e.advance.person); e.advance.personId = m ? m.id : null; }, disabled: locked });
          grid.appendChild(field('立替者', [inp, el('datalist#advance-people', people.map(p => el('option', { value: p })))]));
          if (blockRO) {
            // まとめ精算書に属する(または精算書の無い精算済): 読み取り専用 + 立替タブへ
            grid.appendChild(field('精算', el('div.row', { style: { gap: '8px', alignItems: 'center' } }, [
              settled ? [UI.badge('精算済', 'ok'), el('span', editing.advance.settledDate + ' ' + Calc.bankName(d, editing.advance.settledBankAccountId))] : UI.badge('精算書 No.' + (inSettlement ? inSettlement.no : '?') + ' 作成済(承認待ち)', 'info'),
              inSettlement ? el('span.muted', 'まとめ精算書 No.' + inSettlement.no + '(' + inSettlement.entryIds.length + ' 伝票)') : null,
              el('button.btn.small', { type: 'button', onClick: () => App.show('advance') }, '立替タブで扱う')
            ]), { wide: true }));
          } else {
            grid.appendChild(field('精算', seg('seg-settle', [{ value: 'unsettled', label: '未精算', hint: 'まだ立替者に払っていない' }, { value: 'settled', label: '精算済', hint: '口座から立替者へ支払った(出金伝票が自動で作られます)' }], stl.status, (v) => { stl.status = v; draw(); })));
            if (stl.status === 'settled') {
              grid.appendChild(field('精算日', el('input.settle-date', { type: 'date', value: stl.settledDate, onChange: ev => stl.settledDate = ev.target.value })));
              grid.appendChild(field('精算口座', select((stl.settledBankAccountId ? [] : [{ value: '', label: '(選んでください)' + (editing && editing.advance.settledBankAccountId ? ' 元の口座' + Calc.tombstoneName(d, 'bank', editing.advance.settledBankAccountId) + 'は削除されました' : '') }]).concat(d.bankAccounts.map(b => ({ value: b.id, label: b.name }))), stl.settledBankAccountId, { class: 'settle-bank' + (stl.settledBankAccountId ? '' : ' invalid'), onChange: ev => stl.settledBankAccountId = ev.target.value })));
            }
            const checks = el('div.row', { style: { gap: '14px', flexWrap: 'wrap' } }, [
              el('label.check', [el('input.settle-form', { type: 'checkbox', checked: stl.formIssued, onChange: ev => stl.formIssued = ev.target.checked }), '精算書を作成した']),
              stl.approvals.map(a => el('label.check', [el('input.settle-approve', { type: 'checkbox', checked: a.checked, onChange: ev => { a.checked = ev.target.checked; } }), '承認を受けた(' + a.role + ')']))
            ]);
            grid.appendChild(field('精算書・承認', checks, { wide: true, hint: single ? '精算書 No.' + single.no + '(印刷・まとめ精算は「立替」タブ)' : '保存すると、この伝票 1 枚の精算書が自動で作られます(精算済にしたとき、またはチェックを付けたとき。No は自動)' }));
            if (stl.status === 'settled' && stl.approvals.some(a => !a.checked)) grid.appendChild(el('div.inline-reason', { style: { gridColumn: '1 / -1' } }, stl.approvals.filter(a => !a.checked).map(a => '「' + a.role + '」').join('と') + 'の承認が未チェックです(保存はできます)'));
          }
        }
        grid.appendChild(field('摘要(相手先・用件)', el('input', { type: 'text', value: e.desc || '', placeholder: '例: ○○ストア 運動会の買い出し', onChange: ev => e.desc = ev.target.value }), { wide: true }));
        grid.appendChild(field('領収書', el('label.check', [el('input', { type: 'checkbox', checked: e.receipt !== false, onChange: ev => e.receipt = ev.target.checked }), 'あり'])));
        if (e.type === 'income' && e.payment === 'none') grid.appendChild(el('div.note', { style: { gridColumn: '1 / -1' } }, ['「口座を動かさない」収入です。前年度繰越金のように、口座の期首残高にすでに含まれている金額を記録するときに使います(口座残高は増えません)。', e.auto === 'carryover' ? [' ', UI.badge('期首残高と連動', 'accent'), ' 口座タブの期首残高を変えると金額が自動で追随します。'] : null]));
      }
      grid.appendChild(field('メモ', el('input', { type: 'text', value: e.memo || '', onChange: ev => e.memo = ev.target.value }), { wide: true }));
      const inc = editing ? Calc.incompleteItems(d).find(x => x.kind === 'voucher' && x.id === editing.id) : null;
      if (inc) box.appendChild(el('div.note.error', { style: { marginBottom: '10px' } }, ['この伝票は直す必要があります(赤枠の項目を選び直して保存してください): ', el('ul', { style: { margin: '4px 0 0 16px' } }, inc.reasons.map(r => el('li', r)))]));
      box.appendChild(el('div.panel-head', [el('h2', editing ? '伝票の編集 ' + (e.no || '') : '伝票を登録'), editing ? el('button.btn.small', { type: 'button', onClick: () => { editingId = null; App.refresh(); } }, '編集をやめる') : el('span.muted', '1 回の登録 = 1 枚の伝票(通帳の 1 行)。明細行で科目を複数選べます。立替は口座を動かさず「未精算」として積まれます。')]));
      box.appendChild(grid);
      if (e.type !== 'transfer') {
        box.appendChild(el('h3', { style: { margin: '14px 0 6px' } }, '明細行'));
        box.appendChild(drawLines());
      }
      // 不完全な伝票: 未選択(選択肢に無い)の科目・内訳・口座を赤枠で示す
      if (inc) box.querySelectorAll('select.line-account, select.line-detail, select.line-fund, select.voucher-bank').forEach(sel => { if (!sel.value && !sel.disabled) sel.classList.add('invalid'); });
      box.appendChild(el('div.row', { style: { marginTop: '12px', justifyContent: 'flex-end' } }, [
        editing ? el('button.btn.danger', { type: 'button', disabled: locked, title: locked ? 'まとめ精算書に含まれているため削除できません(先に「立替」タブで精算書を削除してください)' : '', onClick: async () => { if (await confirm(single ? 'この伝票を削除しますか?' + (settled ? ' 精算の出金伝票と精算書 No.' + single.no + ' も削除されます。' : ' 精算書 No.' + single.no + ' も削除されます。') : 'この伝票を削除しますか?', { danger: true, okLabel: '削除' })) { Calc.detachVoucherSettlement(d, editing); d.entries = d.entries.filter(x => x.id !== editing.id); Store.commit(); editingId = null; App.refresh(); } } }, '削除') : null,
        el('button.btn.primary', { type: 'button', onClick: () => save(d, e, editing, box, blockRO ? null : stl) }, editing ? '保存' : '登録する')
      ]));
    };
    draw();
    return box;
  }

  function save(d, e, editing, box, stl) {
    const modeNow = editing ? Calc.voucherSettlementMode(d, editing) : 'none';
    const lockedNow = editing && editing.advance && (modeNow === 'multi' || (editing.advance.status === 'settled' && modeNow === 'none'));
    if (lockedNow) {
      // 伝票単位のロック: 日付・種別・支払手段・立替者・明細行は元のまま(摘要・メモ・領収書だけ変更可)
      e.lines = JSON.parse(JSON.stringify(editing.lines || Calc.linesOf(editing))); e.payment = editing.payment; e.type = editing.type; e.date = editing.date; e.advance = JSON.parse(JSON.stringify(editing.advance));
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || '')) { toast('日付を入力してください', 'error'); return; }
    if (e.type === 'transfer') {
      if (!lockedNow) { const v = UI.readAmount(box._amt, '金額'); if (v === null) return; e.amount = v; }
      if (e.amount <= 0) { toast('金額は 1 円以上で入力してください', 'error'); return; }
      if (!e.bankAccountId || !e.toBankAccountId) { toast('口座を選んでください', 'error'); return; }
      if (e.bankAccountId === e.toBankAccountId) { toast('出金する口座と入金する口座が同じです', 'error'); return; }
      e.lines = []; e.payment = 'bank'; e.advance = null;
    } else {
      if (!lockedNow && box) {
        const inputs = box.querySelectorAll('.line-amount');
        for (let i = 0; i < inputs.length; i++) { const v = UI.readAmount(inputs[i], (i + 1) + ' 行目の金額'); if (v === null) return; e.lines[i].amount = v; }
      }
      // 2 行目以降の空行(科目なし・金額 0)は捨てる
      e.lines = e.lines.filter((l, i) => i === 0 || l.accountId || l.amount);
      if (!e.lines.length || !e.lines[0].accountId) { toast('1 行目の科目を選んでください', 'error'); return; }
      // 前年度繰越金: 期首残高から自動作成済みの会計区分には、新しく手入力させない(二重計上の防止)
      if (!editing && e.type === 'income') {
        for (const l of e.lines) {
          const a = Calc.byId(d.accountsChart, l.accountId);
          if (a && (a.isCarryover || a.name === '前年度繰越金') && d.entries.some(x => x.auto === 'carryover' && x.autoFundId === a.fundId)) {
            toast(Calc.fundName(d, a.fundId) + 'の前年度繰越金は、口座タブの期首残高から自動作成済みです(金額は期首残高を直すと追随します)。二重計上になるため登録しません', 'error', 6000); return;
          }
        }
      }
      for (let i = 0; i < e.lines.length; i++) {
        const l = e.lines[i];
        if (!l.accountId) { toast((i + 1) + ' 行目の科目を選んでください', 'error'); return; }
        const a = Calc.byId(d.accountsChart, l.accountId);
        if (!a || a.side !== e.type || a.fundId !== l.fundId) { toast((i + 1) + ' 行目の科目が種別・会計区分と合いません', 'error'); return; }
        if (Calc.toInt(l.amount) <= 0) { toast((i + 1) + ' 行目の金額は 1 円以上で入力してください', 'error'); return; }
        l.amount = Calc.toInt(l.amount);
      }
      if (e.payment === 'none' && e.type !== 'income') { toast('「口座を動かさない」は収入(前年度繰越金など)にだけ使えます', 'error'); return; }
      if (e.payment === 'bank' && !e.bankAccountId) { toast('口座を選んでください', 'error'); return; }
      if (e.payment === 'advance' && !e.advance.person) { toast('立替者の名前を入力してください', 'error'); return; }
      if (e.payment !== 'bank') e.bankAccountId = null;
      e.toBankAccountId = null;
      e.amount = Calc.sum(e.lines, l => l.amount);
    }
    // 精算ブロックの入力検査(データを変える前に)
    const useStl = !lockedNow && e.payment === 'advance' && stl;
    if (useStl && stl.status === 'settled') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(stl.settledDate || '')) { toast('精算日を入力してください', 'error'); return; }
      if (!Calc.byId(d.bankAccounts, stl.settledBankAccountId)) { toast('精算口座を選んでください', 'error'); return; }
      if (stl.settledDate < e.date) toast('精算日が立替日より前です', 'error', 3500);
      if (!Calc.inPeriod(stl.settledDate, d.org)) toast('精算日が会計期間(' + d.org.startDate + '〜' + d.org.endDate + ')の外です', 'error', 3500);
    }
    if (!Calc.inPeriod(e.date, d.org)) toast('会計期間(' + d.org.startDate + '〜' + d.org.endDate + ')の外の日付です', 'error', 3500);
    // 立替でなくなった伝票に 1伝票=1精算書 が付いていたら、出金伝票・精算書ごと片付ける
    if (editing && editing.payment === 'advance' && e.payment !== 'advance') Calc.detachVoucherSettlement(d, editing);
    let target;
    if (editing) { Object.assign(editing, e); target = editing; toast('保存しました', 'ok'); }
    else { e.id = Calc.uid('e'); e.no = Calc.nextVoucherNo(d); d.entries.push(e); target = e; toast('伝票 ' + e.no + ' を登録しました', 'ok'); }
    if (useStl) {
      try { const s = Calc.applyVoucherSettlement(d, target, stl); if (s && stl.status === 'settled') toast('精算を記録しました(精算書 No.' + s.no + '・出金伝票を自動作成)', 'ok', 3500); }
      catch (err) { toast(err.message, 'error', 4000); }
    }
    Store.commit(); editingId = null; App.refresh();
  }

  // ---------- 一覧(伝票単位) ----------
  function renderList(d) {
    const list = sf.apply(d.entries);
    const csvName = (suffix) => (d.org.name || 'PTA') + '_' + d.org.fiscalYearLabel + '_記録一覧' + suffix + '.csv';
    const byDate = (rows) => rows.slice().sort((a, b) => a.date.localeCompare(b.date) || (a.no || '').localeCompare(b.no || ''));
    const filters = el('div.row', [
      el('span.muted', { style: { fontSize: '12.5px' } }, '列の見出しをクリックで並び替え、▼ で絞り込み'),
      sf.hasFilter() ? el('button.btn.small', { type: 'button', title: '表示中(フィルタ後)の伝票だけを書き出します', onClick: () => Store.downloadText(Calc.entriesCSV(d, byDate(list)), csvName('_表示中'), 'text/csv') }, 'CSV(表示中 ' + list.length + ' 枚)') : null,
      el('button.btn.small', { type: 'button', title: '全伝票を書き出します(1 行 = 明細行)', onClick: () => Store.downloadText(Calc.entriesCSV(d, byDate(d.entries)), csvName(''), 'text/csv') }, sf.hasFilter() ? 'CSV(全件)' : 'CSV書き出し(行単位)')
    ]);
    const tb = el('tbody');
    // 1伝票=1精算書 の出金伝票は独立行にせず、元の立替伝票の下に従属行で出す(元の伝票が一覧に出ているとき。種別フィルタ「立替精算」のときは独立行)
    const payoutParent = new Map();
    for (const s of d.advances.settlements) if (s.entryIds.length === 1) { const p = Calc.payoutOf(d, s); if (p) payoutParent.set(p.id, s.entryIds[0]); }
    const listIds = new Set(list.map(e => e.id));
    let shown = 0;
    const linesRow = (e, ls) => el('tr.detail.lines', el('td', { colspan: 10 }, el('table.tbl.compact', [
      el('thead', el('tr', [el('th', '#'), el('th', '会計区分'), el('th', '科目'), el('th', '内訳項目'), el('th.num', '金額'), el('th', '行摘要')])),
      el('tbody', ls.map((l, i) => el('tr', [el('td.num.muted', String(i + 1)), el('td', Calc.fundName(d, l.fundId)), el('td', Calc.accountName(d, l.accountId)), el('td.muted', Calc.detailName(d, l.detailId)), el('td.num', fmt(l.amount)), el('td', l.desc || '')]))),
      el('tfoot', el('tr.total', [el('td', { colspan: 4 }, '伝票合計'), el('td.num', fmt(Calc.voucherTotal(e))), el('td', e.memo ? 'メモ: ' + e.memo : '')]))
    ])));
    for (const e of list) {
      const typeF = sf.state.filters.type;
      if (e.type === 'settlement' && !(typeF && typeF.has(TYPE.settlement)) && payoutParent.has(e.id) && listIds.has(payoutParent.get(e.id))) continue;
      shown++;
      const adv = e.advance;
      const ls = Calc.linesOf(e);
      const open = expanded.has(e.id);
      const arrow = el('span', { style: { marginRight: '4px', color: 'var(--ink-3)' } }, ls.length ? (open ? '▾' : '▸') : ' ');
      // 展開/折りたたみは該当行の DOM だけ差し替える(全体を再描画するとスクロール位置が先頭に戻るため)
      const row = el('tr.voucher-row' + (e.id === editingId ? '.sel' : ''), { style: { cursor: 'pointer' }, onClick: (ev) => {
        if (ev.target.closest('button') || !ls.length) return;
        const next = row.nextElementSibling;
        if (expanded.has(e.id)) { expanded.delete(e.id); if (next && next.classList.contains('lines')) next.remove(); arrow.textContent = '▸'; }
        else { expanded.add(e.id); row.parentNode.insertBefore(linesRow(e, ls), next); arrow.textContent = '▾'; }
      } }, [
        el('td.nowrap', [arrow, e.date]),
        el('td.muted.nowrap', e.no || ''),
        el('td', UI.badge(TYPE[e.type] || e.type, e.type === 'income' ? 'ok' : e.type === 'expense' ? 'warn' : 'info')),
        el('td', [e.desc || '', e.carriedOver ? [' ', UI.badge('前年度から', 'info')] : null]),
        el('td', Calc.voucherAccountsLabel(d, e)),
        el('td.num', el('b', fmt(Calc.voucherTotal(e)))),
        el('td', e.type === 'transfer' ? el('span.muted', Calc.bankName(d, e.bankAccountId) + ' → ' + Calc.bankName(d, e.toBankAccountId)) : e.payment === 'advance' ? el('span.muted', '立替') : e.payment === 'none' ? el('span.muted', PAY.none) : Calc.bankName(d, e.bankAccountId)),
        el('td', e.payment === 'advance' && adv ? [adv.person || '(名前なし)', ' ', UI.badge(adv.status === 'settled' ? '精算済' : '未精算', adv.status === 'settled' ? 'ok' : 'warn')] : ''),
        el('td', { style: { textAlign: 'center' } }, e.type === 'transfer' || e.type === 'settlement' ? '' : (e.receipt ? '✓' : el('span.muted', '—'))),
        el('td.actions', el('button.btn.small', { type: 'button', onClick: () => { editingId = e.id; App.refresh(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, '編集'))
      ]);
      tb.appendChild(row);
      if (open && ls.length) tb.appendChild(linesRow(e, ls));
      // 精算済の立替: 従属行「↳ 精算 日付 口座 金額」
      if (adv && adv.status === 'settled' && e.payment === 'advance') {
        const s = adv.settlementId ? Calc.byId(d.advances.settlements, adv.settlementId) : null;
        const p = Calc.payoutOf(d, s);
        const multi = s && s.entryIds.length > 1;
        tb.appendChild(el('tr.detail.sub', { title: p ? '出金伝票 ' + (p.no || '') : '' }, el('td', { colspan: 10, style: { paddingLeft: '28px' } }, [
          '↳ 精算 ' + (adv.settledDate || '') + ' ' + Calc.bankName(d, adv.settledBankAccountId) + ' ' + fmt(multi && p ? p.amount : Calc.voucherTotal(e)) + ' 円',
          s ? el('span.muted', '　精算書 No.' + s.no + (multi ? '(まとめ精算 ' + s.entryIds.length + ' 伝票分の出金)' : '') + (p ? '　出金伝票 ' + (p.no || '') : '')) : null
        ])));
      }
    }
    const total = { income: 0, expense: 0 };
    for (const e of list) if (total[e.type] !== undefined && !e.carriedOver) total[e.type] += Calc.voucherTotal(e);
    return el('div.panel', [
      el('div.panel-head', [el('h3', '伝票一覧 ' + shown + ' 枚' + (sf.hasFilter() ? ' / 全 ' + d.entries.length + ' 枚' : '')), filters]),
      sf.chips(),
      el('div.row.muted', { style: { marginBottom: '8px', fontSize: '12.5px' } }, ['表示中の収入 ' + fmt(total.income) + ' 円 ／ 支出 ' + fmt(total.expense) + ' 円', el('span', '行をクリックすると明細行を展開、「編集」で上のフォームに読み込みます。精算済の立替は下に「↳ 精算」行(出金伝票)が付きます')]),
      el('div.tbl-wrap', el('table.tbl.compact.sf-table', [el('thead', sf.headerRow(d.entries)), list.length ? tb : el('tbody', el('tr', el('td', { colspan: 10 }, el('div.empty', sf.hasFilter() ? '条件に合う伝票がありません(フィルタを解除してください)' : '伝票がありません'))))]))
    ]);
  }

  return { id: 'entries', title: '日々の記録', render, sf };
})();
