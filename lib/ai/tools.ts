import * as z from 'zod';
import { symbolSchema } from '@/lib/validations';

type Row = { symbol: string; [key: string]: unknown };

/**
 * Everything the assistant can read. The app binds this to the signed-in user, and the evals bind it
 * to fixtures. The model never supplies a user id, so it cannot be talked into reading another account.
 */
export type AssistantData = {
  watchlist(): Promise<Row[]>;
  portfolio(): Promise<{ holdings: Row[]; [key: string]: unknown }>;
  paperAccount(): Promise<{ positions: Row[]; [key: string]: unknown }>;
  paperOrders(): Promise<Row[]>;
  quote(symbol: string): Promise<Record<string, unknown> | null>;
};

const none = z.object({});

const tools = {
  get_watchlist: {
    description: 'Stocks the user is watching (not owned), with latest price, dollar change and percent change today.',
    input: none,
    run: (data: AssistantData) => data.watchlist(),
  },
  get_portfolio: {
    description: 'Real holdings the user entered by hand, with cost, value, profit and totals. Not paper trading.',
    input: none,
    run: (data: AssistantData) => data.portfolio(),
  },
  get_paper_account: {
    description: 'Simulated paper trading account: cash (buying power), open positions, equity and total return.',
    input: none,
    run: (data: AssistantData) => data.paperAccount(),
  },
  get_paper_orders: {
    description: 'Recent paper trading orders, newest first, including rejected orders and realized profit.',
    input: none,
    run: (data: AssistantData) => data.paperOrders(),
  },
  get_quote: {
    description: 'Latest price for one ticker symbol. Use for stocks that are not in the other results.',
    input: z.object({ symbol: z.string().describe('Ticker, for example AAPL') }),
    run: async (data: AssistantData, args: { symbol: string }) =>
      (await data.quote(symbolSchema.parse(args.symbol))) ?? { error: 'No price found for this symbol' },
  },
} as const;

export type ToolName = keyof typeof tools;

export const toolSpecs = Object.entries(tools).map(([name, tool]) => {
  const { $schema: _schema, ...parameters } = z.toJSONSchema(tool.input) as Record<string, unknown>;
  return { type: 'function' as const, function: { name, description: tool.description, parameters } };
});

/** Bad tool names or arguments go back to the model as an error it can correct, instead of failing the request. */
export async function runTool(name: string, rawArgs: string, data: AssistantData): Promise<string> {
  const tool = Object.hasOwn(tools, name) ? tools[name as ToolName] : undefined;
  if (!tool) return JSON.stringify({ error: `Unknown tool ${name}` });
  try {
    const args = tool.input.parse(JSON.parse(rawArgs || '{}') ?? {});
    return JSON.stringify(await tool.run(data, args as { symbol: string }));
  } catch (e) {
    return JSON.stringify({ error: e instanceof z.ZodError || e instanceof SyntaxError ? 'Invalid arguments' : 'Tool failed' });
  }
}
