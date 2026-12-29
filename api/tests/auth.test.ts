import assert from "node:assert/strict";
import { test } from "node:test";
import app from "../src/app.js";
import type { AuthEnv } from "../src/auth/types.js";
import { uuidv7 } from "../src/auth/uuid.js";
import {
  isProviderConfigured,
  readProviderConfig
} from "../src/auth/oauth/providers.js";
import {
  appleClientSecret,
  buildAuthorizeUrl,
  verifyTelegramWidget
} from "../src/auth/oauth/oauth.js";
import { createMemoryD1, createMemoryKV } from "../src/auth/memory.js";

function makeEnv(extra: Record<string, string | undefined> = {}): AuthEnv {
  return {
    DB: createMemoryD1(),
    SESSIONS: createMemoryKV(),
    ...extra
  } as unknown as AuthEnv;
}

async function signTelegramFields(
  botToken: string,
  fields: Record<string, string>
): Promise<Record<string, string>> {
  const dataCheckString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
  const enc = new TextEncoder();
  const keyDigest = await crypto.subtle.digest("SHA-256", enc.encode(botToken));
  const key = await crypto.subtle.importKey(
    "raw",
    keyDigest,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(dataCheckString));
  const hash = Array.from(new Uint8Array(sig), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
  return { ...fields, hash };
}

async function generateEs256Pem(): Promise<{
  privateKeyPem: string;
  publicKey: CryptoKey;
}> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  let bin = "";
  for (let i = 0; i < pkcs8.length; i++) bin += String.fromCharCode(pkcs8[i]);
  const b64 = btoa(bin);
  const privateKeyPem = `-----BEGIN PRIVATE KEY-----\\n${b64}\\n-----END PRIVATE KEY-----`;
  return { privateKeyPem, publicKey: pair.publicKey };
}

function encodeJwtPayload(payload: Record<string, unknown>): string {
  const b64 = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj))
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  return `${b64({ alg: "RS256" })}.${b64(payload)}.sig`;
}

function extractCookie(res: Response, name: string): string | null {
  const cookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie") || ""];
  for (const raw of cookies) {
    const first = raw.split(";")[0];
    const [k, ...rest] = first.split("=");
    if (k.trim() === name) return rest.join("=");
  }
  return null;
}

test("uuidv7 generates valid RFC 9562 8-4-4-4-12 UUID v7 strings", () => {
  const re =
    /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const seen = new Set<string>();
  const before = Date.now();
  for (let i = 0; i < 50; i++) {
    const id = uuidv7();
    assert.equal(id.length, 36);
    assert.match(id, re);
    seen.add(id);
  }
  const after = Date.now();
  assert.equal(seen.size, 50);

  const sample = uuidv7().replace(/-/g, "");
  const ts = parseInt(sample.slice(0, 12), 16);
  assert.ok(ts >= before && ts <= after + 10);
});

test("provider configuration checks required secrets and hides Telegram bot token", () => {
  assert.equal(
    isProviderConfigured("google", { OAUTH_GOOGLE_CLIENT_ID: "cid" }),
    false
  );
  assert.equal(
    isProviderConfigured("google", {
      OAUTH_GOOGLE_CLIENT_ID: "cid",
      OAUTH_GOOGLE_CLIENT_SECRET: "csec"
    }),
    true
  );

  assert.equal(
    isProviderConfigured("wechat", { OAUTH_WECHAT_APP_ID: "wx123" }),
    false
  );
  assert.equal(
    isProviderConfigured("wechat", {
      OAUTH_WECHAT_APP_ID: "wx123",
      OAUTH_WECHAT_APP_SECRET: "sec"
    }),
    true
  );

  assert.equal(
    isProviderConfigured("telegram", { OAUTH_TELEGRAM_BOT_TOKEN: "not-a-token" }),
    false
  );
  const tgToken = "123456789:AAFakeSecretToken";
  assert.equal(
    isProviderConfigured("telegram", { OAUTH_TELEGRAM_BOT_TOKEN: tgToken }),
    true
  );

  const tgConfig = readProviderConfig("telegram", {
    OAUTH_TELEGRAM_BOT_TOKEN: tgToken
  });
  assert.equal(tgConfig.clientId, "123456789");
  assert.equal(tgConfig.clientSecret, tgToken);

  const tgUrl = buildAuthorizeUrl({
    provider: "telegram",
    config: tgConfig,
    redirectUri: "https://api.example.com/api/auth/telegram/callback",
    state: "ignored",
    returnTo: "https://web.example.com/profile"
  });
  assert.ok(!tgUrl.includes("AAFakeSecretToken"), "bot secret must not leak in URL");
  const parsed = new URL(tgUrl);
  assert.equal(parsed.searchParams.get("bot_id"), "123456789");
  assert.equal(parsed.searchParams.get("origin"), "https://web.example.com");
  assert.equal(
    parsed.searchParams.get("return_to"),
    "https://web.example.com/profile"
  );
});

