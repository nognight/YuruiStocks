"use client";

import { useEffect, useRef, useState } from "react";
import PixelChart from "../components/PixelChart";
import AuthPanel from "../components/AuthPanel";
import WatchlistPicker from "../components/WatchlistPicker";
import { API_BASE_URL } from "../lib/api";

interface StockQuote {
  code: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
}

interface HistoryPoint {
  date: string;
  close: number;
  high: number;
  low: number;
  volume: number;
}

interface StockHistory {
  code: string;
  currency: string;
  points: HistoryPoint[];
}

interface AiAdvice {
  advice?: string;
  error?: string;
}

const QUICK_STOCKS = ["AAPL", "NVDA", "TSLA", "MSFT", "GOOGL", "AMZN"];

function currencySymbol(currency?: string): string {
  switch ((currency || "USD").toUpperCase()) {
    case "USD":
      return "$";
    case "JPY":
    case "CNY":
      return "¥";
    case "EUR":
      return "€";
    case "GBP":
      return "£";
    default:
      return `${currency} `;
  }
}

export default function Home() {
  const [code, setCode] = useState("AAPL");
  const [quote, setQuote] = useState<StockQuote | null>(null);
  const [history, setHistory] = useState<StockHistory | null>(null);
  const [advice, setAdvice] = useState<AiAdvice | null>(null);
  const [loading, setLoading] = useState(false);

  const activeRequest = useRef<AbortController | null>(null);

  async function fetchData(symbol = code) {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    const { signal } = controller;
    const target = encodeURIComponent(symbol.trim().toUpperCase() || "AAPL");
    const url = `${API_BASE_URL}/api/stocks/${target}`;
    setLoading(true);
    setQuote(null);
    setHistory(null);
    setAdvice(null);
    try {
      const [quoteRes, histRes] = await Promise.all([
        fetch(url, { signal }),
        fetch(`${url}/history?days=120`, { signal })
      ]);
      const quoteData = await quoteRes.json();
      const histData = histRes.ok ? await histRes.json() : null;
      if (signal.aborted) return;
      if (!quoteRes.ok) {
        setAdvice({ error: quoteData.error || "Stock not found" });
        return;
      }
      setQuote(quoteData);
      if (histData?.points?.length) setHistory(histData);
    } catch {
      if (!signal.aborted) setAdvice({ error: "Failed to fetch stock data." });
      return;
    } finally {
      if (!signal.aborted) setLoading(false);
    }

    try {
      const response = await fetch(`${url}/analysis?stream=1`, { signal });
      if (!response.ok || !response.body) throw new Error("Analysis unavailable");
      if (response.headers.get("content-type")?.includes("application/json")) {
        const data = await response.json();
        if (!signal.aborted) setAdvice(data);
        return;
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let answer = "";
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (signal.aborted) return;
        if (done) throw new Error("Incomplete analysis");
        const lines = (buffer + value).split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          const event = JSON.parse(line);
          if (event.error) throw new Error(event.error);
          if (event.done) return;
          answer += event.text;
          setAdvice({ advice: answer });
        }
      }
    } catch {
      if (!signal.aborted) setAdvice({ error: "AI analysis unavailable. Please try again later." });
    }
  }

  useEffect(() => {
    fetchData("AAPL");
    return () => activeRequest.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const positive = quote ? quote.change >= 0 : false;
  const trendPositive =
    history && history.points.length > 1
      ? history.points[history.points.length - 1].close >=
        history.points[0].close
      : true;

  return (
    <main
      style={{
        maxWidth: 980,
        margin: "0 auto",
        padding: "2rem 1rem 4rem"
      }}
    >
      {/* Title bar */}
      <header className="pixel-panel" style={{ marginBottom: "1.5rem" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.5rem"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <span style={{ fontSize: "1.6rem" }}>📈</span>
            <h1 style={{ fontSize: "1.1rem", letterSpacing: "0.08em" }}>
              YURUI<span style={{ color: "var(--accent)" }}>STOCKS</span>
            </h1>
          </div>
          <span style={{ fontSize: "0.6rem", color: "var(--accent-2)" }}>
            ▸ PIXEL MARKET TERMINAL v1.0 <span className="blink">▮</span>
          </span>
          <a
            href="/profile"
            className="pixel-btn"
            style={{ textDecoration: "none", fontSize: "0.55rem", padding: "0.5rem 0.7rem" }}
          >
            👤 PROFILE
          </a>
        </div>
      </header>

      {/* OAuth2 login panel */}
      <AuthPanel />

      {/* Search bar */}
      <section className="pixel-panel" style={{ marginBottom: "1.5rem" }}>
        <div
          style={{
            display: "flex",
            gap: "0.75rem",
            flexWrap: "wrap",
            alignItems: "center"
          }}
        >
          <input
            className="pixel-input"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && fetchData()}
            placeholder="Enter stock code"
            style={{ flex: 1, minWidth: "140px" }}
          />
          <button
            className="pixel-btn"
            onClick={() => fetchData()}
            disabled={loading}
          >
            {loading ? "LOADING..." : "QUERY"}
          </button>
          {quote && <WatchlistPicker code={quote.code} />}
        </div>
        <div
          style={{
            display: "flex",
            gap: "0.5rem",
            marginTop: "0.9rem",
            flexWrap: "wrap"
          }}
        >
          {QUICK_STOCKS.map((s) => (
            <button
              key={s}
              className="pixel-btn"
              style={{
                fontSize: "0.55rem",
                padding: "0.4rem 0.6rem",
                background:
                  quote?.code === s ? "var(--accent)" : "var(--bg-panel-alt)",
                color: quote?.code === s ? "#1a1c2c" : "var(--text)"
              }}
              onClick={() => {
                setCode(s);
                fetchData(s);
              }}
            >
              {s}
            </button>
          ))}
        </div>
      </section>

      {loading && !quote && (
        <section className="pixel-panel" style={{ textAlign: "center" }}>
          <span className="blink">▚▞ LOADING MARKET DATA... ▞▚</span>
        </section>
      )}

      {advice?.error && !quote && (
        <section
          className="pixel-panel"
          style={{ borderColor: "var(--down)", color: "var(--down)" }}
        >
          ⚠ {advice.error}
        </section>
      )}

      {quote && (
        <>
          {/* Quote summary */}
          <section className="pixel-panel" style={{ marginBottom: "1.5rem" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "1rem",
                alignItems: "flex-start"
              }}
            >
              <div>
                <h2 style={{ fontSize: "0.9rem", marginBottom: "0.6rem" }}>
                  {quote.name}
                </h2>
                <div
                  style={{
                    fontSize: "2rem",
                    color: trendPositive ? "var(--up)" : "var(--down)"
                  }}
                >
                  {currencySymbol(history?.currency)}
                  {quote.price.toFixed(2)}
                </div>
              </div>
              <div
                style={{
                  fontSize: "0.8rem",
                  textAlign: "right",
                  padding: "0.4rem 0.7rem",
                  border: "3px solid var(--border)",
                  background: "var(--bg-panel-alt)"
                }}
              >
                <div className={positive ? "up" : "down"}>
                  {positive ? "▲" : "▼"}{" "}
                  {positive ? "+" : ""}
                  {quote.change.toFixed(2)} ({positive ? "+" : ""}
                  {quote.changePercent.toFixed(2)}%)
                </div>
                <div style={{ fontSize: "0.55rem", marginTop: "0.4rem" }}>
                  TICKER: {quote.code}
                </div>
              </div>
            </div>
          </section>

          {/* Chart */}
          <section className="pixel-panel" style={{ marginBottom: "1.5rem" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                marginBottom: "0.75rem",
                fontSize: "0.6rem",
                color: "var(--accent)"
              }}
            >
              <span>▦ PRICE HISTORY (DAILY)</span>
              <span>
                RANGE: {currencySymbol(history?.currency)}
                {history ? history.points[0].close.toFixed(2) : "-"} →{" "}
                {currencySymbol(history?.currency)}
                {history
                  ? history.points[history.points.length - 1].close.toFixed(2)
                  : "-"}
              </span>
            </div>
            {history ? (
              <PixelChart
                points={history.points}
                currency={currencySymbol(history.currency)}
              />
            ) : (
              <div style={{ textAlign: "center", padding: "2rem" }}>
                <span className="blink">NO CHART DATA</span>
              </div>
            )}
          </section>

          {/* AI advice */}
          <section className="pixel-panel">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                marginBottom: "0.75rem",
                fontSize: "0.6rem",
                color: "var(--accent-2)"
              }}
            >
              <span>🤖 AI ADVISOR OUTPUT</span>
              <span className="blink">▮</span>
            </div>
            {advice?.error ? (
              <div style={{ color: "var(--down)", fontSize: "0.65rem" }}>
                {advice.error}
              </div>
            ) : advice?.advice ? (
              <div
                style={{
                  whiteSpace: "pre-wrap",
                  fontSize: "0.68rem",
                  lineHeight: 2,
                  color: "var(--text)",
                  borderLeft: "4px solid var(--accent)",
                  paddingLeft: "0.9rem"
                }}
              >
                {advice.advice}
              </div>
            ) : (
              <div style={{ fontSize: "0.65rem" }}>
                <span className="blink">ANALYZING...</span>
              </div>
            )}
            <div
              style={{
                marginTop: "0.9rem",
                fontSize: "0.5rem",
                color: "#7a7c9c"
              }}
            >
              * AI advice is for informational purposes only. Not financial
              advice.
            </div>
          </section>
        </>
      )}
    </main>
  );
}
