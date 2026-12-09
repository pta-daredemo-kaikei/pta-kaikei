/* tab_entries.js — 日々の記録(伝票形式: ヘッダ + 明細行) */
var TabEntries = (function () {
  'use strict';
  const { el, select, field, fmt, toast, confirm, App } = UI;
  const TYPE = { income: '収入', expense: '支出', transfer: '振替', settlement: '立替精算' };
  const PAY = { bank: '口座', advance: '立替', none: '口座を動かさない' };
  let editingId = null;
  const expanded = new Set();
  let filter = { month: '', q: '', accountId: '', type: '' };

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
    // 精算書に含まれている立替は伝票単位でロック(日付・金額・支払手段・明細行の追加削除も不可)
    const locked = !!(settled || inSettlement);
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
      grid.appendChild(field('日付', el('input', { type: 'date', value: e.date, disabled: locked && !isSettlement, onChange: ev => e.date = ev.target.value })));
      if (isSettlement) {
        box.appendChild(el('div.panel-head', [el('h2', '伝票の編集(立替精算 ' + (e.no || '') + ')'), el('button.btn.small', { type: 'button', onClick: () => { editingId = null; App.refresh(); } }, '編集をやめる')]));
        box.appendChild(el('div.note', '立替精算で自動作成された出金です。内容の変更は「立替」タブで精算を取り消してから行ってください。日付とメモだけ変更できます。'));
        grid.appendChild(field('メモ', el('input', { type: 'text', value: e.memo || '', onChange: ev => e.memo = ev.target.value }), { wide: true }));
        box.appendChild(grid);
        box.appendChild(el('div.row', { style: { marginTop: '12px', justifyContent: 'flex-end' } }, el('button.btn.primary', { type: 'button', onClick: () => { Object.assign(editing, { date: e.date, memo: e.memo }); Store.commit(); editingId = null; App.refresh(); } }, '保存')));
        return;
      }
      if (inSettlement && !settled) box.appendChild(el('div.note.warn', '精算書 No.' + inSettlement.no + ' に含まれています。日付・金額・支払手段・明細行を変えるには、先に「立替」タブで精算書を削除してください。'));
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
          if (settled) grid.appendChild(field('精算状況', el('div', [UI.badge('精算済', 'ok'), ' ', editing.advance.settledDate, ' ', Calc.bankName(d, editing.advance.settledBankAccountId)])));
          else if (inSettlement) grid.appendChild(field('精算状況', el('div', [UI.badge('精算書 No.' + inSettlement.no + ' 作成済', 'info')])));
          else grid.appendChild(field('精算状況', el('div', UI.badge('未精算', 'warn'))));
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
        editing ? el('button.btn.danger', { type: 'button', disabled: locked, title: settled ? '精算済の立替は削除できません(先に精算を取り消してください)' : inSettlement ? '精算書に含まれているため削除できません(先に精算書を削除してください)' : '', onClick: async () => { if (await confirm('この伝票を削除しますか?', { danger: true, okLabel: '削除' })) { d.entries = d.entries.filter(x => x.id !== editing.id); Store.commit(); editingId = null; App.refresh(); } } }, '削除') : null,
        el('button.btn.primary', { type: 'button', onClick: () => save(d, e, editing, box) }, editing ? '保存' : '登録する')
      ]));
    };
    draw();
    return box;
  }

  function save(d, e, editing, box) {
    const lockedNow = editing && editing.advance && (editing.advance.status === 'settled' || editing.advance.settlementId);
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
    if (!Calc.inPeriod(e.date, d.org)) toast('会計期間(' + d.org.startDate + '〜' + d.org.endDate + ')の外の日付です', 'error', 3500);
    if (editing) { Object.assign(editing, e); toast('保存しました', 'ok'); }
    else { e.id = Calc.uid('e'); e.no = Calc.nextVoucherNo(d); d.entries.push(e); toast('伝票 ' + e.no + ' を登録しました', 'ok'); }
    Store.commit(); editingId = null; App.refresh();
  }

  // ---------- 一覧(伝票単位) ----------
  function filtered(d) {
    let list = d.entries.slice();
    if (filter.month) list = list.filter(e => (e.date || '').startsWith(filter.month));
    if (filter.type) list = list.filter(e => e.type === filter.type);
    if (filter.accountId) list = list.filter(e => Calc.linesOf(e).some(l => l.accountId === filter.accountId));
    if (filter.q) {
      const q = filter.q.toLowerCase();
      list = list.filter(e => [e.desc, e.memo, e.no, e.advance && e.advance.person, String(Calc.voucherTotal(e))].concat(Calc.linesOf(e).flatMap(l => [Calc.accountName(d, l.accountId), l.desc, String(l.amount)])).filter(Boolean).some(s => String(s).toLowerCase().includes(q)));
    }
    list.sort((a, b) => b.date.localeCompare(a.date) || (b.no || '').localeCompare(a.no || ''));
    return list;
  }

  function renderList(d) {
    const list = filtered(d);
    const months = Calc.periodMonths(d.org.startDate, d.org.endDate);
    const accOpts = Calc.sortByOrder(d.accountsChart).map(a => ({ value: a.id, label: Calc.fundName(d, a.fundId) + ' / ' + a.name }));
    const filters = el('div.row', [
      select([{ value: '', label: 'すべての月' }].concat(months.map(m => ({ value: m.key, label: m.year + '年' + m.label }))), filter.month, { onChange: ev => { filter.month = ev.target.value; App.refresh(); } }),
      select([{ value: '', label: 'すべての種別' }].concat(Object.keys(TYPE).map(k => ({ value: k, label: TYPE[k] }))), filter.type, { onChange: ev => { filter.type = ev.target.value; App.refresh(); } }),
      select([{ value: '', label: 'すべての科目' }].concat(accOpts), filter.accountId, { onChange: ev => { filter.accountId = ev.target.value; App.refresh(); } }),
      (() => { const i = el('input', { type: 'search', value: filter.q, placeholder: '検索(摘要・科目・立替者・金額・伝票No)', style: { width: '220px' } }); i.addEventListener('change', () => { filter.q = i.value; App.refresh(); }); return i; })(),
      el('button.btn.small', { type: 'button', onClick: () => { Store.downloadText(Calc.entriesCSV(d, list.slice().reverse()), (d.org.name || 'PTA') + '_' + d.org.fiscalYearLabel + '_記録一覧.csv', 'text/csv'); } }, 'CSV書き出し(行単位)')
    ]);
    const tb = el('tbody');
    for (const e of list) {
      const adv = e.advance;
      const ls = Calc.linesOf(e);
      const open = expanded.has(e.id);
      tb.appendChild(el('tr.voucher-row' + (e.id === editingId ? '.sel' : ''), { style: { cursor: 'pointer' }, onClick: (ev) => { if (ev.target.closest('button')) return; if (open) expanded.delete(e.id); else expanded.add(e.id); App.refresh(); } }, [
        el('td.nowrap', [el('span', { style: { marginRight: '4px', color: 'var(--ink-3)' } }, ls.length ? (open ? '▾' : '▸') : ' '), e.date]),
        el('td.muted.nowrap', e.no || ''),
        el('td', UI.badge(TYPE[e.type] || e.type, e.type === 'income' ? 'ok' : e.type === 'expense' ? 'warn' : 'info')),
        el('td', [e.desc || '', e.carriedOver ? [' ', UI.badge('前年度から', 'info')] : null]),
        el('td', Calc.voucherAccountsLabel(d, e)),
        el('td.num', el('b', fmt(Calc.voucherTotal(e)))),
        el('td', e.type === 'transfer' ? '' : e.payment === 'advance' ? ['立替: ' + (adv ? adv.person : ''), ' ', UI.badge(adv && adv.status === 'settled' ? '精算済' : '未精算', adv && adv.status === 'settled' ? 'ok' : 'warn')] : e.payment === 'none' ? el('span.muted', PAY.none) : Calc.bankName(d, e.bankAccountId)),
        el('td', { style: { textAlign: 'center' } }, e.type === 'transfer' || e.type === 'settlement' ? '' : (e.receipt ? '✓' : el('span.muted', '—'))),
        el('td.actions', el('button.btn.small', { type: 'button', onClick: () => { editingId = e.id; App.refresh(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, '編集'))
      ]));
      if (open && ls.length) {
        const inner = el('table.tbl.compact', [
          el('thead', el('tr', [el('th', '#'), el('th', '会計区分'), el('th', '科目'), el('th', '内訳項目'), el('th.num', '金額'), el('th', '行摘要')])),
          el('tbody', ls.map((l, i) => el('tr', [el('td.num.muted', String(i + 1)), el('td', Calc.fundName(d, l.fundId)), el('td', Calc.accountName(d, l.accountId)), el('td.muted', Calc.detailName(d, l.detailId)), el('td.num', fmt(l.amount)), el('td', l.desc || '')]))),
          el('tfoot', el('tr.total', [el('td', { colspan: 4 }, '伝票合計'), el('td.num', fmt(Calc.voucherTotal(e))), el('td', e.memo ? 'メモ: ' + e.memo : '')]))
        ]);
        tb.appendChild(el('tr.detail', el('td', { colspan: 9 }, inner)));
      }
    }
    const total = { income: 0, expense: 0 };
    for (const e of list) if (total[e.type] !== undefined && !e.carriedOver) total[e.type] += Calc.voucherTotal(e);
    return el('div.panel', [
      el('div.panel-head', [el('h3', '伝票一覧 ' + list.length + ' 枚'), filters]),
      el('div.row.muted', { style: { marginBottom: '8px', fontSize: '12.5px' } }, ['表示中の収入 ' + fmt(total.income) + ' 円 ／ 支出 ' + fmt(total.expense) + ' 円', el('span', '行をクリックすると明細行を展開、「編集」で上のフォームに読み込みます')]),
      list.length ? el('div.tbl-wrap', el('table.tbl.compact', [el('thead', el('tr', [el('th', '日付'), el('th', 'No'), el('th', '種別'), el('th', '摘要'), el('th', '科目'), el('th.num', '合計'), el('th', '支払手段・口座'), el('th', '領収書'), el('th', '')])), tb])) : el('div.empty', '該当する伝票がありません')
    ]);
  }

  return { id: 'entries', title: '日々の記録', render };
})();
