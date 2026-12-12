# ローカル開発環境の構築

ローカルで bot と管理 UI を起動し、管理 UI に Slack ログインするまでの手順。
README の「ローカル開発手順」を補足し、実際に構築したときにつまずいた点をまとめる。

## 全体像

```
ブラウザ ──https──▶ Caddy :3443 ─┬─ /api/*, /auth/* ─▶ admin API (Hono) :3000
                                  └─ それ以外 ─────────▶ Vite :5173 (React SPA)

bot ──Socket Mode (WebSocket)──▶ Slack
```

- Slack の Sign in with Slack（OpenID Connect）は `redirect_uri` に **HTTPS** を要求する。
  `http://127.0.0.1:3000/auth/slack/callback` を Redirect URLs に登録しても
  `invalid redirect_uri` で拒否されるため、ローカルでも HTTPS の入口が必要になる。
- 開発時の admin サーバー（:3000）は API とログイン処理だけを返し、画面は Vite（:5173）が配信する。
  admin が SPA を配信するのは `NODE_ENV=production` のときだけなので、`/` まで :3000 に送るとログイン後に 404 になる。
  そのため Caddy でパスごとに振り分ける（なお :3000 を直接開くと、その前に `invalid redirect_uri` で止まる）。
- admin は `x-forwarded-proto` / `x-forwarded-host` からコールバック URL を組み立てるので、
  Caddy 経由なら `SLACK_REDIRECT_URI` は空のままでよい。

## 前提

