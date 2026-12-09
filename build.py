#!/usr/bin/env python3
"""src/ を結合して配布物を生成する。
  - dist/pta-kaikei.html      単一 HTML(file:// で動く。外部リソースゼロ)
  - dist/gas/Index.html       Google Apps Script(HtmlService)用の同じアプリ(CSP メタを外し <base target="_top"> を足す)
  - dist/gas/Code.gs          Apps Script 本体(gas/Code.gs に calc.js を埋め込む)
  - dist/gas/appsscript.json  マニフェスト(timeZone Asia/Tokyo, V8, webapp USER_ACCESSING/ANYONE)
"""
import datetime
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
GAS = ROOT / "gas"
DIST = ROOT / "dist"

AUTHOR_NAME = "PTA Kaikei Project"   # 表示名(著作権者・設定画面・README・LICENSE)。変名運用のため実名は置かない
STYLES = ["style.css", "print.css"]
SCRIPTS = [
    "calc.js", "crypto.js", "store.js", "ui.js", "sample.js",
    "tab_home.js", "tab_master.js", "tab_bank.js", "tab_budget.js", "tab_entries.js",
    "tab_advance.js", "tab_report.js", "tab_print.js", "tab_settings.js", "app.js",
]
CSP_RE = re.compile(r'<meta http-equiv="Content-Security-Policy"[^>]*>\n?')


def read(path: Path) -> str:
    if not path.exists():
        print(f"[build] missing: {path}", file=sys.stderr)
        return ""
    return path.read_text(encoding="utf-8")


MIT_TEXT = """MIT License

Copyright (c) 2026 {author}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE."""


def license_header(kind: str) -> str:
    body = MIT_TEXT.format(author=AUTHOR_NAME)
    if kind == "html":
        return "<!--\nPTA会計帳簿 (pta-kaikei)  https://pta-daredemo-kaikei.github.io/pta-kaikei/\n\n" + body + "\n-->\n"
    return "/*\nPTA会計帳簿 (pta-kaikei)  https://pta-daredemo-kaikei.github.io/pta-kaikei/\n\n" + body + "\n*/\n"


def build_html() -> str:
    html = read(SRC / "index.html")
    css = "\n".join(f"/*== {n} ==*/\n{read(SRC / n)}" for n in STYLES)
    js_parts = []
    for n in SCRIPTS:
        body = read(SRC / n)
        if "</script" in body.lower():
            raise SystemExit(f"[build] ERROR: '</script' found in {n}")
        js_parts.append(f"/*== {n} ==*/\n{body}")
    js = "\n".join(js_parts)
    out = html.replace("<!--STYLE-->", f"<style>\n{css}\n</style>")
    out = out.replace("<!--SCRIPTS-->", f"<script>\n{js}\n</script>")
    out = out.replace("__AUTHOR_NAME__", AUTHOR_NAME)
    out = out.replace("<!DOCTYPE html>\n", "<!DOCTYPE html>\n" + license_header("html"), 1)
    # 外部リソース参照の自己検査
    for m in re.finditer(r"""(src|href)\s*=\s*["'](https?:)?//""", out):
        raise SystemExit(f"[build] ERROR: external reference found: {m.group(0)}")
    if re.search(r"@import\s+url\(\s*['\"]?https?:", out):
        raise SystemExit("[build] ERROR: external @import found")
    return out


def build_gas_index(html: str) -> str:
    # HtmlService は独自のサンドボックス(iframe)で配信するため CSP メタは外す。
    # リンク(ドライブのファイル等)は親フレームで開くよう <base target="_top">。
    out, n = CSP_RE.subn("", html)
    if n != 1:
        raise SystemExit("[build] ERROR: CSP meta not found exactly once")
    out = out.replace("<title>PTA会計帳簿</title>", '<base target="_top">\n<title>PTA会計帳簿</title>', 1)
    out = out.replace("<!DOCTYPE html>\n", "<!DOCTYPE html>\n<!-- Google Apps Script(HtmlService)用。build.py が生成。手で編集しない -->\n", 1)
    return out


def build_gas_code() -> str:
    code = read(GAS / "Code.gs")
    calc = read(SRC / "calc.js")
    if "/*==CALC==*/" not in code:
        raise SystemExit("[build] ERROR: /*==CALC==*/ marker not found in gas/Code.gs")
    return license_header("js") + code.replace("/*==CALC==*/", "/*== calc.js (embedded by build.py) ==*/\n" + calc, 1).replace("__AUTHOR_NAME__", AUTHOR_NAME)


