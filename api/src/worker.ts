import app from "./app.js";
import type { AuthEnv } from "./auth/types.js";

/**
 * Cloudflare Worker entry point.
 * Exports the standard `fetch` handler so `wrangler deploy` can serve the app.
 *
 * The `env` object carries the D1 (`DB`) and KV (`SESSIONS`) bindings declared
 * in wrangler.toml, plus OAuth credential variables. `ctx` provides waitUntil /
 * passThroughOnException helpers. Both are forwarded to the Hono app.
 */
export default {
  fetch: (
    request: Request,
    env: AuthEnv,
    ctx: ExecutionContext
  ) => {
    return app.fetch(request, env, ctx);
  }
};
