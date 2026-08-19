/**
 * Types for the user profile feature: watchlists and user_settings.
 */

/** A user-owned watchlist. */
export interface Watchlist {
  id: string;
  userId: string;
  /** User-defined label for the watchlist, e.g. "Tech". */
  mark: string;
  stocks: string[];
  createdAt: string;
  updatedAt: string;
}

/** A single row from the watchlists table (without joined stocks). */
export interface WatchlistRow {
  id: string;
  user_id: string;
  mark: string;
  created_at: string;
  updated_at: string;
}

/** user_settings row. `data` holds a JSON object (may be empty). */
export interface UserSettings {
  userId: string;
  /** Arbitrary JSON object, e.g. { address: "..." }. */
  data: Record<string, unknown>;
  updatedAt: string;
}
