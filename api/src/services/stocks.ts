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
