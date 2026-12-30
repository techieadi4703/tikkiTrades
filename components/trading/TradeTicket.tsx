'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getTicketState, submitOrder } from '@/lib/actions/trading.actions';

const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
type Ticket = Awaited<ReturnType<typeof getTicketState>>;

export default function TradeTicket({ symbol }: { symbol: string }) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [quantity, setQuantity] = useState('1');
  const [submitting, setSubmitting] = useState(false);
  // One key per intended order. It survives a failed request, so pressing the button again cannot fill twice.
  const pendingKey = useRef<string | null>(null);

  const refresh = useCallback(() => getTicketState(symbol).then(setTicket, () => {}), [symbol]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, 30_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const edit = (change: () => void) => { pendingKey.current = null; change(); };
  const shares = Number(quantity) || 0;
  const estimate = ticket?.price ? shares * ticket.price : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    const idempotencyKey = (pendingKey.current ??= crypto.randomUUID());
    const result = await submitOrder({ idempotencyKey, symbol, side, quantity })
      .catch(() => ({ success: false as const, error: 'Connection lost. Try again, your order will not be placed twice.', retryable: true }));
    if (result.success || !result.retryable) pendingKey.current = null;
    if (result.success) toast.success(`${side === 'BUY' ? 'Bought' : 'Sold'} ${quantity} ${symbol} at ${usd(result.price)}`);
    else toast.error(result.error);
    await refresh();
    setSubmitting(false);
  };

  return (
    <form onSubmit={submit} aria-label="Paper trade ticket" className="bg-[#0F0F0F] border border-white/5 rounded-2xl p-6 space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-white">Paper trade</h2>
        <span className="text-sm text-gray-400">Cash <span className="font-mono text-white">{ticket ? usd(ticket.cash) : '...'}</span></span>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-1">
        {(['BUY', 'SELL'] as const).map((option) => (
          <button key={option} type="button" aria-pressed={side === option} disabled={submitting} onClick={() => edit(() => setSide(option))}
            className={`rounded-lg py-2 text-sm font-bold transition-colors ${side !== option ? 'text-gray-400 hover:text-white' : option === 'BUY' ? 'bg-emerald-500 text-black' : 'bg-red-500 text-white'}`}>
            {option === 'BUY' ? 'Buy' : 'Sell'}
          </button>
        ))}
      </div>

      <div>
        <label htmlFor="trade-quantity" className="mb-2 block text-sm font-medium text-gray-400">Shares</label>
        <input id="trade-quantity" inputMode="decimal" autoComplete="off" value={quantity} disabled={submitting}
          onChange={(e) => { const { value } = e.target; edit(() => setQuantity(value)); }}
          className="w-full rounded-xl border border-white/10 bg-[#1A1A1A] px-4 py-3 font-mono text-white focus:border-emerald-500/50 focus:outline-none focus:ring-1 focus:ring-emerald-500/50" />
        <p className="mt-2 text-xs text-gray-500">You hold {ticket?.sharesHeld ?? 0} shares</p>
      </div>

      <dl className="space-y-2 border-t border-white/5 pt-4 text-sm">
        <div className="flex justify-between"><dt className="text-gray-400">Latest price</dt><dd className="font-mono text-white">{ticket?.price ? usd(ticket.price) : 'N/A'}</dd></div>
        <div className="flex justify-between"><dt className="text-gray-400">Estimated total</dt><dd className="font-mono font-bold text-white">{estimate === null ? 'N/A' : usd(estimate)}</dd></div>
      </dl>

      <button type="submit" disabled={submitting || shares <= 0 || !ticket?.price}
        className={`w-full rounded-xl py-3 font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${side === 'BUY' ? 'bg-emerald-500 text-black hover:bg-emerald-600' : 'bg-red-500 text-white hover:bg-red-600'}`}>
        {submitting ? 'Placing order...' : `${side === 'BUY' ? 'Buy' : 'Sell'} ${symbol}`}
      </button>
    </form>
  );
}
