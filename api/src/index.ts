import "dotenv/config";
import { serve } from "@hono/node-server";
import { config } from "./config.js";
import app from "./app.js";
import type { AuthEnv } from "./auth/types.js";

/**
 * Local Node dev server.
 *
 * OAuth endpoints require D1 (`DB`) and KV (`SESSIONS`) bindings that only
 * exist on Cloudflare Workers. For local development, run the API inside the
 * worker runtime with `npm run dev:worker` (wrangler dev), which supplies real
 * local D1/KV bindings. Here we still start the stock endpoints and log a note.
 */
const localEnv: AuthEnv = {
  // Stubs so the app can boot locally; auth calls will fail without real D1/KV.
  DB: {} as D1Database,
  SESSIONS: {} as KVNamespace
} as AuthEnv;

serve(
  {
    fetch: (req) => app.fetch(req, localEnv),
    port: config.port
  },
  (info) => {
    console.log(`🚀 YuruiStocks API listening on http://localhost:${info.port}`);
    console.log(`   LLM provider: ${config.llmProvider}`);
    console.log(
      "   ℹ  OAuth login needs D1 + KV bindings — use `npm run dev:worker` (wrangler dev) locally."
    );
  }
);
