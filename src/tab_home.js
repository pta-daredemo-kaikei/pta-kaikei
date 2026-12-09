/* tab_home.js — ホーム */
var TabHome = {
  id: 'home', title: 'ホーム',
  render(main) {
    const { el, yen, fmt, App } = UI;
    const d = Store.data;
    const bb = Calc.bankBalances(d);
    let bankTotal = 0, cash = 0;
    for (const id in bb) { bankTotal += bb[id].balance; if (bb[id].account.kind === 'cash') cash += bb[id].balance; }
    const ua = Calc.unsettledAdvances(d);
    let budgetExp = 0, actualExp = 0;
    for (const f of d.funds) { const r = Calc.fundReport(d, f.id); budgetExp += r.expenseTotal.budget; actualExp += r.expenseTotal.actual; }
    const rate = budgetExp ? Math.round(actualExp / budgetExp * 1000) / 10 : null;
    const warns = Calc.warnings(d);

    main.appendChild(el('div.panel', [
      el('div.panel-head', [
        el('div', [el('h2', d.org.name || '団体名が未設定です'), el('div.muted', Calc.fiscalLabel(d.org) + '　会計期間 ' + d.org.startDate.replace(/-/g, '/') + ' 〜 ' + d.org.endDate.replace(/-/g, '/'))]),
        el('div.row', [
          !d.org.name ? el('button.btn', { type: 'button', onClick: () => App.show('settings') }, '団体名・年度を設定する') : null,
          !d.accountsChart.length ? el('button.btn.primary', { type: 'button', onClick: () => App.show('master') }, '科目を用意する') : null
        ])
      ])
    ]));

    // はじめてガイド(5 ステップ。全部終わると消える)
    const steps = [
      { label: '団体名・年度を設定する', done: !!d.org.name, tab: 'settings' },
      { label: '科目を用意する(標準科目を読み込む)', done: d.accountsChart.length > 0, tab: 'master' },
      { label: '口座と期首残高(4/1 の通帳残高)を入れる', done: d.bankAccounts.some(b => Calc.toInt(b.openingBalance) !== 0), tab: 'bank' },
      { label: '前年度繰越金の伝票を確認する(期首残高から自動作成)', done: d.entries.some(e => e.type === 'income' && e.payment === 'none'), tab: 'entries' },
      { label: '年度予算を作る', done: Object.values(d.budget || {}).some(b => (b.income || []).length + (b.expense || []).length > 0), tab: 'budget' }
    ];
    if (!steps.every(s => s.done)) {
      main.appendChild(el('div.panel.guide', [
        el('div.panel-head', [el('h3', 'はじめてガイド(' + steps.filter(s => s.done).length + ' / ' + steps.length + ')'), el('span.muted', '上から順に進めると迷いません。全部終わるとこの案内は消えます')]),
        el('ol.guide-list', steps.map((s, i) => el('li' + (s.done ? '.done' : ''), [el('span.guide-mark', s.done ? '✓' : String(i + 1)), el('span.guide-label', s.label), s.done ? UI.badge('完了', 'ok') : el('button.btn.small', { type: 'button', onClick: () => App.show(s.tab) }, '開く')])))
      ]));
    }
    main.appendChild(el('div.cards', [
      el('div.card.accent', [el('div.label', '口座残高合計(現金を含む)'), el('div.value', [yen(bankTotal), el('small', '円')]), el('div.sub', d.bankAccounts.length + ' 口座')]),
      el('div.card', [el('div.label', '現金残高'), el('div.value', [yen(cash), el('small', '円')])]),
      el('div.card', [el('div.label', '未精算の立替'), el('div.value', [yen(ua.total), el('small', '円')]), el('div.sub', ua.count ? ua.people + ' 名 ・ ' + ua.count + ' 件' : 'なし')]),
      el('div.card', [el('div.label', '予算執行率(支出)'), el('div.value', rate === null ? '—' : rate + '%'), el('div.sub', budgetExp ? fmt(actualExp) + ' / ' + fmt(budgetExp) + ' 円' : '予算が未作成')])
    ]));

    const grid = el('div.grid.cols-2');
    const wl = el('ul.warn-list');
    if (!warns.length) wl.appendChild(el('li', [UI.badge('OK', 'ok'), el('span', '警告はありません')]));
    for (const w of warns) wl.appendChild(el('li', [UI.badge(w.level === 'error' ? '要確認' : w.level === 'warn' ? '注意' : '情報', w.level === 'info' ? 'info' : w.level), el('span', w.msg), el('button.btn.small.ghost.go', { type: 'button', onClick: () => w.kind === 'incomplete' ? PtaApp.showIncompleteModal() : App.show(w.tab, w.kind === 'recon' ? { reconBank: w.bankId } : undefined) }, w.kind === 'incomplete' ? '一覧を見る' : w.kind === 'recon' ? '照合する' : '開く')]));
    grid.appendChild(el('div.panel', [el('div.panel-head', el('h3', '警告一覧')), wl]));

    const recent = d.entries.slice().sort((a, b) => (b.date + (b.id || '')).localeCompare(a.date + (a.id || ''))).slice(0, 10);
    const typeLabel = { income: '収入', expense: '支出', transfer: '振替', settlement: '精算' };
    const tb = el('tbody');
    for (const e of recent) {
      tb.appendChild(el('tr', [
        el('td.nowrap', e.date), el('td', UI.badge(typeLabel[e.type] || e.type, e.type === 'income' ? 'ok' : e.type === 'expense' ? 'warn' : 'info')),
        el('td', Calc.voucherAccountsLabel(d, e)),
        el('td', e.desc || ''), el('td.num', fmt(Calc.voucherTotal(e)))
      ]));
    }
    grid.appendChild(el('div.panel', [
      el('div.panel-head', [el('h3', '直近の記録'), el('button.btn.small', { type: 'button', onClick: () => App.show('entries') }, '記録を見る・入力する')]),
      recent.length ? el('div.tbl-wrap', el('table.tbl.compact', [el('thead', el('tr', [el('th', '日付'), el('th', '種別'), el('th', '科目・口座'), el('th', '摘要'), el('th.num', '金額')])), tb])) : el('div.empty', 'まだ記録がありません')
    ]));
    main.appendChild(grid);
  }
};
