import { Hono } from "hono";
import { cors } from "hono/cors";
import { stream } from "hono/streaming";
import { createLlmClient } from "./llm/client.js";
import {
  getStockQuote,
  getStockHistory,
  getComparisonHistory
} from "./services/stocks.js";
import { authRoutes, type AuthEnv } from "./auth/index.js";
import { profileRoutes } from "./profile/index.js";

const app = new Hono<{ Bindings: AuthEnv }>();

const envMap = (env: AuthEnv) =>
  env as unknown as Record<string, string | undefined>;

app.use(
  "*",
  cors({
    origin: (origin, c) => {
      if (!origin) return "";
      const env = envMap(c.env);
      const allowed = new Set<string>([
        "http://localhost:3000",
        "http://127.0.0.1:3000"
      ]);
      if (env.FRONTEND_URL) {
        try {
          allowed.add(new URL(env.FRONTEND_URL).origin);
        } catch {
          // ignore invalid FRONTEND_URL
        }
      }
      if (env.CORS_ORIGINS) {
        for (const entry of env.CORS_ORIGINS.split(",")) {
          const trimmed = entry.trim();
          if (!trimmed) continue;
          try {
            allowed.add(new URL(trimmed).origin);
          } catch {
            allowed.add(trimmed);
          }
        }
      }
      // If no explicit frontend origin is configured, echo the requesting
      // origin so local dev and preview URLs work with credentials: "include".
      if (!env.FRONTEND_URL && !env.CORS_ORIGINS) {
        return origin;
      }
      return allowed.has(origin) ? origin : "";
    },
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"]
  })
);

app.route("/api/auth", authRoutes());
app.route("/api", profileRoutes());

app.get("/", (c) => {
  return c.json({
    name: "YuruiStocks API",
    endpoints: [
      "/api/stocks/:code",
      "/api/stocks/:code/history",
      "/api/stocks/:code/analysis",
      "/api/stocks/compare?codes=AAPL,NVDA",
      "/api/auth/login",
      "/api/auth/:provider",
      "/api/auth/:provider/callback",
      "/api/auth/apple/callback",
      "/api/auth/telegram",
      "/api/auth/me",
      "/api/auth/logout",
      "/api/watchlists",
      "/api/user-settings"
    ]
  });
});

// GET /api/stocks/compare?codes=AAPL,NVDA&days=120
// Normalized (index=100) overlay history for several stocks on one chart.
// Registered before /api/stocks/:code so "compare" isn't treated as a ticker.
app.get("/api/stocks/compare", async (c) => {
  const raw = c.req.query("codes") || "";
  const codes = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (codes.length === 0) {
    return c.json({ error: "Missing ?codes=AAPL,NVDA query parameter." }, 400);
  }
  const days = Math.min(Math.max(Number(c.req.query("days") || 90), 5), 365);
  try {
    const series = await getComparisonHistory(codes, days);
    return c.json({ series, days });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return c.json({ error: message }, 500);
  }
});

// GET /api/stocks/:code — latest quote by stock code
app.get("/api/stocks/:code", async (c) => {
  const code = c.req.param("code");
  try {
    const quote = await getStockQuote(code);
    return c.json(quote);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return c.json({ error: message }, 404);
  }
});

// GET /api/stocks/:code/history — historical daily OHLC data for charting
app.get("/api/stocks/:code/history", async (c) => {
  const code = c.req.param("code");
  const days = Math.min(Math.max(Number(c.req.query("days") || 90), 5), 365);
  try {
    const history = await getStockHistory(code, days);
    return c.json(history);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return c.json({ error: message }, 404);
  }
});

// GET /api/stocks/:code/analysis — AI-generated investment advice
app.get("/api/stocks/:code/analysis", async (c) => {
  const code = c.req.param("code");
  const error = "AI analysis unavailable. Please try again later.";
  try {
    const quote = await getStockQuote(code);
    const systemPrompt =
      "You are a professional stock market analyst. Provide concise, balanced " +
      "investment advice based on the given stock data. Mention risks and disclaimers.";
    const userPrompt =
      `Analyze the following stock quote and give investment advice:\n` +
      `Code: ${quote.code}\nName: ${quote.name}\nPrice: $${quote.price.toFixed(2)}\n` +
      `Change: ${quote.change >= 0 ? "+" : ""}${quote.change.toFixed(2)} ` +
      `(${quote.changePercent.toFixed(2)}%)`;

    // Include a short trend summary from recent history to give the AI more context.
    let trend = "";
    try {
      const history = await getStockHistory(code, 30);
      const closes = history.points.map((p) => p.close);
      const first = closes[0];
      const last = closes[closes.length - 1];
      const periodChange =
        first !== 0 ? (((last - first) / first) * 100).toFixed(2) : "0.00";
      trend = ` 30-day trend: $${first.toFixed(2)} -> $${last.toFixed(2)} (${periodChange}%).`;
    } catch {
      // trend is optional; ignore failures
    }

    const client = createLlmClient(envMap(c.env));
    const messages = [
      { role: "system" as const, content: systemPrompt },
      { role: "user" as const, content: userPrompt + trend }
    ];

    if (c.req.query("stream") === "1") {
      c.header("Content-Type", "application/x-ndjson");
      c.header("Cache-Control", "no-store");
      return stream(c, async (output) => {
        const controller = new AbortController();
        output.onAbort(() => controller.abort());
        try {
          for await (const text of client.stream(messages, controller.signal)) {
            await output.writeln(JSON.stringify({ text }));
          }
          await output.writeln(JSON.stringify({ done: true }));
        } catch {
          if (!output.aborted) await output.writeln(JSON.stringify({ error }));
        }
      });
    }

    const advice = await client.chat(messages, c.req.raw.signal);
    return c.json({ code: quote.code, advice });
  } catch {
    return c.json({ error }, 502);
  }
});

/** Shared Hono app used by both the local Node server and the Cloudflare Worker. */
export default app;
