/* tab_bank.js — 口座(マスター・通帳形式の明細・残高照合) */
var TabBank = (function () {
  'use strict';
  const { el, select, field, fmt, yen, toast, confirm, App } = UI;
  const KIND = { ordinary: '普通', fixed: '定期', cash: '現金' };
  let selectedId = null, reconOpen = false;

  function render(main, param) {
    const d = Store.data;
    if (param && param.reconBank) { selectedId = param.reconBank; reconOpen = true; param.reconBank = null; }
    const bb = Calc.bankBalances(d);
    if (!selectedId || !bb[selectedId]) selectedId = d.bankAccounts[0] && d.bankAccounts[0].id;

    // 口座一覧
    const body = el('tbody');
    const multiFund = d.funds.length > 1;
    for (const b of d.bankAccounts) {
      const o = bb[b.id];
      const last = d.reconciliations.filter(r => r.bankAccountId === b.id).sort((a, c) => c.date.localeCompare(a.date))[0];
      const rs = Calc.reconStatus(d, b);
      body.appendChild(el('tr' + (b.id === selectedId ? '.sel' : '') + (rs.stale ? '.stale-row' : ''), { style: { cursor: 'pointer' }, onClick: (e) => { if (e.target.closest('input,select,button')) return; selectedId = b.id; App.refresh(); } }, [
        el('td', el('input.inline', { type: 'text', value: b.name, onChange: e => { b.name = e.target.value.trim() || b.name; Store.commit(); } })),
        el('td', select(Object.keys(KIND).map(k => ({ value: k, label: KIND[k] })), b.kind, { onChange: e => { b.kind = e.target.value; Store.commit(); } })),
        el('td.num', (() => { const i = UI.amountInput(b.openingBalance, { style: { width: '120px' } }); i.addEventListener('change', () => { const v = UI.readAmount(i, '期首残高'); if (v === null) return; b.openingBalance = v; syncCarryover(d); Store.commit(); App.refresh(); }); return i; })()),
        multiFund ? el('td', select(d.funds.map(f => ({ value: f.id, label: f.name })), b.fundId || 'general', { title: 'この口座の期首残高をどの会計区分の前年度繰越金にするか', onChange: e => { b.fundId = e.target.value; syncCarryover(d); Store.commit(); App.refresh(); } })) : null,
        el('td.num', yen(o.inflow)), el('td.num', yen(o.outflow)),
        el('td.num', el('b', { class: o.balance < 0 ? 'neg' : '' }, fmt(o.balance))),
        el('td', [last ? [el('span', last.date), ' ', UI.badge(last.diff === 0 ? '一致' : '差額 ' + fmt(last.diff), last.diff === 0 ? 'ok' : 'error')] : el('span.muted', '未照合'), rs.stale ? [' ', UI.badge(last ? rs.daysAgo + ' 日経過' : '要照合', 'warn')] : null, ' ', b.kind === 'cash' ? null : el('button.btn.small.recon-btn', { type: 'button', title: '通帳・アプリの残高と突き合わせる', onClick: () => { selectedId = b.id; reconOpen = true; App.refresh(); } }, '照合')]),
        el('td', el('input.inline', { type: 'text', value: b.memo || '', placeholder: 'メモ', onChange: e => { b.memo = e.target.value; Store.commit(); } })),
        el('td.actions', el('button.btn.small.ghost.danger', { type: 'button', disabled: d.bankAccounts.length <= 1, onClick: async () => { const n = Calc.referenceCount(d, 'bank', b.id); if (await confirm('口座「' + b.name + '」を削除しますか?' + (n ? '\n\nこの口座を使っている伝票・照合記録が ' + n + ' 件あります。削除すると「直す必要がある伝票」になり、あとで修正が必要です。' : ''), { danger: !!n, okLabel: '削除' })) { Calc.addTombstone(d, 'bank', b.id, b.name); d.bankAccounts = d.bankAccounts.filter(x => x !== b); syncCarryover(d); Store.commit(); App.refresh(); } } }, '削除'))
      ]));
    }
    let total = 0; for (const id in bb) total += bb[id].balance;
    body.appendChild(el('tr.total', [el('td', '合計'), el('td'), el('td.num', fmt(Calc.sum(d.bankAccounts, b => b.openingBalance))), multiFund ? el('td') : null, el('td.num', fmt(Calc.sum(Object.values(bb), o => o.inflow))), el('td.num', fmt(Calc.sum(Object.values(bb), o => o.outflow))), el('td.num', fmt(total)), el('td', { colspan: 3 })]));
    const carryInfo = carryoverInfo(d);

    main.appendChild(el('div.panel', [
      el('div.panel-head', [el('h2', '口座'), el('button.btn.small.primary', { type: 'button', onClick: addAccount }, '＋ 口座を追加')]),
      el('p.muted', '残高 = 期首残高 + 入金 − 出金(日々の記録から自動集計)。行をクリックすると下に明細が出ます。口座間のお金の移動は「日々の記録」の種別「振替」で入力します。'),
      el('div.tbl-wrap', el('table.tbl', [el('thead', el('tr', [el('th', '口座名'), el('th', '種別'), el('th.num', '期首残高'), multiFund ? el('th', '繰越先') : null, el('th.num', '入金計'), el('th.num', '出金計'), el('th.num', '残高'), el('th', '最終照合'), el('th', 'メモ'), el('th', '')])), body])),
      carryInfo
    ]));

    // 明細 + 照合
    const b = Calc.byId(d.bankAccounts, selectedId);
    if (!b) return;
    const o = bb[b.id];
    const detail = el('tbody');
    detail.appendChild(el('tr', [el('td', d.org.startDate), el('td', '期首残高'), el('td.num'), el('td.num'), el('td.num', fmt(o.opening))]));
    for (const r of o.rows) detail.appendChild(el('tr', [el('td.nowrap', r.date), el('td', r.desc), el('td.num', r.inAmt ? fmt(r.inAmt) : ''), el('td.num', r.outAmt ? fmt(r.outAmt) : ''), el('td.num' + (r.balance < 0 ? '.neg' : ''), fmt(r.balance))]));
    const layout = el('div' + (reconOpen ? '.side-layout' : ''));
    layout.appendChild(el('div.panel', [
      el('div.panel-head', [el('h3', b.name + ' の明細'), el('div.row', [
        el('span.muted', '現在残高 '), el('b.num', fmt(o.balance) + ' 円'),
        el('button.btn' + (reconOpen ? '' : '.primary'), { type: 'button', onClick: () => { reconOpen = !reconOpen; App.refresh(); } }, reconOpen ? '照合パネルを閉じる' : '銀行残高と照合する')
      ])]),
      el('div.tbl-wrap', el('table.tbl.compact', [el('thead', el('tr', [el('th', '日付'), el('th', '摘要'), el('th.num', '入金'), el('th.num', '出金'), el('th.num', '残高')])), detail]))
    ]));
    if (reconOpen) layout.appendChild(renderRecon(d, b, o));
    main.appendChild(layout);

    // 照合履歴
    const hist = d.reconciliations.filter(r => r.bankAccountId === b.id).sort((a, c) => c.date.localeCompare(a.date));
    if (hist.length) {
      const hb = el('tbody');
      for (const r of hist) hb.appendChild(el('tr', [
        el('td.nowrap', r.date), el('td.num', fmt(r.bookBalance)), el('td.num', fmt(r.bankBalance)),
        el('td.num', el('span', { class: r.diff === 0 ? 'recon-ok' : 'recon-bad' }, r.diff === 0 ? '一致' : fmt(r.diff))),
        el('td', Calc.isSafePhoto(r.photo) ? el('img.thumb', { src: r.photo, alt: '照合写真', onClick: () => UI.showImage(r.photo, r.date + ' ' + b.name) })
          : r.photoOmitted ? el('span.muted', { title: '写真はブラウザ内の下書きには含めません。帳簿ファイルを開くと表示されます' }, '帳簿ファイルに保存')
          : r.photoRejected ? el('span.neg', { title: '画像データでない写真欄は読み込み時に捨てました' }, '無効な写真') : el('span.muted', '—')),
        el('td', r.memo || ''),
        el('td.actions', el('button.btn.small.ghost.danger', { type: 'button', onClick: async () => { if (await confirm('この照合記録を削除しますか?')) { d.reconciliations = d.reconciliations.filter(x => x !== r); Store.commit(); App.refresh(); } } }, '削除'))
      ]));
      main.appendChild(el('div.panel', [el('div.panel-head', el('h3', b.name + ' の照合履歴')), el('div.tbl-wrap', el('table.tbl.compact', [el('thead', el('tr', [el('th', '照合日'), el('th.num', '帳簿残高'), el('th.num', '通帳・アプリ残高'), el('th.num', '差額'), el('th', '写真'), el('th', 'メモ'), el('th', '')])), hb]))]));
    }
  }

  function renderRecon(d, b, o) {
    const date = el('input', { type: 'date', value: Calc.todayStr() });
    const bank = UI.amountInput('', { placeholder: '通帳・アプリの残高' });
    const bookOut = el('b.num', fmt(o.balance) + ' 円');
    const diffOut = el('b.num', '—');
    const memo = el('textarea', { placeholder: 'メモ(例: 9月末の月次照合)' });
    const photoInp = el('input', { type: 'file', accept: 'image/*' });
    const preview = el('div');
    let photo = null;
    // 照合日時点の帳簿残高
    const bookAt = () => { let bal = o.opening; for (const r of o.rows) if (r.date <= date.value) bal += r.inAmt - r.outAmt; return bal; };
    const update = () => {
      const book = bookAt(); bookOut.textContent = fmt(book) + ' 円';
      const v = bank.getAmount();
      if (bank.isEmpty() || isNaN(v)) { diffOut.textContent = isNaN(v) && !bank.isEmpty() ? '(金額が読めません)' : '—'; diffOut.className = 'num'; return; }
      const diff = v - book;
      diffOut.textContent = diff === 0 ? '一致(差額 0 円)' : fmt(diff) + ' 円';
      diffOut.className = 'num ' + (diff === 0 ? 'recon-ok' : 'recon-bad');
    };
    date.addEventListener('change', update); bank.addEventListener('input', update); bank.addEventListener('blur', update);
    photoInp.addEventListener('change', async () => {
      const f = photoInp.files[0]; if (!f) return;
      try { photo = await UI.shrinkImage(f, 1200, 0.8); UI.clear(preview).appendChild(el('img.photo-preview', { src: photo })); }
      catch (e) { toast(e.message, 'error'); }
    });
    return el('div.panel', [
      el('div.panel-head', el('h3', '残高照合 — ' + b.name)),
      el('p.muted', '通帳またはアプリの残高を入力すると、帳簿残高との差額を自動で計算します。差額 0 なら一致です。'),
      el('div.form-grid', [
        field('照合日', date), field('通帳・アプリ上の残高', bank),
        field('帳簿残高(自動)', el('div', bookOut)), field('差額(自動)', el('div', diffOut)),
        field('写真(通帳・アプリ画面)', photoInp, { wide: true, hint: '長辺1200pxに縮小して帳簿ファイルに保存します(ブラウザ内の自動保存には含めません)' }), preview,
        field('メモ', memo, { wide: true })
      ]),
      el('div.row', { style: { marginTop: '12px', justifyContent: 'flex-end' } }, el('button.btn.primary', { type: 'button', onClick: () => {
        if (bank.isEmpty()) { toast('通帳・アプリ上の残高を入力してください', 'error'); return; }
        const v = UI.readAmount(bank, '通帳・アプリ上の残高'); if (v === null) return;
        if (!date.value) { toast('照合日を入力してください', 'error'); return; }
        const book = bookAt();
        d.reconciliations.push({ id: Calc.uid('r'), bankAccountId: b.id, date: date.value, bankBalance: v, bookBalance: book, diff: v - book, photo: Calc.isSafePhoto(photo) ? photo : null, memo: memo.value });
        Store.commit(); toast(v - book === 0 ? '照合結果: 一致。履歴に保存しました' : '照合結果を保存しました(差額あり)', v - book === 0 ? 'ok' : null);
        if (photo && !Store.isGas()) toast('写真は帳簿ファイルにだけ保存されます(ブラウザ内の下書きには含めません)。「帳簿を保存」を忘れずに', null, 4000);
        // ドライブ方式: 月次照合の保存ごとにスナップショット(別ファイル)を残す
        if (Store.isGas()) Store.gasSnapshot('照合_' + b.name + '_' + date.value, true).then(r => toast('スナップショットを残しました: ' + r.name, null, 3500)).catch(e => toast('スナップショットを作れませんでした: ' + e.message, 'error', 4000));
        reconOpen = false; App.refresh();
      } }, '照合結果を保存'))
    ]);
  }

  // 期首残高 → 前年度繰越金伝票の自動生成(結果をトーストで知らせる)
  function syncCarryover(d) {
    const r = Calc.syncCarryoverVouchers(d);
    const msgs = [];
    if (r.created.length) msgs.push('前年度繰越金の伝票を自動作成しました(' + r.created.map(x => x.fund.name + ' ' + fmt(x.total) + ' 円').join('、') + ')');
    if (r.updated.length) msgs.push('前年度繰越金の伝票を更新しました(' + r.updated.map(x => x.fund.name + ' ' + fmt(x.to) + ' 円').join('、') + ')');
    if (r.removed.length) msgs.push('期首残高が 0 になったため前年度繰越金の伝票を削除しました');
    if (msgs.length) toast(msgs.join(' / '), 'ok', 4500);
    for (const m of r.duplicate) toast(m.fund.name + ': 前年度繰越金の伝票が二重です(自動作成分と手入力分)。口座タブの案内からどちらかを削除してください', 'error', 6000);
    for (const m of r.manual) if (m.manualTotal !== m.total) toast(m.fund.name + ': 手で入れた前年度繰越金(' + fmt(m.manualTotal) + ' 円)と期首残高の合計(' + fmt(m.total) + ' 円)が違います。日々の記録で直してください', 'error', 6000);
    for (const m of r.noAccount) toast(m.fund.name + ' に「前年度繰越金」の科目がないため、繰越金の伝票を作れません(科目マスターで用意してください)', 'error', 6000);
    for (const m of r.negative) toast(m.fund.name + ': 引き継いだ未精算立替が期首残高より大きいため繰越金の伝票を作れません。期首残高を確認してください', 'error', 6000);
    return r;
  }
  // 口座一覧の下: 期首残高と繰越金伝票の状態
  function carryoverInfo(d) {
    const parts = [];
    const openEdit = (e) => el('button.btn.small', { type: 'button', onClick: () => App.show('entries', { edit: e.id }) }, '伝票を開く(' + (e.no || '') + ')');
    for (const f of d.funds) {
      const st = Calc.carryoverStatus(d, f.id);   // 判定は calc と同じ関数
      if (st.kind === 'none') continue;
      const carriedNote = st.expected !== st.opening ? '(期首残高 ' + fmt(st.opening) + ' 円 − 引継ぎ立替 ' + fmt(st.opening - st.expected) + ' 円)' : '';
      let txt, badge, kind;
      switch (st.kind) {
        case 'linked': txt = f.name + ': 前年度繰越金 ' + fmt(st.autoTotal) + ' 円の伝票を自動で作成済み(期首残高と連動)' + carriedNote; badge = '連動'; kind = 'ok'; break;
        case 'mismatch': txt = f.name + ': 自動作成した伝票(' + fmt(st.autoTotal) + ' 円)が期首残高からの期待値 ' + fmt(st.expected) + ' 円' + carriedNote + 'と違います'; badge = '不一致'; kind = 'error'; break;
        case 'manual': txt = f.name + ': 前年度繰越金 ' + fmt(st.manualTotal) + ' 円の伝票あり(手入力。期首残高と一致)'; badge = '手入力'; kind = 'ok'; break;
        case 'manualMismatch': txt = f.name + ': 手入力の前年度繰越金(' + fmt(st.manualTotal) + ' 円)が期首残高からの期待値 ' + fmt(st.expected) + ' 円' + carriedNote + 'と違います'; badge = '不一致'; kind = 'error'; break;
        case 'duplicate': txt = f.name + ': 前年度繰越金の伝票が二重です(自動 ' + fmt(st.autoTotal) + ' 円 と 手入力 ' + fmt(st.manualTotal) + ' 円)。どちらかを削除してください'; badge = '二重'; kind = 'error'; break;
        case 'noAccount': txt = f.name + ': 「前年度繰越金」の科目がないため伝票を作れません(科目マスターで用意してください)'; badge = '科目なし'; kind = 'warn'; break;
        case 'negative': txt = f.name + ': 引き継いだ未精算立替(' + fmt(st.opening - st.expected) + ' 円)が期首残高(' + fmt(st.opening) + ' 円)より大きいため、繰越金の伝票を作れません。期首残高を確認してください'; badge = '要確認'; kind = 'error'; break;
        case 'linkedShared': txt = f.name + ': 前年度繰越金 ' + fmt((st.auto || st.manual) ? Calc.voucherTotal(st.auto || st.manual) : 0) + ' 円の伝票あり。共有口座のため全会計の合計で照合: 期首残高合計 ' + fmt(st.aggregate.expected) + ' 円 = 繰越金伝票の合計 ' + fmt(st.aggregate.total) + ' 円'; badge = '連動(合計)'; kind = 'ok'; break;
        case 'sharedMismatch': txt = f.name + ': 前年度繰越金 ' + fmt((st.auto || st.manual) ? Calc.voucherTotal(st.auto || st.manual) : 0) + ' 円の伝票あり。共有口座のため全会計の合計で照合: 期首残高合計 ' + fmt(st.aggregate.expected) + ' 円 と 繰越金伝票の合計 ' + fmt(st.aggregate.total) + ' 円が違います(各会計区分の伝票を直すか、口座の繰越先を設定してください)'; badge = '不一致(合計)'; kind = 'error'; break;
        default: txt = f.name + ': 前年度繰越金の伝票がまだありません(期待値 ' + fmt(st.expected) + ' 円)'; badge = '未作成'; kind = 'warn';
      }
      const actions = [];
      if (st.kind === 'duplicate') { actions.push(openEdit(st.manual)); actions.push(openEdit(st.auto)); }
      else if (st.kind === 'manualMismatch' || st.kind === 'sharedMismatch') actions.push(openEdit(st.manual || st.auto));
      else if ((st.kind === 'missing' || st.kind === 'mismatch') && st.acc) actions.push(el('button.btn.small', { type: 'button', onClick: () => { syncCarryover(d); Store.commit(); App.refresh(); } }, '伝票を作る/合わせる'));
      parts.push(el('div.row' + (kind === 'error' ? '.carry-error' : ''), { style: { gap: '8px' }, dataset: { carryKind: st.kind } }, [UI.badge(badge, kind), el('span', txt), ...actions]));
    }
    if (!parts.length) return null;
    return el('div.note.plain', { style: { marginTop: '10px' } }, [el('div', { style: { fontWeight: 600, marginBottom: '4px' } }, '前年度繰越金(期首残高の合計を収入として記録するもの)'), ...parts]);
  }

  function addAccount() {
    const d = Store.data;
    const name = el('input', { type: 'text', placeholder: '例: ○○銀行 普通', style: { width: '100%' } });
    const kind = select(Object.keys(KIND).map(k => ({ value: k, label: KIND[k] })), 'ordinary');
    const open = UI.amountInput(0);
    const fundSel = d.funds.length > 1 ? select(d.funds.map(f => ({ value: f.id, label: f.name })), 'general') : null;
    UI.modal({
      title: '口座を追加', body: el('div.form-grid', [field('口座名', name, { wide: true }), field('種別', kind), field('期首残高(4/1 時点の通帳の残高)', open), fundSel ? field('期首残高の繰越先(会計区分)', fundSel) : null, el('p.muted', { style: { gridColumn: '1 / -1' } }, '期首残高を入れると「前年度繰越金」の収入伝票(口座を動かさない)を自動で作成・更新します。')]),
      buttons: [{ label: 'やめる' }, { label: '追加', primary: true, onClick: () => {
        if (!name.value.trim()) { toast('口座名を入力してください', 'error'); return false; }
        const ob = UI.readAmount(open, '期首残高'); if (ob === null) return false;
        const b = { id: Calc.uid('b'), name: name.value.trim(), kind: kind.value, openingBalance: ob, memo: '', fundId: fundSel ? fundSel.value : 'general' };
        d.bankAccounts.push(b); selectedId = b.id; syncCarryover(d); Store.commit(); App.refresh();
      } }]
    });
  }

  return { id: 'bank', title: '口座', render };
})();
