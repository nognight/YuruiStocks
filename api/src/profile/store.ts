/**
 * D1 persistence layer for watchlists and user_settings.
 *
 * Data model:
 *   users (1) ──< watchlists (1) ──< watchlist_stocks
 *   users (1) ──< user_settings (1)
 */
import type { Watchlist, WatchlistRow, UserSettings } from "./types.js";
import { uuidv7 } from "../auth/uuid.js";

/** Lists all watchlists owned by a user, each with its stocks. */
export async function listWatchlists(
  db: D1Database,
  userId: string
): Promise<Watchlist[]> {
  const rows = await db
    .prepare(
      `SELECT w.id, w.user_id, w.mark, w.created_at, w.updated_at
         FROM watchlists w
        WHERE w.user_id = ?1
        ORDER BY w.created_at ASC`
    )
    .bind(userId)
    .all<WatchlistRow>();

  const result: Watchlist[] = [];
  for (const row of rows.results ?? []) {
    result.push(await hydrateWatchlist(db, row));
  }
  return result;
}

/** Returns a single watchlist by id, or null if not found / not owned. */
export async function getWatchlist(
  db: D1Database,
  userId: string,
  watchlistId: string
): Promise<Watchlist | null> {
  const row = await db
    .prepare(
      `SELECT id, user_id, mark, created_at, updated_at
         FROM watchlists WHERE id = ?1 AND user_id = ?2 LIMIT 1`
    )
    .bind(watchlistId, userId)
    .first<WatchlistRow>();
  if (!row) return null;
  return hydrateWatchlist(db, row);
}

async function hydrateWatchlist(
  db: D1Database,
  row: WatchlistRow
): Promise<Watchlist> {
  const stocksRes = await db
    .prepare(
      "SELECT code FROM watchlist_stocks WHERE watchlist_id = ?1 ORDER BY created_at ASC"
    )
    .bind(row.id)
    .all<{ code: string }>();
  return {
    id: row.id,
    userId: row.user_id,
    mark: row.mark,
    stocks: (stocksRes.results ?? []).map((s) => s.code),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/** Creates a new watchlist for a user. */
export async function createWatchlist(
  db: D1Database,
  userId: string,
  mark: string
): Promise<Watchlist> {
  const id = uuidv7();
  const now = new Date().toISOString();
  await db
    .prepare(
      "INSERT INTO watchlists (id, user_id, mark, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)"
    )
    .bind(id, userId, mark ?? "", now)
    .run();
  return {
    id,
    userId,
    mark: mark ?? "",
    stocks: [],
    createdAt: now,
    updatedAt: now
  };
}

/** Renames / re-labels a watchlist. Returns true if it existed and was owned. */
export async function updateWatchlistMark(
  db: D1Database,
  userId: string,
  watchlistId: string,
  mark: string
): Promise<boolean> {
  const res = await db
    .prepare(
      "UPDATE watchlists SET mark = ?1, updated_at = datetime('now') WHERE id = ?2 AND user_id = ?3"
    )
    .bind(mark ?? "", watchlistId, userId)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

/** Deletes a watchlist (stocks cascade). Returns true if it existed. */
export async function deleteWatchlist(
  db: D1Database,
  userId: string,
  watchlistId: string
): Promise<boolean> {
  const res = await db
    .prepare("DELETE FROM watchlists WHERE id = ?1 AND user_id = ?2")
    .bind(watchlistId, userId)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

/**
 * Adds a stock code to a watchlist. Returns the updated watchlist, or null
 * if the watchlist doesn't exist / isn't owned by the user.
 */
export async function addStockToWatchlist(
  db: D1Database,
  userId: string,
  watchlistId: string,
  code: string
): Promise<Watchlist | null> {
  const wl = await getWatchlist(db, userId, watchlistId);
  if (!wl) return null;
  const normalized = code.trim().toUpperCase();
  if (!normalized) return wl;

  await db
    .prepare(
      "INSERT OR IGNORE INTO watchlist_stocks (watchlist_id, code) VALUES (?1, ?2)"
    )
    .bind(watchlistId, normalized)
    .run();
  await db
    .prepare("UPDATE watchlists SET updated_at = datetime('now') WHERE id = ?1")
    .bind(watchlistId)
    .run();
  return getWatchlist(db, userId, watchlistId);
}

/**
 * Removes a stock code from a watchlist. Returns the updated watchlist, or
 * null if the watchlist doesn't exist / isn't owned by the user.
 */
export async function removeStockFromWatchlist(
  db: D1Database,
  userId: string,
  watchlistId: string,
  code: string
): Promise<Watchlist | null> {
  const wl = await getWatchlist(db, userId, watchlistId);
  if (!wl) return null;
  const normalized = code.trim().toUpperCase();
  await db
    .prepare(
      "DELETE FROM watchlist_stocks WHERE watchlist_id = ?1 AND code = ?2"
    )
    .bind(watchlistId, normalized)
    .run();
  await db
    .prepare("UPDATE watchlists SET updated_at = datetime('now') WHERE id = ?1")
    .bind(watchlistId)
    .run();
  return getWatchlist(db, userId, watchlistId);
}

/** Reads a user's settings (defaults to an empty object). */
export async function getUserSettings(
  db: D1Database,
  userId: string
): Promise<UserSettings> {
  const row = await db
    .prepare(
      "SELECT user_id, data, updated_at FROM user_settings WHERE user_id = ?1 LIMIT 1"
    )
    .bind(userId)
    .first<{ user_id: string; data: string; updated_at: string }>();
  if (!row) {
    return { userId, data: {}, updatedAt: "" };
  }
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(row.data || "{}");
  } catch {
    parsed = {};
  }
  return { userId: row.user_id, data: parsed, updatedAt: row.updated_at };
}

/**
 * Upserts a user's settings (merges with existing data). `data` must be a
 * JSON-serializable object. Returns the updated settings.
 */
export async function setUserSettings(
  db: D1Database,
  userId: string,
  data: Record<string, unknown>
): Promise<UserSettings> {
  const existing = await getUserSettings(db, userId);
  const merged = { ...existing.data, ...(data ?? {}) };
  const json = JSON.stringify(merged);
  await db
    .prepare(
      `INSERT INTO user_settings (user_id, data, created_at, updated_at)
       VALUES (?1, ?2, datetime('now'), datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET
         data = excluded.data,
         updated_at = datetime('now')`
    )
    .bind(userId, json)
    .run();
  return { userId, data: merged, updatedAt: new Date().toISOString() };
}
