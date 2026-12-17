# needs-you-board

AIエージェントが、**自分（人間）にしかできない作業**を1か所に積んでいくボード。Stripe や Cloudflare の設定、環境変数の登録、ログイン、レビューなどを、優先度順の縦1列で片づける。

- **Obsidian プラグイン「自分の番」**: 左右のサイドバーか下に出す一覧。カードを開くと手順が読め、チェック、質問、完了がその場でできる。
- **`board` スキル**: Claude Code、Codex、pi など、`SKILL.md` を読めるエージェントがカードを置くための決まり。
- カードは「プロダクト＋目的」で1枚の Markdown。どのリポジトリで作業していても、同じ場所に置かれる。

## 入れ方・更新

ふだん作業しているフォルダのまま、エージェントにこのリポジトリのURLだけを貼る。足りないことだけ聞かれ、変更内容を確認してから設定が入る。もう一度貼ると、版の確認と更新になる。

## このURLだけを貼られたエージェントへ

ほかに指示がなければ、**セットアップか更新の依頼**と受け取り、[board/SETUP.md](board/SETUP.md) を「1. まず状態を見る」から進める。すでに入っていて最新なら、そう伝えて終わる。このリポジトリの中や、ユーザーが今いるリポジトリにはカードを置かない。

## 中身

| ファイル | 役割 |
|---|---|
| `board/SETUP.md` | セットアップ、更新、状態の確認 |
| `board/SKILL.md`、`board/references/` | カードを置く基準、ひな形、GitHub 経由の手順 |
| `board/scripts/check_card.py` | 書式と、キーの混入の検査 |
| `main.js`、`manifest.json`、`styles.css` | Obsidian に入れるプラグイン本体 |
| `src/` | プラグインのソース。`npm install` のあと `npm run build` で `main.js` を作る |

「質問する」は [Agent Client](https://community.obsidian.md/plugins/agent-client) プラグインを使う。試作中で、Obsidian の実機と Windows での動作は、まだ確認できていない。
