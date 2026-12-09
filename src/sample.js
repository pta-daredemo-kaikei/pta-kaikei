/* sample.js — 動作確認用の架空サンプルデータ(団体名・人名・数値はすべて架空) */
var Sample = (function () {
  'use strict';

  function placeholderPhoto(text) {
    try {
      const c = document.createElement('canvas'); c.width = 800; c.height = 500;
      const g = c.getContext('2d');
      g.fillStyle = '#F3F4F6'; g.fillRect(0, 0, 800, 500);
      g.fillStyle = '#fff'; g.fillRect(40, 40, 720, 420);
      g.strokeStyle = '#9CA3AF'; g.lineWidth = 2; g.strokeRect(40, 40, 720, 420);
      g.fillStyle = '#374151'; g.font = 'bold 28px sans-serif'; g.fillText('通帳イメージ(サンプル)', 70, 100);
      g.font = '22px sans-serif'; g.fillStyle = '#4B5563';
      const lines = text.split('\n'); lines.forEach((t, i) => g.fillText(t, 70, 160 + i * 40));
      g.fillStyle = '#9CA3AF'; g.font = '18px sans-serif'; g.fillText('※ 実際の通帳ではありません。動作確認用の画像です。', 70, 430);
      return c.toDataURL('image/jpeg', 0.8);
    } catch (e) { return null; }
  }

  function build() {
    const d = Calc.defaultData();
    d.org.name = '○○小学校PTA';
    d.org.fiscalYearLabel = '2026年度'; d.org.startDate = '2026-04-01'; d.org.endDate = '2027-03-31';
    d.org.signers = { accountants: ['会計A', '会計B'], auditors: ['監査C', '監査D'], chair: '会長E' };
    d.advancePeople = [{ id: 'p_a', name: '立替者A', affiliation: '3年2組 学級委員' }, { id: 'p_b', name: '立替者B', affiliation: '体育委員会' }, { id: 'p_c', name: '立替者C', affiliation: '夏祭り実行委員' }];
    Calc.applyStandardChart(d, 'general');
    // 特別会計
    d.funds.push({ id: 'f1', name: '周年行事積立金', type: 'special' });
    const incCat = d.categories.find(c => c.side === 'income').id;
    let expCat = d.categories.find(c => c.side === 'expense' && c.name === 'その他').id;
    const add = (side, fundId, cat, name, extra) => { const a = Object.assign({ id: Calc.uid('a'), code: Calc.nextCode(d, side), side, fundId, categoryId: cat, name, defaultNote: '', active: true, isBalancing: false, isCarryover: false, order: Calc.nextOrder(d.accountsChart) }, extra || {}); d.accountsChart.push(a); return a; };
    const f1carry = add('income', 'f1', incCat, '前年度繰越金', { isCarryover: true, defaultNote: '定期預金 前年度残高' });
    const f1tsumi = add('income', 'f1', incCat, '積立金', { defaultNote: '一般会計〈支出〉積立金繰出より' });
    const f1int = add('income', 'f1', incCat, '利息');
    const f1kinen = add('expense', 'f1', expCat, '記念品費');
    const acc = (fundId, side, name) => d.accountsChart.find(a => a.fundId === fundId && a.side === side && a.name === name);

    // 口座
    d.bankAccounts = [
      { id: 'b1', name: '○○銀行 普通', kind: 'ordinary', openingBalance: 1180000, memo: '一般会計 主口座', fundId: 'general' },
      { id: 'b2', name: '○○銀行 定期', kind: 'fixed', openingBalance: 800000, memo: '周年行事積立金', fundId: 'f1' },
      { id: 'cash', name: '現金(手許金)', kind: 'cash', openingBalance: 20000, memo: '小口', fundId: 'general' }
    ];

    // 予算(一般会計)
    const bg = Calc.ensureBudget(d, 'general');
    const line = (accId, amount, note, mark, details) => ({ id: Calc.uid('l'), accountId: accId, amount: amount || 0, note: note || '', mark: mark || '', details: details || [] });
    const det = (name, amount, note, qty, unitPrice) => ({ id: Calc.uid('d'), name, amount: amount || 0, note: note || '', qty: qty === undefined ? null : qty, unitPrice: unitPrice === undefined ? null : unitPrice });
    bg.income.push(line(acc('general', 'income', '前年度繰越金').id, 1200000, '普通口座・現金 前年度残高'));
    bg.income.push(line(acc('general', 'income', '会費').id, 0, '1家庭 ¥3,600/年(¥300/月×12)×会員数 180', '', [det('会費(年額)', 0, '300円×12か月×180会員', 2160, 300)]));
    bg.income.push(line(acc('general', 'income', '補助金・助成金').id, 50000, '市PTA連合会 活動助成'));
    bg.income.push(line(acc('general', 'income', '雑収入').id, 1000, '普通預金利子その他'));
    bg.expense.push(line(acc('general', 'expense', '行事費').id, 0, '', '※', [det('運動会 景品・飲料', 120000), det('入学式・卒業式 記念品', 90000, '', 190, 450), det('夏祭り', 60000)]));
    bg.expense.push(line(acc('general', 'expense', '広報費').id, 80000, '広報紙 年3回 印刷代'));
    bg.expense.push(line(acc('general', 'expense', '渉外費').id, 30000, '連合会分担金・他校交流'));
    bg.expense.push(line(acc('general', 'expense', '防犯費').id, 25000, '見守り活動 腕章・ベスト'));
    bg.expense.push(line(acc('general', 'expense', '会議費').id, 10000, '役員会・委員会 茶菓'));
    bg.expense.push(line(acc('general', 'expense', '消耗品費').id, 30000, '文房具・コピー用紙・インク'));
    bg.expense.push(line(acc('general', 'expense', '通信費').id, 15000, '郵送・振込手数料'));
    bg.expense.push(line(acc('general', 'expense', '慶弔費').id, 10000, ''));
    bg.expense.push(line(acc('general', 'expense', '保険料').id, 45000, 'PTA保険(○○互助会)', '★'));
    bg.expense.push(line(acc('general', 'expense', '備品費').id, 40000, 'テント修繕・運搬用カート'));
    bg.expense.push(line(acc('general', 'expense', '雑費').id, 5000, ''));
    bg.expense.push(line(acc('general', 'expense', '児童奨励費').id, 100000, '卒業記念品・各種大会参加補助'));
    bg.expense.push(line(acc('general', 'expense', '積立金繰出').id, 80000, '【特別会計: 周年行事積立金】〈収入〉へ', '☆'));
    bg.expense.push(line(acc('general', 'expense', '予備費').id, 0, '突発事項に対応する経費'));
    bg.footnotes = { '※': '行事費の内訳は内訳行のとおり。実施内容により科目内で流用することがあります。', '★': '児童・保護者の活動中の事故に備える保険。', '☆': '創立周年行事に向けた積立(特別会計へ繰出)。' };
    // 予算(特別会計)
    const bf = Calc.ensureBudget(d, 'f1');
    bf.income.push(line(f1carry.id, 800000, '定期預金 前年度残高'));
    bf.income.push(line(f1tsumi.id, 80000, '一般会計より繰入'));
    bf.income.push(line(f1int.id, 500, '定期預金利子'));
    bf.expense.push(line(f1kinen.id, 0, '周年記念品', '', [det('記念品(トートバッグ)', 0, '', 700, 350), det('記念品(ボールペン)', 0, '', 700, 120)]));

    // 記録
    const E = [];
    // 伝票を 1 枚追加。単一科目なら明細行 1 本、lines を渡せば複数行(1 レシートに複数科目)
    let seq = 0;
    const ent = (date, type, fundId, accName, amount, desc, payment, bankId, extra) => {
      extra = extra || {};
      const a = type === 'transfer' ? null : acc(fundId, type, accName);
      const lines = extra.lines || (a ? [{ id: Calc.uid('l'), fundId, accountId: a.id, detailId: extra.detailId || null, amount, desc: '' }] : []);
      delete extra.lines; delete extra.detailId;
      const e = Object.assign({ id: Calc.uid('e'), no: 'V-' + String(++seq).padStart(4, '0'), date, type, lines, amount: lines.length ? Calc.sum(lines, l => l.amount) : amount, desc, payment: payment || 'bank', bankAccountId: payment === 'advance' || payment === 'none' ? null : bankId, toBankAccountId: null, advance: null, receipt: true, memo: '' }, extra);
      E.push(e); return e;
    };
    const L = (fundId, accName, amount, ldesc, detName) => ({ id: Calc.uid('l'), fundId, accountId: acc(fundId, 'expense', accName).id, detailId: detName ? detId(fundId, accName, detName) : null, amount, desc: ldesc || '' });
    const adv = (person) => ({ advance: { person, personId: (d.advancePeople.find(p => p.name === person) || {}).id || null, status: 'unsettled', settledDate: null, settledBankAccountId: null, settlementId: null } });
    const detId = (fundId, accName, detName) => { const b = d.budget[fundId]; for (const s of ['income', 'expense']) for (const l of b[s]) { const dd = (l.details || []).find(x => x.name === detName); if (dd && l.accountId === acc(fundId, s, accName).id) return dd.id; } return null; };

    ent('2026-04-01', 'income', 'general', '前年度繰越金', 1200000, '前年度繰越金(期首残高と連動)', 'none', null, { receipt: false, memo: '口座タブの期首残高(普通 1,180,000 + 現金 20,000)から自動作成', auto: 'carryover', autoFundId: 'general' });
    ent('2026-04-01', 'income', 'f1', '前年度繰越金', 800000, '前年度繰越金(期首残高と連動)', 'none', null, { receipt: false, memo: '口座タブの期首残高(定期 800,000)から自動作成', auto: 'carryover', autoFundId: 'f1' });
    ent('2026-04-20', 'income', 'general', '会費', 324000, '会費 前期分(180家庭 × 1,800円)', 'bank', 'b1', { detailId: detId('general', '会費', '会費(年額)') });
    ent('2026-04-25', 'expense', 'general', '消耗品費', 4860, 'コピー用紙・名簿用ファイル', 'bank', 'cash');
    ent('2026-05-10', 'expense', 'general', '会議費', 2640, '第1回役員会 お茶', 'advance', null, adv('立替者A'));
    ent('2026-05-15', 'expense', 'general', '通信費', 3300, '総会資料 郵送', 'bank', 'b1');
    ent('2026-05-30', 'expense', 'general', '渉外費', 20000, '市PTA連合会 分担金', 'bank', 'b1');
    ent('2026-06-05', 'expense', 'general', '保険料', 44400, 'PTA保険(○○互助会) 年間保険料', 'bank', 'b1');
    // 複数行の伝票の例: 運動会の買い出し 1 レシートに「行事費/景品」「行事費/飲料」「消耗品費」
    ent('2026-06-12', 'expense', 'general', null, 0, '運動会 買い出し(○○ストア レシート1枚)', 'advance', null, Object.assign(adv('立替者B'), { lines: [
      L('general', '行事費', 32000, '参加賞(文房具セット)', '運動会 景品・飲料'),
      L('general', '行事費', 18400, 'スポーツドリンク・紙コップ', '運動会 景品・飲料'),
      L('general', '消耗品費', 8500, 'ガムテープ・養生テープ・ゴミ袋')
    ] }));
    ent('2026-06-12', 'expense', 'general', '行事費', 12800, '運動会 テント設営用ロープ・ペグ', 'advance', null, Object.assign(adv('立替者A'), { detailId: detId('general', '行事費', '運動会 景品・飲料') }));
    ent('2026-06-20', 'income', 'general', '補助金・助成金', 50000, '市PTA連合会 活動助成金', 'bank', 'b1');
    ent('2026-06-30', 'expense', 'general', '積立金繰出', 80000, '周年行事積立金へ繰出', 'bank', 'b1');
    ent('2026-06-30', 'income', 'f1', '積立金', 80000, '一般会計より繰入', 'bank', 'b2');
    // 複数行の伝票の例: 印刷会社への振込 1 件に「広報費(印刷)」「通信費(発送)」
    ent('2026-07-05', 'expense', 'general', null, 0, '○○印刷 広報紙 第1号(印刷+発送)', 'bank', 'b1', { lines: [
      L('general', '広報費', 27500, '広報紙 第1号 印刷 600部'),
      L('general', '通信費', 2200, '広報紙 配送料')
    ] });
    ent('2026-07-18', 'expense', 'general', '防犯費', 18700, '見守りベスト 10枚', 'bank', 'b1');
    ent('2026-08-02', 'expense', 'general', '行事費', 41200, '夏祭り 景品・かき氷材料', 'advance', null, Object.assign(adv('立替者C'), { detailId: detId('general', '行事費', '夏祭り') }));
    ent('2026-08-20', 'transfer', null, null, 30000, '小口現金の補充', 'bank', 'b1', { toBankAccountId: 'cash', receipt: false });
    ent('2026-09-10', 'expense', 'general', '消耗品費', 6380, 'プリンタインク', 'bank', 'cash');
    ent('2026-09-15', 'income', 'general', '雑収入', 120, '普通預金 利息', 'bank', 'b1', { receipt: false });
    ent('2026-09-15', 'income', 'f1', '利息', 240, '定期預金 利息', 'bank', 'b2', { receipt: false });
    ent('2026-10-05', 'expense', 'general', '会議費', 1980, '第3回役員会 お茶', 'advance', null, adv('立替者A'));
    ent('2026-10-20', 'income', 'general', '会費', 318000, '会費 後期分(一部未納)', 'bank', 'b1', { detailId: detId('general', '会費', '会費(年額)') });
    ent('2026-11-08', 'expense', 'general', '広報費', 27500, '広報紙 第2号 印刷', 'bank', 'b1');
    ent('2026-11-15', 'expense', 'f1', '記念品費', 245000, '周年記念 トートバッグ 700個', 'bank', 'b2', { detailId: detId('f1', '記念品費', '記念品(トートバッグ)') });
    ent('2026-12-01', 'expense', 'general', '慶弔費', 5500, '弔電・供花', 'bank', 'cash');
    // 複数行の伝票の例: 100円ショップで役員会のお茶と文房具をまとめ買い(現金)
    ent('2026-12-03', 'expense', 'general', null, 0, '○○百均 役員会のお茶・文房具', 'bank', 'cash', { lines: [
      L('general', '会議費', 1100, '第4回役員会 お茶・菓子'),
      L('general', '消耗品費', 2200, 'マジック・付箋・クリアファイル')
    ] });
    d.entries = E;

    // 精算書(立替者B: 承認済・精算済)
    const sB = { id: Calc.uid('s'), no: '2026-001', person: '立替者B', affiliation: '体育委員会', requestDate: '2026-06-20', entryIds: E.filter(e => e.advance && e.advance.person === '立替者B').map(e => e.id), createdAt: '2026-06-20', period: null, payoutEntryId: null, formIssued: false, approvals: [{ role: '会計', checked: true, date: '2026-06-22' }, { role: '会長', checked: true, date: '2026-06-23' }], settledDate: null, settledBankAccountId: null };
    sB.period = Calc.settlementPeriod(d, sB);
    d.advances.settlements.push(sB);
    Calc.recordSettlement(d, sB.id, 'b1', '2026-06-25');
    // 精算書(立替者C: 承認待ち)
    const sC = { id: Calc.uid('s'), no: '2026-002', person: '立替者C', affiliation: '夏祭り実行委員', requestDate: '2026-08-10', entryIds: E.filter(e => e.advance && e.advance.person === '立替者C').map(e => e.id), createdAt: '2026-08-10', period: null, payoutEntryId: null, formIssued: false, approvals: [{ role: '会計', checked: true, date: '2026-08-12' }, { role: '会長', checked: false, date: null }], settledDate: null, settledBankAccountId: null };
    sC.period = Calc.settlementPeriod(d, sC);
    d.advances.settlements.push(sC);
    for (const id of sC.entryIds) Calc.byId(d.entries, id).advance.settlementId = sC.id;

    // 照合記録(9月末)
    const bb = Calc.bankBalances(d);
    const bookAt = (id, date) => { const o = bb[id]; let bal = o.opening; for (const r of o.rows) if (r.date <= date) bal += r.inAmt - r.outAmt; return bal; };
    const b1book = bookAt('b1', '2026-09-30');
    d.reconciliations.push({ id: Calc.uid('r'), bankAccountId: 'b1', date: '2026-09-30', bankBalance: b1book, bookBalance: b1book, diff: 0, photo: placeholderPhoto('○○銀行 普通  2026.9.30\n残高  ' + Calc.fmt(b1book) + ' 円'), memo: '9月末 月次照合' });
    const b2book = bookAt('b2', '2026-09-30');
    d.reconciliations.push({ id: Calc.uid('r'), bankAccountId: 'b2', date: '2026-09-30', bankBalance: b2book, bookBalance: b2book, diff: 0, photo: null, memo: '9月末 月次照合(通帳記帳)' });

    d.meta.createdAt = new Date().toISOString(); d.meta.updatedAt = d.meta.createdAt;
    return d;
  }
  return { build };
})();
