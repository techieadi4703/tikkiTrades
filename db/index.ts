import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

// Survives dev hot reloads, which would otherwise leak a pool per reload.
const globalForDb = globalThis as unknown as { pgPool?: Pool };

let instance: Database | undefined;

/** Connects on first use, so importing this file (e.g. during `next build`) needs no database. */
export function getDb(): Database {
  if (instance) return instance;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const pool = (globalForDb.pgPool ??= new Pool({
    connectionString,
    max: Number(process.env.DB_POOL_MAX ?? 10),
    connectionTimeoutMillis: 5_000,
  }));
  pool.on('error', (err) => console.error('Idle Postgres client error:', err.message));
  instance = drizzle(pool, { schema });
  return instance;
}
