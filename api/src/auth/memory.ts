/**
 * Lightweight in-memory KV and D1 adapters for local Node development
 * (`npm run dev -w api`) and unit tests.
 *
 * Production and `npm run dev:worker -w api` use real Cloudflare D1 + KV.
 */

interface KvEntry {
  value: string;
  expiresAt?: number;
}

/** Creates an in-memory KVNamespace supporting get, put (with expirationTtl), and delete. */
export function createMemoryKV(): KVNamespace {
  const map = new Map<string, KvEntry>();

  const kv = {
    async get(key: string): Promise<string | null> {
      const entry = map.get(key);
      if (!entry) return null;
      if (entry.expiresAt !== undefined && Date.now() >= entry.expiresAt) {
        map.delete(key);
        return null;
      }
      return entry.value;
    },
    async put(
      key: string,
      value: string,
      options?: { expirationTtl?: number; expiration?: number }
    ): Promise<void> {
      let expiresAt: number | undefined;
      if (options?.expirationTtl !== undefined) {
        expiresAt = Date.now() + options.expirationTtl * 1000;
      } else if (options?.expiration !== undefined) {
        expiresAt = options.expiration * 1000;
      }
      map.set(key, { value: String(value), expiresAt });
    },
    async delete(key: string): Promise<void> {
      map.delete(key);
    }
  };

  return kv as unknown as KVNamespace;
}

interface OAuthAccountRow {
  user_id: string;
  provider: string;
  provider_user_id: string;
  nickname: string | null;
  avatar: string | null;
  email: string | null;
  access_token: string | null;
  refresh_token: string | null;
  token_expires_at: number | null;
  raw_profile: string | null;
}

interface SessionRow {
  id: string;
  user_id: string;
  provider: string;
  created_at: string;
  expires_at: string;
}

interface WatchlistDbRow {
  id: string;
  user_id: string;
  mark: string;
  created_at: string;
  updated_at: string;
}

interface UserSettingsDbRow {
  user_id: string;
  data: string;
  updated_at: string;
}

