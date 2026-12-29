import { Hono, type Context } from "hono";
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
  formatClearSessionCookie,
  formatSessionCookie,
  readSessionCookie
} from "./session.js";

const SUPPORTED_PROVIDERS: OAuthProvider[] = [
  "google",
  "apple",
  "wechat",
  "telegram"
];

const OAUTH_STATE_COOKIE = "oauth_state";
const OAUTH_STATE_PREFIX = "oauth_state:";
const OAUTH_STATE_TTL_SEC = 600;

interface StoredOAuthState {
  provider: OAuthProvider;
  returnTo: string;
}

/** The public API base URL used to build redirect_uri (override with PUBLIC_BASE_URL). */
function baseUrl(
  c: Context<{ Bindings: AuthEnv }>,
  env: Record<string, string | undefined>
): string {
  const pub = env.PUBLIC_BASE_URL;
  if (pub) return pub.replace(/\/$/, "");
  try {
    return new URL(c.req.url).origin;
  } catch {
    return "http://localhost:3001";
  }
}

/** The web frontend base URL to redirect users back to after OAuth completes. */
function frontendBaseUrl(env: Record<string, string | undefined>): string {
  const raw = env.FRONTEND_URL || env.WEB_BASE_URL;
  if (raw) return raw.replace(/\/$/, "");
  return "http://localhost:3000";
}

/** True when cookies should be marked Secure + SameSite=None (HTTPS / production). */
function isSecureRequest(
  c: Context<{ Bindings: AuthEnv }>,
  env: Record<string, string | undefined>
): boolean {
  if (env.PUBLIC_BASE_URL?.startsWith("https://")) return true;
  if (c.req.header("x-forwarded-proto") === "https") return true;
  return c.req.url.startsWith("https://");
}

/**
 * Validates an optional returnTo URL to prevent open redirects.
 * Only permits relative paths or URLs whose origin matches FRONTEND_URL / CORS_ORIGINS.
 */
function sanitizeReturnTo(
  raw: string | undefined,
  env: Record<string, string | undefined>
): string {
  const fallback = frontendBaseUrl(env);
  if (!raw) return fallback;

  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(fallback).origin);
  } catch {
    // ignore invalid fallback
  }
  allowedOrigins.add("http://localhost:3000");
  allowedOrigins.add("http://127.0.0.1:3000");
  if (env.CORS_ORIGINS) {
    for (const item of env.CORS_ORIGINS.split(",")) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      try {
        allowedOrigins.add(new URL(trimmed).origin);
      } catch {
        // ignore invalid origin
      }
    }
  }

  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return `${fallback}${raw}`;
  }
  try {
    const parsed = new URL(raw);
    if (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      allowedOrigins.has(parsed.origin)
    ) {
      return parsed.toString();
    }
  } catch {
    // fall through to default
  }
  return fallback;
}

/** Returns true when the caller explicitly asks for JSON rather than a browser redirect. */
function prefersJson(c: Context<{ Bindings: AuthEnv }>): boolean {
  if (c.req.query("format") === "json") return true;
  const accept = c.req.header("accept") || "";
  return accept.includes("application/json") && !accept.includes("text/html");
}

