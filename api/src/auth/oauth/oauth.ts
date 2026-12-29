import type {
  OAuthProfile,
  OAuthProvider,
  OAuthProviderConfig,
  OAuthTokens
} from "../types.js";
import { getProviderEndpoints } from "./providers.js";

/**
 * OAuth2 authorization-code flow helpers, plus provider-specific adapters
 * for Google, Apple, WeChat and Telegram.
 */

/** Builds the provider authorization URL (the "login" page redirect). */
export function buildAuthorizeUrl(opts: {
  provider: OAuthProvider;
  config: OAuthProviderConfig;
  redirectUri: string;
  state: string;
  returnTo?: string;
}): string {
  const { provider, config, redirectUri, state, returnTo } = opts;
  const ep = getProviderEndpoints(provider);
  const authorizeUrl = config.authorizeUrl || ep.authorizeUrl;
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: ep.defaultScopes.join(" "),
    state
  });

  switch (provider) {
    case "google":
      params.set("access_type", "online");
      params.set("prompt", "select_account");
      return `${authorizeUrl}?${params.toString()}`;
    case "apple":
      params.set("response_mode", "form_post");
      params.set("scope", "name email");
      return `${authorizeUrl}?${params.toString()}`;
    case "wechat": {
      // WeChat Web OAuth uses different param names.
      const wechat = new URLSearchParams({
        appid: config.clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "snsapi_login",
        state
      });
      return `${authorizeUrl}?${wechat.toString()}#wechat_redirect`;
    }
    case "telegram": {
      // Telegram login uses only the numeric bot_id prefix, never the full bot token.
      const rawId = config.clientId || config.clientSecret || "";
      const botId = rawId.includes(":") ? rawId.split(":")[0] : rawId;
      const target = returnTo || redirectUri;
      return `${authorizeUrl}?${new URLSearchParams({
        bot_id: botId,
        origin: new URL(target).origin,
        embed: "0",
        request_access: "write",
        return_to: target
      }).toString()}`;
    }
  }
}

/**
 * Exchanges the authorization code for access/refresh tokens.
 * Apple additionally requires signing a client secret JWT with ES256.
 */
export async function exchangeCodeForTokens(opts: {
  provider: OAuthProvider;
  config: OAuthProviderConfig;
  code: string;
  redirectUri: string;
}): Promise<OAuthTokens> {
  const { provider, config, code, redirectUri } = opts;
  const ep = getProviderEndpoints(provider);
  const tokenUrl = config.tokenUrl || ep.tokenUrl;

  if (provider === "telegram") {
    // Telegram never issues an authorization code; tokens are empty here.
    throw new Error("Telegram login does not use the authorization-code flow");
  }

  let resp: Response;
  if (provider === "wechat") {
    // WeChat Open Platform uses GET with appid/secret query parameters.
    const query = new URLSearchParams({
      appid: config.clientId,
      secret: config.clientSecret,
      code,
      grant_type: "authorization_code"
    });
    resp = await fetch(`${tokenUrl}?${query.toString()}`);
  } else {
    const body = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: redirectUri,
      code,
      grant_type: "authorization_code"
    });

    if (provider === "apple") {
      // Apple requires a signed ES256 JWT client secret (or a pre-signed client_secret).
      if (config.privateKey) {
        body.set("client_secret", await appleClientSecret(config));
      } else if (config.clientSecret) {
        body.set("client_secret", config.clientSecret);
      } else {
        throw new Error(
          "Apple Sign In requires OAUTH_APPLE_PRIVATE_KEY (with TEAM_ID and KEY_ID) or OAUTH_APPLE_CLIENT_SECRET"
        );
      }
    } else {
      body.set("client_secret", config.clientSecret);
    }

    resp = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });
  }

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Token exchange failed (${resp.status}): ${text}`);
  }

  const data = (await resp.json()) as Record<string, unknown>;
  if (provider === "wechat" && data.errcode && Number(data.errcode) !== 0) {
    throw new Error(
      `WeChat token exchange failed (${data.errcode}): ${String(data.errmsg ?? "unknown error")}`
    );
  }
  if (data.error) {
    throw new Error(
      `Token exchange error (${String(data.error)}): ${String(data.error_description ?? "")}`
    );
  }

  return {
    accessToken: String(data.access_token ?? ""),
    refreshToken: data.refresh_token ? String(data.refresh_token) : undefined,
    expiresIn: data.expires_in ? Number(data.expires_in) : undefined,
    raw: data
  };
}

/**
 * Fetches the normalized user profile for a provider using the access token
 * (or the raw token response, which some providers embed).
 */
export async function fetchProfile(
  provider: OAuthProvider,
  tokens: OAuthTokens
): Promise<OAuthProfile> {
  switch (provider) {
    case "google":
      return googleProfile(tokens);
    case "apple":
      return appleProfile(tokens);
    case "wechat":
      return wechatProfile(tokens);
    case "telegram":
      return telegramProfile(tokens);
  }
}

async function googleProfile(tokens: OAuthTokens): Promise<OAuthProfile> {
  const resp = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${tokens.accessToken}` }
  });
  if (!resp.ok) throw new Error(`Google profile failed (${resp.status})`);
  const data = (await resp.json()) as Record<string, unknown>;
  const providerUserId = String(data.sub ?? "");
  if (!providerUserId) {
    throw new Error("Google profile response is missing sub");
  }
  return {
    providerUserId,
    nickname: (data.name as string) || (data.given_name as string) || undefined,
    email: data.email as string | undefined,
    avatar: (data.picture as string) || undefined,
    raw: data
  };
}

