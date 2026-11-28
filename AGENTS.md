# ツリー報告🌲 — AIへの地図

写真を撮る／選ぶ → 撮影位置つきで一覧表示する、iPhone向けの個人用アプリ。位置の正確さが最優先。

## 作業前に読む順番
1. この AGENTS.md
2. `progress.md`（前回どこまで進んだか・次にやること）
3. `tasks.json`（タスクの一覧と状態）
4. 必要な docs/（下の表）

## ファイルの役割
| ファイル | 役割 | いつ読む |
|---|---|---|
| `docs/mission.md` | 何を作るか・誰のためか・仮定 | 最初／迷ったとき |
| `docs/requirements.md` | **正本**（機能と位置精度の要件） | 実装・検品の前 |
| `docs/voice.md` | 画面の言葉・見た目のルール | 画面を作るとき |
| `docs/safety.md` | 人の承認が必要な操作・禁止事項 | 毎回 |
| `docs/lessons.md` | うまくいった／失敗した記録 | 作業の前後 |
| `evals/acceptance.md` | 合格条件と確かめ方 | 検品のとき |
| `index.html` `styles.css` `src/` `sw.js` | アプリ本体 | 実装のとき |
| `tests/` | 自動テスト（`npm test`）と検品用ページ harness.html | 検品のとき |

## 最重要ルール
- タスクを消さない。完成条件（`evals/acceptance.md` と tasks.json の `task` 文）を人の承認なしに書き換えない。
- `passes: true` にできるのは評価役だけ。`evidence` が空なら true にしない。
- 1タスク終わるごとに `progress.md` を更新し、git で commit する。
- 公開・削除・外部送信などは `docs/safety.md` に従い、必ず人に聞く。
- ユーザーへの返答は日本語で、短く（要点1〜3行）。
