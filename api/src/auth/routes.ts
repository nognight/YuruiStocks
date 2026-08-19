import { Hono } from "hono";
import type { OAuthProvider, AuthEnv } from "./types.js";
import {
  PROVIDER_LABEL,
  isProviderConfigured,
  readProviderConfig
} from "./oauth/providers.js";
import {
  buildAuthorizeUrl,
  exchangeCodeForTokens,
  fetchProfile,
  verifyTelegramWidget
} from "./oauth/oauth.js";
import { findOrCreateUser } from "./store.js";
import {
  createSessionStore,
  readSessionCookie,
  sessionCookieOptions,
  SESSION_COOKIE
} from "./session.js";

const SUPPORTED_PROVIDERS: OAuthProvider[] = [
  "google",
  "apple",
  "wechat",
  "telegram"
];

/** The base URL used to build redirect_uri (override with PUBLIC_BASE_URL). */
function baseUrl(env: Record<string, string | undefined>): string {
  const pub = env.PUBLIC_BASE_URL;
  if (pub) return pub.replace(/\/$/, "");
  return "http://localhost:3001";
}

export function authRoutes(): Hono<{ Bindings: AuthEnv }> {
  const router = new Hono<{ Bindings: AuthEnv }>();

  // The current env as a plain string map (for provider config reads).
  const envMap = (env: AuthEnv) => env as unknown as Record<string, string | undefined>;

  // GET /api/auth/login — lists enabled providers (no session required).
  router.get("/login", (c) => {
    const env = envMap(c.env);
    const providers = SUPPORTED_PROVIDERS.filter((p) =>
      isProviderConfigured(p, env)
    ).map((p) => ({
      provider: p,
      name: PROVIDER_LABEL[p],
      loginUrl: `/api/auth/${p}`
    }));
    return c.json({
      providers,
      message:
        providers.length === 0
          ? "No OAuth providers are configured. Add OAUTH_* env bindings."
          : "Pick a provider to start the OAuth2 login flow."
    });
  });

  // GET /api/auth/me — returns the current session user, if any.
  // Registered before /:provider so "me" isn't treated as a provider name.
  router.get("/me", async (c) => {
    const sessionId = readSessionCookie(c.req.header("cookie"));
    if (!sessionId) return c.json({ authenticated: false, user: null });
    const store = createSessionStore(c.env.DB, c.env.SESSIONS);
    const session = await store.get(sessionId);
    if (!session) return c.json({ authenticated: false, user: null });
    return c.json({ authenticated: true, user: session.user });
  });

  // POST /api/auth/logout — destroys the current session.
  router.post("/logout", async (c) => {
    const sessionId = readSessionCookie(c.req.header("cookie"));
    if (sessionId) {
      const store = createSessionStore(c.env.DB, c.env.SESSIONS);
      await store.destroy(sessionId);
    }
    c.header(
      "Set-Cookie",
      `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
    );
    return c.json({ ok: true });
  });

  // GET /api/auth/:provider — starts the OAuth2 authorization-code flow.
  router.get("/:provider", async (c) => {
    const provider = c.req.param("provider") as OAuthProvider;
    if (!SUPPORTED_PROVIDERS.includes(provider)) {
      return c.json({ error: "Unsupported provider" }, 400);
    }
    const env = envMap(c.env);
    if (!isProviderConfigured(provider, env)) {
      return c.json({ error: `${provider} is not configured` }, 501);
    }
    const config = readProviderConfig(provider, env);
    const state = crypto.randomUUID();
    const redirectUri = `${baseUrl(env)}/api/auth/${provider}/callback`;

    // Remember the state nonce in a short-lived cookie to validate the callback.
    c.header(
      "Set-Cookie",
      `oauth_state=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`
    );
    const url = buildAuthorizeUrl({ provider, config, redirectUri, state });
    return c.json({ url, provider, redirectUri });
  });

  // POST /api/auth/telegram — Telegram login widget callback (signed payload).
  router.post("/telegram", async (c) => {
    const env = envMap(c.env);
    if (!isProviderConfigured("telegram", env)) {
      return c.json({ error: "telegram is not configured" }, 501);
    }
    const config = readProviderConfig("telegram", env);
    const fields = (await c.req.parseBody()) as Record<string, string>;
    try {
      const profile = await verifyTelegramWidget({ config, fields });
      const db = c.env.DB;
      const kv = c.env.SESSIONS;
      const user = await findOrCreateUser(db, {
        provider: "telegram",
        profile
      });
      const store = createSessionStore(db, kv);
      const session = await store.create(user);
      setSessionCookie(c, session.sessionId);
      return c.json({ ok: true, user: session.user });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      return c.json({ error: message }, 401);
    }
  });

  // GET /api/auth/:provider/callback — OAuth2 callback, exchanges code + session.
  router.get("/:provider/callback", async (c) => {
    const provider = c.req.param("provider") as OAuthProvider;
    if (!SUPPORTED_PROVIDERS.includes(provider) || provider === "telegram") {
      return c.json({ error: "Unsupported callback" }, 400);
    }
    const env = envMap(c.env);
    const config = readProviderConfig(provider, env);
    const code = c.req.query("code");
    if (!code) {
      const err = c.req.query("error");
      return c.json({ error: err || "Missing authorization code" }, 400);
    }

    // Validate the state nonce from the cookie (CSRF protection).
    const expectedState = c.req.header("cookie")
      ? readOAuthState(c.req.header("cookie"))
      : null;
    const state = c.req.query("state");
    if (!state || (expectedState && state !== expectedState)) {
      // We tolerate a missing cookie state (e.g. cross-device) but reject a mismatch.
      if (expectedState && state !== expectedState) {
        return c.json({ error: "OAuth state mismatch" }, 400);
      }
    }

    try {
      const redirectUri = `${baseUrl(env)}/api/auth/${provider}/callback`;
      const tokens = await exchangeCodeForTokens({
        provider,
        config,
        code,
        redirectUri
      });
      const profile = await fetchProfile(provider, tokens);
      const db = c.env.DB;
      const kv = c.env.SESSIONS;
      const user = await findOrCreateUser(db, {
        provider,
        profile,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn
      });
      const store = createSessionStore(db, kv);
      const session = await store.create(user);
      setSessionCookie(c, session.sessionId);
      return c.json({ ok: true, user: session.user });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      return c.json({ error: message }, 500);
    }
  });

  return router;
}

function setSessionCookie(c: { header: (name: string, value: string) => void }, token: string): void {
  const o = sessionCookieOptions();
  c.header(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=${o.sameSite}; Path=${o.path}; Max-Age=${o.maxAge}; ${o.secure ? "Secure; " : ""}`
  );
}

function readOAuthState(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === "oauth_state" && rest.length) return rest.join("=");
  }
  return null;
}
