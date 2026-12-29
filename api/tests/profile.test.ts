import assert from "node:assert/strict";
import { test } from "node:test";
import app from "../src/app.js";
import type { AuthEnv } from "../src/auth/types.js";
import { createMemoryD1, createMemoryKV } from "../src/auth/memory.js";
import { findOrCreateUser } from "../src/auth/store.js";
import { createSessionStore } from "../src/auth/session.js";

function makeEnv(): AuthEnv {
  return {
    DB: createMemoryD1(),
    SESSIONS: createMemoryKV()
  } as unknown as AuthEnv;
}

async function createAuthedCookie(env: AuthEnv): Promise<string> {
  const user = await findOrCreateUser(env.DB, {
    provider: "google",
    profile: {
      providerUserId: "u-profile-1",
      nickname: "Profile Tester",
      email: "tester@example.com"
    }
  });
  const session = await createSessionStore(env.DB, env.SESSIONS).create(user);
  return `yuruistocks_session=${session.sessionId}`;
}

test("profile endpoints return 401 JSON errors when unauthenticated", async () => {
  const env = makeEnv();
  const res = await app.fetch(
    new Request("http://localhost:3001/api/watchlists"),
    env
  );
  assert.equal(res.status, 401);
  const body = (await res.json()) as { error?: string };
  assert.match(body.error || "", /Unauthorized/);

  const settingsRes = await app.fetch(
    new Request("http://localhost:3001/api/user-settings", {
      headers: { cookie: "yuruistocks_session=nonexistent" }
    }),
    env
  );
  assert.equal(settingsRes.status, 401);
  const settingsBody = (await settingsRes.json()) as { error?: string };
  assert.match(settingsBody.error || "", /expired/i);
});

test("authenticated watchlists and user-settings CRUD lifecycle", async () => {
  const env = makeEnv();
  const cookie = await createAuthedCookie(env);

  // Create watchlist
  const createRes = await app.fetch(
    new Request("http://localhost:3001/api/watchlists", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ mark: "Tech" })
    }),
    env
  );
  assert.equal(createRes.status, 201);
  const { watchlist } = (await createRes.json()) as {
    watchlist: { id: string; mark: string; stocks: string[] };
  };
  assert.equal(watchlist.mark, "Tech");
  assert.deepEqual(watchlist.stocks, []);

  // Reject empty stock code with 400
  const badStockRes = await app.fetch(
    new Request(`http://localhost:3001/api/watchlists/${watchlist.id}/stocks`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ code: "   " })
    }),
    env
  );
  assert.equal(badStockRes.status, 400);

  // Add stock & rename watchlist
  const addRes = await app.fetch(
    new Request(`http://localhost:3001/api/watchlists/${watchlist.id}/stocks`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ code: "nvda" })
    }),
    env
  );
  assert.equal(addRes.status, 200);
  assert.deepEqual(
    ((await addRes.json()) as { watchlist: { stocks: string[] } }).watchlist.stocks,
    ["NVDA"]
  );

  const renameRes = await app.fetch(
    new Request(`http://localhost:3001/api/watchlists/${watchlist.id}`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ mark: "AI Leaders" })
    }),
    env
  );
  assert.equal(renameRes.status, 200);
  assert.equal(
    ((await renameRes.json()) as { watchlist: { mark: string } }).watchlist.mark,
    "AI Leaders"
  );

  // Remove stock & delete watchlist
  const remRes = await app.fetch(
    new Request(
      `http://localhost:3001/api/watchlists/${watchlist.id}/stocks/NVDA`,
      { method: "DELETE", headers: { cookie } }
    ),
    env
  );
  assert.equal(remRes.status, 200);
  assert.deepEqual(
    ((await remRes.json()) as { watchlist: { stocks: string[] } }).watchlist.stocks,
    []
  );

  const delRes = await app.fetch(
    new Request(`http://localhost:3001/api/watchlists/${watchlist.id}`, {
      method: "DELETE",
      headers: { cookie }
    }),
    env
  );
  assert.equal(delRes.status, 200);

  // User settings merge & read
  const put1 = await app.fetch(
    new Request("http://localhost:3001/api/user-settings", {
      method: "PUT",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ data: { address: "Tokyo" } })
    }),
    env
  );
  assert.equal(put1.status, 200);

  const put2 = await app.fetch(
    new Request("http://localhost:3001/api/user-settings", {
      method: "PUT",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ data: { theme: "pixel" } })
    }),
    env
  );
  const put2Body = (await put2.json()) as {
    settings: { data: Record<string, unknown> };
  };
  assert.deepEqual(put2Body.settings.data, { address: "Tokyo", theme: "pixel" });
});