test("appleClientSecret parses PEM PKCS#8 key and produces a verifiable ES256 JWT", async () => {
  const { privateKeyPem, publicKey } = await generateEs256Pem();
  const jwt = await appleClientSecret({
    clientId: "com.yuruistocks.web",
    clientSecret: "",
    teamId: "TEAM123456",
    keyId: "KEY1234567",
    privateKey: privateKeyPem
  });

  const parts = jwt.split(".");
  assert.equal(parts.length, 3);
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString());
  const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
  assert.deepEqual(header, { alg: "ES256", kid: "KEY1234567" });
  assert.equal(payload.iss, "TEAM123456");
  assert.equal(payload.sub, "com.yuruistocks.web");
  assert.equal(payload.aud, "https://appleid.apple.com");

  const sigBytes = Buffer.from(parts[2], "base64url");
  assert.equal(sigBytes.length, 64);
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    sigBytes,
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );
  assert.equal(valid, true);
});

test("verifyTelegramWidget validates HMAC signature and rejects tampered or stale payloads", async () => {
  const botToken = "987654321:AASecretTelegramToken";
  const config = readProviderConfig("telegram", {
    OAUTH_TELEGRAM_BOT_TOKEN: botToken
  });
  const nowSec = Math.floor(Date.now() / 1000);
  const validFields = await signTelegramFields(botToken, {
    id: "42",
    first_name: "Yurui",
    last_name: "Trader",
    username: "yurui",
    auth_date: String(nowSec)
  });

  const profile = await verifyTelegramWidget({ config, fields: validFields });
  assert.equal(profile.providerUserId, "42");
  assert.equal(profile.nickname, "Yurui Trader");

  await assert.rejects(
    verifyTelegramWidget({
      config,
      fields: { ...validFields, first_name: "Mallory" }
    }),
    /hash mismatch/
  );

  const staleFields = await signTelegramFields(botToken, {
    id: "42",
    first_name: "Yurui",
    auth_date: String(nowSec - 600)
  });
  await assert.rejects(
    verifyTelegramWidget({ config, fields: staleFields }),
    /expired/
  );
});

