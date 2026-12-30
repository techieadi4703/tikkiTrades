import { Inngest } from 'inngest';

export const inngest = new Inngest({
  id: 'tikki-trade',
  // Inngest v4 assumes its cloud service unless told otherwise, which breaks every job in local development.
  // INNGEST_DEV still wins when it is set.
  isDev: process.env.INNGEST_DEV === undefined && process.env.NODE_ENV === 'development' ? true : undefined,
  ai: { gemini: { apiKey: process.env.GEMINI_API_KEY! } },
});
