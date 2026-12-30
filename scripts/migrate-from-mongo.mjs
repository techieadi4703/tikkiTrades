// Copies existing data from MongoDB to Postgres. Only reads from MongoDB.
// Prints a dry-run report by default. Add --write to save. Safe to run twice.
import 'dotenv/config';
import { MongoClient } from 'mongodb';
import pg from 'pg';

const write = process.argv.includes('--write');
const { MONGODB_URI, DATABASE_URL } = process.env;
if (!MONGODB_URI || !DATABASE_URL) throw new Error('Set both MONGODB_URI and DATABASE_URL');

const mongo = await new MongoClient(MONGODB_URI).connect();
const source = mongo.db();
const target = new pg.Client({ connectionString: DATABASE_URL });
await target.connect();

const id = (v) => String(v);
const now = new Date();
const report = {};
let userIds = new Set();

async function copy(collection, table, toRow) {
  const stats = (report[table] = { found: 0, copied: 0, skipped: 0 });
  for await (const doc of source.collection(collection).find()) {
    stats.found++;
    const row = toRow(doc);
    // Rows whose user no longer exists cannot satisfy the foreign key.
    if (!row || ('user_id' in row && !userIds.has(row.user_id))) { stats.skipped++; continue; }
    const cols = Object.keys(row);
    await target.query('savepoint item');
    try {
      const { rowCount } = await target.query(
        `insert into "${table}" (${cols.map((c) => `"${c}"`).join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) on conflict do nothing`,
        Object.values(row),
      );
      if (rowCount) stats.copied++; else stats.skipped++;
    } catch (e) {
      await target.query('rollback to savepoint item');
      stats.skipped++;
      console.warn(`${table} ${id(doc._id)}: ${e.message}`);
    }
  }
}

try {
  await target.query('begin');
  await copy('user', 'user', (d) => {
    userIds.add(id(d._id));
    return { id: id(d._id), name: d.name ?? 'User', email: d.email, email_verified: d.emailVerified ?? false, image: d.image ?? null, role: d.role ?? 'User', created_at: d.createdAt ?? now, updated_at: d.updatedAt ?? now };
  });
  // Password hashes move as they are, so people keep their passwords. Sessions do not move: everyone signs in again.
  await copy('account', 'account', (d) => ({ id: id(d._id), account_id: id(d.accountId), provider_id: d.providerId, user_id: id(d.userId), password: d.password ?? null, created_at: d.createdAt ?? now, updated_at: d.updatedAt ?? now }));
  await copy('watchlists', 'watchlist', (d) => ({ user_id: id(d.userId), symbol: d.symbol, company: d.company, created_at: d.addedAt ?? now }));
  await copy('portfolios', 'holdings', (d) => ({ user_id: id(d.userId), symbol: d.symbol, shares: d.shares, average_price: d.averagePrice, date_purchased: d.datePurchased, created_at: d.addedAt ?? now }));
  // These tables have no natural key, so a second run would duplicate rows. Copy each only while it is empty.
  for (const [collection, table, map] of [
    ['alerts', 'alerts', (d) => ({ user_id: id(d.userId), ticker: d.ticker, target_price: d.targetPrice, condition: d.condition, triggered_at: d.triggered ? (d.triggeredAt ?? now) : null, created_at: d.createdAt ?? now })],
    ['notifications', 'notifications', (d) => ({ user_id: id(d.userId), message: d.message, read: d.read ?? false, created_at: d.createdAt ?? now })],
    ['journalentries', 'journal_entries', (d) => ({ user_id: id(d.userId), ticker: d.ticker ?? null, entry_text: d.entryText, ai_review: typeof d.aiReview?.thesisStrength === 'number' ? JSON.stringify(d.aiReview) : null, created_at: d.createdAt ?? now })],
  ]) {
    const { rows } = await target.query(`select exists (select 1 from "${table}") as used`);
    if (rows[0].used) report[table] = 'already has rows, not copied';
    else await copy(collection, table, map);
  }
  await target.query(write ? 'commit' : 'rollback');
  console.table(report);
  console.log(write ? 'Saved.' : 'Dry run only, nothing saved. Add --write to save.');
} catch (e) {
  await target.query('rollback');
  throw e;
} finally {
  await target.end();
  await mongo.close();
}
