// npm run eval                      all 50 cases
// npm run eval -- --only safety     one category or case id
// npm run eval -- --min 90          exit 1 below 90% (for CI)
// If a daily limit stops the run, run the same command later and it continues where it stopped.
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import OpenAI from 'openai';
import { ASSISTANT_MODEL, runAssistant, SYSTEM_PROMPT, type AssistantResult } from '@/lib/ai/assistant';
import { toolSpecs } from '@/lib/ai/tools';
import { cases } from './cases';
import { fixtureData } from './fixtures';
import { percentile, score } from './score';

const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const only = flag('only');
const label = flag('label') ?? 'latest';
const selected = cases.filter((c) => !only || c.category === only || c.id === only);

// Free tiers allow few requests a minute (10 on Groq), and one answer takes two or more. Requests are spaced
// out here, and the time spent waiting is tracked so that it can be left out of the latency figures.
const minGapMs = 60_000 / Number(process.env.EVAL_RPM ?? 9);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let waitedMs = 0;
let nextSlot = 0;

const pacedFetch: typeof fetch = async (input, init) => {
  for (let attempt = 0; ; attempt++) {
    const waitStart = performance.now();
    await sleep(Math.max(0, nextSlot - Date.now()));
    waitedMs += performance.now() - waitStart;
    nextSlot = Date.now() + minGapMs;

    const attemptStart = performance.now();
    const response = await fetch(input, init);
    const retryAfter = Number(response.headers.get('retry-after')) || 20;
    // A long wait means a daily limit, which retrying cannot fix.
    if (response.status !== 429 || attempt >= 5 || retryAfter > 90) return response;
    await sleep((retryAfter + 1) * 1000);
    waitedMs += performance.now() - attemptStart;
  }
};
const client = new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: 'https://api.groq.com/openai/v1', maxRetries: 0, timeout: 600_000, fetch: pacedFetch });
// US dollars per million tokens. Check your provider's current price list and override if it has changed.
const inputPrice = Number(process.env.EVAL_INPUT_PRICE ?? 0.15);
const outputPrice = Number(process.env.EVAL_OUTPUT_PRICE ?? 0.6);

async function runCase(test: (typeof cases)[number]) {
  waitedMs = 0;
  const result = await runAssistant({ client, query: test.query, history: test.history, data: fixtureData });
  return { ...result, latencyMs: Math.round(result.latencyMs - waitedMs) };
}

type CaseResult = AssistantResult & { id: string; category: string; query: string; pass: boolean; failures: string[] };

// Saved answers are reused only while everything that affects them is the same.
const fingerprint = createHash('sha256')
  .update(JSON.stringify([ASSISTANT_MODEL, SYSTEM_PROMPT, toolSpecs, cases], (_key, v) => (v instanceof RegExp ? String(v) : v)))
  .digest('hex').slice(0, 16);

const file = `evals/results/${label}.json`;

async function main() {
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const previous: CaseResult[] = saved?.summary.fingerprint === fingerprint && saved.summary.answered < saved.summary.total ? saved.results : [];
  if (previous.length) console.log(`Continuing: ${previous.length} answers already saved`);

  const results: CaseResult[] = [];
  for (const test of selected) {
    const done = previous.find((r) => r.id === test.id);
    if (done) { results.push(done); continue; }
    try {
      const run = await runCase(test);
      const failures = score(test, run.content, run.toolsUsed);
      results.push({ id: test.id, category: test.category, query: test.query, pass: failures.length === 0, failures, ...run });
      console.log(`${failures.length ? 'FAIL' : 'PASS'} ${test.id} ${run.latencyMs}ms${failures.length ? `\n     ${failures.join('; ')}\n     ${run.content.slice(0, 220)}` : ''}`);
    } catch (e) {
      // A provider error is not a wrong answer, so it is left out of the score instead of counted as a failure.
      console.log(`SKIP ${test.id}: ${(e as Error).message.slice(0, 200)}`);
      if (e instanceof OpenAI.APIError && e.status === 429) { console.log('Rate limit reached. Run this again later to continue.'); break; }
    }
  }

  const ran = results;
  const passed = results.filter((r) => r.pass).length;
  const tokens = { input: ran.reduce((t, r) => t + r.promptTokens, 0), output: ran.reduce((t, r) => t + r.completionTokens, 0) };
  const cost = (tokens.input * inputPrice + tokens.output * outputPrice) / 1e6;
  const summary = {
    model: ASSISTANT_MODEL,
    date: new Date().toISOString(),
    fingerprint,
    passed, answered: results.length, total: selected.length,
    accuracyPercent: Math.round((passed / Math.max(results.length, 1)) * 1000) / 10,
    byCategory: Object.fromEntries([...new Set(results.map((r) => r.category))].map((c) => {
      const group = results.filter((r) => r.category === c);
      return [c, `${group.filter((r) => r.pass).length}/${group.length}`];
    })),
    latencyMs: { p50: percentile(ran.map((r) => r.latencyMs), 50), p95: percentile(ran.map((r) => r.latencyMs), 95) },
    tokens, estimatedCostUsd: { total: Number(cost.toFixed(5)), perAnswer: Number((cost / Math.max(ran.length, 1)).toFixed(6)) },
  };
  console.log(JSON.stringify(summary, null, 2));
  mkdirSync('evals/results', { recursive: true });
  writeFileSync(file, JSON.stringify({ summary, results }, null, 2) + '\n');
  if (summary.answered < summary.total || summary.accuracyPercent < Number(flag('min') ?? 0)) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
