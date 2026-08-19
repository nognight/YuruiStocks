import YahooFinance from "yahoo-finance2";

// yahoo-finance2 v3+ requires instantiating a client (instance-based API).
const yahooFinance = new YahooFinance({
  suppressNotices: ["yahooSurvey"]
});

export interface StockQuote {
  code: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
}

export interface HistoryPoint {
  date: string;
  close: number;
  high: number;
  low: number;
  volume: number;
}

export interface StockHistory {
  code: string;
  currency: string;
  points: HistoryPoint[];
}

/**
 * Fetches the latest quote for a stock code using yahoo-finance2.
 */
export async function getStockQuote(code: string): Promise<StockQuote> {
  const quote = await yahooFinance.quote(code);

  if (!quote || quote.regularMarketPrice == null) {
    throw new Error(`No data found for stock code "${code}"`);
  }

  const price = quote.regularMarketPrice;
  const previousClose = quote.regularMarketPreviousClose ?? price;
  const change = price - previousClose;
  const changePercent = previousClose !== 0 ? (change / previousClose) * 100 : 0;

  return {
    code: code.toUpperCase(),
    name: quote.shortName || quote.longName || code.toUpperCase(),
    price,
    change,
    changePercent
  };
}

/**
 * Fetches daily historical close prices for a stock code using yahoo-finance2's
 * chart module. Returns an array of { date, close, high, low, volume } points
 * suitable for rendering a price chart.
 *
 * @param days number of trailing trading days to fetch (defaults to 90).
 */
export async function getStockHistory(
  code: string,
  days = 90
): Promise<StockHistory> {
  const end = new Date();
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);

  const result = await yahooFinance.chart(code, {
    period1: start,
    period2: end,
    interval: "1d",
    return: "array"
  });

  const points: HistoryPoint[] = (result.quotes || [])
    .filter((q) => q.close != null)
    .map((q) => ({
      date: q.date.toISOString().slice(0, 10),
      close: Number(q.close),
      high: q.high == null ? Number(q.close) : Number(q.high),
      low: q.low == null ? Number(q.close) : Number(q.low),
      volume: q.volume == null ? 0 : Number(q.volume)
    }));

  if (points.length === 0) {
    throw new Error(`No history data found for stock code "${code}"`);
  }

  return {
    code: code.toUpperCase(),
    currency: result.meta.currency || "USD",
    points
  };
}
