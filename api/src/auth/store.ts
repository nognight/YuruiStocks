import type {
  AuthSessionUser,
  OAuthProfile,
  OAuthProvider
} from "./types.js";
import { uuidv7 } from "./uuid.js";

/**
 * D1 persistence layer for users, oauth_accounts and durable sessions.
 *
 * users -> oauth_accounts is 1:N. When a user signs in with a brand-new
 * provider identity we create both a new `users` row (UUID v7 id) and an
 * `oauth_accounts` row linked to it. When the identity already exists we
 * re-use the existing user and only refresh the account profile.
 */

const TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface DurableSession {
  sessionId: string;
  user: AuthSessionUser;
  createdAt: string;
  expiresAt: string;
}

/** Finds an existing oauth_account and returns its user id, if any. */
async function findUserIdByAccount(
  db: D1Database,
  provider: OAuthProvider,
  providerUserId: string
): Promise<string | null> {
  const row = await db
    .prepare(
      "SELECT user_id FROM oauth_accounts WHERE provider = ?1 AND provider_user_id = ?2 LIMIT 1"
    )
    .bind(provider, providerUserId)
    .first<{ user_id: string }>();
  return row ? row.user_id : null;
}

async function insertUser(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare("INSERT INTO users (id) VALUES (?1)")
    .bind(userId)
    .run();
}

/** Inserts or updates an oauth_account and returns its user id. */
async function upsertOAuthAccount(
  db: D1Database,
  opts: {
    userId: string;
    provider: OAuthProvider;
    profile: OAuthProfile;
    accessToken?: string;
    refreshToken?: string;
    expiresIn?: number;
  }
): Promise<void> {
  const { userId, provider, profile, accessToken, refreshToken, expiresIn } =
    opts;
  const tokenExpiresAt = expiresIn
    ? Math.floor(Date.now() / 1000) + expiresIn
    : null;

  await db
    .prepare(
      `INSERT INTO oauth_accounts
        (user_id, provider, provider_user_id, nickname, avatar, email,
         access_token, refresh_token, token_expires_at, raw_profile)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
       ON CONFLICT(provider, provider_user_id) DO UPDATE SET
         nickname = COALESCE(excluded.nickname, oauth_accounts.nickname),
         avatar = COALESCE(excluded.avatar, oauth_accounts.avatar),
         email = COALESCE(excluded.email, oauth_accounts.email),
         access_token = COALESCE(excluded.access_token, oauth_accounts.access_token),
         refresh_token = COALESCE(excluded.refresh_token, oauth_accounts.refresh_token),
         token_expires_at = COALESCE(excluded.token_expires_at, oauth_accounts.token_expires_at),
         raw_profile = excluded.raw_profile,
         updated_at = datetime('now')`
    )
    .bind(
      userId,
      provider,
      profile.providerUserId,
      profile.nickname ?? null,
      profile.avatar ?? null,
      profile.email ?? null,
      accessToken ?? null,
      refreshToken ?? null,
      tokenExpiresAt,
      profile.raw ? JSON.stringify(profile.raw) : null
    )
    .run();
}

/**
 * Ensures the provider identity is persisted and returns the linked user
 * (creating a new user + UUID v7 id on first sign-in).
 */
export async function findOrCreateUser(
  db: D1Database,
  opts: {
    provider: OAuthProvider;
    profile: OAuthProfile;
    accessToken?: string;
    refreshToken?: string;
    expiresIn?: number;
  }
): Promise<AuthSessionUser> {
  const existing = await findUserIdByAccount(
    db,
    opts.provider,
    opts.profile.providerUserId
  );

  let userId: string;
  if (existing) {
    userId = existing;
    await upsertOAuthAccount(db, { userId, ...opts });
    const persisted = await db
      .prepare(
        "SELECT nickname, avatar, email FROM oauth_accounts WHERE provider = ?1 AND provider_user_id = ?2 LIMIT 1"
      )
      .bind(opts.provider, opts.profile.providerUserId)
      .first<{
        nickname: string | null;
        avatar: string | null;
        email: string | null;
      }>();
    return {
      id: userId,
      provider: opts.provider,
      providerUserId: opts.profile.providerUserId,
      nickname: persisted?.nickname ?? opts.profile.nickname,
      avatar: persisted?.avatar ?? opts.profile.avatar,
      email: persisted?.email ?? opts.profile.email
    };
  }

  userId = uuidv7();
  await insertUser(db, userId);
  await upsertOAuthAccount(db, { userId, ...opts });

  return {
    id: userId,
    provider: opts.provider,
    providerUserId: opts.profile.providerUserId,
    nickname: opts.profile.nickname,
    avatar: opts.profile.avatar,
    email: opts.profile.email
  };
}

/** Inserts a durable session row in D1 (fallback for when KV is cold). */
export async function saveSessionRow(
  db: D1Database,
  session: DurableSession
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO sessions (id, user_id, provider, created_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5)`
    )
    .bind(
      session.sessionId,
      session.user.id,
      session.user.provider,
      session.createdAt,
      session.expiresAt
    )
    .run();
}

/** Loads a durable session from D1. */
export async function loadSessionRow(
  db: D1Database,
  sessionId: string
): Promise<DurableSession | null> {
  const row = await db
    .prepare(
      `SELECT s.id AS session_id, s.created_at, s.expires_at,
              u.id AS user_id, a.provider, a.provider_user_id,
              a.nickname, a.avatar, a.email
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         JOIN oauth_accounts a ON a.user_id = u.id AND a.provider = s.provider
        WHERE s.id = ?1 LIMIT 1`
    )
    .bind(sessionId)
    .first<{
      session_id: string;
      created_at: string;
      expires_at: string;
      user_id: string;
      provider: string;
      provider_user_id: string;
      nickname: string | null;
      avatar: string | null;
      email: string | null;
    }>();

  if (!row) return null;
  return {
    sessionId: row.session_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    user: {
      id: row.user_id,
      provider: row.provider as OAuthProvider,
      providerUserId: row.provider_user_id,
      nickname: row.nickname ?? undefined,
      avatar: row.avatar ?? undefined,
      email: row.email ?? undefined
    }
  };
}

/** Removes a session row from D1 (logout). */
export async function deleteSessionRow(
  db: D1Database,
  sessionId: string
): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE id = ?1").bind(sessionId).run();
}

export { TTL_MS };
