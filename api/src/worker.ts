import app from "./app.js";

/**
 * Cloudflare Worker entry point.
 * Exports the standard `fetch` handler so `wrangler deploy` can serve the app.
 *
 * Environment variables (NIM_API_KEY, LLM_PROVIDER, LLM_BASE_URL, LLM_MODEL)
 * are injected by Cloudflare via the `env` binding defined in wrangler.toml
 * and are consumed through the global `process.env` shim provided by wrangler.
 */
export default {
  fetch: app.fetch
};
