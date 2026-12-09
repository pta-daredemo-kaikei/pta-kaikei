/* ui.js — 共通部品(要素生成・トースト・モーダル・タブ枠) */
var UI = (function () {
  'use strict';

  // 要素生成: el('div.cls#id', {attr, onclick}, [children])
  function el(spec, attrs, children) {
    if (Array.isArray(attrs) || typeof attrs === 'string' || attrs instanceof Node) { children = attrs; attrs = null; }
    const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(spec) || [];
    const node = document.createElement(m[1] || 'div');
    (m[2] || '').split(/(?=[.#])/).filter(Boolean).forEach(t => { if (t[0] === '.') node.classList.add(t.slice(1)); else node.id = t.slice(1); });
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (k === 'value') { node.value = v; if (node.tagName === 'INPUT' && typeof v === 'string') node.setAttribute('value', v); }
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'readOnly' || k === 'draggable') node[k] = !!v;
      else node.setAttribute(k, v === true ? '' : v);
    }
    append(node, children);
    return node;
  }
  function append(node, children) {
    if (children === null || children === undefined) return node;
    if (Array.isArray(children)) { children.forEach(c => append(node, c)); return node; }
    if (children instanceof Node) node.appendChild(children);
    else node.appendChild(document.createTextNode(String(children)));
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  const fmt = (n) => Calc.fmt(n, Store.data.settings.negStyle);
  function yen(n, opts) {
    const span = el('span.num', fmt(n));
    if (Calc.toInt(n) < 0) span.classList.add('neg');
    if (opts && opts.unit) span.appendChild(el('small', ' 円'));
    return span;
  }

  function select(options, value, attrs) {
    const s = el('select', attrs);
    for (const o of options) {
      const opt = el('option', { value: o.value }, o.label);
      if (o.disabled) opt.disabled = true;
      if (String(o.value) === String(value)) opt.selected = true;
      s.appendChild(opt);
    }
    return s;
  }
  // 金額入力: 全角・カンマ・円・△ を受け付け、解釈できない入力は赤枠にして getAmount() が NaN を返す
  function amountInput(value, attrs) {
    const inp = el('input.amount', Object.assign({ type: 'text', inputmode: 'numeric', value: value === 0 || value ? Calc.fmt(value, '-') : '' }, attrs || {}));
    const mark = (r) => {
      inp.classList.toggle('invalid', !r.empty && isNaN(r.value));
      inp.title = !r.empty && isNaN(r.value) ? '金額として読めません(数字で入力してください)' : (inp.dataset.title || '');
    };
    inp.addEventListener('focus', () => { inp.value = inp.value.replace(/,/g, ''); inp.select(); });
    inp.addEventListener('input', () => mark(Calc.parseAmount(inp.value)));
    inp.addEventListener('blur', () => {
      const r = Calc.parseAmount(inp.value);
      mark(r);
      if (r.empty) { inp.value = ''; return; }
      if (isNaN(r.value)) return;                 // 入力はそのまま残し、赤枠で知らせる
      if (r.truncated) toast('小数点以下は切り捨てました(金額は整数円)', null, 2500);
      inp.value = Calc.fmt(r.value, '-');
    });
    inp.getAmount = () => Calc.parseAmount(inp.value).value;   // 空欄・不正は NaN
    inp.isEmpty = () => Calc.parseAmount(inp.value).empty;
    return inp;
  }
  // 金額入力の値を取り出し、不正ならトーストして null を返す(空欄は 0)
  function readAmount(inp, label) {
    const r = Calc.parseAmount(inp.value);
    if (r.empty) return 0;
    if (isNaN(r.value)) { toast((label || '金額') + 'が数字として読めません: 「' + inp.value + '」', 'error', 3000); inp.focus(); return null; }
    return r.value;
  }
  function field(label, control, opts) {
    const l = el('label.field', [el('span', label), control]);
    if (opts && opts.wide) l.classList.add('wide');
    if (opts && opts.hint) l.appendChild(el('small.muted', opts.hint));
    return l;
  }
  function badge(text, kind) { return el('span.badge' + (kind ? '.' + kind : ''), text); }

  // トースト
  function toast(msg, kind, ms) {
    const root = document.getElementById('toast-root');
    const t = el('div.toast' + (kind ? '.' + kind : ''), msg);
    root.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 250); }, ms || 2200);
  }

  // モーダル: modal({title, body, buttons:[{label, primary, onClick(close)}], wide})
  function modal(opts) {
    const root = document.getElementById('modal-root');
    const back = el('div.modal-back');
    const box = el('div.modal' + (opts.wide ? '.wide' : ''));
    const close = () => { back.classList.remove('show'); setTimeout(() => back.remove(), 180); document.removeEventListener('keydown', onKey); if (opts.onClose) opts.onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    box.appendChild(el('div.modal-head', [el('h3', opts.title || ''), el('button.btn.small.ghost', { type: 'button', onClick: close, 'aria-label': '閉じる' }, '✕')]));
    const body = el('div.modal-body');
    append(body, typeof opts.body === 'function' ? opts.body(close) : opts.body);
    box.appendChild(body);
    if (opts.buttons && opts.buttons.length) {
      const foot = el('div.modal-foot');
      for (const b of opts.buttons) {
        foot.appendChild(el('button.btn' + (b.primary ? '.primary' : '') + (b.danger ? '.danger' : ''), {
          type: 'button', onClick: async () => { if (b.onClick) { const r = await b.onClick(close); if (r === false) return; } if (!b.keepOpen) close(); }
        }, b.label));
      }
      box.appendChild(foot);
    }
    back.appendChild(box);
    back.addEventListener('mousedown', (e) => { if (e.target === back && !opts.sticky) close(); });
    root.appendChild(back);
    requestAnimationFrame(() => back.classList.add('show'));
    document.addEventListener('keydown', onKey);
    const first = body.querySelector('input, select, textarea, button');
    if (first) setTimeout(() => first.focus(), 50);
    return { close, body, box };
  }
  function confirm(msg, opts) {
    opts = opts || {};
    return new Promise(resolve => {
      modal({
        title: opts.title || '確認', body: el('p', { style: { whiteSpace: 'pre-wrap' } }, msg), sticky: true,
        buttons: [
          { label: opts.cancelLabel || 'やめる', onClick: () => resolve(false) },
          { label: opts.okLabel || 'OK', primary: !opts.danger, danger: !!opts.danger, onClick: () => resolve(true) }
        ],
        onClose: () => resolve(false)
      });
    });
  }
  function prompt(msg, opts) {
    opts = opts || {};
    return new Promise(resolve => {
      const inp = el('input', { type: opts.type || 'text', value: opts.value || '', placeholder: opts.placeholder || '', style: { width: '100%' } });
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      const m = modal({
        title: opts.title || '入力', sticky: true,
        body: el('div', [el('p', msg), inp, opts.hint ? el('p.muted', { style: { marginTop: '8px', fontSize: '12.5px' } }, opts.hint) : null]),
        buttons: [
          { label: 'やめる', onClick: () => finish(null) },
          { label: opts.okLabel || 'OK', primary: true, onClick: () => finish(inp.value) }
        ],
        onClose: () => finish(null)
      });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { finish(inp.value); m.close(); } });
    });
  }
  function alert(msg, title) {
    return new Promise(resolve => modal({ title: title || 'お知らせ', body: el('p', { style: { whiteSpace: 'pre-wrap' } }, msg), buttons: [{ label: '閉じる', primary: true, onClick: () => resolve() }], onClose: resolve }));
  }
  function showImage(dataUrl, title) {
    modal({ title: title || '写真', wide: true, body: el('img', { src: dataUrl, style: { maxWidth: '100%', maxHeight: '75vh', display: 'block', margin: '0 auto' } }) });
  }

  // 写真を長辺1200px JPEG 0.8 に縮小して dataURL にする
  function shrinkImage(file, maxSide, quality) {
    maxSide = maxSide || 1200; quality = quality || 0.8;
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const sc = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.round(img.naturalWidth * sc), h = Math.round(img.naturalHeight * sc);
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('画像を読み込めませんでした')); };
      img.src = url;
    });
  }

  // 表の行ドラッグ並べ替え(tbody 内の tr を draggable に)。onReorder(fromIdx, toIdx)
  function enableRowDrag(tbody, onReorder, rowSelector) {
    rowSelector = rowSelector || 'tr[data-idx]';
    let dragging = null;
    tbody.querySelectorAll(rowSelector).forEach(tr => {
      tr.draggable = true;
      tr.addEventListener('dragstart', e => {
        if (e.target.closest('input, select, button, textarea')) { e.preventDefault(); return; }
        dragging = tr; tr.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', 'row:' + tr.dataset.idx);
      });
      tr.addEventListener('dragend', () => { dragging = null; tbody.querySelectorAll('tr').forEach(r => r.classList.remove('dragging', 'drop-before', 'drop-after')); });
      tr.addEventListener('dragover', e => {
        if (!dragging || dragging === tr) return;
        e.preventDefault(); e.dataTransfer.dropEffect = 'move';
        const r = tr.getBoundingClientRect();
        const before = (e.clientY - r.top) < r.height / 2;
        tbody.querySelectorAll('tr').forEach(x => x.classList.remove('drop-before', 'drop-after'));
        tr.classList.add(before ? 'drop-before' : 'drop-after');
      });
      tr.addEventListener('drop', e => {
        if (!dragging || dragging === tr) return;
        e.preventDefault(); e.stopPropagation();
        const r = tr.getBoundingClientRect();
        const before = (e.clientY - r.top) < r.height / 2;
        const from = Number(dragging.dataset.idx);
        let to = Number(tr.dataset.idx) + (before ? 0 : 1);
        if (from < to) to--;
        onReorder(from, to);
      });
    });
  }
  function moveItem(arr, from, to) {
    const [x] = arr.splice(from, 1);
    arr.splice(to, 0, x);
    return arr;
  }

  // タブ枠
  const App = {
    tabs: [], current: null,
    register(tab) { this.tabs.push(tab); },
    show(id, param, opts) {
      const t = this.tabs.find(x => x.id === id); if (!t) return;
      this.current = id; this.param = param;
      document.querySelectorAll('#tabs .tab').forEach(b => b.classList.toggle('active', b.dataset.id === id));
      // 再描画(refresh)ではスクロール位置を保つ。iframe(クラウド版の HtmlService)内でも document.scrollingElement が効く
      const se = document.scrollingElement || document.documentElement;
      const keep = !!(opts && opts.keepScroll);
      const y = se.scrollTop;
      const main = clear(document.getElementById('main'));
      try { t.render(main, param); } catch (e) { console.error(e); main.appendChild(el('div.note.error', '画面の表示でエラーが起きました: ' + e.message)); }
      if (keep) se.scrollTop = y; else window.scrollTo({ top: 0 });
      if (location.hash !== '#' + id) { try { history.replaceState(null, '', '#' + id); } catch (e) { location.hash = id; } }
    },
    refresh() { if (this.current) this.show(this.current, this.param, { keepScroll: true }); },
    renderTabs() {
      const nav = clear(document.getElementById('tabs'));
      const warns = Calc.warnings(Store.data);
      for (const t of this.tabs) {
        const b = el('button.tab', { type: 'button', role: 'tab', dataset: { id: t.id }, onClick: () => this.show(t.id) }, t.title);
        if (t.id === this.current) b.classList.add('active');
        const n = warns.filter(w => w.tab === t.id && w.level !== 'info').length;
        if (n) b.appendChild(el('span.badge.' + (warns.some(w => w.tab === t.id && w.level === 'error') ? 'error' : 'warn'), String(n)));
        nav.appendChild(b);
      }
    }
  };

  return { el, append, clear, esc, fmt, yen, select, amountInput, readAmount, field, badge, toast, modal, confirm, prompt, alert, showImage, shrinkImage, enableRowDrag, moveItem, App };
})();
