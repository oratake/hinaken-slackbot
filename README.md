# Slack Bot (TypeScript + Slack Bolt)

GAS 製 Slack ボットを TypeScript + Slack Bolt SDK (Socket Mode) で再実装したモノレポ。
管理用 Web UI（Hono + React）と SQLite（drizzle-orm + better-sqlite3）を含む。

## 構成

| パッケージ | 説明 |
|---|---|
| `apps/bot` | Slack ボット本体（Bolt Socket Mode、dispatcher、3 メソッド） |
| `apps/admin` | 管理 API（Hono）+ React SPA（channels / methods / settings） |
| `packages/db` | SQLite スキーマ・リポジトリ・マイグレーション |
| `packages/shared` | 共通型定義 |

## 前提

- Node.js >= 24
- pnpm >= 10
- Slack App（Socket Mode 有効化済み、Bot Token / App-Level Token 取得済み）

## セットアップ

```bash
pnpm install
cp .env.example .env
```

`.env` を編集して以下を設定:

| 変数 | 説明 |
|---|---|
| `SLACK_BOT_TOKEN` | `xoxb-...`（Slack App → OAuth & Permissions → OAuth Tokens） |
| `SLACK_APP_TOKEN` | `xapp-...`（Slack App → Basic Information → App-Level Tokens） |
| `SLACK_CLIENT_ID` | 管理 UI の Slack ログイン（OpenID Connect）用 Client ID |
| `SLACK_CLIENT_SECRET` | 同 Client Secret（App-Levels Tokens ではなく App 本体の Basic Information から） |
| `SLACK_WORKSPACE_ID` | ログインを許可するワークスペース ID（`T...`）。このワークスペースのメンバーのみ管理 UI にログイン可 |
| `SLACK_REDIRECT_URI` | 省略可。Slack App → Basic Information → Redirect URLs に登録するコールバック URL（例: `https://admin.<your-domain>/auth/slack/callback`）。未設定時はリクエストから導出 |
| `ADMIN_SESSION_SECRET` | 管理 UI セッション Cookie の署名鍵（`openssl rand -hex 32` で生成）。未設定だと起動時にエラー |
| `DB_PATH` | **絶対パス**で指定（ローカル開発用。Docker では compose が `/data/slackbot.sqlite` で上書き） |
| `NOTIFY_CHANNEL_ID` | 通知先チャンネル ID（`C...`）。DB に値がなければ、この値をフォールバックとして使用 |

> **DB_PATH は絶対パスで指定してください。**
> 相対パス（`./slackbot.sqlite`）は各パッケージの cwd（`apps/bot`、`apps/admin`）に対して解決されるため、bot と admin で別々のファイルが作成され、管理 UI での変更が bot に反映されません。
> 例: `DB_PATH=/Users/<you>/repos/slack-bot/slackbot.sqlite`

## ローカル開発手順

```bash
# 1. 依存関係のインストール
pnpm install

# 2. 環境変数の設定
cp .env.example .env
#    → .env を編集（上記の変数を入力）

# 3. DB マイグレーション実行
pnpm db:migrate

#    （任意）ダッシュボード確認用のデモデータを投入。入れ直すときは --reset
pnpm db:seed

# 4. bot を起動（別ターミナルで 5 を起動）
pnpm dev:bot

# 5. 管理 UI を起動（http://127.0.0.1:3000）
pnpm dev:admin
```

### 動作確認

1. Slack の対象チャンネルで `/invite @SlackBotHinaken`
2. チャンネルで以下を入力:
   - `デデデ3` → デデデ 3 連ガチャ
   - `2D6` → 2 個の 6 面サイコロ
   - `10 to HEX` → 10 を 16 進数に変換
3. 管理 UI（`http://127.0.0.1:3000`）で **Slack ログイン**（指定ワークスペースのメンバーのみ可）後、channels / methods / settings を確認・変更

### Slack ログイン（管理 UI 認証）の設定