test("Google OAuth2 end-to-end flow: start, callback redirect, KV/D1 session fallback, logout", async (t) => {
  const env = makeEnv({
    PUBLIC_BASE_URL: "http://localhost:3001",
    FRONTEND_URL: "http://localhost:3000",
    OAUTH_GOOGLE_CLIENT_ID: "google-cid",
    OAUTH_GOOGLE_CLIENT_SECRET: "google-secret"
  });

  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "https://oauth2.googleapis.com/token") {
      return new Response(
        JSON.stringify({
          access_token: "g-access-token",
          refresh_token: "g-refresh-token",
          expires_in: 3600
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url === "https://www.googleapis.com/oauth2/v3/userinfo") {
      return new Response(
        JSON.stringify({
          sub: "google-user-1",
          name: "Alice Trader",
          email: "alice@example.com",
          picture: "https://example.com/a.png"
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }) as typeof fetch;

  // 1. /api/auth/login lists Google
  const loginRes = await app.fetch(
    new Request("http://localhost:3001/api/auth/login"),
    env
  );
  const loginBody = (await loginRes.json()) as {
    providers: { provider: string }[];
  };
  assert.deepEqual(
    loginBody.providers.map((p) => p.provider),
    ["google"]
  );

  // 2. Start OAuth with redirect=1 and returnTo
  const startRes = await app.fetch(
    new Request(
      "http://localhost:3001/api/auth/google?redirect=1&returnTo=http://localhost:3000/profile"
    ),
    env
  );
  assert.equal(startRes.status, 302);
  const authUrl = new URL(startRes.headers.get("location")!);
  assert.equal(authUrl.origin, "https://accounts.google.com");
  const state = authUrl.searchParams.get("state")!;
  assert.ok(state);
  const stateCookie = extractCookie(startRes, "oauth_state");
  assert.equal(stateCookie, state);

  // 3. Callback exchanges code, sets session cookie, redirects back to /profile
  const cbRes = await app.fetch(
    new Request(
      `http://localhost:3001/api/auth/google/callback?code=auth-code-1&state=${encodeURIComponent(state)}`,
      {
        headers: {
          cookie: `oauth_state=${state}`,
          accept: "text/html"
        }
      }
    ),
    env
  );
  assert.equal(cbRes.status, 302);
  assert.equal(cbRes.headers.get("location"), "http://localhost:3000/profile");
  const sessionId = extractCookie(cbRes, "yuruistocks_session");
  assert.ok(sessionId);

  // 4. Replaying the same state is rejected (state consumed from KV)
  const replayRes = await app.fetch(
    new Request(
      `http://localhost:3001/api/auth/google/callback?code=auth-code-1&state=${encodeURIComponent(state)}`,
      { headers: { accept: "application/json" } }
    ),
    env
  );
  assert.equal(replayRes.status, 400);

  // 5. /api/auth/me works via KV hot cache
  const meRes = await app.fetch(
    new Request("http://localhost:3001/api/auth/me", {
      headers: { cookie: `yuruistocks_session=${sessionId}` }
    }),
    env
  );
  const meBody = (await meRes.json()) as {
    authenticated: boolean;
    user: { id: string; nickname: string; email: string; provider: string };
  };
  assert.equal(meBody.authenticated, true);
  assert.equal(meBody.user.nickname, "Alice Trader");
  assert.equal(meBody.user.provider, "google");

  // 6. Cold KV miss falls back to D1 and re-hydrates KV
  await env.SESSIONS.delete(`session:${sessionId}`);
  const meFallbackRes = await app.fetch(
    new Request("http://localhost:3001/api/auth/me", {
      headers: { cookie: `yuruistocks_session=${sessionId}` }
    }),
    env
  );
  const meFallback = (await meFallbackRes.json()) as {
    authenticated: boolean;
    user: { id: string };
  };
  assert.equal(meFallback.authenticated, true);
  assert.equal(meFallback.user.id, meBody.user.id);
  assert.ok(await env.SESSIONS.get(`session:${sessionId}`));

  // 7. Logout destroys session and clears cookie
  const logoutRes = await app.fetch(
    new Request("http://localhost:3001/api/auth/logout", {
      method: "POST",
      headers: { cookie: `yuruistocks_session=${sessionId}` }
    }),
    env
  );
  assert.equal(logoutRes.status, 200);
  const afterLogout = await app.fetch(
    new Request("http://localhost:3001/api/auth/me", {
      headers: { cookie: `yuruistocks_session=${sessionId}` }
    }),
    env
  );
  assert.deepEqual(await afterLogout.json(), { authenticated: false, user: null });
});

test("Apple POST form_post callback signs ES256 client_secret and preserves first-login name", async (t) => {
  const { privateKeyPem } = await generateEs256Pem();
  const env = makeEnv({
    PUBLIC_BASE_URL: "https://api.example.com",
    FRONTEND_URL: "https://app.example.com",
    OAUTH_APPLE_CLIENT_ID: "com.yuruistocks.web",
    OAUTH_APPLE_TEAM_ID: "TEAM123456",
    OAUTH_APPLE_KEY_ID: "KEY1234567",
    OAUTH_APPLE_PRIVATE_KEY: privateKeyPem
  });

  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  let capturedClientSecret = "";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://appleid.apple.com/auth/token") {
      const form = new URLSearchParams(String(init?.body ?? ""));
      capturedClientSecret = form.get("client_secret") || "";
      return new Response(
        JSON.stringify({
          access_token: "apple-access",
          id_token: encodeJwtPayload({
            sub: "apple-sub-001",
            email: "apple@example.com"
          })
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }) as typeof fetch;

  // Start flow #1
  const start1 = await app.fetch(
    new Request("https://api.example.com/api/auth/apple"),
    env
  );
  const start1Body = (await start1.json()) as { url: string };
  const state1 = new URL(start1Body.url).searchParams.get("state")!;

  // First login sends `user` JSON in POST form body
  const cb1 = await app.fetch(
    new Request("https://api.example.com/api/auth/apple/callback?format=json", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: "apple-code-1",
        state: state1,
        user: JSON.stringify({
          name: { firstName: "Kenji", lastName: "Sato" },
          email: "apple@example.com"
        })
      }).toString()
    }),
    env
  );
  assert.equal(cb1.status, 200);
  assert.equal(capturedClientSecret.split(".").length, 3);
  const body1 = (await cb1.json()) as { ok: boolean; user: { nickname: string; id: string } };
  assert.equal(body1.ok, true);
  assert.equal(body1.user.nickname, "Kenji Sato");

  // Production HTTPS session cookie uses SameSite=None; Secure
  const setCookies = cb1.headers.getSetCookie();
  const sessionCookieHeader = setCookies.find((c) =>
    c.startsWith("yuruistocks_session=")
  );
  assert.ok(sessionCookieHeader?.includes("SameSite=None"));
  assert.ok(sessionCookieHeader?.includes("Secure"));

  // Second login omits `user` JSON — stored nickname must be preserved!
  const start2 = await app.fetch(
    new Request("https://api.example.com/api/auth/apple"),
    env
  );
  const state2 = new URL(((await start2.json()) as { url: string }).url).searchParams.get("state")!;
  const cb2 = await app.fetch(
    new Request("https://api.example.com/api/auth/apple/callback?format=json", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: "apple-code-2",
        state: state2
      }).toString()
    }),
    env
  );
  const body2 = (await cb2.json()) as { ok: boolean; user: { nickname: string; id: string } };
  assert.equal(body2.user.id, body1.user.id);
  assert.equal(body2.user.nickname, "Kenji Sato");
});

