"use client";

import { useCallback, useEffect, useState } from "react";
import { authed, API_BASE_URL } from "../../lib/api";
import AuthPanel, { type AuthUser } from "../../components/AuthPanel";
import type { Watchlist } from "../../components/WatchlistPicker";
import CombinationChart, {
  type ComparisonSeries
} from "../../components/CombinationChart";

interface ProfileResponse {
  authenticated?: boolean;
  user?: {
    id: string;
    nickname?: string;
    avatar?: string;
    email?: string;
    provider: string;
  } | null;
  error?: string;
}

interface WatchlistsResponse {
  watchlists?: Watchlist[];
  error?: string;
}

interface SettingsResponse {
  settings?: { userId: string; data: Record<string, unknown>; updatedAt: string };
  error?: string;
}

/** Profile page: shows the signed-in user's settings and watchlists. */
export default function ProfilePage() {
  const [me, setMe] = useState<ProfileResponse["user"] | null>(null);
  const [watchlists, setWatchlists] = useState<Watchlist[]>([]);
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [message, setMessage] = useState<string | null>(null);

  // form states
  const [address, setAddress] = useState("");
  const [newMark, setNewMark] = useState("");
  const [stockInput, setStockInput] = useState<Record<string, string>>({});
  const [renaming, setRenaming] = useState<Record<string, boolean>>({});

  // per-watchlist combination chart state
  const [chartOpen, setChartOpen] = useState<Record<string, boolean>>({});
  const [chartData, setChartData] = useState<Record<string, ComparisonSeries[]>>({});
  const [chartLoading, setChartLoading] = useState<Record<string, boolean>>({});
  const [chartError, setChartError] = useState<Record<string, string | null>>({});

  const loadAll = useCallback(async () => {
    const meRes = await authed<ProfileResponse>("/api/auth/me");
    if (meRes.data?.authenticated && meRes.data.user) {
      setMe(meRes.data.user);
      const [wlRes, setRes] = await Promise.all([
        authed<WatchlistsResponse>("/api/watchlists"),
        authed<SettingsResponse>("/api/user-settings")
      ]);
      setWatchlists(wlRes.data?.watchlists || []);
      if (setRes.data?.settings) {
        setSettings(setRes.data.settings.data || {});
        if (typeof setRes.data.settings.data.address === "string") {
          setAddress(setRes.data.settings.data.address);
        }
      }
    } else {
      setMe(null);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAuthChange = useCallback(
    (user: AuthUser | null) => {
      if (user) {
        loadAll();
      } else {
        setMe(null);
        setWatchlists([]);
        setSettings({});
      }
    },
    [loadAll]
  );

  async function logout() {
    await authed("/api/auth/logout", { method: "POST" });
    setMe(null);
    setWatchlists([]);
    setSettings({});
  }

  async function saveSettings() {
    setMessage(null);
    const data = { ...settings, address: address.trim() };
    const res = await authed<SettingsResponse>("/api/user-settings", {
      method: "PUT",
      body: JSON.stringify({ data })
    });
    if (res.ok && res.data?.settings) {
      setSettings(res.data.settings.data);
      setMessage("Settings saved ✓");
    } else {
      setMessage("Failed to save settings");
    }
  }

  async function createWatchlist() {
    setMessage(null);
    const res = await authed<{ watchlist?: Watchlist; error?: string }>(
      "/api/watchlists",
      { method: "POST", body: JSON.stringify({ mark: newMark.trim() }) }
    );
    if (res.ok && res.data?.watchlist) {
      setWatchlists((ws) => [...ws, res.data!.watchlist!]);
      setNewMark("");
    } else {
      setMessage(res.data?.error || "Failed to create watchlist");
    }
  }

  async function deleteWatchlist(id: string) {
    setMessage(null);
    const res = await authed<{ ok?: boolean; error?: string }>(
      `/api/watchlists/${id}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setWatchlists((ws) => ws.filter((w) => w.id !== id));
    } else {
      setMessage(res.data?.error || "Failed to delete watchlist");
    }
  }

  async function renameWatchlist(wl: Watchlist) {
    setMessage(null);
    const mark = (stockInput[`rename:${wl.id}`] ?? wl.mark).trim();
    const res = await authed<{ watchlist?: Watchlist; error?: string }>(
      `/api/watchlists/${wl.id}`,
      { method: "PATCH", body: JSON.stringify({ mark }) }
    );
    if (res.ok && res.data?.watchlist) {
      setWatchlists((ws) =>
        ws.map((w) => (w.id === wl.id ? res.data!.watchlist! : w))
      );
      setRenaming((r) => ({ ...r, [wl.id]: false }));
    } else {
      setMessage(res.data?.error || "Failed to rename watchlist");
    }
  }

  async function loadCombinationChart(wl: Watchlist) {
    const id = wl.id;
    if (wl.stocks.length === 0) {
      setChartData((d) => ({ ...d, [id]: [] }));
      setChartError((e) => ({
        ...e,
        [id]: "This watchlist is empty — add some stocks first."
      }));
      return;
    }

    setChartLoading((l) => ({ ...l, [id]: true }));
    setChartError((e) => ({ ...e, [id]: null }));
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/stocks/compare?codes=${encodeURIComponent(
          wl.stocks.join(",")
        )}&days=120`
      );
      const body = await res.json();
      if (!res.ok) {
        setChartError((e) => ({ ...e, [id]: body.error || "Failed to load chart" }));
      } else {
        setChartData((d) => ({ ...d, [id]: body.series || [] }));
        if (!body.series || body.series.length === 0) {
          setChartError((e) => ({ ...e, [id]: "No data available for these stocks." }));
        }
      }
    } catch {
      setChartError((e) => ({ ...e, [id]: "Failed to fetch combined chart." }));
    } finally {
      setChartLoading((l) => ({ ...l, [id]: false }));
    }
  }

  async function addStock(id: string) {
    setMessage(null);
    const code = (stockInput[id] ?? "").trim().toUpperCase();
    if (!code) return;
    const res = await authed<{ watchlist?: Watchlist; error?: string }>(
      `/api/watchlists/${id}/stocks`,
      { method: "POST", body: JSON.stringify({ code }) }
    );
    if (res.ok && res.data?.watchlist) {
      const updated = res.data.watchlist;
      setWatchlists((ws) => ws.map((w) => (w.id === id ? updated : w)));
      setStockInput((s) => ({ ...s, [id]: "" }));
      // Invalidate cached chart and reload immediately if currently open.
      setChartData((d) => ({ ...d, [id]: [] }));
      if (chartOpen[id]) {
        void loadCombinationChart(updated);
      }
    } else {
      setMessage(res.data?.error || "Failed to add stock");
    }
  }

  async function toggleCombinationChart(wl: Watchlist) {
    const id = wl.id;
    const next = !chartOpen[id];
    setChartOpen((o) => ({ ...o, [id]: next }));
    if (!next) return;
    if (chartData[id] && chartData[id].length > 0) return; // already loaded
    await loadCombinationChart(wl);
  }

  async function removeStock(id: string, code: string) {
    setMessage(null);
    const res = await authed<{ watchlist?: Watchlist; error?: string }>(
      `/api/watchlists/${id}/stocks/${encodeURIComponent(code)}`,
      { method: "DELETE" }
    );
    if (res.ok && res.data?.watchlist) {
      const updated = res.data.watchlist;
      setWatchlists((ws) => ws.map((w) => (w.id === id ? updated : w)));
      setChartData((d) => ({ ...d, [id]: [] }));
      if (chartOpen[id]) {
        void loadCombinationChart(updated);
      }
    } else {
      setMessage(res.data?.error || "Failed to remove stock");
    }
  }

  if (!me) {
    return (
      <main style={{ maxWidth: 980, margin: "0 auto", padding: "2rem 1rem" }}>
        <AuthPanel onAuthChange={handleAuthChange} />
        <section className="pixel-panel" style={{ textAlign: "center" }}>
          <div style={{ fontSize: "1.2rem", marginBottom: "0.8rem" }}>🔒</div>
          <h1 style={{ fontSize: "0.8rem", marginBottom: "0.8rem" }}>
            PROFILE — SIGN IN REQUIRED
          </h1>
          <div style={{ fontSize: "0.6rem", color: "var(--accent-2)" }}>
            Please sign in above to view your settings and watchlists.
          </div>
          <a
            href="/"
            className="pixel-btn"
            style={{ display: "inline-block", marginTop: "1rem", textDecoration: "none" }}
          >
            ← BACK
          </a>
        </section>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 980, margin: "0 auto", padding: "2rem 1rem 4rem" }}>
      <header className="pixel-panel" style={{ marginBottom: "1.5rem" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.5rem"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            {me.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={me.avatar}
                alt="avatar"
                width={32}
                height={32}
                style={{ borderRadius: "50%", border: "2px solid var(--border)" }}
              />
            ) : (
              <span style={{ fontSize: "1.4rem" }}>👤</span>
            )}
            <div>
              <h1 style={{ fontSize: "0.8rem" }}>
                {me.nickname || me.email || "User"}
              </h1>
              <div style={{ fontSize: "0.5rem", color: "var(--accent-2)" }}>
                {me.provider.toUpperCase()} · ID {me.id.slice(0, 8)}…
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <button
              className="pixel-btn"
              onClick={logout}
              style={{ fontSize: "0.6rem" }}
            >
              LOGOUT
            </button>
            <a
              href="/"
              className="pixel-btn"
              style={{ textDecoration: "none", fontSize: "0.6rem" }}
            >
              ← MARKET
            </a>
          </div>
        </div>
      </header>

      {/* User settings */}
      <section className="pixel-panel" style={{ marginBottom: "1.5rem" }}>
        <div
          style={{
            fontSize: "0.6rem",
            color: "var(--accent)",
            marginBottom: "0.75rem"
          }}
        >
          ⚙ USER SETTINGS
        </div>
        <label style={{ fontSize: "0.55rem", color: "var(--accent-2)" }}>
          ADDRESS
        </label>
        <input
          className="pixel-input"
          placeholder="e.g. 123 Pixel St, Tokyo"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          style={{ marginTop: "0.4rem", marginBottom: "0.75rem" }}
        />
        <div style={{ fontSize: "0.55rem", color: "var(--accent-2)", marginBottom: "0.4rem" }}>
          EXTRA SETTINGS (JSON)
        </div>
        <pre
          style={{
            fontSize: "0.55rem",
            background: "var(--bg-dark)",
            padding: "0.6rem",
            border: "2px solid var(--border)",
            marginBottom: "0.75rem",
            overflowX: "auto"
          }}
        >
          {JSON.stringify(settings, null, 2)}
        </pre>
        <button className="pixel-btn" onClick={saveSettings}>
          SAVE SETTINGS
        </button>
      </section>

      {/* Watchlists */}
      <section className="pixel-panel">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            marginBottom: "0.75rem"
          }}
        >
          <span style={{ fontSize: "0.6rem", color: "var(--accent)" }}>
            ⭐ WATCHLISTS ({watchlists.length})
          </span>
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <input
              className="pixel-input"
              placeholder="New list mark"
              value={newMark}
              onChange={(e) => setNewMark(e.target.value)}
              style={{ fontSize: "0.5rem", padding: "0.4rem", width: 150 }}
            />
            <button className="pixel-btn" onClick={createWatchlist} style={{ fontSize: "0.55rem" }}>
              + NEW
            </button>
          </div>
        </div>

        {watchlists.length === 0 && (
          <div style={{ fontSize: "0.55rem", color: "var(--accent-2)" }}>
            No watchlists yet — create one above or use the ☆ star on any stock.
          </div>
        )}

        {watchlists.map((wl) => (
          <div
            key={wl.id}
            className="pixel-panel"
            style={{
              marginBottom: "0.9rem",
              padding: "0.9rem",
              background: "var(--bg-panel-alt)"
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "0.5rem",
                marginBottom: "0.5rem"
              }}
            >
              <span style={{ fontSize: "0.65rem" }}>{wl.mark || "Untitled"}</span>
              <div style={{ display: "flex", gap: "0.4rem" }}>
                <button
                  className="pixel-btn"
                  style={{ fontSize: "0.5rem", padding: "0.3rem 0.5rem" }}
                  onClick={() => {
                    setStockInput((s) => ({
                      ...s,
                      [`rename:${wl.id}`]: wl.mark
                    }));
                    setRenaming((r) => ({ ...r, [wl.id]: !r[wl.id] }));
                  }}
                >
                  RENAME
                </button>
                <button
                  className="pixel-btn"
                  style={{
                    fontSize: "0.5rem",
                    padding: "0.3rem 0.5rem",
                    background: "var(--down)",
                    color: "#1a1c2c"
                  }}
                  onClick={() => deleteWatchlist(wl.id)}
                >
                  DELETE
                </button>
              </div>
            </div>

            {renaming[wl.id] && (
              <div style={{ display: "flex", gap: "0.4rem", marginBottom: "0.5rem" }}>
                <input
                  className="pixel-input"
                  value={stockInput[`rename:${wl.id}`] ?? wl.mark}
                  onChange={(e) =>
                    setStockInput((s) => ({
                      ...s,
                      [`rename:${wl.id}`]: e.target.value
                    }))
                  }
                  onKeyDown={(e) => e.key === "Enter" && renameWatchlist(wl)}
                  style={{ fontSize: "0.5rem", padding: "0.4rem", flex: 1 }}
                />
                <button
                  className="pixel-btn"
                  style={{ fontSize: "0.5rem", padding: "0.4rem 0.6rem" }}
                  onClick={() => renameWatchlist(wl)}
                >
                  OK
                </button>
              </div>
            )}

            <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
              {wl.stocks.length === 0 ? (
                <span style={{ fontSize: "0.5rem", color: "var(--accent-2)" }}>
                  (empty)
                </span>
              ) : (
                wl.stocks.map((code) => (
                  <span
                    key={code}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.3rem",
                      fontSize: "0.55rem",
                      background: "var(--bg-dark)",
                      border: "2px solid var(--border)",
                      padding: "0.2rem 0.4rem"
                    }}
                  >
                    {code}
                    <button
                      title="Remove"
                      onClick={() => removeStock(wl.id, code)}
                      style={{
                        background: "none",
                        border: "none",
                        color: "var(--down)",
                        cursor: "pointer",
                        fontFamily: "var(--pixel-font)",
                        fontSize: "0.55rem"
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>

            <div style={{ display: "flex", gap: "0.4rem" }}>
              <input
                className="pixel-input"
                placeholder="Add stock code"
                value={stockInput[wl.id] ?? ""}
                onChange={(e) =>
                  setStockInput((s) => ({ ...s, [wl.id]: e.target.value }))
                }
                onKeyDown={(e) => e.key === "Enter" && addStock(wl.id)}
                style={{ fontSize: "0.5rem", padding: "0.4rem", flex: 1 }}
              />
              <button
                className="pixel-btn"
                style={{ fontSize: "0.5rem", padding: "0.4rem 0.6rem" }}
                onClick={() => addStock(wl.id)}
              >
                ADD
              </button>
            </div>

            {/* Combination chart for all stocks in this watchlist */}
            <div
              style={{
                display: "flex",
                gap: "0.4rem",
                marginTop: "0.7rem",
                borderTop: "2px solid var(--border)",
                paddingTop: "0.7rem"
              }}
            >
              <button
                className="pixel-btn"
                style={{ fontSize: "0.5rem", padding: "0.4rem 0.6rem" }}
                onClick={() => toggleCombinationChart(wl)}
              >
                {chartOpen[wl.id]
                  ? "▼ HIDE COMBINED CHART"
                  : "◮ SHOW COMBINED CHART"}
              </button>
            </div>

            {chartOpen[wl.id] && (
              <div
                className="pixel-panel"
                style={{
                  marginTop: "0.7rem",
                  padding: "0.9rem",
                  background: "var(--bg-dark)"
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    marginBottom: "0.6rem",
                    fontSize: "0.55rem",
                    color: "var(--accent)"
                  }}
                >
                  <span>▦ COMBINED CHART ({wl.stocks.length} STOCKS)</span>
                  <span>INDEX 100 · 120D</span>
                </div>
                {chartLoading[wl.id] ? (
                  <div style={{ textAlign: "center", padding: "1.5rem" }}>
                    <span className="blink">LOADING COMBINED CHART...</span>
                  </div>
                ) : chartError[wl.id] ? (
                  <div style={{ color: "var(--down)", fontSize: "0.6rem" }}>
                    ⚠ {chartError[wl.id]}
                  </div>
                ) : chartData[wl.id] && chartData[wl.id].length > 0 ? (
                  <CombinationChart series={chartData[wl.id]} />
                ) : (
                  <div style={{ fontSize: "0.6rem", color: "var(--accent-2)" }}>
                    No chart data.
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {message && (
          <div style={{ fontSize: "0.55rem", color: "var(--up)", marginTop: "0.5rem" }}>
            {message}
          </div>
        )}
      </section>
    </main>
  );
}
