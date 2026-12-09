/* tab_master.js — 科目マスター(会計区分・区分・科目) */
var TabMaster = (function () {
  'use strict';
  const { el, select, field, toast, confirm, prompt, App } = UI;
  let fundId = 'general', side = 'expense';

  function isUsed(d, accId) {
    if (d.entries.some(e => Calc.linesOf(e).some(l => l.accountId === accId))) return true;
    for (const fid in d.budget) for (const s of ['income', 'expense']) if ((d.budget[fid][s] || []).some(l => l.accountId === accId)) return true;
    return false;
  }

  function render(main) {
    const d = Store.data;
    if (!d.funds.find(f => f.id === fundId)) fundId = d.funds[0].id;

    // 会計区分
    const fundsPanel = el('div.panel', [
      el('div.panel-head', [el('h2', '会計区分'), el('button.btn.small', { type: 'button', onClick: addFund }, '＋ 特別会計を追加')]),
      el('div.row', d.funds.map(f => el('span.row', { style: { gap: '4px' } }, [
        el('input', { type: 'text', value: f.name, style: { width: '200px' }, onChange: e => { f.name = e.target.value.trim() || f.name; Store.commit(); } }),
        el('span.pill', f.type === 'general' ? '一般' : '特別'),
        f.type === 'special' ? el('button.btn.small.ghost.danger', { type: 'button', title: '削除', onClick: () => removeFund(f) }, '削除') : null
      ])))
    ]);
    main.appendChild(fundsPanel);

    // 区分(カテゴリ)
    const cats = Calc.sortByOrder(d.categories.filter(c => c.side === side));
    const catBody = el('tbody');
    cats.forEach((c, i) => {
      const used = d.accountsChart.filter(a => a.categoryId === c.id).length;
      catBody.appendChild(el('tr', { dataset: { idx: i } }, [
        el('td.grip', '⋮⋮'),
        el('td', el('input.inline', { type: 'text', value: c.name, onChange: e => { c.name = e.target.value.trim() || c.name; Store.commit(); } })),
        el('td.num', used + ' 科目'),
        el('td.actions', el('button.btn.small.ghost.danger', { type: 'button', onClick: async () => { if (await confirmDelete('区分', c.name, used, '属している科目は「区分なし」になります')) { Calc.addTombstone(d, 'category', c.id, c.name); d.categories = d.categories.filter(x => x !== c); d.accountsChart.forEach(a => { if (a.categoryId === c.id) a.categoryId = null; }); Store.commit(); App.refresh(); } } }, '削除'))
      ]));
    });
    UI.enableRowDrag(catBody, (from, to) => { UI.moveItem(cats, from, to); cats.forEach((c, i) => c.order = i + 1); Store.commit(); App.refresh(); });

    // 科目一覧
    const accs = Calc.sortByOrder(d.accountsChart.filter(a => a.fundId === fundId && a.side === side));
    const catOpts = cats.map(c => ({ value: c.id, label: c.name }));
    const accBody = el('tbody');
    accs.forEach((a, i) => {
      const used = isUsed(d, a.id);
      accBody.appendChild(el('tr', { dataset: { idx: i } }, [
        el('td.grip', '⋮⋮'),
        el('td', el('input.inline', { type: 'text', value: a.code, style: { width: '60px' }, onChange: e => { a.code = e.target.value.trim(); Store.commit(); } })),
        el('td', el('input.inline', { type: 'text', value: a.name, class: a.active ? 'inline' : 'inline inactive', onChange: e => { a.name = e.target.value.trim() || a.name; Store.commit(); } })),
        el('td', select([{ value: '', label: '(なし)' }].concat(catOpts), a.categoryId || '', { onChange: e => { a.categoryId = e.target.value || null; Store.commit(); } })),
        el('td', el('input.inline', { type: 'text', value: a.defaultNote || '', placeholder: '既定の備考', onChange: e => { a.defaultNote = e.target.value; Store.commit(); } })),
        el('td', { style: { textAlign: 'center' } }, el('input', { type: 'checkbox', checked: a.active !== false, title: '有効', onChange: e => { a.active = e.target.checked; Store.commit(); App.refresh(); } })),
        el('td', { style: { textAlign: 'center' } }, side === 'expense'
          ? el('input', { type: 'checkbox', checked: !!a.isBalancing, title: '差額調整科目(予算の収入合計−支出合計を自動で埋める)', onChange: e => { if (e.target.checked) accs.forEach(x => x.isBalancing = false); a.isBalancing = e.target.checked; Store.commit(); App.refresh(); if (e.target.checked) toast('「' + a.name + '」を差額調整科目にしました。予算タブで収入合計−支出合計を自動で埋めます', 'ok', 4000); } })
          : el('input', { type: 'checkbox', checked: !!a.isCarryover, title: '前年度繰越金(年度繰越のとき自動で予算にセット)', onChange: e => { if (e.target.checked) accs.forEach(x => x.isCarryover = false); a.isCarryover = e.target.checked; Store.commit(); App.refresh(); } })),
        el('td.actions', el('button.btn.small.ghost.danger', { type: 'button', title: used ? '使われている科目です。削除の代わりに「無効」にすると、過去の伝票はそのまま・新しい伝票では選べなくなります' : '', onClick: async () => { const n = Calc.referenceCount(d, 'account', a.id); const r = await confirmDeleteOrDisable('科目', a.name, n, '伝票・予算行'); if (r === 'disable') { a.active = false; Store.commit(); toast('「' + a.name + '」を無効にしました(過去の伝票はそのまま、新しい伝票では選べません)', 'ok'); App.refresh(); } else if (r === 'delete') { Calc.addTombstone(d, 'account', a.id, a.name); d.accountsChart = d.accountsChart.filter(x => x !== a); Store.commit(); App.refresh(); } } }, '削除'))
      ]));
    });
    UI.enableRowDrag(accBody, (from, to) => { UI.moveItem(accs, from, to); accs.forEach((a, i) => a.order = i + 1); Store.commit(); App.refresh(); });

    const fundTabs = el('div.subtabs', d.funds.map(f => el('button.btn.small' + (f.id === fundId ? '.on' : ''), { type: 'button', onClick: () => { fundId = f.id; App.refresh(); } }, f.name)));
    const sideTabs = el('div.btn-group', [
      el('button.btn.small' + (side === 'income' ? '.on' : ''), { type: 'button', onClick: () => { side = 'income'; App.refresh(); } }, '収入'),
      el('button.btn.small' + (side === 'expense' ? '.on' : ''), { type: 'button', onClick: () => { side = 'expense'; App.refresh(); } }, '支出')
    ]);

    main.appendChild(el('div.panel', [
      el('div.panel-head', [el('div.row', [el('h2', '科目'), fundTabs]), el('div.row', [sideTabs,
        el('button.btn.small', { type: 'button', onClick: async () => { const n = Calc.applyStandardChart(d, fundId); Store.commit(); toast(n ? '標準科目を ' + n + ' 件追加しました' : '標準科目はすでに入っています'); App.refresh(); } }, '標準科目を読み込む')])]),
      el('p.muted', side === 'expense' ? '「調整」にチェックした科目(通常は予備費)は、予算の収入合計と支出合計の差額を自動で埋めます。' : '「繰越」にチェックした科目(通常は前年度繰越金)は、年度繰越のとき前年度の残高が自動で予算にセットされます。'),
      el('div.grid', { style: { gridTemplateColumns: 'minmax(220px, 280px) 1fr' } }, [
        el('div', [
          el('div.panel-head', [el('h3', '区分'), el('button.btn.small', { type: 'button', onClick: addCategory }, '＋ 区分')]),
          cats.length ? el('table.tbl.compact', [el('thead', el('tr', [el('th', ''), el('th', '区分名'), el('th.num', '件数'), el('th', '')])), catBody]) : el('div.empty', '区分がありません')
        ]),
        el('div', [
          el('div.panel-head', [el('h3', side === 'income' ? '収入の科目' : '支出の科目'), el('button.btn.small.primary', { type: 'button', onClick: addAccount }, '＋ 科目を追加')]),
          accs.length ? el('div.tbl-wrap', el('table.tbl.compact', [el('thead', el('tr', [el('th', ''), el('th', 'コード'), el('th', '科目名'), el('th', '区分'), el('th', '既定の備考'), el('th', '有効'), el('th', { title: side === 'expense' ? '差額調整科目: 予算の「収入合計 − 他の支出合計」を自動で埋める科目(通常は予備費)。1 つだけ選べます' : '前年度繰越金: 年度繰越のとき前年度の残高が自動で予算にセットされる科目' }, side === 'expense' ? '差額を自動調整 ⓘ' : '繰越 ⓘ'), el('th', '')])), accBody]))
            : el('div.empty', ['科目がありません。', el('br'), '「標準科目を読み込む」で一般的な科目を一度に用意できます。'])
        ])
      ])
    ]));
    main.appendChild(renderPeople(d));
  }

  async function addFund() {
    const name = await prompt('特別会計の名称を入力してください(例: 周年行事積立金)', { title: '特別会計を追加' });
    if (!name) return;
    const d = Store.data;
    const f = { id: Calc.uid('f'), name: name.trim(), type: 'special' };
    d.funds.push(f);
    // 最低限の科目(前年度繰越金・積立金)
    let cat = d.categories.find(c => c.side === 'income' && c.name === '収入');
    if (!cat) { cat = { id: Calc.uid('c'), side: 'income', name: '収入', order: Calc.nextOrder(d.categories) }; d.categories.push(cat); }
    d.accountsChart.push({ id: Calc.uid('a'), code: Calc.nextCode(d, 'income'), side: 'income', fundId: f.id, categoryId: cat.id, name: '前年度繰越金', defaultNote: '前年度残高', active: true, isBalancing: false, isCarryover: true, order: Calc.nextOrder(d.accountsChart) });
    d.accountsChart.push({ id: Calc.uid('a'), code: Calc.nextCode(d, 'income'), side: 'income', fundId: f.id, categoryId: cat.id, name: '積立金', defaultNote: '一般会計〈支出〉積立金繰出より', active: true, isBalancing: false, isCarryover: false, order: Calc.nextOrder(d.accountsChart) });
    fundId = f.id;
    Store.commit(); App.refresh();
  }
  async function removeFund(f) {
    const d = Store.data;
    const n = Calc.referenceCount(d, 'fund', f.id);
    if (!(await confirmDelete('特別会計', f.name, n, '伝票・科目'))) return;
    Calc.addTombstone(d, 'fund', f.id, f.name);
    for (const a of d.accountsChart) if (a.fundId === f.id) Calc.addTombstone(d, 'account', a.id, a.name);
    d.funds = d.funds.filter(x => x !== f);
    d.accountsChart = d.accountsChart.filter(a => a.fundId !== f.id);
    delete d.budget[f.id];
    if (fundId === f.id) fundId = 'general';
    Store.commit(); App.refresh();
  }
  // 使用中の科目: 「無効にする(推奨)」を先に勧める 3 択
  function confirmDeleteOrDisable(kind, name, count, what) {
    if (!count) return confirmDelete(kind, name, 0, what).then(ok => ok ? 'delete' : null);
    return new Promise(resolve => {
      let done = false; const fin = v => { if (!done) { done = true; resolve(v); } };
      UI.modal({
        title: kind + '「' + name + '」は使われています', sticky: true,
        body: el('div', [
          el('p', 'この' + kind + 'を使っている' + what + 'が ' + count + ' 件あります。'),
          el('div.note', { style: { marginTop: '8px' } }, ['おすすめ: ', el('b', '無効にする'), ' — 過去の伝票・予算はそのまま残り、新しい伝票の科目一覧に出なくなります。']),
          el('div.note.warn', { style: { marginTop: '8px' } }, ['削除する — ' + count + ' 件が「直す必要がある伝票」になり、あとで科目を選び直す必要があります(ホームの警告一覧から直せます)。'])
        ]),
        buttons: [{ label: 'やめる', onClick: () => fin(null) }, { label: '削除する', danger: true, onClick: () => fin('delete') }, { label: '無効にする(推奨)', primary: true, onClick: () => fin('disable') }],
        onClose: () => fin(null)
      });
    });
  }
  // 削除の確認(参照している伝票などの件数を示す)
  function confirmDelete(kind, name, count, what) {
    const msg = kind + '「' + name + '」を削除しますか?' + (count ? '\n\nこの' + kind + 'を使っている' + (what || '伝票') + 'が ' + count + ' 件あります。削除すると「直す必要がある伝票」になり、あとで修正が必要です(ホームの警告一覧から直せます)。' : '');
    return confirm(msg, { danger: !!count, okLabel: '削除' });
  }

  // 立替者名簿
  function renderPeople(d) {
    d.advancePeople = d.advancePeople || [];
    const tb = el('tbody', d.advancePeople.map(p => el('tr', [
      el('td', el('input.inline', { type: 'text', value: p.name, onChange: e => { const old = p.name; p.name = e.target.value.trim() || p.name; for (const v of d.entries) if (v.advance && (v.advance.personId === p.id || v.advance.person === old)) { v.advance.person = p.name; v.advance.personId = p.id; } for (const s of d.advances.settlements) if (s.person === old) s.person = p.name; Store.commit(); } })),
      el('td', el('input.inline', { type: 'text', value: p.affiliation || '', placeholder: '所属(例: 3年2組 学級委員)', onChange: e => { p.affiliation = e.target.value.trim(); Store.commit(); } })),
      el('td.num', Calc.referenceCount(d, 'person', p.id) + ' 枚'),
      el('td.actions', el('button.btn.small.ghost.danger', { type: 'button', onClick: async () => { const n = Calc.referenceCount(d, 'person', p.id); if (await confirmDelete('立替者', p.name, n, '立替伝票')) { Calc.addTombstone(d, 'person', p.id, p.name); d.advancePeople = d.advancePeople.filter(x => x !== p); Store.commit(); App.refresh(); } } }, '削除'))
    ])));
    return el('div.panel', [
      el('div.panel-head', [el('h2', '立替者名簿'), el('button.btn.small', { type: 'button', onClick: async () => { const name = await prompt('立替者の氏名', { title: '立替者を追加' }); if (!name || !name.trim()) return; const aff = await prompt('所属(任意。例: 3年2組 学級委員)', { title: '所属' }); d.advancePeople.push({ id: Calc.uid('p'), name: name.trim(), affiliation: (aff || '').trim() }); Store.commit(); App.refresh(); } }, '＋ 立替者を追加')]),
      el('p.muted', '伝票の「立替者」はここから選べます(名簿にない名前も直接入力できます)。所属は立替金請求書の「氏名／所属」に印刷されます。'),
      d.advancePeople.length ? el('div.tbl-wrap', el('table.tbl.compact', [el('thead', el('tr', [el('th', '氏名'), el('th', '所属'), el('th.num', '立替伝票'), el('th', '')])), tb])) : el('div.empty', '立替者はまだ登録されていません')
    ]);
  }
  async function addCategory() {
    const name = await prompt('区分名を入力してください(例: 活動費)', { title: '区分を追加' });
    if (!name) return;
    const d = Store.data;
    d.categories.push({ id: Calc.uid('c'), side, name: name.trim(), order: Calc.nextOrder(d.categories) });
    Store.commit(); App.refresh();
  }
  function addAccount() {
    const d = Store.data;
    const cats = Calc.sortByOrder(d.categories.filter(c => c.side === side));
    const name = el('input', { type: 'text', placeholder: '科目名', style: { width: '100%' } });
    const cat = select([{ value: '', label: '(区分なし)' }].concat(cats.map(c => ({ value: c.id, label: c.name }))), cats[0] ? cats[0].id : '');
    const note = el('input', { type: 'text', placeholder: '既定の備考(任意)', style: { width: '100%' } });
    UI.modal({
      title: (side === 'income' ? '収入' : '支出') + 'の科目を追加 — ' + Calc.fundName(d, fundId),
      body: el('div.form-grid', [field('科目名', name, { wide: true }), field('区分', cat), field('既定の備考', note, { wide: true })]),
      buttons: [{ label: 'やめる' }, {
        label: '追加', primary: true, onClick: () => {
          if (!name.value.trim()) { toast('科目名を入力してください', 'error'); return false; }
          d.accountsChart.push({ id: Calc.uid('a'), code: Calc.nextCode(d, side), side, fundId, categoryId: cat.value || null, name: name.value.trim(), defaultNote: note.value, active: true, isBalancing: false, isCarryover: false, order: Calc.nextOrder(d.accountsChart) });
          Store.commit(); App.refresh();
        }
      }]
    });
  }

  return { id: 'master', title: '科目マスター', render };
})();