function appendQueryParam(target: string, key: string, value: string): string {
  try {
    const u = new URL(target);
    u.searchParams.set(key, value);
    return u.toString();
  } catch {
    const sep = target.includes("?") ? "&" : "?";
    return `${target}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
  }
}

function formatStateCookie(state: string, secure: boolean, maxAge = OAUTH_STATE_TTL_SEC): string {
  const parts = [
    `${OAUTH_STATE_COOKIE}=${state}`,
    "HttpOnly",
    `SameSite=${secure ? "None" : "Lax"}`,
    "Path=/",
    `Max-Age=${maxAge}`
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function readCookie(cookieHeader: string | undefined, targetName: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === targetName && rest.length) return rest.join("=");
  }
  return null;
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
    const env = envMap(c.env);
    const sessionId = readSessionCookie(c.req.header("cookie"));
    if (sessionId) {
      const store = createSessionStore(c.env.DB, c.env.SESSIONS);
      await store.destroy(sessionId);
    }
    c.header("Set-Cookie", formatClearSessionCookie(isSecureRequest(c, env)));
    return c.json({ ok: true });
  });

  // POST /api/auth/telegram — Telegram login widget / #tgAuthResult callback (signed payload).
  router.post("/telegram", async (c) => {
    const env = envMap(c.env);
    if (!isProviderConfigured("telegram", env)) {
      return c.json({ error: "telegram is not configured" }, 501);
    }
    const config = readProviderConfig("telegram", env);
    const fields = await readTelegramFields(c);
    try {
      const profile = await verifyTelegramWidget({ config, fields });
      const user = await findOrCreateUser(c.env.DB, {
        provider: "telegram",
        profile
      });
      const store = createSessionStore(c.env.DB, c.env.SESSIONS);
      const session = await store.create(user);
      c.header(
        "Set-Cookie",
        formatSessionCookie(session.sessionId, isSecureRequest(c, env))
      );
      return c.json({ ok: true, user: session.user });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      return c.json({ error: message }, 401);
    }
  });

  // GET /api/auth/telegram/callback — Telegram Login Widget data-auth-url callback.
  router.get("/telegram/callback", async (c) => {
    const env = envMap(c.env);
    const returnTo = sanitizeReturnTo(c.req.query("returnTo"), env);
    if (!isProviderConfigured("telegram", env)) {
      return respondAuthError(c, returnTo, "telegram is not configured", 501);
    }
    const config = readProviderConfig("telegram", env);
    const fields: Record<string, string> = {};
    for (const key of [
      "id",
      "first_name",
      "last_name",
      "username",
      "photo_url",
      "auth_date",
      "hash"
    ]) {
      const val = c.req.query(key);
      if (val !== undefined) fields[key] = val;
    }
    try {
      const profile = await verifyTelegramWidget({ config, fields });
      const user = await findOrCreateUser(c.env.DB, {
        provider: "telegram",
        profile
      });
      const store = createSessionStore(c.env.DB, c.env.SESSIONS);
      const session = await store.create(user);
      c.header(
        "Set-Cookie",
        formatSessionCookie(session.sessionId, isSecureRequest(c, env))
      );
      if (prefersJson(c)) {
        return c.json({ ok: true, user: session.user });
      }
      return c.redirect(returnTo, 302);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      return respondAuthError(c, returnTo, message, 401);
    }
  });

  // POST /api/auth/apple/callback — Apple Sign In uses response_mode=form_post.
  router.post("/apple/callback", async (c) => {
    const body = await c.req.parseBody();
    const str = (v: unknown) => (typeof v === "string" ? v : undefined);
    return handleOAuthCallback(c, "apple", {
      code: str(body.code),
      state: str(body.state),
      error: str(body.error),
      extraRaw: str(body.user) ? { user: str(body.user) } : undefined
    });
  });

  // GET /api/auth/:provider/callback — OAuth2 callback, exchanges code + creates session.
  router.get("/:provider/callback", async (c) => {
    const provider = c.req.param("provider") as OAuthProvider;
    if (!SUPPORTED_PROVIDERS.includes(provider) || provider === "telegram") {
      return c.json({ error: "Unsupported callback" }, 400);
    }
    return handleOAuthCallback(c, provider, {
      code: c.req.query("code"),
      state: c.req.query("state"),
      error: c.req.query("error")
    });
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
    const secure = isSecureRequest(c, env);
    const returnTo = sanitizeReturnTo(c.req.query("returnTo"), env);
    const redirectUri = `${baseUrl(c, env)}/api/auth/${provider}/callback`;

    // Persist state in KV (one-time CSRF + returnTo) and mirror in a short-lived cookie.
    const statePayload: StoredOAuthState = { provider, returnTo };
    if (c.env.SESSIONS && typeof c.env.SESSIONS.put === "function") {
      await c.env.SESSIONS.put(
        OAUTH_STATE_PREFIX + state,
        JSON.stringify(statePayload),
        { expirationTtl: OAUTH_STATE_TTL_SEC }
      );
    }
    c.header("Set-Cookie", formatStateCookie(state, secure));

    const url = buildAuthorizeUrl({
      provider,
      config,
      redirectUri,
      state,
      returnTo
    });

    if (c.req.query("redirect") === "1") {
      return c.redirect(url, 302);
    }
    return c.json({ url, provider, redirectUri });
  });

  async function handleOAuthCallback(
    c: Context<{ Bindings: AuthEnv }>,
    provider: OAuthProvider,
    params: {
      code?: string;
      state?: string;
      error?: string;
      extraRaw?: Record<string, unknown>;
    }
  ) {
    const env = envMap(c.env);
    const secure = isSecureRequest(c, env);
    let returnTo = frontendBaseUrl(env);

    // Clear the short-lived state cookie regardless of outcome.
    c.header("Set-Cookie", formatStateCookie("", secure, 0), { append: true });

    if (!isProviderConfigured(provider, env)) {
      return respondAuthError(c, returnTo, `${provider} is not configured`, 501);
    }

    // Validate CSRF state against KV (one-time consume) and/or cookie.
    const state = params.state;
    if (!state) {
      return respondAuthError(
        c,
        returnTo,
        params.error || "Missing OAuth state",
        400
      );
    }

    const cookieState = readCookie(c.req.header("cookie"), OAUTH_STATE_COOKIE);
    let kvState: StoredOAuthState | null = null;
    if (c.env.SESSIONS && typeof c.env.SESSIONS.get === "function") {
      const raw = await c.env.SESSIONS.get(OAUTH_STATE_PREFIX + state);
      if (raw) {
        await c.env.SESSIONS.delete(OAUTH_STATE_PREFIX + state);
        try {
          kvState = JSON.parse(raw) as StoredOAuthState;
        } catch {
          kvState = null;
        }
      }
    }

    const kvValid = kvState !== null && kvState.provider === provider;
    const cookieValid = cookieState !== null && cookieState === state;

    if (!kvValid && !cookieValid) {
      return respondAuthError(c, returnTo, "OAuth state mismatch or expired", 400);
    }
    if (cookieState && cookieState !== state) {
      return respondAuthError(c, returnTo, "OAuth state mismatch", 400);
    }

    if (kvState?.returnTo) {
      returnTo = sanitizeReturnTo(kvState.returnTo, env);
    }

    if (params.error) {
      return respondAuthError(c, returnTo, params.error, 400);
    }
    if (!params.code) {
      return respondAuthError(c, returnTo, "Missing authorization code", 400);
    }

    const config = readProviderConfig(provider, env);
    try {
      const redirectUri = `${baseUrl(c, env)}/api/auth/${provider}/callback`;
      const tokens = await exchangeCodeForTokens({
        provider,
        config,
        code: params.code,
        redirectUri
      });
      if (params.extraRaw) {
        tokens.raw = { ...(tokens.raw ?? {}), ...params.extraRaw };
      }
      const profile = await fetchProfile(provider, tokens);
      const user = await findOrCreateUser(c.env.DB, {
        provider,
        profile,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn
      });
      const store = createSessionStore(c.env.DB, c.env.SESSIONS);
      const session = await store.create(user);
      c.header(
        "Set-Cookie",
        formatSessionCookie(session.sessionId, secure),
        { append: true }
      );
      if (prefersJson(c)) {
        return c.json({ ok: true, user: session.user });
      }
      return c.redirect(returnTo, 302);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      return respondAuthError(c, returnTo, message, 500);
    }
  }

  return router;
}

function respondAuthError(
  c: Context<{ Bindings: AuthEnv }>,
  returnTo: string,
  message: string,
  status: 400 | 401 | 500 | 501
) {
  if (prefersJson(c)) {
    return c.json({ error: message }, status);
  }
  return c.redirect(appendQueryParam(returnTo, "auth_error", message), 302);
}

async function readTelegramFields(
  c: Context<{ Bindings: AuthEnv }>
): Promise<Record<string, string>> {
  const contentType = c.req.header("content-type") || "";
  if (contentType.includes("application/json")) {
    const raw = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v !== undefined && v !== null) out[k] = String(v);
    }
    return out;
  }
  const body = await c.req.parseBody();
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(body)) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}
