"use client";

import { useCallback, useEffect, useState } from "react";
import { API_BASE_URL } from "../lib/api";

export interface AuthUser {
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

interface AuthPanelProps {
  onAuthChange?: (user: AuthUser | null) => void;
}

function decodeBase64Json(raw: string): Record<string, unknown> | null {
  try {
    const normalized = raw.replace(/-/g, "+").replace(/_/g, "/");
    const pad =
      normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
    const bin = atob(normalized + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Pixel-styled OAuth2 login panel. Shows the available providers, the current
 * session user, and a logout button. Kept self-contained so it can be dropped
 * into any page that needs auth.
 */
export default function AuthPanel({ onAuthChange }: AuthPanelProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [providers, setProviders] = useState<
    NonNullable<LoginResponse["providers"]>
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const updateUser = useCallback(
    (next: AuthUser | null) => {
      setUser(next);
      onAuthChange?.(next);
    },
    [onAuthChange]
  );

  const refreshMe = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/me`, {
        credentials: "include"
      });
      const data = await res.json();
      if (data.authenticated) updateUser(data.user);
      else updateUser(null);
    } catch {
      updateUser(null);
    }
  }, [updateUser]);

  useEffect(() => {
    let active = true;

    async function init() {
      const url = new URL(window.location.href);

      // Surface any OAuth callback error returned by the API redirect.
      const authError = url.searchParams.get("auth_error");
      if (authError) {
        setError(authError);
        url.searchParams.delete("auth_error");
        window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      }

      // Complete Telegram OAuth redirect (#tgAuthResult=<base64-json>).
      const hash = window.location.hash;
      if (hash.startsWith("#tgAuthResult=")) {
        const encoded = hash.slice("#tgAuthResult=".length);
        window.history.replaceState({}, "", url.pathname + url.search);
        const payload = decodeBase64Json(decodeURIComponent(encoded));
        if (payload) {
          setLoading(true);
          try {
            const res = await fetch(`${API_BASE_URL}/api/auth/telegram`, {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!active) return;
            if (res.ok && data.user) {
              updateUser(data.user);
            } else {
              setError(data.error || "Telegram login verification failed");
            }
          } catch {
            if (active) setError("Telegram login request failed.");
          } finally {
            if (active) setLoading(false);
          }
        } else {
          setError("Invalid Telegram auth payload.");
        }
      } else {
        await refreshMe();
      }

      try {
        const res = await fetch(`${API_BASE_URL}/api/auth/login`);
        const data = (await res.json()) as LoginResponse;
        if (active) setProviders(data.providers || []);
      } catch {
        if (active) setProviders([]);
      }
    }

    init();
    return () => {
      active = false;
    };
  }, [refreshMe, updateUser]);

  function login(provider: string) {
    setLoading(true);
    setError(null);
    const returnUrl = new URL(window.location.href);
    returnUrl.searchParams.delete("auth_error");
    returnUrl.hash = "";
    // Top-level navigation sets the oauth_state cookie first-party on the API
    // origin and redirects straight to the OAuth provider consent screen.
    const startUrl = new URL(`${API_BASE_URL}/api/auth/${provider}`);
    startUrl.searchParams.set("redirect", "1");
    startUrl.searchParams.set("returnTo", returnUrl.toString());
    window.location.href = startUrl.toString();
  }

  async function logout() {
    setLoading(true);
    try {
      await fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: "POST",
        credentials: "include"
      });
      updateUser(null);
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
