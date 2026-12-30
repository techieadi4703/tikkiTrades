import { createHmac, timingSafeEqual } from 'node:crypto';

const sign = (payload, secret) => createHmac('sha256', `socket:${secret}`).update(payload).digest('base64url');

/** Short-lived proof of identity for the WebSocket handshake. */
export function createSocketToken(userId, secret, ttlMs = 60_000) {
  const payload = Buffer.from(JSON.stringify({ userId, exp: Date.now() + ttlMs })).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

/** Returns the user id, or null if the token is malformed, forged or expired. */
export function verifySocketToken(token, secret) {
  if (typeof token !== 'string' || !secret) return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload, secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const { userId, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return typeof userId === 'string' && exp > Date.now() ? userId : null;
  } catch {
    return null;
  }
}
