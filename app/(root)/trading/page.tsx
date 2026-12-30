import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import ResetAccountButton from '@/components/trading/ResetAccountButton';
import { getCurrentUser } from '@/lib/auth/session';
import { getOrderHistory, getTradingSummary } from '@/lib/server/trading';

export const metadata: Metadata = { title: 'Paper Trading | Tikki Trades', description: 'Practice trading with simulated cash.' };

const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const tone = (n: number) => (n >= 0 ? 'text-emerald-500' : 'text-red-500');
const panel = 'bg-[#0F0F0F] border border-white/5 rounded-2xl';
const th = 'px-6 py-3 font-medium';
const td = 'px-6 py-4';

export default async function TradingPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/sign-in');
  const [summary, orders] = await Promise.all([getTradingSummary(user.id), getOrderHistory(user.id)]);

  const cards = [
    { label: 'Account value', value: summary.equity },
    { label: 'Buying power', value: summary.cash },
    { label: 'Total return', value: summary.totalReturn, colored: true },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white">Paper Trading</h1>
          <p className="text-sm text-gray-400 mt-1">Simulated cash. Orders fill at the latest available price, with no fees or slippage.</p>
        </div>
        <ResetAccountButton startingCash={usd(summary.startingCash)} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {cards.map((card) => (
          <div key={card.label} className={`${panel} p-6`}>
            <p className="text-sm text-gray-400 mb-1">{card.label}</p>
            <p data-testid={card.label.toLowerCase().replace(' ', '-')} className={`text-3xl font-bold font-mono ${card.colored ? tone(card.value) : 'text-white'}`}>{usd(card.value)}</p>
          </div>
        ))}
      </div>

      <section className={`${panel} overflow-x-auto`}>
        <h2 className="text-lg font-bold text-white p-6 pb-3">Positions</h2>
        {summary.positions.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-gray-500">
            No open positions. <Link href="/stocks/AAPL" className="text-emerald-500 hover:underline">Open a stock page</Link> to place your first order.
          </p>
        ) : (
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase tracking-wider text-gray-500 border-b border-white/5">
              <tr><th className={th}>Symbol</th><th className={`${th} text-right`}>Shares</th><th className={`${th} text-right`}>Avg cost</th><th className={`${th} text-right`}>Price</th><th className={`${th} text-right`}>Value</th><th className={`${th} text-right`}>Unrealized P&amp;L</th></tr>
            </thead>
            <tbody className="divide-y divide-white/5 font-mono text-gray-300">
              {summary.positions.map((p) => (
                <tr key={p.symbol}>
                  <td className={td}><Link href={`/stocks/${p.symbol}`} className="font-bold text-white hover:text-emerald-400">{p.symbol}</Link></td>
                  <td className={`${td} text-right`}>{p.shares}</td>
                  <td className={`${td} text-right`}>{usd(p.averageCost)}</td>
                  <td className={`${td} text-right`}>{p.price === null ? 'N/A' : usd(p.price)}</td>
                  <td className={`${td} text-right`}>{usd(p.value)}</td>
                  <td className={`${td} text-right ${tone(p.unrealizedPnl)}`}>{usd(p.unrealizedPnl)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className={`${panel} overflow-x-auto`}>
        <h2 className="text-lg font-bold text-white p-6 pb-3">Recent orders</h2>
        {orders.length === 0 ? <p className="px-6 pb-6 text-sm text-gray-500">Your orders will appear here.</p> : (
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase tracking-wider text-gray-500 border-b border-white/5">
              <tr><th className={th}>Time (UTC)</th><th className={th}>Order</th><th className={`${th} text-right`}>Price</th><th className={`${th} text-right`}>Total</th><th className={`${th} text-right`}>Realized P&amp;L</th><th className={th}>Status</th></tr>
            </thead>
            <tbody className="divide-y divide-white/5 font-mono text-gray-300">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className={td}>{o.createdAt.slice(0, 16).replace('T', ' ')}</td>
                  <td className={td}><span className={o.side === 'BUY' ? 'text-emerald-500' : 'text-red-500'}>{o.side}</span> {o.shares} {o.symbol}</td>
                  <td className={`${td} text-right`}>{usd(o.price)}</td>
                  <td className={`${td} text-right`}>{usd(o.total)}</td>
                  <td className={`${td} text-right ${o.realizedPnl === null ? '' : tone(o.realizedPnl)}`}>{o.realizedPnl === null ? '-' : usd(o.realizedPnl)}</td>
                  <td className={td}>{o.status === 'FILLED' ? 'Filled' : `Rejected: ${o.rejectReason}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
