import type { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { sign, verify, verifyWithJwks } from "hono/jwt";
import { randomBytes } from "node:crypto";
import type { Config } from "./config.js";

// Slack OpenID Connect ("Sign in with Slack") endpoints.
// https://slack.com/.well-known/openid-configuration
const AUTHORIZE_URL = "https://slack.com/openid/connect/authorize";
const TOKEN_URL = "https://slack.com/api/openid.connect.token";
const JWKS_URI = "https://slack.com/openid/connect/keys";
const ISSUER = "https://slack.com";

const SESSION_COOKIE = "admin_session";
const OAUTH_COOKIE = "slack_oauth_state";
const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days
const OAUTH_MAX_AGE = 10 * 60; // 10 minutes

export interface SessionUser {
  sub: string; // Slack user ID (U...)
  email?: string;
  name?: string;
  picture?: string; // Slack のプロフィール画像 URL(この項目追加前に発行されたセッションには無い)
  exp: number;
}

function isSecureRequest(c: { req: { header: (n: string) => string | undefined } }): boolean {
  return c.req.header("x-forwarded-proto") === "https";
}

function redirectUri(c: { req: { url: string; header: (n: string) => string | undefined } }, config: Config): string {
  if (config.slackRedirectUri) return config.slackRedirectUri;
  const proto = c.req.header("x-forwarded-proto") ?? (isSecureRequest(c) ? "https" : "http");
  const host = c.req.header("x-forwarded-host") ?? c.req.header("host") ?? "";
  return `${proto}://${host}/auth/slack/callback`;
}

function errorPage(c: any, status: number, message: string) {
  return c.html(
    `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>ログインエラー</title></head>
     <body style="font-family:sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem">
     <h1>ログインに失敗しました</h1><p>${message}</p>
     <p><a href="/">トップへ戻る</a></p></body></html>`,
    status
  );
}

export function registerAuthRoutes(app: Hono, config: Config): void {
  // Start Slack OIDC login
  app.get("/auth/slack/login", async (c) => {
    const state = randomBytes(16).toString("hex");
    const nonce = randomBytes(16).toString("hex");
    // Keep state+nonce server-side in a short-lived signed cookie (CSRF / nonce check).
    const cookieToken = await sign(
      { state, nonce, exp: Math.floor(Date.now() / 1000) + OAUTH_MAX_AGE },
      config.sessionSecret
    );
    setCookie(c, OAUTH_COOKIE, cookieToken, {
      httpOnly: true,
      // Secure かどうかは NODE_ENV ではなく实际のリクエストスキーマで判断する。
      // (Cloudflare 経由なら https → Secure、ローカルの http://127.0.0.1 開発ではフラットなし。
      //  http のページで Secure Cookie を扱うとブラウザにより拒否され、コールバックで
      //  state Cookie が失われるため)
      secure: isSecureRequest(c),
      sameSite: "Lax",
      path: "/",
      maxAge: OAUTH_MAX_AGE,
    });
    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set("client_id", config.slackClientId);
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", redirectUri(c, config));
    url.searchParams.set("state", state);
    url.searchParams.set("nonce", nonce);
    return c.redirect(url.toString());
  });

  // OAuth callback: exchange code, verify id_token, enforce workspace membership
  app.get("/auth/slack/callback", async (c) => {
    const code = c.req.query("code");
    const state = c.req.query("state");
    if (!code || !state) return errorPage(c, 400, "code / state が不足しています。");
    if (c.req.query("error")) {
      return errorPage(c, 403, `Slack による認証が拒否されました: ${c.req.query("error")}`);
    }

    // Verify the signed oauth_state cookie (state match + nonce recovery)
    const oauthCookie = getCookie(c, OAUTH_COOKIE);
    deleteCookie(c, OAUTH_COOKIE, { path: "/" });
    if (!oauthCookie) return errorPage(c, 400, "認証状態Cookieがありません。再度ログインしてください。");
    let oauthState: { state?: string; nonce?: string };
    try {
      oauthState = (await verify(oauthCookie, config.sessionSecret, "HS256")) as typeof oauthState;
    } catch {
      return errorPage(c, 400, "認証状態の検証に失敗しました。再度ログインしてください。");
    }
    if (!oauthState.state || oauthState.state !== state) {
      return errorPage(c, 400, "state が一致しません(CSRF Protection)。再度ログインしてください。");
    }

    // Exchange authorization code for tokens
    let tokenJson: any;
    try {
      const res = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: config.slackClientId,
          client_secret: config.slackClientSecret,
          redirect_uri: redirectUri(c, config),
          grant_type: "authorization_code",
        }).toString(),
      });
      tokenJson = await res.json();
    } catch (e) {
      return errorPage(c, 502, `トークン取得に失敗しました: ${String(e)}`);
    }
    if (!tokenJson.ok || !tokenJson.id_token) {
      return errorPage(c, 502, `トークン取得に失敗しました: ${tokenJson.error ?? "unknown"}`);
    }

    // Verify id_token signature (RS256 via Slack JWKS), issuer, audience, expiry, nonce
    let payload: any;
    try {
      payload = await verifyWithJwks(tokenJson.id_token, {
        jwks_uri: JWKS_URI,
        verification: { iss: ISSUER, aud: config.slackClientId },
        allowedAlgorithms: ["RS256"],
      });
    } catch {
      return errorPage(c, 401, "id_token の検証に失敗しました。");
    }
    if (payload.nonce !== oauthState.nonce) {
      return errorPage(c, 400, "nonce が一致しません。再度ログインしてください。");
    }

    // Enforce workspace membership: only users of the configured workspace may log in
    const teamId = payload["https://slack.com/team_id"];
    if (!teamId || teamId !== config.slackWorkspaceId) {
      return errorPage(
        c,
        403,
        "このアカウントは許可されたワークスペースのメンバーではありません。管理者にお問い合わせください。"
      );
    }

    // Establish admin session cookie
    const sessionToken = await sign(
      {
        sub: payload.sub,
        email: payload.email,
        name: payload.name,
        // img の src に入れるので https の URL だけを受け付ける
        picture:
          typeof payload.picture === "string" && payload.picture.startsWith("https://")
            ? payload.picture
            : undefined,
        exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE,
      },
      config.sessionSecret
    );
    setCookie(c, SESSION_COOKIE, sessionToken, {
      httpOnly: true,
      secure: isSecureRequest(c),
      sameSite: "Lax",
      path: "/",
      maxAge: SESSION_MAX_AGE,
    });
    return c.redirect("/");
  });

  app.get("/auth/logout", (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.redirect("/");
  });

  // Current session user (used by the SPA header)
  app.get("/api/me", (c) => {
    const user = (c as any).get("user") as SessionUser | undefined;
    return c.json({ user: user ?? null });
  });
}

