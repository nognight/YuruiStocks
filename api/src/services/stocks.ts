// Stock data service backed directly by Yahoo Finance's public HTTP API.
//
// We deliberately call the raw endpoints with `fetch` instead of going through
// the `yahoo-finance2` npm package. The library fetches a signed "crumb" from
// Yahoo before every request; on many networks / regions Yahoo returns HTTP 403
// for that crumb request ("Failed to get crumb, status 403"), which makes every
// quote/chart call fail. The chart endpoint itself does NOT require a crumb and
// returns all the data we need (meta + OHLC history), so we use it everywhere.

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

/** Flat object of the fields we read from the chart endpoint's `meta`. */
interface ChartMeta {
  currency?: string;
  symbol?: string;
  regularMarketPrice?: number;
  previousClose?: number;
  shortName?: string;
  longName?: string;
}

/** Raw response shape of `https://query1.finance.yahoo.com/v8/finance/chart/:code`. */
interface ChartResponse {
  chart?: {
    result?: Array<{
      meta?: ChartMeta;
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: (number | null)[];
          high?: (number | null)[];
          low?: (number | null)[];
          close?: (number | null)[];
          volume?: (number | null)[];
        }>;
      };
    }>;
    error?: { code?: string; description?: string } | null;
  };
}

const YAHOO_CHART_HOST = "https://query1.finance.yahoo.com";

const CHART_HEADERS: Record<string, string> = {
  // A realistic browser UA helps avoid Yahoo's bot/consent wall.
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  Accept: "application/json",
};

/**
 * Fetches and parses the Yahoo Finance chart payload for a stock code.
 * Used as the single source of data for both quotes and history.
 */
async function fetchChart(
  code: string,
  period1: Date,
  period2: Date,
  interval: string
): Promise<ChartResponse["chart"]> {
  // Build the query the same way Yahoo's own client does (see the working URL
  // referenced in the issue): useYfid, includePrePost, events, lang, period1/2.
  const query = [
    "useYfid=true",
    `interval=${encodeURIComponent(interval)}`,
    "includePrePost=true",
    "events=div%7Csplit%7Cearn",
    "lang=en-US",
    `period1=${Math.floor(period1.getTime() / 1000)}`,
    `period2=${Math.floor(period2.getTime() / 1000)}`,
  ].join("&");

  const url = `${YAHOO_CHART_HOST}/v8/finance/chart/${encodeURIComponent(
    code.toUpperCase()
  )}?${query}`;

  const res = await fetch(url, { headers: CHART_HEADERS });

  if (!res.ok) {
    // Non-2xx (e.g. 404 unknown ticker, 429 rate limit, 403 block).
    throw new Error(
      `Yahoo Finance chart request failed (${res.status} ${res.statusText})`
    );
  }

  const data = (await res.json()) as ChartResponse;
  const chart = data.chart;

  if (chart?.error) {
    throw new Error(
      chart.error.description || chart.error.code || "Yahoo Finance chart error"
    );
  }

  const result = chart?.result?.[0];
  if (!result || !result.meta || !result.meta.symbol) {
    throw new Error(`No data found for stock code "${code}"`);
  }

  return chart;
}

/**
 * Fetches the latest quote for a stock code from the chart endpoint's meta.
 */
export async function getStockQuote(code: string): Promise<StockQuote> {
  // A short range is enough to get the current meta (price, previous close, name).
  const end = new Date();
  const start = new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
  const chart = await fetchChart(code, start, end, "1d");

  const meta = chart!.result![0].meta!;
  const price = meta.regularMarketPrice;

  if (price == null) {
    throw new Error(`No data found for stock code "${code}"`);
  }

  const previousClose = meta.previousClose ?? price;
  const change = price - previousClose;
  const changePercent = previousClose !== 0 ? (change / previousClose) * 100 : 0;

  return {
    code: code.toUpperCase(),
    name: meta.shortName || meta.longName || code.toUpperCase(),
    price,
    change,
    changePercent,
  };
}

/**
 * Fetches daily historical close prices for a stock code from the chart
 * endpoint. Returns an array of { date, close, high, low, volume } points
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

  const chart = await fetchChart(code, start, end, "1d");
  const result = chart!.result![0];
  const meta = result.meta!;
  const timestamps = result.timestamp || [];
  const quote = result.indicators?.quote?.[0];

  const closes = quote?.close || [];
  const highs = quote?.high || [];
  const lows = quote?.low || [];
  const volumes = quote?.volume || [];

  const points: HistoryPoint[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const close = closes[i];
    if (close == null) continue; // skip gaps / non-trading rows

    const date = new Date(timestamps[i] * 1000);
    points.push({
      date: date.toISOString().slice(0, 10),
      close: Number(close),
      high: highs[i] == null ? Number(close) : Number(highs[i]),
      low: lows[i] == null ? Number(close) : Number(lows[i]),
      volume: volumes[i] == null ? 0 : Number(volumes[i]),
    });
  }

  if (points.length === 0) {
    throw new Error(`No history data found for stock code "${code}"`);
  }

  return {
    code: code.toUpperCase(),
    currency: meta.currency || "USD",
    points,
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
          value: (p.close / base) * 100,
        })),
      });
    } catch {
      // Skip individual stocks that fail to load so one bad ticker doesn't
      // break the whole combination chart.
    }
  }

  return series;
}
