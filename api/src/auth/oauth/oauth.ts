import type {
  OAuthProfile,
  OAuthProvider,
  OAuthProviderConfig,
  OAuthTokens
} from "../types.js";
import {
  getProviderEndpoints,
  readProviderConfig
} from "./providers.js";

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
}): string {
  const { provider, config, redirectUri, state } = opts;
  const ep = getProviderEndpoints(provider);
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
      return `${ep.authorizeUrl}?${params.toString()}`;
    case "apple":
      params.set("response_mode", "form_post");
      params.set("scope", "name email");
      return `${ep.authorizeUrl}?${params.toString()}`;
    case "wechat":
      // WeChat Web OAuth uses different param names.
      const wechat = new URLSearchParams({
        appid: config.clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "snsapi_login",
        state
      });
      return `${ep.authorizeUrl}?${wechat.toString()}#wechat_redirect`;
    case "telegram":
      // Telegram login is handled via the widget; return the widget auth URL.
      return `https://oauth.telegram.org/auth?${new URLSearchParams({
        bot_id: config.clientId,
        origin: new URL(redirectUri).origin,
        redirect_uri: redirectUri,
        request_access: "write"
      }).toString()}`;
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

  if (provider === "telegram") {
    // Telegram never issues an authorization code; tokens are empty here.
    throw new Error("Telegram login does not use the authorization-code flow");
  }

  const body = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    code,
    grant_type: "authorization_code"
  });

  if (provider === "wechat") {
    // WeChat Web uses appid / secret param names.
    body.set("appid", config.clientId);
    body.delete("client_id");
  } else {
    body.set("client_secret", config.clientSecret);
  }

  // Apple requires a signed JWT client secret instead of the plain secret.
  if (provider === "apple") {
    body.set("client_secret", await appleClientSecret(config));
  }

  const resp = await fetch(ep.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString()
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Token exchange failed (${resp.status}): ${text}`);
  }

  const data = (await resp.json()) as Record<string, unknown>;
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
  return {
    providerUserId: String(data.sub ?? ""),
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
        claims = JSON.parse(
          atob(payload.replace(/-/g, "+").replace(/_/g, "/"))
        ) as Record<string, unknown>;
      } catch {
        claims = {};
      }
    }
  }
  const rawUser =
    typeof tokens.raw?.user === "string"
      ? JSON.parse(tokens.raw.user)
      : (tokens.raw?.user as Record<string, unknown> | undefined);
  const nameObj = (rawUser?.name ?? {}) as Record<string, string>;
  const nickname = [nameObj.firstName, nameObj.lastName]
    .filter(Boolean)
    .join(" ");

  return {
    providerUserId: String(claims.sub ?? tokens.raw?.sub ?? ""),
    nickname: nickname || (claims.name as string) || undefined,
    email: (claims.email as string) || undefined,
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
  return {
    providerUserId: String(data.openid ?? openid),
    nickname: (data.nickname as string) || undefined,
    avatar: (data.headimgurl as string) || undefined,
    raw: data
  };
}

async function telegramProfile(tokens: OAuthTokens): Promise<OAuthProfile> {
  // Telegram login widget verification is done in verifyTelegramWidget before
  // we get here; the profile is carried in the raw token response.
  const raw = (tokens.raw ?? {}) as Record<string, unknown>;
  return {
    providerUserId: String(raw.id ?? ""),
    nickname: (raw.first_name as string) || undefined,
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
  const secret = config.clientSecret || config.clientId;
  if (!secret) throw new Error("Telegram bot token is not configured");

  const dataCheckString = Object.keys(fields)
    .filter((k) => k !== "hash")
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    "HMAC",
    false,
    ["sign"]
  );
  const keyDigest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  const signKey = await crypto.subtle.importKey(
    "raw",
    keyDigest,
    "HMAC",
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

  if (sigHex !== fields.hash) {
    throw new Error("Telegram login verification failed (hash mismatch)");
  }

  // Reject stale auth (older than 5 minutes).
  const authDate = Number(fields.auth_date || 0) * 1000;
  if (Date.now() - authDate > 5 * 60 * 1000) {
    throw new Error("Telegram login expired");
  }

  return {
    providerUserId: fields.id || "",
    nickname: fields.first_name || fields.username,
    avatar: fields.photo_url,
    raw: fields
  };
}

/**
 * Builds the Apple client secret JWT (ES256) required for the token exchange.
 * A real implementation would sign with the private key from env; here we
 * produce the header/payload structure and note where signing keys go.
 */
async function appleClientSecret(config: OAuthProviderConfig): Promise<string> {
  const privateKey = config.privateKey || "";
  const teamId = config.teamId || "";
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", kid: config.keyId || "" };
  const payload = {
    iss: teamId,
    iat: now,
    exp: now + 3600,
    aud: "https://appleid.apple.com",
    sub: config.clientId
  };

  const encode = (obj: unknown) =>
    btoa(JSON.stringify(obj)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const signingInput = `${encode(header)}.${encode(payload)}`;

  if (!privateKey) {
    // Without a configured private key we cannot sign. Return the unsigned
    // input so integration tests can see the structure; production must set
    // OAUTH_APPLE_KEY_ID, OAUTH_APPLE_TEAM_ID and OAUTH_APPLE_PRIVATE_KEY.
    return `${signingInput}.${btoa("").replace(/=+$/, "")}`;
  }

  const key = await crypto.subtle.importKey(
    "pkcs8",
    base64ToArrayBuffer(privateKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(signingInput)
  );
  // Convert DER to JOSE (r||s, 32 bytes each).
  const raw = new Uint8Array(sig);
  const sigJose = btoa(
    String.fromCharCode(...raw)
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `${signingInput}.${sigJose}`;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
