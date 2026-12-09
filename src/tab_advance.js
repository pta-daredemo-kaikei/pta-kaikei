/* tab_advance.js — 立替(人別サマリー・精算書・承認・精算の記録) */
var TabAdvance = (function () {
  'use strict';
  const { el, select, field, fmt, toast, confirm, App } = UI;
  const openPeople = new Set();
  const sfPeople = UI.tableSortFilter([
    { key: 'person', label: '立替者', type: 'text', get: p => p.person },
    { key: 'count', label: '未精算件数', type: 'number', num: true, get: p => p.count },
    { key: 'total', label: '未精算金額', type: 'number', num: true, get: p => p.total },
    { key: 'last', label: '最終立替日', type: 'date', get: p => p.lastDate },
    { key: 'act', label: '', type: null }
  ], { defaultSort: { key: 'person', dir: 'asc' }, onChange: () => UI.App.refresh() });

  const defaultApprovals = (d) => Calc.defaultApprovals(d);

  function render(main) {
    const d = Store.data;
    const ua = Calc.unsettledAdvances(d);
    const allPeople = Object.values(ua.byPerson);
    const people = sfPeople.apply(allPeople);
    const tb = el('tbody');
    for (const p of people) {
      const open = openPeople.has(p.person);
      const arrow = el('span', { style: { marginRight: '6px', color: 'var(--ink-3)' } }, open ? '▾' : '▸');
      const buildDetail = () => {
        const inner = el('tbody');
        for (const e of p.entries.slice().sort((a, b) => a.date.localeCompare(b.date))) {
          inner.appendChild(el('tr', [el('td.nowrap', e.date), el('td.muted', e.no || ''), el('td', Calc.voucherAccountsLabel(d, e)), el('td', e.desc || ''), el('td.num', fmt(Calc.voucherTotal(e))), el('td', e.receipt ? '✓' : '—'), el('td.actions', el('button.btn.small.ghost', { type: 'button', onClick: () => App.show('entries', { edit: e.id }) }, '伝票を開く'))]));
          const ls = Calc.linesOf(e);
          if (ls.length > 1) for (const l of ls) inner.appendChild(el('tr.detail', [el('td'), el('td'), el('td.name', Calc.fundName(d, l.fundId) + ' / ' + Calc.accountName(d, l.accountId) + (l.detailId ? '(' + Calc.detailName(d, l.detailId) + ')' : '')), el('td', l.desc || ''), el('td.num', fmt(l.amount)), el('td'), el('td')]));
        }
        return el('table.tbl.compact', [el('thead', el('tr', [el('th', '日付'), el('th', '伝票No'), el('th', '科目'), el('th', '内容'), el('th.num', '金額'), el('th', '領収書'), el('th', '')])), inner]);
      };
      const row = el('tr.person-row', { onClick: (e) => { if (e.target.closest('button')) return; const opened = UI.expandRow(row, buildDetail, { colspan: 5 }); if (opened) openPeople.add(p.person); else openPeople.delete(p.person); arrow.textContent = opened ? '▾' : '▸'; } }, [
        el('td', [arrow, el('b', p.person)]),
        el('td.num', p.count + ' 件'), el('td.num', fmt(p.total)), el('td.nowrap', p.lastDate),
        el('td.actions', el('button.btn.small.primary', { type: 'button', onClick: () => createSettlement(p) }, '精算書を作る'))
      ]);
      tb.appendChild(row);
      if (open) UI.expandRow(row, buildDetail, { colspan: 5, instant: true });
    }
    main.appendChild(el('div.panel', [
      el('div.panel-head', [el('h2', '未精算の立替(人別)'), el('div.row', [el('span.muted', '合計'), el('b.num', fmt(ua.total) + ' 円'), el('button.btn.small', { type: 'button', onClick: () => App.show('entries') }, '立替を記録する(日々の記録)')])]),
      sfPeople.chips(),
      allPeople.length ? el('div.tbl-wrap', el('table.tbl', [el('thead', sfPeople.headerRow(allPeople)), people.length ? tb : el('tbody', el('tr', el('td', { colspan: 5 }, el('div.empty', '条件に合う立替者がいません'))))])) : el('div.empty', '未精算の立替はありません。「日々の記録」で支払手段を「立替」にすると、ここに積み上がります。')
    ]));

    // 精算書一覧
    const ss = d.advances.settlements.slice().sort((a, b) => (b.no || '').localeCompare(a.no || ''));
    const sb = el('tbody');
    for (const s of ss) {
      const total = Calc.settlementTotal(d, s);
      const period = Calc.settlementPeriod(d, s);
      const allOk = s.approvals.length > 0 && s.approvals.every(a => a.checked);
      const pendingRoles = s.approvals.filter(a => !a.checked).map(a => '「' + a.role + '」');
      const appr = el('div.approvals', s.approvals.map(a => el('label.check.approval' + (a.checked || s.settledDate ? '' : '.pending'), [
        el('input', { type: 'checkbox', checked: !!a.checked, disabled: !!s.settledDate, onChange: ev => { a.checked = ev.target.checked; a.date = a.checked ? Calc.todayStr() : null; Store.commit(); App.refresh(); } }),
        el('span', [el('div.role', a.role), el('div', a.checked ? '承認 ' + (a.date || '') : el('span.muted', '未承認'))])
      ])));
      sb.appendChild(el('tr', [
        el('td.nowrap', el('b', 'No.' + s.no)), el('td', [el('div', s.person), el('input.inline', { type: 'text', value: s.affiliation || '', placeholder: '所属(請求書に印刷)', style: { width: '140px', fontSize: '12px' }, disabled: !!s.settledDate, onChange: ev => { s.affiliation = ev.target.value.trim(); Store.commit(); } })]), el('td.nowrap', [el('div', period.from + ' 〜 ' + period.to), el('label.muted', { style: { fontSize: '11.5px' } }, ['請求日 ', el('input', { type: 'date', value: s.requestDate || s.createdAt || '', style: { fontSize: '12px', padding: '2px 4px' }, disabled: !!s.settledDate, onChange: ev => { s.requestDate = ev.target.value; Store.commit(); } })])]), el('td.num', s.entryIds.length + ' 件'), el('td.num', fmt(total)),
        el('td', appr),
        el('td', s.settledDate ? [UI.badge('精算済', 'ok'), el('div.muted', { style: { fontSize: '12px' } }, s.settledDate + ' ' + Calc.bankName(d, s.settledBankAccountId))] : allOk ? UI.badge('承認済・精算待ち', 'info') : UI.badge('承認待ち', 'warn')),
        el('td.actions', [
          el('button.btn.small', { type: 'button', onClick: () => App.show('print', { doc: 'settlement', settlementId: s.id }) }, '印刷'),
          ' ',
          s.settledDate
            ? el('button.btn.small.ghost.danger', { type: 'button', onClick: () => cancelSettlement(s) }, '精算を取り消す')
            : [el('button.btn.small.primary', { type: 'button', disabled: !allOk, title: allOk ? '' : '承認欄をすべてチェックすると精算できます', onClick: () => recordSettlement(s) }, '精算を記録'), allOk ? ' ' : el('div.inline-reason', pendingRoles.join('と') + 'の承認が未チェックです'), ' ',
              el('button.btn.small.ghost.danger', { type: 'button', onClick: async () => { if (await confirm('精算書 No.' + s.no + ' を削除しますか?(立替の記録は残り、再び精算書を作れます)')) { d.advances.settlements = d.advances.settlements.filter(x => x !== s); for (const id of s.entryIds) { const e = Calc.byId(d.entries, id); if (e && e.advance && e.advance.settlementId === s.id && e.advance.status !== 'settled') e.advance.settlementId = null; } Store.commit(); App.refresh(); } } }, '削除')]
        ])
      ]));
    }
    main.appendChild(el('div.panel', [
      el('div.panel-head', [el('h2', '立替精算書'), el('span.muted', '承認欄をチェック → 「精算を記録」で口座からの出金が自動で 1 件作られます。1 伝票だけの精算書は「日々の記録」の伝票フォーム(精算ブロック)からも扱えます(同じデータ)')]),
      ss.length ? el('div.tbl-wrap', el('table.tbl', [el('thead', el('tr', [el('th', 'No'), el('th', '立替者'), el('th', '対象期間'), el('th.num', '明細'), el('th.num', '合計'), el('th', '承認'), el('th', '状態'), el('th', '')])), sb])) : el('div.empty', '精算書はまだありません')
    ]));
  }

  function createSettlement(p) {
    const d = Store.data;
    const all = p.entries.slice().sort((a, b) => a.date.localeCompare(b.date));
    // 他の精算書に入っている立替は選べない(二重精算の防止)
    const blocked = new Map(all.map(e => [e.id, Calc.settlementEligibility(d, e, null)]));
    const entries = all.filter(e => !blocked.get(e.id));
    const checks = new Map(entries.map(e => [e.id, true]));
    const totalOut = el('b.num');
    const upd = () => totalOut.textContent = fmt(Calc.sum(entries.filter(e => checks.get(e.id)), e => Calc.voucherTotal(e))) + ' 円';
    const tb = el('tbody', all.map(e => el('tr', { style: blocked.get(e.id) ? { opacity: .55 } : null }, [
      el('td', blocked.get(e.id) ? el('input', { type: 'checkbox', disabled: true, title: blocked.get(e.id) }) : el('input', { type: 'checkbox', checked: true, onChange: ev => { checks.set(e.id, ev.target.checked); upd(); } })),
      el('td.nowrap', e.date), el('td', Calc.voucherAccountsLabel(d, e)), el('td', [e.desc || '', blocked.get(e.id) ? [' ', UI.badge('別の精算書に含まれています', 'info')] : null]), el('td.num', fmt(Calc.voucherTotal(e))), el('td', e.receipt ? '✓' : '—')
    ])));
    upd();
    if (!entries.length) { toast('この方の未精算立替は、すべて作成済みの精算書に含まれています', 'error', 3500); return; }
    UI.modal({
      title: '立替精算書を作る — ' + p.person, wide: true,
      body: el('div', [
        el('p.muted', '精算書に含める明細を選んでください(通常はすべて)。'),
        el('table.tbl.compact', [el('thead', el('tr', [el('th', ''), el('th', '日付'), el('th', '科目'), el('th', '内容'), el('th.num', '金額'), el('th', '領収書')])), tb]),
        el('div.row', { style: { justifyContent: 'flex-end', marginTop: '8px' } }, ['合計 ', totalOut])
      ]),
      buttons: [{ label: 'やめる' }, { label: '精算書を作成', primary: true, onClick: () => {
        const ids = entries.filter(e => checks.get(e.id)).map(e => e.id);
        if (!ids.length) { toast('明細を 1 件以上選んでください', 'error'); return false; }
        const roster = (d.advancePeople || []).find(x => x.name === p.person);
        const s = { id: Calc.uid('s'), no: Calc.nextSettlementNo(d), person: p.person, affiliation: roster ? (roster.affiliation || '') : '', requestDate: Calc.todayStr(), entryIds: ids, createdAt: Calc.todayStr(), period: null, approvals: defaultApprovals(d), settledDate: null, settledBankAccountId: null, payoutEntryId: null, formIssued: false };
        s.period = Calc.settlementPeriod(d, s);
        for (const id of ids) { const e = Calc.byId(d.entries, id); if (Calc.settlementEligibility(d, e, null)) { toast('選んだ明細に精算できないものがあります', 'error'); return false; } }
        d.advances.settlements.push(s);
        for (const id of ids) { const e = Calc.byId(d.entries, id); if (e && e.advance) e.advance.settlementId = s.id; }
        Store.commit(); toast('精算書 No.' + s.no + ' を作成しました', 'ok'); App.refresh();
      } }]
    });
  }

  function recordSettlement(s) {
    const d = Store.data;
    const bankOpts = d.bankAccounts.map(b => ({ value: b.id, label: b.name }));
    const date = el('input', { type: 'date', value: Calc.todayStr() });
    const bank = select(bankOpts, (d.bankAccounts.find(b => b.kind !== 'cash') || d.bankAccounts[0]).id);
    UI.modal({
      title: '精算を記録 — No.' + s.no + ' ' + s.person,
      body: el('div', [
        el('p', '合計 ' + fmt(Calc.settlementTotal(d, s)) + ' 円を立替者へ支払った記録(出金)を 1 件作成し、該当する立替を「精算済」にします。'),
        el('div.form-grid', [field('精算日', date), field('支払った口座', bank)])
      ]),
      buttons: [{ label: 'やめる' }, { label: '精算を記録する', primary: true, onClick: () => {
        if (!date.value) { toast('精算日を入力してください', 'error'); return false; }
        try { Calc.recordSettlement(d, s.id, bank.value, date.value); Store.commit(); toast('精算を記録しました', 'ok'); App.refresh(); }
        catch (e) { toast(e.message, 'error', 4000); return false; }
      } }]
    });
  }
  async function cancelSettlement(s) {
    const d = Store.data;
    if (!(await confirm('精算 No.' + s.no + ' を取り消しますか?\n自動作成された出金の記録を削除し、立替を「未精算」に戻します。', { danger: true, okLabel: '取り消す' }))) return;
    d.entries = d.entries.filter(e => e.id !== s.payoutEntryId && !(e.type === 'settlement' && e.settlementId === s.id));
    // 精算書自体は残すので settlementId は保持(未精算・精算書作成済に戻る)
    for (const id of s.entryIds) { const e = Calc.byId(d.entries, id); if (e && e.advance) { e.advance.status = 'unsettled'; e.advance.settledDate = null; e.advance.settledBankAccountId = null; e.advance.settlementId = s.id; } }
    s.settledDate = null; s.settledBankAccountId = null; s.payoutEntryId = null;
    Store.commit(); App.refresh();
  }

  return { id: 'advance', title: '立替', render, defaultApprovals, sfPeople };
})();