/** Creates an in-memory D1Database matching the queries in auth/store.ts and profile/store.ts. */
export function createMemoryD1(): D1Database {
  const users = new Set<string>();
  const accounts: OAuthAccountRow[] = [];
  const sessions = new Map<string, SessionRow>();
  const watchlists = new Map<string, WatchlistDbRow>();
  const watchlistStocks = new Map<string, string[]>();
  const userSettings = new Map<string, UserSettingsDbRow>();

  function execute(sql: string, params: unknown[]) {
    const q = sql.replace(/\s+/g, " ").trim();

    if (q.startsWith("SELECT user_id FROM oauth_accounts WHERE provider = ?1")) {
      const [provider, providerUserId] = params as [string, string];
      const found = accounts.find(
        (a) => a.provider === provider && a.provider_user_id === providerUserId
      );
      return { first: found ? { user_id: found.user_id } : null, results: [], changes: 0 };
    }

    if (q.startsWith("SELECT nickname, avatar, email FROM oauth_accounts WHERE provider = ?1")) {
      const [provider, providerUserId] = params as [string, string];
      const found = accounts.find(
        (a) => a.provider === provider && a.provider_user_id === providerUserId
      );
      return {
        first: found
          ? { nickname: found.nickname, avatar: found.avatar, email: found.email }
          : null,
        results: [],
        changes: 0
      };
    }

    if (q.startsWith("INSERT INTO users (id) VALUES (?1)")) {
      users.add(String(params[0]));
      return { first: null, results: [], changes: 1 };
    }

    if (q.startsWith("INSERT INTO oauth_accounts")) {
      const [
        user_id,
        provider,
        provider_user_id,
        nickname,
        avatar,
        email,
        access_token,
        refresh_token,
        token_expires_at,
        raw_profile
      ] = params as [
        string,
        string,
        string,
        string | null,
        string | null,
        string | null,
        string | null,
        string | null,
        number | null,
        string | null
      ];
      const existing = accounts.find(
        (a) => a.provider === provider && a.provider_user_id === provider_user_id
      );
      if (existing) {
        existing.nickname = nickname ?? existing.nickname;
        existing.avatar = avatar ?? existing.avatar;
        existing.email = email ?? existing.email;
        existing.access_token = access_token ?? existing.access_token;
        existing.refresh_token = refresh_token ?? existing.refresh_token;
        existing.token_expires_at = token_expires_at ?? existing.token_expires_at;
        existing.raw_profile = raw_profile;
      } else {
        accounts.push({
          user_id,
          provider,
          provider_user_id,
          nickname,
          avatar,
          email,
          access_token,
          refresh_token,
          token_expires_at,
          raw_profile
        });
      }
      return { first: null, results: [], changes: 1 };
    }

    if (q.startsWith("INSERT INTO sessions")) {
      const [id, user_id, provider, created_at, expires_at] = params as [
        string,
        string,
        string,
        string,
        string
      ];
      sessions.set(id, { id, user_id, provider, created_at, expires_at });
      return { first: null, results: [], changes: 1 };
    }

    if (q.startsWith("SELECT s.id AS session_id")) {
      const [sessionId] = params as [string];
      const s = sessions.get(sessionId);
      if (!s || !users.has(s.user_id)) {
        return { first: null, results: [], changes: 0 };
      }
      const acc = accounts.find(
        (a) => a.user_id === s.user_id && a.provider === s.provider
      );
      if (!acc) return { first: null, results: [], changes: 0 };
      return {
        first: {
          session_id: s.id,
          created_at: s.created_at,
          expires_at: s.expires_at,
          user_id: s.user_id,
          provider: acc.provider,
          provider_user_id: acc.provider_user_id,
          nickname: acc.nickname,
          avatar: acc.avatar,
          email: acc.email
        },
        results: [],
        changes: 0
      };
    }

    if (q.startsWith("DELETE FROM sessions WHERE id = ?1")) {
      const existed = sessions.delete(String(params[0]));
      return { first: null, results: [], changes: existed ? 1 : 0 };
    }

    if (q.startsWith("SELECT w.id, w.user_id, w.mark, w.created_at, w.updated_at FROM watchlists")) {
      const [userId] = params as [string];
      const results = Array.from(watchlists.values())
        .filter((w) => w.user_id === userId)
        .sort((a, b) => a.created_at.localeCompare(b.created_at));
      return { first: results[0] ?? null, results, changes: 0 };
    }

    if (q.startsWith("SELECT id, user_id, mark, created_at, updated_at FROM watchlists WHERE id = ?1")) {
      const [id, userId] = params as [string, string];
      const wl = watchlists.get(id);
      const found = wl && wl.user_id === userId ? wl : null;
      return { first: found, results: found ? [found] : [], changes: 0 };
    }

    if (q.startsWith("SELECT code FROM watchlist_stocks WHERE watchlist_id = ?1")) {
      const [watchlistId] = params as [string];
      const codes = (watchlistStocks.get(watchlistId) ?? []).map((code) => ({ code }));
      return { first: codes[0] ?? null, results: codes, changes: 0 };
    }

    if (q.startsWith("INSERT INTO watchlists")) {
      const [id, user_id, mark, now] = params as [string, string, string, string];
      watchlists.set(id, { id, user_id, mark, created_at: now, updated_at: now });
      watchlistStocks.set(id, []);
      return { first: null, results: [], changes: 1 };
    }

    if (q.startsWith("UPDATE watchlists SET mark = ?1")) {
      const [mark, id, userId] = params as [string, string, string];
      const wl = watchlists.get(id);
      if (!wl || wl.user_id !== userId) return { first: null, results: [], changes: 0 };
      wl.mark = mark;
      wl.updated_at = new Date().toISOString();
      return { first: null, results: [], changes: 1 };
    }

    if (q.startsWith("DELETE FROM watchlists WHERE id = ?1")) {
      const [id, userId] = params as [string, string];
      const wl = watchlists.get(id);
      if (!wl || wl.user_id !== userId) return { first: null, results: [], changes: 0 };
      watchlists.delete(id);
      watchlistStocks.delete(id);
      return { first: null, results: [], changes: 1 };
    }

    if (q.startsWith("INSERT OR IGNORE INTO watchlist_stocks")) {
      const [watchlistId, code] = params as [string, string];
      const list = watchlistStocks.get(watchlistId) ?? [];
      if (!list.includes(code)) {
        list.push(code);
        watchlistStocks.set(watchlistId, list);
        return { first: null, results: [], changes: 1 };
      }
      return { first: null, results: [], changes: 0 };
    }

    if (q.startsWith("UPDATE watchlists SET updated_at = datetime('now') WHERE id = ?1")) {
      const [id] = params as [string];
      const wl = watchlists.get(id);
      if (wl) wl.updated_at = new Date().toISOString();
      return { first: null, results: [], changes: wl ? 1 : 0 };
    }

    if (q.startsWith("DELETE FROM watchlist_stocks WHERE watchlist_id = ?1")) {
      const [watchlistId, code] = params as [string, string];
      const list = watchlistStocks.get(watchlistId) ?? [];
      const next = list.filter((c) => c !== code);
      watchlistStocks.set(watchlistId, next);
      return { first: null, results: [], changes: list.length - next.length };
    }

    if (q.startsWith("SELECT user_id, data, updated_at FROM user_settings WHERE user_id = ?1")) {
      const [userId] = params as [string];
      const row = userSettings.get(userId) ?? null;
      return { first: row, results: row ? [row] : [], changes: 0 };
    }

    if (q.startsWith("INSERT INTO user_settings")) {
      const [user_id, data] = params as [string, string];
      userSettings.set(user_id, {
        user_id,
        data,
        updated_at: new Date().toISOString()
      });
      return { first: null, results: [], changes: 1 };
    }

    throw new Error(`Unsupported in-memory D1 query: ${q}`);
  }

  const db = {
    prepare(sql: string) {
      let bound: unknown[] = [];
      const stmt = {
        bind(...params: unknown[]) {
          bound = params;
          return stmt;
        },
        async first<T>() {
          return execute(sql, bound).first as T | null;
        },
        async all<T>() {
          return { results: execute(sql, bound).results as T[], success: true };
        },
        async run() {
          const { changes } = execute(sql, bound);
          return { success: true, meta: { changes } };
        }
      };
      return stmt;
    }
  };

  return db as unknown as D1Database;
}
