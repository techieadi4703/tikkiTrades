import { describe, expect, it } from 'vitest';
import { notionalCents, parseQty, priceToE4, releasedCost } from '@/lib/trading/money';

describe('parseQty', () => {
  it('parses whole and fractional shares exactly', () => {
    expect(parseQty('10')).toBe(10_000_000n);
    expect(parseQty('0.1')).toBe(100_000n);
    expect(parseQty('1.000001')).toBe(1_000_001n);
  });
  it.each(['-1', '+1', '1e5', '', 'abc', 'NaN', 'Infinity', '1.0000001', '0x10', '1,000'])('rejects %j', (input) => {
    expect(() => parseQty(input)).toThrow();
  });
});

describe('notionalCents', () => {
  it('avoids the floating point error in 0.1 + 0.2', () => {
    const total = notionalCents(parseQty('0.1'), priceToE4(1)) + notionalCents(parseQty('0.2'), priceToE4(1));
    expect(total).toBe(30n);
  });
  it('rounds half a cent up', () => {
    expect(notionalCents(parseQty('1'), priceToE4(0.005))).toBe(1n);
    expect(notionalCents(parseQty('1'), priceToE4(0.0049))).toBe(0n);
  });
});

it('releases the whole cost basis when a position closes, leaving no residue', () => {
  const first = releasedCost(100n, 1n, 3n);
  const second = releasedCost(100n - first, 1n, 2n);
  const last = releasedCost(100n - first - second, 1n, 1n);
  expect(first + second + last).toBe(100n);
});

it.each([0, -1, NaN, Infinity])('rejects price %s', (price) => {
  expect(() => priceToE4(price)).toThrow();
});