/**
 * ログインなしで開けるパス。どれもユーザーのデータを含まない。
 * - `/` と `/docs`: 遊び方(公開ドキュメント)。SPA の index.html を返す
 * - `/assets/*`: Vite が出力する JS / CSS(ビルド成果物で、データは含まない)
 * - `/api/me`: 未ログインなら `{ user: null }` を返し、SPA がゲスト表示に切り替える
 */
export function isPublicPath(path: string): boolean {
  return path === "/" || path === "/docs" || path.startsWith("/assets/") || path === "/api/me";
}

/**
 * Session auth middleware. Replaces the former basicAuth:
 * - /auth/* routes stay public (login/callback/logout)
 * - isPublicPath のパスは未ログインでも通す(user は未設定のまま)
 * - それ以外の /api/* returns 401 JSON when unauthenticated
 * - everything else redirects to the Slack login flow
 */
export function sessionAuth(config: Config) {
  return async (c: any, next: () => Promise<void>) => {
    if (c.req.path.startsWith("/auth/")) {
      await next();
      return;
    }
    const token = getCookie(c, SESSION_COOKIE);
    let user: SessionUser | null = null;
    if (token) {
      try {
        const payload = (await verify(token, config.sessionSecret, "HS256")) as unknown as SessionUser;
        if (typeof payload.exp === "number" && payload.exp * 1000 > Date.now() && payload.sub) {
          user = payload;
        }
      } catch {
        user = null;
      }
    }
    if (!user) {
      if (token) deleteCookie(c, SESSION_COOKIE, { path: "/" });
      if (isPublicPath(c.req.path)) {
        await next();
        return;
      }
      if (c.req.path.startsWith("/api/")) {
        return c.json({ error: "unauthorized" }, 401);
      }
      return c.redirect("/auth/slack/login");
    }
    (c as any).set("user", user);
    await next();
  };
}