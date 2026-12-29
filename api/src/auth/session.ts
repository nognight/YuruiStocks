import type { AuthSessionUser, OAuthProvider } from "./types.js";
import { randomToken } from "./uuid.js";
import {
  TTL_MS,
  type DurableSession,
  deleteSessionRow,
  loadSessionRow,
  saveSessionRow
} from "./store.js";

/**
 * Hot login-session store backed by Cloudflare KV with a 7-day TTL.
 *
 * Read path (by design, in order):
 *   1. KV cache (hot) — fast, no DB read.
 *   2. If KV miss, fall back to the D1 `sessions` table (durable copy).
 *   3. If the DB session exists, refresh the KV cache and return it.
 *   4. If no session anywhere, the caller redirects to the login page.
 */

const SESSION_PREFIX = "session:";

export interface SessionStore {
  create(user: AuthSessionUser): Promise<DurableSession>;
  get(sessionId: string): Promise<DurableSession | null>;
  destroy(sessionId: string): Promise<void>;
}

export function createSessionStore(
  db: D1Database,
  kv: KVNamespace
): SessionStore {
  return {
    async create(user) {
      const now = Date.now();
      const session: DurableSession = {
        sessionId: randomToken(32),
        user,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + TTL_MS).toISOString()
      };
      // Hot path: write to KV with a 7-day TTL.
      await kv.put(SESSION_PREFIX + session.sessionId, JSON.stringify(session), {
        expirationTtl: Math.floor(TTL_MS / 1000)
      });
      // Durable copy in D1 so we can recover when KV is cold.
      await saveSessionRow(db, session);
      return session;
    },

    async get(sessionId) {
      if (!sessionId) return null;

      // 1. Hot KV cache.
      const cached = await kv.get(SESSION_PREFIX + sessionId);
      if (cached) {
        try {
          const parsed = JSON.parse(cached) as DurableSession;
          if (new Date(parsed.expiresAt).getTime() > Date.now()) {
            return parsed;
          }
          // Expired — clean up both KV and D1.
          await kv.delete(SESSION_PREFIX + sessionId);
          await deleteSessionRow(db, sessionId);
          return null;
        } catch {
          // corrupt cache; fall through to DB
        }
      }

      // 2. DB fallback.
      const row = await loadSessionRow(db, sessionId);
      if (!row) return null;
      const remainingMs = new Date(row.expiresAt).getTime() - Date.now();
      if (remainingMs <= 0) {
        await deleteSessionRow(db, sessionId);
        return null;
      }

      // 3. Re-hydrate the KV cache with remaining TTL (KV minimum is 60s).
      const remainingSec = Math.max(60, Math.floor(remainingMs / 1000));
      await kv.put(SESSION_PREFIX + sessionId, JSON.stringify(row), {
        expirationTtl: remainingSec
      });
      return row;
    },

    async destroy(sessionId) {
      await kv.delete(SESSION_PREFIX + sessionId);
      await deleteSessionRow(db, sessionId);
    }
  };
}

/** Cookie helpers (HttpOnly, 7-day lifetime, cross-site aware). */
export const SESSION_COOKIE = "yuruistocks_session";

export function sessionCookieOptions(secure = true): {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "None" | "Lax";
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure,
    // Cross-site requests (e.g. Vercel frontend -> Cloudflare Workers API)
    // require SameSite=None; Secure. Local HTTP dev uses SameSite=Lax.
    sameSite: secure ? "None" : "Lax",
    path: "/",
    maxAge: Math.floor(TTL_MS / 1000)
  };
}

export function formatSessionCookie(token: string, secure = true): string {
  const o = sessionCookieOptions(secure);
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "HttpOnly",
    `SameSite=${o.sameSite}`,
    `Path=${o.path}`,
    `Max-Age=${o.maxAge}`
  ];
  if (o.secure) parts.push("Secure");
  return parts.join("; ");
}

export function formatClearSessionCookie(secure = true): string {
  const o = sessionCookieOptions(secure);
  const parts = [
    `${SESSION_COOKIE}=`,
    "HttpOnly",
    `SameSite=${o.sameSite}`,
    `Path=${o.path}`,
    "Max-Age=0"
  ];
  if (o.secure) parts.push("Secure");
  return parts.join("; ");
}

export function readSessionCookie(
  header: string | undefined
): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE && rest.length) {
      return rest.join("=");
    }
  }
  return null;
}

/** Type guard to keep imports consistent. */
export type { OAuthProvider, AuthSessionUser };
