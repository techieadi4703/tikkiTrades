// npm run build && npm run test:load
// 1. Sends concurrent paper orders over HTTP, some twice with the same key, then audits every account in Postgres.
// 2. Measures a signed-in, database-backed page with autocannon.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import autocannon from 'autocannon';
import pg from 'pg';
import { startTestServer } from '../support/test-server.mjs';
import { percentile } from '../../evals/score';

const USERS = 100;
const ORDERS_PER_USER = 40; // with duplicates, still below the limit of 60 a minute per account
const CONCURRENCY = 50;
const DUPLICATE_EVERY = 5;

type ActionEntry = { exportedName: string };
const manifest = JSON.parse(readFileSync('.next/server/server-reference-manifest.json', 'utf8')) as { node: Record<string, ActionEntry> };
const actionId = (name: string) => Object.keys(manifest.node).find((id) => manifest.node[id].exportedName === name)!;

async function pool<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (next < items.length) { const i = next++; results[i] = await work(items[i]); } }));
  return results;
}

async function main() {
  const server = await startTestServer({ port: 3101 });
  const db = new pg.Client({ connectionString: server.databaseUrl });
  await db.connect();
  try {
    const call = (path: string, action: string, args: unknown[], headers: Record<string, string>) =>
      fetch(server.url + path, { method: 'POST', redirect: 'manual', body: JSON.stringify(args), headers: { 'content-type': 'text/plain;charset=UTF-8', origin: server.url, 'next-action': actionId(action), ...headers } });

    const cookies = await pool(Array.from({ length: USERS }, (_, i) => i), 8, async (i) => {
      const res = await call('/sign-in', 'signInAsGuest', [], { 'x-forwarded-for': `10.1.${i >> 8}.${i & 255}` });
      const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
      if (!cookie) throw new Error(`Guest login failed: ${res.status}`);
      return cookie;
    });

    const jobs = Array.from({ length: USERS * ORDERS_PER_USER }, (_, n) => ({
      cookie: cookies[n % USERS],
      // Every account gets 8 duplicates, for 48 requests in all.
      copies: Math.floor(n / USERS) % DUPLICATE_EVERY === 0 ? 2 : 1,
      order: { idempotencyKey: randomUUID(), symbol: ['AAPL', 'MSFT', 'NVDA'][n % 3], side: Math.random() < 0.6 ? 'BUY' : 'SELL', quantity: (Math.random() * 60 + 0.001).toFixed(3) },
    }));
    // Shuffled so orders for one account overlap.
    jobs.sort(() => Math.random() - 0.5);

    const latencies: number[] = [];
    let failed = 0;
    let requests = 0;
    const started = performance.now();
    await pool(jobs, CONCURRENCY, async ({ cookie, copies, order }) => {
      await Promise.all(Array.from({ length: copies }, async () => {
        const t = performance.now();
        const body = await call('/stocks/AAPL', 'submitOrder', [order], { cookie }).then((r) => r.text(), () => '');
        latencies.push(performance.now() - t);
        requests++;
        // A rejected order is a correct answer. Anything retryable or unreadable is a failure.
        if (!/"success":true|"retryable":false/.test(body)) failed++;
      }));
    });
    const seconds = (performance.now() - started) / 1000;

    const one = async (sql: string) => Number((await db.query(sql)).rows[0].n);
    const orders = {
      http_requests: requests, distinct_orders: jobs.length, accounts: USERS, concurrency: CONCURRENCY, failed_requests: failed,
      requests_per_second: Math.round(requests / seconds), p50_ms: Math.round(percentile(latencies, 50)), p95_ms: Math.round(percentile(latencies, 95)), p99_ms: Math.round(percentile(latencies, 99)),
      filled: await one(`select count(*) n from orders where status = 'FILLED'`), rejected: await one(`select count(*) n from orders where status = 'REJECTED'`),
    };
    const audit = {
      orders_missing_or_duplicated: Math.abs((await one('select count(*) n from orders')) - jobs.length),
      accounts_where_cash_differs_from_ledger: await one(`select count(*) n from trading_accounts a where a.cash_cents <> (select coalesce(sum(l.amount_cents), 0) from ledger_entries l where l.user_id = a.user_id)`),
      negative_cash_accounts: await one('select count(*) n from trading_accounts where cash_cents < 0'),
      positions_that_differ_from_orders: await one(`select count(*) n from (
        select user_id, symbol, sum(case side when 'BUY' then qty_micros else -qty_micros end) q from orders where status = 'FILLED' group by 1, 2
      ) o full join positions p using (user_id, symbol) where coalesce(o.q, 0) <> coalesce(p.qty_micros, 0)`),
    };

    const page = await autocannon({ url: `${server.url}/trading`, connections: 20, duration: 15, headers: { cookie: cookies[0] } });
    const trading_page = { connections: 20, seconds: 15, requests_per_second: Math.round(page.requests.average), p50_ms: page.latency.p50, p97_5_ms: page.latency.p97_5, p99_ms: page.latency.p99, errors: page.errors + page.non2xx };

    const report = { date: new Date().toISOString(), machine: `${cpus()[0].model}, client and server on the same machine, fixture prices`, orders, audit, trading_page };
    console.log(JSON.stringify(report, null, 2));
    mkdirSync('tests/load/results', { recursive: true });
    writeFileSync('tests/load/results/latest.json', JSON.stringify(report, null, 2) + '\n');
    if (failed || trading_page.errors || Object.values(audit).some(Boolean)) process.exitCode = 1;
  } finally {
    await db.end();
    await server.stop();
  }
}

main().then(() => process.exit(), (e) => { console.error(e); process.exit(1); });
