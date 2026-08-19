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

/**
 * A single normalized series for one stock, used to overlay multiple stocks
 * on a single "combination" chart.
 */
export interface ComparisonSeries {
  code: string;
  name: string;
  currency: string;
  /** Index values where the first point is normalized to 100. */
  points: {
    date: string;
    /** percentage value relative to the first close (100 = first close). */
    value: number;
  }[];
}

/**
 * Fetches historical closes for several stock codes and normalizes each
 * series to a common baseline (first close = 100) so they can be overlaid on
 * the same chart regardless of absolute price.
 *
 * @param codes   comma-separated or array of stock codes.
 * @param days    number of trailing trading days (defaults to 90).
 * @returns list of normalized comparison series (only those with data).
 */
export async function getComparisonHistory(
  codes: string[],
  days = 90
): Promise<ComparisonSeries[]> {
  const unique = Array.from(new Set(codes.map((c) => c.trim().toUpperCase()))).filter(
    Boolean
  );
  const series: ComparisonSeries[] = [];

  for (const code of unique) {
    try {
      const history = await getStockHistory(code, days);
      const closes = history.points.map((p) => p.close);
      const base = closes[0];
      if (!closes.length || base === 0) continue;

      series.push({
        code: history.code,
        name: history.code,
        currency: history.currency,
        points: history.points.map((p) => ({
          date: p.date,
          value: (p.close / base) * 100
        }))
      });
    } catch {
      // Skip individual stocks that fail to load so one bad ticker doesn't
      // break the whole combination chart.
    }
  }

  return series;
}
