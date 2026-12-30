'use server';

import OpenAI from 'openai';
import { getDb } from '@/db';
import { aiCalls } from '@/db/schema';
import { ASSISTANT_MODEL, runAssistant } from '@/lib/ai/assistant';
import { requireUser } from '@/lib/auth/session';
import { assistantDataFor } from '@/lib/server/assistant-data';
import { allowRequest } from '@/lib/server/rate-limit';
import { chatSchema, firstError } from '@/lib/validations';

export type ChatMessage = { role: 'user' | 'bot'; content: string };
type Result = { success: true; content: string } | { success: false; error: string };

export async function askAssistant(query: string, history: ChatMessage[]): Promise<Result> {
  const { id: userId } = await requireUser();
  const parsed = chatSchema.safeParse({ query, history: Array.isArray(history) ? history.slice(-10) : history });
  if (!parsed.success) return { success: false, error: firstError(parsed.error) };
  if (!process.env.GROQ_API_KEY) return { success: false, error: 'The assistant is not configured.' };
  if (!(await allowRequest('assistant', userId, 20, 600))) return { success: false, error: 'You have reached the message limit. Try again in a few minutes.' };

  const log = (row: Omit<typeof aiCalls.$inferInsert, 'userId' | 'model'>) =>
    getDb().insert(aiCalls).values({ userId, model: ASSISTANT_MODEL, ...row })
      .catch((e: Error) => console.error('Could not record AI call:', e.message));

  const started = Date.now();
  try {
    const client = new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: 'https://api.groq.com/openai/v1', timeout: 30_000, maxRetries: 1 });
    const { content, ...stats } = await runAssistant({ client, ...parsed.data, data: assistantDataFor(userId) });
    await log({ ...stats, ok: true });
    return { success: true, content };
  } catch (e) {
    console.error('Assistant failed:', (e as Error).message);
    await log({ toolsUsed: [], latencyMs: Date.now() - started, promptTokens: 0, completionTokens: 0, ok: false });
    return { success: false, error: 'The assistant is unavailable. Please try again in a moment.' };
  }
}
