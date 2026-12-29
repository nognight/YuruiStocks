# YuruiStocks 📈

A full-stack stock analysis application that visualizes live stock data with interactive web charts and exposes REST APIs for clients to fetch the latest stock quotes by stock code. It also leverages an AI assistant to analyze market data and generate investment advice, all surfaced directly in the web UI.

## ✨ Features

- **Interactive Stock Charts** — a web dashboard built with React and Next.js for visualizing stock trends.
- **Stock APIs** — a lightweight API server built with Hono for clients to query the latest stock data by stock code.
- **Live Market Data** — real-time stock data fetched from the [yahoo-finance2](https://www.npmjs.com/package/yahoo-finance2) package.
- **AI-Powered Analysis** — uses the NIM API to analyze stock data and produce investment advice, displayed on the web.
- **OAuth2 Login** — sign in with Google, Apple, WeChat or Telegram; users and linked OAuth accounts are stored in Cloudflare D1, hot login sessions live in Cloudflare KV (7-day TTL).

## 🧱 Tech Stack

| Layer        | Technology                     |
| ------------ | ------------------------------ |
| Web          | React, Next.js                 |
| API          | Hono                           |
| Market Data  | yahoo-finance2                 |
| AI Analysis  | NIM API                        |
| Auth         | OAuth2 (Google / Apple / WeChat / Telegram) |
| Database     | Cloudflare D1 (users, oauth_accounts, sessions) |
| Sessions     | Cloudflare KV (hot login sessions, 7-day TTL) |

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

# Install dependencies (npm workspaces installs web + api)
npm install
```

### Configuration

Create an `.env` file inside the `api` module and configure the following:

```env
# Your NIM API key for AI analysis
NVIDIA_API_KEY=your_nvidia_api_key
```

The API defaults to `nvidia/nemotron-3.5-super-vl-120b-a12b`. Existing `NIM_API_KEY` secrets still work. If both keys are present, NVIDIA NIM uses `NVIDIA_API_KEY`. Keep these keys on the server.

The dashboard sends the quote and recent price trend for analysis. It displays answer text as it arrives and excludes reasoning deltas. `GET /api/stocks/AAPL/analysis` returns the complete `{ code, advice }` JSON response. Append `?stream=1` for newline-delimited JSON with `text` chunks followed by `{"done":true}` on success or an `error` record on stream failure.

To switch to a different LLM provider (any OpenAI-compatible provider), set:

```env
# Provider name: "nim" (default) or any other OpenAI-compatible provider
LLM_PROVIDER=nim

# Optional custom base URL (defaults to NIM endpoint for "nim" provider)
# LLM_BASE_URL=

# Optional model override
# LLM_MODEL=
```

### Running the Web

```bash
npm run dev --workspace=web
```

Open [http://localhost:3000](http://localhost:3000) to view the web dashboard with stock charts.

### Running the API

```bash
npm run dev --workspace=api
```

The API server will be available on [http://localhost:3001](http://localhost:3001) and clients can fetch the latest stock data by stock code.

### Running both from the root

```bash
npm run dev
```

## ☁️ Deployment

The project ships with deployment configs for **Cloudflare Workers** (API) and **Vercel** (web).

### Deploy the API to Cloudflare Workers

The Hono API runs as a Cloudflare Worker. A `wrangler.toml` config lives in `api/`.

1. Install the CLI (already listed as a dev dependency):

   ```bash
   npm install --workspace=api
   ```

2. Log in to Cloudflare and set up your account:

   ```bash
   npx wrangler login
   ```

3. Store the secret API key (this is how you set up the token / API key on the worker):

   ```bash
   npx wrangler secret put NVIDIA_API_KEY --name yuruistocks-api
   ```

   You will be prompted to paste the value. The secret is encrypted and never committed.

4. (Optional) Set non-secret variables if you need to switch providers:

   ```bash
   npx wrangler secret put LLM_PROVIDER --name yuruistocks-api   # e.g. nim
   npx wrangler secret put LLM_BASE_URL --name yuruistocks-api   # optional
   npx wrangler secret put LLM_MODEL --name yuruistocks-api      # optional
   ```

5. Deploy:

   ```bash
   npm run deploy --workspace=api
   # or: npx wrangler deploy
   ```

   The worker will be available at `https://yuruistocks-api.<your-subdomain>.workers.dev`.
   To use a custom domain, edit `api/wrangler.toml` and uncomment the `routes` block.

6. Test locally with the worker runtime:

   ```bash
   npm run dev:worker --workspace=api
   ```

### Deploy the web to Vercel

The web module is a standard Next.js app, so Vercel deploys it out of the box. The `web/vercel.json` pins the framework and build settings.

1. Push the repo to GitHub (or import it directly into Vercel).
2. In the Vercel dashboard, set the **Root Directory** to `web`.
3. Add the required environment variable so the UI knows where the API lives:

   | Name                      | Example Value                                        |
   | ------------------------- | ---------------------------------------------------- |
   | `NEXT_PUBLIC_API_BASE_URL`| `https://yuruistocks-api.<your-subdomain>.workers.dev` |

4. Deploy. Every push to `main` (or a preview branch) triggers a new build.

> 💡 The web UI reads `NEXT_PUBLIC_API_BASE_URL` at build time. Set it to your Cloudflare Worker URL in production, or to `http://localhost:3001` for local development.

### Project Structure

```
YuruiStocks
├── package.json          # npm workspaces (web + api)
├── web/                  # React + Next.js module
│   ├── package.json      # dev / build / start scripts
│   ├── vercel.json       # Vercel deployment config
│   ├── .env.example      # example env vars for the web build
│   └── app/              # Next.js app router
└── api/                  # Hono.js module
    ├── package.json      # dev / build / deploy scripts
    ├── wrangler.toml     # Cloudflare Workers deployment config
    ├── db/schema.sql     # D1 schema (users, oauth_accounts, sessions, watchlists, user_settings)
    ├── .env.example      # example env vars for the API
    └── src/              # Hono app (yahoo-finance2 + OpenAI client)
        ├── app.ts        # shared Hono app (used by Node & Worker)
        ├── index.ts      # local Node server entry
        ├── worker.ts     # Cloudflare Worker entry
        ├── auth/         # OAuth2 login module (providers, D1 store, KV sessions)
        └── profile/      # Watchlists + user_settings module (types, D1 store, routes)
```

## 🔌 OAuth2 Login Module

The API includes an OAuth2 login module supporting **Google**, **Apple**, **WeChat** and **Telegram**. It persists users and their linked OAuth identities in Cloudflare **D1** and keeps hot login sessions in Cloudflare **KV** with a **7-day TTL**.

### Data model

```
users
    |
    | 1:n
    v
oauth_accounts
```

- `users.id` — unique application user id, a **UUID v7** generated at sign-up.
- `oauth_accounts` — one row per linked provider identity, storing `provider_user_id`, `nickname`, `from` (provider: google/apple/wechat/telegram) plus optional avatar/email/tokens.
- `sessions` — durable mirror of active sessions in D1.

### Session flow

1. User signs in via an OAuth provider; the callback exchanges the code for tokens and fetches the profile.
2. A new `users` + `oauth_accounts` row is created on first sign-in; existing identities just refresh the profile (1:N link).
3. A session is written to **KV** (7-day TTL) and mirrored to **D1**.
4. On later requests, the session is read from the **KV hot cache**; if it is cold (miss), the module **falls back to D1**, re-hydrates the KV cache, and returns it. If no session is found anywhere, the client is treated as logged out and directed to the login page.

### Setup (Cloudflare)

```bash
# 1. Create the D1 database and KV namespace
npx wrangler d1 create yuruistocks-db
npx wrangler kv namespace create SESSIONS

# 2. Paste the generated ids into api/wrangler.toml (database_id / kv id)

# 3. Apply the schema
npx wrangler d1 execute yuruistocks-db --remote --file=./db/schema.sql
```

Set the OAuth credentials as Worker secrets/vars (see `api/.env.example`), and set `FRONTEND_URL` in `api/wrangler.toml` so OAuth callbacks redirect back to your web app with credentialed CORS enabled:

```bash
npx wrangler secret put OAUTH_GOOGLE_CLIENT_ID
npx wrangler secret put OAUTH_GOOGLE_CLIENT_SECRET
# ... and for apple/wechat/telegram as needed
```

### API endpoints

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET    | `/api/auth/login` | Lists configured providers |
| GET    | `/api/auth/:provider` | Starts the OAuth2 flow (returns `{ url }` JSON, or redirects with `?redirect=1`) |
| GET    | `/api/auth/:provider/callback` | OAuth2 callback (Google / WeChat); exchanges code, creates session, redirects to `FRONTEND_URL` |
| POST   | `/api/auth/apple/callback` | Apple Sign In `form_post` callback; exchanges code using ES256 client secret JWT |
| POST   | `/api/auth/telegram` | Telegram login widget / `#tgAuthResult` callback (signed JSON or form payload) |
| GET    | `/api/auth/telegram/callback` | Telegram login widget `data-auth-url` GET callback |
| GET    | `/api/auth/me` | Returns the current session user (or `authenticated:false`) |
| POST   | `/api/auth/logout` | Destroys the current session and clears the session cookie |

> 💡 The web dashboard renders a login panel (Google/Apple/WeChat/Telegram buttons + session status) at the top of the page.

## ⭐ Watchlists & User Settings Module

Signed-in users can maintain **multiple watchlists** (each with a user-defined **mark**) containing **multiple stock codes**, plus a per-user **settings** blob.

### Data model

```
users
    |
    | 1:n          | 1:1
    v              v
watchlists   user_settings
    |
    | 1:n
    v
watchlist_stocks
```

- `watchlists` — one row per user-owned list; `mark` is a free-text label (e.g. `"Tech"`).
- `watchlist_stocks` — join table linking a watchlist to stock codes (unique per list).
- `user_settings` — one JSON row per user (defaults to `{}`), e.g. `{ "address": "..." }`.

### API endpoints

All endpoints require a valid session cookie (`yuruistocks_session`).

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET    | `/api/watchlists` | List the current user's watchlists (with stocks) |
| POST   | `/api/watchlists` | Create a watchlist, body `{ "mark": "Tech" }` |
| GET    | `/api/watchlists/:id` | Get one watchlist with its stocks |
| PATCH  | `/api/watchlists/:id` | Rename a watchlist, body `{ "mark": "..." }` |
| DELETE | `/api/watchlists/:id` | Delete a watchlist (stocks cascade) |
| POST   | `/api/watchlists/:id/stocks` | Add a stock, body `{ "code": "AAPL" }` |
| DELETE | `/api/watchlists/:id/stocks/:code` | Remove a stock from a watchlist |
| GET    | `/api/user-settings` | Get the current user's settings |
| PUT    | `/api/user-settings` | Upsert settings, body `{ "data": { "address": "..." } }` |

> 💡 The stock page shows a **☆ star** next to the query button; clicking it lets you pick (or create) a watchlist to add the current stock. The **👤 PROFILE** page (at `/profile`) lists all watchlists and the editable user settings.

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

## ✅ TODO / Deployment Checklist

Before using OAuth login, watchlists, and AI analysis in production, complete the following setup steps:

### 1. Cloudflare Workers (API)
- [ ] Set `FRONTEND_URL` in `api/wrangler.toml` to your deployed Vercel web URL (e.g. `https://<your-app>.vercel.app`) so OAuth callbacks redirect back to the UI and credentialed CORS allows session cookies. Optionally set `CORS_ORIGINS` for extra preview domains.
- [ ] Apply the D1 database schema to the remote database:
  ```bash
  npx wrangler d1 execute yuruistocks-db --remote --file=./api/db/schema.sql
  ```
- [ ] Set the NVIDIA NIM secret for AI stock analysis:
  ```bash
  npx wrangler secret put NVIDIA_API_KEY --name yuruistocks-api
  ```
- [ ] Configure at least one OAuth provider (non-secret IDs in `api/wrangler.toml` `[vars]`, secrets via `wrangler secret put`):
  - **Google**: `OAUTH_GOOGLE_CLIENT_ID`, secret `OAUTH_GOOGLE_CLIENT_SECRET`, redirect URI `https://yuruistocks-api.nognight.workers.dev/api/auth/google/callback`
  - **Apple**: `OAUTH_APPLE_CLIENT_ID`, `OAUTH_APPLE_TEAM_ID`, `OAUTH_APPLE_KEY_ID`, secret `OAUTH_APPLE_PRIVATE_KEY` (PKCS#8 PEM) or `OAUTH_APPLE_CLIENT_SECRET`, Return URL `https://yuruistocks-api.nognight.workers.dev/api/auth/apple/callback`
  - **WeChat**: `OAUTH_WECHAT_APP_ID`, secret `OAUTH_WECHAT_APP_SECRET`, callback domain pointing to `/api/auth/wechat/callback`
  - **Telegram**: secret `OAUTH_TELEGRAM_BOT_TOKEN`, and run `/setdomain` in `@BotFather` set to your `FRONTEND_URL` domain
- [ ] Redeploy the Worker (`npm run deploy --workspace=api`).

### 2. Vercel (Web)
- [ ] Ensure `NEXT_PUBLIC_API_BASE_URL` is set to your Cloudflare Worker URL (`https://yuruistocks-api.nognight.workers.dev`) in Vercel project settings and redeploy.

### 3. Optional / Future Improvements
- [ ] Configure ESLint for the `web/` workspace (`npm run lint --workspace=web`).
- [ ] Add multi-provider account linking for already signed-in users.
- [ ] Add more advanced technical indicators (e.g. MA, RSI, MACD) to the charts.

## 🗺️ Roadmap

- [x] Live stock chart visualization
- [x] Stock query API by stock code
- [x] AI-powered stock analysis & advice
- [x] OAuth2 login (Google / Apple / WeChat / Telegram) with D1 + KV sessions
- [x] User watchlists & profile settings
- [ ] More advanced technical indicators

## 🤝 Contributing

Contributions are welcome! Please open an issue or submit a pull request.

## 📄 License

This project is open source and available under the MIT License.
