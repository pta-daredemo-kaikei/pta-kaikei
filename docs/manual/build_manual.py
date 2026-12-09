#!/usr/bin/env python3
"""docs/manual/build_manual.py — 操作説明書(単一 HTML)を生成する(v2)。
入力: img/src/*.png(shots.mjs が 2 倍解像度で撮影)、img/rects.json(主要要素の CSS px 座標)
出力: index.html(外部通信なし。画像は同ディレクトリ img/ を参照)、img/fig-*.png(操作部位の切り抜き)
使い方: python3 docs/manual/build_manual.py
方針: 1 図 1 目的・切り抜き幅はおおむね 700 CSS px 以下・番号バッジは HTML 要素(28px 固定)・画面文言は src/*.js と一致させる
"""
import json, html, re
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
IMG = HERE / 'img'
SRC = IMG / 'src'
RECTS = json.loads((IMG / 'rects.json').read_text())
for old in IMG.glob('fig-*.png'): old.unlink()

# ---------- 図版 ----------
def R(src, key):
    r = RECTS[src]['rects'].get(key)
    if not r: raise KeyError(f'{src}.{key}')
    return (r['x'], r['y'], r['w'], r['h'])

def fig(src, name, box, marks, caption, width=None, rsrc=None):
    """rsrc: 座標を別の撮影(同じレイアウト)から取るとき"""
    """box=(x0,y0,x1,y1) CSS px。marks=[dict(rect=(x,y,w,h)|'key', n=番号, kind='box'|'arrow', to=(x,y))]"""
    scale = RECTS[src].get('scale', 2)
    im = Image.open(SRC / f'{src}.png')
    x0, y0, x1, y1 = box
    x1 = min(x1, im.width // scale); y1 = min(y1, im.height // scale)
    im.crop((x0 * scale, y0 * scale, x1 * scale, y1 * scale)).save(IMG / f'{name}.png', optimize=True)
    w, h = x1 - x0, y1 - y0
    svg, badges = [], []
    for m in marks:
        r = m['rect']
        if isinstance(r, str): r = R(rsrc or src, r)
        x, y, rw, rh = r
        kind = m.get('kind', 'box')
        if kind == 'arrow':
            tx, ty = m['to']
            svg.append(f'<line x1="{x-x0+rw/2:.0f}" y1="{y-y0+rh/2:.0f}" x2="{tx-x0}" y2="{ty-y0}" class="mk arrow" marker-end="url(#ah-{name})"/>')
            bx, by = x - x0 + rw / 2, y - y0 + rh / 2
        else:
            pad = m.get('pad', 5)
            svg.append(f'<rect x="{x-x0-pad}" y="{y-y0-pad}" width="{rw+2*pad}" height="{rh+2*pad}" rx="{min(10, rh/2+pad)}" class="mk"/>')
            bx, by = x - x0 - pad, y - y0 - pad
        if m.get('n') is not None:
            bx = min(max(bx, 14), w - 14); by = min(max(by, 14), h - 14)
            badges.append(f'<span class="bd" style="left:{bx/w*100:.2f}%;top:{by/h*100:.2f}%">{m["n"]}</span>')
    mw = width or min(w, 760)
    return (f'<figure class="shot" style="--w:{w}px;max-width:{mw}px"><div class="shotbox"><div class="shotin">'
            f'<img src="img/{name}.png" width="{w}" height="{h}" alt="{html.escape(caption)}" loading="lazy">'
            f'<svg viewBox="0 0 {w} {h}" aria-hidden="true"><defs><marker id="ah-{name}" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#D92D20"/></marker></defs>{"".join(svg)}</svg>'
            f'{"".join(badges)}</div></div><figcaption>{caption}</figcaption></figure>')

def modal_fig(src, name, marks, caption, pad=0):
    x, y, w, h = R(src, 'modal')
    return fig(src, name, (x - pad, y - pad, x + w + pad, y + h + pad), marks, caption)

def illust(src, alt):
    return f'<div class="illust"><img src="img/{src}.png" alt="{html.escape(alt)}" loading="lazy"></div>'

ui = lambda s: f'<b class="ui">{html.escape(s)}</b>'   # 押すもの・選ぶもの(画面文言と完全一致)
q = lambda s: f'「{html.escape(s)}」'                  # 画面に出ている文字

def todo(lines): return '<div class="todo"><div class="todo-h">やること</div><ol>' + ''.join(f'<li>{l}</li>' for l in lines) + '</ol></div>'
def check(lines): return '<div class="check"><div class="check-h">できあがりの確認</div><ul>' + ''.join(f'<li>{l}</li>' for l in lines) + '</ul></div>'
def words(items): return '<div class="words"><div class="words-h">この章の言葉</div><dl>' + ''.join(f'<dt>{k}</dt><dd>{v}</dd>' for k, v in items) + '</dl></div>'
def steps(items): return '<ol class="steps">' + ''.join(f'<li>{i}</li>' for i in items) + '</ol>'
def note(text, kind='tip'): return f'<div class="note {kind}">{text}</div>'
def table(head, rows, cls='tbl'):
    th = ''.join(f'<th>{h}</th>' for h in head)
    body = ''.join('<tr>' + ''.join(f'<td data-h="{html.escape(head[i])}">{c}</td>' for i, c in enumerate(r)) + '</tr>' for r in rows)
    return f'<table class="{cls}"><thead><tr>{th}</tr></thead><tbody>{body}</tbody></table>'

# ---------- 図版の定義 ----------
F = {}
# 共通
F['header-clean'] = fig('pc-empty', 'fig-header-clean', (1090, 0, 1360, 55), [dict(rect='open', n=1), dict(rect='save', n=2)], '右上のボタン(保存済みのとき)。① 帳簿を開く ② 帳簿を保存')
F['header-dirty'] = fig('pc-home', 'fig-header-dirty', (880, 0, 1360, 55), [dict(rect='savestate', n=1, pad=3), dict(rect='save', n=2)], '変更があるとき。① 下書き HH:MM(このブラウザ内のみ) ② 琥珀色の「● 帳簿を保存」= まだファイルに保存していない')
F['data'] = fig('pc-settings', 'fig-data', (60, 1035, 790, 1130), [dict(rect='save', n=1), dict(rect='saveAs', n=2), dict(rect='openBtn', n=3), dict(rect='csv', n=4), dict(rect='sample', n=5)], '「設定」→ データ。① 帳簿を保存 ② 名前を付けて保存 ③ 帳簿を開く ④ CSV書き出し(記録) ⑤ サンプルデータを入れる')
F['restore'] = modal_fig('pc-restore-dialog', 'fig-restore', [dict(rect='ok', n=1), dict(rect='cancel', n=2)], '起動時の「下書きの復元」。① 復元する(ふだんはこちら) ② 空の帳簿で始める(下書きは退避されるが画面は空になる)')
F['tabs'] = fig('pc-empty', 'fig-tabs', (0, 50, 760, 105), [dict(rect=(0, 55, 740, 44), n=1, pad=2)], '① 上に並ぶ 9 つのタブ(右端の「帳票印刷」「設定」まで)')
F['sample'] = fig('pc-settings-empty', 'fig-sample', (60, 1035, 790, 1130), [dict(rect='sample', n=5)], '「設定」→ データ。⑤ サンプルデータを入れる(番号は 0 章の図と同じ)')
F['guide'] = fig('pc-empty', 'fig-guide', (60, 220, 760, 505), [dict(rect=(79, 232, 200, 24), n=1), dict(rect=(79, 280, 640, 215), n=2, pad=3)], '空の帳簿のホーム。① はじめてガイド(0 / 5) ② 5 つの手順。右端の「開く」でそのタブへ。全部終わると消える')
F['cards'] = fig('pc-home', 'fig-cards', (60, 220, 680, 345), [dict(rect='card1', n=1), dict(rect=(361, 227, 301, 110), n=2)], 'ホームのカード。① 口座残高合計(現金を含む) ② 現金残高(右に「未精算の立替」「予算執行率(支出)」が続く)')
F['warn'] = fig('pc-home', 'fig-warn', (60, 355, 672, 500), [dict(rect='warnHead', n=1), dict(rect='warnReconBtn', n=2)], 'ホームの ① 警告一覧。行の右端のボタン(② 照合する / 開く / 一覧を見る)で直す画面へ')
F['mobile'] = fig('m-home', 'fig-mobile', (0, 0, 390, 480), [dict(rect='open', n=1), dict(rect='save', n=2), dict(rect='tabs', n=3, pad=2)], 'スマホ幅で開いたとき。① 帳簿を開く ② 帳簿を保存 ③ タブは横にスクロール', width=300)
# ② 設定
F['org'] = fig('pc-settings', 'fig-org', (60, 118, 800, 290), [dict(rect='orgName', n=1), dict(rect='yearLabel', n=2)], '「設定」→ 団体・年度。① 団体名 ② 年度の表示(開始日から自動。自分で書き換えてもよい)')
F['period'] = fig('pc-settings', 'fig-period', (800, 200, 1300, 290), [dict(rect='start', n=3), dict(rect='end', n=4)], '③ 会計期間 開始日 ④ 会計期間 終了日')
F['signers'] = fig('pc-settings', 'fig-signers', (60, 300, 900, 530), [dict(rect='roleAcc', n=1), dict(rect='accNames', n=2), dict(rect='audNames', n=3)], '署名欄・役職名。① 役職名 ② 会計の名前(複数可。「＋」「−」で増減) ③ 会計監査の名前。右に会長')
F['master-load'] = fig('pc-master', 'fig-master-load', (980, 250, 1300, 300), [dict(rect='sideIn', n=1), dict(rect='load', n=2)], '科目マスター 右上。① 収入 / 支出 の切替 ② 標準科目を読み込む')
F['master-adj'] = fig('pc-master', 'fig-master-adj', (700, 370, 1300, 950), [dict(rect='thActive', n=3), dict(rect='thAdj', n=4), dict(rect='reserveAdj', n=5), dict(rect='firstDelete', n=6)], '科目の表(右側)。③ 有効(使わない科目はここを外す) ④ 差額を自動調整 ⓘ ⑤ 予備費だけにチェック ⑥ 削除(使用中なら 3 択が出る)')
F['bank-add'] = fig('pc-bank', 'fig-bank-add', (980, 125, 1300, 170), [dict(rect='addAcct', n=1)], '口座タブ 右上。① ＋ 口座を追加')
F['bank-add-modal'] = modal_fig('pc-bank-add-modal', 'fig-bank-add-modal', [dict(rect='name', n=2), dict(rect='kind', n=3), dict(rect='opening', n=4), dict(rect='fund', n=5), dict(rect='ok', n=6)], '「口座を追加」。② 口座名 ③ 種別(普通/定期/現金) ④ 期首残高(4/1 時点の通帳の残高) ⑤ 期首残高の繰越先(特別会計があるときだけ) ⑥ 追加')
F['bank-table'] = fig('pc-bank-carry', 'fig-bank-table', (60, 200, 880, 450), [dict(rect='thOpen', n=1), dict(rect='opening1', n=2), dict(rect='thFund', n=3), dict(rect=(79, 410, 800, 36), n=4, pad=2)], '口座の一覧。① 期首残高 の列(あとから直せる) ② 現金(手許金)にも手元の現金を ③ 繰越先(特別会計があるときだけ) ④ 合計 の行', rsrc='pc-bank')
F['bank-carry'] = fig('pc-bank-carry', 'fig-bank-carry', (60, 450, 900, 548), [dict(rect='badge', n=1)], '一覧の下(会計区分ごとに 1 行)。① 「連動」= 前年度繰越金の伝票を自動で作成済み(期首残高と連動)。「未作成」「不一致」なら右の 伝票を作る/合わせる、「二重」なら 伝票を開く で片方を削除')
F['carry-voucher'] = fig('pc-entries-carry', 'fig-carry-voucher', (60, 125, 900, 270), [dict(rect='segIncome', n=1), dict(rect='payNone', n=2)], '自動で作られた前年度繰越金の伝票(日々の記録で「編集」を押したところ)。① 収入 ② 口座を動かさない(前年度繰越金)') + fig('pc-entries-carry', 'fig-carry-badge', (560, 305, 1300, 390), [dict(rect='badge', n=3)], 'その下の説明文に ③ 期首残高と連動 のバッジ(口座タブの期首残高を変えると金額が追随する)')
# ③ 予算
F['budget-top'] = fig('pc-budget', 'fig-budget-top', (60, 125, 720, 210), [dict(rect=(127, 137, 182, 26), n=1), dict(rect='totals', n=2, pad=3), dict(rect='okBadge', n=3)], '予算の上部。① 一般会計 / 特別会計の切替 ② 収入合計・支出合計・差額 ③ 予備費で自動調整中')
F['budget-prev'] = fig('pc-budget', 'fig-budget-prev', (880, 125, 1300, 172), [dict(rect='readPrev', n=4), dict(rect='copyPrev', n=5)], '④ 前年度の帳簿ファイルを読む(参考列) → ⑤ 前年度の予算をコピー')
F['budget-main'] = fig('pc-budget', 'fig-budget-main', (60, 240, 800, 430), [dict(rect='chartOut', n=1), dict(rect='chartFirst', n=2), dict(rect='chartFirst', kind='arrow', to=(560, 400)), dict(rect='row2amt', n=3)], '左の科目を右の予算表へ。① 収入 / 支出 ② 科目カードをつまんで右へ運ぶ(ドラッグ) ③ 予算額')
F['budget-add'] = fig('pc-budget', 'fig-budget-add', (1000, 245, 1300, 300), [dict(rect='addSel', n=4)], 'ドラッグが苦手なら ④ ＋ 科目を追加… のプルダウン') + fig('pc-budget', 'fig-budget-detailbtn', (1000, 375, 1300, 412), [dict(rect='row2detail', n=5)], '行の右端 ⑤ ＋内訳')
F['budget-detail'] = fig('pc-budget-detail', 'fig-budget-detail', (355, 395, 1000, 600), [dict(rect='qty', n=1), dict(rect='unit', n=2), dict(rect='detailAmt', n=3), dict(rect='addQty', n=4), dict(rect='addDetail', n=5)], '内訳を開いたところ。① 数量 ② 単価 ③ 金額(自動) ④ ＋ 数量×単価の行 ⑤ ＋ 内訳行(金額だけの行)')
F['budget-drop'] = fig('pc-budget', 'fig-budget-drop', (480, 1010, 1180, 1085), [dict(rect=(500, 1019, 660, 54), n=1, pad=3)], '表の下の ① 点線の枠(ここに科目をドロップして予算行を追加)に落としてもよい')
# ④ 伝票
F['v-head'] = fig('pc-entries', 'fig-v-head', (60, 175, 890, 310), [dict(rect='date', n=1), dict(rect='segType', n=2), dict(rect='segPay', n=3), dict(rect='acct', n=4), dict(rect='receipt', n=6)], '伝票を登録(左側)。① 日付 ② 種別(お金の向き) ③ どこから払った? ④ 支払った口座 ⑥ 領収書 あり')
F['v-desc'] = fig('pc-entries', 'fig-v-desc', (880, 175, 1300, 245), [dict(rect='desc', n=5)], '(右側)⑤ 摘要(相手先・用件)')
F['v-lines'] = fig('pc-entries', 'fig-v-lines', (60, 340, 830, 482), [dict(rect='lineFund', n=7), dict(rect='lineAcc', n=8), dict(rect='lineAmt', n=9), dict(rect='addLine', n=10), dict(rect=(79, 410, 740, 29), n=11, pad=2)], '明細行。⑦ 会計区分 ⑧ 科目を選ぶ ⑨ 金額 ⑩ ＋ 行を追加(科目が複数のとき) ⑪ 合計(自動)')
F['v-submit'] = fig('pc-entries', 'fig-v-submit', (1000, 440, 1300, 530), [dict(rect='submit', n=12)], '右下の ⑫ 登録する')
F['v-transfer-l'] = fig('pc-entries-transfer', 'fig-v-transfer-l', (180, 175, 720, 245), [dict(rect='segTransfer', n=1), dict(rect='amount', n=2)], '振替のとき。① 振替 ② 金額(円)')
F['v-transfer-r'] = fig('pc-entries-transfer', 'fig-v-transfer-r', (790, 175, 1300, 245), [dict(rect='from', n=3), dict(rect='to', n=4)], '③ 出金する口座 ④ 入金する口座(支払手段の欄は出ない)')
F['v-income'] = fig('pc-entries-income', 'fig-v-income', (270, 175, 890, 245), [dict(rect='segIncome', n=1), dict(rect='payBank', n=2), dict(rect='acct', n=3)], '収入のとき。① 収入 ② どこに入った? は「通帳・現金に入金」だけ ③ 入金した口座')
F['v-list-l'] = fig('pc-entries', 'fig-v-list-l', (380, 555, 920, 605), [dict(rect='month', n=1), dict(rect='typeFilter', n=2), dict(rect='accFilter', n=3)], '伝票一覧の絞り込み。① すべての月 ② すべての種別 ③ すべての科目')
F['v-list-r'] = fig('pc-entries', 'fig-v-list-r', (900, 555, 1300, 705), [dict(rect='search', n=4), dict(rect='csv', n=5), dict(rect='edit1', n=6)], '④ 検索 ⑤ CSV書き出し(行単位) ⑥ 編集(行の右端)')
F['v-edit-head'] = fig('pc-entries-edit', 'fig-v-edit-head', (60, 125, 500, 165), [dict(rect='head', n=1)], '編集のとき、見出しが ① 伝票の編集 V-xxxx に変わる')
F['v-edit-btn'] = fig('pc-entries-edit', 'fig-v-edit-cancel', (1000, 125, 1300, 172), [dict(rect='cancel', n=2)], '右上に ② 編集をやめる') + fig('pc-entries-edit', 'fig-v-edit-save', (1000, 505, 1300, 570), [dict(rect=(1163, 524, 50, 34), n=3), dict(rect='save', n=4)], '右下に ③ 削除 ④ 保存(新規のときの「登録する」の代わり)')
# ⑤ 立替
F['adv-in'] = fig('pc-entries-advance', 'fig-adv-in', (480, 175, 1300, 245), [dict(rect='payAdv', n=1), dict(rect='person', n=2), dict(rect='status', n=3)], '立替の登録。① 会員の立替 ② 立替者(名簿から選ぶか入力) ③ 精算状況 は「未精算」のまま')
F['adv-people'] = fig('pc-advance', 'fig-adv-people', (60, 125, 700, 300), [dict(rect='head', n=1), dict(rect=(79, 210, 600, 42), n=2, pad=2)], '立替タブ 上段。① 未精算の立替(人別) ② 人の行(▶ で明細)')
F['adv-make'] = fig('pc-advance', 'fig-adv-make', (950, 125, 1300, 300), [dict(rect='recordLink', n=3), dict(rect='make1', n=4)], '③ 立替を記録する(日々の記録)へ ④ 精算書を作る')
F['adv-make-modal'] = modal_fig('pc-advance-make-modal', 'fig-adv-make-modal', [dict(rect=(218, 416, 924, 110), n=1, pad=3), dict(rect='ok', n=2)], '「立替精算書を作る」。① 含める明細にチェック(ふつうは全部) ② 精算書を作成')
F['adv-settle'] = fig('pc-advance', 'fig-adv-settle', (660, 400, 1300, 560), [dict(rect='pendingApproval', n=1), dict(rect='status', n=2), dict(rect='printBtn', n=3), dict(rect='record', n=4), dict(rect='reason', n=5), dict(rect='del', n=6)], '立替精算書の行。① 承認欄(琥珀色=未承認。チェックで承認日が入る) ② 状態 ③ 印刷 ④ 精算を記録(灰色のとき ⑤ に理由) ⑥ 削除(精算前の精算書を取り消す)')
F['adv-record-modal'] = modal_fig('pc-advance-record-modal', 'fig-adv-record-modal', [dict(rect='date', n=1), dict(rect='bank', n=2), dict(rect='ok', n=3)], '「精算を記録」。① 精算日 ② 支払った口座(現金(手許金)でもよい) ③ 精算を記録する')
F['adv-undo'] = fig('pc-advance', 'fig-adv-undo', (880, 560, 1300, 700), [dict(rect='undo', n=1)], '精算済の行。① 精算を取り消す(自動で作られた出金伝票も消える)')
# ⑥ 照合
F['recon-btn'] = fig('pc-bank', 'fig-recon-btn', (580, 200, 1300, 310), [dict(rect='last1', n=1, pad=2), dict(rect='recon1', n=2)], '口座の一覧。① 最終照合(35 日を超えると琥珀色の「N 日経過」) ② 照合')
F['recon-panel'] = fig('pc-bank-reconcile', 'fig-recon-panel', (920, 585, 1300, 1060), [dict(rect='date', n=1), dict(rect='amount', n=2), dict(rect=(1117, R('pc-bank-reconcile', 'panel')[1] + 160, 120, 48), n=3), dict(rect='photo', n=4), dict(rect='memo', n=5), dict(rect='saveRec', n=6)], '残高照合 のパネル。① 照合日 ② 通帳・アプリ上の残高 ③ 差額(自動) ④ 写真(ボタン名はブラウザにより異なる) ⑤ メモ ⑥ 照合結果を保存')
F['recon-close'] = fig('pc-bank-reconcile', 'fig-recon-close', (700, 590, 1300, 625), [dict(rect='closeBtn', n=7)], '明細の右上。パネルを開く前は 銀行残高と照合する、開いた後は ⑦ 照合パネルを閉じる')
# ⑦ 決算
F['rep-cards'] = fig('pc-report', 'fig-rep-cards', (660, 125, 1300, 290), [dict(rect='printBtn', n=1), dict(rect='carry', n=2)], '予算実績対比(決算) 上部。① 決算報告書を印刷 ② 次年度繰越金(収入合計 − 支出合計)')
F['rep-integrity'] = fig('pc-report', 'fig-rep-integrity', (60, 334, 740, 551), [dict(rect='integrityHead', n=3), dict(rect=(79, 465, 640, 32), n=4, pad=2)], '③ 整合チェック(全会計) ④ 差額(口座残高 − 繰越金 − 未精算立替)が 0 なら合っている')
F['rep-ok'] = fig('pc-report', 'fig-rep-ok', (1000, 334, 1300, 380), [dict(rect='ok', n=5)], '整合チェックの右上 ⑤ 一致(赤なら「不一致」)')
F['print-l'] = fig('pc-print', 'fig-print-l', (60, 200, 720, 300), [dict(rect='docSel', n=1), dict(rect='paper', n=2), dict(rect='orient', n=3)], '帳票印刷。① 帳票 ② 用紙 A4/B4 ③ 向き 縦/横')
F['print-r'] = fig('pc-print', 'fig-print-r', (1000, 125, 1300, 300), [dict(rect='printBtn', n=4), dict(rect='sign', n=5)], '④ 印刷 / PDF保存 ⑤ 署名欄(総会・監査用はチェック)')
F['print-modal'] = modal_fig('pc-print-modal', 'fig-print-modal', [dict(rect='chk', n=1), dict(rect='ok', n=2)], '初回だけ出る「印刷 / PDF 保存のしかた」。① 次回から表示しない ② 印刷画面を開く')
F['newyear'] = fig('pc-settings', 'fig-newyear', (60, 885, 760, 1020), [dict(rect='newYear', n=1)], '「設定」→ 年度繰越。① 新年度の帳簿を作る')
# ⑧ 困ったとき
F['inc-badge'] = fig('pc-incomplete', 'fig-inc-badge', (700, 0, 1360, 55), [dict(rect='badge', n=1)], '画面上部の赤いバッジ ① 直す必要がある伝票 n 件(押すと一覧)')
F['inc-warn'] = fig('pc-incomplete', 'fig-inc-warn', (60, 520, 672, 600), [dict(rect='warnBtn', n=2)], 'ホームの警告一覧にも出る。② 一覧を見る')
F['inc-modal'] = modal_fig('pc-incomplete-modal', 'fig-inc-modal', [dict(rect='row', n=3, pad=2)], '一覧。③ 行をクリックすると修正画面が開く')
F['inc-fix'] = fig('pc-incomplete-fix', 'fig-inc-fix', (60, 125, 760, 205), [dict(rect=(79, 137, 660, 63), n=4, pad=2)], '修正画面の上に ④ 赤い注意(直す項目の理由)')
F['inc-select'] = fig('pc-incomplete-fix', 'fig-inc-select', (340, 440, 860, 480), [dict(rect='invalid', n=5)], '⑤ 赤枠の「科目を選ぶ」で科目を選び直す')
F['inc-save'] = fig('pc-incomplete-fix', 'fig-inc-save', (1000, 540, 1300, 595), [dict(rect='save', n=6)], '⑥ 保存')
F['delete-modal'] = modal_fig('pc-delete-modal', 'fig-delete-modal', [dict(rect='disable', n=1), dict(rect='del', n=2), dict(rect='cancel', n=3)], '使っている科目を消そうとしたとき。① 無効にする(推奨) ② 削除する ③ やめる')
F['danger'] = fig('pc-settings', 'fig-danger', (60, 1210, 760, 1335), [dict(rect='dangerHead', n=1), dict(rect='clear', n=2)], '「設定」→ ① 危険な操作 ② 全消去…')
F['reset-modal'] = modal_fig('pc-reset-modal', 'fig-reset-modal', [dict(rect='input', n=3), dict(rect='ok', n=4)], '③ 「消去」と入力 ④ 全消去する。直後のバナーの「元に戻す」で 1 回だけ戻せる')
F['password'] = fig('pc-settings', 'fig-password', (60, 690, 760, 850), [dict(rect=(79, 761, 660, 39), n=1, pad=2), dict(rect='pwBtn', n=2)], '帳簿パスワード。① 忘れると二度と開けない注意 ② パスワードを設定')

PREP = 'クラウド版(Google スプレッドシートで動作)は<b>準備中</b>です。公開時は正規の配布元(<a href="https://pta-daredemo-kaikei.github.io/pta-kaikei/">https://pta-daredemo-kaikei.github.io/pta-kaikei/</a>)でお知らせします。それ以外の場所で配られているテンプレートは使わないでください。'
# ---------- 本文 ----------
CH = []
def ch(id, num, title, short, hero, body): CH.append(dict(id=id, num=num, title=title, short=short, hero=hero, body=body))

ch('ch0', '0', 'まず知っておくこと: 帳簿はどこに保存されるか', '保存のしくみ', '',
    '<p>このソフトには「保存」が 2 種類あります。ここを押さえておくと「消えた」「保存したつもり」がなくなります。</p>'
    + '<div class="two"><div class="box"><h4>下書き(自動)</h4><p>入力するたびに<b>ブラウザの中</b>に自動で残ります。右上に ' + q('下書き HH:MM(このブラウザ内のみ)') + ' と出ます。</p><ul><li>同じパソコン・同じブラウザでだけ見られる</li><li>通帳の写真は含まれない</li><li>ブラウザの履歴・サイトデータを消すと消える</li></ul></div>'
    + '<div class="box ok"><h4>本保存(帳簿ファイル .json)</h4><p>右上の ' + ui('帳簿を保存') + ' を押すと、<b>パソコンのフォルダ</b>に帳簿ファイルができます。これが本当の保存です。</p><ul><li>写真も入る</li><li>USB メモリや共有ドライブに複製できる</li><li>別のパソコンでも ' + ui('帳簿を開く') + ' で続きができる</li></ul></div></div>'
    + F['header-clean'] + F['header-dirty']
    + '<h3>単一 HTML 版の保存ボタン</h3>'
    + table(['ボタン', 'どこにあるか', 'なにが起きるか'], [
        [ui('帳簿を保存'), '右上 / 設定 → データ', '帳簿ファイル(.json)を作る。<b>初回は保存場所を聞かれる</b>ので、デスクトップなど分かる場所に。2 回目からは Chrome・Edge なら<b>同じファイルに上書き</b>。Firefox・Safari は毎回ダウンロードになる'],
        [ui('名前を付けて保存'), '設定 → データ(Chrome・Edge のみ)', '別の名前で保存する。月 1 回の控え(例: <code>○○小学校PTA_2026年度_1031.json</code>)や、年度の確定版を残すときに使う'],
        [ui('帳簿を開く'), '右上 / 設定 → データ', '保存した .json を選んで読み込む。画面にファイルをドラッグ&ドロップでもよい'],
        [ui('CSV書き出し(記録)'), '設定 → データ', '伝票を表計算ソフト用のファイルにする(保存の代わりにはならない)'],
    ])
    + F['data']
    + '<h3>クラウド版(Google スプレッドシートで動作)との違い</h3>'
    + note(PREP, 'warn')
    + table(['', '単一 HTML 版', 'クラウド版'], [
        ['自動保存', 'ブラウザ内の下書き(写真なし)', '変更の 2 秒後に Google スプレッドシートへ保存。右上に「保存済み HH:MM」'],
        ['本保存', ui('帳簿を保存') + ' で .json', '自動保存が本保存。' + ui('控えをダウンロード') + ' で手元の控え(.json)'],
        ['前の状態に戻す', '保存しておいた .json を ' + ui('帳簿を開く'), ui('スナップショット') + '(設定の一覧から「この時点に戻す」)、またはスプレッドシートの「変更履歴」'],
        ['見られる人', 'ファイルを持っている人', 'スプレッドシートを共有された Google アカウントだけ'],
    ])
    + '<h3>起動したときに出る「下書きの復元」</h3>'
    + f'<p>前回の作業内容がブラウザに残っていると、開いたときに「下書きの復元」が出ます。ふだんは {ui("復元する")}。{ui("空の帳簿で始める")} を押すと下書きは退避(バックアップ)されますが、<b>画面は空になる</b>ので注意してください。</p>'
    + F['restore']
    + note('<b>習慣にすること:</b> 1 日の作業の終わりに ' + ui('帳簿を保存') + '。月に 1 回 ' + ui('名前を付けて保存') + ' で日付入りの控えを別の場所(USB メモリ・共有ドライブ)にも。帳簿ファイル(.json)は<b>ダブルクリックでは開けません</b>(メモ帳などが開きます)。必ず <code>pta-kaikei.html</code> を開いてから ' + ui('帳簿を開く') + '。', 'warn')
)

ch('ch1', '①', 'はじめに(3分で始める)', 'はじめに', illust('illust-start', '机でノートパソコンを開き、レシートと通帳と電卓を横に置いて座る人'),
    todo([f'ファイル <code>pta-kaikei.html</code> をパソコンに置き、Chrome または Edge で開く。', f'{ui("設定")} → {ui("サンプルデータを入れる")} で、動く様子を見る。', f'右上の {ui("帳簿を保存")} で、帳簿ファイル(.json)が 1 つできることを確かめる。'])
    + words([('タブ', '画面の上に並ぶ 9 つの切り替えボタン。この説明書では ' + ui('ホーム') + ' のように書く'), ('チップと「 」', ui('太字の囲み') + ' = 押すもの・選ぶもの(画面の文字と同じ)。「 」= 画面に出ている文字や見出し')])
    + '<h3>画面のどこを押すか</h3>'
    + steps([
        f'<code>pta-kaikei.html</code> をダブルクリックで開きます。別のブラウザが開いたときは、右クリック →「プログラムから開く」→ Chrome または Edge。インターネットは使いません。入力したものはこのパソコンの中だけに残ります。',
        f'上に {ui("ホーム")} {ui("科目マスター")} {ui("口座")} {ui("予算")} {ui("日々の記録")} {ui("立替")} {ui("予算実績対比(決算)")} {ui("帳票印刷")} {ui("設定")} の 9 つのタブ、右上に {ui("帳簿を開く")} {ui("帳簿を保存")}。' + F['tabs'],
        f'{ui("設定")} を押し、下のほうの「データ」にある {ui("サンプルデータを入れる")} を押します。団体名・人名・数値はすべて架空です。' + F['sample'],
        f'{ui("ホーム")} に戻ると、上に「はじめてガイド」(空の帳簿のときだけ)、その下に残高などのカードが出ます。ここが毎日の出発点です。' + F['guide'] + F['cards'],
        f'「警告一覧」には、直したほうがよいことが並びます。行の右端のボタンでその画面へ飛べます。' + F['warn'],
        'クラウド版(Google スプレッドシートで動く版)は<b>準備中</b>です。公開時は正規の配布元でお知らせします(それ以外で配られているテンプレートは使わないでください)。画面は同じで、右上が ' + ui("控えをダウンロード") + ' ' + ui("スナップショット") + ' ' + ui("保存") + ' に変わり、スマホでも使えるようになる予定です。' + F['mobile'],
    ])
    + check(['「ホーム」に「口座残高合計(現金を含む)」「現金残高」「未精算の立替」「予算執行率(支出)」の 4 枚のカードが出ている。', '右上に「下書き HH:MM(このブラウザ内のみ)」と出ている。', f'右上の {ui("帳簿を保存")} を押すと保存場所を聞かれ(初回)、.json のファイルができた。ボタンの ● が消えた。'])
    + note('<b>大事:</b> 「下書き」はこのブラウザの中だけ。作業の終わりには必ず右上の ' + ui('帳簿を保存') + '(0 章)。', 'warn')
)

ch('ch2', '②', '最初の設定(団体名・年度・口座・科目)', '最初の設定', '',
    todo([f'{ui("設定")} で団体名・会計期間・署名欄の名前を入れる。', f'{ui("科目マスター")} で {ui("標準科目を読み込む")}。', f'{ui("口座")} で通帳ごとの口座と期首残高を入れる → 前年度繰越金の伝票が自動でできるのを確かめる。'])
    + words([('期首残高(きしゅざんだか)', '年度の初日(4/1)に持っていたお金。通帳の 4/1 時点の残高と、手元の現金'), ('科目(かもく)', 'お金の種類につける名札(会費・行事費・会議費など)'), ('区分', '科目をまとめるグループ(活動費・運営費など)'), ('前年度繰越金', '去年から持ち越したお金。期首残高の合計を「収入」として記録するもの。このソフトでは自動で作られる')])
    + '<h3>画面のどこを押すか</h3>'
    + steps([
        f'サンプルを試した後なら、まず {ui("設定")} → 「危険な操作」→ {ui("全消去…")}(⑧章の手順)。空の帳簿になり、ホームに「はじめてガイド(0 / 5)」が出ます。上から順に進めます。',
        f'{ui("設定")} の「団体・年度」: {ui("団体名")}(例: ○○小学校PTA)。{ui("会計期間 開始日")}(例: 2026/04/01)を入れると {ui("年度の表示")} は自動で変わります。' + F['org'] + F['period'],
        f'同じ画面の「署名欄・役職名」: 会計・会計監査・会長の名前。空欄のままでもかまいません(印刷すると手書き用の線が出ます)。' + F['signers'],
        f'{ui("科目マスター")} → 右上の {ui("標準科目を読み込む")}。会費・行事費・会議費…といった定番の科目が一度に入ります。名前は直接書き換えられます。' + F['master-load'],
        f'表の右側: 使わない科目は {ui("有効")} のチェックを外します(削除すると過去の伝票が「直す必要がある伝票」になります)。{ui("差額を自動調整 ⓘ")} は {ui("予備費")} の行だけにチェック = 予算の端数を自動で埋める係です。' + F['master-adj'],
        f'{ui("口座")} → 右上の {ui("＋ 口座を追加")}。通帳 1 冊につき 1 件(例: △△銀行 普通、△△銀行 定期)。{ui("現金(手許金)")} は最初からあります。{ui("期首残高(4/1 時点の通帳の残高)")} を入れて {ui("追加")}。' + F['bank-add'] + F['bank-add-modal'],
        f'一覧の {ui("期首残高")} の欄はあとからも直せます。現金(手許金)の行にも 4/1 の手元の現金を入れます。' + F['bank-table'],
        f'期首残高を入れると、「前年度繰越金」の収入伝票が<b>自動で</b>作られます(一覧の下に会計区分ごとに「連動」と出ます)。「未作成」「不一致」と出たら右の {ui("伝票を作る/合わせる")}。<b>自分で前年度繰越金を登録する必要はありません</b>。登録しようとすると「…の前年度繰越金は、口座タブの期首残高から自動作成済みです」と止まります。古い帳簿などで自動分と手入力分が並んでしまうと「二重」と出るので、{ui("伝票を開く")} で片方(ふつうは手入力分)を {ui("削除")}。' + F['bank-carry'] + F['carry-voucher'],
    ])
    + check(['「ホーム」の団体名・年度が自分の PTA になっている。「はじめてガイド」の 1〜4 に「完了」が付いた。', '「口座」の「合計」行の「残高」が、通帳と現金の残高の合計と同じ。', f'右上の {ui("帳簿を保存")} を押して、.json のファイルができた。'])
    + note('<b>特別会計(積立金など)がある PTA:</b> ' + ui('科目マスター') + ' の「会計区分」で ' + ui('＋ 特別会計を追加') + '。口座の一覧に「繰越先」の列が現れるので、積立金の通帳(定期預金など)は繰越先を特別会計にします。繰越金の伝票は会計区分ごとに 1 枚ずつ自動で作られます。')
)

ch('ch3', '③', '年度予算を作る', '予算', '',
    todo([f'{ui("予算")} で、収入の科目に今年の見込み額を入れる。', f'支出の科目に使う予定の額を入れる(細かく分けたいときは {ui("＋内訳")})。', '上の「差額 0」と「予備費で自動調整中」を見る。'])
    + words([('予算', '1 年間のお金の計画表。総会で承認してもらうもの'), ('摘要(てきよう)', 'どういうことに使うかの短いメモ。そのまま予算書・決算書の備考に印刷される'), ('内訳', '科目の中身を「数量×単価」などで分けた行。内訳があると科目の予算額は自動計算')])
    + '<h3>画面のどこを押すか</h3>'
    + steps([
        f'{ui("予算")} タブ。上に {ui("一般会計")}(特別会計があればその名前も)の切替と、収入合計・支出合計・差額。' + F['budget-top'],
        f'去年の帳簿ファイルがあれば、先に {ui("前年度の帳簿ファイルを読む(参考列)")} で去年の .json を読み、{ui("前年度の予算をコピー")} で下地を作れます。' + F['budget-prev'],
        f'左の「科目」で {ui("収入")} / {ui("支出")} を切り替え、科目カードを右の予算表へ<b>ドラッグ</b>(つまんで運ぶ)。または右上の {ui("＋ 科目を追加…")} のプルダウンから選びます。どちらでも同じです。' + F['budget-main'] + F['budget-add'] + F['budget-drop'],
        f'{ui("予算額")} に金額、{ui("摘要")} に「どういうことに使うか」(例: 広報紙 年3回 印刷代)。',
        f'会費のように「300円×12か月×180家庭」と計算したいときは、行の右の {ui("＋内訳")} → {ui("＋ 数量×単価の行")}。数量と単価を入れると金額が自動で出ます。内訳がある科目の予算額は自動計算(手では書けません)。' + F['budget-detail'],
    ])
    + check(['予算表の上の「収入合計」と「支出合計」が同じ数字、「差額 0」、緑の「予備費で自動調整中」。「はじめてガイド」が消えた。', f'{ui("帳票印刷")} → 帳票「予算書(案)」で、総会に出す形で見える。', f'右上の {ui("帳簿を保存")}。'])
    + note('PTA の予算は「収入の合計 = 支出の合計」にするのが普通です。②で「差額を自動調整」にチェックした予備費が、他の科目を入れたあとの差額を自動で引き受けます。予備費がマイナスになったら、支出が収入を超えています(ホームの警告一覧に出ます)。')
)

ch('ch4', '④', '日々の記録(伝票)', '日々の記録', '',
    todo([f'レシート 1 枚、または通帳の 1 行ごとに、{ui("日々の記録")} で 1 枚の伝票を登録する。', '上の欄に「日付・種別・どこから払った?・摘要」、下の明細行に「科目・金額」。', f'{ui("登録する")}。一覧の一番上に増えたのを見る。'])
    + words([('記録 = 伝票', 'このソフトでは同じ意味。タブ名は「日々の記録」、1 件を「伝票」と呼ぶ'), ('明細行', '伝票の中の行。科目と金額を書く。1 枚のレシートに科目が 2 つなら 2 行'), ('種別(お金の向き)', '収入 = お金が入ってきた / 支出 = お金を払った / 振替 = 口座と口座(現金)の間で動かした'), ('どこから払った?', '通帳・現金から = PTA の口座(現金を含む)から払った / 会員の立替 = いったん個人が払い、あとで精算する')])
    + note('<b>迷いやすい点:</b> 「種別」は <i>お金の向き</i>、「どこから払った?」は <i>どの財布から</i>。支出で ' + ui('会員の立替') + ' を選ぶと口座の残高は動きません(本人がまだもらっていないお金だから)。')
    + '<h3>画面のどこを押すか</h3>'
    + f'<p>{ui("日々の記録")} タブの上半分が「伝票を登録」です。<b>1 回の登録 = 1 枚の伝票 = 通帳の 1 行</b>。レシートに文房具と景品が混ざっていても伝票は 1 枚、中の明細行を 2 行にします。</p>'
    + F['v-head'] + F['v-desc']
    + steps([
        f'{ui("日付")}: レシートの日付(通帳なら記帳された日)。',
        f'{ui("種別(お金の向き)")}: {ui("収入")} / {ui("支出")} / {ui("振替")} から選ぶ。',
        f'{ui("どこから払った?")}: 通帳や現金から払ったら {ui("通帳・現金から")}。会員が自分の財布で先に払ったら {ui("会員の立替")}(→ ⑤章)。',
        f'{ui("支払った口座")}: どの通帳(または現金)から出たか。',
        f'{ui("摘要(相手先・用件)")}: 相手と用件(例: ○○ストア 運動会の買い出し)。',
        f'{ui("領収書")}: レシートがあれば {ui("あり")} のまま。',
        f'明細行の {ui("会計区分")}: ふつうは「一般会計」。積立金など特別会計のお金ならそれを選ぶ。' + F['v-lines'],
        f'{ui("科目を選ぶ")} から科目。',
        f'{ui("金額")} を入れる。',
        f'別の科目が混ざっていたら {ui("＋ 行を追加")} で 2 行目(行摘要で Enter / Tab でも次の行)。',
        f'合計は下に自動で出ます。' + F['v-submit'],
        f'右下の緑の {ui("登録する")}。',
    ])
    + '<h3>振替(通帳から現金を下ろした、定期に預けた)</h3>'
    + f'<p>種別を {ui("振替")} にすると「どこから払った?」は消え、{ui("出金する口座")} → {ui("入金する口座")} と {ui("金額(円)")} だけになります。科目は選びません(PTA 全体のお金は減らず、場所が移っただけ)。例: ○○銀行 普通 → 現金(手許金) 30,000。</p>'
    + F['v-transfer-l'] + F['v-transfer-r']
    + '<h3>収入(会費が振り込まれた、利息がついた)</h3>'
    + f'<p>種別を {ui("収入")} にすると「どこに入った?」は {ui("通帳・現金に入金")} だけ。入金した口座を選びます。{ui("口座を動かさない(前年度繰越金)")} は、明細行の 1 行目で科目に「前年度繰越金」を選んだとき(と、②章で自動作成された伝票を開いたとき)だけ現れます。期首残高から自動作成済みの会計区分には手入力で登録できません(「…自動作成済みです」と止まります)。</p>'
    + F['v-income']
    + '<h3>間違えたとき(編集)</h3>'
    + f'<p>下の「伝票一覧」の行の右端 {ui("編集")} → 上のフォームが「伝票の編集 V-xxxx」に変わるので直して {ui("保存")}(新規のときだけ {ui("登録する")})。やめるときは {ui("編集をやめる")}。</p>'
    + F['v-list-l'] + F['v-list-r'] + F['v-edit-head'] + F['v-edit-btn']
    + check(['「伝票一覧」の一番上に、今の伝票(V-0001 のような番号付き)が出た。', f'{ui("口座")} タブで、その口座の「残高」が通帳どおりに減った(増えた)。', '「ホーム」の「直近の記録」にも出ている。'])
    + note('<b>特別会計(積立金)のお金:</b> 明細行の ' + ui('会計区分') + ' で選びます。一般会計から積立金へお金を移すときは、伝票を 2 枚にします: 一般会計の支出「積立金繰出」(出金する通帳)と、特別会計の収入「積立金」(入金する通帳。定期預金など)。通帳どうしの移動なら、その 2 枚の代わりに ' + ui('振替') + ' 1 枚にはしません(予算の「積立金繰出」に実績が載らなくなるため)。')
    + note('<b>コツ:</b> 一覧は ' + ui('すべての月') + ' で月に絞れ、検索欄に摘要・科目・立替者・金額・伝票No を入れて探せます。' + ui('CSV書き出し(行単位)') + ' で表計算ソフト用のファイルにもできます。')
)

ch('ch5', '⑤', '立替と精算書', '立替・精算', illust('illust-advance', '買い物袋とレシートを差し出す人と、書類にチェックを入れて封筒を渡す人'),
    todo([f'会員が自分のお金で払った支出を、{ui("会員の立替")} で登録する(④と同じ)。', f'{ui("立替")} タブで、その人の {ui("精算書を作る")}。', f'承認欄にチェック → {ui("精算を記録")}。口座からその人への出金が自動で 1 枚できる。'])
    + words([('立替(たてかえ)', '会員が自分の財布で先に払い、あとで PTA から返してもらうこと'), ('精算書', '誰にいくら返すかをまとめた書類(立替金請求書・受領書として印刷できる)'), ('承認欄', '会計・会長などが「確認した」のチェック。全部付くと精算できる')])
    + '<h3>画面のどこを押すか</h3>'
    + steps([
        f'登録時: {ui("どこから払った?")} を {ui("会員の立替")} にすると {ui("立替者")} 欄が出ます(例: 立替者A)。{ui("科目マスター")} の下の「立替者名簿」に {ui("＋ 立替者を追加")} しておくと選ぶだけで済みます。' + F['adv-in'],
        f'{ui("立替")} タブ上段「未精算の立替(人別)」に、人ごとの件数と金額が並びます。行の右端 {ui("精算書を作る")}。' + F['adv-people'] + F['adv-make'],
        f'「立替精算書を作る」で、今回まとめて返す明細にチェック(最初は全部チェック済み)→ {ui("精算書を作成")}。' + F['adv-make-modal'],
        f'下段「立替精算書」に新しい No.(例: No.2026-002)が増えます。「承認」の枠の {ui("会計")} {ui("会長")} にチェック(チェックした日が承認日になります)。未承認の枠は琥珀色です。' + F['adv-settle'],
        f'{ui("印刷")} で立替金請求書・受領書が A4 1 枚で出ます。',
        f'全部チェックが付くと {ui("精算を記録")} が押せるようになります(灰色のときは下に「「会長」の承認が未チェックです」のように理由が出ます)。押して {ui("精算日")} と {ui("支払った口座")} を選び {ui("精算を記録する")}。' + F['adv-record-modal'],
        f'「日々の記録」に「立替精算 立替者A(No.…)」という出金伝票が自動で作られ、立替は「精算済」になります。<b>自分で出金伝票を入れないでください(二重になります)。</b>',
    ])
    + check([f'{ui("立替")} タブの「未精算の立替(人別)」からその人が消えた(金額が減った)。', '「ホーム」の「未精算の立替」カードの金額が減った。', f'{ui("口座")} の明細に「立替精算 …」の出金が 1 行増え、通帳の振込額と同じ。'])
    + note('<b>コツ:</b> 印刷した請求書・受領書を本人に渡してサインをもらい、領収書を貼って保管すると監査のときに楽です。現金で返したときは「支払った口座」に ' + ui('現金(手許金)') + ' を選びます。')
    + note('<b>直したいとき:</b> 精算書に入れた伝票は日付・金額が直せなくなります(鍵がかかる)。精算前の精算書なら ' + ui('削除') + '(立替は未精算に戻る)、精算後なら ' + ui('精算を取り消す') + '(自動の出金伝票も消える)→ 伝票を直す → もう一度精算。' + F['adv-undo'], 'warn')
)

ch('ch6', '⑥', '口座と銀行残高の照合', '口座の照合', '',
    todo(['月末に通帳(またはアプリ)の残高を見る。', f'{ui("口座")} → その口座の行の {ui("照合")}。', f'通帳の残高を入れて差額 0 になったら {ui("照合結果を保存")}。'])
    + words([('照合(しょうごう)', '通帳の残高とこのソフトの残高が同じかを突き合わせる答え合わせ。月 1 回'), ('帳簿残高', 'このソフトが計算した残高(期首残高 + 入金 − 出金)'), ('連動(合計)', '口座の一覧の下に出る表示。1 つの口座で一般会計と特別会計のお金を一緒に管理しているときは、繰越金を会計区分ごとでなく全会計の合計で照合する')])
    + '<h3>画面のどこを押すか</h3>'
    + steps([
        f'{ui("口座")} タブの一覧で、照合したい口座の行の {ui("照合")} を押します(現金の行にはありません)。最終照合から 35 日を超えると琥珀色で「N 日経過」と出ます。ホームの警告一覧の {ui("照合する")} からも同じ画面が開きます。' + F['recon-btn'],
        f'右に「残高照合」の枠が開きます。{ui("照合日")}(通帳を見た日)と {ui("通帳・アプリ上の残高")}(通帳の最後の残高をそのまま)を入れると、「帳簿残高(自動)」と「差額(自動)」が出ます。差額が 0 なら合っています。' + F['recon-panel'],
        f'{ui("写真(通帳・アプリ画面)")}: 通帳の残高ページをスマホで撮ったものを添付できます(他人の振込名など不要な部分は写さない)。{ui("メモ")} に「9月末の月次照合」など。',
        f'{ui("照合結果を保存")}。枠を閉じるときは明細の右上の {ui("照合パネルを閉じる")}。' + F['recon-close'],
    ])
    + check(['口座一覧の「最終照合」に今日の日付と緑の「一致」。琥珀色の「N 日経過」が消えた。', '下の「照合履歴」に 1 行増えた(写真も小さく出る)。', f'{ui("帳簿を保存")} を押した(写真は帳簿ファイルにだけ残ります)。'])
    + note('<b>差額が出たら(よくある原因 4 つ):</b> ① 振込手数料や利息(数円〜数十円)の入れ忘れ ② 現金を下ろした「振替」の入れ忘れ ③ 日付のズレ(照合日より後の日付で入れている / 翌月に記帳) ④ 金額の打ち間違い(桁・数字の入れ替わり)。通帳の行と「明細」を上から順に見比べ、見つけたら ' + ui('日々の記録') + ' で直して、またこの画面へ。', 'warn')
)

ch('ch7', '⑦', '決算(予算実績対比)と印刷', '決算・印刷', '',
    todo([f'年度末、{ui("予算実績対比(決算)")} で「整合チェック」が「一致」か見る。', f'予算と実績の差が大きい科目に、一言の理由({ui("予算")} タブの摘要)を添える。', f'{ui("帳票印刷")} で決算報告書を印刷(PDF にもできる)。'])
    + words([('次年度繰越金', '来年に渡すお金 = 収入合計 − 支出合計'), ('整合チェック', '口座の残高合計と、帳簿上の繰越金(+ 未精算の立替)が同じかの自動チェック'), ('差引残高', '予算額 − 支出額。赤い △ は予算より多く使った印')])
    + '<h3>画面のどこを押すか</h3>'
    + steps([
        f'{ui("予算実績対比(決算)")} タブ。上の 3 枚のカードが収入合計・支出合計・「次年度繰越金」。' + F['rep-cards'],
        f'その下「整合チェック(全会計)」で、口座残高合計 − 繰越金 − 未精算立替 の差額が 0 なら右上に緑の「一致」。赤なら ⑥ の照合を口座ごとに行い、期首残高・前年度繰越金の記録・入れ忘れを疑います。' + F['rep-integrity'] + F['rep-ok'],
        f'表の「予算額 / 収入額(支出額) / 差額(差引残高)」。備考は {ui("予算")} タブの摘要がそのまま出ます。月ごとの動きは一番下の「月次推移(科目 × 月)」。',
        f'印刷: 右上の {ui("決算報告書を印刷")} または {ui("帳票印刷")} タブ。{ui("帳票")} で「決算報告書」、{ui("用紙")} A4/B4、{ui("向き")} 縦/横、{ui("署名欄")} にチェック → 画面にプレビュー → 右上の {ui("印刷 / PDF保存")}。' + F['print-l'] + F['print-r'],
        f'初回だけ「印刷 / PDF 保存のしかた」が出ます。ファイルにしたいときは、ブラウザの印刷画面の送信先(プリンター)で「PDF に保存」を選び、用紙サイズも同じもの(A4 縦など)を選びます。{ui("次回から表示しない")} にチェックして {ui("印刷画面を開く")}。' + F['print-modal'],
        f'同じ画面で「予算書(案)」「口座残高表・照合記録」「立替精算書」「記録一覧(出納帳)」も印刷できます。',
    ])
    + '<h3>年度繰越(総会が終わったら)</h3>'
    + steps([
        f'{ui("設定")} → 「年度繰越」→ {ui("新年度の帳簿を作る")}。' + F['newyear'],
        f'確認が出るので {ui("今年度を保存して繰越へ")}。先に今年度の帳簿ファイルが保存されます(保存が完了しないと繰越は行いません)。',
        f'画面が次年度の帳簿に切り替わります(科目・口座を引き継ぎ、期首残高 = 今年度の期末残高、前年度繰越金は自動、未精算の立替も引き継ぎ)。',
        f'{ui("設定")} → データ → {ui("名前を付けて保存")} で、<b>新しい名前</b>(例: <code>○○小学校PTA_2027年度.json</code>)で保存します。今年度のファイルを上書きしないためです。' + F['data'],
    ])
    + check(['決算報告書の「次年度繰越金」= 口座の残高合計(未精算の立替が無いとき)。', '印刷が A4 で 1〜2 枚に収まり、最後の署名欄が切れていない。', '今年度の確定版 .json と、新年度の .json が別の名前で残っている。'])
    + note('<b>コツ:</b> 監査のときは「記録一覧(出納帳)」と「口座残高表・照合記録」を一緒に印刷し、通帳のコピーと領収書ファイルを添えます。')
)

ch('ch8', '⑧', '困ったとき(直す必要がある伝票・保存と復元・引き継ぎ)', '困ったとき', '',
    todo(['「ホーム」の「警告一覧」を見て、行の右端のボタンで直す画面へ。', '下書きと本保存(.json)の違いを押さえ、月 1 回は別の場所にも控えを置く。', '引き継ぎは「ファイル・パスワードのメモ・印刷物」の 3 点セット。'])
    + '<h3>警告が出たとき(画面の文字で探す)</h3>'
    + table(['画面に出る文字', 'どういう状態か', '直し方'], [
        ['「1 行目の科目を選んでください」「金額は 1 円以上で入力してください」「立替者の名前を入力してください」', '登録に必要な欄が空', f'赤い文字のとおりに埋めて、もう一度 {ui("登録する")}。登録されるまで一覧には入りません'],
        ['「直す必要がある伝票が n 件あります(例: 消した科目を使っている・種別と科目が合わない)」(要確認)', '科目や口座を消したあとに残った伝票、または種別と科目が合わない伝票', f'下の「直す必要がある伝票」の手順'],
        ['「○○の残高がマイナスです(−X 円)」(要確認)', '口座から出たお金が入ったお金より多い', f'入れ忘れた収入か、期首残高の桁違い、「振替」の入れ忘れが多い。{ui("口座")} の明細を上から見る'],
        ['「○○ は N 日間照合していません(最終 …)」「○○ はまだ一度も銀行残高と照合していません」(注意)', '最終照合から 35 日を超えて通帳と突き合わせていない(一度も照合していない口座も)', f'{ui("照合する")} → ⑥章の手順'],
        ['「未精算の立替が n 件(…)あります」(情報)', 'まだ本人に返していない立替がある', f'⑤章の手順で精算書 → {ui("精算を記録")}。年度末までに 0 にする'],
        ['「○○「△△」が予算を X 円超えています」(注意)', 'ある科目の支出が予算額を超えた', '科目の選び間違いを先に疑う。本当に超えるなら役員会で相談(アプリは止めません)'],
        ['「口座残高合計と次年度繰越金が X 円合いません(期首残高・前年度繰越金の記録・未記帳を確認)」(注意)', '口座残高と帳簿の繰越金が合わない', f'⑥の照合を口座ごとに行い、差額の出た口座の明細を見る。{ui("口座")} の一覧の下に「不一致」と出ていれば {ui("伝票を作る/合わせる")}(繰越金の期待値 = 期首残高 − 前年度から引き継いだ未精算の立替。年度繰越した帳簿では期首残高より少なくて正常)。「二重」なら {ui("伝票を開く")} で手入力分を削除。お金のある口座を削除すると、繰越金の伝票が残って「不一致(合計)」になります。{ui("伝票を開く")} で繰越金の額を直すか、口座を削除せず期首残高を 0 にしてください'],
        ['「○○の予算: 収入合計と支出合計が X 円ずれています」「○○の予算: 差額調整科目(予備費)がマイナスです。支出が収入を超えています」(注意/要確認)', '予算の収入と支出が合っていない', f'{ui("科目マスター")} で予備費に {ui("差額を自動調整 ⓘ")} のチェックがあるか確認。マイナスなら支出の予算を減らす'],
        ['「会計期間外の日付の記録が n 件あります」(注意)', '会計期間(4/1〜3/31)の外の日付で登録した', f'日付の年の打ち間違いが多い。{ui("日々の記録")} で「すべての月」を「期間外」にして探す'],
    ])
    + '<h3>「直す必要がある伝票」の直し方</h3>'
    + steps([
        f'画面上部の赤いバッジ {ui("直す必要がある伝票 n 件")} を押す(またはホームの警告一覧の {ui("一覧を見る")})。' + F['inc-badge'] + F['inc-warn'],
        f'一覧の行をクリックすると修正画面が開きます。' + F['inc-modal'],
        f'上に赤い注意(「この伝票は直す必要があります(赤枠の項目を選び直して保存してください)」と理由)。赤枠の {ui("科目を選ぶ")} で科目を選び直し、{ui("保存")}。' + F['inc-fix'] + F['inc-select'] + F['inc-save'],
    ])
    + note('<b>そもそも起こさないために:</b> 使わなくなった科目は削除せず ' + ui('有効') + ' のチェックを外す。使っている科目で ' + ui('削除') + ' を押すと 3 択が出るので ' + ui('無効にする(推奨)') + ' を選ぶ。' + F['delete-modal'])
    + '<h3>データの保存と復元</h3>'
    + '<ul class="plain">'
    + f'<li><b>下書きと本保存は別物(0 章)。</b> 本保存 = 右上の {ui("帳簿を保存")} で .json ファイルを作ること。ボタンが琥珀色の「● 帳簿を保存」のときは未保存の変更があります。</li>'
    + f'<li><b>復元:</b> 右上の {ui("帳簿を開く")} → 保存した .json を選ぶ(画面にファイルをドラッグ&ドロップでも OK)。起動時に「下書きの復元」が出たら {ui("復元する")}。</li>'
    + f'<li><b>.json はダブルクリックで開けません</b>(メモ帳などが開きます)。<code>pta-kaikei.html</code> を開いてから {ui("帳簿を開く")}。</li>'
    + f'<li><b>下書きから復元したあとの最初の保存:</b> 下書きには通帳の写真が入っていないため、{ui("帳簿を保存")} を押すと確認が出ます。{ui("前回の帳簿ファイルから写真を戻す")} を選び、前回の .json を指定してください({ui("写真なしで保存する(非推奨)")} を選ぶと写真が失われます)。</li>'
    + f'<li><b>控え:</b> 月 1 回、{ui("名前を付けて保存")} で日付入りの名前にして USB メモリや学校の共有ドライブにも複製。</li>'
    + f'<li><b>同じ帳簿を 2 つのタブで開かない。</b> 開くと「別のタブ(またはウィンドウ)でこの帳簿が保存されました。このタブの自動保存は止めています。どちらを使いますか?」と出ます。ふつうは {ui("最新を読み込む(このタブの未保存分は消えます)")}。このタブの入力を残したいときだけ {ui("このタブの内容で続ける(別タブの変更は上書き)")}。</li>'
    + f'<li><b>クラウド版(準備中):</b> 公開後は {ui("設定")} の「スナップショット」の一覧から {ui("この時点に戻す")}。スプレッドシートの「ファイル」→「変更履歴」でも戻せます。公開時は正規の配布元でお知らせします。</li>'
    + '</ul>'
    + '<h3>全消去(本番を始める前にサンプルを消す)</h3>'
    + f'<p>{ui("設定")} → 「危険な操作」→ {ui("全消去…")} → 確認で「消去」と入力 → {ui("全消去する")}。消す前にブラウザ内へ退避され、直後のバナーの {ui("元に戻す")} で 1 回だけ戻せます。保存済みの帳簿ファイルは消えません。</p>'
    + F['danger'] + F['reset-modal']
    + '<h3>帳簿パスワード</h3>'
    + f'<p>学校の共用パソコンで使うときや、ファイルを人に預けるときは {ui("設定")} → 「帳簿パスワード」→ {ui("パスワードを設定")}(8 文字以上)。帳簿ファイルとブラウザ内の下書きの両方が暗号化されます。</p>'
    + F['password']
    + note('<b>パスワードを忘れると、帳簿は二度と開けません(作者にも解除できません)。</b> 紙に控えて、引き継ぎ書類と一緒に保管してください。', 'warn')
    + '<h3>引き継ぎ</h3>'
    + steps([
        '渡すもの 3 点: (1) 帳簿ファイル .json(今年度の確定版と、新年度用の 2 つ。写真込み) (2) パスワードのメモ(設定していれば) (3) 印刷した決算報告書・記録一覧(出納帳)。あわせて通帳・印鑑・領収書ファイルも。',
        f'次の担当者は <code>pta-kaikei.html</code> を開き、{ui("帳簿を開く")} で新年度の .json を読み込み、{ui("設定")} の署名欄の名前を自分たちに直す。',
        '前任者は、引き継ぎが終わったら手元の控え(.json・印刷物)を消す(個人情報の整理)。',
        'クラウド版(準備中。公開時は正規の配布元でお知らせ): スプレッドシートの「共有」で新担当者を「編集者」に →「オーナー権限を譲渡」→ 旧担当者を共有から外す。アプリの URL は変わりません。それ以外で配られているテンプレートは使わないでください。',
    ])
    + check(['「ホーム」の「警告一覧」に、解消し忘れた警告が残っていない。', '最新の .json を 2 か所以上に保存した。', f'保存した .json を一度 {ui("帳簿を開く")} で開き、中身が表示されることを確かめた。'])
)

ch('ch9', '⑨', '月末・年度末のチェックリスト', 'チェックリスト', '',
    '<p>印刷して通帳に挟んでおける 1 枚です(この章だけ印刷するときは、ブラウザの印刷画面でページを指定してください)。</p>'
    + '<div class="two"><div class="box"><h4>月末にやること(3 つ)</h4><ol class="cl">'
    + f'<li>今月のレシート・通帳の行を全部 {ui("日々の記録")} に入れた(立替は {ui("会員の立替")} で)</li>'
    + f'<li>{ui("口座")} → 各口座の {ui("照合")} で差額 0 → {ui("照合結果を保存")}(写真も)</li>'
    + f'<li>右上の {ui("帳簿を保存")}。月 1 回は {ui("名前を付けて保存")} で日付入りの控えを別の場所にも</li>'
    + '</ol></div><div class="box ok"><h4>年度末にやること(4 つ)</h4><ol class="cl">'
    + f'<li>{ui("立替")} の「未精算の立替(人別)」が空(全部精算した)</li>'
    + f'<li>{ui("予算実績対比(決算)")} の「整合チェック(全会計)」が「一致」。ホームの警告一覧が「警告はありません」</li>'
    + f'<li>{ui("帳票印刷")} で「決算報告書」「記録一覧(出納帳)」「口座残高表・照合記録」を印刷(PDF も保存)。監査を受ける</li>'
    + f'<li>総会後に {ui("設定")} → {ui("新年度の帳簿を作る")} → {ui("名前を付けて保存")}。確定版と新年度の 2 ファイルを引き継ぎ</li>'
    + '</ol></div></div>'
    + '<h3>毎回の作業の終わりに</h3>'
    + f'<p>右上のボタンが琥珀色の「● 帳簿を保存」なら、押して ● が消えるのを確かめる。</p>'
)

ch('ch10', '⑩', 'よくある間違い集', 'よくある間違い', '',
    table(['やってしまいがちなこと', 'なにが起きるか', '正しいやり方'], [
        [f'立替を {ui("通帳・現金から")} で登録した', '口座の残高が実際より減り、⑥の照合で差額が出る。本人への返金も記録できない', f'{ui("編集")} で「どこから払った?」を {ui("会員の立替")} に直す。立替は口座の残高を動かしません'],
        [f'通帳から現金を下ろしたのを {ui("支出")} で登録した', '支出が増えて予算執行率が上がり、現金残高が増えない', f'種別を {ui("振替")} に。出金する口座 → 入金する口座(現金(手許金))'],
        ['前年度繰越金を自分で「通帳・現金に入金」で登録した', '口座残高が倍になり、整合チェックが「不一致」', f'自分で入れた伝票を削除する。繰越金は期首残高から自動で作られます({ui("口座")} の一覧の下に「連動」)'],
        ['古い帳簿を開いたら、自動作成の繰越金と手入力の繰越金が両方ある(「二重」)', '収入が二重になり、整合チェックが「不一致」', f'{ui("口座")} の一覧の下の「二重」の行で {ui("伝票を開く")} → 手入力分を {ui("削除")}。v1.4 以降は手入力しようとすると止まります'],
        ['会費を 1 人ずつでなく、まとめた金額で入れたが通帳と日付・金額が違う', '照合で差額が出る', '通帳の 1 行 = 伝票 1 枚。入金日ごとに通帳どおりの金額で'],
        [f'精算のあと、本人への振込を自分で {ui("支出")} として登録した', '出金が二重になる', f'{ui("精算を記録")} が出金伝票を自動で作るので、手では入れない。入れてしまったら {ui("編集")} → {ui("削除")}'],
        [f'使わない科目を {ui("削除")} した', '過去の伝票が「直す必要がある伝票」になる', f'削除でなく {ui("有効")} を外す。3 択では {ui("無効にする(推奨)")}'],
        [f'「下書き HH:MM」を見て保存したと思った', 'ブラウザのデータ消去や別のパソコンで消える。写真も残らない', f'右上の {ui("帳簿を保存")} を押して ● が消えるまで。0 章'],
        [f'年度繰越のあと、新年度の帳簿を今年度のファイルに上書き保存した', '今年度の確定版が消える', f'繰越のあとは {ui("名前を付けて保存")} で新しい名前に(⑦章)'],
        ['パスワードを決めて、どこにも控えなかった', '忘れると二度と開けない(復元不可)', '紙に控えて引き継ぎ書類と一緒に保管'],
    ])
)

# ---------- HTML ----------
CSS = """
:root{--ac:#0F766E;--ac2:#D1FAE5;--ink:#1F2937;--mut:#4B5563;--line:#E5E7EB;--red:#D92D20;--amb:#B45309;--bg:#F8FAFA}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;font-family:system-ui,"Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif;color:var(--ink);background:var(--bg);line-height:1.75;font-size:16px}
header.top{position:sticky;top:0;z-index:5;background:#fff;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:12px;padding:8px 16px}
header.top .logo{width:28px;height:28px;border-radius:50%;background:var(--ac);color:#fff;display:grid;place-items:center;font-weight:700;flex:none}
header.top h1{font-size:16px;margin:0}header.top .sub{color:var(--mut);font-size:12.5px;margin-left:auto}
header.top .mode{margin-left:auto;display:flex;gap:4px}
header.top .mode button{white-space:nowrap;font:inherit;font-size:13px;padding:4px 10px;border:1px solid var(--line);background:#fff;border-radius:6px;cursor:pointer}
header.top .mode button.on{background:var(--ac2);border-color:var(--ac);color:var(--ac);font-weight:600}
.wrap{display:grid;grid-template-columns:200px 1fr;max-width:1120px;margin:0 auto}
nav.side{position:sticky;top:46px;align-self:start;height:calc(100vh - 46px);overflow:auto;padding:14px 8px;border-right:1px solid var(--line);background:#fff}
nav.side a{display:block;padding:8px 10px;border-radius:8px;color:var(--ink);text-decoration:none;font-size:14px;margin-bottom:2px;white-space:nowrap}
nav.side a .n{display:inline-block;width:1.7em;color:var(--ac);font-weight:700}
nav.side a.active,nav.side a:hover{background:var(--ac2);color:var(--ac)}
nav.side .hint{font-size:13px;color:var(--mut);padding:10px;white-space:normal}
main{padding:18px 24px 60px;min-width:0}
section.ch{display:none;background:#fff;border:1px solid var(--line);border-radius:14px;padding:20px 24px 26px;margin-bottom:18px;scroll-margin-top:56px;max-width:880px}
section.ch.active,body.all section.ch{display:block}
section.ch h2{margin:0 0 6px;font-size:21px;display:flex;align-items:center;gap:10px}
section.ch h2 .num{color:var(--ac)}
section.ch h3{font-size:16px;margin:24px 0 8px;padding-left:10px;border-left:4px solid var(--ac);break-after:avoid}
section.ch h4{margin:0 0 6px;font-size:15px}
.print-head{display:none}
.hero{display:flex;justify-content:center;margin:4px 0 10px}
.illust img{max-width:360px;width:100%;height:auto;border-radius:10px}
.todo,.check,.words{border-radius:10px;padding:12px 16px;margin:10px 0;break-inside:avoid}
.todo{background:var(--ac2)}.check{background:#FFFBEB}.words{background:#F1F5F9}
.todo-h,.check-h,.words-h{font-weight:700;margin-bottom:4px}.todo-h::before{content:"▶ ";color:var(--ac)}.check-h::before{content:"✔ ";color:var(--amb)}.words-h::before{content:"🔤 "}
.todo ol,.check ul{margin:0;padding-left:1.4em}
.words dl{margin:0;display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;font-size:14.5px}.words dt{font-weight:700}.words dd{margin:0}
ol.steps{counter-reset:s;list-style:none;padding:0;margin:8px 0}
ol.steps>li{counter-increment:s;position:relative;padding:8px 0 10px 42px;border-bottom:1px dashed var(--line);break-inside:avoid}
ol.steps>li::before{content:counter(s);position:absolute;left:0;top:10px;width:30px;height:30px;border-radius:50%;background:var(--ac);color:#fff;display:grid;place-items:center;font-weight:700}
ol.cl{padding-left:1.4em}ol.cl li{margin:4px 0}ol.cl li::marker{content:"☐ "}
b.ui{background:#F1F5F9;border:1px solid #CBD5E1;border-radius:6px;padding:0 6px;font-weight:600;white-space:nowrap}
.note{border-left:4px solid var(--ac);background:#F0FDFA;padding:10px 14px;border-radius:0 8px 8px 0;margin:12px 0;font-size:15px;break-inside:avoid}
.note.warn{border-color:var(--red);background:#FEF2F2}
.two{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:10px 0}
.box{border:1px solid var(--line);border-radius:10px;padding:12px 14px;background:#F8FAFC}.box.ok{background:#F0FDFA;border-color:#99F6E4}
.box ul,.box ol{margin:6px 0 0;padding-left:1.3em;font-size:14.5px}
figure.shot{margin:12px 0 6px;width:100%;break-inside:avoid;cursor:zoom-in}
.shotbox{border:1px solid var(--line);border-radius:8px;overflow:auto;background:#fff}
.shotin{position:relative;width:100%}
.shotin img{display:block;width:100%;height:auto}
.shotin svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.mk{fill:none;stroke:var(--red);stroke-width:3}.mk.arrow{stroke-width:4}
.bd{position:absolute;transform:translate(-50%,-50%);width:28px;height:28px;border-radius:50%;background:var(--red);color:#fff;font-weight:700;font-size:15px;display:grid;place-items:center;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.4);line-height:1}
figcaption{font-size:13.5px;color:var(--mut);margin-top:4px;line-height:1.5}
dialog.lb{border:0;padding:0;max-width:96vw;max-height:94vh;overflow:auto;border-radius:10px;box-shadow:0 10px 40px rgba(0,0,0,.4)}
dialog.lb::backdrop{background:rgba(0,0,0,.6)}dialog.lb img{display:block;max-width:none}
dialog.lb .cap{padding:8px 12px;font-size:14px;background:#fff;position:sticky;bottom:0;border-top:1px solid var(--line)}
table.tbl{border-collapse:collapse;width:100%;font-size:14px;margin:8px 0}
table.tbl th,table.tbl td{border:1px solid var(--line);padding:8px;vertical-align:top;text-align:left}
table.tbl th{background:#F1F5F9}
ul.plain{padding-left:1.3em}ul.plain li{margin:4px 0}
code{background:#F1F5F9;padding:0 4px;border-radius:4px;font-size:.95em}
.pager{display:flex;justify-content:space-between;margin-top:22px;gap:10px}
.pager a{color:var(--ac);text-decoration:none;font-weight:600}
footer.foot{color:var(--mut);font-size:12.5px;text-align:left;padding:20px;max-width:880px;line-height:1.6}footer.foot p{margin:4px 0}
section.toc{display:none}
@media screen and (max-width:860px){
  .wrap{grid-template-columns:1fr}
  nav.side{position:sticky;top:44px;height:auto;display:flex;overflow-x:auto;gap:4px;padding:8px;border-right:0;border-bottom:1px solid var(--line);mask-image:linear-gradient(90deg,#000 92%,transparent)}
  nav.side a{font-size:13px;padding:7px 10px}nav.side .hint{display:none}
  main{padding:10px}section.ch{padding:14px}
  header.top .sub{display:none}header.top h1{font-size:14px}
  .two{grid-template-columns:1fr}
  .words dl{grid-template-columns:1fr}
  .shotin{min-width:min(var(--w),720px)}
  table.tbl thead{display:none}table.tbl tr{display:block;border:1px solid var(--line);border-radius:8px;margin:8px 0;padding:4px 8px}
  table.tbl td{display:block;border:0;padding:4px 0}table.tbl td::before{content:attr(data-h);display:block;font-size:12px;color:var(--mut);font-weight:700}
}
@media print{
  @page{size:A4;margin:14mm 14mm 16mm}
  @page{@bottom-center{content:"PTA会計帳簿 かんたん操作説明書 — " counter(page) " ページ";font-size:9pt;color:#555}}
  body{background:#fff;font-size:10.5pt}
  header.top,nav.side,.pager{display:none!important}footer.foot{page-break-before:always}
  .wrap{display:block}main{padding:0}
  section.toc{display:block;page-break-after:always}
  section.ch{display:block!important;border:0;padding:0;page-break-before:always;max-width:none;margin:0}
  .print-head{display:block;font-size:9pt;color:#555;border-bottom:1px solid #999;margin-bottom:8px}
  .illust img{max-width:60mm}
  figure.shot{max-width:150mm!important}
  .shotbox{overflow:visible}.shotin{min-width:0}
  .mk{stroke:#000}.bd{background:#000;border-color:#fff}
  a{color:inherit;text-decoration:none}
  .note,.todo,.check,.words,.box{border:1px solid #bbb}
}
"""

JS = """
(function(){
  var links=[].slice.call(document.querySelectorAll('nav.side a[data-ch]'));
  var secs=[].slice.call(document.querySelectorAll('section.ch'));
  var all=false;
  function current(){var id=(location.hash||'#ch0').slice(1);return document.getElementById(id)?id:'ch0'}
  function show(){
    var id=current();
    secs.forEach(function(s){s.classList.toggle('active',s.id===id)});
    links.forEach(function(a){a.classList.toggle('active',a.dataset.ch===id)});
    if(!all)window.scrollTo({top:0});
  }
  function setAll(v){all=v;document.body.classList.toggle('all',v);
    document.querySelectorAll('.mode button').forEach(function(b){b.classList.toggle('on',(b.dataset.mode==='all')===v)});
    if(v){var el=document.getElementById(current());if(el)el.scrollIntoView();}else show();}
  document.querySelectorAll('.mode button').forEach(function(b){b.addEventListener('click',function(){setAll(b.dataset.mode==='all')})});
  window.addEventListener('hashchange',show);show();
  /* Ctrl+F / Cmd+F は全章表示に切り替えてブラウザ検索に任せる */
  window.addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&(e.key==='f'||e.key==='F')&&!all)setAll(true)});
  /* 図をクリックで拡大(原寸) */
  var dlg=document.createElement('dialog');dlg.className='lb';dlg.innerHTML='<img alt=""><div class="cap"></div>';document.body.appendChild(dlg);
  dlg.addEventListener('click',function(){dlg.close()});
  document.querySelectorAll('figure.shot').forEach(function(f){f.addEventListener('click',function(){var im=f.querySelector('img');dlg.querySelector('img').src=im.src;dlg.querySelector('img').width=im.getAttribute('width');dlg.querySelector('.cap').textContent=f.querySelector('figcaption').textContent;dlg.showModal()})});
})();
"""

nav = ''.join(f'<a href="#{c["id"]}" data-ch="{c["id"]}"><span class="n">{c["num"]}</span>{html.escape(c["short"])}</a>' for c in CH)
toc = '<section class="toc"><h2>PTA会計帳簿 かんたん操作説明書 — 目次</h2><ol class="toclist">' + ''.join(f'<li>{c["num"]} {html.escape(c["title"])}</li>' for c in CH) + '</ol><p>各章は「やること → 画面のどこを押すか → できあがりの確認」の順。画面例・人名・数値はすべて架空です。</p></section>'
secs = []
for i, c in enumerate(CH):
    prev = f'<a href="#{CH[i-1]["id"]}">← {CH[i-1]["num"]} {html.escape(CH[i-1]["short"])}</a>' if i > 0 else '<span></span>'
    nxt = f'<a href="#{CH[i+1]["id"]}">{CH[i+1]["num"]} {html.escape(CH[i+1]["short"])} →</a>' if i < len(CH) - 1 else '<span></span>'
    hero = f'<div class="hero">{c["hero"]}</div>' if c['hero'] else ''
    secs.append(f'<section class="ch" id="{c["id"]}"><div class="print-head">PTA会計帳簿 かんたん操作説明書 — {c["num"]} {html.escape(c["title"])}</div><h2><span class="num">{c["num"]}</span>{html.escape(c["title"])}</h2>'
                f'{hero}{c["body"]}<div class="pager">{prev}{nxt}</div></section>')

page = f"""<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>PTA会計帳簿 かんたん操作説明書</title>
<style>{CSS}</style></head>
<body>
<header class="top"><div class="logo">¥</div><h1>PTA会計帳簿 かんたん操作説明書</h1><div class="sub">はじめての会計担当者向け ／ <b class="ui">囲み</b>=押すもの、「 」=画面の文字 ／ 例はすべて架空</div><div class="mode"><button type="button" data-mode="one" class="on">1章ずつ</button><button type="button" data-mode="all">すべて表示</button></div></header>
<div class="wrap">
<nav class="side">{nav}<div class="hint">図をクリックすると拡大します。印刷は Ctrl+P(A4・全章・目次付き)。Ctrl+F で全章から検索できます。</div></nav>
<main>{toc}{''.join(secs)}
<footer class="foot"><p>PTA会計帳簿 v1.4 操作説明書 v2.1.3 ／ 画面例・人名・数値はすべて架空です ／ 正規の配布元: <a href="https://pta-daredemo-kaikei.github.io/pta-kaikei/">https://pta-daredemo-kaikei.github.io/pta-kaikei/</a>(ここ以外から入手したものは使わないでください)</p><p>挿絵(第①・⑤章)は生成AI(Google Gemini)で作成しました。</p><p><b>免責(要約)</b>: 本ソフトウェアは現状有姿で提供され、動作・計算結果・帳票の正確性を保証しません。会計監査や専門家による確認の代わりにはなりません。作者は、故意または重大な過失による場合を除き、利用により生じた損害について責任を負いません。改変版・正規配布元以外から入手したものについては一切責任を負いません。 MIT License — Copyright (c) 2026 PTA Kaikei Project</p><p>Google、Google ドライブ、Google スプレッドシート、Google Apps Script は Google LLC の商標です。本ソフトウェアは Google LLC が提供・承認・後援するものではありません。</p></footer>
</main></div>
<script>{JS}</script>
</body></html>
"""
(HERE / 'index.html').write_text(page, encoding='utf-8')
chips = sorted(set(re.findall(r'<b class="ui">(.*?)</b>', page)))
(HERE / 'img' / 'chips.json').write_text(json.dumps(chips, ensure_ascii=False, indent=1))
print('wrote', HERE / 'index.html', len(page), 'bytes;', len(F), 'figures;', len(chips), 'ui chips')
