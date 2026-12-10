# AGENTS.md

このリポジトリで作業する人間・AI エージェント向けの作業規範。

## Git 開発フロー(基本)

すべての作業は以下のフローで行う。

1. **Issue を先に立てる**
   - 作業範囲・目的を GitHub Issue に定義してから着手する。
2. **feature ブランチを切る**(`main` から)
   - 命名: `feature/<Issue番号>-<説明>`(説明は kebab-case)
     - 例: `feature/21-hoge-piyo`
   - hotfix の場合: `hotfix/<説明>`(Issue 番号は問わない)
     - 例: `hotfix/fix-login-redirect`
3. **feature ブランチ上で開発・コミットする**
4. **push は PR の時のみ**
   - 仕上がり途中(WIP)のコミットを GitHub に push しない。
   - レビュー出せる状態になってから、初回 push と PR 作成を同時に行う。
   - 理由: コミット履歴内に secret(トークンや `.env` の中身など)が紛れ込んだまま
     push してしまうと、履歴の書き換えと鍵のローテーションなど復旧作業が厄介になるため。
   - push 前の自己チェック:
     - `git diff origin/main...HEAD` / `git log -p origin/main..HEAD` で secret がないか確認
     - `.env` 等のシークレットファイルがコミットされていないか確認
       (`.gitignore` 済みだが二重確認すること)
5. **PR を `main` に向けて作成し、merge をもって完了**
   - PR 本文に `Closes #<Issue番号>` と書くと、merge 時に Issue が自動で close される。
   - merge 後、feature / hotfix ブランチは削除する。

## 注意事項

- `main` は protected branch: **直接 push 不可・PR 必須**(admin も対象、force-push 無効)。
  したがって `main` への直接 push は技術的にもできない。
- hotfix も通常フローと同じく PR 経由で行う(`main` への直接 push は不可)。
- シークレットはコミットしない。`.env` は `.gitignore` 済み。
  値の例示が必要なら `.env.example` にプレースホルダ(`xoxb-...` 等)を書く。

## 開発でよく使うコマンド

| コマンド | 説明 |
|---|---|
| `pnpm install` | 依存関係のインストール |
| `pnpm db:migrate` | SQLite マイグレーション実行 |
| `pnpm db:seed` | 開発 DB にデモデータを投入（`-- --reset` で入れ直し。production では動かない） |
| `pnpm dev:bot` | ボット起動(Socket Mode) |
| `pnpm dev:admin` | 管理 UI 起動(API :3000 + Vite :5173) |
| `pnpm build` / `pnpm test` / `pnpm lint` | 全パッケージのビルド / テスト / 型チェック |
| `docker compose up -d --build` | Docker で起動(本番同等環境) |

詳細なセットアップ・デプロイ手順は [README.md](README.md) 参照。