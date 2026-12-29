import "dotenv/config";
import { serve } from "@hono/node-server";
import { config } from "./config.js";
import app from "./app.js";
import type { AuthEnv } from "./auth/types.js";
import { createMemoryD1, createMemoryKV } from "./auth/memory.js";

/**
 * Local Node dev server.
 *
 * Uses in-memory D1 and KV adapters so auth, sessions, watchlists, and
 * settings work locally without crashing. For persistent local D1/KV
 * matching production Cloudflare Workers, run `npm run dev:worker -w api`.
 */
const localEnv: AuthEnv = {
  ...(process.env as Record<string, string | undefined>),
  DB: createMemoryD1(),
  SESSIONS: createMemoryKV()
} as unknown as AuthEnv;

serve(
  {
    fetch: (req) => app.fetch(req, localEnv),
    port: config.port
  },
  (info) => {
    console.log(`🚀 YuruiStocks API listening on http://localhost:${info.port}`);
    console.log(`   LLM provider: ${config.llmProvider}`);
    console.log(
      "   ℹ  Using in-memory D1 + KV for local dev — use `npm run dev:worker` for persistent Cloudflare D1/KV."
    );
  }
);
