import { describe, expect, it, vi } from 'vitest';
import { createSocketToken, verifySocketToken } from '@/lib/auth/socket-token.mjs';
import { runTool, toolSpecs } from '@/lib/ai/tools';
import { alertSchema, holdingSchema, orderSchema, symbolSchema } from '@/lib/validations';

describe('socket token', () => {
  it('returns the user for a valid token only', () => {
    const token = createSocketToken('alice', 'secret');
    expect(verifySocketToken(token, 'secret')).toBe('alice');
    expect(verifySocketToken(token, 'other-secret')).toBeNull();
    expect(verifySocketToken(createSocketToken('alice', 'secret', -1), 'secret')).toBeNull();
  });
  it('rejects a token edited to name another user', () => {
    const [, signature] = createSocketToken('alice', 'secret').split('.');
    const payload = Buffer.from(JSON.stringify({ userId: 'bob', exp: Date.now() + 60_000 })).toString('base64url');
    expect(verifySocketToken(`${payload}.${signature}`, 'secret')).toBeNull();
  });
  it.each([undefined, null, 42, '', 'a', 'a.b', 'a.b.c', {}])('rejects %j', (token) => {
    expect(verifySocketToken(token, 'secret')).toBeNull();
  });
});

describe('input validation', () => {
  it.each(['../etc', 'AAPL&token=x', 'A B', '', 'TOOLONGSYMBOL123', '*'])('rejects symbol %j', (s) => {
    expect(symbolSchema.safeParse(s).success).toBe(false);
  });
  it.each([['aapl', 'AAPL'], ['brk.b', 'BRK.B'], ['RELIANCE.NS', 'RELIANCE.NS']])('accepts %s', (input, output) => {
    expect(symbolSchema.parse(input)).toBe(output);
  });
  it.each(['-1', '0', '0.0', '1e9', 'NaN', '', '1.1234567'])('rejects order quantity %j', (quantity) => {
    const order = { idempotencyKey: crypto.randomUUID(), symbol: 'AAPL', side: 'BUY', quantity };
    expect(orderSchema.safeParse(order).success).toBe(false);
  });
  it('rejects query objects and non-finite numbers', () => {
    expect(alertSchema.safeParse({ ticker: { $ne: null }, targetPrice: 1, condition: 'above' }).success).toBe(false);
    expect(alertSchema.safeParse({ ticker: 'AAPL', targetPrice: Infinity, condition: 'above' }).success).toBe(false);
    expect(holdingSchema.safeParse({ symbol: 'AAPL', shares: -5, averagePrice: 1, datePurchased: new Date() }).success).toBe(false);
  });
});

describe('assistant tools', () => {
  const data = { watchlist: vi.fn(), portfolio: vi.fn(), paperAccount: vi.fn(), paperOrders: vi.fn(), quote: vi.fn(async () => ({ price: 1 })) };
  it('gives the model no way to name a user', () => {
    expect(JSON.stringify(toolSpecs)).not.toMatch(/user_?id/i);
  });
  it('returns bad calls to the model as errors', async () => {
    expect(await runTool('drop_tables', '{}', data)).toContain('Unknown tool');
    expect(await runTool('constructor', '{}', data)).toContain('Unknown tool');
    expect(await runTool('get_quote', '{bad json', data)).toContain('Invalid arguments');
    expect(await runTool('get_quote', '{"symbol":"../x"}', data)).toContain('Invalid arguments');
    expect(data.quote).not.toHaveBeenCalled();
  });
});
