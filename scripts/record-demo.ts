// npm run build && npm run demo:record
// Needs Chrome and ffmpeg. Records a captioned tour of about 90 seconds, with real prices and a throwaway database.
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { startTestServer } from '../tests/support/test-server.mjs';

const size = { width: 1440, height: 900 };

async function caption(page: Page, text: string, seconds: number) {
  await page.evaluate((message) => {
    document.getElementById('demo-caption')?.remove();
    const el = document.createElement('div');
    el.id = 'demo-caption';
    el.textContent = message;
    el.style.cssText = 'position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:99999;max-width:900px;padding:14px 24px;border-radius:12px;background:#10b981;color:#04130d;font:600 22px system-ui;text-align:center;pointer-events:none';
    document.body.append(el);
  }, text);
  await page.waitForTimeout(seconds * 1000);
}

async function main() {
  const server = await startTestServer({ port: 3103, env: { GROQ_API_KEY: process.env.GROQ_API_KEY ?? '', FINNHUB_API_KEY: process.env.FINNHUB_API_KEY ?? '', MARKET_DATA: '' } });
  const dir = mkdtempSync(join(tmpdir(), 'tikki-demo-'));
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
  try {
    const context = await browser.newContext({ viewport: size });
    const page = await context.newPage();

    // Chrome sends a frame whenever the picture changes. Each is kept with its time, then ffmpeg joins them.
    const frames: { file: string; time: number }[] = [];
    const cdp = await context.newCDPSession(page);
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const file = join(dir, `${frames.length}.jpg`);
      writeFileSync(file, Buffer.from(data, 'base64'));
      frames.push({ file, time: metadata.timestamp ?? Date.now() / 1000 });
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: size.width, maxHeight: size.height });
    const ticket = page.getByRole('form', { name: 'Paper trade ticket' });

    await page.goto(`${server.url}/sign-in`);
    await caption(page, 'Tikki Trades: stock tracking and paper trading', 5);
    await caption(page, 'One click opens a private guest account', 3);
    await page.getByRole('button', { name: 'Try it as a guest' }).click();
    await page.waitForURL('**/trading');
    await caption(page, 'Every account starts with $100,000 of simulated cash', 6);

    await page.goto(`${server.url}/stocks/NVDA`);
    await ticket.scrollIntoViewIfNeeded();
    await caption(page, 'Each stock page has a paper trading ticket', 5);
    await ticket.getByLabel('Shares').fill('120');
    await caption(page, 'The server sets the price, never the browser', 4);
    await ticket.getByRole('button', { name: 'Buy NVDA' }).click();
    await ticket.getByText('You hold 120 shares').waitFor();
    await caption(page, 'Filled in one PostgreSQL transaction: cash, position, order and ledger', 7);
    await ticket.getByLabel('Shares').fill('5000');
    await ticket.getByRole('button', { name: 'Buy NVDA' }).click();
    await page.getByText('Insufficient buying power').first().waitFor();
    await caption(page, 'Orders beyond your cash are rejected and recorded', 6);

    await page.goto(`${server.url}/stocks/MSFT`);
    const saved = page.waitForResponse((r) => r.request().method() === 'POST' && !!r.request().postData()?.includes('MSFT","'));
    await page.getByRole('button', { name: 'Add to Watchlist' }).click();
    await saved;
    await caption(page, 'Add stocks to a watchlist', 4);

    await page.goto(`${server.url}/trading`);
    await caption(page, 'Positions, profit and full order history', 9);

    await page.goto(`${server.url}/watchlist`);
    await caption(page, 'The assistant answers from your own data', 4);
    await page.getByPlaceholder(/Ask about/).fill('How is my paper trading account doing?');
    await page.keyboard.press('Enter');
    await caption(page, 'It calls read-only tools instead of guessing', 13);

    await page.goto(`${server.url}/journal`);
    await caption(page, 'A trading journal with optional AI review', 6);
    await page.goto(`${server.url}/trading`);
    await caption(page, 'Load tested: 4,000 orders, 50 at a time, 0 balance errors', 9);

    await cdp.send('Page.stopScreencast');
    const end = Date.now() / 1000;
    await context.close();
    const list = frames.map(({ file, time }, i) => `file '${file}'\nduration ${Math.max(0.01, (frames[i + 1]?.time ?? end) - time).toFixed(3)}`);
    writeFileSync(join(dir, 'list.txt'), [...list, `file '${frames[frames.length - 1].file}'`].join('\n'));
    mkdirSync('demo', { recursive: true });
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-vf', `scale=${size.width}:${size.height},fps=30`, '-c:v', 'libx264', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'demo/tikki-trades-demo.mp4']);
    console.log('Saved demo/tikki-trades-demo.mp4');
  } finally {
    await browser.close();
    await server.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

main().then(() => process.exit(), (e) => { console.error(e); process.exit(1); });
