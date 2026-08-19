"use client";

import { useCallback, useEffect, useState } from "react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:3001";

interface AuthUser {
  id: string;
  provider: string;
  providerUserId: string;
  nickname?: string;
  avatar?: string;
  email?: string;
}

interface LoginResponse {
  url?: string;
  provider?: string;
  providers?: { provider: string; name: string; loginUrl: string }[];
  message?: string;
  error?: string;
}

/**
 * Pixel-styled OAuth2 login panel. Shows the available providers, the current
 * session user, and a logout button. Kept self-contained so it can be dropped
 * into any page that needs auth.
 */
export default function AuthPanel() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [providers, setProviders] = useState<
    NonNullable<LoginResponse["providers"]>
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refreshMe = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/me`, {
        credentials: "include"
      });
      const data = await res.json();
      if (data.authenticated) setUser(data.user);
      else setUser(null);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refreshMe();
    fetch(`${API_BASE_URL}/api/auth/login`)
      .then((r) => r.json())
      .then((data: LoginResponse) => setProviders(data.providers || []))
      .catch(() => setProviders([]));
  }, [refreshMe]);

  async function login(provider: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/${provider}`);
      const data = (await res.json()) as LoginResponse;
      if (data.url) {
        // Redirect the browser to the provider consent screen.
        window.location.href = data.url;
        return;
      }
      setError(data.error || "Unable to start login");
    } catch (err) {
      console.error(err);
      setError("Login request failed. Is the API running?");
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    setLoading(true);
    try {
      await fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: "POST",
        credentials: "include"
      });
      setUser(null);
    } catch {
      setError("Logout failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="pixel-panel" style={{ marginBottom: "1.5rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginBottom: "0.75rem",
          fontSize: "0.6rem",
          color: "var(--accent-2)"
        }}
      >
        <span>🔐 OAuth2 LOGIN</span>
        {user ? (
          <span style={{ color: "var(--up)" }}>● SIGNED IN</span>
        ) : (
          <span style={{ color: "var(--down)" }}>○ GUEST</span>
        )}
      </div>

      {user ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            {user.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.avatar}
                alt="avatar"
                width={28}
                height={28}
                style={{ borderRadius: "50%", border: "2px solid var(--border)" }}
              />
            ) : (
              <span style={{ fontSize: "1.3rem" }}>👤</span>
            )}
            <div>
              <div style={{ fontSize: "0.7rem" }}>
                {user.nickname || user.email || "User"}
              </div>
              <div style={{ fontSize: "0.5rem", color: "var(--accent-2)" }}>
                {user.provider.toUpperCase()} · ID {user.id.slice(0, 8)}…
              </div>
            </div>
          </div>
          <button className="pixel-btn" onClick={logout} disabled={loading}>
            {loading ? "..." : "LOGOUT"}
          </button>
        </div>
      ) : (
        <div>
          <div
            style={{
              display: "flex",
              gap: "0.5rem",
              flexWrap: "wrap",
              marginBottom: "0.5rem"
            }}
          >
            {providers.map((p) => (
              <button
                key={p.provider}
                className="pixel-btn"
                onClick={() => login(p.provider)}
                disabled={loading}
              >
                {p.name.toUpperCase()}
              </button>
            ))}
          </div>
          {providers.length === 0 && (
            <div style={{ fontSize: "0.55rem", color: "var(--accent-2)" }}>
              No OAuth providers configured on the API.
            </div>
          )}
          {error && <div style={{ fontSize: "0.55rem", color: "var(--down)" }}>⚠ {error}</div>}
        </div>
      )}
    </section>
  );
}
