"use client";

import { useCallback, useEffect, useState } from "react";
import { authed } from "../lib/api";

export interface Watchlist {
  id: string;
  userId: string;
  mark: string;
  stocks: string[];
  createdAt: string;
  updatedAt: string;
}

interface WatchlistsResponse {
  watchlists?: Watchlist[];
  error?: string;
}

/**
 * Star button + popup to add the current stock to one of the user's
 * watchlists. If the user is a guest, shows a hint to sign in. If the user
 * has no watchlists yet, lets them create the first one inline.
 */
export default function WatchlistPicker({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  const [watchlists, setWatchlists] = useState<Watchlist[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [authNeeded, setAuthNeeded] = useState(false);
  const [newMark, setNewMark] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    const res = await authed<WatchlistsResponse>("/api/watchlists");
    setLoading(false);
    if (!res.ok || !res.data) {
      if (res.status === 401) setAuthNeeded(true);
      setWatchlists([]);
      return;
    }
    setAuthNeeded(false);
    setWatchlists(res.data.watchlists || []);
  }, []);

  useEffect(() => {
    if (open) refresh();
  }, [open, refresh]);

  async function addStock(wlId: string) {
    setMessage(null);
    const res = await authed<{ watchlist?: Watchlist; error?: string }>(
      `/api/watchlists/${wlId}/stocks`,
      { method: "POST", body: JSON.stringify({ code }) }
    );
    if (res.ok) {
      setMessage(`Added ${code} ✓`);
      await refresh();
    } else {
      setMessage(res.data?.error || "Failed to add stock");
    }
  }

  async function createAndAdd() {
    const mark = newMark.trim() || "New List";
    setMessage(null);
    const res = await authed<{ watchlist?: Watchlist; error?: string }>(
      "/api/watchlists",
      { method: "POST", body: JSON.stringify({ mark }) }
    );
    if (res.ok && res.data?.watchlist) {
      await addStock(res.data.watchlist.id);
      setNewMark("");
    } else {
      setMessage(res.data?.error || "Failed to create watchlist");
    }
  }

  const alreadyIn = (wl: Watchlist) =>
    wl.stocks.some((s) => s.toUpperCase() === code.toUpperCase());

  return (
    <div style={{ position: "relative", display: "inline-block" }}>
      <button
        className="pixel-btn"
        title="Add to watchlist"
        onClick={() => {
          setOpen((o) => !o);
          setMessage(null);
        }}
        style={{ fontSize: "0.9rem", padding: "0.5rem 0.7rem" }}
      >
        {open ? "★" : "☆"}
      </button>

      {open && (
        <div
          className="pixel-panel"
          style={{
            position: "absolute",
            right: 0,
            top: "110%",
            zIndex: 10,
            width: 260,
            padding: "0.9rem"
          }}
        >
          <div
            style={{
              fontSize: "0.6rem",
              color: "var(--accent)",
              marginBottom: "0.6rem"
            }}
          >
            ▸ ADD {code} TO WATCHLIST
          </div>

          {authNeeded ? (
            <div style={{ fontSize: "0.55rem", color: "var(--down)" }}>
              Please sign in to use watchlists.
            </div>
          ) : (
            <>
              {watchlists.map((wl) => (
                <div
                  key={wl.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.4rem",
                    marginBottom: "0.4rem"
                  }}
                >
                  <span style={{ fontSize: "0.6rem" }}>{wl.mark || "Untitled"}</span>
                  <button
                    className="pixel-btn"
                    style={{ fontSize: "0.5rem", padding: "0.3rem 0.5rem" }}
                    disabled={alreadyIn(wl)}
                    onClick={() => addStock(wl.id)}
                  >
                    {alreadyIn(wl) ? "✓ IN LIST" : "ADD"}
                  </button>
                </div>
              ))}

              {watchlists.length === 0 && (
                <div style={{ fontSize: "0.55rem", color: "var(--accent-2)" }}>
                  No watchlists yet.
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  gap: "0.4rem",
                  marginTop: "0.6rem",
                  borderTop: "2px solid var(--border)",
                  paddingTop: "0.6rem"
                }}
              >
                <input
                  className="pixel-input"
                  placeholder="New list mark"
                  value={newMark}
                  onChange={(e) => setNewMark(e.target.value)}
                  style={{ fontSize: "0.5rem", padding: "0.4rem" }}
                />
                <button
                  className="pixel-btn"
                  style={{ fontSize: "0.5rem", padding: "0.4rem 0.6rem" }}
                  onClick={createAndAdd}
                >
                  + NEW
                </button>
              </div>

              {message && (
                <div style={{ fontSize: "0.5rem", color: "var(--up)", marginTop: "0.5rem" }}>
                  {message}
                </div>
              )}
              {loading && (
                <div style={{ fontSize: "0.5rem", color: "var(--accent-2)", marginTop: "0.4rem" }}>
                  <span className="blink">SYNCING...</span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
