import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { config } from "./config.js";
import { createLlmClient } from "./llm/client.js";
import { getStockQuote } from "./services/stocks.js";

const app = new Hono();
const llm = createLlmClient();

app.use("*", cors());

app.get("/", (c) => {
  return c.json({
    name: "YuruiStocks API",
    endpoints: ["/api/stocks/:code", "/api/stocks/:code/analysis"]
  });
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

// GET /api/stocks/:code/analysis — AI-generated investment advice
app.get("/api/stocks/:code/analysis", async (c) => {
  const code = c.req.param("code");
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

    const advice = await llm.chat([
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt }
    ]);

    return c.json({ code: quote.code, advice });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return c.json(
      { error: `AI analysis failed (provider: ${config.llmProvider}): ${message}` },
      500
    );
  }
});

serve(
  {
    fetch: app.fetch,
    port: config.port
  },
  (info) => {
    console.log(`🚀 YuruiStocks API listening on http://localhost:${info.port}`);
    console.log(`   LLM provider: ${config.llmProvider}`);
  }
);
