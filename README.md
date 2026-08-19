# YuruiStocks 📈

A full-stack stock analysis application that visualizes live stock data with interactive web charts and exposes REST APIs for clients to fetch the latest stock quotes by stock code. It also leverages an AI assistant to analyze market data and generate investment advice, all surfaced directly in the web UI.

## ✨ Features

- **Interactive Stock Charts** — a web dashboard built with React and Next.js for visualizing stock trends.
- **Stock APIs** — a lightweight API server built with Hono for clients to query the latest stock data by stock code.
- **Live Market Data** — real-time stock data fetched from the [yahoo-finance2](https://www.npmjs.com/package/yahoo-finance2) package.
- **AI-Powered Analysis** — uses the NIM API to analyze stock data and produce investment advice, displayed on the web.
- **Zero Database** — no database required for now, keeping the architecture simple and easy to run.

## 🧱 Tech Stack

| Layer        | Technology                     |
| ------------ | ------------------------------ |
| Web          | React, Next.js                 |
| API          | Hono                           |
| Market Data  | yahoo-finance2                 |
| AI Analysis  | NIM API                        |
| Database     | None (for now)                 |

## 📦 Architecture

```
┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐
│     Web UI      │ ────▶ │    Hono API     │ ────▶ │  Yahoo Finance  │
│ (React / Next)  │ ◀──── │  (stock quotes) │       │ (yahoo-finance2)│
└─────────────────┘       └────────┬────────┘       └─────────────────┘
                                   │
                                   ▼
                        ┌─────────────────┐
                        │    NIM API      │
                        │ (AI analysis)   │
                        └─────────────────┘
```

- The **web frontend** renders stock charts and displays AI-generated advice.
- The **API server** handles requests from clients, fetching the latest stock data by stock code via `yahoo-finance2`.
- The **AI analysis module** calls the NIM API to interpret the stock data and produce recommendations.

## 🚀 Getting Started

### Prerequisites

- Node.js (>= 18)
- npm / pnpm / yarn
- A valid NIM API key (for AI analysis)

### Installation

```bash
# Clone the repository
git clone https://cnb.cool/nognight/YuruiStocks.git
cd YuruiStocks

# Install dependencies
npm install
```

### Configuration

Create a `.env` file in the project root and configure the following:

```env
# Your NIM API key for AI analysis
NIM_API_KEY=your_nim_api_key
```

### Running the Web

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to view the web dashboard with stock charts.

### Running the API

```bash
npm run api
```

The API server will be available and clients can fetch the latest stock data by stock code.

## 🔌 API Usage

Fetch the latest stock quote by stock code:

```http
GET /api/stocks/:code
```

Example response:

```json
{
  "code": "AAPL",
  "name": "Apple Inc.",
  "price": 182.63,
  "change": 1.24,
  "changePercent": 0.68
}
```

## 🗺️ Roadmap

- [x] Live stock chart visualization
- [x] Stock query API by stock code
- [x] AI-powered stock analysis & advice
- [ ] Add database support for historical data
- [ ] Add user portfolio & watchlist
- [ ] More advanced technical indicators

## 🤝 Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) first, then open an issue or submit a pull request.

## 📄 License

This project is licensed under the [MIT License](LICENSE).