async function appleProfile(tokens: OAuthTokens): Promise<OAuthProfile> {
  // Apple returns user info either in the id_token (JWT) or in the `user`
  // param sent alongside the code (form_post). We parse the id_token payload.
  const idToken = tokens.raw?.id_token
    ? String(tokens.raw.id_token)
    : undefined;
  let claims: Record<string, unknown> = {};
  if (idToken) {
    const payload = idToken.split(".")[1];
    if (payload) {
      try {
        claims = decodeBase64UrlJson(payload);
      } catch {
        claims = {};
      }
    }
  }

  let rawUser: Record<string, unknown> | undefined;
  if (typeof tokens.raw?.user === "string") {
    try {
      rawUser = JSON.parse(tokens.raw.user) as Record<string, unknown>;
    } catch {
      rawUser = undefined;
    }
  } else if (tokens.raw?.user && typeof tokens.raw.user === "object") {
    rawUser = tokens.raw.user as Record<string, unknown>;
  }

  const nameObj = (rawUser?.name ?? {}) as Record<string, string>;
  const nickname = [nameObj.firstName, nameObj.lastName]
    .filter(Boolean)
    .join(" ");
  const providerUserId = String(claims.sub ?? tokens.raw?.sub ?? "");
  if (!providerUserId) {
    throw new Error("Apple profile is missing sub claim");
  }

  return {
    providerUserId,
    nickname: nickname || (claims.name as string) || undefined,
    email:
      (claims.email as string) || (rawUser?.email as string) || undefined,
    raw: { ...(tokens.raw ?? {}), claims }
  };
}