test("WeChat callback sends appid + secret via GET and handles errcode errors", async (t) => {
  const env = makeEnv({
    PUBLIC_BASE_URL: "http://localhost:3001",
    FRONTEND_URL: "http://localhost:3000",
    OAUTH_WECHAT_APP_ID: "wxAppId",
    OAUTH_WECHAT_APP_SECRET: "wxAppSecret"
  });

  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  let seenSecret = "";
  let failWeChat = false;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname === "/sns/oauth2/access_token") {
      seenSecret = url.searchParams.get("secret") || "";
      assert.equal(url.searchParams.get("appid"), "wxAppId");
      if (failWeChat) {
        return new Response(
          JSON.stringify({ errcode: 40029, errmsg: "invalid code" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ access_token: "wx-token", openid: "wx-open-1", expires_in: 7200 }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.pathname === "/sns/userinfo") {
      return new Response(
        JSON.stringify({
          openid: "wx-open-1",
          nickname: "WeChat User",
          headimgurl: "https://example.com/wx.jpg"
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }) as typeof fetch;

  const start = await app.fetch(
    new Request("http://localhost:3001/api/auth/wechat"),
    env
  );
  const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state")!;
  const cb = await app.fetch(
    new Request(
      `http://localhost:3001/api/auth/wechat/callback?code=wx-code&state=${state}&format=json`
    ),
    env
  );
  assert.equal(cb.status, 200);
  assert.equal(seenSecret, "wxAppSecret");
  const body = (await cb.json()) as { ok: boolean; user: { nickname: string } };
  assert.equal(body.user.nickname, "WeChat User");

  // Error response redirects browser with auth_error
  failWeChat = true;
  const start2 = await app.fetch(
    new Request("http://localhost:3001/api/auth/wechat"),
    env
  );
  const state2 = new URL(((await start2.json()) as { url: string }).url).searchParams.get("state")!;
  const errCb = await app.fetch(
    new Request(
      `http://localhost:3001/api/auth/wechat/callback?code=bad&state=${state2}`,
      { headers: { accept: "text/html" } }
    ),
    env
  );
  assert.equal(errCb.status, 302);
  const loc = new URL(errCb.headers.get("location")!);
  assert.ok(loc.searchParams.get("auth_error")?.includes("40029"));
});

test("Telegram POST JSON and GET callback verify signature and CORS allows credentials", async () => {
  const botToken = "555111222:AATelegramTestToken";
  const env = makeEnv({
    FRONTEND_URL: "https://web.example.com",
    OAUTH_TELEGRAM_BOT_TOKEN: botToken
  });

  const payload = await signTelegramFields(botToken, {
    id: "777",
    first_name: "Mina",
    username: "mina_dev",
    auth_date: String(Math.floor(Date.now() / 1000))
  });

  const postRes = await app.fetch(
    new Request("https://api.example.com/api/auth/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://web.example.com"
      },
      body: JSON.stringify(payload)
    }),
    env
  );
  assert.equal(postRes.status, 200);
  assert.equal(
    postRes.headers.get("access-control-allow-origin"),
    "https://web.example.com"
  );
  assert.equal(postRes.headers.get("access-control-allow-credentials"), "true");
  const postBody = (await postRes.json()) as {
    ok: boolean;
    user: { nickname: string; provider: string };
  };
  assert.equal(postBody.ok, true);
  assert.equal(postBody.user.provider, "telegram");
  assert.equal(postBody.user.nickname, "Mina");

  // GET /api/auth/telegram/callback redirects to FRONTEND_URL
  const qs = new URLSearchParams(payload).toString();
  const getRes = await app.fetch(
    new Request(`https://api.example.com/api/auth/telegram/callback?${qs}`, {
      headers: { accept: "text/html" }
    }),
    env
  );
  assert.equal(getRes.status, 302);
  assert.equal(getRes.headers.get("location"), "https://web.example.com");
  assert.ok(extractCookie(getRes, "yuruistocks_session"));
});
