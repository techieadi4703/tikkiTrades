// Runs the production build against throwaway services. Nothing here touches your real database,
// Redis, email, AI quota or Inngest account. Requires `npm run build` first.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

export const TEST_SECRET = 'test-only-secret-that-is-at-least-32-characters';

const freePort = () => new Promise((done) => {
  const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => done(port)); });
});

export async function startTestServer({ port, env = {} }) {
  if (!existsSync('.next/BUILD_ID')) throw new Error('Run `npm run build` first');
  const cleanups = [];
  const stop = async () => { for (const fn of cleanups.reverse()) await fn(); cleanups.length = 0; };

  try {
    let databaseUrl = process.env.TEST_DATABASE_URL;
    if (!databaseUrl) {
      const databaseDir = mkdtempSync(join(tmpdir(), 'tikki-e2e-'));
      const pgPort = await freePort();
      const postgres = new EmbeddedPostgres({ databaseDir, port: pgPort, user: 'postgres', password: 'postgres', persistent: false, onLog: () => {} });
      await postgres.initialise();
      await postgres.start();
      cleanups.push(async () => { await postgres.stop(); rmSync(databaseDir, { recursive: true, force: true }); });
      databaseUrl = `postgresql://postgres:postgres@localhost:${pgPort}/postgres`;
    }
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
    await migrate(drizzle(pool), { migrationsFolder: 'db/migrations' });
    await pool.end();

    let redisUrl = process.env.TEST_REDIS_URL;
    if (!redisUrl) {
      const redisPort = await freePort();
      const redis = spawn('redis-server', ['--port', String(redisPort), '--save', '', '--appendonly', 'no', '--bind', '127.0.0.1'], { stdio: 'ignore' });
      redis.on('error', () => console.warn('redis-server is not installed, using the in-memory fallback'));
      cleanups.push(() => redis.kill());
      redisUrl = `redis://127.0.0.1:${redisPort}`;
    }

    // Accepts events so sign-up works, and drops them.
    const inngest = createServer((req, res) => {
      req.resume();
      res.setHeader('content-type', 'application/json').end(JSON.stringify({ ids: ['test'], status: 200 }));
    });
    const inngestPort = await freePort();
    await new Promise((done) => inngest.listen(inngestPort, '127.0.0.1', done));
    cleanups.push(() => new Promise((done) => { inngest.closeAllConnections(); inngest.close(done); }));

    const url = `http://localhost:${port}`;
    const app = spawn(process.execPath, ['server.js'], {
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        ...process.env,
        NODE_ENV: 'production', PORT: String(port), DATABASE_URL: databaseUrl, REDIS_URL: redisUrl,
        BETTER_AUTH_SECRET: TEST_SECRET, BETTER_AUTH_URL: url,
        MARKET_DATA: 'fixture', DEMO_LOGIN_ENABLED: 'true', LOG_LEVEL: 'silent',
        TRUST_PROXY_HOPS: '1', // lets each test act as a separate visitor
        INNGEST_DEV: `http://127.0.0.1:${inngestPort}`, INNGEST_EVENT_KEY: 'test',
        // Empty values stop Next.js from loading the real ones from .env.
        GROQ_API_KEY: '', GEMINI_API_KEY: '', FINNHUB_API_KEY: '', NODEMAILER_EMAIL: '', NODEMAILER_PASSWORD: '',
        NEXT_PUBLIC_SENTRY_DSN: '', MONGODB_URI: '', ...env,
      },
    });
    let exited = false;
    const exit = new Promise((done) => app.on('exit', () => { exited = true; done(); }));
    cleanups.push(async () => { if (!exited) { app.kill('SIGTERM'); await exit; } });

    for (let i = 0; ; i++) {
      if (exited) throw new Error('The app exited during startup');
      if (await fetch(`${url}/api/health`).then((r) => r.ok, () => false)) break;
      if (i > 120) throw new Error('The app did not become healthy');
      await new Promise((r) => setTimeout(r, 250));
    }
    return { url, databaseUrl, stop };
  } catch (e) {
    await stop();
    throw e;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await startTestServer({ port: Number(process.env.PORT || 3100) });
  console.log(`Test server ready on ${server.url}`);
  const quit = async () => { await server.stop(); process.exit(0); };
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
}