- Node.js >= 24、pnpm >= 10
- [mkcert](https://github.com/FiloSottile/mkcert) と [Caddy](https://caddyserver.com/)（macOS なら `brew install mkcert caddy`）

## 1. 依存関係のインストール

```bash
pnpm install
```

`better-sqlite3` に対応 Node.js のビルド済みバイナリがないと、ソースビルドに切り替わる。
その際に `sh: node-gyp: command not found` で失敗した場合は、npm 同梱の node-gyp を PATH に通して再実行する。

```bash
export PATH="$(npm prefix -g)/lib/node_modules/npm/bin/node-gyp-bin:$PATH"
pnpm install
```

## 2. 開発用 Slack App の作成

本番の bot と同じ App のトークンをローカルで使うと、Socket Mode の接続が 2 本になり、
イベントが本番とローカルに振り分けられてしまう。ローカル開発には専用の App を作る。

1. [api.slack.com/apps](https://api.slack.com/apps) → **Create an App** → **Paste a manifest**
2. ワークスペースを選び、次の manifest を貼り付けて作成する（名前は任意）

```json
{
  "display_information": {
    "name": "hinaken-bot-dev",
    "description": "hinaken-slackbot local development"
  },
  "features": {
    "bot_user": { "display_name": "hinaken-bot-dev", "always_online": true }
  },
  "oauth_config": {
    "redirect_urls": ["https://127.0.0.1:3443/auth/slack/callback"],
    "scopes": {
      "bot": [
        "chat:write",
        "chat:write.customize",
        "channels:history",
        "groups:history",
        "channels:read",
        "emoji:read",
        "users:read"
      ]
    }
  },
  "settings": {
    "event_subscriptions": {
      "bot_events": ["message.channels", "message.groups", "channel_created", "emoji_changed"]
    },
    "interactivity": { "is_enabled": true },
    "org_deploy_enabled": false,
    "socket_mode_enabled": true,
    "token_rotation_enabled": false
  }
}
```

各スコープ・イベントの用途:

| 項目 | 用途 |
|---|---|
| `chat:write` | メッセージ投稿 |
| `chat:write.customize` | 返信時の `username` / `icon_url` / `icon_emoji` の指定 |
| `channels:history` / `message.channels` | 公開チャンネルのメッセージ受信 |
| `groups:history` / `message.groups` | 非公開チャンネルのメッセージ受信 |
| `channels:read` / `channel_created` | チャンネル作成の通知 |
| `emoji:read` / `emoji_changed` | スタンプ追加の通知 |
| `users:read` | 管理 UI の長者番付でユーザー名・アイコンを表示 |
| `interactivity` | ブラックジャックの卓のボタン操作（Socket Mode なので Request URL は不要） |

> 作成済みの App には **Interactivity & Shortcuts** で Interactivity を On にする（ブラックジャックのボタンが反応しない場合はここを確認）。

3. **Basic Information** → **App-Level Tokens** → **Generate Token and Scopes** で
   `connections:write` を付けたトークン（`xapp-...`）を発行する
4. **Install App**（または **OAuth & Permissions**）からワークスペースにインストールし、
   **Bot User OAuth Token**（`xoxb-...`）を取得する

## 3. `.env` の作成

```bash
cp .env.example .env
```

| 変数 | 取得元 |
|---|---|
| `SLACK_BOT_TOKEN` | **OAuth & Permissions** → **OAuth Tokens** の Bot User OAuth Token |
| `SLACK_APP_TOKEN` | 手順 2-3 で発行した App-Level Token |
| `SLACK_CLIENT_ID` | **Basic Information** → **App Credentials** の Client ID |
| `SLACK_CLIENT_SECRET` | 同じく Client Secret（**Show** で表示） |
| `SLACK_WORKSPACE_ID` | ワークスペース ID（`T...`）。ブラウザ版 Slack の URL `app.slack.com/client/T.../` か、`auth.test` の `team_id` で確認できる |
| `SLACK_REDIRECT_URI` | 空のままでよい（Caddy 経由ならリクエストから導出される） |
| `ADMIN_SESSION_SECRET` | `openssl rand -hex 32` で生成 |
| `DB_PATH` | SQLite ファイルの**絶対パス**（README 参照） |
| `NOTIFY_CHANNEL_ID` | 省略可。通知先チャンネルの ID（`C...`）。チャンネル詳細ダイアログの最下部で確認できる。`.env.example` のダミー値のままだとチャンネル作成・スタンプ追加の通知が `channel_not_found` で失敗するので、使わない場合は空にする |

## 4. DB マイグレーション

```bash
pnpm db:migrate
```

ダッシュボードや個人ページを中身のある状態で確かめたいときは、デモデータを入れる（任意）。

```bash
pnpm db:seed            # デモユーザー 8 人の、過去 60 日ぶんの丁半・チンチロ
pnpm db:seed -- --reset # デモの行だけを消して入れ直す
```

- デモユーザーの ID は `UDEMO…` で始まり、名前の先頭に「デモ」が付く（production の管理 UI では名前を出さない）
- 読み書きするのは `UDEMO…` の行だけで、実在のユーザーの行には触れない。すでに入っていれば何もしない
- `NODE_ENV=production` と、`DB_PATH` が未設定のときは何もせずに終了する

## 5. ローカル HTTPS の準備（初回のみ）

ローカル CA を OS の信頼ストアに登録する。管理者パスワードを求められる。

```bash
mkcert -install
```

> CA がキーチェーンに入っているだけでは不十分で、信頼設定まで登録されている必要がある。
> Chrome で「プライバシー エラー」が出る場合は `mkcert -install` を再実行する。
> 確認: `security dump-trust-settings -d | grep mkcert`（macOS）

証明書と Caddyfile はリポジトリの外に置く（例: `~/.local/share/hinaken-dev-https/`）。

```bash
mkdir -p ~/.local/share/hinaken-dev-https
cd ~/.local/share/hinaken-dev-https
mkcert -cert-file cert.pem -key-file key.pem 127.0.0.1 localhost
```

同じディレクトリに `Caddyfile` を作成する。

```caddyfile
{
	admin off
	auto_https off
	# IP アドレス宛ての接続では SNI が送られないため、既定の証明書を 127.0.0.1 のものにする
	default_sni 127.0.0.1
}

https://127.0.0.1:3443 {
	tls {$HOME}/.local/share/hinaken-dev-https/cert.pem {$HOME}/.local/share/hinaken-dev-https/key.pem

	# API とログイン処理は admin サーバー、それ以外の画面は Vite へ
	@backend path /api/* /auth/*
	reverse_proxy @backend 127.0.0.1:3000
	# Vite は localhost（IPv6 の ::1）で待ち受けるため 127.0.0.1 ではなく localhost を使う
	reverse_proxy localhost:5173
}
```

## 6. 起動

3 つのターミナルでそれぞれ実行する。

```bash
pnpm dev:bot
pnpm dev:admin
caddy run --config ~/.local/share/hinaken-dev-https/Caddyfile --adapter caddyfile
```

起動できたら次を確認する。

- bot のログに `Slack bot started in Socket Mode` が出る
- ブラウザで **https://127.0.0.1:3443** を開き、Slack ログイン後にチャンネル管理画面が表示される
  （`http://127.0.0.1:3000` や `http://localhost:5173` ではログインできない）
- Slack のチャンネルで `/invite @hinaken-bot-dev` し、管理 UI のチャンネル管理にそのチャンネルを登録してから
  （チャンネル ID `C...` はチャンネル詳細ダイアログの最下部で確認できる）
  `2D6` などを投稿すると bot が反応する

## トラブルシューティング

| 症状 | 原因と対処 |
|---|---|
| `pnpm install` で `node-gyp: command not found` | 手順 1 のとおり npm 同梱の node-gyp を PATH に通す |
| Slack ログインで `invalid redirect_uri` | http の URL でアクセスしている。https://127.0.0.1:3443 から開き、Redirect URLs に `https://127.0.0.1:3443/auth/slack/callback` が登録されているか確認する |
| Chrome で「プライバシー エラー」 | mkcert の CA が信頼されていない。`mkcert -install` を実行し、Chrome を再起動する |
| ログイン後に 404 | :3000 を直接開いている、または Caddy が全リクエストを :3000 に送っている。Caddyfile のパス振り分けを確認する |
| https://127.0.0.1:3443 が 502 | Vite（:5173）が起動していない、または Caddy の転送先が `127.0.0.1:5173` になっている（`localhost:5173` にする） |
| bot がメッセージに反応しない | チャンネルに bot を招待していない、または管理 UI でチャンネルを登録していない。本番と同じ App を使っている場合はイベントが本番側に流れている可能性がある |
