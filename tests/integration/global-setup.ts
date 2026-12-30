import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const freePort = () => new Promise<number>((done) => {
  const server = createServer().listen(0, () => {
    const { port } = server.address() as { port: number };
    server.close(() => done(port));
  });
});

/** Uses TEST_DATABASE_URL if set (CI), otherwise starts a throwaway Postgres server. Never uses DATABASE_URL. */
export default async function setup() {
  let url = process.env.TEST_DATABASE_URL;
  let teardown = async () => {};
  if (!url) {
    const databaseDir = mkdtempSync(join(tmpdir(), 'tikki-pg-'));
    const port = await freePort();
    const server = new EmbeddedPostgres({ databaseDir, port, user: 'postgres', password: 'postgres', persistent: false, onLog: () => {} });
    await server.initialise();
    await server.start();
    url = `postgresql://postgres:postgres@localhost:${port}/postgres`;
    teardown = async () => { await server.stop(); rmSync(databaseDir, { recursive: true, force: true }); };
  }
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  await migrate(drizzle(pool), { migrationsFolder: 'db/migrations' });
  await pool.end();
  process.env.DATABASE_URL = url;
  return teardown;
}
