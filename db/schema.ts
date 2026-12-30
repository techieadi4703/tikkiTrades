import { sql } from 'drizzle-orm';
import {
  bigint, bigserial, boolean, check, doublePrecision, index, integer, jsonb, pgEnum, pgTable,
  primaryKey, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

// ---------- Better Auth ----------
export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  role: text('role').notNull().default('User'),
  isGuest: boolean('is_guest').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check('user_role_valid', sql`${t.role} in ('User', 'Premium User', 'Admin')`)]);

const userId = () => text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' });

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  token: text('token').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: userId(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('session_user_idx').on(t.userId)]);

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: userId(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('account_user_idx').on(t.userId)]);

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------- Product data ----------
export const watchlist = pgTable('watchlist', {
  userId: userId(),
  symbol: text('symbol').notNull(),
  company: text('company').notNull(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.userId, t.symbol] })]);

/** Positions the user types in by hand. Paper trading never touches this table. */
export const holdings = pgTable('holdings', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  symbol: text('symbol').notNull(),
  shares: doublePrecision('shares').notNull(),
  averagePrice: doublePrecision('average_price').notNull(),
  datePurchased: timestamp('date_purchased', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('holdings_user_symbol_uq').on(t.userId, t.symbol),
  check('holdings_positive', sql`${t.shares} > 0 and ${t.averagePrice} > 0`),
]);

export const alertCondition = pgEnum('alert_condition', ['above', 'below']);
export const alerts = pgTable('alerts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  ticker: text('ticker').notNull(),
  targetPrice: doublePrecision('target_price').notNull(),
  condition: alertCondition('condition').notNull(),
  triggeredAt: timestamp('triggered_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  index('alerts_active_idx').on(t.ticker).where(sql`${t.triggeredAt} is null`),
  index('alerts_user_idx').on(t.userId),
  check('alerts_price_positive', sql`${t.targetPrice} > 0`),
]);

export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  message: text('message').notNull(),
  read: boolean('read').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index('notifications_user_read_idx').on(t.userId, t.read)]);

export type AIReview = {
  emotionalBiases: string[];
  thesisStrength: number;
  keyRisks: string[];
  improvement: string;
};
export const journalEntries = pgTable('journal_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  ticker: text('ticker'),
  entryText: text('entry_text').notNull(),
  aiReview: jsonb('ai_review').$type<AIReview>(),
  createdAt: createdAt(),
}, (t) => [index('journal_user_created_idx').on(t.userId, t.createdAt)]);

export type NewsArticle = {
  id: number;
  headline: string;
  summary: string;
  url: string;
  source: string;
  datetime: number;
  /** Missing when the AI could not score the headline. */
  sentiment?: 'Positive' | 'Negative' | 'Neutral';
  image?: string;
};
export type SentinelScore = {
  score: number;
  verdict: 'Strong Buy' | 'Buy' | 'Hold' | 'Sell' | 'Strong Sell';
  rationale: string;
  bulls: string[];
  bears: string[];
};
export const newsCache = pgTable('news_cache', {
  symbol: text('symbol').primaryKey(),
  articles: jsonb('articles').$type<NewsArticle[]>().notNull(),
  sentinelScore: jsonb('sentinel_score').$type<SentinelScore>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------- Paper trading ----------
// Money is integer cents, prices are 1/10,000 dollar, quantities are 1/1,000,000 share.
export const orderSide = pgEnum('order_side', ['BUY', 'SELL']);
export const orderStatus = pgEnum('order_status', ['FILLED', 'REJECTED']);
export const ledgerType = pgEnum('ledger_type', ['DEPOSIT', 'BUY', 'SELL', 'RESET']);

export const tradingAccounts = pgTable('trading_accounts', {
  userId: userId().primaryKey(),
  cashCents: bigint('cash_cents', { mode: 'bigint' }).notNull(),
  startingCashCents: bigint('starting_cash_cents', { mode: 'bigint' }).notNull(),
  createdAt: createdAt(),
}, (t) => [check('cash_not_negative', sql`${t.cashCents} >= 0`)]);

export const positions = pgTable('positions', {
  userId: text('user_id').notNull().references(() => tradingAccounts.userId, { onDelete: 'cascade' }),
  symbol: text('symbol').notNull(),
  qtyMicros: bigint('qty_micros', { mode: 'bigint' }).notNull(),
  costCents: bigint('cost_cents', { mode: 'bigint' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.symbol] }),
  check('position_positive', sql`${t.qtyMicros} > 0 and ${t.costCents} >= 0`),
]);

export const orders = pgTable('orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: text('user_id').notNull().references(() => tradingAccounts.userId, { onDelete: 'cascade' }),
  idempotencyKey: uuid('idempotency_key').notNull(),
  symbol: text('symbol').notNull(),
  side: orderSide('side').notNull(),
  qtyMicros: bigint('qty_micros', { mode: 'bigint' }).notNull(),
  priceE4: bigint('price_e4', { mode: 'bigint' }).notNull(),
  notionalCents: bigint('notional_cents', { mode: 'bigint' }).notNull(),
  realizedPnlCents: bigint('realized_pnl_cents', { mode: 'bigint' }),
  status: orderStatus('status').notNull(),
  rejectReason: text('reject_reason'),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('orders_idempotency_uq').on(t.userId, t.idempotencyKey),
  index('orders_user_created_idx').on(t.userId, t.createdAt),
  check('order_positive', sql`${t.qtyMicros} > 0 and ${t.priceE4} > 0 and ${t.notionalCents} >= 0`),
]);

/** Append-only: a trigger in the migrations rejects UPDATE and DELETE. */
export const ledgerEntries = pgTable('ledger_entries', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: text('user_id').notNull().references(() => tradingAccounts.userId, { onDelete: 'cascade' }),
  orderId: uuid('order_id').references(() => orders.id),
  type: ledgerType('type').notNull(),
  amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
  balanceAfterCents: bigint('balance_after_cents', { mode: 'bigint' }).notNull(),
  createdAt: createdAt(),
}, (t) => [
  index('ledger_user_idx').on(t.userId, t.id),
  uniqueIndex('ledger_order_uq').on(t.orderId),
]);

/** One row per assistant answer, so quality, latency and token use can be tracked in production. */
export const aiCalls = pgTable('ai_calls', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  model: text('model').notNull(),
  toolsUsed: jsonb('tools_used').$type<string[]>().notNull(),
  latencyMs: integer('latency_ms').notNull(),
  promptTokens: integer('prompt_tokens').notNull(),
  completionTokens: integer('completion_tokens').notNull(),
  ok: boolean('ok').notNull(),
  createdAt: createdAt(),
}, (t) => [index('ai_calls_created_idx').on(t.createdAt)]);
