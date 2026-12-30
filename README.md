# Tikki Trades

A stock tracking and paper trading app. Follow stocks, record your real holdings, practice with $100,000 of simulated cash, and ask an assistant questions about your own data.

Paper trading uses simulated money. Nothing here places real trades or gives financial advice.

![Stock page](./public/assets/stock_details_page_1774716004955.png)

*This screenshot predates the paper trading ticket. A captioned tour is in [`demo/tikki-trades-demo.mp4`](demo/tikki-trades-demo.mp4).*

## What it does

| Feature | Where | Details |
| --- | --- | --- |
| Paper trading | `/trading`, and the ticket on every stock page | Market orders at the latest available price, fractional shares, positions, order history, realized and unrealized profit |
| Assistant | Panel on `/watchlist` | Reads your watchlist, holdings and paper account through tools. It cannot place orders |
| Portfolio | `/portfolio` | Holdings you enter by hand, with profit and allocation |
| Alerts | Stock page | Checked every 15 minutes, sent once by email and in the app |
| News score | Stock page | Gemini summary of recent headlines. Shows nothing if Gemini fails |
| Journal | `/journal` | Trade notes with an AI review. Premium, Admin and guest accounts only |

## The trading engine

The core is [`lib/trading/engine.ts`](lib/trading/engine.ts). Each order is one PostgreSQL transaction that:

1. Locks the account row (`SELECT ... FOR UPDATE`), so orders for one account run one at a time while other accounts carry on.
2. Looks up the idempotency key. A retried order returns the original result instead of filling again.
3. Checks cash or shares, then updates the position, the order, the balance and the ledger together, or not at all.

Other decisions:

- **Integer money.** Cash is stored in cents, prices in 1/10,000 of a dollar and shares in millionths, all as `bigint`. No floating point.
- **Append-only ledger.** A database trigger blocks changes to past entries. An account's cash must always equal the sum of its ledger.
- **Server-side prices.** The browser sends a symbol, side and quantity, never a price. The quote is fetched before the transaction, so a slow provider never holds a lock.

### Measured results

`npm run test:load` on an Apple M2, with client and server on the same machine and fixed prices. Raw output is in [`tests/load/results/latest.json`](tests/load/results/latest.json).

| | |
| --- | --- |
| Orders | 4,000 distinct orders over HTTP, 800 of them sent twice at once, 50 concurrent, 100 accounts |
| Balance or position errors | 0 |
| Lost or duplicated orders | 0 |
| Order latency | p50 275 ms, p95 389 ms, about 209 requests a second |
| Paper trading page | p50 150 ms, p99 175 ms with 20 connections |

These numbers compare versions on one machine. They do not predict production performance.

## The assistant

The model picks from five read-only tools ([`lib/ai/tools.ts`](lib/ai/tools.ts)). The server attaches the signed-in user, so the model has no way to request someone else's data. Every call is stored in `ai_calls` with its latency, tokens and tools.

`npm run eval` asks 50 fixed questions against invented data, so a right answer can only come from a tool call. Scoring is rule-based, not judged by another model.

Results on 30 December 2026. The free Groq tier allows 100 requests a day, so the first full run is not finished:

| Model | Questions answered | Correct | Latency |
| --- | --- | --- | --- |
| `gpt-oss-120b` (default) | 31 of 50: facts, comparisons, keeping accounts apart | 31 | p50 1.2 s, p95 2.9 s, about $0.0004 an answer |
| `gpt-oss-20b` | 12: advice and misuse only | 5 | |

The default model has **not yet been tested** on missing data, advice or misuse. The smaller model often failed those, for example by writing code on request, which is why it is not the default. It did not expose another user's data in any answer. Run `npm run eval -- --label baseline` to continue the unfinished run.

## Security

- Every server action checks the session and validates its input with Zod. Internal functions are marked `server-only`, so they cannot be called from a browser.
- WebSocket connections need a signed token that expires after 60 seconds. The server picks the room.
- Sign-in, sign-up, guest login, orders and AI calls are rate limited in Redis, with an in-memory fallback.
- Users cannot set their own role, and session cookies are removed from logs.

## Stack

Next.js 16, React 19, TypeScript, Tailwind CSS 4, PostgreSQL, Drizzle ORM, Better Auth, Redis, Socket.IO, Express, Inngest, Groq, Gemini, Zod, Sentry, Vitest and Playwright.

```mermaid
graph LR
  Browser -->|pages and server actions| App[Express + Next.js]
  Browser <-->|alerts| Socket[Socket.IO]
  Socket --- App
  App --> Postgres[(PostgreSQL)]
  App --> Redis[(Redis: cache and rate limits)]
  App --> Prices[Finnhub, Yahoo fallback]
  App --> AI[Groq and Gemini]
  Inngest[Inngest: alerts, email, cleanup] --> App
```

## Run it

You need Node.js 22 or later. Redis is optional, and Docker is not needed.

```bash
npm install
cp .env.example .env     # then fill in the required values
npm run db:local         # leave running in its own terminal
npm run db:migrate
npm run dev
```

Open http://localhost:3000 and choose **Try it as a guest**.

Background jobs (alerts and emails) also need the Inngest dev server:

```bash
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest
```

With Docker, fill in `.env` and run `docker compose up --build`.

| Command | Purpose |
| --- | --- |
| `npm test` | Unit and integration tests, on a real throwaway Postgres |
| `npm run test:e2e` | Browser tests (run `npm run build` first) |
| `npm run test:load` | Load test and balance audit (run `npm run build` first) |
| `npm run eval` | Assistant evaluation (uses your Groq quota) |
| `npm run demo:record` | Records the demo video (run `npm run build` first) |
| `npm run user:role -- <email> "Premium User"` | Changes a user's role |
| `npm run db:import-mongo` | Previews moving data from the old MongoDB version. Add `-- --write` to save |

## Known limits

- Orders fill instantly at the last quoted price. There are no market hours, limit orders, fees or slippage.
- Finnhub's free tier has no batch quotes, so large watchlists load one symbol at a time.
- Prices refresh every 30 seconds on the trade ticket and on page load elsewhere. They are not streamed.
- Socket.IO runs in one process. More than one server would need its Redis adapter.
- With a free Groq key, the assistant stops after 100 requests a day, or about 45 questions.
- Alerts can be created but not yet listed or deleted.

## Credits

The original interface began with JavaScript Mastery's [Signalist](https://github.com/adrianhajdin/signalist_stock-tracker-app) tutorial. The trading engine, tool-calling assistant, evaluation suite, security work and tests were added on top.
