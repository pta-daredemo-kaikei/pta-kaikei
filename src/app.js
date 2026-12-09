/* app.js — 起動・ヘッダー・保存/開く・下書き復元・ドラッグ&ドロップ読込・常設バナー・クラウド版(Google Apps Script)の接続 */
(function () {
  'use strict';
  const { el, toast, modal, prompt, confirm, App } = UI;

  function renderHeader() {
    const d = Store.data;
    const info = document.getElementById('orginfo');
    UI.clear(info);
    if (d.org.name) info.appendChild(el('span', d.org.name));
    else info.appendChild(el('a', { href: '#settings', style: { fontWeight: 600 }, onClick: (ev) => { ev.preventDefault(); App.show('settings'); } }, '団体名を設定する'));
    info.appendChild(el('span', ' ／ ' + Calc.fiscalLabel(d.org) + ' ' + d.org.startDate.replace(/-/g, '/') + '〜' + d.org.endDate.replace(/-/g, '/') + (Store.hasPassword() ? ' 🔒' : '')));
    renderIncompleteBadge();
  }
  // ヘッダの「不完全な伝票」バッジと一覧モーダル
  function renderIncompleteBadge() {
    const b = document.getElementById('incomplete-badge');
    const n = Store.S.ready ? Calc.incompleteItems(Store.data).length : 0;
    b.classList.toggle('hidden', !n);
    b.textContent = n ? '直す必要がある伝票 ' + n + ' 件' : '';
    b.onclick = showIncompleteModal;
  }
  function showIncompleteModal() {
    const d = Store.data;
    const items = Calc.incompleteItems(d);
    const KIND = { voucher: '伝票', budgetLine: '予算行', settlement: '精算書', reconciliation: '照合記録' };
    const m = modal({
      title: '直す必要がある伝票(' + items.length + ' 件)— クリックで修正画面を開く', wide: true,
      body: items.length ? el('div.tbl-wrap', el('table.tbl.compact', [el('thead', el('tr', [el('th', '種類'), el('th', '日付'), el('th', 'No'), el('th', '摘要'), el('th', '理由')])),
        el('tbody', items.map(it => el('tr.incomplete-row', { style: { cursor: 'pointer' }, onClick: () => { m.close(); openIncomplete(it); } }, [el('td', KIND[it.kind] || it.kind), el('td.nowrap', it.date || ''), el('td.nowrap', it.no || ''), el('td', it.desc || ''), el('td', it.reason)])))])) : el('div.empty', '直す必要がある伝票はありません'),
      buttons: [{ label: '閉じる' }]
    });
  }
  function openIncomplete(it) {
    if (it.kind === 'voucher') App.show('entries', { edit: it.id, highlight: true });
    else if (it.kind === 'budgetLine') App.show('budget', { highlightLine: it.id, fundId: it.fundId });
    else if (it.kind === 'settlement') App.show('advance');
    else App.show('bank');
  }
  function setSaveState(text, cls) {
    const s = document.getElementById('savestate');
    s.textContent = text; s.className = 'savestate ' + (cls || '');
    renderUnsaved();
  }
  // 単一 HTML 版: 最後の「帳簿を保存」以降に変更があればボタンに未保存バッジ
  function renderUnsaved() {
    if (Store.isGas()) return;
    const b = document.getElementById('btn-save');
    const dirty = Store.S.ready && Store.S.fileDirty && (Store.data.entries.length || Store.data.accountsChart.length || Store.data.org.name);
    b.classList.toggle('unsaved', !!dirty);
    b.textContent = dirty ? '● 帳簿を保存' : '帳簿を保存';
    b.title = dirty ? '前回の保存から変更があります。帳簿ファイル(.json)に保存してください' : '帳簿ファイル(.json)に保存します(本保存)';
  }
  const hhmm = (d) => (d instanceof Date ? d : new Date(d || Date.now())).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });

  async function doSave(saveAs, allowMissingPhotos) {
    if (Store.isGas()) return gasSaveButton();
    try {
      const r = await Store.saveToFile({ saveAs, allowMissingPhotos });
      if (r.method === 'fs') toast('帳簿ファイルを保存しました: ' + r.name, 'ok');
      else if (r.method === 'download') toast('帳簿ファイルをダウンロードしました: ' + r.name, 'ok');
      return r;
    } catch (e) {
      if (e && e.code === 'MISSING_PHOTOS') return missingPhotosDialog(saveAs);
      console.error(e); toast('保存に失敗しました: ' + e.message, 'error'); return { method: 'error' };
    }
  }
  // 下書きから復元した帳簿には写真が入っていない。元ファイルの写真を上書きで失わないよう止めて選ばせる
  function missingPhotosDialog(saveAs) {
    const n = Store.omittedPhotos().length;
    return new Promise(resolve => {
      let done = false; const fin = v => { if (!done) { done = true; resolve(v); } };
      modal({
        title: '写真が入っていません', sticky: true,
        body: el('div', [
          el('p', 'この帳簿はブラウザ内の下書きから復元したため、照合写真 ' + n + ' 件が入っていません(写真は下書きに含めない仕組みです)。'),
          el('p', 'このまま保存して前回の帳簿ファイルに上書きすると、写真が永久に失われます。'),
          el('div.note', '前回保存した帳簿ファイルを開くと、写真だけを戻してから保存できます。')
        ]),
        buttons: [
          { label: 'やめる', onClick: () => fin({ method: 'cancel' }) },
          { label: '写真なしで保存する(非推奨)', danger: true, onClick: async () => { fin(await doSave(saveAs, true)); } },
          { label: '前回の帳簿ファイルから写真を戻す', primary: true, onClick: async () => {
            const ok = await restorePhotosFromFile();
            if (ok && !Store.omittedPhotos().length) fin(await doSave(saveAs));
            else fin({ method: 'cancel' });
          } }
        ],
        onClose: () => fin({ method: 'cancel' })
      });
    });
  }
  async function restorePhotosFromFile() {
    const r = await Store.openFilePicker(); if (!r) return false;
    let obj;
    try { obj = JSON.parse(r.text); } catch (e) { toast('JSON として読めませんでした', 'error'); return false; }
    try {
      if (PtaCrypto.isEncrypted(obj)) {
        const pw = await prompt('前回の帳簿ファイルのパスワード', { type: 'password', okLabel: '開く' }); if (pw === null) return false;
        obj = (await PtaCrypto.decrypt(obj, pw)).obj;
      }
      const n = Store.restorePhotosFrom(obj);
      const left = Store.omittedPhotos().length;
      toast(n ? '写真を ' + n + ' 件戻しました' + (left ? '(' + left + ' 件は見つかりませんでした)' : '') : 'このファイルに該当する写真はありませんでした', n ? 'ok' : 'error', 3500);
      App.refresh();
      return n > 0;
    } catch (e) { toast(e.message, 'error'); return false; }
  }
  async function doOpen() {
    const r = await Store.openFilePicker();
    if (!r) return;
    await loadText(r.text, r.name, r.handle);
  }
  async function confirmClose() {
    if (!Store.S.ready || !Store.data.entries.length) return true;
    return confirm(Store.isGas() ? 'いま開いている帳簿の内容を、選んだファイルの内容で置き換えます(ドライブに保存されます)。よろしいですか?' : 'いま開いている帳簿を閉じて、選んだファイルを開きます。\n保存していない変更は失われます。よろしいですか?', { okLabel: '開く' });
  }
  async function loadText(text, name, handle) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { toast('JSON として読めませんでした', 'error'); return; }
    try {
      if (!(await confirmClose())) return;
      if (PtaCrypto.isEncrypted(obj)) {
        let ok = false;
        for (let i = 0; i < 5 && !ok; i++) {
          const pw = await prompt('この帳簿ファイルにはパスワードが設定されています。', { title: 'パスワード', type: 'password', okLabel: '開く' });
          if (pw === null) return;
          try { await Store.loadFromObject(obj, pw); ok = true; }
          catch (e) { toast(e.message, 'error'); if (!/パスワード/.test(e.message)) return; }
        }
        if (!ok) return;
      } else {
        const bad = Calc.validateLedger(obj);
        if (bad) { toast(bad, 'error', 4000); return; }
        await Store.loadFromObject(obj);
      }
      Store.S.fileHandle = handle || null;
      if (name) Store.S.fileName = name;
      toast('帳簿を開きました' + (name ? ': ' + name : ''), 'ok');
      App.show('home');
      checkFundMapping();
      return true;
    } catch (e) { console.error(e); toast(e.message, 'error'); }
    return false;
  }

  // 起動時(local): localStorage の下書き。読込か「空の帳簿で始める」を選ぶまで自動保存は始めない
  async function restoreDraft() {
    const p = Store.peekLocal();
    if (!p) { Store.activate(); return false; }
    if (p.encrypted) {
      for (let i = 0; i < 5; i++) {
        const pw = await prompt('前回の帳簿(パスワード付き)がこのブラウザに残っています。パスワードを入力してください。', {
          title: '帳簿を開く', type: 'password', okLabel: '開く', hint: '「やめる」を押すと、下書きには触れずに進みます(自動保存は止まったままです)。'
        });
        if (pw === null) break;
        try { await Store.loadFromObject(p.obj, pw, { fromDraft: true }); return true; }
        catch (e) { toast(e.message, 'error'); }
      }
      // 開けなかった: 下書きは守る。空の帳簿で始めるかを明示的に選ばせる
      const start = await confirm('パスワード付きの下書きは、そのまま残しておきます。\n\n「空の帳簿で始める」を選ぶと、残っている下書きを退避(バックアップ)したうえで新しい帳簿の自動保存を始めます。\n「このまま」を選ぶと、帳簿を開くか再読み込みするまで自動保存は行いません。', { title: '下書きを開けませんでした', okLabel: '空の帳簿で始める', cancelLabel: 'このまま' });
      if (start) { Store.activate({ backupExisting: true }); Store.commit(); }
      else showBanner('locked', '下書きを読み込んでいないため、自動保存は停止しています。ページを再読み込みするとパスワード入力に戻れます。', [{ label: '再読み込み', onClick: () => location.reload() }]);
      return false;
    }
    const when = p.updatedAt ? new Date(p.updatedAt).toLocaleString('ja-JP') : '';
    const ok = await confirm('前回の作業内容がこのブラウザに残っています。\n' + (p.orgName || '(団体名未設定)') + ' ' + (p.label || '') + (when ? '\n最終更新: ' + when : '') + '\n\n復元しますか?', { title: '下書きの復元', okLabel: '復元する', cancelLabel: '空の帳簿で始める' });
    if (ok) {
      try {
        await Store.loadFromObject(p.obj, null, { fromDraft: true });
        if (Store.omittedPhotos().length) toast('下書きには照合写真が含まれません。帳簿ファイルを保存する前に、前回のファイルから写真を戻せます', null, 5000);
        return true;
      }
      catch (e) { toast('下書きを読み込めませんでした: ' + e.message, 'error', 4000); }
    }
    // 空の帳簿で始める: 既存の下書きを退避してから上書き対象にする
    Store.activate({ backupExisting: true });
    Store.commit();
    return false;
  }

  // v1.2 以前の帳簿で特別会計がある: 口座の繰越先が未設定(全部一般会計)だと繰越金が合わないので案内
  function checkFundMapping() {
    if (!Calc.needsFundMapping(Store.data)) return;
    showBanner('fundmap', '特別会計があります。口座タブで各口座の「繰越先」(どの会計区分の前年度繰越金にするか)を設定してください。設定するまで繰越金の連動が「不一致」と表示されることがあります。', [{ label: '口座タブを開く', primary: true, onClick: () => { hideBanner('fundmap'); App.show('bank'); } }, { label: '閉じる', onClick: () => hideBanner('fundmap') }], 'warn');
  }
  // 常設バナー(消えない通知)
  function showBanner(id, msg, buttons, kind) {
    const root = document.getElementById('banner-root');
    const old = root.querySelector('[data-banner="' + id + '"]'); if (old) old.remove();
    const b = el('div.banner' + (kind ? '.' + kind : ''), { dataset: { banner: id } }, [el('span.banner-msg', msg), el('span.banner-actions', (buttons || []).map(x => el('button.btn.small' + (x.primary ? '.primary' : ''), { type: 'button', onClick: x.onClick }, x.label)))]);
    root.appendChild(b);
  }
  function hideBanner(id) { const b = document.querySelector('#banner-root [data-banner="' + id + '"]'); if (b) b.remove(); }

  function onExternalChange() {
    showBanner('external', '別のタブ(またはウィンドウ)でこの帳簿が保存されました。このタブの自動保存は止めています。どちらを使いますか?', [
      { label: '最新を読み込む(このタブの未保存分は消えます)', primary: true, onClick: async () => {
        try { await Store.adoptExternal(); }
        catch (e) {
          if (!e.needPassword) { toast(e.message, 'error'); return; }
          const pw = await prompt('別タブの帳簿のパスワード', { type: 'password' }); if (pw === null) return;
          try { await Store.adoptExternal(pw); } catch (e2) { toast(e2.message, 'error'); return; }
        }
        hideBanner('external'); toast('最新の内容を読み込みました', 'ok'); App.refresh();
      } },
      { label: 'このタブの内容で続ける(別タブの変更は上書き)', onClick: () => { Store.keepMine(); hideBanner('external'); } }
    ], 'warn');
  }

  function setupDrop() {
    const ov = document.getElementById('drop-overlay');
    let depth = 0;
    document.addEventListener('dragenter', e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) { depth++; ov.classList.add('show'); } });
    document.addEventListener('dragleave', () => { depth--; if (depth <= 0) { depth = 0; ov.classList.remove('show'); } });
    document.addEventListener('dragover', e => { if (ov.classList.contains('show')) e.preventDefault(); });
    document.addEventListener('drop', async e => {
      if (!ov.classList.contains('show')) return;
      e.preventDefault(); depth = 0; ov.classList.remove('show');
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      if (!/\.json$/i.test(f.name)) { toast('帳簿ファイル(.json)を放してください', 'error'); return; }
      await loadText(await f.text(), f.name, null);
    });
  }

  // ---------- クラウド版(Google Apps Script) ----------
  async function gasSaveButton() {
    if (Store.S.gas.conflict) { toast('競合中です。バナーの「最新を読み込む」を押してください', 'error'); return { method: 'conflict' }; }
    const ok = await Store.gasSaveNow();
    return { method: ok ? 'gas' : 'error' };
  }
  async function downloadCopy() {
    try { const text = await Store.serialize({ allowMissingPhotos: true }); Store.downloadText(text, Store.suggestedFileName(), 'application/json'); toast('控えをダウンロードしました(ドライブ上の帳簿はそのままです)', 'ok'); }
    catch (e) { toast(e.message, 'error'); }
  }
  async function makeSnapshot() {
    const label = await prompt('スナップショットの名前(任意。例: 10月末照合、決算確定)', { title: 'スナップショットを作る', hint: 'スプレッドシート内の非表示シート(_snap_…)に、今の帳簿をそのまま残します。設定タブの一覧から「この時点に戻す」ができます。' });
    if (label === null) return;
    try { const r = await Store.gasSnapshot(label.trim()); toast('スナップショットを作りました: ' + r.name, 'ok', 4000); }
    catch (e) { toast(e.message, 'error', 4000); }
  }
  function renderGasHeader() {
    document.getElementById('btn-open').classList.add('hidden');
    const save = document.getElementById('btn-save');
    save.textContent = '保存'; save.title = 'ふだんは変更の 2 秒後に自動保存されます(保存先: スプレッドシートの非表示シート _data)';
    const acts = save.parentNode;
    acts.insertBefore(el('button.btn#btn-download', { type: 'button', title: '帳簿の控え(JSON)を手元にダウンロードします。ドライブ上の帳簿はそのままです', onClick: downloadCopy }, '控えをダウンロード'), save);
    acts.insertBefore(el('button.btn#btn-snapshot', { type: 'button', title: '今の帳簿をスプレッドシート内に残します(設定から戻せます)', onClick: makeSnapshot }, 'スナップショット'), save);
    document.getElementById('savestate').title = '帳簿は Google スプレッドシート(ドライブ)に保存されます(この端末には残りません)';
    document.querySelector('.foot').textContent = '帳簿は Google スプレッドシート(ドライブ)の中に保存されます。見られる人はスプレッドシートの共有設定で決まります。';
  }
  function showAccessDenied(msg) {
    const main = UI.clear(document.getElementById('main'));
    document.getElementById('tabs').innerHTML = '';
    main.appendChild(el('div.panel', { style: { maxWidth: '640px', margin: '40px auto' } }, [
      el('h2', 'このPTAの帳簿へのアクセス権がありません'),
      el('p', { style: { marginTop: '10px' } }, msg || ''),
      el('div.note', { style: { marginTop: '10px' } }, ['このアプリは、PTA会計帳簿のスプレッドシートを共有されている人だけが使えます。会計担当者(前任者)に、あなたの Google アカウントをスプレッドシートの「共有」で編集者として追加してもらってください。']),
      el('p.muted', { style: { marginTop: '10px' } }, 'ログイン中: ' + (Store.S.gas.me || '(不明)') + '。別のアカウントで使う場合は、Google からログアウトしてから開き直してください。'),
      el('div.row', { style: { marginTop: '12px' } }, el('button.btn.primary', { type: 'button', onClick: () => location.reload() }, '再読み込み'))
    ]));
  }
  function onGasConflict(ev) {
    const c = ev.detail || {};
    const who = c.updatedBy || '別の担当者(メール不明)', when = c.updatedAt ? hhmm(c.updatedAt) : '';
    setSaveState('競合: 保存していません', 'error');
    showBanner('conflict', who + ' さんが ' + when + ' に保存しました。最新を読み込み直してください(いまの変更は「控えをダウンロード」で手元に残せます)。', [
      { label: '控えをダウンロード', onClick: downloadCopy },
      { label: '最新を読み込む(このタブの変更は消えます)', primary: true, onClick: async () => {
        try { await Store.gasReload(); hideBanner('conflict'); toast('最新の帳簿を読み込みました', 'ok'); setSaveState('保存済み ' + hhmm(), 'saved'); App.refresh(); }
        catch (e) { toast(e.message, 'error'); }
      } }
    ], 'error');
  }

  async function boot() {
    App.register(TabHome); App.register(TabMaster); App.register(TabBank); App.register(TabBudget); App.register(TabEntries);
    App.register(TabAdvance); App.register(TabReport); App.register(TabPrint); App.register(TabSettings);
    document.getElementById('btn-save').addEventListener('click', () => doSave(false));
    document.getElementById('btn-open').addEventListener('click', doOpen);
    document.addEventListener('pta:autosaved', () => { setSaveState('下書き ' + hhmm() + '(このブラウザ内のみ)', 'saved'); hideBanner('quota'); });
    document.addEventListener('pta:filesaved', () => renderUnsaved());
    document.addEventListener('pta:autosave-error', () => {
      setSaveState('下書きを保存できません', 'error');
      showBanner('quota', '自動保存できていません(ブラウザの保存容量の上限に達した可能性があります)。右上の「帳簿を保存」で帳簿ファイルを保存してください。', [{ label: '帳簿を保存', primary: true, onClick: () => doSave(false) }], 'error');
    });
    document.addEventListener('pta:external-change', onExternalChange);
    // gas
    document.addEventListener('pta:gas-saving', () => setSaveState('保存中…', 'saving'));
    document.addEventListener('pta:gas-saved', () => { setSaveState('保存済み ' + hhmm(), 'saved'); hideBanner('gaserr'); });
    document.addEventListener('pta:gas-error', (ev) => {
      const d = ev.detail || {};
      setSaveState('保存できていません', 'error');
      showBanner('gaserr', 'ドライブに保存できませんでした: ' + (d.error || '') + (d.retry <= 3 ? '(自動で再試行します)' : '。通信状態を確認して「保存」を押してください'), [
        { label: '控えをダウンロード', onClick: downloadCopy }, { label: 'いま保存', primary: true, onClick: () => Store.gasSaveNow() }
      ], 'error');
    });
    document.addEventListener('pta:gas-conflict', onGasConflict);
    document.addEventListener('pta:gas-note', (ev) => toast(String(ev.detail || ''), null, 6000));
    Store.onChange(() => { renderHeader(); App.renderTabs(); renderUnsaved(); });
    setupDrop();
    window.addEventListener('beforeunload', (e) => {
      const pending = Store.flush();
      // 保存が終わっていない(暗号化時の直前保存 / ドライブへの送信中)、または帳簿ファイルに未保存の変更があるなら確認ダイアログ
      const unsaved = !Store.isGas() && Store.S.ready && Store.S.fileDirty && Store.data.entries.length > 0;
      if (pending || unsaved || Store.S.quotaError || (Store.isGas() && Store.S.gas.conflict)) { e.preventDefault(); e.returnValue = ''; }
    });
    window.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); doSave(false); } });

    renderHeader(); App.renderTabs();
    if (Store.inDialog()) showBanner('dialog', 'スプレッドシートの中で開いています(PC 向け)。スマホや全画面で使うには、ウェブアプリ(「拡張機能」→「Apps Script」→「デプロイ」)を設定してください。手順はシート「はじめに」/ 配布元の GAS_SETUP。印刷は「帳票印刷」の「新しいタブで帳票を開く」から。', [{ label: '閉じる', onClick: () => hideBanner('dialog') }], 'info');
    let restored = false;
    if (Store.isGas()) {
      renderGasHeader();
      setSaveState('ドライブから読み込み中…', '');
      const r = await Store.gasInit();
      if (!r.ok) { setSaveState('', ''); showAccessDenied(r.error); return; }
      restored = r.exists;
      setSaveState(r.exists ? '保存済み(ドライブ)' : '新しい帳簿', 'saved');
      if (r.exists) checkFundMapping();
      if (!r.exists) toast('このPTAの帳簿はまだありません。設定で団体名を入れるか、サンプルデータで試せます(入力すると自動でドライブに保存されます)', null, 6000);
    } else {
      restored = await restoreDraft();
      if (restored) checkFundMapping();
    }
    renderHeader(); App.renderTabs();
    const hash = (location.hash || '').slice(1);
    App.show(App.tabs.some(t => t.id === hash) ? hash : 'home');
    if (!Store.isGas() && !restored && !Store.data.entries.length && !Store.data.accountsChart.length && Store.S.ready) {
      toast('はじめての方は「設定」の「サンプルデータを入れる」で動きを確かめられます', null, 4000);
    }
  }
  window.PtaApp = { doSave, doOpen, loadText, renderHeader, showBanner, hideBanner, restorePhotosFromFile, downloadCopy, makeSnapshot, showIncompleteModal, openIncomplete };
  document.addEventListener('DOMContentLoaded', boot);
})();
