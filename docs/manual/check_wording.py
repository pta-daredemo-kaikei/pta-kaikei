#!/usr/bin/env python3
"""docs/manual/check_wording.py — 説明書の画面文言(チップ <b class="ui"> と「 」引用)が src/*.js の文言と一致するか検査する。
使い方: python3 docs/manual/check_wording.py  → 不一致 0 件なら終了コード 0
プレースホルダ(n, N, X, HH:MM, V-xxxx, ○○, …)は任意の文字列として照合する。"""
import html, json, re, sys, pathlib
HERE = pathlib.Path(__file__).resolve().parent
src = ''.join(p.read_text() for p in list((HERE / '..' / '..' / 'src').glob('*.js')) + list((HERE / '..' / '..' / 'gas').glob('*.gs'))).replace("\\'", "'")
page = pathlib.Path(HERE / 'index.html').read_text()
body = re.sub(r'<style>.*?</style>|<script>.*?</script>', '', page, flags=re.S)
chips = sorted(set(html.unescape(c) for c in re.findall(r'<b class="ui">(.*?)</b>', body)))
quoted = sorted(set(re.findall(r'「([^「」]{2,80})」', html.unescape(re.sub(r'<[^>]+>', '', body)))))
# 画面文言ではない引用(説明書内の言い回し・OS/Google の UI・例示)
NOT_UI = {'囲み', '太字の囲み', 'やること → 画面のどこを押すか → できあがりの確認', 'ファイル・パスワードのメモ・印刷物', 'プログラムから開く', '変更履歴', '共有', '編集者', 'オーナー権限を譲渡',
          '保存したつもり', '消えた', '確認した', '収入の合計 = 支出の合計', '日付・種別・どこから払った?・摘要', '科目・金額', '300円×12か月×180家庭', 'PDF に保存', '数量×単価',
          '予算額 / 収入額(支出額) / 差額(差引残高)', '立替精算 …', '立替精算 立替者A(No.…)', 'N 日経過', 'ファイル', 'すべての月', '△△', '○○', '伝票一覧 3 枚 / 全 27 枚', '全 n 枚', '表示中の収入/支出', '表示中 / 全件'}
PH = re.compile(r'○○|△△|HH:MM|V-xxxx|…|−X|\bn\b|\bN\b|\bX\b|\(0 / 5\)')
def fragments_ok(t):
    # 画面側は文字列連結(name + ' は ' + days + ' 日間…')なので、プレースホルダで区切った各断片が src にあれば一致とみなす
    frags = [x.strip(' ()') for x in PH.split(t)]
    frags = [x for x in frags if len(x) >= 2]
    return bool(frags) and all(x in src for x in frags)
bad = []
for t in chips + quoted:
    if t in NOT_UI: continue
    if t in src: continue
    if fragments_ok(t): continue
    bad.append(t)
print(f'chips {len(chips)} / quoted {len(quoted)} / 不一致 {len(bad)}')
for b in bad: print('  ×', b)
sys.exit(1 if bad else 0)