def check_author_name() -> None:
    # README / LICENSE の表示名が AUTHOR_NAME と一致し、実名が残っていないことを確認する
    for name in ("README.md", "LICENSE"):
        text = read(ROOT / name)
        if AUTHOR_NAME not in text:
            raise SystemExit(f"[build] ERROR: {name} に AUTHOR_NAME ({AUTHOR_NAME}) がありません")
    # 禁止語(実名など)は git 管理外の build.local.json から読む(リポジトリに実名を残さないため)
    forbidden = []
    local = ROOT / "build.local.json"
    if local.exists():
        try:
            forbidden = [w for w in json.loads(local.read_text(encoding="utf-8")).get("forbidden", []) if w]
        except Exception as e:  # noqa: BLE001
            raise SystemExit(f"[build] ERROR: build.local.json を読めません: {e}")
    else:
        print("[build] WARN: 実名チェックをスキップ(build.local.json なし)", file=sys.stderr)
    targets = list(SRC.glob("*")) + list((ROOT / "docs").glob("*.md")) + list((ROOT / "tests").glob("*.mjs")) + [ROOT / "README.md", ROOT / "LICENSE", ROOT / "SECURITY.md", ROOT / "index.html", ROOT / "build.py", GAS / "Code.gs"]
    for p in targets:
        text = read(p)
        for w in forbidden:
            if w in text:
                raise SystemExit(f"[build] ERROR: 禁止語が残っています: {p}")
        if p.name != "build.py" and ("<正規URL>" in text or "&lt;正規URL&gt;" in text):
            raise SystemExit(f"[build] ERROR: 配布元 URL のプレースホルダ <正規URL> が残っています: {p}")


def main() -> int:
    check_author_name()
    DIST.mkdir(exist_ok=True)
    (DIST / "gas").mkdir(exist_ok=True)
    html = build_html()
    target = DIST / "pta-kaikei.html"
    target.write_text(html, encoding="utf-8")
    print(f"[build] wrote {target} ({target.stat().st_size:,} bytes)")

    index = DIST / "gas" / "Index.html"
    index.write_text(build_gas_index(html), encoding="utf-8")
    print(f"[build] wrote {index} ({index.stat().st_size:,} bytes)")

    code = DIST / "gas" / "Code.gs"
    code.write_text(build_gas_code(), encoding="utf-8")
    print(f"[build] wrote {code} ({code.stat().st_size:,} bytes)")

    manifest = DIST / "gas" / "appsscript.json"
    manifest.write_text(read(GAS / "appsscript.json"), encoding="utf-8")
    print(f"[build] wrote {manifest}")
    write_hashes()
    return 0


# ---------- 配布物のハッシュ(SHA-256)と README / index.html の自動差し替え ----------
def _version() -> str:
    m = re.search(r"const APP_VERSION = '([^']+)'", read(SRC / "calc.js"))
    return m.group(1) if m else "?"


def _replace_block(text: str, tag: str, value: str, path: Path) -> str:
    pat = re.compile(rf"(<!--{tag}:start-->)(.*?)(<!--{tag}:end-->)", re.S)
    if not pat.search(text):
        raise SystemExit(f"[build] ERROR: {path} に <!--{tag}:start--> … <!--{tag}:end--> がありません")
    return pat.sub(lambda m: m.group(1) + value + m.group(3), text, count=1)


def write_hashes() -> None:
    files = [DIST / "pta-kaikei.html", DIST / "gas" / "Index.html", DIST / "gas" / "Code.gs", DIST / "gas" / "appsscript.json"]
    sums = {f: hashlib.sha256(f.read_bytes()).hexdigest() for f in files}
    lines = [f"{h}  {f.relative_to(DIST).as_posix()}" for f, h in sums.items()]
    (DIST / "SHA256SUMS.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"[build] wrote {DIST / 'SHA256SUMS.txt'}")
    main_hash = sums[DIST / "pta-kaikei.html"]
    ver = _version()
    today = datetime.date.today().isoformat()
    # index.html(GitHub Pages のダウンロード導線)
    idx = ROOT / "index.html"
    t = read(idx)
    t2 = _replace_block(t, "SHA256", main_hash, idx)
    t2 = _replace_block(t2, "VERSION", ver, idx)
    t2 = _replace_block(t2, "DATE", today, idx)
    t2 = _replace_block(t2, "AUTHOR", AUTHOR_NAME, idx)
    if t2 != t:
        idx.write_text(t2, encoding="utf-8")
        print(f"[build] updated {idx} (SHA-256 / version / date)")
    # README の「配布物のハッシュ」節
    rd = ROOT / "README.md"
    r = read(rd)
    block = (f"- 版: {ver}(ビルド日 {today})\n"
             f"- `pta-kaikei.html` の SHA-256: `{main_hash}`\n"
             f"- 全ファイル分は配布物の `dist/SHA256SUMS.txt` にあります。")
    r2 = _replace_block(r, "HASHES", "\n" + block + "\n", rd)
    if r2 != r:
        rd.write_text(r2, encoding="utf-8")
        print(f"[build] updated {rd} (配布物のハッシュ)")
    # 差し替え後に食い違いが残っていればビルド失敗
    for pth in (idx, rd):
        if main_hash not in read(pth):
            raise SystemExit(f"[build] ERROR: {pth} の SHA-256 が配布物と一致しません")
    print(f"[build] SHA-256 pta-kaikei.html = {main_hash}")


if __name__ == "__main__":
    sys.exit(main())
