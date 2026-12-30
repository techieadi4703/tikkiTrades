import express from 'express';
import next from 'next';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { RedisStore } from 'rate-limit-redis';
import rateLimit from 'express-rate-limit';
import Redis from 'ioredis';
import pino from 'pino';
import pinoHttp from 'pino-http';
import crypto from 'crypto';
import { verifySocketToken } from './lib/auth/socket-token.mjs';

const dev = process.env.NODE_ENV !== 'production';
const port = Number(process.env.PORT || 3000);
const app = next({ dev, port });
const handle = app.getRequestHandler();

await app.prepare(); // also loads .env

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  // Session cookies in logs would let anyone who can read them sign in as that user.
  redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
  transport: dev ? { target: 'pino-pretty', options: { colorize: true } } : undefined,
});

const server = express();
const httpServer = createServer(server);

// Number of proxies in front of the app. Leave at 0 unless there is one, or clients can fake their IP.
server.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 0));
server.disable('x-powered-by');

server.use(pinoHttp({
  logger,
  genReqId: (req) => {
    const id = req.headers['x-request-id'];
    return typeof id === 'string' && /^[\w-]{1,64}$/.test(id) ? id : crypto.randomUUID();
  },
  autoLogging: { ignore: (req) => req.url?.startsWith('/_next/') || req.url === '/api/health' },
}));

server.use((req, _res, nextFn) => {
  req.headers['x-client-ip'] = req.ip ?? 'unknown'; // overwrites anything the client sent
  nextFn();
});

const redisClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', { maxRetriesPerRequest: 1 });
redisClient.on('error', (err) => logger.error({ err: err.message }, 'Redis error'));

server.use('/api', rateLimit({
  store: new RedisStore({ sendCommand: (...args) => redisClient.call(...args) }),
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.RATE_LIMIT_MAX || 100),
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true, // a Redis outage should not take the API down
  // Inngest signs its own requests, and limiting them would drop scheduled jobs.
  skip: (req) => req.path.startsWith('/inngest') || req.path === '/health',
}));

const io = new Server(httpServer); // no CORS: only this site's pages may connect

io.use((socket, nextFn) => {
  const userId = verifySocketToken(socket.handshake.auth?.token, process.env.BETTER_AUTH_SECRET);
  if (!userId) return nextFn(new Error('unauthorized'));
  socket.data.userId = userId;
  nextFn();
});

// The room comes from the verified token. Clients cannot ask to join a room.
io.on('connection', (socket) => socket.join(`user:${socket.data.userId}`));
globalThis.io = io;

server.use((req, res) => handle(req, res));

httpServer.listen(port, () => logger.info(`Ready on http://localhost:${port}`));

const shutdown = () => {
  logger.info('Shutting down');
  io.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
