/* tab_settings.js — 設定(団体・年度・署名欄・パスワード・年度繰越・データ) */
var TabSettings = (function () {
  'use strict';
  const { el, field, toast, confirm, prompt, App } = UI;

  function render(main) {
    const d = Store.data;
    const org = d.org;
    const txt = (val, onChange, attrs) => el('input', Object.assign({ type: 'text', value: val || '', onChange: e => { onChange(e.target.value); Store.commit(); } }, attrs || {}));

    // 団体・年度
    main.appendChild(el('div.panel', [
      el('div.panel-head', el('h2', '団体・年度')),
      el('div.form-grid', [
        field('団体名', txt(org.name, v => org.name = v.trim(), { placeholder: '例: ○○小学校PTA' }), { wide: true }),
        field('年度の表示', txt(org.fiscalYearLabel, v => org.fiscalYearLabel = v.trim() || Calc.fiscalYearLabelFor(org.startDate, ''), { placeholder: '例: 2026年度' }), { hint: '開始日を変えると自動で更新されます(自分で書き換えた表示はそのまま)。和暦: ' + Calc.warekiFiscalYear(org.startDate) }),
        field('会計期間 開始日', el('input', { type: 'date', value: org.startDate, onChange: e => { if (e.target.value) { const auto = Calc.isAutoFiscalLabel(org.fiscalYearLabel); org.startDate = e.target.value; if (auto) org.fiscalYearLabel = Calc.fiscalYearLabelFor(org.startDate, org.fiscalYearLabel); Calc.syncCarryoverVouchers(d); Store.commit(); App.refresh(); } } })),
        field('会計期間 終了日', el('input', { type: 'date', value: org.endDate, onChange: e => { if (e.target.value) { org.endDate = e.target.value; Store.commit(); App.refresh(); } } }))
      ])
    ]));

    // 署名欄・役職名
    const s = org.signers, rn = org.roleNames;
    const listEditor = (arr, label) => el('div.row', arr.map((v, i) => txt(v, nv => arr[i] = nv.trim(), { placeholder: label + (i + 1), style: { width: '160px' } })).concat([
      el('button.btn.small', { type: 'button', onClick: () => { arr.push(''); Store.commit(); App.refresh(); } }, '＋'),
      arr.length > 1 ? el('button.btn.small', { type: 'button', onClick: () => { arr.pop(); Store.commit(); App.refresh(); } }, '−') : null
    ]));
    main.appendChild(el('div.panel', [
      el('div.panel-head', el('h2', '署名欄・役職名')),
      el('p.muted', '帳票(決算報告書・予算書・精算書)の署名欄と承認欄に使います。名前は空欄でもかまいません(手書き用の線が出ます)。'),
      el('div.form-grid', [
        field('役職名: 会計', txt(rn.accountants, v => rn.accountants = v.trim() || '会計')),
        field('役職名: 会計監査', txt(rn.auditors, v => rn.auditors = v.trim() || '会計監査')),
        field('役職名: 会長', txt(rn.chair, v => rn.chair = v.trim() || '会長'))
      ]),
      el('div.form-grid', { style: { marginTop: '10px' } }, [
        field(rn.accountants + '(複数可)', listEditor(s.accountants, rn.accountants), { wide: true }),
        field(rn.auditors + '(複数可)', listEditor(s.auditors, rn.auditors), { wide: true }),
        field(rn.chair, txt(s.chair, v => s.chair = v.trim(), { style: { width: '160px' } }))
      ])
    ]));

    // 表示
    main.appendChild(el('div.panel', [
      el('div.panel-head', el('h2', '表示')),
      el('div.form-grid', [
        field('マイナスの表示', el('div.btn-group', [['△', '△ 1,000'], ['-', '-1,000']].map(([v, l]) => el('button.btn.small' + (d.settings.negStyle === v ? '.on' : ''), { type: 'button', onClick: () => { d.settings.negStyle = v; Store.commit(); App.refresh(); } }, l)))),
        field('既定の用紙', el('div.btn-group', ['A4', 'B4'].map(p => el('button.btn.small' + (d.settings.paper === p ? '.on' : ''), { type: 'button', onClick: () => { d.settings.paper = p; Store.commit(); App.refresh(); } }, p))))
      ])
    ]));

    // クラウド版: ログイン・保存場所・担当者の追加
    if (Store.isGas()) {
      const g = Store.S.gas;
      main.appendChild(el('div.panel', [
        el('div.panel-head', [el('h2', 'Google スプレッドシートとの接続'), UI.badge(g.conflict ? '競合中' : (g.dirty || g.saving ? '保存待ち' : '保存済み'), g.conflict ? 'error' : (g.dirty || g.saving ? 'warn' : 'ok'))]),
        el('dl.kv-list', [
          el('div.row', [el('b', 'ログイン中:'), el('span', g.me || '(メール不明)')]),
          el('div.row', [el('b', 'データの場所:'), g.dataSheetUrl ? el('a', { href: g.dataSheetUrl, target: '_top', rel: 'noopener' }, 'このスプレッドシートの非表示シート「_data」') : el('span.muted', 'このスプレッドシートの非表示シート「_data」(最初の保存で作られます)')]),
          el('div.row', [el('b', 'スプレッドシート:'), g.ssUrl ? el('a', { href: g.ssUrl, target: '_top', rel: 'noopener' }, g.ssName || 'PTA会計帳簿') : el('span.muted', '—')]),
          el('div.row', [el('b', '帳簿の版:'), el('span', String(g.version || 0) + (d.meta.updatedBy ? '(最終保存: ' + d.meta.updatedBy + ')' : ''))])
        ]),
        el('div.note', { style: { marginTop: '10px' } }, ['このPTAの会計担当者を追加するには: スプレッドシートを「共有」で相手の Google アカウントに「編集者」として渡してください(共有設定がそのまま担当者名簿になります)。引き継ぎは「オーナー権限を譲渡」。', el('br'), '帳簿パスワードはこの方式では使いません(アクセス制御は Google アカウントと共有設定に委ねます)。']),
        el('div.row', { style: { marginTop: '10px' } }, [
          el('button.btn.primary', { type: 'button', onClick: () => PtaApp.makeSnapshot() }, 'スナップショットを作る'),
          el('button.btn', { type: 'button', onClick: () => PtaApp.downloadCopy() }, '控えをダウンロード'),
          el('button.btn', { type: 'button', onClick: () => PtaApp.doOpen() }, '帳簿ファイルを取り込む(置き換え)')
        ])
      ]));
      main.appendChild(renderSnapshots(g));
    }

    // パスワード(単一 HTML 版のみ)
    const has = Store.hasPassword();
    if (!Store.isGas()) main.appendChild(el('div.panel', [
      el('div.panel-head', [el('h2', '帳簿パスワード'), UI.badge(has ? '設定中(暗号化して保存)' : '未設定', has ? 'ok' : null)]),
      el('p.muted', 'パスワードを設定すると、帳簿ファイルとこのブラウザ内の自動保存が暗号化され(PBKDF2 ' + PtaCrypto.ITER.toLocaleString('ja-JP') + '回 + AES-GCM 256bit)、パスワードなしでは開けなくなります。'),
      el('div.note.error', 'パスワードを忘れると、帳簿は二度と開けません(復元する方法はありません)。別の場所に控えてください。'),
      el('div.row', { style: { marginTop: '10px' } }, [
        el('button.btn.primary', { type: 'button', onClick: () => setPassword(has) }, has ? 'パスワードを変更' : 'パスワードを設定'),
        has ? el('button.btn.danger', { type: 'button', onClick: async () => { if (await confirm('パスワードを解除して、暗号化なしで保存するようにしますか?', { okLabel: '解除する' })) { await Store.setPassword(''); toast('パスワードを解除しました'); App.refresh(); PtaApp.renderHeader(); } } }, '解除') : null
      ])
    ]));

    // 年度繰越
    const ig = Calc.integrity(d);
    main.appendChild(el('div.panel', [
      el('div.panel-head', el('h2', '年度繰越')),
      el('p.muted', '今年度の帳簿を閉じて、次年度の帳簿を作ります。科目・口座を引き継ぎ、期首残高 = 今年度の期末残高、前年度繰越金を収入予算と期首の記録に自動セットし、未精算の立替を引き継ぎます。'),
      ig.ok ? null : el('div.note.warn', '整合チェックが不一致です(差額 ' + Calc.fmt(ig.diff) + ' 円)。繰越の前に「予算実績対比(決算)」で確認することをおすすめします。'),
      el('div.row', { style: { marginTop: '10px' } }, el('button.btn', { type: 'button', onClick: rollover }, '新年度の帳簿を作る'))
    ]));

    // データ
    main.appendChild(el('div.panel', [
      el('div.panel-head', el('h2', 'データ')),
      el('div.row', [
        Store.isGas() ? null : el('button.btn.primary', { type: 'button', onClick: () => PtaApp.doSave(false) }, '帳簿を保存'),
        !Store.isGas() && window.showSaveFilePicker ? el('button.btn', { type: 'button', onClick: () => PtaApp.doSave(true) }, '名前を付けて保存') : null,
        Store.isGas() ? null : el('button.btn', { type: 'button', onClick: () => PtaApp.doOpen() }, '帳簿を開く'),
        el('button.btn', { type: 'button', onClick: () => Store.downloadText(Calc.entriesCSV(d, d.entries.slice().sort((a, b) => a.date.localeCompare(b.date))), (org.name || 'PTA') + '_' + org.fiscalYearLabel + '_記録一覧.csv', 'text/csv') }, 'CSV書き出し(記録)'),
        el('button.btn', { type: 'button', onClick: loadSample }, 'サンプルデータを入れる')
      ]),
      // 貼り付け取り込み: ファイル選択が使いにくい端末(iPad・クラウド版のダイアログ内)向け。検証・確認・normalize・保存は PtaApp.loadText と同じ経路
      (() => {
        const ta = el('textarea#paste-json', { rows: 4, placeholder: '帳簿ファイル(.json)の中身をここに貼り付けてください', spellcheck: 'false', style: { width: '100%', fontFamily: 'ui-monospace, monospace', fontSize: '12px' } });
        return el('details', { style: { marginTop: '10px' } }, [
          el('summary', { style: { cursor: 'pointer' } }, '帳簿データ(JSON)を貼り付けて取り込む'),
          el('p.muted', { style: { margin: '6px 0', fontSize: '12.5px' } }, 'ファイル選択が使いにくい端末向けです。帳簿ファイル(.json)をテキストとして開き、全文をコピーして貼り付け、「取り込む(置き換え)」を押してください。いま開いている帳簿は置き換えられます。'),
          ta,
          el('div.row', { style: { marginTop: '6px' } }, el('button.btn#paste-import', { type: 'button', onClick: async () => {
            const text = ta.value.trim();
            if (!text) { UI.toast('貼り付け欄が空です', 'error'); return; }
            if (await PtaApp.loadText(text, '貼り付け')) ta.value = '';
          } }, '取り込む(置き換え)'))
        ]);
      })(),
      el('p.muted', { style: { marginTop: '10px', fontSize: '12.5px' } }, Store.isGas()
        ? '帳簿は変更の 2 秒後にこのスプレッドシート(非表示シート _data)へ自動保存されます(この端末には残りません)。月次照合の保存と年度繰越のときは自動でスナップショットも作ります。'
        : 'ヘッダの「下書き HH:MM」はこのブラウザの中(localStorage)に残る下書きで、本保存ではありません(写真は含まれず、ブラウザのデータ消去や別のパソコンでは見られません)。作業の終わりには必ず「帳簿を保存」で .json ファイルを残してください。前回の保存から変更があると「帳簿を保存」ボタンに ● が付きます。' + (Store.S.fileHandle ? ' 現在の保存先: ' + Store.S.fileHandle.name : '')),
      renderBackups()
    ]));

    // 危険な操作(全消去)は別区画。「消去」と入力しないと実行できない。直前に退避して 1 回だけ元に戻せる
    main.appendChild(el('div.panel.danger-zone', [
      el('div.panel-head', el('h2', '危険な操作')),
      el('p.muted', '全消去はこの帳簿の内容(科目・口座・伝票・予算・照合記録)をすべて消します。' + (Store.isGas() ? '消す前にスナップショットを自動で残します。' : '消す前にブラウザ内へ退避します(設定の「ブラウザ内に退避した帳簿」から書き出せます)。') + '保存済みの帳簿ファイルは消えません。'),
      el('div.row', { style: { marginTop: '8px' } }, el('button.btn.danger', { type: 'button', onClick: resetAll }, '全消去…'))
    ]));

    main.appendChild(el('div.panel', [
      el('div.panel-head', el('h2', 'このソフトについて')),
      el('p', 'PTA会計帳簿 バージョン ' + Calc.APP_VERSION + '　MIT ライセンス　© ' + Calc.AUTHOR_NAME),
      el('p.muted', { style: { fontSize: '12.5px' } }, ['正規の配布元: ', el('a', { href: Calc.OFFICIAL_URL, target: '_top', rel: 'noopener' }, Calc.OFFICIAL_URL), '(ここ以外から入手したものは使わないでください)']),
      el('p.muted', { style: { fontSize: '12.5px' } }, 'このソフトは現状有姿で提供され、動作・計算結果・帳票の正確性を保証しません。会計監査や専門家による確認の代わりにはなりません。作者は、故意または重大な過失による場合を除き、利用により生じた損害について責任を負いません(この定めが無効とされる場合、過失による責任は現実に生じた直接かつ通常の損害に限り 1 万円を上限とします)。詳しくは正規の配布元(https://pta-daredemo-kaikei.github.io/pta-kaikei/)の README「免責」をご覧ください。' + (Store.isGas() ? ' 帳簿データは利用者の Google アカウントのスプレッドシート(Google のサーバー)に保存されます。作者(配布者)が受け取ったり見たりすることはありません。' : ' 帳簿データはこのパソコンの中だけに保存され、外部へは送信されません。'))
    ]));
  }

  // ドライブ方式: スナップショット一覧(スプレッドシート内の非表示シート)と「この時点に戻す」
  function renderSnapshots(g) {
    const list = g.snapshots || [];
    const fmtWhen = (iso) => iso ? new Date(iso).toLocaleString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    const fmtBytes = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : (n || 0) + ' 字';
    const tb = el('tbody', list.map(sn => el('tr', [
      el('td.nowrap', fmtWhen(sn.createdAt) || sn.name.replace('_snap_', '')), el('td', [sn.label || el('span.muted', '(ラベルなし)'), ' ', UI.badge(sn.auto ? '自動' : '手動', sn.auto ? null : 'accent')]),
      el('td.muted', sn.createdBy || ''), el('td.num', '版 ' + (sn.version || 0)), el('td.num', fmtBytes(sn.bytes)),
      el('td.actions', el('button.btn.small', { type: 'button', onClick: async () => {
        if (!(await confirm('帳簿を「' + (sn.label || sn.name) + '」(' + fmtWhen(sn.createdAt) + ')の時点に戻します。\n戻す前に、いまの帳簿は自動でスナップショットに残します。\nよろしいですか?', { okLabel: 'この時点に戻す', danger: true }))) return;
        try { await Store.gasRestore(sn.name); toast('戻しました(戻す前の状態もスナップショットに残っています)', 'ok', 4000); App.show('home'); }
        catch (e) { toast(e.message, 'error', 4000); }
      } }, 'この時点に戻す'))
    ])));
    return el('div.panel', [
      el('div.panel-head', [el('h3', 'スナップショット(' + list.length + ' 件)'), el('button.btn.small', { type: 'button', onClick: async () => { await Store.gasListSnapshots(); App.refresh(); } }, '一覧を更新')]),
      el('p.muted', '月次照合の保存・年度繰越・復元の前に自動で、またボタンで手動で、その時点の帳簿をスプレッドシート内の非表示シート(_snap_…)に残します。自動分は 36 件を超えると古いものから消えます(手動分は残ります)。'),
      list.length ? el('div.tbl-wrap', el('table.tbl.compact', [el('thead', el('tr', [el('th', '日時'), el('th', 'ラベル'), el('th', '作成者'), el('th.num', '版'), el('th.num', '大きさ'), el('th', '')])), tb])) : el('div.empty', 'スナップショットはまだありません')
    ]);
  }

  // ブラウザ内に退避した下書き(空の帳簿で始めた時・年度繰越時)を取り出す
  function renderBackups() {
    const keys = Store.listBackups();
    if (!keys.length) return null;
    return el('details', { style: { marginTop: '10px' } }, [
      el('summary', { style: { cursor: 'pointer', fontSize: '12.5px' } }, 'ブラウザ内に退避した帳簿(' + keys.length + ' 件)'),
      el('ul', { style: { margin: '6px 0 0 16px', fontSize: '12.5px' } }, keys.map(k => el('li', [
        el('span', k.replace(Store.LS_KEY + ':', '')), ' ',
        el('button.btn.small', { type: 'button', onClick: () => Store.downloadText(localStorage.getItem(k), k.replace(/[^\w぀-鿿-]/g, '_') + '.json', 'application/json') }, 'ファイルに書き出す'), ' ',
        el('button.btn.small.ghost.danger', { type: 'button', onClick: async () => { if (await confirm('退避した帳簿を消しますか?')) { localStorage.removeItem(k); App.refresh(); } } }, '消す')
      ])))
    ]);
  }

  async function setPassword(has) {
    const p1 = await prompt(has ? '新しいパスワードを入力してください(8文字以上)' : 'パスワードを入力してください(8文字以上)', { title: '帳簿パスワード', type: 'password' });
    if (p1 === null) return;
    if (p1.length < 8) { toast('パスワードは 8 文字以上にしてください', 'error'); return; }
    if (/^(.)\1+$/.test(p1) || /^\d+$/.test(p1)) { toast('数字だけ・同じ文字の繰り返しのパスワードは使えません', 'error'); return; }
    const p2 = await prompt('確認のため、もう一度入力してください', { title: '帳簿パスワード(確認)', type: 'password' });
    if (p2 === null) return;
    if (p1 !== p2) { toast('2回の入力が一致しません', 'error'); return; }
    try { await Store.setPassword(p1); toast('パスワードを設定しました。帳簿ファイルも保存し直してください', 'ok', 3500); App.refresh(); PtaApp.renderHeader(); }
    catch (e) { toast('設定に失敗しました: ' + e.message, 'error'); }
  }

  async function rollover() {
    const d = Store.data;
    const nextLabel = Calc.fiscalYearLabelFor(Calc.addYears(d.org.startDate, 1), d.org.fiscalYearLabel);
    const ok = await confirm('次年度(' + nextLabel + ')の帳簿を作ります。\n\nまず今年度の帳簿ファイルを保存します(保存が完了しないと繰越は行いません)。そのあと画面は次年度の帳簿に切り替わります。\n\n続けますか?', { okLabel: '今年度を保存して繰越へ' });
    if (!ok) return;
    const r = await PtaApp.doSave(true);
    if (!r || (r.method !== 'fs' && r.method !== 'download')) { toast('今年度の帳簿が保存されなかったため、繰越を中止しました', 'error', 4000); return; }
    const archived = await Store.archivePrevYear();
    const nd = Calc.rollover(d);
    Store.S.fileHandle = null;
    Store.replaceData(nd);
    toast('次年度の帳簿を作りました' + (archived ? '(前年度はブラウザ内にも退避しました)' : '') + '。帳簿ファイルを新しい名前で保存してください', 'ok', 5000);
    App.show('home');
  }

  async function resetAll() {
    const d = Store.data;
    const inp = el('input', { type: 'text', placeholder: '消去', style: { width: '160px' } });
    const ok = await new Promise(resolve => {
      let done = false; const fin = v => { if (!done) { done = true; resolve(v); } };
      UI.modal({ title: '本当に全消去しますか?', sticky: true,
        body: el('div', [el('p', (d.org.name ? '「' + d.org.name + '」の' : 'この') + '帳簿のデータをすべて消去します。取り消すには、消去直後に表示される「元に戻す」を押してください(1 回だけ)。'), el('p', { style: { marginTop: '8px' } }, '確認のため「消去」と入力してください:'), inp]),
        buttons: [{ label: 'やめる', onClick: () => fin(false) }, { label: '全消去する', danger: true, onClick: () => { if (inp.value.trim() !== '消去') { toast('「消去」と入力してください', 'error'); return false; } fin(true); } }],
        onClose: () => fin(false) });
    });
    if (!ok) return;
    const backupJson = JSON.stringify(d);
    try { if (Store.isGas()) await Store.gasSnapshot('全消去前', true); else Store.backupLocal(); } catch (e) { toast('消去前のスナップショットを作れませんでした(' + e.message + ')。消去は続けます', 'error', 5000); }
    Store.reset();
    App.show('home');
    PtaApp.showBanner('undo-reset', '帳簿を全消去しました。', [{ label: '元に戻す', primary: true, onClick: () => { Store.replaceData(JSON.parse(backupJson)); PtaApp.hideBanner('undo-reset'); toast('元に戻しました', 'ok'); App.show('home'); } }, { label: '閉じる', onClick: () => PtaApp.hideBanner('undo-reset') }], 'warn');
  }

  async function loadSample() {
    const d = Store.data;
    if ((d.entries.length || d.accountsChart.length) && !(await confirm('いまの帳簿の内容を消して、架空のサンプルデータを入れます。よろしいですか?', { danger: true, okLabel: 'サンプルを入れる' }))) return;
    Store.replaceData(Sample.build());
    toast('サンプルデータを入れました(団体名・人名・数値はすべて架空です)', 'ok', 3500);
    App.show('home');
  }

  return { id: 'settings', title: '設定', render };
})();
