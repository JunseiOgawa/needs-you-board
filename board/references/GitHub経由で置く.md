# GitHub経由で置く

置き場所のフォルダに届かない環境（クラウドのセッション、別のマシン、チャット型のAI）から、カードを読み書きする手順。

- リポジトリ、フォルダ、ブランチ: 共通の指示の「ボード」の項か、リポジトリの README に書かれたもの。どちらにもなければ聞く
- 書き方が指定されていれば、それを使う。置き場所のリポジトリの `AGENTS.md` / `CLAUDE.md` にある Git のルールも守る
- 触ってよい場所: カードのフォルダだけ。同じリポジトリに個人のメモが入っていることがあるので、ほかは読まない

PC で置き場所のフォルダに届くときは、この手順を使わない。同じカードをファイルと GitHub の両方から書くと、Obsidian Git の同期でぶつかる。

## 使う道具の選び方

指定がなければ、上から順に使えるものを1つ選ぶ。

1. `git`（リポジトリをもう clone してある、または clone と push ができる）
2. `gh`（`gh auth status` が通る）
3. GitHub MCP
4. 自分の環境に元からある GitHub 連携

クラウドの環境には、`gh api` での読み取りはできても、書き込みは 403 で断るものがある（Claude のクラウドのセッションがそう。2026-12-17 に確認）。案内が `git push` を使うように言っていれば、`git` に切り替える。権限がないと断られたときは、別の道を試さずにユーザーへ伝える。

どれもなければ、カードの全文をチャットに出して、保存先のパスを伝える。トークンをチャットで聞かない。

## git で書く

1. 作業中のリポジトリの外に `git clone --depth 1` する。もう clone してあれば `git pull --rebase`。
2. カードのフォルダのファイルを作る・直す。
3. そのカードだけを commit し、もう一度 `git pull --rebase` してから push する。force push はしない。

## gh で書く

一覧を見て、同じプロダクト・同じ目的の未完了カードを探す。

```bash
R=<owner/repo>; D=<カードのフォルダ。例 ボード/カード>; B=<ブランチ。例 main>
gh api "repos/$R/contents/$D" -q '.[].name'
gh api "repos/$R/contents/$D/<カード名>.md" -H "Accept: application/vnd.github.raw"
```

新しく作る。

```bash
gh api -X PUT "repos/$R/contents/$D/<カード名>.md" \
  -f message="ボード: <カード名> を追加" -f branch="$B" \
  -f content="$(base64 < card.md | tr -d '\n')"
```

すでにあるカードを更新するときは、先に `sha` を取り、読んだ直後の内容に追記してから送る。

```bash
SHA=$(gh api "repos/$R/contents/$D/<カード名>.md" -q .sha)
gh api -X PUT "repos/$R/contents/$D/<カード名>.md" \
  -f message="ボード: <カード名> を更新" -f branch="$B" -f sha="$SHA" \
  -f content="$(base64 < card.md | tr -d '\n')"
```

- カード名に空白があるときは `%20` にする。
- Windows の PowerShell では、`[Convert]::ToBase64String([IO.File]::ReadAllBytes("card.md"))` で base64 にする。

## GitHub MCP で書く

- 読む: `get_file_contents`
- 書く: `create_or_update_file`（`branch` は指定のブランチ。更新のときは、読んだときの `sha` を付ける）
- `delete_file` や、複数のファイルをまとめて書く道具は使わない。

## 共通の決まり

- カードは1枚ずつ、続けて順番に書く。同時に送らない。
- `sha` が合わない、409 が返るなどで断られたら、誰かが先に更新している。読み直して、その内容に自分の追記を足してから、もう一度だけ送る。`sha` を外したり、別名で作り直したりしない。
- 書いたあとに読み直し、日本語が化けていないか確かめる。
- PC の Obsidian には、Obsidian Git が次に取り込んだときに出る。
