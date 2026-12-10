# Implementation Plan: ダッシュボードと個人ページ

Design: [2026-12-10-dashboard-user-page-design.md](./2026-12-10-dashboard-user-page-design.md)

## Overview

集計(DB 層)→ API → 画面 → デモデータの順に積む。Issue 1 件に対応する機能なので PR は 1 本にまとめ、コミットを下の段ごとに分ける。

| 段 | 内容 | 依存 |
|---|---|---|
| 1 | `packages/shared` のデモユーザー定義、`packages/db` の `PlayStatsRepository` と `summarizeUser` + テスト | — |
| 2 | admin API(`/api/dashboard`、`/api/users/:userId`、プロフィール解決の共通化) | 1 |
| 3 | SPA(ダッシュボード・個人ページ・遷移元 3 か所・Recharts) | 2 |
| 4 | デモデータ投入スクリプト `pnpm db:seed` とドキュメント | 1 |

段 1 は単独でも既存の挙動を変えない(新しいコードを呼ぶ箇所がまだない)。

## Prerequisites

- [ ] 追加する依存: `recharts`(client)、`vitest`(packages/db の devDependencies。bot と同じ版)
- [ ] 確認用: `.env` の `DB_PATH` に開発 DB、`pnpm db:migrate` 済み、`pnpm db:seed` でデモデータ投入
- [ ] 画面確認は https://127.0.0.1:3443(Caddy 経由、`docs/local-development.md`)

## Implementation Steps

### 段 1: 集計

- [ ] `packages/shared/src/demo.ts`(新規)— `DEMO_USER_PREFIX` / `DEMO_CHANNEL_PREFIX` / `DEMO_USERS`(8 人の ID・仮の名前・遊び方)(~10 分)
- [ ] `packages/db/src/repositories/playStatsRepository.ts`(新規)— 2 テーブルを `UNION ALL` で `Play` にそろえる SQL、KPI・日別件数・大勝負・最近のプレイ・ユーザーの全プレイ(~45 分)
      - 丁半の `delta` を作る `CASE` を誤ると、収支と大勝負がずれる。型では分からないのでテストで固定する
- [ ] `packages/db/src/stats.ts`(新規)— `summarizeUser(plays)`: ゲーム別成績・軍資金推移・勝負のクセ・丁半の傾向(役の回数は実装後に勝負のクセへ置き換え)(~30 分)
      - 貸付をプレイ数や勝率に混ぜると勝率が下がって見える。テストで固定する
- [ ] `packages/db/src/index.ts` — export 追加(~2 分)
- [ ] `packages/db/src/*.test.ts` — マイグレーションを当てたインメモリ DB で検証(~30 分)

### 段 2: API

- [ ] `apps/admin/src/slackProfiles.ts` — `resolveProfiles(token)` を追加。失敗時は空、開発時はデモ名を混ぜる(~15 分)
- [ ] `apps/admin/src/index.ts:99-120` — `/api/ranking` を `resolveProfiles` に置き換え(~5 分)
      - 置き換えで本番の番付表示が変わらないこと(デモ名は production では混ぜない)
- [ ] `apps/admin/src/index.ts` — `/api/dashboard` と `/api/users/:userId`(ID の検証つき)(~30 分)

### 段 3: 画面

- [ ] `apps/admin/client/src/api.ts` — 型と関数を追加(~10 分)
- [ ] `routes/DashboardPage.tsx` / `routes/UserPage.tsx`(新規)(~2 時間)
- [ ] `components/charts.tsx`(新規)— Recharts の積み上げ棒・折れ線。色はトークンに合わせる(~45 分)
- [ ] `App.tsx` — ルート追加、`/` → `/dashboard`(~5 分)
- [ ] `AppShell.tsx:24-29` — ナビにダッシュボード追加。`:155-169` 左下のアバターと名前を `/users/<sub>` へのリンクに(~15 分)
- [ ] `RankingPage.tsx` — 行から個人ページへ(~15 分)
- [ ] `apps/admin/src/index.ts:140` — SPA フォールバックのコメントに新ルートを追記(~2 分)

### 段 4: デモデータ

- [ ] `apps/bot/src/scripts/seedDemo.ts`(新規)— production 拒否、二重投入防止、`--reset`、本物のメソッドで勝負させて `created_at` を書き換え(~1 時間)
      - 条件を誤ると開発 DB の既存行を消す。削除と更新の `WHERE` は必ず接頭辞の条件を含める
- [ ] `apps/bot/package.json` / ルート `package.json` — `seed` / `db:seed` スクリプト(~5 分)
- [ ] `README.md` / `AGENTS.md` / `docs/local-development.md` — コマンド表と手順(~15 分)

## Testing Plan

- 段 1: vitest(丁半の delta、貸付の除外、日別件数の JST 境界、成績の集計)
- 全体: `pnpm lint` / `pnpm test` / `pnpm build`
- 手動: `pnpm db:seed` → 開発 DB の行数確認 → 2 回目の実行が二重投入を拒否 → `--reset` で既存の非デモ行が残ること → Chrome でダッシュボード・個人ページ・遷移元 3 か所・ライト / ダーク・モバイル幅を確認

## Docs to Update

README のコマンド表、AGENTS.md のコマンド表、`docs/local-development.md`(デモデータの手順)。

## Notes

- `GRANT_AMOUNT` は bot 側の定数。丁半の貸付行の delta は `balance_after` から求めるので、定数には依存しない。
