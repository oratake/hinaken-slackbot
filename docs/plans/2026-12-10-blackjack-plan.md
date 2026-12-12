# Implementation Plan: ブラックジャック

Design: [2026-12-10-blackjack-design.md](./2026-12-10-blackjack-design.md) / Issue #17

## Overview

PR は 1 本(`feature/17-blackjack` → `main`)。中身はコミット単位で、壊れにくい順に積む。

| コミット | 内容 | 依存 |
|---|---|---|
| C1 | DB: `blackjack_games` テーブル・マイグレーション 0003・リポジトリ | — |
| C2 | エンジン(純粋関数)+ ユニットテスト | — |
| C3 | Block Kit ビュー | C2 |
| C4 | メソッド(開始・残高照会)+ アクションハンドラ + 登録 + テスト | C1, C3 |
| C5 | docs(manifest の Interactivity、使い方) | C4 |

PR を分けない理由: C1〜C3 だけでは誰も呼ばない死蔵コードになり、レビュー単位として意味が薄い。
チンチロ(#12)も同規模を 1 PR で出している。C1〜C3 はそれ単体で既存挙動を変えない。

## Prerequisites

- [ ] 追加の依存パッケージなし
- [ ] `pnpm install` 済み(main で `pnpm-lock.yaml` が更新されているため再実行)
- [ ] マイグレーション確認用に、既存データ入り DB のコピー(`pnpm db:seed` で作ったローカル DB を複製)を用意
- [ ] 実機確認には開発用 Slack App の Interactivity 有効化が必要(ユーザー作業)

## Implementation Steps

### C1: DB

- [ ] `packages/db/src/schema.ts` — `blackjackGames` テーブルと `BlackjackGameRow` 型を追加。`user_id WHERE status='playing'` の部分ユニークインデックス (~15 min)
- [ ] `packages/db/src/migrations/0003_blackjack_games.sql` — CREATE TABLE / CREATE UNIQUE INDEX(`IF NOT EXISTS`、`--> statement-breakpoint` 区切り)(~10 min)
- [ ] `packages/db/src/migrations/meta/_journal.json` — idx 3 を追加、`when` は 0002 の値より大きくする (~5 min)
      - 漏れると `db:migrate` が 0003 を適用せず、本番で「no such table」になる
      - 型では捕まらない。空 DB と既存 DB への `db:migrate` 実行で確認
- [ ] `packages/db/src/migrations/meta/0003_snapshot.json` — 0002 を複製してテーブル追加(既存の慣例に合わせる)(~10 min)
- [ ] `packages/db/src/repositories/blackjackGameRepository.ts` — `create` / `findPlaying(userId)` / `get(id)` / `save(...)`。JSON カラムのシリアライズはここに閉じ込める (~30 min)
- [ ] `packages/db/src/index.ts` — export 追加 (~1 min)

### C2: エンジン `apps/bot/src/methods/blackjack/engine.ts`

- [ ] カード型・6 デッキのシュー生成・シャッフル(乱数関数を引数で注入)(~20 min)
- [ ] `handValue(cards)` → `{ total, soft }`、`isBlackjack` (~15 min)
- [ ] 状態型 `GameState`(shoe / dealer / hands / activeHand / phase)と `startGame(bet, rng)`(ピーク・ナチュラル BJ の即決着を含む)(~40 min)
- [ ] `legalActions(state, availableBalance)` — ダブルは 2 枚かつ残高 ≥ bet、スプリットは同点数・4 ハンド未満・A の再スプリット不可・残高 ≥ bet (~30 min)
      - 残高判定が漏れると保留額が残高を超え、残高がマイナスになる
      - 型では捕まらない。テストで「残高不足でダブル/スプリットが出ない」を固定し、適用側でも再検証する
- [ ] `applyAction(state, action)` — ヒット / スタンド / ダブル / スプリット、次ハンドへの遷移、A スプリットの自動スタンド、全ハンド終了でディーラー進行(S17)(~60 min)
- [ ] `settle(state)` — ハンドごとの払い戻し額(BJ は floor(bet*1.5))(~20 min)
- [ ] `engine.test.ts` — 設計書のルール一式(固定したシューで決定的に)(~60 min)

### C3: ビュー `apps/bot/src/methods/blackjack/view.ts`

- [ ] 状態 → `{ text, blocks }`。伏せ札、▶ マーカー、合法手ボタン(`action_id: blackjack:<action>`、`value: <gameId>:<seq>`)、決着時の結果行 (~40 min)

### C4: メソッドとアクション `apps/bot/src/methods/blackjack/index.ts`

- [ ] `blackjackMethod: BotMethod` — `ブラックジャック|BJ` の開始・軍資金照会。トランザクション内で残高差し引き + 卓作成、外で `chat.postMessage` し `message_ts` を保存。進行中なら `chat.getPermalink` を返す (~45 min)
      - `message_ts` 保存前に投稿が失敗した場合は、卓と保留金を戻す(投稿失敗で金が消えないように)
- [ ] `handleBlackjackAction(body, client, db)` — 持ち主・status・seq 検証 → `applyAction` → 決着なら精算・残高反映・貸付 → `chat.update`。他人は `chat.postEphemeral` (~60 min)
      - seq 検証漏れは二重押しで 2 枚引く / 二重精算になる。型では捕まらないのでテストで固定
- [ ] `apps/bot/src/methods/index.ts:9` — `blackjackMethod` を `helpMethod` の前に追加 (~1 min)
- [ ] `packages/shared/src/types.ts:26-37` — `MethodId` / `METHOD_IDS` / `METHOD_LABELS` に `blackjack` (~2 min)
      - `METHOD_IDS` 漏れは `seed()` で DB 行ができず、dispatcher が無効扱いして一切反応しない。`METHOD_LABELS` は Record なので型で捕まるが、`METHOD_IDS` は捕まらない
- [ ] `apps/bot/src/index.ts:37` 付近 — `app.action(/^blackjack:/, …)` を登録し、`ack()` 後にハンドラへ (~10 min)
- [ ] `blackjack.test.ts` — 開始・残高不足・進行中重複・他人操作・古い seq・決着時の貸付 (~60 min)

### C5: docs

- [ ] `docs/local-development.md:74-80` — manifest に `"interactivity": { "is_enabled": true }`、用途表に 1 行 (~10 min)

## Testing Plan

- `pnpm test` / `pnpm lint`
- マイグレーション: 空 DB と既存データ入り DB のコピーの両方に `pnpm db:migrate` を当て、既存テーブルの行数が変わらないことと `blackjack_games` ができることを確認
- 実機: 開発用 App で Interactivity を有効にし `pnpm dev:bot`。ヒット・スタンド・ダブル・スプリット・他人のボタン押下を確認(ユーザーの環境が必要)

## Docs to Update

- `docs/local-development.md`(manifest)

## Notes

- 管理画面のダッシュボード(#19)は丁半・チンチロの履歴だけを集計する。ブラックジャックの収支は軍資金残高には反映されるが、ダッシュボードの勝負数・推移には出ない(Issue でスコープ外)。後続 Issue 候補
- 本番 App の Interactivity 有効化はデプロイ前のユーザー作業
