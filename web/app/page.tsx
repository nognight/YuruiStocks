"use client";

import { useEffect, useState } from "react";

interface StockQuote {
  code: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
}

interface AiAdvice {
  advice?: string;
  error?: string;
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:3001";

export default function Home() {
  const [code, setCode] = useState("AAPL");
  const [quote, setQuote] = useState<StockQuote | null>(null);
  const [advice, setAdvice] = useState<AiAdvice | null>(null);
  const [loading, setLoading] = useState(false);

  async function fetchQuote() {
    setLoading(true);
    setAdvice(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/stocks/${code}`);
      const data = await res.json();
      setQuote(data);
      const aiRes = await fetch(`${API_BASE_URL}/api/stocks/${code}/analysis`);
      const aiData = await aiRes.json();
      setAdvice(aiData);
    } catch (err) {
      console.error(err);
      setAdvice({ error: "Failed to fetch stock data. Is the API server running?" });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchQuote();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main
      style={{
        maxWidth: 900,
        margin: "0 auto",
        padding: "2rem 1rem",
        fontFamily: "system-ui, sans-serif"
      }}
    >
      <h1 style={{ marginBottom: "1rem" }}>📈 YuruiStocks</h1>

      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1.5rem" }}>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="e.g. AAPL"
          style={{ padding: "0.5rem", flex: 1 }}
        />
        <button onClick={fetchQuote} disabled={loading} style={{ padding: "0.5rem 1rem" }}>
          {loading ? "Loading..." : "Get Quote"}
        </button>
      </div>

      {quote && (
        <section
          style={{
            border: "1px solid #ddd",
            borderRadius: 12,
            padding: "1.5rem",
            marginBottom: "1.5rem"
          }}
        >
          <h2>
            {quote.name} ({quote.code})
          </h2>
          <p style={{ fontSize: "2rem", fontWeight: 700 }}>
            ${quote.price.toFixed(2)}
          </p>
          <p style={{ color: quote.change >= 0 ? "green" : "red" }}>
            {quote.change >= 0 ? "+" : ""}
            {quote.change.toFixed(2)} ({quote.changePercent.toFixed(2)}%)
          </p>
        </section>
      )}

      <section>
        <h3 style={{ marginBottom: "0.5rem" }}>🤖 AI Analysis</h3>
        {advice?.error && <p style={{ color: "red" }}>{advice.error}</p>}
        {advice?.advice && (
          <div
            style={{
              whiteSpace: "pre-wrap",
              border: "1px solid #ddd",
              borderRadius: 12,
              padding: "1rem",
              background: "#fff"
            }}
          >
            {advice.advice}
          </div>
        )}
      </section>
    </main>
  );
}