async function wechatProfile(tokens: OAuthTokens): Promise<OAuthProfile> {
  // WeChat's token response includes openid/access_token; fetch userinfo.
  const accessToken = tokens.accessToken;
  const openid = tokens.raw?.openid ? String(tokens.raw.openid) : "";
  const url =
    `https://api.weixin.qq.com/sns/userinfo?access_token=${encodeURIComponent(
      accessToken
    )}&openid=${encodeURIComponent(openid)}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`WeChat profile failed (${resp.status})`);
  const data = (await resp.json()) as Record<string, unknown>;
  if (data.errcode && Number(data.errcode) !== 0) {
    throw new Error(
      `WeChat profile failed (${data.errcode}): ${String(data.errmsg ?? "unknown error")}`
    );
  }
  const providerUserId = String(data.unionid ?? data.openid ?? openid);
  if (!providerUserId) {
    throw new Error("WeChat profile is missing openid");
  }
  return {
    providerUserId,
    nickname: (data.nickname as string) || undefined,
    avatar: (data.headimgurl as string) || undefined,
    raw: data
  };
}

async function telegramProfile(tokens: OAuthTokens): Promise<OAuthProfile> {
  // Telegram login widget verification is done in verifyTelegramWidget before
  // we get here; the profile is carried in the raw token response.
  const raw = (tokens.raw ?? {}) as Record<string, unknown>;
  const nickname =
    [raw.first_name, raw.last_name].filter(Boolean).join(" ") ||
    (raw.username as string) ||
    undefined;
  return {
    providerUserId: String(raw.id ?? ""),
    nickname,
    avatar: (raw.photo_url as string) || undefined,
    raw
  };
}

/**
 * Verifies a Telegram login widget payload against the bot token.
 * Telegram signs fields with HMAC-SHA256(key = SHA256(bot_token)).
 * Returns the normalized profile when valid.
 */
export async function verifyTelegramWidget(opts: {
  config: OAuthProviderConfig;
  fields: Record<string, string>;
}): Promise<OAuthProfile> {
  const { config, fields } = opts;
  const secret = config.clientSecret;
  if (!secret) throw new Error("Telegram bot token is not configured");
  if (!fields.id || !fields.hash || !fields.auth_date) {
    throw new Error("Telegram login payload is missing required fields");
  }

  const dataCheckString = Object.keys(fields)
    .filter((k) => k !== "hash" && fields[k] !== undefined && fields[k] !== "")
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");

  const encoder = new TextEncoder();
  const keyDigest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  const signKey = await crypto.subtle.importKey(
    "raw",
    keyDigest,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    signKey,
    encoder.encode(dataCheckString)
  );
  const sigHex = Array.from(new Uint8Array(sig), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");

  if (!timingSafeEqual(sigHex, fields.hash.toLowerCase())) {
    throw new Error("Telegram login verification failed (hash mismatch)");
  }

  // Reject stale (> 5 minutes) or future (> 1 minute) auth_date.
  const authDateSec = Number(fields.auth_date);
  if (!Number.isFinite(authDateSec) || authDateSec <= 0) {
    throw new Error("Telegram login has invalid auth_date");
  }
  const ageMs = Date.now() - authDateSec * 1000;
  if (ageMs > 5 * 60 * 1000 || ageMs < -60 * 1000) {
    throw new Error("Telegram login expired");
  }

  const nickname =
    [fields.first_name, fields.last_name].filter(Boolean).join(" ") ||
    fields.username ||
    undefined;

  return {
    providerUserId: String(fields.id),
    nickname,
    avatar: fields.photo_url || undefined,
    raw: fields
  };
}

/**
 * Builds and signs the Apple client secret JWT (ES256) required for the token
 * exchange using the PKCS#8 P-256 private key from OAUTH_APPLE_PRIVATE_KEY.
 */
export async function appleClientSecret(
  config: OAuthProviderConfig
): Promise<string> {
  const privateKey = config.privateKey || "";
  const teamId = config.teamId || "";
  const keyId = config.keyId || "";
  if (!privateKey || !teamId || !keyId || !config.clientId) {
    throw new Error(
      "Apple client secret requires OAUTH_APPLE_CLIENT_ID, OAUTH_APPLE_TEAM_ID, OAUTH_APPLE_KEY_ID and OAUTH_APPLE_PRIVATE_KEY"
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", kid: keyId };
  const payload = {
    iss: teamId,
    iat: now,
    exp: now + 3600,
    aud: "https://appleid.apple.com",
    sub: config.clientId
  };

  const signingInput = `${encodeBase64UrlJson(header)}.${encodeBase64UrlJson(payload)}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(privateKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  // Web Crypto ECDSA produces a raw IEEE P1363 signature (r || s, 64 bytes),
  // which is already the exact JOSE/ES256 signature format.
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(signingInput)
  );
  const sigJose = bytesToBase64Url(new Uint8Array(sig));
  return `${signingInput}.${sigJose}`;
}

function encodeBase64UrlJson(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  return bytesToBase64Url(bytes);
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4 === 0 ? "" : "=".repeat(4 - (base64.length % 4));
  const bin = atob(base64 + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json) as Record<string, unknown>;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pemOrBase64: string): ArrayBuffer {
  const normalized = pemOrBase64
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, "")
    .replace(/-----END [A-Z0-9 ]+-----/g, "")
    .replace(/\s+/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const pad =
    normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const bin = atob(normalized + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
