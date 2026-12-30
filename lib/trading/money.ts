/**
 * Integer money maths. Floating point cannot represent most decimal amounts
 * (0.1 + 0.2 !== 0.3), so balances are cents, prices 1/10,000 dollar and
 * quantities 1/1,000,000 share, all as BigInt.
 */
const QTY_SCALE = 1_000_000n;
const PRICE_SCALE = 10_000n;
const CENTS = 100n;

/** Parses a plain decimal string into scaled integer units. Rejects signs, exponents and excess precision. */
export function parseDecimal(input: string, decimals: number): bigint {
  const match = /^(\d{1,12})(?:\.(\d+))?$/.exec(input.trim());
  if (!match) throw new Error('Enter a plain positive number');
  const fraction = match[2] ?? '';
  if (fraction.length > decimals) throw new Error(`Use at most ${decimals} decimal places`);
  return BigInt(match[1] + fraction.padEnd(decimals, '0'));
}

export const parseQty = (input: string) => parseDecimal(input, 6);

/** Market data arrives as a JS number, so round it to the nearest 1/10,000 dollar. */
export function priceToE4(price: number): bigint {
  if (!Number.isFinite(price) || price <= 0) throw new Error('Invalid price');
  return BigInt(Math.round(price * 10_000));
}

const divRound = (n: bigint, d: bigint) => (n + d / 2n) / d;

/** quantity x price, in cents, rounded half up. */
export const notionalCents = (qtyMicros: bigint, priceE4: bigint) =>
  divRound(qtyMicros * priceE4 * CENTS, QTY_SCALE * PRICE_SCALE);

/** Share of the cost basis released by selling part of a position. Selling everything releases all of it. */
export const releasedCost = (costCents: bigint, sellQty: bigint, heldQty: bigint) =>
  sellQty === heldQty ? costCents : divRound(costCents * sellQty, heldQty);

export const centsToNumber = (cents: bigint) => Number(cents) / 100;
export const qtyToNumber = (qty: bigint) => Number(qty) / 1_000_000;
export const priceToNumber = (price: bigint) => Number(price) / 10_000;
