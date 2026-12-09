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

  // ---------- 行の展開(UI.expandRow): 行の直下に展開行をアニメーション付きで出し入れする ----------
  // 展開部は tr > td > div.expand-body(height 0 → scrollHeight、opacity 0 → 1、220ms)。開き終わったら height:auto(内容変化に追随)。閉じるときは逆再生。
  // クリックした行の画面上の位置は動かさない: 前後で row の top を比べ、ずれた分だけ scrollingElement.scrollTop を補正(iframe 内でも有効)。
  // prefers-reduced-motion: reduce または opts.instant ならアニメーションなし。戻り値: true=開いた / false=閉じた
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function expandRow(row, build, opts) {
    opts = opts || {};
    const colspan = opts.colspan || row.children.length;
    const next = row.nextElementSibling;
    const existing = next && next.classList.contains('expand') ? next : null;
    const top0 = row.getBoundingClientRect().top;
    const fix = () => { const dy = row.getBoundingClientRect().top - top0; if (Math.abs(dy) > 0.5) { const se = document.scrollingElement || document.documentElement; se.scrollTop += dy; } };
    const anim = !opts.instant && !reducedMotion();
    const onEnd = (wrap, done) => {
      let fired = false;
      const h = (ev) => { if (ev && ev.target !== wrap) return; if (fired) return; fired = true; wrap.removeEventListener('transitionend', h); done(); };
      wrap.addEventListener('transitionend', h);
      setTimeout(() => h(null), 400);   // transitionend が来ない環境の保険
    };
    if (existing) {
      const wrap = existing.querySelector('.expand-body');
      if (!anim || !wrap) { existing.remove(); fix(); return false; }
      wrap.style.height = wrap.getBoundingClientRect().height + 'px'; wrap.style.overflow = 'hidden';
      wrap.getBoundingClientRect();   // reflow してから 0 へ
      wrap.style.height = '0px'; wrap.style.opacity = '0';
      onEnd(wrap, () => { existing.remove(); fix(); });
      return false;
    }
    const wrap = el('div.expand-body', el('div.expand-inner', build()));
    const tr = el('tr.detail.expand' + (opts.cls || ''), el('td', { colspan }, wrap));
    row.parentNode.insertBefore(tr, next);
    if (!anim) { wrap.style.height = 'auto'; fix(); return true; }
    wrap.style.height = '0px'; wrap.style.opacity = '0'; wrap.style.overflow = 'hidden';
    wrap.getBoundingClientRect();
    wrap.style.height = wrap.scrollHeight + 'px'; wrap.style.opacity = '1';
    onEnd(wrap, () => { wrap.style.height = 'auto'; wrap.style.overflow = ''; fix(); });
    fix();
    return true;
  }

  // ---------- ポップオーバー(列フィルタ用。anchor の下に出し、外側クリック / Esc で閉じる) ----------
  let popover = null;
  function closePopover() { if (popover) { popover.remove(); popover = null; document.removeEventListener('mousedown', onDocDown, true); document.removeEventListener('keydown', onDocKey, true); } }
  function onDocDown(ev) { if (popover && !popover.contains(ev.target)) closePopover(); }
  function onDocKey(ev) { if (ev.key === 'Escape') closePopover(); }
  function openPopover(anchor, body) {
    closePopover();
    popover = el('div.popover', { role: 'dialog' }, body);
    document.body.appendChild(popover);
    const r = anchor.getBoundingClientRect();
    const w = popover.offsetWidth || 260;
    const left = Math.max(8, Math.min(r.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - w - 8));
    popover.style.top = (r.bottom + window.scrollY + 4) + 'px';
    popover.style.left = left + 'px';
    document.addEventListener('mousedown', onDocDown, true);
    document.addEventListener('keydown', onDocKey, true);
    const first = popover.querySelector('input, button'); if (first) first.focus({ preventScroll: true });
    return popover;
  }

  // ---------- 表の並び替え・列フィルタ(UI.tableSortFilter) ----------
  // cols: [{ key, label, type: 'text'|'number'|'date'|'enum', get(row) → 値(enum は配列も可), sortKey?(row), compare?(a,b), sortable?=true, filterable?=true, num?: th.num, title? }]
  // opts: { defaultSort: {key, dir}, tiebreak(a,b), onChange(state) }
  // 状態(並び順・フィルタ)はメモリ内のみ(帳簿データには保存しない)。ヘッダークリック: 昇順→降順→解除。
  function tableSortFilter(cols, opts) {
    opts = opts || {};
    const st = { sort: opts.defaultSort ? Object.assign({}, opts.defaultSort) : null, filters: {} };
    const col = (k) => cols.find(c => c.key === k);
    const vals = (c, row) => { const v = c.get(row); return Array.isArray(v) ? v : [v]; };
    const S = (v) => v == null ? '' : String(v);
    const empty = (c, f) => f == null || (c.type === 'text' && !f) || (c.type === 'number' && f.min == null && f.max == null) || (c.type === 'date' && !f.from && !f.to);
    const matches = (c, f, row) => {
      if (empty(c, f)) return true;
      const vs = vals(c, row);
      if (c.type === 'enum') return vs.some(v => f.has(S(v)));
      if (c.type === 'text') { const q = S(f).toLowerCase(); return vs.some(v => S(v).toLowerCase().includes(q)); }
      if (c.type === 'number') return vs.some(v => (f.min == null || Number(v) >= f.min) && (f.max == null || Number(v) <= f.max));
      if (c.type === 'date') return vs.some(v => (!f.from || S(v) >= f.from) && (!f.to || S(v) <= f.to));
      return true;
    };
    const filterRows = (rows, exceptKey) => rows.filter(r => cols.every(c => c.key === exceptKey || matches(c, st.filters[c.key], r)));
    const cmpFor = (c) => (a, b) => {
      if (c.compare) return c.compare(a, b);
      const x = c.sortKey ? c.sortKey(a) : vals(c, a)[0], y = c.sortKey ? c.sortKey(b) : vals(c, b)[0];
      if (c.type === 'number' || typeof x === 'number' || typeof y === 'number') return (Number(x) || 0) - (Number(y) || 0);
      return S(x).localeCompare(S(y), 'ja');
    };
    const sortRows = (rows) => {
      if (!st.sort || !col(st.sort.key)) return opts.tiebreak ? rows.slice().sort(opts.tiebreak) : rows;
      const c = col(st.sort.key), dir = st.sort.dir === 'desc' ? -1 : 1, cmp = cmpFor(c);
      return rows.slice().sort((a, b) => cmp(a, b) * dir || (opts.tiebreak ? opts.tiebreak(a, b) : 0));
    };
    const changed = () => { closePopover(); if (opts.onChange) opts.onChange(st); };
    const isActive = (k) => !empty(col(k), st.filters[k]);
    const setFilter = (k, v) => { const c = col(k); if (!c) return; if (c.type === 'enum' && Array.isArray(v)) v = new Set(v.map(S)); if (v == null || empty(c, v)) delete st.filters[k]; else st.filters[k] = v; changed(); };
    // 解除(null)は既定の並び順に戻す
    const setSort = (k, dir) => { st.sort = k && dir ? { key: k, dir } : (opts.defaultSort ? Object.assign({}, opts.defaultSort) : null); changed(); };
    const clear = () => { st.filters = {}; changed(); };
    const cycleSort = (k) => { if (!st.sort || st.sort.key !== k) setSort(k, 'asc'); else if (st.sort.dir === 'asc') setSort(k, 'desc'); else setSort(null); };
    const summary = (c) => {
      const f = st.filters[c.key];
      if (c.type === 'enum') { const a = Array.from(f); return c.label + '=' + (a[0] || '') + (a.length > 1 ? ' ほか' + (a.length - 1) : ''); }
      if (c.type === 'text') return c.label + '「' + f + '」';
      if (c.type === 'number') return c.label + ' ' + (f.min != null ? fmt(f.min) : '') + '〜' + (f.max != null ? fmt(f.max) : '');
      if (c.type === 'date') return (c.rangeLabel || c.label) + ' ' + (f.from || '') + '〜' + (f.to || '');
      return c.label;
    };
    // フィルタのポップオーバー本体
    function filterBody(c, rows) {
      const f = st.filters[c.key];
      const foot = (onApply) => el('div.row', { style: { justifyContent: 'flex-end', marginTop: '8px', gap: '6px' } }, [
        isActive(c.key) ? el('button.btn.small.ghost', { type: 'button', onClick: () => setFilter(c.key, null) }, '解除') : null,
        el('button.btn.small', { type: 'button', onClick: closePopover }, '閉じる'),
        el('button.btn.small.primary', { type: 'button', onClick: onApply }, '適用')
      ]);
      const onEnter = (fn) => (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); fn(); } };
      if (c.type === 'enum') {
        const counts = new Map();
        for (const r of filterRows(rows, c.key)) for (const v of new Set(vals(c, r).map(S))) counts.set(v, (counts.get(v) || 0) + 1);
        const keys = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, 'ja'));
        for (const v of (f || [])) if (!counts.has(v)) { counts.set(v, 0); keys.push(v); }
        const boxes = keys.map(v => el('input', { type: 'checkbox', value: v, checked: !f || f.has(v) }));
        const list = el('div.sf-list', keys.map((v, i) => el('label.check', [boxes[i], el('span', v || '(空)'), el('span.muted', '(' + counts.get(v) + ')')])));
        const apply = () => { const sel = boxes.filter(b => b.checked).map(b => b.value); if (sel.length === keys.length) setFilter(c.key, null); else setFilter(c.key, new Set(sel)); };
        return el('div', [
          el('div.row', { style: { justifyContent: 'space-between', marginBottom: '6px' } }, [el('b', c.label), el('span', [el('button.btn.small.ghost', { type: 'button', onClick: () => boxes.forEach(b => b.checked = true) }, '全選択'), ' ', el('button.btn.small.ghost', { type: 'button', onClick: () => boxes.forEach(b => b.checked = false) }, '解除')])]),
          keys.length ? list : el('div.muted', '値がありません'), foot(apply)
        ]);
      }
      if (c.type === 'text') {
        const inp = el('input', { type: 'search', value: f || '', placeholder: c.label + ' を含む', style: { width: '100%' } });
        const apply = () => setFilter(c.key, inp.value.trim());
        inp.addEventListener('keydown', onEnter(apply));
        return el('div', [el('b', c.label), el('div', { style: { marginTop: '6px' } }, inp), foot(apply)]);
      }
      if (c.type === 'number') {
        const mn = amountInput(f && f.min != null ? f.min : '', { placeholder: '以上', style: { width: '110px' } }), mx = amountInput(f && f.max != null ? f.max : '', { placeholder: '以下', style: { width: '110px' } });
        const num = (i) => { const r = Calc.parseAmount(i.value); return r.empty || isNaN(r.value) ? null : r.value; };
        const apply = () => setFilter(c.key, { min: num(mn), max: num(mx) });
        [mn, mx].forEach(i => i.addEventListener('keydown', onEnter(apply)));
        return el('div', [el('b', c.label), el('div.row', { style: { marginTop: '6px', gap: '6px', alignItems: 'center' } }, [mn, '以上', mx, '以下']), foot(apply)]);
      }
      if (c.type === 'date') {
        const fr = el('input', { type: 'date', value: f && f.from || '' }), to = el('input', { type: 'date', value: f && f.to || '' });
        const apply = () => setFilter(c.key, { from: fr.value, to: to.value });
        [fr, to].forEach(i => i.addEventListener('keydown', onEnter(apply)));
        return el('div', [el('b', c.rangeLabel || c.label), el('div.row', { style: { marginTop: '6px', gap: '6px', alignItems: 'center' } }, [fr, '〜', to]), foot(apply)]);
      }
      return el('div', c.label);
    }
    // ヘッダー行。rows は全件(フィルタの件数表示に使う)
    function headerRow(rows) {
      return el('tr.sf-head', cols.map(c => {
        const sortable = c.sortable !== false && c.type, filterable = c.filterable !== false && c.type;
        const active = filterable && isActive(c.key);
        const sorted = st.sort && st.sort.key === c.key ? st.sort.dir : null;
        const th = el('th' + (c.num ? '.num' : '') + (active ? '.sf-active' : '') + (sorted ? '.sf-sorted' : ''), { dataset: { key: c.key }, title: c.title || (sortable ? 'クリックで並び替え(昇順→降順→解除)' : '') });
        th.appendChild(el('span.sf-label' + (sortable ? '.sortable' : ''), { onClick: sortable ? () => cycleSort(c.key) : null }, [c.label, sorted ? el('span.sf-dir', sorted === 'asc' ? ' ▲' : ' ▼') : null]));
        if (filterable) th.appendChild(el('button.sf-filter' + (active ? '.on' : ''), { type: 'button', title: c.label + ' で絞り込む', 'aria-label': c.label + ' で絞り込む', onClick: (ev) => { ev.stopPropagation(); if (popover && popover.dataset.key === c.key) { closePopover(); return; } openPopover(th, filterBody(c, rows || [])).dataset.key = c.key; } }, '▼'));
        return th;
      }));
    }
    // 適用中フィルタの要約チップ(個別 × と「すべて解除」)。無ければ null
    function chips() {
      const act = cols.filter(c => isActive(c.key));
      if (!act.length) return null;
      return el('div.sf-chips', [
        el('span.muted', 'フィルタ:'),
        act.map(c => el('span.chip', [summary(c), el('button.chip-x', { type: 'button', title: '解除', 'aria-label': c.label + ' のフィルタを解除', onClick: () => setFilter(c.key, null) }, '×')])),
        el('button.btn.small.ghost', { type: 'button', onClick: clear }, 'すべて解除')
      ]);
    }
    return { state: st, apply: (rows) => sortRows(filterRows(rows)), filterRows, headerRow, chips, setFilter, setSort, clear, isActive, hasFilter: () => cols.some(c => isActive(c.key)) };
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
      closePopover();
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

  return { el, append, clear, esc, fmt, yen, select, amountInput, readAmount, field, badge, toast, modal, confirm, prompt, alert, showImage, shrinkImage, enableRowDrag, moveItem, tableSortFilter, openPopover, closePopover, expandRow, App };
})();
