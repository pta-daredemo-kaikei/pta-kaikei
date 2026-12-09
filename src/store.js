/* store.js — 状態・自動保存・帳簿ファイルの保存/読込・暗号化の窓口。
   バックエンドは 2 つ: local(単一 HTML。localStorage 下書き + JSON ファイル) / gas(クラウド版。Google Apps Script 経由でスプレッドシート自身の非表示シート _data / _snap_* に保存) */
var Store = (function () {
  'use strict';
  const LS_KEY = 'pta-kaikei:v1';
  const BACKUP_PREFIX = LS_KEY + ':backup-';
  const PREV_PREFIX = LS_KEY + ':prev-';
  const S = {
    backend: (typeof google !== 'undefined' && google.script && google.script.run) ? 'gas' : 'local',
    data: Calc.defaultData(),
    key: null, salt: null, iter: null,   // パスワード設定時の導出鍵(local のみ)
    fileHandle: null,                    // File System Access API のハンドル(local のみ)
    fileName: 'pta-kaikei.json',
    listeners: [],
    _timer: null,
    lastSavedAt: null,
    // 下書きの読込、または利用者の「空の帳簿で始める」選択が済むまで false。
    // false の間は localStorage へ一切書かない(既存の下書きを空帳簿で上書きしないため)
    ready: false,
    quotaError: false,                   // 容量超過で自動保存できていない
    externalChange: false,               // 別タブがこの帳簿を保存した(確認待ち)
    saving: false,
    fileDirty: false,                    // 最後の「帳簿を保存」以降に変更があるか(local のみ)
    // gas 用
    gas: { version: null, me: null, dataSheetUrl: null, ssUrl: null, ssName: null, snapshots: [], conflict: null, dirty: false, saving: false, retry: 0, lastError: null }
  };
  const isGas = () => S.backend === 'gas';
  // スプレッドシートのメニュー「アプリを開く(このシート内)」のダイアログ内か(Code.gs の showAppDialog_ がフラグを差し込む)
  const inDialog = () => window.PTA_DIALOG === true;

  function onChange(fn) { S.listeners.push(fn); }
  function emit() { for (const fn of S.listeners) { try { fn(S.data); } catch (e) { console.error(e); } } }

  // データ変更後に呼ぶ。自動保存を予約し、画面に通知
  function commit(opts) {
    S.data.meta.updatedAt = new Date().toISOString();
    if (isGas()) S.gas.dirty = true; else S.fileDirty = true;
    scheduleAutosave();
    if (!opts || !opts.silent) emit();
  }
  function scheduleAutosave() {
    clearTimeout(S._timer);
    S._timer = setTimeout(autosave, isGas() ? 2000 : 400);
  }
  // 自動保存用の本文(local): 写真は含めない(容量超過を防ぐ。写真は帳簿ファイルにだけ残る)
  function draftObject() {
    const d = JSON.parse(JSON.stringify(S.data));
    for (const r of d.reconciliations || []) if (r.photo) { r.photo = null; r.photoOmitted = true; }
    return d;
  }
  async function autosave() {
    clearTimeout(S._timer); S._timer = null;
    if (!S.ready) return false;
    if (isGas()) return gasSave();
    if (S.externalChange) return false;  // 別タブの保存を上書きしない(利用者の選択待ち)
    try {
      const payload = S.key ? JSON.stringify(await PtaCrypto.encryptWithKey(S.key, S.salt, draftObject(), S.iter)) : JSON.stringify(draftObject());
      S.saving = true;
      localStorage.setItem(LS_KEY, payload);
      S.lastSavedAt = new Date();
      S.quotaError = false;
      document.dispatchEvent(new CustomEvent('pta:autosaved'));
      return true;
    } catch (e) {
      console.error('autosave failed', e);
      S.quotaError = true;
      document.dispatchEvent(new CustomEvent('pta:autosave-error', { detail: e }));
      return false;
    } finally { setTimeout(() => { S.saving = false; }, 50); }
  }
  // 閉じる直前など、待てないときに同期で書く(local・非暗号化時のみ可能)。保留中の保存があれば true を返す
  function flush() {
    const pending = !!S._timer;
    clearTimeout(S._timer); S._timer = null;
    if (isGas()) { if (pending || S.gas.dirty) gasSave(); return pending || S.gas.dirty || S.gas.saving; }
    if (!S.ready || S.externalChange) return false;
    if (S.key) { if (pending) autosave(); return pending; }
    try { localStorage.setItem(LS_KEY, JSON.stringify(draftObject())); S.quotaError = false; } catch (e) { console.error(e); S.quotaError = true; }
    return false;
  }
  function hasPendingSave() { return !!S._timer || (isGas() && (S.gas.dirty || S.gas.saving)); }
  // 下書きから復元したため写真が入っていない照合記録
  function omittedPhotos() { return (S.data.reconciliations || []).filter(r => r.photoOmitted && !r.photo); }
  // 帳簿ファイル用の本文(写真を含む)。写真が欠けた記録があれば既定では保存させない(元ファイルの写真を上書きで失わないため)
  async function serialize(opts) {
    if (omittedPhotos().length && !(opts && opts.allowMissingPhotos)) {
      throw Object.assign(new Error('下書きから復元したため、照合写真が ' + omittedPhotos().length + ' 件入っていません'), { code: 'MISSING_PHOTOS' });
    }
    if (S.key) return JSON.stringify(await PtaCrypto.encryptWithKey(S.key, S.salt, S.data, S.iter));
    return JSON.stringify(S.data, null, 1);
  }
  // 以前保存した帳簿ファイル(復号済みオブジェクト)から、欠けている写真だけを戻す
  function restorePhotosFrom(obj) {
    let n = 0;
    const src = (obj && obj.reconciliations) || [];
    for (const r of omittedPhotos()) {
      const o = src.find(x => x.id === r.id);
      if (o && Calc.isSafePhoto(o.photo)) { r.photo = o.photo; delete r.photoOmitted; n++; }
    }
    if (n) commit();
    return n;
  }

  // ---- 下書き(localStorage。local のみ) ----
  function peekLocal() {
    if (isGas()) return null;
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    try {
      const obj = JSON.parse(raw);
      if (PtaCrypto.isEncrypted(obj)) return { encrypted: true, obj };
      return { encrypted: false, obj, updatedAt: obj.meta && obj.meta.updatedAt, orgName: obj.org && obj.org.name, label: obj.org && obj.org.fiscalYearLabel };
    } catch (e) { return null; }
  }
  function clearLocal() { if (!isGas()) localStorage.removeItem(LS_KEY); }
  // 既存の下書きを退避。平文の退避は最新 3 件まで自動で間引く。
  // 暗号化された退避(パスワードが分からず開けなかった下書き)は自動削除の対象外(利用者が設定画面で消すまで残す)
  function backupLocal(prefix) {
    if (isGas()) return null;
    prefix = prefix || BACKUP_PREFIX;
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const key = prefix + new Date().toISOString().replace(/[:.]/g, '-');
    try {
      localStorage.setItem(key, raw);
      const isEnc = (k) => { try { return JSON.parse(localStorage.getItem(k)).encrypted === true; } catch (e) { return false; } };
      const plain = Object.keys(localStorage).filter(k => k.startsWith(prefix) && !isEnc(k)).sort();
      while (plain.length > 3) localStorage.removeItem(plain.shift());
      return key;
    } catch (e) { console.warn('backup failed', e); return null; }
  }
  function listBackups() { if (isGas()) return []; return Object.keys(localStorage).filter(k => k.startsWith(BACKUP_PREFIX) || k.startsWith(PREV_PREFIX)).sort().reverse(); }
  // 下書きの読込/破棄の判断が済んだ: 以後は自動保存してよい
  function activate(opts) {
    if (S.ready) return;
    if (opts && opts.backupExisting) backupLocal();
    S.ready = true;
  }

  // ---- 読込 ----
  async function loadFromText(text, password) {
    return loadFromObject(JSON.parse(text), password);
  }
  // opts.fromDraft: 下書き自身の復元(退避は作らない)。それ以外(ファイルを開く等)は既存の下書きを退避してから置き換える
  async function loadFromObject(obj, password, opts) {
    let data, key = null, salt = null, iter = null;
    if (PtaCrypto.isEncrypted(obj)) {
      if (!password) throw Object.assign(new Error('パスワードが必要です'), { needPassword: true });
      const r = await PtaCrypto.decrypt(obj, password);
      data = r.obj; key = r.key; salt = r.salt; iter = r.iter;
    } else data = obj;
    const bad = Calc.validateLedger(data);
    if (bad) throw new Error(bad);
    S.data = Calc.normalize(data);
    if (isGas()) { S.key = null; S.salt = null; S.iter = null; }   // ドライブ方式ではパスワード暗号化を使わない(Google 認証に委ねる)
    else { S.key = key; S.salt = salt; S.iter = iter; }
    activate({ backupExisting: !(opts && opts.fromDraft) });
    commit();
    S.fileDirty = !!(opts && opts.fromDraft);   // ファイルから開いた直後は未保存の変更なし。下書き復元は本保存が無いので未保存扱い
    return S.data;
  }
  function replaceData(data) {
    S.data = Calc.normalize(data);
    activate({ backupExisting: true });
    commit();
  }
  function reset() {
    S.data = Calc.defaultData();
    S.key = null; S.salt = null; S.iter = null; S.fileHandle = null;
    activate({ backupExisting: true });
    clearLocal();
    commit();
  }

  // ---- パスワード設定/変更/解除(local のみ) ----
  async function setPassword(pw) {
    if (isGas()) throw new Error('クラウド版では帳簿パスワードは使いません(アクセス制御は Google アカウントと共有設定に委ねます)');
    if (!pw) { S.key = null; S.salt = null; S.iter = null; await autosave(); return; }
    const salt = PtaCrypto.randomBytes(16);
    S.key = await PtaCrypto.deriveKey(pw, salt, PtaCrypto.ITER);
    S.salt = salt; S.iter = PtaCrypto.ITER;
    await autosave();
  }
  function hasPassword() { return !!S.key; }

  // ---- 帳簿ファイル ----
  function suggestedFileName() {
    const org = (S.data.org.name || 'PTA会計').replace(/[\\/:*?"<>|]/g, '_');
    const y = (S.data.org.fiscalYearLabel || '').replace(/[\\/:*?"<>|]/g, '_');
    return org + '_' + y + '_帳簿.json';
  }
  async function saveToFile(opts) {
    opts = opts || {};
    const payload = await serialize({ allowMissingPhotos: !!opts.allowMissingPhotos });
    if (window.showSaveFilePicker && !isGas()) {
      try {
        if (!S.fileHandle || opts.saveAs) {
          S.fileHandle = await window.showSaveFilePicker({
            suggestedName: suggestedFileName(),
            types: [{ description: 'PTA会計 帳簿ファイル', accept: { 'application/json': ['.json'] } }]
          });
        }
        const w = await S.fileHandle.createWritable();
        await w.write(payload); await w.close();
        S.fileName = S.fileHandle.name;
        S.fileDirty = false; document.dispatchEvent(new CustomEvent('pta:filesaved'));
        return { method: 'fs', name: S.fileHandle.name };
      } catch (e) {
        if (e && e.name === 'AbortError') return { method: 'cancel' };
        console.warn('showSaveFilePicker failed, fallback to download', e);
      }
    }
    downloadText(payload, suggestedFileName(), 'application/json');
    S.fileDirty = false; document.dispatchEvent(new CustomEvent('pta:filesaved'));
    return { method: 'download', name: suggestedFileName() };
  }
  function downloadText(text, name, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
  }
  async function openFilePicker() {
    if (window.showOpenFilePicker && !isGas()) {
      try {
        const [h] = await window.showOpenFilePicker({ types: [{ description: 'PTA会計 帳簿ファイル', accept: { 'application/json': ['.json'] } }] });
        const f = await h.getFile();
        return { text: await f.text(), handle: h, name: f.name };
      } catch (e) {
        if (e && e.name === 'AbortError') return null;
      }
    }
    return new Promise(resolve => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = async () => {
        const f = inp.files[0]; if (!f) return resolve(null);
        resolve({ text: await f.text(), handle: null, name: f.name });
      };
      inp.click();
    });
  }

  // ---- 年度繰越の前に前年度の帳簿を退避 ----
  async function archivePrevYear() {
    if (isGas()) { const r = await gasSnapshot('年度繰越前_' + (S.data.org.fiscalYearLabel || ''), true); return !!(r && r.ok); }
    const label = (S.data.org.fiscalYearLabel || 'prev').replace(/[^\w぀-鿿年度]/g, '');
    try { localStorage.setItem(PREV_PREFIX + label, await serialize({ allowMissingPhotos: true })); return true; }
    catch (e) { console.warn('archive failed', e); return false; }
  }

  // ---- 別タブの保存を検知(local) ----
  window.addEventListener('storage', (ev) => {
    if (isGas()) return;
    if (ev.key !== LS_KEY || !S.ready || S.saving) return;
    if (ev.newValue === null) return;
    S.externalChange = true;
    document.dispatchEvent(new CustomEvent('pta:external-change'));
  });
  // 別タブの最新を読み込む / このタブの内容で続ける
  async function adoptExternal(password) {
    const p = peekLocal(); if (!p) { S.externalChange = false; return null; }
    let obj = p.obj;
    if (p.encrypted) {
      if (S.key) { try { obj = await PtaCrypto.decryptWithKey(S.key, p.obj); } catch (e) { obj = null; } }
      if (!obj && password) obj = (await PtaCrypto.decrypt(p.obj, password)).obj;
      if (!obj) throw Object.assign(new Error('パスワードが必要です'), { needPassword: true });
    }
    S.data = Calc.normalize(obj);
    S.externalChange = false;
    commit();
    return S.data;
  }
  function keepMine() { S.externalChange = false; scheduleAutosave(); }

  // =====================================================================
  // クラウド版(Google Apps Script ウェブアプリ)バックエンド
  //  - 端末には帳簿を残さない(localStorage 不使用)。保存先はスプレッドシート自身の非表示シート `_data`(JSON をチャンク格納)
  //  - meta.version で楽観ロック。競合したら保存を止めてバナーで知らせる
  // =====================================================================
  function gasCall(name) {
    const args = Array.prototype.slice.call(arguments, 1);
    return new Promise((resolve, reject) => {
      try {
        const runner = google.script.run.withSuccessHandler(resolve).withFailureHandler(err => reject(err instanceof Error ? err : new Error(String(err && err.message || err))));
        runner[name].apply(runner, args);
      } catch (e) { reject(e); }
    });
  }
  // 起動: ログイン者とドライブの帳簿を読む。戻り値 {ok, noAccess, error}
  async function gasInit() {
    const g = S.gas;
    try {
      const who = await gasCall('whoAmI');
      if (!who || !who.ok) return { ok: false, noAccess: !!(who && who.noAccess), error: (who && who.error) || 'アクセス情報を取得できませんでした' };
      g.me = who.email || ''; g.ssUrl = who.ssUrl || null; g.ssName = who.ssName || null;
      const r = await gasCall('loadLedger');
      if (!r || !r.ok) return { ok: false, noAccess: !!(r && r.noAccess), error: (r && r.error) || '帳簿を読み込めませんでした' };
      g.dataSheetUrl = r.dataSheetUrl || null; g.snapshots = Array.isArray(r.snapshots) ? r.snapshots : [];
      if (r.exists && r.json) {
        const obj = JSON.parse(r.json);
        const bad = Calc.validateLedger(obj);
        if (bad) return { ok: false, error: bad };
        S.data = Calc.normalize(obj);
        g.version = Number(r.version) || Number((obj.meta || {}).version) || 0;
      } else {
        S.data = Calc.defaultData();
        g.version = 0;
      }
      S.data.meta.version = g.version;
      S.key = null; S.salt = null; S.iter = null;
      S.ready = true; g.dirty = false; g.conflict = null;
      emit();
      return { ok: true, exists: !!r.exists };
    } catch (e) {
      console.error(e);
      return { ok: false, error: friendlyGasError(e) };
    }
  }
  function friendlyGasError(e) {
    const m = String(e && e.message || e || '');
    if (/ScriptError|Authorization|権限|permission|access/i.test(m)) return 'このPTAの帳簿へのアクセス権がありません(スプレッドシートが共有されているか確認してください)';
    if (/network|offline|Failed to fetch|NetworkError/i.test(m)) return '通信できませんでした(オフライン?)';
    return m || '不明なエラー';
  }
  // 保存(2 秒デバウンス後、または「保存」ボタン)。実行中に変更が入れば終わり次第もう一度保存する
  async function gasSave() {
    const g = S.gas;
    if (!S.ready || g.conflict) return false;
    if (g.saving) { g.dirty = true; return false; }
    g.saving = true; g.dirty = false;
    document.dispatchEvent(new CustomEvent('pta:gas-saving'));
    try {
      const payload = JSON.stringify(S.data);
      if (payload.length > 40000000) throw Object.assign(new Error('帳簿データが大きすぎます(約 ' + Math.round(payload.length / 1048576) + 'MB)。古い照合写真を削除してください'), { noRetry: true });
      const r = await gasCall('saveLedger', payload, g.version);
      if (r && r.ok) {
        g.version = Number(r.version); S.data.meta.version = g.version;
        if (r.updatedBy) S.data.meta.updatedBy = r.updatedBy;
        if (r.updatedAt) S.data.meta.updatedAt = r.updatedAt;
        g.retry = 0; g.lastError = null; S.lastSavedAt = new Date();
        if (r.mirrorNote && r.mirrorNote !== g.lastMirrorNote) { g.lastMirrorNote = r.mirrorNote; document.dispatchEvent(new CustomEvent('pta:gas-note', { detail: r.mirrorNote })); }
        document.dispatchEvent(new CustomEvent('pta:gas-saved', { detail: r }));
      } else if (r && r.conflict) {
        g.conflict = r.current || {};
        document.dispatchEvent(new CustomEvent('pta:gas-conflict', { detail: g.conflict }));
      } else {
        throw new Error((r && r.error) || '保存に失敗しました');
      }
    } catch (e) {
      g.dirty = true; g.lastError = friendlyGasError(e); g.retry++;
      document.dispatchEvent(new CustomEvent('pta:gas-error', { detail: { error: g.lastError, retry: g.retry } }));
      if (g.retry <= 3 && !e.noRetry) { clearTimeout(S._timer); S._timer = setTimeout(autosave, 3000 * g.retry); }  // 再試行(3秒・6秒・9秒)
    } finally {
      g.saving = false;
      if (g.dirty && !g.conflict && g.retry === 0) scheduleAutosave();
    }
    return !g.dirty;
  }
  function gasSaveNow() { S.gas.retry = 0; clearTimeout(S._timer); S._timer = null; return gasSave(); }
  // 競合後: ドライブの最新を読み直す(このタブの未保存分は捨てる)
  async function gasReload() {
    S.gas.conflict = null; S.gas.dirty = false; S.gas.retry = 0;
    S.ready = false;
    const r = await gasInit();
    if (!r.ok) throw new Error(r.error);
    return r;
  }
  // スナップショット(スプレッドシート内の非表示シート `_snap_…` に残す)。未保存の変更があれば先に保存する。
  // auto=true は照合・繰越などの自動分(上限超過時に古いものから消える)。手動は消えない
  async function gasSnapshot(label, auto) {
    if (S.gas.dirty || S._timer) { await gasSaveNow(); }
    if (S.gas.conflict) throw new Error('競合中のためスナップショットを作れません。先に最新を読み込み直してください');
    const r = await gasCall('createSnapshot', label || '', !!auto);
    if (!r || !r.ok) throw new Error((r && r.error) || 'スナップショットを作れませんでした');
    if (Array.isArray(r.snapshots)) S.gas.snapshots = r.snapshots;
    document.dispatchEvent(new CustomEvent('pta:gas-snapshot', { detail: r }));
    return r;
  }
  async function gasListSnapshots() {
    const r = await gasCall('listSnapshots');
    if (r && r.ok) S.gas.snapshots = r.snapshots || [];
    return S.gas.snapshots;
  }
  // 指定のスナップショットに戻す(サーバーが現在を自動退避してから置き換える)。戻り値は新しい帳簿
  async function gasRestore(name) {
    if (S.gas.dirty || S._timer) { await gasSaveNow(); }
    const r = await gasCall('restoreSnapshot', name);
    if (!r || !r.ok) throw new Error((r && r.error) || '戻せませんでした');
    const obj = JSON.parse(r.json);
    S.data = Calc.normalize(obj);
    S.gas.version = Number(r.version); S.data.meta.version = S.gas.version;
    S.gas.dirty = false; S.gas.conflict = null; S.gas.retry = 0;
    if (Array.isArray(r.snapshots)) S.gas.snapshots = r.snapshots;
    emit();
    return S.data;
  }

  return {
    S, LS_KEY, isGas, inDialog, get data() { return S.data; }, onChange, commit, autosave, flush, hasPendingSave, serialize, draftObject, omittedPhotos, restorePhotosFrom,
    peekLocal, clearLocal, backupLocal, listBackups, activate,
    loadFromText, loadFromObject, replaceData, reset, setPassword, hasPassword,
    saveToFile, downloadText, openFilePicker, suggestedFileName, archivePrevYear, adoptExternal, keepMine,
    gasInit, gasSave, gasSaveNow, gasReload, gasSnapshot, gasListSnapshots, gasRestore, gasCall
  };
})();
