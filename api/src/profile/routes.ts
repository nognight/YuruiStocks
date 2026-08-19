/**
 * REST routes for the user profile feature (watchlists + user_settings).
 *
 * All endpoints require an authenticated session (see `requireUser`).
 *
 *   GET    /api/profile/me                 -> user id (helper for the client)
 *   GET    /api/watchlists                 -> list the current user's watchlists
 *   POST   /api/watchlists                 -> create a watchlist  { mark }
 *   GET    /api/watchlists/:id             -> get one watchlist with stocks
 *   PATCH  /api/watchlists/:id             -> rename mark          { mark }
 *   DELETE /api/watchlists/:id             -> delete a watchlist
 *   POST   /api/watchlists/:id/stocks      -> add a stock          { code }
 *   DELETE /api/watchlists/:id/stocks/:code -> remove a stock
 *   GET    /api/user-settings              -> get the current user's settings
 *   PUT    /api/user-settings              -> upsert settings       { data }
 *
 * The session cookie is read with the same helpers used by the auth module.
 */
import { Hono } from "hono";
import type { AuthEnv } from "../auth/types.js";
import { createSessionStore, readSessionCookie } from "../auth/session.js";
import {
  listWatchlists,
  getWatchlist,
  createWatchlist,
  updateWatchlistMark,
  deleteWatchlist,
  addStockToWatchlist,
  removeStockFromWatchlist,
  getUserSettings,
  setUserSettings
} from "./store.js";

export function profileRoutes(): Hono<{ Bindings: AuthEnv }> {
  const router = new Hono<{ Bindings: AuthEnv }>();

  /** Resolves the current session user id, or responds 401 and returns null. */
  async function requireUser(c: {
    env: AuthEnv;
    req: { header(name: string): string | undefined };
    json: (body: unknown, status?: number) => unknown;
  }): Promise<string | null> {
    const sessionId = readSessionCookie(c.req.header("cookie"));
    if (!sessionId) {
      c.json({ error: "Unauthorized — please sign in first." }, 401);
      return null;
    }
    const store = createSessionStore(c.env.DB, c.env.SESSIONS);
    const session = await store.get(sessionId);
    if (!session) {
      c.json({ error: "Session expired — please sign in again." }, 401);
      return null;
    }
    return session.user.id;
  }

  // GET /api/watchlists
  router.get("/watchlists", async (c) => {
    const userId = await requireUser(c);
    if (!userId) return c.body(null, 401);
    const lists = await listWatchlists(c.env.DB, userId);
    return c.json({ watchlists: lists });
  });

  // POST /api/watchlists  { mark }
  router.post("/watchlists", async (c) => {
    const userId = await requireUser(c);
    if (!userId) return c.body(null, 401);
    const body = await c.req.json().catch(() => ({}));
    const mark = typeof body.mark === "string" ? body.mark : "";
    const wl = await createWatchlist(c.env.DB, userId, mark);
    return c.json({ watchlist: wl }, 201);
  });

  // GET /api/watchlists/:id
  router.get("/watchlists/:id", async (c) => {
    const userId = await requireUser(c);
    if (!userId) return c.body(null, 401);
    const wl = await getWatchlist(c.env.DB, userId, c.req.param("id"));
    if (!wl) return c.json({ error: "Watchlist not found" }, 404);
    return c.json({ watchlist: wl });
  });

  // PATCH /api/watchlists/:id  { mark }
  router.patch("/watchlists/:id", async (c) => {
    const userId = await requireUser(c);
    if (!userId) return c.body(null, 401);
    const body = await c.req.json().catch(() => ({}));
    const mark = typeof body.mark === "string" ? body.mark : "";
    const ok = await updateWatchlistMark(c.env.DB, userId, c.req.param("id"), mark);
    if (!ok) return c.json({ error: "Watchlist not found" }, 404);
    const wl = await getWatchlist(c.env.DB, userId, c.req.param("id"));
    return c.json({ watchlist: wl });
  });

  // DELETE /api/watchlists/:id
  router.delete("/watchlists/:id", async (c) => {
    const userId = await requireUser(c);
    if (!userId) return c.body(null, 401);
    const ok = await deleteWatchlist(c.env.DB, userId, c.req.param("id"));
    if (!ok) return c.json({ error: "Watchlist not found" }, 404);
    return c.json({ ok: true });
  });

  // POST /api/watchlists/:id/stocks  { code }
  router.post("/watchlists/:id/stocks", async (c) => {
    const userId = await requireUser(c);
    if (!userId) return c.body(null, 401);
    const body = await c.req.json().catch(() => ({}));
    const code = typeof body.code === "string" ? body.code : "";
    const wl = await addStockToWatchlist(c.env.DB, userId, c.req.param("id"), code);
    if (!wl) return c.json({ error: "Watchlist not found" }, 404);
    return c.json({ watchlist: wl });
  });

  // DELETE /api/watchlists/:id/stocks/:code
  router.delete("/watchlists/:id/stocks/:code", async (c) => {
    const userId = await requireUser(c);
    if (!userId) return c.body(null, 401);
    const wl = await removeStockFromWatchlist(
      c.env.DB,
      userId,
      c.req.param("id"),
      c.req.param("code")
    );
    if (!wl) return c.json({ error: "Watchlist not found" }, 404);
    return c.json({ watchlist: wl });
  });

  // GET /api/user-settings
  router.get("/user-settings", async (c) => {
    const userId = await requireUser(c);
    if (!userId) return c.body(null, 401);
    const settings = await getUserSettings(c.env.DB, userId);
    return c.json({ settings });
  });

  // PUT /api/user-settings  { data: { ... } }
  router.put("/user-settings", async (c) => {
    const userId = await requireUser(c);
    if (!userId) return c.body(null, 401);
    const body = await c.req.json().catch(() => ({}));
    const data =
      body.data && typeof body.data === "object" && !Array.isArray(body.data)
        ? (body.data as Record<string, unknown>)
        : {};
    const settings = await setUserSettings(c.env.DB, userId, data);
    return c.json({ settings });
  });

  return router;
}
