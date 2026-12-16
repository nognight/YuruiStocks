# Repository Guidelines

## Project Structure

YuruiStocks uses two npm workspaces. The Next.js dashboard lives in `web/`. Put routes and global styles in `web/app/`, reusable React components in `web/components/`, and shared API calls in `web/lib/api.ts`. Chart components render SVG directly.

The Hono API registers routes in `api/src/app.ts`. Stock data comes from `services/stocks.ts` and AI analysis uses `llm/client.ts`, both under `api/src/`. Keep authentication and profile logic in their respective `auth/` and `profile/` directories. The D1 schema lives in `api/db/schema.sql`.

## Development and Build Commands

Use Node.js 18 or newer. Run commands from the repository root.

- `npm ci` installs both workspaces from the shared lockfile.
- `npm run dev -w api` starts the Node API on port 3001 with file watching.
- `npm run dev -w web` starts Next.js on port 3000 in a second terminal.
- `npm run build` builds the dashboard and compiles the API to `api/dist/`.

For OAuth work, use `npm run dev:worker -w api` to run Wrangler with D1 and KV bindings. The Node server uses stubs. Set `NEXT_PUBLIC_API_BASE_URL` in `web/.env.local` to Wrangler’s local URL. Keep `NVIDIA_API_KEY` and OAuth secrets server-side.

## Coding Style and Naming

Both workspaces use strict TypeScript. Match existing two-space indentation, double quotes, and semicolons. Use PascalCase for React components and their filenames, such as `PixelChart.tsx`, and camelCase for functions and variables. Include `.js` extensions in relative API imports. The web lint script runs `next lint` and may prompt for initial ESLint setup.

## Testing

Run `npm test -w api` to execute Node’s test runner through `tsx`. Name tests `api/tests/*.test.ts`. Follow `llm.test.ts` to simulate external providers locally. No coverage threshold or web test script is configured. For UI changes, check the affected flow in the browser and record the result.

## Commits and Pull Requests

Prefer the common `feat:` and `fix:` prefixes with a short action summary, such as `feat: add combination chart for watchlist stocks`. Describe the change, link related issues, and list verification steps. Include screenshots for visible changes and flag any schema or configuration updates.
