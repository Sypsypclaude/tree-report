---
name: tree-report-dev
description: ツリー報告🌲の開発を1タスク進めるときの手順。「ツリー報告の続き」「次のタスク」と言われたら使う。
---
1. AGENTS.md → progress.md → tasks.json を読み、dependencies が終わっている一番若い todo を選ぶ。
2. status を in_progress にし、変えるファイルを backup/ にコピー。
3. 実行役として作業（docs/requirements.md が正本）。
4. 評価役として evals/acceptance.md の該当項目を証拠つきで確認し、evidence/ に保存。合格なら passes:true。
5. status を done、progress.md と docs/lessons.md を更新。
6. ユーザーへ日本語1〜3行で報告。承認が必要な操作（docs/safety.md）は実行せず聞く。
