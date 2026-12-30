// Runs a real Postgres server from node_modules, for machines without Docker.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const port = Number(process.env.LOCAL_PG_PORT ?? 5433);
const databaseDir = resolve(process.env.LOCAL_PG_DIR ?? '.pgdata');
const pg = new EmbeddedPostgres({ databaseDir, port, user: 'postgres', password: 'postgres', persistent: true, onLog: () => {} });

const fresh = !existsSync(resolve(databaseDir, 'PG_VERSION'));
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase('tikki');
console.log(`Postgres ready: postgresql://postgres:postgres@localhost:${port}/tikki`);

const stop = async () => { await pg.stop(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