管理 UI は [Slack OpenID Connect（Sign in with Slack）](https://docs.slack.dev/authentication/sign-in-with-slack/) による認証のみを使用します。
Cloudflare Access は不要です（既存の Access ポリシーは削除 / 無効化してください）。

1. [api.slack.com/apps](https://api.slack.com/apps) で対象 App を開く
2. 左サイドバーの **OAuth & Permissions** → **Redirect URLs** に
   `https://<管理UIのホスト>/auth/slack/callback` を追加
   （ローカル開発用に `http://127.0.0.1:3000/auth/slack/callback` も追加しておくと便利。
   ※ 旧来の認証方式のドキュメントでは Basic Information 配下にあると記載されているが、
   現在の管理画面では OAuth & Permissions セクションにある）
3. **Basic Information** → **App Credentials** の Client ID / Client Secret を
   `.env` の `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` に設定
4. ログインを許可するワークスペースの ID（`T...`）を `SLACK_WORKSPACE_ID` に設定
   （Bot Token で `auth.test` を呼んだ時の `team_id` と同じ値です）
5. `ADMIN_SESSION_SECRET` を `openssl rand -hex 32` で生成して `.env` に設定

ログイン時のワークスペース所属チェックは、Slack から返る id_token の
`https://slack.com/team_id` クレームと `SLACK_WORKSPACE_ID` の一致で行われます。
対象ワークスペースのメンバーでないユーザーは 403 でログイン拒否されます。

## Docker での起動（ローカル / Ubuntu サーバー共通）

### 1. Cloudflare Tunnel の設定（リモートアクセスする場合）

1. [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) → **Networks** → **Tunnels** → **Create a tunnel**
2. トンネル名を入力（例: `slackbot-admin`）
3. **Public Hostname** を追加:
   - Subdomain: `admin`（または任意）
   - Domain: 自分のドメイン
   - Service: `http://admin:3000`
4. トンネルトークン（`CLOUDFLARE_TUNNEL_TOKEN`）をコピー
5. `.env` に `CLOUDFLARE_TUNNEL_TOKEN=<トークン>` を設定

> **認証について**: 管理 UI は Slack OpenID Connect（Sign in with Slack）のみ。
> 詳細は上の「Slack ログイン（管理 UI 認証）の設定」を参照。Cloudflare Access は不要。
>
> ただし、次のパスはログインなしで開けます（どれもユーザーのデータを含みません）。
> - `/` と `/docs`: 遊び方（コマンドと賭場のルール）
> - `/assets/*`: 画面の JS / CSS
> - `/api/me`: 未ログインなら `{ "user": null }` を返す
>
> それ以外のページは Slack ログインへ 302 で転送され、`/api/*` は 401 を返します。

### 2. DB マイグレーション（初回のみ）

コンテナ内の SQLite は共有ボリューム（`slackbot-data`）にマウントされます。
初回は bot コンテナが起動する前にマイグレーションを実行してください
（bot は起動時にテーブルが存在することを前提とするため、未マイグレーションだと
クラッシュループになります）。

```bash
# 一時的なコンテナでマイグレーション実行（自動削除）
docker compose run --rm bot pnpm --filter @slackbot/db db:migrate
```

### 3. コンテナ起動

```bash
docker compose up -d --build
```

| コンテナ | 役割 | ポート |
|---|---|---|
| bot | Socket Mode で Slack に接続 | 外部に公開しない |
| admin | 管理 UI（Slack OIDC ログイン） | Docker ネットワーク内（cloudflared がアクセス） |
| cloudflared | Cloudflare Tunnel（外向き接続のみ） | 外部に公開しない |

- SQLite: 共有ボリューム `/data/slackbot.sqlite`
- 管理 UI アクセス: `https://admin.<your-domain>`（Cloudflare Tunnel 経由）

### 4. 確認

```bash
# ログ確認
docker compose logs -f bot
docker compose logs -f admin
docker compose logs -f cloudflared

# admin UI アクセス（Tunnel 経由）
# https://admin.<your-domain> （Slack ログイン）

# 停止
docker compose down
```

## Ubuntu サーバーへのデプロイ

### 前提

- Ubuntu 22.04+ / Docker + Docker Compose 導入済み
- Cloudflare にドメインが接続済み
- Cloudflare Zero Trust でトンネル作成済み（上記「1. Cloudflare Tunnel の設定」）

### 手順

```bash
# 1. リポジトリをクローン
git clone <repo-url> /opt/slackbot
cd /opt/slackbot

# 2. 環境変数を設定
cp .env.example .env
#    → .env を編集（Slack トークン、SLACK_CLIENT_ID / SLACK_CLIENT_SECRET / SLACK_WORKSPACE_ID、
#      ADMIN_SESSION_SECRET、DB_PATH、NOTIFY_CHANNEL_ID、CLOUDFLARE_TUNNEL_TOKEN）

# 3. DB マイグレーション（初回のみ）
docker compose run --rm bot pnpm --filter @slackbot/db db:migrate

# 4. 起動
docker compose up -d --build

# 5. 確認
docker compose logs -f bot
# https://admin.<your-domain> で管理 UI にアクセス
```

### 更新

```bash
cd /opt/slackbot
git pull
docker compose up -d --build
```

### 停止・データ消去

```bash
docker compose down          # 停止（データは保持）
docker compose down -v       # 停止 + SQLite ボリューム削除
```

## テスト

```bash
pnpm test
```

## ビルド

```bash
pnpm build
```
