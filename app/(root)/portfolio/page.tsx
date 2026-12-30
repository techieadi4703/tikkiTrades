import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth/session';
import { getHoldings } from '@/lib/server/portfolio';
import PortfolioClient from '@/components/PortfolioClient';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Portfolio Tracker | Tikki Trades',
  description: 'Track your stock holdings at current market prices.',
};

export default async function PortfolioPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/sign-in');
  const initialHoldings = await getHoldings(user.id);

  return (
    <div className="min-h-screen bg-black w-full pb-20">
      <div className="container max-w-7xl mx-auto pt-6 px-4 sm:px-6">
        <PortfolioClient initialHoldings={initialHoldings} />
      </div>
    </div>
  );
}
