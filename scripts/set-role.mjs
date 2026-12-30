// Usage: npm run user:role -- someone@example.com "Premium User"
import 'dotenv/config';
import pg from 'pg';

const [email, role] = process.argv.slice(2);
if (!email || !['User', 'Premium User', 'Admin'].includes(role)) {
  console.error('Usage: npm run user:role -- <email> "User" | "Premium User" | "Admin"');
  process.exit(1);
}
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const { rowCount } = await client.query('update "user" set role = $1, updated_at = now() where email = $2', [role, email.toLowerCase()]);
await client.end();
console.log(rowCount ? `${email} is now ${role}` : `No user with email ${email}`);
process.exitCode = rowCount ? 0 : 1;
