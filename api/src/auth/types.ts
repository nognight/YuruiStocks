/**
 * Shared types for the OAuth2 login module.
 */

/** Supported OAuth identity providers. */
export type OAuthProvider = "google" | "apple" | "wechat" | "telegram";

/** OAuth provider credentials (client id / secret), read from env bindings. */
export interface OAuthProviderConfig {
  clientId: string;
  clientSecret: string;
  /** Optional, if the provider needs an app id distinct from clientId (e.g. WeChat). */
  appId?: string;
  /** Optional override for the authorization endpoint. */
  authorizeUrl?: string;
  /** Optional override for the token endpoint. */
  tokenUrl?: string;
  /** Apple-only: raw ES256 private key (PKCS#8). */
  privateKey?: string;
  /** Apple-only: 10-char key id from the Apple Developer portal. */
  keyId?: string;
  /** Apple-only: 10-char team id. */
  teamId?: string;
  /** Provider-specific extra payload carried through the flow (e.g. Telegram fields). */
  raw?: Record<string, unknown>;
}

/** A normalized user profile returned by any provider. */
export interface OAuthProfile {
  /** Provider-stable identifier, stored as oauth_accounts.provider_user_id. */
  providerUserId: string;
  /** Display name, stored as oauth_accounts.nickname. */
  nickname?: string;
  email?: string;
  avatar?: string;
  /** Raw provider payload for audit / re-sync. */
  raw?: unknown;
}

/** Tokens returned from the provider's token endpoint. */
export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  /** Expiry epoch (seconds), when known. */
  expiresIn?: number;
  /** Raw provider token response (may contain id_token, openid, etc.). */
  raw?: Record<string, unknown>;
}

/** The user + the OAuth identity used to sign in (returned to the client). */
export interface AuthSessionUser {
  id: string; // users.id (UUID v7)
  provider: OAuthProvider;
  providerUserId: string;
  nickname?: string;
  avatar?: string;
  email?: string;
}

/** Session payload persisted in KV and mirrored in D1. */
export interface SessionPayload extends AuthSessionUser {
  /** Opaque session token (sessions.id). */
  sessionId: string;
  /** ISO expiry timestamp (~7 days from creation). */
  expiresAt: string;
  /** ISO creation timestamp. */
  createdAt: string;
}

/** The Hono app environment (Cloudflare bindings). */
export interface AuthEnv {
  DB: D1Database;
  SESSIONS: KVNamespace;
  // OAuth credentials are injected as [VARIABLE_NAME] string bindings.
  // We access them through the plain binding object below.
}
