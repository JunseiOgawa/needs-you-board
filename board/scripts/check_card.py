#!/usr/bin/env python3
"""ボードのカードを検査する。使い方: python check_card.py <カード.md またはフォルダ> ...

書式の誤りと、キーらしき文字列の混入を調べる。ファイルは変更しない。
追加のライブラリは要らない。問題があれば終了コード 1 を返す。
"""
import re
import sys
from pathlib import Path

REQUIRED = ("product", "priority", "status", "next", "from", "created", "checked")
STATUS = ("未着手", "進行中", "レビュー待ち", "完了")
BAD_NAME = set('\\/:*?"<>|#^[]')
DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
SECRETS = {
    "Stripeのキー": r"\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{10,}",
    "Webhookの署名シークレット": r"\bwhsec_[0-9A-Za-z+/=]{10,}",
    "GitHubのトークン": r"\b(?:gh[pousr]_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,})",
    "AIサービスのキー": r"\bsk-[0-9A-Za-z_-]{20,}",
    "AWSのキー": r"\bAKIA[0-9A-Z]{16}\b",
    "Googleのキー": r"\bAIza[0-9A-Za-z_-]{30,}",
    "秘密鍵": r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    "JWT": r"\beyJ[0-9A-Za-z_-]{10,}\.eyJ[0-9A-Za-z_-]{10,}\.",
    "接続文字列のパスワード": r"\b[a-z][a-z0-9+]*://[^\s:/@<〈]+:[^\s@<〈*]+@",
}


def check(path):
    errors = []
    try:
        text = path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError) as e:
        return [f"UTF-8で読めない: {e}"]
    if BAD_NAME & set(path.name):
        errors.append("ファイル名に使えない記号がある")
    m = re.match(r"---\r?\n(.*?)\r?\n---\r?\n", text, re.S)
    if not m:
        errors.append("先頭のプロパティ（--- で囲む部分）がない")
    else:
        props = {}
        for line in m.group(1).splitlines():
            kv = re.match(r"([^\s:#-][^:]*):\s*(.*)$", line)
            if kv:
                props[kv.group(1).strip()] = kv.group(2).strip()
        for key in REQUIRED:
            if not props.get(key, "").strip("\"' "):
                errors.append(f"{key} がない、または空")
        if props.get("priority") and props["priority"] not in ("1", "2", "3"):
            errors.append("priority は 1・2・3 の数字だけ")
        if props.get("status") and props["status"].strip("\"'") not in STATUS:
            errors.append("status は " + " / ".join(STATUS) + " のどれか")
        for key in ("created", "checked"):
            if props.get(key) and not DATE.fullmatch(props[key]):
                errors.append(f"{key} は YYYY-MM-DD")
    if re.search(r"〈[^〉]*〉", text):
        errors.append("ひな形の〈 〉が残っている")
    if text.count("```") % 2:
        errors.append("``` の数が合わない")
    for name, pattern in SECRETS.items():
        for hit in re.finditer(pattern, text):
            line = text.count("\n", 0, hit.start()) + 1
            errors.append(f"{line}行目に{name}らしき値がある。すぐ消す")
    return errors


def main(args):
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    if not args:
        print(__doc__, file=sys.stderr)
        return 2
    cards = []
    for a in map(Path, args):
        cards += sorted(a.glob("*.md")) if a.is_dir() else [a]
    bad = 0
    for card in cards:
        errors = check(card)
        bad += bool(errors)
        print(("NG " if errors else "OK ") + card.name)
        for e in errors:
            print("   - " + e)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
